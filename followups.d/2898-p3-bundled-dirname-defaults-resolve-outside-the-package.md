---
origin: 2898
priority: P3
recorded: 2026-10-25
area: infra
severity: low
swimlane: engineering/decisions/2026-09-13-bundle-era-skew.md
source: https://github.com/Laticent/feybon/pull/2898
---

# Other `__dirname` defaults inlined into dist/feybon.js resolve outside the package

why now   — PR #2898 fixed one of these (`loadAll()` walked `dist/`). The checker found the same pattern
            in files esbuild inlines into the CLI bundle, where `__dirname` is `dist/`, not the source folder.
found     — `lib/authoring/lint.js:77` `paletteNames()` defaults to `__dirname/../../palettes`, which in the
            bundle is outside the package, so the bundle's lint vocabulary has no palette names (the CLI reads
            only `unknown-class` findings today, so nothing visible was shown). `lib/palette/files.js:16`
            `ROOT_THEMES` and `lib/packages/fs.js:18` `ROOT` have the same shape, but every bundled caller passes
            a path. (`loadAll` is pinned by `test/unit/components/loader-bundle-root.test.js`; the old
            `lib/core/marp-fidelity.js` row is gone, as that file no longer exists.)
fixed     — #4599 moved `lib/cli/fit-grace.js` (the installed CLI's overflow advice, #4585) and
            `lib/layouts/catalog.js` (tab completion of plugin docs) to `pkgRootFrom`.
blocker   — switching `fs.js` to `pkgRootFrom` breaks `test/unit/plugins/generated-registry.test.js`: it copies
            `lib/packages` into a temp tree with no `lib/core/pkg-root.js` and no `package.json`. Give that
            fixture both (or have it pass its root) first, then switch, and cover a bundled default-root call in
            `test/integration/export/installed-package.test.js`.
where     — resolve each through `pkgRootFrom` (`lib/core/pkg-root.js`), as `SCHEMA_PATH` and `loadAll` do.
done when — no inlined module resolves a package file from a bare `__dirname`, or each one says why it is safe.
verify    — run the bundled CLI from an installed copy and show the palette vocabulary is filled.
