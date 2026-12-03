// Multi-source job search: the source registry and searchJobs. Each source lives in its own
// job-*.js module; this file re-exports their public names.

import './utils.js';
import { dedupeJobs } from './job-common.js';
import {
  fetchRemotive,
  fetchArbeitnow,
  fetchAdzuna,
  fetchMuse,
  fetchUsaJobs,
  fetchRemoteOk,
  fetchJobicy,
  fetchWorkingNomads,
  fetchReed,
  fetchJooble,
} from './job-api-sources.js';
import { fetchHnHiring } from './job-hn.js';
import { fetchWwr, fetchRemoteCo, fetchIndeed } from './job-rss-sources.js';
import { fetchHackajob } from './job-hackajob.js';
import { buildCustomJobSources } from './job-custom-rss.js';
import { fetchLinkedInViaChrome } from './job-linkedin.js';

export {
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
  HN_ALGOLIA_ENDPOINT,
  WWR_RSS_ENDPOINT,
  REMOTECO_RSS_ENDPOINT,
  LINKEDIN_VOYAGER_ENDPOINT,
  INDEED_BASE_URL,
  INDEED_RSS_ENDPOINT,
  HACKAJOB_SITEMAP_ENDPOINT,
} from './job-endpoints.js';
export {
  detectAtsLabelFromUrl,
  jobMatchesQuery,
  dedupeJobs,
  parseJobPay,
  jobPassesPayFilter,
} from './job-common.js';
export {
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
export { normalizeHnComment } from './job-hn.js';
export {
  normalizeWwrJob,
  normalizeRemoteCoJob,
  normalizeIndeedJob,
} from './job-rss-sources.js';
export {
  normalizeHackajobJob,
  parseHackajobJsonLd,
} from './job-hackajob.js';
export { fetchJobFeedText } from './job-feed.js';
export {
  normalizeCustomRssJob,
  buildCustomJobSources,
} from './job-custom-rss.js';
export {
  normalizeLinkedInJob,
  parseLinkedInVoyagerResponse,
} from './job-linkedin.js';

/**
 * The built-in registry plus any user-configured custom sources from
 * `config.customSources`.
 */
function getAllSources(config = {}) {
  return JOB_SOURCES.concat(buildCustomJobSources(config.customSources));
}

// ── Source registry (plug-and-play) ─────────────────────────────────────────
//
// Add a new job board by appending one entry here. Each source declares:
//   id        stable key used by the UI toggle + `sources` filter
//   label     display name
//   keyless   true if it works with no credentials (enabled by default)
//   requires  human hint for what unlocks it (key/OAuth), shown when unavailable
//   available (config) => boolean  — is it usable given the user's credentials
//   run       (query, ctx) => Promise<normalizedJob[]>
// `ctx` is { doFetch, signal, config } so sources stay testable + uniform.

export const JOB_SOURCES = [
  {
    id: 'remotive',
    label: 'Remotive',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchRemotive(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'arbeitnow',
    label: 'Arbeitnow',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchArbeitnow(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'themuse',
    label: 'The Muse',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchMuse(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'adzuna',
    label: 'Adzuna',
    keyless: false,
    requires: 'Adzuna API keys (AI panel)',
    available: (config) => !!(config?.adzuna?.appId && config?.adzuna?.appKey),
    run: (q, ctx) => fetchAdzuna(q, ctx.doFetch, ctx.signal, ctx.config?.adzuna || {}),
  },
  {
    id: 'usajobs',
    label: 'USAJOBS',
    keyless: false,
    requires: 'USAJOBS email + API key (AI panel)',
    available: (config) => !!(config?.usajobs?.email && config?.usajobs?.apiKey && config?.usajobs?.headerInjection),
    run: (q, ctx) => fetchUsaJobs(q, ctx.doFetch, ctx.signal, ctx.config?.usajobs || {}),
  },
  {
    id: 'remoteok',
    label: 'Remote OK',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchRemoteOk(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'jobicy',
    label: 'Jobicy',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchJobicy(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'workingnomads',
    label: 'Working Nomads',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchWorkingNomads(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'reed',
    label: 'Reed',
    keyless: false,
    requires: 'Reed API key (AI panel)',
    available: (config) => !!(config?.reed?.apiKey),
    run: (q, ctx) => fetchReed(q, ctx.doFetch, ctx.signal, ctx.config?.reed || {}),
  },
  {
    id: 'jooble',
    label: 'Jooble',
    keyless: false,
    requires: 'Jooble API key (AI panel)',
    available: (config) => !!(config?.jooble?.apiKey),
    run: (q, ctx) => fetchJooble(q, ctx.doFetch, ctx.signal, ctx.config?.jooble || {}),
  },
  {
    id: 'hn-hiring',
    label: "HN: Who's Hiring",
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchHnHiring(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'weworkremotely',
    label: 'We Work Remotely',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchWwr(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'remoteco',
    label: 'remote.co',
    keyless: true,
    available: () => true,
    run: (q, ctx) => fetchRemoteCo(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'indeed',
    label: 'Indeed',
    keyless: false,
    available: () => true,
    run: (q, ctx) => fetchIndeed(q, ctx.doFetch, ctx.signal),
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    keyless: false,
    session: true,
    requires: 'Sign in to LinkedIn in any open browser tab',
    available: (config) => !!config?.linkedin?.sessionActive,
    run: (q, ctx) => fetchLinkedInViaChrome(q, ctx),
  },
    {
      id: 'hackajob',
      label: 'Hackajob',
      keyless: true,
      available: () => true,
      run: (q, ctx) => fetchHackajob(q, ctx.doFetch, ctx.signal),
    },
  ];

/**
 * Describe every registered source and whether it's currently usable, for the
 * UI to render togglable filter chips.
 * @param {object} [config]
 */
export function listJobSources(config = {}) {
  return getAllSources(config).map((src) => ({
    id: src.id,
    label: src.label,
    keyless: !!src.keyless,
    session: !!src.session,
    custom: !!src.custom,
    available: !!src.available(config),
    requires: src.requires || null,
  }));
}

/**
 * Resolve which sources to actually query: must be available, and (if a
 * `sources` allow-list is given) selected. With no allow-list, every available
 * source runs by default.
 */
export function resolveActiveSources(config = {}, sources) {
  return getAllSources(config).filter((src) => {
    if (Array.isArray(sources)) {
      if (!sources.includes(src.id)) return false;
      // For session-gated sources (LinkedIn), trust explicit selection
      // over the sessionActive flag — the run function handles detection.
      if (src.session) return true;
      // For non-session sources, still respect availability
      if (!src.available(config)) return false;
      return true;
    }
    if (!src.available(config)) return false;
    return true;
  });
}

/** Wrap a fetch so no board request sends cookies or reads the HTTP cache. */
function noStoreFetch(doFetch) {
  return (url, init = {}) => doFetch(url, { credentials: 'omit', cache: 'no-store', ...init });
}

/**
 * Search jobs across the selected/available sources, normalized + deduped +
 * sorted by recency.
 *
 * @param {string} query
 * @param {{ fetchImpl?: Function, limit?: number, signal?: AbortSignal,
 *           config?: object, sources?: string[] }} [opts]
 * @returns {Promise<{ jobs: object[], sources: object[] }>}
 */
export async function searchJobs(query, { fetchImpl, limit = 40, signal, config = {}, sources, chrome: chromeOpt } = {}) {
  const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
  if (!doFetch) throw new Error('No network fetch implementation is available.');

  const q = String(query || '').trim();
  const chromeGlobal = (typeof chrome !== 'undefined') ? chrome : null;
  const ctx = { doFetch: noStoreFetch(doFetch), signal, config, chrome: chromeOpt !== undefined ? chromeOpt : chromeGlobal };
  const active = resolveActiveSources(config, sources);
  if (!active.length) {
    return { jobs: [], sources: [] };
  }

  const settled = await Promise.allSettled(active.map((src) => src.run(q, ctx)));
  const jobs = [];
  const sourceStatus = [];
  settled.forEach((result, idx) => {
    const src = active[idx];
    if (result.status === 'fulfilled') {
      jobs.push(...result.value);
      sourceStatus.push({ id: src.id, name: src.label, ok: true, count: result.value.length });
    } else {
      sourceStatus.push({ id: src.id, name: src.label, ok: false, error: result.reason?.message || 'failed' });
    }
  });

  const deduped = dedupeJobs(jobs);
  deduped.sort((a, b) => (Date.parse(b.posted) || 0) - (Date.parse(a.posted) || 0));

  if (!deduped.length && sourceStatus.length && sourceStatus.every((s) => !s.ok)) {
    throw new Error('All selected job sources are unavailable right now. Try again shortly.');
  }

  return { jobs: deduped.slice(0, limit), sources: sourceStatus };
}
