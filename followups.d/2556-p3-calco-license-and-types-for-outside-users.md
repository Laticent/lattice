---
origin: 2556
priority: P3
recorded: 2026-10-06
area: engine
severity: low
swimlane: engineering/decisions/2026-10-06-calco-office-export-library.md
source: https://github.com/Laticent/lattice/pull/2556
---

# Decide what "anyone can use Calco" means: a reference pinner

why now   — the inversion on #2556: a host must bring its own HarfBuzz pinner. The types half is
            done: `exports.types` now points at built declarations (`./dist/index.d.ts`,
            docs/src/lib/calco/package.json:18,24), not TypeScript source. The license half is settled: Calco stays AGPL-3.0-only as a product feature
            (owner, 2026-11-28, #3542, LICENSING.md).
where     — docs/src/lib/calco/package.json, README.md; followups 2360 covers npm publishing.
done when — the package ships a reference pinner or a documented recipe.
evidence  — the decision recorded in the Calco decision note.
verify    — an outside project imports @laticent/calco and builds an .odp without Lattice.
