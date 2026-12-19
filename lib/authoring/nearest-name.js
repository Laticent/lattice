/**
 * lib/authoring/nearest-name.js
 *
 * "DID YOU MEAN": the bounded edit distance and the one name close enough to be the one the author meant. lint-core.js
 * (a map's region, a layout or a vocabulary word) and the front-matter register rules (rules/front-matter/register-value.js)
 * both ask it, so it is one copy here rather than a port in each.
 *
 * Pure, fs-free and require-free (a CommonJS leaf).
 */

/** Levenshtein distance between `a` and `b`, or `max + 1` as soon as it provably exceeds `max` (a far-off candidate bails cheap). */
function editDistance(a, b, max) {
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

/**
 * The candidate nearest `name`, or null when none is close enough. The bound scales gently with length (a one-word typo,
 * not a different word): 1 up to 4 letters, 2 up to 8, else 3. Case-blind. The first candidate at the best distance wins,
 * so the order of `candidates` matters.
 */
function nearestName(name, candidates) {
  const q = name.toLowerCase();
  const max = q.length <= 4 ? 1 : q.length <= 8 ? 2 : 3;
  let best = null;
  let bestD = max + 1;
  for (const c of candidates) {
    const d = editDistance(q, c.toLowerCase(), max);
    if (d < bestD) {
      bestD = d;
      best = c;
      if (d === 0) break;
    }
  }
  return bestD <= max ? best : null;
}

module.exports = { editDistance, nearestName };
