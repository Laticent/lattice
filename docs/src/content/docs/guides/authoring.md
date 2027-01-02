---
title: Authoring decks
description: How a Feybon deck is built — slides, layouts, slots and deck settings in Compose, then the Markdown format underneath for Source view, the CLI and agents.
---

A Feybon deck is a run of slides, and each slide uses one named
**layout** (a *layout*, in the catalog's vocabulary). In the
[Studio](https://feybon.studio/) you write in **Compose**: type `#`, a space
and a headline, press Enter, then type `-`, a space and your first point. Each
Enter after that starts the next point. Pick the slide's layout from the layout
button above it. The
layout decides the structure, and what you write fills its **slots**: the
title, the cards, the closing insight. **Deck settings**, in the **Deck**
panel (palette, finish, header, footer, page numbers), apply to every slide. You never set fonts,
colors, or positions by hand.

## The Markdown underneath

Every deck is stored as one plain-text Markdown file. Compose writes it for
you and **Source** view shows it; the command line and AI agents read and
write the same file. The rest of this page documents that format, for power
users, Source view, the [command line](/guides/cli/) and agents.

## Anatomy of a deck

```markdown
---
palette: indaco       # palette (see Palettes)
pagination: true
header: "Quarterly Review"
---

<!-- @meta{title} -->

# Deck title

`Category · Date or audience`

One-line subtitle that frames the deck.

---

<!-- @meta{cards-grid} -->

## Three pillars

- Reliability
  - 99.95% uptime across the quarter.
- Velocity
  - Lead time down 40% since Q1.
- Cost
  - Unit economics improved 12%.
```

Three things to notice:

1. **Front matter** selects the palette (`palette:`), the deck's finish
   (`finish:`), and global chrome (`pagination`, `header`, `footer`).
2. **Headings** separate slides by default — each `##` starts a new one (and a
   `---` still works too). Set `split: rule` for separators-only (see The
   `split:` key below).
3. **The slide's record, `@meta{NAME}`**, picks the layout for that slide. You write it
   inside an HTML comment: `<!-- @meta{NAME} -->`. The layout decides the structure;
   your Markdown fills the slots.

## Picking a layout

Each layout has a contract: which headings, lists, and slots it expects,
and what it's for. The layouts are organized into fourteen buckets by the
job they do — anchor, statement, inventory, comparison, progression,
evidence, imagery, plus the substance buckets (chart, diagram, math,
code, connect), the legal domain set, and `arrangement`, the hosts that put two
layouts on one slide (`columns`, `rows`).

The fastest way to choose is the **[layout reference](/layouts/)**:
an interactive catalog of every layout with its slots, variants, when to
reach for it, and when not to — and you can preview the whole thing in
any Feybon palette. The same content is also available as a single
[Markdown document](/layouts.md). An AI agent should start from
[`/agents/start.md`](/agents/start.md) instead: the short contract, in under
1,500 tokens. [`/agents/layouts.md`](/agents/layouts.md) gives every layout in one
line each, and `/agents/layouts/` has one Markdown file per layout.

## Swappable renderings (variants)

Some layouts offer several interchangeable looks over one authored content
shape — you change one class and the same Markdown re-renders a different way,
no re-authoring. The **`inventory`** layout (an eyebrow, a title, a bulleted
list of leads with their detail nested under each, and a closing insight) is the clearest example: its
default is a numbered **ledger**, and three variants restyle the identical
content:

- `inventory` — the default: numbered rows with hairline rules and an accent insight band
- `inventory cards` — an equal grid of cards with the insight as a centered pull-quote
- `inventory timeline` — a horizontal numbered run with the insight above
- `inventory magazine` — a magazine split: the insight beside a ruled item column

Write the list once, then swap `<!-- @meta{inventory} -->` for
`inventory cards` (and so on) to try each. The variants are looks of the one
`inventory` layout, so they don't add to the layout count.
See [`examples/inventory.md`](https://github.com/Laticent/feybon/blob/main/examples/inventory.md)
for one deck that renders the same content all four ways.

## The card-style nesting rule

Card-style layouts (`cards-grid`, `cards-stack`,
`decision`, `verdict-grid`, and others) expect **nested** list items,
not inline bold titles:

```markdown
- Title
  - body text continues here
```

Not `- **Title.** body text` — the autobold rule on those layouts would
make the body inherit the title's weight. The layout reference flags
this per layout, and the repo's commit-time validator catches it across
every deck.

## Closing a slide — key insight, note, source line

Almost any slide can end with up to two closing beats, written in plain Markdown
after the body. You type no class; the shape decides what you get.

```markdown
- Signal intake
  - Every request is logged with its source.
- Decision log
  - The call, the owner and the reason.

> Signals without decisions are noise.

Figures are pre-audit; final numbers ship in Q3.
```

| You write | You get |
|---|---|
| a trailing `> …` | a **Key Insight** panel across the foot of the slide |
| a paragraph after a list, table, quote or code block | a **below-note**: a muted footnote under a hairline |
| a paragraph that is only `_italics_` | an **annotation**: the source-line form, smaller, with a drawn spark |

The insight comes first and the note last. A paragraph after a paragraph is
ordinary body text, so prose never turns into a footnote by accident; `no-note`
on a slide keeps a closing sentence as body text.

**Where it lands depends on the layout.** On a chart, `diagram` or `video`, the
note is the figure's **caption**, drawn under the figure. Both beats together take
about a sixth of the slide; a dense `gantt`, `journey`, `matrix-grid` or `roadmap`
will not shrink to make room, so Feybon flags it as clipped. Trim it, or keep one beat. On a `quote`, the first
line after the quotation is the attribution and a second one is the note. On the
split layouts it closes the supporting column. A few layouts use the element for
their own anatomy and do not take it. The title, closing, divider and topic slides
take neither, by design: put the takeaway on the content slide it sums up. `math` and
the QR posters take neither,
`image` takes no note, and `inventory`, `policy-recommendation` and
`split-compare` draw your `> …` as their own insight. Each layout's page lists
what it takes (its `authoring.blocks`), and the editor flags a mismatch.

**When a slide is slightly too full**, the export names a fix it has checked: the
smallest `claim` that makes the slide fit. `claim-quiet` tones the header and footer
down and gives the content a little more room; `claim-hero` drops them and gives it a
lot more. Add it to the slide's record, `<!-- @meta{class=claim-quiet} -->`, or,
when several slides are crammed, to the deck's front matter as `claim: quiet`. No
words are cut and no type shrinks.
`npm run lint:deck -- deck.md --fit` gives the same advice while you draft.

**In a deck Marp renders** (the copy-and-go kit, the VS Code preview) the closing
beats are built by Feybon's runtime script, so they appear only where it runs.

## Modifiers

Nearly every layout accepts universal modifiers appended to the class —
`dark`, `light`, `scale-xl`, and treatments such as `tint-corner`.
For example `<!-- @meta{cards-grid, class=dark} -->` renders the grid on the
dark canvas. The poster layouts (`contact`, `wifi`, `gift-card`, `video`)
do not render several of them. The [catalog of modifiers](/agents/authoring/modifiers.md)
lists the core ones, grouped by what they are for, and each layout's page lists its own
variants.

## The `split:` key — your outline divides the slides

**By default, your headings split the deck.** The first `#` is the lead slide
and every `##` after it opens a new one, so the body is clean Markdown with no
separators to remember:

```markdown
---
palette: indaco
---

# Deck title          ← the lead slide

`Category · Date`

## First topic         ← a new slide

…body…

## Second topic        ← another slide
```

A slide's `@meta{NAME}` record (`<!-- @meta{NAME} -->`) and its eyebrow are written *above*
the heading (so the eyebrow renders above the title) and **stay with that
slide** — the break is pulled back over them, never orphaning onto the slide
before. The default is also **hybrid**: an explicit `---` still forces a break,
which is how you give a slide no heading at all (an image slide) or split two
slides under one idea.

To opt back into the classic behavior — split **only** on `---`, never on a
heading — set `split: rule` in front matter:

```markdown
---
split: rule    # separators only; headings never split
---
```

`split:` takes exactly two values — `headings` (the default) and `rule` — and a
misspelling is caught by the deck linter (`unknown-split`) rather than silently
falling back to the default.

## The `drawing:` key — a hand-drawn deck

A deck's **mode** is how the content itself is drawn — its type-and-geometry
hand — separate from its palette (`palette:`) and its finish (`finish:`). Set it
once in front matter and every slide inherits it:

```markdown
---
palette: carta        # palette — still owns the colors
drawing: sketch      # rendering hand — the whole-deck mode
---
```

(The key is `drawing:`, not `style:` — Marp already uses `style:` for inline-CSS
injection.) `drawing:` takes one of three values:

- **`clean`** — the clean baseline. The default when you omit the key.
- **`sketch`** — a hand-drawn register: felt-tip headings, a hand-sans for
  prose, and every card/box redrawn as a sketched frame.
- **`sketch-headings`** — hand headings and boxes, but a clean body font for
  text-dense slides.

The mode is **palette-blind** — it wobbles type and geometry, never color, so
it pairs with any palette. It **composes** with per-slide layouts (`drawing:
sketch` plus `<!-- @meta{cards-grid} -->` renders a hand-drawn grid) and with a
`finish:` **finish** (`drawing: sketch` + `finish: atrium` is a hand-drawn deck on
an atrium finish — the two are orthogonal axes). Add `<!-- @meta{class=no-sketch} -->`
to opt one slide back to clean. A misspelled value (`drawing: sketchh`) is caught by
the deck linter rather than silently rendering the baseline.

> **Moved in a recent release:** `sketch`/`clean` used to be `finish:` values.
> They're now `drawing:` — `finish:` is finishes only (`none` / `atrium` … `gallery`).

## Autocomplete in the editor

The **[Studio](https://feybon.studio/)** and the **[Playground](/playground/)** both complete
the deck vocabulary as you type, from the same catalog the layout reference
and the linter use. Every suggestion comes from fixed rules and works offline;
`Ctrl-Space` summons any of them on demand.

- **`palette:` in front matter** — the registered palette names. An unknown one
  renders an unstyled white deck, so the name stays valid.
- **`finish:` in front matter** — the finish-register names (`none`, `atrium`
  … `gallery`), the same set the linter validates, so a typo can't slip through.
  The **Deck setup** drawer also exposes Finish as a picker.
- **`drawing:` in front matter** — the rendering-mode names (`clean`,
  `sketch`, `sketch-headings`), linter-validated. The **Deck setup** drawer exposes
  Mode as a picker beside Finish.
- **`split:` in front matter** — the two split modes (`rule`, `headings`), again
  linter-validated. The **Deck setup** drawer exposes it as the Slide-splitting
  picker.
- **Inside a slide record, `<!-- @meta{…} -->`** — the layout names first
  (tagged by bucket; a layout is written as its bare word), then the field names, and after `class=` the
  modifiers that layout accepts, its own variants first and the universal ones
  after.
- **On an empty slide** — a `skeleton` completion drops the layout's slot
  scaffold already in the correct nesting, so a card-style slide starts from
  the `- Title` / `  - body` shape rather than the inline-bold trap above.
- **Other slide fields** — `header=`, `footer=`, `focus=`, and friends
  inside the same record.
- **Fence languages** — the language id after ` ``` `, including the
  `mermaid` and `chart` blocks Feybon renders.
- **Inside a `mermaid` block** — the Mermaid diagram and flow keywords.
- **Inside a `map` slide's list** — the country, state, and group names the
  basemap resolves, including blocs and categories like `European Union` or
  `Global South`, so the spelling matches on the first try.

### Type-ahead — suggestions open on their own

By default the popup opens **the moment your cursor enters a slide record
(`<!-- @meta{…} -->`)**, before you type anything — so the layout list is right there, and
picking a layout then pressing space cascades straight into its modifiers. Deck
directives (`palette:`, `finish:`, fence languages, …) stay quiet until you type or
press `Ctrl-Space`, so front matter doesn't pop a menu in your face.

## Inline validation — issues underlined as you type

The same authoring checks the linter runs (the footgun rules, content capacity,
unknown classes or map regions) also surface **inline in the editor**: an issue
is drawn as a wavy underline — red for an error, amber for a warning — with a
matching dot in the gutter, and hovering it shows the message and the fix. Where
a fix is mechanical (the inline-bold card/ledger trap, a body-less split item, a
retired gantt delimiter, an old `say:` note comment) the hover carries a **Quick
fix** button that rewrites the line for you in one undoable step. When the deck has
two or more findings of that rule, a **Fix all N in this deck** button sits beside
it and fixes every one, also as one undoable step. It's the same rule-based engine as the
Studio's **[Coach](https://feybon.studio/)** panel and the `lint-deck` CLI — just shown where
your cursor is. This runs in **both** the [Studio](https://feybon.studio/) and the
[Playground](/playground/).

Applying them differs by surface. In the Studio, the deck drawer's **Fix all
issues** applies every mechanical fix at once. In the Playground, **F8** /
**Shift-F8** jump between findings, **Ctrl-Shift-M** opens the lint panel, and
**Alt-Shift-F** applies every mechanical fix in the deck. Both say what they
fixed when they finish, and name any fix they did not apply, by slide and
reason, so an underline that stays comes with an explanation.

Validation is **on by default**. To turn it off for a deck, flip **Inline
validation** off in the Deck setup drawer (or write `validate: off` in front
matter) — useful for a deck built on bespoke local classes the linter doesn't
know. The choice lives in front matter, so it travels with the deck.

## Naming the deck

**A deck is named by its first heading.** Type `# Q4 Board Pack` onto the cover
slide and that is what the deck is called everywhere the Studio names it — the
deck switcher, the header, ⌘K, Share, and the `.md` / `.pdf` / `.feybon`
filenames. There is no separate "deck name" field to keep in step, and no rename
step: the name tracks as you type.

Sometimes the right *shelf* name is not the right *cover*. "Board pack — Q4 FY26
(final)" is what you want in the switcher and on the exported file; it is not
what you want set in 90pt across the title slide. For that, give the deck its own
name in **Deck setup → Look → Deck name** — leaving it blank keeps the deck named
by its first heading. The control writes a `title:` directive, which you can also
type yourself:

```markdown
---
title: Board pack — Q4 FY26 (final)
---

<!-- @meta{title} -->

# Q4
```

The switcher, Share, and the export filename read **Board pack — Q4 FY26
(final)**; the cover slide still reads **Q4**. Precedence is `title:` → first
heading → the name the deck was created under, so a deck with no `title:` behaves
exactly as before. An empty `title:` is ignored rather than blanking the name.

**Rename edits whichever of the two the name came from.** The Rename item in the
deck menu rewrites the `title:` line on a deck that has one (leaving the cover
slide alone) and the first heading on a deck that doesn't — and it says which
before you commit. It never silently adds front matter to a deck that had none:
that's what the Deck name field is for.

**Naming a deck touches one line.** Both the Deck name field and the menu Rename
rewrite only the `title:` line itself — your other directives keep their order and
their values, comments you've left in the block survive, and a Windows-authored deck
keeps its line endings.

## Sharing a deck someone else can edit

To hand a deck to someone who will **edit** it, send one of these. They open it from
the deck switcher with **Import deck…**, right under **New deck** (also in ⌘K), or
drop the file anywhere on the Studio, and get your deck exactly as you wrote it, as a
new deck of their own. A drop never changes the deck they have open, and a drop while
presenting is ignored. The Library and
the editor keep their own drops: a palette or layout file dropped on the Library is
added there, and the editor takes dropped text.

| Send | What they get |
|---|---|
| **Share → Feybon project (.feybon)** | The deck, its review comments, the saved palettes, layouts and finishes it uses, and the Library photos it names (an "Include photos" switch, on by default). The complete handoff. |
| **Share → PDF** or **PowerPoint**, with **Re-openable in Feybon** on | A normal PDF or PowerPoint that also carries the deck. Anyone can view it; anyone with Feybon can import it and edit. |
| **Share → Webpage (.html)** | The self-contained player, which always carries the deck. |
| **Share → Markdown** | The source, and nothing else. |

**Re-openable in Feybon is off by default**, because the deck it carries includes
your speaker notes and any hidden slides. The switch is remembered per deck: turn it
on for a deck you pass between collaborators, and leave it off for the board PDF you
send outside. Review comments never ride in a PDF or PowerPoint this way. To pass
comments along, send the `.feybon` file.

A PDF or PowerPoint exported **without** the switch (or from before it existed) holds
only pictures of the slides. Import says so and doesn't guess. Ask the sender for the
`.feybon` file, or for a copy exported with the switch on.

## Deck setup (front matter without the YAML)

In the [Studio](https://feybon.studio/), the **Deck** panel holds these settings, so you
never hand-write the `---` block. In the [Playground](/playground/), the
**Deck setup** drawer (the sliders button beside the settings chip) edits the
front matter through plain controls, and the Markdown body stays content-only.
The drawer covers the whole-deck settings: the **deck name** (see Naming the deck above),
**palette**, slide **size** (landscape HD / 4K /
Standard, plus social/mobile Square / Portrait / Story / Mobile),
**page numbers**, running **header** / **footer**, **inline validation** on/off,
and a few advanced ones
(a default slide **class**, **math** renderer, document **language**). The
controls are pre-filled from whatever front matter the deck already has, and
each change writes a minimal block back to the top of the source — so the
values persist across refreshes and travel with an exported `.md`. A deck with
nothing configured carries no front matter at all.

**Palette is one value in three places.** The top-bar palette picker, the Deck
setup drawer's palette select, and the editor's `palette:` line are kept in sync:
pick a palette in either control and it's written into the deck (and the
preview + page recolor); type a valid `palette:` in the editor and the picker
follows. Only a registered palette is applied — a typo stays in your source so
you can fix it, but the deck keeps rendering in the last valid palette rather
than going unstyled, and the drawer flags it.

## Chrome — show or hide the slide furniture

Every deck carries a standard set of *chrome*: the running **header** and
**footer** bands, the **page number**, the **section rail** (the row of
progress dots that tracks where you are between dividers) and the **logo**. You
control each one at **two scopes** — set the baseline for the whole deck, then
change one slide with a word in its record's `class=`.

Every one of them is a **switch**, and every switch is spelled the same way:
`no-X` turns it off, `with-X` turns it back on for one slide.

| Element | Whole deck | One slide (`class=` in its record) | On by default? |
|---|---|---|---|
| Running header | `header: "Acme — Q3"`, or `class: no-header` | `no-header` · `with-header` | once you give it text; not on a title |
| Running footer | `footer: "Confidential"`, or `class: no-footer` | `no-footer` · `with-footer` | once you give it text, on every slide |
| Page number | `pagination: false`, or `class: no-pagination` | `no-pagination` · `with-pagination` | yes — except title, divider, topic and closing |
| Section rail | `class: no-progress` | `no-progress` · `with-progress` | on when the deck has dividers |
| Logo | `logo: …`, or `class: no-logo` | `no-logo` · `with-logo` | on once you set `logo:` |

A front-matter `class:` reaches **every** slide, including one that sets its own
`class=` in its `@meta{…}` record (`<!-- @meta{class=…} -->`): the slide's classes are added to the deck's, never swapped
for them. (That is Feybon's rule. Marp's own is the opposite, a slide's classes
replace the deck's, so in a deck Marp renders, put deck-wide classes in the
settings block below.) So `class: no-progress` takes the rail off everywhere, and one slide
brings it back with `<!-- @meta{content, class=with-progress} -->`. A slide's `with-X`
always wins over a `no-X` from the deck.

`silent` turns the header, footer, page number and rail off together for one
slide. A `with-X` wins over it too: `<!-- @meta{content, class=silent with-pagination} -->`
is a clean slide that keeps its page number.

The same spelling covers every other switch a slide can carry — callouts,
motion, the spectrum accents, the heading rule, the finish, the below-note and
more. The full list is in [Switches](/reference/switches/).

**In an Export-to-Marp bundle** the deck-wide settings (`class:`, `color-mode:`,
`finish:`, `logo:`, …) sit in a settings block directly under the front matter,
and that is where you change them. Every place that opens the bundle (marp-cli,
the VS Code preview, VS Code's Export command) reads that block as you edit it,
provided Feybon's runtime script runs there: the VS Code preview runs it only at
security level *Disable*, and says so across the top when it does not. The same
block works in a hand-written deck that uses the copy-and-go kit.

A `header`, `footer` or page-number field in a slide's record sets **that slide
only**: `<!-- @meta{header=Appendix} -->` on slide 12 puts the text on slide 12
and nowhere else. This is where Feybon differs from Marp, which
carries the plain form onto every later slide. To set one for every slide, put it
in the front matter.

For a slide that wants **none** of the standard chrome — a bookend, a full-bleed
statement — `silent` clears the header, footer, and page number in one token:

```markdown
<!-- @meta{content, class=silent} -->
## Nothing but the message
```

To let the content dominate *without* stripping the title, reach for the
**claim** presets (`claim-hero`, `claim-quiet`) instead — they recede the chrome
but keep the slide labeled, because a board slide should never go untitled.

In the **Studio**, these live in the Deck inspector's **Running marks** group —
all deck-wide, and every slide inherits them. The header and footer are **text
fields** (you type the running copy the band will read; clear the field to turn
it off), while page numbers and the section rail are switches. The *This slide*
drawer's Chrome section carries the per-slide overrides (Clean slide · Hide
header · Hide footer · Hide page number · Hide rail).

## Hide a slide

A hidden slide stays in your deck and in the editor, but Present and every
export leave it out: the PDF, PowerPoint, LibreOffice, images and the webpage.
Use it for a backup slide, an appendix you may need for questions, or a draft
you are not ready to show. Put a record with `hide` at the top of the slide:

```markdown
<!-- @meta{hide} -->
## Backup: the full cost model
```

`<!-- @meta{hide} -->` and `<!-- @meta{hide=true} -->` mean the same thing, and
`<!-- @meta{hide=false} -->` shows the slide again. Hiding is per slide: it never
carries onto the slides after it.

**Page numbers count only the slides your audience sees.** Hide slide 3 of 6
and the PDF reads 1 to 5, with no gap. A hidden divider opens no section, so the
section rail counts only the dividers that show.

In the **Studio**, open a slide's menu (the ⋯ on its pill, a right-click, or a
tap on the current slide) and choose **Hide Slide**. The slide keeps its place
in the strip with an eye-off mark where its number was, and the preview bar
shows a **Hidden** chip. Choose **Show Slide** from the same menu, or tap the
chip, to bring it back. The command palette has both.

## Where to go next

- [Deck settings](/guides/deck-settings/) — the front-matter block: palette, chrome,
  accents, motion and voice for every slide at once.
- [Status and labels](/guides/status/) — state marks like `[x]` and `[!]`,
  `{LABEL}` pills and status words: which one to reach for, and where each works.
- [Palettes](/guides/themes/) — choose or author a palette.
- [Layout reference](/layouts/) — every layout's
  authoring contract.
- [Studio](https://feybon.studio/) — author a full deck in the browser
  (autocomplete, live linting, coaching, present, export).
- [`design/skill.md`](https://github.com/Laticent/feybon/blob/main/design/skill.md)
  in the repo — the full deck-authoring contract.
