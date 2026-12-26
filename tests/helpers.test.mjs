import test from 'node:test';
import { strict as assert } from 'node:assert/strict';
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

test('isOtherSpecifyField returns true for input with aria-label "Other"', () => {
  const dom = setupDom('<body><input id="i" type="text" aria-label="Other"></body>');
  const input = dom.window.document.getElementById('i');
  assert.isTrue(isOtherSpecifyField(input));
  dom.window.close();
});

test('isOtherSpecifyField returns false for radio input', () => {
  const dom = setupDom('<body><input id="r" type="radio" aria-label="Other"></body>');
  const input = dom.window.document.getElementById('r');
  assert.isFalse(isOtherSpecifyField(input));
  dom.window.close();
});

test('isNonAnswer returns true for "Not specified"', () => {
  assert.isTrue(isNonAnswer('Not specified'));
});

test('isNonAnswer returns false for "maybe"', () => {
  assert.isFalse(isNonAnswer('maybe'));
});

test('parseYesNoAnswer returns "yes" for "yes"', () => {
  assert.equal(parseYesNoAnswer('yes'), 'yes');
});

test('parseYesNoAnswer returns null for "No answer"', () => {
  assert.isNull(parseYesNoAnswer('No answer'));
});

test('parseYesNoAnswer returns "yes" for "y"', () => {
  assert.equal(parseYesNoAnswer('y'), 'yes');
});

test('parseYesNoAnswer returns null for empty string', () => {
  assert.isNull(parseYesNoAnswer(''));
});