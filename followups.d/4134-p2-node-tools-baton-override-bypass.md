---
origin: 4134
priority: P2
recorded: 2026-12-13
area: infra
severity: medium
swimlane: engineering/workflow/relay.md
deferred: off-path — the allow rule `Bash(node tools/*)` predates this change, and narrowing it is a settings decision for the owner
source: https://github.com/Laticent/lattice/pull/4134
---

# `node tools/baton.js take x --override` runs without a prompt

```text
  P2 · [no ticket] make --override prompt however baton is started
       why now   — .claude/settings.json allows `Bash(node tools/*)`, so `node tools/baton.js take x
                   --override` skips the ask rule that `npm run baton -- take *--override*` gets.
                   The override is the owner's word; it must prompt on every path.
       where     — .claude/settings.json ask list; test/unit/tools/baton-permissions.test.js
       done when — an ask rule `Bash(node tools/baton.js *--override*)` (or equal), with a failing-arm
                   test like the npm one
```
