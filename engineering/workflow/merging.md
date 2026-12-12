# Workflow — merging

## Merging

- **The owner merges a PR by saying so** (owner, 2026-12-05, #3810: "I type merge #N or merge N and
  you just merge it ... user events are me, agent events are you"; then "keep head and negation").
  An agent drives the PR to green and asks; it never merges on its own. **Scope: authored work.**
  Three machine-generated PR classes auto-merge themselves through the queue: the backlog mirror
  (`sync-backlog.yml`), the release (`release.yml`, where dispatching the workflow *is* the
  authorization) and the nightly golden bless (`golden-bless.yml`). Dependabot PRs do not: a green
  one joins the merge question and arms through arm-batch like any other PR (owner, 2026-12-04,
  #3810). See `engineering/workflow/automation.md` § Automation vs. the main ruleset.
- **The owner's words are checked where they are recorded, and GitHub enforces the rest** (owner,
  2026-12-06: "i type words not commands", then "Go ahead with option A: merges go through arm-batch,
  which checks my \"merge #N\" words, and the text-scanning merge guard is retired", event
  `50bf219e-598d-458e-af02-3405dc11921a`). **`node tools/arm-batch.mjs <N…> --arm --word <event id>`
  is the one merge path.** `--word` names the event of the owner's words in this session, once per
  event; one event can cover several PRs. **To find it, run arm-batch first without `--arm`**: the plan
  lists, per PR, the owner's events that approve it and the `afk` that holds now. A refusal names them
  too. (`list_events` on the session, `kinds: ["user"]`, shows the same ids.) The words cover this
  repository only. Before it queues a PR, arm-batch reads this session's record
  and checks the rules below against that event, using the rules as they are on `origin/main`. The
  merge gate hook, `.claude/hooks/owner-merge-gate.mjs`, applies the same rules to GitHub's own merge
  tools (`merge_pull_request`, `enable_pr_auto_merge`), matched by name, and to a Bash command only when
  it begins by running `arm-batch` or `revert.mjs` with `--arm`: it refuses a subagent's run, and a run
  with no `--word` (an old checkout's tool). Nothing else in a Bash command is read: a comment, a commit
  message or a file that mentions a merge is not one. On `main`, GitHub
  refuses a direct push for everyone and merges only through the queue, as a squash, on a green `ci`.
  `node tools/revert.mjs N --arm --word <event id>` is the one revert path, checked the same way. The
  rules:
  1. **The owner's word.** The owner approves #N by typing `merge #N` or `merge N` anywhere in a
     message in the session that runs arm-batch, normally the command center (`merge #N, #M and N`
     names several; the typo `merger` counts), or by
     picking an option that reads "merge #N" in a question the session asked. `ship #N` and
     `land #N` count the same. It does not lapse; only a later stop (below) takes it back.
     **Group words** cover the PRs of the latest merge question asked before them, bound to the
     heads it showed (owner, 2026-12-05): `merge all`, `ship them`, `merge everything`, `land them`,
     and `ship it` when that question held one PR. A card level narrows it: `merge all very high`
     (VERY HIGH only), `ship the high ones` (HIGH and VERY HIGH), `merge only high` (HIGH only), and
     `except #N` / `but #N` / `skip #N` / `except low` carves out. The verb opens the sentence (after
     "ok", "yes" or "go ahead") and only those objects follow it, so ordinary speech ("the merge risk is
     very high", "we ship them weekly") approves nothing. As the whole message, a bare reply counts
     too, when the merge question was the last thing the session asked: `all`, `very high`, `high`,
     `only high`. Only a question the owner was really shown and answered counts.
  2. **Negation and hedges.** A delay or a maybe in the same clause approves nothing (owner, 2026-12-06,
     Workflow 1.0): "maybe merge #N", "I'd merge #N", "merge #N later", "merge #N next week", "merge #N
     jk", "the bot said merge #N", and "the merge #N …" (a report, not a request). An explanation after a
     comma or dash still approves ("merge #N, it fixes the broken export"), a carve-out still approves the
     rest ("merge #3811 but not #3823"), and a stop later in the message takes back only what it names.
     A negation, a stop or a condition earlier in the same sentence ("don't merge",
     "stop the merge", "if CI is green, merge"), a condition after it ("merge #N once CI is green"),
     a question ("did you merge #N?", "why did you merge #N"), or quoted text (a code span, "double
     quotes", a `>` line) approves nothing. A picked option counts only when its label starts with
     "merge #N", and binds to the time the question was asked.
  3. **The head.** The approval binds to #N's head when the owner said it. If the head was pushed
     after that (the gate reads the push time as the head's first check suite), the merge is
     refused and the session asks once more about the new head.
  4. **Agent events never approve.** Under `afk` (item 5) the approval is still the owner's own typed
     word; a session's 🚦 card only decides which PRs that word covers. Only a turn the harness stamps `human`, a message the owner
     queued mid-turn, or the owner's own pick in a question counts. A relayed session message, a
     desk brief, a subagent report and hook output never do, and **a subagent never arms**: it reads the
     same session record as the session that started it, so the hook refuses a subagent's arm-batch or
     revert.mjs `--arm` run and its call to GitHub's merge tools (the hook's input names the subagent).
     Words typed in another session, or in a command center before a rotation, do not arm here: ask
     again in the session that arms.
  5. **`afk`: a standing "merge all very high"** (owner, 2026-12-06: "afk just means very high merge ...
     if anything requires my attention it wouldn't be very high").
     - **On:** the owner types `afk` (or "going afk", "I'm afk") as its own sentence, in the command
       center. "not afk", "afk?", a quoted or relayed `afk`, and a dialog answer start nothing.
     - **Off:** `back` ("I'm back, what merged?" counts), any stop that covers everything (in the same
       message too), or 12 hours after it was said. A new command-center session starts with it off.
     - **What it covers:** a PR whose newest comment headed `🚦 Pre-merge — #N` passes the same card
       rules as `tools/merge-eligible.mjs`: posted by the owner's account and never edited, VERY HIGH,
       picking MERGE, graded by a checker, and naming the PR's current head SHA. A card that does not
       name its head is not covered (`/confidence` shows it as stale). Never a bot's PR (Dependabot
       waits for the owner's word), and never a PR the owner stopped by name, or with "hold them"
       while it was in the merge question, until a new `merge #N`. Never a PR that changes what CLAUDE.md
       keeps for the owner: export and fonts, CI and hooks, the gate and the merge tools, the rule docs,
       security code, or a visual surface (layout and plugin code, any CSS, themes included, images, fonts
       and the package files; owner, 2026-12-06: "Hold them for me") (`AFK_NEVER` in the gate; each is also on `tools/merge-eligible.mjs`'s
       never-merge list). Those come to the owner in the merge question as before.
     - **How it merges:** only through `node tools/arm-batch.mjs <N…> --arm --word <the afk event id>`
       (or GitHub's auto-merge tool, which the hook checks the same way), so the queue still builds every
       PR. Only a PR opened by the owner's account is covered, as in `tools/merge-eligible.mjs`.
       Arm-batch's refusal names every PR afk does not cover, so the command center re-runs it without
       them.
  6. **`revert #N`** (owner, 2026-12-06): a plain command ("revert #N", "please revert #N", "revert
     #N, the export broke") lets `node tools/revert.mjs N --arm --word <event id>` run, the event being those words; a hedged or reported one ("revert
     #N was a mistake", "the revert #N …") does not. The tool reverts #N's squash commit on
     `origin/main` in a temporary worktree, pushes `revert/pr-N` from the repository root, opens "Revert
     #N: …", and arms it only when its head is one commit whose tree is exactly that revert. A branch or
     PR left by an earlier run is reused on the same check. A revert that conflicts, or a PR that was not
     squash-merged, stops with one line for the command center to pass to whoever fixes #N; that fix
     merges on the owner's word. `merge #N` never approves a revert, and `revert #N` never approves a
     merge. GitHub's own revert button still works.
  7. **Stops.** A later stop takes an approval back (owner, 2026-12-05: "i want to be able to say
     don't merge or stop the merge"):
     - naming PRs: `don't merge #N`, `stop #N`, `hold #N`, `cancel #N`, `not #N yet`;
     - everything before it: a message that opens with a stop and approves nothing (`stop`, `hold`,
       `wait`, `no`, `not yet`, `hang on`, `cancel that`, `scratch that`, `nvm`), or one that says
       all (`stop the merge`, `hold everything`, `stop all merges`, `don't merge anything`), with
       `except #N` keeping that PR. "don't" stops unless a speech verb follows it ("don't come to me
       with this again", "i don't know", "don't need to"; owner via the command center, 2026-12-12),
       so a missing word errs toward stopping;
     - the latest merge question's PRs: `don't merge them`, `hold all of them` (with no question,
       everything).
     An answer to a question is the owner's answer to that question only (owner, 2026-12-12, event
     `50f93592`: "the goal is to stop only the prs i say hold. everything else have their own answer").
     Only a merge pick merges: any other answer to a merge question (one that offers a `merge #N`
     option or asks "Merge #N…?", not one that only mentions a merge), "None yet" and "later"
     included, holds that question's PRs (owner, 2026-12-12, event `b1334f9d`: "Yes, any non-merge
     answer holds"). A pick (an answer piece that is exactly an option's label) approves the PR its
     label leads with, and the title after it is never read as a hold or a hedge; typed "merge #N …"
     is read as typed, so "merge #N once CI is green" approves nothing, and typed text beside a pick
     that sets a condition, hedges or defers ("…, after CI", "…, after #M", "…, jk"), or holds
     without naming another PR ("…, not yet"), voids the pick and holds the question's PRs. An answer never holds a PR it approves
     ("merge #N, hold #M" holds only #M). On any question, an answer that
     says hold anywhere ("Hold for iPhone check", "Not now", "Yes, hold", "…, so not
     yet"), defers ("Need to see them first", "let me check", "after I look"), or says "no" / "don't" to a question that asks for a merge in any words ("Merge it?", "Good
     to go?", "Ready to land?"), stops the `#N` PRs its question names
     (in its text, header or option labels) and any it names itself, less any it keeps ("hold, but
     merge #N"). So it never takes back a `merge #N` given for another PR in the same round or before
     it. It stops every PR when what it holds is all of them ("hold everything", "stop all merges",
     "pause the rest", "no more merges", with `except #N` keeping that PR) or when the question names
     no PR; "don't merge them" also reaches the latest merge question's PRs, as typed. Any other
     answer ("i don't understand", "No, drop it" to a question that is not about a merge) stops only a
     PR it names next to a stop ("skip #N"). An answer that stops every PR ends `afk`; one that stops
     some PRs keeps `afk` on and holds those PRs. A typed stop is unchanged. A new
     `merge #N` after a stop approves again.
     The gate refuses a merge the owner stopped, but a PR already armed merges without asking it, so
     the command center runs `node tools/stop-merges.mjs <N…>` in the same turn (owner, 2026-12-06,
     Workflow 1.0). It asks GitHub to take a queued PR out of the queue with `dequeuePullRequest`, turns
     auto-merge off, and converts the PR to a draft as a backup (owner, 2026-12-07, option A on #3868).
     GitHub clears `auto_merge` once it queues a PR, so a bare disarm missed every PR waiting behind the
     build slots (red team, 2026-12-06), and a draft alone does not dequeue: the live test drafted #3899
     7 s after it was queued, and the queue landed it 23 min later. The dequeue is GraphQL, which cloud
     sessions cannot reach, so there the tool hands it to the Stop merges workflow
     (`.github/workflows/stop-merges.yml`); the PR stays queued until that run ends. Proven live on
     #3931 (2026-12-07, run 47744952894): the workflow's token dequeued a PR whose queue build had
     started, 9 s after the stop was asked for, and the PR queued ahead of it kept its build. The
     cloud-session hand-off (`workflow_dispatch`) runs only once the workflow is on main: UNVERIFIED
     until its first stop. If a PR still lands, `revert #N` undoes it. On the owner's
     next merge word, the command center runs `npm run pr:ready -- <N>` for each PR the stop drafted that
     the word covers. A stop does not pause the nightly golden bless (owner, 2026-12-06, on #3867: "No,
     keep it running"), nor the bot PRs that arm themselves (the backlog mirror, the release PR): stop
     those by number.
     A stop reaches only the session it is typed in; a merge that already landed is undone only by a
     revert.

  **What this does not stop, said plainly.** Every session acts through the owner's GitHub account,
  so GitHub cannot tell the owner from an agent. A session that writes its own call to the merge queue
  instead of running arm-batch breaks this rule and nothing on its machine stops it, as with a merge
  hidden in a script before. The queue still holds it to a green `ci`. The checks catch honest mistakes,
  not a hostile agent: one that repoints its local `origin/main` ref or writes a row into its own
  record defeats them too (red team, 2026-12-05). The owner can always merge, or revert a bad merge,
  from GitHub itself. **The word rules that run are the ones on `origin/main`**: the hook entry and
  arm-batch both load them from there, so an edited working-tree copy of the rules never decides.
  The arm-batch code that calls them is the working tree's, so the command center arms from a synced
  `main`. A checkout from before the word check still runs the hook on Bash, and the hook refuses its
  old `arm-batch … --arm` with no `--word` (a rollout guard, deleted once no open branch predates it).
  Both fail closed: an unreadable record, event or GitHub read, or a crash, refuses.
- **Below VERY HIGH, ask once.** The command center merges a PR with a VERY HIGH card on the owner's
  word. For a lower card it asks one question: merge it below VERY HIGH, or raise it first? It offers
  "raise" only when the card's ceiling says an agent can raise it and the raise loop has rounds left;
  when only the owner or a device can (`ceiling who: owner` or `device: …`), the choice is merge or
  hold, asked once, and a device check stays on the devices desk's list as UNVERIFIED (owner,
  2026-12-06, Workflow 1.0: "raise or merge" was asked again and again about PRs no agent could
  raise). The owner's answer is final, and their steering is followed.
- **One merge dialog per check-in, at most every 3 hours** (owner, 2026-12-06, Workflow 1.0; a Monte
  Carlo on 30 days of real PRs, on the Workflow 1.0 plan page and not in this repository, estimated
  24 taps a day falling to 15, with the 90th-percentile wait still under today's). A `card ready` line does not open a dialog by itself: the command center asks
  at a check-in when 3 hours have passed since its last merge dialog, or sooner when 5 PRs are ready
  or one has waited 4 hours. After the owner answers, it runs `node tools/merge-question.mjs
  --answered <every PR the dialog asked about, "None yet" ones included>`; a dialog lost to a restart is asked again at the next check-in.
- **A worker never asks to merge in its own chat** (owner's decision, 2026-11-29). Once the PR is
  green, `queue:precheck` passes and the card is graded, the session posts its 🚦 card on the PR and
  sends the command center one line, `card ready #N <sha>` (`engineering/workflow/communication.md`
  §Status). The command center is the one place a merge is asked; `tools/merge-question.mjs` builds
  the question, one option per PR reading "merge #N …".
- **A merge desk feeds the command center; it never asks.** While a `desk:merge` session is live, it
  orders the ready PRs (`npm run merge:order`) and sends the command center the order. For the PRs
  the owner approved, the command center runs **`node tools/arm-batch.mjs <N…> --arm --word <event id>`**, never one
  arm per PR in answer order. Arm-batch reads GitHub fresh and orders the batch: PRs that share no
  file arm together, and of two that share a file (or one that `waits on:` the other in its living
  comment) the second is held until the first lands, so the queue never ejects one for the other
  (owner, 2026-12-01, event `112a5d59-2c12-4678-81a8-947babd98c14`). Only a PR that can land counts
  as ahead: one in the merge queue, or one armed that GitHub can queue (no conflict, no failed `ci`
  on its head, at most a check still running, or a green build in its first 10 minutes while
  `ci-clear-stale` re-runs the head's stale failures). An armed PR that cannot land holds nothing
  back; arm-batch lists it under "armed but blocked", with the reason (command center, 2026-12-04:
  Dependabot #3767, armed and blocked for two days, held #3806, #3787 and #3791 over
  `package-lock.json`). A held PR arms on a later run, after its `#N merged` line or at the
  check-in; if it then conflicts with `main`, its session merges `main` in (HARD RULE #16). After
  each merge lands the command center tells that PR's session `#N merged at <sha>`, and the session
  posts its 📋 standup and 🎯 brief.
- **A merge question quotes the overlap order.** Before building one, run `npm run conflicts`
  (about 1 s warm) and list the PRs in its `Merge order` (the order arm-batch arms them in): independent PRs first, then each
  cluster of PRs that share files, smaller first, so each conflict is met once. Shared files are a
  lead, not a conflict: within a cluster, `npm run merge:order` checks the real one.
- **Stale "head not built" failures clear themselves.** `.github/workflows/ci-stale-sweep.yml` runs
  hourly: on every open PR whose head already has a green `ci`, it re-runs the failed ci.yml runs that
  built nothing, and they pass (owner, 2026-12-05, #3810: "automated and doesn't involve me"). A real
  failure is never touched (`tools/ci-stale-sweep.mjs`).
- **arm-batch checks before and after it arms.** Before, it re-reads each head and when it was pushed
  (the later of its first check suite and the PR's last force-push): a head that moved, or one pushed
  in the two minutes before the run (after the gate may have checked the owner's word on the head
  before it), is not armed. After, a head that moved is disarmed, and drafted when it is already
  queued. Either way it is reported, so the command center asks about that head (red team,
  2026-12-06: disarm-on-push acts only on a PR already armed when the push lands).
- **A push disarms.** A new push to an armed PR turns GitHub's auto-merge off
  (`.github/workflows/disarm-on-push.yml`), so the PR merges again only after the owner's word on
  the new head.
- PRs merge into `main` via **squash-and-merge by default** — across many
  parallel AI sessions a single PR can carry 20+ noisy commits, and squashing
  keeps `main` one reviewable, revertable commit per PR. Use rebase-and-merge
  only for a deliberately curated, atomic commit series (each commit
  independently meaningful). Never a merge commit. (This is the *merge* method.
  It has nothing to do with rebasing: a PR need not be rebased on `main` to merge
  — see §Keeping an open PR mergeable.)
- **Land a large migration as *one* squash, not N separately-merged commits.**
  Every separate merge to `main` is a drift event for *every* open PR in the repo
  — N merges in quick succession is N chances for a committed generated file to
  conflict with every open PR. One squash (or a tight curated series behind a single
  merge) is one drift event. See
  `engineering/decisions/2026-06-14-drift-watch-rebase-thrash.md`.
- **Merge queue (live since 2026-06-30).** Authorization stays human (above); the
  queue automates only what happens *after* you approve: you review → approve →
  **enable auto-merge** → the queue builds your PR on top of current `main` (plus
  any PRs ahead), re-runs the required `ci` check on that combined state, and
  merges only if green. A PR does **not** need to be up to date to enter it. The
  settings and the behavior in one place: §Merge queue — the facts, below.
- **`auto_merge.merge_method` is NOT the method that will land, and on this repo it
  reads `merge` on essentially every PR.** That field is what was *requested*; when a
  merge queue governs the branch, the **queue's own merge method decides**, and
  GitHub's merge-queue settings expose it as exactly that — *"Merge method: select
  which method to use when merging queued pull requests"*. `gh` says so at the time:
  *"The merge strategy for main is set by the merge queue."*

  So a stored `"merge"` is a stale label, not a pending violation of § Merging's
  *"never a merge commit"*. **The repo's history settles it — but only the history the
  queue governs.** Count from the day the queue went live:

  ```console
  $ git rev-list --count --merges --since=2026-06-30 origin/main
  0
  ```

  Zero, including PR #1613, whose `auto_merge.merge_method` has read `"merge"` for
  weeks. Every PR since the queue lands as a squash.

  **Do not drop the `--since`.** Unscoped, that command answers `33`, and a reader who
  runs it concludes the passage is wrong. The 33 are real and they are all pre-queue,
  2026-05-12 to 2026-05-27 under the old SlideWright org, ending at `440cf0ec`: **28 are
  `Merge pull request` commits — PRs #1–#30 less #10 and #11, which never landed as merge
  commits — and 5 are `main` merged INTO a feature branch** back when that was how a branch caught up. They say nothing about what
  `auto_merge.merge_method` does today.

  **And check your clone's depth before you trust either number.** A shallow clone —
  what the cloud sandbox provisions — truncates history, so the unscoped count answers
  `0` there for a reason that has nothing to do with the merge queue. `git rev-parse
  --is-shallow-repository` says which you have; `git fetch --unshallow origin main`
  makes the counts mean something.

  **Read it, but do not act on it alone.** After anything arms auto-merge:

  ```console
  $ curl -sS -H "Authorization: Bearer $GITHUB_TOKEN" \
      https://api.github.com/repos/Laticent/lattice/pulls/<N> \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['auto_merge'])"
  ```

  On a queue-governed branch (`main`), `"merge"` here is expected and harmless — do
  **not** disable auto-merge over it. **It can also read `null` while the PR is
  queued** (seen on #3410, #3414 and #3412 on 2026-11-22, each armed and confirmed
  by `enable_pr_auto_merge`). So `null` is not evidence that nothing is queued. To
  see the queue, list its branches: `git ls-remote origin
  'refs/heads/gh-readonly-queue/*'` shows one `gh-readonly-queue/main/pr-<N>-<sha>`
  per entry the queue has started (building, or built and waiting to merge). An armed
  PR with a green `ci` and no branch has not started yet: the queue builds at most
  `max_entries_to_build` (3) at once. **On a branch the queue does NOT govern, this
  field IS what lands**, and it defaults to the repository default, which is `merge`
  because this repo allows all three methods. That is the case worth checking.

  **A narrower claim is unresolved.** #1912 reports that `enable_pr_auto_merge`
  *ignores* a passed `mergeMethod` — `SQUASH` in, `(method: MERGE)` back. The
  observable evidence here cannot separate "the argument was ignored" from "the queue
  governs, so the argument is moot", and the zero-merge-commit history is consistent
  with the second. Pass the method explicitly anyway; it costs one argument.

  **Do NOT route around any of this by merging directly.** `merge_pull_request` does
  honor `squash`, which makes it tempting — and it skips the queue's rebase-and-retest
  against a `main` the PR has never seen, the protection added after #1535/#1547. On
  #1870 that mattered: `main` moved nine times during the PR, twice touching files it
  depended on.

- **An ejection CLEARS auto-merge, and nothing tells you** (observed on #1535, #1547).
  The queue tests your
  PR on a `main` it has never seen, so a PR that was green on its own head can
  still go red there and be ejected. Going green again is **not** enough — the
  ejection turned auto-merge *off*, so the PR then sits green, approved, and
  un-queued indefinitely with no notification saying "nobody is going to merge
  you." After any ejection: fix the cause, push, and **re-arm auto-merge**, then
  confirm it actually re-entered by looking for a fresh
  `gh-readonly-queue/main/pr-<N>-*` workflow run. A green check is evidence the
  PR *can* merge, never that it *is* queued.
- **What ejects a green PR is usually a COMMITTED GENERATED FILE, not a code
  conflict.** `build:check` byte-diffs every generated artifact, and any artifact
  generated from *all* of something (the decision index, `dist/`) is stale the
  moment another PR touching the same input merges ahead of you —
  which is exactly the state the queue constructs. That is why HARD RULE #16 says
  resolve those mechanically and force-with-lease silently, and why a generated
  file's freshness check should assert only what one PR can be responsible for.
  The decision index was refitted that way in #1547
  (`engineering/decisions/2026-08-10-decisions-index-merge-queue-race.md`); `CHANGELOG.md`
  was taken out of the shared-region business entirely in #1593
  (`engineering/decisions/2026-08-11-changelog-fragments.md`); the rest of the build was swept
  in #1594, which found five more aggregates and removed them
  (`engineering/decisions/2026-08-11-generated-artifact-sweep.md` — its §1 has the method:
  replay the merge, don't read the code). Ask the same question of the next
  committed artifact that joins the build.
- **Bind a closing keyword to *every* issue the PR resolves.** GitHub
  auto-closes only the issues whose number carries its own keyword, so
  `Closes #1, #2, #3` closes **only #1** and silently leaves the rest open.
  Write `Closes #1, closes #2, closes #3` (one keyword per number) or one per
  line. Two workflows enforce this: `pr-closing-keywords.yml` fails the PR when
  it sees a bare comma-list after a keyword, and `pr-autoclose-issues.yml`
  re-parses the body on merge and closes the whole list as a backstop. Don't
  hand-close the stragglers after the fact — fix the keywords.
- **Reconcile each closing issue with what shipped — before the merge.** A
  card's title/body is the upstream *request*; implementation routinely narrows,
  shifts, or splits it. The merge auto-closes the issue and **freezes its text as
  the permanent record**, so before you merge, make the card read true: tighten a
  now-misleading title, strike scope that was dropped or split out, and note
  anything deferred. If the PR body is the fuller account, a one-line pointer
  (`superseded by the PR — see #N`) is enough; the card need not restate the PR.
  The bar is **no closed card describes work that didn't happen.** This is the
  issue-side analog of keeping the PR title/body honest (HARD RULE #13) — and
  nothing automates it, so it's on the agent driving the merge.
- **Post-merge teardown.** Once the merge is confirmed:
  1. `git fetch origin`
  2. `git reset --hard origin/main` (or cut the next branch straight from
     `origin/main`).
  3. Delete the remote branch (usually automatic on merge); remove the worktree if
     one was used.
  4. Post-merge standup.
  There is no background drift watch to stop first — it's retired (see `engineering/workflow/open-pr.md` §"Keeping
  an open PR mergeable"), which is what made the old teardown a strict,
  one-at-a-time sequence (a background poller racing a foreground `reset` for a
  ref lock). Distinguish drift cases: "`main` moved under an OPEN PR" needs nothing
  unless it conflicts (the queue handles it); "my PR just merged, `main` moved" is expected — just sync, it
  is not a rebase trigger (it's the local-`main` divergence below).
- After a squash-merge, your **local `main` has diverged** from the squashed
  `origin/main` (it still carries the pre-squash commits). Don't rebase onto it
  or branch from it — `git fetch origin && git reset --hard origin/main`, or cut
  the next branch straight from `origin/main`. The Stop hook's "N unverified
  commits / rewrite history" nag is exactly this divergence surfacing
  (`origin/main..HEAD` enumerating the stale local commits); the fix is to
  **sync local `main`**, never to force-push or rewrite shared history. GitHub
  is the verification source of truth — squash merges are committed by GitHub
  (`noreply@github.com`) and show **Verified** there regardless of the local
  `%G?` check.

### Merge queue — the facts

Read this instead of working the queue out again. Every claim here was checked
against the live ruleset and GitHub's docs on 2026-09-28.

**The ruleset** is `Main Merge Queue` (id `18317422`, `refs/heads/main`, no bypass
for anyone). Read it live — the values below can drift from the repo settings:

```bash
curl -sS -H "Authorization: Bearer $GITHUB_TOKEN" \
  https://api.github.com/repos/Laticent/lattice/rulesets/18317422 \
  | python3 -c "import json,sys; [print(r['type'], r.get('parameters','')) for r in json.load(sys.stdin)['rules']]"
```

| Setting | Value when read on 2026-09-28 — re-read live | What it means for you |
|---|---|---|
| `merge_method` | `SQUASH` | Every queued PR lands as one squash commit, whatever `auto_merge.merge_method` says |
| `grouping_strategy` | `ALLGREEN` | A group merges only if every PR in it is green; a red one is removed and the rest re-tested |
| `max_entries_to_build` ("Build concurrency") | 3 (lowered from 5 by the owner 2026-11-21, read from the settings page; `engineering/decisions/2026-11-21-ci-load-plan.md` D4) | Up to three queue entries run CI at once, each on top of the ones ahead. At about 15 jobs each that is about 45 of the Team plan's 60 Linux slots, which leaves room for PR pushes; when one entry fails, at most two behind it are thrown away and re-tested |
| `min_entries_to_merge` / `max_entries_to_merge` ("Minimum / Maximum group size") | 1 / 3 (read 2026-11-21) | A group merges one to three PRs together |
| `min_entries_to_merge_wait_minutes` | 5 | The queue waits up to 5 minutes to fill a group |
| `check_response_timeout_minutes` | 120 (raised from 60 by the owner 2026-10-29, after runner contention pushed queue runs past 60 minutes and ejected PRs that had only been waiting; `engineering/decisions/2026-10-30-ci-pipeline-stages.md`) | A `ci` run that has not reported in 120 minutes fails the entry |
| Required check | `ci` (the aggregate job in `ci.yml`) | The only check the queue waits on — CodeQL is not in it |
| `strict_required_status_checks_policy` | `false` (turned off by the owner 2026-10-06; it was `true` when read on 2026-09-28) | "Require branches to be up to date". Even when it was on, it did **not** stop a behind PR entering the queue: 12 of the last 15 queue entries up to 2026-09-28 were behind `main` (by 1–8 commits) and 11 merged green. It only made GitHub label behind PRs "out-of-date". The queue tests every PR against current `main`, so the setting added nothing. **Ignore an "out-of-date" label if it ever comes back** |

**What the queue does.** It creates a temporary `gh-readonly-queue/main/pr-<N>-*`
branch holding current `main`, every non-failing PR ahead of yours, and your PR.
`ci.yml` runs on it through the `merge_group` event with every tier forced on. If
it passes, that exact tree becomes `main`.

**What that means for an open PR:**

- **A PR does not need to be up to date to enter the queue** ([GitHub docs: Managing
  a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)).
  Do not rebase to make it current (HARD RULE #16).
- **Another PR merging does not turn yours red.** Your PR's own `ci` result stays
  what it was. If the PR page shows red after a merge, it is either a real conflict
  (`mergeable_state: dirty` — rebase) or a check that is not `ci`.
- **A Claude Code hook warns before a needless catch-up.**
  `.claude/hooks/warn-needless-catchup.sh` fires before an agent's
  `git rebase|merge|pull … main` when the branch merges cleanly with `main`. It only
  warns. A rebase is still right on a real conflict, when you need a specific commit
  from `main` (name it in the commit message), or after a queue ejection. GitHub's
  "Update branch" costs the same CI run.
- **Drafting does not stop a merge-group run already in flight.** On 2026-11-21
  #3386 was converted to draft while its queue run was running; that run held the
  branch locked, so the fix could not be pushed, and it merged the old head anyway
  (#3409 restores it). Its session reported disabling auto-merge too (#3409), but
  GitHub's event log for #3386 records no auto-merge or dequeue event before the merge,
  so whether that took effect is unknown. #3899 confirmed it on 2026-12-07: drafted
  7 s after it was queued, it landed 23 min later. **Removing the PR from the queue
  does stop an in-flight run**: on 2026-12-07 `dequeuePullRequest` took #3931 out while
  its merge group was building, and its queue branch was deleted (run 47744952894).
  Stop a queued PR with `node tools/stop-merges.mjs <N>`, never with a draft.
- **Direct merges are refused.** `merge_pull_request` returns 405 "Changes must be
  made through the merge queue". After the owner's typed approval and the head
  check, arm the queue with `node tools/arm-batch.mjs <N…> --arm --word <event id>` (squash) instead.
- **The queue cannot fix a real conflict.** A textual conflict, most often a
  committed generated file (a gallery PDF, a showcase WebP, a bundle, a golden),
  keeps the PR out of the queue or ejects it. That is the one case that needs a
  rebase. Most of those files are now off the conflict path: pull requests no longer commit
  PDFs, the indexes are not committed, and the route budget takes a per-PR file. Committed
  generated JS under `lib/` is the one class left, deferred by the owner. The per-file list
  is `engineering/decisions/2026-10-06-conflict-reduction.md` §5.
- **An ejection clears auto-merge.** Re-arm it after the fix (§Merging, above).
- **`golden-diff` and `studio-smoke` run only on `pull_request`, never in the
  queue.** On a behind PR their before/after images compare against the base of
  your last push, so they can be a few merges old. `ci` still gates correctness.
  (`studio-smoke` did run in the queue, unread, until 2026-10-29: the queue forces
  the `docs` tier on, and its `if` did not check the event.)
- **`unit (node 24)` runs only in the queue, and only when a group changes a dependency or
  CI path** (any `package.json` or `package-lock.json`, `.nvmrc`, `.github/**`; since
  2026-11-29, the owner's option 2 on #3656). A pull request runs `unit (node 22)` alone. In 999
  PR runs and 100 queue runs the node 24 leg caught nothing node 22 did not. A node-24-only break
  in code that changes no dependency can land on `main`; `unit-node24-nightly.yml` runs the full
  suite on 24 each night and its red run goes to the deps/nightly desk. The per-job evidence is
  `engineering/decisions/2026-10-29-ci-job-tiers.md`.
- **`integration` (the render slice) runs only in the queue** since 2026-11-21 (the
  owner's D2, `engineering/decisions/2026-11-21-ci-load-plan.md`). It was 40% of PR job-minutes, and
  the queue already ran it in full. **So before the merge ask, a PR that touches the
  `code` paths runs the slice locally**, with the venue conformance ratchet, the tier's fifth
  leg (`integration-venue`): `npm run evidence` lists both as "the PR render slice", and `engineering/workflow/pre-merge-card.md` §The raise
  loop runs every `local` row. Skip it and a render break
  first shows as a queue ejection, which re-tests every entry behind it. In the queue
  the `ci` gate fails a run whose `integration` was skipped, so the tier cannot drop
  out of the one place it still runs.
