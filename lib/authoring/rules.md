# Feybon's lint rules

Every rule Feybon's linter can report: its ID, the severities it carries, whether it can fix what it finds, and what
it catches. The finding format, severities and fix rules are the Diagnostic Protocol's
(`spec/diagnostics.md`); the rules themselves belong to the linter, so they live here, beside its code, and change
with it.

**Adding a rule.** Every rule ID that `lint-core`, `review-core`, the flowchart or hub-spoke kernels, a plugin's lint
role or `tools/lint-deck.js` can emit has one row here. `test/unit/authoring/diagnostics-registry.test.js` fails until
a new ID has its row (its severities, whether it can autofix, and what it catches), when a row names an ID the code no
longer emits, and when a row's Severity or Autofix cell disagrees with the code. An ID made at run time
(`` `unknown-${key}` ``) gets one `<…>` family row. A published ID keeps its meaning (`spec/diagnostics.md` §3).

**Autofix is per finding.** ✓ marks a rule that *can* offer a fix; whether a finding carries one depends on its
source line. `card-style-inline-title` and `split-bodyless-item` fix the bold inline shape (`- **Title.** body`);
`spark-too-big` resizes the spark; `mixed-spelling` rewrites to the deck's majority spelling. A rule with a
did-you-mean (`unknown-class`, `unknown-plugin` and the `unknown-*` rules marked ✓; not `unknown-fit`,
`unknown-slide-corners` or `unknown-debug-facet`) fixes only when a valid name is close enough to suggest, and never
for a second word on an axis already set; the finding then carries `replace: { from, to }`. `unknown-map-region` names
its did-you-mean in the message only. A bare-title or otherwise ambiguous finding carries no fix and relies on its
`fix` guidance.

## Rules

### Slide structure and slots

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `unknown-class` | warning | ✓ | A word in a record's `layout` or `class` that is not a known layout or modifier. Carries a did-you-mean. |
| `agenda-empty` | warning | — | An `agenda` slide with no list, in a deck with fewer than two shown `divider` slides, so a renderer has nothing to fill it from and it renders as a heading over an empty slide. |
| `conflicting-variants` | warning | — | Two tokens on one slide from an axis that takes one value at a time (two variants, two finishes); only one wins. |
| `block-unsupported` | warning | — | An editorial modifier (`insight-*`, `no-note`) on a layout that has nothing for it to act on, or an authored `> …` on a layout that takes no closing beat (the anchors: title, closing, divider, topic). |
| `quote-note` | warning | — | On a `quote`, the second paragraph after the quotation reads as a role line (no sentence-ending mark): it renders as the slide's below-note, not as part of the attribution. |
| `list-modifier-inert` | warning | — | On a list slide, `numbered`, which numbers nothing: only `principles` counts, whatever the marker, so the fix is `list principles`. `lettered`/`roman`/`bullet` without `principles` is `variant-inert`'s (list.manifest.json `variantKinds`). |
| `list-depth-unsupported` | warning | — | A list shape the slide's layout was not designed for: a list nested deeper than the levels its manifest's list slots declare (a sublist under an `agenda` section), or a second top-level list after a line of prose with no heading between them (an aside). `content` is a prose layout and takes any list, and `list` reads two levels (an item and its gloss); a list in a blockquote or raw HTML is skipped. Fix: fold it into the line above, or give it its own `content` slide. |
| `card-style-inline-title` | error | ✓ | `- **Title.** body` (or ordered `1. **Title.** body`) on a card-style or ledger layout (agenda, kpi, list-steps, …) — the body inherits the parent `li` bold. Fix: nested `- Title` / `  - body`, keeping the author's marker. |
| `bold-lead` | error / warning | ✓ | A `**bold**` lead on a layout whose item lead is its title, label, term or value (a card, ledger or slot layout, `inventory`, `glossary`, `math matrix`), or a `math theorem` card labeled `> **Theorem.**`. Bold is emphasis, never structure. An error where the render moved: a delimited `- **Title.** body` (the bold run ends in `.` `:` `?` `!` or the rest opens with a separator) now renders as one title, and on a tag or value layout (`decision`, `compare-prose`, `split-compare`, `kpi`, `stats`) `- **A** rest` now tags or values the whole line. A warning where it renders the same: a wholly bold lead, or a bold title followed only by pills or chips. Fix: `- Title` with the rest nested as the first body line, or `> ### Theorem.` for a theorem card. Not reported: a bold word that opens a phrase (`- **Faster** onboarding`), a bold run over a nested body on other layouts, `***bold italic***`, and anything in a code fence or an HTML comment. |
| `list-steps-inline-body` | warning | ✓ | A `list-steps` step with its title and body on one step line (`1.` or `-`), joined by a dash — the whole line renders as the bold title. Autofixes to `1. Title` / `   - Body` (or `- Title` / `  - Body`, keeping the marker). |
| `chart-list-split-quote` | warning | ✓ | A `>` at the left margin between two items of a chart's list. It ends the list, so every row after it drops out of the chart. On a chart that reads a row's `>` (flowchart, state-chart and the 13 detail charts) the fix indents a one-line quote under the item above, where it becomes that row's description (a quote of several lines gets no machine fix: indent each line by hand); on a list chart that reads no detail under its rows there is no machine fix. |
| `chart-row-quote-unread` | warning | — | A `>` under a row with no mark of its own: a radar series (its marks are its axes) or a quadrant group (its marks are its points). The chart lifts it out, so it is shown nowhere; move it under an axis or a point, where it is that mark's description. |
| `chart-value-malformed` | warning | — | A value in a chart's rows or cells that is shaped like a number but is not one: two signs (`--5`, `(-5)`), an unpaired parenthesis (`(5`, `5)`), or digits that are not one number (`1,2,3`, `1.2.3.4x`). The chart reads it as no value (a point chart draws no mark, a pie wedge or funnel stage reads as zero, a bullet prints it as typed); Only charts that read numbers check it, so a dotted date on a timeline is not flagged. Which number was meant is the author's call, so there is no machine fix. |
| `chart-row-record-unread` | warning | — | A chart's data row written as one `{…}` record (``- Uptime `{4.2M, target=5.0M}` ``) that the chart cannot draw: the record holds a field the chart cannot draw (none on a native chart, bullet or progress, which read every field; a value no single-backtick span can hold on another), it is followed on its row by a quote the chart does not read or another paragraph (a native chart reads a record only when it ends the row's first line, as it reads a plain value span), it follows another code span on the row (`` `1` `{2}` ``), it sits in a later paragraph of its row, or on the line after a heading item (a plain value span draws a value there, the record is read only from the row's first line, so it stays a pill), it is a plain number under a row that has a value (stacked-bar's segment under a total: a plain value span reads as a segment, the record as a note), or the chart's row schema refuses it and it is not a pill either (`{3, targt=5}`: a typo), it sits in a chart list inside a `>` quote (a plain value span draws there, a record does not), or a badge before the row's label holds a value too, as a record or a plain number (`` `{1}` North `{40}` ``, `` `1` North `{40}` ``: the chart reads neither; `{1, circle}` reads as a badge). A record in a `>` quote that is a row's description is not checked: neither form draws a row there. A record that has a plain-span equivalent draws, read as that span. Scatter and quadrant read a record directly and are not checked; a nested bullet under a row that has a value is detail on a chart that reads it so, and is not checked, except bullet's keyword rows (`Target`, `Plan`, `Floor`, `Band` and the rest of its keywords) written as records, which the bullet reads as a note. There is no machine fix: whether to keep the record and move it, or write a plain value span, is the author's call. |
| `chart-table-unescaped-pipe` | warning | — | A `|` inside a table cell's `{> …}` description that is not written `\|`. A table row splits on every unescaped pipe before the chart reads the cell, so the pipe ends the description early and adds a cell: the row has more cells than its header and every value after the description shifts one column. The fix is `\|` inside the description, or rewording it. A `|` in a list row's `>` description is just text and is not checked. |
| `chart-series-name-inconsistent` | warning | ✓ | A series name spelled two ways across the groups of a nested bar, line, stacked-bar, slope or radar list (`Licenses` under one group, `Licences` under the next). The chart matches series by their text, so the odd spelling draws a second series. The two names differ only in case or spacing, or by one small edit, and never share a group, and the groups show a shared shape (each group holding the odd spelling also holds another series, and each of those appears under the intended spelling's groups; a case or spacing difference needs no such evidence). Only rows the chart draws as a series point (a number last) in the slide's first list count; a note row is never renamed. A difference only in digits (`Q1`, `Q2`), or in a one- or two-letter last word (`Plan A`, `Plan B`, `UK`, `US`), is a different series, because a series missing from a group is a supported shape. The fix rewrites the spelling used under fewer groups to the one used under more (the first group's, on a tie). |
| `chart-description-unread` | warning | ✓ | A `{> prose}` description where the chart does not read one. In a list row it is not read, and written after the row's record it leaves the row with no value (`- North `{40}` `{> grew fast}`` draws no bar); a list row's description is a `>` quote indented under it. On a chart whose rows take a quote the fix moves the prose into that quote; elsewhere, and for a description in a table cell of a chart that does not read one (only heatmap does), the finding has no fix. On a heatmap table it also warns on a header description with no column name before it (the whole span is then the column's name), a `{>}` that shares its header cell, a second `{>}` column (dropped), a description in the label column or in the `{>}` column (read as its own text). |
| `statement-ol-bold` | error | — | A `**bold**` span inside an ordered-list statement, which splits the counter-grid row (e.g. `principles`). |
| `split-bodyless-item` | error | ✓ | A right-panel item with no nested body on a split layout — the title won't lift to bold. |
| `slot-contract` | error | — | A slide that misses its layout's slot contract (the slots `grammar.json` publishes for the layout): a required slot is missing or the heading is written at the wrong level (`#` where the layout reads `##`). The slide renders without the part the layout is built on. A list marker is never a finding on a layout that declares a list contract (every layout that reads a list): a renderer renders `1.` and `-` as that contract says. |
| `variant-inert` | warning | — | A variant that does nothing as written: a `source` variant written as a class (`cards-grid numbered`; the numbers come from a `1.` list), or a `requires` variant without the variant it acts beside. |
| `foreign-variant` | warning | — | A word that is another layout's variant, written on a layout that does not declare it (`kpi gallery`). It renders as if the word were absent. |
| `split-missing-headline` | warning | — | An h2-anchored split slide (`split-panel`/`split-compare`) with no `## ` headline — the left panel renders empty. |
| `split-statement-missing-quote` | warning | — | A `split-panel pullquote` with no `> ` blockquote — the pull-quote (the variant's point) renders empty. |
| `split-compare-option-count` | warning | — | `split-compare` without exactly two top-level options — the layout assumes a two-up and highlights the 2nd as preferred. |
| `number-slot-bodyless-item` | warning | — | A `kpi`/`stats` number item with no nested label — the number won't render in display type. |
| `big-number-hero-heading` | warning | — | A `big-number` slide whose number is written as a heading, so the required number slot (the first list item) is empty. |
| `kpi-fourth-metric-pills` | warning | — | A four-metric briefing `kpi` (bare or `attention`) at the wide size whose row 2, 3 or 4 puts more than one pill on a line: beside the hero each row holds one pill on a line, so more wrap and the rows can run off the slide. |
| `kpi-pill-status-row` | warning | — | A `kpi` status pill whose words contradict the color its row paints (`{At risk}` on a green row): kpi colors the first pill on each row by position, never by its words. |
| `claim-bleed-unsafe` | warning | — | A bleeding claim (a per-slide `claim-*` or the deck-wide `claim:`) on a layout that excludes it (a prose-dense or table layout), whose content is cropped at the true edge. |
| `qr-empty-payload` | error | — | A `qr` payload bullet with no value. |
| `qr-missing-payload` | error | — | A `qr` slide with no scannable payload bullet. |
| `qr-duplicate-payload` | error | — | A `qr` slide with more than one payload bullet; it renders only one. |
| `collage-count` | warning | — | A `collage` with fewer than four or more than six photos; past six the tiles are too small to read and the layout falls back to an even grid. |
| `collage-alt` | warning | — | A `collage` photo with no alt text, which is the screen-reader label and the label in the enlarged view. |
| `collage-hint` | warning | — | A trailing hint span after a `collage` photo that is not `hero`, one focal word (`top`, `bottom`, `left`, `right`, `center`) and a ratio such as `3:2`; the whole span is ignored and nothing is drawn for it. |
| `collage-tail` | warning | — | Text after a `collage` photo that is not a clean hint span; a collage draws no per-photo text, and any hint on that line is ignored. |
| `collage-hero-dup` | warning | — | More than one `collage` photo marked `hero`; only the first counts. |
| `track-directive` | warning | — | A record's `track` with `carry` (it runs on to every later slide) where one slide was meant, a `track` on a slide that is not `topic` or on `topic fact`, a track with fewer than two labels (none is drawn), or a track with no current topic. |
| `track-list` | warning | — | A list on a `topic` slide, which shows as plain content; the track is built from the section's headings. |
| `focus-spec` | warning | — | A malformed `focus` setting; it silently does nothing at render. |
| `focus-style` | warning | — | A `focusStyle` value that is not `spotlight`, `ring`, `list-fill`, `blur` or `highlight`. |
| `focus-steps` | warning | — | A `focus-steps` step that is not a valid `focus` spec (only the first bad step is reported). |
| `focus-with-steps` | warning | — | A slide carries both a static `focus` and a `focus-steps` walk; the walk wins and the `focus` is ignored. |
| `one-stepping-directive` | error | — | A slide's record sets both `build` and `focus-steps` (a deck-wide `build:` counts; `build=none` opts out). A slide takes one stepping setting. |
| `unknown-map-region` | warning | — | A `map` list item whose lead name the basemap can't resolve. Carries a did-you-mean against the basemap vocabulary. |
| `map-highlight-implied` | info | — | A `map highlight` slide whose values are labels (or absent), so the data already fills it by category and the class says nothing. |
| `trail-budget` | warning | — | A word in an `authority-chain trail` column too long for the column, which squeezes the others. |
| `axis-budget` | warning | — | A `compare-prose axis` slide past its slots: a paragraph under the two cards (the variant has none: fold it into the lede or a card), a lede over 24 words, a card title over 4 or a card body over 24. On a 16:9 deck at `hall` a body holds 18 words under a lede of 16 or fewer and 12 under a longer one, measured on the render; past that the lower card runs off the foot of the slide, and a stacked `axis vertical` pair does not fit there at any length. |
| `tag-budget` | warning | — | On `decision` and `compare-prose` (not `axis`), a card tag long enough to wrap, or a band label long enough to run past two lines, which grows every tag on the slide and pushes the cards down. |
| `title-missing` | warning | — | A slide in a lens (`lens=` in its record) with no heading and no `title` in its record, or a pane of such a slide with no `###` and no `title` in its record. Only a slide a lens needs warns (the owner, 2026-12-14): a lens addresses a slide by its title, so that title must be one a person confirmed; elsewhere the fill rule's suggestion stands in. The outline, a lens's address and the chat name a slide or pane by its title; a record title (`<!-- @meta{layout=quote, title=Customer voice} -->`, `<!-- @meta{pane=chart, title=Revenue by line} -->`) is never drawn. The finding carries a `guess` from the slide's own words (its eyebrow, else the layout's label: a contact's `name`, a big number's figure and caption, a quote's attribution, else its opening words cut to six), offered only when it is one to eight words and no other title in the deck. Never autofixable: a person confirms the title, so Fix all skips it, and the Studio shows a text field with Done in place of a fix button. `lib/authoring/slide-titles.js`; design `engineering/decisions/2026-12-11-lente-deck-state-machine.md` §3.4. |
| `title-marks` | warning | ✓ | A slide's heading or a pane's `###` that pairs `**`/`__` (bold) or `~~` (strikethrough) in its source, as the title kernel reads it (`lib/core/title-runs.mjs`). A heading is already bold, so bold changes nothing; a strike hides what changed and a screen reader still reads the struck words (`design/editorial.md` §One title per slide). Bold fixes itself when dropping its markers leaves the same words and the line holds no link, bare address, tag or comment; a strike, or a setext heading, never does. |
| `empty-section` | warning | — | A divider straight after another divider, so the section before it holds no slide, its mark on the section rail never lights, and the first rail a reader sees can say `2 / 4`. |
| `label-set-above-body` | warning | — | A label list naming key entries, placed above the chart: there it names the axes instead of relabeling the key, or shows as text if it has more items than the chart has axes. |
| `label-set-unbound` | warning | — | A bracketed label list that relabels nothing: on a layout with no key, an entry that is not one of the layout's key members, or a key named twice (the last wins). |
| `shell-fence-is-script` | info | — | A `shell` (or similar) fence holding a script; the language only colors terminal prompts, so it renders nearly plain. |
| `web-image` | warning | — | Anything the deck's source loads from another site when it renders: a Markdown image (a slide's placed photo included) or an image in the `header:`/`footer:` (the last of a repeated front-matter key, as a reader reads it); raw HTML (`<img src>`, `srcset`, `<video poster>`, SVG `<image href>`, `<link href>`, a refresh `<meta>`, an SMIL `href`); a `style`, `<style>` or paint `url()`, an `@import`; a style setting (`backgroundImage`, `backgroundColor`, `backgroundPosition`, `backgroundRepeat`, `backgroundSize`, `color`) in a slide record or the front matter; a `<style>` inside `<svg>`; the front matter's `style:`; and an address in a Mermaid diagram. A renderer that does not load remote content shows a placeholder or leaves it out. Each finding carries the exact `address`. An address at the host's own origin is still reported: a linter cannot know which site will serve the deck. |
| `web-request` | warning | — | An attribute that sends a request to another site when the reader clicks or submits: `ping`, `action`, `formaction`, `attributionsrc`. A sanitizing renderer removes it. |
| `link-text-address` | warning | — | A Markdown link (inline, reference or shortcut) whose text reads as an address (a web address, an email or a phone number) and whose target is a different one. A web address compares by its host (an international name in its ASCII form, `www.` ignored, a subdomain of the named host taken as the same site, a port aside), an email by its address and any recipients the link adds (`cc=`, `bcc=`, `to=`), a phone number (a leading `+`, or digits grouped by spaces or brackets) by its digits. Invisible characters are dropped and full-width dots read as dots first. A bare file name (`report.pdf`) is not an address. |
| `link-refused` | warning | — | A Markdown link or autolink to anywhere but another slide, an `https:` page, an email or a phone number (`http:`, a relative path, another scheme). Every surface draws it as plain text; the fix is the page's `https:` address. |
| `stripped-markup` | warning | — | Raw HTML a sanitizing renderer strips because it runs or embeds something: `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<input>`, `<base>`, an `on…=` handler, a `javascript:` address, `srcdoc`, a `style` holding script. A `<script src>` that loads a drawing library the reader itself publishes for decks to use is not reported. |
| `style-ends-early` | warning | — | A front-matter `style:` holding `</style`, which would end an exported stylesheet early: an exporter neutralizes it, so the CSS after it is lost. |
| `positional-css-as-written` | warning | — | A rule in the deck's own CSS that picks a slide by its neighbor (`section + section`, `~`, `:has(+ …)`) or by `:nth-child(… of S)`: Feybon moves a rule that picks a slide by its place onto that slide in every export, but leaves these as written, so they land right in the HTML export only. Reported by the CLI's lint; the Studio's live lint does not report it yet (followups.d/4483-p2-studio-lint-cannot-read-positional.md). |
| `markup-unsure` | warning | — | Raw HTML a browser may build differently from how a renderer's HTML reader reads it (an unclosed comment, HTML inside `<svg>` or `<math>`, a `<select>`, a `<noscript>`), so what the slide shows can depend on the browser. |
| `code-record` | warning | — | An `@code{…}` record above a fence that does not read: an unknown word, a bad line range, a width out of range. The render ignores what it cannot read. |
| `code-record-orphan` | warning | — | An `@code{…}` record line with no fence after it, so it configures nothing and renders as inline code. |
| `code-line-range` | warning | — | A line reference past the end of its code block: `focus=` or `mark=` in a record, or a record's `focus=line …` against the slide's first fence. It marks nothing. Not checked on a formatted block, whose lines the formatter decides. |
| `code-format-unsupported` | warning | — | A block whose own `@code{…}` record asks for `format` in a language no formatter reads; it keeps its text. |

### Fit and capacity

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `capacity-overflow` | warning | — | More elements than the layout's capacity, on a wide (16:9) deck or under `fit: report`, where nothing splits the slide; the extra ones may be cut off. (At other sizes the slide splits and nothing is reported.) |
| `capacity-crowd` | suggestion | — | More elements than the layout reads well with; it still renders whole. |
| `venue-prose` | warning / info | — | A layout that is one block of prose (a `big-number` caption, a `redline` clause, an `image` paragraph) carries more words than it holds at the deck's venue, so the end is cut off. A warning at a named venue, `info` under a bare `scale-*`. |
| `capacity-scale` | warning / info | — | More elements, longer text, or a longer or wider code block than the layout fits at the deck's type size (a `venue:`, a `scale-*` class, or, on a 16:9 deck with neither, the laptop size itself), so some may be cut off. A warning at a named venue, at the laptop size, or for a code block too long even at laptop size; otherwise `info` under a bare `scale-*`. |
| `spot-scale` | warning / info | — | A `scale-*` or `venue-*` class on some slides only, so type size jumps between slides. |
| `code-line-clipped` | info | — | A code line wider than the pane it renders into, so its end is cut off. |
| `pane-layout` | warning | — | A pane layout that does not lay out as written: set deck-wide or for a run of slides, fewer than two or more than two panes, a ratio that is not a class name, off the 25–75 grid in 5% steps, or more than one ratio, both `columns` and `rows`, a `###` above the title, or a class token, slide layout or modifier a pane cannot use. |
| `pane-title` | suggestion | — | A pill or label above a pane title that joins the title on one line. |
| `pane-insight` | warning | — | More than one Key Insight on a panes slide; they all show together below the panes. |
| `pane-arrange` | suggestion | — | Panes that will render reoriented, or split into one slide per pane, rather than as written. |
| `pane-overflow` | warning | — | A pane with more elements than fit: in its share of the slide as laid out (after a pane title and the slide's eyebrow, subtitle, Key Insight or note take their height), or, when the panes split into one slide per pane, on the slide it becomes. |
| `pane-crowd` | suggestion | — | A pane with more elements than it reads well with. |

### Inline notation (pills, sparks, marks, plugin kinds)

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `pill-literal` | warning | — | A span that opens like a pill (`{…}`) but does not parse, so it renders as code. |
| `legend-span` | warning | — | A `@callout{…}` or `@legend{…}` span that does not read, has a callout with no target, reads `{1, lg}` as a styled label, or sits on a slide where no layout reads one. |
| `callout-address` | warning | — | A callout on a picture whose `for=`, or `x=` and `y=`, names no spot on it (`for=J9`, `x=120`), so it is not drawn. |
| `callout-crowded` | info | — | More than five callouts on one picture: it takes numbered pins and a key instead of labels. `style=pin` says so and quiets it. |
| `legend-off` | info | — | A callout on a slide where the author switched callouts off (`callout: off`, `no-callout`): it is hidden, and its detail still reaches the speaker note. |
| `check-label-code` | warning | — | Inline code in a `verdict-grid` or `pricing` criterion that starts with a check. The label beside the check is plain text, so the span prints as typed (`` [x] `@check{fail}` text `` shows "@check{fail} text"). |
| `spark-literal` | warning | — | A span that opens like a spark (`~{…}`) but does not parse, so it renders as code. |
| `<inline kind>-literal` | warning | — | A family: one ID per plugin inline kind (for example `icon-literal`). A span that opens like the kind but renders as code; the plugin supplies the reason. |
| `unknown-inline-kind` | warning | ✓ | A named span `@name{…}` whose name no kind has: neither the host's, a shipped plugin's, nor a listed plugin's. It renders as code; the autofix takes the nearest kind name when one is close. |
| `video-no-record` | error | — | A `video` slide with no `@video{…}` record, so it draws no clip. The address comes only from the author's own record, never from slide text. |
| `video-not-alone` | warning | — | An `@video{…}` record inside running text. A video is a figure, so only a record on a line of its own is drawn; the span stays code. |
| `video-extra-record` | warning | — | A second lone `@video{…}` record on one `video` slide. The layouts seat one clip, so the extra record is drawn below the first and runs off the slide; move it to a slide of its own. |
| `video-web-poster` | warning | — | A `poster=` on a drawn `@video{…}` record that loads from another site: the figure paints it as a background, which a renderer that does not load remote content replaces with a placeholder. |
| `image-not-alone` | warning | — | An `@image{…}` record in running text: a picture is a figure, so only a record on a line of its own is drawn, and this one stays code. For a picture inside a sentence, write `![title](src)`. |
| `image-extra-panel` | warning | — | A second photo on a slide that seats one (`image`, `bleed`): a second drawn `@image{…}` record, which becomes a panel over the first; or two or more `![title](src)` pictures on lines of their own and no other photo, so none of them is placed and all stay in the text. |
| `image-web-source` | warning | — | A drawn `@image{…}` record whose address loads from another site: a renderer that does not load remote content shows a placeholder until the reader allows web pictures, and loading it tells that site who opened the deck. |
| `logo-too-small` | info | — | A logo under 11 points high on its slide: a long name shrinks to fit its tile, so the company's stacked logo reads better. Measured on a rendered slide, in the Studio and in the command line's own warning, so a linter that reads text alone does not report it. |
| `spark-too-big` | warning | ✓ | A spark too tall or too wide for its line; the autofix resizes it. The rule needs a rendered, measured slide, so a linter that reads text alone does not report it. |
| `pill-shape-crowded` | warning | — | A shaped pill (`{X, circle}`) holding more than the shape can, so it stretches out of shape. |
| `bracket-list-closed-early` | warning | — | An extra `]` that closes a bracketed list early, so it shows as plain text. |
| `mixed-spelling` | warning | ✓ | A word spelled two ways in one deck's inline notation; the autofix rewrites it to the spelling the deck uses most. |
| `typed-shape-glyph` | warning | — | A typed glyph (`✓`, `→`, `●`) doing the job of a drawn shape; the fix names the modifier or mark that draws it. |
| `uncovered-glyph` | warning | — | A character no font Feybon ships draws (CJK included), so each computer draws it with its own fonts and the PDF changes from machine to machine. |

### Front matter: unknown values

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `unknown-finish` | warning | ✓ | A front-matter `finish:` word that is no finish name, strength or mask (an unknown lone word draws no finish), or a second word for an axis already set (a second name, strength or mask). |
| `unknown-plugin` | warning | ✓ | A name in the front-matter `plugins:` import list that no plugin has — the list only adds, so the deck would silently load nothing for it. |
| `plugin-fence-attributes` | warning | — | Words after a zip plugin's fence name (```` ```gantt title="Q3" ````). A renderer ignores them. What follows a fence's name is reserved for a later 1.x, as a `{…}` value of fence options (```` ```gantt {title="Q3"} ````, FFM 1.0 §3.3). |
| `unknown-drawing` | warning | ✓ | A `drawing:` value the key does not take; the deck uses `clean`. |
| `unknown-theme` | warning | ✓ | A `theme:` word close to a theme name (a typo of one); no theme applies. A palette name, or a word close to no theme, is the old color key, left to `key-renamed`. |
| `unknown-fit` | warning | — | A `fit:` value the key does not take; the deck uses `pack`, the default. |
| `unknown-split` | warning | ✓ | A `split:` value the key does not take; the deck uses `headings`. |
| `unknown-claim` | warning | ✓ | A `claim:` value the key does not take; the deck uses `framed`. |
| `unknown-stamp-shape` | warning | ✓ | A `stamp-shape:` value the key does not take; markers use the `tab` shape. |
| `unknown-status-shape` | warning | ✓ | A `status-shape:` value the key does not take; markers use the `stripe` shape. |
| `unknown-heading-rule` | warning | ✓ | A `heading-rule:` value the key does not take; headings keep the default underline. |
| `unknown-inline-code` | warning | ✓ | An `inline-code:` value the key does not take; pills and marks keep rendering. |
| `unknown-font-embedding` | warning | — | A word in the deck's `font-embedding:` line that is not `exact`, `used`, `full` or `system` (alone or with an `-emoji` suffix); the exports ignore it. |
| `unknown-images` | warning | — | A word in the deck's `images:` line that is not `optimized`, `original` or a JPEG quality from 1 to 100; the exports ignore it. |
| `unknown-eyebrow` | warning | ✓ | An `eyebrow:` value the key does not take; eyebrows render as the bare label. |
| `unknown-headline-align` | warning | ✓ | A `headline-align:` value the key does not take; each layout keeps its own alignment. |
| `unknown-slide-corners` | warning | — | A `slide-corners:` value the key does not take; corners render square. |
| `unknown-card-lift` | warning | ✓ | A `card-lift:` value the key does not take; cards render flat. |
| `unknown-venue` | warning | ✓ | A `venue:` value the key does not take; the deck renders at the designed size. |
| `handheld-chrome-hidden` | info | — | A square, portrait or story deck read in a hand (the phone venue by default, or `venue: phone` / `tablet`) that writes `footer:` or `header:`: a phone page hides that running text, so only chart, code and math pages show it. `venue: laptop` or the deck class `with-footer` / `with-header` keeps it. |
| `typography-style-override` | warning | — | The deck's own `style:` re-points a face or voice token the `typography:` set owns (`--font-display`, `--font-body`, `--eyebrow-*`, `--chart-text-face`, `--chart-figure-face`), so the set's audit no longer covers the deck. |
| `unknown-chart-finish` | warning | ✓ | A `chart-finish:` value the key does not take; the deck wears the default finish. Also a second word on an axis already filled. |
| `unknown-color-intensity` | warning | ✓ | A `color-intensity:` value other than `muted` or `vivid`; the deck wears `muted`. |
| `chart-finish-source-needs-tone` | warning | — | A `chart-finish:` source (`ink`, `accent`) under a finish other than `tone`. Only tone draws one hue, so the word changes nothing; write `chart-finish: tone ink`, or drop the word. |
| `unknown-card-tag` | warning | ✓ | A `card-tag:` word the key does not take, or a second word for an axis already set. |
| `unknown-<axis register>` | warning | ✓ | A family: one ID per axis register (`unknown-align`, `unknown-spark`, `unknown-cover-layout`, the three spectrum keys `unknown-spectrum`, `unknown-card-spectrum` and `unknown-trim-spectrum`, and one per register a plugin declares, such as `unknown-icon`). An unknown word, or a second word for an axis already set. |
| `unknown-<setting>` | warning | ✓ | A family: one ID per key in the settings registry (`dist/schemas/front-matter.schema.json`) that takes one value from a list and has no row of its own above: `unknown-palette`, `unknown-size`, `unknown-motion`, `unknown-motion-style`, `unknown-motion-speed`, `unknown-player-motion`, `unknown-glossary`, `unknown-typography`. A value outside the key's list; the deck uses the key's default. For `palette:` that is the default palette, `cuoio`; a renderer never refuses the deck over it. |
| `unknown-key` | warning | ✓ | A top-level front-matter key that no reader reads and no plugin declares; the deck ignores the whole line. Carries a did-you-mean. |
| `ffm-version` | error | — | The deck's `ffm:` line (FFM 1.0 §2.1). An error when it names a major version this tool does not read, and when it is not a version (`ffm: one`): every reader refuses to render the deck rather than read it as FFM 1.0 (EXTENDING §6). |
| `duplicate-key` | warning | — | A top-level front-matter key written more than once (`key :` counts). The last line wins, as in YAML; each earlier line is ignored. A render-target key (`fluid`, `player`, `present`, `read`) is read as a union instead, and the message says so. |
| `unknown-treatment` | warning | ✓ | A `tint-*` or `mark-*` class token that is not a treatment, so the slide paints nothing for it. The tints are `tint-corner`, `tint-edge`, `tint-vignette`, `tint-spotlight`, `tint-horizon`, `tint-ground`, `tint-duotone`, `tint-frame`, `tint-sweep` and `tint-ambient`, and the per-layer placements `tint-at-tl`, `tint-at-tr`, `tint-at-bl`, `tint-at-br`, `tint-at-top`, `tint-at-bottom`, `tint-at-left` and `tint-at-right`; the marks are `mark-micro`, `mark-ticks`, `mark-orbit`, `mark-slashes`, `mark-seeds`, `mark-pills`, `mark-threads`, `mark-chevron`, `mark-brackets`, `mark-grid` and `mark-asterisks`. A `mark-at-*` word is reported too: a mark takes no placement in 1.0, so it does nothing. |
| `treatment-placement` | warning | — | `tint-corner` or `tint-edge` without a placement it accepts (`at-tl` … for a corner, `at-top` … for an edge), so it paints nothing. |
| `thin-card-no-ink` | warning | — | An `image full-bleed` card under 60% opaque with no `image-card-light` or `image-card-dark` on the slide or the deck's `image-card:` line, so the palette's own ink is read against the photo and can vanish. Raise the backing or name an ink. |
| `unknown-color-mode` | warning | ✓ | A `color-mode:` value the key does not take; the deck uses the palette's default colors. |
| `unknown-delivery` | warning | ✓ | A `delivery:` value the key does not take; the deck uses `restrained`. |
| `unknown-pace` | warning | ✓ | A `pace:` value the key does not take; playback uses each viewer's own setting. |
| `unknown-debug-facet` | warning | — | A word in a front-matter `debug:` value or a record's `debug` field that is not `off`, `on-hover`, `on-always` or `verbose`; the overlay falls back to on-hover. |
| `deck-wide-layout` | warning | — | A layout named in the deck-wide `class:` register (every slide would become it). Ignored. |
| `bad-render-target-value` | warning | — | A render-target setting that is neither on nor off; the export treats it as off. |
| `nested-render-target-key` | warning | — | An indented render-target key that the export still reads as the deck setting. |
| `unknown-logo` | warning | ✓ | A `logo:` line reads its axis words at its two ends and the file between them. The rule flags a short last file part with no extension, which is usually a misspelled word a reader reads into the file name; a capitalized word at an end, which is usually part of a file name (`Brand Mark.svg`); or two words on one axis. A `data:` URI is never flagged. The fix offers the nearest word when one is close. |
| `asset-missing` | warning | — | An `asset:<name>` picture reference that names no file in `assets/` beside the deck (or whose file is a symlink out of the deck folder), so a renderer draws its missing-picture stand-in. The rule needs to read the deck's folder, so a linter without file-system access does not report it. |
| `stray-export-settings` | warning | — | An export-settings block copied in from another export. |

### Narration and speaker notes

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `note-malformed` | error / warning | ✓ | A comment that almost is an aside (FFM 1.0 §2.4): `@Say{…}` (the names are lowercase), braces that never close, or text after the closing brace, each an error; an `@word{…}` whose word is not one of the four asides, a warning. Only the case slip has a fix: it lowercases the name. |
| `terms-entry-ignored` | warning | — | A `terms:` line the reader skips, so the term is never spoken as written: an unknown field (`pronunciation:`, `say:`; the fields are `pronounce`, `expansion` and `definition`), a list item (`- Yearn: yurn`), an entry with no value, or a line indented under no term. The message names the field that was probably meant. |
| `greeting-hardcoded-period` | warning | — | A greeting that names a time of day; `{greeting}` adapts to the listener's clock. |
| `greeting-not-english` | warning | — | `{greeting}` (always English) in a deck whose `lang:` is not English. |
| `unknown-bookend-placeholder` | warning | — | A `{placeholder}` in a greeting or closing that the voice would read aloud as written. |
| `unterminated-comment` | error | — | A `<!--` that is never closed: everything after it disappears, and its text ships inside any export that carries the source. |
| `author-script-defers` | warning | — | A `<script>` that runs later; PDF, PPTX and PNG exports capture before it runs. |

### Charts: gantt, journey and quadrant

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `gantt-bad-span` | error | — | A gantt span whose sides are not dates, quarters or months. |
| `gantt-unknown-token` | warning | — | A gantt token that is not a span, a status, `after=` or `milestone`. |
| `gantt-mixed-time` | warning | — | A gantt mixing dates with quarters or months. |
| `gantt-dangling-after` | error | — | A gantt `after=` naming no task on the slide. |
| `gantt-inverted-dependency` | warning | — | A gantt task that starts before the task it depends on. |
| `ep-curve-duplicate` | warning | — | An EP curve point whose return period is already in its curve; the chart keeps the first. |
| `ep-curve-point` | warning | — | An EP curve record the chart cannot read as `{return period, loss}`, such as one with a thousands separator; the point is left out. |
| `ep-curve-too-many` | warning | — | An EP curve slide with more than four curves; the chart draws the first four. |
| `histogram-bands-join` | warning | — | Neighboring histogram bands that leave a gap or overlap. |
| `histogram-dash-range` | warning | — | A histogram band written with a dash instead of `..`; the row is left out. |
| `histogram-log-zero` | warning | — | `log` on a histogram axis whose domain reaches zero; the chart draws a linear axis. |
| `histogram-negative` | warning | — | A histogram value below zero; the band draws with no height. |
| `quadrant-axis-part` | warning | — | A quadrant axis list with the wrong number of members, or a member part the chart ignores. |

### Charts: flowchart and state chart

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `flowchart-list-split` | warning | — | A numbered list past 9 whose sub-items are not indented far enough, so later items drop from the chart. |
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

### Charts: hub-spoke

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

### The review tier

These rules judge how well a slide communicates, not whether it renders, so every one is a `suggestion`. A tool MAY run them as a separate tier and report them in `reviewFindings` (Diagnostic Protocol §1.1); a report that leaves them out lists the `review` tier in `coverage.skipped`.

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

### Narration discovery

These rules need a narration normalizer, the step that turns slide text into the words a voice reads, so a tool without one does not report them. They list tokens for the author to review, not defects: a tool MAY leave them out of a run over many decks.

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `narration-acronyms` | suggestion | — | All-caps tokens that narration will read letter by letter. A plural is reported as its singular (`IRBs` as `IRB`), the key one entry covers. |
| `narration-acronym-ambiguous` | suggestion | — | An all-caps token with more than one known meaning (`AP`: accounts payable, Advanced Placement, Associated Press). The built-in dictionary never expands one; the message names the meanings, and the deck's `terms:` entry says which it means. |
| `narration-passthrough` | suggestion | — | Slash, ratio and identifier tokens that narration will read as glyphs. |

### Slide metadata comments

A **record comment** opens with `@meta{` (`<!-- @meta{content} -->`). These rules report a
record in a position no reader will take it from, or one a reader cannot apply in full
(FFM 1.0 §2.3), or a record field whose value hides the slide (`tag-contradiction`, FFM 1.0 §6.1). A record inside a code fence is
literal text and is never reported.

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `meta-not-own-line` | error | — | A record inside a list item or blockquote. |
| `meta-in-html-block` | error | — | A record directly under an HTML line with no blank line between, so both become one HTML block. |
| `meta-block-in-container` | error | — | A multi-line record holding a blank line inside a list or blockquote, where the comment ends early. |
| `meta-class-overridden` | warning | — | Two `@meta` records on one slide each set the slide's class (a record's `layout`, `class` or register field); the last wins, so the earlier one's words are dropped. |
| `meta-record` | error | ✓ | A record a reader reads but cannot apply in full: an unknown field, a value outside its register, braces or a quote that never close, a deck-only key, a repeated field, a note field (`note=`, `say=`: a note is its own comment, FFM-1.0 §2.4). The finding's `classToken` names the specific problem (`meta-unknown-key`, `meta-field-value`, `meta-note-field`, `meta-layout-twice`, `unterminated-record`, …). |
| `tag-contradiction` | warning | — | A slide whose `lens` field names one lens both ways (`lens="brief -brief"`). Every reader leaves the slide out of that lens, whatever the lens starts with (FFM-1.0 §6.1), so an audience the author also tagged it for never sees it. Keep one tag. |

## Retired rule IDs

No rule emits these, and no new rule takes them (`spec/diagnostics.md` §3: an ID never changes meaning):
`ledger-inline-title`, `lexicon-single-letter-key`, `tag-alias` (`banner-tag` is now an `unknown-class` rename),
`deck-wide-component` (renamed `deck-wide-layout` by the 2026-12 vocabulary rename, which retired the word layout).

## Pre-1.0 migration rules — to be removed

These rules catch forms Feybon read before 1.0: renamed and retired deck keys, old directive comments, old note
keys, Marp's `![bg]` picture keywords and old chart spellings. Most can fix what they find (`feybon lint --fix`,
`feybon migrate meta`, `feybon migrate notes`). They exist only for the owner's decks written before 1.0, and the
owner removes them, with this section, after 1.0 (owner, 2026-12-04, on #3449: "clean break with linting backstop
for me. i will eventually remove the linting and fixing after 1.0 release"). No spec names them; the registry test
checks that.

### Slide structure

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `agenda-retired-style` | warning | ✓ | An `agenda` slide naming the retired `rail` or `cards` style; it renders as the default contents style. The fix rewrites `rail` to `circles` and removes `cards`. |
| `collage-bg` | warning | — | A `collage` that writes a photo as Marp's retired `![bg](…)`, which draws an ordinary picture; a collage lists inline photos one per bullet. |

### Inline notation

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `callout-spelling` | error | ✓ | A `@legend{…}` span that pins a mark (a `for=` target or the `anchored` word): a callout written the way it was before callouts had a plugin of their own. A legend is a key, so it draws as one. The fix writes `@callout{…}` when there is no `anchored` word to delete. |
| `bare-row-pill` | warning | — | A bare code span where a layout used to draw a pill from one (cards, kpi, actors, a register, a roadmap header and the others): it is plain inline code now, and the pills plugin's `{…}` draws the pill. |
| `image-marp-keyword` | warning | ✓ | A Marp alt-text keyword line (`![bg left](x)`, `![bg](x)`): retired (media note §8 decision 2). The fix writes Markdown's picture, `![title](x)` (the record's shortcut, which the slide places), and moves the placement to the slide: `left` becomes `mirror` on an `image` slide, and on any other slide the slide gains `bleed`. Keywords that were never drawn (a share, the filters) are named and dropped. |

### Front matter

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `deck-class-color-mode` | error | ✓ | A color word (`dark`, `light`, `print`, …) in the deck-wide `class:`, the pre-1.0 way to set the deck's color; the engine ignores it. The fix writes `color-mode:` and removes the word, or only removes it when the deck already sets `color-mode:`. |
| `key-renamed` | error | ✓ | A deck key renamed with no alias, one row per rename in `KEY_RENAMES` (lib/authoring/lint-core.js): `paginate:` → `pagination:`, `theme:` → `palette:` when the value is a palette or a word close to no theme (a near miss of a theme is `unknown-theme`'s; `findStalePaletteKeys`, with the Studio making the same rewrite when it opens a deck), `preset:` → `theme:` (a value that is neither a theme nor close to one applied nothing, so that line goes), `fonts:` → `font-embedding:`, `guards:` → `fit:` (`strict` becomes `trim`; any other value, the default, drops the line), `cover:` → `cover-layout:`, `logo-finish:`, whose words fold into `logo:` after the file (when `logo:` is set, the fix first adds the words its axes lack, then deletes the old line), and `backdrop:`, whose strength and mask fold into `finish:` the same way (`finish: atrium` + `backdrop: 40 clear` → `finish: atrium 40 clear`; an axis set on both keeps the `finish:` word; a word on no axis is dropped; the Studio makes the same merge when it opens a deck, lib/finishes/finish-key-merge.js). A merging key written as a multi-line block, or an empty new key, gets no fix. The engine reads only the new key. The fix renames the key and keeps the value; when the deck also sets the new key and it decides, it deletes the old line; when the new key is there but decides nothing (empty, a comment, or for `font-embedding:` no tier), there is no fix, because either edit would lose the words. |
| `image-card-renamed` | error / warning / info | ✓ | An image card's old per-slide class. `card-*` (`card-soft`, `card-o65`, `card-sm`, `card-regular`, `card-float`) and `ink-light` / `ink-dark` are an error on any slide; `band` is an error on any `image` slide, and `at-*` is one on an `image` slide with no `tint-corner` or `tint-edge` (the slide's own or the deck's `class:`). Each names its `image-card-<word>` class, and the fix rewrites it. Beside a tint, `at-*` still places the tint but no longer moves the card: a warning on a `full-bleed` or `statement` slide, info on one that names no composition, whose fix adds the card's word next to it (`at-tr image-card-top-right`); with two `at-*` words the finding carries no fix, because the stylesheet, not the author, picked the card's corner. `compact` on an `image` slide without `image-card-compact` still tightens the slide's spacing but no longer the card: a warning on a slide that names `full-bleed` or `statement`, info on one that names no composition (the engine picks it from the photo, which lint cannot see), and nothing on `clean`, `split` or `gallery`, which have no card. The fix adds `image-card-compact` so the slide renders as before. |
| `marks-split` | error | ✓ | The old `marks:` key, which split into `chart-finish:` (finish and tone's source) and `color-intensity:` (muted, vivid); the engine reads neither from it. The fix writes the new lines in its place, leaving out an intensity the deck already sets with `color-intensity:`. A deck that also sets the old `chart-finish:` rendered `marks:` before the split, so the fix first deletes that line and then splits `marks:`. A `marks:` written as a YAML block list has no fix. Also an intensity word under `chart-finish:` (the spelling before #2887), which sets nothing; the fix moves it to `color-intensity:`, or drops it when that key already decides. An old `marks-*` or `chart-finish-muted` / `-vivid` slide class is an `unknown-class` error whose fix writes the new class. |
| `retired-spectrum-key` | error | ✓ | `spectrum-edge:`, `spectrum-card:`, `spectrum-card-edge:`, `spectrum-trim:` or `spectrum: on`, which no longer render (FFM-1.0 §4.2). The fix moves each word onto `spectrum:`, `card-spectrum:` or `trim-spectrum:` (`auto` and the trim's `on`, which copied the slide edge, become the style the deck was showing; the trim's `off` / `restrained` become `quiet` / `mono`) and deletes the old keys. |
| `retired-logo-key` | warning | ✓ | `logo-style:`, `logo-on:`, `logo-x:`, `logo-y:` or `logo-scale:`, which no longer render. The fix folds them into the `logo:` line after the file (`title`, a size word, the nearest of six placements, `tile`) and deletes them. |
| `retired-form-key` | warning | — | `form: off`, which no longer works; slides now show the title band and progress bar. |
| `retired-form-token` | warning | — | The retired `no-form` class token. |
| `retired-token` | error | ✓ | A token THEME 1.0 renamed (crosswalk `PAIRS_1_0`, the print band included), declared or read in a deck's CSS (the front matter's `style:`, a `<style>` body, a `style` attribute) or in a palette file; the old name paints nothing. The fix writes the new name. Only CSS is read, through the CSS tokenizer: prose, backticks, comments, strings and fenced code are never reported or rewritten, and an older Feybon name (`--dark-bg`) is left alone as the author's own token. `feybon lint --fix palette.css` runs this rule, `dropped-token` and `on-mark-split` alone on a palette file. |
| `dropped-token` | warning | — | A token THEME 1.0 dropped with no successor (`--bg-warm-mid`, the `--scheme-dark-*` inputs, the old `--seq-50`…`--seq-900` stops and their poles, the heatmap's `--heatmap-stepN` pairs; crosswalk `DROPPED_1_0`), declared or read in a deck's CSS or a palette file. The engine no longer sets it, so a read paints nothing unless the CSS declares it; there is nothing to rename it to. |
| `on-mark-split` | warning | ✓ | A `--on-mark` declaration in a palette or deck that declares `--on-cat` nowhere. Since THEME 1.0 `--on-mark` inks the status solids and `--on-cat` the category solids, so setting `--on-mark` alone no longer moves the category ink. The fix declares `--on-cat` beside it at the same value; a file that declares `--on-cat` anywhere is never reported or changed. |
| `autosplit-retired` | error / suggestion | ✓ | `autosplit:`, which no longer controls splitting. An error for `off` at a size that splits anyway; otherwise a suggestion (the line is stale). Only the suggestion has a fix: it deletes the line. The error needs the author's call (`stress-slide`, or accept the split). |
| `pagination-unsupported-value` | suggestion | ✓ | `pagination: skip` or `pagination: hold` in front matter, Marp values Feybon treats as `false`. The fix writes `false`, which renders the same. |
| `pagination-comment-retired` | warning | ✓ | A `paginate:` or `pagination:` slide comment (with or without `_`), which does nothing: front matter, the `no-pagination` / `with-pagination` classes and the layout manifest set page numbers. Autofixable only where deleting it changes nothing. |
| `stray-overflow-marker` | warning | ✓ | `overflow-marker:` in the deck; it is an export setting, so the line does nothing. The fix deletes a one-line value; a block value, and a copied export-settings `<script>`, are left to the author. |

### Speaker notes and terms

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `note-key-retired` | error / warning | ✓ | An old note key, which the engine no longer reads, so Feybon ignores the line: a `say:` or `caption:` comment (now `@say`), a `describe:` comment (now `@alt`), a `reader:` comment (now `@handout`), or a front-matter `say:` / `captions:` map (each line now `@say` on its slide), all errors; a lowercase `note:` comment (now `@note`) is a warning, because it is also how an author opens a comment to themselves. The fix rewrites that one comment as `feybon migrate notes` would (an empty one goes, with its line), and moves a `say:` map onto its slides (in an LF deck; `migrate notes` takes a CRLF one); a `captions:` map has no fix, since the engine has ignored it since 2026-09-28. In a deck `plain-comment-notes` reads as 1.x, the fix is that whole-deck migration instead. `feybon migrate notes` rewrites a whole deck, plain comments included. |
| `plain-comment-notes` | info | ✓ | A deck with no aside and two or more plain comments (an old keyed comment such as `say:` is not counted: `note-key-retired` names it): the shape of an FFM 1.x deck whose plain comments were its speaker notes, which now exports with none. The fix runs the notes migration over the whole deck (`feybon migrate notes`), turning each plain comment into `@note`. |
| `terms-key-renamed` | error | ✓ | An `acronyms:` or `lexicon:` block, the two retired names for `terms:`, which the engine no longer reads. The fix moves the entries under `terms:` (joining the deck's `terms:` block when it has one) and writes each plain `acronyms:` value as `{ expansion: … }`. It is refused where the move would change what the deck says: a term `terms:` already sets, an entry the old reader skipped, or an old key written inline or twice. |

### Charts: gantt, journey and quadrant

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `gantt-retired-delimiter` | error | ✓ | A gantt span using a retired delimiter; the only delimiter is `..`. Autofixes. |
| `journey-actor-shortcut` | warning | ✓ | A journey actor in the retired `@sales` shortcut, which renders as code and drops the actor. Autofixes to `{who=sales}`. |
| `quadrant-retired-axis` | error | ✓ | The retired quadrant axis format. Autofixes to the bracketed list. |

### Charts: state chart

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `state-chart-v1-transition` | warning | — | The retired v1 state-chart transition or self-loop form. |
| `state-chart-v1-tint` | warning | — | The retired v1 `:::token` tint, which is read as part of the name. |

### Charts: function plot

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|

### Slide metadata comments

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `meta-opener-bare` | error | ✓ | A bare record (`<!-- {layout=cards} -->`), or a bare `<!--` with the record on the next line: a plain comment that sets nothing. The fix (on the one-line form) writes `@meta` before the `{` with the rest of the deck's migration. |
| `legacy-directive-comment` | error | ✓ | An old setting comment (`<!-- _class: x -->`, a pane marker such as `<!-- _pane: bar -->` or `<!-- panes: 60/40 -->`, the bare marker `<!-- stress-slide -->`), on every deck. The engine reads none of them, so the slide renders its default. The fix rewrites every old comment in the deck as a `<!-- @meta{…} -->` record, the same text `feybon migrate meta` writes. |
