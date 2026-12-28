/**
 * tools/npm-dist-tag.js (RELEASE.md, "Moving a dist-tag") against a fake npm that keeps state:
 * published versions, dist-tags, and every write. No network (#32). Each guard must refuse before
 * any write; a tag in place is a no-op; a dry run writes nothing; an add npm reports but does not
 * apply fails loudly; a registry that serves the old tag for a few reads after the add is waited out,
 * with a wait that never sleeps; the token never reaches output.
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
  VERIFY_INTERVAL_MS,
  VERIFY_POLLS,
  parseArgs,
  redact,
  run,
  tagProblem,
  targetsFor,
} = require('../../../tools/npm-dist-tag.js');

const RC1 = '1.0.0-rc.1';
const RC2 = '1.0.0-rc.2';

/**
 * The registry as it stood on 2026-12-27, unless a test says otherwise. `staleReads: n` serves each
 * package's tags as they were before its add for the next n reads after it (run 52218880498);
 * `tagsError` fails every tag read.
 */
function fakeNpm({ registry, failAdd = null, ignoreAdd = null, viewError = null, onTagsRead = null, staleReads = 0, tagsError = null } = {}) {
  const state = {
    registry: registry || {
      '@laticent/feybon': { versions: [RC1, RC2], tags: { latest: RC1, next: RC2 } },
      feybon: { versions: [RC2], tags: { latest: RC2, next: RC2 } },
      faybon: { versions: [RC2], tags: { latest: RC2, next: RC2 } },
      '@laticent/lente': { versions: ['0.1.0'], tags: { latest: '0.1.0' } },
    },
    writes: [],
    calls: [],
    stale: {},
  };
  const e404 = { status: 1, stdout: '', stderr: 'npm error code E404\nnpm error 404 Not Found' };
  const splitSpec = (spec) => [spec.slice(0, spec.lastIndexOf('@')), spec.slice(spec.lastIndexOf('@') + 1)];
  // `npm view <pkg>@<version> version --json`
  const view = (args) => {
    if (viewError) return { status: 1, stdout: '', stderr: viewError };
    const [name, version] = splitSpec(args[1]);
    return state.registry[name]?.versions.includes(version) ? { status: 0, stdout: `${JSON.stringify(version)}\n`, stderr: '' } : e404;
  };
  // `npm dist-tag ls <pkg>`: one `tag: version` line each, stale for `staleReads` reads after an add.
  const ls = ([, , name]) => {
    const failure = typeof tagsError === 'function' ? tagsError(state) : tagsError;
    if (failure) return { status: 1, stdout: '', stderr: failure };
    if (onTagsRead) onTagsRead(name, state);
    const pkg = state.registry[name];
    if (!pkg) return e404;
    const lag = state.stale[name];
    const stale = lag?.left > 0;
    if (stale) lag.left--;
    const tags = stale ? lag.tags : pkg.tags;
    return { status: 0, stdout: Object.entries(tags).map(([t, v]) => `${t}: ${v}\n`).join(''), stderr: '' };
  };
  // `npm dist-tag add <pkg>@<version> <tag>`
  const add = (args) => {
    state.writes.push(args.join(' '));
    const [name, version] = splitSpec(args[2]);
    if (failAdd === name) return { status: 1, stdout: '', stderr: 'npm error code E403' };
    if (staleReads) state.stale[name] = { left: staleReads, tags: { ...state.registry[name].tags } };
    if (ignoreAdd !== name) state.registry[name].tags[args[3]] = version;
    return { status: 0, stdout: `+${args[3]}: ${args[2]}\n`, stderr: '' };
  };
  const commands = { 'view version': view, 'dist-tag ls': ls, 'dist-tag add': add };
  const npm = (args) => {
    state.calls.push(args.join(' '));
    const handler = commands[args[0] === 'view' ? `view ${args[2]}` : `${args[0]} ${args[1]}`];
    if (!handler) throw new Error(`unexpected npm ${args.join(' ')}`);
    return handler(args);
  };
  return { npm, state };
}

/** Run with a fake npm and captured output. */
function go(opts, fake = fakeNpm()) {
  const out = [];
  const err = [];
  const waits = [];
  const wait = (ms) => waits.push(ms);
  const result = run({ tag: 'latest', wait, ...opts, npm: fake.npm, log: (l) => out.push(l), error: (l) => err.push(l), env: opts.env || {} });
  return { ...result, out: out.join('\n'), err: err.join('\n'), state: fake.state, waits };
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
  assert.equal(r.state.calls[add - 1], 'dist-tag ls @laticent/feybon');
  assert.equal(r.state.calls[add + 1], 'dist-tag ls @laticent/feybon');
  assert.deepEqual(r.waits, [], 'a tag that reads right the first time costs no wait');
  // Every tag read goes past the edge cache: none reads the packument's dist-tags.
  assert.ok(!r.state.calls.some((c) => c.includes('dist-tags')), r.state.calls.join('\n'));
});

test('a registry that serves the old tag for a few reads after the add is waited out (run 52218880498)', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ staleReads: 3 }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /@laticent\/feybon: verified, "latest" -> 1\.0\.0-rc\.2/);
  assert.deepEqual(r.waits, [VERIFY_INTERVAL_MS, VERIFY_INTERVAL_MS, VERIFY_INTERVAL_MS], 'one wait per stale read');
  assert.deepEqual(r.state.writes, ['dist-tag add @laticent/feybon@1.0.0-rc.2 latest'], 'waiting never adds again');
});

test('the post-add check gives up after about 60 s of reads, with the same clear error', () => {
  assert.ok(Math.abs((VERIFY_POLLS - 1) * VERIFY_INTERVAL_MS - 60000) <= 10000, 'about 60 s');
  const lastChance = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ staleReads: VERIFY_POLLS - 1 }));
  assert.equal(lastChance.code, 0, `the last read still counts: ${lastChance.err}`);
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ staleReads: VERIFY_POLLS }));
  assert.equal(r.code, 1);
  assert.equal(r.waits.length, VERIFY_POLLS - 1, 'no wait after the last read');
  assert.deepEqual(r.state.writes, ['dist-tag add @laticent/feybon@1.0.0-rc.2 latest'], 'the failure path never adds again');
  assert.match(r.err, /^::error::@laticent\/feybon: "latest" points at 1\.0\.0-rc\.1 after the add, not 1\.0\.0-rc\.2, after 7 reads over 60 s/);
});

test('a tag read that keeps failing after the add fails the run, naming the add and the read error', () => {
  const tagsError = (state) => (state.writes.length ? 'npm error code ETIMEDOUT' : null);
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ tagsError }));
  assert.equal(r.code, 1);
  assert.match(r.err, /^::error::@laticent\/feybon: could not confirm "latest" after the add, after 7 reads over 60 s: could not read the dist-tags .*ETIMEDOUT/);
  assert.equal(r.waits.length, VERIFY_POLLS - 1);
});

test('`npm dist-tag ls` output parses tag by tag; a line it cannot read is an error, never a guess', () => {
  const withLs = (stdout, stderr = '') => (args) => {
    if (args[0] === 'view') return { status: 0, stdout: `${JSON.stringify(args[1].slice(args[1].lastIndexOf('@') + 1))}\n`, stderr: '' };
    if (args[0] === 'dist-tag' && args[1] === 'ls') return { status: 0, stdout, stderr };
    throw new Error(`unexpected npm ${args.join(' ')}`);
  };
  const plan = (stdout, stderr) => {
    const out = [];
    const err = [];
    const r = run({ pkg: '@laticent/feybon', version: RC2, tag: 'beta', dryRun: true, npm: withLs(stdout, stderr), log: (l) => out.push(l), error: (l) => err.push(l), env: {}, wait: () => {} });
    return { ...r, out: out.join('\n'), err: err.join('\n') };
  };
  // Several tags, pre-release versions, blank lines, CRLF and a trailing space; warnings on stderr are ignored.
  const many = plan('latest: 1.0.0-rc.1\r\n\nnext: 1.0.0-rc.2 \nbeta: 2.0.0-beta.10\n', 'npm warn config something\n');
  assert.equal(many.code, 1, 'beta 2.0.0-beta.10 is above rc.2, so the rollback guard read the right tag');
  assert.match(many.err, /"beta" is 2\.0\.0-beta\.10, above 1\.0\.0-rc\.2/);
  // A tag the package does not have reads as unset.
  const unset = plan('latest: 1.0.0-rc.1\n');
  assert.equal(unset.code, 0, unset.err);
  assert.match(unset.out, /"beta" is unset now/);
  // No tags at all is an empty list, not an error.
  assert.equal(plan('').code, 0);
  // A line that is not `tag: version` refuses rather than reading a wrong value.
  for (const odd of ['latest 1.0.0-rc.1\n', 'latest: 1.0.0 rc.1\n', '{"latest":"1.0.0-rc.1"}\n']) {
    const r = plan(odd);
    assert.equal(r.code, 1, odd);
    assert.match(r.err, /could not read the dist-tags of @laticent\/feybon/, odd);
  }
});

test('a tag read that fails is an error, never an empty tag list', () => {
  const r = go({ pkg: ENGINE_GROUP, version: RC2 }, fakeNpm({ tagsError: 'npm error code E401' }));
  assert.equal(r.code, 1);
  assert.match(r.err, /could not read the dist-tags of @laticent\/feybon \(exit 1\): npm error code E401/);
  assert.deepEqual(r.state.writes, []);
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
  assert.ok(!r.state.calls.some((c) => c.startsWith('dist-tag ls')), 'no tag is even read before every version is confirmed');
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
  assert.match(r.err, /^::error::@laticent\/feybon: "latest" points at 1\.0\.0-rc\.1 after the add, not 1\.0\.0-rc\.2, after 7 reads/);
  assert.equal(r.waits.length, VERIFY_POLLS - 1);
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
