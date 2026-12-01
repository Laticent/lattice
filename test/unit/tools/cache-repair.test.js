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
let trapPrune;
let pruneCodeql;
before(async () => {
  ({ repair, familyOf, trapPrune, pruneCodeql } = await import(TOOL));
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
    'playwright-ubuntu24-X64-1.65.1-chromium-firefox-webkit--hhh888', // the real sibling family: not `<base>-`
    'codeql-trap-1-2.20.0-javascript-fff666',
    'node-cache-Linux-x64-npm-ggg777',
  ]);
  const r = await repair([BASE], s.api);
  assert.deepEqual(r.deleted.sort(), [`${BASE}-aaa111`, `${BASE}-bbb222`, `${BASE}-ccc333`]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(s.keys().sort(), [`${BASE}x-ddd444`, 'codeql-trap-1-2.20.0-javascript-fff666', 'node-cache-Linux-x64-npm-ggg777', 'playwright-ubuntu24-X64-1.65.1-webkit--eee555', 'playwright-ubuntu24-X64-1.65.1-chromium-firefox-webkit--hhh888'].sort());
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

// ── CodeQL's TRAP cache: keep the newest per (language, CLI version) on main (#3656 slice A11) ───────────
const sha = (c) => c.repeat(40);
const trap = (id, lang, created, { version = '2.20.1', ref = 'refs/heads/main', commit = sha(String(id % 10)) } = {}) =>
  ({ id, key: `codeql-trap-1-${version}-${lang}-${commit}`, ref, created_at: created });

test('trapPrune keeps the newest entry of each language on main, and drops the rest', () => {
  const entries = [
    trap(1, 'javascript', '2026-11-29T10:00:00Z'), trap(2, 'javascript', '2026-11-29T12:00:00Z'), trap(3, 'javascript', '2026-11-29T11:00:00Z'),
    trap(4, 'javascript-typescript', '2026-11-29T09:00:00Z'), trap(5, 'javascript-typescript', '2026-11-29T08:00:00Z'),
    trap(6, 'javascript', '2026-11-28T10:00:00Z', { version: '2.19.4' }),
  ];
  const { keep, drop } = trapPrune(entries);
  assert.deepEqual(keep.map((e) => e.id).sort(), [2, 4], 'the newest javascript and the newest javascript-typescript');
  assert.deepEqual(drop.map((e) => e.id).sort(), [1, 3, 5, 6], 'an older CLI version\'s entry goes too: the CLI that replaced it cannot read it');
});

test('a key that does not parse is kept, never deleted on a guess; other refs and families are not touched', () => {
  const odd = [
    { id: 10, key: 'codeql-trap-1-2.20.1-javascript-notahash', ref: 'refs/heads/main', created_at: '2026-11-29T01:00:00Z' },
    { id: 11, key: 'codeql-trap-1-javascript', ref: 'refs/heads/main', created_at: '2026-11-29T01:00:00Z' },
    { id: 12, key: `codeql-trap-1-v2-javascript-${sha('a')}`, ref: 'refs/heads/main', created_at: '2026-11-29T01:00:00Z' },
  ];
  const offMain = trap(13, 'javascript', '2026-11-27T00:00:00Z', { ref: 'refs/pull/9/merge' });
  const other = { id: 14, key: 'node-cache-Linux-x64-npm-abc', ref: 'refs/heads/main', created_at: '2026-11-01T00:00:00Z' };
  const { keep, drop, unparsed } = trapPrune([...odd, offMain, other, trap(15, 'javascript', '2026-11-29T12:00:00Z')]);
  assert.deepEqual(drop, []);
  assert.deepEqual(unparsed.map((e) => e.id).sort(), [10, 11, 12]);
  assert.ok(keep.some((e) => e.id === 13), 'an entry off main stays');
  assert.ok(!keep.concat(drop).some((e) => e.id === 14), 'another family is not even considered');
});

test('pruneCodeql deletes only the planned entries, does nothing on a dry run, and reports a failed delete', async () => {
  const listed = [trap(1, 'javascript', '2026-11-29T10:00:00Z'), trap(2, 'javascript', '2026-11-29T12:00:00Z'), trap(3, 'javascript', '2026-11-29T11:00:00Z')];
  const mk = (failIds = []) => {
    const calls = [];
    const api = async (method, p) => {
      calls.push(`${method} ${p}`);
      if (method === 'GET') {
        assert.match(decodeURIComponent(p), /key=codeql-trap-1-&ref=refs\/heads\/main/);
        return { actions_caches: listed };
      }
      if (failIds.includes(Number(p.split('/').pop()))) throw new Error('500');
      return {};
    };
    return { api, calls };
  };
  const dry = mk();
  const r0 = await pruneCodeql(dry.api, { dryRun: true });
  assert.deepEqual(r0.deleted, []);
  assert.ok(!dry.calls.some((c) => c.startsWith('DELETE')), 'a dry run deletes nothing');
  const real = mk();
  const r1 = await pruneCodeql(real.api);
  assert.deepEqual(r1.deleted.sort(), [listed[0].key, listed[2].key].sort());
  assert.deepEqual(real.calls.filter((c) => c.startsWith('DELETE')).sort(), ['DELETE actions/caches/1', 'DELETE actions/caches/3']);
  const bad = mk([3]);
  const r2 = await pruneCodeql(bad.api);
  assert.deepEqual(r2.failed, [listed[2].key]);
});

test('a family whose newest entry is fresh is not deleted: a fresh save that misfits means the set is built wrong', async () => {
  // #3659's own runs: the warmer missed, saved a fresh set, and the next run still had to repair it.
  const now = Date.parse('2026-11-30T00:00:00Z');
  const s = store([`${BASE}-a`, `${BASE}-b`]);
  const api = async (method, p) => {
    const body = await s.api(method, p);
    if (method === 'GET') body.actions_caches = body.actions_caches.map((e, i) => ({ ...e, created_at: i ? '2026-11-29T23:05:00Z' : '2026-11-20T00:00:00Z' }));
    return body;
  };
  const r = await repair([BASE], api, () => {}, now);
  assert.deepEqual(r.structural, [BASE]);
  assert.deepEqual(r.deleted, []);
  assert.ok(!s.calls.some((c) => c.startsWith('DELETE')), 'nothing deleted');
  // an old misfit (a runner-image move) is still repaired
  const old = store([`${BASE}-a`]);
  const oldApi = async (method, p) => {
    const body = await old.api(method, p);
    if (method === 'GET') body.actions_caches = body.actions_caches.map((e) => ({ ...e, created_at: '2026-11-22T00:00:00Z' }));
    return body;
  };
  assert.deepEqual((await repair([BASE], oldApi, () => {}, now)).deleted, [`${BASE}-a`]);
  // the self-test's flag lets it repair its own seconds-old throwaway entries
  assert.deepEqual((await repair([BASE], api, () => {}, now, { freshOk: true })).deleted.length, 2);
});

test('the CLI exits 1 and names the cause when a family is structural', () => {
  const stub = path.join(__dirname, '..', '..', 'fixtures', 'github-fetch-stub.mjs');
  const fresh = new Date(Date.now() - 60_000).toISOString();
  const r = spawnSync(process.execPath, ['--import', stub, TOOL, 'apt-zsh-1'], {
    encoding: 'utf8',
    env: { ...process.env, GH_TOKEN: 't', GITHUB_REPOSITORY: 'Laticent/lattice', GITHUB_OUTPUT: '', GITHUB_STUB: JSON.stringify({ 'actions/caches?': { actions_caches: [{ id: 7, key: 'apt-zsh-1-x', ref: 'refs/heads/main', created_at: fresh }] } }) },
  });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /freshly saved set already misfits under apt-zsh-1-/);
});

test('freshness is judged from main\'s entries only: a pull request\'s fresh copy does not block main\'s repair', async () => {
  // Checker 4 on #3659: a PR's own save made a stale main family look structural.
  const now = Date.parse('2026-11-30T00:00:00Z');
  const entries = [
    { id: 1, key: `${BASE}-old`, ref: 'refs/heads/main', created_at: '2026-11-20T00:00:00Z' },
    { id: 2, key: `${BASE}-pr`, ref: 'refs/pull/9/merge', created_at: '2026-11-29T22:00:00Z' },
  ];
  let left = [...entries];
  const api = async (method, p) => {
    if (method === 'GET') return { actions_caches: left };
    left = left.filter((e) => e.id !== Number(p.split('/').pop()));
    return {};
  };
  const r = await repair([BASE], api, () => {}, now);
  assert.deepEqual(r.structural, []);
  assert.deepEqual(r.deleted.sort(), [`${BASE}-old`, `${BASE}-pr`]);
});

test('every base is validated and listed before anything is deleted', async () => {
  const deletes = [];
  const api = async (method, p) => {
    if (method === 'DELETE') { deletes.push(p); return {}; }
    if (p.includes('apt-b')) throw new Error('GET: 502');
    return { actions_caches: [{ id: 9, key: 'apt-a-1', ref: 'refs/heads/main', created_at: '2026-11-01T00:00:00Z' }] };
  };
  await assert.rejects(repair(['apt-a', 'apt-b'], api), (err) => err.code === 3);
  assert.deepEqual(deletes, [], 'a list that fails for the second base stops the run before the first loses anything');
  await assert.rejects(repair(['apt-a', 'codeql-trap-1'], api), (err) => err.code === 2);
  assert.deepEqual(deletes, [], 'a bad base after a good one deletes nothing');
});

test('a dry run for families lists and applies the guard but deletes nothing', async () => {
  const s = store([`${BASE}-a`]);
  const lines = [];
  const r = await repair([BASE], s.api, (l) => lines.push(l), Date.now(), { dryRun: true });
  assert.deepEqual(r.deleted, []);
  assert.ok(!s.calls.some((c) => c.startsWith('DELETE')));
  assert.ok(lines.some((l) => /would delete/.test(l)));
});

test('the CLI writes deleted= even when a later step fails', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const stub = path.join(__dirname, '..', '..', 'fixtures', 'github-fetch-stub.mjs');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'repair-out-')), 'out');
  fs.writeFileSync(out, '');
  const r = spawnSync(process.execPath, ['--import', stub, TOOL, 'apt-zsh-1'], {
    encoding: 'utf8',
    env: { ...process.env, GH_TOKEN: 't', GITHUB_REPOSITORY: 'Laticent/lattice', GITHUB_OUTPUT: out, GITHUB_STUB: JSON.stringify({ 'actions/caches?': { actions_caches: [{ id: 7, key: 'apt-zsh-1-a', ref: 'refs/heads/main', created_at: '2026-11-01T00:00:00Z' }, { id: 8, key: 'apt-zsh-1-b', ref: 'refs/heads/main', created_at: '2026-11-01T00:00:00Z' }] }, 'actions/caches/7': {}, 'actions/caches/8': null }) },
  });
  assert.equal(r.status, 1);
  assert.match(fs.readFileSync(out, 'utf8'), /^deleted=1$/m, 'one entry was deleted, so the warmer must still dispatch a fresh run');
});
