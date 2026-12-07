# list-steps

> Horizontal row of ordered step cards, each with a full description body (the `vertical` variant stacks them instead).

**Function** progression · **Form** timeline · **Substance** structure

**Tags** `process` · `walkthrough` · `planning`

Use for richer sequential processes where each step needs a paragraph rather than a label. More verbose than timeline; more structured than a plain ordered list.

## Agent contract

**Capacity** ~4 items (over 5 overflows) — past that, timeline-list / split across slides. Past five steps the row crowds and a split paces one step per page; a split run paces ONE step per page and carries a derived “next: …” signal (§0b connected members).

**Density** aim ~14 words per item; past ~22 it reads as a wall of text — one sentence per step, not a paragraph. The strip gives every card the tallest card's height, so one long step tightens the whole row, and a body that outgrows the card spills past its bottom edge and is clipped at the stage.

**By venue** (`venue:`, ~14 words each) it holds laptop ~5 · huddle ~4 · conference ~4 · hall ~3 items. At ~6 words each: 5 · 5 · 5 · 5. Ending in a `> …` callout (~14 words): 5 · 3 · 2 · 1. No venue goes past the Capacity max of 5, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the process. |
| `steps` | a list | yes | Ordered list; each li is one step and gets a step number, a tag in the card's top-left corner in that step's own categorical color (`card-tag-accent` puts one accent color on every step; `card-tag-inline` sets the number as plain text above the title). The `1.` line is the step's TITLE and renders bold; its body goes on a nested `- ` line indented three spaces under it. A title and body on one line (`1. Freeze — two weeks before cutover`) renders the whole sentence as the bold title. |
| `body` | a list nested 1 level under an item | no | The step's body line, nested under its title. `-` or `1.` read the same here: the layout styles it as the card body. |

### Variant decision rule

- **`capsule`.** The tone is warmer and more editorial than an ops checklist — a personal or reflective process (a practice, a ritual, a habit). One class carries the whole look: centered masthead and cards, a pill badge per step in its own categorical hue, a serif title, no connector arrows, and no masthead hairline. Add `heading-rule-full` if you want the hairline back. Its pill is the card tag at the `inline` placement, centered, in the chart's categorical solid (`--cat-N` with `--on-cat` ink, saturated on light and dark), so the `card-tag:` words (`card-tag-accent`, `card-tag-neutral`, `card-tag-bare`, `card-tag-large`, `card-tag-foot`) restyle it.
- **`vertical`.** The frame is narrow or portrait, or the step bodies need more vertical room — stacks steps down the page instead of across a row.
- **`chevron`.** The story argues through cascading stages (problem → vision → approach → plan) — down-chevron tabs read as a persuasive cascade rather than a neutral sequence.
- **`converge`.** The process narrows toward one outcome — a qualitative funnel shape without literal conversion percentages (use `funnel` when you have numbers).
- **`ghost`.** The argument is the point and the process is secondary — a faint chevron watermark behind one hero description, editorial in tone.
- **`timeline`.** Steps are light labels with no body copy — dots on a spine, not full description cards.
- **`phase`.** The audience already thinks of the sequence as phases rather than steps — swaps the badge prefix word; `stage`/`milestone`/`rank`/`tier` swap it to match other vocabularies the same way.
- **`stage`.** The audience calls the units stages — swaps the badge prefix to STAGE.
- **`milestone`.** Each step is a checkpoint you reach rather than work you do — swaps the badge prefix to MILESTONE.
- **`rank`.** The order is a standing (first, second, third), not a sequence in time — swaps the badge prefix to RANK.
- **`tier`.** The items are service or pricing tiers in ascending order — swaps the badge prefix to TIER.
- **`lettered`.** The audience reads order as letters (A, B, C) rather than numbers — swaps the counter format; combine with a prefix-word variant (e.g. `milestone lettered`).
- **`roman`.** The sequence reads as eras or acts rather than a numbered checklist — swaps the counter format to roman numerals; typically paired with `phase`.
- **`no-step`.** The order shows in the arrows and the words, and a number on every card would only add noise — drops the corner tag and keeps the cards and connectors. Same look as writing the list with `-`, but the source stays numbered.

### Common mistakes

- **Writing `-` and expecting STEP numbers.** `1.` numbers the cards (STEP 01, the badge and its counter); `-` renders the same cards and connectors with no number tag. Use `-` only when the steps genuinely have no order.
- **Writing a step's title and body on one line, e.g. `1. Freeze new integrations — two weeks before cutover, changes stop.`** The whole `1.` line is the step's title, so the sentence renders as one bold block with no body under it. Put the title on the `1.` line and the sentence on a nested line: `1. Freeze new integrations` then `   - Two weeks before cutover, changes stop.` `lattice lint` flags this (`list-steps-inline-body`) and `--fix` splits it. A whole sentence on the `1.` line with no nested body is flagged too, with no fix, because there is no point to split it at: write a short title and move the sentence under it.
- **Deleting or reordering a step and not re-reading the other steps' prose for a stale reference to its old position (e.g. "as covered in step 3").** The STEP/PHASE/… badge is generated purely from a CSS `counter()` on the `ol` position — it renumbers automatically, but any prose that names a step by number does not.

## When to use

- **Steps need a sentence each.** When each step carries a label plus a sentence of description. Lighter rosters of steps with short labels use the `timeline` variant; richer descriptions belong on the default cards.
- **Three to five steps.** Two steps wastes the layout's ledger feel; six begins to crowd. Group adjacent steps or split the process at a natural phase break.
- **Prefix word names the unit.** The default `STEP` prefix can swap to `PHASE`, `STAGE`, `MILESTONE`, `RANK`, or `TIER`. Pick the noun that matches how the audience already thinks about the process.

## When NOT to use

- **Light labels, no body.** If each step is a single label with no description, use the `timeline` variant (dots on a spine). The default step cards earn their chrome only when the body adds substance.
- **Parallel options.** If the rows are alternatives the audience compares, use `cards-grid` or `verdict-grid`. The numbered prefix here reads as sequence — using it for parallel items mis-cues the audience.
- **Author-typed step numbers.** Don't write `**STEP 01**` into the markdown. The badge is CSS-generated from the `ol` counter; manual numbering double-stamps and breaks on reordering.

## Authoring

```markdown
<!-- @meta{list-steps} -->

## How to roll this out.

1. First step
   - One sentence on what happens in this step.
2. Second step
   - One sentence on what happens in this step.
3. Third step
   - One sentence on what happens in this step.
4. Fourth step
   - One sentence on what happens in this step.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Step-by-step heading (horizontal).     │
│                                         │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  │
│  STEP 01      STEP 02      STEP 03      │
│  label        label        label        │
│  body         body         body         │
│  └─────────┘  └─────────┘  └─────────┘  │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `vertical` — vertical

Steps stack down the page.

```markdown
<!-- @meta{list-steps, class=vertical compact} -->

## vertical stacks the steps down the page.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `chevron` — chevron

Down-chevron tabs cascade into keyed description cards.

```markdown
<!-- @meta{list-steps, class=chevron} -->

## Make the case, one stage at a time.

1. Problem
   - Define the problem causing the pain.
2. Vision
   - Show the world once it is solved.
3. Approach
   - Detail the moves from here to there.
4. Plan
   - Commit to steps, owners, and a date.
```

### `converge` — converge

Tapering bands narrow onto the final stage (a qualitative funnel).

```markdown
<!-- @meta{list-steps, class=converge} -->

## Many concerns narrow onto one plan.

1. Problem
   - Define the problem causing the pain.
2. Approach
   - Detail the moves from here to there.
3. Plan
   - Commit to steps, owners, and a date.
```

### `ghost` — ghost

Faint chevron watermark, eyebrow label, hero description — editorial.

```markdown
<!-- @meta{list-steps, class=ghost} -->

## The argument, stated plainly.

1. Problem
   - Define the problem causing the pain.
2. Approach
   - Detail the moves from here to there.
3. Plan
   - Commit to steps, owners, and a date.
```

### `timeline` — timeline

Steps string along a line.

```markdown
<!-- @meta{list-steps, class=timeline} -->

## timeline strings the steps along a line.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `phase` — phase

Each step blocks as an era.

```markdown
<!-- @meta{list-steps, class=phase} -->

## phase blocks each step as an era.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `milestone` — milestone

Steps mark as checkpoints.

```markdown
<!-- @meta{list-steps, class=milestone lettered} -->

## milestone marks the steps as checkpoints.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `lettered` — lettered

Letters count the steps.

```markdown
<!-- @meta{list-steps, class=lettered} -->

## lettered counts the steps with letters.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `stage` — Stage

Stage tags prefix each step.

```markdown
<!-- @meta{list-steps, class=stage} -->

## stage prefixes each step with its stage tag.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `rank` — Rank

Numbers read as standings.

```markdown
<!-- @meta{list-steps, class=rank} -->

## rank reads the numbers as standings.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `tier` — Tier

Steps render as service tiers.

```markdown
<!-- @meta{list-steps, class=tier roman} -->

## tier renders the steps as service tiers.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `roman` — Roman numerals

Numerals count the phases.

```markdown
<!-- @meta{list-steps, class=phase roman} -->

## roman counts the phases in numerals.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

### `capsule` — capsule

Centered, editorial: pill badges, serif titles, no connectors.

```markdown
<!-- @meta{list-steps, class=capsule} -->

## Turn the framework into a habit.

1. Name it
   - Say the verb and the reach you operate at today.
2. Pick the next move
   - One deeper verb, or the same verb carried wider.
3. Keep the evidence
   - A doc, a metric, a postmortem — proof the shift happened.
```

### `no-step` — No step tags

The same cards, with no step number.

```markdown
<!-- @meta{list-steps, class=no-step} -->

## no-step keeps the cards and drops the numbers.

1. First
   - Three steps demo a look best.
2. Second
   - The look changes; the grammar holds.
3. Third
   - Body budgets do not move.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — phase label + heading on the left, steps on the right
- [`roadmap`](../../../plugins/chart-family/kinds/roadmap/roadmap.docs.md) — phased grid across multiple workstreams
- [`list`](../../inventory/list/list.docs.md) — tenets or values (the `principles` variant) rather than a sequence; `list takeaway` over a `1.` list for gating requirements rather than a sequence of actions
- [`funnel`](../../../plugins/chart-family/kinds/funnel/funnel.docs.md) — a value-driven funnel with conversion percentages, rather than the qualitative `converge` variant

## Demo deck

See [list-steps.gallery.light.pdf](./list-steps.gallery.light.pdf) for rendered examples of every variant.
