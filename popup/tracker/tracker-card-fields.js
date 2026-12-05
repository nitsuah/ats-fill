// tracker-card-fields.js
// Card field helpers: verdict, score, location, type and pay values and options.

import { esc, escAttr } from '../../lib/utils.js';
import { MAX_SCORECARD_LENGTH, parseScoreRatio } from '../../lib/score-ratio.js';

const VERDICT_OPTIONS = [
  { value: 'strong_yes', label: 'Strong yes' },
  { value: 'lean_yes', label: 'Lean yes' },
  { value: 'neutral', label: 'Neutral / maybe' },
  { value: 'lean_no', label: 'Lean no' },
  { value: 'no', label: 'No, not a fit' },
  { value: 'research', label: 'Need more research' },
  { value: 'interview_prep', label: 'Interview prep' },
];

const USA_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida',
  'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska',
  'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio',
  'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas',
  'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'District of Columbia',
];

const NA_COUNTRIES = ['Canada', 'Mexico', 'Bermuda', 'Greenland', 'Bahamas', 'Costa Rica', 'Panama'];

export function getVerdictLabel(value = '') {
  const normalized = String(value || '').trim();
  const match = VERDICT_OPTIONS.find((option) => option.value === normalized);
  return match ? match.label : normalized;
}

// ── Emoji indicators (compact card meta) ────────────────────────────────────

// More discernible than smileys: fire / thumbs / dash / thumbs-down / x / glass.
const VERDICT_EMOJI = {
  strong_yes: '🔥',
  lean_yes: '👍',
  neutral: '➖',
  lean_no: '👎',
  no: '❌',
  research: '🔍',
};
const VERDICT_CYCLE = ['strong_yes', 'lean_yes', 'neutral', 'lean_no', 'no', 'research'];

export function getVerdictEmoji(value = '') {
  return VERDICT_EMOJI[String(value || '').trim()] || '➖';
}

// Resolve a 0–5 integer star count from whatever scorecard text is stored.
export function getStarCount(scorecard) {
  const ui = getScorecardUiState(scorecard);
  if (ui.selectValue && ui.selectValue !== 'other') {
    const n = Number(ui.selectValue);
    return Number.isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
  }
  const display = getScoreDisplay(scorecard);
  if (!display) return 0;
  return (String(display.stars).match(/★/g) || []).length;
}

// Inline SVG US flag — Windows doesn't render the 🇺🇸 emoji (shows "US"), so we
// draw a small recognizable flag (red field, white stripes, blue canton).
const US_FLAG_SVG = '<svg class="flag-svg" viewBox="0 0 19 10" width="15" height="10" aria-hidden="true"><rect width="19" height="10" fill="#b22234"/><rect y="1.43" width="19" height="0.77" fill="#fff"/><rect y="2.97" width="19" height="0.77" fill="#fff"/><rect y="4.5" width="19" height="0.77" fill="#fff"/><rect y="6.04" width="19" height="0.77" fill="#fff"/><rect y="7.57" width="19" height="0.77" fill="#fff"/><rect width="8" height="5.38" fill="#3c3b6e"/></svg>';

const PIN_SVG = '<svg class="meta-glyph" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
const GLOBE_SVG = '<svg class="meta-glyph" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z"/></svg>';

export function getLocationIndicator(location = '') {
  const loc = String(location || '').trim();
  if (!loc || loc === 'Unknown') return { icon: PIN_SVG, label: 'Location not set' };
  if (loc === 'United States' || USA_STATES.includes(loc)) return { icon: US_FLAG_SVG, label: loc };
  if (/remote|anywhere|worldwide/i.test(loc)) return { icon: GLOBE_SVG, label: loc };
  return { icon: PIN_SVG, label: loc };
}

export function getEmploymentIndicator(type = '') {
  const t = String(type || '').toLowerCase();
  if (t.includes('intern')) return { emoji: '🎓', label: 'Internship' };
  if (t.includes('contract')) return { emoji: '✖️', label: 'Contract' };
  if (t.includes('part')) return { emoji: '⚪', label: 'Part-time' };
  if (t.includes('temp')) return { emoji: '⏳', label: 'Temporary' };
  return { emoji: '🟢', label: 'Full-time' };
}

export function getRemoteIndicator(remote) {
  return remote ? { emoji: '🏠', label: 'Remote / WFH' } : { emoji: '🏢', label: 'On-site' };
}

export function getScoreDisplay(value = '') {
  const raw = String(value || '').trim().slice(0, MAX_SCORECARD_LENGTH);
  if (!raw) return null;

  const zeroText = /\bzero\b|\b0\s*stars?\b/i.test(raw);
  if (zeroText) {
    return { stars: '☆☆☆☆☆', raw: 'ZERO stars', isZero: true };
  }

  const ratio = parseScoreRatio(raw);
  let score = 0;
  let max = 0;

  if (ratio) {
    score = ratio.score;
    max = ratio.max;
  } else {
    const numMatch = raw.match(/\d+(?:\.\d+)?/);
    if (!numMatch) return null;
    score = Number(numMatch[0]);
    max = score <= 5 ? 5 : 10;
  }

  if (!Number.isFinite(score) || !Number.isFinite(max) || max <= 0) {
    return null;
  }

  const normalized = Math.max(0, Math.min(5, Math.round((score / max) * 5)));
  const stars = '★'.repeat(normalized) + '☆'.repeat(Math.max(0, 5 - normalized));
  return {
    stars,
    raw: normalized === 0 ? 'ZERO stars' : raw,
    isZero: normalized === 0,
  };
}

export function getScorecardUiState(value = '') {
  const raw = String(value || '').trim().slice(0, MAX_SCORECARD_LENGTH);
  if (!raw) return { selectValue: '', otherText: '' };

  if (/\bzero\b|\b0\s*stars?\b/i.test(raw)) {
    return { selectValue: '0', otherText: '' };
  }

  const ratio = parseScoreRatio(raw);
  if (ratio) {
    const { score, max } = ratio;
    if (Number.isFinite(score) && Number.isFinite(max) && max > 0) {
      const stars = Math.max(0, Math.min(5, Math.round((score / max) * 5)));
      return { selectValue: String(stars), otherText: '' };
    }
  }

  const numericOnly = raw.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  if (numericOnly) {
    const score = Number(numericOnly[1]);
    if (Number.isFinite(score)) {
      const stars = Math.max(0, Math.min(5, Math.round(score)));
      return { selectValue: String(stars), otherText: '' };
    }
  }

  return { selectValue: 'other', otherText: raw };
}

export function renderScorecardOptions(current = '') {
  const normalized = String(current || '');
  const options = [
    { value: '', label: 'Not scored' },
    { value: '5', label: '★★★★★ 5 stars' },
    { value: '4', label: '★★★★☆ 4 stars' },
    { value: '3', label: '★★★☆☆ 3 stars' },
    { value: '2', label: '★★☆☆☆ 2 stars' },
    { value: '1', label: '★☆☆☆☆ 1 star' },
    { value: '0', label: '☆☆☆☆☆ ZERO stars (red flag)' },
    { value: 'other', label: 'Other (custom text)' },
  ];
  return options.map((option) => {
    const selected = option.value === normalized ? ' selected' : '';
    return `<option value="${escAttr(option.value)}"${selected}>${esc(option.label)}</option>`;
  }).join('');
}

export function renderVerdictOptions(current = '') {
  const normalized = String(current || '').trim();
  const hasKnown = VERDICT_OPTIONS.some((option) => option.value === normalized);
  return VERDICT_OPTIONS.map((option) => {
    const selected = option.value === (hasKnown ? normalized : 'neutral') ? ' selected' : '';
    return `<option value="${escAttr(option.value)}"${selected}>${esc(option.label)}</option>`;
  }).join('');
}

export function resolvePayBand(app = {}) {
  const min = parsePayValue(app.pay_min);
  const max = parsePayValue(app.pay_max);
  if (min || max) {
    return {
      min: min || 0,
      max: max || Math.max(min || 0, 0),
    };
  }

  const parsed = parsePayBandFromText(app.salary_range);
  return {
    min: parsed.min || 0,
    max: parsed.max || 0,
  };
}

function parsePayValue(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function parsePayBandFromText(text = '') {
  const numbers = String(text || '').match(/\d[\d,]*/g) || [];
  if (!numbers.length) return { min: 0, max: 0 };
  const parsed = numbers.map((value) => Number(String(value).replace(/,/g, ''))).filter((n) => Number.isFinite(n));
  if (!parsed.length) return { min: 0, max: 0 };
  if (parsed.length === 1) return { min: parsed[0], max: parsed[0] };
  return { min: Math.min(parsed[0], parsed[1]), max: Math.max(parsed[0], parsed[1]) };
}

export function formatPayDisplay(min, max, fallback = '') {
  const safeMin = parsePayValue(min);
  const safeMax = parsePayValue(max);
  if (safeMin && safeMax) return `$${safeMin.toLocaleString()} - $${safeMax.toLocaleString()}`;
  if (safeMin) return `$${safeMin.toLocaleString()}`;
  if (safeMax) return `$${safeMax.toLocaleString()}`;
  const fallbackText = String(fallback || '').trim();
  return fallbackText;
}

export function getLocationUiState(location = '') {
  const normalized = String(location || '').trim();
  if (!normalized) {
    return { selectValue: 'United States', otherText: '' };
  }

  if (normalized === 'United States' || USA_STATES.includes(normalized) || NA_COUNTRIES.includes(normalized)) {
    return { selectValue: normalized, otherText: '' };
  }

  return {
    selectValue: 'other',
    otherText: normalized,
  };
}

export function renderLocationOptions(selectedValue = '') {
  const current = String(selectedValue || 'United States');
  const renderOption = (value, label = value) => {
    const selected = value === current ? ' selected' : '';
    return `<option value="${escAttr(value)}"${selected}>${esc(label)}</option>`;
  };

  const usOptions = USA_STATES.map((state) => renderOption(state)).join('');
  const naOptions = NA_COUNTRIES.map((country) => renderOption(country)).join('');

  return `
    ${renderOption('United States')}
    <optgroup label="USA states">${usOptions}</optgroup>
    <optgroup label="North America">${naOptions}</optgroup>
    ${renderOption('other', 'Other (custom)')}
  `;
}
