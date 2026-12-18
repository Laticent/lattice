// tools/self-check.mjs: a worker's own archive / rotate / stay verdict (engineering/workflow/fleet.md §Desks,
// "Pinned desks, self-archiving workers"; engineering/workflow/relay.md §Session rotation).
const path = require('node:path');
const ROOT = path.join(__dirname, '..', '..', '..');
const load = () => import(path.join(ROOT, 'tools', 'self-check.mjs'));
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const CLEAN = { items: [], errors: [] };

/** A worker's get_session record, as the MCP tool returns it ({ ccr: … }). */
const worker = (over = {}) => ({
  id: 'session_W',
  title: '🎯 Some line of work',
  tags: ['line:x', 'pr:10', 'origin:command-center'],
  external_metadata: { unpushed_work: false, current_branches: { '': 'claude/x' }, context_usage: { used_tokens: 120_000 } },
  ...over,
});

test('ARCHIVE: every PR merged or closed, clean, unpushed_work false, nothing for the owner', async () => {
  const { selfVerdict } = await load();
  assert.equal(selfVerdict(worker(), { prStates: { 10: 'merged' }, local: CLEAN }).verdict, 'archive');
  assert.equal(selfVerdict(worker({ tags: ['line:x', 'pr:10', 'pr:11'] }), { prStates: { 10: 'merged', 11: 'closed' }, local: CLEAN }).verdict, 'archive');
  assert.equal(selfVerdict(worker({ tags: ['line:x'] }), { prStates: {}, local: CLEAN, done: true }).verdict, 'archive', 'a session with no PR that says --done');
  // A rotated worker swapped pr:10 for handed:10: the PR is its successor's now.
  const handed = selfVerdict(worker({ tags: ['line:x', 'handed:10'] }), { prStates: {}, local: CLEAN, callsLeft: 999 });
  assert.deepEqual(handed, { verdict: 'archive', reasons: ['it handed #10 to its successor'] });
});

test('STAY instead of ARCHIVE: owner question, local work, a held baton, a lagging flag, no PR without --done', async () => {
  const { selfVerdict } = await load();
  const noPr = selfVerdict(worker({ tags: ['line:x'] }), { prStates: {}, local: CLEAN });
  assert.deepEqual([noPr.verdict, /run with --done/.test(noPr.reasons[0])], ['stay', true], 'silence is not finished');
  // Its own needs_action is last turn's, stale while it acts (seen live on #4356); needs:owner is the signal.
  const stale = selfVerdict(worker({ post_turn_summary: { status_category: 'need_input', needs_action: 'awaiting S2 go' } }), { prStates: { 10: 'merged' }, local: CLEAN });
  assert.equal(stale.verdict, 'archive');
  const owner2 = selfVerdict(worker({ tags: ['line:x', 'needs:owner'] }), { prStates: {}, local: CLEAN, done: true });
  assert.equal(owner2.verdict, 'stay', '--done does not outvote needs:owner');
  const baton = selfVerdict(worker(), { prStates: { 10: 'merged' }, local: { items: ['baton: you still hold claude/x (PR #10): npm run baton -- release'], errors: [] } });
  assert.deepEqual([baton.verdict, /not released: baton: you still hold/.test(baton.reasons[0])], ['stay', true]);
  const owner = selfVerdict(worker({ tags: ['line:x', 'pr:10', 'needs:owner'] }), { prStates: { 10: 'merged' }, local: CLEAN });
  assert.deepEqual([owner.verdict, /needs:owner/.test(owner.reasons.join())], ['stay', true]);
  const dirty = selfVerdict(worker(), { prStates: { 10: 'merged' }, local: { items: ['stash:\n    stash@{0}: WIP'], errors: [] } });
  assert.deepEqual([dirty.verdict, dirty.reasons], ['stay', ['not pushed: stash:']]);
  for (const flag of [true, undefined]) {
    const s = worker({ external_metadata: { unpushed_work: flag, current_branches: {} } });
    const r = selfVerdict(s, { prStates: { 10: 'merged' }, local: CLEAN });
    assert.equal(r.verdict, 'stay', String(flag));
    assert.match(r.reasons[0], /send done and end the turn/);
  }
});

test('ROTATE: an open PR, clean, and the context past break-even for the calls left (cc-query-core breakEven)', async () => {
  const { selfVerdict } = await load();
  const core = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
  const big = worker({ external_metadata: { unpushed_work: false, context_usage: { used_tokens: 356_307 } } });
  const be = core.breakEven(356_307);
  assert.equal(be, 17);
  assert.equal(selfVerdict(big, { prStates: { 10: 'open' }, local: CLEAN, callsLeft: be }).verdict, 'rotate');
  const r = selfVerdict(big, { prStates: { 10: 'open' }, local: CLEAN, callsLeft: be - 1 });
  assert.deepEqual([r.verdict, /restart pays after 17 calls, ~16 left/.test(r.reasons[0])], ['stay', true]);
  // A small context never rotates; an unread one stays.
  assert.equal(selfVerdict(worker(), { prStates: { 10: 'open' }, local: CLEAN, callsLeft: 10 }).verdict, 'stay');
  assert.match(selfVerdict(worker({ external_metadata: { unpushed_work: false } }), { prStates: { 10: 'open' }, local: CLEAN }).reasons[0], /context not read/);
  // Its own baton does not block a rotation: the rotation releases it (seen live on #4348, 2026-12-18).
  const held = { items: ['baton: you still hold claude/x (PR #10): npm run baton -- release'], errors: [] };
  assert.equal(selfVerdict(big, { prStates: { 10: 'open' }, local: held, callsLeft: be }).verdict, 'rotate');
  // Unpushed work blocks a rotation too: a successor must find everything on the remote.
  assert.equal(selfVerdict(big, { prStates: { 10: 'open' }, local: { items: ['uncommitted changes:'], errors: [] }, callsLeft: 99 }).verdict, 'stay');
});

test('a desk, the command center and a pinned session never archive or rotate themselves', async () => {
  const { selfVerdict } = await load();
  const facts = { prStates: { 10: 'merged' }, local: CLEAN, callsLeft: 999 };
  for (const [tags, title, why] of [
    [['command-center'], '🛰️ Command center', /command center/],
    [['desk:flaky'], '🧪 Flake desk', /a desk/],
    [['pr:10', 'ui:pinned'], 'Pinned worker', /pinned/],
  ]) {
    const r = selfVerdict(worker({ tags, title }), facts);
    assert.equal(r.verdict, 'stay', title);
    assert.match(r.reasons[0], why, title);
  }
});

test('fails closed: no tags, an unread PR state, done-check unread or unable', async () => {
  const { selfVerdict } = await load();
  assert.equal(selfVerdict({}, {}).verdict, 'stay');
  assert.match(selfVerdict(worker(), { prStates: { 10: { error: 'HTTP 502' } }, local: CLEAN }).reasons.join(), /PR #10: state not read \(HTTP 502\)/);
  assert.match(selfVerdict(worker(), { prStates: { 10: 'merged' } }).reasons.join(), /done-check was not read/);
  assert.match(selfVerdict(worker(), { prStates: { 10: 'merged' }, local: { items: [], errors: ['git status failed'] } }).reasons.join(), /could not check: git status failed/);
});

test('CLI: reads the MCP get_session output, prints the verdict and the next step, exits by verdict', async () => {
  const { run } = await load();
  const lines = [];
  const deps = (state) => ({ out: (l) => lines.push(l), readFile: () => JSON.stringify({ ccr: worker() }), prState: () => state, done: () => CLEAN });
  assert.equal(run(['me.json'], deps('merged')), 0);
  assert.equal(lines[0], 'self-check: ARCHIVE');
  assert.match(lines.at(-1), /archive_session on your own id/);
  lines.length = 0;
  assert.equal(run(['me.json', '--calls-left', '99'], { ...deps('open'), readFile: () => JSON.stringify({ ccr: worker({ external_metadata: { unpushed_work: false, context_usage: { used_tokens: 400_000 } } }) }) }), 10);
  assert.match(lines.at(-1), /npm run handoff -- rotate, start your successor, then swap your pr: tag for handed:/);
  lines.length = 0;
  assert.equal(run(['me.json', '--calls-left', '3'], deps('open')), 1);
  assert.equal(lines[0], 'self-check: STAY');
  assert.equal(run([], deps('open')), 2);
  lines.length = 0;
  assert.equal(run(['me.json'], { ...deps('merged'), readFile: () => 'not json' }), 1);
  assert.match(lines.join('\n'), /STAY\n {2}- the get_session record could not be read/);
});

test('the protected-session guard is the command center\'s own (no copy)', () => {
  const src = readFileSync(path.join(ROOT, 'tools', 'self-check.mjs'), 'utf8');
  assert.match(src, /import \{ breakEven, protectedReason, ROTATION \} from '\.\/cc-query-core\.mjs'/);
  assert.doesNotMatch(src, /function (breakEven|protectedReason)\b/);
});
