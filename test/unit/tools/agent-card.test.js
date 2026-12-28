
// The fixtures name the project's repository; pin it, so the result does not depend on this checkout's remote.
process.env.FEYBON_REPO = 'Laticent/feybon';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');
const agentCard = require('../../../tools/agent-card');
const { loadDesks, loadProject, loadPlainWords } = require('../../../tools/fleet-meta');
const { computeMeter, displayWidth, WIDTH } = agentCard;
// npm run card passes the desk registry in (tools/card.js); so do these tests.
const OPTS = { desks: loadDesks(), ...loadProject(), plainWords: loadPlainWords() };
const renderCard = (c) => agentCard.renderCard(c, OPTS);
const renderFleetTable = (c) => agentCard.renderFleetTable(c, OPTS);
const renderFleet = renderCard;

const ROOT = path.join(__dirname, '..', '..', '..');
const EXAMPLES = path.join(ROOT, 'engineering', 'card-examples');
// npm run card signs from FEYBON_ACTOR (two-person relay, D3) and refuses an unknown one; pin it
// unset so a value in the caller's environment cannot change what these tests see (HARD RULE #32).
delete process.env.FEYBON_ACTOR;
delete process.env.FEYBON_SESSION;
const load = (name) => YAML.parse(fs.readFileSync(path.join(EXAMPLES, `${name}.yml`), 'utf8'));

test('every shipped example renders, and no line is wider than the phone', () => {
  for (const name of ['pre-merge', 'standup', 'continuation', 'decision', 'fleet', 'meter', 'plan']) {
    const r = renderCard(load(name));
    assert.equal(r.ok, true, `${name}: ${r.errors.join('; ')}`);
    for (const line of r.lines) {
      assert.ok(displayWidth(line) <= WIDTH, `${name}: "${line}" is ${displayWidth(line)} columns`);
    }
    assert.ok(r.text.startsWith('```\n'), `${name} opens with a fence`);
    // A fleet board ends with its last card's link row, and the 🚦 example with its browser table:
    // both sit outside the fence, where a link can be clicked.
    if (name === 'pre-merge') assert.ok(r.text.includes('\n```\n\n**Browsers**'), `${name} closes its fence before the browser table`);
    else if (name !== 'fleet') assert.ok(r.text.endsWith('\n```'), `${name} is fenced`);
  }
});

test('pre-merge card: BOTTOM LINE first, CAPS on the pick and the confidence level', () => {
  const { lines } = renderCard(load('pre-merge'));
  assert.equal(lines[3], 'BOTTOM LINE');
  assert.ok(lines.includes('    HOLD: wait for the linter'));
  assert.ok(lines.includes('    HIGH · limited by: unknowns'));
});

test('a label sits on its own line with the value indented under it', () => {
  const { lines } = renderCard(load('pre-merge'));
  const i = lines.indexOf('  ask');
  assert.equal(lines[i + 1], '    squash-merge #2778?');
});

test('a value that needs more than two lines is rejected, not squeezed', () => {
  const card = load('pre-merge');
  card.change.what = 'word '.repeat(40).trim();
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /change\.what.*wraps to \d+ lines/);
});

test('a long branch name breaks at a dash instead of overflowing', () => {
  const r = renderCard(load('standup'));
  const i = r.lines.indexOf('  branch');
  assert.equal(r.lines[i + 1], '    claude/open-items-card-design-');
  assert.equal(r.lines[i + 2], '    5r0wqc');
});

test('raise_it may say "nothing outstanding" only when nothing was left unrun', () => {
  const card = load('pre-merge');
  card.raise_it = 'nothing outstanding';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /nothing is left to raise.*not_run/);
  delete card.proof.not_run;
  assert.equal(renderCard(card).ok, true);
});

test('the confidence level must be one of the four', () => {
  const card = load('pre-merge');
  card.confidence.level = 'medium-high';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /confidence\/level/);
});

test('unfilled template text is rejected', () => {
  const card = load('standup');
  card.thread.notes = '<N notes>';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /unfilled template text/);
});

test('an unknown card type and an extra field are both rejected', () => {
  assert.equal(renderCard({ card: 'weekly' }).ok, false);
  const card = load('standup');
  card.mood = 'great';
  assert.equal(renderCard(card).ok, false);
});

test('a decision recommends one of its options by label, and an empty card is refused', () => {
  const card = load('decision');
  card.decisions[0].recommend = 'A';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /"A" is not an option label/);
  const twin = load('decision');
  twin.decisions[0].options[1].label = twin.decisions[0].options[0].label;
  assert.match(renderCard(twin).errors.join('\n'), /two options share a label/);
  assert.equal(renderCard({ card: 'decision', subject: 'x' }).ok, false);
  // The old letter pick is refused, so a stale YAML cannot slip a letter back in.
  const old = load('decision');
  old.decisions[0].pick = 'A';
  assert.equal(renderCard(old).ok, false);
});

test('the decision card has no item ids or option letters: plain questions, the pick named in words', () => {
  const { lines } = renderCard(load('decision'));
  assert.equal(lines[1], 'answer in your own words');
  const text = lines.join('\n');
  assert.doesNotMatch(text, /\b[DWVQ]\d\b|reply: "|^ {4}[ABC] — /m);
  assert.match(text, /- a YAML source plus a generator\n {6}\(recommended\)/);
  // A cap, so the card cannot grow back toward the longer lettered shape it replaced. 60: the example's
  // earlier calls (owner, 2026-12-18) add 8 lines to the 52 the cap allowed before.
  assert.ok(lines.length <= 60, `${lines.length} lines`);
});

test('the continuation card prints the agent count and keeps the standing orders inline', () => {
  const card = load('continuation');
  card.agents = 5;
  const text = renderCard(card).lines.join('\n');
  assert.match(text, /Up to 5 agents are\s+pre-approved/);
  assert.match(text, /STANDING ORDERS/);
  assert.match(text, /STOP at the merge gate/);
});

function runCli(yaml) {
  return spawnSync(process.execPath, [path.join(ROOT, 'tools', 'card.js'), '-'], {
    input: yaml,
    encoding: 'utf8',
  });
}

test('CLI: an unquoted #N reference is refused, not printed with the sentence cut off', () => {
  const card = fs
    .readFileSync(path.join(EXAMPLES, 'decision.yml'), 'utf8')
    .replace('"Merge #2778 before the generator exists?"', 'Merge #2778 before the generator exists?');
  const r = runCli(card);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /trailing # comment/);
});

test('CLI: valid YAML exits 0 and prints the fenced card; broken YAML exits 2', () => {
  const ok = runCli(fs.readFileSync(path.join(EXAMPLES, 'standup.yml'), 'utf8'));
  assert.equal(ok.status, 0);
  assert.ok(ok.stdout.startsWith('```\n📋 Standup'));
  const bad = runCli('card: standup\nthread: [\n');
  assert.equal(bad.status, 2);
});

// Regressions from the independent bug-hunt of the generator.

function standup(overrides = {}) {
  return { ...load('standup'), ...overrides };
}

test('wide (CJK) characters count two columns each and wrap inside the limit', () => {
  const r = renderCard(standup({ state: '合并完成'.repeat(6) }));
  assert.equal(r.ok, true);
  for (const line of r.lines) assert.ok(displayWidth(line) <= WIDTH, `"${line}" overflows`);
});

test('a block scalar or a blank value is refused, not flattened', () => {
  assert.equal(renderCard(standup({ state: 'one\ntwo' })).ok, false);
  assert.equal(renderCard(standup({ state: '   ' })).ok, false);
});

test('an unknown field is named in the error', () => {
  const card = load('pre-merge');
  card.change.whyy = 'typo';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /unknown field "whyy"/);
});

test('a long title names the field at fault', () => {
  const card = load('pre-merge');
  card.title = 'a very long title that cannot fit on the header line at all';
  const r = renderCard(card);
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /title: the header line is \d+ columns \(max 38\)/);
});

test('real text with angle brackets passes; the contract\'s own template text does not', () => {
  const ok = (text) => renderCard(standup({ state: text })).ok;
  assert.equal(ok('merged on claude/<slug> branch'), true);
  assert.equal(ok('fixed Map<String> handling'), true);
  assert.equal(ok('the TODO list gate is green'), true);
  assert.equal(ok('<N notes>'), false);
  assert.equal(ok('omit if none'), false);
  assert.equal(ok('merged #N'), false);
  assert.equal(ok('TODO'), false);
});

test('raise_it cannot claim nothing is left while something was not run', () => {
  for (const text of ['none, all done', 'nothing left to raise', 'n/a']) {
    const card = load('pre-merge');
    card.raise_it = text;
    assert.equal(renderCard(card).ok, false, text);
  }
});

test('inherited object keys are not card types', () => {
  assert.equal(renderCard({ card: 'constructor' }).ok, false);
  assert.equal(renderCard({ card: 'toString' }).ok, false);
});

test('a numeric sha says to quote it', () => {
  const r = renderCard(standup({ sha: 1234567 }));
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /quotes/);
});

test('CLI: any trailing # comment on a value is refused, not only #<digit>', () => {
  const card = fs
    .readFileSync(path.join(EXAMPLES, 'standup.yml'), 'utf8')
    .replace('state: merged,', 'state: merged # because CI;');
  const r = runCli(card);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /trailing # comment/);
});

test('CLI: a comment on its own line is fine', () => {
  const r = runCli(`# a note to the next author\n${fs.readFileSync(path.join(EXAMPLES, 'standup.yml'), 'utf8')}`);
  assert.equal(r.status, 0);
});

test('pre-merge: the maker cannot grade its own card', () => {
  // The merge tools read only a checker's grade, so anything else is refused here (gap 2, #4190, #4192).
  for (const who of ['self', 'maker', 'me, after the gates', 'this session', 'maker-checker agent (opus)', 'red-team agent']) {
    const card = load('pre-merge');
    card.confidence.graded_by = who;
    const r = renderCard(card);
    assert.equal(r.ok, false, who);
    assert.match(r.errors.join('\n'), /graded_by: the maker cannot grade/);
  }
  for (const ok of ['checker agent (opus)', 'Checker agent, against the artifacts']) {
    const c = load('pre-merge');
    c.confidence.graded_by = ok;
    assert.equal(renderCard(c).ok, true, ok);
  }
  const card = load('pre-merge');
  delete card.confidence.graded_by;
  assert.equal(renderCard(card).ok, false, 'graded_by is required');
});

test('pre-merge: a card that names no head sha is refused (gap 2)', () => {
  const card = load('pre-merge');
  const text = JSON.stringify(card).replace(/\b[0-9a-f]{7,40}\b/g, 'the head');
  const r = renderCard(JSON.parse(text));
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /names no head sha/);
  assert.equal(renderCard(JSON.parse(text.replace('the head', 'defaced 1048576'))).ok, false, 'a hex word or a number is no sha');
  assert.equal(renderCard(load('pre-merge')).ok, true, 'the example names its head');
});

test('pre-merge: graded_by required (kept)', () => {
  const card = load('pre-merge');
  delete card.confidence.graded_by;
  assert.equal(renderCard(card).ok, false, 'graded_by is required');
});

test('pre-merge: below VERY HIGH the raise loop must have run, unless the ceiling is the owner\'s or a device\'s', () => {
  // Free text the counter cannot read is refused outright.
  for (const text of ['not attempted', 'skipped, ran out of time', 'nothing', 'no rounds', 'zero rounds', 'did not run', 'round 1: HIGH']) {
    const card = load('pre-merge');
    card.raised = text;
    const r = renderCard(card);
    assert.equal(r.ok, false, text);
    assert.match(r.errors.join('\n'), /start with "none" or "N rounds"/, text);
  }
  // "none" below VERY HIGH with a ceiling a session could cross.
  for (const who of [undefined, 'a session', 'human']) {
    const card = load('pre-merge');
    card.raised = 'none';
    card.first_grade = card.confidence.level;
    if (who) card.ceiling = { why: 'w', takes: 't', who };
    const r = renderCard(card);
    assert.equal(r.ok, false, String(who));
    assert.match(r.errors.join('\n'), /run the raise loop first/);
  }
  // "none" below VERY HIGH when only the owner or a device can raise it: no round aims at that ceiling.
  for (const who of ['owner', 'device: iPad Pro']) {
    const card = load('pre-merge');
    card.raised = 'none';
    card.first_grade = card.confidence.level;
    card.ceiling = { why: 'touch is emulated here', takes: 'one pinch on a real iPad', who };
    const r = renderCard(card);
    assert.equal(r.ok, true, `${who}: ${r.errors.join('; ')}`);
  }
  const card = load('pre-merge');
  card.confidence.level = 'very high';
  card.first_grade = 'very high';
  card.raised = 'none';
  assert.equal(renderCard(card).ok, true, 'VERY HIGH needs no raise round');
});

test('pre-merge: the raise loop stops at 2 rounds, and no round means the first grade is the level', () => {
  const card = load('pre-merge');
  card.raised = '3 rounds: MEDIUM to HIGH';
  assert.match(renderCard(card).errors.join('\n'), /3 rounds; the raise loop stops at 2/);
  const top = load('pre-merge');
  top.confidence.level = 'very high';
  top.raised = 'none';
  top.first_grade = 'high';
  assert.match(renderCard(top).errors.join('\n'), /first_grade: HIGH differs from the level/);
  top.raised = '1 round: HIGH to VERY HIGH (webkit-phone)';
  assert.equal(renderCard(top).ok, true, 'one round explains the rise');
});

test('pre-merge: first_grade and a checker code_review are required and printed', () => {
  const card = load('pre-merge');
  const { lines, ok } = renderCard(card);
  assert.equal(ok, true);
  assert.equal(lines[lines.indexOf('  first grade') + 1], '    MEDIUM');
  assert.match(lines[lines.indexOf('  code review') + 1], /^ {4}checker agent/);
  for (const k of ['first_grade', 'code_review']) {
    const c = load('pre-merge');
    delete c[k];
    assert.equal(renderCard(c).ok, false, `${k} is required`);
  }
  const self = load('pre-merge');
  self.code_review = 'me, the maker';
  assert.match(renderCard(self).errors.join('\n'), /code_review: name the checker/);
});

test('pre-merge: the owner\'s steps print under YOUR STEPS, after the bottom line; proofs print under PROOF', () => {
  const { lines } = renderCard(load('pre-merge'));
  const steps = lines.indexOf('YOUR STEPS — only you can prove these');
  assert.ok(steps > lines.indexOf('BOTTOM LINE') && steps < lines.indexOf('CHANGE'), 'the steps come before CHANGE');
  assert.equal(lines[steps + 1], '  claim 2');
  assert.ok(lines.indexOf('  claim 1') > lines.indexOf('PROOF'), 'a proof sits under PROOF');
});

test('pre-merge: left_behind is required and printed under RISK', () => {
  const card = load('pre-merge');
  const { lines } = renderCard(card);
  assert.equal(lines[lines.indexOf('  left behind') + 1], '    none');
  delete card.risk.left_behind;
  assert.equal(renderCard(card).ok, false);
});

test('fleet board: loudest card first, done folds into hindsight, links sit outside the fences', () => {
  const r = renderCard(load('fleet'));
  assert.equal(r.ok, true, r.errors.join('; '));
  const heads = r.text.split('\n').filter((l) => /^(🔴|🟠|🟢|🔵|✅) /u.test(l));
  assert.deepEqual(
    heads.map((h) => [...h][0]),
    ['🔴', '🟠', '🟠', '🟢', '🟢', '🔵'],
    'cards are sorted loudest first; a stale 🚦 card makes Theme picker 🟠; Studio presets wears its 🟢 child; the done item gets no card',
  );
  assert.match(r.text, /done\n {4}rename-toast test #3306 merged/);
  // Every link is on a line outside any fence, so it can be clicked.
  let fenced = false;
  for (const line of r.text.split('\n')) {
    if (line === '```') fenced = !fenced;
    else if (line.includes('](https://')) assert.equal(fenced, false, `link inside a fence: ${line}`);
  }
  assert.match(
    r.text,
    /\n\[#3307\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/3307\) \(\[CSP stage 2\]\(https:\/\/claude\.ai\/code\/session_015KSkL5XSfvFwY6zLo8KTxh\)\) \| \[Build\]\(https:\/\/github\.com\//,
  );
  // A child's link is its own reference: the title sits inside the session link, not before it.
  assert.match(r.text, /\n\[#3348\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/3348\) \(\[P0 plumbing\]\(https:\/\/claude\.ai\/code\/session_/);
});

test('fleet board: a needs-you card must say what it needs; a bad level or link is refused', () => {
  const card = load('fleet');
  delete card.items[1].needs;
  assert.match(renderCard(card).errors.join('\n'), /needs-you card must say what it needs/);
  const bad = load('fleet');
  bad.items[1].level = 'urgent';
  bad.items[1].build = 'http://example.com';
  const errors = renderCard(bad).errors.join('\n');
  assert.match(errors, /level must be one of: needs-you, at-risk, moving, review, done/);
  assert.match(errors, /build/);
});

test('fleet board: with no actions there is no reply line, and no 🔴 says NOTHING', () => {
  const card = load('fleet');
  delete card.actions;
  card.items = card.items.filter((x) => x.level !== 'needs-you');
  const r = renderCard(card);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.doesNotMatch(r.text, /reply: go/);
  assert.match(r.text, /needs you\n {4}NOTHING/);
});

test('fleet table: a row per session, loudest first, children under their parent, done last', () => {
  const r = renderFleetTable(load('fleet'));
  assert.equal(r.ok, true, r.errors.join('; '));
  const rows = r.lines.filter((l) => /^\| (🔴|🟠|🟢|🔵|✅) \|/u.test(l));
  assert.deepEqual(
    rows.map((l) => l.split(' | ')[1].replace(/\]\(.*$/, '').replace(/\[/g, '')),
    [
      'CSP stage 2',
      'Universal Coda audit',
      'Theme picker',
      'Studio presets',
      '· P0 plumbing',
      '· WP-cover',
      '🚢 Release Desk',
      "Tufte charts (Kirk's session, not visible here)",
      'rename-toast test (session not visible here)',
    ],
  );
  assert.match(rows[0], /\[#3307\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/3307\) \| \[run\]\(https:\/\/github\.com\//);
  assert.match(rows[0], /\*\*needs:\*\* merge decision \|$/);
});

test('fleet table: a | in a value cannot split the row, and a non-fleet card is refused', () => {
  const card = load('fleet');
  card.items[1].state = 'ci red | lint';
  const row = renderFleetTable(card).lines.find((l) => l.includes('CSP stage 2'));
  assert.equal(row.split(/(?<!\\)\|/).length, 7, 'six cells, so seven pieces around the bars');
  // A value that already holds `\|` must not turn into `\\|` (an escaped backslash, then a bare bar).
  card.items[1].state = 'regex a\\|b';
  const tricky = renderFleetTable(card).lines.find((l) => l.includes('CSP stage 2'));
  assert.ok(tricky.includes('regex a\\\\\\|b'), tricky);
  const bars = tricky.replace(/\\./g, '').split('|').length;
  assert.equal(bars, 7, 'after dropping escape pairs, six cells remain');
  assert.match(renderFleetTable(load('standup')).errors.join(''), /only on a fleet card/);
  card.items[1].level = 'urgent';
  assert.equal(renderFleetTable(card).ok, false, 'the table shares the cards\' validation');
});

test('CLI: --table prints the fleet board as a markdown table', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'card.js'), '--table', path.join(EXAMPLES, 'fleet.yml')], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^🛰️ \*\*Fleet\*\*/u);
  assert.match(r.stdout, /\n\| \| Session \| PR \| CI \| State \|\n/);
});

// The checker's case on #3359: a 🔴 child under a ✅ or 🟢 parent must not be hidden.
const hiddenChild = () => ({
  card: 'fleet',
  as_of: 'Fri 20 Nov 21:00 UTC',
  items: [
    { level: 'moving', title: 'Busy work', state: 'building' },
    {
      level: 'done',
      title: 'Shipped parent',
      state: 'merged',
      children: [{ level: 'needs-you', title: 'Blocked child', state: 'asked a question', needs: 'answer the question' }],
    },
  ],
});

test('fleet board: a 🔴 child under a ✅ parent is counted, gets a card, and sorts first', () => {
  const r = renderFleet(hiddenChild());
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text, /needs you\n {4}1 — the 🔴 cards below/);
  assert.doesNotMatch(r.text, /NOTHING/);
  const firstCard = r.text.split('\n\n```\n')[1];
  assert.match(firstCard, /^🔴 Shipped parent/, 'the line of work holding the 🔴 child comes first');
  assert.match(firstCard, /🔴 Blocked child\n {4}asked a question\n {4}needs you: answer the question/);
  assert.doesNotMatch(r.text, /done\n {4}Shipped parent/, 'it is not folded into hindsight');
});

test('fleet table: a 🔴 child under a ✅ parent sorts above a 🟢 row', () => {
  const rows = renderFleetTable(hiddenChild()).lines.filter((l) => /^\| (🔴|🟠|🟢|🔵|✅) \|/u.test(l));
  assert.deepEqual(rows.map((l) => [...l][2]), ['✅', '🔴', '🟢']);
  assert.match(rows[1], /\*\*needs:\*\* answer the question/);
});

test('fleet board: a needs-you child must say what it needs; brackets cannot break a table link', () => {
  const card = hiddenChild();
  delete card.items[1].children[0].needs;
  assert.match(renderFleet(card).errors.join('\n'), /children\[0\]: a needs-you session must say what it needs/);
  const t = hiddenChild();
  t.items[0].title = 'Fix ] bracket';
  t.items[0].session = 'session_abc123';
  const row = renderFleetTable(t).lines.find((l) => l.includes('bracket'));
  assert.ok(row.includes('[Fix \\] bracket](https://claude.ai/code/session_abc123)'), row);
});

test('fleet board: a card header wears its loudest session icon; a done child is listed in hindsight', () => {
  const card = hiddenChild();
  card.items[0].children = [{ level: 'done', title: 'Merged slice', pr: 42, state: 'merged' }];
  const r = renderFleet(card);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text, /```\n🔴 Shipped parent\n/, 'the ✅ parent holding a 🔴 child shows 🔴 in its header');
  assert.match(r.text, /done\n {4}Merged slice #42 merged/);
});

test('fleet board: an optional spend line sits in BOTTOM LINE', () => {
  const card = load('fleet');
  assert.doesNotMatch(renderFleet(card).text, /\n {2}spend\n/);
  card.spend = '$41 today across 23 sessions';
  const r = renderFleet(card);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text.split('HINDSIGHT')[0], /\n {2}spend\n {4}\$41 today across 23 sessions\n/);
});

test('fleet table: link text escapes \\ | [ ] exactly once', () => {
  const t = hiddenChild();
  t.items[0].title = 'a\\]b|c[d';
  t.items[0].session = 'session_abc123';
  const row = renderFleetTable(t).lines.find((l) => l.includes('session_abc123'));
  assert.ok(row.includes('[a\\\\\\]b\\|c\\[d](https://claude.ai/code/session_abc123)'), row);
});

// ── Completion meter (workflow/fleet.md §Desks, "Completion meter") ──────────────

/** A one-item-per-stage ledger: `stages` maps id -> stage; PR stages get a PR number. */
const ledger = (items, extra = {}) => ({ today: '2026-11-23', items, ...extra });
const PR_STAGES = new Set(['pr-open', 'green', 'queued', 'merged', 'closed']);
const item = (id, stage, more = {}) => ({
  id,
  title: `item ${id}`,
  stage,
  ...(PR_STAGES.has(stage) ? { pr: 100 + id.charCodeAt(0) } : {}),
  ...(stage === 'merged' ? { merged: '2026-11-23' } : {}),
  ...more,
});

test('meter: each stage has its weight, so one item at that stage reads that percent', () => {
  const want = { 'not-started': 0, working: 25, 'pr-open': 50, green: 75, queued: 90, merged: 100, closed: 0 };
  for (const [stage, percent] of Object.entries(want)) {
    const r = computeMeter(ledger([item('A', stage)]));
    assert.deepEqual(r.errors, [], stage);
    assert.equal(r.percent, percent, stage);
  }
});

test('meter: the percent is the mean weight, and the same ledger always gives the same line', () => {
  // 5 merged + 1 queued + 2 PR open + 1 not started = 6.9 / 9 = 76.7%
  const items = [
    ...['A', 'B', 'C', 'D', 'E'].map((id) => item(id, 'merged')),
    item('F', 'queued'),
    item('G', 'pr-open'),
    item('H', 'pr-open'),
    item('I', 'not-started'),
  ];
  const a = computeMeter(ledger(items));
  assert.equal(a.percent, 77);
  assert.equal(a.bar, '▓▓▓▓▓▓▓▓░░ 77%');
  assert.deepEqual(a.summary, ['9 items: 5 merged', '1 queued', '2 PR open', '1 not started']);
  assert.deepEqual(computeMeter(ledger(structuredClone(items))), a);
});

test('meter: the bar is full only at 100% and empty only at 0%; the percent never rounds to either', () => {
  // 1 working of 100 items is 0.25%: shows 1%, one cell, not 0% and an empty bar.
  const low = computeMeter(ledger([item('A0', 'working'), ...Array.from({ length: 99 }, (_, i) => item(`N${i}`, 'not-started'))]));
  assert.equal(low.bar, '▓░░░░░░░░░ 1%');
  // 99 merged + 1 queued is 99.9%: shows 99% and nine cells, not a finished bar.
  const high = computeMeter(ledger([item('Q', 'queued'), ...Array.from({ length: 99 }, (_, i) => item(`M${i}`, 'merged'))]));
  assert.equal(high.bar, '▓▓▓▓▓▓▓▓▓░ 99%');
  // Plain rounding in between: 3 of 4 merged is 75% and 8 cells (7.5 rounds up).
  const mid = computeMeter(ledger([item('A', 'merged'), item('B', 'merged'), item('C', 'merged'), item('D', 'not-started')]));
  assert.equal(mid.bar, '▓▓▓▓▓▓▓▓░░ 75%');
  assert.equal(computeMeter(ledger([item('A', 'merged')])).bar, '▓▓▓▓▓▓▓▓▓▓ 100%');
  assert.equal(computeMeter(ledger([item('A', 'not-started')])).bar, '░░░░░░░░░░ 0%');
});

test('meter: a closed PR counts 1 only when it is dropped with a reason', () => {
  const kept = computeMeter(ledger([item('A', 'closed'), item('B', 'merged')]));
  assert.equal(kept.percent, 50);
  assert.deepEqual(kept.summary, ['2 items: 1 merged', '1 closed']);
  const dropped = computeMeter(ledger([item('A', 'closed', { dropped: 'superseded by #3400' }), item('B', 'merged')]));
  assert.equal(dropped.percent, 100);
  assert.deepEqual(dropped.summary, ['2 items: 1 merged', '1 dropped']);
  assert.equal(dropped.estimate, 'all done');
  // Only a closed PR can be dropped.
  const r = computeMeter(ledger([item('A', 'working', { dropped: 'cut' })]));
  assert.match(r.errors.join('\n'), /only a PR closed without merging can be dropped/);
});

test('meter: an empty ledger has no percent and no estimate, and still renders', () => {
  const r = computeMeter(ledger([]));
  assert.deepEqual(r.errors, []);
  assert.equal(r.percent, null);
  assert.equal(r.bar, '░░░░░░░░░░ no items');
  assert.deepEqual(r.summary, ['0 items']);
  assert.equal(r.estimate, 'no estimate: the ledger is empty');
  const card = renderCard({ card: 'meter', title: '📚 Docs Desk', meter: ledger([]) });
  assert.equal(card.ok, true, card.errors.join('; '));
  assert.equal(card.lines[0], '📚 Docs Desk  ░░░░░░░░░░ no items');
});

test('meter: "+N new" counts ids the previous report did not have, and a drop says why', () => {
  const items = [item('A', 'merged'), item('B', 'merged'), item('C', 'not-started'), item('D', 'not-started')];
  // The last report knew A and B (100%); C and D are new, so the drop is scope growth.
  const grew = computeMeter(ledger(items, { previous: { date: '2026-11-22', percent: 100, ids: ['A', 'B'] } }));
  assert.equal(grew.percent, 50);
  assert.deepEqual(grew.scope, ['down from 100%: +2 new since yesterday']);
  // Same-day report: "today". No drop: just the count.
  const same = computeMeter(ledger(items, { previous: { date: '2026-11-23', percent: 40, ids: ['A', 'B', 'C'] } }));
  assert.deepEqual(same.scope, ['+1 new today']);
  // Nothing new, yet lower: an old item went back (a PR went red), and the line says so.
  const back = computeMeter(ledger(items, { previous: { date: '2026-11-20', percent: 60, ids: ['A', 'B', 'C', 'D', 'E'] } }));
  assert.deepEqual(back.scope, ['down from 60%: an item went back a stage or left', '1 removed']);
  // An older report is named by its weekday, a far one by its date.
  const far = computeMeter(ledger(items, { previous: { date: '2026-11-02', percent: 10, ids: ['A'] } }));
  assert.deepEqual(far.scope, ['+3 new since Mon Nov 2']);
});

test('meter: the finish estimate uses merges per day over the last 2 days of merge history', () => {
  const open = (n) => Array.from({ length: n }, (_, i) => item(`P${i}`, 'pr-open'));
  // 0 days of merges: no estimate.
  assert.equal(computeMeter(ledger(open(3))).estimate, 'no estimate: no merges yet');
  // 1 day of history (both merged today): 2/day; 3 left -> 2 days -> Wed (today is Mon 2026-11-23).
  const one = computeMeter(ledger([item('A', 'merged'), item('B', 'merged'), ...open(3)]));
  assert.equal(one.estimate, '~2 merges/day → done Wed');
  // 2+ days: only the last 2 count. 1 yesterday + 2 today = 1.5/day; 3 left -> 2 days.
  const two = computeMeter(
    ledger([
      item('A', 'merged', { merged: '2026-11-10' }),
      item('B', 'merged', { merged: '2026-11-22' }),
      item('C', 'merged'),
      item('D', 'merged'),
      ...open(3),
    ]),
  );
  assert.equal(two.estimate, '~1.5 merges/day → done Wed');
  // One merge in 2 days, 9 left: 18 days out, so the date is written out.
  const slow = computeMeter(ledger([item('A', 'merged', { merged: '2026-11-22' }), ...open(9)]));
  assert.equal(slow.estimate, '~0.5 merges/day → done Fri Dec 11');
  // Merges exist, but none in the last 2 days: stalled.
  const stalled = computeMeter(ledger([item('A', 'merged', { merged: '2026-11-15' }), ...open(1)]));
  assert.equal(stalled.estimate, 'no estimate: no merges in 2 days');
});

test('meter: a PR item takes its stage from GitHub; a merged item needs its date', () => {
  const errs = (x) => computeMeter(ledger([x])).errors.join('\n');
  assert.match(errs({ id: 'A', title: 't', pr: 12, stage: 'working' }), /#12 exists, so its stage comes from GitHub/);
  assert.match(errs({ id: 'A', title: 't', stage: 'queued' }), /stage "queued" belongs to a PR/);
  assert.match(errs({ id: 'A', title: 't', pr: 12, stage: 'merged' }), /needs its merged date/);
  assert.match(errs({ id: 'A', title: 't', pr: 12, stage: 'merged', merged: '2026-11-30' }), /after today/);
  assert.match(errs({ id: 'A', title: 't', pr: 12, stage: 'merged', merged: '2026-02-30' }), /not a real date/);
  assert.match(errs(item('A', 'merged', { blocking: true })), /a finished item cannot be blocking/);
  assert.match(computeMeter(ledger([item('A', 'working'), item('A', 'merged')])).errors.join('\n'), /used twice/);
  // Schema: an unknown stage is refused by name, through the card.
  const r = renderCard({ card: 'meter', title: 'x', meter: ledger([{ id: 'A', title: 't', stage: 'done' }]) });
  assert.match(r.errors.join('\n'), /stage must be one of: not-started, working, pr-open, green, queued, merged, closed/);
});

test('meter card: the header carries the bar; counts and the scope line never split mid-count', () => {
  const r = renderCard(load('meter'));
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.lines[0], '🚢 Release 1.0.0  ▓▓▓▓▓▓▓▓░░ 77%');
  assert.deepEqual(r.lines.slice(1, 6), [
    '   9 items: 5 merged · 1 queued ·',
    '     2 PR open · 1 not started',
    '   down from 85%: +2 new today ·',
    '     ~2 merges/day → done Wed',
    '   blocking: B9 Segno rename',
  ]);
  assert.ok(r.lines.includes('  B9 · not started · Segno rename'));
});

test('fleet board: a desk with a meter shows it in its card and in the table row', () => {
  const card = load('fleet');
  const r = renderCard(card);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text, /METER\n {2}▓▓▓▓▓▓▓▓░░ 81%\n {2}7 items: 3 merged · 1 dropped ·\n/);
  assert.match(r.text, /blocking: segno-rename\n/);
  const t = renderFleetTable(card);
  assert.match(t.text, /\| `▓▓▓▓▓▓▓▓░░ 81%` 7 items: 3 merged · 1 dropped · 1 queued · 1 green · 1 not started · dry run queued/);
});

test('fleet board: a desk\'s item: tags are its ledger, and a stage is never guessed', () => {
  const card = load('fleet');
  const desk = card.items[4];
  // A tagged PR the board did not read on GitHub is refused, not guessed.
  delete card.prs['3390'];
  assert.match(renderCard(card).errors.join('\n'), /items\[4\]\.tags: item "B1": #3390 has no entry under prs/);
  const noDay = load('fleet');
  delete noDay.today;
  assert.match(renderCard(noDay).errors.join('\n'), /needs the card's today/);
  const both = load('fleet');
  both.items[4].meter = { today: '2026-11-23', items: [] };
  assert.match(renderCard(both).errors.join('\n'), /both a meter and item: tags/);
  const bad = load('fleet');
  bad.items[4].tags.push('item:B9:merged');
  assert.match(renderCard(bad).errors.join('\n'), /"item:B9:merged" is not item:<id>:pr-<N>/);
  assert.equal(desk.desk, 'release');
});

test('meter: a ledger using every stage renders on both cards, every line within the width', () => {
  // A desk with all eight count kinds in use needs four count lines; a cap refused it (#3493 follow-up).
  const kinds = [
    ['merged'], ['closed', { dropped: 'superseded' }], ['queued'], ['green'], ['pr-open'], ['working'], ['not-started'], ['closed'],
  ];
  for (const n of [1, 12, 123]) {
    let k = 0;
    const items = kinds.flatMap(([stage, more]) =>
      Array.from({ length: n }, (_, i) => item(`K${k++}`, stage, { ...more, ...(stage === 'working' && i < 3 ? { blocking: true } : {}) })),
    );
    const meter = ledger(items, { previous: { date: '2026-11-02', percent: 99, ids: ['K0', 'gone1', 'gone2'] } });
    for (const card of [
      { card: 'meter', title: '🚢 Release 1.0.0', meter },
      { card: 'fleet', as_of: 'Mon 23 Nov', items: [{ level: 'moving', title: 'desk', state: 'busy', meter }] },
    ]) {
      const r = renderCard(card);
      assert.equal(r.ok, true, `${card.card} n=${n}: ${r.errors.join('; ')}`);
      for (const line of r.lines) {
        assert.ok(displayWidth(line) <= WIDTH, `${card.card} n=${n}: "${line}" is ${displayWidth(line)} columns`);
      }
      // A count line that continues ends in ` ·`, so the reader sees the list goes on.
      const counts = r.lines.slice(r.lines.findIndex((l) => / items: /.test(l)));
      const last = counts.findIndex((l) => / closed$/.test(l));
      assert.ok(last > 0, `${card.card} n=${n}: the count list ends with closed`);
      for (const line of counts.slice(0, last)) assert.match(line, / ·$/, `${card.card} n=${n}: "${line}" continues`);
      // Every count kind is printed, none cut.
      for (const label of ['merged', 'dropped', 'queued', 'green', 'PR open', 'working', 'not started', 'closed']) {
        assert.match(r.lines.join('\n'), new RegExp(`${n} ${label}\\b`), `${card.card} n=${n}: ${label}`);
      }
      assert.match(r.lines.join('\n'), /blocking: K/);
    }
  }
});

test('meter: several blocking items are listed, each id with its title', () => {
  const r = computeMeter(ledger([item('A', 'working', { blocking: true }), item('B', 'pr-open', { blocking: true })]));
  assert.deepEqual(r.blocking, ['A item A', 'B item B']);
  const card = renderCard({ card: 'meter', title: 'x', meter: ledger([item('A', 'working', { blocking: true }), item('B', 'pr-open', { blocking: true })]) });
  assert.ok(card.lines.includes('   blocking: A item A · B item B'), card.lines.join('\n'));
});

test('meter: a blocking title wider than a line wraps, and the next part still fits the width', () => {
  // Every length from one line to three, so some wrapped title ends a line at full width.
  for (let len = 20; len <= 110; len++) {
    const long = 'x'.repeat(len);
    const items = [item('A', 'working', { blocking: true, title: long }), item('B', 'pr-open', { blocking: true })];
    // The fleet board: no LEDGER section, whose per-item cap would refuse the longest titles.
    const r = renderCard({ card: 'fleet', as_of: 'now', items: [{ level: 'moving', title: 'd', state: 's', meter: ledger(items) }] });
    assert.equal(r.ok, true, r.errors.join('; '));
    for (const line of r.lines) assert.ok(displayWidth(line) <= WIDTH, `len ${len}: "${line}" is ${displayWidth(line)} columns`);
    assert.match(r.lines.join('\n'), /B item B/);
  }
});

test('plan card: the shape and the budget on the BOTTOM LINE, slices in order', () => {
  const r = renderCard(load('plan'));
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.lines[0], '🗺️ Plan — fleet-metadata');
  assert.equal(r.lines[1], 'reply: approve | change');
  assert.ok(r.lines.includes('    5 slices · 2 sessions · 2 PRs ·'), r.lines.join('\n'));
  assert.ok(r.lines.includes('    2 at once'), r.lines.join('\n'));
  assert.ok(r.lines.includes('    2 sessions · 4 agents ·'), r.lines.join('\n'));
  assert.ok(r.lines.includes('    studio +4096 B'), r.lines.join('\n'));
  assert.ok(r.lines.includes('    session A · PR 1 · after S1'));
});

test('plan card: refuses 3 sessions at once, a budget below the slices, an unknown route and a slice out of order', () => {
  const plan = () => load('plan');
  const three = plan();
  three.slices.push({ id: 'S6', title: 'a third worker', session: 'C', pr: 3 });
  three.budget.sessions = 3;
  assert.match(renderCard(three).errors.join('\n'), /3 sessions run at once in one wave; at most 2/);
  // Waiting on S1 puts C in the second wave beside A only, so it passes.
  three.slices[5].after = ['S1'];
  three.slices[2].after = ['S2'];
  assert.equal(renderCard(three).ok, true, renderCard(three).errors.join('; '));
  const tight = plan();
  tight.budget.sessions = 1;
  assert.match(renderCard(tight).errors.join('\n'), /use 2 sessions \(A, B\) but the budget is 1/);
  const route = plan();
  route.budget.allowances = { 'route-bytes': { nope: 10 } };
  assert.match(renderCard(route).errors.join('\n'), /"nope" is not one of its keys/);
  assert.match(agentCard.renderCard(plan(), { desks: OPTS.desks }).errors.join('\n'), /no project config was passed in/);
  const metric = plan();
  metric.budget.allowances = { 'cpu-ms': { studio: 10 } };
  assert.match(renderCard(metric).errors.join('\n'), /"cpu-ms" is not a metric in engineering\/fleet\/project\.json/);
  const order = plan();
  order.slices[1].after = ['S9'];
  assert.match(renderCard(order).errors.join('\n'), /"S9" is not an earlier slice/);
  const twice = plan();
  twice.slices[1].id = 'S1';
  assert.match(renderCard(twice).errors.join('\n'), /"S1" is used twice/);
});

test('fleet board: actions are plain words the owner picks, never ids', () => {
  const { lines } = renderCard(load('fleet'));
  assert.equal(lines[1], 'pick the actions to run, in words');
  assert.ok(lines.includes('  - Answer the playback question in'), lines.join('\n'));
  assert.doesNotMatch(lines.join('\n'), /\bA\d\b|go A/);
  const ids = load('fleet');
  ids.actions = ['go A1 start the stale desk'];
  assert.match(renderCard(ids).errors.join('\n'), /plain words, not as an id/);
  const twice = load('fleet');
  twice.actions = ['Start the stale desk', 'start the stale desk'];
  assert.match(renderCard(twice).errors.join('\n'), /listed twice/);
});

test('fleet board: session tags grade a line, and a tag only ever makes it louder', () => {
  const one = (x) => ({ card: 'fleet', as_of: 'now', items: [{ level: 'moving', title: 'Line', session: 'session_01abc', ...x }] });
  // The line's own card header, after the overview card.
  const head = (r) => [...r.text.split('\n').find((l) => /^\S+ Line( —|$)/u.test(l))][0];
  const owner = renderCard(one({ state: 's', tags: ['pr:3657', 'needs:owner'] }));
  assert.equal(owner.ok, true, owner.errors.join('; '));
  assert.equal(head(owner), '🔴', 'needs:owner is 🔴');
  assert.match(owner.text, /needs you\n {4}the owner \(needs:owner is set\)/);
  assert.match(owner.text, /\n\[#3657\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/3657\) \(\[Line\]\(https:\/\/claude\.ai\/code\/session_01abc\)\)/, 'pr:<N> joins the PR');
  const blocked = renderCard(one({ state: 's', tags: ['blocked:chrome-158'] }));
  assert.equal(head(blocked), '🟠');
  assert.match(blocked.text, /why\n {4}blocked: chrome-158/);
  const fresh = renderCard(one({ level: 'review', state: 's', tags: ['pr:1', 'card:very-high@abc1234'], head: 'abc1234def' }));
  assert.equal(head(fresh), '🔵', 'a card on the current head changes nothing');
  assert.match(fresh.text, /🚦 card\n {4}VERY HIGH @abc1234\n/);
  const stale = renderCard(one({ level: 'review', state: 's', tags: ['pr:1', 'card:high@abc1234'], head: 'fff0000' }));
  assert.equal(head(stale), '🟠', 'a card on a moved head is stale');
  assert.match(stale.text, /HIGH @abc1234 · stale, head now\s+fff0000/);
  const quiet = renderCard(one({ level: 'needs-you', needs: 'x', state: 's', tags: ['blocked:y'] }));
  assert.equal(head(quiet), '🔴', 'blocked never quiets a 🔴');
});

test('fleet board: status_detail is the state, task_summary only without it; one of the three is required', () => {
  const one = (x) => ({ card: 'fleet', as_of: 'now', items: [{ level: 'moving', title: 'Line', ...x }] });
  assert.match(renderCard(one({ status_detail: 'detail', task_summary: 'summary' })).text, /state\n {4}detail\n/);
  assert.match(renderCard(one({ task_summary: 'summary' })).text, /state\n {4}summary\n/);
  const both = renderCard(one({ state: 'mine', status_detail: 'detail' }));
  assert.match(both.text, /state\n {4}mine\n {2}now\n {4}detail\n/);
  assert.match(renderCard(one({})).errors.join('\n'), /items\[0\]: needs a state, or the session's status_detail or task_summary/);
  const kid = { card: 'fleet', as_of: 'now', items: [{ level: 'moving', title: 'P', state: 's', children: [{ level: 'moving', title: 'K', tags: ['needs:owner'], task_summary: 'k' }] }] };
  const r = renderCard(kid);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text, /\n🔴 P\n[\s\S]*\n {2}🔴 K\n/u, 'a child is graded from its own tags, and its line wears it');
  assert.match(renderCard({ ...kid, items: [{ ...kid.items[0], children: [{ level: 'moving', title: 'K' }] }] }).errors.join('\n'), /items\[0\]\.children\[0\]: needs a state/);
});

test('fleet board: a PR whose session cannot be linked still gets its link and a plain note', () => {
  const card = (x) => ({ card: 'fleet', as_of: 'now', items: [{ level: 'moving', title: 'Line', state: 's', pr: 9, ...x }] });
  assert.match(renderCard(card({})).text, /\n\[#9\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/9\) \(session not visible here\)$/);
  assert.match(renderCard(card({ session_note: "Kirk's session, not visible here" })).text, /pull\/9\) \(Kirk's session, not visible here\)$/);
  assert.match(renderFleetTable(card({ session_note: 'n' })).text, /\| Line \(n\) \| \[#9\]/);
});

test('fleet board: real session records grade and link through the field names the API returns', () => {
  // test/fixtures/sessions-real.json holds real records from 2026-11-29; the item is built as the
  // /fleet skill's grade step says, so a drift in the API's field names fails here, not on a board.
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sessions-real.json'), 'utf8'));
  const item = (row) => ({
    level: 'moving',
    title: row.title,
    session: row.id,
    tags: row.tags,
    ...(row.post_turn_summary?.status_detail ? { status_detail: row.post_turn_summary.status_detail } : {}),
    ...(row.task_summary ? { task_summary: row.task_summary } : {}),
  });
  const card = { card: 'fleet', as_of: 'now', items: [item(real.merge_flow), { ...item(real.goldens_desk), state: 'idle' }] };
  card.items[0].tags = [...card.items[0].tags, 'needs:owner'];
  const r = renderCard(card);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.match(r.text, /🔴 🔁 Workflow · Merge Flow — #3647\n/u, 'pr:3647 joins the PR; needs:owner is 🔴');
  assert.match(r.text, /state\n {4}#3647 in merge queue, render tests\n {4}running;/, 'status_detail is the state');
  assert.match(r.text, /\n\[#3647\]\(https:\/\/github\.com\/Laticent\/feybon\/pull\/3647\) \(\[🔁 Workflow · Merge Flow\]\(https:\/\/claude\.ai\/code\/session_01DPMMjHSC8toKmTLKmqZabU\)\)/u);
});

test('the fence: a pre-merge card that edits a fenced path is refused until it names the owner ask', () => {
  const card = load('pre-merge');
  card.fence = { base: 'origin/main', paths: [{ path: 'test/unit/palette/seam.baseline.json', why: 'accepted seam violations' }] };
  const refused = renderCard(card);
  assert.equal(refused.ok, false);
  assert.match(refused.errors.join('\n'), /fence_ask: this branch edits 1 fenced path\(s\) \(test\/unit\/palette\/seam\.baseline\.json\)/);
  card.fence_ask = 'approve the 165 frozen palette misses';
  for (const l of renderCard(card).lines) assert.ok(displayWidth(l) <= WIDTH, `"${l}" is too wide`);
  const asked = renderCard(card);
  assert.equal(asked.ok, true, asked.errors.join('; '));
  assert.ok(asked.lines.some((l) => l.includes("FENCE — the owner's line")));
  assert.ok(asked.lines.some((l) => l.includes('palette/seam.baseline.')));
  card.fence = { base: 'origin/main', paths: [] };
  assert.match(renderCard(card).errors.join('\n'), /fence_ask: this branch edits nothing fenced/);
});

test('a brief must carry goal and waits_on, "none" allowed: the oracle reads them from every living comment', () => {
  const brief = load('continuation');
  assert.equal(renderCard(brief).ok, true);
  assert.equal(renderCard({ ...brief, context: { ...brief.context, waits_on: 'none' } }).ok, true);
  for (const key of ['goal', 'waits_on']) {
    const { [key]: _drop, ...context } = brief.context;
    const r = renderCard({ ...brief, context });
    assert.equal(r.ok, false, key);
    assert.match(r.errors.join('\n'), new RegExp(key), key);
  }
});

// ── A look ask says where to look (owner, 2026-12-06: "where do i see these. this ask is not
// useful without session information"; renders on "A. A claude.ai page") ──────────────────
const SEE = {
  session: 'https://claude.ai/code/session_01DPMMjJi3QnCiyyRp77ZheX',
  renders: 'https://github.com/Laticent/feybon/pull/3881#issuecomment-7460025608',
};
const lookDecision = (extra = {}) => ({
  ...load('decision'),
  decisions: [{ ...load('decision').decisions[0], question: 'Sign off the export renders?' }],
  ...extra,
});

test('a card that asks the owner to look needs see.session and see.renders, and prints them as links', () => {
  const bare = renderCard(lookDecision());
  assert.equal(bare.ok, false);
  assert.match(bare.errors.join('\n'), /see: this card asks the owner to look/);
  const pm = { ...load('pre-merge'), ask: 'look at the light and dark renders, then merge?' };
  assert.match(renderCard(pm).errors.join('\n'), /see\.session/);
  const ok = renderCard(lookDecision({ see: SEE }));
  assert.equal(ok.ok, true, ok.errors.join('; '));
  assert.ok(ok.text.endsWith(`\`\`\`\nsee: [the session](${SEE.session}) · [the renders](${SEE.renders})`), 'the links sit outside the fence, so they can be clicked');
});

test('see takes only a claude.ai session link and a PR comment link; a card with no look needs none', () => {
  for (const see of [
    { ...SEE, session: 'the GA Blockers session' },
    { ...SEE, renders: 'in that session\'s chat' },
    { ...SEE, renders: 'https://github.com/Laticent/feybon/pull/3881' },
    { session: SEE.session },
  ]) {
    assert.equal(renderCard(lookDecision({ see })).ok, false, JSON.stringify(see));
  }
  assert.equal(renderCard(load('decision')).ok, true, 'an ordinary decision card needs no see');
  // Evidence that only mentions rendering is not an ask.
  const pm = load('pre-merge');
  assert.equal(renderCard({ ...pm, change: { ...pm.change, what: 'the renders now carry the deck name' } }).ok, true);
});

test('the look pattern catches the asks the checker found, and leaves ordinary asks alone', () => {
  const asks = (question, label = 'merge it') => ({
    card: 'decision',
    subject: 'x',
    decisions: [{ question, why: 'x', options: [{ label, gains: 'g', costs: 'c' }, { label: 'hold', gains: 'g', costs: 'c' }], recommend: label, because: 'b', default: 'd' }],
  });
  for (const q of [
    'Approve the export?',
    'Approve the exported PDF?',
    'OK the new export bytes?',
    'Review the render before it ships?',
    'Can you look over the deck?',
    'Does it look right on your phone?',
    'Hold #3881 for the deck in #3870?',
    'Hold #3881 for another deck?',
    'Hold it for a new deck?',
    'Sign off the light and dark renders?',
  ]) {
    assert.equal(agentCard.lookErrors(asks(q)).length, 1, q);
  }
  // An option the owner picks counts too.
  assert.equal(agentCard.lookErrors(asks('Ship #3881?', 'sign off the export')).length, 1);
  for (const q of ['Merge #3881?', 'Raise it first, or merge below VERY HIGH?', 'Merge the render path fix?', 'The card looks good; merge?']) {
    assert.deepEqual(agentCard.lookErrors(asks(q)), [], q);
  }
  // raise_it is the agent's own next step, never an ask.
  assert.deepEqual(agentCard.lookErrors({ ...load('pre-merge'), raise_it: 'light and dark renders of the demo deck' }), []);
});

test('the explainer (owner, 2026-12-13): a decision may carry background and up to 3 constraints, each held to its line budget', () => {
  const explain = (c) => Object.assign(c.decisions[0], { background: 'cards are hand-wrapped to 38 columns so they read on a phone; agents get it wrong', constraints: ['no new step for the owner', 'every existing card still renders'] }) && c;
  const card = explain(load('decision'));
  const out = renderCard(card);
  assert.equal(out.ok, true, (out.errors || []).join('\n'));
  const text = out.lines.join('\n');
  assert.match(text, /background: cards are hand-wrapped/);
  assert.match(text, /must: no new step for the owner/);
  const many = explain(load('decision'));
  many.decisions[0].constraints = ['a', 'b', 'c', 'd'];
  assert.equal(renderCard(many).ok, false, 'four constraints is too many');
  const long = explain(load('decision'));
  long.decisions[0].background = 'word '.repeat(60).trim();
  const tooLong = renderCard(long);
  assert.equal(tooLong.ok, false, 'a background over its line budget is refused');
  assert.match(tooLong.errors.join('\n'), /shorten it to 4 lines/, 'with a fix that exists: one background has no sibling to split into');
  const plain = load('decision');
  delete plain.decisions[0].background;
  delete plain.decisions[0].constraints;
  assert.equal(renderCard(plain).ok, true, 'both stay optional');
});

test("earlier calls (owner, 2026-12-18, event 2a27495f): a decision quotes the owner's earlier calls, and says when it reverses one", () => {
  // Locks the owner's rule: a question that skips the search, or hides a reversal, is not a valid card.
  const missing = load('decision');
  delete missing.decisions[0].earlier_calls;
  assert.equal(renderCard(missing).ok, false, 'a decision with no earlier_calls is refused');

  const reversing = load('decision');
  reversing.decisions[0].earlier_calls.calls[0].reverses = true;
  const rev = renderCard(reversing);
  assert.equal(rev.ok, true, rev.errors?.join('\n'));
  assert.match(rev.lines.join('\n'), /this reverses your call of\s+2026-11-29/);

  const plain = renderCard(load('decision'));
  assert.equal(plain.ok, true, plain.errors?.join('\n'));
  assert.match(plain.lines.join('\n'), /you said, 2026-11-29:/);
  assert.doesNotMatch(plain.lines.join('\n'), /this reverses/, 'no reversal line unless a call is marked');

  const none = load('decision');
  none.decisions[0].earlier_calls.calls = [];
  const empty = renderCard(none);
  assert.equal(empty.ok, true, empty.errors?.join('\n'));
  assert.match(empty.lines.join('\n'), /your earlier calls: none found;\s+I\s+searched/);

  const noSearch = load('decision');
  delete noSearch.decisions[0].earlier_calls.searched;
  assert.equal(renderCard(noSearch).ok, false, 'an earlier_calls with no searched line is refused');

  const badDate = load('decision');
  badDate.decisions[0].earlier_calls.calls[0].date = '2026-02-30';
  assert.equal(renderCard(badDate).ok, false, 'a date that does not exist is refused');

  // A default the agent picked can reverse a call too, so CAN WAIT items carry the search as well.
  const quietDefault = load('decision');
  delete quietDefault.defaults[0].earlier_calls;
  assert.equal(renderCard(quietDefault).ok, false, 'a CAN WAIT item with no earlier_calls is refused');

  // The owner's words are quoted verbatim, so the plain-words lint leaves them alone; the rest is still linted.
  const verbatim = load('decision');
  verbatim.decisions[0].earlier_calls.calls[0].said = 'D3 A, the CC owns it';
  const quoted = renderCard(verbatim);
  assert.equal(quoted.ok, true, quoted.errors?.join('\n'));
  const shorthand = load('decision');
  shorthand.decisions[0].why = 'D3 A, the CC owns it';
  assert.equal(renderCard(shorthand).ok, false, 'shorthand outside a quote is still refused');

  // The 🗺️ plan gate is an ask too: it carries the search, and prints a reversal the same way.
  const bare = load('plan');
  delete bare.earlier_calls;
  assert.equal(renderCard(bare).ok, false, 'a plan with no earlier_calls is refused');
  const plan = load('plan');
  plan.earlier_calls.calls = [{ date: '2026-11-06', said: 'D3 A, keep it', where: 'a decision note', reverses: true }];
  const shown = renderCard(plan);
  assert.equal(shown.ok, true, shown.errors?.join('\n'));
  assert.match(shown.lines.join('\n'), /reverses\s+your call of 2026-11-06/);
  plan.earlier_calls.calls[0].date = '2026-13-01';
  assert.equal(renderCard(plan).ok, false, 'a plan call with a bad date is refused');
});
