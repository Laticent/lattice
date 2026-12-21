# Workflow — an open PR

## Iterating on an open PR — park it as a draft, then mark it ready

**A push does not run CI; a signal does** (since 2026-11-29, the owner's decision on #3656: "we should
only build when a task in the plan is completed"). `ci.yml` builds a PR on `opened` or `reopened` when
not a draft, on `ready_for_review`, and once per `ci:run` label (the run removes it as it starts).

- **Push at checkpoints freely.** A push builds nothing, ready or draft, unless the PR already carries
  `ci:run` (then that push is the build).
- **Add `ci:run` once per completed plan item**, after the push that completes it:
  `gh api -X POST repos/Laticent/lattice/issues/<PR>/labels -f 'labels[]=ci:run'`. A `GITHUB_TOKEN`
  label triggers nothing, so no workflow can do it for you. **Labeling as soon as `git push` returns
  is fine**: a label that beats the push starts a run on the PREVIOUS head, but `ci.yml` counts the
  push carrying `ci:run` as a build, which builds the new head and cancels the stale run (#3659,
  #3916, #3926). **Never label before you push**: the run spends the label ~25 s after it starts, so
  a later push builds nothing (#3932, 2026-12-07: the pre-push hook ran 54 s past the label). A label
  already on the PR raises no event; remove and re-add it.
- **Mark the PR ready when the first batch is done** (`npm run pr:ready`, below): also a signal.
- **A push to a ready PR turns `ci` red** ("head not built: add the ci:run label"), on purpose: GitHub
  counts a skipped required check as passing, so an unbuilt head must fail, never skip. The merge
  queue and branch protection both refuse it.
- **Any other label carries the head's newest `ci` verdict**; labeling a green PR keeps it green.
- **Bots still build on push**: `dependabot/`, `release/`, `chore/backlog-sync` and
  `chore/golden-bless` pushes are signals, so the four auto-merging bot classes run as before.
- **A push never cancels a build in flight** (an unsignalled run has its own concurrency group); a
  newer signal on the same ref still cancels an older build.

The rest of this section predates the signal and still holds for drafts.

`ci.yml`, `platform-suites.yml` and `docs-preview.yml` skip every job on a draft (`platform-suites.yml`
has no `pull_request` trigger since 2026-11-27; its draft guard stays for the undo). Cheap workflows
still run on a draft push: `pr-closing-keywords.yml`, and the path-filtered `apt-cache-warm.yml` and
`apt-mirror-probe.yml`. The heavy three trigger on `opened`, `synchronize`,
`reopened` and `ready_for_review`; their entry jobs skip a draft: `ci.yml`'s `changes`, `lint`, `unit`
and `ci` carry `github.event_name == 'merge_group' || !github.event.pull_request.draft`;
`platform-suites.yml`'s `plan` carries `github.event_name != 'pull_request' || !github.event.pull_request.draft`;
`docs-preview.yml`'s `preview` adds `&& !github.event.pull_request.draft` to its fork check. So the
agent, not the push, decides when CI runs:

```console
$ gh pr ready --undo <PR>   # park: pushes from here on run no job
$ git push                  # as many times as the fix takes; run the local gates yourself
$ gh pr ready <PR>          # one ready_for_review event = one CI run on the head
```

**Use the helpers.** They work in a cloud session, where `gh pr ready` fails (no GraphQL access), and
`pr:ready` closes a race the raw calls leave open:

```console
$ npm run pr:park -- <PR>    # convert to draft; warns if a ci run is still going (it keeps going)
$ npm run pr:ready -- <PR>   # wait out the push's draft run, mark ready, confirm a real ci run started
```

**The race.** Marking #3333 ready a second after a draft push left ONE `ci` run, the draft snapshot
with every job skipped (2026-11-20): passing, nothing tested. `pr:ready` waits out every `ci` run on
the head, marks ready, and checks the new run's `changes` job started (skipped, canceled or queued does
not count); if not, it parks and retries once. A PR parked mid-run with
no push since gets exit 3 and "a real ci run is still going": let it finish, don't queue a second.
Exits: 0 done, 1 no real run after two tries, 3 GitHub unreachable, a real run still going, or a wait
ran out, 64 bad arguments. Both use the session proxy's REST routes
`repos/Laticent/lattice/pulls/<PR>/ccr/convert_to_draft` and `…/ccr/ready_for_review`;
`.claude/settings.json` allows `npm run pr:park` and `npm run pr:ready` (#3305's session was refused
the raw call and pushed to a ready PR).

**Mark it ready only when the iteration is finished**: review comments answered, local gates and any
e2e you can run green. Each early ready starts a full run the next push cancels (`studio-chat-card-ux`:
152 runner-minutes on 2026-11-19, while parking correctly).

**Why.** Of 419 PR runs from 2026-11-15T22:50Z to 2026-11-19T01:18Z, 179 (43%) were canceled by a newer
push after ~51 runner-minutes each (sample of 35): ~9,000 runner-minutes, ~31% of PR CI time, no
verdict. In merge-queue runs, jobs with no `needs` waited a median 6.5 and a p90 21 minutes for a
runner: PR runs compete with the queue.

**What still holds.**

- **Open a PR ready, never as a draft.** The open runs CI once, and that run is wanted.
- **A draft's `ci` reads `skipped`, which GitHub counts as passing.** Safe for `main` only because a
  draft cannot enter the merge queue, which reruns the whole suite on `merge_group`. NOT a signal: that
  "passing" `ci` ran no test, and can stay the newest after `ready_for_review` until the new run's
  `ci` job starts. **Ask to merge, queue, or post a
  pre-merge card only when the PR is ready and the head's `ci` concluded `success`** in a run started
  while ready; `skipped` does not count. The DEFAULT OPERATING MODE rows "a PR is open" and "the PR is
  green" mean a ready PR; a parked draft is mid-iteration, and a continuation brief says which state
  it left the PR in.
- **To re-run CI with no new push, re-run the workflow**, or mark the PR draft then ready. `ci.yml`
  queues a `ready_for_review` run behind an in-flight run on the same head, not cancel it (the gate
  fails a tier canceled on the current head), so re-marking ready mid-run costs a second full run:
  wait for the first.
- **Never park a PR that is in the merge queue.** A draft leaves the queue.
- **Forgetting to park costs nothing since 2026-11-29**: a push to a ready PR runs no tier, and `ci`
  reads "head not built" until the next signal. Nothing reaches `main` unchecked either way.
- **Dependabot is unaffected.** It never opens drafts; its PRs run CI on open and each rebase push.
- **CodeQL's default setup is not gated.** GitHub runs it on every PR push; no workflow here controls it.

## Keeping an open PR mergeable while it waits

A green PR waits for merge authorization while `main` moves. **GitHub webhooks never deliver "`main`
moved", "this PR is now conflicted" or "CI passed"**, so nothing cheap says a parked PR went stale.
This is HARD RULE #16.

**When a check is red, or green in a way you doubt, read `engineering/gotchas/ci.md` before you
act.** Six of its entries recur while a PR waits: a "green" beacon whose unit, integration and
docs-build tiers a newer push canceled; a red event for a commit no longer the head; a markdown-only PR
over the route budget by a few bytes; `studio-smoke` red or green alone (the `ci` gate ignores it); a
pre-push hook throwing in `lint:deck` on a stale `dist/`; an unresolved new `@laticent/<package>`
because `npm install` has not run since you cut from `origin/main`. Compare the
event's SHA with the PR's head first, and name the entry you used when you call a failure not yours.

**Don't try to watch for drift.** A background `Monitor` that polled `origin/main` and rebased on every
move backfired: against a parallel merge train, N force-pushes, N canceled runs, a spurious red gate,
green unreachable until the chasing stopped (`engineering/decisions/2026-06-14-drift-watch-rebase-thrash.md`),
and churn that made the chat unusable. It is **retired** (`engineering/decisions/2026-06-15-retire-drift-watch.md`).

**Keep the PR *mergeable*, not "zero commits behind".** The merge queue tests each PR on current `main`
plus the PRs ahead and merges only if that is green
(`engineering/workflow/merging.md` §Merge queue — the facts). A PR merely **behind** `main`, with no
conflict, is safe to queue. Leave it alone.

**Rebase only when one of these is true:**

1. **The branch will not merge cleanly with `main`.** GitHub reports
   `mergeable_state: dirty`, or the local check says so:
   ```console
   $ npm run queue:precheck
   queue-precheck: <branch> is 5 commit(s) behind origin/main and merges cleanly on GitHub's terms — no rebase needed.
   ```
   `tools/queue-precheck.sh` fetches `main` and merges in memory (`git merge-tree`; disk untouched)
   **on GitHub's terms**, with `.gitattributes` merge drivers off (GitHub applies none), so no driver
   can make a `dirty` PR look clean. Exit **0** clean, **1** conflict, **3**
   cannot check (fetch failed, no `origin/main`, a shallow clone lacks the merge base, or git too old
   for `--attr-source`). The Stop hook (`.claude/hooks/stop-rebase-check.sh`) runs it with
   `--no-fetch` every turn: silence means "clean against the `main` you last fetched".

   **A PR whose CI never starts is usually `dirty`, not slow.** No `ci` run for your head? Read the
   PR's `mergeable_state` before waiting.
2. **The queue ejected the PR.** Fix the cause, push, and re-arm auto-merge
   (`engineering/workflow/merging.md` §Merging, *An ejection CLEARS auto-merge*).
3. **You need a specific commit from `main`** (a fix your change calls or your tests need). Name it in
   the commit message; "main has moved a lot" is not one.

**Do NOT rebase because** the PR says "This branch is out-of-date", GitHub offers "Update branch",
`main` moved, or another PR merged: each re-runs full CI for nothing the queue would not handle. In
1,000 PR CI runs (2026-09-20 to 2026-09-28), replayed on GitHub's terms, 67 rebases were of
clean-merging PRs (33 already green): ~895 minutes of CI wall-clock, 6.0% of PR CI time. The 27 of
truly conflicting PRs were required and stay required
(`engineering/decisions/2026-09-28-rebase-only-on-conflict.md` §3).

**Before you ask to merge — check, don't rebase.** Right before the 🚦 ask, run
`npm run queue:precheck` (seconds, no CI); rebase only if it exits 1. **Measured** on 63 real rebases
from 2026-09-20..28 against the `main` the queue later used: it flagged 39 conflicts on GitHub's terms
(9 on the decision index alone), and all 24 it called clean passed `build:check` (§3b). It cannot see
a clean merge that fails a test; the queue catches that as an ejection, which clears auto-merge with
no webhook. So while parked, check on each wake that `auto_merge` is still set; `null` after you
armed it means an ejection.

When you do rebase:

```bash
git fetch origin +refs/heads/main:refs/remotes/origin/main   # names its target: a narrow clone's plain fetch leaves origin/main old
git rebase origin/main          # resolve the recurring dist / examples-*.pdf
                                # conflicts mechanically — see engineering/workflow/before-pr.md §Before opening
                                # a PR step 5, never hand-merge them
git push --force-with-lease
```

After a rebase, re-run the gates (the content under you changed).

**What this still does not cover.** A conflict landing while your PR sits green stays silent until you
look or the queue ejects it. That is the queue's job: nothing merges except on a freshly re-tested
state, and an ejection is the signal to act.

### "CI passed" is no longer silent — the CI-green beacon

The `ci` aggregate job posts a comment the instant the gate goes green (`.github/workflows/ci.yml`); a
subscribed session gets it as a `<github-webhook-activity>` comment and **wakes within seconds: no
polling `get_check_runs`, no waiting on the hourly check-in.** React to the beacon, not a timer.

**It is NOT a merge signal, and says so.** It once led with "✅ **CI green**", but the `ci` gate covers
four tiers of one workflow and knows nothing of CodeQL (GitHub's default code-scanning setup, a
separate workflow with no `needs` edge). On #1689 it posted "CI green" for `c7f4a51` while CodeQL had
**failed with 4 high-severity alerts**, and for `ef0248f` with 2 open: real polynomial-regex findings
in new test helpers, caught only by a human watching the check runs. A beacon that overstates its
scope is a check that cannot fail. **Read the PR's own check list before merging; the beacon narrows
the look, never replaces it.**

The contract and its limits:

- **Success only.** Failures already arrive as webhook events; it does not fire on red.
- **It leads with `✅ \`ci\` workflow green` and names what RAN.** The tick covers lint · unit ·
  integration · docs-build · docs-test only, grouped by `needs.*.result` as `ran:` / `skipped by the path filter:`
  / `runs in the merge queue only:`, with any other result named under `UNEXPECTED:`. There is no
  `cancelled:` group: a cancelled tier fails the gate or marks the run superseded, and the beacon
  posts on neither. Until 2026-09-20 it printed all four names, announcing skipped tiers as green (#2242
  at `f3ccbbb`, docs-only: unit, integration and docs-build `skipped`); **a beacon on an older commit
  still recites the roster**, so read the check runs instead.
- **Every other check is an observed snapshot, never a gate.** It lists each other check run on the
  head SHA (CodeQL, the advisory `golden-diff` / `studio-smoke` jobs, other workflows), leads with ⚠️
  instead of ✅ when one failed, and says when one is still running or unreadable. Code scanning can
  finish after `ci`; waiting would race or need the polling this repo refuses (HARD RULE #16).
- **Create, not update.** It deletes the prior beacon and posts a new one: only a *created* comment
  wakes a session; an in-place edit (the golden-diff sticky's `updateComment`) does not.
- **CI-passed only — NOT the drift events.** "`main` moved" and "now conflicted" stay silent; the merge
  queue handles drift, and §Keeping an open PR mergeable lists the three rebase triggers.
- **Keep a long fallback check-in (≈1 h) as a backstop.** A comment is not guaranteed delivery: react
  fast to the beacon, fall back slowly if it never comes.
