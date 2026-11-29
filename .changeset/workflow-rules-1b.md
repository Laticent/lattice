---
---

The workflow docs now open with the owner's prime directive: lean, mean, effective, with no wasted effort.

- The owner profile moved from the night desk's folder to `engineering/owner-profile.md`, which every session and desk reads
  at start. It adds the owner's 2026-11-29 lessons, and the session that records a new owner decision updates it in the same
  PR. The night desk still may not merge a change to it.
- Sessions rotate at break-even, not past a flat 300,000 tokens: only at a checkpoint, and only with enough calls left
  to repay the restart (about 19 at 316,000 tokens). A large idle session is never woken just to ask it something. The prices live in one place,
  `engineering/workflow.md` §Relay, "Session rotation".
- Message routing: a session woken by another replies in one line at most, "no reply needed" means none, the command
  center sends a content item straight to its builder, and reports to the owner are terse.

No package changes, so this changeset bumps nothing.
