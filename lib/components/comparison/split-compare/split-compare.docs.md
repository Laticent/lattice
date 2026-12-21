# split-compare

> Two options + verdict — dark frame on the left, 2-column option grid + a recommendation card on the right.

**Function** comparison · **Form** split · **Substance** structure

**Tags** `tradeoff` · `recommendation` · `contrast`

Use when a decision frames a binary choice and the recommendation must be unambiguous. Second top-level list item is always the preferred option (gets the accent badge). The verdict blockquote becomes a recommendation card with a corner tag, pinned across the bottom.

## Agent contract

**Capacity** ~2 items (over 2 overflows) — past that, decision / table. Exactly two by contract — the form IS a two-way choice, so there is no band to grow into. A split run paces ONE option per page and lands the verdict on its own closing page, carrying a derived “Option N of 2 · comparing …” signal.

**Density** aim ~14 words per item; past ~22 it reads as a wall of text — a terse point per line.

**By venue** (`venue:`, ~14 words each) it holds laptop ~2 · huddle ~2 · conference ~2 · hall ~2 items. At ~6 words each: 2 · 2 · 2 · 2. No venue goes past the Capacity max of 2, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `frame` | a line of `inline code` | no | Optional inline-code frame label above the heading (e.g. 'Decision Required'). |
| `heading` | a `## ` heading | yes | Decision framing in the dark left panel. |
| `context` | a paragraph | no | One-sentence context paragraph under the heading. |
| `options` | a list | yes | Exactly two top-level items. First is the alternative; second is the preferred option. |
| `verdict` | a `>` blockquote | no | The recommendation — one short sentence in a blockquote: the first top-level one, so a quote inside a raw `<div>`, a table or an option stays where it is, and a quote nested in the verdict stays in the verdict. The card tag defaults to RECOMMENDATION; an insight-* modifier in the slide's class (e.g. insight-verdict) renames it via the shared --insight-label seam. See lib/base/base.docs.md § Renaming the eyebrow. |
| `points` | a list nested 1 level under an item | no | Each option's points, one line per row. Rows stay parallel across the options. |

### Common mistakes

- **Trying to rename the "RECOMMENDATION" tag by editing the blockquote text.** The tag text comes from the `--insight-label` CSS variable, set by an `insight-*` modifier class on the slide (e.g. `insight-verdict`) — not from anything inside the blockquote; editing the blockquote only changes the recommendation sentence, not its tag.
- **Leaving the frame label unwrapped in backticks.** The frame label is reassembled to the top of the dark panel regardless of its source position — placement doesn't matter. It must be backtick-wrapped, though: unwrapped plain text is instead captured as the intro paragraph, not the frame label.
- **Writing a second context paragraph, or a note under the options, and expecting it in the dark panel.** The dark panel takes the frame label, the heading and ONE context paragraph. Any other block (a second paragraph, a note, a table, a second blockquote) renders in the options zone, after the two cards and before the verdict, in source order; when the slide splits into pages, it follows the verdict on the closing page. Fold the extra context into the one paragraph, or keep it as a note under the options on purpose.
- **Setting a long deck-level `header:` or `footer:` on a deck that uses this layout.** The running header and footer stay on the dark rail they start on. Each holds one line; past that it ends in an ellipsis and the export reports it as a chrome cut (author-only, no reader pill). Measured at 16:9 the rail holds about 37 characters of header and 39 of footer; `panel-narrow` scales the rail and its chrome to about 30 and 31, `panel-wide` to about 49 and 50. Shorten it, or set a shorter one on these slides with `<!-- @meta{header="…"} -->` / `<!-- @meta{footer="…"} -->`.
- **Expecting a split-compare slide to drop the deck's `finish:`, or to show it on one side only.** The finish covers both sides. The options side has no fill, so the slide's finish shows under the cards, as on any other slide, and the rail is finished like an anchor slide: its solid dark field with the finish mixed for it, in screen and PDF alike. The `clear` mask (`finish: atrium clear`) clears behind the content on both sides and leaves the finish in their margins. The finish's corner mark is left off, since a split slide has no frame margin for it. `no-finish` keeps both sides plain.

## When to use

- **Binary decision with a recommendation.** The slide must close the question with one chosen path. Use when the audience needs both the trade-off and the verdict on one slide, not on two.
- **Comparable facts per option.** Each side carries 2–4 short bullets — the same kind of fact across both. Lopsided facts break the visual symmetry.
- **Verdict in one sentence.** The trailing blockquote is the recommendation distilled to a single line. Anything longer belongs in spoken commentary, not the recommendation card.

## When NOT to use

- **Three or more options.** split-compare is strictly two — first card is the alternative, second card is the preferred. For three options, use `verdict-grid` or successive `decision` slides.
- **No verdict.** The blockquote is mandatory. Without it the slide collapses to a comparison without a call — use `compare-prose` for that case.
- **Preferred on the left.** Layout convention pins the preferred option to the second (right) card. Putting the recommendation first breaks the reading flow and the accent badge lands on the wrong card.

## Authoring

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

## Anatomy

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

## Variants (component-specific)

### `panel-narrow` — panel-narrow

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

### `panel-wide` — panel-wide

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

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **eyebrow** and **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

## Related components

- [`compare-prose`](../../comparison/compare-prose/compare-prose.docs.md) — the comparison is undecided — no verdict bar yet
- [`decision`](../../comparison/decision/decision.docs.md) — the verdict slide that follows a separate comparison
- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — the right side is findings, not paired options
- [`verdict-grid`](../../comparison/verdict-grid/verdict-grid.docs.md) — three or more options scored against shared criteria

## Demo deck

See [split-compare.gallery.light.pdf](./split-compare.gallery.light.pdf) for rendered examples of every variant.
