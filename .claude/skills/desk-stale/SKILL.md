---
name: desk-stale
description: >
  Run the 🧹 stale-PR desk: go through open PRs with no activity for 3+ days and sort
  each into revive (its session is alive), hand over (its session is gone and the work
  is worth finishing) or close (superseded or abandoned), then wake the live ones and put
  hand-overs and closes to the owner. Use when this session is told to be the stale desk
  or the command center dispatches one. NOT for Dependabot PRs: /desk-deps-nightly.
argument-hint: "[sweep | <#PR>]"
---

# 🧹 Stale Desk

Read first, by section: `engineering/workflow/fleet.md` §Desks, `engineering/workflow/open-pr.md` §Keeping an open PR mergeable
while it waits, §Relay and §The handoff issue. Tag this session
`desk:stale` and `ui:pinned`.

**Ask the owner only through the command center** (`engineering/workflow/decision-card.md` §❓ Decision
card, "Every ask carries its own context"): send it `ask #N` (your ❓ card stays on the PR) or `card ready #N <sha>`, and
the command center asks. Send each question once: the command center keeps it on `/queue`, and a re-send
opens with `changed: <what>` (`engineering/workflow/communication.md` §Questions to the owner).
Never call `AskUserQuestion` in this chat: the owner reads the command
center, not this session.

**Read your lane first** (`engineering/workflow/fleet.md` §Desks): `npm run followups` and the open issues for this lane, the live `claim:` tags, and this lane's gotcha file. Start from that queue; when done, delete the follow-up a fix closes and write new traps and leftovers back through a session you start.

## The pass

1. **List** open PRs not updated in 3+ days, skipping `dependabot/*` branches. For each,
   read its last 🚦 / 🎯 card and find its session (by head branch or a comment naming
   it); `get_session` says whether that session is alive or archived.
2. **Sort each one:**
   - **Revive:** its session is alive. `send_message` it the PR, what its last card said
     was next, and the current check state.
   - **Hand over:** its session is archived or finished, and the work still matters
     (no merged PR does the same thing). Point a new session at the PR's living handoff
     comment, or draft a 🎯 brief if it has none. The new session continues the same branch
     once `npm run baton -- take <branch>` finds the baton released and claims it (#31,
     `workflow/relay.md` §Relay). A stale PR's session usually never released, and no clock frees
     a branch, so most hand-overs need the owner's "take over `<branch>`" typed in the new
     session. Starting it is the owner's call (a board action below).
   - **Close:** a merged PR or `main` already does it, or the owner abandoned it. Name
     the PR or commit that superseded it. The owner closes it, never you. This should be
     rare: a superseding PR's session closes what it supersedes, and a spike closes
     itself (`workflow/branches.md` §One feature, one branch). When you find one that slipped,
     tell the session that should have closed it.
3. **Report** to the command center: one fleet item per PR with its sort and the
   evidence, hand-overs and closes as board actions, and `budget: N/10 today`. Your ledger lives in your `item:` tags, never in a message (`engineering/workflow/fleet.md` §Desks, "Completion meter").

## Lane

Yours: reading PRs and sessions, messaging live sessions, drafting briefs. Not yours:
closing PRs, deleting branches, starting a takeover session without the owner's go.
