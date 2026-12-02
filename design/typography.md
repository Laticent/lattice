# Typography — how Lattice sets type

Typography decides **how big each piece of text is, which face speaks it, and how long its lines
run**. Color belongs to the theme. Type belongs to the role a piece of text plays. A slide title is
always a slide title, whatever the palette and whatever the component.

This page is the entry point. Use it in this order:

1. **This page**: the model on one screen, the five-minute path, the top mistakes.
2. **`design/type-concepts.md`**: the ideas behind the rules (hierarchy, tension, isolation,
   contrast, measure). Each one is defined, measured, and written to work outside Lattice too.
3. **`engineering/typography.md`**: the binding contract. Every number, every exception, every gate.
   If this page and the contract disagree, the contract wins. Fix this page.
4. **`design/skills/typography.md`**: the agent skill for type work on a deck or a component.

---

### The mental model in one picture

```
 the author writes          the engine assigns          the reader sees
 ─────────────────          ──────────────────          ───────────────
 ## Revenue doubled  ────→  role: slide title    ────→  --fs-h2, heading face
 - three bullets     ────→  role: reading text   ────→  --fs-body, body face
 header: Q3 review   ────→  role: chrome         ────→  --chrome-fs, mono capitals
 `Finance`           ────→  role: eyebrow        ────→  heading face, italic

 typography: editorial  ─→  which faces speak the roles  (the type set)
 venue: conference   ────→  how big the whole ladder is  (one multiplier, every role in step)
```

Three choices, each made once and in one place:

| Choice | Who makes it | Where |
|---|---|---|
| **Size**: which of the 12 roles a run of text plays | the engine, from the element you wrote | `--fs-*` tokens, `engineering/typography.md` §1–§3 |
| **Face**: which typeface speaks each role | the author, by picking one curated set | `typography:` front matter |
| **Scale**: how big the whole ladder is | the author, by naming the room | `venue:` front matter |

No author picks a pixel size, and no component invents one. A size that "feels right" is a
defect. The role decides the size.

### The 12 sizes

Three scales: content, heading and display. Points are at the 1280 × 720 slide with `venue: laptop`.

| Token | pt | Role |
|---|---|---|
| `--fs-hero` | 86 | The one number that *is* the slide. Set by class, never by a heading. |
| `--fs-h1` | 48 | Deck title, title slide, a row of comparable big numbers |
| `--fs-emphasis` | 30 | The one block per slide that must read first |
| `--fs-h2` | 28 | **Every content slide's title** |
| `--fs-h3` | 23 | Subheading, column header |
| `--fs-message` · `--fs-h4` | 21 | The slide's one statement (a quote, a divider line, a lead sentence) |
| `--fs-body` · `--fs-h5` | 16 | **The one reading size**: list rows, card bodies, table cells |
| `--fs-body-compact` | 13.5 | Code (a line cannot wrap), chart keys, label boards |
| `--fs-meta` · `--fs-h6` | 11.25 | Chrome: page number, footer, labels |

Square and portrait slides use their own curated ladders. They are not the landscape ladder
multiplied by a constant (`engineering/typography.md` §1.4).

### Type sets: the faces and their voices

`typography:` picks one curated set. Each set bundles a heading face, a body face, the eyebrow's
voice and the chart's text voice, and each one is audited against the nine rules of
`engineering/decisions/2026-11-09-type-hierarchy-study.md` §4. A nightly CI test renders every set
on every palette theme in both modes. It fails when a content role and a chrome role differ on no
axis at all, when the ink order inverts, or when a role misses AA contrast.

| Set | Heading over body | For |
|---|---|---|
| `classic` (default) | Playfair Display over Outfit | corporate, team |
| `editorial` | Newsreader over Inter | reports, government, academic |
| `condensed` | Barlow Condensed over Inter | launches, sales, brand |
| `festival` | Fraunces over Inter | culture, nonprofit, donor decks |

Every set speaks in **three voices**:

- **Content**: headings and body, in the set's two faces.
- **Chrome**: header, meta line, footer and page number. Always mono at one size: the header and
  meta line in capitals, the footer and page number as written. The frame never reads as content.
- **Chart**: ticks, categories and keys in the body face with tabular figures, so digits line up.

The eyebrow is content, not chrome. It speaks in the heading face's italic, so it belongs to its
heading and never blends into the footer.

### Measure: how long a line runs

Size is how tall a letter is. **Measure is how many characters fit on a line.**

| Text | Measure |
|---|---|
| A heading | 20–35 characters |
| Reading prose | 45–75 characters |

Write a line-length cap in `em`, never in `cqi`. An `em` counts characters. A `cqi` counts slide
width, so the same cap allowed 22 characters on a landscape slide and 12 on a portrait one
(`engineering/typography.md` §8).

---

### The five-minute path

**Writing a deck.** Write plain Markdown. `##` gives the title its size; lists, cards and tables
get the reading size for free. Then make two choices in the front matter:

```yaml
typography: editorial  # classic · editorial · condensed · festival
venue: conference     # laptop · huddle · conference · hall · phone · tablet
```

Lint with `npm run lint:deck -- <file>`. If a slide overflows, cut or split it. Never shrink the type.

**Building a component.** Bind every `font-size` to a `--fs-*` token by role. Use `--fs-body` for
anything a reader reads. Write any measure in `em`. A raw `cqi` font size fails a drift test. The
component skill (`design/skills/component.md`) and the contract's §2–§4 cover the rest.

**Checking a set or a theme.** `node tools/type-voice-audit.mjs --theme <t> --mode <m> --typography <set>`
prints every role's measured face, size and contrast, and every pair of roles that collide.

### The top mistakes

1. **Shrinking type to fit.** Using `--fs-meta` or `--fs-body-compact` to squeeze in more prose. The
   slide holds too much: split it.
2. **A second reading size.** A list row at `--fs-message` or a table cell at `--fs-body-compact`.
   A deck has one reading size: `npm run audit:reading-size`.
3. **Hero on every number.** `--fs-hero` is for the one number. A row of numbers uses `--fs-h1`.
4. **Measuring a step in px.** Faces differ in x-height. JetBrains Mono at 15 px stands taller than
   Outfit at 15 px (0.55 against 0.48 of the size). Compare lowercase heights, not font sizes (`design/type-concepts.md` §Tension).
5. **Content dressed as chrome.** A caption or chart label in mono capitals at chrome size reads as
   the frame. Content that sits near chrome changes face, case or ink.

### Where to go next

| You want… | Read |
|---|---|
| The ideas, and how to use them outside slides | `design/type-concepts.md` |
| Every number and every exception | `engineering/typography.md` |
| The `typography:` key in full | `lib/base/base.registers.docs.md` § `typography:` |
| The venue ladder and what lifts | `engineering/typography.md` §7 |
| Why the sets look the way they do | `engineering/decisions/2026-11-09-type-voices.md`, `2026-11-09-type-hierarchy-study.md` |
| How fonts ship (self-hosted, embedded in exports) | `engineering/decisions/2026-10-26-fonts-policy.md` |
| Characters a face lacks (arrows, math) | `engineering/typography.md` § The symbols fallback |
