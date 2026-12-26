import path from 'node:path';
import { test, expect } from '@playwright/test';

import { launchExtensionContext } from './helpers/extension-context.mjs';

const EXTENSION_PATH = path.resolve(import.meta.dirname, '../../dist');

test('saved credentials stay hidden, survive a save and can be removed one at a time', async () => {
  const { context, extensionId } = await launchExtensionContext(EXTENSION_PATH, 'playwright-credentials');
  try {
    const page = await context.newPage();
    const url = `chrome-extension://${extensionId}/popup/popup.html?screen=ai`;
    await page.goto(url);
    await page.evaluate(() => chrome.storage.local.set({
      settings: { privacy_consent: true, gemini_api_key: 'made-up-key', linkedin_client_secret: 'made-up-secret' },
      resume: { structured: { name: 'Jordan Morgan' } },
    }));
    await page.reload();
    const stored = () => page.evaluate(async () => (await chrome.storage.local.get('settings')).settings);

    const key = page.locator('#api-key-input');
    await page.locator('#profile-api-section > summary').click();
    await expect(key).toHaveValue('');
    await expect(key).toHaveAttribute('placeholder', /^Saved/);

    await page.locator('#save-ai-settings-btn').click();
    await expect(page.locator('#ai-status')).toContainText('Settings saved');
    expect((await stored()).gemini_api_key).toBe('made-up-key');

    page.on('dialog', (dialog) => dialog.accept());
    await page.locator('#profile-api-section > summary').click();
    await page.locator('[data-remove-secret="api-key-input"]').click();
    await expect(page.locator('#ai-status')).toContainText('removed');
    const after = await stored();
    expect(after.gemini_api_key).toBe('');
    expect(after.linkedin_client_secret).toBeTruthy();
  } finally {
    await context.close();
  }
});
