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

const relay = require(path.join(ROOT, 'tools', 'relay-core.js'));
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

  test('a card that names its head and an artifact is not stale', () => {
    const snap = planted();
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

  test('no artifact: of 84 real merged cards it flags only #3938; device claims and a bare "fine" are flagged', () => {
    const real = JSON.parse(fs.readFileSync(path.join(FIX, 'real-ran.json'), 'utf8'));
    assert.ok(Object.keys(real).length >= 80);
    const flagged = Object.entries(real).filter(([, ran]) => core.unproven(ran)).map(([pr]) => pr);
    assert.deepEqual(flagged, ['3938'], 'a phone run with nothing shown from it');
    for (const ran of [
      'tested on a real iPhone and iPad, all good',
      'tested on a real iPad',
      'checked in Firefox and WebKit',
      'looks good',
      'tested per relay.md, all good',
      'tested on a real iPhone and iPad, all good; owner to confirm',
      'iPhone 15 Safari: all good',
      'iPad Safari: no issues',
      'checked in 5 browsers, all good',
      'tested on a real iPhone 15 and iPad Air 5',
      'drove it on iOS 18 Safari',
    ]) {
      assert.equal(core.unproven(ran), true, ran);
    }
    // The owner's own run, named first, and a run that shows its artifact pass.
    for (const ran of ['your iPhone: one notice, no toast', 'your iPad: works, no toast', 'iPad Safari: shot.png', 'webkit 12/12 green', 'tested on iPhone; screenshot in PR body']) {
      assert.equal(core.unproven(ran), false, ran);
    }
  });

  test('armedAt: the first arm since the last disarm, not the queue entry that follows it', () => {
    const ev = (event, at) => ({ event, created_at: `2026-12-11T${at}:00Z` });
    // Armed on head A, B pushed, B queued: the arm is the 10:00 enable, not the 10:20 queue add.
    assert.equal(core.armedAt([ev('auto_merge_enabled', '10:00'), ev('committed', '10:05'), ev('added_to_merge_queue', '10:20')]), '2026-12-11T10:00:00Z');
    assert.equal(core.armedAt([ev('auto_merge_enabled', '09:00'), ev('auto_merge_disabled', '09:30'), ev('auto_squash_enabled', '10:00')]), '2026-12-11T10:00:00Z');
    assert.equal(core.armedAt([ev('added_to_merge_queue', '09:00'), ev('removed_from_merge_queue', '09:10'), ev('added_to_merge_queue', '10:00')]), '2026-12-11T10:00:00Z');
    // A second enable with no disarm between keeps the first: the arm that the push outran.
    assert.equal(core.armedAt([ev('auto_merge_enabled', '09:00'), ev('auto_squash_enabled', '10:00')]), '2026-12-11T09:00:00Z');
    assert.equal(core.armedAt([ev('labeled', '09:00')]), null);
  });

  test('expired approval: armed or queued before the head was pushed; armed after it is fine', () => {
    const snap = planted();
    snap.prs = { 4103: snap.prs['4103'] };
    assert.equal(core.staleClaims(snap)[0].text, '#4103 was armed before its head ffff111 was pushed: node tools/stop-merges.mjs 4103, then ask about this head');
    snap.prs['4103'] = { ...snap.prs['4103'], armed: false, queued: true };
    assert.match(core.staleClaims(snap)[0].text, /was queued before/);
    snap.prs['4103'].armed_at = '2026-11-30T10:30:00Z';
    assert.deepEqual(core.staleClaims(snap), []);
    snap.prs['4103'].armed_at = '2026-11-30T09:59:00Z';
    assert.deepEqual(core.staleClaims(snap), [], 'a suite created a minute after the arm is within the margin');
    snap.prs['4103'].armed_at = '2026-11-30T09:00:00Z';
    snap.prs['4103'].queued = false;
    assert.deepEqual(core.staleClaims(snap), [], 'neither armed nor queued: nothing to stop');
  });

  test('NEXT follows the order: stale claims, owner questions, ready merges, the check-in', () => {
    const snap = planted();
    assert.match(core.boot(snap), /^NEXT act on none of the 4 stale claim/m);
    snap.prs = { 3690: snap.prs['3690'] };
    snap.asks = [];
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_DESK'); // the one row with no summary
    assert.match(core.boot(snap), /^NEXT put the open owner questions/m);
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_W1');
    assert.match(core.boot(snap), /^NEXT run \/queue/m);
    snap.prs = {};
    assert.match(core.boot(snap), /^NEXT nothing waits on you/m);
    snap.triggers = [];
    assert.match(core.boot(snap), /^NEXT create the check-in/m);
  });

  test('fail closed: data the snapshot does not carry prints "not read", never "none" (the live run, 2026-12-12)', () => {
    const snap = planted();
    snap.prs = {};
    delete snap.triggers;
    delete snap.asks;
    for (const s of snap.sessions) {
      delete s.post_turn_summary;
      if (s.external_metadata) delete s.external_metadata.post_turn_summary;
    }
    const text = core.boot(snap);
    assert.match(text, /^SCHEDULED TASKS not read: add list_triggers/m);
    assert.doesNotMatch(text, /the check-in is not running/);
    assert.match(text, /^OWNER QUESTIONS \(0 found, more to check\)$/m);
    assert.match(text, /not read for 3 session\(s\)/);
    assert.match(text, /not read: the ❓ items sent to the command center/);
    assert.doesNotMatch(text.slice(text.indexOf('OWNER QUESTIONS'), text.indexOf('READY MERGES')), /^ {2}none$/m);
    assert.match(text, /^NEXT read what OWNER QUESTIONS marks not read/m);
    assert.doesNotMatch(text, /create the check-in/);
  });

  test('owner questions: ❓ cards on PRs are read even when a fresh command center has no asks', () => {
    const snap = planted();
    snap.asks = [];
    const text = core.boot(snap);
    assert.match(text, /^ {2}❓ #3700 renames q5 export check: 1 decision \(card of 2026-11-30\)$/m);
    // A worker's needs_action alone is its own next step, not an owner question: /queue and the board agree.
    snap.sessions.find((s) => s.id === 'session_W3').post_turn_summary = { status_category: 'completed', needs_action: 'rebase later' };
    const owner = (text) => text.slice(text.indexOf('OWNER QUESTIONS'), text.indexOf('READY MERGES'));
    assert.doesNotMatch(owner(core.boot(snap)), /rebase later/);
    snap.asks = [{ from: '🧹 Stale Desk', ask: 'close #3523?' }];
    assert.match(core.boot(snap), /^ {2}🧹 Stale Desk: close #3523\?$/m);
  });

  test('live-row shapes (2026-12-12 run): a BLOCKED row with needs_action is a question; a working row with no summary is not unread', () => {
    const snap = planted();
    const owner = (text) => text.slice(text.indexOf('OWNER QUESTIONS'), text.indexOf('READY MERGES'));
    snap.sessions.push({ id: 'session_LIVE1', title: 'Stale Desk', tags: ['desk:stale'], session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_BLOCKED', post_turn_summary: { needs_action: 'close #3523' } });
    snap.sessions.push({ id: 'session_LIVE2', title: 'Flake audit', tags: [], session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_WORKING' });
    const text = owner(core.boot(snap));
    assert.match(text, /^ {2}Stale Desk: close #3523$/m);
    assert.match(text, /not read for 1 session\(s\)/, 'session_DESK only; the working row hides no question');
  });

  test('scheduled tasks: only those bound to the command center, the rest counted', () => {
    const snap = planted();
    snap.triggers = [
      { name: 'Command center check-in', enabled: true, next_run_at: 'x', persistent_session_id: 'session_CC' },
      { name: 'Re-check PR #9 CI', enabled: true, next_run_at: 'y', persistent_session_id: 'session_W2' },
      { name: 'old check-in', enabled: false, persistent_session_id: 'session_CC' },
    ];
    const text = core.boot(snap);
    assert.match(text, /^SCHEDULED TASKS \(1\)\n {2}Command center check-in: next x\n {2}and 1 bound to other sessions$/m);
    snap.triggers = [snap.triggers[1]];
    assert.match(core.boot(snap), /^ {2}none: the check-in is not running/m, "a worker's check-in is not the command center's");
  });

  test('an answered ❓ card is shown apart and not asked again; the subject loses a doubled #N', () => {
    const snap = planted();
    snap.prs = { 3700: { ...snap.prs['3700'] } };
    snap.prs['3700'].decision = { ...snap.prs['3700'].decision, body: snap.prs['3700'].decision.body.replace('— renames q5', '— #3700 renames q5') };
    assert.match(core.boot(snap), /^ {2}❓ #3700 renames q5 export check: 1 decision \(card of 2026-11-30\)$/m);
    // The living comment, edited after the card, lists an owner answer (relay-core buildLivingBody's shape).
    snap.prs['3700'].living = { at: '2026-11-30T15:00:00Z', body: `${relay.MARKER}\n\`\`\`\nbaton: held\n\`\`\`\n\n**OWNER ANSWERS**\n- keep the old names: owner, 2026-11-30T14:30Z\n` };
    snap.sessions = snap.sessions.filter((s) => !['session_W1', 'session_DESK'].includes(s.id));
    snap.asks = [];
    const text = core.boot(snap);
    assert.match(text, /^OWNER QUESTIONS \(0 found, more to check\)$/m);
    assert.match(text, /^ {2}answered\? #3700 renames q5 export check: 1 decision \(card of 2026-11-30\): its living comment, edited after the card, lists owner answers; read it before asking$/m);
    assert.match(text, /^NEXT read what OWNER QUESTIONS marks not read or answered\?, then ask everything in ONE round$/m, 'a hint: read it, neither skip nor re-ask');
    // A living comment from before the card answers nothing.
    snap.prs['3700'].living.at = '2026-11-30T13:00:00Z';
    assert.match(core.boot(snap), /^OWNER QUESTIONS \(1\)$/m);
  });

  test('a command center task left bound to an old session: move it, never create a second', () => {
    const snap = planted();
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_CC');
    snap.me = 'session_NEW';
    snap.prs = {};
    snap.asks = [];
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_DESK' && s.id !== 'session_W1');
    snap.triggers = [
      { name: 'Command center check-in + auto-archive', enabled: true, persistent_session_id: 'session_CC' },
      { name: 'Safety-net check-in #4042', enabled: true, persistent_session_id: 'session_W2' },
    ];
    const text = core.boot(snap);
    assert.match(text, /^ {2}1 command-center task\(s\) bound to session_CC \(not live\): move them here; do not create new ones$/m);
    assert.match(text, /^NEXT move the command center's scheduled tasks to this session/m);
    assert.doesNotMatch(text, /^NEXT create the check-in/m);
  });

  test('the check-in stranded on an old session is caught even when the usage watch moved (checker case B)', () => {
    const snap = planted();
    snap.prs = {};
    snap.asks = [];
    snap.sessions = snap.sessions.filter((s) => s.id !== 'session_DESK' && s.id !== 'session_W1');
    snap.triggers = [
      { name: 'Usage watch: checkpoint', enabled: true, next_run_at: 'x', persistent_session_id: 'session_CC' },
      { name: 'Command center check-in + auto-archive', enabled: true, persistent_session_id: 'session_OLD' },
    ];
    const text = core.boot(snap);
    assert.match(text, /^ {2}1 command-center task\(s\) bound to session_OLD \(not live\): move them here; do not create new ones$/m);
    assert.match(text, /^NEXT move the command center's scheduled tasks/m);
  });

  test('NEXT reads unread owner questions before any round, the merge question included', () => {
    const snap = planted();
    snap.prs = { 3690: snap.prs['3690'], 3700: snap.prs['3700'] };
    delete snap.asks;
    assert.match(core.boot(snap), /^NEXT read what OWNER QUESTIONS marks not read or answered\?, then ask everything in ONE round$/m, 'found ones and ready PRs wait');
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

  test('corpus: every listed process file exists, and the totals add up', () => {
    const c = evalTool.corpus();
    assert.deepEqual(c.docs.filter((d) => d.tokens === null).map((d) => d.f), [], 'a listed doc is missing: update CORPUS');
    assert.deepEqual(c.tools.filter((x) => x.lines === null).map((x) => x.f), [], 'a listed tool is missing: update CORPUS');
    assert.equal(c.docTokens, c.docs.reduce((n, d) => n + d.tokens, 0));
    assert.ok(c.docTokens > 0 && c.toolLines > 0);
  });

  test('section() stops at the next heading of its level', () => {
    assert.equal(evalTool.section('# a\n## One\nx\n### sub\ny\n## Two\nz', '## One'), '## One\nx\n### sub\ny');
  });
});

describe('pickup', () => {
  const { pickup, livingLists, continuationCard } = require(path.join(ROOT, 'tools', 'pickup.js'));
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
    assert.equal(text.split("\n")[1], "READ FIRST engineering/roles/worker.md: your role card, each step to the merge and the rule that binds it", "a cold worker meets its role card before anything else");
  });

  test('a comment it cannot read says so, never "none recorded"', () => {
    const old = `${relay.MARKER}\nhandoff in an older format\n`;
    const api2 = (_m, p) => (p.includes('/issues/7/comments') ? [{ id: 1, body: old, updated_at: '2026-12-11T11:00:00Z', html_url: 'u', user: { login: 'bot' } }] : api('aaaaaaa1')(_m, p));
    const text = pickup({ branch: 'feat/x', api: api2, git: git('aaaaaaa1', 'session_HOLDER'), env: { LATTICE_SESSION: 'session_ME' }, now: Date.parse('2026-12-11T12:00:00Z') });
    assert.match(text, /its format is not the BATON block pickup reads/);
    assert.doesNotMatch(text, /none recorded/);
  });

  test('you hold it and the tip moved past the comment: do next, and say the comment is behind', () => {
    const text = pickup({ branch: 'feat/x', api: api('bbbbbbb1'), git: git('bbbbbbb1', 'session_ME'), env: { LATTICE_SESSION: 'session_ME' }, now: Date.parse('2026-12-11T12:00:00Z') });
    assert.match(text, /^BATON YOURS/m);
    assert.match(text, /head: aaaaaaa \(the tip is now bbbbbbb\)/);
    assert.match(text, /^FIRST do next: P1: wire the board\. The branch moved/m);
  });
});
