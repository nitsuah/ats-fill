// tests/content-combobox-pick.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

// Helper to create option objects for pickComboboxOption and pickComboboxFallback
function mkOption(text) {
  return { textContent: text };
}

// Load content scripts (content/content.js and content/combobox-pick.js) into jsdom
function load(body) {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    url: 'https://example.com',
    runScripts: 'outside-only',
  });
  const { window } = dom;
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; },
    configurable: true,
  });
  window.chrome = {
    runtime: { onMessage: { addListener: () => {} }, sendMessage: () => Promise.resolve() },
  };
  // Load content script (defines helpers like normalizeLookupText, US_STATES, etc.)
  const contentScript = readFileSync(new URL('../content/content.js', import.meta.url), 'utf8');
  // Load combobox-pick script (defines the functions under test)
  const pickScript = readFileSync(new URL('../content/combobox-pick.js', import.meta.url), 'utf8');
  window.eval(contentScript);
  window.eval(pickScript);
  return window;
}

test('expandPlaceWords: us and usa become united states', () => {
  const window = load(``);
  assert.strictEqual(window.expandPlaceWords('us'), 'united states');
  assert.strictEqual(window.expandPlaceWords('usa'), 'united states');
});

test('expandPlaceWords: uk becomes united kingdom', () => {
  const window = load(``);
  assert.strictEqual(window.expandPlaceWords('uk'), 'united kingdom');
});

test('expandPlaceWords: ca expands to California', () => {
  const window = load(``);
  assert.strictEqual(window.expandPlaceWords('ca'), 'California');
});

test('expandPlaceWords: unknown words pass through', () => {
  const window = load(``);
  assert.strictEqual(window.expandPlaceWords('xyz'), 'xyz');
});

test('pickComboboxOption: fewest-extra-words wins', () => {
  const window = load(``);
  const options = [
    mkOption('United States'),
    mkOption('United States of America'),
    mkOption('State')
  ];
  const result = window.pickComboboxOption(options, 'united states');
  assert.strictEqual(result, options[0]); // first option has 0 extra words
});

test('pickComboboxOption: returns null when no option contains all words', () => {
  const window = load(``);
  const options = [
    mkOption('United'),
    mkOption('States')
  ];
  const result = window.pickComboboxOption(options, 'united states');
  assert.isNull(result);
});

test('pickComboboxOption: empty value returns null', () => {
  const window = load(``);
  const options = [mkOption('United States')];
  const result = window.pickComboboxOption(options, '');
  assert.isNull(result);
});

test('pickComboboxFallback: explicit yes/no answer', () => {
  const window = load(``);
  const options = [
    mkOption('Yes'),
    mkOption('No')
  ];
  const resultYes = window.pickComboboxFallback(options, 'yes', '');
  assert.strictEqual(resultYes, options[0]); // 'Yes' option
  const resultNo = window.pickComboboxFallback(options, 'no', '');
  assert.strictEqual(resultNo, options[1]); // 'No' option
});

test('pickComboboxFallback: work authorization label case', () => {
  const window = load(`
    <form>
      <label for="wa">Work Authorization</label>
      <input id="wa" />
    </form>
  `);
  const options = [
    mkOption('US Citizen'),
    mkOption('Permanent Resident')
  ];
  const result = window.pickComboboxFallback(options, 'us citizen', 'Work Authorization');
  assert.strictEqual(result, options[0]); // should pick US Citizen
});

test('pickComboboxFallback: sponsorship label case', () => {
  const window = load(``);
  const options = [
    mkOption('Needs Visa'),
    mkOption('No Sponsorship')
  ];
  const result = window.pickComboboxFallback(options, 'visa', 'Sponsorship Required');
  assert.strictEqual(result, options[0]); // should pick Needs Visa
});

test('pickComboboxFallback: decline pattern', () => {
  const window = load(``);
  const options = [
    mkOption('Prefer not to say'),
    mkOption('I decline')
  ];
  const result = window.pickComboboxFallback(options, "I prefer not to say", '');
  assert.strictEqual(result, options[0]); // should pick matching option
});

test('pickComboboxFallback: gender-word swap', () => {
  const window = load(``);
  const options = [
    mkOption('Male Candidate'),
    mkOption('Female Candidate')
  ];
  const resultMale = window.pickComboboxFallback(options, 'male', 'Gender');
  assert.strictEqual(resultMale, options[0]); // 'Male Candidate'
  const resultFemale = window.pickComboboxFallback(options, 'female', 'Gender');
  assert.strictEqual(resultFemale, options[1]); // 'Female Candidate'
});

test('pickComboboxFallback: more than 3 words returns null', () => {
  const window = load(``);
  const options = [mkOption('Option')];
  const result = window.pickComboboxFallback(options, 'very long answer', '');
  assert.isNull(result);
});