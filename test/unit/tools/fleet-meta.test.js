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
