/**
 * tools/retire-august-tag.js (RELEASE.md, release-day step 3) against a fake GitHub that keeps
 * state: tags, releases, and every write. The guards must refuse before any write; the steps
 * must run in the safe order and skip what is done; a failure midway must leave v1.0.0 in place.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { AUGUST_SHA, OLD_TAG, NEW_TAG, RELEASE_ID, Refusal, run } = require('../../../tools/retire-august-tag.js');

const OTHER_SHA = '1111111111111111111111111111111111111111';

/** A fake repo. `tags` maps name → { type, sha } (an annotated tag also lists `tagObjects`). */
function fakeGitHub({ tags = { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA } }, release, tagObjects = {}, failOn = null } = {}) {
  const state = {
    tags: { 'v1.0.0-rc.1': { type: 'commit', sha: OTHER_SHA }, ...tags },
    releases: { [RELEASE_ID]: { id: RELEASE_ID, tag_name: OLD_TAG, name: OLD_TAG, prerelease: false, ...release } },
    writes: [],
  };
  const gh = {
    async request(method, p, body) {
      if (method !== 'GET') state.writes.push(`${method} ${p}`);
      if (failOn && `${method} ${p}` === failOn) return { status: 500, data: { message: 'boom' } };
      let m;
      if (method === 'GET' && (m = p.match(/^\/git\/ref\/tags\/(.+)$/))) {
        const t = state.tags[m[1]];
        return t ? { status: 200, data: { object: t } } : { status: 404, data: { message: 'Not Found' } };
      }
      if (method === 'GET' && (m = p.match(/^\/git\/tags\/(.+)$/))) {
        const o = tagObjects[m[1]];
        return o ? { status: 200, data: { object: o } } : { status: 404, data: null };
      }
      if (method === 'GET' && (m = p.match(/^\/releases\/tags\/(.+)$/))) {
        const r = Object.values(state.releases).find((x) => x.tag_name === m[1]);
        return r ? { status: 200, data: r } : { status: 404, data: null };
      }
      if (method === 'GET' && (m = p.match(/^\/releases\/(\d+)$/))) {
        const r = state.releases[m[1]];
        return r ? { status: 200, data: r } : { status: 404, data: null };
      }
      if (method === 'POST' && p === '/git/refs') {
        const name = body.ref.replace('refs/tags/', '');
        if (state.tags[name]) return { status: 422, data: { message: 'Reference already exists' } };
        state.tags[name] = { type: 'commit', sha: body.sha };
        return { status: 201, data: {} };
      }
      if (method === 'PATCH' && (m = p.match(/^\/releases\/(\d+)$/))) {
        Object.assign(state.releases[m[1]], { tag_name: body.tag_name, name: body.name, prerelease: body.prerelease });
        return { status: 200, data: state.releases[m[1]] };
      }
      if (method === 'DELETE' && (m = p.match(/^\/git\/refs\/tags\/(.+)$/))) {
        delete state.tags[m[1]];
        return { status: 204, data: null };
      }
      throw new Error(`unexpected ${method} ${p}`);
    },
  };
  return { gh, state };
}

const quiet = { log: () => {} };

test('a fresh run creates v0.9.0, then moves the release, then deletes v1.0.0', async () => {
  const { gh, state } = fakeGitHub();
  const { changed } = await run(gh, quiet);
  assert.deepEqual(changed, ['createTag', 'moveRelease', 'deleteTag']);
  assert.deepEqual(state.writes, ['POST /git/refs', `PATCH /releases/${RELEASE_ID}`, `DELETE /git/refs/tags/${OLD_TAG}`]);
  assert.deepEqual(state.tags[NEW_TAG], { type: 'commit', sha: AUGUST_SHA });
  assert.equal(state.tags[OLD_TAG], undefined);
  assert.deepEqual(state.tags['v1.0.0-rc.1'], { type: 'commit', sha: OTHER_SHA }, 'the candidate tag is untouched');
  const r = state.releases[RELEASE_ID];
  assert.deepEqual([r.tag_name, r.name, r.prerelease], [NEW_TAG, NEW_TAG, true]);
});

test('a second run is a no-op that says so', async () => {
  const { gh, state } = fakeGitHub();
  await run(gh, quiet);
  state.writes.length = 0;
  const lines = [];
  const { changed } = await run(gh, { log: (l) => lines.push(l) });
  assert.deepEqual(changed, []);
  assert.deepEqual(state.writes, []);
  assert.match(lines.join('\n'), /nothing to do/);
});

test('each half-done state resumes with only the missing steps', async (t) => {
  await t.test('v0.9.0 already there', async () => {
    const { gh, state } = fakeGitHub({ tags: { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA }, [NEW_TAG]: { type: 'commit', sha: AUGUST_SHA } } });
    assert.deepEqual((await run(gh, quiet)).changed, ['moveRelease', 'deleteTag']);
    assert.ok(!state.writes.includes('POST /git/refs'));
  });
  await t.test('release already moved, v1.0.0 still there', async () => {
    const { gh } = fakeGitHub({
      tags: { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA }, [NEW_TAG]: { type: 'commit', sha: AUGUST_SHA } },
      release: { tag_name: NEW_TAG, name: NEW_TAG, prerelease: true },
    });
    assert.deepEqual((await run(gh, quiet)).changed, ['deleteTag']);
  });
  await t.test('release on v0.9.0 but not yet a pre-release', async () => {
    const { gh } = fakeGitHub({ tags: { [NEW_TAG]: { type: 'commit', sha: AUGUST_SHA } }, release: { tag_name: NEW_TAG, name: OLD_TAG } });
    assert.deepEqual((await run(gh, quiet)).changed, ['moveRelease']);
  });
});

test('an annotated v1.0.0 is followed to its commit', async () => {
  const { gh } = fakeGitHub({
    tags: { [OLD_TAG]: { type: 'tag', sha: 'abc' } },
    tagObjects: { abc: { type: 'commit', sha: AUGUST_SHA } },
  });
  assert.deepEqual((await run(gh, quiet)).changed, ['createTag', 'moveRelease', 'deleteTag']);
});

test('the guard refuses, writing nothing', async (t) => {
  const cases = {
    'v1.0.0 at another commit': { tags: { [OLD_TAG]: { type: 'commit', sha: OTHER_SHA } } },
    'v0.9.0 at another commit': { tags: { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA }, [NEW_TAG]: { type: 'commit', sha: OTHER_SHA } } },
    'the release on another tag': { release: { tag_name: 'v1.0.0-rc.1' } },
  };
  for (const [name, opts] of Object.entries(cases)) {
    await t.test(name, async () => {
      const { gh, state } = fakeGitHub(opts);
      await assert.rejects(run(gh, quiet), Refusal);
      assert.deepEqual(state.writes, []);
    });
  }
  await t.test('the release missing', async () => {
    const { gh, state } = fakeGitHub();
    delete state.releases[RELEASE_ID];
    await assert.rejects(run(gh, quiet), /does not exist/);
    assert.deepEqual(state.writes, []);
  });
});

test('a dry run plans every step and writes nothing', async () => {
  const { gh, state } = fakeGitHub();
  const lines = [];
  await run(gh, { dryRun: true, log: (l) => lines.push(l) });
  assert.deepEqual(state.writes, []);
  assert.equal(lines.filter((l) => l.startsWith('do  :')).length, 3);
});

test('a failure moving the release keeps v1.0.0, and names what was done', async () => {
  const { gh, state } = fakeGitHub({ failOn: `PATCH /releases/${RELEASE_ID}` });
  const err = await run(gh, quiet).then(() => null, (e) => e);
  assert.match(err.message, /move release/);
  assert.deepEqual(err.changed, ['createTag']);
  assert.ok(state.tags[OLD_TAG], 'v1.0.0 survives, so the release never points at a deleted tag');
  assert.ok(!state.writes.some((w) => w.startsWith('DELETE')));
});

test('another release on v1.0.0 is refused before any write', async () => {
  const { gh, state } = fakeGitHub({ release: { tag_name: NEW_TAG, name: NEW_TAG, prerelease: true }, tags: { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA }, [NEW_TAG]: { type: 'commit', sha: AUGUST_SHA } } });
  state.releases[999] = { id: 999, tag_name: OLD_TAG, name: 'stray', prerelease: false };
  await assert.rejects(run(gh, quiet), /release 999 is also on v1\.0\.0/);
  assert.deepEqual(state.writes, []);
  assert.ok(state.tags[OLD_TAG]);
});

test('v1.0.0 is kept when the release move reports success but did not happen', async () => {
  const { gh, state } = fakeGitHub();
  const real = gh.request;
  gh.request = async (method, p, body) => {
    if (method === 'PATCH') {
      state.writes.push(`${method} ${p}`);
      return { status: 200, data: state.releases[RELEASE_ID] };
    }
    return real(method, p, body);
  };
  const err = await run(gh, quiet).then(() => null, (e) => e);
  assert.match(err.message, /still on v1\.0\.0/);
  assert.deepEqual(err.changed, ['createTag', 'moveRelease']);
  assert.ok(state.tags[OLD_TAG]);
  assert.ok(!state.writes.some((w) => w.startsWith('DELETE')));
});

test('the workflow: dispatch only, automation token, hooks off, no git push', () => {
  const wf = YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'retire-august-tag.yml'), 'utf8'));
  assert.deepEqual(Object.keys(wf.on), ['workflow_dispatch']);
  assert.equal(wf.concurrency.group, 'release', 'never runs beside a release');
  const job = wf.jobs.retire;
  assert.equal(job.environment, 'automation');
  const step = job.steps.find((s) => /tools\/retire-august-tag\.js/.test(String(s.run || '')));
  assert.ok(step, 'a step runs the tool');
  assert.match(step.env.GH_TOKEN, /^\$\{\{ secrets\.AUTOMATION_PAT \}\}$/);
  assert.equal(String(step.env.LEFTHOOK), '0');
  for (const s of job.steps) assert.doesNotMatch(String(s.run || ''), /git\b.*\bpush/);
  const co = job.steps.find((s) => String(s.uses || '').startsWith('actions/checkout'));
  assert.equal(co.with['persist-credentials'], false);
});
