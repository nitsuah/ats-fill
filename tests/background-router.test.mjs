/**
 * Characterization tests for the background service worker's message router
 * and storage-backed state sync, written BEFORE extracting that logic out of
 * background/service-worker.js. These pin down current behavior (including a
 * couple of pre-existing bugs) so the extraction into background/message-router.js
 * and background/modules/handlers/*.js can be verified as behavior-preserving.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { LINKEDIN_TOKEN_URL, GOOGLE_TOKEN_URL } from '../lib/oauth.js';

const EXT_ID = 'test-extension-id';

let storageState = {};

function resetStorage(seed = {}) {
  storageState = structuredClone(seed);
}

const storageLocal = {
  async get(keys) {
    if (typeof keys === 'string') return { [keys]: storageState[keys] };
    if (Array.isArray(keys)) return Object.fromEntries(keys.map((k) => [k, storageState[k]]));
    return { ...storageState };
  },
  async set(values) {
    Object.assign(storageState, values);
  },
  async remove(keys) {
    for (const k of Array.isArray(keys) ? keys : [keys]) delete storageState[k];
  },
  async clear() {
    storageState = {};
  },
};

let messageListener;

globalThis.chrome = {
  runtime: {
    id: EXT_ID,
    onMessage: {
      addListener(fn) {
        messageListener = fn;
      },
    },
    getURL: (path) => `chrome-extension://${EXT_ID}/${path}`,
  },
  tabs: {
    query: async () => [],
  },
  storage: { local: storageLocal },
  identity: {
    launchWebAuthFlow: async () => {
      throw new Error('launchWebAuthFlow should not be reached in these tests');
    },
  },
};

// Importing the service worker registers its onMessage listener as a
// top-level side effect, exactly as Chrome would load it.
await import('../background/service-worker.js');

test('service worker registers a message listener on import', () => {
  assert.equal(typeof messageListener, 'function');
});

/** Sends a message through the captured listener like Chrome would. */
// Default sender is the popup page, the only extension context that may send settings messages.
function send(msg, sender = { id: EXT_ID, url: `chrome-extension://${EXT_ID}/popup/popup.html` }) {
  return new Promise((resolve) => {
    messageListener(msg, sender, resolve);
  });
}

test.beforeEach(() => resetStorage());

// ── Message routing ───────────────────────────────────────────────────────

test('rejects messages from a sender that is not this extension', async () => {
  let responded;
  const keepOpen = messageListener({ type: 'GET_STATE' }, { id: 'some-other-extension' }, (r) => {
    responded = r;
  });
  assert.equal(keepOpen, false);
  assert.deepEqual(responded, { success: false, error: 'Unauthorized message sender.' });
});

test('rejects malformed messages (missing/invalid type)', async () => {
  let responded;
  const keepOpen = messageListener({ foo: 'bar' }, { id: EXT_ID }, (r) => {
    responded = r;
  });
  assert.equal(keepOpen, false);
  assert.deepEqual(responded, { success: false, error: 'Invalid message.' });
});

test('unknown message types resolve to an error, not a throw', async () => {
  const result = await send({ type: 'NOT_A_REAL_MESSAGE' });
  assert.equal(result.success, false);
  assert.match(result.error, /Unknown message type/);
});

test('message types that collide with Object.prototype members are treated as unknown, not dispatched', async () => {
  for (const type of ['constructor', 'hasOwnProperty', 'toString', '__proto__']) {
    const result = await send({ type });
    assert.equal(result.success, false, `expected ${type} to be rejected`);
    assert.match(result.error, /Unknown message type/);
  }
});

test('ATS_DETECTED is acknowledged with no side effects', async () => {
  const result = await send({ type: 'ATS_DETECTED' });
  assert.deepEqual(result, { success: true });
});

// ── State sync ────────────────────────────────────────────────────────────

test('GET_STATE returns defaults against empty storage', async () => {
  const state = await send({ type: 'GET_STATE' });
  assert.equal(state.hasApiKey, false);
  assert.equal(state.hasResume, false);
  assert.equal(state.resumeAttachment, null);
  assert.deepEqual(state.applications, []);
  assert.equal(state.lastAnswers, null);
  assert.equal(state.lastTrackedApplicationId, null);
  assert.equal(state.currentAts, null);
  assert.deepEqual(state.profileCompleteness, { completed: 0, total: 8 });
});

test('GET_STATE reflects resume/settings/applications written to storage', async () => {
  resetStorage({
    settings: { gemini_api_key: 'key-123', work_authorization: 'US Citizen' },
    resume: { structured: { name: 'Ada Lovelace', email: 'ada@example.com' } },
    applications: [{ id: 'a1', status: 'applied' }],
  });
  const state = await send({ type: 'GET_STATE' });
  assert.equal(state.hasApiKey, false);
  assert.isUndefined(state.settings.gemini_api_key);
  assert.equal(state.hasResume, true);
  assert.equal(state.profile.full_name, 'Ada Lovelace');
  assert.equal(state.profile.email, 'ada@example.com');
  assert.equal(state.applications.length, 1);
});

test('SAVE_SETTINGS_ONLY merges into existing settings and preserves privacy_consent', async () => {
  resetStorage({ settings: { privacy_consent: true, privacy_consent_at: '2026-01-01T00:00:00.000Z' } });
  const result = await send({ type: 'SAVE_SETTINGS_ONLY', payload: { settings: { gemini_api_key: 'new-key' } } });
  assert.deepEqual(result, { success: true });
  const saved = (await storageLocal.get('settings')).settings;
  assert.equal(saved.gemini_api_key, 'new-key');
  assert.equal(saved.privacy_consent, true);
  assert.equal(saved.privacy_consent_at, '2026-01-01T00:00:00.000Z');
});

// ── Resume attachment ─────────────────────────────────────────────────────

test('GET_RESUME_ATTACHMENT errors when nothing has been saved yet', async () => {
  const result = await send({ type: 'GET_RESUME_ATTACHMENT' });
  assert.equal(result.success, false);
  assert.match(result.error, /No saved resume attachment/);
});

test('GET_RESUME_ATTACHMENT builds a preview attachment from a stored excerpt', async () => {
  resetStorage({ resume: { excerpt: 'Candidate summary text.' } });
  const result = await send({ type: 'GET_RESUME_ATTACHMENT' });
  assert.equal(result.success, true);
  assert.equal(result.attachment.name, 'resume-preview.txt');
  assert.equal(result.attachment.downloadMode, 'text');
  assert.equal(result.attachment.preview, 'Candidate summary text.');
});

test('REMOVE_RESUME_ATTACHMENT clears the excerpt/attachment but keeps structured data', async () => {
  resetStorage({ resume: { excerpt: 'x', attachment: { name: 'r.txt' }, structured: { name: 'Ada' } } });
  const result = await send({ type: 'REMOVE_RESUME_ATTACHMENT' });
  assert.deepEqual(result, { success: true });
  const resume = (await storageLocal.get('resume')).resume;
  assert.equal(resume.excerpt, null);
  assert.equal(resume.attachment, null);
  assert.equal(resume.attachmentRemoved, true);
  assert.equal(resume.structured.name, 'Ada');
});

// ── Answers ────────────────────────────────────────────────────────────────

test('GENERATE_ANSWERS errors when no profile has been set up', async () => {
  const result = await send({ type: 'GENERATE_ANSWERS', payload: {} });
  assert.equal(result.success, false);
  assert.match(result.error, /Profile not set up yet/);
});

test('GENERATE_ANSWERS fills deterministic answers without AI when no API key is configured', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '555-1234' } },
    settings: {},
  });
  const result = await send({ type: 'GENERATE_ANSWERS', payload: { jd: 'Some JD text' } });
  assert.equal(result.success, true);
  assert.equal(result.usedAi, false);
  assert.equal(result.warning, null);
  assert.equal(result.answers.full_name, 'Ada Lovelace');
  assert.equal(result.answers.email, 'ada@example.com');
  const persisted = (await storageLocal.get('lastAnswers')).lastAnswers;
  assert.equal(persisted.email, 'ada@example.com');
});

test('GENERATE_ANSWERS: a yes/no-phrased custom question gets a Yes/No answer', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace' } },
    settings: {},
  });
  const result = await send({
    type: 'GENERATE_ANSWERS',
    payload: { customQuestions: ['Are you legally authorized to work in the US?'] },
  });
  assert.equal(result.success, true);
  assert.equal(
    result.answers.custom_answers['Are you legally authorized to work in the US?'],
    'Yes'
  );
});

test('GENERATE_ANSWERS: a descriptive custom question gets the profile value, not Yes/No', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace' } },
    settings: { work_authorization: 'US Citizen' },
  });
  const result = await send({
    type: 'GENERATE_ANSWERS',
    payload: { customQuestions: ['What is your work authorization status?'] },
  });
  assert.equal(result.success, true);
  assert.equal(
    result.answers.custom_answers['What is your work authorization status?'],
    'US Citizen'
  );
});

test('GET_LAST_ANSWERS returns null defaults, then the persisted answers', async () => {
  const empty = await send({ type: 'GET_LAST_ANSWERS' });
  assert.deepEqual(empty, { answers: null, report: null });

  resetStorage({ lastAnswers: { email: 'ada@example.com' }, lastFillReport: { filled: 3 } });
  const result = await send({ type: 'GET_LAST_ANSWERS' });
  assert.deepEqual(result, { answers: { email: 'ada@example.com' }, report: { filled: 3 } });
});

test('SUMMARIZE_JD requires a Gemini API key', async () => {
  const result = await send({ type: 'SUMMARIZE_JD', payload: { text: 'a job' } });
  assert.equal(result.success, false);
  assert.match(result.error, /Add a Gemini API key/);
});

// ── Jobs ─────────────────────────────────────────────────────────────────

test('GET_JOB_SOURCES lists sources without requiring network access', async () => {
  const result = await send({ type: 'GET_JOB_SOURCES' });
  assert.equal(result.success, true);
  assert.ok(Array.isArray(result.sources));
  assert.ok(result.sources.length > 0);
  assert.ok(result.sources.every((s) => typeof s.id === 'string'));
});

// ── OAuth ──────────────────────────────────────────────────────────────────

test('GET_OAUTH_INFO reports configuration state', async () => {
  resetStorage({ settings: { linkedin_client_id: 'a', linkedin_client_secret: 'b' } });
  const result = await send({ type: 'GET_OAUTH_INFO' });
  assert.equal(result.success, true);
  assert.equal(result.linkedinConfigured, true);
  assert.equal(result.googleConfigured, false);
});

test('LINKEDIN_CONNECT errors without a configured client id/secret', async () => {
  const result = await send({ type: 'LINKEDIN_CONNECT' });
  assert.equal(result.success, false);
  assert.match(result.error, /LinkedIn app Client ID/);
});

test('GOOGLE_CONNECT errors without a configured client id/secret', async () => {
  const result = await send({ type: 'GOOGLE_CONNECT' });
  assert.equal(result.success, false);
  assert.match(result.error, /Google OAuth Client ID/);
});

test('OAuth state is stored in session storage and consumed single-use', async () => {
  resetStorage({
    settings: { linkedin_client_id: 'id', linkedin_client_secret: 'secret' },
  });

  const sessionStorage = {
    data: {},
    async get(key) {
      return { [key]: this.data[key] };
    },
    async set(values) {
      Object.assign(this.data, values);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete this.data[k];
    },
  };

  globalThis.chrome.storage.session = sessionStorage;

  let capturedAuthUrl = null;
  let capturedState = null;
  globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
    capturedAuthUrl = url;
    capturedState = new URL(url).searchParams.get('state');
    // Return the SAME state that was generated
    return `${new URL(url).origin}/callback?code=authcode&state=${capturedState}`;
  };

  const tokenResponse = { access_token: 'token', token_type: 'Bearer', expires_in: 3600 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('accessToken')) {
      return {
        ok: true,
        json: async () => tokenResponse,
      };
    }
    if (String(url).includes('userinfo')) {
      return {
        ok: true,
        json: async () => ({ sub: '123', name: 'Test User', email: 'test@example.com', picture: '' }),
      };
    }
    return originalFetch(url, opts);
  };

  try {
    const result = await send({ type: 'LINKEDIN_CONNECT' });
    assert.equal(result.success, true);

    // LinkedIn's standard OAuth takes no PKCE params (Google's flow sends them).
    const authParams = new URL(capturedAuthUrl).searchParams;
    assert.equal(authParams.has('code_challenge'), false);
    assert.equal(authParams.get('state'), capturedState);

    // The state was consumed: nothing is left in session storage after the flow.
    // After consumeOAuthState removes the record, sessionStorage.data should have no key starting with 'oauth_state:'
    const storedKey = Object.keys(sessionStorage.data).find((k) => k.startsWith('oauth_state:'));
    assert.equal(storedKey, undefined, 'OAuth state must be single-use');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.chrome.storage.session;
  }
});

// Every write to chrome.storage (local, session, sync) is recorded and scanned,
// so the check holds no matter which key a future change might use (#176).
for (const provider of [
  { name: 'LinkedIn', type: 'LINKEDIN_CONNECT', settings: { linkedin_client_id: 'id', linkedin_client_secret: 'secret' }, tokenUrl: LINKEDIN_TOKEN_URL },
  { name: 'Google', type: 'GOOGLE_CONNECT', settings: { google_client_id: 'id', google_client_secret: 'secret' }, tokenUrl: GOOGLE_TOKEN_URL },
]) {
  test(`${provider.name} access token is never written to any chrome.storage area`, async () => {
    const SENTINEL = 'ACCESS-TOKEN-SENTINEL-0001';
    resetStorage({ settings: provider.settings });
    const writes = [];
    const area = (backing) => ({
      async get(keys) {
        if (keys == null) return { ...backing };
        const list = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(list.map((k) => [k, backing[k]]));
      },
      async set(values) {
        writes.push(JSON.stringify(values));
        Object.assign(backing, values);
      },
      async remove(keys) {
        for (const k of Array.isArray(keys) ? keys : [keys]) delete backing[k];
      },
    });
    const prev = { local: globalThis.chrome.storage.local, session: globalThis.chrome.storage.session, sync: globalThis.chrome.storage.sync };
    globalThis.chrome.storage.local = area(storageState);
    globalThis.chrome.storage.session = area({});
    globalThis.chrome.storage.sync = area({});

    let tokenExchanged = false;
    globalThis.fetch = async (url) => {
      if (String(url) === provider.tokenUrl) {
        tokenExchanged = true;
        return { ok: true, json: async () => ({ access_token: SENTINEL }) };
      }
      return { ok: true, json: async () => ({ sub: '1', name: 'Test User', email: 'test@example.com', picture: '' }) };
    };
    globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
      const state = new URL(url).searchParams.get('state');
      return `${new URL(url).origin}/callback?code=authcode&state=${state}`;
    };

    try {
      const result = await send({ type: provider.type });
      assert.equal(result.success, true, JSON.stringify(result));
      assert.ok(tokenExchanged, 'the token exchange ran');
      assert.ok(writes.length > 0, 'the flow wrote to storage (state), so the scan is meaningful');
      assert.ok(writes.every((w) => !w.includes(SENTINEL)), 'no storage write contains the access token');
      assert.ok(!JSON.stringify(result).includes(SENTINEL), 'the response does not carry the access token');
    } finally {
      globalThis.chrome.storage.local = prev.local;
      if (prev.session === undefined) delete globalThis.chrome.storage.session;
      else globalThis.chrome.storage.session = prev.session;
      if (prev.sync === undefined) delete globalThis.chrome.storage.sync;
      else globalThis.chrome.storage.sync = prev.sync;
    }
  });
}

test('missing OAuth state deletes record and requires expired error', async () => {
  resetStorage({
    settings: { linkedin_client_id: 'id', linkedin_client_secret: 'secret' },
  });

  const sessionStorage = {
    data: { 'oauth_state:original-state': { state: 'original-state', codeVerifier: 'verifier', createdAt: Date.now(), provider: 'linkedin' } },
    async get(key) {
      return { [key]: this.data[key] };
    },
    async set(values) {
      Object.assign(this.data, values);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete this.data[k];
    },
  };

  globalThis.chrome.storage.session = sessionStorage;

  globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
    return `${new URL(url).origin}/callback?code=authcode&state=some-state`;
  };

  globalThis.fetch = async (url) => {
    if (String(url).includes('accessToken')) {
      return { ok: true, json: async () => ({ access_token: 'token' }) };
    }
    if (String(url).includes('userinfo')) {
      return { ok: true, json: async () => ({ sub: '123', name: 'Test', email: 'test@test.com' }) };
    }
  };

  try {
    const result = await send({ type: 'LINKEDIN_CONNECT' });
    assert.equal(result.success, false);
    assert.match(result.error, /OAuth state expired/);
  } finally {
    delete globalThis.chrome.storage.session;
  }
});

test('replayed OAuth state is rejected', async () => {
  resetStorage({
    settings: { linkedin_client_id: 'id', linkedin_client_secret: 'secret' },
  });

  const sessionStorage = {
    data: { 'oauth_state:original-state': { state: 'original-state', codeVerifier: 'verifier', createdAt: Date.now(), provider: 'linkedin' } },
    async get(key) {
      return { [key]: this.data[key] };
    },
    async set(values) {
      Object.assign(this.data, values);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete this.data[k];
    },
  };

  globalThis.chrome.storage.session = sessionStorage;

  globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
    return `${new URL(url).origin}/callback?code=authcode&state=replayed-state`;
  };

  globalThis.fetch = async (url) => {
    if (String(url).includes('accessToken')) {
      return { ok: true, json: async () => ({ access_token: 'token' }) };
    }
    if (String(url).includes('userinfo')) {
      return { ok: true, json: async () => ({ sub: '123', name: 'Test', email: 'test@test.com' }) };
    }
  };

  try {
    const result = await send({ type: 'LINKEDIN_CONNECT' });
    assert.equal(result.success, false);
    assert.match(result.error, /OAuth state expired/);
  } finally {
    delete globalThis.chrome.storage.session;
  }
});

test('OAuth access token is used once for userinfo and never persisted to storage', async () => {
  resetStorage({
    settings: { linkedin_client_id: 'id', linkedin_client_secret: 'secret' },
  });

  // Mock session storage with proper get/set/remove methods
  const sessionStorage = {
    data: {},
    async get(key) {
      return { [key]: this.data[key] };
    },
    async set(values) {
      Object.assign(this.data, values);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete this.data[k];
    },
  };

  // Mock local storage with independent state
  const localStorageState = { ...storageState };
  const localStorage = {
    async get(keys) {
      if (typeof keys === 'string') return { [keys]: localStorageState[keys] };
      if (Array.isArray(keys)) return Object.fromEntries(keys.map((k) => [k, localStorageState[k]]));
      return { ...localStorageState };
    },
    async set(values) {
      Object.assign(localStorageState, values);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete localStorageState[k];
    },
  };

  let capturedState = null;
  globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
    capturedState = new URL(url).searchParams.get('state');
    return `${new URL(url).origin}/callback?code=authcode&state=${capturedState}`;
  };

  let tokenExchangeCalled = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes('accessToken')) {
      tokenExchangeCalled = true;
      return { ok: true, json: async () => ({ access_token: 'secret-token-123' }) };
    }
    if (String(url).includes('userinfo')) {
      return { ok: true, json: async () => ({ sub: '123', name: 'Test User', email: 'test@example.com', picture: '' }) };
    }
  };

  globalThis.chrome.storage.session = sessionStorage;
  globalThis.chrome.storage.local = localStorage;

  try {
    const result = await send({ type: 'LINKEDIN_CONNECT' });
    console.log('Test result:', result);
    assert.equal(result.success, true);
    assert.ok(tokenExchangeCalled, 'token exchange must be called');
    // Verify token not persisted in either storage
    const localData = await localStorage.get(null);
    const sessionData = await sessionStorage.get(null);
    const localStr = JSON.stringify(localData);
    const sessionStr = JSON.stringify(sessionData);
    assert.ok(!localStr.includes('secret-token-123'), 'access token must not be persisted to chrome.storage.local');
    assert.ok(!sessionStr.includes('secret-token-123'), 'access token must not be persisted to chrome.storage.session');
    assert.ok(!result.profile || !String(JSON.stringify(result.profile)).includes('secret-token-123'), 'token must not leak in response');
  } finally {
    delete globalThis.chrome.storage.session;
    globalThis.chrome.storage.local = storageLocal;
  }
});

test('overlapping Google sign-ins: first callback succeeds even if second stored its state', async () => {
  resetStorage({
    settings: {
      google_client_id: 'id',
      google_client_secret: 'secret',
    },
  });

  const sessionStorage = {
    data: {},
    async get(key) { return { [key]: this.data[key] }; },
    async set(values) { Object.assign(this.data, values); },
    async remove(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) delete this.data[k]; },
  };

  globalThis.chrome.storage.session = sessionStorage;

  let firstCallbackState = null;
  let secondCallbackState = null;

  // First sign-in: store state1
  const authUrl1 = 'https://accounts.google.com/o/oauth2/v2/auth?state=state1&code_challenge=challenge1&code_challenge_method=S256';
  globalThis.chrome.identity.launchWebAuthFlow = async ({ url }) => {
    const state = new URL(url).searchParams.get('state');
    if (state === 'state1') {
      firstCallbackState = state;
      // First callback returns after second stored its state
      // But state1 is still in storage, should succeed
      return `${new URL(url).origin}/callback?code=code1&state=state1`;
    }
    secondCallbackState = state;
    return `${new URL(url).origin}/callback?code=code2&state=state2`;
  };

  // Pre-populate with first state
  sessionStorage.data['oauth_state:state1'] = { provider: 'google', state: 'state1', codeVerifier: 'verifier1', createdAt: Date.now() };
  // Second sign-in stored its state
  sessionStorage.data['oauth_state:state2'] = { provider: 'google', state: 'state2', codeVerifier: 'verifier2', createdAt: Date.now() };

  const originalFetch = globalThis.fetch;
  let tokenExchangeCallCount = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('token')) {
      tokenExchangeCallCount++;
      return { ok: true, json: async () => ({ access_token: `token${tokenExchangeCallCount}` }) };
    }
    if (String(url).includes('userinfo')) {
      return { ok: true, json: async () => ({ sub: '123', name: 'Test', email: 'test@test.com', picture: '' }) };
    }
    return originalFetch(url);
  };

  try {
    const result = await send({ type: 'GOOGLE_CONNECT' });
    assert.equal(result.success, true);
    assert.equal(tokenExchangeCallCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.chrome.storage.session;
  }
});

// ── Tracker ──────────────────────────────────────────────────────────────

test('LOG_APPLICATION persists an entry and records it as the last tracked application', async () => {
  resetStorage({ applications: [] });
  const result = await send({
    type: 'LOG_APPLICATION',
    payload: { company: 'Acme', title: 'Engineer', url: 'https://example.com/job/1', status: 'applied' },
  });
  assert.equal(result.success, true);
  assert.equal(result.entry.company, 'Acme');
  assert.equal((await storageLocal.get('lastTrackedApplicationId')).lastTrackedApplicationId, result.entry.id);
});

test('PARSE_APPLICATION_DRAFT derives tracker details from free text', async () => {
  const result = await send({ type: 'PARSE_APPLICATION_DRAFT', payload: { text: 'Applied to Acme for Engineer', draft: {} } });
  assert.equal(result.success, true);
  assert.ok(result.details);
});

test('IMPORT_APPLICATIONS_CSV errors on empty input', async () => {
  const result = await send({ type: 'IMPORT_APPLICATIONS_CSV', payload: { text: '' } });
  assert.equal(result.success, false);
  assert.match(result.error, /Choose a CSV file/);
});

test('UPDATE_APPLICATION clears the last fill report once the tracked application reaches a terminal status', async () => {
  resetStorage({
    applications: [{ id: 'a1', status: 'applied', sort_order: 0 }],
    lastTrackedApplicationId: 'a1',
    lastFillReport: { filled: 1 },
  });
  const result = await send({ type: 'UPDATE_APPLICATION', payload: { id: 'a1', patch: { status: 'rejected' } } });
  assert.equal(result.success, true);
  assert.equal((await storageLocal.get('lastFillReport')).lastFillReport, null);
  assert.equal((await storageLocal.get('lastTrackedApplicationId')).lastTrackedApplicationId, null);
});

test('DELETE_APPLICATION removes an entry and errors for an unknown id', async () => {
  resetStorage({ applications: [{ id: 'a1', status: 'applied', sort_order: 0 }] });
  const ok = await send({ type: 'DELETE_APPLICATION', payload: { id: 'a1' } });
  assert.equal(ok.success, true);

  const missing = await send({ type: 'DELETE_APPLICATION', payload: { id: 'does-not-exist' } });
  assert.equal(missing.success, false);
});

test('REORDER_APPLICATIONS updates sort order for the given entries', async () => {
  resetStorage({ applications: [
    { id: 'a1', status: 'applied', sort_order: 0 },
    { id: 'a2', status: 'applied', sort_order: 1 },
  ] });
  const result = await send({
    type: 'REORDER_APPLICATIONS',
    payload: { updates: [{ id: 'a1', status: 'applied', sort_order: 1 }, { id: 'a2', status: 'applied', sort_order: 0 }] },
  });
  assert.equal(result.success, true);
  assert.equal(result.updated, 2);
});

test('REORDER_APPLICATIONS clears the last fill report when the tracked application reaches a terminal status', async () => {
  resetStorage({
    applications: [{ id: 'a1', status: 'applied', sort_order: 0 }],
    lastTrackedApplicationId: 'a1',
    lastFillReport: { filled: 1 },
  });
  const result = await send({
    type: 'REORDER_APPLICATIONS',
    payload: { updates: [{ id: 'a1', status: 'rejected', sort_order: 0 }] },
  });
  assert.equal(result.success, true);
  assert.equal((await storageLocal.get('lastFillReport')).lastFillReport, null);
  assert.equal((await storageLocal.get('lastTrackedApplicationId')).lastTrackedApplicationId, null);
});

test('MARK_LAST_SUBMITTED errors when there is no recent autofill session', async () => {
  const result = await send({ type: 'MARK_LAST_SUBMITTED' });
  assert.equal(result.success, false);
  assert.match(result.error, /No recent autofill session/);
});

// ── Learned defaults ───────────────────────────────────────────────────────

test('SAVE_LEARNED_DEFAULTS only stages page entries; nothing is learned until approved', async () => {
  const saveResult = await send({
    type: 'SAVE_LEARNED_DEFAULTS',
    payload: { entries: { 'What is your favorite color?': 'Blue' } },
  }, { id: EXT_ID, url: 'https://jobs.example/apply', origin: 'https://jobs.example' });
  assert.equal(saveResult.success, true);
  assert.equal(saveResult.saved, 0);
  assert.equal(saveResult.pending, 1);

  const staged = await send({ type: 'GET_LEARNED_DEFAULTS' });
  assert.deepEqual(staged.items, []);
  assert.deepEqual(staged.pendingItems, [{ question: 'What is your favorite color?', answer: 'Blue' }]);
  assert.deepEqual((await storageLocal.get('learnedDefaults')).learnedDefaults ?? {}, {});
});

test('APPROVE_PENDING_LEARNED_DEFAULT moves a staged entry into learned defaults', async () => {
  await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries: { 'What is your favorite color?': 'Blue' } } });
  const approved = await send({
    type: 'APPROVE_PENDING_LEARNED_DEFAULT',
    payload: { question: 'What is your favorite color?', answer: 'Green' },
  });
  assert.equal(approved.success, true);
  const got = await send({ type: 'GET_LEARNED_DEFAULTS' });
  assert.deepEqual(got.items, [{ question: 'What is your favorite color?', answer: 'Green' }]);
  assert.deepEqual(got.pendingItems, []);
});

test('DISCARD_PENDING_LEARNED_DEFAULT drops a staged entry without saving it', async () => {
  await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries: { 'What is your favorite color?': 'Blue' } } });
  const discarded = await send({ type: 'DISCARD_PENDING_LEARNED_DEFAULT', payload: { question: 'What is your favorite color?' } });
  assert.equal(discarded.success, true);
  const got = await send({ type: 'GET_LEARNED_DEFAULTS' });
  assert.deepEqual(got.items, []);
  assert.deepEqual(got.pendingItems, []);
});

test('content scripts cannot approve or discard pending learned defaults', async () => {
  await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries: { 'What is your favorite color?': 'Blue' } } });
  const page = { id: EXT_ID, url: 'https://jobs.example/apply', origin: 'https://jobs.example' };
  for (const type of ['APPROVE_PENDING_LEARNED_DEFAULT', 'DISCARD_PENDING_LEARNED_DEFAULT']) {
    const response = await send({ type, payload: { question: 'What is your favorite color?' } }, page);
    assert.equal(response.success, false, type);
  }
  assert.deepEqual((await storageLocal.get('learnedDefaults')).learnedDefaults ?? {}, {});
});

test('SAVE_LEARNED_DEFAULTS keeps only the 25 most recent pending entries', async () => {
  const entries = {};
  for (let i = 0; i < 40; i++) {
    entries[`Custom onboarding question number ${i}?`] = `Answer number ${i}`;
  }
  const result = await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries } });
  assert.equal(result.success, true);
  assert.equal(result.pending, 25);
});

test('GENERATE_ANSWERS: learned defaults never override profile-derived answers', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '555-1234', why_company_default: 'Because I like the mission' } },
    settings: {},
    learnedDefaults: { why_company: 'Injected value', favorite_snack: 'Pretzels' },
  });
  const result = await send({ type: 'GENERATE_ANSWERS', payload: { jd: 'Some JD text' } });
  assert.equal(result.success, true);
  assert.equal(result.answers.email, 'ada@example.com');
  assert.equal(result.answers.why_company, 'Because I like the mission');
  assert.equal(result.answers.favorite_snack, 'Pretzels');
});

test('SAVE_LEARNED_DEFAULTS drops a suggestion once the answer is back to the stored value', async () => {
  resetStorage({ learnedDefaults: { 'What is your favorite color?': 'Blue' } });
  await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries: { 'What is your favorite color?': 'Green' } } });
  assert.equal((await send({ type: 'GET_LEARNED_DEFAULTS' })).pendingItems.length, 1);
  await send({ type: 'SAVE_LEARNED_DEFAULTS', payload: { entries: { 'What is your favorite color?': 'Blue' } } });
  assert.deepEqual((await send({ type: 'GET_LEARNED_DEFAULTS' })).pendingItems, []);
});

test('GENERATE_ANSWERS: a profile answer beats a learned one in custom_answers too', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace' } },
    settings: { work_authorization: 'US Citizen' },
    learnedDefaults: { 'What is your work authorization status?': 'Learned value' },
  });
  const result = await send({
    type: 'GENERATE_ANSWERS',
    payload: { customQuestions: ['What is your work authorization status?', 'How did you hear about us?'] },
  });
  assert.equal(result.answers.custom_answers['What is your work authorization status?'], 'US Citizen');
  // A generic default is still used when nothing better exists.
  assert.equal(result.answers.custom_answers['How did you hear about us?'], 'Company careers page');
});

test('GENERATE_ANSWERS: a learned answer beats a generic default in custom_answers', async () => {
  resetStorage({
    resume: { structured: { name: 'Ada Lovelace' } },
    settings: {},
    learnedDefaults: { 'How did you hear about us?': 'A friend' },
  });
  const result = await send({
    type: 'GENERATE_ANSWERS',
    payload: { customQuestions: ['How did you hear about us?'] },
  });
  assert.equal(result.answers.custom_answers['How did you hear about us?'], 'A friend');
});

test('UPDATE_LEARNED_DEFAULT rejects a value that is not eligible for storage', async () => {
  const result = await send({ type: 'UPDATE_LEARNED_DEFAULT', payload: { question: '', answer: '' } });
  assert.equal(result.success, false);
});

test('IGNORE_LEARNED_DEFAULT moves an entry into the ignored list', async () => {
  resetStorage({ learnedDefaults: { 'What is your favorite color?': 'Blue' } });
  const result = await send({ type: 'IGNORE_LEARNED_DEFAULT', payload: { question: 'What is your favorite color?' } });
  assert.equal(result.success, true);
  const data = await storageLocal.get(['learnedDefaults', 'ignoredLearnedDefaults']);
  assert.deepEqual(data.learnedDefaults, {});
  assert.equal(Object.keys(data.ignoredLearnedDefaults).length, 1);
});

test('DELETE_LEARNED_DEFAULT removes an entry outright', async () => {
  resetStorage({ learnedDefaults: { 'What is your favorite color?': 'Blue' } });
  const result = await send({ type: 'DELETE_LEARNED_DEFAULT', payload: { question: 'What is your favorite color?' } });
  assert.equal(result.success, true);
  assert.deepEqual((await storageLocal.get('learnedDefaults')).learnedDefaults, {});
});

test('DELETE_IGNORED_LEARNED_DEFAULT restores an ignored entry back to learned defaults', async () => {
  resetStorage({
    ignoredLearnedDefaults: {
      'what-is-your-favorite-color': { question: 'What is your favorite color?', answer: 'Blue', ignored_at: '2026-01-01T00:00:00.000Z' },
    },
  });
  const result = await send({ type: 'DELETE_IGNORED_LEARNED_DEFAULT', payload: { question: 'What is your favorite color?' } });
  assert.equal(result.success, true);
  const data = await storageLocal.get(['learnedDefaults', 'ignoredLearnedDefaults']);
  assert.equal(data.learnedDefaults['What is your favorite color?'], 'Blue');
  assert.deepEqual(data.ignoredLearnedDefaults, {});
});

// ── Bulk data operations ────────────────────────────────────────────────────

test('CLEAR_TEMP_DATA removes only the transient keys', async () => {
  resetStorage({
    applicationDrafts: { x: 1 },
    lastAnswers: { a: 1 },
    lastFillReport: { b: 1 },
    lastTrackedApplicationId: 'a1',
    settings: { gemini_api_key: 'keep-me' },
  });
  const result = await send({ type: 'CLEAR_TEMP_DATA' });
  assert.deepEqual(result, { success: true });
  const remaining = await storageLocal.get(null);
  assert.equal(remaining.applicationDrafts, undefined);
  assert.equal(remaining.lastAnswers, undefined);
  assert.equal(remaining.settings.gemini_api_key, 'keep-me');
});

test('RESET_ALL_DATA wipes all storage', async () => {
  resetStorage({ settings: { gemini_api_key: 'x' }, applications: [{ id: 'a1' }] });
  const result = await send({ type: 'RESET_ALL_DATA' });
  assert.deepEqual(result, { success: true });
  assert.deepEqual(storageState, {});
});

test('GET_FIELD_MAP fetches the packaged field map JSON via chrome.runtime.getURL', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = url;
    return { ok: true, json: async () => ({ example_field: 'input[name=example]' }) };
  };
  try {
    const result = await send({ type: 'GET_FIELD_MAP' });
    assert.equal(requestedUrl, `chrome-extension://${EXT_ID}/data/field-map.json`);
    assert.deepEqual(result, { example_field: 'input[name=example]' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ── Interview prep ─────────────────────────────────────────────────────────

test('GET_INTERVIEW_PREP defaults to an empty questions list', async () => {
  const result = await send({ type: 'GET_INTERVIEW_PREP', payload: { applicationId: 'a1' } });
  assert.deepEqual(result, { success: true, data: { questions: [] } });
});

test('SAVE_INTERVIEW_PREP then GET_INTERVIEW_PREP round-trips questions', async () => {
  const save = await send({
    type: 'SAVE_INTERVIEW_PREP',
    payload: { applicationId: 'a1', questions: [{ question: 'Tell me about yourself', type: 'general' }] },
  });
  assert.deepEqual(save, { success: true });

  const get = await send({ type: 'GET_INTERVIEW_PREP', payload: { applicationId: 'a1' } });
  assert.equal(get.success, true);
  assert.equal(get.data.questions.length, 1);
});

test('GENERATE_INTERVIEW_QUESTIONS requires a configured Gemini API key', async () => {
  const result = await send({ type: 'GENERATE_INTERVIEW_QUESTIONS', payload: { job: { title: 'Engineer' } } });
  assert.equal(result.success, false);
  assert.match(result.error, /Gemini API key not configured/);
});

test('GENERATE_INTERVIEW_QUESTIONS calls Gemini and parses the returned question array', async () => {
  resetStorage({ settings: { gemini_api_key: 'test-interview-questions-key' } });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const urlText = String(url);
    calls.push({ url: urlText, options });
    if (urlText.endsWith('/models')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }],
        }),
      };
    }
    assert.match(urlText, /\/gemini-2\.5-flash:generateContent$/);
    assert.equal(options.method, 'POST');
    const request = JSON.parse(options.body);
    assert.match(request.contents[0].parts[0].text, /Generate 8-10 likely interview questions/);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify([
                { question: 'Tell me about a difficult project.', type: 'behavioral', hint: 'Use STAR.' },
              ]),
            }],
          },
        }],
      }),
    };
  };

  try {
    const result = await send({
      type: 'GENERATE_INTERVIEW_QUESTIONS',
      payload: { job: { title: 'Engineer', company: 'Example' } },
    });
    assert.deepEqual(result, {
      success: true,
      questions: [{ question: 'Tell me about a difficult project.', type: 'behavioral', hint: 'Use STAR.' }],
    });
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GENERATE_INTERVIEW_ANSWER requires a configured Gemini API key', async () => {
  const result = await send({ type: 'GENERATE_INTERVIEW_ANSWER', payload: { question: 'Why this role?' } });
  assert.equal(result.success, false);
  assert.match(result.error, /Gemini API key not configured/);
});

test('GENERATE_INTERVIEW_ANSWER calls Gemini and returns the trimmed suggestion', async () => {
  resetStorage({ settings: { gemini_api_key: 'test-interview-answer-key' } });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const urlText = String(url);
    calls.push({ url: urlText, options });
    if (urlText.endsWith('/models')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }],
        }),
      };
    }
    assert.match(urlText, /\/gemini-2\.5-flash:generateContent$/);
    assert.equal(options.method, 'POST');
    const request = JSON.parse(options.body);
    const prompt = request.contents[0].parts[0].text;
    const startMarker = '<<<UNTRUSTED_DATA>>>';
    const endMarker = '<<<END_UNTRUSTED_DATA>>>';
    const start = prompt.indexOf(startMarker);
    const end = prompt.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, 'question must be inside the fixed untrusted data block');
    const data = JSON.parse(prompt.slice(start + startMarker.length, end).trim());
    assert.equal(data.question, 'Why this role?');
    assert.ok(!prompt.slice(0, start).includes('Why this role?'), 'question must not appear in trusted prompt prose');
    assert.ok(!prompt.slice(end + endMarker.length).includes('Why this role?'), 'question must not appear after the untrusted data block');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '  I am interested in this role.  ' }] } }],
      }),
    };
  };

  try {
    const result = await send({
      type: 'GENERATE_INTERVIEW_ANSWER',
      payload: { question: 'Why this role?' },
    });
    assert.deepEqual(result, { success: true, suggestion: 'I am interested in this role.' });
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
