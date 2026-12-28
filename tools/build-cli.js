#!/usr/bin/env node
/**
 * Build the distributable emulator CLI bundle.
 *
 *   feybon.js  →  dist/feybon.js
 *
 * The repo-root `feybon.js` is the SOURCE (tests, tools, and
 * `node feybon.js` run it in place). The committed
 * `dist/feybon.js` is the published artifact: it is the
 * package `bin`, so an `npm install` / `npx @laticent/feybon` consumer runs
 * the bundle, not the loose source. This mirrors the runtime split
 * (lib/runtime/index.js → dist/feybon-runtime.js).
 *
 * Bundling inlines the local graph — lib/core, lib/transformers,
 * lib/layouts/**, lib/integrations, package.json — into
 * one file so the published bin doesn't depend on the engine source tree
 * being present. node_modules deps stay EXTERNAL (`packages: 'external'`):
 * the CLI shells out to chromium / mmdc and `require()`s katex,
 * highlight.js, function-plot, puppeteer at runtime — those resolve from
 * the consumer's node_modules, exactly as the loose source does.
 *
 * Path resolution: the source uses a package-root walk (PKG_ROOT) rather
 * than __dirname for palettes/, dist/feybon.css, and node_modules/.bin, so
 * the same code locates its assets whether it runs from the repo root or
 * from dist/. See feybon.js.
 *
 * Flags:
 *   --check    Build to a temp file beside the output and byte-diff it
 *              against the committed dist/feybon.js. Exits 1 on
 *              drift. Used by the bundle-freshness pre-commit hook + CI.
 *   --silent   Suppress the success log line (implied by --check).
 *
 * Target: node22 (package.json engines `>=22`).
 */

const esbuild = require('esbuild');
const { lastraClosure } = require('./lib/lastra-closure.js');
const path    = require('path');
const fs      = require('fs');
const { execSync } = require('child_process');

const ROOT     = path.resolve(__dirname, '..');
const ENTRY    = path.join(ROOT, 'feybon.js');
const OUT_FILE = path.join(ROOT, 'dist', 'feybon.js');
const MIN_FILE = path.join(ROOT, 'dist', 'feybon-min.js');

const argv   = process.argv.slice(2);
const check  = argv.includes('--check');
const silent = argv.includes('--silent') || check;

// `packages: 'external'`, except the workspace libraries in INLINE_PACKAGES.
const INLINE_PACKAGES = ['@laticent/trama', '@laticent/calco', '@laticent/segno', '@laticent/battuta', '@laticent/cadenza', '@laticent/mosaico', '@laticent/fluido', '@laticent/squadra', '@laticent/lastra'];

function inlineWorkspaceLibs() {
  return {
    name: 'inline-workspace-libs',
    setup(build) {
      build.onResolve({ filter: /^[^./]/ }, (args) => {
        const bare = args.path;
        // A Windows absolute path (`C:\…`, the entry point itself) starts with neither `.` nor
        // `/`, so the filter took it for a package and marked the entry external (#2459).
        if (args.kind === 'entry-point' || path.isAbsolute(bare)) return undefined;
        if (INLINE_PACKAGES.some((p) => bare === p || bare.startsWith(`${p}/`))) return undefined;
        return { path: bare, external: true };
      });
    },
  };
}

const BUILD_OPTIONS = {
  entryPoints: [ENTRY],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: ['node22'],
  // Keep every bare import external — the CLI's deps (katex, highlight.js,
  // function-plot, puppeteer) and node builtins resolve at runtime from the
  // install's node_modules, the same way the loose source resolves them.
  // Only the local relative graph (./lib, ./package.json) is
  // inlined, plus the workspace libraries below.
  // One exception: the workspace libraries the export path draws with
  // (`@laticent/trama`, the graph-chart kernel and pipeline) are INLINED. They
  // resolve in the repo only through the workspace symlink and are not in
  // `dependencies`, so leaving them external made an install without the
  // symlink throw inside the flowchart script builder, which the CLI swallows:
  // every flowchart exported as its fallback tiles, silently.
  // lastraClosure first: one copy of the image library, inside its own closure, for `require` and `import` alike.
  // An ES build is scope-hoisted and its top-level names (`info`, `view`, …) made esbuild rename same-named locals
  // across the bundle, including functions an export ships as `toString()` source (tools/lib/lastra-closure.js).
  plugins: [lastraClosure(), inlineWorkspaceLibs()],
  // No source map (#4586). Inline, it was three quarters of the file, about 7.5 MB of the npm download, and added
  // about 0.2 s to every run. Node reads it only under `--enable-source-maps`. The bundle is not minified, so a
  // stack trace names the real function, and esbuild's `// lib/…` line above each module names its source file.
  // The installed-package test fails on an inline map in the tarball.
  // esbuild is deterministic: identical sources rebuild byte for byte, which the --check diff relies on.
  sourcemap: false,
  minify: false,
  legalComments: 'inline',
  // The CLI hashbang lives at the top of the source entry; esbuild preserves
  // it as the first line. This banner lands just beneath it.
  banner: {
    js: `/* Auto-generated by tools/build-cli.js — DO NOT EDIT.\n   Source: feybon.js (+ inlined lib/**).\n   Rebuild: npm run cli:build\n   SPDX-License-Identifier: AGPL-3.0-only\n   Copyright (c) 2025-2026 Laticent\n*/`,
  },
};

// Minified twin: same CJS bundle, compressed, no source map. The shebang
// is preserved by esbuild so it stays directly runnable; the published
// bin remains the unminified file (the debug surface) — the -min.js
// is the lean install/CDN variant.
const MIN_OPTIONS = {
  ...BUILD_OPTIONS,
  sourcemap: false,
  minify: true,
  legalComments: 'none',
  banner: { js: `/*! feybon-min.js — generated by tools/build-cli.js, do not edit. SPDX-License-Identifier: AGPL-3.0-only. (c) 2025-2026 Laticent */` },
};

async function buildOnce(outFile, minFile) {
  await esbuild.build({ ...BUILD_OPTIONS, outfile: outFile });
  await esbuild.build({ ...MIN_OPTIONS, outfile: minFile });
  // Both carry the CLI shebang and must be executable.
  fs.chmodSync(outFile, 0o755);
  fs.chmodSync(minFile, 0o755);
}

async function main() {
  if (check) {
    // Written beside the real output, under a name .gitignore covers in case the check is killed.
    const tmp = `${OUT_FILE}.check.tmp`;
    const minTmp = `${MIN_FILE}.check.tmp`;
    let exitCode = 0;
    try {
      await buildOnce(tmp, minTmp);
      for (const [real, fresh] of [[OUT_FILE, tmp], [MIN_FILE, minTmp]]) {
        try {
          execSync(`diff -q "${real}" "${fresh}"`, { stdio: 'pipe' });
        } catch (_e) {
          console.error(`✗ dist/${path.basename(real)} is stale relative to feybon.js`);
          console.error('  Run: npm run cli:build');
          console.error('  Bypass (last resort): git commit --no-verify');
          exitCode = 1;
        }
      }
    } finally {
      for (const f of [tmp, minTmp]) { try { fs.unlinkSync(f); } catch (_e) { /* best effort */ } }
    }
    process.exit(exitCode);
  }

  await buildOnce(OUT_FILE, MIN_FILE);
  if (!silent) {
    const bytes = fs.statSync(OUT_FILE).size;
    const minBytes = fs.statSync(MIN_FILE).size;
    console.log(
      `[build-cli] ${path.relative(ROOT, OUT_FILE)} (${(bytes / 1024).toFixed(1)} KB) + ` +
        `${path.relative(ROOT, MIN_FILE)} (${(minBytes / 1024).toFixed(1)} KB)`,
    );
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
