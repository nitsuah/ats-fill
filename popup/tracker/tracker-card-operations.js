import { sendMessage } from '../../lib/utils.js';
import { normalizeApplicationStatus } from '../../lib/tracker.js';
import { trackerSaveTimers, expandedTrackerIds } from './tracker-state.js';
import { renderTracker, syncTrackerCardSummary } from './tracker-ui.js';
import { showScreen } from '../ux/navigation.js';
import { setStatus } from '../ux/state.js';
import { setTrackerScreenStatus, loadMainScreen } from './tracker-screen.js';

/**
 * Collapse every expanded card except `keepId`. Mutates the DOM directly (no
 * re-render) so the cards stay exactly where they are in their lanes.
 */
export function collapseAllExpandedCards(keepId = null) {
  document.querySelectorAll('#tracker-body .tracker-card.expanded').forEach((card) => {
    if (keepId && card.dataset.id === keepId) return;
    card.classList.remove('expanded');
    card.querySelector('.tracker-card-toggle')?.setAttribute('aria-expanded', 'false');
    if (card.dataset.id) expandedTrackerIds.delete(card.dataset.id);
  });
}

export function scheduleTrackerSave(card) {
  const id = card?.dataset?.id;
  if (!id) return;

  if (trackerSaveTimers.has(id)) {
    clearTimeout(trackerSaveTimers.get(id));
  }

  const timer = setTimeout(() => {
    saveTrackerCard(card, { showMessage: false }).catch((err) => {
      setStatus('fill-status', '❌ ' + err.message, 'error');
    });
    trackerSaveTimers.delete(id);
  }, 250);

  trackerSaveTimers.set(id, timer);
}

export async function saveTrackerCard(card, { showMessage = false } = {}) {
  const id = card?.dataset?.id;
  if (!id) return;

  const previousStatus = card.dataset.prevStatus || card.dataset.status || 'drafted';
  const saveBtn = card.querySelector('.tracker-save-btn');
  const saveState = card.querySelector('.tracker-save-state');

  const dateInput = card.querySelector('input[data-field="date"]');

  const scorecardSelect = card.querySelector('[data-field="scorecard_select"]')?.value || '';
  const scorecardOther = card.querySelector('[data-field="scorecard_other"]')?.value || '';

  let scorecardValue = '';
  if (scorecardSelect === 'other') {
    scorecardValue = scorecardOther;
  } else if (scorecardSelect !== '') {
    scorecardValue = `${Number(scorecardSelect)}/5`;
  }

  const patch = {
    company: card.querySelector('[data-field="company"]')?.value || '',
    title: card.querySelector('[data-field="title"]')?.value || '',
    url: card.querySelector('[data-field="url"]')?.value || '',
    status: card.querySelector('[data-field="status"]')?.value || 'drafted',
    location: getLocationValueFromCard(card),
    employment_type: card.querySelector('[data-field="employment_type"]')?.value || 'Full-time',
    remote: !!card.querySelector('[data-field="remote"]')?.checked,
    pay_min: Number(card.querySelector('[data-field="pay_min"]')?.value || 0) || 0,
    pay_max: Number(card.querySelector('[data-field="pay_max"]')?.value || 0) || 0,
    scorecard: scorecardValue,
    verdict: card.querySelector('[data-field="verdict"]')?.value || '',
    description: card.querySelector('[data-field="description"]')?.value || '',
  };

  if (patch.pay_min > patch.pay_max) {
    const tmp = patch.pay_min;
    patch.pay_min = patch.pay_max;
    patch.pay_max = tmp;
  }

  if (dateInput) {
    patch.date = dateInput.value || '';
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
  }
  if (saveState) {
    saveState.textContent = 'Saving…';
    saveState.classList.remove('ok');
  }

  try {
    const resp = await sendMessage({
      type: 'UPDATE_APPLICATION',
      payload: { id, patch },
    });

    if (!resp?.success) {
      throw new Error(resp?.error || 'Could not update tracker entry.');
    }

    card.classList.add('saved-flash');
    if (saveState) {
      saveState.textContent = showMessage ? '✅ Saved' : '✅ Auto-saved';
      saveState.classList.add('ok');
    }
    if (showMessage) {
      setStatus('fill-status', '✅ Tracker entry updated.', 'success');
    }

    const nextStatus = normalizeApplicationStatus(patch.status);
    card.dataset.status = nextStatus;
    delete card.dataset.prevStatus;
    card.dataset.sortOrder = String(resp?.entry?.sort_order ?? card.dataset.sortOrder ?? '');
    syncTrackerCardSummary(card, {
      ...patch,
      ...(resp?.entry || {}),
    });

    // An explicit Save collapses the card one level — hide the edit details and
    // fall back to the summary view. Auto-saves (on blur) leave it open.
    if (showMessage && id && expandedTrackerIds.has(id)) {
      expandedTrackerIds.delete(id);
      card.classList.remove('expanded');
      card.querySelector('.tracker-card-toggle')?.setAttribute('aria-expanded', 'false');
    }

    await loadMainScreen({ showMain: false });

    if (nextStatus !== normalizeApplicationStatus(previousStatus)) {
      await renderTracker();
      showScreen('tracker');
    }

    setTimeout(() => {
      card.classList.remove('saved-flash');
    }, 1200);
  } catch (err) {
    if (saveState) {
      saveState.textContent = 'Save failed';
      saveState.classList.remove('ok');
    }
    if (showMessage) {
      setStatus('fill-status', '❌ ' + err.message, 'error');
    }
    throw err;
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
    }
    // Re-assert the blocked state if the pay range is still invalid.
    validatePayInputs(card);
  }
}

export async function deleteTrackerCard(card) {
  const id = card?.dataset?.id;
  if (!id) return;

  const company = card.querySelector('.tracker-summary-title')?.textContent?.trim() || 'this application';
  const confirmed = confirm(`Delete ${company} from the tracker? This only removes the local tracker card.`);
  if (!confirmed) return;

  const resp = await sendMessage({
    type: 'DELETE_APPLICATION',
    payload: { id },
  });

  if (!resp?.success) {
    throw new Error(resp?.error || 'Could not delete that tracker entry.');
  }

  expandedTrackerIds.delete(id);
  setTrackerScreenStatus('✅ Tracker entry deleted.', 'success');
  await renderTracker();
  await loadMainScreen({ showMain: false });
  showScreen('tracker');
}

// Rows only count as duplicates when they point at the same job posting, or
// share company and title and were logged within a week. The user sees every
// merge before anything changes.
export async function removeDuplicateTrackerEntries() {
  const preview = await sendMessage({ type: 'FIND_DUPLICATE_APPLICATIONS' });
  if (!preview?.success) throw new Error(preview?.error || 'Could not check for duplicates.');

  const groups = preview.groups || [];
  if (!groups.length) {
    setTrackerScreenStatus('✅ No duplicate applications found.', 'success');
    return;
  }

  const lines = groups.map((group) =>
    `• ${group.company || 'Unknown company'} — ${group.title || 'untitled'}: ${group.count} entries → 1 (${group.status || 'drafted'})`);
  const removedTotal = groups.reduce((sum, group) => sum + group.removed, 0);
  const confirmed = confirm([
    `Merge ${groups.length} duplicate group(s)? ${removedTotal} extra entr${removedTotal === 1 ? 'y' : 'ies'} will be removed.`,
    'Each merged entry keeps the furthest-along status, the earliest date, and any details the others had.',
    '',
    ...lines,
  ].join('\n'));
  if (!confirmed) return;

  const resp = await sendMessage({ type: 'REMOVE_DUPLICATE_APPLICATIONS' });
  if (!resp?.success) throw new Error(resp?.error || 'Could not remove duplicates.');

  setTrackerScreenStatus(`✅ Merged ${resp.merged} duplicate group(s), removed ${resp.removed} entr${resp.removed === 1 ? 'y' : 'ies'}.`, 'success');
  await renderTracker();
  await loadMainScreen({ showMain: false });
  showScreen('tracker');
}

export function getLocationValueFromCard(card) {
  const select = card.querySelector('[data-field="location_select"]');
  const other = card.querySelector('[data-field="location_other"]');
  if (!select) return 'Unknown';
  if (select.value === 'other') {
    return (other?.value || '').trim() || 'Unknown';
  }
  return String(select.value || '').trim() || 'Unknown';
}

// Flag a bad pay range (negative, non-numeric, or min > max), highlight the
// offending boxes, surface a nudge, and block Save until it's resolved.
export function validatePayInputs(card) {
  const minNumber = card.querySelector('[data-field="pay_min"]');
  const maxNumber = card.querySelector('[data-field="pay_max"]');
  const warning = card.querySelector('.pay-warning');
  const saveBtn = card.querySelector('.tracker-save-btn');
  if (!minNumber || !maxNumber) return true;

  const minText = minNumber.value.trim();
  const maxText = maxNumber.value.trim();
  const min = Number(minText);
  const max = Number(maxText);

  const minBad = minText !== '' && (!Number.isFinite(min) || min < 0);
  const maxBad = maxText !== '' && (!Number.isFinite(max) || max < 0);
  const orderBad = minText !== '' && maxText !== ''
    && Number.isFinite(min) && Number.isFinite(max) && min > max;

  minNumber.classList.toggle('pay-invalid', minBad || orderBad);
  maxNumber.classList.toggle('pay-invalid', maxBad || orderBad);

  const valid = !minBad && !maxBad && !orderBad;
  if (warning) {
    warning.textContent = valid
      ? ''
      : orderBad
        ? 'Min pay is higher than max — fix the range before saving.'
        : 'Pay must be a positive number.';
    warning.classList.toggle('hidden', valid);
  }
  if (saveBtn) {
    saveBtn.disabled = !valid;
    saveBtn.classList.toggle('is-blocked', !valid);
  }

  return valid;
}
