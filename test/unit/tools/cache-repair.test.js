/**
 * tools/cache-repair.mjs: the warmer's repair deletes EVERY entry of a misfit key family and nothing else
 * (#3656 slice A12). Offline: the REST calls go to an in-memory cache list.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'cache-repair.mjs');
let repair;
let familyOf;
before(async () => {
  ({ repair, familyOf } = await import(TOOL));
});

const BASE = 'playwright-ubuntu24-X64-1.65.1-chromium-';
/** An in-memory Actions cache. `failDelete` names keys whose delete answers 500; `failList` fails every list. */
function store(keys, { failDelete = [], failList = false } = {}) {
  let entries = keys.map((key, i) => ({ id: i + 1, key, ref: 'refs/heads/main' }));
  const calls = [];
  const api = async (method, p) => {
    calls.push(`${method} ${p}`);
    if (method === 'GET') {
      if (failList) throw new Error('GET: 500');
      const prefix = decodeURIComponent(/key=([^&]+)/.exec(p)[1]);
      // The real API's `key` is a prefix match too, so it can return more than the family.
      return { actions_caches: entries.filter((e) => e.key.startsWith(prefix)) };
    }
    const id = Number(p.split('/').pop());
    const e = entries.find((x) => x.id === id);
    if (failDelete.includes(e.key)) throw new Error(`DELETE ${p}: 500`);
    entries = entries.filter((x) => x.id !== id);
    return {};
  };
  return { api, calls, keys: () => entries.map((e) => e.key) };
}

test('every entry of the family goes, and nothing else', async () => {
  const s = store([
    `${BASE}-aaa111`, `${BASE}-bbb222`, `${BASE}-ccc333`,
    `${BASE}x-ddd444`, // starts with the base, but not with `<base>-`
    'playwright-ubuntu24-X64-1.65.1-webkit--eee555',
    'codeql-trap-1-2.20.0-javascript-fff666',
    'node-cache-Linux-x64-npm-ggg777',
  ]);
  const r = await repair([BASE], s.api);
  assert.deepEqual(r.deleted.sort(), [`${BASE}-aaa111`, `${BASE}-bbb222`, `${BASE}-ccc333`]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(s.keys().sort(), [`${BASE}x-ddd444`, 'codeql-trap-1-2.20.0-javascript-fff666', 'node-cache-Linux-x64-npm-ggg777', 'playwright-ubuntu24-X64-1.65.1-webkit--eee555'].sort());
});

test('familyOf matches exactly `<base>-`', () => {
  const e = (key) => ({ key });
  assert.deepEqual(familyOf('apt-x', [e('apt-x-1'), e('apt-xy-1'), e('apt-x'), e('xapt-x-1')]).map((x) => x.key), ['apt-x-1']);
});

test('a delete that fails is reported, and the rest still go', async () => {
  const s = store([`${BASE}-a`, `${BASE}-b`], { failDelete: [`${BASE}-a`] });
  const r = await repair([BASE], s.api);
  assert.deepEqual(r.failed, [`${BASE}-a`]);
  assert.deepEqual(r.deleted, [`${BASE}-b`]);
});

test('only an apt- or playwright- family can be named: CodeQL, node and the rest are out of reach', async () => {
  const s = store(['codeql-trap-1-x', 'node-cache-x']);
  for (const base of ['codeql-trap-1', 'node-cache-Linux', 'apt', 'playwright-', '', 'apt-x y', '../apt-x']) {
    await assert.rejects(repair([base], s.api), /refusing to touch/, JSON.stringify(base));
  }
  assert.deepEqual(s.calls, [], 'nothing was listed or deleted');
});

test('a list that cannot be read fails closed (exit 3), before any delete', async () => {
  const s = store([`${BASE}-a`], { failList: true });
  await assert.rejects(repair([BASE], s.api), (err) => err.code === 3);
  assert.ok(!s.calls.some((c) => c.startsWith('DELETE')));
});

test('the CLI exits non-zero when a delete fails, and 2 on bad input', () => {
  const stub = path.join(__dirname, '..', '..', 'fixtures', 'github-fetch-stub.mjs');
  const run = (args, routes) => spawnSync(process.execPath, ['--import', stub, TOOL, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GH_TOKEN: 't', GITHUB_REPOSITORY: 'Laticent/lattice', GITHUB_STUB: JSON.stringify(routes) },
  });
  const listed = { 'actions/caches?': { actions_caches: [{ id: 7, key: 'apt-zsh-1-x', ref: 'refs/heads/main' }] } };
  const failed = run(['apt-zsh-1'], { ...listed, 'actions/caches/7': null });
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /could not delete 1 cache entry: apt-zsh-1-x/);
  const ok = run(['apt-zsh-1'], { ...listed, 'actions/caches/7': {} });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /deleted 1, failed 0/);
  assert.equal(run([], listed).status, 2);
  assert.equal(run(['codeql-trap-1'], listed).status, 2);
});
