---
origin: 3908
priority: P2
recorded: 2026-12-06
area: infra
severity: low
swimlane: engineering/decisions/2026-09-06-state-chart-dagre-layout.md
deferred: blocked — the shipped bundles change, which needs the owner's export sign-off
source: https://github.com/Laticent/lattice/pull/3908
---

# Adopt dagre-d3-es 7.1.0 on every render path at once

why now   — Dependabot's routine root group (#3908) asks for `dagre-d3-es` ^7.0.14 → ^7.1.0 in
            `packages/lattice/package.json`. The hand-landed group dropped it, because the bump
            alone changes nothing this repo tests: `lib/core/dagre-layout.js` resolves the
            hoisted `node_modules/dagre-d3-es`, which stays 7.0.14 because mermaid pins that
            exact version. 7.1.0 would sit nested under `packages/lattice/` and reach only
            consumer installs, so the CLI path there and the inlined bundles would run two
            different layout engines (HARD RULE #1).
            Since 2026-12-13 `.github/dependabot.yml` ignores `dagre-d3-es` (owner, command center:
            "stop offers by dagre-d3-es for now"), so Dependabot stops offering a bump that would
            land in `packages/lattice` alone, as #3908 and #4090 did. The ignore only stops the
            offers; this note stays open until the adoption below lands, and that change deletes
            the ignore entry in the same commit.
where     — 7.1.0 replaces `lodash-es` with `es-toolkit/compat` across `src/dagre/` and
            `src/graphlib/`; the other edits are cosmetic (a dead `delta = 0`, a dead `pathV`
            assignment). Adopting it means hoisting 7.1.0 at the root (mermaid keeps a nested
            7.0.14), so the bundles inline es-toolkit, and adding es-toolkit's MIT notice to
            `THIRD-PARTY-LICENSES.txt` beside lodash-es.
done when — the repo's own build, tests and bundles resolve 7.1.0; golden-diff is green or each
            moved flowchart and state chart is signed off; the license file names es-toolkit.
evidence  — the `dagre-d3-es` entry is gone from `.github/dependabot.yml`;
            `node -e 'require.resolve("dagre-d3-es/src/dagre/index.js",{paths:["lib/core"]})'`
            points at 7.1.0; golden-diff output; dark and light renders of a flowchart deck.
verify    — tier 1 checker; export sign-off from the owner (exported bytes change).
