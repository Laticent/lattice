/**
 * Parts that must add up to their total (the #3572 card: "162 tests: 143 unit, 45 integration",
 * where 143 + 45 is 188). `npm run card` refuses a card whose text writes a total and its parts in
 * one of two narrow forms, and the parts do not add up:
 *   - a sum:        `143 + 45 = 162`
 *   - a breakdown:  `162 tests: 143 unit, 45 integration` — a number and a noun, a colon, then two or
 *     more comma-separated parts, every one a whole number followed by a word.
 * Anything else is left alone: a fraction (3/3), a percentage, a time (05:07) or a part with no number
 * opts the phrase out. Counts that overlap are written so they read as overlapping, "of the 162, 45
 * were integration tests", which neither form matches.
 * PURE. Contract: engineering/workflow/pre-merge-card.md §Pre-merge card, "Counts add up".
 */

const NUM = String.raw`\d{1,3}(?:,\d{3})+|\d+`;
const toInt = (s) => Number(s.replace(/,/g, ''));

const SUM = new RegExp(String.raw`(?<![\w./:%+-])((?:${NUM})(?:\s*\+\s*(?:${NUM}))+)\s*=\s*(${NUM})(?![\w./:%])`, 'g');
// "<total> <noun or two>: <part>, <part>[, and <part>]" — up to the end of the clause.
const BREAKDOWN = new RegExp(String.raw`(?<![\w./:%+-])(${NUM})\s+([a-z][\w-]*(?:\s[a-z][\w-]*)?)\s*:\s*([^;\n]+)`, 'gi');
const PART = new RegExp(String.raw`^(?:and\s+)?(${NUM})\s+[a-z]`, 'i');

/** One line per total its parts miss, in `text`. */
function countErrorsIn(text) {
  const errors = [];
  for (const m of String(text).matchAll(SUM)) {
    const parts = m[1].split('+').map((p) => toInt(p.trim()));
    const sum = parts.reduce((a, b) => a + b, 0);
    if (sum !== toInt(m[2])) errors.push(`"${m[0]}": the parts add up to ${sum}, not ${m[2]}`);
  }
  for (const m of String(text).matchAll(BREAKDOWN)) {
    // The clause ends at a full stop that ends a sentence, or where the next "<n> <word>:" starts;
    // an aside in parentheses is not a part.
    const clause = m[3]
      .split(/\.(?:\s|$)/)[0]
      .split(/,\s+(?=\d[\d,]*\s+[a-z][\w-]*(?:\s[a-z][\w-]*)?\s*:)/i)[0]
      .replace(/\s*\([^)]*\)/g, '');
    const parts = clause.split(/,\s+/).map((p) => p.trim()); // "1,200" is one number, ", " separates parts
    if (parts.length < 2) continue;
    const nums = parts.map((p) => PART.exec(p)?.[1]);
    // Every part must be a whole number followed by a word, or the phrase is not a breakdown.
    if (nums.some((n) => n === undefined) || parts.some((p) => /^(?:and\s+)?[\d,]+(?:[./%:]\d)/.test(p))) continue;
    // A part bigger than the total means the total counts something else ("2 suites: 143 unit, 45 integration").
    if (nums.some((n) => toInt(n) > toInt(m[1]))) continue;
    const sum = nums.reduce((a, n) => a + toInt(n), 0);
    if (sum !== toInt(m[1])) {
      errors.push(`"${m[1]} ${m[2]}: ${clause}": the parts add up to ${sum}, not ${m[1]}; if they overlap, write "of the ${m[1]}, …"`);
    }
  }
  return errors;
}

/** Every count problem in the card's strings, each once. */
function countErrors(strings) {
  return [...new Set(strings.flatMap(countErrorsIn))];
}

module.exports = { countErrors, countErrorsIn };
