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
let brakeBash;
let brakeGo;
let decideWithBrake;
before(async () => {
  ({ decide, answerApproves, brakeBash, brakeGo, decideWithBrake } = await import(HOOK));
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
    assert.match(decide([...ok, human('stop')], 3359).reason, /every merge waits until they type "go"/, 'a whole-message stop is the brake');
    // Every stop or change of mind the checker found passing (2026-12-01), digits or not.
    for (const said of ['pause', 'cancel', 'abort that', 'halt', 'freeze merges', 'disarm it', 'undo', 'switch it all off', 'hang on', 'nope', 'nah', 'scratch that', 'I changed my mind', 'actually let me look first', 'hold everything for 30 minutes', 'wait 2 min', 'stop, CI failed 3 times']) {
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
    // "#3359 HOLD — red" is not a row (no head), so it is a warning note in the digest's own message,
    // and any warning note holds every PR (red-team, #3727): "all" refuses #3360 too.
    assert.equal(decide([held, human('all')], 3360).allow, false);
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
    // No gh on PATH: neither the merge brake nor the head can be read, so the gate refuses (fail closed).
    const r = withTranscript([digest, human('merge #3359')], (t) =>
      spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: t }),
        encoding: 'utf8',
        env: { ...process.env, PATH: '/nonexistent' },
      }),
    );
    assert.equal(r.status, 0);
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /the merge brake \(an open issue labeled merge:stop\) could not be read/);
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

describe('owner-merge-gate: "all" across text, and the owner\'s answer to a question (2026-11-27)', () => {
  const DIGEST = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH\n#3360 — head abc1234 — green — HIGH');

  test('"all" answers the newest digest, fenced or not, never one older than a newer digest or past a question (#3727 P4)', () => {
    const late = assistant('Here it is:\n```\n🚦 Merge digest\n#3359 — head abc1234 — green — HIGH\n```');
    assert.equal(decide([late, human('all')], 3359).allow, true, 'marker after text, inside a fence');
    // A tool call or a relayed note between them is not something the session said to the owner.
    const quiet = [DIGEST, { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }] } }, notice('a desk note'), human('all')];
    assert.equal(decide(quiet, 3359).allow, true, 'only a tool call and a notice between');
    const chatter = [DIGEST, assistant('CI is still green.'), notice('a desk note'), assistant('Which preset do you want?'), human('all')];
    assert.match(decide(chatter, 3359).reason, /may answer the question the session asked after the merge digest/, 'an "all" sent after another question');
    const newer = assistant('🚦 Merge digest\n#3360 — head def5678 — green — VERY HIGH');
    assert.match(decide([DIGEST, newer, human('all')], 3359).reason, /newest merge digest before "all" does not list #3359/, 'an older digest never counts');
    assert.equal(decide([DIGEST, newer, human('all')], 3360).allow, true);
  });

  test('"all" binds to the newest digest even when status lines follow it, never past a question, a newer digest or the owner naming the PR (#3727 P4)', () => {
    const status = assistant('CI is still green on both. Next I post the standup.');
    // The 2026-12-02 refusals: a status line after the digest no longer voids "all".
    assert.equal(decide([DIGEST, status, human('all')], 3359).allow, true, 'a status line after the digest');
    assert.equal(decide([DIGEST, status, human('all')], 3359).head, '43591f0', 'still bound to the head the digest showed');
    assert.equal(decide([DIGEST, status, assistant('Next I post the standup.'), human('all')], 3360).allow, true, 'two status lines');
    // Failing arms: each of these still refuses.
    assert.equal(decide([DIGEST, status, assistant('Shall I archive the done sessions?'), human('all')], 3359).allow, false, 'a question after the digest');
    const dialog = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [] } }] } };
    assert.equal(decide([DIGEST, dialog, human('all')], 3359).allow, false, 'a question dialog after the digest');
    assert.equal(decide([DIGEST, status, human('why is #3359 slow?'), human('all')], 3359).allow, false, 'the owner wrote about #3359 after the digest');
    assert.equal(decide([DIGEST, status, human('why is #3359 slow?'), human('all')], 3360).allow, true, 'a word about another PR leaves #3360 covered');
    assert.equal(decide([status, human('all')], 3359).allow, false, 'no digest at all');
    // A session line about the PR after the digest voids "all" for that PR only (inversion, #3727).
    const red = assistant('#3360 CI went red on the rerun.');
    assert.equal(decide([DIGEST, red, human('all')], 3360).allow, false, 'the session reported on #3360');
    // "red" is a warning word: after round 2 a warning holds "all" for every PR, not only the one named.
    assert.equal(decide([DIGEST, red, human('all')], 3359).allow, false, 'a warning holds every PR');
    const note = assistant('#3360 is second in the order.');
    assert.equal(decide([DIGEST, note, human('all')], 3360).allow, false, 'a plain note naming #3360 voids it');
    assert.equal(decide([DIGEST, note, human('all')], 3359).allow, true, 'and leaves #3359 covered');
    // An ask with no question mark.
    assert.equal(decide([DIGEST, assistant('Tell me which preset to use.'), human('all')], 3359).allow, false, 'an ask with no "?"');
    // The red-team's probes, each refused.
    for (const q of ['**Re-run all of them, or just #3360?**', 'Re-run them? (reply all / 3360)', '_Shall I rebase first?_', 'Re-run them？', 'Re-run them? 🙏']) {
      assert.equal(decide([DIGEST, assistant(q), human('all')], 3359).allow, false, q);
    }
    assert.equal(decide([DIGEST, human('hold the oracle-ledger one'), human('all')], 3359).allow, false, 'an owner hold with no number');
    assert.equal(decide([DIGEST, human('thanks'), human('all')], 3359).allow, true, 'an acknowledgement is not a hold');
    // Round 2: warnings by name, and asks in the digest's own message before the marker.
    for (const w of ['oracle-ledger went red on main. Do not merge it.', 'The oracle ledger PR broke the build; I would hold it.']) {
      assert.equal(decide([DIGEST, assistant(w), human('all')], 3359).allow, false, w);
    }
    for (const lead of ['Which of these first?', 'Tell me which to revert.']) {
      const d = assistant(`${lead}\n🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH`);
      assert.equal(decide([d, human('all')], 3359).allow, false, lead);
    }
    assert.equal(decide([assistant('Here it is.\n🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH'), human('all')], 3359).allow, true, 'a plain lead line is fine');
    // Round 3: the red-team's plain-word warnings, each refused.
    for (const w of ['oracle-ledger did not pass its checks after the rebase.', 'two checks errored; leave it out.', 'Skip oracle-ledger for now, it is not ready.', 'timed out in CI. Wait on it.', 'is unsafe to land.', 'Do NOT land oracle-ledger.', 'CI ❌']) {
      assert.equal(decide([DIGEST, assistant(w), human('all')], 3359).allow, false, w);
    }
    // Final re-probe: a warning in the digest's own message, after its rows or before its marker.
    const rows3359 = '🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH';
    assert.equal(decide([assistant(`${rows3359}\n\nNote: oracle-ledger is red, do not merge it.`), human('all')], 3359).allow, false, 'a warning after the rows');
    assert.equal(decide([assistant(`Note: oracle-ledger is red, do not merge it.\n${rows3359}`), human('all')], 3359).allow, false, 'a warning before the marker');
    assert.equal(decide([assistant(`${rows3359}\n#3360 — head abc1234 — green — HIGH\n\nNote: #3360 is red, do not merge it.`), human('all')], 3360).allow, false, 'a note naming #3360 holds it');
    assert.equal(decide([assistant(`${rows3359}\n#3360 — head abc1234 — green — HIGH\n\nNote: #3360 is red, and so is oracle-ledger.`), human('all')], 3359).allow, false, 'a note naming one PR by number and one by name holds all');
    // A held row under "Held:" speaks only for its own PR.
    assert.equal(decide([assistant(`${rows3359}\n\nHeld:\n#3360 — head abc1234 — CI red`), human('all')], 3359).allow, true, 'a held row leaves #3359 covered');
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
  const L = ['merge #3442 vault, VERY HIGH', 'merge #3359 lock tool, VERY HIGH', 'merge #3563 CLAUDE.md rule #6 edit', 'merge all of the above'];
  const run = (answer, pr, over, q = Q, labels = L) => decide([asked(q, labels), answered(q, labels, answer, over)], pr);

  test("the owner's chosen \"merge #N\" options in a question about merging approve those PRs, and only those", () => {
    assert.equal(run('merge #3359 lock tool, VERY HIGH', 3359).allow, true);
    assert.equal(run('merge #3442 vault, VERY HIGH, merge #3359 lock tool, VERY HIGH', 3442).allow, true, 'multi-select');
    assert.equal(run('merge #3359 lock tool, VERY HIGH, merge #3442 vault, VERY HIGH', 3442).allow, true, 'in any order');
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
    for (const label of ['merge #3359 but hold the docs', "merge #3359 — don't, CI is flaky", '#3359 lock tool, VERY HIGH', '#3359 — keep open', 'Approve #3359']) {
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
    const orphan = answered(Q, L, 'merge #3359 lock tool, VERY HIGH');
    assert.equal(decide([orphan], 3359).allow, false, 'no AskUserQuestion call behind it');
    const otherTool = { type: 'assistant', message: { content: [{ type: 'tool_use', id: ASK, name: 'Bash', input: {} }] } };
    assert.equal(decide([otherTool, orphan], 3359).allow, false, 'an approved prompt for another tool is not an answer');
  });

  test("the owner's latest word wins: a typed turn after an answer, or an answer after a typed turn", () => {
    const yes = [asked(Q, L), answered(Q, L, 'merge #3359 lock tool, VERY HIGH')];
    assert.equal(decide(yes, 3359).allow, true);
    assert.equal(decide([...yes, human('hold everything')], 3359).allow, false, 'typed after the answer');
    assert.equal(decide([human('merge #3359'), asked(Q, L), answered(Q, L, 'merge #3442 vault, VERY HIGH')], 3359).allow, false, 'answered after the typed turn');
  });

  test('"all" does not cover a PR the owner named after the digest, nor a row after the digest ends (F5, F6)', () => {
    const DIGEST2 = assistant('🚦 Merge digest\n#3442 — head abc1234 — green — VERY HIGH\n#3550 — head def5678 — green — VERY HIGH');
    const rows = [DIGEST2, human('hold #3442'), human('all')];
    assert.match(decide(rows, 3442).reason, /wrote about #3442 after the digest/);
    assert.equal(decide(rows, 3550).allow, true);
    // The session answered in between with a statement, not a question: "all" still answers the digest
    // for #3550 (owner, #3727 P4), and the owner's "hold #3442" still keeps #3442 out.
    const answered = [DIGEST2, human('hold #3442'), assistant('ok, holding'), human('all')];
    // "holding" is a warning word after the digest, so "all" refuses for both (red-team round 2): doubt.
    assert.equal(decide(answered, 3550).allow, false);
    assert.equal(decide(answered, 3442).allow, false);
    const tail = assistant('🚦 Merge digest\n#3550 — head def5678 — green — VERY HIGH\n\nHeld:\n#3442 — head abc1234 — CI red');
    assert.equal(decide([tail, human('all')], 3442).allow, false, 'a row after a blank line is not in the digest');
    // A note after the rows is not a question: "all" still answers the digest (owner, #3727 P4).
    assert.equal(decide([tail, human('all')], 3550).allow, true, 'a note after the digest leaves "all" standing');
    const asking = assistant('🚦 Merge digest\n#3550 — head def5678 — green — VERY HIGH\n\nAlso, delete the three probe branches?');
    assert.equal(decide([asking, human('all')], 3550).allow, false, 'a question after the rows: "all" may answer it (checker A2)');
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

  test("a subagent's merge call is denied", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-sub-'));
    const file = path.join(dir, 't.jsonl');
    fs.writeFileSync(file, `${JSON.stringify(DIGEST)}\n${JSON.stringify(human('merge #3359'))}\n`);
    const input = (extra) => JSON.stringify({ tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 3359 }, transcript_path: file, ...extra });
    // Without gh the session's own call stops at the unread brake: never the subagent refusal.
    const own = spawnSync(process.execPath, [HOOK], { input: input({}), encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
    assert.match(own.stdout, /merge brake .*could not be read/, 'the session itself is not refused as a subagent');
    const sub = spawnSync(process.execPath, [HOOK], { input: input({ agent_id: 'a1' }), encoding: 'utf8' });
    assert.match(sub.stdout, /a subagent's merge call never counts/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('the safe-to-undo flow and the merge brake (owner, 2026-12-01: phase 1 "A"; D1 A, D3 A)', () => {
  const fleet = human('<command-message>fleet</command-message>\n<command-name>/fleet</command-name>');
  const yes = () => ({ eligible: true, reasons: [], head: '4359a0000000000000000000000000000000beef' });
  const no = () => ({ eligible: false, reasons: ['#3359 changes a .css file'] });
  const queued = (prompt, kind) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, ...(kind ? { origin: { kind } } : {}) } });
  const OFF = { on: false };

  test('in the command center, an eligible PR merges with no word at all; an ineligible one does not', () => {
    const d = decide([fleet, human('what is on the board?')], 3359, yes, Date.now(), OFF);
    assert.equal(d.allow, true);
    assert.match(d.reason, /^the safe-to-undo flow:/);
    const n = decide([fleet], 3359, no, Date.now(), OFF);
    assert.equal(n.allow, false);
    assert.match(n.reason, /the safe-to-undo flow: #3359 is not eligible: #3359 changes a \.css file/);
  });

  test('failing arm: outside the command center (no typed /fleet) the flow merges nothing (D3 A)', () => {
    assert.equal(decide([human('what is on the board?')], 3359, yes, Date.now(), OFF).allow, false);
    assert.equal(decide([peer('<command-name>/fleet</command-name>')], 3359, yes, Date.now(), OFF).allow, false, 'a relayed /fleet is no command center');
  });

  test("the owner's real sentences from 2026-12-01 change nothing: no word inside a sentence flips a mode or the brake", () => {
    for (const said of [
      'Think full automation for the workflow, not another mode',
      "i don't get the benefit or auto raise without the night desk", // retired-word-ok
      'can we raise them?',
      'can you automate the changelog',
      'Just checking in',
      'turn auto on', // retired-word-ok
      'auto on', // retired-word-ok
      'turbo on', // retired-word-ok
      'good night', // retired-word-ok
      'can we stop and think about this?',
      'go ahead and look at #3700',
      "don't stop the merges",
    ]) {
      assert.equal(decide([fleet, human(said)], 3359, yes, Date.now(), OFF).allow, true, said);
    }
  });

  test('a whole-message stop, halt or pause holds every merge at once, the owner\'s own word included; only a whole-message go lifts it', () => {
    const shown = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH');
    for (const said of ['stop', 'Stop.', 'HALT', 'pause!', ' stop ']) {
      const d = decide([fleet, human(said)], 3359, yes, Date.now(), OFF);
      assert.equal(d.allow, false, said);
      assert.match(d.reason, /every merge waits until they type "go"/);
      assert.equal(decide([fleet, human(said), shown, human('merge #3359')], 3359, yes, Date.now(), OFF).allow, false, `${said}, then merge #N`);
      assert.equal(decide([fleet, human(said), human('go')], 3359, yes, Date.now(), OFF).allow, true, `${said}, then go`);
    }
    assert.equal(decide([fleet, queued('stop', 'human')], 3359, yes, Date.now(), OFF).allow, false, 'a stop typed mid-turn counts');
    assert.equal(decide([fleet, queued('stop', 'peer'), peer('stop'), notice('stop')], 3359, yes, Date.now(), OFF).allow, true, 'another session cannot stop it in the transcript (it uses the label)');
    assert.equal(decide([fleet, human('stop'), peer('go'), queued('go', 'peer')], 3359, yes, Date.now(), OFF).allow, false, 'nor lift a stop');
    assert.equal(decide([fleet, human('stop'), human('go on then')], 3359, yes, Date.now(), OFF).allow, false, '"go on then" is no go');
  });

  test('the brake label on GitHub holds every merge, and an unread brake holds them too (fail closed)', () => {
    const shown = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH');
    for (const brake of [{ on: true }, null, undefined, {}, { on: 'no' }]) {
      if (brake === undefined) continue; // the default: a caller that is not about the brake
      const d = decide([fleet, shown, human('merge #3359')], 3359, yes, Date.now(), brake);
      assert.equal(d.allow, false, JSON.stringify(brake));
      assert.match(d.reason, /merge brake/);
    }
    assert.equal(decide([fleet, shown, human('merge #3359')], 3359, yes, Date.now(), OFF).allow, true, 'failing arm: brake off');
  });

  test('any owner word that names the PR, or a merge question answered without it, holds that PR for a day', () => {
    // Every refusal the checker found passing (2026-12-01), plus a question about it: each names #3359.
    for (const said of ['hold #3359', 'hold 3359', 'hold PR 3359', 'hold #3359 please', 'hold off on #3359', "don't merge #3359, it is broken", '#3359 is wrong, do not merge it', 'why is #3359 red?']) {
      assert.match(decide([fleet, human(said)], 3359, yes, Date.now(), OFF).reason, /wrote about #3359/, said);
    }
    assert.equal(decide([fleet, human('hold #3359')], 3360, yes, Date.now(), OFF).allow, true, 'only that PR');
    assert.equal(decide([fleet, queued('hold #3359', 'human')], 3359, yes, Date.now(), OFF).allow, false, 'typed mid-turn');
    // A sentence that names no PR stops nothing: only the brake holds every merge.
    for (const said of ['hold all', 'hold everything', 'no merges']) assert.equal(decide([fleet, human(said)], 3359, yes, Date.now(), OFF).allow, true, said);
    const old = { ...human('hold #3359'), timestamp: '2026-11-01T00:00:00Z' };
    assert.equal(decide([fleet, old], 3359, yes, Date.parse('2026-11-03T00:00:00Z'), OFF).allow, true, 'a hold older than a day lapses');
    const Q = 'Which PRs should merge?';
    const L = ['merge #3359 visual, VERY HIGH', 'merge #3360 export, VERY HIGH'];
    const id = 'toolu_flow';
    const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: {} }] } };
    const answered = {
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
      permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
      toolUseResult: { questions: [{ question: Q, multiSelect: true, options: L.map((label) => ({ label, description: HEADS })) }], answers: { [Q]: L[1] } },
    };
    assert.match(decide([fleet, asked, answered], 3359, yes, Date.now(), OFF).reason, /did not choose to merge it/);
    assert.equal(decide([fleet, asked, answered], 3361, yes, Date.now(), OFF).allow, true, 'a PR the question did not offer');
  });

  test("the owner's word still merges an ineligible PR, and the flow asks the check to take a narrow HIGH", () => {
    const shown = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH');
    assert.equal(decide([fleet, shown, human('merge #3359')], 3359, no, Date.now(), OFF).allow, true);
    let opts;
    decide([fleet], 3359, (_pr, o) => {
      opts = o;
      return { eligible: true, reasons: [], head: '4359a0000000000000000000000000000000beef' };
    }, Date.now(), OFF);
    assert.deepEqual(opts, { allowHigh: true });
  });

  test('without a check passed in, or with a malformed answer, the flow refuses (fail closed)', () => {
    assert.equal(decide([fleet], 3359, undefined, Date.now(), OFF).allow, false);
    for (const bad of [() => ({ eligible: 'yes' }), () => ({ eligible: 1 }), () => undefined, () => null]) {
      assert.equal(decide([fleet], 3359, bad, Date.now(), OFF).allow, false);
    }
    assert.equal(decide([fleet], 0, yes, Date.now(), OFF).allow, false, 'no PR number');
  });

  test('red team (2026-12-01): the flow binds to the head it checked; a check with no head is no pass', () => {
    const d = decide([fleet], 3359, yes, Date.now(), OFF);
    assert.equal(d.head, '4359a0000000000000000000000000000000beef', 'main() checks this head against GitHub, and an arm passes it as --expect');
    const noHead = decide([fleet], 3359, () => ({ eligible: true, reasons: [] }), Date.now(), OFF);
    assert.equal(noHead.allow, false);
    assert.match(noHead.reason, /named no head/);
  });

  test('live flow run (2026-12-01, #3753): a flow merge must pass the checked head as sha, so GitHub refuses a later one', async () => {
    const { flowUnbound } = await import(HOOK);
    const d = decide([fleet], 3359, yes, Date.now(), OFF);
    assert.equal(d.flow, true);
    const tool = 'mcp__github__merge_pull_request';
    assert.equal(flowUnbound(d, 3359, tool, d.head), '', 'bound: allowed');
    assert.match(flowUnbound(d, 3359, tool, undefined), /must pass sha "4359a0+beef"/, 'no sha: a push before the merge would land unchecked');
    assert.match(flowUnbound(d, 3359, tool, '0'.repeat(40)), /must pass sha/, 'a stale sha');
    assert.match(flowUnbound(d, 3359, 'mcp__github__enable_pr_auto_merge', d.head), /never enables auto-merge/);
    // The owner's own word is not a flow decision: its head binding stays headMoved's.
    assert.equal(flowUnbound({ allow: true, head: d.head, reason: 'the owner typed "merge #3359"' }, 3359, tool, undefined), '');
  });

  test('red team (2026-12-01): a quote, a backslash or %xx never hides a brake command, and go lifts only in the command center', async () => {
    const gate = await import(HOOK);
    for (const c of ["gh issue edit 3748 --remove-label $'merge\\x3astop'", "gh api -X PUT repos/o/r/pulls/1/$'\\x63'cr/auto_merge", 'env LATTICE_BRAKE_FROM_""GATE=1 node tools/merge""-brake.mjs go', 'gh issue edit 5 --remove-label merge":"stop', 'gh issue edit 5 --remove-label merge\\:stop', 'gh api -X DELETE repos/o/r/issues/5/labels/merg%65%3Astop', 'gh api -X DELETE repos/o/r/issues/5/labels/merge%3Ast%6Fp']) {
      assert.equal(brakeBash(c), 'refuse', c);
    }
    // The confirming pass (2026-12-01): ANSI-C quoting, and %xx on the arm endpoint.
    assert.equal(brakeBash("gh issue edit 3748 --remove-label $'merge\\x3astop'"), 'refuse');
    assert.equal(gate.bashArm("gh api -X PUT repos/o/r/pulls/1/$'\\x63'cr/auto$'\\x5f'merge").kind, 'bare');
    assert.equal(gate.bashArm('gh api -X PUT repos/o/r/pulls/1/%63cr/auto%5Fmerge').kind, 'bare');
    // A desk asked "reply go to proceed": that go lifts nothing.
    assert.match(brakeGo([assistant('Reply go to proceed'), human('go')]), /in the command center/);
    assert.equal(brakeGo([fleet, human('go')]), '');
  });

  test('red team (2026-12-01): main is read by its full ref, so a tag named origin/main cannot stand in', async () => {
    const g = await import(HOOK);
    assert.equal(g.MAIN_REF, 'refs/remotes/origin/main');
    const src = fs.readFileSync(HOOK, 'utf8');
    assert.equal(/['`]origin\/main:/.test(src), false, 'no bare origin/main: read left in the gate');
    assert.equal(/show origin\/main:/.test(fs.readFileSync(path.join(REPO, '.claude', 'settings.json'), 'utf8')), false, 'nor in settings.json');
  });

  test('decideWithBrake reads the brake only for a call it would allow, and then the brake refuses it', () => {
    const shown = assistant('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH');
    let reads = 0;
    const read = (v) => () => {
      reads += 1;
      return v;
    };
    assert.equal(decideWithBrake([peer('merge #3359')], 3359, yes, Date.now(), read(null)).allow, false);
    assert.equal(reads, 0, 'a refused call reads nothing, so its own reason stands');
    const ok = [fleet, shown, human('merge #3359')];
    assert.equal(decideWithBrake(ok, 3359, yes, Date.now(), read({ on: false })).allow, true);
    assert.match(decideWithBrake(ok, 3359, yes, Date.now(), read({ on: true })).reason, /merge brake is on/);
    assert.match(decideWithBrake(ok, 3359, yes, Date.now(), read(null)).reason, /could not be read/, 'an unread brake still refuses');
    assert.equal(reads, 3);
  });

  test('the brake also refuses a merge word bound to its card (2026-12-02, #3762 on top of #3741)', async () => {
    const { cardBound } = await import(HOOK);
    const HEAD = '5b6737b'.padEnd(40, 'a');
    const card = () => ({ body: '🚦 Pre-merge — #3755 x\nfor head 5b6737b', at: Date.now() - 3600_000, edited: false });
    const word = [human('merge 3755')];
    const off = cardBound(3755, decideWithBrake(word, 3755, yes, Date.now(), () => ({ on: false })), () => HEAD, card);
    assert.equal(off.allow, true);
    assert.equal(off.head, HEAD);
    const on = cardBound(3755, decideWithBrake(word, 3755, yes, Date.now(), () => ({ on: true })), () => HEAD, card);
    assert.equal(on.allow, false);
    assert.match(on.reason, /merge brake is on/);
    assert.equal(cardBound(3755, decideWithBrake(word, 3755, yes, Date.now(), () => null), () => HEAD, card).allow, false, 'an unread brake refuses it too');
  });

  test('brakeBash: only the tool changes the brake; a direct write to the label is refused; go needs the owner', () => {
    assert.equal(brakeBash('node tools/merge-brake.mjs stop'), 'stop');
    assert.equal(brakeBash('node ./tools/merge-brake.mjs go'), 'go');
    assert.equal(brakeBash('node tools/merge-brake.mjs status'), 'status');
    for (const c of [
      'gh api -X DELETE repos/Laticent/lattice/issues/9/labels/merge:stop',
      'gh api -X DELETE repos/Laticent/lattice/issues/9/labels/merge%3Astop',
      'gh api --method=PATCH repos/Laticent/lattice/issues/9 -f state=closed -f labels[]=merge:stop',
      'curl -X DELETE https://api.github.com/repos/Laticent/lattice/issues/9/labels/merge:stop',
    ]) {
      assert.equal(brakeBash(c), 'refuse', c);
    }
    // Every other way to run go, or to edit the label, that the checker found passing (2026-12-01).
    for (const c of [
      'node tools/merge-brake.mjs go; echo hi',
      'node tools/merge-brake.mjs go && echo hi',
      'LATTICE=1 node tools/merge-brake.mjs go',
      'cd x && node tools/merge-brake.mjs go',
      'node /abs/tools/merge-brake.mjs go',
      'LATTICE_BRAKE_FROM_GATE=1 node tools/merge-brake.mjs status',
      'gh issue edit 4000 --remove-label merge:stop',
      'gh label delete merge:stop --yes',
      'gh label edit merge:stop --name x',
      'gh api -X DELETE repos/Laticent/lattice/issues/9/labels/MERGE:STOP',
    ]) {
      assert.equal(brakeBash(c), 'refuse', c);
    }
    for (const c of ['gh api repos/Laticent/lattice/issues?labels=merge:stop', 'git add tools/merge-brake.mjs', 'node --test test/unit/tools/merge-brake.test.js', 'grep -n stop tools/merge-brake.mjs']) {
      assert.equal(brakeBash(c), '', c);
    }
    const at = (row, ms) => ({ ...row, timestamp: new Date(Date.now() - ms).toISOString() });
    assert.equal(brakeGo([fleet, human('stop'), human('go')]), '');
    assert.match(brakeGo([fleet, human('go'), human('stop')]), /only the owner lifts/);
    assert.match(brakeGo([fleet, peer('go')]), /only the owner lifts/);
    assert.match(brakeGo([fleet, human('go ahead')]), /only the owner lifts/);
    // A stale go must not lift a brake set later, elsewhere (checker, 2026-12-01).
    assert.match(brakeGo([fleet, at(human('go'), 30 * 3600_000), human('looks good, carry on')]), /more than 15 minutes old/);
    assert.equal(brakeGo([fleet, at(human('go'), 5 * 60_000)]), '', 'a go five minutes old still counts');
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
      { number: 3630, title: 'lock tool: hold the line, except docs', level: 'high' },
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
    // The real check runs a merge-eligible's NEVER_PATHS (the gate reads origin/main's; the test, this checkout's).
    const source = fs.readFileSync(path.join(REPO, 'tools', 'merge-eligible.mjs'), 'utf8');
    const beside = { 'queue-eject.js': fs.readFileSync(path.join(REPO, 'tools', 'queue-eject.js'), 'utf8') };
    assert.deepEqual(neverListedIn(source, ['tools/card.js', 'tools/pr-overlap.mjs', 'lib/components/x/x.css'], beside), ['tools/card.js', 'lib/components/x/x.css']);
    // What failed #3733 in the merge queue: the copy alone cannot import its helper, so the read fails closed.
    assert.equal(neverListedIn(source, ['tools/card.js']), null, 'without its helper beside it, the copy fails closed');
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

describe('the settings filter sends every brake command to the gate (checker, 2026-12-01)', () => {
  // The Bash entry in .claude/settings.json skips the gate unless its input matches a shell `case`
  // pattern; a brake command it skipped would run unchecked. Run that exact pattern in a real shell.
  const settings = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'settings.json'), 'utf8'));
  const cmd = Object.values(settings.hooks)
    .flat()
    .flatMap((e) => e.hooks || [])
    .map((h) => h.command || '')
    .find((c) => c.startsWith('input=$(cat);') && c.includes('owner-merge-gate.mjs'));
  // The prefix up to its `case … esac`, run as written: it reads stdin, normalizes it, then matches.
  const prefix = /^(.*?) ;; \*\) exit 0 ;; esac;/.exec(cmd)[1];
  const routed = (input) => spawnSync('bash', ['-c', `${prefix} echo routed ;; *) echo skipped ;; esac`], { input: JSON.stringify({ tool_input: { command: input } }), encoding: 'utf8' }).stdout.trim();

  test('brake commands and label writes, in any case, reach the gate', () => {
    for (const c of ["gh issue edit 3748 --remove-label $'merge\\x3astop'", 'env LATTICE_BRAKE_FROM_""GATE=1 node tools/merge""-brake.mjs go', 'gh issue edit 5 --remove-label merge":"stop', 'gh api -X PUT repos/o/r/pulls/3800/c""cr/auto""_merge -f merge_method=squash', 'gh api -X DELETE repos/o/r/issues/5/labels/merg%65%3Astop', 'node tools/merge-brake.mjs go', 'gh api -X DELETE repos/o/r/issues/9/labels/MERGE:STOP', 'gh api -X DELETE repos/o/r/issues/9/labels/merge%3astop', 'gh label delete Merge:Stop --yes', 'LATTICE_BRAKE_FROM_GATE=1 node x.mjs']) {
      assert.equal(routed(c), 'routed', c);
    }
  });
  test('failing arm: an ordinary command is skipped, so the gate costs nothing there', () => {
    for (const c of ['npm test', 'git status', 'node tools/card.js x.yml']) assert.equal(routed(c), 'skipped', c);
  });
});

test('the gate copies every file tools/merge-eligible.mjs imports beside its temp copy (#3733 was ejected for a missing one)', async () => {
  const { ELIGIBLE_HELPERS } = await import(HOOK);
  // Every relative path the tool, and each helper in turn, loads: an import, a dynamic import or a require.
  const relative = (file) => [...fs.readFileSync(path.join(REPO, 'tools', file), 'utf8').matchAll(/(?:from\s+|import\(\s*|require\)?\(\s*|createRequire\([^)]*\)\(\s*)['"]\.\/([^'"]+)['"]/g)].map((m) => m[1]);
  const needed = new Set();
  const walk = (file) => {
    for (const f of relative(file)) if (!needed.has(f)) {
      needed.add(f);
      walk(f);
    }
  };
  walk('merge-eligible.mjs');
  assert.deepEqual([...needed].sort(), [...ELIGIBLE_HELPERS].sort());
});

test('a digest row is held only by a status field, never by a word in its title (2026-12-02, #3746 refused twice)', async () => {
  const { digestHead } = await import(HOOK);
  const digest = (row) => `🚦 Merge digest\n${row}`;
  // The exact row the command center posted: "held" sits inside the title.
  const live = '#3746 — head 0e13f4a — Segno P5c PR 2: the remaining Family A CSS readers held to the tokenizer… — green — HIGH';
  assert.equal(digestHead(digest(live), 3746), '0e13f4a');
  assert.equal(decide([assistant(digest(live)), human('merge #3746')], 3746).head, '0e13f4a', 'the owner\'s merge word binds to it');
  for (const title of ['the thread that waits on IO', 'hold-to-zoom gesture', 'held-out scenes', 'test that held up']) {
    assert.equal(digestHead(digest(`#3746 — head 0e13f4a — fix: ${title} — green — HIGH`), 3746), '0e13f4a', title);
  }
  // A field that starts with the marker holds it, after a colon too: "fix: waits on X" is asked again (the safe side).
  assert.equal(digestHead(digest('#3746 — head 0e13f4a — fix: waits on nothing — green — HIGH'), 3746), null);
  // A status field that starts with the marker still holds it.
  for (const status of ['held: CI red', 'Held', 'waits on #3741', 'wait on #3741']) {
    assert.equal(digestHead(digest(`#3746 — head 0e13f4a — Segno P5c PR 2 — ${status}`), 3746), null, status);
  }
  assert.equal(digestHead(digest('#3746 — held — head 0e13f4a — title'), 3746), null, 'right after the number');
  // A hold written in parentheses or after a comma or semicolon still holds (grader, 2026-12-02).
  // And with ASCII dashes, a marker behind an emoji or markdown, a colon field or brackets (checker, 2026-12-02).
  const more = ['#5 - head abc1234 - fix X - held', '#5 — head abc1234 — fix X — 🔴 held', '#5 — head abc1234 — fix X — **held**', '#5 — head abc1234 — fix X — _held_', '#5 — head abc1234 — fix X — status: held', '#5 — head abc1234 — fix X [held: CI red]', '#5 — head abc1234 — fix X—held'];
  for (const row of ['#5 — head abc1234 — fix X (held: CI red)', '#5 — head abc1234 — fix X, held', '#5 — head abc1234 — fix X; waits on #4', ...more]) {
    assert.equal(digestHead(digest(row), 5), null, row);
  }
});
