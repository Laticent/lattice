# divider

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Section boundary slide. Dark canvas with a single heading.

**Function** anchor · **Form** divider · **Substance** prose

**Tags** `section-break` · `agenda-setting` · `walkthrough`

Marks the start of a major section. Use sparingly — every divider is a context switch for the audience. A 30-slide deck typically has 3-5 dividers; more becomes navigation noise. It keeps the deck's running header and its footer, the standing note (a "Confidential", a copyright), by the anchor-chrome rule (engineering/decisions/2026-11-08-anchor-chrome.md).

## Agent contract

**By venue** no count budget. A section marker: one heading and an optional line, with no repeated element to count.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `# ` heading or a `## ` heading | yes | Section name. Capped at `--measure-bookend-heading` (16em ≈ 33 characters); `text-wrap: balance` evens the lines. Left-aligned by default, so a short section name simply sits on one line and the cap never shows. Override the token in front-matter `style:` — never hand-break with `<br>`. |
| `eyebrow` | a line of `inline code` | no | Optional section number or category label above the heading. |

### Variant decision rule

- **default (no modifier).** A standard mid-deck section start — dark canvas, one heading, no extra chrome.
- **`numbered`.** The audience needs to know which section they are in — a long, multi-part deck where a running count belongs on the slide itself. `divider` and `divider light` share one series, so mixing them does not restart it.
- **`light`.** The section should open on the bright canvas instead of the dark panel, with its heading centered at h2 weight. It is a full section start: `light` chooses the divider's look, never whether it opens a section.
- **`qr`.** The divider itself should carry a scannable link — a resource specific to the section it's opening.

### Common mistakes

- **Eyebrow written as plain text instead of inline code, e.g. plain `Section 01` instead of a backtick-wrapped one.** Divider's eyebrow uses the shared before-heading rule `p:has(> code:only-child):has(+ h2)` (base.modifiers.css) — wrap it in backticks; without the code span it's just a plain paragraph with no eyebrow treatment at all.
- **Eyebrow paragraph placed AFTER the heading, copying the title/closing pattern.** Divider's eyebrow is the mirror image of title/closing's — it uses the BEFORE-heading rule (`p:has(> code:only-child):has(+ h2)`), not the after-heading one those two use. Keep it directly before `## Section name`; placed after, it still renders (via the separate after-heading rule) but as an italic secondary-color treatment, not the intended eyebrow kicker.
- **Reaching for `numbered` on a slide with no heading, or expecting it on a `title` / `closing`.** The mark rides the heading's `::after` — deliberately, because `section::after` is the engine's page number and `silent` / `no-pagination` null it. No heading, no numeral — and the counter still advances, so the next divider reads one higher and the series silently skips. The heading is a required slot here anyway. `numbered` is a divider modifier only: a bookend is not a section, so `title` and `closing` do not take it. Like every divider it keeps the deck's header and footer, so a `_footer:` caption reads there too. The mark's band is reserved, so a long heading can no longer climb into the numeral — it pins under the band with a constant 2.5cqi of clearance and grows downward instead, and far enough down the slide genuinely overflows and the export says so. `light` and `qr` need the band too: measured without it they collide at -15.2 and -85.3.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

## When to use

- **Major section starts.** Marks the boundary between two themed sections of the deck. The dark canvas is a strong context-switch signal — use it when the audience needs to re-orient.
- **Sparingly.** A 30-slide deck typically has 3-5 dividers. More becomes navigation noise; the signal weakens if every third slide is a divider.
- **With an eyebrow.** An inline-code paragraph above the heading stamps a section number or category label. Useful for serialized decks where the audience needs to remember which section they're in.
- **Light variant: the same section start on the bright canvas.** The `light` variant keeps the bright body-slide canvas and centers the heading at h2 weight. It changes how the divider looks, not what it does: a light divider opens a section like a dark one, and the rail, the agenda and the numbers count it. (Absorbed the standalone `subtopic` component on 2026-06-07.)

## When NOT to use

- **More than five per deck.** Each divider is a hard context switch. Too many dilutes the signal and slows the audience. Group related content under fewer sections instead.
- **Section title that doesn't earn a section.** If the next few slides aren't one unit, don't use a divider at all: every divider, light or dark, opens a section that the rail, the agenda and the numbers count. Put the heading on a content slide instead.
- **Header or footer overrides.** Don't blank them with an empty `header=""` or `footer=""` in the record. A divider keeps the deck's header and footer; drop one with `no-header` / `no-footer`, or all with `silent`.

## Authoring

```markdown
<!-- @meta{divider} -->

`Section 01`

## Section name
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│            [dark background]            │
│                                         │
│               SECTION 02                │
│                                         │
│            Section headline             │
│                                         │
│                                         │
│                                         │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `numbered` — numbered

Masthead — the running section number over a hairline, top-left.

```markdown
<!-- @meta{divider, class=silent numbered} -->

`divider numbered`

## The stamp counts this divider for you.
```

### `light` — light

Bright canvas, sentence-length heading; still a section start.

```markdown
<!-- @meta{divider, class=light} -->

`divider light`

## The light divider opens its section on the bright canvas.
```

### `qr` — qr

The payload bullet becomes a code.

```markdown
<!-- @meta{divider, class=qr} -->

`divider qr`

## The payload bullet becomes a scannable code.

- https://laticent.io/components/divider
- Scan for the divider's docs `caption`
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`title`](./title.md) — opens the deck — same dark-bookend chrome
- [`closing`](./closing.md) — closes the deck — completes the bookend trio

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/divider>
