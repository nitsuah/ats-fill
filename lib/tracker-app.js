/**
 * apply-bot — tracker-app.js
 * Application records: create, read, update, delete, import and filter.
 * These run in the service worker context using chrome.storage.local.
 * Import these from tracker.js, which re-exports them.
 */

import { MAX_SCORECARD_LENGTH } from './score-ratio.js';
import { normalizeTrackerCompany, parseApplicationsCsv, normalizeApplicationStatus, normalizeEmploymentType, normalizeTrackerDate, resolvePayBand, formatSalaryRange } from './tracker-csv.js';

/**
 * Add or update an application entry in the tracker.
 *
 * @param {object} app
 * @param {string} app.company
 * @param {string} app.title
 * @param {string} app.url
 * @param {string} [app.status]     Defaults to 'filled'.
 * @param {string} [app.jd_snippet] Short snippet of the JD.
 * @returns {Promise<object>} The saved application entry.
 */
export async function addApplication(app) {
  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  const entry = upsertApplicationInList(applications, app);
  await chrome.storage.local.set({ applications });
  return entry;
}

/** Merge one app into `applications` in place (dedupe by url) and return the saved entry. */
function upsertApplicationInList(applications, app) {
  const now = new Date().toISOString();
  const normalizedStatus = normalizeApplicationStatus(app.status || 'filled');
  const existingIdx = applications.findIndex((entry) => entry.url && app.url && entry.url === app.url);
  const existing = existingIdx >= 0 ? applications[existingIdx] : {};
  const payBand = resolvePayBand({
    pay_min: app.pay_min ?? existing.pay_min,
    pay_max: app.pay_max ?? existing.pay_max,
    salary_range: app.salary_range ?? existing.salary_range,
  });

  const nextStatus = existingIdx >= 0
    ? pickHigherPriorityStatus(applications[existingIdx].status, normalizedStatus)
    : normalizedStatus;

  const entry = {
    id: existingIdx >= 0 ? applications[existingIdx].id : crypto.randomUUID(),
    company: normalizeTrackerCompany(app.company) || existing.company || '',
    title: app.title || existing.title || '',
    url: app.url || existing.url || '',
    status: nextStatus,
    sort_order: existingIdx >= 0
      ? normalizeSortOrder(applications[existingIdx].sort_order, 0)
      : getNextSortOrder(applications),
    date: normalizeTrackerDate(app.date) || existing.date || now.slice(0, 10),
    updated_at: now,
    // Where the listing came from (Job Search source id, or blank for manual /
    // on-page saves — analytics falls back to deriving it from the URL).
    source: String(app.source || existing.source || '').trim(),
    first_response_at: resolveFirstResponseAt({ current: existing, nextStatus, now }),
    jd_snippet: String(app.jd_snippet || existing.jd_snippet || '').slice(0, 300),
    description: String(app.description || existing.description || app.jd_snippet || '').slice(0, 6000),
    location: String(app.location || existing.location || 'Unknown').trim() || 'Unknown',
    employment_type: normalizeEmploymentType(app.employment_type ?? existing.employment_type),
    remote: app.remote !== undefined ? Boolean(app.remote) : Boolean(existing.remote),
    pay_min: payBand.min,
    pay_max: payBand.max,
    salary_range: formatSalaryRange(payBand.min, payBand.max) || String(app.salary_range || existing.salary_range || '').trim(),
    scorecard: String(app.scorecard || existing.scorecard || '').trim().slice(0, MAX_SCORECARD_LENGTH),
    verdict: String(app.verdict || existing.verdict || '').trim(),
    answers_generated: Boolean(app.answers_generated || existing.answers_generated),
    fill_report: app.fill_report || existing.fill_report || null,
  };

  if (existingIdx >= 0) {
    applications[existingIdx] = entry;
  } else {
    applications.push(entry);
  }

  return entry;
}

/**
 * Retrieve all tracked applications.
 * @returns {Promise<object[]>}
 */
export async function getApplications() {
  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  let changed = false;
  const migrated = applications.map((entry) => {
    const payBand = resolvePayBand(entry);
    const nextSalaryRange = formatSalaryRange(payBand.min, payBand.max) || String(entry.salary_range || '').trim();
    if (entry.pay_min === payBand.min && entry.pay_max === payBand.max && String(entry.salary_range || '') === nextSalaryRange) {
      return entry;
    }
    changed = true;
    return {
      ...entry,
      pay_min: payBand.min,
      pay_max: payBand.max,
      salary_range: nextSalaryRange,
    };
  });

  if (changed) {
    await chrome.storage.local.set({ applications: migrated });
  }

  return migrated;
}

/**
 * Update editable fields on an existing application entry.
 *
 * @param {string} id
 * @param {object} patch
 * @returns {Promise<object|null>} The updated application, or null if not found.
 */
export async function updateApplication(id, patch = {}) {
  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  const idx = applications.findIndex((a) => a.id === id);
  if (idx === -1) return null;

  const current = applications[idx];
  const now = new Date().toISOString();
  const nextStatus = patch.status !== undefined ? normalizeApplicationStatus(patch.status) : current.status;
  const nextDate = resolveSubmissionDate({ current, patch, nextStatus });
  const payBand = resolvePayBand({
    pay_min: patch.pay_min !== undefined ? patch.pay_min : current.pay_min,
    pay_max: patch.pay_max !== undefined ? patch.pay_max : current.pay_max,
    salary_range: patch.salary_range !== undefined ? patch.salary_range : current.salary_range,
  });

  const next = {
    ...current,
    company: patch.company !== undefined ? normalizeTrackerCompany(patch.company) : current.company,
    title: patch.title !== undefined ? String(patch.title || '').trim() : current.title,
    url: patch.url !== undefined ? String(patch.url || '').trim() : current.url,
    status: nextStatus,
    sort_order: patch.sort_order !== undefined
      ? normalizeSortOrder(patch.sort_order, normalizeSortOrder(current.sort_order, 0))
      : normalizeSortOrder(current.sort_order, 0),
    description: patch.description !== undefined ? String(patch.description || '').slice(0, 6000) : current.description,
    location: patch.location !== undefined ? (String(patch.location || '').trim() || 'Unknown') : (current.location || 'Unknown'),
    employment_type: patch.employment_type !== undefined ? normalizeEmploymentType(patch.employment_type) : normalizeEmploymentType(current.employment_type),
    remote: patch.remote !== undefined ? Boolean(patch.remote) : Boolean(current.remote),
    pay_min: payBand.min,
    pay_max: payBand.max,
    salary_range: formatSalaryRange(payBand.min, payBand.max) || String(current.salary_range || '').trim(),
    scorecard: patch.scorecard !== undefined ? String(patch.scorecard || '').trim().slice(0, MAX_SCORECARD_LENGTH) : current.scorecard,
    verdict: patch.verdict !== undefined ? String(patch.verdict || '').trim() : current.verdict,
    source: patch.source !== undefined ? String(patch.source || '').trim() : String(current.source || '').trim(),
    date: nextDate,
    updated_at: now,
    first_response_at: resolveFirstResponseAt({ current, patch, nextStatus, now }),
  };

  applications[idx] = next;
  await chrome.storage.local.set({ applications });
  return next;
}

/**
 * Update the status of an existing application.
 *
 * @param {string} id
 * @param {string} status
 * @returns {Promise<boolean>} true if found and updated.
 */
export async function updateApplicationStatus(id, status) {
  const updated = await updateApplication(id, { status });
  return !!updated;
}

export async function deleteApplication(id) {
  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  const idx = applications.findIndex((entry) => entry.id === id);
  if (idx === -1) return null;

  const [removed] = applications.splice(idx, 1);
  await chrome.storage.local.set({ applications });
  return removed || null;
}

export const MAX_IMPORT_CSV_CHARS = 5_000_000;

export const MAX_IMPORT_ROWS = 2000;

export async function importApplicationsFromCsv(csvText = '') {
  const text = String(csvText || '');
  if (text.length > MAX_IMPORT_CSV_CHARS) {
    throw new Error('That CSV file is too large to import.');
  }
  const parsed = parseApplicationsCsv(text);
  const accepted = parsed.items.slice(0, MAX_IMPORT_ROWS);
  const overflow = parsed.items.length - accepted.length;

  const data = await chrome.storage.local.get('applications');
  const applications = data.applications || [];
  const saved = accepted.map((item) => upsertApplicationInList(applications, item));
  if (saved.length) {
    await chrome.storage.local.set({ applications });
  }

  return {
    imported: saved.length,
    skipped: parsed.skipped + overflow,
    warnings: overflow ? [`Only the first ${MAX_IMPORT_ROWS} rows were imported.`] : parsed.warnings,
    items: saved,
  };
}

export function filterApplicationsForQuery(applications = [], query = '', options = {}) {
  const tokens = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const activeOnly = !!options.activeOnly;

  return (applications || []).filter((app) => {
    const status = normalizeApplicationStatus(app?.status);
    // "Active" means anything still in flight — every stage except the final
    // rejected/retired buckets. Later stages (interview, offer, …) stay active.
    if (activeOnly && ['rejected', 'retired'].includes(status)) {
      return false;
    }

    if (!tokens.length) {
      return true;
    }

    const haystack = [
      app?.company,
      app?.title,
      app?.location,
      app?.employment_type,
      app?.salary_range,
      app?.pay_min,
      app?.pay_max,
      app?.scorecard,
      app?.verdict,
      app?.description,
      app?.jd_snippet,
    ].join(' ').toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Statuses that mean an employer actually replied. Shared with lib/analytics.js
 * so the tracker and the analytics panel can never drift on what a "response"
 * is. Note that `retired` (job unlisted / silence) is deliberately excluded.
 */
export const RESPONSE_STATUSES = ['interview', 'offer', 'rejected'];

/**
 * Whether a status value represents an employer response.
 *
 * Used to decide when to stamp `first_response_at`. See RESPONSE_STATUSES for
 * why `retired` is excluded.
 *
 * @param {string} status Raw or normalized application status.
 * @returns {boolean} True for interview, offer, or rejected.
 */
export function isResponseApplicationStatus(status) {
  return RESPONSE_STATUSES.includes(normalizeApplicationStatus(status));
}

function normalizeSortOrder(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function getNextSortOrder(applications = []) {
  return applications.reduce((max, entry) => {
    return Math.max(max, normalizeSortOrder(entry?.sort_order, 0));
  }, 0) + 1024;
}

function pickHigherPriorityStatus(currentStatus, nextStatus) {
  const order = {
    drafted: 0,
    filled: 1,
    submitted: 2,
    interview: 3,
    offer: 4,
    rejected: 4,
  };

  const current = normalizeApplicationStatus(currentStatus);
  const next = normalizeApplicationStatus(nextStatus);
  return (order[next] ?? 0) >= (order[current] ?? 0) ? next : current;
}

// Keep date transition logic in one place so status/date behavior is easy to patch.
function resolveSubmissionDate({ current, patch, nextStatus }) {
  if (Object.prototype.hasOwnProperty.call(patch, 'date')) {
    const explicit = normalizeTrackerDate(patch.date);
    return explicit || current.date || '';
  }

  const currentDate = normalizeTrackerDate(current.date) || '';
  const previousStatus = normalizeApplicationStatus(current.status);

  // If a card moves from drafted into an active pipeline stage and no date exists,
  // seed date to today so sorting and timeline semantics stay consistent.
  if (!currentDate && previousStatus !== nextStatus && ['submitted', 'pending', 'interview', 'offer'].includes(nextStatus)) {
    return new Date().toISOString().slice(0, 10);
  }

  return currentDate;
}

/**
 * Stamp the moment an application first reached a response stage.
 *
 * Once set the value is sticky — moving a card interview → offer → rejected must
 * not reset it, because analytics measures time to the *first* reply. Entries
 * that were already sitting in a response lane before this field existed get
 * backfilled from `updated_at` rather than being stamped with today's date,
 * which would otherwise make every historical application look instantaneous.
 */
function resolveFirstResponseAt({ current = {}, patch = {}, nextStatus, now }) {
  if (Object.prototype.hasOwnProperty.call(patch, 'first_response_at')) {
    return String(patch.first_response_at || '').trim();
  }

  const existing = String(current.first_response_at || '').trim();
  if (existing) return existing;

  if (!isResponseApplicationStatus(nextStatus)) return '';

  // Already in a response lane before this patch → backfill, don't re-stamp.
  if (isResponseApplicationStatus(current.status)) {
    return String(current.updated_at || '').trim();
  }

  return now;
}
