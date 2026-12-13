/**
 * The block axis's member reader, as a LEAF module: `blockSpans` and the element predicates it needs
 * (`topLevelElements`, `isChrome`, `isCodaCell`, `isKeyInsightEl`, `openTagOf`). It lived in
 * split-envelope.js, and relationship.js reads it for the `block` axis while split-envelope.js reads
 * relationship.js's `labelOf`: the one cycle in lib/core. Both now require this file, which requires
 * neither. split-envelope.js re-exports `blockSpans` and `topLevelElements`, so every caller's path holds.
 */
const { extractStage } = require('./below-note');
const { scanTags } = require('./tag-scan');
const { hasCodaClass, tagHasClass } = require('./coda');

// ── structural regions ────────────────────────────────────────────────────────
// HTML5 void elements never open a nesting level — needed so the depth-0 scan
// below doesn't miscount on the masthead's `<hr>` or an `<img>` in prose.
const VOID_TAGS = new Set([
  'br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col',
  'embed', 'source', 'track', 'wbr',
]);

// Every DEPTH-0 element of `html`, as { start, end, name, outer }, in order. The
// scan STOPS at the first unmatched close tag — in a region sliced out of a parent
// (the content cell's own children), that close is the parent's, and everything
// after it belongs to an enclosing box. Same depth-aware idiom as below-note.js's
// findStageOpen and the masthead kernel's findTopLevelH2.
function topLevelElements(html) {
  // Read in one pass by scanTags (lib/core/tag-scan.js), as `/<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/)?>|<\/([a-zA-Z][a-zA-Z0-9-]*)>/g` read it; that regex was quadratic on a
  // run of `<a` with no `>` (HARD RULE #32, the regex census).
  const out = [];
  let depth = 0;
  let open = null;
  for (const m of scanTags(html)) {
    const [full, name, selfClose, closeName] = m;
    if (closeName) {
      if (depth === 0) break; // the enclosing box's close — the region ends here
      depth -= 1;
      if (depth === 0 && open) {
        out.push({ start: open.start, end: m.index + full.length, name: open.name, outer: html.slice(open.start, m.index + full.length) });
        open = null;
      }
      continue;
    }
    if (selfClose || VOID_TAGS.has(name.toLowerCase())) {
      if (depth === 0) out.push({ start: m.index, end: m.index + full.length, name: name.toLowerCase(), outer: full });
      continue;
    }
    if (depth === 0) open = { start: m.index, name: name.toLowerCase() };
    depth += 1;
  }
  return out;
}

const isKeyInsightEl = (el) => el.name === 'blockquote';
// `openTagOf`, never `el.outer`. `el.outer` is the element INCLUDING its descendants, so
// testing it makes any block that merely CONTAINS a `.below-note` count as the note — a
// `.panel-right` slot wrapping a list plus its note returned the WHOLE SLOT (reproduced).
// That is the identical trap `isChrome` documents thirty lines below and `isCodaCell`
// avoids the same way; the first cut of this predicate walked straight into it.
const openTagOf = (el) => { const o = el.outer || ''; return o.slice(0, o.indexOf('>') + 1); };

// Slide-level chrome that is not content and must never end the trailing-run scan. On a
// `.cell-stage` slide these live outside the cell, but a STAGE_DEFERRED / non-Form layout
// has no cell — its region runs to the end of the section, so the Marp `<footer>` sits
// after the note and would otherwise terminate the walk before reaching it.
const CHROME_TAGS = new Set(['header', 'footer', 'nav']);
/**
 * Chrome is recognized by ROLE, not by tag alone.
 *
 * `header`/`footer`/`nav` are chrome by element. The two RAILS are chrome by CLASS:
 * both were `<nav>` until the semantic-HTML pass demoted them to `<div>` (they are
 * `aria-hidden`, so claiming the navigation role and then leaving the accessibility
 * tree was over-tagging — ADR §17.6). A tag-only test stopped seeing them the instant
 * that landed, and the failure was silent in the worst way: `injectTrailing` no longer
 * found the trailing chrome run, so a split run's below-note was appended AFTER the
 * section's own footer and rail instead of before them.
 *
 * Keying on the marker class each rail owns means the next tag change can't reopen
 * this — the class is the stable identity, the element is not.
 */
// `slide-bar` is the spectrum bar overlay on a full-bleed frame (lib/core/slide-bar.js): a trailing child of
// the section that is not content, and read as an unclaimed beat it grew a blank closing page.
const CHROME_CLASSES = new Set(['tile-progress', 'lat-split-rail', 'slide-bar']);
/**
 * The FIT BERTHS are chrome too, and they are recognized by the attribute rather than by
 * their three class names.
 *
 * `fit-berth.js` says it outright — "`data-lattice-berth` is what makes a berth IDENTIFIABLE
 * as one" — and `overflow-probe.js` already qualifies on the same attribute for the same
 * reason: an author's own `<div class="overflow-tab">` is content, ours is chrome. Keying on
 * the class list would repeat that confusion here.
 *
 * They were missing, and the cost was a silent content DROP rather than a styling slip.
 * A rendered section ends `…</div><div class="overflow-tab" data-lattice-berth>…` three times
 * over, so `trailingSlotMaterialOf`'s descent — which takes the LAST top-level element as the
 * layout's content slot — picked an empty berth instead of `.panel-right`. Measured on a real
 * portrait render of a `split-panel` deck carrying both beats: the key insight and the
 * below-note reached no page at all, and the containment guard could not report a shortfall
 * for material it never located.
 */
const BERTH_ATTR = 'data-lattice-berth';
const isChrome = (el) => {
  if (CHROME_TAGS.has(el.name)) return true;
  // The element's OWN open tag, and WHOLE class tokens. Both halves matter, and the
  // first version of this got both wrong:
  //   · `el.outer` is the element's outer HTML INCLUDING descendants, so testing it
  //     made any block that merely CONTAINS a rail count as chrome — and the rail is
  //     docked inside `.cell-footer`, so every footer cell silently became chrome and
  //     trailing notes moved.
  //   · `\b` treats `-` as a word boundary, so `tile-progress-legend`,
  //     `foo-tile-progress` and `lat-split-rail-x` all matched a substring test.
  // Keying on the class is only more durable than keying on the tag if the match is
  // exact; a sloppy class match is the weaker of the two.
  const outer = el.outer || '';
  const openTag = outer.slice(0, outer.indexOf('>') + 1);
  // Attribute POSITION, not a substring: quoted values are blanked before the test, so a real
  // content element carrying the literal in a `title=" data-lattice-berth "` is not read as
  // chrome. Theoretical (the attribute is emitted at exactly one site, fit-berth.js) and cheap.
  if (new RegExp(`\\s${BERTH_ATTR}(?=[\\s=>/])`).test(openTag.replace(/="[^"]*"/g, '=""'))) return true;
  const m = openTag.match(/\sclass="([^"]*)"/);
  return m ? m[1].split(/\s+/).some((c) => CHROME_CLASSES.has(c)) : false;
};

const isCodaCell = (el) => el.name === 'div'
  && hasCodaClass(el.outer.slice(0, el.outer.indexOf('>') + 1));

/**
 * A PROSE slide's members (the `block` axis; owner, 2026-11-13, fit-everywhere-model.md §23): the
 * stage's top-level elements, in order, less a trailing run of the beats a split moves to its
 * closing page (a key-insight blockquote, a `.below-note`, a coda cell). A blockquote between two
 * paragraphs is a member. Absolute `{ start, end }` spans into `inner`; `[]` with no stage. The
 * measured split reads the same members from the page (lib/core/fit-measure.js `blocksOf`), so the
 * two counts agree and a plan is taken.
 */
function blockSpans(inner) {
  const stage = extractStage(inner);
  if (!stage) return [];
  const els = topLevelElements(inner.slice(stage.bodyStart, stage.bodyEnd)).filter((el) => !isChrome(el));
  const beat = (el) => isCodaCell(el) || isKeyInsightEl(el) || (el.name === 'div' && tagHasClass(openTagOf(el), 'below-note'));
  let n = els.length;
  while (n > 0 && beat(els[n - 1])) n -= 1;
  return els.slice(0, n).map((el) => ({ start: stage.bodyStart + el.start, end: stage.bodyStart + el.end }));
}

module.exports = { blockSpans, topLevelElements, isChrome, isCodaCell, isKeyInsightEl, openTagOf };
