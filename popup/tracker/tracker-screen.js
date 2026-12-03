// tracker-screen.js
// Tracker screen status line and the main-screen reload hook, shared by the tracker handlers.

import { $ } from '../../lib/utils.js';

// ── Status helpers ──────────────────────────────────────────────────────────

export function setTrackerScreenStatus(msg, type = '') {
  const el = $('tracker-status');
  const inline = $('tracker-status-inline');

  if (el) {
    el.textContent = msg;
    el.className = 'status-msg' + (type ? ' ' + type : '');
  }

  if (inline) {
    inline.textContent = msg || '';
    const docked = inline.classList.contains('tracker-status-inline-docked') ? ' tracker-status-inline-docked' : '';
    inline.className = 'tracker-status-inline' + docked + (type ? ' ' + type : '');
  }
}

// ── Lazy reference to loadMainScreen (avoids circular imports) ──────────────

let _loadMainScreen = null;
export function setLoadMainScreen(fn) {
  _loadMainScreen = fn;
}
export async function loadMainScreen(opts) {
  if (_loadMainScreen) await _loadMainScreen(opts);
}
