# premise

> A framing claim beside a vertically centered ledger of parallel rows — a number, a term, a description, and a right-aligned note, each row colored by its own categorical hue.

**Function** statement · **Form** split · **Substance** series

**Tags** `onboarding` · `ranking` · `definition` · `overview`

Use when a deck needs to introduce an ORDERED vocabulary — a maturity ladder, a set of named stages, a ranked taxonomy — and wants one framing claim to sit beside the whole list at a glance, not one slide per term. The claim doesn't summarize the rows; it states why the ordering matters. Each row is a fixed four-part record: an index, the term, one description clause, and a short framing question or note, right-aligned. Both zones share the page's own background — unlike `split-panel`, there's no colored panel divide.

## Agent contract

**Capacity** ~4 items (crowds past 6, overflows past 8) — past that, split across slides (automatic) / list-tabular. Re-derivable, not an ad-hoc render: a premise element builder lives in tools/lib/calibrate-core.js, so `node tools/calibrate-capacity.js premise --family <f>` reproduces these. At 14 words a row (density.soft) landscape and square fit 6, portrait 2; shorter rows fit more (portrait 7 at 6 words), so `hard` is the short-row ceiling. Measured 2026-09-29 with rows that wrap; the old 9+ counted cut text. The basis is part of the number — a denser row lowers every ceiling — which is why the flat block stays the landscape budget and adapt.capacity tightens only the family that measured lower. These numbers moved once during review: an earlier cut of the reflow stacked each row into a three-line card, which cut the portrait ceiling to 4; keeping the row a row (term auto-sized rather than pinned to a fixed track) restored it to 6 and removed four gallery clips. premise shipped with no capacity block at all, so an over-long ledger could neither warn nor split; it just clipped.

**Density** aim ~14 words per item; past ~18 it reads as a wall of text — the description clause plus the trailing question, combined — not a sentence each.

**By venue** (`venue:`, ~14 words each) it holds laptop ~6 · huddle ~5 · conference ~4 · hall ~2 items. At ~6 words each: 8 · 8 · 4 · 3. No venue goes past the Capacity max of 8, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | The claim — why the ordering in the ledger matters, not a summary of it. |
| `lede` | a paragraph | yes | One-to-two sentence framing paragraph under the claim, naming the two axes or dimensions the ledger's rows walk. |
| `rows` | a list | yes | Each row is a NUMBERED item: the term on the item's own line, then exactly two nested bullets — the description clause, then a short framing question. The ordinal is a CSS counter (never author-typed, so rows renumber on reorder) and the term bolds automatically. 3-8 rows; each is colored by its own slot in the theme's categorical palette. |
| `parts` | a list nested 1 level under an item | no | The row's parts, nested under its claim. `-` or `1.` read the same here. |

### Common mistakes

- **Writing the row inline — `1. **Term** — clause, *question?*` — instead of the term with two nested bullets.** Each row is a numbered item whose own line is the term, followed by exactly two nested bullets: the description clause, then the framing question. The term bolds itself and the number is generated, so type neither.
- **Omitting the framing question, expecting the row to still read as a peer of its siblings.** Without a question, the description simply takes the row's width, so nothing misaligns — but the row reads unfinished next to rows that ask one. Give every row its question.
- **Long terms and long clauses on the same row.** The term column sizes itself to the LONGEST term on the slide and the claim rail narrows (34% down to 26%) to make room, so a two-word term like `Stakeholder management` fits. When a row's description and question no longer share one line, the question drops under the description instead of either being cut. Past that, only a term wider than 40% of the ledger, or a clause wider than its whole column, still ends in an ellipsis — keep terms to one or two words and the clause to one short sentence.

### Data shape

- Rows should be authored in the ranking's natural order (lowest to highest, or first to last) — the row order IS the categorical color order.
- Up to eight rows are colored from the categorical palette before hues repeat; past eight, split into two slides.

## When to use

- **An ordered vocabulary needs one overview slide.** A maturity ladder, a named set of stages, a ranked taxonomy — anything with 3-8 ordered terms that deserves a single at-a-glance slide before the deck dives into each one individually.
- **The claim explains the ORDER, not the list.** The heading + lede earn their place by saying why the ranking matters ("growth is a change in thinking, not title") — if there's nothing to claim about the ordering, a plain `list` serves better.
- **Every row shares the exact same four-part shape.** Index, term, one clause, one right-aligned note. A row that needs more than that (a nested sub-list, a multi-sentence description) has outgrown `premise` — reach for `cards-stack` or a per-term `split-panel proof` slide instead.

## When NOT to use

- **Rows with unequal structure.** Every row must carry all four segments in the same order. A row missing its trailing note, or with a two-clause description, breaks the ledger's scan rhythm — trim or pad it to match its siblings.
- **More than eight rows.** The categorical palette cycles at eight; past that, split into two premise slides by group rather than repeating hues.
- **The heading summarizes the rows instead of claiming something.** "Six cognitive verbs" restates the list; "growth is a change in thinking, not title" claims why the list matters. If the heading can't be argued with, it's a caption, not a premise.

## Authoring

```markdown
<!-- @meta{layout=premise} -->

## The claim the ledger exists to support.

One or two sentences naming the axes the rows below walk.

1. First term
   - A short clause describing it.
   - A question it answers?
2. Second term
   - A short clause describing it.
   - A question it answers?
3. Third term
   - A short clause describing it.
   - A question it answers?
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  The claim,      01 Term  clause  note  │
│  why the         02 Term  clause  note  │
│  order matters.  03 Term  clause  note  │
│                  04 Term  clause  note  │
│                  05 Term  clause  note  │
│                  06 Term  clause  note  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **eyebrow** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

## Related components

- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — the featured element deserves its own colored panel, not a shared background
- [`list-tabular`](../../inventory/list-tabular/list-tabular.docs.md) — the rows need MORE than four fields, or a header row naming the columns
- [`cards-stack`](../../inventory/cards-stack/cards-stack.docs.md) — each term needs its own multi-sentence body, not a one-clause row
- [`glossary`](../../inventory/glossary/glossary.docs.md) — the terms are unordered and there's no claim to make about their sequence

## Demo deck

See [premise.gallery.light.pdf](./premise.gallery.light.pdf) for rendered examples of every variant.
