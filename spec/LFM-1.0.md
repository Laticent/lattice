# LFM 1.0 — Lattice-Flavored Markdown

<!-- spec-parts
schema: tools/build-docs-portal.js lib/components/index.js tools/build-front-matter-schema.js
reference: lib/engine/index.js lib/authoring/lint-core.js lib/core/meta-door.mjs lib/core/note-grammar.mjs docs/src/lib/segno/ docs/src/lib/lente/tags.ts
tests: spec/conformance/lfm/ tools/lfm-conformance.js
-->

**Version:** 1.0 · **Status:** Release candidate; ratified by the owner to become Stable at Lattice 1.0.0 (2026-12-04, #3776) · **Date:** 2026-11-27 · **Owner:** @saden1
**Replaces:** the 2026-10-08 text of LFM 1.0 and the unratified 1.1 and 2.0 drafts, which this document consolidates
(owner, 2026-11-27: one LFM, version 1.0, at release). Their history is kept in §13.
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

---

## 1. Conformance: the core and the profiles

LFM has a **core** every reader implements, and **profiles** a reader opts into
([EXTENDING §1–§2](./EXTENDING-1.0.md)).

| Part | What it covers | Sections | Who needs it |
|---|---|---|---|
| **Core** | front matter and its rules, slides, the slide record, the four notes, the card grammar, state markers, fences as a rule | §2, §3 | every reader |
| **Presentation** | the component and modifier vocabulary, the front-matter registers and settings | §4 | a renderer that draws slides |
| **Notation** | pills, state marks, sparks and icons inside inline code | §5 | a renderer that draws them |
| **Lens** | which slides an audience sees | §6.1 | a tool that projects a deck for an audience |
| **Timing** | how `@say` is voiced and timed; specified by [LTT](./LTT-1.0.md) | §6.2 | a narrator, a video export |
| **Diagnostics** | findings with stable rule IDs and fixes; specified by the [Diagnostic Protocol](./diagnostics.md) | — | a linter, an editor |

A **conformant LFM document** is valid CommonMark + GFM (it degrades, §7) and follows this document's grammar for every
Lattice construct it uses. A **conformant LFM reader** implements the core and states the profiles it implements, each
with its version: "LFM 1.0 Core + Presentation, Diagnostics 1.0". A search indexer that implements the core alone reads
every slide, record and note correctly; it has nothing to do with charts, themes or timing.

In this document, *a renderer* is a reader that draws slides, and *an L2 tool* is one that implements the Diagnostics
profile. (The 2026-10-08 text's levels map as: L0 is degradation, §7; L1 is Core + Presentation + Notation; L2 adds
Diagnostics.)

## 2. The document (core)

### 2.1 Front matter

A leading YAML front-matter block carries deck-wide settings. The settings a reader may meet are listed in the
**settings registry**, `dist/schemas/front-matter.schema.json`, generated from the reference implementation's
`lib/core/deck-settings.js`; each entry names its key, its values, the part of LFM it belongs to
(`x-lattice-profile`: `core`, `presentation`, `notation`, `lens`, `timing`, or `application` for a host's own key)
and the registry version that added it (`x-lattice-since`); a retired key also names the version that retired it
(`x-lattice-deprecated`) and its replacement (`x-lattice-replacement`). The record fields that are not front-matter keys
(`layout`, `class`, `carry`, `lens`, `pane`, `focus-steps`, …) are listed under `x-lattice-record-fields`. A prefixed
key matches the registry's `patternProperties` and is otherwise unlisted. The registry refuses an unknown key so an
authoring tool can validate against it; a renderer still ignores one (below). This document states the rules every key follows; the registry lists the keys (§4.2).

- **The version line.** A deck MAY state the LFM version it was written for: `lfm: 1.0`. A deck that states none is
  read as LFM 1.0. A reader MUST read any 1.x deck, applying the unknown-key rule below to what it does not know, and
  MUST refuse a deck whose major version it does not implement, with a message that says this reader cannot read that
  version
  ([EXTENDING §6](./EXTENDING-1.0.md)). A version line that is not a version is refused, never read as 1.0.
- **An unknown key** (one neither this spec nor its registries name) MUST NOT change the render. A tool that writes
  the deck back (an editor, an export, a migration) MUST keep it as it found it. An L2 tool SHOULD report it as
  `unknown-key`, a warning, because that is how a misspelled key (`finsh: halo`) is caught.
- **A prefixed key** (`acme.tally: 3`) belongs to the plugin of that name and is reserved for it
  ([EXTENDING §4](./EXTENDING-1.0.md)); an L2 tool does not report it. In LFM 1.0 a reader MAY ignore every prefixed
  key: reading one is a 1.x addition.
- **A host application** MAY read its own keys (the Lattice Studio reads `title:` to name a deck); they are
  application metadata, listed in the registry so they do not warn.
- **A retired key** (`paginate:`, `marks:`) is listed in the registry, with its replacement where one exists. A renderer
  ignores it. An L2 tool reports it: `key-renamed`, with a fix that renames it, for a one-to-one rename; a rule of its
  own where the key split in two (`marks:` is `marks-split`) or left nothing in its place (`autosplit:`).

- **Degrades to:** front matter is hidden or shown as a metadata table, depending on the
  host. **L0-clean.**

### 2.2 Slides

Slides are separated by a thematic break at the top level of the document. `---` is the usual
spelling; `***` and `___` are the same CommonMark thematic break and separate slides too. A
thematic break inside a list or a blockquote is an ordinary rule, not a slide break. An unaware
renderer shows horizontal rules between sections.

LFM reads the Markdown inside a slide as CommonMark with two GFM extensions (tables and `~~`
strikethrough) and two differences a second reader MUST copy:

- **A line break inside a paragraph is a line break.** A single newline renders as `<br>`, not as
  a space, so a multi-line paragraph or blockquote keeps its lines.
- **A bare URL is not a link.** Only `[text](url)` and `<url>` make links.

Raw HTML is allowed and reaches the rendered slide only through the sanitizer (§11).

A renderer also starts a slide at a heading unless the deck sets `split: rule` (§2.1): within
each `---`-separated section, every `#` or `##` after the section's first heading starts a new
slide; `###` and deeper never do (on `columns` and `rows`, a `###` starts a pane within the slide, §3.4). A `---` still divides with headings on. So a deck whose every
`---`-separated section holds at most one `#` or `##` has the same slides either way, and a deck
with more does not. A slide's lead-in (its record, and a paragraph that is one inline-code span
alone, written directly above the heading) belongs to the heading's slide, not the one before.

- **Degrades to:** horizontal rules. **L0-clean.**

### 2.3 The slide record

A slide's settings are one **record**: an HTML comment, on its own line at the top level of the slide (not in a list
item, a blockquote or another HTML block), whose body starts `@meta{`:

```markdown
<!-- @meta{split-compare, class=dark, lens="brief -evidence"} -->
```

- `layout` names one component (§4.1) and `class` the modifier tokens after it; the slide's class is the two joined,
  as a 1.0-rc `_class` directive was. The other fields are the slide's other settings, named as the front-matter keys are
  (`footer`, `header`, `background-image`, `focus-steps`, `pane`, `lens`, …).
- **The layout's short form.** A bare word that names a registered layout (a component, chart kind or frame in the
  component registry, §4.1) is the record's `layout`: `@meta{title}` reads as `@meta{layout=title}`, and
  `@meta{title, class=dark}` as `@meta{layout=title, class=dark}`. A reader MUST accept both forms and MUST resolve
  them to the same slide. A writer SHOULD emit the short form. Every other bare word keeps its meaning (a flag such as
  `build` or `hide`, `carry`, a marker), and a `name=value` item is always a field, never the layout: `title="Q3"` names the
  `title` field (a deck-wide key, so a slide record reports it), not the `title` layout.
- **One layout.** A record that names its layout twice (two layout words, or a layout word and `layout=`) is an error:
  a conformant L2 tool MUST report it (`meta-layout-twice`), and a renderer applies the last one, as for any repeated
  field.
- **A bare word that names both a layout and a field means the layout.** `agenda`, `closing`, `code`, `glossary`,
  `image`, `math`, `title` and `video` are such words: each is a layout and a front-matter key. No other name may be
  both: a registry MUST NOT add a layout that shares its name with a record field or flag, or a field or flag that
  shares its name with a layout.
- A record sets its own slide. `carry` makes it run on to every later slide, as a Marpit directive without `_` does.
- `lens` is the slide's reader-lens tag, with the Lens profile's value (§6.1). Two records that set one field on a slide resolve as
  any repeated field does: the last one wins, and the L2 linter reports the repeat.
- **Not read:** a directive comment (`<!-- _class: … -->`, `<!-- footer: … -->`, `<!-- _lens: … -->`, a bare flag
  such as `<!-- hide -->`), a pane marker in comment form (`<!-- _pane: … -->`), the bare marker `<!-- stress-slide -->`
  and the bare record `<!-- {…} -->`. A conformant renderer MUST NOT apply any of them, and a conformant L2 tool
  MUST report each one as an error with the record that replaces it.
- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

**The record's syntax** is a profile of [Segno 1.0](./SEGNO-1.0.md): the body from `{` to the brace that balances it
is a Segno record whose items are `name=value` pairs and bare words, each value a bare word or quoted text. A record
field holds one value: a list or a nested record in a field is refused (`meta-field-type`). The host does three things
outside the notation, before or around it:

1. It decodes the comment escape first: `--\>` reads as `-->` and `--!\>` as `--!>` (§2.4 states the same rule for
   notes).
2. It joins a record that spans lines: a line break outside quoted text, with the next line's indentation, reads as
   one space.
3. It accepts `@meta{}`, the empty record, which sets nothing. Space directly after `@meta{` is refused.

After the closing brace, a record may carry **block lines** until the comment ends: `key: value`, or `key: |` followed
by indented lines (dedented by the first line's indentation, blank lines kept, trailing ones trimmed). A value that
starts with `"` is a JSON string. Any other line is a finding (`meta-block-line`). Block-line keys are lowercase:
a letter, then letters, digits and hyphens.

**Unknown fields.** A field this spec and its registries do not name is ignored by a renderer and kept by a writer
(§2.1). A record never carries a prefixed field: Segno 1.0 refuses a dotted name and the whole record with it (`bad-name`, [SEGNO §8](./SEGNO-1.0.md)), so a plugin's per-slide data goes in the plugin's own note ([EXTENDING §4](./EXTENDING-1.0.md)).

The field registry is `dist/schemas/front-matter.schema.json`: a record field and a front-matter key are one name
for one setting, so a deck-wide setting and a one-slide override use the same word. The shared cases are
`spec/conformance/lfm/class-directive`, `layout-shorthand` and `lens-tag`.

**Migrating an older deck.** `lattice migrate meta` rewrites a deck's directive comments as records, and the migrated
deck renders what the old one rendered; `lattice migrate notes` does the same for plain-comment speaker notes (§2.4).
`lattice lint --fix` applies the record rewrite as well.


### 2.4 Notes

A slide carries up to four **notes**. A note is an HTML comment whose whole body, after
whitespace is trimmed, is `@name{…}` with `name` one of four lowercase words. The name is
where the note shows up:

| Note | What it is for | A renderer that offers the surface SHOULD put it in |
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
end of the comment: text after that brace makes the comment not a note. The body MAY span
lines and paragraphs; the note's text is the body with the indentation its non-blank lines
share removed, then trimmed. Inside the body:

- A comment cannot contain `-->` (or `--!>`, which ends it in a browser). A note that needs one
  writes `--\>` (`--!\>`), and each further backslash before the `>` is a literal one: a reader
  removes one backslash, before it reads the escapes below.
- `\\` is a literal backslash, and `\{` and `\}` a literal brace that does not count toward the
  balance. A backslash before any other character is itself, so a hand-written `C:\Users` reads as
  written. A writer escapes every backslash, and every brace when the braces do not balance, so
  any text round-trips and no body can escape its own closing brace.

**Several notes of one name** on a slide join in source order: `@note` and `@handout` as
paragraphs (separated by a blank line), `@say` and `@alt` into one line (separated by a space).

**Not a note:** a comment whose name is not exactly one of the four (`@Say{…}`, `@speaker{…}`),
whose braces never balance, or that holds text after the closing brace; a record (§2.3); a tooling pragma (`markdownlint-*`, `prettier-ignore[-start|-end]`,
`lint disable|enable|ignore …`); and a **plain comment**. A comment that is not a note MUST NOT
reach a renderer's presenter channel, narration, captions, text alternative or reading surface.
A comment inside a code fence, an indented code block or an inline code span is slide text,
never a note.

**Degradation.** Every note is an HTML comment, so a CommonMark viewer that has no knowledge of
Lattice shows nothing (§7's governing rule holds unchanged). A Marp renderer reading an LFM deck directly shows
every comment as a speaker note, `@say{…}` and plain comments included; an implementation's export to
Marp should write `@note` and `@handout` as Marp notes and drop the rest.

**Retired spellings, with no alias.** A conformant L2 linter SHOULD report each as an error that
names its replacement: a `say:`, `describe:` or `reader:` comment key (now `@say`, `@alt`,
`@handout`), and a front-matter `say:` map keyed by slide number (each line goes on its slide as
`@say`). The reference linter's rules are `note-key-retired` and `note-malformed`.

The reference implementation is `lib/core/note-grammar.mjs` (the grammar) and
`lib/authoring/notes-core.js` (the notes a rendered slide carries). The shared test case is
`spec/conformance/lfm/four-notes`. Design record: `engineering/decisions/2026-11-20-four-notes.md`.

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
reads as one title. This is enforced as a diagnostic (`card-style-inline-title` on a card-style
layout, `bold-lead` elsewhere, each with an autofix). Whether an author writes `-` or `1.` is
the layout's **list contract** (`lists` in `grammar.json`): on a `neutral` layout both
render the same, on a `numbered-tags` layout `1.` turns on the number tags, and on a
`prose` layout they are an ordinary bulleted or numbered list.

The title is the item's own text, and a renderer MUST NOT need `**` to recognize it. Bold never
marks structure: `**bold**` inside a title is emphasis, and an L2 tool reports a bold lead on a titled
layout as `bold-lead`, with a fix that nests the body. `grammar.json` publishes each layout's
`titledItems`. Where `liftsTitle` is true, the engine wraps each top-level item's whole lead in its
own label element (with `needsBody`, only an item with a list nested directly under it, so on
`inventory` and `citation-card` a one-line item stays plain), so an author's `**` around the whole title changes nothing. Elsewhere the layout's stylesheet
sets the title's weight, and an author's `**` keeps its ordinary meaning: it adds stress.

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

A fence whose language this spec and its registries do not name stays a code block: an unknown fence is never an
error. The list of fences is published in `dist/docs/grammar.json`.

### 3.4 Structural reads of ordinary Markdown

A layout reads some ordinary Markdown as structure: a leading inline-code line is an
eyebrow, a trailing blockquote is a key insight. Every such read is **declared** in
`grammar.json`, and the rule for everything else is simple:

> **An ordinary Markdown construct keeps its ordinary meaning unless the component's grammar
> declares that it reads it.** `**bold**` is strong importance and `*italic*` is stress, on
> every slide, except where a declaration below says otherwise.

So a second renderer that draws plain CommonMark gets every slide right except at the
declared points, and a linter can tell an author exactly where their emphasis carries
meaning. The declarations, all published per component in `grammar.json`:

| Read | Where it is declared | Example |
|---|---|---|
| A slot: a heading, paragraph, list, table, image or code span in a named position | `slots` (selector and match) | `p > code` before the heading is the eyebrow; on `quote`, the paragraph after the blockquote is the attribution |
| The titled items of a card or ledger layout | `titledItems` (§3.1) | `- Title` / `  - body`; the title is set bold |
| The list marker | `lists` (§3.1) | `1.` turns on the number tags on `cards-grid` |
| Inline code on list rows read as data | `dataSlots` (§5.1, rule 4) | a `slope` row's `` `$4.2M` `` |
| The trailing beats | `beats` | see below |
| Bold or italic read as structure | `inlineReads` | on `pricing`, `*Recommended*` in a tier is its ribbon |

**The trailing beats.** A slide may end with editorial beats that belong to no component.
A layout renders a beat unless it claims that trailing element for its own anatomy, and
`beats` lists the ones it renders:

- **`key-insight`**: a blockquote that ends the slide is drawn as the key-insight panel, and
  the `insight-*` modifiers rename its eyebrow.
- **`below-note`**: a paragraph that ends the slide after a list, table, blockquote or code
  block is drawn as a muted footnote under a hairline rule. A note that is italic and nothing
  else is drawn as an annotation. The `no-note` modifier turns this beat off.

**Inline reads.** Each `inlineReads` entry names a selector, the variant it applies to (if
only one), and its effect: `meaning` (the construct changes what the slide shows) or
`ignored` (the component draws it upright or plain, so the author's emphasis has no visible
effect there). A component that restyles emphasis while it stays emphasis (a muted italic
tail) does not declare it: its meaning has not changed.

**Adding a read** is adding a declaration, which is a registry change (EXTENDING §3), never a
spec change. A read on a component the registry adds in the same version is a registry minor. A
`meaning` read is never added to a component that already exists: it would change what an existing deck shows
(EXTENDING §7). A new meaning gets a new spelling, a new component or a new variant, which is a registry minor. A read that is not declared is a defect in the component, not a
convention.

**Which part reads what.** The rule above is core: a Core-only reader keeps every construct's
ordinary meaning, which is what it already does. The declarations belong to the components, so a
reader honors them as part of the Presentation profile. A declaration's `selector` is an
informative read-out over the reference renderer's output; its `reads` sentence and the
component's documentation are what a second implementation follows.

- **Degrades to:** the ordinary Markdown it is written in: an eyebrow is inline code, a key
  insight is a blockquote, a ribbon is italic text. **L0-clean** by construction.

## 4. The Presentation profile

### 4.1 The component and modifier vocabulary

A record's `layout` field names one **component**, and its `class` field the **modifier** tokens (§2.3). The full list
is generated, not enumerated here, so it cannot drift:

- **Component names** — `dist/docs/components.json` (`vocabularies.buckets` and
  the per-component entries) and the human catalog `dist/docs/components.md`.
- **Per-component grammar** — `dist/docs/grammar.json`: for each component, its
  component name, its required and optional **slots** (CSS selector +
  description), its **skeleton**, the **fences/state-markers** it reads, and its
  **data slots** (`dataSlots`, §5.1 rule 4).
- **Modifiers** — recognized by set membership or by a prefix family (`tint-`,
  `mark-`, `with-`, `no-`, …), plus the universal/semi-universal variant sets. The authoritative prefix list
  is `vocabularies.modifierPrefixes` in the component registry,
  `dist/docs/components.json`; the enumerated
  variant tiers are cataloged in
  [`design/design-system.md`](../design/design-system.md) §6.5.

An unrecognised token is a diagnostic (`unknown-class`) with a did-you-mean
suggestion, never a hard parse error — an LFM document with a typo is still a
valid Markdown document.

### 4.2 Registers and settings

The registers and settings a renderer applies are listed, with their values and their rule IDs, in the settings
registry (§2.1). A register's own key and words change only through the registry ([EXTENDING §3](./EXTENDING-1.0.md)):
a new register or word is a registry minor version; a renamed one keeps its old spelling as a retired entry with its
replacement.

**Registers** set one deck-wide choice from a list of values. Each value is a word, matched
without regard to case (`drawing: Sketch` is `sketch`). A renderer applies the register to every
slide. A single-word register whose value is not in the list MUST NOT change the render. A
register that takes one word per axis (`backdrop:`, `card-tag:`, `spark:`, `icon:`) applies each word
it knows and ignores the rest, so `card-tag: corner foot` places tags in the corner. Either way, an L2
tool reports an unknown word, or a second word for one axis, as `unknown-<key>` (the registry names the rule ID for each register).

Many registers also have a per-slide token a slide's `class` field can carry (`card-lift-on`, `slide-corners-rounded`,
`inline-code-literal`). Those tokens are listed in `lib/base/base.registers.docs.md`; the registry lists them, and `split:` and `preset:` have none.

**`header` and `footer` are set for every slide only in front matter.** In a slide's record (`header=`,
`footer=`) they apply to that slide only, unless the record carries `carry`. This differs from Marpit,
where the plain spelling carries onto every later slide. A slide drops the deck's chrome with the `no-header`
or `no-footer` class. A renderer that exports to Marpit MUST write the result as Marpit's own
directives, so the exported deck renders the same.

**`pagination` is a front-matter key only, and on unless it says off.** It replaces Marpit's `paginate`, which an L2
tool reports as `key-renamed` with a fix that renames it. A record field cannot set it. A slide drops its page number
with the `no-pagination` class and keeps it with `with-pagination`; a
component may opt out in its manifest. A renderer that exports to Marpit MUST write the result as Marpit's own
`paginate:` front matter and `_paginate` comments, so the exported deck numbers the same slides.

**Settings** carry a value that is not one word from a list (`logo:`, `plugins:`); the registry gives each
one's shape. `plugins:` names the plugins a deck needs loaded; it only adds, and a renderer that loads more by default
still does.

- **Degrades to:** front matter, as §2.1. **L0-clean.**

## 5. The Notation profile

### 5.1 Inline notation (pills, marks, sparks and icons)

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
slot (`c1` … `c12`), and the frame, look and corner words of the `spark:` register (§4.2).

**Icon words.** A color slot, a size (`sm` `md` `lg`), the frame, look and corner words of the
`icon:` register (§4.2), and `label="…"` for what a screen reader says.

Four rules hold for every form:

1. **All or nothing.** A span that does not parse, or that names a word the form does not
   know or names one twice, renders as the code it is. A renderer MUST NOT draw a partial
   element. An L2 tool reports a pill that quoting would fix (`pill-literal`), a spark that
   does not parse (`spark-literal`) and a plugin kind's equivalent (`<kind>-literal`); 1.0 does
   not require a finding for a pill with an unknown or repeated word.
2. **An escape keeps it literal.** A backslash before the sigil (`` `\{LIVE}` ``,
   `` `\[x]` ``) renders the span as code without the backslash. A backslash anywhere else is
   left alone.
3. **Only inline code.** A fenced or indented code block is never read as notation, and
   neither is any span when the deck sets `inline-code: literal` (§4.2).
4. **A data slot owns its spans.** A component MAY declare a **data slot**: a place in its
   content, today its list rows, where a span is that component's data rather than inline
   notation. A span in a declared data slot MUST NOT render as a pill, mark, spark or icon,
   even when it would parse as one: on a flowchart, `` - Start `{diamond, c2}` `` styles the
   node and draws no pill. The slot's grammar reads the span, and a span it cannot read is
   that grammar's finding, not a `pill-literal` one. A span the component does not consume
   stays the code it is. A span outside every declared slot is notation as above. Rule 2
   still applies first: an escaped span is code in a data slot too.
   `grammar.json` publishes each component's slots as `dataSlots` (§4.1). `sits` names where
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

## 6. The Lens and Timing profiles

### 6.1 Lens

A slide's `lens` record field (§2.3) names the reader lenses it belongs to:

```markdown
<!-- @meta{cards-grid, lens="brief ask"} -->
<!-- @meta{lens="-evidence"} -->
```

The value is a space-separated list of lens ids. A bare id or `+id` puts the slide **in** that lens; `-id` takes it
**out**. Ids are compared exactly as written, so authors write them in lowercase. A value that both includes and
excludes one id carries both, and what that means is the host's call. A front-matter `lenses:` key may name the lenses
a deck defines; its shape is in the settings registry (§4.2).

A lens tag says who a slide is for, which an exported deck should not reveal: a renderer MUST NOT copy it into rendered
or exported output. What a lens *does* (which slides a reader sees) belongs to the host. LFM fixes only the tag. The
reference implementation is `parseSlideTags` in `@laticent/lente`.

- **Degrades to:** nothing visible (HTML comment). **L0-clean.**

### 6.2 Timing

The Timing profile is how a narrated deck is spoken and paced. Its file format is
[LTT 1.0](./LTT-1.0.md). From LFM it reads three things: the `@say` notes (§2.4), which replace any narration a
renderer generates for the slide; the delivery keys in front matter (`pace:`, `delivery:`, `greeting:`, `closing:`,
listed in the settings registry); and the deck's language. Delivery keys change no rendered pixel, so a renderer that
does not implement Timing ignores them, but an export MUST keep them (§2.1).

## 7. Graceful degradation — the governing rule

**Every LFM extension MUST render as readable Markdown in an LFM-unaware
renderer.** This is the property that makes LFM safe for a host like GitHub to
render, and safe for an author to write without lock-in.

**Rule for future extensions:** no construct may be added to LFM without a row
in the degradation table (§2–§6) stating exactly what an unaware renderer
shows. If a construct cannot degrade readably, it is rejected or redesigned.

### 7.1 Known non-GFM-clean constructs

LFM 1.0 has exactly one: the **`[-]`, `[!]`, `[?]` and `[/]` state markers**
(§3.2). GFM task-list syntax covers only `[x]` and `[ ]`, so the other four
render as literal text in a vanilla GFM host. They are retained because the
six-answer grammar is load-bearing across every stateful component and the
literal-text fallback is readable.
A future LFM version MAY introduce GFM-clean aliases. Until then, this is a
documented exception, not a conformance failure.

## 8. Relationship to other standards

- **CommonMark** — LFM is a strict superset. Every CommonMark document is a
  valid (if Lattice-inert) LFM document.
- **GFM** — LFM adopts GFM task lists and tables. The only divergence is §7.1.
- **Marpit / Marp** — LFM's slide model (`---` separators, front matter) comes from Marpit, and an
  export to Marp writes a Marp deck back (§2.3, §4.2); Lattice's own engine natively re-implements
  that model (zero `@marp-team` runtime dependency — see
  `engineering/marp-independence.md`), it isn't a Marp wrapper. Marpit gives
  you slides and a directive syntax; LFM adds what Marpit does not specify — a
  named, versioned, conformance-levelled contract, the degradation guarantee
  (§7), a fixed component/modifier vocabulary (§4.1), and a stable diagnostic
  protocol. LFM names and constrains the subset that produces boardroom layouts.
- **Mermaid** — embedded as a fenced sub-language (§3.3), unchanged.
- **Segno** — a record's body is a profile of [Segno 1.0](./SEGNO-1.0.md) notation (§2.3), and so is the
  inline notation (§5.1).

## 9. Versioning

LFM follows [EXTENDING §7](./EXTENDING-1.0.md):

- **Patch** (1.0.1) — wording that changes nothing a conforming reader does.
- **Minor** (1.1) — an optional construct, a profile, or a rule within a profile, each with its degradation row (§7).
- **Major** (2.0) — a construct renamed or removed, its old spelling tombstoned, or an optional thing made required.

Every LFM version follows EXTENDING §7's two rules: no version changes what existing text means, and a major ships
only with the owner's consent. A deck written for an older major is upgraded first ([EXTENDING §8](./EXTENDING-1.0.md)).

A new component, modifier, register, record field or fence is a **registry** change, not a version of this document.
The registries (`dist/docs/grammar.json`, `dist/docs/components.json`, `dist/schemas/front-matter.schema.json`) are
generated from the reference implementation on every build, so they always match the engine that ships beside this
document. Each states its version and each entry its `since` ([EXTENDING §3](./EXTENDING-1.0.md)), and an entry 1.0
listed is retired, never dropped, in a 1.x: `spec/conformance/registry/1.0.json` holds the names, and a test fails
when a build drops one.

## 10. Conformance testing

The shared test cases live in [`spec/conformance/lfm/`](./conformance/lfm/README.md): small decks, each with the result
it must produce, in JSON a second implementation can read. Each case names the part it tests (Core, Presentation,
Notation, Lens) so a reader runs the cases for the parts it claims. A degradation case pairs a fragment with the
readable Markdown a Lattice-unaware renderer shows; a structure case pairs a deck with the components, slots, records
and notes a reader MUST resolve; a diagnostics case pairs a deck with the exact findings an L2 tool MUST emit. The
reference adapter, `tools/lfm-conformance.js`, runs them against the Lattice engine in the unit tier. Where a case and
this prose disagree, the disagreement is a defect in one of them, and the owner decides which.

## 11. Security considerations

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
- **Resolve asset paths under the host's policy.** The `logo:` setting (§4.2)
  and any local-file reference resolve against the host's asset policy, not
  LFM's; a host MUST NOT widen its file-access surface to render LFM. The
  Lattice reference engine gates local files behind an explicit
  `--allow-local-files` flag.
- **Treat a prefixed value as untrusted.** A front-matter key or note with a prefix
  (§2.1) reaches only the plugin that owns it, and whatever that plugin returns passes the host's
  markup and stylesheet sanitizers before it reaches a rendered document
  ([EXTENDING §4.1](./EXTENDING-1.0.md)).
- **Keep private notes private.** A comment that is not one of the four notes (§2.4), and a note a
  surface does not show, MUST NOT reach a rendered or exported surface.

## 12. Non-goals (LFM 1.0)

LFM 1.0 deliberately does **not**:

- **Define a parser or a formal grammar for the prose layer.** LFM rides CommonMark. `grammar.json` is a structural
  projection (selectors and skeletons), not a parser grammar. The one formal grammar LFM relies on is Segno's (§2.3).
- **Re-encode the `[-]` / `[!]` / `[?]` / `[/]` state markers** into GFM-clean glyphs (§7.1).
- **Read prefixed notes.** They are reserved for plugins (§2.3, EXTENDING §4); reading them is a 1.x addition. A slide record never carries a prefixed field.
- **Open a registration path** for out-of-tree components, modifiers or fences: new vocabulary enters through the
  registries, which the reference implementation generates.
- **Ship a Language Server or character-precise diagnostic ranges**; the Diagnostic Protocol is their foundation.

## 13. Governance and license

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
- **Amendments.** Changes follow the rules in §9 and land through the
  project's normal review — a PR against `spec/`, recorded in the history below
  and in a changeset (`.changeset/`). Any change to a normative MUST/MAY requires a version
  bump per §9.

### Document history

Section numbers in a row refer to the draft that row changed.

| Version | Date | Change |
|---|---|---|
| 1.0-draft | 2026-06-13 | Initial draft. Formalises the existing extension set, conformance levels, degradation table, and the companion diagnostic protocol. |
| 1.0-draft | 2026-09-24 | §3.3 registers the `anima` fence (JSON body, read by `scene`). The engine already rendered it; the table and `grammar.json` now say so. Additive — a new extension with its degradation row (§7). |
| 1.0-draft | 2026-09-24 | §3.2 state markers: six answers, one meaning each in every component. Adds `[!]` (no) and `[?]` (unknown); `[ ]` is "open" everywhere, where verdict-grid used to read it as "not met". §5.1 lists the new non-GFM markers. A breaking change to a normative meaning, landed in the pre-ratification draft per §7; the engine's changelog carries the `Breaking:` line. Record: `engineering/decisions/2026-09-24-six-state-marks.md`. |
| **1.0** | 2026-10-08 | **Ratified** as the core it describes, with an owner. §2.3 now matches the engine: `boardroom`, `sketch` and `sketch-clean` became values of the rendering-mode register, named `drawing:` since 1.0's key renames (they moved off `finish:` before ratification), and `finish:` names a backdrop. §2.2 notes that a renderer may also divide at headings, as the reference implementation does by default. §3.3 lists the `math` fence, which `grammar.json` already recorded. §8: the shared test cases ship in `spec/conformance/lfm/`. Owner ruling: `engineering/decisions/2026-10-08-spec-audit.md` §8.2. |
| 1.1-draft | 2026-10-08 | §2.3 lists every front-matter register the reference implementation reads, each with its values and its `unknown-<key>` diagnostic, plus the settings (`logo:`, `plugins:`) and the delivery keys (`pace:`, `delivery:`, `greeting:`, `closing:`). §2.2 specifies the heading split. §2.4 adds the `_lens` tag. §3.6 adds the inline notation: pills, marks, sparks and icons. Each has shared test cases in `spec/conformance/lfm/`. Additive (a minor version, §7). Waits on the owner's sign-off. 2026-11-01: `icon:` gains a fourth axis, draw (`font` `svg`), also additive. |
| 1.1-draft | 2026-10-14 | §3.6 rule 4: a span in a declared data slot belongs to that slot and never renders as a pill, mark, spark or icon; `grammar.json` publishes the slots as `dataSlots` (§4). This writes down what the reference implementation already does for flowchart, hub-spoke and state-chart rows, and it keeps `` `{4.2}` `` on a chart row from becoming a pill once a chart declares its rows. A change to a normative meaning, landed before ratification (§7). Shared case: `spec/conformance/lfm/data-slots.json`. Record: `engineering/decisions/2026-10-14-chart-authoring-uniform-model.md` §3 decision 12, §6. |
| 1.1-draft | 2026-10-16 | §2.3 adds the four registers the reference implementation read but the table omitted: `spectrum-card:`, `spectrum-card-edge:`, `spectrum-trim:` and the avatars plugin's `avatar:` (the three spectrum keys were renamed in 1.0: `card-spectrum:` and `trim-spectrum:`). An L2 tool SHOULD report an unknown top-level key as `unknown-key`. Additive. The table is now checked against `lib/core/deck-settings.js`, so a register the engine reads cannot go missing from it again. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-10-15-conformance-harness.md` §9 phase 1. |
| 1.1-draft | 2026-10-20 | §2.3: `header` and `footer` in a slide comment apply to that slide only, in either spelling; only front matter sets them for every slide. `paginate` is front matter only, on by default, and a slide comment for it has no effect (classes decide, audit §11s). A change to a normative meaning that departs from Marpit, landed before ratification (§7); the engine's changelog carries the `Breaking:` line. Owner ruling: `engineering/decisions/2026-10-16-preview-as-library-audit.md` §11r. |
| 1.1-draft | 2026-10-29 | The header line no longer says nothing in 1.0 changes meaning. It names what 1.1 changes from 1.0: the `header`/`footer` and `paginate` keys (§2.3), which 1.0 left to Marpit, and the heading split (§2.2), which 1.0 left optional. Editorial: it states what the 2026-10-08 and 2026-10-20 rows already landed. |
| 1.1-draft | 2026-11-10 | §2.3 adds `video:`, the video plugin's register for the media display layer (size, frame, finish, tone). A word may carry its strength the record's way (`nimbus=40`), read as the hyphen word. Additive. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-10-16-media-plugins.md` §4.7. |
| 1.1-draft | 2026-11-20 | §2.3 adds two `backdrop:` masks, `clear-footer` and `clear-hero`: the finish keeps running behind the content and clears only the footer band, or the footer band and a big-number's hero stack. `clear` keeps its meaning. Additive. Shared cases: `spec/conformance/lfm/front-matter-registers.json`. |
| 1.1-draft | 2026-11-21 | §2.3 replaces the five spectrum registers with three, each named thing first and taking one word per axis: `spectrum:` (style, edge and a new weight axis), `card-spectrum:` (replacing `spectrum-card:` and `spectrum-card-edge:`) and `trim-spectrum:` (replacing `spectrum-trim:`, its words now styles: `quiet`, `rainbow`, `solid`, `duo`, `mono`). No key follows another: the old card `auto` and trim `on`, which copied the slide edge, have no successor word. `spectrum: on` is `spectrum: rainbow`, and `spectrum-edge:` folds into `spectrum:`, its `off` into `spectrum: off`. **Breaking** for a deck that writes an old key: a renderer ignores it, and the reference L2 tool reports it as `retired-spectrum-key` with a fix that rewrites it. Shared case: `spec/conformance/lfm/front-matter-keys.json`. Record: `engineering/decisions/2026-11-21-spectrum-keys.md`. |
| 1.1-draft | 2026-11-23 | §2.3: the page-number key is `pagination:`, Marpit's `paginate:` renamed so the key and its `no-pagination` / `with-pagination` classes share one word. **Breaking** for a deck that writes `paginate:`: a renderer ignores it, and the reference L2 tool reports it as `key-renamed` with a fix that renames it. A renderer that exports to Marpit writes `paginate:` back. Record: `engineering/decisions/2026-11-21-plain-english-key-renames.md` §D2. |
| 2.0-draft | 2026-11-20 | §3.5: a slide carries four named notes, `@note`, `@say`, `@alt` and `@handout`; a plain comment is not a note. Record: `engineering/decisions/2026-11-20-four-notes.md`. Folded into the consolidated 1.0. |
| **1.0** | 2026-11-27 | **Consolidated** into one LFM 1.0 for the Lattice 1.0 release, replacing the 2026-10-08 text and the 1.1 and 2.0 drafts (owner, 2026-11-27). Core and profiles replace L0/L1/L2 (§1). The slide record `@meta{…}` replaces directive comments (§2.3, after the @meta cut). The four notes replace plain-comment speaker notes (§2.4). Front-matter keys and register values move to the settings registry (§2.1, §4.2). Adds the version line, the unknown-key and prefixed-key rules (§2.1). Renamed keys: `paginate:` becomes `pagination:`, `marks:` becomes `chart-finish:` and `color-intensity:` (#3510), and `mode:` becomes `drawing:` (#3639). Bold is emphasis, never structure (§3.1, #3572). Design record: `engineering/decisions/2026-11-27-specs-1-0.md`. The owner ratified it on 2026-12-04: Release candidate through 1.0.0-rc, Stable at 1.0.0 (#3776). |

## Appendix A — A worked example (informative)

A three-slide LFM deck, and how the same source reads in each environment:

````markdown
---
theme: indaco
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

- Slide 1 renders the `title` component: display headline, eyebrow, standfirst. Its
  `@note` reaches the presenter view and nowhere else.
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
