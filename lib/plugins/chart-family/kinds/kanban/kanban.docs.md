# kanban

> Kanban board — columns of cards by stage.

**Function** progression · **Form** timeline · **Substance** series

**Drawn with** `html` — Columns and cards are HTML/CSS boxes. A board is a set of text cards in named columns with no geometry to draw, and HTML gives it real text selection, wrapping and reflow that an SVG rewrite would have to reimplement badly.

**Tags** `swimlane` · `workflow` · `status` · `agile` · `ownership`

Use for status snapshots: what's in each lane (todo/doing/done or similar). Each column is a stage; each card is a work item. By default the board is a calm grid of neutral cards and spends color only on STATUS, so a flagged card is the focal point; opt into `keyline` (color-code cards by category) or `tinted` (color-code columns by stage) when color coding earns its keep.

## Agent contract

**Capacity** ~3 items (crowds past 5, overflows past 6) — past that, split across slides. Past five lanes the cards compress.

**Density** aim ~8 words per item; past ~14 it reads as a wall of text — a terse card title.

**By venue** (`venue:`, ~19 words each) it holds laptop ~4 · huddle ~3 · conference ~3 · hall ~2 items. At ~15 words each: 5 · 4 · 4 · 3. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading. |
| `lanes` | a list | yes | Three levels. Outer li = column header as plain text (e.g. Backlog). Each inner li = a card: title then a trailing inline-code size badge (S/M/L/XL; other codes are left in the title). Each card may carry its own nested bullet = a categorical lane label, optionally with a trailing status pill, e.g. - platform `at-risk`. A column titled Done / Completed / Shipped / Closed dims its cards. Status vocabulary matches the shared chart set (on-track / done / live / at-risk / warn / blocked / fail / deferred / pilot / decision). |
| `cards` | a list nested 1 level under an item | no | The cards in a lane, one per line, with an optional size tag in inline code. |
| `card-tags` | a list nested 2 levels under an item | no | A card's tag line under it: its workstream, and a status such as `at-risk` in inline code. |

### Variant decision rule

- **default (no modifier).** Color is spent on status — a flagged card's surface and border tint to its status, and the Done column dims — while unflagged cards and other columns stay neutral. `keyline`/`tinted` move status color OFF the card surface and onto the chip/column instead, keeping cards themselves neutral regardless of status.
- **`keyline`.** Cards should be color-coded by CATEGORY (their nested lane label) via a hairline, not by column.
- **`tinted`.** Each COLUMN/stage itself should carry a colored wash, making the board's stage structure the first thing the eye reads.

### Common mistakes

- **Naming a column something other than Done/Completed/Shipped/Closed, expecting the finished-work dimming treatment anyway.** The dimmed treatment for completed work triggers off the COLUMN TITLE TEXT matching Done/Completed/Shipped/Closed exactly — a column named e.g. 'Finished' or 'Live' won't dim even if it functionally means the same thing.
- **Placing the status pill on the card's title line instead of its nested lane-label bullet.** Size badges (S/M/L/XL) trail the card TITLE; the status pill trails the nested lane-label bullet one level deeper (`- platform \`at-risk\``) — a status pill on the title line instead just becomes an unrecognized trailing code left in the title.
- **Reaching for `card-lift-off` to remove the card shadows.** A kanban card's shadow is INTRINSIC — the component is cards on a board, so the separation is part of its identity and is drawn directly rather than through the `--elevation-card` register that `card-lift-on`/`card-lift-off` switch. `<!-- @meta{layout=kanban, class=card-lift-off} -->` still shows card shadows. To flatten a board, use `keyline`, which rules the lanes apart with hairlines instead.

### Data shape

- On a narrow slide (under about 70 characters a line: every phone, story, 4:5 and square page) the lanes stack, each lane's name over its cards, and every card runs the full width at its natural height: its title, then its label and status on the row under it.

## When to use

- **Status snapshot by stage.** When the audience needs to see what is in each lane right now — backlog, in progress, review, done. The board reads as the current state of the work, not its history or schedule.
- **Mixed card density is informative.** Lanes that bulge or thin out tell the story — a fat 'in progress' column flags a WIP overload; an empty 'review' column flags a handoff stall. The visual imbalance is the signal.
- **Cards carry size and status meta.** Trailing inline-code badges (`S`/`M`/`L`/`XL`) sit in the title row; status pills (`at-risk`, `blocked`) push right on the meta row. The card stays scannable while the second channel of information rides along.

## When NOT to use

- **Schedule, not status.** If the question is when each task ships rather than where it sits today, reach for `gantt` (spans) or `roadmap` (phases). Kanban is a snapshot, not a timeline.
- **More than five lanes.** Past five columns the cards compress and the column headers crowd. Group adjacent stages or split into two boards (e.g. by team) instead.
- **Cards without meta.** A board of bare titles wastes the layout's affordances. Add at least a size badge and a lane label so the audience can scan workload and ownership at a glance.

## Authoring

```markdown
<!-- @meta{layout=kanban} -->

`Eyebrow · context`

## Board status today.

- Backlog
  - First card `S`
    - team-a
  - Second card `M`
    - team-b `at-risk`
- In progress
  - Third card `M`
    - team-a
- Done
  - Fourth card `S`
    - team-b
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Kanban heading.                        │
│                                         │
│  TODO         DOING        DONE         │
│  [card 1]     [card 4]     [card 7]     │
│  [card 2]     [card 5]     [card 8]     │
│  [card 3]     [card 6]                  │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `keyline` — keyline

Hairlines rule the lanes apart.

```markdown
<!-- @meta{layout=kanban, class=keyline} -->

`kanban keyline`

## keyline rules the lanes apart.

- Backlog
  - Ruled lanes `S`
- In progress
  - Same board `M`
- Done
  - New look `L`
```

### `tinted` — tinted

Each lane takes a colored wash.

```markdown
<!-- @meta{layout=kanban, class=tinted} -->

`kanban tinted`

## tinted colors each lane's wash.

- Backlog
  - Lane wash `S`
- In progress
  - Color coded `M`
- Done
  - Reads faster `L`
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`gantt`](../gantt/gantt.docs.md) — schedule of overlapping tasks across lanes, not current state
- [`roadmap`](../roadmap/roadmap.docs.md) — phased grid of deliverables across workstreams
- [`checklist`](../../../../components/inventory/checklist/checklist.docs.md) — single list of items with done/in-flight/planned states
- [`verdict-grid`](../../../../components/comparison/verdict-grid/verdict-grid.docs.md) — options scored against shared criteria, not stage-tracked

## Demo deck

See [kanban.gallery.light.pdf](./kanban.gallery.light.pdf) for rendered examples of every variant.
