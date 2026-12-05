# citation-card

> Single authoritative reference — heading + citation + verbatim quote + plain-English gloss.

**Function** evidence · **Form** canvas · **Substance** prose

**Tags** `citation` · `quotation` · `contract`

Use when one citation IS the slide. The blockquote carries the verbatim language; the trailing list explains what it means and what we must do about it. On a phone or tablet a card that does not fit splits instead of clipping: a cover takes the heading, the cite and the quote take the next page, and the gloss list moves to the page after. A quote longer than a page continues at the end of a sentence, with the cite above it again; a single sentence longer than a page still clips.

## Agent contract

**By venue** (`venue:`) its text holds laptop ~117+ · huddle ~79 · conference ~55 · hall ~31 words on a wide canvas. On a square canvas: laptop ~100 · huddle ~66 · conference ~40 · hall ~19. On a tall canvas: laptop ~46 · huddle ~29 · conference ~19 · hall ~15. On a strip canvas: laptop ~120 · huddle ~84 · conference ~60 · hall ~42. A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | Slide heading framing what the citation establishes. |
| `citation` | a line of `inline code` | yes | Inline-code paragraph with the citation reference (e.g. 'Cal. Civ. Code §1798.140(o) · CCPA/CPRA'). |
| `quotation` | a `>` blockquote | yes | Verbatim quote of the cited language. |
| `gloss` | a list | no | Optional plain-English interpretation. End with the action, `- What we must do` with it nested underneath: the last item with a nested body is the action callout. |
| `body` | a list nested 1 level under an item | no | Body lines under a gloss item, such as what the citation obliges you to do. |

### Variant decision rule

- **default (no modifier).** The default full treatment — heading, citation, quote, and gloss all get equal room.
- **`pull-quote`.** Only the single most operative phrase within a longer clause needs to be lifted and emphasized, not the whole provision.
- **`split`.** The quote and its plain-English reading should sit side by side rather than stacked.
- **`margin`.** The citation itself is secondary — hangs it in the gutter so the quote and gloss can dominate the canvas.
- **`triptych`.** Three distinct pieces — citation, plain reading, and required action — each deserve their own visual panel.

### Common mistakes

- **Placing the citation paragraph BEFORE the heading instead of after it.** Immediately after the heading (the documented placement) the citation paragraph stays in the flow and gets the dedicated accent-mono citation styling. Before the heading, it's captured as the shared masthead eyebrow (the kicker above the heading) instead — a different, generic treatment. Keep it after the heading, matching the skeleton.

## When to use

- **One citation carries the slide.** When a single statute, contract clause, regulation, or standard is doing the argumentative work. The citation IS the evidence; the slide gives it the room to be read.
- **Verbatim language matters.** Reach for citation-card when the exact wording is load-bearing — definitions, scope clauses, exception language. The blockquote preserves the language unmodified so the gloss can interpret it.
- **Audience needs the 'so what'.** The gloss list translates legalese into plain English and names the concrete action. Without it the slide is a quotation; with it the slide is a decision.

## When NOT to use

- **Multiple citations on one slide.** Stacking two or three statutes? Use statute-stack — citation-card gives canvas weight to a single authority.
- **Paraphrased 'quote'.** Rewriting the source? Drop the citation framing for content or a split-panel pullquote — citation-card is for verbatim language with attribution.
- **Gloss longer than the quote.** When the gloss runs three paragraphs, the citation is no longer the focus. Trim it to one sentence plus a `What we must do` action, or use content.
- **Plain gloss under the pull-quote variant.** The `pull-quote` variant shows only the action callout, the last item with a nested body — a one-line 'In plain English …' item does not show. Nest the action under its label, or use the default variant.

## Authoring

```markdown
<!-- @meta{layout=citation-card} -->

## Headline framing what this citation establishes.

`Citation reference · short name`

> Verbatim quotation of the cited language.

- Plain-English interpretation of what the language covers.
- What we must do
  - The concrete action this citation argues for.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Single authority heading.              │
│                                         │
│  ┌───────────────────────────────────┐  │
│  │ § Citation reference here         │  │
│  │ — full title of authority         │  │
│  │ Holding or principle gloss        │  │
│  └───────────────────────────────────┘  │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `pull-quote` — pull-quote

The operative phrase, lifted.

```markdown
<!-- @meta{layout=citation-card, class=pull-quote} -->

## pull-quote lifts the operative phrase.

`Cal. Civ. Code §1798.140(o) · CCPA/CPRA`

> Information that identifies, relates to, describes, is reasonably capable of being associated with, or could reasonably be linked, directly or indirectly, with a particular consumer or household.

- What we must do
  - Audit pixel inventory; treat household IDs as PI in DSAR workflows.
```

### `split` — split

Quote beside plain reading.

```markdown
<!-- @meta{layout=citation-card, class=split} -->

## split pairs the quote with its plain reading.

`Cal. Civ. Code §1798.140(ad) · CCPA/CPRA`

> "Sale" means selling, renting, releasing, disclosing, disseminating, making available, transferring, or otherwise communicating a consumer's personal information to a third party for monetary or other valuable consideration.

- The catch is "other valuable consideration."
  - Data-for-service swaps and ad-tech cookie syncs can qualify as sales even when no money changes hands.
```

### `margin` — margin

The cite in the gutter.

```markdown
<!-- @meta{layout=citation-card, class=margin} -->

## margin hangs the cite in the gutter.

`GDPR Art. 6(1)(f) · legitimate interests`

> Processing is lawful … only if necessary for the purposes of the legitimate interests pursued by the controller, except where such interests are overridden by the interests or fundamental rights … of the data subject.

- Two-part test.
  - Necessity first, then balancing against the data subject's rights. Document both halves.
```

### `triptych` — triptych

Three authorities abreast.

```markdown
<!-- @meta{layout=citation-card, class=triptych} -->

## triptych sets three authorities abreast.

`GDPR Art. 4(1) · definitions`

> 'Personal data' means any information relating to an identified or identifiable natural person.

- In plain English.
  - Any online identifier that can single out a person — IP address, cookie ID, device fingerprint.
- What we must do
  - Scope notice and retention to cover online identifiers, not just named-person records.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`statute-stack`](../../legal/statute-stack/statute-stack.docs.md) — two or three citations need to land on one slide
- [`quote`](../../statement/quote/quote.docs.md) — the source is a person, not a document
- [`split-panel`](../../statement/split-panel/split-panel.docs.md) — a quote with three or four implications
- [`content`](../../statement/content/content.docs.md) — the citation is one input among several in a prose argument

## Demo deck

See [citation-card.gallery.light.pdf](./citation-card.gallery.light.pdf) for rendered examples of every variant.
