---
origin: 4137
priority: P2
recorded: 2026-12-13
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md
deferred: large — needs the #2053 check to run in the Studio's preview (a browser frame per side); `--lens` refuses any difference meanwhile
source: https://github.com/Laticent/lattice/pull/4137
---

# Approve a lens with its style differences shown, and bind their digest

```text
  P2 · [no ticket] "approve with differences shown" for the #2053 check (note §12, §4.1 `styles`)
       why now   — `--lens` refuses an export whenever a kept slide's computed style differs from the full
                   deck, with no way for the author to accept a difference on purpose. Approval v2 carries a
                   `styles` field for that digest, written as none until the Studio can show the differences.
       where     — lib/export/lens-guard.js (the comparison), docs/src/lib/lente/approve.ts (the `styles`
                   field), docs/src/components/studio/LensesPanel.tsx (Approve)
       done when — the Lenses panel shows a lens's style differences before Approve, Approve binds their
                   digest, and `--lens` exports when the differences equal the approved digest
```
