---
origin: 4112
priority: P3
recorded: 2026-12-12
area: infra
severity: low
swimlane: engineering/decisions/2026-10-11-codebase-structure.md
deferred: off-path — found while pushing a docs-only PR (cabina-core K1); the fix is in tools/structure.js
source: https://github.com/Laticent/lattice/pull/4112
---
# The structure check keeps a stale "import resolves to no file" after the target is built

why now   — the pre-push `build:check` refused a push with
            `import resolves to no file: docs/src/components/studio/export/font-subset-jobs.js ->
            ../../../playground/player-fonts.generated.js` even after `npm run build` had written that
            file. `node tools/structure.js --check` kept failing until
            `node_modules/.cache/dependency-cruiser-structure` was deleted; then it passed at once.
cause     — `tools/structure.js` runs dependency-cruiser with `--cache` (line 288). The cache does not
            invalidate an unresolved edge when its missing target appears later, because the importer
            itself did not change. A checkout where a session ran the check before the first build
            (any fresh sandbox, after a merge of `main` that adds a `*.generated.*` import) hits it.
fix       — key the cache on the existence of each `docs/src/playground/*.generated.*` file (or drop
            the cache when one is newer than it), or re-resolve `couldNotResolve` edges with
            `fs.existsSync` before reporting them. Add a failing arm: a cached run, then create the
            target, then the check must pass.
done when — a failing arm proves it: run the check with a cached graph, create the missing
            target, and the next check passes without deleting the cache.
workaround — `rm -rf node_modules/.cache/dependency-cruiser-structure`, then rerun.
