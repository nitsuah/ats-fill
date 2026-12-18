/**
 * lib/form-filler/values.js - Value handling logic
 */

import { isNonAnswer, parseYesNoAnswer, getYesNoGroupLabel, isChoiceButton, getYesNoButtonOption } from './helpers.js';
import { resolveAnswerKeyFromCandidates } from './resolve.js';
import { normalizeLookupText } from './resolve.js';

const YES_NO_GROUP_SELECTOR = '.ashby-application-form-input-yesno';

/**
 * Fill Yes/No button groups (Ashby).
 *
 * @param {object} answers
 * @param {object} fieldMap
 * @returns {{ filled: number, preserved: number, unresolved: object[] }}
 */
export function fillYesNoButtonGroups(answers = {}, fieldMap = {}) {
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
    filled++;
  }

  return { filled, preserved, unresolved };
}

/**
 * Check if a form field already has a meaningful value.
 *
 * @param {HTMLElement} el
 * @returns {boolean}
 */
export function hasMeaningfulValue(el) {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();

  if (type === 'radio' && el.name) {
    return Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`))
      .some((radio) => radio.checked);
  }

  if (type === 'checkbox') {
    const group = el.name
      ? Array.from(document.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`))
      : [el];
    return group.some((checkbox) => checkbox.checked);
  }

  if (tag === 'select') return !!String(el.value || '').trim();
  return !!String(el.value || '').trim();
}

/**
 * Set the value of a form field and trigger the appropriate events.
 *
 * @param {HTMLElement} el
 * @param {string} value
 * @returns {boolean} true if the value was set
 */
export function setFieldValue(el, value) {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();

  if (tag === 'select') {
    return setSelectValue(el, value);
  }

  if (type === 'checkbox') {
    const checked = /true|yes|1|agree|understand/i.test(value);
    if (el.checked !== checked) {
      el.checked = checked;
      dispatchEvents(el, ['input', 'change', 'click']);
    }
    return true;
  }

  if (type === 'radio') {
    if (!el.name) return false;
    const radios = Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`));
    const match = findBestSelectOptionValue(radios.map((radio) => ({
      value: radio.value,
      text: `${radio.value} ${getRadioOptionText(radio)}`,
      option: radio,
    })), value);

    if (match?.option) {
      match.option.checked = true;
      dispatchEvents(match.option, ['input', 'change', 'click']);
      return true;
    }

    return false;
  }

  // text / textarea / number / email / tel / url
  dispatchEvents(el, ['focus', 'focusin']);
  setNativeInputValue(el, value);
  dispatchEvents(el, ['input', 'change', 'blur', 'focusout']);
  return true;
}

/**
 * Use React/Vue-compatible native input value setter.
 */
function setNativeInputValue(el, value) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
    'value'
  )?.set;

  if (nativeInputValueSetter) {
    nativeInputValueSetter.call(el, value);
  } else {
    el.value = value;
  }
}

function setSelectValue(el, value) {
  const match = findBestSelectOptionValue(Array.from(el.options).map((opt) => ({
    value: opt.value,
    text: opt.text,
    option: opt,
  })), value);

  if (!match?.option) return false;

  el.value = match.option.value;
  dispatchEvents(el, ['focus', 'focusin', 'change', 'blur', 'focusout']);
  return true;
}

function getRadioOptionText(radio) {
  if (radio.id) {
    const label = document.querySelector(`label[for="${CSS.escape(radio.id)}"]`);
    if (label) return label.textContent || '';
  }
  return radio.closest('label')?.textContent || radio.parentElement?.textContent || '';
}

const FOCUS_EVENT_TYPES = new Set(['focus', 'blur', 'focusin', 'focusout']);

function dispatchEvents(el, events) {
  for (const type of events) {
    const bubbles = type !== 'focus' && type !== 'blur';
    const { FocusEvent } = globalThis;
    const EventType = FOCUS_EVENT_TYPES.has(type) && typeof FocusEvent === 'function' ? FocusEvent : Event;
    el.dispatchEvent(new EventType(type, { bubbles }));
  }
}

/**
 * Find the best matching select option for a value.
 */
export function findBestSelectOptionValue(options = [], value = '') {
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

function matchesPositiveChoice(text) {
  return /(yes|true|authorized|eligible|immediate|immediately|available now|open to relocate|remote|hybrid|agree|understand|will require|need sponsorship)/.test(text);
}

function matchesNegativeChoice(text) {
  return /(no|false|not now|do not|don't|without|none|prefer not|on site|onsite|will not require|do not require)/.test(text);
}
