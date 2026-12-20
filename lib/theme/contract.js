/**
 * THE THEME CONTRACT: every (ink, ground, bar) pair a theme promises, in one place.
 *
 * Layouts are palette-blind: a component paints with `var(--token)`, and a theme supplies the
 * tokens. That is safe for every theme × component only if two things hold:
 *   1. every theme meets every pair below (the theme-alone gate,
 *      test/unit/palette/theme-contract.test.js, over all themes in both modes);
 *   2. every component uses only pairs below (the seam gate, next).
 * This module is the list both gates read. Edits here change what every theme owes; it joins the
 * measuring-tool fence of engineering/decisions/2026-11-16-blessing-invariants-attribution.md §7 in
 * the same line of work (the seam note's §6, T3).
 *
 * Two shapes:
 *   - SURFACE_PAIRS: [ink, ground, context, bar?]. Moved here from tools/contrast-audit.js, rationale
 *     and all; the bar defaults to 4.5. contrast-audit re-exports it as PAIRS.
 *   - FAMILIES: pairs a theme owes per slot, with the gate that already enforces each
 *     in depth. `use` says what the ink is: 'text' (bar 4.5) or 'graphic' (WCAG 1.4.11, bar 3).
 *     A component that uses a 'graphic' pair as text breaks the contract even though the pair is
 *     listed (the trio's finding on the legend, engineering/decisions/2026-11-29-check-the-seam.md §8).
 *
 * Design: engineering/decisions/2026-11-29-check-the-seam.md §2 and §6 (T1).
 */

// Each entry: [fgToken, bgToken, context, minRatio]
// minRatio defaults to 4.5 (AA body text). Large/decorative text passes at 3.0.
const SURFACE_PAIRS = [
  // ── Slide layout (baseline) ──────────────────────────────────────────
  ['text-heading',   'bg',       'slide: heading on canvas'],
  ['text-body',      'bg',       'slide: body on canvas'],
  ['text-secondary', 'bg',       'slide: secondary text (subtitle/caption) on canvas'],
  ['text-label',     'bg',       'slide: label / eyebrow on canvas'],
  // ── Dark bookends (title/closing/divider) — translucent on-dark ink ───
  // on-dark-* are color-mix(white N%, transparent); composited over bg-inverse.
  ['on-bg-inverse',   'bg-inverse', 'bookend: heading on dark panel'],
  ['on-bg-inverse-secondary', 'bg-inverse', 'bookend: subtitle / eyebrow / dek on dark panel'],
  // The RULE/DIVIDER rung on the same panel, at WCAG 1.4.11's 3:1 rather than AA:
  // the metric panel's row accent and heading hairline (split-panel.styles.css).
  // Uncovered until now, and it showed — the rung sat at 2.49–2.90:1 on all 14
  // palettes while this table reported "all checks pass". Ghost carries no text;
  // if it ever does again, it owes 4.5 and this row must move up with it.
  ['on-bg-inverse-ghost',     'bg-inverse', 'panel: rule / hairline on dark panel', 3.0],
  // (The bold accent rail's text rung is --on-accent vs --accent, already covered
  // further down this table. split-panel.watermark's eyebrow + h5 now name that
  // curated rung directly instead of a 70% derivation of it, which measured
  // 3.34–4.41:1 on 4 of 5 sampled palettes — so what the gate scores is now what
  // the slide renders.)
  ['text-heading', 'bg-alt',     'slide: heading on card'],
  ['text-heading', 'accent-soft','slide: heading on accent-soft'],
  // Foreground inks that actually render ON the accent-soft panel (key-insight
  // callout, split-compare .verdict, verdict-grid / compare-prose winner card,
  // pricing / glossary pill). --on-accent-soft resolves to --accent and
  // --accent-soft-body to --text-body in base.tokens.css, and no THEME overrides
  // either — so on a normal slide the ink IS --accent / --text-body. (Print mode,
  // base.modifiers.css, remaps these to --print-* — out of scope for this
  // slide-surface audit; print contrast is gated in contrast.test.js's print band.)
  // This tool skips the `lattice` import, so we audit the theme-owned resolved
  // tokens the ink equals: --accent and --text-body. #1167.
  // (Deliberately NOT text-secondary on accent-soft: no component renders secondary
  // text on an accent-soft fill, so gating it would police a surface that doesn't
  // exist — unlike the proactive warn-on-bg-alt bar, which HAS a large-text consumer.)
  ['text-body',      'accent-soft', 'slide: body prose on accent-soft (key-insight / split-compare verdict / converge)'],
  ['accent',         'accent-soft', 'slide: accent ink on accent-soft (verdict-grid / pricing / glossary / compare-prose winner)'],
  ['on-accent',    'accent',     'slide: on-accent on accent'],
  // --accent AS INK ON THE TWO PLAIN CANVASES. It was scored on `accent-soft`, and scored
  // as a BACKDROP under `--on-accent` — but never as the foreground it most often is. This
  // engine inks a lot of small text with it: the glossary term, the stats figure, every
  // decimal-leading-zero list counter (`list`, `list-tabular`,
  // `inventory`, `q-and-a`, `math`, `list principles`, `regulatory-update`), `big-number`,
  // the `cards-grid` / `table` bullet stars, `cycle`'s chevrons, `timeline-list`,
  // `split-compare`. Measured on the rendered gallery, ONE palette's `--accent` accounts
  // for 79 sub-threshold runs across fourteen component classes — 4.35:1 on the canvas and
  // 3.89:1 on the card — while every analytic gate reported that palette clean, because no
  // row asked this question. Same shape as the `--text-muted` hole (#1768): a role that is
  // obviously ink, asserted nowhere.
  ['accent', 'bg',     'slide: accent ink on canvas (glossary term / stats figure / list counters / big-number)'],
  ['accent', 'bg-alt', 'slide: accent ink on card'],
  ['bg',           'fail',       'slide: bg on fail (error chip)'],

  // ── Mermaid / chart categorical node fills — NOT re-audited here ──────
  // The engine paints mermaid nodes / gantt tasks / pie sections / kanban lanes
  // with the theme's curated --cat-N-pale (12 slots) and the label ink with
  // --on-cat-pale (= --text-heading). That label-on-fill AA (--on-cat-pale vs
  // --cat-1..12-pale, both modes, ≥4.5:1) is ALREADY the authoritative gate
  // `checkCatContrast` in tools/check-ownership.js (run in `build:check`) — which
  // also checks mark-vs-canvas (≥3:1) and fill≠mark collapse, fails CLOSED on an
  // unresolvable token, and has a coverage backstop. The native SVG chart-family's
  // DERIVED fills (--chart-cat-N-fill / --state-*-fill, color-mix in oklab) + their
  // OKLab slot-distinctness are gated in test/unit/palette/chart-contrast.test.js.
  // So this theme-scoped contrast report deliberately does NOT mirror those pairs —
  // one gate per invariant, no drift (HARD RULE #15). Historically the matrix here
  // carried PLACEHOLDER names (`chart-1..6`, `mermaid-primary-color`) that no theme
  // declares, so they never resolved and were silently skipped; #1165 removed them.

  // ── Edge labels ───────────────────────────────────────────────────────
  ['text-heading', 'bg', 'mermaid: edge label text on canvas bg'],

  // ── Foreground status INK on both slide surfaces ──────────────────────
  // POLICY: hold all three status inks (pass/warn/fail) to AA small-text (4.5:1)
  // on BOTH real backdrops a theme declares — the canvas (--bg) and the card
  // (--bg-alt) — as a DELIBERATE proactive-safety margin. The point is that any
  // future component rendering small status text on a card is already safe,
  // without a per-color re-audit. This is a proactive bar, not a claim that every
  // pairing has a small-text consumer today. What actually consumes these inks now:
  //   • on --bg, small text — regulatory-update diff-band headings
  //     (`color:var(--pass|warn|fail)` at --fs-meta, on the .cell-stage canvas).
  //   • on --bg-alt, small text — redline's numbered-rationale rows put --pass/--fail
  //     ink at --fs-meta on a near-bg-alt surface (a 4% own-hue tint over --bg-alt).
  //   • --warn on --bg-alt has NO small-text consumer today — its only card use is
  //     the large KPI number (kpi.ops, --fs-h1), whose bar is large-text 3:1, which
  //     these ambers clear with margin. We still hold it to 4.5 here, on purpose,
  //     so a future small warn-on-card is covered ahead of need.
  // NOT audited HERE, but no longer unaudited: status ink over its OWN-hue tint —
  // policy-recommendation `--stance` on `--stance-bg`, redline ins/del on
  // `--pass-bg`/`--fail-bg`, obligation-matrix's `.heat` cell washes. This table
  // scores an ink against the opaque canvases a PALETTE declares, and a same-hue
  // wash is not one of those; the bar was proposed here once and reverted on the
  // ground that it could not be met without damaging the curated hues. #1640
  // measured that claim and it was half right: the dominant cost was not the hues
  // but two `opacity` washes in redline, which dragged the ink and its own-hue band
  // toward the backdrop together (removing them cleared 39 composed runs and cut the
  // curated re-tunes roughly in half). Those surfaces now have their own gate —
  // `tools/composed-contrast.js` + test/unit/palette/composed-surface-contrast.test.js
  // — which composes the stack, resolves base-derived inks, and scores both cascade
  // orders. One gate per invariant, no drift (HARD RULE #15). NB `--bg-alt` is a touch DARKER than `--bg` on light
  // themes (indaco #F2F5FA vs #FFFFFF), so it is the stricter of the two backdrops.
  ['pass', 'bg',     'slide: pass status ink on canvas'],
  ['warn', 'bg',     'slide: warn status ink on canvas'],
  ['fail', 'bg',     'slide: fail status ink on canvas'],
  ['pass', 'bg-alt', 'slide: pass status ink on card'],
  ['warn', 'bg-alt', 'slide: warn status ink on card (proactive; no small-text consumer today)'],
  ['fail', 'bg-alt', 'slide: fail status ink on card'],

  // ── Secondary text roles on the card surface (bg-alt) ─────────────────
  // Only heading-on-bg-alt was checked before; body/secondary/label render on
  // cards too (captions, eyebrows, list bodies inside bg-alt containers).
  ['text-body',      'bg-alt', 'slide: body on card'],
  ['text-secondary', 'bg-alt', 'slide: secondary text on card'],
  ['text-label',     'bg-alt', 'slide: label / eyebrow on card'],

  // ── The muted tier — the ONE --text-* role this table never scored ─────
  // `--text-muted` is not decoration. It is the declared ink for the running
  // header, the running footer and the pagination counter on EVERY slide of
  // EVERY deck (`base.tokens.css` --marp-slide-header-color / -footer-color /
  // -pagination-color, consumed by `section header` / `section footer` in
  // base.modifiers.css), plus the section-rail dots. Every other --text-* role
  // was audited on both backdrops; this one was not, and the omission was
  // invisible because all 32 theme files assert the result in a comment —
  // "de-emphasized TEXT — AA on --bg and --bg-alt (#1715)" — that nothing read.
  // A hand-written claim standing in for a gate is exactly the silent-drift
  // shape this table exists to remove, so the claim is now scored.
  //
  // 4.5, not 3.0. The chrome renders at --fs-meta, and the large-text allowance
  // is not available to it: `2026-08-18-contrast-floor-deck-scale.md` settled
  // that a deck's canvas-unit size says nothing about the size a human sees
  // (43.4px on a nominally 3840px canvas is ~14px on a 1280px projection), and
  // the rendered prober stopped granting the allowance for that reason. This
  // table grades a theme's tokens with no viewing size at all, so the small-text
  // floor is the only honest bar here.
  //
  // All 32 themes clear both pairs today (#1715 re-tuned them), so this seeds
  // green and its whole job is to keep it that way.
  ['text-muted',     'bg',     'slide: muted chrome ink (running header / footer / pagination) on canvas'],
  ['text-muted',     'bg-alt', 'slide: muted chrome ink on card'],
];

/** One family entry → its concrete pairs. `slots` expands `{n}` in ink and ground. */
const expand = (f) =>
  f.slots
    ? Array.from({ length: f.slots }, (_, i) => [f.ink.replace('{n}', i + 1), f.ground.replace('{n}', i + 1), f.context, f.bar])
    : [[f.ink, f.ground, f.context, f.bar]];

const FAMILIES = [
  // Categorical slots: the label ink on each band fill, and the deep ink on each mark. Enforced in
  // depth (both modes, fail-closed, a coverage backstop) by checkCatContrast in tools/check-ownership.js.
  { ink: 'on-cat-pale', ground: 'cat-{n}-pale', slots: 12, bar: 4.5, use: 'text', context: 'categorical label on band fill', gate: 'tools/check-ownership.js checkCatContrast' },
  { ink: 'on-cat-edge', ground: 'cat-{n}-edge', slots: 12, bar: 4.5, use: 'text', context: 'categorical ink on deep mark', gate: 'tools/check-ownership.js checkCatContrast' },
  // The category SOLID: every chart bar and slice, and since 2026-12-07 every solid categorical fill (a band, tag,
  // pill or badge), paints --cat-N under --on-cat. The theme gate holds the pair (PALETTE-1.0 §4.3,
  // test/unit/palette/theme-gate.test.js); it joins this table so the seam gate reads the ink as promised.
  // Worst across 33 themes, both modes: 4.60:1 (dark). 2026-12-07-categorical-solid-fill.md.
  { ink: 'on-cat', ground: 'cat-{n}', slots: 12, bar: 4.5, use: 'text', context: 'categorical label on a category solid (bar, band, tag, pill)', gate: 'test/unit/palette/theme-gate.test.js' },
  // A mark is a graphical object on the canvas: 3:1, never text. Text in --cat-N-edge breaks the contract.
  { ink: 'cat-{n}-edge', ground: 'bg', slots: 12, bar: 3, use: 'graphic', context: 'categorical mark on canvas', gate: 'tools/check-ownership.js checkCatContrast' },
  // The on-canvas categorical ink (legend text, series names): ④ in checkCatContrast, both canvases.
  { ink: 'cat-{n}-text', ground: 'bg', slots: 12, bar: 4.5, use: 'text', context: 'categorical ink on canvas', gate: 'tools/check-ownership.js checkCatContrast ④' },
  { ink: 'cat-{n}-text', ground: 'bg-alt', slots: 12, bar: 4.5, use: 'text', context: 'categorical ink on card', gate: 'tools/check-ownership.js checkCatContrast ④' },
  // Code: the panel's body ink and every syntax color on the panel.
  { ink: 'code-text', ground: 'code-bg', bar: 4.5, use: 'text', context: 'code body on the code panel', gate: 'test/unit/palette/syntax-contrast.test.js' },
  ...['builtin', 'comment', 'constant', 'deleted', 'entity', 'inserted', 'keyword', 'markup', 'number', 'parameter', 'punctuation', 'string', 'type', 'variable']
    .map((s) => ({ ink: `syntax-${s}`, ground: 'code-bg', bar: 4.5, use: 'text', context: `syntax ${s} on the code panel`, gate: 'test/unit/palette/syntax-contrast.test.js' })),
  // The containment tier (Mermaid subgraph labels and nested boxes) is a pair of washes now: see TINT_PAIRS.
  // A kanban ticket is an opaque card on its category column.
  { ink: 'mermaid-on-ticket', ground: 'mermaid-ticket', bar: 4.5, use: 'text', context: 'a kanban ticket\'s words on its card', gate: 'test/unit/palette/containment-contrast.test.js' },
  // These families were "covered, but not by the contract" (the seam note §2); they join it so the seam gate
  // can read one table. All 33 themes clear every pair in both modes (measured 2026-11-29, T2).
  // The card-tag register's three pairs (lib/base/base.card-tag.css: on-accent on accent; `plain`, body on
  // the page; `none`, secondary on the card) are SURFACE_PAIRS rows already, so they are not repeated here.
  // The code panel inverted: the copy button's tooltip paints the panel color on a code-text plate
  // (lib/plugins/code/code.styles.css `.lat-code-copy-btn::after`). The same two tokens as the body pair, so
  // it measures the same ratio (worst 7.87:1, 2026-11-30, PR B).
  { ink: 'code-bg', ground: 'code-text', bar: 4.5, use: 'text', context: 'code copy tooltip: the panel color on a code-text plate', gate: 'test/unit/palette/theme-contract.test.js' },
  // Status words on a status mark (a chip, a badge, a filled cell): each status's on-mark ink on its mark and its
  // vivid mark. All 33 themes clear all eight in both modes (worst 4.60:1, warn and info on dark; measured
  // 2026-11-30, PR B), so the seam gate reads these inks as promised and sends an unseen ground to the matrix.
  ...['pass', 'warn', 'fail', 'info'].flatMap((st) => [`${st}-mark`, `${st}-mark-vivid`]
    .map((g) => ({ ink: `on-${st}-mark`, ground: g, bar: 4.5, use: 'text', context: `${st} words on the ${g.replace(`${st}-`, '')}`, gate: 'test/unit/palette/theme-contract.test.js' }))),
  // The one solid ink on the three status solids a Mermaid gantt state bar is painted with (token system 1.0,
  // #3562): active `--warn-mark`, done `--mute-mark`, critical `--fail-mark`, each labeled in `--on-mark`. Every
  // solid is curated for that ink (THEME 1.0 §4.1); measured worst 4.60:1 (warn, dark), 2026-12-04.
  ...['warn-mark', 'mute-mark', 'fail-mark'].map((g) => ({ ink: 'on-mark', ground: g, bar: 4.5, use: 'text', context: `gantt state-bar label on the ${g}`, gate: 'test/unit/palette/theme-contract.test.js' })),
  // The two ramps (token system T4/T5, #3562): every step carries its own ink. The heatmap prints a value on each
  // sequential step; nothing prints on a diverging step yet, and the pair is promised ahead of need.
  { ink: 'on-seq-{n}', ground: 'seq-{n}', slots: 9, bar: 4.5, use: 'text', context: 'a value on a sequential ramp step', gate: 'test/unit/palette/ramps.test.js' },
  { ink: 'on-div-{n}', ground: 'div-{n}', slots: 9, bar: 4.5, use: 'text', context: 'a value on a diverging ramp step', gate: 'test/unit/palette/ramps.test.js' },
  { ink: 'seq-text-{n}', ground: 'bg', slots: 4, bar: 4.5, use: 'text', context: 'a word cloud tier on the page', gate: 'test/unit/palette/ramps.test.js' },
  // The last two statuses as TEXT on the slide (hub-spoke's status word reads all five; pass/warn/fail are SURFACE_PAIRS).
  { ink: 'info', ground: 'bg', bar: 4.5, use: 'text', context: 'slide: info status ink on canvas', gate: 'test/unit/palette/theme-contract.test.js' },
  { ink: 'mute', ground: 'bg', bar: 4.5, use: 'text', context: 'slide: deferred status ink on canvas', gate: 'test/unit/palette/theme-contract.test.js' },
];

/**
 * TINT PAIRS: an ink on a TRANSLUCENT ground. A status tint (`--pass-bg` is `--pass` at 10–12%) has no color
 * of its own, so it is scored composited over each opaque ground it can sit on (`over`), and the pair holds
 * only if it holds on every one. The theme-alone gate composites; the seam gate reads (ink, tint) as a pair.
 * Redline is the consumer (lib/components/comparison/redline/redline.styles.css). Measured 2026-11-30 (PR B):
 * `pass` on `pass-bg` is 6.40:1 worst on every theme and mode; `fail` on `fail-bg` was 3.91:1 on concrete,
 * so a deletion's WORDS take `text-heading` (8.16:1 worst) and the strike and the tint stay `fail`.
 */
const TINT_PAIRS = [
  { ink: 'pass', ground: 'pass-bg', over: ['bg', 'bg-alt'], bar: 4.5, use: 'text', context: 'redline: an insertion on its own tint' },
  { ink: 'text-heading', ground: 'fail-bg', over: ['bg', 'bg-alt'], bar: 4.5, use: 'text', context: 'redline: deleted words on the fail tint' },
  // The Mermaid containment ladder (token system 1.0, #3562): each rung is a wash of the heading ink over what
  // is under it. A container sits on the page; a sub-container sits on a container, so `under` stacks that wash
  // first. Measured 2026-12-04: worst 8.82:1 (container) and 8.05:1 (sub-container), concrete light.
  { ink: 'mermaid-on-container', ground: 'mermaid-container', over: ['bg'], bar: 4.5, use: 'text', context: 'label on a container' },
  { ink: 'mermaid-on-subcontainer', ground: 'mermaid-subcontainer', over: ['bg'], under: ['mermaid-container'], bar: 4.5, use: 'text', context: 'label on a sub-container' },
];

/** Every concrete pair the contract promises: [ink, ground, context, bar, use, over?, under?]. `over` lists the
 * opaque grounds a translucent ground is composited on (TINT_PAIRS); it is absent for an opaque ground. `under`
 * lists translucent grounds stacked between `over` and the ground, bottom first. */
function contractPairs() {
  const surface = SURFACE_PAIRS.map(([ink, ground, context, bar = 4.5]) => [ink, ground, context, bar, bar < 4.5 ? 'graphic' : 'text']);
  const families = FAMILIES.flatMap((f) => expand(f).map((p) => [...p, f.use]));
  const tints = TINT_PAIRS.map((t) => [t.ink, t.ground, t.context, t.bar, t.use, t.over, t.under]);
  return [...surface, ...families, ...tints];
}

module.exports = { SURFACE_PAIRS, FAMILIES, TINT_PAIRS, contractPairs };
