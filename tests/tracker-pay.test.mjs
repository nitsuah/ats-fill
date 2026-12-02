import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PAY_SLIDER_MAX,
  PAY_SLIDER_STEP,
  payToSlider,
  normalizePayOnBlur,
  syncPayInputs,
} from '../popup/tracker/tracker-pay.js';

test('PAY_SLIDER_MAX and PAY_SLIDER_STEP constants', () => {
  assert.equal(PAY_SLIDER_MAX, 500000);
  assert.equal(PAY_SLIDER_STEP, 5000);
});

test('payToSlider handles non-numeric, zero and negative', () => {
  assert.equal(payToSlider('abc'), 0);
  assert.equal(payToSlider(0), 0);
  assert.equal(payToSlider(-100), 0);
  assert.equal(payToSlider(null), 0);
  assert.equal(payToSlider(undefined), 0);
});

test('payToSlider rounds to 5000 step', () => {
  assert.equal(payToSlider(12345), 10000);
  assert.equal(payToSlider(12500), 15000);
  assert.equal(payToSlider(17500), 20000);
  assert.equal(payToSlider(5000), 5000);
  assert.equal(payToSlider(7500), 10000);
});

test('payToSlider caps at PAY_SLIDER_MAX', () => {
  assert.equal(payToSlider(500000), 500000);
  assert.equal(payToSlider(600000), 500000);
  assert.equal(payToSlider(1000000), 500000);
});

test('normalizePayOnBlur returns empty string for empty input', () => {
  assert.equal(normalizePayOnBlur(''), '');
  assert.equal(normalizePayOnBlur('   '), '');
  assert.equal(normalizePayOnBlur(null), '');
  assert.equal(normalizePayOnBlur(undefined), '');
});

test('normalizePayOnBlur returns "0" for negative or junk', () => {
  assert.equal(normalizePayOnBlur('-100'), '0');
  assert.equal(normalizePayOnBlur('abc'), '0');
  assert.equal(normalizePayOnBlur('-'), '0');
  assert.equal(normalizePayOnBlur('NaN'), '0');
  assert.equal(normalizePayOnBlur('Infinity'), '0');
  assert.equal(normalizePayOnBlur('-Infinity'), '0');
});

test('normalizePayOnBlur rounds decimals and trims whitespace', () => {
  assert.equal(normalizePayOnBlur('12345.67'), '12346');
  assert.equal(normalizePayOnBlur('  50000  '), '50000');
  assert.equal(normalizePayOnBlur('7500.5'), '7501');
});

test('syncPayInputs - slider min writes to number min', () => {
  const minRange = { value: '50000' };
  const maxRange = { value: '100000' };
  const minNumber = { value: '' };
  const maxNumber = { value: '' };
  const card = {
    querySelector: (sel) => {
      if (sel === '[data-pay-range="min"]') return minRange;
      if (sel === '[data-pay-range="max"]') return maxRange;
      if (sel === '[data-field="pay_min"]') return minNumber;
      if (sel === '[data-field="pay_max"]') return maxNumber;
      return null;
    },
  };
  syncPayInputs(card, minRange, 'input');
  assert.equal(minNumber.value, '50000');
});

test('syncPayInputs - slider max writes to number max', () => {
  const minRange = { value: '50000' };
  const maxRange = { value: '100000' };
  const minNumber = { value: '' };
  const maxNumber = { value: '' };
  const card = {
    querySelector: (sel) => {
      if (sel === '[data-pay-range="min"]') return minRange;
      if (sel === '[data-pay-range="max"]') return maxRange;
      if (sel === '[data-field="pay_min"]') return minNumber;
      if (sel === '[data-field="pay_max"]') return maxNumber;
      return null;
    },
  };
  syncPayInputs(card, maxRange, 'input');
  assert.equal(maxNumber.value, '100000');
});

test('syncPayInputs - number min change normalizes and mirrors slider', () => {
  const minRange = { value: '50000' };
  const maxRange = { value: '100000' };
  const minNumber = { value: '60000' };
  const maxNumber = { value: '' };
  const card = {
    querySelector: (sel) => {
      if (sel === '[data-pay-range="min"]') return minRange;
      if (sel === '[data-pay-range="max"]') return maxRange;
      if (sel === '[data-field="pay_min"]') return minNumber;
      if (sel === '[data-field="pay_max"]') return maxNumber;
      return null;
    },
  };
  syncPayInputs(card, minNumber, 'change');
  assert.equal(minNumber.value, '60000');
  assert.equal(minRange.value, '60000');
});

test('syncPayInputs - number max change normalizes and mirrors slider', () => {
  const minRange = { value: '50000' };
  const maxRange = { value: '100000' };
  const minNumber = { value: '' };
  const maxNumber = { value: '120000' };
  const card = {
    querySelector: (sel) => {
      if (sel === '[data-pay-range="min"]') return minRange;
      if (sel === '[data-pay-range="max"]') return maxRange;
      if (sel === '[data-field="pay_min"]') return minNumber;
      if (sel === '[data-field="pay_max"]') return maxNumber;
      return null;
    },
  };
  syncPayInputs(card, maxNumber, 'change');
  assert.equal(maxNumber.value, '120000');
  assert.equal(maxRange.value, '120000');
});

test('syncPayInputs - missing any element is a no-op', () => {
  const maxRange = { value: '100000' };
  const minNumber = { value: '' };
  const maxNumber = { value: '' };
  const card = {
    querySelector: (sel) => {
      if (sel === '[data-pay-range="min"]') return null;
      if (sel === '[data-pay-range="max"]') return maxRange;
      if (sel === '[data-field="pay_min"]') return minNumber;
      if (sel === '[data-field="pay_max"]') return maxNumber;
      return null;
    },
  };
  // Should not throw
  syncPayInputs(card, maxRange, 'input');
});

function payCard(values) {
  const el = (value, dataset = {}) => ({ value, dataset });
  const parts = {
    '[data-pay-range="min"]': el('0'),
    '[data-pay-range="max"]': el('0'),
    '[data-field="pay_min"]': el(values.min, { field: 'pay_min' }),
    '[data-field="pay_max"]': el(values.max, { field: 'pay_max' }),
  };
  return { querySelector: (sel) => parts[sel], minRange: parts['[data-pay-range="min"]'], maxRange: parts['[data-pay-range="max"]'], min: parts['[data-field="pay_min"]'], max: parts['[data-field="pay_max"]'] };
}

test('syncPayInputs - typing never rewrites the number, change does', () => {
  const card = payCard({ min: '12345.67', max: '98765.4' });
  syncPayInputs(card, card.min, 'input');
  assert.equal(card.min.value, '12345.67');
  syncPayInputs(card, card.min, 'change');
  assert.equal(card.min.value, '12346');
  syncPayInputs(card, card.max, 'change');
  assert.equal(card.max.value, '98765');
});

test('syncPayInputs - every call mirrors both sliders, and an empty number is 0', () => {
  const card = payCard({ min: '60000', max: '' });
  card.maxRange.value = '250000';
  syncPayInputs(card, card.min, 'input');
  assert.equal(card.minRange.value, '60000');
  assert.equal(card.maxRange.value, '0');
  syncPayInputs(card, undefined, undefined);
  assert.equal(card.minRange.value, '60000');
});
