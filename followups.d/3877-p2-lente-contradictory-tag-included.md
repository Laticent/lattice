---
origin: 3877
priority: P2
recorded: 2026-12-06
area: website
severity: medium
swimlane: spec/LFM-1.0.md
deferred: off-path — ga:1.0 (owner, 2026-12-06); #3877 only restates spec levels; this changes how Lente projects a lens
source: https://github.com/Laticent/lattice/pull/3877
---

# Lente keeps a slide tagged both ways in a lens that starts empty

why now   — LFM §6.1 says a slide whose tags name one id both ways (`brief -brief`) MUST be left out of that
            lens, whatever the lens starts with. `docs/src/lib/lente/project.ts:13` returns
            `lens.base === 'all' ? !t.exclude.has(id) : t.include.has(id)`, so a lens that starts with no
            slides includes it. `validate.ts:51` warns `tag-contradiction` and calls the other token "dead".
where     — `docs/src/lib/lente/project.ts`, `docs/src/lib/lente/validate.ts`.
done when — a contradictory slide is out of every lens, both bases, with a test for each base.
