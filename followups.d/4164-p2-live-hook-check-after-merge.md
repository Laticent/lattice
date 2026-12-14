---
origin: 4164
priority: P2
recorded: 2026-12-13
area: infra
severity: low
deferred: blocked — the hook runs the gate from origin/main, so the new gate reaches it only after this PR merges
swimlane: engineering/decisions/2026-12-09-agentic-process-kit.md
source: https://github.com/Laticent/lattice/pull/4164
---

# After #4164 merges: one live refusal and one live stop through the real merge-gate hook

```text
  P2 · [#4058 K2] run the generated gate through Claude Code's hook, once origin/main has it
       why now   — Claude Code, arm-batch and revert.mjs load the gate from origin/main, so before
                   #4164 merged only the gate run alone (with live GitHub reads) could be checked.
                   The hook path itself is UNVERIFIED on #4164's card (#23).
       where     — any session after #4164 merges: git fetch origin main, then a GitHub
                   merge_pull_request call on an open PR the owner has not approved.
       done when — the hook refuses one call for a word older than the head ("pushed after"), and
                   one for a word the owner then stopped ("or stopped it since"); both reasons
                   start "owner-merge-gate:".
       evidence  — the two refusal texts, posted on #4164 or #4058.
```
