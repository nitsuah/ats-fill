// Option picking for ARIA comboboxes. A classic script: it shares the content-script global scope
// with content.js and must be loaded before it (manifest.json and both injection lists in lib/utils.js).

/**
 * The option containing every word of the answer (US states and countries
 * spelled out) with the fewest extra words, or null when none contains them all.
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
 * When no option contains the answer's words: Yes/No lists take an explicit
 * yes/no (or "US citizen"-style answers to work-authorization questions),
 * gender words map to the list's wording, and short answers ("No") fall back
 * to the same scoring native <select> fills use. Anything else is left for
 * the user.
 */
function pickComboboxFallback(options, value, label = '') {
  const texts = options.map((option) => normalizeLookupText(option.textContent));

  // "Prefer not to say" is worded differently on every form.
  const declinePattern = /prefer not|decline|don t wish|do not wish|rather not|choose not/;
  if (declinePattern.test(normalizeLookupText(value))) {
    return options.find((option, index) => declinePattern.test(texts[index])) || null;
  }

  const isYesNoList = texts.every((text) => /^(yes|no|i don t wish to answer|prefer not to say|decline to answer)$/.test(text));
  if (isYesNoList) {
    let choice = parseYesNoAnswer(value);
    const isWorkStatus = /\b(citizen|authori[sz]ed|permanent resident|green card)\b/i.test(value);
    if (!choice && isWorkStatus && /sponsor/i.test(label)) choice = 'no';
    else if (!choice && isWorkStatus && /authori[sz]ed|eligible|legally/i.test(label)) choice = 'yes';
    return choice ? options[texts.indexOf(choice)] || null : null;
  }

  const genderWords = { male: 'man', female: 'woman', man: 'male', woman: 'female' };
  const swapped = normalizeLookupText(value).split(' ').map((word) => genderWords[word] || word).join(' ');
  const bySynonym = pickComboboxOption(options, swapped);
  if (bySynonym) return bySynonym;

  if (normalizeLookupText(value).split(' ').length > 3) return null;
  const scored = findBestSelectOptionValue(
    options.map((option) => ({ value: option.textContent, text: option.textContent, option })),
    value,
  );
  return scored?.option || null;
}

function expandPlaceWords(text) {
  return String(text || '').split(' ').map((word) => {
    if (US_STATES[word]) return US_STATES[word];
    if (word === 'us' || word === 'usa') return 'united states';
    if (word === 'uk') return 'united kingdom';
    return word;
  }).join(' ');
}
