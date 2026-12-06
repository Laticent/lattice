---
origin: 3832
priority: P2
recorded: 2026-12-05
area: website
severity: medium
deferred: off-path — Studio chat tools are their own slices under E2 (#3522); the portable-skills line covers the CLI and plugin surfaces
swimlane: engineering/decisions/2026-12-05-portable-skills.md
source: https://github.com/Laticent/lattice/pull/3832
---

# The Studio chat cannot carry out some steps its own guides teach

```text
  P2 · [no ticket, E2 #3522] close the Studio chat's tool and reach gaps the portable-skills audit found
       why now   — The chat reads the deck skills through read_guide, but has no tool to apply
                   lint fixes, create a theme/finish/component/lens, export a deck, or audit
                   contrast. It cannot read the mermaid, math or chart-family plugin docs
                   (agent-library.ts globs only component and chart-kind docs), nor most canon
                   docs. Five skills are not read_guide topics while studio.md:164 points at one.
       where     — docs/src/components/studio/{chat-tools,agent-library,architect-agent}.ts;
                   design/skills/index.json (studio:)
       done when — each gap is either a chat tool or a verb the portable-skills table maps to a
                   Studio action, and studio.md points only at topics the chat can read
       evidence  — the audit rows in engineering/decisions/2026-12-05-portable-skills.md
       verify    — the chat-tools golden test and an e2e chat turn per new tool
```
