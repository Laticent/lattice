/**
 * Unit: the 🚦 card's one format and one parser (cabina-core K3, issue #4058), tools/cabina/core/card-format.mjs
 * and its base card-read.mjs (the part the merge gate inlines).
 *   1. A card this repository's writer (tools/agent-card.js) renders reads back field for field.
 *   2. Every reader picks the same card: the newest one for that PR, never a card for another PR.
 *   3. The kit ships both modules as byte copies, and the kit build refuses a stale copy (the failing arm).
 * Cabina's own writer (the kit's scripts/card.mjs) reading back is in command-center-kit-scripts.test.js.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..', '..', '..');
let card, kit;
before(async () => {
  card = await import(path.join(ROOT, 'tools', 'cabina', 'core', 'card-format.mjs'));
  kit = await import(path.join(ROOT, 'tools', 'build-command-center-kit.mjs'));
});

test("a card this repository's writer renders reads back field for field", () => {
  const { renderCard } = require(path.join(ROOT, 'tools', 'agent-card.js'));
  const { loadDesks, loadProject, loadPlainWords } = require(path.join(ROOT, 'tools', 'fleet-meta'));
  const facts = YAML.parse(fs.readFileSync(path.join(ROOT, 'engineering', 'card-examples', 'pre-merge.yml'), 'utf8'));
  const out = renderCard(facts, { desks: loadDesks(), ...loadProject(), plainWords: loadPlainWords() });
  assert.equal(out.ok, true, out.errors.join('\n'));
  assert.ok(out.text.includes(card.cardHeading(facts.pr, facts.title)));
  assert.ok(card.isCardFor(out.text, facts.pr));
  const read = card.readCard(out.text, '7f272de0');
  assert.equal(read.level, facts.confidence.level.toUpperCase());
  assert.equal(read.limitedBy, facts.confidence.limited_by);
  assert.equal(read.pick, facts.pick.verdict.toUpperCase());
  assert.equal(read.gradedBy, facts.confidence.graded_by);
  assert.equal(read.raiseIt, facts.raise_it);
  assert.equal(read.current, true);
  // The fenced card keeps the phone width; the browser table under it is Markdown, which GitHub lays out.
  const fenced = out.text.slice(0, out.text.lastIndexOf('```') + 3);
  assert.ok(out.text.slice(fenced.length).includes('| Chromium |'), 'the browser table follows the fence');
  for (const line of fenced.split('\n')) assert.ok(card.displayWidth(line) <= card.WIDTH, `wider than ${card.WIDTH}: ${line}`);
});

test('every reader picks the same card: the newest for that PR, never one for another PR', () => {
  const body = (pr, level) => card.layoutCard({ pr, sections: [{ name: 'bottom line', fields: [['confidence', level]] }] }).lines.join('\n');
  const comments = [{ body: body(12, 'LOW') }, { body: body(123, 'HIGH') }, { body: 'a note' }, { body: body(12, 'VERY HIGH') }, { body: body(120, 'MEDIUM') }];
  assert.equal(card.readCard(card.newestCardOf(comments, 12).body).level, 'VERY HIGH');
  assert.equal(card.readCard(card.newestCardOf(comments, 123).body).level, 'HIGH');
  assert.equal(card.newestCardOf(comments, 1), undefined);
  // The living relay comment quotes a 🚦 heading; it is never the newest card (gap 3, #4195).
  const living = { body: `<!-- relay-handoff -->\n${comments.find((c) => card.isCardFor(c.body, 12)).body}` };
  assert.equal(card.newestCardOf([...comments, living], 12), card.newestCardOf(comments, 12));
  assert.equal(card.newestCardOf(undefined, 12), undefined);
  assert.equal(card.readCard(''), null);
  assert.equal(card.cardField(body(12, 'LOW'), 'pick'), '');
});

test('the layout keeps every line within the width and says what breaks it', () => {
  const long = card.layoutCard({ pr: 4, title: 'a title far too long for one card heading', sections: [{ name: 'risk', fields: [['left behind', 'a/very/long/path/that/must/break/at/a/slash/boundary.md and more words']] }] });
  assert.match(long.errors[0], /heading is \d+ columns/);
  for (const line of long.lines.slice(1)) assert.ok(card.displayWidth(line) <= card.WIDTH, line);
  assert.equal(card.cardField(long.lines.join('\n'), 'left behind').replace(/\s/g, ''), 'a/very/long/path/that/must/break/at/a/slash/boundary.mdandmorewords');
  assert.equal(card.confidenceValue('high', 'evidence'), 'HIGH · limited by: evidence');
  assert.equal(card.confidenceValue('very high', 'evidence'), 'VERY HIGH');
});

test('the kit ships both modules as byte copies; the kit build refuses a stale one (the failing arm)', () => {
  assert.deepEqual(kit.staleShared(), []);
  assert.deepEqual(kit.assembleKit().errors, []);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-shared-'));
  try {
    fs.cpSync(kit.SRC, tmp, { recursive: true });
    assert.deepEqual(kit.assembleKit(tmp).errors, [], 'a faithful copy of the kit is clean');
    const [rel, from] = kit.SHARED[0];
    fs.writeFileSync(path.join(tmp, rel), `${fs.readFileSync(path.join(ROOT, from), 'utf8')}// drift\n`);
    assert.ok(kit.assembleKit(tmp).errors.join('\n').includes(`${rel}: stale copy of ${from}`), 'a drifted copy is refused');
    fs.rmSync(path.join(tmp, rel));
    assert.doesNotMatch(kit.assembleKit(tmp).errors.join('\n'), /stale copy/, 'a fixture kit without the copy is not held to it');
    assert.match(kit.staleShared().join('\n') || 'real kit clean', /real kit clean/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
