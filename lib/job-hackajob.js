// Hackajob, read from its sitemap and the JSON-LD on each job page.

import { cleanText, isRemoteText } from './job-text.js';
import { HACKAJOB_SITEMAP_ENDPOINT } from './job-endpoints.js';
import { detectAtsLabelFromUrl, toIsoDate, jobMatchesQuery } from './job-common.js';
import { fetchJobFeedText } from './job-feed.js';

const HACKAJOB_HOSTS = ['hackajob.com'];
const HACKAJOB_MAX_BYTES = 3_000_000;

    // ── Hackajob (sitemap + JSON-LD scraping) ────────────────────────────────────

    /**
     * Normalize a Hackajob JSON-LD JobPosting object into the common schema.
     * Hackajob has no public API; job detail pages embed standard schema.org
     * JobPosting JSON-LD. The sitemap provides URLs + lastmod dates.
     */
    export function normalizeHackajobJob(raw = {}) {
      const url = String(raw.url || '').trim();
      const uuid = String(raw.identifier?.value || raw.identifier || '');
      const id = `hackajob:${uuid || url}`;
      const title = cleanText(raw.title, 160);
      const company = cleanText(raw.hiringOrganization?.name ?? raw.hiringOrganization, 120);

      // Hackajob uses applicantLocationRequirements (Country) instead of jobLocation.
      const locReq = Array.isArray(raw.applicantLocationRequirements)
        ? raw.applicantLocationRequirements[0]
        : raw.applicantLocationRequirements;
      const location = cleanText(locReq?.name ?? locReq, 120);

      const remote = String(raw.jobLocationType || '').toUpperCase().includes('TELECOMMUTE')
        || isRemoteText(title, raw.description);

      // Parse salary from baseSalary MonetaryAmount.
      let salaryText = '';
      let salaryMin = null;
      let salaryMax = null;
      let salaryInterval = 'yearly';
      const bs = raw.baseSalary;
      if (bs && typeof bs === 'object') {
        const v = bs.value;
        const unit = String(v?.unitText || '').toUpperCase();
        const hourly = unit.includes('HOUR');
        salaryInterval = hourly ? 'hourly' : 'yearly';
        const min = Number(v?.minValue);
        const max = Number(v?.maxValue);
        if (!Number.isNaN(min) && min > 0) salaryMin = min;
        if (!Number.isNaN(max) && max > 0) salaryMax = max;
        const fmt = (n) => (hourly ? `$${n}` : `$${Math.round(n / 1000)}k`);
        if (salaryMin && salaryMax) salaryText = `${fmt(salaryMin)} - ${fmt(salaryMax)}${hourly ? '/hr' : ''}`;
        else if (salaryMin) salaryText = `${fmt(salaryMin)}${hourly ? '/hr' : ''}+`;
      }

      return {
        id,
        title: title || 'Untitled',
        company: company || 'Unknown',
        location: location || (remote ? 'Remote' : 'Unknown'),
        salary: salaryText,
        salary_min: salaryMin,
        salary_max: salaryMax,
        salary_interval: salaryInterval,
        remote,
        url,
        atsLabel: detectAtsLabelFromUrl(url),
        source: 'Hackajob',
        employment_type: normalizeEmploymentType(raw.employmentType),
        posted: toIsoDate(raw.datePosted),
        tags: Array.isArray(raw.skills)
      ? raw.skills.map((s) => cleanText(s, 80))
      : String(raw.skills || '').split(',').map((s) => cleanText(s, 80)).filter(Boolean),
        description: cleanText(raw.description, 6000),
      };
    }

    function normalizeEmploymentType(employmentType) {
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

    /**
     * Fetch Hackajob jobs. Hackajob has no public API, so we:
     *   1. Fetch the jobs sitemap (URLs + lastmod).
     *   2. Dedupe by UUID (skip /en-us/ locale variants).
     *   3. Sort by lastmod desc, take the most recent N.
     *   4. Fetch each detail page and extract the JSON-LD JobPosting.
     * @param {string} query
     * @param {Function} doFetch
     * @param {AbortSignal} signal
     */
    export async function fetchHackajob(query, doFetch, signal) {
      const text = await fetchJobFeedText(HACKAJOB_SITEMAP_ENDPOINT, {
        doFetch,
        signal,
        label: 'Hackajob sitemap',
        allowedHosts: HACKAJOB_HOSTS,
        maxBytes: HACKAJOB_MAX_BYTES,
      });

      let doc;
      try {
        doc = new DOMParser().parseFromString(text, 'text/xml');
      } catch {
        return [];
      }
      if (doc.querySelector('parsererror')) return [];

      // Collect { url, lastmod } from <url> entries, deduping by UUID.
      const seen = new Set();
      const entries = [];
      for (const urlEl of Array.from(doc.querySelectorAll('url'))) {
        const loc = urlEl.querySelector('loc')?.textContent?.trim() || '';
        if (!loc) continue;
        // Skip locale variants (e.g. /en-us/job/...) — keep the canonical /job/ URL.
        const m = loc.match(/\/job\/([0-9a-f-]+)/i);
        if (!m) continue;
        const uuid = m[1];
        if (seen.has(uuid)) continue;
        seen.add(uuid);
        const lastmod = urlEl.querySelector('lastmod')?.textContent?.trim() || '';
        entries.push({ url: loc, lastmod });
      }

      // Sort by lastmod desc (most recent first).
      entries.sort((a, b) => (Date.parse(b.lastmod) || 0) - (Date.parse(a.lastmod) || 0));

      // Fetch detail pages for the most recent jobs (cap to keep it fast).
      const MAX_DETAIL_FETCHES = 20;
      const jobs = [];
      for (const entry of entries.slice(0, MAX_DETAIL_FETCHES)) {
        if (signal?.aborted) break;
        try {
          const html = await fetchJobFeedText(entry.url, {
            doFetch,
            signal,
            label: 'Hackajob detail page',
            allowedHosts: HACKAJOB_HOSTS,
            maxBytes: HACKAJOB_MAX_BYTES,
          });
          const parsed = parseHackajobJsonLd(html);
          if (parsed) {
            parsed.url = entry.url;
            jobs.push(normalizeHackajobJob(parsed));
          }
        } catch {
          // Skip individual page failures — don't abort the whole source.
        }
      }

      return query ? jobs.filter((job) => jobMatchesQuery(job, query)) : jobs;
    }

    /**
     * Extract the first JobPosting JSON-LD object from a Hackajob detail page HTML.
     * @param {string} html
     * @returns {object|null}
     */
    export function parseHackajobJsonLd(html) {
      const m = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!m) return null;
      try {
        const data = JSON.parse(m[1]);
        if (data?.['@type'] === 'JobPosting') return data;
        // Handle @graph wrapping.
        if (Array.isArray(data?.['@graph'])) {
          const posting = data['@graph'].find((n) => n?.['@type'] === 'JobPosting');
          if (posting) return posting;
        }
      } catch {
        return null;
      }
      return null;
    }
