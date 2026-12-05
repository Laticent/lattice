# Workflow — automation and the main ruleset

## Automation vs. the main ruleset

The `Main Merge Queue` ruleset (`refs/heads/main`) requires a pull request, the
merge queue, and a green `ci`, and it grants **no bypass to anyone**. So
**nothing pushes `main` directly** — not you, not an agent, not a workflow. A
workflow that tries gets:

```
remote: error: GH013: Repository rule violations found for refs/heads/main.
```

That is a *settings* verdict, not a race: rebasing and retrying cannot change
it. This broke every `sync-backlog` run for weeks (#1439). Full reasoning:
`engineering/decisions/2026-08-09-automation-under-the-merge-ruleset.md`.

**The rule has no exceptions, and that is the point.** A workflow that needs to
change the repo does exactly what you do: pushes a branch, opens a PR, and lets
the queue land it. Three workflows do this today — `sync-backlog.yml`,
`release.yml` and `golden-bless.yml` — and what
makes them feel automatic is not a shortcut past the queue, it is that they also
switch **auto-merge** on, so the queue merges the PR the moment `ci` is green.
Same gate, no human. `golden-bless.yml` blesses per golden: a golden that adds,
removes or resizes a page its source's slide count does not explain is held out of the PR and
named in the digest and as a yellow run annotation, without turning the night red; a golden the check cannot vouch for is held and
does turn it red (`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`).

### The one thing that makes it possible: `AUTOMATION_PAT`

**GitHub suppresses workflow runs for events raised by the built-in
`GITHUB_TOKEN`.** It is a loop-breaker, and it is absolute: a PR *opened* with
the repo token never starts `ci`, and a push that *updates* such a PR never
re-starts it either. The required check simply never appears, so the PR can
never merge — it does not fail, it just sits there forever.

**What was actually measured here is PARKING, not absence, and the distinction is worth
carrying.** A bot-attributed push to `chore/backlog-sync` did not produce "no run": run
`33400075078` exists, concluded `action_required`, and reports `jobs.total_count == 0` —
created, then left awaiting a manual "Approve and run". Twenty consecutive nights look the
same. The merge consequence is identical, but two things follow that "suppressed" hides: a
human with access could have approved any one of them, and an alarm written to detect a
MISSING run would be looking for the wrong thing.

So every step that raises an event another workflow must see — the branch push,
the `gh pr create`, and the `gh pr merge --auto` whose merge must in turn
trigger `release-publish.yml` — runs as **`secrets.AUTOMATION_PAT`**, a
fine-grained PAT scoped to this repo with **Contents: write** and
**Pull requests: write**, and nothing else. Both workflows **fail loudly** when
it is missing rather than opening a PR that can never land.

**Holding the PAT is not enough — `actions/checkout` will quietly take the
identity back.** By default it writes the job's `GITHUB_TOKEN` into the
repository's git config as an `http.https://github.com/.extraheader`
Authorization header, and **that header overrides the credentials embedded in a
push URL**. So a step doing everything right —

```yaml
env:
  GH_TOKEN: ${{ secrets.AUTOMATION_PAT }}
run: |
  git push "https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git" HEAD:refs/heads/$BRANCH
```

— still pushes as `github-actions[bot]`, and the suppression above applies in
full. **Every job that pushes with its own credentials must check out with
`persist-credentials: false`.** `test/unit/tools/workflow-push-identity.test.js`
pins it, with a checked exemption for the two jobs that push from a working tree
they build themselves in a temp directory, where the extraheader cannot reach.

**This froze the backlog mirror for three weeks and every symptom pointed away
from the cause.** The workflow was green: it regenerated the file, committed,
pushed, and exited 0. The PAT was present and demonstrably working — `gh pr
create` and `gh pr merge` go over REST with it and were attributed correctly.
Only git operations pick up the extraheader, so the run log showed an identity
SPLIT rather than a failure:

```
2026-08-09  saden1               success           a fresh PR — the `opened` path
2026-08-10  saden1               success           merged; the last good mirror
2026-08-11  saden1               FAILURE           a real lint failure
2026-08-12  github-actions[bot]  action_required
…           github-actions[bot]  action_required   20 consecutive nights
```

A one-night lint failure started it. Until then each night opened a NEW PR, so
the first event was the `opened` raised over REST by the PAT. The failure left
the PR open, and from then on every night took the force-push path instead —
the one that carries the wrong identity. `BACKLOG.md` on `main` froze claiming
"167 open · 8 need triage" against a live queue of 271, and the one place
anybody would look was twenty consecutive successes.

**The design's own invariant is what routed it onto the broken path.** "ONE
branch, ONE open PR, ever" is what turns the second night into a
`synchronize` — so this workflow worked for exactly as long as it never had to
update a PR. `release.yml` carried the identical bug and was saved only by
luck: it cuts a fresh `release/v$V` branch every time, so its first event is
always an `opened`. The first release needing a second push to an open PR would
have frozen the same way, on the repo's highest-stakes automation. It now
carries the flag too.

**It is an *environment* secret, not a repo secret — that distinction is the
security control.** A repo secret is readable by any workflow that runs in the
repo, including one added on a PR branch; in a repo driven by agents that is a
live exfiltration path, not a hypothetical one (log masking is defeated by any
encoding). So the token lives in an environment named **`automation`** whose
deployment-branch rule admits only `main`, and every job that needs it declares
`environment: automation`. A job referencing it from any other ref fails
outright. To exfiltrate the token you would first have to land a malicious
workflow *on `main`* — loud, reviewable, and through the queue.

Two rules for that environment:

- **Never add required reviewers to it.** That is an approval gate, and it would
  park every unattended run waiting for a click — the exact thing this design
  exists to avoid. Branch rule only.
- **Put `NPM_TOKEN` there too.** It is the most dangerous secret the repo will
  ever hold, and `release-publish.yml` already declares the environment. Repo-
  and org-level secrets stay readable from a job with an environment, so moving
  a secret *in* narrows access without breaking anything.

> Rotating or replacing the PAT? Nothing else changes — all three workflows read
> the same name from the same environment. When it expires the workflows fail
> loudly, which is the intended failure mode: the alternative is a PR that
> silently never merges. A GitHub App is the stronger credential if this is ever
> worth hardening further — its installation token is minted per run and expires
> in an hour, it is not tied to a personal account, and (like a PAT, unlike
> `GITHUB_TOKEN`) its events do trigger CI.

### What this costs, and why the mirror is nightly

Each backlog sync is now a real PR through the real queue. On the PR itself
`ci`'s `changes` filter skips almost everything (`backlog.d/` matches neither
`code` nor `docs`, so only the always-on `lint` and `unit` jobs run), but the **merge-queue run deliberately
skips nothing** — `changes` forces `code` and `docs` true on `merge_group`,
because that is the final pre-merge gate. So a backlog sync costs roughly one
full CI run, and adds one more merge every open PR's queue run is tested on top of.

**That price is why the mirror runs on a nightly cron and nothing else.** Under
the old direct push a sync was free, so it fired on every issue event — up to
~14 a day. Through the queue that would be ~14 full CI runs and ~14 new `main`
commits landing during working hours, which is real money and real thrash for a
generated file. Once a night, off-hours, costs one of each, and the mirror was
already designed to tolerate a 24h lag (that is how label/assignee drift was
always reconciled). Need it current before then: dispatch the workflow.

If even that ever bites, the remaining lever is to retire the mirror from `main`
entirely — an orphan artifact branch, the `ci-drift-images` idiom — which costs
nothing at all and needs no ruleset change either.

### Dependency updates — no auto-merge

**A Dependabot PR merges on the owner's word, like any other PR** (owner, 2026-12-04,
#3810). A green one joins the command center's merge question and arms through
`tools/arm-batch.mjs`; majors still get a read before they are offered.

`dependabot-auto-merge.yml` used to turn auto-merge on for patch and minor bumps,
with the built-in `GITHUB_TOKEN`. It never landed a PR. A Dependabot-triggered run
reads only Dependabot secrets, so it could not use `AUTOMATION_PAT`, and the queue
never took a PR whose auto-merge `github-actions[bot]` had turned on: #3767 sat armed,
`clean` and green through a fresh build on 2026-12-04, while a PR armed by a person
(#3762) queued itself. All 13 Dependabot PRs merged up to then were queued by hand. The
three workflows above arm with `AUTOMATION_PAT`, which is why they land. The PRs the old
workflow armed stay armed until the owner says otherwise; `disarm-on-push.yml` leaves
them alone and disarms every other Dependabot PR on a rebase.

`.github/dependabot.yml` shapes the input side. Patch and minor arrive
**grouped into one PR per ecosystem per week**; majors arrive individually and
ungrouped, because a grouped major would either strand the whole group behind a
review or ride through on the group's coattails. Grouping matters more here than
in most repos: every merge is a queue entry that re-runs the full `ci` suite and
that every open PR's queue run is tested on top of, so sixteen ungrouped bumps is sixteen of
those and one grouped PR is one.

**One update that needs code turns the whole group red, every week.** A grouped PR fails as a
unit, so a package whose next minor breaks something (a 0.x API rewrite, a size ceiling) holds
back every routine bump beside it. Such a package gets an `ignore` entry with
`update-types: ["version-update:semver-minor"]` and a comment saying why: patches still arrive,
a major still opens its own PR, and the minor waits for the change that adopts it. The entries
are the owner's call (#3787: trystero, QuickJS, React, react-resizable-panels, mediabunny,
@tabler/icons and Biome). The PR that adopts the new version deletes its entry.

### Mechanics worth knowing before you automate against this

- **One branch, one open PR.** `sync-backlog.yml` force-pushes a fixed branch
  (`chore/backlog-sync`) to `main` + 1 commit, so a burst of issue activity
  updates the PR in flight instead of opening a second one. Force-pushing a
  queued PR drops it from the queue — correct, since the newer snapshot
  supersedes it.
- **Never `cancel-in-progress` on a workflow that opens a PR.** A run killed
  between "PR opened" and "auto-merge enabled" leaves a PR parked forever with
  nothing to land it.
- **Tags are not covered.** The ruleset targets `refs/heads/main`; there is no
  tag ruleset, so `release-publish.yml` pushing `v<x.y.z>` needs nothing special.
- **Auto-merge must be enabled on the repo** (Settings → General →
  *Allow auto-merge*). It is.
