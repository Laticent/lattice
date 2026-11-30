---
"@laticent/lattice": minor
---

`import { render } from '@laticent/lattice'` now works, and in Node `require('@laticent/lattice')` returns the same engine object as before.

The package's root and `./engine` entry is now an ES module, `lib/engine/index.mjs`, in front of the CommonJS engine. It names every engine export (`createEngine`, `render`, `geometry`, `paneOrientations`, `addThemes`, `hasTheme`, `languages`, `referenceTargets`, `stripDebugAttrs`), keeps `import lattice from '@laticent/lattice'` as the engine object, and exports that object as `'module.exports'`, so `require()` returns it unchanged. `main` still names the CommonJS file. The known limits are in the 1.0 release notes, "Using the engine from code": a `require` racing an `import` of the package throws; an esbuild-bundled CommonJS consumer gets the read-only namespace, and a Rollup-bundled one sees two extra keys; deleting the package from `require.cache` no longer reloads it; and Jest cannot load the package in either mode.
