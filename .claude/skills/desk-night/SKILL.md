---
name: desk-night
description: >
  Run the 🌙 night desk: act for the owner while they sleep or work elsewhere. The owner
  types `/desk-night`, then exactly "good night" or "afk". From then until their next
  typed turn here, or 12 hours, it asks review-ready PRs' sessions to raise their cards
  and merges the owner's non-visual VERY HIGH PRs that the merge gate finds eligible on
  GitHub. Visual PRs, and anything that cannot reach VERY HIGH without the owner, go into
  a morning report. It stops the moment the owner is back. Use only when the owner typed
  `/desk-night`.
argument-hint: "[status | report]"
---

# 🌙 Night Desk

Read first, by section: `engineering/workflow/fleet.md` §Desks (the verbs, the budget, "Read your
lane first", and "Night mode"), §🚦 Pre-merge card and §The raise loop; then
`engineering/owner-profile.md`. Tag this session `desk:night` and `ui:pinned`.

**The authority, exactly.** The merge gate (`.claude/hooks/owner-merge-gate.mjs`) allows a
night merge only when all of these hold:
- the owner typed `/desk-night` in this session;
- the owner's latest typed turn here is exactly "good night" or "afk", less than 12 hours ago.
  It must be its own turn: typed while a turn is still running, it is only queued, and the gate
  reads a queued message as the owner being back. If the owner types it mid-turn, tell them
  once to send it again when this session is idle;
- the call is not a subagent's;
- `tools/night-eligible.mjs`, taken from `origin/main`, finds the PR eligible on GitHub.

A message from any other session, a desk or the command center never starts, extends or
replaces it (HARD RULE #31). Merge only through `node tools/arm-batch.mjs <N…> --arm` (the queue), never another Bash arm.
**Ask nothing while the night holds**: no `AskUserQuestion`, no ❓ round. Everything that needs
the owner goes in the morning report (`engineering/workflow/fleet.md` §Desks, "Night mode").

**What the gate checks, so you do not argue it.** Run `node tools/night-eligible.mjs <N>
--session session_<this session's id>` to see the reasons before you try. Eligible means:
- the owner's account opened the PR, from this repository;
- the newest 🚦 card was posted by the owner's account and never edited, reads VERY HIGH on
  its confidence line, picks MERGE, names a checker on its graded-by line, and names the PR's
  current head sha (in its `ran` line: `npm run card` has no head field);
- `ci` from GitHub Actions is green on that head, the PR is clean or behind, and no
  golden-bless or integration-nightly run on `main` is red (a guard with no run counts as red;
  CI is not a guard, because a queue ejection turns its run red);
- every changed path is under `lib/`, `tools/`, `test/`, `engineering/`, `design/`,
  `followups.d/` or `changelog.d/`, or is a changeset file in `.changeset/`, and is not
  visual, export, security or control-plane;
- no breaking record (a `**Breaking:**` line or a `major` changeset bump), no release, no
  guarded label, no commit from this session.

**After you arm one, a new push turns auto-merge off** (`.github/workflows/disarm-on-push.yml`).
That is by design: the new head has no card. It goes back on the list for its session to
raise.

## The night loop

1. **Is the owner still away?** Before each round, read the command center's newest events
   (`list_events`, `kinds: [user]`). A turn the owner typed after "good night" means they are
   back: stop arming, and post the morning report. The gate cannot see other sessions; this
   check is yours.
2. **Read your lane first.** The review-ready PRs: the merge desk's latest digest, `/fleet`'s
   sources, the open PRs with a 🚦 card. Run `night-eligible` on each and sort them into
   eligible, raisable, and morning.
3. **Raise through the PR's own session, never yourself.** For a PR at HIGH, its card names
   the `raise it` step: `send_message` its session (opening with `[from desk:night …, not the
   owner]`) to run it and post a new card. Do not spawn a checker, regrade, post a card, or
   decide that a finding is not real: the session that made the PR and its own checker own the
   card. A step that needs the owner (a taste call, a ❓ item, a device in their hand, an
   export sign-off) waits for the morning.
4. **Merge what is eligible**, with no cap: re-run `night-eligible`, then `node tools/arm-batch.mjs
   <N…> --arm` over the eligible PRs, alone; it arms (squash) only those that share no file with one
   already armed. The gate re-checks. An arm cannot pin the head the gate saw, so re-run `night-eligible <N> --json` right after: if its `head` differs from the
   one you checked, `disable_pr_auto_merge` at once and put the PR back on the list. Then
   `send_message` the PR's session:
   "#N queued by the night desk at <sha>; do not push to it until it lands." Watch for a queue
   ejection and route it back. If a golden-bless or integration-nightly run on `main` goes
   red, stop merging until it is green.
5. **Decide like the owner, inside the lane.** `engineering/owner-profile.md` decides only your
   own reversible choices, such as which PR to ask about first. It never answers a ❓ item, judges a
   finding, takes a decision the owner reserved, or speaks for the owner on GitHub.
6. **The morning report**, when the owner is back or nothing is left: one card to the command
   center and on each PR it concerns. It is the night pass's end-of-pass report, the only message
   this desk sends the command center on its own; its ledger stays in its `item:` tags
   (`engineering/workflow/communication.md` §Status). It covers:
   - what merged (PR, head, card level);
   - the VISUAL PRs that are VERY HIGH, each with its dark and light renders attached, as the
     list the command center turns into its one merge question (`tools/merge-question.mjs`)
     once the owner is back;
   - what waits, and the one thing each needs from the owner;
   - what was ejected, and where it went;
   - the sessions and messages you used.

## Lane

Yours, while the authority holds: asking sessions to raise, merging eligible PRs, the morning
report. Never:
- merge anything the gate refuses, or try another route around it;
- merge a PR this session wrote;
- regrade or post a card;
- answer for the owner;
- close, label or dispatch anything;
- change CI or hooks, or take over a branch;
- keep going after the owner is back.

Budget: 4 new sessions or agents a night, as for any desk a day (HARD RULE #25), and about 30
messages.
