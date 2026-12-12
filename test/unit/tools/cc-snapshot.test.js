/**
 * Unit: tools/cc-snapshot.mjs, the command center's snapshot builder (#4058, PR 2). It must refuse,
 * naming the call that fills each gap, whenever a part of the snapshot is missing: a session page
 * (has_more still true), the scheduled tasks, the ❓ asks, or the summary of a live session that is
 * not working. The shapes are the session tools' own (raw `{ccr: …}` or unwrapped), as the live run
 * of 2026-12-12 returned them. Pure: no files, no clock.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
let buildSnapshot;
before(async () => {
  ({ buildSnapshot } = await import(path.join(ROOT, 'tools', 'cc-snapshot.mjs')));
});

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
    assert.deepEqual(r.missing, ['summaries.json: get_session(session_REVIEW) (REVIEW: SESSION_STATUS_BUCKET_REVIEW_READY, no summary on its row)']);
    // get_session fills it, and its newer status wins (live: a review-ready row had been archived since).
    f['summaries.json'] = [{ ccr: { id: 'session_REVIEW', session_status: 'SESSION_STATUS_ARCHIVED', status_bucket: 'SESSION_STATUS_BUCKET_COMPLETED', post_turn_summary: { status_category: 'completed' } } }];
    const ok = buildSnapshot(f, { now: NOW });
    assert.deepEqual(ok.missing, []);
    const s = ok.snapshot.sessions.find((x) => x.id === 'session_REVIEW');
    assert.equal(s.session_status, 'SESSION_STATUS_ARCHIVED');
    assert.deepEqual(s.post_turn_summary, { status_category: 'completed' });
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
    f['sessions-10.json'] = f['sessions-2.json'];
    f['sessions-2.json'] = { data: [row('W1', 'WORKING')], has_more: true };
    const { snapshot, missing } = buildSnapshot(f, { now: NOW });
    assert.deepEqual(missing, []);
    assert.equal(snapshot.sessions.filter((s) => s.id === 'session_W1').length, 1);
  });

  test('the snapshot it builds boots with nothing marked not read', async () => {
    const { boot } = await import(path.join(ROOT, 'tools', 'cc-query-core.mjs'));
    const { snapshot } = buildSnapshot(whole(), { now: NOW, me: 'session_CC' });
    const text = boot({ ...snapshot, prs: {} });
    assert.doesNotMatch(text, /not read/);
    assert.match(text, /^ {2}DESK: close #3523$/m);
    assert.match(text, /^ROLE yours$/m);
  });
});
