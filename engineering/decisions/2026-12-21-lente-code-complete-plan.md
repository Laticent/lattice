---
status: shipped
summary: >
  What is left to make Lente code complete (#3528, followups.d/3287), measured against main at a2a8fe20 on 2026-12-21.
  Most of the design has shipped: the Doc, applyOps on slides, counts and pages, titles and the outline, approval v2,
  materialize and --lens, handOver, Compose, Fuoco on Lente's ids, the tools' views and the bench gates. Left: four
  splitters and the pane-page map that still cut the deck themselves, the agreement test and splitter census, four
  bench budgets, section and pane edits, the built-in author and chat lenses, and approving a lens with its style
  differences (#2053's last step). Eight PRs, two sessions, about 35 session-hours. Three PRs are new features, which
  the 1.0 handoff (#4395) parked until after 1.0; the owner approved all eight now (2026-12-21, option B).
  Shipped 2026-12-23: every row is done or dropped with the owner's reason; §6 says how each ended. PR 8's approval
  binding was dropped on the owner's word (#4461 closed) and #2053 closed by #4468, #4481 and #4483 instead.
companion:
  - ./2026-12-11-lente-deck-state-machine.md
  - ./2026-11-28-slide-spine-on-segno.md
---

# Lente: the plan to code complete (2026-12-21)

**Asked.** The owner, 2026-12-21, through the command center (event 6f67875d): "we need to finish the lente work.
let's look at 3528 and 3287 and size the work and create a plan to code complete." This note is the census, the
sizes, the PR order and the questions. It builds nothing.

**Code complete means:** every acceptance item of #3528 and every slice of the two design notes is built or
dropped with a reason; no product code outside Lente cuts a deck into slides or counts its pages; one test holds
lint, render, narration and export to the same pages; every budget in the 12-11 note §7 has a bench row.

## 1. Census against main (`a2a8fe20`)

### 1.1 Slices of the two notes

| Slice | Status | Evidence |
|---|---|---|
| Spine 1 / 12-11 #1: the `Doc`, ids, `buildDeckIndex` as its adapter | DONE | #4077; `docs/src/lib/lente/doc.ts`, `lib/core/lente-host.mjs` |
| Spine 5 / 12-11 #2: `applyOps` on slides (replace, insert, delete, move, copy, hide, show) | DONE | #4119; `docs/src/lib/lente/apply.ts:41-47` |
| Spine 2 / 12-11 #3: counts read Lente's views | PARTIAL | the deck chip, coach and deck-ops counts read `buildDeckIndex` (#4119). `docs/src/playground/galleries.mjs:98-101` still counts `^---` with its own regex (a splitter the 12-11 census missed) |
| Spine 3: written-slide splitters, one front-matter definition | PARTIAL | `splitTopLevel`, `fmChunks`, `deckFrontMatter` in `lib/core/slide-boundaries.mjs` (#4071); review, slice-equivalence, mastro-agent, mastro-edits delegate. `docs/src/lib/deck-lint.ts:48` `splitSlides` still chunks on its own (kernel separators, its own leading-chunk rule); coach (`coach-core.ts:143`) and narration (`narration-projection.ts:115`) read it. `tier-filter.splitDeck` keeps its cut by design |
| Spine 4: pages for narration, rehearsal, share | PARTIAL | rehearsal reads `pages()` (`rehearsal.js:72`). `lib/core/section-source-split.js` still cuts (no product caller: two tools, `tools/chart-authoring-census.mjs` and `tools/chart-list-vs-table-bakeoff.mjs`, and six tests, among them `deck-ops.test.ts`, `deck-outline.test.ts` and `chart-narration-export-parity.test.js`); `share-export.ts:107` reads kernel chunks, not a view |
| Spine 6: render readers and dev tools | PARTIAL | `tools/` read Lente's views (#4388, `tools/lib/lente-views.mjs`). `pane-pages.ts`, `foldPaneSplits` (`narration-projection.ts:152`) and `paneCounts` (`docs/src/playground/single-slide-render.ts:1955-1985`) remain; `slideCountOf` (`rendered-index.ts:85`) reads stamps, not `pageOf` |
| 12-11 #4: `materialize`, `--lens` | DONE | #4137; `docs/src/lib/lente/materialize.ts:42`, `lib/export/lens-guard.js` |
| 12-11 #5: titles, outline, `title-missing` | DONE | #4071, #4394; `doc.outline()` |
| 12-11 #5: section and pane ops | NOT STARTED | `Op` has `slide.*` kinds only (`apply.ts:41-47`) |
| 12-11 #6: approval v2 and migration | DONE, one field open | #4137, `approve.ts`; `styles` written as none (`followups.d/4137-p2-approve-with-style-differences.md`) |
| 12-11 #7: Fuoco follows Lente | DONE | #4136 |
| 12-11 #8: `handOver`, the player's lens picker | DONE | #4137; `lib/export/lens-handover.js` |
| 12-11 #9: Compose with derived addresses | DONE | #4136; `docs/src/lib/lente/compose.ts`, `examples/lens-compose.md` |
| 12-11 §3.5: built-in `author` and `chat` lenses | NOT STARTED | only `full` exists (`registry.ts:183`) |
| 12-11 §6: a label "N pages, more if a slide overflows" before a render | NOT STARTED | the preview reconciles `paneCounts` itself |
| 12-11 §7: bench rows | PARTIAL | `type()` and `apply()` at 100 and 1,000 slides gated, the 8,000-div row reported but not gated (#4416, `test/benchmark/lente-bench.mjs`). `eligible`, `lens(id)`, `pages`, `materialize` have no row. The first nightly read is `followups.d/4416-p2-lente-nightly-reading.md` |
| 12-11 §12: #2053 | PARTIAL | the check runs on every `--lens` export and refuses any difference (#4137). Approving with differences shown is not built; #2053 stays open |

### 1.2 #3528 acceptance

| # | Item | Status |
|---|---|---|
| 1 | Design note, owner round | DONE: the 11-28 note (four forks) and the 12-11 note (nine questions) |
| 2 | Census, one test per disagreement (lint, render, narration, export on a deck with `split: headings`, panes, a hidden slide) | PARTIAL: fixtures F13, F14, F15 exist (`test/unit/core/lente-host.test.js`, `lente-approve.test.js`). No agreement test across the four surfaces; no splitter count |
| 3 | Adversarial review of the design | DONE: 11-28 §13, 12-11 §15 |
| 4 | Slices in order, each deleting what it replaces, with bench numbers | PARTIAL: rows above |

### 1.3 The splitters #3528 item 2 names, today

Of the 15 rows in the 12-11 census (§11), **11 now read Lente or the kernel's one splitter** and **4 still cut the
deck themselves**; one more splitter the census missed (galleries) does too:

| Still cuts | Where | Retired by |
|---|---|---|
| `splitSlides` (Studio lint), and coach `splitSlides` through it (two §11 rows) | `docs/src/lib/deck-lint.ts:48`, `coach-core.ts:143` | PR 3 |
| `splitSourceToSections` | `lib/core/section-source-split.js:59` | PR 2 |
| `foldPaneSplits` | `narration-projection.ts:152` | PR 4 |
| `pane-pages.ts`, `paneCounts` | `pane-pages.ts`, `docs/src/playground/single-slide-render.ts:1955-1985` | PR 4 |
| `slideCount` (galleries), own regex, outside the §11 census | `docs/src/playground/galleries.mjs:98-101` | PR 2 |

Kept on purpose, with their reasons recorded: `tier-filter.splitDeck` (4 KB browser bundle, our own LF exemplars) and
`chat-figures.ts` (reads a model's code sample, not a deck). `hiddenAuthoredSlides` and the Share sheet's
`slideCount` stay written-slide counts by design (spine §9 slice 2); PR 4 moves the first onto Lente's view.

## 2. The remaining work, sized

| PR | Work | Size | Touches | Review | Bench (#19) | Export bytes | Visible / devices |
|---|---|---|---|---|---|---|---|
| 1 | **Agreement test and splitter census**: one integration test on the §6 deck (split headings, panes, hidden) at `wide` and `portrait`: lint, engine shown numbers, CLI narration, PDF pages and `pages()` agree; `pageOf` round-trips every stamp (F11, F12). A census test that counts deck cutters outside Lente and fails on a new one. Arms that disagree today land with the PR that fixes them | M, ~4 h | `test/` only | checker | none | none | none |
| 2 | **Retire the small cutters**: `splitSourceToSections` (move its two tool callers to `lente-views` and its test callers to `pages()`, delete it) and the gallery count; `golden-bless` already reads the kernel | S, ~2 h | `lib/core`, `tools/`, `docs/src/playground` | checker (lib/core) | none | none | none |
| 3 | **The Studio's written view**: `deck-lint.splitSlides` becomes a reader of Lente's written view that keeps the leading link-definition chunk; coach and narration follow. `followups.d/2874-p3` (lint ignores heading splits) moved to its own PR, 3b (the owner, 2026-12-21, event 54d88b5b, "6. A"); 3b found lint already bakes heading splits and closed it with an agreement test | M, ~4 h | `docs/src/lib`, `lib/core/lente-host.mjs` | checker (lib/core) | Studio route bytes | none | none; lint output byte-identical on the corpus |
| 4 | **Panes through `pages()`**: delete `pane-pages.ts`, `foldPaneSplits`, `paneCounts`; `slideCountOf` through `pageOf`; the preview's "N pages, more if a slide overflows" label (§6); `hiddenAuthoredSlides` onto the view | L, ~7 h | Studio preview, narration, `lib/core/lente-host.mjs` | checker (lib/core) | Studio route; `pages` row | **likely**: narration of a split panes slide in the player. If bytes move, STOP for the owner's dark and light renders | label is visible: demo deck, 1440/820/390 px; desktop WebKit UNVERIFIED unless the 📱 desk runs it |
| 5 | **Bench rows** for `eligible(lens)`, `lens(id)`, `pages(lens)`, `materialize` at 100 and 1,000 slides, gated per §7; read the first perf-nightly | S, ~2 h | `test/benchmark/` | checker | bless the baseline | none | none |
| 6 | **Section and pane ops** in `applyOps`: move, delete, copy a section; insert, delete, move a pane; receipts, refusals, property tests (apply then inverse is the identity) | M–L, ~6 h | `docs/src/lib/lente/apply.ts`, `lib/core/lente-host.mjs` | checker; failing arms, repeat, load (#34) | `apply()` row per new op | none | none (core only, see question 2) |
| 7 | **Built-in `author` and `chat` lenses** (§3.5): `author` is `full` with hidden slides, never reader-eligible; the chat reads `chat` | S–M, ~3 h | `docs/src/lib/lente/registry.ts`, `mastro-agent.ts` | checker | `lens(id)` row | none | none |
| 8 | **Approve with style differences** (#2053's last step, `followups.d/4137-p2`): run the #2053 check in the Studio preview, show the differences at Approve, bind their digest; `--lens` accepts an approved digest. Close-out in the same PR: 12-11 note to `done`, retire `followups.d/3287`, close #3528 and #2053 | L, ~7 h | Studio Lenses panel, `approve.ts`, `lib/export/lens-guard.js` | **adversarial trio**: it changes what an approval lets through | Studio route | export refusal changes, not bytes | Approve UI: demo deck, 1440/820/390 px, desktop WebKit |

Total: **8 PRs, about 35 session-hours** including CI and the card. Agents: one checker per PR (8), two more for the
trio on PR 8, one for this plan: **11**. Route bytes: PR 8 adds Studio UI; PRs 3 and 4 delete Studio code. Allowance
asked: `studio +16000`.

## 3. Order and sessions

Two sessions, never more at once.

| Session | PRs, in order | Why this order |
|---|---|---|
| **A, the cutters** | 1 → 2 → 3 → 4 | the test first, so each retirement adds its arm and proves it; 3 before 4 because both edit `narration-projection.ts` |
| **B, the features** | 5 → 6 → 7 → 8 | budgets first, so 6 and 7 land against gates; 8 last, because it closes the line |

The two sessions share `lib/core/lente-host.mjs` (PRs 3, 4, 6). The second to land merges `main` in, per #16.
Wall clock: about two and a half working days per session.

## 4. Questions for the owner

**Answered (the owner, 2026-12-21, through the command center's question tool, event 4712769a): B, all 8 PRs now.** A later answer (2026-12-21, event 54d88b5b, "6. A"): the heading-split lint fix ships as its own PR right after PR 3, not inside it.
Two sessions at once, about 35 h, 11 agents, Studio route allowance +16 KB. "No new features" (#4395) is set aside for
the Lente line only. Questions 2 and 3 stand as recommended: section and pane edits are core only, with no Studio drag
UI; #964, #982 and #983 stay out of this line. PR 4's export-byte changes still stop for the owner's dark and light
sign-off. Session A (this session) takes PRs 1 to 4; Session B takes PRs 5 to 8.

The round as it was put:

Earlier calls searched: `engineering/decisions/2026-12-11-lente-deck-state-machine.md` §16, #4395, #3528.

1. **When do the new features run?** The 12-11 round chose "nothing of Lente before 1.0" (question 8, answer D,
   2026-12-11). The 1.0 handoff (#4395, 2026-12-19) says "Start no new features" and finish the Feybon rename first.
   Since then #4137 and #4136 shipped most of the build anyway. PRs 1 to 5 finish or fix what shipped; PRs 6, 7 and 8
   are new features. **Recommendation:** run session A and PR 5 now, since they finish open work and remove the
   counting disagreements behind the export trouble; start PRs 6 to 8 after 1.0. Running all eight now reverses the
   "no new features" rule for this line.
2. **Section and pane ops: core only, or a Studio drag too?** **Recommendation:** core only, reachable by the chat
   and the palette's existing verbs. A drag-a-section UI is its own visible feature with its own demo and proofs.
3. **The old lens issues #964, #982, #983.** **Recommendation:** leave all three out of this line. #964 and #983 are
   the lens suggester's, #982 is the AI voice rewrite; none blocks code complete.

## 5. Vocabulary: the rename in flight (#4403)

The owner, 2026-12-21 (command center event 6f83ae0e): "we need to make sure the lente work is aware of terminology
rename work". #4403 renames the product's words; its contract is `engineering/decisions/2026-12-16-vocabulary-rename.md`
§1 and §2 on its branch.

**Every new name, field, API, doc line, fixture and test name in PRs 1 to 8 uses the new terms:**

| Old | New |
|---|---|
| component (the per-slide pick) | **layout** | <!-- rename-vocabulary: keep (the term map names the old word) -->
| deck key `preset:` | **`theme:`**, the whole look |
| deck key `theme:` (the colors) | **`palette:`** |
| `backdrop:` | **`finish: <name> <strength> <mask>`** |
| layout (the bucket) | **arrangement** |

A deck fixture that writes `theme:` meaning colors breaks after #4403 lands, and its R10 `rename-vocabulary --check`
step fails on `preset:`, `backdrop:` and `theme:` used as a palette. Lente's own words (lens, view, page, part, piece,
section, pane) are not in the map and stay.

**Who renames what (never both).** #4403 owns every old term already in the tree: the fixture keys in
`docs/src/lib/lente/doc.test.ts`, `registry.test.ts`, the deck-outline and deck-ops tests, and the Lente deck-facts note;
its R9 rewords about eight comments in `docs/src/lib/lente/*.ts`. A Lente PR that edits one of those lines first writes
the new word, and #4403 skips it. A Lente PR never sweeps old terms it does not otherwise touch.

**Files both lines touch**, from #4403's file list on 2026-12-21:

| Lente PR | Shared with #4403 |
|---|---|
| 1 | none (new test files) |
| 2 | `deck-ops.test.ts`, `deck-outline.test.ts`, `test/unit/core/deck-model.test.js` |
| 3 | `coach-core.ts`, `coach-core.test.ts` |
| 4 | `docs/src/playground/single-slide-render.ts` and its tests, `rendered-index.test.ts`, `share-export.test.ts` |
| 5 | none |
| 6 | `test/unit/core/lente-host.test.js` |
| 7 | `mastro-agent.ts` and its tests, `registry.test.ts` |
| 8 | `test/integration/export/lens-export.test.js`, `test/unit/core/lente-approve.test.js` |

**Order, agreed with the rename session on 2026-12-21:** whichever PR is ready lands first; the other merges `main` in
(#16 on a real conflict only, #31 on a shared branch). No PR waits on the other and none stacks (#17). The overlaps are
fixture-key and comment swaps.

## 6. How each row ended (2026-12-23, against main at `b817dc4f`)

Re-run of the §1 census on current main. **Every row is done, or dropped on the owner's word.** The splitter census
(`test/unit/tools/lente-splitter-census.test.js`) lists no `cuts` row; the agreement test
(`test/integration/invariants/lente-agreement.test.js`) holds lint, the CLI's narration tracks, the PDF's pages and the
exported HTML's stamps to Lente's `pages` at 16:9 and portrait.

### 6.1 Slices of the two notes

| Slice | Ended | Where, and the PR |
|---|---|---|
| Spine 1: the `Doc`, ids | DONE | `docs/src/lib/lente/doc.ts`, `lib/core/lente-host.mjs` (#4077) |
| Spine 5: `applyOps` on slides | DONE | `docs/src/lib/lente/apply.ts` (#4119) |
| Spine 2: counts read Lente | DONE | `galleries.mjs#slideCount` reads `pages(openDeck(` (#4433); the deck chip, deck-ops and coach read Lente (#4119, #4456); the deck switcher stores page counts (#4482) |
| Spine 3: written-slide splitters | DONE | `deck-lint.ts` `splitSlides` and `slideRanges` read `writtenSlideSpans(`; coach and narration follow (#4448); heading splits in lint pinned by an agreement test (#4452, PR 3b). `tier-filter.splitDeck` kept by design |
| Spine 4: pages for narration, rehearsal, share | DONE | `lib/core/section-source-split.js` left product code; it lives on as a test oracle, `test/helpers/engine-section-sources.js` (#4433); `hiddenAuthoredSlides` reads Lente's written view (#4456) |
| Spine 6: render readers, dev tools | DONE | `paneSplitCounts`, `shownPaneCounts`, `foldPaneSplits` and `slideCountOf` deleted; the preview map, Present and narration read `pageRuns` and `pages` (#4456). `pane-pages.ts` stays as the Studio's pane rule (`paneRule`), which counts nothing |
| 12-11 #4: `materialize`, `--lens` | DONE | #4137 |
| 12-11 #5: titles, outline | DONE | #4071, #4394 |
| 12-11 #5: section and pane ops | DONE | `section.move/copy/delete`, `pane.replace/swap` in `apply.ts`, property tests (#4436) |
| 12-11 #6: approval v2 | DONE | #4137; `styles` stays written as none (see #2053 below) |
| 12-11 #7: Fuoco follows Lente | DONE | #4136 |
| 12-11 #8: `handOver`, the lens picker | DONE | #4137 |
| 12-11 #9: Compose | DONE | #4136 |
| 12-11 §3.5: `author` and `chat` lenses | DONE | `registry.ts`, `types.ts` `BUILT_IN_LENS_IDS`; the chat reads `chat` (#4451) |
| 12-11 §6: "N pages, more if a slide overflows" | DONE | the deck chip, `studio-store.ts` `pageCountLabel` (#4456) |
| 12-11 §7: bench rows | DONE | `eligible(lens)`, `lens(id)`, `pages(lens)`, `materialize(id)` at 100 and 1,000 slides, gated (#4429) |
| 12-11 §12: #2053 | DONE, another way | approving with differences (#4461) was closed unmerged on the owner's word ("close #4461", 2026-12-22). A positional rule lands on its slide in every format (#4468) and keeps its slide in a lens (#4481); the linter names what no export can place (#4483); the Studio applies front-matter `style:` on every surface (#4485). The check folds only the engine's own numbers, and states which layout it vouches for (the close-out PR, which also retired `followups.d/4137-p1` and `4137-p2`) |

### 6.2 #3528 acceptance

| # | Item | Ended |
|---|---|---|
| 1 | Design note, owner round | DONE: the 11-28 and 12-11 notes, both `shipped` |
| 2 | Census, one test per disagreement | DONE: the agreement test and the splitter census (#4430); each retiring PR turned its arm to an equality (#4433, #4448, #4456) |
| 3 | Adversarial review | DONE: 11-28 §13, 12-11 §15 |
| 4 | Slices in order, with bench numbers | DONE: §6.1; the bench rows are gated (#4429) |

### 6.3 What stays open, on purpose

Post-1.0 follow-ups the line found, each with its own note: `followups.d/4429-p2-lente-type-gate-under-load.md`,
`4436-p2-section-op-cost.md`, `4416-p2-meta-record-memo-view-keys.md`, the `4448-p2/p3` and `4456-p3` notes, and
`4483-p2-studio-lint-cannot-read-positional.md`. None is an acceptance item of #3528 or a slice of the two notes.
`followups.d/3287-p1-lente-slide-spine.md` is retired: the spine it asked for is built.

