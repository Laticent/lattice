/**
 * tools/retire-august-tag.js (RELEASE.md, release-day step 3) against a fake GitHub that keeps
 * state: tags, releases, and every write. The guards must refuse before any write; the release
 * must go before its tag; a step already done is skipped; a failure midway keeps v1.0.0.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { AUGUST_SHA, OLD_TAG, RELEASE_ID, Refusal, run } = require('../../../tools/retire-august-tag.js');

const OTHER_SHA = '1111111111111111111111111111111111111111';
const RC_TAG = 'v1.0.0-rc.1';
const RC_RELEASE = 499490308;

/** A fake repo. `tags` maps name → { type, sha } (an annotated tag also lists `tagObjects`). */
function fakeGitHub({ tags = { [OLD_TAG]: { type: 'commit', sha: AUGUST_SHA } }, release = {}, tagObjects = {}, failOn = null } = {}) {
  const state = {
    tags: { [RC_TAG]: { type: 'commit', sha: OTHER_SHA }, ...tags },
    releases: {
      [RC_RELEASE]: { id: RC_RELEASE, tag_name: RC_TAG, name: RC_TAG },
      ...(release === null ? {} : { [RELEASE_ID]: { id: RELEASE_ID, tag_name: OLD_TAG, name: OLD_TAG, ...release } }),
    },
    writes: [],
  };
  const found = (x) => (x ? { status: 200, data: x } : { status: 404, data: null });
  const routes = [
    ['GET', /^\/git\/ref\/tags\/(.+)$/, (m) => found(state.tags[m[1]] && { object: state.tags[m[1]] })],
    ['GET', /^\/git\/tags\/(.+)$/, (m) => found(tagObjects[m[1]] && { object: tagObjects[m[1]] })],
    ['GET', /^\/releases\/tags\/(.+)$/, (m) => found(Object.values(state.releases).find((x) => x.tag_name === m[1]))],
    ['GET', /^\/releases\/(\d+)$/, (m) => found(state.releases[m[1]])],
    [
      'DELETE',
      /^\/releases\/(\d+)$/,
      (m) => {
        if (!state.releases[m[1]]) return { status: 404, data: null };
        delete state.releases[m[1]];
        return { status: 204, data: null };
      },
    ],
    [
      'DELETE',
      /^\/git\/refs\/tags\/(.+)$/,
      (m) => {
        delete state.tags[m[1]];
        return { status: 204, data: null };
      },
    ],
  ];
  const gh = {
    async request(method, p, body) {
      if (method !== 'GET') state.writes.push(`${method} ${p}`);
      if (failOn && `${method} ${p}` === failOn) return { status: 403, data: { message: 'Resource not accessible by integration' } };
      for (const [verb, re, handle] of routes) {
        const m = verb === method && p.match(re);
        if (m) return handle(m, body);
      }
      throw new Error(`unexpected ${method} ${p}`);
    },
  };
  return { gh, state };
}

const quiet = { log: () => {} };

test('a fresh run deletes the release, then the tag, and nothing else', async () => {
  const { gh, state } = fakeGitHub();
  const { changed } = await run(gh, quiet);
  assert.deepEqual(changed, ['deleteRelease', 'deleteTag']);
  assert.deepEqual(state.writes, [`DELETE /releases/${RELEASE_ID}`, `DELETE /git/refs/tags/${OLD_TAG}`]);
  assert.equal(state.tags[OLD_TAG], undefined);
  assert.equal(state.releases[RELEASE_ID], undefined);
  assert.deepEqual(state.tags[RC_TAG], { type: 'commit', sha: OTHER_SHA }, 'the candidate tag is untouched');
  assert.ok(state.releases[RC_RELEASE], 'the candidate release is untouched');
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

test('a run after the release is gone deletes only the tag', async () => {
  const { gh, state } = fakeGitHub({ release: null });
  assert.deepEqual((await run(gh, quiet)).changed, ['deleteTag']);
  assert.deepEqual(state.writes, [`DELETE /git/refs/tags/${OLD_TAG}`]);
});

test('a release left on a tag that is already gone is still deleted', async () => {
  const { gh, state } = fakeGitHub({ tags: {} });
  assert.deepEqual((await run(gh, quiet)).changed, ['deleteRelease']);
  assert.deepEqual(state.writes, [`DELETE /releases/${RELEASE_ID}`]);
});

test('an annotated v1.0.0 is followed to its commit', async () => {
  const { gh } = fakeGitHub({ tags: { [OLD_TAG]: { type: 'tag', sha: 'abc' } }, tagObjects: { abc: { type: 'commit', sha: AUGUST_SHA } } });
  assert.deepEqual((await run(gh, quiet)).changed, ['deleteRelease', 'deleteTag']);
});

test('the guard refuses, writing nothing', async (t) => {
  const cases = {
    'v1.0.0 at another commit': { tags: { [OLD_TAG]: { type: 'commit', sha: OTHER_SHA } } },
    'the release on another tag': { release: { tag_name: RC_TAG } },
  };
  for (const [name, opts] of Object.entries(cases)) {
    await t.test(name, async () => {
      const { gh, state } = fakeGitHub(opts);
      await assert.rejects(run(gh, quiet), Refusal);
      assert.deepEqual(state.writes, []);
    });
  }
  await t.test('another release on v1.0.0', async () => {
    const { gh, state } = fakeGitHub({ release: null });
    state.releases[999] = { id: 999, tag_name: OLD_TAG, name: 'stray' };
    await assert.rejects(run(gh, quiet), /release 999 is also on v1\.0\.0/);
    assert.deepEqual(state.writes, []);
  });
});

test('a dry run plans both steps and writes nothing', async () => {
  const { gh, state } = fakeGitHub();
  const lines = [];
  await run(gh, { dryRun: true, log: (l) => lines.push(l) });
  assert.deepEqual(state.writes, []);
  assert.equal(lines.filter((l) => l.startsWith('do  :')).length, 2);
});

test('a refused release delete keeps v1.0.0 and changes nothing', async () => {
  const { gh, state } = fakeGitHub({ failOn: `DELETE /releases/${RELEASE_ID}` });
  const err = await run(gh, quiet).then(() => null, (e) => e);
  assert.match(err.message, /delete release .*HTTP 403/);
  assert.deepEqual(err.changed, []);
  assert.ok(state.tags[OLD_TAG]);
  assert.ok(!state.writes.some((w) => w.includes('/git/refs/')));
});

test('a refused tag delete names the release delete as done', async () => {
  const { gh, state } = fakeGitHub({ failOn: `DELETE /git/refs/tags/${OLD_TAG}` });
  const err = await run(gh, quiet).then(() => null, (e) => e);
  assert.match(err.message, /delete tag v1\.0\.0: HTTP 403/);
  assert.deepEqual(err.changed, ['deleteRelease']);
  assert.equal(state.releases[RELEASE_ID], undefined, 'the release is gone, so no release points at a missing tag');
});

test('v1.0.0 is kept when the release delete reports success but the release is still there', async () => {
  const { gh, state } = fakeGitHub();
  const real = gh.request;
  gh.request = async (method, p, body) => {
    if (method === 'DELETE' && p.startsWith('/releases/')) {
      state.writes.push(`${method} ${p}`);
      return { status: 204, data: null };
    }
    return real(method, p, body);
  };
  const err = await run(gh, quiet).then(() => null, (e) => e);
  assert.match(err.message, /still on v1\.0\.0/);
  assert.ok(state.tags[OLD_TAG]);
  assert.ok(!state.writes.some((w) => w.includes('/git/refs/')));
});

test('the workflow: dispatch only, repo token with contents: write, hooks off, no git push', () => {
  const wf = YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'retire-august-tag.yml'), 'utf8'));
  assert.deepEqual(Object.keys(wf.on), ['workflow_dispatch']);
  assert.ok(wf.on.workflow_dispatch.inputs.dry_run, 'keeps the dry run');
  assert.equal(wf.concurrency.group, 'release', 'never runs beside a release');
  assert.equal(wf.permissions.contents, 'write', 'the repo token needs contents: write to delete the release and the tag');
  const job = wf.jobs.retire;
  assert.equal(job.environment, 'automation');
  const step = job.steps.find((s) => /tools\/retire-august-tag\.js/.test(String(s.run || '')));
  assert.ok(step, 'a step runs the tool');
  assert.match(step.env.GH_TOKEN, /^\$\{\{ github\.token \}\}$/);
  assert.equal(String(step.env.LEFTHOOK), '0');
  for (const s of job.steps) assert.doesNotMatch(String(s.run || ''), /git\b.*\bpush/);
  const co = job.steps.find((s) => String(s.uses || '').startsWith('actions/checkout'));
  assert.equal(co.with['persist-credentials'], false);
});

test('the workflow keeps a copy of the release before the delete, for the same release id', () => {
  const wf = YAML.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'retire-august-tag.yml'), 'utf8'));
  const steps = wf.jobs.retire.steps;
  const keep = steps.findIndex((s) => s.name === 'Keep a copy of the August release');
  const upload = steps.findIndex((s) => String(s.uses || '').startsWith('actions/upload-artifact'));
  const del = steps.findIndex((s) => /tools\/retire-august-tag\.js/.test(String(s.run || '')));
  assert.ok(keep >= 0 && upload > keep && del > upload, `keep (${keep}) < upload (${upload}) < delete (${del})`);
  assert.equal(String(steps[keep].env.RELEASE_ID), String(RELEASE_ID), 'the copy and the delete name the same release');
  assert.equal(steps[upload].with['if-no-files-found'], 'error');
});

test('a release deleted by someone else between the plan and the write is not counted as this run\'s', async () => {
  const { gh, state } = fakeGitHub();
  const real = gh.request;
  gh.request = async (method, p, body) => {
    if (method === 'DELETE' && p.startsWith('/releases/')) delete state.releases[RELEASE_ID];
    return real(method, p, body);
  };
  const { changed } = await run(gh, quiet);
  assert.deepEqual(changed, ['deleteTag']);
  assert.equal(state.tags[OLD_TAG], undefined);
});
