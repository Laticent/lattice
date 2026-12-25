// The CLI home's one-time move from the former name (lib/packages/home-dir.js, #4223 S7). Every test runs on a temp
// home of its own and never on the real one. S8 deletes this file with the move.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MODULE = path.join(__dirname, '../../../lib/packages/home-dir.js');
const { OLD_NAME, homeDir, moveFormerHome, readHome } = require(MODULE);

/** A temp home with the former home's saved data: an approval and a package installed from a local folder. */
function seededHome({ withNew = false } = {}) {
  const homedir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-move-'));
  const old = path.join(homedir, `.${OLD_NAME}`);
  fs.mkdirSync(path.join(old, 'packages', 'layout', 'mine'), { recursive: true });
  fs.writeFileSync(path.join(old, 'trust.json'), '{"version":1}\n');
  fs.writeFileSync(path.join(old, 'packages', 'layout', 'mine', 'mine.json'), '{"name":"mine"}\n');
  if (withNew) fs.mkdirSync(path.join(homedir, '.feybon'));
  return { homedir, old, now: path.join(homedir, '.feybon') };
}

const quiet = () => {};

test('the former home moves to ~/.feybon once, with its approvals and packages', (t) => {
  const { homedir, old, now } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const said = [];
  assert.equal(moveFormerHome({ homedir, warn: (m) => said.push(m) }).result, 'moved');
  assert.equal(fs.existsSync(old), false, 'the old folder is gone');
  assert.equal(fs.readFileSync(path.join(now, 'trust.json'), 'utf8'), '{"version":1}\n');
  assert.ok(fs.existsSync(path.join(now, 'packages', 'layout', 'mine', 'mine.json')));
  assert.equal(said.length, 1);
  assert.match(said[0], /moved .* to .*\.feybon/);
  assert.equal(moveFormerHome({ homedir, warn: quiet }).result, 'none', 'a second run finds nothing to move');
});

test('homeDir moves before it answers, so the first reader already sees the saved data', (t) => {
  const { homedir, now } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const err = console.error;
  console.error = quiet;
  try {
    assert.equal(homeDir({ env: {}, homedir }), now);
  } finally {
    console.error = err;
  }
  assert.ok(fs.existsSync(path.join(now, 'trust.json')), 'trust.json is where the readers look');
});

test('with both folders, the new one is kept and the old one is left untouched, and the clash is named', (t) => {
  const { homedir, old, now } = seededHome({ withNew: true });
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const said = [];
  assert.equal(moveFormerHome({ homedir, warn: (m) => said.push(m) }).result, 'both');
  assert.ok(fs.existsSync(path.join(old, 'trust.json')), 'the old folder keeps its data');
  assert.deepEqual(fs.readdirSync(now), [], 'the new folder is not written to');
  assert.equal(said.length, 1);
  assert.ok(said[0].includes(old) && said[0].includes(now), 'the message names both folders');
});

test('a failed rename stops the run with the error, and the next resolve tries again', (t) => {
  const { homedir, old } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const fsImpl = { ...fs, renameSync: () => { throw new Error('EACCES: permission denied'); } };
  assert.throws(() => moveFormerHome({ homedir, fsImpl, warn: quiet }), (e) => e.message.includes('EACCES') && e.message.includes(`FEYBON_HOME=${old}`));
  assert.ok(fs.existsSync(path.join(old, 'trust.json')), 'nothing was lost');
});

test('FEYBON_HOME set: that folder is the home, and nothing moves', (t) => {
  const { homedir, old } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const mine = path.join(homedir, 'elsewhere');
  assert.equal(homeDir({ env: { FEYBON_HOME: mine }, homedir }), path.resolve(mine));
  assert.ok(fs.existsSync(old), 'the old folder stays where it is');
  assert.equal(fs.existsSync(path.join(homedir, '.feybon')), false);
});

test('no former home: nothing happens and nothing is said', (t) => {
  const homedir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-move-'));
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const said = [];
  assert.equal(moveFormerHome({ homedir, warn: (m) => said.push(m) }).result, 'none');
  assert.deepEqual(said, []);
  assert.equal(fs.existsSync(path.join(homedir, '.feybon')), false, 'no empty home is made');
});

test('homeDir does not answer with an empty home after a failed rename: the next resolve tries again', (t) => {
  const { homedir, old } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const fsImpl = { ...fs, renameSync: () => { throw new Error('EXDEV: cross-device link not permitted'); } };
  assert.throws(() => homeDir({ env: {}, homedir, fsImpl }), /EXDEV/);
  assert.throws(() => homeDir({ env: {}, homedir, fsImpl }), /EXDEV/, 'a second resolve is not let through to the empty home');
  assert.ok(fs.existsSync(path.join(old, 'trust.json')));
});

test('another run that moved the home first is a move, not an error', (t) => {
  const { homedir, old, now } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  // The other run renames between this run's checks and its own rename, so this run's rename finds nothing.
  const fsImpl = { ...fs, renameSync: (a, b) => { fs.renameSync(a, b); throw new Error('ENOENT: no such file or directory'); } };
  assert.equal(moveFormerHome({ homedir, fsImpl, warn: quiet }).result, 'moved');
  assert.ok(fs.existsSync(path.join(now, 'trust.json')));
  assert.equal(fs.existsSync(old), false);
});

test('an old path that is not a folder is not a home, and is left alone', (t) => {
  const homedir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-move-'));
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const old = path.join(homedir, `.${OLD_NAME}`);
  fs.writeFileSync(old, 'a stray file\n');
  assert.equal(moveFormerHome({ homedir, warn: quiet }).result, 'none');
  assert.equal(fs.readFileSync(old, 'utf8'), 'a stray file\n');
  assert.equal(fs.existsSync(path.join(homedir, '.feybon')), false);
});

test('readHome finds the old home where it is, and moves nothing', (t) => {
  const { homedir, old, now } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  assert.equal(readHome({ env: {}, homedir }), old, 'no run has moved it yet: read it in place');
  assert.ok(fs.existsSync(old) && !fs.existsSync(now), 'nothing moved');
  fs.mkdirSync(now);
  assert.equal(readHome({ env: {}, homedir }), now, 'once ~/.feybon exists, it is the home');
  assert.equal(readHome({ env: { FEYBON_HOME: '/x/y' }, homedir }), path.resolve('/x/y'));
});

test('Tab completion reads the store through readHome, so it offers what the old home holds', (t) => {
  const { homedir, old } = seededHome();
  t.after(() => fs.rmSync(homedir, { recursive: true, force: true }));
  const saved = { HOME: process.env.HOME, FEYBON_HOME: process.env.FEYBON_HOME };
  process.env.HOME = homedir;
  delete process.env.FEYBON_HOME;
  try {
    const { storeRoot } = require('../../../lib/cli/complete.js');
    assert.equal(storeRoot([]), path.join(old, 'packages'));
    assert.ok(fs.existsSync(old), 'Tab moved nothing');
  } finally {
    process.env.HOME = saved.HOME;
    if (saved.FEYBON_HOME === undefined) delete process.env.FEYBON_HOME;
    else process.env.FEYBON_HOME = saved.FEYBON_HOME;
  }
});

test('no file in lib/ or the CLI entry builds the home path itself, so no reader can skip the move', () => {
  const root = path.join(__dirname, '../../..');
  const files = [path.join(root, 'feybon.js')];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(c|m)?js$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(root, 'lib'));
  const own = [];
  for (const f of files) {
    if (f.endsWith(path.join('lib', 'packages', 'home-dir.js'))) continue;
    if (/homedir\(\)[^\n]{0,40}'\.feybon'|FEYBON_HOME \? path\.resolve/.test(fs.readFileSync(f, 'utf8'))) own.push(path.relative(root, f));
  }
  assert.deepEqual(own, [], 'these resolve the home without home-dir.js');
  for (const f of ['home.js', 'trust.js', 'npm-plugin-loader.js']) {
    assert.match(fs.readFileSync(path.join(root, 'lib/packages', f), 'utf8'), /homeDir\(\{ env \}\)/, `${f} resolves through homeDir`);
  }
});
