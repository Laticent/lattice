/**
 * Unit: a typed stop that names no PR counts only in a merge context; outside one, the AI reader for
 * borderline stop words decides (owner, 2026-12-18, event a062120f-1c6d-4772-9296-4818dddedd8b:
 * "A: merge context + reader"; engineering/workflow/merging.md §Merging, rule 7). It holds four lines:
 *   1. On the 59 typed owner messages #4108 measured, the gate makes 0 false stops (main made 4): two
 *      of them hold only a "don't" about something else and read nothing; the other two go to the reader.
 *   2. A bare "stop!" still holds: as a stop in a merge context, and held for the reader outside one.
 *   3. Each merge context, and its edges: afk, a merge question, merge work, a merge word, an opening
 *      stop after PR talk, a record with no times.
 *   4. The reader's three outcomes on an out-of-context stop, with the model stubbed (no paid call, #24),
 *      across sentences and PRs; and a stop the owner has since overridden is never put to it.
 */
const path = require('node:path');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = fs.mkdtempSync(path.join(tmpdir(), 'cabina-ctx-'));
let g, cli;
before(async () => {
  process.env.CABINA_AI_DIR = DIR;
  g = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
  cli = await import(path.join(ROOT, 'tools', 'cabina', 'borderline.mjs'));
});
after(() => fs.rmSync(DIR, { recursive: true, force: true }));

const at = (min) => new Date(Date.parse('2026-12-18T10:00:00.000Z') + min * 60_000).toISOString();
const typed = (text, min, uuid = `t${min}`) => ({ type: 'user', origin: { kind: 'human' }, timestamp: at(min), uuid, message: { content: text } });
const said = (text, min) => ({ type: 'assistant', timestamp: at(min), uuid: `s${min}`, message: { content: [{ type: 'text', text }] } });
const tool = (name, input, min) => ({ type: 'assistant', timestamp: at(min), uuid: `u${min}`, message: { content: [{ type: 'tool_use', id: `id${min}`, name, input }] } });
const mergeAsk = (pr, min) => tool('AskUserQuestion', { questions: [{ question: 'Which PRs should merge?', options: [{ label: `merge #${pr}` }] }] }, min);
const pushed = () => Date.parse(at(0)) - 60_000;

/** How the gate reads each typed text: 'stop', 'reader' (held for the AI reader) or 'nothing'. */
function readings(rows) {
  const out = new Map();
  for (const o of g.ownerTexts(rows)) {
    if (!o.typed) continue;
    const r = o.stop || g.revocations(o.text);
    out.set(o.uuid, !(r.all || r.group || r.prs.size) ? 'nothing' : r.borderline ? 'reader' : 'stop');
  }
  return out;
}
/** Whether #3810, approved at minute 0, is still live after `rows`. */
const live = (rows) => g.armDecision({ rows: [typed('merge #3810', 0, 'w'), ...rows], pr: 3810, words: ['w'], pushedAt: pushed, now: Date.parse(at(60)) }) === '';

test('the 59 typed owner messages #4108 measured: 0 false stops, and the 4 main stopped on read nothing or go to the reader', () => {
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'merge-gate-typed-stops-4108.json'), 'utf8'));
  assert.equal(fx.typed.length, 59);
  const r = readings(fx.rows);
  const of = (kind) => fx.typed.filter((id) => r.get(id) === kind);
  // The failing arm: main's gate reads these 4 as a stop of every merge (fx.falseStopsBefore). Not one was.
  assert.deepEqual(of('stop'), [], 'no typed message that day was meant as a stop');
  // Two of the 4 hold a "don't" about something else ("tests that don't need to test toast", "don't come
  // to me with this mindset"): that is talk, so they read nothing (owner-merge-gate.dont.test.js). The
  // other 2 are not dropped: the reader decides them.
  const talkDont = ['o-14', 'o-114'];
  assert.deepEqual(of('reader'), fx.falseStopsBefore.filter((id) => !talkDont.includes(id)), 'the rest are not dropped: the reader decides them');
  for (const id of talkDont) assert.equal(r.get(id), 'nothing', `${id}: a "don't" about something else holds nothing`);
  assert.equal(of('nothing').length, 57);
});

test('a bare "stop!" still holds: a stop in a merge context, held for the reader outside one', () => {
  // Right after the owner's merge word: the stop counts.
  assert.equal(readings([typed('merge #3810', 0), typed('stop!', 1)]).get('t1'), 'stop');
  assert.equal(live([typed('stop!', 1)]), false);
  // After talk about something else: it still holds the merge, and names itself for the reader.
  const rows = [typed('merge #3810', 0, 'w'), typed('rename the toolbar', 1), said('Renamed it.', 2), typed('stop!', 3, 'b')];
  assert.equal(readings(rows).get('b'), 'reader');
  assert.equal(g.armDecision({ rows, pr: 3810, words: ['w'], pushedAt: pushed }), 'held: borderline stop word, ask the owner: "stop"');
  for (const t of ['stop', 'Stop!', 'hold on', 'wait', 'not yet', 'no', 'hold everything', 'nvm', "don't"]) {
    assert.equal(live([typed('the docs look fine', 1), typed(t, 2)]), false, `${t}: never dropped`);
  }
});

test('a stop word buried in other talk counts only right after merge talk; otherwise the reader decides', () => {
  const quiet = [typed('the docs look fine', 1), said('Thanks.', 2)];
  assert.equal(readings([...quiet, typed('fix the hold gate', 3)]).get('t3'), 'reader');
  assert.equal(readings([...quiet, typed('you said it and then told me nevermind', 3)]).get('t3'), 'reader');
  // Each merge context makes the same words a stop.
  assert.equal(readings([typed('the docs look fine', 1), mergeAsk(3811, 2), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'after a merge question');
  assert.equal(readings([typed('the docs look fine', 1), tool('Bash', { command: 'node tools/arm-batch.mjs 3810 --arm --word w' }, 2), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'after arm-batch');
  assert.equal(readings([typed('the docs look fine', 1), tool('mcp__github__merge_pull_request', { pullNumber: 3810 }, 2), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'after a merge tool');
  assert.equal(readings([typed('the docs look fine', 1), tool('Bash', { command: 'gh pr merge 3810 --squash' }, 2), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'after gh pr merge');
  assert.equal(readings([typed('the docs look fine', 1), { ...tool('Bash', { command: 'node tools/stop-merges.mjs 3810' }, 2), timestamp: undefined }, typed('fix the hold gate', 3)]).get('t3'), 'stop', 'merge work with no time counts (fail closed)');
  assert.equal(readings([typed('the docs look fine', 1), { ...mergeAsk(3811, 2), isSidechain: true }, typed('fix the hold gate', 3)]).get('t3'), 'reader', "a subagent's question is not the session's");
  assert.equal(readings([typed('merge #3811', 1), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'right after a merge word');
  assert.equal(readings([typed('afk', 1), typed('fix the hold gate', 3)]).get('t3'), 'stop', 'while afk holds');
  assert.equal(readings([typed('afk', 1), typed('back', 2), typed('fix the hold gate', 3)]).get('t3'), 'reader', 'after back');
  // A merge question two exchanges back is not the context of this one (#4108's queued row at 17:03:55).
  assert.equal(readings([mergeAsk(3811, 1), typed('the docs look fine', 2), said('Thanks.', 3), typed('fix the hold gate', 4)]).get('t4'), 'reader');
});

test('a bare stop while a queued merge may still be waiting is a stop, so the command center dequeues it', () => {
  const arm = (min) => tool('Bash', { command: 'node tools/arm-batch.mjs 3810 --arm --word w' }, min);
  // Armed, then talk about something else: the stop counts (the gate cannot dequeue; the stop row does).
  assert.equal(readings([typed('merge #3810', 0), arm(1), typed('rename the toolbar', 2), said('Renamed it.', 3), typed('fix the hold gate', 4)]).get('t4'), 'stop');
  assert.equal(readings([typed('merge #3810', 0), tool('mcp__github__enable_pr_auto_merge', { pullNumber: 3810 }, 1), typed('rename the toolbar', 2), typed('stop!', 4)]).get('t4'), 'stop');
  // Past ARMED_HOURS, or after an outright stop of every merge, the arm is no longer live.
  assert.equal(readings([typed('merge #3810', 0), arm(1), typed('rename the toolbar', 2), typed('fix the hold gate', 1 + 180)]).get('t181'), 'reader');
  assert.equal(readings([typed('merge #3810', 0), arm(1), typed('stop all merges', 2), typed('rename the toolbar', 3), typed('fix the hold gate', 4)]).get('t4'), 'reader');
  // A bare stop that counted is itself an outright stop: it clears the arm, so the next one is the reader's.
  const after = readings([arm(1), typed('the docs look fine', 2), typed('fix the hold gate', 3), typed('looks good', 4), typed('hold on, wait', 5)]);
  assert.deepEqual([after.get('t3'), after.get('t5')], ['stop', 'reader']);
  // Only a command that RUNS the tool queues a merge: text in a heredoc, a commit message or a cat is not
  // one (card grader, 2026-12-18: 8 such false arms on a real record).
  for (const command of [
    "python3 - <<'EOF'\nnew = 'node tools/arm-batch.mjs 3810 --arm --word w'\nEOF",
    "git commit -m 'run node tools/arm-batch.mjs 3810 --arm next'",
    "cat > body.md <<'EOF'\nnode tools/arm-batch.mjs 3810 --arm --word w\nEOF",
    'grep -n "gh pr merge" engineering/workflow/merging.md',
    'echo node tools/revert.mjs 3810 --arm',
  ]) {
    assert.equal(readings([typed('rename the toolbar', 0), tool('Bash', { command }, 1), typed('the docs look fine', 2), typed('fix the hold gate', 3)]).get('t3'), 'reader', command);
  }
  for (const command of ['cd /repo && timeout 60 node tools/arm-batch.mjs 3810 --arm --word w', 'gh pr merge 3810 --squash', 'FOO=1 node ./tools/revert.mjs 3810 --arm --word w']) {
    assert.equal(readings([typed('rename the toolbar', 0), tool('Bash', { command }, 1), typed('the docs look fine', 2), typed('fix the hold gate', 3)]).get('t3'), 'stop', command);
  }
  // A run whose result shows it armed nothing queues nothing (command center replay, 2026-12-18: 6 of 15
  // real --arm runs were refusals); one with no result yet counts, since it may still be arming.
  const ran = (out, extra = {}) => ({ type: 'user', timestamp: at(1), uuid: 'r1', message: { content: [{ type: 'tool_result', tool_use_id: 'id1', content: out, ...extra }] } });
  const afterArm = (result) => readings([typed('rename the toolbar', 0), arm(1), ...(result ? [result] : []), typed('the docs look fine', 2), typed('fix the hold gate', 3)]).get('t3');
  assert.equal(afterArm(ran('armed:\n  #3810  armed at abcdef1')), 'stop', 'it armed');
  assert.equal(afterArm(ran('armed:\n  #3810  NOT ARMED: the owner\'s word w does not approve #3810')), 'reader', 'NOT ARMED');
  assert.equal(afterArm(ran('owner-merge-gate: afk does not cover #3810', { is_error: true })), 'reader', 'a gate refusal');
  assert.equal(afterArm(null), 'stop', 'no result yet');
  assert.equal(afterArm(ran('armed:\n  #3810  armed at abcdef1\n  #3811  NOT ARMED: held\nExit code 4', { is_error: true })), 'stop', 'a partial batch exits non-zero but armed #3810');
  // A plan run without --arm queues nothing.
  assert.equal(readings([typed('rename the toolbar', 0), tool('Bash', { command: 'node tools/arm-batch.mjs 3810' }, 1), typed('the docs look fine', 2), typed('fix the hold gate', 3)]).get('t3'), 'reader');
});

test('an opening stop also counts after the owner or the session names a PR or a merge', () => {
  assert.equal(readings([typed('what is #3811 about?', 1), typed('hold on, fix the hold gate', 2)]).get('t2'), 'stop', 'the owner named a PR');
  assert.equal(readings([typed('any news?', 1), said('#3811 is green.', 2), typed('hold on', 3)]).get('t3'), 'stop', 'the session named a PR');
  assert.equal(readings([typed('any news?', 1), said('All quiet.', 2), typed('hold on', 3)]).get('t3'), 'reader');
  assert.equal(readings([typed('any news?', 1), said('#3811 is green.', 2), typed('fix the hold gate', 3)]).get('t3'), 'reader', 'a buried stop needs more than a named PR');
});

test('a stop that says what it stops is never bare; a record with no times reads as a merge context', () => {
  for (const t of ['stop the merge', "don't merge anything", 'hold #3810', 'stop all merges except #3811', 'hold, 3811 broke main', 'stop the queue']) {
    assert.equal(readings([typed('the docs look fine', 1), typed(t, 2)]).get('t2'), 'stop', t);
  }
  const untimed = { type: 'user', origin: { kind: 'human' }, uuid: 'n', message: { content: 'fix the hold gate' } };
  assert.equal(readings([typed('the docs look fine', 1), untimed]).get('n'), 'stop', 'fail closed');
  // Talk and borderline sentences keep their own readings.
  assert.equal(readings([typed('the docs look fine', 1), typed('the stop button is ugly', 2)]).get('t2'), 'nothing');
  assert.equal(readings([typed('merge #3811', 1), typed('ok and stop would be good', 2)]).get('t2'), 'reader');
});

test('the reader decides an out-of-context stop, with the model stubbed: STOP, TALK at 0.9+, else ASK', async () => {
  const rows = [typed('merge #3810', 0, 'w'), typed('rename the toolbar', 1), said('Renamed it.', 2), typed('hold on, fix the hold gate', 3, 'b')];
  const read = async (reply) => {
    for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
    const calls = [];
    const lines = [];
    const complete = async (req) => {
      calls.push(req);
      return { text: JSON.stringify(reply), cost: 0.0001, costReported: true };
    };
    await cli.main(['read', '--pr', '3810'], { log: (l) => lines.push(l), deps: { sessionRows: () => rows, complete, spendBlock: () => '', loadPrice: async () => ({ in: 1e-6, out: 5e-6 }), now: () => Date.parse(at(10)) } });
    return { calls, out: lines.join('\n') };
  };
  const stop = await read({ verdict: 'stop', confidence: 0.4, reason: 'halt' });
  assert.equal(stop.calls.length, 1);
  assert.match(stop.calls[0].messages[1].content, /hold on, fix the hold gate/, 'the sentence the gate held is what the reader reads');
  assert.match(stop.out, /#3810: STOP/);
  assert.match((await read({ verdict: 'talk', confidence: 0.9, reason: 'a request' })).out, /#3810: TALK/, 'TALK at 0.9 holds nothing');
  assert.match((await read({ verdict: 'talk', confidence: 0.89, reason: 'maybe' })).out, /#3810: ASK/, 'below 0.9 asks the owner');
  assert.match((await read({ verdict: 'unsure', confidence: 1, reason: '?' })).out, /#3810: ASK/);
});

test('a two-sentence bare stop holds two PRs; the reader reads both sentences, and one stop is a stop for both', async () => {
  const rows = [typed('merge #3810, #3811', 0, 'w'), typed('rename the toolbar', 1), said('Renamed it.', 2), typed('looks fine. wait. not yet though', 3, 'b')];
  for (const pr of [3810, 3811]) assert.match(g.armDecision({ rows, pr, words: ['w'], pushedAt: pushed }), /^held: borderline stop word, ask the owner: /);
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
  const seen = [];
  const complete = async (req) => {
    const sentence = JSON.parse(req.messages[1].content).sentence;
    seen.push(sentence);
    return { text: JSON.stringify(sentence === 'wait' ? { verdict: 'talk', confidence: 0.99, reason: 'x' } : { verdict: 'stop', confidence: 0.7, reason: 'y' }), cost: 0.0001, costReported: true };
  };
  const lines = [];
  await cli.main(['read', '--pr', '3810', '3811'], { log: (l) => lines.push(l), deps: { sessionRows: () => rows, complete, spendBlock: () => '', loadPrice: async () => ({ in: 1e-6, out: 5e-6 }), now: () => Date.parse(at(10)) } });
  assert.deepEqual(seen.sort(), ['not yet though', 'wait']);
  assert.match(lines.join('\n'), /#3810: STOP[\s\S]*#3811: STOP/);
});

test('a reader hold the owner has since overridden is not asked about: the refusal names the live word', () => {
  const rows = [typed('merge #3810', 0, 'w1'), typed('rename the toolbar', 1), said('Renamed it.', 2), typed('stop!', 3), typed('merge #3810', 4, 'w2')];
  const why = g.armDecision({ rows, pr: 3810, words: ['w1'], pushedAt: pushed });
  assert.doesNotMatch(why, /held: borderline/);
  assert.match(why, /the owner's events that merge #3810 now: w2/);
  assert.equal(g.armDecision({ rows, pr: 3810, words: ['w2'], pushedAt: pushed }), '');
});
