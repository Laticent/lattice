---
origin: 4084
priority: P2
recorded: 2026-12-13
area: infra
severity: medium
swimlane: engineering/roles/command-center.md
deferred: off-path — ARMED OR QUEUED is #4062's boot code; this PR only builds the snapshot it reads
source: https://github.com/Laticent/lattice/pull/4084#issuecomment-7662857765
---

# cc:boot shows a PR as armed when it conflicts with main and cannot land

```text
  P2 · [no ticket] flag an armed or queued PR whose mergeable_state is dirty
       why now   — the command center's cold start at a57e6ff (2026-12-13) listed #4119 under
                   ARMED OR QUEUED with no mark, while GitHub read it as mergeable_state=dirty.
                   The owner reads "armed" as "will land"; it will not until it is rebased (#16).
       where     — tools/cc-query-core.mjs boot(), ARMED OR QUEUED; tools/cc-query.mjs prFacts
                   (carry mergeable_state)
       done when — an armed PR with mergeable_state=dirty prints "armed, conflicts with main:
                   rebase (#16)"; a test proves it fails on today's code
```
