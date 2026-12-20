/**
 * Unit: tools/cc-query-core.mjs, the command center's shortcut words.
 *
 * The contract is "same word, same snapshot, same bytes": each word runs against one fixed
 * snapshot (test/fixtures/cc-query/snapshot.json) and must print its golden file byte for byte.
 * Then each rule on its own: aliases, the unknown-word answer, the merge question built by the
 * real helper, the rotation numbers against relay.md's own worked examples, and the archive and
 * checkpoint verdicts. No network, no clock: the snapshot carries `now`.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures', 'cc-query');
const snap = () => JSON.parse(fs.readFileSync(path.join(FIX, 'snapshot.json'), 'utf8'));

let core;
let mergeQuestion;
before(async () => {
  core = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
  ({ mergeQuestion } = await import(path.join(ROOT, 'tools', 'merge-question.mjs')));
});

// Golden file -> what the owner typed.
const GOLDEN = {
  fleet: 'fleet',
  meter: 'meter',
  progress: 'progress',
  queue: 'queue',
  confidence: 'confidence',
  merge: 'merge very high',
  'merge-named': 'merge #3700 #3701 #3702',
  raise: 'raise',
  checkpoint: 'checkpoint go',
  rotate: 'rotate',
  archive: 'archive go',
  unknown: 'frobnicate',
};

describe('each word prints its golden output, byte for byte', () => {
  for (const [file, input] of Object.entries(GOLDEN)) {
    test(`${input} → ${file}.txt`, () => {
      const want = fs.readFileSync(path.join(FIX, `${file}.txt`), 'utf8');
      assert.equal(`${core.render(core.answer(input, snap()))}\n`, want);
    });
  }
  test('the same input twice gives the same bytes', () => {
    for (const input of Object.values(GOLDEN)) {
      assert.equal(core.render(core.answer(input, snap())), core.render(core.answer(input, snap())));
    }
  });
});

describe('words and aliases', () => {
  test('every alias, with or without a slash and in any case, maps to its word', () => {
    for (const [word, aliases] of Object.entries(core.WORDS)) {
      for (const a of [word, ...aliases]) {
        assert.equal(core.resolveWord(a), word, a);
        assert.equal(core.resolveWord(`/${a.toUpperCase()}`), word, `/${a}`);
      }
    }
  });
  test('an alias answers exactly as its word does', () => {
    const s = snap();
    assert.equal(core.render(core.answer("what's pending", s)), core.render(core.answer('queue', s)));
    assert.equal(core.render(core.answer('usage', s)), core.render(core.answer('meter', s)));
    assert.equal(core.render(core.answer('meters', s)), core.render(core.answer('progress', s)));
    assert.equal(core.render(core.answer('conf #3700', s)), core.render(core.answer('confidence #3700', s)));
  });
  test('an unknown word says so, lists every shortcut, and calls nothing', () => {
    const r = core.answer('meterz', snap());
    assert.equal(r.word, null);
    assert.deepEqual(r.calls, []);
    assert.match(r.text, /^not a shortcut: "meterz"\nShortcuts:\n/);
    for (const word of Object.keys(core.WORDS)) assert.match(r.text, new RegExp(`^ {2}/${word} `, 'm'));
    assert.match(r.text, /merge #N \(anywhere in a message\)$/);
  });
  test('eleven words, each with a summary', () => {
    assert.equal(Object.keys(core.WORDS).length, 11);
    assert.deepEqual(Object.keys(core.SUMMARY), Object.keys(core.WORDS));
  });
});

describe('the merge path ends at tools/merge-question.mjs', () => {
  const runArg = (call) => JSON.parse(/^RUN node tools\/merge-question\.mjs '(.*)'$/.exec(call)[1]);

  test('/merge very high asks only VERY HIGH PRs whose card names the current head', () => {
    const r = core.answer('merge very high', snap());
    assert.equal(r.calls.length, 1);
    assert.deepEqual(runArg(r.calls[0]).map((p) => p.number), [3690]);
  });
  test('the input builds a real merge question through the helper and its gate check', () => {
    for (const input of ['queue', 'merge very high', 'merge #3700']) {
      const prs = runArg(core.answer(input, snap()).calls[0]);
      const built = mergeQuestion(prs);
      assert.equal(built.error, undefined, built.error);
      assert.match(built.questions[0].question, /^Which PRs should merge\?/);
    }
  });
  test('a word alone never produces a merge call; a PR that is not ready is named, not asked', () => {
    const r = core.answer('merge #3701 #3702', snap());
    assert.deepEqual(r.calls, []);
    assert.match(r.text, /#3701 {2}not asked: its card does not name head cccc222/);
    assert.match(r.text, /#3702 {2}not asked: it is a draft/);
    assert.deepEqual(core.answer('merge', snap()).calls, []);
  });
  test('/queue lists VERY HIGH first in its merge question', () => {
    assert.deepEqual(runArg(core.answer('queue', snap()).calls[0]).map((p) => p.number), [3690, 3700]);
  });
});

describe('a PR already in the merge queue, armed, or asked at this head is never asked again (command center finding)', () => {
  const runArg = (call) => JSON.parse(/^RUN node tools\/merge-question\.mjs '(.*)'$/.exec(call)[1]);
  test('/queue moves it to "Not asked again" and leaves it out of the merge question', () => {
    for (const [flag, label] of [
      ['queued', 'in the merge queue'],
      ['armed', 'auto-merge armed'],
      ['asked', 'asked, waits for your word'],
    ]) {
      const s = snap();
      s.prs['3700'][flag] = true;
      const r = core.answer('queue', s);
      assert.deepEqual(runArg(r.calls[0]).map((p) => p.number), [3690], flag);
      assert.match(r.text, new RegExp(`^Not asked again \\(1\\):\n  #3700 .*: ${label}$`, 'm'), flag);
      assert.doesNotMatch(r.text.split('Not asked again')[0], /#3700/, flag);
    }
  });
  test('/merge names why it does not ask, and asks nothing when every PR waits', () => {
    const s = snap();
    s.prs['3690'].queued = true;
    s.prs['3700'].armed = true;
    const r = core.answer('merge very high', s);
    assert.equal(r.calls.length, 0);
    assert.match(r.text, /#3690 {2}not asked: it is in the merge queue/);
    assert.match(r.text, /Nothing to ask\./);
  });
  test('inMergeQueue reads the newest merge-queue event', () => {
    const add = { event: 'added_to_merge_queue' };
    const rm = { event: 'removed_from_merge_queue' };
    assert.equal(core.inMergeQueue([{ event: 'labeled' }, add]), true);
    assert.equal(core.inMergeQueue([add, rm]), false, 'ejected');
    assert.equal(core.inMergeQueue([add, rm, add, { event: 'commented' }]), true, 'queued again');
    assert.equal(core.inMergeQueue([]), false);
    assert.equal(core.inMergeQueue(undefined), false);
  });
});

describe('fitting the phone and the question', () => {
  test('a long title is cut at a word, with an ellipsis', () => {
    assert.equal(core.clip('short'), 'short');
    const c = core.clip('export(segno): P5a and P5b, the export and print readers on the CSS tokenizer');
    assert.ok(c.length <= 48 && c.endsWith('…'), c);
    assert.ok(!/\S…$/.test(c.replace(/[^ ]+…$/, '')), c);
  });
  test('the merge question asks at most MAX_ASK PRs, VERY HIGH first, and says how many wait', () => {
    const s = snap();
    for (let i = 0; i < 9; i++) {
      s.prs[String(3800 + i)] = { ...s.prs['3690'], title: `pr ${i}`, created_at: `2026-11-2${i}T00:00:00Z`, head: `abc${i}def0`, card: { body: s.prs['3690'].card.body.replace('d8b3613', `abc${i}def`).replace('#3690', `#${3800 + i}`) } };
    }
    const r = core.answer('queue', s);
    const asked = JSON.parse(/'(.*)'$/.exec(r.calls[0])[1]);
    assert.equal(asked.length, core.MAX_ASK);
    assert.ok(asked.every((p) => p.level === 'VERY HIGH'));
    assert.match(r.text, /the other 3 wait for the next one/);
    assert.equal(mergeQuestion(asked).error, undefined);
  });
  test('an older card format reads as unreadable when asked by number, never as a level', () => {
    const s = snap();
    s.prs['3701'].card.body = '## 🚦 Pre-merge — #3701\nConfidence: high';
    assert.match(core.answer('confidence #3701', s).text, /^#3701 {2}card unreadable \(an older format\)$/);
  });
});

describe('the CLI', () => {
  const { spawnSync } = require('node:child_process');
  const cli = (...args) =>
    spawnSync(process.execPath, [path.join(ROOT, 'tools', 'cc-query.mjs'), '--snapshot', path.join(FIX, 'snapshot.json'), '--no-github', '--no-cache', ...args], { encoding: 'utf8' });
  test('a quoted "#N" argument reaches the word (the skills pass "$ARGUMENTS" quoted)', () => {
    const r = cli('confidence', '#3701');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^#3701 {2}HIGH/);
  });
  test('an empty argument string is the word alone', () => {
    assert.equal(cli('queue', '').stdout, fs.readFileSync(path.join(FIX, 'queue.txt'), 'utf8'));
  });
  test('no snapshot is exit 2', () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'cc-query.mjs'), 'queue'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
  });
});

describe('/meter', () => {
  const spender = (id, title, tags, cost, tokens) => ({
    id,
    title,
    tags,
    session_status: 'SESSION_STATUS_RUNNING',
    external_metadata: { usage: { cost_usd: cost, input_tokens: 0, output_tokens: tokens / 2, cache_read_tokens: tokens / 2, cache_write_tokens: 0 } },
  });
  test('the second block: spend by line, by session and by activity, from session metadata', () => {
    const s = {
      ...snap(),
      sessions: [
        spender('a', 'Workflow · PR Overlap Tool', ['line:pr-overlap', 'pr:3721'], 12.5, 3_000_000),
        spender('b', 'Raise #3716 to VERY HIGH', ['line:pr-overlap'], 2.25, 400_000),
        spender('c', 'Command center', ['command-center'], 30, 9_000_000),
        spender('d', '🚦 Merge desk', ['desk:merge'], 4, 800_000),
        { id: 'e', title: 'no usage reported', tags: ['line:other'], session_status: 'SESSION_STATUS_RUNNING' },
      ],
    };
    const text = core.answer('meter', s).text;
    const block = text.split('\n').slice(5);
    assert.equal(block[0], 'spend         $48.75 · 13.2M tokens · 4 sessions (session metadata)');
    assert.match(text, /^by line\n {2}command center +\$30\.00 +9\.0M · 1 session\n {2}pr-overlap +\$14\.75 +3\.4M · 2 sessions\n {2}desk:merge +\$4\.00 +800k · 1 session$/m);
    assert.match(text, /^by session\n {2}Command center +\$30\.00 +9\.0M$/m);
    assert.match(text, /^by activity {3}estimate, from tags and titles/m);
    for (const [name, cost] of [['command center', '30.00'], ['line work', '12.50'], ['desks', '4.00'], ['raises', '2.25']]) {
      assert.match(text, new RegExp(`^ {2}${name} +\\$${cost.replace('.', '\\.')}`, 'm'), name);
    }
  });
  test('a desk that also carries line tags counts as a desk; past five rows, one more line says "line"', () => {
    const sessions = [
      spender('g', '🖼️ Goldens Desk', ['desk:goldens', 'line:golden-kernel'], 67, 1_000_000),
      spender('w', 'Golden kernel: one slice', ['desk:goldens', 'line:golden-kernel'], 1, 1_000_000),
      ...['a', 'b', 'c', 'd', 'e'].map((x, i) => spender(x, `S${x}`, [`line:l${x}`], 10 - i, 1_000_000)),
    ];
    const text = core.answer('meter', { ...snap(), sessions }).text;
    assert.match(text, /^ {2}desks +\$67\.00/m);
    assert.match(text, /^ {2}… 1 more line$/m);
    assert.match(text, /^ {2}… 2 more sessions$/m);
  });
  test('no session reports spend: the four usage lines only', () => {
    const s = { ...snap(), sessions: [{ id: 'x', title: 't', tags: [], session_status: 'SESSION_STATUS_RUNNING' }] };
    assert.equal(core.answer('meter', s).text.split('\n').length, 4);
  });
  test('missing usage reads unknown on every line, never a guess', () => {
    const s = { ...snap(), usage: undefined };
    const text = core.answer('meter', s).text;
    assert.equal(text.split('\n').length, 4);
    assert.equal(text.match(/unknown/g).length, 4);
  });
  test('a reading whose reset has passed is unknown on every line (checker finding)', () => {
    const s = {
      ...snap(),
      now: '2026-11-30T16:00:00Z',
      usage: {
        utilization: 0.92,
        resets_at: '2026-11-29T16:00:00Z',
        samples: [
          { at: '2026-11-30T12:00:00Z', utilization: 0.9 },
          { at: '2026-11-30T15:00:00Z', utilization: 0.92 },
        ],
      },
    };
    const text = core.answer('meter', s).text;
    assert.match(text, /^weekly usage {2}unknown \(the last reading is from before the reset\)$/m);
    assert.equal(text.match(/unknown/g).length, 4);
    assert.doesNotMatch(text, /92%|projected/);
  });
  test('a kept reading carries the time it was measured, never the time /meter ran (checker finding)', () => {
    const now = '2026-11-30T16:00:00Z';
    const old = [{ at: '2026-11-29T15:00:00.000Z', utilization: 0.1 }, { at: '2026-11-30T09:00:00.000Z', utilization: 0.3 }];
    assert.deepEqual(core.keptSamples(old, { utilization: 0.35, read_at: '2026-11-30T13:00:00Z' }, now), [
      { at: '2026-11-30T09:00:00.000Z', utilization: 0.3 },
      { at: '2026-11-30T13:00:00.000Z', utilization: 0.35 },
    ]);
    assert.deepEqual(core.keptSamples(old, { utilization: 0.35 }, now), [old[1]], 'no read_at: shown, not kept');
    assert.deepEqual(core.keptSamples(old, { utilization: 0.35, read_at: '2026-11-30T17:00:00Z' }, now), [old[1]], 'a future time is not kept');
  });
  test('burn counts only readings since the last reset', () => {
    const now = '2026-11-30T16:00:00Z';
    const samples = [
      { at: '2026-11-30T11:00:00Z', utilization: 0.95 },
      { at: '2026-11-30T12:00:00Z', utilization: 0.02 },
      { at: '2026-11-30T14:00:00Z', utilization: 0.06 },
    ];
    assert.equal(core.burnPerHour(samples, now).perHour.toFixed(6), '2.000000');
    // The week began at 11:30: the 11:00 reading belongs to the last one.
    const since = Date.parse('2026-11-30T11:30:00Z');
    assert.equal(core.burnPerHour(samples, now, 6, since).perHour.toFixed(6), '2.000000');
    assert.equal(core.burnPerHour([samples[0], { at: '2026-11-30T12:00:00Z', utilization: 0.96 }], now, 6, since), null);
  });
  test('burn needs two readings at least 30 minutes apart; a quiet window falls back to the newest older one', () => {
    assert.equal(core.burnPerHour([{ at: '2026-11-30T15:00:00Z', utilization: 0.3 }], '2026-11-30T16:00:00Z'), null);
    // Nothing in the window but the latest: measure from the older reading (15 h at 20 points).
    const quiet = [
      { at: '2026-11-30T01:00:00Z', utilization: 0.1 },
      { at: '2026-11-30T16:00:00Z', utilization: 0.3 },
    ];
    assert.equal(core.burnPerHour(quiet, '2026-11-30T16:00:00Z').perHour.toFixed(2), '1.33');
    assert.equal(core.burnPerHour(snap().usage.samples, snap().now).perHour.toFixed(2), '0.75');
  });

  test('the afternoon that printed "burn 0.0 points/h" (command center, 2026-12-01)', () => {
    const now = '2026-12-01T15:34:00Z';
    const samples = [
      { at: '2026-12-01T02:24:00Z', utilization: 0.46 },
      { at: '2026-12-01T03:19:00Z', utilization: 0.47 },
      { at: '2026-12-01T03:38:00Z', utilization: 0.48 },
      { at: '2026-12-01T04:09:00Z', utilization: 0.49 },
      { at: '2026-12-01T15:33:00Z', utilization: 0.66 },
      // read_at's near-duplicate of the latest reading
      { at: '2026-12-01T15:33:30Z', utilization: 0.66 },
    ];
    const burn = core.burnPerHour(samples, now);
    // 04:09 → 15:33:30 is 11.4 h at 17 points: about 1.5 points/h, never 0.0.
    assert.equal(burn.perHour.toFixed(1), '1.5');
    assert.ok(burn.hours > 11 && burn.hours < 12);
    // Two readings only seconds apart never make a burn on their own.
    assert.equal(core.burnPerHour(samples.slice(4), now), null);
  });

  test("/meter shows the owner's deadline next to the reset, with usage projected at it", () => {
    const at = { at: '2026-12-04T02:00:00Z', label: "the owner's deadline" };
    const lines = core.deadlineLines(at, { now: Date.parse('2026-12-01T16:00:00Z'), reset: Date.parse('2026-12-05T00:00:00Z'), used: 66, burn: { perHour: 0.5, hours: 11 } });
    assert.deepEqual(lines, ["deadline      2026-12-04 02:00 UTC (in 2d 10h), the owner's deadline", 'at deadline   95% projected']);
    assert.match(core.deadlineLines(at, { now: Date.parse('2026-12-01T16:00:00Z'), reset: null, used: 66, burn: { perHour: 1.5 } })[1], /over the limit before the deadline/);
    assert.deepEqual(core.deadlineLines(null, { now: 0, reset: null, used: 1, burn: null }), [], 'no deadline set');
    assert.deepEqual(core.deadlineLines({ at: '2026-11-01T00:00:00Z' }, { now: Date.parse('2026-12-01T00:00:00Z'), reset: null, used: 1, burn: null }), [], 'a past deadline');
    assert.match(core.meter({ ...snap(), deadline: { at: '2099-01-01T00:00:00Z', label: 'far' } }).text, /^deadline {6}2099-01-01 00:00 UTC/m);
  });
});

describe('/rotate', () => {
  test('break-even matches relay.md §Session rotation: about 19 at 316k, 50 at 150k, 10 at 558k', () => {
    assert.equal(core.breakEven(316_000), 19);
    assert.equal(core.breakEven(150_000), 50);
    assert.equal(core.breakEven(558_000), 10);
    assert.equal(core.breakEven(40_000), null);
  });
  test('the prices it uses are the ones relay.md states', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'engineering', 'workflow', 'relay.md'), 'utf8');
    assert.match(doc, /cache read \$0\.20/);
    assert.match(doc, /fresh session's 50,000/);
    assert.match(doc, /costs about\n?\s*\$1\b/);
  });
  test('the command center, a desk and a pinned session are never rotated, even with "go"', () => {
    const s = snap();
    s.sessions.push({ ...s.sessions[2], id: 'session_PIN', title: 'Pinned', tags: [...s.sessions[2].tags, 'ui:pinned'] });
    const r = core.answer('rotate go', s);
    assert.deepEqual(r.calls, [`CALL send_message session_W1 ${JSON.stringify(core.ROTATE_MESSAGE)}`]);
    assert.match(r.text, /Pinned .* never rotated \(pinned\)/);
  });
  test('a desk that also carries a line tag is still never rotated (fleet-meta isDeskSession)', () => {
    const s = snap();
    s.sessions.push({ ...s.sessions[2], id: 'session_FLAKE', title: '🧪 Flake Desk', tags: ['desk:flake', 'line:foo', 'pr:3690'] });
    const r = core.answer('rotate go', s);
    assert.ok(!r.calls.some((c) => c.includes('session_FLAKE')), r.calls.join('\n'));
    assert.match(r.text, /Flake Desk .* never rotated \(a desk\)/);
  });
  test("a desk's worker is not a desk: it can be rotated and archived", () => {
    const s = snap();
    const w = s.sessions.find((x) => x.id === 'session_W3');
    w.tags = ['desk:flake', 'origin:desk-flake', 'pr:3650'];
    assert.match(core.answer('archive', s).text, /Renames · Q4 {2}done pass/);
  });
  test('a plan without go makes no call', () => {
    assert.deepEqual(core.answer('rotate', snap()).calls, []);
  });
});

describe('/checkpoint and /archive', () => {
  test('a target by PR picks the session holding it', () => {
    assert.deepEqual(core.sessionsFor(snap(), '#3700').map((s) => s.id), ['session_W2']);
    assert.deepEqual(core.sessionsFor(snap(), 'renames').map((s) => s.id), ['session_W2', 'session_W3']);
    assert.equal(core.sessionsFor(snap(), '').length, 5); // the archived one is left out
  });
  test('an idle session is listed, never woken', () => {
    const s = snap();
    s.prs['3690'].head = '1234567aaaa'; // the living comment is now stale
    const r = core.answer('checkpoint #3690 go', s);
    assert.deepEqual(r.calls, []);
    assert.match(r.text, /stale, idle: not woken/);
  });
  test('archive fails closed: a fact not read is a fail', () => {
    const s = snap();
    delete s.facts.session_W3.logged;
    const r = core.answer('archive go', s);
    assert.deepEqual(r.calls, []);
    assert.match(r.text, /Renames · Q4 {2}done pass · chat FAIL · pushed pass · free pass {2}stays: nothing only in chat/);
  });
  test('deriveFacts reads done PRs, live children and held batons from the snapshot', () => {
    const s = snap();
    const by = (id) => s.sessions.find((x) => x.id === id);
    assert.deepEqual(core.deriveFacts(s, by('session_W3')), { prsDone: true, liveChildren: 0, batonsHeld: 0, logged: true });
    const w1 = core.deriveFacts(s, by('session_W1'));
    assert.equal(w1.prsDone, false);
    assert.equal(w1.batonsHeld, 1); // its living comment names it and is not released
    s.sessions.push({ id: 'session_KID', title: 'kid', tags: [], session_status: 'SESSION_STATUS_RUNNING', parent_session_id: 'session_W3' });
    assert.equal(core.deriveFacts(s, by('session_W3')).liveChildren, 1);
    // A rotated worker's successor (it holds pr:N, the parent carries handed:N) does not keep the parent;
    // any other live child still does (fleet.md Auto-archive check 6).
    s.sessions.push({ id: 'session_NEXT', title: 'next', tags: ['pr:9001'], session_status: 'SESSION_STATUS_RUNNING', parent_session_id: 'session_W3' });
    assert.equal(core.deriveFacts(s, by('session_W3')).liveChildren, 2, 'not handed: both children count');
    by('session_W3').tags.push('handed:9001');
    assert.equal(core.deriveFacts(s, by('session_W3')).liveChildren, 1, 'handed:9001: only the other child counts');
    delete s.prs['3650'];
    assert.equal(core.deriveFacts(s, by('session_W3')).prsDone, undefined); // unread is not done
  });
  test('a held baton is the baton\'s verdict, not the living comment\'s text (2026-12-01)', () => {
    const s = snap();
    const by = (id) => s.sessions.find((x) => x.id === id);
    // #3700's comment still names W1, but W2 pushed the tip: W2 holds it, W1 does not
    assert.equal(core.deriveFacts(s, by('session_W2')).batonsHeld, 1);
    s.sessions.find((x) => x.id === 'session_W1').tags.push('pr:3700');
    assert.equal(core.deriveFacts(s, by('session_W1')).batonsHeld, 1, 'only #3690, which W1 really holds');
    // the tip holder archived: the lock freed itself, so it holds nothing
    by('session_W2').session_status = 'SESSION_STATUS_ARCHIVED';
    assert.deepEqual(core.batonOf(s, s.prs['3700']), { state: 'free', holder: null });
    // a holder GitHub was not read for is unknown, which fails the check
    // a tip GitHub's commit list did not hold (tipHolder: null) is unread too, never "free"
    s.prs['3690'].holder = null;
    assert.equal(core.deriveFacts(s, by('session_W1')).batonsHeld, undefined);
    delete s.prs['3690'].holder;
    assert.equal(core.deriveFacts(s, by('session_W1')).batonsHeld, undefined);
  });
  test('archive never touches the command center or a desk', () => {
    const r = core.answer('archive go', snap());
    assert.ok(!r.calls.some((c) => /session_CC|session_DESK/.test(c)));
  });
});

describe('/confidence and /raise', () => {
  test('raise asks only the live holder of a PR below VERY HIGH', () => {
    const r = core.answer('raise', snap());
    assert.deepEqual(r.calls, [`CALL send_message session_W2 ${JSON.stringify(core.RAISE_MESSAGE(3700))}`]);
  });
  const body = (level, { first, raised = 'none', who, kinds } = {}) =>
    ['```', '🚦 Pre-merge — #9 t', 'reply: merge | hold', '', 'BOTTOM LINE', '  confidence', `    ${level}`, '  raised', `    ${raised}`, ...(first ? ['  first grade', `    ${first}`] : []), ...(kinds ? ['  kinds', `    ${kinds}`] : []), ...(who ? ['  ceiling who', `    ${who}`] : []), '```'].join('\n');
  test('cardHistory: first level, first grade, rounds, cards and misses', () => {
    assert.equal(core.cardHistory([]), null);
    assert.deepEqual(core.cardHistory([body('VERY HIGH', { first: 'VERY HIGH' })]), { first: 'VERY HIGH', graded: 'VERY HIGH', rounds: 0, cards: 1, misses: 0, kinds: core.NO_KIND });
    // HIGH with a session-reachable gap, later raised to VERY HIGH: a miss.
    const missed = core.cardHistory([body('HIGH', { first: 'MEDIUM', raised: '1 round: MEDIUM to HIGH' }), body('VERY HIGH', { raised: '2 rounds: to VERY HIGH' })]);
    assert.deepEqual(missed, { first: 'HIGH', graded: 'MEDIUM', rounds: 2, cards: 2, misses: 1, kinds: core.NO_KIND });
    // HIGH whose ceiling was the owner's iPad, lifted by the owner's run: not a miss.
    for (const who of ['owner', 'device: iPad Pro']) {
      assert.equal(core.cardHistory([body('HIGH', { who }), body('VERY HIGH')]).misses, 0, who);
    }
    // A regrade that stays or drops is not a miss.
    assert.equal(core.cardHistory([body('HIGH'), body('HIGH'), body('MEDIUM')]).misses, 0);
  });
  test('cardHistory tags a miss with the kinds on the newest card that names them', () => {
    const tagged = core.cardHistory([body('HIGH', { kinds: 'engine' }), body('VERY HIGH', { kinds: 'studio ui, engine', raised: '1 round: to VERY HIGH' }), body('VERY HIGH')]);
    assert.equal(tagged.misses, 1);
    assert.equal(tagged.kinds, 'studio ui, engine');
    // Older cards carry no kinds row: the miss says so rather than guessing.
    assert.equal(core.cardHistory([body('HIGH'), body('VERY HIGH')]).kinds, core.NO_KIND);
  });
  test('the tally counts misses by kind, once for each kind a PR spans', () => {
    const h = (misses, kinds) => ({ first: 'HIGH', graded: 'HIGH', rounds: 1, cards: 2, misses, kinds });
    const line = core.historyTally([h(2, 'studio ui, engine'), h(1, 'studio ui'), h(1, core.NO_KIND), h(0, 'export')]);
    assert.match(line, /misses 4 \(studio ui 3, engine 2, kind not on the card 1\)/);
    assert.match(core.historyTally([h(0, 'export')]), /misses 0 \(target/, 'no misses, no breakdown');
  });
  test('/confidence prints each row\'s history and one tally over open and merged PRs', () => {
    const s = snap();
    const open = Object.entries(s.prs).find(([, p]) => p.state === 'open' && p.card);
    open[1].history = { first: 'HIGH', graded: 'MEDIUM', rounds: 1, cards: 2, misses: 1, kinds: 'studio ui' };
    s.mergedHistory = [{ first: 'VERY HIGH', graded: 'VERY HIGH', rounds: 0, cards: 1, misses: 0, kinds: 'export' }, null];
    const text = core.answer('confidence', s).text;
    assert.match(text, new RegExp(`#${open[0]} .*first: HIGH \\(graded MEDIUM\\), 1 round, 2 cards, 1 miss \\(studio ui\\)$`, 'm'));
    assert.match(text, /^first cards \(2 PRs, open and merged in 2 days\): 1 VERY HIGH · 1 HIGH · 0 MEDIUM · 0 LOW; raise rounds 1; misses 1 \(studio ui 1\)/m);
    assert.doesNotMatch(core.answer(`confidence #${open[0]}`, s).text, /^first cards/m, 'a named PR gets no tally');
    delete s.mergedHistory;
    assert.match(core.answer('confidence', s).text, /^first cards \(1 PR, open only\)/m, 'unread merged PRs: the tally says so');
  });
  test('a card that names an older head reads stale', () => {
    assert.match(core.answer('confidence #3701', snap()).text, /card: stale \(head cccc222\)/);
  });
});

describe('/progress reads task tags from live sessions, every owner shown (owner, 2026-12-19)', () => {
  const text = (s) => core.progress(s).text;

  test('one saved list_sessions page is all it needs, and it reads only the row fields it names', () => {
    // test/fixtures/cc-query/list-sessions-page.json is a list_sessions page as the tool returns it (trimmed).
    const page = JSON.parse(fs.readFileSync(path.join(FIX, 'list-sessions-page.json'), 'utf8'));
    const read = new Set();
    const watch = (row) => new Proxy(row, { get: (o, k) => { if (typeof k === 'string') read.add(k); return o[k]; } });
    const out = text({ now: '2026-12-19T01:00:00Z', sessions: page.data.map(watch) });
    assert.equal(out, [
      'cabina-core            ▓▓▓▓▓▓░░░░ 3/5 tasks · next: open the PR and drive CI green',
      '  🟠 2 owners · planned',
      '  · 🧊 Cabina · progress owners · 3/5 tasks',
      '  · 🧊 Cabina core K4 · role cards + drift gate · no task tag',
      'motion-contract        no task tag · next: approve or change the leaner plan (2 PRs, 4 agents)',
      '  · 🎞️ Motion contract',
      'storage-vault          ▓▓▓░░░░░░░ 1/4 tasks · next: starting grader for #4361',
      '  · 🗄️ Storage F2 · vault hash lag',
      'no line tag (1)',
      '  · Red: perf-nightly engine bench past 45 min · flaky desk · no task tag',
    ].join('\n'));
    assert.deepEqual([...read].filter((k) => k !== 'id').sort(), ['post_turn_summary', 'session_status', 'status_bucket', 'tags', 'task_summary', 'title']);
  });

  const loose = (id, title, tags = [], status = 'SESSION_STATUS_RUNNING') => ({ id, title, tags, session_status: status });

  test('a line sums its owners\' task:<done>/<total> tags and shows the next task from task-next:', () => {
    assert.match(text(snap()), /^renames {16}▓{6}░{4} 3\/5 tasks · next: grade the card$/m);
  });

  test('two live sessions on one line with no plan tag are 🟠, each named with its own count', () => {
    assert.match(text(snap()), /^ {2}🟠 2 owners, no plan\n {2}· ✏️ Renames · Q5 · 3\/5 tasks\n {2}· ✏️ Renames · Q4 · no task tag$/m);
  });

  test('a planned line with two owners is still 🟠, marked planned', () => {
    const s = snap();
    for (const x of s.sessions) if (x.id === 'session_W2') x.tags = [...x.tags, 'plan:pr-3650'];
    assert.match(text(s), /^ {2}🟠 2 owners · planned\n {2}· ✏️ Renames · Q5 · 3\/5 tasks\n {2}· ✏️ Renames · Q4 · no task tag$/m);
  });

  test('a desk tagged with a line never counts as one of its owners', () => {
    const s = snap();
    s.sessions.push(loose('session_D2', '✏️ Renames Desk', ['desk:workflow', 'line:conflicts'], 'SESSION_STATUS_IDLE'));
    assert.match(text(s), /^conflicts .*\n {2}· 🔁 Workflow · Conflicts\nrenames/m);
  });

  test('the cold-start budget line shows the command center cap as 2+3', () => {
    assert.match(core.boot({ ...snap(), budget: undefined }), /^BUDGETS today: command center \d+\/2\+3/m);
  });

  test('two task: tags on one session say they conflict instead of picking one', () => {
    const s = snap();
    for (const x of s.sessions) if (x.id === 'session_W1') x.tags = [...x.tags, 'task:0/3'];
    assert.match(text(s), /^conflicts {14}task tags conflict · next: /m);
  });

  test('with no task-next or summary, the next step falls back to the row\'s recent_action', () => {
    const s = { now: snap().now, sessions: [{ id: 'x', title: '🎯 Right first time', tags: ['line:rft'], session_status: 'SESSION_STATUS_IDLE', post_turn_summary: { recent_action: 'proposes a table' } }] };
    assert.match(text(s), /^rft .*next: proposes a table$/m);
  });

  test('a working owner\'s step beats an idle owner\'s stale task-next:, and a long step is clipped to 60', () => {
    const row = (id, tags, status, extra = {}) => ({ id, title: id, tags: ['line:l', 'plan:pr-1', ...tags], session_status: status, ...extra });
    const s = { now: snap().now, sessions: [row('idle', ['task-next:old'], 'SESSION_STATUS_IDLE'), row('busy', [], 'SESSION_STATUS_RUNNING', { post_turn_summary: { status_detail: 'now' } })] };
    assert.match(text(s), /^l .*next: now$/m);
    s.sessions[1].post_turn_summary.status_detail = 'x '.repeat(80);
    assert.ok(text(s).split('\n')[0].split('next: ')[1].length <= 60);
  });

  test('a line whose sessions carry no task tag says so plainly', () => {
    const s = snap();
    for (const x of s.sessions) x.tags = x.tags.filter((t) => !t.startsWith('task'));
    assert.match(text(s), /^renames {16}no task tag · next: /m);
  });

  test('it never reads PR states or plan inputs: the same sessions print the same rows without them', () => {
    const bare = { now: snap().now, sessions: snap().sessions };
    assert.equal(text(bare), text(snap()));
  });

  test('each live session with no line tag gets its own row; desks, the command center and archived sessions do not', () => {
    const s = snap();
    s.sessions.push(loose('session_L1', '🔗 Link colors', ['task:2/3', 'task-next:island links']));
    s.sessions.push(loose('session_L2', 'Red: perf-nightly bench', ['origin:desk-flaky']));
    s.sessions.push(loose('session_GONE', '🧹 Gone', [], 'SESSION_STATUS_ARCHIVED'));
    assert.match(text(s), /^no line tag \(2\)\n {2}· 🔗 Link colors · 2\/3 tasks · next: island links\n {2}· Red: perf-nightly bench · flaky desk · no task tag$/m);
    assert.doesNotMatch(text(s), /Workflow Desk|Command Center|Gone/);
  });
});
