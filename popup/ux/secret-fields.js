// secret-fields.js
// GET_STATE only says whether a credential is saved, so these inputs start
// empty. An empty input means "leave the stored value alone"; clearing is a
// separate, explicit remove action.

export const OAUTH_SECRET_FIELDS = [
  ['linkedin_client_secret', 'linkedin-client-secret'],
  ['google_client_secret', 'google-client-secret'],
];

/** Show whether a value is saved: placeholder, `data-has-saved` and the remove button. */
export function markSecretSaved(inputId, saved) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.dataset.defaultPlaceholder ??= el.placeholder;
  el.dataset.hasSaved = saved ? 'true' : 'false';
  el.placeholder = saved ? 'Saved. Type a new value to replace it.' : el.dataset.defaultPlaceholder;
  document.querySelector(`[data-remove-secret="${inputId}"]`)?.classList.toggle('hidden', !saved);
}

export function hasSavedSecret(inputId) {
  return document.getElementById(inputId)?.dataset.hasSaved === 'true';
}

/**
 * OAuth secrets the user typed, encrypted. Untouched inputs are left out.
 * @param {(plain: string) => Promise<unknown>} encrypt
 */
export async function readTypedOauthSecrets(encrypt) {
  const typed = {};
  for (const [field, inputId] of OAUTH_SECRET_FIELDS) {
    const value = document.getElementById(inputId)?.value.trim();
    if (value) typed[field] = await encrypt(value);
  }
  return typed;
}
