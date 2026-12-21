/**
 * tools/ci-images-prune.mjs: which image folders the weekly prune drops (engineering/workflow/automation.md
 * §CI images). The squash and lease push are shell in .github/workflows/ci-images-prune.yml; this covers
 * the choice of folders and the fail-safe.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const load = () => import('../../../tools/ci-images-prune.mjs');

function tree(names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-images-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const n of names) {
    fs.mkdirSync(path.join(dir, n, 'abc1234'), { recursive: true });
    fs.writeFileSync(path.join(dir, n, 'abc1234', 'm.png'), 'x');
  }
  return dir;
}

const left = (dir) => fs.readdirSync(dir).filter((n) => n !== '.git').sort();

test('planPrune drops only pr-<N> folders whose PR is not open', async () => {
  const { planPrune } = await load();
  const got = planPrune(['pr-12', 'pr-7', 'pr-300', 'notes', 'pr-x', 'pr-12a'], new Set([7, 300]));
  assert.deepEqual(got.drop, ['pr-12']);
  assert.deepEqual(got.keep, ['notes', 'pr-12a', 'pr-300', 'pr-7', 'pr-x']);
});

test('planPrune with no open PRs drops every PR folder', async () => {
  const { planPrune } = await load();
  assert.deepEqual(planPrune(['pr-1', 'pr-2'], new Set()).drop, ['pr-1', 'pr-2']);
});

test('main deletes the closed PRs\u2019 folders and keeps .git', async () => {
  const { main } = await load();
  const dir = tree(['pr-1', 'pr-2', 'pr-3']);
  const out = await main(['--dir', dir, '--repo', 'o/r'], { openNumbers: async () => new Set([2]), isClosed: async () => true });
  assert.deepEqual(out.drop, ['pr-1', 'pr-3']);
  assert.deepEqual(left(dir), ['pr-2']);
  assert.ok(fs.existsSync(path.join(dir, '.git')));
});

test('--dry-run deletes nothing', async () => {
  const { main } = await load();
  const dir = tree(['pr-1', 'pr-2']);
  const out = await main(['--dir', dir, '--repo', 'o/r', '--dry-run'], { openNumbers: async () => new Set(), isClosed: async () => true });
  assert.deepEqual(out.drop, ['pr-1', 'pr-2']);
  assert.deepEqual(left(dir), ['pr-1', 'pr-2']);
});

test('a folder the list missed is kept unless its own read says closed', async () => {
  const { main } = await load();
  const dir = tree(['pr-1', 'pr-2', 'pr-3']);
  // pr-2 slid between list pages and is open; pr-3's read failed (isClosed returns false then).
  const closed = { 1: true, 2: false, 3: false };
  const out = await main(['--dir', dir, '--repo', 'o/r'], { openNumbers: async () => new Set(), isClosed: async (_r, n) => closed[n] });
  assert.deepEqual(out.drop, ['pr-1']);
  assert.deepEqual(left(dir), ['pr-2', 'pr-3']);
});

test('isClosed reads one PR and is false when the read fails', async () => {
  const { isClosed } = await load();
  const ok = (state) => async () => ({ stdout: JSON.stringify({ state }) });
  assert.equal(await isClosed('o/r', 5, { exec: ok('closed') }), true);
  assert.equal(await isClosed('o/r', 5, { exec: ok('open') }), false);
  assert.equal(await isClosed('o/r', 5, { exec: async () => { throw new Error('HTTP 404'); } }), false);
});

test('an unreadable open-PR list deletes nothing and rejects', async () => {
  const { main } = await load();
  const dir = tree(['pr-1']);
  await assert.rejects(
    main(['--dir', dir, '--repo', 'o/r'], {
      openNumbers: async () => {
        throw new Error('HTTP 502');
      },
    }),
    /HTTP 502/,
  );
  assert.deepEqual(left(dir), ['pr-1']);
});

test('openNumbers walks every page of the open-PR list', async () => {
  const { openNumbers } = await load();
  const row = (n) => ({ number: n, title: '', head: { sha: 's', ref: 'h' }, base: { ref: 'main' }, user: { type: 'User' } });
  const pages = [Array.from({ length: 100 }, (_, i) => row(i + 1)), [row(101)]];
  const seen = [];
  const exec = async (_cmd, args) => {
    const endpoint = args.find((a) => a.startsWith('repos/'));
    seen.push(endpoint);
    const page = Number(/[?&]page=(\d+)/.exec(endpoint)[1]);
    return { stdout: `HTTP/2.0 200 OK\netag: "e${page}"\n\n${JSON.stringify(pages[page - 1])}` };
  };
  const open = await openNumbers('o/r', { exec });
  assert.equal(open.size, 101);
  assert.ok(open.has(101));
  assert.equal(seen.length, 2);
  assert.match(seen[0], /^repos\/o\/r\/pulls\?state=open/);
});

test('unknown arguments are refused before anything is read', async () => {
  const { main } = await load();
  let read = false;
  await assert.rejects(
    main(['--dir', '/x', '--repo', 'o/r', '--force'], {
      openNumbers: async () => {
        read = true;
        return new Set();
      },
    }),
    /unknown argument: --force/,
  );
  assert.equal(read, false);
});
