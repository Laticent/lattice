---
status: in-progress
summary: >
  Every slide title and pane heading has two forms. `text` is the plain words and is the title's identity: lens
  matching, search, PDF bookmarks, the browser tab, aria labels. `runs` is the same words in pieces, each with its
  marks, for display: the Studio outline, Present's section list, the motion sheet, the change card. Marks kept: em, s,
  code, u, sup, sub, mark. Bold is dropped, because it does nothing inside a heading. `text` is the runs joined, so the
  two cannot disagree. The runs come from the title kernel's own scanner, extended. Segno's inline pass gives the same
  answer, but it would add 7.4 KB gzipped to the lint core and about 10 KB to the Studio's eager JavaScript, and both
  ceilings have no room. Segno is the scanner's test oracle instead, on every heading in the repository, and the runs
  move onto Segno at P7. The UI draws runs as text nodes inside a fixed mark-to-element map, never as HTML.
companion:
  - ./2026-12-11-lente-deck-state-machine.md
  - ./2026-10-22-segno-deck-pipeline.md
  - ./2026-11-22-segno-completion-plan.md
---

# A title's text and its runs (2026-12-20)

**Asked.** The owner approved the design on 2026-12-20, in command center events `242e9ebb` and `dc37b7ff`: "yes, ship
4394 and start the runs session". A title the author styles, such as `## Revenue grew; *costs* grew faster`, should keep
its italics wherever Lattice shows it outside the slide.

## 1. The rule

Every slide title and pane heading carries two forms (`lib/core/slide-title.mjs`):

| Form | What it is | Who reads it |
|---|---|---|
| `text` | The plain words. This is the title's **identity**. | Lens matching, search, PDF bookmarks, the browser tab, aria labels, the lint |
| `runs` | The same words in pieces, each with its marks: `[{t:"Revenue grew; "},{t:"costs",m:["em"]},{t:" grew faster"}]` | Display only: the Studio outline, Present's section list, the motion sheet, the change card |

- **Marks kept:** `em` (italic), `s` (strikethrough), `code`, `u`, `sup`, `sub` and `mark`.
- **Bold is dropped.** A heading is already bold, so `**x**` changes nothing there. Its words stay; its mark goes.
- **`u`, `sup`, `sub` and `mark` exist only as raw HTML** (`<u>`, `<sup>`, `<sub>`, `<mark>`). Markdown has no syntax for
  them. Any other tag is dropped and its words stay, as plain text.
- **`text` is the runs joined**, whitespace collapsed. The two forms come from one scan, so they cannot disagree.
- **PDF bookmarks and the tab stay plain.** They read `text`.
- **Safe.** The UI draws runs as text nodes inside a fixed map from mark to element (`em` → `<em>`, `code` → `<code>`, and
  so on). It never sets `innerHTML` from a title, so runs add no sanitizer sink (HARD RULE #22).

## 2. Which parser produces the runs

The command center asked for the choice from measurement. Segno's markdown model
(`@laticent/segno-languages/markdown`) matches markdown-it token for token, and the Segno pipeline's goal is one parse
for every reader. So Segno was the first choice, if it met two constraints: the lint isolation
(`tools/build-playground.js` `assertLintParserIsolated`), and linear time with a bench (HARD RULES #32, #19).

Measured on `main` at `5ef13d7`, with a prototype that builds runs from Segno's inline tape:

| Question | Segno inline pass | The kernel's scanner (`clean`) |
|---|---|---|
| Agrees on the repository's 20,864 distinct headings | reference | 20,784 agree; in all 80 that differ, `clean` is wrong |
| Typical title (`Revenue grew; *costs* grew \`faster\` than <u>planned</u>`) | 3.84 µs | 2.14 µs |
| Linear on 9 hostile shapes, 1k to 100k characters | yes, about 10× per 10× | yes, about 10× per 10× |
| Lint isolation | holds: Segno is fs-free and already in the lint graph (`slide-boundaries.mjs`) | holds |
| Bytes on the lint core | **+20,511 B min, +7,404 B gzipped** | the scan itself, under 2 KB gzipped |
| Bytes on the Studio's and home page's eager JavaScript | **+10,189 B gzipped** (#3599, `docs/src/lib/deck-language/deck-inline.mjs`) | the same scan |

1,809 of the 20,864 headings (8.7%) carry a mark or more than one run.

**Segno meets both constraints, but it does not fit the budget.** The Studio's `lintCoreGz` ceiling had 351 B left
after #4401, and the outline is on the eager path, so runs from Segno would cost every Studio and home page visitor
about 10 KB gzipped before P7 brings the inline pass onto that path anyway. Raising those ceilings is the owner's call,
and nothing about runs needs it now.

**Choice: extend the kernel's scanner to emit runs.** Segno is still the authority on what the answer is:
`test/unit/core/title-runs.test.js` checks the scanner's runs against Segno's, mark for mark, on every heading in
the repository and on 50,000 seeded random titles of inline syntax. The scanner never ships Segno, and Segno never ships in the lint. At P7, when
a render path reads Segno's inline pass, the runs move onto it (`followups.d/4405-p3-title-runs-onto-segno-at-p7.md`).

### What the 80 differences were

All 80 were `clean` defects, and all were on `main` before this change. By the branch's own corpus (20,873 headings,
with nine added since the measurement) it is 81; [misreads.md](./2026-12-20-title-text-and-runs/misreads.md) lists every
one, before and after:

- `clean` stripped tags before it read code spans, so a tag inside backticks vanished: ``` `<figure>` conversion ``` read
  "conversion", and ``` `lib/<name>.js` ``` read "lib/ .js". About 70 of the 80.
- It stripped every `*`, paired or not: `Split-* family` read "Split- family", and an unclosed `**` vanished.
- It read `[words](url)` inside a code span as a link.

The extended scanner reads the source the way the engine does, so these titles now read as the slide draws them. That
changes `text` for them. A lens names a slide by `text`, so a lens that names one of these titles by its old, wrong
reading no longer finds it, and the export refuses the lens rather than cutting the wrong slides. In the repository, 79 of the 81
are headings in docs. Two are slide titles, in `design/design-system.gallery.md` and
`examples/universal-tokens-p6-chart-cat.md` (`--chart-cat-*` kept its `*`), and neither deck has a lens.

## 3. How the scanner works

One left-to-right pass over the raw title, then CommonMark's emphasis pairing over the delimiters it found. Linear on
any line:

- **Escapes** (`\*`) become literal text.
- **Code spans** match a closing run of the same length, with markdown-it's backtick cache, so an unclosed run never
  rescans.
- **Raw HTML** is read by a scan of markdown-it's tag grammar (recheck calls markdown-it's own tag pattern
  exponential). `u`, `sup`, `sub` and `mark` open and close marks; any other tag is dropped. An autolink
  (`<https://…>`) shows its address.
- **Links and images** use CommonMark's bracket stack: a `]` looks back to the nearest open `[`, and a link's words stay
  while its address goes. An image gives its alt text, plain. A link closes the brackets before it, as CommonMark does,
  by raising a floor on the stack rather than visiting each bracket.
- **One delimiter list.** Every `*`, `_` and `~~` run goes into one list in source order. A link that closes pairs only
  the delimiters since its `[`, then drops them, so each is paired once. (The first cut kept a list per bracket and
  copied it up at each `]`: quadratic on `[*a ` repeated, and a stack overflow on `[` and 130,000 stars. The checker's
  review found it; the linear test now counts the module's own steps, which a copy cannot hide from.)
- **Emphasis** pairs `*` and `_` runs by the flanking rules, the rule of three and the openers' floor, so it never
  looks back past a floor twice. A pair of two is strong (dropped), a pair of one is `em`. `~~` pairs as strikethrough;
  a single `~` is text. Delimiters that never pair stay as text.
- **Most titles skip all of it.** A title with none of `` * _ ~ ` < [ \ `` is one run, read without the scan.
- **Cached on the raw string.** `clean` and `titleRuns` share one bounded cache, so the outline, the motion sheet and the
  lint read a title once.
- **Line endings** are read as markdown-it reads them: `\r\n` and a lone `\r` are line breaks.

**Entities stay as written**, as `clean` always read them: `## Alpha &amp; omega` is "Alpha &amp; omega" in `text`, while
the slide draws "Alpha & omega". Decoding named entities needs markdown-it's entity table, which neither the lint core nor
Segno carries; three headings in the repository have one. It is logged in `followups.d/4405-p3-title-runs-onto-segno-at-p7.md` with the move to Segno, and the
oracle reads entities raw on purpose so the two agree on everything else.

**One difference from markdown-it, on purpose.** When markdown-it meets a `[`, it scans ahead for the label's `]`, and
that scan leaves two caches set: its backtick cache and its "an HTML comment ran unterminated" flag. So in a title with
an unclosed `[` ahead of a backtick, or of an unterminated `<!--`, `<?`, `<!X` or CDATA, markdown-it can read a later code
span or comment as plain text. The scanner does not copy that side effect: copying it needs the lookahead itself, and an
approximation traded one set of differences for another. Measured on 1.2 million seeded random titles of inline syntax:
outside that class, 0 differences from Segno; inside it, about 1 title in 3,000 differs. No heading in the repository
falls in it.

**Flanking reads Unicode punctuation with the engine's `\p{P}` and `\p{S}`**, as `clean` always did, not with Segno's
`isPunct`. That one carries uc.micro's table, about 1.7 KB gzipped, so it matches markdown-it in every engine; the two
differ only at code points newer than uc.micro's Unicode, and only beside a `*` or `_`.

Measured in the `titles` tier of `npm run bench` (§4).

## 4. Numbers

Same machine, cold (each pass salted past the cache), median of 31 passes:

| Row | Before (`clean`, text only) | After (`titleForms`, text and runs) |
|---|---|---|
| 2,000 seeded titles, 1 in 10 marked | 3.3 to 4.3 ms | 3.3 to 5.1 ms |
| one hostile 10,000-character title | 0.9 to 1.2 ms | 0.6 to 2.0 ms |

About 2 µs a title either way, and the cache makes every later read of the same title free. The bench's `titles` tier
gates on work (titles, runs produced, titles that needed the full scan); `ms` and `p95` are the cost record.

Bytes on the lint core, measured by bundling its entry minified: +2,943 B gzipped (341,112 → 344,055), almost all of it
the scanner. CI's route-budget measures the routes; the Studio's `lintCoreGz` ceiling had 351 B of room, so this PR
asks the owner for a raise.
