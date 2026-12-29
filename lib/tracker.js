/**
 * apply-bot — tracker.js
 * Application tracking helpers.
 * These run in the service worker context using chrome.storage.local.
 */

import { normalizeApplicationStatus, normalizeEmploymentType, resolvePayBand, formatSalaryRange } from './tracker-csv.js';
export { normalizeTrackerCompany, parseApplicationsCsv, normalizeApplicationStatus, normalizeEmploymentType } from './tracker-csv.js';
export {
  addApplication,
  getApplications,
  updateApplication,
  updateApplicationStatus,
  deleteApplication,
  importApplicationsFromCsv,
  filterApplicationsForQuery,
  isResponseApplicationStatus,
  RESPONSE_STATUSES,
  MAX_IMPORT_CSV_CHARS,
  MAX_IMPORT_ROWS,
} from './tracker-app.js';

export function isTerminalApplicationStatus(status) {
  const normalized = normalizeApplicationStatus(status);
  return ['submitted', 'interview', 'offer', 'rejected'].includes(normalized);
}

export function deriveTrackerDetailsFromText(text = '', seed = {}) {
  const raw = String(text || '');
  const normalized = raw.replace(/\s+/g, ' ').trim();
  const locationMatch = raw.match(/(?:location|based in|work location|office location)\s*:?\s*([^\n|]+)/i);
  const salaryMatch = raw.match(/\$\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|\/hr|\/year)?\s*(?:-|–|to)\s*\$?\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|\/hr|\/year)?/);

  const location = String(seed.location || locationMatch?.[1] || '').trim() || (/\bremote\b/i.test(raw) ? 'Remote' : 'Unknown');
  const salary_range = String(seed.salary_range || salaryMatch?.[0] || '').replace(/\s+/g, ' ').trim();
  const payBand = resolvePayBand({
    pay_min: seed.pay_min,
    pay_max: seed.pay_max,
    salary_range,
  });
  const remote = seed.remote !== undefined ? Boolean(seed.remote) : /\bremote\b|hybrid|work from home|wfh/i.test(raw);

  return {
    location,
    employment_type: normalizeEmploymentType(`${seed.employment_type || ''} ${seed.title || ''} ${normalized}`),
    remote,
    pay_min: payBand.min,
    pay_max: payBand.max,
    salary_range: formatSalaryRange(payBand.min, payBand.max) || salary_range,
  };
}

// ── Duplicate detection ─────────────────────────────────────────────────────
// Two tracker rows are the same application when their URLs point at the same
// job posting, or when company AND title match and they were logged within a
// week of each other. A shared title and company alone is not enough: people
// re-apply to the same role months later, and agencies reuse titles.

const DUPLICATE_DATE_WINDOW_DAYS = 7;

// Furthest-along status wins when rows are merged. A rejection outranks an
// interview because it can only come later for the same application.
const STATUS_PROGRESS = ['drafted', 'retired', 'filled', 'pending', 'submitted', 'interview', 'rejected', 'offer'];

/**
 * A stable key for the job posting a URL points at, or '' when the URL does
 * not identify one (embedded forms carry only a one-time token).
 */
export function canonicalJobKey(url = '') {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { return ''; }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const path = parsed.pathname;

  const ghJid = parsed.searchParams.get('gh_jid');
  if (ghJid) return `greenhouse:${ghJid}`;
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const id = path.match(/\/jobs\/(\d+)/)?.[1];
    return id ? `greenhouse:${id}` : '';
  }
  if (host === 'jobs.ashbyhq.com' || host === 'jobs.lever.co') {
    const id = path.match(/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1];
    return id ? `${host === 'jobs.lever.co' ? 'lever' : 'ashby'}:${id.toLowerCase()}` : '';
  }
  // Use hostname property directly instead of substring matching (CodeQL: incomplete-url-substring-sanitization)
  if (parsed.hostname === 'linkedin.com' || parsed.hostname.endsWith('.linkedin.com')) {
    const id = path.match(/\/jobs\/view\/(\d+)/)?.[1] || parsed.searchParams.get('currentJobId');
    return id ? `linkedin:${id}` : '';
  }

  // Anything else: the posting's path without apply/confirmation steps or query.
  const cleanPath = path
    .replace(/\/(application|apply|confirmation|thank-you|thanks)\/?$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
  return cleanPath && cleanPath !== '/' ? `${host}${cleanPath}` : '';
}

function normalizeTrackerText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function daysBetween(a, b) {
  const left = Date.parse(a);
  const right = Date.parse(b);
  if (Number.isNaN(left) || Number.isNaN(right)) return Infinity;
  return Math.abs(left - right) / 86400000;
}

function isSameApplication(a, b) {
  const keyA = canonicalJobKey(a.url);
  if (keyA && keyA === canonicalJobKey(b.url)) return true;

  const companyA = normalizeTrackerText(a.company);
  const titleA = normalizeTrackerText(a.title);
  return Boolean(companyA && titleA)
    && companyA === normalizeTrackerText(b.company)
    && titleA === normalizeTrackerText(b.title)
    && daysBetween(a.date, b.date) <= DUPLICATE_DATE_WINDOW_DAYS;
}

/**
 * Group tracker rows that describe the same application.
 * @returns {object[][]} Only groups with two or more rows, oldest row first.
 */
export function findDuplicateGroups(applications = []) {
  const apps = applications.filter((app) => app && app.id);
  const parent = apps.map((_, index) => index);
  const find = (index) => (parent[index] === index ? index : (parent[index] = find(parent[index])));

  for (let i = 0; i < apps.length; i++) {
    for (let j = i + 1; j < apps.length; j++) {
      if (isSameApplication(apps[i], apps[j])) parent[find(j)] = find(i);
    }
  }

  const groups = new Map();
  apps.forEach((app, index) => {
    const root = find(index);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(app);
  });

  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => group.sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0)));
}

function statusProgress(status) {
  const index = STATUS_PROGRESS.indexOf(normalizeApplicationStatus(status));
  return index === -1 ? 0 : index;
}

function isEmptyTrackerValue(value) {
  return value === undefined || value === null || value === ''
    || (Array.isArray(value) && value.length === 0)
    || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);
}

/**
 * Merge one duplicate group into a single row: the furthest-along status is
 * kept (ties go to the most recently updated row), the earliest date is kept,
 * and any field the kept row lacks is filled from the others.
 * @returns {{ keep: object, removeIds: string[] }}
 */
export function mergeDuplicateGroup(group = []) {
  const ranked = [...group].sort((a, b) =>
    statusProgress(b.status) - statusProgress(a.status)
    || String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const [primary, ...others] = ranked;
  const keep = { ...primary };

  for (const other of others) {
    for (const [field, value] of Object.entries(other)) {
      if (field === 'id' || isEmptyTrackerValue(value)) continue;
      if (isEmptyTrackerValue(keep[field])) keep[field] = value;
    }
  }

  // Prefer a URL that names the posting over a one-time embed URL.
  if (!canonicalJobKey(keep.url)) {
    const better = others.find((other) => canonicalJobKey(other.url));
    if (better) keep.url = better.url;
  }

  const dates = group.map((app) => app.date).filter((date) => !Number.isNaN(Date.parse(date)));
  if (dates.length) keep.date = dates.sort()[0];

  return { keep, removeIds: others.map((other) => other.id) };
}

/** Merge every duplicate group in storage. Returns what changed. */
export async function removeDuplicateApplications() {
  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  const groups = findDuplicateGroups(applications);
  if (!groups.length) return { merged: 0, removed: 0, groups: [] };

  const replacements = new Map();
  const removed = new Set();
  const summary = [];
  for (const group of groups) {
    const { keep, removeIds } = mergeDuplicateGroup(group);
    replacements.set(keep.id, { ...keep, updated_at: new Date().toISOString() });
    removeIds.forEach((id) => removed.add(id));
    summary.push({ company: keep.company || '', title: keep.title || '', status: keep.status, removed: removeIds.length });
  }

  const next = applications
    .filter((app) => !removed.has(app.id))
    .map((app) => replacements.get(app.id) || app);
  await chrome.storage.local.set({ applications: next });
  return { merged: groups.length, removed: removed.size, groups: summary };
}
