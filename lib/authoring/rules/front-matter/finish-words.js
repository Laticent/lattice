// The `finish:` key's words, checked one by one: a finish NAME, then an optional STRENGTH and MASK
// (engineering/decisions/2026-12-16-vocabulary-rename.md §3.3). One reading for lint-core's `unknown-finish`
// (lib/authoring/lint-core.js `findUnknownFinish`) and the Squadra port (./unknown-finish.js), so the two report the same
// words with the same sentences by construction.
//
// Pure and fs-free: the Studio bundles the ruleset.

// A `finish:` word that names a drawing: the `drawing:` word it moved to.
const { drawingFromFinish } = require('../../../core/resolve-drawing');
// The bounded edit distance and its "did you mean" pick, one copy for lint-core and the rules (lib/core/edit-distance.js).
const { nearestName } = require('../../../core/edit-distance.js');

/**
 * A `finish:` line's value as the engine reads it, from the text after the colon: a quoted value is the quoted span,
 * `#` inside it included; unquoted, a `#` that opens the value or follows a blank starts a comment
 * (lib/core/front-matter-key.js `frontMatterScalar`).
 * @param {string} raw
 */
function finishValueOf(raw) {
  const text = String(raw ?? '').trim();
  const q = text[0];
  if ((q === '"' || q === "'") && text.indexOf(q, 1) > 0) return text.slice(1, text.indexOf(q, 1)).trim();
  for (let i = 0; i < text.length; i++) if (text[i] === '#' && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\t')) return text.slice(0, i).trim();
  return text;
}

const isStrength = (w) => w === 'full' || (w !== '' && [...w].every((c) => c >= '0' && c <= '9'));

/**
 * Every word of a `finish:` value that the deck ignores: a word on no axis, and a second word on an axis already set.
 * Words split as the register reads them (spaces, commas, a YAML flow list's brackets), lower-cased.
 * @param {string} value the value (`finishValueOf`)
 * @param {Iterable<string>} finishNames the finish names (lib/core/resolve-finish.js `FINISH_NAMES`)
 * @param {Iterable<string>} axisNames the strength and mask words (`FINISH_AXIS_NAMES`)
 * @returns {Array<{ word: string, message: string, hint: string, near: string|null }>}
 *   `near` is the one name or axis word close to an unknown word (the fix), else null
 */
function finishWordIssues(value, finishNames, axisNames) {
  const nameList = [...finishNames].map(String);
  const axisList = [...axisNames].map(String);
  const names = new Set(nameList.map((n) => n.toLowerCase()));
  const axes = new Set(axisList.map((n) => n.toLowerCase()));
  const strengths = axisList.filter(isStrength);
  const masks = axisList.filter((n) => !isStrength(n));
  const words = String(value ?? '').toLowerCase().split(/[\s,[\]]+/).filter(Boolean);
  const named = words.some((w) => names.has(w));
  const seen = { name: false, strength: false, mask: false };
  const out = [];
  for (const word of words) {
    const bare = word.endsWith('%') ? word.slice(0, -1) : word;
    const axis = names.has(word) ? 'name' : axes.has(bare) ? (isStrength(bare) ? 'strength' : 'mask') : '';
    if (!axis) {
      // A lone unknown word is a misspelled name (or a drawing that moved to `drawing:`); among other words it may be
      // any of the three, so the hint lists them all.
      const drawing = drawingFromFinish(word);
      const near = nearestName(word, [...nameList, ...axisList]);
      out.push({
        word,
        message: `'${word}' isn't a valid \`finish:\` value — the deck ignores it${named ? '' : ' and draws no finish'}.`
          + (drawing ? ` '${word}' moved to \`drawing:\`.` : ''),
        hint: drawing
          ? `Write \`drawing: ${drawing}\` instead.`
          : words.length === 1 || !axisList.length
            ? `Use one of: ${nameList.join(', ')}.`
            : `Use a finish (${nameList.join(', ')}), then a strength (${strengths.join(', ')}) and/or a mask (${masks.join(', ')}).`,
        near: near && near !== word ? near : null,
      });
      continue;
    }
    if (seen[axis]) {
      const what = axis === 'name' ? 'finish name' : `${axis} value`;
      out.push({ word, message: `\`finish:\` has two ${axis === 'name' ? 'finish names' : `${axis} values`}; only the first is used, so '${word}' is ignored.`, hint: `Keep one ${what}.`, near: null });
    }
    seen[axis] = true;
  }
  return out;
}

module.exports = { finishValueOf, finishWordIssues };
