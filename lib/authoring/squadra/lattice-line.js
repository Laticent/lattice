// The `lattice-line` fix engine (decision 2026-10-26-squadra-lint-library, design.md §7.2): lint-core's
// own line fixers, behind Squadra's FixEngine interface, for the migration only.
//
// The payload is a lint-core finding as it is: `line`, `slide`, `chunkLine`, `replace`,
// `replaceLine`, `indent` and the rule id `fixReplacement` switches on. The engine runs lint-core's
// `applyFix` on it, so every unmigrated rule keeps exactly its own edit, and lowers the result to
// the one smallest edit that turns the text into it: the longest common head and tail are kept. That
// edit is what the driver plans, checks for overlap and fences, and verifies. When the last rule
// moves out of lint-core, this file goes with the bridge (design §15.3).
//
// Pure and fs-free like lint-core, because the Studio bundles it.

/**
 * The single edit that turns `a` into `b`: everything between their common head and tail. The head
 * stops at `anchor` (the start of the line the fix names), because a head that matched past it would
 * slide the edit onto the NEXT line when the two lines share a prefix (deleting one of two identical
 * lines): the edit would then sit on the wrong line, and could land inside a code fence the fixed
 * line is not in.
 */
function trimEdit(a, b, anchor = Number.POSITIVE_INFINITY) {
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && p < anchor && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let q = 0;
  while (q < max - p && a.charCodeAt(a.length - 1 - q) === b.charCodeAt(b.length - 1 - q)) q++;
  return { from: p, to: a.length - q, text: b.slice(p, b.length - q) };
}

// Past this many changed lines, a diff is not worth its cost: the rewrite goes back to one span.
const MAX_HUNK_DIFF = 2000;

/**
 * The changed runs between line lists `a` and `b`, as `[aFrom, aTo, bFrom, bTo]` (half-open), by Myers' O(ND) line
 * diff (shortest edit script); null when more than `MAX_HUNK_DIFF` lines differ.
 */
function lineHunks(a, b) {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_HUNK_DIFF);
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
  }
  if (found < 0) return null;
  // Walk the trace back into the matched (diagonal) runs, then read the hunks between them.
  const same = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
    const px = v[off + prevK];
    const py = px - prevK;
    while (x > px && y > py && x > 0 && y > 0 && a[x - 1] === b[y - 1]) { x--; y--; same.push([x, y]); }
    x = px;
    y = py;
  }
  while (x > 0 && y > 0) { x--; y--; same.push([x, y]); }
  same.reverse();
  const hunks = [];
  let ai = 0;
  let bi = 0;
  for (const [sx, sy] of [...same, [n, m]]) {
    if (sx > ai || sy > bi) hunks.push([ai, sx, bi, sy]);
    ai = sx + 1;
    bi = sy + 1;
  }
  return hunks;
}

/**
 * A whole-deck rewrite of `lines` into `after`, as one edit per changed run of lines, never one span from the first
 * change to the last: that span would cross any code fence between two changes, and the driver refuses an edit over a
 * fence (`inert`). Found by the checker on the meta slice (69 of the 384 decks with old comments kept them after Fix
 * all, `gallery.md` among them), and again by the `say:` map move, whose two changes sit in the front matter and on a
 * slide. Each edit is trimmed to the characters that change. Null when the diff is too large to be worth it.
 */
function hunkEdits(lines, after) {
  const hunks = lineHunks(lines, after);
  if (!hunks) return null;
  const text = lines.join('\n');
  const starts = [0];
  for (let k = 0; k < lines.length; k++) starts.push(starts[k] + lines[k].length + 1);
  const raw = hunks.map(([a0, a1, b0, b1]) => {
    // Lines added after the last line: each follows a break it now needs.
    if (a0 === lines.length) return { from: text.length, to: text.length, text: after.slice(b0, b1).map((l) => `\n${l}`).join('') };
    // Each line owns the break after it, so a run of lines is `[starts[a0], starts[a1])` and its new text ends in one.
    let from = starts[a0];
    let to = starts[a1];
    let neu = after.slice(b0, b1).map((l) => `${l}\n`).join('');
    // The last line has no break of its own. A run that ends there ends the new text too (a hunk is maximal), so it
    // drops its last break; a run that only deletes takes the break before it instead.
    if (to > text.length) {
      to = text.length;
      if (neu) neu = neu.slice(0, -1);
      else from = Math.max(0, from - 1);
    }
    return { from, to, text: neu };
  });
  // Edits that touch become one: the driver plans non-overlapping edits, and two at one offset have no order.
  const out = [];
  for (const e of raw) {
    const prev = out[out.length - 1];
    if (prev && e.from <= prev.to) {
      prev.text += text.slice(prev.to, e.from) + e.text;
      prev.to = Math.max(prev.to, e.to);
    } else out.push({ ...e });
  }
  return out.map((e) => {
    const t = trimEdit(text.slice(e.from, e.to), e.text);
    return { from: e.from + t.from, to: e.from + t.to, text: t.text };
  });
}

/** `deps` are lint-core's `applyFix`, `fixLineIndex`, `fmChunks` and slide-split's
 *  `separatorLines`, passed in so this file does not require lint-core (which requires the bridge). */
function latticeLineEngine(deps) {
  return {
    id: 'lattice-line',
    toEdits(source, fix) {
      const text = source.text;
      const next = deps.applyFix(text, fix.payload);
      if (next == null || next === text) return { skip: 'stale', detail: 'the line this fix names is gone, or no longer in the shape it rewrites' };
      const lines = text.split('\n');
      // A WHOLE-DECK rewrite (`rewrite`: the meta or notes migration) that keeps every line in place becomes one edit
      // per changed line, never one span from the first change to the last: that span would cross any code fence
      // between two changed comments, and the driver refuses an edit over a fence (`inert`). Found by the checker on
      // the meta slice: 69 of the 384 decks with old comments kept them after Fix all, `gallery.md` among them.
      if (fix.payload?.rewrite || fix.payload?.noteFix === 'say-map') {
        const edits = hunkEdits(lines, next.split('\n'));
        if (edits) return edits;
      }
      const i = deps.fixLineIndex(lines, deps.separatorLines(lines), deps.fmChunks(text), fix.payload);
      let anchor = 0;
      for (let k = 0; k < i; k++) anchor += lines[k].length + 1;
      // The head stops at the named line only when the fix adds or removes lines: then a head that ran on could slide
      // the edit onto an identical neighbor. A fix that keeps the line count changes text inside its own line, and the
      // first difference IS the edit's start, so two fixes on one line (two old comments, PR 3928) do not overlap.
      const sameLines = next.split('\n').length === lines.length;
      return [trimEdit(text, next, i < 0 || sameLines ? undefined : anchor)];
    },
  };
}

module.exports = { latticeLineEngine, trimEdit, lineHunks, hunkEdits };
