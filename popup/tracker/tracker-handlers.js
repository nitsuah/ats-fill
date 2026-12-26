// tracker-handlers.js
// Tracker event handler functions — save, delete, add form, import and listener wiring

import { $, sendMessage, sendToActiveTab, renderStatusOptions } from '../../lib/utils.js';
import { normalizeApplicationStatus } from '../../lib/tracker.js';
import { trackerViewState, expandedTrackerIds } from './tracker-state.js';
import { renderTracker, syncTrackerCardSummary, getTrackerLaneCount, toggleFinalStageGroup, toggleFinalStageBubbleSelection, clearFinalStageBubbleSelections, toggleFinalDockLane, togglePrimaryLaneCollapse, setBubblesExpanded, areAllBubblesExpanded } from './tracker-ui.js';
import { exportCsv, importTrackerCsvFile } from './tracker-csv.js';
import { showScreen } from '../ux/navigation.js';
import { setStatus } from '../ux/state.js';
import { fillTrackerDraftForm, readTrackerDraftForm, resetTrackerDraftForm } from '../forms/forms.js';
import { openInterviewPrepForApplication } from '../ux/interview-prep.js';
import { syncPayInputs } from './tracker-pay.js';
import { handleTrackerDragStart, handleTrackerDragOver, handleTrackerDrop, handleTrackerDragEnd } from './tracker-drag.js';
import { setTrackerScreenStatus, loadMainScreen } from './tracker-screen.js';
import { collapseAllExpandedCards, scheduleTrackerSave, saveTrackerCard, deleteTrackerCard, removeDuplicateTrackerEntries, validatePayInputs } from './tracker-card-operations.js';

export { handleTrackerDragStart, handleTrackerDrop, handleTrackerDragEnd };
export { setLoadMainScreen } from './tracker-screen.js';

function setTrackerAddStatus(msg, type = '') {
  const el = $('tracker-add-status');
  if (!el) return;
  el.textContent = msg;
  el.className = 'status-msg' + (type ? ' ' + type : '');
}

// ── AI summarize / clean-up for long descriptions ───────────────────────────

/**
 * Run an AI summarize/clean-up pass over description text via the service
 * worker. Returns the transformed text, or null on empty input / failure
 * (status is reflected in statusEl).
 */
async function runJdTransform(text, mode, statusEl) {
  const value = String(text || '').trim();
  if (!value) {
    if (statusEl) statusEl.textContent = 'Paste a description first.';
    return null;
  }
  if (statusEl) statusEl.textContent = mode === 'cleanup' ? '🧹 Cleaning up…' : '✨ Summarizing…';
  try {
    const resp = await sendMessage({ type: 'SUMMARIZE_JD', payload: { text: value, mode } });
    if (!resp?.success) throw new Error(resp?.error || 'AI request failed.');
    if (statusEl) statusEl.textContent = '✅ Done — review and Save.';
    return resp.text;
  } catch (err) {
    if (statusEl) statusEl.textContent = '❌ ' + (err?.message || 'AI request failed.');
    return null;
  }
}

// ── Init all tracker event handlers ─────────────────────────────────────────

export function initTrackerHandlers() {
  $('view-tracker-btn')?.addEventListener('click', async () => {
    await renderTracker();
    showScreen('tracker');
  });

  $('tracker-home-btn')?.addEventListener('click', async () => {
    await loadMainScreen();
  });

  $('add-application-btn')?.addEventListener('click', () => toggleTrackerAddForm());
  $('cancel-add-application-btn')?.addEventListener('click', () => toggleTrackerAddForm(false));
  $('import-current-job-btn')?.addEventListener('click', importCurrentPageIntoTrackerForm);

  // Quick-add AI summarize / clean-up
  const wireQuickAddAi = (btnId) => {
    $(btnId)?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const mode = btn.dataset.mode || 'summary';
      const textarea = $('new-application-description');
      if (!textarea) return;
      btn.disabled = true;
      const result = await runJdTransform(textarea.value, mode, $('quickadd-ai-status'));
      btn.disabled = false;
      if (result) textarea.value = result;
    });
  };
  wireQuickAddAi('quickadd-summarize-btn');
  wireQuickAddAi('quickadd-cleanup-btn');
  $('save-new-application-btn')?.addEventListener('click', saveNewApplicationFromForm);
  $('import-csv-btn')?.addEventListener('click', () => $('import-csv-input')?.click());
  $('import-csv-input')?.addEventListener('change', (e) => importTrackerCsvFile(e));

  // Populate status options on the add form
  if ($('new-application-status')) {
    $('new-application-status').innerHTML = renderStatusOptions($('new-application-status').value || 'drafted', { verbose: true });
  }

  // Search and filter
  $('tracker-search-input')?.addEventListener('input', async (event) => {
    trackerViewState.query = event.target.value || '';
    await renderTracker();
    showScreen('tracker');
  });
  $('tracker-scope-toggle')?.addEventListener('click', async () => {
    trackerViewState.activeOnly = !trackerViewState.activeOnly;
    await renderTracker();
    showScreen('tracker');
  });
  $('tracker-sort-select')?.addEventListener('change', async (event) => {
    trackerViewState.sortMode = event.target.value || 'smart';
    await renderTracker();
    showScreen('tracker');
  });
  $('tracker-clear-filters-btn')?.addEventListener('click', async () => {
    trackerViewState.query = '';
    // Clearing returns to the default Active view, not an unfiltered "All".
    trackerViewState.activeOnly = true;
    trackerViewState.sortMode = 'smart';
    if ($('tracker-search-input')) $('tracker-search-input').value = '';
    await renderTracker();
    showScreen('tracker');
  });

  // Export CSV
  $('export-csv-btn')?.addEventListener('click', async () => {
    const resp = await sendMessage({ type: 'GET_STATE' });
    exportCsv(resp?.applications || []);
    setTrackerScreenStatus('✅ Exported the current tracker as CSV.', 'success');
  });

  $('remove-duplicates-btn')?.addEventListener('click', () => {
    removeDuplicateTrackerEntries().catch((err) => setTrackerScreenStatus(`❌ ${err.message}`, 'error'));
  });

  // Drag & drop
  $('tracker-body')?.addEventListener('dragstart', handleTrackerDragStart);
  $('tracker-body')?.addEventListener('dragover', handleTrackerDragOver);
  $('tracker-body')?.addEventListener('drop', handleTrackerDrop);
  $('tracker-body')?.addEventListener('dragend', handleTrackerDragEnd);

  // Delegated click handlers on tracker body
  $('tracker-body')?.addEventListener('click', async (event) => {
    // Interactive score stars on the collapsed card — set the score without
    // expanding the card.
    const starEl = event.target.closest('.tracker-star[data-star]');
    if (starEl) {
      const card = starEl.closest('.tracker-card');
      const id = card?.dataset.id;
      if (id) {
        const value = Number(starEl.dataset.star) || 0;
        const resp = await sendMessage({ type: 'UPDATE_APPLICATION', payload: { id, patch: { scorecard: value ? `${value}/5` : '' } } });
        if (resp?.success && resp.entry) syncTrackerCardSummary(card, resp.entry);
      }
      return;
    }

    // Click the sentiment emoji to cycle the verdict — also without expanding.
    const sentEl = event.target.closest('[data-sentiment-cycle]');
    if (sentEl) {
      const card = sentEl.closest('.tracker-card');
      const id = card?.dataset.id;
      if (id) {
        const order = ['strong_yes', 'lean_yes', 'neutral', 'lean_no', 'no', 'research'];
        const cur = sentEl.dataset.verdict || 'neutral';
        const next = order[(order.indexOf(cur) + 1 + order.length) % order.length];
        const resp = await sendMessage({ type: 'UPDATE_APPLICATION', payload: { id, patch: { verdict: next } } });
        if (resp?.success && resp.entry) syncTrackerCardSummary(card, resp.entry);
      }
      return;
    }

    // AI summarize / clean-up on a card's description (sets the textarea without
    // auto-saving, so the original is preserved until the user clicks Save).
    const jdAiBtn = event.target.closest('.tracker-jd-ai-btn');
    if (jdAiBtn) {
      const card = jdAiBtn.closest('.tracker-card');
      const textarea = card?.querySelector('.tracker-field-description');
      if (!textarea) return;
      const mode = jdAiBtn.dataset.mode || 'summary';
      jdAiBtn.disabled = true;
      const result = await runJdTransform(textarea.value, mode, card.querySelector('.tracker-jd-ai-status'));
      jdAiBtn.disabled = false;
      if (result) textarea.value = result;
      return;
    }

    const laneToggleBtn = event.target.closest('.tracker-lane-toggle');
    if (laneToggleBtn) {
      const status = laneToggleBtn.dataset.finalStatus || '';
      toggleFinalStageGroup(status);
      await renderTracker();
      showScreen('tracker');
      return;
    }

    const finalDockToggleBtn = event.target.closest('.tracker-final-dock-toggle');
    if (finalDockToggleBtn) {
      const status = finalDockToggleBtn.dataset.finalDockToggle || '';
      toggleFinalDockLane(status);
      await renderTracker();
      showScreen('tracker');
      return;
    }

    const laneCollapseToggleBtn = event.target.closest('.tracker-lane-collapse-toggle');
    if (laneCollapseToggleBtn) {
      const key = laneCollapseToggleBtn.dataset.laneCollapseToggle || '';
      togglePrimaryLaneCollapse(key);
      await renderTracker();
      showScreen('tracker');
      return;
    }

    // Expand/collapse every card in one section at once.
    const sectionToggle = event.target.closest('.tracker-section-toggle');
    if (sectionToggle) {
      const wrap = sectionToggle.closest('.tracker-lane-subheader, .tracker-lane-header');
      const ids = [...(wrap?.querySelectorAll('.tracker-overflow-bubble[data-id]') || [])]
        .map((b) => b.dataset.id).filter(Boolean);
      setBubblesExpanded(ids, !areAllBubblesExpanded(ids));
      await renderTracker();
      showScreen('tracker');
      return;
    }

    // Clear (×) on a final-stage dock only collapses that lane's previews.
    const clearBubblesBtn = event.target.closest('[data-clear-final-bubbles="true"]');
    if (clearBubblesBtn) {
      const lane = clearBubblesBtn.closest('.tracker-lane-final');
      const ids = [...(lane?.querySelectorAll('[data-expand-card-id]') || [])]
        .map((b) => b.dataset.expandCardId).filter(Boolean);
      if (ids.length) setBubblesExpanded(ids, false);
      else clearFinalStageBubbleSelections();
      await renderTracker();
      showScreen('tracker');
      return;
    }

    // Both final-stage bubbles and primary-lane overflow bubbles expand to a
    // read-only preview card via the same selection set.
    const expandBubbleBtn = event.target.closest('[data-expand-card-id]');
    if (expandBubbleBtn) {
      const id = expandBubbleBtn.dataset.expandCardId || '';
      if (id) {
        toggleFinalStageBubbleSelection(id);
        await renderTracker();
        showScreen('tracker');
      }
      return;
    }

    // Don't intercept company title links
    if (event.target.closest('.tracker-summary-title-link')) {
      event.stopPropagation();
      return;
    }

    // Toggle expand/collapse
    const toggleBtn = event.target.closest('.tracker-card-toggle');
    if (toggleBtn) {
      const card = toggleBtn.closest('.tracker-card');
      if (card) {
        const willExpand = !card.classList.contains('expanded');
        // Only one card may be in edit mode at a time — collapse any others.
        if (willExpand) collapseAllExpandedCards(card.dataset.id);
        const expanded = card.classList.toggle('expanded');
        toggleBtn.setAttribute('aria-expanded', String(expanded));
        const id = card.dataset.id;
        if (expanded) expandedTrackerIds.add(id);
        else expandedTrackerIds.delete(id);
      }
      return;
    }

    // Interview Prep button
    const interviewPrepBtn = event.target.closest('.tracker-interview-prep-btn');
    if (interviewPrepBtn) {
      const id = interviewPrepBtn.dataset.id;
      if (id) {
        try {
          await openInterviewPrepForApplication(id);
        } catch (err) {
          setTrackerScreenStatus('❌ Could not load interview prep: ' + err.message, 'error');
        }
      }
      return;
    }

    // Delete button
    const deleteBtn = event.target.closest('.tracker-delete-btn');
    if (deleteBtn) {
      const card = deleteBtn.closest('.tracker-card');
      if (card) {
        await deleteTrackerCard(card);
      }
      return;
    }

    // Save button
    const saveBtn = event.target.closest('.tracker-save-btn');
    if (!saveBtn) return;
    const card = saveBtn.closest('.tracker-card');
    if (!card) return;
    await saveTrackerCard(card, { showMessage: true });
  });

  // Keyboard support for the expand/collapse card summary (role="button").
  $('tracker-body')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    const toggle = event.target.closest('.tracker-card-toggle');
    if (!toggle) return;
    event.preventDefault();
    toggle.click();
  });

  // Click-away: a click anywhere outside an expanded card collapses it.
  document.addEventListener('click', (event) => {
    if (!document.querySelector('#tracker-body .tracker-card.expanded')) return;
    // Ignore clicks inside an expanded card (editing) or on a toggle (the
    // delegated handler above already manages expand/collapse for those).
    if (event.target.closest('.tracker-card.expanded')) return;
    if (event.target.closest('.tracker-card-toggle')) return;
    collapseAllExpandedCards();
  });

  // Esc collapses the open card too.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!document.querySelector('#tracker-body .tracker-card.expanded')) return;
    collapseAllExpandedCards();
  });

  // Auto-save on field change/blur
  const autoSave = (event) => {
    const field = event.target.closest?.('[data-field], [data-pay-range]');
    if (!field) return;
    const card = field.closest('.tracker-card');
    if (!card) return;

    if (field.dataset.field === 'status') {
      const tone = normalizeApplicationStatus(field.value || 'drafted');
      field.dataset.statusTone = tone;
      // Capture the previous status BEFORE mutating so saveTrackerCard can
      // detect a lane change and re-render the card into its new section.
      card.dataset.prevStatus = card.dataset.status || 'drafted';
      card.dataset.status = tone;
    }

    if (field.dataset.field === 'location_select') {
      const otherInput = card.querySelector('[data-field="location_other"]');
      if (otherInput) {
        otherInput.classList.toggle('hidden', field.value !== 'other');
        if (field.value !== 'other') {
          otherInput.value = '';
        }
      }
    }

    if (field.dataset.field === 'scorecard_select') {
      const otherInput = card.querySelector('[data-field="scorecard_other"]');
      if (otherInput) {
        otherInput.classList.toggle('hidden', field.value !== 'other');
        if (field.value !== 'other') {
          otherInput.value = '';
        }
      }
    }

    const isPayField = field.matches?.('[data-pay-range]')
      || field.dataset.field === 'pay_min'
      || field.dataset.field === 'pay_max';

    if (isPayField && (event.type === 'input' || event.type === 'change')) {
      syncPayInputs(card, field, event.type);
    }

    // Re-validate pay on any interaction so the Save button reflects validity.
    const payValid = validatePayInputs(card);

    // Don't quietly persist a bad pay range — keep the highlight up and let the
    // user fix it (or hit Save, which stays blocked while invalid).
    if (isPayField && !payValid) return;

    scheduleTrackerSave(card);
  };

  $('tracker-body')?.addEventListener('input', autoSave, true);
  $('tracker-body')?.addEventListener('change', autoSave, true);
  $('tracker-body')?.addEventListener('focusout', autoSave, true);
}

// ── Expand / collapse helpers ───────────────────────────────────────────────

// ── Save / delete ───────────────────────────────────────────────────────────

// ── Add form ────────────────────────────────────────────────────────────────

function toggleTrackerAddForm(forceOpen) {
  const card = $('tracker-add-card');
  if (!card) return;

  const shouldOpen = typeof forceOpen === 'boolean'
    ? forceOpen
    : card.classList.contains('hidden');

  card.classList.toggle('hidden', !shouldOpen);
  const addBtn = $('add-application-btn');
  if (addBtn) {
    addBtn.textContent = shouldOpen ? 'Close add form' : '＋ Add manually';
  }

  if (!shouldOpen) {
    resetTrackerDraftForm();
    setTrackerAddStatus('Paste a JD or import the current page, then save.');
    return;
  }

  // Always default status to drafted when opening add form
  if ($('new-application-status')) {
    $('new-application-status').value = 'drafted';
  }
  $('new-application-company')?.focus();
}

async function importCurrentPageIntoTrackerForm() {
  toggleTrackerAddForm(true);
  setTrackerAddStatus('⏳ Importing the current page…');

  try {
    const resp = await sendToActiveTab({ type: 'GET_JOB_INFO' });
    if (!resp?.success || !resp.job) {
      throw new Error(resp?.error || 'Could not read job details from the current page.');
    }

    fillTrackerDraftForm({
      ...resp.job,
      description: resp.job.jd || '',
    });
    setTrackerAddStatus('✅ Current page details imported.', 'success');
  } catch (err) {
    setTrackerAddStatus('❌ ' + err.message, 'error');
  }
}

async function saveNewApplicationFromForm() {
  const saveBtn = $('save-new-application-btn');
  const draft = readTrackerDraftForm();

  if (!draft.company && !draft.title) {
    setTrackerAddStatus('❌ Add at least a company or role title first.', 'error');
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  setTrackerAddStatus('⏳ Saving to tracker…');

  try {
    let derived = {};
    if (draft.description) {
      const resp = await sendMessage({
        type: 'PARSE_APPLICATION_DRAFT',
        payload: { text: draft.description, draft },
      });
      derived = resp?.details || {};
    }

    const payload = {
      ...derived,
      ...draft,
      location: draft.location || derived.location || 'Unknown',
      employment_type: draft.employment_type || derived.employment_type || 'Full-time',
      remote: draft.remote || derived.remote || false,
      salary_range: draft.salary_range || derived.salary_range || '',
      jd_snippet: draft.description.slice(0, 300),
      answers_generated: false,
      fill_report: null,
    };

    const resp = await sendMessage({ type: 'LOG_APPLICATION', payload });
    if (!resp?.success) {
      throw new Error(resp?.error || 'Could not add that tracker entry.');
    }

    resetTrackerDraftForm();
    toggleTrackerAddForm(false);
    await renderTracker();
    await loadMainScreen({ showMain: false });
    showScreen('tracker');
    setStatus('fill-status', '✅ Application added to the tracker.', 'success');
  } catch (err) {
    setTrackerAddStatus('❌ ' + err.message, 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

// ── Card field helpers ──────────────────────────────────────────────────────
