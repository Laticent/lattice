---
status: in-progress
summary: >
  A warm harness for the macOS and Windows platform suites. A dispatch of platform-suites.yml with `harness=<PR>` gets one
  runner that installs and builds once, then takes `/harness` commands from that pull request's comments (a registry suite,
  a bash block, a re-run), syncs each new push with an incremental rebuild, and replies with the result. It removes the
  ~17 minutes of queue wait and setup an iOS dispatch pays per round. Only the dispatching login's comments run; the token
  is kept out of a job's environment and out of every reply (a hostile job could still reach it; see §Threat model). It is a mode of the existing workflow, not a new one, so a branch can prove it before it merges.
builds-on:
  - 2026-10-18-platform-suites.md
  - 2026-11-04-ci-flake-audit.md
---

# A warm harness for the platform suites (2026-11-17)

## Why

Iterating on an iOS or Windows problem meant one `workflow_dispatch` per attempt. Each dispatch paid its whole setup again
before the first test. Run 44138306176 (PR #3288, one iPhone suite, today) is typical:

| Step | Time |
|---|---|
| `plan` + `docs-site` (Linux) | 5 m 05 s |
| waiting for a macOS runner | 7 m 50 s |
| checkout, `npm ci`, `npm run build` on the Mac | 4 m 00 s |
| **before the first test** | **17 m 02 s** |
| the suite | 12 m 58 s |

The same commit went through that twice in a day (runs 44119244333 and 44138306176). The owner asked for "a harness we
build once and submit jobs to" (2026-11-17), and chose this design and the PR thread as its mailbox in one round.

## The decision (owner, 2026-11-17)

- **A mode of `platform-suites.yml`, not a new workflow.** A `workflow_dispatch` workflow can only be dispatched once its
  file is on the default branch, so a new file could not be proven on the branch that adds it. With `harness` set, `plan` is
  skipped (and with it `docs-site`, `run` and `alert`) and the `harness` job runs alone.
- **The mailbox is the pull request thread.** Commands are PR comments that start with `/harness`; replies are PR comments
  marked `<!-- feybon-harness -->`. The session that subscribed to the PR may receive the replies as events. Whether a
  bot's comment reaches it that way is checked on first use and recorded below.
- **Pushing is the common trigger.** Before each job the harness fetches the branch (an explicit `refs/heads/` refspec, so a
  tag of the same name cannot shadow it) and rebuilds from the commit it last built, not the one it last checked out, so a
  failed or `--no-build` round is rebuilt on the next job. `rebuildFor` skips the rebuild only when every changed path is
  one no build reads: the iOS probes under `docs/scripts/ios-safari/` (run.sh loads them from source), `followups.d/` and
  `changelog.d/`. Anything else rebuilds `dist/` and the docs site, because nearly everything feeds one: `.md` feeds the site
  and the layout docs, `docs/scripts/*.mjs` run inside `build:e2e`, the baseline decks feed the portal. A lockfile
  reinstalls (the docs lockfile reinstalls the docs only). With `watch` on (the default), a new commit re-runs the last job
  without a comment, once per commit. The registry is re-read after each sync, so a suite a push adds can run.
- **Up to three on macOS, one on Windows (owner, 2027-01-01: "we should make 3 the norm", command center event `b85f89e6-7d70-808e-aec1-6d7dd7cb9c01`).** This replaces the one-at-a-time rule below for macOS.
  A `harness_lane` input (1, 2 or 3; 1 when left out) is added to the group name on macOS. Each harness has its own Mac
  (3 cores, 7 GB) and still runs one job at a time on it. The Team plan allows 5 macOS jobs at once
  ([GitHub's limits](https://docs.github.com/en/actions/reference/limits)), so three leaves two for the desktop build and the
  platform suites. Three things follow:
  - *One harness per pull request and OS.* Two would both run every `/harness` comment, so the workflow's own
    `concurrency` group holds a second dispatch for the same PR and OS until the first ends, on any lane. It cannot match
    a run dispatched from a branch without this change. And a held run joins its lane's queue when it is let go, where it would
    replace another PR's waiting run. So the command center never dispatches a PR's second run for an OS until the first has ended.
  - *Dispatch from `main`.* GitHub runs the dispatched ref's copy of the workflow, so a branch cut before lanes has no
    lane input. A run from `main` with `harness=<PR>` looks up the PR's branch and checks that out, so every open PR gets the
    lanes with its head unchanged. §Threat model guard 5 says what contains it. A dispatch from the PR's own branch still works.
  - *Lane 1 keeps the old group name*, `platform-harness-macos-26`, so it takes turns with a run dispatched from an older branch.
  - *The comment poll went from 15 to 30 seconds.* `GITHUB_TOKEN` gets
    [1,000 requests an hour per repository](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
    on a Team plan. Four harnesses polling every 15 s could use about 960 and starve the other workflows, and a harness ends after five
    failed polls in a row. At 30 s polling uses about 480 (a branch from before this change still polls every 15 s), and a command waits up to 15 s longer to start.
- **One at a time per OS, bounded (2026-11-21; on macOS, replaced by the three lanes above, and kept here as the reason for the old rule).** Job-level `concurrency: platform-harness-<os>` without cancel: a second dispatch for
  the same OS waits, so a harness never takes a second macOS slot from the nightly (GitHub keeps one waiting job per
  group, so a third dispatch replaces the second). Per OS since 2026-11-21 (owner): one group for both let a Windows
  harness block a macOS one, and Windows never competed for the nightly's macOS slots. Two harnesses can then serve one
  pull request, so each runs every command unless its first line names one with `--on=<os>`, and every reply starts
  with the OS that wrote it (the first real pair, runs 44925558567 and the Windows run beside it, both answered one
  command with no way to tell them apart). The 90-minute deadline counts from the job's first step; a running job is killed at it (its whole
  process group on macOS; its process tree through `taskkill /T` on Windows; a job that detaches itself escapes both
  and dies with the runner at the 105-minute timeout), and the loop ends a minute before it, leaving 15 of the job's 105 minutes for the artifact upload. It
  also stops after 15 idle minutes or on `/harness stop`. A `/harness stop` waits for the running job to end: commands
  are read between jobs.
- **A transient error does not end the session.** A failed poll, reply or fetch is logged and the loop carries on; five
  failures in a row end it with a reply.
- **`/harness sh` stays, and CodeQL's alert on it is dismissed (owner, 2026-11-21).** CodeQL flags the `bash -c` spawn
  as an uncontrolled command line (alert #1011, `js/command-line-injection`). The alert is accurate: running the
  dispatcher's bash is the feature. It was dismissed as won't-fix on the strength of §Threat model, after the red-team
  fixes there. Two alternatives were weighed and refused. Dropping `sh` would very likely clear the alert, but every
  ad-hoc check would then need a commit (the commit hook took 8 to 13 minutes per commit that session), and who can
  run code would not change: the dispatcher still controls `suite` and pushes. Gating `sh` behind a dispatch input
  would leave the alert in place, because CodeQL cannot see the input. If a later change moves the spawn line and
  CodeQL raises the alert again, dismiss it the same way and link this bullet.

## Threat model

The repository is public, and the harness executes comment text as shell. What keeps that safe:

1. **Who.** A comment runs only when its author is the person who dispatched the run (`github.triggering_actor`), it
   was posted after the harness started, and it was never edited. At start the harness asks GitHub whether that login
   can push (`GET /repos/{repo}/collaborators/{login}/permission`: admin, maintain or write), refuses to serve otherwise,
   and keeps the numeric user id from the answer. Each comment is matched by that id, not the login: a login freed by a
   rename can be registered by anyone. An edited comment (`updated_at` differs from `created_at`) never runs, because
   anyone who can edit comments (a writer, or any app or workflow token with `issues: write`) could otherwise rewrite one
   of the dispatcher's comments into a command before the poll reads it, and the poll does not read while a job runs.
   Dispatching needs write access already, so the harness grants nobody a power they did not hold: they could push the
   same commands as a commit. It does not read `author_association` per comment: the job's own token reads a private
   org member as CONTRIBUTOR, which is how the first command on a real runner (run 44163967462) was ignored.
2. **Which PR.** The run checks out the PR's own branch, and refuses a fork's PR before any of its code is on the machine. A
   dispatch from a branch other than `main` or the PR's own is refused too. At start the harness checks the repository and
   branch again, so one branch's code never reports into another's thread.
3. **No secrets, and the token kept out of a job's way.** The job is given no repository secrets. Its token
   (`contents: read`, `issues: write`, `pull-requests: write`, which commenting on a PR through the issues API needs) is a short-lived `GITHUB_TOKEN` that could edit any comment
   in the repository, including a fresh `/harness` command before the poll reads it, so it must not leak by accident. Three guards:
   the checkout uses `persist-credentials: false`, so it is not in `.git/config` (checkout's default writes it there, where
   any job could read it, as the review of this change found); `jobEnv` strips every `*TOKEN*`, `*SECRET*` and `ACTIONS_*`
   variable, and `GITHUB_ENV`/`GITHUB_PATH`/`GITHUB_OUTPUT`/`GITHUB_STATE`, so a job does not plant `NODE_OPTIONS` in the
   later upload and cache steps that hold the runtime token by following the usual variables; and `redact` removes the token, raw and in its base64 forms,
   from every reply, because a comment posted through the API bypasses the Actions log's masking. A `/harness suite` also
   refuses `PATH`, `SHELLOPTS`, `PS4` and whole families that load or run code (`BASH_*`, `NODE_*`, `NPM_*`, `GIT_*`,
   `LD_*`, `DYLD_*`, `PERL*`, `PYTHON*`, …), but that list is hygiene, not a boundary: `/harness sh` runs
   any bash the dispatcher writes.
   **These guards stop an accident, not a hostile job.** A job runs as the same OS user as the poller and the runner, so
   a job written to do harm can read the poller's environment (`ps eww`, which holds `GH_TOKEN`) and write the runner's
   `RUNNER_TEMP/_runner_file_commands/` files directly. That is why guard 1 matters: the only person who can write a job
   already has write access, which is more than this token grants, and could do the same with a commit.
4. **Its own replies never run.** A comment carrying the marker is ignored, so an echoed log cannot become a command, and a
   reply's code fence cannot be closed by the log (`tail` breaks every ```` ``` ````).
5. **A run from `main` gains nothing but the workflow file (2027-01-01).** The token has the same permissions, and there are
   still no secrets. The one thing `main` adds is its cache scope: every branch and the release workflows restore what a job
   there saves. So the job sets `cache-mode: read`, which
   [GitHub enforces on the job's token](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching):
   a job written to do harm can't save a cache either. Never remove that line while the job can be dispatched from `main`.

What it does not defend: a person with write access running something harmful, which they can do with a commit today
(with watch on, any write-access push re-runs the last job on the new code, which is the same power); the PR thread
getting noisy, which `/harness stop` and the idle stop limit; and an outsider flooding the PR with about a thousand
comments and editing them, which pushes the dispatcher's command past the poll's ten pages. That last one only delays
commands until the idle stop; locking the conversation to collaborators ends it. Replies break `@` mentions in a job's
output, so a log line cannot notify anyone.

The inversion review (2026-11-21) found three ways a reply could mislead. A refused edited command was silent, so a
change in how GitHub sets `updated_at` would look like a dead harness; the dispatcher now gets a reply saying why. A reply
named the checkout's commit even when `dist/` was built from an older one; it now names both. A `/harness sh` job that
checked out another commit or edited a tracked file left the next job running on that tree under a clean-looking commit;
the next sync now resets it and says so.

The red-team review (2026-11-21) found the edited-comment window, the login match and a variable list that missed
`SHELLOPTS`/`PS4`. All three are fixed, and each fix has a unit test that went red with the fix removed.

The review (one `checker`, 2026-11-17) found the `.git/config` token, a stale build after a failed rebuild, a rebuild rule
that skipped paths a build reads, a tag-shadowed fetch that made watch re-run back to back, an unenforced deadline, and a
loop that one transient error ended. All are fixed in the same change, and the loop was driven end to end against a fake
API and a local origin (stranger ignored, token stripped and redacted, a pinned variable refused, one re-run per push, a
failed rebuild retried, status and stop) before the first real run.

## What it does not change

- **Evidence.** A harness reply is a real run on the real OS, so it can back a card's claim, with the reply and the
  `harness-<os>` artifact linked. The nightly and the registry are unchanged; the harness runs the registry's own `run`
  command for a suite.
- **The simulator still boots once per suite run.** `docs/scripts/ios-safari/run.sh` creates a fresh device and shuts it
  down on exit, which its comments explain is what made safaridriver reliable. Keeping a device booted across jobs is a
  change to that script, measured on the harness itself before anyone adopts it. Until then a round saves the queue wait and
  the setup, not the boot.

## Open

- **First real use (measured on PR #3302).** Each figure is the difference of two timestamps GitHub recorded:
  - *Queue wait for a macOS runner:* 14m 30s for run 44849877064 (created 01:23:15, harness job started 01:37:45 on
    2026-11-21) and 42m 00s for run 44173383484 (created 20:49:42, job started 21:31:42 on 2026-11-17).
  - *Setup before the harness takes commands:* 5m 12s for run 44849877064 (job started 01:37:45, `harness ready`
    comment 01:42:57).
  - *A warm round:* a `/harness rerun` of `ios-safari-undo-iphone` took 10m 51s from the command comment (01:55:27) to
    its reply (02:06:18); the reply reports the job itself as 10m 46s. No queue wait and no setup.
  - *A push:* one that changes built code synced and rebuilt in 2m 31s (`npm run build` and the docs `build:e2e`; reply
    at 01:45:54 on run 44849877064). One that touched only `changelog.d/` synced in 0s, and watch re-ran the suite on it
    with no command (reply "… on `e849bc3`: **passed** in 10m 20s (synced in 0s: nothing to rebuild) — new commit.", 17:38:06, run 44928152244).
  - *The deadline:* run 44937679226's job started 18:50:19, and its job was replied `KILLED at the hard stop` at 20:20:28.
    A background child's heartbeat, in that run's `harness-windows-2025` artifact (id 14722439793), ends at 20:20:18,
    so `taskkill /T` ended the whole tree.
- **Do the replies reach a subscribed session as events?** Yes (PR #3396, 2026-11-21). A session subscribed to the PR (`subscribe_pr_activity`) got each
  bot reply as an `issue_comment.created` event about 3 seconds after GitHub created it: the `harness ready` comment
  (created 21:43:49, event queued 21:43:52) and the reply to `/harness status` (created 21:44:05, queued 21:44:08). The
  creation times are on the PR; the queue times are from the subscribed session's own event log. So a
  session can post a command and end its turn, and the result wakes it; it needs no polling. Its own command comments
  did not come back as events. Tested once, with one Windows harness; the event path does not depend on the runner's
  OS, since GitHub sends the event when the comment is created.
