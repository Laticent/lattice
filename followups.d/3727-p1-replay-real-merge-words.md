---
origin: 3727
priority: P1
recorded: 2026-12-04
area: infra
severity: medium
swimlane: engineering/workflow/merging.md
source: https://github.com/Laticent/lattice/pull/3727#issuecomment-7404456175
deferred: blocked — the real lines are in a session on the other account, unreadable from here
---

# Replay the owner's real 2026-12-02 merge words through the merge gate

```text
  P1 · [no ticket] replay the real `all` and "finish 3727" lines through the gate
       why now   — #3727 merged at MEDIUM. Its fixes for `all` (bound to the newest digest) and
                   for the parked-PR words (`finish #N`, `raise #N`, `go #N`) ran only on lines
                   written for the tests. The real lines sit in command center
                   session_01DPMMjJGtpsTwocwzBwapvt, on the other account, which the merging
                   session could not read. If a real line holds a warning word, a `?` or a PR
                   number, `all` still refuses it (fail-safe: the owner can type `merge #N`).
       where     — .claude/hooks/owner-merge-gate.mjs `decide`; tools/relay-word.js `checkRelay`.
       done when — the two refused `all` turns and the relayed "finish 3727" allow at the right
                   head, or a fix ships with the real lines as a test fixture.
       evidence  — the replay output, on the PR.
       verify    — one checker; the merge gate is blast radius.
```
