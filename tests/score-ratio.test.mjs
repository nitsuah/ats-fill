import { test, describe } from 'node:test';
import { deepEqual, equal } from 'node:assert/strict';
import { parseScoreRatio } from '../lib/score-ratio.js';

export default [{
  ignores: ['content/**/*.js']
}];

describe('parseScoreRatio', () => {
  test('parseScoreRatio("5 / 10") gives {score: 5, max: 10}', () => {
    deepEqual(parseScoreRatio('5 / 10'), { score: 5, max: 10 });
  });

  test('parseScoreRatio("4.5 / 5.0") gives {score: 4.5, max: 5.0}', () => {
    deepEqual(parseScoreRatio('4.5 / 5.0'), { score: 4.5, max: 5.0 });
  });

  test('parseScoreRatio("  7\t/\n10  ") gives {score: 7, max: 10}', () => {
    deepEqual(parseScoreRatio('  7\t/\n10  '), { score: 7, max: 10 });
  });

  test('parseScoreRatio("3/4 and 5/6") gives {score: 3, max: 4}', () => {
    deepEqual(parseScoreRatio('3/4 and 5/6'), { score: 3, max: 4 });
  });

  test('parseScoreRatio("Score: 8 / 10 today") gives {score: 8, max: 10}', () => {
    deepEqual(parseScoreRatio('Score: 8 / 10 today'), { score: 8, max: 10 });
  });

  test('parseScoreRatio("hello world") gives null', () => {
    equal(parseScoreRatio('hello world'), null);
  });

  test('parseScoreRatio("5/10" + "x".repeat(200)) gives {score: 5, max: 10}', () => {
    deepEqual(parseScoreRatio('5/10' + 'x'.repeat(200)), { score: 5, max: 10 });
  });

  test('parseScoreRatio("x".repeat(200) + "5/10") gives null', () => {
    equal(parseScoreRatio('x'.repeat(200) + '5/10'), null);
  });
});
