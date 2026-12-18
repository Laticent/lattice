#!/usr/bin/env node
/**
 * Build the Lente library's consumable dist/ — the ESM entries + type
 * declarations that let ROOT CJS `require('@laticent/lente')` AND a plain
 * Node-ESM / bundler consumer `import '@laticent/lente'`.
 *
 *   docs/src/lib/lente/*.ts  (source, docs-side ESM/TS)
 *     →  docs/src/lib/lente/dist/index.mjs, apply.mjs   (the two entries, esbuild)
 *     →  docs/src/lib/lente/dist/chunk-<hash>.mjs     (the code both share, once)
 *     →  docs/src/lib/lente/dist/*.d.ts      (declarations, tsc)
 *
 * WHY: Lente's package.json already declares `main` → ./dist/index.mjs
 * and it is an npm-workspace member, but no build ever produced that dist/ — so
 * `require('@laticent/lente')` (and any npm publish) resolves a missing file.
 * This completes the library-shape recipe the Lente ADR always called for
 * (2026-07-13-lente-reader-lenses.md, following 2026-07-08-library-shape-cadenza-vetrina.md):
 * the `exports` map sends every consumer, `import` and `require` alike, to dist/index.mjs (ES modules only since 2026-11-23). Vitest
 * imports the TS SOURCE. The docs SITE does not: `@/lib/lente` is a directory import, and Vite
 * resolves it through this package's `module` field, so the Studio bundles dist/index.mjs, and a
 * source edit reaches the built site only after this build runs (`npm run build` runs it, and `npm install` through `prepare`; a
 * mid-session edit needs `npm run lente-lib:build`; engineering/gotchas/studio-playground.md
 * "A product change does not reach the e2e build"). Lente is the fourth spin-off sibling; this
 * makes it node-consumable and publishable like Cadenza and Vetrina.
 *
 * Bundler = the in-tree esbuild (dist/engineering/capabilities.md names it the house
 * bundler); declarations = `tsc --emitDeclarationOnly` (esbuild can't emit .d.ts).
 * No new bundler dependency (HARD RULE #15).
 *
 * The build itself is tools/lib/build-workspace-lib.js, one builder for every workspace
 * library; this script states only what is particular to this one.
 *
 * Flags:
 *   --check    Rebuild into a temp dir and diff the whole tree against the
 *              committed dist/. Exits 1 on drift (the freshness gate).
 *   --silent   Suppress the success log line.
 */

const { defineLibraryBuild } = require('./lib/build-workspace-lib.js');

defineLibraryBuild({
  name: 'lente',
  // Two entries, split: `applyOps` (the planner, the result check, the receipts) loads apart from
  // the index, so a host that only types never loads it, and the Doc's state (its class, id counter
  // and WeakMaps) lives once, in a chunk both import (followups.d/4119, retired by this split).
  entries: [
    { entry: 'index.ts', out: 'index' },
    { entry: 'apply.ts', out: 'apply' },
  ],
  splitting: true,
  target: 'node18',
  // As this library has always built: the node platform and bundler-mode declarations.
  platform: 'node',
  types: { module: 'esnext', moduleResolution: 'bundler', lib: null },
}).run();
