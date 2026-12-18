# Lattice layouts — anchor, statement



> Opening, closing, section breaks, and the one-claim slides.



**Contents:** `closing` · `divider` · `title` · `topic` · `big-number` · `content` · `premise` · `quote` · `split-panel`



## closing

> Final slide. Dark canvas mirror of title.

**Function** anchor · **Form** bookend · **Substance** prose

**Tags** `summary` · `takeaway` · `board-deck`

Last slide of every deck. Restates the takeaway or call-to-action. Drops the page number and keeps the deck's header and footer, by the anchor-chrome rule (engineering/decisions/2026-11-08-anchor-chrome.md) — the dark canvas signals "we're done." Add `spectrum` (mirrors `title`'s) when the deck itself is built on a multi-step color story worth echoing on the way out. The deck's `cover-layout: light` register repaints the front and back cover together on the deck's light canvas, in both color modes (`cover-light`; a slide opts out with `cover-inverse`). `light` alone sets a scheme and keeps the dark panel (lib/base/base.registers.docs.md § cover). Seven cover compositions (`cover-masthead`, `cover-ledger`, `cover-column`, `cover-label`, `cover-stage`, `cover-frame`, `cover-poster`) set how the heading block sits; the deck writes one with the same register's second word (`cover-layout: light column`) so both covers match, and `cover-centered` keeps one slide centered. A `cover-stage` or `cover-poster` heading holds about 60 characters; a longer one grows down from the top of the frame and overflows at the foot.

### Agent contract

**By venue** no count budget. A bookend: one heading and a line or two, with no repeated element to count.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `# ` heading or a `## ` heading | yes | Closing line — takeaway, thank-you, or call to action. Capped at `--measure-bookend-heading` (16em ≈ 33 characters), mirroring title; `text-wrap: balance` evens the lines. Override the token in front-matter `style:` — never hand-break with `<br>`. |
| `eyebrow` | a line of `inline code` | no | Optional category label. |
| `subtitle` | a paragraph | no | Optional supporting line. Capped at `--measure-bookend-lede` (26em ≈ 56 characters) — a reading measure, so a two-clause sign-off holds together instead of running the frame's ~90 characters. A trailing list's rows take the same measure. |

#### Variant decision rule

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

#### Common mistakes

- **Eyebrow written as bold or plain text instead of inline code.** The eyebrow match is `h2 + p:has(> code:only-child)` — wrap it in backticks immediately after the heading; without the code span it falls through to the general italic subtitle rule instead of the eyebrow lifted above the heading.
- **The subtitle paragraph is authored before the eyebrow paragraph instead of after it.** The eyebrow match is an immediate-next-ELEMENT-sibling selector (`h2 + p:has(> code:only-child)`) — keep the source order heading → eyebrow → subtitle.
- **In the `index` variant, the leading reference key isn't wrapped in inline code, e.g. `docs — the component catalog` instead of leading with a backtick-wrapped key.** The `index` variant's mono reference-key styling (`section.closing.index :is(ul,ol) li code`) only applies to an actual `<code>` element — wrap the leading key in backticks so it renders as a mono chip, not plain text.
- **A `qr` closing with a long heading and a subtitle on a wide slide at `venue: hall`, or with `cover-poster` on a square.** The dock takes about a quarter of the slide's width, and the code never shrinks below its venue floor, so a three-line heading plus a subtitle overflows at hall and the export reports it. Keep a `qr` closing to a short heading and the caption, or drop the subtitle.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

### When to use

- **Last slide of every deck.** Closes the bookend pair with title. Restates the takeaway, the call to action, or the next-steps line. The dark canvas tells the audience visually that the presentation is over.
- **Single takeaway line.** The h2 is the slide. Keep it to one editorial line that summarizes the whole deck or names the action the audience should take. The eyebrow can carry a sub-line or link.
- **Accent modifier for emphasis.** Pair with the universal `accent` modifier to recolor the focal heading. Useful when the closing line is a quote or a key decision the deck has been building toward.

### When NOT to use

- **Multi-line heading.** Keep the closing line to one editorial sentence. The layout is centered and large — two-line closings get cramped and lose impact.
- **Header or footer overrides.** Don't blank the footer with an empty `footer=""` in the closing's record: it is the deck's standing note (a "Confidential", a copyright), and the last slide is often the one left on screen. Drop it on purpose with `no-footer`, or every band with `silent`.
- **Mid-deck closing.** If the audience needs a strong statement mid-deck, use `big-number` or `content` with the `dark` modifier. Reserving closing for the final slide preserves its bookend role.

### Authoring

```markdown
<!-- @meta{closing} -->

## Closing takeaway or call to action

`Optional eyebrow`
```

### Anatomy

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

### Variants (component-specific)

#### `qr` — qr

Scan to take the deck with you.

```markdown
<!-- @meta{closing, class=qr} -->

`closing qr`

## Leave a scannable takeaway behind.

- https://laticent.io/components/closing
- Scan to open `caption`
```

#### `index` — index

Ends on a reference list — see also, next steps.

```markdown
<!-- @meta{closing, class=silent index} -->

## Where to go next.

`Next steps`

- `docs` — the component catalog and authoring contracts
- `gallery` — every layout rendered in light and dark
- `studio` — compose and preview a deck in the browser
```

#### `spectrum` — spectrum

Mirrors title's generated gradient bar — the deck's color story, one last time.

```markdown
<!-- @meta{closing, class=silent spectrum} -->

## The closing echoes the same six-step spectrum.

`Closing · spectrum`
```

#### `cover-masthead` — cover-masthead

A heavy rule over the title, set left.

```markdown
<!-- @meta{closing, class=silent cover-masthead} -->

## The back cover composes as a masthead.

`anchor · closing · cover-masthead`
```

#### `cover-ledger` — cover-ledger

A small-caps title over a double rule.

```markdown
<!-- @meta{closing, class=silent cover-ledger} -->

## The back cover composes as a ledger.

`anchor · closing · cover-ledger`
```

#### `cover-column` — cover-column

An accent column at the right edge, the title set left.

```markdown
<!-- @meta{closing, class=silent cover-column} -->

## The back cover composes as a column.

`anchor · closing · cover-column`
```

#### `cover-label` — cover-label

A gallery wall label: a smaller title low on the left under a hairline.

```markdown
<!-- @meta{closing, class=silent cover-label} -->

## The back cover composes as a label.

`anchor · closing · cover-label`
```

#### `cover-stage` — cover-stage

A stage-size centered title.

```markdown
<!-- @meta{closing, class=silent cover-stage} -->

## Thank you.

`anchor · closing · cover-stage`
```

#### `cover-frame` — cover-frame

The title boxed in a keyline.

```markdown
<!-- @meta{closing, class=silent cover-frame} -->

## The back cover composes as a frame.

`anchor · closing · cover-frame`
```

#### `cover-poster` — cover-poster

A giant title set left.

```markdown
<!-- @meta{closing, class=silent cover-poster} -->

## Make it yours.

`anchor · closing · cover-poster`
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`title`](#title) — opens the deck — same dark-bookend chrome
- [`divider`](#divider) — mid-deck section breaks — same dark canvas
- [`big-number`](#big-number) — single emphatic statement mid-deck without the bookend signal

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/closing>


## divider

> Section boundary slide. Dark canvas with a single heading.

**Function** anchor · **Form** divider · **Substance** prose

**Tags** `section-break` · `agenda-setting` · `walkthrough`

Marks the start of a major section. Use sparingly — every divider is a context switch for the audience. A 30-slide deck typically has 3-5 dividers; more becomes navigation noise. It keeps the deck's running header and its footer, the standing note (a "Confidential", a copyright), by the anchor-chrome rule (engineering/decisions/2026-11-08-anchor-chrome.md).

### Agent contract

**By venue** no count budget. A section marker: one heading and an optional line, with no repeated element to count.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `# ` heading or a `## ` heading | yes | Section name. Capped at `--measure-bookend-heading` (16em ≈ 33 characters); `text-wrap: balance` evens the lines. Left-aligned by default, so a short section name simply sits on one line and the cap never shows. Override the token in front-matter `style:` — never hand-break with `<br>`. |
| `eyebrow` | a line of `inline code` | no | Optional section number or category label above the heading. |

#### Variant decision rule

- **default (no modifier).** A standard mid-deck section start — dark canvas, one heading, no extra chrome.
- **`numbered`.** The audience needs to know which section they are in — a long, multi-part deck where a running count belongs on the slide itself. `divider` and `divider light` share one series, so mixing them does not restart it.
- **`light`.** The section should open on the bright canvas instead of the dark panel, with its heading centered at h2 weight. It is a full section start: `light` chooses the divider's look, never whether it opens a section.
- **`qr`.** The divider itself should carry a scannable link — a resource specific to the section it's opening.

#### Common mistakes

- **Eyebrow written as plain text instead of inline code, e.g. plain `Section 01` instead of a backtick-wrapped one.** Divider's eyebrow uses the shared before-heading rule `p:has(> code:only-child):has(+ h2)` (base.modifiers.css) — wrap it in backticks; without the code span it's just a plain paragraph with no eyebrow treatment at all.
- **Eyebrow paragraph placed AFTER the heading, copying the title/closing pattern.** Divider's eyebrow is the mirror image of title/closing's — it uses the BEFORE-heading rule (`p:has(> code:only-child):has(+ h2)`), not the after-heading one those two use. Keep it directly before `## Section name`; placed after, it still renders (via the separate after-heading rule) but as an italic secondary-color treatment, not the intended eyebrow kicker.
- **Reaching for `numbered` on a slide with no heading, or expecting it on a `title` / `closing`.** The mark rides the heading's `::after` — deliberately, because `section::after` is the engine's page number and `silent` / `no-pagination` null it. No heading, no numeral — and the counter still advances, so the next divider reads one higher and the series silently skips. The heading is a required slot here anyway. `numbered` is a divider modifier only: a bookend is not a section, so `title` and `closing` do not take it. Like every divider it keeps the deck's header and footer, so a `_footer:` caption reads there too. The mark's band is reserved, so a long heading can no longer climb into the numeral — it pins under the band with a constant 2.5cqi of clearance and grows downward instead, and far enough down the slide genuinely overflows and the export says so. `light` and `qr` need the band too: measured without it they collide at -15.2 and -85.3.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

### When to use

- **Major section starts.** Marks the boundary between two themed sections of the deck. The dark canvas is a strong context-switch signal — use it when the audience needs to re-orient.
- **Sparingly.** A 30-slide deck typically has 3-5 dividers. More becomes navigation noise; the signal weakens if every third slide is a divider.
- **With an eyebrow.** An inline-code paragraph above the heading stamps a section number or category label. Useful for serialized decks where the audience needs to remember which section they're in.
- **Light variant: the same section start on the bright canvas.** The `light` variant keeps the bright body-slide canvas and centers the heading at h2 weight. It changes how the divider looks, not what it does: a light divider opens a section like a dark one, and the rail, the agenda and the numbers count it. (Absorbed the standalone `subtopic` component on 2026-06-07.)

### When NOT to use

- **More than five per deck.** Each divider is a hard context switch. Too many dilutes the signal and slows the audience. Group related content under fewer sections instead.
- **Section title that doesn't earn a section.** If the next few slides aren't one unit, don't use a divider at all: every divider, light or dark, opens a section that the rail, the agenda and the numbers count. Put the heading on a content slide instead.
- **Header or footer overrides.** Don't blank them with an empty `header=""` or `footer=""` in the record. A divider keeps the deck's header and footer; drop one with `no-header` / `no-footer`, or all with `silent`.

### Authoring

```markdown
<!-- @meta{divider} -->

`Section 01`

## Section name
```

### Anatomy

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

### Variants (component-specific)

#### `numbered` — numbered

Masthead — the running section number over a hairline, top-left.

```markdown
<!-- @meta{divider, class=silent numbered} -->

`divider numbered`

## The stamp counts this divider for you.
```

#### `light` — light

Bright canvas, sentence-length heading; still a section start.

```markdown
<!-- @meta{divider, class=light} -->

`divider light`

## The light divider opens its section on the bright canvas.
```

#### `qr` — qr

The payload bullet becomes a code.

```markdown
<!-- @meta{divider, class=qr} -->

`divider qr`

## The payload bullet becomes a scannable code.

- https://laticent.io/components/divider
- Scan for the divider's docs `caption`
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`title`](#title) — opens the deck — same dark-bookend chrome
- [`closing`](#closing) — closes the deck — completes the bookend trio

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/divider>


## title

> Opening slide. Dark canvas, centered, no chrome.

**Function** anchor · **Form** bookend · **Substance** prose

**Tags** `pitch` · `board-deck` · `showcase` · `kickoff`

First slide of every deck. Sets the topic and the visual tone. Drops the running header and the page number, and keeps the deck's footer, its standing note (a "Confidential" or a copyright), by the anchor-chrome rule (engineering/decisions/2026-11-08-anchor-chrome.md). `silent` drops every band in one token. On a phone, a title whose lede runs past the page splits: the cover keeps the eyebrow, the title and the deck's footer, and the lede (with anything authored after it) takes one page of its own on the same canvas; a lede longer than that page still clips, and the export says so. A title that fits never splits (engineering/decisions/2026-10-28-fit-everywhere-model.md §25). Add `spectrum` when the deck itself is built on a multi-step color story (a level system, a spectrum of stages) worth echoing here. The deck's `cover-layout: light` register repaints the front and back cover together on the deck's light canvas, in both color modes (`cover-light`; a slide opts out with `cover-inverse`). `light` alone sets a scheme and keeps the dark panel (lib/base/base.registers.docs.md § cover). Seven cover compositions (`cover-masthead`, `cover-ledger`, `cover-column`, `cover-label`, `cover-stage`, `cover-frame`, `cover-poster`) set how the heading block sits; the deck writes one with the same register's second word (`cover-layout: light column`) so both covers match, and `cover-centered` keeps one slide centered. A `cover-stage` or `cover-poster` heading holds about 60 characters; a longer one grows down from the top of the frame and overflows at the foot.

### Agent contract

**By venue** no count budget. A bookend: one heading and a line or two, with no repeated element to count.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `# ` heading | yes | Deck title. Capped at `--measure-bookend-heading` (16em ≈ 33 characters) so a long title composes as a block rather than a full-width banner; `text-wrap: balance` evens the lines. Override the token in front-matter `style:` — never hand-break with `<br>`. |
| `eyebrow` | a line of `inline code` | no | Optional category label rendered above the h1 (authored as an inline-code paragraph immediately after the h1; flex `order` lifts it above). |
| `subtitle` | a paragraph | no | Optional plain-paragraph subtitle below the h1. Uncapped — title's subtitle is a single tagline, unlike closing's, which takes `--measure-bookend-lede`. |

#### Common mistakes

- **Eyebrow written as bold or plain text instead of inline code, e.g. `**Category · Date**`.** Wrap the eyebrow paragraph in backticks. The eyebrow CSS matches `h1 + p:has(> code:only-child)`; without the code span the paragraph falls through to the general subtitle rule instead — it still renders styled, just as a second subtitle line, not the eyebrow lifted above the h1.
- **The subtitle paragraph is authored before the eyebrow paragraph instead of after it.** The eyebrow match is an immediate-next-ELEMENT-sibling selector (`h1 + p:has(> code:only-child)`) — it only counts element siblings, so an HTML comment between the h1 and the eyebrow is harmless, but another paragraph is not. Keep the source order heading → eyebrow → subtitle.
- **Inline emphasis (`**bold**`, `_italic_`) inside the h1 itself.** Keep the h1 to plain text. The centered, oversized type already carries full weight — nested emphasis at that scale reads as noise, not emphasis.
- **Trying to author the spectrum bar as a markdown `---`/`***` rule instead of the `spectrum` class.** Every top-level `hr` token in a slide body is the slide separator (it splits the deck into a new slide) — there is no way to hand-author a literal rule element here. Add the `spectrum` class instead; the bar is CSS-generated.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

### When to use

- **First slide of every deck.** Sets topic, audience, and visual tone in one glance. The dark canvas anchors the deck visually so subsequent slides feel like a continuous document.
- **Brand or section bookends.** Pair with `divider` (mid-deck section breaks) and `closing` (the final slide) for the full anchor trio. All three share the dark-bookend treatment.
- **Pitch and proposal openings.** When the audience needs the headline and the framing line before any data. The subtitle paragraph is where the framing line goes.

### When NOT to use

- **Mid-deck statements.** Use `big-number` or `content` for emphatic statements inside a deck. Reaching for the title chrome mid-deck breaks the bookend signal.
- **Multi-line h1.** Keep the h1 to one editorial line. The layout is centered and large — two-line titles get cramped and lose impact.
- **Header or footer overrides.** Don't blank the footer with an empty `footer=""` in a title slide's record. The footer is the deck's standing note (a "Confidential", a copyright), and a cover is where a reader most expects it. Drop it on purpose with `no-footer`, or every band with `silent`.

### Authoring

```markdown
<!-- @meta{title} -->

# Deck title goes here

`Category · Date or audience`

One-line subtitle that frames the deck.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│            [dark background]            │
│                                         │
│              EYEBROW LABEL              │
│                                         │
│           Display Title Here            │
│           Subtitle or tagline           │
│                                         │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `spectrum` — spectrum

A generated gradient bar below the subtitle, in the theme's own six-step palette.

```markdown
<!-- @meta{title, class=silent spectrum} -->

# A deck built on a color-coded spectrum.

`Six stages, six colors`

The title echoes the same six-step story the deck's own components carry.
```

#### `cover-masthead` — cover-masthead

A heavy rule over the title, set left.

```markdown
<!-- @meta{title, class=silent cover-masthead} -->

# The cover composes as a masthead.

`anchor · title · cover-masthead`

The heading sits under a heavy rule as wide as its measure.
```

#### `cover-ledger` — cover-ledger

A small-caps title over a double rule.

```markdown
<!-- @meta{title, class=silent cover-ledger} -->

# The cover composes as a ledger.

`anchor · title · cover-ledger`

Small capitals over a double rule, centered.
```

#### `cover-column` — cover-column

An accent column at the right edge, the title set left.

```markdown
<!-- @meta{title, class=silent cover-column} -->

# The cover composes as a column.

`anchor · title · cover-column`

The accent column runs between the header and footer bands.
```

#### `cover-label` — cover-label

A gallery wall label: a smaller title low on the left under a hairline.

```markdown
<!-- @meta{title, class=silent cover-label} -->

# The cover composes as a label.

`anchor · title · cover-label`

A quiet caption sits under the hairline, the way a museum labels a work.
```

#### `cover-stage` — cover-stage

A stage-size centered title.

```markdown
<!-- @meta{title, class=silent cover-stage} -->

# Built for the back row.

`anchor · title · cover-stage`

One short line, sized for the back of the hall.
```

#### `cover-frame` — cover-frame

The title boxed in a keyline.

```markdown
<!-- @meta{title, class=silent cover-frame} -->

# The cover composes as a frame.

`anchor · title · cover-frame`

The keyline follows the deck's rule weight.
```

#### `cover-poster` — cover-poster

A giant title set left.

```markdown
<!-- @meta{title, class=silent cover-poster} -->

# Say it loud.

`anchor · title · cover-poster`

A poster headline, heavy, tight and set left.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`divider`](#divider) — mid-deck section breaks — same dark-bookend chrome
- [`closing`](#closing) — the final slide — closes the bookend pair

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/title>


## topic

> Topic anchor inside a section. A horizontal cut: the topic above, the section's topics as a scale below.

**Function** anchor · **Form** split · **Substance** prose

**Tags** `walkthrough` · `agenda-setting` · `board-deck`

Marks a topic WITHIN a section, where `divider` marks the boundary BETWEEN sections. The lower band shows the section's other topics with the current one lit — its column filled with the upper band's own field and capped with a bright top bar, so the topic named above reaches down into its place in the scale; every label sits centered in its column — and the audience knows not just what this is but where it sits and what is still ahead. The track is derived from the deck — every topic slide's own heading — so it is written once and cannot go stale. The track's ceiling is a property of the SECTION rather than of this slide, so it is stated here rather than in `capacity`: four sibling topics is the sweet spot, six is comfortable, and past nine the track stops being countable at a glance and the section wants splitting with a second `divider`. Below two there is no scale to draw and the track is suppressed.

### Agent contract

**By venue** no count budget. A topic marker: one heading and a short line, with no repeated element to count.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | The section this topic sits in, as inline code. Set in the eyebrow voice (the heading face's italic), top-left. Usually the divider's own label — `Section 02 · Unit economics`. Leave it out and `lib/transformers/topic-track.js` DERIVES it from the deck — `02 · Unit economics`, the number the section rail lights and the name of the divider above — whenever the deck has two or more sections and the rail is not switched off (`progress-track: off`, `no-progress`). Yours always wins; write one to use words, a different label, or a language the figures do not need. |
| `heading` | a `## ` heading | yes | The topic's name. Write it as a short noun phrase (`Payback`, `Cost to win`) — two to four words. It is also the label this topic contributes to every sibling slide's derived track, so a full sentence reads as a headline on this slide and overflows its column on the others. |
| `claim` | a paragraph | no | One sentence of context under the name. In the default it supports the heading; under `fact` it becomes the slide's display line. |
| `track` | a list | no | DERIVED, not authored — `lib/transformers/topic-track.js` builds it from the headings of every `topic` slide in this section and lights the current one. Override it with the `track` FIELD, never with a list: `<!-- @meta{track="Cost to win \| Lifetime value \| [Payback]"} -->` names the labels outright, pipe-separated, with the topic THIS slide is on in square brackets. Reach for it only where derivation cannot — labels shorter than the headings, or a section whose later topics are not written yet; an overridden slide then contributes no name to its siblings' tracks. Mark nothing and the scale draws with no column lit; mark twice and the first wins. A markdown list on a `topic` slide is NOT a track — it renders as content and the slide still derives its own, which `lattice lint` flags. In the GALLERY every sample names its own track, because a gallery slide has no section around it and derivation needs one — the composition is identical either way. At the nine-topic ceiling a column is about a tenth of the slide and its inset halves, so a word the length of `Postmortems` still fits whole; a single word longer than that BREAKS — the track keeps its equal columns rather than letting one word widen them, which is the lesser of the two failures. Keep ceiling-count sections to short labels, or split the section. |
| `basis` | a line of `inline code` | no | What the claim rests on — source, period, method. A trailing inline-code paragraph on a foot rule. Belongs with `fact`, where the slide asserts something; on the default the claim is supporting text and rarely needs provenance. |

#### Variant decision rule

- **default (no modifier).** The audience needs to know where they are in the section — the topic named, with its siblings as a scale below.
- **`fact`.** The topic's finding matters more than its name. Drops the track and the cut, promotes the claim to the display line, and adds a provenance line at the foot.

#### Common mistakes

- **Authoring the sibling list by hand on every topic slide.** Don't — it is derived. `lib/transformers/topic-track.js` reads the `## heading` of every `topic` slide in the section and builds the track, so renaming a topic is a one-slide edit. Where the derived labels genuinely are not what you want, override the whole scale with one directive — `<!-- @meta{track="Cost to win | [Payback]"} -->` — and that slide then stops contributing its name to its siblings' tracks.
- **Expecting a track on a topic slide that sits before the deck's first `divider`.** The track is scoped to a section, and a section starts at a `divider` — any divider, `light` included, matching how the section progress rail counts. A topic slide with no divider above it renders as a single dark canvas — the band, the seam and the shelf reserve are all dropped, so it composes rather than reserving room for a track that is not there. It keeps the DEFAULT type hierarchy; it does NOT become `fact`.
- **Reaching for `fact` and leaving the claim as a fragment or a label.** `fact` puts the claim at display size, so it must be a whole sentence that states something — and one sentence, not three. Start it with the number (`Fourteen months blended, …`) rather than bolding the figure; two typographic registers inside one display line is one too many.
- **A long single-word topic name in a section at or near the nine-topic ceiling.** The track's columns are equal by construction, so at nine a word longer than about eleven characters breaks rather than widening its column (the gallery's stress slide sets `Postmortems`, which is at the edge and fits). Either shorten the name — the heading register is two to four short words anyway — or split the section, which is what a nine-topic section usually wants.
- **Writing the override as a markdown list, the way it used to work.** A list on a `topic` slide is content now, not the track: the slide renders your list AND derives its own track below it. Move the labels into `<!-- @meta{track="Cost to win | Lifetime value | [Payback]"} -->` and delete the list. The bracketed label is the topic this slide is on — bold does nothing, and an override that marks none draws with no column lit. `lattice lint` flags both shapes.
- **Putting `track` on a `topic fact` slide.** `fact` is one flat canvas and drops the track, so the directive draws NOTHING there — and it still opts the slide out of derivation, which quietly removes this topic's name from every sibling's scale. Measured: a three-topic section whose `fact` slide carries `_track` leaves its two siblings showing a two-topic track. Drop the directive and the slide goes back to contributing its heading; drop `fact` if what you wanted was the scale. `lattice lint` flags it.
- **Expecting the two-band composition under `color-mode: dark` or in a dark-mode export.** It flattens, and that is the whole anchor family's behavior rather than this component's quirk: the deck-wide `dark` canvas replaces a sovereign anchor's own field, so `divider` loses its spectrum rail and `title` and `closing` lose `--bg-inverse` in exactly the same way (measured in Chromium; the committed `divider.gallery.dark.pdf` shows it). The track still draws and still lights the current topic, so the slide keeps saying where you are — it says it on one flat field instead of across a cut. If you need the cut, that is light mode.
- **A `> …` key insight or a below-note on this slide.** Anchors take no closing beat (2026-11-20): a `> …` here is not drawn as a Key Insight panel, and `lattice lint` flags it (`block-unsupported`). Put the takeaway on the content slide it sums up.

### When to use

- **A topic inside a long section.** A section that runs more than a handful of slides loses the audience between its dividers. A `topic` re-anchors them without spending a full section break, and shows what is still ahead.
- **When the room needs the finding, not the label.** The `fact` variant promotes the claim to the display line and demotes the name to a label, so the audience leaves the anchor already knowing the answer and the following slides show the work.
- **Serialized or reviewed decks.** A board pack read asynchronously benefits most: the derived track means a reader who opens at slide 30 can see the shape of the section they landed in.

### When NOT to use

- **A section with one topic, or with ten.** Below two the track is suppressed and the slide is a `divider light` with extra chrome — use `divider light`. Past nine the labels have ramped down twice and still run out of room; split it with another `divider`. For the deck's contents, use `agenda`.
- **A full sentence as the heading.** The heading is also this topic's label in every sibling slide's track. A sentence reads as a headline here and overflows its column there. Short noun phrase; put the sentence in the claim.
- **More than one per two or three content slides.** A topic anchor is a breath, not a separator. Firing it between every slide makes it chrome and costs it the authority that makes it work.
- **Carrying a fact that appears nowhere else.** An anchor is deletable without losing information — the section proves the claim on the slides that follow. If the number lives ONLY on this slide, it is a `big-number`, not a `topic`.

### Authoring

```markdown
<!-- @meta{topic} -->

`Section 02 · Unit economics`

## Payback

Fourteen months blended, against a nine-month plan.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│            [dark background]            │
│  SECTION 02 - UNIT ECONOMICS            │
│                                         │
│                                         │
│  Topic name                             │
│  One sentence of context.               │
│                                         │
│  -------------------------------------  │
│  Cost to win   Lifetime   [Payback]     │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `fact` — fact

One flat canvas. The claim becomes the display line, the name a label on a rule, and a mono basis line states what the claim rests on.

```markdown
<!-- @meta{topic, class=fact} -->

`Section 02 · Unit economics`

## Payback

Fourteen months blended, against a nine-month plan.

`CAC ÷ monthly gross margin · 14 cohorts · FY26 actuals`
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`divider`](#divider) — the boundary BETWEEN sections, rather than a topic inside one
- `agenda` — the deck's sections, listed once, as a contents page
- [`big-number`](#big-number) — the metric IS the slide, not an anchor before the evidence

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/anchor/topic>


## big-number

> Single oversized number as the focal claim.

**Function** statement · **Form** canvas · **Substance** prose

**Tags** `hero-number` · `metric` · `pitch`

Use to make one metric land. The number should be the headline — supporting text is one short caption. The whole slide is the chart.

### Agent contract

**By venue** (`venue:`) its caption holds laptop ~36 · huddle ~24 · conference ~16 · hall ~12 words on a wide canvas. On a square canvas: laptop ~29 · huddle ~25 · conference ~18 · hall ~25. On a tall canvas: laptop ~44 · huddle ~32 · conference ~26 · hall ~24. On a strip canvas: laptop ~92 · huddle ~74 · conference ~62 · hall ~56. A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional label above the number. |
| `number` | a list | yes | First list item: the giant number. |
| `caption` | a list nested 1 level under an item | no | One-line caption below the number (nested bullet). |

#### Common mistakes

- **Writing the takeaway or the source as a second caption line under the number.** Close the slide with the coda instead. A `> …` after the number is the Key Insight panel, a plain paragraph is the below-note, and an italic `*Source: …*` line is the source line; the note and source line center under the number. The caption stays one line.
- **Caption authored as a second top-level bullet instead of nested under the number's list item.** Indent the caption as a sub-bullet of the number, not a sibling `- caption` line — a sibling bullet doesn't just miss the caption styling, it matches the SAME top-level rule as the number itself and renders as a second giant hero-sized line.
- **The unit or label baked into the number line itself, e.g. `- 1,248,500,000 users`.** Keep the number list item to the numeral plus its own unit symbol (`%`, `$`, `×`). Put what's being counted in the nested caption (the layout's demonstrated pattern — see the skeleton/sample) or, for a short category name, the eyebrow — not appended prose after the number itself.
- **Eyebrow restates the number's value instead of naming its category, e.g. eyebrow `92%` above a number `92%`.** The eyebrow names the metric class ("Audience recall", "Q3 revenue"); the number carries the value. Restating the value in both places wastes the eyebrow's one job.

### When to use

- **One metric carries the slide.** When the audience needs to remember exactly one number from this part of the deck. The whole slide is the chart — no surrounding context, no comparisons, no axes.
- **Headline that earns the canvas.** Reach for big-number when the metric is the argument: cost reduced by 4×, audience reach grew 92%, time-to-decision dropped from 14 days to 4. One claim, one canvas.
- **Eyebrow names the metric class.** The inline-code eyebrow contextualizes the number ("Audience recall", "Q3 revenue", "Latency p99"). The number is the value; the eyebrow is the label.

### When NOT to use

- **Multiple metrics on one slide.** Two big numbers on one canvas dilute both. Use `stats` for a row of three metrics or `kpi` for a grid of four; reserve big-number for genuinely solo claims.
- **Caption longer than one line.** If the caption needs a sentence to explain, the number isn't carrying the slide. Either trim the number's claim or move to `content` where prose has room.
- **Decorative numbers without an argument.** "99.99% uptime" by itself is a boast, not a claim. Big-number works when the number is the answer to a question the audience came in with.

### Authoring

```markdown
<!-- @meta{big-number, title=The number that matters} -->

`Optional eyebrow`

- 92%
  - of the audience remembers a single number from a deck.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  EYEBROW                                │
│                                         │
│                 ┌─────┐                 │
│                 │ 42× │                 │
│                 └─────┘                 │
│                                         │
│      Caption explains the number.       │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- `stats` — row of 2-3 metrics, comparable visual weight
- `kpi` — grid of 4-6 metrics with status indicators
- [`split-panel`](#split-panel) — the metric needs a paragraph of context alongside it
- [`content`](#content) — the argument is mostly prose with a number embedded

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/big-number>


## content

> Generic prose slide — heading plus paragraphs or a short list.

**Function** statement · **Form** canvas · **Substance** prose

**Tags** `walkthrough` · `overview` · `summary`

The catch-all for explanatory content that doesn't fit a more structured layout. Resist using it when a more specific component (cards-grid, stats, compare-prose) would shape the content better. **`content` is also the DEFAULT**: a slide that names no component at all resolves to it (#1292), so writing nothing and writing `@meta{content}` are the same thing. That is why its prose reads at the body tier rather than the slide-statement tier — it has to sit correctly beside a Key Insight, a below-note and a table, all of which are body-tier.

### Agent contract

**Capacity** ~5 items at a wide @size (crowds past 6, overflows past 7).

**By venue** no count budget. The lead paragraph is the slide and the bullets are optional, so a bullet count measures the wrong thing.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | Slide heading. |
| `body` | a paragraph or a list | no | Paragraphs or a short bullet list under the heading. Keep under ~40 words — an editorial target for a slide you chose this layout for, not a limit the engine enforces; a slide that merely fell back to `content` is bound by the overflow oracle, not by this. |

#### Common mistakes

- **Nesting a second level of bullets to add sub-points, expecting them to read with the same weight as the top level.** A nested list steps DOWN one type tier (top level is --fs-body, nested is --fs-body-compact) — nested items read as supporting asides, not equal peers. If the items should carry equal weight, keep them all at the top level.
- **Expecting a trailing paragraph to stay body copy after a list or a table.** It is promoted to a below-note — hairline rule, muted ink. A paragraph after a PARAGRAPH is never promoted, so ordinary prose is unaffected. When the trailing sentence really is the conclusion of the list rather than a footnote to it, add `no-note` to the slide's class (`@meta{content, class=no-note}`) and it stays body copy. A deck-wide `class: no-note` in front matter works too, and reaches every slide — including the ones that set their own class (on the Lattice engine; in a deck Marp renders, put it in the settings block).

### When to use

- **Explanatory prose that doesn't shape.** A paragraph that develops one idea. No comparisons to spell out, no inventory to grid, no metric to highlight — just prose with a heading. The catch-all when shape would be forced.
- **Under forty words.** Content slides earn their place when they're brief. Past 40 words the slide becomes a wall of text and the audience stops reading. Trim or split into two slides.
- **Optional short bullet list.** If the paragraph wants two or three loose qualifications, a bullet list below the prose is fine. For more than that, the content is really structured — move to a `list` or `cards-stack` slide.

### When NOT to use

- **Forced shape into prose.** If the content is a comparison, use compare-prose. If it's a list of options, use cards-grid. If it's a sequence, use list-steps. Reaching for content when shape exists wastes the slide.
- **Wall of text.** More than 40 words and the audience tunes out. The layout doesn't fight back — it'll happily render a 200-word paragraph that nobody reads. Split or trim.
- **Multiple headings.** Content carries one heading and one idea. Two h2s on one slide reads as two slides crammed together. Split into two content slides or use a structured layout.

### Authoring

```markdown
<!-- @meta{content} -->

## Slide heading.

The explanatory paragraph that develops the heading goes here. Keep the slide under forty words.

- Optional supporting point one.
- Optional supporting point two.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  EYEBROW                                │
│  Single-idea heading.                   │
│                                         │
│  Paragraph carries the slide.           │
│  One idea expanded into prose,          │
│  no lists, no chrome.                   │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`quote`](#quote) — the prose IS a quote — let the quotation chrome carry it
- [`big-number`](#big-number) — the prose IS a metric — let the number carry it
- `cards-grid` — the prose IS a parallel list of items
- `compare-prose` — the prose IS a two-way comparison
- `list-steps` — the prose IS an ordered sequence

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/content>


## premise

> A framing claim beside a vertically centered ledger of parallel rows — a number, a term, a description, and a right-aligned note, each row colored by its own categorical hue.

**Function** statement · **Form** split · **Substance** series

**Tags** `onboarding` · `ranking` · `definition` · `overview`

Use when a deck needs to introduce an ORDERED vocabulary — a maturity ladder, a set of named stages, a ranked taxonomy — and wants one framing claim to sit beside the whole list at a glance, not one slide per term. The claim doesn't summarize the rows; it states why the ordering matters. Each row is a fixed four-part record: an index, the term, one description clause, and a short framing question or note, right-aligned. Both zones share the page's own background — unlike `split-panel`, there's no colored panel divide.

### Agent contract

**Capacity** ~4 items (crowds past 6, overflows past 8) — past that, split across slides (automatic) / list-tabular. Re-derivable, not an ad-hoc render: a premise element builder lives in tools/lib/calibrate-core.js, so `node tools/calibrate-capacity.js premise --family <f>` reproduces these. At 14 words a row (density.soft) landscape and square fit 6, portrait 2; shorter rows fit more (portrait 7 at 6 words), so `hard` is the short-row ceiling. Measured 2026-09-29 with rows that wrap; the old 9+ counted cut text. The basis is part of the number — a denser row lowers every ceiling — which is why the flat block stays the landscape budget and adapt.capacity tightens only the family that measured lower. These numbers moved once during review: an earlier cut of the reflow stacked each row into a three-line card, which cut the portrait ceiling to 4; keeping the row a row (term auto-sized rather than pinned to a fixed track) restored it to 6 and removed four gallery clips. premise shipped with no capacity block at all, so an over-long ledger could neither warn nor split; it just clipped.

**Density** aim ~14 words per item; past ~18 it reads as a wall of text — the description clause plus the trailing question, combined — not a sentence each.

**By venue** (`venue:`, ~14 words each) it holds laptop ~6 · huddle ~5 · conference ~4 · hall ~2 items. At ~6 words each: 8 · 8 · 4 · 3. No venue goes past the Capacity max of 8, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | The claim — why the ordering in the ledger matters, not a summary of it. |
| `lede` | a paragraph | yes | One-to-two sentence framing paragraph under the claim, naming the two axes or dimensions the ledger's rows walk. |
| `rows` | a list | yes | Each row is a NUMBERED item: the term on the item's own line, then exactly two nested bullets — the description clause, then a short framing question. The ordinal is a CSS counter (never author-typed, so rows renumber on reorder) and the term bolds automatically. 3-8 rows; each is colored by its own slot in the theme's categorical palette. |
| `parts` | a list nested 1 level under an item | no | The row's parts, nested under its claim. `-` or `1.` read the same here. |

#### Common mistakes

- **Writing the row inline — `1. **Term** — clause, *question?*` — instead of the term with two nested bullets.** Each row is a numbered item whose own line is the term, followed by exactly two nested bullets: the description clause, then the framing question. The term bolds itself and the number is generated, so type neither.
- **Omitting the framing question, expecting the row to still read as a peer of its siblings.** Without a question, the description simply takes the row's width, so nothing misaligns — but the row reads unfinished next to rows that ask one. Give every row its question.
- **Long terms and long clauses on the same row.** The term column sizes itself to the LONGEST term on the slide and the claim rail narrows (34% down to 26%) to make room, so a two-word term like `Stakeholder management` fits. When a row's description and question no longer share one line, the question drops under the description instead of either being cut. Past that, only a term wider than 40% of the ledger, or a clause wider than its whole column, still ends in an ellipsis — keep terms to one or two words and the clause to one short sentence.

#### Data shape

- Rows should be authored in the ranking's natural order (lowest to highest, or first to last) — the row order IS the categorical color order.
- Up to eight rows are colored from the categorical palette before hues repeat; past eight, split into two slides.

### When to use

- **An ordered vocabulary needs one overview slide.** A maturity ladder, a named set of stages, a ranked taxonomy — anything with 3-8 ordered terms that deserves a single at-a-glance slide before the deck dives into each one individually.
- **The claim explains the ORDER, not the list.** The heading + lede earn their place by saying why the ranking matters ("growth is a change in thinking, not title") — if there's nothing to claim about the ordering, a plain `list` serves better.
- **Every row shares the exact same four-part shape.** Index, term, one clause, one right-aligned note. A row that needs more than that (a nested sub-list, a multi-sentence description) has outgrown `premise` — reach for `cards-stack` or a per-term `split-panel proof` slide instead.

### When NOT to use

- **Rows with unequal structure.** Every row must carry all four segments in the same order. A row missing its trailing note, or with a two-clause description, breaks the ledger's scan rhythm — trim or pad it to match its siblings.
- **More than eight rows.** The categorical palette cycles at eight; past that, split into two premise slides by group rather than repeating hues.
- **The heading summarizes the rows instead of claiming something.** "Six cognitive verbs" restates the list; "growth is a change in thinking, not title" claims why the list matters. If the heading can't be argued with, it's a caption, not a premise.

### Authoring

```markdown
<!-- @meta{premise} -->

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

### Anatomy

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

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **eyebrow** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- [`split-panel`](#split-panel) — the featured element deserves its own colored panel, not a shared background
- `list-tabular` — the rows need MORE than four fields, or a header row naming the columns
- `cards-stack` — each term needs its own multi-sentence body, not a one-clause row
- `glossary` — the terms are unordered and there's no claim to make about their sequence

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/premise>


## quote

> A pulled quotation, centered, with attribution.

**Function** statement · **Form** canvas · **Substance** prose

**Tags** `pull-quote` · `quotation` · `showcase`

Use to land a phrase verbatim — customer voice, expert claim, mission statement. Keep under ~25 words. The quote IS the slide; the attribution is the supporting credit. `bare` drops the card, border, and quotation-mark glyphs for a plain, display-scale statement — a hook or cold-open line, not a sourced quotation. On a phone or tablet a quote that does not fit continues on the next page at the end of a sentence, each page a whole quote card, with the attribution on the last page; a single sentence longer than a page still clips.

### Agent contract

**By venue** no count budget. One quotation and its attribution per slide, so there is no repeated element to count.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `quotation` | a `>` blockquote | yes | The quoted text. |
| `attribution` | a paragraph | no | Attribution line below the quote. |

#### Common mistakes

- **Writing the attribution as a second line inside the blockquote (`> quote text` then `> — Person`) instead of a separate paragraph after it.** The attribution slot is the paragraph AFTER the blockquote, not inside it — written inside, it inherits the blockquote's large italic quotation styling instead of the smaller attribution treatment.
- **Splitting the quotation across two paragraphs inside the blockquote.** The blockquote's opening/closing smart-quote glyphs decorate the blockquote as a whole, once — two paragraphs inside it both render at full quotation size with no visual distinction, instead of the single continuous quotation the layout expects.
- **The attribution written over two paragraphs: the name, then the role on its own line.** Since 2026-11-20 the first paragraph after the quotation is the attribution and the second is the slide's below-note, so a role line on its own renders as a note (`lattice lint` warns: `quote-note`). Put the role on the attribution line, `— Jane Doe, Head of Product`; write a second paragraph only when it is a note.

### When to use

- **Verbatim language matters.** When the audience needs to hear the words exactly as they were said — customer feedback, expert claim, regulatory text, mission statement. Paraphrasing would lose the impact.
- **One breath of reading.** Keep the quotation under ~25 words. The audience reads silently in one breath; longer than that and they're scanning, not feeling the words.
- **Attribution earns the quote.** Anonymous quotes feel weak. Attribute the speaker, their role, and the context ("Head of Product, Pilot Team 3" beats just "a customer"). The attribution is the credibility.

### When NOT to use

- **Paragraph-length quotes.** If the quote runs past 25 words, the slide is reading like a wall of text. Trim aggressively or use `split-panel pullquote` (gives the quote half the slide alongside spelled-out implications).
- **Multiple quotes per slide.** Two quotes on one canvas dilute both. The whole point is that one quote earns the whole slide. For a montage of customer voices, use successive quote slides.
- **Decorative quotes.** If the quote could be paraphrased without losing anything, the slide doesn't need to be a quote slide. Move the idea into `content` and skip the chrome.

### Authoring

```markdown
<!-- @meta{quote, title=Customer voice} -->

> The quoted sentence sits here, kept short enough to read in one breath.

— Person, Role
```

### Anatomy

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

### Variants (component-specific)

#### `bare` — bare

No card, no quotation marks — a plain display-scale line.

```markdown
<!-- @meta{quote, class=bare, title="The difference between a senior engineer…"} -->

> The difference between a senior engineer and a staff engineer isn't what they ship — it's how they think about what to ship.

*The question this framework answers*
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`split-panel`](#split-panel) — the quote needs implications spelled out alongside it
- [`content`](#content) — the language is paraphrasable — let prose carry it
- [`big-number`](#big-number) — the most memorable thing is a metric, not a phrase

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/quote>


## split-panel

> Featured left panel + supporting right zone — one prominent claim beside the points that substantiate it.

**Function** statement · **Form** panel · **Substance** structure

**Tags** `summary` · `board-deck` · `hero-number` · `pull-quote` · `takeaway`

Use when one prominent element (a heading, a hero number, a pull-quote, a phase) deserves a dedicated panel and the right side carries the supporting points. The default anchors a heading; variants reshape what the panel features: `metric` (hero number, light-left), `pullquote` (pull-quote), `steps` (numbered step-timeline), `watermark` (accent panel + letterform + meta footer), `proof` (a scenario signal + two paired proof cards, for a claim that must be demonstrated, not just supported). Add `capstone` on top of `proof` for that sequence's climactic entry: the signal becomes a quoted card, the checkpoints become plain top-rule pillars. For a binary decision with a verdict, reach for `split-compare`. A run of `proof` slides is a SEQUENCE, so the engine tints each one from the theme's categorical palette by its position in the deck — authors write `split-panel proof` and nothing else. `capstone` implies `proof`, so the sequence's final slide is just `split-panel capstone`. An explicit `cat-1`…`cat-8` overrides the assignment for one slide.

### Agent contract

**Density** aim ~16 words per item; past ~24 it reads as a wall of text — one finding per row, a sentence.

**By venue** (`venue:`, ~16 words each) it holds laptop ~5 · huddle ~5 · conference ~4 · hall ~3 items. At ~6 words each: 8 · 7 · 6 · 6. The claim panel is judged by LINES, not words: under a one-line eyebrow and a two-line heading its lede holds laptop ~9 lines of ~40 characters · huddle ~7 lines of ~35 characters · conference ~6 lines of ~30 characters · hall ~4 lines of ~26 characters. With `proof`: laptop ~14 lines of ~43 characters · huddle ~12 lines of ~37 characters · conference ~10 lines of ~33 characters · hall ~8 lines of ~28 characters, less the lines an opening `*question*` takes. With `capstone`: laptop ~14 lines of ~43 characters · huddle ~12 lines of ~37 characters · conference ~10 lines of ~33 characters · hall ~8 lines of ~28 characters, less the lines an opening `*question*` takes. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional inline-code label above the feature (the phase number under `steps`, the unit under `metric`). |
| `heading` | a `## ` heading | yes | The featured element in the left panel — a heading by default; a hero number under `metric`; the phase name under `steps`. (Under `pullquote`, use a blockquote instead — see the variant.) |
| `lede` | a paragraph | no | One-sentence framing paragraph under the feature. The eyebrow, heading and lede form the panel's masthead, which centers in the panel between the running header and footer; a longer masthead grows from the top and uses the whole panel. |
| `points` | a list | yes | Right-side supporting points. Each li's lead is the point title — it renders bold automatically (no `**…**`); follow it with a nested `- body` line. Under `proof` there are exactly THREE items and the FIRST is the scenario signal (its lead is the label, e.g. "You know you're here when"); the other two render as the paired proof cards. |
| `body` | a list nested 1 level under an item | no | Body lines nested under an item. `-` or `1.` read the same here: the layout draws them as the item's plain body lines, so the engine hands it a `ul` either way. A list nested a level below is not part of the design: lint warns (`list-depth-unsupported`). |

Under a variant, a slot changes shape:

- `pullquote`: `heading` is optional.
- `pullquote`: `quote` is written as a `>` blockquote and is required.
- `steps`: `points` is written as a list.
- `watermark`: `points` is written as a list.

#### Variant decision rule

- **default (no modifier).** A thesis heading deserves the panel and the right column substantiates it with prose points — the plain briefing look.
- **`metric`.** A hero number is the featured element — the panel flips light and the number becomes the display type.
- **`pullquote`.** The featured element is a verbatim quotation — author a blockquote in the left panel instead of a heading. The panel takes the first top-level blockquote, whole; one inside a raw `<div>`, a table or a list item stays on the right.
- **`steps`.** The panel anchors a numbered phase rather than a heading, and the right column is a numbered sequence rather than loose points.
- **`watermark`.** You want a decorative accent panel — an oversized letterform behind the heading — plus an optional two-line Audience/Intent metadata footer after the points.
- **`mirror`.** Same anatomy, but the deck's reading rhythm wants the featured panel to land on the right instead of the left. On a portrait deck the panels stack, and `mirror` puts the featured panel at the bottom instead of the top.
- **`qr`.** A URL to scan supplements the panel — a bullet tagged `qr` (or a bare URL) auto-resolves into a QR figure appended to the RIGHT (supporting) column; the left panel keeps its normal required heading/lede, it doesn't become the QR.
- **`cat-1`.** Rarely — the tint is ASSIGNED automatically from the slide's position in the run of `proof` slides, so you normally write nothing. Reach for an explicit `cat-N` only to pin one slide to a specific hue (or to repeat a hue deliberately). A pinned slide still counts in the sequence, so it does not shift the slides after it.
- **`capstone`.** This is the SEQUENCE's last, most-earned entry — the claim is proven, not just illustrated. Write `split-panel capstone`: it implies `proof` (same three-item shape) and joins the same automatic tint sequence. Swaps the signal callout for a quoted card and the checkpoint cards for top-rule pillars.

#### Common mistakes

- **Using a `## heading` in the left panel under `pullquote` instead of a `>` blockquote.** Under `pullquote` the transform builds the left panel from ONLY the blockquote and its citation — an `h2` never lands in the left panel at all; it gets swept into the right column above the supporting points instead, leaving the featured panel blank.
- **Adding a third line to `watermark`'s trailing metadata footer, expecting a third labeled row.** The footer's "Audience ·" / "Intent ·" prefixes are hard-coded to the first two list items only — a third item renders with no label prefix at all.
- **Under `proof`, omitting the lede paragraph between the heading and the `### signal` label.** Always write a lede under `proof` — omitting it lets the extractor mistake the signal paragraph for the lede, hoisting it into the left panel and leaving the right zone's label empty.
- **Under `proof`, authoring more or fewer than exactly two checkpoint items.** The two-column card grid assumes a pair. One item leaves an empty column; three crowds a third card half-width.
- **Applying the same `cat-N` to every slide in a sequence, or picking numbers out of order (`cat-1`, `cat-4`, `cat-2`).** The point of `cat-1`…`cat-8` is that each slide in the SET reads as its own step — assign them in order, one number per slide, not the same number repeated or shuffled.
- **Setting a long deck-level `header:` or `footer:` on a deck that uses this layout.** The running header and footer stay on the field they start on — the panel, or the supporting zone under `mirror`. Each holds one line; past that it ends in an ellipsis and the export reports it as a chrome cut (author-only, no reader pill). Measured at 16:9, the default panel holds about 46 characters of header and 49 of footer; `steps` about 37 and 39, `pullquote` about 61 and 65, and `mirror`'s supporting zone about 63 and 67. The width modifiers scale the panel, and its chrome with it: `panel-narrow` holds about 39 of each (a 54-character confidentiality line loses its date), `panel-wide` about 63 and 64. Shorten it, or set a shorter one on these slides with `<!-- @meta{header="…"} -->` / `<!-- @meta{footer="…"} -->`. On a portrait deck the panels stack: the header takes the top field's ink and the footer the bottom field's, so each stays legible whichever field it lands on. The portrait footer spans the page and still holds one line: about 48 characters at the `portrait` size, and fewer on a page split into a run, where it stops before the k-of-N pills (about 41 beside a three-page rail).
- **Expecting a split-panel slide to drop the deck's `finish:`, or to show it on one side only.** The finish covers both sides. The supporting side has no fill, so the slide's finish shows under its content, as on any other slide. The feature panel is finished like an anchor slide: it keeps its solid field (dark, accent or category color) and the finish is painted on it, mixed for that field, in screen and PDF alike. On `metric` the finished field is the dark right-hand panel. `backdrop: clear` clears behind the content on both sides and leaves the finish in their margins (a `pullquote` panel keeps its finish, since its opening quote holds that layer). The finish's corner mark is left off, since a split slide has no frame margin for it. A finish whose CSS a deck wrote itself before this change shows on the supporting side and leaves the panel plain. `no-finish` keeps both sides plain.

### When to use

- **One feature, supporting points.** When a single prominent element — a thesis heading, a hero number, a quote — deserves its own panel and the right side substantiates it. The panel is the anchor; the right is the evidence.
- **Pick the variant by what the panel features.** Heading (default), hero number (`metric`), pull-quote (`pullquote`), phase + numbered steps (`steps`), an accent panel with a letterform watermark and a metadata footer (`watermark`), or a scenario + two proof cards (`proof`).
- **A claim that must be demonstrated, not just supported.** `proof` pairs the panel's claim with one scenario paragraph ("you know you're here when…") and two named proof cards. Use it when the audience needs evidence the claim actually holds, not just a list of reasons to believe it.
- **Points carry a title + body.** Each right-side item leads with a bold title (lifted automatically) and a nested one-line body. Three or four points read best; more crowds the panel.

### When NOT to use

- **A binary decision with a verdict.** If the slide weighs two options and lands a recommendation, use `split-compare` — its right zone is a 2-option grid + a verdict card, which `split-panel` does not provide.
- **Co-equal halves.** split-panel is asymmetric — a featured panel beside supporting detail. For two co-equal options side by side, use `compare-prose`.
- **A list with no feature.** If there's no prominent left-panel element, a plain `list` or `cards-stack` serves better — the panel earns its place only when one element leads.

### Authoring

```markdown
<!-- @meta{split-panel} -->

`Eyebrow context`

## Headline that anchors the panel.

One-sentence framing paragraph explaining what the points cover.

- First point
  - Supporting detail explaining the first point.
- Second point
  - Supporting detail explaining the second point.
- Third point
  - Supporting detail explaining the third point.
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  ┌────────────┐  FINDINGS               │
│  │ BRIEF      │  │ Finding title        │
│  │ heading    │  │ body detail          │
│  │ + lede     │  │ Finding title        │
│  │            │  │ body detail          │
│  └────────────┘                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `metric` — metric

Light panel behind one hero number.

```markdown
<!-- @meta{split-panel, class=metric} -->

`split-panel metric`

## 16<em>wpi</em>

Words per item — the budget this layout holds its supporting column to.

- The panel flips light
  - metric flips the panel light behind one hero number.
- The number claims
  - Keep support brief — two items beside a figure.
```

#### `pullquote` — pullquote

Half the slide to one quotation.

```markdown
<!-- @meta{split-panel, class=pullquote, title="split-panel pullquote · the layout, quoted"} -->

> pullquote gives half the slide to one voice, and the other half to what it means.

`split-panel pullquote · the layout, quoted`

- The quote claims
  - Display italic on the dark panel; keep it under twenty-five words.
- The column interprets
  - Two items that say why the words matter, not who said them again.
```

#### `steps` — steps

The panel anchors a numbered phase.

```markdown
<!-- @meta{split-panel, class=steps} -->

`02`

## steps

The left panel anchors a phase; the column numbers its moves.

1. Watermark the phase
   - The inline-code number becomes the panel's backdrop.
2. Number the column
   - An ordered list reads as sequence — three steps fit.
3. Keep steps parallel
   - Verb-first titles, one supporting line each.
```

#### `watermark` — watermark

Accent panel, letterform, h3 rubric.

```markdown
<!-- @meta{split-panel, class=watermark} -->

## Watermark

### The heading's first letter becomes the panel

- The accent panel decorates
  - A large letterform behind the heading — presence without a photo.
- The h3 subtitles
  - One line naming what the slide surveys.
- The column carries the content
  - Same three-item budget as the default split.
```

#### `proof` — proof

Scenario signal + two paired proof cards, filling the column top to bottom. Narrows the claim panel to 31% and steps the claim heading to the h2 tier — the evidence side carries three stacked regions where the base carries one list.

```markdown
<!-- @meta{split-panel, class=proof} -->

`Level 1 · Remembering`

## Execute with accuracy.

*How is this done?* You recall syntax, patterns, and standards — the path is known, and the job is to follow it without error.

- You know you're here when
  - You ship on an existing API and rework is rare.
- Follows examples well
  - Compiles, runs, and tests locally with confidence.
- Works from brief tickets
  - Consistent quality without hand-holding.
```

#### `capstone` — capstone

Composes with `proof`: the signal reads as a quoted card, the two proof points read as plain top-rule pillars — the sequence's climactic, most-earned entry.

```markdown
<!-- @meta{split-panel, class=capstone} -->

`Level 6 · Creating`

## Build what didn't exist before.

*What should exist?* You synthesize new frameworks, platforms and operating models — what you produce becomes the standard.

- The signal
  - Teams across the enterprise adopt your framework as their foundation.
- Reference architecture
  - The implementation exists and is validated.
- Organization-wide adoption
  - Measurable outcomes follow.
```

#### `mirror` — mirror

Featured panel moves right.

```markdown
<!-- @meta{split-panel, class=mirror} -->

`split-panel mirror`

## mirror puts the featured panel on the right.

Same anatomy, flipped — for when the deck's rhythm wants the claim to land late.

- Reading order still works
  - The eye crosses support first, then lands on the panel's claim.
- Use it sparingly
  - One mirror per section keeps the flip meaningful.
```

#### `qr` — qr

Payload bullet becomes a code.

```markdown
<!-- @meta{split-panel, class=qr} -->

`split-panel qr`

## The payload bullet becomes a code on the panel.

A bare URL auto-resolves; the caption line labels the scan.

- https://laticent.io/components/split-panel `qr`
- Scan for this layout's docs `caption`
```

#### `cat-1` — cat-1

Override: pins this slide to the theme's categorical slot #1 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-1} -->

`Stage 1 of 8`

## Discover the real problem.

- Talk to the people living with it
  - Five conversations beat one survey.
- Write down what surprised you
  - The surprise is usually the actual problem.
```

#### `cat-2` — cat-2

Override: pins this slide to the theme's categorical slot #2 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-2} -->

`Stage 2 of 8`

## Define what "done" means.

- One sentence, not a document
  - If it needs a meeting to explain, it isn't defined yet.
- Name what's explicitly out of scope
  - The edges matter more than the center.
```

#### `cat-3` — cat-3

Override: pins this slide to the theme's categorical slot #3 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-3} -->

`Stage 3 of 8`

## Design the smallest real version.

- Cut until it's uncomfortable
  - Comfortable scope is usually still too big.
- Sketch before you spec
  - A rough picture surfaces disagreement a document hides.
```

#### `cat-4` — cat-4

Override: pins this slide to the theme's categorical slot #4 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-4} -->

`Stage 4 of 8`

## Build the thing you designed.

- Ship the ugly path first
  - It finds the real risk; the happy path is easy.
- Keep a running list of shortcuts taken
  - Nothing is forgotten faster than a deliberate shortcut.
```

#### `cat-5` — cat-5

Override: pins this slide to the theme's categorical slot #5 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-5} -->

`Stage 5 of 8`

## Validate with the people it's for.

- Watch, don't narrate
  - What they do matters more than what they say they'd do.
- One real user beats five imagined ones
  - A single honest session outweighs a week of speculation.
```

#### `cat-6` — cat-6

Override: pins this slide to the theme's categorical slot #6 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-6} -->

`Stage 6 of 8`

## Launch to a small, real audience.

- Small enough to fix fast
  - A limited launch turns mistakes into hours, not weeks.
- Tell people it's early
  - Set the expectation and the feedback gets more honest.
```

#### `cat-7` — cat-7

Override: pins this slide to the theme's categorical slot #7 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-7} -->

`Stage 7 of 8`

## Scale what actually worked.

- Scale the mechanism, not the guess
  - Confirm why it worked before you multiply it.
- Expect the edges to break first
  - Scale finds every assumption that only held at small size.
```

#### `cat-8` — cat-8

Override: pins this slide to the theme's categorical slot #8 — the claim panel's fill, and under `proof` the checkpoint labels' ink. Normally unnecessary — `proof` slides are tinted automatically by deck order.

```markdown
<!-- @meta{split-panel, class=cat-8} -->

`Stage 8 of 8`

## Sustain it without you in the loop.

- Write down what only you know
  - If it lives in your head, it isn't sustained yet.
- Hand off the decision, not just the task
  - Ownership transfers when someone else can say no.
```

#### `panel-narrow` — panel-narrow

Narrows the panel to 0.8 of the variant's width; the supporting column takes the room.

```markdown
<!-- @meta{split-panel, class=panel-narrow} -->

`split-panel panel-narrow`

## A narrower panel gives the support more room.

The panel still carries the claim; the column carries the detail.

- Four points fit
  - The supporting column widens as the panel narrows.
- The claim stays short
  - A narrow panel wraps a long heading early.
```

#### `panel-wide` — panel-wide

Widens the panel to 1.3 of the variant's width (at most 62%); for a claim that is the argument.

```markdown
<!-- @meta{split-panel, class=panel-wide} -->

`split-panel panel-wide`

## A wider panel lets the claim breathe.

Use it when the heading is the argument and the support is brief.

- Two points at most
  - The supporting column narrows as the panel widens.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **eyebrow** and **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- `split-compare` — a binary decision with a recommendation card
- `compare-prose` — two co-equal options side by side
- [`big-number`](#big-number) — the hero number is the whole slide, with no supporting list
- `list-steps` — an ordered process without a left anchor panel

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/statement/split-panel>


