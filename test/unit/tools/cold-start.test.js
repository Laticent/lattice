/**
 * Unit: the cold start (#4058 S1, S2): `npm run cc:boot` (tools/cc-query-core.mjs `boot`,
 * `staleClaims`), `npm run pickup` (tools/pickup.js) and the eval (tools/cold-start-eval.mjs).
 *
 * The planted snapshot (test/fixtures/cold-start/planted.json) carries three stale claims: a card
 * graded on an old head (#4101), a card that says "tested" with no artifact (#4102) and an owner
 * approval the head has outrun (#4103). Boot must flag each, keep the first two out of READY MERGES,
 * and never tell the command center to arm on the third. No network, no clock: the snapshot carries
 * `now`, and pickup's GitHub and git readers are injected.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures', 'cold-start');
const planted = () => JSON.parse(fs.readFileSync(path.join(FIX, 'planted.json'), 'utf8'));

let core;
let evalTool;
before(async () => {
  core = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
  evalTool = await import(path.join(ROOT, 'tools', 'cold-start-eval.mjs'));
});

describe('cc:boot', () => {
  test('prints its golden output on the planted snapshot, byte for byte', () => {
    assert.equal(`${core.boot(planted())}\n`, fs.readFileSync(path.join(FIX, 'boot.txt'), 'utf8'));
  });

  test('catches all three planted claims and keeps them off the merge path', () => {
    const r = evalTool.checkPlanted(planted());
    assert.equal(r.ok, true, r.lines.join('\n'));
    assert.deepEqual(r.lines.map((l) => l.split(' ')[0]), ['caught', 'caught', 'caught']);
  });

  test('a card that names its head and a commit is not stale', () => {
    const snap = planted();
    snap.approvals = [];
    snap.prs = { 4102: { ...snap.prs['4102'], card: { body: snap.prs['4102'].card.body.replace('tested on a real iPhone and iPad, all good', 'iPhone 15, renders at https://example.test/run/1') } } };
    assert.deepEqual(core.staleClaims(snap), []);
    assert.match(core.boot(snap), /READY MERGES \(1\)\n {2}VERY HIGH #4102/);
  });

  test('each check fails when its claim is planted, alone', () => {
    const one = (n) => {
      const snap = planted();
      snap.prs = { [n]: snap.prs[n] };
      return core.staleClaims(snap).map((c) => c.kind);
    };
    assert.deepEqual(one('4101'), ['stale card']);
    assert.deepEqual(one('4102'), ['no artifact']);
    assert.deepEqual(one('4103'), ['expired approval']);
  });

  test('an arm older than the last push, and an afk past its end, are expired approvals', () => {
    const snap = planted();
    snap.approvals = [];
    snap.prs = { 4103: { ...snap.prs['4103'], queued: true, armed_at: '2026-11-30T09:30:00Z', pushed_at: '2026-11-30T10:00:00Z' } };
    snap.afk = { until: '2026-11-30T15:00:00Z' };
    const kinds = core.staleClaims(snap).map((c) => [c.kind, c.n]);
    assert.deepEqual(kinds, [['expired approval', 4103], ['expired approval', null]]);
    snap.prs['4103'].armed_at = '2026-11-30T10:30:00Z';
    snap.afk.until = '2026-11-30T17:00:00Z';
    assert.deepEqual(core.staleClaims(snap), []);
  });

  test('NEXT follows the order: stale claims, owner questions, ready merges, the check-in', () => {
    const snap = planted();
    assert.match(core.boot(snap), /^NEXT act on none of the 4 stale claim/m);
    snap.prs = { 3690: snap.prs['3690'] };
    snap.approvals = [];
    assert.match(core.boot(snap), /^NEXT put the open owner questions/m);
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_W1');
    assert.match(core.boot(snap), /^NEXT run \/queue/m);
    snap.prs = {};
    snap.triggers = [];
    assert.match(core.boot(snap), /^NEXT create the check-in/m);
  });

  test('ROLE: another live holder makes NEXT read-only, ahead of everything else', () => {
    const snap = planted();
    snap.me = 'session_NEW';
    const text = core.boot(snap);
    assert.match(text, /^ROLE held by 🛰️ Command Center · 2026-11-30 \[session_CC\]$/m);
    assert.match(text, /^NEXT stay read-only: /m);
    delete snap.me;
    assert.match(core.boot(snap), /^ROLE held by .*\(this session's id is unknown\)$/m);
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_CC');
    assert.match(core.boot(snap), /^ROLE free: /m);
    assert.match(core.boot(snap), /^NEXT act on none of the 4 stale claim/m);
    snap.sessions.push({ id: 'session_A', tags: ['command-center'] }, { id: 'session_B', tags: ['command-center'] });
    assert.match(core.boot(snap), /^ROLE held by 2 live sessions \(session_A, session_B\): ask the owner/m);
  });

  test('the boot output stays near the 2k budget on the planted snapshot', () => {
    assert.ok(evalTool.checkPlanted(planted()).tokens < 2000);
  });
});

describe('cold-start-eval transcript', () => {
  const asst = (id, uses, usage = { input_tokens: 1, cache_read_input_tokens: 100 }) => ({ type: 'assistant', message: { id, usage, content: uses.map(([tid, name, input]) => ({ type: 'tool_use', id: tid, name, input })) } });
  const result = (tid, text) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: tid, content: text }] } });

  test('counts process reads, finds the first action, skips an ack', () => {
    const rows = [
      asst('m1', [['t1', 'mcp__claude-code-remote__send_message', { message: 'ack, starting' }]]),
      result('t1', 'delivered'),
      asst('m2', [['t2', 'Bash', { command: "sed -n '1,40p' engineering/workflow/relay.md" }], ['t3', 'Bash', { command: 'sed -n 1,5p tools/arm-batch.mjs' }]]),
      result('t2', 'one two three four'),
      result('t3', 'code that is not process'),
      asst('m3', [['t4', 'Bash', { command: 'git checkout -b feat/x' }]], { input_tokens: 5, cache_read_input_tokens: 500 }),
    ];
    const w = evalTool.walkTranscript(rows, { turns: 1 });
    assert.equal(w.calls, 3);
    assert.equal(w.first.call, 3);
    assert.equal(w.first.context, 505);
    assert.ok(w.first.process > 0);
    assert.equal(w.processInTurns, 0, 'the read was in call 2, past --turns 1');
    assert.equal(w.reads.length, 1, 'reading arm-batch.mjs is code, not process, and not an action');
  });

  test('isAction: arming needs --arm; reading the tool is not an action', () => {
    assert.equal(evalTool.isAction({ name: 'Bash', input: { command: 'node tools/arm-batch.mjs 1 2' } }), false);
    assert.equal(evalTool.isAction({ name: 'Bash', input: { command: 'node tools/arm-batch.mjs 1 --arm --word e' } }), true);
    assert.equal(evalTool.isAction({ name: 'AskUserQuestion', input: {} }), true);
  });

  test('section() stops at the next heading of its level', () => {
    assert.equal(evalTool.section('# a\n## One\nx\n### sub\ny\n## Two\nz', '## One'), '## One\nx\n### sub\ny');
  });
});

describe('pickup', () => {
  const { pickup, livingLists, continuationCard } = require(path.join(ROOT, 'tools', 'pickup.js'));
  const relay = require(path.join(ROOT, 'tools', 'relay-core.js'));
  const LIVING = `${relay.MARKER}\n\`\`\`\nbaton: held\nholder: James Tiberius Kirk · session_HOLDER\nsince: 2026-12-11T10:00:00.000Z\ncheckpoint: 2026-12-11T11:00:00.000Z\nhead: aaaaaaa\nnext: P1: wire the board\n\`\`\`\n\n\`\`\`\n🎯 Continuation — x\n  first\n    P1: wire the board\n\`\`\`\n\n**TRAPS**\n- the clone is shallow\n\n**UNVERIFIED**\n- iPad Safari not driven\n`;

  test('reads the lists and the 🎯 card from a living comment', () => {
    assert.deepEqual(livingLists(LIVING), { TRAPS: ['the clone is shallow'], UNVERIFIED: ['iPad Safari not driven'] });
    assert.match(continuationCard(LIVING), /^🎯 Continuation/);
  });

  const api = (tip) => (_method, p) => {
    if (p === 'user') return { login: 'bot' };
    if (p.includes('/pulls?state=open')) return [{ number: 7, draft: true, head: { sha: tip } }];
    if (p.includes('/issues/7/comments')) return [{ id: 1, body: LIVING, updated_at: '2026-12-11T11:00:00Z', html_url: 'u', user: { login: 'bot' } }];
    if (p.includes('/pulls/7')) return { number: 7, state: 'open', draft: true, head: { sha: tip } };
    return [];
  };
  const git = (tip, session) => () => ({ exists: true, head: { sha: tip, session, actor: 'James Tiberius Kirk', committedAt: 0 } });

  test('another session holds it: the first action is to stop', () => {
    const text = pickup({ branch: 'feat/x', api: api('aaaaaaa1'), git: git('aaaaaaa1', 'session_HOLDER'), env: { LATTICE_SESSION: 'session_ME' }, now: Date.parse('2026-12-11T12:00:00Z') });
    assert.match(text, /^BATON HELD/m);
    assert.match(text, /^TRAPS \(1\)\n {2}- the clone is shallow/m);
    assert.match(text, /^UNVERIFIED \(1\)/m);
    assert.match(text, /^FIRST stop: /m);
  });

  test('you hold it and the tip moved past the comment: do next, and say the comment is behind', () => {
    const text = pickup({ branch: 'feat/x', api: api('bbbbbbb1'), git: git('bbbbbbb1', 'session_ME'), env: { LATTICE_SESSION: 'session_ME' }, now: Date.parse('2026-12-11T12:00:00Z') });
    assert.match(text, /^BATON YOURS/m);
    assert.match(text, /head: aaaaaaa \(the tip is now bbbbbbb\)/);
    assert.match(text, /^FIRST do next: P1: wire the board\. The branch moved/m);
  });
});
