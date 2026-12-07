// Ask the owner each question once (tools/ask-once.mjs, .claude/hooks/ask-once.mjs; owner, 2026-12-01, event 59c998c3).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..', '..');
const HOOK = path.join(REPO, '.claude', 'hooks', 'ask-once.mjs');
let repeatedInReply, repeatedInDialog, questionLines;
before(async () => {
  ({ repeatedInReply, repeatedInDialog, questionLines } = await import(path.join(REPO, 'tools', 'ask-once.mjs')));
});

const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text } });
const peer = (text) => ({ type: 'user', origin: { kind: 'peer' }, message: { content: text } });
const notice = (text) => ({ type: 'user', origin: { kind: 'task-notification' }, message: { content: text } });
const meta = (text) => ({ type: 'user', isMeta: true, message: { content: text } });
const result = (id, text, isError = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: isError }] } });
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const dialog = (id, question, options) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question, options }] } }] } });
const OPTS = [{ label: 'Keep 3-4', description: 'about $8 a day' }, { label: 'Raise to 8', description: 'about $16 a day' }];
const Q = 'How many agents may tonight spend?';

test('a reply that asks an earlier turn\'s question again is caught, however it is dressed', () => {
  const rows = [human('start'), say(`Budget: **${Q}**`), human('go on'), say(`Done with #3721.\n\n${Q.toUpperCase()}`)];
  assert.deepEqual(repeatedInReply(rows), ['"how many agents may tonight spend" was already asked']);
  // A desk's replies start at notifications and peers' messages; the owner reads them all the same.
  assert.equal(repeatedInReply([peer('go'), say(Q), notice('done'), say(`- ${Q}`)]).length, 1);
  // A Stop hook's feedback (isMeta) does not start a new reply, so a rewrite is checked as the same reply.
  assert.deepEqual(repeatedInReply([human('start'), say(Q), meta('Stop hook feedback'), say(`Rewritten: ${Q}`)]), []);
  // Tool results inside a reply do not split it.
  assert.equal(repeatedInReply([human('start'), say(Q), human('go on'), say('working'), result('t', 'ok'), say(Q)]).length, 1);
});

test('a re-ask whose facts changed passes when it says what changed', () => {
  const rows = [human('start'), say(Q), human('go on'), say(`changed: the owner lifted the cap at 05:10\n${Q}`)];
  assert.deepEqual(repeatedInReply(rows), []);
  assert.deepEqual(repeatedInReply([...rows.slice(0, 3), say(`**changed:** #3721 is now VERY HIGH\n${Q}`)]), []);
});

test('a different question, or the first ask, passes', () => {
  assert.deepEqual(repeatedInReply([human('start'), say(Q), human('go on'), say('Should E ship before D tonight?')]), []);
  assert.deepEqual(repeatedInReply([human('start'), say(Q)]), []);
  // Two- and one-word lines are not questions to the owner.
  assert.deepEqual(questionLines('ok?\nready now?\nIs the card on the PR?'), ['is the card on the pr']);
});

test('quotes, code, and a list the owner asked for are not repeats', () => {
  const before = [human('start'), say(Q)];
  assert.deepEqual(repeatedInReply([...before, human('what did you ask?'), say(`You asked:\n> ${Q}\nThe answer is 4.`)]), []);
  assert.deepEqual(repeatedInReply([...before, human('show the code'), say(`\`\`\`\n${Q}\n\`\`\``)]), []);
  assert.deepEqual(repeatedInReply([...before, human('what are the open items?'), say(`- ${Q}`)]), []);
  assert.deepEqual(repeatedInReply([...before, human('ask me again in an hour'), say(Q)]), []);
});

test('a dialog the owner never saw, denied by a hook or dismissed, is not asked', () => {
  const rows = [dialog('t1', Q, OPTS), result('t1', 'The user doesn\'t want to proceed', true), human('again')];
  assert.deepEqual(repeatedInDialog(rows, { questions: [{ question: Q, options: OPTS }] }, 't2'), []);
  // With no id from the harness, the newest unanswered dialog is this one, not an earlier ask.
  assert.deepEqual(repeatedInDialog([human('start'), dialog('t2', Q, OPTS)], { questions: [{ question: Q, options: OPTS }] }), []);
  assert.equal(repeatedInDialog([dialog('t1', Q, OPTS), result('t1', 'Keep 3-4'), dialog('t2', Q, OPTS)], { questions: [{ question: Q, options: OPTS }] }).length, 1);
});

test('a dialog cut off by a restart, with no result at all, is not asked (owner, 2026-12-06)', () => {
  const rows = [dialog('t1', Q, OPTS), human('I came back; where is the question?')];
  assert.deepEqual(repeatedInDialog(rows, { questions: [{ question: Q, options: OPTS }] }, 't2'), []);
});

test('two copies of one dialog in one message: the second is a repeat before either is answered (checker on ec889c97)', () => {
  const twice = { type: 'assistant', message: { content: [dialog('t1', Q, OPTS).message.content[0], dialog('t2', Q, OPTS).message.content[0]] } };
  assert.equal(repeatedInDialog([human('start'), twice], { questions: [{ question: Q, options: OPTS }] }, 't2').length, 1);
  // A different message with no answer yet is still not a repeat: it may be a dialog lost to a restart.
  assert.deepEqual(repeatedInDialog([human('start'), dialog('t1', Q, OPTS), dialog('t2', Q, OPTS)], { questions: [{ question: Q, options: OPTS }] }, 't2'), []);
});

test('a dialog is a repeat only with the same question, options and descriptions', () => {
  const rows = [dialog('t1', Q, OPTS), result('t1', 'Keep 3-4'), human('later')];
  assert.equal(repeatedInDialog(rows, { questions: [{ question: Q, options: OPTS }] }, 't2').length, 1);
  // New facts in a description (a merge question at a new head) make it a new question.
  const moved = [{ ...OPTS[0], description: 'about $9 a day' }, OPTS[1]];
  assert.deepEqual(repeatedInDialog(rows, { questions: [{ question: Q, options: moved }] }, 't2'), []);
  assert.deepEqual(repeatedInDialog(rows, { questions: [{ question: `changed: the cap was lifted. ${Q}`, options: OPTS }] }, 't2'), []);
  // The call being checked is already in the transcript; it is not its own repeat.
  assert.deepEqual(repeatedInDialog([human('start'), dialog('t2', Q, OPTS)], { questions: [{ question: Q, options: OPTS }] }, 't2'), []);
});

const run = (payload) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: 'utf8' });
function transcript(rows) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-once-')), 't.jsonl');
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n'));
  return file;
}

test('the hook blocks a repeated reply once, denies a repeated dialog, and fails open', () => {
  const file = transcript([human('start'), say(Q), human('go on'), say(`Still open: ${Q}`)]);
  const stop = run({ hook_event_name: 'Stop', transcript_path: file, stop_hook_active: false });
  assert.equal(JSON.parse(stop.stdout).decision, 'block');
  // The rewrite after a block always ends the turn: never a loop.
  assert.equal(run({ hook_event_name: 'Stop', transcript_path: file, stop_hook_active: true }).stdout, '');
  // The reply the harness hands over is checked even before the transcript has it.
  const early = transcript([human('start'), say(Q), human('go on')]);
  assert.equal(JSON.parse(run({ hook_event_name: 'Stop', transcript_path: early, last_assistant_message: Q }).stdout).decision, 'block');

  const asked = transcript([dialog('t1', Q, OPTS), result('t1', 'Keep 3-4'), human('later'), dialog('t2', Q, OPTS)]);
  const pre = run({ hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_use_id: 't2', transcript_path: asked, tool_input: { questions: [{ question: Q, options: OPTS }] } });
  assert.equal(JSON.parse(pre.stdout).hookSpecificOutput.permissionDecision, 'deny');

  const missing = run({ hook_event_name: 'Stop', transcript_path: '/nonexistent/t.jsonl' });
  assert.equal(missing.status, 0);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /check skipped .* the question was not checked/);
  // Options that are not a list are read as none, never a crash: the same question still repeats.
  const odd = transcript([dialog('t0', Q, 'not a list'), result('t0', 'x'), human('later')]);
  const bad = run({ hook_event_name: 'PreToolUse', tool_use_id: 't9', transcript_path: odd, tool_input: { questions: [{ question: Q, options: 'x' }] } });
  assert.equal(bad.status, 0);
  assert.equal(bad.stderr, '');
  assert.equal(JSON.parse(bad.stdout).hookSpecificOutput.permissionDecision, 'deny');
});
