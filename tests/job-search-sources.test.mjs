import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import * as jobSearch from '../lib/job-search.js';

// Characterization of every registry source through the public facade. The
// fixture was recorded from lib/job-search.js before it was split.
const EXPECTED = JSON.parse(readFileSync(new URL('./fixtures/job-search-sources.json', import.meta.url), 'utf8'));

globalThis.DOMParser = new JSDOM('').window.DOMParser;

// Salaries are formatted with the host locale; pin it to the one the fixture was recorded in.
const toLocaleString = Number.prototype.toLocaleString;
Number.prototype.toLocaleString = function (locales, options) { return toLocaleString.call(this, locales ?? 'en-US', options); };

const rss = (items) => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const item = (title, link) => `<item><title>${title}</title><link>${link}</link><pubDate>Tue, 01 Sep 2026 10:00:00 GMT</pubDate><description>Remote engineer work. Company: Hooli&lt;br/&gt;Location: Reno, NV&lt;br/&gt;&lt;b&gt;Salary:&lt;/b&gt; $100k - $120k&lt;br/&gt;</description></item>`;
const job = { id: 1, title: 'Engineer', position: 'Engineer', jobTitle: 'Engineer', company_name: 'Acme', company: 'Acme', companyName: 'Acme', url: 'https://example.com/j/1', salary: '$90k - $110k', description: 'engineer', publication_date: '2026-09-01', created_at: 1756700000, date: '2026-09-01' };

const BODIES = [
  ['remotive.com', { jobs: [job] }],
  ['arbeitnow.com', { data: [job] }],
  ['themuse.com', { results: [{ id: 2, name: 'Engineer', company: { name: 'Muse Co' }, refs: { landing_page: 'https://example.com/m' } }] }],
  ['adzuna.com', { results: [{ id: 3, title: 'Engineer', company: { display_name: 'Adz' }, salary_min: 1000, salary_max: 2000, redirect_url: 'https://example.com/a' }] }],
  ['usajobs.gov', { SearchResult: { SearchResultItems: [{ MatchedObjectDescriptor: { PositionID: '4', PositionTitle: 'Engineer', OrganizationName: 'Agency', PositionURI: 'https://example.com/u', PositionRemuneration: [{ MinimumRange: '50000', MaximumRange: '60000', RateIntervalCode: 'PA' }] } }] } }],
  ['remoteok.com', [{ legal: true }, job]],
  ['jobicy.com', { jobs: [job] }],
  ['workingnomads.com', [job]],
  ['reed.co.uk', { results: [{ jobId: 5, jobTitle: 'Engineer', employerName: 'Reedy', jobUrl: 'https://example.com/r', minimumSalary: 1, maximumSalary: 2 }] }],
  ['jooble.org', { jobs: [{ id: 6, title: 'Engineer', company: 'Joo', link: 'https://example.com/jo', updated: '2026-09-02' }] }],
  ['search_by_date', { hits: [{ objectID: '99', created_at_i: 5 }] }],
  ['hn.algolia.com', { hits: [{ objectID: '7', comment_text: 'Initech | Engineer | Remote | $150k<p>Apply at https://jobs.lever.co/initech', created_at: '2026-09-03T00:00:00Z' }] }],
  ['weworkremotely.com', rss(item('Programming: Engineer at Figma', 'https://example.com/w'))],
  ['remote.co', rss(item('Engineer at Initrode', 'https://example.com/rc'))],
  ['indeed.com', rss(item('Engineer', 'https://www.indeed.com/viewjob?jk=abc'))],
  ['sitemap-jobs.xml', '<urlset><url><loc>https://hackajob.com/job/aaaa-1111</loc><lastmod>2026-09-04</lastmod></url><url><loc>https://hackajob.com/en-us/job/aaaa-1111</loc></url></urlset>'],
  ['hackajob.com/job/', `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', identifier: 'aaaa-1111', title: 'Engineer', hiringOrganization: { name: 'Hack' }, employmentType: 'FULL_TIME', skills: 'js, node', baseSalary: { value: { minValue: 80000, maxValue: 90000, unitText: 'YEAR' } }, datePosted: '2026-09-04' })}</script>`],
  ['feeds.example.org', rss(item('Engineer - Custom Co', 'https://example.com/c'))],
];

const CONFIG = {
  adzuna: { appId: 'id', appKey: 'key', country: 'GB' },
  usajobs: { email: 'a@example.com', apiKey: 'k', headerInjection: true },
  reed: { apiKey: 'rk', locationName: 'Leeds' },
  jooble: { apiKey: 'jk', location: 'Oslo' },
  linkedin: { sessionActive: true },
  customSources: [{ label: 'My Feed', url: 'https://feeds.example.org/jobs.rss' }],
};

function fakeFetch(requests, status = 200) {
  return async (url, init = {}) => {
    const { signal: _signal, ...rest } = init;
    requests.push({ url: String(url), init: rest });
    const found = BODIES.find(([part]) => String(url).includes(part));
    assert.ok(found, `unexpected request ${url}`);
    const body = typeof found[1] === 'string' ? found[1] : JSON.stringify(found[1]);
    const headers = { 'content-length': String(Buffer.byteLength(body)), 'content-type': 'application/rss+xml' };
    return {
      ok: status === 200, status, url: String(url),
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => JSON.parse(body),
      text: async () => body,
    };
  };
}

// LinkedIn goes through a tab message instead of fetch: record it, and refuse it on a failing run.
const fakeChrome = (requests, status) => ({
  tabs: {
    query: async () => [{ id: 1 }],
    sendMessage: async (tabId, message) => {
      requests.push({ tabId, message });
      if (status !== 200) return { success: false, error: `LinkedIn responded ${status}` };
      return { success: true, data: { included: [
        { $type: 'x.Company', entityUrn: 'urn:c:1', name: 'Linked Co' },
        { $type: 'x.JobPosting', entityUrn: 'urn:j:42', title: 'Engineer', companyDetails: { company: 'urn:c:1' }, salary: '$70/hr' },
      ] } };
    },
  },
  cookies: { get: async () => ({ value: '"ajax:1"' }) },
});

async function collect() {
  const out = {
    exports: Object.keys(jobSearch).sort(),
    sources: jobSearch.listJobSources(CONFIG),
    runs: {},
    refused: {},
  };
  for (const { id } of out.sources) {
    for (const [bucket, status] of [['refused', 503], ['runs', 200]]) {
      const requests = [];
      let result;
      try {
        result = await jobSearch.searchJobs('engineer', { sources: [id], config: structuredClone(CONFIG), fetchImpl: fakeFetch(requests, status), chrome: fakeChrome(requests, status) });
      } catch (error) {
        result = { error: error.message };
      }
      out[bucket][id] = { requests, result };
    }
  }
  return JSON.parse(JSON.stringify(out));
}

test('every source sends the same requests and returns the same jobs', async () => {
  assert.deepEqual(await collect(), EXPECTED);
});
