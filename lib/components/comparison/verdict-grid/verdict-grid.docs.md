# verdict-grid

> Options scored against criteria as a verdict matrix.

**Function** comparison · **Form** grid · **Substance** structure

**Tags** `scorecard` · `ranking` · `prioritize` · `assessment`

Use to evaluate 2–4 options against the same set of criteria, with a check per criterion. Each card represents one option; each criterion is a check in a pill.

## Agent contract

**Capacity** ~3 items (crowds past 4, overflows past 5) — past that, table / split across slides. The cards crowd and the criteria pills lose legibility past four; a split run spotlights ONE option per page and carries a derived “Option N of M · comparing …” signal so the atomized tiers still read as a compared set (§0b connected members).

**Density** aim ~12 words per item; past ~18 it reads as a wall of text — a verdict card is a label plus its criteria, not prose.

**By venue** (`venue:`, ~12 words each) it holds laptop ~5 · huddle ~4 · conference ~4 · hall ~3 items. At ~6 words each: 5 · 5 · 5 · 4. No venue goes past the Capacity max of 5, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the choice. |
| `options` | a list | yes | One outer li per option, lead with the option name (`- Option name`). Then one inner li per criterion, each led by a state marker ([x]/[-]/[!]/[?]/[ ]/[/]) followed by a label of AT MOST TWO WORDS; the check and the label are drawn as one pill. Criteria are shared across every option, in the same order. The last option renders as the focal verdict. |
| `rationale` | a list nested 1 level under an item | yes | REQUIRED. The final inner li of every option carries NO state marker — one short prose line giving the verdict for that option. This content line is what fills the card; omit it and the card renders empty below the criteria. |

### Common mistakes

- **Writing `[ ]` for a criterion that was assessed and NOT met.** `[ ]` is the open ring — "not assessed yet" — in every layout, verdict-grid included. A criterion that was assessed and failed is `[!]`, the red cross; one that does not apply to this option is `[/]`; a partial pass is `[-]`. The marker is the answer, and it means the same on every slide of the deck.
- **Putting the recommended option first instead of last.** The focal-verdict treatment is applied to the LAST option card, not whichever one the author considers the pick — order the option you want to recommend so it's written last.

## When to use

- **Two to four options.** Each card is one option; the grid keeps two cards per row. Past four options the cards crowd and the criteria pills lose legibility.
- **Shared criteria across cards.** Every option is scored on the same set of criteria, in the same order. Drifting criteria between cards defeats the at-a-glance scan the layout exists for.
- **Two-word criteria.** Each criterion is a state marker (`[x]` yes · `[-]` partial · `[!]` no · `[?]` unknown · `[ ]` not assessed · `[/]` not applicable, shared with `checklist` and `obligation-matrix`) plus a label of at most two words — `Residency`, `Self-serve`, `SOC 2` — drawn together as one pill. The pill is chrome that must scan in a glance.
- **A rationale line is required.** Every option ends with one final inner bullet that carries NO marker — a short prose verdict for that option. It is the body that fills the card, and the last option renders as the focal, recommended verdict.

## When NOT to use

- **Exactly two options.** Two options with shared criteria belong in `compare-prose` or `split-compare`. verdict-grid earns its layout at 3+ options.
- **No rationale line.** Every option must end with a marker-less prose line — the verdict for that card. Omit it and the card renders empty below the criteria, and the focal last card has nothing to recommend. The rationale is required, not optional.
- **Criterion longer than two words.** The text after the marker is a pill's label, not a sentence — two words at most (`Residency`, `Self-serve`). A sentence on a criterion line breaks the row scan; prose belongs only on the final rationale line.
- **Cards with different criteria.** When each option needs its own criteria list, the comparison fails — use `cards-stack` so each card has full prose breathing room instead.

## Authoring

```markdown
<!-- @meta{layout=verdict-grid} -->

## Which option meets the criteria.

- First option
  - [x] First criterion
  - [-] Second criterion
  - [!] Third criterion
  - One-line rationale giving the verdict for this option.
- Second option
  - [x] First criterion
  - [x] Second criterion
  - [?] Third criterion
  - One-line rationale giving the verdict for this option.
- Third option
  - [x] First criterion
  - [x] Second criterion
  - [x] Third criterion
  - One-line rationale; the last option is the focal verdict. Recommended.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Verdict grid heading.                  │
│                                         │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ Option A [x] │     │ Option B [-] │  │
│  │ rationale    │     │ rationale    │  │
│  └──────────────┘     └──────────────┘  │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ Option C [ ] │     │ Option D [x] │  │
│  └──────────────┘     └──────────────┘  │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`compare-prose`](../../comparison/compare-prose/compare-prose.docs.md) — exactly two options with prose bodies
- [`split-compare`](../../comparison/split-compare/split-compare.docs.md) — two options with a bottom verdict bar
- [`obligation-matrix`](../../legal/obligation-matrix/obligation-matrix.docs.md) — many regimes scored on shared obligations in a table
- [`table`](../../comparison/table/table.docs.md) — cells are textual values, not state markers
- [`checklist`](../../inventory/checklist/checklist.docs.md) — one set of criteria, not many options against them

## Demo deck

See [verdict-grid.gallery.light.pdf](./verdict-grid.gallery.light.pdf) for rendered examples of every variant.
