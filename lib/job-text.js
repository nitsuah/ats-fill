/**
 * Text cleaning and decoding helpers shared by job-search normalizers.
 */

export function cleanText(value, max = 280) {
  if (!value) return "";
  const text = String(value);
  // Decode ALL HTML entities in one pass using a function
  const decoded = text.replace(/&([a-zA-Z0-9]+|#\d+|#[xX][0-9a-fA-F]+);/g, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const cp = parseInt(entity.slice(2), 16);
      return cp <= 0x10FFFF ? String.fromCodePoint(cp) : match;
    } else if (entity.startsWith("#")) {
      const cp = parseInt(entity.slice(1), 10);
      return cp <= 0x10FFFF ? String.fromCodePoint(cp) : match;
    } else {
      // Named entities
      const entities = {
        amp: "&",
        lt: "<",
        gt: ">",
        nbsp: " ",
        quot: '"',
        apos: "'",
        cent: "¢",
        pound: "£",
        yen: "¥",
        euro: "€",
        copy: "©",
        reg: "®",
        trade: "™",
      };
      return entities[entity.toLowerCase()] || " ";
    }
  });
  // Strip HTML tags and normalize whitespace
  return decoded
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Decode HTML entities but preserve HTML tags for regex matching.
 * Used by normalizeIndeedJob to extract company/location/salary from raw description.
 * Single-pass to avoid identity-replacement (CodeQL: identity-replacement).
 */
export function decodeHtmlEntities(value) {
  if (!value) return "";
  return String(value).replace(/&(?:amp|lt|gt|nbsp|quot|apos|#\d+|#[xX][0-9a-fA-F]+);/g, (m) => {
    switch (m) {
      case "&" + "amp;": return "&";
      case "&" + "lt;": return "<";
      case "&" + "gt;": return ">";
      case "&nbsp;": return " ";
      case "&" + "quot;": return '"';
      case "&apos;": return "'";
    }
    if (m.startsWith("&#x") || m.startsWith("&#X")) {
      const cp = parseInt(m.slice(3, -1), 16);
      return cp <= 0x10FFFF ? String.fromCodePoint(cp) : m;
    }
    if (m.startsWith("&#")) {
      const cp = parseInt(m.slice(2, -1), 10);
      return cp <= 0x10FFFF ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

export function isRemoteText(...values) {
  return /\bremote\b|\bhybrid\b|work from home|wfh|anywhere/i.test(values.filter(Boolean).join(' '));
}
