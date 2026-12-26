/**
 * Company names sometimes arrive as "<role> @ <company>" (a tab title that
 * reached the company slot). Keep only the company part.
 */
export function normalizeTrackerCompany(name) {
  const text = String(name || '').replace(/\s+/g, ' ').trim();
  const at = text.match(/^.+? @ (.+)$/);
  return at ? at[1].trim() : text;
}

export function parseApplicationsCsv(csvText = '') {
  const rows = parseCsvRows(csvText);
  if (!rows.length) {
    return { items: [], skipped: 0, warnings: ['CSV file is empty.'] };
  }

  const [headerRow, ...dataRows] = rows;
  const headerMap = buildCsvHeaderMap(headerRow);
  const items = [];
  let skipped = 0;

  for (const row of dataRows) {
    const hasContent = row.some((cell) => String(cell || '').trim());
    if (!hasContent) {
      skipped++;
      continue;
    }

    const company = getCsvValue(row, headerMap, ['company', 'employer', 'organization', 'organisation']);
    const title = getCsvValue(row, headerMap, ['role title', 'role', 'title', 'job title', 'position']);
    const url = getCsvValue(row, headerMap, ['url', 'job url', 'application url', 'link', 'job link']);
    const description = getCsvValue(row, headerMap, ['notes', 'description', 'job description', 'jd', 'details']);

    if (!company && !title && !url && !description) {
      skipped++;
      continue;
    }

    const remoteValue = getCsvValue(row, headerMap, ['remote', 'remote hybrid', 'remote or hybrid', 'remote status']);
    const remote = parseRemoteFlag(remoteValue, description);
    const location = getCsvValue(row, headerMap, ['location', 'city', 'office', 'work location']) || (remote ? 'Remote' : 'Unknown');
    const salaryRange = getCsvValue(row, headerMap, ['salary range', 'salary', 'compensation', 'pay range']);
    const payMin = getCsvValue(row, headerMap, ['pay min', 'salary min', 'minimum salary', 'min salary']);
    const payMax = getCsvValue(row, headerMap, ['pay max', 'salary max', 'maximum salary', 'max salary']);
    const payBand = resolvePayBand({
      salary_range: salaryRange,
      pay_min: payMin,
      pay_max: payMax,
    });

    items.push({
      company: normalizeTrackerCompany(company),
      title,
      url,
      status: normalizeApplicationStatus(getCsvValue(row, headerMap, ['status', 'stage', 'pipeline stage']) || 'submitted'),
      date: normalizeTrackerDate(getCsvValue(row, headerMap, ['date', 'applied date', 'application date', 'submitted date'])),
      employment_type: normalizeEmploymentType(getCsvValue(row, headerMap, ['employment type', 'employment', 'job type', 'type']) || title || description),
      remote,
      location,
      pay_min: payBand.min,
      pay_max: payBand.max,
      salary_range: formatSalaryRange(payBand.min, payBand.max) || salaryRange,
      source: getCsvValue(row, headerMap, ['source', 'job source', 'board', 'job board']),
      scorecard: getCsvValue(row, headerMap, ['scorecard', 'fit score', 'score']),
      verdict: getCsvValue(row, headerMap, ['verdict', 'priority', 'outcome']),
      description,
      jd_snippet: description.slice(0, 300),
      answers_generated: false,
      fill_report: null,
    });
  }

  const warnings = items.length
    ? []
    : ['No valid application rows were found. Use columns like Company, Role Title, Status, Date, URL, Location, or Notes.'];

  return { items, skipped, warnings };
}

export function normalizeApplicationStatus(status) {
  const value = String(status || '').toLowerCase().trim();
  if (!value) return 'drafted';
  if (value === 'applied') return 'submitted';
  return value;
}

export function normalizeEmploymentType(value) {
  const text = String(value || '').toLowerCase().trim();
  if (!text) return 'Full-time';
  if (text.includes('part')) return 'Part-time';
  if (text.includes('contract')) return 'Contract';
  if (text.includes('intern')) return 'Internship';
  if (text.includes('temp')) return 'Temporary';
  return 'Full-time';
}

export function normalizeTrackerDate(value) {
  const text = String(value || '').trim();
  if (!text) return '';

  let match = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (match) {
    const [, year, month, day] = match;
    return toIsoDate(year, month, day);
  }

  match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (match) {
    const [, month, day, year] = match;
    return toIsoDate(year, month, day);
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, '0')}-${String(parsed.getUTCDate()).padStart(2, '0')}`;
}

function toIsoDate(year, month, day) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return '';
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function parseRemoteFlag(value, fallbackText = '') {
  // The explicit column wins; the description only decides when it says nothing.
  for (const source of [value, fallbackText]) {
    const text = String(source || '').toLowerCase();
    if (/\b(no|false|onsite|on-site)\b/.test(text)) return false;
    if (/\b(yes|true|remote|hybrid|wfh|work from home)\b/.test(text)) return true;
  }
  return false;
}

export function buildCsvHeaderMap(headerRow = []) {
  return Object.fromEntries(
    headerRow
      .map((value, index) => [normalizeCsvHeader(value), index])
      .filter(([key]) => key)
  );
}

export function getCsvValue(row = [], headerMap = {}, aliases = []) {
  for (const alias of aliases) {
    const index = headerMap[normalizeCsvHeader(alias)];
    if (index === undefined) continue;
    return String(row[index] || '').trim();
  }
  return '';
}

export function normalizeCsvHeader(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseCsvRows(csvText = '') {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let index = 0; index < csvText.length; index++) {
    const char = csvText[index];

    if (inQuotes) {
      if (char === '"' && csvText[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }

    if (char === ',') {
      row.push(cell);
      cell = '';
      continue;
    }

    if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }

    if (char !== '\r') {
      cell += char;
    }
  }

  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

export function resolvePayBand(entry = {}) {
  const directMin = normalizePayValue(entry.pay_min);
  const directMax = normalizePayValue(entry.pay_max);
  if (directMin || directMax) {
    const min = directMin;
    const max = directMax || directMin;
    return {
      min: Math.min(min, max),
      max: Math.max(min, max),
    };
  }

  const parsed = parsePayRangeText(entry.salary_range || '');
  return {
    min: parsed.min,
    max: parsed.max,
  };
}

export function normalizePayValue(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num);
}

export function parsePayRangeText(text = '') {
  // "100-120k" puts one suffix on both ends of the range.
  const expanded = String(text || '').replace(
    /(?<![\d,.])(\d{1,3}(?:\.\d+)?)(\s*(?:-|–|to)\s*(?:\$\s*)?\d{1,3}(?:\.\d+)?\s*k\b)/gi,
    '$1k$2'
  );
  const matches = [...expanded.matchAll(/(\d[\d,]*(?:\.\d+)?)(\s*k\b)?/gi)];
  if (!matches.length) return { min: 0, max: 0 };
  const values = matches
    .map(([, digits, suffix]) => Math.round(Number(digits.replace(/,/g, '')) * (suffix ? 1000 : 1)))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (!values.length) return { min: 0, max: 0 };
  if (values.length === 1) return { min: values[0], max: values[0] };
  return {
    min: Math.min(values[0], values[1]),
    max: Math.max(values[0], values[1]),
  };
}

export function formatSalaryRange(min, max) {
  const safeMin = normalizePayValue(min);
  const safeMax = normalizePayValue(max);
  if (safeMin && safeMax) {
    return `$${safeMin.toLocaleString()} - $${safeMax.toLocaleString()}`;
  }
  if (safeMin) return `$${safeMin.toLocaleString()}`;
  if (safeMax) return `$${safeMax.toLocaleString()}`;
  return '';
}
