/**
 * content/form-filler.js - Form field filling and manipulation logic
 * Extracted from content.js (lines 534-897)
 */

import { qs, hasExtensionContext, isExtensionContextInvalidatedError, warnIfRelevant } from './utils.js';
export { collectCustomQuestions } from './questionCollector.js';
import { resolveAnswerKeyFromCandidates, normalizeLookupText, getAssociatedLabelText, getFieldContextText, getDraftFieldContextText, setFieldValue, getRadioOptionText, fireEvents, highlightField } from './form-filler-fields.js';
export { setFieldValue, highlightField } from './form-filler-fields.js';

/* ── Custom question collector ───────────────────────────────────────── */

/* ── Load field-map.json ──────────────────────────────────────────────── */

export async function loadFieldMap() {
  try {
    const url = chrome.runtime.getURL('data/field-map.json');
    const res = await fetch(url);
    return await res.json();
  } catch {
    return {};
  }
}

/* ── Form filler ──────────────────────────────────────────────────────── */

export function getFillableInputs() {
  return Array.from(document.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="file"]), textarea, select'
  )).filter((el) => {
    if (el.disabled || el.readOnly) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

export function fillForm(answers, fieldMap) {
  const inputs = getFillableInputs();

  let filled = 0;
  let preserved = 0;
  const unresolved = [];

  for (const input of inputs) {
    const key = resolveFieldKey(input, fieldMap, answers);
    if (!key) {
      unresolved.push(describeUnresolvedField(input, 'No matching saved answer yet'));
      continue;
    }

    const value = answers[key];
    if (value === undefined || value === null || value === '' || (typeof value === 'string' && !value.trim())) {
      unresolved.push(describeUnresolvedField(input, 'Answer still needs manual input'));
      continue;
    }

    if (hasMeaningfulValue(input)) {
      preserved++;
      continue;
    }

    const didFill = setFieldValue(input, String(value));
    if (didFill) {
      filled++;
      highlightField(input);
    } else {
      unresolved.push(describeUnresolvedField(input, 'Review the available choices manually'));
    }
  }

  const uniqueUnresolved = dedupeUnresolvedFields(unresolved);
  const skipped = preserved + uniqueUnresolved.length;
  console.info(`[apply-bot] Filled ${filled} field(s), preserved ${preserved}, unresolved ${uniqueUnresolved.length}.`);
  queueDraftSave();
  return { filled, preserved, skipped, unresolved: uniqueUnresolved };
}

function resolveFieldKey(el, fieldMap, answers = {}) {
  const candidates = [
    el.name,
    el.id,
    el.getAttribute('placeholder'),
    el.getAttribute('aria-label'),
    el.getAttribute('data-label'),
    getAssociatedLabelText(el),
    getFieldContextText(el),
  ].filter(Boolean);

  return resolveAnswerKeyFromCandidates(candidates, fieldMap, answers);
}

export function hasMeaningfulValue(el) {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();

  if (type === 'radio' && el.name) {
    return Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`))
      .some((radio) => radio.checked);
  }

  if (type === 'checkbox') {
    return getCheckboxGroupMembers(el).some((checkbox) => checkbox.checked);
  }

  if (tag === 'select') return !!String(el.value || '').trim();
  return !!String(el.value || '').trim();
}

export function describeField(el) {
  return (
    getAssociatedLabelText(el) ||
    el.getAttribute('aria-label') ||
    el.getAttribute('placeholder') ||
    el.name ||
    el.id ||
    'unlabeled field'
  ).trim();
}

function describeUnresolvedField(el, reason = '') {
  return {
    label: describeField(el),
    draftKey: getDraftFieldKey(el),
    type: (el.getAttribute('type') || el.tagName || '').toLowerCase(),
    reason: String(reason || '').trim(),
  };
}

function dedupeUnresolvedFields(items = []) {
  const seen = new Set();
  return items.filter((item) => {
    const label = typeof item === 'string' ? item : (item?.label || '');
    const key = typeof item === 'string' ? item : (item?.draftKey || label);
    if (!label || !key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function findFieldForReviewTarget(target = {}) {
  const fields = collectDraftableFields();
  const requestedKey = String(target?.draftKey || '').trim();
  if (requestedKey) {
    const byKey = fields.find((field) => getDraftFieldKey(field) === requestedKey);
    if (byKey) return byKey;
  }

  const label = normalizeLookupText(target?.label || target?.question || target?.field || target || '');
  if (!label) return null;

  return fields.find((field) => normalizeLookupText(describeField(field)) === label)
    || fields.find((field) => {
      const combined = normalizeLookupText(`${describeField(field)} ${getFieldContextText(field) || ''}`);
      return combined.includes(label) || label.includes(normalizeLookupText(describeField(field)));
    })
    || null;
}

/* ── Draft caching / restoration ───────────────────────────────────────── */

const DRAFT_STORAGE_KEY = 'applicationDrafts';
let draftSaveTimer = null;
let draftRestoreTimer = null;
let draftPersistenceStarted = false;
// Fields the user changed themselves (trusted events). Only these may be offered as learned answers.
const userEditedFields = new WeakMap();
function markUserEdited(el) {
  userEditedFields.set(el, fieldSignature(el));
}
// What a field holds: its checked state for choices, else its value.
function fieldSignature(el) {
  const type = ((el.getAttribute && el.getAttribute('type')) || '').toLowerCase();
  return type === 'radio' || type === 'checkbox' ? `checked:${Boolean(el.checked)}` : `value:${String(el.value ?? '')}`;
}
// True only while the field still holds what the user's own edit left in it,
// so a value the page swapped in afterwards is not learned.
function isUserValue(el) {
  return userEditedFields.has(el) && userEditedFields.get(el) === fieldSignature(el);
}

function initDraftPersistence() {
  if (draftPersistenceStarted) return;
  draftPersistenceStarted = true;

  const handleFieldEvent = (event) => {
    const target = event.target;
    if (isDraftableField(target)) {
      if (event.isTrusted && event.type !== 'blur') markUserEdited(target);
      queueDraftSave();
    }
  };

  document.addEventListener('input', handleFieldEvent, true);
  document.addEventListener('change', handleFieldEvent, true);
  document.addEventListener('blur', handleFieldEvent, true);
  window.addEventListener('beforeunload', saveDraftNow);
  window.addEventListener('pageshow', scheduleDraftRestore);

  const observer = new MutationObserver((mutations) => {
    const addedFormFields = mutations.some((mutation) =>
      Array.from(mutation.addedNodes || []).some((node) =>
        node.nodeType === Node.ELEMENT_NODE &&
        (node.matches?.('input, textarea, select') || node.querySelector?.('input, textarea, select'))
      )
    );

    if (addedFormFields) {
      scheduleDraftRestore();
    }
  });

  observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
  });

  scheduleDraftRestore();
}

function isDraftableField(el) {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName?.toLowerCase();
  if (!['input', 'textarea', 'select'].includes(tag)) return false;

  const type = (el.getAttribute('type') || '').toLowerCase();
  if (['hidden', 'submit', 'button', 'reset', 'file', 'password'].includes(type)) return false;
  if (el.disabled) return false;
  return true;
}

const DRAFT_TRACKING_PARAMS = /^(utm_.*|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl|_hsenc|_hsmi|gh_src|li_fat_id|igshid|session(_?id)?|sid|jsessionid|token|nonce|timestamp|ts|_t)$/i;

/** Page key without the query string (format used before queries were keyed). */
function getLegacyDraftPageKey() {
  try {
    const url = new URL(location.href);
    return `${url.origin}${url.pathname}`.replace(/\/$/, '') || url.origin;
  } catch {
    return location.href.split('#')[0].split('?')[0];
  }
}

/**
 * Draft for this page. Old drafts were keyed without the query, which is the
 * same key as today's when the normalised query is empty, so no extra lookup
 * is needed and drafts for other query variants are never shown.
 */
function findDraftForPage(drafts) {
  return drafts?.[getDraftPageKey()];
}

/** Page key including a normalised query: sorted params, tracking params dropped. */
function getDraftPageKey() {
  const base = getLegacyDraftPageKey();
  try {
    const url = new URL(location.href);
    const params = [...url.searchParams.entries()]
      .filter(([name]) => !DRAFT_TRACKING_PARAMS.test(name))
      .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    if (!params.length) return base;
    return `${base}?${new URLSearchParams(params).toString()}`;
  } catch {
    return base;
  }
}

export function getDraftFieldKey(el) {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  const base = normalizeLookupText([
    el.name,
    el.id,
    el.getAttribute('placeholder'),
    el.getAttribute('aria-label'),
    el.getAttribute('data-label'),
    getAssociatedLabelText(el),
    getDraftFieldContextText(el),
  ].filter(Boolean).join(' | '));

  if (type === 'radio' || type === 'checkbox') {
    return `${type}:${base || el.name || el.id || 'field'}`;
  }

  return `${tag}:${type || tag}:${base || el.name || el.id || 'field'}`;
}

function getChoiceIdentity(el) {
  return String(getRadioOptionText(el) || el.value || el.id || '').trim();
}

function getCheckboxGroupMembers(el) {
  if (!el) return [];
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type !== 'checkbox') return [el];

  if (el.name) {
    return Array.from(document.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`));
  }

  const groupKey = getDraftFieldKey(el);
  return collectDraftableFields().filter((field) => getDraftFieldKey(field) === groupKey);
}

function collectDraftableFields() {
  return Array.from(document.querySelectorAll('input, textarea, select')).filter(isDraftableField);
}

function queueDraftSave() {
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    saveDraftNow().catch((err) => warnIfRelevant('[apply-bot] Failed to save page draft.', err));
  }, 150);
}

async function saveDraftNow() {
  if (!hasExtensionContext()) return;

  try {
    const fields = {};
    const processedGroups = new Set();

    for (const el of collectDraftableFields()) {
      const key = getDraftFieldKey(el);
      if (!key) continue;

      const type = (el.getAttribute('type') || '').toLowerCase();
      if ((type === 'radio' || type === 'checkbox') && processedGroups.has(key)) continue;

      if (type === 'radio') {
        processedGroups.add(key);
        const radios = el.name
          ? Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`))
          : [el];
        const checked = radios.find((radio) => radio.checked);
        if (checked) fields[key] = getChoiceIdentity(checked);
        continue;
      }

      if (type === 'checkbox') {
        processedGroups.add(key);
        const members = getCheckboxGroupMembers(el);
        if (members.length > 1) {
          const selected = members.filter((member) => member.checked).map(getChoiceIdentity).filter(Boolean);
          if (selected.length) fields[key] = selected;
        } else {
          fields[key] = el.checked;
        }
        continue;
      }

      const value = String(el.value || '');
      if (value.trim()) {
        fields[key] = value;
      }
    }

    const data = await chrome.storage.local.get(DRAFT_STORAGE_KEY);
    const drafts = data[DRAFT_STORAGE_KEY] || {};
    drafts[getDraftPageKey()] = {
      updatedAt: new Date().toISOString(),
      fields,
    };

    const entries = Object.entries(drafts).sort((a, b) =>
      String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || ''))
    );
    const trimmedDrafts = Object.fromEntries(entries.slice(0, 50));

    await chrome.storage.local.set({ [DRAFT_STORAGE_KEY]: trimmedDrafts });

    const learnedEntries = collectLearnedAnswerEntries();
    if (Object.keys(learnedEntries).length) {
      chrome.runtime.sendMessage({
        type: 'SAVE_LEARNED_DEFAULTS',
        payload: { entries: learnedEntries },
      }).catch(() => {});
    }
  } catch (err) {
    if (isExtensionContextInvalidatedError(err)) return;
    throw err;
  }
}

function collectLearnedAnswerEntries() {
  const entries = {};
  const processedGroups = new Set();

  for (const el of collectDraftableFields()) {
    const label = describeField(el);
    const key = getDraftFieldKey(el);
    if (!label || label === 'unlabeled field' || !key || processedGroups.has(key)) continue;

    const type = (el.getAttribute('type') || '').toLowerCase();

    if (type === 'radio') {
      processedGroups.add(key);
      const radios = el.name
        ? Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`))
        : [el];
      if (!radios.some((radio) => isUserValue(radio))) continue;
      const checked = radios.find((radio) => radio.checked);
      if (checked) entries[label] = getChoiceIdentity(checked);
      continue;
    }

    if (type === 'checkbox') {
      processedGroups.add(key);
      const members = getCheckboxGroupMembers(el);
      if (!members.some((member) => isUserValue(member))) continue;
      if (members.length > 1) {
        const selected = members.filter((member) => member.checked).map(getChoiceIdentity).filter(Boolean);
        if (selected.length) entries[label] = selected.join(', ');
      } else if (el.checked) {
        entries[label] = 'Yes';
      }
      continue;
    }

    if (!isUserValue(el)) continue;
    const value = String(el.value || '').trim();
    if (value) entries[label] = value;
  }

  return entries;
}

function scheduleDraftRestore() {
  if (draftRestoreTimer) clearTimeout(draftRestoreTimer);
  draftRestoreTimer = setTimeout(() => {
    restoreDraftValues().catch((err) => warnIfRelevant('[apply-bot] Failed to restore page draft.', err));
  }, 120);
}

async function restoreDraftValues() {
  if (!hasExtensionContext()) return;

  try {
    const data = await chrome.storage.local.get(DRAFT_STORAGE_KEY);
    const draft = findDraftForPage(data[DRAFT_STORAGE_KEY]);
    if (!draft?.fields) return;

    const processedGroups = new Set();

    for (const el of collectDraftableFields()) {
      const key = getDraftFieldKey(el);
      if (!key || processedGroups.has(key) || !(key in draft.fields)) continue;
      if (hasMeaningfulValue(el)) continue;

      const type = (el.getAttribute('type') || '').toLowerCase();
      const storedValue = draft.fields[key];

      if (type === 'radio') {
        processedGroups.add(key);
        if (storedValue) setFieldValue(el, String(storedValue));
        continue;
      }

      if (type === 'checkbox') {
        processedGroups.add(key);
        if (Array.isArray(storedValue)) {
          const selected = storedValue.map((value) => normalizeLookupText(value));
          for (const member of getCheckboxGroupMembers(el)) {
            const shouldCheck = selected.includes(normalizeLookupText(getChoiceIdentity(member)));
            if (member.checked !== shouldCheck) {
              member.checked = shouldCheck;
              fireEvents(member, ['input', 'change', 'click']);
            }
          }
        } else if (typeof storedValue === 'boolean') {
          if (el.checked !== storedValue) {
            el.checked = storedValue;
            fireEvents(el, ['input', 'change', 'click']);
          }
        }
        continue;
      }

      if (storedValue) {
        setFieldValue(el, String(storedValue));
      }
    }
  } catch (err) {
    if (isExtensionContextInvalidatedError(err)) return;
    throw err;
  }
}
