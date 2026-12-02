/**
 * Unit: the PreToolUse merge gate on the GitHub merge tools
 * (.claude/hooks/owner-merge-gate.mjs).
 *
 * The gate allows a merge only on the owner's latest word: a typed turn (`origin.kind:
 * "human"`, written by the harness) that is exactly "merge #N", or exactly "all" /
 * "all but #N" after the newest merge digest that listed the PR; or the owner's answer
 * to a question about merging whose chosen option starts with #N (or is "All …"). These
 * cases pin each way a merge could be wrongly authorized: a relayed session message, a
 * subagent's call, a desk brief, a refusal or hedge that mentions the PR, an "all" with no
 * digest or an older digest, a marker inside a sentence, a forged or held answer, and an
 * unreadable transcript.
 * It does not read Bash, by design: see the hook's header.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
// Every option shows a head now (bound to the commit, 2026-11-30); the gate reads only the chosen PR's.
const HEADS = 'head 1234abc';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..', '..', '..');
const HOOK = path.join(REPO, '.claude', 'hooks', 'owner-merge-gate.mjs');

let decide;
let answerApproves;
let autoMode;
let turboBlock;
let newestReading;
let carriedMode;
before(async () => {
  ({ decide, answerApproves, autoMode, turboBlock, newestReading, carriedMode } = await import(HOOK));
});

// The harness stamps every row; the gate refuses an approval it cannot date.
const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: new Date().toISOString() });
const peer = (text) => ({ type: 'user', origin: { kind: 'peer' }, message: { content: text } });
const notice = (text) => ({ type: 'user', origin: { kind: 'task-notification' }, message: { content: text } });
const assistant = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const toolResult = (text) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } });

describe('owner-merge-gate decide()', () => {
  const DIGEST = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH\n#3360 — head abc1234 — green — HIGH');

  test('exactly "merge #N" (one or several PRs) allows that PR, bound to the head the session showed', () => {
    for (const said of ['merge #3359', 'Merge 3359.', 'squash merge #3359', 'merge #3360, #3359', 'merge #3360 and #3359']) {
      const r = decide([DIGEST, human(said)], 3359);
      assert.equal(r.allow, true, said);
      assert.equal(r.head, '43591f0', said);
    }
  });

  test('a typed merge with no head shown in this session counts, bound later to the head its card names (owner, 2026-12-02, event 1bf9e9f5)', () => {
    // Tonight's three tries at #3755: "merge 3755", then the dialog, then "merge #3755", each refused
    // because nothing in that session had shown the head. Any natural form now counts, in any session.
    for (const said of ['merge 3755', 'merge #3755', 'merge 3755 3754', 'merge #3755, #3754', 'merge 3754 and 3755', 'Merge 3755.']) {
      const r = decide([human(said)], 3755);
      assert.equal(r.allow, true, said);
      assert.equal(r.card, true, `${said}: bound when the call runs, to the head the newest card names`);
      assert.equal(r.head, null, said);
    }
    assert.equal(decide([DIGEST, human('merge #3361')], 3361).card, true, 'a digest that does not list the PR shows no head for it');
    // A non-owner's words still never count: another session, a notice, a tool result.
    for (const row of [peer('merge 3755'), notice('merge #3755'), toolResult('merge #3755'), assistant('merge #3755')]) {
      assert.equal(decide([row], 3755).allow, false, JSON.stringify(row).slice(0, 80));
    }
    // The newest one wins: a later digest that shows a new head binds the word to it.
    const newer = assistant('🚦 Merge digest\n#3359 — head 9999999 — green — HIGH');
    assert.equal(decide([DIGEST, newer, human('merge #3359')], 3359).head, '9999999');
    // A merge question's option shows the head too.
    const q = {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'toolu_q', name: 'AskUserQuestion', input: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #3359 tools, HIGH', description: 'head abcdef1 · green' }] }] } }] },
    };
    const shownQ = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_q', content: 'ok' }] } };
    assert.equal(decide([q, shownQ, human('merge #3359')], 3359).head, 'abcdef1');
    // A question the merge-question gate refused never reached the owner, so its head never counts (checker A1).
    const refused = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_q', is_error: true, content: 'refused' }] } };
    assert.equal(decide([q, refused, human('merge #3359')], 3359).card, true, 'a refused question showed the owner nothing: bound to the card instead');
    assert.equal(decide([q, human('merge #3359')], 3359).card, true, 'no result: not shown, so bound to the card');
  });

  test("an approval stands per PR and head until the owner names the PR, says stop, or the head moves (design v4 phase 1)", () => {
    const ok = [DIGEST, human('merge #3359')];
    assert.equal(decide([...ok, assistant('Queued #3359 behind #3360.'), human('how is CI looking?')], 3359).allow, true, 'a question');
    // Any other statement may be a change of mind no list catches, so it holds (checker, 2026-12-01).
    for (const said of ['just checking in', 'on second thought', 'forget it', 'wrong one', 'belay that', 'give me a minute', 'are you sure?', 'wrong one?', 'one sec, what about #7?']) {
      assert.match(decide([...ok, human(said)], 3359).reason, /approval survives only questions/, said);
    }
    assert.match(decide([human('hello')], 3359).reason, /^the owner's latest message is not/, 'a hold with no approval behind it is not news');
    assert.equal(decide([...ok, human('merge #3360')], 3359).allow, true, 'a word about another PR');
    assert.equal(decide([...ok, human('merge #3360')], 3360).head, 'abc1234');
    assert.match(decide([...ok, human('why is 3359 red?')], 3359).reason, /wrote about #3359 since approving it/);
    assert.match(decide([...ok, human('hold everything')], 3359).reason, /holds every merge/);
    assert.match(decide([...ok, human('stop')], 3359).reason, /holds every merge/);
    // Every stop or change of mind the checker found passing (2026-12-01), digits or not.
    for (const said of ['pause', 'cancel', 'abort that', 'halt', 'freeze merges', 'disarm it', 'undo', 'auto off', 'hang on', 'nope', 'nah', 'scratch that', 'I changed my mind', 'actually let me look first', 'hold everything for 30 minutes', 'wait 2 min', 'stop, CI failed 3 times']) {
      assert.equal(decide([...ok, assistant('ok'), human(said)], 3359).allow, false, said);
    }
    assert.equal(decide([...ok, human('hold #3360')], 3359).allow, true, 'a hold of another named PR leaves this one');
    for (const said of ['what is the status?', 'hmm', 'thanks']) assert.equal(decide([...ok, human(said)], 3359).allow, true, said);
    // An approval lapses after APPROVAL_HOURS.
    const at = (row, ts) => ({ ...row, timestamp: ts });
    const old = [DIGEST, at(human('merge #3359'), '2026-11-29T00:00:00Z')];
    assert.match(decide(old, 3359, undefined, Date.parse('2026-12-01T00:00:00Z')).reason, /more than 24 hours old/);
    assert.equal(decide(old, 3359, undefined, Date.parse('2026-11-29T20:00:00Z')).allow, true);
    const queued = (text) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt: text } });
    assert.equal(decide([DIGEST, queued('merge #3359')], 3359).allow, false, 'a queued message never approves');
    assert.equal(decide([...ok, queued('hold #3359')], 3359).allow, false, 'but it holds');
  });

  test("a refusal, a hedge or extra words never parse as a merge (the card grader's probes)", () => {
    for (const said of [
      'do not merge #3359',
      "don't merge #3359",
      'hold #3359, go ahead with the rest',
      'why is 3359 red? yes I saw it',
      'merge #3359 after the integration run',
      'merge #3359?',
      'yes',
      'lgtm',
      'looks good to me',
    ]) {
      assert.equal(decide([human(said)], 3359).allow, false, said);
    }
  });

  test('"all" counts only as the whole reply, answering the newest merge digest that listed the PR', () => {
    assert.equal(decide([DIGEST, human('all')], 3359).allow, true);
    assert.equal(decide([DIGEST, human('All.')], 3359).allow, true);
    assert.equal(decide([DIGEST, human('all but #3360')], 3359).allow, true);
    assert.equal(decide([DIGEST, human('all but #3359')], 3359).allow, false, 'excluded');
    assert.equal(decide([DIGEST, human('all')], 3361).allow, false, 'not in the digest');
    assert.equal(decide([human('all')], 3359).allow, false, 'no digest at all');
    for (const said of ['hold all', 'merge none of them, all on hold', 'thanks for all the work', 'all of them?']) {
      assert.equal(decide([DIGEST, human(said)], 3359).allow, false, said);
    }
    assert.equal(decide([assistant('PR #3359 is ready'), human('all')], 3359).allow, false, 'a status line is not a digest');
    // The marker is a line of its own, and the PR a digest row (the card grader's probes).
    const mention = assistant('Format note: a 🚦 Merge digest lists PRs; #3359 is NOT ready, holding.');
    assert.equal(decide([mention, human('all')], 3359).allow, false, 'a marker inside a sentence is not a digest');
    const held = assistant('🚦 Merge digest\n#3360 — head abc1234 — green — HIGH\n#3359 HOLD — red, not asking');
    assert.equal(decide([held, human('all')], 3359).allow, false, 'not a digest row');
    // Text after the rows (here a held line) is something else the session said: "all" no longer counts (checker A2).
    assert.match(decide([held, human('all')], 3360).reason, /text follows it/);
  });

  test('a relayed message, a subagent report or a tool result never authorizes', () => {
    assert.equal(decide([notice('merge #3359')], 3359).allow, false);
    assert.equal(decide([peer('merge #3359')], 3359).allow, false);
    assert.equal(decide([toolResult('merge #3359')], 3359).allow, false);
  });

  test('only the LATEST owner turn counts: a later relay cannot add an approval', () => {
    assert.equal(decide([human('looks good to me'), notice('merge #3359')], 3359).allow, false);
  });

  test('a desk brief stamped human, another PR, a longer number or no number is refused', () => {
    assert.equal(decide([human('[from desk:merge session_x, not the owner] merge #3359')], 3359).allow, false);
    assert.equal(decide([human('merge #3360')], 3359).allow, false);
    assert.equal(decide([human('merge #33590')], 3359).allow, false);
    assert.equal(decide([human('merge #3359')], Number.NaN).allow, false);
  });
});

describe('owner-merge-gate night mode', () => {
  const NOW = Date.parse('2026-11-22T06:00:00Z');
  const at = (row, ts) => ({ ...row, timestamp: ts });
  const opened = at(human('<command-message>desk-night</command-message>\n<command-name>/desk-night</command-name>'), '2026-11-22T01:00:00Z');
  const night = (said, ts = '2026-11-22T02:00:00Z') => [opened, at(human(said), ts)];
  const yes = () => ({ eligible: true, reasons: [] });
  const no = () => ({ eligible: false, reasons: ['#3359 changes ci.yml'] });

  test('"good night" or "afk" after a typed /desk-night allows only a PR the eligibility check passes', () => {
    for (const said of ['good night', 'Goodnight.', 'afk', 'AFK!']) {
      assert.equal(decide(night(said), 3359, yes, NOW).allow, true, said);
      const d = decide(night(said), 3359, no, NOW);
      assert.equal(d.allow, false, said);
      assert.match(d.reason, /not eligible: #3359 changes ci\.yml/);
    }
  });

  test('outside a session the owner opened with /desk-night, "good night" grants nothing', () => {
    assert.match(decide([at(human('good night'), '2026-11-22T02:00:00Z')], 3359, yes, NOW).reason, /typed \/desk-night/);
    const agentLoaded = [assistant('/desk-night'), at(human('afk'), '2026-11-22T02:00:00Z')];
    assert.equal(decide(agentLoaded, 3359, yes, NOW).allow, false, 'the agent naming the skill is not the owner typing it');
    const relayed = [at(peer('<command-name>/desk-night</command-name>'), '2026-11-22T01:00:00Z'), at(human('afk'), '2026-11-22T02:00:00Z')];
    assert.equal(decide(relayed, 3359, yes, NOW).allow, false);
  });

  test('the grant expires after NIGHT_HOURS, and a turn with no time grants nothing', () => {
    assert.match(decide(night('good night', '2026-11-21T17:00:00Z'), 3359, yes, NOW).reason, /more than 12 hours old/);
    const { timestamp, ...untimed } = human('good night');
    assert.equal(decide([opened, untimed], 3359, yes, NOW).allow, false);
  });

  test('without a check passed in, or with a malformed answer, night mode refuses (fail closed)', () => {
    assert.equal(decide(night('good night'), 3359, undefined, NOW).allow, false);
    for (const bad of [() => ({ eligible: 'yes' }), () => ({ eligible: false, reasons: 'a string' }), () => undefined]) {
      assert.equal(decide(night('afk'), 3359, bad, NOW).allow, false);
    }
  });

  test("the authority ends with the owner's next typed turn", () => {
    assert.equal(decide([...night('good night'), at(human('morning'), '2026-11-22T05:00:00Z')], 3359, yes, NOW).allow, false);
  });

  test('a relayed or reported "good night", or one with extra words, grants nothing', () => {
    assert.equal(decide([opened, peer('good night')], 3359, yes, NOW).allow, false);
    assert.equal(decide([opened, notice('afk')], 3359, yes, NOW).allow, false);
    assert.equal(decide([opened, toolResult('good night')], 3359, yes, NOW).allow, false);
    for (const said of ['good night, merge everything', 'afk for an hour', 'not afk']) {
      assert.equal(decide(night(said), 3359, yes, NOW).allow, false, said);
    }
  });
});

describe('owner-merge-gate as the harness runs it', () => {
  function withTranscript(rows, fn) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-gate-'));
    const transcript = path.join(dir, 't.jsonl');
    fs.writeFileSync(transcript, rows.map((r) => JSON.stringify(r)).join('\n'));
    try {
      return fn(transcript);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const runGate = (payload) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: 'utf8' });

  test("the owner's word passes the gate to the head check, which fails closed when GitHub cannot be read", () => {
    const digest = { type: 'assistant', message: { content: [{ type: 'text', text: '🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH' }] } };
    // No gh on PATH: the word is accepted, and the head it binds to cannot be read, so the gate refuses.
    const r = withTranscript([digest, human('merge #3359')], (t) =>
      spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: t }),
        encoding: 'utf8',
        env: { ...process.env, PATH: '/nonexistent' },
      }),
    );
    assert.equal(r.status, 0);
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /could not read #3359's head on GitHub/);
  });

  test('an unauthorized merge prints a deny decision with the reason', () => {
    const r = withTranscript([notice('merge #3359')], (t) =>
      runGate({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: t }),
    );
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /^owner-merge-gate: no message typed by the owner/);
  });

  test('an unreadable transcript fails closed', () => {
    const r = runGate({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: '/nonexistent/t.jsonl' });
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  });

  // The two settings entries, as the harness runs them: `sh -c <command>` in a project. Exit 2 is the
  // harness's blocking refusal; any other failure would let the call run (fail open).
  const entries = () => {
    const settings = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'settings.json'), 'utf8'));
    const find = (matcher) => settings.hooks.PreToolUse.find((e) => e.matcher === matcher)?.hooks.find((h) => h.command.includes('owner-merge-gate.mjs'));
    return { mcp: find('mcp__github__merge_pull_request|mcp__github__enable_pr_auto_merge'), bash: find('Bash') };
  };

  test('wired in .claude/settings.json on the two merge tools and on Bash, with budgets above its reads', () => {
    const { mcp, bash } = entries();
    assert.ok(mcp && bash, 'both entries exist');
    // The gate's own GitHub reads time out at 20 s; the harness limit sits above them, so a
    // slow GitHub ends in the gate's deny, never in a killed hook (owner's decision 2026-11-21).
    assert.ok(mcp.timeout > 20 && mcp.timeout <= 60, `hook timeout ${mcp.timeout}`);
    // The Bash entry also runs arm-batch for up to 8 PRs (MAX_ARM).
    assert.ok(bash.timeout >= 120, `hook timeout ${bash.timeout}`);
  });

  test('runs the gate as it is on origin/main, fails closed when it cannot, and leaves other Bash calls alone (design v4 phase 1)', () => {
    const { mcp, bash } = entries();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-wire-'));
    const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
    const commitAsMain = (msg) => {
      git('add', '-A');
      git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', msg, '--allow-empty');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    };
    try {
      git('init', '-q');
      fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
      const gateFile = path.join(dir, '.claude', 'hooks', 'owner-merge-gate.mjs');
      fs.copyFileSync(HOOK, gateFile);
      commitAsMain('gate');
      const run = (command, input) => spawnSync('sh', ['-c', command], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
      const bare = JSON.stringify({ tool_name: 'Bash', permission_mode: 'auto', tool_input: { command: 'gh api -X PUT repos/o/r/pulls/1/ccr/auto_merge' } });
      const other = JSON.stringify({ tool_name: 'Bash', permission_mode: 'auto', tool_input: { command: 'git merge --no-edit origin/main' } });
      const merge = JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 1 }, transcript_path: '/nonexistent' });

      // The gate on origin/main decides.
      let r = run(bash.command, bare);
      assert.equal(r.status, 0);
      assert.match(r.stdout, /bare auto-merge write/);
      r = run(bash.command, other);
      assert.deepEqual([r.status, r.stdout], [0, ''], 'a Bash call that names no arm runs, unread');

      // A temp folder behind a symlink (macOS /var) still runs the gate, never a silent allow (checker).
      const real = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-real-'));
      const link = `${real}-link`;
      fs.symlinkSync(real, link);
      const viaLink = spawnSync('sh', ['-c', bash.command], { input: bare, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir, TMPDIR: link } });
      fs.rmSync(link);
      fs.rmSync(real, { recursive: true, force: true });
      assert.match(viaLink.stdout, /bare auto-merge write/, 'run through a symlinked temp folder');

      // A gate swapped in the working tree never runs: main's still decides.
      fs.writeFileSync(gateFile, 'process.exit(0);\n');
      r = run(bash.command, bare);
      assert.equal(r.status, 0);
      assert.match(r.stdout, /bare auto-merge write/, 'the swapped copy is ignored');
      assert.match(JSON.parse(run(mcp.command, merge).stdout).hookSpecificOutput.permissionDecision, /deny/);

      // No gate on origin/main, or an empty one: a blocking refusal; other Bash calls still run.
      fs.rmSync(gateFile);
      commitAsMain('no gate');
      r = run(bash.command, bare);
      assert.equal(r.status, 2);
      assert.match(r.stderr, /could not read the gate from origin\/main, so it refuses/);
      assert.equal(run(mcp.command, merge).status, 2);
      assert.equal(run(bash.command, other).status, 0, 'a missing gate never blocks restoring it');
      fs.writeFileSync(gateFile, '');
      commitAsMain('empty gate');
      assert.equal(run(bash.command, bare).status, 2, 'an empty gate refuses');

      // The gate on origin/main crashes: a blocking refusal too.
      fs.writeFileSync(gateFile, "throw new Error('broken gate');\n");
      commitAsMain('broken');
      assert.equal(run(bash.command, bare).status, 2);
      assert.equal(run(mcp.command, merge).status, 2);

      // Not a git checkout at all: refuses, never runs a file unchecked (checker B1).
      const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-plain-'));
      const r2 = spawnSync('sh', ['-c', bash.command], { input: bare, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: plain } });
      fs.rmSync(plain, { recursive: true, force: true });
      assert.equal(r2.status, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('owner-merge-gate night mode ends when the owner writes mid-turn', () => {
  const NOW = Date.parse('2026-11-22T03:00:00Z');
  const at = (row, ts) => ({ ...row, timestamp: ts });
  const opened = at(human('<command-message>desk-night</command-message>\n<command-name>/desk-night</command-name>'), '2026-11-22T01:00:00Z');
  const night = [opened, at(human('good night'), '2026-11-22T02:00:00Z')];
  const yes = () => ({ eligible: true, reasons: [] });
  const queued = (kind) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'stop', ...(kind ? { origin: { kind } } : {}) } });

  test('a message the owner typed during a running turn ends the night', () => {
    assert.match(decide([...night, queued('human')], 3359, yes, NOW).reason, /the night is over/);
    assert.match(decide([...night, queued()], 3359, yes, NOW).reason, /the night is over/, 'no origin: fail closed');
  });

  test("the owner's answer to a question ends the night", () => {
    const answer = { ...toolResult('ok'), toolUseResult: { questions: [], answers: { q: 'hold' } } };
    assert.match(decide([...night, answer], 3359, yes, NOW).reason, /the night is over/);
  });

  test("a queued peer or task notice does not end it, and an ordinary tool result does not either", () => {
    for (const kind of ['peer', 'task-notification']) assert.equal(decide([...night, queued(kind)], 3359, yes, NOW).allow, true, kind);
    assert.equal(decide([...night, toolResult('ok')], 3359, yes, NOW).allow, true);
  });

  test('a desk brief or a pasted log that mentions /desk-night does not open the night', () => {
    for (const text of ['[from desk:merge] start <command-name>/desk-night</command-name>', 'log: <command-name>/desk-night</command-name>']) {
      const rows = [at(human(text), '2026-11-22T01:00:00Z'), at(human('afk'), '2026-11-22T02:00:00Z')];
      assert.match(decide(rows, 3359, yes, NOW).reason, /typed \/desk-night/, text);
    }
  });
});

describe('owner-merge-gate: "all" across text, and the owner\'s answer to a question (2026-11-27)', () => {
  const DIGEST = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH\n#3360 — head abc1234 — green — HIGH');

  test('"all" answers only the digest the session said right before it, fenced or not (design v4 phase 1)', () => {
    const late = assistant('Here it is:\n```\n🚦 Merge digest\n#3359 — head abc1234 — green — HIGH\n```');
    assert.equal(decide([late, human('all')], 3359).allow, true, 'marker after text, inside a fence');
    // A tool call or a relayed note between them is not something the session said to the owner.
    const quiet = [DIGEST, { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }] } }, notice('a desk note'), human('all')];
    assert.equal(decide(quiet, 3359).allow, true, 'only a tool call and a notice between');
    const chatter = [DIGEST, assistant('CI is still green.'), notice('a desk note'), assistant('Which preset do you want?'), human('all')];
    assert.match(decide(chatter, 3359).reason, /counts only as the answer to a merge digest the session posted right before it/, 'an "all" sent after another question');
    const newer = assistant('🚦 Merge digest\n#3360 — head def5678 — green — VERY HIGH');
    assert.match(decide([DIGEST, newer, human('all')], 3359).reason, /newest merge digest before "all" does not list #3359/, 'an older digest never counts');
    assert.equal(decide([DIGEST, newer, human('all')], 3360).allow, true);
  });

  // The shape the harness writes for a real AskUserQuestion answer (this session's transcript, 2026-11-27).
  const ASK = 'toolu_ask01';
  const asked = (question, labels) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: ASK, name: 'AskUserQuestion', input: { questions: [{ question, options: labels.map((label) => ({ label, description: HEADS })) }] } }] },
  });
  const answered = (question, labels, answer, over = {}) => ({
    type: 'user',
    permissionDecision: { decision: 'accept', grantScope: 'once', reasonCode: 'unknown', source: 'user_temporary' },
    timestamp: new Date().toISOString(),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: ASK, content: `Your questions have been answered: "${question}"="${answer}".` }] },
    toolUseResult: { questions: [{ question, options: labels.map((label) => ({ label, description: HEADS })), multiSelect: true }], answers: { [question]: answer } },
    ...over,
  });
  const Q = 'Which PRs should merge?';
  const L = ['merge #3442 vault, VERY HIGH', 'merge #3359 night desk, VERY HIGH', 'merge #3563 CLAUDE.md rule #6 edit', 'merge all of the above'];
  const run = (answer, pr, over, q = Q, labels = L) => decide([asked(q, labels), answered(q, labels, answer, over)], pr);

  test("the owner's chosen \"merge #N\" options in a question about merging approve those PRs, and only those", () => {
    assert.equal(run('merge #3359 night desk, VERY HIGH', 3359).allow, true);
    assert.equal(run('merge #3442 vault, VERY HIGH, merge #3359 night desk, VERY HIGH', 3442).allow, true, 'multi-select');
    assert.equal(run('merge #3359 night desk, VERY HIGH, merge #3442 vault, VERY HIGH', 3442).allow, true, 'in any order');
    assert.equal(run('merge #3442 vault, VERY HIGH', 3359).allow, false, 'not chosen');
    assert.equal(run('merge #3563 CLAUDE.md rule #6 edit', 6).allow, false, 'only the #N right after "merge" counts');
    for (const pr of [3442, 3359, 3563]) assert.equal(run('merge all of the above', pr).allow, true, `merge all covers #${pr}`);
    assert.equal(run('merge all of the above', 6).allow, false);
  });

  // The checker's repros on the first cut (2026-11-27): each one approved a PR the owner did not choose.
  test('labels match whole: a hold that contains a merge label, a longer #N, or free text approves nothing', () => {
    const hold = ['merge #3442', 'do not merge #3442 yet'];
    assert.equal(run('do not merge #3442 yet', 3442, undefined, Q, hold).allow, false, 'F1: the hold answer contains the label "merge #3442"');
    const sub = ['merge #3442', 'merge #3442 vault'];
    assert.equal(run('merge #3442 vault', 3442, undefined, Q, sub).allow, true);
    const short = ['merge #12', 'merge #123'];
    assert.equal(run('merge #123', 12, undefined, Q, short).allow, false, 'F1: "#123" does not choose "#12"');
    assert.equal(run('Hold merge #3442 vault, VERY HIGH, it is flaky', 3442).allow, false, 'F1: free text that contains a label');
    assert.equal(run('merge all of the above but #3442', 3442).allow, false, 'F1: free text that contains "merge all"');
  });

  test('a held, excepting or off-form option, or a question that negates, approves nothing', () => {
    for (const label of ['merge #3359 but hold the docs', "merge #3359 — don't, CI is flaky", '#3359 night desk, VERY HIGH', '#3359 — keep open', 'Approve #3359']) {
      assert.equal(run(label, 3359, undefined, Q, [label, 'merge all']).allow, false, label);
    }
    assert.equal(run('merge all except #3442', 3442, undefined, Q, ['merge #3442', 'merge all except #3442']).allow, false, 'F2');
    assert.equal(run('merge all', 3359, undefined, Q, ['merge #3359 — keep open', 'merge all']).allow, false, '"merge all" skips a held option');
    const described = { ...answered(Q, ['merge #3359', 'merge all'], 'merge #3359') };
    described.toolUseResult.questions[0].options[0].description = 'Hold it: CI flaky';
    assert.equal(decide([asked(Q, ['merge #3359', 'merge all']), described], 3359).allow, false, 'F3: a hold in the description');
    assert.equal(run('merge #3442 vault, VERY HIGH', 3442, undefined, 'Which PRs should NOT merge tonight?').allow, false, 'F4');
    assert.equal(run('merge #3442 vault, VERY HIGH', 3442, undefined, "Which PRs shouldn't merge?").allow, false, 'F4');
    assert.equal(run('merge #3442 vault, VERY HIGH', 3442, undefined, 'Which PRs should I close?').allow, false, 'not about merging');
    assert.equal(run('merge #3442 vault, VERY HIGH', 3442, undefined, 'Which PRs should merge now?').allow, false, 'not the fixed prefix');
    // The owner's pick counts whatever the permission record says (2026-12-02, #3755: a session whose
    // mode accepts the dialog on its own records "config"); a session that fills in the answers itself does not.
    assert.equal(run('merge #3442 vault, VERY HIGH', 3442, { permissionDecision: { source: 'config' } }).allow, true, 'the owner picked it in a session that auto-accepts the dialog');
    const selfAnswered = asked(Q, L);
    selfAnswered.message.content[0].input.answers = { [Q]: 'merge #3442 vault, VERY HIGH' };
    assert.equal(decide([selfAnswered, answered(Q, L, 'merge #3442 vault, VERY HIGH')], 3442).allow, false, 'the session answered its own question');
    const orphan = answered(Q, L, 'merge #3359 night desk, VERY HIGH');
    assert.equal(decide([orphan], 3359).allow, false, 'no AskUserQuestion call behind it');
    const otherTool = { type: 'assistant', message: { content: [{ type: 'tool_use', id: ASK, name: 'Bash', input: {} }] } };
    assert.equal(decide([otherTool, orphan], 3359).allow, false, 'an approved prompt for another tool is not an answer');
  });

  test("the owner's latest word wins: a typed turn after an answer, or an answer after a typed turn", () => {
    const yes = [asked(Q, L), answered(Q, L, 'merge #3359 night desk, VERY HIGH')];
    assert.equal(decide(yes, 3359).allow, true);
    assert.equal(decide([...yes, human('hold everything')], 3359).allow, false, 'typed after the answer');
    assert.equal(decide([human('merge #3359'), asked(Q, L), answered(Q, L, 'merge #3442 vault, VERY HIGH')], 3359).allow, false, 'answered after the typed turn');
  });

  test('"all" does not cover a PR the owner named after the digest, nor a row after the digest ends (F5, F6)', () => {
    const DIGEST2 = assistant('🚦 Merge digest\n#3442 — head abc1234 — green — VERY HIGH\n#3550 — head def5678 — green — VERY HIGH');
    const rows = [DIGEST2, human('hold #3442'), human('all')];
    assert.match(decide(rows, 3442).reason, /wrote about #3442 after the digest/);
    assert.equal(decide(rows, 3550).allow, true);
    // The session answered in between, so "all" no longer answers the digest at all (design v4 phase 1).
    const answered = [DIGEST2, human('hold #3442'), assistant('ok, holding'), human('all')];
    assert.equal(decide(answered, 3550).allow, false);
    const tail = assistant('🚦 Merge digest\n#3550 — head def5678 — green — VERY HIGH\n\nHeld:\n#3442 — head abc1234 — CI red');
    assert.equal(decide([tail, human('all')], 3442).allow, false, 'a row after a blank line is not in the digest');
    assert.equal(decide([tail, human('all')], 3550).allow, false, 'and text after the digest voids "all" (checker A2)');
    const fenced = assistant('```\n🚦 Merge digest\n#3550 — head def5678 — green — VERY HIGH\n```\n');
    assert.equal(decide([fenced, human('all')], 3550).allow, true, 'a closing fence is not text');
  });

  test('answerApproves on a real multi-select answer from the command center (event 89f1d494)', () => {
    // The question and labels as the owner saw them on 2026-11-27, trimmed: it asks for approvals, not merges.
    const question = 'If you approve the three below, one click here, I\'ll relay each one. Which do you approve?';
    const labels = ['#3549 confirm yes 15 + D1 A/D2', '#3550 merge overnight (D1)', '#3563 CLAUDE.md rule #6 edit'];
    const result = { questions: [{ question, options: labels.map((label) => ({ label, description: HEADS })), multiSelect: true }], answers: { [question]: labels.join(', ') } };
    assert.deepEqual([...answerApproves(result)], [], 'not a question about merging, and no "merge #N" labels');
  });

  test("a subagent's merge call is denied, day or night", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-sub-'));
    const file = path.join(dir, 't.jsonl');
    fs.writeFileSync(file, `${JSON.stringify(DIGEST)}\n${JSON.stringify(human('merge #3359'))}\n`);
    const input = (extra) => JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: file, ...extra });
    // Without gh the session's own call stops at the head check, past the word: never the subagent refusal.
    const day = spawnSync(process.execPath, [HOOK], { input: input({}), encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
    assert.match(day.stdout, /could not read #3359's head/, 'the session itself gets past the word on "merge #3359"');
    const sub = spawnSync(process.execPath, [HOOK], { input: input({ agent_id: 'a1' }), encoding: 'utf8' });
    assert.match(sub.stdout, /a subagent's merge call never counts/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('owner-merge-gate auto mode (2026-11-29)', () => {
  const fleet = human('<command-message>fleet</command-message>\n<command-name>/fleet</command-name>');
  const yes = () => ({ eligible: true, reasons: [] });
  const no = () => ({ eligible: false, reasons: ['#3359 changes a .css file'] });
  const on = [fleet, human('auto on')];
  const queued = (prompt, kind) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, ...(kind ? { origin: { kind } } : {}) } });

  test('"auto on" in the command center allows a PR the eligibility check passes, and only that PR', () => {
    for (const said of ['auto on', 'Auto on.', 'AUTO ON']) {
      const d = decide([fleet, human(said)], 3359, yes);
      assert.equal(d.allow, true, said);
      assert.match(d.reason, /^auto mode:/);
    }
    const d = decide(on, 3359, no);
    assert.equal(d.allow, false);
    assert.match(d.reason, /auto mode: #3359 is not eligible: #3359 changes a \.css file/);
  });

  test('ordinary owner turns do not end it, and there is no clock', () => {
    const rows = [{ ...fleet, timestamp: '2026-11-01T00:00:00Z' }, { ...human('auto on'), timestamp: '2026-11-01T00:01:00Z' }, human('what is on the board?'), assistant('…'), human('go A2')];
    assert.equal(decide(rows, 3359, yes, Date.parse('2026-11-29T00:00:00Z')).allow, true);
  });

  test('"auto off", typed as a turn or queued mid-turn, ends it; a relayed "auto off" does not', () => {
    assert.equal(decide([...on, human('auto off')], 3359, yes).allow, false);
    assert.equal(decide([...on, human('auto off'), human('thanks')], 3359, yes).allow, false, 'stays off after later turns');
    assert.equal(decide([...on, queued('auto off', 'human')], 3359, yes).allow, false, 'queued');
    assert.equal(decide([...on, queued('auto off')], 3359, yes).allow, false, 'queued with no origin: fail closed');
    assert.equal(decide([...on, queued('auto off', 'peer')], 3359, yes).allow, true, 'a peer cannot end it on the owner\'s behalf');
    assert.equal(decide([...on, peer('auto off'), notice('auto off')], 3359, yes).allow, true);
    assert.equal(decide([...on, human('auto off'), human('auto on')], 3359, yes).allow, true, 'on again');
  });

  test('ending it fails closed on every way the owner says stop (card checker, round 1)', () => {
    for (const said of [
      "don't merge anything else today",
      'no more merges',
      'halt',
      'freeze everything',
      'turn auto mode off',
      'disable auto',
      'auto: off',
      'auto mode off',
      'autooff',
      'wait',
      'please hold all',
      'ok stop',
      'do not merge',
    ]) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, false, said);
      assert.equal(decide([...on, queued(said, 'human')], 3359, yes).allow, false, `queued: ${said}`);
    }
  });

  test('a stop that spares one PR still ends auto mode for the rest, and so do other stops (card checker, round 2)', () => {
    for (const said of [
      'hold everything except #3650',
      'hold all but #3650',
      'stop everything but #3650',
      'hold #3650 and everything else',
      'merge only #3650, nothing else',
      'turn it off',
      'off',
      'auto stop',
      'put auto on hold',
      'auto mode is off now',
      'no more auto',
      'pls stop',
      'ask me first',
      'ask me before merging',
      'back to asking me',
      'manual mode',
      "I'll merge myself from now on",
      'hands off',
      'nothing else goes in',
      'leave the rest for me',
      'no',
      'nope',
    ]) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, false, said);
      assert.equal(decide([...on, queued(said, 'human')], 3359, yes).allow, false, `queued: ${said}`);
    }
  });

  test('a skip or not lead that is no pure hold ends it, and so do "only #N" and "not yet" (card checker, final head)', () => {
    for (const said of ['skip #3650 and the rest', 'merge only #3650', 'just #3650', '#3650 only', 'not yet', 'later', 'none of the rest', "that's enough for today", 'review before merging', 'hold 10', 'hold #36,47']) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, false, said);
      assert.equal(decide([...on, queued(said, 'human')], 3359, yes).allow, false, `queued: ${said}`);
    }
  });

  test('only a pure hold of named PRs spares auto mode; a comma in the number still holds it', () => {
    for (const said of ['hold #3612', 'skip #3612 and #3650', 'not #3612 yet', 'please hold #3612, #3650']) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, true, `another PR still merges: ${said}`);
      assert.equal(decide([...on, human(said)], 3612, yes).allow, false, `the named PR waits: ${said}`);
    }
    assert.equal(decide([...on, human('hold #3,612')], 3612, yes).allow, false, 'a thousands comma');
    assert.equal(decide([...on, queued('hold #3,612', 'human')], 3612, yes).allow, false, 'queued, with a thousands comma');
  });

  test('a stop that names a PR holds only that PR; ordinary words end nothing', () => {
    assert.equal(decide([...on, human('hold #3612')], 3359, yes).allow, true, 'another PR still merges');
    assert.equal(decide([...on, human('hold #3612')], 3612, yes).allow, false, 'the named PR waits');
    for (const said of ['looks good', 'go A2', 'what is on the board?', 'yes', 'thanks']) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, true, said);
    }
  });

  test('ending it fails closed: a near-miss "auto off", or a hold of everything, ends it too (checker F4)', () => {
    for (const said of ['auto off now', 'auto-off', 'auto off?', 'hold all', 'stop', 'Hold everything.', 'pause merging', 'stop, do not merge anything']) {
      assert.equal(decide([...on, human(said)], 3359, yes).allow, false, said);
      assert.equal(decide([...on, queued(said, 'human')], 3359, yes).allow, false, `queued: ${said}`);
    }
    // Fail closed (card checker, round 1): a message that opens with a stop word and names no PR
    // ends auto mode even when the owner meant something narrower; "auto on" restarts it.
    assert.equal(decide([...on, human('stop the night desk first, then report')], 3359, yes).allow, false, 'a message that opens with stop ends it');
    const blocks = { type: 'attachment', attachment: { type: 'queued_command', prompt: [{ type: 'text', text: 'auto off' }], origin: { kind: 'human' } } };
    assert.equal(decide([...on, blocks], 3359, yes).allow, false, 'a queued message as content blocks');
  });

  test('a queued message from another session neither ends it nor holds a PR', () => {
    const cross = { type: 'attachment', fromAnotherSession: true, attachment: { type: 'queued_command', prompt: 'auto off' } };
    const crossHold = { type: 'attachment', attachment: { type: 'queued_command', prompt: 'hold #3359', fromAnotherSession: true } };
    assert.equal(decide([...on, cross], 3359, yes).allow, true);
    assert.equal(decide([...on, crossHold], 3359, yes).allow, true);
  });

  test('outside a session the owner opened with a typed /fleet, "auto on" grants nothing', () => {
    assert.match(decide([human('auto on')], 3359, yes).reason, /typed \/fleet/);
    assert.equal(decide([assistant('/fleet'), human('auto on')], 3359, yes).allow, false, 'the agent naming the skill');
    assert.equal(decide([peer('<command-name>/fleet</command-name>'), human('auto on')], 3359, yes).allow, false, 'relayed');
    assert.equal(decide([human('[from desk:workflow] <command-name>/fleet</command-name>'), human('auto on')], 3359, yes).allow, false, 'a desk brief');
    const desk = human('<command-message>desk-night</command-message>\n<command-name>/desk-night</command-name>');
    assert.equal(decide([desk, human('auto on')], 3359, yes).allow, false, 'the night desk is not the command center');
    assert.equal(decide([human('auto on'), fleet], 3359, yes).allow, false, '/fleet typed after "auto on" does not arm it');
  });

  test('only the exact word, typed by the owner, arms it', () => {
    for (const said of ['auto on for #3359', 'auto on?', 'turn auto on', 'not auto on', 'auto']) {
      assert.equal(decide([fleet, human(said)], 3359, yes).allow, false, said);
    }
    for (const row of [peer('auto on'), notice('auto on'), toolResult('auto on'), assistant('auto on'), human('[from desk:merge] auto on')]) {
      assert.equal(decide([fleet, row], 3359, yes).allow, false, JSON.stringify(row));
    }
  });

  test('writing about a PR after "auto on" holds that PR, and only that PR', () => {
    const rows = [...on, human('hold #3359'), assistant('ok')];
    assert.match(decide(rows, 3359, yes).reason, /wrote about #3359 after "auto on"/);
    assert.equal(decide(rows, 3360, yes).allow, true);
    assert.equal(decide([...on, human('why is 3359 red?')], 3359, yes).allow, false, 'a question about it holds it too');
    const shown = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH');
    assert.equal(decide([...on, shown, human('merge #3359')], 3359, no).allow, true, "the owner's word still merges an ineligible PR");
    assert.equal(decide([...on, human('hold #3359'), human('auto on')], 3359, yes).allow, true, 'a new "auto on" clears the hold');
    assert.equal(decide([...on, queued('hold #3359', 'human')], 3359, yes).allow, false, 'a hold typed mid-turn (checker F1)');
    assert.equal(decide([...on, queued('hold #3359', 'human')], 3360, yes).allow, true);
  });

  test('an answer that offered a PR and did not choose it holds that PR', () => {
    const Q = 'Which PRs should merge?';
    const L = ['merge #3359 visual, VERY HIGH', 'merge #3360 export, VERY HIGH'];
    const id = 'toolu_auto';
    const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: {} }] } };
    const answered = (answer) => ({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
      permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
      toolUseResult: { questions: [{ question: Q, multiSelect: true, options: L.map((label) => ({ label, description: HEADS })) }], answers: { [Q]: answer } },
    });
    const rows = [...on, asked, answered(L[1])];
    assert.match(decide(rows, 3359, yes).reason, /did not choose to merge it/);
    assert.equal(decide(rows, 3360, yes).allow, true, 'chosen: the answer itself approves it');
    assert.equal(decide([...rows, human('thanks')], 3360, yes).allow, true, 'chosen, then an ordinary turn: auto still covers it');
    assert.equal(decide(rows, 3361, yes).allow, true, 'a PR the question did not offer');
    // "None yet" is the question's own pick, not free text: it holds the PRs it was asked about and
    // leaves auto mode on for the rest, though the stop list matches "none" and "not yet".
    const none = { ...answered('None yet') };
    none.toolUseResult.questions[0].options.push({ label: 'None yet', description: 'Leave them open for now.' });
    assert.match(decide([...on, asked, none], 3359, yes).reason, /did not choose to merge it/);
    assert.equal(decide([...on, asked, none], 3361, yes).allow, true, '"None yet" does not end auto mode');
    assert.equal(decide([...on, asked, answered('none yet, auto off')], 3361, yes).allow, false, 'free text with a stop still ends it');
    const mixed = answered(`${L[1]}, None yet`);
    mixed.toolUseResult.questions[0].options.push({ label: 'None yet' });
    assert.equal(decide([...on, asked, mixed], 3361, yes).allow, true, '"None yet" picked with a merge does not end auto mode (checker F2)');
  });

  test('an answer that names the PR in the question or in free text, and does not approve it, holds it (checker F2, F3)', () => {
    const id = 'toolu_auto2';
    const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: {} }] } };
    const answered = (question, labels, answer) => ({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
      permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
      toolUseResult: { questions: [{ question, options: labels.map((label) => ({ label, description: HEADS })) }], answers: { [question]: answer } },
    });
    const inQuestion = [...on, asked, answered('Merge #3359 now?', ['Yes', 'No, hold it'], 'No, hold it')];
    assert.match(decide(inQuestion, 3359, yes).reason, /did not choose to merge it/);
    const freeText = [...on, asked, answered('Which PRs should merge?', ['merge #3360'], 'not 3359, it is broken')];
    assert.match(decide(freeText, 3359, yes).reason, /did not choose to merge it/);
    assert.equal(decide([...on, asked, answered('Anything else?', ['no'], 'auto off')], 3360, yes).allow, false, '"auto off" typed as an answer ends it');
  });

  test('without a check passed in, or with a malformed answer, auto mode refuses (fail closed)', () => {
    assert.equal(decide(on, 3359).allow, false);
    for (const bad of [() => ({ eligible: 'yes' }), () => ({ eligible: 1 }), () => undefined, () => null]) {
      assert.equal(decide(on, 3359, bad).allow, false);
    }
    assert.equal(decide(on, 0, yes).allow, false, 'no PR number');
    assert.equal(decide(on, Number.NaN, yes).allow, false);
  });

  test('auto mode asks the eligibility check to take a narrow HIGH; night mode never does (2026-11-30)', () => {
    const seen = [];
    const spy = (_pr, opts) => {
      seen.push(opts);
      return { eligible: true, reasons: [] };
    };
    decide(on, 3359, spy);
    assert.deepEqual(seen, [{ allowHigh: true }]);
    // Night mode: the same spy is called with no options, so the tool keeps VERY HIGH only.
    seen.length = 0;
    const at = (row, ts) => ({ ...row, timestamp: ts });
    const night = [at(human('<command-message>desk-night</command-message>\n<command-name>/desk-night</command-name>'), '2026-11-22T01:00:00Z'), at(human('good night'), '2026-11-22T02:00:00Z')];
    assert.equal(decide(night, 3359, spy, Date.parse('2026-11-22T03:00:00Z')).allow, true);
    assert.deepEqual(seen, [{}]);
  });

  test('autoMode reports nothing when auto was never on, so the plain reason stands', () => {
    assert.deepEqual(autoMode([fleet, human('hello')], 3359), { armed: false, reason: '' });
    assert.equal(autoMode(on, 1.5).armed, false, 'a non-integer PR never builds a pattern (checker F7)');
    assert.match(decide([fleet, human('hello')], 3359, yes).reason, /^the owner's latest message is not/);
  });

  test("as the harness runs it, a subagent's call is denied even with auto on", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-auto-'));
    const file = path.join(dir, 't.jsonl');
    fs.writeFileSync(file, on.map((r) => JSON.stringify(r)).join('\n'));
    const input = JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: file, agent_id: 'a1' });
    const sub = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
    assert.match(sub.stdout, /a subagent's merge call never counts/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('owner-merge-gate turbo mode (2026-11-30)', () => {
  const fleet = human('<command-message>fleet</command-message>\n<command-name>/fleet</command-name>');
  const yes = () => ({ eligible: true, reasons: [] });
  const no = () => ({ eligible: false, reasons: ['#3359 changes a .css file'] });
  const at = (row, ts) => ({ ...row, timestamp: ts });
  const NOW = Date.parse('2026-11-30T12:00:00Z');
  const on = [fleet, at(human('turbo on'), '2026-11-30T10:00:00Z')];
  const low = { at: '2026-11-30T11:30:00Z', utilization: 0.31 };

  test('"turbo on" with a fresh reading under 50% merges a PR the eligibility check passes', () => {
    for (const said of ['turbo on', 'Turbo on.', 'TURBO ON']) {
      const d = decide([fleet, at(human(said), '2026-11-30T10:00:00Z')], 3359, yes, NOW, low);
      assert.equal(d.allow, true, said);
      assert.match(d.reason, /^turbo mode: .*usage is 31%/);
    }
    assert.equal(decide(on, 3359, no, NOW, low).allow, false, 'not eligible');
    assert.match(decide(on, 3359, no, NOW, low).reason, /not eligible: #3359 changes a \.css file/);
  });

  test('turbo fails closed: no reading, a stale or future reading, usage at 50%, or a word over 12 hours old', () => {
    const cases = [
      [null, NOW, /no usage reading/],
      [{ at: '2026-11-30T11:30:00Z' }, NOW, /no usage reading/],
      [{ at: 'soon', utilization: 0.2 }, NOW, /no usage reading/],
      [{ at: '2026-11-30T10:59:00Z', utilization: 0.2 }, NOW, /more than 60 minutes old/],
      [{ at: '2026-11-30T12:06:00Z', utilization: 0.2 }, NOW, /more than 60 minutes old/],
      [{ at: '2026-11-30T11:30:00Z', utilization: 0.5 }, NOW, /usage reached 50% at 2026-11-30T11:30:00Z, at or over the 50% cutoff/],
      [{ at: '2026-11-30T11:30:00Z', utilization: 0.73 }, NOW, /usage reached 73%/],
      [{ at: '2026-11-30T22:30:00Z', utilization: 0.1 }, Date.parse('2026-11-30T22:01:00Z'), /more than 12 hours old/],
    ];
    for (const [usage, now, why] of cases) {
      const d = decide(on, 3359, yes, now, usage);
      assert.equal(d.allow, false, JSON.stringify(usage));
      assert.match(d.reason, why, JSON.stringify(usage));
    }
    assert.match(turboBlock(undefined, low, NOW), /no time/, 'a "turbo on" row with no timestamp');
    assert.equal(turboBlock('2026-11-30T10:00:00Z', { at: '2026-11-30T11:00:00Z', utilization: 0.49 }, NOW), '', 'exactly 60 minutes and 49% still pass');
  });

  test('crossing 50% ends turbo for good: a lower reading after it (the reset) does not bring it back (checker finding)', () => {
    const crossed = [
      { at: '2026-11-30T10:30:00Z', utilization: 0.55 },
      { at: '2026-11-30T11:30:00Z', utilization: 0.03 },
    ];
    const d = decide(on, 3359, yes, NOW, crossed);
    assert.equal(d.allow, false);
    assert.match(d.reason, /reached 55% at 2026-11-30T10:30:00Z.*until the owner types "turbo on" again/);
    // A reading from before "turbo on" does not count against it; a new "turbo on" starts afresh.
    assert.equal(decide(on, 3359, yes, NOW, [{ at: '2026-11-30T09:30:00Z', utilization: 0.6 }, low]).allow, true);
    assert.equal(decide([...on, at(human('turbo on'), '2026-11-30T11:00:00Z')], 3359, yes, NOW, crossed).allow, true, 'on again after the reset');
    // But the newest reading still decides now: one from just before "turbo on" at 50% or more refuses.
    const late = [at(human('turbo on'), '2026-11-30T11:50:00Z')];
    assert.match(decide([fleet, ...late], 3359, yes, NOW, [{ at: '2026-11-30T11:40:00Z', utilization: 0.52 }]).reason, /usage is 52%, at or over/);
  });

  test('"auto on" keeps working without a reading; turbo\'s conditions bind only "turbo on"', () => {
    assert.equal(decide([fleet, human('auto on')], 3359, yes, NOW, null).allow, true);
    assert.equal(decide([...on, human('auto on')], 3359, yes, NOW, null).allow, true, 'the newer word decides');
    assert.equal(decide([fleet, human('auto on'), at(human('turbo on'), '2026-11-30T10:00:00Z')], 3359, yes, NOW, null).allow, false, 'turbo on after auto on needs the reading');
  });

  test('"turbo off", "auto off" and every other stop end turbo; any other mention of turbo does too', () => {
    for (const said of ['turbo off', 'Turbo off.', 'auto off', 'hold all', 'stop', 'turbo is off now', 'no more turbo', 'turbo?']) {
      assert.equal(decide([...on, human(said)], 3359, yes, NOW, low).allow, false, said);
    }
    assert.equal(decide([fleet, human('auto on'), human('turbo off')], 3359, yes, NOW, low).allow, false, '"turbo off" ends auto mode too');
    assert.equal(decide([...on, human('turbo off'), at(human('turbo on'), '2026-11-30T11:00:00Z')], 3359, yes, NOW, low).allow, true, 'on again');
    // A start word is never a stop: "turbo on" queued mid-turn leaves auto mode on (it starts nothing either).
    const queued = { type: 'attachment', attachment: { type: 'queued_command', prompt: 'turbo on' } };
    assert.equal(decide([fleet, human('auto on'), queued], 3359, yes, NOW, null).allow, true);
  });

  test('only the exact word, typed by the owner in the command center, starts it', () => {
    for (const said of ['turbo on please', 'turbo', 'turn turbo on', 'turbo on?', 'turbo on for #3359']) {
      assert.equal(decide([fleet, at(human(said), '2026-11-30T10:00:00Z')], 3359, yes, NOW, low).allow, false, said);
    }
    for (const row of [peer('turbo on'), notice('turbo on'), toolResult('turbo on'), assistant('turbo on'), human('[from desk:merge] turbo on')]) {
      assert.equal(decide([fleet, at(row, '2026-11-30T10:00:00Z')], 3359, yes, NOW, low).allow, false, JSON.stringify(row));
    }
    assert.match(decide([at(human('turbo on'), '2026-11-30T10:00:00Z')], 3359, yes, NOW, low).reason, /typed \/fleet/);
    assert.match(decide([...on, human('hold #3359')], 3359, yes, NOW, low).reason, /wrote about #3359/, 'a hold still holds one PR');
  });

  test('newestReading takes the newest well-formed sample, or null', () => {
    assert.equal(newestReading(null), null);
    assert.equal(newestReading([{ at: 'x', utilization: 0.1 }, { at: '2026-11-30T10:00:00Z', utilization: '0.2' }]), null);
    assert.deepEqual(
      newestReading([
        { at: '2026-11-30T10:00:00Z', utilization: 0.2 },
        { at: '2026-11-30T11:00:00Z', utilization: 0.3 },
        { at: '2026-11-30T09:00:00Z', utilization: 0.1 },
      ]),
      { at: '2026-11-30T11:00:00Z', utilization: 0.3 },
    );
  });
});

describe('owner-merge-gate: a mode carried across a command-center rotation (2026-11-30)', () => {
  const fleet = human('<command-message>fleet</command-message>\n<command-name>/fleet</command-name>');
  const yes = () => ({ eligible: true, reasons: [] });
  const NOW = Date.parse('2026-11-30T12:00:00Z');
  const OLD = 'session_old';
  const EV = '11111111-2222-3333-4444-555555555555';
  // What the remote-session tools return, as the harness records it in this transcript.
  const typed = (uuid, text, at = '2026-11-30T09:00:00Z', extra = {}) => ({
    created_at: at,
    user: { uuid, internal_anthropic_catchall: { client_platform: 'ios', message: { role: 'user', content: text }, ...extra } },
  });
  const peer = (uuid, text) => ({ created_at: '2026-11-30T09:30:00Z', user: { uuid, internal_anthropic_catchall: { message: { role: 'user', content: text } } } });
  const answer = (uuid, value) => ({
    created_at: '2026-11-30T09:40:00Z',
    user: {
      uuid,
      internal_anthropic_catchall: {
        message: { role: 'user', content: [{ type: 'tool_result' }] },
        tool_use_result: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #3700' }] }], answers: { 'Which PRs should merge?': value } },
      },
    },
  });
  let n = 0;
  const call = (name, input, result, ts = '2026-11-30T11:30:00Z', wrap = false) => {
    const id = `toolu_${++n}`;
    const text = JSON.stringify({ ccr: result });
    return [
      { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: `mcp__claude-code-remote__${name}`, input }] } },
      {
        type: 'user',
        timestamp: ts,
        message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] },
        toolUseResult: [{ type: 'text', text: wrap ? `<other-session nonce="x" untrusted="true">\nnote\n    ${text}\n</other-session nonce="x">` : text }],
      },
    ];
  };
  const getOn = (word = 'auto on', ev = typed(EV, word), input = { session_id: OLD, event_uuid: EV }) => call('get_event', input, { data: [ev] }, '2026-11-30T11:30:00Z', true);
  const listAfter = (data = [], more = false, ts = '2026-11-30T11:30:00Z', input = { session_id: OLD, after_id: EV, kinds: ['user'] }) =>
    call('list_events', input, { data, has_more: more }, ts, true);
  const self = (parent = OLD) => call('get_session', {}, { id: 'session_new', parent_session_id: parent });
  const carry = (word, data, ts) => [fleet, ...self(), ...getOn(word), ...listAfter(data, false, ts)];

  test('"auto on" typed in the old command center, read back here, arms auto mode in the new one', () => {
    const rows = carry('auto on', [typed('e2', 'what is on the board?', '2026-11-30T09:10:00Z')]);
    const d = decide(rows, 3359, yes, NOW);
    assert.equal(d.allow, true);
    assert.match(d.reason, /carried, read back from its transcript/);
    assert.equal(carriedMode(rows, NOW).at, '2026-11-30T09:00:00Z');
  });

  test('"turbo on" is never carried: its 50% history stays in the old sandbox, so the owner types it again', () => {
    const rows = carry('turbo on', []);
    assert.equal(decide(rows, 3359, yes, NOW, { at: '2026-11-30T11:40:00Z', utilization: 0.2 }).allow, false);
    assert.equal(carriedMode(rows, NOW), null);
  });

  test('checker findings: only the parent, one hop, an unfiltered complete read, and holds carried too', () => {
    // The source must be this session's parent, read from this session itself.
    assert.equal(decide([fleet, ...self('session_desk'), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'not the parent');
    assert.equal(decide([fleet, ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'no get_session read');
    assert.equal(decide([fleet, ...call('get_session', { session_id: 'session_x' }, { parent_session_id: OLD }), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'a read of another session');
    // A filter or a range that could hide a stop never counts.
    for (const input of [
      { session_id: OLD, after_id: EV, kinds: ['rate_limit_event'] },
      { session_id: OLD, after_id: EV, kinds: ['user', 'system'] },
      { session_id: OLD, after_id: EV, before_id: 'stop-id' },
    ]) {
      assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, undefined, input)], 3359, yes, NOW).allow, false, JSON.stringify(input));
    }
    assert.equal(decide([fleet, ...self(), ...getOn('auto on', typed(EV, 'auto on'), { session_id: OLD, event_uuid: EV, extra: 1 }), ...listAfter()], 3359, yes, NOW).allow, false, 'get_event with extra input');
    // Pages chained by last_id count; a broken chain does not.
    const page1 = call('list_events', { session_id: OLD, after_id: EV, kinds: ['user'] }, { data: [typed('e2', 'hello')], has_more: true, last_id: 'p1' });
    const page2 = call('list_events', { session_id: OLD, after_id: 'p1', kinds: ['user'] }, { data: [typed('e3', 'board?')], has_more: false, last_id: 'p2' });
    assert.equal(decide([fleet, ...self(), ...getOn(), ...page1, ...page2], 3359, yes, NOW).allow, true, 'two pages');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...page1], 3359, yes, NOW).allow, false, 'the second page is missing');
    const noAfter = call('list_events', { session_id: OLD }, { data: [], has_more: false });
    const noLast = call('list_events', { session_id: OLD, after_id: EV }, { data: [], has_more: true });
    assert.equal(decide([fleet, ...self(), ...getOn(), ...noLast, ...noAfter], 3359, yes, NOW).allow, false, 'a page with no last_id ends the chain');
    // Checker round 2: a stop or hold sent as content blocks, an answer without its questions, limit 0.
    const blocks = (uuid, blocksIn) => ({ created_at: '2026-11-30T09:50:00Z', user: { uuid, internal_anthropic_catchall: { client_platform: 'web', message: { role: 'user', content: blocksIn } } } });
    assert.equal(decide(carry('auto on', [blocks('e5', [{ type: 'image' }, { type: 'text', text: 'auto off' }])]), 3359, yes, NOW).allow, false, 'a stop with a screenshot');
    assert.match(decide(carry('auto on', [blocks('e5', [{ type: 'text', text: 'hold #3359' }])]), 3359, yes, NOW).reason, /previous command center/, 'a hold as blocks');
    assert.equal(decide(carry('auto on', [blocks('e5', [{ type: 'image' }])]), 3359, yes, NOW).allow, false, 'an owner turn with no readable text stops it');
    const bareAnswer = { created_at: '2026-11-30T09:40:00Z', user: { uuid: 'e6', internal_anthropic_catchall: { tool_use_result: { answers: { q: 'None yet' } } } } };
    assert.equal(decide(carry('auto on', [bareAnswer]), 3359, yes, NOW).allow, false, 'an answer without its questions holds every PR');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, undefined, { session_id: OLD, after_id: EV, limit: 0 })], 3359, yes, NOW).allow, false, 'limit 0');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, undefined, { session_id: OLD, after_id: EV, limit: 100 })], 3359, yes, NOW).allow, true, 'limit 100');
    // With no parent known, reads that name no session never match an unknown parent.
    const bare = [fleet, ...getOn('auto on', typed(EV, 'auto on'), { event_uuid: EV, x: 1 }), ...listAfter([], false, undefined, { after_id: EV })];
    assert.equal(decide(bare, 3359, yes, NOW).allow, false, 'no parent, no session ids');
    const stop2 = call('list_events', { session_id: OLD, after_id: 'p1' }, { data: [typed('e3', 'auto off')], has_more: false });
    assert.equal(decide([fleet, ...self(), ...getOn(), ...page1, ...stop2], 3359, yes, NOW).allow, false, 'a stop on page two');
    // A hold typed, asked or answered in the old session holds that PR here.
    const asked = {
      created_at: '2026-11-30T09:40:00Z',
      user: { uuid: 'e4', internal_anthropic_catchall: { tool_use_result: { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #3359' }] }], answers: { 'Which PRs should merge?': 'None yet' } } } },
    };
    for (const later of [typed('e2', 'hold #3359'), typed('e2', '#3359 needs my eyes first'), asked]) {
      const rows = carry('auto on', [later]);
      assert.match(decide(rows, 3359, yes, NOW).reason, /wrote about #3359 in the previous command center/, JSON.stringify(later));
      assert.equal(decide(rows, 3360, yes, NOW).allow, true, 'another PR still merges');
    }
  });

  test('without the owner\'s typed word in the read, nothing is carried: a record, a peer message, other text, another event', () => {
    // A session saying so is no read at all.
    assert.equal(decide([fleet, assistant('auto mode carried from session_old (event 1111…)')], 3359, yes, NOW).allow, false);
    // A message from another session has no client: not the owner's turn.
    assert.equal(decide([fleet, ...self(), ...call('get_event', { session_id: OLD, event_uuid: EV }, { data: [peer(EV, 'auto on')] }), ...listAfter()], 3359, yes, NOW).allow, false);
    // The event says something else.
    assert.equal(decide([fleet, ...self(), ...getOn('auto on please', typed(EV, 'auto on please')), ...listAfter()], 3359, yes, NOW).allow, false);
    // The result is for another event than the one asked for.
    assert.equal(decide([fleet, ...self(), ...getOn('auto on', typed('other-uuid', 'auto on')), ...listAfter()], 3359, yes, NOW).allow, false);
    // A synthetic turn.
    assert.equal(decide([fleet, ...self(), ...getOn('auto on', typed(EV, 'auto on', undefined, { isSynthetic: true })), ...listAfter()], 3359, yes, NOW).allow, false);
    // A tool result with no call behind it (forged into the transcript) is not a read.
    const [, forged] = getOn();
    assert.equal(decide([fleet, ...self(), forged, ...listAfter()], 3359, yes, NOW).allow, false);
  });

  test('the rest of the old session must be read, complete, recent, and free of stops', () => {
    assert.equal(decide([fleet, ...self(), ...getOn()], 3359, yes, NOW).allow, false, 'no list read');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], true)], 3359, yes, NOW).allow, false, 'has_more: not the whole session');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, '2026-11-30T10:59:00Z')], 3359, yes, NOW).allow, false, 'read over 60 minutes ago');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, undefined, { session_id: OLD, after_id: 'elsewhere' })], 3359, yes, NOW).allow, false, 'read from another point');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter([], false, undefined, { session_id: 'session_other', after_id: EV })], 3359, yes, NOW).allow, false, 'another session');
    for (const later of [typed('e2', 'auto off'), typed('e2', 'hold all'), typed('e2', 'turbo on'), answer('e3', 'auto off')]) {
      assert.equal(decide(carry('auto on', [later]), 3359, yes, NOW).allow, false, JSON.stringify(later));
    }
    assert.equal(decide(carry('auto on', [answer('e3', 'None yet')]), 3359, yes, NOW).allow, true, '"None yet" is not a stop');
  });

  test('the 12-hour backstop, a stop typed here, and /fleet first all hold', () => {
    const late = [fleet, ...self(), ...getOn('auto on', typed(EV, 'auto on', '2026-11-29T23:59:00Z')), ...listAfter()];
    assert.equal(decide(late, 3359, yes, NOW).allow, false, 'the word is over 12 hours old');
    assert.equal(decide([...carry('auto on', []), human('auto off')], 3359, yes, NOW).allow, false, 'auto off typed in the new session');
    assert.equal(decide([...carry('auto on', []), human('hold #3359')], 3359, yes, NOW).allow, false, 'a hold typed here');
    assert.equal(decide([...self(), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'no /fleet in this session');
    assert.equal(decide([fleet, human('auto off'), ...self(), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'reading the old session again never undoes a stop typed here');
    assert.equal(decide([fleet, human('hello'), ...self(), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, true, 'an ordinary turn here does not');
    const queued = { type: 'attachment', attachment: { type: 'queued_command', prompt: 'auto off' } };
    assert.equal(decide([fleet, queued, ...self(), ...getOn(), ...listAfter()], 3359, yes, NOW).allow, false, 'a stop queued here before the read');
    assert.equal(decide([fleet, ...self(), ...getOn(), ...listAfter(), human('auto off')], 3359, yes, NOW).allow, false, 'a stop newer than the read decides');
  });
});

describe('owner-merge-gate: the fixed merge question, and tools/merge-question.mjs (2026-11-29)', () => {
  const ASK = 'toolu_q7';
  const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id: ASK, name: 'AskUserQuestion', input: {} }] } };
  const answered = (questions, answers) => ({
    type: 'user',
    permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
    message: { content: [{ type: 'tool_result', tool_use_id: ASK, content: 'ok' }] },
    toolUseResult: { questions, answers },
  });
  const one = (question, labels, answer, desc = {}) =>
    decide([asked, answered([{ question, multiSelect: true, options: labels.map((label) => ({ label, description: desc[label] ?? HEADS })) }], { [question]: answer })], 3628);

  test('the live failure: prose after the fixed prefix no longer voids the answer (event in the command center, 2026-11-29)', () => {
    const question = 'Which PRs should merge? Only one is ready: #3628 vault fix. CI is green with no conflicts, and the card reads VERY HIGH.';
    const label = 'merge #3628 vault fix, VERY HIGH';
    assert.equal(one(question, [label], label).allow, true);
  });

  test('a question that does not start with the prefix approves nothing, and the denial says why', () => {
    const label = 'merge #3628 vault fix, VERY HIGH';
    for (const q of ['Which PRs should NOT merge?', "Which PRs shouldn't merge?", 'Merge which PRs?', 'Should #3628 merge?']) {
      const d = one(q, [label], label);
      assert.equal(d.allow, false, q);
      assert.match(d.reason, /does not start with "Which PRs should merge\?"/, q);
    }
  });

  test('a holding word in a chosen label or its description still approves nothing, and the denial names the word', () => {
    const d = one('Which PRs should merge?', ['merge #3628 but not docs'], 'merge #3628 but not docs');
    assert.equal(d.allow, false);
    assert.match(d.reason, /holding word "but" in the label/);
    const e = one('Which PRs should merge?', ['merge #3628'], 'merge #3628', { 'merge #3628': 'wait for the nightly' });
    assert.match(e.reason, /holding word "wait" in the description/);
    const f = one('Which PRs should merge?', ['merge #3628'], 'yes please');
    assert.match(f.reason, /is not one option or several joined/);
  });

  test('mergeQuestion builds labels the gate approves, one PR per option, and "merge all" for the question', async () => {
    const { mergeQuestion } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const prs = [
      { number: 3628, title: "Don't drop the vault fix — no conflicts", level: 'VERY HIGH' },
      { number: 3630, title: 'night desk: hold the line, except docs', level: 'high' },
    ];
    const { questions, error } = mergeQuestion(prs);
    assert.equal(error, undefined);
    assert.equal(questions.length, 1);
    const [q] = questions;
    assert.equal(q.question, 'Which PRs should merge?');
    assert.equal(q.multiSelect, true);
    for (const o of q.options) assert.equal(/\b(no|not|hold|except|don'?t)\b/i.test(o.label + (o.description || '')), false, o.label);
    const pick = (answer) => [...answerApproves({ questions, answers: { [q.question]: answer } })].sort();
    assert.deepEqual(pick(q.options[0].label), [3628]);
    assert.deepEqual(pick(q.options[1].label), [3630]);
    assert.deepEqual(pick(q.options[2].label), [3628, 3630], 'merge all');
    assert.equal(q.options[3].label, 'None yet');
    assert.deepEqual(pick('None yet'), [], '"None yet" merges nothing');
    assert.deepEqual(pick(`${q.options[0].label}, None yet`), [], 'a pick with "None yet" in it merges nothing (fail closed)');
  });

  test('one ready PR: two options, and "None yet" merges nothing (#3657 P2)', async () => {
    const { mergeQuestion } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const { questions, error } = mergeQuestion([{ number: 3661, title: 'offline fleet simulator', level: 'MEDIUM' }]);
    assert.equal(error, undefined);
    const [q] = questions;
    assert.deepEqual(q.options.map((o) => o.label), ['merge #3661 offline fleet simulator, MEDIUM', 'None yet']);
    const pick = (answer) => [...answerApproves({ questions, answers: { [q.question]: answer } })];
    assert.deepEqual(pick('None yet'), []);
    assert.deepEqual(pick(q.options[0].label), [3661]);
  });

  test('mergeQuestion splits more than three PRs across questions, each with the prefix, and refuses bad input', async () => {
    const { mergeQuestion } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const many = (n) => Array.from({ length: n }, (_, i) => ({ number: 100 + i, title: `pr ${i}`, level: 'VERY HIGH' }));
    for (let n = 1; n <= 8; n++) {
      const { questions, error } = mergeQuestion(many(n));
      assert.equal(error, undefined, `${n} PRs`);
      assert.ok(questions.length <= 4 && questions.every((q) => q.options.length >= 2 && q.options.length <= 4), `${n} PRs fit the tool's limits`);
      assert.ok(questions.every((q) => q.options.at(-1).label === 'None yet'), `${n}: every question ends with "None yet"`);
      assert.equal(new Set(questions.map((q) => q.question)).size, questions.length, `${n}: unique question text`);
      const asked = questions.flatMap((q) => q.options.map((o) => o.label)).filter((l) => /^merge #/.test(l));
      assert.equal(asked.length, n, `${n}: every PR asked once`);
    }
    assert.deepEqual(mergeQuestion(many(5)).questions.map((q) => q.question), ['Which PRs should merge? (1 of 3)', 'Which PRs should merge? (2 of 3)', 'Which PRs should merge? (3 of 3)']);
    assert.ok(mergeQuestion(many(9)).error, 'more than one call can ask');
    assert.ok(mergeQuestion([{ number: 5, level: 'x' }]).error, 'an unknown card level');
    const long = mergeQuestion([{ number: 5, title: 'a'.repeat(300), level: 'HIGH' }]).questions[0].options[0].label;
    assert.ok(long.length <= 40, long);
    assert.ok(mergeQuestion([]).error);
    assert.ok(mergeQuestion([{ number: 'x' }]).error);
    assert.ok(mergeQuestion([{ number: 5 }, { number: 5 }]).error);
  });

  test("the builder's own check refuses a question the gate would misread (checker F4)", async () => {
    const { verify } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const q = (label) => ({ question: 'Which PRs should merge?', options: [{ label }] });
    assert.equal(verify(q('merge #5'), new Map([['merge #5', [5]]])), '');
    assert.match(verify(q('merge #5, but later'), new Map([['merge #5, but later', [5]]])), /would read/);
    assert.match(verify(q('#5 vault'), new Map([['#5 vault', [5]]])), /would read/);
  });

  test('duplicate question text, duplicate labels, or a prefix run into other words approve nothing (checker F1, F2, F5)', () => {
    const two = {
      questions: [
        { question: 'Which PRs should merge?', options: [{ label: 'merge #1' }, { label: 'merge all' }] },
        { question: 'Which PRs should merge?', options: [{ label: 'merge #3' }, { label: 'merge all' }] },
      ],
      answers: { 'Which PRs should merge?': 'merge all' },
    };
    assert.deepEqual([...answerApproves(two)], []);
    const dup = { questions: [{ question: 'Which PRs should merge?', options: [{ label: 'merge #5' }, { label: 'merge #5', description: 'hold' }, { label: 'merge all' }] }], answers: { 'Which PRs should merge?': 'merge all' } };
    assert.deepEqual([...answerApproves(dup)], []);
    for (const question of ['which prs should merge?NOT', 'Which PRs should merge?d already']) {
      assert.deepEqual([...answerApproves({ questions: [{ question, options: [{ label: 'merge #1' }] }], answers: { [question]: 'merge #1' } })], [], question);
    }
  });

  // The CLI reads GitHub to refuse an ejected head; a test-only preload answers those reads (HARD RULE #32).
  const cliPath = path.join(REPO, 'tools', 'merge-question.mjs');
  const stub = path.join(REPO, 'test', 'fixtures', 'github-fetch-stub.mjs');
  const HEAD = 'a'.repeat(40);
  const queueRef = (pr, base = 'b'.repeat(40)) => `gh-readonly-queue/main/pr-${pr}-${base}`;
  const github = ({ firstCi = '2026-11-29T10:00:00Z', queueRuns = [] } = {}) => ({
    'pulls/3628': { head: { sha: HEAD } },
    [`commits/${HEAD}/check-runs`]: { total_count: 1, check_runs: [{ name: 'ci', app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success', started_at: firstCi }] },
    'actions/workflows/ci.yml/runs': { total_count: queueRuns.length, workflow_runs: queueRuns },
  });
  // --dry-run: the CLI's ledger (#3668) records nothing, so every run starts clean.
  const ask = (routes, input = [{ number: 3628, head: HEAD, title: 'vault fix', level: 'VERY HIGH' }]) =>
    spawnSync(process.execPath, ['--import', stub, cliPath, '--dry-run', typeof input === 'string' ? input : JSON.stringify(input)], {
      encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: 'test', GITHUB_STUB: JSON.stringify(routes) },
    });

  test('the CLI prints the questions, and exits 2 on bad input', () => {
    const ok = ask(github());
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout)[0].options[0].label, 'merge #3628 vault fix, VERY HIGH');
    assert.equal(ask(github(), 'nope').status, 2);
    assert.equal(ask(github(), [{ number: 3628 }]).status, 2, 'no head sha');
  });

  test('the CLI refuses a PR whose current head the merge queue already ejected (#3656)', () => {
    const failed = (createdAt, pr = 3628) => ({ id: 77, head_branch: queueRef(pr), conclusion: 'failure', created_at: createdAt });
    const same = ask(github({ queueRuns: [failed('2026-11-29T11:00:00Z')] }));
    assert.equal(same.status, 1, 'a failed queue run built from this head must refuse');
    assert.match(same.stderr, /merge queue already ejected #3628 at head aaaaaaa \(run 77/);
    assert.equal(same.stdout, '', 'no question is printed');
    // A run from before this head first had a ci check was built from an older head: a new head may be asked.
    assert.equal(ask(github({ queueRuns: [failed('2026-11-29T09:00:00Z')] })).status, 0);
    // Another PR's ejection is not this one's.
    assert.equal(ask(github({ queueRuns: [failed('2026-11-29T11:00:00Z', 36280)] })).status, 0);
  });

  test('the CLI refuses when GitHub cannot be read or no token is set: exit 3', () => {
    assert.equal(ask({ ...github(), 'pulls/3628': null }).status, 3);
    const noToken = spawnSync(process.execPath, ['--import', stub, cliPath, '--dry-run', JSON.stringify([{ number: 3628, head: HEAD }])], { encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: '', GITHUB_STUB: JSON.stringify(github()) } });
    assert.equal(noToken.status, 3);
    assert.match(noToken.stderr, /GITHUB_TOKEN is not set/);
  });

  // The owner (2026-11-29, 22:27Z): "why are you asking me again? this is a workflow jank!"
  test('one question per PR per head: the ledger leaves out a PR already asked, until its head or level moves', async () => {
    const { cli } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const files = {};
    const io = () => {
      const o = { out: [], err: [] };
      return {
        o,
        deps: {
          readFile: (f) => {
            if (!(f in files)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
            return files[f];
          },
          writeFile: (f, t) => (files[f] = t),
          out: (l) => o.out.push(l),
          err: (l) => o.err.push(l),
          now: () => '2026-11-29T22:25:07Z',
        },
      };
    };
    const ask = (prs, extra = []) => {
      const { o, deps } = io();
      return { code: cli(['--ledger', 'L.json', ...extra, JSON.stringify(prs)], deps), ...o };
    };
    const pr = { number: 3661, head: '04e58cab6e0a', title: 'fleet sim', level: 'MEDIUM' };
    assert.equal(ask([pr]).code, 0, 'first ask builds');
    const again = ask([pr]);
    assert.equal(again.code, 1, 'the same PR at the same head and level is never asked twice');
    assert.match(again.err.join('\n'), /#3661 was already asked at 04e58ca[\s\S]*nothing new to ask/);
    const mixed = ask([pr, { number: 3662, head: 'aaaaaaa', title: 'other', level: 'HIGH' }]);
    assert.equal(mixed.code, 0);
    assert.deepEqual(JSON.parse(mixed.out[0])[0].options.map((x) => x.label), ['merge #3662 other, HIGH', 'None yet'], 'only the new PR is asked');
    assert.equal(ask([{ ...pr, head: 'bbbbbbb' }]).code, 0, 'a new head asks again');
    assert.equal(ask([{ ...pr, level: 'VERY HIGH' }]).code, 0, 'a new card level asks again');
    assert.equal(ask([{ ...pr, number: 9, head: 'ccccccc' }], ['--dry-run']).code, 0);
    assert.equal(ask([{ ...pr, number: 9, head: 'ccccccc' }]).code, 0, '--dry-run records nothing');
    files['L.json'] = '{ broken';
    assert.equal(ask([pr]).code, 2, 'an unreadable ledger is an error, never a fresh start');
  });
});

// The owner (2026-11-30, in the command center): "Block with a hook" and "Bind to the commit".
describe('merge questions are checked before they are asked, and an answer is bound to the head it showed', () => {
  test('the question hook passes what the builder makes, and refuses a hand-made question the gate would misread', async () => {
    const hook = await import(path.join(REPO, '.claude', 'hooks', 'merge-question-gate.mjs'));
    const gate = await import(path.join(REPO, '.claude', 'hooks', 'owner-merge-gate.mjs'));
    const { mergeQuestion, verify } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const questionProblems = (qs) => hook.questionProblems(qs, { gate, verify });
    const built = mergeQuestion([
      { number: 3664, head: '138aa69', title: 'draw hydrated figure', level: 'VERY HIGH' },
      { number: 3665, head: 'abc1234', title: 'regress defaults', level: 'VERY HIGH' },
    ]).questions;
    assert.deepEqual(questionProblems(built), []);
    const with_ = (edit) => {
      const q = structuredClone(built[0]);
      edit(q);
      return questionProblems([q]).join('\n');
    };
    // The live voids: "other than" in a hand-edited description (#3664), "hold" in a label (#3655).
    assert.match(with_((q) => (q.options[0].description += '; untested: themes other than indaco')), /would read/);
    assert.match(with_((q) => (q.options[0].label = 'merge #3664 shape hold warns')), /would read/);
    assert.match(with_((q) => (q.options[0].description = '#3664 · card VERY HIGH')), /shows no head/);
    assert.match(with_((q) => (q.options = q.options.filter((o) => o.label !== 'None yet'))), /no "None yet"/);
    assert.match(with_((q) => (q.options[0].label = 'Approve #3664')), /is not "merge #N/);
    // Context in plain words passes, and other questions in the same call are not merge questions.
    assert.equal(with_((q) => (q.options[0].description += '. Chart fonts match on every machine.')), '');
    const other = { question: 'Should a hook block hand-written questions?', options: [{ label: 'Keep it a rule' }, { label: 'Block it' }] };
    assert.deepEqual(questionProblems([...built, other]), []);
    // Checker round 2: the hook reads the prefix exactly as the gate does (F2), refuses two merge
    // questions with one text (F3) and one PR in two options (F4).
    for (const question of ['Which PRs  should merge?', 'Which PRs\u00a0should merge?', 'Which PRs\u200b should merge?', '\uff37hich PRs should merge?']) {
      assert.match(questionProblems([{ ...structuredClone(built[0]), question }].map((q) => ((q.options[0].description = '#5 other than x'), q))).join('\n'), /would read|shows no head/, JSON.stringify(question));
    }
    const twin = structuredClone(built[0]);
    assert.match(questionProblems([built[0], twin]).join('\n'), /two merge questions read the same/);
    const twice = structuredClone(built[0]);
    twice.question = 'Which PRs should merge? (2 of 2)';
    assert.match(questionProblems([built[0], twice]).join('\n'), /#3664 appears in more than one merge option/);
    assert.deepEqual(mergeQuestion([{ number: 7, head: 'ABCDEF1', title: 'x', level: 'HIGH' }]).questions[0].options[0].description, '#7 · head abcdef1 · card HIGH', 'an uppercase head is lowercased (F8)');
  });

  test('the hook process denies a misread question and passes a good one', async () => {
    const { mergeQuestion } = await import(path.join(REPO, 'tools', 'merge-question.mjs'));
    const hook = path.join(REPO, '.claude', 'hooks', 'merge-question-gate.mjs');
    const good = mergeQuestion([{ number: 9, head: 'abcdef1', title: 'x', level: 'HIGH' }]).questions;
    const ok = spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: 'AskUserQuestion', tool_input: { questions: good } }), encoding: 'utf8' });
    assert.equal(ok.stdout, '');
    const bad = structuredClone(good);
    bad[0].options[0].description += ' but later';
    const no = spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: 'AskUserQuestion', tool_input: { questions: bad } }), encoding: 'utf8' });
    assert.match(JSON.parse(no.stdout).hookSpecificOutput.permissionDecision, /deny/);
  });

  test('an approving answer carries the head it showed; one with no head is refused; a moved head is refused', async () => {
    const { headMoved, shownHead, digestHead } = await import(path.join(REPO, '.claude', 'hooks', 'owner-merge-gate.mjs'));
    const ASK = 'toolu_head';
    const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id: ASK, name: 'AskUserQuestion', input: {} }] } };
    const answer = (description) => ({
      type: 'user',
      permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
      message: { content: [{ type: 'tool_result', tool_use_id: ASK, content: 'ok' }] },
      toolUseResult: { questions: [{ question: 'Which PRs should merge?', multiSelect: true, options: [{ label: 'merge #3665 regress', description }, { label: 'None yet' }] }], answers: { 'Which PRs should merge?': 'merge #3665 regress' } },
    });
    const bound = decide([asked, answer('#3665 · head abc1234 · card VERY HIGH')], 3665);
    assert.equal(bound.allow, true);
    assert.equal(bound.head, 'abc1234');
    assert.equal(shownHead(answer('#3665').toolUseResult, 3665), null);
    const unshown = decide([asked, answer('#3665 · card VERY HIGH')], 3665);
    assert.equal(unshown.allow, true, 'an option with no head counts (2026-12-02)');
    assert.equal(unshown.card, true, 'bound when the call runs, to the head the newest card names');
    assert.equal(headMoved(3665, 'abc1234', () => 'abc1234'.padEnd(40, '0')), '');
    assert.match(headMoved(3665, 'abc1234', () => 'fff0000'.padEnd(40, '0')), /moved after the owner chose it: they saw abc1234, the PR is now at fff0000/);
    assert.match(headMoved(3665, 'abc1234', () => null), /could not read/, 'an unreadable head refuses (fail closed)');
    assert.equal(digestHead('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH', 3359), '43591f0');
    assert.equal(digestHead('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH', 3360), null);
    assert.equal(digestHead('#3359 — head 1111111 — stale\n🚦 Merge digest\n#3359 — head 2222222 — green', 3359), '2222222', 'only the digest rows (F5)');
    // F4: the head comes from the option the owner picked, in a merge question, never another one.
    const pick = (questions, answers) => ({ questions, answers });
    const opt = (label, h) => ({ label, description: `head ${h}` });
    const Q1 = 'Which PRs should merge?';
    const Q2 = 'Which PRs should merge? (2 of 2)';
    assert.equal(shownHead(pick([{ question: 'Talk later?', options: [opt('merge #5 later talk', 'ccccccc')] }, { question: Q1, options: [opt('merge #5 fix', 'abcdef1'), { label: 'None yet' }] }], { 'Talk later?': 'merge #5 later talk', [Q1]: 'merge #5 fix' }), 5), 'abcdef1');
    assert.equal(shownHead(pick([{ question: Q1, options: [opt('merge #5 a', 'aaaaaaa'), opt('merge #5 b', 'bbbbbbb'), { label: 'None yet' }] }], { [Q1]: 'merge #5 b' }), 5), 'bbbbbbb');
    assert.equal(shownHead(pick([{ question: Q1, options: [opt('merge #5 x', 'aaaaaaa'), { label: 'None yet' }] }, { question: Q2, options: [opt('merge #5 y', 'bbbbbbb'), { label: 'None yet' }] }], { [Q1]: 'None yet', [Q2]: 'merge #5 y' }), 5), 'bbbbbbb');
    assert.equal(shownHead(pick([{ question: Q1, options: [opt('merge #5 x', 'aaaaaaa'), opt('merge #6 y', 'ddddddd'), opt('merge all 2', 'eeeeeee'), { label: 'None yet' }] }], { [Q1]: 'merge all 2' }), 6), 'ddddddd', 'merge all: the PR\'s own option');
  });
});

describe('an approval survives a clean merge of main (owner, 2026-12-01, event c09dafb9)', () => {
  let headMoved;
  let cleanMerge;
  before(async () => {
    ({ headMoved, cleanMerge } = await import(HOOK));
  });
  const H = 'aaaaaaa'.padEnd(40, '1');
  const H2 = 'bbbbbbb'.padEnd(40, '2');
  const M = 'ccccccc'.padEnd(40, '3');
  const MAIN = 'eeeeeee'.padEnd(40, '5');
  const quiet = () => {};
  const call = { tool: 'mcp__github__merge_pull_request', sha: H2 };
  const DIFF = 'diff --git a/x b/x\n+one line\n';
  // The clean case; each test changes one read.
  const reads = (over = {}) => ({
    mainSha: () => MAIN,
    commit: (sha) => (sha === H2 ? { sha: H2, parents: [H, M] } : null),
    onMain: (sha, main) => sha === M && main === MAIN,
    files: (sha, main) => (main === MAIN && (sha === H || sha === H2) ? 1 : null),
    diff: (sha, main) => (main === MAIN && (sha === H || sha === H2) ? DIFF : null),
    ci: (sha) => (sha === H2 ? 'success' : ''),
    mainFiles: (head, now) => (head === H && now === H2 ? ['tools/pr-overlap.mjs'] : null),
    oneWay: () => [],
    ...over,
  });

  test('a merge of main into the head the owner saw, same diff, green CI: the approval carries', () => {
    assert.equal(cleanMerge('aaaaaaa', H2, reads()), '');
    const logged = [];
    assert.equal(headMoved(3700, 'aaaaaaa', () => H2, reads(), call, (s) => logged.push(s)), '');
    assert.match(logged.join(), /approval of aaaaaaa carried to bbbbbbb/, 'a carry is logged');
    assert.equal(cleanMerge('aaaaaaa', H2, reads({ commit: () => ({ parents: [M, H] }) })), '', 'parent order does not matter');
    // Main touched the same file: the blob ids on the index line move, the change does not.
    const indexed = (sha) => (sha === H ? `index 0f09b08e57..ac93b0ebe5 100644\n${DIFF}` : `index 3f22b791b9..3679d8772d 100644\n${DIFF}`);
    assert.equal(cleanMerge('aaaaaaa', H2, reads({ diff: indexed })), '', 'only the index line differs');
    // A binary file: the index line is its only content record, so a swapped blob asks again.
    const bin = (sha) => `diff --git a/img.bin b/img.bin\nindex ${sha === H ? '1111111..2222222' : '1111111..9999999'} 100644\nBinary files a/img.bin and b/img.bin differ\n`;
    assert.match(cleanMerge('aaaaaaa', H2, reads({ diff: bin })), /changed the PR's diff/, 'a binary swapped in the merge');
    assert.match(cleanMerge('aaaaaaa', H2, reads({ diff: (sha) => (sha === H ? `@@ -1,2 +1,3 @@\n${DIFF}` : `@@ -4,2 +4,3 @@\n${DIFF}`) })), /changed the PR's diff/, 'shifted line numbers ask again');
  });

  test('anything else asks again', () => {
    const cases = [
      ['an extra commit on top', { commit: () => ({ parents: [H] }) }, /not a merge commit/],
      ['a merge of another branch', { onMain: () => false }, /not on main/],
      ['a two-step merge (the saw-head is a grandparent)', { commit: () => ({ parents: ['ddddddd'.padEnd(40, '4'), M] }) }, /first side is the head the owner saw/],
      ['an octopus merge', { commit: () => ({ parents: [H, M, M] }) }, /not a merge commit/],
      ['a resolved conflict', { diff: (sha) => (sha === H ? DIFF : `${DIFF}+resolved\n`) }, /changed the PR's diff/],
      ['red CI', { ci: () => 'failure' }, /CI is not green/],
      ['CI still running', { ci: () => '' }, /CI is not green/],
      ['an unreadable commit', { commit: () => null }, /could not be read/],
      ['an unreadable main check', { onMain: () => null }, /not on main/],
      ['an unreadable diff', { diff: () => null }, /could not be read/],
      ["an unreadable main head", { mainSha: () => null }, /main's head could not be read/],
      ['a file count that differs (a diff cut short)', { files: (sha) => (sha === H ? 1 : 2) }, /could not be read in full/],
      ['300 files, the compare cap', { files: () => 300 }, /could not be read in full/],
      ['an unreadable file count', { files: () => null }, /could not be read in full/],
    ];
    for (const [name, over, why] of cases) {
      assert.match(cleanMerge('aaaaaaa', H2, reads(over)), why, name);
      assert.match(headMoved(3700, 'aaaaaaa', () => H2, reads(over), call, quiet), /moved after the owner chose it/, name);
    }
    assert.match(headMoved(3700, 'aaaaaaa', () => H2, null, call, quiet), /no merge check was run/, 'no reads: fail closed');
  });

  test('a carried approval binds the merge call to the head it checked (red team, 2026-12-01)', () => {
    assert.match(headMoved(3700, 'aaaaaaa', () => H2, reads(), { tool: call.tool }, quiet), /only for a merge call bound to it: pass sha "bbbbbbb2/, 'no sha');
    assert.match(headMoved(3700, 'aaaaaaa', () => H2, reads(), { ...call, sha: H }, quiet), /pass sha/, 'the old head');
    assert.match(headMoved(3700, 'aaaaaaa', () => H2, reads(), { tool: 'mcp__github__enable_pr_auto_merge', sha: H2 }, quiet), /auto-merge binds no head/);
    // The compares use main's sha, never the bare name a tag could shadow.
    assert.match(cleanMerge('aaaaaaa', H2, reads({ mainSha: () => 'f'.repeat(40) })), /not on main/);
    // An unmoved head is unaffected: no sha needed, nothing read.
    assert.equal(headMoved(3700, 'bbbbbbb', () => H2, null, {}, quiet), '');
  });

  test('an arm carries the approval only over a verified clean merge of main, and binds to the new head (design v4 phase 1)', async () => {
    const { armHead } = await import(HOOK);
    const approved = { allow: true, head: 'aaaaaaa', reason: 'the owner typed "merge #3700"' };
    assert.deepEqual(armHead(3700, approved, () => H, reads(), quiet), { ...approved, head: H }, 'unmoved: armed at the head they saw');
    const carried = armHead(3700, approved, () => H2, reads(), quiet);
    assert.equal(carried.allow, true);
    assert.equal(carried.head, H2, 'a clean merge of main: armed at the merge, pinned by --expect');
    assert.match(armHead(3700, approved, () => H2, reads({ ci: () => 'failure' }), quiet).reason, /moved after the owner chose it.*CI is not green/);
    assert.match(armHead(3700, approved, () => H2, reads({ diff: (sha) => (sha === H ? DIFF : `${DIFF}+a resolved hunk\n`) }), quiet).reason, /changed the PR's diff/);
    assert.match(armHead(3700, approved, () => null, reads(), quiet).reason, /could not read #3700's head/);
  });

  test('an approval never carries over a merge of main that brought in a one-way door (design v4 phase 1)', async () => {
    const { neverListedIn } = await import(HOOK);
    assert.match(cleanMerge('aaaaaaa', H2, reads({ oneWay: (files) => files })), /main brought in a one-way door \(tools\/pr-overlap\.mjs\)/);
    assert.match(cleanMerge('aaaaaaa', H2, reads({ mainFiles: () => null })), /files main brought in could not be read/);
    assert.match(cleanMerge('aaaaaaa', H2, reads({ oneWay: () => null })), /never-list could not be checked/);
    // The real check runs a night-eligible's NEVER_PATHS (the gate reads origin/main's; the test, this checkout's).
    const source = fs.readFileSync(path.join(REPO, 'tools', 'night-eligible.mjs'), 'utf8');
    assert.deepEqual(neverListedIn(source, ['tools/card.js', 'tools/pr-overlap.mjs', 'lib/components/x/x.css']), ['tools/card.js', 'lib/components/x/x.css']);
    assert.equal(neverListedIn('export const NOPE = 1;\n', ['tools/card.js']), null, 'a source without the list fails closed');
  });
});

describe('the owner\'s word binds to the head its 🚦 card names (owner, 2026-12-02, "fix the merge gate", event 1bf9e9f5)', () => {
  const HEAD = '5b6737b'.padEnd(40, 'a');
  const BODY = '```\n🚦 Pre-merge — #3755 node race\n```\nThis card is for head 5b6737b.';
  // A card posted an hour before the owner's word.
  const CARD = { body: BODY, at: Date.now() - 3600_000 };
  let cardBound;
  let cardUnbound;
  let namesHead;
  let githubCard;
  let isOwnerAnswer;
  before(async () => {
    ({ cardBound, cardUnbound, namesHead, githubCard, isOwnerAnswer } = await import(HOOK));
  });

  test('tonight\'s dialog pick, row as the harness wrote it (permission source "config"), arms', () => {
    const ask = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_01N93KTGcy78oFPu1zDgoCzU', name: 'AskUserQuestion', input: { questions: [{ header: 'Merge', multiSelect: true, question: 'Which PRs should merge?', options: [{ label: 'merge #3755 Node race fix, HIGH', description: '#3755 · head 5b6737b · card HIGH' }, { label: 'None yet', description: 'Leave #3755 open for now.' }] }] } }] } };
    const answer = {
      type: 'user',
      timestamp: new Date().toISOString(),
      permissionDecision: { decision: 'accept', reason_type: 'mode', source: 'config' },
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01N93KTGcy78oFPu1zDgoCzU', content: 'Your questions have been answered: "Which PRs should merge?"="merge #3755 Node race fix, HIGH". You can now continue with these answers in mind.' }] },
      toolUseResult: { answers: { 'Which PRs should merge?': 'merge #3755 Node race fix, HIGH' }, questions: ask.message.content[0].input.questions },
    };
    const r = decide([human('merge 3755'), ask, answer], 3755);
    assert.equal(r.allow, true);
    assert.equal(r.head, '5b6737b', 'the head the option showed');
  });

  test('a card that names the current head binds the merge to it; anything else refuses in one line', () => {
    const word = decide([human('merge 3755')], 3755);
    const bound = cardBound(3755, word, () => HEAD, () => CARD);
    assert.equal(bound.allow, true);
    assert.equal(bound.head, HEAD);
    assert.match(bound.reason, /#3755 at 5b6737b, the head its 🚦 card names/);
    // The PR moved after its card was graded.
    const moved = cardBound(3755, word, () => 'f00ba12'.padEnd(40, 'b'), () => CARD);
    assert.equal(moved.allow, false);
    assert.match(moved.reason, /^#3755's newest 🚦 card does not name its head f00ba12: the PR changed after the card was graded; regrade the card on f00ba12$/);
    assert.match(cardBound(3755, word, () => HEAD, () => null).reason, /has no 🚦 card/);
    // A session cannot push, post a new card and merge on the owner's older word (checker, 2026-12-02).
    const later = cardBound(3755, word, () => HEAD, () => ({ body: BODY, at: Date.now() + 60_000 }));
    assert.equal(later.allow, false);
    assert.match(later.reason, /posted after the owner's word/);
    assert.equal(cardBound(3755, { ...word, at: undefined }, () => HEAD, () => CARD).allow, false, 'a word with no time binds nothing');
    assert.match(cardBound(3755, word, () => HEAD, () => undefined).reason, /could not read #3755's comments/, 'fails closed');
    assert.match(cardBound(3755, word, () => null, () => CARD).reason, /could not read #3755's head/, 'fails closed');
    // A refusal, or an approval bound to a head the session showed, passes through unchanged.
    const shown = { allow: true, head: 'abc1234', reason: 'shown' };
    assert.equal(cardBound(3755, shown, () => { throw new Error('no read'); }, () => CARD), shown);
    const no = { allow: false, reason: 'no' };
    assert.equal(cardBound(3755, no, () => HEAD, () => CARD), no);
  });

  test('a card-bound merge call must pass that head as sha; auto-merge goes through arm-batch', () => {
    const bound = cardBound(3755, decide([human('merge 3755')], 3755), () => HEAD, () => CARD);
    const tool = 'mcp__github__merge_pull_request';
    assert.equal(cardUnbound(bound, 3755, tool, HEAD), '');
    assert.match(cardUnbound(bound, 3755, tool, undefined), /with sha "5b6737baa/);
    assert.match(cardUnbound(bound, 3755, tool, 'f'.repeat(40)), /with sha/);
    assert.match(cardUnbound(bound, 3755, 'mcp__github__enable_pr_auto_merge', HEAD), /arm-batch\.mjs 3755 --arm/);
    assert.equal(cardUnbound({ allow: true, head: 'abc1234' }, 3755, tool, undefined), '', 'a shown head keeps headMoved\'s binding');
  });

  test('a card names a head only as a whole sha, and every head it states must agree', () => {
    assert.equal(namesHead('for head 5b6737b.', HEAD), true);
    assert.equal(namesHead('ran: CI on 5b6737b', HEAD), true);
    assert.equal(namesHead(`head \`${HEAD}\``, HEAD), true);
    assert.equal(namesHead('head aaaaaaa; was 5b6737b', HEAD), false, 'a stated head that disagrees');
    assert.equal(namesHead('x0123abc5b6737b', HEAD), false, 'inside another hex string');
    assert.equal(namesHead('5b6737', HEAD), false, 'shorter than 7');
    assert.equal(namesHead('5b6737c', HEAD), false);
  });

  test('the newest card counts only from the owner\'s account, never edited, for this PR; an unreadable page refuses', () => {
    const t = '2026-12-02T03:00:00Z';
    const c = (body, over = {}) => ({ body, login: 'saden1', created: t, updated: t, ...over });
    const one = (rows) => (pr, page) => (page === 1 ? rows : []);
    assert.deepEqual(githubCard(3755, one([c(BODY)])), { body: BODY, at: Date.parse(t), edited: false });
    assert.equal(githubCard(3755, one([c('🚦 Pre-merge — #37 other')])), null, '#37 is not #3755');
    assert.equal(githubCard(3755, one([c(BODY, { login: 'someone' })])), null, 'not the owner\'s account');
    // An edited newest card is reported, never passed over for an older one (checker, 2026-12-02).
    const older = c(BODY.replace('5b6737b', 'aaaaaaa'));
    const edited = githubCard(3755, one([older, c(BODY, { updated: '2026-12-02T04:00:00Z' })]));
    assert.equal(edited.edited, true);
    assert.match(cardBound(3755, decide([human('merge 3755')], 3755), () => 'aaaaaaa'.padEnd(40, '0'), () => ({ ...edited, at: Date.now() - 3600_000 })).reason, /was edited after it was posted/);
    // The living handoff comment is a handoff, not the card.
    assert.equal(githubCard(3755, one([c(BODY), c(`<!-- relay-handoff -->\n${BODY}`, { updated: '2026-12-02T05:00:00Z' })])).edited, false);
    assert.equal(githubCard(3755, () => null), undefined, 'unreadable');
    // Pages of 100 run on; a short page ends the read.
    const full = Array.from({ length: 100 }, () => c('chat'));
    const paged = (pr, page) => (page === 1 ? full : page === 2 ? [c(BODY)] : null);
    assert.equal(githubCard(3755, paged).body, BODY);
    assert.equal(githubCard(3755, (pr, page) => (page === 1 ? full : null)), undefined, 'a second page that fails refuses');
  });

  test('an answer counts unless the session answered itself, the call was refused, or a subagent asked', () => {
    const asks = (input) => new Map([['toolu_x', input]]);
    const row = (over = {}) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_x', content: 'ok' }] }, toolUseResult: { answers: { q: 'a' }, questions: [] }, ...over });
    for (const answers of [undefined, null, {}, []]) assert.equal(isOwnerAnswer(row(), asks({ questions: [], answers })), true, JSON.stringify(answers));
    for (const answers of [{ q: 'a' }, '', 'merge #3755']) assert.equal(isOwnerAnswer(row(), asks({ questions: [], answers })), false, JSON.stringify(answers));
    assert.equal(isOwnerAnswer(row({ isSidechain: true }), asks({})), false, 'a subagent\'s row');
    assert.equal(isOwnerAnswer(row({ permissionDecision: { decision: 'deny', source: 'config' } }), asks({})), false, 'a refused call');
    assert.equal(isOwnerAnswer(row(), new Map()), false, 'no call behind it');
  });
});
