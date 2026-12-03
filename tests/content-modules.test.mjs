import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { CONTENT_FILES, CONTENT_SOURCE } from './helpers/content-source.mjs';

// Characterization of the content script across its files. The expected values
// were recorded from content.js before it was split.

function load({ url, title = '', body = '', head = '', storage = {} }) {
  const { window } = new JSDOM(`<!doctype html><html><head><title>${title}</title>${head}</head><body>${body}</body></html>`, {
    url,
    runScripts: 'outside-only',
  });
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; },
    configurable: true,
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.CSS = { escape: (value) => String(value) };
  const sent = [];
  const listeners = [];
  window.chrome = {
    runtime: {
      id: 'ext',
      onMessage: { addListener: (fn) => listeners.push(fn) },
      sendMessage: (message) => { sent.push(message); return Promise.resolve({}); },
    },
    storage: {
      local: {
        get: async (key) => (key in storage ? { [key]: structuredClone(storage[key]) } : {}),
        set: async (patch) => { Object.assign(storage, structuredClone(patch)); },
      },
    },
  };
  window.eval(CONTENT_SOURCE);
  return { window, sent, listeners, storage };
}

// Values cross from the jsdom realm, so compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

const LONG = 'Responsibilities and requirements for this role include experience and skills. '.repeat(4).trim();

const PAGES = {
  greenhouse: { url: 'https://boards.greenhouse.io/acme/jobs/1', body: `<div id="header"><h1>Platform Engineer</h1><span class="company-name">Acme</span></div><div id="content">Remote role. Salary $120,000 - $150,000. Contract.</div>` },
  ashby: { url: 'https://jobs.ashbyhq.com/blue-co/1/application', body: `<h1>Data Engineer</h1><main>Location: Denver, CO\nPart-time</main>` },
  lever: { url: 'https://jobs.lever.co/zed/1/apply', body: `<div class="posting-header"><h2>SRE</h2></div><div class="main-header-logo"><img alt="Zed Inc"></div><div class="posting-description">Internship. Hybrid.</div>` },
  linkedin: { url: 'https://www.linkedin.com/jobs/view/1', body: `<h1 class="t-24">Designer</h1><a class="ember-view">Figma</a><div id="job-details">Temporary position</div>` },
  workday: { url: 'https://acme.wd1.myworkdayjobs.com/en-US/x/job/1', title: 'Careers | Initech', body: `<h2 data-automation-id="jobPostingHeader">Analyst</h2><div data-automation-id="job-description">Full time work</div><div data-automation-id="locations">Austin, TX</div>` },
  icims: { url: 'https://careers-acme.icims.com/jobs/1/job', body: `<h1 class="iCIMS_JobHeaderTitle">Nurse</h1><div class="iCIMS_CompanyLogo"><img alt="Mercy"></div><div id="iCIMS_JobContent">Work location: Tulsa</div>` },
  jobvite: { url: 'https://jobs.jobvite.com/acme/job/1', body: `<h1>Writer</h1><div class="company-name">Penguin Careers</div><div class="job-description">wfh</div>` },
  phenom: { url: 'https://careers.circle.com/us/en/job/1', body: `<h1>Counsel</h1><div class="company">Circle</div><div class="job-description">On site</div>` },
  generic: {
    url: 'https://example.com/careers/1',
    title: 'Staff Engineer @ Globex',
    head: `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'JobPosting', title: 'Staff Engineer', hiringOrganization: { name: 'Globex' }, jobLocation: { address: { addressLocality: 'Reno', addressRegion: 'NV', addressCountry: 'US' } }, employmentType: ['FULL_TIME'], jobLocationType: 'TELECOMMUTE', baseSalary: { currency: 'EUR', value: { minValue: 50, maxValue: 60, unitText: 'HOUR' } } }] })}</script>`,
    body: `<h1>Staff Engineer</h1><article>${LONG}</article><iframe src="https://boards.greenhouse.io/embed/job_app?for=globex"></iframe>`,
  },
};

const EXPECTED_PAGES = {
  "greenhouse": {
    "ats": "Greenhouse",
    "title": "Platform Engineer",
    "company": "Acme",
    "jd": "Remote role. Salary $120,000 - $150,000. Contract.",
    "location": "Remote",
    "employment_type": "Contract",
    "remote": true,
    "salary_range": "$120,000 - $150,000",
    "_dataSource": "dom"
  },
  "ashby": {
    "ats": "Ashby",
    "title": "Data Engineer",
    "company": "Blue Co",
    "jd": "Location: Denver, CO\nPart-time",
    "location": "Denver, CO",
    "employment_type": "Part-time",
    "remote": false,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "lever": {
    "ats": "Lever",
    "title": "SRE",
    "company": "Zed Inc",
    "jd": "Internship. Hybrid.",
    "location": "Unknown",
    "employment_type": "Internship",
    "remote": true,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "linkedin": {
    "ats": "LinkedIn Easy Apply",
    "title": "Designer",
    "company": "Figma",
    "jd": "Temporary position",
    "location": "Unknown",
    "employment_type": "Temporary",
    "remote": false,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "workday": {
    "ats": "Generic",
    "title": "Analyst",
    "company": "Initech",
    "jd": "Full time work",
    "location": "Austin, TX",
    "employment_type": "Full-time",
    "remote": false,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "icims": {
    "ats": "iCIMS",
    "title": "Nurse",
    "company": "Mercy",
    "jd": "Work location: Tulsa",
    "location": "Tulsa",
    "employment_type": "Full-time",
    "remote": false,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "jobvite": {
    "ats": "Generic",
    "title": "Writer",
    "company": "Penguin Careers",
    "jd": "wfh",
    "location": "Unknown",
    "employment_type": "Full-time",
    "remote": true,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "phenom": {
    "ats": "Generic",
    "title": "Counsel",
    "company": "Circle",
    "jd": "On site",
    "location": "Unknown",
    "employment_type": "Full-time",
    "remote": false,
    "salary_range": "",
    "_dataSource": "dom"
  },
  "generic": {
    "ats": "Greenhouse",
    "title": "Staff Engineer",
    "company": "Globex",
    "jd": "Responsibilities and requirements for this role include experience and skills. Responsibilities and requirements for this role include experience and skills. Responsibilities and requirements for this role include experience and skills. Responsibilities and requirements for this role include experience and skills.",
    "location": "Reno, NV, US",
    "employment_type": "Full-time",
    "remote": true,
    "salary_range": "EUR 50 - EUR 60/hr",
    "_dataSource": "json-ld"
  }
};

function describePage(page) {
  const { window } = load(page);
  const info = window.extractJobInfo();
  const out = { ats: window.detectAts(), ...plain(info) };
  window.close();
  return out;
}

test('job extraction and ATS detection per host', () => {
  const actual = Object.fromEntries(Object.entries(PAGES).map(([name, page]) => [name, describePage(page)]));
  assert.deepEqual(actual, EXPECTED_PAGES);
});

const FORM = `<form>
  <label for="fn">First Name</label><input id="fn">
  <label for="state">State</label><select id="state"><option value="">Pick</option><option value="TX">Texas</option><option value="CA">California</option></select>
  <fieldset><legend>Will you require sponsorship?</legend>
    <input type="radio" name="sp" id="sp1" value="y"><label for="sp1">Yes</label>
    <input type="radio" name="sp" id="sp2" value="n"><label for="sp2">No</label></fieldset>
  <label><input type="checkbox" id="agree" name="agree"> I agree to the terms</label>
  <label for="why">Why do you want to work here?*</label><textarea id="why"></textarea>
  <div><label for="mystery">Favourite prime number</label><input id="mystery"></div>
  <label for="other">Other (please specify)</label><input id="other">
  <div class="ashby-application-form-field-entry"><label>Are you authorized to work?</label>
    <div class="ashby-application-form-input-yesno"><button type="button">Yes</button><button type="button">No</button></div></div>
  <div class="field"><label for="country">Country</label><div class="select__control"><input id="country" role="combobox" aria-autocomplete="list" aria-controls="lb" required></div></div>
  <ul id="lb"><li role="option">Canada</li><li role="option">United States</li></ul>
</form>`;

const ANSWERS = {
  first_name: 'Sam',
  state: 'Texas',
  'Will you require sponsorship?': 'No',
  'I agree to the terms': 'yes',
  'Why do you want to work here?': 'The mission',
  'Are you authorized to work?': 'Yes, I am',
  country: 'US',
};
const FIELD_MAP = { 'first name': 'first_name', state: 'state', country: 'country' };

function wireForm(window) {
  const clicked = [];
  for (const button of window.document.querySelectorAll('button')) button.addEventListener('click', () => clicked.push(button.textContent));
  for (const option of window.document.querySelectorAll('[role="option"]')) {
    option.addEventListener('click', () => {
      const chosen = window.document.createElement('span');
      chosen.className = 'single-value';
      chosen.textContent = option.textContent;
      window.document.querySelector('.select__control').appendChild(chosen);
    });
  }
  return clicked;
}

const EXPECTED_FILL = {
  "questions": [
    "Why do you want to work here?",
    "Are you authorized to work?"
  ],
  "report": {
    "filled": 6,
    "preserved": 1,
    "skipped": 2,
    "unresolved": [
      {
        "label": "Favourite prime number",
        "draftKey": "input:input:mystery favourite prime number favourite prime number",
        "type": "input",
        "reason": "No matching saved answer yet"
      }
    ]
  },
  "combos": {
    "filled": 1,
    "unresolved": []
  },
  "values": {
    "fn": "Sam",
    "state": "TX",
    "why": "The mission",
    "mystery": "",
    "other": ""
  },
  "checked": {
    "sp1": false,
    "sp2": true,
    "agree": true
  },
  "clicked": [
    "Yes"
  ],
  "events": [
    "focusout"
  ],
  "chosen": "United States",
  "learned": {},
  "target": "mystery"
};

test('fill, comboboxes, custom questions and review targets', async () => {
  const { window } = load({ url: 'https://example.com/apply', body: FORM });
  const clicked = wireForm(window);
  const events = [];
  window.document.getElementById('fn').addEventListener('focusout', (event) => events.push(event.type));
  const questions = window.collectCustomQuestions();
  const report = window.fillForm(ANSWERS, FIELD_MAP);
  const combos = await window.fillComboboxes(ANSWERS, FIELD_MAP);
  const value = (id) => window.document.getElementById(id).value;
  const actual = plain({
    questions,
    report,
    combos,
    values: { fn: value('fn'), state: value('state'), why: value('why'), mystery: value('mystery'), other: value('other') },
    checked: { sp1: window.document.getElementById('sp1').checked, sp2: window.document.getElementById('sp2').checked, agree: window.document.getElementById('agree').checked },
    clicked,
    events,
    chosen: window.document.querySelector('.single-value')?.textContent ?? null,
    learned: window.collectLearnedAnswerEntries(),
    target: window.findFieldForReviewTarget({ label: 'Favourite prime number' })?.id ?? null,
  });
  assert.deepEqual(actual, EXPECTED_FILL);
  window.close();
});

const EXPECTED_DRAFT = {
  "saved": {
    "https://example.com/apply?id=7": {
      "fields": {
        "input:input:a nickname nickname x y": "Sammy",
        "checkbox:c x x": [
          "Y"
        ],
        "checkbox:c y y": [
          "Y"
        ],
        "radio:r nickname x y": "Nickname X Y"
      }
    }
  },
  "learned": {
    "type": "SAVE_LEARNED_DEFAULTS",
    "payload": {
      "entries": {
        "Nickname": "Sammy"
      }
    }
  },
  "restored": {
    "a": "Sammy",
    "boxes": [
      false,
      true
    ],
    "radios": [
      true,
      false
    ],
    "p": ""
  }
};

test('page drafts are saved and restored', async () => {
  const body = '<form><label for="a">Nickname</label><input id="a"><label><input type="checkbox" name="c" value="x"> X</label><label><input type="checkbox" name="c" value="y"> Y</label><input type="radio" name="r" value="1"><input type="radio" name="r" value="2"><input type="password" id="p"></form>';
  const storage = {};
  const first = load({ url: 'https://example.com/apply?id=7&utm_source=z', body, storage });
  const doc = first.window.document;
  doc.getElementById('a').value = 'Sammy';
  doc.querySelectorAll('input[type="checkbox"]')[1].checked = true;
  doc.querySelectorAll('input[type="radio"]')[0].checked = true;
  doc.getElementById('p').value = 'not-saved';
  first.window.markUserEdited(doc.getElementById('a'));
  await first.window.saveDraftNow();
  const saved = plain(storage.applicationDrafts);
  for (const draft of Object.values(saved)) delete draft.updatedAt;
  const learned = plain(first.sent.filter((message) => message.type === 'SAVE_LEARNED_DEFAULTS').at(-1));
  first.window.close();

  const second = load({ url: 'https://example.com/apply?id=7', body, storage });
  await second.window.restoreDraftValues();
  const next = second.window.document;
  const restored = {
    a: next.getElementById('a').value,
    boxes: [...next.querySelectorAll('input[type="checkbox"]')].map((el) => el.checked),
    radios: [...next.querySelectorAll('input[type="radio"]')].map((el) => el.checked),
    p: next.getElementById('p').value,
  };
  second.window.close();
  const actual = { saved, learned, restored };
  assert.deepEqual(actual, EXPECTED_DRAFT);
});

const EXPECTED_MESSAGES = {
  "announced": [
    {
      "type": "ATS_DETECTED",
      "payload": {
        "ats": "Greenhouse"
      }
    }
  ],
  "ats": {
    "response": {
      "ats": "Greenhouse",
      "url": "https://boards.greenhouse.io/acme/jobs/1"
    }
  },
  "foreign": {
    "declined": true
  },
  "unknown": {
    "response": {
      "success": false,
      "error": "Unknown message: NOPE"
    }
  },
  "unbound": {
    "declined": true
  },
  "focus": {
    "declined": true
  }
};

test('the message listener routes and refuses as before', async () => {
  const { window, listeners, sent } = load(PAGES.greenhouse);
  assert.equal(listeners.length, 1);
  const send = (message, sender = { id: 'ext' }) => new Promise((resolve) => {
    if (listeners[0](message, sender, (response) => resolve(plain({ response }))) !== true) resolve({ declined: true });
  });
  const actual = {
    announced: plain(sent),
    ats: await send({ type: 'DETECT_ATS' }),
    foreign: await send({ type: 'INJECT_ANSWERS', payload: {} }, { id: 'someone-else' }),
    unknown: await send({ type: 'NOPE' }),
    unbound: await send({ type: 'FILL_FORM', expectedUrl: 'https://boards.greenhouse.io/other' }),
    focus: await send({ type: 'FOCUS_FIELD', payload: { label: 'missing' } }),
  };
  assert.deepEqual(actual, EXPECTED_MESSAGES);
  window.close();
});

// The Greenhouse page above has nothing to fill, so refusals are checked on a page that does.
test('a fillable page answers only this extension and the expected URL', async () => {
  const url = 'https://example.com/apply';
  const { window, listeners, sent } = load({ url, body: '<form><label for="n">Nickname</label><input id="n"></form>' });
  const send = (message, id = 'ext') => new Promise((resolve) => {
    if (listeners[0](message, { id }, (response) => resolve(plain({ response }))) !== true) resolve({ declined: true });
  });
  const inject = { type: 'INJECT_ANSWERS', expectedUrl: url, payload: { Nickname: 'Sam' } };

  assert.deepEqual(await send(inject, 'someone-else'), { declined: true });
  assert.equal(window.document.getElementById('n').value, '');
  const injected = await send(inject);
  assert.deepEqual([injected.response.success, injected.response.filled, window.document.getElementById('n').value], [true, 1, 'Sam']);

  assert.deepEqual(await send({ type: 'FILL_FORM', expectedUrl: `${url}?other=1` }), { declined: true });
  assert.deepEqual(sent.filter((message) => message.type === 'GENERATE_ANSWERS'), []);
  assert.deepEqual(await send({ type: 'FILL_FORM', expectedUrl: url }), { response: { success: false, error: 'Failed to generate answers' } });
  assert.equal(sent.filter((message) => message.type === 'GENERATE_ANSWERS').length, 1);
  window.close();
});

// Loads the files as separate classic scripts, as Chrome does, then injects them
// again into the same world (lib/utils.js can do that to a tab).
test('injecting the files a second time adds no second listener and keeps page state', () => {
  const listeners = [];
  const element = { addEventListener() {} };
  const sandbox = {
    document: { referrer: '', addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], readyState: 'complete', documentElement: element, body: null },
    location: new URL('https://example.com/apply'), URL, URLSearchParams, console, setTimeout: () => 0, clearTimeout() {},
  };
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.MutationObserver = class { observe() {} disconnect() {} };
  sandbox.chrome = { runtime: { onMessage: { addListener: (fn) => listeners.push(fn) }, sendMessage: () => Promise.resolve({}) } };
  vm.createContext(sandbox);
  const inject = () => CONTENT_FILES.map((file) => {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    try {
      new vm.Script(source, { filename: file }).runInContext(sandbox);
      return null;
    } catch (error) {
      return { file, message: error.message };
    }
  });

  assert.deepEqual(inject().filter(Boolean), []);
  assert.equal(listeners.length, 1);
  const state = () => vm.runInContext('userEditedFields', sandbox);
  const before = state();

  const errors = inject().filter(Boolean);
  const entry = errors.find((error) => error.file === 'content/content.js');
  assert.match(entry.message, /has already been declared/);
  for (const error of errors) assert.match(error.message, /has already been declared/);
  assert.equal(listeners.length, 1);
  assert.equal(state(), before);
});
