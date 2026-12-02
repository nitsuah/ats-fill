import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { CONTENT_FILES, CONTENT_SOURCE } from './helpers/content-source.mjs';

// The expected values were checked against content.js before the functions moved.
function load() {
  const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com', runScripts: 'outside-only' });
  window.chrome = { runtime: { onMessage: { addListener() {} }, sendMessage: () => Promise.resolve() } };
  window.eval(CONTENT_SOURCE);
  return window;
}
const opts = (...texts) => texts.map((textContent) => ({ textContent }));
const text = (option) => option?.textContent ?? null;

test('expandPlaceWords spells out countries and US states', () => {
  const { expandPlaceWords } = load();
  assert.equal(expandPlaceWords('us'), 'united states');
  assert.equal(expandPlaceWords('usa'), 'united states');
  assert.equal(expandPlaceWords('uk'), 'united kingdom');
  assert.equal(expandPlaceWords('austin tx'), 'austin texas');
  assert.equal(expandPlaceWords('berlin'), 'berlin');
  assert.equal(expandPlaceWords(null), '');
});

test('pickComboboxOption takes the option with every word and the fewest extra ones', () => {
  const { pickComboboxOption } = load();
  const places = opts('United States Minor Outlying Islands', 'United States', 'United Kingdom');
  assert.equal(text(pickComboboxOption(places, 'USA')), 'United States');
  assert.equal(text(pickComboboxOption(places, 'uk')), 'United Kingdom');
  assert.equal(pickComboboxOption(places, 'France'), null);
  assert.equal(pickComboboxOption(places, ''), null);
});

test('pickComboboxFallback answers yes/no lists, using the label for work status', () => {
  const { pickComboboxFallback } = load();
  const yesNo = opts('Yes', 'No');
  assert.equal(text(pickComboboxFallback(yesNo, 'Yes, I am')), 'Yes');
  assert.equal(text(pickComboboxFallback(yesNo, 'US citizen', 'Will you require sponsorship?')), 'No');
  assert.equal(text(pickComboboxFallback(yesNo, 'US citizen', 'Are you legally authorized to work?')), 'Yes');
  assert.equal(pickComboboxFallback(yesNo, 'US citizen', 'Anything else?'), null);
});

test('pickComboboxFallback maps declining and gender wording, and leaves long answers alone', () => {
  const { pickComboboxFallback } = load();
  assert.equal(text(pickComboboxFallback(opts('Man', 'Woman', 'I do not wish to answer'), 'Prefer not to say')), 'I do not wish to answer');
  assert.equal(pickComboboxFallback(opts('Man', 'Woman'), 'Prefer not to say'), null);
  assert.equal(text(pickComboboxFallback(opts('Man', 'Woman'), 'Female')), 'Woman');
  assert.equal(text(pickComboboxFallback(opts('Male', 'Female'), 'man')), 'Male');
  assert.equal(pickComboboxFallback(opts('Engineering', 'Sales'), 'I would like to build things'), null);
});

test('the manifest and both injection lists load every content file in order', () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const scripts = JSON.parse(read('manifest.json')).content_scripts.filter((s) => s.js.includes('content/content.js'));
  assert.equal(scripts.length, 1);
  assert.deepEqual(scripts[0].js, CONTENT_FILES);
  const injected = [...read('lib/utils.js').matchAll(/files: (\[[^\]]*content\/content\.js[^\]]*\])/g)].map((m) => JSON.parse(m[1].replaceAll("'", '"')));
  assert.deepEqual(injected, [CONTENT_FILES, CONTENT_FILES]);
});
