/**
 * Plain words on the owner's cards (owner, 2026-12-01, event c09dafb9-b84e-4427-bcb0-e80209be3812).
 * `npm run card` runs this on every 🚦 pre-merge and ❓ decision card and refuses the card on a hit:
 *   - a word from the shared list (engineering/fleet/plain-words.json `words`): shorthand such as
 *     "baton" or "parked at gate" that the owner has to decode;
 *   - a short code (D3, P5a, W3) that the card never explains: explained means one place in the
 *     card writes it as `D3 (…)`, `(D3)`, `D3:`, `D3 —` or `D3 =`;
 *   - an all-caps acronym that is not on the list's `acronyms`.
 * Text inside backticks and links is not checked: a path or a command is a name, not a word.
 * A `#N` reference needs no stripping: no pattern below matches digits after `#`.
 * PURE: the list comes in as an argument, so this file reads no file.
 * Contract: engineering/workflow/pre-merge-card.md §Pre-merge card, "Plain words".
 */

/** Every string in a card, with the field path it sits at (`proof.ran`, `items[0].options[1].label`). */
function fieldStrings(value, at = '', out = []) {
  if (typeof value === 'string') out.push([at, value]);
  else if (Array.isArray(value)) {
    for (const [i, v] of value.entries()) fieldStrings(v, `${at}[${i}]`, out);
  }
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) fieldStrings(v, at ? `${at}.${k}` : k, out);
  }
  return out;
}

/** The text a reader reads as words: code spans and links removed. */
function readable(text) {
  return String(text)
    .replace(/`[^`]*`/g, ' ')
    .replace(/\bhttps?:\/\/\S+/g, ' ');
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A word stands alone: no letter, digit, `_` or `-` on either side, so "arm" never matches "harm" or "arm-64";
// a possessive still matches ("baton's"), and a `'` before it rules it out ("o'arm").
const termPattern = (term) => new RegExp(`(?<![\\w'-])${escapeRe(term).replace(/\s+/g, '\\s+')}(?![\\w-])`, /\d/.test(term) ? 'g' : 'gi');
// A short code: one to three capitals, then digits, an optional lower-case letter and prime (D3, P5a, A2′).
// A full stop after it ends the sentence ("waits on Q6."); a dot before a letter is a file name (D3.js).
const CODE = /(?<![\w#/.@'-])([A-Z]{1,3}\d+[a-z]?[′']?)(?![\w/@-]|\.\w)/g;
// An acronym: two or more capitals, an optional plural `s`.
// A file name such as README.md is a name, not an acronym, so a `/` or `.` beside it rules it out.
const ACRONYM = /(?<![\w'/.-])([A-Z]{2,}s?)(?![\w'/-]|\.\w)/g;

/** True when some field of the card explains `code` once: `D3 (…)`, `(D3)`, `D3:`, `D3 —` or `D3 =`. */
function explained(code, texts) {
  const c = escapeRe(code);
  const re = new RegExp(`(?<![\\w-])${c}\\s*[(:=—]|\\(${c}\\)`);
  return texts.some((t) => re.test(t));
}

/**
 * Every plain-words problem in a card, one line each, naming the field. `list` is the parsed
 * engineering/fleet/plain-words.json: `{ words: [{term, say}], acronyms: [], codes: [] }`.
 * @returns {string[]}
 */
function plainWordsErrors(card, list) {
  // `growth`, `fence` and `kinds` are read from git by npm run card, not written by the author; `proof_plan`
  // is read from the PR body and never printed on the card.
  const { growth, fence, kinds, proof_plan, ...authored } = card;
  // `earlier_calls.calls[].said` quotes the owner's own words verbatim (workflow/decision-card.md §Earlier
  // calls), so it is not linted: a paraphrase inside quotation marks would put words in the owner's mouth.
  const fields = fieldStrings(authored)
    .filter(([at]) => !/(^|\.)earlier_calls\.calls\[\d+\]\.said$/.test(at))
    .map(([at, s]) => [at, readable(s)]);
  const texts = fields.map(([, t]) => t);
  const allowed = new Set([...(list.acronyms || []), ...(list.codes || [])]);
  const listed = new Set(list.words.map((w) => w.term.toLowerCase()));
  const errors = [];
  const seen = new Set();
  const report = (key, line) => {
    if (seen.has(key)) return;
    seen.add(key);
    errors.push(line);
  };
  // Longest first, and a match is blanked out, so "parked at gate" is one problem, not also "parked".
  const words = [...list.words].sort((a, b) => b.term.length - a.term.length);
  for (const [at, original] of fields) {
    let text = original;
    for (const { term, say } of words) {
      const re = termPattern(term);
      if (!re.test(text)) continue;
      report(`w:${term.toLowerCase()}`, `${at}: "${term}" is shorthand the owner has to decode; say "${say}"`);
      text = text.replace(termPattern(term), ' ');
    }
    for (const [, code] of text.matchAll(CODE)) {
      if (allowed.has(code) || listed.has(code.toLowerCase()) || explained(code, texts)) continue;
      report(`c:${code}`, `${at}: "${code}" is a short code the card never explains; write it out, or explain it once as "${code} (…)"`);
    }
    for (const [, word] of text.matchAll(ACRONYM)) {
      if (allowed.has(word) || listed.has(word.toLowerCase())) continue;
      report(`a:${word}`, `${at}: "${word}" is in capitals and not on engineering/fleet/plain-words.json; write it in plain lower-case words, or add it there if it is an acronym any reader knows`);
    }
  }
  return errors;
}

/** The list's shape, checked once when it is loaded: a list that cannot be read refuses every card. */
function validatePlainWords(list) {
  const bad = (why) => {
    throw new Error(`engineering/fleet/plain-words.json: ${why}`);
  };
  if (!list || !Array.isArray(list.words) || !list.words.length) bad('"words" must be a non-empty list');
  for (const [i, w] of list.words.entries()) {
    if (typeof w?.term !== 'string' || !w.term.trim()) bad(`words[${i}].term must be a word`);
    if (typeof w?.say !== 'string' || !w.say.trim()) bad(`words[${i}] ("${w.term}") must say what to write instead`);
  }
  for (const key of ['acronyms', 'codes']) {
    if (!Array.isArray(list[key]) || list[key].some((a) => typeof a !== 'string')) bad(`"${key}" must be a list of strings`);
  }
  return list;
}

module.exports = { plainWordsErrors, validatePlainWords, readable };
