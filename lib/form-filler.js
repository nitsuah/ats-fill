/**
 * apply-bot — form-filler.js
 * Injects generated answers into form fields on the current page.
 * NOTE: This module is used by the background service worker for reference.
 * The content script (content/field-fill.js) has its own inlined version
 * to avoid ES module import constraints in classic content scripts.
 */

// Re-export all form-filler modules
export * from './form-filler/index.js';
