// Pay slider and pay input helpers for the tracker cards, moved from tracker-handlers.js.

export const PAY_SLIDER_MAX = 500000;
export const PAY_SLIDER_STEP = 5000;

// Map an arbitrary number onto the slider's stepped 0–500k track for display.
// The number box keeps the user's exact value; the slider just visualizes it.
export function payToSlider(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(PAY_SLIDER_MAX, Math.round(num / PAY_SLIDER_STEP) * PAY_SLIDER_STEP);
}

// Gentle correction applied only on blur/change: clamp negatives to 0, drop
// junk, but otherwise preserve the exact figure the user typed.
export function normalizePayOnBlur(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return '';
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0) return '0';
  return String(Math.round(num));
}

export function syncPayInputs(card, changedField, eventType) {
  const minRange = card.querySelector('[data-pay-range="min"]');
  const maxRange = card.querySelector('[data-pay-range="max"]');
  const minNumber = card.querySelector('[data-field="pay_min"]');
  const maxNumber = card.querySelector('[data-field="pay_max"]');
  if (!minRange || !maxRange || !minNumber || !maxNumber) return;

  if (changedField === minRange) {
    // Dragging a slider writes its (already stepped) value into the number box.
    minNumber.value = String(Number(minRange.value));
  } else if (changedField === maxRange) {
    maxNumber.value = String(Number(maxRange.value));
  } else if (changedField?.dataset?.field === 'pay_min' && eventType === 'change') {
    minNumber.value = normalizePayOnBlur(minNumber.value);
  } else if (changedField?.dataset?.field === 'pay_max' && eventType === 'change') {
    maxNumber.value = normalizePayOnBlur(maxNumber.value);
  }

  // Keep the slider thumbs mirrored to the current numbers without ever
  // rewriting what the user typed (so manual fine-tuning still works).
  minRange.value = String(payToSlider(minNumber.value));
  maxRange.value = String(payToSlider(maxNumber.value));
}
