import { test, seed } from './test-utils.mjs';
import { getState } from '../background/modules/handlers/state.js';

test('getState does not include apiKey fields', async () => {
  seed();
  const state = await getState();
  assert.ok(!state.hasApiKey, 'API key should not be present in state');
  assert.ok(!state.settings.gemini_api_key, 'settings should not contain gemini_api_key');
  assert.ok(!state.settings.linkedin_client_secret, 'settings should not contain linkedin_client_secret');
  assert.ok(!state.settings.google_client_secret, 'settings should not contain google_client_secret');
});