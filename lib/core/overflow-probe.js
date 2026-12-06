/**
 * overflow-probe — the ONE source of truth for "does this slide overflow its
 * frame?", shared by every measurement site (HARD RULE #1).
 *
 * The naive test is `section.scrollHeight > section.clientHeight`. That was
 * correct while every component body flowed as direct children of `<section>`:
 * an over-stuffed body grew the section's scrollHeight, and the watcher saw it.
 *
 * The flex cell-tree (2026-06-26-frames-as-flex-cell-trees.md) changes that. A
 * bounded content Cell (`overflow: clip; min-height: 0`) CONTAINS its overflow —
 * so the cell can be 110px over its box while the SECTION reports zero overflow.
 * Left unfixed, the clip would silently swallow overflow: the red ring would
 * stop firing and the export "Overflows" warning would go quiet, so the content
 * would be lost off-cell with no signal. (Auto-split once divided slides by this
 * measured ratio; since 2026-09-01 it splits on structure and the probe feeds only
 * the ring and the warnings.) (Verified empirically on an
 * over-stuffed split-panel: section over 110px→0px once `.panel-right` clipped.)
 *
 * So overflow must be probed CELL-AWARE: a section overflows if its own box
 * overflows OR any bounded content Cell clips content internally. We surface a
 * clipped cell's internal overflow as section-equivalent (clientH + delta) so
 * the existing ratio math in measureOverflow keeps working unchanged — the ring
 * reports the real content height, not the clipped box.
 *
 * CLIP_CELL_SELECTOR lists the bounded CONTENT cells (doc §4c: content cells
 * clip AND report; decorative cells — watermark, atmosphere, the split feature
 * bleed — clip but are NOT probed, so an intentional decorative bleed never
 * trips the ring). `.cell-stage` is the standard frame's body cell (the generic-
 * prose + migrated-component body); `.panel-left`/`.panel-right`/`.compare-right`
 * are the split frames' panel bodies.
 *
 * IT IS NO LONGER THE WHOLE SET, and that is the 2026-08-03 change (#1299/#1300).
 * An allowlist is SILENT BY DEFAULT: a box that clips author content and nobody
 * remembered to add is invisible to the ring, the export warning and autosplit at
 * once. One missing `.panel-left` cost a slide its eyebrow and two-thirds of its
 * heading, at `over: false`, with no channel saying so. Both probes now DISCOVER
 * the clipping boxes they measure and name only the exceptions
 * (IGNORED_CLIP_SELECTOR); the curated list survives because the two probes trust
 * those cells with measures they do not extend to a box they merely found. Which
 * measure goes where, and why, is documented at each site below.
 */

const { BERTHS, BERTH_ATTR, RAIL_CLASS } = require('./fit-berth');

// Bounded CONTENT cells that clip their overflow and MUST be probed for it.
// Keep this in sync as frames adopt the flex cell-tree clip contract.
//
// `.panel-left` was missing from this list until 2026-08-03 and its absence was
// LOAD-BEARING: split-panel's left panel is `justify-content: flex-end;
// overflow: hidden`, so an over-stuffed panel threw its eyebrow and heading off
// the BLOCK-START edge, where `scrollHeight - clientHeight` reads zero. The cell
// was never probed, the section's own fold saw two panels that fit, and the slide
// shipped with 24 text rects cut — the worst by 882px — at `over: false`, with no
// ring, no pill and no console line (#1299). It is a bounded CONTENT cell by the
// cell-tree doc's own §5 table ("panel-left body"); the omission was an oversight,
// not a policy. That one missing selector is also why the ALLOWLIST shape below
// gained a discovery pass: a set maintained by hand is silent by default, and the
// thing it goes silent about is a whole slide's worth of heading.
/**
 * THE FRAME TOLERANCE, in layout px — the noise budget every fit verdict is read
 * against, and the single source for it (HARD RULE #1). It used to be a bare `12`
 * written out four times, with the reasoning in one of them.
 *
 * WHAT IT IS FOR. `scrollHeight - clientHeight` is not zero on a slide that fits:
 * nested flex/grid borders and shadows push it a few px past `clientHeight` with
 * nothing visibly cut, so a verdict taken at zero would ring on layouts that are
 * fine.
 *
 * WHY 12, AND WHY THAT NUMBER IS NOW OVERSTATED. The original justification was "the
 * smallest real bug observed in the gallery was a 211px overshoot", so anything under
 * 211 was free. That stopped being true long ago: #2252 measured a gantt painting
 * 10.2px outside `.cell-stage`, which is `overflow: clip`, with the export silent.
 *
 * SO WHY IS IT STILL 12? Because it is not only a report threshold — it feeds
 * `buildSplitVerdict`, and therefore AUTOSPLIT. Lowering it re-decides which slides
 * split corpus-wide, moving committed PDFs and page-count assertions, and it banks 34
 * unfixed slides in the `overflow:check` ratchet. That is its own change with its own
 * remediation.
 *
 * The measured case for lowering it, the full distribution over all 335 shipped decks,
 * and what it would cost are in
 * `engineering/decisions/2026-09-21-frame-tolerance-silent-window.md`. What this file
 * does instead is STOP THE WINDOW BEING SILENT: `NEAR_MISS_FLOOR` below, and the
 * emulator line that reads it.
 */
const FRAME_TOLERANCE = 12;

/**
 * The floor for "close enough to the tolerance to be worth saying out loud".
 *
 * Taken from the corpus distribution, not from taste: below 3 the band is dominated by
 * one slide shape the content probe answers `cut: false` on, and above it the measured
 * ink tracks the number. It costs an advisory on 34 slides across 21 of 335 decks.
 *
 * IT IS A FLOOR ON THE GEOMETRIC NEAR-MISS, NEVER AN AUDIT OF LOSS, and the printed
 * text has to say so — this is the one thing to keep if the rest of this comment is
 * ever trimmed. Section excess is UNCORRELATED with loss at the low end: a
 * formatter-truncated line crosses a box edge without moving scroll height at all, so
 * slides at 0.02px of excess do lose body content while slides at 8px lose nothing but
 * empty space. Of the 27 silent cuts the truthful probe finds corpus-wide this names
 * 18; nine sit below the floor and lowering it would not reach six of them, which sit
 * at excess 0. All of it, with the slides named, is in the decision note.
 */
const NEAR_MISS_FLOOR = 3;

/**
 * The advisory's TEXT, so a test can read the real thing.
 *
 * It lives here rather than inline in `lattice.js` for one reason, and it is
 * not tidiness: THREE tools harvest page numbers out of the export's buffer with
 * regexes, and two of them cross newlines and one ignores case —
 *
 *     tools/check-overflow-corpus.js  /OVERFLOW[^\n]*?pages? ([\d,\s]+)/  + a CONTENT CLIPPED twin
 *     tools/check-family-tiers.js     /OVERFLOW[\s\S]*?pages?\s+([\d,\s]+)/
 *     tools/lib/calibrate-core.js     /OVERFLOW[\s\S]*?pages?\s+([\d,\s]+)/i
 *
 * — so a reword of this line using the word "overflow" or writing `page 3` instead of
 * `p3` would be harvested as if it were real clipping, and an export carrying an
 * advisory and NO other warning is a buffer shape where "first match wins" protects
 * nobody. `test/unit/export/near-miss-advisory.test.js` guards that.
 *
 * ITS FIRST CUT GUARDED THE FORMAT STRING, WHICH DOES NOT WORK, and a HARD RULE #25
 * checker mutation-proved it: the page marker sits inside a nested template literal
 * (`${quiet.map((o) => `p${o.slide}…`)}`), so substituting every `${…}` for a digit
 * deletes the word beside it too, and `page ${o.slide}` rendered as "page 3" while the
 * guarded string never contained "page" followed by a digit. A function returning the
 * finished lines is the fix: the test renders the real text from real data and matches
 * the harvesters' own regexes against it.
 *
 * It reads FRAME_TOLERANCE directly rather than taking it as a parameter: a first cut
 * had one, no caller ever passed it, and a defaulted parameter nothing exercises is a
 * documented seam that does not exist.
 *
 * @param {{slide:number, px:number}[]} quiet  slides in the band nothing else reports
 * @returns {string[]} the lines to print, in order
 */
function formatNearMissAdvisory(quiet) {
  const many = quiet.length > 1;
  const list = quiet.map((o) => `p${o.slide} (${o.px}px)`).join(', ');
  return [
    `  \u24d8 INSIDE THE FIT TOLERANCE \u2014 ${quiet.length} slide${many ? 's' : ''} ${many ? 'paint' : 'paints'} `
      + `past a box that crops, by at most the ${FRAME_TOLERANCE}px budget every check above is read `
      + `against, so nothing reports ${many ? 'them' : 'it'}: ${list}.`,
    '    That box crops, so whatever sits outside it is gone from the export. This measure cannot',
    '    tell a cropped glyph from empty space, so it is a reason to LOOK, not a finding \u2014 check',
    '    these slides by eye.',
    '    On a CHART slide, `npm run check:chart-fit -- <deck>` measures the painted box against the',
    '    stage with 1.5px of slack. It covers chart slides only, and it re-renders at landscape,',
    '    portrait and square \u2014 so a deck declaring its own `size:` is measured in another frame.',
  ];
}

const CLIP_CELL_SELECTOR = '.cell-stage, .panel-left, .panel-right, .compare-right';

// Clip boxes that are NOT evidence of lost content, for BOTH probes.
//
// Three kinds, and each earned its entry on a measured false positive across the
// shipped corpus rather than on principle:
//
//   · DECORATIVE (doc §4c) — the split feature bleed and the ghost watermark /
//     letterform clip a deliberate overflow. Counting them re-opens exactly the
//     false ring §4c exists to prevent. Named as ELEMENTS (`div.watermark`,
//     `.tile-watermark`, `.split-feat-wm`), never as the bare class — see the note
//     above the constant for the hole that cost.
//   · INVISIBLE MIRRORS — KaTeX renders a `.katex-mathml` accessibility twin
//     inside a 1x1px `overflow:hidden` box. Its inner text sits under a `static`
//     parent, so a 955px Range rect qualifies as a cut bearer, and every one is a
//     phantom (#1300 item 4). Named EXACTLY, plus the image scrim.
//
//     NOT generalized to `[aria-hidden="true"]`, which the first cut did on the
//     theory that it was "the standards-level statement of the same fact". It is
//     not, and it broke both ways. Outward: `lib/engine/index.js` sets `html: true`,
//     so a deck author who wraps a slide in `<div aria-hidden="true">` — a
//     plausible, well-intentioned a11y move — turns off the ring, the pill, the
//     console line AND autosplit for that subtree, with no lint rule against it.
//     Inward: this engine puts `aria-hidden` on elements carrying VISIBLE AUTHOR
//     TEXT (`journey.transform.js:207` emits
//     `<span class="journey-actor-dot" aria-hidden="true">${label}</span>`), so
//     those labels could never be reported as cut. `aria-hidden` means "hidden from
//     assistive technology", which is not the same claim as "not content a sighted
//     reader can lose" — and this probe asks the second question. (HARD RULE #25
//     red team.)
//   · THE MARKER'S OWN CHROME — the overflow tab and the Fix-Me overlay must never
//     be the evidence that content was cut, or the marker justifies itself: draw a
//     tab, measure the tab, keep the tab.
//
// SVG-namespace boxes are excluded STRUCTURALLY rather than by name (see
// `inSvg` inside the probes): the UA stylesheet puts `overflow: hidden` on
// `<svg>`, `<marker>`, `<symbol>` and `<pattern>`, which made `<marker>` alone
// the single largest source of phantom clip boxes in the corpus — 225 of them,
// every one spilling and none cutting anything. A viewBox figure is
// container-responsive and never spills its box by construction; its failure mode
// is shrinking its own labels, which `probeFigureLegibility` owns.
//
// EVERY ENTRY IS NARROW ON PURPOSE, because both probes exclude by `closest()` and
// `closest()` takes the whole SUBTREE with it. A bare `.watermark` looked right and
// was a hole big enough to drive this entire change through: `watermark` is also a
// UNIVERSAL SECTION VARIANT (`section.content.confidential.watermark`,
// `section.split-panel.watermark`), so `el.closest('.watermark')` matched the SECTION
// from anywhere inside it — measured on the corpus, 6 slides and all 141 elements in
// them silently excluded from BOTH probes. That is exactly the blindness this file
// exists to remove, re-introduced by the list meant to make it precise. The
// decorative watermark is a `div`, so name the element, never the variant.
//
// THE RUNNING-FOOTER BAND IS NOT IN THIS LIST — and has no DETECTION exemption
// anywhere. It was named here for one commit, because reporting the footer's already-
// priced ellipsis made the new channel shout about a dated decision on most of its first
// hits, and `2026-07-27-footer-band-allocation.md` prices exactly one thing: the
// HORIZONTAL `text-overflow: ellipsis` tail of the footer's own TEXT. Naming the band
// here swallowed far more than that (the band's own `height: 1.6em; overflow: hidden`
// vertical clip, and any image `footer:` passes as raw HTML), and the same doc asks to be
// TOLD about even the tail it prices — its option (d), "so the author is told". So the
// probe reports every footer cut. What the READER is shown is a separate question,
// answered by `chromeOnly` in `probeContentClipped` — detection is general, treatment is
// not. (HARD RULE #25, rounds 2 and 3.)
//
// TWO LISTS, BECAUSE THERE ARE TWO QUESTIONS, and conflating them was an
// AUTHOR-REACHABLE KILL SWITCH for the entire register. One list matched with
// `closest()` served both, so a single class anywhere in a slide — `_class: content
// image-scrim`, or a hand-typed `<div class="tile-watermark">`, both legal because
// `lib/engine/index.js` sets `html: true` — turned off discovery in BOTH probes, and
// with `over` forced false, autosplit with them. Measured on a real export: the same
// ellipsed `<strong>` reported `content-cut: true` on a plain slide and `false` on the
// same slide carrying `image-scrim`, with `lint:deck` raising a WARNING at most.
//
// THE SET IS THE SAME; THE MATCHING IS NOT, and the matching was the whole defect.
//
//   · AS A CLIP BOX — matched with `matches()` on the box itself. "This box's clip is
//     decorative, so it is not evidence" is a property of ONE BOX. It needs no subtree
//     reach, and without the reach a class cannot silence anything but the element
//     carrying it. Every entry is element-qualified (`div.`, `span.`) because that is
//     what the engine emits, and the SECTION is never tested against the list at all —
//     the outermost boundary of a slide is not negotiable.
//   · AS A BEARER — matched with `closest()`, deliberately, because THAT claim really is
//     about a subtree: text inside a decorative watermark is not lost content, KaTeX's
//     `.katex-mathml` mirror is an invisible twin (23 boxes, a 955px phantom rect each),
//     and the marker's own chrome must never be the evidence that content was cut.
//
// A first cut split the ENTRIES between the two lists rather than the SEMANTICS, and
// dropping `.katex-mathml` from the box side put the mirror's 1x1px `overflow: hidden`
// box back into discovery: 13 math gallery slides went from clean to `over: true` on the
// corpus sweep, which is the phantom the exclusion was written for. Same set, two
// questions, two matchers.
//
// What the `closest()` half still allows, stated rather than hidden: an author who types
// `<div class="image-scrim">` around content can keep the CONTENT probe from counting it.
// That is a real residue, and it is bounded — the geometry probe, the ring, the console
// line and autosplit are all `matches()`-side now, so the catastrophic version (one class
// switching off the whole register for a slide) is gone.
//
// NOT generalized to `[aria-hidden="true"]`, which an earlier cut tried on the theory
// that it was "the standards-level statement of the same fact". It is not, and it broke
// both ways — an author's a11y wrapper silenced the register, and this engine puts
// `aria-hidden` on elements carrying VISIBLE AUTHOR TEXT (`journey.transform.js` emits
// `<span class="journey-actor-dot" aria-hidden="true">${label}</span>`).
// The Fix-Me signal lost its `.lattice-fixme-*` overlay layer when it became an
// `outline` on the culprit plus a `.fixme-tab` berth (base.modifiers.css "THE
// FIX-ME SIGNAL"). `.fixme-tab` is named here for the same reason its two
// siblings are — the marker's own chrome must never be the evidence that content
// was cut, or the marker justifies itself: draw a tab, measure the tab, keep the
// tab. The OUTLINE needs no entry: it is drawn outside the box model, so it
// contributes no rect and moves no edge either probe reads.
// DERIVED from the berth list, not re-typed beside it. This name has to stay in
// lockstep with what `fit-berth.js` actually emits, and the cost of it drifting is
// that the marker's own chrome becomes evidence that content was cut — draw a tab,
// measure the tab, keep the tab. A fourth register added to BERTHS is covered here
// automatically instead of waiting for someone to remember this line.
// Qualified on `[data-lattice-berth]`: only what fit-berth EMITTED is chrome. An
// author's own `<div class="overflow-tab">` is content and must stay measurable —
// otherwise typing that class into a slide is a way to hide content from both
// probes, which is the author-reachable kill switch the two-list split above
// exists to prevent.
// THE RAIL IS CHROME TOO, and it is not in `BERTHS`. The two capsule segments are
// wrapped in `.marker-rail`, which is the positioned box — so a probe that excluded only
// the segments would walk the rail itself, measure an engine-drawn marker as author
// content, and let the marker manufacture the overflow it is reporting. That is the exact
// failure this module's header names, one element up from where it was fixed last time.
const MARKER_CHROME_SELECTOR = [...BERTHS, RAIL_CLASS].map((c) => `.${c}[${BERTH_ATTR}]`).join(', ');
// The split pointer's LABEL is chrome whose truncation is the design, so its ellipsis must not be
// reported as content loss. The pill names the page the run goes to next; when a `comparison`
// signal runs long ("Option 1 of 6 · comparing …") the label ellipsizes BY RULE — a pill that
// wraps has stopped being a pill. Two things make this an exemption rather than a silencing.
// First, the string is ENGINE-GENERATED: `relationship.js` joins it from the member's own badges,
// so the diagnostic's advice — "Shorten the copy or give that box more room" — names an edit the
// author cannot make. Second, the probe firing here trains authors to ignore the one signal the
// export sign-off reads, which is the failure HARD RULE #29 names in as many words: a gate that
// cries wolf is one somebody switches off. Found by the #25 red-team pass, on a plain six-option
// `verdict-grid` — no shipped deck reaches it, but an author's deck does.
//
// THE SPLIT CAPTION IS DELIBERATELY *NOT* HERE, and the line between them is who can act. The
// caption is the AUTHOR'S `_footer:` words; when it exceeds the band the reader loses text that
// appears nowhere else, and "shorten the copy" is exactly the right advice. The owner ruled the
// ellipsis itself acceptable (2026-09-03) — that ruling is about what the page DRAWS, not about
// whether the exporter should mention it. Silencing that one would hide a real content loss
// behind a design decision.
//
// SCREEN-READER-ONLY TEXT clips by definition — `.chart-sr-only` is the 1px clip that keeps a
// chart's hidden data table and its spoken-only words off the page while leaving them in the
// accessibility tree. Its content is never painted, so its clip is never a loss; measured, a
// heatmap's hidden table (`cartesian.buildSrDataTable`) made every heatmap slide report
// "OVERFLOW … CLIPPED" and would have fed autosplit. Scoped to the chart frame, the only place
// the class takes effect, as a typed span's accessibility copy is (`[data-lattice-inline] span:has(> math):not(:only-child)`: the
// span holding a marked formula's MathML mirror beside its visible copy, which the typesetter clips to 1px; the host's marker, never the
// library's class, #3666 S6). A `no-title`
// pane's head (`div.lat-pane-head[data-hidden]`, lib/forms/cell/pane/pane.css) is the same 1px
// clip for the same reason: the pane title stays in the document for a reader and the outline,
// and is never painted (measured: examples/pane-layouts.md page 5 reported CLIPPED on it alone).
//
// THE UNDERPAINTING'S BRUSH SPAN (`span.lattice-paint-brush`, lib/core/image-painting.js) clips a
// band one tile wider than itself on purpose: the band slides inside it while a picture loads. It
// holds no content, so its clip is never a loss; left in, it raised `clipSuspect` on every slide
// with a loading picture and bought a content walk per probe that could find nothing.
// A TYPESET FORMULA'S HIDDEN COPY (`[data-lattice-inline] span:has(> math):not(:only-child)`): with
// math output `htmlAndMathml`, the typesetter writes the MathML copy for a reader in a 1px clip box
// BESIDE the visible copy, so it is never a loss. With output `mathml` the `<math>` holder is the
// visible formula and the only child, so it stays a bearer and a clip box (card grader on 468c4f7, D1).
const IGNORED_CLIP_SELECTOR = `div.watermark, div.tile-watermark, div.split-feat-wm, div.split-feat-bleed, div.image-scrim, [data-lattice-inline] span:has(> math):not(:only-child), span.lat-split-label, .chart-frame .chart-sr-only, div.lat-pane-head[data-hidden], span.lattice-paint-brush, ${MARKER_CHROME_SELECTOR}`;
// The same set. The NAME is what differs, because the matcher differs — see above.
const IGNORED_BEARER_SELECTOR = IGNORED_CLIP_SELECTOR;

// §8 rule 8's legibility floor, as a FRACTION OF SLIDE HEIGHT — the smallest a viewBox figure's own
// text may render before the slide gets the honest ring instead of a silent shrink.
//
// A fraction, not an absolute px, because a deck is displayed scaled-to-fit: what a viewer perceives
// is the glyph's size RELATIVE to the slide, and that is also the only measure a figure's own design
// controls (its text is N user units in an M-unit viewBox, so it scales with whatever box it gets).
// An absolute px constant looked preset-invariant and is not: the SAME `state-chart` gallery figure
// measures 5.2px at `square`, 6.7px at `portrait`, 7.9px at `hd` and 23.7px at `4K` — one design,
// a 4.5× spread, and one preset where an 8px floor silently passed it. As a fraction of slide height
// `hd` and `4K` agree exactly (1.10% both), which is what an invariant floor has to do. (Found by
// the HARD RULE #25 inversion pass, which measured the spread across every preset.)
//
// 1% is a LEGIBILITY judgment, not a number fitted to the catalog: at 1% of slide height a glyph is
// ~2mm on a laptop-sized slide and ~2cm projected — the point below which a label stops being read
// and starts being decoration.
//
// MEASURED against every shipped chart + diagram gallery through the emulator (the surface this gate
// actually runs on, so the numbers are the ones a deck really gets). EIGHT slides fall below it:
//
//   diagram p15 0.70 · state-chart p6 0.74 · diagram p26 0.78 · state-chart p5 0.81
//   diagram p8 0.86 · diagram p17 0.86 · radar p7 0.95 (the `small-multiples` variant) · diagram p27 0.98
//
// They fire ON PURPOSE — they are the rule's own subject: a figure whose labels render at 0.70% of
// the slide is exactly the "ships silently at 6px type" this rule was written about.
//
// DISCLOSED, because the margin is thin: the catalog straddles this floor rather than clearing it.
// The nearest above are `state-chart` p9 and `diagram` p12 at 1.09, then p2/p7/p29 at 1.11 and
// `quadrant`'s densest at 1.13 — one re-tune away from ringing. Everything else clears with room.
// The floor was not moved to buy that margin; a floor chosen to keep the catalog quiet is not a floor.
//
// MERMAID'S HTML LABELS ARE MEASURED TOO. Mermaid runs with `htmlLabels`, so a flowchart's labels
// are `<foreignObject>` HTML, not SVG `<text>`: `diagram` p16/p22/p24 carry 39 / 6 / 25 such labels
// and zero `<text>`. This probe once counted them as unmeasured and printed a separate "NOT
// MEASURED" line for them; it sizes them now (the foreignObject arm in `probeFigureLegibility`), so
// the numbers above were taken before that arm and cover the `<text>` figures only. A label that
// renders no box still comes back `unmeasured`, and the export still says so rather than hide it.
//
// (Measure it the same way if you re-calibrate: render through `node lattice.js` AND read
// the result at the deck's own slide canvas — the emulator sets `page.setViewport({width: slideW,
// height: slideH})`. A figure's box, and so its scaled text, depends on the viewport, so loading the
// exported HTML at some other size reports different numbers for the same slide. Getting this wrong
// is how the first version of this comment shipped values that did not reproduce.)
const FIGURE_TEXT_FLOOR_RATIO = 0.01;

/**
 * Does `s` (a slide <section>) overflow its frame, counting the internal
 * overflow of any bounded content cell that clips? Pure + browser-evaluable
 * (no closures, no module refs) so it can be `.toString()`-injected into the
 * emulator's inline watcher and page.evaluate contexts verbatim.
 *
 * SCALE-AWARE, because two of its three measures disagree about units under a
 * CSS transform. `getBoundingClientRect()` returns the VISUAL box — a section
 * at `scale(0.54)` reports 0.54× its layout size — while `scrollHeight` /
 * `clientHeight` / `offsetHeight` are transform-blind LAYOUT px. The probe mixes
 * both (rect geometry for spill, scroll dims for a child's hidden content), so
 * on a scaled section the two arrive in different units and the sum is neither.
 * The docs-site filmstrip (docs/src/playground/deck-preview.js) scales every
 * `<section>` to fit the preview pane, so this is the common case, not a corner:
 * the SAME over-stuffed matrix-grid measured 30px over at scale 1 and 17px over
 * at scale 0.543 — and with TOL at 12 that is the difference between a ring and
 * silence. (The Studio's single-slide preview scales the IFRAME ELEMENT instead,
 * so its sections are unscaled and it never saw this; the two surfaces
 * disagreeing about the same slide is what surfaced it.)
 *
 * So everything is normalized to LAYOUT px: `k` is the section's cumulative
 * visual scale (rect height ÷ offsetHeight — cumulative, so an ancestor's
 * transform counts too), rect-derived spill is divided by it, and a layout-px
 * quantity folded onto a rect is multiplied by it first. k falls back to 1 when
 * there is no rect or no offsetHeight (the pure-dims unit fakes), which is the
 * unscaled case, so nothing downstream changes for an untransformed slide.
 *
 * @returns {{over:boolean, vOver:boolean, scrollH:number, clientH:number, overCells:Array<{index:number,dy:number,dx:number}>}}
 *   vOver = vertical overflow only (autosplit can only fix vertical);
 *   scrollH/clientH = the EFFECTIVE vertical extent (cell overflow folded in),
 *   for the caller's ratio math. overCells lists, by INDEX into
 *   `clipSelector`'s NodeList (never an element reference — this function is
 *   also injected into the emulator's page.evaluate context, and DOM refs
 *   can't cross that boundary), every clip cell whose own spill exceeded TOL.
 *   A clip cell that overflows genuinely clipped its own content — unlike a
 *   grow-to-fit grid card, it never pushed a neighbor — so this is a safe
 *   per-element "cause" signal where naive section-level geometry isn't (see
 *   engineering/decisions/2026-07-10-overflow-cause-highlighting.md).
 */
function probeSectionOverflow(s, clipSelector, TOL, ignoreSelector) {
  // Measure `box`'s content spill past its own rect from its FLOWED children's
  // layout rects: skips position:absolute/fixed children (decorative placement,
  // not content — a moved logo, a docked footer) and 0x0 rects
  // (display:contents / empty). With `foldChildOverflow`, each child also
  // contributes its own internal overflow (scrollHeight − clientHeight, folded
  // onto its content bottom/right) — a height-constrained body whose descendant
  // content spills would otherwise read as fitting (its BOX fits; its content
  // doesn't). Returns null when there were no measurable flowed children, so
  // callers can keep the legacy raw-dims path for the pure-dims unit fakes.
  // NESTED (not module-level) on purpose: this whole function is
  // .toString()-injected into page.evaluate / the emulator's inline watcher,
  // so everything it needs must travel inside its own source.
  // Does `el` clip its OWN overflow? A clip box hiding content is doing its job (a
  // container-responsive figure wrapper, a scroll region), so its hidden pixels are not
  // evidence the SLIDE overflows. Only a visible-overflow child that reports hidden pixels
  // has been squeezed by its parent's layout — that content is painting over its siblings.
  // NESTED for the same reason as `flowedSpill`: this whole function is .toString()-injected.
  function clipsOwnOverflow(el) {
    if (typeof getComputedStyle !== 'function') return false;
    const st = getComputedStyle(el);
    const oy = st.overflowY;
    const ox = st.overflowX;
    return (oy && oy !== 'visible') || (ox && ox !== 'visible');
  }
  // Does `el` TRUNCATE ITS OWN LINE — `text-overflow: ellipsis` on a non-wrapping,
  // clipping box? Such a box is not failing to hold its content; ellipsizing is the
  // DESIGNED answer to a line that runs long, and the box applies it itself. Its
  // children's HORIZONTAL spill is therefore the mechanism working, not evidence that
  // the SLIDE overflows — so it raises `clipSuspect` (there really is hidden text, and
  // `probeContentClipped` classifies it, `chromeOnly` and all) but never `over`.
  //
  // WHY THIS IS NEEDED AT ALL, measured. The standard frame's footer cell is exactly
  // this box. A plain text footer is invisible to discovery — no element children, so
  // `flowedSpill` has nothing to measure. Put ONE inline element in it (a `<code>` from
  // a backticked word, a `<strong>`, an `<em>`) and the element's rect lands past the
  // footer's right edge, `flowedSpill` reads it as geometric spill, and `over` comes
  // back true for a slide whose body fits perfectly. On split-panel.gallery.md at
  // portrait that fired on 28 of 71 pages — `_footer:` values generated from the
  // manifest's variant summaries, which carry `` `proof` `` in backticks (#2138).
  //
  // WHAT `over` ACTUALLY DRIVES, corrected. The first version of this note said "it drives
  // AUTOSPLIT, so those pages were candidates to be cut into a run because a word in the footer
  // was in backticks." That has not been true since 2026-09-01: the split is STRUCTURAL and
  // consults no measurement (`lattice.js` says so at the `SPLIT_VERDICT_SRC` import;
  // `over` fed `resplitDoc` until then). No slide was ever cut for a backticked footer word, and
  // a reviewer should not accept a weakened probe for a benefit that does not exist.
  //
  // The three consumers it does have are enough on their own:
  //   · the author's overflow RING and the export's "⚠ OVERFLOW … CLIPPED" line — 24 false
  //     alarms on one gallery is the cry-wolf case this exists to end;
  //   · `frameOver()` (lattice.js), the `guards: strict` trim revert — a cut whose only
  //     residual spill is a footer's designed ellipsis is now KEPT rather than thrown away;
  //   · `tools/check-overflow-corpus.js`'s ratchet, whose floor these pages were inflating.
  // (Found by the HARD RULE #25 inversion, which read the emulator rather than the commit.)
  //
  // WHY NOT `IGNORED_CLIP_SELECTOR`. That list is the escape hatch for a DECORATIVE
  // clip — a watermark, a scrim, a bleed — and the footer's clip is not decorative: it
  // really is hiding text a reader would want. Listing the footer there switches off the
  // `clipSuspect` → `probeContentClipped` path that reports the ellipsis correctly
  // today. This exemption is narrower in what it removes (one axis of one contribution)
  // and wider in what it covers (any box that truncates its own line, not just a footer).
  //
  // VERTICAL SPILL STILL COUNTS. `text-overflow` says nothing about height: a nowrap
  // ellipsis box whose children spill BELOW it is overflowing in an axis it does not
  // handle, and that is a real cut.
  function truncatesOwnLine(el) {
    if (typeof getComputedStyle !== 'function') return false;
    const st = getComputedStyle(el);
    if (!st.textOverflow || st.textOverflow === 'clip') return false;
    // `text-overflow` is INERT without both of these — a wrapping box never reaches its
    // inline end, and a visible-overflow box paints past the edge instead of ellipsizing.
    // Testing the declaration alone would exempt a box that is really spilling.
    if (!st.overflowX || st.overflowX === 'visible') return false;
    const ws = st.whiteSpace;
    if (ws !== 'nowrap' && ws !== 'pre') return false;
    // …AND THE BOX MUST ACTUALLY BE ABLE TO ELLIPSIZE. `text-overflow` acts on a block
    // container's own inline formatting context, so it does nothing on a FLEX or GRID container —
    // this repo's own CSS says so twice (`lib/forms/cell/stage/stage.css`,
    // `lib/base/base.modifiers.css`). Measured in Chrome 131 across five identically-sized boxes:
    // a block container with a text node ellipsizes; flex and grid containers hard-clip
    // mid-glyph, losing text with no ellipsis at all. Exempting those from `over` would trade a
    // false positive for a silent content loss, which is the worse direction.
    //
    // No corpus instance today — every one of the 29 exempted boxes across five galleries at
    // portrait is a `display: block` footer with a genuine ellipsis — so this is a pin, not a
    // fix. Found by the HARD RULE #25 red team.
    const d = st.display;
    return d !== 'flex' && d !== 'inline-flex' && d !== 'grid' && d !== 'inline-grid';
  }
  // Is `el` an SVG-namespace box? The UA stylesheet clips <svg>/<marker>/<symbol>/
  // <pattern>, so discovery reads them as bounded content cells — 225 phantom boxes
  // across the corpus, `<marker>` alone. A viewBox figure never spills its box;
  // probeFigureLegibility owns its real failure mode. NESTED, like everything else
  // here, because this function is .toString()-injected whole.
  function inSvg(el) {
    return el.namespaceURI === 'http://www.w3.org/2000/svg';
  }
  function flowedSpill(box, foldChildOverflow, k) {
    if (typeof box.getBoundingClientRect !== 'function' || !box.children || !box.children.length) return null;
    const br = box.getBoundingClientRect();
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity, seen = 0;
    for (let i = 0; i < box.children.length; i++) {
      const ch = box.children[i];
      if (typeof getComputedStyle === 'function') {
        const pos = getComputedStyle(ch).position;
        if (pos === 'absolute' || pos === 'fixed') continue; // placement, not content
      }
      const r = ch.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      seen++;
      let cBottom = r.bottom, cRight = r.right;
      if (foldChildOverflow) {
        // Guarded for the pure-dims fakes whose children carry no scroll/client numbers.
        // Scaled INTO rect space by `k` before the fold: these are layout px and `r` is
        // visual px, so adding them raw over-reports by 1/k on a scaled section.
        const ivh = typeof ch.scrollHeight === 'number' && typeof ch.clientHeight === 'number' ? ch.scrollHeight - ch.clientHeight : 0;
        const ivw = typeof ch.scrollWidth === 'number' && typeof ch.clientWidth === 'number' ? ch.scrollWidth - ch.clientWidth : 0;
        if (ivh > 0) cBottom = r.bottom + ivh * k;
        if (ivw > 0) cRight = r.right + ivw * k;
      }
      if (r.top < top) top = r.top;
      if (cBottom > bottom) bottom = cBottom;
      if (r.left < left) left = r.left;
      if (cRight > right) right = cRight;
    }
    if (!seen) return null;
    // spill past EITHER edge (a centered overflow spills both top and bottom),
    // divided back out of visual space so the caller gets LAYOUT px like the
    // scroll/client dims it will be compared against.
    return {
      overV: ((br.top - top > 0 ? br.top - top : 0) + (bottom - br.bottom > 0 ? bottom - br.bottom : 0)) / k,
      overH: ((br.left - left > 0 ? br.left - left : 0) + (right - br.right > 0 ? right - br.right : 0)) / k,
    };
  }

  // The section's cumulative VISUAL scale (see the header note). offsetHeight is
  // the untransformed layout height, so rect ÷ offset is the whole transform
  // chain's effect, ancestors included. 1 whenever it can't be measured or is
  // within rounding of unscaled — offsetHeight is integer-rounded, so a hair
  // either side of 1 is noise, not a transform.
  let K = 1;
  if (typeof s.getBoundingClientRect === 'function' && typeof s.offsetHeight === 'number' && s.offsetHeight > 0) {
    const kr = s.getBoundingClientRect().height / s.offsetHeight;
    if (kr > 0 && kr < 100 && Math.abs(kr - 1) > 0.005) K = kr;
  }

  let scrollH = s.scrollHeight;
  const clientH = s.clientHeight;
  let scrollW = s.scrollWidth;
  const clientW = s.clientWidth;

  // The section's OWN content overflow, measured from its FLOWED children — NOT
  // the raw scroll dims. Raw scrollHeight/scrollWidth count DECORATIVE,
  // out-of-flow chrome intentionally placed against (or bleeding past) the slide
  // edge — a finish MARK/EDGE pseudo or a moved deck-logo — and counting those
  // as content overflow false-trips the ring / export warning / autosplit.
  // foldChildOverflow=true restores the detection raw scroll extent gave for a
  // height-constrained body whose content spills inside a fitting box (the
  // STAGE_DEFERRED chart/gantt/timeline bodies with no clip cell). Falls back
  // to raw dims when there are no measurable children (the unit fakes).
  const secSpill = flowedSpill(s, true, K);
  if (secSpill) {
    scrollH = clientH + (secSpill.overV > 0 ? secSpill.overV : 0);
    scrollW = clientW + (secSpill.overH > 0 ? secSpill.overH : 0);
  }

  // Bounded content cells clip their overflow (overflow:clip; min-height:0), so
  // the SECTION can report zero while a cell is 110px over. Probe each cell and
  // surface its internal overflow as section-equivalent (clientH + delta) so the
  // caller's ratio math keeps working. `scrollHeight - clientHeight` alone
  // UNDER-reports a CENTERED (or bottom-anchored) cell — content clipped off the
  // TOP sits at a negative offset scrollHeight never counts — so also measure
  // the true spill from the children's layout rects and take the larger:
  // flex-start stays correct, center / flex-end get caught.
  const cells = s.querySelectorAll(clipSelector);
  const overCells = [];
  let maxSqueezed = 0;
  let clipSuspect = false;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    let dy = c.scrollHeight - c.clientHeight;
    let dx = c.scrollWidth - c.clientWidth;
    const cellSpill = flowedSpill(c, false, K);
    if (cellSpill) {
      if (cellSpill.overV > dy) dy = cellSpill.overV;
      if (cellSpill.overH > dx) dx = cellSpill.overH;
    }
    // …and the amount a SQUEEZED child is hiding. Neither measure above can see it: the cell's own
    // `scrollHeight - clientHeight` is zero because the flex layout SHRANK the child to make it fit,
    // and the rect walk finds no geometric spill for the same reason — a squeezed middle child's
    // folded bottom still sits above a later sibling's. So there is no overflow anywhere in the
    // geometry, and the content is simply drawn on top of itself.
    //
    // This is the common flex case, not a corner: `section.checklist > .cell-stage` distributes its
    // rows, so a `<ul>` wanting 538px in a 434px slot reports rect 434 / scrollHeight 538 while the
    // cell reports zero. Seen on a real render — a checklist with a lede, eight items, a note and a
    // key insight drew its rows over each other with NO warning and no split, because every level of
    // the measurement said it fit. The hidden amount IS the overflow, so sum it across the cell's
    // children (the same `scrollHeight - clientHeight` subtraction `flowedSpill`'s fold already
    // uses, applied where it is not masked).
    //
    // ONLY children whose own overflow is VISIBLE. A child that CLIPS is a designed clip box
    // doing its job, and its `scrollHeight - clientHeight` is not evidence the slide overflows:
    // `.chart-body` wraps a container-responsive figure at `overflow: hidden` and steadily
    // reports ~43 hidden px on a page that plainly fits. Counted, that produced a false
    // "⚠ OVERFLOW … CLIPPED" on two shipped decks (examples/portrait-gantt-statechart pages 4-5,
    // the gallery's cycle page) where the PDF is pixel-identical to `main` — and worse, the false
    // measurement fed `resplitDoc`, so a fitting slide was cut into a cover plus two half-empty
    // body pages whose overflow never cleared, because the phantom travels with the content.
    // The genuine case measures the other way round: a flex-crushed child sits at
    // `clientHeight: 0` with `overflow-y: visible`, its content painting over its siblings with
    // nothing anywhere to clip it. Visible-overflow children are exactly the ones nothing else
    // can see. (HARD RULE #25 red team, on real renders.)
    //
    // And measured GEOMETRICALLY, against the right LIMIT — which is what the content actually
    // collides with. Two earlier attempts got the limit wrong in opposite directions:
    //
    //   · a bare SUM of hidden pixels over-reported. The gallery's `cycle` page has a `<ul>`
    //     hiding 43px inside a cell with a third of its height free: the content lands in blank
    //     space and nothing is lost, yet it printed "⚠ OVERFLOW … CLIPPED" and fed `resplitDoc`,
    //     which cut a fitting slide into half-empty pages.
    //   · "does it clear the CELL's bottom edge" under-reported, and that is worse. A crushed
    //     child in the MIDDLE of a cell paints over its FOLLOWING SIBLINGS long before it reaches
    //     the cell's edge. On examples/split-relationship.md the checklist's `<ul>` was squeezed
    //     to 125px with 375px of content, and its rows drew straight over the closing paragraph
    //     and the key insight — a page shipped with text on top of text and no warning at all.
    //
    // So the limit is the NEXT flowed sibling's top, or the cell's content bottom for the last
    // child. That is the line the content cannot cross without covering something. MAX, not sum:
    // each child is measured against its own limit, so adding them double-counts.
    let squeezed = 0;
    const cRect = typeof c.getBoundingClientRect === 'function' ? c.getBoundingClientRect() : null;
    const kids = cRect && c.children ? c.children : [];
    const flowedRect = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      if (typeof getComputedStyle === 'function') {
        const pos = getComputedStyle(el).position;
        if (pos === 'absolute' || pos === 'fixed') return null; // placement, not content
      }
      const r = el.getBoundingClientRect();
      return r.width === 0 && r.height === 0 ? null : r;
    };
    for (let k = 0; k < kids.length; k++) {
      const ch = kids[k];
      if (typeof ch.scrollHeight !== 'number' || typeof ch.clientHeight !== 'number') continue;
      if (clipsOwnOverflow(ch)) continue;
      const hidden = ch.scrollHeight - ch.clientHeight;
      if (hidden <= 0) continue;
      const r = flowedRect(ch);
      if (!r) continue;
      // …AND ONLY AGAINST A SIBLING THIS CHILD COULD ACTUALLY COVER: one that OVERLAPS IT
      // HORIZONTALLY and STARTS BELOW IT. Both halves, and it keeps looking until it finds
      // one — a sibling that fails either test is skipped, not treated as the answer.
      //
      // "The next flowed sibling's top" assumes the cell STACKS its children in one
      // column. A cell that lays them out in COLUMNS — `display: grid` with two tracks,
      // `flex-direction: row` — puts the next sibling BESIDE this one, and its top is then
      // not a line this child can cover by growing. Subtracting it reports the child's own
      // height as overflow. Multi-column clip cells are not exotic: `citation-card`
      // (split / margin / triptych), `inventory` (editorial), `math` (feature, matrix),
      // `redline` (split / three-col), `split-panel` and `team-profile` (sides) all build
      // one, so this was reachable long before math arrived. What it took to surface was a
      // child that reports PHANTOM inner overflow.
      //
      // TWO MEASURED CASES, one phantom and one real, and the real one is the better
      // argument:
      //
      //   · `team-profile sides` at hd — a genuinely squeezed 9-person roster `<ul>` at
      //     y=219.7..616.0 x=64..640 hiding 261px, whose next DOM sibling is the RIGHT
      //     column's `<h3>` at y=177.8 x=640..1216, 396px above its bottom. Measured
      //     against that, `squeezed` came out 699.2 — 2.7x the truth — and `scrollH` feeds
      //     autosplit, so the slide was a candidate to be split on a number that was
      //     mostly fiction. It now reports 261, exactly the hidden amount.
      //   · `math matrix` on the Form frame — stage 1152x438 holding a 672x206 equation at
      //     y=294..500 x=64..736 and a 448x319 legend at y=237..556 x=768..1216, side by
      //     side, both comfortably inside the cell, nothing clipped. The equation's `<p>`
      //     reports 2px of inner overflow because KaTeX builds display math from
      //     negative-offset `vlist` struts, so every box around it reports phantom hidden
      //     pixels (the `.katex-display` span reports 10; an inner `<span>` reports 280 at
      //     clientHeight 0). Against the legend's top that 2px became dy=265, and the
      //     author saw a "Content clipped" badge on a slide with nothing clipped.
      //
      // WHY BOTH AXES, AND WHY KEEP SCANNING — each half was wrong alone, and an
      // independent checker measured both:
      //
      //   · Vertical test only, breaking on the first sibling: a child that overprints a
      //     LATER same-column sibling is silently missed, because the loop stops at the
      //     one beside it. Reproduced on a 2x2 auto-placed grid — 280px of overprint
      //     reported as 0. That is the under-report direction the note above calls "worse".
      //   · Vertical test only, but scanning past a rejected sibling: the scan then reaches
      //     a DIFFERENT COLUMN's box that merely happens to start lower, and takes its top.
      //     Measured on `citation-card margin`: a column-1 paragraph at x=64..294 would
      //     have been limited by a column-3 `<ul>` at x=934..1216, 640px to its right. The
      //     `break` was accidentally shielding that.
      //
      // Horizontal overlap is what "could cover" actually means, so it is the test.
      //
      // TOLERANCES ARE IN LAYOUT PX, SCALED BY `K`. `r` and `nr` are visual px while
      // `hidden` and `TOL` are layout px — the same distinction line ~510 already handles.
      // A bare `- 1` here is `1/K` layout px, which makes the verdict depend on the host's
      // scale: the same slide answered `over: true` at K=1 and `over: false` at K=1.5 on a
      // successor 0.8 layout px above the crushed child's bottom. That contradicts the
      // scale-independence this suite asserts elsewhere. In real column flow adjacent boxes
      // meet exactly, so the tolerance only ever absorbs sub-pixel noise.
      let limit = cRect.bottom;
      const EPS = K;
      for (let n = k + 1; n < kids.length; n++) {
        const nr = flowedRect(kids[n]);
        if (!nr) continue;
        const sharesColumn = nr.left < r.right - EPS && nr.right > r.left + EPS;
        if (sharesColumn && nr.top >= r.bottom - EPS) { limit = nr.top; break; }
      }
      // `hidden` is layout px and r/limit are visual px — fold in rect space, then
      // divide back to layout px (the unit `dy` and TOL are in).
      const past = ((r.bottom + hidden * K) - limit) / K;
      if (past > squeezed) squeezed = past;
    }
    if (squeezed > maxSqueezed) maxSqueezed = squeezed;
    if (squeezed > dy) dy = squeezed;
    if (dy > 0) scrollH = Math.max(scrollH, clientH + dy);
    if (dx > 0) scrollW = Math.max(scrollW, clientW + dx);
    // Only past TOL: a cell within the same noise budget that gates `over`
    // itself isn't a provable cause, just jitter.
    if (dy > TOL || dx > TOL) overCells.push({ index: i, dy, dx });
    if (dy > TOL || dx > TOL) clipSuspect = true;
  }

  // EVERY OTHER CLIPPING BOX, discovered rather than listed.
  //
  // `clipSelector` is an allowlist, and an allowlist is SILENT BY DEFAULT: a box
  // that clips author content and nobody remembered to add is invisible to all
  // three registers at once. #1299 is what that costs — one missing `.panel-left`
  // and a slide ships with its eyebrow and two-thirds of its heading gone, at
  // `over: false`. Enumerating the five boxes #1300 lists would just move the next
  // omission one component along, so the default is inverted here: probe what
  // actually clips, and name only the exceptions (IGNORED_CLIP_SELECTOR).
  //
  // GEOMETRIC MEASURE ONLY — `flowedSpill`, never `scrollHeight - clientHeight`.
  // This is the whole reason a discovered box can be trusted at all. Scroll dims
  // LIE about a container-responsive box: `.chart-body` wraps a figure that scales
  // to its box and steadily reported ~43 hidden px on pages that plainly fit,
  // which is what produced the false "⚠ OVERFLOW … CLIPPED" documented in the
  // squeezed-child note above — and worse, fed `resplitDoc`, cutting a fitting
  // slide into half-empty pages. A child rect that sits ABOVE the box's top or
  // BELOW its bottom is not open to that interpretation: the content is measurably
  // outside the box that clips it. So `over` (which drives autosplit and the author
  // ring) grows only by rect geometry, and the discovered set adds no new class of
  // false positive to it.
  //
  // COST. Discovery roughly doubles this probe on the 117-slide gallery — the largest
  // deck in the repo, and the docs filmstrip renders all of it at once. Stated as a
  // RATIO on purpose: absolute milliseconds here are not reproducible between machines
  // or even between runs on a loaded one (measuring the identical code across one
  // session gave a 3x spread), which is the same trap
  // engineering/decisions/2026-08-03-performance-guard.md documents for `bench`. An
  // earlier version of this comment carried absolute figures that no longer described
  // the code beside them.
  //
  // The childless skip below is HALF of what it costs (4706 elements down to 1761 on
  // that deck) and loses no coverage for `over` — but note it sits AFTER the
  // `clipSuspect` test, not before, because a childless clip box is exactly where
  // `text-overflow: ellipsis` and `-webkit-line-clamp` live.
  const seen = [];
  for (let i = 0; i < cells.length; i++) seen.push(cells[i]);
  const all = typeof s.querySelectorAll === 'function' ? s.querySelectorAll('*') : [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (inSvg(el)) continue;
    if (seen.indexOf(el) >= 0) continue;
    // `matches()`, NOT `closest()`. "This box's clip is decorative" is a fact about the
    // box; reaching into its subtree made one class on any wrapper switch discovery off
    // for the whole slide, and with `over` forced false, autosplit with it.
    if (ignoreSelector && typeof el.matches === 'function' && el.matches(ignoreSelector)) continue;
    if (!clipsOwnOverflow(el)) continue;

    // `clipSuspect` FIRST, and on EVERY clipping box — including the childless ones.
    //
    // The childless skip below is a `flowedSpill` optimization and nothing more, but
    // putting it at the top of the loop quietly made it a `clipSuspect` filter too, and
    // that gutted the whole point: `text-overflow: ellipsis` and `-webkit-line-clamp`
    // are the two cases this change set names by hand, and BOTH normally sit on a box
    // whose only content is a text node. A `<strong>` at `white-space: nowrap;
    // text-overflow: ellipsis` has no element children, so it was skipped before it
    // could raise suspicion, `probeContentClipped` was never invoked, and the slide
    // stayed silent — while calling the content probe directly on it returns
    // `cut: true`. Reproduced on a shipped deck: premise.gallery.md p3 ellipses 65px
    // (34%) off "Advanced beginner" with no channel saying so.
    //
    // Scroll dims are the right measure HERE and the wrong one for `over` — they see a
    // formatter-truncated line that no rect crosses, and their over-reporting on a
    // container-responsive box is exactly what `clipSuspect` is allowed to be wrong
    // about, because the content probe adjudicates afterwards.
    const raw = typeof el.scrollHeight === 'number' && typeof el.clientHeight === 'number'
      ? Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth) : 0;
    if (raw > TOL) clipSuspect = true;

    // …and only now the geometric contribution to `over`, which genuinely does need
    // element children: `flowedSpill` measures child rects, so a box with none has
    // nothing to contribute. Skipping them is half the discovery cost (4706 elements
    // down to 1761 on the gallery) and costs no coverage.
    if (!el.children?.length) continue;
    const spill = flowedSpill(el, false, K);
    if (!spill) continue;
    if (spill.overV > TOL || spill.overH > TOL) clipSuspect = true;
    if (spill.overV > 0) scrollH = Math.max(scrollH, clientH + spill.overV);
    // …and the horizontal half only when the box is NOT already truncating its own line.
    // See `truncatesOwnLine`: an ellipsizing nowrap box is handling this axis by design,
    // so its children's overhang is the mechanism, not a slide that overflows (#2138).
    if (spill.overH > 0 && !truncatesOwnLine(el)) scrollW = Math.max(scrollW, clientW + spill.overH);
  }

  const vOver = scrollH > clientH + TOL;
  const over = vOver || scrollW > clientW + TOL;
  // `squeezed` is OVERPRINT, and it is reported separately because it is the one kind
  // of loss that crosses no box edge. A flex-shrunk overflow:visible child paints its
  // content straight over its following sibling -- text on top of text -- so a probe
  // that asks "did a rect cross a clip boundary" answers NO while content is being
  // destroyed. The reader register needs to tell that case apart from padding spill,
  // and cannot do it from `over` alone.
  //
  // `clipSuspect` is the CHEAP, DELIBERATELY OVER-EAGER question "is any clipping
  // box hiding anything, by any measure at all?" — including the scroll dims `over`
  // refuses to trust. On its own it is never shown to anyone: it exists so a caller
  // can decide whether running `probeContentClipped` (a full text-node walk, an order
  // of magnitude dearer than this probe) is worth it. That inversion is what lets the two probes cover each
  // other: the loose measure picks the candidates, the truthful one adjudicates, and
  // `.chart-body`'s phantom 43px now buys a content walk that answers "nothing cut"
  // instead of a false ring. Without it, `tell = over && …` gates the content probe
  // behind the geometry probe, so a geometry blind spot is load-bearing for every
  // register at once — the design question #1299 raised and #1300 carried.
  return { over, vOver, scrollH, clientH, overCells, squeezed: maxSqueezed, clipSuspect };
}


/**
 * Rule 8 — the viewBox graphic's rendered-text LEGIBILITY FLOOR
 * (engineering/decisions/2026-07-22-structure-derived-split-patterns.md §8 rule 8).
 *
 * A viewBox figure is CONTAINER-RESPONSIVE: it scales to whatever box it is given, and its box
 * never overflows — so `probeSectionOverflow` above, which measures box spill and nothing else,
 * is blind to it by construction. That is the FM-1 failure the rule names: a dense figure scales
 * its internal text down without limit, the probe sees nothing, and the slide ships silently at
 * 6px type. "Container-responsive is not floor-free."
 *
 * The floor is a fraction of SLIDE HEIGHT — not the deck's type scale, and not an absolute px.
 * Not the type scale, because `--fs-meta` moves with the preset, so the SAME figure at the SAME
 * rendered size would pass in landscape (14px) and fail in portrait (27px). And not absolute px
 * either: that was this module's first answer and it was wrong for the mirror-image reason — a
 * deck is displayed scaled-to-fit, so one design measures 5.2px at `square` and 23.7px at `4K`
 * while looking identical to a viewer. The invariant a floor has to hold is the RELATIVE one; see
 * FIGURE_TEXT_FLOOR_RATIO above for the spread that settled it.
 *
 * The EFFECTIVE size is the glyph size on the page, not in the figure's coordinate space:
 * `font-size` inside a viewBox is in USER units, so it is multiplied by the viewBox→box scale.
 * (The text element's client rect is deliberately NOT the measure: for SVG text Chromium returns
 * the tight INK box, ≈ cap height, so text at exactly the floor would measure ~0.7× it.)
 *
 * Detection only — the honest ring, never a silent shrink and never a split (a figure has no seam
 * to divide). Pure + browser-evaluable and `.toString()`-injected verbatim, exactly like
 * `probeSectionOverflow`, so the live-preview watcher and the export measure share ONE rule.
 *
 * @param {Element} s a slide <section>
 * @param {number} floorRatio the floor as a fraction of slide height (FIGURE_TEXT_FLOOR_RATIO)
 * @returns {{under:boolean, minPx:number, floorPx:number, minPt:number, floorPt:number, pct:number, count:number, unmeasured:number}|null}
 *   null only when the section holds no viewBox figure whose text could be measured OR missed —
 *   nothing to judge. `unmeasured` counts figures carrying `<foreignObject>` labels the probe
 *   could not size (a label with no laid-out box); a section with ONLY those comes back
 *   `count: 0, under: false, unmeasured>0`
 *   so the caller can say "not measured" rather than imply "legible".
 *   `floorPx` is the ratio resolved against THIS slide's height, so the report can name both.
 *   `minPt`/`floorPt` are the same two sizes in POINTS on a standard 960x540pt slide page —
 *   preset-invariant (the floor is 5.4pt everywhere) and directly comparable to the deck's own
 *   type roles, which lib/typography/scale.js documents in those points. See REF_PT below.
 */
function probeFigureLegibility(s, floorRatio) {
  const figs = s.querySelectorAll ? s.querySelectorAll('svg[viewBox]') : [];
  // A viewBox is not the only way a figure becomes container-responsive. A box carrying
  // `data-fit-k` has been letterboxed by a CSS `scale()` — same bargain, same blind spot:
  // its box never overflows because it shrank instead, so `probeSectionOverflow` cannot
  // see it. The FIRST version of state-chart's inline fit had exactly this hole and it is
  // why this arm exists: that variant emits NO `<svg>` at all, so `figs` was empty, this
  // probe returned null ("nothing to judge", which reads downstream as "legible"), and a
  // 24-state machine shipped at 3.42px against a 7.2px floor with no channel saying a
  // word — trading a REPORTED shear for an unreported shrink. Measured, not reasoned.
  // (HARD RULE #25 inversion.)
  //
  // Only boxes with no viewBox figure inside: where both are present the SVG arm already
  // accounts for the CSS scale, because `getBoundingClientRect` is post-transform, and
  // counting it here too would double it.
  // Guarded at every hop: this function is `.toString()`-injected into browser strings AND
  // exercised against the fake DOMs the unit suite builds, which implement only the handful
  // of methods each test needs. An unguarded `querySelector` here threw on a fixture that
  // predates this arm.
  const scaled = [];
  if (typeof s.querySelectorAll === 'function') {
    const cand = s.querySelectorAll('[data-fit-k]') || [];
    for (let i = 0; i < cand.length; i++) {
      const el = cand[i];
      if (!el || typeof el.querySelectorAll !== 'function' || typeof el.getAttribute !== 'function') continue;
      if (!el.querySelectorAll('svg[viewBox]').length) scaled.push(el);
    }
  }
  if ((!figs.length && !scaled.length) || !(floorRatio > 0)) return null;
  if (typeof getComputedStyle !== 'function') return null;
  const slideH = s.clientHeight || 0;
  if (!slideH) return null;
  const floorPx = slideH * floorRatio;
  // POINTS, for the number a human is shown. `floorPx` is the honest measure and it is
  // also unreadable as a report: it moves with the preset (7.2px at `hd`, 10.8px at
  // `4K`), so an author who read one number could not carry it to another deck.
  //
  // 540 is the height of the standard 16:9 slide page in points -- 960x540pt, what
  // PowerPoint and Keynote use and what this engine's own PDF page measures at `hd`
  // (lattice.js `PT = 0.75`, applied to a 720px slide). Dividing by the slide's
  // own height first and scaling by that reference makes the pt PRESET-INVARIANT, which
  // is the property FIGURE_TEXT_FLOOR_RATIO was chosen for in the first place: the floor
  // is 5.4pt on every preset, where in px it is four different numbers for one rule.
  //
  // TWO CAVEATS, both measured, because an earlier draft of this comment oversold the
  // second one and a reviewer had to catch it.
  //
  // 1. IT IS NOT THE DECK'S OWN PRINTED POINT SIZE off 16:9. `PT = 0.75` scales BOTH page
  //    axes, so a `mobile` deck (1080x2340) prints a 1755pt-tall page and a glyph this
  //    function reports as 5.3pt really measures 17.4pt on that sheet. That is the trade an
  //    invariant floor makes, and it is the same trade the ratio itself makes -- what an
  //    author needs is the glyph's size RELATIVE to the frame, because a deck is displayed
  //    scaled-to-fit and nobody prints a 40-inch page. Worth knowing before quoting this
  //    number as a physical length.
  //
  // 2. THE COMPARISON TO `--fs-*` HOLDS NEAR 16:9 AND NOT ELSEWHERE, because the two are
  //    relative to DIFFERENT AXES. lib/typography/scale.js sizes every role in `cqi`, which
  //    is one hundredth of the slide's WIDTH; this is a fraction of its HEIGHT. They agree
  //    only where the aspect does. Expressing the `meta` role in this function's own pt:
  //
  //      hd 11.23 · 4K 11.23 · square 11.07 · portrait 12.01   <- the documented ~11.25 holds
  //      standard 8.42 · story 8.44 · mobile 6.93              <- 25-38% below it
  //
  //    So "4.9pt against a documented meta of 11.25pt" is a fair reading on a 16:9 deck and
  //    a misleading one on `mobile`, where that deck's own meta sits at 6.93 in these units.
  //    The floor stays height-relative regardless: making it width-relative to match the type
  //    scale would make `floorPt` move with the aspect ratio, which is the one property this
  //    whole conversion exists to buy. (Re-derive: `SCALES[category].meta * width/100`, then
  //    `/ height * 540`.)
  //
  // Declared INSIDE the function, not at module scope: this function is
  // `.toString()`-injected verbatim into the emulator's inline watcher, so it can close
  // over nothing (the same reason `floorRatio` arrives as a parameter).
  const REF_PT = 540;
  // Same unit mix probeSectionOverflow normalizes (see its header): the floor is a
  // fraction of `clientHeight` (LAYOUT px) while a figure's box comes from
  // getBoundingClientRect (VISUAL px). On the filmstrip's scaled sections that
  // shrank every measured glyph by the pane's scale factor and reported a figure
  // as illegible purely for being previewed in a narrow pane.
  let K = 1;
  if (typeof s.getBoundingClientRect === 'function' && typeof s.offsetHeight === 'number' && s.offsetHeight > 0) {
    const kr = s.getBoundingClientRect().height / s.offsetHeight;
    if (kr > 0 && kr < 100 && Math.abs(kr - 1) > 0.005) K = kr;
  }
  let minPx = Infinity;
  let count = 0;
  let unmeasured = 0;
  for (let f = 0; f < figs.length; f++) {
    const fig = figs[f];
    // A figure that renders NO box has no on-page glyph size to judge — skip it rather than
    // measure it. The case is not hypothetical: Anima's in-place chart motion hides the static
    // poster SVG (`display: none`) and draws a live clone beside it (docs/src/lib/anima/hydrate.ts
    // § mount). The poster's rect is 0x0, so the scale guard below left `scale = 1` and its
    // 7-unit heatmap labels were read as 7px — "Text too small · 5.2pt" on a slide whose live
    // chart set them at ~17px. The clone is a second `svg[viewBox]` and is measured on its own.
    // `getClientRects` is guarded because the unit suite's fake DOMs do not all implement it.
    if (typeof fig.getClientRects === 'function' && fig.getClientRects().length === 0) continue;
    const box = fig.getBoundingClientRect();
    const vb = fig.viewBox?.baseVal || null;
    // Uniform scale: with the default `preserveAspectRatio` the figure fits the SMALLER ratio,
    // so take the min — the honest (smaller) rendered size when the box aspect differs.
    let scale = 1;
    if (vb && vb.width > 0 && vb.height > 0 && box.width > 0 && box.height > 0) {
      scale = Math.min(box.width / K / vb.width, box.height / K / vb.height);
    }
    // Labels drawn as HTML. Mermaid runs with `htmlLabels: true`, so a flowchart emits its
    // labels as `<foreignObject>` HTML rather than SVG `<text>`. This arm used to COUNT them as
    // unmeasured on the premise that "HTML inside a viewBox is not scaled" — and the premise was
    // wrong: Chromium scales a foreignObject's content by the viewBox transform like any other
    // child. So its glyph size on the page is its computed `font-size` (LAYOUT px, unscaled)
    // times the element's real on-page scale, which is its post-transform rect height over its
    // untransformed `offsetHeight` — the whole transform chain, viewBox and CSS alike, in one
    // ratio. `/ K` takes the filmstrip's own scale back out, as the SVG arm does.
    // Measured before this arm shipped: examples/panes-mermaid.md sets its smallest pane label
    // at 13.0 / 14.2 / 11.6px against a 7.2px floor, and four non-pane slides in the corpus
    // fall under it (2376-p2-size-chart-viewbox-to-the-pane.md).
    // Every element that carries TEXT OF ITS OWN (a non-empty direct text node) is a label, not
    // only a childless leaf: Mermaid renders `A<br/>B` as `<p>A<br>B</p>` and `**a** b` as
    // `<p><strong>a</strong> b</p>`, and a leaf-only walk skipped the first outright (its `<p>` has
    // a child, its `<br>` has no text) and read only the `<strong>` of the second — so a diagram
    // whose every label wrapped came back "nothing to judge" (the checker's reproduction).
    // A label that renders no box (hidden, or not laid out; MathML, which has no offsetHeight)
    // cannot be sized, and it is still counted as unmeasured, so "I could not measure this" stays
    // an answer rather than silence (#23).
    // The layout height is the computed `height` where it resolves (a block label: unrounded),
    // else `offsetHeight` (an INTEGER — up to ~3% off at a 17px label, measured, and biased to
    // report the label smaller than it is).
    const ownText = (el) => {
      const kids = el.childNodes || [];
      for (let k = 0; k < kids.length; k++) if (kids[k].nodeType === 3 && kids[k].textContent.trim()) return true;
      return false;
    };
    const fos = fig.querySelectorAll('foreignObject');
    let foMissed = 0;
    for (let o = 0; o < fos.length; o++) {
      const els = typeof fos[o].querySelectorAll === 'function' ? fos[o].querySelectorAll('*') : [];
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (!el || !ownText(el)) continue;
        const cs = getComputedStyle(el);
        const ch = parseFloat(cs.height);
        const oh = ch > 0 ? ch : el.offsetHeight;
        const rh = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().height : 0;
        const fs = parseFloat(cs.fontSize);
        if (!(oh > 0) || !(rh > 0) || !(fs > 0)) {
          foMissed++;
          continue;
        }
        const px = (fs * rh) / K / oh;
        count++;
        if (px < minPx) minPx = px;
      }
    }
    if (foMissed) unmeasured++;
    const texts = fig.querySelectorAll('text');
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!t.textContent?.trim()) continue;
      const fs = parseFloat(getComputedStyle(t).fontSize);
      if (!(fs > 0)) continue;
      const px = fs * scale;
      count++;
      if (px < minPx) minPx = px;
    }
  }
  // The scaled-HTML arm. `font-size` from computed style is already LAYOUT px (unlike the
  // SVG arm's rect-derived scale, which needs the K normalization above), so the glyph size
  // on the page is simply `font-size x k`. Leaves only — an ancestor's font-size is
  // inherited by its children, so measuring both would report the same glyph twice and a
  // container's larger size would mask a small child.
  for (let g = 0; g < scaled.length; g++) {
    const box = scaled[g];
    // Same skip as the SVG arm: a box that renders nothing has no on-page glyph size, and
    // computed `font-size` resolves even under `display: none`, so without this a hidden
    // scaled box would still be judged.
    if (typeof box.getClientRects === 'function' && box.getClientRects().length === 0) continue;
    const k = parseFloat(box.getAttribute('data-fit-k'));
    if (!(k > 0)) continue;
    const leaves = box.querySelectorAll('*') || [];
    for (let i = 0; i < leaves.length; i++) {
      const el = leaves[i];
      if (!el) continue;
      if (el.children?.length) continue;
      if (!el.textContent?.trim()) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (!(fs > 0)) continue;
      const px = fs * k;
      count++;
      if (px < minPx) minPx = px;
    }
  }
  // No readable text at all. When some of it was UNREADABLE rather than absent, say so instead
  // of returning null — the caller reports it on the same axis, and the difference matters: a
  // `journey` figure genuinely has no labels, while a mermaid flowchart whose labels have not laid
  // out has labels the probe cannot size. `under` is false either way: this is "unmeasured", never "passed".
  if (!count) {
    return unmeasured
      ? { under: false, count: 0, unmeasured, floorPx: Math.round(floorPx * 10) / 10, floorPt: Math.round(floorRatio * REF_PT * 100) / 100 }
      : null;
  }
  // Report minPx rounded DOWN, so a flagged figure never prints as EQUAL to the floor it missed
  // ("8px vs an 8px floor" reads like a bug in the check). `minPt` rounds down for the same
  // reason, and independently rather than by converting the already-rounded px.
  //
  // THE pt PAIR IS NON-CONTRADICTORY BECAUSE OF THE CONSTANT, NOT BECAUSE OF THE ROUNDING,
  // and whoever changes the constant needs to know that. `minPt` FLOORS at 1dp while
  // `floorPt` ROUNDS at 2dp, so the two cannot be reasoned about as a pair in general. With
  // FIGURE_TEXT_FLOOR_RATIO = 0.01 the floor lands on exactly 5.4, and a brute-force sweep of
  // slide heights 100..3000 against minPx up to the last ulp below the floor finds no case of
  // `under === true` with `minPt >= floorPt`. Move the ratio into (0.01, 0.0100093) --
  // floorRatio * 540 in (5.400, 5.405) -- and `floorPt` rounds DOWN to 5.4 while a `minPt`
  // just under the true floor also floors to 5.4: the tab would read "Text too small · 5.4pt"
  // beside a hint saying "below the 5.4pt minimum". If the ratio moves, re-run that sweep or
  // make both sides round the same way. (The px pair has the same latent shape and always
  // has: slideH 713 prints minPx 7.1 against floorPx 7.1.)
  return {
    under: minPx < floorPx,
    minPx: Math.floor(minPx * 10) / 10,
    floorPx: Math.round(floorPx * 10) / 10,
    minPt: Math.floor((minPx / slideH) * REF_PT * 10) / 10,
    floorPt: Math.round(floorRatio * REF_PT * 100) / 100,
    pct: Math.floor((minPx / slideH) * 10000) / 100,
    count,
    unmeasured,
  };
}

/**
 * Does the clip actually CUT anything a person could have read or seen?
 *
 * `probeSectionOverflow` answers a GEOMETRIC question — did a box's content extent
 * exceed the box. That is the right question for the AUTHOR register: the author can
 * open devtools, and an over-subscribed box is a real defect whether or not today's
 * copy happens to fit inside the spill.
 *
 * It is the wrong question for the READER register, and shipping it there made the
 * export tell recipients something they could not verify. Measured on the corpus this
 * gate covers: `exemplars/nonprofit/grant-report.md` p3 overflows its `.cell-stage` by
 * 282 layout px and p12 by 416, and in BOTH cases every text-bearing leaf renders
 * inside the frame — the spill is background and padding. 18 of the 18 bare-`kpi`
 * slides in test/integration/overflow-baseline.json are that shape (all 20 `kpi
 * compact` slides fit, a perfect split), so a "Content clipped" tag on them asserts a
 * loss the artifact cannot show. A warning that cries wolf teaches its reader to
 * silence it, which is the one outcome the register exists to prevent.
 *
 * So `reader` asks the reader's question instead: is any CONTENT-BEARING box cut by a
 * clipping ancestor? Content-bearing means non-empty text, or a replaced element
 * (image / figure / media) — an oversized chart cut in half is a real loss with no text
 * involved, so this must not be text-only.
 *
 * Deliberately NOT a re-implementation of the geometry probe: this runs only on
 * sections the geometry probe flagged or marked suspect, and answers the narrower
 * question. Keeping them separate is what lets `author` stay exactly as loud as it was.
 *
 * IT TAKES NO BOX ALLOWLIST, and that is the #1300 fix. It used to inspect the section
 * plus `CLIP_CELL_SELECTOR` — the same hand-kept list the geometry probe used — so a
 * clipped `footer`, a line-clamped kanban card or an ellipsed premise slot cut content
 * that nothing looked at. It can afford what the geometry probe cannot: its measure is
 * a REAL CONTENT RECT against a REAL BOX, which a decorative or container-responsive
 * box has no way to fake. So it walks every clipping box it finds and takes the
 * exceptions by name (`ignoreSelector`), rather than taking the inclusions by name.
 * Live instance, reproduced twice independently: `premise.gallery.md` p3 ellipses 65px
 * — 34% — off the label "Advanced beginner" inside a `<strong>` at `white-space:
 * nowrap; text-overflow: ellipsis`, with ZERO geometric spill anywhere. No measure the
 * geometry probe owns can see it; this one returns cut:true. (An earlier version of
 * this comment cited a docked `footer` cutting 43px. That was seen in a corpus-wide
 * survey but the checker could not re-find it in seven rendered decks, so the claim is
 * replaced with the one that reproduces on demand — HARD RULE #23.)
 *
 * ONE tree walk, and NO box list. The obvious shape — collect every clipping box, then
 * test every bearer against every box — is quadratic in the wrong things (`boxes x
 * items`, with a `contains()` ancestor walk inside the pair loop), and discovery had
 * just multiplied the boxes by ~4. That shape shipped first and made this probe ~5.7x
 * dearer; the HARD RULE #25 checker caught it by re-measuring a number the comment
 * asserted. A bearer's clipping boxes ARE its ancestors, so bearers are collected once
 * and each walks its own ancestor chain, with the clip verdict and box rect memoized
 * per element. Same pairs, same early exit, no containment test.
 *
 * NESTED helpers and zero module-level references, for the same reason as
 * `probeSectionOverflow`: this whole function is `.toString()`-injected into
 * `page.evaluate` and the emulator's inline watcher, so everything it needs must
 * travel inside its own source.
 *
 * @param {Element} s        the section the geometry probe flagged or marked suspect
 * @param {string} ignoreSelector  IGNORED_CLIP_SELECTOR — clip BOXES whose clip is
 *   decorative, matched with `matches()` on the box (never `closest()`; see the constant)
 * @param {number} TOL       same layout-px tolerance the geometry probe used
 * @param {string} [bearerSelector] IGNORED_BEARER_SELECTOR — content that is never
 *   evidence of loss (invisible a11y mirrors, our own chrome), matched with `closest()`
 * @returns {{cut:boolean, first:string|null, chromeOnly:boolean}}  `first` is a short
 *   label for the first cut node, for the console line — never a DOM ref (it must cross
 *   the page.evaluate boundary). `chromeOnly` is true when EVERY cut found sits inside
 *   the running-footer band: still a cut, still reported to the author, but not
 *   something a reader is shown (see the climb below).
 */
function probeContentClipped(s, ignoreSelector, TOL, bearerSelector) {
  if (!s || typeof s.querySelectorAll !== 'function') return { cut: false, first: null, chromeOnly: false };
  const doc = s.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const REPLACED = 'img,svg,canvas,video,iframe,picture,object';

  // Layout px -> the rect space we compare in. probeSectionOverflow documents this at
  // length: getBoundingClientRect returns VISUAL px (a section at scale(0.54) reports
  // 0.54x its layout size) while TOL is a layout-px constant. Comparing them raw made
  // the tolerance 1/k too large on a scaled section -- ~22 layout px at the docs-site
  // filmstrip's 0.543 scale, nearly two lines of body copy. Same normalization, same
  // reason, same fallback of 1 when there is no rect or no offsetHeight.
  let k = 1;
  if (typeof s.getBoundingClientRect === 'function' && s.offsetHeight) {
    const sr = s.getBoundingClientRect();
    if (sr && sr.height > 0) k = sr.height / s.offsetHeight;
  }
  if (!(k > 0)) k = 1;
  const tol = (typeof TOL === 'number' ? TOL : 0) * k;

  function clips(el) {
    if (typeof getComputedStyle !== 'function') return false;
    const st = getComputedStyle(el);
    const oy = st.overflowY, ox = st.overflowX;
    return (!!oy && oy !== 'visible') || (!!ox && ox !== 'visible');
  }
  // Is this element's content excluded from the question? Placement rather than flow,
  // invisible, or the marker's own chrome -- which must never be the evidence that
  // content was cut, or the marker justifies itself: draw a tab, measure the tab, keep it.
  //
  // The `closest()` clause now carries `ignoreSelector`, which is what closes #1300's
  // fourth item. This used to inspect ONLY `el`'s own computed style, so an INVISIBLE
  // ANCESTOR did not disqualify its visible-looking descendants: KaTeX's `.katex-mathml`
  // accessibility mirror is `position:absolute` inside a 1x1px clip box, but its inner
  // text sits under a `static` parent, so a 955px Range rect read as a genuine bearer.
  // 23 such boxes across the corpus, every one a phantom -- and they only stayed
  // harmless because the old `tell = over && ...` gate kept this probe off the slides
  // where they live. Loosening that gate without this fix would have put a "Content
  // clipped" pill on every math slide in the repo. Walking `closest()` rather than the
  // element alone is the cheap ancestor walk the card asked for.
  function skipped(el) {
    if (!el || typeof getComputedStyle !== 'function') return false;
    const st = getComputedStyle(el);
    // ONE absolute box is a bearer anyway: the split frames' running header and footer.
    // They are docked chrome, but they are also the box that clips their own text (one
    // ellipsized line inside the field's budget, split-panel.styles.css), so skipping
    // them meant a cut there was never measured and the author heard nothing — while
    // the same cut in the Form footer band, whose `<footer>` is static inside its cell,
    // was reported. The climb below tests the element's own clip box first, and the
    // FOOTER_BAND label then keeps the cut author-only. Found by the maker-checker pass.
    const splitChrome = typeof el.matches === 'function'
      && el.matches('section:is(.split-panel, .split-compare) > :is(header, footer)');
    if ((st.position === 'absolute' || st.position === 'fixed') && !splitChrome) return true;
    if (st.display === 'none' || st.visibility === 'hidden') return true;
    if (typeof el.closest === 'function' && bearerSelector && el.closest(bearerSelector)) return true;
    return false;
  }
  // Is this bearer placed OUT OF FLOW by an ancestor? `skipped()` above reads only the
  // bearer's own `position`, which leaves the commonest shape uncovered: a docked
  // `<footer>` is `position: absolute` and the `<code>` inside it is `static`, so the
  // code counted as an in-flow bearer while its parent had already escaped the panel
  // that "clips" it. Measured on split-panel's own gallery: pages 11-18 each reported
  // `cut: true` for a `<code>` sitting 461px left of `.panel-right`, with nothing cut.
  // Eight phantoms in one shipped gallery, masked only because `clipSuspect` happened
  // to be false on those slides — one threshold change from eight false pills.
  //
  // The rule is CSS's own, and the first cut of it was HALF RIGHT — which made it worse
  // than not having it. An out-of-flow box escapes the ancestors BETWEEN it and its
  // containing block; it does NOT escape anything above that, because the containing
  // block is itself in flow up there. The first version set an `escaped` flag and never
  // cleared it, so every `static` clip box for the whole remaining climb was skipped —
  // and in this engine `.cell-stage`, the primary content cell, is exactly that
  // (`position: static; overflow: clip`). Measured: 98px of text invisible to a reader
  // with the probe reporting nothing cut, a REGRESSION against the code this was
  // meant to improve. The escape now ENDS at the containing block. (HARD RULE #25 —
  // found independently by the checker and the red team, each with its own repro.)
  // `''` when in flow, else the kind of escape. FAIL-CLOSED (no escape) when there is
  // no getComputedStyle: for this probe a phantom is cheaper than a miss, and the two
  // helpers used to fail open in OPPOSITE directions, which is a coin toss dressed as
  // a policy.
  function escapeKind(el) {
    if (!el || typeof getComputedStyle !== 'function') return '';
    const p = getComputedStyle(el).position;
    return p === 'absolute' || p === 'fixed' ? p : '';
  }
  // Does `el` establish a containing block for out-of-flow descendants? `position` is
  // the famous half; `transform` / `filter` / `perspective` / `contain` / `will-change`
  // do it too while staying `static`, and this engine uses all of them. An earlier cut
  // tested `position !== 'static'` alone, so a transformed clipping ancestor was skipped.
  function establishesCb(el, forFixed) {
    if (!el || typeof getComputedStyle !== 'function') return true;
    const st = getComputedStyle(el);
    const none = (v) => !v || v === 'none';
    if (!none(st.transform) || !none(st.filter) || !none(st.perspective)) return true;
    if (st.contain && /paint|layout|strict|content/.test(st.contain)) return true;
    if (st.willChange && /transform|filter|perspective/.test(st.willChange)) return true;
    // A FIXED box is positioned against the viewport, so `position` alone never
    // contains it — only the properties above do.
    return forFixed ? false : st.position !== 'static';
  }

  // TEXT NODES, not element leaves.
  //
  // The first version of this walked elements and counted one only when it had no
  // element children. That is wrong in this engine and wrong in a way that goes
  // QUIET: lib/engine/index.js sets marp-core's breaks:true, so every soft-wrapped
  // paragraph and list item carries <br> children. The text-owning element therefore
  // has children and was skipped; its <br> leaves hold no text and were skipped too;
  // a cell full of ordinary wrapped prose reported ZERO bearers and answered
  // "nothing was cut" while the render sliced it mid-glyph. It also made the answer
  // depend on whether the AUTHOR pressed Enter inside a paragraph, which is a parser
  // artifact, not a fact about the artifact. Caught on examples/overflow-fix-me.md p3
  // by the HARD RULE #25 inversion pass, in a PDF this branch had already committed.
  //
  // Text lives in text nodes, so walk those and measure them with Range client rects
  // (per-LINE boxes, which is what a clip actually cuts). Replaced elements are
  // collected separately -- an oversized chart sliced in half loses plenty with no
  // text in it.
  //
  // PSEUDO-ELEMENT content is collected too, and it has to be inferred rather than
  // measured: there is no rect API for `::before`/`::after`, and a TreeWalker over a
  // box whose only content is `#x::after { content: attr(data-x) }` returns zero nodes
  // and zero rects (measured, Chromium 131). Real AUTHOR content rides on these in this
  // engine -- matrix-grid's axis labels are `content: attr(data-row-axis)` at
  // `white-space: nowrap` in a narrow gutter, and the `--insight-label` /
  // `--stamp-label` / `--stance-label` / `--step-prefix` families are the same shape --
  // so "no text node, therefore nothing to lose" is false for exactly the labels most
  // likely to be squeezed. An element whose generated content resolves to real text and
  // which owns no text of its own IS that content, so it stands in as the bearer, and
  // its own hidden extent (`scrollWidth - clientWidth`, which DOES count in-flow
  // generated content) extends the rect to where the glyphs actually reach. Inference,
  // and labeled as such: it can only ever be as good as the box the pseudo lives in.
  function pseudoText(el) {
    if (typeof getComputedStyle !== 'function') return '';
    let out = '';
    for (let p = 0; p < 2; p++) {
      let c;
      try { c = getComputedStyle(el, p ? '::after' : '::before').content; } catch { c = null; }
      if (!c || c === 'none' || c === 'normal') continue;
      // Quoted strings and attr() resolve to a quoted literal; counters/images do not
      // and are chrome rather than author copy.
      // NON-greedy, and only up to an ALT-TEXT separator. Chromium serializes
      // `content: "x" / "alt"` as `"x" / "alt"`, which a greedy `^"(.*)"$` swallows
      // whole and reports as the label `x" / "alt`. No declaration in the repo uses
      // the alt form today, so this is latent label-garbling rather than a live bug —
      // fixed because a label is what the console line shows a human. (Red team.)
      const m = /^"([\s\S]*?)"(?:\s*\/[\s\S]*)?$/.exec(c.trim());
      if (m?.[1].trim()) out += (out ? ' ' : '') + m[1].trim();
    }
    return out;
  }

  function bearers(box) {
    const out = [];
    if (doc && typeof doc.createTreeWalker === 'function' && typeof doc.createRange === 'function') {
      const walker = doc.createTreeWalker(box, 4 /* NodeFilter.SHOW_TEXT */);
      let n = walker.nextNode();
      while (n) {
        const v = n.nodeValue;
        if (v?.trim() && !skipped(n.parentElement)) {
          const range = doc.createRange();
          range.selectNodeContents(n);
          const rects = range.getClientRects();
          for (let i = 0; i < rects.length; i++) {
            if (rects[i].height > 0 || rects[i].width > 0) out.push({ n: n.parentElement, r: rects[i], t: v.trim(), kind: 'text' });
          }
        }
        n = walker.nextNode();
      }
    }
    if (typeof box.querySelectorAll === 'function') {
      const reps = box.querySelectorAll(REPLACED);
      for (let i = 0; i < reps.length; i++) {
        const el = reps[i];
        // Only the OUTERMOST replaced element: an inner <svg> node rides on its root,
        // and counting both would report the same cut twice.
        const par = el.parentElement;
        if (par?.closest?.(REPLACED)) continue;
        if (skipped(el)) continue;
        if (typeof el.getBoundingClientRect !== 'function') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        out.push({ n: el, r, t: (el.tagName || 'element').toLowerCase(), kind: 'replaced' });
      }
      const maybe = box.querySelectorAll('*');
      for (let i = 0; i < maybe.length; i++) {
        const el = maybe[i];
        if (el.textContent?.trim()) continue;      // owns real text -> already a bearer above
        if (skipped(el)) continue;
        if (typeof el.getBoundingClientRect !== 'function') continue;
        const t = pseudoText(el);
        if (!t) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const dx = typeof el.scrollWidth === 'number' && typeof el.clientWidth === 'number' ? el.scrollWidth - el.clientWidth : 0;
        const dy = typeof el.scrollHeight === 'number' && typeof el.clientHeight === 'number' ? el.scrollHeight - el.clientHeight : 0;
        out.push({
          n: el,
          r: { top: r.top, bottom: r.bottom + (dy > 0 ? dy * k : 0), left: r.left, right: r.right + (dx > 0 ? dx * k : 0) },
          t,
          kind: 'pseudo',
        });
      }
    }
    return out;
  }

  // Every clipping box in play: the section itself, plus every clipping ANCESTOR of a
  // bearer. Not an allowlist -- see the header. The exceptions are named instead
  // (`ignoreSelector`), so a decorative bleed still cannot manufacture a cut, and
  // SVG-namespace boxes are excluded structurally because the UA stylesheet clips them.
  // BEARER-MAJOR, walking each bearer's own ANCESTOR CHAIN, with the clip verdict and
  // the box rect memoized per element.
  //
  // The obvious shape -- collect every clipping box, then test every bearer against
  // every box -- is what shipped first, and it is quadratic in the wrong things:
  // `boxes x items`, with a `contains()` (itself an ancestor walk) inside the pair
  // loop. Discovery multiplied the boxes by ~4, so measured on the 117-slide gallery it
  // took the content probe from 0.26 to 1.47ms a section, a 5.7x regression the
  // comment beside it still described as "a quarter of the tree traversal". Caught by
  // the HARD RULE #25 checker, which re-measured a number this file asserted.
  //
  // A bearer's clipping boxes ARE its ancestors, so walking up from the bearer visits
  // exactly the same (bearer, clipping-ancestor) pairs with no containment test at all,
  // and the memo means each element's computed style and rect are read once per section
  // no matter how many bearers sit under it. Same answer, same early exit.
  const clipMemo = new Map();
  function clipBox(el) {
    let v = clipMemo.get(el);
    if (v !== undefined) return v;
    v = null;
    // `matches()` on the box, and NEVER on the section: see IGNORED_CLIP_SELECTOR. The
    // section is the outermost boundary of the slide, so a decorative class landing on
    // it must not remove it from the walk.
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg'
      && !(el !== s && ignoreSelector && typeof el.matches === 'function' && el.matches(ignoreSelector))
      && clips(el) && typeof el.getBoundingClientRect === 'function') {
      v = el.getBoundingClientRect();
    }
    clipMemo.set(el, v);
    return v;
  }

  // The running-footer BAND, as a structural shape rather than a bare class — an author
  // can type `<div class="cell-footer">`, but not that whole nesting under a `section.form`
  // the engine owns. Used ONLY to label a cut, never to suppress one.
  //
  // The split frames are the second shape. They are sovereign (no `.form`, no footer cell),
  // and their header and footer are budgeted to the width of the field they start on and
  // held to one ellipsized line (split-panel.styles.css, "THE RUNNING CHROME HAS A BUDGET").
  // A cut there is the same kind of loss as this band's ellipsis: the author's own
  // chrome words, which the reader can do nothing about. Before the budget it went
  // unmeasured instead — the text ran across the seam onto the other field and painted
  // over the heading, which no channel reports.
  const FOOTER_BAND = 'section.form > .cell-footer > footer, section:is(.split-panel, .split-compare) > :is(header, footer)';
  const items = bearers(s);
  let chromeFirst = null;   // first cut found inside the footer band, if any
  for (let i = 0; i < items.length; i++) {
    const r = items[i].r;
    let anc = items[i].n;
    const inChrome = typeof items[i].n.closest === 'function'
      && !!items[i].n.closest(FOOTER_BAND);
    let escaped = '';   // '' | 'absolute' | 'fixed' — see escapeKind/establishesCb
    while (anc) {
      const br = clipBox(anc);
      const atSection = anc === s;
      // While escaped, only a containing-block establisher clips — and reaching one
      // ENDS the escape, so everything above it clips normally again.
      //
      // The second test is `if`, not `else if`, and that is a fix. An establisher can
      // ITSELF be out of flow (an absolute box inside an absolute box), and with `else if`
      // its own escape was never started — so every static clipping ancestor above it was
      // applied to a bearer they do not clip. Verified in Chromium: a nested-absolute
      // shape reported `cut: true` on text that is fully visible, while the one-level
      // shape the code was written for stayed correct, which is what hid it.
      // (HARD RULE #25 red team, round 3.)
      const contains = !escaped || establishesCb(anc, escaped === 'fixed');
      if (escaped && contains) escaped = '';
      if (!escaped) escaped = atSection ? '' : escapeKind(anc);
      const skipThis = !br || !contains;
      anc = atSection ? null : anc.parentElement;
      if (skipThis) continue;
      // All four edges. The first version omitted left, which the sibling flowedSpill
      // checks -- an unexplained asymmetry rather than a decision.
      const vCut = r.bottom > br.bottom + tol || r.top < br.top - tol;
      const hCut = r.right > br.right + tol || r.left < br.left - tol;
      // THE RUNNING FOOTER IS DETECTED LIKE ANYTHING ELSE, AND LABELED. This one line
      // is the whole of a decision that took three trio rounds to get right, so it is
      // worth stating precisely: DETECTION is general, TREATMENT is not.
      //
      // Detection first. `2026-07-27-footer-band-allocation.md` prices the footer's
      // ellipsis, so an exemption looked defensible — it was 11 of this channel's first
      // 13 corpus hits. But that doc does not ask for silence. It says the loss "is not
      // enforced or warned about", and names the remedy: option (d), "route
      // over-subscription into the existing alarm SO THE AUTHOR IS TOLD … the only
      // option that closes the CLASS rather than an instance." This probe is option (d);
      // exempting the footer would ship the mechanism that closes the class with the
      // class carved out of it. So every footer cut is a cut, and the author hears about
      // all of them (stderr, the `author` tab, `overflow:check`'s ratchet).
      //
      // Treatment second, and this is what the exemption was really reaching for. Read
      // past the sentence that prices the loss and option (d) is costed at "~5 lines in
      // the watcher" for an AUTHOR channel — on 2026-07-27 the ring was stripped before
      // printing, and the reader register did not exist until three days later. Shipping
      // a reader-facing pill for footer cuts is not what that option asked for, and it
      // is actively worse than the loss: the reader pill sits bottom-center, which IS
      // the footer band, so a deck with one ordinary `footer:` in front matter got an
      // opaque capsule painted across the confidentiality line on EVERY page — the same
      // band whose 105px of ink overlap that decision doc exists to have removed, and
      // unactionable besides, because a reader cannot edit a footer or scroll a PDF.
      // Both HARD RULE #25 lenses found it independently, on rasterized artifacts.
      //
      // So a cut inside the band is recorded and the climb ENDS for this bearer, rather
      // than returning. `break`, not `continue`: layout is UNCLIPPED, so a rect the
      // footer already cut still overflows every box above it, and continuing just
      // re-reports the same glyphs as a section-level cut (measured on
      // examples/portrait-journey.md p3: the footer clips at x=992, the text lays out to
      // x=1115, the section edge is 1080). If no NON-chrome cut turns up on any other
      // bearer, the section's answer is `chromeOnly: true` — cut, reported, not shown.
      if ((vCut || hCut) && inChrome) {
        if (!chromeFirst) chromeFirst = items[i].t.replace(/\s+/g, ' ').slice(0, 40);
        break;
      }
      if (vCut || hCut) {
        // Concatenation rather than a template literal is a STYLE choice here, not a
        // safety one. An earlier version of this comment claimed a backtick anywhere in
        // this function would terminate the template literal it is injected into and
        // break the watcher. That is false: interpolation is a RUNTIME string operation,
        // and the literal's boundaries were fixed at parse time by lattice.js's
        // own source. Proof it was never the hazard — PROBE_SRC (52 backticks) and
        // LEGIBILITY_SRC (20) are injected into the SAME literal and have always worked.
        // The real break behind that story was a backtick typed into the emulator's own
        // source INSIDE its template literal, which is a parse-time error in that file
        // and nothing to do with this one. Corrected rather than left standing: a
        // load-bearing-looking invariant with no artifact behind it is HARD RULE #23's
        // subject, and this one had already shaped code on a false premise.
        const t = items[i].t.replace(/\s+/g, ' ').slice(0, 40);
        return { cut: true, first: t, chromeOnly: false };
      }
    }
  }
  if (chromeFirst) return { cut: true, first: chromeFirst, chromeOnly: true };
  return { cut: false, first: null, chromeOnly: false };
}

/**
 * A chart's labels OVERPRINTING its marks — the third way a viewBox figure fails without a word.
 *
 * `probeSectionOverflow` sees box spill, `probeFigureLegibility` sees type shrinking under the
 * floor, and the family's `data-label-drops` records a name it chose not to paint. None of them
 * sees a label that IS painted, at a legible size, straight across another row's bar: a bullet
 * chart of 20 rows in a 50% pane squeezes each row until its name prints through the bar above,
 * and the export said nothing. What it still cannot see: followups.d/2376-p3-overprint-probe-blind-marks.md.
 *
 * The rule needs no knowledge of which mark a label belongs to. A label that sits WHOLLY inside a
 * mark is an in-mark label (a funnel stage's name, a heatmap cell's value, a stacked segment's
 * share): the kernel put it there and chose its ink for that fill. A label that CROSSES a mark's
 * edge — part on the fill, part off it — was put somewhere the kernel did not plan for, and that
 * is the overprint. So: every non-empty `<text>` GLYPH band (its font box trimmed to the string's
 * own ink, see below) in a figure against every DATA MARK (an
 * element the family tags `data-anima-role` bar, point or sector, whose fill is at least half
 * opaque), and a pair counts when they overlap by more than `tol` on both axes and the mark does
 * not hold the label — or crosses ANOTHER label's glyph band (two names printed over each other).
 * Backdrops are not marks (a bullet's qualitative band, a heatmap cell, a map
 * region, a quadrant's tinted quarter): a label may cross their edges by design. Nor are strokes
 * (a grid line, a target tick, a series line), a translucent WASH that text reads through, or
 * anything in a `<defs>`-like container. Only the chart family's figures (`.chart-body`) are
 * judged; a Mermaid diagram places its own labels.
 *
 * Pure + browser-evaluable and `.toString()`-injected, like the two probes above: it closes over
 * nothing, and it guards every DOM method the unit suite's fake DOMs may not implement.
 *
 * @param {Element} s a slide <section>
 * @param {number} [tol=1] overlap, in px on both axes, below which two boxes only touch
 * @returns {{count:number, figures:number, first:string}|null} null when the slide holds no
 *   chart figure with labels; otherwise `count` overprinting labels (0 = clean), `figures` how
 *   many figures carry one, and `first` the first overprinting label.
 */
function probeLabelOverprint(s, tol) {
  const T = tol > 0 ? tol : 1;
  if (!s || typeof s.querySelectorAll !== 'function' || typeof getComputedStyle !== 'function') return null;
  // The chart family's own figures only (`.chart-body`, lib/plugins/chart-family/shared). A
  // Mermaid diagram lays itself out — its edge labels sit on their edges and its notes on their
  // lifelines by design — and is not a row a pane squeezed. A drawn plugin figure carries the
  // host's `data-lattice-figure` marker.
  const figs = s.querySelectorAll('.chart-body svg[viewBox]:not([data-lattice-figure] svg)');
  if (!figs.length) return null;
  const skip = 'defs, clipPath, mask, pattern, marker, symbol';
  // A DATA mark: the chart family stamps every drawn datum with `data-anima-role` (the motion
  // layer's contract), and a bar, a point or a sector is a datum. A `region` is not — a bullet's
  // qualitative band, a heatmap cell, a map region, a state-chart lane — nor is an untagged
  // backdrop (a quadrant's tinted quarter): a label may sit across a backdrop's edge by design.
  const MARKS = ['bar', 'point', 'sector'].map((r) => `[data-anima-role="${r}"]`).join(', ');
  const visible = (el) => {
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    if (typeof el.closest === 'function' && el.closest(skip)) return false;
    return true;
  };
  // The air above and below a string's ink, in ems, for its computed face (see the glyph band).
  let ctx = null;
  try {
    if (typeof document !== 'undefined' && document.createElement) ctx = document.createElement('canvas').getContext('2d');
  } catch { ctx = null; }
  const inkAir = (cs, text) => {
    if (!ctx || typeof ctx.measureText !== 'function' || !cs.fontFamily) return { top: 0.3, bottom: 0.25 };
    ctx.font = `${cs.fontStyle || 'normal'} ${cs.fontWeight || 400} 100px ${cs.fontFamily}`;
    const m = ctx.measureText(text);
    if (!(m.fontBoundingBoxAscent > 0) || !(m.actualBoundingBoxAscent >= 0)) return { top: 0.3, bottom: 0.25 };
    return {
      top: Math.max(0, (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) / 100),
      bottom: Math.max(0, (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) / 100),
    };
  };
  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? r : null;
  };
  const holds = (a, b) => a.left <= b.left + T && a.right >= b.right - T && a.top <= b.top + T && a.bottom >= b.bottom - T;
  let judged = false;
  let count = 0;
  let figures = 0;
  let first = '';
  for (let f = 0; f < figs.length; f++) {
    const fig = figs[f];
    if (!visible(fig)) continue;
    // The GLYPH band, not the font box. An SVG text's rect is its font box, ascent to descent:
    // air above the ink and a descender zone below it. Judged on the whole box, a scatter name
    // sitting under the dot above it overlapped by 0.2em of that air and read as an overprint that
    // nobody could see. So the box is trimmed to the label's own INK: the canvas measures this
    // string in this face (`actualBoundingBox*` against `fontBoundingBox*`), because the air
    // differs by face — a fixed 0.3em/0.25em cut, fitted to the body face, left Playfair numerals
    // (a 1.33em box, figures well below 0.3em) crossing the bar above by 1.7px with white showing
    // between (the checker's reproduction, a bar pane at 18 rows). Without a canvas (the unit
    // suite's fake DOM) it falls back to that fixed cut. The em is the text's font-size times the
    // figure's viewBox→box scale.
    const vb = fig.viewBox?.baseVal || null;
    const fb = fig.getBoundingClientRect();
    const scale = vb && vb.width > 0 && vb.height > 0 && fb.width > 0 && fb.height > 0
      ? Math.min(fb.width / vb.width, fb.height / vb.height) : 1;
    const labels = [];
    const texts = fig.querySelectorAll('text');
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!t.textContent?.trim() || !visible(t)) continue;
      const ts = getComputedStyle(t);
      if (ts.visibility === 'hidden' || parseFloat(ts.opacity) === 0 || ts.fill === 'none') continue;
      const r = rectOf(t);
      if (!r) continue;
      const em = (parseFloat(ts.fontSize) || 0) * scale;
      const air = inkAir(ts, t.textContent.trim());
      // A word turned a quarter (a word cloud's vertical words, `rotate(90 …)`) has its font box
      // lying on its side: the air is left and right, so trim that axis instead (0.25em each).
      const rot = /rotate\(\s*(-?[\d.]+)/.exec((typeof t.getAttribute === 'function' && t.getAttribute('transform')) || '');
      const sideways = rot && Math.abs((Math.abs(parseFloat(rot[1])) % 180) - 90) < 1;
      const side = Math.min(air.top, air.bottom) * em;
      const g = sideways
        ? { left: r.left + side, right: r.right - side, top: r.top, bottom: r.bottom }
        : { left: r.left, right: r.right, top: r.top + air.top * em, bottom: r.bottom - air.bottom * em };
      if (g.bottom <= g.top || g.right <= g.left) continue;
      labels.push({ r: g, t: t.textContent.trim(), em });
    }
    const marks = [];
    const shapes = fig.querySelectorAll(MARKS);
    for (let i = 0; i < shapes.length; i++) {
      const m = shapes[i];
      if (!visible(m)) continue;
      const cs = getComputedStyle(m);
      if (!cs || cs.fill === 'none' || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (cs.fill === 'transparent') continue;
      // A WASH is not a mark: a radar's series area, a quadrant's shaded quarter, a ring band. Text
      // reads through a fill under half opacity by design, so only an opaque-enough fill counts.
      // Chromium computes a fill as `rgb(r, g, b)`, `rgba(r, g, b, a)`, or — for a `color-mix()`
      // or an oklch/oklab colour — `oklab(l a b / a)`. A `url(#gradient)` fill reads as opaque.
      const fa = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(cs.fill || '')
        || /\/\s*([\d.]+)\s*\)$/.exec(cs.fill || '');
      const fo = parseFloat(cs.fillOpacity);
      const op = parseFloat(cs.opacity);
      const alpha = (fa ? parseFloat(fa[1]) : 1) * (fo >= 0 ? fo : 1) * (op >= 0 ? op : 1);
      if (!(alpha >= 0.5)) continue;
      const r = rectOf(m);
      if (r) marks.push(r);
    }
    if (!labels.length) continue;
    judged = true;
    const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > T
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > T;
    // A HALO is not a second label: a kernel that knocks text out of its background can draw the
    // same string twice at the same place. Same text, same box to a pixel: one label.
    const halo = (x, y) => x.t === y.t && Math.abs(x.r.left - y.r.left) <= 1 && Math.abs(x.r.top - y.r.top) <= 1;
    let here = 0;
    for (let i = 0; i < labels.length; i++) {
      const a = labels[i].r;
      let hit = false;
      for (let j = 0; j < marks.length && !hit; j++) {
        const b = marks[j];
        // A label wholly inside a mark is an in-mark label. A MARK wholly inside a label is not
        // exempt: that is a dot printed under a name (a line's 2.3-unit dot), the plainest overprint.
        if (cross(a, b) && !holds(b, a)) hit = true;
      }
      // …and a label printed across ANOTHER LABEL. Measured: a slope of 12 series in a 50% pane
      // prints its lowest end names over one another, and a 24-step waterfall in a stacked band
      // prints each delta over the next, with no mark involved at all.
      // Two labels must overlap by half an em across and a fifth of one down (of the smaller type)
      // before they count: an advance box carries side bearings, and a kernel sets a small index
      // hard against its name on purpose (a state chart's `Closed¹⁰`, measured 0.47em across).
      for (let j = 0; j < labels.length && !hit; j++) {
        if (j === i || halo(labels[i], labels[j])) continue;
        const b = labels[j].r;
        const e = Math.min(labels[i].em, labels[j].em);
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > Math.max(T, 0.5 * e) && h > Math.max(T, 0.2 * e)) hit = true;
      }
      if (hit) {
        here++;
        if (!first) first = labels[i].t.replace(/\s+/g, ' ').slice(0, 40);
      }
    }
    if (here) figures++;
    count += here;
  }
  return judged ? { count, figures, first } : null;
}

module.exports = {
  FRAME_TOLERANCE,
  NEAR_MISS_FLOOR,
  formatNearMissAdvisory,
  CLIP_CELL_SELECTOR,
  IGNORED_CLIP_SELECTOR,
  IGNORED_BEARER_SELECTOR,
  probeSectionOverflow,
  probeContentClipped,
  CONTENT_CLIPPED_SRC: probeContentClipped.toString(),
  // Function source for verbatim injection into browser-string contexts
  // (the emulator inline watcher + page.evaluate) — keeps the LOGIC single-sourced.
  PROBE_SRC: probeSectionOverflow.toString(),
  probeFigureLegibility,
  LEGIBILITY_SRC: probeFigureLegibility.toString(),
  FIGURE_TEXT_FLOOR_RATIO,
  probeLabelOverprint,
  OVERPRINT_SRC: probeLabelOverprint.toString(),
};
