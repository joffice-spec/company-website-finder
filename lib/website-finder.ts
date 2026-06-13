/**
 * Company website finder.
 *
 * Strategy (in order):
 *  1. Brave Search API  — if BRAVE_API_KEY is set in .env.local (free 2 000 req/month)
 *  2. Google Custom Search — if GOOGLE_CSE_KEY + GOOGLE_CSE_ID are set (free 100 req/day)
 *  3. Domain guessing + DNS verification — always available, no key needed
 *
 * Get a free Brave Search API key at: https://brave.com/search/api/
 */

import https from 'https';
import dns from 'dns/promises';
import zlib from 'zlib';

// ── Excluded domains ──────────────────────────────────────────────────────

const EXCLUDED_DOMAINS = [
  'facebook.com', 'linkedin.com', 'twitter.com', 'instagram.com', 'youtube.com',
  'wikipedia.org', 'wikimedia.org', 'wikidata.org',
  'rsc-bd.org', 'accord.fairfactories.org', 'accord2.fairfactories.org',
  'bgmea.com.bd', 'bkmea.com', 'epb.gov.bd', 'moi.gov.bd',
  'google.com', 'google.com.bd', 'bing.com', 'yahoo.com', 'duckduckgo.com',
  'amazon.com', 'alibaba.com', 'aliexpress.com', 'made-in-china.com',
  'yellowpages.com.bd', 'bangladeshyellowpages.com', 'bd.manta.com',
  'exportersindia.com', 'tradekey.com', 'europages.com', 'ec21.com',
  'dnb.com', 'zoominfo.com', 'crunchbase.com', 'bloomberg.com',
  'thedailystar.net', 'prothomalo.com', 'daily-sun.com', 'tbsnews.net',
  'newagebd.net', 'thefinancialexpress.com.bd', 'businessstandard.com',
  'textiletoday.com.bd', 'apparelresources.com', 'just-style.com',
  'fibre2fashion.com', 'fashionatingworld.com', 'fashionunited.com',
  'bizeurope.com', 'kompass.com', 'opencorporates.com', 'globalspec.com',
  'indiamart.com', 'thomasnet.com', 'panjiva.com', 'importyeti.com',
];

function isExcluded(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '');
    return EXCLUDED_DOMAINS.some((d) => hostname === d || hostname.endsWith('.' + d));
  } catch {
    return true;
  }
}

function toHomepage(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return null;
  }
}

/** Strip noise from a company name for matching / domain building. */
export function normalizeFactoryName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[.\-–—]/g, ' ')
    .replace(
      /\b(ltd|limited|pvt|private|co|corp|inc|industries|industry|group|bd|bangladesh|ext|extension|unit|new|building|shed|annex|relocation|relocated)\b/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

// ── HTTP helpers ──────────────────────────────────────────────────────────

function fetchJson(url: string, apiKey?: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: {
          'User-Agent': 'RSC-Scanner/1.0',
          Accept: 'application/json',
          'Accept-Encoding': 'gzip',
          ...(apiKey ? { 'X-Subscription-Token': apiKey } : {}),
        },
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        const stream =
          res.headers['content-encoding'] === 'gzip'
            ? res.pipe(zlib.createGunzip())
            : (res as NodeJS.ReadableStream);
        stream.on('data', (c: Buffer) => chunks.push(c));
        stream.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            resolve(null);
          }
        });
        stream.on('error', reject);
      }
    );
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

// ── Strategy 1: Brave Search API ─────────────────────────────────────────

async function searchBrave(query: string): Promise<string | null> {
  const key = process.env.BRAVE_API_KEY;
  if (!key) return null;

  try {
    const url =
      `https://api.search.brave.com/res/v1/web/search` +
      `?q=${encodeURIComponent(query)}&count=5&result_filter=web`;

    const data = fetchJson(url, key) as Promise<{
      web?: { results?: Array<{ url: string }> };
    }>;
    const json = await data;
    const results = (json as { web?: { results?: Array<{ url: string }> } })?.web?.results ?? [];

    for (const r of results) {
      if (r.url && !isExcluded(r.url)) {
        return toHomepage(r.url);
      }
    }
  } catch {
    // fall through
  }
  return null;
}

// ── Strategy 2: Google Custom Search Engine ───────────────────────────────

async function searchGoogle(query: string): Promise<string | null> {
  const key = process.env.GOOGLE_CSE_KEY;
  const cx = process.env.GOOGLE_CSE_ID;
  if (!key || !cx) return null;

  try {
    const url =
      `https://www.googleapis.com/customsearch/v1` +
      `?key=${key}&cx=${cx}&q=${encodeURIComponent(query)}&num=5`;

    const json = await fetchJson(url) as {
      items?: Array<{ link: string }>;
    };
    const items = json?.items ?? [];

    for (const item of items) {
      if (item.link && !isExcluded(item.link)) {
        return toHomepage(item.link);
      }
    }
  } catch {
    // fall through
  }
  return null;
}

// ── Strategy 3: Domain guessing + DNS verification ────────────────────────

function buildCandidates(name: string, location?: string): string[] {
  // Strip noise words
  const stripped = name
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(
      /\b(ltd|limited|pvt|private|co|corp|inc|industries|industry|group|and|the|of|at|in|bd|bangladesh|garments|garment|apparel|apparels|textile|textiles|fashion|knitwear|sweater|woven|dyeing|spinning|composite|knit)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const words = stripped.split(' ').filter((w) => w.length > 1);
  if (words.length === 0) return [];

  const compound = words.join('');
  const hyphen = words.join('-');
  const first = words[0];
  const firstTwo = words.slice(0, 2).join('');
  const firstTwoHyphen = words.slice(0, 2).join('-');

  const bases = [compound, hyphen, first, firstTwo, firstTwoHyphen].filter(
    (b, i, arr) => b.length > 1 && arr.indexOf(b) === i
  );

  // Detect location hint for TLD selection
  const isBd =
    !location ||
    location.toLowerCase().includes('bangladesh') ||
    location.toLowerCase().includes('dhaka') ||
    location.toLowerCase().includes('bd');

  const tlds = isBd
    ? ['.com', '.com.bd', '.net', '.org', '.bd', '.io']
    : ['.com', '.net', '.org', '.co', '.io', '.biz'];

  const candidates: string[] = [];
  for (const base of bases.slice(0, 4)) {
    for (const tld of tlds) {
      candidates.push(`${base}${tld}`);
    }
  }

  return [...new Set(candidates)]; // deduplicate
}

async function dnsExists(hostname: string): Promise<boolean> {
  try {
    await dns.lookup(hostname);
    return true;
  } catch {
    return false;
  }
}

/** Quick HEAD request to verify a domain serves real content (not NXDOMAIN / parking). */
function httpCheck(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const req = https.request(
        {
          hostname: u.hostname,
          path: '/',
          method: 'HEAD',
          rejectUnauthorized: false,
          headers: { 'User-Agent': 'Mozilla/5.0' },
        },
        (res) => {
          // Accept anything < 500 (including 301/302 redirects)
          resolve((res.statusCode ?? 0) < 500);
        }
      );
      req.setTimeout(6000, () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

async function guessDomain(name: string, location?: string): Promise<string | null> {
  const candidates = buildCandidates(name, location);
  if (candidates.length === 0) return null;

  // DNS-check all candidates in parallel (fast, no bot protection)
  const dnsResults = await Promise.all(
    candidates.map(async (c) => ({ hostname: c, exists: await dnsExists(c) }))
  );

  const live = dnsResults.filter((r) => r.exists).map((r) => r.hostname);
  if (live.length === 0) return null;

  // HTTP-verify the first few live candidates to exclude parking pages
  for (const hostname of live.slice(0, 3)) {
    const url = `https://${hostname}`;
    const ok = await httpCheck(url);
    if (ok) return url;
    // try http if https failed
    const httpUrl = `http://${hostname}`;
    const okHttp = await httpCheck(httpUrl);
    if (okHttp) return httpUrl;
  }

  return null;
}

// ── Public API ────────────────────────────────────────────────────────────

export async function findCompanyWebsite(
  name: string,
  location?: string
): Promise<string | null> {
  const cleanName = name.replace(/\(.*?\)/g, '').trim();

  // Build query for API-based search
  const queryParts = [cleanName];
  if (location) queryParts.push(location);
  queryParts.push('official website');
  const query = queryParts.join(' ');

  // 1. Brave Search API
  const brave = await searchBrave(query);
  if (brave) return brave;

  // 2. Google Custom Search
  const google = await searchGoogle(query);
  if (google) return google;

  // 3. Domain guessing
  return guessDomain(cleanName, location);
}
