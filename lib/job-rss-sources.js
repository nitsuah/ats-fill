// RSS job boards: We Work Remotely, remote.co and Indeed.

import { cleanText, decodeHtmlEntities, isRemoteText } from './job-text.js';
import { WWR_RSS_ENDPOINT, REMOTECO_RSS_ENDPOINT, INDEED_BASE_URL } from './job-endpoints.js';
import { detectAtsLabelFromUrl, toIsoDate, jobMatchesQuery, parseJobPay } from './job-common.js';

// ── We Work Remotely ─────────────────────────────────────────────────────────

/**
 * Normalize a WWR RSS <item> DOM element into the common job schema.
 * Title format: "Design & UX: Product Designer at Figma"
 */
export function normalizeWwrJob(item) {
  const titleRaw = cleanText(item.querySelector?.('title')?.textContent || '', 300);
  const link = cleanText(item.querySelector?.('link')?.textContent || item.querySelector?.('guid')?.textContent || '', 500);
  const pubDate = item.querySelector?.('pubDate')?.textContent || '';
  const description = cleanText(item.querySelector?.('description')?.textContent || '', 600);

  // Split on " at " to get "Category: Role" and company
  const atIdx = titleRaw.lastIndexOf(' at ');
  let rolePart = titleRaw;
  let company = '';
  if (atIdx > 0) {
    rolePart = titleRaw.slice(0, atIdx).trim();
    company = titleRaw.slice(atIdx + 4).trim();
  }

  // Strip the category prefix before the colon: "Design & UX: Product Designer" → "Product Designer"
  const colonIdx = rolePart.indexOf(':');
  const title = colonIdx >= 0 ? rolePart.slice(colonIdx + 1).trim() : rolePart;

  return {
    id: `wwr:${link || titleRaw}`,
    title: cleanText(title, 160),
    company: cleanText(company, 120),
    location: 'Remote',
    salary: '',
    remote: true,
    url: link,
    atsLabel: detectAtsLabelFromUrl(link),
    source: 'We Work Remotely',
    employment_type: '',
    posted: toIsoDate(pubDate),
    tags: [],
    description,
  };
}

export async function fetchWwr(query, doFetch, signal) {

  const res = await doFetch(WWR_RSS_ENDPOINT, { signal });
  if (!res.ok) return [];
  const text = await res.text();
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'text/xml');
  } catch {
    return [];
  }
  const parseError = doc.querySelector('parsererror');
  if (parseError) return [];
  const items = Array.from(doc.querySelectorAll('item'));
  const jobs = items.map(normalizeWwrJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

// ── remote.co ────────────────────────────────────────────────────────────────

/**
 * Normalize a remote.co RSS <item> DOM element into the common job schema.
 * Standard WordPress RSS. Title: "Role at Company".
 */
export function normalizeRemoteCoJob(item) {
  const titleRaw = cleanText(item.querySelector?.('title')?.textContent || '', 300);
  const link = cleanText(item.querySelector?.('link')?.textContent || item.querySelector?.('guid')?.textContent || '', 500);
  const pubDate = item.querySelector?.('pubDate')?.textContent || '';
  const description = cleanText(item.querySelector?.('description')?.textContent || '', 600);

  const atIdx = titleRaw.lastIndexOf(' at ');
  let title = titleRaw;
  let company = '';
  if (atIdx > 0) {
    title = titleRaw.slice(0, atIdx).trim();
    company = titleRaw.slice(atIdx + 4).trim();
  }

  return {
    id: `remoteco:${link || titleRaw}`,
    title: cleanText(title, 160),
    company: cleanText(company, 120),
    location: 'Remote',
    salary: '',
    remote: true,
    url: link,
    atsLabel: detectAtsLabelFromUrl(link),
    source: 'remote.co',
    employment_type: '',
    posted: toIsoDate(pubDate),
    tags: [],
    description,
  };
}

export async function fetchRemoteCo(query, doFetch, signal) {

  const res = await doFetch(REMOTECO_RSS_ENDPOINT, { signal });
  if (!res.ok) return [];
  const text = await res.text();
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'text/xml');
  } catch {
    return [];
  }
  const parseError = doc.querySelector('parsererror');
  if (parseError) return [];
  const items = Array.from(doc.querySelectorAll('item'));
  const jobs = items.map(normalizeRemoteCoJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

// ── Indeed (RSS-based) ──────────────────────────────────────────────────────────

export async function fetchIndeed(query, doFetch, signal) {

  const searchUrl = new URL(`${INDEED_BASE_URL}/rss`);
  if (query) {
    searchUrl.searchParams.set('q', query);
  }
  searchUrl.searchParams.set('l', ''); // location empty for all
  searchUrl.searchParams.set('radius', '50');
  searchUrl.searchParams.set('sort', 'date');

  const res = await doFetch(searchUrl.toString(), { signal });
  if (!res.ok) return [];

  const text = await res.text();
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'text/xml');
  } catch {
    return [];
  }
  const parseError = doc.querySelector('parsererror');
  if (parseError) return [];

  const items = Array.from(doc.querySelectorAll('item'));
  const jobs = items.map(normalizeIndeedJob);
  return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
}

/**
 * Normalize an Indeed RSS item to common schema.
 */
export function normalizeIndeedJob(item) {
  const title = cleanText(item.querySelector('title')?.textContent, 160);
  const link = item.querySelector('link')?.textContent || '';
  const description = cleanText(item.querySelector('description')?.textContent || '', 6000);

  // Indeed RSS items often have company, location, and salary info in the description.
  // Extract from raw description text before cleaning, to preserve context.
  const rawDescriptionText = item.querySelector('description')?.textContent || '';

  // First, decode HTML entities in raw description for accurate regex matching
  // Use decodeHtmlEntities which preserves HTML structure for regex matching (CodeQL: identity-replacement)
  const decodedDescription = decodeHtmlEntities(rawDescriptionText);

  let company = 'Indeed'; // Default to Indeed if not found
  // Match "Company: Name" or "Employer: Name", handling <b> tags and <br/> or end of string
  // Patterns: <b>Company:</b> Name<br/> or Company: Name<br/>
  const companyMatch = decodedDescription.match(/(?:<b>)?(?:Company|Employer)[:\s]*(?:<\/b>)?[:\s]*([^<]+?)(?:<br\s*\/?>|$)/i);
  if (companyMatch && companyMatch[1].trim() !== '') {
    company = cleanText(companyMatch[1], 120);
  } else {
    // Fallback: use the fallthrough patterns
    const roleAtMatch = decodedDescription.match(/Role\s+at\s+([^<]+?)(?:\s*(?:<br\s*\/?>|\s*$))/i);
    if (roleAtMatch && roleAtMatch[1].trim() !== '') {
      company = cleanText(roleAtMatch[1], 120);
    } else {
      // Fallback: try to find company in title or description
      const titleOrDesc = `${title} ${description}`;
      const atCompanyMatch = titleOrDesc.match(/at\s+([A-Z][A-Za-z0-9\s&.,'-]+)(?:\s+-\s+|\s+\||\s+\(|<|$)/i);
      if (atCompanyMatch && atCompanyMatch[1].trim() !== '') {
        company = cleanText(atCompanyMatch[1], 120);
      } else {
        // Last resort: if title includes " at Company", use that
        const titleAtMatch = title.match(/(?:at)\s+([A-Za-z0-9\s&.,'-]+)$/i);
        if (titleAtMatch && titleAtMatch[1].trim() !== '') {
          company = cleanText(titleAtMatch[1], 120);
        }
      }
    }
  }

  let location = 'Various';
  // Only assign when an explicit marker (Location/location/Place) is present.
  // Avoids matching company names or unlabeled text from the title.
  const locationMatch = decodedDescription.match(/(?:<b>)?(?:Location|Place)[:\s]*(?:<\/b>)?[\s:]*([^<]+?)(?:<br\s*\/?>|$)/i);
  if (locationMatch && locationMatch[1].trim() !== '') {
    location = cleanText(locationMatch[1], 120);
  } else {
    // Tight fallback: only match title suffixes ending with US state or Remote
    const titleLocationMatch = title.match(/(?:in|at)\s+(Remote|[A-Za-z\s]+(?:,\s*[A-Z]{2}))$/i);
    if (titleLocationMatch) {
      location = cleanText(titleLocationMatch[1], 120);
    }
  }

  const remote = isRemoteText(title, description, rawDescriptionText, location);

  let salaryText = '';
  let parsedSalary = null;
  // Use decodedDescription which has HTML entities decoded
  const salaryMatch = decodedDescription.match(/<b>Salary:<\/b>\s*([^<]+?)(?:<br\s*\/?>|$)/i);
  if (salaryMatch) {
    salaryText = salaryMatch[1];
    parsedSalary = parseJobPay(salaryText);
  }

  // Safely parse link — malformed URLs must not abort normalization
  let jobId;
  try {
    const urlObj = new URL(link);
    jobId = urlObj.searchParams.get('jk') || link.split('/').pop()?.split('?')[0];
  } catch {
    jobId = null;
  }
  if (!jobId) jobId = item.querySelector('guid')?.textContent || `${title}-${company}`.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const id = `indeed:${jobId}`;

  const pubDate = item.querySelector('pubDate')?.textContent;

  return {
    id: id,
    title: cleanText(title, 160),
    company: company,
    location: location,
    salary: cleanText(salaryText, 60),
    salary_min: parsedSalary?.min,
    salary_max: parsedSalary?.max,
    salary_interval: parsedSalary ? (parsedSalary.hourly ? 'hourly' : 'yearly') : 'yearly',
    remote,
    url: link,
    atsLabel: detectAtsLabelFromUrl(link),
    source: 'Indeed',
    employment_type: '',
    posted: pubDate ? toIsoDate(pubDate) : '',
    tags: [],
    description: cleanText(description, 6000),
  };
}
