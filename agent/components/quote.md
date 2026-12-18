# quote

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> A pulled quotation, centered, with attribution.

**Function** statement · **Form** canvas · **Substance** prose

**Tags** `pull-quote` · `quotation` · `showcase`

Use to land a phrase verbatim — customer voice, expert claim, mission statement. Keep under ~25 words. The quote IS the slide; the attribution is the supporting credit. `bare` drops the card, border, and quotation-mark glyphs for a plain, display-scale statement — a hook or cold-open line, not a sourced quotation. On a phone or tablet a quote that does not fit continues on the next page at the end of a sentence, each page a whole quote card, with the attribution on the last page; a single sentence longer than a page still clips.

## Agent contract

**By venue** no count budget. One quotation and its attribution per slide, so there is no repeated element to count.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `quotation` | a `>` blockquote | yes | The quoted text. |
| `attribution` | a paragraph | no | Attribution line below the quote. |

### Common mistakes

- **Writing the attribution as a second line inside the blockquote (`> quote text` then `> — Person`) instead of a separate paragraph after it.** The attribution slot is the paragraph AFTER the blockquote, not inside it — written inside, it inherits the blockquote's large italic quotation styling instead of the smaller attribution treatment.
- **Splitting the quotation across two paragraphs inside the blockquote.** The blockquote's opening/closing smart-quote glyphs decorate the blockquote as a whole, once — two paragraphs inside it both render at full quotation size with no visual distinction, instead of the single continuous quotation the layout expects.
- **The attribution written over two paragraphs: the name, then the role on its own line.** Since 2026-11-20 the first paragraph after the quotation is the attribution and the second is the slide's below-note, so a role line on its own renders as a note (`lattice lint` warns: `quote-note`). Put the role on the attribution line, `— Jane Doe, Head of Product`; write a second paragraph only when it is a note.

## When to use

- **Verbatim language matters.** When the audience needs to hear the words exactly as they were said — customer feedback, expert claim, regulatory text, mission statement. Paraphrasing would lose the impact.
- **One breath of reading.** Keep the quotation under ~25 words. The audience reads silently in one breath; longer than that and they're scanning, not feeling the words.
- **Attribution earns the quote.** Anonymous quotes feel weak. Attribute the speaker, their role, and the context ("Head of Product, Pilot Team 3" beats just "a customer"). The attribution is the credibility.

## When NOT to use

- **Paragraph-length quotes.** If the quote runs past 25 words, the slide is reading like a wall of text. Trim aggressively or use `split-panel pullquote` (gives the quote half the slide alongside spelled-out implications).
- **Multiple quotes per slide.** Two quotes on one canvas dilute both. The whole point is that one quote earns the whole slide. For a montage of customer voices, use successive quote slides.
- **Decorative quotes.** If the quote could be paraphrased without losing anything, the slide doesn't need to be a quote slide. Move the idea into `content` and skip the chrome.

## Authoring

```markdown
<!-- @meta{quote, title=Customer voice} -->

> The quoted sentence sits here, kept short enough to read in one breath.

— Person, Role
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│                                         │
│       "A pulled quote that fills        │
│        the center of the slide."        │
│                                         │
│          — Attribution, source          │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `bare` — bare

No card, no quotation marks — a plain display-scale line.

```markdown
<!-- @meta{quote, class=bare, title="The difference between a senior engineer…"} -->

> The difference between a senior engineer and a staff engineer isn't what they ship — it's how they think about what to ship.

*The question this framework answers*
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`split-panel`](./split-panel.md) — the quote needs implications spelled out alongside it
- [`content`](./content.md) — the language is paraphrasable — let prose carry it
- [`big-number`](./big-number.md) — the most memorable thing is a metric, not a phrase

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/quote>
