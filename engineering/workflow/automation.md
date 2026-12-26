# Workflow — automation and the main ruleset

## Automation vs. the main ruleset

The `Main Merge Queue` ruleset (`refs/heads/main`) requires a pull request, the merge queue and a
green `ci`, and grants **no bypass to anyone**. So **nothing pushes `main` directly**: not you, not
an agent, not a workflow. A workflow that tries gets:

```
remote: error: GH013: Repository rule violations found for refs/heads/main.
```

That is a *settings* verdict, not a race: rebasing and retrying cannot change it. It broke every
`sync-backlog` run for weeks (#1439). Full reasoning:
`engineering/decisions/2026-08-09-automation-under-the-merge-ruleset.md`.

**The rule has no exceptions, and that is the point.** A workflow that changes the repo does what
you do: pushes a branch, opens a PR, and lets the queue land it. Three do this today
(`sync-backlog.yml`, `release.yml` and `golden-bless.yml`); they feel automatic because they also
switch **auto-merge** on, so the queue merges the PR the moment `ci` is green. Same gate, no human.
`golden-bless.yml` blesses per golden: a golden that adds, removes or resizes a page its source's
slide count does not explain is held out of the PR and named in the digest and as a yellow run
annotation, without turning the night red; a golden the check cannot vouch for is held and does
turn it red (`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`).

### The one thing that makes it possible: `AUTOMATION_PAT`

**GitHub suppresses workflow runs for events raised by the built-in `GITHUB_TOKEN`.** The
loop-breaker is absolute: a PR *opened* with the repo token never starts `ci`, and a push that
*updates* such a PR never re-starts it. The required check never appears, so the PR never merges;
it does not fail, it sits there forever.

**What was measured here is PARKING, not absence.** A bot-attributed push to `chore/backlog-sync`
produced run `33400075078`: `action_required`, `jobs.total_count == 0`, awaiting a manual "Approve
and run", for twenty consecutive nights. So a human with access could have approved any one, and an
alarm must look for a parked run, not a MISSING one.

So every step that raises an event another workflow must see (the branch push, the
`gh pr create`, and the `gh pr merge --auto` whose merge must in turn trigger
`release-publish.yml`) runs as **`secrets.AUTOMATION_PAT`**, a fine-grained PAT scoped to this repo
with **Contents: write** and **Pull requests: write**, and nothing else. Both workflows **fail
loudly** when it is missing rather than open a PR that can never land.

**Holding the PAT is not enough — `actions/checkout` will quietly take the identity back.** By
default it writes the job's `GITHUB_TOKEN` into the repository's git config as an
`http.https://github.com/.extraheader` Authorization header, and **that header overrides the
credentials embedded in a push URL**. So a step doing everything right —

```yaml
env:
  GH_TOKEN: ${{ secrets.AUTOMATION_PAT }}
run: |
  git push "https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git" HEAD:refs/heads/$BRANCH
```

— still pushes as `github-actions[bot]`, and the suppression applies in full. **Every job that
pushes with its own credentials must check out with `persist-credentials: false`.**
`test/unit/tools/workflow-push-identity.test.js` pins it, with a checked exemption for the two jobs
that push from a working tree they build in a temp directory, where the extraheader cannot reach.

**This froze the backlog mirror for three weeks behind green runs.** `gh pr create` and
`gh pr merge` go over REST with the PAT and were attributed correctly; only git operations pick up
the extraheader, so the log showed an identity SPLIT, not a failure:

```
2026-08-09  saden1               success           a fresh PR — the `opened` path
2026-08-10  saden1               success           merged; the last good mirror
2026-08-11  saden1               FAILURE           a real lint failure
2026-08-12  github-actions[bot]  action_required
…           github-actions[bot]  action_required   20 consecutive nights
```

A one-night lint failure left the PR open, so every later night took the force-push path (the
wrong identity) instead of opening a NEW PR over REST. `BACKLOG.md` on `main` froze at "167 open · 8
need triage" against a live queue of 271.

**The design's own invariant routed it onto the broken path.** "ONE branch, ONE open PR, ever" turns
the second night into a `synchronize`. `release.yml` carried the identical bug, saved only because it
cuts a fresh `release/v$V` branch each time, so its first event is always `opened`; it now carries
the flag too.

**It is an *environment* secret, not a repo secret — that distinction is the security control.**
Any workflow in the repo, even one added on a PR branch, can read a repo secret: a live
exfiltration path in an agent-driven repo (any encoding defeats log masking). So the token lives in an environment named **`automation`** whose deployment-branch rule admits only
`main`, and every job that needs it declares `environment: automation`; a job referencing it from
any other ref fails outright. Exfiltrating it needs a malicious workflow landed *on `main`*
first: loud, reviewable, through the queue.

Two rules for that environment:

- **Never add required reviewers to it.** That approval gate would park every unattended run
  waiting for a click, the exact thing this design avoids. Branch rule only.
- **Put `NPM_TOKEN` there too.** It is the most dangerous secret the repo will ever hold, and
  `release-publish.yml` already declares the environment. Repo- and org-level secrets stay readable
  from a job with an environment, so moving a secret *in* narrows access without breaking anything.

> Rotating or replacing the PAT? Nothing else changes — all three workflows read
> the same name from the same environment. When it expires the workflows fail
> loudly, which is the intended failure mode: the alternative is a PR that
> silently never merges. A GitHub App is the stronger credential if this is ever
> worth hardening further — its installation token is minted per run and expires
> in an hour, it is not tied to a personal account, and (like a PAT, unlike
> `GITHUB_TOKEN`) its events do trigger CI.

### What this costs, and why the mirror is nightly

Each backlog sync is a real PR through the real queue. On the PR, `ci`'s `changes` filter skips
almost everything (`backlog.d/` matches neither `code` nor `docs`, so only the always-on `lint` and
`unit` jobs run), but the **merge-queue run deliberately skips nothing**: `changes` forces `code`
and `docs` true on `merge_group`, the final pre-merge gate. So a sync costs roughly one full CI run
and adds one more merge every open PR's queue run is tested on top of.

**That price is why the mirror runs on a nightly cron and nothing else.** Per issue event (up to
~14 a day) it would cost ~14 full CI runs and ~14 new `main` commits in working hours; once a night,
off-hours, costs one of each, and the mirror always tolerated a 24h lag. Need it current sooner:
dispatch the workflow.

If even that bites, the remaining lever is to retire the mirror from `main` to an orphan artifact
branch, which costs nothing and needs no ruleset change (but every clone of this repository then
carries it: §CI images below is why the PR images left).

### CI images

**golden-diff's PR images live in the public Laticent/ci-images repository** (command center brief,
2026-12-18). The `golden-diff` job (`ci.yml`) shows a PR's before/after montages inline in its PR
comment, which needs a URL GitHub will serve. They used to go to this repository's orphan
`ci-drift-images` branch: 425 PR folders there made every Feybon clone carry about 5 GB.

- **Push.** golden-diff pushes `pr-<N>/<sha>/` to ci-images `main` with the kit-repos App's token
  (`vars.KIT_REPOS_APP_ID`, `secrets.KIT_REPOS_APP_PRIVATE_KEY`, the App `publish-kits.yml` uses),
  scoped to ci-images. The job mints the token before `npm ci` and the build, so the App's private key
  is never in a process while the PR's own code runs; later steps see only the one-hour token. Each
  push replaces that PR's older folder. A rejected push starts again from a fresh clone, never a
  merge, so it cannot bring back history the prune dropped.
- **Fallback.** A fork PR or a Dependabot PR gets no secrets, and a missing App, a failed token or
  three rejected pushes leave nothing published (a failed token also leaves a warning on the run). The
  comment then shows the table and points at the
  `golden-diff-changes` artifact, as before. The `golden-diff-changed` marker the nightly bless reads
  is unchanged, and leaves out a new PDF that nobody could open.
- **Weekly prune.** `ci-images-prune.yml` (Sundays, or on dispatch; `dry_run` prints only) drops the
  folder of every PR that is no longer open (`tools/ci-images-prune.mjs`; each one is confirmed closed
  with its own read, and one that cannot be read is kept), then squashes `main` into
  one new root commit and pushes it with a lease on the tip it cloned. A golden-diff push in between
  fails the lease, and the job starts again from a fresh clone. If the open-PR list cannot be read, it
  drops nothing.
- **What it costs.** A merged or closed PR's comment loses its inline images within a week; the
  artifact keeps them for the artifact retention period. Comments posted before the move point at
  `ci-drift-images` and lose their images when that branch is deleted. Nothing writes that branch
  now, so the branch prune lists it.

### Dependency updates

**Routine bumps never reach the owner** (owner, 2026-12-14, via the command center, picking A on all
four questions of the dependency-policy audit, https://claude.ai/artifact/KFBMwu1BAnBratVgPQgiqX). The
audit measured Oct 15 to Dec 14: 65 Dependabot PRs, 10 merged; the weekly patch-and-minor group red
37 times in 39; 17 session PRs to land bumps by hand, about 26 merge words and 7 sessions spent on it.

| Kind | When | How it lands | What reaches the owner |
|---|---|---|---|
| Security fix (patch or minor) | When the advisory lands: no schedule, no cooldown | Merges itself on green | A fix still red after 3 days, or one only a major carries |
| Patch | Monthly, `patch` group, 3-day cooldown | Merges itself on green | Nothing; one line in the monthly digest |
| Minor | Monthly, `minor` group, 7-day cooldown | Merges itself on green once the deps desk has read its release notes and added `deps:reviewed` | A minor that changes behavior: no label, listed in the digest |
| `reviewed` group (puppeteer, puppeteer-core, harfbuzzjs, esbuild, dompurify, pdf-lib, @pdf-lib/fontkit, jspdf) | Monthly | Never armed by the bot, security fixes included: exported bytes and the sanitizer stop for the owner (CLAUDE.md quality bar, HARD RULE #22) | One sign-off with dark and light renders of a demo deck |
| GitHub Actions (`actions` group, minor and patch) | Monthly | Never armed by the bot: an action bump changes CI, which the owner rules on | One merge question a month |
| Major | No PR: `ignore` `"*"` `version-update:semver-major` | The deps desk writes one breaking-change brief a quarter (Jan, Apr, Jul, Oct); each major the owner picks gets one planned PR | The quarterly pick |

**The arming.** `.github/workflows/dependabot-arm.yml` arms what
`tools/dependabot-arm.mjs` allows. The backlog nightly (`sync-backlog.yml`, job `start-dependency-armer`) starts it once a day, because its own 4-hour schedule made no run in its first 5 slots (owner, 2026-12-15); the schedule stays in case GitHub picks it up. The armer reads each open Dependabot PR's head commit (Dependabot's
`updated-dependencies` block names every dependency's group and update type), refuses anything the
table keeps for a person, and arms a head only when all its check runs finished without a failure. The
merge queue then runs the full `ci` on top of `main`. It runs apart from Dependabot's own events, with `AUTOMATION_PAT`, in the `automation` environment that holds it (a job outside it reads the secret as empty),
because the retired `dependabot-auto-merge.yml` could not: a Dependabot-triggered run reads only
Dependabot secrets, and the queue never took a PR armed with the built-in token (#3767 sat armed,
`clean` and green on 2026-12-04 while #3762, armed by a person, queued). A merge it arms is recorded
under the PAT's account; the owner chose that knowingly. It arms only the head it judged
(`--match-head-commit`), and each head at most once, leaving a marker comment: a head it armed that has
auto-merge off again was stopped (the owner's `stop` or `hold`) or is in the queue, and it is never
re-armed. `disarm-on-push.yml` still disarms a Dependabot PR when its head moves; the new head is judged
afresh. A `deps:reviewed` label counts only if it was added after the head was committed, so minors
Dependabot adds after the desk's read wait for a new read. The PRs the old workflow armed stay armed
until the owner says otherwise.

**Grouping.** Every merge is a queue entry that re-runs the full `ci` suite, and every open PR's queue
run is tested on top of it: sixteen ungrouped bumps cost sixteen; one grouped PR costs one. Patch and
minor are separate groups because a grouped PR fails as a unit: one minor that needs code held every
patch beside it red for weeks. A package with both a minor and a patch pending goes into the `minor`
group, so its patch waits with it. `reviewed` is listed before them because a dependency joins the
first group it matches.

**A package whose next minor needs code** gets an `ignore` entry with
`update-types: ["version-update:semver-minor"]` and a comment saying why: patches still arrive, and the
minor waits for the change that adopts it. The entries are the owner's call (#3787: trystero, QuickJS,
React, react-resizable-panels, mediabunny, @tabler/icons and Biome). The PR that adopts the new version
deletes its entry.

**Cooldown** keeps version updates off releases younger than 3 days (patch) or 7 (minor): a pulled or
compromised release is usually caught in its first days. It lowers that supply-chain risk without
removing it, which is one reason minors wait for the desk's label. Security updates ignore cooldown.

**Changelog summaries come from Dependabot's own PR body**, which carries each package's release notes,
changelog excerpt and commits. GitHub Copilot code review was weighed and not used: GitHub's docs do not
say it fetches release notes, some lockfiles are excluded from it, and it bills about $1.50 a review to
the organization for a bot's PR.

**One thing to watch:** whether the `"*"` major `ignore` also suppresses a security update whose only
fix is a major. If it does, that fix still raises a Dependabot alert, and the security desk takes it
from the alert.

### Mechanics worth knowing before you automate against this

- **One branch, one open PR.** `sync-backlog.yml` force-pushes a fixed branch
  (`chore/backlog-sync`) to `main` + 1 commit, so a burst of issue activity updates the PR in flight
  instead of opening a second. Force-pushing a queued PR drops it from the queue, correctly: the
  newer snapshot supersedes it.
- **Never `cancel-in-progress` on a workflow that opens a PR.** A run killed between "PR opened" and
  "auto-merge enabled" leaves a PR parked forever with nothing to land it.
- **Tags are not covered.** The ruleset targets `refs/heads/main`; with no tag ruleset,
  `release-publish.yml` pushing `v<x.y.z>` needs nothing special.
- **Auto-merge must be enabled on the repo** (Settings → General → *Allow auto-merge*). It is.

## Branch prune

Sessions cannot delete remote branches, so stale ones pile up (351 on 2026-12-18: `main`, 24 with an
open PR, 104 whose PR closed unmerged, 211 that never had one, and 11 whose PR merged).
`delete_branch_on_merge` deletes a merged PR's branch, but not one that gained a commit after the merge. `branch-prune.yml` turns the rest into one
click a week (owner, 2026-12-18). The logic is `tools/branch-prune.mjs`; its tests are
`test/unit/tools/branch-prune.test.js`.

**The weekly list.** Every Monday (or on dispatch; `dry_run` writes the list to the run summary only)
the workflow opens or updates the one issue **🌿 Branches to prune**, and reopens it if it is closed.
A branch is listed when no open PR uses it (as head or as base) and it has had no commit for 14 days,
and is not on the never-prune list. A body too long for one issue lists the oldest first and says how
many wait for a later week.
Each listed branch shows its last commit date, a 12-character SHA, its PR and one class:

| Class | Means | `branch:delete` |
|---|---|---|
| **SAFE** | Nothing is lost: the tip is in `main`, `git cherry` finds every commit in `main`, every file it changed reads the same in `main` (a squash merge), or its PR closed on exactly this tip | deletes it |
| **UNIQUE WORK** | It has commits found nowhere else; the count and the newest subject are shown | only if its box is ticked |
| **REFERENCED** | Its name is in a file on `main`, or an issue or PR body or comment links into it (a raw image URL, a blob, tree, raw, commits or compare link, under any owner and repository name, so links written before the repository's rename or its move between owners still count); a plain mention breaks nothing and does not count. GitHub's phrase search is loose, so each hit is confirmed by reading the issue's text; an unreadable one counts. Searched only for branches git finds SAFE | only if its box is ticked |

**The never-prune list is read from code**, so it cannot go stale: `main`, every protected branch,
`gh-readonly-queue/*` (the merge queue), and every branch a workflow or composite action
pushes or checks out by name (`chore/backlog-sync`, `chore/golden-bless`, `ci/preview-e2e-screenshots`,
`release/*`, for example). A workflow push whose branch the scan cannot name fails the
unit test; a branch computed at run time goes in `DYNAMIC_TARGETS` with what it can be. **No name
protects a branch** (owner, 2026-12-18: the repo has `main` and PR branches): `keep/*`, `evidence/*` and
the like get a class like any other. **A long-lived branch must be written by a workflow**, or the sweep
lists it; evidence belongs on `main` as documentation or in an artifact (`communication.md` bans
per-PR evidence branches).

**The relay baton.** CI cannot tell whether a session is alive. It does not need to: a relay line always
has an open PR (`relay.md` §Relay), and a branch with an open PR is never listed.

**The delete.** Adding `branch:delete` to the issue runs the `delete` job. The label must come from a
**person** with write or admin access, on the bot's own issue; anything else fails before checkout. A
Claude session acts on GitHub as its owner's account, so the write check alone cannot tell them apart: the
job reads the issue timeline and refuses a label event with `performed_via_github_app` set. **A session
never adds the label and never edits this issue**; the ticks are approved by the person who adds the
label, as the body reads then. The app check catches cloud sessions; a local session signed in with the
owner's own token reads as a person, so the rule above, the bundle and `refs/pull/N/head` are the guard
there. Then:

1. Every listed branch is checked again from scratch. A branch that moved, gained an open PR, got younger
   than 14 days or is no longer SAFE without a tick is kept and named in the comment.
2. Every branch to delete goes into a `git bundle` (excluding `main`'s history) with a SHA manifest. The
   job unbundles it into a fresh full clone of `main` that shares no objects with the checkout, the way a
   person restores, and compares every SHA; a missing commit or a mismatch stops the job. (A blobless clone
   would fetch a missing commit from GitHub and hide the gap.)
3. The bundle, manifest and plan are uploaded as the `branch-prune-bundle` artifact, kept 90 days. A failed
   upload stops the job before any delete.
4. Each branch is deleted with `--force-with-lease=refs/heads/<name>:<sha>`, so a push in the last
   second makes that delete fail, and the work survives. The job comments every deleted branch with its full
   SHA, removes the label and closes the issue. The next weekly run reopens it with a fresh list. A run
   that fails before the comment leaves the label on: remove it and add it again to retry.

**Restore a deleted branch** by SHA (it works while GitHub keeps the commit):

```sh
gh api repos/Laticent/feybon/git/refs -f ref=refs/heads/<name> -f sha=<sha>
```

A branch that had a PR stays reachable for good through `refs/pull/<N>/head` and the PR's **Restore
branch** button. For a branch with no PR, or after GitHub collects the commit, download the run's
`branch-prune-bundle` artifact and run
`git fetch prune.bundle 'refs/heads/<name>:refs/heads/<name>' && git push origin <name>` in a clone of `main`.

**Least privilege.** `contents: write` (the delete) and `issues: write` (the issue), nothing else. The
repository is public, so reading PRs, the code search and a member's permission needs no extra scope.
Actions are pinned by SHA.
