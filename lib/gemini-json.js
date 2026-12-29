// Parsing Gemini's JSON replies. Split out of gemini.js, which re-exports these.

// ── Utility ───────────────────────────────────────────────────────────────────

/**
 * Strip optional markdown code fences and parse JSON.
 * @param {string} raw
 * @returns {object}
 */
export function extractJsonCandidate(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '');

  const objectStart = cleaned.indexOf('{');
  const arrayStart = cleaned.indexOf('[');
  const start = objectStart === -1
    ? arrayStart
    : arrayStart === -1
      ? objectStart
      : Math.min(objectStart, arrayStart);

  if (start === -1) return cleaned;

  const stack = [];
  let inString = false;
  let escaped = false;

  for (let i = start; i < cleaned.length; i++) {
    const char = cleaned[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{' || char === '[') {
      stack.push(char);
      continue;
    }

    if (char === '}' || char === ']') {
      stack.pop();
      if (stack.length === 0) {
        return cleaned.slice(start, i + 1);
      }
    }
  }

  return cleaned.slice(start);
}

function stripTrailingCommas(value) {
  return value.replace(/,\s*([}\]])/g, '$1');
}

function salvagePartialTopLevelObject(value) {
  const text = String(value || '');
  const result = {};
  const pairRegex = /"([^"\\]+)"\s*:\s*("(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?|true|false|null|\[[\s\S]*?\]|\{[\s\S]*?\})/g;

  for (const match of text.matchAll(pairRegex)) {
    const [, key, rawValue] = match;
    try {
      result[key] = JSON.parse(rawValue);
    } catch {
      // Ignore incomplete values.
    }
  }

  return Object.keys(result).length ? result : null;
}

export function parseJsonResponse(raw) {
  const extracted = extractJsonCandidate(raw);
  const attempts = [
    String(raw || '').trim(),
    extracted,
    stripTrailingCommas(extracted),
  ];

  for (const candidate of attempts) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next cleanup step.
    }
  }

  const salvaged = salvagePartialTopLevelObject(extracted);
  if (salvaged) {
    return salvaged;
  }

  throw new Error('Gemini returned invalid JSON: ' + extracted.slice(0, 200));
}
