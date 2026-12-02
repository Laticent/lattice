---
origin: 3714
priority: P3
recorded: 2026-12-01
area: infra
severity: low
swimlane: engineering/decisions/2026-11-29-check-the-seam.md §6 C3
deferred: blocked — tools/regression-gate.mjs is fenced (tools/lib/fence.js), so the edit needs the owner's fence line on its own card
source: https://github.com/Laticent/lattice/pull/3714
---

# The regression gate keeps its own copy of renderTree's build check

why now   — #3714 added `renderTree` to `tools/lib/base-tree.mjs`: a base tree with its own
            workspaces, its render builds made and then checked. `treeWithRenderBuilds` in
            `tools/regression-gate.mjs` runs the same check, so the two can drift (#15).
where     — `tools/regression-gate.mjs`: replace
            `treeWithRenderBuilds(buildBaseTree({ …, ownWorkspaces: true }))` with
            `renderTree({ repoRoot, ref, dir })`, and delete `treeWithRenderBuilds`.
done when — `grep -n treeWithRenderBuilds tools/` finds nothing, and `regress --control`
            still gives the same verdicts.
evidence  — `node tools/regression-gate.mjs --only redline --control`, before and after.
verify    — the card's `fence_ask` names `tools/regression-gate.mjs`.
