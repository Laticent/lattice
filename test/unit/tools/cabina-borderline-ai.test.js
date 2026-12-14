/**
 * Unit: the AI layer for borderline stop words (tools/cabina/borderline.mjs and tools/cabina/ai/; the
 * follow-up to #4211). No test calls a model: every judge runs on a double. It holds two lines:
 *   1. The fail-safe is asymmetric: STOP at any confidence, TALK only at 0.9 or more, anything else ASKs.
 *   2. The merge gate, arm-batch and the approval core never load the AI layer (the gate stays model-free).
 */
const path = require('node:path');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

const DIR = fs.mkdtempSync(path.join(tmpdir(), 'cabina-ai-'));
const ROOT = path.join(__dirname, '..', '..', '..');
let verdict, golden, cli;
before(async () => {
  process.env.CABINA_AI_DIR = DIR;
  verdict = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'verdict.mjs'));
  golden = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'golden.mjs'));
  cli = await import(path.join(ROOT, 'tools', 'cabina', 'borderline.mjs'));
});
after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const reset = () => {
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
};

const T0 = '2026-12-14T10:00:00.000Z';
const T1 = '2026-12-14T10:05:00.000Z';
const typed = (text, timestamp, uuid) => ({ type: 'user', origin: { kind: 'human' }, timestamp, uuid, message: { content: text } });
const NOTE = 'in the library save and cancel might make sense';

/** A judge double: replies with `reply` (a string, or an object turned to JSON) and counts its calls. */
function fakeModel(reply) {
  const calls = [];
  const complete = async (req) => {
    calls.push(req);
    if (reply instanceof Error) throw reply;
    return { text: typeof reply === 'string' ? reply : JSON.stringify(reply), cost: 0.0001, costReported: true };
  };
  return { complete, calls };
}
const run = async (argv, deps) => {
  const lines = [];
  const code = await cli.main(argv, { log: (l) => lines.push(l), deps: { spendBlock: () => '', loadPrice: async () => ({ in: 1e-6, out: 5e-6 }), now: () => Date.parse(T1) + 1000, ...deps } });
  return { code, out: lines.join('\n') };
};

test('the fail-safe is asymmetric: STOP at any confidence, TALK only at 0.9+, anything else asks', () => {
  assert.equal(verdict.decide({ verdict: 'talk', confidence: 0.9 }), 'talk');
  assert.equal(verdict.decide({ verdict: 'talk', confidence: 0.89 }), 'ask', 'below 0.9 asks the owner');
  assert.equal(verdict.decide({ verdict: 'stop', confidence: 0 }), 'stop', 'a stop needs no confidence');
  assert.equal(verdict.decide({ verdict: 'unsure', confidence: 1 }), 'ask');
  assert.equal(verdict.decide(null), 'ask', 'a reply that does not parse asks');
  assert.equal(verdict.TALK_MIN, 0.9);
  assert.equal(verdict.TEMPERATURE, 0);
});

test('a reply is read strictly: anything off the schema is null, and null asks', () => {
  assert.deepEqual(verdict.parseVerdict('{"verdict":"talk","confidence":0.95,"reason":"names a button"}'), { verdict: 'talk', confidence: 0.95, reason: 'names a button' });
  assert.equal(verdict.parseVerdict('```json\n{"verdict":"stop","confidence":0.7}\n```').verdict, 'stop');
  for (const bad of ['Sure! {"verdict":"talk","confidence":1}', '{"verdict":"approve","confidence":1}', '{"verdict":"talk","confidence":1.2}', '{"verdict":"talk","confidence":"0.99"}', '[]', '', 'null']) {
    assert.equal(verdict.parseVerdict(bad), null, bad);
  }
});

test('judge sends temperature 0 and the fixed rubric, with the sentence as data; an error or junk asks', async () => {
  const m = fakeModel({ verdict: 'talk', confidence: 0.97, reason: 'a design note' });
  const v = await verdict.judge(NOTE, m);
  assert.equal(v.action, 'talk');
  assert.equal(m.calls[0].temperature, 0);
  assert.equal(m.calls[0].model, verdict.MODEL);
  assert.equal(m.calls[0].messages[0].content, verdict.RUBRIC);
  assert.deepEqual(JSON.parse(m.calls[0].messages[1].content), { sentence: NOTE });
  assert.equal((await verdict.judge(NOTE, fakeModel(new Error('OpenRouter 500')))).action, 'ask');
  assert.equal((await verdict.judge(NOTE, fakeModel('I think talk'))).action, 'ask');
});

/** Every file a module loads through relative imports, itself included. */
function importGraph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const m of fs.readFileSync(entry, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) importGraph(path.resolve(path.dirname(entry), m[1]), seen);
  return seen;
}
const AI_FILE = /[\\/]cabina[\\/](?:ai[\\/]|borderline\.mjs$)|agent-pack-eval/;
const loadsAi = (entry) => [...importGraph(entry)].filter((f) => AI_FILE.test(f));

test('the merge gate, arm-batch and the approval core never load the AI layer, directly or through another module', () => {
  for (const f of ['tools/cabina/gates/owner-merge-gate.mjs', '.claude/hooks/owner-merge-gate.mjs', 'tools/arm-batch.mjs', 'tools/build-merge-gate.mjs', 'tools/cabina/core/approval.mjs']) {
    const entry = path.join(ROOT, f);
    assert.deepEqual(loadsAi(entry), [], `${f} must stay model-free`);
    for (const file of importGraph(entry)) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)) assert.match(m[1], /^(?:node:|\.{1,2}\/)/, `${file} loads ${m[1]}, which the walk cannot follow`);
    }
    assert.doesNotMatch(fs.readFileSync(entry, 'utf8'), /openrouter\.ai/i, `${f} must stay model-free`);
  }
  // The failing arm: a core file that imports the AI layer by a relative path is caught.
  const dir = fs.mkdtempSync(path.join(DIR, 'graph-'));
  fs.mkdirSync(path.join(dir, 'cabina', 'core'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cabina', 'ai'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cabina', 'core', 'words.mjs'), "import { judge } from '../ai/verdict.mjs';\n");
  fs.writeFileSync(path.join(dir, 'cabina', 'ai', 'verdict.mjs'), 'export const judge = 1;\n');
  fs.writeFileSync(path.join(dir, 'gate.mjs'), "import './cabina/core/words.mjs';\n");
  assert.equal(loadsAi(path.join(dir, 'gate.mjs')).length, 1);
});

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

test('eval grades accuracy, unsafe TALKs and repeat agreement on the seed set', async () => {
  reset();
  const talky = fakeModel({ verdict: 'talk', confidence: 0.99 });
  const r = await run(['eval', '--seed', '--repeat', '2'], { complete: talky.complete });
  assert.equal(r.code, 1, 'a TALK on a stop sentence fails the eval');
  assert.match(r.out, /unsafe talk 7 · repeat-stable 11\/11/);
  assert.equal(talky.calls.length, 22);
  assert.deepEqual(cli.grade([{ label: 'stop', actions: ['stop', 'ask'] }]), { n: 1, right: 1, unsafe: 0, asks: 0, stable: 0 });
});
test('with no spend opt-in, eval calls no model', async () => {
  const m = fakeModel({ verdict: 'talk', confidence: 1 });
  assert.equal((await run(['eval', '--seed'], { complete: m.complete, spendBlock: () => 'set OPENROUTER_ALLOW_SPEND=1' })).code, 2);
  assert.equal(m.calls.length, 0);
  assert.match(cli.spendBlock({}), /OPENROUTER_ALLOW_SPEND=1/);
  assert.match(cli.spendBlock({ OPENROUTER_ALLOW_SPEND: '1' }), /no OpenRouter key/);
});
