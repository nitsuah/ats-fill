// User-configured RSS job sources.

import { cleanText, isRemoteText } from './job-text.js';
import { checkFeedUrl } from './feed-hosts.js';
import { detectAtsLabelFromUrl, toIsoDate, jobMatchesQuery, normalizeKey } from './job-common.js';
import { JOB_FEED_HOSTS, normalizeHost, fetchJobFeedText } from './job-feed.js';

    // ── Custom user-configured RSS sources ───────────────────────────────────────
//
// Lets a user point the search panel at any RSS-based job board the built-in
// registry doesn't cover — a state workforce board (e.g. JOBS4TN.gov), a
// niche ATS feed, an internal careers RSS, etc. The search criteria usually
// live in the feed URL itself (most boards' RSS endpoints accept query
// params), so "search criteria" here means "the URL you paste already
// encodes what you searched for."

/**
 * Normalize a generic RSS <item> DOM element into the common job schema.
 * Unlike the WWR/remote.co normalizers, the title format of an arbitrary
 * board is unknown, so this only splits recognizable "Title at Company" /
 * "Title - Company" suffixes and otherwise falls back to the raw title with
 * the source label standing in for company.
 * @param {Element} item
 * @param {{id:string, label:string}} sourceMeta
 */
export function normalizeCustomRssJob(item, sourceMeta = {}) {
  const titleRaw = cleanText(item.querySelector?.('title')?.textContent || '', 300);
  const link = cleanText(item.querySelector?.('link')?.textContent || item.querySelector?.('guid')?.textContent || '', 500);
  const pubDate = item.querySelector?.('pubDate')?.textContent || '';
  const description = cleanText(item.querySelector?.('description')?.textContent || '', 600);

  let title = titleRaw;
  let company = '';
  const atIdx = titleRaw.lastIndexOf(' at ');
  const dashIdx = titleRaw.lastIndexOf(' - ');
  if (atIdx > 0) {
    title = titleRaw.slice(0, atIdx).trim();
    company = titleRaw.slice(atIdx + 4).trim();
  } else if (dashIdx > 0) {
    title = titleRaw.slice(0, dashIdx).trim();
    company = titleRaw.slice(dashIdx + 3).trim();
  }

  const remote = isRemoteText(titleRaw, description);
  const sourceLabel = sourceMeta.label || 'Custom Source';

  return {
    id: `${sourceMeta.id || 'custom'}:${link || titleRaw}`,
    title: cleanText(title, 160) || 'Untitled',
    company: cleanText(company, 120) || sourceLabel,
    location: remote ? 'Remote' : 'Unknown',
    salary: '',
    remote,
    url: link,
    atsLabel: detectAtsLabelFromUrl(link),
    source: sourceLabel,
    employment_type: '',
    posted: toIsoDate(pubDate),
    tags: [],
    description,
  };
}

const CUSTOM_FEED_CONTENT_TYPES = ['xml', 'rss', 'atom'];

async function fetchCustomRssSource(sourceMeta, query, doFetch, signal, config = {}) {
  const label = sourceMeta.label || 'Custom source';
  let url = sourceMeta.url;
  // Re-checked on every fetch so a stored feed follows the current setting.
  const check = checkFeedUrl(url, { allowLocalNetwork: config.allowLocalNetworkFeeds === true });
  if (!check.ok) throw new Error(`${label}: ${check.error}`);
  if (query) {
    try {
      const u = new URL(url);
      if (!u.searchParams.has('q') && !u.searchParams.has('query') && !u.searchParams.has('keywords')) {
        u.searchParams.set('q', query);
      }
      url = u.toString();
    } catch {
      // Not an absolute URL we can safely append params to — fetch as-is.
    }
  }
  // The configured host is allowed by the user's own choice; a www. host also
  // allows its apex, since feeds often move between the two.
  const configuredHost = normalizeHost(new URL(sourceMeta.url).hostname);
  const configuredAllowances = [configuredHost];
  if (configuredHost.startsWith('www.')) configuredAllowances.push(configuredHost.slice(4));
  const text = await fetchJobFeedText(url, {
    doFetch,
    signal,
    label,
    redirect: 'error',
    protocols: check.localNetwork ? ['https:', 'http:'] : ['https:'],
    contentTypes: CUSTOM_FEED_CONTENT_TYPES,
    allowedHosts: [...JOB_FEED_HOSTS, ...configuredAllowances],
  });
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'text/xml');
  } catch {
    return [];
  }
  if (doc.querySelector('parsererror')) return [];
  const items = Array.from(doc.querySelectorAll('item'));
  const jobs = items.map((item) => normalizeCustomRssJob(item, sourceMeta));
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

/**
 * Short, deterministic FNV-1a hash (base36) used to disambiguate fallback
 * source IDs derived from user-editable text (labels, URLs).
 * @param {string} value
 * @returns {string}
 */
function shortHash(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Build source-registry-shaped entries from user-configured custom RSS
 * sources so they merge into the same search/filter machinery as the
 * built-in boards. Unusable URLs (not https for a public host, embedded
 * credentials, unparseable) are dropped rather than registered. Local-network
 * feeds stay registered but refuse to run unless `allowLocalNetworkFeeds` is
 * set in the search config.
 * @param {Array<{id?:string, label:string, url:string}>} customSources
 */
export function buildCustomJobSources(customSources = []) {
  if (!Array.isArray(customSources)) return [];
  return customSources
    .filter((s) => s && String(s.url || '').trim() && checkFeedUrl(String(s.url).trim(), { allowLocalNetwork: true }).ok)
    .map((s) => {
      const label = cleanText(s.label, 60) || 'Custom Source';
      const url = String(s.url).trim();
      // Two sources can share a label (e.g. both called "Jobs") but point at
      // different URLs; a label-only fallback ID would collide and make
      // resolveActiveSources() activate both under one id. Mix in a short
      // hash of the URL so same-label sources still get distinct, stable ids.
      const id = String(s.id || `custom-${normalizeKey(label).replace(/\s+/g, '-')}-${shortHash(url)}`);
      const meta = { id, label, url };
      return {
        id,
        label,
        keyless: true,
        custom: true,
        available: () => true,
        run: (q, ctx) => fetchCustomRssSource(meta, q, ctx.doFetch, ctx.signal, ctx.config),
      };
    });
}
