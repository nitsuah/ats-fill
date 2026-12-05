import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

import * as ui from '../popup/tracker/tracker-ui.js';
import { expandedTrackerIds, trackerViewState } from '../popup/tracker/tracker-state.js';

// Characterization of tracker board and card rendering. The fixture was recorded
// from tracker-ui.js before the card code moved out of it. Each HTML string is
// pinned by hash, next to a readable outline of what it shows.
// tracker-ui.js keeps lane and bubble state private, and the board test starts
// from what the lane test leaves behind, so those two run in file order.
// Exported state is reset before each test.

// Pin locale and time zone for the pay and "updated" text.
const numberToLocale = Number.prototype.toLocaleString;
const dateToLocale = Date.prototype.toLocaleString;
Number.prototype.toLocaleString = function () { return numberToLocale.call(this, 'en-US'); };
Date.prototype.toLocaleString = function (_locales, options) { return dateToLocale.call(this, 'en-US', { ...options, timeZone: 'UTC' }); };

const globalsBefore = ['window', 'document', 'chrome'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
const viewStateBefore = { ...trackerViewState };

test.beforeEach(() => {
  Object.assign(trackerViewState, viewStateBefore);
  expandedTrackerIds.clear();
});

test.after(() => {
  Number.prototype.toLocaleString = numberToLocale;
  Date.prototype.toLocaleString = dateToLocale;
  for (const [name, descriptor] of globalsBefore) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

const EXPECTED = JSON.parse(readFileSync(new URL('./fixtures/tracker-ui.json', import.meta.url), 'utf8'));

function check(name, actual) {
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), EXPECTED[name], name);
}

function useDom(body) {
  const { window } = new JSDOM(`<body>${body}</body>`, { url: 'https://example.com/popup' });
  globalThis.window = window;
  globalThis.document = window.document;
  return window.document;
}

const hash = (html) => createHash('sha256').update(html).digest('hex');
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
const all = (root, selector, map) => [...root.querySelectorAll(selector)].map(map);

function outlineCard(root) {
  const card = root.querySelector('.tracker-card');
  return {
    card: [card.className, card.dataset.id, card.dataset.status, card.dataset.sortOrder],
    selected: all(card, 'select', (s) => [s.dataset.field, s.querySelector('option[selected]')?.getAttribute('value') ?? null]),
    inputs: all(card, 'input, textarea', (i) => [i.dataset.field || i.dataset.payRange || 'readonly', i.getAttribute('value') ?? i.textContent, i.className]),
    summary: summaryOf(card),
  };
}

function summaryOf(card) {
  return {
    title: card.querySelector('.tracker-summary-title').innerHTML.trim(),
    role: text(card.querySelector('.tracker-summary-role')),
    tone: card.querySelector('.tracker-status-select').dataset.statusTone,
    dates: all(card, '.tracker-card-meta-row', (row) => [row.className, text(row)]),
    details: all(card, '.tracker-summary-detailrow > span', (s) => [s.className, s.getAttribute('title'), s.dataset.verdict ?? null, text(s)]),
    filled: card.querySelectorAll('.tracker-star.is-filled').length,
  };
}

function outlineBoard(root) {
  return {
    lanes: all(root, '.tracker-lane', (l) => [l.className, text(l.querySelector('.tracker-lane-title')), all(l, '.tracker-lane-count', text)]),
    cards: all(root, '.tracker-card', (c) => c.dataset.id),
    bubbles: all(root, '[data-expand-card-id], [data-clear-final-bubbles]', (b) => [b.className, b.dataset.id ?? 'clear', text(b)]),
    buttons: all(root, '.tracker-section-toggle, .tracker-lane-collapse-toggle, .tracker-final-dock-toggle', text),
    hints: all(root, '.tracker-final-hint, .tracker-lane-empty', text),
  };
}

const app = (id, extra = {}) => ({ id, company: `Co ${id}`, title: `Role ${id}`, status: 'drafted', ...extra });

const CARD_APPS = [
  { id: 'blank' },
  app('hostile', { company: '<b>"A&B\'s"</b>', title: '<script>', url: 'https://x.test/?a="1"&b=2', description: '</textarea><i>', location: '"quoted" place', scorecard: 'a "b" <c>', verdict: 'odd"value' }),
  app('full', { status: 'applied', date: '2026-03-04', updated_at: '2026-03-05T14:30:00Z', location: 'Texas', employment_type: 'Full-time', remote: true, pay_min: 120000, pay_max: 150000.6, scorecard: '4/5', verdict: 'strong_yes', url: 'https://x.test/job', sort_order: 3 }),
  app('intern', { status: 'filled', location: 'Canada', employment_type: 'Internship', pay_min: 600000, scorecard: 'ZERO stars', verdict: 'lean_yes', jd_snippet: 'snippet' }),
  app('contract', { status: 'pending', location: 'Remote - EU', employment_type: 'Contract', pay_max: '90000', scorecard: '7/10', verdict: 'neutral' }),
  app('part', { status: 'interview', location: 'Unknown', employment_type: 'Part-time', salary_range: '$100,000 - $80,000', scorecard: '3', verdict: 'lean_no' }),
  app('temp', { status: 'offer', location: 'United States', employment_type: 'Temporary', salary_range: '$95,000', scorecard: '8', verdict: 'no' }),
  app('text', { status: 'rejected', location: 'Anywhere', salary_range: 'competitive', scorecard: 'great team', verdict: 'research' }),
  app('zero', { status: 'retired', location: 'Berlin', pay_min: -5, pay_max: 'x', scorecard: '0/5', verdict: 'interview_prep' }),
  app('over', { scorecard: 'about 9 out of ten', date: 'not a date', updated_at: 'nope' }),
  app('nan', { scorecard: '1/0', pay_min: 1000 }),
  app('small', { scorecard: 'rated 4 stars' }),
];

test('the module exports the same names', () => {
  check('exports', Object.keys(ui).sort());
});

test('sort modes', () => {
  const list = [
    { id: '1', date: '2026-01-02', updated_at: '2026-01-03T00:00:00Z', pay_max: 10 },
    { id: '2', date: '2026-01-05', pay_min: 50 },
    { id: '3', date: '2026-01-02', updated_at: '2026-01-04T00:00:00Z', pay_min: 20, pay_max: 30 },
    { id: '4', sort_order: 2 }, { id: '5', sort_order: 7 }, { id: '6' }, { id: '7', date: 'bad' },
  ];
  const result = {};
  for (const mode of ['smart', 'pay_desc', 'submitted_desc', 'updated_desc', '']) {
    trackerViewState.sortMode = mode;
    result[mode || 'default'] = ui.sortTrackerApplications(list).map((a) => a.id);
  }
  trackerViewState.sortMode = 'smart';
  check('sort', [result, ui.sortTrackerApplications(null), ui.filterTrackerApplications(list, '', { activeOnly: true }).length]);
});

test('filter and sort controls follow the view state', () => {
  useDom('');
  ui.syncTrackerFilterUi();
  ui.syncTrackerSortUi();
  const doc = useDom('<button id="tracker-scope-toggle"></button><select id="tracker-sort-select"><option value="smart"></option><option value="pay_desc"></option></select>');
  const seen = [];
  for (const [activeOnly, query, sortMode] of [[true, '', 'pay_desc'], [false, '  ', ''], [false, 'x', 'smart']]) {
    Object.assign(trackerViewState, { activeOnly, query, sortMode });
    ui.syncTrackerFilterUi();
    ui.syncTrackerSortUi();
    seen.push([ui.hasActiveTrackerFilters(), doc.querySelector('button').outerHTML, doc.querySelector('select').value]);
  }
  Object.assign(trackerViewState, { activeOnly: true, query: '', sortMode: 'smart' });
  check('controls', seen);
});

test('cards render the same markup', () => {
  for (const record of CARD_APPS) {
    for (const expanded of record.id === 'full' ? [false, true] : [false]) {
      if (expanded) expandedTrackerIds.add(record.id);
      const html = ui.renderTrackerCard(record);
      check(`card ${record.id}${expanded ? ' expanded' : ''}`, { hash: hash(html), ...outlineCard(useDom(html)) });
      expandedTrackerIds.delete(record.id);
    }
  }
});

test('a saved patch refreshes the card summary', () => {
  assert.doesNotThrow(() => ui.syncTrackerCardSummary(null));
  const doc = useDom(ui.renderTrackerCard(CARD_APPS[2]));
  const card = doc.querySelector('.tracker-card');
  const patches = [
    {},
    { company: '<New>', title: 'Lead', status: 'pending', url: '  https://y.test/"  ', location: 'Ohio', employment_type: 'Contract', remote: true, pay_min: 1, pay_max: 2, scorecard: '2/5', verdict: 'no', date: '2026-05-06', updated_at: '2026-05-07T08:09:00Z' },
    { company: 'Plain', url: ' ', status: 'offer', salary_range: 'DOE' },
  ];
  patches.forEach((patch, index) => {
    ui.syncTrackerCardSummary(card, patch);
    check(`patch ${index}`, { hash: hash(card.outerHTML), ...summaryOf(card) });
  });
});

const BOARD_APPS = [
  ...['a', 'b', 'c', 'd'].map((id, i) => app(id, { date: `2026-02-0${9 - i}` })),
  app('e', { status: 'applied', company: '  (zeta)' }),
  app('f', { status: 'interview', company: '' }),
  app('g', { status: 'rejected', company: '!!!' }),
  app('h', { status: 'retired' }),
];
const GROUPED = { key: 'early', label: 'Drafts', groups: [{ key: 'drafted', label: 'Drafted', statuses: ['drafted', 'filled'] }, { key: 'pending', label: 'Pending', statuses: ['pending'] }] };
const SINGLE = { key: 'submitted', label: 'Submitted', statuses: ['submitted'] };
const FINAL = { key: 'rejected', label: 'Rejected', statuses: ['rejected'], finalStage: true };

function lanes(name) {
  const snapshot = [GROUPED, SINGLE, FINAL, { ...FINAL, key: 'retired', label: 'Retired', statuses: ['retired'] }].map((lane) => {
    const html = ui.renderTrackerLane(BOARD_APPS, lane);
    return { hash: hash(html), ...outlineBoard(useDom(html)) };
  });
  const empty = [GROUPED, SINGLE, FINAL].map((lane) => hash(ui.renderTrackerLane([], lane)));
  check(name, { snapshot, empty });
}

test('lanes follow bubble selection and collapse state', () => {
  check('counts', [GROUPED, SINGLE, FINAL].map((lane) => ui.getTrackerLaneCount(BOARD_APPS, lane)));
  ui.togglePrimaryLaneCollapse('early');
  lanes('lanes initial');
  ui.selectFinalStageBubble(' a ');
  ui.selectFinalStageBubble('');
  ui.toggleFinalStageBubbleSelection('g');
  ui.toggleFinalStageBubbleSelection('  ');
  ui.toggleFinalDockLane('rejected');
  ui.toggleFinalDockLane('submitted');
  ui.toggleFinalStageGroup('retired');
  ui.toggleFinalStageGroup('nope');
  lanes('lanes selected');
  ui.toggleFinalStageBubbleSelection('g');
  lanes('lanes dock open, nothing picked');
  ui.setBubblesExpanded(['e', 'h', ''], true);
  ui.setBubblesExpanded(['a']);
  const flags = [ui.areAllBubblesExpanded(['a', 'e', '']), ui.areAllBubblesExpanded(['a', 'b']), ui.areAllBubblesExpanded([])];
  ui.setBubblesExpanded(['a'], false);
  check('flags', [...flags, ui.areAllBubblesExpanded(['a'])]);
  lanes('lanes bulk');
  ui.clearFinalStageBubbleSelections();
  ui.toggleFinalDockLane('rejected');
  lanes('lanes cleared');
});

const SHELL = `<span id="stat-total"></span><span id="stat-applied"></span><span id="stat-pending"></span>
  <span id="header-tracker-count"></span><button id="header-tracker-btn"></button>
  <input id="tracker-search-input"><button id="tracker-scope-toggle"></button>
  <p id="tracker-empty" class="hidden"></p>
  <div id="tracker-body"><div id="tracker-status-inline" class="tracker-status-inline success">Saved</div></div>`;

async function board(name, doc) {
  await ui.renderTracker();
  const body = doc.querySelector('#tracker-body');
  const inline = doc.querySelector('#tracker-status-inline');
  const empty = doc.querySelector('#tracker-empty');
  check(name, {
    hash: hash(body.innerHTML),
    ...outlineBoard(body),
    inline: inline && [inline.textContent, inline.className],
    empty: [empty.textContent, empty.className],
    stats: all(doc, '[id^="stat-"], #header-tracker-count', text),
    header: doc.querySelector('#header-tracker-btn').title,
    search: doc.querySelector('#tracker-search-input').value,
  });
}

test('renderTracker draws the board from background state', async () => {
  let applications = BOARD_APPS;
  const sent = [];
  globalThis.chrome = { runtime: { sendMessage: (message, callback) => { sent.push(message); callback({ applications }); } } };

  let doc = useDom(SHELL);
  await board('board first open', doc);
  ui.togglePrimaryLaneCollapse('early');
  ui.togglePrimaryLaneCollapse('later');
  ui.togglePrimaryLaneCollapse('missing');
  ui.toggleFinalStageBubbleSelection('a');
  doc.querySelector('#tracker-status-inline').className = 'tracker-status-inline error';
  doc.querySelector('#tracker-status-inline').textContent = 'Nope';
  await board('board after toggles', doc);

  Object.assign(trackerViewState, { activeOnly: false, query: 'co' });
  await board('board all with query', doc);
  trackerViewState.query = 'zzz';
  await board('board no match', doc);

  Object.assign(trackerViewState, { activeOnly: false, query: '' });
  applications = [];
  doc = useDom(SHELL);
  await board('board empty', doc);
  assert.deepEqual([...new Set(sent.map((message) => message.type))], ['GET_STATE']);

  useDom('');
  await ui.renderTracker();
});
