// LinkedIn jobs, fetched with the signed-in session through a content-script relay.

import { cleanText } from './job-text.js';
import { toIsoDate, parseJobPay } from './job-common.js';

// ── LinkedIn (session-based via content-script relay) ────────────────────────

/**
 * Normalize a LinkedIn Voyager JobPosting object from the `included` array.
 */
export function normalizeLinkedInJob(raw = {}, companyMap = {}) {
  // Extract the numeric ID from the entityUrn (e.g. "urn:li:fsd_jobPosting:1234567")
  const urn = String(raw.entityUrn || '');
  const id = urn.split(':').pop() || urn;
  const url = id ? `https://www.linkedin.com/jobs/view/${id}/` : '';
  const company = companyMap[raw.companyDetails?.company] || '';
  return {
    id: `linkedin:${id || url}`,
    title: cleanText(raw.title, 160),
    company: cleanText(company, 120),
    location: cleanText(raw.formattedLocation, 120),
    salary: raw.salary || raw.formattedSalary || '',
    remote: !!raw.workRemoteAllowed,
    url,
    atsLabel: 'LinkedIn',
    source: 'LinkedIn',
    employment_type: '',
    posted: raw.listedAt ? toIsoDate(raw.listedAt / 1000) : '',
    tags: [],
    description: cleanText(raw.description?.text, 600),
  };
}

/**
 * Build a companyMap from LinkedIn `included` objects and map JobPosting entries.
 */
export function parseLinkedInVoyagerResponse(data = {}) {
  const included = Array.isArray(data.included) ? data.included : [];

  // Build a map from company URN → company name
  const companyMap = {};
  for (const item of included) {
    if (item && typeof item.$type === 'string' && item.$type.includes('Company')) {
      const companyUrn = String(item.entityUrn || '');
      if (companyUrn && item.name) {
        companyMap[companyUrn] = cleanText(item.name, 120);
      }
    }
  }

  // Filter JobPosting objects and normalize
  return included
    .filter((item) => item && typeof item.$type === 'string' && item.$type.includes('JobPosting'))
    .map((item) => {
      const normalized = normalizeLinkedInJob(item, companyMap);

      // Add salary_range if salary is present
      if (normalized.salary) {
        const parsedPay = parseJobPay(normalized.salary);
        if (parsedPay?.min || parsedPay?.max) {
          normalized.salary_min = parsedPay.min;
          normalized.salary_max = parsedPay.max;
          normalized.salary_interval = parsedPay.hourly ? 'hourly' : 'yearly';
        }
      }

      return normalized;
    });
}

/**
 * Ask an open LinkedIn tab to run the search. After a successful reply this sets
 * `ctx.config.linkedin.sessionActive` (when that object exists), which changes
 * later source selection for a shared config.
 * @param {string} query
 * @param {{chrome: object, config?: object}} ctx
 * @returns {Promise<object[]>} Rejects without a tab, a session cookie or a successful reply.
 */
export async function fetchLinkedInViaChrome(query, ctx) {
  const chromeApi = ctx.chrome;
  if (!chromeApi) throw new Error('chrome API not available in this context.');

  // 1. Find an open LinkedIn tab
  const tabs = await chromeApi.tabs.query({ url: 'https://www.linkedin.com/*' });
  if (!tabs || !tabs.length) throw new Error('Open LinkedIn in a browser tab first.');

  const tab = tabs[0];

  // 2. Get the JSESSIONID cookie for CSRF token
  const cookie = await chromeApi.cookies.get({ url: 'https://www.linkedin.com', name: 'JSESSIONID' });
  if (!cookie) throw new Error('Sign in to LinkedIn first.');

  // Strip surrounding quotes from cookie value
  const csrfToken = String(cookie.value || '').replace(/^"|"$/g, '');

  // 3. Send message to content script
  const resp = await chromeApi.tabs.sendMessage(tab.id, {
    type: 'FETCH_LINKEDIN_JOBS',
    payload: { query, csrfToken },
  });

  if (!resp || !resp.success) {
    throw new Error(resp?.error || 'LinkedIn fetch failed via content script.');
  }

  // Update sessionActive state in config
  if (ctx.config?.linkedin) {
    ctx.config.linkedin.sessionActive = true;
  }

  return parseLinkedInVoyagerResponse(resp.data);
}
