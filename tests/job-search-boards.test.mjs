import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  normalizeRemotiveJob,
  normalizeArbeitnowJob,
  normalizeAdzunaJob,
  normalizeUsaJobsJob,
  normalizeMuseJob,
  normalizeRemoteOkJob,
  normalizeJobicyJob,
  normalizeWorkingNomadsJob,
  normalizeReedJob,
  normalizeJoobleJob,
  normalizeHnComment,
  normalizeWwrJob,
  normalizeRemoteCoJob,
  normalizeLinkedInJob,
  normalizeHackajobJob,
  parseHackajobJsonLd,
  parseLinkedInVoyagerResponse,
  normalizeCustomRssJob,
  buildCustomJobSources,
  dedupeJobs,
  jobMatchesQuery,
  detectAtsLabelFromUrl,
  searchJobs,
  listJobSources,
  resolveActiveSources,
  parseJobPay,
  jobPassesPayFilter,
} from '../lib/job-search.js';

test('jobPassesPayFilter hides unknown-salary jobs when hideUnknown is set', () => {
  const filter = { enabled: true, mode: 'annual', min: 50, max: 200, hideUnknown: true };
  assert.equal(jobPassesPayFilter({ salary: '' }, filter), false, 'empty salary should be hidden');
  assert.equal(jobPassesPayFilter({ salary: 'competitive' }, filter), false, 'unparseable salary should be hidden');
  assert.equal(jobPassesPayFilter({ salary: '$100,000' }, filter), true, 'parseable in-range salary should pass');

  // Without hideUnknown, unknown salary still passes.
  const filterNoHide = { enabled: true, mode: 'annual', min: 50, max: 200, hideUnknown: false };
  assert.equal(jobPassesPayFilter({ salary: '' }, filterNoHide), true);
});

// ── New source tests ─────────────────────────────────────────────────────────

test('normalizeHnComment — pipe-delimited format maps correctly', () => {
  const raw = {
    objectID: '12345',
    comment_text: 'Acme Corp | Senior Engineer | Remote | Full-time | $120k-$150k',
    created_at: '2026-05-30T10:00:00Z',
  };
  const job = normalizeHnComment(raw);
  assert.equal(job.id, 'hn:12345');
  assert.equal(job.company, 'Acme Corp');
  assert.equal(job.title, 'Senior Engineer');
  assert.equal(job.location, 'Remote');
  assert.equal(job.remote, true);
  assert.equal(job.url, 'https://news.ycombinator.com/item?id=12345');
  assert.equal(job.source, "HN: Who's Hiring");
  assert.match(job.posted, /^20\d\d-/);
});

test('normalizeHnComment — colon format fallback', () => {
  const raw = {
    objectID: '67890',
    comment_text: 'WidgetCo: Looking for a Backend Developer. Must know Go.',
    created_at: '2026-06-01T08:00:00Z',
  };
  const job = normalizeHnComment(raw);
  assert.equal(job.id, 'hn:67890');
  assert.equal(job.company, 'WidgetCo');
  assert.ok(job.title.toLowerCase().includes('looking') || job.title.toLowerCase().includes('backend'));
  assert.equal(job.source, "HN: Who's Hiring");
});

test('normalizeWwrJob — title parsing splits "Category: Role at Company" correctly', () => {
  const mockItem = {
    querySelector: (sel) => {
      const data = {
        title: { textContent: 'Design & UX: Product Designer at Figma' },
        link: { textContent: 'https://weworkremotely.com/jobs/1' },
        guid: null,
        pubDate: { textContent: 'Mon, 02 Jun 2026 10:00:00 +0000' },
        description: { textContent: 'Work on design systems' },
      };
      return data[sel] || null;
    },
  };
  const job = normalizeWwrJob(mockItem);
  assert.equal(job.title, 'Product Designer');
  assert.equal(job.company, 'Figma');
  assert.equal(job.remote, true);
  assert.equal(job.source, 'We Work Remotely');
  assert.equal(job.url, 'https://weworkremotely.com/jobs/1');
});

test('normalizeRemoteCoJob — title parsing splits "Role at Company"', () => {
  const mockItem = {
    querySelector: (sel) => {
      const data = {
        title: { textContent: 'Senior Backend Engineer at Stripe' },
        link: { textContent: 'https://remote.co/job/123' },
        guid: null,
        pubDate: { textContent: 'Mon, 02 Jun 2026 10:00:00 +0000' },
        description: { textContent: 'Work on payments infrastructure' },
      };
      return data[sel] || null;
    },
  };
  const job = normalizeRemoteCoJob(mockItem);
  assert.equal(job.title, 'Senior Backend Engineer');
  assert.equal(job.company, 'Stripe');
  assert.equal(job.remote, true);
  assert.equal(job.source, 'remote.co');
});

test('normalizeCustomRssJob splits "Title at Company" and falls back to the source label', () => {
  const withCompany = {
    querySelector: (sel) => {
      const data = {
        title: { textContent: 'Program Analyst at Tennessee Department of Labor' },
        link: { textContent: 'https://jobs4tn.gov/jobs/1' },
        guid: null,
        pubDate: { textContent: 'Mon, 02 Jun 2026 10:00:00 +0000' },
        description: { textContent: 'Remote-eligible state government role.' },
      };
      return data[sel] || null;
    },
  };
  const job = normalizeCustomRssJob(withCompany, { id: 'custom-jobs4tn', label: 'JOBS4TN' });
  assert.equal(job.title, 'Program Analyst');
  assert.equal(job.company, 'Tennessee Department of Labor');
  assert.equal(job.remote, true);
  assert.equal(job.source, 'JOBS4TN');
  assert.equal(job.url, 'https://jobs4tn.gov/jobs/1');
  assert.equal(job.id, 'custom-jobs4tn:https://jobs4tn.gov/jobs/1');

  const withoutCompany = {
    querySelector: (sel) => {
      const data = {
        title: { textContent: 'Warehouse Associate' },
        link: { textContent: 'https://jobs4tn.gov/jobs/2' },
        guid: null,
        pubDate: { textContent: '' },
        description: { textContent: 'On-site, Nashville TN.' },
      };
      return data[sel] || null;
    },
  };
  const job2 = normalizeCustomRssJob(withoutCompany, { id: 'custom-jobs4tn', label: 'JOBS4TN' });
  assert.equal(job2.title, 'Warehouse Associate');
  assert.equal(job2.company, 'JOBS4TN');
  assert.equal(job2.remote, false);
});

test('buildCustomJobSources registers user-configured RSS sources as run-able entries', () => {
  const entries = buildCustomJobSources([
    { id: 'custom-jobs4tn', label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' },
    { label: '', url: '' }, // dropped — no url
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 'custom-jobs4tn');
  assert.equal(entries[0].label, 'JOBS4TN');
  assert.equal(entries[0].keyless, true);
  assert.equal(entries[0].custom, true);
  assert.equal(typeof entries[0].run, 'function');
});

test('buildCustomJobSources derives a stable id from the label when none is given', () => {
  const entries = buildCustomJobSources([{ label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' }]);
  assert.match(entries[0].id, /^custom-jobs4tn-/);

  const again = buildCustomJobSources([{ label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' }]);
  assert.equal(again[0].id, entries[0].id, 'the derived id is stable across calls for the same input');
});

test('buildCustomJobSources gives same-label sources distinct ids when their URLs differ', () => {
  const entries = buildCustomJobSources([
    { label: 'Jobs', url: 'https://a.example/rss' },
    { label: 'Jobs', url: 'https://b.example/rss' },
  ]);
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].id, entries[1].id, 'same-label sources with different URLs must not collide');
  assert.match(entries[0].id, /^custom-jobs-/);
  assert.match(entries[1].id, /^custom-jobs-/);
});

test('buildCustomJobSources drops non-https custom source URLs', () => {
  const entries = buildCustomJobSources([
    { id: 'custom-insecure', label: 'Insecure', url: 'http://insecure.example/rss' },
    { id: 'custom-secure', label: 'Secure', url: 'https://secure.example/rss' },
    { id: 'custom-bogus', label: 'Bogus', url: 'not a url' },
  ]);
  assert.deepEqual(entries.map((e) => e.id), ['custom-secure']);
});

test('listJobSources and resolveActiveSources include custom sources from config', () => {
  const config = { customSources: [{ id: 'custom-jobs4tn', label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' }] };

  const sources = listJobSources(config);
  const custom = sources.find((s) => s.id === 'custom-jobs4tn');
  assert.ok(custom, 'custom source is listed');
  assert.equal(custom.available, true);
  assert.equal(custom.custom, true);

  const active = resolveActiveSources(config).map((s) => s.id);
  assert.ok(active.includes('custom-jobs4tn'));

  // Without customSources in config, nothing custom appears.
  assert.equal(listJobSources({}).some((s) => s.custom), false);
});

test('searchJobs fetches and normalizes results from a custom RSS source', async () => {
  const rssXml = `<?xml version="1.0"?><rss><channel>
    <item>
      <title>Program Analyst at Tennessee Department of Labor</title>
      <link>https://jobs4tn.gov/jobs/1</link>
      <pubDate>Mon, 02 Jun 2026 10:00:00 +0000</pubDate>
      <description>Remote-eligible.</description>
    </item>
  </channel></rss>`;
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.hostname === 'jobs4tn.gov' || u.hostname.endsWith('.jobs4tn.gov')) {
      return { ok: true, url, headers: { get: (n) => ({ 'content-type': 'application/rss+xml', 'content-length': String(rssXml.length) })[n.toLowerCase()] ?? null }, text: async () => rssXml };
    }
    return { ok: true, json: async () => ({ jobs: [], data: [] }) };
  };
  const config = { customSources: [{ id: 'custom-jobs4tn', label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' }] };

  // fetchCustomRssSource parses the RSS body with DOMParser, which Node doesn't
  // provide natively — install jsdom's implementation for this test only.
  const originalDomParser = globalThis.DOMParser;
  globalThis.DOMParser = new JSDOM().window.DOMParser;
  try {
    const { jobs, sources } = await searchJobs('analyst', { fetchImpl, config, sources: ['custom-jobs4tn'] });
    assert.equal(sources.length, 1);
    assert.equal(sources[0].ok, true);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].source, 'JOBS4TN');
    assert.equal(jobs[0].company, 'Tennessee Department of Labor');
  } finally {
    if (originalDomParser === undefined) delete globalThis.DOMParser;
    else globalThis.DOMParser = originalDomParser;
  }
});

test('custom RSS fetch stops reading and cancels the stream once the byte budget is exceeded', async () => {
  let cancelled = false;
  let textCalled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(600_000));
      controller.enqueue(new Uint8Array(600_000));
    },
    cancel() { cancelled = true; },
  });
  const fetchImpl = async () => ({
    ok: true,
    url: 'https://jobs4tn.gov/rss',
    headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/rss+xml' : null) },
    body,
    text: async () => { textCalled = true; return ''; },
  });
  const config = { customSources: [{ id: 'custom-jobs4tn', label: 'JOBS4TN', url: 'https://jobs4tn.gov/rss' }] };
  await assert.rejects(
    () => searchJobs('analyst', { fetchImpl, config, sources: ['custom-jobs4tn'] }),
    /unavailable/i
  );
  assert.equal(cancelled, true);
  assert.equal(textCalled, false);
});

test('normalizeLinkedInJob — maps entityUrn to id and url, uses companyMap', () => {
  const raw = {
    entityUrn: 'urn:li:fsd_jobPosting:9876543',
    title: 'Staff Engineer',
    formattedLocation: 'San Francisco, CA',
    workRemoteAllowed: true,
    listedAt: 1748736000000,
    description: { text: 'Build scalable systems.' },
    companyDetails: { company: 'urn:li:fs_miniCompany:42' },
  };
  const companyMap = { 'urn:li:fs_miniCompany:42': 'Acme Corp' };
  const job = normalizeLinkedInJob(raw, companyMap);
  assert.equal(job.id, 'linkedin:9876543');
  assert.equal(job.url, 'https://www.linkedin.com/jobs/view/9876543/');
  assert.equal(job.company, 'Acme Corp');
  assert.equal(job.title, 'Staff Engineer');
  assert.equal(job.remote, true);
  assert.equal(job.atsLabel, 'LinkedIn');
  assert.equal(job.source, 'LinkedIn');
  assert.match(job.posted, /^20\d\d-/);
});

test('parseLinkedInVoyagerResponse — builds companyMap from included, returns job array', () => {
  const data = {
    included: [
      {
        $type: 'com.linkedin.voyager.dash.organization.Company',
        entityUrn: 'urn:li:fs_miniCompany:99',
        name: 'TechCorp',
      },
      {
        $type: 'com.linkedin.voyager.dash.jobs.JobPosting',
        entityUrn: 'urn:li:fsd_jobPosting:111',
        title: 'Frontend Developer',
        formattedLocation: 'Remote',
        workRemoteAllowed: true,
        listedAt: 1748736000000,
        description: { text: 'Build UIs' },
        companyDetails: { company: 'urn:li:fs_miniCompany:99' },
      },
    ],
  };
  const jobs = parseLinkedInVoyagerResponse(data);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, 'linkedin:111');
  assert.equal(jobs[0].company, 'TechCorp');
  assert.equal(jobs[0].title, 'Frontend Developer');
  assert.equal(jobs[0].source, 'LinkedIn');
});

test('listJobSources — linkedin source present, session-gated on sessionActive', () => {
  const noSession = listJobSources({});
  const linkedin = noSession.find((s) => s.id === 'linkedin');
  assert.ok(linkedin, 'linkedin source should be present');
  assert.equal(linkedin.available, false);
  assert.equal(linkedin.session, true);
  assert.equal(linkedin.keyless, false);

  const withSession = listJobSources({ linkedin: { sessionActive: true } });
  assert.equal(withSession.find((s) => s.id === 'linkedin').available, true);
});

test('listJobSources — hn-hiring, weworkremotely, remoteco present and available by default', () => {
  const sources = listJobSources({});
  const hn = sources.find((s) => s.id === 'hn-hiring');
  const wwr = sources.find((s) => s.id === 'weworkremotely');
  const rc = sources.find((s) => s.id === 'remoteco');
  assert.ok(hn, 'hn-hiring should be present');
  assert.ok(wwr, 'weworkremotely should be present');
  assert.ok(rc, 'remoteco should be present');
  assert.equal(hn.available, true);
  assert.equal(wwr.available, true);
  assert.equal(rc.available, true);
  assert.equal(hn.keyless, true);
  assert.equal(wwr.keyless, true);
  assert.equal(rc.keyless, true);
});

test('searchJobs includes Remote OK, Jobicy, and Working Nomads as default active sources', async () => {
  const queried = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const host = u.hostname;
    if (host === 'remoteok.com' || host.endsWith('.remoteok.com')) { queried.push('remoteok'); return { ok: true, json: async () => ([{ legal: true }]) }; }
    if (host === 'jobicy.com' || host.endsWith('.jobicy.com')) { queried.push('jobicy'); return { ok: true, json: async () => ({ jobs: [] }) }; }
    if (host === 'workingnomads.com' || host.endsWith('.workingnomads.com')) { queried.push('workingnomads'); return { ok: true, json: async () => ([]) }; }
    if (host === 'remotive.com' || host.endsWith('.remotive.com')) return { ok: true, json: async () => ({ jobs: [] }) };
    if (host === 'arbeitnow.com' || host.endsWith('.arbeitnow.com')) return { ok: true, json: async () => ({ data: [] }) };
    if (host === 'themuse.com' || host.endsWith('.themuse.com')) return { ok: true, json: async () => ({ results: [] }) };
    return { ok: true, json: async () => ({}) };
  };

  await searchJobs('dev', { fetchImpl });
  assert.ok(queried.includes('remoteok'), 'Remote OK not queried');
  assert.ok(queried.includes('jobicy'), 'Jobicy not queried');
  assert.ok(queried.includes('workingnomads'), 'Working Nomads not queried');
});



test('normalizeHackajobJob maps JSON-LD JobPosting to common schema', () => {
  const job = normalizeHackajobJob({
    '@type': 'JobPosting',
    title: 'Senior Engineer, Platform Services',
    description: '<p>Build <b>great</b> things &amp; ship</p>',
    url: 'https://hackajob.com/job/abc123-senior-engineer',
    identifier: { '@type': 'PropertyValue', name: 'hackajob', value: 'abc123' },
    datePosted: '2026-09-01T16:07:03Z',
    employmentType: 'FULL_TIME',
    jobLocationType: 'TELECOMMUTE',
    hiringOrganization: { '@type': 'Organization', name: 'Stord' },
    applicantLocationRequirements: { '@type': 'Country', name: 'United States' },
    baseSalary: {
      '@type': 'MonetaryAmount',
      currency: 'USD',
      value: { '@type': 'QuantitativeValue', minValue: 140000, maxValue: 190000, unitText: 'YEAR' },
    },
    skills: ['Site Reliability Engineer', 'Product Engineer'],
  });

  assert.equal(job.id, 'hackajob:abc123');
  assert.equal(job.title, 'Senior Engineer, Platform Services');
  assert.equal(job.company, 'Stord');
  assert.equal(job.location, 'United States');
  assert.equal(job.remote, true);
  assert.equal(job.source, 'Hackajob');
  assert.equal(job.employment_type, 'Full-time');
  assert.equal(job.salary, '$140k - $190k');
  assert.equal(job.salary_min, 140000);
  assert.equal(job.salary_max, 190000);
  assert.equal(job.salary_interval, 'yearly');
  assert.equal(job.posted, '2026-09-01T16:07:03.000Z');
  assert.deepEqual(job.tags, ['Site Reliability Engineer', 'Product Engineer']);
  assert.equal(job.description, 'Build great things & ship');
});

test('normalizeHackajobJob handles hourly salary and missing location', () => {
  const job = normalizeHackajobJob({
    title: 'Contract Designer',
    description: 'Remote contract role',
    url: 'https://hackajob.com/job/xyz-contract-designer',
    identifier: { value: 'xyz' },
    employmentType: 'CONTRACTOR',
    baseSalary: {
      currency: 'USD',
      value: { minValue: 60, maxValue: 80, unitText: 'HOUR' },
    },
  });

  assert.equal(job.remote, true);
  assert.equal(job.employment_type, 'Contract');
  assert.equal(job.salary, '$60 - $80/hr');
  assert.equal(job.salary_interval, 'hourly');
  assert.equal(job.location, 'Remote');
});

test('parseHackajobJsonLd extracts JobPosting from detail page HTML', () => {
  const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"Engineer","hiringOrganization":{"name":"Acme"}}</script></head></html>`;
  const parsed = parseHackajobJsonLd(html);
  assert.ok(parsed);
  assert.equal(parsed.title, 'Engineer');
  assert.equal(parsed.hiringOrganization.name, 'Acme');
});

test('parseHackajobJsonLd returns null for non-JobPosting or malformed HTML', () => {
  assert.equal(parseHackajobJsonLd('<html><body>no json</body></html>'), null);
  assert.equal(parseHackajobJsonLd('<script type="application/ld+json">{"@type":"Organization"}</script>'), null);
  assert.equal(parseHackajobJsonLd('<script type="application/ld+json">not json</script>'), null);
});

test('Hackajob source is registered and available by default', () => {
  const sources = listJobSources({});
  const hackajob = sources.find((s) => s.id === 'hackajob');
  assert.ok(hackajob, 'Hackajob source not registered');
  assert.equal(hackajob.keyless, true);
  assert.equal(hackajob.available, true);
});
