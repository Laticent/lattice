/**
 * The shared builder for a workspace library under docs/src/lib/<name>/: an ES-module bundle per
 * entry and `.d.ts` declarations into its gitignored `dist/`, or `--check` that `dist/` is current.
 *
 * ES modules only (owner ruling 2026-11-23, first-npm-release §9). There is no CommonJS copy:
 * the engine, which is CommonJS, loads these through Node's `require(esm)` (Node >=22.17, the
 * engines floor), and esbuild bundles them from the same `.mjs`. One build means one instance of
 * each library in a process and one set of types, which a CommonJS copy typed with the ES-module
 * `.d.ts` got wrong (TS1471 for a CommonJS TypeScript consumer).
 *
 * Extracted from tools/build-suono-lib.js so a NEW library is a few lines over this rather
 * than a ninth ~300-line copy. Every builder now runs on it: tavola, and the eight that were
 * ~300-line near-copies (cadenza, calco, lente, ftt, segno, suono, trama, vetrina), each of
 * which states only what is particular to it through the optional settings below. Each
 * setting defaults to what tavola, the first user, builds with, and each of the eight passes
 * the values its own copy used, so its dist/ is byte-for-byte what that copy built.
 * What every library shares:
 *
 * - Build into a scratch folder in the OS temp directory. When anything differs from `dist/`,
 *   the whole build is copied into a pid-suffixed sibling staging directory and its files are
 *   renamed into `dist/` one by one (`swapInto`), so `dist/` is never deleted or absent, and two
 *   concurrent runs never write into each other's staging (#2117). A dead run's staging is swept
 *   by pid on every build.
 * - Losing the swap to a concurrent run is not a failure when what landed is what we built: the
 *   build is deterministic, so equal trees mean the job is done.
 * - A rebuild that would change nothing touches nothing. The build goes to a scratch folder
 *   outside the repo first, and only output that differs from `dist/` is staged in the tree
 *   and swapped in. `npm pack` runs this through `prepack`, and test/unit/tools/
 *   package-nodenext-types.test.js packs every library while other unit tests walk
 *   docs/src/lib in parallel; deleting an unchanged `dist/` (or creating a `.dist.tmp-*`
 *   beside it) under them failed CI with ENOENT (#2613).
 */

const esbuild = require('esbuild');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { describeExit } = require('./spawn-exit');

const ROOT = path.resolve(__dirname, '..', '..');
const TSC = require.resolve('typescript/bin/tsc');
const STAGING_PREFIX = '.dist.tmp-';

/** Every `.ts` source under `dir`, tests and declarations excluded, sorted. */
function sourceFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'dist' || e.name.startsWith('.') || e.name === 'node_modules') continue;
      out.push(...sourceFiles(p));
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) {
      out.push(p);
    }
  }
  return out.sort();
}

function readTree(dir, base = dir) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      for (const [rel, contents] of readTree(full, base)) out.set(rel, contents);
    } else {
      out.set(path.relative(base, full), fs.readFileSync(full, 'utf8'));
    }
  }
  return out;
}

/** Symmetric: `extra:` covers a file present only in `have`. */
function diffTrees(want, have) {
  const drift = [];
  for (const [name, contents] of want) {
    if (!have.has(name)) drift.push(`missing: ${name}`);
    else if (have.get(name) !== contents) drift.push(`changed: ${name}`);
  }
  for (const name of have.keys()) if (!want.has(name)) drift.push(`extra: ${name}`);
  return drift;
}

// dist/ is never absent. It used to be removed and the staging tree renamed in its place, and an import of the
// package in that window failed ERR_MODULE_NOT_FOUND (a prepack rebuild under an `npm pack` while a test imported it:
// test/unit/core/lente-host.test.js, 4 rounds in 25 under load). A directory cannot be renamed over a non-empty one,
// so each staged file is renamed over its old copy instead: a reader sees either file whole. Files the build no
// longer writes go last. During the swap a reader can meet one new file beside an old one, never a missing one.
// A split build's shared chunks (`chunk-<hash>.mjs`, `spec.splitting`) go FIRST: an entry that imports a new chunk name
// must never land before that chunk does, or a reader of the new entry meets a missing file.
//
// A retry resumes where the last attempt stopped: a staged file already moved is skipped (it is in dist/ now), so one
// failed rename (EBUSY from a scanner on Windows) does not leave every later attempt failing on the first file. A path
// that changed kind between builds (a file where a folder was, or the reverse) is cleared before the rename lands.
const isChunk = (rel) => /^chunk-[^/\\]*\.mjs$/.test(rel);

function swapInto(staging, distDir, want) {
  fs.mkdirSync(distDir, { recursive: true });
  const order = [...want.keys()].sort((a, b) => Number(isChunk(b)) - Number(isChunk(a)));
  for (const rel of order) {
    const from = path.join(staging, rel);
    if (!fs.existsSync(from)) continue;
    const to = path.join(distDir, rel);
    clearWay(distDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  }
  for (const rel of readTree(distDir).keys()) if (!want.has(rel)) fs.rmSync(path.join(distDir, rel), { force: true });
}

/** Remove what stands in a file's way under `distDir`: a folder at its path, or a file where one of its parent folders goes. */
function clearWay(distDir, rel) {
  const parts = rel.split(path.sep);
  for (let i = 1; i < parts.length; i++) {
    const dir = path.join(distDir, ...parts.slice(0, i));
    if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory()) fs.rmSync(dir, { force: true });
  }
  const to = path.join(distDir, rel);
  if (fs.existsSync(to) && fs.statSync(to).isDirectory()) fs.rmSync(to, { recursive: true, force: true });
}

/** Move `staging`'s files into `distDir` (see `swapInto`), retrying a failed attempt up to four times. */
function installStaging(staging, distDir) {
  const want = readTree(staging);
  for (let attempt = 0; ; attempt++) {
    try {
      swapInto(staging, distDir, want);
      return;
    } catch (e) {
      let installed;
      try {
        installed = readTree(distDir);
      } catch {
        installed = null;
      }
      // Losing to a concurrent run that installed the same tree is not a failure: the build is deterministic.
      if (installed && !diffTrees(want, installed).length) return;
      if (attempt >= 4 || !fs.existsSync(staging)) throw e;
    }
  }
}

/**
 * Run tsc with `args` (stdio inherited, so a TypeScript error prints itself) and throw on failure. The message names
 * the cause tsc could not print: a signal (an OOM kill) or a failed start. `node` and `tsc` are seams for the tests.
 */
function emitDeclarations(args, { node = process.execPath, tsc = TSC } = {}) {
  const r = spawnSync(node, [tsc, ...args], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`tsc declaration emit failed: ${describeExit(r)}`);
}

/**
 * @param {object} spec
 * @param {string} spec.name       the folder under docs/src/lib/, e.g. 'tavola'
 * @param {{ entry: string, out: string }[]} spec.entries  source path (relative to the
 *   library) and output basename, e.g. { entry: 'adapters/trystero.ts', out: 'trystero' }
 * @param {string[]} [spec.external]  bare packages left as imports (peer dependencies)
 * @param {string[]} [spec.exclude]  source paths (relative to the library) left out of the declarations:
 *   a test helper with a non-test name, which imports node: modules the library itself may not
 * @param {'node'|'neutral'|'browser'} [spec.platform]
 * @param {string} [spec.script]   the npm script that rebuilds it, named in messages
 * @param {string} [spec.target]   esbuild's target (default es2022). A library whose functions
 *   ship as `fn.toString()` source (calco, trama) needs es2022 so nothing is lowered into a
 *   helper outside a function.
 * @param {Record<string, string>} [spec.alias]  esbuild aliases: a sibling library inlined
 *   from SOURCE, so this build never waits on that library's dist/ (builders run in parallel)
 * @param {(entry: string) => string} [spec.banner]  the banner for one entry's bundles
 *   (default: one banner naming docs/src/lib/<name>/*.ts)
 * @param {{ module: string, moduleResolution: string, lib?: string | null }} [spec.types]
 *   tsc's module settings for the declarations (default nodenext, with lib es2022,dom;
 *   `lib: null` passes no --lib)
 * @param {boolean} [spec.outfile]  write each bundle with esbuild's `outfile`, as the eight
 *   older copies did. The bytes differ only in a name: esbuild calls a CJS bundle's export
 *   object after the FILE that way (`index_exports`) and after the folder otherwise
 *   (`tavola_exports`). Kept so those eight dists stay byte-identical.
 * @param {() => Promise<void> | void} [spec.preflight]  runs before anything is built; it
 *   exits the process itself to refuse (segno refuses a stale generated grammar)
 * @param {boolean} [spec.splitting]  build every entry in ONE esbuild call with code splitting, so
 *   code two entries share lands once, in a `chunk-<hash>.mjs` both import. A library whose state
 *   must be one instance across its entries needs it: Lente's `./apply` entry takes the Doc that its
 *   `.` entry made (one class, one WeakMap of fingerprints). The banner is then `banner()`, one for
 *   every file, and `outfile` does not apply. Off by default, so no other library's dist/ changes.
 */
function defineLibraryBuild(spec) {
  const LIB_DIR = path.join(ROOT, 'docs', 'src', 'lib', spec.name);
  const DIST_DIR = path.join(LIB_DIR, 'dist');
  const tag = `[build-${spec.name}-lib]`;
  const script = spec.script ?? `${spec.name}-lib:build`;
  const banner =
    spec.banner ??
    (() => `/* Auto-generated by tools/build-${spec.name}-lib.js — DO NOT EDIT.\n` + `   Source: docs/src/lib/${spec.name}/*.ts. Rebuild: npm run ${script} */`);
  const types = spec.types ?? { module: 'nodenext', moduleResolution: 'nodenext', lib: 'es2022,dom' };

  // The settings every bundle shares. ES modules only (see the header).
  const common = {
    bundle: true,
    format: 'esm',
    platform: spec.platform ?? 'neutral',
    target: [spec.target ?? 'es2022'],
    external: spec.external ?? [],
    minify: false,
    legalComments: 'none',
    // Pin the TS config INLINE so esbuild never auto-discovers docs/tsconfig.json, whose
    // `extends astro/...` resolves in some environments and not others: an empty raw
    // config makes the emitted bytes the same everywhere.
    tsconfigRaw: '{}',
    ...(spec.alias ? { alias: spec.alias } : {}),
    logLevel: 'silent',
  };

  // One esbuild call per entry: with no code splitting it is the same bundle a multi-entry call
  // writes, and it lets each entry carry its own banner. With `splitting`, one call for all of
  // them, so the code they share is written once (see `spec.splitting`).
  async function buildBundles(outDir) {
    if (spec.splitting) {
      await esbuild.build({
        ...common,
        entryPoints: Object.fromEntries(spec.entries.map((e) => [e.out, path.join(LIB_DIR, e.entry)])),
        outdir: outDir,
        outExtension: { '.js': '.mjs' },
        splitting: true,
        chunkNames: 'chunk-[hash]',
        banner: { js: banner() },
      });
      return;
    }
    for (const e of spec.entries) {
      await esbuild.build({
        ...common,
        ...(spec.outfile
          ? { entryPoints: [path.join(LIB_DIR, e.entry)], outfile: path.join(outDir, `${e.out}.mjs`) }
          : { entryPoints: { [e.out]: path.join(LIB_DIR, e.entry) }, outdir: outDir, outExtension: { '.js': '.mjs' } }),
        banner: { js: banner(e.entry) },
      });
    }
  }

  function buildTypes(outDir) {
    emitDeclarations([
      '--declaration', '--emitDeclarationOnly', '--outDir', outDir, '--rootDir', LIB_DIR,
      '--module', types.module, '--moduleResolution', types.moduleResolution, '--target', 'es2022',
      // A sibling library resolves to its TypeScript source through the repo-only
      // `@laticent/source` export condition, never through its built `types`, which a fresh
      // checkout has not built yet (Cadenza reads @laticent/battuta before ftt's dist/ exists).
      '--customConditions', '@laticent/source',
      '--strict', '--skipLibCheck', ...(types.lib === null ? [] : ['--lib', types.lib ?? 'es2022,dom']),
      ...sourceFiles(LIB_DIR).filter((f) => !(spec.exclude ?? []).includes(path.relative(LIB_DIR, f).split(path.sep).join('/'))),
    ]);
  }

  async function buildInto(outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    await buildBundles(outDir);
    buildTypes(outDir);
  }

  function sweepStaleStaging() {
    let entries;
    try {
      entries = fs.readdirSync(LIB_DIR);
    } catch {
      return;
    }
    for (const name of entries) {
      if (!name.startsWith(STAGING_PREFIX)) continue;
      const pid = Number(name.slice(STAGING_PREFIX.length));
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
      try {
        process.kill(pid, 0);
        continue; // still running
      } catch (e) {
        if (e.code === 'EPERM') continue; // exists, not ours
      }
      fs.rmSync(path.join(LIB_DIR, name), { recursive: true, force: true });
    }
  }

  async function main(argv = process.argv.slice(2)) {
    const check = argv.includes('--check');
    const silent = argv.includes('--silent') || check;
    if (spec.preflight) await spec.preflight();
    if (check) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `${spec.name}-lib-`));
      try {
        await buildInto(tmp);
        const drift = diffTrees(readTree(tmp), readTree(DIST_DIR));
        if (drift.length) {
          console.error(`${tag} STALE — run \`npm run ${script}\`:\n  ${drift.join('\n  ')}`);
          process.exit(1);
        }
        if (!silent) console.log(`${tag} up to date.`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      return;
    }
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `${spec.name}-lib-`));
    const staging = path.join(LIB_DIR, `${STAGING_PREFIX}${process.pid}`);
    try {
      sweepStaleStaging();
      await buildInto(scratch);
      let current = null;
      try {
        current = readTree(DIST_DIR);
      } catch {
        // no dist/ yet
      }
      if (current && !diffTrees(readTree(scratch), current).length) {
        if (!silent) console.log(`${tag} ${path.relative(ROOT, DIST_DIR)}/ is already current; left it untouched.`);
        return;
      }
      // Staging stays in LIB_DIR, beside dist/, so the final rename never crosses filesystems.
      fs.rmSync(staging, { recursive: true, force: true });
      fs.cpSync(scratch, staging, { recursive: true });
      installStaging(staging, DIST_DIR);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
      fs.rmSync(staging, { recursive: true, force: true });
    }
    if (!silent) {
      console.log(`${tag} wrote ${path.relative(ROOT, DIST_DIR)}/ (${[...readTree(DIST_DIR).keys()].join(', ')})`);
    }
  }

  return {
    main,
    run() {
      main().catch((e) => {
        console.error(`${tag} failed:`, e.message);
        process.exit(1);
      });
    },
  };
}

module.exports = { defineLibraryBuild, diffTrees, readTree, installStaging, emitDeclarations };
