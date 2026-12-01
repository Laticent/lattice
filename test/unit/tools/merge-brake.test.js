/**
 * Unit: the merge brake (tools/merge-brake.mjs), the owner's one switch that holds every merge
 * (D1 A, 2026-12-01). The GitHub calls go to a fake that keeps issues and labels in memory (#32).
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'merge-brake.mjs');
let brake;
before(async () => {
  brake = await import(TOOL);
});

/**
 * A fake GitHub: issues with labels, the label list, and every call made. `fail` names a call that throws.
 * `lag` makes the list-by-label answer stale (it returns what was true before the last label change), as
 * the live test on 2026-12-01 saw; the brake issue read by number is always current.
 */
function fakeGitHub({ issues = [{ number: 3748, state: 'open', title: 'Merge brake' }], labelExists = true, fail = '', lag = false } = {}) {
  const state = { issues: issues.map((i) => ({ ...i, labels: [...(i.labels || [])] })), labelExists, calls: [], stale: null };
  const snapshot = () => state.issues.map((i) => ({ ...i, labels: [...i.labels] }));
  const api = (method, p, fields = []) => {
    state.calls.push(`${method} ${p}`);
    if (fail && `${method} ${p}`.includes(fail)) throw new Error(`gh api ${method} ${p} failed: HTTP 502`);
    const one = /issues\/(\d+)$/.exec(p);
    if (method === 'GET' && one) {
      const i = state.issues.find((x) => x.number === Number(one[1]));
      if (!i) throw new Error(`gh api GET ${p} failed: HTTP 404`);
      return { number: i.number, labels: i.labels.map((name) => ({ name })) };
    }
    if (method === 'GET' && p.includes('labels=merge%3Astop')) {
      const pool = lag && state.stale ? state.stale : state.issues;
      return pool.filter((i) => i.labels.includes('merge:stop')).map(({ number, pull_request }) => ({ number, pull_request }));
    }
    if (method === 'POST' && p.endsWith('/labels') && !p.includes('/issues/')) {
      if (state.labelExists) throw new Error('gh api POST labels failed: HTTP 422 already_exists');
      state.labelExists = true;
      return {};
    }
    const add = /issues\/(\d+)\/labels$/.exec(p);
    if (method === 'POST' && add) {
      state.stale = snapshot();
      state.issues.find((i) => i.number === Number(add[1])).labels.push('merge:stop');
      return {};
    }
    const del = /issues\/(\d+)\/labels\/merge%3Astop$/.exec(p);
    if (method === 'DELETE' && del) {
      state.stale = snapshot();
      const i = state.issues.find((x) => x.number === Number(del[1]));
      i.labels = i.labels.filter((l) => l !== 'merge:stop');
      return {};
    }
    throw new Error(`unexpected ${method} ${p}`);
  };
  return { api, state };
}
const GATE = { LATTICE_BRAKE_FROM_GATE: '1' };
const go = (verb, gh, env = GATE) => {
  const lines = [];
  const code = brake.run(verb, { api: gh.api, env, out: (s) => lines.push(s), err: (s) => lines.push(s) });
  return { code, text: lines.join('\n') };
};

test('stop sets the label on the brake issue (making the label if missing), and status reads ON', () => {
  const gh = fakeGitHub({ labelExists: false });
  assert.equal(go('status', gh).code, 0, 'failing arm: OFF before the stop');
  const s = go('stop', gh);
  assert.equal(s.code, 0, s.text);
  assert.match(s.text, /merge brake: ON \(#3748\)/);
  assert.equal(go('status', gh).code, 1);
  assert.match(go('stop', gh).text, /already ON \(#3748\)/, 'a second stop changes nothing');
});

test('the lag the live test found (2026-12-01): a stale label list never hides a stop or fakes a go', () => {
  const gh = fakeGitHub({ lag: true });
  assert.equal(go('stop', gh).code, 0);
  assert.equal(go('status', gh).code, 1, 'ON at once, though the list still reads no label');
  const g = go('go', gh);
  assert.equal(g.code, 0, `go confirms on the issue itself, though the list still shows the label: ${g.text}`);
  assert.equal(gh.state.issues[0].labels.includes('merge:stop'), false);
});

test('go takes the label off the brake issue and any other issue, and status reads OFF', () => {
  const gh = fakeGitHub({ issues: [{ number: 3748, state: 'open', title: 'Merge brake', labels: ['merge:stop'] }, { number: 9, state: 'open', title: 'other', labels: ['merge:stop'] }] });
  assert.equal(go('status', gh).code, 1, 'failing arm: ON before go');
  const r = go('go', gh);
  assert.equal(r.code, 0, r.text);
  assert.equal(go('status', gh).code, 0);
});

test('a pull request carrying the label is not the brake (the issues list also returns PRs)', () => {
  const gh = fakeGitHub({ issues: [{ number: 3748, state: 'open', title: 'Merge brake' }, { number: 5, state: 'open', title: 'a PR', labels: ['merge:stop'], pull_request: {} }] });
  assert.equal(go('status', gh).code, 0);
});

test('a brake issue that cannot be read (deleted, transferred) or a failed read is exit 3, never a quiet OFF; a bad verb is exit 2', () => {
  const gone = go('status', fakeGitHub({ issues: [] }));
  assert.equal(gone.code, 3);
  assert.match(gone.text, /#3748 could not be read|HTTP 404/);
  const r = go('status', fakeGitHub({ fail: 'labels=merge%3Astop' }));
  assert.equal(r.code, 3);
  assert.match(r.text, /HTTP 502/);
  assert.equal(go('stop', fakeGitHub({ fail: 'POST repos/Laticent/lattice/issues/3748/labels' })).code, 3);
  assert.equal(go('resume', fakeGitHub()).code, 2);
});

test('go runs only for the merge gate (its variable set), and a closed brake issue still holds the brake', () => {
  const gh = fakeGitHub({ issues: [{ number: 3748, state: 'closed', title: 'Merge brake', labels: ['merge:stop'] }] });
  assert.equal(go('status', gh).code, 1, 'closing the issue does not lift it');
  const self = go('go', gh, {});
  assert.equal(self.code, 2, 'failing arm: a session running go itself is refused');
  assert.match(self.text, /only the merge gate runs go/);
  assert.equal(go('status', gh).code, 1, 'and the brake stays on');
  assert.equal(go('go', gh).code, 0);
  assert.equal(go('status', gh).code, 0);
});
