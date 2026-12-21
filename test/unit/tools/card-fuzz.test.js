// Discovery testing for the card data checker (`npm run card`), so the fleet scales without jank.
// Seeded and deterministic (HARD RULE #32): the same seed draws the same inputs on every machine.
// Three kinds of finding: a valid card rejected, a broken card accepted, or output that drifts
// from the desk registry. Each finding becomes a case in test/fixtures/card-fuzz-corpus.json.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { renderCard, renderFleetTable, displayWidth, WIDTH } = require('../../../tools/agent-card');
const { loadDesks, loadProject, loadPlainWords, validateRegistry, parseTags, checkFleet, ledgerFromTags } = require('../../../tools/fleet-meta');
const { mulberry32 } = require('../../helpers/regex-differential');

const ROOT = path.join(__dirname, '..', '..', '..');
const desks = loadDesks();
const OPTS = { desks, ...loadProject(), plainWords: loadPlainWords() };
const CORPUS = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'card-fuzz-corpus.json'), 'utf8'));
const KINDS = ['pre-merge', 'standup', 'continuation', 'decision', 'fleet', 'meter', 'plan'];
const load = (name) => YAML.parse(fs.readFileSync(path.join(ROOT, 'engineering', 'card-examples', `${name}.yml`), 'utf8'));
delete process.env.LATTICE_ACTOR;

// Strings that break naive wrapping and matching: emoji with and without the variation selector,
// a ZWJ family, wide CJK, a tab, a long word, and the old id shapes.
const NASTY = ['🛡️ Security', '🛡 Security', '〰 jank', '👩‍👩‍👧 family', '漢字'.repeat(12), 'tab\there', 'x'.repeat(120), 'é', '#3', 'go A2', 'D1 A'];
const ODD = [null, 0, -1, 1.5, [], {}, '', ' ', true, '\n'];

function leaves(o, p = [], out = []) {
  if (o && typeof o === 'object') for (const k of Object.keys(o)) leaves(o[k], [...p, k], out);
  else out.push(p);
  return out;
}
function nodes(o, p = [], out = []) {
  if (o && typeof o === 'object') for (const k of Object.keys(o)) { out.push([...p, k]); nodes(o[k], [...p, k], out); }
  return out;
}
const parent = (o, p) => p.slice(0, -1).reduce((x, k) => x[k], o);

/** A rendered card must fit the phone and be fenced. */
function checkOutput(r, where) {
  for (const line of r.lines) assert.ok(displayWidth(line) <= WIDTH, `${where}: "${line}" is ${displayWidth(line)} columns`);
  assert.ok(r.text.startsWith('```\n'), `${where}: not fenced`);
}

test('no mutation of a shipped card throws, and every card that renders fits the phone', () => {
  const rnd = mulberry32(20261129);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  let rendered = 0;
  for (const kind of KINDS) {
    for (let i = 0; i < 150; i++) {
      const card = load(kind);
      const p = pick(nodes(card).filter((q) => q[0] !== 'card'));
      const mode = pick(['string', 'odd', 'delete', 'extra']);
      const box = parent(card, p);
      const key = p[p.length - 1];
      if (mode === 'string') box[key] = pick(NASTY);
      else if (mode === 'odd') box[key] = pick(ODD);
      else if (mode === 'delete') Array.isArray(box) ? box.splice(Number(key), 1) : delete box[key];
      else if (box && typeof box === 'object' && !Array.isArray(box)) box.zz_unknown = 'x';
      const where = `${kind} #${i} ${mode} ${p.join('.')}`;
      let r;
      assert.doesNotThrow(() => {
        r = renderCard(card, OPTS);
      }, where);
      // An unknown field is a broken card: it must never be accepted.
      if (mode === 'extra' && box && typeof box === 'object' && !Array.isArray(box)) assert.equal(r.ok, false, `${where}: an unknown field was accepted`);
      if (r.ok) {
        rendered++;
        checkOutput(r, where);
        if (kind === 'fleet') assert.doesNotThrow(() => renderFleetTable(card, OPTS), where);
      } else assert.ok(r.errors.length, `${where}: refused with no reason`);
    }
  }
  assert.ok(rendered > 100, `only ${rendered} mutated cards rendered; the draw no longer reaches the renderer`);
});

test('dropping any required field of a shipped card is refused, never rendered half-empty', () => {
  for (const kind of KINDS) {
    const base = load(kind);
    for (const p of leaves(base)) {
      if (p[0] === 'card') continue;
      const card = load(kind);
      const box = parent(card, p);
      if (Array.isArray(box)) continue;
      delete box[p[p.length - 1]];
      const r = renderCard(card, OPTS);
      // Either it is optional (and the card still renders and fits), or it is required and refused.
      if (r.ok) checkOutput(r, `${kind} without ${p.join('.')}`);
      else assert.ok(r.errors.length, `${kind} without ${p.join('.')}`);
    }
  }
});

test('a desk item never drifts from the registry: every lane prints its registry name, every other lane is refused', () => {
  const rnd = mulberry32(7);
  const board = (item) => ({ card: 'fleet', as_of: 'Sun 29 Nov', items: [{ level: 'moving', state: 's', ...item }] });
  for (const d of desks) {
    const r = renderCard(board({ desk: d.lane }), OPTS);
    assert.equal(r.ok, true, `${d.lane}: ${r.errors.join('; ')}`);
    assert.ok(r.lines.includes(`🟢 ${d.emoji} ${d.title} Desk`), `${d.lane}: ${r.lines[0]}`);
    const t = renderFleetTable(board({ desk: d.lane }), OPTS);
    assert.ok(t.text.includes(`${d.emoji} ${d.title} Desk`), `${d.lane}: the table drifts`);
  }
  const lanes = new Set(desks.map((d) => d.lane));
  for (let i = 0; i < 200; i++) {
    const lane = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => 'abcdefghijklmnopqrstuvwxyz-'[Math.floor(rnd() * 27)]).join('');
    if (!/^[a-z][a-z0-9-]*$/.test(lane) || lanes.has(lane)) continue;
    assert.equal(renderCard(board({ desk: lane }), OPTS).ok, false, `unknown lane "${lane}" was accepted`);
  }
});

test('the corpus: every recorded finding stays fixed', () => {
  for (const c of CORPUS.cases) {
    const r = renderCard(c.card, OPTS);
    assert.equal(r.ok, c.ok, `${c.name}: ${r.errors.join('; ')}`);
    if (c.error) assert.ok(r.errors.join('\n').includes(c.error), `${c.name}: ${r.errors.join('; ')}`);
    if (c.line) assert.ok(r.lines.includes(c.line), `${c.name}: ${r.lines.join(' / ')}`);
  }
  for (const c of CORPUS.registries) assert.throws(() => validateRegistry({ desks: c.desks }), (e) => e.message.includes(c.error), c.name);
});

test('the registry refuses a duplicate in any field, and an emoji repeated with or without its variation selector', () => {
  const rnd = mulberry32(3);
  const one = (lane, emoji, title) => ({ lane, emoji, title, kind: 'line', skill: null });
  for (let i = 0; i < 100; i++) {
    const d = desks[Math.floor(rnd() * desks.length)];
    const twin = d.emoji.includes('️') ? d.emoji.replace(/️/g, '') : `${d.emoji}️`;
    assert.throws(() => validateRegistry({ desks: [one('a', d.emoji, 'A'), one('b', twin, 'B')] }), /already used/, `${d.emoji} / ${twin}`);
    assert.throws(() => validateRegistry({ desks: [one('a', '🅰️', d.title), one('b', '🅱️', d.title)] }), /already used/);
  }
});

test('the tag parser and the fleet check never throw, and never accept an item id the meter refuses', () => {
  const rnd = mulberry32(11);
  const PARTS = ['desk:', 'line:', 'pr:', 'plan:', 'item:', 'origin:', 'command-center', 'flaky', 'x', 'pr-3', '12', ':', 'working', 'blocking', 'dropped', '🛡️', 'A', '-', 'issue-4', 'not-started', ' ', 'DESK:'];
  const rows = [];
  for (let i = 0; i < 3000; i++) {
    const tags = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => PARTS[Math.floor(rnd() * PARTS.length)]).join(''));
    const t = parseTags(tags);
    for (const it of t.items) assert.match(it.id, /^[A-Za-z0-9][A-Za-z0-9._-]{0,11}$/, tags.join(' '));
    assert.doesNotThrow(() => ledgerFromTags(tags, {}), tags.join(' '));
    rows.push({ id: `s${i}`, tags, session_status: rnd() < 0.5 ? 'SESSION_STATUS_RUNNING' : 'SESSION_STATUS_ARCHIVED' });
  }
  assert.doesNotThrow(() => checkFleet([...rows, { id: 'n', tags: null }, {}]));
});

test('the plan card agrees with an independent count of sessions at once and of the session budget', () => {
  const rnd = mulberry32(5);
  for (let i = 0; i < 1000; i++) {
    const n = 1 + Math.floor(rnd() * 6);
    const slices = [];
    for (let j = 0; j < n; j++) {
      const after = j && rnd() < 0.5 ? [`S${Math.floor(rnd() * j)}`] : [];
      slices.push({ id: `S${j}`, title: 't', session: 'ABC'[Math.floor(rnd() * 3)], pr: 1 + Math.floor(rnd() * 3), ...(after.length ? { after } : {}) });
    }
    const budget = { sessions: 1 + Math.floor(rnd() * 3), agents: 1 };
    const wave = {};
    for (const s of slices) wave[s.id] = 1 + Math.max(0, ...(s.after || []).map((dep) => wave[dep]));
    const byWave = {};
    for (const s of slices) (byWave[wave[s.id]] ||= new Set()).add(s.session);
    const atOnce = Math.max(...Object.values(byWave).map((x) => x.size));
    const expected = atOnce <= 2 && new Set(slices.map((s) => s.session)).size <= budget.sessions;
    const r = renderCard({ card: 'plan', line: 'x', what: 'w', prior_work: 'p', earlier_calls: { searched: 's', calls: [] }, slices, budget }, OPTS);
    assert.equal(r.ok, expected, `${JSON.stringify(slices)} budget ${budget.sessions}: ${r.errors.join('; ')}`);
  }
});
