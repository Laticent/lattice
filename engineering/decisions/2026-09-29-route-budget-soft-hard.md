---
status: shipped
summary: >
  The per-route byte ledger held one number per metric, set to the measurement plus about
  280 bytes, so nearly every PR that touched the Studio edited the same line of
  `docs/route-budget.json` (14 of 49 commits on `main` in about 36 hours) and any two
  conflicted. Each metric now has a soft target and a ceiling set 10% above it. A PR gets
  2KB of eager JS free while the route stays at or under soft; every byte above soft is
  declared per route in the PR's own `docs/route-budget.d/` file. A test holds the ledger to
  its history file. The measurement now follows static imports, which had hidden 183KB gz
  on the home route.
---

# The route budget gets a soft target, a ceiling and a per-PR allowance

## 1. The problem

`docs/scripts/check-route-budget.mjs` fails the docs build when a route's eager JS or HTML
grows past its number in `docs/route-budget.json`
([2026-08-17-studio-dynamic-loading-audit.md](2026-08-17-studio-dynamic-loading-audit.md) §9.7).
The owner's rule set the Studio's number to the measurement plus about 280 bytes. That kept
growth visible in the PR that caused it, but it put every Studio PR on one shared line:

- **14 of 49 commits** on `main` edited the file, all of them in 2026-09-27 23:28 to
  09-29 12:15, and the Studio's `eagerJsGz` went 623,460 → 637,490 (+14KB in about
  36 hours, roughly 9KB/day). The window is this clone's 50-commit depth, not a choice.
  #2466's follow-up (closed; see [conflict reduction §5](2026-10-06-conflict-reduction.md))
  counted 50 of the last 300 commits.
- **Every raise also prepended to `_eagerJsGzNote`**, a single JSON string that had reached
  48KB. Two PRs raising at once always conflicted in git.
- **Two PRs could each fit and fail together.** Each measured its own branch, so the second
  into the merge queue was over the budget on the combined tree and had to re-measure and
  raise again. The note already recorded this ("RE-SET ON THE MERGED TREE", #2322).

## 2. The decision

Each metric of each route carries two numbers in `route-budget.json`: a **soft** target and
a **ceiling** (`hard`).

| Measured | Gate |
|---|---|
| ≤ soft | pass |
| soft < measured ≤ ceiling | pass, with a warning on the CI summary page |
| > ceiling | fail |
| < soft − 5% | fail as STALE; lower it (routine) |

And per PR, against `main` (§5):

| The PR's growth | Gate |
|---|---|
| up to 2KB, and the route stays at or under soft | pass, nothing to write |
| any byte that lands above soft | declare it: `studio: +N` plus why, in the PR's own `docs/route-budget.d/<slug>.md` |

- **The ceiling starts 10% above soft** (`CEILING_PCT`), about 64KB on the Studio: weeks of
  growth, not days. The owner chose this on 2026-09-29 over a hard limit at soft + 3%, which
  at ~9KB/day would have asked for a raise every two days (§3).
- **Every number moves only through `npm run route-budget:rebaseline`**, which writes the
  ledger and a dated entry in `docs/route-budget.history.md` together, in a PR of its own
  (except a ceiling raise a plan allowance pays for, which ships in the feature PR: §9). It
  lowers stale soft targets on its own. Raising soft needs `--raise`, and moving a ceiling
  needs `--ceiling`; each needs the owner's OK first. It refuses to run on a branch behind
  `origin/main`, whose numbers would be stale.
- **A test holds `route-budget.json` to the newest history row** for every route and metric,
  so a hand edit to the ledger alone fails the unit tier. Editing both files by hand still
  passes, so on pull requests the gate also lists every number the PR raises over its base,
  on the summary page, where the owner looks before approving.
- **The notes left the JSON.** The ten per-route note strings moved verbatim to
  `route-budget.history.md`, below the dated entries.

## 3. What the adversarial review changed

The first cut had a hard limit at soft + 3%, computed rather than stored, and a flat 2KB per
PR. An inversion pass and a red team (HARD RULE #25) found it recorded growth without ever
refusing it:

- **The band was a commons.** Nine PRs of +2,047 bytes filled the whole soft-to-hard band
  with nothing written down. Now nothing above soft is free.
- **One explanation file cleared every route for any amount.** `echo x > route-budget.d/a.md`
  passed +100KB. Now a file must declare bytes per route, cover what CI says is owed, and
  give a reason.
- **Soft could be raised by hand**, and the hard limit followed it. Now the history test
  catches a ledger-only edit, and CI flags any raise over the base on the summary page.
- **At soft + 3% the hard limit was hit about every two days**, by whichever PR tipped it,
  with every Studio PR in flight tipping together and each asking the owner for a raise.
  The 10% ceiling turns that into a rare decision.
- **The base was the event's `base.sha`**, which can be an older `main` than the test-merge
  commit CI builds, charging a PR for other PRs' growth. Now CI measures the merge commit's
  first parent.
- **The measurement missed most of three routes** (§4).
- **The warning printed only in a log nobody reads.** The gate now writes its table, the
  per-PR growth and any "NOT checked" to the job's summary page.

## 4. The measurement now follows static imports

`measure()` counted only the `/_astro/*.js` a route's HTML names. The Studio and Playground
list most of their static-import closure there (`inject-modulepreload.mjs` `ENTRIES`), though
not all of it: following imports adds 8 chunks (3.9KB gz) on the Studio and 14 (27KB) on the
Playground. The content routes list only their island entry points, so React and the shared
UI chunks their islands import were invisible.
The red team appended 300KB to two shared chunks and three routes read +0.

`measure()` now follows each counted chunk's static imports (`import … from "./x.js"`,
`import "./x.js"`, `export … from "./x.js"`), never `import()`. Measured on `bbe5a60`:

| Route | Old budget (bytes gz) | Measured now (bytes gz) | Chunks |
|---|---|---|---|
| studio | 637,490 | 636,788 | 111 |
| playground | 602,240 | 629,388 | 62 |
| home | 80,300 | 262,124 | 52 |
| components | 81,400 | 167,399 | 38 |
| getting-started | 76,600 | 149,548 | 37 |

The owner approved one reset for the switch: every eager-JS soft target is set to that
measurement, every ceiling 10% above. HTML soft targets are unchanged. The first entry in
`route-budget.history.md` records all ten.

Still not counted: code a page loads with `import()` at startup unless
`inject-modulepreload.mjs` lists it, scripts served outside `/_astro/`, inline scripts
(counted only as HTML bytes), and CSS.

## 5. The per-PR allowance

The owner asked for a budget per session. The gate cannot see a session, but it can see a
PR, and one PR per line of work makes the two the same thing.

- **Free bytes: up to 2KB, and only the part that stays at or under soft**
  (`PR_ALLOWANCE_BYTES`, `freeBytes()`). The owner set 2KB: 8 of the Studio's last 10 raises
  before the switch were under it; the two over were +2,220 and +5,202 bytes.
- **The growth is measured, not declared.** On `pull_request`, CI's docs-build job runs
  `docs/scripts/measure-route-base.sh` on the test-merge commit's first parent: it builds that
  base in a git worktree, with `node_modules` hard-linked when the lockfiles and
  `docs/patches` match, and hands the numbers to the gate. 67s on a GitHub runner, 61–85s
  locally. The owner approved this CI step.
- **A base that fails to build does not fail the PR.** No numbers are written, and the gate
  reports the allowance as NOT checked, on the summary page, because a PR cannot fix `main`.
- **Locally**, `npm run check:route-budget` reports the allowance as NOT checked; the header
  of `measure-route-base.sh` shows how to run it against `origin/main`.

## 6. What this does not cover, by choice

The owner declined each of these on 2026-09-29 as more CI or settings than the value
justifies. They are the remaining ways growth goes unaccounted:

- **The merge queue skips the allowance.** A PR measured against an older `main` can still
  re-eager something another PR made lazy; only the ceiling catches it.
- **PRs the docs path filter skips skip the allowance**: the root `package.json`, its lockfile
  and `tools/**`, including Dependabot bumps that merge themselves. Only the ceiling catches
  them.
- **No code-owner review on the ledger.** The history test, the raise flag on the summary
  page and the owner's merge approval are what stand between a session and a raise.
- **A PR can edit the gate itself**, since CI runs the PR's own copy. The unit tests pin the
  owner's numbers (10%, 2KB), so doing it is a visible edit to a test.

Watch for: explanation files that do not match the growth (each reset records declared
bytes against the raise), and PRs that move eager code behind `import()` to dodge the count.

## 7. The base and the branch must build the same bytes (2026-10-15)

The allowance in §5 compares two builds, so it is only as exact as the build is repeatable.
It was not: `measure-route-base.sh` at `9cef5d6`, run twice, measured the Studio 2 bytes and
the Playground 3 bytes apart, and #2708, which changed no bundled code, failed the docs build
on +2 bytes.

**Cause: the checkout path reached the chunk names.** Two builds in one folder were
byte-identical; two builds of one commit in two folders were not. The only content that
differed was the engine's asset version in `/playground/v/<hash>/`, which
`sync-playground-assets.mjs` hashes from the staged engine files. Those differed only in their
`chunk-[hash]` names. esbuild keys a `file` module relative to `absWorkingDir`, but a plugin
namespace keeps the path text the plugin returns, and the keys feed the chunk hash. Two plugins
in `tools/build-playground.js` returned absolute paths: `lazy-chart-registry` and
`lint-boundary-parser`. The base is built in a fresh `mktemp -d` folder, so every run named the
chunks differently.

**Fix: both plugins return repo-relative paths, with `/` on every OS**, and
`assertCheckoutIndependent()` fails the engine build when any module key, namespace stripped, is
an absolute path, so a new plugin cannot bring it back. It tests for an absolute path rather than
searching for the checkout's text: a checkout at `/src` would match `docs/src/…`. `test/unit/tools/build-playground-determinism.test.js` runs the shipped build options.

**The HTML had the same bug, in Astro.** Astro names each island
`uid = shorthash(componentUrl + html + props)`, and at build time `componentUrl` is the
component's absolute source path. shorthash is variable-length, so `htmlRaw` moved 1–3 bytes
between folders even after the engine fix. It never failed a PR, because only `eagerJsGz` is
compared against `main`, but it meant `htmlRaw` never measured the same twice. A patch to Astro would have to be re-made on every
Astro upgrade, so `docs/scripts/stable-island-uids.mjs` rewrites each uid after the build instead,
next to `hoist-stylesheets.mjs`. The new uid hashes the island's own tag without its uid, plus its
position among identical tags, at a fixed length of 8. Astro's uids run 5–7 characters, so a
page grows 1–3 bytes per island, once (13–17 bytes on the pages with seven islands). Rewriting is safe: Astro's island runtime never
reads the uid (it is for dev-mode HMR), no `/_astro` chunk reads it, the site uses neither view
transitions nor server islands, and React's ids come from the separate `prefix` attribute.

So the gate needs no noise band: three `measure-route-base.sh` runs of one commit, each in a
fresh temp folder, measure every metric of every route identically. #2709 records the runs.

## 8. The gate ignores the hashes an engine change moves (2026-10-17, widened 2026-10-18)

§7 made two builds of one tree in two folders agree, and CI still charged #2708 and #2718
(which bundled nothing) a few bytes. The asset version `/playground/v/<12 hex>/` is the
trigger: `sync-playground-assets.mjs` hashes every staged asset into it. A stale root `dist/`
reproduced the CI symptom locally (studio +11, playground +2). A fresh local build agreed to
0 bytes, so some synced asset differs between the base worktree and the PR checkout on a
runner, for a reason this sandbox does not have.

**The first fix was wrong, and a checker found it.** The first cut gzipped each chunk with the
version string replaced. A build with only the version changed showed the string is in two
`_astro` chunks (`authoring-door`, `code-record-source`) and in no eager closure, so that
replacement changed zero bytes. The noise comes one step later: Rollup content-hashes those two
chunks' file names, a new version renames them, and the rename cascades through every chunk that
imports or preloads them (StudioIsland +3, architect -2, diff-card -2 on one pair of builds).

**Decision (the owner chose "both", 2026-10-17):**

1. `closure()` in `check-route-budget.mjs` gzips each chunk with the version and every
   `name.<8 chars>.js` chunk hash replaced by a fixed string of the same length. Only the
   measured copy changes, so the static import scan and every file lookup still read the real
   text, and the lengths are fixed, so no real size move is hidden. On the checker's two builds
   (one tree, only the version changed) studio moved 514,320 to 514,317 before and 508,630 to
   508,630 after; the other four routes were already equal. Absolute numbers fall about 1%
   (studio -5.7KB, home -1.7KB) because zeros gzip smaller than random characters, inside the 5%
   stale slack. Base and PR are measured by this same code, so the allowance is unaffected. The
   unit test models the cascade and fails (183 against 169 bytes) when the replacement is removed.
2. A temporary `docs-build` step prints which synced asset differs between the base and the PR
   on the same runner (`measure-route-base.sh` keeps the base's staged assets for it). It runs
   unless the job is cancelled, never fails the job, and comes out once one bundle-free PR has
   reported and the cause is fixed at its source.

**A second checker found a third hash (2026-10-18).** esbuild's engine chunks are named
`chunk-<8 A-Z0-9>.js` (hyphen, no leading dot), so the Rollup pattern missed them, and a CI runner
showed all 29 differ between base and PR. Renaming them on a real build moved engineJsGz +5,
studio chartKernelGz +7, chartKernelsGz +20 and lintCoreGz +4, and eagerJsGz 0. Only `eagerJsGz`
is compared with the base (`evaluateAllowance`), so the allowance was never affected; the other
four are checked against the ledger's limits, where the noise can tip a metric sitting near one
(lintCoreGz was 99.3KB against a 100.3KB ceiling). `closure()` now fixes these names too.
The Rollup pattern also matches an ordinary 8-character file name (`lib.polyfill.js`): the length
is kept and base and PR go through the same code, so no comparison changes, only a tiny shift in
absolute numbers. Zeros gzip a little smaller than random characters, so a PR that adds many new
hash references is undercounted by a few gzip bytes per hash; it never hides a change in the length of the shipped bytes.

## 9. A plan allowance lets the feature PR raise its own ceiling (2026-11-29)

**The owner's decision 3, typed in the command center on 2026-11-29:** a size budget is an
allowance set at plan time. The approved 🗺️ plan (`engineering/workflow/fleet.md` §🗺️ Plan gate)
carries a byte allowance per route; the raise ships inside the feature PR, declared in
`docs/route-budget.d/`; there is no separate raise PR and no ask unless the allowance runs out.
Before it, a route past its ceiling needed a reset PR of its own (§2) and the owner's OK, so a
feature that knowingly grew the Studio cost two PRs and an extra ask.

**What a PR adds.** Its own explanation file gains two kinds of line beside the usual
`studio: +N` and reason:

```
plan: https://github.com/Laticent/lattice/pull/3650#issuecomment-123
allowance: studio +12000 of 20000
```

`plan:` links the comment holding the approved 🗺️ plan card; `allowance: <route> +<spent> of
<total>` says how much of the plan's total for that route this PR spends. `npm run
route-budget:rebaseline -- --plan --reason "…"` then raises that route's eager-JS **ceiling** by
exactly the bytes spent, writes the ledger and a history row in the same PR, and names the plan
and the spend in that row. It fetches `origin/main` first, prints the plan files it counted, and
counts from `main`'s ceiling, so a second run after an edited spend lands on the same number
instead of stacking, and a run that would change nothing writes nothing. It refuses, and writes nothing, when a route is under `main`'s ceiling or
further over it than the spend.

**What the gate checks** (`parseAllowance`, `evaluatePlanAllowance`, `planRaise`, all pure, and
`explanationFiles`, the git read; on pull requests where the base is known):

- **The raise equals the spend.** A PR's eager-JS ceiling rises by exactly the bytes its added files
  spend for that route. More fails, and so do less and nothing: a spend that raises nothing would
  use up the plan for no bytes.
- **The spend stays inside the plan.** Spends in files already on the base under the same plan
  count against the total, so the allowance runs out across the plan's PRs, not per PR. Past the
  total, the build fails and names the earlier spend: that is the one time the PR asks.
- **The record cannot be rewritten.** A PR that deletes, edits or renames an earlier plan file
  fails, unless it is a reset that raises that route's soft target; the summary then says which
  plan that reset closes, and how much of it was spent. No reset folds a plan file, so the record
  survives resets too.
- **One plan, one spelling, one total.** The `plan:` line must be exactly a comment link
  (`https://github.com/<owner>/<repo>/<pull|issues>/<N>#issuecomment-<id>`), and the plan is keyed
  on the comment alone (`<owner>/<repo>#issuecomment-<id>`, lower-cased): GitHub serves one comment
  under `pull/N` and `issues/N`, and its id is unique, so no other spelling starts a second total. Two files that give
  one plan different totals fail, and so does one PR spending from two plans on one route.
- **Only allowance-shaped lines are read.** `allowance: <route> +…` and `plan: https://…` are
  parsed; any other line stays prose, so a reason that starts with "plan:" is still a reason. An
  allowance with no plan link, a spend over its total, or a repeated line fails.
- **A base git cannot read is reported, not a crash.** The summary says "plan allowance: NOT
  checked", as the per-PR allowance does for a base that failed to build (§5).
- **The summary page still shows every raise.** A covered raise reads "inside its plan
  allowance", with the spend and what is left, where the owner looks before approving.

**What it does not change.** It moves only the eager-JS ceiling (`hard`), the number that blocks
a merge. A soft target, and every other metric, still move only through a reset PR with the owner's
OK, and the summary page still says so. The 2KB free bytes and the per-route declaration (§5) are
unchanged: the PR still declares every byte above soft.

**Limits, stated plainly.**

- **The gate cannot see the plan.** It trusts that the `plan:` link is an approved card and that
  the total matches it, as it trusts a declaration's reason. The first PR on a plan states the
  total. The link is on the summary page and in the PR, so the owner and the card's checker can
  open it. A forged link is a visible lie, not a silent one.
- **A reset that raises the soft target may delete a plan's files**, which closes that plan's
  accounting. That reset is the owner's decision anyway (§2).
- **The merge queue skips the check**, as it skips the per-PR allowance (§6). Two PRs on one plan
  that each fit can together pass the total; the next PR on the plan then sees both spends and
  fails.

**How it was checked.** An independent checker drove the real `main()` on a scratch clone and found
eight problems in the first cut, all fixed before it landed, and a regrade found a ninth (a `pull/`
and an `issues/` link to one comment counted as two plans), also fixed: deleting an earlier plan file refilled
the plan (reproduced end to end, +32,000 against a 20,000 plan), a base CI could not fetch crashed
the gate, another spelling of the plan link started a new total, a reason starting "allowance:"
failed the build, the history row did not name the plan, a spend that raised nothing still counted,
four branches had no failing test, and three docs still said "a PR of its own". Tests: the `plan
allowance` block in `docs/scripts/check-route-budget.test.mjs`, which pins every pure rule with a
failing arm (each one was mutated and turned a test red), plus a git test on a throwaway
repository. The two `main()` paths, `--plan` writing nothing after a refusal and the gate reporting
a base it cannot read, have no unit test: they were run end to end on a real `docs/dist` instead.
