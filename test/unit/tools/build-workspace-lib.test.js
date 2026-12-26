const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// A REBUILD THAT WOULD CHANGE NOTHING MUST TOUCH NOTHING (tools/lib/build-workspace-lib.js).
//
// `npm pack` runs every workspace library's build through `prepack`, and
// package-nodenext-types.test.js packs all nine while other unit tests walk docs/src/lib in
// parallel. The builder used to delete `dist/` and rename a `.dist.tmp-<pid>` folder into its
// place on every run, so a walker could list a file and find it gone a moment later: CI failed
// twice on #2613 with ENOENT, once under `.dist.tmp-12417/` and once under `suono/dist/`.
//
// So the second of two builds in a row must leave `dist/` as the same directory (same inode)
// and must not create a `.dist.tmp-*` staging folder in the library's folder while it runs. Before the fix, `dist/`'s
// inode changed on every build (measured on ftt: 885356, then 885409).

const ROOT = path.join(__dirname, '..', '..', '..');
const LIB = path.join(ROOT, 'docs', 'src', 'lib', 'battuta');
const BUILDER = path.join(ROOT, 'tools', 'build-battuta-lib.js');

function build() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUILDER, '--silent'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`build-battuta-lib exited ${code}: ${err}`))));
  });
}

test('a rebuild with nothing to change leaves dist/ in place and stages nothing beside it', async () => {
  await build(); // makes dist/ current, whatever state it was in
  const before = fs.statSync(path.join(LIB, 'dist')).ino;
  const created = [];
  // Only a staging folder counts. `npm pack` (package-nodenext-types.test.js, possibly running
  // now) also runs tools/library-prepack.js in other library folders (copying the root LICENSE
  // into an AGPL one), which is not the builder's write, and the inode check below already covers
  // dist/ itself.
  const watcher = fs.watch(LIB, (_event, name) => {
    if (name?.startsWith('.dist.tmp-')) created.push(name);
  });
  try {
    await build();
  } finally {
    watcher.close();
  }
  assert.equal(fs.statSync(path.join(LIB, 'dist')).ino, before, 'the second build replaced dist/ although nothing changed');
  assert.deepEqual([...new Set(created)], [], 'the second build created a staging folder in the library folder');
  assert.deepEqual(fs.readdirSync(LIB).filter((n) => n.startsWith('.dist.tmp-')), []);
});

// THE SWAP SURVIVES ONE FAILED RENAME, AND dist/ IS NEVER ABSENT (installStaging, #4123). Files are renamed into dist/ one by
// one. A rename that fails once (EBUSY from a scanner on Windows) must not leave every retry failing on a file the first
// attempt already moved, with dist/ half new and half old (the card checker's finding on #4123). Driven on temp folders,
// with the failure injected, so it passes or fails on the code alone (HARD RULE #32).
const os = require('node:os');
const { installStaging, readTree } = require('../../../tools/lib/build-workspace-lib.js');

function tree(dir, files) {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
}

test('a rename that fails once mid-swap is resumed, and dist/ ends as the new build', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-'));
  const dist = path.join(root, 'dist');
  const staging = path.join(root, 'staging');
  tree(dist, { 'index.mjs': 'old', 'index.d.ts': 'old', 'sub/a.d.ts': 'old', 'gone.d.ts': 'old' });
  tree(staging, { 'index.mjs': 'new', 'index.d.ts': 'new', 'sub/a.d.ts': 'new' });
  const real = fs.renameSync;
  let calls = 0;
  fs.renameSync = (a, b) => {
    if (++calls === 2) throw Object.assign(new Error('EBUSY (injected)'), { code: 'EBUSY' });
    return real(a, b);
  };
  try {
    installStaging(staging, dist);
    assert.deepEqual(Object.fromEntries(readTree(dist)), { 'index.d.ts': 'new', 'index.mjs': 'new', [path.join('sub', 'a.d.ts')]: 'new' });
  } finally {
    fs.renameSync = real;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a path that changed kind between builds swaps in, and dist/ stays present throughout', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-'));
  const dist = path.join(root, 'dist');
  const staging = path.join(root, 'staging');
  tree(dist, { 'types/index.d.ts': 'old dir', 'flat.d.ts': 'old file' });
  tree(staging, { types: 'now a file', 'flat.d.ts/inner.d.ts': 'now a dir' });
  const real = fs.renameSync;
  let sawDist = true;
  fs.renameSync = (a, b) => {
    sawDist &&= fs.existsSync(dist);
    return real(a, b);
  };
  try {
    installStaging(staging, dist);
    assert.equal(sawDist, true, 'dist/ existed at every rename');
    assert.deepEqual(Object.fromEntries(readTree(dist)), { [path.join('flat.d.ts', 'inner.d.ts')]: 'now a dir', types: 'now a file' });
  } finally {
    fs.renameSync = real;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a split build swaps its shared chunk in before the entries that import it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-'));
  const dist = path.join(root, 'dist');
  const staging = path.join(root, 'staging');
  // `apply.mjs` sorts before `chunk-…`: in name order the new entry would land while its new chunk is still missing.
  tree(dist, { 'apply.mjs': 'import "./chunk-OLD.mjs"', 'chunk-OLD.mjs': 'old', 'index.mjs': 'import "./chunk-OLD.mjs"' });
  tree(staging, { 'apply.mjs': 'import "./chunk-NEW.mjs"', 'chunk-NEW.mjs': 'new', 'index.mjs': 'import "./chunk-NEW.mjs"' });
  const real = fs.renameSync;
  const landed = [];
  fs.renameSync = (a, b) => {
    landed.push(path.basename(b));
    return real(a, b);
  };
  try {
    installStaging(staging, dist);
    assert.equal(landed[0], 'chunk-NEW.mjs', `renamed in order ${landed.join(', ')}`);
    assert.deepEqual([...readTree(dist).keys()], ['apply.mjs', 'chunk-NEW.mjs', 'index.mjs']);
  } finally {
    fs.renameSync = real;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
