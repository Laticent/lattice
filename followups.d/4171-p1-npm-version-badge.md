---
origin: 4171
priority: P1
recorded: 2026-12-14
area: docs
severity: low
swimlane: RELEASE.md §The first release: 1.0.0
deferred: blocked — `@laticent/lattice` is not on npm yet, so an npm version badge would show "not found"
source: https://github.com/Laticent/lattice/pull/4171
---
# Add an npm version badge to the README once the engine is on npm

why now   — the owner asked for an npm version badge in the README's badge row (2026-12-14), once the package is published.
where     — `README.md`, the badge row under `# Lattice Style`.
done when — the badge row shows `@laticent/lattice`'s npm version, linking to its npm page, in the same one line as the other badges.
evidence  — the README as GitHub renders it shows the badge with the published version.
verify    — run `npm view @laticent/lattice version` and confirm it matches the badge.
