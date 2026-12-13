/**
 * Unit: tools/cc-snapshot.mjs, the command center's snapshot builder (#4058, PR 2). It must refuse,
 * naming the call that fills each gap, whenever a part of the snapshot is missing: a session page
 * (has_more still true), the scheduled tasks, the ❓ asks, or the summary of a live session that is
 * not working. The shapes are the session tools' own (raw `{ccr: …}` or unwrapped), as the live run
 * of 2026-12-12 returned them. Pure: no files, no clock.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
let buildSnapshot;
let staleInputs;
let main;
let parseDigest;
before(async () => {
  ({ buildSnapshot, staleInputs, main, parseDigest } = await import(path.join(ROOT, 'tools', 'cc-snapshot.mjs')));
});

/** A digest in the role card's format; the asks are the command center's real open list of 2026-12-12. */
const DIGEST = [
  '## sessions pages=2 has_more=false rows=3',
  'session_CC|🛰️ Command Center|command-center|RUNNING|WORKING|2026-12-11|',
  'session_DESK|🧹 Stale Desk|desk:stale origin:command-center|IDLE|BLOCKED|2026-12-11|close #3523 and send the devices desk a line',
  'session_DEPS|📦 Deps + Nightly Desk|desk:deps-nightly|IDLE|REVIEW_READY|2026-12-11|?',
  '## triggers has_more=false rows=1',
  'Command center check-in + auto-archive|session_CC|2026-12-12T12:09:00Z',
  '## asks rows=9',
  'flake +1',
  'lente 15',
  'the cc repo question',
  '5B (the 2950-p3 bar)',
  'backlog epics yes/no',
  'export fix now/later (thumbnails)',
  'studio-ia plan approve',
  'the #4013 publish call',
  '@dependabot recreate #1478',
  '## summaries rows=1',
  'session_DEPS|IDLE|REVIEW_READY|',
].join('\n');

const row = (id, bucket, extra = {}) => ({ id: `session_${id}`, title: id, session_status: 'SESSION_STATUS_IDLE', status_bucket: `SESSION_STATUS_BUCKET_${bucket}`, tags: [], ...extra });
const whole = () => ({
  'sessions-1.json': { ccr: { data: [row('CC', 'WORKING', { tags: ['command-center'] }), row('DESK', 'BLOCKED', { post_turn_summary: { needs_action: 'close #3523' } })], has_more: true } },
  'sessions-2.json': { data: [row('W1', 'WORKING'), row('OLD', 'COMPLETED', { session_status: 'SESSION_STATUS_ARCHIVED' })], has_more: false },
  'triggers.json': { data: [{ name: 'Command center check-in', enabled: true, persistent_session_id: 'session_CC' }], has_more: false },
  'asks.json': [],
});
const NOW = '2026-12-12T05:50:00Z';

describe('cc-snapshot', () => {
  test('a whole set builds the snapshot cc:boot reads', () => {
    const { snapshot, missing } = buildSnapshot(whole(), { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.now, NOW);
    assert.equal(snapshot.me, 'session_CC');
    assert.deepEqual(snapshot.sessions.map((s) => s.id), ['session_CC', 'session_DESK', 'session_W1', 'session_OLD']);
    assert.equal(snapshot.triggers.length, 1);
    assert.deepEqual(snapshot.asks, []);
  });

  test('each missing part is refused, alone, with the call that fills it', () => {
    const without = (mutate) => {
      const f = whole();
      mutate(f);
      const r = buildSnapshot(f, { now: NOW });
      assert.equal(r.snapshot, null);
      return r.missing;
    };
    assert.match(without((f) => delete f['sessions-2.json']).join(), /sessions-2\.json: list_sessions\(mine: true, limit: 100, after_id/);
    assert.match(without((f) => delete f['triggers.json']).join(), /triggers\.json: list_triggers/);
    assert.match(without((f) => (f['triggers.json'].has_more = true)).join(), /has_more: true: page list_triggers/);
    assert.match(without((f) => delete f['asks.json']).join(), /asks\.json: the ❓ items/);
    assert.match(without((f) => (f['sessions-1.json'] = { nope: 1 })).join(), /sessions-1\.json: not a list_sessions result/);
    assert.match(without((f) => (f['sessions-1.json'].ccr.has_more = false)).join(), /says has_more: false, but a later page follows/);
    assert.match(without((f) => {
      for (const k of Object.keys(f)) delete f[k];
    }).join(), /sessions-1\.json: list_sessions/);
  });

  test('a live session that is not working and has no summary needs get_session; a working or archived one does not', () => {
    const f = whole();
    f['sessions-2.json'].data.push(row('REVIEW', 'REVIEW_READY'));
    const r = buildSnapshot(f, { now: NOW });
    assert.equal(r.missing.length, 1);
    assert.match(r.missing[0], /get_session\(session_REVIEW\) \(REVIEW: SESSION_STATUS_BUCKET_REVIEW_READY, no summary on its row\)$/);
    // get_session fills it, and its newer status wins (live: a review-ready row had been archived since).
    f['summaries.json'] = [{ ccr: { id: 'session_REVIEW', session_status: 'SESSION_STATUS_ARCHIVED', status_bucket: 'SESSION_STATUS_BUCKET_COMPLETED', post_turn_summary: { status_category: 'completed' } } }];
    const ok = buildSnapshot(f, { now: NOW });
    assert.deepEqual(ok.missing, []);
    const s = ok.snapshot.sessions.find((x) => x.id === 'session_REVIEW');
    assert.equal(s.session_status, 'SESSION_STATUS_ARCHIVED', 'the newer read wins; an archived session needs no summary');
  });

  test('a session read with get_session and holding no summary counts as read', () => {
    const f = whole();
    f['sessions-2.json'].data.push(row('QUIET', 'REVIEW_READY'));
    f['summaries.json'] = { id: 'session_QUIET', session_status: 'SESSION_STATUS_IDLE' };
    const { snapshot, missing } = buildSnapshot(f, { now: NOW });
    assert.deepEqual(missing, []);
    assert.deepEqual(snapshot.sessions.find((x) => x.id === 'session_QUIET').post_turn_summary, {});
  });

  test('pages are read in number order and a row on two pages is kept once', () => {
    const f = whole();
    f['sessions-3.json'] = f['sessions-2.json'];
    f['sessions-2.json'] = { data: [row('W1', 'WORKING')], has_more: true };
    const { snapshot, missing } = buildSnapshot(f, { now: NOW });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.sessions.filter((s) => s.id === 'session_W1').length, 1);
  });

  test('checker findings: a BLOCKED row read with no summary stays an owner question', async () => {
    const { boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const f = whole();
    f['sessions-2.json'].data.push(row('STUCK', 'BLOCKED'));
    f['summaries-1.json'] = { ccr: { id: 'session_STUCK', session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_BLOCKED' } };
    const { snapshot, missing } = buildSnapshot(f, { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    const text = boot({ ...snapshot, prs: {} });
    assert.match(text, /^ {2}STUCK: blocked, and its get_session holds no summary: ask it/m);
    // And a BLOCKED row whose own summary has only status_detail is an owner question too.
    const g = whole();
    g['sessions-2.json'].data.push(row('WAIT', 'BLOCKED', { post_turn_summary: { status_detail: 'waiting on owner decision' } }));
    assert.match(boot({ ...buildSnapshot(g, { now: NOW }).snapshot, prs: {} }), /^ {2}WAIT: waiting on owner decision$/m);
  });

  test('checker findings: has_more must be there, true or false, on every page and on the triggers', () => {
    const f = whole();
    delete f['sessions-2.json'].has_more;
    assert.match(buildSnapshot(f, { now: NOW }).missing.join(), /sessions-2\.json: no has_more field/);
    const g = whole();
    delete g['triggers.json'].has_more;
    assert.match(buildSnapshot(g, { now: NOW }).missing.join(), /triggers\.json: no has_more field/);
  });

  test('checker findings: page numbers run 1..N, and the next-page hint never names a saved page', () => {
    const f = whole();
    f['sessions-3.json'] = f['sessions-2.json'];
    delete f['sessions-2.json'];
    assert.match(buildSnapshot(f, { now: NOW }).missing.join(), /sessions-2\.json: a page is missing before sessions-3\.json/);
    f['sessions-2.json'] = { data: [], has_more: true };
    f['sessions-3.json'] = { data: [], has_more: true };
    assert.match(buildSnapshot(f, { now: NOW }).missing.join(), /sessions-4\.json: list_sessions/);
  });

  test('checker findings: the input is not changed', () => {
    const f = whole();
    f['sessions-2.json'].data.push(row('REVIEW', 'REVIEW_READY'));
    f['summaries.json'] = [{ id: 'session_REVIEW', session_status: 'SESSION_STATUS_ARCHIVED', post_turn_summary: { status_category: 'completed' } }];
    const before = JSON.stringify(f);
    buildSnapshot(f, { now: NOW });
    assert.equal(JSON.stringify(f), before);
  });

  test('the CLI refuses old inputs and removes an earlier snapshot; it writes on a fresh, whole set', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-snapshot-'));
    const inDir = path.join(dir, 'in');
    const out = path.join(dir, 'snap.json');
    fs.mkdirSync(inDir);
    for (const [n, v] of Object.entries(whole())) fs.writeFileSync(path.join(inDir, n), JSON.stringify(v));
    const errs = [];
    const run = (now) => main(['--in', inDir, '--out', out, '--me', 'session_CC'], { now, err: (m) => errs.push(m) });
    const t0 = fs.statSync(path.join(inDir, 'asks.json')).mtimeMs;
    assert.equal(run(t0 + 60_000), 0);
    assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).sessions.length, 4);
    assert.equal(run(t0 + 31 * 60_000), 2, 'inputs over 30 minutes old');
    assert.equal(fs.existsSync(out), false, 'a refusal leaves no snapshot behind for other words to read');
    assert.match(errs.join('\n'), /asks\.json: saved 31 min ago/);
    assert.equal(main(['--max-age-min'], { err: () => {} }), 64);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('round 2: each missing read is named in a new file after the last saved; a malformed one is named', () => {
    const f = whole();
    f['sessions-2.json'].data.push(row('A', 'REVIEW_READY'), row('B', 'REVIEW_READY'), row('C', 'REVIEW_READY'));
    f['summaries-2.json'] = { ccr: { id: 'session_A', post_turn_summary: { status_detail: 'x' } } };
    const m = buildSnapshot(f, { now: NOW }).missing;
    assert.deepEqual(m.map((x) => x.split(':')[0]), ['summaries-3.json', 'summaries-4.json'], 'B and C each get a new file; summaries-2.json keeps A');
    f['summaries-3.json'] = { unreadable: 'Unexpected token' };
    assert.match(buildSnapshot(f, { now: NOW }).missing.join(), /summaries-3\.json: not a get_session result \(no id\)/);
  });

  test('the raw envelopes the session tools returned in this session (2026-12-12) parse as they are', () => {
    // list_sessions: {ccr: {data, has_more, first_id, last_id}}; list_triggers: {data, has_more} with no ccr;
    // get_session: {ccr: {id, …, post_turn_summary, external_metadata: {post_turn_summary}}}. Rows trimmed to the fields read.
    const f = {
      'sessions-1.json': { ccr: { data: [row('CC', 'WORKING', { tags: ['command-center'] }), row('DEPS', 'REVIEW_READY')], has_more: false, first_id: 'session_CC', last_id: 'session_DEPS' } },
      'triggers.json': { data: [{ id: 'trig_1', name: 'Command center check-in + auto-archive', enabled: true, persistent_session_id: 'session_CC' }], has_more: false },
      'asks.json': [],
      'summaries-1.json': { ccr: { id: 'session_DEPS', session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_REVIEW_READY', post_turn_summary: { status_category: 'review_ready', status_detail: 'next check 18:00 UTC' }, external_metadata: { post_turn_summary: { needs_action: '', status_category: 'review_ready' } } } },
    };
    const { snapshot, missing } = buildSnapshot(f, { now: NOW });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.sessions.find((s) => s.id === 'session_DEPS').post_turn_summary.status_category, 'review_ready');
  });

  test('digest: the role card format builds the same snapshot shape, and boots', async () => {
    const { boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const d = parseDigest(DIGEST);
    assert.deepEqual(d.missing, []);
    const { snapshot, missing } = buildSnapshot(d.files, { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.asks.length, 9);
    const desk = snapshot.sessions.find((s) => s.id === 'session_DESK');
    assert.equal(desk.status_bucket, 'SESSION_STATUS_BUCKET_BLOCKED');
    assert.deepEqual(desk.post_turn_summary, { needs_action: 'close #3523 and send the devices desk a line' });
    const text = boot({ ...snapshot, prs: {} });
    assert.match(text, /^OWNER QUESTIONS \(10\)$/m, 'the blocked desk plus the nine asks');
    assert.doesNotMatch(text, /not read/);
  });

  test('digest: a dropped or extra line, a missing section, has_more, and a short line are each refused', () => {
    const bad = (from, to) => parseDigest(DIGEST.replace(from, to)).missing.join();
    assert.match(bad('rows=9', 'rows=10'), /"## asks" says rows=10 but has 9 line/);
    assert.match(bad('## summaries rows=1\nsession_DEPS|IDLE|REVIEW_READY|', ''), /no "## summaries" section/);
    assert.match(bad('has_more=false rows=3', 'rows=3'), /"## sessions" must say has_more=false/);
    assert.match(bad('pages=2 ', ''), /must say pages=N/);
    assert.match(bad('## triggers has_more=false', '## triggers'), /"## triggers" must say has_more=false/);
    assert.match(bad('session_DEPS|IDLE|REVIEW_READY|\n', 'session_DEPS|IDLE|\n').concat(bad('|2026-12-11|?', '|2026-12-11')), /line has 6 field\(s\), not 7/);
    assert.match(bad('## asks', 'stray\n## asks'), /a line before|says rows=/);
  });

  test('digest: a section header seen twice is refused, so a page-per-header digest cannot drop rows (checker D1, D4)', () => {
    const twice = DIGEST.replace('## triggers', 'session_W|W||RUNNING|WORKING|2026-12-12|\n## sessions pages=2 has_more=false rows=1\nsession_X|X||RUNNING|WORKING|2026-12-12|\n## triggers');
    assert.match(parseDigest(twice).missing.join(), /"## sessions" appears twice/);
    assert.match(parseDigest(`${DIGEST}\n## asks rows=0`).missing.join(), /"## asks" appears twice/);
  });

  test('digest: a leading byte-order mark is read, not refused', () => {
    assert.deepEqual(parseDigest(`\uFEFF${DIGEST}`).missing, []);
  });

  test('digest: a row marked ? with no summaries line is asked for in the digest', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-digest-'));
    fs.writeFileSync(path.join(dir, 'digest.txt'), DIGEST.replace('## summaries rows=1\nsession_DEPS|IDLE|REVIEW_READY|', '## summaries rows=0'));
    const errs = [];
    const code = main(['--in', dir, '--out', path.join(dir, 'snap.json')], { now: fs.statSync(path.join(dir, 'digest.txt')).mtimeMs, err: (m) => errs.push(m) });
    assert.equal(code, 2);
    assert.match(errs.join('\n'), /digest\.txt: add a "## summaries" line from get_session\(session_DEPS\)/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('staleInputs names each file over the limit', () => {
    assert.deepEqual(staleInputs({ 'a.json': 0, 'b.json': 50 * 60_000 }, 60 * 60_000, 30), ['a.json: saved 60 min ago (over 30); empty cc-in/ and read it again']);
  });

  test('the snapshot it builds boots with nothing marked not read', async () => {
    const { boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const { snapshot } = buildSnapshot(whole(), { now: NOW, me: 'session_CC' });
    const text = boot({ ...snapshot, prs: {} });
    assert.doesNotMatch(text, /not read/);
    assert.match(text, /^ {2}DESK: close #3523$/m);
    assert.match(text, /^ROLE yours$/m);
  });
  // STOP (owner via command center, 2026-12-12): the whole history costs 30-40k tokens a page. Pages
  // run newest-CREATED first, so a long-lived session can sit below an all-archived page: the backstop.
  const archived = (id) => row(id, 'COMPLETED', { session_status: 'SESSION_STATUS_ARCHIVED' });
  const stopped = (extra = {}) => ({
    ...whole(),
    'sessions-2.json': { data: [archived('A1'), archived('A2')], has_more: true },
    ...extra,
  });

  test('stop: a read may end at the first page whose rows are all archived', () => {
    const { snapshot, missing } = buildSnapshot(stopped(), { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.sessions_stop, 'all-archived');
    assert.deepEqual(snapshot.read_below_stop, []);
  });

  test('stop: has_more=false on the last page still builds, and records no stop', () => {
    const { snapshot, missing } = buildSnapshot(whole(), { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.sessions_stop, undefined);
  });

  test('stop: a page with a live row is no stop, and the next page is asked for', () => {
    const files = stopped({ 'sessions-2.json': { data: [archived('A1'), row('LIVE', 'IDLE', { post_turn_summary: {} })], has_more: true } });
    const { snapshot, missing } = buildSnapshot(files, { now: NOW, me: 'session_CC' });
    assert.equal(snapshot, null);
    assert.match(missing.join(), /sessions-3\.json: list_sessions.*session_LIVE on it is live, so it is no stop/);
    // A JSON page cannot claim a stop its own rows disprove.
    files['sessions-2.json'].stop = 'all-archived';
    assert.match(buildSnapshot(files, { now: NOW, me: 'session_CC' }).missing.join(), /session_LIVE on it is live/);
    // An empty page proves nothing either.
    assert.match(buildSnapshot(stopped({ 'sessions-2.json': { data: [], has_more: true } }), { now: NOW, me: 'session_CC' }).missing.join(), /sessions-3\.json/);
  });

  test('stop: a known session on no page read must be read, and a live one below the stop joins the board', () => {
    const files = stopped({ 'triggers.json': { data: [{ name: 'Desk check-in', persistent_session_id: 'session_OLDDESK' }], has_more: false } });
    const first = buildSnapshot(files, { now: NOW, me: 'session_ME' });
    assert.equal(first.snapshot, null, 'fails loudly: never a board without them');
    assert.match(first.missing.join('\n'), /summaries-1\.json: get_session\(session_ME\) \(this session: below the stop/);
    assert.match(first.missing.join('\n'), /summaries-2\.json: get_session\(session_OLDDESK\) \(scheduled task Desk check-in: below the stop/);
    files['summaries-1.json'] = [
      { ccr: { id: 'session_ME', title: 'ME', tags: [], session_status: 'SESSION_STATUS_RUNNING', status_bucket: 'SESSION_STATUS_BUCKET_WORKING' } },
      { id: 'session_OLDDESK', title: '🧹 Stale Desk', tags: ['desk:stale'], session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_BLOCKED', post_turn_summary: { needs_action: 'close #3523' } },
    ];
    const { snapshot, missing } = buildSnapshot(files, { now: NOW, me: 'session_ME' });
    assert.deepEqual(missing, []);
    assert.ok(snapshot.sessions.some((s) => s.id === 'session_OLDDESK' && s.post_turn_summary.needs_action === 'close #3523'));
    assert.deepEqual(snapshot.read_below_stop.sort(), ['session_ME', 'session_OLDDESK']);
    // Read and archived: accounted for, kept off the board.
    files['summaries-1.json'][1].session_status = 'SESSION_STATUS_ARCHIVED';
    const gone = buildSnapshot(files, { now: NOW, me: 'session_ME' }).snapshot;
    assert.ok(!gone.sessions.some((s) => s.id === 'session_OLDDESK'));
  });

  test('stop: cc:boot refuses while an open PR\'s baton holder is on no page read', async () => {
    const { unseenHolders, boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const { snapshot } = buildSnapshot(stopped(), { now: NOW, me: 'session_CC' });
    const prs = { 4084: { state: 'open', holder: { session: 'session_LONGAGO' } }, 4000: { state: 'merged', holder: { session: 'session_X' } }, 4001: { state: 'open', holder: { session: 'session_DESK' } } };
    assert.deepEqual(unseenHolders({ ...snapshot, prs }), [{ pr: 4084, session: 'session_LONGAGO' }]);
    assert.deepEqual(unseenHolders({ ...snapshot, prs, read_below_stop: ['session_LONGAGO'] }), []);
    assert.deepEqual(unseenHolders({ ...snapshot, sessions_stop: undefined, prs }), [], 'a whole read needs no backstop');
    const free = boot({ ...snapshot, sessions: [], prs: {} });
    assert.match(free, /^ROLE free as far as read/m, 'an early stop never claims the role is certainly free');
  });

  test('stop: the digest says stop=all-archived, and a wrong or doubled stop is refused', () => {
    const d = DIGEST.replace('has_more=false rows=3', 'stop=all-archived rows=3');
    const { files, missing } = parseDigest(d);
    assert.deepEqual(missing, []);
    assert.equal(buildSnapshot(files, { now: NOW, me: 'session_CC' }).snapshot.sessions_stop, 'all-archived');
    assert.match(parseDigest(DIGEST.replace('has_more=false rows=3', 'stop=page3 rows=3')).missing.join(), /the only stop is stop=all-archived/);
    assert.match(parseDigest(DIGEST.replace('has_more=false rows=3', 'stop=all-archived has_more=false rows=3')).missing.join(), /both stop= and has_more=/);
  });
  test('stop, cold start round 2: a holder get_session finds gone counts as read and shows as gone; one never read still refuses', async () => {
    const { unseenHolders, boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const d = DIGEST.replace('has_more=false rows=3', 'stop=all-archived rows=3').replace('## summaries rows=1\nsession_DEPS|IDLE|REVIEW_READY|', '## summaries rows=3\nsession_DEPS|IDLE|REVIEW_READY|\nsession_OLD2058|GONE||\nsession_ARCH3856|ARCHIVED|COMPLETED|');
    const { files, missing } = parseDigest(d);
    assert.deepEqual(missing, []);
    const { snapshot } = buildSnapshot(files, { now: NOW, me: 'session_CC' });
    assert.deepEqual(snapshot.gone, ['session_OLD2058']);
    assert.ok(!snapshot.sessions.some((s) => s.id === 'session_OLD2058' || s.id === 'session_ARCH3856'), 'neither joins the board');
    const prs = {
      2058: { state: 'open', title: 'parked until 1.0', holder: { session: 'session_OLD2058' } },
      3856: { state: 'open', title: 'archived holder', holder: { session: 'session_ARCH3856' } },
      4200: { state: 'open', title: 'never read', holder: { session: 'session_NEVER' } },
    };
    assert.deepEqual(unseenHolders({ ...snapshot, prs }), [{ pr: 4200, session: 'session_NEVER' }]);
    delete prs[4200];
    assert.deepEqual(unseenHolders({ ...snapshot, prs }), []);
    assert.match(boot({ ...snapshot, prs }), /^HOLDER GONE \(1\)\n {2}#2058 parked until 1\.0: its session session_OLD2058 is gone; hand it over or close it$/m);
    // A gone read saved as JSON by hand works the same way.
    const json = { ...stopped(), 'summaries-1.json': { id: 'session_X', gone: true } };
    assert.deepEqual(buildSnapshot(json, { now: NOW, me: 'session_CC' }).snapshot.gone, ['session_X']);
  });
  test('stop, checker round 3: a command center below the stop keeps its title and tags, so ROLE sees it', async () => {
    const { boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const base = [
      '## sessions pages=1 stop=all-archived rows=1',
      'session_NEW|new worker||IDLE|IDLE|2026-12-13|',
      '## triggers has_more=false rows=1',
      'Command center check-in|session_OLDCC|2026-12-13T01:00:00Z',
      '## asks rows=0',
      '## summaries rows=2',
      'session_ME|RUNNING|WORKING||me|',
    ].join('\n');
    const withCc = (line) => parseDigest(`${base}\n${line}`).files;
    // No title and tags: refused, never "free".
    const bare = buildSnapshot(withCc('session_OLDCC|IDLE|IDLE|'), { now: NOW, me: 'session_ME' });
    assert.equal(bare.snapshot, null);
    assert.match(bare.missing.join(), /session_OLDCC is live below the stop: its summaries read needs its title and tags/);
    // With them: ROLE names the old command center and boot stays read-only.
    const { snapshot, missing } = buildSnapshot(withCc('session_OLDCC|IDLE|IDLE||🛰️ Command Center|command-center ui:pinned'), { now: NOW, me: 'session_ME' });
    assert.deepEqual(missing, []);
    const text = boot({ ...snapshot, prs: {} });
    assert.match(text, /^ROLE held by 🛰️ Command Center \[session_OLDCC\]/m);
    assert.doesNotMatch(text, /move the command center's scheduled tasks to this session/);
  });

  test('stop, checker round 3: a GONE read of a listed session or of me, or an archived read of me, is refused', () => {
    const files = stopped({ 'summaries-1.json': [{ id: 'session_DESK', gone: true }] });
    assert.match(buildSnapshot(files, { now: NOW, me: 'session_CC' }).missing.join(), /session_DESK: a summaries read says GONE, but a page read listed it/);
    files['summaries-1.json'] = [{ id: 'session_CC', gone: true }];
    assert.match(buildSnapshot(files, { now: NOW, me: 'session_CC' }).missing.join(), /session_CC: a summaries read says GONE, but it is this session/);
    files['summaries-1.json'] = [{ id: 'session_CC', session_status: 'SESSION_STATUS_ARCHIVED' }];
    assert.match(buildSnapshot(files, { now: NOW, me: 'session_CC' }).missing.join(), /says archived, but it is this session/);
  });

  test('stop, checker round 3: a BLOCKED session below the stop with no summary stays an owner question', () => {
    const files = stopped({ 'summaries-1.json': { id: 'session_OLDB', title: 'old desk', tags: [], session_status: 'SESSION_STATUS_IDLE', status_bucket: 'SESSION_STATUS_BUCKET_BLOCKED' } });
    const { snapshot, missing } = buildSnapshot(files, { now: NOW, me: 'session_CC' });
    assert.deepEqual(missing, []);
    assert.match(snapshot.sessions.find((s) => s.id === 'session_OLDB').post_turn_summary.needs_action, /blocked.*ask it what it needs/);
  });
});
