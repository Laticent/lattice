# Workflow — performance and output identity

## Performance — measuring before/after (HARD RULE #19)

A performance change ships with **evidence, not a claim**. The harness already
exists (`tinybench`, `test/benchmark/engine-bench.mjs`); the discipline is to use
it the same way every time and leave the numbers where they outlive the chat.

The committed `test/benchmark/baseline.json` is the durable **"before"** — its diff
in the PR *is* the permanent before→after record (no need to transcribe numbers by
hand). It is a **ratchet**, not an absolute, and `bench:check` is **variance-aware**:
it flags a regression only when a dataset is slower beyond the band —
`max(tolerancePct, baseline RME + current RME)` — never inside the noise.

**`bench:check` reports two independent signals, and only one of them fails
everywhere** (#1382 — the gate used to be red on a clean `main` for anyone whose
machine was slower than the last blesser's):

| Signal | What moved | Fails on |
|---|---|---|
| **WORKLOAD** | a dataset's slide count, or a new/missing row | **any machine** — a slide count is machine-independent, and the row it invalidates has been recording nothing since |
| **TIMING** | wall clock | **only the machine that blessed it** — the baseline records its own runner (`blessedOn`), and the check compares fingerprints |

On a different machine the timing deltas still print, as an **index** (dataset ms ÷
a fixed upstream-markdown-it calibration probe timed the same run) rather than raw
milliseconds — that divides out clock speed and makes the committed file's diff
read as a trend rather than as a record of whose laptop ran it. They are *reported,
not gated*: the index corrects for clock speed, **not** for contention (measured:
six spinners on four cores moved the probe +38% and the indices +26/+48/+49%), so
it is a reading, not an assertion. Bless on your own machine first if you want the
timing to gate.

**Read an `index` move with the probe value beside it.** The probe is measured, and on
at least one sandbox it is both noisier than the datasets it divides (25% spread across
four runs on an unchanged tree, against its own ±15% `PROBE_BAND`) and moving *against*
them — a render tier 30% slower in wall clock came out 27% "faster" by index, because
the probe itself had moved +80%. A large `index` delta with no matching `ms` delta is
the probe, not the engine. Evidence and the three possible fixes, none yet chosen:
`engineering/decisions/2026-08-25-calibration-probe-anticorrelation.md`.

**A timing REGRESSION is confirmed on a second pass before it fails the run.** Same
fingerprint is not the same machine *state*: on a shared or virtualized box, two
runs of an identical tree measured 15% apart (65.1ms vs 56.3ms for
`normal (jargon)`, against a ±12% band) because the first followed a test sweep.
So `bench:check` re-measures the regressed datasets once and exits 1 only for a
dataset that regresses on **both** passes — you'll see a `PERF CHECK · pass 2
(confirming)` block, and a `Not reproduced on the second pass` line for anything
that was just load. The extra ~1 min is paid only when something already looks red.
Only the RENDER and INLINE-SPAN tiers are re-measured: the browser tiers stand on one pass, because a
puppeteer arm cannot be re-run on a hunch (`--print` is ~11 min, `--export` ~3, and
`--cli` spawns a fresh browser per iteration). Their ±50% band — and the sweep's 3×
floor — is sized for that. The re-measure is selected BY DATASET NAME, so every browser
tier's rows must be UNAMBIGUOUS against the render tier's: a tier reusing a render name
would be handed to a second *render* pass, come back green, and be reported as "not
reproduced — machine load, not code".

Two mechanisms achieve that, and a new tier has to pick one deliberately. Export, print
and CLI **prefix at the dataset name** (`export · `, `print full · `, `cli · `), so the
name is distinct everywhere. **The sweep does not** — its rows are bare `normal (jargon)`
/ `charts`, which collide with the render tier's — and it is safe only because it appends
its marker at the PUSH SITE instead: `regressedDatasets.push(\`${s.dataset} (sweep)\`)`.
Copy the sweep's `dataset: d.name` shape without copying that push-site suffix and you
reintroduce exactly the bug this paragraph exists to prevent.

**Three tiers, three flags — and the third measures something the other two
structurally cannot.** `--export` (rasterize) and `--print` (re-place) are whole
puppeteer cycles. `--sweep` times the overflow / type-floor probes against a
filmstrip-virtualized deck in a real browser, and it exists because that path was
invisible to everything else: the probes run over LAID-OUT DOM, so the in-process
render tier never touches them, and inside an ~8-second export cycle a few
milliseconds of probing is unmeasurable. A whole-document per-frame scan shipped
and stayed on exactly that blind spot
(`engineering/decisions/2026-08-11-overflow-sweep-generation.md`).

That tier also **gates a floor rather than a band**, which is worth copying when
you add a tier of your own. Its rows record two numbers measured on the same page
in the same run — the scoped sweep and the whole-document shape it replaced — so
the ratio between them divides the hardware out. But a ratio built on a
sub-millisecond measurement inherits all of that measurement's jitter: a ±40% band
called an identical tree a REGRESSION on the run after it was blessed. The failure
worth catching is "the scope was re-widened", which collapses the ratio toward 1×
from anywhere in the 8–24× range these decks bless at, so the check asserts a **3×
floor**. Pick the gate that names the property, not the one that names the number.

The loop for any perf-intent change:

1. **Capture before.** On the *base* commit (or trust the committed baseline if it's
   current), `npm run bench` — note the SUMMARY (slides, ms, slides/s).
2. **Make the change**, then **capture after** on the branch: `npm run bench` again,
   *same machine, same session* (cross-machine ms aren't comparable).
3. **Add coverage.** If no dataset exercises the path you optimized, add one to the
   `datasets` array in `engine-bench.mjs` so the win is tracked over time (HARD RULE
   #19c). A perf PR that touches an unbenchmarked path should grow the bench — and
   if the path does not run in Node at all (browser layout, real DOM), it needs a
   TIER, not a dataset; `sweepTier()` is the worked example.
4. **Ratchet the baseline.** `npm run bench:bless` rewrites `baseline.json`; commit
   it in the SAME PR. The file diff is your before→after of record.
5. **Verify the band.** `npm run bench:check` must end *within variance* (exit 0).
   Re-bless **only to record a measured win or a justified trade-off** (e.g. a
   correctness fix that costs measurable time) — and **only from the same class of
   machine that set the current baseline.** Never re-bless just because your slower
   laptop reports every dataset as `REGRESSION`; that overwrites the canonical
   numbers with machine noise. The baseline is a ratchet for *real* deltas, not a
   per-machine scratchpad.
6. **Record it.** Fill the PR's `## Performance` section with the before/after table;
   add a changeset for user-visible wins; for a *large* perf effort, also
   write an `engineering/decisions/YYYY-MM-DD-*.md` note.

`bench:check` is **on-demand, not a blocking CI gate** — a wall-clock threshold in
the merge train would be flaky on shared runners (see HARD RULE #19's note and the
reasoning that keeps the bench out of `npm test`). It's a tool you and the reviewer
run; the baseline-diff + `## Performance` section are what make the claim auditable.

### The bench tiers, and what each costs

`bench` runs the render tier by default. Everything that boots a browser is behind
its **own flag**, because they differ by more than an order of magnitude in cost —
`--export` and `--print` shared one flag until 2026-08-03, and the pair was too
expensive for anything scheduled to pass it:

| flag | tier | cost | blessed rows |
|---|---|---|---|
| *(none)* | render — markdown → HTML+CSS | ~10s | `datasets` |
| *(none)* | edit — warm re-render per keystroke, single char and 12-char burst | ~2s | `editDatasets` |
| *(none)* | flowchart layout — the demo deck's browser `layout()` calls, replayed with and without the kernel's cache | ~5s | `flowchartDatasets` |
| *(none)* | theme — `deriveTheme` on a light and a dark essential set, every ramp strategy; gates on conversions and tokens out | ~15s | `themeDatasets` |
| *(none)* | inline span — the inline-code dispatcher per span, paired against the retired pre-Segno kernel | ~5s | `inlineDatasets` |
| `--export` | rasterize — screenshot every slide | ~3 min | `exportDatasets` |
| `--print` | print re-place — rasterize + jsPDF assemble | ~11 min | `printDatasets` |
| `--sweep` | fit-sweep — overflow/legibility probes over laid-out DOM | ~30s | `sweepDatasets` |
| `--diagrams` | Mermaid render worker, 1 fence vs N | ~30s | *(report-only, by design)* |
| `--cli` | whole `lattice.js` render — node boot, browser launch, `page.goto`, PDF encode | ~25s | `cliDatasets` |
| `--callouts` | picture callouts — layout flushes of one export-page placement pass, and of the same lists one at a time (gates on the count; `ms` is commentary) | ~10s | `calloutDatasets` |
| `--camera` | slide camera — SVG bytes each shot carries with the page's whole sheet and with the slide's own rules (`sheet: 'slide'`), over the data-viz gallery (gates on the bytes; `ms` is commentary) | ~40s | `cameraDatasets` |

The **flowchart layout tier** replays every `graphLayoutKernel().layout()` call one
Chromium render of `examples/flowchart.md` made (`test/benchmark/fixtures/flowchart-deck-layouts.json`),
once through one kernel as a page does and once with a fresh kernel per call (the shape
before the kernel cached its results). It gates on three integers per row, `routed`
(full layouts the solver ran), `bounded` (dagre-only passes that ruled a direction out)
and `hits` (calls answered from the cache): more of the first two, or fewer hits, is a
regression on any machine; `ms` is commentary. Re-capture the fixture when the browser
pass or the deck changes what it measures.

The **inline-span tier** times the decision every inline-code span pays in
`lib/core/inline-code-directives.js` (`escapedText`, then `dispatches`): tens of nanoseconds a
span, which no whole-deck render can resolve. It runs the 5,314 spans frozen in
`test/benchmark/fixtures/inline-spans.json`, split into the ones the shipped path reads as
directives (avatars, sparks, pills, which carry two thirds of the time) and ordinary code (a
cheap guard rejects those). Followup 2718-p3 found where
ordinary code's time went: 175 of its 4,946 spans are brace records that are not pills (`{2, 82}`,
`{who=sales}`), and each paid the full parser plus a Segno bind that worded a diagnostic nobody read.
A first-character table in front of the row loop, Segno's `tryRead`, and a parser generated from the
notation restricted to plain records (`restrict`, `plainRecordSpec`) changed the row as follows
(docs/src/lib/segno/README.md § How a record binds fast):

| where | before | after |
|---|---|---|
| one sandbox, `bench:check` | 6.71 | 2.79-2.87 |
| GitHub runner, three nightly dispatches | 5.49-5.96 (base) | 2.79-2.90 (head), so −48% to −53% |

**Read those numbers for what they are.** The ratio is against the retired kernel, which does less
work (it drew no sparks, icons or avatars), so it is a regression alarm, not a measure of
efficiency. Most of this gain comes from the 175 non-pill brace records in the fixture: a deck with
none gains only the first-character table's few nanoseconds a span. On the runner, the base's own
spread (5.49-5.96 for unchanged code) is as wide as the distance to "half", so "about half" is the
claim the data supports, not "past half". A hand-written scanner in place of the generated parser
measured faster (2.70-2.75 here, 2.41-2.52 on the runner). The owner chose the generated one, so
that nothing restates the grammar by hand. Each row is timed in 2,000 short slices that alternate with the
retired kernel (`tools/parser-bakeoff/reference.mjs`) on the same spans, and it gates on the
median of the per-slice ratios: absolute ns move ±11% between processes on one machine, and the
ratio holds within a few percent. The ratio gates at the render tier's 12% floor whenever the
fingerprint matches the blessing machine. The calibration probe is not consulted, because
pairing has already divided machine speed out.

`engine-bench.mjs` runs the timing in **a process of its own**
(`test/benchmark/inline-span-timer.mjs`), and that is load-bearing. Run after the render tier,
in the same process, the ordinary-code ratio read 8.0 on three runs of unchanged code and 6.1 on
two, depending on which state V8's type feedback for the dispatcher landed in, and 25% is twice
the band. In its own process, five `bench:check` runs read −1.9% to +1.4% (directives −5.4% to
+0.5%), and a deliberate per-span `includes` test at the top of `dispatches` read +31.7% and
+26.6% on the two passes and exited 1.

**A timer that fails is drift, not a skip.** This tier runs on every check, unlike the
flag-gated ones, so in a tree that has the timer and the fixture an empty result means the timer
broke. `bench:check` prints `FAILED` and exits 1, and `bench:bless` refuses, because a bless
would otherwise re-file the old inline rows under the new machine stamp. Only a tree with no timer
or no fixture skips quietly.

**The nightly runs this tier on both arms** (followup 2718-p4). `perf-nightly.yml` copies the timer
and the fixture into the base worktree beside `engine-bench.mjs`, and `tools/perf-nightly-compare.mjs`
compares each row's ratio head against base at 12%, not at the render tier's 60% cliff: the ratio
is paired inside each arm, so the runner's speed has already cancelled, and a cliff would pass the
+21% a per-span `includes` reads. That headroom is narrow and one timer run has tails wider than
it (a checker read 1.42 and 3.52 among 66 runs of unchanged code that otherwise sat in
2.55-2.86), so the nightly passes `--inline-runs 5` and each arm reports each row's median of
five. An inline row in one arm only is drift, the report names an arm whose timer did not run, and
a tier empty on both is an alarm, as for the other tiers.

**Re-adding `TAGS.includes` to Segno's `isDirective` does NOT exercise this tier**, though it
looks like the obvious arm. Every shipped caller tests `text[0] !== '{'` first, so the tag
branch runs on 0 of the fixture's 5,314 spans. The 15 ns #2692 removed was measured in the
bakeoff's own dispatcher (`tools/parser-bakeoff/segno.mjs` `segnoInline`), which calls
`isDirective` on every span. Re-capture the fixture (`inlineSpanTier`'s header comment has the
command) only together with a re-bless.

The **edit tier** runs unflagged beside the render tier, and the pair is deliberate:
the render tier clears every cache to measure a COLD one-shot (what a CLI export
pays), while the edit tier measures the WARM re-render an author pays per keystroke.
The same deck can improve in one and regress in the other, and before this tier
existed only the cold half was visible.

It gates on **work rather than time**, as the flowchart layout tier does. `typesets` counts real
`katex.renderToString` calls per keystroke: an integer, identical on every machine,
compared exactly, and it answers the question that actually matters — does a
keystroke re-typeset math that did not change? Its two `ms` columns are printed for
a human reading a bless diff and are never compared, because an edit-loop wall clock
is exactly the flaky band HARD RULE #19 keeps out of the merge train. That is the
shape `docs/src/lib/preview-work-budget.test.ts` argues for: *"the regression is not
fundamentally a TIME — it is an amount of WORK"*. A tree with no math memo (an older
base commit, which the nightly runs this harness against) reports `n/a` rather than a
plausible `0`.

The BURST case is measured nowhere else in the repo. Every other typing harness
(`docs/scripts/frame-bench.mjs`, `docs/e2e/studio-preview-perf.spec.ts`) inserts a
700ms settle between keystrokes, which is precisely the case the frame scheduler's
coalescing already handles.

`--cli` is the only tier that spawns the CLI, so it is the only one that can see the
export path: a change to its navigation strategy moves no other number in the file
(that is the HARD RULE #19(c) hole it was added to close). Its `slides` column is the
PDF **page count**, so the row doubles as a pagination guard that fails on any machine.

The rasterize tier was blessed by neither for a long time — it had the right
`{ main, summary }` shape and `main()` handed that summary to the `--json` dump and
nothing else, so the nightly compared it head-vs-base on one runner and no durable
record survived. A 14-day CI artifact is not the before→after evidence HARD RULE
#19(b) asks for; `exportDatasets` is. Its `slides` column is the number of slides the
run actually SCREENSHOTTED — not a section count another renderer reported — so a
cycle that quietly stops rasterizing fails as a workload change on any machine, ahead
of any timing. That failure used to read as a spectacular win.

**The apparatus is wired, and as of 2026-08-25 the record is written.** `baseline.json`
carries `exportDatasets`, so `bench:check -- --export` compares like the print and CLI
tiers: same-machine on timing, any-machine on the `slides` screenshot count.

**"Same machine" is not automatically "the machine that blessed it," and which sandbox you
drew matters.** `comparableMachine()` wants the fingerprint *and* a probe in band. On a
`@2.80GHz` sandbox the probe swings ~39% run to run, so a bless there stamped 4.94ms and an
independent run on the identical fingerprint read 3.78–3.85ms — 22% off, timing reported not
gated. On the `@2.10GHz` class it reads within 2.9% and gates cleanly. **Bless on a box whose
probe is stable, and confirm with `bench:check` that it prints `wall clock GATES` rather than
assuming it will** (`engineering/decisions/2026-08-25-calibration-probe-anticorrelation.md`).

A tier **this repo has not blessed yet** reports rather than failing: drift means a
blessed row has been recording nothing, and a tier nobody has blessed has no rows to
rot. Which tiers those are is a **declared list** (`TIERS_NOT_YET_BLESSED`), not a
guess at whether the block is there — an absent block cannot distinguish "never
blessed" from "blessed once and since deleted", and the second is precisely the rot
the MISSING arms exist to catch. It is reachable, too: a bless drops all four browser
blocks when the existing baseline fails `JSON.parse`, so inferring from the block
would have made a silent drop and a silent check into one silent pair. **The list is
empty today, and an entry must be REMOVED by the bless that earns it** — it does not
retire itself. A name left on the list after its tier is blessed re-opens the hole the
list exists to close: drop the whole block and the stale name makes the check print
`NOT BLESSED` rather than failing, while the MISSING loop has no rows left to iterate.
A *partly* blessed tier still drifts normally, so one newly added row among three
blessed ones stays red until someone blesses it.

So a full re-bless is `npm run bench:bless -- --export --print --sweep --cli --callouts`, and
`bench:bless` **alone preserves** any existing `exportDatasets` / `printDatasets` /
`sweepDatasets` / `cliDatasets` / `calloutDatasets` rather than dropping them. One caveat that bites: the render tier always runs, so ANY
bless restamps `blessedOn` and `calibration` to the blessing machine — bless the
browser tiers together with it, or their preserved rows end up filed under a machine
they were never measured on.

### What is guarded automatically, and what is not

Two mechanisms, neither of which replaces the loop above:

- **The PR gate counts work, it does not time it** —
  `docs/src/lib/preview-work-budget.test.ts` asserts that one keystroke costs one
  render of one slide with its deck position supplied. It runs in the docs tier, so
  it **blocks the merge**. It cannot see a render that got slower for the same amount
  of work, and it cannot see cost in the *route decision* that precedes the render.
- **The nightly clocks it** — `perf-nightly.yml`'s `engine-perf` job compares the
  render, export-rasterize and inline-span tiers **head vs base on the same runner** (never against
  the committed baseline, which is machine-relative), and asserts the Studio preview's
  interaction ceilings. It files a rolling issue on a breach. The `--print` tier is
  **not** in it; nothing compares `printDatasets` on a schedule.

Design and the reasoning behind counting rather than clocking:
`engineering/decisions/2026-08-03-performance-guard.md`.

## A refactor that must not move output — `npm run identity:check`

A move, a split or a contract change that claims "no behavior change" proves it with
`npm run identity:check -- --strict` (`tools/render-identity.mjs`), not a sentence in the PR. It builds this tree and
another commit (`--ref`, default `origin/main`), renders every shipped deck (examples, the baseline decks, every
gallery) through each tree's engine, and compares the HTML per deck, the stylesheets the CSS build writes, and
`lint:deck --all`'s findings. `--strict` also fails on a deck that does not pair by its source, so a deck edited in the
same PR cannot leave the comparison. Paste its summary line in the PR's Tests section.

What it does not cover, so say which of these you checked another way: the browser runtime's DOM pass, the CLI's
PDF, PPTX and player bytes, the Studio's single-slide render (`npm run equiv:check`), and decks rendered with
options other than their own front matter.
