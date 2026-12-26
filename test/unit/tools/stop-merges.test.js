/**
 * Unit: tools/stop-merges.mjs — the owner's `stop` reaches a PR waiting in the merge queue, whose
 * auto_merge GitHub has already cleared (red team, 2026-12-06), and takes it out with GitHub's own dequeue,
 * since a draft does not (live test on #3899, 2026-12-07). GitHub is stubbed.
 */
const { test, before } = require('node:test');
// The tools read the repository from the git remote (tools/lib/repo-slug.js). Pin it, so this test
// passes on the code alone, whatever remote the checkout has (#32).
process.env.FEYBON_REPO = 'Laticent/feybon';
const assert = require('node:assert/strict');
const path = require('node:path');

let s;
before(async () => {
  s = await import(path.join(__dirname, '..', '..', '..', 'tools', 'stop-merges.mjs'));
});

const ev = (...names) => names.map((event) => ({ event }));

/** A stub GitHub: PR rows and timelines by number; every write is logged in `calls`. */
function stub(prs, timelines, { refuse = false, dispatch = true, draftFails = false } = {}) {
  const calls = [];
  const io = {
    get: async (e) => prs[Number(e.split('/').at(-1))],
    pages: async (e) => (e.includes('timeline') ? timelines[Number(e.split('/').at(-2))] : Object.keys(prs).map((n) => ({ number: Number(n) }))),
    disarm: async (n) => calls.push(`DISARM ${n}`),
    draft: async (n) => {
      calls.push(`DRAFT ${n}`);
      if (draftFails) throw Object.assign(new Error('x'), { stderr: 'gh: Not Found (HTTP 404)' });
    },
    dequeue: async (id) => {
      calls.push(`DEQUEUE ${id}`);
      if (refuse) throw Object.assign(new Error('x'), { stderr: `gh: GraphQL is not reachable here${'.'.repeat(900)}` });
    },
  };
  if (dispatch) io.dispatch = async (list) => calls.push(`DISPATCH ${list.join(' ')}`);
  return { io, calls };
}

const queued = (n, extra = {}) => ({ state: 'open', auto_merge: null, draft: false, node_id: `PR_${n}`, ...extra });

test('a PR is in the queue when its last queue event is added_to_merge_queue', () => {
  assert.equal(s.inQueue(ev('labeled', 'added_to_merge_queue')), true);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'removed_from_merge_queue')), false);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'removed_from_merge_queue', 'added_to_merge_queue', 'labeled')), true);
  assert.equal(s.inQueue(ev('added_to_merge_queue', 'merged')), false);
  assert.equal(s.inQueue([]), false);
});

test('a queued PR is dequeued by node id, then drafted as a backup; an armed one is disarmed', async () => {
  const prs = {
    1: queued(1), // queued, flag cleared: the gap
    2: queued(2, { auto_merge: { merge_method: 'squash' } }), // armed, not queued
    3: queued(3), // idle
    4: queued(4, { state: 'closed', merged_at: '2026-12-06T00:00:00Z' }),
    5: queued(5, { draft: true }), // queued AND already a draft: #3899's state
  };
  const timelines = { 1: ev('added_to_merge_queue'), 2: [], 3: ev('added_to_merge_queue', 'removed_from_merge_queue'), 4: ev('added_to_merge_queue'), 5: ev('added_to_merge_queue', 'convert_to_draft') };
  const { io, calls } = stub(prs, timelines);
  const lines = await s.stopAll({ prs: [], repo: 'o/r', dryRun: false }, io);
  assert.deepEqual(calls, ['DEQUEUE PR_1', 'DRAFT 1', 'DISARM 2', 'DEQUEUE PR_5'], 'a draft that is still queued is dequeued too; nothing else is written');
  assert.equal(lines[0], '#1: taken out of the queue; now a draft');
  assert.equal(lines[1], '#2: auto-merge off');
  assert.equal(lines[2], '#5: taken out of the queue');
  assert.match(lines.at(-1), /nightly golden bless keeps running/);
  assert.equal(lines.failed, 0);
  calls.length = 0;
  const dry = await s.stopAll({ prs: [1, 2], repo: 'o/r', dryRun: true }, io);
  assert.deepEqual(calls, [], 'a dry run writes nothing');
  assert.equal(dry[0], '#1: would be taken out of the queue, a draft');
  const named = await s.stopAll({ prs: [2], repo: 'o/r', dryRun: false }, io);
  assert.doesNotMatch(named.join('\n'), /golden bless|may still land/, 'a stop that names one armed PR says nothing about the bless or a hand-off');
});

test('where GraphQL is refused, the dequeue goes to the Stop merges workflow in one dispatch, and says it is not done yet', async () => {
  const { io, calls } = stub({ 1: queued(1), 2: queued(2) }, { 1: ev('added_to_merge_queue'), 2: ev('added_to_merge_queue') }, { refuse: true });
  const lines = await s.stopAll({ prs: [1, 2], repo: 'o/r', dryRun: false }, io);
  assert.deepEqual(calls, ['DEQUEUE PR_1', 'DRAFT 1', 'DEQUEUE PR_2', 'DRAFT 2', 'DISPATCH 1 2']);
  assert.match(lines[0], /^#1: STILL QUEUED here \(dequeue refused: gh: GraphQL is not reachable here\.+…\); now a draft$/);
  assert.ok(lines[0].length < 240, 'a proxy refusal of ~900 characters is cut');
  assert.match(lines[2], /^#1 #2: handed to the Stop merges workflow.* stays queued until its run finishes: .*actions\/workflows\/stop-merges\.yml$/);
  assert.match(lines.at(-1), /^Until the workflow's run ends, a handed-off PR may still land; if one does, `revert #N`.$/);
  assert.equal(lines.failed, 0);
});

test('a failed backup step neither loses the dequeue nor its hand-off (checker on the first cut)', async () => {
  const timelines = { 1: ev('added_to_merge_queue'), 2: ev('added_to_merge_queue') };
  const ok = stub({ 1: queued(1) }, timelines, { draftFails: true });
  const lines = await s.stopAll({ prs: [1], repo: 'o/r', dryRun: false }, ok.io);
  assert.equal(lines[0], '#1: taken out of the queue; not a draft (gh: Not Found (HTTP 404)): run the stop again for #1');
  assert.equal(lines.failed, 1);
  const refused = stub({ 1: queued(1), 2: queued(2) }, timelines, { draftFails: true, refuse: true });
  await s.stopAll({ prs: [1, 2], repo: 'o/r', dryRun: false }, refused.io);
  assert.equal(refused.calls.at(-1), 'DISPATCH 1 2', 'the hand-off survives a failed draft');
});

test('a refused dequeue inside the workflow (no dispatch) is a failure, and names the PR page', async () => {
  const { io } = stub({ 9: queued(9) }, { 9: ev('added_to_merge_queue') }, { refuse: true, dispatch: false });
  const lines = await s.stopAll({ prs: [9], repo: 'o/r', dryRun: false }, io);
  assert.match(lines.at(-2), /^#9: still in the queue; take it out on the PR page \(Remove from queue\)$/);
  assert.equal(lines.failed, 1);
});

test('a dequeue answer with no result is a refusal; an answer with the entry is not', () => {
  assert.throws(() => s.checkDequeue(JSON.stringify({ errors: [{ message: 'Resource not accessible by integration' }] })), /Resource not accessible/);
  assert.throws(() => s.checkDequeue('{"data":{"dequeuePullRequest":null}}'), /no dequeue result/);
  assert.deepEqual(s.checkDequeue('{"data":{"dequeuePullRequest":{"mergeQueueEntry":{"state":"QUEUED"}}}}'), { mergeQueueEntry: { state: 'QUEUED' } });
});

test('makeIo: a cloud session writes through the /ccr/ routes; the workflow through gh pr, with no dispatch', async () => {
  const run = (actions) => {
    const argv = [];
    const io = s.makeIo('o/r', { actions, reader: {}, exec: async (_bin, args) => argv.push(args.join(' ')) });
    return { io, argv };
  };
  const cloud = run(false);
  await cloud.io.disarm(4);
  await cloud.io.draft(4);
  await cloud.io.dispatch([4, 5]);
  assert.deepEqual(cloud.argv, [
    'api -X DELETE repos/o/r/pulls/4/ccr/auto_merge',
    'api -X POST repos/o/r/pulls/4/ccr/convert_to_draft',
    'api -X POST repos/o/r/actions/workflows/stop-merges.yml/dispatches -f ref=main -f inputs[prs]=4 5',
  ]);
  const wf = run(true);
  await wf.io.disarm(4);
  await wf.io.draft(4);
  assert.deepEqual(wf.argv, ['pr merge --disable-auto https://github.com/o/r/pull/4', 'pr ready --undo https://github.com/o/r/pull/4']);
  assert.equal(wf.io.dispatch, undefined);
});

test('one PR whose GitHub read fails does not end the stop: the rest are stopped (card grader on 1266762)', async () => {
  const touched = [];
  const io = {
    get: async (e) => {
      if (e.endsWith('/7')) throw Object.assign(new Error('x'), { stderr: 'gh: Bad Gateway (HTTP 502)' });
      return { state: 'open', auto_merge: { merge_method: 'squash' }, draft: false };
    },
    pages: async (e) => (e.includes('timeline') ? [] : [{ number: 7 }, { number: 8 }]),
    disarm: async (n) => touched.push(n),
    draft: async () => {},
    dequeue: async () => {},
  };
  const lines = await s.stopAll({ prs: [], repo: 'o/r', dryRun: false }, io);
  assert.match(lines[0], /#7: FAILED to read \(gh: Bad Gateway \(HTTP 502\)\).*run the stop again for #7/);
  assert.match(lines[1], /#8: auto-merge off/);
  assert.deepEqual(touched, [8]);
  // A stop does not pause the nightly golden bless (owner, 2026-12-06, on #3867: "No, keep it running").
  assert.match(lines.at(-1), /nightly golden bless keeps running/);
  assert.equal(lines.failed, 1);
});

test('arguments: PR numbers, --repo, --dry-run; anything else is refused', () => {
  assert.deepEqual(s.parseArgs(['3811', '#3812', '3811']), { prs: [3811, 3812], repo: 'Laticent/feybon', dryRun: false });
  assert.deepEqual(s.parseArgs(['--dry-run', '--repo', 'a/b']), { prs: [], repo: 'a/b', dryRun: true });
  assert.throws(() => s.parseArgs(['--force']));
  assert.throws(() => s.parseArgs(['--clear']), 'the bless hold and its --clear are gone');
});

test('the Stop merges workflow refuses an input that is not PR numbers, a blank one included (card grader on 123580a1a)', () => {
  const fs = require('node:fs');
  const { spawnSync } = require('node:child_process');
  const yml = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'stop-merges.yml'), 'utf8');
  const guard = yml.split('\n').find((l) => l.includes('not PR numbers'));
  assert.ok(guard, 'the workflow has its input guard');
  // The guard as the step runs it; reaching the end means the input was accepted.
  const accepts = (prs) => spawnSync('bash', ['-c', `${guard.trim()}\necho ACCEPTED`], { env: { PRS: prs }, encoding: 'utf8' }).stdout.includes('ACCEPTED');
  for (const ok of ['3931', '3931 3935', ' 12 ']) assert.equal(accepts(ok), true, `accepts "${ok}"`);
  // A blank input would reach the tool with no numbers: a full stop on every open PR.
  for (const bad of ['', '   ', '12;rm -rf /', '$(id)', '12,13', '#12']) assert.equal(accepts(bad), false, `refuses "${bad}"`);
});

test('the nightly golden bless reads no stop label: a stop does not pause it (owner, 2026-12-06)', () => {
  const fs = require('node:fs');
  const yml = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'golden-bless.yml'), 'utf8');
  assert.doesNotMatch(yml, /merges-stopped/);
});
