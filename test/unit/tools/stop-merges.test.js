/**
 * Unit: tools/stop-merges.mjs — the owner's `stop` reaches a PR waiting in the merge queue, whose
 * auto_merge GitHub has already cleared (red team, 2026-12-06). GitHub is stubbed.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let s;
before(async () => {
  s = await import(path.join(__dirname, '..', '..', '..', 'tools', 'stop-merges.mjs'));
});

const ev = (...names) => names.map((event) => ({ event }));

test('a PR is in the queue when its last queue event is added_to_merge_queue', () => {
  assert.equal(s.inQueue(ev('labeled', 'added_to_merge_queue')), true);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'removed_from_merge_queue')), false);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'removed_from_merge_queue', 'added_to_merge_queue', 'labeled')), true);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'merged')), false);
  assert.equal(s.inQueue([]), false);
});

test('a queued PR with auto_merge cleared is still pulled out; an armed one is disarmed', async () => {
  const prs = {
    1: { state: 'open', auto_merge: null, draft: false }, // queued, flag cleared: the gap
    2: { state: 'open', auto_merge: { merge_method: 'squash' }, draft: false }, // armed, not queued
    3: { state: 'open', auto_merge: null, draft: false }, // idle
    4: { state: 'closed', merged_at: '2026-12-06T00:00:00Z', auto_merge: null },
  };
  const timelines = { 1: ev('added_to_merge_queue'), 2: [], 3: ev('added_to_merge_queue', 'removed_from_merge_queue'), 4: ev('added_to_merge_queue') };
  const calls = [];
  const io = {
    get: async (e) => prs[Number(e.split('/').at(-1))],
    pages: async (e) => (e.includes('timeline') ? timelines[Number(e.split('/').at(-2))] : Object.keys(prs).map((n) => ({ number: Number(n) }))),
    del: async (e) => calls.push(`DELETE ${e}`),
    draft: async (e) => calls.push(`POST ${e}`),
  };
  const lines = await s.stopAll({ prs: [], repo: 'o/r', dryRun: false }, io);
  assert.deepEqual(calls, ['POST repos/o/r/pulls/1/ccr/convert_to_draft', 'DELETE repos/o/r/pulls/2/ccr/auto_merge']);
  assert.match(lines[0], /#1: taken out of the queue/);
  assert.match(lines[1], /#2: auto-merge off/);
  assert.match(lines.at(-1), /revert #N/);
  calls.length = 0;
  await s.stopAll({ prs: [1, 2], repo: 'o/r', dryRun: true }, io);
  assert.deepEqual(calls, [], 'a dry run writes nothing');
});

test('arguments: PR numbers, --repo, --dry-run; anything else is refused', () => {
  assert.deepEqual(s.parseArgs(['3811', '#3812', '3811']), { prs: [3811, 3812], repo: 'Laticent/lattice', dryRun: false });
  assert.deepEqual(s.parseArgs(['--dry-run', '--repo', 'a/b']), { prs: [], repo: 'a/b', dryRun: true });
  assert.throws(() => s.parseArgs(['--force']));
});
