/**
 * The exported anima player embeds anime.js and Zdog. Its bytes must depend on the committed
 * lockfiles alone, never on which folders happen to be installed.
 *
 * Before the pin, esbuild took the copy nearest the importing file: with docs deps installed that
 * was docs/node_modules (anime.js 5.0.0 after #3913), in CI's root-only install the root copy
 * (4.5.0). build:check passed in CI and failed on every dev machine's pre-push. Two guards:
 *   1. `pinToRoot` resolves each pinned package from the root install, even when a nearer copy exists.
 *   2. `pinnedVersionDrift` keeps every manifest and lockfile on one version, so the docs site runs
 *      the same library the export embeds.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');
const { PINNED_PACKAGES, pinToRoot, pinnedVersionDrift } = require('../../../tools/build-anima-player.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

// A decoy copy of each pinned package, nearer the entry than the root install.
function decoyTree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anima-pin-'));
  for (const name of PINNED_PACKAGES) {
    const pkg = path.join(dir, 'node_modules', name);
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, version: '0.0.0-decoy', main: 'index.js' }));
    fs.writeFileSync(path.join(pkg, 'index.js'), 'export const decoy = true;\n');
  }
  return dir;
}

async function resolvedFrom(dir, plugins) {
  const contents = PINNED_PACKAGES.map((n, i) => `import * as m${i} from '${n}'; console.log(m${i});`).join('\n');
  const result = await esbuild.build({
    stdin: { contents, resolveDir: dir, loader: 'js' },
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    logLevel: 'silent',
    plugins,
  });
  return Object.keys(result.metafile.inputs);
}

test('without the pin, a nearer copy wins (the failure the pin exists for)', async () => {
  const dir = decoyTree();
  try {
    const inputs = await resolvedFrom(dir, []);
    for (const name of PINNED_PACKAGES) {
      assert.ok(inputs.some((p) => p.includes(`node_modules/${name}/index.js`) && !p.includes('dist')), `${name} did not resolve to the decoy: ${inputs.join(', ')}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('with the pin, every pinned package resolves from the root install', async () => {
  const dir = decoyTree();
  try {
    const inputs = (await resolvedFrom(dir, [pinToRoot])).map((p) => path.resolve(ROOT, p));
    for (const name of PINNED_PACKAGES) {
      const fromRoot = inputs.filter((p) => p.startsWith(path.join(ROOT, 'node_modules', name) + path.sep));
      assert.ok(fromRoot.length > 0, `${name} did not resolve from the root install`);
    }
    assert.ok(!inputs.some((p) => p.startsWith(dir) || p.startsWith(fs.realpathSync(dir))), 'a decoy copy reached the bundle');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the subpath import (animejs/svg) is pinned too', async () => {
  const result = await esbuild.build({
    stdin: { contents: "import { createDrawable } from 'animejs/svg'; console.log(createDrawable);", resolveDir: path.join(ROOT, 'docs', 'src', 'lib', 'anima'), loader: 'js' },
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    logLevel: 'silent',
    plugins: [pinToRoot],
  });
  const inputs = Object.keys(result.metafile.inputs).filter((p) => p !== '<stdin>').map((p) => path.resolve(ROOT, p));
  assert.ok(inputs.length > 0 && inputs.every((p) => p.startsWith(path.join(ROOT, 'node_modules', 'animejs') + path.sep)), inputs.join(', '));
});

const CURRENT = () => ({
  manifests: {
    'package.json': readJson('package.json'),
    'docs/package.json': readJson('docs/package.json'),
    'docs/src/lib/anima/package.json': readJson('docs/src/lib/anima/package.json'),
  },
  lockfiles: {
    'package-lock.json': readJson('package-lock.json'),
    'docs/package-lock.json': readJson('docs/package-lock.json'),
  },
});

test('root, docs and the anima workspace declare and lock one version of each pinned package', () => {
  assert.deepEqual(pinnedVersionDrift(CURRENT()), []);
});

test('the drift check catches the #3913 state (docs on 5, root and anima on 4)', () => {
  const state = CURRENT();
  state.manifests['package.json'] = { devDependencies: { animejs: '^4.5.0', zdog: '^1.1.3' } };
  state.manifests['docs/src/lib/anima/package.json'] = { devDependencies: { animejs: '^4.5.0', zdog: '^1.1.3' } };
  state.manifests['docs/package.json'] = { dependencies: { animejs: '^5.0.0', zdog: '^1.1.3' } };
  state.lockfiles['package-lock.json'] = { packages: { 'node_modules/animejs': { version: '4.5.0' }, 'node_modules/zdog': { version: '1.1.3' } } };
  state.lockfiles['docs/package-lock.json'] = { packages: { 'node_modules/animejs': { version: '5.0.0' }, 'node_modules/zdog': { version: '1.1.3' } } };
  const problems = pinnedVersionDrift(state);
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems[0], /^animejs: declared ranges differ/);
  assert.match(problems[1], /^animejs: locked versions differ: package-lock\.json=4\.5\.0, docs\/package-lock\.json=5\.0\.0/);
});

test('a package missing from a lockfile is drift, not a pass', () => {
  const state = CURRENT();
  state.lockfiles['docs/package-lock.json'] = { packages: {} };
  assert.ok(pinnedVersionDrift(state).some((p) => p.startsWith('animejs: locked versions differ')));
});

test('a nested copy at another version is drift, even when the top-level entries agree', () => {
  const state = CURRENT();
  const lock = structuredClone(state.lockfiles['package-lock.json']);
  lock.packages['docs/src/lib/anima/node_modules/animejs'] = { version: '4.5.0' };
  state.lockfiles['package-lock.json'] = lock;
  const problems = pinnedVersionDrift(state);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /package-lock\.json:docs\/src\/lib\/anima\/node_modules\/animejs=4\.5\.0/);
});
