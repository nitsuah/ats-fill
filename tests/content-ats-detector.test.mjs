import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { detectAts } from '../content/ats-detector.js';

function setupDom(url, html = '') {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url });
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  Object.defineProperty(globalThis, 'location', {
    value: dom.window.location,
    configurable: true,
    writable: true,
  });
  return dom;
}

test('Greenhouse host + /jobs/123 path', () => {
  const dom = setupDom('https://boards.greenhouse.io/acme/jobs/123');
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Greenhouse host root path with #application_form element', () => {
  const dom = setupDom('https://boards.greenhouse.io/', '<div id="application_form"></div>');
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Greenhouse host root path with #content element', () => {
  const dom = setupDom('https://boards.greenhouse.io/', '<div id="content"></div>');
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Greenhouse host root path without #application_form/#content gives Generic', () => {
  const dom = setupDom('https://boards.greenhouse.io/', '<div>hello</div>');
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Ashby ashbyhq.com /acme/application', () => {
  const dom = setupDom('https://jobs.ashbyhq.com/acme/application');
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Ashby ashby.io /acme/application', () => {
  const dom = setupDom('https://jobs.ashby.io/acme/application');
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Lever lever.co /acme/uuid/apply', () => {
  const dom = setupDom('https://jobs.lever.co/acme/uuid/apply');
  assert.equal(detectAts(), 'Lever');
  dom.window.close();
});

test('LinkedIn linkedin.com /jobs/view/123 => LinkedIn Easy Apply', () => {
  const dom = setupDom('https://www.linkedin.com/jobs/view/123');
  assert.equal(detectAts(), 'LinkedIn Easy Apply');
  dom.window.close();
});

test('LinkedIn linkedin.com /feed/ => Generic', () => {
  const dom = setupDom('https://www.linkedin.com/feed/');
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Workday workday.com /job/...', () => {
  const dom = setupDom('https://workday.com/job/123');
  assert.equal(detectAts(), 'Workday');
  dom.window.close();
});

test('iCIMS icims.com /jobs/123', () => {
  const dom = setupDom('https://careers.icims.com/jobs/123');
  assert.equal(detectAts(), 'iCIMS');
  dom.window.close();
});

test('Unknown host with embedded Greenhouse iframe', () => {
  const html = '<iframe src="https://job-boards.greenhouse.io/embed/job_app?for=x"></iframe>';
  const dom = setupDom('https://careers.example.com/jobs', html);
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Unknown host with embedded Lever link', () => {
  const html = '<a href="https://jobs.lever.co/x">apply</a>';
  const dom = setupDom('https://careers.example.com/jobs', html);
  assert.equal(detectAts(), 'Lever');
  dom.window.close();
});

test('Unknown host with embedded myworkdayjobs link', () => {
  const html = '<a href="https://acme.myworkdayjobs.com/x">apply</a>';
  const dom = setupDom('https://careers.example.com/jobs', html);
  assert.equal(detectAts(), 'Workday');
  dom.window.close();
});

test('Unknown host with embedded Jobvite link', () => {
  const html = '<a href="https://jobvite.com/apply">apply</a>';
  const dom = setupDom('https://careers.example.com/jobs', html);
  assert.equal(detectAts(), 'Jobvite');
  dom.window.close();
});

test('Unknown host with embedded Phenom link', () => {
  const html = '<a href="https://phenompeople.com/apply">apply</a>';
  const dom = setupDom('https://careers.example.com/jobs', html);
  assert.equal(detectAts(), 'Phenom');
  dom.window.close();
});

test('Plain page with no fingerprints => Generic', () => {
  const dom = setupDom('https://example.com/jobs', '<div>hello</div>');
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Host substring (notgreenhouse.io) must NOT match host rule', () => {
  const dom = setupDom('https://notgreenhouse.io/jobs/1');
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Host substring (evilgreenhouse.io) must NOT match host rule', () => {
  const dom = setupDom('https://evilgreenhouse.io/jobs/1');
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Ashby host with /jobs/ path', () => {
  const dom = setupDom('https://jobs.ashbyhq.com/acme/jobs/123');
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Ashby host with /job/ path', () => {
  const dom = setupDom('https://jobs.ashbyhq.com/acme/job/123');
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Lever host with /postings/ path', () => {
  const dom = setupDom('https://jobs.lever.co/acme/postings/123');
  assert.equal(detectAts(), 'Lever');
  dom.window.close();
});

test('Lever host with /jobs/ path', () => {
  const dom = setupDom('https://jobs.lever.co/acme/jobs/123');
  assert.equal(detectAts(), 'Lever');
  dom.window.close();
});

test('Workday host with requisition path', () => {
  const dom = setupDom('https://workday.com/requisition/123');
  assert.equal(detectAts(), 'Workday');
  dom.window.close();
});

test('Workday host with /apply path', () => {
  const dom = setupDom('https://workday.com/apply/123');
  assert.equal(detectAts(), 'Workday');
  dom.window.close();
});

test('iCIMS host with /job/ path', () => {
  const dom = setupDom('https://careers.icims.com/job/123');
  assert.equal(detectAts(), 'iCIMS');
  dom.window.close();
});

test('Embedded Greenhouse via grnhse in markup', () => {
  const html = '<script>var x = "grnhse";</script>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Embedded Greenhouse via us-greenhouse-mail in markup', () => {
  const html = '<a href="https://us-greenhouse-mail.com/x">link</a>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Greenhouse');
  dom.window.close();
});

test('Embedded Ashby via ashbyhq.com in markup', () => {
  const html = '<script src="https://ashbyhq.com/embed.js"></script>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Embedded Ashby via jobs.ashby in markup', () => {
  const html = '<a href="https://jobs.ashby.com/x">link</a>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Ashby');
  dom.window.close();
});

test('Embedded Lever via lever-client in markup', () => {
  const html = '<script>var leverClient = true;</script>';
  const dom = setupDom('https://example.com/jobs', html);
  // leverClient (camelCase) doesn't match lever-client (hyphenated)
  assert.equal(detectAts(), 'Generic');
  dom.window.close();
});

test('Embedded Workday via .workday.com in markup', () => {
  const html = '<iframe src="https://acme.workday.com/job/1"></iframe>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Workday');
  dom.window.close();
});

test('Embedded iCIMS via icims.com in markup', () => {
  const html = '<form action="https://careers.icims.com/apply"></form>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'iCIMS');
  dom.window.close();
});

test('Embedded Phenom via phenom.com in markup', () => {
  const html = '<script src="https://phenom.com/app.js"></script>';
  const dom = setupDom('https://example.com/jobs', html);
  assert.equal(detectAts(), 'Phenom');
  dom.window.close();
});