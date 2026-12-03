import { readFileSync } from 'node:fs';

// The content script's files in load order. Tests evaluate them as one script, the way they share one global scope in a page.
export const CONTENT_FILES = [
  'content/combobox-pick.js',
  'content/frame-guard.js',
  'content/job-extract.js',
  'content/field-fill.js',
  'content/field-widgets.js',
  'content/auto-submit.js',
  'content/draft-persistence.js',
  'content/content.js',
];
export const CONTENT_SOURCE = CONTENT_FILES
  .map((file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'))
  .join('\n');
