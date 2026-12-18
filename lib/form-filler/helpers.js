/**
 * lib/form-filler/helpers.js - Helper functions
 */

import { normalizeLookupText, getAssociatedLabelText as getLabelText } from './resolve.js';

/**
 * Check if a field is an "Other: please specify" box.
 * These belong to an Other choice; the choice itself carries the answer.
 *
 * @param {HTMLElement} el
 * @returns {boolean}
 */
export function isOtherSpecifyField(el) {
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type === 'radio' || type === 'checkbox' || el.tagName.toLowerCase() === 'select') return false;

  // Only match exact "Other" or "Specify" labels, not "Other race, please specify"
  const ownLabel = normalizeLookupText(getLabelText(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '');
  return /^(other|other please specify|please specify|if other please specify|specify)$/.test(ownLabel);
}

/**
 * Check if a value is a "non-answer" placeholder that the AI writes
 * when it has no answer (e.g., "Not specified in provided information.").
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isNonAnswer(value) {
  const text = normalizeLookupText(value);
  return /^(not specified|not provided|not mentioned|not available|not applicable|no answer|unknown|tbd|to be determined)\b/.test(text)
    || /^(n a|na|none)$/.test(text);
}

/**
 * Highlight a filled field temporarily.
 *
 * @param {HTMLElement} el
 */
export function highlightField(el) {
  const original = el.style.outline;
  el.style.outline = '2px solid #4ade80';
  el.style.outlineOffset = '2px';
  setTimeout(() => {
    el.style.outline = original;
    el.style.outlineOffset = '';
  }, 3000);
}

/**
 * Get the associated label text for a form field.
 *
 * @param {HTMLElement} el
 * @returns {string}
 */
export function getAssociatedLabelText(el) {
  return getLabelText(el);
}

/**
 * Find the legend text for a fieldset/group.
 *
 * @param {HTMLElement} el
 * @param {HTMLElement} container
 * @returns {string|null}
 */
export function getOwnGroupLegend(el, container) {
  const legend = container?.querySelector('legend');
  if (legend) return legend.textContent?.trim() || null;
  return null;
}

/**
 * Map an answer to 'yes' / 'no' only when it starts with explicit yes or no.
 * Anything else ("Not specified.", "It depends", "No answer") returns null so the question
 * is left for the user instead of guessing.
 *
 * @param {string} value
 * @returns {'yes'|'no'|null}
 */
export function parseYesNoAnswer(value) {
  if (isNonAnswer(value)) return null; // "No answer" is not a "no"

  const text = String(value || '').trim().toLowerCase();
  if (/^(yes|y|true)\b/.test(text)) return 'yes';
  if (/^(no|n|false)\b/.test(text)) return 'no';
  return null;
}

/**
 * Check if a button is a plain choice button (not submit/reset).
 *
 * @param {HTMLButtonElement} button
 * @returns {boolean}
 */
export function isChoiceButton(button) {
  return button.type === 'button' && !button.disabled;
}

/**
 * Get the label text for a Yes/No group.
 *
 * @param {HTMLElement} group
 * @returns {string}
 */
export function getYesNoGroupLabel(group) {
  const entry = group.closest('.ashby-application-form-field-entry') || group.parentElement;
  return (entry?.querySelector('label, legend')?.textContent || '').trim();
}

/**
 * Get the option value from a Yes/No button.
 *
 * @param {HTMLButtonElement} button
 * @returns {string}
 */
export function getYesNoButtonOption(button) {
  return String(button.dataset?.option || button.textContent || '').trim().toLowerCase();
}
