---
marp: true
palette: indaco
pagination: true
header: "Lattice · chart axis grammar"
terms:
  SMB: { expansion: small and mid-sized business }
---

<!-- @meta{layout=title, class=silent} -->

# One grammar for an axis. Position says what it means.

`Chart axes · matrix-grid · scatter · quadrant · gantt`

Four components named their axes four different ways — by counting code spans,
by an arrow glyph, by a keyword prefix. They now share one bracketed list, and
where you put it is what tells the engine whether it names the axes or renames
the key.

---

<!-- @meta{layout=matrix-grid, footer=Above the grid · the list names the axes} -->


`[Wider reach, Deeper cognition]`

## The axis line sits above the chart.

First member names the column axis, second the row axis. Arrows are drawn, not
typed.

| Verb       | Self       | Team       | Org       |
| ---------- | :--------: | :--------: | :-------: |
| Create     | [ ]        | [-]        | [x] Staff |
| Apply      | [-]        | [x] Senior | [-]       |
| Remember   | [x] Junior | [-]        | [ ]       |

---

<!-- @meta{layout=matrix-grid, footer="Both slots · same shape, different authority"} -->


`[Wider market, Deeper product]`

## The same shape below the grid renames the key.

Nothing about the two spans distinguishes them. Only where they sit.

| Segment    | Direct     | Partner    | Self-serve |
| ---------- | :--------: | :--------: | :--------: |
| Enterprise | [x] Core   | [-]        | [ ]        |
| Mid-market | [-]        | [x] Core   | [-]        |
| SMB        | [ ]        | [-]        | [x] Core   |

`[{[-], within reach}, {[ ], out of band}]`

---

<!-- @meta{layout=scatter, footer="scatter · two members, x then y"} -->


`[Annual cost, Teams adopting]`

## The same line reads on a scatter.

- Atlas `{$420k, 18%}`
- Borealis `{$310k, 24%}`
- Cardinal `{$180k, 52%}`
- Dovetail `{$95k, 61%}`
- Everline `{$240k, 31%}`
- Fathom `{$60k, 74%}`

---

<!-- @meta{layout=scatter, class=bubble, footer=scatter bubble · a third member names the size measure} -->


`[Annual cost, Teams adopting, Seats]`

## A third member sizes the dot.

- Atlas `{$420k, 18%, size=1200}`
- Borealis `{$310k, 24%, size=800}`
- Cardinal `{$180k, 52%, size=2400}`
- Dovetail `{$95k, 61%, size=3100}`
- Everline `{$240k, 31%, size=600}`

---

<!-- @meta{layout=scatter, footer="Quotes protect a comma, so this is two axes and not three"} -->


`["Cost, excluding tax", "Teams adopting"]`

## Quotes are optional, and they are not decoration.

Unquoted, every comma splits. Quoted, a comma is part of the name.

- Atlas `{$420k, 18%}`
- Borealis `{$310k, 24%}`
- Cardinal `{$180k, 52%}`
- Dovetail `{$95k, 61%}`

---

<!-- @meta{layout=quadrant, class=threshold, footer="quadrant · name, domain and threshold, one member per axis"} -->


`Portfolio review · FY26`

`[{Effort, 0..10, 6}, {Reach, 0..100, 60}]`

## Each threshold sits in the axis it cuts.

The eyebrow above is not a list, so it stays an eyebrow; the list below it
sets both domains and draws both cutoff lines.

- Strategic Bets
  - Scoring model v2 `{3, 70}`
  - Per-team calibration `{5, 85}`
- Quick Wins
  - Weekly signal brief `{8, 80}`
- Defer
  - Vendor scoping `{2, 30}`
- Time Sinks
  - Custom audit log UI `{7, 18}`

---

<!-- @meta{layout=gantt, footer="gantt · the keyword pills, kept · order-independent"} -->


`[{Timeline, 2026 Q1 .. 2026 Q4, today=Q3}]`

## Gantt keeps its pills, and they still work.

- Platform
  - Discovery `Q1..Q1` `done`
  - Build `Q2..Q3` `live`
  - Launch `Q4` `milestone`
- Go-to-market
  - Pricing study `Q1..Q2` `done`
  - Pilot accounts `Q3..Q4` `at-risk`

---

<!-- @meta{layout=gantt, footer=gantt · the same axis as one bracketed list · the identical chart} -->


`[{Timeline, 2026 Q1..2026 Q4, today=Q3}]`

## The bracketed form draws the identical chart.

- Platform
  - Discovery `Q1..Q1` `done`
  - Build `Q2..Q3` `live`
  - Launch `Q4` `milestone`
- Go-to-market
  - Pricing study `Q1..Q2` `done`
  - Pilot accounts `Q3..Q4` `at-risk`

---

<!-- @meta{layout=content, footer=What it replaced} -->


## Four grammars, one list.

- matrix-grid and scatter
  - Counted code spans — two meant an axis, one meant an eyebrow. A label set
    was forbidden from being two spans as a result.
- quadrant
  - An arrow glyph, needing a carve-out in the typed-glyph gate, and a
    detached `targets` suffix read by counting positions. The carve-out is gone.
- gantt
  - Keyword-tagged pills, and already the closest to right — it ships the `..`
    range this grammar adopts. The pills stay; the list works beside them.
