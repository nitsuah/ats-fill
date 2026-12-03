// Page drafts and learned answers: capture, save and restore.
// A classic script: it shares the content-script global scope with the other content/ files and must be
// loaded before content.js (manifest.json and both injection lists in lib/utils.js).

// ── Draft caching / restoration ──────────────────────────────────────────────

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

function getDraftFieldKey(el) {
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
  // Yes/No groups are restored by the page from its own button state; their
  // hidden checkbox has no label and toggling it directly desyncs the buttons.
  // A type-ahead's input holds the search text, not the chosen answer, so
  // saving or learning it would replay a half-typed query on other forms.
  return Array.from(document.querySelectorAll('input, textarea, select'))
    .filter((el) => isDraftableField(el) && !el.closest(YES_NO_GROUP_SELECTOR) && !el.matches(COMBOBOX_SELECTOR));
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
      if (checked && !isUntouchedAutofillGroup(radios)) fields[key] = getChoiceIdentity(checked);
      continue;
    }

    if (type === 'checkbox') {
      processedGroups.add(key);
      const members = getCheckboxGroupMembers(el);
      if (isUntouchedAutofillGroup(members)) continue;
      if (members.length > 1) {
        const selected = members.filter((member) => member.checked).map(getChoiceIdentity).filter(Boolean);
        if (selected.length) fields[key] = selected;
      } else {
        fields[key] = el.checked;
      }
      continue;
    }

    const value = String(el.value || '');
    if (value.trim() && !isUntouchedAutofill(el)) {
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
    const type = (el.getAttribute('type') || '').toLowerCase();
    const isChoice = type === 'radio' || type === 'checkbox';
    const key = getDraftFieldKey(el);
    if (!key || processedGroups.has(key)) continue;

    if (isChoice) {
      processedGroups.add(key);
      const members = type === 'radio'
        ? (el.name ? Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`)) : [el])
        : getCheckboxGroupMembers(el);
      if (isUntouchedAutofillGroup(members)) continue;
      if (!members.some((member) => isUserValue(member))) continue;
      // A group is learned under its question. A single checkbox's own label
      // is the question; for a multi-option group the option label is not.
      const label = type === 'radio' || members.length > 1 ? getChoiceGroupLabel(el) : describeField(el);
      if (!label || label === 'unlabeled field') continue;

      if (type === 'radio') {
        const checked = members.find((radio) => radio.checked);
        if (checked) entries[label] = getChoiceIdentity(checked);
      } else if (members.length > 1) {
        const selected = members.filter((member) => member.checked).map(getChoiceIdentity).filter(Boolean);
        if (selected.length) entries[label] = selected.join(', ');
      } else if (el.checked) {
        entries[label] = 'Yes';
      }
      continue;
    }

    const label = describeField(el);
    if (!label || label === 'unlabeled field' || isUntouchedAutofill(el)) continue;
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
