/**
 * Unit: tools/arm-batch-core.mjs (the order a batch of approved PRs arms in), tools/arm-batch.mjs's
 * pure helpers, and the merge gate's refusal of an arm the plan holds back (`armBlock`).
 *
 * The fixture is the 10:15Z batch of 2026-12-01, which the command center armed in answer order
 * (owner: "this is a failure in our workflow", event 112a5d59-2c12-4678-81a8-947babd98c14). No gh and
 * no git: plain objects in, a plan out.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'arm-batch-1015.json'), 'utf8')).prs;

let core;
let cli;
let gate;
before(async () => {
  core = await import(path.join(ROOT, 'tools', 'arm-batch-core.mjs'));
  cli = await import(path.join(ROOT, 'tools', 'arm-batch.mjs'));
  gate = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
});

const batch = () => FIXTURE.map((p) => p.number);
const without = (...gone) => FIXTURE.filter((p) => !gone.includes(p.number));
const armed = (prs, ...nums) => prs.map((p) => (nums.includes(p.number) ? { ...p, armed: true } : p));
const numbers = (plan) => plan.arm.map((a) => a.number);

describe('the 10:15 batch', () => {
  test('orders disjoint PRs first, then each overlapping group smallest first', () => {
    const plan = core.planArming({ batch: batch(), open: FIXTURE });
    assert.deepEqual(plan.order, [[3704], [3718], [3716, 3725, 3719, 3721], [3724, 3637, 3645]]);
  });

  test('arms every PR that shares no file with one ahead of it, and holds the rest', () => {
    const plan = core.planArming({ batch: batch(), open: FIXTURE });
    // #3725 shares no file with #3716 (only fleet.md with #3719, behind it), so the two arm together.
    assert.deepEqual(numbers(plan), [3704, 3718, 3716, 3725, 3724]);
    assert.deepEqual(
      plan.held.map((h) => h.number),
      [3719, 3721, 3637, 3645],
    );
    assert.match(plan.held.find((h) => h.number === 3637).why, /after #3724 .*share 23 files/);
    assert.match(plan.held.find((h) => h.number === 3719).why, /after #3716 .*engineering\/owner-profile\.md/);
  });

  test('answer order changes nothing: the plan is the same whatever order the owner picked in', () => {
    const a = core.planArming({ batch: batch(), open: FIXTURE });
    const b = core.planArming({ batch: batch().reverse(), open: [...FIXTURE].reverse() });
    assert.deepEqual(b, a);
  });

  test('no two PRs it arms share a file', () => {
    const plan = core.planArming({ batch: batch(), open: FIXTURE });
    const files = new Map(FIXTURE.map((p) => [p.number, new Set(p.files)]));
    const arms = numbers(plan);
    for (const a of arms) for (const b of arms) if (a < b) assert.deepEqual([...files.get(a)].filter((f) => files.get(b).has(f)), [], `#${a} and #${b}`);
  });

  test('every arm carries the head the plan read', () => {
    const plan = core.planArming({ batch: batch(), open: FIXTURE });
    for (const a of plan.arm) assert.equal(a.sha, FIXTURE.find((p) => p.number === a.number).sha);
  });
});

describe('a held PR arms once the PR ahead of it lands', () => {
  test('#3716 merged, #3725 still armed: #3719 waits on #3725', () => {
    const open = armed(without(3716, 3704, 3718), 3724, 3725);
    const plan = core.planArming({ batch: [3719, 3721, 3637, 3645], open });
    assert.deepEqual(numbers(plan), []);
    assert.match(plan.held.find((h) => h.number === 3719).why, /after #3725 \(armed\).*fleet\.md/);
  });

  test('#3716 and #3725 merged: #3719 arms next, #3721 waits on it', () => {
    // A later run: #3716 and #3725 landed, so they are no longer open; #3724 is still armed.
    const open = armed(without(3716, 3725, 3704, 3718), 3724);
    const plan = core.planArming({ batch: [3719, 3721, 3637, 3645, 3724], open });
    assert.deepEqual(numbers(plan), [3719]);
    assert.deepEqual(plan.already, [3724]);
    assert.match(plan.held.find((h) => h.number === 3721).why, /after #3719/);
    assert.match(plan.held.find((h) => h.number === 3637).why, /after #3724 \(armed\)/);
  });

  test('a PR in the merge queue blocks the same way as an armed one', () => {
    const open = without(3716).map((p) => (p.number === 3719 ? { ...p, queued: true } : p));
    const plan = core.planArming({ batch: [3725], open });
    assert.deepEqual(numbers(plan), []);
    assert.match(plan.held[0].why, /after #3719 \(in the merge queue\)/);
  });

  test('an armed PR whose CI failed blocks nothing: it cannot enter the queue', () => {
    const open = without(3716).map((p) => (p.number === 3719 ? { ...p, armed: true, blocked: '`ci` failed on its head' } : p));
    const plan = core.planArming({ batch: [3725], open });
    assert.deepEqual(numbers(plan), [3725]);
  });
});

describe('disjoint PRs arm in parallel', () => {
  test('a batch that shares no file arms every PR at once', () => {
    const plan = core.planArming({ batch: [3704, 3718, 3716, 3724], open: FIXTURE });
    assert.deepEqual(numbers(plan).sort(), [3704, 3716, 3718, 3724]);
    assert.deepEqual(plan.held, []);
  });

  test('a PR outside the batch that is armed still holds a batch PR that shares its files', () => {
    const plan = core.planArming({ batch: [3637], open: armed(FIXTURE, 3724) });
    assert.deepEqual(numbers(plan), []);
    assert.match(plan.held[0].why, /after #3724 \(armed\)/);
  });
});

describe('declared dependencies', () => {
  test('waitsOn reads the BATON block of a living comment only', () => {
    const living = `${core.LIVING_MARKER}\n**🔁 Relay handoff**\n\n\`\`\`\nbaton: held\nwaits on: #3719, #3725\n\`\`\`\n`;
    assert.deepEqual(core.waitsOn(living), [3719, 3725]);
    assert.deepEqual(core.waitsOn(living.replace('waits on: #3719, #3725', 'waits on: none')), []);
    assert.deepEqual(core.waitsOn(`quoted: ${living}`), []);
    assert.deepEqual(core.waitsOn(null), []);
  });

  test('a PR that waits on an open PR is held, and moves after it', () => {
    const open = FIXTURE.map((p) => (p.number === 3704 ? { ...p, waitsOn: [3718] } : p));
    const plan = core.planArming({ batch: [3704, 3718], open });
    assert.deepEqual(plan.order.flat(), [3718, 3704]);
    assert.deepEqual(numbers(plan), [3718]);
    assert.match(plan.held[0].why, /waits on #3718/);
  });

  test('a dependency that merged frees it; one that closed unmerged does not', () => {
    const open = without(3718).map((p) => (p.number === 3704 ? { ...p, waitsOn: [3718] } : p));
    assert.deepEqual(numbers(core.planArming({ batch: [3704], open, merged: new Set([3718]) })), [3704]);
    assert.match(core.planArming({ batch: [3704], open }).held[0].why, /waits on #3718 .*not merged/);
  });

  test('a stacked PR is held until its base is main', () => {
    const open = FIXTURE.map((p) => (p.number === 3704 ? { ...p, base: 'feat/other' } : p));
    assert.match(core.planArming({ batch: [3704], open }).held[0].why, /base is feat\/other/);
  });
});

describe('the report and the CLI helpers', () => {
  test('formatPlan prints the order, what to arm with its head, and why each waits', () => {
    const text = core.formatPlan(core.planArming({ batch: batch(), open: FIXTURE }));
    assert.match(text, /^arm-batch: 9 PRs; 5 to arm now, 0 already armed or queued, 4 held$/m);
    assert.match(text, /^ {2}3\. #3716 → #3725 → #3719 → #3721$/m);
    assert.match(text, /^ {2}#3716 {2}head [0-9a-f]{7}$/m);
    assert.match(text, /^ {2}#3645 {2}after #3724 \(ahead of it in this batch\)/m);
  });

  test('queuedFrom reads PR numbers from the merge queue branches only', () => {
    const refs = [{ ref: 'refs/heads/gh-readonly-queue/main/pr-3716-abc123' }, { ref: 'refs/heads/gh-readonly-queue-notes' }, { ref: 'refs/heads/main' }];
    assert.deepEqual([...cli.queuedFrom(refs)], [3716]);
  });

  test('parseArgs takes a batch or one --check, never both', () => {
    assert.deepEqual(cli.parseArgs(['#3716', '3719']).prs, [3716, 3719]);
    assert.equal(cli.parseArgs(['--check', '#3719']).check, 3719);
    assert.throws(() => cli.parseArgs(['--check', '3719', '3716']), /no batch/);
    assert.throws(() => cli.parseArgs([]), /name the PRs/);
  });
});

describe('the merge gate refuses an arm the plan holds back', () => {
  const tool = 'mcp__github__enable_pr_auto_merge';

  test('a held PR is refused, with the reason and the command to run', () => {
    const why = gate.armBlock(tool, 3719, (pr) => ({ pr, armable: false, why: 'after #3716 (armed): they share 1 file' }));
    assert.match(why, /#3719 is not next to arm: after #3716/);
    assert.match(why, /node tools\/arm-batch\.mjs/);
  });

  test('a PR the plan arms goes through', () => {
    assert.equal(gate.armBlock(tool, 3716, (pr) => ({ pr, armable: true, why: '' })), '');
  });

  test('fails closed: no answer, a malformed answer, or an answer about another PR', () => {
    assert.match(gate.armBlock(tool, 3716, () => null), /gave no answer/);
    assert.match(gate.armBlock(tool, 3716, () => ({ armable: 'yes' })), /not next to arm/);
    assert.match(gate.armBlock(tool, 3716, () => ({ pr: 3704, armable: true })), /not next to arm/);
  });

  test('a merge call is not an arm, so the plan is not asked', () => {
    let asked = false;
    assert.equal(gate.armBlock('mcp__github__merge_pull_request', 3716, () => { asked = true; }), '');
    assert.equal(asked, false);
  });

  test('the gate copies every file arm-batch imports from origin/main', () => {
    const seen = new Set();
    const walk = (f) => {
      if (seen.has(f)) return;
      seen.add(f);
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const m of src.matchAll(/^import [^'"]*['"](\.\/[^'"]+)['"]/gm)) walk(path.posix.join(path.posix.dirname(f), m[1]));
    };
    walk('tools/arm-batch.mjs');
    assert.deepEqual([...seen].sort(), [...gate.ARM_BATCH_FILES].sort());
  });

  test('the safe-to-undo flow never merges the arming tool, the files it imports, the lock tool or the usage reader', async () => {
    const night = await import(path.join(ROOT, 'tools', 'merge-eligible.mjs'));
    const files = [
      ...gate.ARM_BATCH_FILES,
      'tools/baton.js',
      'tools/relay-core.js',
      'tools/relay-word.js',
      'tools/cc-query.mjs',
      'tools/cc-query-core.mjs',
      'tools/merge-order.mjs',
      'tools/merge-question.mjs',
      'tools/ask-once.mjs',
      'test/unit/tools/arm-batch.test.js',
      'test/fixtures/arm-batch-1015.json',
      'test/unit/tools/owner-merge-gate.test.js',
      'test/unit/tools/owner-merge-gate.fuzz.test.js',
      'test/fixtures/owner-merge-gate-fuzz.json',
    ];
    for (const f of files) assert.match(night.pathReason(f) || '', /control-plane/, f);
    // Outside the allowed roots altogether: package.json and lefthook.yml never merge at night either.
    for (const f of ['package.json', 'lefthook.yml']) assert.notEqual(night.pathReason(f), '', f);
    assert.equal(night.pathReason('tools/pr-overlap.mjs'), '');
  });

  test('the gate and arm-batch name the same variable for a gate-run --arm', () => {
    assert.equal(gate.ARM_GATE_ENV, cli.ARM_GATE_ENV);
  });
});

describe('the merge gate on Bash: a bare arm is refused, the gate itself runs arm-batch --arm', () => {
  // The harness stamps every row; the gate refuses an approval it cannot date.
const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: new Date().toISOString() });
  const peer = (text) => ({ type: 'user', origin: { kind: 'peer' }, message: { content: text } });
  const EP = 'repos/Laticent/lattice/pulls/3725/ccr/auto_merge';
  const PUT = `gh api -X PUT ${EP} -f merge_method=squash`;
  const RUN = 'node tools/arm-batch.mjs 3716 --arm';
  const kind = (c) => gate.bashArm(c).kind;

  test('only the exact command is a batch', () => {
    assert.deepEqual(gate.bashArm('node tools/arm-batch.mjs 3716 3719 --arm'), { kind: 'batch', prs: [3716, 3719] });
    assert.deepEqual(gate.bashArm('  node ./tools/arm-batch.mjs --arm 3716  '), { kind: 'batch', prs: [3716] });
    // Every other shape is not a batch; arm-batch run that way refuses --arm itself (no gate variable).
    for (const c of [
      'node --no-warnings tools/arm-batch.mjs 3716 --arm',
      'timeout 120 node tools/arm-batch.mjs 3716 --arm',
      "bash -c 'node tools/arm-batch.mjs 3716 --arm'",
      'node tools/arm-batch.mjs 3716 #3719 --arm',
      `cd /x && ${RUN}`,
      `${RUN} | tee log`,
      'node tools/arm-batch.mjs --arm',
      'node tools/arm-batch.mjs 0 --arm',
      'node tools/arm-batch.mjs 3716 3719',
    ]) {
      assert.notEqual(kind(c), 'batch', c);
    }
  });

  test('any text that names the endpoint with a write is a bare arm, in every shape', () => {
    for (const c of [
      PUT,
      `gh api ${EP} -f merge_method=squash`,
      `gh api --method=PUT ${EP}`,
      `gh api -XPUT ${EP}`,
      `gh api -X put ${EP}`,
      `curl -X PUT https://api.github.com/${EP}`,
      `curl -T body.json https://api.github.com/${EP}`,
      `curl --upload-file body.json https://api.github.com/${EP}`,
      `gh api -X DELETE ${EP}; ${PUT}`,
      `cd /x && ${PUT}`,
      `for n in 1 2; do ${PUT}; done`,
      `GH_HOST=github.com ${PUT}`,
      `echo 1 | xargs -I {} ${PUT}`,
      `timeout 30 ${PUT}`,
      `if ${PUT}; then echo ok; fi`,
      `! ${PUT}`,
      `bash -c '${PUT}'`,
      `node -e "require('child_process').execSync('${PUT}')"`,
      `echo \`${PUT}\``,
      `/usr/bin/gh api -X PUT ${EP}`,
      `gh api -X PUT \\\n  ${EP}`,
      // Disguised spellings (review session, design v4 phase 1)
      'E=auto_merge; gh api -X PUT repos/o/r/pulls/1/ccr/$E',
      'gh api -X PUT repos/o/r/pulls/1/ccr/auto_""merge',
      'gh api -X PUT repos/o/r/pulls/1/ccr/auto\\_merge',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell variable, written on purpose
      'A=auto; gh api -X PUT "repos/o/r/pulls/1/ccr/${A}_merge"',
    ]) {
      assert.equal(kind(c), 'bare', c);
    }
  });

  test("naming the gate's variable is refused: only the gate sets it", () => {
    assert.equal(kind(`${cli.ARM_GATE_ENV}=1 node tools/arm-batch.mjs 3716 --arm`), 'bare');
    assert.equal(kind(`export ${cli.ARM_GATE_ENV}=1`), 'bare');
  });

  test('a disarm, a read and text without a write run', () => {
    assert.equal(kind(`gh api -X DELETE ${EP}`), 'none');
    assert.equal(kind("gh api repos/o/r/pulls/1 --jq '.auto_merge'"), 'none');
    assert.equal(kind(`gh api ${EP}`), 'none');
    assert.equal(kind('grep -rn auto_merge tools/'), 'none');
    assert.equal(kind("grep -n -- '--arm' tools/arm-batch.mjs"), 'none');
    assert.equal(kind(`cat > notes.md <<'X'\nRun \`${RUN}\` to arm a batch.\nX`), 'none');
  });

  const ok = { decideOne: (pr) => ({ allow: true, reason: '', head: `${pr}abc` }) };

  test('a bare write is refused and names arm-batch and the Write tool', () => {
    assert.match(gate.decideBash(PUT, ok).deny, /bare auto-merge write.*Write or Edit tool.*arm-batch\.mjs/);
  });

  test('a command that touches no auto-merge runs, and the owner is not asked', () => {
    let asked = false;
    const decideOne = () => {
      asked = true;
    };
    assert.deepEqual(gate.decideBash('ls -la', { decideOne }), {});
    assert.equal(asked, false);
  });

  test('the gate arms only when the owner approved every PR named, each bound to the head they saw', () => {
    const shown = { type: 'assistant', message: { content: [{ type: 'text', text: '🚦 Merge digest\n#3716 — head 4b97c43 — green — HIGH' }] } };
    const decideOne = (pr) => gate.decide([shown, human('merge #3716')], pr);
    assert.deepEqual(gate.decideBash(RUN, { decideOne }), { arm: [{ pr: 3716, head: '4b97c43' }] });
    assert.match(gate.decideBash('node tools/arm-batch.mjs 3716 3719 --arm', { decideOne }).deny, /nothing is armed.*#3719/);
    assert.deepEqual(gate.decideBash(RUN, ok), { arm: [{ pr: 3716, head: '3716abc' }] });
  });

  test("another session's relayed word never approves an arm", () => {
    const decideOne = (pr) => gate.decide([peer('merge #3716')], pr);
    assert.match(gate.decideBash(RUN, { decideOne }).deny, /nothing is armed/);
  });

  test("a subagent's arm never counts", () => {
    assert.match(gate.decideBash(RUN, { ...ok, subagent: true }).deny, /subagent/);
  });

  test('at most 8 PRs per run, so the checks fit the hook budget', () => {
    assert.ok(gate.decideBash('node tools/arm-batch.mjs 1 2 3 4 5 6 7 8 --arm', ok).arm);
    assert.match(gate.decideBash('node tools/arm-batch.mjs 1 2 3 4 5 6 7 8 9 --arm', ok).deny, /at most 8/);
  });

  test('arm-batch skips a head that moved since the plan, or that is not the one the owner saw', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    assert.equal(cli.armSkip(1, a, a, {}), '');
    assert.equal(cli.armSkip(1, a, a, { 1: 'aaaaaaa' }), '');
    assert.match(cli.armSkip(1, a, b, {}), /moved .* after the plan read it/);
    // A push between the gate's check and arm-batch's read: the plan sees the new head, the owner did not.
    assert.match(cli.armSkip(1, b, b, { 1: 'aaaaaaa' }), /not aaaaaaa, the head the owner approved/);
  });

  test('run outside the gate (any shape the gate lets run), --arm refuses before it reads anything', () => {
    const { spawnSync } = require('node:child_process');
    const env = { ...process.env, GH_TOKEN: 'none', [cli.ARM_GATE_ENV]: '' };
    // A repo that does not exist: a refusal must come before any GitHub call.
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'arm-batch.mjs'), '1', '--arm', '--repo', 'no-such/repo'], { encoding: 'utf8', env, timeout: 10_000 });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--arm runs only inside the merge gate/);
  });

  test('parseArgs: --arm with a batch and --expect N@sha, never with --check', () => {
    const o = cli.parseArgs(['3716', '--arm', '--expect', '3716@abc1234']);
    assert.equal(o.arm, true);
    assert.deepEqual(o.expect, { 3716: 'abc1234' });
    assert.throws(() => cli.parseArgs(['3716', '--expect', '3716']), /N>@<sha/);
    assert.throws(() => cli.parseArgs(['--check', '3716', '--arm']), /no --arm/);
  });
});

describe('a PR that cannot arm anyway holds nothing back', () => {
  test('a stacked PR, or one waiting on an unmerged PR, does not hold a later PR that shares its file', () => {
    const one = { number: 1, sha: 'a'.repeat(40), head: 'one', base: 'feat/y', changes: 1, created_at: '2026-12-01T00:00:00Z', files: ['x.js'] };
    const two = { number: 2, sha: 'b'.repeat(40), head: 'two', base: 'main', changes: 9, created_at: '2026-12-01T01:00:00Z', files: ['x.js'] };
    assert.deepEqual(numbers(core.planArming({ batch: [1, 2], open: [one, two] })), [2]);
    const waiting = { ...one, base: 'main', waitsOn: [99] };
    assert.deepEqual(numbers(core.planArming({ batch: [1, 2], open: [waiting, two] })), [2]);
  });

  test('a blocked armed PR in the batch holds nothing back', () => {
    const one = { number: 1, sha: 'a'.repeat(40), head: 'one', base: 'main', changes: 1, created_at: '', files: ['x.js'], armed: true, blocked: 'it is a draft' };
    const two = { number: 2, sha: 'b'.repeat(40), head: 'two', base: 'main', changes: 9, created_at: '', files: ['x.js'] };
    const plan = core.planArming({ batch: [1, 2], open: [one, two] });
    assert.deepEqual(plan.already, [1]);
    assert.deepEqual(numbers(plan), [2]);
  });
});


// The live case (command center, 2026-12-04): Dependabot #3767, armed by dependabot-auto-merge.yml and
// `blocked` since 12-02 on two stale head-not-built `ci` failures, held #3806 (rc.1's blocker), #3787 and
// #3791 behind it over package-lock.json. Only a PR that can land counts as ahead.
describe('a dead armed entry is reported, not waited on', () => {
  const sha = (c) => c.repeat(40);
  const pr = (number, files, extra = {}) => ({ number, sha: sha(String(number % 10)), head: `h${number}`, base: 'main', changes: 1, created_at: '', files, ...extra });
  const LONG_AGO = '2026-12-02T12:16:40Z';
  const run = (conclusion, suite, completed_at = LONG_AGO) => ({ status: 'completed', conclusion, completed_at, check_suite: { id: suite } });
  const STALE = [run('success', 1), run('failure', 2), run('failure', 3)];
  const lock = ['package-lock.json'];

  test('landBlock: a PR GitHub can queue, or may (a check pending, a state not computed), is not blocked', () => {
    assert.equal(core.landBlock({ mergeable: true, mergeable_state: 'clean' }, [run('success', 1)]), '');
    assert.equal(core.landBlock({ mergeable: true, mergeable_state: 'unstable' }, [run('success', 1)]), '');
    assert.equal(core.landBlock({ mergeable: null, mergeable_state: 'unknown' }, [run('success', 1)]), '');
    // A build in flight: blocked now, but it may land, so it still holds the PRs behind it.
    assert.equal(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, [{ status: 'in_progress', conclusion: null }]), '');
    assert.equal(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, [...STALE, { status: 'queued', conclusion: null }]), '');
  });

  test('landBlock names why a PR cannot land', () => {
    assert.match(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, STALE), /`ci` failed on its head \(2 of 3 runs/);
    assert.match(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, [run('cancelled', 1)]), /`ci` failed/);
    assert.match(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, []), /head not built/);
    assert.match(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, [run('success', 1)]), /approval or another ruleset rule/);
    assert.match(core.landBlock({ mergeable: false, mergeable_state: 'dirty' }, [run('success', 1)]), /conflicts with main/);
    assert.match(core.landBlock({ draft: true, mergeable: true, mergeable_state: 'draft' }, []), /draft/);
    assert.match(core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, [run('cancelled', 1)]), /re-run the cancelled run/);
  });

  test('landBlock: a green build that has not settled still counts as able to land (checker, 2026-12-04)', () => {
    // ci-clear-stale has not yet re-run the stale failures, or GitHub has not recomputed mergeable_state.
    const done = Date.parse('2026-12-04T22:50:39Z');
    const fresh = [run('success', 1, '2026-12-04T22:50:39Z'), run('failure', 2), run('failure', 3)];
    const state = { mergeable: true, mergeable_state: 'blocked' };
    assert.equal(core.landBlock(state, fresh, done + 60_000), '');
    assert.equal(core.landBlock(state, [run('success', 1, '2026-12-04T22:50:39Z')], done + 60_000), '');
    assert.match(core.landBlock(state, fresh, done + core.SETTLE_MS), /`ci` failed on its head/);
  });

  test('snapshot asks landBlock about each armed PR that is not queued, and only those', async () => {
    const files = [{ filename: 'package-lock.json', additions: 1, deletions: 0 }];
    const rows = [
      { number: 3767, sha: 'd'.repeat(40), head: 'dep', base: 'main', armed: true },
      { number: 3800, sha: 'e'.repeat(40), head: 'q', base: 'main', armed: true },
      { number: 3791, sha: 'f'.repeat(40), head: 'dom', base: 'main', armed: false },
    ];
    const asked = [];
    const reader = {
      openPrs: async () => ({ prs: rows }),
      pages: async (ep) => (ep.endsWith('/files') ? files : []),
      get: async (ep) => {
        asked.push(ep);
        if (ep.includes('matching-refs')) return [{ ref: 'refs/heads/gh-readonly-queue/main/pr-3800-abc' }];
        if (ep.endsWith('/pulls/3767')) return { mergeable: true, mergeable_state: 'blocked' };
        if (ep.includes('/check-runs')) return { check_runs: STALE.map((r) => ({ ...r, app: { slug: 'github-actions' } })).concat([{ ...run('failure', 9), app: { slug: 'other' } }]) };
        throw new Error(`unexpected ${ep}`);
      },
    };
    const { open } = await cli.snapshot([3791], { repo: 'o/r', reader });
    const by = Object.fromEntries(open.map((p) => [p.number, p]));
    assert.match(by[3767].blocked, /2 of 3 runs/);
    assert.equal(by[3800].blocked, '');
    assert.equal(by[3800].queued, true);
    assert.equal(by[3791].blocked, '');
    assert.deepEqual(asked.filter((e) => /pulls\/\d+$|check-runs/.test(e)).sort(), [
      `repos/o/r/commits/${'d'.repeat(40)}/check-runs?check_name=ci&per_page=100`,
      'repos/o/r/pulls/3767',
    ]);
  });

  test('#3767 blocked: #3791 arms, #3787 and #3806 queue behind #3791 only, and #3767 is reported with why', () => {
    const why = core.landBlock({ mergeable: true, mergeable_state: 'blocked' }, STALE);
    const open = [
      pr(3767, lock, { armed: true, blocked: why }),
      pr(3791, [...lock, 'packages/lattice/package.json']),
      pr(3787, [...lock, 'packages/lattice/package.json', 'package.json'], { changes: 5 }),
      pr(3806, [...lock, 'packages/lattice/package.json', 'RELEASE.md'], { changes: 9 }),
    ];
    const plan = core.planArming({ batch: [3806, 3787, 3791], open });
    assert.deepEqual(numbers(plan), [3791]);
    assert.ok(plan.held.every((h) => /after #3791/.test(h.why)), JSON.stringify(plan.held));
    assert.deepEqual(plan.blocked, [{ number: 3767, why }]);
    assert.match(core.formatPlan(plan), /armed but blocked[^\n]*\n {2}#3767 {2}`ci` failed on its head/);
  });

  test('the same PR still holds the batch while its build is pending, or once it is queued', () => {
    for (const p3767 of [pr(3767, lock, { armed: true, blocked: '' }), pr(3767, lock, { armed: false, queued: true, blocked: 'stale' })]) {
      const plan = core.planArming({ batch: [3791], open: [p3767, pr(3791, lock)] });
      assert.deepEqual(numbers(plan), []);
      assert.match(plan.held[0].why, /after #3767/);
      assert.deepEqual(plan.blocked, []);
    }
  });

  test('a blocked armed PR that shares no file with the batch is not reported', () => {
    const plan = core.planArming({ batch: [3791], open: [pr(3767, ['a.js'], { armed: true, blocked: 'it is a draft' }), pr(3791, lock)] });
    assert.deepEqual(numbers(plan), [3791]);
    assert.deepEqual(plan.blocked, []);
  });
});

describe("the gate's report after it arms leads with the outcome", () => {
  const out = 'arm-batch: 1 PR; 1 to arm now, 0 already armed or queued, 0 held\narmed:\n  #3737  armed at 97650f5';
  test('a clean arm says ARMED, not an error', () => {
    assert.match(gate.armReport(0, out), /^ARMED, not an error\. /);
    assert.ok(gate.armReport(0, out).endsWith(out), 'the full report follows');
  });
  test('nothing free to arm, a partial arm, a failure and a gate error each say so first', () => {
    assert.match(gate.armReport(0, 'armed: nothing (no PR is free to arm now)'), /^NOTHING ARMED, not an error: no PR was free to arm \(.*already armed or queued, or closed\)/);
    assert.match(gate.armReport(4, 'armed:\n  #1  armed at abc1234\n  #2  NOT ARMED: its head moved'), /^PARTLY ARMED: see the NOT ARMED lines/);
    // Every arm skipped: exit 4, but nothing armed (checker).
    assert.match(gate.armReport(4, 'armed:\n  #1  NOT ARMED: its head moved\n  #2  NOT ARMED: gh failed'), /^NOTHING ARMED: every arm was skipped or failed/);
    assert.match(gate.armReport(3, 'arm-batch: gh failed'), /^ARM FAILED \(exit 3\)/);
    assert.match(gate.armReport('unread', 'tools/arm-batch.mjs is not on origin/main'), /^ARM FAILED, nothing armed: tools\/arm-batch\.mjs/);
    // A timeout may come after some arms (checker): never "nothing armed".
    assert.match(gate.armReport(null, ''), /^ARM FAILED \(timed out or killed\): some PRs may already be armed/);
  });
});

describe('the digest reads as the command center writes it, and never falls back to an older head', () => {
  const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: new Date().toISOString() });
  const said = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  const OLD = said('🚦 Merge digest\n#3725 — head 51cbc62 — green — VERY HIGH');

  test('the Markdown row form from 2026-12-01 binds to its own head', () => {
    const md = said('🚦 Merge digest\n- [#3725](https://github.com/Laticent/lattice/pull/3725) card checks, **VERY HIGH**, head `0ef4a3d`\n- [#3734](https://github.com/Laticent/lattice/pull/3734) startup, **HIGH**, head `abc1234`');
    const r = gate.decide([OLD, md, human('merge #3725, #3734, #3722')], 3725);
    assert.equal(r.allow, true);
    assert.equal(r.head, '0ef4a3d', 'the newest digest, not the older 51cbc62');
    assert.equal(gate.decide([OLD, md, human('merge #3725, #3734')], 3734).head, 'abc1234');
    assert.equal(gate.digestHead(md.message.content[0].text, 3725), '0ef4a3d');
  });

  test('a newest digest that names #N without a readable head refuses; it never reaches back', () => {
    const unreadable = said('🚦 Merge digest\n- [#3725](url) card checks, VERY HIGH, now at the new head');
    assert.match(gate.decide([OLD, unreadable, human('merge #3725')], 3725).reason, /names #3725 but does not offer it/);
  });

  test('the plain form still reads, and a row ends the digest where the rows end', () => {
    assert.equal(gate.digestHead('🚦 Merge digest\n#3359 — head 43591f0 — green — HIGH', 3359), '43591f0');
    assert.equal(gate.digestLists('🚦 Merge digest\n#3360 — head abc1234 — HIGH\n\nHeld:\n#3359 — head 43591f0', 3359), false);
    assert.equal(gate.digestLists('🚦 Merge digest\n#33590 — head 43591f0', 3359), false, 'a longer number is another PR');
  });
});

describe('digest follow-ups (checker and command center, 2026-12-01)', () => {
  const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: new Date().toISOString() });
  const said = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

  test('"merge #3725, #3729," with a trailing comma, after a plain-form bullet digest, approves both', () => {
    const digest = said('🚦 Merge digest\n- #3725 — head 0ef4a3d — card checks — VERY HIGH\n- #3729 — head c9f55b4 — tools — HIGH');
    const rows = [digest, human('merge #3725, #3729,')];
    assert.deepEqual([gate.decide(rows, 3725).head, gate.decide(rows, 3729).head], ['0ef4a3d', 'c9f55b4']);
  });

  test('a held row is listed but never offered: "all" and "merge #N" both refuse it', () => {
    const digest = said('🚦 Merge digest\n- [#6](u) docs, **VERY HIGH**, head `aaaaaaa`\n- [#7](u) held: waits on #6, head `bbbbbbb`');
    assert.equal(gate.decide([digest, human('all')], 6).allow, true);
    assert.equal(gate.decide([digest, human('all')], 7).allow, false);
    assert.match(gate.decide([digest, human('merge #7')], 7).reason, /names #7 but does not offer it/);
    const text = digest.message.content[0].text;
    assert.deepEqual([gate.digestLists(text, 6), gate.digestLists(text, 7), gate.digestHead(text, 7)], [true, false, null]);
    // Titles that only look held are offered.
    for (const title of ['holding pattern fix', 'fix blocked-thread hang', 'hold-to-zoom gesture', 'held-out test set', 'Not ready banner copy']) {
      assert.equal(gate.digestHead(`🚦 Merge digest\n- [#9](u) ${title}, **HIGH**, head \`ccccccc\``, 9), 'ccccccc', title);
    }
  });

  test('a title that says head does not bind, in either row form', () => {
    // Markdown form: the title comes first, so the row's last head binds.
    const digest = said('🚦 Merge digest\n- [#5](u) fix head deadbee parsing, **HIGH**, head `abc1234`');
    assert.equal(gate.decide([digest, human('merge #5')], 5).head, 'abc1234');
    // Plain form: the head comes right after the PR, so that one binds (checker, card grade).
    const plain = said('🚦 Merge digest\n#5 — head abc1234 — fix head deadbee parsing — HIGH');
    assert.equal(gate.decide([plain, human('merge #5')], 5).head, 'abc1234');
  });
});
