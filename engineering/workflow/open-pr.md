# Workflow — an open PR

## Iterating on an open PR — park it as a draft, then mark it ready

**A push does not run CI; a signal does** (since 2026-11-29, the owner's decision on #3656: "we should
only build when a task in the plan is completed"). `ci.yml` builds a PR on `opened` or `reopened` when
not a draft, on `ready_for_review`, and once per `ci:run` label; the run removes the label as it
starts, so each label buys one build. So:

- **Push at checkpoints freely.** A push builds nothing, ready or draft, unless the PR already carries
  `ci:run` (then that push is the build the label buys).
- **Add `ci:run` once per completed plan item**, after the push that completes it:
  `gh api -X POST repos/Laticent/lattice/issues/<PR>/labels -f 'labels[]=ci:run'`. A label set by
  `GITHUB_TOKEN` triggers nothing, so a workflow cannot do this for you. **Labeling the moment `git push`
  returns is fine**: a label that reaches GitHub before the push does starts a run on the PREVIOUS head,
  but the push's own run then carries the label, so it builds the new head and cancels the stale run
  (`ci.yml` counts a push that carries `ci:run` as a build; #3659, #3916, #3926). **Never label before
  you push**: the labeled run spends the label about 25 seconds after it starts, and a push that lands
  after that carries no label and builds nothing (seen on #3932, 2026-12-07: the pre-push hook ran 54
  seconds past the label). A label already on the PR raises no event; remove it and add it again.
- **Mark the PR ready when the first batch is done** (`npm run pr:ready`, below): that is a signal too.
- **A push to a ready PR turns its `ci` check red** with "head not built: add the ci:run label". That
  is deliberate: GitHub counts a skipped required check as passing, so an unbuilt head must carry a
  failed `ci`, never a skipped one. The merge queue and branch protection both refuse it.
- **Any other label carries the head's newest `ci` verdict**, so labeling a green PR keeps it green.
- **The bots still build on push**: a push to `dependabot/`, `release/`, `chore/backlog-sync` or
  `chore/golden-bless` is a signal, so the four auto-merging bot classes run as before.
- **A push never cancels a build in flight.** An unsignalled run has a concurrency group of its own; a
  newer signal on the same ref still cancels an older build.

The rest of this section predates the signal and still holds for drafts.

`ci.yml`, `platform-suites.yml` and `docs-preview.yml` skip every job while a PR is a draft. (`platform-suites.yml`
has had no `pull_request` trigger since 2026-11-27, so today it never runs on a PR; its draft guard stays for the undo.) (A
few cheap workflows still run on a draft push: `pr-closing-keywords.yml`, and the path-filtered
`apt-cache-warm.yml` and `apt-mirror-probe.yml`.) Those three heavy workflows'
`pull_request` trigger lists `opened`, `synchronize`, `reopened` and `ready_for_review`, and each
entry job skips a draft: in `ci.yml`, `changes`, `lint`, `unit` and the `ci` gate carry
`github.event_name == 'merge_group' || !github.event.pull_request.draft`; `platform-suites.yml`'s
`plan` carries `github.event_name != 'pull_request' || !github.event.pull_request.draft`; and
`docs-preview.yml`'s `preview` adds `&& !github.event.pull_request.draft` to its fork check. So the agent, not the push, decides when CI runs:

```console
$ gh pr ready --undo <PR>   # park: pushes from here on run no job
$ git push                  # as many times as the fix takes; run the local gates yourself
$ gh pr ready <PR>          # one ready_for_review event = one CI run on the head
```

**Use the helpers.** They work in a cloud session, where `gh pr ready` fails (it calls GitHub's
GraphQL API, which those sessions cannot reach), and `pr:ready` closes a race the raw calls leave
open:

```console
$ npm run pr:park -- <PR>    # convert to draft; warns if a ci run is still going (it keeps going)
$ npm run pr:ready -- <PR>   # wait out the push's draft run, mark ready, confirm a real ci run started
```

**The race `pr:ready` closes.** Marking a PR ready about a second after a draft push left #3333
ready with ONE `ci` run, which carried the draft snapshot and skipped every job (2026-11-20): a
ready PR whose `ci` read as passing with nothing tested. `pr:ready` waits until every `ci` run on
the head exists and has finished, marks the PR ready, then waits for the new run and checks its
`changes` job started (a skipped, canceled or still-queued `changes` does not count); if it did
not, it parks and marks ready once more, and exits 1 if the second try fails too. A PR you parked
while a real run was still going, with no push since, gets exit 3 and "a real ci run is still
going": let that run finish rather than queue a second one behind it. Exit codes: 0 done, 1 no
real run after two tries, 3 GitHub unreachable, a real run still going, or a wait ran out, 64 bad
arguments. Under the hood both use the session proxy's REST routes
`repos/Laticent/lattice/pulls/<PR>/ccr/convert_to_draft` and `…/ccr/ready_for_review`, and
`.claude/settings.json` allows `npm run pr:park` and `npm run pr:ready` so a session's permission
check does not refuse them (#3305's session was refused the raw call and pushed to a ready PR).

**Mark it ready only when the iteration is finished**: review comments answered, the local gates
and any e2e you can run green. Each early ready starts a full run that the next push cancels;
`studio-chat-card-ux` spent 152 runner-minutes that way on 2026-11-19 while parking correctly.

**Why.** In the 419 PR runs from 2026-11-15T22:50Z to 2026-11-19T01:18Z, 179 (43%) were canceled
by a newer push, after about 51 runner-minutes each in a sample of 35: roughly 9,000 runner-minutes,
about 31% of PR CI time, that produced no verdict. Jobs with no `needs` waited a median 6.5 minutes
and a p90 21 minutes for a runner in merge-queue runs, so PR runs compete with the queue.

**What still holds.**

- **Open a PR ready, never as a draft.** The open runs CI once, and that run is wanted.
- **A draft's `ci` check reads `skipped`, and GitHub counts skipped as passing.** That is safe for
  `main` only because a draft cannot enter the merge queue, and the queue reruns the whole suite on
  its `merge_group` run regardless. It is NOT safe as a signal: a parked head already carries a
  completed, "passing" `ci` check that ran no test, and right after `ready_for_review` it can stay
  the newest one until the new run's `ci` job starts. **Ask to merge, queue, or post a pre-merge
  card only when the PR is ready and the head's `ci` check concluded `success`** in a run started
  while it was ready. `skipped` does not count. The DEFAULT OPERATING MODE rows "a PR is open" and
  "the PR is green" mean a ready PR; a parked draft is mid-iteration, and a continuation brief
  says which state it left the PR in.
- **To re-run CI with no new push, re-run the workflow**, or mark the PR draft and then ready.
  `ci.yml` lets a `ready_for_review` run queue behind an in-flight run on the same head rather
  than cancel it, because the gate fails a tier canceled on the current head. So re-marking a PR
  ready while its run is still going costs a second full run once the first ends: wait for the
  first.
- **Never park a PR that is in the merge queue.** Converting it to a draft removes it from the queue.
- **Forgetting to park costs nothing since 2026-11-29**: a push to a ready PR runs no tier, and its
  `ci` reads "head not built" until the next signal. Nothing reaches `main` unchecked either way.
- **Dependabot is unaffected.** It never opens drafts, so its PRs run CI on open and on each
  rebase push.
- **CodeQL's default setup is not gated.** GitHub runs it on every PR push, and no workflow here
  controls it.

## Keeping an open PR mergeable while it waits

A PR is not "done and parked" the moment CI goes green — it sits open while you
wait for merge authorization, and `main` keeps moving under it. **GitHub webhooks
never deliver the events that matter here:** "`main` moved", "this PR is now
conflicted", and "CI passed" are all silent. There is no cheap signal that a
parked PR has gone stale. This is HARD RULE #16.

**When a check is red, or green in a way you doubt, read `engineering/gotchas/ci.md` before you
act.** Six confusions recur while a PR waits, and each looks like a real result: a "green"
beacon whose unit, integration and docs-build tiers were canceled by a newer push; a red event
for a commit that is no longer the PR's head; a route-budget failure of a few bytes on a PR that
changes only markdown; `studio-smoke` red or green on its own because the `ci` gate does not
count it; a pre-push hook that throws in `lint:deck` because `dist/` is stale; and a build that cannot resolve
a new `@laticent/<package>` because `npm install` has not run since you cut from `origin/main`. Compare the
event's SHA with the PR's head first, and name the entry you used when you decide a failure is not
yours.

**Don't try to watch for drift.** An earlier version of this rule armed a
continuous background `Monitor` that polled `origin/main` and rebased on every
movement. It backfired two ways: against a parallel merge train it produced N
force-pushes, N canceled CI runs, and a spurious red gate, with green
unreachable until the chasing stopped
(`engineering/decisions/2026-06-14-drift-watch-rebase-thrash.md`); and the steady stream of
poll events, timer pings, and force-push churn made the chat unusable. The watch
is **retired** (`engineering/decisions/2026-06-15-retire-drift-watch.md`).

**The goal is to keep the PR *mergeable*, not "zero commits behind".** The merge
queue tests every PR on top of current `main` plus the PRs ahead of it, and merges
only if that combined state is green (`engineering/workflow/merging.md` §Merge queue — the facts, below). So a PR
that is merely **behind** `main`, with no conflict, is already safe to queue. Leave
it alone.

**Rebase only when one of these is true:**

1. **The branch will not merge cleanly with `main`.** GitHub reports
   `mergeable_state: dirty`, or the local check says so:
   ```console
   $ npm run queue:precheck
   queue-precheck: <branch> is 5 commit(s) behind origin/main and merges cleanly on GitHub's terms — no rebase needed.
   ```
   `tools/queue-precheck.sh` fetches `main` and merges in memory (`git merge-tree`;
   nothing on disk changes) **on GitHub's terms**: it switches off the merge
   drivers in `.gitattributes`, because GitHub does not apply them. That mattered
   most for the decision index's old `merge=union` driver: a local rebase merged two
   PRs' new index rows without a prompt, while GitHub reported the same PR as
   `mergeable_state: dirty`, ran no `pull_request` CI on it, and the queue would not
   take it. The index is no longer committed and the driver is gone, but the check
   still ignores drivers, so no future one can fool it. The script exits **0** clean, **1** on a conflict, and
   **3** when it cannot check (the fetch failed, there is no `origin/main`, the
   clone is shallow and lacks the merge base, or git is too old for
   `--attr-source`). The Stop
   hook (`.claude/hooks/stop-rebase-check.sh`) runs the same script with
   `--no-fetch` at the end of every turn, so its silence means "clean against the
   `main` you last fetched".

   **A PR whose CI never starts is usually `dirty`, not slow.** If no `ci` run
   appears for your head commit, read the PR's `mergeable_state` before waiting.
2. **The queue ejected the PR.** Fix the cause, push, and re-arm auto-merge
   (`engineering/workflow/merging.md` §Merging, *An ejection CLEARS auto-merge*).
3. **You need a specific commit from `main`** — a fix your change calls or your
   tests need. Name it in the commit message; "main has moved a lot" is not one.

**Do NOT rebase because:** the PR page says "This branch is out-of-date", GitHub
offers "Update branch", `main` moved, or another PR merged. Each of those rebases
re-runs the full CI pipeline and changes nothing the queue would not have handled.
Measured over the 1,000 PR CI runs from 2026-09-20 to 2026-09-28, by replaying each
rebase on GitHub's terms: 67 were of a PR that would have merged cleanly (33 of
them already green), costing ~895 minutes of CI wall-clock time, 6.0% of all PR CI
time. The 27 rebases of PRs that really conflicted were required and stay required
(`engineering/decisions/2026-09-28-rebase-only-on-conflict.md` §3).

**Before you ask to merge — check, don't rebase.** Right before the 🚦 ask, run
`npm run queue:precheck`. It takes seconds and runs no CI. Rebase only if it exits
1. **What it predicted, measured:** replaying 63 real rebases from 2026-09-20..28
against the `main` the queue later used, it flags 39 as conflicts on GitHub's terms
(9 of them on the decision index alone), and every one of the 24 it calls clean
also passed `build:check` there (`engineering/decisions/2026-09-28-rebase-only-on-conflict.md`
§3b). What it cannot see is a break that merges cleanly and fails a test; the queue
still catches that, as an ejection. An ejection clears auto-merge and no webhook
tells you, so while parked, confirm on each wake that the PR's `auto_merge` is
still set; `null` after you armed it means an ejection.

When you do rebase:

```bash
git fetch origin +refs/heads/main:refs/remotes/origin/main   # names its target: a narrow clone's plain fetch leaves origin/main old
git rebase origin/main          # resolve the recurring dist / examples-*.pdf
                                # conflicts mechanically — see engineering/workflow/before-pr.md §Before opening
                                # a PR step 5, never hand-merge them
git push --force-with-lease
```

After a rebase, re-run the gates (the content under you changed).

**What this still does not cover.** A conflict that lands while your PR sits green
is silent until you next look, or until the queue ejects the PR. That is the
queue's job now: nothing merges except on a freshly re-tested state, and an
ejection is the signal to act.

### "CI passed" is no longer silent — the CI-green beacon

Of the three silent events above, **"CI passed" is now delivered.** The `ci`
aggregate job posts a comment the instant the gate goes green
(`.github/workflows/ci.yml`). A subscribed session receives that as a
`<github-webhook-activity>` comment and **wakes within seconds — no polling
`get_check_runs`, no waiting on the hourly check-in for the success transition.**
So once subscribed, *react to the beacon* rather than re-checking on a timer.

**It is NOT a merge signal, and the comment says so itself.** It used to lead
with "✅ **CI green**", which reads as *everything on this PR is green* — and it
is not: the `ci` gate covers four tiers of one workflow and knows nothing about
CodeQL, which runs from GitHub's default code-scanning setup in a separate
workflow with no `needs` edge to this one. Observed twice on #1689: the beacon
posted "CI green" for `c7f4a51` while CodeQL had **failed with 4 high-severity
alerts**, and again for `ef0248f` with 2 still open. Both were real
(polynomial-regex findings in new test helpers) and were caught only because a
human was watching the individual check runs. A beacon that overstates its scope
manufactures confidence — the same defect class as a check that cannot fail.

So it now leads with **`✅ \`ci\` workflow green`**, accounts for the four tiers by
**what each one actually did** — `ran:` / `skipped by the path filter:` / `cancelled:`,
read from `needs.*.result` — and carries a **snapshot of every other check run on the
head SHA** — leading with
⚠️ instead of ✅ when one of them has failed, and saying plainly when a check is
still running or could not be read. The snapshot is a *reading taken at beacon
time*, deliberately not a gate: code scanning can conclude after `ci` does, and
waiting on it would either race or need the polling this repo refuses (HARD RULE
#16). **Read the PR's own check list before merging — the beacon narrows what you
have to look for, it does not replace looking.**

The contract, and its limits — be precise about what it does and doesn't cover:

- **Success only.** CI *failures* already arrive as webhook events; the beacon
  fills only the green gap the integration doesn't forward. It does not fire on red.
- **Scoped to the `ci` workflow, plus an observed snapshot.** The tick is a claim
  about lint · unit · integration · docs-build only. Everything else — CodeQL, the
  advisory `golden-diff` / `studio-smoke` jobs, other workflows — is reported as
  observed, never gated on.
- **It names what RAN, not the roster.** Until 2026-09-20 it printed the four tier
  names unconditionally, so on a path-filtered PR it announced skipped tiers as green
  (observed on #2242 at head `f3ccbbb`, a docs-only commit: unit, integration and
  docs-build were all `skipped`). It now groups them by real `needs.*.result`. **A
  beacon on an older commit still recites the roster** — read the check runs, not the
  beacon, on anything before that date.
- **Create, not update.** It deletes the prior beacon and posts a fresh comment —
  only a newly *created* comment is forwarded as a wake event; an in-place edit
  (the golden-diff sticky's `updateComment`) is not, so it would never wake you.
- **CI-passed only — NOT the drift events.** "`main` moved" and "now conflicted"
  are still silent; nothing here changes that. The merge queue is the answer for
  drift; §Keeping an open PR mergeable lists the three rebase triggers.
- **Keep a long fallback check-in as a backstop.** The beacon is a delivered
  comment, not a guaranteed-delivery channel; if one is ever dropped you must not
  hang forever. A single far-out check-in (≈1 h) catches the miss — react fast to
  the beacon, fall back slowly if it never comes.
