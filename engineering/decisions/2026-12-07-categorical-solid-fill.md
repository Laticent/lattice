---
status: in-progress
summary: >
  A categorical band, tag, pill or bar filled from --cat-N-edge washes to a pastel on a dark canvas,
  because that stroke tier is a pale tint there by contract. Every solid categorical fill now paints the
  chart family's own pair, --cat-N with --on-cat ink, in both modes, so a tag and its category's bar are
  one color; a gate holds every fill to it. Mermaid keeps its own design language and never paints
  --cat-N: its fills read --cat-N-pale and its outlines --cat-N-edge. The Mermaid radar is also made readable.
---

# A categorical fill is the chart's categorical pair

**Date:** 2026-12-07 · PR #3937
**Owner's report:** "why do these come out washed in dark mode? i though our colors are vibrant? do we have
other components that suffer from similar issues? we need to fix this" (a `decision` slide, cuoio, dark,
Studio Preview on iPhone: four tag bands in cream, pale blue, lavender and pale pink).
**Owner's decision:** "light mode should also use the same categorical colors for charts and their ink."

## 1. The cause

The categorical tier has two theme-supplied tiers that **swap** when the canvas flips, plus the chart solid
that does not (`design/theming.md`, the categorical slots):

| Token | Light canvas | Dark canvas | Role |
|---|---|---|---|
| `--cat-N-pale` | pale fill | jewel fill | the soft surface behind a category |
| `--cat-N-edge` | deep mark | **pale tint** | the stroke, border or dot |
| `--cat-N` + `--on-cat` | strong solid, white ink | strong solid, white ink | the chart's bars and slices |

`decision` filled its tag band from `--cat-N-edge`. On light that is the deep mark, so it looked right. On
dark it is the pale tint, so the band washed out. Measured over the 33 palettes and slots 1 to 8, `-edge` on
dark averages OKLCH lightness 0.79 and chroma 0.034. `--cat-N` on dark keeps chroma 0.082, the same as on light.

The owner's 2026-09-27 decision Q4 (`2026-09-27-card-tag-register.md` §7) put every categorical card tag on
"the saturated tier". The code read that as `-edge`, which is saturated only on light.

## 2. The census

Every gallery (52 component, 28 chart kind, the baseline decks) rendered in dark in cuoio, laguna and
mustard, 244 renders. A browser script flagged every painted background or SVG fill that resolves to a
dark `-edge` value, then each was looked at.

| Component | What paints from `-edge` | Verdict |
|---|---|---|
| `decision` (and the baseline gallery) | tag and `card-tag-band` band | **washed**: fixed |
| `list-steps capsule` | step pill | **washed**: fixed |
| `roadmap` | phase pills (table header, horizon cards) | **washed**: fixed (pills only; lane stripes keep the mark) |
| `diagram` (Mermaid xychart) | bars, from `plotColorPalette` | **washed**, near-white: fixed in Mermaid's own tiers (§3a) |
| `diagram` (Mermaid radar) | curve area, outline and legend swatch | **washed**: fixed in Mermaid's own tiers (§3a) |
| `diagram` (Mermaid gitGraph) | branch lines and commit dots | **washed** on dark (cream, ice blue, lavender): fixed (§3a) |
| `scene` sample | the filled end node in the `full-bleed` sample SVG | **washed**: the sample now teaches `--cat-6` |
| `_demo-host-slots/status-card` | badge | **washed**: fixed |
| `split-panel`, `authority-chain branching`, `journey swimlane`, `logo-wall`, other Mermaid kinds | rules, ticks, dots, glyphs, outlines | marks: correct as `-edge` |
| base `--tag-bg` | the `spectrum-duo` finish partner | a finish gradient, not a band: followups.d/3937-p3-tag-bg-duo-dark.md |

## 3. The fix

Every solid categorical fill paints `--cat-N` with `--on-cat` ink, in both modes: the pair a chart bar or
slice of category N paints. No new token; no theme declares anything new.

- **`decision`'s bottom accent line** reads the same token, so it moves from the mark to `--cat-N` with the
  tag: a 3px rule, which the theme gate holds at 3:1 off the slide.
- **One categorical solid in the system.** A `decision` tag and the bar of the same category are the same color
  on both canvases.
- **Contrast is already gated** by the theme gate (`test/unit/palette/theme-gate.test.js`, PALETTE-1.0 §4.3):
  `--on-cat` on every `--cat-N` at 4.5:1 and every `--cat-N` at 3:1 off the slide. Measured, worst across 33
  themes and 12 slots: band text 7.06:1 light (it was 4.50 on `-edge`), 4.60:1 dark; band off the slide
  3.61:1 light, 3.14:1 dark.
- **Light mode moves.** Bands get the chart's deeper solid (mean OKLab ΔE 0.081 from the old mark), with
  stronger text contrast. `onyx` and `concrete`, whose marks are gray but whose chart solids carry hue, now show
  their chart colors in both modes, as their charts do.
- **Print.** `section.print` already remaps `--cat-N` to the printed chart grays. Printed band text: 4.67:1.

### 3a. Mermaid keeps its own colors

The owner, on seeing the Mermaid gallery: "mermaid should be using the pale colors and have the same design
language distinct from our charts. this is intentional", and "we need mermaid using pale and edge
appropriately. cat-n are reserved for our charts". A first cut had moved the Mermaid xychart and radar to
`--cat-N`; that was reverted. Every Mermaid shape now fills from the fill tier `--cat-N-pale` with
`--on-cat-pale` ink and is outlined or lined in the mark tier `--cat-N-edge`:

- **xychart:** bars fill pale with a mark outline; line series stroke in the mark (`plotColorPalette` feeds
  both, so `mermaid.styles.css` outlines `.bar-plot-N rect` and strokes `.line-plot-N path`).
- **radar:** each area and legend swatch fills pale and is outlined in the mark, as a Mermaid node is.
- **gitGraph:** a branch line is wide and is the branch's identity, so it reads
  `light-dark(var(--cat-N-edge), var(--cat-N-pale))`: deep on light (unchanged), and on dark the jewel its own
  label pill wears. The mark alone washed every branch to cream, ice blue and lavender on dark.

Mermaid's other kinds already filled from `-pale` and stroked from `-edge`; they are unchanged.

### What was tried first

A derived `--cat-N-vivid: light-dark(var(--cat-N-edge), var(--cat-N))` kept light mode pixel-identical and
used the chart solid on dark only. It worked, but a tag and its category's bar differed in light mode, it needed
theme pins for `onyx`/`concrete` and an undo for the a11y family, and a fenced contract row. The owner chose
the chart pair in both modes instead.

## 4. The radar, which the owner found while testing this

"also it looks like mermaid radar is broken and the labels and axis are hardly readable" (2026-12-07). Three
defects, the first two older than this change:

- **Type shrank to 64%.** Mermaid draws a radar in a 700-unit box (600 + 50 margins) and the slide shows it
  about 446 px tall, so the axis names landed near 9.6 px and the legend near 7.6 px, under `--fs-meta` and the
  11 px chart floor. `engineInitConfig` now draws a 360-unit plot in 50-unit margins (460 total, about 1:1), and
  the legend inherits the voice size like the axis names. Both now print about 14.5 px on the slide.
- **The grid was a categorical fill.** `.radarGraticule` filled each ring with `--cat-1-pale` at 0.25; the rings
  nest, so the tint compounded, and on dark `-pale` is the jewel tier: a brown disc behind the series. Rings only now.
- **Each series is one hue.** Area and swatch fill from `--cat-N-pale`, outlined in `--cat-N-edge` (§3a).

## 5. Gates

- `test/unit/palette/cat-solid-fill.test.js` fails any stylesheet under `lib/` that sets `background`, or a
  `--*-fill` / `--*-bg` variable, straight from `--cat-N-edge`. Proven to fail on the pre-fix `list-steps`
  rules.
- The same file holds Mermaid to its own tiers: no Mermaid file reads the bare `--cat-N`; the xychart
  palette and its label ink are the fill tier, with bars and lines in the mark; radar areas and swatches fill
  pale and outline in the mark; gitGraph lines and dots read the edge/pale pair; the radar grid wears no
  categorical fill. Each arm fails on the first cut, which put the xychart and radar on `--cat-N`.
- The scan sees a fill only where it is written from the mark. `decision` and `roadmap` fill through a
  component token (`--decision-accent-deep`, `--phase-fill`), so the same file reads each cycle by name:
  decision's tags and roadmap's pills hold `--cat-N`, proven to fail on main's rules.
- A finish that re-points `--phase-accent` must re-point `--phase-fill` too. `chart-finish-tone` draws a
  roadmap in one hue; without it the pills kept their categorical colors beside one-hue lanes (the
  independent checker found it; `tools/build-chart-finish-css.js` now sets both).
- `test/unit/palette/diagram-ink-contrast.test.js` judges the xychart value label against every plot series it
  can land on, read from the joined palette, instead of `cScale0` standing in for the first series.

## 6. Open

- Band text on dark sits at 4.60:1, AA with little margin on about 15 px capitals. The owner was offered larger
  band labels (to the 18.7 px bold large-text size) as a follow-up.
