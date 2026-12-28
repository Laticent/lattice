/**
 * Integration: the package as `npm i @laticent/feybon` installs it renders a deck.
 *
 * In this repo every package is installed and every workspace library is symlinked, so code
 * that loads an undeclared package still works here and breaks for every consumer. That is
 * how the installed CLI shipped exiting with `Cannot find module '@laticent/segno/read'`
 * (followup 2577-p1, fixed by the 1.0 packaging work). This builds the install a consumer
 * would get, without the network:
 *
 * - the engine's files are exactly the tarball's: `tools/stage-engine-package.js` stages the
 *   publish folder `packages/feybon/` as its `prepack` does, and `npm pack --dry-run --json`
 *   there lists what ships. So are the workspace libraries it depends on, copied into a scratch
 *   node_modules;
 * - every other entry in that node_modules is a link to the repo's copy of a package the engine
 *   DECLARES in `dependencies` or `optionalDependencies`, and nothing else. A require from the
 *   copied files resolves only through that folder, so an undeclared package fails as it would
 *   after a real install. One assertion proves the harness has that property (a devDependency
 *   does not resolve), or the rest would prove nothing.
 *
 * The full registry install is the recipe in RELEASE.md §The distribution contract; it needs
 * the network and ~250 downloads, which this tier should not pay per PR.
 *
 * The deck carries a `columns ratio-50-50` slide on purpose: the modifier is what sends the CLI
 * through the deck linter and the layout loader (followup 2779-p3).
 *
 * Slow tier: two `npm pack` listings and two CLI renders. See engineering/pipeline.md.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
// The engine publishes from packages/feybon/ (the root is a private workspace root).
const stager = require('../../../tools/stage-engine-package.js');
const { GANTT, FM } = require('../../helpers/fit-grace-deck.js');
const PKG = JSON.parse(fs.readFileSync(path.join(stager.PKG_DIR, 'package.json'), 'utf8'));
const LIBS = Object.keys(PKG.dependencies).filter((n) => n.startsWith('@laticent/'));
const TIMEOUT = 600000;

/** What `npm pack` would build for the package in `dir`: its files and the tarball's size in bytes. */
function packed(dir) {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
  // npm still runs `prepare` for a directory and its build logs share stdout; the JSON is last.
  const json = JSON.parse(out.slice(out.lastIndexOf('\n[') + 1));
  return { files: json[0].files.map((f) => f.path), size: json[0].size };
}

/**
 * The most the engine's tarball may weigh, in bytes (#4586). It weighed 38.3 MB while two bundles carried inline
 * source maps, and nothing noticed. The room above today's size is for ordinary growth. If this fails, find what
 * grew (`npm pack --dry-run` in packages/feybon lists every file) before you raise the number.
 */
const MAX_PACKED_BYTES = 27_200_000;
/** An inline source map, the way every bundler writes one. */
const INLINE_MAP = /[#@] sourceMappingURL=data:/;

/** Copy what `npm pack` ships from `srcDir` into `destDir`; returns the packed paths and the tarball's size. */
function copyPackage(srcDir, destDir) {
  const { files, size } = packed(srcDir);
  for (const rel of files) {
    const to = path.join(destDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(srcDir, rel), to);
  }
  return { files, size };
}

/**
 * Paths of the fleet's own process that must never reach npm. The command-center kit is bound
 * for its own Laticent/cabina repository (tools/build-kit-repos.mjs), and the 1.0 readiness
 * refresh (#4410) found 59 of its files in the tarball. The rest are the fleet's working folders:
 * not shipped today, named so a new `files` entry cannot start shipping them.
 */
const INTERNAL_FLEET = [
  /^dist\/command-center-kit\//,
  /^dist\/engineering\//,
  /^engineering\//,
  /^(handoffs|followups)\.d\//,
  /^\.claude\//,
  /(^|\/)cabina\//, // at any depth on purpose: Cabina is the fleet's kit wherever it sits
];
/**
 * Build output that only this repository reads, so an install would download it for nothing (#4586): the website's
 * preview runtime and glow bake (docs/scripts/sync-playground-assets.mjs), the ui kit's demo site (it ships through
 * Laticent/kits; the kit itself, dist/ui-kit/ui/, stays), and the sheets the Marp kit and Export to Marp are built from (tools/build-marp-kit.js,
 * tools/export-marp.js, the Studio). Nothing the package runs opens them.
 */
const REPO_ONLY_BUILD = [
  /^dist\/ui-kit\/site\//,
  /^dist\/feybon-vscode[^/]*$/,
  /^dist\/feybon-marp-min\.(css|json)$/,
  /^dist\/feybon-runtime-preview-min\.js$/,
  /^dist\/feybon-glow-bake-min\.js$/,
];
const internalFleetPaths = (files) => files.filter((f) => INTERNAL_FLEET.some((re) => re.test(f)));

describe('export: an installed @laticent/feybon renders with only what it declares', () => {
  let dir;
  let nm;
  let engineFiles;
  let engineSize;
  const deck = () => path.join(dir, 'deck.md');

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-installed-'));
    nm = path.join(dir, 'node_modules');
    // Staged into this test's own folder, not packages/feybon/, so a suite running beside it
    // never walks a half-staged copy of lib/.
    const staged = path.join(dir, 'staged');
    fs.mkdirSync(staged);
    fs.copyFileSync(stager.MANIFEST, path.join(staged, 'package.json'));
    stager.stage(stager.stagedEntries(), staged);
    ({ files: engineFiles, size: engineSize } = copyPackage(staged, path.join(nm, '@laticent', 'feybon')));
    fs.rmSync(staged, { recursive: true, force: true });
    for (const lib of LIBS) {
      copyPackage(path.dirname(require.resolve(`${lib}/package.json`, { paths: [ROOT] })), path.join(nm, lib));
    }
    const declared = [...Object.keys(PKG.dependencies), ...Object.keys(PKG.optionalDependencies ?? {})];
    for (const name of declared) {
      if (name.startsWith('@laticent/')) continue;
      const real = path.join(ROOT, 'node_modules', name);
      if (!fs.existsSync(real)) continue; // an optional dependency this machine skipped
      fs.mkdirSync(path.dirname(path.join(nm, name)), { recursive: true });
      fs.symlinkSync(fs.realpathSync(real), path.join(nm, name), 'dir');
    }
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true }));
    fs.writeFileSync(deck(), [
      '---\npalette: indaco\n---',
      '## Revenue grew\n\n- EMEA leads\n- APAC holds',
      '## A formula\n\n$$ \\sigma(x) = \\frac{1}{1 + e^{-x}} $$',
      '## A diagram\n\n```mermaid\nflowchart LR\n  A --> B\n```',
      // A pane slide with a split modifier. `ratio-50-50` is not a layout or reserved name, so
      // the CLI runs the deck linter to check it, which loads every layout manifest. The
      // bundled loader once walked `dist/` for them, read `dist/styles/manifest.json` as one and
      // threw (followup 2779-p3); a deck of plain classes never reached that code.
      '<!-- @meta{layout=columns, class=ratio-50-50} -->\n\n## Two panes\n\n<!-- @meta{pane=content} -->\n\n- Left pane\n\n<!-- @meta{pane=content} -->\n\n- Right pane',
    ].join('\n\n---\n\n'));
  });

  after(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const nodeIn = (code) => spawnSync(process.execPath, ['-e', code], { cwd: dir, encoding: 'utf8' });
  const render = (out) => spawnSync(
    process.execPath,
    [path.join(nm, '@laticent', 'feybon', PKG.bin.feybon), deck(), path.join(dir, out), '--quiet'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT },
  );

  test('the tarball ships no build output that only the repository reads', { timeout: TIMEOUT }, () => {
    assert.ok(engineFiles.includes('dist/feybon.js'), 'the packed list is empty or wrong, so this check would pass vacuously');
    const built = fs.readdirSync(path.join(ROOT, 'dist'), { recursive: true }).map((f) => `dist/${f.split(path.sep).join('/')}`);
    for (const re of REPO_ONLY_BUILD) assert.ok(built.some((f) => re.test(f)), `${re} matches nothing in dist/: run \`npm run build\`, or drop the pattern if the build no longer writes it`);
    const shipped = engineFiles.filter((f) => REPO_ONLY_BUILD.some((re) => re.test(f)));
    assert.deepEqual(shipped, [], 'the npm tarball carries files only the repository reads: add a negated entry to packages/feybon/package.json "files"');
  });

  test('the tarball ships no internal fleet path', { timeout: TIMEOUT }, () => {
    // The probe proves the filter can fail: a real kit path is caught, an engine path is not.
    assert.deepEqual(internalFleetPaths(['dist/command-center-kit/README.md', 'dist/feybon.js']), ['dist/command-center-kit/README.md']);
    assert.ok(engineFiles.includes('dist/feybon.js'), 'the packed list is empty or wrong, so this check would pass vacuously');
    // Every pattern names a path the repository really has, so a mistyped one cannot pass silently.
    // The dist/ patterns need a full build (CI builds first). When the kit build leaves this repo, drop its pattern.
    const repo = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
      .concat(fs.readdirSync(path.join(ROOT, 'dist'), { recursive: true }).map((f) => `dist/${f.split(path.sep).join('/')}`));
    for (const re of INTERNAL_FLEET) assert.ok(repo.some((f) => re.test(f)), `${re} matches no path in the repository`);
    assert.deepEqual(internalFleetPaths(engineFiles), [], 'internal fleet files are in the npm tarball: add a negated entry to packages/feybon/package.json "files"');
  });

  test('the tarball stays under its size cap and carries no inline source map', { timeout: TIMEOUT }, () => {
    assert.ok(engineSize > 5_000_000, `npm pack reported ${engineSize} bytes, so the cap would pass vacuously`);
    // The probe is assembled, so this file never matches its own pattern.
    assert.match(['//# sourceMapping', 'URL=data:application/json;base64,e30='].join(''), INLINE_MAP);
    const pkg = path.join(nm, '@laticent', 'feybon');
    const mapped = engineFiles.filter((f) => /\.(js|mjs|cjs|css)$/.test(f) && INLINE_MAP.test(fs.readFileSync(path.join(pkg, f), 'utf8')));
    assert.deepEqual(mapped, [], 'these files carry an inline source map, which every install downloads');
    assert.ok(engineSize <= MAX_PACKED_BYTES, `the tarball is ${engineSize} bytes; the cap is ${MAX_PACKED_BYTES}`);
  });

  test('the harness hides what the package does not declare', { timeout: TIMEOUT }, () => {
    const r = nodeIn("require.resolve('lefthook', { paths: [require.resolve('@laticent/feybon/package.json')] })");
    assert.notEqual(r.status, 0, 'a devDependency resolved from the installed package, so this harness cannot catch a missing one');
  });

  // The CLI reads its version through lib/core/pkg-root.js engineManifestPath: in the repository
  // that is packages/feybon/package.json, installed it is the package's own manifest.
  test('the installed CLI reports the published version', { timeout: TIMEOUT }, () => {
    const r = spawnSync(process.execPath, [path.join(nm, '@laticent', 'feybon', PKG.bin.feybon), '--version'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `feybon ${PKG.version}`);
  });

  test('the engine loads from the package root', { timeout: TIMEOUT }, () => {
    const r = nodeIn("require('@laticent/feybon')");
    assert.equal(r.status, 0, `require('@laticent/feybon') failed:\n${r.stderr}`);
  });

  // 1.0 ships one name per thing (#3776): the root is the engine, `palettes/` the palettes,
  // `layouts.json` the catalog. The duplicate and leaked paths must not resolve.
  test('the retired subpaths are not exported (failing arm of the export map)', { timeout: TIMEOUT }, () => {
    for (const spec of ['@laticent/feybon/engine', '@laticent/feybon/palette/cuoio.css', '@laticent/feybon/dist/feybon-emoji.css', '@laticent/feybon/dist/docs/layouts.json', '@laticent/feybon/palettes/README.md']) {
      const r = nodeIn(`require.resolve(${JSON.stringify(spec)})`);
      assert.notEqual(r.status, 0, `${spec} still resolves`);
      assert.match(r.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/, spec);
    }
    for (const spec of ['@laticent/feybon/palettes/cuoio.css', '@laticent/feybon/palettes/cuoio.slides.css', '@laticent/feybon/palettes/cuoio.palette.css', '@laticent/feybon/palettes/cuoio.manifest.json', '@laticent/feybon/layouts.json']) {
      const r = nodeIn(`require.resolve(${JSON.stringify(spec)})`);
      assert.equal(r.status, 0, `${spec} does not resolve:\n${r.stderr}`);
    }
  });

  // The themes guide's Node recipe ("Using a palette in a web app"), run on the tarball: register the engine and
  // the theme files, render a dark slide. Registering the token-only `palettes/<name>.css` instead composed 11 KB with
  // no layout CSS and no error (the #3806 checker's finding), so this asserts the engine CSS is in the output.
  test("the themes guide's addThemes recipe renders with the engine's CSS", { timeout: TIMEOUT }, () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', [
      "import fs from 'node:fs';",
      "import { createRequire } from 'node:module';",
      "import engine from '@laticent/feybon';",
      "const require = createRequire(import.meta.url);",
      "const read = (spec) => fs.readFileSync(require.resolve(spec), 'utf8');",
      "engine.addThemes([",
      "  { name: 'feybon', css: read('@laticent/feybon/css') },",
      "  { name: 'cuoio', css: read('@laticent/feybon/palettes/cuoio.palette.css') },",
      "  { name: 'cuoio-dark', css: read('@laticent/feybon/palettes/cuoio-dark.palette.css') },",
      "]);",
      "const { css } = engine.render('# Hello', 'cuoio-dark');",
      "process.stdout.write(String(css.length));",
    ].join('\n')], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Number(r.stdout) > 200_000, `the recipe composed ${r.stdout} bytes of CSS: the engine's own CSS is missing`);
  });

  // The root import is a library import. It once resolved to the CLI bundle, which parsed the
  // HOST's argv, printed the usage text and called process.exit(1) inside the program that
  // imported it (followup 2601-p1). The marker line proves the require RETURNED: an exit
  // inside it never reaches the write, even if some later version exited 0.
  test('the root import is the engine and returns to its caller (require and import)', { timeout: TIMEOUT }, () => {
    const cjs = nodeIn([
      "const root = require('@laticent/feybon');",
      "if (typeof root.createEngine !== 'function') throw new Error('root is not the engine');",
      "if (typeof root.render !== 'function') throw new Error('root has no render()');",
      "process.stdout.write('RETURNED');",
    ].join('\n'));
    assert.equal(cjs.status, 0, `require('@laticent/feybon') did not return cleanly:\n${cjs.stdout}${cjs.stderr}`);
    assert.equal(cjs.stdout, 'RETURNED', `require('@laticent/feybon') printed to stdout:\n${cjs.stdout}`);
    const esm = spawnSync(process.execPath, ['--input-type=module', '-e', [
      "const root = await import('@laticent/feybon');",
      "if (typeof root.default.createEngine !== 'function') throw new Error('import is not the engine');",
      "if (typeof root.default.render !== 'function') throw new Error('import has no render()');",
      "process.stdout.write('RETURNED');",
    ].join('\n')], { cwd: dir, encoding: 'utf8' });
    assert.equal(esm.status, 0, `import('@laticent/feybon') did not return cleanly:\n${esm.stdout}${esm.stderr}`);
    assert.equal(esm.stdout, 'RETURNED');
  });

  // The root is an ES module in front of the CommonJS engine (lib/engine/index.mjs; owner, 2026-11-30).
  // A consumer's `import { render }` must find every name, and `require` must return the same object
  // with the same names. test/unit/engine/package-entry.test.js holds the same contract on the source
  // tree, on node 22 and 24; this arm holds it on the files the tarball ships.
  test('import names every engine export, and require returns the same object', { timeout: TIMEOUT }, () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', [
      "import { createRequire } from 'node:module';",
      "import * as ns from '@laticent/feybon';",
      "import { render, geometry, addThemes, hasTheme, languages, createEngine } from '@laticent/feybon';",
      "const required = createRequire(import.meta.url)('@laticent/feybon');",
      "if (required !== ns.default) throw new Error('require and import return different objects');",
      "if (render !== required.render || createEngine !== required.createEngine) throw new Error('a named export is not the engine function');",
      "for (const f of [geometry, addThemes, hasTheme, languages]) if (f === undefined) throw new Error('a named export is missing');",
      "const names = (o) => Object.keys(o).filter((k) => k !== 'default' && k !== 'module.exports').sort().join(',');",
      "if (names(ns) !== Object.keys(required).sort().join(',')) throw new Error('names differ: import ' + names(ns) + ' / require ' + Object.keys(required).sort());",
      "process.stdout.write('SAME');",
    ].join('\n')], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, `the installed entry broke the require/import contract:\n${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, 'SAME');
  });

  // THE SHAPE THE NODE FLOOR EXISTS FOR (engineering/development/setup.md §Node). An ES module imports a CommonJS
  // file that requires the package BEFORE it imports the package itself. Node 22.13 and 22.14 throw
  // ERR_REQUIRE_CYCLE_MODULE here; 22.15 and 22.16 hand the CommonJS file `undefined`. The arm above loads in
  // the other order and passes on all of them, so only this one fails below the floor. CI runs this file on
  // the floor (ci.yml, integration shard 2), where it must pass.
  test('an ES module that imports a CommonJS requirer first gets the same engine', { timeout: TIMEOUT }, () => {
    fs.writeFileSync(path.join(dir, 'floor-dep.cjs'), "module.exports = require('@laticent/feybon');\n");
    fs.writeFileSync(path.join(dir, 'floor-main.mjs'), [
      "import dep from './floor-dep.cjs';",
      "import feybon from '@laticent/feybon';",
      "if (dep !== feybon) throw new Error('the CommonJS requirer got ' + typeof dep + ', not the engine');",
      "process.stdout.write('SAME');",
    ].join('\n'));
    const r = spawnSync(process.execPath, ['floor-main.mjs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, `Node ${process.version} broke the CommonJS-first load (is it below engines.node?):\n${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, 'SAME');
  });

  test('the CLI bundle is the bin, not an import path', { timeout: TIMEOUT }, () => {
    const r = nodeIn("require('@laticent/feybon/min')");
    assert.notEqual(r.status, 0, "require('@laticent/feybon/min') resolved, so the CLI bundle is still importable");
    assert.match(r.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/);
  });

  // Shell completion's fast path runs lib/cli/complete.js straight from the install, outside the
  // bundle, so every file it loads must ship and resolve with only what the package declares.
  test('shell completion works from the install: the script, the bundle fallback and the fast path', { timeout: TIMEOUT }, () => {
    const bin = path.join(nm, '@laticent', 'feybon', PKG.bin.feybon);
    const script = spawnSync(process.execPath, [bin, 'completion', 'bash'], { cwd: dir, encoding: 'utf8' });
    assert.equal(script.status, 0, script.stderr);
    const self = path.join(nm, '@laticent', 'feybon', 'lib', 'cli', 'complete.js');
    assert.ok(script.stdout.includes(self), 'the script does not call the installed lib/cli/complete.js');
    for (const argv of [[bin, '__complete', '-p', 'ind'], [self, '-p', 'ind']]) {
      const r = spawnSync(process.execPath, argv, { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, ':values\nindaco\nindaco-dark\n');
    }
    const plugins = spawnSync(process.execPath, [self, '--disable-plugin', 'mer'], { cwd: dir, encoding: 'utf8' });
    assert.equal(plugins.stdout, ':values\nmermaid\n', plugins.stderr);
    // The bundle fallback reads lib/plugins/ for `layouts docs plugin/<name>`; a fixed `..` from dist/ found nothing there.
    for (const argv of [[bin, '__complete', 'layouts', 'docs', 'plugin/'], [self, 'layouts', 'docs', 'plugin/']]) {
      const docs = spawnSync(process.execPath, argv, { cwd: dir, encoding: 'utf8' });
      assert.match(docs.stdout, /^plugin\/chart-family$/m, `${path.basename(argv[0])} completes no plugin docs:\n${docs.stdout}${docs.stderr}`);
    }
  });

  // `feybon layouts` reads manifests and docs from the installed lib/, so every docs file it names must ship.
  test('feybon layouts lists, prints a skeleton and prints docs from the install', { timeout: TIMEOUT }, () => {
    const bin = path.join(nm, '@laticent', 'feybon', PKG.bin.feybon);
    const run = (...a) => spawnSync(process.execPath, [bin, 'layouts', ...a], { cwd: dir, encoding: 'utf8' });
    const list = run('--json');
    assert.equal(list.status, 0, list.stderr);
    const records = JSON.parse(list.stdout);
    assert.ok(records.length >= 60, `only ${records.length} layouts listed`);
    const root = path.join(nm, '@laticent', 'feybon');
    for (const r of records) assert.ok(fs.existsSync(path.join(root, r.docs)), `${r.docs} did not ship`);
    const skel = run('skeleton', 'kpi');
    assert.equal(skel.status, 0, skel.stderr);
    assert.match(skel.stdout, /^<!-- @meta\{kpi/);
    for (const name of ['bar', 'plugin/mermaid', 'base', 'registers']) {
      const r = run('docs', name);
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      assert.match(r.stdout, /^# /, name);
    }
  });

  test('the CLI renders a PDF with math, a Mermaid diagram and a pane slide', { timeout: TIMEOUT }, () => {
    const r = render('deck.pdf');
    assert.equal(r.status, 0, `the installed CLI failed:\n${r.stderr}`);
    assert.doesNotMatch(r.stderr, /Invalid manifest/, 'the installed CLI misread the layout catalog');
    assert.equal(fs.readFileSync(path.join(dir, 'deck.pdf')).subarray(0, 5).toString(), '%PDF-');
  });

  // Grace runs its trial renders through the CLI it finds from its own folder. In the bundle that folder is dist/, and a
  // fixed `../..` from it left the package, so an installed CLI printed "grace: not checked" for every clipping slide
  // while a source run gave the advice. Grace is off when CI is set (owner, D3 on #3362), which is why CI never saw it:
  // the child runs with CI unset so this test exercises it there too.
  test('a slide that clips gets the checked claim advice from the installed CLI', { timeout: TIMEOUT }, () => {
    const clip = path.join(dir, 'clip.md');
    fs.writeFileSync(clip, `${FM}${GANTT}\n`);
    const r = spawnSync(
      process.execPath,
      [path.join(nm, '@laticent', 'feybon', PKG.bin.feybon), clip, path.join(dir, 'clip.html')],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, CI: '', FEYBON_FIT_GRACE: '' }, timeout: TIMEOUT },
    );
    assert.doesNotMatch(r.stderr, /grace: not checked/, `the installed CLI could not run its grace renders:\n${r.stderr}`);
    assert.match(r.stderr, /↳ grace: slide 1 fits with `claim-hero`/, `no claim advice under the clip warning:\n${r.stderr}`);
  });

  test('without a declared library the engine fails, and the bundled CLI still renders (failing arm)', { timeout: TIMEOUT }, () => {
    fs.rmSync(path.join(nm, '@laticent', 'segno'), { recursive: true, force: true });
    const r = nodeIn("require('@laticent/feybon')");
    assert.notEqual(r.status, 0, 'the engine loaded with @laticent/segno removed');
    assert.match(r.stderr, /@laticent\/segno/);
    const cli = render('again.html');
    assert.equal(cli.status, 0, `the CLI bundle should inline segno, but failed:\n${cli.stderr}`);
  });
});
