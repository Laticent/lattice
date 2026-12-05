# stats

> Row of 3–5 stat tiles, each with a big number and a label.

**Function** evidence · **Form** stack · **Substance** structure

**Tags** `dashboard` · `metric` · `percentage`

Use for at-a-glance metric rows — quarterly results, headline KPIs. Each tile reads as Big Number + caption.

## Agent contract

**Capacity** ~4 items (crowds past 5, overflows past 6) — past that, kpi / split across slides. The row compresses and numbers shrink past five tiles.

**Density** aim ~8 words per item; past ~14 it reads as a wall of text — a metric label, not a sentence.

**By venue** (`venue:`, ~8 words each) it holds laptop ~6 · huddle ~6 · conference ~4 · hall ~3 items. At ~6 words each: 6 · 6 · 6 · 3. No venue goes past the Capacity max of 6, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing the metrics. |
| `subtitle` | a line of `inline code` | no | Optional inline-code paragraph (eyebrow before the h2, or caption after it). Styled by the generic `> p`/`> em` rule, not a dedicated `p > code` rule. |
| `tiles` | a list | yes | One li per stat tile, written as a list (`1.` or `-`; the list contract renders both the same). The lead is the number (it renders in display type automatically — no `**…**` needed); the caption is a nested bullet beneath it:     1. 73%        - faster close The number still renders big with no nested caption, but the tile has no label under it — always nest a caption. |
| `caption` | a list nested 1 level under an item | no | The tile's caption, nested under the number. `-` or `1.` read the same here. |

### Common mistakes

- **A stat's number has no nested caption bullet beneath it.** A bare number still renders as the tile's big display number (the lead auto-bolds and is styled hero-sized regardless of nested content) — but with no nested caption there's no label under it. Nest a bullet directly beneath each number for its caption.
- **Writing the subtitle/eyebrow line as plain text instead of inline code.** Stats' subtitle DOES change styling depending on backtick-wrapping: a backtick-wrapped, code-only paragraph adjacent to the heading gets lifted into the masthead and picked up by the shared eyebrow/subtitle rule (secondary color, message size); plain unwrapped text instead stays in the body and matches stats' own generic paragraph rule (label color, body size) — a visibly different color and size. Wrap it in backticks for the masthead treatment.
- **Expecting a closing paragraph to stay a plain line inside the row.** The last paragraph after the stats is the slide's below-note (the coda), centered under the row with the headline; a `> …` before it is the Key Insight panel. Write one of each at most.

## When to use

- **Three to five headline metrics.** Quarterly results, pilot outcomes, year-end summary — anywhere a small set of independent numbers tells the story together. Each tile reads as a `big-number` in miniature.
- **Numbers are the headline.** Lead with the number, follow with a one-line caption. The tile is for the metric and a label, not for explanation; if the caption wants a sentence, use `kpi` or `split-panel metric` instead.
- **Independent metrics, not parts of a whole.** Stats rows are for headline KPIs that don't sum to anything — close rate, recall rate, dollars saved, days cut. For part-to-whole breakdowns reach for `piechart`.

## When NOT to use

- **Six or more tiles.** Past five tiles the row compresses and the numbers shrink below boardroom legibility. Split into two rows or move to `kpi` where the dashboard grid gives each metric its own card.
- **Tiles with no number.** If a tile is mostly prose with a small number, the visual hierarchy inverts and the row reads as a list. Stats is for **bold-number + caption** — anything more belongs in `cards-grid`.
- **Status framing without pills.** If each metric needs a target, a trend, and a status indicator, you're authoring a dashboard, not a stats row. Move to `kpi`, which carries that vocabulary.

## Authoring

```markdown
<!-- @meta{layout=stats} -->

`Impact · Pilot Results`

## Six months of results across four product teams.

`Measured against pre-framework baseline, same teams, same market conditions.`

1. 73%
   - faster close
2. 4.2×
   - signal recall
3. $1.2M
   - prevented losses
4. −18d
   - avg cycle time
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│            Stats row heading            │
│                                         │
│    42×          87%          3.2k       │
│   growth      uptake        users       │
│                                         │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`big-number`](../../statement/big-number/big-number.docs.md) — one number is enough to carry the slide
- [`kpi`](../../evidence/kpi/kpi.docs.md) — metrics need targets, trends, and status pills
- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — one focal KPI with a paragraph of supporting prose
- [`piechart`](../../../plugins/chart-family/kinds/piechart/piechart.docs.md) — the numbers are parts of a whole, not independent
- [`progress`](../../../plugins/chart-family/kinds/progress/progress.docs.md) — the metrics are completion percentages across workstreams

## Demo deck

See [stats.gallery.light.pdf](./stats.gallery.light.pdf) for rendered examples of every variant.
