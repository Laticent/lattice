/**
 * tools/npm-dist-tag.js (RELEASE.md, "Moving a dist-tag") against a fake npm that keeps state:
 * published versions, dist-tags, and every write. No network (#32). Each guard must refuse before
 * any write; a tag in place is a no-op; a dry run writes nothing; an add npm reports but does not
 * apply fails loudly; the token never reaches output.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const semver = require('semver');
const { PUBLISH_SET } = require('../../../tools/release-packages.js');
const {
  ENGINE_GROUP,
  ENGINE_GROUP_MEMBERS,
  compareVersions,
  isVersion,
  parseArgs,
  redact,
  run,
  tagProblem,
  targetsFor,
} = require('../../../tools/npm-dist-tag.js');

const RC1 = '1.0.0-rc.1';
const RC2 = '1.0.0-rc.2';

/** The registry as it stood on 2026-12-27, unless a test says otherwise. */
function fakeNpm({ registry, failAdd = null, ignoreAdd = null, viewError = null, onTagsRead = null } = {}) {
  const state = {
    registry: registry || {
      '@laticent/feybon': { versions: [RC1, RC2], tags: { latest: RC1, next: RC2 } },
      feybon: { versions: [RC2], tags: { latest: RC2, next: RC2 } },
      faybon: { versions: [RC2], tags: { latest: RC2, next: RC2 } },
      '@laticent/lente': { versions: ['0.1.0'], tags: { latest: '0.1.0' } },
    },
    writes: [],
    calls: [],
  };
  const e404 = { status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found' };
  const npm = (args) => {
    state.calls.push(args.join(' '));
    if (args[0] === 'view') {
      if (viewError) return { status: 1, stdout: '', stderr: viewError };
      const spec = args[1];
      const at = spec.lastIndexOf('@');
      if (args[2] === 'version') {
        const name = spec.slice(0, at);
        const version = spec.slice(at + 1);
        const pkg = state.registry[name];
        return pkg?.versions.includes(version) ? { status: 0, stdout: `${JSON.stringify(version)}\n`, stderr: '' } : e404;
      }
      if (args[2] === 'dist-tags') {
        if (onTagsRead) onTagsRead(spec, state);
        const pkg = state.registry[spec];
        return pkg ? { status: 0, stdout: JSON.stringify(pkg.tags), stderr: '' } : e404;
      }
    }
    if (args[0] === 'dist-tag' && args[1] === 'add') {
      state.writes.push(args.join(' '));
      const at = args[2].lastIndexOf('@');
      const name = args[2].slice(0, at);
      if (failAdd === name) return { status: 1, stdout: '', stderr: 'npm error code E403' };
      if (ignoreAdd !== name) state.registry[name].tags[args[3]] = args[2].slice(at + 1);
      return { status: 0, stdout: `+${args[3]}: ${args[2]}\n`, stderr: '' };
    }
    throw new Error(`unexpected npm ${args.join(' ')}`);
  };
  return { npm, state };
}

/** Run with a fake npm and captured output. */
function go(opts, fake = fakeNpm()) {
  const out = [];
  const err = [];
  const result = run({ tag: 'latest', ...opts, npm: fake.npm, log: (l) => out.push(l), error: (l) => err.push(l), env: opts.env || {} });
  return { ...result, out: out.join('\n'), err: err.join('\n'), state: fake.state };
}

test('the engine group is the engine and its lockstep names, all in PUBLISH_SET', () => {
  assert.deepEqual(ENGINE_GROUP_MEMBERS, ['@laticent/feybon', 'feybon', 'faybon']);
  for (const p of ENGINE_GROUP_MEMBERS) assert.ok(PUBLISH_SET.includes(p), p);
  assert.deepEqual(targetsFor(ENGINE_GROUP), ENGINE_GROUP_MEMBERS);
  for (const p of PUBLISH_SET) assert.deepEqual(targetsFor(p), [p]);
  assert.throws(() => targetsFor('@laticent/vetrina'), /not in PUBLISH_SET/);
  assert.throws(() => targetsFor('left-pad'), /not in PUBLISH_SET/);
});

test('moves latest to rc.2 for the engine group, then verifies each', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2 });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.state.writes, ['dist-tag add @laticent/feybon@1.0.0-rc.2 latest']);
  assert.deepEqual(r.changed, ['@laticent/feybon']);
  assert.deepEqual(r.already, ['feybon', 'faybon']);
  assert.equal(r.state.registry['@laticent/feybon'].tags.latest, RC2);
  assert.equal(r.state.registry['@laticent/feybon'].tags.next, RC2, 'next is untouched');
  assert.match(r.out, /"latest" was 1\.0\.0-rc\.1/);
  assert.match(r.out, /feybon: "latest" already points at 1\.0\.0-rc\.2; nothing to do/);
  // The tag is re-read right before the add, and verified right after.
  const add = r.state.calls.indexOf('dist-tag add @laticent/feybon@1.0.0-rc.2 latest');
  assert.equal(r.state.calls[add - 1], 'view @laticent/feybon dist-tags --json');
  assert.equal(r.state.calls[add + 1], 'view @laticent/feybon dist-tags --json');
});

test('a second run is a no-op that says so', () => {
  const fake = fakeNpm();
  assert.equal(go({ pkg: ENGINE_GROUP, version: RC2 }, fake).code, 0);
  fake.state.writes.length = 0;
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fake);
  assert.equal(r.code, 0);
  assert.deepEqual(r.state.writes, []);
  assert.deepEqual(r.already, ENGINE_GROUP_MEMBERS);
  assert.match(r.out, /done: 0 moved, 3 already in place/);
});

test('a dry run prints the exact command and writes nothing', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2, dryRun: true });
  assert.equal(r.code, 0);
  assert.deepEqual(r.state.writes, []);
  assert.equal(r.state.registry['@laticent/feybon'].tags.latest, RC1);
  assert.match(r.out, /would run `npm dist-tag add @laticent\/feybon@1\.0\.0-rc\.2 latest` \("latest" is 1\.0\.0-rc\.1 now\)/);
  assert.match(r.out, /DRY RUN done: 1 would move, 2 already in place/);
});

test('one target missing the version refuses the whole run, before any write', () => {
  const registry = {
    '@laticent/feybon': { versions: [RC1, RC2], tags: { latest: RC1 } },
    feybon: { versions: [RC1], tags: { latest: RC1 } },
    faybon: { versions: [RC2], tags: { latest: RC1 } },
  };
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ registry }));
  assert.equal(r.code, 1);
  assert.deepEqual(r.state.writes, []);
  assert.match(r.err, /^::error::not on npm: feybon@1\.0\.0-rc\.2\. Nothing was changed\./);
  assert.ok(!r.state.calls.some((c) => c.includes('dist-tags')), 'no tag is even read before every version is confirmed');
});

test('a package npm has never heard of refuses (E404 on the package itself)', () => {
  const registry = { '@laticent/lente': { versions: ['0.1.0'], tags: { latest: '0.1.0' } } };
  const r = go({ pkg: '@laticent/trama', version: '0.1.0' }, fakeNpm({ registry }));
  assert.equal(r.code, 1);
  assert.match(r.err, /not on npm: @laticent\/trama@0\.1\.0/);
  assert.deepEqual(r.state.writes, []);
});

test('npm failing for another reason refuses: it never reads as "missing" or "present"', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ viewError: 'npm error code ETIMEDOUT' }));
  assert.equal(r.code, 1);
  assert.match(r.err, /could not check @laticent\/feybon@1\.0\.0-rc\.2 on npm .*ETIMEDOUT/);
  assert.deepEqual(r.state.writes, []);
});

test('the guards refuse before npm is called at all', () => {
  const cases = [
    [{ pkg: ENGINE_GROUP, version: 'v1.0.0-rc.2' }, /not a semver version/],
    [{ pkg: ENGINE_GROUP, version: '^1.0.0' }, /not a semver version/],
    [{ pkg: ENGINE_GROUP, version: '1.0' }, /not a semver version/],
    [{ pkg: ENGINE_GROUP, version: '' }, /not a semver version/],
    [{ pkg: ENGINE_GROUP, version: '1.0.0-rc.2+build.1' }, /build metadata/],
    [{ pkg: ENGINE_GROUP, version: RC2, tag: 'v1' }, /semver range/],
    [{ pkg: ENGINE_GROUP, version: RC2, tag: 'x' }, /semver range/],
    [{ pkg: ENGINE_GROUP, version: RC2, tag: '1.0.0' }, /must start with a letter/],
    [{ pkg: ENGINE_GROUP, version: RC2, tag: 'latest; rm -rf /' }, /must start with a letter/],
    [{ pkg: '@laticent/vetrina', version: RC2 }, /not in PUBLISH_SET/],
  ];
  for (const [opts, want] of cases) {
    const fake = fakeNpm();
    const r = go(opts, fake);
    assert.equal(r.code, 1, JSON.stringify(opts));
    assert.match(r.err, want, JSON.stringify(opts));
    assert.deepEqual(fake.state.calls, [], `${JSON.stringify(opts)} called npm`);
  }
});

test('a tag that moves after the plan read (a release beside this run) stops the run before its add', () => {
  // A stable publish sets latest to 1.0.0 between the plan's read and the add: the add must not undo it.
  let reads = 0;
  const onTagsRead = (spec, state) => {
    if (spec !== '@laticent/feybon') return;
    reads++;
    if (reads === 2) {
      state.registry[spec].versions.push('1.0.0');
      state.registry[spec].tags.latest = '1.0.0';
    }
  };
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ onTagsRead }));
  assert.equal(r.code, 1);
  assert.match(r.err, /@laticent\/feybon: "latest" moved from 1\.0\.0-rc\.1 to 1\.0\.0 since the plan/);
  assert.deepEqual(r.state.writes, []);
  assert.equal(r.state.registry['@laticent/feybon'].tags.latest, '1.0.0', 'the release\'s tag stands');
});

test('an add npm accepts but does not apply fails loudly', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ ignoreAdd: '@laticent/feybon' }));
  assert.equal(r.code, 1);
  assert.match(r.err, /^::error::@laticent\/feybon: "latest" points at 1\.0\.0-rc\.1 after the add, not 1\.0\.0-rc\.2/);
});

test('an add npm refuses fails the run and names what already moved', () => {
  const registry = {
    '@laticent/feybon': { versions: [RC2], tags: { latest: RC1 } },
    feybon: { versions: [RC2], tags: { latest: RC1 } },
    faybon: { versions: [RC2], tags: { latest: RC1 } },
  };
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ registry, failAdd: 'feybon' }));
  assert.equal(r.code, 1);
  assert.match(r.err, /npm dist-tag add failed for feybon@1\.0\.0-rc\.2 .*E403/);
  assert.deepEqual(r.changed, ['@laticent/feybon']);
  assert.match(r.out, /moved before the failure: @laticent\/feybon/);
  assert.equal(r.state.writes.length, 2, 'stops at the first failure: faybon is not attempted');
});

test('a rollback refuses unless allowed, and says what the tag is now', () => {
  const registry = { '@laticent/lente': { versions: ['0.1.0', '0.2.0'], tags: { latest: '0.2.0' } } };
  const refused = go({ pkg: '@laticent/lente', version: '0.1.0' }, fakeNpm({ registry: structuredClone(registry) }));
  assert.equal(refused.code, 1);
  assert.match(refused.err, /@laticent\/lente "latest" is 0\.2\.0, above 0\.1\.0\. Moving it down is a rollback/);
  assert.deepEqual(refused.state.writes, []);

  const allowed = go({ pkg: '@laticent/lente', version: '0.1.0', allowDowngrade: true }, fakeNpm({ registry: structuredClone(registry) }));
  assert.equal(allowed.code, 0, allowed.err);
  assert.deepEqual(allowed.state.writes, ['dist-tag add @laticent/lente@0.1.0 latest']);
  assert.match(allowed.out, /rollback allowed, "latest" goes down from 0\.2\.0 to 0\.1\.0/);
});

test('a new tag (unset today) is added', () => {
  const r = go({ pkg: '@laticent/lente', version: '0.1.0', tag: 'stable' });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.state.writes, ['dist-tag add @laticent/lente@0.1.0 stable']);
  assert.match(r.out, /"stable" was unset/);
});

test('the token never reaches output, even when npm echoes it', () => {
  const token = 'npm_SECRETSECRETSECRET1234';
  const fake = fakeNpm({ viewError: `npm error 401 bad token ${token}` });
  const r = go({ pkg: ENGINE_GROUP, version: RC2, env: { NODE_AUTH_TOKEN: token } }, fake);
  assert.equal(r.code, 1);
  assert.ok(!`${r.out}\n${r.err}`.includes(token), 'token leaked');
  assert.match(r.err, /bad token \*\*\*/);
  assert.equal(redact(`a ${token} b ${token}`, { NPM_TOKEN: token }), 'a *** b ***');
});

test('no tag the guard accepts is a semver range (checked against the real semver)', () => {
  const corpus = [
    'latest', 'next', 'beta', 'alpha', 'rc', 'canary', 'stable', 'legacy', 'next-1', 'v', 'vnext', 'x1', 'x-1', 'xmas',
    'x', 'X', 'x.x', 'X.1', 'x.x.x', 'v1', 'V1', 'v1.0', 'v1.0.0', 'v0', 'a1', 'a.b', 'next_2', 'x.1', 'x.X.1',
  ];
  for (const tag of corpus) {
    if (tagProblem(tag) === null) assert.equal(semver.validRange(tag), null, `"${tag}" accepted but is a range`);
  }
  // Every string of up to 5 characters over the characters ranges are made of, plus one plain letter.
  const alphabet = ['x', 'X', 'v', 'V', '0', '1', '.', '-', '_', 'a', '*'];
  let level = [''];
  let checked = 0;
  for (let len = 1; len <= 5; len++) {
    level = level.flatMap((prefix) => alphabet.map((c) => prefix + c));
    for (const tag of level) {
      checked++;
      if (tagProblem(tag) === null) assert.equal(semver.validRange(tag), null, `"${tag}" accepted but is a range`);
    }
  }
  assert.ok(checked > 170000, `checked ${checked}`);
  for (const tag of ['x', 'X', 'v1', 'v1.0', 'x.x', 'vx', 'vX', 'vv1', 'vx.x', 'VVV10']) assert.notEqual(tagProblem(tag), null, tag);
  for (const tag of ['latest', 'next', 'beta', 'legacy']) assert.equal(tagProblem(tag), null, tag);
});

test('isVersion and compareVersions agree with semver', () => {
  const versions = ['0.1.0', '0.2.0', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0-rc.2', '1.0.0-rc.10', '1.0.0', '1.0.1', '1.1.0', '2.0.0', '1.0.0+build.1'];
  for (const v of versions) assert.ok(isVersion(v), v);
  for (const v of ['v1.0.0', '1.0', '01.0.0', '1.0.0-', '^1.0.0', '1.0.0 ', '']) assert.ok(!isVersion(v), v);
  for (const a of versions) {
    for (const b of versions) assert.equal(compareVersions(a, b), semver.compare(a, b), `${a} vs ${b}`);
  }
});

test('parseArgs reads the workflow\'s flags and refuses anything else', () => {
  assert.deepEqual(parseArgs(['--package', 'feybon', '--version', RC2, '--tag', 'latest', '--dry-run']), {
    pkg: 'feybon',
    version: RC2,
    tag: 'latest',
    dryRun: true,
    allowDowngrade: false,
  });
  assert.equal(parseArgs(['--package', 'feybon', '--version', RC2, '--allow-downgrade']).allowDowngrade, true);
  assert.equal(parseArgs(['--package', 'feybon', '--version', RC2]).tag, 'latest');
  assert.throws(() => parseArgs(['--force']), /unknown or incomplete argument/);
  assert.throws(() => parseArgs(['--version']), /unknown or incomplete argument/);
});
