# Development — CI and waiting on slow jobs

## CI

`.github/workflows/ci.yml` is path-gated and browser-lean. **A pull request builds on a signal, not on
every push** (since 2026-11-29, #3656): on `opened` or `reopened` when not a draft, on
`ready_for_review`, and once per `ci:run` label, which the run removes as it starts. Push at
checkpoints freely: a push to a ready PR runs nothing, and its `ci` check **fails** with "head not
built" (GitHub counts a skipped required check as passing, so it must fail, not skip). Add `ci:run`
once per completed plan item, and mark the PR ready when the first batch is done
(`engineering/workflow.md` §Iterating on an open PR). Pushes to the bot branches (`dependabot/`,
`release/`, `chore/backlog-sync`, `chore/golden-bless`) still build. The `concurrency` group lets a newer
signal cancel an older build on the same ref; an unsignalled run has a group of its own and cancels
nothing.

- **`changes`** — classifies the diff (`dorny/paths-filter`). `code` is
  true when any changed file is under the filter's path list (`lib/`,
  `tools/`, `test/`, `palettes/`, `examples/`, `exemplars/`, `package.json`,
  … — the list in `ci.yml` is canonical); decks under those roots count as
  code. **A prose- or docs-only change runs lint and unit only** —
  `integration` is skipped.
- **`lint`** — ALWAYS runs, single Node, browser-free
  (`PUPPETEER_SKIP_DOWNLOAD=1`). `npm run lint` + `npm run lint:deck:all`.
- **`unit`** — ALWAYS runs, on every PR, because unit tests read prose and
  config too (the US-English audit walks every `.md`). Node 22, browser-free. `npm run build`,
  then the full suite. **`build:check:all` is its own job, `unit-build-check`** (since 2026-12-23,
  owner's pick: it ran on leg 1 only, which put that leg at its 20-minute cap in the queue on #4504): same `if:` as `unit`,
  beside the legs, once a run. **Node 24 is its own job,
  `unit-node24`** (since 2026-11-29, #3656): in the merge queue only, and only when the group
  changes a dependency or CI path; it runs `build:check:all` and an engine + export subset. The
  full suite runs on 24 nightly on `main` (`unit-node24-nightly.yml`). The committed-artifact
  freshness gate (`build:check`) lives in `lint`. **Node 22 runs as two legs** since 2026-11-10,
  `unit (node 22, shard K/N)` (four legs on a pull request, two in the merge queue since 2026-11-29, #3656): as one job it took 14.4 min at the median and 16.9 at most against its
  20-minute cap, and a slow runner was cancelled at 20 with every test passing. Each leg runs
  `npm run test:unit:shard` with `SHARD=K/N`, which `tools/shard-tests.js` deals from
  `test/unit/shard-weights.json` exactly as the integration legs below; unset, it runs every file,
  the same set as `npm test` (a test in `test/unit/tools/shard-tests.test.js` holds the two globs to one
  file list, so no test can sit where CI skips it). It runs with `--idle-timeout 720 --file-timeout 6,120,180`. The leg fails, naming each test file still running and
  how long it has run, when one test file has run past its own limit (max(120 s, 6x its weight), or 180 s with no
  weight), or as a backstop when `node --test` prints nothing, or its output cannot be delivered, for 12 minutes. A hung
  file used to hold the leg silent until the 20-minute cap, naming nothing (run 47700526578, which ejected #3897):
  `node --test` reports files in order, so one hung file holds back every result after it, and its own
  `--test-timeout` cannot fire in a frozen process. 720 s is about twice the longest silence in 12 green legs
  (357 s, shard 1/2, 2026-12-05/06), so a slow runner (1.75x, ~625 s) still clears it; on its own it beats the cap
  only for a hang in roughly the first 4.5 min of the step. The per-file limit is what covers the rest: a file's real
  life in a full local run of both shards (2026-12-06) was at most 2.8x its weight above 30 s, 8.4x a 1.9 s weight,
  and 19 s for an unweighted file, so 6x with a 120 s floor holds on a slower runner, and a quick file such as
  `deck-authoring` (weight 0.4 s) is named about 2 min into a hang (its 120 s, plus up to 5 s to notice), anywhere
  in the step that leaves 2 min before the cap. An unweighted file gets 180 s, about 9x
  the longest one measured; re-blessing the weights gives each its own limit. Since the 2026-12-23 re-bless (#4512),
  every one of the 1,270 files has a weight. Most weights fell (median 0.41x the 2026-11-10 ones for files of 3 s or
  more; 1,633 s from 2,951 over the files both blesses timed), so most limits fell with them; in a local run of the
  four legs as CI runs them, no file passed 0.26 of its new limit. Not covered: the two heaviest files
  (`check-ownership` 1,402 s, `lint-core` 688 s) have limits past a queue leg's whole test step, so only the silence
  check, or the cap, stops a hang in them. A file that legitimately grows past its limit fails the
  same way; the message says to suspect a stale weight and re-bless. Re-bless the weights the same way. Only the files `node --test` itself runs are
  judged: its direct children whose last argument is a file of the shard's plan, never a subprocess a test spawns.
  An age `ps` cannot read, or one older than the runner, counts as unknown and is never a kill: Ubuntu 24.04's
  procps-ng 4.0.4 wraps the age of a process born mid-scan to `441077234-00:18:40` (run 48079610029, which killed a
  leg over this file's own fixture). Each leg pays
  the ~3 min of install and build again, for legs that finish in about 9 min; the
  check's own job adds its own ~3 min of setup a run (285 s in all on its first PR run).
- **`integration`** — code changes only, `needs: changes` (it runs beside
  `unit`, not after it), single Node (22), **sharded across five runners** (four until 2026-12-23, the owner's pick):
  check runs `integration (node 22, shard K/5)`, `fail-fast` on (it runs in the merge queue only).
  The only tier that renders, so the only one that downloads Chromium —
  **cached** via `actions/cache` on `~/.cache/puppeteer` (keyed on the
  lockfile). Installs `poppler-utils` (for `pdfinfo`), runs
  `npm run test:integration:shard` with `SHARD=K/5`. `tools/shard-tests.js` deals the
  slice's files out slowest-first into the lightest leg, from per-file seconds committed
  in `test/integration/shard-weights.json` (node's own `--test-shard` splits by file
  COUNT, which gave legs of 9:43 / 5:42 / 7:05 / 3:51, the slowest 1.49x the mean). A
  leg still finishes no sooner than its slowest file (export-formats 393 s alone,
  html-player 251 s, at the 2026-12-23 re-bless), which is why the palette sweep is one file per deck
  (`test/integration/invariants/palette-sweep.suite.js`). Run one leg locally with
  `SHARD=2/5 npm run test:integration:shard`; unset, it runs every file. A new test gets
  the median weight until the weights are re-blessed: time each file alone **with the
  render cache off**, as CI runs it (`CI=true LATTICE_TEST_NO_CACHE=1 node --test <file>`;
  `code-package-door` test 7 fails that way in a sandbox whose browser gets the OS
  sandbox, and its time still counts), write `file<TAB>seconds` lines, then `node tools/shard-tests.js --weights
  test/integration/shard-weights.json --bless TIMES.tsv`. Re-bless when the legs drift
  past ~1.2x of their mean. **Install what CI has before you time**, or a file whose
  tests skip here times at 0.2 s and its leg is overloaded in CI: the pinned marp-cli
  (`npm ci --prefix test/fixtures/marp-cli --ignore-scripts`, six `marp-*` files) and a
  .NET SDK (`apt-get install -y dotnet-sdk-8.0`, `office-conformance`). Check the
  timing log for `# skipped` lines above 0 before you bless; the 2026-11-17 re-bless
  caught seven files that way. A warm cache times a rendering file at a few seconds:
  `frame-identity-agrees` was blessed at 2.2 s (257 s cold), and on 2026-12-11 the leg it
  landed in hit its 25-minute cap in the merge queue. `test/unit/tools/integration-shard-weights.test.js`
  refuses a bless that puts any file over 100 s cold below half its cold time. The `ci` gate still sees one
  `needs.integration.result` for all five legs, and any red leg makes it `failure`.
- **`player-webkit`** — re-runs `test/integration/export/player-no-js.test.js` (the
  exported player with JavaScript off) in Playwright's WebKit, because iOS Quick Look
  opens exports with scripts off and Quick Look is WebKit. Runs only when `lib/export/**`
  or that test changes (the `player` filter; the merge queue reads its own diff), beside
  `integration`, and blocks. ~3.5 min: WebKit and its libraries install in ~50 s. Uses
  the docs workspace's pinned `@playwright/test`, so there is no second Playwright. Run
  it locally with `LATTICE_PLAYWRIGHT=$PWD/docs/node_modules/playwright node --test
  test/integration/export/player-no-js.test.js` after `npx playwright install --with-deps
  webkit` in `docs/`.
- **`studio-journeys`** — merge queue only, and it blocks (owner, studio-watch plan, 2026-12-14). Runs every
  e2e test tagged `@journey-<n>` on `desktop` and `webkit-phone`: one or two tests for each of the 13 core journeys
  in `docs/e2e-live/journeys.ts`, plus the typed-text invariants (`docs/e2e/typed-text-invariant.spec.ts`).
  `npm run build:e2e` first, `--retries=0`, about 6–8 min. Chromium comes as `studio-smoke` gets it: a
  restore-only cache of the entry `apt-cache-warm.yml` keeps on main, then `npx playwright install chromium`, so a
  queue run never saves a cache under its throwaway ref. WebKit comes from the `playwright-browsers` action's warm row. On a pull request it reads `skipped`; in the queue the gate fails a skip.
  `test/unit/tools/journey-tags.test.js` fails when a journey has no tagged test. Run it locally from `docs/` with
  `E2E_PREBUILT=1 npx playwright test --project=desktop --project=webkit-phone --grep @journey-` after
  `npm run build:e2e`.
- **`desktop-build`** — advisory, pull requests only, on the `desktop` filter (`desktop/**`, `ci.yml`, the
  `apt-cached` action). Installs WebKitGTK 4.1 from the apt cache, then runs `cargo test --locked` in
  `desktop/src-tauri`: a Linux debug build of Lattice Studio Desktop and its Rust tests (owner, 2026-12-18).
  No cargo cache: `target/` is 4.2 GB and a cold build takes about 2 min. Not in `ci`'s needs, so it blocks
  nothing. `desktop-build-native` runs the same `cargo test --locked` on `macos-26` and `windows-2025`, on the
  `desktop_native` filter (`desktop/**` only, so a `ci.yml` change spends no macOS slot); also advisory
  (owner, 2026-12-18).
- **`ci`** — the single gate job (`if: always()`). **Set this as the only
  required status check** in branch protection: it passes when lint
  succeeds and the test tiers passed or were skipped, so the conditional
  jobs never leave a PR stuck on a pending required check. A skip counts
  only when the path filter made it: the gate fails unless `changes`
  succeeded, and in the merge queue it fails a `cancelled` tier, which
  there means a timeout rather than a superseded run
  (`engineering/gotchas/ci.md`).

Integration runs once because the emulator/Puppeteer pipeline
doesn't vary with Node version; matrix-testing the slow tier is paranoia,
not insurance. Only `integration` needs Chromium — `lint` and `unit` skip
the download (~150 MB) since neither renders.

**Every job carries a `timeout-minutes`.** GitHub's default is six hours and before
this only `studio-smoke` had a cap. `npm ci` on node 24 wedges: **four times in the
26 hours to 2026-09-02T14:21Z** — 75m58s, 42m23s (that one on #2028's merge-queue
run), 29m11s and 11m04s — every one of them `unit (node 24)`, every one ending
*cancelled* rather than finishing, against 16–19s for node 22 in those same runs. Six
hours is the exposure an uncancelled wedge would reach, not a bill the repo has paid.
Caps: `changes` 5 · `lint` 10 · `unit` 15 · `integration` 25 per leg (raised 25 -> 45 on
2026-10-05, cut to 25 with the four-way shard on 2026-10-09; `ci.yml` has both) · `golden-diff` 25 ·
`docs-build` 20 · `studio-smoke` 15 · `player-webkit` 12 · `studio-journeys` 15 · `desktop-build` 20 · `desktop-build-native` 15 · `ci` 5 (`docs-test`, added 2026-11-12, is 20). `studio-smoke` was raised to
20 on 2026-10-22 (#2822). Since 2026-12-23 it runs as two legs, `studio-smoke (1/2)` and `(2/2)`
(`--shard=K/2`, `fail-fast: false`), each with half the `@smoke` tests and its own 20-minute cap; a failing leg uploads
`studio-smoke-<run_id>-shard-<K>` (owner's call; `engineering/decisions/2026-12-23-studio-smoke-time.md`).

**When a job nears its cap, cut its time; do not raise the cap** (owner, 2026-11-12). By
2026-11-12 `studio-smoke` (19m34s passing) and `docs-build` (14.5-16 min, one run canceled at
20m07s) were both there. The cuts were: `studio-smoke` stopped recording a trace and a video per
test (`E2E_RECORD=off`; a third of its time); the docs Vitest suite moved out of `docs-build` into
its own required job, `docs-test`, beside it (owner's call, D1 A), on 4 workers instead of 3; both jobs dropped a root build step that repeated the one `npm ci` already runs
(the root `prepare` script builds the built-not-committed half); and the route-budget base build
runs `build:uncommitted` instead of the full build (the committed half is in the checkout, and
`lint`'s `build:check` holds it to its generators): the base measurement 70 s against 150 s. The
horizontal-overflow guard opens its four widths at once (106 s to 62 s, the same 40 states), and the
docs tests that slept on the real clock (lessons, caption-rhythm, reveal, deictic, live-controller:
185 s) run on a fake one. live-controller's harness shows the pattern for a test that mixes timers with
real async work: it counts in-flight WebCrypto calls and setImmediate tasks and moves the fake clock only
when none is pending, because a fake clock that outruns real work reorders events under load (a first
attempt without that wait failed 3 of 10 loaded runs). Running the route-budget base build in the background beside Vitest was tried and
reverted: free on a 4-core sandbox (+12 s), it slowed CI's Vitest from 8m41s to 11m36s, because
the runner's 4 vCPUs do not behave like 4 idle cores.

**A cap is a ceiling, not a detector — and it does not catch every wedge.** 15m on
`unit` catches three of those four; the 11m04s one finishes underneath it and still
holds a runner. The wedge itself is unfixed and untracked.

**Read the ratios, not the round number, and read the method with them.** The caps were
set at ~3x off an initial *two-run* reading; the 100-run pull in the `ci.yml` comment
block was a post-hoc check of that guess, which held everywhere except `studio-smoke`.
Cap-over-worst-observed spans **1.1x to 27x**. `studio-smoke` is the thinnest: its worst
run took 829s and *passed*, 501s of which was `npx playwright install --with-deps
chromium` — a browser download plus an apt system-dependency install, both unbounded
external fetches, against a median of 22s and a p90 of 35s over 176 samples. That left
71 seconds of headroom, not nine minutes. `golden-diff` is input-dependent rather than
slow-but-stable (p50 91s, p90 511s), since it rasterizes only the goldens a PR moved.
Three things the table's `n` column hides and the comment block spells out: skipped jobs
are dropped, cancelled jobs are counted at their truncated duration (which flatters every
percentile), and the window is ~13 hours. If a job outgrows its cap, raise the number and
say what the new measured duration is — don't delete the line.

## Waiting for a slow job

**Never hand-roll a wait.** Every wait goes through `tools/wait-for.sh`, and
**one job gets one waiter**.

The shape to never write again is the obvious one:

```bash
# WRONG — unbounded, anonymous, and it outlives everything.
until grep -q "done" build.log; do sleep 5; done   # in a background Bash call
```

It has no deadline and no identity, and both gaps have been paid for. One
session left **fifteen** of these resident — six of them waiting on the same
integration run, still polling after five hours. They multiply because a
condition that never matches produces no notification, so the next turn assumes
the wait was never started and spawns another with slightly different wording.

Idling costs nothing measurable (about 16 seconds of CPU over five hours). The
expense is the **late fire**: a waiter that finally matches hours later wakes the
session with an expired prompt cache, so the whole conversation re-enters at full
input price rather than the roughly 10% cache-read price — once per duplicate.
That is why the helper's deadline is capped under the cache TTL.

Two modes. Prefer the first:

```bash
# Run the job AND wait, as ONE background task. Its exit is the notification,
# so there is no second shell polling for it.
tools/wait-for.sh --job integration -- npm run test:integration

# Only when the job is already running elsewhere: poll a predicate, bounded.
tools/wait-for.sh --job docs-server --timeout 120 --until 'grep -q ready /tmp/astro.log'
```

Run it through the harness's `run_in_background` when you want to keep working;
the helper is what guarantees it ends. What it gives you:

- **A deadline on every wait.** Default 1800s, ceiling 3600s. Overrunning and
  taking the TERM exits 124; a job that ignores it and gets SIGKILLed exits 137,
  reported separately because a 137 is just as often an OOM as a timeout.
- **One waiter per job.** A second wait on a live job exits 2 and names the
  holder rather than adding a duplicate. `--force` replaces it and **stops the
  waiter it replaces** — otherwise both run to their own deadlines and both fire.
- **A signal stops it.** TERM or INT ends the wait promptly, kills the job, and
  releases the lock (exit 143 on TERM, 130 on INT). A wait you cannot cancel is
  the same defect as a wait that never ends.
- **One line of output, at the end.** In run mode the command's own output goes
  to `.scratch/waits/<job>.log`, and the tail is echoed on any failure.

The lock is **`flock`** — the kernel's, not ours. This is the fourth version of
it and the first correct one: `mkdir`, then an atomic hard link, then a reclaim
path guarded by pid liveness and age. Review defeated all three, six different
ways, always the same failure — two live waiters on one job. Each needed
compare-and-swap semantics that a create plus a separate remove cannot provide,
and every fix opened a new hole.

`flock -n` is atomic, and the kernel releases the lock when the holder dies —
SIGKILL, OOM, a reaped container, anything. So the whole class stops existing
rather than being handled: no stale-lock detection, no zombie check, no
pid-reuse hazard, no age backstop, no reclaim race, and no unlink on release, so
a lock cannot be deleted out from under whoever replaced it. The file's contents
are now purely informational — who to name in a refusal, who to signal on
`--force`. Every correctness decision belongs to the kernel.

Two practical notes. The lock lives under `.git/lattice-waits/`, **not**
`.scratch/` — that directory is documented as throwaway, and a `rm -rf .scratch`
or `git clean -fdx` during a live wait would let a second waiter create a fresh
inode and take the lock while the first still runs. Logs stay in `.scratch`,
where disposable things belong.

**On a box without `flock(1)`, it falls back to perl.** `flock(1)` is util-linux
and macOS does not ship it — but macOS *does* have the `flock(2)` syscall, and
perl's `flock` builtin is a thin wrapper over it, with perl present by default
there. So the fallback is the same kernel primitive reached another way, not a
weaker imitation: it refuses while held and is released by the kernel on
SIGKILL, both measured. The subtlety is that perl locks the open file
*description* bash holds on fd 9 (`>&=` duplicates the description, not just the
number), so the lock outlives the perl process and lasts as long as the waiter.
`WAIT_FOR_LOCK_IMPL` pins the choice, and the suite drives **both** paths — a
second code path nothing exercises is how this tool kept breaking.

**The deadline needs GNU `timeout(1)`, and macOS ships none** — so the perl lock
fallback alone does not make this run there. `gtimeout` (from `brew install
coreutils`) is used when the GNU one is absent, and if neither exists the wait
fails with exit 69 naming the dependency. Unguarded this lied twice: run mode
reported `failed with exit 127`, blaming your command for the tool's missing
dependency, and poll mode burned the whole deadline before blaming your
predicate.

**macOS itself remains UNVERIFIED** (HARD RULE #23): what is tested is the
mechanism the macOS path would use, on Linux. Nothing in reach can close that —
every runner the per-PR CI uses is Linux, and a Linux transcript
is not evidence about a Mac. It takes someone running the four checks on a real
Mac: `--job x -- true` exits 0; a second waiter on a live job exits 2; a
SIGKILLed holder frees the job; and without coreutils it exits 69 naming
gtimeout. If neither mechanism is present, the wait fails loudly with exit 69
rather than being folded into "already being waited on" — which is what a naive
non-zero check did, reporting a phantom holder forever.

One sharp edge worth knowing, since it cost a measured bug: **a flock lives on
an open file descriptor, and children inherit descriptors.** The job this tool
runs must therefore be started with `9>&-` to close the lock fd, or it keeps the
lock held after the waiter itself is killed — reintroducing precisely the stale
lock flock was adopted to delete.

**A second PreToolUse hook warns before a needless catch-up.**
`.claude/hooks/warn-needless-catchup.sh` fires when a Bash command is about to
rebase onto, merge, or pull `main`, or run a bare `git pull` on a branch that tracks
`origin/main`. It runs `tools/queue-precheck.sh --no-fetch` in the shell's starting
directory (the payload's `cwd`; a `cd` inside the command is not followed). If the branch merges cleanly with `main` on GitHub's terms, it says the
catch-up is not needed (HARD RULE #16).

- **It never blocks.**
- **It stays quiet** on a real conflict, on a branch already level with `main`, and
  on cleanup against the branch's own merge base.
- **It matches coarsely.** It reads only the payload's `command` field, segment by
  segment, so a command that only mentions such a rebase (in a commit message, say)
  can draw the warning too. It cannot see GitHub's "Update branch" button, so the
message names it. `engineering/decisions/2026-10-06-conflict-reduction.md` §2 records
why this warns instead of blocking.

**A hook nudges you if you forget.** `.claude/hooks/warn-unbounded-wait.sh` runs
on every Bash call, spots the loop shape above, and prints a one-line pointer at
this section. It **warns and never blocks** — the same call this repo made for
`check-commit-msg.sh` (a message may legitimately quote British text, and HARD
RULE #14 bars `--no-verify` as the escape) and for #29's deck policy, stated
outright as "we warn, we coach." A blocking matcher tuned on one example is a
permanent tax on every future session; a false positive here costs one ignorable
line.

It reads the raw payload rather than parsing out the command field, because it
runs on **every** Bash call and the numbers decide it: 1.8ms for the match
against 36ms to start node for an accurate parse. Twenty times the cost on every
call is not worth the precision, for a warning. Note what this means: a repo
gate could never have done this job at all — `check-ownership.js` walks the
filesystem, and these waits are tool calls that never become files.

**It also says nothing where the helper cannot run.** The nudge names one fix,
and `tools/wait-for.sh` refuses with exit 69 unless the box has both a
`timeout(1)` and `flock(1)`-or-perl — so on a stock macOS, which ships neither
`timeout` nor `flock(1)`, the coaching would point at a wall. The check is the
last thing the hook does and only on a match, so the fast path above is
unchanged. Both dependency classes are tested one at a time, against the real
hook with a controlled `PATH`, alongside a positive control that fires with
`gtimeout` + perl present — a Mac that has run `brew install coreutils`.

**A waiter waits.** Do not attach an action to a condition — a background shell
that runs `build:check` when some file appears will happily run it three hours
later against a tree that has moved on. Run the job, or wait for it; not both.
