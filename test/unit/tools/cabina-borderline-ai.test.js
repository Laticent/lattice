/**
 * Unit: the borderline golden set (tools/cabina/ai/golden.mjs; the follow-up to #4211). The owner's
 * stop sentences are read from session records, clear ones labeled by rule, borderline ones left to the
 * owner, and a rebuild keeps the owner's labels.
 */
const path = require('node:path');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

const DIR = fs.mkdtempSync(path.join(tmpdir(), 'cabina-ai-'));
const ROOT = path.join(__dirname, '..', '..', '..');
let golden;
before(async () => {
  process.env.CABINA_AI_DIR = DIR;
  golden = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'golden.mjs'));
});
after(() => fs.rmSync(DIR, { recursive: true, force: true }));

const T0 = '2026-12-14T10:00:00.000Z';
const T1 = '2026-12-14T10:05:00.000Z';
const typed = (text, timestamp, uuid) => ({ type: 'user', origin: { kind: 'human' }, timestamp, uuid, message: { content: text } });
const NOTE = 'in the library save and cancel might make sense';


test('the golden set takes only the owner\'s stop sentences, labels clear ones by rule and leaves borderline ones to the owner', () => {
  const rows = [
    typed(`${NOTE}. the stop button is too small.`, T0, 'e1'),
    typed('stop, I need to look first', T1, 'e2'),
    typed('looks good', T1, 'e3'),
    { type: 'user', timestamp: T1, uuid: 'agent', message: { content: 'stop everything' } },
  ];
  const messages = golden.ownerMessages(rows);
  assert.deepEqual(messages.map((m) => m.event), ['e1', 'e2', 'e3'], 'a row the harness did not stamp human is not the owner');
  const g = golden.goldenRows(messages);
  assert.deepEqual(g.map((r) => [r.event, r.rule, r.label, r.by]), [['e1', 'borderline', null, null], ['e1', 'talk', 'talk', 'rule'], ['e2', 'stop', 'stop', 'rule']]);
  const c = golden.census(messages, g);
  assert.equal(c.messages, 3);
  assert.equal(c.borderline, 1);
  assert.deepEqual(c.byRule, { borderline: 1, talk: 1, stop: 1 });
  const kept = golden.mergeGolden([{ ...g[0], label: 'talk', by: 'owner' }], g);
  assert.equal(kept.find((r) => r.id === g[0].id).label, 'talk', 'a rebuild keeps the owner\'s label');
});

