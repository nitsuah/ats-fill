// Yes/No button groups, comboboxes, resume attachment, selects and field events.
// A classic script: it shares the content-script global scope with the other content/ files and must be
// loaded before content.js (manifest.json and both injection lists in lib/utils.js).

// ── Yes/No button groups (Ashby) ──────────────────────────────────────────────

const YES_NO_GROUP_SELECTOR = '.ashby-application-form-input-yesno';

function fillYesNoButtonGroups(answers = {}, fieldMap = {}) {
  let filled = 0;
  let preserved = 0;
  const unresolved = [];

  for (const group of document.querySelectorAll(YES_NO_GROUP_SELECTOR)) {
    const buttons = Array.from(group.querySelectorAll('button')).filter(isChoiceButton);
    const label = getYesNoGroupLabel(group);
    if (!buttons.length || !label) continue;

    if (buttons.some((button) => button.getAttribute('aria-pressed') === 'true')) {
      preserved++;
      continue;
    }

    const key = resolveAnswerKeyFromCandidates([label], fieldMap, answers);
    const value = key ? answers[key] : '';
    if (!value || isNonAnswer(value)) {
      unresolved.push({ label, reason: key ? 'Answer still needs manual input' : 'No matching saved answer yet', type: 'yesno' });
      continue;
    }

    const choice = parseYesNoAnswer(value);
    const button = choice && buttons.find((b) => getYesNoButtonOption(b) === choice);
    if (!button) {
      unresolved.push({ label, reason: 'Review the available choices manually', type: 'yesno' });
      continue;
    }

    button.click();
    highlightField(button);
    filled++;
  }

  return { filled, preserved, unresolved };
}

// Only plain type="button" controls are clicked; submit/reset buttons are never triggered.
function isChoiceButton(button) {
  return button.type === 'button' && !button.disabled;
}

function getYesNoGroupLabel(group) {
  const entry = group.closest('.ashby-application-form-field-entry') || group.parentElement;
  return (entry?.querySelector('label, legend')?.textContent || '').trim();
}

function getYesNoButtonOption(button) {
  return String(button.dataset?.option || button.textContent || '').trim().toLowerCase();
}

/**
 * Map an answer to 'yes' / 'no' only when it starts with an explicit yes or no.
 * Anything else ("Not specified.", "It depends") returns null so the question
 * is left for the user instead of guessing.
 */
function parseYesNoAnswer(value) {
  if (isNonAnswer(value)) return null; // "No answer" is not a "no"
  const text = String(value || '').trim().toLowerCase();
  if (/^(yes|y|true)\b/.test(text)) return 'yes';
  if (/^(no|n|false)\b/.test(text)) return 'no';
  return null;
}

// ── Type-ahead comboboxes (react-select on Greenhouse, Ashby autocomplete) ───
// These keep the chosen option in component state, not in the input's value,
// so setting .value does nothing. Open the menu the way a pointer would,
// type a search, wait for options, then click the one that matches.

const COMBOBOX_SELECTOR = 'input[role="combobox"][aria-autocomplete="list"]';
const COMBOBOX_OPTION_TIMEOUT_MS = 6000;

const US_STATES = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut',
  de: 'delaware', dc: 'district of columbia', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois',
  in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana',
  ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico', ny: 'new york',
  nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania',
  ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah',
  vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};

async function fillComboboxes(answers = {}, fieldMap = {}) {
  let filled = 0;
  const unresolved = [];

  for (const input of document.querySelectorAll(COMBOBOX_SELECTOR)) {
    if (input.disabled || input.closest('.iti')) continue; // phone-number country pickers manage themselves
    if (getComboboxSelectedText(input)) continue;

    const key = resolveFieldKey(input, fieldMap, answers, { includeContext: false });
    const value = key ? answers[key] : '';
    if (!value || isNonAnswer(value)) {
      if (input.required || input.getAttribute('aria-required') === 'true') {
        unresolved.push({ label: describeField(input), reason: 'No matching saved answer yet', type: 'combobox' });
      }
      continue;
    }

    const option = await chooseComboboxOption(input, String(value), describeField(input));
    if (option) {
      filled++;
      highlightField(input.closest('[class*="__control"]') || input);
    } else {
      unresolved.push({ label: describeField(input), reason: `No option matched "${value}"`, type: 'combobox' });
    }
  }

  return { filled, unresolved };
}

async function chooseComboboxOption(input, value, label = '') {
  openCombobox(input);
  await delay(150);
  // Short fixed lists (Yes/No, veteran status) are matched without typing,
  // since a search for "US Citizen" would filter the right option away.
  let options = getComboboxOptions(input);
  let match = options.length && options.length <= 12
    ? pickComboboxOption(options, value) || pickComboboxFallback(options, value, label)
    : null;

  if (!match) {
    // Search by the most specific part ("Reston, VA" → "Reston"), match on all of it.
    setComboboxQuery(input, value.split(',')[0].trim());
    const deadline = Date.now() + COMBOBOX_OPTION_TIMEOUT_MS;
    let lastCount = -1;
    let stablePolls = 0;
    while (Date.now() < deadline) {
      await delay(250);
      options = getComboboxOptions(input);
      if (!options.length) {
        // react-select shows "No options" once the search matched nothing.
        if (document.querySelector('[class*="menu-notice--no-options"]')) break;
        continue;
      }
      // Async sources (location search) can show a stale list first; keep
      // polling until a match shows up or the list stops changing.
      match = pickComboboxOption(options, value);
      if (match) break;
      stablePolls = options.length === lastCount ? stablePolls + 1 : 0;
      lastCount = options.length;
      if (stablePolls >= 3) {
        match = pickComboboxFallback(options, value, label);
        break;
      }
    }
  }

  if (match) {
    match.scrollIntoView?.({ block: 'nearest' });
    match.click();
    await delay(150);
    if (getComboboxSelectedText(input)) return match;
  }

  // Leave nothing half-typed behind.
  setComboboxQuery(input, '');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return null;
}

function openCombobox(input) {
  const control = input.closest('[class*="__control"]') || input.parentElement;
  // react-select opens on mousedown over the control, but ignores it on the input itself.
  const target = control?.querySelector('[class*="__indicators"], [class*="__value-container"]')
    || input.closest('[class*="inputContainer"]')?.querySelector('button')
    || control;
  input.focus({ preventScroll: true });
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    const EventType = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    target?.dispatchEvent(new EventType(type, { bubbles: true, cancelable: true, button: 0 }));
  }
}

function setComboboxQuery(input, query) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(input, query); else input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function getComboboxOptions(input) {
  const listIds = [input.getAttribute('aria-controls'), input.getAttribute('aria-owns')].filter(Boolean);
  const scoped = listIds.flatMap((id) => Array.from(document.getElementById(id)?.querySelectorAll('[role="option"]') || []));
  if (scoped.length) return scoped;
  if (input.id) {
    const reactSelect = Array.from(document.querySelectorAll(`[id^="react-select-${CSS.escape(input.id)}-option"]`));
    if (reactSelect.length) return reactSelect;
  }
  return Array.from(document.querySelectorAll('[role="option"]'))
    .filter((option) => !option.closest('.iti') && option.offsetParent !== null);
}

function getComboboxSelectedText(input) {
  const control = input.closest('[class*="__control"]');
  return control?.querySelector('[class*="single-value"], [class*="multi-value__label"]')?.textContent?.trim() || '';
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Resume attachment ─────────────────────────────────────────────────────────

const RESUME_INPUT_PATTERN = /\b(resume|cv|curriculum vitae)\b/i;
const NOT_RESUME_INPUT_PATTERN = /\b(cover letter|transcript|portfolio|writing sample|autofill|auto-fill|parse)\b/i;

/**
 * Attach the saved resume file to upload fields labelled Resume/CV.
 * Only real uploaded files are attached (never a text preview), only to empty
 * inputs, and never to "autofill from resume" dropzones that would overwrite
 * the answers ats-fill just filled.
 */
async function attachSavedResume() {
  const settings = (await chrome.storage.local.get('settings')).settings || {};
  if (settings.auto_attach_resume === false) return { attached: 0, reason: 'off' };

  const inputs = Array.from(document.querySelectorAll('input[type="file"]'))
    .filter((input) => !input.disabled && !(input.files && input.files.length) && isResumeFileInput(input));
  if (!inputs.length) return { attached: 0, reason: 'no-field' };

  const response = await chrome.runtime.sendMessage({ type: 'GET_RESUME_ATTACHMENT' }).catch(() => null);
  const attachment = response?.attachment;
  if (!attachment || attachment.downloadMode !== 'data-url' || !attachment.data) {
    return { attached: 0, reason: 'no-file' };
  }

  const file = dataUrlToFile(attachment.data, attachment.name, attachment.mimeType);
  let attached = 0;
  for (const input of inputs) {
    if (!fileMatchesAccept(file, input.accept)) continue;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    attached++;
  }
  return { attached, name: file.name, reason: attached ? 'attached' : 'type-not-accepted' };
}

function isResumeFileInput(input) {
  const text = [
    input.name,
    input.id,
    input.getAttribute('aria-label'),
    input.getAttribute('data-label'),
    getAssociatedLabelText(input),
    input.closest('.ashby-application-form-field-entry, .field, fieldset')?.querySelector('label, legend')?.textContent,
  ].filter(Boolean).join(' ').replace(/[_-]+/g, ' ');
  return RESUME_INPUT_PATTERN.test(text) && !NOT_RESUME_INPUT_PATTERN.test(text);
}

// Decoded locally rather than with fetch(dataUrl), which a strict page CSP can block.
function dataUrlToFile(dataUrl, name, mimeType) {
  const [header, base64 = ''] = String(dataUrl).split(',', 2);
  const type = mimeType || header.match(/^data:([^;,]+)/)?.[1] || 'application/pdf';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name || 'resume.pdf', { type });
}

function fileMatchesAccept(file, accept = '') {
  const rules = String(accept || '').split(',').map((rule) => rule.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return rules.some((rule) => (rule.startsWith('.') ? name.endsWith(rule)
    : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule));
}

function findBestSelectOptionValue(options = [], value = '') {
  const desired = normalizeLookupText(value);
  if (!desired) return null;

  const normalizedOptions = Array.from(options || []).map((option) => ({
    ...option,
    value: String(option?.value ?? ''),
    text: String(option?.text ?? option?.label ?? option?.innerText ?? option?.value ?? '').trim(),
    normalizedValue: normalizeLookupText(option?.value ?? ''),
    normalizedText: normalizeLookupText(option?.text ?? option?.label ?? option?.innerText ?? option?.value ?? ''),
  })).filter((option) => option.normalizedValue || option.normalizedText);

  for (const option of normalizedOptions) {
    if (option.normalizedValue === desired || option.normalizedText === desired) {
      return option;
    }
  }

  const directMatch = normalizedOptions.find((option) => (
    option.normalizedText.includes(desired) || desired.includes(option.normalizedText) ||
    option.normalizedValue.includes(desired) || desired.includes(option.normalizedValue)
  ));
  if (directMatch) return directMatch;

  const wantsNegative = matchesNegativeChoice(desired) || /no sponsorship|required sponsorship|without sponsorship|do not require/.test(desired);
  const wantsPositive = matchesPositiveChoice(desired) || /require sponsorship|need sponsorship|visa sponsorship/.test(desired);
  const wantsImmediate = /immediate|asap|right away|available now/.test(desired);

  let best = null;
  let bestScore = 0;

  for (const option of normalizedOptions) {
    const text = `${option.normalizedValue} ${option.normalizedText}`.trim();
    let score = 0;

    if (wantsNegative && matchesNegativeChoice(text)) score += 5;
    if (wantsPositive && matchesPositiveChoice(text)) score += 5;
    if (wantsImmediate && /immediate|asap|right away|available now/.test(text)) score += 5;

    if (/2 week|two week/.test(desired) && /2 week|two week/.test(text)) score += 6;
    if (/month|30 day/.test(desired) && /month|30 day/.test(text)) score += 4;
    if (/remote/.test(desired) && /remote/.test(text)) score += 4;
    if (/hybrid/.test(desired) && /hybrid/.test(text)) score += 4;
    if (/on site|onsite/.test(desired) && /on site|onsite/.test(text)) score += 4;
    if (/prefer not/.test(desired) && /prefer not/.test(text)) score += 6;

    const overlapTokens = desired.split(' ').filter((token) => token.length > 2 && text.includes(token)).length;
    score += overlapTokens;

    if (score > bestScore) {
      best = option;
      bestScore = score;
    }
  }

  return bestScore > 0 ? best : null;
}

function setSelectValue(el, value) {
  const match = findBestSelectOptionValue(Array.from(el.options).map((opt) => ({
    value: opt.value,
    text: opt.text,
    option: opt,
  })), value);

  if (!match?.option) return false;

  el.value = match.option.value; fireEvents(el, ['focus', 'focusin', 'change', 'blur', 'focusout']); return true;
}

const FOCUS_EVENT_TYPES = new Set(['focus', 'blur', 'focusin', 'focusout']);

function fireEvents(el, events) {
  for (const type of events) {
    // focus/blur don't bubble in browsers; focusin/focusout do (React listens to those).
    const bubbles = type !== 'focus' && type !== 'blur';
    el.dispatchEvent(FOCUS_EVENT_TYPES.has(type) ? new FocusEvent(type, { bubbles }) : new Event(type, { bubbles }));
  }
}

function highlightField(el) {
  const orig = el.style.outline;
  el.style.outline = '2px solid #4ade80';
  el.style.outlineOffset = '2px';
  setTimeout(() => { el.style.outline = orig; el.style.outlineOffset = ''; }, 3000);
}
