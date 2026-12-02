import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, decodeHtmlEntities, isRemoteText } from '../lib/job-text.js';

describe('cleanText', () => {
  it('handles null empty input', () => {
    assert.strictEqual(cleanText(null), '');
    assert.strictEqual(cleanText(''), '');
    assert.strictEqual(cleanText(undefined), '');
  });

  it('decodes named HTML entities', () => {
    assert.strictEqual(cleanText('&amp;'), '&');
    assert.strictEqual(cleanText('&nbsp;'), '');  // single space gets trimmed
    assert.strictEqual(cleanText('&lt;'), '<');
    assert.strictEqual(cleanText('&gt;'), '>');
    assert.strictEqual(cleanText('&quot;'), '"');
    assert.strictEqual(cleanText("&apos;"), "'");
    assert.strictEqual(cleanText('&cent;'), '¢');
    assert.strictEqual(cleanText('&pound;'), '£');
    assert.strictEqual(cleanText('&yen;'), '¥');
    assert.strictEqual(cleanText('&euro;'), '€');
    assert.strictEqual(cleanText('&copy;'), '©');
    assert.strictEqual(cleanText('&reg;'), '®');
    assert.strictEqual(cleanText('&trade;'), '™');
  });

  it('unknown named entity becomes empty (space trimmed)', () => {
    assert.strictEqual(cleanText('&unknown;'), '');
  });

  it('decodes decimal numeric entities', () => {
    assert.strictEqual(cleanText('&#65;'), 'A');
    assert.strictEqual(cleanText('&#38;'), '&');
  });

  it('decodes hex numeric entities', () => {
    assert.strictEqual(cleanText('&#x41;'), 'A');
    assert.strictEqual(cleanText('&#X41;'), 'A');
    assert.strictEqual(cleanText('&#x26;'), '&');
  });

  it('code point above 0x10FFFF left unchanged', () => {
    assert.strictEqual(cleanText('&#x110000;'), '&#x110000;');
    assert.strictEqual(cleanText('&#1114112;'), '&#1114112;');
  });

  it('strips HTML tags', () => {
    assert.strictEqual(cleanText('<p>hello</p>'), 'hello');
    assert.strictEqual(cleanText('<div><span>test</span></div>'), 'test');
  });

  it('collapses whitespace', () => {
    assert.strictEqual(cleanText('  hello   world  '), 'hello world');
    assert.strictEqual(cleanText('hello\n\tworld'), 'hello world');
  });

  it('respects default max slice (280)', () => {
    const long = 'a'.repeat(300);
    assert.strictEqual(cleanText(long).length, 280);
  });

  it('respects custom max slice', () => {
    assert.strictEqual(cleanText('hello world', 5), 'hello');
    assert.strictEqual(cleanText('hello world', 20), 'hello world');
  });
});

describe('decodeHtmlEntities', () => {
  it('handles null and empty input', () => {
    assert.strictEqual(decodeHtmlEntities(null), '');
    assert.strictEqual(decodeHtmlEntities(''), '');
    assert.strictEqual(decodeHtmlEntities(undefined), '');
  });

  it('decodes named HTML entities', () => {
    assert.strictEqual(decodeHtmlEntities('&amp;'), '&');
    assert.strictEqual(decodeHtmlEntities('&nbsp;'), ' ');
    assert.strictEqual(decodeHtmlEntities('&lt;'), '<');
    assert.strictEqual(decodeHtmlEntities('&gt;'), '>');
    assert.strictEqual(decodeHtmlEntities('&quot;'), '"');
    assert.strictEqual(decodeHtmlEntities("&apos;"), "'");
  });

  it('decodes decimal numeric entities', () => {
    assert.strictEqual(decodeHtmlEntities('&#65;'), 'A');
    assert.strictEqual(decodeHtmlEntities('&#38;'), '&');
  });

  it('decodes hex numeric entities', () => {
    assert.strictEqual(decodeHtmlEntities('&#x41;'), 'A');
    assert.strictEqual(decodeHtmlEntities('&#X41;'), 'A');
    assert.strictEqual(decodeHtmlEntities('&#x26;'), '&');
  });

  it('code point above 0x10FFFF left unchanged', () => {
    assert.strictEqual(decodeHtmlEntities('&#x110000;'), '&#x110000;');
    assert.strictEqual(decodeHtmlEntities('&#1114112;'), '&#1114112;');
  });

  it('preserves HTML tags', () => {
    assert.strictEqual(decodeHtmlEntities('<p>&amp;</p>'), '<p>&</p>');
    assert.strictEqual(decodeHtmlEntities('<div>&lt;test&gt;</div>'), '<div><test></div>');
  });

  it('leaves unknown entities unchanged', () => {
    assert.strictEqual(decodeHtmlEntities('&unknown;'), '&unknown;');
    assert.strictEqual(decodeHtmlEntities('&cent;'), '&cent;');
    assert.strictEqual(decodeHtmlEntities('&pound;'), '&pound;');
    assert.strictEqual(decodeHtmlEntities('&yen;'), '&yen;');
    assert.strictEqual(decodeHtmlEntities('&euro;'), '&euro;');
    assert.strictEqual(decodeHtmlEntities('&copy;'), '&copy;');
    assert.strictEqual(decodeHtmlEntities('&reg;'), '&reg;');
    assert.strictEqual(decodeHtmlEntities('&trade;'), '&trade;');
  });
});

describe('isRemoteText', () => {
  it('returns true for remote', () => {
    assert.strictEqual(isRemoteText('remote'), true);
    assert.strictEqual(isRemoteText('Remote'), true);
    assert.strictEqual(isRemoteText('Fully remote'), true);
  });

  it('returns true for hybrid', () => {
    assert.strictEqual(isRemoteText('hybrid'), true);
    assert.strictEqual(isRemoteText('Hybrid'), true);
  });

  it('returns true work from home', () => {
    assert.strictEqual(isRemoteText('work from home'), true);
    assert.strictEqual(isRemoteText('Work From Home'), true);
  });

  it('returns true wfh', () => {
    assert.strictEqual(isRemoteText('wfh'), true);
    assert.strictEqual(isRemoteText('WFH'), true);
  });

  it('returns true anywhere', () => {
    assert.strictEqual(isRemoteText('anywhere'), true);
    assert.strictEqual(isRemoteText('Anywhere'), true);
  });

  it('returns false for non-remote text', () => {
    assert.strictEqual(isRemoteText('onsite'), false);
    assert.strictEqual(isRemoteText('office'), false);
    assert.strictEqual(isRemoteText('New York, NY'), false);
  });

  it('ignores falsy arguments', () => {
    assert.strictEqual(isRemoteText(null), false);
    assert.strictEqual(isRemoteText(''), false);
    assert.strictEqual(isRemoteText(undefined), false);
  });

  it('checks multiple values', () => {
    assert.strictEqual(isRemoteText('remote', 'office'), true);
    assert.strictEqual(isRemoteText('office', 'remote'), true);
    assert.strictEqual(isRemoteText('office', 'onsite'), false);
  });
});
