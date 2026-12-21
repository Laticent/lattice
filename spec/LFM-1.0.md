# LFM 1.0 — Lattice-Flavored Markdown

<!-- spec-parts
schema: tools/build-docs-portal.js lib/components/index.js tools/build-front-matter-schema.js
reference: lib/engine/index.js lib/authoring/lint-core.js lib/core/meta-door.mjs lib/core/note-grammar.mjs docs/src/lib/segno/ docs/src/lib/lente/tags.ts
tests: spec/conformance/lfm/ tools/lfm-conformance.js
-->

**Version:** 1.0 · **Status:** Release candidate; Stable at Lattice 1.0.0 · **Date:** 2026-11-27 · **Owner:** @saden1
**Follows:** [How the Lattice specs version and extend](./EXTENDING-1.0.md) (core, profiles, registries, prefixed
names, unknown things, the version line).
**License:** [CC-BY-4.0](#13-governance-and-license)

LFM (Lattice-Flavored Markdown) is the authoring dialect of the
[Lattice](../README.md) slide engine. Its name follows *GitHub-Flavored
Markdown*: LFM is **a profile of Markdown, not a new language.**

> **LFM = CommonMark + GFM task lists + the Lattice extension set.**

A document written in LFM is a valid Markdown document. Every LFM extension
MUST render readably in a CommonMark viewer that has **no knowledge of
Lattice** — GitHub, GitLab, Bitbucket, and Confluence included. That property is
**graceful degradation**, the governing rule of the standard and the criterion
for adopting any future extension (§7).

This document specifies what LFM adds to Markdown, how each addition degrades,
and what makes a document *conformant*. It does not specify a parser: LFM rides
CommonMark, and any conformant CommonMark/GFM parser plus the extension handlers
below is a conformant LFM implementation.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED",
"NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when, and
only when, they appear in all capitals, as shown here.

---

## 1. Conformance: the core and the profiles

LFM has a **core** every reader implements, and **profiles** a reader opts into
([EXTENDING §1–§2](./EXTENDING-1.0.md)).

| Part | What it covers | Sections | Who needs it |
|---|---|---|---|
| **Core** | front matter and its rules, slides, the slide record, the four asides, the card grammar, state markers, fences as a rule | §2, §3 | every reader |
| **Presentation** | the layout and modifier vocabulary, the front-matter registers and settings | §4 | a renderer that draws slides |
| **Notation** | pills, state marks, sparks and icons inside inline code | §5 | a renderer that draws them |
| **Lens** | which slides an audience sees | §6.1 | a tool that projects a deck for an audience |
| **Timing** | how `@say` is voiced and timed; specified by [LTT](./LTT-1.0.md) | §6.2 | a narrator, a video export |
| **Diagnostics** | findings with stable rule IDs and fixes; specified by the [Diagnostic Protocol](./diagnostics.md) | — | a linter, an editor |

A **conformant LFM document** is valid CommonMark + GFM (it degrades, §7) and follows this document's grammar for every
Lattice construct it uses. A **conformant LFM reader** implements the core, and SHOULD state the profiles it implements, each
with its version: "LFM 1.0 Core + Presentation, Diagnostics 1.0". A **conformant LFM writer** (an editor, an
export, an upgrade) keeps every key, field, aside and fence it does not know, as
[EXTENDING §5](./EXTENDING-1.0.md) requires. A search indexer that implements the core alone reads
every slide, record and aside correctly; it has nothing to do with charts, palettes or timing.

In this document, *a renderer* is a reader that draws slides, and *an L2 tool* is one that implements the Diagnostics
profile.

## 2. The document (core)

### 2.1 Front matter

A leading YAML front-matter block carries deck-wide settings. The settings a reader can meet are listed in the
**settings registry**, published as `dist/schemas/front-matter.schema.json`
(`https://lattice.style/schemas/front-matter.schema.json`); each entry names its key, its values, the part of LFM it belongs to
(`x-lattice-profile`: `core`, `presentation`, `notation`, `lens`, `timing`, or `application` for a host's own key)
and the registry version that added it (`x-lattice-since`); a retired key also names the version that retired it
(`x-lattice-deprecated`) and its replacement (`x-lattice-replacement`). The record fields that are not front-matter keys
(`layout`, `class`, `carry`, `lens`, `pane`, `focus-steps`, …) are listed under `x-lattice-record-fields`. A prefixed
key matches the registry's `patternProperties` and is otherwise unlisted. The registry refuses an unknown key so an
authoring tool can validate against it; a renderer MUST still ignore one (below). This document states the rules every key follows; the registry lists the keys (§4.2).

- **The version line.** A deck MAY state the LFM version it was written for: `lfm: 1.0`. A reader MUST read a deck that states
  none as LFM 1.0. A reader MUST read any 1.x deck, applying the unknown-key rule below to what it does not know, and
  MUST refuse a deck whose major version it does not implement, with a message that says this reader cannot read that
  version
  ([EXTENDING §6](./EXTENDING-1.0.md)). A reader MUST refuse a version line that is not a version, and MUST NOT read it as 1.0.
- **An unknown key** (one neither this spec nor its registries name) MUST NOT change the render. A tool that writes
  the deck back (an editor, an export, a migration) MUST keep it as it found it. An L2 tool SHOULD report it as
  a warning, because that is how a misspelled key (`finsh: halo`) is caught.
- **A prefixed key** (`acme.tally: 3`) belongs to the plugin of that name and is reserved for it
  ([EXTENDING §4](./EXTENDING-1.0.md)); an L2 tool SHOULD NOT report it. In LFM 1.0 a reader MAY ignore every prefixed
  key: reading one is a 1.x addition.
- **A host application** MAY read its own keys (the Lattice Studio reads `title:` to name a deck); they are
  application metadata, listed in the registry so they do not warn.
- **A retired key**, one a later 1.x retires (§9), MUST stay in the registry with the version that retired it and its
  replacement, where one exists. A renderer MUST ignore it. An L2 tool SHOULD report it and name the replacement.

- **Degrades to:** front matter is hidden or shown as a metadata table, depending on the
  host. **L0-clean.**

### 2.2 Slides

Slides are separated by a thematic break at the top level of the document. `---` is the usual
spelling; `***` and `___` are the same CommonMark thematic break and separate slides too. A
thematic break inside a list or a blockquote is an ordinary rule, not a slide break. In an unaware
renderer, slide breaks show as horizontal rules between sections.

LFM reads the Markdown inside a slide as CommonMark with two GFM extensions (tables and `~~`
strikethrough) and two differences a second reader MUST copy:

- **A line break inside a paragraph is a line break.** A single newline renders as `<br>`, not as
  a space, so a multi-line paragraph or blockquote keeps its lines.
- **A bare URL is not a link.** Only `[text](url)` and `<url>` make links.

Raw HTML is allowed, and a renderer MUST pass it through the host's sanitizer before it reaches the rendered slide (§11).

A renderer MUST also start a slide at a heading unless the deck sets `split: rule` (§2.1): within
each `---`-separated section, every `#` or `##` after the section's first heading starts a new
slide; `###` and deeper MUST NOT (on `columns` and `rows`, a `###` starts a pane within the slide, §3.4). A `---` still divides with headings on. So a deck whose every
`---`-separated section holds at most one `#` or `##` has the same slides either way, and a deck
with more does not. A slide's lead-in (its record, and a paragraph that is one inline-code span
alone, written directly above the heading) MUST go with the heading's slide, not the one before.

- **Degrades to:** horizontal rules. **L0-clean.**

### 2.3 The slide record

A slide's settings are one **record**: an HTML comment, on its own line at the top level of the slide (not in a list
item, a blockquote or another HTML block), whose body starts `@meta{`:

```markdown
<!-- @meta{split-compare, class=dark, lens="brief -evidence"} -->
```

- `layout` names one layout (§4.1) and `class` the modifier tokens after it; the slide's class is the two joined.
  The other fields are the slide's other settings: a front-matter key written in kebab case (`footer`, `header`,
  `background-image` for `backgroundImage`), or a record-only field the registry lists under `x-lattice-record-fields`
  (`focus-steps`, `pane`, `lens`, …).
- **The layout's short form.** A bare word that names a registered layout (a slide layout, a chart kind or a frame in
  the layout registry, §4.1) is the record's `layout`: `@meta{title}` reads as `@meta{layout=title}`, and
  `@meta{title, class=dark}` as `@meta{layout=title, class=dark}`. A reader MUST accept both forms and MUST resolve
  them to the same slide. A writer SHOULD emit the short form. Every other bare word keeps its meaning (a flag such as
  `build` or `hide`, `carry`, a marker), and a reader MUST read a `name=value` item as a field, never as the layout: `closing="Q3"` names the
  `closing` field (a deck-wide key, so a slide record reports it), not the `closing` layout.
- **One layout.** A record that names its layout twice (two layout words, or a layout word and `layout=`) is an error:
  a conformant L2 tool MUST report it, and a renderer MUST apply the last one, as for any repeated
  field.
- **A bare word that names both a layout and a field means the layout.** `agenda`, `closing`, `code`, `glossary`,
  `image`, `math`, `title` and `video` are such words: each is a layout and a front-matter key. No other name is
  both: a registry MUST NOT add a layout that shares its name with a record field or flag, or a field or flag that
  shares its name with a layout.
- A record sets its own slide. `carry` makes it run on to every later slide.
- `title` is the slide's name when it has no heading, and in a pane's record (`@meta{pane=chart, title=Revenue by line}`) that
  pane's name when it has no `###`. A renderer MUST NOT draw it or write it on the slide; an outline, a table of contents
  or a lens reads it. The front matter's `title:` stays the deck's title.
- `lens` is the slide's reader-lens tag, with the Lens profile's value (§6.1). Two records that set one field on a slide resolve as
  any repeated field does: a renderer MUST apply the last one, and an L2 tool SHOULD report the repeat.
- **Only a record sets a slide.** A comment whose body does not start `@meta{` sets nothing, and a conformant renderer
  MUST NOT apply it as a setting.
- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

**The record's syntax** is a profile of [Segno 1.0](./SEGNO-1.0.md): the body from `{` to the brace that balances it
is a Segno record whose items are `name=value` pairs and bare words, each value a bare word or quoted text. A record
field holds one value: a reader MUST refuse a list or a nested record in a field. The host MUST do three things
outside the notation, before or around it:

1. It decodes the comment escape first: `--\>` reads as `-->` and `--!\>` as `--!>` (§2.4 states the same rule for
   asides).
2. It joins a record that spans lines: a line break outside quoted text, with the next line's indentation, reads as
   one space.
3. It accepts `@meta{}`, the empty record, which sets nothing, and MUST refuse space directly after `@meta{`.

After the closing brace, a record MAY carry **block lines** until the comment ends: `key: value`, or `key: |` followed
by indented lines (dedented by the first line's indentation, blank lines kept, trailing ones trimmed). A value that
starts with `"` is a JSON string. An L2 tool SHOULD report any other line. Block-line keys are lowercase:
a letter, then letters, digits and hyphens.

**Unknown fields.** A renderer MUST ignore a field this spec and its registries do not name, and a writer MUST keep it
(§2.1). A record MUST NOT carry a prefixed field: Segno 1.0 refuses a dotted name and the whole record with it (`bad-name`, [SEGNO §8](./SEGNO-1.0.md)), so a plugin MAY put its per-slide data in its own note instead ([EXTENDING §4](./EXTENDING-1.0.md)).

The field registry is `dist/schemas/front-matter.schema.json`: a record field and a front-matter key are one name
for one setting, so a deck-wide setting and a one-slide override use the same word. The shared cases are
`spec/conformance/lfm/slide-record`, `layout-shorthand` and `lens-tag`.


### 2.4 Asides

A slide carries up to four **asides**: words that travel with the slide but are not drawn on it.
An aside is an HTML comment whose whole body, after whitespace is trimmed, is `@name{…}` with
`name` one of four lowercase words. The name is where the aside shows up:

| Aside | What it is for | A renderer that offers the surface SHOULD put it in |
|---|---|---|
| `@note{…}` | the presenter, while presenting | its presenter channel (speaker notes) |
| `@say{…}` | someone listening | its narration and captions; it replaces any narration the renderer generates for the slide |
| `@alt{…}` | someone who cannot see the slide | the slide's text alternative (WCAG 1.1.1) |
| `@handout{…}` | someone reading the deck alone, later | its reading surface, and after the speaker note where the format has one notes field |

```markdown
## Where the pipeline leaks.

<!-- @note{Open on the drop.} -->
<!-- @say{It holds until activation, then loses seventy percent.} -->
<!-- @alt{Funnel chart: 12,000 visitors narrowing to 620 paid.} -->
<!-- @handout{Activation-to-paid is measured over 30 days.} -->
```

**The body** runs from the `{` after the name to the brace that balances it, and MUST be the
end of the comment: text after that brace makes the comment not an aside. The body MAY span
lines and paragraphs; the aside's text is the body with the indentation its non-blank lines
share removed, then trimmed. Inside the body:

- A comment cannot contain `-->` (or `--!>`, which ends it in a browser). An aside that needs one
  MUST write `--\>` (`--!\>`), and each further backslash before the `>` is a literal one: a reader
  MUST remove one backslash, before it reads the escapes below.
- `\\` is a literal backslash, and `\{` and `\}` a literal brace that does not count toward the
  balance. A backslash before any other character is itself, so a hand-written `C:\Users` reads as
  written. A writer MUST escape every backslash, and every brace when the braces do not balance, so
  any text round-trips and no body can escape its own closing brace.

**Several asides of one name** on a slide MUST join in source order: `@note` and `@handout` as
paragraphs (separated by a blank line), `@say` and `@alt` into one line (separated by a space).

**Not an aside:** a comment whose name is not exactly one of the four (`@Say{…}`, `@speaker{…}`),
whose braces never balance, or that holds text after the closing brace; a record (§2.3); a tooling pragma (`markdownlint-*`, `prettier-ignore[-start|-end]`,
`lint disable|enable|ignore …`); and a **plain comment**. A comment that is not an aside MUST NOT
reach a renderer's presenter channel, narration, captions, text alternative or reading surface.
A comment inside a code fence, an indented code block or an inline code span is slide text,
never an aside.

**Degradation.** Every aside is an HTML comment, so a CommonMark viewer that has no knowledge of
Lattice shows nothing (§7's governing rule holds unchanged).

An L2 tool SHOULD report a comment that almost is an aside: a capitalized name, braces that never
balance, or text after the closing brace.

The shared test case is `spec/conformance/lfm/four-notes`.

## 3. Block-level extensions (core)

### 3.1 The card grammar (nested-list slots)

Card-style and ledger layouts read a **title + body** from a nested list (a
*card-style* layout is one whose grammar declares a card slot; the set is
published in [`dist/docs/grammar.json`](../dist/docs/grammar.json)). The
canonical shape is:

```markdown
- Title
  - body text
```

The inline form `- **Title.** body` is **not** valid LFM on a titled layout: the whole line
reads as one title. An L2 tool SHOULD report it, with a fix that nests the body. Whether an author writes `-` or `1.` is
the layout's **list contract** (`lists` in `grammar.json`): on a `neutral` layout both
render the same, on a `numbered-tags` layout `1.` turns on the number tags, and on a
`prose` layout they are an ordinary bulleted or numbered list.

The title is the item's own text, and a renderer MUST NOT need `**` to recognize it. Bold MUST NOT
mark structure: `**bold**` inside a title is emphasis, and an L2 tool SHOULD report a bold lead on a titled
layout, with a fix that nests the body. `grammar.json` publishes each layout's
`titledItems`. Where `liftsTitle` is true, a renderer MUST draw each top-level item's whole lead as its
own label (with `needsBody`, only an item with a list nested directly under it, so on
`inventory` and `citation-card` a one-line item stays plain), so an author's `**` around the whole title changes nothing. Elsewhere the layout's stylesheet
sets the title's weight, and an author's `**` keeps its ordinary meaning: it adds stress.

- **Degrades to:** a nested bullet list — exactly what it reads as. **L0-clean.**

### 3.2 State markers

A single-character marker at the start of a list item (or alone in a table cell,
or inside single-backtick inline code) encodes an answer. The grammar is
**shared** across `checklist`, `verdict-grid`, `obligation-matrix`, `roadmap`,
`pricing`, `state-cells` tables and inline marks, and each marker MUST carry the
same answer in every one of them. A layout MAY name an answer in its own
words (a roadmap's *missed* for `[!]`); it MUST NOT change the answer.

| Marker | Answer | Notes |
|---|---|---|
| `[x]` | yes / done / met | GFM task-list syntax. |
| `[-]` | partly / in progress | **Not GFM syntax** (see §7.1). |
| `[!]` | no / failed / not met | **Not GFM syntax** (see §7.1). |
| `[?]` | unknown — looked at, cannot be settled | **Not GFM syntax** (see §7.1). |
| `[ ]` | open — not started, not assessed | GFM task-list syntax. |
| `[/]` | does not apply / out of scope | **Not GFM syntax** (see §7.1). |

`[X]` (capital) is **not** a marker. GFM reads it as a *checked* box, the
opposite of what a cross suggests, so LFM leaves it literal.

- **`[x]` / `[ ]` degrade to:** real checkboxes in any GFM host. **L0-clean.**
- **`[-]` / `[!]` / `[?]` / `[/]` degrade to:** literal text (`[-] …`). Readable
  but not a checkbox — LFM's only non-GFM-clean construct (§7.1).

### 3.3 Fenced sub-languages (charts, diagrams & motion)

A fenced code block with a recognized info string is a **sub-language**. Each
is its own mini-spec; it MUST degrade to a code block, and LFM requires nothing else of it.

| Info string | Sub-language | Degrades to |
|---|---|---|
| `functionplot` | A [function-plot](https://mauriciopoppe.github.io/function-plot/) graph spec (JSON body: mathematical functions + axes). Used by the `math` layout's `canvas` variant to draw a curve beside an equation. | A code block showing the JSON config. **L0-clean.** |
| `mermaid` | Mermaid (passthrough), used by the `diagram` layout. | A code block. **L0-clean** (and Mermaid-aware hosts render the diagram). |
| `math` | A TeX display equation, used by the `math` layout, written as a fence instead of `$$…$$`. | A code block showing the TeX. **L0-clean.** |
| `anima` | An Anima motion-scene spec (JSON body), used by the `scene` layout to animate its poster still on the HTML and present surfaces. The PDF keeps the poster. | A code block showing the JSON spec. **L0-clean.** |

Each fence is **named after the library that renders it**: `functionplot` for
function-plot, `mermaid` for Mermaid, `anima` for Anima, Lattice's own motion
host. This matches how the equation half of the
`math` layout uses standard `$$…$$` to pass through to KaTeX. LFM does
**not** rebrand these libraries or claim to own their config languages.

What LFM owns is narrow and consistent across every fence: the fence
registration, the SVG **theming** that makes the output inherit the deck's
palette tokens, and the **degradation contract**. The fence body is the
renderer library's own configuration language, not Markdown, and LFM does not
own its schema, Anima's included: that schema belongs to the Anima host, not to
this spec.
[`dist/docs/grammar.json`](../dist/docs/grammar.json) records
each fence's library and layout; the config schema stays
with that library, so this prose spec stays stable as those options evolve.

Anything after a fence's name on its opening line is reserved for a later version: a `{…}` value there
(```` ```mermaid {title="Q3 flow"} ````) will carry the fence's options, with meanings Lattice defines. A 1.0 reader MUST ignore
it.

A fence whose language this spec and its registries do not name MUST stay a code block: an unknown fence MUST NOT be
an error. The list of fences is published in `dist/docs/grammar.json`.

### 3.4 Structural reads of ordinary Markdown

A layout reads some ordinary Markdown as structure: a leading inline-code line is an
eyebrow, a trailing blockquote is a key insight. Every such read MUST be **declared** in
`grammar.json`, and the rule for everything else is simple:

> **An ordinary Markdown construct MUST keep its ordinary meaning unless the layout's grammar
> declares that it reads it.** `**bold**` is strong importance and `*italic*` is stress, on
> every slide, except where a declaration below says otherwise.

So a second renderer that draws plain CommonMark gets every slide right except at the
declared points, and a linter can tell an author exactly where their emphasis carries
meaning. The declarations, all published per layout in `grammar.json`:

| Read | Where it is declared | Example |
|---|---|---|
| A slot: a heading, paragraph, list, table, image or code span in a named position | `slots` (selector and match) | `p > code` before the heading is the eyebrow; on `quote`, the paragraph after the blockquote is the attribution |
| The titled items of a card or ledger layout | `titledItems` (§3.1) | `- Title` / `  - body`; the title is set bold |
| The list marker | `lists` (§3.1) | `1.` turns on the number tags on `cards-grid` |
| Inline code on list rows read as data | `dataSlots` (§5.1, rule 4) | a `slope` row's `` `$4.2M` `` |
| The trailing beats | `beats` | see below |
| Bold or italic read as structure | `inlineReads` | on `pricing`, `*Recommended*` in a tier is its ribbon |

**The trailing beats.** A slide MAY end with editorial beats that belong to no layout.
A layout MUST render a beat unless it claims that trailing element for its own anatomy, and
`beats` lists the ones it renders:

- **`key-insight`**: a blockquote that ends the slide is drawn as the key-insight panel, and
  the `insight-*` modifiers rename its eyebrow.
- **`below-note`**: a paragraph that ends the slide after a list, table, blockquote or code
  block is drawn as a muted footnote under a hairline rule. A note that is italic and nothing
  else is drawn as an annotation. The `no-note` modifier turns this beat off.

**Inline reads.** Each `inlineReads` entry names a selector, the variant it applies to (if
only one), and its effect: `meaning` (the construct changes what the slide shows) or
`ignored` (the layout draws it upright or plain, so the author's emphasis has no visible
effect there). A restyle that leaves emphasis as emphasis (a muted italic
tail) is not a read, so it has no declaration: its meaning has not changed.

**Adding a read** is adding a declaration, which is a registry change (EXTENDING §3), never a
spec change. A read on a layout the registry adds in the same version is a registry minor. A
`meaning` read MUST NOT be added to a layout that already exists: it would change what an existing deck shows
(EXTENDING §7). A new meaning MUST get a new spelling, a new layout or a new variant, which is a registry minor. A read that is not declared is a defect in the layout, not a
convention.

**Which part reads what.** The rule above is core: a Core-only reader MUST keep every construct's
ordinary meaning, which is what it already does. The declarations belong to the layouts, so a
reader that implements the Presentation profile MUST honor them. A declaration's `selector` is an
informative read-out over the reference renderer's output; its `reads` sentence and the
layout's documentation are what a second implementation follows.

- **Degrades to:** the ordinary Markdown it is written in: an eyebrow is inline code, a key
  insight is a blockquote, a ribbon is italic text. **L0-clean** by construction.

## 4. The Presentation profile

### 4.1 The layout and modifier vocabulary

A record's `layout` field names one **layout**, and its `class` field the **modifier** tokens (§2.3). The full list
is generated, not enumerated here, so it cannot drift:

- **Layout names** — `dist/docs/components.json` (`vocabularies.buckets` and
  the per-component entries) and the human catalog `dist/docs/components.md`.
- **Per-layout grammar** — `dist/docs/grammar.json`: for each layout, its
  layout name, its required and optional **slots** (CSS selector +
  description), its **skeleton**, the **fences/state-markers** it reads, and its
  **data slots** (`dataSlots`, §5.1 rule 4).
- **Modifiers** — recognized by set membership or by a prefix family (`tint-`,
  `mark-`, `with-`, `no-`, …), plus the universal/semi-universal variant sets. The layout registry,
  `dist/docs/components.json`, lists the prefixes in `vocabularies.modifierPrefixes`, the variant sets in
  `vocabularies.universalVariants` and `vocabularies.semiUniversalVariants`, and every modifier family in
  `vocabularies.modifierGroups`.

An L2 tool SHOULD report an unrecognized token with a did-you-mean
suggestion, and MUST NOT report it as a hard parse error — an LFM document with a typo is still a
valid Markdown document.

### 4.2 Registers and settings

The registers and settings a renderer applies are listed, with their values, in the settings registry (§2.1). A register's own key and words change only through the registry ([EXTENDING §3](./EXTENDING-1.0.md)):
a new register or word is a registry minor version; a renamed one MUST keep its old spelling as a retired entry with its
replacement.

**Registers** set one deck-wide choice from a list of values. Each value is a word, and a renderer MUST match it
without regard to case (`drawing: Sketch` is `sketch`). A renderer MUST apply the register to every
slide. A single-word register whose value is not in the list MUST NOT change the render. A
register that takes one word per axis (`finish:`, `card-tag:`, `spark:`, `icon:`) MUST apply each word
it knows and ignore the rest, so `card-tag: corner foot` places tags in the corner. Either way, an L2
tool SHOULD report an unknown word, or a second word for one axis.

**`finish:`** takes up to three words, one per axis: the finish's name, a strength (`20`, `40`, `60`, `80`, `full`)
and a mask (`clear`, `open`, `clear-footer`, `clear-hero`, or a window `spot-tl` … `spot-br`), so `finish: atrium 40
clear` draws atrium at 40% behind a clear panel. An axis the deck leaves out MUST fall back to the theme's word on that
axis, then the default, so `finish: 40` under a theme that sets a finish dims that finish. A word on no axis reads as a
finish name the renderer does not know, so it MUST draw no finish. A finish MUST NOT be named for a strength or mask word.

**An unknown palette** MUST render with the default palette, `cuoio`. A renderer MUST NOT refuse a deck over its
`palette:` value, and an L2 tool SHOULD report the unknown value as a warning.

**A theme** (`theme:`) names the deck's whole look in one word: a default palette, its typography, its finish and the
other registers it sets. A key the deck writes itself MUST win over the theme's value for that key, so a theme is a
starting point and the keys are its overrides. A renderer MUST read `theme:` in front matter only. An unknown theme
MUST NOT change the render, and an L2 tool SHOULD report it as a warning. The settings registry (§2.1) lists each theme
and the values it sets.

Many registers also have a per-slide token a slide's `class` field can carry (`card-lift-on`, `slide-corners-rounded`,
`inline-code-literal`). The layout registry lists them in `vocabularies.modifierGroups` (§4.1); `split:` and `theme:` have none.

**`header` and `footer` are set for every slide only in front matter.** In a slide's record (`header=`,
`footer=`) a renderer MUST apply them to that slide only, unless the record carries `carry`. A renderer MUST drop the
deck's chrome from a slide with the `no-header` or `no-footer` class.

**`pagination` is a front-matter key only, and on unless it says off.** A renderer MUST ignore it in a record. A renderer MUST drop a slide's page number
for the `no-pagination` class and keep it for `with-pagination`; a
layout MAY opt out in its manifest.

**Settings** carry a value that is not one word from a list (`logo:`, `plugins:`); the registry gives each
one's shape. `plugins:` names the plugins a deck needs loaded; it only adds, so a renderer MUST still load the
plugins it loads by default.

- **Degrades to:** front matter, as §2.1. **L0-clean.**

## 5. The Notation profile

### 5.1 Inline notation (pills, marks, sparks and icons)

A **single-backtick inline code span** whose whole content matches one of the forms below
MUST render as a drawn element instead of code. Every form shares one notation
([Segno 1.0](./SEGNO-1.0.md)): an opening sigil and brace, a comma-separated
list of words, a closing brace. The first item is the subject; the rest are modifier words
in any order, each also writable by name (`shape=tag`). An item that holds a comma, `|`,
`=`, `[`, `]`, `{`, `}` or `"` MUST be quoted (`{"Cost, excluding tax"}`).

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
slot (`c1` … `c12`), and the frame, look and corner words of the `spark:` register (§4.2).

**Icon words.** A color slot, a size (`sm` `md` `lg`), the frame, look and corner words of the
`icon:` register (§4.2), and `label="…"` for what a screen reader says.

Four rules hold for every form:

1. **All or nothing.** A span that does not parse, or that names a word the form does not
   know or names one twice, MUST render as the code it is. A renderer MUST NOT draw a partial
   element. An L2 tool SHOULD report a pill that quoting would fix, a spark that does not
   parse, and a plugin kind's equivalent; 1.0 does not require a finding for a pill with an
   unknown or repeated word.
2. **An escape keeps it literal.** A backslash before the sigil (`` `\{LIVE}` ``,
   `` `\[x]` ``) MUST render the span as code without the backslash. A backslash anywhere else MUST
   be left alone.
3. **Only inline code.** A renderer MUST NOT read a fenced or indented code block as notation,
   nor any span when the deck sets `inline-code: literal` (§4.2).
4. **A chart's list and table are its data.** On a chart (a layout in the `chart` bucket of
   `components.json`), the slide's list and table carry the chart's data at every depth, and every
   span of inline code in them is part of that data: a further value the chart reads, never inline
   notation. Such a span MUST NOT render as a pill, mark, spark or icon, even when it would parse
   as one: on a flowchart, `` - Start `{diamond, c2}` `` styles the node and draws no pill. A
   chart's legend and key are separate constructs that sit outside its list and table. The chart's
   grammar reads each span, and a span it cannot read is that grammar's finding, not a pill
   finding. A span outside a chart's list and table is notation as above. Rule 2 still applies
   first: an escaped span is code in a chart's data too. `grammar.json` publishes where each chart
   reads its data as `dataSlots` (§4.1): `sits` names the place (`list-rows`, every list item on
   the slide), and an optional `rowDepth` (a `default`, and a depth per modifier, such as
   `{ "default": 2, "tiered": 3 }`) says how many levels of the list the chart draws as its
   structure, counting a top-level item as depth 1. A renderer MUST read a deeper row as data, never as notation. A
   new chart MUST read its list and table as data from its first version, so no deck's spans ever
   change meaning under it (EXTENDING §7).

- **Degrades to:** inline code showing the span as written. A reader of the raw Markdown
  sees `{BETA, tag, c4}` or `~{12 14 17}`. **L0-clean.**

## 6. The Lens and Timing profiles

### 6.1 Lens

A slide's `lens` record field (§2.3) names the reader lenses it belongs to:

```markdown
<!-- @meta{cards-grid, lens="brief ask"} -->
<!-- @meta{lens="-evidence"} -->
```

The value is a space-separated list of lens ids. A bare id or `+id` puts the slide **in** that lens; `-id` takes it
**out**. A reader MUST compare ids exactly as written, so an author SHOULD write them in lowercase. A front-matter `lenses:` key MAY name
the lenses a deck defines; its shape is in the settings registry (§4.2).

A tag changes a lens only where it differs from the lens's start: a lens that starts with every slide drops a slide
tagged `-id`, and a lens that starts with none adds a slide tagged `+id`. A slide whose tags name one id both ways
(`brief -brief`) contradicts itself: every reader MUST leave it out of that lens, whatever the lens starts with, and an L2
tool SHOULD report it as a warning. Leaving it out is the safe failure: a slide its author also marked as not for an
audience never reaches that audience.

A lens tag says who a slide is for, and an exported deck keeps that private: a renderer MUST NOT copy it into rendered
or exported output. Which lenses a deck has, and how a host shows one, belong to the host.

- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

### 6.2 Timing

The Timing profile is how a narrated deck is spoken and paced. Its file format is
[LTT 1.0](./LTT-1.0.md). From LFM it reads three things: the `@say` asides (§2.4), which replace any narration a
renderer generates for the slide; the delivery keys in front matter (`pace:`, `delivery:`, `greeting:`, `closing:`,
listed in the settings registry); and the deck's language. Delivery keys change no rendered pixel, so a renderer that
does not implement Timing MAY ignore them, but an export MUST keep them (§2.1).

## 7. Graceful degradation — the governing rule

**Every LFM extension MUST render as readable Markdown in an LFM-unaware
renderer.** This is the property that makes LFM safe for a host like GitHub to
render, and safe for an author to write without lock-in.

**Rule for future extensions:** a construct MUST NOT be added to LFM without a row
in the degradation table (§2–§6) stating exactly what an unaware renderer
shows. If a construct cannot degrade readably, it MUST be rejected or redesigned.

### 7.1 Known non-GFM-clean constructs

LFM 1.0 has exactly one: the **`[-]`, `[!]`, `[?]` and `[/]` state markers**
(§3.2). GFM task-list syntax covers only `[x]` and `[ ]`, so the other four
render as literal text in a vanilla GFM host. They are retained because the
six-answer grammar is load-bearing across every stateful layout and the
literal-text fallback is readable.
A future LFM version MAY introduce GFM-clean aliases. Until then, this is a
documented exception, not a conformance failure.

## 8. Relationship to other standards

- **CommonMark** — LFM is a strict superset. Every CommonMark document is a
  valid (if Lattice-inert) LFM document.
- **GFM** — LFM adopts GFM task lists and tables. The only divergence is §7.1.
- **Marpit / Marp** — LFM's slide model (`---` separators, front matter) comes from Marpit. LFM is
  not a Marp dialect: its records, asides and settings are its own, and an LFM reader needs no Marp.
- **Mermaid** — embedded as a fenced sub-language (§3.3), unchanged.
- **Segno** — a record's body is a profile of [Segno 1.0](./SEGNO-1.0.md) notation (§2.3), and so is the
  inline notation (§5.1).

## 9. Versioning

LFM follows [EXTENDING §7](./EXTENDING-1.0.md):

- **Patch** (1.0.1) — wording that changes nothing a conforming reader does.
- **Minor** (1.1) — an optional construct, a profile, or a rule within a profile, each with its degradation row (§7).
- **Major** (2.0) — a construct renamed or removed, its old spelling tombstoned, or an optional thing made required.

Every LFM version MUST follow EXTENDING §7's two rules: no version changes what existing text means, and a major ships
only with the owner's consent. A reader MUST NOT read a deck written for an older major except by first upgrading it
([EXTENDING §8](./EXTENDING-1.0.md)).

A new layout, modifier, register, record field or fence is a **registry** change, not a version of this document.
The registries (`dist/docs/grammar.json`, `dist/docs/components.json`, `dist/schemas/front-matter.schema.json`) are
published beside this document. Each MUST state its version and each entry its `since` ([EXTENDING §3](./EXTENDING-1.0.md)),
and an entry 1.0 listed MUST be retired, never dropped, in a 1.x: `spec/conformance/registry/1.0.json` holds the names 1.0
listed.

## 10. Conformance testing

The shared test cases live in [`spec/conformance/lfm/`](./conformance/lfm/README.md): small decks, each with its expected
result, in JSON a second implementation can read. Each case names the part it tests (Core, Presentation,
Notation, Lens) so a reader can run the cases for the parts it claims. A degradation case pairs a fragment with the
readable Markdown a Lattice-unaware renderer shows; a structure case pairs a deck with the layouts, slots, records
and asides a reader MUST resolve. Which findings a linter emits belong to that linter, so no case pins one. Where
a case and this prose disagree, the disagreement is a defect in one of them, and the owner decides which.

## 11. Security considerations

LFM itself executes nothing: the prose layer is CommonMark, and every extension
degrades to valid Markdown. The security surface is the fenced **sub-languages a
host renders** (§3.3): Mermaid and function-plot both produce SVG from
author-supplied configuration. A host that renders untrusted LFM MUST treat
them as it treats any embedded renderer.

- **Sanitize the rendered SVG.** A host MUST strip scripts, foreign objects, and event
  handlers before inlining the output — exactly as a host already does for a
  `mermaid` block.
- **Bound the work.** A fence body is attacker-controllable. A host SHOULD cap
  render time and output size to resist denial-of-service from a pathological
  config.
- **Resolve asset paths under the host's policy.** The `logo:` setting (§4.2)
  and any local-file reference MUST resolve against the host's asset policy, not
  LFM's; a host MUST NOT widen its file-access surface to render LFM.
- **Treat a prefixed value as untrusted.** A front-matter key or aside with a prefix
  (§2.1) MUST reach only the plugin that owns it, and whatever that plugin returns MUST pass the host's
  markup and stylesheet sanitizers before it reaches a rendered document
  ([EXTENDING §4.1](./EXTENDING-1.0.md)).
- **Keep private notes private.** A comment that is not one of the four asides (§2.4), and an aside a
  surface does not show, MUST NOT reach a rendered or exported surface.

## 12. Non-goals (LFM 1.0)

LFM 1.0 deliberately does **not**:

- **Define a parser or a formal grammar for the prose layer.** LFM rides CommonMark. `grammar.json` is a structural
  projection (selectors and skeletons), not a parser grammar. The one formal grammar LFM relies on is Segno's (§2.3).
- **Re-encode the `[-]` / `[!]` / `[?]` / `[/]` state markers** into GFM-clean glyphs (§7.1).
- **Read prefixed asides.** They are reserved for plugins (§2.3, EXTENDING §4); reading them is a 1.x addition. A slide record MUST NOT carry a prefixed field.
- **Open a registration path** for out-of-tree layouts, modifiers or fences: new vocabulary enters through the
  published registries ([EXTENDING §3](./EXTENDING-1.0.md)).
- **Ship a Language Server or character-precise diagnostic ranges**; the Diagnostic Protocol is their foundation.

## 13. Governance and license

- **License.** This specification — the prose under `spec/` — is published under
  **[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)**. Anyone can
  implement LFM (a renderer, a linter, a `remark` plugin) and redistribute the
  spec, with attribution. The Lattice engine's *code* is AGPL-3.0; the spec carries
  its own license because a normative document is a different artifact from the
  reference implementation.
- **Owner.** @saden1 owns this spec and signs off every change to its meaning.
- **Steward.** The Laticent project stewards LFM. The spec is the owned
  asset; conformant implementations are interchangeable, and a second
  implementation is an explicit adoption goal.
- **Amendments.** Changes follow the rules in §9 and land through the
  project's normal review — a PR against `spec/`, recorded in the history below
  and in a changeset (`.changeset/`). Any change to a normative MUST/MAY requires a version
  bump per §9.

### 13.1 Document history

| Version | Date | Change |
|---|---|---|
| **1.0** | 2026-11-27 | First published version. Design record: `engineering/decisions/2026-11-27-specs-1-0.md`. |
| **1.0** | 2026-12-20 | The vocabulary rename, edited into 1.0 before it is published: `palette:` names the colors (was `theme:`), `theme:` names the whole look (was `preset:`), `finish:` takes the strength and mask `backdrop:` took, and a component is a layout. No retired entries: the names were never published (EXTENDING §3). Record: `engineering/decisions/2026-12-16-vocabulary-rename.md`. |

## Appendix A — A worked example (informative)

A three-slide LFM deck, and how the same source reads in each environment:

````markdown
---
palette: indaco
drawing: clean
lfm: 1.0
---

<!-- @meta{title} -->

# Q3 Strategy

`Board review · 2026-06-13`

How we get to plan by year-end.

<!-- @note{Open on the number, not the plan.} -->

---

<!-- @meta{checklist} -->

## Readiness

- [x] Revenue plan signed
- [-] Hiring partially staffed
- [ ] Security audit scheduled

---

<!-- @meta{cards-grid} -->

## Bets

- Expand EU
  - Two markets live by Q4.
- Ship the API
  - Private beta with six design partners.
````

**In a Lattice-unaware viewer (GitHub, plain CommonMark):**

- The front matter is hidden or shown as a metadata table.
- The `@meta` records and the `@note` are HTML comments, so they are invisible.
- `---` renders as horizontal rules between sections.
- `[x]` and `[ ]` render as real checkboxes; `[-]` renders as the literal text
  `[-]` (§7.1).
- The eyebrow code-span and the "Bets" nested list render as ordinary inline
  code and a nested bullet list.

A reviewer on GitHub sees a titled, sectioned checklist and a list of bets — the
document is **completely readable** with no Lattice support.

**In Lattice (Core and Presentation):**

- Slide 1 renders the `title` layout: display headline, eyebrow, standfirst. Its
  `@note` reaches the presenter view and nowhere else.
- Slide 2 renders `checklist`, mapping `[x]` / `[-]` / `[ ]` to pass / partial /
  todo states.
- Slide 3 renders `cards-grid`, lifting each card's first line to a bold title
  above its body.

Nothing in the source is lost on the way down, and nothing Lattice-specific
leaks up into the degraded view.

---

*This prose is the stable contract. The registries it cites (`dist/docs/grammar.json`,
`dist/docs/components.json`, `dist/schemas/front-matter.schema.json`) are the
always-current detail.*
