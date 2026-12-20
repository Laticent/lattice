---
status: shipped
summary: >
  The agent kit was cut by KIND OF DOCUMENT (authoring / components / skills / review /
  reference) — the writer's model of the material. A reader arrives knowing one thing about
  themselves, which product they are putting this into, and there was no row for it. This
  recuts the top level by DESTINATION and adds the four things the old tree had no place
  for: instruction text to paste, knowledge files sized to a real uploader, drop-ins for a
  coding agent, and the render step. Three measurements drove the shape and each contradicted
  an assumption: the binding platform limit is FILE COUNT, not bytes (nothing in the kit is
  near a size cap; everything is over a count cap); the kit's cheapest honest entry is ~9.5k
  tokens against a 4,096-token default local context that truncates silently, so the current
  kit cannot physically be used by a default Ollama install; and 20 layouts cover 91% of real
  SLIDES but only 26% of real DECKS, which turns the small-model design from "a shortlist"
  into "a shortlist plus a named fallback". Also fixes a live cross-kit defect found by
  rendering a generated example and looking at it — the kit told every model to write
  `palette: indaco`, which the Marp kit published beside it cannot resolve, so the deck
  rendered unstyled with no error.
companion:
  - ./2026-08-30-agent-kit-and-dist-kits.md
---

# The agent kit, cut by destination

Date: 2026-09-05. Follows `2026-08-30-agent-kit-and-dist-kits.md`.

## 1. The problem

The 2026-08-30 note built the kit and organized it into four task folders, after a
first cut that was "a flat pile of ten entries" the owner judged had been "shoved
in there and not thoughtfully". The second cut was better and still wrong in the
same direction, and the owner's verdict on it was the same in kind: *"we shoved
everything there and added a root level readme that isn't actionable… users will
be lost in terms of what to do and what they need."*

The diagnosis is that `authoring/ components/ skills/ review/ reference/` is a
taxonomy of **what each page is**. That is the writer's model. The reader's model
is **where am I putting this** — a Gem, a Custom GPT, a Claude Project, a coding
agent, a laptop model — and the kit had no row for that question, no text to paste
into an instructions box, and no bundle sized to an uploader.

Three gaps were measurable rather than aesthetic:

- **No render step.** A search of all 92 files for `npx`, `marp-cli`, `--pdf` or an
  install command on the authoring path returned nothing. An agent followed the kit
  correctly and handed back a file its author could not look at.
- **No complete deck.** The largest number of `<!-- _class: -->` directives inside
  any single fenced block, across all 92 files, was **one**, and no two slides were
  ever separated by a `---`.
- **No outbound URL.** The root README contained no link at all, and the single
  navigational URL anywhere in 2.2 MB pointed at `slidewright.github.io`, which is
  not where the site lives.

## 2. What the measurements changed

**File count binds; bytes do not.** Knowledge uploaders cap the number of files —
a reported 20 for a Custom GPT, a reported 10 for a Gem, 5 on a free ChatGPT
Project — and flatten folders. Per-file size caps are 512 MB, 100 MB, 200 MB. Our
largest file is 452 KiB. **Nothing we ship is close to a size cap and everything we
ship is over a count cap**, which makes a bundling step mandatory rather than tidy.
Ten is the tightest common denominator, so `upload/` is ten files. The kit also
carried **six files named `README.md`**, which collide the moment anyone drags the
folder into any of those products.

**The default local install cannot run the kit.** Ollama defaults to 4,096 tokens
below 24 GiB of VRAM; llama.cpp and LM Studio default to 4,096 too; overflow is
dropped with no error. The kit's cheapest honest entry — canon + rules + picker +
one component file — is ~9.5k tokens. More than half is deleted silently, and by
the measured primacy effect the deleted half is the half a model follows best.
`paste/lattice-instructions-solo.md` is sized against that number, not against a
model card.

**Coverage of slides and coverage of decks are not the same question.** Over
`exemplars/` — 46 realistic decks, 553 component slides — a top-20 layout list
covers **91% of slides but only 26% of decks end to end** (12 of 46), because nearly every
real deck reaches for one specialist. So the small-model path cannot be a
shortlist. It is a shortlist **plus a named fallback** ("if nothing fits, use
`content` or `list`"), which takes deck coverage to 100% at a bounded quality cost
on ~9% of slides. That one line is the most load-bearing sentence in the file.

`examples/` was deliberately NOT used to derive the shortlist: HARD RULE #9 makes
it one deck per component by construction, so it over-weights niche layouts.

**Essential and taste are separable, and the taste half is separable IN CODE.** All 18
entries of the reviewer's `RUBRIC` are `suggestion` severity, so every one of them can
be deferred to `check.mjs` and costs no prompt budget. The structural half is messier
than a first draft of this note claimed: of the nine essentials the paste texts carry,
four map to `error` rules in `lint-core.js`, one to a `warning`, and **four have no lint
rule at all** — separator spacing, the three-space nested indent under `1.`, bookend slot
order, and never writing a hex code. Those four are exactly why prose has to carry them:
they break a render and no gate will tell you. The old `rules.md` and the canon present
all three classes in one undifferentiated voice, which a frontier model can weight and a
small one cannot.

## 3. The cross-kit defect, and why only rendering found it

The kit's generated front matter said `palette: indaco` — the engine's own default.
The Marp kit published beside it on the same branch registers `lattice`, `cuoio`
and `cuoio-dark` and nothing else, and Marp resolves a palette **by name** through
its theme set. So the kit told every model to write a theme that the only
no-install render route cannot resolve, Marp fell back to its default styling, and
the deck rendered **unstyled with no error**.

Both kits had shipped on one branch since 2026-08-30 and had never been rendered
together. The generated example passed `check.mjs` clean, passed `lint:deck` clean,
and produced the right number of PDF pages. Every gate was green and the output was
wrong. It was found by rasterizing page 5 and looking at it.

A second failure of the same kind sat behind it: a Marp-rendered deck needs the two
runtime `<script>` tags at the end of the file, or layouts that compose in the DOM
render as plain lists — again with no error. The `kpi` slide rendered as an ordered
list until they were added.

Generated front matter is now `cuoio`, the intersection of all three documented
routes, and both traps are named on the front page.

## 4. What was deliberately left out

**The embed / "build Lattice into my own application" kit.** `@laticent/lattice`
(named `@workwel/lattice` when this was written; the org rename landed in #2076 and
did not change the fact) returns 404 on the npm registry — it is not published — so every `npm install
@laticent/lattice` line in our own docs is aspirational, and a developer kit whose
first command fails is worse than none. Held until the package is published. The
research for it is not wasted and is recorded in §6.

**`llms.txt`.** The standard requires a domain root to work, and the decision on
this change was to publish to the orphan branch only, without touching the docs
deploy. A file called `llms.txt` on a branch is decorative. If the kit is ever
served from `lattice.style`, ship it then — as a router of ~2 KB, not an index:
Stripe's is 90 KB, Cloudflare's `llms-full.txt` is 57 MB and unusable, and Astro
deleted its whole llms.txt family in 2026 for lack of traffic.

**Amended 2026-12-01 (owner, via the command center, #3522).** `/llms-full.txt` now ships beside
the router, scoped to the authoring contract: `start.md`, `layouts.md`, the authoring guide, front
matter and the LFM spec, about 120 KB, joined from files the build already writes. The 80
per-layout files stay one link each; all of them together are about 1 MB, the trap named above.
`docs/src/lib/discovery.mjs` `LLMS_FULL_PARTS` holds the scope, and `check-discovery.mjs` holds the
size to 200 KB.

## 5. The small-model path, measured

The design above was reasoned from published benchmarks and our own deck corpus.
It has now been **run against three real small models**, because the reasoning was
the weakest link in the change and a card that says so is worth less than a
measurement.

**Setup.** `Qwen2.5-3B-Instruct`, `Llama-3.2-3B-Instruct` and `Gemma-3-4B-it`, all
Q4_K_M via `llama-cpp-python`, `n_ctx=4096` — Ollama's documented default below
24 GiB of VRAM, and the number `paste/lattice-instructions-solo.md` was sized
against. Testing at 8192 would measure a configuration the kit tells you to set
rather than the one you get. `temperature=0.7`; greedy decoding would flatter the
result. System prompt is the shipped file byte for byte — no coaxing, no extra
examples. Twenty realistic briefs across corporate, academic, government,
nonprofit and product. 60 decks, scored by `dist/agent-kit/review/check.mjs`,
which is code, so the grade is not another model's opinion.

| | Qwen2.5-3B | Llama-3.2-3B | Gemma-3-4B |
|---|---|---|---|
| Decks with valid front matter | 20/20 | 20/20 | 20/20 |
| **Layout names invented outside the 20** | **0** | **0** | **0** |
| Decks carrying a structural `error` | 1 | 1 | **11** |
| Taste findings, median per deck | 2 | 3 | 3 |

**The closed list is the result that matters, and it held across all three.** Zero
invented layout names in 60 decks. That was the single largest design risk — a
small model handed 20 names instead of a 61-item catalog it cannot hold, inventing
a 21st. It did not happen once, in any family. Neither did a missing front matter
block.

**One rule accounts for one hundred percent of the structural failures.** All 16
errors, across all three families, are an inline `- **Title.** body` where the body
must be nested on its own line (`card-style-inline-title` and its `ledger-` and
`split-` siblings). Nothing else broke. It is a rule about invisible whitespace,
and the wrong shape is the more natural English sentence, which is why prose
stating it once is not enough.

**The rate is violently family-dependent, and that is why one model was not enough
of a test.** Gemma-3-4B hit it on 11 of 20 decks; Qwen and Llama on 1 each. A
single-family eval would have reported ~5% and called the question settled. There
is no confound behind the Gemma number: it accepts a system role, so it received
identical treatment.

**Two attempts to fix it in prose were measured, and BOTH FAILED. The second made
it worse.**

*Attempt one — show the wrong shape beside the right one.* `solo` gained a
WRONG/RIGHT contrast for that exact form, placed before the skeletons rather than
buried in the rule list, on the reasoning that stating a whitespace rule once in
prose is evidently not enough. Re-measured on Gemma, the worst case:

| | errors | decks affected |
|---|---|---|
| rule stated once (shipped) | 14 | 11 / 20 |
| WRONG/RIGHT contrast added | **22** | **13 / 20** |

`split-bodyless-item` alone went from 2 to 9. **Reverted.** The mechanism was
already in this project's own research and the design note ignored it: warning-
framed content is learned at rates equivalent to direct exposure, because models
do not orthogonalize *describing* a form from *performing* it — which is the same
finding that made `solo` drop the catalog's "not for" lines in the first place.
Printing `- **Late close.** Books close…` under the word WRONG still prints it.
The rule is stated positively, once, and the checker catches the rest.

The shipped `paste/lattice-instructions-solo.md` is the 9,211-character text the
table above was measured against, restored byte for byte after the revert.

**What was tried and did NOT work, recorded as such.** One deck in twenty echoed
the skeletons' placeholder prose verbatim. A line was added saying the skeletons
are shapes to fill; the rate afterwards was **also 1 in 20**. With n=1 either side
that is noise, and the line cannot be said to have helped. It stays because it is
true and costs 90 characters, not because it was shown to work.

**A methodological failure worth recording, because it nearly shipped as a
finding.** The first harness extracted the deck from a model reply with
`re.search` for a fenced block — the FIRST one. But `solo` shows the front matter
in its own fence and every skeleton in its own fence, so a model imitating that
shape emits one fence PER SLIDE: a Llama reply measured 18 fences and 8 slides.
The harness scored those complete decks as empty and produced a clean-looking
"Llama fails to emit `_class` on 20% of briefs". That is a defect in the
measurement that reads exactly like a defect in the model, and the only thing that
caught it was dumping one raw reply and reading it. Every number above comes from
the corrected harness, which concatenates all fences.

**What this does not cover.** One quantization (Q4_K_M), one temperature, one
context size, twenty briefs. `check.mjs` grades structure and the falsifiable half
of taste; whether these decks are *good* is not something it can see. The harness
lives in the session scratchpad, not the repo — making it a standing gate is a
named follow-up.

## 6. Findings recorded but not fixed here (off-path, per HARD RULE #18)

- `README.md:171` and `engineering/pipeline.md:253` document `CHROME_PATH`. The
  emulator never reads it — 0 occurrences — it reads `PUPPETEER_EXECUTABLE_PATH`.
- `require('@laticent/lattice')` **exits the host process**: `main` points at the
  CLI, which parses `process.argv` at top level with no `require.main` guard. The
  real API is `@laticent/lattice/engine` → `createEngine`, `render`, `geometry`,
  `addThemes`, `hasTheme`, `languages`. **Fixed 2026-10-08** (followup 2601-p1): the root import
  is now the engine, and the CLI is reachable only as the `lattice` bin.
- The Marp kit ships only `cuoio`. Adding `indaco` would make the engine's own
  default work on the copy-and-go route; that is `build-marp-kit.js` scope.
- `dist/README.md` carries 60+ "TODO: describe this artifact" placeholders.
- **Two British spellings ship in the kit's worked examples** — `modernisation`
  (`exemplars/government-public/budget-proposal.md`) and `photosynthesise`
  (`exemplars/academic/lecture.md`), against HARD RULE #21. The repo's own
  `tools/us-english.js` map carries neither, so no gate sees them.
  **This change tried to fix them and reverted.** Editing those two decks made the
  pre-commit hook rebuild their committed golden PDFs on this machine, and
  `golden-diff` then reported **5 slides of pixel churn across 2 goldens** — labels
  re-wrapping from two lines to one on slides the edit never touched. That is the
  cross-host Skia drift `engineering/pipeline.md` §131-163 documents, not a
  consequence of the words. HARD RULE #8 (isolate feature content from the
  long-running galleries) and #18 (log an off-path defect, do not pull it into the
  diff) both point the same way, and the golden churn is what they exist to
  prevent. Fix them in a change whose subject is the exemplars, where the golden
  rebuild is the expected diff rather than noise.
- `reference/components.md` is a mechanical concatenation of the 61 component
  files: 105,200 of its 106,194 tokens are a second copy, and the same prose ships
  a third time inside `components.json`. About 46% of the kit is that triplication.
  Worth a decision on its own; not this change.
