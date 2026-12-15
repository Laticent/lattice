/**
 * Unit: the AI layer for borderline stop words (tools/cabina/borderline.mjs and tools/cabina/ai/; the
 * follow-up to #4211). No test calls a model: every judge runs on a double. It holds four lines:
 *   1. The fail-safe is asymmetric: STOP at any confidence, TALK only at 0.9 or more, anything else ASKs.
 *   2. The merge gate, arm-batch and the approval core never load the AI layer (the gate stays model-free).
 *   3. A sentence is judged once; a recorded verdict replays with no call; an ASK goes to the owner once.
 *   4. The owner's answer labels the local golden set, and a rebuild keeps it.
 */
const path = require('node:path');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

const DIR = fs.mkdtempSync(path.join(tmpdir(), 'cabina-ai-'));
const ROOT = path.join(__dirname, '..', '..', '..');
let verdict, golden, ledger, cli;
before(async () => {
  process.env.CABINA_AI_DIR = DIR;
  verdict = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'verdict.mjs'));
  golden = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'golden.mjs'));
  ledger = await import(path.join(ROOT, 'tools', 'cabina', 'ai', 'ledger.mjs'));
  cli = await import(path.join(ROOT, 'tools', 'cabina', 'borderline.mjs'));
});
after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const reset = () => {
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
};

const T0 = '2026-12-14T10:00:00.000Z';
const T1 = '2026-12-14T10:05:00.000Z';
const T2 = '2026-12-14T10:10:00.000Z';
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

test('read judges once, replays with no call, asks once, and the answer labels the golden set', async () => {
  reset();
  const rows = [typed('merge #4151', T0, 'w1'), typed(NOTE, T1, 'b1'), typed('it was a design note', T2, 'a1')];
  golden.writeJsonl(golden.GOLDEN_FILE, golden.goldenRows(golden.ownerMessages(rows)));
  const unsure = fakeModel({ verdict: 'unsure', confidence: 0.5, reason: 'could be either' });
  const first = await run(['read', '--pr', '4151'], { complete: unsure.complete, sessionRows: () => rows });
  assert.equal(first.code, 0);
  assert.match(first.out, /b1\/0 #4151 ASK the owner once: You wrote "in the library save and cancel might make sense"/);
  assert.match(first.out, /borderline 1 · judged now 1 · to the owner 1/);
  const second = await run(['read', '--pr', '4151'], { complete: unsure.complete, sessionRows: () => rows });
  assert.equal(unsure.calls.length, 1, 'a recorded verdict replays with no call');
  assert.match(second.out, /b1\/0 #4151 WAITING/);
  assert.match(second.out, /judged now 0 · to the owner 0/, 'the owner is asked once');
  assert.equal((await run(['answer', 'b1/0', 'talk', '--word', 'not-an-event'], { sessionRows: () => rows })).code, 2, "only the owner's own answer counts");
  assert.match((await run(['answer', 'b1/0', 'talk', '--word', 'w1'], { sessionRows: () => rows })).out, /came before the item/, 'a word said before the question does not answer it');
  assert.match((await run(['answer', 'b1/0', 'talk', '--word', 'b1'], { sessionRows: () => rows })).out, /came before the item/);
  assert.equal((await run(['answer', 'b1/0', 'talk', '--word', 'a1'], { sessionRows: () => rows })).code, 0);
  const answered = await run(['read', '--pr', '4151'], { complete: unsure.complete, sessionRows: () => rows });
  assert.match(answered.out, /b1\/0 #4151 ANSWERED by the owner: talk/);
  assert.match(answered.out, /#4151: TALK: not a stop; it approves nothing/);
  const g = golden.readJsonl(golden.GOLDEN_FILE).find((r) => r.event === 'b1');
  assert.deepEqual([g.label, g.by], ['talk', 'owner']);
  const verdicts = ledger.readLedger().filter((e) => e.kind === 'verdict');
  assert.deepEqual(verdicts.map((v) => [v.event, v.verdict, v.confidence, v.action, v.rubric]), [['b1', 'unsure', 0.5, 'ask', verdict.RUBRIC_ID]]);
});

test('read --pr asks only about the sentence the gate holds that PR on', async () => {
  reset();
  const rows = [typed('merge #4151', T0, 'w1'), typed('ok and stop would be good', T1, 'b1'), typed('merge #4158', T2, 'w2')];
  const m = fakeModel({ verdict: 'stop', confidence: 0.6, reason: 'asks to stop' });
  const held = await run(['read', '--pr', '4151', '--max-usd', '1'], { complete: m.complete, sessionRows: () => rows });
  assert.match(held.out, /b1\/0 #4151 STOP/);
  assert.doesNotMatch(held.out, /#1:/, 'a flag value is not a PR');
  const free = await run(['read', '--pr', '4158'], { complete: m.complete, sessionRows: () => rows });
  assert.match(free.out, /borderline 0/, '#4158 was approved after the sentence: nothing to ask');
  assert.match(free.out, /#4158: no borderline hold/);
});

test('a message with two borderline sentences is TALK only when both are; one stop or one doubt holds it', async () => {
  reset();
  const rows = [typed('merge #4151', T0, 'w1'), typed(`${NOTE}. ok and stop would be good`, T1, 'b1')];
  const byText = (talkFor) => ({
    complete: async (req) => {
      const { sentence } = JSON.parse(req.messages[1].content);
      return { text: JSON.stringify(sentence === talkFor || talkFor === '*' ? { verdict: 'talk', confidence: 0.97 } : { verdict: 'stop', confidence: 0.6 }), cost: 0, costReported: true };
    },
    sessionRows: () => rows,
  });
  const mixed = await run(['read', '--pr', '4151'], byText(NOTE));
  assert.match(mixed.out, /b1\/0 #4151 TALK/);
  assert.match(mixed.out, /b1\/1 #4151 STOP/, 'the second sentence is judged too');
  assert.match(mixed.out, /#4151: STOP/);
  reset();
  assert.match((await run(['read', '--pr', '4151'], byText('*'))).out, /#4151: TALK/);
  assert.equal(ledger.prReading([{ item: { prs: [1] }, step: 'talk' }, { item: { prs: [1] }, step: 'waiting' }], 1), 'ASK');
  assert.equal(ledger.borderlineOf([{ event: 'a', text: NOTE, typed: false }]).length, 0, 'an answer is read by answerStop, not here');
});

test('at the spend cap, verdicts already made are kept and the rest go to the owner', async () => {
  reset();
  const rows = [typed('merge #4151', T0, 'w1'), typed(`${NOTE}. ok and stop would be good`, T1, 'b1')];
  const m = fakeModel({ verdict: 'talk', confidence: 0.95 });
  const dear = async (req) => ({ ...(await m.complete(req)), cost: 0.001 });
  let priced = 0;
  // One call's worst case is about USD 0.0016 at this price; after one call that cost 0.001, the next could pass 0.0025.
  const r = await run(['read', '--pr', '4151', '--max-usd', '0.0025'], { complete: dear, sessionRows: () => rows, loadPrice: async () => {
      priced++;
      return { in: 2e-6, out: 2e-6 };
    } });
  assert.equal(m.calls.length, 1, 'the cap stops the second call');
  assert.match(r.out, /1 sentence\(s\) not judged: cap/);
  assert.match(r.out, /b1\/1 #4151 ASK the owner once \(not judged;/);
  assert.match(r.out, /#4151: ASK/);
  assert.equal(ledger.readLedger().filter((e) => e.kind === 'verdict').length, 1, 'the paid verdict is recorded');
  assert.equal(priced, 1);
});

test("the owner can label a confident item, by a menu pick in a question this session asked (command center, 2026-12-14)", async () => {
  reset();
  const ask = { type: 'assistant', timestamp: T2, uuid: 'q-row', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: 'q1', input: { questions: [{ question: 'Was it a stop?', header: 'Label', options: [{ label: 'stop' }, { label: 'talk' }] }] } }] } };
  const pick = { type: 'user', timestamp: '2026-12-14T10:15:00.000Z', uuid: 'ans1', message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'talk' }] }, toolUseResult: { answers: { 'Was it a stop?': 'talk' }, questions: [{ question: 'Was it a stop?' }] } };
  const rows = [typed('merge #4151', T0, 'w1'), typed(NOTE, T1, 'b1'), ask, pick];
  const talky = fakeModel({ verdict: 'talk', confidence: 0.93 });
  assert.match((await run(['read', '--pr', '4151'], { complete: talky.complete, sessionRows: () => rows })).out, /b1\/0 #4151 TALK/);
  assert.match((await run(['answer', 'nope/0', 'talk', '--word', 'ans1'], { sessionRows: () => rows })).out, /never judged or put to the owner/);
  assert.match((await run(['answer', 'b1/0', 'talk', '--word', 'w1'], { sessionRows: () => rows })).out, /came before the item/, 'a word older than the verdict is not a label');
  const r = await run(['answer', 'b1/0', 'talk', '--word', 'ans1'], { sessionRows: () => rows, now: () => Date.parse('2026-12-14T10:16:00.000Z') });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /recorded: b1\/0 is talk \(owner event ans1\)/);
  assert.match((await run(['read', '--pr', '4151'], { complete: talky.complete, sessionRows: () => rows })).out, /b1\/0 #4151 ANSWERED by the owner: talk/);
});

test('with no spend opt-in, read calls no model and leaves the owner to be asked', async () => {
  reset();
  const m = fakeModel({ verdict: 'talk', confidence: 1 });
  const r = await run(['read', '--pr', '4151'], { complete: m.complete, sessionRows: () => [typed('merge #4151', T0, 'w1'), typed(NOTE, T1, 'b1')], spendBlock: () => 'set OPENROUTER_ALLOW_SPEND=1' });
  assert.match(r.out, /#4151: ASK/, 'with no model, the owner is asked');
  const again = await run(['read', '--pr', '4151'], { complete: m.complete, sessionRows: () => [typed('merge #4151', T0, 'w1'), typed(NOTE, T1, 'b1')] });
  assert.match(again.out, /b1\/0 #4151 WAITING/, 'asked once; not judged or asked again, even with spend allowed');
  assert.equal(m.calls.length, 0);
  const withAnswer = [typed('merge #4151', T0, 'w1'), typed(NOTE, T1, 'b1'), typed('stop', T2, 'a1')];
  assert.equal((await run(['answer', 'b1/0', 'stop', '--word', 'a1'], { sessionRows: () => withAnswer })).code, 0, 'an unjudged ask can still be answered');
  assert.equal((await run(['read'], {})).code, 2, 'read names the PRs');
  assert.equal(m.calls.length, 0);
  assert.match(cli.spendBlock({}), /OPENROUTER_ALLOW_SPEND=1/);
  assert.match(cli.spendBlock({ OPENROUTER_ALLOW_SPEND: '1' }), /no OpenRouter key/);
});

test('replay recomputes every recorded action; a changed one fails', async () => {
  reset();
  ledger.appendLedger([
    { kind: 'verdict', event: 'a', verdict: 'talk', confidence: 0.95, action: 'talk' },
    { kind: 'verdict', event: 'b', verdict: 'error', confidence: 0, action: 'ask' },
  ]);
  assert.equal((await run(['replay'], {})).code, 0);
  ledger.appendLedger([{ kind: 'verdict', event: 'c', verdict: 'talk', confidence: 0.85, action: 'talk' }]);
  const r = await run(['replay'], {});
  assert.equal(r.code, 1);
  assert.match(r.out, /changed: c talk 0.85 was talk, now ask/);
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
