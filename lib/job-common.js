// Helpers shared by the job-search sources: ATS labels, dates, matching, dedupe and pay.

const KNOWN_ATS = [
  { pattern: /greenhouse\.io|job-boards\.greenhouse/i, label: 'Greenhouse' },
  { pattern: /lever\.co/i, label: 'Lever' },
  { pattern: /ashbyhq\.com|jobs\.ashby/i, label: 'Ashby' },
  { pattern: /myworkdayjobs|\.workday\.com/i, label: 'Workday' },
  { pattern: /icims\.com/i, label: 'iCIMS' },
  { pattern: /jobvite\.com/i, label: 'Jobvite' },
  { pattern: /phenompeople|phenom\.com/i, label: 'Phenom' },
];

/**
 * Identify a known ATS from a job-post URL so the UI can preferentially surface
 * a direct application link.
 * @param {string} url
 * @returns {string|null}
 */
export function detectAtsLabelFromUrl(url) {
  const text = String(url || "");
  for (const { pattern, label } of KNOWN_ATS) {
    if (pattern.test(text)) return label;
  }
  return null;
}

// ── Utilities ───────────────────────────────────────────────────────────────

/**
 * A number or all-digit value of up to 10 characters is read as Unix seconds and
 * a longer one as milliseconds (the length includes any decimal part).
 * @param {string|number|null|undefined} value
 * @returns {string} ISO timestamp, or '' when the value is empty or unreadable.
 */
export function toIsoDate(value) {
  if (value == null || value === '') return '';
  // Arbeitnow uses unix seconds; Remotive uses an ISO/date string.
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const ms = Number(value) * (String(value).length <= 10 ? 1000 : 1);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/**
 * Does a normalized job match every whitespace-delimited token in the query?
 */
export function jobMatchesQuery(job, query) {
  const tokens = String(query || '').toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    job.title, job.company, job.location, job.employment_type,
    (job.tags || []).join(' '), job.description,
  ].join(' ').toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Merge results from multiple sources and drop duplicates. A job is a duplicate
 * if it shares a normalized company+title (or exact URL) with an earlier entry.
 */
export function dedupeJobs(jobs = []) {
  const seen = new Set();
  const out = [];
  for (const job of jobs) {
    if (!job || (!job.title && !job.company && !job.url)) continue;
    const key = normalizeKey(`${job.company}|${job.title}`);
    const urlKey = String(job.url || '').trim().toLowerCase();
    if ((key && seen.has(key)) || (urlKey && seen.has(urlKey))) continue;
    if (key) seen.add(key);
    if (urlKey) seen.add(urlKey);
    out.push(job);
  }
  return out;
}

/**
 * Comparison key: lowercase letters, digits and `|` (the company|title separator
 * used by dedupeJobs); every other run of characters becomes one space.
 * @param {string} value
 * @returns {string}
 */
export function normalizeKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// ── Pay parsing / filtering ──────────────────────────────────────────────────

const ANNUAL_HOURS = 2080; // 40h × 52w, for rough annual↔hourly conversion

/**
 * Parse a salary string into a numeric range + unit.
 * "$130,000 - $176,000" → { min: 130000, max: 176000, hourly: false }
 * "$120k" → { min: 120000, max: 120000 }   "$50/hr" → { hourly: true }
 * @returns {{min:number, max:number, hourly:boolean}|null}
 */
export function parseJobPay(salary) {
  const s = String(salary || '').toLowerCase();
  if (!s) return null;
  const hourly = /\/\s*h|per hour|hourly|an hour/.test(s);
  // Require a $ prefix or an explicit k suffix to avoid matching years, benefit
  // plan numbers (401), or other unrelated digits in the salary string.
  const tokens = s.match(/\$[\d,.]+\s*k?|\b[\d,.]+\s*k\b/g);
  if (!tokens) return null;
  const vals = tokens
    .map((t) => {
      const isK = /k/.test(t);
      const num = Number(t.replace(/[$,k\s]/g, ''));
      return Number.isFinite(num) ? (isK ? num * 1000 : num) : NaN;
    })
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!vals.length) return null;
  return { min: Math.min(...vals), max: Math.max(...vals), hourly };
}

/**
 * Does a job pass a pay filter? Filter values are in thousands for annual mode
 * (90 → $90k) and dollars-per-hour for hourly mode. Jobs with no parseable
 * salary always pass (so they aren't silently hidden) unless `hideUnknown` is
 * set, in which case they are excluded when the filter is active.
 *
 * @param {object} job
 * @param {{enabled:boolean, mode:'annual'|'hourly', min:number, max:number, hideUnknown?:boolean}} filter
 */
export function jobPassesPayFilter(job, filter) {
  if (!filter || !filter.enabled) return true;
  const parsed = parseJobPay(job?.salary);
  if (!parsed) return !filter.hideUnknown;
  const toAnnual = (v, isHourly) => (isHourly ? v * ANNUAL_HOURS : v);
  const toHourly = (v, isHourly) => (isHourly ? v : v / ANNUAL_HOURS);
  let jobMin, jobMax, fMin, fMax;
  if (filter.mode === 'hourly') {
    jobMin = toHourly(parsed.min, parsed.hourly);
    jobMax = toHourly(parsed.max, parsed.hourly);
    fMin = filter.min;
    fMax = filter.max;
  } else {
    jobMin = toAnnual(parsed.min, parsed.hourly);
    jobMax = toAnnual(parsed.max, parsed.hourly);
    fMin = filter.min * 1000;
    fMax = filter.max * 1000;
  }
  return jobMax >= fMin && jobMin <= fMax;
}
