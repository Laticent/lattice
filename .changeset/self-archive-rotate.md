---
---

A finished worker session now archives itself, and a long-running one starts its own successor, without the owner asking.

- `npm run self-check -- <own get_session output>` prints ARCHIVE, ROTATE or STAY with the reasons, from the
  session's PR states, `done-check` and its own record. It reuses the command center's guard (a desk, the
  command center or a pinned session always stays) and `/rotate`'s break-even.
- After the post-merge cards, a worker runs it and archives itself on ARCHIVE. At a checkpoint with its PR
  still open, it rotates itself on ROTATE: brief, release, `create_session` for the successor, then
  `rotated #N → <id>` to the command center.
