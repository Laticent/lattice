# Lattice layouts — comparison, progression

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.



> How options differ, and ordered movement through stages.



**Contents:** `compare-prose` · `decision` · `matrix-2x2` · `pricing` · `redline` · `split-compare` · `table` · `verdict-grid` · `cycle` · `list-steps`



## compare-prose

> Two prose options side-by-side with a labeled corner tag on each.

**Function** comparison · **Form** split · **Substance** structure

**Tags** `tradeoff` · `contrast` · `recommendation` · `transformation` · `retrospective`

Use to weigh two approaches against each other in body text. Add the `chosen` or `decision` modifier to mark the verdict; add `vertical` to stack top/bottom instead of side-by-side. `axis` reframes the pair as two facets of one idea — a lede above, a numeral-led card per facet, nothing below.

### Agent contract

**Density** aim ~20 words per item; past ~32 it reads as a wall of text — each side's case in a sentence or two.

**By venue** (`venue:`, ~20 words each) it holds laptop ~5 · huddle ~4 · conference ~3 · hall ~2 items. At ~6 words each: 9 · 8 · 6 · 5. With `vertical` (~20 words): 2 · 2 · 1 · 1. Ending in a `> …` callout (~20 words): 4 · 3 · 2 · 1. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing the comparison. |
| `options` | a list | yes | Exactly two list items, each one option. The lead text is the option label — it renders bold automatically (no `**…**` needed); follow it with a nested bullet carrying 1–3 sentences. In `axis`, nest one description bullet under each of the two items (`1. Own the verb` or `- Own the verb`, read the same): the lead is the facet's title, and its numeral (`I` / `II`) is generated. |
| `lede` | a paragraph | no | `axis` only. One framing sentence between the heading and the two facet cards, 24 words or fewer (lint `axis-budget`). It spans the cards' width. `axis` has no paragraph below the cards: what a closing line would say belongs here or in a card. |
| `note` | a paragraph | no | A closing line after the two cards. Not in `axis`, where lint flags it (`axis-budget`). |
| `body` | a list nested 1 level under an item | no | Body lines nested under an item. `-` or `1.` read the same here: the layout draws them as the item's plain body lines, so the engine hands it a `ul` either way. A list nested a level below is not part of the design: lint warns (`list-depth-unsupported`). |

Under a variant, a slot changes shape:

- `axis`: `options` is written as a list.
- `axis`: `note` is not used.

#### Variant decision rule

- **`axis`.** Two FACETS of one idea, not a before/after change of state — a framing lede, then a numbered list (`1. Title` + a nested body line), and nothing after it. The I/II numerals are generated from the ol counter, never typed; each card stacks numeral, title, body on rows shared across the pair, so the numerals and titles align.
- **`transition`.** The comparison is a state change over time — left is before, right is after; implies causation, not two co-equal preferences.
- **`mirror`.** Same anatomy, but the deck's rhythm wants the accented (second) option to land visually on the left instead of the right.
- **`chosen`.** One option is the winner and the other keeps its full, undiminished case — crowns the second option without dimming the first.
- **`decision`.** The decision is made and the slide is the record — composes `chosen` with a de-emphasized first card and a stronger connector.
- **`vertical`.** Either case needs more room than the two-column width can hold — stacks the panes top/bottom instead of side by side.
- **`card-tag-band`.** The corner labels are short, loud verdicts (camps, teams) that deserve a full-width banner instead of a quiet corner tag. `card-tag-band` is the shared card-tag placement; it, or `card-tag: band` deck-wide, works on every tagged layout.
- **`rejected`.** One option was considered and explicitly declined — dims and strikes the second card as the record of what didn't make it.

#### Common mistakes

- **Assuming `chosen`/`rejected`/`decision` mark whichever option is authored first.** All three target the SECOND card (`li:last-child`) in the markdown — the option to crown (`chosen`) or strike (`rejected`) must be written second, not first.
- **Combining `mirror` with `chosen`/`rejected`/`decision`, expecting the marked card to move with the visual swap.** `mirror` only reverses the VISUAL row (`flex-direction: row-reverse`) — the chosen/rejected treatment still targets the second option in markdown SOURCE order, so mirroring changes where it appears on screen, not which option gets the accent.
- **Typing the facet numeral in an `axis` card: a blank outer bullet with `I`, a title and a description as nested items, the form this variant used before its numerals were generated.** Write an ordered list: `1. Own the verb`, then the description as one nested bullet. The numeral comes from the list's own count (upper-roman), so a typed one only adds a stray line of body text.
- **Closing an `axis` slide with an italic paragraph under the cards.** `axis` has no paragraph below: fold the point into the lede (24 words at most) or into a card body. Lint flags the paragraph (`axis-budget`).

### When to use

- **Two prose alternatives.** Both sides are full sentences of argument, not lists of facts. The audience reads each column as a paragraph and weighs them against each other.
- **Equal-density prose.** Each card carries roughly the same body length. One short and one long breaks the visual symmetry that makes the comparison legible.
- **Add a verdict modifier when chosen.** Layer `chosen`, `decision`, or `vertical` to name the editorial intent. The default (neutral two-up) reads as still-being-decided.

### When NOT to use

- **Code comparison.** Use `compare-code` for two fenced blocks. compare-prose is for sentences, not snippets.
- **Three or more options.** compare-prose is strictly two. For three or more, use `cards-grid three` or `verdict-grid`, which scores each option against shared criteria.
- **Verbatim text differences.** When the diff lives inside the prose itself — legal language, contract clauses — use `redline` so insertions and deletions render inline.

### Authoring

```markdown
<!-- @meta{compare-prose} -->

## Heading framing the comparison.

- First option
  - Two-sentence description of the first option, including the strongest argument for it.
- Second option
  - Two-sentence description of the second option, including the strongest argument for it.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│                  LABEL                  │
│            Comparison Title             │
│                                         │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ Before /     │  →  │ After /      │  │
│  │ Option A     │     │ Option B     │  │
│  │              │     │              │  │
│  └──────────────┘     └──────────────┘  │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `transition` — transition

Left reads as before, right as after.

```markdown
<!-- @meta{compare-prose, class=transition} -->

## transition reads left as before, right as after.

- Before
  - The arrow between the panes turns comparison into change over time.
- After
  - Use it for state changes, not preferences — the arrow implies causation.
```

#### `mirror` — mirror

Swaps the reading order.

```markdown
<!-- @meta{compare-prose, class=mirror} -->

## mirror swaps the reading order.

- Second option
  - mirror renders this pane first — for when the deck's rhythm lands on the left.
- First option
  - Same anatomy, flipped; the corner tags travel with their panes.
```

#### `chosen` — chosen

Crowns the right pane the winner.

```markdown
<!-- @meta{compare-prose, class=chosen} -->

## chosen crowns the right pane the winner.

- The road not taken
  - The losing option keeps its full case — an honest comparison shows real strength.
- The verdict
  - The accent treatment marks this pane as the pick; pair with a reason, not a repeat.
```

#### `decision` — decision

Stamps the verdict banner across the pair.

```markdown
<!-- @meta{compare-prose, class=decision} -->

## decision stamps the verdict banner across the pair.

- Option one
  - Both panes stay equal; the banner above carries the call.
- Option two
  - Use when the decision is made and the slide is the record.
```

#### `vertical` — vertical

Stacks the panes for longer cases.

```markdown
<!-- @meta{compare-prose, class=vertical} -->

## vertical stacks the panes for longer cases.

- The top option
  - Stacking buys full slide width, so a case may run toward its ceiling without the columns pinching.
- The bottom option
  - The trade is simultaneity — the eye compares in sequence, so lead with the keeper.
```

#### `card-tag-band` — card-tag-band

Corner tags become banners.

```markdown
<!-- @meta{compare-prose, class=card-tag-band} -->

## card-tag-band fills the corner tags at banner weight.

- OPTION A
  - The tag takes the accent fill and full contrast.
- OPTION B
  - Use for short, loud labels — verdicts, camps, teams.
```

#### `rejected` — Rejected

Strikes the losing pane.

```markdown
<!-- @meta{compare-prose, class=rejected} -->

## rejected strikes the losing pane.

- The pick
  - The surviving option reads at full strength.
- The rejected pane
  - Dimmed and struck — the record of what was considered and declined.
```

#### `axis` — axis

A lede above, two numeral-led facet cards, nothing below.

```markdown
<!-- @meta{compare-prose, class=axis} -->

## The second axis: how far it reaches.

The verb is one axis — how you think. **Reach** is the other — how far what you make travels.

1. Own the verb
   - You do the cognitive work — correct, clear, complete. It reaches only you.
2. Widen the reach
   - The work travels: team, org, field. Documented, adopted, durable.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- `compare-code` — the columns are code, not prose
- [`split-compare`](#split-compare) — the verdict needs a bottom recommendation bar
- [`verdict-grid`](#verdict-grid) — three or more options scored against shared criteria
- [`decision`](#decision) — the verdict slide that lands after a comparison

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/compare-prose>


## decision

> The verdict slide — one chosen path, named explicitly.

**Function** comparison · **Form** canvas · **Substance** structure

**Tags** `recommendation` · `tradeoff` · `strategy`

Use after a comparison slide to land the decision. The justifications render as one unified categorical strip — co-equal cards that together signal a single resolved verdict; the heading carries the decision, not a focal/subordinated split.

### Agent contract

**Density** aim ~20 words per item; past ~32 it reads as a wall of text — each option's tradeoff in a sentence or two.

**By venue** (`venue:`, ~20 words each) it holds laptop ~5 · huddle ~4 · conference ~3 · hall ~2 items. At ~6 words each: 10 · 9 · 7 · 5. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing the decision. |
| `options` | a list | yes | List items. Authoring contract: a top-level bullet is the option name (renders bold by default); an indented bullet underneath carries the short rationale. The cards render as a unified strip of co-equal categorical tags; the verdict is carried by the heading, not by emphasizing one card. |
| `body` | a list nested 1 level under an item | no | The option's body lines, nested under its title. `-` or `1.` read the same here: the layout styles them as the card body. |

#### Variant decision rule

- **default (no modifier).** The reasoning carries the weight — a quiet corner tag labels each justification without competing with the verdict heading.
- **`card-tag-band`.** The camp or stance itself is worth headlining — converts the quiet corner tag into a full-width banner strip per card. `card-tag-band` is the shared card-tag placement; it, or `card-tag: band` deck-wide, works on every tagged layout.

#### Common mistakes

- **Reordering justification cards, expecting their categorical accent color to travel with the same justification.** The accent color is assigned purely by card POSITION (an `nth-child` cycle through the categorical palette), not by content — reordering cards in the markdown reassigns colors; they don't follow the justification.
- **Manually bolding the option name with `**…**`.** The lead auto-lifts to the engine's label (the corner-tag CSS keys off it). A wholly bolded lead renders the same as a plain one, so the bold is noise. A bold FIRST WORD followed by more text no longer makes that word the tag: the tag reads the whole line (`- **Build** in region` tags “Build in region”), which `lattice lint` reports as an error and `--fix` splits into `- Build` with the rest nested. Write the tag plain and short.

### When to use

- **Land the verdict.** Follows a comparison slide to make the chosen path unambiguous. The heading carries the verb of the decision; the cards substantiate it.
- **Two to four justifications.** Each card is one short rationale — the chosen path first, then a Why-not card for each rejected alternative. More than four crowds the horizontal strip.
- **After the comparison.** Pair with `compare-prose` or `split-compare` upstream — that slide does the weighing, this slide lands the answer. Reaching for decision without a prior comparison reads as edict.

### When NOT to use

- **No clear chosen path.** If the cards don't resolve to a single verdict, the slide is back to being a comparison. Use `compare-prose` or `split-compare`; reserve decision for the resolved call.
- **Long body per card.** Each card is one sentence of rationale. Paragraphs belong on the comparison slide upstream, not on the verdict slide.
- **Generic heading.** The h2 carries the decision verb — Build, not buy. Adopt the framework. Pause the rollout. A heading like Next steps wastes the focal real estate.

### Authoring

```markdown
<!-- @meta{decision} -->

## What we are doing.

- Chosen path
  - One-line rationale for the decision.
- Rejected option
  - One-line rationale for why this didn't fit.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│            Decision heading.            │
│                                         │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  │
│  CHOSEN       Option B     Option C     │
│  rationale    rationale    rationale    │
│  └─────────┘  └─────────┘  └─────────┘  │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `card-tag-band` — card-tag-band

Headlines each card with its camp.

```markdown
<!-- @meta{decision, class=card-tag-band} -->

## card-tag-band headlines each card with its camp.

- DECIDE
  - The banner carries the stance; the body carries the reason.
- RECORD
  - Use when the slide is the decision log's public face.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`compare-prose`](#compare-prose) — the comparison slide that should precede decision
- [`split-compare`](#split-compare) — comparison and verdict on one slide instead of two
- `closing` — the deck ends without a single-call verdict
- `big-number` — the decision is a quantitative commitment

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/decision>


## matrix-2x2

> Static 2×2 quadrant grid with author-placed items per cell.

**Function** comparison · **Form** matrix · **Substance** structure

**Tags** `two-by-two` · `prioritize` · `strategy` · `risk`

Use for categorical 2×2 reasoning when the items are fixed and you control which cell each lands in. For data-plotted scatter on continuous axes, use quadrant instead.

### Agent contract

**Capacity** ~4 items (over 4 overflows). Four quadrants, always. `hard` is 4 because a 2x2 with five cells is not a 2x2 — the number is a contract, not a budget.

**Density** aim ~10 words per item; past ~16 it reads as a wall of text — a short label per quadrant cell.

**By venue** (`venue:`, ~10 words each) it holds laptop ~4 · huddle ~4 · conference ~4 · hall ~4 items. At ~6 words each: 4 · 4 · 4 · 4. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the framework. |
| `axes` | a list | yes | Four outer list items (one per cell). Lead each with its quadrant label (`- High impact · Low effort`), then the items as inner bullets. |
| `body` | a list nested 1 level under an item | no | Body lines nested under an item. `-` or `1.` read the same here: the layout draws them as the item's plain body lines, so the engine hands it a `ul` either way. A list nested a level below is not part of the design: lint warns (`list-depth-unsupported`). |

#### Common mistakes

- **Quadrant title names only one axis, e.g. `- Priorities` instead of both poles.** Lead each quadrant with both axis poles: `- High impact · Low effort`. A single-axis label breaks the 2×2 read — the grid only communicates structure when all four titles name the same two axes.
- **The four outer list items authored in an arbitrary order.** Declaration order IS grid position: 1st item → top-left, 2nd → top-right, 3rd → bottom-left, 4th → bottom-right (a flex-wrap layout, not a labeled grid). Reordering the source list visibly reorders the quadrants.

#### Data shape

- Author exactly four outer list items, one per quadrant. The layout assumes a fixed 2×2 and does not clamp, reflow, or warn on a different count — a 3rd or 5th item is an authoring bug the engine won't catch; it just wraps into a broken grid.
- In a narrow box (content area under 24em: a phone-width frame, a narrow live preview) and on a tall or strip deck the four quadrants stack in one column, and each stacked card carries a small drawn 2×2 with its own cell filled, so the reader still sees which corner it is. Keep both poles in each title; the mark gives the place, the title gives the meaning. On a slide, a stack that would overflow is held as the 2×2 (engineering/decisions/2026-11-03-responsive-tables.md)

### When to use

- **Categorical 2×2 reasoning.** SWOT, Eisenhower, BCG growth-share, risk × impact, build-vs-buy. The two axes are discrete labels and you place each item by judgment.
- **Fixed, author-placed items.** You know which cell each item belongs in and the placement is the editorial argument. Data-plotted scatter on continuous axes belongs in `quadrant`.
- **Bottom-right accent matters.** The fourth cell carries the accent ring as the conventional outcome or high-priority quadrant. Place the items you want emphasized there.

### When NOT to use

- **Continuous-axis data.** If items have x/y coordinates rather than quadrant labels, use `quadrant`. matrix-2x2 is author-placed categorical, not plotted.
- **Empty quadrants left blank.** An empty cell still needs a label or an explicit (none) placeholder. A missing card breaks the 2×2 symmetry.
- **More than 4 items per cell.** Each quadrant holds 1–4 items. Past that the cells crowd. Promote inner items to their own slide if needed.

### Authoring

```markdown
<!-- @meta{matrix-2x2} -->

## Where each option lives.

- High value · Low cost
  - First item in this quadrant
  - Second item
- High value · High cost
  - First item in this quadrant
- Low value · Low cost
  - First item in this quadrant
- Low value · High cost
  - First item in this quadrant
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│           2×2 matrix heading            │
│                                         │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ Q1: top L    │     │ Q2: top R    │  │
│  │ axis y+      │     │ axis y+      │  │
│  └──────────────┘     └──────────────┘  │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ Q3: bot L    │     │ Q4: bot R    │  │
│  └──────────────┘     └──────────────┘  │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- `quadrant` — items have continuous x/y coordinates rather than discrete quadrant labels
- [`verdict-grid`](#verdict-grid) — options scored across more than two dimensions
- `obligation-matrix` — many rows × many columns of state-marker cells
- `matrix-grid` — both axes are ordered categories and cells mark one position, not four free quadrants
- `cards-grid` — the items don't divide along two axes

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/matrix-2x2>


## pricing

> Side-by-side plan tiers with prices, feature checklists, and one recommended column.

**Function** comparison · **Form** grid · **Substance** structure

**Tags** `pitch` · `tradeoff` · `recommendation`

Use for the plans / packages slide — two to four tiers compared on price and features, with one tier elevated as the recommendation. The recommended tier is marked explicitly (it is usually the middle one, not the last), so the eye lands where you want it.

### Agent contract

**Capacity** ~3 items (over 4 overflows) — past that, table / split across slides. Two tiers read as a binary and four is the widest row that holds; past four the tiers narrow until a feature label wraps to three lines. A split run paces ONE tier per page and carries a derived “Option N of M · comparing …” signal, so the pages still read as one comparison (§0b connected members).

**By venue** (`venue:`, ~12 words each) it holds laptop ~3 · huddle ~3 · conference ~3 · hall ~3 items. At ~6 words each: 3 · 3 · 3 · 3. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading — the choice the tiers resolve (‘Pick the plan that fits the team.’). |
| `tiers` | a list | yes | One top-level li per tier. Lead with the plain tier name (auto-bold), then a trailing inline-code price (`$49 / mo`, `Custom`). Add a single-asterisk marker (`*Most popular*`) to elevate one tier — it renders as a ribbon. Then a nested list: one feature per line led by a state marker, and a final marker-less ‘who it's for’ line. |
| `features` | a list nested 1 level under an item | yes | Feature rows, each led by a state marker, with the same meaning it has in every layout: `[x]` included (green check), `[-]` limited (dash), `[/]` not included (muted, struck through — not on this plan), `[ ]` coming (open ring), `[?]` ask sales (question mark in a ring), `[!]` missing (red cross — for a competitor's column, not your own tiers). The LAST nested li carries NO marker — a short ‘who it's for’ line that anchors the bottom of the card. Keep the feature set and its order identical across every tier so the columns scan. |

#### Variant decision rule

- **default (no modifier).** Three tiers is the natural width for a plans slide — good/better/best.
- **`two`.** A straight head-to-head between exactly two plans — self-serve vs. enterprise, free vs. paid.
- **`four`.** The whole ladder needs to be visible at once — compact enough to still read at four columns.

#### Common mistakes

- **Writing the ribbon marker as `**Most popular**` (bold) instead of `*Most popular*` (single asterisk).** The ribbon is CSS-targeted at `li > em` specifically — `*…*` parses to `<em>`. A `**bold**` marker parses to `<strong>` instead and triggers neither the ribbon nor the accent-elevated card styling.
- **Adding a state marker (`[x]`/`[/]`/`[-]`) to the final "who it's for" line.** The audience line is styled by its POSITION — the nested list's `:last-child` — not by being marker-less; adding a marker doesn't move the pinned-bottom, meta-color treatment, it just puts a check (and, for `[/]`, a strike) in front of it, so the line ends up looking like a feature row instead of a plain caption.

### When to use

- **Two to four tiers.** Each tier is one column; the grid holds three across by default (`two` / `four` adjust the count). Past four the columns crowd and the prices stop scanning — move secondary options to a follow-up slide.
- **Same features, same order, every tier.** The columns only compare if each tier lists the identical feature set in the identical order — `[x]` where it's included, `[/]` where it isn't. Drifting features between tiers defeats the at-a-glance read.
- **Mark the recommendation.** Add `*Most popular*` (or `*Best value*`, `*Recommended*`) to the tier you want chosen — it renders as a ribbon and elevates the card. Usually the middle tier, which is why the marker is explicit rather than positional.
- **A 'who it's for' line per tier.** Each tier ends with one marker-less line naming its audience (‘For scaling teams.’). It anchors the bottom of the card and turns a price into a decision.

### When NOT to use

- **More than four tiers.** Five-plus columns shrink below readability and the price comparison collapses. Curate to the tiers that matter, or use `table` for a dense feature-by-plan matrix.
- **Every tier marked popular.** Elevate exactly one tier. Two ribbons cancel out and the eye has nowhere to land — the whole point of the marker is a single recommendation.
- **Features that drift between tiers.** If each tier lists a different set of features, the columns can't be compared row-for-row. Keep the feature list and order identical; toggle inclusion with `[x]` / `[/]`.
- **An open ring for a feature the tier lacks.** Use `[/]` (muted, struck through) for a feature your own tier leaves out. `[ ]` is an open ring — it reads 'not yet', which promises the feature is coming — and `[!]` is the red cross, which reads as a failure. Save `[!]` for a competitor's column.

### Authoring

```markdown
<!-- @meta{pricing} -->

## Pick the plan that fits the team.

- Starter `$0`
  - [x] First feature
  - [/] Second feature
  - For evaluating, one team.
- Growth `$49 / mo` *Most popular*
  - [x] First feature
  - [x] Second feature
  - For scaling teams.
- Enterprise `Custom`
  - [x] First feature
  - [x] Second feature
  - For procurement and compliance.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│        Pick the plan that fits.         │
│                                         │
│    Starter    Growth*    Enterprise     │
│      $0         $49         Custom      │
│     [x x /]    [x x x]     [x x x]      │
│   one team   scaling     procurement    │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `two` — two

A pair of plans, head to head.

```markdown
<!-- @meta{pricing, class=two} -->

## two sets a pair of plans head to head.

- Self-serve `$49 / mo`
  - [x] Wider columns, more feature rows
  - [/] The gap that motivates upgrading
  - The simple path.
- Enterprise `Custom`
  - [x] Everything in self-serve
  - [x] The rows that close deals
  - The guided path.
```

#### `four` — four

The whole ladder, compact.

```markdown
<!-- @meta{pricing, class=four compact} -->

## four compact fits the whole ladder.

- Free `$0`
  - [x] One seat
  - [/] The rest
  - For trying.
- Team `$29`
  - [x] Five seats
  - [/] SSO
  - For starting.
- Growth `$49` *Most popular*
  - [x] SSO
  - [/] Support
  - For scaling.
- Enterprise `Custom`
  - [x] Everything
  - [x] Support
  - For fleets.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`table`](#table) — a dense feature-by-plan matrix with many rows, not a few highlighted features
- [`verdict-grid`](#verdict-grid) — options scored on shared criteria, not priced tiers
- `cards-grid` — parallel items with no price and no shared feature checklist
- [`decision`](#decision) — the slide recommends one option outright rather than presenting a price ladder
- `big-number` — a single headline price, not a tiered comparison

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/pricing>


## redline

> Clause-by-clause comparison — verbatim language with inline `<ins>`/`<del>` tracking the amendment.

**Function** comparison · **Form** canvas · **Substance** prose

**Tags** `contract` · `contrast` · `compliance` · `transformation`

Use when an amendment's diff is the slide. The blockquote carries the redlined text with ins/del markers; the trailing list explains why the diff matters operationally. On a phone or tablet a one-clause redline that does not fit moves its why list to the next page, and a clause longer than a page continues at the end of a sentence; a clause that is one sentence longer than a page still clips.

### Agent contract

**By venue** (`venue:`) its redline holds laptop ~84+ · huddle ~84+ · conference ~72 · hall ~20 words on a wide canvas. With `annotated`: laptop ~84 · huddle ~84 · conference ~52 · hall ~12. With `three-col`: laptop ~60 · huddle ~44 · conference ~0 · hall ~0. With `split`: laptop ~60 · huddle ~52 · conference ~30 · hall ~10. With `stacked`: laptop ~84 · huddle ~72 · conference ~52 · hall ~0. On a square canvas: laptop ~92 · huddle ~68 · conference ~40 · hall ~23 (each register has its own row in the manifest). On a tall canvas: laptop ~34 · huddle ~29 · conference ~23 · hall ~18 (each register has its own row in the manifest). On a strip canvas: laptop ~92 · huddle ~80 · conference ~64 · hall ~56 (each register has its own row in the manifest). A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | Slide heading naming the amendment or change. |
| `citation` | a line of `inline code` | yes | Inline-code citation of the amended provision (e.g. 'Cal. Civ. Code §1798.135 · SB-362 (2024)'). |
| `redline` | a `>` blockquote | yes | The amended language. Use `<del>old text</del>` and `<ins>new text</ins>` inline. |
| `implications` | a list | no | Optional explanation. Write `- Why this matters` with the operational read nested under it. |
| `implicationBody` | a list nested 1 level under an item | no | The operational read, nested under its label (`- Why this matters` then `  - what changes`). |

#### Variant decision rule

- **default (no modifier).** One clause, ins/del inline in a single blockquote — the simplest, most common redline.
- **`annotated`.** Each individual edit needs its own explanation, not just one trailing 'why this matters' line — numbers each marked edit against a footnoted rationale.
- **`three-col`.** The audience should read old, new, and rationale as three distinct, separately labeled blocks rather than one inline-marked passage.
- **`split`.** Before and after read better as two full parallel blockquotes than as one passage with inline markup.
- **`stacked`.** The passage is long enough that side-by-side columns would be too narrow — stacks the prior text (struck) above the current instead.

#### Common mistakes

- **Placing the citation paragraph BEFORE the heading instead of after it.** Immediately after the heading (the documented placement) the citation paragraph stays in the flow and gets redline's dedicated accent-mono citation styling. Before the heading, it's captured as the shared masthead eyebrow (the kicker above the heading) instead — a different, generic treatment. Keep it after the heading, matching the skeleton.
- **Assuming Markdown strikethrough (`~~text~~`) doesn't render as a tracked deletion the way literal `<del>` does.** `~~text~~` DOES render as a tracked deletion — Markdown strikethrough produces `<s>`, and redline's CSS styles `del`/`s` identically (a red line-through on a red tint, with the words in heading ink so they stay legible). Either syntax works for a deletion; `<ins>new</ins>` still needs literal HTML since Markdown has no native insertion syntax.

#### Data shape

- A `.split` or `.three-col` redline stacks old, new and the rationale in reading order when its box is narrow (below 32em for `.split`, 40em for `.three-col`: a half pane, a phone-width frame), the same form a portrait deck gets. On a slide, a stack that would overflow is held as the grid, so keep a paned redline short enough to stack (engineering/decisions/2026-11-03-responsive-tables.md)

### When to use

- **Verbatim text matters.** When the amendment is the language — legal clauses, regulatory paragraphs, contract terms. Paraphrasing would lose the exact words the parties are bound by.
- **Diff is the slide.** The inline `<ins>` and `<del>` markers are the editorial argument. The audience reads what changed by scanning the green and red inline marks, not by toggling between two blocks.
- **Why-this-matters trailer.** End with a single operational sentence explaining what the diff means for the team's work. The clause is the evidence; the trailer is the implication.

### When NOT to use

- **Code diffs.** For two code snippets side-by-side, use `compare-code`. redline is for natural language — legal, regulatory, contractual — not source code.
- **Paraphrased clauses.** If the quoted text isn't verbatim, the diff is meaningless. Either render the actual clause with its diff, or move to `compare-prose` for narrative comparison.
- **Long passage with one tiny diff.** If one word changed in a paragraph, quote only the affected sentence or two. A wall of unchanged text with one inline mark buries the change.

### Authoring

```markdown
<!-- @meta{redline} -->

## Headline naming the amendment.

`Citation reference · amendment name (year)`

> Verbatim language with <del>old wording</del> <ins>new wording</ins> inline so the diff reads cleanly.

- Why this matters
  - What the amendment changes in operational terms, in one sentence.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Clause diff heading.                   │
│                                         │
│  The original clause text with          │
│  ~~struck-through removals~~ and        │
│  __underlined insertions__ shown        │
│  inline in the prose stream.            │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `annotated` — annotated

Adds the why beside each edit.

```markdown
<!-- @meta{redline, class=annotated} -->

## annotated adds the why beside each edit.

`Cal. Civ. Code §1798.135 · amendment SB-362 (2024)`

> A business that <del>collects</del> <ins>collects, sells, or shares</ins><sup>1</sup> consumers' personal information shall provide <del>two or more</del> <ins>at least one</ins><sup>2</sup> designated method for submitting requests to opt-out, <ins>including, at minimum, a clear and conspicuous link on the homepage titled "Your Privacy Choices,"</ins><sup>3</sup> for use by consumers.

- Scope expansion
  - Collapses sale and sharing into one duty.
- Method floor
  - One method is now sufficient; previously two were required.
- Link mandate
  - Pins a uniform link title across all businesses.
```

#### `three-col` — three-col

Old, new, and why side by side.

```markdown
<!-- @meta{redline, class=three-col} -->

## three-col sets old, new, and why side by side.

`Cal. Civ. Code §1798.135 · amendment SB-362 (2024)`

> A business that collects consumers' personal information shall provide two or more designated methods for submitting requests to opt out of the sale of their personal information.

> A business that collects, sells, or shares consumers' personal information shall provide at least one designated method for submitting requests to opt-out, including a clear and conspicuous homepage link titled "Your Privacy Choices."

- Scope
  - Sale and sharing fold into one duty.
- Method floor
  - One method now suffices.
- Link title
  - Homepage label is mandatory and standardized.
```

#### `split` — split

Before and after in parallel.

```markdown
<!-- @meta{redline, class=split} -->

## split shows before and after in parallel.

`Cal. Civ. Code §1798.135 · amendment SB-362 (2024)`

> A business that collects consumers' personal information shall provide two or more designated methods for submitting requests to opt out of the sale of their personal information.

> A business that collects, sells, or shares consumers' personal information shall provide at least one designated method for submitting requests to opt-out, including a clear and conspicuous homepage link titled "Your Privacy Choices."

- Why this matters
  - The left column is the prior text; the right is the amendment. Reading across makes the scope expansion obvious.
```

#### `stacked` — stacked

Prior text struck above the current.

```markdown
<!-- @meta{redline, class=stacked} -->

## stacked strikes the prior text above the current.

`Cal. Civ. Code §1798.135 · amendment SB-362 (2024)`

> A business that collects consumers' personal information shall provide two or more designated methods for submitting requests to opt out of the sale of their personal information.

> A business that collects, sells, or shares consumers' personal information shall provide at least one designated method for submitting requests to opt-out, including a clear and conspicuous homepage link titled "Your Privacy Choices."

- Why this matters
  - Stacking keeps the reading order vertical when each passage is a full sentence or more.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- `compare-code` — the diff is source code, not natural language
- [`compare-prose`](#compare-prose) — two narrative alternatives, not verbatim amendments
- `state-chart` — the change is structural state, not text
- `obligation-matrix` — comparing many regimes against shared obligations

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/redline>


## split-compare

> Two options + verdict — dark frame on the left, 2-column option grid + a recommendation card on the right.

**Function** comparison · **Form** split · **Substance** structure

**Tags** `tradeoff` · `recommendation` · `contrast`

Use when a decision frames a binary choice and the recommendation must be unambiguous. Second top-level list item is always the preferred option (gets the accent badge). The verdict blockquote becomes a recommendation card with a corner tag, pinned across the bottom.

### Agent contract

**Capacity** ~2 items (over 2 overflows) — past that, decision / table. Exactly two by contract — the form IS a two-way choice, so there is no band to grow into. A split run paces ONE option per page and lands the verdict on its own closing page, carrying a derived “Option N of 2 · comparing …” signal.

**Density** aim ~14 words per item; past ~22 it reads as a wall of text — a terse point per line.

**By venue** (`venue:`, ~14 words each) it holds laptop ~2 · huddle ~2 · conference ~2 · hall ~2 items. At ~6 words each: 2 · 2 · 2 · 2. No venue goes past the Capacity max of 2, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `frame` | a line of `inline code` | no | Optional inline-code frame label above the heading (e.g. 'Decision Required'). |
| `heading` | a `## ` heading | yes | Decision framing in the dark left panel. |
| `context` | a paragraph | no | One-sentence context paragraph under the heading. |
| `options` | a list | yes | Exactly two top-level items. First is the alternative; second is the preferred option. |
| `verdict` | a `>` blockquote | no | The recommendation — one short sentence in a blockquote: the first top-level one, so a quote inside a raw `<div>`, a table or an option stays where it is, and a quote nested in the verdict stays in the verdict. The card tag defaults to RECOMMENDATION; an insight-* modifier in the slide's class (e.g. insight-verdict) renames it via the shared --insight-label seam. See lib/base/base.docs.md § Renaming the eyebrow. |
| `points` | a list nested 1 level under an item | no | Each option's points, one line per row. Rows stay parallel across the options. |

#### Common mistakes

- **Trying to rename the "RECOMMENDATION" tag by editing the blockquote text.** The tag text comes from the `--insight-label` CSS variable, set by an `insight-*` modifier class on the slide (e.g. `insight-verdict`) — not from anything inside the blockquote; editing the blockquote only changes the recommendation sentence, not its tag.
- **Leaving the frame label unwrapped in backticks.** The frame label is reassembled to the top of the dark panel regardless of its source position — placement doesn't matter. It must be backtick-wrapped, though: unwrapped plain text is instead captured as the intro paragraph, not the frame label.
- **Writing a second context paragraph, or a note under the options, and expecting it in the dark panel.** The dark panel takes the frame label, the heading and ONE context paragraph. Any other block (a second paragraph, a note, a table, a second blockquote) renders in the options zone, after the two cards and before the verdict, in source order; when the slide splits into pages, it follows the verdict on the closing page. Fold the extra context into the one paragraph, or keep it as a note under the options on purpose.
- **Setting a long deck-level `header:` or `footer:` on a deck that uses this layout.** The running header and footer stay on the dark rail they start on. Each holds one line; past that it ends in an ellipsis and the export reports it as a chrome cut (author-only, no reader pill). Measured at 16:9 the rail holds about 37 characters of header and 39 of footer; `panel-narrow` scales the rail and its chrome to about 30 and 31, `panel-wide` to about 49 and 50. Shorten it, or set a shorter one on these slides with `<!-- @meta{header="…"} -->` / `<!-- @meta{footer="…"} -->`.
- **Expecting a split-compare slide to drop the deck's `finish:`, or to show it on one side only.** The finish covers both sides. The options side has no fill, so the slide's finish shows under the cards, as on any other slide, and the rail is finished like an anchor slide: its solid dark field with the finish mixed for it, in screen and PDF alike. `backdrop: clear` clears behind the content on both sides and leaves the finish in their margins. The finish's corner mark is left off, since a split slide has no frame margin for it. `no-finish` keeps both sides plain.

### When to use

- **Binary decision with a recommendation.** The slide must close the question with one chosen path. Use when the audience needs both the trade-off and the verdict on one slide, not on two.
- **Comparable facts per option.** Each side carries 2–4 short bullets — the same kind of fact across both. Lopsided facts break the visual symmetry.
- **Verdict in one sentence.** The trailing blockquote is the recommendation distilled to a single line. Anything longer belongs in spoken commentary, not the recommendation card.

### When NOT to use

- **Three or more options.** split-compare is strictly two — first card is the alternative, second card is the preferred. For three options, use `verdict-grid` or successive `decision` slides.
- **No verdict.** The blockquote is mandatory. Without it the slide collapses to a comparison without a call — use `compare-prose` for that case.
- **Preferred on the left.** Layout convention pins the preferred option to the second (right) card. Putting the recommendation first breaks the reading flow and the accent badge lands on the wrong card.

### Authoring

```markdown
<!-- @meta{split-compare} -->

`Decision Required`

## Headline that frames the choice.

One-sentence context paragraph explaining the stakes.

- Alternative option
  - First fact about the alternative
  - Second fact about the alternative
- Preferred option
  - First fact about the preferred path
  - Second fact about the preferred path

> The recommendation in one decisive sentence.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  ┌────────────┐  ┌──────────────────┐   │
│  │ OPTION     │  │ Choice A         │   │
│  │ A vs B     │  └──────────────────┘   │
│  │            │  ┌──────────────────┐   │
│  │ verdict    │  │ Choice B         │   │
│  └────────────┘  └──────────────────┘   │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `panel-narrow` — panel-narrow

Narrows the dark frame to 0.8 of its width; the option grid takes the room.

```markdown
<!-- @meta{split-compare, class=panel-narrow} -->

`Decision Required`

## A narrow frame gives the options room.

Use it when each option carries three rows.

- Alternative option
  - First fact about the alternative
  - Second fact about the alternative
- Preferred option
  - First fact about the preferred path
  - Second fact about the preferred path

> The recommendation in one decisive sentence.
```

#### `panel-wide` — panel-wide

Widens the dark frame to 1.3 of its width; for a question that carries the argument.

```markdown
<!-- @meta{split-compare, class=panel-wide} -->

`Decision Required`

## A wide frame puts the question first.

Use it when the framing is the argument and each option is short.

- Alternative option
  - One fact
- Preferred option
  - One fact

> The recommendation in one decisive sentence.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **eyebrow** and **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- [`compare-prose`](#compare-prose) — the comparison is undecided — no verdict bar yet
- [`decision`](#decision) — the verdict slide that follows a separate comparison
- `split-panel` — the right side is findings, not paired options
- [`verdict-grid`](#verdict-grid) — three or more options scored against shared criteria

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/split-compare>


## table

> The table component — a GFM pipe table with a row capacity, autosplit, and the portrait card reshape.

**Function** comparison · **Form** ledger · **Substance** prose

**Tags** `tradeoff` · `ranking` · `assessment` · `reference`

Use when the table IS the slide. A plain markdown table on any slide already gets the house treatment; reach for this when the rows need a capacity budget, autosplit, focus axes, or the portrait reshape.

### Agent contract

**Capacity** ~4 rows (crowds past 6, overflows past 8) — past that, split across slides. The table density crowds past six rows.

**Density** aim ~12 words per row; past ~18 it reads as a wall of text — a few words per cell.

**By venue** (`venue:`, ~12 words each) it holds laptop ~8 · huddle ~8 · conference ~7 · hall ~3 rows. At ~6 words each: 8 · 8 · 7 · 6. No venue goes past the Capacity max of 8, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing what the table shows. |
| `table` | a table or an inline `<table>` | yes | Markdown table with a header row and 2+ data rows. Column alignment is markdown's own (`:---`, `:---:`, `---:`). |

#### Common mistakes

- **Writing a vague or duplicate first column, assuming it's just another data column.** When the table overflows a narrow box, the Fit Ladder reshapes it into row-cards (column headers become in-card labels) instead of clipping — the FIRST column becomes each card's title in that reshape, so it needs to be a genuinely identifying label per row. This happens automatically and needs no opt-in.
- **Expecting the first column's `**bold**` to show when the column is already emphasized as a row label.** The row-label emphasis sets the same weight and ink `**bold**` would, so bolding inside it is a no-op. `no-row-label` turns the emphasis off and hands the column back to you.
- **Hand-building cards or a second table for narrow screens.** A table that runs out of width already changes shape on its own: a record list becomes one card per row, a two-column table puts each label above its value, a quarterly or cross-tab table splits into blocks that repeat its row labels, an option table becomes one block per option, and a ranked list or a schedule becomes two-line rows. It switches only where the table genuinely breaks (a narrow pane, a portrait canvas, a phone), never on a full-width or half-pane 16:9 slide. Overrule a wrong guess with `table-cards`, `table-pairs`, `table-lists` (one block per column, for independent lists) or `no-table-reflow`; a slide's modifier reaches its panes, and a pane marker can name its own.
- **Reaching for a CSS override to make a short table fill the slide.** `table-fill` is the switch — it grows the table AND centers each cell in its band. The default hugs the rows and centers the block, so a three-row table reads as three rows rather than three rows stretched over a screen. The centering is `safe`: a table too long for its slide or pane keeps its header row at the top and clips at the bottom, never at both ends.

### When to use

- **The table IS the slide.** A plain markdown table on any slide already gets the house treatment — same type, rails, hairlines and zebra. Reach for `table` when the rows need what only a component can declare: a capacity budget, autosplit, the portrait card reshape, and the `row`/`col`/`cell` focus axes.
- **Three or more columns, or four or more rows.** `compare-prose` maxes out at two options with prose bodies. A table scales past that, as long as the cells stay short.
- **Cells are short phrases.** Each cell is a value, a phrase, or a state marker — not a paragraph. If the cells need sentences, use `verdict-grid` or `cards-stack`.
- **Stable column meaning.** Every row reads the same way across columns. Mixing column meanings row-to-row breaks the table's scannability.

### When NOT to use

- **Cells full of prose.** Long sentences in a cell wrap awkwardly and force the column wider. Move to `verdict-grid` for criteria with body text, or `cards-stack` for full prose rows.
- **More than 6 rows.** Past 6 rows the table crowds the slide. Split across two slides or summarize the rows that don't differentiate.
- **A table that only supports the prose around it.** Then it does not need this class at all — write the pipe table on a `content` or un-classed slide and the universal treatment styles it. The component is for a table that owns the slide.
- **Reaching for it when a specialist fits better.** Mostly pass/fail badges is `obligation-matrix` or `verdict-grid`; term/definition pairs are `glossary`; a dated plan is `roadmap`.

### Authoring

```markdown
<!-- @meta{table} -->

## Heading framing the comparison.

| Criterion | Option A | Option B | Option C |
| --- | --- | --- | --- |
| First criterion | Value | Value | Value |
| Second criterion | Value | Value | Value |
| Third criterion | Value | Value | Value |
```

### Anatomy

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

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`compare-prose`](#compare-prose) — exactly two options with prose bodies
- [`verdict-grid`](#verdict-grid) — options scored against criteria with pass/partial/fail badges
- `obligation-matrix` — many regimes compared against shared obligations
- `cards-stack` — each row needs full-prose breathing room rather than a tabular cell

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/table>


## verdict-grid

> Options scored against criteria as a verdict matrix.

**Function** comparison · **Form** grid · **Substance** structure

**Tags** `scorecard` · `ranking` · `prioritize` · `assessment`

Use to evaluate 2–4 options against the same set of criteria, with a check per criterion. Each card represents one option; each criterion is a check in a pill.

### Agent contract

**Capacity** ~3 items (crowds past 4, overflows past 5) — past that, table / split across slides. The cards crowd and the criteria pills lose legibility past four; a split run spotlights ONE option per page and carries a derived “Option N of M · comparing …” signal so the atomized tiers still read as a compared set (§0b connected members).

**Density** aim ~12 words per item; past ~18 it reads as a wall of text — a verdict card is a label plus its criteria, not prose.

**By venue** (`venue:`, ~12 words each) it holds laptop ~5 · huddle ~4 · conference ~4 · hall ~3 items. At ~6 words each: 5 · 5 · 5 · 4. No venue goes past the Capacity max of 5, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the choice. |
| `options` | a list | yes | One outer li per option, lead with the option name (`- Option name`). Then one inner li per criterion, each led by a state marker ([x]/[-]/[!]/[?]/[ ]/[/]) followed by a label of AT MOST TWO WORDS; the check and the label are drawn as one pill. Criteria are shared across every option, in the same order. The last option renders as the focal verdict. |
| `rationale` | a list nested 1 level under an item | yes | REQUIRED. The final inner li of every option carries NO state marker — one short prose line giving the verdict for that option. This content line is what fills the card; omit it and the card renders empty below the criteria. |

#### Common mistakes

- **Writing `[ ]` for a criterion that was assessed and NOT met.** `[ ]` is the open ring — "not assessed yet" — in every layout, verdict-grid included. A criterion that was assessed and failed is `[!]`, the red cross; one that does not apply to this option is `[/]`; a partial pass is `[-]`. The marker is the answer, and it means the same on every slide of the deck.
- **Putting the recommended option first instead of last.** The focal-verdict treatment is applied to the LAST option card, not whichever one the author considers the pick — order the option you want to recommend so it's written last.

### When to use

- **Two to four options.** Each card is one option; the grid keeps two cards per row. Past four options the cards crowd and the criteria pills lose legibility.
- **Shared criteria across cards.** Every option is scored on the same set of criteria, in the same order. Drifting criteria between cards defeats the at-a-glance scan the layout exists for.
- **Two-word criteria.** Each criterion is a state marker (`[x]` yes · `[-]` partial · `[!]` no · `[?]` unknown · `[ ]` not assessed · `[/]` not applicable, shared with `checklist` and `obligation-matrix`) plus a label of at most two words — `Residency`, `Self-serve`, `SOC 2` — drawn together as one pill. The pill is chrome that must scan in a glance.
- **A rationale line is required.** Every option ends with one final inner bullet that carries NO marker — a short prose verdict for that option. It is the body that fills the card, and the last option renders as the focal, recommended verdict.

### When NOT to use

- **Exactly two options.** Two options with shared criteria belong in `compare-prose` or `split-compare`. verdict-grid earns its layout at 3+ options.
- **No rationale line.** Every option must end with a marker-less prose line — the verdict for that card. Omit it and the card renders empty below the criteria, and the focal last card has nothing to recommend. The rationale is required, not optional.
- **Criterion longer than two words.** The text after the marker is a pill's label, not a sentence — two words at most (`Residency`, `Self-serve`). A sentence on a criterion line breaks the row scan; prose belongs only on the final rationale line.
- **Cards with different criteria.** When each option needs its own criteria list, the comparison fails — use `cards-stack` so each card has full prose breathing room instead.

### Authoring

```markdown
<!-- @meta{verdict-grid} -->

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

### Anatomy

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

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`compare-prose`](#compare-prose) — exactly two options with prose bodies
- [`split-compare`](#split-compare) — two options with a bottom verdict bar
- `obligation-matrix` — many regimes scored on shared obligations in a table
- [`table`](#table) — cells are textual values, not state markers
- `checklist` — one set of criteria, not many options against them

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/comparison/verdict-grid>


## cycle

> A closed loop of 3-6 stages that returns to its start — for a process with no beginning or end, where the last stage feeds the first.

**Function** progression · **Form** timeline · **Substance** structure

**Tags** `process` · `workflow` · `retrospective`

Use when the sequence is CIRCULAR: a natural cycle, a feedback loop, a recurring phase. A linear process with a real start and finish is list-steps; a cycle's whole point is the return.

### Agent contract

**Capacity** ~4 items (crowds past 5, overflows past 6) — past that, list-steps / split across slides. Under three there is no loop to read; past six the ring crowds; a split run paces ONE stage per page and closes with a derived “back to {stage 1}” signal (§0b connected members).

**Density** aim ~12 words per item; past ~18 it reads as a wall of text — a stage is a name plus one clause, not a paragraph.

**By venue** (`venue:`, ~12 words each) it holds laptop ~5 · huddle ~5 · conference ~4 · hall ~3 items. At ~6 words each: 6 · 6 · 6 · 4. Ending in a `> …` callout (~12 words): 5 · 3 · 2 · 2. No venue goes past the Capacity max of 6, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the cycle. |
| `eyebrow` | a line of `inline code` | no | Optional label above the heading. |
| `stages` | a list | yes | Each list item is one stage in the loop. Top bullet = stage name (auto-bold); one nested bullet = a single clause of body. Read clockwise; the last stage returns to the first. |
| `body` | a list nested 1 level under an item | no | Body lines nested under an item. `-` or `1.` read the same here: the layout draws them as the item's plain body lines, so the engine hands it a `ul` either way. A list nested a level below is not part of the design: lint warns (`list-depth-unsupported`). |

#### Common mistakes

- **Expecting `1.` to number the stages.** A cycle has no start, so it never numbers its stages: `1.` and `-` render the same ring, chevrons and return arc (the list contract hands the layout one list either way). Put the order in the stage names if it matters.
- **Assuming the eyebrow follows the after-heading pattern used by `title`/`closing`.** cycle has no eyebrow-specific CSS — it inherits the shared before-heading rule (base.modifiers.css): the inline-code eyebrow paragraph must sit directly BEFORE the `## heading`, not after it, or the masthead lift re-seats it as the italic, secondary-color subtitle instead of the intended eyebrow kicker.

### When to use

- **The sequence is circular.** When the last stage feeds the first and there is no true beginning — a natural cycle, a feedback loop, a recurring season. The return is the point; a layout with a start and end would misrepresent it.
- **Three to six stages.** Under three there is no loop to trace; past six the ring crowds and the return arc loses force. Merge adjacent stages or move to list-steps.
- **Each stage is a name plus a clause.** A stage carries a short name (auto-bold) and one clause of body. Richer per-stage descriptions belong in list-steps; a bare list of names belongs in list.

### When NOT to use

- **A linear process.** If the sequence has a real start and a real end, use list-steps — the numbered spine promises exactly that order. The cycle's closed loop mis-cues a one-way process as recurring.
- **More than six stages.** Past six the ring crowds and the descriptions shrink below legibility. Keep the six load-bearing stages here and push the detail to list-steps or a second slide.
- **Parallel options.** If the items are alternatives the audience weighs rather than stages that flow into each other, use cards-grid or verdict-grid. The arrows here read as causation, not choice.

### Authoring

```markdown
<!-- @meta{cycle} -->

## The heading names the loop.

- First stage
  - One clause saying what happens here.
- Second stage
  - One clause saying what happens here.
- Third stage
  - One clause saying what happens here.
- Fourth stage
  - One clause saying what happens here.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`list-steps`](#list-steps) — the process is linear — a real start and finish, not a loop
- `timeline-list` — events fixed to dates rather than a repeating cycle
- `diagram` — the loop has branches or feedback into non-adjacent stages

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/progression/cycle>


## list-steps

> Horizontal row of ordered step cards, each with a full description body (the `vertical` variant stacks them instead).

**Function** progression · **Form** timeline · **Substance** structure

**Tags** `process` · `walkthrough` · `planning`

Use for richer sequential processes where each step needs a paragraph rather than a label. More verbose than timeline; more structured than a plain ordered list.

### Agent contract

**Capacity** ~4 items (over 5 overflows) — past that, timeline-list / split across slides. Past five steps the row crowds and a split paces one step per page; a split run paces ONE step per page and carries a derived “next: …” signal (§0b connected members).

**Density** aim ~14 words per item; past ~22 it reads as a wall of text — one sentence per step, not a paragraph. The strip gives every card the tallest card's height, so one long step tightens the whole row, and a body that outgrows the card spills past its bottom edge and is clipped at the stage.

**By venue** (`venue:`, ~14 words each) it holds laptop ~5 · huddle ~4 · conference ~4 · hall ~3 items. At ~6 words each: 5 · 5 · 5 · 5. Ending in a `> …` callout (~14 words): 5 · 3 · 2 · 1. No venue goes past the Capacity max of 5, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading naming the process. |
| `steps` | a list | yes | Ordered list; each li is one step and gets a step number, a tag in the card's top-left corner in that step's own categorical color (`card-tag-accent` puts one accent color on every step; `card-tag-inline` sets the number as plain text above the title). The `1.` line is the step's TITLE and renders bold; its body goes on a nested `- ` line indented three spaces under it. A title and body on one line (`1. Freeze — two weeks before cutover`) renders the whole sentence as the bold title. |
| `body` | a list nested 1 level under an item | no | The step's body line, nested under its title. `-` or `1.` read the same here: the layout styles it as the card body. |

#### Variant decision rule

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

#### Common mistakes

- **Writing `-` and expecting STEP numbers.** `1.` numbers the cards (STEP 01, the badge and its counter); `-` renders the same cards and connectors with no number tag. Use `-` only when the steps genuinely have no order.
- **Writing a step's title and body on one line, e.g. `1. Freeze new integrations — two weeks before cutover, changes stop.`** The whole `1.` line is the step's title, so the sentence renders as one bold block with no body under it. Put the title on the `1.` line and the sentence on a nested line: `1. Freeze new integrations` then `   - Two weeks before cutover, changes stop.` `lattice lint` flags this (`list-steps-inline-body`) and `--fix` splits it. A whole sentence on the `1.` line with no nested body is flagged too, with no fix, because there is no point to split it at: write a short title and move the sentence under it.
- **Deleting or reordering a step and not re-reading the other steps' prose for a stale reference to its old position (e.g. "as covered in step 3").** The STEP/PHASE/… badge is generated purely from a CSS `counter()` on the `ol` position — it renumbers automatically, but any prose that names a step by number does not.

### When to use

- **Steps need a sentence each.** When each step carries a label plus a sentence of description. Lighter rosters of steps with short labels use the `timeline` variant; richer descriptions belong on the default cards.
- **Three to five steps.** Two steps wastes the layout's ledger feel; six begins to crowd. Group adjacent steps or split the process at a natural phase break.
- **Prefix word names the unit.** The default `STEP` prefix can swap to `PHASE`, `STAGE`, `MILESTONE`, `RANK`, or `TIER`. Pick the noun that matches how the audience already thinks about the process.

### When NOT to use

- **Light labels, no body.** If each step is a single label with no description, use the `timeline` variant (dots on a spine). The default step cards earn their chrome only when the body adds substance.
- **Parallel options.** If the rows are alternatives the audience compares, use `cards-grid` or `verdict-grid`. The numbered prefix here reads as sequence — using it for parallel items mis-cues the audience.
- **Author-typed step numbers.** Don't write `**STEP 01**` into the markdown. The badge is CSS-generated from the `ol` counter; manual numbering double-stamps and breaks on reordering.

### Authoring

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

### Anatomy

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

### Variants (component-specific)

#### `vertical` — vertical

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

#### `chevron` — chevron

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

#### `converge` — converge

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

#### `ghost` — ghost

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

#### `timeline` — timeline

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

#### `phase` — phase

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

#### `milestone` — milestone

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

#### `lettered` — lettered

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

#### `stage` — Stage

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

#### `rank` — Rank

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

#### `tier` — Tier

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

#### `roman` — Roman numerals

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

#### `capsule` — capsule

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

#### `no-step` — No step tags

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

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- `split-panel` — phase label + heading on the left, steps on the right
- `roadmap` — phased grid across multiple workstreams
- `list` — tenets or values (the `principles` variant) rather than a sequence; `list takeaway` for gating requirements rather than a sequence of actions
- `funnel` — a value-driven funnel with conversion percentages, rather than the qualitative `converge` variant

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/progression/list-steps>


