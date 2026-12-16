import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

function setupDom(url, html = '') {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    url,
    pretendToBeVisual: true,
    resources: 'usable'
  });
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  Object.defineProperty(globalThis, 'location', {
    value: dom.window.location,
    configurable: true,
    writable: true,
  });

  // Mock getComputedStyle
  globalThis.getComputedStyle = (el) => ({
    display: el.style.display || '',
    visibility: el.style.visibility || '',
    getPropertyValue: () => ''
  });

  return dom;
}

function setupMocks() {
  globalThis.chrome = {
    runtime: {
      id: 'ext-id',
      onMessage: {
        addListener: (fn) => { globalThis._listener = fn; }
      }
    }
  };
}

function resetMocks() {
  delete globalThis.chrome;
  delete globalThis._listener;
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.location;
  delete globalThis.getComputedStyle;
  delete globalThis.qs;
  delete globalThis.getFillableInputs;
  delete globalThis.findFieldForReviewTarget;
  delete globalThis.matchesExpectedFillDocument;
  delete globalThis.handleFillForm;
  delete globalThis.handleInjectAnswers;
  delete globalThis.handleGetJobInfo;
  delete globalThis.handleFocusField;
  delete globalThis.handleFetchLinkedInJobs;
  delete globalThis.detectAts;
}

function callListener(message, sender, sendResponse) {
  if (typeof globalThis._listener === 'function') {
    return globalThis._listener(message, sender, sendResponse);
  }
  return false;
}

function mockDependencies() {
  // Mock qs from utils.js to avoid conflict with job-processor.js local qs
  globalThis.qs = (selector) => {
    try { return globalThis.document?.querySelector(selector); } catch { return null; }
  };

  // Mock getFillableInputs from form-filler.js
  globalThis.getFillableInputs = () => {
    if (!globalThis.document) return [];
    return Array.from(globalThis.document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="file"]), textarea, select'
    )).filter((el) => {
      if (el.disabled || el.readOnly) return false;
      const style = globalThis.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    });
  };

  // Mock findFieldForReviewTarget from form-filler.js
  globalThis.findFieldForReviewTarget = (payload) => {
    if (!globalThis.document || !payload?.selector) return null;
    return globalThis.document.querySelector(payload.selector);
  };

  // Mock matchesExpectedFillDocument from fill-url-guard.js
  globalThis.matchesExpectedFillDocument = () => true;

  // Mock handleFillForm from job-processor.js
  globalThis.handleFillForm = async () => ({ success: true });

  // Mock handleInjectAnswers from job-processor.js
  globalThis.handleInjectAnswers = async () => ({ success: true });

  // Mock handleGetJobInfo from job-processor.js
  globalThis.handleGetJobInfo = async () => ({ success: true });

  // Mock handleFocusField from job-processor.js
  globalThis.handleFocusField = async () => ({ success: true });

  // Mock handleFetchLinkedInJobs from job-processor.js
  globalThis.handleFetchLinkedInJobs = async () => ({ success: true });

  // Mock detectAts from ats-detector.js
  globalThis.detectAts = () => 'Generic';
}

test('setupMessageListener registers listener', async () => {
  setupMocks();
  setupDom('https://example.com/job');
  mockDependencies();
  await import('../content/message-listener.js');
  assert.equal(typeof globalThis._listener, 'function');
  resetMocks();
});

test('FILL_FORM: same frame with fillable inputs', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input name="test" />');
  mockDependencies();
  await import('../content/message-listener.js');

  const sendResponse = () => {};
  const result = callListener(
    { type: 'FILL_FORM', payload: {} },
    { id: 'ext-id' },
    sendResponse
  );
  assert.equal(result, true);
  dom.window.close();
  resetMocks();
});

test('FILL_FORM: cross-frame without fillable inputs returns false', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<div>no inputs</div>');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'FILL_FORM', payload: {} },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, false);
  dom.window.close();
  resetMocks();
});

test('INJECT_ANSWERS: external sender returns false', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input name="test" />');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'INJECT_ANSWERS', payload: {} },
    { id: 'other-ext' },
    () => {}
  );
  assert.equal(result, false);
  dom.window.close();
  resetMocks();
});

test('INJECT_ANSWERS: same frame with fillable inputs', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input name="test" />');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'INJECT_ANSWERS', payload: {} },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, true);
  dom.window.close();
  resetMocks();
});

test('FOCUS_FIELD: field found returns true', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input id="field1" name="field1" />');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'FOCUS_FIELD', payload: { selector: '#field1' } },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, true);
  dom.window.close();
  resetMocks();
});

test('FOCUS_FIELD: field not found returns false', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input name="other" />');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'FOCUS_FIELD', payload: { selector: '#missing' } },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, false);
  dom.window.close();
  resetMocks();
});

test('GET_JOB_INFO: top frame returns true', async () => {
  setupMocks();
  setupDom('https://example.com/job');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'GET_JOB_INFO' },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, true);
  resetMocks();
});

test('DETECT_ATS: top frame returns true', async () => {
  setupMocks();
  setupDom('https://example.com/job');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'DETECT_ATS' },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, true);
  resetMocks();
});

test('FETCH_LINKEDIN_JOBS: top frame returns true', async () => {
  setupMocks();
  setupDom('https://example.com/job');
  mockDependencies();
  await import('../content/message-listener.js');

  const result = callListener(
    { type: 'FETCH_LINKEDIN_JOBS', payload: {} },
    { id: 'ext-id' },
    () => {}
  );
  assert.equal(result, true);
  resetMocks();
});

test('Unknown message type throws', async () => {
  setupMocks();
  setupDom('https://example.com/job');
  mockDependencies();
  await import('../content/message-listener.js');

  let response;
  const sendResponse = (r) => { response = r; };
  callListener(
    { type: 'UNKNOWN_TYPE' },
    { id: 'ext-id' },
    sendResponse
  );
  // Promise rejection should trigger catch and send error response
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(response, { success: false, error: 'Unknown message: UNKNOWN_TYPE' });
  resetMocks();
});

test('Handler rejection normalizes error', async () => {
  setupMocks();
  const dom = setupDom('https://example.com/job', '<input name="test" />');
  mockDependencies();
  // Make matchesExpectedFillDocument return false to trigger error
  globalThis.matchesExpectedFillDocument = () => false;
  await import('../content/message-listener.js');

  let response;
  const sendResponse = (r) => { response = r; };
  callListener(
    { type: 'FILL_FORM', payload: {} },
    { id: 'ext-id' },
    sendResponse
  );
  await new Promise(r => setTimeout(r, 0));
  // Error should be normalized
  assert.ok(response);
  assert.equal(response.success, false);
  assert.ok(response.error.includes('navigated'));
  dom.window.close();
  resetMocks();
});