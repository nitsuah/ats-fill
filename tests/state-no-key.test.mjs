import assert from 'assert';
import { getState } from '../background/modules/handlers/state.js';

// Mock chrome environment
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => ({
        settings: { gemini_api_key: 'KEY-VALUE', gemini_model: 'auto', adzuna_app_id: 'x' },
        resume: { structured: { name: 'A' } }
      }),
      set: () => {}
    },
    tabs: {
      query: async () => []
    }
  }
};

describe('getState', () => {
  it('should have hasApiKey true when key present', async () => {
    const state = await getState();
    assert.strictEqual(state.hasApiKey, true);
    assert.strictEqual('apiKey' in state, false);
    assert.strictEqual('gemini_api_key' in state.settings, false);
    assert.strictEqual(state.settings.adzuna_app_id, 'x');
    const json = JSON.stringify(state);
    assert.strictEqual(json.includes('KEY-VALUE'), false);
  });

  it('should have hasApiKey false when no key', async () => {
    // Mock storage without gemini_api_key
    globalThis.chrome.storage.local.get = async () => ({
      settings: { gemini_model: 'auto', adzuna_app_id: 'x' },
      resume: { structured: { name: 'A' } }
    });
    const state = await getState();
    assert.strictEqual(state.hasApiKey, false);
    assert.strictEqual('apiKey' in state, false);
    assert.strictEqual('gemini_api_key' in state.settings, false);
    assert.strictEqual(state.settings.adzuna_app_id, 'x');
    const json = JSON.stringify(state);
    assert.strictEqual(json.includes('KEY-VALUE'), false);
  });
});