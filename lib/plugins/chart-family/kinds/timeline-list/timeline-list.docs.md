# timeline-list

> Date-stamped event list rendered as a horizontal spine — a dot per event with its date pill above and title, status pill, and body stacked below.

**Function** evidence · **Form** timeline · **Substance** series

**Drawn with** `html` — Entries stack as HTML rows against a CSS rule. The only geometry is the ordering, and document order already carries it; the bodies are paragraphs that need to wrap, so they stay HTML.

**Tags** `changelog` · `milestones` · `status` · `retrospective`

Use for milestone history or annotated timelines. Each event sits on a left-to-right spine: a dot with its date pill above it, then the title, an optional status pill, and a short body stacked beneath.

## Agent contract

**Density** aim ~16 words per item; past ~24 it reads as a wall of text — one stage in a sentence.

**By venue** (`venue:`, ~16 words each) it holds laptop ~7 · huddle ~6 · conference ~3 · hall ~3 items. At ~6 words each: 9 · 8 · 6 · 5. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing the timeline. |
| `events` | a list | yes | A list (`1.` or `-`; the timeline numbers itself). One li per event: a leading inline-code date pill, then the title, then an optional trailing inline-code status pill, then nested body bullets — e.g. 1. `2025 Q1` Framework approved `decision`. Status vocabulary — the shared CHART_STATUS ten: on-track / done / live / at-risk / warn / blocked / fail / pilot / decision / deferred. Case is ignored (`AT-RISK` colors as `at-risk` does) but spacing is not: write the word hyphenated. |
| `body` | a list nested 1 level under an item | no | One nested `-` line under an event: what changed there. |

### Common mistakes

- **Writing the date as a trailing chip after the title instead of a leading chip before it.** Unlike most other chart components (where value/status chips trail the label), timeline-list's date pill LEADS the line — `` `2025 Q1` `` then the title — a date placed after the title is treated as a stray status-shaped chip instead of the event's date anchor.

## When to use

- **Milestones in time.** Project history, regulatory deadlines, deployment phases, incident post-mortems — anywhere the sequence is in calendar time and each entry needs a date, a verdict, and a sentence of body. The date pill anchors the spine.
- **Annotated, not just chronological.** Reach for timeline-list when each milestone needs a status read (`decision`, `live`, `at-risk`, `done`) AND a sentence of context. For a plain ordered list use `list-steps`; for time-bound bars use `gantt`.
- **Four to seven entries.** Below four the spine looks empty; past seven the body bullets compress. Trim the long tail or split the timeline by phase — a 'past' deck and a 'next' deck both read better than a twelve-item spine.

## When NOT to use

- **Date-less steps.** No calendar dates? You have a sequence, not a timeline. Use `list-steps` for an ordered list or `journey` for stage-by-stage progress.
- **Date-range bars.** If each milestone needs a start and end on a shared axis, it's a Gantt chart. Use `gantt` — bar geometry conveys the durations a pill cannot.
- **Status pills as decoration.** A status pill is a verdict; only the shared ten count. Anything else draws one in the info color, and reads as deliberate.

## Authoring

```markdown
<!-- @meta{layout=timeline-list} -->

`Eyebrow · context`

## How it unfolded.

1. `2024 Q3` First milestone
   - One-sentence description of what shipped.
2. `2025 Q1` Second milestone `decision`
   - One-sentence description.
3. `2025 Q3` Third milestone `live`
   - One-sentence description.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│        Dated milestones heading         │
│                                         │
│          ●─────────●─────────●          │
│      2024-01    2024-03    2024-05      │
│    Event one  Event two  Event three    │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`regulatory-update`](../../../../components/legal/regulatory-update/regulatory-update.docs.md) — the dated entries are regulatory changes and every row carries a citation
- [`gantt`](../gantt/gantt.docs.md) — milestones occupy date ranges, not single moments
- [`list-steps`](../../../../components/progression/list-steps/list-steps.docs.md) — the sequence has no dates, just an order
- [`journey`](../journey/journey.docs.md) — stage-by-stage progress without calendar dates
- [`roadmap`](../roadmap/roadmap.docs.md) — the timeline is forward-looking and bucketed by horizon
- [`progress`](../progress/progress.docs.md) — the events are parallel workstreams with completion percentages

## Demo deck

See [timeline-list.gallery.light.pdf](./timeline-list.gallery.light.pdf) for rendered examples of every variant.
