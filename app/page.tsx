'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

type LookupStatus = 'idle' | 'running' | 'stopping' | 'completed' | 'error';

type LookupResult = {
  id: number;
  name: string;
  location: string;
  website: string | null;
  searched: boolean;
};

type LookupProgress = {
  status: LookupStatus;
  message: string;
  total: number;
  done: number;
  current?: string;
  results: LookupResult[];
  searchMode?: 'brave' | 'google' | 'domain-guess';
};

type ParsedEntry = { name: string; location: string };

// ── CSV / textarea parser ──────────────────────────────────────────────────

function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim()); cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseText(raw: string): ParsedEntry[] {
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const entries: ParsedEntry[] = [];
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower === 'company name' || lower.startsWith('company name,') || lower === 'name') continue;
    const cols = parseCsvLine(line);
    const name = cols[0]?.trim() ?? '';
    const location = cols[1]?.trim() ?? '';
    if (name) entries.push({ name, location });
  }
  return entries;
}

// ── Small components ──────────────────────────────────────────────────────

function Badge({ label, color }: { label: string; color: 'green' | 'gray' | 'yellow' | 'purple' | 'blue' }) {
  const colors = {
    green:  'bg-green-900/60 text-green-300 border-green-700',
    gray:   'bg-gray-800 text-gray-400 border-gray-600',
    yellow: 'bg-yellow-900/60 text-yellow-300 border-yellow-700',
    purple: 'bg-purple-900/60 text-purple-300 border-purple-700',
    blue:   'bg-blue-900/60 text-blue-300 border-blue-700',
  };
  return (
    <span className={`px-2 py-0.5 rounded text-xs border font-medium ${colors[color]}`}>
      {label}
    </span>
  );
}

function SearchModeBanner({ mode }: { mode?: string }) {
  if (mode === 'brave') {
    return (
      <div className="flex items-center gap-2 px-4 py-2.5 bg-green-950 border border-green-800 rounded-xl text-xs">
        <span className="text-green-400">✓</span>
        <span className="text-green-300 font-medium">Brave Search API active</span>
        <span className="text-green-600 ml-1">— accurate web search enabled</span>
      </div>
    );
  }
  if (mode === 'google') {
    return (
      <div className="flex items-center gap-2 px-4 py-2.5 bg-green-950 border border-green-800 rounded-xl text-xs">
        <span className="text-green-400">✓</span>
        <span className="text-green-300 font-medium">Google Custom Search active</span>
        <span className="text-green-600 ml-1">— accurate web search enabled</span>
      </div>
    );
  }
  return (
    <div className="bg-amber-950 border border-amber-800 rounded-xl p-4 text-xs space-y-3">
      <div className="flex items-start gap-2">
        <span className="text-amber-400 mt-0.5">⚠</span>
        <div>
          <p className="text-amber-300 font-medium">No search API configured — running in domain-guess mode</p>
          <p className="text-amber-500 mt-0.5">
            Public search engines block server-side requests. Only companies with predictable domain names will be found.
          </p>
        </div>
      </div>
      <div className="bg-amber-900/40 rounded-lg p-3 text-amber-300 space-y-1.5">
        <p className="font-semibold text-amber-200">Enable accurate search — free, 2 min setup:</p>
        <ol className="list-decimal list-inside space-y-1 text-amber-400">
          <li>
            Go to{' '}
            <a href="https://brave.com/search/api/" target="_blank" rel="noopener noreferrer"
              className="underline hover:text-amber-200">brave.com/search/api</a>
            {' '}→ Get started for free → create an account
          </li>
          <li>Copy your API key</li>
          <li>
            Add to <span className="font-mono bg-amber-900/60 px-1 rounded">.env.local</span>:{' '}
            <span className="font-mono bg-amber-900/60 px-1 rounded">BRAVE_API_KEY=your_key</span>
          </li>
          <li>Restart the dev server</li>
        </ol>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────

export default function Home() {
  const [inputMode, setInputMode] = useState<'paste' | 'upload'>('paste');
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedEntry[]>([]);
  const [parseError, setParseError] = useState('');
  const [progress, setProgress] = useState<LookupProgress>({
    status: 'idle', message: '', total: 0, done: 0, results: [],
  });

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!rawText.trim()) { setParsed([]); setParseError(''); return; }
    const entries = parseText(rawText);
    if (entries.length === 0) { setParseError('Could not parse any company names.'); setParsed([]); }
    else { setParseError(''); setParsed(entries); }
  }, [rawText]);

  const fetchStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/lookup/status');
      const d: LookupProgress = await r.json();
      setProgress(d);
      if (d.status !== 'running' && d.status !== 'stopping') {
        if (pollRef.current) clearInterval(pollRef.current);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => { setRawText((ev.target?.result as string) ?? ''); setInputMode('paste'); };
    reader.readAsText(file);
  };

  const handleStart = async () => {
    if (parsed.length === 0) return;
    await fetch('/api/lookup/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companies: parsed }),
    });
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(fetchStatus, 1500);
    fetchStatus();
  };

  const handleStop = () => {
    fetch('/api/lookup/stop', { method: 'POST' });
    if (pollRef.current) clearInterval(pollRef.current);
  };

  const handleReset = () => {
    setRawText(''); setParsed([]);
    setProgress({ status: 'idle', message: '', total: 0, done: 0, results: [] });
    if (fileRef.current) fileRef.current.value = '';
  };

  const isRunning = progress.status === 'running' || progress.status === 'stopping';
  const hasResults = progress.results.length > 0;
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const foundCount = progress.results.filter((r) => r.website).length;
  const notFoundCount = progress.results.filter((r) => r.searched && !r.website).length;
  const pendingCount = progress.results.filter((r) => !r.searched).length;

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col">
      {/* Header */}
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              Company Website Finder
            </h1>
            <p className="text-xs text-gray-400 mt-0.5">
              Upload a list of company names and find their official websites
            </p>
          </div>
          <div className="flex items-center gap-3">
            {progress.searchMode && (
              <span className={`text-xs px-2 py-1 rounded-full border font-medium ${
                progress.searchMode !== 'domain-guess'
                  ? 'bg-green-900/40 border-green-700 text-green-400'
                  : 'bg-amber-900/40 border-amber-700 text-amber-400'
              }`}>
                {progress.searchMode === 'brave' ? '✓ Brave API'
                  : progress.searchMode === 'google' ? '✓ Google CSE'
                  : '⚠ Domain guess'}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-6 space-y-5">

        {/* Search mode banner */}
        {progress.searchMode && <SearchModeBanner mode={progress.searchMode} />}

        {/* Input Panel */}
        <section className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
              Company List
            </h2>
            <div className="flex rounded-lg overflow-hidden border border-gray-700 text-xs">
              {(['paste', 'upload'] as const).map((mode) => (
                <button key={mode} onClick={() => setInputMode(mode)}
                  className={`px-4 py-1.5 capitalize transition-colors ${
                    inputMode === mode
                      ? 'bg-purple-700 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  {mode === 'paste' ? 'Paste / Edit' : 'Upload CSV'}
                </button>
              ))}
            </div>
          </div>

          {inputMode === 'upload' ? (
            <div className="border-2 border-dashed border-gray-700 rounded-xl p-8 text-center space-y-3">
              <p className="text-gray-400 text-sm">
                Upload a CSV — <strong className="text-gray-300">Column 1:</strong> Company Name,{' '}
                <strong className="text-gray-300">Column 2 (optional):</strong> Location
              </p>
              <p className="text-gray-600 text-xs">Header row is skipped automatically.</p>
              <label className="inline-block cursor-pointer px-5 py-2 bg-purple-700 hover:bg-purple-600 text-white rounded-lg text-sm font-medium transition-colors">
                Choose CSV File
                <input ref={fileRef} type="file" accept=".csv,.txt" className="sr-only" onChange={handleFileUpload} />
              </label>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">
                One company per line.{' '}
                <span className="text-gray-400">Optionally add location after a comma:</span>{' '}
                <span className="font-mono text-gray-400">Company Name, City / Country</span>
              </p>
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Acme Textiles Ltd, Bangladesh\nGlobal Garments, Dhaka\nStar Apparels`}
                rows={10}
                disabled={isRunning}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 font-mono placeholder-gray-600 focus:outline-none focus:border-purple-500 resize-y disabled:opacity-50"
              />
            </div>
          )}

          {/* Parse feedback */}
          {parsed.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span className="w-2 h-2 rounded-full bg-green-400 inline-block shrink-0" />
              <span>
                <strong className="text-green-400">{parsed.length}</strong> companies ready
                {parsed.some((p) => p.location) && (
                  <span className="text-gray-600 ml-1">
                    ({parsed.filter((p) => p.location).length} with location)
                  </span>
                )}
              </span>
            </div>
          )}
          {parseError && <p className="text-xs text-red-400">{parseError}</p>}

          {/* Action buttons */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleStart}
              disabled={parsed.length === 0 || isRunning}
              className="px-5 py-2 bg-purple-600 hover:bg-purple-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg text-sm font-medium transition-colors"
            >
              {isRunning ? 'Running…' : 'Find Websites'}
            </button>

            {isRunning && (
              <button onClick={handleStop}
                className="px-5 py-2 bg-red-700 hover:bg-red-600 text-white rounded-lg text-sm font-medium transition-colors">
                Stop
              </button>
            )}

            {hasResults && !isRunning && (
              <>
                <a href="/api/lookup/export?format=xlsx"
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-sm font-medium transition-colors">
                  ↓ Download Excel
                </a>
                <a href="/api/lookup/export?format=csv"
                  className="px-5 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm font-medium transition-colors">
                  ↓ Download CSV
                </a>
                <button onClick={handleReset}
                  className="px-5 py-2 bg-gray-800 hover:bg-gray-700 text-gray-400 rounded-lg text-sm font-medium transition-colors">
                  Reset
                </button>
              </>
            )}
          </div>
        </section>

        {/* Progress bar */}
        {(isRunning || progress.total > 0) && (
          <section className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">Progress</h2>
              {progress.total > 0 && (
                <span className="text-sm text-gray-400">{progress.done} / {progress.total} ({pct}%)</span>
              )}
            </div>
            <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
              <div className="bg-purple-500 h-2 rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-sm text-gray-300">{progress.message}</p>
            {progress.current && isRunning && (
              <p className="text-xs text-gray-500 font-mono truncate">Searching: {progress.current}</p>
            )}
            {progress.status === 'completed' && (
              <p className="text-xs text-green-400">✓ Complete — download above to get your results.</p>
            )}
          </section>
        )}

        {/* Results table */}
        {hasResults && (
          <section className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">Results</h2>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-green-400 font-medium">{foundCount} found</span>
                <span className="text-gray-600">·</span>
                <span className="text-yellow-500">{notFoundCount} not found</span>
                <span className="text-gray-600">·</span>
                <span className="text-gray-500">{pendingCount} pending</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-400 text-xs uppercase">
                    <th className="px-4 py-3 text-left w-10">#</th>
                    <th className="px-4 py-3 text-left">Company Name</th>
                    <th className="px-4 py-3 text-left w-36">Location</th>
                    <th className="px-4 py-3 text-left">Website</th>
                    <th className="px-4 py-3 text-left w-24">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {progress.results.map((row, i) => {
                    const isCurrentlySearching =
                      isRunning && !row.searched && progress.current === row.name;
                    return (
                      <tr
                        key={row.id}
                        className={`border-b border-gray-800 transition-colors ${
                          isCurrentlySearching ? 'bg-purple-900/20' : 'hover:bg-gray-800/40'
                        }`}
                      >
                        <td className="px-4 py-2.5 text-gray-500 text-xs">{i + 1}</td>
                        <td className="px-4 py-2.5 font-medium text-gray-100">
                          <span className="block truncate max-w-xs">{row.name}</span>
                        </td>
                        <td className="px-4 py-2.5 text-gray-400 text-xs">
                          {row.location || <span className="text-gray-600">—</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          {row.website ? (
                            <a
                              href={row.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-purple-400 hover:text-purple-300 text-xs underline truncate block max-w-xs"
                            >
                              {row.website.replace(/^https?:\/\//, '')}
                            </a>
                          ) : isCurrentlySearching ? (
                            <span className="text-purple-400 text-xs animate-pulse">Searching…</span>
                          ) : row.searched ? (
                            <span className="text-gray-600 text-xs">Not found</span>
                          ) : (
                            <span className="text-gray-700 text-xs">Pending</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {isCurrentlySearching ? (
                            <Badge label="Searching" color="purple" />
                          ) : !row.searched ? (
                            <Badge label="Pending" color="gray" />
                          ) : row.website ? (
                            <Badge label="Found" color="green" />
                          ) : (
                            <Badge label="Not found" color="yellow" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* How it works — shown when idle with no results */}
        {!hasResults && !isRunning && (
          <section className="bg-gray-900 rounded-xl border border-gray-800 p-5">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-4">How it works</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-gray-400">
              <div className="bg-gray-800 rounded-lg p-4 space-y-1.5">
                <p className="font-medium text-gray-200 text-sm">1. Add companies</p>
                <p>Paste a list of company names — one per line. Add a location after a comma to improve accuracy.</p>
                <p className="font-mono text-gray-500 mt-2">Acme Ltd, Bangladesh</p>
              </div>
              <div className="bg-gray-800 rounded-lg p-4 space-y-1.5">
                <p className="font-medium text-gray-200 text-sm">2. Run the search</p>
                <p>Each company is searched using Brave or Google API, or by smart domain guessing. Results appear live.</p>
              </div>
              <div className="bg-gray-800 rounded-lg p-4 space-y-1.5">
                <p className="font-medium text-gray-200 text-sm">3. Export</p>
                <p>Download as Excel (with clickable links) or CSV. You can export even during the run for partial results.</p>
              </div>
            </div>
          </section>
        )}

      </main>

      <footer className="border-t border-gray-800 px-6 py-3 text-center text-xs text-gray-600">
        Company Website Finder — powered by Brave Search API
      </footer>
    </div>
  );
}
