/**
 * lib/form-filler/api.js - Public API for form filling
 */

import { collectFormFields } from './collect.js';
import { resolveFieldKey, isStandardField, isQuestionLike } from './resolve.js';
import { hasMeaningfulValue, setFieldValue, fillYesNoButtonGroups } from './values.js';
import { describeUnresolvedField, dedupeUnresolvedFields } from './unresolved.js';
import { isOtherSpecifyField, isNonAnswer, highlightField } from './helpers.js';

/**
 * Fill form fields with the provided answers.
 *
 * @param {object} answers   Map of semantic key → answer string (from Gemini).
 * @param {object} fieldMap  The field-map.json contents (pattern → key).
 * @param {object} [opts]
 * @param {boolean} [opts.highlight] Visually highlight filled fields.
 * @returns {{ filled: number, preserved: number, skipped: number, unresolved: object[] }}
 */
export function fillForm(answers, fieldMap = {}, opts = {}) {
  const inputs = collectFormFields();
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
      if (opts.highlight !== false) highlightField(input);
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
  return { filled, preserved, skipped, unresolved: uniqueUnresolved };
}

/**
 * Collect custom (open-ended text) questions from the page.
 * Returns an array of question strings so we can send them to Gemini.
 *
 * @returns {string[]}
 */
export function collectCustomQuestions() {
  const questions = [];
  const labels = document.querySelectorAll('label, legend, [data-label]');
  const sensitivePatterns = ['gender', 'race', 'ethnic', 'disability', 'veteran', 'military', 'lgbt', 'transgender', 'demographic'];

  for (const label of labels) {
    // Required labels end in a marker ("…United States?*"); judge the question without it.
    const text = label.textContent?.trim().replace(/\s*\*+$/, '');
    if (!text) continue;
    if (text.length < 10 || text.length > 500) continue;
    if (isStandardField(text)) continue;
    if (sensitivePatterns.some((p) => text.toLowerCase().includes(p))) continue;
    if (text.endsWith('?') || isQuestionLike(text)) {
      questions.push(text);
    }
  }

  return [...new Set(questions)]; // deduplicate
}
