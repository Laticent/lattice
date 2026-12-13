---
origin: 4119
priority: P2
recorded: 2026-12-12
area: infra
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md
source: https://github.com/Laticent/lattice/pull/4119
deferred: large — it changes the shared library builder (tools/lib/build-workspace-lib.js) to emit split entries with a shared chunk, for every library that opts in
---

# Give back the Studio's ~3 KB: build Lente with a separate `apply` entry

```text
  P2 · [no ticket] split Lente's dist so `applyOps` loads with the Studio's first slide op, not at startup
       why now   — #4119 declared studio +4,034 B (docs/route-budget.d/4119-lente-apply-ops.md). The Studio
                   loads deck-apply.ts lazily, but Lente's dist/index.mjs is one module, so the bundler keeps
                   the lazy `applyOps` (planner, check, receipts, ~3 KB gz) in the eager chunk.
       where     — move `applyOps` from docs/src/lib/lente/doc.ts into apply.ts over internal hooks doc.ts
                   exports; build Lente with two entries (`.` and `./apply`) and esbuild splitting, so the Doc
                   internals live once in a shared chunk; deck-apply/lente-write import `@laticent/lente/apply`.
       done when — the Studio's eager JS drops by the planner's bytes, and a Doc from `openDoc` passes
                   `applyOps` from the apply entry (one DocImpl, one WeakMap of fingerprints).
       evidence  — CI's route-budget line before and after; Lente's suites green.
       verify    — tier 1, a checker: it touches the shared library builder.
```
