import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeTrackerDate, parseRemoteFlag, parsePayRangeText } from '../lib/tracker-csv.js';

test('normalizeTrackerDate rejects impossible months and days', () => {
  assert.equal(normalizeTrackerDate('2024-13-45'), '');
  assert.equal(normalizeTrackerDate('2023-02-29'), '');
  assert.equal(normalizeTrackerDate('13/01/2024'), '');
  assert.equal(normalizeTrackerDate('2024-2-29'), '2024-02-29');
  assert.equal(normalizeTrackerDate('12/31/2024'), '2024-12-31');
});

test('parseRemoteFlag prefers the explicit value over the description', () => {
  assert.equal(parseRemoteFlag('Yes', 'no visa sponsorship'), true);
  assert.equal(parseRemoteFlag('No', 'remote friendly'), false);
  assert.equal(parseRemoteFlag('', 'fully remote'), true);
  assert.equal(parseRemoteFlag('unsure', 'onsite only'), false);
  assert.equal(parseRemoteFlag('', ''), false);
});

test('parsePayRangeText expands the k suffix', () => {
  assert.deepEqual(parsePayRangeText('$100k-$120k'), { min: 100000, max: 120000 });
  assert.deepEqual(parsePayRangeText('$100-120K'), { min: 100000, max: 120000 });
  assert.deepEqual(parsePayRangeText('92.5k'), { min: 92500, max: 92500 });
  assert.deepEqual(parsePayRangeText('$90,000 - $120,000'), { min: 90000, max: 120000 });
});
