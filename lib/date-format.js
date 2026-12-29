// Split out of utils.js, which re-exports these.

// ── Date helpers ────────────────────────────────────────────────────────────

/**
 * Format a date string or Date object as YYYY-MM-DD.
 */
export function formatDate(value) {
  if (!value) return '';
  const d = parseLocalDateValue(value);
  if (isNaN(d)) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Format a date for an <input type="date"> value (YYYY-MM-DD).
 */
export function formatDateInput(value) {
  if (!value) return '';
  const d = parseLocalDateValue(value);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toIso(value) {
  if (value == null || value === '') return '';
  // Arbeitnow uses unix seconds; Remotive uses an ISO/date string.
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const numValue = Number(value);
    // Treat as seconds if magnitude is less than a typical millisecond timestamp (e.g., before 2000-01-01)
    const ms = numValue < 2000000000 ? numValue * 1000 : numValue;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function parseLocalDateValue(value) {
  if (value instanceof Date) return value;
  const text = String(value || '').trim();
  const dateOnlyMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return new Date(year, month - 1, day);
  }
  return new Date(text);
}

export function formatSavedTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'recently';
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
