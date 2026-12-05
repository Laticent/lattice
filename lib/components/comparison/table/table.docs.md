# table

> The table component — a GFM pipe table with a row capacity, autosplit, and the portrait card reshape.

**Function** comparison · **Form** ledger · **Substance** prose

**Tags** `tradeoff` · `ranking` · `assessment` · `reference`

Use when the table IS the slide. A plain markdown table on any slide already gets the house treatment; reach for this when the rows need a capacity budget, autosplit, focus axes, or the portrait reshape.

## Agent contract

**Capacity** ~4 rows (crowds past 6, overflows past 8) — past that, split across slides. The table density crowds past six rows.

**Density** aim ~12 words per row; past ~18 it reads as a wall of text — a few words per cell.

**By venue** (`venue:`, ~12 words each) it holds laptop ~8 · huddle ~8 · conference ~7 · hall ~3 rows. At ~6 words each: 8 · 8 · 7 · 6. No venue goes past the Capacity max of 8, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing what the table shows. |
| `table` | a table or an inline `<table>` | yes | Markdown table with a header row and 2+ data rows. Column alignment is markdown's own (`:---`, `:---:`, `---:`). |

### Common mistakes

- **Writing a vague or duplicate first column, assuming it's just another data column.** When the table overflows a narrow box, the Fit Ladder reshapes it into row-cards (column headers become in-card labels) instead of clipping — the FIRST column becomes each card's title in that reshape, so it needs to be a genuinely identifying label per row. This happens automatically and needs no opt-in.
- **Expecting the first column's `**bold**` to show when the column is already emphasized as a row label.** The row-label emphasis sets the same weight and ink `**bold**` would, so bolding inside it is a no-op. `no-row-label` turns the emphasis off and hands the column back to you.
- **Hand-building cards or a second table for narrow screens.** A table that runs out of width already changes shape on its own: a record list becomes one card per row, a two-column table puts each label above its value, a quarterly or cross-tab table splits into blocks that repeat its row labels, an option table becomes one block per option, and a ranked list or a schedule becomes two-line rows. It switches only where the table genuinely breaks (a narrow pane, a portrait canvas, a phone), never on a full-width or half-pane 16:9 slide. Overrule a wrong guess with `table-cards`, `table-pairs`, `table-lists` (one block per column, for independent lists) or `no-table-reflow`; a slide's modifier reaches its panes, and a pane marker can name its own.
- **Reaching for a CSS override to make a short table fill the slide.** `table-fill` is the switch — it grows the table AND centers each cell in its band. The default hugs the rows and centers the block, so a three-row table reads as three rows rather than three rows stretched over a screen. The centering is `safe`: a table too long for its slide or pane keeps its header row at the top and clips at the bottom, never at both ends.

## When to use

- **The table IS the slide.** A plain markdown table on any slide already gets the house treatment — same type, rails, hairlines and zebra. Reach for `table` when the rows need what only a component can declare: a capacity budget, autosplit, the portrait card reshape, and the `row`/`col`/`cell` focus axes.
- **Three or more columns, or four or more rows.** `compare-prose` maxes out at two options with prose bodies. A table scales past that, as long as the cells stay short.
- **Cells are short phrases.** Each cell is a value, a phrase, or a state marker — not a paragraph. If the cells need sentences, use `verdict-grid` or `cards-stack`.
- **Stable column meaning.** Every row reads the same way across columns. Mixing column meanings row-to-row breaks the table's scannability.

## When NOT to use

- **Cells full of prose.** Long sentences in a cell wrap awkwardly and force the column wider. Move to `verdict-grid` for criteria with body text, or `cards-stack` for full prose rows.
- **More than 6 rows.** Past 6 rows the table crowds the slide. Split across two slides or summarize the rows that don't differentiate.
- **A table that only supports the prose around it.** Then it does not need this class at all — write the pipe table on a `content` or un-classed slide and the universal treatment styles it. The component is for a table that owns the slide.
- **Reaching for it when a specialist fits better.** Mostly pass/fail badges is `obligation-matrix` or `verdict-grid`; term/definition pairs are `glossary`; a dated plan is `roadmap`.

## Authoring

```markdown
<!-- @meta{layout=table} -->

## Heading framing the comparison.

| Criterion | Option A | Option B | Option C |
| --- | --- | --- | --- |
| First criterion | Value | Value | Value |
| Second criterion | Value | Value | Value |
| Third criterion | Value | Value | Value |
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  LABEL                                  │
│  Here are the numbers side by side.     │
│                                         │
│  ┌───────────┬───────────┬───────────┐  │
│  │           │ Option A  │ Option B  │  │
│  ├───────────┼───────────┼───────────┤  │
│  │ Row 1     │ ✓         │ ✕         │  │
│  │ Row 2     │ ✕         │ ✓         │  │
│  │ Row 3     │ ✓         │ ✓         │  │
│  │ Row 4     │ ⚠         │ ✓         │  │
│  └───────────┴───────────┴───────────┘  │
│  Footnote text for scope caveats.       │
│  footer                          11/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`compare-prose`](../../comparison/compare-prose/compare-prose.docs.md) — exactly two options with prose bodies
- [`verdict-grid`](../../comparison/verdict-grid/verdict-grid.docs.md) — options scored against criteria with pass/partial/fail badges
- [`obligation-matrix`](../../legal/obligation-matrix/obligation-matrix.docs.md) — many regimes compared against shared obligations
- [`cards-stack`](../../inventory/cards-stack/cards-stack.docs.md) — each row needs full-prose breathing room rather than a tabular cell

## Demo deck

See [table.gallery.light.pdf](./table.gallery.light.pdf) for rendered examples of every variant.
