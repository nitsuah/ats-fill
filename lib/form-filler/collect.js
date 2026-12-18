/**
 * lib/form-filler/collect.js - Field collection logic
 */

const YES_NO_GROUP_SELECTOR = '.ashby-application-form-input-yesno';

/**
 * Collect all fillable form fields on the page.
 *
 * @returns {HTMLElement[]}
 */
export function collectFormFields() {
  return Array.from(
    document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="file"]), textarea, select'
    )
  ).filter((el) => {
    // Skip disabled / readonly
    if (el.disabled || el.readOnly) return false;
    // Skip invisible
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    // Helper inputs widgets hide from users (react-select's "required" stand-in).
    if (el.getAttribute('aria-hidden') === 'true' && el.tabIndex < 0) return false;
    // Yes/No button groups keep a hidden checkbox in sync; answer them by
    // clicking the button instead (see fillYesNoButtonGroups).
    if (el.closest(YES_NO_GROUP_SELECTOR)) return false;
    return true;
  });
}
