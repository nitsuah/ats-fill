// tracker-ui.js
// Tracker board rendering: lanes, bubbles, sorting, filtering

import { $, esc, escAttr, sendMessage } from '../../lib/utils.js';
import { normalizeApplicationStatus } from '../../lib/tracker.js';
import { trackerViewState } from './tracker-state.js';
import { renderTrackerCard, syncTrackerCardSummary } from './tracker-card.js';

export { renderTrackerCard, syncTrackerCardSummary };

const selectedFinalStageBubbleIds = new Set();

// Re-export filterTrackerApplications from lib
export { filterApplicationsForQuery as filterTrackerApplications } from '../../lib/tracker.js';

// ── Sorting ─────────────────────────────────────────────────────────────────

function payRankValue(app) {
  // Rank by the top of the band, falling back to the floor.
  const max = Number(app?.pay_max) || 0;
  const min = Number(app?.pay_min) || 0;
  return Math.max(max, min);
}

export function sortTrackerApplications(applications = []) {
  const list = [...(applications || [])];
  const mode = trackerViewState.sortMode || 'smart';

  if (mode === 'pay_desc') {
    return list.sort((a, b) => payRankValue(b) - payRankValue(a)
      || parseSortableDateTime(b?.updated_at) - parseSortableDateTime(a?.updated_at));
  }
  if (mode === 'submitted_desc') {
    return list.sort((a, b) => parseSortableDate(b?.date) - parseSortableDate(a?.date)
      || parseSortableDateTime(b?.updated_at) - parseSortableDateTime(a?.updated_at));
  }
  if (mode === 'updated_desc') {
    return list.sort((a, b) => parseSortableDateTime(b?.updated_at) - parseSortableDateTime(a?.updated_at));
  }

  // 'smart' (default): recency of submission, then last update, then manual order.
  return list.sort((a, b) => {
    const aDate = parseSortableDate(a?.date);
    const bDate = parseSortableDate(b?.date);
    if (aDate !== bDate) {
      return bDate - aDate;
    }

    const aUpdated = parseSortableDateTime(a?.updated_at);
    const bUpdated = parseSortableDateTime(b?.updated_at);
    if (aUpdated !== bUpdated) {
      return bUpdated - aUpdated;
    }

    const aOrder = Number(a?.sort_order);
    const bOrder = Number(b?.sort_order);
    const hasA = Number.isFinite(aOrder);
    const hasB = Number.isFinite(bOrder);
    if (hasA || hasB) {
      return (hasB ? bOrder : Number.NEGATIVE_INFINITY) - (hasA ? aOrder : Number.NEGATIVE_INFINITY);
    }

    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
}

function parseSortableDate(value) {
  const text = String(value || '').trim();
  if (!text) return 0;
  const ms = Date.parse(`${text}T00:00:00`);
  return Number.isFinite(ms) ? ms : 0;
}

function parseSortableDateTime(value) {
  const ms = Date.parse(String(value || ''));
  return Number.isFinite(ms) ? ms : 0;
}

// ── Filter UI sync ──────────────────────────────────────────────────────────

export function hasActiveTrackerFilters() {
  return !!String(trackerViewState.query || '').trim() || trackerViewState.activeOnly;
}

export function syncTrackerFilterUi() {
  const toggle = $('tracker-scope-toggle');
  if (!toggle) return;

  toggle.textContent = trackerViewState.activeOnly ? 'Active' : 'All';
  toggle.classList.toggle('is-active', trackerViewState.activeOnly);
  toggle.setAttribute('aria-pressed', String(trackerViewState.activeOnly));
  toggle.title = trackerViewState.activeOnly
    ? 'Showing only active pipeline items.'
    : 'Showing every tracked application.';
}

export function syncTrackerSortUi() {
  const select = $('tracker-sort-select');
  if (!select) return;
  select.value = trackerViewState.sortMode || 'smart';
}

// ── Lane count ──────────────────────────────────────────────────────────────

export function getTrackerLaneCount(applications, lane) {
  if (Array.isArray(lane.groups)) {
    return lane.groups.reduce((sum, group) => {
      return sum + applications.filter((app) => group.statuses.includes(normalizeApplicationStatus(app.status))).length;
    }, 0);
  }
  return applications.filter((app) => lane.statuses.includes(normalizeApplicationStatus(app.status))).length;
}

// ── Render tracker board ────────────────────────────────────────────────────

const expandedFinalStages = {
  rejected: false,
  retired: false,
};
const finalDockExpanded = {
  rejected: false,
  retired: false,
};

// On first open this session, the first few items of each active section are
// expanded into cards by default. After that we respect whatever the user has
// since collapsed/expanded.
let bubbleDefaultsSeeded = false;
const DEFAULT_EXPANDED_PER_SECTION = 3;
const PRIMARY_SECTION_STATUS_GROUPS = [
  ['drafted', 'filled'],
  ['pending'],
  ['submitted'],
  ['interview'],
  ['offer'],
];

function seedDefaultExpandedBubbles(apps = []) {
  for (const statuses of PRIMARY_SECTION_STATUS_GROUPS) {
    apps
      .filter((app) => statuses.includes(normalizeApplicationStatus(app.status)))
      .slice(0, DEFAULT_EXPANDED_PER_SECTION)
      .forEach((app) => {
        const id = String(app.id || '');
        if (id) selectedFinalStageBubbleIds.add(id);
      });
  }
}

export function toggleFinalStageGroup(status) {
  const normalized = normalizeApplicationStatus(status);
  if (!Object.prototype.hasOwnProperty.call(expandedFinalStages, normalized)) return;
  expandedFinalStages[normalized] = !expandedFinalStages[normalized];
}

export function selectFinalStageBubble(id) {
  const value = String(id || '').trim();
  if (!value) return;
  selectedFinalStageBubbleIds.add(value);
}

export function toggleFinalStageBubbleSelection(id) {
  const value = String(id || '').trim();
  if (!value) return;
  if (selectedFinalStageBubbleIds.has(value)) {
    selectedFinalStageBubbleIds.delete(value);
    return;
  }
  selectedFinalStageBubbleIds.add(value);
}

export function clearFinalStageBubbleSelections() {
  selectedFinalStageBubbleIds.clear();
}

export function setBubblesExpanded(ids = [], expanded = true) {
  ids.forEach((id) => {
    const value = String(id || '').trim();
    if (!value) return;
    if (expanded) selectedFinalStageBubbleIds.add(value);
    else selectedFinalStageBubbleIds.delete(value);
  });
}

export function areAllBubblesExpanded(ids = []) {
  const list = ids.map((id) => String(id || '').trim()).filter(Boolean);
  return list.length > 0 && list.every((id) => selectedFinalStageBubbleIds.has(id));
}

export function toggleFinalDockLane(status) {
  const normalized = normalizeApplicationStatus(status);
  if (!Object.prototype.hasOwnProperty.call(finalDockExpanded, normalized)) return;
  finalDockExpanded[normalized] = !finalDockExpanded[normalized];
}

// Primary lane (Drafts / Submitted / Later stages) collapse state. Unlike the
// final-stage dock above, these default to expanded and only start collapsed
// when a lane is empty at first render — see seedPrimaryLaneDefaults().
const primaryLaneExpanded = {};
let primaryLaneSeeded = false;

function seedPrimaryLaneDefaults(applications, lanes) {
  lanes.forEach((lane) => {
    primaryLaneExpanded[lane.key] = getTrackerLaneCount(applications, lane) > 0;
  });
}

export function togglePrimaryLaneCollapse(key) {
  if (!(key in primaryLaneExpanded)) return;
  primaryLaneExpanded[key] = !primaryLaneExpanded[key];
}

function isPrimaryLaneExpanded(key) {
  return primaryLaneExpanded[key] !== false;
}

export async function renderTracker() {
  const previousInline = $('tracker-status-inline');
  const previousInlineText = previousInline?.textContent || '';
  const previousInlineClass = previousInline?.className || 'tracker-status-inline';

  const resp = await sendMessage({ type: 'GET_STATE' });
  const apps = sortTrackerApplications(resp?.applications || []);

  const { filterApplicationsForQuery } = await import('../../lib/tracker.js');
  const filteredApps = filterApplicationsForQuery(apps, trackerViewState.query, { activeOnly: trackerViewState.activeOnly });

  if (!bubbleDefaultsSeeded) {
    seedDefaultExpandedBubbles(filteredApps);
    bubbleDefaultsSeeded = true;
  }

  const tbody = $('tracker-body');
  if (!tbody) return;
  tbody.innerHTML = '';
  applyTrackerSummary(apps);

  if ($('tracker-search-input') && $('tracker-search-input').value !== trackerViewState.query) {
    $('tracker-search-input').value = trackerViewState.query;
  }
  syncTrackerFilterUi();
  syncTrackerSortUi();

  if (filteredApps.length === 0) {
    const emptyEl = $('tracker-empty');
    if (emptyEl) {
      emptyEl.textContent = hasActiveTrackerFilters()
        ? 'No tracked applications match the current filters.'
        : 'No applications tracked yet.';
      emptyEl.classList.remove('hidden');
    }
    return;
  }
  $('tracker-empty')?.classList.add('hidden');

  const lanes = [
    {
      key: 'early',
      label: 'Drafts',
      groups: [
        { key: 'drafted', label: 'Drafted', statuses: ['drafted', 'filled'] },
        { key: 'pending', label: 'Pending', statuses: ['pending'] },
      ],
    },
    { key: 'submitted', label: 'Submitted', statuses: ['submitted'] },
    {
      key: 'later',
      label: 'Later stages',
      groups: [
        { key: 'interview', label: 'Interview', statuses: ['interview'] },
        { key: 'offer', label: 'Offer', statuses: ['offer'] },
      ],
    },
    { key: 'rejected', label: 'Rejected', statuses: ['rejected'], finalStage: true },
    { key: 'retired', label: 'Retired', statuses: ['retired'], finalStage: true },
  ];

  const primaryLanes = lanes.filter((lane) => !lane.finalStage);
  const finalLanes = lanes.filter((lane) => lane.finalStage);

  if (!primaryLaneSeeded) {
    seedPrimaryLaneDefaults(filteredApps, primaryLanes);
    primaryLaneSeeded = true;
  }

  tbody.innerHTML = `
    <div class="tracker-list-main">${primaryLanes.map((lane) => renderTrackerLane(filteredApps, lane)).join('')}</div>
    <div id="tracker-status-inline" class="tracker-status-inline tracker-status-inline-docked" role="status" aria-live="polite"></div>
    <div class="tracker-list-final-dock">${finalLanes.map((lane) => renderTrackerLane(filteredApps, lane)).join('')}</div>
  `;

  const inline = $('tracker-status-inline');
  if (inline) {
    inline.textContent = previousInlineText;
    const hasState = /\bsuccess\b|\berror\b/.test(previousInlineClass);
    inline.className = `tracker-status-inline tracker-status-inline-docked${hasState && /\bsuccess\b/.test(previousInlineClass) ? ' success' : ''}${hasState && /\berror\b/.test(previousInlineClass) ? ' error' : ''}`;
  }
}

function applyTrackerSummary(apps = []) {
  const total = apps.length;
  const active = apps.filter((a) => !['rejected', 'retired'].includes(normalizeApplicationStatus(a.status))).length;

  if ($('stat-total')) $('stat-total').textContent = total;
  if ($('stat-applied')) $('stat-applied').textContent = apps.filter(a => normalizeApplicationStatus(a.status) === 'submitted').length;
  if ($('stat-pending')) $('stat-pending').textContent = active;
  if ($('header-tracker-count')) {
    $('header-tracker-count').textContent = `${active} / ${total} active`;
  }
  if ($('header-tracker-btn')) {
    $('header-tracker-btn').title = `${active} of ${total} tracked applications still active. Open tracker workspace.`;
  }
}

// ── Render lane ─────────────────────────────────────────────────────────────

export function renderTrackerLane(applications, lane) {
  if (Array.isArray(lane.groups)) {
    const laneOpen = isPrimaryLaneExpanded(lane.key);
    const sections = lane.groups.map((group) => {
      const laneApps = applications.filter((app) => group.statuses.includes(normalizeApplicationStatus(app.status)));
      const statusTone = group.statuses[0] || group.key;
      const bubbles = renderSectionBubbles(laneApps, statusTone);
      // The column-level collapse toggle hides expanded card previews (not
      // the bubble row itself, so drag/drop targets stay visible either way).
      const expanded = laneOpen ? renderSectionExpandedCards(laneApps) : '';
      return `
        <div class="tracker-lane-group" data-status-target="${escAttr(group.statuses[0])}">
          <div class="tracker-lane-subheader">
            <span class="tracker-lane-subtitle">${group.label}</span>
            <div class="tracker-lane-inline-bubbles">${bubbles}</div>
            ${renderSectionToggle(laneApps)}
            <span class="tracker-lane-count">${laneApps.length}</span>
          </div>
          <div class="tracker-lane-cards" data-status-target="${escAttr(group.statuses[0])}">${expanded}</div>
        </div>
      `;
    }).join('');

    const total = getTrackerLaneCount(applications, lane);

    return `
      <section class="tracker-lane tracker-lane-stacked${laneOpen ? '' : ' is-collapsed'}">
        <div class="tracker-lane-header">
          <span class="tracker-lane-title">${lane.label}</span>
          <div class="tracker-lane-header-actions">
            <span class="tracker-lane-count">${total}</span>
            <button class="btn btn-ghost btn-xs tracker-lane-collapse-toggle" data-lane-collapse-toggle="${escAttr(lane.key)}" type="button">${laneOpen ? 'Collapse' : 'Expand'}</button>
          </div>
        </div>
        ${sections}
      </section>
    `;
  }

  const laneApps = applications.filter((app) => lane.statuses.includes(normalizeApplicationStatus(app.status)));
  const isFinalStageLane = lane.finalStage === true;
  if (isFinalStageLane) {
    const laneStatus = lane.statuses[0] || lane.key;
    const isExpandedDock = !!finalDockExpanded[laneStatus];
    const bubbles = laneApps.length
      ? laneApps.map((app) => renderFinalStageBubble(app)).join('') + renderFinalStageClearBubble()
      : '<p class="empty-msg tracker-lane-empty">Nothing here yet.</p>';

    const expandedCards = laneApps.filter((app) => selectedFinalStageBubbleIds.has(String(app.id || '')));
    const expandedMarkup = expandedCards.length
      ? `<div class="tracker-final-expanded">${expandedCards.map((app) => renderTrackerCard(app)).join('')}</div>`
      : '';

    const hint = laneApps.length && isExpandedDock
      ? `<p class="tracker-final-hint">${expandedCards.length ? 'Select more bubbles to stack preview cards, or use Clear to reset.' : 'Click a bubble to open a read-only card preview.'}</p>`
      : '';

    return `
      <section class="tracker-lane tracker-lane-final tracker-lane-final-dock${isExpandedDock ? '' : ' is-collapsed'}" data-status-target="${escAttr(lane.statuses[0])}">
        <div class="tracker-lane-header">
          <span class="tracker-lane-title">${lane.label}</span>
          <div class="tracker-lane-header-actions">
            <span class="tracker-lane-count">${laneApps.length}</span>
            <button class="btn btn-ghost btn-xs tracker-final-dock-toggle" data-final-dock-toggle="${escAttr(laneStatus)}" type="button">${isExpandedDock ? 'Collapse' : 'Expand'}</button>
          </div>
        </div>
        <div class="tracker-final-bubble-list">${bubbles}</div>
        ${hint}
        ${isExpandedDock ? expandedMarkup : ''}
      </section>
    `;
  }
  const laneOpen = isPrimaryLaneExpanded(lane.key);
  const statusTone = lane.statuses[0] || lane.key;
  const bubbles = renderSectionBubbles(laneApps, statusTone);
  const expanded = laneOpen ? renderSectionExpandedCards(laneApps) : '';

  return `
    <section class="tracker-lane${isFinalStageLane ? ` tracker-lane-final tracker-lane-final-${escAttr(statusTone)}` : ''}${laneOpen ? '' : ' is-collapsed'}" data-status-target="${escAttr(lane.statuses[0])}">
      <div class="tracker-lane-header">
        <span class="tracker-lane-title">${lane.label}</span>
        <div class="tracker-lane-inline-bubbles">${bubbles}</div>
        ${renderSectionToggle(laneApps)}
        <span class="tracker-lane-count">${laneApps.length}</span>
        <button class="btn btn-ghost btn-xs tracker-lane-collapse-toggle" data-lane-collapse-toggle="${escAttr(lane.key)}" type="button">${laneOpen ? 'Collapse' : 'Expand'}</button>
      </div>
      <div class="tracker-lane-cards" data-status-target="${escAttr(lane.statuses[0])}">${expanded}</div>
    </section>
  `;
}

// Contracted, draggable bubbles for a section (shown inline with the subtitle).
function renderSectionBubbles(apps = [], statusTone = '') {
  if (!apps.length) return '';
  return apps.map((app) => renderOverflowBubble(app, statusTone)).join('');
}

// +/× toggle that expands or collapses every card in a section at once.
function renderSectionToggle(apps = []) {
  if (!apps.length) return '';
  const allOpen = areAllBubblesExpanded(apps.map((app) => app.id));
  return `<button class="tracker-section-toggle" type="button" title="${allOpen ? 'Collapse all in this section' : 'Expand all in this section'}" aria-label="${allOpen ? 'Collapse all' : 'Expand all'}">${allOpen ? '×' : '+'}</button>`;
}

// Expanded preview cards for whichever bubbles in this section are selected.
function renderSectionExpandedCards(apps = []) {
  const expandedCards = apps.filter((app) => selectedFinalStageBubbleIds.has(String(app.id || '')));
  if (!expandedCards.length) return '';
  return `<div class="tracker-overflow-expanded">${expandedCards.map((app) => renderTrackerCard(app)).join('')}</div>`;
}

function renderOverflowBubble(app, statusTone = '') {
  const initial = getCompanyInitial(app.company);
  const isExpanded = selectedFinalStageBubbleIds.has(String(app.id || ''));
  const normalizedStatus = normalizeApplicationStatus(app.status);
  const title = `${String(app.company || 'Unknown company')} — ${String(app.title || 'Untitled role')}`;
  return `<button class="tracker-overflow-bubble${isExpanded ? ' is-expanded' : ''}" draggable="true" data-id="${escAttr(app.id)}" data-status="${escAttr(normalizedStatus)}" data-expand-card-id="${escAttr(app.id)}" data-status-tone="${escAttr(statusTone)}" title="${escAttr(title)}" aria-label="Toggle preview for ${escAttr(title)}" aria-pressed="${isExpanded ? 'true' : 'false'}" type="button">${esc(initial)}</button>`;
}

function renderFinalStageBubble(app) {
  const initial = getCompanyInitial(app.company);
  const isExpanded = selectedFinalStageBubbleIds.has(String(app.id || ''));
  const normalizedStatus = normalizeApplicationStatus(app.status);
  const title = `${String(app.company || 'Unknown company')} — ${String(app.title || 'Untitled role')}`;
  return `<button class="tracker-final-bubble${isExpanded ? ' is-expanded' : ''}" draggable="true" data-id="${escAttr(app.id)}" data-status="${escAttr(normalizedStatus)}" data-expand-card-id="${escAttr(app.id)}" title="${escAttr(title)}" aria-pressed="${isExpanded ? 'true' : 'false'}" type="button">${esc(initial)}</button>`;
}

function renderFinalStageClearBubble() {
  const hasSelections = selectedFinalStageBubbleIds.size > 0;
  return `<button class="tracker-final-bubble tracker-final-bubble-clear${hasSelections ? ' is-active' : ''}" data-clear-final-bubbles="true" title="Clear all expanded bubble previews" aria-label="Clear all bubble selections" type="button">×</button>`;
}

function getCompanyInitial(company = '') {
  const text = String(company || '').trim();
  if (!text) return '?';
  const first = text.match(/[A-Za-z0-9]/);
  return first ? first[0].toUpperCase() : '?';
}
