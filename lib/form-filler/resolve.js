/**
 * lib/form-filler/resolve.js - Field key resolution logic
 */

import { isNonAnswer } from './helpers.js';

const STANDARD_FIELD_PATTERNS = [
  'first name', 'last name', 'full name', 'name', 'email', 'phone', 'mobile', 'address',
  'city', 'state', 'zip', 'postal', 'linkedin', 'github', 'portfolio', 'website',
  'twitter', 'x formerly twitter', 'url', 'resume', 'cv', 'cover letter',
  'salary', 'compensation', 'notice period', 'start date', 'availability',
  'sponsorship', 'visa', 'work authorization', 'clearance', 'citizenship',
  'relocate', 'relocation', 'remote', 'hybrid', 'onsite', 'on site',
  'referral', 'how did you hear', 'hear about', 'source'
];

// Match original freeform patterns exactly
const FREEFORM_PATTERNS = [
  'briefly', 'describe', 'outline', 'tell us', 'share', 'what experience',
  'why do you', 'why are you', 'additional information', 'details'
];

const LEGAL_PATTERNS = [
  'certify', 'certification', 'affirm', 'agree', 'consent', 'authorize',
  'signature', 'signed', 'electronic signature', 'acknowledge', 'confirm',
  'truthful', 'accurate', 'complete', 'perjury', 'penalty'
];

// Ambiguous single-word labels should only match when the label is short
// (≤ 8 words) to avoid "address recurring challenges" matching "address".
const AMBIGUOUS_LABEL_WORDS = new Set(['address', 'state', 'name', 'available']);
const MAX_WORDS_FOR_AMBIGUOUS_LABEL = 8;

/**
 * Normalize text for comparison (lowercase, strip non-alphanumeric).
 *
 * @param {string} value
 * @returns {string}
 */
export function normalizeLookupText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Check if a label contains a pattern, with special handling for ambiguous words.
 * Ambiguous single-word labels only match when the label is short.
 *
 * @param {string} text - The label text (already normalized)
 * @param {string} pattern - The pattern to match (already normalized)
 * @returns {boolean}
 */
export function labelContainsPattern(text, pattern) {
  if (!text || !pattern) return false;
  if (!AMBIGUOUS_LABEL_WORDS.has(pattern)) return text.includes(pattern);
  return text.split(' ').length <= MAX_WORDS_FOR_AMBIGUOUS_LABEL
    && ` ${text} `.includes(` ${pattern} `);
}

/**
 * Get the associated label text for a form field.
 *
 * @param {HTMLElement} el
 * @returns {string}
 */
export function getAssociatedLabelText(el) {
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (label) return label.textContent || '';
  }
  const parent = el.closest('label');
  if (parent) return parent.textContent || '';
  return '';
}

/**
 * Get contextual text around a form field (fieldset legend, section text, etc.).
 *
 * @param {HTMLElement} el
 * @returns {string|null}
 */
export function getFieldContextText(el) {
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
      // Only return legend if the element is a radio/checkbox in a fieldset
      // that only contains one choice group.
      const legend = getOwnGroupLegend(el, container);
      if (legend) return legend;
      continue;
    }

    const text = container.innerText?.trim();
    if (text && text.length <= 300) return text;
  }

  return null;
}

/**
 * Find the legend text for a fieldset/group.
 * Only returns legend if the element is a radio/checkbox in a fieldset
 * that only contains one choice group (matches original logic).
 *
 * @param {HTMLElement} el
 * @param {HTMLElement} container
 * @returns {string|null}
 */
export function getOwnGroupLegend(el, container) {
  const isChoice = (node) => /^(radio|checkbox)$/i.test(node.getAttribute('type') || '');
  if (!isChoice(el) || !el.name || container.tagName !== 'FIELDSET') return null;
  const sharesFieldset = Array.from(container.querySelectorAll('input'))
    .some((other) => isChoice(other) && other.name !== el.name);
  if (sharesFieldset) return null;
  const legend = container.querySelector(':scope > legend')?.textContent?.trim();
  return legend && legend.length <= 300 ? legend : null;
}

/**
 * Check if a label is a standard field (common personal info).
 *
 * @param {string} label
 * @returns {boolean}
 */
export function isStandardField(label) {
  const text = normalizeLookupText(label);
  return STANDARD_FIELD_PATTERNS.some((pattern) => labelContainsPattern(text, pattern));
}

/**
 * Check if text looks like a question.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isQuestionLike(text) {
  const questionStarters = ['why', 'what', 'how', 'describe', 'tell us', 'explain', 'share', 'please provide'];
  const lower = text.toLowerCase();
  return questionStarters.some((s) => lower.startsWith(s));
}

/**
 * Check if a label is a self-identification (EEO) question (matches original regex).
 *
 * @param {string} label
 * @returns {boolean}
 */
export function isSelfIdentificationLabel(label) {
  const text = normalizeLookupText(label);
  return /(?:^|\s)(?:gender|sex|pronouns?|race|racial|ethnic\w*|hispanic|latino|veteran|military spouse|served in the military|military status|disabilit\w*|disabled|sexual orientation|transgender|lgbtq\w*|eeo|self identif\w*)(?=\s|$)/.test(text);
}

/**
 * Check if a learned value should be persisted (matches original logic).
 *
 * @param {string} label
 * @param {string} value
 * @returns {boolean}
 */
export function shouldPersistLearnedValue(label, value) {
  const normalizedLabel = normalizeLookupText(label);
  const safeValue = String(value || '').trim();
  const normalizedValue = normalizeLookupText(safeValue);
  const legalPattern = /agreement|arbitration|terms|conditions|policy|privacy notice|privacy policy|consent|acknowledge|acknowledgement|waiver|release|certify|attest|i confirm|i acknowledge|i understand|have read|read the above|legal/i;
  const genericPromptPattern = /^(start typing|not listed|prefer not to say|select one|choose one|other|n a)$/i;
  const freeformPattern = /briefly|describe|outline|tell us|share|what experience|why do you|why are you|additional information|details/i;

  if (!normalizedLabel || normalizedLabel.length < 2) return false;
  if (!safeValue || safeValue.length > 500) return false;
  if (isNonAnswer(safeValue)) {
    return false;
  }
  if (/ssn|social security|date of birth|dob|birthday|age/.test(normalizedLabel)) {
    return false;
  }
  if (isSelfIdentificationLabel(label)) return false;
  if (genericPromptPattern.test(normalizedLabel)) return false;
  if (/password|resume|cover letter|upload|attach/.test(normalizedLabel)) return false;
  if (/first name|last name|full name|email|phone|mobile|address|city|state|zip|postal|linkedin|github|portfolio|website|twitter|x formerly twitter|\burl\b/.test(normalizedLabel)) {
    return false;
  }
  if (/^\d{7,}$/.test(safeValue)) return false;
  if (freeformPattern.test(normalizedLabel) && normalizedValue.length < 8) {
    return false;
  }
  if (legalPattern.test(normalizedLabel) || legalPattern.test(normalizeLookupText(safeValue))) {
    return false;
  }

  return true;
}

/**
 * Get the memory key for a learned answer.
 *
 * @param {string} label
 * @returns {string}
 */
export function getLearnedMemoryKey(label) {
  return normalizeLookupText(label).slice(0, 180);
}

/**
 * Check if a learned prompt is ignored.
 *
 * @param {string} label
 * @param {object|array} ignoredEntries
 * @returns {boolean}
 */
export function isIgnoredLearnedPrompt(label, ignoredEntries = {}) {
  const key = getLearnedMemoryKey(label);
  if (!key) return false;

  if (Array.isArray(ignoredEntries)) {
    return ignoredEntries.some((entry) => getLearnedMemoryKey(entry?.question || entry) === key);
  }

  if (ignoredEntries && typeof ignoredEntries === 'object') {
    if (key in ignoredEntries) return true;
    return Object.values(ignoredEntries).some((entry) => getLearnedMemoryKey(entry?.question || entry) === key);
  }

  return false;
}

/**
 * Score candidate similarity for answer matching.
 *
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
export function scoreCandidateSimilarity(left, right) {
  const leftTokens = new Set(normalizeLookupText(left).split(' ').filter((token) => token.length > 2));
  const rightTokens = new Set(normalizeLookupText(right).split(' ').filter((token) => token.length > 2));

  if (!leftTokens.size || !rightTokens.size) return 0;

  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) overlap++;
  }

  const jaccard = overlap / Math.max(leftTokens.size, rightTokens.size);
  const containsBoost = left.includes(right) || right.includes(left) ? 0.25 : 0;
  const overlapBoost = overlap >= 2 ? 0.2 : 0;
  const keyBoost = /(clearance|sponsorship|authorization|timezone|salary|relocate|notice|start date|availability)/.test(`${left} ${right}`) && overlap >= 1 ? 0.15 : 0;

  return Math.min(1, jaccard + containsBoost + overlapBoost + keyBoost);
}

/**
 * Find a learned answer for a question.
 *
 * @param {string} question
 * @param {object} learnedAnswers
 * @returns {string}
 */
export function findLearnedAnswer(question, learnedAnswers = {}) {
  const target = normalizeLookupText(question);
  if (!target) return '';

  let bestMatch = { score: 0, value: '' };

  for (const [label, value] of Object.entries(learnedAnswers || {})) {
    const safeValue = String(value || '').trim();
    if (!shouldPersistLearnedValue(label, safeValue)) continue;

    const normalizedLabel = normalizeLookupText(label);
    if (!normalizedLabel) continue;

    if (normalizedLabel === target) return safeValue;

    const score = scoreCandidateSimilarity(target, normalizedLabel);
    if (score > bestMatch.score) {
      bestMatch = { score, value: safeValue };
    }
  }

  return bestMatch.score >= 0.55 ? bestMatch.value : '';
}

/**
 * Check if text contains whole words from another string (matches original logic).
 * Both arguments are already normalized with normalizeLookupText.
 *
 * @param {string} text
 * @param {string} phrase
 * @returns {boolean}
 */
export function containsWholeWords(text, phrase) {
  if (!text || !phrase || !` ${text} `.includes(` ${phrase} `)) return false;
  return phrase.includes(' ') || text.split(' ').length <= MAX_WORDS_FOR_AMBIGUOUS_LABEL;
}

/**
 * Resolve answer key from candidate labels (matches original logic).
 *
 * @param {string[]} candidates
 * @param {object} fieldMap
 * @param {object} answers
 * @returns {string|null}
 */
export function resolveAnswerKeyFromCandidates(candidates, fieldMap = {}, answers = {}) {
  const normalizedCandidates = candidates
    .map((value) => normalizeLookupText(value))
    .filter(Boolean);

  // First: exact match against answer keys
  for (const candidate of normalizedCandidates) {
    for (const key of Object.keys(answers || {})) {
      const normalizedKey = normalizeLookupText(key);
      if (!normalizedKey || normalizedKey.length < 4) continue;
      if (candidate === normalizedKey) {
        return key;
      }
    }
  }

  // Second: fieldMap patterns (sorted by length, longest first)
  const sortedEntries = Object.entries(fieldMap).sort((a, b) => b[0].length - a[0].length);

  for (const candidate of normalizedCandidates) {
    for (const [pattern, key] of sortedEntries) {
      if (pattern.startsWith('//')) continue;
      if (labelContainsPattern(candidate, normalizeLookupText(pattern))) return key;
    }
  }

  // Third: whole-word fallback matching against answer keys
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

/**
 * Resolve the semantic key for a form field by inspecting attributes and labels.
 *
 * @param {HTMLElement} el
 * @param {object} fieldMap - field-map.json contents.
 * @param {object} answers - optional answers for label matching
 * @returns {string|null}
 */
export function resolveFieldKey(el, fieldMap, answers = {}) {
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
