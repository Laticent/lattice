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

/** A fake GitHub: issues with labels, the label list, and every call made. `fail` names a call that throws. */
function fakeGitHub({ issues = [], labelExists = true, fail = '' } = {}) {
  const state = { issues: issues.map((i) => ({ ...i, labels: [...(i.labels || [])] })), labelExists, calls: [] };
  const api = (method, p, fields = []) => {
    state.calls.push(`${method} ${p}`);
    if (fail && `${method} ${p}`.includes(fail)) throw new Error(`gh api ${method} ${p} failed: HTTP 502`);
    const open = state.issues.filter((i) => i.state === 'open');
    if (method === 'GET' && p.includes('labels=merge%3Astop')) {
      const pool = p.includes('state=all') ? state.issues : open;
      return pool.filter((i) => i.labels.includes('merge:stop')).map(({ number, pull_request }) => ({ number, pull_request }));
    }
    if (method === 'GET' && p.includes('/issues?state=open')) return open;
    if (method === 'POST' && p.endsWith('/labels') && !p.includes('/issues/')) {
      if (state.labelExists) throw new Error('gh api POST labels failed: HTTP 422 already_exists');
      state.labelExists = true;
      return {};
    }
    if (method === 'POST' && p.endsWith('/issues')) {
      const n = 100 + state.issues.length;
      state.issues.push({ number: n, state: 'open', title: fields.find((f) => f.startsWith('title='))?.slice(6), labels: [] });
      return { number: n };
    }
    const add = /issues\/(\d+)\/labels$/.exec(p);
    if (method === 'POST' && add) {
      state.issues.find((i) => i.number === Number(add[1])).labels.push('merge:stop');
      return {};
    }
    const del = /issues\/(\d+)\/labels\/merge%3Astop$/.exec(p);
    if (method === 'DELETE' && del) {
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

test('stop makes the "Merge brake" issue and the label when missing, and status then reads ON', () => {
  const gh = fakeGitHub({ labelExists: false });
  assert.equal(go('status', gh).code, 0, 'failing arm: OFF before the stop');
  const s = go('stop', gh);
  assert.equal(s.code, 0, s.text);
  assert.match(s.text, /merge brake: ON \(#100\)/);
  assert.equal(gh.state.issues[0].title, 'Merge brake');
  const st = go('status', gh);
  assert.equal(st.code, 1);
  assert.match(st.text, /ON \(#100\)/);
});

test('stop reuses an open "Merge brake" issue and an existing label; a second stop changes nothing', () => {
  const gh = fakeGitHub({ issues: [{ number: 7, state: 'open', title: 'Merge brake' }] });
  assert.equal(go('stop', gh).code, 0);
  assert.deepEqual(gh.state.issues.map((i) => i.number), [7], 'no new issue');
  const again = go('stop', gh);
  assert.match(again.text, /already ON \(#7\)/);
});

test('go takes the label off every open issue that has it, and status reads OFF', () => {
  const gh = fakeGitHub({ issues: [{ number: 7, state: 'open', title: 'Merge brake', labels: ['merge:stop'] }, { number: 9, state: 'open', title: 'other', labels: ['merge:stop'] }] });
  assert.equal(go('status', gh).code, 1, 'failing arm: ON before go');
  const r = go('go', gh);
  assert.equal(r.code, 0, r.text);
  assert.equal(go('status', gh).code, 0);
});

test('a pull request carrying the label is not the brake (the issues list also returns PRs)', () => {
  const gh = fakeGitHub({ issues: [{ number: 5, state: 'open', title: 'a PR', labels: ['merge:stop'], pull_request: {} }] });
  assert.equal(go('status', gh).code, 0);
});

test('a GitHub read that fails is exit 3, never a quiet OFF; a bad verb is exit 2', () => {
  const gh = fakeGitHub({ fail: 'labels=merge%3Astop' });
  const r = go('status', gh);
  assert.equal(r.code, 3);
  assert.match(r.text, /HTTP 502/);
  assert.equal(go('stop', fakeGitHub({ fail: 'POST repos/Laticent/lattice/issues' })).code, 3);
  assert.equal(go('resume', fakeGitHub()).code, 2);
});

test('go runs only for the merge gate (its variable set), and a closed issue still holds the brake', () => {
  const gh = fakeGitHub({ issues: [{ number: 7, state: 'closed', title: 'Merge brake', labels: ['merge:stop'] }] });
  assert.equal(go('status', gh).code, 1, 'closing the issue does not lift it');
  const self = go('go', gh, {});
  assert.equal(self.code, 2, 'failing arm: a session running go itself is refused');
  assert.match(self.text, /only the merge gate runs go/);
  assert.equal(go('status', gh).code, 1, 'and the brake stays on');
  assert.equal(go('go', gh).code, 0);
  assert.equal(go('status', gh).code, 0);
});
