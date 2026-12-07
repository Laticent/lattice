---
status: in-progress
summary: >
  A categorical band, tag, pill or bar filled from --cat-N-edge washes to a pastel on a dark canvas, because
  that stroke tier is a pale tint there by contract. A derived role, --cat-N-vivid (the mark on light, the
  strong solid on dark) with its ink --on-cat-vivid, fixes decision, list-steps capsule, roadmap, Mermaid
  xychart and radar, with light mode pixel-identical; a gate holds every fill to it.
---

# A categorical fill reads the vivid tier, not the mark

**Date:** 2026-12-07 · built; the contract change waits on the owner's word
**Owner's report:** "why do these come out washed in dark mode? i though our colors are vibrant? do we have
other components that suffer from similar issues? we need to fix this" (a `decision` slide, cuoio, dark,
Studio Preview on iPhone: four tag bands in cream, pale blue, lavender and pale pink).

## 1. The cause

The categorical tier has two theme-supplied tiers that **swap** when the canvas flips
(`design/theming.md`, the categorical slots):

| Token | Light canvas | Dark canvas | Role |
|---|---|---|---|
| `--cat-N-pale` | pale fill | jewel fill | the soft surface behind a category |
| `--cat-N-edge` | deep mark | **pale tint** | the stroke, border or dot |
| `--cat-N` | strong solid | strong solid | the chart solid, saturated on both |

`decision` filled its tag band from `--cat-N-edge`. On light that is the deep mark, so it looked right. On
dark it is the pale tint, so the band washed out. Measured over the 33 palettes and slots 1 to 8, `-edge` on dark
averages OKLCH lightness 0.79 and chroma 0.034. `--cat-N` on dark keeps chroma 0.082, the same as on light.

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
| `roadmap` | phase pills (table header, horizon cards) | **washed**: fixed |
| `diagram` (Mermaid xychart) | bars, from `plotColorPalette` | **washed**, near-white: fixed |
| `diagram` (Mermaid radar) | curve area and legend swatch | **washed**: fixed (the curve stroke keeps `-edge`) |
| `scene` sample | the filled end node in the `full-bleed` sample SVG | **washed**: the sample now teaches `--cat-6-vivid` |
| `_demo-host-slots/status-card` | badge | **washed**: fixed |
| `split-panel` | the panel rule (`.panel-left::after`) | a rule: correct as a mark |
| `authority-chain branching` | the 2px branch tick | a rule: correct |
| `journey swimlane` | the lane dot | a dot: correct |
| `logo-wall` | glyph marks | marks: correct |
| `diagram` (other Mermaid kinds), `scene` | small circles, outlined boxes | marks or strokes: correct |
| base `--tag-bg` | the `spectrum-duo` finish partner | a finish gradient, not a band: logged for the CSS Desk |

## 3. The fix

One derived role in `lib/base/base.tokens.css`, declared at `:root` (the offline Mermaid palette reader reads
only `:root {` blocks):

```css
--cat-N-vivid:  light-dark(var(--cat-N-edge), var(--cat-N));
--on-cat-vivid: light-dark(var(--on-cat-edge), var(--on-cat));
```

- **Light mode does not move.** Its arm is the `-edge` it always painted. Measured: the demo deck's light
  renders are pixel-identical before and after in cuoio, laguna, mustard and onyx.
- **No theme declares anything new.** Both arms are already curated per theme.
- **Monochrome palettes pin it to the mark.** `onyx` and `concrete` have gray marks but colored strong solids
  in some slots, so the default would turn a gray tag red on dark only. Both pin `--cat-N-vivid: var(--cat-N-edge)`
  and render exactly as before on both canvases. The a11y family imports onyx but re-declares the base pair: its
  solids are as gray as its marks, and its marks are flat hexes, so onyx's pin would be a flat override of a base
  pair (`paired-token-parity.test.js`). On a per-slide dark slide its tags become light-gray solids under its dark
  ink, gated at 4.5:1 like every other theme.
- **Print** gets real `--print-cat-N-vivid` / `--print-on-cat-vivid` tokens (the printed mark), read by
  `section.print` and by the offline Mermaid bake, which swaps each `X` for `--print-X`. Without them the first
  build baked xychart bars in the screen mark on a gray page (the checker's finding). Measured: the demo deck's
  `--print` render is pixel-identical to HEAD on all seven slides.
- **Radar** legend swatches move with their areas, so one series reads as one hue. The area is translucent
  (`fill-opacity: 0.28`), so it is a tint of the vivid color rather than a solid; a design call, kept because a
  tint of the pastel read as gray.

### Why not the alternatives

- **`--cat-N` in both modes**, with no new token. Light mode would move visibly: mean OKLab ΔE 0.081
  (about four just-noticeable steps), and onyx's gray tags would turn red.
- **The same `light-dark()` spelled inline in every component.** No contract change, but it repeats 13
  lines per consumer, and the Mermaid map takes token names, not expressions, so the xychart bars could not
  be reached without changing the offline reader.

## 4. The radar, which the owner found while testing this

"also it looks like mermaid radar is broken and the labels and axis are hardly readable" (2026-12-07). Three
defects, the first two older than this change:

- **Type shrank to 64%.** Mermaid draws a radar in a 700-unit box (600 + 50 margins) and the slide shows it
  about 446 px tall, so the axis names (15 px, the voice's label size) landed near 9.6 px and the legend
  (Mermaid's 12 px) near 7.6 px, under `--fs-meta` and the 11 px chart floor. `engineInitConfig` now draws a
  360-unit plot in 50-unit margins (460 total, about 1:1), and the legend inherits the voice size like the axis
  names. Measured on the demo deck: both print about 14.5 px on the slide.
- **The grid was a categorical fill.** `.radarGraticule` filled each ring with `--cat-1-pale` at 0.25; the rings
  nest, so the tint compounded, and on dark `-pale` is the jewel tier: a brown disc behind the series. A grid is
  not a category: rings only now, in the diagram stroke at 0.35.
- **Both series outlined in near-white on dark.** The curve stroke read `-edge`. It reads `--cat-N-vivid` now, so
  area, outline and legend swatch are one color per series (light unchanged: the vivid light arm is the mark).

This one moves light mode on radar slides (rings, type size), by design.

## 5. Gates

- `lib/theme/contract.js` adds `--on-cat-vivid` on `--cat-N-vivid` at 4.5:1, every theme, both modes (worst
  4.60:1). Proven to fail: an ink of `#888888` on dark fails 24 theme faces at 1.30:1.
- `test/unit/palette/cat-vivid-fill.test.js` fails any stylesheet under `lib/` that sets `background`, or a
  `--*-fill` / `--*-bg` variable, straight from `--cat-N-edge`; holds the Mermaid xychart map, the radar areas and
  their swatches to the vivid tier; and requires a `--print-` twin for every vivid token. Proven to fail on the
  pre-fix `list-steps` rules.
- `test/unit/palette/diagram-ink-contrast.test.js` now judges the xychart value label against every plot series
  it can land on, read from the joined palette, instead of `cScale0` standing in for the first series.
- **Not added, for the owner:** a 3:1 row for `--cat-N-vivid` against the slide (the decision card's bottom rule
  now paints in it). It clears 3:1 on every non-a11y theme in both modes (worst 3.25:1, concrete light). On
  the a11y dark face it measures exactly the frozen `-edge` misses (followups.d/3655), so adding it means
  freezing 45 twin lines in the fenced baseline. That is the owner's call.
