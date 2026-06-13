/**
 * Company-website lookup singleton.
 * Accepts an arbitrary list of company names + optional locations,
 * searches via Brave/Google API (or domain guessing fallback),
 * and holds results in memory for export.
 */

import { findCompanyWebsite } from './website-finder';

export type CustomLookupStatus = 'idle' | 'running' | 'stopping' | 'completed' | 'error';

export type CompanyInput = { name: string; location: string };

export type LookupResult = {
  id: number;
  name: string;
  location: string;
  website: string | null;
  searched: boolean;
};

export type CustomLookupProgress = {
  status: CustomLookupStatus;
  message: string;
  total: number;
  done: number;
  current?: string;
  results: LookupResult[];
};

const state: {
  status: CustomLookupStatus;
  progress: CustomLookupProgress;
} = {
  status: 'idle',
  progress: { status: 'idle', message: 'Ready.', total: 0, done: 0, results: [] },
};

function isStopping(): boolean { return state.status === 'stopping'; }

function update(patch: Partial<Omit<CustomLookupProgress, 'results'>>) {
  state.progress = { ...state.progress, ...patch };
}

export function getCustomLookupProgress(): CustomLookupProgress {
  return { ...state.progress, results: [...state.progress.results] };
}

export function stopCustomLookup() {
  if (state.status === 'running') {
    state.status = 'stopping';
    update({ status: 'stopping', message: 'Stopping…' });
  }
}

export async function startCustomLookup(companies: CompanyInput[]) {
  if (state.status === 'running') throw new Error('Lookup already running.');

  state.status = 'running';
  state.progress = {
    status: 'running',
    message: 'Starting lookup…',
    total: companies.length,
    done: 0,
    results: companies.map((c, i) => ({
      id: i,
      name: c.name,
      location: c.location,
      website: null,
      searched: false,
    })),
  };

  try {
    let done = 0;

    for (let i = 0; i < companies.length; i++) {
      if (isStopping()) break;

      const company = companies[i];
      update({ current: company.name, message: `Searching: ${company.name}` });

      const website = await findCompanyWebsite(
        company.name,
        company.location || undefined,
      );

      state.progress.results[i] = {
        id: i,
        name: company.name,
        location: company.location,
        website,
        searched: true,
      };

      done++;
      update({
        done,
        message: `${done} / ${companies.length} — ${website ? `Found: ${website}` : 'Not found'}`,
      });

      if (i < companies.length - 1 && !isStopping()) await sleep(1000);
    }

    if (isStopping()) {
      state.status = 'idle';
      update({
        status: 'idle',
        message: `Stopped after ${state.progress.done} / ${companies.length}.`,
        current: undefined,
      });
    } else {
      const found = state.progress.results.filter((r) => r.website).length;
      state.status = 'completed';
      update({
        status: 'completed',
        message: `Done — found websites for ${found} of ${companies.length} companies.`,
        current: undefined,
      });
    }
  } catch (err) {
    state.status = 'error';
    update({ status: 'error', message: `Error: ${String(err)}` });
  }
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
