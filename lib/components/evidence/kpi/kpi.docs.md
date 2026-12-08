# kpi

> Executive KPI system — one base, five layout modifiers.

**Function** evidence · **Form** ledger · **Substance** structure

**Tags** `dashboard` · `scorecard` · `metric` · `okr`

Use for KPI dashboards with status framing — current value, target, trend, attention-needed. Bare `kpi` resolves to the briefing layout; the five modifiers tune the visual emphasis for different audiences (ops, compliance, investor, headline).

## Agent contract

**Capacity** ~3 items at a wide @size (over 4 overflows) — past that, stats / split across slides. A 4th metric needs one pill on each row beside the hero and a one-line title.

**Density** aim ~8 words per item; past ~14 it reads as a wall of text — a metric label, not a sentence.

**By venue** (`venue:`, ~8 words each) it holds laptop ~3 · huddle ~3 · conference ~3 · hall ~2 items. At ~6 words each: 3 · 3 · 3 · 2. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the KPI group. |
| `eyebrow` | a line of `inline code` | no | Optional inline-code eyebrow above the heading, set in the eyebrow voice: the heading face's italic, as written (e.g. `Financial · Q4 2026`). Authored as an inline-code paragraph, not a heading, so it stays lint-safe (no heading-order violation). |
| `kpis` | a list | yes | One li per KPI, written as a list (`1.` or `-`; the list contract renders both the same). The lead is the metric value (the big number) — it renders in display type automatically (no `**…**` needed); follow it with nested bullets for the metric name, target/trend, and status pills. The value still renders big with no nested bullets, but the tile has no metric-name label under it — always nest at least one. |
| `details` | a list nested 1 level under an item | no | The KPI's label and its detail lines, nested under the value. `-` or `1.` read the same here: the layout styles them as its caption rows. |

### Variant decision rule

- **default (no modifier).** Board or investor reviews — the briefing default: one hero metric left, three hairline supports right.
- **`attention`.** One metric is off-plan and needs to visually stand out — flags the hero tile in warn color rather than treating every metric equally.
- **`ops`.** SRE/SLO reviews — a 2×2 grid of equally-weighted metrics against service-level targets.
- **`compliance`.** Auditor or regulator packs — a vertical list with a source/citation footer, framed for legal review.
- **`trajectory`.** Investor or period-over-period stories — four cards emphasizing the delta (up/down), not just the current value.
- **`lead`.** A single hero metric with supporting body copy — monumentalizes one number rather than balancing several equally.

### Common mistakes

- **A KPI's lead value has no nested bullets beneath it, e.g. a bare `1. $2.4B` with nothing indented under it.** A bare value still renders as the big display number (the slot-label lift labels every top-level `li` lead regardless of nested content) — but with no nested bullet there's no metric-name label under it, so the number reads without context. Nest at least the metric-name bullet beneath each value.
- **Eyebrow paragraph placed after the heading instead of before it, or written as plain/bold text instead of inline code.** The eyebrow is the section's first child — an inline-code-only paragraph before the `## heading` — keep it first and backtick-wrapped, or it won't get the eyebrow treatment.

## When to use

- **Status framing matters as much as the number.** Reach for kpi when the audience needs value, target, trend, AND status indicator together. For ungoverned metric rows use stats; for a single hero number use big-number.
- **Pick the modifier from the audience.** Board / investor reviews use the bare briefing default. SRE / SLO reviews use `ops`. Auditor / regulator packs use `compliance`. Year-over-year growth stories use `trajectory`. A single hero metric with body copy uses `lead`.
- **One contract across all five.** Every modifier reads the same `` `eyebrow` `` / `## headline` / `1. value` / nested bullets / status pills authoring contract. Switching modifiers should never require rewriting the prose.

## When NOT to use

- **Decorative pills without status semantics.** The pills read as status, not freeform tags. Status color is assigned by each KPI's row position within the modifier — the engine never reads the pill text — so reserve them for the status vocabulary the position implies (`On plan`, `At risk`, `Breaching`, `Compliant`, `Remediating`). Arbitrary labels land a color that has nothing to do with the words. `lattice lint` warns when a pill's words contradict its row's color (`kpi-pill-status-row`).
- **A fifth metric — or a fourth that is not terse.** Three is the allowance at a wide @size; a fourth fits when each row beside the hero keeps one status pill and the title holds one line (an eyebrow fits; `lattice lint` warns on a second pill, `kpi-fourth-metric-pills`). A fifth fits at no label length: the export clips it and names the page. Split across slides, or use `stats`, which drops the targets and pills and holds more rows.
- **Reaching for attention or lead to carry a fifth metric.** `attention` highlights the metric that needs the room; `lead` monumentalizes one number. Both spend most of the stage on a single tile, so past four the hierarchy they exist to create collapses — split into two slides rather than crowding the hero.
- **No targets, no trends.** If the KPIs carry only current values, the slide is a stats row, not a kpi dashboard. Use stats and reclaim the room.

## Authoring

```markdown
<!-- @meta{kpi} -->

## Revenue ahead of plan; margin and cash both expanded.

1. $2.4B
   - Total revenue
   - target $2.2B · +9% `{On plan}`
2. 42%
   - Gross margin
   - +2pp QoQ `{On plan}`
3. $1.1B
   - Cash & equivalents
   - +$180M QoQ `{On plan}`
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  ┌────────────┐  SUPPORTING KPIS        │
│  │ $2.4B      │  42%  margin     ✓      │
│  │ hero       │  $1.1B cash      ✓      │
│  │ metric     │  +18% YoY        ✓      │
│  └────────────┘                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `attention` — attention

Flags the tile that misses.

```markdown
<!-- @meta{kpi, class=attention} -->

## attention flags the tile that misses.

1. 1
   - tile flagged
   - the miss `{Attention}`
2. 3
   - tiles steady
   - for context `{On plan}`
3. 0
   - alarms hidden
   - honesty `{Board}`
4. 4
   - tiles total
   - the row `{On plan}`
```

### `ops` — ops

Reads the tiles against SLOs.

```markdown
<!-- @meta{kpi, class=ops} -->

`kpi ops`

## ops reads the tiles against SLOs.

1. 99.9%
   - the SLO frame
   - target line `{SLO}`
2. 4
   - tiles per row
   - unchanged `{On plan}`
3. 1
   - breach shown
   - never hidden `{Ops}`
4. 30d
   - the window
   - rolling `{SLO}`
```

### `compliance` — compliance

Tallies findings per framework.

```markdown
<!-- @meta{kpi, class=compliance} -->

`kpi compliance`

## compliance tallies findings per framework.

1. 0
   - open findings
   - the goal `{Clean}`
2. 4
   - frameworks tracked
   - one row `{Audit}`
3. 1
   - in remediation
   - dated `{Watch}`
```

### `trajectory` — trajectory

Pairs each tile with its delta.

```markdown
<!-- @meta{kpi, class=trajectory} -->

`kpi trajectory`

## trajectory pairs each tile with its delta.

1. +9%
   - the delta leads
   - vs plan `{Up}`
2. 4
   - tiles still rule
   - per row `{On plan}`
3. −2
   - down is shown
   - not spun `{Honest}`
```

### `lead` — lead

One tile earns double width.

```markdown
<!-- @meta{kpi, class=lead} -->

## lead gives one tile double width.

1. 1
   - tile promoted
   - the headline `{Lead}`
2. 2
   - support tiles
   - beside it `{On plan}`
3. 0
   - competing heroes
   - one only `{Rule}`
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`stats`](../../evidence/stats/stats.docs.md) — metric row without targets or status pills
- [`big-number`](../../statement/big-number/big-number.docs.md) — a single number is the whole argument
- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — one KPI with a paragraph of supporting prose
- [`progress`](../../../plugins/chart-family/kinds/progress/progress.docs.md) — completion percentages across parallel workstreams
- [`timeline-list`](../../../plugins/chart-family/kinds/timeline-list/timeline-list.docs.md) — milestones in time, not metrics at a moment

## Demo deck

See [kpi.gallery.light.pdf](./kpi.gallery.light.pdf) for rendered examples of every variant.
