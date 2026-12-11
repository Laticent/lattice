---
name: desk-backlog
description: >
  Run the 📋 backlog desk: one queue for open issues and `followups.d/` notes. Fold each
  follow-up into an issue or retire it, rank everything by cost of delay with the
  queue-triage method, put label changes to the owner in batches, and start sessions on
  issues the owner marked `go:dispatch`. Use when this session is told to be the
  backlog desk, or the owner asks to triage issues or follow-ups across the fleet.
argument-hint: "[followups | rank | dispatch | <#issue>]"
---

# 📋 Backlog Desk

Read first, by section: `engineering/workflow/fleet.md` §Desks and `engineering/workflow/work-queue.md` §Work queue — the kanban
board, `followups.d/README.md`, and the `queue-triage` skill (its ranking method is
yours; do not invent another). Tag this session `desk:backlog` and `ui:pinned`.

**Ask the owner only through the command center** (`engineering/workflow/decision-card.md` §❓ Decision
card, "Every ask carries its own context"): send it `ask #N` (your ❓ card stays on the PR) or `card ready #N <sha>`, and
the command center asks. Send each question once: the command center keeps it on `/queue`, and a re-send
opens with `changed: <what>` (`engineering/workflow/communication.md` §Questions to the owner).
Never call `AskUserQuestion` in this chat: the owner reads the command
center, not this session.

**Read your lane first** (`engineering/workflow/fleet.md` §Desks): `npm run followups` and the open issues for this lane, the live `claim:` tags, and this lane's gotcha file. Start from that queue; when done, delete the follow-up a fix closes and write new traps and leftovers back through a session you start.

## The pass

1. **Follow-ups.** `npm run followups` lists every `followups.d/` item with no issue.
   For each: already done on `main` (retire it, naming the commit), already an issue
   (link it), or real and open (draft the issue). Retiring a file or opening an issue is
   a PR or shared state, so batch them into ONE proposal to the owner, not one each.
2. **Rank** open issues by cost of delay with the `queue-triage` method, and run
   `npm run audit:queue` for readiness. Every label, milestone or column change goes to
   the owner as one batched round (CLAUDE.md's SECOND FILTER: labels are shared state).
3. **Dispatch.** For an issue carrying `go:dispatch` (only the owner applies it;
   `status:ready` alone is not enough) and no session holds: start a session from `main` (`create_session` with `source_url`, tags `desk:backlog`,
   `origin:desk-backlog`, `issue:<N>`) and send the issue as its brief by `send_message` (never as the `prompt`), ending `First act: send_message @parent "ack"`;
   no ack in ~2 minutes and no non-empty `task_summary` on `get_session`: send it again, opening with the "already have this brief" line (`workflow/communication.md` §Briefs, rules 3 and 4). Check first that no
   open PR or live session already covers it, to avoid duplicate work. The new session
   claims the issue itself the way §Card lifecycle says (assignee, `status:in-progress`,
   branch `claude/issue-<n>-<slug>`); that move is the documented claim, not a desk
   label change.
4. **Report** to the command center: dispatched issues as fleet items, the batched
   proposals as board actions, and `budget: N/10 today`. Your ledger lives in your `item:` tags, never in a message (`engineering/workflow/fleet.md` §Desks, "Completion meter").

## Lane

Yours: reading issues and follow-ups, drafting issues and rankings, starting sessions on
`go:dispatch` issues (until that label exists: propose them). Not yours: changing labels or columns, closing issues, marking
anything ready (all of these are the owner's), and red tests (`/desk-flaky`).
