// tracker-card.js
// Tracker card markup and live summary sync, moved from tracker-ui.js.

import { esc, escAttr, formatDate, formatDateInput, formatSavedTimestamp, renderStatusOptions, renderEmploymentTypeOptions } from '../../lib/utils.js';
import { normalizeApplicationStatus } from '../../lib/tracker.js';
import { expandedTrackerIds } from './tracker-state.js';
import {
  formatPayDisplay,
  getEmploymentIndicator,
  getLocationIndicator,
  getLocationUiState,
  getRemoteIndicator,
  getScoreDisplay,
  getScorecardUiState,
  getStarCount,
  getVerdictEmoji,
  getVerdictLabel,
  renderLocationOptions,
  renderScorecardOptions,
  renderVerdictOptions,
  resolvePayBand,
} from './tracker-card-fields.js';

// ── Render card ─────────────────────────────────────────────────────────────

export function renderTrackerCard(app) {
  const expanded = expandedTrackerIds.has(app.id);
  const summaryToggleClass = ' tracker-card-toggle';
  const summaryRole = ' role="button" tabindex="0"';
  const normalizedStatus = normalizeApplicationStatus(app.status);
  // Drafts/pending show only the Updated date; everything else shows Submitted.
  const showUpdatedOnly = ['drafted', 'filled', 'pending'].includes(normalizedStatus);
  const pay = resolvePayBand(app);
  const locationUi = getLocationUiState(app.location);
  const scoreUi = getScorecardUiState(app.scorecard);
  const companyLabel = app.url
    ? `<a class="tracker-summary-title-link" href="${escAttr(app.url)}" target="_blank" rel="noopener">${esc(app.company || 'Unknown company')}</a>`
    : esc(app.company || 'Unknown company');

  return `
    <div class="tracker-card${expanded ? ' expanded' : ''}" draggable="false" data-id="${escAttr(app.id)}" data-status="${escAttr(normalizedStatus)}" data-sort-order="${escAttr(String(app.sort_order ?? ''))}">
      <div class="tracker-card-grabber" draggable="true" data-id="${escAttr(app.id)}" data-status="${escAttr(normalizedStatus)}" title="Drag to move between lanes" aria-label="Drag to move this card">⠿</div>
      <div class="tracker-card-header">
        <div class="tracker-card-summary${summaryToggleClass}"${summaryRole} aria-expanded="${expanded ? 'true' : 'false'}">
          <div class="tracker-summary-copy">
            <div class="tracker-summary-title">${companyLabel}</div>
            <div class="tracker-summary-role">${esc(app.title || 'Untitled role')}</div>
            <div class="tracker-summary-details">${renderCardSummaryDetailsInner(app)}</div>
          </div>
        </div>
        <div class="tracker-card-tools tracker-card-tools-right">
          <select class="tracker-status-select" data-field="status" data-status-tone="${escAttr(normalizedStatus)}" aria-label="Update application status">
            ${renderStatusOptions(app.status)}
          </select>
          <div class="tracker-card-meta-row tracker-card-meta-submitted${showUpdatedOnly ? ' hidden' : ''}">
            <span class="tracker-card-date-label">Submitted:</span>
            <span class="tracker-card-date tracker-card-submitted">${esc(formatDate(app.date) || '—')}</span>
          </div>
          <div class="tracker-card-meta-row tracker-card-meta-updated${showUpdatedOnly ? '' : ' hidden'}">
            <span class="tracker-card-date-label">Updated:</span>
            <span class="tracker-card-date tracker-card-updated">${esc(formatSavedTimestamp(app.updated_at) || '—')}</span>
          </div>
        </div>
      </div>
      <div class="tracker-card-details">
        <div class="tracker-card-fields">
          <div class="tracker-card-groups-grid">
            <div class="tracker-context-box">
              <div class="tracker-context-headline">
                <label class="tracker-field-label">
                  <span>Company</span>
                  <input class="tracker-field-company" data-field="company" type="text" value="${escAttr(app.company || '')}" placeholder="Company name" />
                </label>
                <label class="tracker-field-label">
                  <span>Role</span>
                  <input class="tracker-field-title" data-field="title" type="text" value="${escAttr(app.title || '')}" placeholder="Role title" />
                </label>
              </div>
              <div class="location-editor tracker-field-location">
                <select data-field="location_select" class="tracker-location-select" aria-label="Location">
                  ${renderLocationOptions(locationUi.selectValue)}
                </select>
                <input data-field="location_other" type="text" class="tracker-location-other${locationUi.selectValue === 'other' ? '' : ' hidden'}" value="${escAttr(locationUi.otherText)}" placeholder="Custom location" />
              </div>
              <div class="inline-fields compact-fields tracker-field-employment">
                <select data-field="employment_type">
                  ${renderEmploymentTypeOptions(app.employment_type)}
                </select>
                <label class="checkbox-row" style="margin-top:0">
                  <input data-field="remote" type="checkbox" ${app.remote ? 'checked' : ''} />
                  Remote
                </label>
              </div>
            </div>

            <div class="pay-editor tracker-score-pay">
              <div class="pay-editor-row">
                <div class="pay-editor-top">
                  <label class="pay-label">Pay min</label>
                  <input data-field="pay_min" type="number" min="0" step="1000" inputmode="numeric" value="${escAttr(String(pay.min || ''))}" placeholder="0" />
                </div>
                <input type="range" class="pay-slider" data-pay-range="min" min="0" max="500000" step="5000" value="${escAttr(String(Math.min(500000, pay.min || 0)))}" aria-label="Pay min slider" />
              </div>
              <div class="pay-editor-row">
                <div class="pay-editor-top">
                  <label class="pay-label">Pay max</label>
                  <input data-field="pay_max" type="number" min="0" step="1000" inputmode="numeric" value="${escAttr(String(pay.max || ''))}" placeholder="0" />
                </div>
                <input type="range" class="pay-slider" data-pay-range="max" min="0" max="500000" step="5000" value="${escAttr(String(Math.min(500000, pay.max || Math.max(pay.min || 0, 0))))}" aria-label="Pay max slider" />
              </div>
              <p class="pay-warning hidden" role="alert"></p>
            </div>

            <div class="tracker-score-verdict">
              <label class="tracker-field-label">
                <span>Sentiment</span>
                <select data-field="verdict" aria-label="Interest verdict">
                  ${renderVerdictOptions(app.verdict)}
                </select>
              </label>
              <label class="tracker-field-label">
                <span>Scorecard</span>
                <div class="tracker-scorecard-editor">
                  <select data-field="scorecard_select" aria-label="Scorecard stars">
                    ${renderScorecardOptions(scoreUi.selectValue)}
                  </select>
                  <input data-field="scorecard_other" type="text" class="tracker-scorecard-other${scoreUi.selectValue === 'other' ? '' : ' hidden'}" value="${escAttr(scoreUi.otherText)}" placeholder="Custom score text" />
                </div>
              </label>
              <label class="tracker-field-label">
                <span>Job URL</span>
                <input class="tracker-field-url" data-field="url" type="url" value="${escAttr(app.url || '')}" placeholder="Job URL" />
              </label>
            </div>

            <div class="tracker-date-box">
              <label class="tracker-date-editor-label">
                <span>Submitted date</span>
                <input class="tracker-card-date-input" data-field="date" type="date" value="${escAttr(app.date ? formatDateInput(app.date) : '')}" aria-label="Edit submission date" />
              </label>
              <label class="tracker-date-editor-label">
                <span>Last updated</span>
                <input type="text" value="${escAttr(formatSavedTimestamp(app.updated_at) || '—')}" readonly />
              </label>
            </div>
          </div>

          <div class="jd-ai-toolbar">
            <button class="btn btn-ghost btn-xs jd-ai-btn tracker-jd-ai-btn" type="button" data-mode="summary" title="Summarize this description into key points">Summarize</button>
            <button class="btn btn-ghost btn-xs jd-ai-btn tracker-jd-ai-btn" type="button" data-mode="cleanup" title="Strip boilerplate / noise from this description">Clean up</button>
            <span class="jd-ai-status helper-text tracker-jd-ai-status"></span>
          </div>
          <textarea class="tracker-field-description" data-field="description" rows="4" placeholder="Stored job description / notes">${esc(app.description || app.jd_snippet || '')}</textarea>
        </div>
        <div class="tracker-card-actions">
          <span class="tracker-save-state">Auto-save on blur</span>
          <div class="tracker-card-action-buttons">
            <button class="btn btn-ghost btn-sm tracker-interview-prep-btn" data-id="${escAttr(app.id)}" title="Open interview prep for this application">Interview prep</button>
            <button class="btn btn-ghost btn-sm tracker-delete-btn" data-id="${escAttr(app.id)}">Delete</button>
            <button class="btn btn-secondary btn-sm tracker-save-btn" data-id="${escAttr(app.id)}">Save</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ── Card summary sync ───────────────────────────────────────────────────────

export function syncTrackerCardSummary(card, patch = {}) {
  if (!card) return;

  const company = patch.company || 'Unknown company';
  const title = patch.title || 'Untitled role';
  const summaryMeta = [
    patch.location || 'Unknown',
    patch.employment_type || 'Full-time',
    patch.remote ? 'Remote' : 'On-site',
  ].filter(Boolean).join(' · ');
  const summaryNote = getVerdictLabel(patch.verdict) || patch.scorecard || (patch.description ? 'Description cached' : 'Click to edit');

  const statusSelect = card.querySelector('.tracker-card-header .tracker-status-select');
  if (statusSelect) {
    statusSelect.value = normalizeApplicationStatus(patch.status);
    statusSelect.dataset.statusTone = normalizeApplicationStatus(patch.status);
  }

  const titleEl = card.querySelector('.tracker-summary-title');
  if (titleEl) {
    if (String(patch.url || '').trim()) {
      titleEl.innerHTML = `<a class="tracker-summary-title-link" href="${escAttr(String(patch.url || '').trim())}" target="_blank" rel="noopener">${esc(company)}</a>`;
    } else {
      titleEl.textContent = company;
    }
  }
  const roleEl = card.querySelector('.tracker-summary-role');
  if (roleEl) roleEl.textContent = title;

  const detailsEl = card.querySelector('.tracker-summary-details');
  if (detailsEl) detailsEl.innerHTML = renderCardSummaryDetailsInner(patch);

  const submittedEl = card.querySelector('.tracker-card-submitted');
  if (submittedEl) submittedEl.textContent = formatDate(patch.date) || '—';

  const updatedEl = card.querySelector('.tracker-card-updated');
  if (updatedEl) updatedEl.textContent = formatSavedTimestamp(patch.updated_at) || '—';

  const showUpdatedOnly = ['drafted', 'filled', 'pending'].includes(normalizeApplicationStatus(patch.status));
  card.querySelector('.tracker-card-meta-submitted')?.classList.toggle('hidden', showUpdatedOnly);
  card.querySelector('.tracker-card-meta-updated')?.classList.toggle('hidden', !showUpdatedOnly);
}

/**
 * Compact emoji-first summary details (location/type/remote indicators + a pay
 * row carrying salary, the sentiment emoji, and score stars). Reused by both
 * the initial card render and the live summary sync so they never drift.
 */
function renderCardSummaryDetailsInner(app = {}) {
  const pay = resolvePayBand(app);
  const salaryText = formatPayDisplay(pay.min, pay.max, app.salary_range);
  const scoreDisplay = getScoreDisplay(app.scorecard);
  const loc = getLocationIndicator(app.location);
  const emp = getEmploymentIndicator(app.employment_type);
  const rem = getRemoteIndicator(app.remote);
  const verdictLabel = getVerdictLabel(app.verdict) || 'Neutral / maybe';
  const verdictEmoji = getVerdictEmoji(app.verdict || 'neutral');
  const verdictValue = String(app.verdict || 'neutral').trim() || 'neutral';

  // Clickable stars (reverse DOM order enables a pure-CSS hover-fill).
  const starCount = getStarCount(app.scorecard);
  const scoreTitle = scoreDisplay ? `Score: ${scoreDisplay.raw} (click to set)` : 'Not scored (click to set)';
  const starButtons = [5, 4, 3, 2, 1]
    .map((n) => `<span class="tracker-star${n <= starCount ? ' is-filled' : ''}" data-star="${n}" title="Set score ${n}/5">★</span>`)
    .join('');
  const stars = `<span class="tracker-score-stars tracker-score-interactive${scoreDisplay && scoreDisplay.isZero ? ' is-zero' : ''}" title="${escAttr(scoreTitle)}" aria-label="${escAttr(scoreTitle)}">${starButtons}</span>`;

  // All indicators on one inline row: pay · location · type · remote · sentiment · stars.
  return `
    <div class="tracker-summary-detailrow">
      <span class="tracker-summary-salary${salaryText ? '' : ' hidden'}">${esc(salaryText || '')}</span>
      <span class="meta-emoji meta-flag" title="${escAttr(loc.label)}" aria-label="${escAttr('Location: ' + loc.label)}">${loc.icon}</span>
      <span class="meta-tag" title="${escAttr(rem.label)}">${app.remote ? 'Remote' : 'Onsite'}</span>
      ${emp.label === 'Full-time' ? '' : `<span class="meta-tag" title="${escAttr('Type: ' + emp.label)}">${esc(emp.label)}</span>`}
      <span class="tracker-summary-sentiment tracker-sentiment-interactive" data-sentiment-cycle="1" data-verdict="${escAttr(verdictValue)}" title="${escAttr('Sentiment: ' + verdictLabel + ' (click to change)')}" aria-label="${escAttr('Sentiment: ' + verdictLabel)}">${verdictEmoji}</span>
      ${stars}
    </div>
  `;
}
