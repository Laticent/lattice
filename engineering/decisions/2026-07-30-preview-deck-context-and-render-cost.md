---
status: proposed
summary: >
  Every Studio preview printed "1" as the page number because the engine numbers a slide by its
  ordinal position among the sections of the document it parses, and the previews handed it one
  sliced-out slide. The number was the only symptom loud enough to notice: the same slice was also
  dropping inherited running-global directives and the deck-scoped progress rail. Rendering the deck
  and displaying one section fixes all three but makes the preview's cost scale with the whole deck,
  so it is GATED: a deck with no paginate / running-global directive / divider / auto-glossary /
  `split-panel proof` run keeps the cheap slice path. (The proof entry was MISSING in the first cut —
  see the amendment at the end of this note.) Measured against origin/main on the real Studio at 4x CPU, the shipped default
  deck is faster on both axes (navigation 10.5 -> 7.9ms, typing 9.1 -> 7.9ms); a deck that opts INTO
  pagination gets much faster navigation (11.8 -> 6.9ms) and slower typing (10.4 -> 46.3ms gallery,
  9.8 -> 17.0ms prose) — a real regression on the opt-in path, closed only by step 3. Along the way:
  render() turned out not to be a pure function of its input (module-level chart <defs> counters, 24
  of 112 decks differing on a second render), fixed with a render-scoped kernel plus an anti-squat
  prefix for the hole determinism itself opened; the markdown-it parser is reused across renders,
  keyed on the resolved palette geometry (17% of a one-slide render, nothing on a 117-slide one); and
  structural gating is shown viable against 902 slides in 109 decks, 96.5% byte-equal after a
  mechanical cascade with a 2-slide bail set. Memory: +1.8MB settled, parity everywhere else. Also
  records six claims of mine that the measurements refuted, and five off-path defects logged not
  fixed.
---

# Deck-context preview renders — correctness, cost, and what the measurements actually said

**Status:** steps 1–2 landed on `claude/studio-preview-pagination-8tpodq`; step 3 (structural
gating) designed and shown viable, not built. **Date:** 2026-07-30.

This note exists because the investigation produced several findings that are more valuable than the
patch that prompted them, and because a series of my own claims along the way were wrong in ways worth
recording so nobody re-derives them. Six are called out in place: a Node-based perf table, "typing is
unmeasurable", the parser memo's headline number, the structural-gating residual, and two memory
"wins" that were instrument artifacts. Each was caught by a measurement or a review pass, not by
re-reading my own reasoning, which is the pattern worth keeping.

---

## 1. The bug, and the two it was hiding

Every Studio preview printed `1` as the slide's page number. The engine was right: it derives the
number from a slide's **ordinal position among the sections of the document it parses**
(`lattice_directives_apply`, `lib/engine/slides.js`), and takes no offset — the count *is* the
position. All three Studio preview surfaces sliced one slide out and rendered it alone, so "1 of 1"
was a truthful answer to the wrong question.

**The page number was the only symptom loud enough to notice.** The same slice was also silently
dropping:

- **inherited running-global directives** — a bare `<!-- header: … -->` applies to its slide *and
  every one after*, so a slice rendered without its predecessors lost the running header/footer;
- **the deck-scoped progress dot rail** — derived from the whole deck's dividers.

Both verified by rendering the same slide in-deck and alone. This is why "just suppress the number
in a single-slide preview" was the wrong fix: it addresses the one visible symptom and leaves the
class intact.

## 2. One authored slide is not one section

The first fix indexed the engine's sections with an index into the *caller's* authored slides.
Those counts diverge on decks that ship here:

| deck | authored | sections | cause |
|---|---|---|---|
| `examples/focus.md` | 11 | 14 | `_focusSteps` clones a slide into a section per step |
| `examples/split-headings.md` | 1 | 7 | `split: headings` divides at every heading |

Plus splitter disagreement: the engine's `splitOnHr` breaks on **any** markdown-it `hr` (`***`,
`___`, `- - -`, `---` with trailing spaces), while the Studio's `SEP_RE` (`/\n-{3,}\n/`,
`docs/src/components/studio/lint.ts`) matches only a run of three-or-more hyphens alone on a line
with nothing after it — so `***`, `___`, `- - -` and a trailing space all split for the engine and
not for the Studio. The result was the preview painting a *different slide* than the one selected — worse
than the wrong number, because a wrong number is visibly wrong and a wrong slide is plausibly
wrong.

**The root cause is two independent slide splitters.** The shipped guard fails closed around the
divergence; it does not reconcile it. Reconciling them is the follow-up I would rank above further
performance work, because it is the defect generator.

> **Resolved in Amendment 4 (2026-08-02)** — though not the way this sentence expected. The two
> splitters differ in KIND (token-level after a full parse vs text-level before the engine bundle
> loads) and stay two; what became single is the separator's DEFINITION, the arbiter that decides
> when they may disagree, and the alignment invariant. See "The two slide splitters, reconciled".

## 3. `render()` was not a pure function of its input

Several chart kernels mint SVG `<defs>` ids from sequences whose purpose is uniqueness *within* a
document. They were **module**-level — process-scoped, not render-scoped — so they climbed across
calls: **24 of 112 committed decks produced different bytes on a second render in one process**
(`gantt-fill-pass-1` → `-2`, `pie-wedge-1` → `-6`, `radar-area-1` → `-4`). Nothing broke visibly,
because an id and the references to it are minted together. One comment rested the design on "one
Node process per deck", which stopped being true when the docs site began rendering many times per
page.

Fixed by one render-scoped kernel (`lib/core/render-ids.js`) reset per render. **Exported bytes
unchanged**, verified by hashing the first render of **all 112 committed decks** in a fresh process
each, in a worktree at `origin/main` and in this tree: 112 of 112 identical
(`.scratch/hash-first-render.sh`). That is the CLI/export case by construction — one render per
process — so the check is the claim, not a proxy for it.

**Determinism has a price, and it needed a guard.** A predictable id is a squattable id: a deck can
declare `<radialGradient id="pie-wedge-1">` in raw HTML on an earlier slide, and SVG's
first-def-in-tree-order-wins rule then paints the real chart's wedges with the author's gradient
while its legend still reads correctly — a chart that lies. This was *already* possible, but only on
a process's FIRST render; from the second on, the climbing module counter moved the real ids aside by
accident. On the multi-render surfaces this change exists for, that accidental escape is gone, so the
collision became permanent. `resetRenderIds(source)` now probes the source and, when it finds a
minting family named there, shifts the whole namespace behind `lat-r<N>-` with N chosen as
`max(existing) + 1` — free by construction rather than by a loop that might return its own last
untested candidate, which is how `svgA11yNames.uniquePrefix` was broken once before. The probe reads
the DECODED id space too, because `id="pie&#x2d;wedge-1"` parses to exactly the id about to be
minted. No deck that does not name a family is affected, which is every committed deck — hence the
112-of-112 above. Found by the red team.

**Why it is load-bearing rather than tidy:** it is what lets a render cache be *guarded cheaply*.
`2026-07-15-incremental-per-slide-render-cache.md` guards its whole design with an
`incrementalRender === wholeRender` property test. That test is writable against a non-deterministic
renderer, but only by normalizing the drifting ids away first — and a normalizer broad enough to hide
this drift also hides real drift of the same shape, which is what the guard exists to catch. With
determinism the guard is a plain byte comparison. The §5 equivalence measurements below are that
comparison, and they are the concrete payoff: they were not meaningfully runnable before.

## 4. The performance model — and the claims I got wrong

> **Superseded in two places by Amendment 6 (2026-08-10), which re-measured every row below on one
> machine.** The `+73%` and `+345%` typing regressions in the table are **gone** — typing RENDER is
> now *below* this section's `main` baseline on all three decks. And the model this section rests
> on ("the fix is a gate, not a faster render", with the cost living in the engine) no longer
> describes the remaining gap: on a divider-heavy deck the engine is 4.0ms of a 27.1ms TOTAL, and
> the rest is the position-supply machinery's own whole-deck parses. Read this section as the
> record of how the problem was framed, then read Amendment 6 for where it landed.

**The cost axis is CONTENT, not slide count.** `main` renders one slide, so its typing barely moves
between a 40-slide prose deck and 40 gallery slides (9.8 vs 10.4ms). A deck-context render makes the
preview's cost scale with the **whole deck's content**, which is where the 4× spread comes from.

**So the fix is a gate, not a faster render.** A preview only needs the deck when the deck
contributes something to the shown slide: `paginate`, a running-global directive comment, a divider
that drives the progress rail, `glossary: auto`, or a `split-panel proof` run. `needsDeckContext`
tests exactly that and renders the slice otherwise — and the slice path is now *cheaper than it was on `main`*, because the parser
memo makes a one-slide render cheaper (§4, wrong claim 3). **`paginate` is default-OFF and none of
the three shipped Studio decks sets it**, so the gated path is the common case, not an edge one.

Measured on the real built Studio at 4× CPU by `docs/e2e/studio-preview-perf.spec.ts` — the SAME
spec run against a worktree at `origin/main` and against this branch, serial, one worker (three
throttled Chromiums in parallel workers inflate every number). TOTAL p50, 40 slides:

| deck | interaction | `main` | this branch | |
|---|---|---|---|---|
| **default** (no `paginate` — the shipped shape) | navigation | 10.5ms | **7.9ms** | **−25%** |
| **default** | typing | 9.1ms | **7.9ms** | **−13%** |
| prose, `paginate: true` | navigation | 10.7ms | **6.0ms** | −44% |
| prose, `paginate: true` | typing | 9.8ms | 17.0ms | **+73%** |
| gallery, `paginate: true` | navigation | 11.8ms | **6.9ms** | −42% |
| gallery, `paginate: true` | typing | 10.4ms | 46.3ms | **+345%** |

Read it as two regimes:

- **The default deck is faster on both axes** — the gate declines the deck render and the parser memo
  makes the remaining slice render cheaper than `main`'s was. This is the case the product ships.
- **A deck that opts INTO pagination pays for its own correctness on the typing path.** Navigation
  gets much faster (a whole-deck memo turns every rail click into a hit); typing cannot be helped by
  a memo, because the markdown changed and it misses by construction. 46ms on a 40-slide gallery deck
  is over `createFrameScheduler`'s 50ms heavy threshold's doorstep and is the honest cost of showing a
  true page number today. **Closing it is step 3 (§5), which is designed and not built.** Until then,
  paginated heavy decks are slower to type in than they were, and that is a real regression stated
  plainly rather than averaged away.

**Wrong claim 1 — a Node-based table.** An earlier version of these numbers came from a harness
that was warm-up-contaminated (ascending sizes, one warm-up — producing a non-monotonic 40-vs-60
inversion) and fence-blind (splitting on `\n---\n` cuts inside a mermaid block's own front matter,
mislabelling every size). Node engine time was the wrong instrument for a question about a browser
surface.

**Wrong claim 2 — "typing is unmeasurable because CodeMirror rejects synthetic keys."** False. The
editor is simply **off-screen** in the Studio's default Read posture, so `focus()` was a no-op and
every input method failed identically — click, `focus()`+type, CDP `Input.insertText`,
`view.dispatch`. `studio-fixture.ts` already solved all of it: `gotoStudio` seeds
`posture: 'build'` before hydration, `getByLabel('Deck source')` fails loudly on a hidden element,
and `setEditorContent` uses `insertText` because per-key typing lets markdown auto-continuation
swallow the `---` separators and merge every slide. **Four throwaway harnesses were built before
reading that one file.**

**Wrong claim 3 — the parser memo as the fix.** `buildMd` rebuilds a markdown-it, geometry
resolution, the slide pipeline, math, the Mermaid grammar and 15 plugins on *every* render. It is a
roughly FIXED cost, so memoizing it matters in inverse proportion to deck size. Measured by forcing
a miss without changing the render — alternate two palette names of identical geometry, so the key
moves and nothing else does (`.scratch/memo-saving.mjs`, Node, 1× CPU, p50 of 80 renders):

| deck | warm (hit) | forced miss | memo saves | share of render |
|---|---|---|---|---|
| 1 slide | 1.73ms | 2.07ms | 0.35ms | 16.6% |
| 10 slides | 2.27ms | 2.47ms | 0.20ms | 8.1% |
| 40 slides, prose | 3.64ms | 3.74ms | 0.11ms | 2.8% |
| 117 slides, gallery | 44.44ms | 43.47ms | — | within noise |

An earlier version of this note put the one-slide win at "0.44 → 0.15ms, 2.9×" and the 40-slide one
at "20.2 → 18.7ms". Neither is supported: the first came from a bare engine with no palette
registered, and the second attached a Node-measured delta to a browser number it was never measured
against. **The memo's value is unlocked *by* structural gating, not independent of it** — it is worth
16.6% of a one-slide render and nothing on a whole-deck one, and structural gating is what makes the
render one slide.

## 5. Structural gating (step 3) — viable, with evidence

The insight the measurements support: a preview showing slide *k* needs four things with
**different dependencies**, and typing prose changes exactly one of them.

| need | depends on | changes when you type in slide *k*? |
|---|---|---|
| slide *k*'s body | *k*'s markdown + inherited directive state | **yes** |
| page number + total | slide count and *k*'s position | no |
| progress rail | divider positions | no |
| inherited header/footer/theme | preceding slides' directive *lines* | no |

So: re-render only slide *k*, with a synthesized directive prelude (a **0.033ms** string scan over
117 slides — effectively free), and reuse the cached position.

Tested for byte-equivalence — one-slide render vs the matching section of a whole-deck render —
across **902 slides in 109 decks** (2 decks excluded: they are the 1→N expanders from §2, where
there is no one-to-one slide↔section pairing to compare). `.scratch/equiv-classify.mjs`.

Only **32 slides (3.5%)** are byte-exact from a synthesized directive prelude alone. The rest need a
mechanical repair, applied as a cascade — each is O(section bytes) over a string the caller already
holds, and the count is "slides needing this normalizer", so a slide appears in several rows:

| repair | slides | resolution |
|---|---|---|
| pagination attrs + positional `id` | 870 | re-stamp from the cached position |
| progress rail absent | 130 | inject from the deck-wide divider count |
| a11y `<svg>` title/desc ids | 88 | re-stamp — `svgA11yNames` already probes and re-prefixes |
| chart `<defs>` id sequences | 44 | **seed** the sequences — a direct payoff of §3 |
| `cat-N` categorical cycle | 6 | re-stamp — a deck-scoped counter, same class as the page number |

**870 of 902 (96.5%) are byte-equal after the cascade. 30 (3.3%) differ only in whitespace between
block tags. 2 (0.2%) must bail** — both watermark glyphs, driven by the running divider count, both
visible in the markdown and so cheaply detectable.

**Two corrections to how this was measured, because the first two passes were both wrong.** The
version of this note written before review claimed "~99% reconcilable, ~1% bail" from a classifier
that *listed* a `<defs>` class it never actually normalized — so it was crediting id drift as
reconciled and its residual bucket was unexamined. Re-measured properly it read 92.6% / 7.4% with 58
slides unattributed. Those 58 turned out to be two bugs in the probe itself, not engine properties:

- **32** — the prelude synthesizer treated *any* non-`_` comment `name: value` as a running global,
  so it injected slide 0's `<!-- describe: … -->` into every later slide. `describe:` is slide-local
  and consumed (`lib/authoring/notes-core.js`); it is not in `KNOWN_DIRECTIVES` at all. Fixed by
  using the engine's own directive set.
- **6** — the `cat-N` categorical cycle, a genuine deck-scoped running counter, but re-stampable
  from position rather than semantic. It is now a cascade row, which is also what removed the 7
  "divider slide" bails: they were `cat-N` differences.

The **30 whitespace-only** cases are the probe's remaining artifact — injecting a prelude perturbs
markdown block adjacency, so the body re-parses tight-vs-loose. They are reported separately rather
than folded into either side: a real implementation has to preserve adjacency, and step 3 needs an
equivalence harness that does. The number to carry forward is therefore **0.2% genuine bail, with a
~3% band still owed to a better instrument** — not the ~1% originally asserted, and not the 7.4% the
intermediate pass produced.

Because the id sequences are now render-scoped and resettable, `resetRenderIds()` can become
`seedRenderIds(offsets)` so a slice render emits deck-correct ids directly rather than needing a
post-hoc rewrite.

**Ceiling, stated plainly:** typing must re-render the edited slide, so no design does less work
than one slide render. Structural gating reaches **parity** with `main`, not better; the parser
memo is the only thing that goes below that line, and on a one-slide render it is worth 0.35ms
(17%). If parity is not
acceptable, the different-in-kind option is moving the render off the main thread (a worker), which
decouples typing latency from render cost instead of shrinking it.

> **Amendment 6 (2026-08-10) settles both halves of that last sentence.** Parity was reached without
> building step 3 at all — supplying the position (Amendment 2, #1272/#1280) took typing RENDER
> *below* the `main` baseline, so structural gating has no latency left to buy and survives as the
> correctness instrument it also is. And the worker is **rejected on the numbers**: render cost is
> 4.0ms of a 27.1ms TOTAL on the deck that still lags, so decoupling it cannot reach the 17.7ms that
> is spent deciding *which document to render* before any worker could start.

## 6. Memory cost

**The instrument had to be rebuilt before any of this was worth reading.** The first version answered
three questions it could not see:

- it drove `page.reload()` between decks to test the memo's boundedness — but a reload destroys the JS
  realm and recreates the memo empty, so its flat heap proved nothing;
- the overview-grid delta spanned those reloads, subtracting two different realms;
- it used `Runtime.getHeapUsage`, which reports the **top frame's JS heap only**. Every preview is a
  same-origin `srcdoc` iframe with its own realm, so the grid's 22 frames — the thing being measured —
  were invisible to it.

The rebuilt instrument (`.scratch/mem-browser2.mjs`) serves the site cross-origin-isolated and uses
`performance.measureUserAgentSpecificMemory()`, which reports total bytes with a per-realm breakdown;
it prints the realm count so the iframes are visible rather than assumed (4 realms at rest, 25 with
the grid open). Everything after first paint happens in ONE realm, so every delta is a real delta.
Three interleaved runs per side, GC forced before each reading, 40-slide gallery deck, same-machine:

| | `main` (3 runs) | this branch (3 runs) | verdict |
|---|---|---|---|
| settled after first paint | 24.68 / 24.66 / 24.68MB | 26.47 / 26.51 / 26.32MB | **+1.8MB**, well outside noise |
| growth over 40 navigations | +3.15 / +3.42 / +2.89MB | +3.30 / +3.37 / +3.53MB | **parity** (within-side spread is larger than the gap) |
| overview grid, 22 live frames | +27.71 / +27.62 / +28.00MB | +25.59 / +27.23 / +27.25MB | **parity** |

**Two claims from the earlier version are refuted by this.** It reported "−0.77MB growth over 40
navigations" and "−6.6MB for the overview grid" as wins. Neither survives: both are parity once the
iframe realms are counted, and both gaps are smaller than the run-to-run spread. The grid's cost lives
almost entirely in its 22 frames (~1.2MB each), which the old top-frame-only reading could not see, so
what it was actually measuring was top-frame bookkeeping noise.

**Boundedness is a structural property, so it is now a structural test.** After three browser attempts
to read it off the heap measured nothing, the honest form of the question is "does the memo ever hold
more than one entry?" — and that is `whole-deck memo boundedness` in
`docs/src/lib/single-slide-render.deck-context.test.ts`: six alternating deck renders must produce six
engine calls (a two-entry cache would serve four of them), and four identical renders must produce
one. It runs in CI instead of being a one-off reading.

Node-side retention, separately measured: the parser memo holds **0.44MB** (one markdown-it + 15
plugins); a deck memo entry is **48KB** at 40 slides and **285KB** at 117; a whole-deck render
allocates ~0.55MB of transient garbage that GCs cleanly (0.83MB after 20 renders, i.e. noise). The
memo's `css` field is the *same string instance* the palette store already memoizes, so it costs a
pointer, not the ~563KB sheet.

**Net: +1.8MB fixed, and parity everywhere else.** Roughly half the +1.8MB is attributable (the parser
memo, one memo entry, the whole-deck source strings the Studio now holds); the remainder is not
decomposed, so it is recorded as **observed** rather than explained.

## 7. What to preserve from this branch

Independently valuable, regardless of what happens to the pagination fix:

1. **`lib/core/render-ids.js` + determinism + the anti-squat prefix** — a correctness fix, what
   lets a future cache's equivalence guard be a plain byte comparison, and a closed hole that
   determinism itself opened. `test/unit/core/render-ids.test.js`.
2. **The parser memo, keyed on the resolved geometry** — a real saving on every render path, largest
   where the render is small. The KEY is the load-bearing part: a mutation-counter key looks correct
   and misses 100% of the time on the live-theme surfaces, which re-register identical CSS before
   every render on purpose. `test/unit/engine/parser-memo.test.js`.
3. **`docs/e2e/studio-preview-perf.spec.ts`** — the only instrument in the repo that measures the
   preview's *typing* path on a real surface, over two decks, with an assertion that renders
   actually happened (a caret outside the shown slide records zero samples, which reads as "free"
   rather than as a broken harness — a trap two earlier harnesses fell into, once in each
   direction).
4. **`single-slide-render.alignment.test.ts`** — drives the real engine and real splitter over the
   real example decks, asserting the two 1→N decks by name so the divergence cannot be silently
   assumed away.
5. **The equivalence method in §5** — worth committing as a test when step 3 is built; it is what
   makes that work safe rather than hopeful.

## 7b. The bug the true page number exposed — editor↔rail off by one

Reported after the branch was pushed: *"the slide I am previewing via the preview slide selection is not
the slide text that is in full view in the editor. I feel like the count or something is off."* On
`examples/gallery-jargon.md`, from the deployed preview.

**It was a real off-by-one, and it was NOT caused by this branch.** `slideStartOffset` and `slideIndexAt`
(`docs/src/components/studio/lint.ts`) located slides by counting `---` separators over the whole editor
document. The rail counts slides in the front-matter-STRIPPED body. A front-matter block's closing `---`
is newline-flanked, so it matched the separator regex and became separator #0:

| direction | was | should be |
|---|---|---|
| rail *k* → editor (`slideStartOffset`) | frames slide *k−1* | frames slide *k* |
| caret in slide *k* → rail (`slideIndexAt`) | reports *k+1* | reports *k* |

Both wrong in the same direction, so they compounded instead of cancelling; `slideStartOffset(src, 0)`
framed the YAML block. A rarer second shift stacked on top: `splitSlides` drops empty chunks, a raw
separator count does not.

`git diff origin/main` on `lint.ts`, `Editor.tsx` and `front-matter.ts` is **empty** — the math is
byte-identical to `main`, so the defect predates this work. **What this branch changed is its
visibility:** while every preview printed "1 of 1" there was no number to reveal that the two panes were
on different slides. Making the page number true made a latent misalignment legible. That is worth
recording as a class: *a correctness fix can surface an unrelated defect by removing the noise that hid
it*, and the resulting bug report will point at the new change.

**Fixed in place rather than logged**, because it is squarely on the path of this work (editor↔preview
sync is what the branch is about) — HARD RULE #18's on-path clause. Both functions now derive from one
`slideRanges` helper that indexes exactly what `splitSlides` returns, so the two directions cannot
disagree with each other or with the rail.

**Why the existing test suite could not catch it, which is the more useful finding.** The fuzz property
was `slideIndexAt(src, slideStartOffset(src, i)) === i` over decks built as `bodies.join('\n---\n')` from
non-empty bodies — no front matter, no empty chunks. The two functions were self-consistent on exactly
that shape, so **the round-trip property was TRUE while the pair was wrong on every real deck**. A
round-trip between two functions that share a mistake proves only that they share it. The new cases feed
the shapes real decks have.

**Both directions are now guarded on the real surface, each with a verified negative control** — the
report named the caret→preview direction FIRST ("the slide I am editing is not the slide displayed"),
and that one was initially checked with an invalid control: `git stash push` had nothing to stash
because the fix was already committed, so the "without the fix" run silently ran WITH it and passed.
Re-run against `origin/main`'s `lint.ts` it fails on 5 of 7 sampled slides, previewing slide *i+1* for
a click into slide *i*. A negative control that cannot fail is the same defect as a test that cannot
fail.

Three instrument attempts before a usable one, all worth naming because each *passed* while measuring
nothing: the DOM selection reads empty (a rail click moves focus off the editor); "slide *i*'s first line
is in the rendered DOM" passed with the bug reintroduced, because CodeMirror builds a margin of lines
around the viewport; and "first line near the scroller's center" was wrong by construction, since
`revealSlide` centers the whole slide RANGE, so the first line sits half a slide (120–191px, measured)
above center. The assertion that discriminates: **the editor's vertical center falls inside slide *i***
— it passes with the fix and fails on 6 of 8 sampled indices without it.

**UPDATE 2026-08-10 (#1315): that assertion is retired — the contract it measured was replaced, and the
guard was not.** #1301 changed `revealSlide` from `scrollIntoView(range, { y: 'center' })` over the whole
slide to `scrollIntoView(slideEditableOffset(doc, index), { y: 'start', yMargin: 8 })` — TOP-ANCHOR the
slide's first line of content, skipping its `<!-- _class: … -->` directive — deliberately, because
centering leaves the previous slide's tail above the one you picked and shows a different amount of it
per slide. The centering assertion was left pointing at the old behavior and has failed 7 of 8 rails on
`main` ever since, on a NIGHTLY suite that is off the PR gate. Nothing about the framing was broken;
measured on a real run, all eight sampled rails land the right slide's first editable line **+5px** below
the scroller top. The guard now measures THAT — distance from the top, 0 ±40px — which an off-by-one
misses by 246–462px (verified by re-injecting `index - 1`, the same negative-control discipline as above;
rail 0 correctly still passes, since `index - 1` clamps to slide 0).

**The generalizable finding is the failure mode, not the arithmetic.** A guard is written against a
contract, and it keeps asserting that contract after the contract is replaced — reporting nothing about
the behavior that replaced it while looking, in every listing, like coverage. Two things make it
survivable: the guard's tier (nightly, so it goes red without blocking anything) and the fact that
nothing in a contract change forces its guard to be re-read. So a change to a documented behavior
carries an obligation to grep the specs that name it — `revealSlide` appears in exactly one e2e spec —
and a red nightly is a defect to triage, not a background condition.

## 8. Off-path defects found, logged not fixed (HARD RULE #18)

- **A bare `# h1` on a default `form` slide renders white-on-white.** `base.elements.css` sets
  `color: var(--text-display)`; `palettes/indaco.css` defines it as `#FFFFFF` for dark surfaces. A
  title slide silently loses its title. Confirmed independent of this work through the untouched
  export path.
- **`docs/scripts/frame-bench.mjs` silently measures nothing** in the default posture — it focuses
  `.cm-content` and types, which does nothing while the editor is off-screen, and reports `NaN` for
  the patch/write regimes rather than failing. Superseded for preview work by the `@perf` spec, but
  the script itself still misleads.
- **`docs/src/playground/preview-virtual.js` exports a dead `diffSections`** with no production
  consumer, and its header points at a controller that has since moved.
- **`lib/layouts/chart/state-chart/state-chart.transform.js` mints `sc-node-fill-N` from a
  counter scoped to the `applyToDom` CALL**, while its comment claims "unique per figure". Two
  `applyToDom` passes over one long-lived document can therefore both emit `sc-node-fill-1`. Not in
  the engine's HTML output and untouched by this work, so it was left alone rather than pulled into
  the diff — but it is the same class as §3 and should migrate to `render-ids.js` when someone is in
  there. Found by the red team.
- **The flat `splitSections` in `docs/src` is the weaker of two existing walkers.**
  `lib/core/split-sections.js` is depth-aware ("survives nested sections") but is CJS and not
  exposed on the browser engine bundle, so the preview detects-and-degrades instead. Exposing that
  kernel is the proper fix.

---

## Amendment (2026-07-30, same day): the gate's question was a proxy, and it missed `cat-N`

The gate shipped keyed on "does this deck show page numbers, inherit a running global, draw a
progress rail, or grow a glossary slide?" That list is a **proxy** for the real question, which is
*does any slide render something whose value depends on other slides?* — and the proxy was missing an
entry: **`split-panel proof`**.

`cat-N` is not authored. The engine assigns it from a slide's ordinal among the deck's proof slides
(`sequenceProofPanels`, `lib/core/split-panels.js`), so a slice rendered alone is always "the first proof
slide" and takes `cat-1` — a leveled deck presented as N identical blue panels. That is the
originally reported bug, and it survived this gate because **the reported deck also paginates**: it
tripped the `pagination` entry and came out right by luck. Measured against the gate verbatim:

```
proof deck, no paginate/divider/glossary  -> needsDeckContext = false
same deck WITH paginate: true             -> needsDeckContext = true
```

Confirmed on the real Present overlay before the fix: a three-slide un-paginated proof run painted
`rgb(188, 213, 236)` for all three slides. After: `cat-1`/`cat-2`/`cat-3`, three distinct fills.

Live impact at the time was zero — of 126 decks in `examples/` and `test/integration/baseline-decks/`,
exactly one has a proof run and it paginates — but an author writing a proof deck without pagination
hit the full original symptom.

**Why pagination hid the problem, and the general lesson.** Pagination is the *forgiving* fact: a page
number nobody displays can be wrong invisibly, so gating on "is it enabled" is safe there. A
categorical hue is displayed either way, so the same shortcut renders it wrong in plain sight. Keying
the gate on a *visibility* switch therefore only ever worked for the one fact whose visibility and
correctness coincide.

**What changed.** `needsDeckContext` is now a `DECK_DERIVED_FACTS` registry — each entry names the
fact, states why it cannot be derived from a lone slice, and carries its probes. Adding a
deck-derived feature means adding an entry, and the registry is exported so tests assert every fact
is named, justified, probed, uniquely named, and that no probe is dead. Bias stays toward
over-triggering: a false positive costs one memoized parse, a false negative renders wrong output.

The `split-panel proof` probe matches `proof`/`capstone` *without* requiring `split-panel` in the same
directive, because `deckClassPropagate` can supply that token from front matter.

**Guard:** `docs/e2e/proof-run-deck-context.spec.ts` drives the real Present overlay on an
un-paginated proof run and reads the painted fill; it fails with all three slides on one slot if the
registry entry is removed. The unit tests assert the gate's *answer*; this asserts the *painted
result*, which is the distinction that matters — this bug class has now been found twice by bug
report and never by a passing unit suite.

---

## Amendment 2 (2026-07-30): pagination stopped needing the deck at all

The gate above treats `paginate` as a reason to re-parse the whole deck. That was the wrong stance,
and correcting it is the largest performance win in this whole line of work.

A page number is **`slide k of N`** — positional metadata the caller *already holds*.
`PresentOverlay`, `SlideOverview` and the editor preview each know exactly which slide they are
showing and how many the deck has. The engine only needed the deck because it **derives** the number
by counting the sections of whatever document it is handed. So a preview showing one slide re-parsed
the entire deck to recompute a position nobody had lost.

`render()` now takes an optional `page` (`{ offset, total }`). Supplying it lets the preview render
the shown slide ALONE and still print a true number, and `paginate` is no longer a gate trigger.

**Why this is the big one.** Measured over the 126 committed decks in `examples/` +
`test/integration/baseline-decks/`:

| | decks taking the expensive whole-deck path |
|---|---|
| before | 121 (96.0%) |
| with page position supplied | **53 (42.1%)** |
| if section position were supplied too (the rail) | **10 (7.9%)** |

115 decks set pagination and **69 tripped this gate for pagination alone** (68 of them flip to the slice path). The claim in §5 that
"`paginate` is default-OFF … so the gated path is the common case" was generalized from three
starter decks; the corpus says the opposite, and one click of the Studio's Page-numbers control
moved a deck permanently onto the expensive path.

**Measured, same machine, minutes apart, identical `node_modules`** (stash the change, rebuild,
re-run — not a cross-machine comparison):

| deck | interaction | before | after | |
|---|---|---|---|---|
| default (no `paginate`) | typing | 7.8ms | 7.0ms | −10% |
| **prose, `paginate: true`** | **typing** | **17.9ms** | **8.0ms** | **−55%** |
| prose, `paginate: true` | navigation | 5.1ms | 8.1ms | **+59%** |
| gallery, `paginate: true` | typing | 44.7ms | 44.0ms | — |

The +73% typing regression this note recorded for a paginate-only deck is **gone** — 8.0ms is better
than the 9.8ms it cost before any of this. Two honest caveats: prose NAVIGATION is slower, because
navigation used to hit the whole-deck memo and slice renders do not share one (3ms on the cheap axis
to buy 10ms on the axis that was over `createFrameScheduler`'s threshold); and the GALLERY deck
barely moves, because it carries dividers and still trips the rail. Dividers are what the 42% → 8%
row above would close, and that is the next step, not this one.

**The gate's question changed with it.** It no longer asks "does this deck paginate?" but **"can I
trust my own slide indices?"** — the only thing supplying a position actually requires. Two plugins
break that 1→N: `_focusSteps` clones one authored slide per step, and `split: headings` starts a
slide at every `##`. Under either, "slide k" of the caller's list is not section k, so those decks
keep the whole-deck render. One committed deck (`examples/focus.md`) is in that class.

**Two implementation traps, both of which would have been silent:**

1. **`page` rides the per-render markdown-it `env`, never the pipeline's install options.** The
   parser is memoized (§4), so a value baked into a plugin closure is served stale on a hit — every
   slide printing the first one's number. Regression-tested by rendering at differing offsets on one
   engine instance.
2. **The whole-deck memo key includes the supplied position.** Two byte-identical slides at
   different deck positions now render differently, so a key over source alone would hand slide 7
   the number cached for slide 3.

Absent `page`, numbering is counted off the document exactly as before, so no export path — none of
which supplies it — can move. Guarded on the real surface by
`docs/e2e/supplied-page-position.spec.ts`, which walks the real Present overlay on a paginated deck
and asserts the PAINTED badge matches the player's counter.

## Amendment 3 (2026-08-02): the instrument, and why it has two surfaces

§5 was designed against a measurement that lived in `.scratch/` and was lost. When its numbers were
later questioned nobody could re-examine the residual, so the rate was restated three times (~99%,
92.6%, 96.5%) as successive passes found bugs in the *probe* rather than in the engine. Two of those
bugs are worth naming, because both were the class where the instrument is wrong and still looks
plausible: the corpus walk read only the top level of `examples/`, silently measuring 111 of 125
decks and calling it "the corpus"; and normalizing the pagination *attribute* but not its painted
span read 34.2% where the truth was 90.5%.

The instrument is now committed, and it has **two surfaces over one pure core**
(`lib/diagnostics/slice-equivalence-core.mjs`):

- **Headless** — `tools/slice-equivalence.mjs` (`npm run equiv` / `equiv:bless` / `equiv:check`).
  Sweeps every committed deck against a baseline with a 1.5-point band. On-demand, **not a CI gate**:
  it measures a prototype with no production consumer, so a drop means "the prototype moved", not "a
  user broke". Same shape as `bench` and `quality`, and catalogued in `engineering/capabilities.md`
  so the next person does not rebuild it — the failure that lost the original measurement.
  Reads **1104/1201 slides (91.9%)**, residual concentrated in generated ids / `cat-N` (49 slides,
  the `seedRenderIds` row) and unclassified (46).
- **Author-facing** — the Studio's **Preview fidelity** overlay
  (`docs/src/components/studio/PreviewFidelityOverlay.tsx`, Workspace → Diagnostics, or
  `?fidelity`). Reports which route the shown slide took, which registry fact forced it, and what
  position was supplied; a button renders the slide both ways and quotes the first divergence.

### The prelude is empty for every slide in the corpus — so 91.9% is not the prototype's score

This amendment first claimed, and the CHANGELOG and capability index repeated, that the sweep scores
the *prototype prelude*. **It does not.** Counting directly over the corpus:

```
measured slides:                    1201
slides given a NON-EMPTY prelude:      0
```

Every running-directive comment in the committed decks is outside the engine's vocabulary (`note`,
`describe`, `caption`), and every in-vocabulary directive is written in the `_` spot form, which is
slide-local by definition and correctly not carried forward. The deck-level ones (`header:`,
`paginate:`) live in front matter, which the harness already prepends verbatim.

So **91.9% is slice-vs-deck equivalence with the prelude mechanism contributing nothing** — a useful
number, and the right denominator for the `seedRenderIds` row, but it says nothing about whether the
general mechanism works. Step 3's own corpus evidence is currently zero, and that is the honest state
of §5.

Two consequences, both now fixed rather than noted:

1. **The sweep prints the prelude count on every run**, so the claim cannot silently go stale again.
   It is in the blessed baseline too.
2. **`synthesizePrelude` throws when its vocabulary argument is missing**, instead of defaulting to
   empty sets. A caller that dropped it would have synthesized empty preludes for all 1201 slides and
   moved `equiv:check`'s band by **0.0 points** — undetectable by construction. This was found by
   asking whether the injected-vocabulary design had a footgun; it did, and it was already live.

The *author-facing* half is where the mechanism does get exercised, because an author's in-progress
deck is not the committed corpus: the running-header deck below produces exactly the divergence a
prelude would repair. That asymmetry is itself an argument for having built both surfaces.

### What the sweep cannot detect — measured, and load-bearing

> **CLOSED by Amendment 4 (2026-08-02).** Both findings below were true when written and are no
> longer: the sweep now runs the shipped repair and neutralizes neither `pagination` nor `rail`.
> The section is kept verbatim because the *measurements* in it are what justified the fix, and
> because "a diagnostic that cannot fail" is a class worth being able to recognize again.

A Munger inversion of the shipped diagnostic asked what would have to be true for the headless half
to be *incapable* of catching a real defect. Two things, and both are true:

**It never runs the code that ships.** `tools/slice-equivalence.mjs` imports `lib/diagnostics` and
`lib/engine` only. The repair that actually fixes the preview — `supplyablePosition`,
`positionIsTrustworthy`, `deckSectionFor`, `DECK_DERIVED_FACTS` — lives in
`docs/src/lib/single-slide-render.ts` and is never executed by the sweep. Every slice is rendered
with **no supplied position**, so the sweep faithfully reproduces the pre-#1272 behavior on all 1201
slides. Change `positionIsTrustworthy` to `return false` — every Studio slide back to "1 of 1", the
originally reported bug fully restored — and `equiv:check` moves **0.0 points and passes.**

**Most of the rate is neutralizer.** Measured on this corpus:

| regime | rate |
|---|---|
| blessed (`PROTOTYPE_NEUTRALIZERS`) | **91.9%** (1104/1201) |
| minus the `pagination` neutralizer | **11.0%** (132/1201) |
| minus the `rail` neutralizer | **67.5%** (811/1201) |

So roughly **81 of the 91.9 points are differences agreed to be ignored**, because their repairs
already ship. The tool now prints the active neutralizer set on every run, for the same reason it
prints the prelude count: the set is an *assertion about what ships*, nothing pins it to reality,
and a reader who cannot see it cannot judge the number.

**This also replaces the stated reason for keeping it off CI.** The old argument — it measures a
prototype with no production consumer — is weak now that the same core powers the shipped overlay.
The real reason is that **it cannot produce a true alarm at its own resolution**: the `--check` band
is 1.5 points, which over 1201 slides is 18 slides, and breaking `cat-N` on every proof slide in the
corpus moves it 5 slides — 0.4 points, a pass. Promoting it to a gate would not catch the defect
class it was built around. That is a property, not a scheduling choice.

**What the sweep IS**, then: the residual for step 3 — how far a slice sits from its deck section
once the shipped repairs are set aside. It says whether the general mechanism is worth building. It
is not, and cannot be, a regression gate for user-visible behavior; the gates for that are the unit
tier, the Studio e2e specs, and the author-facing overlay.

**Next slice, not this one.** Making the sweep measure what ships means porting `positionIsTrustworthy`
and `deckSectionFor` into `lib/diagnostics/` (both are pure string functions), supplying `page` in the
corpus walk, and dropping `pagination`/`rail` from the neutralizer set. The rate would stop being
mostly-neutralizer and start *falling* when a shipped repair breaks. That is a change to the shipped
render path's ownership and a re-blessed baseline, so it is logged here rather than widened into this
PR (HARD RULE #17).

**Why both, rather than either.** The headless half is the one that can be scripted, scheduled, and
gated without a browser. The author-facing half is the one that answers the question *at the moment
it is asked* — a number or a color looks wrong on the deck in front of you — which a corpus rate
never can. They are not the same tool aimed at two audiences; they ask the same question about
different subjects.

**The one place they must NOT agree.** Both compare normalized renders, but they neutralize
different things, and this is load-bearing rather than incidental:

> **RETIRED by Amendment 4 (2026-08-02).** The asymmetry below existed only because the sweep
> could not repair what it hid. Once it supplies the position, both surfaces neutralize the same
> two residuals and the pair collapsed to one `RESIDUAL_NEUTRALIZERS`.

| | headless sweep | author overlay |
|---|---|---|
| positional `id="N"` | hidden | hidden (no shipped repair yet) |
| pagination attr + painted span | **hidden** | **kept** |
| progress rail | **hidden** | **kept** |
| inter-block whitespace | hidden | hidden |

The sweep hides the repairs that already ship (#1272, #1280) so the rate isolates what is still
UNREPAIRED — the residual step 3 would have to close. The overlay keeps them, because a wrong page number or a wrong rail is precisely
the finding an author turns it on for — hiding them would blind it to its main use. The asymmetry is
pinned by `test/unit/diagnostics/slice-equivalence-core.test.js`, which fails if either set drifts
toward the other.

**A difference means opposite things on the two routes**, and the overlay says which:

- On the **slice** route the slide on screen *is* the fast render, so a difference is a live bug —
  the registry has a hole.
- On the **whole-deck** route the preview already shows the full render; the fast route was never
  taken. A difference there means the gate is earning its cost; a *match* means it over-triggered on
  this slide and paid for a deck parse it did not need.

**Verified on the real Studio** (HARD RULE #23), typing a two-slide deck whose first slide sets a
running `<!-- header: … -->`: route reads `the whole deck (slow)` because `running-global directive`;
compare on slide 1 reports the fast route *would have matched*; compare on slide 2 reports it *would
differ*, quoting the exact loss — `data-header="Q3 Board Review"` present in the deck render, absent
from the slice. That is §5's thesis rendered visible: it is precisely what the prelude synthesizer
would repair. The fourth branch — slice route *and* a difference — was **not** reachable on a real
deck, since producing it requires a registry hole; it is UNVERIFIED on a real surface.

---

## Amendment 4 (2026-08-02): the sweep now runs the code that ships, and it can fail

Amendment 3 recorded two properties of the headless sweep that together made it incapable of
catching a regression in anything a user touches: it never executed the shipped repair, and ~81 of
its 91.9 points were neutralizer. Both are now closed, and the fix was one change with two halves
that only work together.

**The supply functions moved to the shared core.** `positionIsTrustworthy`, `deckSectionFor` and
`supplyablePosition` were pure string functions over the deck source that happened to live in
`docs/src/lib/single-slide-render.ts` — a browser module the Node CLI cannot import. That accident
of placement, not any design decision, is what left the sweep rendering all 1201 corpus slides with
no supplied position. They now live in `lib/diagnostics/slice-equivalence-core.mjs` beside the rest
of the shared core, the Studio imports them, and the corpus walk hands the engine the same `page`
the Studio's slice route does (HARD RULE #1). `DECK_DERIVED_FACTS` deliberately did **not** move:
the sweep renders every slide as a slice on purpose, because that is what makes its rate the
*residual*.

**The neutralizer pair retired.** `PROTOTYPE_NEUTRALIZERS` hid `pagination` and `rail`;
`SHIPPED_NEUTRALIZERS` kept them. With the position supplied, hiding them would neutralize exactly
the difference a broken repair produces — so both sets collapsed to one `RESIDUAL_NEUTRALIZERS`
(`ids`, `whitespace`), which is what neither surface can repair yet. The asymmetry the unit tests
pinned was never a design principle; it was a symptom of the sweep's blindness, and it went away
with the blindness.

### The falsification, which is the actual deliverable

A green run proves nothing about a guard. Two mutations, each run against the re-blessed baseline:

| mutation | `positions` | rate | `equiv:check` |
|---|---|---|---|
| none | 1215 | 99.2% | passes |
| `positionIsTrustworthy` → `return false` | **0** | **10.5%** | **FAILS** |
| `deckSectionFor` → `return undefined` | 1215 | **73.3%** | **FAILS** |

The first mutation is the originally reported bug fully restored — every slide back to "1 of 1".
Against the tool as it shipped in #1298 it moved **0.0 points and passed**. The second is the check
that the rate *alone* carries weight, not just the exact-field comparison: `positions` is untouched
there and the 1.5-point band still catches it by 16×.

`positions` joins `decks` / `slides` / `preludes` as an exact-match field in the baseline, for the
same reason those are: it is the number that tells a reader whether the percentage means anything.
At 0, the tool is measuring the pre-#1272 engine no matter how healthy the rate looks — which is
precisely the state it was in when Amendment 3 was written, undetected.

### What the rate did, and why it barely moved

91.9% → 91.9%, and the coincidence is worth reading rather than glossing:

| bucket | before | after |
|---|---|---|
| generated ids (`seedRenderIds` row) | 44 | 41 |
| unclassified | 46 | 51 |
| `cat-N` (categorical hue) | 5 | 5 |
| watermark glyph | 2 | 0 |

The supplied position repairs pagination and the rail on very nearly the same slides the
neutralizers used to hide them on — that is what "the neutralizer asserts what ships" meant, and the
assertion turns out to have been accurate. The watermark bucket going to zero is the visible gain:
those two slides differed on a glyph driven by the running divider count, which `deckSectionFor` now
supplies. What the number no longer is, is *free*: it is now 91.9% because the repair works, not
because the difference was hidden.

### Still not a CI gate, but for a different reason

Amendment 3 argued it could not produce a true alarm at its own resolution. That argument is gone —
a broken repair now moves it by 24 to 81 points against a 1.5-point band. What is left is weaker and
honest: the sweep's subject is a diagnostic prototype rather than a shipped surface, and a corpus
edit moves the rate, so it stays on-demand alongside `bench` and `quality`. The gates for
user-visible behavior remain the unit tier, the Studio e2e specs, and the author-facing overlay
(HARD RULE #23 — a rate is not a painted pixel).

### Coverage the move bought for free

`positionIsTrustworthy` and `deckSectionFor` had **no direct unit coverage** in `docs/src`. They
were exercised only through a browser render path and three Playwright specs, which meant every rule
in them — the `_focusSteps` bail, the four unrecognized `hr` forms, the default-heading-split count,
the divider-inside-code fail-safe, the `divider-lite` token test — rode on an end-to-end assertion
about a painted number. In the pure core they are directly testable, and
`test/unit/diagnostics/slice-equivalence-core.test.js` now pins each of those rules by name.

### The two slide splitters, reconciled — and the part that must stay two

> **SUPERSEDED (2026-08-05).** This section concludes that the two splitters "stay two"
> because the engine decides after a full parse and the editor needs an answer on every
> keystroke — and therefore that the most that can be shared is the separator's DEFINITION
> and an arbiter that fails closed. The cost premise was never measured. Measured: a
> block-only parse costs **+0.016ms on the median committed deck and +0.54ms on the largest
> deck in the tree**, against an ~8ms typing budget, memoized to one parse per source.
> `lib/core/slide-boundaries.mjs` now calls that parser and is the single derivation; every
> caller-side splitter reads it, the separator forms this section lists as permanent
> divergence are divergences no longer, and `positionIsTrustworthy` no longer refuses on them.
>
> A first attempt at the replacement kept the "stay two" premise and hand-wrote a scanner
> reproducing markdown-it's `hr` rule. It shipped six confirmed wrong answers behind a
> confidence flag, and the adversarial trio found them. That is the strongest argument
> against this section's reasoning: the residual it treats as unavoidable is only unavoidable
> if you insist on imitating the parser. See
> `2026-08-05-slide-boundary-reconciliation.md`.


§2 named "two independent slide splitters" as the defect generator and ranked reconciling them above
further performance work. #1298 made it worse: the *alignment invariant* — the checks that decide
whether an index may identify a section — had grown to **three copies**, and they had already
diverged inside four days.

**The part that CANNOT be merged, stated plainly, because pretending otherwise is how a fourth copy
gets written.** The engine breaks slides on any markdown-it `hr` token (`***`, `___`, `- - -`,
`---` with a trailing space) *after a full parse*. The Studio needs an answer on every keystroke, in
a browser, before the engine bundle has finished loading — so it scans text for `\n---\n`. That is a
difference in KIND (token-level-after-parse vs text-level-before-load), not a duplication, and
routing the editor through the engine's tokenizer would mean a full parse per keypress. The two
splitters stay two.

What follows from that is where the work went:

1. **One definition of the separator.** The literal `\n-{3,}\n` had four copies — `lint.ts`'s
   `SEP_RE`, `positionIsTrustworthy`, and `deckSectionFor` twice. Their entire job is to agree: the
   moment they don't, the progress rail, the editor↔preview sync and the supplied page number are
   counting different things. `slideSeparatorRe()` in the shared core is now the only one. It is a
   FACTORY, not an exported RegExp — a `/g` literal carries `lastIndex`, and two modules sharing one
   instance interleave their scans.

2. **One place that decides when the two may disagree.** `positionIsTrustworthy` already enumerated
   the shapes on which they can (the four `hr` forms, `_focusSteps`, a chunk carrying two top-level
   headings under the default heading split) and refused to supply a position for any of them. That
   is the reconciliation: not one splitter, but one arbiter, failing closed. It now lives in the
   shared core with direct unit coverage per rule, where before it had none.

3. **One alignment invariant, and it was hiding a hole.** `narrowToSlide` now calls
   `alignmentFailure` instead of repeating it. The copies had diverged in the DANGEROUS direction:
   `narrowToSlide` let a **missing `slideCount`** through and narrowed on the index alone — exactly
   the `_focusSteps` / `split: headings` case where "slide k" is not section k, so the preview paints
   a slide the author did not select. Every production caller (`StudioShell`, `PresentOverlay`,
   `SlideOverview`→`slide-thumb`) passes the count, so the permissive branch protected nothing and
   concealed a real gap; only tests reached it. It now fails closed to the honest slice.

4. **One walker under that invariant.** The guard is *"the flat walker mis-paired"*, so checking it
   against a list produced by a DIFFERENT walker guards nothing — and that is what
   `narrowToSlide` did, tallying `<section` opens against the filmstrip's `splitSections` while
   `alignmentFailure` was handed `sectionsOf`. Both are flat and non-greedy; `sectionsOf` is the more
   robust (the filmstrip's `<section\b[^>]*>` stops at the first `>`, so an attribute value
   containing one cuts the open tag in half). One walker now feeds the invariant that judges it.

**Still open, and unchanged:** the depth-aware `lib/core/split-sections.js` is CommonJS and not on
the browser engine bundle, so `docs/src` still detect-and-degrades on nested `<section>` rather than
walking it correctly. Exposing that kernel is a bundle-surface change, and it is the remaining item
under §8's last bullet.

### `seedRenderIds` — the residual is named and quantified, and the seed has no source

With the classifier corrected (below), the corpus residual decomposes completely for the first time:

| cause | slides |
|---|---|
| generated ids | **87** |
| `cat-N` (categorical hue) | 5 |
| progress rail absent | 5 |
| **unclassified** | **0** |

**51 of those 87 were reading `unclassified`.** The cause buckets knew one generated-id family — the
`<svg>` title/desc wiring, `lat-svgt-N` / `lat-svgd-N` — and not the five chart `<defs>` gradient
families in `render-ids.js`, so a slide whose entire difference was two counter offsets fell through
whenever both moved together. `gantt-fill-pass-N` is the shape that proves the point: callers own
their id TEMPLATE, so the family name is a *prefix* of the id and a pattern anchoring `-\d+` straight
to it matches nothing. The list is duplicated (the core takes no imports; `render-ids.js` is CJS) and
a test now reads both sources and fails if they diverge — watched fail by adding a sixth family.

The 5 `progress rail absent` are `examples/state-chart.md`, and they are correct: a slide shows
`` `<!-- _class: divider -->` `` in an inline code span, so the deck's divider count reads
differently with and without code blanked, `deckSectionFor` hits its fail-safe, and the Studio sends
that deck down the whole-deck route via the `ambiguous divider count` registry entry. The sweep
renders every slide as a slice regardless — that is what makes its number the *residual* — so the
difference is real for the sweep and absent for the user.

**Why the repair is not written here.** Both families number from the document start, so the slice
needs to know how many named `<svg>`s and how many chart gradients the PRECEDING slides emitted.
That count is not caller-held metadata like `slide k of N` is: it is a property of what the chart
kernels produced, derivable only by rendering the earlier slides — which is the whole-deck parse the
slice route exists to avoid. Four routes exist and three are closed:

| route | verdict |
|---|---|
| caller supplies the offsets | the caller would have to render the deck to know them — **circular** |
| predict the svg count from the markdown | re-derives engine semantics, which this design has refused throughout |
| rewrite the slice's ids after the fact | needs the same unknown offset — **circular** |
| fold the slide's position into the id (`lat-svgt-<slide>-<n>`) | **works, and changes exported bytes** |

Only the fourth is sound, and it changes the shape of every generated id on every render path,
including the HTML export. That is the QUALITY BAR's one hard stop, so it is **not taken
unilaterally** — and it should be argued on its merits rather than waved through, because the case
for it is weaker than it first looks:

- **The difference is invisible and each document is self-consistent.** A preview whose chart is
  wired to `lat-svgt-1` announces correctly; so does the export's `lat-svgt-4`. Nothing reads across
  the two.
- **The composition case it would serve is already spoken for.** `render-ids.js`'s own KNOWN LIMIT
  says that composing separately-rendered sections needs an assembly-time re-uniquing pass — the
  shape `svgA11yNames.uniquePrefix` already implements. That pass fixes collisions without any
  seeding; seeding does not remove the need for it.
- **Both id namespaces carry anti-squat guards that key on the id SHAPE**, and each has been broken
  twice by exactly that kind of change (`uniquePrefix` by a decoy-token loop and by an
  entity-encoded id; `renderIdPrefix` was written against those two lessons). Changing the shape
  means re-earning both guards against their documented attacks.

**Decision: the fourth route was taken, on the human's call.** Ids are now scoped by the shown
slide's ABSOLUTE deck position — the same `page.offset` the page number already rides on:

```
lat-svgt-1   ->  lat-svgt-<slide>-<n>       (svg-a11y-names.js)
pie-wedge-1  ->  pie-wedge-<slide>-<n>      (render-ids.js, all five families)
```

`<n>` restarts within each slide, so section *k* of a deck render and a slice rendered at offset *k*
mint the same strings. Uniqueness within a document is preserved by construction (slide × ordinal),
which is the trap the whole module exists for. `nextRenderSeq` returns a STRING rather than a number
so every call site keeps its template verbatim and the shape stays readable in an export diff — the
reason these were ordinals and not hashes in the first place.

Two plumbing points:

- `applyToRenderedHtml` counts **every** top-level section, not just the chart-bearing ones. Counting
  only the interesting ones would number them 1,2,3… and a slice would land on a different slide than
  the deck did.
- `svgA11yNames.applyToHtml` probes for its unique prefix over the WHOLE document (an author's
  squatting `id` can live on any slide) and only then walks section by section. A section-less
  fragment keeps the old bare ordinal — there is no slide to scope by, and inventing one would be a
  guess.

**Result: 91.9% → 99.2%.** The `generated ids` bucket goes 87 → 0. What is left is the 5 `cat-N`
slides and the 5 rail slides, both explained above.

### What the export change actually was, measured over the WHOLE blast radius

The first pass measured one deck and generalized. It was re-measured over the exact set of decks
that mint one of these ids — computed by rendering all 127 committed decks and keeping the ones
whose HTML contains a generated id: **27 decks**. Each was rendered from `origin/main` and from this
branch on the same machine, then compared page by page:

| | result |
|---|---|
| decks compared | **27** (every deck that mints a generated id) |
| pages pixel-compared | **386** |
| decks with any pixel change | **0** |
| total changed pixels | **0** |
| exported HTML: byte-identical | 0 |
| exported HTML: differs ONLY in the generated id strings | **27** |
| exported HTML: differs in anything else | **0** |

`pdftoppm -r 60` + ImageMagick `compare -metric AE`; the id-only test normalizes every family's
discriminator and re-diffs. PDF *bytes* differ, but they differ between two runs of the *same* code
too (Chromium stamps a document id and a timestamp), so bytes are not the instrument here — pixels
are. `examples/chart-legends.md` was additionally rendered in **dark** (`indaco-dark`): 0 changed
pixels across its 8 pages there too. Sent for sign-off before merge, per the QUALITY BAR's export
rule.

Two more claims that had been reasoned rather than measured, now measured across the same corpus:

- **id uniqueness** — 1762 ids across 127 rendered decks, **0 duplicates**. Slide × per-slide
  ordinal holds on real content, not just on the synthetic fixtures.
- **the two section walkers** — `sectionsOf` (which `narrowToSlide` now uses, so that the alignment
  guard judges the list it is actually handed) against the filmstrip's `splitSections`: 1230
  sections across 127 decks, **0 disagreements**.

### The two anti-squat guards, re-earned rather than assumed

Both id namespaces carry a guard against an author (or, in the Studio, an untrusted shared deck)
declaring the id the engine is about to mint. Each has been broken twice by a change that looked
unrelated to it, so neither was taken on trust:

- **`uniquePrefix` (svg-a11y-names).** New test squats `lat-svgt-2-1` — the shape the engine now
  mints — in both the literal and the entity-encoded spelling. Watched fail: disabling the probe
  turns it red, along with the pre-existing decoy-token and steal-the-name cases.
- **`safePrefix` / `renderIdPrefix` (render-ids).** The end-to-end squat fixture had gone VACUOUS: it
  squatted `pie-wedge-1`, which the new shape can no longer collide with, so its duplicate-id
  assertion would have passed with the guard removed. The fixture now squats `pie-wedge-2-1` and
  `pie-wedge-2-2` — exactly what its chart slide mints — and disabling the namespace shift reports
  `render 1 has duplicate ids, so the squat landed: pie-wedge-2-1, pie-wedge-2-2`.

Plus a third mutation on the repair itself: disabling `setRenderSection` moves `equiv:check` 99.2% →
95.3% and fails. All three falsifications from Amendment 4 still fire against the re-blessed
baseline, harder than before: `positionIsTrustworthy → false` reads **10.5%**, and `deckSectionFor → undefined` reads **73.3%**
(re-derived after both re-blesses; the first cut of this paragraph quoted 10.3/73.1 against the
superseded 1201-slide corpus and did not reproduce).

**The browser DOM path is deliberately untouched** — but saying so was not the same as it being
true, and checking it turned up a defect. `applyToDom` never enters slide scope, so its ids keep the
bare document-start ordinal they have always had. That is true of the DOM path itself and was false
of the process it runs in: `slide` is MODULE state, `applyToRenderedHtml` set it per section, and
nothing released it. Measured:

```
eng.render(<two-section deck>)
nextRenderSeq('pie-wedge')   ->  "2-3"      // wanted "1"
```

So the next mint after any render inherited the LAST section number of the document before it. Not
observed as a live defect — the preview iframe is a separate realm, so the runtime's copy of the
module starts fresh — but it is a trap of exactly the class this module's own KNOWN LIMIT 2 records:
per-render state is safe only if it is RELEASED, not merely set. `applyToRenderedHtml` now leaves
scope after its walk, guarded by a unit test that drives the real engine and was watched fail
against the missing release.

Worth naming as a pattern: every claim in this section that was *reasoned* rather than *measured*
turned out to hide something — the one-deck pixel generalization, the id-shape coupling in
`reidClone`, and this. The ones that were measured did not.

### What the id change broke, and what it turned up — found by CI, not by review

The unit tier, `build:check`, the docs suite and `equiv` were all green; the **integration** tier was
not. `test/integration/invariants/axe-a11y.test.js` failed on the `--player` shell with
`duplicate-id-aria (critical, 14 nodes)` quoting `<title id="lat-svgt-80-1">`.

**The cause was a shape-matching regex, and it failed in the worst available direction.** The
Read·Article view re-hosts every chart by cloning it into a second copy of the same document, and
`reidClone` (`lib/transformers/prose-projection.mjs`) moved the copy's ids aside by matching what an
id LOOKS like — `/lat-(?:x\d+-)?svg[td]-\d+/`. Slide scoping made ids `lat-svgt-80-1`, and the
function's two halves then disagreed with each other:

| half | pattern | on `lat-svgt-80-1` |
|---|---|---|
| the definition | `id="(lat-…svg[td]-\d+)"` — anchored by the closing quote | **no match**, id left in place |
| the reference | `MINTED.test(ref)` — unanchored | matches `lat-svgt-80` **inside** it, suffix appended |

So the clone kept a duplicate `<title id>` *and* pointed its `aria-labelledby` at an id that existed
nowhere — a chart with no accessible name, which is worse than the duplication the function exists to
prevent. Counted on the real player build of `gallery.md`: 14 duplicated ARIA ids and 14 dangling
references, against 0 of each on `main`.

**Fixed shape-agnostically**, because the defect is the shape-matching itself: collect the ids the
cloned subtree DEFINES, suffix those, and rewrite every reference to them. Nothing in it knows what an
id looks like, so the next shape change cannot reach it.

**And it turned up a defect that predates all of this.** The same clone also carries the chart's
`<defs>` gradients, which `reidClone` never handled at all — **45 duplicated ids in the shipped
player, on `main` today**. The axe gate could not see them: `duplicate-id-aria` inspects only ids used
in ARIA, and a gradient is referenced through `url(#…)`. They resolved correctly purely by luck, since
SVG's first-def-wins rule happened to land on an identical gradient — exactly the "correct by luck"
this function's own header objects to. Rewriting `url(#…)` was the same line of the same function, so
it was fixed in place rather than logged (HARD RULE #18, on-path). The player goes 45 → 0.

| | duplicated ids | dangling ARIA refs |
|---|---|---|
| `main` | 45 | 0 |
| this branch, before the fix | 59 | 14 |
| this branch, after | **0** | **0** |

**Two things worth keeping from this.** First, an id-shape change has a blast radius beyond the
minter: anything that PARSES those ids is coupled to the shape, and grep for the shape rather than for
the module. Second, the axe gate found the half that ARIA could see and was structurally blind to the
half it could not — a green a11y gate bounds what the rule set inspects, not what is correct.

---

## Amendment 5 (2026-08-03): what the adversarial trio found, after everything else was green

Every machine gate was green, CI was green, the export delta was measured over 27 decks and 386
pages, and eight Studio e2e specs had been run by hand. The trio (HARD RULE #25 — red team, Munger
inversion, independent checker, all on Opus, all pointed at `origin/main...HEAD` rather than at a
draft) then found **nine** things. Two would have shipped broken. This section exists because the
pattern is more useful than the list.

### The one that would have shipped a wrong number on a real deck

`positionIsTrustworthy` counted heading splits with an ATX-only `^#{1,2}` scan. **Setext headings
split too**, and are invisible to it:

```
# Cover                          caller chunks:   3
                                 engine sections: 4
---                              positionIsTrustworthy: TRUE

# Alpha                          whole deck paints:  1 | 2 | 3 | 4
                                 slice 2 (offset 2): paints "3"      <- the deck says 4
Interlude                        slice 1:            paints "2 3"    <- two sections, one-slide frame
=========
```

That is the "plausible lie … strictly worse than the bug being fixed" this note names as the bar,
produced by ordinary markdown. Three siblings came with it: an underline of `-` (which is a setext
h2 to markdown-it and a *slide separator* to the caller — the two disagree about the same three
characters), ATX indented 1–3 spaces, and a `---` inside an HTML comment.

**Refused rather than counted.** Whether an underline is a heading depends on the paragraph above it
— that is a parse, not a scan, and this function's whole contract is to fail closed when it cannot
be certain.

**And the fix's own first cut silently disabled the feature.** The comment check used a lazy
`[\s\S]*?`, which spans an intervening `-->`, so `<!-- _class: a -->` … `\n---\n` …
`<!-- _class: b -->` matched as one comment containing a separator — **126 of 128 decks refused**,
the whole optimization off, every test still green. Caught only by measuring the corpus impact of
the fix rather than trusting the battery of counterexamples. Now: 125 trusted, 3 refused, and the 3
are exactly the genuinely misaligned decks.

### The one where the comment claimed the opposite of the truth

`reidClone`'s rewrite says *"Nothing here knows what an id looks like, so the next shape change
cannot reach it."* Decoupled from the id *shape*, yes. Still coupled to its *serialization*, and
seven reference forms had their definition renamed and their reference left behind — confirmed on a
real `--player` export, `style="fill:url('#bar-grad')"` pointing at the slide's copy:

| form | first cut |
|---|---|
| `url('#g')`, `url("#g")`, and the entity-serialized `url(&quot;#g&quot;)` | **dangled** |
| `<use href>`, `<textPath href>`, `xlink:href`, `<a href="#…">` | **dangled** |
| `label for`, `aria-controls` / `-owns` / `-flowto` / `-details` / `headers` | **dangled** |
| an id containing `)` | **dangled** — `[^)"'\s]+` stops at the first paren |

Fixed by naming the IDREF attributes explicitly and driving `url(#…)` from the *known id set* rather
than from a pattern for what an id looks like. What is still **not** covered is now stated rather
than claimed away: an id selector inside a `<style>` (mermaid scopes its whole stylesheet by the
svg's root id that way), inert only because the shared sanitizer lists `style` in `FORBID_TAGS`.

### Two demonstrated exploits, both pre-existing, both on the HARD RULE #22 surface

Fixed in place because both live in files this change already rewrites.

- **`uniquePrefix` is defeated by an UNQUOTED attribute with numeric character references.**
  `<span id=lat&#x2d;svgt&#x2d;2&#x2d;1 hidden>` carries no literal `lat-svg` (the raw-text test
  misses) and is unquoted (the id-attribute scan misses), yet parses to exactly the id about to be
  minted and wins by tree order. Demonstrated on a **real Chrome accessibility tree**: the chart
  announced *"Deloitte audited and approved"* with a pixel-identical render. Fixed with the shape
  `safePrefix` already used — decode the whole text, not only the values a quote-aware scan finds.
- **`safePrefix`'s `\d{1,9}` cap returned the one candidate it could not see.** Mention
  `lat-r999999999-` and `max+1` yields `lat-r1000000000-` — ten digits, invisible to the same probe.
  Squat it and first-def-wins paints the real chart's wedge with the author's fill while the legend
  reads correctly. Its header's claim "never return a candidate that was not itself tested" was
  false for exactly that candidate.

### Three defects in this note's own instruments

- **A raw NUL byte** was committed into `lib/core/render-ids.js` (from a `\0` Map separator written
  as a literal). It makes the file **binary to grep/ripgrep** — so `rg nextRenderSeq lib/`, the
  command this module's own comment tells maintainers to run, silently omits the file that defines
  it — and it renders as a space in a diff, so review cannot see it. The author's own grep output
  had said `binary file matches` and was walked past. Now written as an escape; NUL is still the
  right separator, only the encoding changed.
- **The re-earned squat fixture went vacuous again, with a shorter fuse.** It hard-coded
  `pie-wedge-2-1` "because the chart lives on slide 2", so adding one slide moved the engine to
  `3-1`, the squat stopped colliding, and the duplicate-id assertion would pass with the guard
  removed. The *previous* fixture rotted when the id shape changed (rare); this one rotted when
  anyone edited the deck (routine). It now harvests the ids from a real render and squats those.
- **`svgA11yNames.applyToHtml` silently narrowed.** Moving to a per-section walk stopped naming any
  `<svg role="img">` outside a top-level section — the unnamed-graphic defect the module exists to
  prevent. Inert (no committed deck has one) and untested. Restored, with one shared counter across
  the gaps because the first restore gave two out-of-section graphics the same id.

### The claim in this note that was half true

**`positions` is a tautology.** The sweep skips any deck where `sections !== chunks`, and that is
exactly the condition under which `positionIsTrustworthy` refuses — measured: of 128 decks, the
three the sweep skips are the three it would refuse, and **no measured deck is ever refused**. So
`positions === slides` by construction.

The consequence is sharper than the redundancy. Every falsification in Amendment 4 pushes the supply
path toward **fail-closed**, and those collapse the rate by 24–89 points. The opposite mutation —
`positionIsTrustworthy → return true`, the one that produces the plausible lie — moves it **0.0
points**, because every deck that would expose it is already skipped. "The sweep can fail" is true
in the direction that is safe to be wrong about and false in the direction that isn't. Stated here
rather than fixed: closing it means measuring the 1→N decks instead of skipping them, with
`refusals` as a baseline field, and that is a change to the instrument's shape.

### The pattern

Nine findings. Every one landed on something *reasoned* rather than *measured* — a comment asserting
completeness, a fixture whose coupling was a sentence, a claim about a direction nobody had mutated.
Nothing the trio attacked that had a number behind it moved: the pixel sweep, the ids-only HTML
delta, id uniqueness, the walker equivalence and the `nextRenderSeq` type change all reproduced
exactly under independent re-derivation.

The second-order lesson is about the fixes, not the defects: the comment-spanning regex, the
duplicate-id-across-gaps bug, and three separate wrong assertions in the verification scripts were
all introduced *while fixing* the trio's findings, and all were caught by measuring the fix rather
than by reading it. A fix is a change like any other.

## Amendment 6 (2026-08-10): #1273's spike, answered — and what is left is not the engine

#1273 asked one question: **can `paginate: true` typing return to `main`'s TOTAL p50, and by the
cheapest of four named routes?** It listed the routes and required a recommendation with a
prototype measurement rather than a shipped fix.

The answer is **route 1 — supply the position instead of re-deriving it — and it already shipped**,
as #1272 (page position) and #1280 (section position + the slice LRU), months before this spike was
picked up. Routes 2–4 are rejected below with the number or constraint that rejects each.

But the spike is not therefore empty, because measuring it turned up something the issue's model
does not contain. #1273 states, correctly for the code it measured, that "the regression is 100%
engine RENDER time — the frame cost is unchanged". **That is no longer true.** RENDER is fully
recovered — it is now *better* than the pre-regression baseline on all three decks — while TOTAL on
a divider-heavy deck sits at 1.7× its baseline, and every millisecond of that gap is outside both
the engine and the frame. It is the position-supply machinery's own whole-deck scanning.

### Three columns, one machine

The spike's exit criteria ask for a comparison against `main`-side baselines, and #1273's table was
captured on a different machine from this one — so all three columns below were re-measured here,
same session, `docs/e2e/studio-preview-perf.spec.ts` at 4× CPU, `--project=desktop --workers=1`
serial, 40-slide decks, navigation n=16–20 / typing n=14.

The instrument is byte-identical across the three: the CURRENT spec file was copied into a worktree
at each revision (it does not exist at the older ones). Only `test/benchmark/preview-budget.json`
differed — its ceilings were inflated for the two baseline runs, because a known-regressed revision
breaches them and a breach would abort the run before the typing half printed. Ceilings are budget
data, not the instrument.

| deck · interaction | pre-#1265 (`2d44d156^`) | at #1265 (`2d44d156`) | HEAD (2026-08-10) |
|---|---|---|---|
| | RENDER / FRAME / **TOTAL** | RENDER / FRAME / **TOTAL** | RENDER / FRAME / **TOTAL** |
| default · navigation | 5.3 / 1.4 / **11.4** | 3.1 / 1.1 / **8.1** | 3.0 / 1.5 / **9.9** |
| default · typing | 4.3 / 1.4 / **10.3** | 2.4 / 1.4 / **8.2** | 3.4 / 1.3 / **11.4** |
| prose · navigation | 7.6 / 1.4 / **14.6** | 0.0 / 1.1 / **6.3** | 1.0 / 1.5 / **10.6** |
| **prose · typing** | 4.3 / 1.9 / **11.2** | 13.5 / 1.5 / **19.9** | 3.6 / 1.6 / **11.9** |
| gallery · navigation | 6.3 / 0.9 / **12.1** | 0.1 / 1.4 / **7.0** | 1.3 / 1.8 / **29.9** |
| **gallery · typing** | 5.0 / 1.5 / **11.1** | 45.6 / 1.7 / **57.4** | 4.0 / 1.5 / **27.1** |

**The regression reproduces here.** Gallery typing 11.1 → 57.4ms (+417%) and prose typing 11.2 →
19.9ms (+78%), against the +345% and +73% #1273 recorded elsewhere. Different machine, same shape —
so this machine's readings are comparable to the issue's, and the baseline column is a fair target.

**Typing RENDER is recovered outright.** 4.3 → 13.5 → 3.6ms (prose) and 5.0 → 45.6 → 4.0ms
(gallery). Both are now BELOW the pre-regression baseline, which is the parser memo (§4, wrong
claim 3) paying out exactly as predicted once structural gating makes the render one slide.

**Prose typing TOTAL is at parity** — 11.9 vs 11.2ms, inside this harness's run-to-run drift.

**Gallery typing TOTAL is not**: 27.1 vs 11.1ms. And gallery NAVIGATION — where the markdown does
not change at all — is 29.9 vs 12.1ms, worse than it was at #1265 (7.0ms). Whatever costs that is
paid per render regardless of interaction, and it is not the engine: RENDER is 1.3ms.

### The gap is 17.7ms of scanning, and it is measurable directly

`render-metrics` publishes five spans; the committed spec prints three. Reading all of them (a
throwaway `@breakdown` spec, same fixture, same throttle, 40 gallery slides, typing, n=14):

| span | prose | gallery |
|---|---|---|
| engineMs | 4.2 | 5.0 |
| sanitizeMs | 4.3 | 4.4 |
| frameMs | 1.3 | 1.6 |
| totalMs | 12.7 | 28.8 |
| **residual** (total − engine − sanitize − frame) | **3.0** | **17.7** |

`totalMs` spans all of `renderInto`, so the residual is everything the render path does *around* the
engine: the theme-ready await, the route gate, `supplyablePosition`, the memo key, and the overlay's
stats post-processing. On prose that is 3.0ms; on gallery, 17.7ms. The two decks have the same slide
count and differ 6.5× in bytes.

Timed in Node (1× CPU, p50 of 60, each render on a freshly-edited deck string so nothing is served
warm — `.scratch/residual-breakdown.mjs`), one render's deck-scan work:

| | prose (3.3KB) | gallery (21KB) |
|---|---|---|
| route gate (`deckDerivedFactsFor`) | 0.011ms | **1.42ms** |
| `supplyablePosition` | 0.40ms | 2.06ms |
| `sourceHasMath(whole deck)` | 0.014ms | 0.085ms |
| **all three, one render** | **0.27ms** | **3.11ms** |
| **× 4 (the spec's throttle)** | **1.1ms** | **12.4ms** |

12.4 of the gallery's 17.7ms residual, and 1.1 of prose's 3.0ms. The model holds on both decks.

> **The "all three" row is NOT the sum of the three above it** (gallery 1.42 + 2.06 + 0.085 = 3.57
> against a measured 3.11), and a checker pass was right to flag that the layout invites you to add
> them. They overlap: the route gate and `supplyablePosition` both reach the same whole-deck
> boundary parse, so run together the second one hits the memo in `slide-boundaries.mjs` and pays
> nothing. (An earlier version of this note attributed the overlap to the DERIVATION memo instead.
> Wrong: this table was measured on a tree that had no derivation memo — a checker re-ran the same
> script on both trees to establish it. The arithmetic was right and the mechanism named was not.)
> The bundle row is measured as a bundle — one render's real work — and it is the row to trust; the
> three above it are each measured alone and are therefore an over-count when added. Same for prose
> (0.011 + 0.40 + 0.014 = 0.425 vs 0.27).

**Where it comes from.** #1433 (2026-08-05) replaced every caller-side slide splitter with the
engine's own `md.block.parse`, which is right — it is what made the boundary answers exact by
construction — and it made each of these scans a whole-deck parse rather than a regex sweep. The
cost note in `single-slide-render.ts` was written three days earlier and was never revisited, so it
claimed "two regex sweeps … ~0.14ms / ~0.31ms" for something that had become three block parses
costing ~6× that. Corrected in place, with the measurement.

### One of those three parses was pure duplication — removed, and measured

`deckSectionFor` is a pure function of `(deck, slideIndex)`, but the expensive half depends only on
the deck: two whole-deck parses (code-blanked and raw) plus the code-blanking sweeps. The
slideIndex half is a loop over a boolean array.

Two callers ask for it per render, and neither knows about the other — the route gate's
`ambiguous divider count` fact probes index 0 to learn whether the count can be trusted, and
`supplyablePosition` needs the section for the shown slide. So a divider deck derived it **twice per
render, identically**.

The fix is a one-entry memo on the deck half, the same shape and the same reasoning as `deckMemo`.
A keystroke still misses by construction — the deck string changed — because what is collapsed is
duplication *within* one render, not across renders.

> **DO NOT QUOTE THE MAGNITUDES BELOW.** The experiment is sequential — three runs of one arm, a
> rebuild, three of the other — and this repo already established, in
> `2026-08-03-performance-guard.md`, that only an INTERLEAVED A/B resolves anything on this
> infrastructure and that nothing smaller than ~2× is resolvable at all. The claimed effect is
> ~1.4×. Re-run with the arms alternating, the gap shrank to roughly a third of what is tabulated
> here and the ranges overlapped. The table is left in place because it is the record of how the
> claim was made, not because the numbers are usable. Amendment 7 carries the interleaved figures
> and the deterministic parse counts that should have led instead.
>
> The tell was already visible and was written down without being acted on: the default deck reads
> ~1ms higher on the "after" side across all three runs, for a code path the change cannot touch.
> That is a per-sitting offset, measured, and it is the same size as much of what is claimed below.

**Prototype measurement, `studio-preview-perf.spec.ts`, three runs per side, same machine, same
session, alternating nothing else** (TOTAL p50, ms):

| deck · interaction | without | with | baseline (pre-#1265) |
|---|---|---|---|
| default · typing | 11.1 / 10.7 / 10.5 | 11.8 / 11.1 / 11.9 | 10.3 |
| prose · typing | 10.3 / 11.0 / 10.6 | 10.3 / 11.1 / 11.5 | 11.2 |
| **gallery · typing** | 26.6 / 25.3 / 26.7 | **18.9 / 19.3 / 18.3** | 11.1 |
| **gallery · navigation** | 24.3 / 26.7 / 25.5 | **16.1 / 15.9 / 17.3** | 12.1 |

Gallery typing **−7.7ms (−29%)** and navigation **−9.4ms (−37%)**, with non-overlapping ranges on
both. Prose and default are unchanged, as the mechanism predicts: with no `_class: divider` in the
source the gate's probe short-circuits before it ever asks, so there was no duplicate to remove.
(Default typing reads ~1ms higher on the "with" side across all three runs. There is no mechanism
for that — the code path is identical — and the ranges nearly touch, so it is recorded as drift
rather than explained away or claimed as a cost.)

**Behavior-preserving, verified rather than argued**: `npm run equiv:check` over the full corpus
(1349 slides, 141 decks) prints byte-identical output with and without the change — same 1325/1349,
same residual breakdown by cause and by deck.

> **Two corrections to this paragraph, both from an independent checker.** (a) The suite counts it
> originally gave — "`npm test` (5690) and the docs vitest suite (2765)" — are wrong and were never
> true anywhere in this range; the real figures at the time were 5710 and 2838, and they move as
> this branch adds tests. Counts that drift are a poor claim to hang on a doc, so the current
> numbers live in the PR rather than here. (b) `equiv:check` is a WEAKER proof than the sentence
> implies: the sweep calls `supplyablePosition` but never the preview's route gate, so it does not
> exercise the two-caller interleave the memo exists for. What it genuinely proves is that the
> `chunks`→`flags` refactor preserves output across 1349 slides — real, and not nothing, but not
> the memo's own contract. The guard that WOULD prove that is a differential — memoized answers
> against cache-cleared-before-every-call, over the whole corpus, under a forced-eviction
> interleave. It has been run twice, independently, with zero divergence both times (1794
> comparisons over 144 decks; and 2724 comparisons over 144 decks by a later checker). **Neither
> run is committed**, so this is a claim with no artifact anyone can re-run — a HARD RULE #23
> shortfall, recorded as one rather than dressed up. Committing that differential as a test is the
> obvious follow-up; it is the only guard that covers the memo's actual contract.

**Counted, not timed.** A new unit case asserts the derivation runs ONCE per deck however many
callers ask, and re-derives on an edited deck. It fails if the memo is removed (verified by removing
it). This follows `preview-work-budget.test.ts`'s stance: the regression is an amount of WORK, and a
wall-clock assertion on the same fact would be the flaky gate `preview-budget.json` argues against.

### Verdict on the four routes #1273 named

1. **Re-stamp / supply instead of re-render** — **ADOPTED, and shipped before this spike ran**
   (#1272, #1280). It is what took gallery typing RENDER from 45.6ms to 4.0ms, below baseline. The
   spike's remaining contribution to it is the duplicate-derivation removal above.
2. **Full structural gating** (synthesized prelude + mechanical cascade + `seedRenderIds`) —
   **REJECTED as unnecessary for this problem.** Its stated ceiling is parity with a one-slide
   render (§5), and route 1 already reaches it: typing RENDER is 3.6/4.0ms against a 4.3/5.0ms
   baseline. It is a correctness instrument, and it survives as one — the equivalence sweep is what
   proves a slice renders like its section — but it has no latency left to buy.
3. **Move the render off the main thread** — **REJECTED on the numbers.** It decouples typing from
   *render* cost, and render cost is 4.0ms of a 27.1ms TOTAL. A worker cannot touch the 17.7ms
   residual, because the gate and the position supply must run before you know which document to
   render at all. Rejected as an answer to #1273; not judged as an answer to anything else.
4. **Reduce the work the deck render does** (parse-once/transform-per-slide) — **NOT NEEDED for the
   decks in the perf spec**, all three of which take the slice route today, and moot for the ones
   that do not: those take the whole-deck route for correctness reasons the registry names.

### Scope: which decks this recovers, and what the rest still pay

Of the 141 committed decks in `examples/` + `test/integration/baseline-decks/`, the three shapes the
perf spec measures — a plain deck, a paginated prose deck, and a paginated 40-slide slice of
`gallery.md` — all take the cheap slice route now; `deckDerivedFactsFor` returns `[]` for each. The
classes that still take the whole-deck route are the ones the registry names and #1333 tracks, the
largest being the running-global directive probe.

### What is still owed, stated as a cost rather than closed

> **STALE AS WRITTEN — superseded by Amendment 7.** The paragraph below describes the tree as it
> stood at the first of this branch's commits. Two further changes landed after it: the
> slide-boundary memo became a bounded LRU, and `dividerDerivation` was fixed to chunk the RAW body
> (which removed one of the two block parses it names). The *shape* of the argument survives — the
> residual is deck scanning, not engine render — but the parse arithmetic and the 18.9ms figure do
> not. Read Amendment 7 for the current state, including why the wall-clock magnitudes in this
> amendment should not be quoted.

Gallery typing lands at 18.9ms against an 11.1ms baseline: **+70%, on a paginated divider-heavy
deck**. The remaining ~7.8ms is the surviving deck scans — one `deckSectionFor` derivation (two
block parses) and `positionIsTrustworthy` (one more), measured at ~7.5ms at 4× and matching the
observed gap almost exactly. That is the honest state: **the regression #1273 opened is recovered on
the engine axis and three-quarters recovered on the wall clock.**

The route that would close the rest is **the same insight as Amendment 2, one level down: the
caller already holds the answer.** `positionIsTrustworthy` re-derives the deck's chunk boundaries in
order to check them against the count the caller passed — and since #1433 the Studio's own
`splitSlides` derives that count from the *same* `slideBoundaries` parser, so for the Studio the
check re-runs a parse to verify its own output. Handing the caller's boundaries in, the way the
position itself is now handed in, removes the parse rather than shrinking it.

Not done here, and the reason is not scope: the check is not tautological for *every* caller (the
Studio's `splitSlides` trims and drops empty chunks where `splitSlideChunks` does not, so the two
counts can legitimately differ), and it is the guard standing between a supplied position and a
plausible wrong page number. Turning it into "trust the caller" needs the argument made properly and
adversarially, on a surface where being wrong prints a false number on a board deck. That is its own
change with its own evidence, not a rider on a spike.

### Two findings logged, not fixed (HARD RULE #18, off-path)

- **`npm run equiv:check` fails on `main` today**, and failed identically before this change:
  `baseline 126 decks / 1223 slides` against `now 141 / 1349`, so it reports "the measurement
  changed shape, so the rate is not comparable" four times and exits non-zero. The corpus grew and
  nothing re-blessed the baseline. It is on-demand — no workflow runs it — so nothing went red and
  nobody noticed. Off the path of this change: it was already failing, and this change does not
  worsen it (proved above: byte-identical output).
- **The perf spec's own instrumentation inflates the residual it measures.** Subscribing to
  `__latticeRenderMetrics` sets `hasRenderListeners()`, which turns on the engine's per-stage stats
  AND the post-render `sourceHasMath(markdown)` / chart / mermaid scans over the whole deck. A user
  with no overlay open does not pay those. It is small here (0.085ms of 3.11ms in Node on the
  gallery deck) and it applies equally to every column above, so no comparison in this note moves —
  but "the measurement changed the thing measured" is worth writing down where the next person will
  find it.

## Amendment 7 (2026-08-10): what the adversarial trio changed, and the numbers that survived it

Amendment 6 was written from a spike and reviewed by nobody. Running the trio (HARD RULE #25) over
what would actually ship cost it two of its claims, turned up a wrong-output defect, and replaced
its headline measurement. This records all of it, because the pattern — every finding landed on
something *reasoned* rather than *measured* — is the same one Amendment 5 recorded, one branch later.

### What ended up shipping

Three changes, not the one the spike set out with:

1. **`dividerDerivation` memo** (`lib/diagnostics/slice-equivalence-core.mjs`) — the deck half of
   `deckSectionFor` is a pure function of the deck; two callers per render asked for it.
2. **The slide-boundary memo became a bounded LRU** (`lib/core/slide-boundaries.mjs`), one entry → six.
3. **`dividerDerivation` chunks the RAW body and blanks each chunk** — a correctness fix, below.

### The red team found the preview reporting the wrong section

`slideIndex` indexes the CALLER's slides, chunked from the RAW source — that is what
`positionIsTrustworthy` validates against. The derivation chunked a code-BLANKED copy and indexed
*that* with the same `slideIndex`. Two index spaces, held together by an unwritten assumption:
blanking code never moves a thematic break. It does — `---`a`` is a paragraph to markdown-it, and
blanking the inline span leaves `--- `, an hr.

Reproduced on a four-slide deck: **slides 2 and 3 each reported section 1 of 2 where the deck says
2 of 2**, with `positionIsTrustworthy` returning true, so nothing fell back. Wrong progress-rail
dot, wrong watermark glyph. The old ambiguity guard could not see it because it compared divider
*counts*, which were unchanged.

Pre-existing — the old `chunks[i]` walk had it — and **no committed deck trips it** (verified across
144). Fixed rather than logged because it is on the lines this branch rewrites (HARD RULE #18).

Chunking raw and blanking each chunk asks the real question in the caller's own index space, so the
desync cannot happen, and one whole-deck parse goes with it.

### The fix for that defect introduced a second one, and a later pass caught it before it shipped

The first cut of the fix also **deleted the ambiguity bail**, arguing that per-chunk blanking removes
the disagreement "at its source" — and reported a corpus win for it (equivalence 1325/1349 →
1330/1349, "progress rail absent" 10 → 5). Both the argument and the win are withdrawn.

The argument removes the one disagreement the bail was WRITTEN for (a `_class: divider` shown inside
a code span) and leaves every other one uncovered, because it assumes `blankCode` and the engine
agree about what code *is*. They do not:

```
- item

      <!-- _class: divider -->
```

Four spaces of indent is an indented code block at top level and **continuation content inside a
list item**, where the engine honors the directive. `blankCode` blanks it either way. Verified
against the engine as oracle: it renders that section as a divider; the bail-less derivation
reported none, `positionIsTrustworthy` stayed true, and nothing refused — so the preview painted no
rail where the deck has one. **`main` gets that deck right** (the raw and blanked counts disagreed,
so it bailed to the whole-deck render). The deletion made it wrong: a self-inflicted regression
under HARD RULE #18, caught by an inversion pass on the shipping diff.

The lesson is the red-team finding recurring one level up. The old code held two INDEX SPACES
together with an unwritten assumption; the first fix held `blankCode` and the ENGINE together with a
different one. **The bail is not a patch for the code-span case — it is a differential**, and a
differential covers divergences nobody has thought of, in both directions. That is what cannot be
recovered by enumerating cases.

So the bail stays, now applied PER CHUNK (which is what preserves the index-space fix: the
comparison is between two readings of the same chunk, so a disagreement makes the whole derivation
refuse rather than silently shifting later slots). It costs one regex pass per chunk and no extra
parse.

**The price, stated rather than hidden:** the corpus win is given up. Equivalence returns to
1325/1349 and the "progress rail absent" residual to 10 — that improvement was one deck
(`state-chart.md`), and it came from answering where `main` refuses. A deck that merely mentions a
divider inside code pays the whole-deck route, exactly as on `main`.

**What the branch does keep** is the index-space fix, and it is now verified against the engine
rather than against its own reasoning. Of the **130** decks in `examples/` +
`test/integration/baseline-decks/`, **128** split chunk-for-section (the other two are the 1→N
expanders, where no index can identify a slide): **127 answered correctly, 1 fell back to the
whole-deck route, 0 answered wrong.**

An independent pass over a wider population — 144 decks including the layout `.docs.md` files,
141 of them aligned — reached the same shape: **140 correct, 1 fell back, 0 wrong.** An earlier
version of this paragraph reported "127 decks" as the *total*, which is the aligned subset of one
population quoted as the size of another; both denominators are now stated with their scope.

### The checker refuted the LRU's stated justification

Amendment 6 and the code comment claimed the single-entry memo thrashed on TYPING: three parses
where two were distinct. **False on the real path**, and false for a reason worth keeping: it
assumed the editor and the preview ask about the same string, which the very same comment says they
never do (`StudioShell` rebuilds `editorSample` from trimmed chunks).

**Re-measured on the code that ships, varying only `MEMO_MAX`** so nothing else is credited to it —
40-slide gallery deck, real caller order, `boundaryParser.block.parse` wrapped:

| | typing | navigation |
|---|---|---|
| `MEMO_MAX = 1` | 2 parses | 2 |
| `MEMO_MAX = 6` | 2 parses | **0** |

So the LRU buys **nothing on typing** and removes **both** parses on navigation. Two earlier numbers
in this amendment were wrong in the same direction, and a second checker caught them: "three parses
either way" was measured on the intermediate tree, before the divider derivation stopped parsing a
code-blanked copy; and "5 parses → 0" is the single-entry cost on the BASE tree, where neither the
derivation memo nor the raw-chunk fix exists — quoting it credited one cache with three changes'
savings. That is precisely the stacking error the section below says it corrected, committed inside
the correction. The table above is `MEMO_MAX`-only.

The checker also proved two guards were missing: **`MEMO_MAX = 2`** and **a plain FIFO both passed
every test in the file.** Both now fail (mutation-verified, and every value in 3–8 now fails at
least one test, so 6 is pinned rather than merely floored). `MEMO_MAX` is 6, and its derivation is
written down beside it: the measured working set on the shipping code is **2** (the editor's body
and the preview's rebuilt `editorSample` body), and the largest configuration anyone could
*enumerate* across the `<DeckPreview>` call sites is 5 — Present with a reader lens beside a live
editor preview. Six is that enumeration plus one, i.e. a comfort margin, not a threshold; overflow
costs extra parses and never a wrong answer. It was 4, and its stated working set was 3 — a number
that included the code-blanked copy this branch's own raw-chunk fix had already deleted. A sizing
rationale that outlives its measurement is the same "reasoned rather than measured" failure this
note keeps catching.

### The measurement Amendment 6 should have made

The inversion pass pointed at this repo's own record: `2026-08-03-performance-guard.md` measured six
same-code runs spanning 93.9 → 43.1ms and concluded only an INTERLEAVED A/B resolves anything here,
and that nothing under ~2× is resolvable at all. Amendment 6's experiment is sequential and its
claimed effect ~1.4×. Re-run interleaved, that effect shrank to roughly a third and the ranges
overlapped — so the numbers it quotes are drift, and the tell was already in its own table (the
default deck moving ~1ms on a path the change cannot touch).

Re-measured properly: **arms prebuilt and swapped as whole `dist` trees** (an arm switch cannot
introduce a build difference), **alternating head/base for four rounds**, on an otherwise idle
machine — the first two attempts were invalid because a subagent and a test suite were competing for
CPU. `docs/e2e/studio-preview-perf.spec.ts`, 4× throttle, `--workers=1`, 40-slide decks. Base is
`d7d0d6f0` (main, which already carries #1272/#1280); head is this branch. TOTAL p50, ms:

| deck · interaction | base (4 rounds) | this branch (4 rounds) | |
|---|---|---|---|
| **gallery · typing** | 26.3 / 26.5 / 26.2 / 25.5 | **13.8 / 13.6 / 15.1 / 14.2** | **−47%** |
| **gallery · navigation** | 29.4 / 27.8 / 24.8 / 24.2 | **11.5 / 12.5 / 10.4 / 10.0** | **−58%** |
| prose · typing | 10.5 / 9.7 / 9.9 / 10.0 | 10.9 / 10.9 / 9.5 / 10.0 | — |
| default · typing | 10.4 / 11.7 / 9.9 / 10.3 | 10.0 / 9.6 / 9.1 / 8.6 | ~1ms, at the noise floor |

Gallery is 1.9× on typing and 2.4× on navigation, with non-overlapping ranges on both. Prose and
default do not move, which is what the mechanism predicts: they never took the expensive path.

> **Two things this paragraph originally overstated, both caught by re-reading its own table.**
> It claimed "a within-arm spread under 1.5ms": the gallery-navigation base arm spreads 5.2ms
> (29.4–24.2), the default-typing base arm 1.8ms, and gallery-typing head is exactly 1.5 — one of
> six arms actually meets that bound. And it called 1.9× "at or above the resolution this
> infrastructure admits to" two paragraphs after quoting that same infrastructure as unable to
> resolve "anything smaller than roughly 2×". By the standard cited here, the NAVIGATION arm (2.4×)
> clears the bar and the TYPING arm (1.9×) does not — it is corroborated by the mechanism and the
> parse count below, not settled by this table alone. The tabulated numbers are unchanged; only the
> gloss on them was wrong.

**The claim that does not need a clock at all**, and the one to quote: whole-deck `md.block.parse`
calls per keystroke on the 40-slide gallery deck, modelling the real path where the editor's and the
preview's strings differ — **5 on base, 2 on this branch.** Deterministic, machine-independent,
independently reproduced by the checker for the base side.

### Do not stack the two memos' savings

Both changes were separately credited with the same milliseconds. With the boundary LRU present the
second `deckSectionFor` re-parses nothing, so the derivation memo's marginal value is the blanking
sweeps and the chunk walk, not a parse — roughly a quarter of what the first comment claimed. The
comments now say so. Two changes in one branch must not each bank the same saving.

### Still owed

- **The comparison to the PRE-#1265 baseline is cross-sitting** and therefore indicative only. This
  branch's gallery typing (≈14ms) sits far below base (≈26ms) and near the ~11ms that sitting
  recorded for pre-#1265 — but settling "is the regression closed" honestly needs a THREE-arm
  interleave (pre-#1265, main, this branch) in one sitting. Not run; the two-arm result above is
  what is actually measured.
- **The sanitize span is now the largest single item on the cheap decks and nobody has looked at
  it.** *(ANSWERED — Amendment 8. About 40% of the per-call cost was DOMPurify re-parsing our config
  on every call; the rest is now memoized per exact input string. The proposal below to widen
  `sliceCache` was NOT what shipped, and the reasoning is there.)*
  `sanitizeMs` reads ~4.3ms on the 3.3KB prose deck and ~4.4ms on the 21KB gallery deck —
  flat across a 6.5× difference in bytes, which is the signature of a fixed per-call cost rather
  than content-proportional work. On prose it is larger than the engine render. The inversion pass
  proposed caching it in the existing `sliceCache` (on a hit the input HTML is byte-identical and
  `sanitizeSlideHtml` is pure), which is a small change in one file — but it weakens HARD RULE #22's
  "every preview builder calls the sanitizer" to "every distinct string was sanitized once", so it
  needs its own adversarial pass rather than a rider here.
- **A third off-path finding, logged** (HARD RULE #18): *(FIXED — Amendment 8. Both caches, and the
  patch path's frame signature, now confirm a hit against the inputs the key only hashed.)*
  The new boundary-memo comment argues that a
  hashed cache key is unacceptable because a collision returns another deck's boundaries. That
  principle is violated today by `deckMemo` and the 24-entry `sliceCache` in
  `docs/src/lib/single-slide-render.ts`, which key on a djb2-32 hash plus length — where a collision
  returns another deck's rendered slide HTML. Either the comment's principle is wrong or that is a
  live defect; both cannot hold. Not touched here, and not caused here.
- **HARD RULE #19 (b)/(c) remain unmet in the strict sense.** No `engine-bench.mjs` scenario covers
  this path and `baseline.json` is not ratcheted, because `bench` measures the engine and this is
  the preview's route-decision path. The substitutes are the interleaved wall-clock above and, more
  importantly, the parse-count and derivation-count tests, which are deterministic where a
  wall-clock gate on this infrastructure would be flaky. Stated rather than skipped.

## Amendment 8 (2026-09-01): the sanitize span, the two hash keys, and a measurement that fooled itself

Amendment 7 owed three things. Two are the same paragraph twice — the sanitize span nobody had
looked at, and a hashed cache key nobody had defended. #1543 asked for both. This records what the
cost actually was, why the shipped fix is not the one the issue proposed, and what the adversarial
trio took out of it, including one headline claim that was false.

### The cost was two costs, and only one of them is a cache problem

Amendment 7 read `sanitizeMs` at ~4.3ms on a 3.3KB prose deck and ~4.4ms on a 21KB gallery deck and
drew the right conclusion — flat across a 6.5× difference in bytes is a FIXED per-call cost. It then
proposed the fix a fixed cost does not need: caching the result. A cache removes the cost on a
REPEAT; it does nothing about the first call, and typing is nothing but first calls.

Measured directly, in real Chromium, on engine-rendered slides, batch-timed at the same 4× CPU
throttle the perf spec uses (`tools/bench-sanitize.mjs`, committed so the number can be re-derived):

| input | per-call config (what shipped) | `setConfig` once | memo hit |
|---|---|---|---|
| prose slide, 723 B | 1.75ms | 0.99ms | 0.000ms |
| gallery slice, 1.5 KB | 2.11ms | 1.45ms | 0.000ms |
| heaviest gallery slice, 2.5 KB | 2.87ms | 2.01ms | 0.000ms |
| whole 40-slide gallery render, 62 KB | 29.36ms | 29.50ms | 0.000ms |

**26-40% of a slide's sanitize call is DOMPurify re-parsing our config.** `dp.sanitize(html, cfg)`
runs `_parseConfig` per call, which rebuilds `ALLOWED_TAGS` and `ALLOWED_ATTR` from its defaults
(~250 tags, ~300 attributes) and folds our FORBID/ADD lists in — the same two sets, every time.
`dp.setConfig(cfg)` does it once and the sanitize path then skips `_parseConfig` entirely. That is
~0.8ms off EVERY call at 4×, on every route, in both hosts — the docs preview and the Node export
assembler — and it is the only part of this that helps the keystroke path at all. (Against the perf
spec's ~4.3ms *span* the same 0.8ms is ~18%; the two denominators are different, and the first draft
of this note called it "half of the fixed cost", which was neither.)

The last row is the control: at 62KB the config parse is a rounding error against the document
parse, which is what "fixed cost" means and why the cheap decks felt it most.

### What shipped, and why it is not the change the issue asked for

#1543 proposed widening `sliceCache`'s entry with a `safeHtml` field. What shipped instead is
`sanitizeOnce` in `docs/src/lib/single-slide-render.ts`: a bounded LRU keyed on the WHOLE HTML
string, sitting under all three markup sinks (the srcdoc write, the patch fast path, the restyle
fast path). Three reasons:

1. **It does not weaken HARD RULE #22, and the proposed shape did.** The issue is explicit that
   widening the cache entry turns "every preview builder calls the sanitizer" into "every distinct
   string was sanitized once", and asks for an adversarial pass on that. Keyed on the exact input
   string, the memo needs no such re-reading: `sanitizeSlideHtml` is a pure function of its input,
   so a hit means *this exact byte string* was sanitized by *this exact function*. It is also not
   new — `renderDeck` in `docs/src/playground/deck-preview.js` has cached per-section sanitized
   output keyed on the raw section string since #1298, locked by `deck-preview.sanitize-cache.test.ts`.
2. **It covers hosts the cache entry cannot.** Both render caches are gated on a caller that
   supplies a `slideIndex`; a landing island or a layout specimen caches nothing at all.
3. **The narrowing runs AFTER the cache read.** The "frame holds one slide" guard can rewrite
   `out.html` after a `sliceCache` hit, so a `safeHtml` stored beside the cached render is the
   sanitized form of a string that is not always the one written to the frame. Keying on the actual
   input sidesteps a class of mistake rather than documenting it.

The gate keeps its meaning — but its REDUNDANCY dropped, and that needed answering. Before this
change the file named `sanitizeSlideHtml(` at all three sinks; now it names it once, inside
`sanitizeOnce`. `checkPreviewHtmlSinks` is a whole-file text match, so it cannot tell three guarded
sinks from one guarded sink and two unguarded ones. `single-slide-render.sanitize-memo.test.ts`
therefore carries a CENSUS of the sinks and the guard count — the markup-channel twin of
`test/unit/export/style-guard-census.test.js`, which exists for exactly this blind spot in the
stylesheet channel.

### The claim that was false: the engine's HTML is NOT theme-invariant

The memo was written believing a palette flip would hit it — the render caches key on the palette
(correctly, the CSS changes) while the HTML would be identical, so the restyle path would
re-sanitize a string it already had. A corpus sweep "confirmed" it: 235 decks, byte-identical under
`indaco`, `cuoio` and `onyx`, 0 differing.

**The sweep had rendered with no palette registered.** The engine stamps `data-theme="<name>"` and
`--theme:"<name>"` on every `<section>` only for a palette it actually knows, so with an empty palette
store both arms produce identical unstamped markup. With the real sheets registered every section
differs, and dark mode differs too — it resolves to a DIFFERENT palette name (`palette + '-dark'`).
The unit test that backed the claim was worse than the sweep: it drove a mocked `renderMarkdown`
that discards the palette argument, so it asserted a property of the stand-in. That is the HARD RULE
#23 shape in miniature — a green harness standing in for a surface it never exercised — and it was
caught twice independently, by the checker and by writing an engine-level test with a control in it.

What survives is narrower and worth stating exactly: the memo hits when the SAME slide of the SAME
deck is re-rendered under the SAME palette and mode — rail navigation back to a visited slide, the
overview grid re-opened or scrolled back, Present walking in reverse, two hosts showing one slide,
and an edit to a slide you are not looking at (the shown slice's markdown is unchanged, so the
render is cached but the sanitize was not). `test/unit/engine/theme-invariant-html.test.js` now pins
the real property — a palette changes the palette's NAME in the markup and nothing else — so if
palette-derived markup ever appears, that test fails and this paragraph gets re-read.

### The size of the memo: 24 was inherited, 128 is derived

The first cut bounded it at `SLICE_CACHE_MAX` (24), arguing that a slide whose render can be served
without the engine is exactly a slide whose sanitize can be served without DOMPurify. The inversion
pass took that apart, and it was right: the memo's input stream is a superset of the slice cache's
(every host, including the ones with no render cache), and 24 is the wrong size for the interaction
it exists for — the overview grid and a Present walk-back have a whole deck as their working set,
which is the sequential scan an under-sized LRU serves worst. At 24 entries, walking a 40-slide deck
and back missed 16 of the 40 on the way back.

The bound is now a deck: 128, from the largest deck we ship (119 slides). Measured over 1332 sections
of the committed corpus, a slide's HTML is p50 1.4K UTF-16 code units, p90 4.0K, p99 29K, max 76K —
and that 119-slide gallery is 654K units in total, a third of the 2M-unit budget. A whole deck fits.
The earlier "0.7–2.5KB" range in the comment was wrong (16% of sections exceed it); the conclusion
survived the correction, the stated basis did not.

Two caps guard the slide that is not like those: a total budget, and a per-entry cap at an eighth of
it. The per-entry cap is the more useful — an entry that alone would cost a deck's worth of entries
is not stored at all, because caching it means evicting most of the working set to serve one slide
and then hashing megabytes on every later lookup. Both bounds, and LRU-not-FIFO, fail at least one
test by mutation in both directions.

### The hash keys: a filter is not an answer

Amendment 7's third finding said `deckMemo` and `sliceCache` decide a hit from a djb2-32 hash plus a
length, where `lib/core/slide-boundaries.mjs` argues at length that a probabilistic key is
unacceptable because a collision returns another deck's work — and that both cannot be right. They
are not. Both caches now carry the inputs the key only hashed (`source`, `extraCss`, `extraThemeCss`)
and confirm a hit against them: the hash narrows the lookup, the comparison decides it, and a
mismatch is a miss, so a collision costs a re-render instead of showing another deck's slide.

The same treatment closes the third djb2 key in that file — the patch fast path's frame signature,
where a collision is not another deck's content but the author's live CSS edit landing on the patch
path, which reuses the resident `<style>` and so never applies.

`docs/src/lib/single-slide-render.cache-keys.test.ts` forces the collision — `hashString` stubbed to
a constant, two decks of equal length — rather than waiting for one. Removing the confirmation fails
five of its six cases; the sixth is the patch path, which needed a faked live document because jsdom
never parses a `srcdoc`.

**The confirmation had a cost worth writing down, and it is fixed rather than accepted.** The slice
route's `source` is the Studio's `previewFm + slide`, and `slide` came out of a `String.slice` — which
V8 keeps as a window onto the WHOLE deck body. Storing one pins the entire deck source, and every
keystroke mints a new entry: up to 24 generations of the deck retained by a cache that used to hold
nothing but engine output (measured on the retention mechanism: 24 entries cut from a 4MB deck held
96MB). The slice put now stores a detached copy of the slice — a few KB — so what is kept is one
slide's characters rather than a window onto the deck. The whole-deck memo deliberately does not
copy: its source IS the string the app already holds.

### Behavior-preserving, proved rather than argued

`setConfig` changes what DOMPurify does per call, on the surface where being wrong is an XSS. The
proof is a corpus differential rather than a reading of the diff: every committed deck rendered with
the real engine, then every render AND every section sanitized both ways through the real
jsdom-backed sanitizer — **281 decks, 3145 strings, 13.0 MB of engine HTML, byte-identical**, and
the same sweep run again in Chromium with the same result (`tools/bench-sanitize.mjs --verify`, and
`--verify --node` for the export host — both committed, both ~12s). The
red team ran its own against an adversarial corpus (41 mXSS / clobbering / URI payloads × 10
interleaved passes, 0 diffs) and against 40 rendered decks (377 pieces, 1.83 MB, 0 diffs); the
checker ran a third (515 strings, 3 interleaved rounds, 1545 comparisons, 0 mismatches). The export
assembler shares that sanitizer, so this is also the answer to the CLAUDE.md export rule: the bytes
of an exported artifact do not change.

**The safety of the persistent config rests on three lines inside DOMPurify**, which restore the
pristine `ALLOWED_TAGS`/`ALLOWED_ATTR` captured at `setConfig()` time so the per-call clone a hook
forces cannot carry a widened allowlist forward. `dompurify` is pinned with a caret and minor bumps
auto-merge, so that is a floating third-party contract. The first cut said "pinned by test rather
than trusted" and was wrong: the red team deleted those two lines from the installed DOMPurify and
every assertion in the file still passed, because our hook only ever NARROWS (`keepAttr = false`) and
a leak needs a widening one. There is now a test that registers a widening hook and asserts it does
not survive into the next call — verified to fail with those lines removed (from `purify.es.mjs`;
Node's `import` resolves the ESM build, which is its own way to fool yourself).

### Found, not fixed (HARD RULE #18, off-path)

- **`patchSlideBody` re-serializes DOMPurify's output.** `holder.innerHTML = safeHtml` then
  `lattice.innerHTML = (fresh || holder).innerHTML` parses, re-serializes and re-parses an approved
  string — the classic mXSS amplifier, and the one place in that file where the bytes reaching the
  live document are not the bytes DOMPurify returned. Pre-existing, untouched by this change, and
  the red team's own "where I would look next".
  *Fixed 2026-10-25 (#1993): `patchSlideBody` now moves the holder's parsed nodes with
  `replaceChildren`, so the live frame holds the tree DOMPurify's output parsed to, parsed once.*
- **`PG.addThemes` overwrites by name unconditionally**, so a Studio palette named after a built-in
  palette replaces it permanently — while both render caches and the patch signature key on that
  name. Pre-existing; reasoned, not reproduced.

| deck · interaction | base (2 rounds) | this branch (2 rounds) | |
|---|---|---|---|
| default · navigation | 3.6 / 3.3 | **1.3 / 1.4** | **−60%** |
| prose · navigation | 3.9 / 4.1 | **1.6 / 1.5** | **−61%** |
| gallery · navigation | 4.4 / 4.3 | **1.4 / 1.8** | **−63%** |
| default · typing | 3.2 / 3.5 | **2.8 / 2.2** | −25% |
| prose · typing | 3.8 / 3.8 | **2.9 / 2.7** | −26% |
| gallery · typing | 3.7 / 3.8 | **2.7 / 2.7** | −28% |

Ranges do not overlap on any row. The two mechanisms are visible separately inside a single
navigation run: the rail visits 10 slides twice, and in the head arm the first pass reads ~2.5ms per
slide (the config saving) while every sample of the second pass reads **0.0ms** (the memo). The base
arm pays ~3.6ms on both passes.

TOTAL p50 moves the same direction on every row — navigation ~−8%, typing ~−9% — and that is
reported rather than claimed: `2026-08-03-performance-guard.md` puts this infrastructure's
resolution at roughly 2×, and a 9% difference in a composite number is below it. What is measured
directly is the span, and the span moves 2.4–3.1× on navigation.

### Still owed

- **No `engine-bench.mjs` scenario, no ratcheted `baseline.json`** — HARD RULE #19 (b)/(c), unmet
  here for the reason Amendment 7 gives: `bench` measures the engine in Node and this is the
  preview's browser-side sanitize. What stands in its place is `tools/bench-sanitize.mjs` (the table
  above, re-runnable, in the browser the preview actually uses), the interleaved wall clock below,
  and the deterministic counts — the sanitize pass count, the argument-count pin on `setConfig`, and
  the sink census — which are what a gate can hold.
- **The sanitize span is reported by the perf spec now, and capped by nothing.** Adding a ceiling
  would be adding a gate to a nightly that can file an issue, which is not this change's to make.

## Amendment 9 (2026-09-29): the auto-glossary's section is not a misalignment

`glossary: auto` routes a deck to the whole-deck render (its fact row), and that render appends
the glossary as one section AFTER the authored ones. `narrowToSlide` compared the render's N+1
sections with the editor's N slides, `alignmentFailure` refused, and every slide fell back to
rendering alone, where it numbers itself 1. The Studio preview of `examples/mobile-landscape.md`
painted "1" on slides 2 to 8 while the PDF printed 2 to 8
(followups.d/2436-p3-preview-page-number-glossary-auto.md, now deleted).

Section k is still slide k, because the glossary sits at the end. So `narrowToSlide` judges
alignment on the authored sections, trimmed by `withoutAutoGlossary` (lib/core/glossary-auto.mjs,
the kernel the narrators and the CLI already use for the same off-by-one), and still walks every
section so the frame keeps only the shown one. The shared total stays N+1, which is what the PDF
prints. Pinned by `single-slide-render.deck-context.test.ts` and, on the built Studio,
`docs/e2e/glossary-auto-page-number.spec.ts`, which steps the committed deck both ways.
