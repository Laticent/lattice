---
origin: 3913
priority: P1
recorded: 2026-12-11
area: engine
severity: medium
swimlane: engineering/development.md §npm scripts
deferred: blocked — a decision: which animejs the exported player ships (4.5 from the root, or 5.0 from docs/) changes exported bytes, which needs the owner's sign-off
source: https://github.com/Laticent/lattice/pull/3913
---

# The anima player bundle depends on whether docs/ is installed

why now   — #3913 moved docs/ to animejs 5.0.0; the root stays on 4.5.0. `tools/build-anima-player.js`
            bundles docs/src/lib/anima, and esbuild resolves `animejs` from docs/node_modules when it
            exists (5.0.0) and from the root otherwise (4.5.0). CI's build:check resolves 4.5.0 and is
            green; a sandbox with docs/ installed rebuilds a different, 3.8 KB larger bundle, so the
            pre-push build:check reports "stale: anima-player bundle" on every push from it (measured
            2026-12-11 on main 10d3e3a: hiding docs/node_modules/animejs reproduces the committed bytes
            exactly). A generated file must not depend on which folders happen to be installed (#32).
where     — tools/build-anima-player.js (resolution), root package.json and docs/package.json
            (`animejs` ^4.5.0 against ^5.0.0)
fix       — pin one resolution in the build (esbuild `alias` or `nodePaths`), then decide 4.5 or 5.0 for
            the exported player; a 5.0 player changes exported bytes, so it ships the owner's dark and
            light demo renders first.
done when — `npm run anima-player:build` writes the same bytes with and without docs/node_modules installed, and
            build:check passes on a push from a sandbox that has docs/ installed.
