---
status: shipped
summary: >
  One spine, two independent consumers. The spine is the shared readers (scanHtml, cssRefSpans, the
  Markdown reading) plus ONE policy table: which addresses are another site, which attributes fetch on
  render or on a click, which tags and attributes are script, which styles end early. The linter reads
  the SOURCE through the spine and warns; the renderer reads its OUTPUT through the spine and blocks.
  Neither calls the other or reads the other's results; they agree because they ask the same questions
  of the same facts. A build:check census rule keeps private readers and private copies of the table
  out. D1 to D5 answered by the owner 2026-11-03: lint reads source, warnings only, the sanitizer's
  lists join the table, the census rule goes in, and the table and Markdown rules ship first with room
  to raise the lint-core budget for the HTML and CSS rules.
---

# One security spine: the linter warns, the renderer blocks, and neither depends on the other

**Answer.** Security has two jobs done by two independent consumers:

- **The renderer blocks.** It reads its own output and removes what is unsafe: the scanner refuses web
  addresses, the sanitizer strips script, the browser's policy stops anything left. It must work with
  no linter in sight, because a deck can arrive from anywhere.
- **The linter warns.** It reads the source the author wrote and tells them what is unsafe and how to
  fix it. It must work with no render, because a linter works on sources.

Neither calls the other, and neither reads the other's results. They agree because both ask the same
questions of the same facts: **the spine**. The spine is the shared readers plus one policy table.
Today those facts are scattered: the scanner keeps its attribute lists inside `remote-ref.js`, the
sanitizer keeps its strip list inside `sanitize-slide-html.mjs`, and the linter has neither. So the
work is to put the facts in one place, have the renderer read them from there, and give the linter
rules that read them too.

## Why this note exists

The owner asked, after Segno R4 (#3018): "what should the linter be doing to make sure things are
flagged as insecure, and more broadly, a shared spine that all use to ensure security is built in?"

Two earlier drafts of this note got the shape wrong, and the corrections are the design:

1. The first had `lint:deck` render the deck and lint the output. The owner: "linting works on
   sources." A linter that needs a render is coupled to the renderer.
2. The second kept lint on source but had the renderer REPORT what it removed, for the Studio to show.
   That still couples them: a surface reading the renderer's removals depends on the renderer telling
   it. The owner: "linter warns, renderer blocks"; if they depend on each other, there is a problem.
   They should arrive at the same fact through the same spine and act on it independently.

## What exists today (read from the tree, 2026-11-03)

| Fact | Where it lives | Who reads it |
|---|---|---|
| Is this address another site? | `lib/core/media-sources.js` `isRemoteRef` | the scanner (as `isRemoteUrl`) |
| Which attributes fetch on render | `RENDER_FETCH_ATTRS` in `lib/core/remote-ref.js:804` | the scanner only |
| Which attributes fetch on a click | `CLICK_FETCH_ATTRS` in `remote-ref.js:812` | the scanner only |
| Which attributes name an address at all | `FETCH_ATTRS` in `remote-ref.js:90` (exported) | the scanner, the gallery gate, the code door (`lib/core/door-attr.mjs:14`) |
| Which tags and attributes are stripped | `FORBID_TAGS`, `FORBID_ATTR` in `lib/core/sanitize-slide-html.mjs:40-41` | the sanitizer only |
| Which style text is script or ends early | `STYLE_SCRIPT_RE` in `sanitize-slide-html.mjs:105`; `sanitizeStyleText` | the sanitizers only |

The readers are already shared: `scanHtml` and `cssRefSpans` (Segno R2, R3, R4). The Markdown side is
not: lint-core reads Markdown images with regexes of its own (`BG_LINE_RE` at `lint-core.js:986`, and
others), which the deck pipeline's P3 and P4 replace with the shared document model
(`2026-10-22-segno-deck-pipeline.md`).

The linter (`lib/authoring/lint-core.js`) has no security rule. The nearest are `unknown-plugin`,
`plugin-fence-attributes`, `shell-fence-is-script` and `author-script-defers`.

## The design

### 1. The spine: readers plus one policy table

A small, require-free kernel, `lib/core/content-policy.js`, holds every fact both consumers need:

- the attribute sets: render-time fetch, click-time fetch, any address;
- the tags and attributes the sanitizer strips, and which attributes are event handlers (`on…`);
- the style tests: script in a style, a `</style>` that ends the element early;
- the address question, by re-exporting `isRemoteRef` and the allowed-origin rule (the site's own
  origin, plus the deck's `webOrigins`).

Each fact is DATA plus a pure predicate, with no reading of markup in it. The readers stay where they
are (`scanHtml`, `cssRefSpans`, the Markdown reading). The kernel requires nothing, so the docs dev
server and the plugin code door can load it (the rule `css-ref-reader.js` follows).

### 2. The renderer blocks, reading the spine

`remote-ref.js` and the sanitizers import their lists from `content-policy.js` and keep their own
logic. Behavior does not change: on the corpus, every rendered and exported document is byte-identical
before and after. The renderer gains nothing and loses nothing, except that its facts now live where
the linter can read them too.

The renderer keeps its own visible marks, which are part of its output and need no linter: the web-
image placeholder, and the code door's note in the slide (`data-package-error`).

### 3. The linter warns, reading the spine

`lint:deck` gets rules that read the SOURCE through the shared readers and ask the spine:

| The author wrote | Read with | The spine's question | The warning |
|---|---|---|---|
| `![](https://…)`, `![bg](https://…)`, a reference definition | lint-core's Markdown reading today; the deck model once P4 ships | is this address another site? | "loads from another site: the preview shows a placeholder and the export leaves it out" |
| Raw HTML `<img src>`, `srcset`, `<video poster>`, SVG `<image href>` | `scanHtml` | a render-time fetch attribute, to another site? | the same |
| `ping=`, `<form action>`, `formaction=` | `scanHtml` | a click-time fetch attribute? | "sends a request when clicked; the preview removes it" |
| `<script>`, `<iframe>`, an `on…=` handler, a `javascript:` link | `scanHtml` | a stripped tag, a handler, a script scheme? | "the preview strips this; it never runs" |
| A `style` or `<style>` with a web address, script, or `</style>` | `cssRefSpans` and the style tests | an address to another site, or a style that is script or ends early? | the web-address warning, or "ends the style early; the preview neutralizes it" |
| Markup `scanHtml` reports as `unsure` | `scanHtml` | (the reader's own fact) | "a browser may build this differently from the preview" |

Each rule lives in `lint-core.js` (HARD RULE #7), is a warning (D2), and gives a fix. The Studio shows
these warnings where it already shows lint: the Coach and the editor marks. The export dialog can run
the same lint on the source before it exports. Neither surface reads anything from the renderer.

**What the linter cannot see, and why that is acceptable.** Markup the ENGINE writes, such as a chart's
SVG or a plugin's drawing, is not in the source. The renderer still blocks anything unsafe in it,
because blocking never depended on the linter. Where a source construct produces it, the linter can
warn on the construct (a plugin that is not approved, `unknown-plugin`). What the linter cannot see, it
does not claim to.

### 4. A census gate, so the spine stays the only source of facts (D4)

A `build:check` rule fails on two things outside the sanctioned readers and the kernel:

- a private reader: a regex over `src=`, `href=`, `url(` or `background` applied to markup or a style;
- a private copy of a policy list: a literal set of fetch attributes, stripped tags or handlers.

Its allowlist fails on a stale entry, like HARD RULE #22's. Day one it lists one entry, with its
reason: lint-core's Markdown image regexes (until the deck pipeline's P4). `lib/export/html-player.js`,
the R4 migration this note first listed, moved onto `cssRefSpans` in #3024. The readers R4's census never
counted (`player-prune.js` `namesRemoteResource`, `css-scan.js`, `door-attr.mjs`, `slide-camera.mjs`,
`svg-intake.ts`) are what this rule will find first: `followups.d/3024-p2-segno-census-readers-outside-the-list.md`
records each, with which one decides a refusal. It changes what an existing gate finds and adds
no CI job or step.

## Cost, measured

Gzip sizes of each piece bundled alone (esbuild, minified, level 9; 2026-11-03):

| Piece | Gzip | In the engine bundle already? |
|---|---|---|
| `media-sources.js` (`isRemoteRef`) | 1.2 KB | **Yes** (`lattice-playground.js` carries it), so it is free for lint-core |
| `content-policy.js` (the table) | not built yet; lists of names, expected well under 1 KB | n/a |
| `scanHtml` (`html-ref-reader.js` + `html-ref.generated.js`) | 1.9 KB + 3.1 KB | No |
| `cssRefSpans` (`css-ref-reader.js` + `css-ref.generated.js`) | 1.4 KB + 2.5 KB | No |

`lintCoreGz` counts lint-core and its imports beyond the engine's own closure. It measured 123.5 KB
against its 124.3 KB ceiling (127,248 bytes in `docs/route-budget.json`) in #3018's `docs-build` run
41681169802 (job 126075346272, on `9567c54`), so 0.8 KB is left. The two readers come to about 8.9 KB bundled
alone, which does not fit (D5). S2 measures the real figure in the Studio build.

## Phasing

Each phase ships alone and reverts alone.

| Phase | What | Evidence it owes |
|---|---|---|
| **S0** | `content-policy.js`; `remote-ref.js` and the sanitizers import their lists from it | Every rendered and exported document byte-identical on the corpus; the scanner's fuzz in three engines unchanged |
| **S1** | Lint's Markdown-address rules (no new reader; `isRemoteRef` is free) | Each rule fires on a picked case; every hit on the 349 decks under `examples/` reviewed; lint time and `lintCoreGz` measured |
| **S2** | Lint's HTML and CSS rules, over `scanHtml` and `cssRefSpans` | The same, plus a differential: on seeded markup, the linter warns on exactly what the renderer blocks, judged by running both independently |
| **S3** | The census rule in `build:check` | Its failing arm: a planted regex reader, and a planted copy of a list, each fail the build |

S2's differential is the spine's acceptance test. It does not make the linter depend on the renderer.
It checks, offline, that the two consumers reach the same verdict from the same facts.

## S0, as built (2026-11-04)

`lib/core/content-policy.js` holds the attribute sets (`FETCH_ATTRS`, `RENDER_FETCH_ATTRS`, `HREF_FETCH_TAGS`,
`CLICK_FETCH_ATTRS`), the strip lists (`FORBID_TAGS`, `FORBID_ATTR`), `isEventHandlerAttr`, `STYLE_SCRIPT_RE`, and
the `</style` test (`styleEndAt`, `endsStyleEarly`). `remote-ref.js` requires it; `sanitize-slide-html.mjs` and
`sanitize-style-text.mjs` default-import it and re-export the names their importers already used, so no caller
changed. A test pins that each consumer holds the table's own objects, not a copy.

Two things differ from §1, and both are forced:

- **The address question is not re-exported.** The table requires nothing, because three loaders take it by
  inlining its body: the docs dev server (`vite-cjs-lib-dev.mjs`, which inlines only require-free siblings), the
  code door's sanitizer page and the function-plot capture page. Re-exporting `isRemoteRef` would make it require
  `media-sources.js` and break all three. The address facts stay where they already were the one table:
  `media-sources.js`: `isRemoteRef`, and `webOrigin`, which is the renderer's actual web-image test (moved there in
  S1, below).
- **Two pages evaluate the sanitizer's TEXT.** The code door's page (`code-door-worker.js`) and the capture page
  (`locked-figures.js`) used to need `sanitize-slide-html.mjs` to import nothing. It now imports the table, and
  `lib/core/policy-page-script.js` swaps that one line for the table's body, refusing loudly if the line changes.

Evidence: `npm run identity:check -- --strict` against `origin/main`, 443 decks paired, 0 differ, lint identical,
39 stylesheets identical. Five decks exported as `.html` and `--player` before and after (the web-image demo, a
Mermaid deck, the plugin sandbox tour through the code door, the export-fidelity deck, the baseline gallery):
byte-identical except one Mermaid Gantt's "today" line, which moves with the clock (identical once that line is
masked). The scanner's fuzz in Chromium, WebKit and Firefox (2,000 inputs each, `reading` composition and `--wide`):
0 leaks in each, recorded in the PR. **What S0 does not do:** lint does not read the table yet (S1 needs only the
address facts), so the table stops drift on its lists, not on which source construct fetches. That is S2's
differential's job. A test pins that remote-ref.js's `FETCH_ATTRS` and the slide sanitizer's three exports are the
table's own objects; the scanner's other sets are not exported, so S3's census rule is what catches a copy of them. The Studio on the dev server loads
`content-policy.js` over `/@fs` and renders with no console error.

## S1, as built (2026-11-04)

`web-image` (lint-core rule 12d, a warning) fires on a Markdown image, an `![bg]` background, an image written through a
reference definition, and an image in the chrome: a front-matter `header:`/`footer:` (reported once, at its line) or a
slide's `<!-- header: … -->` comment. It reads the source with the engine's own Markdown parser (`boundaryParser`), so a
link, a code span, a fenced example and a speaker note are not images, and a reference resolves across slides as the
render resolves it. Chrome is read the engine's way too: `readDirectiveComment`, values parsed inline with no
references, and a directive comment inside a paragraph ignored, because the engine's directive pass never sees one.

Its address question is the renderer's, not `isRemoteRef`: `blockWebImages` refuses an address whose `webOrigin` the
reader has not allowed, and `isRemoteRef` also says yes to `file:` and `blob:`, which the renderer does not block. So
`webOrigin` moved, unchanged, from remote-ref.js into `media-sources.js`, and remote-ref.js re-exports it. Requiring
remote-ref.js from lint-core instead would have added both scanners to lint: +16.5 KB gzip, measured.

Evidence: on the 445 decks `examples/`, the galleries and the baseline decks hold, lint and the renderer, each run
alone, agree on 444. The one difference is two Mermaid diagram addresses (`plugin-sandbox-tour.md`), which the renderer
blocks and no S1 rule covers: S2's. `lint:deck --all` finds three hits in 491 files, all deliberate web images (the
`web-images` demo's two, and `styles-device-check.md`'s "A blocked web image" slide); both decks are on
`tools/lint-subject-decks.js` for `web-image`, because the web image is what they show. A warning still fails
`lint:deck --strict`, the repo's own deck gate, so every future demo of a web image needs that entry.

Review (red team, inversion, checker, 2026-11-04) found and this PR fixed: a crash on CR-only line endings, a miss in
table cells (a cell's inline token has no line map), a front-matter finding numbered slide 1 instead of 0 (the editor
put its mark on the wrong line), a warning on every `![bg]` of a slide where the engine draws only the last, and a
line fallback that could land on a code span. **Not covered, and S2's:** a `backgroundImage:` front-matter key or
directive, `@video{… poster=…}`, raw `<img src>`, a Mermaid label (the renderer blocks each); a duplicated
front-matter `header:` (the engine reads the last, lint the first); an address at the site's own origin, which the
Studio loads and lint still warns on. A unit test pins the agreement on a seeded
deck with the chrome cases. `lintCoreGz` +776 B (126,438 to 127,214 against a 127,248 ceiling, the gate's own hash
fixing), declared in `security-spine-web-image` (folded into `docs/route-budget.history.md`); that leaves S2 34 B, so S2 needs the ceiling
raise D5 allows. `lint:deck --all` takes 7.8 s over 491 files with the rule.

## S2, as built (2026-11-04)

Lint reads raw HTML and CSS from the SOURCE with the renderer's own readers and asks the renderer's own table.
`findWebMarkup` (lint-core rules 12e to 12h) takes every `html_block` and `html_inline` token the engine's Markdown
parser makes, every Mermaid fence, the front matter's `style:` and `backgroundImage:`, and each `backgroundImage`
directive comment, and reads them with `scanHtml` and `cssRefSpans`. The rules:

| Rule | Fires on | The table's fact |
|---|---|---|
| `web-image` (S1's, more sources) | `<img src>`, `srcset`, `<video poster>`, SVG `<image href>`, `<link href>`, a refresh `<meta>`, an SMIL `href`, `<base href>`, a `style`/`<style>`/paint `url()` or `@import`, `backgroundImage`, the front matter's `style:`, a Mermaid address | `WEB_MEDIA`, `MEDIA_FETCH_ATTRS`, `RENDER_FETCH_ATTRS`, `HREF_FETCH_TAGS`, `URL_PAINT_ATTRS`, `SMIL`; `webOrigin` |
| `web-request` | `ping`, `action`, `formaction`, `attributionsrc` to another site | `CLICK_FETCH_ATTRS` |
| `stripped-markup` | `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<input>`, `<base>`, `on…=`, `javascript:`, `srcdoc`, a `style` holding script | `ACTIVE_STRIPPED_TAGS`, `isEventHandlerAttr`, `isScriptUrl`, `FORBID_ATTR`, `STYLE_SCRIPT_RE` |
| `style-ends-early` | `</style` in the front matter's `style:` | `endsStyleEarly` |
| `markup-unsure` | an `unsure` span from `scanHtml` | the reader's own fact |
| `video-web-poster` (the video plugin's) | a `poster=` from another site on a drawn `@video{…}` | `webOrigin`, through a new `ctx.webOrigin` |

Each finding carries the exact `address` (or, for `stripped-markup`, the `construct`), so the differential compares
addresses, not sites.

**What moved, all unchanged.** The readers went from remote-ref.js to `lib/core/web-ref-readers.js` (`cssRefSpans`,
`remoteCssRefs`, `scanHtml`, `rawTextEnd`, the entity decoder, `mermaidRemoteRefs`, `refreshTarget`); remote-ref.js
re-exports every name. The element and attribute sets the scanner kept privately (`WEB_MEDIA`, `MEDIA_FETCH_ATTRS`,
`URL_PAINT_ATTRS`, `SMIL`) and the vendored-script list went into `content-policy.js`, so the linter reads the same
objects. `npm run identity:check -- --strict` against `origin/main`: 443 decks paired, 0 differ, lint identical, 39
stylesheets identical.

**Three choices.** (1) `<style>`, `<link>` and `<meta>` are stripped by the sanitizer too, but `stripped-markup` does
not name them: an author writes a `<style>` block as deck CSS, which the CLI export keeps, and a `<link>` or a refresh
`<meta>` is a fetch, which `web-image` names. (2) A `<script src>` naming one of Lattice's vendored builds, with no
inline body, is not reported: it is the documented way to draw diagrams in a Marp preview outside Lattice, and the
preview draws them itself. (3) A Mermaid address is worded as "names an address on another site", not "loads": the
renderer reads a diagram's whole text and counts every address in it, a `click` link included.

**The acceptance test.** `test/unit/authoring/security-spine-differential.test.js` seeds one deck with every family and
the near misses (a link, a code span, a fenced example, a comment, an attribute selector, `sample:` and `data:`), then
runs each consumer alone: the engine renders it, `blockWebImages` (with `fonts`, so every refusal is counted) lists the
blocked addresses, and the slide sanitizer (DOMPurify on jsdom) strips what runs. Lint's addresses equal the
renderer's, 21 of them, and lint's stripped constructs equal the sanitizer's removals per construct. Its failing arm:
with lint's refresh-`<meta>` branch disabled, the test fails, naming `https://refresh.example/`. The repeated
front-matter `header:` is read the last, by both.

**After the inversion review (2026-11-04).** Two gaps it found are fixed and seeded in the differential: a `<style>`
inside `<svg>` (every design tool's logo export) raised a false `markup-unsure` and hid its web addresses, which the
renderer reads through its no-parser branch; lint now reads that text the renderer's way, and stays silent on a clean
one. And every directive the engine writes into a slide's `style` as a custom property (`color`, `backgroundColor`,
`backgroundPosition` …, read from `lib/core/meta-keys.js`), in a comment or the front matter, is read as CSS, not only
`backgroundImage`. Not fixed: an `<iframe src>` to another site raises both `stripped-markup` and `web-image`, both true.

**After the checker and the red team (2026-11-04).** Lint read the front matter its own way (top-level keys, the last
wins), and two consumers read it differently: the engine's `parseFrontMatter` trims each line, so an indented key is a
directive, and the CLI export's `readGlobalStyle` pastes the FIRST `style:`, at any indentation, quoted or a `|` block.
Lint now asks each: directives through `parseFrontMatter`, and `style:` through `readGlobalStyle`, which moved from
lib/export/export-scaffold.js into lib/core/front-matter-style.js so both read it. A `style:` address gets its own message:
the export pastes it and the page's content policy refuses the load. The differential seeds both, and a `srcset` whose
web candidate is second.

**What lint still cannot see.** An address at the site's own origin, which the Studio allows (`withOwnOrigin`): lint
reports it, the safe direction, and says so in `spec/diagnostics.md`. Markup the ENGINE writes (§3).

On the corpus: `lint:deck --all --strict` is clean over 491 files. The new rules fire on two decks, both reviewed: six
vendored `<script>` tags in three galleries (choice 2), and two Mermaid `click` links in `plugin-sandbox-tour.md`, the
two addresses S1 found the renderer blocking and no rule covered; that deck is on `tools/lint-subject-decks.js` for
`web-image`, because its "clickable task" slides show exactly that. Cost: `findWebMarkup` takes 107 ms over the 458
decks lint reads (a full lint of them takes 2.9 s); `lintCoreGz` 127,214 to 140,683 B (+13,469), and the ceiling moves
by that amount (`docs/route-budget.history.md`, D5).

## P2, the declaration channel, as built (2026-11-04)

`cssRefSpans` gains an opt-in `decls` fact (css-ref-reader.js): each span says which declaration or descriptor it sits in
(`decl`: a custom property as written, any other name lowercased, '' in a selector or an at-rule prelude) and whether it
is inside a function (`inFunction`). The reader reads it from the stretches its tape skips (names, `:`, `;`, comments),
with `;` and `:` inert inside a `(` or `[` block, and the first name of a declaration naming it. The two refusal readers
#3024 left out move onto it:

- **css-scan.js `findAddressStrings`** (the palette, layout and package gates): url targets, `image-set()` strings and an
  address-shaped string in a custom property or `@property` `initial-value`, now read from the spans.
- **door-attr.mjs `cssRefTargets`** (the code door): every url target, every string inside a function, and an
  address-shaped string in a custom property or `initial-value`.

Their shared "is this string a network address?" test (`ADDRESS_START`, copied in both) moved into `content-policy.js`
as `isAddressString`. `lib/core/web-ref-readers.js` became a factory that requires nothing (the parsers handed in, as
css-ref-reader.js does): S2's version required its parsers, which broke the two loaders that inline remote-ref.js's
require-free siblings, the docs dev server and the code door's sanitizer page (found in this change, before merge).

**A door bypass the red team found, and fixed.** `attrRefTargets` read a value with `cssRefTargets` only when it held a
literal `(` or `--`. CSS reads `\2d\2d q`, `-\-q` and `\2d-q` as the custom property `--q`, so a package's
`\2d\2d q:"https://…"` passed the door, and Chromium, WebKit and Firefox fetched it through a child's
`image-set(var(--q) 1x)`. Old and new door alike; the renderer's scanner still blocked a web address there by default, so
this was a bypass of the door layer. The door now reads any value holding a backslash too (test/unit/cli/code-door.test.js).

**A gate bypass, found and fixed.** The oracle below found a sheet both the old walk and the rebuilt reader let through, in
all three engines: an address-shaped string inside `image()` in an `@font-face` `src`. `findAddressStrings` now also
reports an address-shaped string inside any function (kind `function`). The address shape is the test, so
`format("woff2")` and `type("image/png")` stay text; no shipped stylesheet (193) has a hit.

**Evidence.** `test/unit/core/css-decl-readers-differential.test.js` holds both against the walks they replaced (frozen
in `tools/segno-legacy/`) as decisions, over the 193 shipped stylesheets and two fuzz seeds: every refusal stands except
one inside a `[…]` block, which CSS reads whole (26 such inputs on seed 7), and no shipped sheet changes its verdict. Its
failing arm: with the channel's `decl` assignment disabled, four of its six tests fail. The browser oracle,
`tools/fuzz-css-decl-readers.mjs`, loads each CSS input of the web-reference fuzz as written (with consumers that read
`--q` and `--a` through `image-set(var(…))`), and, for the door, each declaration cut from them as a `style` attribute,
rechecked alone. "The whole gate" is `findCssExfil`: the address reader with its keyword rules (`@import`,
`expression()`, a script scheme).

| Seed | Engine | Sheets that fetched | Let through by the whole gate, old / new | Declarations that fetched | Let through by the door, old / new |
|---|---|---|---|---|---|
| 7 | Chromium 141 | 138 of 1,482 | 0 / 0 | 253 of 2,845 | 0 / 0 |
| 7 | WebKit 26 | 147 | 0 / 0 | 283 | 0 / 0 |
| 7 | Firefox 142 | 136 | 0 / 0 | 248 | 0 / 0 |
| 11 | Chromium 141 | 131 of 1,530 | 0 / 0 | 265 of 3,062 | 0 / 0 |
| 11 | WebKit 26 | 150 | 0 / 0 | 308 | 0 / 0 |
| 11 | Firefox 142 | 130 | 0 / 0 | 260 | 0 / 0 |

These are the second run. The first put `--q` and `--a` in one consumer declaration, which is invalid at computed-value time
when either is undefined, so an input defining only one fetched nothing (the red team): it saw 108 sheets and 194
declarations on Chromium seed 7, about a quarter fewer. The fuzz holds no escaped custom-property name, which is how the
door bypass above went unseen; test/unit/cli/code-door.test.js pins that case.

The fuzz spells each address around the beacon's port, so a run's inputs differ with the port. The first run, before
the `image()` fix, held the `image()` sheet (seed 7, f7-2503): it fetched in all three engines and passed both the old
gate and the rebuilt one. The unit test pins that case. Read alone, the address reader lets through one sheet the old walk
refused, in every engine: an `@import "…"`, which the keyword rule refuses; the old walk named it only by misreading
where a string holding a raw newline ends. **What P2 does not do:** `slide-camera.mjs` `CSS_URL` /
`REL_URL` (what a picture export inlines) stays as it was; moving it changes export bytes and waits on the owner's sign-off
(followups.d/3024).

## S3, the census, as built (2026-11-04)

`checkSecuritySpineCensus` in `tools/check-ownership.js` (run by `build:check`; no CI job or step added) counts four
shapes in every shipped source file under `lib/` and `docs/src/` (tests, generated and vendored files aside), outside the
spine's own files (`content-policy.js`, `media-sources.js`, `web-ref-readers.js`, `css-ref-reader.js`,
`html-ref-reader.js`, `css-image-set-block.js`):

| Shape | What it catches |
|---|---|
| `url-reader` | a regex that reads `url(` |
| `attr-reader` | a regex that reads an address attribute (`src=`, `href=`, `srcset=`, `poster=`, `background=`) |
| `style-closer` | a bare `</style` search, the table's `endsStyleEarly` written again |
| `list-copy` | a literal list of three or more names, most of them from one table list (fetch attributes, stripped tags, media elements, paint attributes) |

Each count is held exactly to `SANCTIONED_SPINE_READERS` (file, shape, count, why): a new hit fails, and so does a stale
entry. **Day one holds 56 entries, not the one §4 expected**: the census found every regex reader in the tree, not only
the ones R4's hand-kept list named. Each says why it is not the spine's, in one of four kinds: it reads text the engine
itself wrote in a fixed shape (18), it refuses on any `url(` and so fails closed (9), it reads Lattice's own font,
`data:` or runtime references (13), or one of 13 others: the renderer's own element sets, one lint rule's script test,
and the readers that decide something on an author's text, each naming its follow-up (one is lint's own prefilter): `slide-camera.mjs` (followups.d/3024, waits on export sign-off), the Studio export's
`deck-export.js`, `pane-css.js`'s raw-text closers, and the hints in `web-image-hint.ts` and `inline-url-media.mjs`
(followups.d/3022). lint-core's Markdown image regexes, the one entry §4 named, are gone: S1 reads Markdown with the
engine's parser.

The checker and the red team found spellings the first cut missed (`URL\(` with `i`, `url[(]`, `url\x28`, `\ssrc=`,
`src="(.*?)"`, `src=(\S+)`, a `'</style'` string); each now counts, which added two readers of the engine's own `<img src>`
(bg-image.js, collage-stamp.js). A test pins that `run()`, the body of `build:check`'s ownership step, calls the census.
**Its failing arms** (`test/unit/tools/security-spine-census.test.js`): a regex reader and a copy of the fetch attributes
planted in a scratch tree each fail it; one more reader in a sanctioned file fails it; a stale entry fails it. A template
literal that WRITES `url(${u})` or `<img src="${u}">`, a comment, and a whole `<style>…</style>` matcher do not count.
The census takes 0.34 s per run.

**Known limits.** A regex built from pieces at run time, a list split across helpers, built by `split()` or keyed by tag
(`{ img: ['src'] }`), `.astro` files, and a reader written as a character scan are not seen; and a count cannot tell one
reader swapped for another in a file already sanctioned at that count. The census catches the shapes the tree has used.

## The picture camera, as built (2026-11-05)

`lib/core/slide-camera.mjs` (the one camera behind the PNG, JPEG and PDF photo layer, in the CLI and the Studio) reads
CSS with `cssRefSpans` now. Its three regex readers are gone: `REL_URL` (which relative `url()` it makes absolute),
`CSS_URL` (which pictures it fetches and inlines) and `layerUrl`'s pattern (which background a computed style draws).
The census holds 55 entries; the camera keeps one, the `list-copy` false match. `cssUrlSpans` keeps only what the
browser fetches: a `url` span outside an attribute selector that is a valid url token.

- **The fix.** `u\72l(` is a `url(` to the browser and to the camera now, so the picture draws instead of coming out
  blank. An address spelled with an escape (`url(https\3a //…)`) is fetched, and `urlSwap` writes the data over its span,
  since its literal text is not in the CSS. A `url(` inside a comment or a string is no longer fetched or rewritten.
- **What it reads.** The camera notes addresses from the sheet, the clone's inline styles and its `<style>` elements:
  the places the swap writes. The old reader matched the whole serialized slide too, so a picture address written as
  text on a slide was fetched and never used.
- **Bytes.** Picture export is byte-identical on the demo decks: `bg-on-any-slide.md` and `adaptive-image.md`, each
  in `color-mode: dark` and `light`, 32 of 32 PNGs identical before and after. Over the 193 shipped stylesheets the
  camera notes the same addresses, and the absolutized sheet differs only inside comments in 5 of them, where the old
  regex rewrote a `url(…)` written as prose (`test/unit/core/slide-camera-css-differential.test.js`, against the regexes
  frozen in `tools/segno-legacy/slide-camera-css.mjs`).
- **The browser oracle.** `test/integration/export/slide-camera.test.js` draws an escaped `u\72l(` background and an
  escaped address in Chromium. The old camera fails each assertion on its own; the new one passes both.
- **What the checker found, and fixed before merge.** (1) The Studio's picture-encode worker imports only `encodeCanvas`,
  yet a camera that loads the parser put it in the worker's bundle: 52 KB (10.3 KB gzip) where it was 14.8 KB. The PNG
  and JPEG writers moved to `lib/core/canvas-encode.mjs`, which the camera re-exports, and the worker is 14.7 KB (5.1 KB gzip) again. The worker and the encoder pool import it
  directly. The PDF composer still imports `encodeCanvas` through the camera, which keeps the camera a core file with a
  core consumer (`tools/structure.js` `CORE_SINGLE_CONSUMER_CEILING`); its worker bundle is the same 1,546,417 bytes
  either way, because its other imports already carry the parser. (2) The parser reads the 2.9 MB
  built sheet in about 49 ms where the regex took 2 ms, and the camera reads the page sheet once per slide, so
  `cssUrlSpans` keeps the spans of its last four texts over 4 KB: a later slide's read of the same sheet costs about 5 ms
  (Node, `dist/lattice.css`). (3) With an escaped address, the span pass runs before the literal pass, so an escaped
  `…a.png?v\3d 1` gets its own picture and not `…a.png`'s spliced inside it.

- **A Safari defect the raise loop found.** The camera keeps only valid url tokens (`isValidUrlToken`, css-ref-reader.js),
  and that test was a regex over each character of the token. JavaScriptCore gives up and answers false on an unquoted
  token of about half a megabyte (500,000 characters failed, 100,000 passed) and a quoted one of about a megabyte, so in WebKit the camera read a phone photo written inline as a `data:` URL as a bad url and did not draw
  it at its size: `export-photo-size.spec.ts` failed in webkit-tablet with a PowerPoint picture of 260,794 bytes against
  its 168,000 budget (it passes on main, where the camera's own regex never asked). `isValidUrlToken` is now a scan with
  the regex's answers (`test/unit/core/css-url-token-scan.test.js` holds the two to the same answer on hand cases and
  20,000 fuzzed tokens) that reads a 4 MB token in WebKit. Two other callers ask the same test. The player export
  (`inline-url-media.mjs`) returns early on a `data:` URL, so nothing it writes changes. The narrator
  (`prose-projection.mjs`) reads whether a background declaration is dropped. Run in real WebKit (Playwright) on a
  `background-image` holding a `data:` URL, main's `posterInStyle` found no poster for an unquoted 600 KB address and none
  for either spelling at 2 MB; this branch's finds it at 100 KB, 600 KB and 2 MB, quoted and bare, as Chromium does on both.
- **What the reader costs in a browser.** Timed in Chromium, WebKit and Firefox (Playwright) on the 2.9 MB built sheet,
  two runs each: the first read of a page's sheet takes 30 to 70 ms, and absolutizing it, which the camera does once per
  document, up to 128 ms in Firefox. Each later slide's read of the same sheet costs about 1.2 ms in Chromium, 4 to 5 ms
  in WebKit and 5 to 6 ms in Firefox, against the old regex's 1.5 to 4 ms; a 50-slide export in Safari pays about 0.1 s more. The spec passes in webkit-tablet and gecko.

## The Studio export, as built (2026-11-05)

`docs/src/components/studio/export/deck-export.js` reads each `url()` in a slide's computed style with `cssRefSpans`
(`computedUrlSpans`), in the two places it had its own regex: `valueWithoutWebUrls`, which swaps a web picture outside
the deck's allow-list for the hatch before the capture, and `backgroundImageUrls`, which names the backgrounds to probe
for a missing picture. The media elements and the attributes on them that the sweep reads now come from the policy
table (`content-policy.js` `WEB_MEDIA` and `MEDIA_FETCH_ATTRS`), not a per-tag list of its own. The census holds 54
entries.

- **The fix.** A `content` value that only spells `url(https://…)` inside a string keeps its text; the old regex
  matched it and set `content: none`. An escaped address in a computed value is decoded as the browser decodes it.
- **Bytes.** The Studio's PDF export of a four-slide deck (a full-bleed picture, a picture beside the text, and a web
  picture the deck has not allowed) is identical before and after, in `color-mode: dark` and `light`, except the
  export's own `/ModDate`. Every page rasterizes to the same pixels. That deck's `::after` with a `url(` in its
  `content` string draws in neither export (the scoped `<style>` does not reach the capture), so the `content` fix
  is held by the unit test (`deck-export.test.ts`, with the old regex as the failing arm), not by the render.
- **The attribute table.** `web-sweep.test.ts` pins each element and attribute the sweep reads, so a change to
  `WEB_MEDIA` or `MEDIA_FETCH_ATTRS` shows up as a changed verdict there. The sweep reads a few attributes the old list
  did not (`video srcset`, `img poster`); none fetches, and the restore puts each back.
- **Review.** The red team ran every computed-value shape it could build (`image-set()`, `cursor` lists, `content`,
  `filter`, `shape-outside`, hostile addresses) through Chromium, WebKit and Firefox and found no web picture the old
  sweep replaced that the new one lets through. It found a pre-existing leak off this change, logged as
  `followups.d/3022-p2-export-probe-fetches-web-backgrounds.md`.
- **Sign-off.** Moving this reader changes export bytes only for the spellings above, so the dark and light renders go
  to the owner with the merge ask (CLAUDE.md, Quality Bar). The camera's move (above) does the same.

## The export's missing-picture probe, as built (2026-11-05)

`recordUnreachableAssets` (`docs/src/components/studio/export/deck-export.js`) names a background the export lost by
setting `new Image().src` to it in the capture frame. It now skips any address whose `webOrigin` is set and not on the
frame's allow-list, the same list and the same fail-closed default (no list, no web origin) the capture sweep reads
(`allowCaptureWebOrigins`, which `createCaptureFrame` calls). A relative path, `data:`, `blob:` and an allowed origin are
probed as before.

- **What it was.** The probe ran before the sweep and checked nothing, so every web background in a slide's computed
  style was requested. In Chromium, WebKit and Firefox (Playwright), a probe from a `srcdoc` frame with no policy made
  one network request for a web picture. The same probe in a frame that carries the export's policy
  (`subresourceCspMeta`) made none, but failed, so the export named the address as a missing picture although the capture
  draws the hatch for it on purpose.
- **What reaches it.** In the real Studio, each authored channel tried here rewrites or refuses a web background
  before the probe reads it: `![bg](…)`, a `style:` rule and `<!-- _backgroundImage -->` come out as the hatch, and
  Fabricate refuses a layout whose CSS names one (`css-url-remote`). The THEME's CSS does not: the Studio fetches it
  (`/playground/v/<hash>/themes/<name>.css`) and the capture frame takes it as written, guarded by the frame's policy
  alone. So a palette that names a web background reaches the probe.
- **The failing arm, on the real surface.** `docs/e2e/export-missing-image.spec.ts` "the export never names a web
  background the deck has not allowed as missing" serves the real palette sheet with one rule added that names a web
  picture, and drives the Studio's real PDF export. With the old `deck-export.js`, the toast said "the file ships
  without: …, https://tracker.example/pixel-9c1e.png" in Chromium (`desktop`), WebKit (`webkit-tablet`) and Firefox
  (`gecko`); Firefox named only that address. With the fix, all three pass and no request reaches the address. The
  unit tests in `deck-export.test.ts` hold the allow-list itself, the allowed origin and the site's own.
- **Closed on 2026-11-06** (the next section): the properties and elements neither the sweep nor the probe reads were
  each measured in three browsers. The frame's policy refuses each one, and no sweep could stop one.

## The export's web sweep, measured (2026-11-06)

The follow-up the probe fix left (`followups.d/3022-p2-export-probe-fetches-web-backgrounds.md`, deleted with this
change) named the properties the capture's web sweep (`sweepWebRefsForCapture`, `WEB_URL_PROPS` in
`docs/src/components/studio/export/deck-export.js`) does not read: `-webkit-box-reflect`, `mask-border-source`,
`-webkit-mask-box-image-source`, SVG `fill`, `stroke`, `marker` and `clip-path` naming a web `url()`, and SVG `<feImage>`
and `<use>` `href`. Its "done when" offered two outcomes: the sweep reads the property, or the property is shown not to
fetch. **Neither holds, and this change closes it on a third: the browser does fetch most of them, no sweep can stop
any of them, and the capture frame's policy refuses every one.** So the sweep reads no new property, and the guard
this change adds is on the policy.

**The oracle.** A page on one origin builds an `<iframe srcdoc>` with **no policy**, as the capture frame would be
without `previewCspMeta`, and lays out one slide per case. Each address points at a second origin that logs every
request. A CSS case names its property in a rule that matches only under `.lattice-exporting`, the class
`withCaptureFixups` adds; an attribute case (`fill="url(…)"`, `<feImage href>`) is in the markup. Playwright 1.56:
Chromium (build 1243), WebKit (2215) and Firefox (1495). Each engine reuses a loaded picture across frames even under
`Cache-Control: no-store`, so a claim about one step holds only when that step's arm has an address of its own; the
checker's rerun with one address per arm is what the second bullet below rests on.

| Property, as a palette or deck can write it | The frame requests it (Chromium / WebKit / Firefox) |
|---|---|
| `background-image` (listed; the control) | yes / yes / yes |
| `-webkit-box-reflect: below 0 url(…)` | yes / yes / no (unsupported) |
| `mask-border-source` | no / yes / no |
| `-webkit-mask-box-image` (its `-source`) | yes / yes / no |
| SVG `fill`, as an attribute and as CSS | yes / no / no |
| SVG `stroke` | yes / no / no |
| SVG `marker-start` | yes / no / no |
| `clip-path`, on SVG and on HTML | yes / no / no |
| SVG `mask` (sets `mask-image`, which is listed) | yes / yes / yes |
| `filter: url(…)` (listed) | no / no / no |
| SVG `<feImage href>` | yes / yes / yes |
| SVG `<use href>` (cross-origin) | no / no / no |

- **The real Studio agrees.** With the capture frame's policy removed, the Studio's own PDF export requests, from a palette
  carrying one rule per CSS property and a slide with an `<feImage>`: in Chromium `box-reflect`, `clip-path`, `fill`,
  `stroke`, `marker`, `mask`, `mask-box-image` and the `<feImage>`; in WebKit `box-reflect`, `mask-border`,
  `mask-box-image`, `mask` and the `<feImage>`; in Firefox the `mask` and the `<feImage>`. The renderer deletes a
  `<use href>` naming another site before the frame sees it.
- **No sweep can stop a request.** A palette's rule applies from the frame's load, so the frame asks for its picture when
  it first lays the slide out, before any export code runs. And resolving a computed `url()` starts its load: with one
  address per arm, an element whose rule starts to apply and is hidden in the same task makes no request, and the
  same element read with `getComputedStyle` first makes one, in all three engines. The sweep reads the value before it
  replaces it, so for its own listed `background-image` as for the rest, the load has started.
- **The camera requests no web address** (read from the code, not from the oracle). It draws the slide as an SVG image,
  which loads no subresource, and its only fetch is `toDataUri`, which in the Studio (`studioDataUri`) refuses another
  origin before any request. One request does come from the sweep: it swaps an `<img src>` for the placeholder and
  puts the address back afterwards, and Chromium and WebKit load it again. That repeats an address the frame had
  already requested, and the policy refuses it like the first.
- **What stops them is the frame's policy.** `createCaptureFrame` builds every capture frame through `buildSrcdoc`, whose
  `csp` defaults to on, and no caller passes `csp` (the Print panel's two frames included). So the sweep's job is the
  drawing: the hatch where a disallowed web background was, `auto` for a `cursor` and `none` for the other listed
  properties, the picture the policy gives. Reading the unlisted properties too would change export bytes for decks
  that name them and save no request.
- **The guard, on the real surface.** `docs/e2e/export-missing-image.spec.ts` "the export requests no web picture through
  a property the sweep does not read" serves the real palette sheet with one rule per CSS property above, each naming its
  own address, plus a slide with an SVG `<feImage>`, and drives the Studio's real PDF export in Chromium (`desktop`),
  WebKit (`webkit-tablet`) and Firefox (`gecko`). It asserts that no request reaches any address. Each property is
  held in the engines that request it (the table): `mask-border-source` only in WebKit, the SVG paint references and
  `clip-path` only in Chromium. With `buildSrcdoc`'s `csp` default turned off, it fails in all three, naming the
  addresses listed above.
- **A defect on the same path, fixed here.** The checker found that a palette with any web picture the deck has not
  allowed made every export toast "the export could not load every image", in a deck with nothing missing. The camera
  reads every `url()` in the page's CSS through `studioDataUri`, which refuses the address, and `shootSection` counted
  each refusal as a lost picture: the same harm the probe fix above removed from the probe. Both now read one rule,
  `refusedWebAddress` (the frame's allow-list, failing closed), and a refused address is not counted. The guard above
  asserts the toast has no such warning; before the fix it failed in all three engines with "PDF ready — but the export
  could not load every image". A real missing picture is still named (the spec's two older tests pass in all three).

## The last census readers, decided (2026-11-05)

The four readers the spine's follow-up left (five entries; `followups.d/3022-p2-security-spine-s0-s3.md`, deleted with this change) are each moved or kept with a reason
in `SANCTIONED_SPINE_READERS`. The census holds 53 entries. The measure that decided three of them: **the engine the
browser loads carries neither spine reader** (only the lint bundle does). The CSS reader would add 5.1 KB gzip
(`css-ref.generated.js` 2,570 B, `css-ref-reader.js` 2,069 B, `css-token-readers.js` 475 B) and the HTML reader 1.9 KB to
`engineJsGz` on every route. That metric sits 61.7 KB over its soft target, with 7.9 KB left under its ceiling.

| Reader | What it decides | Outcome |
|---|---|---|
| `pane-css.js` markup scan (`style-closer`) | which `<style>` blocks of a panes document get pane twins | **Moved to the reader's rules, held by a differential.** It keeps its own scan (bytes, above) but ends a tag name, a raw-text element and a comment where `rawTextEnd` and `scanHtml` do. The entry is retired: the closer takes the tag name as an argument, so the census's `</style` pattern no longer sees it, and the differential test is what holds it now. |
| `pane-css.js` `skipToken` (`url-reader`) | where an unquoted `url(` token ends, so the walk does not split it | **Kept.** It writes no address and decides no fetch; each block it writes goes through `sanitizeStyleText`. |
| `url-scheme.js` `cssUrlVerdict` (`url-reader`) | whether a `backgroundImage` directive's schemes are allowed | **Kept, and now fails closed by itself.** It refuses any backslash before its pattern reads, so `u\72l(javascript:…)` no longer depends on its caller's `realDeclValueIsSafe`. Render output is the same (that caller refused it already); the diagnostic now names the escape. |
| `web-image-hint.ts` (`url-reader`, `attr-reader`) | whether to count the deck's web images for the "Load them" strip | **Kept, fails closed.** A miss hides the strip and the images stay blocked. |
| `inline-url-media.mjs` `webPictureOrigins` (`url-reader`, `attr-reader`) | whether the export panel shows "Embed pictures from other sites" | **Kept, fails closed.** A miss leaves the placeholder, the export's default. The embed itself reads with `scanHtml` and `cssRefSpans`. |

- **What the pane differential found.** `test/unit/core/pane-css-style-blocks.test.js` builds the document
  `widenStyleBlocks` should write from `scanHtml`'s style elements and compares bytes, over 5,000 fuzzed documents
  (200,000 run once while fixing). The old scan (`tools/segno-legacy/pane-css-style-blocks.js`) disagrees with the reader
  on seven shapes, and each is a named case with the old scan as its failing arm: `<style-x>` read as a style element,
  `</styles>` read as its end, `<!-->`, `<!--->` and `--!>` not read as comment ends, a `<noscript>` (or `<iframe>`,
  `<noembed>`, `<noframes>`) body read as markup, and a `<style>` left open not widened. The closer itself
  (`rawTextClose`) equals `rawTextEnd` on 20,000 fuzzed tails.
- **Bytes.** The 14 shipped decks that render a pane (`examples/`, `exemplars/`, the baseline decks, the layout
  galleries) give the same HTML, hash for hash, before and after.
- **The scan's known limits**, named in the test: a `<style` inside another tag (an attribute value, or `</iframe<style>`,
  one end tag), a bogus comment (`<!x …>`), foreign content, and a double-escaped `<script>` (its text can get pane twins). There the scan can widen text that is not a style
  element, still through `sanitizeStyleText`, or miss one, leaving a pane unstyled. Neither writes markup the input did
  not hold.
- **Not done, and why.** Moving the two hints onto the lint rules' readers would put lint-core in the Studio's eager
  bundle or the export panel for a check that already fails closed. Moving `pane-css.js` and `url-scheme.js` onto the
  readers is the 5.1 KB (and 1.9 KB) above, on a metric already over its soft target. Either is a budget decision for
  the owner, not a security fix.

## The raster exports' reader pill, measured (2026-11-06)

`followups.d/3036-p3-raster-export-reader-pill-missing.md` (deleted with this change) reported that the Studio's images
and PowerPoint exports of a clipped slide lost the reader pill: `docs/e2e/studio-raster-export-marker.spec.ts` failed
both arms on every engine. **The exports were right and the spec's oracle was wrong**, the second outcome the follow-up's
"done when" offered.

- **The pill is in both pictures.** Pulled out of the real export zips (Chromium, `desktop`), the clipped slide's
  2560×1440 picture has the "Content clipped" capsule at its bottom center in both the images and the PowerPoint export.
- **The spec read a row under it.** `section > .marker-rail` (`lib/base/base.modifiers.css`) stands one spectrum-bar
  width above the slide's bottom edge, so `check:edge-shift` holds it still under every `spectrum-edge:`. On the
  2560×1440 picture the center column is non-white on rows 1400–1431, and the oracle read row 1437 (`height - 3`), the
  white strip under the bar. On the PDF arm's 50 dpi page the bar is about a pixel, so the same `height - 3` landed in
  the pill, which is why PDF and Print passed.
- **The fix is a resolution-free sample.** The bar and the capsule are both sized in frame units, so the oracle now
  reads 98.2% of the height: row 1414 of 1440 and row 265 of 270 (the images thumbnail, pill 261–268). Each arm also
  reads the same pixel on the slide that fits and asserts it is not the pill, so the check fails if the sample point
  drifts off the capsule or the capsule paints everywhere.
- **Measured.** Before: `--project=desktop`, 2 failed (images, PowerPoint), 3 passed. After: 25 passed across
  `desktop`, `mobile`, `webkit-phone`, `webkit-tablet` and `gecko`.

## The command palette's late row, fixed (2026-11-06)

`followups.d/3033-p3-palette-misses-a-row-added-while-open.md` (deleted with this change) was deferred as blocked:
the stale list reproduced only in the built Studio and the cause was not found. **The cause is cmdk 1.1.1's value
fallback.**

- **The mechanism.** cmdk's `useValue` takes an item's value from the first string among `[value, children, ref]`.
  `CommandPalette.tsx` passed no `value`, and each row's children are `[<Icon />, label]`, so cmdk read the row's
  `textContent`. A row that does not match the current search renders `null`, so a row that MOUNTS while a search is
  typed has no text, scores 0 against the search and stays `null`. A retype rescored it against the same empty value.
  Only a cleared search, which renders every row, gave it text, which is why reopening worked. Read in the real Studio:
  with the toolbar's Fix all enabled, the open palette's DOM held one `[cmdk-item]`, the lesson row.
- **The fix.** Every `CommandItem` in the Actions, Layout, Switch deck and Palette groups names its `value`, set to the
  text cmdk read before, so scoring and `data-value` are unchanged. The Learn group keeps its rows mounted for the same
  reason (its own comment) and now points here.
- **The guard, without a race (HARD RULE #32).** `docs/e2e/studio-palette-late-row.spec.ts` holds the lint core
  (`esm/lint.js`) at the network, types a deck whose only fixable finding is lint-core's card rule (the Studio's
  fallback count cannot add the row), opens the palette, filters to "Fix all", asserts the row is absent, releases the
  lint core and waits for the row with the palette still open. Before the fix: 5 failed, at the final wait, in
  `desktop`, `mobile`, `gecko`, `webkit-tablet` and `webkit-phone`. After: 5 passed.
- **The workaround it retires.** `editor-lint.spec.ts` `runFixAllFromPalette` opened, looked, closed and retried to dodge
  this. It now opens once and waits (10 passed with the new spec across the same five projects).
- **On the path, fixed here.** `command-palette.spec.ts` "the open search collapses the row into one menu" failed on
  `main` too: `getByRole('menuitem', { name: 'Present' })` also matched the newer "Present tour" item. It now matches
  exactly, and the spec passes on `desktop` and `tablet`.

## Decisions for the owner

All answered by the owner on 2026-11-03.

- **D1. Where lint reads. Answered: the source.** "Linting works on sources."
- **D2. Severity. Answered: a warning, never a block.** The renderer blocks; the linter explains.
- **D4. The census rule. Answered: yes.** Under this model it also catches a private copy of a policy
  list, not only a private reader.

- **D3. The sanitizer's lists move into the shared table. Answered: yes.** Asked first as "should the
  sanitizers report what they remove?", and re-asked when the model changed: the renderer reports to no
  one, so the question became whether the stripped tags, stripped attributes, event handlers and style
  tests move into `content-policy.js`, so the linter can warn on them. They do.
- **D5. Order and bytes. Answered: the table and the Markdown rules first, and the budget may rise.**
  S0 (the table) and S1 (Markdown-address warnings, no new bytes) ship first. S2 (the HTML and CSS rules)
  follows, and the owner is comfortable raising the `lintCoreGz` ceiling to make room. S2 measures the
  real cost in the Studio build and raises the ceiling by that measured amount, declared in
  `docs/route-budget.d/`. Loading the readers lazily stays off the table: it would break lint-core's
  "synchronous, shared by CLI, `validate()` and browser" contract (HARD RULE #7).

## Not decided here

- The exact wording of each warning and fix. That is S1's and S2's, against real decks.
- The CLI export's reader, which is the 2909-p4 follow-up.
