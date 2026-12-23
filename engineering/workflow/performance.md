# Workflow — performance and output identity

## Performance — measuring before/after (HARD RULE #19)

A performance change ships with **evidence, not a claim**: run the harness
(`tinybench`, `test/benchmark/engine-bench.mjs`) the same way every time and leave
the numbers where they outlive the chat.

The committed `test/benchmark/baseline.json` is the durable **"before"**; its PR
diff *is* the before→after record. It is a **ratchet**, not an absolute.
`bench:check` is **variance-aware**: a regression is a dataset slower than
`max(tolerancePct, baseline RME + current RME)`, never inside the noise.

**`bench:check` reports two independent signals, and only one of them fails
everywhere** (#1382: the gate was red on a clean `main` for anyone slower than the
last blesser):

| Signal | What moved | Fails on |
|---|---|---|
| **WORKLOAD** | a dataset's slide count, or a new/missing row | **any machine** — slide counts are machine-independent |
| **TIMING** | wall clock | **only the machine that blessed it** (`blessedOn` fingerprint) |

Elsewhere, timing prints as an **index** (dataset ms ÷ an upstream-markdown-it
calibration probe timed in the same run), *reported, not gated*. The index divides
out clock speed, **not** contention (six spinners on four cores moved the probe
+38%, the indices +26/+48/+49%). Bless on your own machine to make timing gate.

**Read an `index` move with the probe value beside it.** On one sandbox the probe
spread 25% over four runs of an unchanged tree (its `PROBE_BAND` is ±15%) and moved
*against* the datasets: a render tier 30% slower in wall clock read 27% "faster"
because the probe moved +80%. A large `index` delta with no `ms` delta is the probe.
Three fixes, none yet chosen:
`engineering/decisions/2026-08-25-calibration-probe-anticorrelation.md`.

**A timing REGRESSION is confirmed on a second pass before it fails the run.** Same
fingerprint is not same machine *state*: an identical tree measured 65.1ms vs
56.3ms for `normal (jargon)` (15%, against a ±12% band) after a test sweep.
`bench:check` re-measures regressed datasets once and exits 1 only on a regression
in **both** passes; it prints a `PERF CHECK · pass 2 (confirming)` block and
`Not reproduced on the second pass` for load. The ~1 min is paid only when red.

Only the RENDER and INLINE-SPAN tiers are re-measured. Browser tiers stand on one
pass (`--print` ~11 min, `--export` ~3, `--cli` a fresh browser per iteration);
their ±50% band and the sweep's 3× floor allow for it. The re-measure picks rows BY
DATASET NAME, so browser rows must be UNAMBIGUOUS against render rows: a reused
render name gets a *render* re-pass, comes back green, and reads "not reproduced —
machine load, not code". A new tier picks one fix deliberately. Export, print and
CLI **prefix at the dataset name** (`export · `, `print full · `, `cli · `). **The
sweep does not**: its bare `normal (jargon)` / `charts` rows are safe only because
it suffixes at the PUSH SITE:
`regressedDatasets.push(\`${s.dataset} (sweep)\`)`. Copy `dataset: d.name`
without that suffix and the bug returns.

**Three tiers, three flags — and the third measures something the other two
structurally cannot.** `--export` (rasterize) and `--print` (re-place) are whole
puppeteer cycles. `--sweep` times the overflow / type-floor probes on a
filmstrip-virtualized deck in a real browser: they run over LAID-OUT DOM, which the
render tier never builds, and an ~8-second export cycle hides their milliseconds. A
whole-document per-frame scan shipped in that blind spot
(`engineering/decisions/2026-08-11-overflow-sweep-generation.md`).

The sweep **gates a floor rather than a band**; copy that for a new tier. Each row
times the scoped sweep and the whole-document shape it replaced on the same page
and run, so the ratio divides out hardware, but it inherits sub-millisecond jitter:
a ±40% band failed an identical tree the run after its bless. A re-widened scope
collapses the ratio toward 1× from the blessed 8–24×, so the check asserts a **3×
floor**. Gate on the property, not the number.

The loop for any perf-intent change:

1. **Capture before.** On the *base* commit (or the committed baseline, if
   current), `npm run bench`; note the SUMMARY (slides, ms, slides/s).
2. **Make the change**, then **capture after** with `npm run bench`, *same machine,
   same session* (cross-machine ms aren't comparable).
3. **Add coverage.** If no dataset exercises the path, add one to `datasets` in
   `engine-bench.mjs` (HARD RULE #19c). A path that does not run in Node (browser
   layout, real DOM) needs a TIER; `sweepTier()` is the worked example.
4. **Ratchet the baseline.** `npm run bench:bless` rewrites `baseline.json`; commit
   it in the SAME PR. Its diff is the before→after of record.
5. **Verify the band.** `npm run bench:check` must end *within variance* (exit 0).
   Re-bless **only to record a measured win or a justified trade-off** (e.g. a
   correctness fix that costs time), **only from the same class of machine that set
   the current baseline.** Never re-bless because a slower laptop reports
   `REGRESSION`: the baseline is not a per-machine scratchpad.
6. **Record it.** Fill the PR's `## Performance` section with the before/after
   table; add a changeset for user-visible wins; for a *large* effort, write an
   `engineering/decisions/YYYY-MM-DD-*.md` note.

`bench:check` is **on-demand, not a blocking CI gate**: a wall-clock threshold in
the merge train would flake on shared runners (HARD RULE #19's note; the bench
stays out of `npm test`). The baseline diff and `## Performance` section make the
claim auditable.

### The bench tiers, and what each costs

`bench` runs the render tier by default. Each browser tier has its **own flag**,
because costs differ by over an order of magnitude (`--export` and `--print` shared
one until 2026-08-03, too costly for anything scheduled):

| flag | tier | cost | blessed rows |
|---|---|---|---|
| *(none)* | render — markdown → HTML+CSS | ~10s | `datasets` |
| *(none)* | edit — warm re-render per keystroke, 1 char and 12-char burst | ~2s | `editDatasets` |
| *(none)* | flowchart layout — the demo deck's `layout()` calls, with and without the kernel cache | ~5s | `flowchartDatasets` |
| *(none)* | palette — `deriveTheme` on a light and a dark essential set, every ramp strategy; gates on conversions and tokens out | ~15s | `themeDatasets` |
| *(none)* | inline span — inline-code dispatch per span, paired with the retired pre-Segno kernel | ~5s | `inlineDatasets` |
| *(none)* | meta-memo — slide-metadata reads per keystroke on a deck of phone photos (gates on characters copied and chunk cuts) | ~1s | `memoDatasets` |
| *(none)* | boot — `lib/playground/index.js` loaded in a fresh process, 5 times (gates on modules loaded and Intl formatters built at import) | ~2s | `bootDatasets` |
| `--export` | rasterize — screenshot every slide | ~3 min | `exportDatasets` |
| `--print` | print re-place — rasterize + jsPDF assemble | ~11 min | `printDatasets` |
| `--sweep` | fit-sweep — overflow/legibility probes over laid-out DOM | ~30s | `sweepDatasets` |
| `--diagrams` | Mermaid render worker, 1 fence vs N | ~30s | *(report-only, by design)* |
| `--cli` | whole `lattice.js` render: node boot, browser launch, `page.goto`, PDF encode | ~25s | `cliDatasets` |
| `--callouts` | picture callouts — layout flushes of one export-page placement pass vs the same lists one at a time (gates on the count) | ~10s | `calloutDatasets` |
| `--camera` | slide camera — SVG bytes per shot with the page's whole sheet vs the slide's own rules (`sheet: 'slide'`), over the data-viz gallery (gates on the bytes) | ~40s | `cameraDatasets` |

Where a tier gates on a count or bytes, its `ms` is commentary.

The **flowchart layout tier** replays every `graphLayoutKernel().layout()` call of
one Chromium render of `examples/flowchart.md`
(`test/benchmark/fixtures/flowchart-deck-layouts.json`) through one kernel, as a
page does, and through a fresh kernel per call (the pre-cache shape). It gates on
three integers per row: `routed` (full solver layouts), `bounded` (dagre-only
passes that ruled a direction out) and `hits` (cache answers). More of the first
two, or fewer hits, fails on any machine; `ms` is commentary. Re-capture the
fixture when the browser pass or the deck changes what it measures.

The **inline-span tier** times the decision each inline-code span pays in
`lib/core/inline-code-directives.js` (`escapedText`, then `dispatches`): tens of
nanoseconds, below what a deck render resolves. It runs the 5,314 spans in
`test/benchmark/fixtures/inline-spans.json`: directives (avatars, sparks, pills;
two thirds of the time) and ordinary code (a cheap guard rejects it). Followup
2718-p3 found 175 of ordinary code's 4,946 spans are non-pill brace records
(`{2, 82}`, `{who=sales}`), each paying the full parser plus a Segno bind wording an
unread diagnostic. A first-character table before the row loop, Segno's `tryRead`,
and a parser generated from the notation restricted to plain records (`restrict`,
`plainRecordSpec`) moved the row (docs/src/lib/segno/README.md § How a record binds
fast):

| where | before | after |
|---|---|---|
| one sandbox, `bench:check` | 6.71 | 2.79-2.87 |
| GitHub runner, three nightly dispatches | 5.49-5.96 (base) | 2.79-2.90 (head), so −48% to −53% |

**Read those numbers for what they are.** The ratio is against the retired
kernel, which does less (no sparks, icons or avatars): a regression alarm, not an
efficiency measure. Most of the gain is the fixture's 175 non-pill brace records; a
deck with none gains only the table's few nanoseconds. The base's runner spread
(5.49-5.96, unchanged code) is as wide as the distance to "half", so the claim is
"about half", not "past half". A hand-written scanner measured faster (2.70-2.75
here, 2.41-2.52 on the runner); the owner chose the generated parser so nothing
restates the grammar by hand.

Each row runs 2,000 short slices alternating with the retired kernel
(`tools/parser-bakeoff/reference.mjs`) on the same spans and gates on the median
per-slice ratio: absolute ns move ±11% between processes on one machine, the ratio
a few percent. It gates at the render tier's 12% floor when the fingerprint matches
the blessing machine, without the calibration probe: pairing already divides out
machine speed.

The timing runs in **a process of its own** (`test/benchmark/inline-span-timer.mjs`),
and that is load-bearing. In the render tier's process, V8's type feedback made the
ordinary-code ratio read 8.0 (three runs) or 6.1 (two) on unchanged code, 25%,
twice the band. Alone, five `bench:check` runs read −1.9% to +1.4% (directives
−5.4% to +0.5%), and a per-span `includes` test atop `dispatches` read +31.7% and
+26.6% and exited 1.

**A timer that fails is drift, not a skip.** The tier runs on every check, so with
the timer and fixture present an empty result is a broken timer: `bench:check`
prints `FAILED` and exits 1, and `bench:bless` refuses rather than re-file the old
inline rows under the new machine stamp. Only a tree lacking the timer or the
fixture skips quietly.

**The nightly runs this tier on both arms** (followup 2718-p4). `perf-nightly.yml`
copies the timer and fixture into the base worktree beside `engine-bench.mjs`;
`tools/perf-nightly-compare.mjs` compares each row's ratio head vs base at 12%, not
the render tier's 60% cliff: pairing cancels runner speed, and a cliff would pass
the +21% a per-span `includes` reads. One run's tails exceed that headroom (a
checker read 1.42 and 3.52 among 66 unchanged runs otherwise in 2.55-2.86), so the
nightly passes `--inline-runs 5` and reports each row's median of five. A row in one
arm only is drift, the report names an arm whose timer did not run, and a tier
empty on both arms is an alarm, as elsewhere.

**Re-adding `TAGS.includes` to Segno's `isDirective` does NOT exercise this tier.**
Every shipped caller tests `text[0] !== '{'` first, so the tag branch runs on 0 of
the 5,314 spans. The 15 ns #2692 removed was measured in the bakeoff's dispatcher
(`tools/parser-bakeoff/segno.mjs` `segnoInline`), which calls `isDirective` on every
span. Re-capture the fixture (command in `inlineSpanTier`'s header comment) only
with a re-bless.

The **edit tier** runs unflagged beside the render tier on purpose: render clears
every cache for a COLD one-shot (a CLI export); edit measures the WARM re-render an
author pays per keystroke. A deck can improve in one and regress in the other.

It gates on **work rather than time**, like the flowchart tier: `typesets` counts
`katex.renderToString` calls per keystroke, an integer compared exactly on any
machine. Does a keystroke re-typeset unchanged math? Its two `ms` columns are for a
human reading a bless diff, never compared: an edit-loop wall clock is the flaky
band HARD RULE #19 keeps out of the merge train
(`docs/src/lib/preview-work-budget.test.ts`: *"the regression is not fundamentally
a TIME — it is an amount of WORK"*). A tree with no math memo (an older base
commit, which the nightly runs) reports `n/a`, not a plausible `0`. Its BURST case
is measured nowhere else: `docs/scripts/frame-bench.mjs` and
`docs/e2e/studio-preview-perf.spec.ts` insert a 700ms settle between keystrokes,
which the frame scheduler already coalesces.

`--cli` alone spawns the CLI, so only it sees the export path: a navigation change
moves no other number (the HARD RULE #19(c) hole it closes). Its `slides` column is
the PDF **page count**, a pagination guard that fails on any machine.

The rasterize tier's record is `exportDatasets`; a 14-day CI artifact is not the
before→after evidence HARD RULE #19(b) asks for. Its `slides` column counts slides
actually SCREENSHOTTED, not another renderer's section count, so a cycle that stops
rasterizing fails as a workload change on any machine instead of reading as a win.

**The apparatus is wired, and as of 2026-08-25 the record is written.**
`baseline.json` carries `exportDatasets`, so `bench:check -- --export` compares like
print and CLI: same-machine on timing, any-machine on the `slides` count.

**"Same machine" is not automatically "the machine that blessed it," and which
sandbox you drew matters.** `comparableMachine()` wants the fingerprint *and* a
probe in band. On a `@2.80GHz` sandbox the probe swings ~39%: a bless stamped
4.94ms, an identical-fingerprint run read 3.78–3.85ms (22% off, reported not
gated). The `@2.10GHz` class holds within 2.9% and gates. **Bless on a box whose
probe is stable, and confirm `bench:check` prints `wall clock GATES`**
(`engineering/decisions/2026-08-25-calibration-probe-anticorrelation.md`).

A tier **this repo has not blessed yet** reports rather than fails: it has no rows
to rot. Those tiers are a **declared list** (`TIERS_NOT_YET_BLESSED`), never
inferred from an absent block, which cannot tell "never blessed" from "blessed and
since deleted" (the rot the MISSING arms catch, and reachable: a bless drops all
four browser blocks when the baseline fails `JSON.parse`). **The list is empty
today, and an entry must be REMOVED by the bless that earns it.** A stale name
re-opens the hole: drop the block and the check prints `NOT BLESSED` instead of
failing, with no rows for the MISSING loop. A *partly* blessed tier drifts
normally: one new row among three blessed stays red until blessed.

A full re-bless is `npm run bench:bless -- --export --print --sweep --cli --callouts --camera`;
`bench:bless` **alone preserves** existing `exportDatasets` / `printDatasets` /
`sweepDatasets` / `cliDatasets` / `calloutDatasets` / `cameraDatasets`. Caveat: the render tier always
runs, so ANY bless restamps `blessedOn` and `calibration`. Bless the browser tiers
with it, or their kept rows sit under a machine that never measured them.

**Every bless also writes `publicRun`**, the numbers the public Requirements page prints
(NFR-PERF-003). The owner's rule (2026-12-19): a public number states the machine it ran
on, the condition that machine was in, and its p95. Right after the render tier, from the
same process state, the bless times the two public decks again: warmup left out, then 40
timed runs each, which adds about 20 s. It writes the nearest-rank p95 and p50, a `machine`
block (CPU, CPUs available, RAM, OS, Node, runner type; never a hostname, user, path or
session) and a `condition` block (the calibration probe, the one-minute load as the timed
runs begin and end, the cgroup CPU quota, runs per deck, the date). The helpers are in
`test/benchmark/bench-record.mjs`, loaded only under `--bless`, because perf-nightly copies
`engine-bench.mjs` alone into an older base tree. `publicRun` describes a run and never
gates one: `machineFingerprint()` and `bench:check` read none of it. Bless on a quiet
machine; the page prints the load you blessed under.

### What is guarded automatically, and what is not

Two mechanisms, neither of which replaces the loop above:

- **The PR gate counts work, it does not time it** —
  `docs/src/lib/preview-work-budget.test.ts` asserts one keystroke costs one render
  of one slide with its deck position supplied. It runs in the docs tier and
  **blocks the merge**, but cannot see a slower render of the same work, or cost in
  the *route decision* before it.
- **The nightly clocks it** — `perf-nightly.yml`'s `engine-perf` job compares the
  render, export-rasterize and inline-span tiers **head vs base on the same runner**
  (never the machine-relative committed baseline), asserts the Studio preview's
  interaction ceilings, and files a rolling issue on a breach. The `--print` tier is
  **not** in it; nothing compares `printDatasets` on a schedule.

Design and the reasoning behind counting rather than clocking:
`engineering/decisions/2026-08-03-performance-guard.md`.

## A refactor that must not move output — `npm run identity:check`

A move, split or contract change that claims "no behavior change" proves it with
`npm run identity:check -- --strict` (`tools/render-identity.mjs`), not a sentence.
It builds this tree and another commit (`--ref`, default `origin/main`), renders
every shipped deck (examples, the baseline decks, every gallery) through each
tree's engine, and compares the HTML per deck, the stylesheets the CSS build
writes, and `lint:deck --all`'s findings. `--strict` also fails on a deck that does
not pair by its source, so a deck edited in the same PR cannot leave the
comparison. Paste its summary line in the PR's Tests section.

It does not cover these; say which you checked another way: the browser runtime's
DOM pass, the CLI's PDF, PPTX and player bytes, the Studio's single-slide render
(`npm run equiv:check`), and decks rendered with options other than their own front
matter.
