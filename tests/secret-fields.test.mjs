/**
 * tests/secret-fields.test.mjs — GET_STATE returns presence flags only, and the
 * setup form keeps, replaces or removes the stored credentials accordingly.
 * All values are made up.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { __setKeyStoreForTesting, decryptSecret, encryptSecret } from '../lib/secret-box.js';
import { handleMessage } from '../background/message-router.js';

const keys = new Map();
__setKeyStoreForTesting({ get: async (k) => keys.get(k), put: async (k, v) => keys.set(k, v) });

const GEMINI = 'made-up-gemini-key';
const LINKEDIN = 'made-up-linkedin-secret';
const GOOGLE = 'made-up-google-secret';

let storage = {};
globalThis.chrome = {
  runtime: {
    sendMessage: (msg, cb) => {
      handleMessage(msg).then(cb, (err) => cb({ success: false, error: err.message }));
    },
  },
  storage: {
    local: {
      async get(wanted) {
        const list = typeof wanted === 'string' ? [wanted] : wanted;
        return structuredClone(Object.fromEntries(list.map((k) => [k, storage[k]])));
      },
      async set(values) { Object.assign(storage, structuredClone(values)); },
    },
  },
  tabs: { query: async () => [] },
};

const { window } = new JSDOM(readFileSync(new URL('../popup/popup.html', import.meta.url), 'utf8'), {
  url: 'https://example.com/popup',
});
global.window = window;
global.document = window.document;
global.confirm = () => true;

const { applyStateToSetupForm, handleSaveSetup } = await import('../popup/ux/profile.js');
const { handleSaveAiSettings, initAiHandlers } = await import('../popup/ai/ai.js');
initAiHandlers();

const $ = (id) => document.getElementById(id);
const removeButton = (id) => document.querySelector(`[data-remove-secret="${id}"]`);
const INPUTS = ['api-key-input', 'linkedin-client-secret', 'google-client-secret'];
const FIELDS = ['gemini_api_key', 'linkedin_client_secret', 'google_client_secret'];

async function loadForm() {
  storage = {
    settings: {
      gemini_api_key: GEMINI,
      linkedin_client_id: 'li-id',
      linkedin_client_secret: await encryptSecret(LINKEDIN),
      google_client_id: 'g-id',
      google_client_secret: await encryptSecret(GOOGLE),
      privacy_consent: true,
    },
  };
  applyStateToSetupForm(await handleMessage({ type: 'GET_STATE' }));
}

async function storedValues() {
  const s = storage.settings;
  return [
    s.gemini_api_key,
    await decryptSecret(s.linkedin_client_secret),
    await decryptSecret(s.google_client_secret),
  ];
}

const SAVES = { 'Save settings': handleSaveAiSettings, 'Save Profile': handleSaveSetup };

test('GET_STATE returns presence flags and no stored credential', async () => {
  await loadForm();
  const state = await handleMessage({ type: 'GET_STATE' });
  for (const field of FIELDS) assert.equal(field in state.settings, false, field);
  assert.equal('apiKey' in state, false);
  assert.deepEqual(
    [state.hasApiKey, state.hasLinkedinClientSecret, state.hasGoogleClientSecret],
    [true, true, true]
  );
  const text = JSON.stringify(state);
  for (const value of [GEMINI, storage.settings.linkedin_client_secret.ct, storage.settings.google_client_secret.ct]) {
    assert.equal(text.includes(value), false);
  }
});

test('GET_STATE encrypts a plain-text secret left by an older version', async () => {
  storage = { settings: { linkedin_client_secret: LINKEDIN } };
  const state = await handleMessage({ type: 'GET_STATE' });
  assert.equal(JSON.stringify(state).includes(LINKEDIN), false);
  assert.notEqual(storage.settings.linkedin_client_secret, LINKEDIN);
  assert.equal(await decryptSecret(storage.settings.linkedin_client_secret), LINKEDIN);
});

for (const [name, save] of Object.entries(SAVES)) {
  test(`${name}: untouched fields keep the stored key and client secrets`, async () => {
    await loadForm();
    for (const id of INPUTS) {
      assert.equal($(id).value, '', id);
      assert.match($(id).placeholder, /^Saved/, id);
    }
    await save();
    assert.deepEqual(await storedValues(), [GEMINI, LINKEDIN, GOOGLE]);
  });

  test(`${name}: typed values replace the stored ones`, async () => {
    await loadForm();
    INPUTS.forEach((id, i) => { $(id).value = `replacement-${i}`; });
    await save();
    assert.deepEqual(await storedValues(), ['replacement-0', 'replacement-1', 'replacement-2']);
    assert.equal(typeof storage.settings.linkedin_client_secret, 'object', 'stored encrypted');
  });
}

test('the remove buttons clear only their own stored value', async () => {
  await loadForm();
  for (const [i, id] of INPUTS.entries()) {
    assert.equal(removeButton(id).classList.contains('hidden'), false);
    removeButton(id).click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(storage.settings[FIELDS[i]], '');
    assert.equal(removeButton(id).classList.contains('hidden'), true);
    assert.doesNotMatch($(id).placeholder, /^Saved/);
    for (const later of FIELDS.slice(i + 1)) assert.ok(storage.settings[later], later);
  }
});
