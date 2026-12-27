---
origin: 4599
priority: P3
recorded: 2026-12-27
area: engine
severity: low
deferred: off-path — #4599 merged under auto-merge, and nothing breaks today; the fix needs a fixture change in generated-registry.test.js
swimlane: engineering/architecture.md
source: https://github.com/Laticent/feybon/pull/4599
---

# Find the package root by walking up in `lib/packages/fs.js`, as #4599 did elsewhere

```text
  P3 · [no ticket] replace `ROOT = path.resolve(__dirname, '..', '..')` at lib/packages/fs.js:18
       why       — the same fixed-path pattern broke the installed CLI twice (#4585: fit-grace
                   advice; #4599: layouts catalog completion). In the bundle, `__dirname` is
                   dist/, so `../..` points outside the package. Nothing breaks today: every
                   bundled caller passes its own root. The first one that relies on the
                   default reads the wrong folder.
       blocker   — switching to `pkgRootFrom(__dirname)` (lib/core/pkg-root.js) broke
                   test/unit/plugins/generated-registry.test.js. It copies fs.js into a
                   stand-in tree with no lib/core/pkg-root.js and no package.json, where the
                   walk would also land on another root.
       do        — give the fixture a package.json and pkg-root.js (or let it pass its root),
                   then switch ROOT to pkgRootFrom; cover a bundled default-root call in
                   test/integration/export/installed-package.test.js.
       done when — fs.js has no `'..', '..'`, generated-registry passes, and the installed
                   package test exercises the default root.
```
