const PAY_SLIDER_MAX = 500000;
const PAY_SLIDER_STEP = 5000;

// Map arbitrary number onto slider's stepped 0–500k track display.
// number box keeps user's exact value; slider just visualizes it.
function payToSlider(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(PAY_SLIDER_MAX, Math.round(num / PAY_SLIDER_STEP) * PAY_SLIDER_STEP);
}

// Gentle correction applied only on blur/change: clamp negatives 0, drop
// junk, but otherwise preserve exact figure user typed.
function normalizePayOnBlur(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return '';
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0) return '0';
  return String(Math.round(num));
}

function syncPayInputs(card, changedField, eventType) {
  const minRange = card.querySelector('[data-pay-range="min"]');
  const maxRange = card.querySelector('[data-pay-range="max"]');
  const minNumber = card.querySelector('[data-field="pay_min"]');
  const maxNumber = card.querySelector('[data-field="pay_max"]');
  if (!minRange || !maxRange || !minNumber || !maxNumber) return;

  if (changedField === minRange) {
    // Dragging slider writes its (already stepped) value into number box.
    minNumber.value = String(Number(minRange.value));
  } else if (changedField === maxRange) {
    maxNumber.value = String(Number(maxRange.value));
  } else if (changedField === minNumber) {
    // User typed in number box; normalize on change, mirror to slider always.
    if (eventType === 'change') minNumber.value = normalizePayOnBlur(minNumber.value);
    minRange.value = minNumber.value === '' ? '0' : String(payToSlider(minNumber.value));
  } else if (changedField === maxNumber) {
    if (eventType === 'change') maxNumber.value = normalizePayOnBlur(maxNumber.value);
    maxRange.value = maxNumber.value === '' ? '0' : String(payToSlider(maxNumber.value));
  }
}

export { PAY_SLIDER_MAX, PAY_SLIDER_STEP, payToSlider, normalizePayOnBlur, syncPayInputs }; 
