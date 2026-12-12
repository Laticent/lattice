# heatmap

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> A numeric matrix read as intensity — where the value concentrates across two dimensions.

**Function** evidence · **Form** canvas · **Substance** series

**Drawn with** `svg` — One SVG because the grid is one scale: every cell's intensity is only readable against the same minimum and maximum, so the cells, the row names and the column heads have to be laid out and measured together. Split across two elements and a row name drifts from the row it names the moment the box changes shape.

**Tags** `metric` · `percentage` · `assessment` · `positioning`

Use when the question is 'where does this concentrate', not 'how do these compare'. Every row-by-column crossing carries a number, and one sequential ramp turns the whole grid into a shape a reader takes in at once — a retention cliff, a risk cluster, a quiet quarter.

## Agent contract

**By venue** no count budget. A chart scales its marks to the box instead of clipping, so no count marks where it stops fitting.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading — name what the grid shows ('Retention decays fastest in month two'), not the chart type. |
| `eyebrow` | a line of `inline code` | no | Optional kicker above the title — the dataset and its period. |
| `rows` | a table | yes | One table row per ROW of the matrix, leading with its label. The header row names the columns; a blank cell is a crossing nobody measured. |

### Common mistakes

- **Putting every value in one column.** A heatmap needs two dimensions. The header row names the columns and each body row leads with its label; one value column is a comparison, not a matrix, and renders nothing deliberately.
- **Padding a ragged matrix with zeros so every cell is filled.** Leave the cell blank. A zero states a measurement; an absent cell states that none was taken, and the chart paints the two differently.
- **Mixing units down a column — `62%` in one row and `0.62` in the next.** One measure, one unit, across the whole grid. The ramp is a single scale and cannot describe two.

### Data shape

- A markdown table: the header names the columns, each body row leads with its label.
- A blank cell is a crossing nobody measured, and paints as one. That is the normal case for a ragged matrix, not an authoring error.
- Up to 12 columns and 10 rows. Past that the cells stop carrying a readable value; consolidate a long tail rather than shrinking the grid.
- One unit across the whole matrix. The affix is read from the values and printed once in the description.
- **Numbers print all or none.** If any cell's number would not fit its cell, the grid prints none, so every cell reads the same way; the numbers stay in the chart's text description. A narrower format (fewer decimals, a unit in the subtitle) brings them back.
- **Values are binned into five tones, so near-equal cells share one.** The ramp is quantized rather than continuous — that is what lets the printed value keep AA contrast on every palette: each tone is a step of the theme's nine-step ramp (steps 1, 3, 5, 7 and 9) with the ink the theme measured on it. The bands are cut at the matrix's own quantiles, so a skewed table still uses the whole ramp, but tone is not linear in value: the number in the cell is exact, the tone is a band. If a reader has to tell two close values apart by color, the comparison belongs on an axis.
- **`diverging` colors a signed matrix around zero, on all nine steps of the theme's diverging ramp.** The larger of the highest value and the lowest value's distance from zero sets the reach; the span from minus the reach to plus the reach is cut into nine equal classes, not quantiles, because the claim is the distance from zero. A cell within a ninth of the reach of zero paints the neutral middle (`--div-5`), a negative value paints toward `--div-1`, a positive one toward `--div-9`, and a −3 and a +3 sit on mirrored steps. All-positive data uses only the middle and the positive half. With `scale`, the key names each step a cell uses by the values it holds, positive end first. A label set does not name diverging steps yet: its keys are the five sequential bands. An empty cell takes the diverging ramp's own "no data" fill (`--div-empty`), which the middle clears by 1.25:1, and keeps its dotted edge, so a cell at zero and a cell nobody measured never read alike. On a theme with no two hues (`a11y-achromatopsia`, a `--print` export) the diverging ramp is gray: lightness says how far from zero, the same on both sides, and the side is drawn as marks, a minus on every cell below zero and a plus on every cell above it, whole and clear of the cell's edges, in the theme's `--div-N-mark` ink, and grown with the venue so they keep their size from the back row. Marks go only on a grid that prints no numbers, because a printed number carries its own sign, and the key's swatches show each band's marks.
- The band key is OPT-IN. Add `scale` to the slide and the chart names each of the five ramp bands by the range of values that band actually holds. It sits beside the grid on a wide slide and under it on a squarer one, whichever leaves the grid larger.
- To name the bands yourself, write a label set in an inline-code span above the table: `[{1, Cold}, {3, Warm}, {5, Hot}]`. The KEY IS THE RAMP STEP, 1 through 5 — not a value from your data. Name only the steps that carry meaning; the rest keep their derived range.
- The ramp is cut at the matrix's own quantiles, so which step a value lands in depends on the whole matrix. If a step you named carries no cells, its label is dropped and the description says so — check the rendered key rather than assuming step 2 is 'the second-smallest value'.
- To point at one cell, add a callout with the callout plugin: a paragraph holding `@callout{{Onboarding change, row="Feb 2026", col=M2}}` in inline code under the table. `row=` and `col=` name the cell by its labels as the chart prints them; the short form `for=` takes its index counted row by row from 0 (`for=14`) or `Row/Column` (`for=Feb 2026/M2`). The label sits in a lane to the right of the grid or in a column under it, whichever leaves the grid larger at the slide's shape, and a marker ties it to its cell: the cell is ringed and carries a marker, and the same marker leads the label. A marker is one of six shapes (circle, square, triangle, diamond, hexagon, star) in a color, one shape per callout, with its number inside when the cell has room; on a grid whose values fill their cells the shape goes alone. No line crosses the grid, and a marker goes only where it covers no printed number or name: whole inside the cell's top-left corner, or as a badge just outside it, the same place and size for every marker on the chart. The pill's words pick the marker (`{…, tag, c4}` is a square in `c4`); it is sized from the cell and never larger than its copy in the lane. A callout row is styled like a key row: its marker is the key's swatch size, and its words take the key's typeface, weight and size. At most six callouts draw on one chart; the rest are listed as not drawn and `lattice lint` warns. `detail="…"` joins the cell's card and the speaker note. Several callouts go in a list, `@callout{[{A, for=…}, {B, for=…}]}`. A lane beside the grid takes at most a quarter of the figure's width; a column under it takes none. `callout: off` in the front matter (or `no-callout` on the slide) hides callouts; `with-callout` brings a slide's back. A pre-split `@legend{…}` span still draws. Contract: `lib/plugins/callout/callout.docs.md`.
- A cell, a column and a row can carry a description, written `{> prose}` in a code span. After a cell's value it describes the cell — `| Jan | 100 | 62 `{> dipped after onboarding}` |` — and shows on hover on the live surfaces, folds into the slide's speaker note for print, and never changes the value. A description on an empty cell is kept, and the cell stays unmeasured. In a header cell it describes the column (`M1 `{> the second month}``), and a column whose header is only `` `{>}` `` holds one plain-text description per row; that column is no data column and is taken out before the 12-column cap. Column and row descriptions are spoken and joined to the chart's text description. The prose runs to the first `}` (a comma, `=` or quote in it is prose; write `\}` for a brace); a `|` in it must be written `\|` in a table. The older `note=dipped` annotation still reads and is rewritten with the other old spellings in phase 4.

## When to use

- **Two dimensions, one measure.** A number exists at every crossing of two categorical axes — cohort by month, region by quarter, hour by weekday — and the finding is a PATTERN across the grid rather than any single value.
- **The shape is the story.** You want the reader to see a cliff, a diagonal or a cluster before they read a single number. Intensity carries that pre-attentively; a table of the same numbers does not.
- **A ragged matrix is honest.** Newer cohorts genuinely have no month-six value yet. A heatmap paints those crossings as unmeasured rather than as zero, so the gap is visible instead of being read as a collapse.

## When NOT to use

- **One row of numbers.** A single series is not a matrix — it is a comparison, and a reader judges length far more precisely than intensity. Use `bar`. The kernel declines a one-column table for this reason rather than painting a single strip.
- **Qualitative cells.** If the cells are verbs, owners or statuses rather than numbers, the ramp has nothing to encode. Use `matrix-grid`, whose cells are tagged at parse time.
- **Precise comparison.** Asking a reader which of two similar cells is larger spends the one thing intensity is bad at, and the five-tone binning above makes it stricter: two cells in the same band are the same color by design. If the comparison has to be exact, the value belongs on an axis — `bar` or `line`.
- **Geography.** A value per country or region belongs on the `map` choropleth, which shares this ramp but places the cells where the reader expects them.

## Authoring

```markdown
<!-- @meta{heatmap} -->

## Where it concentrates.

|  | Col A | Col B |
| --- | --: | --: |
| First row | 12 | 34 |
| Second row | 21 | 43 |
```

## Variants (component-specific)

### `scale`

Renders the band key beside the grid, naming each ramp step by the range of values it covers — reach for it when a reader has to know why two cells share a tone.

```markdown
<!-- @meta{heatmap, class=scale} -->

`Retention · 2026 cohorts`

## The chart names its own bands.

|  | M0 | M1 | M2 | M3 |
| --- | --: | --: | --: | --: |
| Jan 2026 | 100 | 62 | 48 | 44 |
| Feb 2026 | 100 | 58 | 44 | 41 |
| Mar 2026 | 100 | 71 | 59 | 55 |
| Apr 2026 | 100 | 69 | 57 |  |
```

### `diverging`

Colors a SIGNED matrix by sign around zero on the theme's diverging ramp — below zero one hue, above it the other, near zero the neutral middle; reach for it when the cells are a change or a variance and the question is which way each one moved.

```markdown
<!-- @meta{heatmap, class=diverging scale} -->

`Net revenue retention · change vs last year, points`

## Retention fell in the mid-market and rose at the top.

|  | Q1 | Q2 | Q3 | Q4 |
| --- | --: | --: | --: | --: |
| Enterprise | +4.1 | +5.2 | +6.0 | +6.8 |
| Mid-market | -1.2 | -3.4 | -5.1 | -6.3 |
| SMB | +0.4 | -0.6 | +1.8 | +2.2 |
| Public sector | +2.5 | +0.3 | -0.2 | +3.1 |
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`matrix-grid`](./matrix-grid.md) — the cells are qualitative — a verb, an owner, a status — rather than a number
- [`map`](./map.md) — the two dimensions are geographic; same ramp, spatial placement
- [`bar`](./bar.md) — one dimension, and the comparison has to be exact
- [`quadrant`](./quadrant.md) — two CONTINUOUS axes with items placed on them, rather than two categorical axes with a value at each crossing

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/chart/heatmap>
