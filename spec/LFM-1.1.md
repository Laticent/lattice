# LFM 1.1 — Lattice-Flavored Markdown

<!-- spec-parts
schema: tools/build-docs-portal.js lib/components/index.js
reference: lib/engine/index.js lib/authoring/lint-core.js docs/src/lib/segno/ docs/src/lib/lente/tags.ts
tests: spec/conformance/lfm/ tools/lfm-conformance.js
-->

**Version:** 1.1 · **Status:** Draft, for the owner's sign-off · **Date:** 2026-10-08 · **Owner:** @saden1
**Supersedes:** [LFM 1.0](./LFM-1.0.md) once ratified. 1.1 adds the front-matter registers (§2.3), the `_lens` tag (§2.4) and the inline notation (§3.6). It also changes three things 1.0 left open. A `header` or `footer` slide comment now sets its own slide only, and `paginate` is front matter only and on by default (§2.3); 1.0 left both keys to Marpit. A renderer now starts a slide at a heading unless the deck sets `split: rule` (§2.2); in 1.0 that was optional. A 1.0 deck that uses any of these can render differently under 1.1.
**License:** [CC-BY-4.0](#12-governance--license)

LFM (Lattice-Flavored Markdown) is the authoring dialect of the
[Lattice](../README.md) slide engine. Its name follows *GitHub-Flavored
Markdown*: LFM is **a profile of Markdown, not a new language.**

> **LFM = CommonMark + GFM task lists + the Lattice extension set.**

A document written in LFM is a valid Markdown document. Every LFM extension
MUST render readably in a CommonMark viewer that has **no knowledge of
Lattice** — GitHub, GitLab, Bitbucket, and Confluence included. That property is
**graceful degradation**, the governing rule of the standard and the criterion
for adopting any future extension (§5).

This document specifies what LFM adds to Markdown, how each addition degrades,
and what makes a document *conformant*. It does not specify a parser: LFM rides
CommonMark, and any conformant CommonMark/GFM parser plus the extension handlers
below is a conformant LFM implementation.

---

## 1. Conformance levels

LFM defines three levels so a tool can advertise precisely what it supports.

| Level | Name | What it means |
|---|---|---|
| **L0** | *Markdown-faithful* | The document is valid CommonMark + GFM. An LFM-unaware renderer produces a readable result. **Every conformant LFM document is L0.** |
| **L1** | *Lattice-structured* | The renderer understands the **slide** and **block** extensions (§2–§3): `_class` directives, front-matter directives, the `_lens` tag, the card grammar, state markers and the inline notation. It produces Lattice layouts. |
| **L2** | *Lattice-diagnostic* | The tool additionally implements the [Diagnostic Protocol](./diagnostics.md): it validates a document, reports findings with stable rule IDs, and offers machine-applicable fixes. |

A **conformant LFM document** is valid at L0 and follows the grammar in §2–§4
for every Lattice construct it uses. A **conformant LFM renderer** declares the
highest level it implements.

## 2. Slide-level extensions

### 2.1 The `_class` directive

A slide selects a Lattice component with a Marpit class directive — an **HTML
comment**, so it is invisible in every Markdown renderer:

```markdown
<!-- _class: split-compare -->
```

The value is a space-separated list of one **component name** plus zero or more
**modifier tokens** (§4). The complete, machine-readable vocabulary of names,
modifiers, slots, and skeletons is published in
[`dist/docs/grammar.json`](../dist/docs/grammar.json), generated from the
component manifests.

- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

### 2.2 Slide separators

Slides are separated by a thematic break on its own line (`---`). This is
CommonMark `<hr>`; an unaware renderer shows horizontal rules between sections.

A renderer also starts a slide at a heading unless the deck sets `split: rule` (§2.3): within
each `---`-separated section, every `#` or `##` after the section's first heading starts a new
slide; `###` and deeper never do. A `---` still divides with headings on. So a deck whose every
`---`-separated section holds at most one `#` or `##` has the same slides either way, and a deck
with more does not. A slide's lead-in (its directive comments, and an eyebrow written above the
heading) belongs to the heading's slide, not the one before.

- **Degrades to:** horizontal rules. **L0-clean.**

### 2.3 Front-matter directives

A leading YAML front-matter block carries deck-wide directives. Besides Marpit's own
(`theme`, `class`, `header`, `footer`, …), LFM 1.1 defines two kinds of key.

**`header` and `footer` are set for every slide only in front matter.** In a slide comment, in either
spelling (`<!-- header: H -->` or `<!-- _header: H -->`), they apply to that slide only. This differs from Marpit,
where the plain spelling carries onto every later slide. A slide drops the deck's chrome with `_class: no-header`
or `no-footer`. A renderer that exports to Marpit MUST write such a comment in the underscore spelling, so the
exported deck renders the same.

**`pagination` is a front-matter key only, and on unless it says off.** It replaces Marpit's `paginate`, which an L2
tool reports as `key-renamed` with a fix that renames it. A `pagination` or `paginate` slide comment, in either
spelling, has no effect. A slide drops its page number with `_class: no-pagination` and keeps it with `with-pagination`; a
component may opt out in its manifest. A renderer that exports to Marpit MUST write the result as Marpit's own
`paginate:` front matter and `_paginate` comments, so the exported deck numbers the same slides.

**Registers** set one deck-wide choice from a list of values. Each value is a word, matched
without regard to case (`drawing: Sketch` is `sketch`). A renderer applies the register to every
slide. A single-word register whose value is not in the list MUST NOT change the render. A
register that takes one word per axis (`backdrop:`, `card-tag:`, `spark:`, `icon:`) applies each word
it knows and ignores the rest, so `card-tag: corner foot` places tags in the corner. Either way, an L2
tool reports an unknown word, or a second word for one axis, as `unknown-<key>` (the rule ID in the
last column).

Many registers also have a per-slide token a slide's `_class` can carry (`card-lift-on`, `slide-corners-rounded`,
`inline-code-literal`). Those tokens are listed in `lib/base/base.registers.docs.md`; 1.1 does not
specify them, and `split:` and `preset:` have none.

| Key | Values (default first, where one applies) | What it sets | Rule |
|---|---|---|---|
| `drawing:` | `clean` · `sketch` · `sketch-headings` | The rendering mode: clean, or drawn by hand. | `unknown-drawing` |
| `finish:` | `none` · `atrium` · `meridian` · `strata` · `halo` · `ledger` · `nimbus` · `loom` · `savile` · `gallery` | The backdrop painted behind every slide. A host MAY also accept the name of a finish package it holds or the deck carries (LATTICE-FILE §4); the list is the finishes every renderer knows. | `unknown-finish` |
| `backdrop:` | a strength (`20` `40` `60` `80` `full`), a mask (`clear` `open` `clear-footer` `clear-hero`) or a spot (`spot-tl` `spot-t` `spot-tr` `spot-l` `spot-c` `spot-r` `spot-bl` `spot-b` `spot-br`); up to one of each | How strongly the finish shows, and where it clears. | `unknown-backdrop` |
| `preset:` | `classic` · `editorial` · `brand` · `minimal` | A named look that sets several registers at once, and MAY also recommend `theme:`, `color-mode:`, `drawing:`, `chart-finish:`, `color-intensity:` and `backdrop:`. A register the deck sets itself wins over the preset's, and a color-axis token in a deck-wide `class:` (such as `dark`, `light` or `print`), or a `-dark` theme, keeps its color mode over a recommended one. | `unknown-preset` |
| `split:` | `headings` · `rule` | How the deck divides into slides: at headings as well as `---` (§2.2), or at `---` only. | `unknown-split` |
| `stamp-shape:` | `tab` `notch` `bracket` `seal` `pill` `ribbon` `flag` `underline` `dot` `mark` `veil` `stroke` `pin` | The shape of a slide's marker. | `unknown-stamp-shape` |
| `status-shape:` | `stripe` · `edge` · `glow` | The marker's tone shape. | `unknown-status-shape` |
| `spectrum:` | up to one word per axis: style (`rainbow` `solid` `duo` `mono` `off`), edge (`top` `left` `right` `bottom`), weight (`regular` `hairline` `thick`) | The stripe on the slide edge: its gradient, the edge it sits on, and how thick it is. `off` drops the stripe; the accents in the content keep their style. | `unknown-spectrum` |
| `card-spectrum:` | up to one word per axis: style (`off` `rainbow` `solid` `duo` `mono`), edge (`left` `top` `right` `bottom`), weight (`regular` `hairline` `thick`) | The stripe on each card, with its own style: no key follows another. An edge or weight with no style means `rainbow`. | `unknown-card-spectrum` |
| `trim-spectrum:` | `quiet` · `rainbow` · `solid` · `duo` · `mono` | The style of the structural accents: table rails, code strips, rules. | `unknown-trim-spectrum` |
| `heading-rule:` | `auto` · `full` · `short` · `accent` · `none` | The underline beneath a slide heading. | `unknown-heading-rule` |
| `eyebrow:` | `plain` · `dot` · `stroke` · `arrow` · `underline` | The decoration on a kicker (§3.4). | `unknown-eyebrow` |
| `headline-align:` | `auto` · `left` · `center` · `right` | The alignment of a slide's framing text. | `unknown-headline-align` |
| `card-lift:` | `off` · `on` | Whether cards are raised off the slide. | `unknown-card-lift` |
| `align:` | up and down `top` · `middle` · `bottom` · `spread` · `fill`; side to side `left` · `center` · `right` · `full` | Where content sits on the slide. One word or two, in any order; `center` alone centers both axes. Omitted, each component keeps its own. | `unknown-align` |
| `card-tag:` | up to one word per axis: color (`color` `neutral` `bare`), size (`small` `regular` `large`), placement (`corner` `foot` `notch` `band` `inline`), alignment (`start` `center` `end`) | The look of a card's tag. | `unknown-card-tag` |
| `image-card:` | up to one word per axis: placement (`top-left` `top` `top-right` `center` `bottom-left` `bottom` `bottom-right`), backing (`solid` `soft` `sheer` `clear`, or a level in 5% steps: `5%` `10%` `15%` `20%` `25%` `30%` `35%` `40%` `45%` `50%` `60%` `65%` `70%` `75%` `85%` `90%` `95%`), ink (`light` `dark`), size (`sm` `md` `lg`), density (`regular` `compact`), shape (`float` `band`) | The text card on an `image` slide that floats its words over the photo (`full-bleed`, `statement`). Image slides only. | `unknown-image-card` |
| `cover-layout:` | up to one word per axis: a surface (`inverse` `light`) and a composition (`centered` `masthead` `ledger` `column` `label` `stage` `frame` `poster`) | The front and back cover. The surface is the dark inverse panel (default) or the deck's light canvas, in both color modes; the composition sets how the heading block sits on it (`centered`, the default, is the block centered on the slide). Title and closing slides only; dividers and `topic` keep their own surfaces. | `unknown-cover-layout` |
| `slide-corners:` | `square` · `rounded` | The corners of the slide itself. | `unknown-slide-corners` |
| `chart-finish:` | `pigment` · `etch` · `tone` · `ink` · `accent` | How every chart spends its color: a finish and, under `tone`, a source (the hue tone draws in), one word per axis in either order (`tone ink`). A look with no absent state, like `icon:` and `spark:`: a deck that names none wears `pigment`; a deck that names no source draws tone in chart color one. A source under another finish does nothing and is diagnosed (`chart-finish-source-needs-tone`). Replaces `marks:` with `color-intensity:` (`marks-split`). | `unknown-chart-finish` |
| `color-intensity:` | `muted` · `vivid` | How loud every status color on the slide is, under any finish and not only in charts. A deck that names none wears `muted`. | `unknown-color-intensity` |
| `callout:` | `on` · `off` | Whether the callout plugin draws the callouts an author pins to a chart's marks (`@callout{…}`); `off` hides them. | `unknown-callout` |
| `spark:` | up to one word per axis: frame (`framed` `bare`), look (`pigment` `etch` `tone`), corners (`square` `rounded`) | The deck's default for inline sparks (§3.6). | `unknown-spark` |
| `icon:` | up to one word per axis: frame (`framed` `bare`), look (`pigment` `etch` `tone`), corners (`square` `rounded`), draw (`font` `svg`) | The deck's default for inline icons (§3.6). `draw` says how an icon is drawn: a glyph of the Lattice Icons font (`font`, the default) or its drawing (`svg`); both look the same, and a renderer that has no icon font may draw `svg` for both. | `unknown-icon` |
| `avatar:` | up to one word per axis: shape (`circle` `rounded` `square`), frame (`framed` `bare`) | The deck's default for avatars. | `unknown-avatar` |
| `video:` | up to one word per axis: size (`md` `sm` `lg`), frame (`bare` `mat` `keyline` `float` `device` `corners`), finish (`none` `nimbus` `nimbus-20` `nimbus-40` `nimbus-60` `nimbus-80` `nimbus-full` `halo` `halo-20` `halo-40` `halo-60` `halo-80` `halo-full` `meridian` `meridian-20` `meridian-40` `meridian-60` `meridian-80` `meridian-full`), tone (`natural` `duotone` `duotone-20` `duotone-40` `duotone-60` `duotone-80` `duotone-full` `grayscale` `grayscale-20` `grayscale-40` `grayscale-60` `grayscale-80` `grayscale-full`) | The deck's default for video posters (the media display layer). A finish or tone word may carry its strength after a hyphen, or after an equals sign as a record writes it (nimbus=40). A slide's class or a record's own word overrides it. | `unknown-video` |
| `inline-code:` | `rich` · `literal` | Whether the inline notation (§3.6) runs. `literal` leaves every single-backtick span as code. | `unknown-inline-code` |
| `claim:` | `framed` · `quiet` · `hero` · `bleed` | The treatment of a slide's lead claim. | `unknown-claim` |
| `color-mode:` | `light` · `dark` · `system` · `inherited` · `print` | Which palette the deck renders in. | `unknown-color-mode` |
| `fit:` | `pack` · `heal` · `report` · `trim` | What the renderer may do to make a slide fit: split by measurement (`pack`, the default: a slide that fits stays whole, and one that overflows packs as many members a page as fit, measured), split by count (`heal`), only report, or split by count and cut (`trim`). The older key `guards:` (`loose` for `heal`, `strict` for `trim`) is retired: the reference implementation no longer reads it and reports it as `key-renamed`. | `unknown-fit` |
| `venue:` | `laptop` · `huddle` · `conference` · `hall` · `phone` · `tablet` | Where the deck is seen, which sets its type scale. The default is `laptop` on a 16:9 deck and `phone` on a square, portrait or story one, and the deck's shape sets each venue's step. | `unknown-venue` |
| `typography:` | `classic` · `editorial` · `condensed` · `festival` | The curated type set: heading and body faces, the eyebrow and the chart text. A preset may carry one; this key wins. | `unknown-typography` |

**Settings** carry a value that is not one word from a list.

| Key | Value | What it sets | Rule |
|---|---|---|---|
| `logo:` | the file (a path, a URL, or the built-in lattice), then up to one word per axis: a placement (`top-right` `top-left` `top-center` `bottom-left` `bottom-center` `bottom-right`), a color (`auto` `accent` `ink` `muted` `canvas` `inverse` `brand` `accent-ink` `accent-canvas` `ink-canvas`), a plate (`no-plate` `plate`), a size (`md` `sm` `lg`), a scope (`all` `title`), in any order | The deck's logo on every slide, and how the logo looks and where it sits. A placement word hides the header, footer or page number in that band. | `unknown-logo` |
| `progress-track:` | up to one word per axis: a placement (`right` `center` `edge`), a style (`dots` `line`), a show (`on` `off`) | Where the section rail sits and how it looks. By default it draws in a deck of 3+ sections and 15+ slides; `on` lowers that to 2 sections, `off` hides it. | `unknown-progress-track` |
| `agenda:` | up to one word per axis: a style (`contents` `circles` `checks`), a pages (`pages` `no-pages`) | How every agenda that names no style of its own looks, and whether an agenda filled from the dividers shows each section's page number. An agenda the author wrote keeps its own list and page numbers. | `unknown-agenda` |
| `plugins:` | a list of plugin names | The plugins the deck needs loaded. It only adds: a renderer that loads more by default still does. | `unknown-plugin` |

**Delivery** keys change no rendered pixel. They tell a self-presenting player how to
present the deck, so a renderer ignores them, but an export MUST keep them.

| Key | Values | What it sets | Rule |
|---|---|---|---|
| `pace:` | `natural` · `brisk` · `deliberate` | How long a narrated slide holds before and after speaking. | `unknown-pace` |
| `delivery:` | `restrained` · `expressive` · `somber` | How a narrated guide gestures. | `unknown-delivery` |
| `greeting:` / `closing:` | text | What a narrated deck says first and last. A `{placeholder}` the voice would read aloud as written is `unknown-bookend-placeholder`. | — |

A *host application* MAY read its own front-matter keys that LFM does not define, and a
conforming renderer ignores them. The Lattice Studio reads `title:` to name a deck, for
instance. Such keys are application metadata, not language surface. Because a renderer ignores
a key it does not know, a misspelled key (`finsh: halo`) silently drops its setting, so an L2
tool SHOULD report a top-level key that neither LFM nor the tool's host reads as `unknown-key`,
a warning. The reference implementation's list of keys is `lib/core/deck-settings.js`; it
accepts Marp's own keys (`marp:`, `headingDivider:`, `author:` …) so a Marp deck does not warn.

The value lists above are the ones the reference implementation ships, each defined once
in `lib/core/resolve-<key>.js` (`*_NAMES`), or for a plugin's register (`spark:`, `icon:`,
`avatar:`, `legend:`) in the plugin's manifest. The keys themselves are rows of `lib/core/deck-settings.js`, and a row
marked `spec: '2.3'` must have a line in the tables above. The full behavior of every register is
documented in `lib/base/base.registers.docs.md`. Where that page and this table disagree
about a value list, this table is the contract and the disagreement is a defect.

- **Degrades to:** front matter is hidden or shown as a metadata table, depending on the
  host. **L0-clean.**

### 2.4 The `_lens` tag (reader-lens membership)

A slide declares the reader lenses it belongs to in one HTML comment, written like a class
directive:

```markdown
<!-- _lens: brief ask -->
<!-- _lens: -evidence -->
```

The value is a space-separated list of lens ids. A bare id or `+id` puts the slide **in**
that lens; `-id` takes it **out**. Ids are compared exactly as written, so authors write them
in lowercase; `_lens` itself is lowercase, and a renderer MUST NOT treat `_Lens` as a lens tag.
A tag that both includes and excludes one id carries both, and what that means is the host's
call. Only a slide's first `_lens` comment outside a fenced
code block counts.

A `_lens` tag is a directive (§3.5), so it is never a speaker note, and a renderer MUST NOT
copy it into rendered or exported output: it says who a slide is for, which an exported
deck should not reveal. What a lens *does* (which slides a reader sees) belongs to the host
application. LFM fixes only the tag. The reference implementation is
`parseSlideTags` in `@laticent/lente`.

- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

## 3. Block-level extensions

### 3.1 The card grammar (nested-list slots)

Card-style and ledger layouts read a **title + body** from a nested list (a
*card-style* layout is one whose grammar declares a card slot; the set is
published in [`dist/docs/grammar.json`](../dist/docs/grammar.json)). The
canonical shape is:

```markdown
- Title
  - body text
```

The inline form `- **Title.** body` is **not** valid LFM on a card-style
layout: the body inherits the title's weight. This is enforced as a diagnostic
(`card-style-inline-title`, with an autofix). Ledger/numbered layouts use the
ordered form:

```markdown
1. Name
   - body text
```

- **Degrades to:** a nested bullet list — exactly what it reads as. **L0-clean.**

### 3.2 State markers

A single-character marker at the start of a list item (or alone in a table cell,
or inside single-backtick inline code) encodes an answer. The grammar is
**shared** across `checklist`, `verdict-grid`, `obligation-matrix`, `roadmap`,
`pricing`, `state-cells` tables and inline marks, and each marker MUST carry the
same answer in every one of them. A component MAY name an answer in its own
words (a roadmap's *missed* for `[!]`); it MUST NOT change the answer.

| Marker | Answer | Notes |
|---|---|---|
| `[x]` | yes / done / met | GFM task-list syntax. |
| `[-]` | partly / in progress | **Not GFM syntax** (see §5.1). |
| `[!]` | no / failed / not met | **Not GFM syntax** (see §5.1). |
| `[?]` | unknown — looked at, cannot be settled | **Not GFM syntax** (see §5.1). |
| `[ ]` | open — not started, not assessed | GFM task-list syntax. |
| `[/]` | does not apply / out of scope | **Not GFM syntax** (see §5.1). |

`[X]` (capital) is **not** a marker. GFM reads it as a *checked* box, the
opposite of what a cross suggests, so LFM leaves it literal.

- **`[x]` / `[ ]` degrade to:** real checkboxes in any GFM host. **L0-clean.**
- **`[-]` / `[!]` / `[?]` / `[/]` degrade to:** literal text (`[-] …`). Readable
  but not a checkbox — LFM's only non-GFM-clean construct (§5.1).

### 3.3 Fenced sub-languages (charts, diagrams & motion)

A fenced code block with a recognized info string is a **sub-language**. Each
is its own mini-spec; LFM only requires that it degrades to a code block.

| Info string | Sub-language | Degrades to |
|---|---|---|
| `functionplot` | A [function-plot](https://mauriciopoppe.github.io/function-plot/) graph spec (JSON body: mathematical functions + axes). Used today by the `math` component's `canvas` variant to draw a curve beside an equation. | A code block showing the JSON config. **L0-clean.** |
| `mermaid` | Mermaid (passthrough), used by the `diagram` component. | A code block. **L0-clean** (and Mermaid-aware hosts render the diagram). |
| `math` | A TeX display equation, used by the `math` component, written as a fence instead of `$$…$$`. | A code block showing the TeX. **L0-clean.** |
| `anima` | An Anima motion-scene spec (JSON body), used by the `scene` component to animate its poster still on the HTML and present surfaces. The PDF keeps the poster. | A code block showing the JSON spec. **L0-clean.** |

Each fence is **named after the library that renders it**: `functionplot` for
function-plot, `mermaid` for Mermaid, `anima` for Anima, Lattice's own motion
host. This matches how the equation half of the
`math` component uses standard `$$…$$` to pass through to KaTeX. LFM does
**not** rebrand these libraries or claim to own their config languages.

What LFM owns is narrow and consistent across every fence: the fence
registration, the SVG **theming** that makes the output inherit the deck's
palette tokens, and the **degradation contract**. The fence body is the
renderer library's own configuration language, not Markdown, and LFM does not
own its schema — including Anima's, which Lattice writes but which belongs to
the Anima host (its scene parser validates it), not to this spec.
[`dist/docs/grammar.json`](../dist/docs/grammar.json) records
each fence's library, component, and deprecated aliases; the config schema stays
with that library, so this prose spec stays stable as those options evolve.

> **Deprecated alias.** The `functionplot` fence was previously named
> `latticeplot`. That name implied a Lattice-owned grammar that does not exist
> (the body is function-plot's, verbatim), so it was renamed for honesty.
> ```` ```latticeplot ```` is accepted as a **deprecated alias for one release**
> and will be removed in a future major version. See the
> `2026-06-13-lfm-standard` decision note.

### 3.4 Other inline conventions

- **Eyebrow / subtitle / hero number** and similar slot conventions are
  ordinary Markdown (a leading inline-code span, an `<em>`-wrapped unit, an
  `<h2>` lifted into a panel). They are structural reads over standard Markdown,
  documented per component in `grammar.json`, and are **L0-clean** by
  construction.

### 3.5 Speaker notes

An **HTML comment on a slide that is neither a directive nor a tooling pragma**
is that slide's speaker note. This is Marp's own semantics, unchanged:

```markdown
# The slide title

<!-- Open cold. Pause two seconds before the first word. -->
```

A slide may carry several note comments; they are concatenated in order. Two
comment kinds are **not** notes, matching Marpit exactly:

- **Directives** — `<!-- _class: … -->`, `<!-- paginate: true -->`, and any
  comment that parses as a block of known directive keys (§2.1, §2.3).
- **Tooling pragmas** — `markdownlint-*`, `prettier-ignore[-start|-end]`, and
  `lint disable|enable|ignore …` (the editor/formatter control comments). The
  recognized set is Marpit's `magicCommentMatchers`, mirrored in the reference
  implementation `lib/authoring/notes-core.js` so every render path agrees on
  the note/non-note boundary.

A conformant L1 renderer SHOULD surface notes through whatever presenter channel
it offers. How a note is *presented* is implementation-defined; *what counts as a
note* is the contract above, and that boundary is what conformance fixes. Among
the reference render paths today, **Lattice's emulator** materialises notes — a
per-page PDF text annotation plus a hidden `aside.lattice-notes` element in the
HTML sidecar; under marp-cli the same comments are marp-core's native notes
(surfaced by `marp --pdf-notes` or a PPTX export); the VS Code preview does not
surface them yet.

The **directive and tooling-pragma exclusions** above are the pinned part of the
contract: they are identical across implementations (the reference
implementation pins them against marp-core's documented comment-collection
behavior — hardcoded expected outputs, not a live marp-core comparison; see
`test/unit/authoring/notes-core.test.js`). A few rare
comment-*placement* cases are explicitly **not** guaranteed identical, because
they depend on how a given parser segments comments rather than on the note
boundary: a comment buried inside a raw HTML block, two comments with no blank
line between them, and a single comment that mixes a directive with prose. A
conformant tool MAY collect these differently; authors should keep a note in its
own comment, on its own line.

- **Degrades to:** nothing visible — an HTML comment is invisible in every
  Markdown renderer, and on GitHub/GitLab a comment is already how an author
  leaves an out-of-band remark. **L0-clean.**

### 3.6 Inline notation (pills, marks, sparks and icons)

A **single-backtick inline code span** whose whole content matches one of the forms below
renders as a drawn element instead of code. Every form shares one notation
([Segno](../docs/src/lib/segno/README.md)): an opening sigil and brace, a comma-separated
list of words, a closing brace. The first item is the subject; the rest are modifier words
in any order, each also writable by name (`shape=tag`). An item that holds a comma, `|`,
`=`, `[`, `]`, `{`, `}` or `"` is quoted (`{"Cost, excluding tax"}`).

| Form | Example | Renders as |
|---|---|---|
| `{LABEL, …}` | `` `{BETA, tag, c4}` `` | A **pill**: a label in a shape and a color. |
| `[x]` `[-]` `[!]` `[?]` `[ ]` `[/]` | `` `[x]` `` | A **state mark** carrying the §3.2 answer. |
| `~{DATA, …}` | `` `~{12 14 17, end}` `` | A **spark**: a chart the size of a word. |
| `^{NAME, …}` | `` `^{database, c3}` `` | An **icon** (the `icons` plugin). |

**Pill words.** A shape (`tag` `tag-bordered` `chip` `circle` `chevron-right`
`chevron-left` `diamond`; none gives the capsule `pill`), a color slot (`c1` … `c12`), a
size (`sm` `md` `lg`), and `icon=NAME` to lead the label with an icon.

**Spark data and words.** The data is a series of 2 to 48 numbers, space-separated and
oldest first, or a ratio (`72/80`, or `72%` for 72 of 100). The words are a type (`line`
`area` `bar` `step` `winloss` for a series, `line` by default; `ring` `bullet` for a ratio,
`ring` by default), a size (`sm` `md` `lg` `fill`), `zero`, markers (`end` `minmax`), a color
slot (`c1` … `c12`), and the frame, look and corner words of the `spark:` register (§2.3).

**Icon words.** A color slot, a size (`sm` `md` `lg`), the frame, look and corner words of the
`icon:` register (§2.3), and `label="…"` for what a screen reader says.

Four rules hold for every form:

1. **All or nothing.** A span that does not parse, or that names a word the form does not
   know or names one twice, renders as the code it is. A renderer MUST NOT draw a partial
   element. An L2 tool reports a pill that quoting would fix (`pill-literal`), a spark that
   does not parse (`spark-literal`) and a plugin kind's equivalent (`<kind>-literal`); 1.1 does
   not require a finding for a pill with an unknown or repeated word.
2. **An escape keeps it literal.** A backslash before the sigil (`` `\{LIVE}` ``,
   `` `\[x]` ``) renders the span as code without the backslash. A backslash anywhere else is
   left alone.
3. **Only inline code.** A fenced or indented code block is never read as notation, and
   neither is any span when the deck sets `inline-code: literal` (§2.3).
4. **A data slot owns its spans.** A component MAY declare a **data slot**: a place in its
   content, today its list rows, where a span is that component's data rather than inline
   notation. A span in a declared data slot MUST NOT render as a pill, mark, spark or icon,
   even when it would parse as one: on a flowchart, `` - Start `{diamond, c2}` `` styles the
   node and draws no pill. The slot's grammar reads the span, and a span it cannot read is
   that grammar's finding, not a `pill-literal` one. A span the component does not consume
   stays the code it is. A span outside every declared slot is notation as above. Rule 2
   still applies first: an escaped span is code in a data slot too.
   `grammar.json` publishes each component's slots as `dataSlots` (§4). `sits` names where
   the slot reads: `list-rows` is every list item on the slide, at any depth. An optional
   `rowDepth` narrows that: the slot owns only the slide's first list, and only to the depth
   it names, counting a top-level item as depth 1. `rowDepth` gives a `default` and may give
   a depth per modifier (`{ "default": 2, "tiered": 3 }`); a modifier present on the slide
   wins over the default. A row below that depth is not in the slot, so its spans are
   notation. Which components declare a slot, and what each slot reads, belongs to the
   component grammar, which `grammar.json` publishes from the reference implementation's
   manifests. Declaring a slot on a component that already ships changes what existing spans
   render, so the engine's changelog carries it as `**Breaking:**`; LFM's own rules do not
   change.

The full behavior of each form is documented in `lib/base/base.docs.md` (§ Inline pills,
§ Inline state marks), `lib/plugins/sparks/sparks.docs.md` and `lib/plugins/icons/icons.docs.md`.

- **Degrades to:** inline code showing the span as written. A reader of the raw Markdown
  sees `{BETA, tag, c4}` or `~{12 14 17}`. **L0-clean.**

## 4. The component & modifier vocabulary

`_class` tokens are one **component name** plus modifier tokens. The full list
is generated, not enumerated here, so it cannot drift:

- **Component names** — `dist/docs/components.json` (`vocabularies.buckets` and
  the per-component entries) and the human catalog `dist/docs/components.md`.
- **Per-component grammar** — `dist/docs/grammar.json`: for each component, its
  `_class` token, its required and optional **slots** (CSS selector +
  description), its **skeleton**, the **fences/state-markers** it reads, and its
  **data slots** (`dataSlots`, §3.6 rule 4).
- **Modifiers** — recognized by set membership or by these prefix families:
  `tint-`, `mark-`, `with-`, `at-`, `no-`, `tone-`, `treatment-`, `checks-`,
  plus the universal/semi-universal variant sets. The authoritative prefix list
  is `MODIFIER_PREFIXES` in
  [`lib/authoring/lint-core.js`](../lib/authoring/lint-core.js); the enumerated
  variant tiers are cataloged in
  [`design/design-system.md`](../design/design-system.md) §6.5.

An unrecognised token is a diagnostic (`unknown-class`) with a did-you-mean
suggestion, never a hard parse error — an LFM document with a typo is still a
valid Markdown document.

## 5. Graceful degradation — the governing rule

**Every LFM extension MUST render as readable Markdown in an LFM-unaware
renderer.** This is the property that makes LFM safe for a host like GitHub to
render, and safe for an author to write without lock-in.

**Rule for future extensions:** no construct may be added to LFM without a row
in the degradation table (§2–§3) stating exactly what an unaware renderer
shows. If a construct cannot degrade readably, it is rejected or redesigned.

### 5.1 Known non-GFM-clean constructs

LFM 1.1 has exactly one: the **`[-]`, `[!]`, `[?]` and `[/]` state markers**
(§3.2). GFM task-list syntax covers only `[x]` and `[ ]`, so the other four
render as literal text in a vanilla GFM host. They are retained because the
six-answer grammar is load-bearing across every stateful component and the
literal-text fallback is readable.
A future LFM version MAY introduce GFM-clean aliases. Until then, this is a
documented exception, not a conformance failure.

## 6. Relationship to other standards

- **CommonMark** — LFM is a strict superset. Every CommonMark document is a
  valid (if Lattice-inert) LFM document.
- **GFM** — LFM adopts GFM task lists and tables. The only divergence is §5.1.
- **Marpit / Marp** — LFM's slide model (`_class`, `---` separators, front
  matter) is Marpit-compatible; Lattice's own engine natively re-implements
  that model (zero `@marp-team` runtime dependency — see
  `engineering/marp-independence.md`), it isn't a Marp wrapper. Marpit gives
  you slides and a directive syntax; LFM adds what Marpit does not specify — a
  named, versioned, conformance-levelled contract, the degradation guarantee
  (§5), a fixed component/modifier vocabulary (§4), and a stable diagnostic
  protocol. LFM names and constrains the subset that produces boardroom layouts.
- **Mermaid** — embedded as a fenced sub-language (§3.3), unchanged.

## 7. Versioning

LFM follows SemVer at the *standard* level, tracking the engine's stability
contract: layouts and tokens are stable surfaces (see `CHANGELOG.md`).

- **Major** — removing or breaking an extension, or breaking degradation.
- **Minor** — adding an extension (with its degradation row) or a component.
- **Patch** — clarifications and editorial fixes.

The machine-readable surface (`grammar.json`, `components.json`) is regenerated
from the manifests on every build, so it always matches the engine that ships
alongside this document.

## 8. Conformance testing

Conformance is verifiable at each level, with a distinct test shape per level:

- **L0 (degradation).** A fixture pairs an LFM source fragment with the readable
  Markdown a Lattice-unaware renderer MUST produce. The degradation rows in
  §2–§3 are the normative seed for this corpus.
- **L1 (structure).** A fixture pairs an LFM document with the components and
  slots a renderer MUST resolve from it — the `_class` token, the card-grammar
  reads, the state-marker semantics. The per-component grammar in
  [`dist/docs/grammar.json`](../dist/docs/grammar.json) is the oracle.
- **L2 (diagnostics).** A fixture pairs an LFM document with the exact set of
  findings (diagnostics §1) a tool MUST emit: rule ID, severity, slide, and any
  autofix result. The reference implementation's lint fixtures are the seed and
  its output is the v1 oracle.

The shared test cases live in [`spec/conformance/lfm/`](./conformance/lfm/README.md):
small decks, each with the L0, L1 and L2 results it must produce, in JSON a second
implementation can read. They cover §2 and §3. A case's `spec` field names the version
that introduced it: a 1.1 implementation passes every case, and a 1.0 implementation passes
the `LFM-1.0` ones. The reference adapter,
`tools/lfm-conformance.js`, runs them against the Lattice engine in the unit tier.
Where a case and this prose disagree, the disagreement is a defect in one of them,
and the owner decides which.

## 9. Security considerations

LFM itself executes nothing: the prose layer is CommonMark, and every extension
degrades to valid Markdown. The security surface is the fenced **sub-languages a
host renders** (§3.3): Mermaid and function-plot both produce SVG from
author-supplied configuration. A host that renders untrusted LFM MUST treat
them as it treats any embedded renderer.

- **Sanitise the rendered SVG.** Strip scripts, foreign objects, and event
  handlers before inlining the output — exactly as a host already does for a
  `mermaid` block.
- **Bound the work.** A fence body is attacker-controllable. A host SHOULD cap
  render time and output size to resist denial-of-service from a pathological
  config.
- **Resolve asset paths under the host's policy.** The `logo:` directive (§2.3)
  and any local-file reference resolve against the host's asset policy, not
  LFM's; a host MUST NOT widen its file-access surface to render LFM. The
  Lattice reference engine gates local files behind an explicit
  `--allow-local-files` flag.

## 10. Adding to the vocabulary

The component, modifier, and fence vocabulary is **closed to the manifest set**
in LFM 1.1: a third party cannot register a new `_class` component, modifier
prefix, or fence into the standard at authoring time. New vocabulary enters LFM
the way every current entry did — a component manifest (or a fence
registration) is added to the engine, and the build projects it into
`grammar.json`, so the published grammar and the linter vocabulary update
together and cannot drift (§4).

An unrecognised token is therefore a diagnostic (`unknown-class`), never a parse
error: an author who reaches for vocabulary that does not exist is warned, not
blocked. A registration path for out-of-tree vocabulary — an org-private
modifier family, a third-party fence such as `vega-lite` — is deferred (§11).

## 11. Non-goals (LFM 1.1)

LFM 1.1 deliberately does **not**:

- **Define a parser or a formal grammar (ABNF/EBNF) for the prose layer.** LFM
  rides CommonMark; the parser is CommonMark's. `grammar.json` is a structural
  projection (selectors + skeletons), not a parser grammar.
- **Re-encode the `[-]` / `[!]` / `[?]` / `[/]` state markers** into GFM-clean glyphs (§5.1).
  The current glyphs are documented, not changed, in 1.1.
- **Open a registration path** for out-of-tree components, modifiers, or fences
  (§10).
- **Ship a Language Server or character-precise diagnostic ranges.** The
  diagnostic protocol is their foundation; see diagnostics §6.

## 12. Governance & license

- **License.** This specification — the prose under `spec/` — is published under
  **[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)**. Anyone may
  implement LFM (a renderer, a linter, a `remark` plugin) and redistribute the
  spec, with attribution. The Lattice engine's *code* is AGPL-3.0; the spec carries
  its own license because a normative document is a different artifact from the
  reference implementation.
- **Owner.** @saden1 owns this spec and signs off every change to its meaning.
- **Steward.** The Laticent project stewards LFM. The spec is the owned
  asset; conformant implementations are interchangeable, and a second
  implementation is an explicit adoption goal.
- **Amendments.** Changes follow the SemVer rules in §7 and land through the
  project's normal review — a PR against `spec/`, recorded in the history below
  and in `CHANGELOG.md`. Any change to a normative MUST/MAY requires a version
  bump per §7.

### Document history

| Version | Date | Change |
|---|---|---|
| 1.0-draft | 2026-06-13 | Initial draft. Formalises the existing extension set, conformance levels, degradation table, and the companion diagnostic protocol. |
| 1.0-draft | 2026-09-24 | §3.3 registers the `anima` fence (JSON body, read by `scene`). The engine already rendered it; the table and `grammar.json` now say so. Additive — a new extension with its degradation row (§7). |
| 1.0-draft | 2026-09-24 | §3.2 state markers: six answers, one meaning each in every component. Adds `[!]` (no) and `[?]` (unknown); `[ ]` is "open" everywhere, where verdict-grid used to read it as "not met". §5.1 lists the new non-GFM markers. A breaking change to a normative meaning, landed in the pre-ratification draft per §7; the engine's changelog carries the `Breaking:` line. Record: `engineering/decisions/2026-09-24-six-state-marks.md`. |
| **1.0** | 2026-10-08 | **Ratified** as the core it describes, with an owner. §2.3 now matches the engine: `boardroom`, `sketch` and `sketch-clean` are `mode:` values (they moved off `finish:` before ratification), and `finish:` names a backdrop. §2.2 notes that a renderer may also divide at headings, as the reference implementation does by default. §3.3 lists the `math` fence, which `grammar.json` already recorded. §8: the shared test cases ship in `spec/conformance/lfm/`. Owner ruling: `engineering/decisions/2026-10-08-spec-audit.md` §8.2. |
| 1.1-draft | 2026-10-08 | §2.3 lists every front-matter register the reference implementation reads, each with its values and its `unknown-<key>` diagnostic, plus the settings (`logo:`, `plugins:`) and the delivery keys (`pace:`, `delivery:`, `greeting:`, `closing:`). §2.2 specifies the heading split. §2.4 adds the `_lens` tag. §3.6 adds the inline notation: pills, marks, sparks and icons. Each has shared test cases in `spec/conformance/lfm/`. Additive (a minor version, §7). Waits on the owner's sign-off. 2026-11-01: `icon:` gains a fourth axis, draw (`font` `svg`), also additive. |
| 1.1-draft | 2026-10-14 | §3.6 rule 4: a span in a declared data slot belongs to that slot and never renders as a pill, mark, spark or icon; `grammar.json` publishes the slots as `dataSlots` (§4). This writes down what the reference implementation already does for flowchart, hub-spoke and state-chart rows, and it keeps `` `{4.2}` `` on a chart row from becoming a pill once a chart declares its rows. A change to a normative meaning, landed before ratification (§7). Shared case: `spec/conformance/lfm/data-slots.json`. Record: `engineering/decisions/2026-10-14-chart-authoring-uniform-model.md` §3 decision 12, §6. |
| 1.1-draft | 2026-10-16 | §2.3 adds the four registers the reference implementation read but the table omitted: `spectrum-card:`, `spectrum-card-edge:`, `spectrum-trim:` and the avatars plugin's `avatar:`. An L2 tool SHOULD report an unknown top-level key as `unknown-key`. Additive. The table is now checked against `lib/core/deck-settings.js`, so a register the engine reads cannot go missing from it again. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-10-15-conformance-harness.md` §9 phase 1. |
| 1.1-draft | 2026-10-20 | §2.3: `header` and `footer` in a slide comment apply to that slide only, in either spelling; only front matter sets them for every slide. `paginate` is front matter only, on by default, and a slide comment for it has no effect (classes decide, audit §11s). A change to a normative meaning that departs from Marpit, landed before ratification (§7); the engine's changelog carries the `Breaking:` line. Owner ruling: `engineering/decisions/2026-10-16-preview-as-library-audit.md` §11r. |
| 1.1-draft | 2026-10-29 | The header line no longer says nothing in 1.0 changes meaning. It names what 1.1 changes from 1.0: the `header`/`footer` and `paginate` keys (§2.3), which 1.0 left to Marpit, and the heading split (§2.2), which 1.0 left optional. Editorial: it states what the 2026-10-08 and 2026-10-20 rows already landed. |
| 1.1-draft | 2026-11-10 | §2.3 adds `video:`, the video plugin's register for the media display layer (size, frame, finish, tone). A word may carry its strength the record's way (`nimbus=40`), read as the hyphen word. Additive. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-10-16-media-plugins.md` §4.7. |
| 1.1-draft | 2026-11-20 | §2.3 adds two `backdrop:` masks, `clear-footer` and `clear-hero`: the finish keeps running behind the content and clears only the footer band, or the footer band and a big-number's hero stack. `clear` keeps its meaning. Additive. Shared cases: `spec/conformance/lfm/front-matter-registers.json`. |
| 1.1-draft | 2026-11-21 | §2.3 replaces the five spectrum registers with three, each named thing first and taking one word per axis: `spectrum:` (style, edge and a new weight axis), `card-spectrum:` (replacing `spectrum-card:` and `spectrum-card-edge:`) and `trim-spectrum:` (replacing `spectrum-trim:`, its words now styles: `quiet`, `rainbow`, `solid`, `duo`, `mono`). No key follows another: the old card `auto` and trim `on`, which copied the slide edge, have no successor word. `spectrum: on` is `spectrum: rainbow`, and `spectrum-edge:` folds into `spectrum:`, its `off` into `spectrum: off`. **Breaking** for a deck that writes an old key: a renderer ignores it, and the reference L2 tool reports it as `retired-spectrum-key` with a fix that rewrites it. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-11-21-spectrum-keys.md`. |
| 1.1-draft | 2026-11-23 | §2.3: the page-number key is `pagination:`, Marpit's `paginate:` renamed so the key and its `no-pagination` / `with-pagination` classes share one word. **Breaking** for a deck that writes `paginate:`: a renderer ignores it, and the reference L2 tool reports it as `key-renamed` with a fix that renames it. A renderer that exports to Marpit writes `paginate:` back. Record: `engineering/decisions/2026-11-21-plain-english-key-renames.md` §D2. |
| 1.1-draft | 2026-11-27 | §2.3: the front and back cover key is `cover-layout:`, `cover:` renamed before ratification. Same words and same meaning. **Breaking** for a deck that writes `cover:`: a renderer ignores it, and the reference L2 tool reports it as `key-renamed` with a fix that renames it. Record: `engineering/decisions/2026-11-23-cover-layout.md` §8. |

## Appendix A — A worked example (informative)

A three-slide LFM deck, and how the same source reads in each environment:

````markdown
---
theme: indaco
drawing: clean
pagination: true
---

<!-- _class: title -->

# Q3 Strategy

`Board review · 2026-06-13`

How we get to plan by year-end.

---

<!-- _class: checklist -->

## Readiness

- [x] Revenue plan signed
- [-] Hiring partially staffed
- [ ] Security audit scheduled

---

<!-- _class: cards-grid -->

## Bets

- Expand EU
  - Two markets live by Q4.
- Ship the API
  - Private beta with six design partners.
````

**In a Lattice-unaware viewer (GitHub, plain CommonMark):**

- The front matter is hidden or shown as a metadata table.
- The `_class` comments are invisible.
- `---` renders as horizontal rules between sections.
- `[x]` and `[ ]` render as real checkboxes; `[-]` renders as the literal text
  `[-]` (§5.1).
- The eyebrow code-span and the "Bets" nested list render as ordinary inline
  code and a nested bullet list.

A reviewer on GitHub sees a titled, sectioned checklist and a list of bets — the
document is **completely readable** with no Lattice support.

**In Lattice (L1+):**

- Slide 1 renders the `title` component: display headline, eyebrow, standfirst.
- Slide 2 renders `checklist`, mapping `[x]` / `[-]` / `[ ]` to pass / partial /
  todo states.
- Slide 3 renders `cards-grid`, lifting each card's first line to a bold title
  above its body.

Nothing in the source is lost on the way down, and nothing Lattice-specific
leaks up into the degraded view.

---

*This spec is generated-adjacent: `tools/build-docs-portal.js` builds the
vocabulary and per-component grammar it points to (`dist/docs/grammar.json`,
`dist/docs/components.json`) from the component manifests. This prose is the
stable contract; the machine artifacts are the always-current detail.*
