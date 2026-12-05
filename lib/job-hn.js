// HackerNews "Who is hiring?" comments as a job source.

import { cleanText, isRemoteText } from './job-text.js';
import { HN_ALGOLIA_ENDPOINT } from './job-endpoints.js';
import { toIsoDate } from './job-common.js';

// ── HackerNews Who's Hiring ──────────────────────────────────────────────────

// Cache the thread objectID to avoid refetching on repeat searches.
let _hnThreadId = null;
let _hnThreadFetchedAt = 0;
const HN_THREAD_CACHE_MS = 60 * 60 * 1000; // 60 minutes

/**
 * Normalize a raw HN Algolia comment into the common job schema.
 * Comments follow "Company | Role | Location | ..." OR "Company: Role" formats.
 */
export function normalizeHnComment(raw = {}) {
  const objectID = String(raw.objectID || raw.id || '');
  const url = `https://news.ycombinator.com/item?id=${objectID}`;
  // Strip HTML tags and entities
  const source = String(raw.comment_text || raw.text || '');
  const rawText = cleanText(source, 2000);
  // Company, role and location come from the first line or paragraph only: cleanText joins lines, so the
  // rest of the post used to run into the location.
  const header = source.split(/<p>|\r?\n/i).map((l) => cleanText(l, 2000)).find(Boolean) || '';

  let company = '';
  let title;
  let location = '';
  let remote;

  // Try pipe-delimited format first: "Company | Role | Location | ..."
  if (header.includes('|')) {
    const parts = header.split('|').map((p) => p.trim());
    company = cleanText(parts[0], 120);
    title = cleanText(parts[1] || '', 160);
    location = cleanText(parts[2] || '', 120);
    remote = isRemoteText(location, rawText);
  } else {
    // Fallback: "Company: Role" colon format
    const colonIdx = header.indexOf(':');
    if (colonIdx > 0 && colonIdx < 80) {
      company = cleanText(header.slice(0, colonIdx), 120);
      title = cleanText(header.slice(colonIdx + 1).trim(), 160);
    } else {
      // Last resort: the first line is the title
      title = cleanText(header, 160);
    }
    remote = isRemoteText(rawText);
  }

  return {
    id: `hn:${objectID}`,
    title: title || 'Untitled',
    company: company || 'Unknown',
    location: location || (remote ? 'Remote' : 'Unknown'),
    salary: '',
    remote,
    url,
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: toIsoDate(raw.created_at),
    tags: [],
    description: cleanText(rawText, 600),
  };
}

/**
 * Comments from the latest "Who is hiring?" thread.
 * @param {string} query
 * @param {Function} doFetch
 * @param {AbortSignal} [signal]
 * @returns {Promise<object[]>} [] on a non-OK response; fetch and JSON errors reject.
 */
export async function fetchHnHiring(query, doFetch, signal) {

  // Get the latest "Who is hiring?" thread (with caching)
  const now = Date.now();
  if (!_hnThreadId || (now - _hnThreadFetchedAt) > HN_THREAD_CACHE_MS) {
    const threadUrl = `${HN_ALGOLIA_ENDPOINT}/search_by_date?query=Ask%20HN%3A%20Who%20is%20hiring%3F&tags=story,ask_hn&hitsPerPage=1`;
    const threadRes = await doFetch(threadUrl, { signal });
    if (!threadRes.ok) return [];
    const threadData = await threadRes.json();
    const hits = Array.isArray(threadData?.hits) ? threadData.hits : [];
    if (!hits.length) return [];
    // Sort by created_at descending and pick the most recent
    hits.sort((a, b) => (b.created_at_i || 0) - (a.created_at_i || 0));
    _hnThreadId = hits[0].objectID;
    _hnThreadFetchedAt = now;
  }

  const commentsUrl = `${HN_ALGOLIA_ENDPOINT}?tags=comment,story_${_hnThreadId}&hitsPerPage=50${query ? `&query=${encodeURIComponent(query)}` : ''}`;
  const commentsRes = await doFetch(commentsUrl, { signal });
  if (!commentsRes.ok) return [];
  const commentsData = await commentsRes.json();
  const hits = Array.isArray(commentsData?.hits) ? commentsData.hits : [];
  return hits.map(normalizeHnComment);
}
