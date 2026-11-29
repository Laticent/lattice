// The desk registry (engineering/fleet/desks.json) is the one place a desk's lane,
// emoji, title and skill are defined. These tests keep every other place that names a
// desk in step with it: the desk skills, the §Desks table in engineering/workflow.md,
// /fleet's argument list and the fleet card. Contract: engineering/workflow.md §Desks.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateRegistry, loadDesks, deskName } = require('../../../tools/fleet-meta');
const { renderCard } = require('../../../tools/agent-card');

const ROOT = path.join(__dirname, '..', '..', '..');
const SKILLS = path.join(ROOT, '.claude', 'skills');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const desks = loadDesks();
const standing = desks.filter((d) => d.kind === 'standing');

test('the registry is valid: every lane, emoji, title and skill is used once', () => {
  assert.ok(desks.length >= 23, `only ${desks.length} desks`);
  for (const key of ['lane', 'emoji', 'title']) {
    const values = desks.map((d) => d[key]);
    assert.equal(new Set(values).size, values.length, `a ${key} repeats`);
  }
  for (const d of desks) {
    assert.equal(d.tag, `desk:${d.lane}`);
    assert.equal(d.origin, `origin:desk-${d.lane}`);
  }
});

test('the registry refuses a repeated emoji, a skill that does not match its lane and an unknown field', () => {
  const ok = { lane: 'a', emoji: '🅰️', title: 'A', kind: 'standing', skill: 'desk-a' };
  assert.doesNotThrow(() => validateRegistry({ desks: [ok] }));
  assert.throws(() => validateRegistry({ desks: [ok, { ...ok, lane: 'b', title: 'B', skill: 'desk-b' }] }), /emoji "🅰️" is already used by a/);
  assert.throws(() => validateRegistry({ desks: [{ ...ok, skill: 'desk-z' }] }), /runs the skill desk-a/);
  assert.throws(() => validateRegistry({ desks: [{ ...ok, kind: 'line' }] }), /a line desk has no skill/);
  assert.throws(() => validateRegistry({ desks: [{ ...ok, owns: 'x' }] }), /unknown field\(s\) owns/);
  assert.throws(() => validateRegistry({ desks: [] }), /non-empty/);
});

test('every desk skill has a registry entry, and every standing desk has a skill', () => {
  const dirs = fs.readdirSync(SKILLS).filter((n) => n.startsWith('desk-')).sort();
  assert.deepEqual(dirs, standing.map((d) => d.skill).sort());
});

test('each desk skill wears its registry emoji and title, and tags its session with its lane', () => {
  for (const d of standing) {
    const text = read('.claude', 'skills', d.skill, 'SKILL.md');
    assert.match(text, new RegExp(`^name: ${d.skill}$`, 'm'), `${d.skill}: name`);
    assert.ok(text.includes(`Run the ${d.emoji} `), `${d.skill}: its description must open "Run the ${d.emoji} …"`);
    assert.ok(text.includes(`\n# ${deskName(d)}\n`), `${d.skill}: its heading must read "# ${deskName(d)}"`);
    assert.ok(text.includes(`\`${d.tag}\``), `${d.skill}: must tag its session \`${d.tag}\``);
  }
});

test('the §Desks table in workflow.md lists every standing desk with its registry emoji, title and skill', () => {
  const doc = read('engineering', 'workflow.md');
  const rows = [...doc.matchAll(/^\| (\S+) ([^|]+?) \| `\/(desk-[a-z0-9-]+)` \|/gmu)].map((m) => ({ emoji: m[1], title: m[2], skill: m[3] }));
  assert.deepEqual(
    rows.map((r) => r.skill).sort(),
    standing.map((d) => d.skill).sort(),
  );
  for (const r of rows) {
    const d = standing.find((k) => k.skill === r.skill);
    assert.equal(`${r.emoji} ${r.title}`, `${d.emoji} ${d.title}`, `${r.skill}'s row`);
  }
});

test('/fleet desk <lane> offers exactly the standing desks', () => {
  const skill = read('.claude', 'skills', 'fleet', 'SKILL.md');
  const row = skill.split('\n').find((l) => l.startsWith('| `/fleet desk <lane>` |'));
  assert.ok(row, 'the /fleet desk row is missing');
  const lanes = [...row.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
  assert.deepEqual(lanes.sort(), standing.map((d) => d.lane).sort());
});

test('a fleet item names its desk by lane, and the card refuses a lane the registry lacks', () => {
  const board = (item) => ({ card: 'fleet', as_of: 'Sun 29 Nov 13:00 UTC', items: [{ level: 'moving', state: 'working', ...item }] });
  const r = renderCard(board({ desk: 'release' }), { desks });
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.ok(r.lines.some((l) => l.includes('🟢 🚢 Release desk')), r.lines.join('\n'));
  const titled = renderCard(board({ desk: 'segno', title: 'P4 inline pass' }), { desks });
  assert.ok(titled.lines.some((l) => l.includes('🔤 Segno desk · P4 inline pass')), titled.lines.join('\n'));
  assert.match(renderCard(board({ desk: 'nope' }), { desks }).errors.join(''), /"nope" is not a lane/);
  assert.match(renderCard(board({ desk: 'release', title: '🚢 Release' }), { desks }).errors.join(''), /drop the leading 🚢/);
  assert.match(renderCard(board({}), { desks }).errors.join(''), /needs a title, or a desk lane/);
  assert.match(renderCard(board({ desk: 'release' })).errors.join(''), /no desk registry was passed in/);
});

// ── The tag scheme ──────────────────────────────────────────────────────────────

const { parseTags, ledgerFromTags, checkFleet, sessionRows } = require('../../../tools/fleet-meta');

test('parseTags reads the role, PR, plan and ledger tags, and names each one that does not parse', () => {
  const t = parseTags(['desk:segno', 'origin:desk-segno', 'line:segno-p4', 'pr:3650', 'plan:pr-3601', 'item:docs:working', 'item:P4:pr-3650:blocking', 'ui:pinned']);
  assert.equal(t.desk, 'segno');
  assert.equal(t.deskWorker, true);
  assert.equal(t.line, 'segno-p4');
  assert.deepEqual(t.prs, [3650]);
  assert.deepEqual(t.plan, { tag: 'plan:pr-3601', kind: 'pr', n: 3601 });
  assert.deepEqual(t.items, [{ id: 'docs', stage: 'working' }, { id: 'P4', pr: 3650, blocking: true }]);
  assert.equal(t.hasRole, true);
  assert.deepEqual(t.errors, []);
  const bad = parseTags(['pr:abc', 'item:x:merged', 'item:y:working:dropped', 'item:x:working', 'item:x:not-started', 'desk:a', 'desk:b', 'plan:3601']);
  assert.equal(bad.errors.length, 6, bad.errors.join('\n'));
  assert.equal(parseTags(['origin:command-center', 'ui:pinned']).hasRole, false);
  assert.equal(parseTags(['desk:merge', 'origin:command-center']).deskWorker, false, 'a desk the command center started is the desk itself');
});

test('ledgerFromTags takes a PR item\'s title and stage from GitHub, and refuses a PR it was not given', () => {
  const tags = ['item:a:pr-1', 'item:b:pr-2:dropped', 'item:c:not-started:blocking'];
  const prs = { 1: { title: 'one', stage: 'merged', merged: '2026-11-28' }, 2: { title: 'two', stage: 'closed' } };
  assert.deepEqual(ledgerFromTags(tags, prs), {
    errors: [],
    items: [
      { id: 'a', title: 'one', pr: 1, stage: 'merged', merged: '2026-11-28' },
      { id: 'b', title: 'two', pr: 2, stage: 'closed', dropped: 'dropped by the desk' },
      { id: 'c', title: 'c', stage: 'not-started', blocking: true },
    ],
  });
  assert.match(ledgerFromTags(tags, { 1: prs[1] }).errors.join(''), /#2 has no entry under prs/);
});

const row = (id, tags, status = 'SESSION_STATUS_RUNNING') => ({ id, tags, session_status: status, status_bucket: status.includes('RUNNING') ? 'SESSION_STATUS_BUCKET_WORKING' : 'SESSION_STATUS_BUCKET_COMPLETED' });

test('checkFleet finds untagged sessions, unknown lanes, a second command center or desk, and a line over 2 at once', () => {
  assert.deepEqual(checkFleet([row('s1', ['command-center']), row('s2', ['desk:flaky']), row('s3', ['line:x'])]), []);
  const findings = checkFleet([
    row('s1', ['command-center']),
    row('s2', ['command-center']),
    row('s3', ['desk:flaky']),
    row('s4', ['desk:flaky', 'origin:command-center']),
    row('s5', ['desk:flaky', 'origin:desk-flaky']),
    row('s6', ['origin:desk-flaky']),
    row('s7', ['desk:nope']),
    row('s8', ['line:x']),
    row('s9', ['line:x']),
    row('s10', ['line:x']),
    row('s11', ['line:x'], 'SESSION_STATUS_IDLE'),
    row('s12', [], 'SESSION_STATUS_ARCHIVED'),
  ]);
  assert.deepEqual(findings, [
    's6 has no role tag (command-center, desk:<lane> or line:<slug>)',
    's7 desk:nope is not a lane in engineering/fleet/desks.json',
    '2 live sessions hold command-center: s1, s2; the owner picks one',
    '2 live desk:flaky desks: s3, s4; at most one desk per lane',
    'line:x has 3 sessions working at once (s8, s9, s10); at most 2',
    'line:x has 4 session(s) and 0 PR(s) but no plan:pr-<N> or plan:issue-<N> tag; it needs an approved 🗺️ plan',
  ]);
});

test('sessionRows reads a saved list_sessions page, bare or wrapped in the untrusted-data note', () => {
  const rows = [row('s1', ['command-center'])];
  assert.deepEqual(sessionRows(JSON.stringify({ ccr: { data: rows } })), rows);
  assert.deepEqual(sessionRows(`<other-session nonce="n" untrusted="true">\nnote (JSON):\n    ${JSON.stringify({ ccr: { data: rows } })}\n</other-session nonce="n">`), rows);
  assert.deepEqual(sessionRows(JSON.stringify(rows)), rows);
  assert.throws(() => sessionRows('no json here'), /no JSON found/);
});

test('checkFleet holds a line of 2+ sessions or 3+ PRs to an approved plan, archived sessions included', () => {
  const one = [row('a', ['line:solo', 'pr:1']), row('b', ['desk:flaky', 'pr:2'])];
  assert.deepEqual(checkFleet(one), [], 'one session and two PRs need no plan');
  const two = [row('a', ['line:x']), row('b', ['line:x'], 'SESSION_STATUS_ARCHIVED')];
  assert.deepEqual(checkFleet(two), ['line:x has 2 session(s) and 0 PR(s) but no plan:pr-<N> or plan:issue-<N> tag; it needs an approved 🗺️ plan']);
  const prs = [row('a', ['line:y', 'pr:1', 'pr:2', 'pr:3'])];
  assert.match(checkFleet(prs).join(''), /line:y has 1 session\(s\) and 3 PR\(s\)/);
  const planned = [row('a', ['line:x', 'plan:pr-9']), row('b', ['line:x'])];
  assert.deepEqual(checkFleet(planned), [], 'one plan tag on the line covers it');
});
