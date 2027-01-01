/**
 * Shared transformer registry — the central plugin list consumed by all
 * render paths (the engine — emulator + playground — and the runtime).
 *
 * Before this module existed, each renderer hand-rolled its own ordered
 * dispatch list and reimplemented the per-transform logic inline. Adding a
 * new transform required editing three files in lock-step; drift between
 * them was caught only by visual diff of the gallery PDFs. The registry
 * inverts the dependency: each transformer declares itself, and the
 * renderers iterate the registry. See engineering/decisions/2026-05-17-shared-
 * transformer-registry.md for the migration plan.
 *
 * Transformer module shape:
 *
 *   module.exports = {
 *     name: 'chart-family',                   // unique, stable, used for ordering + logs
 *     selector: 'section.progress, ...',      // CSS selector identifying applicable sections;
 *                                             // informational for HTML adapters, used as a fast
 *                                             // scope filter by DOM adapters
 *     applyToHtml(html, ctx?) { ... },        // string rewrite — full rendered HTML in, rewritten
 *                                             // HTML out (the engine render path + the
 *                                             // emulator via lib/engine). May append marker
 *                                             // classes to a <section> tag — e.g. chart-family
 *                                             // appends 'chart-frame'.
 *     applyToDom(root, ctx?) { ... },         // optional live-DOM walk (feybon-runtime bundle)
 *   };
 *
 * Order in TRANSFORMERS is significant. Adding a transformer that
 * depends on the output of an earlier one (e.g. compare-prose lifting
 * before split-compare structuring) goes AFTER its dependency.
 *
 * Idempotence rule: every transformer MUST be safe to run twice. The
 * engine path and the runtime path may both fire on the same DOM
 * during preview refreshes; an early-return guard
 * (checking for the layout's marker class) is the standard pattern.
 */

const splitPanels    = require('./split-panels');
const premise        = require('./premise');
const topicTrack     = require('./topic-track');
const chartFamily    = require('./chart-family');
const imageScrim     = require('./image-scrim');
const imageAdaptive  = require('./image-adaptive');
const coda           = require('./coda');
const figureCaption  = require('./figure-caption');
const mastheadLift   = require('./masthead-lift');
const compareCode    = require('./compare-code');
const wifi           = require('./wifi');
const contact        = require('./contact');
const giftCard       = require('./gift-card');
const qrGeneral      = require('./qr-general');
const video          = require('./video');
const scene          = require('./scene');
const focus          = require('./focus');
const build          = require('./build');
const logoMarks      = require('./logo-marks');
const logoCorner     = require('./logo-corner');
const teamProfile    = require('./team-profile');
const collage        = require('./collage');
const labelSetKey    = require('./label-set-key');
const inlineRun      = require('./inline-run');
const codePackages   = require('./code-packages');
const codeFences     = require('./code-fences');
const cycle          = require('./cycle');

// Order matters. chart-family runs first so its `chart-frame` class
// addition is visible to anything later in the chain that filters by
// section class. Subsequent transformers operate on disjoint section
// classes, so their relative order doesn't affect correctness — but
// we preserve the historical engine render-hook order to
// keep cross-renderer parity easy to reason about.
//
// (Half-canvas image-text wrapping is done by the engine/emulator's own
// bg-image pass — lib/core/bg-image.js wrapImageText — not a registry
// transformer.)
const TRANSFORMERS = [
  // FIRST, and the position is the point: the universal coda kernel lifts a
  // slide's trailing editorial beats (key insight, below-note) into the frame's
  // own `.cell-coda` cell BEFORE any structural transform can swallow or delete
  // them. The rebuilders below keep clear of that cell two ways: five peel it off
  // and re-append it (`peelCoda`), and compare-code's DOM arm steps over it with
  // `isFrameCell`. See lib/core/coda.js and
  // engineering/decisions/2026-08-24-universal-coda-cell.md.
  coda,
  chartFamily,
  // CODE PACKAGES — a caller-supplied hook, a no-op without one. Right after the charts, because
  // that is where a chart's transform runs, and before every pass that rebuilds or wraps a section,
  // so a package's output is framed as a chart's is. See lib/transformers/code-packages.js.
  codePackages,
  splitPanels,
  // Sovereign frame (lib/forms/frame/premise) — rebuilds the section into
  // .premise-claim + the untouched <ul> before mastheadLift ever sees it,
  // same reasoning as splitPanels above.
  premise,
  // Sovereign frame (lib/forms/frame/topic) — derives each `topic` slide's
  // sibling track from the deck's own topic headings, the way
  // lib/forms/tile/progress does for sections one level up. It only APPENDS a
  // `<ul class="tile-track">`, so it neither rebuilds the section nor competes
  // with the cell builders; its position here keeps it with the other sovereign
  // kernels. `topic` is chrome-exempt, so mastheadLift never sees it and the
  // relative order of the two is immaterial. See lib/transformers/topic-track.js.
  topicTrack,
  // `contact` and `wifi` REBUILD their whole section from the raw postfix-key
  // list (renderCard replaces the section inner with a fresh `.qr-card`), so they
  // must run BEFORE mastheadLift — like the other structural rebuilders
  // chartFamily / splitPanels above. Both opted into `conformance:"strict"`
  // (model-driven frame render §4), so mastheadLift wraps their finished card in
  // the frame's `.cell-stage` cell; if they ran AFTER mastheadLift they would
  // wipe that wrapper (and the `.cell-footer`) when they rebuild. The frame stays
  // the sole cell-builder (HARD RULE #1) — the layout only builds the card
  // that fills the stage. wifi additionally needs the depth-aware masthead h2
  // extraction (findTopLevelH2): it emits its own title as an in-card `.qr-head >
  // h2`, which must NOT be yanked into a masthead band.
  contact,
  wifi,
  // `gift-card` (connect bucket) is the same QR-card shape as wifi and rebuilds its section the
  // same way, so it runs beside it, above mastheadLift, for the same reason.
  giftCard,
  // `video` layout (imagery bucket): parses the authored video-URL bullet
  // into a static poster + play badge + provider label + scannable QR (never an
  // iframe), rebuilding the section into one `.video-card`. It is
  // `conformance:"strict"` like contact/wifi, so it runs above mastheadLift for
  // the same reason: the lift wraps the finished card in `.cell-stage`, and a
  // rebuild AFTER the lift would discard that cell. Its title rides nested in the
  // card (`.video-head > h2` / `.video-lead > h2`), so the depth-aware lift leaves
  // it there instead of pulling it into the band away from its lead.
  video,
  // `cycle` inserts a real `span.cycle-link` SVG connector between stages. It only
  // adds nodes inside the stage list, so it neither rebuilds the section nor competes
  // with the cell builders; it sits above mastheadLift with the other stage-list
  // kernels and finds the list wherever the lift has put it.
  cycle,
  // Lifts the eyebrow + title into a .cell-masthead band on `form`-opted
  // sections, then wraps the flow/strict body into the `.cell-stage` cell. It
  // must run AFTER the section-rebuilding structural transforms above so it
  // wraps their FINAL body (see contact, chartFamily, splitPanels); for the
  // remaining disjoint prose sections its position is immaterial.
  mastheadLift,
  // A figure layout's note becomes its caption (`coda: { caption: true }`): moves the coda's below-note into the
  // `.cell-stage` mastheadLift just built. Charts caption themselves in chartFamily. See lib/transformers/figure-caption.js.
  figureCaption,
  // Adaptive image: stamps data-img-bucket / data-img-composition on the live
  // DOM by MEASURING the asset (browser only — applyToDom). The build/export
  // path stamps the same attributes from the file header (feybon.js).
  // Runs before image-scrim so a resolved `statement` has its composition set
  // when the scrim pass looks (though scrim keys off the class, which is
  // author-set for statement). applyToDom-only; no-op on the HTML string path.
  imageAdaptive,
  // NOT HERE: a `bleed` slide's ink (lib/transformers/bleed-ink.js) is browser only and has no HTML pass, and this registry is
  // in the engine's bundle too, where it would be dead bytes (docs/route-budget.json getting-started engineJsGz, #3132). The
  // runtime runs it itself, right after this registry's DOM pass (lib/runtime/index.js).
  imageScrim,
  // Rewrites `logo-wall` marks from `<img>` to token-colored `.logo-mark`
  // mask spans (palette fill, AA on both grounds). Disjoint section set
  // (section.logo-wall) from every other transformer, so position is immaterial
  // to correctness; grouped with the image transforms it's conceptually near.
  logoMarks,
  logoCorner,
  // Rebuilds `team-profile`'s authored people list (`- Name` + nested portrait /
  // role / note) into flat `.person` cards, drawing a token-colored monogram for
  // anyone with no photo. Disjoint section set (section.team-profile) from every
  // other transformer, so position is immaterial to correctness; it sits beside
  // logoMarks because both answer "the author supplied an asset, we supply the
  // color". It must precede `focus` (below), which reads the
  // FINAL `<li>` shape — and it is the pass that changes that shape.
  teamProfile,
  // Structures `collage`'s authored photo list into flat tiles and consumes the trailing hint
  // span (`hero`, `top`, `3:2`) so no later pass reads it as a label. Disjoint section set
  // (section.collage). Like teamProfile it must precede `focus`, which reads the
  // FINAL `<li>` shape. The packed grid is stamped afterward by the CLI
  // (lib/transformers/collage-stamp.js) or by `applyToDom` in the live preview.
  collage,
  // Component-coupled structural transforms migrated out of parseSlide (the
  // engine + runtime paths rendered a flat code sequence before). Disjoint
  // section class (section.compare-code) from every other transformer, so
  // position is immaterial to correctness.
  compareCode,
  // General `qr` variant — injects a QR figure into a host layout
  // (closing/divider/split-panel). MUST run after split-panels (above) so a
  // split-panel section is already restructured into .panel-left/.panel-right
  // when this injects into the right zone. Disjoint from wifi/contact.
  // (`wifi`/`contact` — the QR-card connect layouts — run earlier, above
  // mastheadLift, because they are `conformance:"strict"` and must be wrapped in
  // their stage cell by the frame.)
  qrGeneral,
  // `scene` layout (imagery bucket): wraps an inline Anima poster `<svg>` in
  // `.scene-figure` + the heading/caption in `.scene-text` for the image-mirrored
  // compositions. Disjoint section set (section.scene); position immaterial. The
  // inline svg (not a background-image) is what makes the poster recolor + bake.
  scene,
  // Focus resolver — tags `.fey-focus` / `.fey-recede` on the ordinal target of
  // a `_focus:` directive. Runs AFTER the structural transforms above so the
  // collection it counts (list `<li>`, table `<tr>`) is in its final shape; the
  // CSS treatment is keyed on the tags it stamps. Disjoint from pill/below-note.
  focus,
  // Narrative build — stamps `data-build-step` on the steppable units of a
  // `_build:` directive (and `data-build-steps` on the section). Like focus, runs
  // AFTER the structural transforms so the collection is in its final shape; it
  // only TAGS (reveal is CSS gated on a consumer-set `data-build-at`). Disjoint
  // section set (section[data-build]) from focus and everything else.
  build,
  // Draws the key for a layout that DECLARES a label set but has no section
  // transform of its own to build one (obligation-matrix today, by its
  // manifest's `labelSet.keyedBy`). Position: after every structural transform,
  // because it reads the cells' own `state {sem} {shape}` classes to learn which
  // members the grid carries — those are stamped by the markdown-it cell rule, so
  // they are already in place, but a rebuilder that moved the table would strip a
  // key inserted earlier. Disjoint section set from everything above it.
  labelSetKey,
  // Keeps a list item's label and the inline objects inside it (pills, checks, bold spans) as ONE
  // flex item, for the layouts whose items are flex or grid containers (their manifests'
  // `inlineRun`). After every structural transform, so it wraps the item's final content; before the
  // plugin fences, which must stay last. Touches only items whose leading run holds bare text AND
  // an element, so a deck with no inline object in a label renders byte-identically.
  inlineRun,
  // PLUGIN FENCES — a caller-supplied hook, a no-op without one. LAST, so no pass after it can read
  // a plugin's output as something else (`video` builds an address from a bullet). See
  // lib/transformers/code-fences.js.
  codeFences,
  // `belowNote` USED TO RUN HERE, truly last, wrapping a layout's trailing `<p>`
  // once every structural transform above had settled what the section's final
  // trailing element was. The universal coda kernel at the TOP of this list now
  // makes that decision — for both trailing beats at once, on the AUTHORED body,
  // before a rebuilder can move or delete the node. Running last was the best a
  // pass could do while it had to cope with whatever the transforms left behind;
  // it is strictly worse than not being swallowed in the first place, and it could
  // never help the three layouts that rebuild their section outright (contact,
  // wifi, video), because by then there was nothing to wrap.
  //
  // The KERNEL (lib/core/below-note.js) stays: it owns the `no-note` opt-out the
  // coda reads, and `extractStage`, which lib/core/split-envelope.js uses. Only the
  // registry pass is retired — two mechanisms for one concept is what this change
  // exists to end (HARD RULE #1).
];

// `stats`, when supplied (the perf overlay's opt-in path), is populated with a
// per-transform timing map: stats.transforms[name] = ms. Without it the loop is
// byte-identical to before — a normal render pays nothing. `performance.now()`
// only runs inside the `if (stats)` branch, which the engine sets solely on the
// browser overlay path.
function applyAllToHtml(html, ctx = {}, stats) {
  let out = html;
  for (const t of TRANSFORMERS) {
    if (typeof t.applyToHtml !== 'function') continue;
    if (stats) {
      const t0 = performance.now();
      out = t.applyToHtml(out, ctx);
      stats.transforms[t.name] = (stats.transforms[t.name] || 0) + (performance.now() - t0);
    } else {
      out = t.applyToHtml(out, ctx);
    }
  }
  return out;
}

function applyAllToDom(root, ctx = {}) {
  for (const t of TRANSFORMERS) {
    if (typeof t.applyToDom === 'function') t.applyToDom(root, ctx);
  }
}

function getByName(name) {
  return TRANSFORMERS.find(t => t.name === name);
}

module.exports = {
  TRANSFORMERS,
  applyAllToHtml,
  applyAllToDom,
  getByName,
};
