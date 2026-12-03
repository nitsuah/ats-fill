import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  initTrackerHandlers,
  handleTrackerDragStart,
  handleTrackerDrop,
  handleTrackerDragEnd,
  setLoadMainScreen,
} from '../popup/tracker/tracker-handlers.js';

// Characterization of tracker drag and drop. The expected values were recorded
// from tracker-handlers.js before the drag code moved out of it.

const BOARD = `
  <div id="tracker-status"></div><div id="tracker-status-inline" class="tracker-status-inline-docked"></div>
  <div id="tracker-body">
    <div class="tracker-lane-cards" id="drafted" data-status-target="drafted">
      <div class="tracker-card" data-id="a" data-status="drafted"></div>
      <div class="tracker-card expanded" data-id="b" data-status="drafted"></div>
    </div>
    <div class="tracker-lane-cards" id="submitted" data-status-target="submitted">
      <div class="tracker-card" data-id="c" data-status="submitted"></div>
    </div>
    <div class="tracker-lane-final" id="final" data-status-target="rejected"></div>
    <button class="tracker-overflow-bubble" draggable="true" data-id="d" data-status="submitted"></button>
  </div>`;

const CLASSES = ['status-msg success', 'tracker-status-inline tracker-status-inline-docked success'];
const moved = (id) => ({
  sent: [['UPDATE_APPLICATION', { id, patch: { status: 'rejected' } }], ['GET_STATE', null]],
  status: ['✅ Moved card to Rejected — closed out / archived.', ...CLASSES],
});
const EXPECTED_ORDER_STATUS = ['✅ Moved card to Submitted — application sent.', ...CLASSES];
const EXPECTED_BUBBLE = moved('d');
const EXPECTED_FINAL = moved('a');
const EXPECTED_REFUSED = ['❌ Could not move that card.', 'status-msg error', 'tracker-status-inline tracker-status-inline-docked error'];

function setup(reply = () => ({ success: true, applications: [] })) {
  const { window } = new JSDOM(`<body>${BOARD}</body>`, { url: 'https://example.com/popup' });
  globalThis.window = window;
  globalThis.document = window.document;
  const sent = [];
  globalThis.chrome = { runtime: { sendMessage: (message, callback) => { sent.push(structuredClone(message)); callback(reply(message)); } } };
  const reloads = [];
  setLoadMainScreen(async (options) => { reloads.push(options); });
  const get = (selector) => window.document.querySelector(selector);
  return { window, sent, reloads, get };
}

function fire(handler, target) {
  const data = {};
  const event = { target, prevented: false, data, preventDefault() { this.prevented = true; }, dataTransfer: { setData: (type, value) => { data[type] = value; } } };
  return { event, done: handler(event) };
}

const status = (get) => [get('#tracker-status').textContent, get('#tracker-status').className, get('#tracker-status-inline').className];

test('an expanded card cannot be dragged and dragend clears the markers', () => {
  const { get } = setup();
  assert.equal(fire(handleTrackerDragStart, get('[data-id="b"]')).event.prevented, true);
  const { event } = fire(handleTrackerDragStart, get('[data-id="a"]'));
  assert.deepEqual([event.data, event.dataTransfer.effectAllowed, get('[data-id="a"]').classList.contains('dragging')], [{ 'text/plain': 'a' }, 'move', true]);
  handleTrackerDragEnd();
  assert.equal(get('.dragging'), null);
});

test('dragging a card into another lane reorders the board', async () => {
  const { window, get, sent, reloads } = setup();
  initTrackerHandlers();
  const card = get('[data-id="a"]');
  fire(handleTrackerDragStart, card);
  const lane = get('#submitted');
  lane.dispatchEvent(new window.Event('dragover', { bubbles: true, cancelable: true }));
  assert.deepEqual([card.parentElement.id, lane.classList.contains('drag-target')], ['submitted', true]);
  await fire(handleTrackerDrop, lane).done;
  assert.deepEqual(sent.map((message) => message.type), ['REORDER_APPLICATIONS', 'GET_STATE']);
  assert.deepEqual(sent[0].payload, { updates: [
    { id: 'b', status: 'drafted', sort_order: 0 },
    { id: 'c', status: 'submitted', sort_order: 1 },
    { id: 'a', status: 'submitted', sort_order: 2 },
  ] });
  assert.deepEqual(reloads, [{ showMain: false }]);
  assert.deepEqual(status(get), EXPECTED_ORDER_STATUS);
});

test('dropping a bubble or a card on a final lane changes its status', async () => {
  for (const [id, expected] of [['d', EXPECTED_BUBBLE], ['a', EXPECTED_FINAL]]) {
    const { window, get, sent } = setup();
    initTrackerHandlers();
    fire(handleTrackerDragStart, get(`[data-id="${id}"]`));
    const lane = get('#final');
    lane.dispatchEvent(new window.Event('dragover', { bubbles: true, cancelable: true }));
    assert.equal(lane.classList.contains('drag-target'), true);
    await fire(handleTrackerDrop, lane).done;
    assert.deepEqual({ sent: sent.map((message) => [message.type, message.payload ?? null]), status: status(get) }, expected);
  }
});

test('a refused move is reported', async () => {
  const { get } = setup((message) => (message.type === 'UPDATE_APPLICATION' ? { success: false } : { success: true }));
  fire(handleTrackerDragStart, get('[data-id="d"]'));
  await fire(handleTrackerDrop, get('#final')).done;
  assert.deepEqual(status(get), EXPECTED_REFUSED);
});
