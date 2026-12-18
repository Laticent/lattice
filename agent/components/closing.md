# closing

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Final slide. Dark canvas mirror of title.

**Function** anchor · **Form** bookend · **Substance** prose

**Tags** `summary` · `takeaway` · `board-deck`

Last slide of every deck. Restates the takeaway or call-to-action. Drops the page number and keeps the deck's header and footer, by the anchor-chrome rule (engineering/decisions/2026-11-08-anchor-chrome.md) — the dark canvas signals "we're done." Add `spectrum` (mirrors `title`'s) when the deck itself is built on a multi-step color story worth echoing on the way out. The deck's `cover-layout: light` register repaints the front and back cover together on the deck's light canvas, in both color modes (`cover-light`; a slide opts out with `cover-inverse`). `light` alone sets a scheme and keeps the dark panel (lib/base/base.registers.docs.md § cover). Seven cover compositions (`cover-masthead`, `cover-ledger`, `cover-column`, `cover-label`, `cover-stage`, `cover-frame`, `cover-poster`) set how the heading block sits; the deck writes one with the same register's second word (`cover-layout: light column`) so both covers match, and `cover-centered` keeps one slide centered. A `cover-stage` or `cover-poster` heading holds about 60 characters; a longer one grows down from the top of the frame and overflows at the foot.

## Agent contract

**By venue** no count budget. A bookend: one heading and a line or two, with no repeated element to count.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `# ` heading or a `## ` heading | yes | Closing line — takeaway, thank-you, or call to action. Capped at `--measure-bookend-heading` (16em ≈ 33 characters), mirroring title; `text-wrap: balance` evens the lines. Override the token in front-matter `style:` — never hand-break with `<br>`. |
| `eyebrow` | a line of `inline code` | no | Optional category label. |
| `subtitle` | a paragraph | no | Optional supporting line. Capped at `--measure-bookend-lede` (26em ≈ 56 characters) — a reading measure, so a two-clause sign-off holds together instead of running the frame's ~90 characters. A trailing list's rows take the same measure. |

### Variant decision rule

- **default (no modifier).** A single-sentence takeaway or call-to-action closes the deck — the common case.
- **`qr`.** The audience should leave with a scannable link (docs URL, contact card) rather than just a text call-to-action. The code has one place on every closing: on a wide slide a fixed dock at the right, centered on the slide's height, with the copy beside it; on a square, tall or strip slide it stacks under the copy, above the footer. Every cover composition keeps its own layout beside it. A copy that does not fit above the code on a narrow slide moves its message to a page of its own, and the eyebrow, heading and code stay together on the cover.
- **`index`.** The closing is a reference/see-also list of multiple next steps or resources, not a single takeaway sentence. On a square, tall or strip slide its rows read at body size, not lede size: five two-line rows at lede size ran past the footer on a phone square. It is the one closing that splits: a list that still does not fit becomes an accent cover and its rows over as many pages as they need (`split.onlyVariant`). Any other closing stays one slide, however long.
- **`spectrum`.** `title` also carries `spectrum` — closes the bookend pair with the same generated gradient bar, echoing the deck's own multi-step color story one last time.
- **`cover-masthead`.** A heavy rule over the title, set left: the editorial cover. Usually set deck-wide with `cover-layout: masthead`, so the front cover matches.
- **`cover-ledger`.** A small-caps title over a double rule: the annual-report cover. Usually set deck-wide with `cover-layout: ledger`, so the front cover matches.
- **`cover-column`.** An accent column at the right edge, clear of the chrome bands; the title is set left and wraps short of it. Usually set deck-wide with `cover-layout: column`, so the front cover matches.
- **`cover-label`.** A gallery wall label: the title in the slide-title size, low on the left, under a hairline, with a quiet caption. Usually set deck-wide with `cover-layout: label`, so the front cover matches.
- **`cover-stage`.** The title at stage size, centered: the display role, for a keynote room. Usually set deck-wide with `cover-layout: stage`, so the front cover matches.
- **`cover-frame`.** The title boxed in a keyline that follows the preset's rule weight and style. Usually set deck-wide with `cover-layout: frame`, so the front cover matches.
- **`cover-poster`.** A giant title set left, heavy and tight: the poster cover. Usually set deck-wide with `cover-layout: poster`, so the front cover matches.

### Common mistakes

- **Eyebrow written as bold or plain text instead of inline code.** The eyebrow match is `h2 + p:has(> code:only-child)` — wrap it in backticks immediately after the heading; without the code span it falls through to the general italic subtitle rule instead of the eyebrow lifted above the heading.
- **The subtitle paragraph is authored before the eyebrow paragraph instead of after it.** The eyebrow match is an immediate-next-ELEMENT-sibling selector (`h2 + p:has(> code:only-child)`) — keep the source order heading → eyebrow → subtitle.
- **In the `index` variant, the leading reference key isn't wrapped in inline code, e.g. `docs — the component catalog` instead of leading with a backtick-wrapped key.** The `index` variant's mono reference-key styling (`section.closing.index :is(ul,ol) li code`) only applies to an actual `<code>` element — wrap the leading key in backticks so it renders as a mono chip, not plain text.
- **A `qr` closing with a long heading and a subtitle on a wide slide at `venue: hall`, or with `cover-poster` on a square.** The dock takes about a quarter of the slide's width, and the code never shrinks below its venue floor, so a three-line heading plus a subtitle overflows at hall and the export reports it. Keep a `qr` closing to a short heading and the caption, or drop the subtitle.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

## When to use

- **Last slide of every deck.** Closes the bookend pair with title. Restates the takeaway, the call to action, or the next-steps line. The dark canvas tells the audience visually that the presentation is over.
- **Single takeaway line.** The h2 is the slide. Keep it to one editorial line that summarizes the whole deck or names the action the audience should take. The eyebrow can carry a sub-line or link.
- **Accent modifier for emphasis.** Pair with the universal `accent` modifier to recolor the focal heading. Useful when the closing line is a quote or a key decision the deck has been building toward.

## When NOT to use

- **Multi-line heading.** Keep the closing line to one editorial sentence. The layout is centered and large — two-line closings get cramped and lose impact.
- **Header or footer overrides.** Don't blank the footer with an empty `footer=""` in the closing's record: it is the deck's standing note (a "Confidential", a copyright), and the last slide is often the one left on screen. Drop it on purpose with `no-footer`, or every band with `silent`.
- **Mid-deck closing.** If the audience needs a strong statement mid-deck, use `big-number` or `content` with the `dark` modifier. Reserving closing for the final slide preserves its bookend role.

## Authoring

```markdown
<!-- @meta{closing} -->

## Closing takeaway or call to action

`Optional eyebrow`
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│            [dark background]            │
│                                         │
│                 CLOSING                 │
│                                         │
│             Take this away              │
│                                         │
│                                         │
│                                         │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `qr` — qr

Scan to take the deck with you.

```markdown
<!-- @meta{closing, class=qr} -->

`closing qr`

## Leave a scannable takeaway behind.

- https://laticent.io/components/closing
- Scan to open `caption`
```

### `index` — index

Ends on a reference list — see also, next steps.

```markdown
<!-- @meta{closing, class=silent index} -->

## Where to go next.

`Next steps`

- `docs` — the component catalog and authoring contracts
- `gallery` — every layout rendered in light and dark
- `studio` — compose and preview a deck in the browser
```

### `spectrum` — spectrum

Mirrors title's generated gradient bar — the deck's color story, one last time.

```markdown
<!-- @meta{closing, class=silent spectrum} -->

## The closing echoes the same six-step spectrum.

`Closing · spectrum`
```

### `cover-masthead` — cover-masthead

A heavy rule over the title, set left.

```markdown
<!-- @meta{closing, class=silent cover-masthead} -->

## The back cover composes as a masthead.

`anchor · closing · cover-masthead`
```

### `cover-ledger` — cover-ledger

A small-caps title over a double rule.

```markdown
<!-- @meta{closing, class=silent cover-ledger} -->

## The back cover composes as a ledger.

`anchor · closing · cover-ledger`
```

### `cover-column` — cover-column

An accent column at the right edge, the title set left.

```markdown
<!-- @meta{closing, class=silent cover-column} -->

## The back cover composes as a column.

`anchor · closing · cover-column`
```

### `cover-label` — cover-label

A gallery wall label: a smaller title low on the left under a hairline.

```markdown
<!-- @meta{closing, class=silent cover-label} -->

## The back cover composes as a label.

`anchor · closing · cover-label`
```

### `cover-stage` — cover-stage

A stage-size centered title.

```markdown
<!-- @meta{closing, class=silent cover-stage} -->

## Thank you.

`anchor · closing · cover-stage`
```

### `cover-frame` — cover-frame

The title boxed in a keyline.

```markdown
<!-- @meta{closing, class=silent cover-frame} -->

## The back cover composes as a frame.

`anchor · closing · cover-frame`
```

### `cover-poster` — cover-poster

A giant title set left.

```markdown
<!-- @meta{closing, class=silent cover-poster} -->

## Make it yours.

`anchor · closing · cover-poster`
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`title`](./title.md) — opens the deck — same dark-bookend chrome
- [`divider`](./divider.md) — mid-deck section breaks — same dark canvas
- [`big-number`](./big-number.md) — single emphatic statement mid-deck without the bookend signal

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/closing>
