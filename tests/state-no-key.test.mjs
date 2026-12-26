import test from 'node:test';
import assert from 'node:assert/strict';

const KEY_VALUE = 'KEY-VALUE';

function installChromeStub(settings) {
  globalThis.chrome = {
    storage: {
      local: {
        async get() {
          return {
            settings,
            resume: { structured: { name: 'A' } },
          };
        },
        async set() {},
      },
    },
    tabs: {
      async query() {
        return [];
      },
    },
  };
}

test('getState reports the key as present without returning it', async () => {
  installChromeStub({ gemini_api_key: KEY_VALUE, gemini_model: 'auto', adzuna_app_id: 'x' });
  const { getState } = await import('../background/modules/handlers/state.js');
  const state = await getState();

  assert.equal(state.hasApiKey, true);
  assert.equal('apiKey' in state, false);
  assert.equal('gemini_api_key' in state.settings, false);
  assert.equal(state.settings.adzuna_app_id, 'x');
  assert.equal(JSON.stringify(state).includes(KEY_VALUE), false);
});

test('getState reports no key when none is saved', async () => {
  installChromeStub({ gemini_model: 'auto' });
  const { getState } = await import('../background/modules/handlers/state.js');
  const state = await getState();

  assert.equal(state.hasApiKey, false);
  assert.equal('apiKey' in state, false);
});
