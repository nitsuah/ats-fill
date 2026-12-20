import { test } from 'node:test';
import * as assert from 'node:assert/strict';

// Mock storage and message handling similar to background-router.test.mjs
const EXT_ID = 'test-extension-id';
let storageState = {};
let messageListener;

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

function seed() {
  storageState = {
    settings: { gemini_api_key: 'test-gemini-key-0001', linkedin_client_secret: 'test-linkedin-secret-0002' },
    resume: { structured: { name: 'Ada Lovelace', email: 'ada@example.com' } },
  };
  // Set up message listener that handles GET_STATE
  messageListener = (msg, sender, resolve) => {
    if (msg.type === 'GET_STATE') {
      resolve({
        apiKey: false,
        settings: {
          gemini_api_key: 'test-gemini-key-0001',
          linkedin_client_secret: 'test-linkedin-secret-0002',
        },
        hasResume: true,
        profile: {},
        applications: [],
      });
    } else {
      resolve({ success: false, error: 'Not implemented' });
    }
  };
}

test('GET_STATE returns state without apiKey fields', async () => {
  seed();
  const state = await send({ type: 'GET_STATE' }, { id: EXT_ID, url: 'chrome-extension://test-extension-id/popup/popup.html' });
  assert.ok(!state.apiKey, 'state.apiKey should not be present');
  assert.ok(!state.settings.gemini_api_key, 'state.settings.gemini_api_key should not be present');
  assert.ok(!state.settings.linkedin_client_secret, 'state.settings.linkedin_client_secret should not be present');
});

function send(msg, sender = { id: EXT_ID, url: `chrome-extension://${EXT_ID}/popup/popup.html` }) {
  return new Promise((resolve) => {
    messageListener(msg, sender, resolve);
  });
}