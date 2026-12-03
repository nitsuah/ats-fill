// Custom questions, answer-to-field matching, filling and autofill provenance.
// A classic script: it shares the content-script global scope with the other content/ files and must be
// loaded before content.js (manifest.json and both injection lists in lib/utils.js).

// ── Custom question collector (inlined from lib/form-filler.js) ───────────────

function collectCustomQuestions() {
  const STANDARD = [
    'first name', 'last name', 'full name', 'name', 'email', 'phone', 'mobile',
    'address', 'city', 'state', 'zip', 'postal', 'linkedin', 'github', 'portfolio',
    'website', 'resume', 'cv', 'cover letter', 'salary', 'compensation', 'start date',
    'available', 'work authorization', 'visa', 'sponsorship', 'years of experience',
  ];
  const SENSITIVE = ['gender', 'race', 'ethnic', 'disability', 'veteran', 'military', 'lgbt', 'transgender', 'demographic'];
  const QUESTION_STARTERS = ['why', 'what', 'how', 'describe', 'tell us', 'explain', 'share', 'please provide'];
  const questions = [];

  for (const label of document.querySelectorAll('label, legend, [data-label]')) {
    // Required labels end in a marker ("…United States?*"); judge the question without it.
    const text = label.textContent?.trim().replace(/\s*\*+$/, '');
    if (!text || text.length < 10 || text.length > 500) continue;
    const lower = text.toLowerCase();
    const normalized = normalizeLookupText(text);
    if (STANDARD.some((s) => labelContainsPattern(normalized, normalizeLookupText(s)))) continue;
    if (SENSITIVE.some((s) => lower.includes(s))) continue;
    if (text.endsWith('?') || QUESTION_STARTERS.some((s) => lower.startsWith(s))) {
      questions.push(text);
    }
  }
  return [...new Set(questions)];
}

// ── Form filler (inlined from lib/form-filler.js) ────────────────────────────

function getFillableInputs() {
  return Array.from(document.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="file"]), textarea, select'
  )).filter((el) => {
    if (el.disabled || el.readOnly) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    // Helper inputs widgets hide from users (react-select's "required" stand-in).
    if (el.getAttribute('aria-hidden') === 'true' && el.tabIndex < 0) return false;
    // Yes/No button groups keep a hidden checkbox in sync; answer them by
    // clicking the button instead (see fillYesNoButtonGroups). Type-ahead
    // comboboxes need an option picked (see fillComboboxes).
    return !el.closest(YES_NO_GROUP_SELECTOR) && !el.matches(COMBOBOX_SELECTOR);
  });
}

function fillForm(answers, fieldMap) {
  const inputs = getFillableInputs();

  let filled = 0;
  let preserved = 0;
  const unresolved = [];

  for (const input of inputs) {
    // "Other: please specify" boxes belong to an Other choice; the choice
    // itself carries the answer, so never pour that answer into the box too.
    if (isOtherSpecifyField(input)) continue;

    const key = resolveFieldKey(input, fieldMap, answers);
    if (!key) {
      unresolved.push(describeUnresolvedField(input, 'No matching saved answer yet'));
      continue;
    }

    const value = answers[key];
    if (value === undefined || value === null || value === '' || (typeof value === 'string' && !value.trim()) || isNonAnswer(value)) {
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
      rememberAutofill(input);
      highlightField(input);
    } else {
      unresolved.push(describeUnresolvedField(input, 'Review the available choices manually'));
    }
  }

  const yesNo = fillYesNoButtonGroups(answers, fieldMap);
  filled += yesNo.filled;
  preserved += yesNo.preserved;
  unresolved.push(...yesNo.unresolved);

  const uniqueUnresolved = dedupeUnresolvedFields(unresolved);
  const skipped = preserved + uniqueUnresolved.length;
  console.info(`[apply-bot] Filled ${filled} field(s), preserved ${preserved}, unresolved ${uniqueUnresolved.length}.`);
  queueDraftSave();
  return { filled, preserved, skipped, unresolved: uniqueUnresolved };
}

function resolveFieldKey(el, fieldMap, answers = {}, { includeContext = true } = {}) {
  const candidates = [
    el.name,
    el.id,
    el.getAttribute('placeholder'),
    el.getAttribute('aria-label'),
    el.getAttribute('data-label'),
    getAssociatedLabelText(el),
    // Section text can name a different field ("Location" a few rows up), so
    // callers that act on a single widget use only the label it owns.
    includeContext ? getFieldContextText(el) : getOwnFieldLabel(el),
  ].filter(Boolean);

  return resolveAnswerKeyFromCandidates(candidates, fieldMap, answers);
}

/** The label a widget owns: aria-labelledby, or the label heading its own field entry. */
function getOwnFieldLabel(el) {
  const labelledBy = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim())
    .filter(Boolean)
    .join(' ');
  if (labelledBy) return labelledBy;
  const entry = el.closest('.ashby-application-form-field-entry, .field, .application-question');
  return entry?.querySelector('label, legend')?.textContent?.trim() || '';
}

function resolveAnswerKeyFromCandidates(candidates, fieldMap = {}, answers = {}) {
  const normalizedCandidates = candidates
    .map((value) => normalizeLookupText(value))
    .filter(Boolean);

  for (const candidate of normalizedCandidates) {
    for (const key of Object.keys(answers || {})) {
      const normalizedKey = normalizeLookupText(key);
      if (!normalizedKey || normalizedKey.length < 4) continue;
      if (candidate === normalizedKey) {
        return key;
      }
    }
  }

  const sortedEntries = Object.entries(fieldMap).sort((a, b) => b[0].length - a[0].length);

  for (const candidate of normalizedCandidates) {
    for (const [pattern, key] of sortedEntries) {
      if (pattern.startsWith('//')) continue;
      if (labelContainsPattern(candidate, normalizeLookupText(pattern))) return key;
    }
  }

  for (const candidate of normalizedCandidates) {
    for (const key of Object.keys(answers || {})) {
      const normalizedKey = normalizeLookupText(key);
      if (!normalizedKey || normalizedKey.length < 4) continue;
      // Last resort: a saved answer whose question sits inside this label, or
      // a label that is part of a saved question. Whole words only, and a
      // one-word key only in label-sized text, so "share their name" doesn't
      // take the "name" answer and "the United States" doesn't take "state".
      if (containsWholeWords(candidate, normalizedKey)
        || (candidate.split(' ').length >= 3 && containsWholeWords(normalizedKey, candidate))) {
        return key;
      }
    }
  }

  return null;
}

function normalizeLookupText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAssociatedLabelText(el) {
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (label) return label.textContent;
  }
  return el.closest('label')?.textContent || null;
}

/** The legend of a fieldset whose only choice group is el's, or null. */
function getOwnGroupLegend(el, container) {
  const isChoice = (node) => /^(radio|checkbox)$/i.test(node.getAttribute('type') || '');
  if (!isChoice(el) || !el.name || container.tagName !== 'FIELDSET') return null;
  const sharesFieldset = Array.from(container.querySelectorAll('input'))
    .some((other) => isChoice(other) && other.name !== el.name);
  if (sharesFieldset) return null;
  const legend = container.querySelector(':scope > legend')?.textContent?.trim();
  return legend && legend.length <= 300 ? legend : null;
}

function getFieldContextText(el) {
  const containers = [
    el.closest('fieldset'),
    el.closest('[role="radiogroup"]'),
    el.closest('[role="group"]'),
    el.closest('section'),
    el.parentElement,
  ].filter(Boolean);

  for (const container of containers) {
    // Skip container if it holds another form control that is not part of el
    const hasOtherControl = Array.from(container.querySelectorAll('input, select, textarea')).some((other) => {
      if (other === el) return false;
      const type = (other.getAttribute('type') || '').toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset' || type === 'file') return false;
      if ((type === 'radio' || type === 'checkbox') && other.name && other.name === el.name && other.name !== '') return false;
      return true;
    });
    if (hasOtherControl) {
      // A radio/checkbox group with a follow-up input still owns its legend.
      const legend = getOwnGroupLegend(el, container);
      if (legend) return legend;
      continue;
    }

    const text = container.innerText?.trim();
    if (text && text.length <= 300) return text;
  }

  return null;
}

/** Draft keys use the unscoped context text, so already-saved drafts keep restoring. */
function getDraftFieldContextText(el) {
  const containers = [
    el.closest('fieldset'),
    el.closest('[role="radiogroup"]'),
    el.closest('[role="group"]'),
    el.closest('section'),
    el.parentElement,
  ].filter(Boolean);

  for (const container of containers) {
    const text = container.innerText?.trim();
    if (text && text.length <= 300) return text;
  }

  return null;
}

function setFieldValue(el, value) {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();

  if (tag === 'select') return setSelectValue(el, value);

  if (type === 'checkbox') {
    const checked = /true|yes|1|agree|understand/i.test(value);
    if (el.checked !== checked) { el.checked = checked; fireEvents(el, ['input', 'change', 'click']); }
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
      fireEvents(match.option, ['input', 'change', 'click']);
      return true;
    }

    return false;
  }

  // text / textarea / number / email / tel / url
  const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  // Bracket the change with focus events like a real click-in / tab-out: React
  // runs onBlur on focusout (not blur), and some ATS forms (Ashby) only commit
  // a typed value to their form model in onBlur, so without it a visibly
  // filled field still fails "Missing entry for required field" on submit.
  fireEvents(el, ['focus', 'focusin']);
  if (setter) setter.call(el, value); else el.value = value;
  fireEvents(el, ['input', 'change', 'blur', 'focusout']);
  return true;
}

function getRadioOptionText(radio) {
  if (radio.id) {
    const label = document.querySelector(`label[for="${CSS.escape(radio.id)}"]`);
    if (label) return label.textContent || '';
  }
  return radio.closest('label')?.textContent || radio.parentElement?.textContent || '';
}

function hasMeaningfulValue(el) {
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

function describeField(el) {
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
  // A radio/checkbox group is one question to review, not one item per option.
  const type = (el.getAttribute('type') || '').toLowerCase();
  const members = type === 'radio'
    ? (el.name ? document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`) : [el])
    : type === 'checkbox' ? getCheckboxGroupMembers(el) : [el];
  const groupLabel = members.length > 1 ? getChoiceGroupLabel(el) : '';
  if (groupLabel) {
    return {
      label: groupLabel,
      draftKey: `group:${normalizeLookupText(groupLabel)}`,
      type,
      reason: String(reason || '').trim(),
    };
  }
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

function findFieldForReviewTarget(target = {}) {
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

function matchesPositiveChoice(text) {
  return /(yes|true|authorized|eligible|immediate|immediately|available now|open to relocate|remote|hybrid|agree|understand|will require|need sponsorship)/.test(text);
}

function matchesNegativeChoice(text) {
  return /(no|false|not now|do not|don't|without|none|prefer not|on site|onsite|will not require|do not require)/.test(text);
}

/** The question a radio/checkbox group answers, or '' when the page doesn't say. */
function getChoiceGroupLabel(el) {
  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend')?.textContent;
  if (legend?.trim()) return legend.trim();

  const group = el.closest('[role="radiogroup"], [role="group"]');
  const labelledBy = group?.getAttribute('aria-labelledby');
  const groupLabel = group?.getAttribute('aria-label')
    || (labelledBy && document.getElementById(labelledBy)?.textContent);
  if (groupLabel?.trim()) return groupLabel.trim();

  // Ashby/Greenhouse-style entries: a heading label above the options.
  const entry = el.closest('.ashby-application-form-field-entry, .field, .application-question');
  const heading = Array.from(entry?.querySelectorAll('label, legend') || [])
    .find((node) => !node.contains(el) && !node.querySelector('input'));
  return heading?.textContent?.trim() || '';
}

/**
 * Placeholders an AI writes when it has no answer ("Not specified in the
 * provided information.", "N/A"). They are not filled; the field is left for
 * the user.
 */
function isNonAnswer(value) {
  const text = normalizeLookupText(value);
  return /^(not specified|not provided|not mentioned|not available|not applicable|no answer|unknown|tbd|to be determined)\b/.test(text)
    || /^(n a|na|none)$/.test(text);
}

function isOtherSpecifyField(el) {
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type === 'radio' || type === 'checkbox' || el.tagName.toLowerCase() === 'select') return false;
  const ownLabel = normalizeLookupText(getAssociatedLabelText(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '');
  return /^(other|other please specify|please specify|if other please specify|specify)$/.test(ownLabel);
}

// ── Autofill provenance ───────────────────────────────────────────────────────
// Values ats-fill typed (and the user has not changed since) are not the
// user's answers: the next Fill regenerates them. Keeping them out of page
// drafts and learned memory stops one bad fill from coming back on every
// reload and from being "kept" or reused on other applications.

const autofilledSignatures = new WeakMap();

function rememberAutofill(el) {
  autofilledSignatures.set(el, getFieldSignature(el));
}

function isUntouchedAutofill(el) {
  return autofilledSignatures.has(el) && autofilledSignatures.get(el) === getFieldSignature(el);
}

function getFieldSignature(el) {
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type === 'radio') {
    const radios = el.name
      ? Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`))
      : [el];
    const checked = radios.find((radio) => radio.checked);
    return `radio:${checked ? getChoiceIdentity(checked) : ''}`;
  }
  if (type === 'checkbox') return `checkbox:${el.checked}`;
  return `value:${el.value}`;
}

function isUntouchedAutofillGroup(members) {
  return members.some((member) => isUntouchedAutofill(member));
}

// Single words that name a field in a short label ("Address", "State") but are
// ordinary words inside a long question ("solutions to address recurring
// challenges", "Are you located within the United States?"). Match them only
// as whole words, and only in label-sized text.
const AMBIGUOUS_LABEL_WORDS = new Set(['address', 'state', 'name', 'available']);
const MAX_WORDS_FOR_AMBIGUOUS_LABEL = 8;

/** Both arguments are already normalized with normalizeLookupText. */
function containsWholeWords(text, phrase) {
  if (!text || !phrase || !` ${text} `.includes(` ${phrase} `)) return false;
  return phrase.includes(' ') || text.split(' ').length <= MAX_WORDS_FOR_AMBIGUOUS_LABEL;
}

/** Both arguments are already normalized with normalizeLookupText. */
function labelContainsPattern(text, pattern) {
  if (!text || !pattern) return false;
  if (!AMBIGUOUS_LABEL_WORDS.has(pattern)) return text.includes(pattern);
  return text.split(' ').length <= MAX_WORDS_FOR_AMBIGUOUS_LABEL
    && ` ${text} `.includes(` ${pattern} `);
}
