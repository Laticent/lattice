/**
 * The Changesets release, end to end on a fixture workspace, with the REAL `changeset version`.
 *
 * Holds the three constraints the 1.0.0 brief set (issue #3449, decision
 * 2026-10-07-first-npm-release §11):
 *   1. A PR that carries a `changelog.d/` fragment needs no change: the release converts it.
 *   2. The first release ships the engine at 1.0.0 and each library at 0.1.0, not 2.0.0.
 *   3. Nothing reaches npm while the August `v1.0.0` tag still exists.
 *
 * No network (HARD RULE #32): the npm lookup is a stub, and `npm install --package-lock-only`
 * is switched off (`lock: false`). Each test builds its own folder and git repository.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const release = require('../../../tools/release.js');
const { PUBLISH_SET, IGNORED, ENGINE, LOCKSTEP, publishable, publishSetProblems } = require('../../../tools/release-packages.js');
const { changesetProblems } = require('../../../tools/changesets.js');
const { fragmentProblems } = require('../../../tools/changelog.js');

/** A workspace that never publishes, as `@laticent/cenno` is private in the real tree. */
const UNPUBLISHED = '@laticent/cenno';

const short = (name) => name.replace('@laticent/', '');
const dirOf = (name) => (name === ENGINE ? 'packages/feybon' : LOCKSTEP[name] ? `packages/${name}-alias` : `libs/${short(name)}`);

/**
 * A workspace shaped like this repository: every publish-set package, any library held back (none
 * today) and a private one (`@laticent/cenno`), the real `.changeset/config.json` (its formatter path made absolute), `changelog.d/` and
 * `.changeset/` with their READMEs, the archive, and the curated 1.0.0 notes.
 */
function fixture(t, { engineVersion = '1.0.0', privateLibs = [] } = {}) {
  const { dir, git } = scratchRepo('changesets-release-', { t, identity: false });
  const all = [...PUBLISH_SET, ...IGNORED, UNPUBLISHED];
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  write('package.json', JSON.stringify({ name: 'fixture-root', private: true, workspaces: all.map(dirOf) }, null, 2));
  // manypkg (Changesets' workspace reader) recognizes an npm workspace by its lockfile.
  write('package-lock.json', JSON.stringify({ name: 'fixture-root', lockfileVersion: 3, requires: true, packages: {} }));
  for (const name of all) {
    const pkg = { name, version: name === ENGINE || LOCKSTEP[name] ? engineVersion : '0.1.0' };
    if (LOCKSTEP[name]) pkg.dependencies = { [LOCKSTEP[name]]: engineVersion };
    if (name === UNPUBLISHED || privateLibs.includes(name)) pkg.private = true;
    if (name === '@laticent/cadenza') pkg.dependencies = { '@laticent/battuta': '^0.1.0' };
    if (name === ENGINE) pkg.dependencies = { '@laticent/cadenza': '^0.1.0', '@laticent/battuta': '^0.1.0' };
    write(`${dirOf(name)}/package.json`, `${JSON.stringify(pkg, null, 2)}\n`);
  }
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, '.changeset', 'config.json'), 'utf8'));
  config.changelog = path.join(ROOT, 'tools', 'changeset-changelog.cjs');
  write('.changeset/config.json', JSON.stringify(config, null, 2));
  write('.changeset/README.md', '# fixture\n');
  write('changelog.d/README.md', '# fixture\n');
  write('changelog/pre-release-archive.md', '# Pre-1.0.0 development log\n');
  write('release-notes/1.0.0.md', '# Feybon 1.0.0\n\n- Curated highlight.\n');
  write('packages/feybon/CHANGELOG.md', '# @laticent/feybon\n\nIntro paragraph.\n');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  const version = (name) => JSON.parse(fs.readFileSync(path.join(dir, dirOf(name), 'package.json'), 'utf8')).version;
  const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  return { dir, write, git, version, read };
}

/** A fragment exactly as an open PR writes it today (changelog.d/README.md). */
const FIXED_FRAGMENT = '- **Fixed: the roadmap lane no longer clips its last milestone.** The lane\n  measured its width before the fit spine had run. It now measures after.\n';
const ADDED_FRAGMENT = '- A `timeline` slide can now take a `dense` modifier.\n';

describe('constraint 1: a changelog.d fragment releases with no change to the PR that wrote it', () => {
  test('the gate still accepts the fragment, and the release converts it and bumps the engine', (t) => {
    const f = fixture(t);
    // The real order: the first release writes `## 1.0.0`, and a later release stacks above it.
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' });
    f.write('changelog.d/3499-roadmap-lane.fixed.md', FIXED_FRAGMENT);
    f.write('changelog.d/3500-timeline-dense.added.md', ADDED_FRAGMENT);
    assert.deepEqual(fragmentProblems(path.join(f.dir, 'changelog.d')), [], 'build:check would reject the fragment');

    release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: '1.0.0' }, lock: false });

    assert.equal(f.version(ENGINE), '1.1.0', 'added (minor) outranks fixed (patch)');
    assert.equal(f.version('@laticent/battuta'), '0.1.0', 'a fragment names only the engine');
    assert.deepEqual(fs.readdirSync(path.join(f.dir, 'changelog.d')), ['README.md'], 'consumed fragments are deleted');
    assert.deepEqual(fs.readdirSync(path.join(f.dir, '.changeset')).sort(), ['README.md', 'config.json'], 'consumed changesets are deleted');
    const log = f.read('packages/feybon/CHANGELOG.md');
    assert.match(log, /^## 1\.1\.0$/m);
    assert.match(log, /^- \*\*Fixed: the roadmap lane no longer clips its last milestone\.\*\* The lane measured its width before the fit spine had run\./m,
      'the wrapped first bullet is one line in the changelog');
    assert.match(log, /^- A `timeline` slide can now take a `dense` modifier\.$/m);
    assert.ok(log.indexOf('Intro paragraph.') < log.indexOf('## 1.1.0'), 'the intro stays on top');
    assert.ok(log.indexOf('## 1.1.0') < log.indexOf('## 1.0.0'), 'the newest section comes first');
    assert.doesNotMatch(log, /^- [0-9a-f]{7}: /m, 'no commit hash before the entry');
  });

  test('a **Breaking:** fragment bumps the engine major, as it always did', (t) => {
    const f = fixture(t);
    f.write('changelog.d/3501-drop-old.changed.md', '- **Breaking:** the `legacy-grid` class is gone.\n');
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: '1.0.0' }, lock: false });
    assert.equal(f.version(ENGINE), '2.0.0');
    // A major is a promise to every user: release.yml turns auto-merge off when `majors` is non-empty.
    // The unscoped names are a `fixed` group with the engine (.changeset/config.json), so they move with it.
    assert.deepEqual(out.majors, ['@laticent/feybon 1.0.0 → 2.0.0', 'feybon 1.0.0 → 2.0.0', 'faybon 1.0.0 → 2.0.0']);
    for (const name of Object.keys(LOCKSTEP)) assert.deepEqual(JSON.parse(f.read(`${dirOf(name)}/package.json`)).dependencies, { [LOCKSTEP[name]]: '2.0.0' }, `${name} pins the new version`);
  });

  test('a release with no major crossing auto-merges (majors is empty)', (t) => {
    const f = fixture(t);
    f.write('changelog.d/3504-y.added.md', '- A new modifier.\n');
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: '1.0.0' }, lock: false });
    assert.deepEqual(out.majors, []);
  });

  test('fragments and changesets release together; a library bump patches its dependents', (t) => {
    const f = fixture(t);
    f.write('changelog.d/3502-x.fixed.md', '- A fix.\n');
    f.write('.changeset/ftt-schema.md', '---\n"@laticent/battuta": minor\n---\n\nFTT files can now declare a schema version.\n');
    assert.deepEqual(changesetProblems(path.join(f.dir, '.changeset')), []);
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: '1.0.0' }, lock: false });
    assert.equal(f.version('@laticent/battuta'), '0.2.0');
    assert.equal(f.version('@laticent/cadenza'), '0.1.1', 'cadenza depends on battuta ^0.1.0, which 0.2.0 leaves');
    assert.equal(f.version(ENGINE), '1.0.1', 'the fragment (patch) plus the dependency update');
    assert.equal(f.version(UNPUBLISHED), '0.1.0', 'a library that does not publish never moves');
    assert.match(f.read('libs/battuta/CHANGELOG.md'), /^- FTT files can now declare a schema version\.$/m);
  });

  test('a library that joins the publish set gets its first CHANGELOG section and version from its changeset', (t) => {
    // Without the changeset the library is planned but has no section, and --publish refuses the whole run.
    const f = fixture(t);
    const log = path.join(f.dir, 'libs/vetrina/CHANGELOG.md');
    f.write('.changeset/engine.md', '---\n"@laticent/feybon": patch\n---\n\nA fix.\n');
    f.write('.changeset/joins.md', '---\n"@laticent/vetrina": minor\n---\n\nVetrina is on npm.\n');
    release.versionPrepare(f.dir, { dry: false, date: '2027-01-01', engine: { version: '1.0.0' }, lock: false });
    assert.equal(f.version('@laticent/vetrina'), '0.2.0');
    assert.match(fs.readFileSync(log, 'utf8'), /^## 0\.2\.0$/m);
    assert.equal(f.version('@laticent/veduta'), '0.1.0', 'one without a changeset stays');
    assert.ok(!fs.existsSync(path.join(f.dir, 'libs/veduta/CHANGELOG.md')), 'and gets no section');
  });

  test('a public library outside the publish set is not publishable, and the release says so', (t) => {
    const f = fixture(t);
    const file = 'libs/cenno/package.json';
    const { private: _, ...open } = JSON.parse(f.read(file));
    f.write(file, JSON.stringify(open, null, 2));
    assert.ok(!publishable(f.dir).some((p) => p.name === UNPUBLISHED), 'the list decides, not the missing `private` flag');
    assert.ok(publishSetProblems({ strict: true, root: f.dir }).some((p) => p.includes(UNPUBLISHED)), 'and the strict check names it');
  });

  test('every library that publishes carries its changelog, and its README imports nothing by a local path', () => {
    // A version goes out once: a file missing from it, or an example that cannot resolve, stays wrong for good.
    for (const p of publishable().filter((x) => !LOCKSTEP[x.name] && x.name !== ENGINE)) {
      const { files } = JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'));
      assert.ok(files.includes('CHANGELOG.md'), `${p.name}: "files" leaves out CHANGELOG.md`);
      const readme = fs.readFileSync(path.join(p.dir, 'README.md'), 'utf8');
      // A file of the reader's own (`./cadenza-narrator`) is fine; this package's source or build, by path, is not.
      assert.doesNotMatch(readme, /(from |import\()['"](…|@\/|\.{1,2}\/(?!node_modules\/)([^'"]*\/)?(index|react|dist)\b)/, `${p.name}: a README example imports from this repository's folders`);
    }
  });

  test('nothing pending is refused, not released empty', (t) => {
    const f = fixture(t);
    f.git('tag', 'v1.0.0');
    assert.throws(() => release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: '1.0.0' }, lock: false }), /nothing to release/);
  });
});

describe('constraint 2: the first release bumps nothing', () => {
  test('engine 1.0.0, not on npm and untagged, is the bootstrap', (t) => {
    const f = fixture(t);
    const mode = release.releaseMode(f.dir, { registry: () => false });
    assert.equal(mode.mode, 'bootstrap');
  });

  test('the bootstrap keeps 1.0.0 and 0.1.0, archives what is pending, and starts every changelog', (t) => {
    const f = fixture(t);
    f.write('changelog.d/3503-late.fixed.md', '- A fix that landed after the cutover.\n');
    f.write('.changeset/late.md', '---\n"@laticent/feybon": major\n---\n\nA changeset that landed before 1.0.0.\n');
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' });

    assert.equal(f.version(ENGINE), '1.0.0', 'the engine ships at 1.0.0 (the old tool computed 2.0.0)');
    for (const name of PUBLISH_SET.filter((n) => n !== ENGINE)) assert.equal(f.version(name), LOCKSTEP[name] ? '1.0.0' : '0.1.0', name);
    const archive = f.read('changelog/pre-release-archive.md');
    assert.match(archive, /^## Folded into 1\.0\.0 at release \(2026-11-27\)$/m);
    assert.match(archive, /A fix that landed after the cutover\./);
    assert.match(archive, /A changeset that landed before 1\.0\.0\. \(@laticent\/feybon major\)/);
    assert.deepEqual(fs.readdirSync(path.join(f.dir, 'changelog.d')), ['README.md']);
    assert.deepEqual(fs.readdirSync(path.join(f.dir, '.changeset')).sort(), ['README.md', 'config.json']);
    assert.match(f.read('packages/feybon/CHANGELOG.md'), /Intro paragraph\.\n\n## 1\.0\.0\n\n- First release on npm\. .*release-notes\/1\.0\.0\.md/);
    assert.match(f.read('libs/battuta/CHANGELOG.md'), /^# @laticent\/battuta\n\n## 0\.1\.0\n\n- First release on npm\.\n$/);
    assert.ok(!fs.existsSync(path.join(f.dir, 'libs/cenno/CHANGELOG.md')), 'a library that does not publish gets no changelog');
  });

  test('the bootstrap refuses without its curated notes', (t) => {
    const f = fixture(t);
    fs.rmSync(path.join(f.dir, 'release-notes/1.0.0.md'));
    assert.throws(() => release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' }), /release-notes\/1\.0\.0\.md/);
  });

  test('once 1.0.0 is on npm, the next release versions with Changesets', (t) => {
    const f = fixture(t);
    assert.equal(release.releaseMode(f.dir, { registry: () => true }).mode, 'version');
  });

  test('a later version that never reached npm is refused: finish that release, do not stack one on it', (t) => {
    const f = fixture(t, { engineVersion: '1.1.0' });
    assert.throws(() => release.releaseMode(f.dir, { registry: () => false }), /never finished/);
  });

  test('a 1.0.0 already tagged @laticent/feybon@1.0.0 is not a bootstrap, even if npm says otherwise', (t) => {
    const f = fixture(t);
    f.git('tag', '@laticent/feybon@1.0.0');
    assert.throws(() => release.releaseMode(f.dir, { registry: () => false }), /never finished/);
  });
});

describe('constraint 3: the publish phase', () => {
  test('the plan lists every package missing from npm or untagged, and nothing else', (t) => {
    const f = fixture(t);
    f.git('tag', '@laticent/battuta@0.1.0');
    const onNpm = new Set(['@laticent/battuta', '@laticent/calco']);
    const plan = release.publishPlan(f.dir, { registry: (n) => onNpm.has(n) });
    const names = plan.map((p) => p.name);
    assert.ok(!names.includes('@laticent/battuta'), 'on npm and tagged');
    assert.ok(names.includes('@laticent/calco'), 'on npm but untagged: tag only');
    assert.equal(plan.find((p) => p.name === '@laticent/calco').onNpm, true);
    assert.equal(names.length, PUBLISH_SET.length - 1);
    assert.ok(!names.some((n) => n === UNPUBLISHED || IGNORED.includes(n)), 'a library that does not publish is never planned');
  });

  test('refuses before anything reaches npm while the August v1.0.0 tag exists', (t) => {
    const f = fixture(t);
    f.git('tag', 'v1.0.0');
    let looked = 0;
    assert.throws(
      // dry + a changeset binary that cannot publish: if the guard ever regressed, this test still could not
      // reach a registry (HARD RULE #32).
      () => release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: '/bin/false', registry: () => { looked++; return false; } }),
      /retire it first.*Nothing was published/s,
    );
    assert.equal(looked, PUBLISH_SET.length, 'it read the registry once per package and published nothing');
    assert.deepEqual(f.git('tag', '--list').split('\n'), ['v1.0.0'], 'no tag was created');
  });

  test('refuses while a publish-set package is still private (#3451 / the segno rename not merged)', (t) => {
    const f = fixture(t, { privateLibs: ['@laticent/ordito'] });
    assert.throws(() => release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: '/bin/false', registry: () => false }), /ordito is in PUBLISH_SET but "private": true/);
  });

  test('only a release commit can publish: a package with no changelog section for its version is refused', (t) => {
    const f = fixture(t); // no release commit yet: no package has its `## <version>` section
    assert.throws(
      () => release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: '/bin/false', registry: () => false }),
      /no `## <version>` section in its CHANGELOG\.md, so this is not a release commit.*Nothing was published/s,
    );
    assert.deepEqual(f.git('tag', '--list'), '', 'no tag was created');
  });

  test('a package npm reports missing right after publishing is asked again before it is called missing', () => {
    let calls = 0;
    const waits = [];
    const lagging = () => ++calls >= 3; // a 404 twice, then found: a brand-new package's edge cache catching up
    const item = [{ name: '@laticent/battuta', version: '0.1.0' }];
    assert.deepEqual([...release.awaitOnNpm(lagging, item, { wait: (ms) => waits.push(ms) }).seen], ['@laticent/battuta']);
    assert.equal(calls, 3);
    assert.deepEqual(waits, [20000, 20000], 'it waits between rounds, and stops once npm serves it');
    waits.length = 0;
    assert.equal(release.awaitOnNpm(() => false, item, { wait: (ms) => waits.push(ms) }).seen.size, 0, 'still missing after every round');
    assert.deepEqual(waits, Array(8).fill(20000), 'nine checks over 160 s, no wait after the last');
  });

  test('a registry error after publishing is retried, never thrown past the tag push', () => {
    let calls = 0;
    const flaky = () => { calls++; if (calls === 1) throw new Error('npm view failed (exit 1): ETIMEDOUT'); return true; };
    const item = [{ name: '@laticent/battuta', version: '0.1.0' }];
    const recovered = release.awaitOnNpm(flaky, item, { wait: () => {} });
    assert.equal(recovered.seen.size, 1);
    assert.equal(recovered.errored.size, 0, 'an error followed by an answer is forgotten');
    const down = release.awaitOnNpm(() => { throw new Error('ETIMEDOUT'); }, item, { wait: () => {} });
    assert.equal(down.seen.size, 0, 'reported missing, not thrown');
    assert.deepEqual([...down.errored], ['@laticent/battuta'], 'and named as never answered');
  });

  test('one round asks about every missing package, so the wait does not grow with their number', () => {
    const asked = [];
    const waits = [];
    const items = ['a', 'b', 'c'].map((name) => ({ name, version: '1.0.0' }));
    release.awaitOnNpm((n) => { asked.push(n); return false; }, items, { wait: (ms) => waits.push(ms) });
    assert.equal(waits.length, 8, 'eight waits for three packages, not twenty-four');
    assert.deepEqual(asked.slice(0, 3), ['a', 'b', 'c']);
  });

  test('a version with RegExp characters is matched literally in a changelog', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'escape-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, '# x\n\n## 1.0.0-rc.1+b(1)\n\n- a\n');
    assert.equal(release.prependChangelogSection(file, 'x', '1.0.0-rc.1+b(1)', '- dup'), false, 'already there');
    assert.equal(release.prependChangelogSection(file, 'x', '1.0.0-rc.1+bX1)', '- new'), true, '`(` is not a wildcard');
  });

  test('crossing a major line, including a 0.x library reaching 1.0.0, is flagged for review', () => {
    assert.equal(release.crossesMajor('1.4.2', '2.0.0'), true);
    assert.equal(release.crossesMajor('0.1.0', '1.0.0'), true);
    assert.equal(release.crossesMajor('0.1.0', '0.2.0'), false);
    assert.equal(release.crossesMajor('1.0.0', '1.1.0'), false);
  });

  test('nothing to do is a quiet no-op', (t) => {
    const f = fixture(t);
    for (const name of PUBLISH_SET) f.git('tag', `${name}@${f.version(name)}`);
    const out = release.publish({ root: f.dir, skipChecks: true, registry: () => true });
    assert.deepEqual(out.published, []);
  });

  test('the GitHub Release notes are the curated file, then the packages, one line per distinct entry', (t) => {
    const f = fixture(t);
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' });
    const plan = release.publishPlan(f.dir, { registry: () => false });
    const notes = release.releaseNotes(f.dir, '1.0.0', plan);
    assert.match(notes, /^# Feybon 1\.0\.0\n\n- Curated highlight\.\n\n## Packages in this release\n\n- `@laticent\/feybon` 1\.0\.0: First release on npm\./);
    assert.doesNotMatch(notes, /^> /m, 'a final release carries no candidate banner');
    // Every library's entry is the same line at the same version, so they share one bullet that names each.
    const libs = PUBLISH_SET.filter((n) => n !== ENGINE && !LOCKSTEP[n]);
    const shared = notes.split('\n').filter((l) => l.startsWith('- ') && l.includes('@laticent/battuta'));
    assert.equal(shared.length, 1);
    assert.match(shared[0], /, each 0\.1\.0: First release on npm\.$/);
    for (const name of libs) assert.ok(shared[0].includes(`\`${name}\``), `${name} is named on the shared line`);
    // The unscoped names release at the engine's version, so they share their own line.
    assert.match(notes, /^- `faybon` and `feybon`, each 1\.0\.0: First release on npm\.$/m);
    assert.equal(notes.split('## Packages in this release')[1].match(/^- /gm).length, 3, 'the engine line, the unscoped names and the one shared library line');
  });

  test('a package whose entry differs keeps its own line', (t) => {
    const f = fixture(t);
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' });
    const file = path.join(f.dir, 'libs/battuta/CHANGELOG.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- First release on npm.', '- First release on npm, with a schema.'));
    const plan = release.publishPlan(f.dir, { registry: () => false });
    const notes = release.releaseNotes(f.dir, '1.0.0', plan);
    assert.match(notes, /^- `@laticent\/battuta` 0\.1\.0: First release on npm, with a schema\.$/m);
    assert.doesNotMatch(notes.split('\n').find((l) => l.includes(', each 0.1.0')) || '', /battuta/);
  });

  test('a candidate whose notes have no title opens with the banner, then the notes', (t) => {
    const f = fixture(t);
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-27' });
    fs.writeFileSync(path.join(f.dir, 'release-notes', '1.0.0.md'), '- Untitled highlight.\n');
    const plan = release.publishPlan(f.dir, { registry: () => false });
    const notes = release.releaseNotes(f.dir, '1.0.0-rc.1', plan);
    assert.match(notes, /^> \*\*This is a release candidate\.\*\* .*\n\n- Untitled highlight\.\n\n## Packages in this release\n/);
  });
});

/** A stand-in `changeset` that records its arguments (no registry is reached, HARD RULE #32), in a folder removed after the test. */
function stubChangeset(t) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-publish-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const argsFile = path.join(scratch, 'args');
  const bin = path.join(scratch, 'changeset.sh');
  fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > '${argsFile}'\n`, { mode: 0o755 });
  return { scratch, bin, args: () => fs.readFileSync(argsFile, 'utf8').trim() };
}

describe('the release candidate: 1.0.0-rc.1 under npm `next` (issue #3518, owner answer 1)', () => {
  const RC = '1.0.0-rc.1';
  // Restore what the process started with, not what the previous call set: a test that calls releaseCommit twice
  // runs its `t.after` hooks first-in first-out, which left GITHUB_OUTPUT on a deleted folder for later tests.
  const ORIGINAL_OUTPUT = process.env.GITHUB_OUTPUT;

  /**
   * A fixture cut as a release commit, a stand-in `changeset` that records its arguments (no registry is
   * reached, HARD RULE #32), an empty release-zip builder, and GITHUB_OUTPUT pointed at a private file. Every
   * temp path is removed after the test.
   */
  function releaseCommit(t, engineVersion) {
    const f = fixture(t, { engineVersion });
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-29' });
    fs.mkdirSync(path.join(f.dir, 'tools'));
    fs.writeFileSync(path.join(f.dir, 'tools', 'build-release-zip.js'), '');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${engineVersion}`);
    const { scratch, bin, args } = stubChangeset(t);
    const out = path.join(scratch, 'github-output');
    process.env.GITHUB_OUTPUT = out;
    t.after(() => { if (ORIGINAL_OUTPUT === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = ORIGINAL_OUTPUT; });
    return { f, bin, args, outputs: () => fs.readFileSync(out, 'utf8') };
  }

  test('a candidate of 1.0.0, not on npm and untagged, is the bootstrap; any other pre-release is refused', (t) => {
    const f = fixture(t, { engineVersion: RC });
    assert.equal(release.releaseMode(f.dir, { registry: () => false, hasTag: () => false }).mode, 'bootstrap');
    for (const v of ['1.0.0-rc.0', '1.0.0-beta.1', '1.1.0-rc.1', '2.0.0-rc.1']) {
      const g = fixture(t, { engineVersion: v });
      assert.throws(() => release.releaseMode(g.dir, { registry: () => false, hasTag: () => false }), /never finished/, v);
    }
  });

  test('the bootstrap keeps rc.1 and 0.1.0 and names the candidate in every first changelog section', (t) => {
    const f = fixture(t, { engineVersion: RC });
    const out = release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-29' });
    assert.equal(out.name, `v${RC}`);
    assert.equal(f.version(ENGINE), RC);
    assert.equal(f.version('@laticent/battuta'), '0.1.0');
    assert.match(f.read('packages/feybon/CHANGELOG.md'), /^## 1\.0\.0-rc\.1\n\n- Release candidate for 1\.0\.0, on npm under the `next` tag: `npm install @laticent\/feybon@next`\./m);
    assert.match(f.read('libs/battuta/CHANGELOG.md'), /^## 0\.1\.0\n\n- First release on npm, under the `next` tag with @laticent\/feybon 1\.0\.0-rc\.1\.$/m);
  });

  test('the publish runs `changeset publish --tag next`, and reports a pre-release to the workflow', (t) => {
    const { f, bin, args, outputs } = releaseCommit(t, RC);
    const r = release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: bin, registry: () => false });
    assert.equal(args(), 'publish --tag next');
    assert.equal(r.distTag, 'next');
    assert.match(outputs(), /^prerelease=true$/m);
    assert.ok(r.tags.includes(`v${RC}`) && r.tags.includes(`${ENGINE}@${RC}`), 'the candidate gets its own tags, not v1.0.0');
    const notes = fs.readFileSync(r.notesFile, 'utf8');
    // The banner sits under the curated title, never above it, and the curated body follows it.
    assert.match(notes, /^# Feybon 1\.0\.0\n\n> \*\*This is a release candidate\.\*\* Until 1\.0\.0 ships, add `@next` to the package name in each command below.*`npx @laticent\/feybon@next deck\.md deck\.pdf`.*\n\n- Curated highlight\./);
  });

  test('a recovery run at the candidate\'s commit, with only a library left, still publishes to `next`', (t) => {
    const { f, bin, args } = releaseCommit(t, RC);
    for (const name of PUBLISH_SET) if (name !== '@laticent/calco') f.git('tag', `${name}@${f.version(name)}`);
    f.git('tag', `v${RC}`);
    const r = release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: bin, registry: (n) => n !== '@laticent/calco' });
    assert.deepEqual(r.published.map((p) => p.name), ['@laticent/calco']);
    assert.equal(args(), 'publish --tag next');
  });

  test('a candidate does not need the August v1.0.0 tag retired; 1.0.0 itself still does', (t) => {
    const rc = releaseCommit(t, RC);
    rc.f.git('tag', 'v1.0.0');
    const r = release.publish({ root: rc.f.dir, dry: true, skipChecks: true, changesetBin: rc.bin, registry: () => false });
    assert.ok(r.tags.includes(`v${RC}`), 'the candidate publishes past the August tag');
    const final = releaseCommit(t, '1.0.0');
    final.f.git('tag', 'v1.0.0');
    assert.throws(
      () => release.publish({ root: final.f.dir, dry: true, skipChecks: true, changesetBin: final.bin, registry: () => false }),
      /That is the August tag: retire it first/,
    );
  });

  test('a release (not a candidate) keeps npm\'s default tag', (t) => {
    const { f, bin, args, outputs } = releaseCommit(t, '1.0.0');
    const r = release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: bin, registry: () => false });
    assert.equal(args(), 'publish');
    assert.equal(r.distTag, null);
    assert.match(outputs(), /^prerelease=false$/m);
  });

  test('once any engine version shipped, a hand-set 1.0.0 is refused, never a second bootstrap', (t) => {
    const f = fixture(t, { engineVersion: '1.0.0' });
    f.git('tag', `${ENGINE}@${RC}`);
    assert.throws(() => release.releaseMode(f.dir, { registry: () => false }), /already shipped, so this is not the first release/);
  });

  test('a library bump alone cannot turn rc.1 into 1.0.0 (real `changeset version`)', (t) => {
    const f = fixture(t, { engineVersion: RC });
    f.git('tag', `v${RC}`);
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-29' });
    // battuta 0.1.0 → 0.2.0 leaves the engine's ^0.1.0, so Changesets patches the engine, and patch(rc.1) is 1.0.0.
    f.write('.changeset/lib.md', '---\n"@laticent/battuta": minor\n---\n\nA library change.\n');
    assert.throws(
      () => release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: RC }, lock: false }),
      /no pending changeset names the engine/,
    );
  });

  test('once rc.1 is on npm, the next engine changeset of any bump releases 1.0.0 (real `changeset version`)', (t) => {
    for (const bump of ['major', 'minor', 'patch']) {
      const f = fixture(t, { engineVersion: RC });
      release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-29' });
      f.write('.changeset/rename.md', `---\n"${ENGINE}": ${bump}\n"@laticent/battuta": minor\n---\n\nA rename that landed after rc.1.\n`);
      assert.equal(release.releaseMode(f.dir, { registry: () => true, hasTag: () => true }).mode, 'version');
      const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-01', engine: { version: RC }, lock: false });
      assert.equal(f.version(ENGINE), '1.0.0', `${bump}: rc.1 → 1.0.0, never 2.0.0`);
      assert.equal(f.version('@laticent/battuta'), '0.2.0', 'a library changeset still bumps its library');
      assert.equal(out.name, 'v1.0.0');
      assert.deepEqual(out.majors, [], 'rc.1 → 1.0.0 crosses no major line');
    }
  });

  test('the helpers', () => {
    assert.equal(release.isPrerelease('1.0.0-rc.1'), true);
    assert.equal(release.isPrerelease('1.0.0'), false);
    assert.equal(release.isPrerelease('1.0.0+build-7'), false, 'a `-` in build metadata is not a pre-release');
    assert.equal(release.notesVersion('1.0.0-rc.12'), '1.0.0');
    assert.equal(release.isBootstrapVersion('1.0.0-rc.2'), true);
    assert.equal(release.isBootstrapVersion('1.0.0-rc.01'), false);
  });
});

describe('the next candidate: a hand-set 1.0.0-rc.<N+1> after rc.N shipped (owner: rc.2 before 1.0.0)', () => {
  const RC1 = '1.0.0-rc.1';
  const RC2 = '1.0.0-rc.2';
  /** npm has exactly what the tags say shipped: rc.1 of the engine and 0.1.0 of every library. */
  const npmAfterRc1 = (name, version) => (name === ENGINE ? version === RC1 : version === '0.1.0');

  /**
   * The tree as it stands after rc.1 shipped (its release commit, tagged), with the engine then hand-set to
   * `engineVersion` on main. The unscoped `feybon` and `faybon` (LOCKSTEP, a `fixed` group with the engine) came
   * after rc.1, so they carry no tag and are not on npm; the hand-set moves them and their exact pins with the engine,
   * since Changesets refuses an exact internal dependency that misses the current version.
   */
  function afterRc1(t, engineVersion) {
    const f = fixture(t, { engineVersion: RC1 });
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-11-29' });
    for (const name of Object.keys(LOCKSTEP)) fs.rmSync(path.join(f.dir, dirOf(name), 'CHANGELOG.md'), { force: true });
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${RC1}`);
    for (const name of PUBLISH_SET) if (!LOCKSTEP[name]) f.git('tag', `${name}@${f.version(name)}`);
    f.git('tag', `v${RC1}`);
    for (const name of [ENGINE, ...Object.keys(LOCKSTEP)]) {
      const rel = `${dirOf(name)}/package.json`;
      const pkg = JSON.parse(f.read(rel));
      pkg.version = engineVersion;
      if (LOCKSTEP[name]) pkg.dependencies[LOCKSTEP[name]] = engineVersion;
      f.write(rel, `${JSON.stringify(pkg, null, 2)}\n`);
    }
    f.git('commit', '-q', '-am', `chore(release): hand-set ${engineVersion}`);
    return f;
  }

  /** Cut rc.2's release commit, as Release (prepare) does. */
  function cutRc2(f) {
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC2 }, lock: false, candidate: RC2 });
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${RC2}`);
  }

  test('rc.2, hand-set after rc.1 shipped, is a candidate: not a bootstrap, not refused', (t) => {
    const f = afterRc1(t, RC2);
    assert.equal(release.releaseMode(f.dir, { registry: npmAfterRc1 }).mode, 'candidate');
  });

  test('a candidate that skips one is refused (rc.3 after rc.1)', (t) => {
    const f = afterRc1(t, '1.0.0-rc.3');
    assert.throws(() => release.releaseMode(f.dir, { registry: npmAfterRc1 }), /skips a candidate: 1\.0\.0-rc\.1 shipped last, so the next is 1\.0\.0-rc\.2/);
  });

  test('a candidate at or below what already shipped is refused (rc.1 after rc.2)', (t) => {
    const f = afterRc1(t, RC2);
    f.git('tag', `${ENGINE}@${RC2}`);
    const pkg = JSON.parse(f.read('packages/feybon/package.json'));
    pkg.version = '1.0.0-rc.0';
    f.write('packages/feybon/package.json', `${JSON.stringify(pkg, null, 2)}\n`);
    assert.throws(
      () => release.releaseMode(f.dir, { registry: (n, v) => n === ENGINE && (v === RC1 || v === RC2) }),
      /never finished/, 'rc.0 is not a candidate at all',
    );
    // rc.1 is on npm, so with only rc.2 tagged (an rc.1 release that was never tagged) the engine at rc.1 still reads
    // as published. The refusal is for an UNPUBLISHED version at or below the newest tag.
    const g = afterRc1(t, RC2);
    g.git('tag', '-d', `${ENGINE}@${RC1}`);
    g.git('tag', `${ENGINE}@1.0.0-rc.3`);
    assert.throws(() => release.releaseMode(g.dir, { registry: npmAfterRc1 }), /at or below 1\.0\.0-rc\.3, which already shipped/);
  });

  test('a candidate on top of an rc.N that is tagged but not on npm is refused: finish that release first', (t) => {
    const f = afterRc1(t, RC2);
    assert.throws(() => release.releaseMode(f.dir, { registry: () => false }), /1\.0\.0-rc\.1 is tagged but not on npm/);
  });

  test('a candidate after 1.0.0 shipped is refused', (t) => {
    const f = afterRc1(t, RC2);
    f.git('tag', `${ENGINE}@1.0.0`);
    assert.throws(() => release.releaseMode(f.dir, { registry: npmAfterRc1 }), /candidate for 1\.0\.0, but @laticent\/feybon@1\.0\.0 already shipped\. A candidate comes before the release it leads to/);
  });

  test('the candidate versions the libraries as usual and pins the engine group at rc.2 (real `changeset version`)', (t) => {
    const f = afterRc1(t, RC2);
    f.write('.changeset/npm-page.md', `---\n"${ENGINE}": major\n"feybon": minor\n"@laticent/battuta": minor\n---\n\nThe npm page now explains how to install Feybon.\n`);
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC2 }, lock: false, candidate: RC2 });
    assert.equal(out.name, `v${RC2}`);
    assert.deepEqual(out.majors, [], 'rc.2 crosses no major line');
    assert.equal(f.version(ENGINE), RC2, 'never 1.0.0: a pre-release plus any bump drops the suffix, so the pin undoes it');
    for (const name of Object.keys(LOCKSTEP)) {
      const alias = JSON.parse(f.read(`${dirOf(name)}/package.json`));
      assert.equal(alias.version, RC2, `${name}: the fixed group moves with the engine`);
      assert.equal(alias.dependencies[LOCKSTEP[name]], RC2, `${name}: and its exact pin follows`);
    }
    assert.equal(f.version('@laticent/battuta'), '0.2.0', 'a library changeset still bumps its library, no -rc suffix');
    assert.equal(f.version('@laticent/cadenza'), '0.1.1', 'and Changesets still patches its dependent');
    assert.equal(f.version('@laticent/calco'), '0.1.0', 'a library nothing names stays put');
    const engineLog = f.read('packages/feybon/CHANGELOG.md');
    assert.match(engineLog, /^## 1\.0\.0-rc\.2\n\n### Major Changes\n\n- The npm page now explains how to install Feybon\./m);
    assert.doesNotMatch(engineLog, /^## 1\.0\.0\s*$/m, 'no 1.0.0 section');
    assert.ok(engineLog.indexOf('## 1.0.0-rc.2') < engineLog.indexOf('## 1.0.0-rc.1'), 'rc.2 stacks above rc.1');
    assert.match(f.read('packages/feybon-alias/CHANGELOG.md'), /^## 1\.0\.0-rc\.2$/m);
    assert.match(f.read('libs/battuta/CHANGELOG.md'), /^## 0\.2\.0$/m);
    assert.deepEqual(fs.readdirSync(path.join(f.dir, '.changeset')).sort(), ['README.md', 'config.json'], 'the changeset is consumed');
  });

  test('a group member no changeset names gets its first-release line and exact dependency lines (real `changeset version`)', (t) => {
    const f = afterRc1(t, RC2);
    f.write('.changeset/engine.md', `---\n"${ENGINE}": patch\n---\n\nAn engine fix.\n`);
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC2 }, lock: false, candidate: RC2 });
    const log = f.read('packages/feybon-alias/CHANGELOG.md');
    assert.match(log, /^## 1\.0\.0-rc\.2\n\n- First release on npm, under the `next` tag with @laticent\/feybon 1\.0\.0-rc\.2\.\n/m);
    assert.match(log, /^ {2}- @laticent\/feybon@1\.0\.0-rc\.2$/m, 'the dependency line names the candidate');
    assert.doesNotMatch(log, /rc\.2-rc\.2|feybon@1\.0\.0$/m, '`feybon@1.0.0` inside `@laticent/feybon@…` is never rewritten twice');
    assert.deepEqual(release.changelogFirstLines(path.join(f.dir, 'packages/feybon-alias/CHANGELOG.md'), RC2).length, 1, 'the release notes get a line for it');
    assert.match(f.read('packages/faybon-alias/CHANGELOG.md'), /^ {2}- feybon@1\.0\.0-rc\.2$/m, 'faybon pins feybon, and its line names the candidate');
  });

  test('a candidate whose release commit already landed is refused: publish it, do not cut it again', (t) => {
    const f = afterRc1(t, RC2);
    cutRc2(f);
    assert.throws(() => release.releaseMode(f.dir, { registry: npmAfterRc1 }), /already has its CHANGELOG section, so its release commit landed but never reached npm/);
  });

  test('with nothing pending, the candidate still releases: rc.2 gets its own line, every library stays put', (t) => {
    const f = afterRc1(t, RC2);
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC2 }, lock: false, candidate: RC2 });
    assert.equal(out.name, `v${RC2}`);
    assert.match(f.read('packages/feybon/CHANGELOG.md'), /^## 1\.0\.0-rc\.2\n\n- Release candidate 2 for 1\.0\.0, on npm under the `next` tag: `npm install @laticent\/feybon@next`\.$/m);
    for (const name of PUBLISH_SET) if (name !== ENGINE) assert.equal(f.version(name), LOCKSTEP[name] ? RC2 : '0.1.0', name);
  });

  test('the candidate\'s release commit publishes under `next` with the rc banner, and only what moved', (t) => {
    const f = afterRc1(t, RC2);
    f.write('.changeset/lib.md', '---\n"@laticent/calco": patch\n---\n\nA calco fix.\n');
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC2 }, lock: false, candidate: RC2 });
    fs.mkdirSync(path.join(f.dir, 'tools'));
    fs.writeFileSync(path.join(f.dir, 'tools', 'build-release-zip.js'), '');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${RC2}`);
    const { bin, args } = stubChangeset(t);
    const r = release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: bin, registry: npmAfterRc1 });
    assert.deepEqual(r.published.map((p) => `${p.name}@${p.version}`).sort(), ['@laticent/calco@0.1.1', `${ENGINE}@${RC2}`, `faybon@${RC2}`, `feybon@${RC2}`], 'the unscoped names make their first publish');
    assert.equal(args(), 'publish --tag next');
    assert.ok(r.tags.includes(`v${RC2}`));
    assert.match(fs.readFileSync(r.notesFile, 'utf8'), /^# Feybon 1\.0\.0\n\n> \*\*This is a release candidate\.\*\* Until 1\.0\.0 ships, add `@next`/);
  });

  test('after rc.2 ships, the next engine changeset releases 1.0.0, as after rc.1 (real `changeset version`)', (t) => {
    const f = afterRc1(t, RC2);
    cutRc2(f);
    f.git('tag', `${ENGINE}@${RC2}`);
    const npmAfterRc2 = (name, version) => (name === ENGINE ? [RC1, RC2].includes(version) : version === '0.1.0');
    assert.equal(release.releaseMode(f.dir, { registry: npmAfterRc2 }).mode, 'version');
    f.write('.changeset/final.md', `---\n"${ENGINE}": major\n---\n\nFeybon 1.0.0 is the first stable release.\n`);
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-30', engine: { version: RC2 }, lock: false });
    assert.equal(f.version(ENGINE), '1.0.0');
    assert.equal(out.name, 'v1.0.0');
  });
});

describe('release candidates for any milestone, not only 1.0.0 (owner, 2026-12-27)', () => {
  /** A tree whose engine is hand-set to `engineVersion`, with `tags` already shipped and on npm. */
  function shipped(t, engineVersion, tags) {
    const f = fixture(t, { engineVersion });
    for (const v of tags) f.git('tag', `${ENGINE}@${v}`);
    const onNpm = (name, version) => name !== ENGINE || tags.includes(version);
    return { f, onNpm };
  }

  test('1.1.0-rc.1 after 1.0.0 shipped opens a new candidate line', (t) => {
    const { f, onNpm } = shipped(t, '1.1.0-rc.1', ['1.0.0-rc.1', '1.0.0-rc.2', '1.0.0']);
    assert.equal(release.releaseMode(f.dir, { registry: onNpm }).mode, 'candidate');
  });

  test('2.0.0-rc.3 after 2.0.0-rc.2 is the next round of that line', (t) => {
    const { f, onNpm } = shipped(t, '2.0.0-rc.3', ['1.0.0', '1.4.0', '2.0.0-rc.1', '2.0.0-rc.2']);
    assert.equal(release.releaseMode(f.dir, { registry: onNpm }).mode, 'candidate');
  });

  test('a new line starts at rc.1: 1.1.0-rc.2 with no 1.1.0 candidate shipped is refused', (t) => {
    const { f, onNpm } = shipped(t, '1.1.0-rc.2', ['1.0.0']);
    assert.throws(() => release.releaseMode(f.dir, { registry: onNpm }), /skips a candidate: no candidate of 1\.1\.0 shipped yet, so the next is 1\.1\.0-rc\.1/);
  });

  test('a candidate for a version at or below a shipped release is refused', (t) => {
    for (const v of ['1.0.0-rc.3', '0.9.0-rc.1', '1.2.0-rc.1']) {
      const { f, onNpm } = shipped(t, v, ['1.0.0', '1.2.0']);
      assert.throws(() => release.releaseMode(f.dir, { registry: onNpm }), /A candidate comes before the release it leads to/, v);
    }
  });

  test('a new line on top of a release that never reached npm is refused: finish that release first', (t) => {
    const { f, onNpm } = shipped(t, '1.1.0-rc.1', ['1.0.0']);
    // The `release: v1.0.1` commit landed (its CHANGELOG section is written), then its publish failed.
    f.write('packages/feybon/CHANGELOG.md', '# @laticent/feybon\n\n## 1.0.1\n\n- A fix.\n\n## 1.0.0\n\n- First.\n');
    assert.throws(() => release.releaseMode(f.dir, { registry: onNpm }), /@laticent\/feybon@1\.0\.1, the newest version in the engine's CHANGELOG, is not tagged and on npm/);
    f.git('tag', `${ENGINE}@1.0.1`);
    assert.equal(release.releaseMode(f.dir, { registry: (n, v) => onNpm(n, v) || v === '1.0.1' }).mode, 'candidate', 'once 1.0.1 shipped, the line opens');
  });

  test('`next` never moves backwards: a 1.1.0 candidate after a 2.0.0 candidate shipped is refused', (t) => {
    const { f, onNpm } = shipped(t, '1.1.0-rc.1', ['1.0.0', '2.0.0-rc.1']);
    assert.throws(() => release.releaseMode(f.dir, { registry: onNpm }), /would move that tag backwards/);
  });

  test('the candidate line names its own target in the changelog', (t) => {
    const { f } = shipped(t, '1.1.0-rc.1', ['1.0.0']);
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: '1.1.0-rc.1' }, lock: false, candidate: '1.1.0-rc.1' });
    assert.match(f.read('packages/feybon/CHANGELOG.md'), /^## 1\.1\.0-rc\.1\n\n- Release candidate 1 for 1\.1\.0, on npm under the `next` tag/m);
  });

  test('promotion lands on the target: a patch changeset takes 1.3.0-rc.2 to 1.3.0 (real `changeset version`)', (t) => {
    const f = fixture(t, { engineVersion: '1.3.0-rc.2' });
    f.write('.changeset/promote.md', `---\n"${ENGINE}": patch\n---\n\nFeybon 1.3.0 is out.\n`);
    const out = release.versionPrepare(f.dir, { dry: false, date: '2026-12-30', engine: { version: '1.3.0-rc.2' }, lock: false });
    assert.equal(f.version(ENGINE), '1.3.0');
    assert.equal(out.name, 'v1.3.0');
  });

  test('promotion never passes the target: a major changeset on 1.3.0-rc.2 (semver: 2.0.0) is refused', (t) => {
    const f = fixture(t, { engineVersion: '1.3.0-rc.2' });
    f.write('.changeset/promote.md', `---\n"${ENGINE}": major\n---\n\nFeybon 1.3.0 is out.\n`);
    assert.throws(
      () => release.versionPrepare(f.dir, { dry: false, date: '2026-12-30', engine: { version: '1.3.0-rc.2' }, lock: false }),
      /would move @laticent\/feybon 1\.3\.0-rc\.2 → 2\.0\.0, past 1\.3\.0/,
    );
  });

  test('a major changeset promotes 2.0.0-rc.1 to 2.0.0, its own target (real `changeset version`)', (t) => {
    const f = fixture(t, { engineVersion: '2.0.0-rc.1' });
    f.write('.changeset/promote.md', `---\n"${ENGINE}": major\n---\n\nFeybon 2.0.0 is out.\n`);
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-30', engine: { version: '2.0.0-rc.1' }, lock: false });
    assert.equal(f.version(ENGINE), '2.0.0');
  });

  test('rcTarget reads the version a candidate leads to', () => {
    assert.equal(release.rcTarget('2.0.0-rc.3'), '2.0.0');
    assert.equal(release.rcTarget('1.0.0'), null);
    assert.equal(release.rcTarget('1.0.0-beta.1'), null);
    assert.equal(release.rcTarget('1.0.0-rc.01'), null);
  });
});

describe('the publish gate runs before npm ci', () => {
  // release-publish.yml runs `tools/release.js --plan` before `npm ci`, so the release tools must load with
  // nothing installed. A top-level require of @changesets/parse once crashed that gate: the release commit
  // would have merged and published nothing (found by the card grader on PR #3471).
  test('the release tools load and plan from a tree with no node_modules', (t) => {
    const f = fixture(t);
    fs.mkdirSync(path.join(f.dir, 'tools'));
    for (const name of ['release.js', 'changesets.js', 'changelog.js', 'release-packages.js']) {
      fs.copyFileSync(path.join(ROOT, 'tools', name), path.join(f.dir, 'tools', name));
    }
    assert.ok(!fs.existsSync(path.join(f.dir, 'node_modules')));
    // planCommand is what `--plan` runs: the strict publish-set check, the plan, and the workflow outputs.
    const out = path.join(f.dir, 'gh-out');
    const script = [
      "const r = require('./tools/release.js');",
      "const plan = r.planCommand({ root: process.cwd(), registry: () => false, hasTag: () => false });",
      "process.stderr.write('PLANNED ' + plan.length);",
    ].join(' ');
    const res = require('node:child_process').spawnSync(process.execPath, ['-e', script], {
      cwd: f.dir, encoding: 'utf8', env: { ...process.env, NODE_PATH: '', GITHUB_OUTPUT: out },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stderr, new RegExp(`PLANNED ${PUBLISH_SET.length}`));
    assert.equal(fs.readFileSync(out, 'utf8'), 'release=true\nversion=1.0.0\nengine_due=true\n');
  });
});

describe('prepare, end to end', () => {
  test('the first release commits exactly the release surface and hands its outputs to the workflow', (t) => {
    const f = fixture(t);
    f.write('changelog.d/3505-late.fixed.md', '- A late fix.\n');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'a late fragment');
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gh-output-')), 'github-output');
    const prior = process.env.GITHUB_OUTPUT;
    process.env.GITHUB_OUTPUT = out;
    t.after(() => { if (prior === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = prior; });
    const r = release.prepare({ root: f.dir, skipChecks: true, build: false, registry: () => false });
    assert.equal(r.mode, 'bootstrap');
    assert.equal(f.git('log', '-1', '--format=%s'), 'release: v1.0.0');
    assert.equal(f.git('status', '--porcelain'), '', 'nothing left uncommitted');
    const changed = f.git('show', '--name-only', '--format=', 'HEAD').split('\n').sort();
    assert.equal(changed.filter((p) => p.endsWith('CHANGELOG.md')).length, PUBLISH_SET.length);
    assert.ok(changed.includes('changelog.d/3505-late.fixed.md') && changed.includes('changelog/pre-release-archive.md'));
    assert.ok(!changed.some((p) => p.endsWith('package.json')), 'the first release moves no version');
    assert.match(fs.readFileSync(out, 'utf8'), /^version=1\.0\.0\nname=v1\.0\.0\nbranch=release\/v1\.0\.0\nneeds_review=false\nmajors=\n$/);
  });

  test('a release refuses on a dirty tree', (t) => {
    const f = fixture(t);
    f.write('stray.txt', 'x');
    assert.throws(() => release.prepare({ root: f.dir, skipChecks: true, build: false, registry: () => false }), /working tree is dirty/);
  });
});

describe('the publish set', () => {
  test('the repository classifies every workspace (the default check build:check runs)', () => {
    assert.deepEqual(publishSetProblems(), []);
  });

  test('a public workspace in neither list is caught before it publishes by accident', (t) => {
    const f = fixture(t);
    const rootPkg = JSON.parse(f.read('package.json'));
    rootPkg.workspaces.push('libs/stray');
    f.write('package.json', JSON.stringify(rootPkg));
    f.write('libs/stray/package.json', JSON.stringify({ name: '@laticent/stray', version: '0.1.0' }));
    assert.match(publishSetProblems({ root: f.dir }).join('\n'), /@laticent\/stray .* is public but in neither PUBLISH_SET nor IGNORED/);
  });

  test('the real tree passes the release\'s strict check: every package in the set exists and is public', () => {
    assert.deepEqual(publishSetProblems({ strict: true }), []);
  });

  test('the build excuses a private unscoped name only while a release holds it back, and the release\'s own check never does', (t) => {
    // The engine's `prepack` runs `npm run build` (its ownership guard calls the default check) during a wave
    // that marks feybon and faybon private. Trial-publish caught it failing the engine's publish (run 52198385270).
    const f = fixture(t, { privateLibs: ['feybon'] });
    const prior = process.env.FEYBON_RELEASE_HELD;
    t.after(() => { if (prior === undefined) delete process.env.FEYBON_RELEASE_HELD; else process.env.FEYBON_RELEASE_HELD = prior; });
    const privateProblem = (opts) => publishSetProblems({ root: f.dir, ...opts }).filter((p) => /feybon is in PUBLISH_SET but "private": true/.test(p));
    delete process.env.FEYBON_RELEASE_HELD;
    assert.equal(privateProblem({}).length, 1, 'a private feybon fails the build');
    process.env.FEYBON_RELEASE_HELD = 'feybon,faybon';
    assert.equal(privateProblem({}).length, 0, 'not while the release holds it back');
    assert.equal(privateProblem({ strict: true }).length, 1, 'the release\'s strict preflight still refuses it');
    const g = fixture(t, { privateLibs: ['@laticent/calco'] });
    process.env.FEYBON_RELEASE_HELD = '@laticent/calco';
    assert.match(publishSetProblems({ root: g.dir }).join('\n'), /@laticent\/calco is in PUBLISH_SET but "private": true/, 'only an unscoped name can be held');
  });

  test('the ignore list in .changeset/config.json and IGNORED move together', (t) => {
    const f = fixture(t);
    const config = JSON.parse(f.read('.changeset/config.json'));
    config.ignore = [...config.ignore, '@laticent/veduta'];
    f.write('.changeset/config.json', JSON.stringify(config));
    assert.match(publishSetProblems({ root: f.dir }).join('\n'), /differs from IGNORED/);
  });

  test('a changeset that names a package outside the publish set fails the gate', (t) => {
    const f = fixture(t);
    f.write('.changeset/bad.md', `---\n"${UNPUBLISHED}": minor\n---\n\nCenno lights can dim.\n`);
    f.write('.changeset/bullet.md', '---\n"@laticent/battuta": patch\n---\n\n- A bullet first line.\n');
    f.write('.changeset/unquoted.md', '---\n@laticent/feybon: minor\n---\n\nUnquoted scope.\n');
    f.write('.changeset/readme.md', '---\n"@laticent/battuta": patch\n---\n\nA fix Changesets would never read.\n');
    f.write('.changeset/zero-major.md', '---\n"@laticent/battuta": major\n---\n\nFTT drops the packed encoding.\n');
    const problems = changesetProblems(path.join(f.dir, '.changeset')).join('\n');
    assert.match(problems, /zero-major\.md: `major` for @laticent\/battuta \(0\.1\.0\) would release it as 1\.0\.0/);
    assert.match(problems, /bad\.md: names @laticent\/cenno, which does not publish/);
    assert.match(problems, /unquoted\.md: Changesets cannot read it/, 'the gate reads a changeset the way `changeset version` will');
    assert.match(problems, /readme\.md: Changesets skips a file with this name/, '`@changesets/read` ignores README.md in any case');
    assert.match(problems, /bullet\.md: the first line .* is a heading, bullet or quote/);
  });
});

describe('staged publishing: npm holds a version for the owner\'s approval (rc.1 and rc.2, 2026-12)', () => {
  const RC = '1.0.0-rc.2';
  const held = (name) => `${name}@${RC} is probably held in npm's staged publishing: approve it on npmjs.com → ${name} → Staged Packages (2FA), then re-run Release (publish).`;

  /**
   * The rc.2 release commit: every library on npm and tagged, the engine and the unscoped names new. Its
   * `changeset publish` exits `code`, run for real (not dry), with tags kept local. `registry(name, check)` is
   * npm's answer on the check-th lookup of that package after the publish (the plan's own lookup is check 0).
   */
  function run(t, { code, registry, lib = null }) {
    const f = fixture(t, { engineVersion: RC });
    for (const name of PUBLISH_SET) if (name !== ENGINE && !LOCKSTEP[name] && name !== lib) f.git('tag', `${name}@${f.version(name)}`);
    f.git('tag', `${ENGINE}@1.0.0-rc.1`);
    for (const name of PUBLISH_SET) f.write(`${dirOf(name)}/CHANGELOG.md`, `# ${name}\n\n## ${f.version(name)}\n\n- x\n`);
    fs.mkdirSync(path.join(f.dir, 'tools'));
    fs.writeFileSync(path.join(f.dir, 'tools', 'build-release-zip.js'), '');
    fs.mkdirSync(path.join(f.dir, 'release-notes'), { recursive: true });
    f.write('.gitignore', 'release/\n');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${RC}`);
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-publish-'));
    t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
    const bin = path.join(scratch, 'changeset.sh');
    const calls = path.join(scratch, 'calls');
    // Each call logs the unscoped names Changesets would publish: those whose manifest is not private.
    const visible = Object.keys(LOCKSTEP).map((n) => `grep -q '"private": true' ${dirOf(n)}/package.json || printf '${n} ' >> '${calls}'`).join('\n');
    fs.writeFileSync(bin, `#!/bin/sh\n${visible}\necho "| $FEYBON_RELEASE_HELD" >> '${calls}'\nexit ${code}\n`, { mode: 0o755 });
    const prior = process.env.GITHUB_OUTPUT;
    process.env.GITHUB_OUTPUT = path.join(scratch, 'out');
    t.after(() => { if (prior === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = prior; });
    const checks = new Map();
    const lookup = (name) => {
      const n = checks.get(name) ?? 0;
      checks.set(name, n + 1);
      return !(name === ENGINE || LOCKSTEP[name] || name === lib) || registry(name, n);
    };
    const waits = [];
    let result = null;
    let err = null;
    try {
      result = release.publish({ root: f.dir, skipChecks: true, changesetBin: bin, registry: lookup, wait: (ms) => waits.push(ms) });
    } catch (e) {
      err = e;
    }
    const lines = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').slice(0, -1) : [];
    const waves = lines.map((l) => l.split('|')[0].trim());
    const heldEnv = lines.map((l) => l.split('|')[1].trim());
    return { f, err, result, waits, checks, waves, heldEnv };
  }

  test('an existing package whose new version npm holds gets the owner\'s approval step, not a retry', (t) => {
    // The engine has 1.0.0-rc.1 live; rc.2 sits in staging. The rc.1-era detector saw real versions and said "re-run".
    const { err } = run(t, { code: 0, registry: (n) => n !== ENGINE });
    assert.ok(err, 'a missing package must still fail the run');
    assert.ok(err.message.split('\n').includes(held(ENGINE)), err.message);
    assert.doesNotMatch(err.message, /not on npm after/, 'a held package is not a failure to retry');
  });

  test('a package npm serves only on a later check is tagged, not reported missing', (t) => {
    const second = run(t, { code: 0, registry: (n, check) => n !== ENGINE || check >= 2 });
    assert.equal(second.err, null);
    assert.ok(second.result.tags.includes(`${ENGINE}@${RC}`) && second.result.tags.includes(`v${RC}`));
    assert.deepEqual(second.waits, [20000], 'one injected wait, no real sleep');
    // rc.2: feybon was released from staging 16 s before the check. Five checks cover about 80 s.
    const fifth = run(t, { code: 0, registry: (n, check) => n !== ENGINE || check >= 5 });
    assert.equal(fifth.err, null, 'found on the fifth check');
    assert.deepEqual(fifth.waits, [20000, 20000, 20000, 20000]);
  });

  test('while npm holds the engine, feybon and faybon are not published at all, so neither goes live ahead of it', (t) => {
    // rc.2: npm released feybon and faybon from staging by itself within 2 minutes; the engine waited 8 for approval.
    const { f, err, waves, result } = run(t, { code: 0, registry: () => false });
    assert.equal(result, null);
    assert.deepEqual(waves, [''], 'one changeset publish, with both unscoped names left out');
    assert.ok(err.message.split('\n').includes(held(ENGINE)), err.message);
    for (const name of ['feybon', 'faybon']) {
      assert.match(err.message, new RegExp(`^${name}@1\\.0\\.0-rc\\.2 was not published: it pins (@laticent/)?feybon@1\\.0\\.0-rc\\.2, which npm does not serve yet`, 'm'));
      assert.doesNotMatch(err.message, new RegExp(`^${name}@[^ ]+ is probably held`, 'm'), `${name} was never handed to npm`);
    }
    assert.equal(f.git('status', '--porcelain'), '', 'every manifest is restored byte for byte');
    assert.equal(f.git('tag', '--list', 'feybon@*'), '');
  });

  test('once npm serves the engine, feybon publishes, then faybon once npm serves feybon, all in one run', (t) => {
    // Staging released the engine on its 3rd check, feybon on its 2nd: no approval needed, so one run finishes.
    const { err, result, waves, checks, heldEnv } = run(t, { code: 0, registry: (n, check) => (n === ENGINE ? check >= 3 : check >= 2) });
    assert.equal(err, null, err?.message);
    assert.deepEqual(heldEnv, ['faybon,feybon', 'faybon', ''], 'each call tells the engine\'s prepack build what it holds back');
    assert.deepEqual(waves, ['', 'feybon', 'feybon faybon'], 'the engine wave, then feybon, then faybon (Changesets skips feybon there: npm serves it)');
    for (const name of [ENGINE, 'feybon', 'faybon']) assert.ok(result.tags.includes(`${name}@${RC}`), name);
    assert.ok(checks.get('faybon') >= 2, 'faybon was asked about only after its own wave');
  });

  test('when npm serves the engine but holds feybon, faybon waits for feybon', (t) => {
    const { err, waves } = run(t, { code: 0, registry: (n, check) => n === ENGINE && check >= 1 });
    assert.deepEqual(waves, ['', 'feybon']);
    assert.ok(err.message.split('\n').includes(held('feybon')), err.message);
    assert.match(err.message, /^faybon@1\.0\.0-rc\.2 was not published: it pins feybon@1\.0\.0-rc\.2/m);
  });

  test('after a failed changeset publish, a package npm serves is still tagged, and the next wave does not run', (t) => {
    // Changesets publishes round by round, so a failure late in a call can leave earlier packages live.
    const { err, result, waves } = run(t, { code: 1, registry: (n, check) => n === ENGINE && check >= 1 });
    assert.equal(result, null);
    assert.deepEqual(waves, [''], 'no second wave after a failure');
    assert.equal(err.message, `not on npm after \`changeset publish\` (exit 1): faybon@${RC}, feybon@${RC}. Re-run Release (publish) to retry only these.`);
  });

  test('a library npm still holds stops the waves: a second changeset publish would hand it to npm again', (t) => {
    const lib = '@laticent/calco';
    const { err, waves } = run(t, { code: 0, lib, registry: (n, check) => n === ENGINE && check >= 1 });
    assert.deepEqual(waves, [''], 'no second changeset publish while calco is held');
    assert.match(err.message, /^@laticent\/calco@0\.1\.0 is probably held in npm's staged publishing/m);
    assert.match(err.message, /^feybon@1\.0\.0-rc\.2 was not published: a second publish in this run would hand npm the packages above again\./m);
    assert.doesNotMatch(err.message, /^feybon@\S+ was not published: it pins/m, 'npm serves the engine; say so truthfully');
  });

  test('an unscoped name already live while the engine it pins is held gets the loudest line', (t) => {
    // A re-run after npm released feybon from an earlier run's staging, while the engine is still held.
    const { err, result } = run(t, { code: 0, registry: (n) => n !== ENGINE });
    assert.equal(result, null);
    assert.match(err.message.split('\n')[0], /^feybon is live, but @laticent\/feybon@1\.0\.0-rc\.2, which it depends on, is not: installing feybon fails \(notarget\) until you approve @laticent\/feybon@1\.0\.0-rc\.2\. Approve it first\.$/);
    assert.doesNotMatch(err.message, /faybon is live/, 'faybon pins feybon, which npm serves');
  });

  test('the manifests come back byte for byte even when the publish throws', (t) => {
    const f = fixture(t, { engineVersion: RC });
    const pkgs = release.publishPlan(f.dir, { registry: () => false, hasTag: () => false }).filter((p) => LOCKSTEP[p.name]);
    const before = pkgs.map((p) => fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'));
    let seenPrivate = null;
    assert.throws(() => release.publishWithout(pkgs, () => {
      seenPrivate = pkgs.map((p) => JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8')).private);
      throw new Error('boom');
    }), /boom/);
    assert.deepEqual(seenPrivate, [true, true]);
    assert.deepEqual(pkgs.map((p) => fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8')), before);
  });

  test('a registry error on every check gets the plain retry, not the staging step', (t) => {
    const { err } = run(t, { code: 0, registry: (n, check) => { if (n === ENGINE && check >= 1) throw new Error('ETIMEDOUT'); return n !== ENGINE; } });
    assert.match(err.message, /npm could not be asked about @laticent\/feybon@1\.0\.0-rc\.2 \(a registry error on the last try\)\. Re-run Release \(publish\)/);
    assert.ok(!err.message.split('\n').includes(held(ENGINE)), 'no staging line for the same package');
    assert.doesNotMatch(err.message, /Staged Packages/);
  });

  test('libraries are approved dependencies first, not alphabetically', () => {
    // zeta sorts after alpha by name, but alpha pins zeta, so zeta must be approved first.
    const all = [
      { name: '@laticent/alpha', version: '0.2.0', deps: ['@laticent/zeta'] },
      { name: '@laticent/zeta', version: '0.2.0', deps: [] },
    ];
    const msg = release.missingMessage(0, all, { all });
    assert.match(msg, /Approve them in this order: @laticent\/zeta, @laticent\/alpha\./);
    const live = release.missingMessage(0, [all[1]], { all, served: new Set(['@laticent/alpha']) });
    assert.match(live.split('\n')[0], /^@laticent\/alpha is live, but @laticent\/zeta@0\.2\.0, which it depends on, is not/);
  });

  test('after a failed changeset publish, the message is the plain retry, unchanged', (t) => {
    const { err } = run(t, { code: 1, registry: () => false });
    assert.equal(
      err.message,
      `not on npm after \`changeset publish\` (exit 1): faybon@${RC}, feybon@${RC}, ${ENGINE}@${RC}. Re-run Release (publish) to retry only these.`,
    );
  });
});

describe('the unscoped names release in lockstep with the engine', () => {
  test('the repository holds the lockstep: one fixed group, one version, exact pins', () => {
    assert.deepEqual(publishSetProblems({ strict: true }), []);
  });

  test('a lockstep package at another version, or pinned loosely, or out of the fixed group is refused', (t) => {
    const f = fixture(t);
    const manifest = (name) => path.join(f.dir, dirOf(name), 'package.json');
    const edit = (name, fn) => {
      const pkg = JSON.parse(fs.readFileSync(manifest(name), 'utf8'));
      fn(pkg);
      fs.writeFileSync(manifest(name), `${JSON.stringify(pkg, null, 2)}\n`);
    };
    const problems = () => publishSetProblems({ strict: true, root: f.dir }).join('\n');
    assert.equal(problems(), '');
    edit('feybon', (p) => { p.version = '1.0.1'; });
    edit('faybon', (p) => { p.dependencies.feybon = '^1.0.0'; });
    const config = path.join(f.dir, '.changeset', 'config.json');
    fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), fixed: [] }, null, 2));
    assert.match(problems(), /feybon is 1\.0\.1 but @laticent\/feybon is 1\.0\.0/);
    assert.match(problems(), /faybon must depend on feybon at exactly 1\.0\.0 \(found "\^1\.0\.0"\)/);
    assert.match(problems(), /`fixed` has no group of exactly/);
  });
  test('the first release after rc.1 plans the unscoped names, which npm has never seen, and refuses nothing', (t) => {
    const RC = '1.0.0-rc.1';
    const f = fixture(t, { engineVersion: RC });
    release.bootstrapPrepare(f.dir, { dry: false, date: '2026-12-20' });
    fs.mkdirSync(path.join(f.dir, 'tools'));
    fs.writeFileSync(path.join(f.dir, 'tools', 'build-release-zip.js'), '');
    f.git('add', '-A');
    f.git('commit', '-q', '-m', `release: v${RC}`);
    // rc.1 shipped without the unscoped names: no tag, and nothing on npm at any version.
    for (const name of PUBLISH_SET) if (!LOCKSTEP[name]) f.git('tag', `${name}@${f.version(name)}`);
    assert.equal(release.releaseMode(f.dir, { registry: (n) => !LOCKSTEP[n] }).mode, 'version', 'an alias missing from npm is not "the previous release never finished"');

    f.write('.changeset/fix.md', `---\n"${ENGINE}": patch\n---\n\nA fix.\n`);
    release.versionPrepare(f.dir, { dry: false, date: '2026-12-28', engine: { version: RC }, lock: false });
    for (const name of Object.keys(LOCKSTEP)) assert.equal(f.version(name), f.version(ENGINE), `${name} moved with the engine`);
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'release: next');

    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-publish-'));
    t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
    const bin = path.join(scratch, 'changeset.sh');
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const prior = process.env.GITHUB_OUTPUT;
    process.env.GITHUB_OUTPUT = path.join(scratch, 'github-output');
    t.after(() => { if (prior === undefined) delete process.env.GITHUB_OUTPUT; else process.env.GITHUB_OUTPUT = prior; });
    const r = release.publish({ root: f.dir, dry: true, skipChecks: true, changesetBin: bin, registry: () => false });
    const planned = r.published.map((p) => p.name);
    for (const name of Object.keys(LOCKSTEP)) assert.ok(planned.includes(name), `${name} is planned`);
    assert.ok(r.tags.includes(`feybon@${f.version(ENGINE)}`) && r.tags.includes(`faybon@${f.version(ENGINE)}`));
  });
});

describe('the Studio goes along: feybon.studio changes only with a new engine version', () => {
  const LIB = '---\n"@laticent/battuta": patch\n---\n\nA library fix.\n';
  const prepare = (f, opts = {}) => release.versionPrepare(f.dir, { dry: false, date: '2027-02-01', engine: { version: f.version(ENGINE) }, lock: false, ...opts });
  /** A released engine, then `files` changed on main. */
  function after(t, files, { engineVersion = '1.0.0', tag = true } = {}) {
    const f = fixture(t, { engineVersion });
    f.write('packages/feybon/CHANGELOG.md', `# @laticent/feybon\n\nIntro paragraph.\n\n## ${engineVersion}\n`);
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'release');
    if (tag) f.git('tag', `v${engineVersion}`);
    for (const [name, text] of Object.entries(files)) f.write(name, text);
    f.git('add', '-A');
    f.git('commit', '-q', '-m', 'change', '--allow-empty');
    return f;
  }

  test('a Studio fix beside a library release, or alone, brings an engine patch', (t) => {
    for (const files of [{ 'docs/src/components/studio/Fix.tsx': 'x', '.changeset/lib.md': LIB }, { 'docs/src/components/studio/Fix.tsx': 'x' }]) {
      const f = after(t, files);
      assert.equal(prepare(f).name, 'v1.0.1');
      assert.equal(f.version(ENGINE), '1.0.1');
      assert.match(f.read('packages/feybon/CHANGELOG.md'), /^- The Studio at feybon\.studio gets its latest fixes/m);
      assert.ok(!fs.existsSync(path.join(f.dir, '.changeset/the-studio-goes-along.md')));
    }
  });

  test('everything the Studio is built from counts: its chat reads the design skills, its layouts their docs', (t) => {
    const f = after(t, {});
    t.mock.method(console, 'log', () => {});
    for (const file of ['design/skills/feybon-deck.md', 'design/kit/index.json', 'design/editorial.md', 'lib/base/base.docs.md', 'package-lock.json', 'palettes/x/x.css', 'assets/fonts/a.woff2', 'exemplars/a.md', 'examples/media/a.jpg', 'feybon.js', 'tools/build-theme-core.js']) {
      f.git('reset', '-q', '--hard', 'v1.0.0');
      f.write(file, file === 'package-lock.json' ? '{ "lockfileVersion": 3 }' : 'x');
      f.git('add', '-A');
      f.git('commit', '-q', '-m', file);
      assert.doesNotThrow(() => prepare(f, { dry: true }), file); // without the patch: "nothing to release"
    }
  });

  test('no patch for what nobody sees in the Studio: a site page, a test, a note', (t) => {
    const f = after(t, { 'docs/src/content/docs/a.mdx': 'x', 'docs/src/lib/a.test.ts': 'x', 'docs/src/lib/README.md': 'x', 'docs/scripts/ios-safari/p.js': 'x', 'docs/e2e/a.spec.ts': 'x', 'engineering/a.md': 'x', '.changeset/lib.md': LIB });
    assert.match(prepare(f).name, /^libraries-/);
    assert.equal(f.version(ENGINE), '1.0.0');
    assert.throws(() => prepare(after(t, { 'docs/src/content/docs/a.mdx': 'x' })), /nothing to release/);
  });

  test('an engine entry already takes the Studio along: no second line', (t) => {
    const f = after(t, { 'docs/src/a.ts': 'x', '.changeset/e.md': `---\n"${ENGINE}": minor\n---\n\nA new chart.\n` });
    assert.equal(prepare(f).name, 'v1.1.0');
    assert.doesNotMatch(f.read('packages/feybon/CHANGELOG.md'), /The Studio at/);
  });

  test('while a candidate is out it is not promoted by this, and the release says what stays behind', (t) => {
    const f = after(t, { 'docs/src/a.ts': 'x', '.changeset/lib.md': LIB }, { engineVersion: '1.0.0-rc.3' });
    const warn = t.mock.method(console, 'warn', () => {});
    assert.match(prepare(f).name, /^libraries-/);
    assert.equal(f.version(ENGINE), '1.0.0-rc.3');
    assert.match(warn.mock.calls.map((c) => c.arguments[0]).join('\n'), /feybon\.studio stays as it is until the next candidate or 1\.0\.0/);
  });

  test('without the last tag it stops: it cannot tell', (t) => {
    assert.throws(() => prepare(after(t, { '.changeset/lib.md': LIB }, { tag: false })), /no tag v1\.0\.0/);
  });
});
