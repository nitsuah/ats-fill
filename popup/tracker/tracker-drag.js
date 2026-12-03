// tracker-drag.js
// Drag and drop between tracker lanes, moved from tracker-handlers.js.

import { $, sendMessage } from '../../lib/utils.js';
import { normalizeApplicationStatus } from '../../lib/tracker.js';
import { trackerDragState } from './tracker-state.js';
import { renderTracker } from './tracker-ui.js';
import { getTrackingStatusMeta } from './tracker-meta.js';
import { showScreen } from '../ux/navigation.js';
import { setTrackerScreenStatus, loadMainScreen } from './tracker-screen.js';

// ── Drag & drop ─────────────────────────────────────────────────────────────

export function handleTrackerDragStart(event) {
  // Bubbles and the card grabber handle both move an application between lanes.
  const handle = event.target.closest('.tracker-overflow-bubble[draggable="true"], .tracker-final-bubble[draggable="true"], .tracker-card-grabber[draggable="true"]');
  if (handle) {
    trackerDragState.id = handle.dataset.id || '';
    trackerDragState.status = normalizeApplicationStatus(handle.dataset.status || 'drafted');
    trackerDragState.kind = 'bubble';
    handle.classList.add('dragging');
    handle.closest('.tracker-card')?.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', trackerDragState.id);
    }
    return;
  }

  const card = event.target.closest('.tracker-card');
  if (!card) return;
  if (card.classList.contains('expanded') || card.getAttribute('draggable') === 'false') {
    event.preventDefault();
    return;
  }

  trackerDragState.id = card.dataset.id || '';
  trackerDragState.status = card.dataset.status || 'drafted';
  trackerDragState.kind = 'card';
  card.classList.add('dragging');

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', trackerDragState.id);
  }
}

export function handleTrackerDragOver(event) {
  // Bubble / card-grabber moves: highlight the destination lane.
  if (trackerDragState.kind === 'bubble') {
    const dropZone = event.target.closest('[data-status-target]');
    if (!dropZone) return;
    event.preventDefault();
    document.querySelectorAll('.drag-target').forEach((el) => el.classList.remove('drag-target'));
    dropZone.classList.add('drag-target');
    return;
  }

  const dragging = $('tracker-body')?.querySelector('.tracker-card.dragging');
  const container = event.target.closest('.tracker-lane-cards');
  const finalLane = event.target.closest('.tracker-lane-final[data-status-target]');
  if (!dragging || (!container && !finalLane)) return;

  event.preventDefault();
  document.querySelectorAll('.tracker-lane-cards.drag-target').forEach((el) => el.classList.remove('drag-target'));
  document.querySelectorAll('.tracker-lane-final.drag-target').forEach((el) => el.classList.remove('drag-target'));

  if (finalLane && !container) {
    finalLane.classList.add('drag-target');
    return;
  }

  container.classList.add('drag-target');

  const afterElement = getTrackerDragAfterElement(container, event.clientY);
  if (!afterElement) {
    container.appendChild(dragging);
  } else if (afterElement !== dragging) {
    container.insertBefore(dragging, afterElement);
  }
}

export async function handleTrackerDrop(event) {
  // Bubble / card-grabber drop → change the application's status to the lane.
  if (trackerDragState.kind === 'bubble') {
    const dropZone = event.target.closest('[data-status-target]');
    if (!dropZone) {
      clearTrackerDragState();
      return;
    }
    event.preventDefault();
    const movedId = trackerDragState.id;
    const destinationStatus = normalizeApplicationStatus(dropZone.dataset.statusTarget || trackerDragState.status || 'drafted');

    try {
      if (movedId && destinationStatus !== trackerDragState.status) {
        const resp = await sendMessage({
          type: 'UPDATE_APPLICATION',
          payload: { id: movedId, patch: { status: destinationStatus } },
        });
        if (!resp?.success) {
          throw new Error(resp?.error || 'Could not move that card.');
        }
        await renderTracker();
        await loadMainScreen({ showMain: false });
        showScreen('tracker');
        const movedStatusMeta = getTrackingStatusMeta(destinationStatus);
        setTrackerScreenStatus(`✅ Moved card to ${movedStatusMeta.label} — ${movedStatusMeta.optionHint}.`, 'success');
      }
    } catch (err) {
      setTrackerScreenStatus('❌ ' + err.message, 'error');
    } finally {
      clearTrackerDragState();
    }
    return;
  }

  const dragging = $('tracker-body')?.querySelector('.tracker-card.dragging');
  const container = event.target.closest('.tracker-lane-cards');
  const finalLane = event.target.closest('.tracker-lane-final[data-status-target]');
  if (!dragging || (!container && !finalLane)) return;

  event.preventDefault();
  const movedId = trackerDragState.id;
  const destinationStatus = (container?.dataset?.statusTarget || finalLane?.dataset?.statusTarget || dragging.dataset.status || 'drafted');

  try {
    if (finalLane && !container) {
      const resp = await sendMessage({
        type: 'UPDATE_APPLICATION',
        payload: {
          id: movedId,
          patch: { status: destinationStatus },
        },
      });
      if (!resp?.success) {
        throw new Error(resp?.error || 'Could not move card to that lane.');
      }
      await renderTracker();
      await loadMainScreen({ showMain: false });
      showScreen('tracker');
      const movedStatusMeta = getTrackingStatusMeta(destinationStatus);
      setTrackerScreenStatus(`✅ Moved card to ${movedStatusMeta.label} — ${movedStatusMeta.optionHint}.`, 'success');
      return;
    }

    await persistTrackerBoardOrder(movedId, destinationStatus);
  } catch (err) {
    setTrackerScreenStatus('❌ ' + err.message, 'error');
  } finally {
    clearTrackerDragState();
  }
}

export function handleTrackerDragEnd() {
  clearTrackerDragState();
}

function clearTrackerDragState() {
  trackerDragState.id = '';
  trackerDragState.status = '';
  trackerDragState.kind = '';
  document.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
  document.querySelectorAll('.drag-target').forEach((el) => el.classList.remove('drag-target'));
}

function getTrackerDragAfterElement(container, y) {
  const draggableCards = [...container.querySelectorAll('.tracker-card:not(.dragging)')];
  return draggableCards.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) {
      return { offset, element: child };
    }
    return closest;
  }, { offset: Number.NEGATIVE_INFINITY, element: null }).element;
}

async function persistTrackerBoardOrder(movedId, destinationStatus) {
  const containers = [...document.querySelectorAll('#tracker-body .tracker-lane-cards')];
  const updates = [];
  let sortOrder = 0;

  for (const container of containers) {
    const status = container.dataset.statusTarget || 'drafted';
    const cards = container.querySelectorAll('.tracker-card');
    for (const card of cards) {
      const id = card.dataset.id;
      if (!id) continue;
      const cardStatus = id === movedId ? destinationStatus : status;
      updates.push({ id, status: cardStatus, sort_order: sortOrder });
      sortOrder++;
    }
  }

  if (!updates.length) return;

  setTrackerScreenStatus('⏳ Updating board order…');
  const resp = await sendMessage({
    type: 'REORDER_APPLICATIONS',
    payload: { updates },
  });

  if (!resp?.success) {
    throw new Error(resp?.error || 'Could not reorder the tracker board.');
  }

  await renderTracker();
  await loadMainScreen({ showMain: false });
  showScreen('tracker');

  const movedStatusMeta = getTrackingStatusMeta(destinationStatus);
  setTrackerScreenStatus(
    movedId
      ? `✅ Moved card to ${movedStatusMeta.label} — ${movedStatusMeta.optionHint}.`
      : '✅ Tracker board order updated.',
    'success'
  );
}
