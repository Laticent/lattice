---
status: in-progress
summary: Where ci.yml's runner-minutes go (300 PR and 100 merge-queue runs, 2026-11-27..29) and the plan to cut them. Session A (#3659) ships the safe wins - the gate names failures first, a failed queue job cancels the rest, the venue ratchet as a fifth leg, node 24 only on dependency changes plus a nightly, four unit legs on PRs, and builds on a signal instead of every push. The node_modules and route-base caches were measured and dropped by the owner. Session B's affected-set selector waits on its replay.
---

# CI time and cost: measured profile and an affected-set CI core

> **Revision 2 (2026-11-29, after the adversarial trio).** §4 at the end replaces §2's savings table and §3's plan. The measurements in §1 stand, with the corrections listed in §4.

⚡ optimization desk, lane CI time and cost, 2026-11-29. **Approved by the owner:** option B (Session A, then Session B, with a stop at B's replay below 25%); Node 24 option 2; plan [#3656](https://github.com/Laticent/lattice/issues/3656).

## 1. Measured profile

**Source:** GitHub Actions API, `ci.yml` (workflow 272747474). Raw data and scripts are in the desk's scratchpad (`agg.py`, `steps.py`, `classify.py`, `closure.py`).

- 300 completed `pull_request` runs, 2026-11-27 21:34Z → 2026-11-29 16:14Z.
- 100 completed `merge_group` runs, 2026-11-27 12:34Z → 2026-11-29 15:54Z.
- Volume, active days of 2026-11-22..28: ~285 PR runs a day, ~53 queue runs a day.

**Method:** a job's minutes are `completed_at − started_at`. Skipped jobs are dropped; cancelled jobs count at their truncated length.

### Spend

| Event | Runs with work | Runner-min/run (median / mean) | Wall (median / p90) | Per active day |
|---|---|---|---|---|
| `pull_request` | 220 of 300 (80 drafts skipped) | 48.4 / 43.5 | 12.0 / 15.5 min | ~9.0k |
| `merge_group` | 100 of 100 | 107.8 / 109.1 | 19.9 / 25.6 min | ~5.8k |

About **14.8k runner-minutes per active day**. The queue is a fifth of the runs and 40% of the spend.

### Where the time goes

`pull_request` (220 runs):

| Job | Ran | Median | p90 | Total min |
|---|---|---|---|---|
| unit (node 22, shard 1/2) | 219 | 9.7 | 14.0 | 2,063 |
| unit (node 22, shard 2/2) | 219 | 8.4 | 12.0 | 1,796 |
| studio-smoke | 162 | 9.8 | 12.8 | 1,527 |
| docs-test | 162 | 9.0 | 12.8 | 1,442 |
| golden-diff | 136 | 6.9 | 15.9 | 1,189 |
| docs-build | 162 | 4.9 | 6.3 | 788 |
| lint | 219 | 2.4 | 3.1 | 537 |

`merge_group` (100 runs):

| Job | Median | p90 | Total min |
|---|---|---|---|
| integration shard 4/4 | 18.9 | 25.1 | 1,995 |
| integration shard 1/4 | 15.4 | 19.6 | 1,598 |
| integration shard 2/4 | 12.9 | 17.4 | 1,397 |
| integration shard 3/4 | 12.6 | 17.2 | 1,356 |
| unit (node 22, shard 1/2) | 9.8 | 14.0 | 1,071 |
| docs-test | 9.2 | 13.5 | 1,008 |
| unit (node 22, shard 2/2) | 8.6 | 12.0 | 932 |
| unit (node 24) | 8.3 | 11.6 | 892 |
| docs-build | 3.4 | 4.1 | 343 |
| lint | 2.4 | 3.1 | 248 |

- **Setup tax:** checkout 13s + `npm ci` 56s + build 83–85s per engine job. The queue pays it in 7 jobs, plus `npm ci` alone in 3 more: **20.7 min a queue run**.
- **Critical path:** integration test step medians are 739 / 592 / 568 / 604s. Shard 4 also runs the venue conformance ratchet (339s), which the shard weights do not count, so shard 4 sets the queue's wall time.

### What runs needlessly

PR runs by what they changed:

| Change class | Runs | Runner-min/run | Of which `unit` |
|---|---|---|---|
| prose only | 20 | 16.2 | 13.3 |
| docs site (+ prose) | 52 | 43.6 | 17.5 |
| tests/tools (+ prose) | 16 | 25.5 | 18.4 |
| engine (`lib/`, `palettes/`) | 73 | 58.0 | 18.3 |
| other code | 58 | 39.7 | 18.2 |

- **`unit` is always-on on purpose** (`ci.yml:344–354`): tests read prose, `docs/src` and `.github/` through `fs`. It runs all 1,037 files when a handful read prose.
- **Superseded runs:** 1,850 of 9,534 PR runner-minutes (19%) went to runs a newer push cancelled.
- **Node 24:** 0 unique failures in 100 queue runs (and 0 in 999 PR runs before). It costs 8.9 min a queue run.

### Queue ejection causes

18 of 100 queue runs failed, across 13 distinct PRs, in three bursts. Every failure was a semantic conflict (each PR green alone): figure-pagination render tests, the studio route budget once two PRs combined, and a `tools/regex-census.json` regex. **881 of the 1,915 runner-min in failed runs came after the first job had already failed.**

## 2. Design: an affected-set CI core (Session B)

- **Reuse first (#15):**
  - `dependency-cruiser` for imports; the whole graph builds in ~16s.
  - `tools/affected-tests.js`: a hand table, pre-commit only.
  - `tools/shard-tests.js` and the shard weights.
  - the nightly bless class.
  - `vitest related`.
- **Why imports alone are unsafe:** 450 of 1,425 lib/tools files are reached by no test through imports, only through `fs` reads, directory walks or spawned scripts. With fail-closed rules, 148 of 185 code-changing runs would fall back to the full suite.
- **The core:** depcruise imports plus a nightly-traced `fs` read-set (`readdir` recorded as directory edges, spawned node scripts attributed to their test), committed as `test/read-set.json`. Test T runs if T changed or any changed path is in T's closure.
- **FULL suite when:**
  - a changed path no test reaches and not on the tested inert list;
  - a change to the selector, tracer, manifest, a test helper, `package*.json`, `.nvmrc`, `ci.yml` or `.github/**`;
  - a manifest older than 7 days, checked on the PR and in the queue;
  - a test file the manifest names that no longer exists;
  - any selector error.
- **Always run:** tests that read `dist/**` (they depend on every build input), or that run `git` or launch Chromium.
- **Scope:** `unit` and `docs-test` on `pull_request`. Integration and studio-smoke are out. The queue stays full.
- **Shared engine with the 🖼️ Goldens Desk:** `tools/lib/affected/graph.mjs`, pure and sorted, with `affected()` and `inputsOf()`. Over-approximation is the contract. `targetsAffected()` waits for the golden-kernel decision.
- **Safety:** the queue runs everything, so a selector miss costs one ejection and can never reach `main`. Unknown means FULL. A nightly drift check opens a re-bless PR; a stale manifest turns the nightly red. A weekly replay closes the "cancelled leg" gap, and more than one miss a week turns selection off.
- **Failing arm (#34):**
  - six edge kinds;
  - delete any edge → FULL or a superset;
  - a shared-file arm;
  - a stub selector that returns `[]` turns the suite red;
  - a new file in a walked directory gets its test selected;
  - 20× repeat, green under load, `retries: 0`.

## 4. Revision 2: after the adversarial trio

Red-team, inversion and checker read the plan independently, on Opus. They read the code; none ran CI. The checker graded revision 1 6/10 for briefing.

| # | Finding | Change |
|---|---|---|
| 1 | A tree-hash cache key misses on nearly every run (`npm run build` writes `dist/` from tracked prose). | Cache only `node_modules`, keyed on the lockfile. No `dist/` cache. |
| 2 | Caches sit at GitHub's 10 GB limit, and the oldest go within ~84 min (`apt-cache-warm.yml:14–17`, the 2026-11-11 outage). | Measure the entry, then the owner decides. |
| 3 | `fail-fast` reaches only one matrix: it saves 26 min per 100 runs, not 881. | A cross-job cancel step with `actions: write` (granted). |
| 4 | The gate blames the first non-pass tier in a fixed order (`ci.yml` ~1284–1298). | A new first commit: failures before cancellations, with a failing arm. |
| 5 | `--bless` cannot weight the venue ratchet. | A fifth integration leg. |
| 6 | Path-filtering `unit` would make it wait on `changes`; no nightly runs node 24 unit tests. | Its own `unit-node24` job, plus a nightly. |
| 7 | Queue-only changes cannot show 10 queue runs before merge. | PR numbers plus one green queue run before merge; 10 queue runs and a revert criterion after. |
| 8 | studio-smoke is advisory and PR-only. | Out of selection scope. |
| 9 | Session B built everything before its stop gate. | The replay runs first, in scratch. |
| 10 | The tree-identity queue skip is worth ~60 a day and loosens the gate. | Dropped. |
| 11 | A stale manifest fell back silently. | Red nightly, plus weekly metrics to a named human owner. |

**Corrections to §1:** at most 5 of the 18 ejections were repeats (not 7); setup tax 20.7 min (not ~17); route-base step 95s (not 100s).

### Honest forecast (per active day, of ~14.8k runner-min)

| Item | Runner-min/day | Wall time |
|---|---|---|
| Gate order fix | 0 | correctness |
| Cross-job cancel in the queue (granted) | −470 | ejection ~10 min sooner |
| Venue ratchet as a fifth leg | +160 | **queue −3 to −4 min** |
| `node_modules` lockfile cache (measure, then ask) | −300 to −800, UNVERIFIED | ~−0.5 min a job |
| Route-base cache | −220 | docs-build −1.5 min |
| Node 24 own job, deps-triggered, plus nightly | −430 | 0 |
| 4 unit shards on PRs (approved) | +1,000 | **unit −4 min on every PR** |
| Build on a signal, not on every push (approved) | up to −1,700 (superseded runs) | a push never cancels a build |
| Smart tests, prose and docs PRs (B) | ~−700 | prose PR `ci` ~4 min |
| Smart tests, engine PRs (B) | unknown until the replay | — |

Revision 1 claimed ~30%. About half of that was real.

**Build on a signal (approved 2026-11-29):** `ready_for_review`, then one `ci:run` label per completed plan item. **Trap:** GitHub counts a skipped required check as passing, so an unsignalled head must have no `ci` check, or a failed one.

## 5. Session A outcomes (#3659, 2026-11-29)

| Slice | Outcome |
|---|---|
| 1. Gate names failures before cancellations | Shipped. Every failed tier is named first, so a cancel cannot hide the failure that caused it. |
| 2. Cross-job cancel in the queue | **Replaced by matrix `fail-fast`, in the queue only (owner: "Drop them and compare").** The first build was one small cancel job per required tier, because Actions has no per-step permissions and a job's `needs` waits for every job it names. The owner chose GitHub's built-in instead: no new jobs and no `actions: write`. On the 100-run sample it saves about 26 runner-minutes per 100 queue runs, against about 881 for a cross-job cancel. |
| 3. Venue ratchet as a fifth leg | Shipped as `integration-venue`; shard 4 keeps its owner-set 30-minute cap until five-leg runs re-derive it. |
| 4. `node_modules` cache | **Dropped (owner: "Don't cache it").** Measured on queue run 46300790565: the install part of `npm ci` is 9 to 20s; the rest is the `prepare` build, which a cache cannot skip. Net 7 to 15s a job, for a 201 MB entry in a cache already at the 10 GB limit. |
| 5. Route-base cache | **Dropped (owner: "Drop it").** A cache saved on a PR run is readable only by that PR, so hits needed re-runs of one PR on one base, rarer once pushes stop building; and the route budget's unexplained CI-only byte drift (`gotchas/ci.md`) could turn a base measured on another runner into a false red. |
| 6. Node 24 | Shipped: `unit-node24` in the queue only when `package*.json`, `.nvmrc` or `.github/**` change; `unit-node24-nightly.yml` runs the full suite on `main`. |
| 7. Four unit legs on PRs | Shipped; `SHARD` reads `strategy.job-total`. |
| 8. Build on a signal | Shipped as shape (b): a push still starts a run, every tier skips, and the gate fails "head not built". Shape (a), dropping `synchronize`, would have stalled Dependabot rebases and the backlog-mirror and nightly-bless force-pushes; pushes to those branches and `release/*` count as a signal. An unrelated label carries the head's newest `ci` verdict; unsignalled runs have their own concurrency group; a `ci:run` label queues behind a build on the same head. |

**Revert criterion (after merge):** queue wall p50 over the next 10 queue runs not lower than the 19.9-minute baseline, or any gate mis-attribution. The revert is a new PR.

## 6. After merge: measured, and the queue's cache saves (2026-11-30)

**The revert rule says keep.** Over the first 10 queue runs after #3659, wall time p50 was 18.9 min against the 19.9-minute baseline, and p90 went from 25.6 to 20.2 min. Across all 21 runs that day, the p50 was 19.0. The one failure (run 46474942403) was blamed on the tier that failed, not on a cancel. Table and method: #3656, the ⚡ desk's comment.

**The cache.** The warmer's `cache usage` job read 10.30 GB in 34 entries. 2.65 GB of it (26%) sat under merge-queue refs: puppeteer 1.38 GB, setup-node's npm cache 1.27 GB. A queue run's ref is a throwaway `gh-readonly-queue/...` branch, so no later run reads what it saves, but the bytes still count toward the limit and push readable entries out. The owner chose (2026-11-30, "A+D"):

- **No warming change (A).** The warmer's schedule fired 5 times in two days, but 6 queue runs in a 9-hour gap without a warm all hit the apt cache (2-16 s): PR and queue restores keep `main`'s entries alive. Warming on every merge was rejected because it takes runners the queue needs.
- **The queue stops saving (D).** In jobs that can run in the queue, puppeteer restores only, and setup-node's npm cache is off. npm ci timed the same there with and without that cache (44-73 s on a hit, 48-63 s on a miss over 10 jobs), because the time is the `prepare` build. Pull requests keep both caches. `test/unit/tools/ci-queue-cache-saves.test.js` fails if a cache step written in `ci.yml` saves from the queue again. The shared `apt-cached` and `playwright-browsers` actions can still save from a queue job after a runner-image bump. They held 0 bytes on 2026-11-30, and `followups.d/3656-p3-queue-saves-in-shared-cache-actions.md` tracks them.
