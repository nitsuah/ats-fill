// Job description, company and title extraction from the page.
// A classic script: it shares the content-script global scope with the other content/ files and must be
// loaded before content.js (manifest.json and both injection lists in lib/utils.js).

// ── JD extraction (inlined from lib/jd-parser.js) ────────────────────────────

function extractJobInfo() {
  const hostname = location.hostname;
  let info;
  if (matchesDomain(hostname, 'greenhouse.io')) info = extractGreenhouse();
  else if (matchesDomain(hostname, 'ashbyhq.com') || matchesDomain(hostname, 'ashby.io')) info = extractAshby();
  else if (matchesDomain(hostname, 'lever.co')) info = extractLever();
  else if (matchesDomain(hostname, 'linkedin.com')) info = extractLinkedIn();
  else if (isWorkdayHost(hostname)) info = extractWorkday();
  else if (matchesDomain(hostname, 'icims.com')) info = extractICIMS();
  else if (matchesDomain(hostname, 'jobvite.com')) info = extractJobvite();
  else if (matchesDomain(hostname, 'circle.com') || matchesDomain(hostname, 'phenompeople.com')) info = extractPhenom();
  else info = extractGenericJobInfo();

  // Structured data (schema.org JobPosting) is the most reliable source for
  // salary / employment type / location, so capture it when present.
  info._ld = parseJobPostingJsonLd(readJsonLdObjects());

  return enrichJobInfo(info);
}

function isGreenhouseEmbed() {
  return matchesDomain(location.hostname, 'greenhouse.io') && /^\/embed\/job_app\/?$/.test(location.pathname);
}

/**
 * Greenhouse's embedded application (job-boards.greenhouse.io/embed/job_app)
 * has no job header; the job sits in the page's Remix data as `jobPost`.
 */
function greenhouseEmbedJob() {
  for (const script of document.scripts) {
    const text = script.textContent || '';
    const start = text.indexOf('"jobPost":{');
    if (start === -1) continue;
    const post = text.slice(start);
    const field = (name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = post.match(new RegExp(`"${escaped}":"((?:[^"\\\\]|\\\\.)*)"`)); // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - name is escaped
      try { return match ? JSON.parse(`"${match[1]}"`) : ''; } catch { return ''; }
    };
    return { title: field('title'), publicUrl: field('public_url') };
  }
  return { title: '', publicUrl: '' };
}

/**
 * URL to record for a job. The embed's own URL is a one-time token link, so an
 * embedded Greenhouse form records the company's job page: the referrer when it
 * names a page, otherwise the embed's public_url (the same job page, with gh_jid).
 */
function jobPageUrl() {
  if (!isGreenhouseEmbed()) return location.href;
  try {
    const referrer = new URL(document.referrer);
    if ((referrer.protocol === 'https:' || referrer.protocol === 'http:') && (referrer.pathname !== '/' || referrer.search)) {
      return document.referrer;
    }
  } catch { /* no referrer */ }
  return greenhouseEmbedJob().publicUrl || location.href;
}

function extractGreenhouse() {
  if (isGreenhouseEmbed()) {
    return {
      title: greenhouseEmbedJob().title || qs('#header h1, .app-title, h1')?.textContent?.trim() || '',
      jd: qs('#content, #app_body, .content')?.innerText?.trim() || extractGenericText(),
    };
  }
  return {
    title: qs('#header h1, .app-title, h1')?.textContent?.trim() || '',
    company: qs('#header .company-name, .company')?.textContent?.trim() || '',
    jd: qs('#content, #app_body, .content')?.innerText?.trim() || extractGenericText(),
  };
}

function extractAshby() {
  return {
    title: qs('h1[data-testid="job-title"], h1.ashby-job-posting-heading, h1')?.textContent?.trim() || '',
    company: qs('.ashby-application-portal-name, [data-testid="company-name"]')?.textContent?.trim() || '',
    jd: qs('.ashby-job-posting-brief-list, .ashby-job-posting-description, main')?.innerText?.trim() || extractGenericText(),
  };
}

function extractLever() {
  return {
    title: qs('.posting-header h2, h2.posting-title')?.textContent?.trim() || '',
    company: qs('.main-header-logo img')?.alt?.trim() || '',
    jd: qs('.posting-description, section.page-centered')?.innerText?.trim() || extractGenericText(),
  };
}

function extractLinkedIn() {
  return {
    title: qs('.job-details-jobs-unified-top-card__job-title, h1.t-24')?.textContent?.trim() || '',
    company: qs('.job-details-jobs-unified-top-card__company-name, a.ember-view')?.textContent?.trim() || '',
    jd: qs('#job-details, .jobs-description__content, .jobs-description-content__text')?.innerText?.trim() || extractGenericText(),
  };
}

function extractWorkday() {
  return {
    title: qs('[data-automation-id="jobPostingHeader"], h2.css-9xh9yi')?.textContent?.trim() || '',
    company: document.title.split('|')?.[1]?.trim() || '',
    jd: qs('[data-automation-id="job-description"], .css-qdtm9x')?.innerText?.trim() || extractGenericText(),
  };
}

function extractICIMS() {
  return {
    title: qs('.iCIMS_JobHeaderTitle, #iCIMS_MainColumn h1')?.textContent?.trim() || '',
    company: qs('.iCIMS_CompanyLogo img')?.alt || '',
    jd: qs('#iCIMS_JobContent, .iCIMS_JobContent')?.innerText?.trim() || extractGenericText(),
  };
}

function extractJobvite() {
  return {
    title: qs('[data-qa="job-title"], h1, .job-title')?.textContent?.trim() || '',
    company: qs('[data-qa="company-name"], .company-name')?.textContent?.trim() || '',
    jd: qs('[data-qa="job-description"], .job-description, main')?.innerText?.trim() || extractGenericText(),
  };
}

function extractPhenom() {
  return {
    title: qs('[data-ph-id="ph-page-element-page16-j5r8i0"], h1, [class*="job-title"]')?.textContent?.trim() || '',
    company: qs('[class*="company"], [data-qa="company-name"]')?.textContent?.trim() || '',
    jd: qs('[class*="job-description"], [data-qa="job-description"], main')?.innerText?.trim() || extractGenericText(),
  };
}

function extractGenericJobInfo() {
  return {
    title: qs('h1, h2')?.textContent?.trim() || '',
    company: '',
    jd: extractGenericText(),
  };
}

function enrichJobInfo(info = {}) {
  const ld = info._ld || null;
  const jd = String(info.jd || (ld && ld.description) || extractGenericText() || '');
  const locationText = firstNonEmptyText(
    info.location,
    ld && ld.location,
    extractLocationFromPage(),
    extractLocationFromText(jd),
    'Unknown'
  );

  // Company: the page's own company element, then schema.org, then the tab
  // title ("Role @ Company"), then the ATS board slug in the URL. The raw tab
  // title is never used whole: it's usually "<role> @ <company>".
  const company = cleanCompanyName(firstNonEmptyText(
    info.company,
    ld && ld.company,
    companyFromTitleText(document.title),
    companyFromUrl(location.href)
  ));

  const result = {
    ...info,
    title: cleanJobTitle(info.title || (ld && ld.title) || '', company),
    company,
    jd,
    location: locationText || 'Unknown',
    employment_type: (ld && ld.employment_type) || detectEmploymentTypeFromText(`${info.title || ''}\n${jd}`),
    remote: ld?.remote !== undefined ? ld.remote : detectRemoteFromText(`${locationText}\n${jd}`),
    salary_range: (ld && ld.salary_range) || extractSalaryRangeFromText(jd),
    // _dataSource lets the UI show a confidence hint: json-ld beats DOM scraping.
    _dataSource: ld ? 'json-ld' : 'dom',
  };
  delete result._ld;
  return result;
}

// ── Company / title cleanup ───────────────────────────────────────────────────

function isWorkdayHost(hostname) {
  return matchesDomain(hostname, 'workday.com') || matchesDomain(hostname, 'myworkdayjobs.com');
}

function collapseText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/** "Careers at Acme" / "Acme Careers" / "Acme | Jobs" → "Acme". */
function stripCareersNoise(name) {
  return collapseText(name)
    .replace(/\s+[|·–—-]\s+.*$/, '')
    .replace(/^(?:careers|jobs)\s+(?:at|@)\s+/i, '')
    .replace(/\s+(?:careers|jobs|job board|hiring)$/i, '')
    .trim();
}

/**
 * Pull the company out of a tab title such as "Staff Engineer @ Acme" or
 * "Job Application for Staff Engineer at Acme". Returns '' when the title
 * doesn't name one; a bare title is never treated as a company.
 */
function companyFromTitleText(text) {
  const t = collapseText(text);
  const match = t.match(/^job application for .+? at (.+)$/i)
    || t.match(/^.+? @ (.+)$/)
    || t.match(/^.+? at ([A-Z0-9][^|–—]*?)(?:\s+[|–—-]\s+.*)?$/);
  return match ? stripCareersNoise(match[1]) : '';
}

/** Company slug from hosted ATS board URLs (jobs.ashbyhq.com/acme/…, jobs.lever.co/acme/…, boards.greenhouse.io/acme/…). */
function companyFromUrl(href) {
  let url;
  try { url = new URL(href); } catch { return ''; }
  const host = url.hostname;
  let slug = '';
  if (matchesDomain(host, 'greenhouse.io')) slug = url.searchParams.get('for') || url.pathname.split('/')[1] || '';
  else if (matchesDomain(host, 'ashbyhq.com') || matchesDomain(host, 'lever.co')) slug = url.pathname.split('/')[1] || '';
  if (!slug || /^(?:embed|jobs?|job_app|v\d+|api)$/i.test(slug)) return '';
  return decodeURIComponent(slug)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function cleanCompanyName(name, hostname = location.hostname) {
  let text = collapseText(name);
  // A "<role> @ <company>" string that reached the company slot.
  const at = text.match(/^.+? @ (.+)$/);
  if (at) text = at[1].trim();
  // Workday's hiringOrganization carries the legal-entity code: "100 Everfox Holdings, LLC".
  if (isWorkdayHost(hostname)) text = text.replace(/^\d{2,5}\s+(?=\D)/, '');
  return text;
}

/** Drop flow-page prefixes ("My Application - …") and a trailing "at/@ <company>". */
function cleanJobTitle(title, company = '') {
  let text = collapseText(title)
    .replace(/^(?:(?:my |job )?application\s*(?:for\b|[-–—:|])|apply(?: now)? for\b)\s*/i, '');
  if (company) {
    const escaped = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - company is escaped
    text = text.replace(new RegExp(`\\s+(?:@|at|[-–—|])\\s+${escaped}$`, 'i'), '');
  }
  return text.trim();
}

// ── JSON-LD JobPosting (schema.org) — inlined pure copy of lib/jd-parser.js ────

function readJsonLdObjects() {
  const out = [];
  for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { out.push(JSON.parse(el.textContent || '')); } catch { /* ignore malformed */ }
  }
  return out;
}

function parseJobPostingJsonLd(ldObjects = []) {
  const postings = collectJobPostings(ldObjects);
  if (!postings.length) return null;
  const p = postings[0];
  return {
    title: ldText(p.title),
    company: ldText(p.hiringOrganization?.name ?? p.hiringOrganization),
    location: parseJsonLdLocation(p.jobLocation),
    employment_type: normalizeJsonLdEmploymentType(p.employmentType),
    remote: isJsonLdRemote(p),
    salary_range: parseJsonLdSalary(p.baseSalary || p.estimatedSalary),
    description: stripLdHtml(ldText(p.description)).slice(0, 6000),
    url: ldText(p.url),
    datePosted: ldText(p.datePosted),
  };
}

function collectJobPostings(ldObjects = []) {
  const out = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (Array.isArray(node['@graph'])) node['@graph'].forEach(visit);
    const type = node['@type'];
    if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) out.push(node);
  };
  (Array.isArray(ldObjects) ? ldObjects : [ldObjects]).forEach(visit);
  return out;
}

function ldText(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function stripLdHtml(value) {
  return String(value || '')
    .replace(/&(?:amp|lt|gt|nbsp|#\d+|#[xX][0-9a-fA-F]+|quot|apos);/g, (m) => {
      switch (m) {
        case "&" + "amp;": return "&";
        case "&" + "lt;": return "<";
        case "&" + "gt;": return ">";
        case "&nbsp;": return " ";
        case "&" + "quot;": return '"';
        case "&apos;": return "'";
      }
      if (m.startsWith("&#x") || m.startsWith("&#X")) {
        const cp = parseInt(m.slice(3, -1), 16);
        return cp <= 0x10FFFF ? String.fromCodePoint(cp) : " ";
      }
      if (m.startsWith("&#")) {
        const cp = parseInt(m.slice(2, -1), 10);
        return cp <= 0x10FFFF ? String.fromCodePoint(cp) : " ";
      }
      return " ";
    })
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJsonLdLocation(jobLocation) {
  const loc = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  const addr = loc?.address || loc;
  if (!addr || typeof addr !== 'object') return '';
  const country = ldText(addr.addressCountry?.name ?? addr.addressCountry);
  return [ldText(addr.addressLocality), ldText(addr.addressRegion), country].filter(Boolean).join(', ');
}

function normalizeJsonLdEmploymentType(employmentType) {
  const raw = Array.isArray(employmentType) ? employmentType[0] : employmentType;
  const t = String(raw || '').toUpperCase();
  if (!t) return '';
  if (t.includes('PART')) return 'Part-time';
  if (t.includes('CONTRACT')) return 'Contract';
  if (t.includes('INTERN')) return 'Internship';
  if (t.includes('TEMP')) return 'Temporary';
  if (t.includes('FULL')) return 'Full-time';
  return '';
}

function isJsonLdRemote(posting) {
  if (String(posting.jobLocationType || '').toUpperCase().includes('TELECOMMUTE')) return true;
  return /\bremote\b|telecommute|work from home|wfh/i.test(`${ldText(posting.title)} ${ldText(posting.description)}`);
}

function parseJsonLdSalary(baseSalary) {
  if (!baseSalary || typeof baseSalary !== 'object') return '';
  const currency = baseSalary.currency || baseSalary.currencyCode || 'USD';
  const sym = currency === 'USD' ? '$' : `${currency} `;
  const v = baseSalary.value;
  const num = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null);
  let min = null;
  let max = null;
  let unit = '';
  if (v && typeof v === 'object') {
    min = num(v.minValue);
    max = num(v.maxValue);
    unit = v.unitText || '';
    if (min == null && max == null) min = num(v.value);
  } else {
    min = num(v);
  }
  const fmt = (n) => `${sym}${Math.round(n).toLocaleString()}`;
  const suffix = /hour/i.test(String(unit)) ? '/hr' : '';
  if (min != null && max != null && min !== max) return `${fmt(min)} - ${fmt(max)}${suffix}`;
  if (min != null) return `${fmt(min)}${suffix}`;
  if (max != null) return `${fmt(max)}${suffix}`;
  return '';
}

function extractLocationFromPage() {
  const selectors = [
    '[data-automation-id="locations"]',
    '[data-testid*="location"]',
    '.posting-categories .sort-by-location',
    '.job-details-jobs-unified-top-card__tertiary-description',
    '.topcard__flavor--bullet',
    '.job-location',
    '[itemprop="jobLocation"]',
    '[class*="location"]',
  ];

  for (const selector of selectors) {
    const text = qs(selector)?.textContent?.trim();
    if (text && text.length <= 120) return text;
  }

  return '';
}

function extractLocationFromText(text = '') {
  const normalized = String(text || '');
  const match = normalized.match(/(?:location|based in|work location)\s*:?\s*([^\n|]+)/i);
  if (match?.[1]) return match[1].trim();
  return /\bremote\b/i.test(normalized) ? 'Remote' : '';
}

function detectEmploymentTypeFromText(text = '') {
  const normalized = String(text || '').toLowerCase();
  if (/part[ -]?time/.test(normalized)) return 'Part-time';
  if (/contract|contractor/.test(normalized)) return 'Contract';
  if (/intern(ship)?/.test(normalized)) return 'Internship';
  if (/temporary|temp\b/.test(normalized)) return 'Temporary';
  return 'Full-time';
}

function detectRemoteFromText(text = '') {
  return /\bremote\b|hybrid|work from home|wfh/i.test(String(text || ''));
}

function extractSalaryRangeFromText(text = '') {
  const match = String(text || '').match(/\$\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|\/hr|\/year)?\s*(?:-|–|to)\s*\$?\s?\d[\d,]*(?:\.\d+)?\s*(?:k|K|\/hr|\/year)?/);
  return match ? match[0].replace(/\s+/g, ' ').trim() : '';
}

function firstNonEmptyText(...values) {
  for (const value of values) {
    const text = String(value || '').trim();
    if (text) return text;
  }
  return '';
}

function extractGenericText() {
  const JD_KEYWORDS = ['responsibilities', 'qualifications', 'requirements', 'experience', 'skills', 'about', 'role', 'position'];
  const candidates = Array.from(document.querySelectorAll(
    'article, section, main, .job-description, [class*="description"], [id*="description"], [class*="posting"], [id*="posting"]'
  ));
  let best = null;
  let bestScore = 0;
  for (const el of candidates) {
    const text = el.innerText || '';
    if (text.length < 200) continue;
    const lower = text.toLowerCase();
    const kwHits = JD_KEYWORDS.filter((kw) => lower.includes(kw)).length;
    const score = kwHits * 100 + text.length;
    if (score > bestScore) { bestScore = score; best = text; }
  }
  return best || document.body.innerText.slice(0, 8000);
}

function qs(selector) {
  try { return document.querySelector(selector); } catch { return null; }
}
