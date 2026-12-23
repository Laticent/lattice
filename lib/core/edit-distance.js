'use strict';
/**
 * Bounded Levenshtein edit distance, and the "did you mean" pick built on it: one copy for every surface that suggests
 * a name (lint-core's map regions and settings values, the deck rules' register values, the flowchart grammar's shape
 * names, and the `theme:` decision in lib/core/settings-block-fold.js). A leaf with no imports, so the Studio bundles
 * it and the docs dev server can serve it.
 */

/** The distance from `a` to `b`, or `max + 1` as soon as it provably exceeds `max` (a far-off candidate bails cheap). */
function editDistance(a, b, max = 2) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > max) return max + 1;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > max) return max + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/** How far a word may be from a name and still be a typo of it: one edit up to 4 letters, two up to 8, else three. */
const nearBound = (word) => (word.length <= 4 ? 1 : word.length <= 8 ? 2 : 3);

/**
 * The candidate close enough to be the name the author meant, or null. Case-insensitive; the bound scales with the
 * word's length (`nearBound`), and the first candidate at the best distance wins, so the list's order matters.
 * @param {string} name
 * @param {Iterable<string>} candidates
 * @returns {string|null}
 */
function nearestName(name, candidates) {
  const q = String(name).toLowerCase();
  const max = nearBound(q);
  let best = null;
  let bestD = max + 1;
  for (const c of candidates) {
    const d = editDistance(q, String(c).toLowerCase(), max);
    if (d < bestD) {
      bestD = d;
      best = c;
      if (d === 0) break;
    }
  }
  return bestD <= max ? best : null;
}

module.exports = { editDistance, nearBound, nearestName };
