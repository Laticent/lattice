# Workflow — merging

## Merging

- **Merging requires explicit human authorization.** An agent drives the PR to
  green and *asks* to merge — it never merges on its own, and prior approval of
  one PR is not license to merge the next. A human reviews and authorizes every
  merge. **Scope: authored work.** Three machine-generated PR classes auto-merge
  themselves through the queue — the backlog mirror (`sync-backlog.yml`), the
  release (`release.yml`, where dispatching the workflow *is* the
  authorization), and the nightly golden bless (`golden-bless.yml`). Dependabot PRs
  do not: a green one joins the merge question and arms through arm-batch like any
  other PR (owner, 2026-12-04, #3810). See
  `engineering/workflow/automation.md` § Automation vs. the main ruleset. **The safe-to-undo flow** is the
  one standing grant for authored work, and **the merge brake** holds every merge: both below.
- **A machine checks the authorization, not the model.** A `PreToolUse` hook,
  `.claude/hooks/owner-merge-gate.mjs`, runs before every `merge_pull_request` and
  `enable_pr_auto_merge` call, and before every Bash call whose input names `auto_merge`, `ccr`,
  `arm-batch … --arm`, `merge-brake`, the `merge:stop` label (any case) or either of the gate's variables,
  matched after it drops quotes and backslashes and reads `%3A` as `:`, and any command with a `%xx`
  escape (the settings entry passes the rest through, unread).
  **The gate that runs is the one on `origin/main`**: both settings entries copy it from there into a
  temporary file and run that, so a gate swapped or edited in the working tree never runs. Every read
  of main spells the ref in full, `refs/remotes/origin/main`: a pushed tag named `origin/main` would
  otherwise win over it, and arrive with an ordinary fetch (red team, 2026-12-01). **It fails
  closed**: when git cannot read the gate from `origin/main`, the copy is empty, or it crashes, the
  entry refuses with exit 2 (a Bash call that names no arm still runs, so the checkout can be fixed).
  **Sessions merge only through
  those two tools or `node tools/arm-batch.mjs <N…> --arm`**; the command center has no
  `enable_pr_auto_merge`, so arm-batch is its one way to arm. On Bash the gate parses no merge:
  - it refuses any command whose text, read without quotes or backslashes, names `auto_merge` (or a
    `/ccr/` path with a variable in it) together with a write (PUT, POST, PATCH, or a `gh api` field
    flag), whatever its PR or shape, even in a heredoc or a commit message: write such text with the
    Write or Edit tool. A disarm (`DELETE`) and a read run;
  - on exactly `node tools/arm-batch.mjs <N…> --arm`, typed as its own command (at most 8 PRs), it
    checks the owner's word for every PR named, then runs arm-batch itself, as it is on
    `origin/main`, each PR bound to its head (below), and shows its report as the refusal
    text: the typed command never runs. arm-batch run any other way (`timeout`, a node flag,
    `bash -c`) refuses `--arm`, since only the gate sets its variable.

  Any other Bash merge (`gh pr merge`, a script that calls the API itself, an endpoint spelled
  entirely through variables) is a breach of
  rule 7 that no machine catches: a shell spells a merge too many ways to parse deterministically,
  and the version that tried to read the PR out of a merge missed real ones (a `$N`, a line
  continuation, `sudo`) and blocked ordinary commands. The gate reads the
  transcript's `origin.kind`, which the harness writes: only the owner's own turns
  are `human`; relayed session messages, desk briefs, subagent reports and hook
  feedback never are. **An approval stands per PR and head** (design v4 phase 1, owner's "A",
  event `88a9ec6d`): the gate walks back to the owner's newest word about `#N`, passing over words
  about other PRs and unrelated chat, and stops at one that names `#N` without approving it ("hold
  #N", "why is #N red?"), or at a stop or hold word with no PR in it ("stop", "hold everything").
  A moved head asks again (below). A message queued mid-turn can hold a PR, never approve one. The
  approving word is either a typed turn that is, **as the whole message**:
  - `merge #N`, in any natural form (`merge 3755`, `merge #3755`, `merge 3755 3754`,
    `merge #3755, #3754`), in any session, or
  - `all` / `all but #N`, answering the NEWEST `🚦 Merge digest` the session posted, even when
    status lines follow it (owner, 2026-12-03, #3727 P4, event `3da19ec1`; it replaces
    2026-12-01's "the last thing the session said"). Each PR stays bound to the head its row
    showed. A question the session asked after the digest's rows (a line ending in `?`, or a
    question dialog), or an ask in the digest's own message before its marker, voids `all`, since
    `all` may answer that question. So do a session line naming the PR, an owner message about the
    PR, and an owner statement the gate reads as a hold. A warning (red, failed, broke, hold, revert,
    conflict, flaky…), in a session line after the digest or in a note inside the digest's own
    message, holds every PR, since a warning can name a PR by branch or title. A held row
    (`#N — head <sha> — CI red` under "Held:") speaks only for its own PR, and a warning inside an
    offered row's own title is not read (owner's A, event `ec0be802`). The marker is a line of its own, in a fenced block or not, and the
    digest lists the PR as a row `#N — head <sha> …`. A row is held, and offers nothing, only when one of
    its fields starts with `held` or `waits on` (`— held: CI red`, `(held)`, `🔴 held`, `status: held`).
    Fields split on dashes, pipes, colons, commas, semicolons and brackets. The word inside a title never
    holds it (2026-12-02: a title with "held to the tokenizer" refused `merge #3746` twice). An older digest never counts once a newer one exists;
  
  or the owner's **answer to the merge question** (a real `AskUserQuestion` call of the session; it
  counts unless the session filled in the call's `answers` input itself, the call was refused, or the
  row is a subagent's, whatever permission mode accepted the dialog; owner's decisions, 2026-11-27,
  2026-11-29, 2026-11-30 (followup 3668, "Accept it", event `3d6c444d`) and 2026-12-02). **No
  session writes it by hand: `node tools/merge-question.mjs '<json>'` builds it** from
  `[{number, head, title, level}]` and refuses to build one the gate would misread (it runs the gate's
  own parser on every option first). **It also refuses a PR whose current head the merge queue
  already ejected** (owner, 2026-11-29, #3656), and `tools/merge-eligible.mjs` denies the same head
  in the safe-to-undo flow: push a change (a merge of `main` is enough) before asking again. The
  match is the PR number in the queue ref plus time, since a queue commit does not name the PR
  head (`ejectedReason` has the reasoning). One call asks about at most 8 PRs (two per question with `merge
all 2`, four questions); ask about the oldest first. Every question ends with the neutral option **`None yet`**
  ("Leave it open for now."), so one ready PR still makes the two options `AskUserQuestion` needs;
  the gate reads `None yet`, alone or picked with anything else, as "merge nothing". The question starts with exactly `Which PRs should merge?`;
  the gate reads only that prefix and the chosen options, never the prose after it (on
  2026-11-29 "CI is green with no conflicts" in the question voided the owner's answer). A
  chosen option, matched whole, that reads `merge #N …` approves #N, and `merge all …` approves
  every `merge #N` option of that question. Approving nothing: a question without the prefix
  ("Which PRs should NOT merge?"), any other label shape (`#3442 vault`, `Approve #3442`), a
  holding or excepting word in a chosen label or its description (hold, not, keep, but, except
  …), and free text typed as "Other". A refusal names the word or shape that caused it: fix the
  question with the helper, never ask the owner the same thing twice.
- **One merge question per PR per head** (owner, 2026-11-29, after #3661 was asked twice at one
  head: "why are you asking me again? this is a workflow jank!"). A PR at a given head and card
  level is asked once. If the owner answers with something other than a pick ("can it be
  raised?"), the command center does that, and reports the outcome, success or failure, in one
  line; it never asks the same question again. The PR then waits for the owner's typed `merge #N`,
  or for the next check-in's one batched question, and only if its head or card level changed.
  `tools/merge-question.mjs` keeps a ledger in the command center's sandbox
  (`.scratch/merge-asked.json`), leaves out every PR it already asked about at the same head and
  level, and exits 1 when nothing new is left to ask.
- **A hook checks every merge question before the owner sees it** (owner, 2026-11-30, in the command
  center: "Block with a hook"). `.claude/hooks/merge-question-gate.mjs` runs on every
  `AskUserQuestion` call. In each question that starts `Which PRs should merge?`, every option must
  be `merge #N …`, `merge all …` or `None yet`, there must be a `None yet`, each `merge #N` option's
  description must show its head (`head <sha>`), and the gate's own parser must read every pick as
  meant. Two merge questions may not read the same, and a PR may sit in only one option. Any miss
  blocks the call with the reason, so the asker fixes it and the owner is asked once. Its unit test
  replays the two live voids: `hold` in a label (#3655, 2026-11-29) and `other than` in a hand-edited
  description (#3664, 2026-11-30). The question is sent exactly as the helper built it,
  in a dialog that holds only merge questions, and context goes in the command center's chat message before it, never in
  the question (`engineering/workflow/communication.md` §Merges). The hook does not yet refuse a merge
  question that shares a call: it checks only merge questions, and the gate reads approvals and heads
  only from the options picked in them.
- **Every approval is bound to one commit** (owner, 2026-11-30: "Bind to the commit"; 2026-12-02:
  "fix the merge gate", event `1bf9e9f5-8bcb-495a-b2d6-52478d15ffea` (see owner-profile), after the
  owner needed three tries to merge #3755).
  - **A head the session showed binds it.** When a digest row or the picked option showed the PR's
    head, the gate reads the PR's head on GitHub before the call runs. A moved head (other than a
    verified clean merge of `main`), or a head it cannot read, refuses: ask about the new head, once.
  - **Otherwise the card binds it.** When nothing in this session showed the head (the owner saw it on
    the command center's digest, on GitHub, or not at all), the gate reads the PR's head on GitHub
    when the call runs and checks the PR's newest 🚦 card names it (`cardBound`). The card counts as
    `tools/merge-eligible.mjs` counts one: posted by the owner's account, never edited, and here also
    posted before the owner's word, so a session cannot push, re-card and merge on an older word. It
    names the head as a whole sha, and any `head <sha>` it states must agree. The card says what was
    graded, so this is the one check: a head the card does not name refuses in one line ("the PR
    changed after the card was graded; regrade the card on <sha>"); so does a PR with no card, a card
    newer than the word, or a head or comments it cannot read. arm-batch pins that head with `--expect` and reports
    `armed at <sha>`; a direct `merge_pull_request` must pass it as `sha`, so GitHub refuses a later push.
  - A merge call without a `sha` on a head the session showed is still seconds from the read; a push
    in that window disarms an armed auto-merge (`.github/workflows/disarm-on-push.yml`).
- **"all" does not cover a PR the owner wrote about after the digest** ("hold #3442"):
  that PR is asked again. A digest's rows end at the first line that is not a row.

  Anything else is denied with the reason: "do not merge #N", "hold all", "yes" or
  "lgtm" do not parse, so a refusal or a hedge can never read as an approval. A
  subagent's merge call, and an unreadable transcript, deny too. Unlike the repo's warn-only hooks, it blocks: it
  fires only on a merge tool, and a warning does not stop one. On the owner's word it binds the merge
  to the head the owner was shown (`cardHead`, `headMoved`); in the safe-to-undo flow
  `tools/merge-eligible.mjs` checks the head against the card. The owner can always merge from GitHub itself.
- **The safe-to-undo flow** (owner's decisions, 2026-12-01: phase 1 of the fleet workflow design, "A",
  event `88a9ec6d`; then D1 A, D2 B, D3 A, event `7f7ac51f`). It replaced the old merge modes, which a
  word inside an ordinary sentence could switch off ("can you automate the changelog" did). **No word
  turns it on or off.** In the command center (a session where the owner typed `/fleet`; D3 A: no other
  session), the session's own merge call, never a subagent's, goes through on a PR that
  `tools/merge-eligible.mjs`, taken from `origin/main` and run by the gate, finds eligible:
  - **safe to undo**: every changed path, old name and new, sits under an allowed root (`lib/`,
    `tools/`, `test/`, `engineering/`, `design/`, `followups.d/`, `changelog.d/`, `.changeset/*.md`) and
    matches no never-merge pattern: the gate and its tools (the merge gate, the card, the checker, the
    lock tool, the usage reader, arm-batch), security code, export and fonts, every visual surface
    (component, base, theme and token CSS and the like), images, `package.json`. The owner kept these
    roots on 2026-12-01 (D2 B) after asking to see them; a narrower list is a later decision;
  - **graded**: the owner's own PR, a checker-graded VERY HIGH MERGE card on the current head (or a
    narrow HIGH, below);
  - **green and fresh**: green CI on a green base, not already ejected by the merge queue, no breaking
    record, no security, release or dependency label, not a bot.

  Visual PRs and the export path (`lib/export/`, `lib/cli/`, fonts) never qualify; they come to the
  owner in the merge question, with their renders. The render kernel (`lib/engine/`, `lib/core/`,
  `lib/transformers/`) and the build tools stay on the list by the owner's choice (2026-11-27, kept on
  2026-12-01, D2 B), knowing the nightly bless re-records the reference PDFs. The owner's own
  `merge #N` still merges an ineligible PR.
  - **Bound to what it checked.** The flow's merge carries the head `tools/merge-eligible.mjs` passed:
    the gate refuses the call if the PR's head moved since, and an arm passes it to arm-batch as
    `--expect`. The merge call itself must pass that head as `sha`, so GitHub refuses a push that lands
    between the gate's read and the merge (`flowUnbound`; the live run on #3753 found the gap). The flow
    never enables auto-merge, which binds no head. A check that names no head is no pass.
  - **A hold of one PR**: any word of the owner's that names #N ("hold #N", "don't merge #N, it is
    broken", "why is #N red?"), typed or queued mid-turn, or a merge question about #N answered without
    choosing it, holds #N for `APPROVAL_HOURS` (24 hours). A sentence that names no PR ("hold all")
    holds nothing: only the merge brake stops every merge.
  - **A new push turns GitHub's auto-merge off** (`.github/workflows/disarm-on-push.yml`), so an
    armed PR that gains a commit is checked again, never merged on the old check.
  - **What no machine checks:** whether `/fleet` in that session really claimed the
    `command-center` tag. A second session where the owner typed `/fleet` would merge too, through
    the same eligibility check.
- **The merge brake** (owner's decision D1 A, 2026-12-01, event `7f7ac51f`). One switch holds every
  merge: the `merge:stop` label on the brake's own issue, [#3748](https://github.com/Laticent/lattice/issues/3748)
  "Merge brake" (`tools/merge-brake.mjs`, `BRAKE_ISSUE`), or on any other issue. While it is on, the gate
  refuses every merge, the owner's own word included, and a brake it cannot read refuses too. The gate
  reads #3748 by its number first, because GitHub's list of issues by label lagged by seconds in both
  directions in the owner's live test (2026-12-01); an issue read by number is current at once. Deleting
  or transferring #3748 makes it unreadable, which refuses every merge.
  - **Only whole messages count.** The owner's `stop`, `halt` or `pause`, as the whole message, holds
    every merge in that session at once; the command center then runs
    `node tools/merge-brake.mjs stop`, so every session sees it. The owner's `go`, as the whole message,
    lifts it, in the command center only (a `go` that meant "proceed" in a desk lifts nothing): the
    command center types exactly `node tools/merge-brake.mjs go`, and the gate runs it
    itself, from `origin/main`, with its own variable set (the tool refuses `go` without it). The same
    words inside a longer message change nothing ("can we stop and think?" is no stop; "go ahead with
    #N" is no go).
  - **Anyone may stop; only the owner resumes.** Any session may run `stop`. The gate runs `go` only
    when the owner's latest whole-message brake word in that session is a `go` at most 15 minutes old,
    so a morning `go` cannot lift a brake set in the afternoon. It refuses any other spelling of `go`,
    any command naming its variable, and any write that names the label (`gh api` writes and deletes,
    `gh issue edit`, `gh label`). A lookalike letter in a stop still stops; a go must be exact. A closed
    brake issue still holds the brake; only the label's removal lifts it.
  - **Why a label, not a file on main:** lifting a file would need a merge, which the brake refuses,
    and a label survives a command-center rotation with nothing to carry.
  - **What it does not stop:** the label is on GitHub, which every session reaches as the owner's
    account, so a session could still remove it from the web page, or replace #3748's whole label list
    by number, neither of which names the label. A `go` typed up to 15 minutes before a later stop can
    still lift that stop. A label set on an issue other than #3748 shows only once GitHub's list catches
    up, a few seconds; `stop` always sets it on #3748. Until agents act under their own identity (phase 2), the
    gate catches only the shell spellings above.
  - **It also disarms what is already armed.** The gate fires only on a merge call, so a PR armed
    before the stop would still land from GitHub's queue. On a stop, the command center calls
    `disable_pr_auto_merge` on every PR it armed that has not merged yet, and reports them in one line.
    A PR armed elsewhere (by the owner on GitHub) is not covered: no machine disarms on a stop yet.
- **A narrow HIGH** (owner's decision, 2026-11-30, "narrow", event
  `8d25891d-614f-4be1-bc77-a3991481dd88`). The safe-to-undo flow also merges a non-visual
  HIGH PR whose card has a ceiling block naming why it stops at HIGH, what it would take, and `who`
  as exactly `owner` or a real device class, `device: iPhone 15` (`engineering/workflow/pre-merge-card.md` §Pre-merge card,
  "The ceiling"). Every other rule still holds: outside the control plane, green CI, a checker
  grade on the current head, a MERGE pick. A HIGH that a session, a checker or anything a session
  could do would raise is refused, so it is raised instead, and so is a missing or unreadable
  ceiling. The ceiling is card text, as the level and the grader are: the checker that grades the card
  checks it too. The gate passes `--allow-high` to `tools/merge-eligible.mjs`.
- **An approval covers the head it was given on** (owner's decision,
  2026-11-20). If the PR gets a new head afterwards that is more than a clean
  rebase (`git range-diff` of old and new is not empty), for example a fix pushed
  after a queue ejection, ask again before merging or re-arming auto-merge.
  - **A clean merge of main keeps the approval** (owner's decision, 2026-12-01, event
    `c09dafb9-b84e-4427-bcb0-e80209be3812`). The merge gate (`cleanMerge`) counts an approval of head H
    for a new head H' only when H' is a merge commit whose two parents are H and a commit on main,
    the PR's diff against main is the same before and after, and CI is green on H'. "The same" is
    byte for byte except the `index` lines, which name file versions and move when main touched the
    same file; a shift in hunk line numbers still asks again. Anything else asks again: an extra
    commit, a resolved conflict, a merge of another branch, a two-step merge, CI red or still running,
    or a read that fails. A binary file keeps its `index` line, since that line is its only record.
    A push does not run CI here, so the merge head needs the `ci:run` label before the approval can
    carry. Heads match by their first 7 characters, as the gate's head check already did.
    After the adversarial pair (2026-12-01): the reads compare against main's sha from
    `refs/heads/main`, never the bare name a tag could shadow; a compare listing 300 files or more,
    or a different file count before and after, asks again, since GitHub may cut such a diff short;
    every read shares one 20 s budget; and a carried approval binds the merge call: it must pass the
    checked head as `sha`, so GitHub refuses it if a push moved the head meanwhile. Auto-merge binds no
    head, so `enable_pr_auto_merge` never carries. An arm through arm-batch does carry (`armHead`; owner's
    "A", event `88a9ec6d`, design v4 phase 1): the gate pins the arm to the clean merge's head with
    `--expect`, so arm-batch skips the PR if anything moves it again. Every carry also checks main's
    side of the merge: if the files main brought in include one on `tools/merge-eligible.mjs`'s
    never-list (control plane, security, export, visual), the owner did not see that door, so it asks
    again. This is the answer to the ejection question: a merge of main that resolved a conflict
    changes the diff, so it asks again.
    A carry prints one line on stderr.
    **What it does not do:** it does not license a merge of main that HARD RULE #16 forbids (a
    behind-but-clean PR is queued as it is, and the queue tests it on main), and the card's evidence
    (renders, benches) is not regraded on the new head; the merge queue re-tests the merged tree.
- **A worker never asks to merge in its own chat** (owner's decision, 2026-11-29). Once the PR
  is green, `queue:precheck` passes and the card is graded, the session posts its 🚦 card on the
  PR and sends the command center one line, `card ready #N <sha>` (`engineering/workflow/communication.md`
  §Status). It does not ask the owner, and it never tells the owner to
  answer in another session. The command center is the one place a merge is asked.
- **The command center merges what the safe-to-undo flow covers, then asks about the rest in ONE
  question.** On a `card ready` line and on its check-in wake, it reads each ready PR's card and
  head. Unless the brake is on, it arms the queue for each PR the gate finds eligible, silently. Every other
  ready PR (visual or export, with its dark and light renders attached; a HIGH card with no ceiling)
  goes into one multi-select `AskUserQuestion`: "Which PRs should merge?", one option
  per PR, built by `tools/merge-question.mjs` (the bullet above). The question holds the command center's turn until
  the owner answers, so it asks only after merging what the flow covers. A typed
  `🚦 Merge digest` answered `all` is the fallback, for when the owner asks for one or the
  question tool is not there; each new digest lists every PR still waiting and is never reposted.
  One PR's approval is never license for the next.
- **A merge desk feeds the command center; it never asks.** While a `desk:merge` session is
  live, it orders the ready PRs (`npm run merge:order`) and sends the command center its digest,
  and the command center builds the question in that order. For the PRs the owner chose, the
  command center runs **`node tools/arm-batch.mjs <N…> --arm`**, alone, never one arm per PR in
  answer order. It arms only what it lists under "arm now", each at the head it read, and skips a
  head that moved since (asked again). Arm-batch reads GitHub fresh and orders
  the batch: PRs that share no file arm together, and of two that share a file (or one that `waits
  on:` the other in its living comment) the second is held until the first lands, so the queue never
  ejects one for the other (owner, 2026-12-01, event `112a5d59-2c12-4678-81a8-947babd98c14`: arming
  the 10:15 batch in answer order "is a failure in our workflow"). Only a PR that can land counts as
  ahead: one in the merge queue, or one armed that GitHub can queue (no conflict, no failed `ci` on its
  head, at most a check still running, or a green build in its first 10 minutes while `ci-clear-stale`
  re-runs the head's stale failures). An armed PR that cannot land holds nothing back. Arm-batch
  lists it under "armed but blocked", with the reason, so its session or the deps desk fixes it or it
  is disarmed (command center, 2026-12-04: Dependabot #3767, armed and blocked for two days, held
  #3806, #3787 and #3791 over `package-lock.json`). A held PR arms on a later run,
  after its `#N merged` line or at the check-in; if it then conflicts with `main`, its session merges
  `main` in (HARD RULE #16). The owner's approval of the held PR still stands, unless they named it
  or said stop since, or its head moved. The merge gate refuses a hand-typed arm (see above) and, on an
  `enable_pr_auto_merge` call, runs the same plan as it is on `origin/main` and refuses an arm it holds
  back. After each merge lands it tells that PR's session `#N merged at <sha>`, and the
  session posts its 📋 standup and 🎯 brief as after any merge.
- **A merge question quotes the overlap order.** Before building one, run `npm run conflicts`
  (about 1 s warm) and list the PRs in its `Merge order` (the order arm-batch arms them in): independent PRs first, then each
  cluster of PRs that share files, smaller first, so each conflict is met once. Shared files are a
  lead, not a conflict: within a cluster, `npm run merge:order` checks the real one.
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
  so whether that took effect is unknown. **Disabling auto-merge and removing the PR
  from the queue are both UNVERIFIED** as ways to stop an in-flight run. Until one is
  tested, stop a PR BEFORE it is queued; once queued, plan for it to land and prepare
  the follow-up fix.
- **Direct merges are refused.** `merge_pull_request` returns 405 "Changes must be
  made through the merge queue". After the owner's typed approval and the head
  check, arm the queue with `node tools/arm-batch.mjs <N…> --arm` (squash) instead.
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
