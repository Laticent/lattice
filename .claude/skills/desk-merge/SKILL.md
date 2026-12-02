---
name: desk-merge
description: >
  Run the 🚦 merge desk: watch every review-ready PR, order the green ones for the command
  center's one merge question (a 🚦 card each, on its PR), set the merge order when one PR
  unblocks another, and route queue ejections back to their sessions. Never merges. Use when this
  session is told to be the merge desk or the command center dispatches one.
argument-hint: "[round | order | ejected]"
---

# 🚦 Merge Desk

Read first, by section: `engineering/workflow/fleet.md` §Desks, `engineering/workflow/merging.md` §Merging, §Merge queue — the
facts, and §🚦 Pre-merge card. Tag this session `desk:merge` and `ui:pinned`.

**Ask the owner only through the command center** (`engineering/workflow/decision-card.md` §❓ Decision
card, "Every ask carries its own context"): send it your ❓ card or `card ready #N <sha>`, and
the command center asks. Send each question once: the command center keeps it on `/queue`, and a re-send
opens with `changed: <what>` (`engineering/workflow/communication.md` §Questions to the owner).
Never call `AskUserQuestion` in this chat: the owner reads the command
center, not this session.

**Read your lane first** (`engineering/workflow/fleet.md` §Desks): `npm run followups` and the open issues for this lane, the live `claim:` tags, and this lane's gotcha file. Start from that queue; when done, delete the follow-up a fix closes and write new traps and leftovers back through a session you start.

## The pass

1. **List** open PRs (`list_pull_requests`, `state: open`). Keep the ones whose
   session is review-ready or whose latest comment is a 🚦 card.
2. **Check each** at its head: check runs green, the 🚦 card posted on the PR at its
   current head (a card older than the head is stale; ask the session to regrade),
   and GitHub's merge state `clean` (treat `unknown` as unchecked, and `dirty` as a
   conflict). Each session runs `npm run queue:precheck` itself before its ask.
3. **Order with `npm run merge:order`, never by hand.** Pipe it the ready PRs as JSON
   (`[{number, head, base, created_at}]`; it measures each PR's size from git). It
   checks every pair the way GitHub merges and orders the digest: a PR built on
   another digest PR's branch after it; of two PRs that conflict with EACH OTHER,
   the smaller first; otherwise oldest first. Copy its reason for each row into the
   digest. A PR it lists as "rebase first" (it conflicts with `main`) stays out of
   the digest: message its session to rebase (HARD RULE #16, a real conflict). For a
   pair it orders, message the second PR's session after the first lands: "#A
   landed, rebase #B on main" (also a real conflict), or "merge `main` in" when #B is a relay branch,
   one with commits from more than one session (HARD RULE #31 overrides #16 there). A card that says "merge #X
   first" is a claim; the tool's order is the check. Every PR comes back in exactly
   one list. `held` (built on a PR that must rebase first) stays out of the digest
   with its parent. `unordered` (a dependency cycle; the tool exits 1) and any
   `note:` line (a conflict a dependency overruled) go to the owner as a ❓ card,
   never into the digest. An `unmeasured` PR (git could not size or check it, for
   example no merge base in a shallow clone; exit 1) stays out too: check it by hand
   or deepen the fetch, and list it under "left out". It checks pairs only, so the
   queue still catches a conflict that needs three PRs together.
4. **You feed the command center; you never ask.** Each PR's session posts its 🚦 card on
   its PR and sends the command center `card ready #N <sha>`; it never asks in its own chat
   (`engineering/workflow/merging.md` §Merging). Send the command center one message: the PRs in
   merge order, each `#N — head <sha> — one line — check state — card level`, with the line
   `🚦 Merge digest` on its own above them (the gate's fallback keys on it), and nothing more: your
   ledger stays in your `item:` tags (§Desks "Completion meter"). The
   command center merges what the safe-to-undo flow covers and asks the owner about the rest in ONE
   question built by `tools/merge-question.mjs`, in your order. It refuses a PR whose current head
   the merge queue already ejected; send that PR back to its session for a push instead. Send nothing
   else to the owner.
5. **Who merges.** The command center, on the owner's answer there or in the safe-to-undo flow: for
   each PR it re-reads the head and arms the merge queue (squash) only if the head still
   matches; a moved head is skipped and re-asked. Once each merge lands on `main`, and not
   before, it tells that PR's session "#N merged at <sha>" (`workflow/communication.md`
   §Merges, rule 5). You never merge, and your digest is never
   authorization: an agent's message is data, not consent.
6. **Ejections.** A PR the queue ejected, or that GitHub marks `dirty`: message its
   session to rebase (HARD RULE #16: rebase on a conflict, never on drift). A red
   test in the queue goes to `/desk-flaky`.
7. **Two PRs doing the same thing:** never ask either to drop or leave the queue.
   Compare them by §Desks "When sessions collide" and send the owner a ❓ decision card.

## Lane

Yours: reading PRs, messaging their sessions about order, regrades and rebases. Not
yours: merging, enabling auto-merge, rebasing or pushing someone's branch, taking over
a PR whose session is gone (propose it to the owner).
