import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { isOtherSpecifyField, isNonAnswer, parseYesNoAnswer } from '../lib/form-filler/helpers.js';

function setupDom(html) {
  const dom = new JSDOM(html, { url: 'https://example.com/job' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  global.Event = dom.window.Event;
  // Minimal CSS.escape fallback for the controlled JSDOM test fixtures.
  global.CSS = dom.window.CSS || {
    escape: (value) => String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"'),
  };
  return dom;
}

describe('isOtherSpecifyField', () => {
  test('returns true for input with aria-label "Other"', () => {
    const dom = setupDom('<body><input id="i" type="text" aria-label="Other"></body>');
    const element = dom.window.document.getElementById('i');
    assert.equal(isOtherSpecifyField(element), true);
  });

  test('returns false for input with aria-label "Other" (radio)', () => {
    const dom = setupDom('<body><input id="r" type="radio" aria-label="Other"></body>');
    const element = dom.window.document.getElementById('r');
    assert.equal(isOtherSpecifyField(element), false);
  });
});

describe('isNonAnswer', () => {
  test('returns true for "Not specified"', () => {
    assert.equal(isNonAnswer('Not specified'), true);
  });

  test('returns false for "maybe"', () => {
    assert.equal(isNonAnswer('maybe'), false);
  });
});

describe('parseYesNoAnswer', () => {
  test('returns "yes" for "yes"', () => {
    assert.equal(parseYesNoAnswer('yes'), 'yes');
  });

  test('returns null for "No answer"', () => {
    assert.equal(parseYesNoAnswer('No answer'), null);
  });

  test('returns "yes" for "y"', () => {
    assert.equal(parseYesNoAnswer('y'), 'yes');
  });

  test('returns null for empty string', () => {
    assert.equal(parseYesNoAnswer(''), null);
  });
});