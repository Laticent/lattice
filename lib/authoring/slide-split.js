// The authoring cores' view of where a slide begins — a thin adapter over the ONE
// derivation, `lib/core/slide-boundaries.mjs`.
//
// WHAT THIS USED TO BE, and why it is not that any more. It started from
// `source.split(/^---$/m)` and re-merged the chunks whose boundary `---` had fallen
// inside a code fence, which fixed the one divergence anybody had noticed: a `---`
// in a Markdown or YAML sample was being read as a slide break, so every slide
// number after it desynced and the Coach's per-finding AI fix targeted the wrong
// slide.
//
// It left five more. The engine breaks a slide on EVERY top-level markdown-it `hr`,
// and `/^---$/m` matches only a bare run of exactly three hyphens with nothing after
// it, so `***`, `___`, `- - -`, `----`, `--- ` with a trailing space and a `---`
// indented one to three spaces were all invisible here and all slide breaks there.
// In the other direction `/^---$/m` split on a setext underline (`Interlude` over
// `---`), which the engine renders as a HEADING — and on a U+2028, which JavaScript's
// `m` flag treats as a line terminator and markdown-it does not.
//
// `slideBoundaries` answers all of it the way the renderer does, so the functions
// below are packaging: they keep the CHUNK MODEL every caller is written against
// (front matter occupies the first two chunks; `fmChunks()` counts past them) and
// nothing else. See engineering/decisions/2026-08-05-slide-boundary-reconciliation.md.

// `splitTopLevel` and the front-matter rule live in the kernel beside the boundaries (spine slice 3), so the Studio's
// editors reach the same function without a copy; this module re-exports it for the authoring cores.
const { chunkBoundaryLines, splitTopLevel } = require('../core/slide-boundaries.mjs');

/**
 * Does `text` carry a code fence that never closes?
 *
 * Asked directly rather than inferred from a boundary scan's "reason" slot. The
 * scanner this module used to call reported one reason per scan, first-write-wins,
 * so an earlier note could MASK an unclosed fence and this predicate returned
 * false on a body that had one — defeating the guard that stops a spliced fence
 * from swallowing the deck's next separator (red team, #1271). A fence is a
 * property of the text; read it from the text.
 */
function fenceOpen(text) {
  let marker = null;
  let len = 0;
  for (const line of String(text ?? '').split('\n')) {
    const m = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (!marker) {
      if (m) { marker = m[1][0]; len = m[1].length; }
    } else if (m && m[1][0] === marker && m[1].length >= len && /^[ \t]{0,3}[`~]+[ \t]*$/.test(line)) {
      marker = null;
      len = 0;
    }
  }
  return marker !== null;
}

/**
 * The line indices that divide `lines` into those same chunks — the line-based analog
 * of `splitTopLevel`, for consumers that walk lines (the autofix chunk scope).
 *
 * Packaging only: `chunkBoundaryLines` owns the rule (front matter's own two `---`
 * lines included, leading-empty group dropped), and the class-directive scan reads
 * the SAME function — so a chunk split, a line walk and a per-slide class lookup
 * cannot land on different slide numbers.
 */
function separatorLines(lines) {
  return new Set(chunkBoundaryLines((Array.isArray(lines) ? lines : []).join('\n')));
}

module.exports = { splitTopLevel, fenceOpen, separatorLines };
