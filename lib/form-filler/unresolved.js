/**
 * lib/form-filler/unresolved.js - Unresolved field handling
 */

/**
 * Describe an unresolved field.
 *
 * @param {HTMLElement} el
 * @param {string} reason
 * @returns {object}
 */
export function describeUnresolvedField(el, reason) {
  const label = getAssociatedLabelText(el);
  const placeholder = el.getAttribute('placeholder') || '';
  const name = el.name || el.id || '';

  return {
    label: label || placeholder || name || 'Unlabeled field',
    reason,
    type: el.tagName.toLowerCase() === 'select' ? 'select' :
          (el.getAttribute('type') || '').toLowerCase() === 'checkbox' ? 'checkbox' :
          (el.getAttribute('type') || '').toLowerCase() === 'radio' ? 'radio' : 'input',
  };
}

/**
 * Deduplicate unresolved fields by label+reason.
 *
 * @param {object[]} unresolved
 * @returns {object[]}
 */
export function dedupeUnresolvedFields(unresolved = []) {
  const seen = new Set();
  return unresolved.filter((entry) => {
    const key = `${entry.label}|${entry.reason}|${entry.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Get the associated label text for a form field.
 *
 * @param {HTMLElement} el
 * @returns {string}
 */
function getAssociatedLabelText(el) {
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (label) return label.textContent || '';
  }
  const parent = el.closest('label');
  if (parent) return parent.textContent || '';
  return '';
}
