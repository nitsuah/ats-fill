// Fetchers for the JSON job board APIs. Each takes the query and an injected fetch (plus its
// credentials config where needed) and resolves to normalized jobs. searchJobs passes a fetch that
// omits credentials and bypasses the cache; a direct caller's fetch is used as is.

import {
  REMOTIVE_ENDPOINT,
  ARBEITNOW_ENDPOINT,
  ADZUNA_ENDPOINT,
  USAJOBS_ENDPOINT,
  MUSE_ENDPOINT,
  REMOTEOK_ENDPOINT,
  JOBICY_ENDPOINT,
  WORKINGNOMADS_ENDPOINT,
  REED_ENDPOINT,
  JOOBLE_ENDPOINT,
} from './job-endpoints.js';
import { jobMatchesQuery } from './job-common.js';
import {
  normalizeRemotiveJob,
  normalizeArbeitnowJob,
  normalizeAdzunaJob,
  normalizeUsaJobsJob,
  normalizeMuseJob,
  normalizeRemoteOkJob,
  normalizeJobicyJob,
  normalizeWorkingNomadsJob,
  normalizeReedJob,
  normalizeJoobleJob,
} from './job-normalizers.js';

export async function fetchRemotive(query, doFetch, signal) {
  // Remotive ignores `search` (it returns the same listings for any query), so
  // the query is also applied locally, like the other sources.
  const url = `${REMOTIVE_ENDPOINT}?limit=40${query ? `&search=${encodeURIComponent(query)}` : ''}`;
  const res = await doFetch(url, { signal });
  if (!res.ok) throw new Error(`Remotive responded ${res.status}`);
  const data = await res.json();
  const jobs = (Array.isArray(data?.jobs) ? data.jobs : []).map(normalizeRemotiveJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchArbeitnow(query, doFetch, signal) {
  const res = await doFetch(ARBEITNOW_ENDPOINT, { signal });
  if (!res.ok) throw new Error(`Arbeitnow responded ${res.status}`);
  const data = await res.json();
  const jobs = (Array.isArray(data?.data) ? data.data : []).map(normalizeArbeitnowJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchAdzuna(query, doFetch, signal, cfg = {}) {
  const country = String(cfg.country || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
  const params = new URLSearchParams({
    app_id: cfg.appId,
    app_key: cfg.appKey,
    results_per_page: '40',
    'content-type': 'application/json',
  });
  if (query) params.set('what', query);
  const res = await doFetch(`${ADZUNA_ENDPOINT}/${country}/search/1?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Adzuna responded ${res.status}`);
  const data = await res.json();
  return (Array.isArray(data?.results) ? data.results : []).map((r) => normalizeAdzunaJob(r, country));
}

/**
 * @param {string} query
 * @param {Function} doFetch
 * @param {AbortSignal} [signal]
 * @returns {Promise<object[]>} Rejects when page 1 fails; a failing page 2 keeps page 1's jobs.
 */
export async function fetchMuse(query, doFetch, signal) {
  // The Muse has no free-text param, so pull the first couple of (recent) pages
  // and filter client-side. Adds non-remote US/global breadth beyond the
  // remote-only boards.
  const jobs = [];
  for (const page of [1, 2]) {
    const res = await doFetch(`${MUSE_ENDPOINT}?page=${page}`, { signal });
    if (!res.ok) {
      if (page === 1) throw new Error(`The Muse responded ${res.status}`);
      break;
    }
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    results.forEach((r) => jobs.push(normalizeMuseJob(r)));
    if (!results.length) break;
  }
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchUsaJobs(query, doFetch, signal, cfg = {}) {
  // MV3 fetch cannot inject User-Agent; require explicit headerInjection opt-in.
  if (!cfg.headerInjection) throw new Error('USAJOBS requires a header-injection workaround (declarativeNetRequest) in MV3. Enable headerInjection in settings.');
  const params = new URLSearchParams({ ResultsPerPage: '40' });
  if (query) params.set('Keyword', query);
  // USAJOBS requires Authorization-Key and the registered email as User-Agent.
  // NOTE: Chromium-based browsers silently strip User-Agent from fetch() headers
  // (Fetch spec forbidden-header list), so requests will likely fail auth in
  // extension service workers. A declarativeNetRequest rule would be needed to
  // inject this header for production use.
  const headers = { 'Authorization-Key': cfg.apiKey || '' };
  if (cfg.email) headers['User-Agent'] = cfg.email;
  const res = await doFetch(`${USAJOBS_ENDPOINT}?${params.toString()}`, { signal, headers });
  if (!res.ok) throw new Error(`USAJOBS responded ${res.status}`);
  const data = await res.json();
  const items = data?.SearchResult?.SearchResultItems;
  return (Array.isArray(items) ? items : []).map(normalizeUsaJobsJob);
}

export async function fetchRemoteOk(query, doFetch, signal) {
  // RemoteOK returns an array; first element is a legal/metadata header — skip it.
  const res = await doFetch(REMOTEOK_ENDPOINT, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Remote OK responded ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data) ? data.slice(1) : [];
  const jobs = items.map(normalizeRemoteOkJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchJobicy(query, doFetch, signal) {
  const params = new URLSearchParams({ count: '50' });
  // Jobicy supports a `tag` param for keyword search and `geo` for region.
  if (query) params.set('tag', query);
  const res = await doFetch(`${JOBICY_ENDPOINT}?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Jobicy responded ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data?.jobs) ? data.jobs : [];
  const jobs = items.map(normalizeJobicyJob);
  // Apply client-side filtering too since tag matching may be loose.
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchWorkingNomads(query, doFetch, signal) {
  const res = await doFetch(WORKINGNOMADS_ENDPOINT, { signal });
  if (!res.ok) throw new Error(`Working Nomads responded ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data) ? data : [];
  const jobs = items.map(normalizeWorkingNomadsJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

export async function fetchReed(query, doFetch, signal, cfg = {}) {
  const params = new URLSearchParams({ resultsToTake: '40' });
  if (query) params.set('keywords', query);
  if (cfg.locationName) params.set('locationName', cfg.locationName);
  // Reed uses HTTP Basic auth: API key as username, empty password.
  const credentials = btoa(`${cfg.apiKey}:`);
  const res = await doFetch(`${REED_ENDPOINT}?${params.toString()}`, {
    signal,
    headers: { Authorization: `Basic ${credentials}` },
  });
  if (!res.ok) throw new Error(`Reed responded ${res.status}`);
  const data = await res.json();
  return (Array.isArray(data?.results) ? data.results : []).map(normalizeReedJob);
}

export async function fetchJooble(query, doFetch, signal, cfg = {}) {
  const body = { keywords: query || '', location: cfg.location || '', page: '1', ResultOnPage: '20' };
  const res = await doFetch(`${JOOBLE_ENDPOINT}/${cfg.apiKey}`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Jooble responded ${res.status}`);
  const data = await res.json();
  return (Array.isArray(data?.jobs) ? data.jobs : []).map(normalizeJoobleJob);
}
