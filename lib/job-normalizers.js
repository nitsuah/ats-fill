// Normalizers from each JSON job board API to the common job schema.

import { cleanText, isRemoteText } from './job-text.js';
import { detectAtsLabelFromUrl, toIsoDate } from './job-common.js';

/**
 * Normalize a Remotive API job into the common schema.
 */
export function normalizeRemotiveJob(raw = {}) {
  const url = String(raw.url || '').trim();
  const location = cleanText(raw.candidate_required_location || 'Remote', 120) || 'Remote';
  return {
    id: `remotive:${raw.id ?? url}`,
    title: cleanText(raw.title, 160),
    company: cleanText(raw.company_name, 120),
    location,
    salary: cleanText(raw.salary, 80),
    remote: true,
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Remotive',
    employment_type: cleanText(raw.job_type, 40),
    posted: toIsoDate(raw.publication_date),
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 8).map((t) => cleanText(t, 40)) : [],
    description: cleanText(raw.description, 600),
  };
}

/**
 * Normalize an Arbeitnow API job into the common schema.
 */
export function normalizeArbeitnowJob(raw = {}) {
  const url = String(raw.url || '').trim();
  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  const jobTypes = Array.isArray(raw.job_types) ? raw.job_types : [];
  const remote = raw.remote === true || isRemoteText(raw.location, tags.join(' '));
  return {
    id: `arbeitnow:${raw.slug ?? url}`,
    title: cleanText(raw.title, 160),
    company: cleanText(raw.company_name, 120),
    location: cleanText(raw.location, 120) || (remote ? 'Remote' : 'Unknown'),
    salary: '',
    remote,
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Arbeitnow',
    employment_type: cleanText(jobTypes[0], 40),
    posted: toIsoDate(raw.created_at),
    tags: tags.slice(0, 8).map((t) => cleanText(t, 40)),
    description: cleanText(raw.description, 600),
  };
}

const ADZUNA_CURRENCY_SYMBOL = { us: '$', gb: '£', ca: 'CA$', au: 'A$', nz: 'NZ$', de: '€', fr: '€', nl: '€', be: '€', at: '€', in: '₹', sg: 'S$', za: 'R', br: 'R$', mx: 'MX$' };

function formatAdzunaSalary(min, max, country = 'us') {
  const symbol = ADZUNA_CURRENCY_SYMBOL[String(country).toLowerCase()] ?? '';
  const lo = Number(min);
  const hi = Number(max);
  const fmt = (n) => `${symbol}${Math.round(n).toLocaleString()}`;
  if (Number.isFinite(lo) && lo > 0 && Number.isFinite(hi) && hi > 0 && hi !== lo) return `${fmt(lo)} - ${fmt(hi)}`;
  if (Number.isFinite(lo) && lo > 0) return fmt(lo);
  if (Number.isFinite(hi) && hi > 0) return fmt(hi);
  return '';
}

/**
 * Normalize an Adzuna API job into the common schema.
 */
export function normalizeAdzunaJob(raw = {}, country = 'us') {
  const url = String(raw.redirect_url || '').trim();
  const location = cleanText(raw.location?.display_name, 120) || 'Unknown';
  const employmentType = raw.contract_time === 'part_time'
    ? 'Part-time'
    : raw.contract_time === 'full_time' ? 'Full-time' : '';
  return {
    id: `adzuna:${raw.id ?? url}`,
    title: cleanText(raw.title, 160),
    company: cleanText(raw.company?.display_name, 120),
    location,
    salary: formatAdzunaSalary(raw.salary_min, raw.salary_max, country),
    remote: isRemoteText(location, raw.title, raw.description),
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Adzuna',
    employment_type: employmentType,
    posted: toIsoDate(raw.created),
    tags: [],
    description: cleanText(raw.description, 600),
  };
}

function formatUsaJobsSalary(rem = {}) {
  const min = Number(rem.MinimumRange);
  const max = Number(rem.MaximumRange);
  const fmt = (n) => `$${Math.round(n).toLocaleString()}`;
  const suffix = rem.RateIntervalCode === 'PH' ? '/hr' : '';
  if (Number.isFinite(min) && min > 0 && Number.isFinite(max) && max > 0 && max !== min) return `${fmt(min)} - ${fmt(max)}${suffix}`;
  if (Number.isFinite(min) && min > 0) return `${fmt(min)}${suffix}`;
  if (Number.isFinite(max) && max > 0) return `${fmt(max)}${suffix}`;
  return '';
}

/**
 * Normalize a USAJOBS SearchResultItem into the common schema.
 */
export function normalizeUsaJobsJob(item = {}) {
  const d = item.MatchedObjectDescriptor || item;
  const url = String(d.PositionURI || '').trim();
  const rem = Array.isArray(d.PositionRemuneration) ? d.PositionRemuneration[0] : null;
  const location = cleanText(d.PositionLocationDisplay, 120) || 'United States';
  const summary = d.UserArea?.Details?.JobSummary || '';
  const schedule = Array.isArray(d.PositionSchedule) ? cleanText(d.PositionSchedule[0]?.Name, 40) : '';
  return {
    id: `usajobs:${item.MatchedObjectId || d.PositionID || url}`,
    title: cleanText(d.PositionTitle, 160),
    company: cleanText(d.OrganizationName, 120),
    location,
    salary: rem ? formatUsaJobsSalary(rem) : '',
    remote: isRemoteText(location, d.PositionTitle, summary),
    url,
    atsLabel: detectAtsLabelFromUrl(url) || 'USAJOBS',
    source: 'USAJOBS',
    employment_type: /part/i.test(schedule) ? 'Part-time' : (schedule ? 'Full-time' : ''),
    posted: toIsoDate(d.PublicationStartDate),
    tags: [],
    description: cleanText(summary, 600),
  };
}

/**
 * Normalize a The Muse API job into the common schema.
 */
export function normalizeMuseJob(raw = {}) {
  const url = String(raw.refs?.landing_page || '').trim();
  const location = cleanText(raw.locations?.[0]?.name, 120) || 'Flexible';
  const categories = Array.isArray(raw.categories) ? raw.categories : [];
  return {
    id: `themuse:${raw.id ?? url}`,
    title: cleanText(raw.name, 160),
    company: cleanText(raw.company?.name, 120),
    location,
    salary: '',
    remote: isRemoteText(location, raw.name),
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'The Muse',
    employment_type: '',
    posted: toIsoDate(raw.publication_date),
    tags: categories.slice(0, 4).map((c) => cleanText(c?.name, 40)).filter(Boolean),
    description: cleanText(raw.contents, 600),
  };
}

/**
 * Normalize a RemoteOK API job into the common schema.
 * RemoteOK returns a JSON array; the first element is always a metadata header.
 */
export function normalizeRemoteOkJob(raw = {}) {
  const url = String(raw.url || '').trim();
  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  const salaryMin = Number(raw.salary_min);
  const salaryMax = Number(raw.salary_max);
  const currency = String(raw.currency || 'USD').toUpperCase();
  let salary = '';
  if (Number.isFinite(salaryMin) && Number.isFinite(salaryMax) && salaryMax > 0 && salaryMax !== salaryMin) {
    const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : `${currency} `;
    salary = `${sym}${Math.round(salaryMin).toLocaleString()} - ${sym}${Math.round(salaryMax).toLocaleString()}`;
  } else if (Number.isFinite(salaryMin) && salaryMin > 0) {
    const sym = currency === 'USD' ? '$' : '';
    salary = `${sym}${Math.round(salaryMin).toLocaleString()}`;
  }
  return {
    id: `remoteok:${raw.id ?? url}`,
    title: cleanText(raw.position || raw.title, 160),
    company: cleanText(raw.company, 120),
    location: cleanText(raw.location, 120) || 'Remote',
    salary,
    remote: true,
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Remote OK',
    employment_type: '',
    posted: toIsoDate(raw.epoch ? raw.epoch * 1000 : raw.date),
    tags: tags.slice(0, 8).map((t) => cleanText(t, 40)).filter(Boolean),
    description: cleanText(raw.description, 600),
  };
}

/**
 * Normalize a Jobicy API job into the common schema.
 */
export function normalizeJobicyJob(raw = {}) {
  const url = String(raw.url || '').trim();
  const industries = Array.isArray(raw.jobIndustry) ? raw.jobIndustry : [];
  const types = Array.isArray(raw.jobType) ? raw.jobType : [];
  const salaryMin = Number(raw.annualSalaryMin);
  const salaryMax = Number(raw.annualSalaryMax);
  const currency = String(raw.salaryCurrency || 'USD').toUpperCase();
  let salary = '';
  if (Number.isFinite(salaryMin) && Number.isFinite(salaryMax) && salaryMax > 0 && salaryMax !== salaryMin) {
    const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : `${currency} `;
    salary = `${sym}${Math.round(salaryMin).toLocaleString()} - ${sym}${Math.round(salaryMax).toLocaleString()}`;
  } else if (Number.isFinite(salaryMin) && salaryMin > 0) {
    salary = `$${Math.round(salaryMin).toLocaleString()}`;
  }
  const geo = cleanText(raw.jobGeo, 80) || 'Remote';
  return {
    id: `jobicy:${raw.id ?? url}`,
    title: cleanText(raw.jobTitle, 160),
    company: cleanText(raw.companyName, 120),
    location: geo,
    salary,
    remote: true,
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Jobicy',
    employment_type: cleanText(types[0], 40),
    posted: toIsoDate(raw.pubDate),
    tags: industries.slice(0, 6).map((t) => cleanText(t, 40)).filter(Boolean),
    description: cleanText(raw.jobExcerpt || raw.jobDescription, 600),
  };
}

/**
 * Normalize a Working Nomads API job into the common schema.
 */
export function normalizeWorkingNomadsJob(raw = {}) {
  const url = String(raw.url || '').trim();
  return {
    id: `workingnomads:${raw.id ?? url}`,
    title: cleanText(raw.title, 160),
    company: cleanText(raw.company_name, 120),
    location: cleanText(raw.location, 120) || 'Remote',
    salary: cleanText(raw.salary, 80),
    remote: true,
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Working Nomads',
    employment_type: '',
    posted: toIsoDate(raw.pub_date),
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 6).map((t) => cleanText(t, 40)).filter(Boolean) : [],
    description: cleanText(raw.description, 600),
  };
}

/**
 * Normalize a Reed.co.uk API job into the common schema.
 */
export function normalizeReedJob(raw = {}) {
  const url = String(raw.jobUrl || raw.applicationUrl || '').trim();
  const min = Number(raw.minimumSalary);
  const max = Number(raw.maximumSalary);
  let salary = '';
  if (Number.isFinite(min) && min > 0 && Number.isFinite(max) && max > 0 && max !== min) {
    salary = `£${Math.round(min).toLocaleString()} - £${Math.round(max).toLocaleString()}`;
  } else if (Number.isFinite(min) && min > 0) {
    salary = `£${Math.round(min).toLocaleString()}`;
  } else if (Number.isFinite(max) && max > 0) {
    salary = `£${Math.round(max).toLocaleString()}`;
  }
  const contractType = String(raw.contractType || '').toLowerCase();
  let employment_type = '';
  if (raw.fullTime) employment_type = 'Full-time';
  else if (raw.partTime) employment_type = 'Part-time';
  else if (/contract/.test(contractType)) employment_type = 'Contract';
  else if (/temp/.test(contractType)) employment_type = 'Temporary';
  return {
    id: `reed:${raw.jobId ?? url}`,
    title: cleanText(raw.jobTitle, 160),
    company: cleanText(raw.employerName, 120),
    location: cleanText(raw.locationName, 120) || 'United Kingdom',
    salary,
    remote: isRemoteText(raw.locationName, raw.jobTitle, raw.jobDescription),
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Reed',
    employment_type,
    posted: toIsoDate(raw.date || raw.expirationDate),
    tags: [],
    description: cleanText(raw.jobDescription, 600),
  };
}

/**
 * Normalize a Jooble API job into the common schema.
 */
export function normalizeJoobleJob(raw = {}) {
  const url = String(raw.link || '').trim();
  return {
    id: `jooble:${url || raw.title}`,
    title: cleanText(raw.title, 160),
    company: cleanText(raw.company, 120),
    location: cleanText(raw.location, 120) || 'Unknown',
    salary: cleanText(raw.salary, 80),
    remote: isRemoteText(raw.location, raw.title, raw.snippet),
    url,
    atsLabel: detectAtsLabelFromUrl(url),
    source: 'Jooble',
    employment_type: cleanText(raw.type, 40),
    posted: toIsoDate(raw.updated),
    tags: [],
    description: cleanText(raw.snippet, 600),
  };
}
