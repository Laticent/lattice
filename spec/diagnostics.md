# LFM Diagnostic Protocol 1.0

<!-- spec-parts
schema: spec/diagnostics.schema.json
reference: lib/authoring/lint-core.js
tests: test/unit/authoring/diagnostics-registry.test.js test/unit/authoring/diagnostics-schema.test.js
-->

**Status:** Draft, for the owner's ratification at Lattice 1.0 · **Version:** 1.0 · **Date:** 2026-11-27 · **Owner:** @saden1
**Companion to:** [`LFM-1.0.md`](./LFM-1.0.md) (the **Diagnostics** profile, LFM §1) · **Follows:** [How the Lattice specs version and extend](./EXTENDING-1.0.md)

A conformant LFM document is always valid Markdown (§ LFM L0), so LFM
diagnostics are never *parse errors*. They are **authoring findings**:
constructs that are valid Markdown but, on *this Lattice layout*, will not
render the way the author intends. This document specifies the stable shape of a
finding, the rule registry, severities, and the contract for
machine-applicable fixes.

This is the surface a tooling vendor implements to give LFM authors inline
findings and quick-fixes — in an editor, a CI check, a PR bot, or a host like
GitHub. This protocol is the foundation of a future LFM Language Server (§6).

The reference implementation is `lib/authoring/lint-core.js` (pure, fs-free,
shared by the CLI `lattice lint` (`lib/cli/lint-deck.js`), the engine's `validate()`, and the
browser panels in the Studio and the Playground). This document *publishes* that implementation's
contract; the contract, not the implementation, is the standard.

---

## 1. The finding shape

A diagnostic is a JSON object:

```jsonc
{
  "slide": 3,                       // 1-based slide number; 0 = deck-wide (front matter)
  "rule": "card-style-inline-title",// stable rule ID from the registry (§3)
  "severity": "error",              // "error" | "warning" | "info" | "suggestion" (§2)
  "classToken": "cards-grid",       // the component/modifier token the finding is about
  "line": "- **Title.** body",      // the offending source line (trimmed), or the directive
  "message": "inline \"- **Title.** body\" on a card-style slide — the body inherits the parent li bold",
  "fix": "Use the nested-list shape:\n    - Title\n      - body text",
  "autofixable": true               // optional; present and true when an automatic fix exists (§4)
}
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `slide` | integer | yes | 1-based slide number, matching the preview's "Slide N". `0` for a deck-wide finding, including every finding sourced from front matter. |
| `rule` | string | yes | A stable ID from the registry (§3). Tools key suppression and docs links off this. |
| `severity` | string | yes | `error`, `warning`, `info` or `suggestion` (§2). |
| `message` | string | yes | Human-readable explanation of *what* and *why it matters*. |
| `classToken` | string | no | The token the finding is about: a component, a modifier, a record field, a front-matter key or a value. Absent when the finding is about the slide or the deck as a whole. |
| `line` | string | no | The offending source line (trimmed), for locating and display. Absent for a finding about a whole slide or deck. |
| `fix` | string | no | Author-facing guidance: the correct shape, in words. |
| `autofixable` | boolean | no | `true` when a deterministic automatic fix exists (§4). Absent means no automatic fix. |
| `replace` | object | no | `{ "from": string, "to": string }`: the fix as data, a substring of `line` and what replaces it. Present on a did-you-mean finding. |
| `didYouMean` | string | no | The nearest known name, for a misspelling. |
| `replacement` | object | no | `{ "from": string, "to": string }`: for a renamed or retired key, the old key and the new one, so a tool renames the key without parsing `message`. |
| `col` | integer | no | 0-based column in `line` where the offending text starts. |
| `span` | string | no | The offending text inside `line`. |
| `chunkLine` | integer | no | 0-based line, within the slide's source, where an autofix starts. |
| `shapeChange` | boolean | no | `true` when applying the fix changes how an existing deck renders. |
| `file` | string | no | The file the finding is in, when a tool lints several. |

A finding MAY carry other fields; a reader MUST ignore a field it does not know and MUST keep it when it passes the
finding on ([EXTENDING §5](./EXTENDING-1.0.md)). A field with a prefix (`acme.score`) belongs to the tool of that
name.

> **Location (1.0):** a finding is located by `slide` and `line` (the text of the offending line, scoped to the
> slide), with `col` and `span` where the producer knows them. A minor version MAY add a precise `range`
> (`{ start, end }`, line and column); a tool MUST treat an absent `range` as "highlight the matching `line` within
> `slide`." A slide number is a position, not an identity: it changes when slides move.

### 1.1 The report

A tool that reports on a whole deck (a CLI, a CI check, an agent tool) returns one JSON object:

```jsonc
{
  "version": "1.0",                                   // this protocol's version
  "scope": { "files": ["deck.md"], "slides": "all" }, // what was checked
  "coverage": { "profiles": ["core", "presentation", "notation", "lens", "timing"] },
  "findings": [ /* §1 findings */ ]
}
```

`coverage.profiles` names the LFM parts whose rules the tool ran. **An empty `findings` list means clean only for what
`scope` and `coverage` name**: a part the tool did not run is unknown, never a pass. A tool that skipped a rule it
would otherwise run (a rule that needs a browser, say) MUST list it in `coverage.skipped`, an array of
`{ "rule": string, "why": string }`, or `{ "tier": string, "why": string }` for a whole group of rules it left out. A reader MUST refuse a report whose major version it does not know.

The reference CLI, `lattice lint --json` (`npm run lint:deck -- --json` in a checkout), emits this report, with four
counts beside it (`files`, `errors`, `warnings`, `suggestions`) and `reviewFindings`, the review tier (§3.9). It lists the
`review` tier in `coverage.skipped` when that tier is off, and always lists `fit`, the browser-based fit checks, which run only in its text report (`--fit`). Its schema is
[`spec/diagnostics.schema.json`](./diagnostics.schema.json).

## 2. Severities

A reader that meets a severity this list does not name MUST treat it as `info`, so a later minor can add one.

- **`error`** — the slide will render visibly wrong (a slot inherits the wrong
  weight, a grid row splits, a required slot renders empty). Authors SHOULD
  resolve every error before publishing.
- **`warning`** — the slide will render, but likely not as intended; for
  example, a typo silently selected a fallback (unknown class, unknown finish,
  unresolved map region). Warnings are surfaced but do not block rendering.

- **`info`** *(1.1)* — nothing the author must fix, but something they may not
  expect: a retired name still accepted, a code line whose end is cut off, text
  that may clip under a bare `scale-*` class.
- **`suggestion`** *(1.1)* — advice. The slide renders whole and as intended;
  the finding says it could read better (a crowded layout, a long heading). A
  tool SHOULD show suggestions apart from errors and warnings, and MUST NOT
  count them as failures.

A rule may emit more than one severity depending on context (§3 lists each
one); the severity on a finding is the one that applies to that finding.

## 3. The rule registry

The rule IDs below are **stable** for LFM 1.x: a tool may rely on them, and
they will not be renamed or repurposed within the major version. New rules are
added in minor versions; a rule is never silently removed (it may be deprecated).

The published namespace convention going forward is `lfm/<rule>`; the bare IDs
below are the canonical identifiers the reference implementation emits, and
`lfm/<rule>` is the equivalent qualified form a host MAY present.

**A rule from outside this registry** carries a prefix naming its owner: `acme/slide-too-long`. An unprefixed ID
is this registry's. **A renamed rule keeps its old ID** as a retired alias, listed with the ID that replaced it, so a
tool that suppresses the old ID keeps working; renaming a rule is a minor version, never a break. Some IDs still
carry a front-matter key's old name (`unknown-mode`, `unknown-lift`, `unknown-corners`, `unknown-headline`): they are
renamed with their keys before Lattice 1.0 (owner, #3531 D2, relayed by the agent-native desk), and from 1.0 on a
rename keeps the old ID as an alias.

**The registry is complete.** Every rule ID the reference implementation can
emit is listed here, and every ID listed here is one it emits.
`test/unit/authoring/diagnostics-registry.test.js` reads the reference
implementation and fails when the code emits an ID the registry does not list,
the registry lists one the code does not emit, or a row's Severity or Autofix
cell disagrees with what the code can produce. So a new rule cannot ship without
a row. (The test reads the code statically; a rule ID set through a variable is
allowed only where the test's allowlist says where it really comes from.) (Version 1.0 listed 13 IDs while the
implementation emitted 178; §7 records the catch-up.)

**Families.** A row whose ID contains `<…>` stands for a family: one ID per
member, generated at run time (for example, `unknown-<axis register>` covers
`unknown-spark` and `unknown-icon`). A tool MUST treat every member as a
distinct, stable ID.

### 3.1 Slide structure and slots

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `unknown-class` | warning | ✓ | A word in a record's `layout` or `class` that is not a known component or modifier, or one that was renamed. Carries a did-you-mean. |
| `agenda-empty` | warning | — | An `agenda` slide with no list, in a deck with fewer than two shown `divider` slides, so the engine has nothing to fill it from and it renders as a heading over an empty slide (`lib/core/agenda-autofill.js`). |
| `agenda-retired-style` | warning | ✓ | An `agenda` slide naming the retired `rail` or `cards` style; it renders as the default contents style. The fix rewrites `rail` to `circles` and removes `cards`. |
| `conflicting-variants` | warning | — | Two tokens on one slide from an axis that takes one value at a time (two variants, two finishes); only one wins. |
| `block-unsupported` | warning | — | An editorial modifier (`insight-*`, `no-note`) on a layout that has nothing for it to act on, or an authored `> …` on a layout that takes no closing beat (the anchors: title, closing, divider, topic). |
| `quote-note` | warning | — | On a `quote`, the second paragraph after the quotation reads as a role line (no sentence-ending mark): it renders as the slide's below-note, not as part of the attribution. |
| `list-modifier-inert` | warning | — | On a list slide, a counter word that does nothing: `lettered`/`roman`/`bullet` without `principles`, or `numbered`, which retired from `list` in W2 (2026-11-19): the `1.` marker numbers the rows in every register, so a `-` list is told to switch to `1.`. |
| `list-depth-unsupported` | warning | — | A list shape the slide's layout was not designed for: a list nested deeper than the levels its manifest's list slots declare (a sublist under an `agenda` section), or a second top-level list after a line of prose with no heading between them (an aside). `content` and `list` are prose layouts and take any list; a list in a blockquote or raw HTML is skipped. Fix: fold it into the line above, or give it its own `content` slide. |
| `card-style-inline-title` | error | ✓ | `- **Title.** body` (or ordered `1. **Title.** body`) on a card-style or ledger layout (agenda, kpi, list-steps, …) — the body inherits the parent `li` bold. Fix: nested `- Title` / `  - body`, keeping the author's marker. |
| `bold-lead` | error / warning | ✓ | A `**bold**` lead on a layout whose item lead is its title, label, term or value (a card, ledger or slot layout, `inventory`, `glossary`, `math matrix`), or a `math theorem` card labeled `> **Theorem.**`. Bold is emphasis, never structure (W3). An error where the render moved: a delimited `- **Title.** body` (the bold run ends in `.` `:` `?` `!` or the rest opens with a separator) now renders as one title, and on a tag or value layout (`decision`, `compare-prose`, `split-compare`, `kpi`, `stats`) `- **A** rest` now tags or values the whole line. A warning where it renders the same: a wholly bold lead, or a bold title followed only by pills or chips. Fix: `- Title` with the rest nested as the first body line, or `> ### Theorem.` for a theorem card. Not reported: a bold word that opens a phrase (`- **Faster** onboarding`), a bold run over a nested body on other layouts, `***bold italic***`, and anything in a code fence or an HTML comment. |
| `ledger-inline-title` | — | — | **Deprecated (2026-11-19), no longer emitted.** It reported the unordered inline-bold shape on a ledger layout and autofixed it to `1. Name` / `   - body`. The list contract (W2) makes the marker irrelevant on those layouts, so the inline bold title is now `card-style-inline-title`, with either marker. |
| `list-steps-inline-body` | warning | ✓ | A `list-steps` step with its title and body on one step line (`1.` or `-`), joined by a dash — the whole line renders as the bold title. Autofixes to `1. Title` / `   - Body` (or `- Title` / `  - Body`, keeping the marker). |
| `chart-list-split-quote` | warning | ✓ | A `>` at the left margin between two items of a chart's list. It ends the list, so every row after it drops out of the chart. On a chart that reads a row's `>` (flowchart, state-chart and the 13 detail charts) the fix indents a one-line quote under the item above, where it becomes that row's description (a quote of several lines gets no machine fix: indent each line by hand); on a list chart that reads no detail under its rows there is no machine fix. |
| `chart-row-quote-unread` | warning | — | A `>` under a row with no mark of its own: a radar series (its marks are its axes) or a quadrant group (its marks are its points). The chart lifts it out, so it is shown nowhere; move it under an axis or a point, where it is that mark's description. |
| `chart-value-malformed` | warning | — | A value in a chart's rows or cells that is shaped like a number but is not one: two signs (`--5`, `(-5)`), an unpaired parenthesis (`(5`, `5)`), or digits that are not one number (`1,2,3`, `1.2.3.4x`). The chart reads it as no value (a point chart draws no mark, a pie wedge or funnel stage reads as zero, a bullet prints it as typed); before, each read as a different number with no warning. Only charts that read numbers check it, so a dotted date on a timeline is not flagged. Which number was meant is the author's call, so there is no machine fix. |
| `chart-row-record-unread` | warning | — | A chart's data row written as one `{…}` record (``- Uptime `{4.2M, target=5.0M}` ``) that the chart cannot draw: the record holds a field the chart cannot draw (none on a native chart, bullet or progress, which read every field; a value no single-backtick span can hold on another), it is followed on its row by a quote the chart does not read or another paragraph (a native chart reads a record only when it ends the row's first line, as old spans must), it follows another code span on the row (`` `1` `{2}` ``), it sits in a later paragraph of its row, or on the line after a heading item (the old spans draw a value there, the record is read only from the row's first line, so it stays a pill), it is a plain number under a row that has a value (stacked-bar's segment under a total: the old form reads it as a segment, the record as a note), or the chart's row schema refuses it and it is not a pill either (`{3, targt=5}`: a typo that used to drop the row from the chart), it sits in a chart list inside a `>` quote (the old spans draw there, a record does not), or a badge before the row's label holds a value too, as a record or a plain number (`` `{1}` North `{40}` ``, `` `1` North `{40}` ``: the chart reads neither; `{1, circle}` reads as a badge). A record in a `>` quote that is a row's description is not checked: neither form draws a row there. A record with an old form draws, because the chart family rewrites it to the spans each chart reads. Scatter and quadrant read a record directly and are not checked; a nested bullet under a row that has a value is detail on a chart that reads it so, and is not checked, except bullet's keyword rows (`Target`, `Plan`, `Floor`, `Band` and the rest of its keywords) written as records, which the bullet reads as a note. There is no machine fix, because the model's codemod writes the record form. |
| `chart-table-unescaped-pipe` | warning | — | A `|` inside a table cell's `{> …}` description that is not written `\|`. A table row splits on every unescaped pipe before the chart reads the cell, so the pipe ends the description early and adds a cell: the row has more cells than its header and every value after the description shifts one column. The fix is `\|` inside the description, or rewording it. A `|` in a list row's `>` description is just text and is not checked. |
| `chart-series-name-inconsistent` | warning | ✓ | A series name spelled two ways across the groups of a nested bar, line, stacked-bar, slope or radar list (`Licenses` under one group, `Licences` under the next). The chart matches series by their text, so the odd spelling draws a second series. The two names differ only in case or spacing, or by one small edit, and never share a group, and the groups show a shared shape (each group holding the odd spelling also holds another series, and each of those appears under the intended spelling's groups; a case or spacing difference needs no such evidence). Only rows the chart draws as a series point (a number last) in the slide's first list count; a note row is never renamed. A difference only in digits (`Q1`, `Q2`), or in a one- or two-letter last word (`Plan A`, `Plan B`, `UK`, `US`), is a different series, because a series missing from a group is a supported shape. The fix rewrites the spelling used under fewer groups to the one used under more (the first group's, on a tie). |
| `chart-description-unread` | warning | ✓ | A `{> prose}` description where the chart does not read one. In a list row it is not read, and written after the row's record it leaves the row with no value (`- North `{40}` `{> grew fast}`` draws no bar); a list row's description is a `>` quote indented under it. On a chart whose rows take a quote the fix moves the prose into that quote; elsewhere, and for a description in a table cell of a chart that does not read one (only heatmap does), the finding has no fix On a heatmap table it also warns on a header description with no column name before it (the whole span is then the column's name), a `{>}` that shares its header cell, a second `{>}` column (dropped), a description in the label column or in the `{>}` column (read as its own text). |
| `statement-ol-bold` | error | — | A `**bold**` span inside an ordered-list statement, which splits the counter-grid row (e.g. `principles`). |
| `split-bodyless-item` | error | ✓ | A right-panel item with no nested body on a split layout — the title won't lift to bold. |
| `slot-contract` | error | — | A slide that misses its layout's slot contract (the component manifest's `slots[*].match`): a required slot is missing or the heading is written at the wrong level (`#` where the layout reads `##`). The slide renders without the part the layout is built on. A list marker is never a finding on a layout that declares a list contract (every one that reads a list, since W2 on 2026-11-19): the engine renders `1.` and `-` as that contract says. |
| `variant-inert` | warning | — | A variant that does nothing as written (the manifest's `variantKinds`): a `source` variant written as a class (`cards-grid numbered`; the numbers come from a `1.` list), or a `requires` variant without the variant it acts beside. |
| `foreign-variant` | warning | — | A word that is another layout's variant, written on a layout that does not declare it (`kpi gallery`). It renders as if the word were absent. |
| `split-missing-headline` | warning | — | An h2-anchored split slide (`split-panel`/`split-compare`) with no `## ` headline — the left panel renders empty. |
| `split-statement-missing-quote` | warning | — | A `split-panel pullquote` with no `> ` blockquote — the pull-quote (the variant's point) renders empty. |
| `split-compare-option-count` | warning | — | `split-compare` without exactly two top-level options — the layout assumes a two-up and highlights the 2nd as preferred. |
| `number-slot-bodyless-item` | warning | — | A `kpi`/`stats` number item with no nested label — the number won't render in display type. |
| `big-number-hero-heading` | warning | — | A `big-number` slide whose number is written as a heading, so the required number slot (the first list item) is empty. |
| `claim-bleed-unsafe` | warning | — | A bleeding claim (a per-slide `claim-*` or the deck-wide `claim:`) on a component that excludes it (a prose-dense or table layout), whose content is cropped at the true edge. |
| `qr-empty-payload` | error | — | A `qr` payload bullet with no value. |
| `qr-missing-payload` | error | — | A `qr` slide with no scannable payload bullet. |
| `qr-duplicate-payload` | error | — | A `qr` slide with more than one payload bullet; it renders only one. |
| `collage-count` | warning | — | A `collage` with fewer than four or more than six photos; past six the tiles are too small to read and the layout falls back to an even grid. |
| `collage-alt` | warning | — | A `collage` photo with no alt text, which is the screen-reader label and the label in the enlarged view. |
| `collage-bg` | warning | — | A `collage` that writes a photo as Marp's retired `![bg](…)`, which draws an ordinary picture; a collage lists inline photos one per bullet. |
| `collage-hint` | warning | — | A trailing hint span after a `collage` photo that is not `hero`, one focal word (`top`, `bottom`, `left`, `right`, `center`) and a ratio such as `3:2`; the whole span is ignored and nothing is drawn for it. |
| `collage-tail` | warning | — | Text after a `collage` photo that is not a clean hint span; a collage draws no per-photo text, and any hint on that line is ignored. |
| `collage-hero-dup` | warning | — | More than one `collage` photo marked `hero`; only the first counts. |
| `track-directive` | warning | — | A record's `track` with `carry` (it runs on to every later slide) where one slide was meant, a `track` on a slide that is not `topic` or on `topic fact`, a track with fewer than two labels (none is drawn), or a track with no current topic. |
| `track-list` | warning | — | A list on a `topic` slide, which shows as plain content; the track is built from the section's headings. |
| `focus-spec` | warning | — | A malformed `_focus` directive; it silently does nothing at render. |
| `focus-style` | warning | — | A `_focusStyle` value that is not `spotlight`, `ring`, `list-fill`, `blur` or `highlight`. |
| `focus-steps` | warning | — | A `_focusSteps` step that is not a valid `_focus` spec (only the first bad step is reported). |
| `focus-with-steps` | warning | — | A slide carries both a static `_focus` and a `_focusSteps` walk; the walk wins and the `_focus` is ignored. |
| `one-stepping-directive` | error | — | A slide's record sets both `build` and `focus-steps` (a deck-wide `build:` counts; `build=none` opts out). A slide takes one stepping setting (engineering/decisions/2026-11-09-steps-as-a-behavior.md §1). |
| `unknown-map-region` | warning | — | A `map` list item whose lead name the basemap can't resolve. Carries a did-you-mean against the basemap vocabulary. |
| `map-highlight-implied` | info | — | A `map highlight` slide whose values are labels (or absent), so the data already fills it by category and the class says nothing. |
| `trail-budget` | warning | — | A word in an `authority-chain trail` column too long for the column, which squeezes the others. |
| `tag-budget` | warning | — | On `decision` and `compare-prose` (not `axis`), a card tag long enough to wrap, or a band label long enough to run past two lines, which grows every tag on the slide and pushes the cards down. |
| `tag-alias` | info | — | `banner-tag`, the old name for `card-tag-band`. |
| `empty-section` | warning | — | A divider straight after another divider, so the section before it holds no slide, its mark on the section rail never lights, and the first rail a reader sees can say `2 / 4`. |
| `label-set-above-body` | warning | — | A label list naming key entries, placed above the chart: there it names the axes instead of relabeling the key, or shows as text if it has more items than the chart has axes. |
| `label-set-unbound` | warning | — | A bracketed label list that relabels nothing: on a component with no key, an entry that is not one of the component's key members, or a key named twice (the last wins). |
| `shell-fence-is-script` | info | — | A `shell` (or similar) fence holding a script; the language only colors terminal prompts, so it renders nearly plain. |
| `web-image` | warning | — | Anything the deck's source loads from another site when it renders: a Markdown image (a slide's placed photo included) or an image in the `header:`/`footer:` (the last of a repeated front-matter key, as the engine reads it); raw HTML (`<img src>`, `srcset`, `<video poster>`, SVG `<image href>`, `<link href>`, a refresh `<meta>`, an SMIL `href`); a `style`, `<style>` or paint `url()`, an `@import`; a style directive (`backgroundImage`, `color`, `backgroundColor` and the other keys the engine writes into a slide's style) in a comment or the front matter; a `<style>` inside `<svg>`; the front matter's `style:`; and an address in a Mermaid diagram. The preview shows a placeholder or leaves it out, and the CLI export leaves it out without `--allow-remote`. Each finding carries the exact `address`. An address at the site's own origin, which the Studio allows, is still reported: lint cannot know the site. |
| `web-request` | warning | — | An attribute that sends a request to another site when the reader clicks or submits: `ping`, `action`, `formaction`, `attributionsrc`. The preview removes it. |
| `stripped-markup` | warning | — | Raw HTML the preview and the HTML export strip because it runs or embeds something: `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<input>`, `<base>`, an `on…=` handler, a `javascript:` address, `srcdoc`, a `style` holding script. A `<script src>` naming one of Lattice's own vendored builds is not reported (the documented way to draw diagrams in a Marp preview outside Lattice). |
| `style-ends-early` | warning | — | A front-matter `style:` holding `</style`, which would end the export's stylesheet early: the export neutralizes it, so the CSS after it is lost. |
| `markup-unsure` | warning | — | Raw HTML a browser may build differently from how the preview's reader reads it (an unclosed comment, HTML inside `<svg>` or `<math>`, a `<select>`, a `<noscript>`): the preview asks the browser's own parser there. |
| `code-record` | warning | — | An `@code{…}` record above a fence that does not read: an unknown word, a bad line range, a width out of range. The render ignores what it cannot read. |
| `code-record-orphan` | warning | — | An `@code{…}` record line with no fence after it, so it configures nothing and renders as inline code. |
| `code-line-range` | warning | — | A line reference past the end of its code block: `focus=` or `mark=` in a record, or a record's `focus=line …` against the slide's first fence. It marks nothing. Not checked on a formatted block, whose lines the formatter decides. |
| `code-format-unsupported` | warning | — | A block whose own `@code{…}` record asks for `format` in a language no formatter reads; it keeps its text. |

### 3.2 Fit and capacity

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `capacity-overflow` | warning | — | More elements than the layout's capacity, on a wide (16:9) deck or under `fit: report`, where nothing splits the slide; the extra ones may be cut off. (At other sizes the slide splits and nothing is reported.) |
| `capacity-crowd` | suggestion | — | More elements than the layout reads well with; it still renders whole. |
| `venue-prose` | warning / info | — | A component that is one block of prose (a `big-number` caption, a `redline` clause, an `image` paragraph) carries more words than it holds at the deck's venue, so the end is cut off. A warning at a named venue, `info` under a bare `scale-*`. |
| `capacity-scale` | warning / info | — | More elements, longer text, or a longer or wider code block than the layout fits at the deck's type size (a `venue:`, a `scale-*` class, or, on a 16:9 deck with neither, the laptop size itself), so some may be cut off. A warning at a named venue, at the laptop size, or for a code block too long even at laptop size; otherwise `info` under a bare `scale-*`. |
| `spot-scale` | warning / info | — | A `scale-*` or `venue-*` class on some slides only, so type size jumps between slides. |
| `code-line-clipped` | info | — | A code line wider than the pane it renders into, so its end is cut off. |
| `pane-layout` | warning | — | A pane layout that does not lay out as written: set deck-wide or for a run of slides, fewer than two or more than two panes, a ratio that is not a class name, off the 25–75 grid in 5% steps, or more than one ratio, both `columns` and `rows`, a `###` above the title, or a class token, slide layout or modifier a pane cannot use. |
| `pane-title` | suggestion | — | A pill or label above a pane title that joins the title on one line. |
| `pane-insight` | warning | — | More than one Key Insight on a panes slide; they all show together below the panes. |
| `pane-arrange` | suggestion | — | Panes that will render reoriented, or split into one slide per pane, rather than as written. |
| `pane-overflow` | warning | — | A pane with more elements than fit: in its share of the slide as laid out (after a pane title and the slide's eyebrow, subtitle, Key Insight or note take their height), or, when the panes split into one slide per pane, on the slide it becomes. |
| `pane-crowd` | suggestion | — | A pane with more elements than it reads well with. |

### 3.3 Inline notation (pills, sparks, marks, plugin kinds)

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `pill-literal` | warning | — | A span that opens like a pill (`{…}`) but does not parse, so it renders as code. |
| `legend-span` | warning | — | A `@callout{…}` or `@legend{…}` span that does not read, has a callout with no target, reads `{1, lg}` as a styled label, or sits on a slide where no component reads one. |
| `callout-spelling` | info | — | A `@legend{…}` span that pins a mark: a callout written the way it was before callouts had a plugin of their own. It still draws; `@callout{…}` is the spelling now. |
| `legend-off` | info | — | A callout on a slide where the author switched callouts off (`callout: off`, `no-callout`): it is hidden, and its detail still reaches the speaker note. |
| `bare-row-pill` | warning | — | A bare code span where a component used to draw a pill from one (cards, kpi, actors, a register, a roadmap header and the others): it is plain inline code now, and the pills plugin's `{…}` draws the pill. |
| `check-label-code` | warning | — | Inline code in a `verdict-grid` or `pricing` criterion that starts with a check. The label beside the check is plain text, so the span prints as typed (`` [x] `@check{fail}` text `` shows "@check{fail} text"). |
| `spark-literal` | warning | — | A span that opens like a spark (`~{…}`) but does not parse, so it renders as code. |
| `<inline kind>-literal` | warning | — | A family: one ID per plugin inline kind (for example `icon-literal`). A span that opens like the kind but renders as code; the plugin supplies the reason. |
| `unknown-inline-kind` | warning | ✓ | A named span `@name{…}` whose name no kind has: neither the host's, a shipped plugin's, nor a listed plugin's. It renders as code; the autofix takes the nearest kind name when one is close. |
| `video-no-record` | error | — | A `video` slide with no `@video{…}` record, so it draws no clip. The address comes only from the author's own record, never from slide text. |
| `video-not-alone` | warning | — | An `@video{…}` record inside running text. A video is a figure, so only a record on a line of its own is drawn; the span stays code. |
| `video-extra-record` | warning | — | A second lone `@video{…}` record on one `video` slide. The layouts seat one clip, so the extra record is drawn below the first and runs off the slide; move it to a slide of its own. |
| `video-web-poster` | warning | — | A `poster=` on a drawn `@video{…}` record that loads from another site: the figure paints it as a background, which the preview replaces with a placeholder. |
| `image-marp-keyword` | warning | ✓ | A Marp alt-text keyword line (`![bg left](x)`, `![bg](x)`): retired (media note §8 decision 2). The fix writes Markdown's picture, `![title](x)` (the record's shortcut, which the slide places), and moves the placement to the slide: `left` becomes `mirror` on an `image` slide, and on any other slide the slide gains `bleed`. Keywords that were never drawn (a share, the filters) are named and dropped. |
| `image-not-alone` | warning | — | An `@image{…}` record in running text: a picture is a figure, so only a record on a line of its own is drawn, and this one stays code. For a picture inside a sentence, write `![title](src)`. |
| `image-extra-panel` | warning | — | A second photo on a slide that seats one (`image`, `bleed`): a second drawn `@image{…}` record, which becomes a panel over the first; or two or more `![title](src)` pictures on lines of their own and no other photo, so none of them is placed and all stay in the text (the placed-picture rule, `lib/core/placed-picture.mjs`). |
| `image-web-source` | warning | — | A drawn `@image{…}` record whose address loads from another site: the preview shows a placeholder until the reader allows web pictures, and loading it tells that site who opened the deck. |
| `spark-too-big` | warning | ✓ | A spark too tall or too wide for its line; the autofix resizes it. Reported by the Studio from a measured render (`sparkFitFindings`), not by `lintTextWith` or the CLI. |
| `pill-shape-crowded` | warning | — | A shaped pill (`{X, circle}`) holding more than the shape can, so it stretches out of shape. |
| `bracket-list-closed-early` | warning | — | An extra `]` that closes a bracketed list early, so it shows as plain text. |
| `mixed-spelling` | warning | ✓ | A word spelled two ways in one deck's inline notation; the autofix rewrites it to the spelling the deck uses most. |
| `typed-shape-glyph` | warning | — | A typed glyph (`✓`, `→`, `●`) doing the job of a drawn shape (HARD RULE #29); the fix names the modifier or mark that draws it. |
| `uncovered-glyph` | warning | — | A character no font Lattice ships draws (CJK included), so each computer draws it with its own fonts and the PDF changes from machine to machine. |

### 3.4 Front matter: unknown or retired values

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `unknown-finish` | warning | ✓ | A front-matter `finish:` value that isn't a known register — the deck ignores it and draws no backdrop. |
| `unknown-plugin` | warning | ✓ | A name in the front-matter `plugins:` import list that no plugin has — the list only adds, so the deck would silently load nothing for it. |
| `plugin-fence-attributes` | warning | — | Words after a zip plugin's fence name (```` ```gantt title="Q3" ````). A plugin's fence is handed its text only, so they are ignored today and may take on a meaning later. |
| `unknown-drawing` | warning | ✓ | A `drawing:` value the engine does not know; the deck uses `clean`. |
| `unknown-preset` | warning | ✓ | A `preset:` name the engine does not know; no preset applies. |
| `unknown-fit` | warning | — | A `fit:` value the engine does not know; the deck uses `heal`. |
| `unknown-split` | warning | ✓ | A `split:` value the engine does not know; the deck uses `headings`. |
| `unknown-claim` | warning | ✓ | A `claim:` value the engine does not know; the deck uses `framed`. |
| `unknown-stamp-shape` | warning | ✓ | A `stamp-shape:` value the engine does not know; markers use the `tab` shape. |
| `unknown-status-shape` | warning | ✓ | A `status-shape:` value the engine does not know; markers use the `stripe` shape. |
| `unknown-heading-rule` | warning | ✓ | A `heading-rule:` value the engine does not know; headings keep the default underline. |
| `unknown-inline-code` | warning | ✓ | An `inline-code:` value the engine does not know; pills and marks keep rendering. |
| `unknown-font-embedding` | warning | — | A word in the deck's `font-embedding:` line that is not `exact`, `used`, `full` or `system` (alone or with an `-emoji` suffix); the exports ignore it. |
| `key-renamed` | error | ✓ | A deck key renamed with no alias, one row per rename in `KEY_RENAMES` (lib/authoring/lint-core.js): `paginate:` → `pagination:`, `fonts:` → `font-embedding:`, `guards:` → `fit:` (`strict` becomes `trim`; any other value, the default, drops the line), `cover:` → `cover-layout:`, and `logo-finish:`, whose words fold into `logo:` after the file (when `logo:` is set, the fix first adds the words its axes lack, then deletes the old line). The engine reads only the new key. The fix renames the key and keeps the value; when the deck also sets the new key and it decides, it deletes the old line; when the new key is there but decides nothing (empty, a comment, or for `font-embedding:` no tier), there is no fix, because either edit would lose the words. |
| `unknown-images` | warning | — | A word in the deck's `images:` line that is not `optimized`, `original` or a JPEG quality from 1 to 100; the exports ignore it. |
| `unknown-eyebrow` | warning | ✓ | An `eyebrow:` value the engine does not know; eyebrows render as the bare label. |
| `unknown-headline-align` | warning | ✓ | A `headline-align:` value the engine does not know; each layout keeps its own alignment. |
| `unknown-slide-corners` | warning | — | A `slide-corners:` value the engine does not know; corners render square. |
| `unknown-card-lift` | warning | ✓ | A `card-lift:` value the engine does not know; cards render flat. |
| `unknown-venue` | warning | ✓ | A `venue:` value the engine does not know; the deck renders at the designed size. |
| `handheld-chrome-hidden` | info | — | A square, portrait or story deck read in a hand (the phone venue by default, or `venue: phone` / `tablet`) that writes `footer:` or `header:`: a phone page hides that running text, so only chart, code and math pages show it. `venue: laptop` or the deck class `with-footer` / `with-header` keeps it. |
| `typography-style-override` | warning | — | The deck's own `style:` re-points a face or voice token the `typography:` set owns (`--font-display`, `--font-body`, `--eyebrow-*`, `--chart-text-face`, `--chart-figure-face`), so the set's audit no longer covers the deck. |
| `unknown-chart-finish` | warning | ✓ | A `chart-finish:` value the engine does not know (including the retired `off` and `etching`); the deck wears the default finish. Also a second word on an axis already filled. |
| `unknown-color-intensity` | warning | ✓ | A `color-intensity:` value other than `muted` or `vivid`; the deck wears `muted`. |
| `chart-finish-source-needs-tone` | warning | — | A `chart-finish:` source (`ink`, `accent`) under a finish other than `tone`. Only tone draws one hue, so the word changes nothing; write `chart-finish: tone ink`, or drop the word. |
| `unknown-backdrop` | warning | ✓ | A `backdrop:` word that is neither a strength nor a mask, or a second word for an axis already set. |
| `unknown-card-tag` | warning | ✓ | A `card-tag:` word the engine does not know, or a second word for an axis already set. |
| `unknown-<axis register>` | warning | ✓ | A family: one ID per axis register (`unknown-align`, `unknown-spark`, `unknown-cover-layout`, the three spectrum keys `unknown-spectrum`, `unknown-card-spectrum` and `unknown-trim-spectrum`, and one per register a plugin declares, such as `unknown-icon`). An unknown word, or a second word for an axis already set. |
| `unknown-<setting>` | warning | ✓ | A family: one ID per key whose value list the deck-settings table holds (`lib/core/deck-settings.js`, `generic: true`): `unknown-theme`, `unknown-size`, `unknown-motion`, `unknown-motion-style`, `unknown-motion-speed`, `unknown-player-motion`, `unknown-glossary`, `unknown-typography`. A value the key's reader does not accept; the deck uses the default (for `theme:`, the command line refuses it). |
| `unknown-key` | warning | ✓ | A top-level front-matter key that no reader reads and no plugin declares; the deck ignores the whole line. Carries a did-you-mean. |
| `lfm-version` | error | — | The deck's `lfm:` line (LFM 1.0 §2.1). An error when it names a major version this tool does not read, and when it is not a version (`lfm: one`): every reader refuses to render the deck rather than read it as LFM 1.0 (EXTENDING §6). |
| `duplicate-key` | warning | — | A top-level front-matter key written more than once (`key :` counts). The last line wins, as in the engine and in YAML; each earlier line is ignored. A render-target key (`fluid`, `player`, `present`, `read`) is read as a union instead, and the message says so. |
| `unknown-treatment` | warning | ✓ | A `tint-*` or `mark-*` class token that `lib/base/base.treatments.css` does not paint. |
| `treatment-placement` | warning | — | `tint-corner` or `tint-edge` without a placement it accepts (`at-tl` … for a corner, `at-top` … for an edge), so it paints nothing. |
| `thin-card-no-ink` | warning | — | An `image full-bleed` card under 60% opaque with no `image-card-light` or `image-card-dark` on the slide or the deck's `image-card:` line, so the theme's own ink is read against the photo and can vanish. Raise the backing or name an ink; the Studio's Card backing slider picks one from the photo. |
| `image-card-renamed` | error / warning / info | ✓ | An image card's old per-slide class. `card-*` (`card-soft`, `card-o65`, `card-sm`, `card-regular`, `card-float`) and `ink-light` / `ink-dark` are an error on any slide; `band` is an error on any `image` slide, and `at-*` is one on an `image` slide with no `tint-corner` or `tint-edge` (the slide's own or the deck's `class:`). Each names its `image-card-<word>` class, and the fix rewrites it. Beside a tint, `at-*` still places the tint but no longer moves the card: a warning on a `full-bleed` or `statement` slide, info on one that names no composition, whose fix adds the card's word next to it (`at-tr image-card-top-right`); with two `at-*` words the finding carries no fix, because the stylesheet, not the author, picked the card's corner. `compact` on an `image` slide without `image-card-compact` still tightens the slide's spacing but no longer the card: a warning on a slide that names `full-bleed` or `statement`, info on one that names no composition (the engine picks it from the photo, which lint cannot see), and nothing on `clean`, `split` or `gallery`, which have no card. The fix adds `image-card-compact` so the slide renders as before. |
| `unknown-color-mode` | warning | ✓ | A `color-mode:` value the engine does not know; the deck uses the theme's default colors. |
| `unknown-delivery` | warning | ✓ | A `delivery:` value the engine does not know; the deck uses `restrained`. |
| `unknown-pace` | warning | ✓ | A `pace:` value the engine does not know; playback uses each viewer's own setting. |
| `unknown-debug-facet` | warning | — | A word in a front-matter `debug:` value or a record's `debug` field that the engine does not know; the overlay falls back to on-hover. |
| `deck-wide-component` | warning | — | A component named in the deck-wide `class:` register (every slide would become it), or a class `color-mode:` overrides. Ignored. |
| `bad-render-target-value` | warning | — | A render-target setting that is neither on nor off; the export treats it as off. |
| `nested-render-target-key` | warning | — | An indented render-target key that the export still reads as the deck setting. |
| `marks-split` | error | ✓ | The old `marks:` key, which split into `chart-finish:` (finish and tone's source) and `color-intensity:` (muted, vivid); the engine reads neither from it. The fix writes the new lines in its place, leaving out an intensity the deck already sets with `color-intensity:`. A deck that also sets the old `chart-finish:` rendered `marks:` before the split, so the fix first deletes that line and then splits `marks:`. A `marks:` written as a YAML block list has no fix. Also an intensity word under `chart-finish:` (the spelling before #2887), which sets nothing; the fix moves it to `color-intensity:`, or drops it when that key already decides. An old `marks-*` or `chart-finish-muted` / `-vivid` slide class is an `unknown-class` error whose fix writes the new class. |
| `retired-backdrop-key` | warning | — | The retired multi-line `backdrop:` block, which is no longer read. |
| `retired-spectrum-key` | error | ✓ | `spectrum-edge:`, `spectrum-card:`, `spectrum-card-edge:`, `spectrum-trim:` or `spectrum: on`, which no longer render (LFM-1.0 §4.2). The fix moves each word onto `spectrum:`, `card-spectrum:` or `trim-spectrum:` (`auto` and the trim's `on`, which copied the slide edge, become the style the deck was showing; the trim's `off` / `restrained` become `quiet` / `mono`) and deletes the old keys. |
| `retired-logo-key` | warning | ✓ | `logo-style:`, `logo-on:`, `logo-x:`, `logo-y:` or `logo-scale:`, which no longer render. The fix folds them into the `logo:` line after the file (`title`, a size word, the nearest of six placements, `brand plate`) and deletes them. |
| `unknown-logo` | warning | ✓ | A `logo:` line reads its axis words at its two ends and the file between them. The rule flags a short last file part with no extension, which is usually a misspelled word the engine reads into the file name; a capitalized word at an end, which is usually part of a file name (`Brand Mark.svg`); or two words on one axis. A `data:` URI is never flagged. The fix offers the nearest word when one is close. |
| `retired-form-key` | warning | — | `form: off`, which no longer works; slides now show the title band and progress bar. |
| `retired-form-token` | warning | — | The retired `no-form` class token. |
| `retired-token` | error | ✓ | A token THEME 1.0 renamed (crosswalk `PAIRS_1_0`, the print band included), declared or read in a deck's CSS (the front matter's `style:`, a `<style>` body, a `style` attribute) or in a theme file; the old name paints nothing. The fix writes the new name. Only CSS is read, through the CSS tokenizer: prose, backticks, comments, strings and fenced code are never reported or rewritten, and an older Lattice name (`--dark-bg`) is left alone as the author's own token. `lattice lint --fix theme.css` runs this rule, `dropped-token` and `on-mark-split` alone on a theme file. |
| `dropped-token` | warning | — | A token THEME 1.0 dropped with no successor (`--bg-warm-mid`, the `--scheme-dark-*` inputs, the old `--seq-50`…`--seq-900` stops and their poles, the heatmap's `--heatmap-stepN` pairs; crosswalk `DROPPED_1_0`), declared or read in a deck's CSS or a theme file. The engine no longer sets it, so a read paints nothing unless the CSS declares it; there is nothing to rename it to. |
| `on-mark-split` | warning | ✓ | A `--on-mark` declaration in a theme or deck that declares `--on-cat` nowhere. Since THEME 1.0 `--on-mark` inks the status solids and `--on-cat` the category solids, so setting `--on-mark` alone no longer moves the category ink. The fix declares `--on-cat` beside it at the same value; a file that declares `--on-cat` anywhere is never reported or changed. |
| `autosplit-retired` | error / suggestion | — | `autosplit:`, which no longer controls splitting. An error for `off` at a size that splits anyway; otherwise a suggestion (the line is stale). |
| `asset-missing` | warning | — | An `asset:<name>` picture reference that names no file in `assets/` beside the deck (or whose file is a symlink out of the deck folder), so the CLI draws the missing-picture stand-in. Checked by `tools/lint-deck.js`, which has the file system; the linter core does not. |
| `pagination-unsupported-value` | suggestion | — | `pagination: skip` or `pagination: hold` in front matter, Marp values Lattice treats as `false`. |
| `pagination-comment-retired` | warning | ✓ | A `paginate:` or `pagination:` slide comment (with or without `_`), which does nothing: front matter, the `no-pagination` / `with-pagination` classes and the component manifest set page numbers. Autofixable only where deleting it changes nothing. |
| `stray-overflow-marker` | warning | — | `overflow-marker:` in the deck; it is an export setting, so the line does nothing. |
| `stray-export-settings` | warning | — | An export-settings block copied in from another export. |

### 3.5 Narration and speaker notes

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `note-key-retired` | error / warning | — | An old note key, which the engine no longer reads, so the line reaches nothing: a `say:` or `caption:` comment (now `@say`), a `describe:` comment (now `@alt`), a `reader:` comment (now `@handout`), or a front-matter `say:` / `captions:` map (each line now `@say` on its slide), all errors; a lowercase `note:` comment (now `@note`) is a warning, because it is also how an author opens a comment to themselves. `lattice migrate notes` rewrites a deck. |
| `note-malformed` | error / warning | — | A comment that almost is a note (LFM-1.0 §2.4): `@Say{…}` (the names are lowercase), braces that never close, or text after the closing brace, each an error; an `@word{…}` whose word is not one of the four notes, a warning. |
| `plain-comment-notes` | info | ✓ | A deck with no named note and two or more plain comments: the shape of an LFM 1.x deck whose plain comments were its speaker notes, which now exports with none. The fix runs the notes migration over the whole deck (`lattice migrate notes`), turning each plain comment into `@note`. |
| `lexicon-single-letter-key` | — | — | **Deprecated (2026-11-16), no longer emitted.** It warned that a single-letter/digit `lexicon:` key (`e:`, `2:`) was substituted inside every other word. A letter or digit key in `terms:` now applies only to the whole word, so the hazard is gone. |
| `terms-key-renamed` | error | ✓ | An `acronyms:` or `lexicon:` block, the two retired names for `terms:`, which the engine no longer reads. The fix moves the entries under `terms:` (joining the deck's `terms:` block when it has one) and writes each plain `acronyms:` value as `{ expansion: … }`. It is refused where the move would change what the deck says: a term `terms:` already sets, an entry the old reader skipped, or an old key written inline or twice. |
| `terms-entry-ignored` | warning | — | A `terms:` line the reader skips, so the term is never spoken as written: an unknown field (`pronunciation:`, `say:`; the fields are `pronounce`, `expansion` and `definition`), a list item (`- Yearn: yurn`), an entry with no value, or a line indented under no term. The message names the field that was probably meant. |
| `greeting-hardcoded-period` | warning | — | A greeting that names a time of day; `{greeting}` adapts to the listener's clock. |
| `greeting-not-english` | warning | — | `{greeting}` (always English) in a deck whose `lang:` is not English. |
| `unknown-bookend-placeholder` | warning | — | A `{placeholder}` in a greeting or closing that the voice would read aloud as written. |
| `unterminated-comment` | error | — | A `<!--` that is never closed: everything after it disappears, and its text ships inside any export that carries the source. |
| `author-script-defers` | warning | — | A `<script>` that runs later; PDF, PPTX and PNG exports capture before it runs. |

### 3.6 Charts: gantt, journey and quadrant

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `gantt-retired-delimiter` | error | ✓ | A gantt span using a retired delimiter; the only delimiter is `..`. Autofixes. |
| `gantt-bad-span` | error | — | A gantt span whose sides are not dates, quarters or months. |
| `gantt-unknown-token` | warning | — | A gantt token that is not a span, a status, `after=` or `milestone`. |
| `gantt-mixed-time` | warning | — | A gantt mixing dates with quarters or months. |
| `gantt-dangling-after` | error | — | A gantt `after=` naming no task on the slide. |
| `gantt-inverted-dependency` | warning | — | A gantt task that starts before the task it depends on. |
| `journey-actor-shortcut` | warning | ✓ | A journey actor in the retired `@sales` shortcut, which renders as code and drops the actor. Autofixes to `{who=sales}`. |
| `ep-curve-duplicate` | warning | — | An EP curve point whose return period is already in its curve; the chart keeps the first. |
| `ep-curve-point` | warning | — | An EP curve record the chart cannot read as `{return period, loss}`, such as one with a thousands separator; the point is left out. |
| `ep-curve-too-many` | warning | — | An EP curve slide with more than four curves; the chart draws the first four. |
| `histogram-bands-join` | warning | — | Neighboring histogram bands that leave a gap or overlap. |
| `histogram-dash-range` | warning | — | A histogram band written with a dash instead of `..`; the row is left out. |
| `histogram-log-zero` | warning | — | `log` on a histogram axis whose domain reaches zero; the chart draws a linear axis. |
| `histogram-negative` | warning | — | A histogram value below zero; the band draws with no height. |
| `quadrant-axis-part` | warning | — | A quadrant axis list with the wrong number of members, or a member part the chart ignores. |
| `quadrant-retired-axis` | error | ✓ | The retired quadrant axis format. Autofixes to the bracketed list. |

### 3.7 Charts: flowchart and state chart

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `flowchart-list-split` | warning | — | A numbered list past 9 whose sub-items are not indented far enough, so later items drop from the chart. |
| `state-chart-v1-transition` | warning | — | The retired v1 state-chart transition or self-loop form. |
| `state-chart-v1-tint` | warning | — | The retired v1 `:::token` tint, which is read as part of the name. |
| `flowchart-duplicate-id` | error | — | An `#id` already used by another shape. |
| `flowchart-conflicting-style` | error | — | A shape styled twice with different values. |
| `flowchart-unknown-modifier` | warning | — | A span that is not a style; it is ignored, or read as part of the shape's name. |
| `flowchart-orphan-connection` | error | — | A connection row with no shape above it. |
| `flowchart-nested-under-connection` | error | — | A row nested under a connection, which is neither a member nor a connection. |
| `flowchart-row-too-long` | error | — | A row that holds more than 65,536 arrows, escapes or heads in one run of text; it and the rows nested under it are left out. |
| `flowchart-empty-name` | error | — | A row with no usable shape name. |
| `flowchart-two-groups` | error | — | A shape placed in two groups. |
| `flowchart-line-word-on-shape` | error | — | A line style written after a shape rather than a connection target. |
| `flowchart-shape-word-on-line` | error | — | A shape id or style written after a connection. |
| `flowchart-missing-target` | error | — | An arrow with no target. |
| `flowchart-mermaid-arrow` | info | — | A Mermaid-style arrow, read as the house form. |
| `flowchart-comparison-arrow` | warning | — | A comparison (`<=`) that reads as a connection to a shape. |
| `flowchart-near-duplicate` | warning | — | A new shape whose name is one or two letters from an existing one. |
| `flowchart-group-self-edge` | error | — | A group connected to itself or to its own member. |
| `flowchart-icon-on-group` | warning | — | An icon on a group, whose title draws none. |
| `flowchart-unknown-icon` | warning | — | An icon name the icon set does not have; the shape shows its text alone. |
| `flowchart-icon-only-without-icon` | warning | — | `icon-only` on a shape that names no icon. |
| `flowchart-key-shape` | warning | — | A key line that is not a key set. |
| `flowchart-key-unbound` | warning | — | A key entry naming a word the chart does not use. |

### 3.8 Charts: hub-spoke

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `hub-spoke-empty` | warning | — | A hub with no satellites; nothing is drawn. |
| `hub-spoke-extra-hub` | warning | — | A second top-level item; hub-spoke draws one hub. |
| `hub-spoke-hub-status` | warning | — | A status on the hub, which is not drawn. |
| `hub-spoke-too-few` | warning | — | One satellite, which reads as a caption, not a structure. |
| `hub-spoke-too-many` | warning | — | More satellites than are drawn; the rest are dropped. |
| `hub-spoke-tiered-branches` | warning | — | More branches than `tiered` draws. |
| `hub-spoke-tiered-leaves` | warning | — | More leaves than `tiered` draws. |
| `hub-spoke-tiered-channel` | warning | — | `sized` or `flow-*` on a `tiered` figure, which prints values but does not scale them. |
| `hub-spoke-two-flows` | warning | — | More than one `flow-*` class; only one applies. |
| `hub-spoke-two-channels` | warning | — | `sized` and `flow-*` together; connector weight wins. |
| `hub-spoke-extra-value` | warning | — | A second value pill on a satellite; it is dropped. |
| `hub-spoke-numeric-group` | warning | — | A group pill that looks like a figure but is not a readable value. |
| `hub-spoke-extra-status` | warning | — | A second status on a satellite; one is drawn. |
| `hub-spoke-extra-group` | warning | — | A second group on a satellite. |
| `hub-spoke-unknown-icon` | warning | — | An icon name the icon set does not have. |
| `hub-spoke-icon-only-without-icon` | warning | — | `icon-only` on an item that names no icon. |
| `hub-spoke-icon-only-empty-name` | warning | — | An icon-only item with no name for a screen reader. |
| `hub-spoke-bad-record` | warning | — | A record that is not an icon record; it is dropped. |
| `hub-spoke-inline-kind` | warning | — | A mark, spark or icon kind on a hub-spoke row, which draws nothing there. |
| `hub-spoke-extra-record` | warning | — | A second icon record on an item. |
| `hub-spoke-status-group` | warning | — | Every satellite carrying a status, which most likely meant groups, or a status word on one satellite where the others carry groups. |
| `hub-spoke-too-many-groups` | warning | — | More groups than the hue cap; satellites stay neutral and no key is drawn. |
| `hub-spoke-missing-value` | warning | — | Some satellites with a value and some without, or a scaling modifier with no values. |
| `hub-spoke-nonpositive-value` | warning | — | A zero or negative value, which no area or weight can show; scaling is off. |
| `hub-spoke-mixed-units` | warning | — | Satellite values in different units; scaling is off. |
| `hub-spoke-sized-many` | warning | — | `sized` across more satellites than the eye can rank; sizing is off. |
| `hub-spoke-sized-floor` | warning | — | Several satellites too small to draw to scale, so their areas no longer compare. |
| `hub-spoke-flow-step` | warning | — | Two values within a few percent that draw a weight step apart. |
| `hub-spoke-sum` | warning | — | Satellites that add up to more than the hub. |
| `hub-spoke-hub-overflow` | error | — | Hub text that does not fit the hub at the smallest type. |
| `hub-spoke-crowded` | warning | — | A figure outside the envelope the layout is certified for (names, pills or spokes past their limits). |

### 3.9 The review tier

These come from `reviewText` in `lib/authoring/review-core.js`, which `lint:deck` runs by default on named files (skipped under `--all` or `--no-review`) and the Studio shows in its review panel. They judge how well a slide communicates, not whether it renders, so every one is a `suggestion`.

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `label-title` | suggestion | — | A heading that is a category label, not the takeaway. |
| `chart-no-takeaway` | suggestion | — | A data slide whose heading names the topic, not the "so what". |
| `wall-of-text` | suggestion | — | A slide past the deck profile's word or bullet budget. |
| `long-heading` | suggestion | — | A heading past its word budget. |
| `divider-numbered-heading` | suggestion | — | A numbered divider heading long enough to run off the frame. |
| `density-overflow` | suggestion | — | An element run well past its word budget. |
| `density-crowd` | suggestion | — | An element crowding its word budget. |
| `verbose-<chrome slot>` | suggestion | — | A family: one ID per chrome slot whose name is one word (`verbose-eyebrow`, `verbose-subtitle`). The slot is past its word budget. |
| `verbose-key-insight` | suggestion | — | The Key Insight past its word budget (the `verbose-*` family's member with a two-word slot name). |
| `pill-not-a-checkbox` | suggestion | — | `{x}` written as a checkbox; braces make a pill, brackets make a mark. |
| `stub-slide` | suggestion | — | A heading with no body. |
| `metric-no-referent` | suggestion | — | A hero number with nothing to compare it to. |
| `image-no-alt` | suggestion | — | An image with empty alt text. |
| `possessive-stacking` | suggestion | — | Stacked possessives that stumble read aloud. |
| `title-incomplete` | suggestion | — | A title slide with placeholder text, or no subtitle. |
| `duplicate-heading` | suggestion | — | A heading that repeats an earlier slide's. |
| `monotone-openings` | suggestion | — | Many headings that open the same way. |
| `no-ask` | suggestion | — | A deck of four or more content slides with no ask or recommendation. |
| `agenda-missing` | suggestion | — | A long deck with no agenda. |
| `length-vs-time` | suggestion | — | More slides than the stated talk length allows. |

### 3.10 The CLI's narration discovery pass

Emitted by `tools/lint-deck.js` itself (`--discover`), not by `lint-core`, because they need the narration normalizer.

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `narration-acronyms` | suggestion | — | All-caps tokens that narration will read letter by letter. A plural is reported as its singular (`IRBs` as `IRB`), the key one entry covers. |
| `narration-acronym-ambiguous` | suggestion | — | An all-caps token with more than one known meaning (`AP`: accounts payable, Advanced Placement, Associated Press). The built-in dictionary never expands one; the message names the meanings, and the deck's `terms:` entry says which it means. |
| `narration-passthrough` | suggestion | — | Slash, ratio and identifier tokens that narration will read as glyphs. |

### 3.11 Slide metadata comments

A **record comment** opens with `@meta{` (`<!-- @meta{layout=content} -->`), or `{` in the retired bare spelling. These rules report a
record in a position no reader will take it from, and the old directive form the record replaces
(`engineering/decisions/2026-10-17-meta-record.md` §5.3, §5.5). A record inside a code fence is
literal text and is never reported.

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `meta-opener-bare` | error | ✓ | A bare record (`<!-- {layout=cards} -->`), or a bare `<!--` with the record on the next line: a plain comment that sets nothing. The fix (on the one-line form) writes `@meta` before the `{` with the rest of the deck's migration. |
| `meta-not-own-line` | error | — | A record inside a list item or blockquote. |
| `meta-in-html-block` | error | — | A record directly under an HTML line with no blank line between, so both become one HTML block. |
| `meta-block-in-container` | error | — | A multi-line record holding a blank line inside a list or blockquote, where the comment ends early. |
| `meta-class-overridden` | warning | — | Two `@meta` records on one slide each set the slide's class (a record's `layout`, `class` or register field); the last wins, so the earlier one's words are dropped. An old `_class:` comment sets nothing and is never counted; `legacy-directive-comment` names it. |
| `meta-record` | error | ✓ | A record the engine reads but cannot apply in full: an unknown field, a value outside its register, braces or a quote that never close, a deck-only key, a repeated field, a note field (`note=`, `say=`, `describe=`, `reader=`: a note is its own comment, LFM-1.0 §2.4). The finding's token names the door's code (`meta-unknown-key`, `meta-field-value`, `meta-note-field`, `unterminated-record`, …). A field a key rename retired (`@meta{headline=left}`) is fixed to its new name (`@meta{headline-align=left}`) when the record is the whole line. |
| `legacy-directive-comment` | error | ✓ | An old setting comment (`<!-- _class: x -->`, a pane marker such as `<!-- _pane: bar -->` or `<!-- panes: 60/40 -->`, the bare marker `<!-- stress-slide -->`), on every deck. The engine reads none of them, so the slide renders its default. The fix rewrites every old comment in the deck as a `<!-- @meta{…} -->` record, the same text `lattice migrate meta` writes. |

> **Autofix is per-finding, not per-rule.** The ✓ marks rules that *can* offer a
> deterministic autofix; whether a given finding carries one depends on its
> source line. `card-style-inline-title` and
> `split-bodyless-item` autofix the bold inline shape (`- **Title.** body`); the
> gantt span rule `gantt-retired-delimiter` autofixes the retired delimiter to
> `..`; `quadrant-retired-axis` rewrites the old axis format; `spark-too-big`
> resizes the spark; `mixed-spelling` rewrites to the deck's majority spelling.
> A rule with a did-you-mean (`unknown-class`, `unknown-plugin` and the
> `unknown-*` rules marked ✓; not `unknown-fit`, `unknown-slide-corners` or
> `unknown-debug-facet`) autofixes only when a valid name is close enough to
> suggest, and never for a second word on an axis already set; the finding then
> carries `replace: { from, to }`. `unknown-map-region` names its did-you-mean in
> the message only. A bare-title or
> otherwise ambiguous finding emits `autofixable: false` and relies on the
> `fix` guidance (§4).

The machine-readable companion to this table is the per-component grammar in
[`dist/docs/grammar.json`](../dist/docs/grammar.json), which records, per
component, the slot/shape contract these rules enforce.

## 4. Machine-applicable fixes

When `autofixable` is `true`, exactly one correct rewrite exists, so a tool MAY
apply it without prompting the author. The reference implementation exposes:

- `autofixNestedTitle(line)` — converts the **unordered** inline shape
  `- **Title.** body` → `- Title` / `  - body` (card-style and split rules). It
  returns `null` for shapes that are not uniquely fixable (a bare title, an
  ambiguous non-bold split), which emit `autofixable: false`.
- `autofixOrderedNestedTitle(line)` — the ledger variant: `- **Title.** body` →
  `1. Title` / `   - body` (Markdown auto-numbers, so the literal `1.` is fine).
- `autofixGanttDelimiter(line)` — swaps a retired gantt span delimiter
  (`→` / `–` / `—` / `->`) for `..`, only inside the line's inline-code spans.
- `applyFix(source, finding)` — applies an autofixable finding to the document,
  scoped to the finding's slide so an identical line elsewhere is untouched. The
  rewrite is computed from the located source line, so its indentation is kept.
- `fixAllDetailed(source, vocab)` — applies every autofixable finding through
  Squadra's fix driver, which batches non-overlapping fixes, re-lints between
  passes and refuses a fix that would change the slide count, edit a code fence
  or leave its finding in place. Returns `{ text, applied, skipped, passes }`;
  each `skipped` entry names the rule, slide and reason. Backs the Studio's
  "Fix all issues", which reports the refusals, and an editor command.
- `applyAllFixes(source, vocab)` — `fixAllDetailed(source, vocab).text`.

A conformant L2 tool MAY implement its own fixer; it MUST NOT mark a finding
`autofixable` unless the rewrite is deterministic and unique.

**A fix is idempotent.** Linting the output of an autofixable fix MUST produce no further finding of that rule at that
place, so a tool may apply fixes until none remain and stop. (The reference fix driver refuses a fix that leaves its
own finding in place.)

## 5. Producing diagnostics

The reference engine is `lintTextWith(source, vocab)` in `lint-core.js`:

- **Pure** — no `fs`, no network, no model call. Every finding (including
  did-you-mean) is computed deterministically. This is deliberate: diagnostics
  must be reproducible and runnable in a browser, a CI gate, and an editor
  alike.
- **Vocabulary-injected** — the set of valid names/modifiers/map-regions/finish
  names is passed in, built from the component manifests
  (`lib/authoring/lint.js` on Node; a build-time precomputed vocab in the
  browser). The same manifests generate `grammar.json`, so diagnostics and the
  published grammar can never disagree.

## 6. Non-goals / future work

- **A Language Server.** This protocol is its foundation — a server wraps
  `lintTextWith` + `applyFix` behind LSP `textDocument/publishDiagnostics` and
  `textDocument/codeAction`. Not built here.
- **Character-precise `range`s.** 1.0 locates by slide + line (with `col` and `span` where known); ranges are a
  forward-compatible addition (§1).
- **Cross-document / deck-level findings** beyond front matter (e.g. duplicate
  slide IDs, asset existence). Out of scope for 1.x.
- **Outcome per check.** 1.0 reports failures as findings and what was not checked as `coverage`; a per-rule
  pass record is a 1.x addition.

## 7. Change log

- **1.0 (2026-11-27, draft for ratification at Lattice 1.0).** Renumbered 1.0 to ship beside LFM 1.0 (owner,
  2026-11-27). §1 makes `classToken`, `line` and `fix` optional, as the review tier and the CLI's discovery pass
  already emitted them, and specifies the fields the reference implementation already emitted (`replace`,
  `didYouMean`, `col`, `span`, `chunkLine`, `shapeChange`, `file`), plus `replacement` on a renamed key. §1.1 adds the
  report (`version`, `scope`, `coverage`), so silence is clean only for what was checked. §3 adds prefixed rule IDs and
  retired aliases. Front-matter findings all report `slide: 0` (`autosplit-retired`, `note-key-retired` and
  `pagination-unsupported-value` reported `slide: 1`). The `lfm-version` rule joins §3.4. Shared schema:
  `spec/diagnostics.schema.json`. Design record: `engineering/decisions/2026-11-27-specs-1-0.md` §7.2.
- **Unreleased.** §3.4 adds `image-card-renamed`, the image card's old per-slide classes
  (`engineering/decisions/2026-11-21-plain-english-key-renames.md` D2). §3.4 adds `key-renamed`,
  one rule over a table of renamed deck keys (`paginate:` → `pagination:` first); `fonts-renamed`
  and `guards-renamed` become two of its rows, both errors with a fix. `paginate-unsupported-value`
  and `paginate-comment-retired` are now `pagination-unsupported-value` and `pagination-comment-retired`.
  §3.1 adds `agenda-empty` and `agenda-retired-style`
  (`engineering/decisions/2026-11-08-agenda-styles-and-autofill.md`).
  §3.11 adds five rules for slide-metadata comments: `meta-opener-bare`,
  `meta-not-own-line`, `meta-in-html-block`, `meta-block-in-container` and
  `legacy-directive-comment` (off by default). It then adds `meta-record`, the door's own
  findings on a record it reads, and `meta-class-overridden`. Then `legacy-directive-comment`
  turns on for every deck with a whole-deck autofix (record note §15). `@meta` is the one record
  spelling. At the cut (slice E) `legacy-directive-comment` becomes an error and also names the old pane markers and
  the bare marker, `meta-opener-bare` names the bare record with its fix, and `pane-syntax` is retired (the old pane
  syntax is a `legacy-directive-comment`).
- **1.1 (2026-10-08).** The registry catches up with the reference
  implementation: 13 rows became 181: all 178 literal rule IDs plus three families, grouped by
  what they check (§3), and a test now pins the registry to the code. Two
  severities join `error` and `warning`: `info` and `suggestion` (§2). Rows for
  rules with a did-you-mean (`unknown-class`, `unknown-plugin` and most
  `unknown-*` front-matter rules) now mark autofix ✓, because the reference
  implementation offers the rewrite; the test checks each row's Severity and
  Autofix against the code. No rule ID was renamed or removed. The spec gains an owner. `focus-spec`, `focus-style`, `focus-steps` and `track-directive` now run on every slide, a slide with no class included. Source:
  `engineering/decisions/2026-10-08-spec-audit.md` §4.1.
- **1.0 (2026-06-13).** First draft: the finding shape, two severities, and a
  registry of 13 rules.
