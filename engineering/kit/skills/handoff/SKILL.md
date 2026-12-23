---
name: handoff
description: Use at every checkpoint and before stopping, waiting on the human or running low on context: keep one living record on the PR so anyone can continue cold, and leave nothing local.
license: Apache-2.0
---

# Handoff: the work continues without you

A handoff written at the end fails exactly when it is needed: the session crashed, ran out of
context, or hit a usage limit first. So the handoff is written continuously, in one place, where the
next session will look.

## One living record

Each PR has one comment, edited in place (never a new comment per update), with:

```text
HANDOFF  (edited <time>)
branch:  <name>   head: <sha>   holder: <session or person>
status:  <one line: where the work is>
next:    <the very next step>

open items
- <item> — done when: <check> — evidence: <surface + artifact> — review: <tier>
decisions and dead ends
- <what was decided, by whom, with a link> / <what was tried and why it failed>
human answers
- <date>: "<their words>" (link)
traps
- <the non-obvious thing that will bite the next session>
unverified
- <surface>: <why>
```

Each open item carries **done when, evidence and review tier**: that hands over judgment, not just a
to-do list. General lessons in `traps` also go into the project's gotchas (`gotchas`).

## Checkpoint cadence

Push and edit the comment:

- at the first push (open the PR as a draft right away);
- after each commit that passes the gates;
- **before and right after any wait on the human**;
- before anything long or costly;
- about every 30 minutes of work;
- at any context or usage warning.

A checkpoint never lowers the bar. A usage level is a checkpoint; a deadline or the account's usage
limit itself is a reason to stop and hand off. None is a reason to ship less.

## Picking work up

A fresh session reads the handoff first and **reads back**: it restates the open items and caveats in
its first message, so a gap shows up immediately instead of three hours later.

## Nothing lives only in chat

Before a session ends, everything it knows that matters is somewhere durable: the handoff comment,
an issue, a follow-up file, a commit. A summary that exists only in a chat transcript is lost.

## Done check before stopping

Before archiving or ending a session, confirm:

- nothing uncommitted, unpushed or stashed;
- no rebase or merge in progress;
- no local-only branches or extra worktrees holding work;
- the handoff comment matches the pushed head;
- any branch lock you hold (`relay`) is released.

`node <plugin>/scripts/done-check.mjs` checks the git half and exits non-zero on anything left.

## Rotate at break-even

A session deep in its context pays to re-read that context on every call. When the remaining work is
long, a fresh session reading a good handoff is cheaper. Rotate at a natural checkpoint when
`calls left × (current context − fresh context) × price per token read` exceeds the cost of a
restart (`context-budget`).

`<plugin>` is this plugin's own folder: two levels up from this skill's base directory
(`skills/<name>/`), the path Claude Code shows when it loads the skill.
