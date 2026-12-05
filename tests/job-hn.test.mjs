import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHnComment, fetchHnHiring } from '../lib/job-hn.js';

test('normalizeHnComment — pipe-delimited format extracts company, title, location', () => {
  const raw = {
    objectID: '123',
    comment_text: 'Acme Corp | Senior Engineer | San Francisco, CA',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  assert.deepEqual(job, {
    id: 'hn:123',
    title: 'Senior Engineer',
    company: 'Acme Corp',
    location: 'San Francisco, CA',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=123',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'Acme Corp | Senior Engineer | San Francisco, CA',
    salary: '',
  });
});

test('normalizeHnComment — pipe format with only company and title', () => {
  const raw = {
    objectID: '456',
    comment_text: 'Startup Inc | React Developer',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  assert.deepEqual(job, {
    id: 'hn:456',
    title: 'React Developer',
    company: 'Startup Inc',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=456',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'Startup Inc | React Developer',
    salary: '',
  });
});

test('normalizeHnComment — colon format fallback', () => {
  const raw = {
    objectID: '789',
    comment_text: 'RemoteCorp: Backend Engineer',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  assert.deepEqual(job, {
    id: 'hn:789',
    title: 'Backend Engineer',
    company: 'RemoteCorp',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=789',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'RemoteCorp: Backend Engineer',
    salary: '',
  });
});

test('normalizeHnComment — colon at start treated as invalid, falls back to first line', () => {
  const raw = {
    objectID: '111',
    comment_text: ':Invalid colon start',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  console.log('DEBUG colon-at-start:', JSON.stringify(job, null, 2));
  // The actual behavior: title includes the leading colon because colon at index 0 is not treated as separator
  assert.deepEqual(job, {
    id: 'hn:111',
    title: ':Invalid colon start',
    company: 'Unknown',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=111',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: ':Invalid colon start',
    salary: '',
  });
});

test('normalizeHnComment — colon after 80 chars treated as invalid, falls back to first line', () => {
  const raw = {
    objectID: '222',
    comment_text: 'A'.repeat(81) + ': Role',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  assert.deepEqual(job, {
    id: 'hn:222',
    title: 'A'.repeat(81) + ': Role',
    company: 'Unknown',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=222',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'A'.repeat(81) + ': Role',
    salary: '',
  });
});

test('normalizeHnComment — multiline falls back to first line', () => {
  const raw = {
    objectID: '333',
    comment_text: 'First line\nSecond line',
    created_at: 1704067200,
  };
  const job = normalizeHnComment(raw);
  assert.deepEqual(job, {
    id: 'hn:333',
    title: 'First line',
    company: 'Unknown',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=333',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'First line Second line',
    salary: '',
  });
});

test('normalizeHnComment — empty input returns defaults', () => {
  const job = normalizeHnComment({});
  assert.deepEqual(job, {
    id: 'hn:',
    title: 'Untitled',
    company: 'Unknown',
    location: 'Unknown',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '',
    tags: [],
    description: '',
    salary: '',
  });
});

test('fetchHnHiring — caches thread, calls comments with query, normalizes results', async () => {
  let callCount = 0;
  const urls = [];

  const mockDoFetch = async (url) => {
    urls.push(url);
    callCount++;
    if (callCount === 1) {
      // Thread search response
      return {
        ok: true,
        json: async () => ({
          hits: [{ objectID: 'thread1', created_at_i: 1704067200 }],
        }),
      };
    }
    // Comments response
    return {
      ok: true,
      json: async () => ({
        hits: [{ objectID: 'c1', comment_text: 'Co | Role | Loc', created_at: 1704067200 }],
      }),
    };
  };

  const jobs = await fetchHnHiring('react', mockDoFetch, undefined);

  assert.equal(callCount, 2);
  // First call: thread search URL
  assert.match(urls[0], /search_by_date\?query=Ask%20HN%3A%20Who%20is%20hiring%3F&tags=story,ask_hn&hitsPerPage=1/);
  // Second call: comments URL with query
  assert.match(urls[1], /tags=comment,story_thread1&hitsPerPage=50&query=react/);

  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0], {
    id: 'hn:c1',
    title: 'Role',
    company: 'Co',
    location: 'Loc',
    remote: false,
    url: 'https://news.ycombinator.com/item?id=c1',
    atsLabel: null,
    source: "HN: Who's Hiring",
    employment_type: '',
    posted: '2024-01-01T00:00:00.000Z',
    tags: [],
    description: 'Co | Role | Loc',
    salary: '',
  });
});
test('normalizeHnComment — the location stops at the end of the first paragraph', () => {
  const job = normalizeHnComment({ objectID: '999', comment_text: 'BigTech | Staff Engineer | NYC<p>We are hiring. Apply now!', created_at: 1704067200 });
  assert.equal(job.company, 'BigTech');
  assert.equal(job.title, 'Staff Engineer');
  assert.equal(job.location, 'NYC');
  assert.equal(job.description, 'BigTech | Staff Engineer | NYC We are hiring. Apply now!');
});

test('normalizeHnComment — a blank first paragraph is skipped', () => {
  const job = normalizeHnComment({ objectID: '1', comment_text: '<p>&nbsp;</p><p>Acme | Engineer | NYC', created_at: 1704067200 });
  assert.deepEqual([job.company, job.title, job.location], ['Acme', 'Engineer', 'NYC']);
});

test('fetchHnHiring — reuses the thread for 60 minutes, then looks it up again', async (t) => {
  const urls = [];
  const doFetch = async (url) => {
    urls.push(url);
    const thread = url.includes('search_by_date');
    return { ok: true, json: async () => ({ hits: thread ? [{ objectID: `t${urls.length}`, created_at_i: 1 }] : [] }) };
  };
  const start = Date.now() + 10 * 3600_000; // past any thread an earlier test cached
  const now = t.mock.method(Date, 'now', () => start);
  await fetchHnHiring('', doFetch);
  assert.equal(urls.length, 2, 'thread lookup, then comments');
  now.mock.mockImplementation(() => start + 59 * 60_000);
  await fetchHnHiring('', doFetch);
  assert.equal(urls.length, 3, 'cached: comments only');
  assert.match(urls[2], /story_t1&/);
  now.mock.mockImplementation(() => start + 61 * 60_000);
  await fetchHnHiring('', doFetch);
  assert.equal(urls.length, 5, 'expired: thread lookup again');
  assert.match(urls[3], /search_by_date/);
  assert.match(urls[4], /story_t4&/);
});
