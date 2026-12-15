/**
 * carousel.js — the Fit Ladder's SPLIT move for READ-ACROSS layouts
 * (engineering/decisions/2026-06-22-the-fit-spine.md §3; the "two families" split
 * of the carousel design, 2026-06-23-read-across-carousel.md).
 *
 * A read-across layout (compare-prose's two columns, split-panel's panes, a table's
 * rows, a verdict's justifications, two code blocks) can't be partitioned between
 * members the way a list can — its meaning lives in the cross-reading, so `partitionAxis`
 * returns null and the slide would otherwise clip (the ring). This module is the other
 * answer: re-author the one overflowing slide as a short, deliberate SEQUENCE that the
 * layout OWNS. Every layout shares ONE accent cover→content finish (the split-panel
 * treatment the maintainer set as the fidelity bar — "a split must read as the same deck,
 * just more of it"): a cover, then the content windowed beneath, all in the deck's own
 * vocabulary. The per-layout strategies (`carouselize` dispatcher) differ only in what
 * they parse and how the body flows; `coverWindow` is the shared cover+window builder.
 *
 * Operates POST-render on the already-assembled section (like auto-split's `splitDoc`):
 * it parses the rendered DOM, carries the stable chrome (<header>/<footer>), and re-emits
 * the role sections. Returns null when the section doesn't parse as the expected shape,
 * so the caller leaves it for the ring rather than emitting a broken sequence. Pure & fs-free.
 */

const { directChildren, countAxis, evenGroups, groupSizes } = require('./collections');
// Fluido's budget rescue cuts one over-budget member into runs (Fluid P1).
const { rescueRuns } = require('@laticent/fluido');
const { passageCuts, splitHtmlAtText, textOf } = require('./passage-sentences');
const { topLevelElements } = require('./coda');
// split-envelope's walker names each element and keeps its markup (`name`, `outer`), which the title's
// lede page reads; coda's returns the region spans the coda harvest needs.
const { topLevelElements: envelopeTopLevel } = require('./split-envelope');
const { findMatchingClose } = require('@laticent/ordito');
const { removeTags } = require('@laticent/ordito');
const { safeName } = require('./relationship');
const { findLabel } = require('./slot-label-lift');
// The universal COVER → BODY → CLOSING envelope + the section-assembly primitives it
// shares with this module (§0a; HARD RULE #1 — one cover mechanism, not two).
const {
  splitEnvelope, closingPage, closingPageFromMaterial, balancedPerPage, readCover, coverSection, roleOpenTag, chromeOf, footerCell, stripChrome, introOf, deriveAxis,
  splitRegions, trailingMaterialOf, trailingSlotMaterialOf, withRole, removeSpans, readMasthead, classOf, foldBeats, ledeOwnPage,
  headedListGroups, withGroupOrdinals, HEADED_GROUP_LAYOUTS, ledeGroups,
} = require('./split-envelope');
// The stage cell's own bounds — a math slide's structure lives INSIDE `.cell-stage`, and the
// two bespoke arms below must not read a `<blockquote>` from the coda cell beside it.
const { extractStage } = require('./below-note');
const { firstSpanText } = require('./literal-spans');

// ── extraction from the rendered section inner ────────────────────────────────

const grab = (html, re) => {
  const m = html.match(re);
  return m ? m[1].trim() : null;
};

// A member's title: the inner HTML of its engine label (`<span class="lat-label">`, the slot-label
// lift's wrapper), read as a balanced element. It used to be the member's first `<strong>`, so an
// author's `- **6** again` made "6" the title and dropped "again" (R4, W3 of the 2026-11-19
// deterministic-authoring audit): bold is emphasis, never structure. Balanced, as before — a lazy
// regex stopping at the first close is what once left a tag open across every later slide
// (followups.d 2953-p2).
const labelTitle = (li) => {
  const label = findLabel(li);
  return label ? label.inner.trim() || null : null;
};

// A LOOSE list's `<p>` wrapper, off. Blank lines between items is ordinary authoring, and
// markdown-it then wraps each item's content in `<p>`. Both of this file's member readers put
// that content inside a `<span>` — `.split-pt-t` for the title, `.split-pt-b` / `.split-pt-line`
// for the body — where a block-level `<p>` computes `display: block` and breaks the line the
// span exists to hold together.
//
// WHAT THIS DOES NOT DO, because an earlier comment here, its test and its changelog entry all
// claimed it did: the browser does NOT close the span and reparent the paragraph. Measured in
// real Chromium over `setContent` — `<span class="split-pt-t"><p>…</p></span>` parses with the
// `<p>` still inside the span, and the label stays in its row. `<p>` is not phrasing content, so
// the markup is invalid per spec, and Chromium's parser does not act on that here. The reason to
// unwrap is the layout one above, and only that one. Found by the HARD RULE #25 checker.
//
// ONE paragraph spanning the whole string, or nothing: a value holding two paragraphs is not a
// wrapper to peel, and flattening the pair would silently join two blocks into one line.
//
// THE "ONLY ONE" TEST IS ON `<p` WITH A TAG-NAME BOUNDARY, not on the substring `<p`. The first
// cut used `v.indexOf('<p', 1) < 0`, which also matches `<pre>`, `<picture>` and `<param>` — so
// a title reading ``Label `z` `` with a fenced sample in it was never unwrapped, silently and
// for a reason the docblock did not mention. `<pre>` inside a list item is authorable.
//
// AND AN EMPTY WRAPPER IS LEFT ALONE. `<p></p>` unwraps to `''`, and `readPoints` / `readSubjects`
// filter members on `title && body` — so peeling an empty paragraph turns a member that survived
// into one that is DROPPED. Conservation beats tidiness: an empty wrapper is returned as it came,
// and the member is still a member. Both found by the HARD RULE #25 checker.
const ONLY_INNER_P = /<p(?=[\s/>])/g;
const unwrapLoneParagraph = (html) => {
  const v = String(html || '').trim();
  if (!/^<p\b[^>]*>[\s\S]*<\/p>$/.test(v)) return v;
  if ((v.match(ONLY_INNER_P) || []).length !== 1) return v;
  const inner = v.replace(/^<p\b[^>]*>/, '').replace(/<\/p>$/, '').trim();
  return inner === '' ? v : inner;
};

// A subject's prose body: the nested <ul>'s direct <li> children, joined. Using
// directChildren (not a span-to-last-</li> regex) keeps a multi-bullet body from
// leaking literal `</li><li>` into the article prose. Returns the joined text or null.
function subjectBody(li) {
  const m = li.match(/<(ul|ol)\b/); // <ul> OR <ol> — a nested ordered body must not vanish
  if (!m) return null;
  const tag = m[1];
  const at = li.indexOf(`<${tag}`);
  const open = li.indexOf('>', at) + 1;
  const [span] = directChildren(li.slice(at), tag);
  if (!span) return null;
  const body = li.slice(open, at + span.end - `</${tag}>`.length);
  // `unwrapLoneParagraph` per bullet, for the reason it states: the body lands inside
  // `.split-pt-b` / `.split-pt-line`, the same span shape the title lands in, so a loose list's
  // wrapper has to come off on BOTH halves of a member. The title-only fix shipped first and
  // left this one — a member's two halves held to different standards, which is the same defect
  // this reader was already carrying for a different reason.
  const bullets = directChildren(body, 'li')
    .map((s) => unwrapLoneParagraph(body.slice(s.start, s.end).replace(/^<li[^>]*>/, '').replace(/<\/li>$/, '')));
  if (!bullets.length) return null;
  // EACH SUB-BULLET KEEPS ITS OWN LINE. Joining them with a bare space fused fields the author
  // wrote as separate ones: `list-tabular` authors a row as `- Term` / `  - what it measures` /
  // `  - how it scores`, and the join rendered "Penalizes signals that swing Also penalizes the
  // early-warning ones" — one run-on clause a reader has to re-parse, on a slide whose own title
  // promises "what they measure, and how they score". Measured on a real split; found by the
  // QUALITY BAR sweep, not by any gate (conservation is satisfied — every word is present, and
  // the words are the only thing it counts).
  //
  // A single bullet stays bare, so the common case emits exactly the markup it did before.
  return bullets.length === 1
    ? bullets[0]
    : bullets.map((b) => `<span class="split-pt-line">${b}</span>`).join('');
}

// The subject body <ul> is the first top-level list AFTER the masthead cell. Each
// direct <li> is one subject (label in `.lat-label`, prose in a nested <ul>). Returns
// [{ label, body }, …] (≥ 2 — compare-prose's two-up, or a 3-option decision) or null.
function readSubjects(inner) {
  const afterMast = inner.replace(/<div class="cell-masthead">[\s\S]*?<\/div>\s*<\/div>/, '');
  const ulAt = afterMast.indexOf('<ul');
  if (ulAt < 0) return null;
  const ulEnd = afterMast.indexOf('>', ulAt) + 1;
  const [span] = directChildren(afterMast.slice(ulAt), 'ul');
  if (!span) return null;
  const body = afterMast.slice(ulEnd, ulAt + span.end - '</ul>'.length);
  const subjects = directChildren(body, 'li')
    .map((s) => {
      const li = body.slice(s.start, s.end);
      return { label: labelTitle(li), body: subjectBody(li) };
    })
    .filter((s) => s.label && s.body);
  return subjects.length >= 2 ? subjects : null;
}

// ── role-section assembly ─────────────────────────────────────────────────────
// `roleOpenTag` (swap the layout class for the split role's) and `chromeOf` (the
// header/footer Form chrome carried onto every frame) live in split-envelope.js —
// the plain-partition path needs the identical primitives, so they have one home.

// ── feature-cover strategy (split-panel) ──────────────────────────────────────
// split-panel is ASYMMETRIC — a featured left panel (watermark / eyebrow / heading +
// lede) beside a right-side list of supporting POINTS. In a tall box the feature panel
// is too heavy to sit beside its points, so the `feature-cover` recipe gives the
// feature its own cover, then flows the points onto clean pages under a running header
// (the SP3 treatment the maintainer picked). The points paginate `perPage` at a time.

// The supporting points: the first list in the right panel, each <li> a title (`.lat-label`)
// + a nested body. Reuses subjectBody so a multi-bullet point can't leak markup.
function readPoints(html) {
  const m = html.match(/<(ul|ol)\b/);
  if (!m) return null;
  const tag = m[1];
  const at = html.indexOf(`<${tag}`);
  const open = html.indexOf('>', at) + 1;
  const [span] = directChildren(html.slice(at), tag);
  if (!span) return null;
  const body = html.slice(open, at + span.end - `</${tag}>`.length);
  const points = directChildren(body, 'li')
    .map((s) => {
      const li = body.slice(s.start, s.end);
      return { title: labelTitle(li), body: subjectBody(li) };
    })
    .filter((p) => p.title && p.body);
  return points.length ? points : null;
}

// The lede is a framing <p> that is NOT the eyebrow's <code> wrapper. Variants put it
// in different panels: default/metric/steps in panel-left (after the heading), watermark
// in panel-right (after the subhead). Prefer left, fall back to right; skip any <p> that
// wraps a <code> (the watermark variant's eyebrow). Returns inner HTML (keeps inline em).
function readLede(left, right) {
  for (const block of [left, right]) {
    for (const m of block.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
      if (!/<code\b/.test(m[0]) && m[1].trim()) return m[1].trim();
    }
  }
  return null;
}

// Parse split-panel's rendered DOM into { watermark, eyebrow, heading, subtitle, lede, points }.
// The eyebrow renders as <span class="panel-eyebrow"> (default/metric/steps) or <code>
// (watermark); both live in panel-left. The `subtitle` is panel-right's own <h3> subhead —
// authored text this reader did not read at all, so `feature-cover` DROPPED it outright
// (found by the rule-6 conservation gate). It is masthead material, so it rides the cover.
// The feature panel's masthead: the panel split at `.panel-right`, its heading, watermark, eyebrow,
// subtitle and lede. Shared by `readFeature` and the seam split, so each pattern exists once.
function readFeatureMast(inner) {
  const rightAt = inner.indexOf('<div class="panel-right"');
  if (rightAt < 0) return null;
  const left = inner.slice(0, rightAt);
  const right = inner.slice(rightAt);
  return {
    left,
    right,
    heading: grab(left, /<h2[^>]*>([\s\S]*?)<\/h2>/),
    watermark: grab(left, /<div class="watermark">([\s\S]*?)<\/div>/),
    eyebrow: grab(left, /<span class="panel-eyebrow">([\s\S]*?)<\/span>/) || firstSpanText(left, '<code>', '</code>'),
    subtitle: grab(right, /<h3[^>]*>([\s\S]*?)<\/h3>/),
    lede: readLede(left, right),
  };
}

function readFeature(inner) {
  const mast = readFeatureMast(inner);
  if (!mast) return null;
  const points = readPoints(mast.right);
  if (!mast.heading || !points) return null;
  const { left, right, ...feat } = mast;
  return { ...feat, points };
}

// Shared cover → windowed-items builder for the cover strategies. Emits a COVER (an
// accent field: optional watermark/eyebrow + heading + optional lede), then the items
// flow `perPage` at a time under a running header. `cls(role)` maps a role to the
// section class string, so each layout keeps its own scoping while sharing the finish
// — the continuity the maintainer approved on split-panel, reused verbatim.
function coverWindow(openTag, cover, items, chrome, perPage, cls, layoutName) {
  const { header } = chrome;
  // `layoutName` is PASSED to `roleOpenTag`, not left to be inferred from `klass`: two of this
  // file's role strings are literals that do not contain the layout token (`compare-prose`
  // renders `compare-split-*` classes), so the inference fell to dropping token zero and lost
  // the author's modifier. See `roleOpenTag`'s docblock.
  const wrap = (klass, first, body, role = first ? 'cover' : 'body') => `${roleOpenTag(openTag, klass, first, role, layoutName)}${header}${body}${footerCell(openTag, chrome)}</section>`;
  const out = [];
  const wm = cover.watermark ? `<div class="split-feat-bleed" aria-hidden="true"><div class="split-feat-wm">${cover.watermark}</div></div>` : '';
  const eye = cover.eyebrow ? `<div class="split-feat-eye">${cover.eyebrow}</div>` : '';
  // The subtitle slot mirrors `coverSection`'s (split-envelope.js) — the two cover builders
  // carry the same masthead material in the same order (HARD RULE #1).
  const sub = cover.subtitle ? `<div class="split-feat-sub">${cover.subtitle}</div>` : '';
  // `ledePage` (the measured split saw this cover overflow, fit-measure.js): the lede leaves the cover
  // for a page of its own, right after it, so the cover keeps the title at reading size.
  const ledeOwn = !!(cover.ledePage && cover.lede);
  const lede = cover.lede && !ledeOwn ? `<div class="split-feat-lede">${cover.lede}</div>` : '';
  // The cover's semantic lead-in INTO the next slide — the layout declares it in its
  // manifest `split.intro` (e.g. "Two readings", "The reasoning"), `{n}` → item count.
  const lead = cover.intro ? `<div class="split-cover-lead">${cover.intro}</div>` : '';
  out.push(wrap(cls('cover'), true, `${wm}${eye}<div class="split-feat-h">${cover.heading}</div>${sub}${lede}${lead}`));
  if (ledeOwn) {
    // A lede longer than its page continues on the next (`ledeCont`; owner, 2026-11-17, D1), cut at a sentence break
    // (split-envelope.js `ledeGroups`). `cover.lede` is a paragraph's INNER html, a text run that may hold inline
    // elements, so it goes whole: read as top-level elements, every word outside a `<strong>` or `<em>` was dropped
    // (final checker, 2026-11-17).
    const groups = ledeGroups([cover.lede], cover.ledeCont | 0);
    for (const g of groups) out.push(wrap(cls('lede'), false, `<div class="split-runhead">${cover.heading}</div><div class="split-lede-page">${g.join('')}</div>`));
  }
  // Whole pages a strategy hands over as-is (`cover.pages`, [role, body]): the seam split of a layout
  // with no list of members, e.g. split-panel `qr`'s code page.
  for (const [role, body] of cover.pages || []) out.push(wrap(cls(role), false, `<div class="split-runhead">${cover.heading}</div>${body}`));
  // ONE member per page. A recipe that declares `split.perPage` still passes it, and every
  // recipe in the catalog now declares 1 — but the FALLBACK used to be 3, so a new recipe that
  // forgot to declare one would have packed silently. The single-element rule is not a property
  // of what each manifest happens to say (2026-09-01).
  const per = Number.isInteger(perPage) && perPage > 0 ? perPage : 1;
  const runhead = `<div class="split-runhead">${cover.heading}</div>`;
  // `per` is a CEILING; chunking `i += per` treated it as a chunk size and left a runt last
  // page (4 items at 3 → 3+1) for `feature-cover` (split-panel) and `cover-rows`
  // (list-tabular), the two callers that pass a `perPage` above 1. `evenGroups` spreads the
  // items over the same page count so no page exceeds the ceiling and none is a runt — the
  // same distribution `partitionAxis` now applies on the plain path (HARD RULE #15, one
  // pacing rule). Closes #1194.
  // A MEASURED plan (`perPage` an array of page sizes from `@laticent/fluido`'s `pack`) paces the
  // run when it places exactly these items; any other plan falls back to the ceiling above.
  // No items, no pages of them: a seam split hands its pages over in `cover.pages` instead.
  const sizes = !items.length ? [] : (Array.isArray(perPage) && groupSizes(items.length, perPage)) || evenGroups(items.length, per);
  let i = 0;
  for (const size of sizes) {
    const rows = items
      .slice(i, i + size)
      // The body span is emitted only when the member HAS a body. Interpolating a null body
      // printed the literal string "null" onto the page, which is what a bodyless member would
      // have rendered the moment `readRows` stopped dropping them.
      .map((p) => {
        const t = `<span class="split-pt-t">${p.title ?? p.label}</span>`;
        return `<li>${t}${p.body ? `<span class="split-pt-b">${p.body}</span>` : ''}</li>`;
      })
      .join('');
    out.push(wrap(cls('points'), false, `${runhead}<ul class="split-pts">${rows}</ul>`));
    i += size;
  }
  return out;
}

function featureCoverSections(openTag, feat, chrome, recipe, layoutName) {
  return coverWindow(openTag, { ...feat, intro: introOf(recipe, feat.points.length), ledePage: recipe.ledePage === true, ledeCont: recipe.ledeCont | 0 }, feat.points, chrome, recipe.plan || recipe.perPage, (role) => `content split-panel-split split-panel-${role} form`, layoutName);
}

// ── cover-rows strategy (list-tabular) ────────────────────────────────────────
// list-tabular is an <ol> of row-<li>s — read-across lives WITHIN a row (label · what
// it measures · how it scores), intact when split BETWEEN rows. The maintainer picked
// the same cover→content finish as split-panel: the title gets an accent cover, then the
// rows flow on clean pages. Each row's label is the leading text before its nested list;
// the body is the nested items joined (reusing subjectBody, so inline <em> survives).
// Does a fragment carry any visible text? The membership test for a re-authored member, which
// may legitimately be nothing but an inline `<code>` chip.
const visibleOf = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function readRows(inner) {
  const afterMast = inner.replace(/<div class="cell-masthead">[\s\S]*?<\/div>\s*<\/div>/, '');
  const m = afterMast.match(/<(ul|ol)\b/);
  if (!m) return null;
  const tag = m[1];
  const at = afterMast.indexOf(`<${tag}`);
  const open = afterMast.indexOf('>', at) + 1;
  const [span] = directChildren(afterMast.slice(at), tag);
  if (!span) return null;
  const body = afterMast.slice(open, at + span.end - `</${tag}>`.length);
  const rows = directChildren(body, 'li')
    .map((s) => {
      const li = body.slice(s.start, s.end);
      const liInner = li.slice(li.indexOf('>') + 1, li.lastIndexOf('</li>'));
      const sub = liInner.search(/<(ul|ol)\b/);
      // THE TITLE KEEPS ITS INLINE MARKUP. It used to be flattened with
      // `.replace(/<[^>]+>/g, '')`, which threw away the `<code>` chip that IS the register's
      // second column — a `list-tabular def` row authored `1. Label \`Term\`` reached its split
      // page as the bare word "Label". The body span never flattened (it comes from
      // `subjectBody`), so one member's two halves were held to different standards. Nothing
      // downstream needs text: `labelOf` (lib/core/relationship.js) reads `.split-pt-t` through
      // `textOf`, which strips tags itself.
      // A loose list's `<p>` wrapper comes off here and in `subjectBody` — see
      // `unwrapLoneParagraph` for what it does and, more usefully, for what it does NOT do.
      const title = unwrapLoneParagraph(sub >= 0 ? liInner.slice(0, sub) : liInner);
      return { title, body: sub >= 0 ? subjectBody(li) : null };
    })
    // A ROW WITH NO CLAUSE IS STILL A ROW. The filter used to require `r.body`, so a FLAT
    // register — `1. Coverage \`98.4% of policies\``, no nested clause — yielded zero rows and
    // the strategy declined: 5 of `list-tabular`'s 14 variants (metric, register, solid,
    // outline, fit-meta) never split at all, measured on the component's own gallery at
    // portrait. Worse, a MIXED list lost its flat rows silently — they were dropped from the
    // member set while the strategy still succeeded on the rest, and the rule-6 conservation
    // gate is a containment check, so a shortfall of this shape is exactly what it reports
    // only when the whole strategy runs. `title` alone is the membership test now; a bodyless
    // member renders without its body span (`coverWindow`).
    .filter((r) => visibleOf(r.title));
  return rows.length ? rows : null;
}

// ── cover-code strategy (compare-code) ────────────────────────────────────────
// compare-code is two labeled code blocks read across. Code can't reflow into a
// name+body row, so the split is a cover (the comparison title) then ONE code block per
// page at full width under its label — the same accent cover, a code-native body.
function readCode(inner) {
  const colsAt = inner.indexOf('<div class="code-cols">');
  if (colsAt < 0) return null;
  const head = inner.slice(0, colsAt);
  const heading = grab(head, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const colsOpen = inner.indexOf('>', colsAt) + 1;
  const [colsSpan] = directChildren(inner.slice(colsAt), 'div');
  if (!colsSpan) return null;
  const colsBody = inner.slice(colsOpen, colsAt + colsSpan.end - '</div>'.length);
  const cols = directChildren(colsBody, 'div')
    .map((s) => {
      const col = colsBody.slice(s.start, s.end);
      const preAt = col.indexOf('<pre');
      // Grab the label <code> from the column HEAD (before the <pre>) so a label-less
      // column can never grab the first line of the code body as its runhead.
      return { label: firstSpanText(preAt >= 0 ? col.slice(0, preAt) : col, '<code>', '</code>'), pre: (col.match(/<pre[\s\S]*?<\/pre>/) || [''])[0] };
    })
    .filter((c) => c.pre);
  if (!heading || cols.length < 2) return null;
  return { heading, eyebrow: firstSpanText(head, '<code>', '</code>'), cols };
}

function coverCodeSections(openTag, code, chrome, intro, layoutName) {
  const { header } = chrome;
  const wrap = (klass, first, body, role = first ? 'cover' : 'body') => `${roleOpenTag(openTag, klass, first, role, layoutName)}${header}${body}${footerCell(openTag, chrome)}</section>`;
  const out = [];
  const eye = code.eyebrow ? `<div class="split-feat-eye">${code.eyebrow}</div>` : '';
  const lead = intro ? `<div class="split-cover-lead">${intro}</div>` : '';
  out.push(wrap('content compare-code-split compare-code-cover form', true, `${eye}<div class="split-feat-h">${code.heading}</div>${lead}`));
  code.cols.forEach((c) => {
    out.push(wrap('content compare-code-split compare-code-block form', false, `<div class="split-runhead">${c.label || ''}</div>${c.pre}`));
  });
  return out;
}

// ── cover-paginate strategy (the dense list / legal batch) ────────────────────
// Unlike the read-across strategies (which re-author the body into split-pts rows or
// one-block-per-page), these layouts CAN paginate between their native members — a list
// of cards, a table of rows — they just shouldn't drop the reader in cold. cover-paginate
// gives them the same accent COVER lead-in as the read-across family, then flows the
// layout's OWN native cards on body pages, never flattened: `partitionAxis` does the body
// split (the heading and a table's <thead> repeat per page, an <ol> is renumbered), and
// each body page carries the `lat-split-native` marker so a body page that STILL overflows
// paginates again rather than growing a second cover (the re-split guard in auto-split.js).
// The shared accent cover is `coverSection` (split-envelope.js) — the SAME field the
// plain-partition path opens with (§0a), fed by the same `readCover` masthead reader
// (eyebrow · title · subtitle · lede).

// ── cover-cards strategy (table portrait — the RESHAPE move) ───────────
// A wide read-across <table> can't paginate its way out of HORIZONTAL overflow: rows divide
// vertically, but the overflow is across the COLUMNS. In a portrait box it RESHAPES — each
// data ROW becomes a card, the column headers become the card's field labels
// ("Build: … / Buy: … / Delay: …"). Cards stack and paginate, so the same accent cover →
// content finish fits a phone with no datum dropped (axiom 4) and no shrink (the portrait
// type floor). The cover keeps the engine id; body pages drop it (never duplicate an id).
// See engineering/decisions/2026-06-25-retire-landscape-locks-portrait-everything.md.
function parseTable(inner) {
  const tableAt = inner.search(/<table\b/);
  if (tableAt < 0) return null;
  const head = inner.slice(0, tableAt);
  const heading = grab(head, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const theadHtml = (inner.match(/<thead[\s\S]*?<\/thead>/) || [''])[0];
  // Header cells — the column subjects. The first <th> is the row-label column (often
  // empty); kept so headers and cells align by index.
  const headers = [...theadHtml.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].trim());
  const bodyHtml = (inner.match(/<tbody[\s\S]*?<\/tbody>/) || [''])[0] || inner.slice(tableAt);
  const rows = [...bodyHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((m) => [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].trim()));
  if (!heading || headers.length < 2 || rows.length < 1) return null;
  return { head, heading, headers, rows };
}

function coverCardsSections(openTag, inner, chrome, recipe, layoutName) {
  const table = parseTable(inner);
  if (!table) return null;
  const { heading, headers, rows } = table;
  // Each ROW → a card: title = the row-label cell (first <td>); fields = the remaining
  // cells paired with their column header. A card with no subject cells is dropped.
  const cards = rows
    .map((cells) => ({
      title: removeTags(cells[0] || '').trim(),
      fields: cells.slice(1).map((v, i) => ({ label: headers[i + 1] || '', value: v })).filter((f) => f.value !== ''),
    }))
    .filter((c) => c.title && c.fields.length);
  if (cards.length < 2) return null;
  const { header } = chrome;
  // The cover carries the slide's whole masthead — including the framing lede, which
  // the transposed card bodies replace and would otherwise DROP entirely (§0a).
  const mast = readCover(inner, 'row');
  if (!mast) return null;
  // The trailing key-insight blockquote / below-note, hoisted the same way the plain
  // envelope does (§0a) — found by a second pass over the carousel strategies: this
  // reshape built its cards from the table ALONE, so a trailing insight or note simply
  // never made it into any page and vanished (confirmed on a real render). `splitRegions`
  // is the SAME extraction `splitEnvelope` uses (HARD RULE #15), so it finds the
  // identical spans regardless of which strategy is re-authoring the body.
  const regions = splitRegions(inner, 'row');
  const cover = coverSection(openTag, chrome, { ...mast, intro: introOf(recipe, cards.length) }, layoutName);
  const idless = openTag.replace(/\s+id="[^"]*"/, '');
  const bodyTag = withRole(idless.replace(/(\sclass=")([^"]*)(")/, (_, a, c, b) => `${a}${c} lat-split-cards${b}`), 'body');
  // A transposed card is far taller than its source row, and grows with the column (field)
  // count — so size the page by DENSITY, not a fixed count: fewer taller cards per page. A
  // deterministic cut that keeps a 4-field card page inside a portrait box without needing a
  // measure pass (a pathologically long value still rings — move 4). The manifest `perPage`
  // caps the sparsest case so a 2-field card page never grows past it.
  const fieldCount = Math.max(1, headers.length - 1);
  const cap = Number.isInteger(recipe.perPage) && recipe.perPage > 0 ? recipe.perPage : 4;
  const density = Math.max(1, Math.min(cap, fieldCount <= 2 ? 4 : fieldCount === 3 ? 3 : 2));
  // …then BALANCED against that density ceiling, the same pacing rule the plain path and
  // `cover-paginate` use (§0b: a uniform count, never a greedy chunk). The density figure
  // above is a CEILING, so feeding it straight to `i += per` left the last page a runt —
  // 4 three-field rows came out 3+1, the exact "jarring uneven slides" this branch fixes
  // everywhere else (caught by LOOKING at the re-rendered demo deck, not by a test).
  // `balancedPerPage` never returns more than the ceiling, so the density intent that
  // keeps a tall card page inside a portrait box is preserved: 4 at 3 → 2+2, both ≤ 3.
  const runhead = `<div class="split-runhead">${heading}</div>`;
  const pageInners = [];
  // `evenGroups` against the density CEILING — it both normalizes the page count and spreads
  // the cards, so `balancedPerPage` + a greedy `i += per` (which still left 3+1 whenever the
  // ceiling didn't divide the count) is no longer needed here.
  let i = 0;
  for (const size of evenGroups(cards.length, density)) {
    const group = cards
      .slice(i, i + size)
      .map((card) => {
        const dl = card.fields.map((f) => `<div class="ct-field"><dt>${f.label}</dt><dd>${f.value}</dd></div>`).join('');
        return `<article class="ct-card"><h3 class="ct-card-title">${card.title}</h3><dl class="ct-card-fields">${dl}</dl></article>`;
      })
      .join('');
    pageInners.push(`${header}${runhead}<div class="ct-cards">${group}</div>${footerCell(openTag, chrome)}`);
    i += size;
  }
  // The NOTE does not ride a card page. It closes the run beside the key insight, on the
  // CLOSING page below — the same placement every other path takes since 2026-09-01. This
  // arm kept the retired 2026-07-26 rule ("rides the LAST card page, one size down") for one
  // change longer than the rest, which is exactly the drift a shared kernel exists to stop:
  // `cover-cards` re-authors its own body from a transposed table, so it never went through
  // `splitEnvelope` and the placement change did not reach it.
  const pages = pageInners.map((pageInner) => `${bodyTag}${pageInner}</section>`);
  const result = [cover, ...pages];
  // CLOSING — the note AND the key insight, together, on the run's last page (2026-09-01).
  // `closingPage` needs the resolved regions this path already has, so it is the same builder
  // the plain envelope uses rather than a second one for the transposed shape (HARD RULE #1).
  if (regions && (regions.insight.length || regions.note.length)) result.push(closingPage(openTag, inner, regions));
  return result;
}

function coverPaginateSections(openTag, inner, chrome, recipe, ratio, layoutName) {
  // Rule 1 — the RENDERED structure decides, not the recipe's declared axis.
  const axis = deriveAxis(inner) === 'row' ? 'row' : 'item';
  const count = countAxis(inner, axis);
  // `###` groups each over a list (regulatory-update `diff-bands`): the groups are the members, cut on a
  // measured plan between groups, each heading carrying its ordinal (split-envelope.js `headedListGroups`).
  // Before any list, even one of two or more: paging that one list repeated every other group on each page.
  if (axis === 'item' && HEADED_GROUP_LAYOUTS.includes(layoutName) && Array.isArray(recipe.plan) && headedListGroups(inner)) {
    return splitEnvelope(openTag, withGroupOrdinals(inner), chrome, { axis: 'block', per: recipe.plan, recipe, layoutName, foldCoda: recipe.foldCoda === true });
  }
  if (count < 2) return null;
  // Per-page cut: the manifest `perPage` is the author's portrait-COMFORTABLE count (the
  // common overflow case is a tall/portrait box). A reflowing multi-column layout can pack
  // the original tighter than the single-column split, so the measured overflow ratio can
  // UNDER-count the pages needed — use it only to cut FURTHER (denser), never looser, so the
  // body lands in one balanced pass with the native heading intact.
  const manifestPer = Number.isInteger(recipe.perPage) && recipe.perPage > 0 ? recipe.perPage : 4;
  const ratioBased = ratio > 1 ? Math.max(1, Math.floor((count / ratio) * 0.82)) : manifestPer;
  // Balanced against that ceiling, so the last body page is never a runt — the same
  // pacing rule the plain path uses (§0b: a fixed UNIFORM count, not a greedy chunk).
  // A MEASURED plan (`fit: pack`, 2026-10-28-fit-everywhere-model.md §16) names the pages itself,
  // and is taken only when it places every member once (`groupSizes`); otherwise today's pacing.
  const planned = Array.isArray(recipe.plan) && groupSizes(count, recipe.plan) ? recipe.plan : null;
  const per = planned || balancedPerPage(count, Math.min(manifestPer, ratioBased));
  // The SHAPE (cover → native body pages → optional closing) is the universal envelope
  // — this strategy only resolves the axis + the per-page pacing (§0a, §8 rule 9).
  return splitEnvelope(openTag, inner, chrome, { axis, per, recipe, layoutName, foldCoda: recipe.foldCoda === true });
}

// ── redline-blocks strategy (redline portrait — the SPLIT after COLLAPSE) ──────
// A redline collapses its .split/.three-col columns to a stacked column in portrait (CSS).
// When that stack is STILL too tall for one slide, give each block its own slide: OLD on one,
// NEW (with the note/why list riding) on the next, the heading + citation repeated for
// context. The OLD/NEW identity rides explicit rl-old/rl-new classes — one block per slide,
// so :nth-of-type can't carry it. Needs ≥2 blockquotes (the default / .annotated single
// passage has nothing to split BETWEEN, so it returns null → left for the ring; we never
// split a passage mid-sentence). If the NEW+note slide is itself too tall it rings (a single
// passage taller than the phone is a genuine floor case). See
// engineering/decisions/2026-06-25-retire-landscape-locks-portrait-everything.md.
/**
 * The section's trailing BEATS — the key insight and the below-note — as spans.
 *
 * The three NATIVE strategies (`redline-blocks`, `kanban-lanes`, `roadmap-horizons`) do not
 * re-author their body — they re-emit SLICES of the source, which is what makes them robust
 * against whatever chrome their component family emits. The same property makes them sweep up
 * the slide's trailing material: everything after the last lane / card / passage rides the
 * slice, and the slice is repeated on every page. Measured on a two-lane `kanban`, a key
 * insight printed on both lanes AND on the closing page — three copies of one blockquote.
 *
 * That is FM-2 duplication, and the conservation gate is structurally blind to it: a multiset
 * containment check only ever reports a shortfall, so counts that RISE always pass. So the
 * strip is here rather than a gate: the beats belong to the run's closing page, and a strategy
 * that re-emits source has to hand them over rather than copy them.
 *
 * The five re-authoring strategies need no strip — they build their pages from parsed parts
 * (`readFeature`, `readSubjects`, `readRows`, `readCode`) and never copy the trailing region at
 * all, which is the same fact that made them DROP it before the dispatcher hoisted it.
 * `cover-paginate` and `cover-cards` need no strip either: they resolve the regions themselves
 * and build their own `closingPage` from them.
 */
function trailingBeatsOf(inner, cls) {
  const { insight, note } = trailingSlotMaterialOf(inner, cls);
  return [...insight, ...note];
}

/** `trailingBeatsOf`, applied: the inner with its beats removed. */
function withoutTrailingBeats(inner, cls) {
  const beats = trailingBeatsOf(inner, cls);
  return beats.length ? removeSpans(inner, beats) : inner;
}

/**
 * The NATIVE SLICE kernel — one member per page, by re-emitting slices of the source.
 *
 * `kanban-lanes` and `roadmap-horizons` were the same forty lines twice, and every fix
 * this session had to be made in both (the doubled `<header>`, the `.cell-footer`
 * counted as a member, the trailing beats riding every page). A third and fourth copy
 * would have made that four places, so the shape is a function and the strategies are
 * its arguments — HARD RULE #15, and #1: one place for the transform.
 *
 * WHAT IT DOES, and why this shape is robust. It never parses the component's anatomy.
 * It finds the CONTAINER holding the members, keeps everything before it OPEN as a
 * `prefix` and everything after the last member as a `suffix`, and emits one page per
 * member as `prefix + member + suffix`. Whatever chrome the component family wraps
 * around the members — a chart header, a status key, a figure — is preserved verbatim
 * because it was never understood, only copied.
 *
 * The four rules the copies each had to learn, now learned once:
 *
 *  1. STRIP THE TRAILING BEATS FIRST, AND NEVER HONOR A `coda.claims` HERE. `suffix` is
 *     everything after the last member and rides every page, so a beat left in it prints once
 *     per member AND on the closing page (measured: 2 lanes, 3 copies; a three-card roadmap
 *     printed its below-note 3 times). That is why the class is NOT passed to the strip: a
 *     claim means "this layout renders the beat itself", which is only true while the layout's
 *     own page ships whole. See MEMBER_CLAIM_STRATEGIES.
 *
 *     AN EARLIER VERSION OF THIS COMMENT CLAIMED THE ROADMAP CASE LOST THE BEAT ENTIRELY —
 *     "lands in neither prefix nor suffix and reaches no page at all". That is structurally
 *     impossible: `holdInner` runs to the end of `inner`, so the suffix is EVERYTHING after the
 *     last member, a coda docked beside `.cell-stage` included. The "zero copies" behind it was
 *     read from `pdftotext` on a page the engine was CLIPPING — the text was on the page and cut
 *     off, not missing. Duplication is the defect; loss was never one.
 *  2. STRIP THE SECTION'S OWN `<header>` FROM THE PREFIX. The prefix starts at index 0,
 *     so it carries the header; `${header}${prefix}` would then emit it twice.
 *  3. FILTER THE MEMBERS BY CLASS. Form docks the footer CELL *inside* the container, so
 *     taking every element child counts it as a member and emits a spurious final page
 *     holding nothing but a doubled footer (seen on a real render: 4 lanes → 5 pages).
 *  4. KEEP THE SUFFIX WHOLE — do not chrome-strip it. Each page needs a real
 *     `.cell-footer` for `repaginate` to re-stamp. That is also why a native strategy
 *     must NOT append `chrome.footer` / `chrome.rail` the way the re-authoring cover
 *     strategies do: it would be the second copy.
 *  5. NAME THE MEMBER, because nothing downstream can. The forward pointer is built by
 *     `applyRelationshipSignals`, which resolves a page's members with `membersIn` — the
 *     first `<ul>`/`<ol>` on the page and its `<li>` children. That proxy holds for a page
 *     whose body IS a list and breaks on a native slice, where the page holds ONE member
 *     that may contain lists of its own. Measured on `examples/portrait-roadmap.md`: the
 *     first list on a phase page is `ul.horizon-rows` INSIDE the card, so every pointer
 *     named a workstream row instead of the phase — "next: Signal Intake Scoring v2", two
 *     fields of one row run together, where the page it points at is titled "Q2". `kanban`
 *     builds its cards from `<div>`s, so `membersIn` found nothing and its runs carried no
 *     pointer at all. Only `journey` was right, and by luck: its vertical stack happens to
 *     be the first list on the page.
 *
 *     The splitter is the only thing that knows what it sliced, so it says so —
 *     `data-split-label` on the page, read in preference to the heuristic. A future
 *     strategy gets a correct pointer by naming its title class, not by teaching a shared
 *     kernel about its DOM.
 *
 * `spec` is `{ container, member, tag = 'div', containerTag = tag, min = 2, heading = true }`:
 *   · `container`    — the class of the element holding the members.
 *   · `member`       — the class of one member.
 *   · `tag`          — the element name of a MEMBER (`div` for a card or lane, `li` for a
 *                      list stage). Container children of any other name are skipped, which
 *                      is rule 3's mechanism as much as the class filter is.
 *   · `containerTag` — the element name of the CONTAINER, when it differs from the member's
 *                      (journey stacks `li.journey-vstage` inside `ol.journey-vstack`).
 *   · `min`          — fewest members that make a run; below it, null → the ring.
 *   · `heading`      — require an `h1`/`h2` in the prefix, so a page has something to say
 *                      what it is. Every current caller wants this.
 *   · `label`        — the class of the element inside a member that TITLES it. The page is
 *                      stamped `data-split-label` with that text, and `applyRelationshipSignals`
 *                      names the next page from it. Optional; without it a page falls back to
 *                      the shared `membersIn` heuristic, which is wrong here — see below.
 *
 * Returns the page array, or null when the section is not this shape (→ left for the
 * ring). Returning null is how a strategy scopes itself to ONE rendered form: `roadmap`
 * finds no `.horizons` grid in its table form, `journey` no `.journey-vstack` at
 * landscape, and both keep ringing there, untouched.
 */
/**
 * Stamp a native-slice page with the NAME of the member it carries (rule 5 above).
 *
 * Text only, entity-escaped, and capped: this rides an HTML attribute, and the label is author
 * content.
 *
 * THREE STATES, not two. No attribute means "this strategy names nothing" — a member with no
 * title element at all — and `applyRelationshipSignals` falls back to its own heuristic, which is
 * what every page did before this existed. An attribute with a value is the name. An EMPTY one
 * means the title was found and the label rules declined it, and the reader must NOT fall back
 * there: the heuristic is known to be wrong on these strategies (a `kanban` card names the first
 * row inside it), which is why the stamp exists.
 *
 * This docblock said the opposite for one commit — "a title that is empty once tags are stripped
 * is left unstamped rather than stamped blank" — describing the behavior the empty state
 * replaced. A comment that is wrong is worse than none (HARD RULE #30).
 */
function withMemberLabel(tag, memberHtml, labelClass) {
  if (!labelClass) return tag;
  // A member whose title element carries NO class — a `math theorem` card titles itself with a
  // leading `### heading`, styled positionally. Passing a TAG NAME finds
  // it, and everything after this point (depth-aware close, strip, decode, escape, cap) is
  // shared rather than copied into a fourth caller. Keyed on the `tag:` prefix so a class named
  // `strong` could never be read as a tag by accident.
  if (labelClass.startsWith('tag:')) {
    const name = labelClass.slice(4);
    // LEADING, not "anywhere in the member". The caller documents a leading title — a theorem
    // card is `> ### Definition.` (a leading `**Definition.**` until W3) — and an
    // unanchored match took the first `<strong>` in the body instead: a card written
    // `> A theorem about **compactness**.` labeled its page, and the previous page's forward
    // pointer, "compactness". Same defect `labelOf` records for its own `<strong>` read, and the
    // same fix: up to three opening tags may precede it, because markdown wraps a loose list
    // item's first run in a `<p>` and a card in a `<blockquote><p>`.
    const openAt = new RegExp(`^(?:\\s*<[a-z0-9]+\\b[^>]*>\\s*){0,3}<${name}\\b[^>]*>`, 'i').exec(memberHtml);
    if (!openAt) return tag;
    // `exec` on an anchored pattern reports index 0; the title's own open tag is the LAST one.
    const at = openAt[0].lastIndexOf('<');
    return withMemberLabelAt(tag, memberHtml, { index: at, 0: openAt[0].slice(at) }, name);
  }
  // The title element's OWN closing tag, found depth-aware. A lazy `([\s\S]*?)</[a-z0-9]+>`
  // stops at the first NESTED close instead: a lane titled `- **Backlog** and triage` renders
  // `<div class="kanban-column-header"><strong>Backlog</strong> and triage</div>` and labeled
  // itself "Backlog", so the pointer named half a title. `kanban` and `roadmap` both pass an
  // author's inline markup straight into the title (`kanban.transform.js` colHeader,
  // `roadmap.transform.js` headerText); `journey` escapes and strips first, which is why the
  // committed decks never showed it.
  const open = new RegExp(`<([a-z0-9]+)\\b[^>]*\\sclass="[^"]*(?<![\\w-])${labelClass}(?![\\w-])[^"]*"[^>]*>`, 'i')
    .exec(memberHtml);
  if (!open) return tag;
  return withMemberLabelAt(tag, memberHtml, open, open[1]);
}

/** The shared tail of `withMemberLabel`: slice the title's text, sanitize it, stamp it. */
function withMemberLabelAt(tag, memberHtml, open, elName) {
  // `findMatchingClose` wants the index OF the `<` and returns the index AFTER the close.
  const from = open.index + open[0].length;
  const end = findMatchingClose(memberHtml, elName, open.index);
  if (end < 0) return tag;
  const inner = memberHtml.slice(from, end - `</${elName}>`.length);
  // DECODE before re-escaping. The slice is rendered HTML, so an author's `&` is already
  // `&amp;` there; escaping again stores `&amp;amp;`, and the reader's single decode hands
  // the pointer a literal `&amp;`. One decode here, one escape below, one decode on read.
  // The tag strip is the KERNEL's (inside `safeName`), not a fourth hand-rolled copy of it. Three
  // copies of that one-liner in the test tree drew three high-severity CodeQL alerts for incomplete
  // multi-character sanitization; this was the fourth, and it went the same way rather than
  // waiting for its own alert. Strip THEN decode, never the reverse: decoding first would turn an
  // author's `&lt;script&gt;` into a real tag for the strip to miss.
  // `safeName`, not `textOf` — the SPLITTER's stamp is a label, so it owes the label rules.
  // `applyRelationshipSignals` hands this attribute to `labelOf` as an already-FLATTENED plain
  // string: `dropLeadEquations` finds no `.katex` span in it and `mathSafe`'s span-scoped test
  // returns −1, so both guards no-op. A theorem card titled `**$A \to B$ Theorem.**` shipped the
  // chip `A→B Theorem`, and one titled `**$f(x) = y$ Theorem.**` shipped `f(x)=y Theorem` — a
  // typed shape glyph and a raw equation, the two defects this branch's own docblocks say it
  // removed, through the arm this branch created. Declining leaves the page unstamped, which is
  // the fallback that already existed. (HARD RULE #25 checker, final pass; HARD RULE #18.)
  const text = safeName(inner)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  //
  // STAMPED BLANK, not left unstamped. The two are different answers and the reader tells them
  // apart: no attribute means "this strategy names nothing, use your heuristic"; an EMPTY one
  // means "I found the title and the label rules declined it". Falling through to the heuristic
  // in the second case would re-enable exactly what the stamp exists to override — on `kanban` it
  // names the first row inside the card rather than the card. The docblock's "left unstamped
  // rather than stamped blank" still holds for its own case, a member with NO title element,
  // which returns above before reaching here.
  const attr = text.slice(0, 120)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // A function replacer: `attr` is author text, and a string replacement expands `$&` in it.
  return tag.replace(/^<section\b/, () => `<section data-split-label="${attr}"`);
}

function nativeSliceSplit(openTag, rawInner, spec) {
  const { container, member, tag = 'div', containerTag = tag, min = 2, heading = true, label,
    recipe = null, layoutName = null, perPage = 1 } = spec;
  const inner = withoutTrailingBeats(rawInner);                     // rule 1 — no claim scope
  const open = inner.indexOf(`<${containerTag} class="${container}"`);
  if (open < 0) return null;
  const afterOpen = inner.indexOf('>', open) + 1;
  const chrome = chromeOf(inner);
  const prefix = stripChrome(inner.slice(0, afterOpen), chrome);    // rule 2
  if (heading && !grab(prefix, /<h[12][^>]*>([\s\S]*?)<\/h[12]>/)) return null;
  const holdInner = inner.slice(afterOpen);
  const memberRe = new RegExp(`^<${tag}\\b[^>]*\\sclass="[^"]*\\b${member}\\b`);
  const members = directChildren(holdInner, tag)                    // rule 3
    .filter((s) => memberRe.test(holdInner.slice(s.start, s.end)));
  if (!members || members.length < min) return null;
  const suffix = holdInner.slice(members[members.length - 1].end);  // rule 4
  const { header } = chrome;
  const baseCls = (openTag.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  const idless = openTag.replace(/\s+id="[^"]*"/, '');
  // A NATIVE-SLICE RUN OPENS ON A COVER, like every other run (owner's call, 2026-09-13).
  //
  // The four native strategies emitted `body` pages only, so a split `roadmap` opened straight
  // into "Phase 01 · Q1" while a split `content` slide beside it opened on the shared accent
  // field — two shapes for one operation, in the same deck. The 2026-09-01 record logged that
  // as an open question precisely because adding the cover is a real change: a page per run,
  // and a decision about what the cover says when the component's own heading already repeats
  // on every page. It says what every other cover says — the masthead, plus a derived lead-in
  // naming the first member, from the same `introOf`/`labelOf` the body pages use for "next:".
  //
  // It DECLINES rather than inventing one: no masthead, no cover, and the run is exactly what
  // it was. `heading: false` specs (none today) therefore keep their old shape by construction.
  //
  // A chart's LEAD paragraphs (`.chart-lead`, every paragraph after its subtitle) sit in the
  // prefix, so copied with it they printed once per member and never on the cover. They are
  // framing, like the envelope's lede (§0a): the cover carries them, and the body pages do not.
  const LEAD_RE = /<p class="chart-lead"[^>]*>([\s\S]*?)<\/p>/g;
  const leads = [...prefix.matchAll(LEAD_RE)].map((m) => m[1].trim()).filter(Boolean);
  const cover = (() => {
    const mast = readMasthead(prefix);
    if (!mast) return null;
    const firstMember = holdInner.slice(members[0].start, members[0].end);
    return coverSection(openTag, chrome, { ...mast, lede: leads.join(' ') || null, intro: introOf(recipe, members.length, firstMember) }, layoutName);
  })();
  // Without a cover the leads stay on the first body page only.
  const bodyPrefix = leads.length ? prefix.replace(LEAD_RE, '') : prefix;
  // A lead BLOCK (`div.chart-lead-block` — a code block, table, blockquote or raw HTML the author
  // put before the figure) is not text a cover's lede can carry, so it rides the FIRST BODY PAGE,
  // cover or not, and no later page: copied with the prefix it printed once per member.
  const laterPrefix = stripLeadBlocks(bodyPrefix);
  // With a cover holding the engine id, EVERY body page drops it — never two elements with one
  // id. Without a cover the first body page keeps it, which is the rule `splitEnvelope` already
  // applies for the same reason: a title-less run must still emit an anchor into the deck.
  const pageTag = (first) => withRole(
    (first && !cover ? openTag : idless).replace(/(\sclass=")[^"]*(")/, (_m, a, b) => `${a}${baseCls} lat-split-native${b}`), 'body');
  // A PAGE MAY HOLD SEVERAL MEMBERS (`perPage`, a ceiling, or a MEASURED plan, an array of page
  // sizes): a list chart such as `progress` keeps the rows a page has room for together, on the shared
  // baseline its comparison reads off, instead of one row a page. Spread the way the re-authoring
  // recipes spread theirs (`evenGroups` / `groupSizes`, coverWindow), so no page is a runt. Every
  // caller before `progress-rows` passes 1, so their runs are what they were.
  const per = Number.isInteger(perPage) && perPage > 0 ? perPage : 1;
  const sizes = (Array.isArray(perPage) && groupSizes(members.length, perPage)) || evenGroups(members.length, per);
  const groups = [];
  for (let i = 0, k = 0; k < sizes.length; i += sizes[k], k++) groups.push(members.slice(i, i + sizes[k]));
  // A numeric ceiling that holds every member is no split. A MEASURED plan of one page is: the
  // host's measuring pass builds each overflowing slide as one body page to measure its members where
  // they will live, and a plan may keep them together once the cover has taken the lead. Like an
  // envelope's, that run is a cover and one body page, never a body page alone.
  if (groups.length < 2 && !(Array.isArray(perPage) && cover)) return null;
  const bodies = groups.map((g, k) => {
    const html = holdInner.slice(g[0].start, g[g.length - 1].end);
    const own = k === 0 ? (cover ? bodyPrefix : prefix) : laterPrefix;
    const pfx = k === 0 ? own : own.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>');
    return `${withMemberLabel(pageTag(k === 0), html, label)}${header}${pfx}${html}${suffix}</section>`;
  });
  return cover ? [cover, ...bodies] : bodies;
}

function redlineBlockSplit(openTag, inner, ctx = {}) {
  const { recipe = null, layoutName = null } = ctx;
  const bqs = directChildren(inner, 'blockquote');
  if (!bqs || bqs.length < 2) return null;
  if (!grab(inner.slice(0, bqs[0].start), /<h2[^>]*>([\s\S]*?)<\/h2>/)) return null;
  const noteM = inner.match(/<(ul|ol)\b[\s\S]*?<\/\1>/);   // the note / why list — rides NEW
  const note = noteM ? { start: noteM.index, end: noteM.index + noteM[0].length } : null;
  // A THIRD (or later) top-level blockquote is neither passage. Left in place it was FM-2 by
  // another route — in no drop-set, so it survived on BOTH pages, and the rule-6 hoist then saw
  // its text already emitted and stood down (a containment check reports shortfalls, never
  // duplicates). But cutting it from both pages unconditionally traded a duplication for a
  // DROP, which is strictly worse: the hoist can only rescue what `trailingMaterialOf` finds,
  // and that is a CONTIGUOUS TRAILING run — a third blockquote followed by the why-list is not
  // trailing, so it landed on no page at all. (Both failure modes found by the HARD RULE #25
  // trio, one per pass.)
  //
  // So cut exactly what the hoist will rescue, and no more. A RESCUABLE extra (one the trailing
  // scan claims, so the run's closing page carries it) leaves both body pages. A STRANDED one is
  // dropped from page 1 only and rides page 2 — the last body page, which is where the envelope
  // puts trailing material it cannot give a page of its own. Either way it appears exactly once.
  // NB `redline` CLAIMS `blockquote` (`coda.claims`), so on this strategy the scan claims none of
  // them and every extra is stranded — which is right: they are redline's own passages.
  const rescuable = new Set(trailingMaterialOf(inner, classOf(openTag)).insight.map((s) => `${s.start}:${s.end}`));
  const isRescuable = (b) => rescuable.has(`${b.start}:${b.end}`);
  const extra = bqs.slice(2).filter(isRescuable);
  const stranded = bqs.slice(2).filter((b) => !isRescuable(b));
  // Each page is the SOURCE INNER WITH SPANS REMOVED — the plain envelope's own discipline
  // (split-envelope.js: "nothing is re-authored away, so no leaf can go missing"). Re-authoring
  // it as `${header}${head}${blockquote}${footer}` instead, as this did, rebuilt the section
  // from parsed pieces and so:
  //   · left `.cell-stage` OPEN — `head` slices up to the first blockquote, which is INSIDE the
  //     stage cell, so the browser auto-closed at `</section>` and the footer, the section rail
  //     and the k-of-N rail all ended up nested inside `.cell-stage`, mispositioned (caught on a
  //     real render by probing the rail's parentElement);
  //   · emitted TWO `<header>` elements once the section had a deck header;
  //   · dropped the footer CELL (page number, section rail) and any trailing line after the
  //     why-list (the rule-6 conservation gate's finding).
  // Removing spans keeps every wrapper, cell and chrome node exactly where the engine put it.
  const mark = (html, klass) => html.replace(/<blockquote\b/, () => `<blockquote class="${klass}"`);
  // Slides keep `redline` but drop the wide variant (no columns left to lay out) and gain
  // `lat-split-native` so the splitter treats them as finished bodies (never re-carouseled).
  const baseCls = (openTag.match(/\sclass="([^"]*)"/) || ['', ''])[1]
    .replace(/\b(split|three-col|stacked)\b/g, '').replace(/\s+/g, ' ').trim();
  const slideTag = withRole(openTag.replace(/(\sclass=")[^"]*(")/, (_m, a, b) => `${a}${baseCls} lat-split-native${b}`), 'body');
  const contTag = slideTag.replace(/\s+id="[^"]*"/, '');
  const cont = (html) => html.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>');
  // The trailing BEATS come off BOTH pages — they close the run on its own page now
  // (`withoutTrailingBeats`, and `carouselize`'s closing hoist). Leaving the note on page 2, as
  // this did, printed it there AND on the closing page.
  //
  // Removed in the SAME pass as each page's own drop-set, against the ORIGINAL `inner`
  // coordinates. Stripping the beats first and then removing spans from the shortened string
  // would need every later offset shifted; `removeSpans` already sorts back-to-front for
  // exactly that reason, so handing it one list is both simpler and exact.
  const drop = (spans) => removeSpans(inner, [...spans, ...trailingBeatsOf(inner, classOf(openTag))].filter(Boolean));
  // The run opens on a cover, as every other run does (owner's call, 2026-09-13). `redline`'s
  // two pages are the SAME clause before and after, so the cover is what tells the reader that
  // — a masthead they would otherwise meet already inside the "before" page.
  const mast = readMasthead(inner);
  const cover = mast
    ? coverSection(openTag, chromeOf(inner), { ...mast, intro: introOf(recipe, 2) }, layoutName)
    : null;
  // The cover takes the engine id when there is one, so page 1 must not also carry it.
  const firstTag = cover ? contTag : slideTag;
  // `noteOwn` (the measured loop saw the after page still overflow with its why list riding, fit-measure.js): the
  // list takes a page of its own after the after page, under the same heading and citation (owner, 2026-11-16).
  const noteOwn = !!(recipe && recipe.noteOwn && note);
  const pages = [
    `${firstTag}${mark(drop([bqs[1], note, ...extra, ...stranded]), 'rl-old')}</section>`,
    `${contTag}${cont(mark(drop([bqs[0], ...extra, ...(noteOwn ? [note] : [])]), 'rl-new'))}</section>`,
  ];
  if (noteOwn) pages.push(`${contTag}${cont(drop([bqs[0], bqs[1], ...extra, ...stranded]))}</section>`);
  return cover ? [cover, ...pages] : pages;
}

// ── kanban-lanes strategy (kanban portrait — one lane per slide) ───────────────
// A kanban board is N lanes side-by-side — unreadable on a phone. In portrait each LANE
// gets its OWN slide: the chart-header (eyebrow + heading) repeats, the board is re-emitted
// holding a single .kanban-column, so that lane has the whole slide for its cards (the point:
// a lane with many cards gets room instead of being crushed beside its neighbors). Robust by
// construction — it repeats the exact wrapper prefix (chart-header → chart-body → board-open)
// and the exact closes, so whatever chrome the chart family emits is preserved; only the
// column set changes. Needs ≥2 lanes. A single lane with more cards than one slide holds rings
// (a future pass can paginate a lane's cards). See
// engineering/decisions/2026-06-25-retire-landscape-locks-portrait-everything.md.
// ── progress-rows strategy (progress — several bars a page, on one baseline) ──────
//
// A progress chart is a COMPARISON read off one shared baseline, so it was placed atomic: one bar
// a page loses the ranking a reader takes in at a glance (lib/core/split-facts.js). Packed, the read
// survives: each page holds as many bars as fit (the manifest's `perPage`, or the measured plan under
// `fit: pack`), every bar is drawn against the same section-relative track, and the run never leaves
// a lone bar on a page (`evenGroups`). Owner's direction, 2026-11-06: a chart that is a list splits
// like a list (fit-everywhere-model.md §18).
function progressRowSplit(openTag, rawInner, ctx = {}) {
  return nativeSliceSplit(openTag, rawInner, {
    container: 'progress-bars', member: 'progress-row', label: 'progress-label',
    recipe: ctx.recipe, layoutName: ctx.layoutName, perPage: ctx.recipe?.plan || ctx.recipe?.perPage || 1 });
}

// timeline-items: a timeline-list splits by milestone, several a page, the way `progress-rows` splits
// bars (fit-everywhere-model.md §18). Each page draws its own rail through its own dots, in date
// order, so a page is a stretch of the same timeline; no dot reads its colour from its position.
function timelineItemSplit(openTag, rawInner, ctx = {}) {
  return nativeSliceSplit(openTag, rawInner, {
    container: 'timeline-spine', member: 'timeline-item', label: 'timeline-title',
    recipe: ctx.recipe, layoutName: ctx.layoutName, perPage: ctx.recipe?.plan || ctx.recipe?.perPage || 1 });
}

function kanbanLaneSplit(openTag, rawInner, ctx = {}) {
  // A board whose stacked lanes fit a phone page stays whole (kanban.transform.js marks it; the owner's call, 2026-11-12).
  if (rawInner.includes('<div class="kanban-board" role="list" data-kanban-fits>')) return null;
  return nativeSliceSplit(openTag, rawInner, {
    container: 'kanban-board', member: 'kanban-column', label: 'kanban-column-header',
    recipe: ctx.recipe, layoutName: ctx.layoutName });
}

// ── roadmap-horizons strategy (roadmap portrait — phase cards across 2–4 pages) ─
//
// SCOPE, and why this is not a reversal of roadmap's §0c 'atomic' placement.
// §0c places the roadmap TABLE as atomic — "no viewBox, cannot scale, must not split
// (the grid/axis meaning is the point)" — and that reasoning is exactly right FOR THE
// TABLE: paginating a workstream x phase grid destroys the cross-reading that is the
// whole artifact (the #1193 defect class that shredded matrix-2x2).
//
// At portrait the roadmap does not render a table. `roadmap.transform.js`
// auto-selects the `horizons` card form, and `roadmap.transform.js` transposes the grid
// into N INDEPENDENT `.horizon-card`s — one per phase, each already self-contained (a
// phase header plus that phase's workstream rows). There is no cross-reading left to
// destroy: the transpose already made each phase a unit, exactly as kanban's `.kanban-column`
// lanes are units. So the seam exists in the CARD form only.
//
// This splitter therefore returns null unless it finds a `.horizons` grid — the table form
// keeps ringing on overflow, unchanged. Same shape as `kanbanLaneSplit`, and robust the
// same way: it repeats the exact wrapper prefix and the exact closes, so whatever chrome
// the chart family emits is preserved and only the card set changes.
//
// ONE horizon card per page — no budget. The owner's #1209 call capped a run at 2–4 parts and
// grouped beyond that ("a 6-phase roadmap is 2+2+1+1 and never 6 pages"), which is packing, and
// packing is what the single-element rule forbids (2026-09-01). That cap was set when the page
// COUNT was the thing being economized; it is not, now that the count is simply how many things
// the author wrote. Its own sentence already conceded the point — "One card per page reads
// best" — and then paid it away to stay under the budget.

function roadmapHorizonSplit(openTag, rawInner, ctx = {}) {
  // No `.horizons` grid means the TABLE form, which stays atomic and rings — the whole
  // scope of the exception above, enforced by the kernel returning null. A roadmap whose stacked cards fit a phone page
  // stays whole too (roadmap.transform.js marks it; the owner's call, 2026-11-12).
  if (rawInner.includes('<div class="horizons" data-roadmap-fits>')) return null;
  return nativeSliceSplit(openTag, rawInner, {
    container: 'horizons', member: 'horizon-card', label: 'horizon-title',
    recipe: ctx.recipe, layoutName: ctx.layoutName });
}

// ── journey-stages strategy (journey portrait — one stage per slide) ──────────
//
// SCOPE, and why this is a portrait-only enrollment rather than a treatment change.
// A journey at LANDSCAPE is one figure over a shared axis, exactly like `matrix-grid`
// and `gantt`: `.journey-board` sets `--task-count` and every rule draws into
// `grid-template-columns: repeat(var(--task-count), 1fr)`, each task carries an ABSOLUTE
// `--col`, and the stage ribbon spans its tasks with `grid-column: span var(--span)`
// (journey.styles.css lines 339/346/382/389). Cut that and a page holds tasks at columns
// 4-5 of a grid whose columns 1-3 are gone. There is no reader that fixes it, which is the
// test `split-facts.js` applies to `matrix-grid` and `gantt` — so at landscape, journey
// rings, untouched.
//
// At portrait the board is a different DOM. `journey.transform.js` emits
// `ol.journey-vstack > li.journey-vstage > ol.journey-vrows > li.journey-vtask`, and the
// vertical rules use flex throughout: `--span` is a flex GROWTH factor, not a grid span,
// and `--col` is not read at all (measured — no `--col`, `--task-count`, `:nth-child`,
// counter or sibling combinator appears in any rule below journey.styles.css:800). A
// `.journey-vstage` is therefore a genuine unit: its own band label, its own rows, and a
// per-task mood mark rather than a polyline across the whole set. One stage per page holds
// together on its own, which a slice of the landscape grid does not.
//
// The categorical accent survives the cut because it is ATTRIBUTE-driven —
// `.journey-vstage[data-section="0..5"]` picks `--cat-1-edge`..`--cat-6-edge`
// (journey.styles.css:853-858) — and `data-section` is written on the member by the
// transform, so it travels. That is the whole difference between this enrollment and
// `timeline-list`, whose dot spectrum is `:nth-child(6n+k)` on an element carrying no
// index: sliced to one member per page, every page is `:nth-child(1)` and the sequence
// collapses to cat-1. Positional CSS is what makes a component unsliceable, not the shape
// of its DOM.
//
// The two legends (`.journey-legend` actors, `.journey-mood-legend` scale) FOLLOW the vstack in
// the emitted DOM, so they land in the SUFFIX and repeat on every page — which is what a reader
// needs: a page showing mood faces without the mood key is unreadable. (This comment said
// "BEFORE … the prefix" and was wrong about the mechanism while right about the outcome;
// `journey.transform.js` emits `ol.journey-vstack` first and both legends after it.)
function journeyStageSplit(openTag, rawInner, ctx = {}) {
  // No `ol.journey-vstack` means the landscape grid form, which stays whole and rings —
  // the whole scope of the exception above, enforced by the kernel returning null. A journey whose stacked stages fit a
  // phone page stays whole too (journey.transform.js marks it; the owner's call, 2026-11-12).
  if (rawInner.includes(' data-journey-fits')) return null;
  return nativeSliceSplit(openTag, rawInner, {
    container: 'journey-vstack', containerTag: 'ol', member: 'journey-vstage', tag: 'li',
    label: 'journey-vstage-name', recipe: ctx.recipe, layoutName: ctx.layoutName });
}

// ── math-structures strategy (math — split on STRUCTURE, not on variant) ──────
//
// THE RULING THIS IMPLEMENTS: "we split on structure, unique structure gets a split
// preprocessor" (owner, #2136). Variants are the wrong unit. `math` has EIGHT of them and
// only FOUR rendered structures, so this is one strategy that dispatches on the shape it
// finds in the stage — three variants share the equation+legend shape and one arm between
// them, and the two scaffold variants fall out with no collection to slice.
//
//   | variant                     | rendered stage children          | structure         |
//   |-----------------------------|----------------------------------|-------------------|
//   | bare / `feature` / `matrix` |                                  |                   |
//   | / `decompose`               | `p > ul`                         | equation + legend |
//   | `derivation`                | `table`                          | step table        |
//   | `theorem`                   | `blockquote × 3`                 | card stack        |
//   | `compare`                   | `h3 > p > p` × 2                 | columns           |
//   | `stats`                     | `p > blockquote > p`             | fixed scaffold    |
//   | `canvas`                    | `p > p > [data-lattice-hydrate]` | fixed scaffold    |
//
// (measured off the committed manifest samples rendered at `hd`, not read off the CSS.)
//
// WHY MATH NEEDED A SEAM AT ALL. It was `atomic` — whole slide, ring on overflow — so the Fit
// Spine's ladder (collapse → shed → split → NEVER scale) had its third rung missing, and
// #2129's portrait work reached for the fourth at every turn: `1.15em` on the derivation
// table, `1.55em` on decompose's equation, tighter card padding on theorem. Each bought fit
// by spending legibility. One step per page sets every equation at full size.
//
// TWO OF THE FOUR ARMS ARE THE SHARED KERNEL, NOT NEW CODE. `equation + legend` is a `<ul>`
// under a `<p>`, and `step table` is a `<table>`: both are exactly what `cover-paginate`
// paginates — an accent cover, then the layout's OWN native body with the collection sliced
// and everything else repeated per page. The equation repeating on every legend page is not a
// concession there, it is the requirement (a legend page without its equation is unreadable,
// the same argument the `journey` oracle entry makes about repeating its mood key), and
// `partitionAxis` gives it for free because the equation is outside the collection. So this
// strategy DELEGATES rather than re-authoring, and `deriveAxis` picks `item` or `row` off the
// rendered DOM — HARD RULE #15, and #1: one paginator, not a third copy of it.
//
// THE OTHER TWO HAVE NO COLLECTION, which is precisely why they need a preprocessor.
// Markdown renders theorem's cards as SIBLING `<blockquote>` elements and compare's columns as
// a flat `h3, p, p, h3, p, p` run — neither is a list, so the generic path finds nothing to
// cut. Same refusal `split-compare` is recorded with in split-facts.js: "slot insufficiency",
// a generic walk cannot drive it, so a sovereign reader does.
//
// BOTH BESPOKE ARMS SLICE BY REMOVING SPANS, never by re-authoring the body from parsed
// parts — the plain envelope's own discipline, and `redline-blocks`'s. Every wrapper, cell and
// chrome node stays exactly where the engine put it, so nothing can go missing and the stage
// cell cannot be left open. Re-authoring is what made `redline` emit two `<header>`s and drop
// its footer cell.

/** The stage cell's `{start, end}` in `inner` coordinates, or null on a stage-less section. */
function stageBounds(inner) {
  const stage = extractStage(inner);
  return stage ? { start: stage.bodyStart, end: stage.bodyEnd } : null;
}

/**
 * Top-level `<tag>` children of the STAGE that match `keep`, as `inner`-coordinate spans.
 *
 * Scoped to the stage on purpose: the frame peels a slide's coda (a key insight, a below-note)
 * out into a Cell BESIDE the stage, so a section-wide walk would count a trailing
 * `<blockquote>` as a theorem card and emit a page holding the author's closing quote as if it
 * were a proof step.
 */
function stageMembers(inner, tag, keep = () => true) {
  const b = stageBounds(inner);
  if (!b) return [];
  const cell = inner.slice(b.start, b.end);
  // `topLevelElements`, NOT `directChildren`. The two names promise the same thing and deliver
  // different things: `directChildren(html, 'ul')` tracks nesting of `ul` ALONE, so a `<ul>` sat
  // inside a `<div>` comes back as a child of the string. That is right for its own callers (a
  // list inside a list is not a sibling row) and wrong here, where the question is literally
  // "is this element a child of the stage" — a blockquote inside another card, or a legend inside
  // a wrapper, is not a member. Measured: the `stageHasDirectCollection` guard below read as
  // satisfied by a `<ul>` nested one `<div>` down, which is exactly the case it exists to refuse.
  return topLevelElements(cell)
    .filter((el) => el.tag === tag)
    .map((el) => ({ start: b.start + el.start, end: b.start + el.end }))
    .filter((sp) => keep(inner.slice(sp.start, sp.end)));
}

/**
 * Does the STAGE hold a collection as a DIRECT CHILD — the shape the paginated arms cut?
 *
 * This is the guard that keeps `cover-paginate` from claiming a slide whose list is nested
 * INSIDE one of the other structures. `firstList` (via `splitRegions`) is deliberately
 * nesting-tolerant — it finds the collection with the most `<li>` children anywhere in the cell,
 * which is right for a component whose transform buries its list one level down. It is wrong
 * here, because a theorem card or a compare column may CONTAIN a list, and that list is not the
 * slide's seam — the cards and the columns are.
 *
 * Measured before this guard existed: a `theorem` whose Proof card carried a three-step list
 * came out as a cover plus three pages that had lost the Definition and Theorem cards entirely
 * and repeated one step across two pages; a `compare` with bullets under each `###` came out
 * with BOTH columns on every page and only the first column's list sliced, out of order.
 */
function stageHasDirectCollection(inner) {
  return ['ul', 'ol', 'table'].some((tag) => stageMembers(inner, tag).length > 0);
}

/**
 * COLUMNS (`math compare`) — one `### label` group per page.
 *
 * A group runs from its own `<h3>` to the next one, so it carries whatever the author put
 * under the label: the equation, the prose beneath it, a second paragraph. Returns the group
 * spans, or [] when the stage is not h3-led.
 */
function mathColumnGroups(inner) {
  const b = stageBounds(inner);
  if (!b) return [];
  const heads = stageMembers(inner, 'h3');
  if (heads.length < 2) return [];
  // THE LAST COLUMN STOPS AT THE FIRST TRAILING BEAT, not at the end of the stage. Running it to
  // `b.end` swallowed the coda into the last member's span, `mathBeats` then filtered that beat out
  // as member-overlapping, and `withMathClosing` never fired — so a key insight after two columns
  // rendered INSIDE the Ridge page and the run built no closing page. The `theorem` arm handles the
  // identical shape correctly, and this file's own comment claimed all four arms did.
  // (HARD RULE #25 red team.)
  //
  // A BARE `<p>` IS NEVER THE CODA HERE, and that qualification is not a nicety — the first cut
  // of this rule broke the shipped demo deck. `compare` renders a FLAT `h3, p, p, h3, p, p` run,
  // so nothing in the markup separates "the last column's last paragraph" from "the section's
  // closing paragraph"; `trailingSlotMaterialOf`'s `bareParagraphIsNote` reads a `<p>` after a
  // structural element as a note, and on `examples/math-split-structure.md` it claimed BOTH of the
  // Ridge column's own `<p>`s — its display equation and its explanation. The last column then ran
  // to the first of them, and the deck went from 28 pages to 29: page 7.3 read "Ridge" and nothing
  // else, with the Ridge equation dumped on a closing page. Verified on the real render, both
  // before and after.
  //
  // A `blockquote` (a key insight) or a `.below-note` div ANNOUNCES itself as a coda, which is the
  // shape the red team's finding was actually about; a bare paragraph does not, and in this
  // structure it belongs to the column above it. The other three arms are unaffected — `theorem`'s
  // members are blockquotes, so a trailing `<p>` after them is genuinely trailing.
  // SORTED BY POSITION. `trailingBeatsOf` returns `[...insight, ...note]`, so `find` took the
  // first INSIGHT rather than the earliest beat — and with a `.below-note` div ahead of a
  // blockquote the note was stranded on the last column's page while the blockquote started the
  // coda, contradicting the comment below that names both. Latent today (`math` claims
  // `trailing-paragraph`, so the below-note wrapper is never produced on a math slide) and fixed
  // rather than filed, because a comment and its code disagreeing is the thing that rots.
  const beats = trailingBeatsOf(inner)
    .filter((x) => x.name !== 'p')
    .sort((a, b) => a.start - b.start);
  const lastStart = heads[heads.length - 1].start;
  const coda = beats.find((x) => x.start > lastStart);
  const tail = coda ? coda.start : b.end;
  return heads.map((h, k) => ({ start: h.start, end: k + 1 < heads.length ? heads[k + 1].start : tail }));
}

/**
 * The shared body-page builder for the two bespoke arms: one member per page, every other
 * member's span removed, the slide otherwise identical to the source.
 */
function mathMemberPages(openTag, inner, members, label) {
  const baseCls = classOf(openTag);
  const idless = openTag.replace(/\s+id="[^"]*"/, '');
  // `lat-split-native` marks these as finished bodies, so a page that STILL overflows
  // paginates again rather than growing a second cover (the re-split guard in auto-split.js).
  const tag = withRole(idless.replace(/(\sclass=")[^"]*(")/, (_m, a, b) => `${a}${baseCls} lat-split-native${b}`), 'body');
  // The trailing beats come off EVERY page — they close the run on its own page, built by
  // `mathMemberSplit` below. Left in, a slide's closing sentence prints once per member.
  const beats = mathBeats(inner, members);
  // AN INTERSTITIAL BLOCK RIDES ONE PAGE — the member it follows. `trailingBeatsOf` is
  // class-blind, so a paragraph BETWEEN two cards is neither a member nor a trailing beat: it was
  // in neither list, so it stayed in the trunk and `removeSpans` kept the trunk on every page.
  // Measured on a real render — an authored "that definition is the only one we need for the
  // argument that follows below" printed above the Theorem card and again above the Proof, with
  // no definition on either, which reads as a rendering fault. Token conservation reports 0 lost,
  // which is why no gate saw it: the material is REPEATED, not dropped.
  //
  // A branch-created window, because `math` did not split at all on `origin/main`. An earlier
  // arm PINNED the repetition at three copies and said deciding this was "a rule this branch does
  // not have" — but #18 does not let a branch ship a window it opened, and the rule was already
  // written two hundred lines up for `mathColumnGroups`: a bare paragraph "belongs to the column
  // above it". Same principle, same file. (HARD RULE #25 checker, on the fold that pinned it.)
  //
  // Scanned inside the STAGE, not over the section: a member is a top-level child of the stage
  // cell, so scanning the section returns the stage wrapper itself and matches nothing.
  // A BLOCK BEFORE THE FIRST MEMBER IS FRAMING, AND IT REPEATS — the `el.start > members[0].start`
  // floor below. That is the opposite call from the one this rule makes for an interstitial, and it
  // is deliberate: "We fix a closed interval and a continuous real function on it for the whole of
  // this argument" is a premise every card is read under, the same way the equation repeats over
  // every legend page of the paginated arm. A sentence BETWEEN two cards belongs to the one above
  // it; a sentence before them all belongs to all of them.
  //
  // The rule is "the block ABOVE it", not "the block it introduces", and that is a real limit: an
  // `<h3>PART II</h3>` between two cards trails the card above rather than heading the one below.
  // `###` inside `math theorem` is off-contract authoring — it is `compare`'s member selector — so
  // this is stated rather than solved. (Both from the HARD RULE #25 checker on this fold.)
  const claimed = [...members, ...beats];
  const sb = stageBounds(inner);
  const strays = (sb ? topLevelElements(inner.slice(sb.start, sb.end))
    .map((el) => ({ start: sb.start + el.start, end: sb.start + el.end })) : [])
    .filter((el) => !claimed.some((c) => el.start < c.end && c.start < el.end))
    .filter((el) => el.start > members[0].start);
  const trailsMember = (el) => members.reduce(
    (best, m, j) => (m.start < el.start ? j : best), 0,
  );
  return members.map((m, k) => {
    const elsewhere = strays.filter((el) => trailsMember(el) !== k);
    const drop = [...members.filter((_, j) => j !== k), ...beats, ...elsewhere];
    const page = removeSpans(inner, drop);
    // NAME THE MEMBER, for the same reason `nativeSliceSplit` does (its rule 5): the forward
    // pointer is built by `applyRelationshipSignals`, which resolves a page's members with
    // `membersIn` — the first list on the page and its `<li>` children. Neither of these two
    // structures HAS a list, so that heuristic finds nothing and `relationshipSignals` degrades
    // every page to silence. The splitter is the only thing that knows what it cut, so it says
    // so: "-> Theorem", "-> Ridge".
    const named = withMemberLabel(tag, inner.slice(m.start, m.end), label);
    // Page 1 states the slide's heading; the rest mark themselves a continuation, the same
    // `(cont.)` every other native slice carries.
    return `${named}${k === 0 ? page : page.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>')}</section>`;
  });
}

/**
 * The trailing BEATS of a math section — class-blind, minus anything that IS a member.
 *
 * `math` claims `blockquote` AND `trailing-paragraph` (`coda.claims`), and asking the trailing
 * scan with that class hands back NOTHING — which is why an author's closing sentence printed on
 * every page of a run: four copies on a legend split, three on a card stack, measured. The claim
 * describes how math renders a WHOLE slide; it says nothing useful about a run.
 *
 * So the scan is class-blind, and the correction the claim WAS standing in for is made
 * precisely instead: a span that overlaps a member is not a beat. That is the whole of what the
 * claim got right — a theorem's three cards are a contiguous trailing run of blockquotes, and a
 * class-blind scan reads them as a coda unless it is told they are the members.
 */
function mathBeats(inner, members = []) {
  // AFTER the last member, not merely outside every member. `trailingBeatsOf` is class-blind here,
  // so once the cards are filtered out as members a paragraph sitting BETWEEN two of them was left
  // standing as a "beat" — and the closing page then printed it after the Proof. An authored
  // "That definition is the only one we need for the argument that follows below" followed
  // nothing. Token conservation reports 0 lost, which is why no gate saw it: the material is
  // REORDERED, not dropped. (HARD RULE #25 red team, rendered at hd and portrait.)
  const floor = members.length ? Math.max(...members.map((m) => m.end)) : 0;
  return trailingBeatsOf(inner)
    .filter((b) => b.start >= floor)
    .filter((b) => !members.some((m) => b.start < m.end && m.start < b.end));
}

/** Cover + one page per member, for a structure with no paginable collection. */
function mathMemberSplit(openTag, inner, chrome, recipe, layoutName, members, label) {
  if (members.length < 2) return null;
  const b = stageBounds(inner);
  const mast = readMasthead(inner.slice(0, b.start));
  // No heading means no cover to build — and unlike the paginated arms there is no envelope
  // to fall back to, so the slide keeps its own treatment and rings.
  if (!mast) return null;
  const cover = coverSection(openTag, chrome, { ...mast, intro: introOf(recipe, members.length) }, layoutName);
  return withMathClosing(openTag, chrome, layoutName, mast.heading,
    [cover, ...mathMemberPages(openTag, inner, members, label)], mathBeats(inner, members));
}

/**
 * Append the run's CLOSING page — the strategy builds it rather than leaving it to
 * `carouselize`'s hoist, because that hoist is class-blind and would read a theorem's three
 * cards as the coda. Emitting the `closing` role here is also what makes the hoist stand down
 * (it tests for the role structurally), so the two cannot both fire.
 */
function withMathClosing(openTag, chrome, layoutName, heading, parts, beats) {
  if (!parts || !beats.length) return parts;
  const page = closingPageFromMaterial(openTag, chrome, beats, layoutName, heading || null);
  return page ? [...parts, page] : parts;
}

/** The two FIXED SCAFFOLDS, by name. See the refusal at the top of `splitMathStructures`. */
const MATH_SCAFFOLDS = new Set(['stats', 'canvas']);

/**
 * The lead-in each arm's cover carries. One `split.intro` cannot serve four structures: printing
 * "The equation, then its symbols" over a cover that opens a stack of proof cards describes
 * symbols that are not there, which is what the first cut of this shipped in the demo deck's own
 * PDF. The manifest's string stays the equation+legend one; the other three are named here,
 * beside the arms that use them.
 */
const MATH_INTRO = Object.freeze({
  row: 'The derivation, one step per page',
  cards: 'The statement, then its proof',
  columns: 'One formulation at a time',
});
const withIntro = (recipe, intro) => (intro ? { ...recipe, intro } : recipe);

function splitMathStructures(inner, ctx) {
  const { openTag, chrome, recipe, ratio, layoutName } = ctx;
  // 0 — THE TWO FIXED SCAFFOLDS REFUSE BY NAME, and this is the correction that matters most.
  //
  // The first cut let them "fall out of the rules" — `stats` has one blockquote, below the
  // two-member floor, and `canvas` has a plot rather than a collection — and was pleased with
  // itself for not special-casing them. That reasoning is a claim about the two COMMITTED
  // SAMPLES, not about the variants, and one authoring keystroke breaks it: write the stats
  // reading as a list instead of a paragraph, which is what this repo's own house style trains
  // an author to do, and `cover-paginate` claims the slide. Measured, at portrait: four pages,
  // the cover carrying the CI and p-value stripped of their panel while the estimate they
  // qualify sits on the next page.
  //
  // Being indivisible is a fact about the VARIANT. The manifest already asserts it in prose; it
  // is asserted here in code, where the engine can act on it. This is the same argument
  // `split-facts.js` makes for placing math `read-across` — a bare axis must never be able to
  // paginate these two — and the dispatch was quietly undoing it on its own first line.
  const tokens = new Set(classOf(openTag).trim().split(/\s+/));
  for (const scaffold of MATH_SCAFFOLDS) if (tokens.has(scaffold)) return null;

  // 1 — card stack (`theorem`): sibling `<blockquote>`s, one per page. The card's own title is its
  // LEADING `### heading` ("### Definition."), styled positionally rather than classed, so the label
  // is asked for by TAG. It was a leading `<strong>` until bold stopped carrying structure (W3).
  const cards = mathMemberSplit(openTag, inner, chrome, withIntro(recipe, MATH_INTRO.cards), layoutName, stageMembers(inner, 'blockquote'), 'tag:h3');
  if (cards) return cards;
  // 2 — columns (`compare`): one `### label` group per page.
  const cols = mathMemberSplit(openTag, inner, chrome, withIntro(recipe, MATH_INTRO.columns), layoutName, mathColumnGroups(inner), 'tag:h3');
  if (cols) return cols;

  // 3 + 4 — equation + legend (`<ul>` → `item`) and step table (`<table>` → `row`). The shared
  // paginator resolves which off the rendered DOM and repeats the equation, the heading and a
  // table's `<thead>` on every body page.
  //
  // LAST, AND ONLY ON A DIRECT-CHILD COLLECTION. Both constraints are load-bearing and neither
  // was there at first. `cover-paginate` asks one question — is there a list or a table with two
  // or more members anywhere in the stage — so run first it outranked the two structural arms
  // whenever a card or a column happened to contain a list of its own, and the run came out
  // sliced along the wrong seam with material dropped (see `stageHasDirectCollection`).
  if (!stageHasDirectCollection(inner)) return null;
  // THE TRAILING MATERIAL COMES OUT OF THE TRUNK FIRST. `splitEnvelope` resolves its own regions
  // with the layout class, and math's `coda.claims` makes that scan return nothing — so a closing
  // sentence stayed in the trunk and `partitionAxis` copied it onto every body page (measured:
  // four copies on a four-symbol legend). Stripped here and given the run's own closing page,
  // which is the 2026-09-01 placement every other path takes.
  const beats = mathBeats(inner);
  const trunk = beats.length ? removeSpans(inner, beats) : inner;
  const paginated = coverPaginateSections(openTag, trunk, chrome,
    withIntro(recipe, deriveAxis(trunk) === 'row' ? MATH_INTRO.row : null), ratio, layoutName);
  if (paginated && paginated.length >= 2) {
    return withMathClosing(openTag, chrome, layoutName,
      readMasthead(inner.slice(0, stageBounds(inner)?.start ?? inner.length))?.heading, paginated, beats);
  }

  // A math slide whose author wrote a shape none of the four arms recognizes lands here. Null is
  // the ring, which is the honest answer: there is no seam.
  return null;
}

// ── code-cards strategy (code — by BLOCK, then by LINE-RUN) ────────────────────
//
// `code` was the one component in the catalog with a treatment and no processor: §0c placed it
// as `code` — "code-cards (by line / block — PROPOSED)" — and nothing was ever built, so a
// listing past the component's own stated wall rang at every presentation @size. Its docs tell
// authors "ten lines reads from the back row; fourteen is the wall … split it", which is a
// pagination instruction the engine could not carry out.
//
// TWO SEAMS, IN THIS ORDER, and the order is the whole design:
//
//   · BY BLOCK first. A slide holding more than one fenced block is the structural case — each
//     `<pre>` is an independent element and one per page is the single-element rule applied
//     literally. Nothing is re-authored: the page is the section with the other blocks removed,
//     so `code.styles.css` is reused whole and every variant keeps its look.
//   · BY LINE-RUN when there is exactly one block over the budget. This is the case that
//     actually clips, because the canonical code slide IS one block — a block-only seam would
//     never fire on it. A run carries `split.perPage` lines (14 if unset), and the pages after the first are
//     marked `(cont.)` like every other continuation.
//
// THE LINE CUT CLOSES AND RE-OPENS ITS HIGHLIGHT SPANS. Highlighted code is HTML, and a span
// can legitimately cross a newline — a block comment, a template literal, a multi-line string.
// Cutting the string at a `\n` would leave one page with an unclosed `<span>` and the next
// starting inside a tag that never opened. So the walk tracks the open stack: at a line break it
// closes what is open, and the next line re-opens it. That is why the cut is line-exact rather
// than "cut at a newline where nothing is open", which would silently refuse to paginate exactly
// the listings most likely to need it.
function codeLines(codeInner) {
  const out = [];
  const stack = [];
  let cur = '';
  const closes = () => stack.map((f) => `</${f.tag}>`).reverse().join('');
  const opens = () => stack.map((f) => f.open).join('');
  // `<` that opens no tag is TEXT. The pattern was `/<\/?[a-zA-Z][^>]*>|[^<]+/g`, and neither
  // alternative matches a bare `<`, so `exec` skipped it and the character was DELETED —
  // `codeLines('a < b')` returned `'a  b'`. Not reachable from authored markdown (the highlighter
  // escapes `<` to `&lt;` inside a fence), but this function's contract is conservation, so a
  // silent drop is wrong wherever it sits. The third alternative takes the stray `<`.
  //
  // AND THE DISPATCH BELOW HAS TO ADMIT IT AS TEXT, WHICH IS THE HALF THE FIRST FIX MISSED. The
  // branch tested `t[0] === '<'`, so the stray `<` fell into the TAG arm, pushed a frame with
  // `tag: undefined`, and every line break after it emitted a literal `</undefined>` and
  // re-opened a stray `<`. On a 30-line block with one `if (a < b)`, rendered in Chromium, the
  // previous dispatch loses MOST OF THE BLOCK.
  //
  // THE EXACT COUNT IS NOT STATED, and the reason is worth more than the number. It has been
  // measured three times — 24 closers / 7 lines, 27 / 26, 24 / 22 — by three reconstructions of
  // the same defect, because the figure depends on where the page boundary falls relative to the
  // stray `<` and on whether lines are counted per page or per run. Every telling that pinned a
  // specific pair was wrong by the next measurement. What reproduces every time, and is the
  // whole point: a stray `<` costs the REMAINDER OF THE BLOCK, to save the one character the
  // change set out to save. The arm below asserts the properties (`undefined` absent, tags
  // balanced) rather than a count, for the same reason. The tag alternative can only produce `<x…>`,
  // three characters at minimum, so length is an exact discriminator. Found by the HARD RULE #25
  // checker, on the render — the first arm asserted the lines were present in the MARKUP, which
  // they were, and said nothing about what the page showed.
  const re = /<\/?[a-zA-Z][^>]*>|[^<]+|</g;
  let m = re.exec(codeInner);
  while (m) {
    const t = m[0];
    if (t.length > 1 && t[0] === '<') {
      if (t[1] === '/') stack.pop();
      else if (!/\/>$/.test(t) && !VOID_IN_CODE.test(t)) stack.push({ tag: (t.match(/^<([a-zA-Z][\w-]*)/) || [])[1], open: t });
      cur += t;
    } else {
      const segs = t.split('\n');
      for (let i = 0; i < segs.length; i += 1) {
        if (i > 0) { out.push(cur + closes()); cur = opens(); }
        cur += segs[i];
      }
    }
    m = re.exec(codeInner);
  }
  out.push(cur + closes());
  return out;
}
const VOID_IN_CODE = /^<(br|hr|img|wbr|input|source)\b/i;

// Every DEPTH-0 `<pre>` inside the section's stage.
function codeBlocks(inner) {
  const stage = inner.indexOf('<div class="cell-stage"');
  const from = stage < 0 ? 0 : inner.indexOf('>', stage) + 1;
  const spans = [];
  const re = /<pre\b/g;
  re.lastIndex = from;
  let m = re.exec(inner);
  while (m) {
    const end = findMatchingClose(inner, 'pre', m.index);
    if (end < 0) break;
    spans.push({ start: m.index, end });
    re.lastIndex = end;
    m = re.exec(inner);
  }
  return spans;
}

function splitCodeCards(inner, ctx) {
  const { openTag, chrome, recipe, layoutName } = ctx;
  const body = withoutTrailingBeats(inner);
  const blocks = codeBlocks(body);
  if (!blocks.length) return null;
  const mast = readMasthead(body);
  const baseCls = (openTag.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  const idless = openTag.replace(/\s+id="[^"]*"/, '');
  // With a cover holding the engine id every body page drops it; WITHOUT one the first body
  // page keeps it. Same rule `nativeSliceSplit` and `redlineBlockSplit` apply, and for the same
  // reason they state: two elements with one id is a defect, and a title-less run must still
  // emit an anchor into the deck. This took no `first` parameter at all, so a heading-less
  // `code` run emitted THREE pages and zero ids. Found by the HARD RULE #25 checker.
  // `mast` decides whether this run opens on a cover, and BOTH seams below ask before stamping
  // their first page. With a cover the cover holds the engine id and every body page drops it;
  // without one the FIRST body page keeps it. Same rule `nativeSliceSplit` and
  // `redlineBlockSplit` apply, for the reason they state: two elements with one id is a defect,
  // and a title-less run must still leave an anchor in the deck. This took no `first` argument
  // at all, so a heading-less `code` run emitted three pages and zero ids. Found by the
  // HARD RULE #25 checker.
  const pageTag = (first) => withRole(
    (first && !mast ? openTag : idless).replace(/(\sclass=")[^"]*(")/, (_m, a, b) => `${a}${baseCls} lat-split-native${b}`), 'body');
  const cont = (frag) => frag.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>');

  // ── seam 1: more than one fenced block → one block per page, source-sliced.
  if (blocks.length > 1) {
    const pages = blocks.map((keep, k) => {
      const page = removeSpans(body, blocks.filter((b) => b !== keep));
      return `${pageTag(k === 0)}${k === 0 ? page : cont(page)}</section>`;
    });
    const cover = mast
      ? coverSection(openTag, chrome, { ...mast, intro: introOf(recipe, blocks.length) }, layoutName)
      : null;
    return cover ? [cover, ...pages] : pages;
  }

  // ── seam 2: one block over the budget → line-runs.
  const per = Number.isInteger(recipe?.perPage) && recipe.perPage > 0 ? recipe.perPage : 14;
  const [only] = blocks;
  const pre = body.slice(only.start, only.end);
  const codeOpen = pre.match(/<code\b[^>]*>/);
  if (!codeOpen) return null;
  const from = pre.indexOf(codeOpen[0]) + codeOpen[0].length;
  const to = pre.lastIndexOf('</code>');
  if (to <= from) return null;
  const codeInner = pre.slice(from, to);
  // Blank lines at either end are not lines the split counts. Blank is judged on the line's TEXT: a
  // numbered or diff block renders an empty line as markup (`<span class="ln" data-n="1"></span>`),
  // and the measured split counts lines by text (lib/core/fit-measure.js `codeOf`), so the two counts
  // agree and the plan is taken (found by the HARD RULE #25 checker).
  const lines = codeLines(codeInner);
  const blank = (l) => !textOf(l).trim();
  while (lines.length && blank(lines[0])) lines.shift();
  while (lines.length && blank(lines[lines.length - 1])) lines.pop();
  // A MEASURED plan (`recipe.plan`, the line count of each page from the measured split) paces the
  // runs when it places every line once: a wrapped line on a phone takes several rows, so a count
  // of lines cannot know what fits (fit-everywhere-model.md §23). Otherwise Fluido's budget rescue
  // (`rescueRuns`), which is null inside the budget. The page cap is checked on the whole run, cover
  // included, where splitDoc takes the recipe's result (`fitsCap`).
  // One planned page is a split too when the slide has a heading: the heading takes the cover and the
  // block gets a page of its own, which is what a block that fits once the heading leaves needs.
  // So is one with trailing beats and no heading: the block keeps its page and the beats close the run, which is what a
  // block that fits once its note leaves needs (finish-override.md 5 at portrait, 2026-11-17: refused, the slide stayed
  // whole with the code box cut under its note).
  const planned = Array.isArray(recipe?.plan) && (recipe.plan.length > 1 || mast || body !== inner) ? groupSizes(lines.length, recipe.plan) : null;
  const runs = planned
    ? planned.map((n, k) => { const from = planned.slice(0, k).reduce((a, b) => a + b, 0); return { from, to: from + n }; })
    : rescueRuns(lines.length, per);
  if (!runs) return null;
  const groups = runs.map(({ from, to }) => lines.slice(from, to));
  const pages = groups.map((g, k) => {
    // No newline before the first line: one right after `<code>` renders as a blank first line (the
    // HTML parser drops a newline only after `<pre>`), which every first page of a run showed.
    const nextPre = pre.slice(0, from) + `${g.join('\n')}\n` + pre.slice(to);
    const page = body.slice(0, only.start) + nextPre + body.slice(only.end);
    return `${pageTag(k === 0)}${k === 0 ? page : cont(page)}</section>`;
  });
  const cover = mast
    ? coverSection(openTag, chrome, { ...mast, intro: introOf(recipe, groups.length) }, layoutName)
    : null;
  return cover ? [cover, ...pages] : pages;
}

// ── public entry ──────────────────────────────────────────────────────────────
// Re-author one rendered read-across section as a carousel per its `recipe.strategy`.
// Every strategy shares ONE accent cover→content finish (the split-panel treatment the
// maintainer set as the fidelity bar) so a split reads as the same deck, just more of it:
//   · 'feature-cover'  — split-panel: feature cover → supporting points paginated.
//   · 'cover-rows'     — list-tabular: title cover → row-list paginated.
//   · 'cover-sides'    — compare-prose: cover (question) → one subject per page.
//   · 'cover-decision' — decision: verdict cover → justifications paginated.
//   · 'cover-code'     — compare-code: title cover → one code block per page, full width.
//   · 'cover-paginate' — dense lists/tables (legal batch): accent cover → the layout's OWN
//                        native cards paginated (partitionAxis), never flattened.
//   · 'math-structures'— math: dispatch on the RENDERED structure — equation+legend and step
//                        table delegate to cover-paginate; theorem's card stack and compare's
//                        columns slice one member per page; the two fixed scaffolds ring.
// (cover-rows / -sides / -decision share the `coverWindow` builder.)
// EVERY run then closes on the shared CLOSING page when the slide has trailing material —
// the below-note and the key insight together, built by the kernel, never by a strategy.
// Returns an ARRAY of section strings (the caller joins + renumbers data-lattice-slide),
// or null when the section doesn't parse as the expected shape (→ left for the ring).
// ── Per-strategy splitters ──────────────────────────────────────────────────
// One small builder per recipe strategy: parse the section's shape, build the
// page sections, apply that strategy's own minimum-parts threshold. Each
// returns the parts array or null (→ left for the ring). carouselize()
// dispatches through CAROUSEL_STRATEGIES; ctx carries
// { openTag, chrome, recipe, ratio, layoutName }.

function splitFeatureCover(inner, ctx) {
  const feat = readFeature(inner);
  if (!feat) return ctx.recipe.atSeam ? splitFeatureAtSeam(inner, ctx) : null;
  const parts = featureCoverSections(ctx.openTag, feat, ctx.chrome, ctx.recipe, ctx.layoutName);
  return parts.length >= 2 ? parts : null;
}

// THE SEAM SPLIT of a feature panel with no points to page (owner, 2026-11-06 "split at the seam";
// 2026-11-13 for split-panel `qr`): the feature takes the cover, the code takes the page after it. Only
// when the MEASURED plan says the slide overflows (`recipe.atSeam`): with no plan (`fit: heal`) a `qr`
// slide that fits must stay whole, and a count cannot tell. Declines (null) on any other shape.
function splitFeatureAtSeam(inner, ctx) {
  const mast = readFeatureMast(inner);
  if (!mast) return null;
  const { right, heading } = mast;
  // Fixed tags, so plain slicing, no regex (HARD RULE #32's census).
  const between = (html, open, close) => {
    const at = html.indexOf(open);
    const end = at < 0 ? -1 : html.indexOf(close, at + open.length);
    return end < 0 ? null : { outer: html.slice(at, end + close.length), inner: html.slice(at + open.length, end) };
  };
  const figure = between(right, '<figure class="qr-figure"', '</figure>')?.outer;
  if (!heading || !figure) return null;
  const caption = between(right, '<li>', '</li>')?.inner;
  const cover = {
    heading,
    watermark: mast.watermark,
    eyebrow: mast.eyebrow,
    subtitle: mast.subtitle,
    lede: mast.lede,
    pages: [['code', `<div class="split-qr-page">${figure}${caption ? `<p class="split-qr-caption">${caption}</p>` : ''}</div>`]],
  };
  const parts = coverWindow(ctx.openTag, cover, [], ctx.chrome, 1, (role) => `content split-panel-split split-panel-${role} form`, ctx.layoutName);
  return parts.length >= 2 ? parts : null;
}

// THE TITLE'S LEDE PAGE (owner, 2026-11-15; fit-everywhere-model.md §25). A title slide is the deck's
// cover, and a lede of sixty words under it ran off a phone page at the x1.4 type step. When the MEASURED
// plan says the title overflows (`recipe.atSeam`; a title has no members to page), the cover keeps the
// eyebrow and the title, and the prose paragraphs after the title take one page of their own, right after
// it, on the same canvas: the split-panel ruling of 2026-11-13 ("the lede gets its own page") applied to
// the deck's own cover. With no measured plan (`fit: heal`), a title never splits, and a title with no
// prose paragraph declines. A title is a flat section (no stage cell), so the pages are cut from it as
// authored: a paragraph is a top-level `<p>` that is not the eyebrow (a `<p>` holding only `<code>`).
function splitTitleLede(inner, ctx) {
  if (!ctx.recipe.atSeam) return null;
  // The slide's beats (a key insight, a below-note) close the run on the dispatcher's closing page, so
  // they ride neither page here: the same reading the dispatcher takes of this slide.
  const material = trailingSlotMaterialOf(inner, classOf(ctx.openTag));
  const beats = [...material.insight, ...material.note];
  const isBeat = (el) => beats.some((b) => el.start >= b.start && el.end <= b.end);
  // Top-level elements only: a paragraph inside a blockquote or a note is not part of the lede.
  const els = envelopeTopLevel(inner);
  // The heading: a title's `h1`; every other anchor's `h2` (closing, topic, divider).
  let h1 = els.findIndex((el) => el.name === 'h1');
  if (h1 < 0) h1 = els.findIndex((el) => el.name === 'h2');
  if (h1 < 0) return null;
  // The eyebrow is a paragraph holding one code element and nothing else (with or without attributes,
  // as the stylesheet's `:has(> code:only-child)` reads it).
  const isEyebrow = (el) => {
    if (el.name !== 'p') return false;
    const body = el.outer.slice(el.outer.indexOf('>') + 1, -4).trim();
    return body.startsWith('<code') && body.endsWith('</code>') && body.indexOf('<code', 1) < 0;
  };
  // Chrome and notes stay where they are. A title's eyebrow may be written after its heading; on every other
  // anchor only a code-only paragraph BEFORE the heading is the eyebrow, and one after it is content (a topic
  // fact's source line, which reads under the claim it supports).
  const layoutName = ctx.layoutName || 'title';
  // A closing's eyebrow is documented AFTER its heading (`h2 + p:has(> code:only-child)`, closing.docs.md), so
  // the code-only paragraph right after a closing's heading is its eyebrow too.
  const eyebrowAt = (el) => isEyebrow(el) && (layoutName === 'title' || els.indexOf(el) < h1 || (layoutName === 'closing' && els.indexOf(el) === h1 + 1));
  // A topic's derived track (`ul.tile-track`) is the slide's chrome: it stays on the cover with the heading.
  const isTrack = (el) => el.name === 'ul' && el.outer.slice(0, el.outer.indexOf('>')).includes('tile-track');
  // The engine's own berths (`data-lattice-berth`: the marker rail, the slide edge) are the page's furniture, not
  // the author's content, and the berth pass (fit-berth.js) gives every page its own set after the split. Left in
  // place they no longer ended the page once the split rail followed them, so the pass added a second set; so they
  // leave both pages here (checker, 2026-11-16).
  const isBerth = (el) => el.outer.slice(0, el.outer.indexOf('>')).includes('data-lattice-berth');
  const berths = els.filter(isBerth);
  // A `qr` anchor's code (`figure.qr-figure`, qr-general.transform.js) belongs with its heading: on the lede page it
  // would be a code with nothing saying what it opens (closing-QR audit, 2026-12-15).
  const isQr = (el) => el.name === 'figure' && el.outer.slice(0, el.outer.indexOf('>')).includes('qr-figure');
  const stays = (el) => ['header', 'footer', 'aside', 'nav'].includes(el.name) || eyebrowAt(el) || isBeat(el) || isTrack(el) || isBerth(el) || isQr(el);
  // EVERYTHING the author wrote after the title moves, in order: the lede paragraphs and whatever
  // follows them (a list, a figure), so the lede page keeps the authored order.
  const moved = els.slice(h1 + 1).filter((el) => !stays(el));
  if (!moved.some((el) => el.name === 'p')) return null;
  const drop = [...moved, ...beats, ...berths].sort((a, b) => b.start - a.start);
  let cover = inner;
  for (const span of drop) cover = cover.slice(0, span.start) + cover.slice(span.end);
  const cls = classOf(ctx.openTag);
  const { header, footer } = ctx.chrome;
  const layout = layoutName;
  // A lede longer than its page continues on the next one, at a sentence break (`ledeCont`, the page count the
  // measured split asks for when it sees the lede page itself overflow; owner, 2026-11-17, D1). One page otherwise.
  const groups = ledeGroups(moved.map((el) => el.outer), ctx.recipe.ledeCont | 0);
  if (layout === 'title') {
    const ledes = groups.map((g) => `${roleOpenTag(ctx.openTag, `${cls} title-lede`, false, 'body', 'title')}${header}<div class="title-lede-page">${g.join('\n')}</div>${footer}</section>`);
    // `title-cover` / `title-lede` name the two pages for the stylesheet and the split oracle (its coverClass).
    return [`${roleOpenTag(ctx.openTag, `${cls} title-cover`, true, 'cover', 'title')}${cover}</section>`, ...ledes];
  }
  // Every other anchor (owner, 2026-11-16: "lede page, all"): the moved elements sit straight in the section,
  // so the component's own child rules (`section.topic.fact > p`, `section.closing p`) style them as they did on
  // the whole slide. `lede-cover` marks the cover as an anchor's, so it keeps the deck footer (auto-split.js).
  const ledes = groups.map((g) => `${roleOpenTag(ctx.openTag, `${cls} ${layout}-lede lede-page`, false, 'body', layout)}${header}${g.join('\n')}${footer}</section>`);
  return [`${roleOpenTag(ctx.openTag, `${cls} ${layout}-cover lede-cover`, true, 'cover', layout)}${cover}</section>`, ...ledes];
}

// The below-note is NOT promoted to the cover lede any more. That promotion put a trailing
// footnote at the FRONT of the run, where it read as framing the author never wrote — and it
// consumed the note, so the run then ended with a key insight alone while its note sat on the
// cover. Trailing material closes the run; the cover carries masthead material (§0a).
function splitCoverRows(inner, ctx) {
  const heading = grab(inner, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const rows = readRows(inner);
  if (!heading || !rows) return null;
  const cover = { heading, intro: introOf(ctx.recipe, rows.length) };
  const parts = coverWindow(ctx.openTag, cover, rows, ctx.chrome, ctx.recipe.plan || ctx.recipe.perPage, (role) => `content list-tabular-split list-tabular-${role} form`, ctx.layoutName);
  return parts.length >= 2 ? parts : null;
}

// compare-prose, the FIDELITY treatment: the same accent cover→content finish as
// split-panel (not the editorial drop-cap/pull-quote), so a split comparison reads as
// the same deck. Cover (the question) → one subject per page → the shared closing page.
//
// IT NO LONGER BUILDS A VERDICT PAGE OF ITS OWN. It used to read the slide's trailing
// `.below-note` and re-author it as "The verdict" + a pull-quote — which CONSUMED the note,
// so the dispatcher's hoist saw its text already emitted and stood down, and a slide carrying
// a note AND a key insight ended `… body(the verdict) · insight`: the two beats on separate
// pages, which is precisely the retired 2026-07-26 placement the 2026-09-01 ruling replaced.
// The beats close the run TOGETHER on one page now, and that page is the kernel's
// (`closingPageFromMaterial`), so this strategy stops owning a second copy of the rule
// (HARD RULE #1). `compare-split-verdict`'s CSS goes with it — a rule whose only emitter is
// gone is dead weight the next reader has to disprove.
function splitCoverSides(inner, ctx) {
  const subjects = readSubjects(inner);
  if (!subjects) return null;
  const heading = grab(inner, /<h2[^>]*>([\s\S]*?)<\/h2>/) || '';
  const cls = (role) => `content compare-split compare-split-${role} form`;
  const parts = coverWindow(ctx.openTag, { heading, intro: introOf(ctx.recipe, subjects.length) }, subjects, ctx.chrome, 1, cls, ctx.layoutName);
  return parts.length >= 3 ? parts : null;
}

// decision: the verdict heading is the cover; the justifications (a top-level list
// after the masthead — Build / Why not buy / Why not delay) window beneath it. Same
// cover finish — the decision lands, then its reasons.
function splitCoverDecision(inner, ctx) {
  const heading = grab(inner, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const points = readSubjects(inner);
  if (!heading || !points) return null;
  const cover = { heading, eyebrow: grab(inner, /<div class="masthead-lede">[\s\S]*?<code>([\s\S]*?)<\/code>/), intro: introOf(ctx.recipe, points.length) };
  const parts = coverWindow(ctx.openTag, cover, points, ctx.chrome, ctx.recipe.plan || ctx.recipe.perPage, (role) => `content decision-split decision-${role} form`, ctx.layoutName);
  return parts.length >= 2 ? parts : null;
}

// ── compare-options strategy (split-compare — the two-way decision) ───────────
// WHY THIS NEEDS A STRATEGY AND NOT AN AXIS, measured rather than argued. By the time
// the splitter sees a `split-compare` section its transform has already built
// `.compare-right > .options > .option` DIVS — there is NO top-level list of options
// left. Enrolling it on a bare `item` axis therefore paginates the FIRST `<ul>` it
// finds, which is option A's inner rows, and leaves option B and the verdict as
// untouched siblings that repeat on every page (rendered and read, 2026-09-06). That
// is the `split-facts.js` refusal's real mechanism, one level deeper than the refusal
// recorded it: the note says the verdict repeats because it is a sibling of `.options`,
// which is true, but the options themselves stopped being a sliceable collection first.
// §5 of 2026-07-22 calls this class "slot insufficiency" — a generic walk cannot drive
// it, so a sovereign builder does.
//
// THE RUN, per the owner's ruling of 2026-09-06 (title, first card, second card,
// recommendation): cover (frame label · heading · context) → one `.option` per page →
// the verdict on its own CLOSING page. That last move is what answers the other half of
// the refusal: the verdict lands ONCE, at the end, where a recommendation belongs.
//
// Each body page keeps the component's OWN class and its own `.option` markup — ruling 1
// (reuse the component's styling, refine the shared envelope). `coverWindow` is
// deliberately NOT used here: it flattens members into generic `split-pt` rows, which
// would throw away the option card and its `.preferred` treatment. The left panel
// REPEATS on every body page on purpose — it is the question, and a comparison read one
// answer at a time needs the question beside each. The narrow-box `.options` grid is
// already single-column at tall/square/strip (split-compare.styles.css `[data-family]`),
// so a lone option fills the measure with no new rule.
function readCompareOptions(inner) {
  const leftAt = inner.indexOf('<div class="compare-left"');
  const rightAt = inner.indexOf('<div class="compare-right"');
  if (leftAt < 0 || rightAt < 0) return null;
  const left = inner.slice(leftAt, rightAt);
  const right = inner.slice(rightAt);
  const heading = grab(left, /<h2[^>]*>([\s\S]*?)<\/h2>/);
  const optsAt = right.indexOf('<div class="options"');
  if (!heading || optsAt < 0) return null;
  const optsOpen = right.indexOf('>', optsAt) + 1;
  const [optsSpan] = directChildren(right.slice(optsAt), 'div');
  if (!optsSpan) return null;
  const optsBody = right.slice(optsOpen, optsAt + optsSpan.end - '</div>'.length);
  const options = directChildren(optsBody, 'div').map((s) => optsBody.slice(s.start, s.end));
  if (options.length < 2) return null;
  // TRAILING MATERIAL BEYOND THE VERDICT. `.verdict` is the component's own slot, but an author
  // may also close the slide with a key insight or a below-note, and those land as siblings AFTER
  // `.compare-right`. Reading only `.verdict` dropped them — the rule-6 conservation gate caught
  // it on the `+key-insight` and `+note+insight` variants, which is exactly the job §5 gives it.
  // Berth divs (`data-lattice-berth`) are engine chrome, never content, so they are skipped.
  const [rightSpan] = directChildren(inner.slice(rightAt), 'div');
  const tail = rightSpan ? inner.slice(rightAt + rightSpan.end) : '';
  // THE VERDICT IS READ FROM ITS SLOT, and what sits between the options and it rides along.
  // `applyCompare` puts an author block no slot claims (a second paragraph, a note, a second
  // blockquote) inside `.compare-right` after `.options` and before `.verdict`. Reading "the first
  // blockquote in the zone" then took a second quote for the recommendation and dropped the real
  // one from the run, so the verdict is anchored on `.verdict` and those blocks are carried to
  // the closing page, after it (splitCompareOptions has why).
  const rightInner = rightSpan ? right.slice(0, rightSpan.end - '</div>'.length) : right;
  // The LAST match after `.options`: `applyCompare` emits `.verdict` as the zone's final child, so an
  // option or an unclaimed block carrying the same markup as raw HTML cannot stand in for it.
  const lastVerdict = rightInner.lastIndexOf('<div class="verdict"');
  const verdictAt = lastVerdict >= optsAt + optsSpan.end ? lastVerdict : -1;
  const verdict = verdictAt < 0 ? '' : (rightInner.slice(verdictAt).match(/<blockquote[\s\S]*?<\/blockquote>/) || [''])[0];
  const between = rightInner.slice(optsAt + optsSpan.end, verdictAt < 0 ? rightInner.length : verdictAt);
  const unclaimed = topLevelElements(between)
    .map((el) => ({ outer: between.slice(el.start, el.end), name: el.tag }))
    .filter((b) => b.outer.trim());
  // `el.tag`, NOT `el.name`. TWO walkers with the same name return DIFFERENT shapes:
  // `coda.topLevelElements` (imported here) yields `{tag, start, end}` while
  // `split-envelope`'s yields `{name, outer, …}`. Reading `.name` off coda's made both
  // guards below dead — `includes(undefined)` is always false, so the chrome filter never
  // filtered, and every beat carried `name: undefined`, which made
  // `closingPageFromMaterial`'s `s.name === 'p'` branch unreachable. That branch is the one
  // whose absence shipped a closing page with no hairline rule under the insight panel
  // (split-envelope.js). Found by the HARD RULE #25 checker; latent today only because
  // `applyCompare` leaves nothing after `.compare-right` but berth divs.
  // The page number is chrome too: carried as a beat, it painted the slide's number INSIDE the
  // closing band, and auto-split's k-of-N suffix (it renumbers the first `.lat-pagination` in a
  // page) then landed on that copy, leaving the real corner number unsuffixed.
  const extras = topLevelElements(tail)
    .filter((el) => {
      const open = tail.slice(el.start, tail.indexOf('>', el.start) + 1);
      return !['header', 'footer', 'nav'].includes(el.tag)
        && !/\sdata-lattice-berth\b/.test(open)
        && !/\sclass="[^"]*\blat-pagination\b/.test(open)
        && !/\sclass="[^"]*\bslide-bar\b/.test(open);
    })
    .map((el) => ({ outer: tail.slice(el.start, el.end), name: el.tag }))
    .filter((b) => b.outer.trim());
  return {
    heading,
    eyebrow: grab(left, /<span class="frame-label">([\s\S]*?)<\/span>/),
    lede: grab(left, /<p[^>]*>([\s\S]*?)<\/p>/),
    options,
    verdict,
    unclaimed,
    extras,
  };
}

function compareOptionSections(openTag, parsed, chrome, intro, layoutName) {
  const { header } = chrome;
  // `form` is appended by the caller below; strip any copy the source already carries so a
  // section authored with an explicit `form` does not end up with it twice.
  const bodyCls = classOf(openTag).split(/\s+/).filter((c) => c && c !== 'form').join(' ') || 'split-compare';
  const wrap = (klass, first, body, role) => `${roleOpenTag(openTag, klass, first, role, layoutName)}${header}${body}${footerCell(openTag, chrome)}</section>`;
  // The SHARED accent cover (`coverSection`, split-envelope.js) — the same field the
  // plain-partition path and cover-paginate open with, so a split-compare run leads in
  // looking like every other run (ruling 1: refine the shared envelope). Hand-rolling a
  // `split-compare-cover` class here shipped a cover with NO styling behind it, because
  // the `-cover` classes the other strategies pass all have CSS and an invented one does
  // not — caught by rasterizing the run, not by any gate.
  const out = [coverSection(openTag, chrome, {
    heading: parsed.heading, eyebrow: parsed.eyebrow, lede: parsed.lede, intro,
  }, 'split-compare')];
  // The question rides every body page beside its one answer.
  const ask = `<div class="compare-left">${parsed.eyebrow ? `<span class="frame-label">${parsed.eyebrow}</span>` : ''}<h2>${parsed.heading}</h2></div>`;
  for (const opt of parsed.options) {
    // NAME THE MEMBER. `applyRelationshipSignals` otherwise falls back to `membersIn`, which
    // reads a page's members as the first list's `<li>`s — and this page carries ONE option
    // card that has a list of its OWN, so the signal counted the option's ROWS: "Options 1-2
    // of 4" on a two-option comparison (rendered and read, 2026-09-06). auto-split.js names
    // this exact shape as the case a native-slice page must stamp itself out of.
    // THE SOURCE SECTION'S OWN CLASS, not a literal. `roleOpenTag` REPLACES the class
    // attribute and keeps only the canvas tokens, so a hardcoded `split-compare form` threw
    // away every modifier the author wrote — `accent` (which swaps the spectrum edge for a
    // solid bar, split-compare.styles.css:46), `compact` (which shrinks the whole --sp-*
    // scale), and any tint/mark treatment. Measured: `<!-- _class: split-compare accent
    // compact -->` split to body pages classed plain `split-compare form` while the unsplit
    // 16:9 render kept both. Found by the HARD RULE #25 checker, not by any gate. Every
    // native-slice strategy already reads `baseCls` off the source tag; this one now does too.
    const page = wrap(`${bodyCls} form`, false,
      `${ask}<div class="compare-right"><div class="options">${opt}</div></div>`, 'body');
    out.push(page.replace(/^<section\b[^>]*>/, (t) => withMemberLabel(t, opt, 'lat-label')));
  }
  return out;
}

function splitCompareOptions(inner, ctx) {
  const parsed = readCompareOptions(inner);
  if (!parsed) return null;
  const parts = compareOptionSections(ctx.openTag, parsed, ctx.chrome, introOf(ctx.recipe, parsed.options.length), ctx.layoutName);
  if (parts.length < 3) return null;
  // The recommendation closes the run on its own page — the whole point of the ruling — beside
  // any trailing beats the author wrote past it, in document order.
  // The unclaimed blocks FOLLOW the verdict here, although they precede it on the slide: the closing
  // page is a coda band, and its beat order is the insight then the note (lib/core/coda.js BEATS).
  // A `.below-note` ahead of the verdict panel is a shape the band's hairline rule does not expect.
  const beats = [
    ...(parsed.verdict ? [{ outer: parsed.verdict, name: 'blockquote' }] : []),
    ...parsed.unclaimed,
    ...parsed.extras,
  ];
  const closing = beats.length
    ? closingPageFromMaterial(ctx.openTag, ctx.chrome, beats, 'split-compare', parsed.heading)
    : null;
  if (closing) parts.push(closing);
  return parts;
}

function splitCoverCode(inner, ctx) {
  const code = readCode(inner);
  if (!code) return null;
  const parts = coverCodeSections(ctx.openTag, code, ctx.chrome, introOf(ctx.recipe, code.cols.length), ctx.layoutName);
  return parts.length >= 2 ? parts : null;
}

function splitRedlineBlocks(inner, ctx) {
  // One clause has no before/after pair to page; it splits as a passage when the measured plan
  // says it must (the `passage` strategy below), and stays whole otherwise.
  const parts = redlineBlockSplit(ctx.openTag, inner, ctx) || splitPassage(inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

// ── passage strategy (quote, citation-card, a one-clause redline) ─────────────
//
// A quoted passage, the cite above it, and the gloss list under it ("Why this matters.", "In plain
// English"). On a phone square the three together ran 300 to 600px past the footer, and none of the
// layouts split: the passage was atomic. The owner's ruling (2026-11-06, fit-everywhere-model.md §20):
// a slide that does not fit moves its gloss to the next page, and a passage longer than a page
// continues at a SENTENCE break, never mid-sentence.
//
// The MEMBERS are the passage's sentences (lib/core/passage-sentences.js), then the gloss list's
// items, in reading order. The measured split reads the same members in the rendered page
// (fit-measure.js `members`, the passage arm) and hands this a plan of members a page, so the cut
// is where the page really runs out. With no plan (`fit: heal`, the count split) the slide stays
// whole: a sentence has no count budget to cut it by.
//
// Each page is the source with spans replaced (the native discipline, `redlineBlockSplit`): the
// cite rides every page that carries a sentence, the passage's own element and attributes are kept
// around whatever sentences the page holds, and the gloss list keeps its tag around its items.
// What follows the passage before the list (a quote's attribution) rides the page with the last
// sentence; what follows the list rides the last page. Trailing beats leave every page: the
// dispatcher closes the run with them.
function splitPassage(inner, ctx) {
  const { openTag, recipe = null, layoutName = null } = ctx;
  const plan = Array.isArray(recipe?.plan) ? recipe.plan : null;
  if (!plan || !plan.every((n) => Number.isInteger(n) && n > 0)) return null;
  const src = withoutTrailingBeats(inner, classOf(openTag));
  const stage = extractStage(src);
  const cell = stage ? { start: stage.bodyStart, end: stage.bodyEnd } : { start: 0, end: src.length };
  const body = src.slice(cell.start, cell.end);
  // The passage is the stage's FIRST blockquote. A later one (a key insight the layout claims as
  // its own) is not a member: it rides with what follows the passage (the last page).
  const bqs = directChildren(body, 'blockquote');
  if (!bqs || !bqs.length) return null;
  const at = (span) => ({ start: cell.start + span.start, end: cell.start + span.end });
  const bq = at(bqs[0]);
  const bqHtml = src.slice(bq.start, bq.end);
  const openEnd = bqHtml.indexOf('>') + 1;
  const closeAt = bqHtml.lastIndexOf('</blockquote>');
  if (openEnd <= 0 || closeAt < openEnd) return null;
  const bqOpen = bqHtml.slice(0, openEnd);
  const bqInner = bqHtml.slice(openEnd, closeAt);
  // Cut only where a page begins: the sentences a page holds stay in the paragraphs the author wrote.
  // A redline may also break between clauses of one long sentence (owner, 2026-11-13; §23).
  const starts = passageCuts(bqInner, { clauses: classOf(openTag).split(/\s+/).includes('redline') });
  const sentenceCount = starts.length + 1;
  // The gloss: the first top-level list after the passage, inside the stage.
  const lists = [...(directChildren(body, 'ul') || []), ...(directChildren(body, 'ol') || [])]
    .map(at).filter((l) => l.start >= bq.end).sort((a, b) => a.start - b.start);
  const list = lists[0] || null;
  let listOpen = '';
  let listClose = '';
  let items = [];
  if (list) {
    const lHtml = src.slice(list.start, list.end);
    const lOpenEnd = lHtml.indexOf('>') + 1;
    const lCloseAt = lHtml.lastIndexOf('</');
    listOpen = lHtml.slice(0, lOpenEnd);
    listClose = lHtml.slice(lCloseAt);
    const lInner = lHtml.slice(lOpenEnd, lCloseAt);
    items = (directChildren(lInner, 'li') || []).map((li) => lInner.slice(li.start, li.end));
  }
  const count = sentenceCount + items.length;
  if (plan.reduce((a, b) => a + b, 0) !== count) return null;
  // The sentence each page begins on, and the passage cut at those sentences only.
  const pageStarts = [];
  plan.reduce((at, n) => { pageStarts.push(at); return at + n; }, 0);
  const cutAt = pageStarts.filter((i) => i > 0 && i < sentenceCount).map((i) => starts[i - 1]);
  const runs = splitHtmlAtText(bqInner, cutAt);
  const runOf = (i) => pageStarts.filter((st) => st > 0 && st < sentenceCount && st <= i).length;
  const mast = readMasthead(src);
  // A run of one page is a split only when a cover takes the masthead (the measuring build, §17).
  if (plan.length < 2 && !mast) return null;
  const lead = { start: cell.start, end: bq.start };
  const middle = { start: bq.end, end: list ? list.start : cell.end };
  const tail = list ? { start: list.end, end: cell.end } : null;
  const lastSentence = sentenceCount - 1;
  const baseCls = (openTag.match(/\sclass="([^"]*)"/) || ['', ''])[1];
  const slideTag = withRole(openTag.replace(/(\sclass=")[^"]*(")/, (_m, a, b) => `${a}${baseCls} lat-split-native${b}`), 'body');
  const contTag = slideTag.replace(/\sid="[^"]*"/, '');
  const cover = mast
    ? coverSection(openTag, chromeOf(src), { ...mast, intro: introOf(recipe, plan.length) }, layoutName)
    : null;
  const firstTag = cover ? contTag : slideTag;
  const pages = [];
  let from = 0;
  plan.forEach((n, k) => {
    const to = from + n;
    const own = (i) => i >= from && i < to;
    const firstSaid = from < sentenceCount ? from : -1;
    const said = firstSaid >= 0 ? [runs[runOf(firstSaid)]] : [];
    const glossed = items.filter((_h, j) => own(sentenceCount + j));
    // The cite (a `<p>` holding only code) rides every page with the quote; anything else above
    // the quote rides the first of them only, so it is printed once.
    const leadHtml = src.slice(lead.start, lead.end);
    const cites = leadHtml.match(/<p\b[^>]*>\s*<code\b[^>]*>[\s\S]*?<\/code>\s*<\/p>/g) || []; // regex-ok: runs on the slice above one quote (a cite line and a lead-in), never on a deck
    const leadOuter = !said.length ? '' : from === 0 ? null : cites.length ? `\n${cites.join('\n')}\n` : '';
    const spans = [
      { ...lead, outer: leadOuter },
      { ...bq, outer: said.length ? `${bqOpen}${said.join('')}</blockquote>` : '' },
      { ...middle, outer: own(lastSentence) ? null : '' },
    ];
    if (list) spans.push({ ...list, outer: glossed.length ? `${listOpen}${glossed.join('')}${listClose}` : '' });
    if (tail) spans.push({ ...tail, outer: k === plan.length - 1 ? null : '' });
    const page = spans.filter((sp) => sp.outer !== null && sp.end > sp.start)
      .sort((a, b) => b.start - a.start)
      .reduce((h, sp) => h.slice(0, sp.start) + sp.outer + h.slice(sp.end), src);
    const html = k === 0 ? page : page.replace(/<\/(h[12])>/, ' <span class="lat-cont">(cont.)</span></$1>');
    pages.push(`${k === 0 ? firstTag : contTag}${html}</section>`);
    from = to;
  });
  return cover ? [cover, ...pages] : pages;
}

function splitPassageStrategy(inner, ctx) {
  const parts = splitPassage(inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitRoadmapHorizons(inner, ctx) {
  const parts = roadmapHorizonSplit(ctx.openTag, inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitProgressRows(inner, ctx) {
  const parts = progressRowSplit(ctx.openTag, inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitTimelineItems(inner, ctx) {
  const parts = timelineItemSplit(ctx.openTag, inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitKanbanLanes(inner, ctx) {
  const parts = kanbanLaneSplit(ctx.openTag, inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitJourneyStages(inner, ctx) {
  const parts = journeyStageSplit(ctx.openTag, inner, ctx);
  return parts && parts.length >= 2 ? parts : null;
}

function splitCoverCards(inner, ctx) {
  const parts = coverCardsSections(ctx.openTag, inner, ctx.chrome, ctx.recipe, ctx.layoutName);
  return parts && parts.length >= 2 ? parts : null;
}

function splitCoverPaginate(inner, ctx) {
  const parts = coverPaginateSections(ctx.openTag, inner, ctx.chrome, ctx.recipe, ctx.ratio, ctx.layoutName);
  return parts && parts.length >= 2 ? parts : null;
}

/**
 * The strategies whose claimed beat RIDES A MEMBER — the only ones whose `coda.claims` is honored.
 *
 * A layout's claim says "I render this beat myself, in my own anatomy". The question the splitter
 * has to answer is narrower: would the beat still be RIGHT if the splitter left it alone? The test
 * is not whether the strategy re-emits source. It is WHERE in the emitted page the claimed element
 * lands.
 *
 *   · Inside a MEMBER → honor the claim. `redline` claims `blockquote` and its two passages ARE
 *     the members; each rides its own page, styled by the component that claimed it. Hoisting them
 *     would dismantle the slide.
 *   · In the repeated PREFIX or SUFFIX → never honor it. A native slice repeats everything outside
 *     the member set on every page, so a claimed note there is printed once per member. That is
 *     not survival, it is FM-2 duplication, and the conservation gate is blind to it (a multiset
 *     containment check only reports a shortfall, so counts that RISE always pass).
 *   · Outside the sliced subtree entirely → also never. `roadmap` docks its coda as a sibling of
 *     `.cell-stage`, while the slice is taken inside `.chart-body`, so a claimed note is in
 *     neither the prefix nor the suffix and reaches NO page at all.
 *   · A RE-AUTHORING strategy (the five cover recipes) rebuilds its body from parsed parts, so an
 *     element its parser does not read reaches no page either. `split-panel` claims both beats and
 *     renders NEITHER — it sweeps them into `.panel-right` unstyled, one of the swallowed cases
 *     lib/core/coda.js was written to end.
 *
 * `math-structures` IS HERE FOR A DIFFERENT REASON FROM `redline-blocks`, and the first version of
 * this note got that wrong — it claimed the entry "passes the test on every arm", which is false
 * on two of the four and cost an author's closing sentence four copies on a legend run and three
 * on a card stack (measured at portrait; found by the HARD RULE #25 checker).
 *
 * `math` claims `blockquote` AND `trailing-paragraph`, so asking the trailing scan with math's
 * class returns NOTHING — and on the paginated arms `splitEnvelope` asks it that way itself, so
 * the beat stayed in the trunk and `partitionAxis` copied it onto every page. Honoring the claim
 * did not de-duplicate anything there; it only switched off the rescue.
 *
 * So `math-structures` OWNS its trailing material on all four arms — it strips the beats
 * class-blind (minus anything that is a member) and builds the run's closing page itself, see
 * `mathBeats` / `withMathClosing`. The entry here is what stops the dispatcher from ALSO acting:
 * a class-blind hoist reads a theorem's three cards as a contiguous trailing run and would dump
 * them on a closing page. That is a narrower claim than "the beat rides a member", and it is the
 * true one.
 *
 * THIS SET HELD FOUR STRATEGIES AND THAT WAS WRONG (2026-09-02). It was built on "re-emits source",
 * which is a property of the strategy rather than of the claimed element, and `kanban`, `roadmap`
 * and `journey` all claim `trailing-paragraph` while docking it outside their member set. Measured
 * on a two-stage journey the below-note printed on BOTH pages; on a three-card roadmap it printed
 * on none. Only `redline` passes the real test, so only `redline` is here — and a strategy joins it
 * by showing that the claimed element rides a member, not by re-emitting markup.
 *
 * `title-lede` joins on that test: `title` claims `trailing-paragraph`, and its trailing paragraphs ARE
 * what the lede page carries. Hoisting them would print the lede twice, once on its page and once on a
 * closing page (owner, 2026-11-15; fit-everywhere-model.md §25).
 */
const MEMBER_CLAIM_STRATEGIES = new Set(['redline-blocks', 'math-structures', 'passage', 'title-lede', 'lede-page']);

const CAROUSEL_STRATEGIES = {
  'feature-cover': splitFeatureCover,
  'cover-rows': splitCoverRows,
  'cover-sides': splitCoverSides,
  'cover-decision': splitCoverDecision,
  'cover-code': splitCoverCode,
  'redline-blocks': splitRedlineBlocks,
  'kanban-lanes': splitKanbanLanes,
  'progress-rows': splitProgressRows,
  'timeline-items': splitTimelineItems,
  'roadmap-horizons': splitRoadmapHorizons,
  'journey-stages': splitJourneyStages,
  'cover-cards': splitCoverCards,
  'cover-paginate': splitCoverPaginate,
  'compare-options': splitCompareOptions,
  'math-structures': splitMathStructures,
  'code-cards': splitCodeCards,
  'title-lede': splitTitleLede,
  // The same split for every anchor (closing, topic, divider): owner, 2026-11-16, "lede page, all".
  'lede-page': splitTitleLede,
  passage: splitPassageStrategy,
};

/**
 * Put a coda cell a layout docked INSIDE one of its zones back at the section's top level, before the run is cut.
 *
 * `split-panel` docks its key insight and note at the foot of `.panel-right`, and `split-compare` after its verdict in
 * `.compare-right` (engineering/decisions/2026-11-20-coda-and-marp-parity.md). Every strategy here reads the slide's
 * trailing beats at the TOP level — the dispatcher's `trailingSlotMaterialOf`, `readCompareOptions`' `extras` — so a
 * cell nested in a zone reached no page: measured at `size: portrait`, both layouts lost the author's note (and
 * split-panel its insight) with no warning. Lifting it once, here, keeps every strategy's reader unchanged. A cell
 * already at the top level, or none, leaves the body as it is.
 */
function liftNestedCoda(inner) {
  if (typeof inner !== 'string') return inner;
  const at = inner.indexOf('<div class="cell-coda');
  if (at < 0) return inner;
  if (topLevelElements(inner).some((el) => el.start === at)) return inner;
  const [cell] = topLevelElements(inner.slice(at));
  if (!cell) return inner;
  const cellHtml = inner.slice(at, at + cell.end);
  const rest = inner.slice(0, at) + inner.slice(at + cell.end);
  // After the last top-level element that is not chrome, so a running footer stays last.
  const els = topLevelElements(rest);
  let j = els.length - 1;
  while (j >= 0 && (els[j].tag === 'footer' || rest.slice(els[j].start, rest.indexOf('>', els[j].start) + 1).includes(' data-lattice-berth'))) j--;
  const pos = j >= 0 ? els[j].end : rest.length;
  return rest.slice(0, pos) + cellHtml + rest.slice(pos);
}

function carouselize(openTag, inner, recipe, ratio, layoutName) {
  if (!recipe) return null;
  // Object.hasOwn guard: a plain [key] lookup inherits Object.prototype, so a
  // strategy like "toString" would return a truthy non-splitter (or crash on
  // "hasOwnProperty") instead of the unknown-strategy null the old if-chain
  // gave. checkSplit now rejects bad strategies at manifest LOAD, so this is
  // defense-in-depth for recipes that arrive outside loadAll (direct calls,
  // future runtime paths). (Found by the PR's independent checker.)
  const split = Object.hasOwn(CAROUSEL_STRATEGIES, recipe.strategy) ? CAROUSEL_STRATEGIES[recipe.strategy] : null;
  if (!split) return null;
  // A recipe scoped to one variant (`split.onlyVariant`) splits only a slide that carries it: `closing`
  // splits its `index` see-also list, never a one-line closing (owner, 2026-11-13). Declining here is a
  // veto, not "not my shape": no strategy that sets it is on auto-split's shape-reader fallthrough list.
  // `split.otherwise` names the recipe every OTHER slide of the layout takes (closing: a plain closing whose message
  // overflows gives it a lede page, owner 2026-11-16), carrying the measured plan's flags with it.
  if (recipe.onlyVariant && !classOf(openTag).split(/\s+/).includes(recipe.onlyVariant)) {
    if (!recipe.otherwise) return null;
    const flags = Object.fromEntries(['plan', 'atSeam', 'ledePage', 'ledeCont', 'foldCoda', 'noteOwn'].filter((k) => recipe[k] !== undefined).map((k) => [k, recipe[k]]));
    return carouselize(openTag, inner, { ...recipe.otherwise, ...flags }, ratio, layoutName);
  }
  inner = liftNestedCoda(inner);
  const chrome = chromeOf(inner);
  let parts = split(inner, { openTag, chrome, recipe, ratio, layoutName });
  // One body page is a run too when a measured plan placed a heading-less code block on it: its beats still close the
  // run on their own page below (`splitCodeCards`; finish-override.md 5 at portrait, 2026-11-17).
  const lonePlanned = parts?.length === 1 && recipe.strategy === 'code-cards' && Array.isArray(recipe.plan);
  if (!parts || (parts.length < 2 && !lonePlanned)) return parts;
  // The measured split saw this run's cover overflow: its lede takes a page of its own after the cover, for
  // every strategy, not only split-panel's (split-envelope.js `ledeOwnPage`; owner, 2026-11-16).
  if (recipe.ledePage) parts = ledeOwnPage(parts, openTag, chrome, layoutName, recipe.ledeCont | 0);
  // §8 rule 6 — CONSERVATION, and the 2026-09-01 CLOSING PAGE, applied once for every
  // strategy rather than ten times.
  //
  // A trailing key insight was dropped OUTRIGHT by every strategy except `cover-cards`:
  // measured with a sentinel across cover-sides, feature-cover, cover-rows, cover-decision and
  // cover-code — all five lost it, no page, no warning. Each re-authors its body from parsed
  // parts, so anything after the parsed structure never reaches an emitted page.
  //
  // Hoisted HERE, in the one dispatcher, so a strategy cannot forget — and the beats land on
  // ONE page, together, which is the ruling this dispatcher was the last holdout against. It
  // used to split them: the note was spliced into the LAST BODY page (the retired 2026-07-26
  // placement) and the insight got a page of its own, so a run carrying both ended
  // `… body(+note) · insight` instead of `… body · closing`.
  // The layout's claim is asked ONLY for a strategy that re-emits source (see
  // MEMBER_CLAIM_STRATEGIES). A re-authoring strategy passes no class, so every trailing shape
  // counts as a beat — because on that path the alternative to hoisting is losing it.
  const claimScope = MEMBER_CLAIM_STRATEGIES.has(recipe.strategy) ? classOf(openTag) : undefined;
  const material = trailingSlotMaterialOf(inner, claimScope);
  const beats = [...material.insight, ...material.note];
  if (!beats.length) return parts;
  // Does the strategy build its OWN closing page? Asked STRUCTURALLY, of the kernel-owned
  // role, not by testing whether the material's text appears somewhere in the emitted bytes.
  //
  // That text test is what used to guard this hoist, and it is unreliable in both directions.
  // It cannot see a DUPLICATE — containment only ever reports a shortfall — so `kanban-lanes`,
  // which swept the trailing material into the suffix it repeats on every lane, read as
  // "carried" while printing the key insight once per page (measured: 2 lanes, 2 copies). And
  // it reads a false positive whenever the material's words happen to occur in the body, which
  // would silently drop the page. `cover-paginate` and `cover-cards` route through
  // `splitEnvelope` / `closingPage` and stamp the role themselves; every other strategy now
  // strips the material from its own pages, so the answer is a fact about the emitted markup
  // rather than a guess about its words.
  if (parts.some((p) => /\sdata-split-role="closing"/.test(p))) return parts;
  // FOLDED: the host measured the last page and found room for the beats under its content
  // (`recipe.foldCoda`, lib/core/fit-measure.js `foldableBySlide`), so they close that page as
  // authored and the run needs no closing page.
  // `cover-paginate` hands the flag to `splitEnvelope`, which folds the beats into its last body page itself (and emits
  // its closing page when it does not fold), so a run whose last page already holds every beat, element for element, is
  // complete: folding again here, or building a closing page, printed the beats twice (checker, 2026-11-16).
  if (recipe.foldCoda && recipe.strategy === 'cover-paginate' && beats.every((b) => parts[parts.length - 1].includes(b.outer || inner.slice(b.start, b.end)))) return parts;
  // A run of one page never folds: its beats folded back onto it would be the slide as authored, which did not fit, and
  // its strategy has already taken them off the page (final checker, 2026-11-17). They close the run instead.
  if (recipe.foldCoda && parts.length > 1) {
    const html = beats.slice().sort((a, b) => a.start - b.start).map((b) => b.outer || inner.slice(b.start, b.end));
    const last = parts.length - 1;
    parts[last] = foldBeats(parts[last], html);
    return parts;
  }
  // The run's heading, so the closing page names the slide it closes exactly as the body pages
  // do — the same `readMasthead` the cover builder uses, not a second reader (HARD RULE #15).
  // A title has no `<h2>`; its heading is its `<h1>` (`title-lede`), read by plain search.
  const h1At = inner.indexOf('<h1');
  const h1Open = h1At < 0 ? -1 : inner.indexOf('>', h1At);
  const h1End = h1Open < 0 ? -1 : inner.indexOf('</h1>', h1Open);
  const heading = readMasthead(inner)?.heading || (h1End > 0 ? inner.slice(h1Open + 1, h1End).trim() : null) || null;
  const page = closingPageFromMaterial(openTag, chrome, beats, layoutName, heading);
  if (!page) return parts;
  // NO STRATEGY EMITS AN `insight` ROLE ANY MORE, so there is nothing to re-stamp. This carried a
  // `findIndex(insight) → withRole('body')` guard whose comment said `redline-blocks` leaves one
  // for a rescuable extra blockquote; `redlineBlockSplit` returns exactly two `body` sections and
  // never has. The role's only emitter was `insightPageFrom`, which the closing page replaced —
  // measured at zero across four full galleries. Both it and the guard are gone rather than kept
  // as insurance against a caller that does not exist (the same argument this change makes when
  // it deletes `compare-split-verdict`). Found by the HARD RULE #25 checker.
  parts.push(page);
  return parts;
}

/** `html` without its `div.chart-lead-block` wrappers and their content (depth-aware: a raw-HTML
 * lead may nest its own `<div>`s). */
function stripLeadBlocks(html) {
  const OPEN = '<div class="chart-lead-block">';
  let out = html;
  for (let at = out.indexOf(OPEN); at >= 0; at = out.indexOf(OPEN, at)) {
    const end = findMatchingClose(out, 'div', at);
    if (end <= at) break;
    out = out.slice(0, at) + out.slice(end);
  }
  return out;
}

/**
 * A FIGURE KEEPS THE STAGE (owner, 2026-11-17: "we always split chart and key insight so the chart has the stage";
 * fit-everywhere-model.md §25). A chart or diagram scales to its box instead of overflowing, so a long key insight under
 * it never clips: it shrinks the figure, sometimes until its own labels fall below the legibility floor. The measured
 * split sees that, or beats standing taller than half the figure's cell, when the figure would grow without them
 * (`measureFit`'s `insight` fact), and asks for this run: the slide as authored without its trailing beats, title and
 * all, so the figure takes the whole stage; then the run's closing page with the beats, the page every other run closes
 * on (`closingPageFromMaterial`). The figure is never cut: a graphic still never splits (§0c).
 * Null when the slide carries no beats.
 */
function insightOwnPage(openTag, inner, layoutName) {
  const material = trailingSlotMaterialOf(inner);
  const beats = [...material.insight, ...material.note];
  if (!beats.length) return null;
  const heading = readMasthead(inner)?.heading || null;
  const page = closingPageFromMaterial(openTag, chromeOf(inner), beats, layoutName, heading);
  if (!page) return null;
  // The figure's page is the slide itself, minus its beats: it carries no split role. A run's title shows on its cover
  // only (the carousel ruling hides it on body and closing pages), and this run has no cover, so a body stamp would
  // have dropped the slide's title from every page.
  return [`${openTag}${removeSpans(inner, beats)}</section>`, page];
}

module.exports = { carouselize, insightOwnPage, readSubjects, readFeature, readRows, readCode, nativeSliceSplit, CAROUSEL_STRATEGIES, MEMBER_CLAIM_STRATEGIES };
