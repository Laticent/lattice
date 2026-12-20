// The desk registry (engineering/fleet/desks.json) is the one place a desk's lane,
// emoji, title and skill are defined. These tests keep every other place that names a
// desk in step with it: the desk skills, the §Desks table in engineering/workflow/fleet.md,
// /fleet's argument list and the fleet card. Contract: engineering/workflow/fleet.md §Desks.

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

test('the §Desks table in workflow/fleet.md lists every standing desk with its registry emoji, title and skill', () => {
  const doc = read('engineering', 'workflow', 'fleet.md');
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
  assert.ok(r.lines.some((l) => l.includes('🟢 🚢 Release Desk')), r.lines.join('\n'));
  const titled = renderCard(board({ desk: 'segno', title: 'P4 inline pass' }), { desks });
  assert.ok(titled.lines.some((l) => l.includes('🔤 Segno Desk · P4 inline pass')), titled.lines.join('\n'));
  assert.match(renderCard(board({ desk: 'nope' }), { desks }).errors.join(''), /"nope" is not a lane/);
  assert.match(renderCard(board({ desk: 'release', title: '🚢 Release' }), { desks }).errors.join(''), /drop the leading 🚢/);
  assert.match(renderCard(board({}), { desks }).errors.join(''), /needs a title, or a desk lane/);
  assert.match(renderCard(board({ desk: 'release' })).errors.join(''), /no desk registry was passed in/);
});

// ── The tag scheme ──────────────────────────────────────────────────────────────

const { parseTags, taskMeter, ledgerFromTags, checkFleet, sessionRows, titleProblems, loadAreas, loadProject, archiveVerdict, isDeskSession } = require('../../../tools/fleet-meta');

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

// A list_sessions row with a title and an area that follow the naming rules, so a test sees only
// the findings it is about.
function conformingTitle(tags) {
  const t = parseTags(tags);
  const d = desks.find((k) => k.lane === t.desk);
  if (t.commandCenter) return '🛰️ Command Center · 2026-11-29';
  if (d && !t.deskWorker) return deskName(d);
  if (d) return `${d.emoji} ${d.title} · Fix One Test`;
  return '🧩 One Task';
}
const row = (id, tags, status = 'SESSION_STATUS_RUNNING', title = conformingTitle(tags)) => ({
  id,
  title,
  tags: tags.some((x) => x.startsWith('area:')) ? tags : [...tags, 'area:fleet'],
  session_status: status,
  status_bucket: status.includes('RUNNING') ? 'SESSION_STATUS_BUCKET_WORKING' : 'SESSION_STATUS_BUCKET_COMPLETED',
});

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

// The owner's naming rules (2026-11-29, in the command center): title case, the lane word on a
// worker, brief enough not to truncate on a phone, and no PR number.
test('titleProblems holds each kind of session to its name, and every other title is refused', () => {
  const merge = desks.find((d) => d.lane === 'merge');
  assert.deepEqual(titleProblems('🚦 Merge Desk', ['desk:merge']), []);
  assert.deepEqual(titleProblems('🚦 Merge · Grade The PRs', ['desk:merge', 'origin:desk-merge']), []);
  assert.deepEqual(titleProblems('🛰️ Command Center · 2026-11-29', ['command-center']), []);
  assert.deepEqual(titleProblems('🧩 Meta Reader Cut', ['line:meta-cut']), []);
  assert.match(titleProblems('🚦 Merge desk', ['desk:merge']).join(''), /a desk is titled "🚦 Merge Desk"/);
  assert.match(titleProblems('🚦 Grade The PRs', ['desk:merge', 'origin:desk-merge']).join(''), /titled "🚦 Merge · <Task>"/);
  assert.match(titleProblems('Command center', ['command-center']).join(''), /Command Center · YYYY-MM-DD/);
  assert.match(titleProblems('Meta reader cut', ['line:meta-cut']).join(''), /opens with its emoji/);
  assert.match(titleProblems('🧩 Fix #3650 now', ['line:x']).join(''), /carries a PR number/);
  assert.match(titleProblems(`🧩 ${'x'.repeat(30)}`, ['line:x']).join(''), /33 columns; keep it to 32/);
  assert.deepEqual(titleProblems(`🧩 ${'x'.repeat(29)}`, ['line:x']), [], '32 columns fits');
  assert.match(titleProblems('', ['line:x']).join(''), /has no title/);
  assert.equal(merge.title, 'Merge');
});

test('every desk title is title case, and the registry refuses one that is not', () => {
  for (const d of desks) assert.match(d.title, /^[A-Z]/, d.lane);
  const one = { lane: 'a', emoji: '🅰️', title: 'Deps + nightly', kind: 'line', skill: null };
  assert.throws(() => validateRegistry({ desks: [one] }), /must be title case/);
  assert.doesNotThrow(() => validateRegistry({ desks: [{ ...one, title: 'Deps + Nightly' }] }));
});

test('checkFleet asks every live session for an area from the registry list', () => {
  const areas = loadAreas();
  assert.ok(areas.includes('fleet') && areas.includes('merge-gate'));
  assert.deepEqual(checkFleet([row('s1', ['line:x', 'area:fleet'])]), []);
  assert.deepEqual(checkFleet([{ ...row('s1', ['line:x']), tags: ['line:x'] }]), ["s1 has no area tag (area:<slug>, from the registry's areas)"]);
  assert.deepEqual(checkFleet([row('s1', ['line:x', 'area:moon'])]), ['s1 area:moon is not in the registry\'s areas']);
  assert.match(checkFleet([row('s1', ['line:x', 'area:fleet', 'area:ci'])]).join(''), /two area tags/);
});

test('the project config gives the repo and each budget metric its keys, with no project constant in the code', () => {
  const p = loadProject();
  assert.match(p.repo, /^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  assert.deepEqual(p.allowances['route-bytes'].keys, Object.keys(require('../../../docs/route-budget.json').routes));
  for (const f of ['tools/agent-card.js', 'tools/fleet-meta.js']) {
    assert.doesNotMatch(read(...f.split('/')), /Laticent|github\.com\/[A-Za-z]/, `${f} names the project`);
  }
});

test("the project config's deadline, when set, is a real date, and a bad one is refused", () => {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const p = loadProject();
  if (p.deadline) assert.ok(Number.isFinite(Date.parse(p.deadline.at)), 'the committed deadline parses');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-'));
  const file = path.join(dir, 'engineering', 'fleet', 'project.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (extra) => fs.writeFileSync(file, JSON.stringify({ repo: 'https://example.org/x', ...extra }));
  try {
    write({});
    assert.equal(loadProject(file).deadline, null, 'no deadline set');
    write({ deadline: { at: '2026-12-04T02:00:00Z', label: 'Friday' } });
    assert.deepEqual(loadProject(file).deadline, { at: '2026-12-04T02:00:00Z', label: 'Friday' });
    write({ deadline: { at: 'friday' } });
    assert.throws(() => loadProject(file), /deadline\.at" must be an ISO date/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The owner's decision (2026-11-29, in the command center): the 🚦 level, an open owner question
// and a blocker are tags, so the board grades a session without reading its PR or transcript.
test('parseTags reads the card, needs and blocked pointers, and refuses a malformed one', () => {
  const t = parseTags(['line:x', 'card:very-high@97d1854', 'needs:owner', 'blocked:sandbox-chrome']);
  assert.deepEqual(t.card, { tag: 'card:very-high@97d1854', level: 'very-high', sha: '97d1854' });
  assert.equal(t.needsOwner, true);
  assert.equal(t.blocked, 'sandbox-chrome');
  assert.deepEqual(t.errors, []);
  const bad = parseTags(['card:VERY HIGH@97d1854', 'card:high@97d18', 'needs:review', 'blocked:', 'card:low@1234567', 'card:high@abcdef0']);
  assert.equal(bad.errors.length, 5, bad.errors.join('\n'));
  assert.equal(parseTags(['line:x']).needsOwner, false);
});

// The owner (2026-11-29, in the command center): a merged session with no work left archives
// itself from free metadata, and nothing missing or dirty ever archives (it fails closed).
test('archiveVerdict archives a session clean on every signal, and keeps it on any missing or dirty one', () => {
  const clean = {
    tags: ['line:x', 'area:fleet', 'pr:3650'],
    session_status: 'SESSION_STATUS_IDLE',
    post_turn_summary: { status_category: 'completed', needs_action: '' },
    external_metadata: { unpushed_work: false, current_branches: { '': 'chore/x' } },
  };
  const facts = { prsDone: true, liveChildren: 0, batonsHeld: 0 };
  assert.deepEqual(archiveVerdict(clean, facts), { archive: true, keep: [] });
  const keeps = (change, f = facts) => archiveVerdict({ ...clean, ...change }, f);
  const meta = (m) => ({ external_metadata: { ...clean.external_metadata, ...m } });
  const cases = [
    [meta({ unpushed_work: true }), /unpushed_work is true/],
    [{ external_metadata: { current_branches: {} } }, /unpushed_work is missing/],
    [{ external_metadata: undefined }, /unpushed_work is missing/],
    [meta({ current_branches: undefined }), /current_branches is missing/],
    [{ session_status: 'SESSION_STATUS_RUNNING' }, /not idle/],
    [{ post_turn_summary: { status_category: 'review_ready' } }, /review_ready, not completed/],
    [{ post_turn_summary: undefined }, /missing, not completed/],
    [{ post_turn_summary: { status_category: 'completed', needs_action: 'answer the card' } }, /needs_action/],
    [{ tags: [...clean.tags, 'needs:owner'] }, /needs:owner/],
    [{ tags: ['desk:merge', 'area:fleet'] }, /it is a desk/],
    [{ tags: ['command-center', 'area:fleet'] }, /command center/],
    [{ tags: [...clean.tags, 'ui:pinned'] }, /pinned/],
    [{ tags: undefined }, /no tags/],
  ];
  for (const [change, why] of cases) {
    const v = keeps(change);
    assert.equal(v.archive, false, JSON.stringify(change));
    assert.match(v.keep.join(' | '), why);
  }
  assert.match(keeps({}, { liveChildren: 0, batonsHeld: 0 }).keep.join(''), /not merged or closed \(or was not read\)/);
  assert.match(keeps({}, { prsDone: true, batonsHeld: 0 }).keep.join(''), /live child session \(or the count was not read\)/);
  assert.equal(keeps({}, { prsDone: true, liveChildren: 1, batonsHeld: 0 }).archive, false);
  // A rotated worker still holding its baton stays, and so does one whose baton was not read (#31 rule 7).
  assert.match(keeps({}, { prsDone: true, liveChildren: 0, batonsHeld: 1 }).keep.join(''), /still holds a baton/);
  assert.match(keeps({}, { prsDone: true, liveChildren: 0 }).keep.join(''), /still holds a baton .*not read/);
  assert.equal(archiveVerdict(undefined).archive, false, 'no record at all never archives');
});

// Real records (test/fixtures/sessions-real.json), so the field names the verdict reads are the
// ones the API returns. They found a bug the hand-built records missed: a worker the command
// center started (no origin:desk-<lane>) read as a desk and was never archived.
test('archiveVerdict on real get_session records: the finished worker archives, the queued one stays', () => {
  const real = JSON.parse(read('test', 'fixtures', 'sessions-real.json'));
  assert.deepEqual(archiveVerdict(real.rules_docs, { prsDone: true, liveChildren: 0, batonsHeld: 0 }), { archive: true, keep: [] });
  const queued = archiveVerdict(real.merge_flow, { prsDone: false, liveChildren: 0, batonsHeld: 0 });
  assert.equal(queued.archive, false);
  assert.match(queued.keep.join(' | '), /unpushed_work is true.*review_ready.*not merged/);
  assert.equal(isDeskSession(parseTags(real.goldens_desk.tags), real.goldens_desk.title), true, 'a desk with a line tag is still a desk');
  assert.equal(isDeskSession(parseTags(real.rules_docs.tags), real.rules_docs.title), false, 'a worker the command center started is not a desk');
  assert.deepEqual(checkFleet([{ ...real.goldens_desk }, { ...real.rules_docs, tags: [...real.rules_docs.tags] }]).filter((f) => /live desk:/.test(f)), [], 'one desk, one worker: no "two desks" finding');
});

test('parseTags reads task:<done>/<total> and task-next:<short> (owner, 2026-12-19)', () => {
  const t = parseTags(['task:3/5', 'task-next:grade the card']);
  assert.deepEqual([t.task, t.next, t.errors], [{ done: 3, total: 5 }, 'grade the card', []]);
  for (const bad of [['task:6/5'], ['task:1/0'], ['task:x'], ['task:1/2', 'task:2/2'], [`task-next:${'x'.repeat(61)}`], ['task-next:']]) {
    assert.equal(parseTags(bad).errors.length, 1, bad.join(' '));
  }
});

test('taskMeter: the task: tag first, then a ` · <done>/<total>` title postfix, which display drops', () => {
  assert.deepEqual(taskMeter({ title: '🗄️ Storage F2 · vault hash lag · 3/5', tags: [] }), { task: { done: 3, total: 5 }, bad: false, next: null, title: '🗄️ Storage F2 · vault hash lag' });
  assert.deepEqual(taskMeter({ title: 'X · 1/2', tags: ['task:4/4', 'task-next:ship'] }).task, { done: 4, total: 4 });
  for (const title of ['X · 6/5', 'X · 1/0', 'X 3/5', 'X · Q5']) assert.equal(taskMeter({ title, tags: [] }).task, null, title);
  // Another malformed tag that only mentions "task" never hides a valid meter; a second task: tag does.
  for (const other of ['plan:task-4', 'item:task1:bogus', 'line:task-b']) assert.deepEqual(taskMeter({ title: 'X', tags: ['task:2/3', other] }).task, { done: 2, total: 3 }, other);
  assert.equal(taskMeter({ title: 'X', tags: ['task:2/3', 'task:0/3'] }).bad, true);
  assert.deepEqual(titleProblems('🔁 Workflow · Conflicts · 3/5', ['line:conflicts']).filter((p) => /columns/.test(p)), []);
});
