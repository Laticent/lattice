# agenda

> Auto-numbered table of contents for the deck.

**Function** inventory · **Form** stack · **Substance** structure

**Tags** `agenda-setting` · `overview` · `onboarding` · `kickoff`

Use as the second slide of any multi-section deck. Numbers are generated; authors just write the section titles. Leave the list out and it fills itself: one item per `divider` slide, named by its heading, and an agenda repeated inside a section marks that section with `progress-N`. Three styles, each with its own job — the default `contents` (a contents page with optional page references), `circles` (a track of stops) and `checks` (done, here, ahead) — all compose with the `progress-N` 'you are here' modifier.

## Agent contract

**Capacity** ~4 items (over 6 overflows) — past that, split across slides. Past six sections the list crowds.

**Density** aim ~10 words per item; past ~16 it reads as a wall of text — a short agenda line, not a description.

**By venue** (`venue:`, ~10 words each) it holds laptop ~6 · huddle ~6 · conference ~6 · hall ~5 items. At ~6 words each: 6 · 6 · 6 · 5. No venue goes past the Capacity max of 6, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading — typically 'Agenda' or 'What we'll cover'. |
| `items` | a list | no | A list of section titles (`1.` or `-`; the list numbers itself). Leave it out and the agenda fills itself from the deck's `divider` headings. |

### Variant decision rule

- **default (no modifier).** A contents page with optional page references — the plainest, most document-like agenda look.
- **`circles`.** The agenda should read as a track of stops rather than a contents page — a more visual, presentation-room tone. Page references sit flush right, as on contents, without the dotted leader.
- **`checks`.** The deck has forward momentum and past sections should visibly tick off as done, with an arrow marking the current one.

### Common mistakes

- **Hand-typing the page number into the section title instead of a trailing inline-code page ref.** A page reference is a trailing `` `p.N` `` inline-code chip on the item line — text baked into the title itself doesn't get the right-aligned leader-dot treatment.
- **Ending a hand-written line with inline code that belongs to the title.** A line's LAST inline code is its right column (a page reference, or a tag such as `` `once` ``); any other code stays inline in the title. So a hand-written `` Ship only after `npm test` `` puts `npm test` in the right column: end the line with a word, or add a page reference after the code. A filled agenda that prints page numbers handles this itself, since its page number comes after the heading's code; with page numbers off, a heading that ends in code puts that code in the right column too.
- **Assuming `progress-N` alone changes which marker style (circles/checks) is used.** `progress-N` only marks which stop is current — it composes with a style variant but doesn't imply one; the default numbered `contents` look still applies unless you also add `circles` or `checks`.

## When to use

- **Second slide of the deck.** Right after the title, before the first section. Orients the audience and sets the cadence of what's coming.
- **Three to six sections.** Sweet spot is four. Past six sections the list crowds and the audience stops counting. Roll up or split the deck.
- **Let the dividers write it.** Write the agenda as a heading with no list and it fills itself: one numbered item per `divider` slide, named by the divider's heading (its closing period dropped), each with the page its section starts on. Placed inside a section, the same empty agenda also gets that section's `progress-N`. Front-matter `agenda:` sets the deck's style and turns the page numbers off (`agenda: circles no-pages`). Any list you write wins, so a hand-written agenda is never touched. With fewer than two dividers there is nothing to fill from, and `lattice lint` warns (`agenda-empty`).
- **The section rail and the page numbers.** When the deck draws its section rail and the agenda has one row per section, each row's dotted rule lights one dot, at that row's place along it: the rail, quietly, on the contents style. `with-rail` swaps it for the full rail in a right-aligned column, a gap left of the page number, or where the page number would sit; `no-rail` draws neither, and the two never show together. A filled agenda shows page numbers by default: `no-pages` drops them on one agenda, `with-pages` brings them back or numbers an agenda you wrote whose rows name the sections in order.
- **Reuse with progress variants.** Drop the same agenda between sections with `progress-N` to show how far through the deck the room is. Lightweight wayfinding.
- **Pick a style, optionally with page refs.** The default `contents` reads as a contents page; add `circles` or `checks` to change the marker. On `contents`, end an item with an inline-code page ref — e.g. `` `p.15` `` — to print a right-aligned page number with a leader; omit it for just number + title.

## When NOT to use

- **Sub-bullets per section.** The agenda is a wayfinder, not a treatment. If a section needs decomposition, that belongs on a section divider when the section opens — not here.
- **Typing the section numbers.** Do not write `01`, `02` into the items: the list numbers itself. Either list marker works (`1.` or `-`, the list contract renders both the same), so pick the one you type fastest and let the layout count.
- **Single-section decks.** If the deck has no sections to enumerate, skip the agenda. Empty wayfinding is more friction than no wayfinding.
- **More than six sections.** A single agenda slide holds up to six sections at a legible row height; beyond that the rows crowd the footer. Group related items under fewer headings, or split the agenda across two slides.

## Authoring

```markdown
<!-- @meta{agenda} -->

## What this deck covers.

1. First section title
2. Second section title
3. Third section title
4. Fourth section title
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Agenda heading.                        │
│                                         │
│  01  First section topic                │
│  02  Second section topic               │
│  03  Third section topic                │
│  04  Fourth section topic               │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `progress-1` — progress-1

Stop 1 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-1} -->

## progress-1 marks stop 1 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `progress-2` — progress-2

Stop 2 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-2} -->

## progress-2 marks stop 2 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `progress-3` — progress-3

Stop 3 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-3} -->

## progress-3 marks stop 3 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `progress-4` — progress-4

Stop 4 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-4} -->

## progress-4 marks stop 4 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `progress-5` — progress-5

Stop 5 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-5} -->

## progress-5 marks stop 5 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `progress-6` — progress-6

Stop 6 is current; the rest dim or wait.

```markdown
<!-- @meta{agenda, class=progress-6} -->

## progress-6 marks stop 6 as the current one.

1. One line per stop, ten words max `p.2`
2. Page references ride as inline code `p.5`
3. Six stops is the soft ceiling `p.9`
4. The progress variants mark the current stop `p.14`
5. Markers come as contents, circles or checks `p.18`
6. Past six stops, split the agenda `p.22`
```

### `circles` — Style · circles

Numbers become rings; current fills.

```markdown
<!-- @meta{agenda, class=circles progress-3} -->

## circles sets each number in a drawn ring.

1. The three marker styles share one anatomy
2. Numbers are the default
3. This variant swaps the marker
4. Progress still tracks the current stop
5. Five stops keep the demo honest
```

### `checks` — Style · checks

Done gets a tick, current an arrow.

```markdown
<!-- @meta{agenda, class=checks progress-3} -->

## checks ticks the stops already behind you.

1. The three marker styles share one anatomy
2. Numbers are the default
3. This variant swaps the marker
4. Progress still tracks the current stop
5. Five stops keep the demo honest
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`divider`](../../anchor/divider/divider.docs.md) — marking a section boundary without restating the menu
- [`list`](../../inventory/list/list.docs.md) — single-line takeaways — the `takeaway` variant
- [`title`](../../anchor/title/title.docs.md) — the slide immediately preceding the agenda

## Demo deck

See [agenda.gallery.light.pdf](./agenda.gallery.light.pdf) for rendered examples of every variant.
