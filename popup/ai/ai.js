// ai.js
// Handles AI settings, Gemini integration, and related UI logic

import { $, sendMessage } from '../../lib/utils.js';
import { showScreen } from '../ux/navigation.js';
import { setStatus } from '../ux/state.js';
import { checkFeedUrl } from '../../lib/feed-hosts.js';
import { encryptSecret } from '../../lib/secret-box.js';
import {
  OAUTH_SECRET_FIELDS,
  markSecretSaved,
  hasSavedSecret,
  readTypedOauthSecrets,
} from '../ux/secret-fields.js';

/** Read only the settings fields that live on the AI panel. */
async function readAiSettings() {
  const settings = {
    ...($('api-key-input')?.value.trim() ? { gemini_api_key: $('api-key-input').value.trim() } : {}),
    gemini_model: $('gemini-model')?.value || 'auto',
    adzuna_app_id: $('adzuna-app-id')?.value.trim() || '',
    adzuna_app_key: $('adzuna-app-key')?.value.trim() || '',
    adzuna_country: $('adzuna-country')?.value || 'us',
    usajobs_email: $('usajobs-email')?.value.trim() || '',
    usajobs_api_key: $('usajobs-api-key')?.value.trim() || '',
    reed_api_key: $('reed-api-key')?.value.trim() || '',
    jooble_api_key: $('jooble-api-key')?.value.trim() || '',
    linkedin_client_id: $('linkedin-client-id')?.value.trim() || '',
    google_client_id: $('google-client-id')?.value.trim() || '',
    custom_job_sources: customJobSources.slice(),
    allow_local_network_feeds: $('allow-local-network-feeds')?.checked === true,
  };

  // OAuth client secrets are encrypted before saving. Untouched inputs are
  // omitted, so the stored values are kept.
  Object.assign(settings, await readTypedOauthSecrets(encryptSecret));

  return settings;
}

const SECRET_INPUTS = [['gemini_api_key', 'api-key-input'], ...OAUTH_SECRET_FIELDS];

const SECRET_CARDS = {
  'api-key-input': 'profile-api-section',
  'linkedin-client-secret': 'linkedin-oauth-section',
  'google-client-secret': 'google-oauth-section',
};

/** What the credential inputs hold now, taken before a save is sent. */
function typedSecrets() {
  return SECRET_INPUTS.map(([, inputId]) => $(inputId)?.value);
}

/**
 * After a successful save: show the saved credentials as saved, and empty
 * their inputs unless the user typed something else in the meantime.
 */
function noteSavedSecrets(settings, typed) {
  SECRET_INPUTS.forEach(([field, inputId], i) => {
    if (!settings[field]) return;
    const el = $(inputId);
    if (el && el.value === typed[i]) el.value = '';
    markSecretSaved(inputId, true);
  });
}

/** Delete one stored credential, after the user confirms. */
async function removeSavedSecret(field, inputId) {
  if (!confirm('Remove this saved value? You will need to enter it again to use it.')) return;
  const typed = $(inputId)?.value;
  try {
    const resp = await sendMessage({ type: 'SAVE_SETTINGS_ONLY', payload: { settings: { [field]: '' } } });
    if (!resp?.success) throw new Error(resp?.error || 'Failed to remove the saved value.');
    const el = $(inputId);
    if (el && el.value === typed) el.value = '';
    markSecretSaved(inputId, false);
    setCardBadgeOnly(SECRET_CARDS[inputId], false);
    setStatus('ai-status', '✅ Saved value removed.', 'success');
  } catch (err) {
    setStatus('ai-status', '❌ ' + (err?.message || 'Failed to remove the saved value.'), 'error');
  }
}

// ── Settings cards: collapse into a compact summary once configured ────────
// Each Settings card is a <details> — expanded by default while empty (so
// setup stays inviting), collapsed to a "✅ Configured" summary once it has
// saved values. Clicking the summary (native <details> behavior) is the
// "Edit" action that reopens the full editor.

function isJobSourcesConfigured(settings = {}) {
  return !!(
    (settings.adzuna_app_id && settings.adzuna_app_key) ||
    (settings.usajobs_email && settings.usajobs_api_key) ||
    settings.reed_api_key ||
    settings.jooble_api_key
  );
}

function setCardConfigured(id, configured) {
  const card = document.getElementById(id);
  if (!card) return;
  card.querySelector('[data-config-badge]')?.classList.toggle('hidden', !configured);
  card.open = !configured;
}

/**
 * Sync every Settings card's collapsed/expanded state from a settings object
 * (either freshly saved, or loaded from storage on hydration).
 */
// Cards with their own in-place status message (OAuth connect) or an
// open-ended list a user edits repeatedly (custom sources) only get their
// badge refreshed by their own actions — never a forced collapse, which would
// hide the very status text / list the user is looking at. The deliberate
// "Save settings" button is the one action that collapses everything.
function setCardBadgeOnly(id, configured) {
  document.getElementById(id)?.querySelector('[data-config-badge]')?.classList.toggle('hidden', !configured);
}

export function syncSettingsCardsFromState(settings = {}, saved = {}) {
  setCardConfigured('profile-api-section', !!saved.apiKey);
  setCardConfigured('job-sources-section', isJobSourcesConfigured(settings));
  setCardConfigured('linkedin-oauth-section', !!(settings.linkedin_client_id && saved.linkedinSecret));
  setCardConfigured('google-oauth-section', !!(settings.google_client_id && saved.googleSecret));
  setCardConfigured('custom-sources-section', Array.isArray(settings.custom_job_sources) && settings.custom_job_sources.length > 0);
}

// ── Custom job sources (user-configured RSS boards) ─────────────────────────

let customJobSources = [];

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'source';
}

/**
 * Render the saved custom job sources as a removable list. Also used to
 * hydrate the in-memory list from stored settings on load.
 * @param {Array<{id:string,label:string,url:string}>} sources
 */
export function renderCustomJobSourcesList(sources = []) {
  customJobSources = Array.isArray(sources) ? sources.slice() : [];
  const list = $('custom-job-sources-list');
  if (!list) return;
  list.innerHTML = customJobSources.map((s) => `
    <li class="custom-source-item" data-id="${escAttr(s.id)}">
      <span class="custom-source-item-label">${escHtml(s.label)}</span>
      <span class="custom-source-item-url">${escHtml(s.url)}</span>
      <button type="button" class="btn btn-ghost btn-xs custom-source-remove-btn" data-remove-id="${escAttr(s.id)}" aria-label="Remove ${escHtml(s.label)}">✕</button>
    </li>
  `).join('');
}

function escHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escAttr(value) {
  return escHtml(value);
}

/**
 * Persist a candidate custom-sources list and throw unless the save actually
 * succeeded. `sendMessage` resolves `null` (not a rejection) on a runtime
 * error or timeout, so callers must check `success` themselves rather than
 * relying on a thrown error to catch a failed save.
 * @param {Array<{id:string,label:string,url:string}>} nextSources
 */
async function persistCustomJobSources(nextSources) {
  const resp = await sendMessage({ type: 'SAVE_SETTINGS_ONLY', payload: { settings: { custom_job_sources: nextSources } } });
  // Leave the message blank (rather than a generic default) on an
  // unsuccessful/null response so each caller's own catch block can supply
  // context-appropriate fallback text ("save" vs. "remove").
  if (!resp?.success) throw new Error(resp?.error || '');
}

export async function addCustomJobSource() {
  const nameInput = $('custom-source-name');
  const urlInput = $('custom-source-url');
  const name = nameInput?.value.trim() || '';
  const url = urlInput?.value.trim() || '';
  if (!name || !url) {
    setStatus('custom-source-status', '❌ Enter both a name and an RSS feed URL.', 'error');
    return;
  }

  const check = checkFeedUrl(url, { allowLocalNetwork: $('allow-local-network-feeds')?.checked === true });
  if (!check.ok) {
    setStatus('custom-source-status', '❌ ' + check.error, 'error');
    return;
  }
  const parsed = new URL(url);
  // Match patterns take no port; the grant covers this one host only.
  const origin = `${parsed.protocol}//${parsed.hostname}/*`;

  let hadAccess = false;
  try {
    hadAccess = typeof chrome !== 'undefined' && chrome.permissions?.contains
      ? await chrome.permissions.contains({ origins: [origin] })
      : false;
  } catch {
    hadAccess = false;
  }
  try {
    const granted = typeof chrome !== 'undefined' && chrome.permissions
      ? await chrome.permissions.request({ origins: [origin] })
      : true;
    if (!granted) {
      setStatus('custom-source-status', '❌ Permission denied — the extension needs access to this site to fetch its feed.', 'error');
      return;
    }
  } catch (err) {
    setStatus('custom-source-status', '❌ ' + (err?.message || 'Could not request site permission.'), 'error');
    return;
  }

  const id = `custom-${slugify(name)}-${Date.now().toString(36)}`;
  const next = [...customJobSources, { id, label: name, url }];
  try {
    await persistCustomJobSources(next);
    customJobSources = next;
    if (nameInput) nameInput.value = '';
    if (urlInput) urlInput.value = '';
    renderCustomJobSourcesList(customJobSources);
    setCardBadgeOnly('custom-sources-section', customJobSources.length > 0);
    setStatus('custom-source-status', `✅ Added "${name}".`, 'success');
  } catch (err) {
    await revokeNewFeedAccess(origin, hadAccess);
    setStatus('custom-source-status', '❌ ' + (err?.message || 'Failed to save custom source.'), 'error');
  }
}

/**
 * Give back the host access that was just granted for a feed that could not be
 * saved, unless it was already held or another saved feed uses the same host.
 */
async function revokeNewFeedAccess(origin, hadAccess) {
  if (hadAccess || typeof chrome === 'undefined' || !chrome.permissions?.remove) return;
  const stillUsed = customJobSources.some((s) => {
    try {
      const u = new URL(s.url);
      return `${u.protocol}//${u.hostname}/*` === origin;
    } catch {
      return false;
    }
  });
  if (stillUsed) return;
  try {
    await chrome.permissions.remove({ origins: [origin] });
  } catch {
    // The grant could not be removed; the user can revoke it in the browser's extension settings.
  }
}

/**
 * Persist the "Allow local-network feeds" setting. The checkbox is put back
 * to its previous state when the save does not succeed.
 */
export async function setAllowLocalNetworkFeeds(allowed) {
  const box = $('allow-local-network-feeds');
  try {
    const resp = await sendMessage({ type: 'SAVE_SETTINGS_ONLY', payload: { settings: { allow_local_network_feeds: allowed === true } } });
    if (!resp?.success) throw new Error(resp?.error || 'Failed to save the setting.');
    setStatus('custom-source-status', allowed ? 'Local-network feeds are allowed.' : 'Local-network feeds are off.', '');
  } catch (err) {
    if (box) box.checked = allowed !== true;
    setStatus('custom-source-status', '❌ ' + (err?.message || 'Failed to save the setting.'), 'error');
  }
}

export async function removeCustomJobSource(id) {
  const removed = customJobSources.find((s) => s.id === id);
  const next = customJobSources.filter((s) => s.id !== id);
  try {
    await persistCustomJobSources(next);
    customJobSources = next;
    renderCustomJobSourcesList(customJobSources);
    setCardBadgeOnly('custom-sources-section', customJobSources.length > 0);
    setStatus('custom-source-status', `Removed "${removed?.label || id}".`, '');
  } catch (err) {
    setStatus('custom-source-status', '❌ ' + (err?.message || 'Failed to remove custom source.'), 'error');
  }
}

function getOauthRedirectUri() {
  try {
    return (typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL)
      ? chrome.identity.getRedirectURL()
      : '';
  } catch {
    return '';
  }
}

async function connectLinkedIn() {
  const btn = $('connect-linkedin-btn');
  if (btn) btn.disabled = true;
  try {
    // Persist the latest Client ID/Secret so the service worker can read them.
    setStatus('linkedin-status', '⏳ Saving credentials…');
    const typed = typedSecrets();
    const settings = await readAiSettings();
    const saved = await sendMessage({ type: 'SAVE_SETTINGS_ONLY', payload: { settings } });
    if (saved?.success) noteSavedSecrets(settings, typed);

    setStatus('linkedin-status', '⏳ Opening LinkedIn sign-in…');
    const resp = await sendMessage({ type: 'LINKEDIN_CONNECT' });
    if (!resp?.success) throw new Error(resp?.error || 'LinkedIn connect failed.');

    const profile = resp.profile || {};
    if (profile.full_name && $('profile-full-name')) $('profile-full-name').value = profile.full_name;
    if (profile.email && $('profile-email')) $('profile-email').value = profile.email;
    setCardBadgeOnly('linkedin-oauth-section', true);
    setStatus('linkedin-status', `✅ Imported ${profile.full_name || 'your profile'} — open Profile to review and Save.`, 'success');
  } catch (err) {
    setStatus('linkedin-status', '❌ ' + (err?.message || 'LinkedIn connect failed.'), 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function connectGoogle() {
  const btn = $('connect-google-btn');
  if (btn) btn.disabled = true;
  try {
    setStatus('google-status', '⏳ Saving credentials…');
    const typed = typedSecrets();
    const settings = await readAiSettings();
    const saved = await sendMessage({ type: 'SAVE_SETTINGS_ONLY', payload: { settings } });
    if (saved?.success) noteSavedSecrets(settings, typed);

    setStatus('google-status', '⏳ Opening Google sign-in…');
    const resp = await sendMessage({ type: 'GOOGLE_CONNECT' });
    if (!resp?.success) throw new Error(resp?.error || 'Google connect failed.');

    const profile = resp.profile || {};
    if (profile.full_name && $('profile-full-name')) $('profile-full-name').value = profile.full_name;
    if (profile.email && $('profile-email')) $('profile-email').value = profile.email;
    setCardBadgeOnly('google-oauth-section', true);
    setStatus('google-status', `✅ Imported ${profile.full_name || 'your profile'} — open Profile to review and Save.`, 'success');
  } catch (err) {
    setStatus('google-status', '❌ ' + (err?.message || 'Google connect failed.'), 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Save AI settings via the background service worker.
 */
export async function handleSaveAiSettings() {
  try {
    const typed = typedSecrets();
    const settings = await readAiSettings();
    const resp = await sendMessage({
      type: 'SAVE_SETTINGS_ONLY',
      payload: { settings },
    });
    if (!resp?.success) throw new Error(resp?.error || 'Failed to save settings.');
    // A deliberate Save is the moment each now-configured card collapses.
    noteSavedSecrets(settings, typed);
    syncSettingsCardsFromState(settings, {
      apiKey: hasSavedSecret('api-key-input'),
      linkedinSecret: hasSavedSecret('linkedin-client-secret'),
      googleSecret: hasSavedSecret('google-client-secret'),
    });
    setStatus('ai-status', '✅ Settings saved!', 'success');
  } catch (err) {
    setStatus('ai-status', '❌ ' + (err.message || 'Failed to save settings.'), 'error');
  }
}

/**
 * Initialize all AI panel event handlers and UI logic.
 */
// ── AI assistant access (native messaging bridge) ──────────────────────────

const BRIDGE_SETUP_HINT = 'On. One more step, once: ask your AI assistant to run any ats-fill tracker command (or run "npx -y github:nitsuah/ats-fill setup") so the local helper gets installed.';

async function refreshBridgeUi({ checkNow = false } = {}) {
  const box = $('ai-bridge-optin');
  if (!box || !chrome.permissions) return;
  const granted = await chrome.permissions.contains({ permissions: ['nativeMessaging'] });
  box.checked = granted;
  setCardBadgeOnly('ai-bridge-section', granted);
  if (!granted) {
    setStatus('ai-bridge-status', '');
    return;
  }
  const status = checkNow
    ? await sendMessage({ type: 'NATIVE_BRIDGE_CHECK' }, { timeout: 15_000 })
    : (await chrome.storage.local.get('nativeBridgeStatus')).nativeBridgeStatus;
  if (status?.connected) setStatus('ai-bridge-status', '✅ Connected. Assistants on this computer can update your tracker.', 'success');
  else if (status?.error) {
    const when = status.at ? ` (last tried ${new Date(status.at).toLocaleTimeString()})` : '';
    setStatus('ai-bridge-status', `On, but ats-fill can't reach the helper: ${status.error}${when} ${BRIDGE_SETUP_HINT.replace(/^On\. /, '')}`);
  } else setStatus('ai-bridge-status', BRIDGE_SETUP_HINT);
}

async function handleBridgeToggle(event) {
  const box = event.currentTarget;
  if (box.checked) {
    // The service worker asks for the permission, so Chrome's Allow prompt
    // survives the popup closing when the prompt takes focus. Send before any
    // other await: the click's user gesture ends there.
    setStatus('ai-bridge-status', 'Chrome will ask you to allow this. Click Allow.');
    const status = await sendMessage({ type: 'NATIVE_BRIDGE_ENABLE' }, { timeout: 120_000 });
    if (!status?.enabled) {
      box.checked = false;
      // null: no answer from the background (timeout or runtime error), not a closed prompt.
      const message = !status ? 'Couldn\'t reach ats-fill\'s background. Try the switch again.'
        : status.error ? '❌ ' + status.error
          : 'Not turned on: Chrome\'s Allow prompt was closed.';
      setStatus('ai-bridge-status', message);
      return;
    }
  } else {
    await chrome.permissions.remove({ permissions: ['nativeMessaging'] });
  }
  await refreshBridgeUi();
}

export function initAiHandlers() {
  $('ai-bridge-optin')?.addEventListener('change', handleBridgeToggle);
  refreshBridgeUi().catch(() => {});

  // Save AI settings
  const saveBtn = $('save-ai-settings-btn');
  if (saveBtn) saveBtn.onclick = handleSaveAiSettings;

  // LinkedIn OAuth — show the redirect URL to register, copy, and connect.
  const redirectEl = $('oauth-redirect-uri');
  if (redirectEl) {
    const uri = getOauthRedirectUri();
    redirectEl.textContent = uri || '(open in the installed extension to see this)';
  }
  $('copy-redirect-uri-btn')?.addEventListener('click', async () => {
    const uri = getOauthRedirectUri();
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      setStatus('linkedin-status', '✅ Redirect URL copied.', 'success');
    } catch {
      setStatus('linkedin-status', uri, '');
    }
  });
  $('connect-linkedin-btn')?.addEventListener('click', connectLinkedIn);
  $('connect-google-btn')?.addEventListener('click', connectGoogle);
  for (const [field, inputId] of SECRET_INPUTS) {
    document.querySelector(`[data-remove-secret="${inputId}"]`)
      ?.addEventListener('click', () => removeSavedSecret(field, inputId));
  }

  // Custom job sources — add via button, remove via event delegation on the list.
  $('add-custom-source-btn')?.addEventListener('click', addCustomJobSource);
  $('allow-local-network-feeds')?.addEventListener('change', (e) => setAllowLocalNetworkFeeds(e.target.checked));
  $('custom-job-sources-list')?.addEventListener('click', (event) => {
    const removeBtn = event.target.closest('[data-remove-id]');
    if (!removeBtn) return;
    removeCustomJobSource(removeBtn.dataset.removeId);
  });
}
