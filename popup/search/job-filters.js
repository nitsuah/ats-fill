// job-filters.js
// Pay and extra filter state for the job search panel.

// ── Pay filter state ─────────────────────────────────────────────────────────

export const PAY_RANGES = {
  annual: { min: 0, max: 500, step: 5, unit: 'K' },   // values are thousands ($k)
  hourly: { min: 0, max: 200, step: 1, unit: '$/hr' }, // values are $/hr
};
export const payFilter = { mode: 'annual', min: 0, max: 500, hideUnknown: false };
export const extraFilters = { remote: 'any', type: 'any', location: 'any' };

export function payIsActive() {
  const r = PAY_RANGES[payFilter.mode];
  return payFilter.min > r.min || payFilter.max < r.max;
}

function fmtPayValue(v, mode) {
  return mode === 'hourly' ? `$${v}` : `$${v}k`;
}

function payReadoutText() {
  if (!payIsActive()) return 'Any pay';
  const r = PAY_RANGES[payFilter.mode];
  const lo = fmtPayValue(payFilter.min, payFilter.mode);
  const hi = payFilter.max >= r.max ? `${fmtPayValue(r.max, payFilter.mode)}+` : fmtPayValue(payFilter.max, payFilter.mode);
  const suffix = payFilter.mode === 'hourly' ? '/hr' : '';
  return `${lo} – ${hi}${suffix}`;
}

export function syncPayUi() {
  const r = PAY_RANGES[payFilter.mode];
  const minNum = document.getElementById('pay-min-num');
  const maxNum = document.getElementById('pay-max-num');
  const minSlider = document.getElementById('pay-slider-min');
  const maxSlider = document.getElementById('pay-slider-max');
  [minNum, maxNum, minSlider, maxSlider].forEach((el) => {
    if (!el) return;
    el.min = String(r.min);
    el.max = String(r.max);
    el.step = String(r.step);
  });
  if (minNum) minNum.value = String(payFilter.min);
  if (maxNum) maxNum.value = String(payFilter.max);
  if (minSlider) minSlider.value = String(payFilter.min);
  if (maxSlider) maxSlider.value = String(payFilter.max);
  const unit = document.getElementById('pay-unit-min');
  if (unit) unit.textContent = r.unit;
  const readoutText = payReadoutText();
  const readout = document.getElementById('pay-filter-readout');
  if (readout) readout.textContent = readoutText;
  // The visible range text is hidden; surface it as a tooltip instead.
  const controls = document.getElementById('pay-controls');
  if (controls) controls.title = readoutText;
  document.querySelectorAll('.job-pay-mode').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.mode === payFilter.mode);
  });
  // Reflect saved extra-filter selections.
  const setSel = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setSel('filter-remote', extraFilters.remote);
  setSel('filter-type', extraFilters.type);
  setSel('filter-location', extraFilters.location);
  const hideUnknownEl = document.getElementById('pay-hide-unknown');
  if (hideUnknownEl) hideUnknownEl.checked = !!payFilter.hideUnknown;
}

// Classify a job's location string into a coarse region bucket.
function classifyLocation(location = '') {
  const s = String(location || '').toLowerCase();
  if (!s || s === 'unknown') return 'other';
  if (/\bremote\b|anywhere|worldwide|flexible|global/.test(s)) return 'remote';
  if (/\b(usa|u\.s\.a|united states|u\.s\.)\b|\b(us)\b|, us$|america/.test(s)) return 'usa';
  if (/\b(uk|united kingdom|england|ireland|germany|france|spain|portugal|netherlands|poland|italy|sweden|norway|denmark|finland|switzerland|austria|belgium|czech|romania|greece|europe|eu)\b/.test(s)) return 'europe';
  return 'other';
}

export function jobPassesExtraFilters(job) {
  if (extraFilters.remote === 'remote' && !job.remote) return false;
  if (extraFilters.remote === 'onsite' && job.remote) return false;
  if (extraFilters.type !== 'any') {
    const t = String(job.employment_type || '').toLowerCase();
    if (!t.includes(extraFilters.type)) return false;
  }
  if (extraFilters.location !== 'any' && classifyLocation(job.location) !== extraFilters.location) return false;
  return true;
}

export function setPayFromInputs(rawMin, rawMax) {
  const r = PAY_RANGES[payFilter.mode];
  const clamp = (v) => Math.min(r.max, Math.max(r.min, Math.round((Number(v) || 0) / r.step) * r.step));
  let lo = clamp(rawMin);
  let hi = clamp(rawMax);
  if (lo > hi) [lo, hi] = [hi, lo];
  payFilter.min = lo;
  payFilter.max = hi;
}
