// content/combobox-pick.js
// Classic content script that shares the global scope with content/content.js.
// Must load before content/content.js so its functions are available when content.js runs.

/**
 * Expands common place abbreviations/words to their full forms for matching.
 * - 'us'/'usa' -> 'united states'
 * - 'uk' -> 'united kingdom'
 * - US state abbreviations -> full state names
 */
function expandPlaceWords(text) {
  return String(text || '').split(' ').map((word) => {
    if (US_STATES[word]) return US_STATES[word];
    if (word === 'us' || word === 'usa') return 'united states';
    if (word === 'uk') return 'united kingdom';
    return word;
  }).join(' ');
}

/**
 * Option containing every word answer (US states, countries spelled out)
 * with fewest extra words, or null when none contains them all.
 */
function pickComboboxOption(options, value) {
  const wanted = expandPlaceWords(normalizeLookupText(value)).split(' ').filter(Boolean);
  if (!wanted.length) return null;
  let best = null;
  let bestExtra = Infinity;
  for (const option of options) {
    const words = expandPlaceWords(normalizeLookupText(option.textContent)).split(' ').filter(Boolean);
    const padded = ` ${words.join(' ')} `;
    if (!wanted.every((word) => padded.includes(` ${word} `))) continue;
    const extra = words.length - wanted.length;
    if (extra < bestExtra) { best = option; bestExtra = extra; }
  }
  return best;
}

/**
 * When no option contains answer's words: Yes/No lists take an explicit
 * yes/no (or "US citizen"-style answers work-authorization questions),
 * gender words map list's wording, short answers ("No") fall back
 * same scoring native <select> fills use. Anything else left to user.
 */
function pickComboboxFallback(options, value, label = '') {
  const texts = options.map((option) => normalizeLookupText(option.textContent));

  // "Prefer not to say" worded differently on every form.
  const declinePattern = /prefer not|decline|don t wish|do not wish|rather not|choose not/;
  if (declinePattern.test(normalizeLookupText(value))) {
    return options.find((option, index) => declinePattern.test(texts[index])) || null;
  }

  // Explicit yes/no answer in a yes/no list.
  const yesNoAnswer = parseYesNoAnswer(value);
  if (yesNoAnswer !== null) {
    const wanted = yesNoAnswer ? 'yes' : 'no';
    return options.find((_, index) => texts[index] === wanted) || null;
  }

  // Work authorization: "US citizen", "green card", "visa", etc.
  const waPattern = /us citizen|green card|permanent resident|work authori[sz]ation|visa|h-?1b|h1b|opt|stem|e-?ad/;
  if (waPattern.test(normalizeLookupText(label))) {
    const waAnswer = normalizeLookupText(value);
    const waMatches = options.find((_, index) => {
      const t = texts[index];
      return t.includes('citizen') || t.includes('green card') || t.includes('permanent resident') ||
             t.includes('work authori') || t.includes('visa') || t.includes('h1b') ||
             t.includes('opt') || t.includes('stem') || t.includes('ead');
    });
    return waMatches || null;
  }

  // Sponsorship: "require sponsorship", "need visa", etc.
  const sponsorshipPattern = /sponsor|visa|h-?1b|h1b/;
  if (sponsorshipPattern.test(normalizeLookupText(label))) {
    const sponsorshipMatches = options.find((_, index) => {
      const t = texts[index];
      return t.includes('sponsor') || t.includes('visa') || t.includes('h1b');
    });
    return sponsorshipMatches || null;
  }

  // Gender: "male"/"female" words map to list's wording.
  const genderPattern = /^(male|female|man|woman|boy|girl)$/i;
  if (genderPattern.test(value.trim())) {
    const genderWord = value.trim().toLowerCase();
    const target = genderWord === 'male' || genderWord === 'man' || genderWord === 'boy' ? 'male' : 'female';
    const genderMatches = options.find((_, index) => texts[index].includes(target));
    return genderMatches || null;
  }

  // Short answers (1-3 words): fall back to same scoring native <select> fills use.
  const words = normalizeLookupText(value).split(' ').filter(Boolean);
  if (words.length > 3) return null;
  const scored = findBestSelectOptionValue(
    options.map((option) => ({ value: option.textContent, text: option.textContent, option })),
    value,
  );
  return scored?.option || null;
}