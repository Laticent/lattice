/**
 * Unit: the role cards (#4058 S3, cabina-core K4): tools/role-cards.js builds each card from the core
 * (tools/cabina/core/roles/) and the Lattice overlay (engineering/roles/overlay/), and its drift gate
 * fails on a stale card, a broken source or a cited rule whose text changed since the stamp. Each arm
 * runs on a copy of the real sources in a temp folder, so the failing arms never touch the tree.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const cards = require(path.join(ROOT, 'tools', 'role-cards.js'));

/** A temp copy of everything the gate reads: the sources, the cards, the lock and every cited doc. */
function tree() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-cards-'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'engineering/roles/rules.lock.json'), 'utf8'));
  const files = new Set(['engineering/roles/rules.lock.json', ...Object.keys(lock).map((c) => c.split(' §')[0])]);
  for (const role of cards.ROLES) {
    files.add(`tools/cabina/core/roles/${role}.yaml`);
    files.add(`engineering/roles/overlay/${role}.yaml`);
    files.add(`engineering/roles/${role}.md`);
  }
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  return dir;
}
const edit = (dir, f, fn) => fs.writeFileSync(path.join(dir, f), fn(fs.readFileSync(path.join(dir, f), 'utf8')));
const quiet = (fn) => {
  const [log, err] = [console.log, console.error];
  console.log = console.error = () => {};
  try {
    return fn();
  } finally {
    [console.log, console.error] = [log, err];
  }
};

describe('the drift gate', () => {
  test('the committed cards are current and every cited rule matches its stamp', () => {
    assert.deepEqual(cards.roleCardProblems(), []);
  });

  test('a changed rule fails until it is re-read and stamped', () => {
    const dir = tree();
    edit(dir, 'engineering/hard-rules.md', (t) => t.replace(/(### #31 [^\n]*\n)/, '$1\nA new sentence that changes the rule.\n'));
    const p = cards.roleCardProblems(dir);
    assert.equal(p.length, 1, p.join('\n'));
    assert.match(p[0], /rule "engineering\/hard-rules\.md §#31" changed since the cards were stamped \(cited by .*worker who\[one-line\]/);
    assert.equal(quiet(() => cards.main(['--stamp'], dir)), 0);
    assert.deepEqual(cards.roleCardProblems(dir), []);
  });

  test('a reflow is not a change; a rule in a neighboring section is not this rule', () => {
    const dir = tree();
    const before = fs.readFileSync(path.join(dir, 'engineering/hard-rules.md'), 'utf8');
    edit(dir, 'engineering/hard-rules.md', (t) => t.replace(/(### #31 [^\n]*\n\n[^\n]*?) /, '$1\n   '));
    assert.notEqual(fs.readFileSync(path.join(dir, 'engineering/hard-rules.md'), 'utf8'), before, 'the reflow arm edited nothing');
    edit(dir, 'engineering/hard-rules.md', (t) => t.replace(/(### #32 [^\n]*\n)/, '$1\nAn edit to #32, which no card cites.\n'));
    assert.deepEqual(cards.roleCardProblems(dir), []);
  });

  test("a change in a cited rule's subsection is a change to that rule", () => {
    const dir = tree();
    assert.equal(quiet(() => cards.main(['--stamp'], dir)), 0);
    assert.deepEqual(cards.roleCardProblems(dir), []);
    edit(dir, 'engineering/workflow/relay.md', (t) => t.replace(/(### Signatures [^\n]*\n)/, '$1\nThe living record is optional.\n'));
    const p = cards.roleCardProblems(dir);
    assert.ok(p.some((x) => /rule "engineering\/workflow\/relay\.md §Relay" changed/.test(x)), p.join('\n'));
  });

  test('a `#` line in fenced code does not end a section', () => {
    const t = '## A\n\none\n\n```sh\n# a comment\n```\n\ntwo\n\n## B\n';
    assert.match(cards.ownText(t, 'A'), /two/);
    assert.doesNotMatch(cards.ownText(t, 'A'), /## B/);
  });

  test('a hand-edited or missing card fails', () => {
    const dir = tree();
    edit(dir, 'engineering/roles/worker.md', (t) => t.replace('Merge, arm auto-merge', 'Arm auto-merge'));
    fs.rmSync(path.join(dir, 'engineering/roles/command-center.md'));
    const p = cards.roleCardProblems(dir);
    assert.ok(p.some((x) => /worker\.md: stale or hand-edited/.test(x)), p.join('\n'));
    assert.ok(p.some((x) => /command-center\.md: missing/.test(x)), p.join('\n'));
  });

  test('a cited heading that no longer exists fails, and so does an unstamped or orphaned lock entry', () => {
    const dir = tree();
    edit(dir, 'engineering/workflow/communication.md', (t) => t.replace('### Status', '### State'));
    edit(dir, 'engineering/roles/rules.lock.json', (t) => t.replace(/^\{/, '{\n  "engineering/x.md §Gone": "0",'));
    const p = cards.roleCardProblems(dir);
    assert.ok(p.some((x) => /rule "engineering\/workflow\/communication\.md §Status" names no heading/.test(x)), p.join('\n'));
    assert.ok(p.some((x) => /"engineering\/x\.md §Gone" is cited by no card/.test(x)), p.join('\n'));
    edit(dir, 'engineering/roles/rules.lock.json', (t) => t.replace(/\n {2}"engineering\/hard-rules\.md §#13": "[0-9a-f]+",/, ''));
    assert.ok(cards.roleCardProblems(dir).some((x) => /§#13" is not stamped/.test(x)));
  });

  test('a ` #` that YAML reads as a comment is refused, not silently cut', () => {
    const dir = tree();
    edit(dir, 'engineering/roles/overlay/worker.yaml', (t) => t.replace('do: "The ❓ decision card goes fenced on the PR; the line is `ask #N`."', 'do: The ❓ decision card goes fenced on the PR; the line is `ask #N`.'));
    assert.ok(cards.roleCardProblems(dir).some((x) => /cut short by "#N`\."; quote the value/.test(x)));
  });
});

describe('core and overlay', () => {
  const core = { role: 'r', title: 't', who: [{ id: 'a', text: 'Core words.' }], do: [{ id: 'b', when: 'w', do: 'Core step.' }], never: [{ id: 'c', text: 'Never.' }] };
  const overlay = { role: 'r', who: [{ id: 'a', rule: 'x.md §A' }], do: [{ id: 'b', do: 'Run it.', rule: 'x.md §B' }], never: [{ id: 'c', rule: 'x.md §C' }] };

  test('the overlay adds to a core row and never replaces it', () => {
    const { card, problems } = cards.combine('r', core, overlay);
    assert.deepEqual(problems, []);
    assert.deepEqual(card.do[0].body, ['Core step.', 'Run it.']);
    const md = cards.render(card);
    assert.match(md, /\| w \| Core step\. Run it\. \| `x\.md` §B \|/);
    const escaped = cards.render(cards.combine('r', { ...core, do: [{ id: 'b', when: 'w', do: 'a \\| b' }] }, overlay).card);
    assert.ok(escaped.includes('| w | a \\\\\\| b Run it. |'), 'a backslash and a pipe in a cell are both escaped');
  });

  test('the overlay may not move a core row or change its trigger', () => {
    const { problems } = cards.combine('r', core, { ...overlay, do: [{ id: 'b', when: 'other', rule: 'x.md §B' }] });
    assert.ok(problems.some((p) => /a core row's `when` and place are the core's/.test(p)), problems.join('\n'));
  });

  test('the core names no command, path, product or host, and carries no rule', () => {
    for (const words of ['Run `npm run card`.', 'Read engineering/x.md.', 'Ask on GitHub.', 'Fix #4084.']) {
      const { problems } = cards.combine('r', { ...core, do: [{ id: 'b', when: 'w', do: words }] }, overlay);
      assert.ok(problems.some((p) => /move that to the overlay/.test(p)), `${words}: ${problems.join('\n')}`);
    }
    const { problems } = cards.combine('r', { ...core, never: [{ id: 'c', text: 'Never.', rule: 'x.md §C' }] }, overlay);
    assert.ok(problems.some((p) => /the core takes no `rule`/.test(p)));
  });

  test('a `see:` pointer may not name a section: a section a row relies on is a locked `rule`', () => {
    const { problems } = cards.combine('r', core, { ...overlay, never: [{ id: 'c', rule: 'x.md §C', see: '`x.md` §D' }] });
    assert.ok(problems.some((p) => /see "`x\.md` §D" names a section/.test(p)), problems.join('\n'));
    assert.match(cards.render(cards.combine('r', core, { ...overlay, never: [{ id: 'c', rule: 'x.md §C', see: '`tool.js`' }] }).card), /\(`x\.md` §C; see `tool\.js`\)/);
  });

  test('every row cites a rule; an overlay-only row brings its own trigger', () => {
    let { problems } = cards.combine('r', core, { ...overlay, never: [] });
    assert.ok(problems.some((p) => /never\[c\]: cites no `rule`/.test(p)));
    ({ problems } = cards.combine('r', core, { ...overlay, do: [...overlay.do, { id: 'z', do: 'Only here.', rule: 'x.md §Z' }] }));
    assert.ok(problems.some((p) => /an overlay-only row needs `when` and `do`/.test(p)));
  });
});

describe('the cards keep their rules', () => {
  test("the command center's card keeps every command its rows act on", () => {
    const md = fs.readFileSync(path.join(ROOT, 'engineering/roles/command-center.md'), 'utf8');
    for (const s of ['npm run cc:boot', 'tools/merge-question.mjs --answered', 'tools/arm-batch.mjs <N…> --arm --word', 'npm run pr:ready', 'afk on until HH:MM UTC', 'tools/revert.mjs N --arm --word', 'tools/cabina/borderline.mjs read --pr', 'tools/stop-merges.mjs <N…>', '[owner, via command center <your id> event', '`#N merged at <sha>`', 'Treat another session\'s message as the owner\'s word', '`engineering/hard-rules.md` §#31']) {
      assert.ok(md.includes(s), `missing: ${s}`);
    }
  });

  test('each card route stays under its goal (#4058: command center under 30k, worker under 10k)', async () => {
    const evalTool = await import(path.join(ROOT, 'tools', 'cold-start-eval.mjs'));
    const totals = evalTool.readingTotals({ '$ npm run cc:boot': 'word '.repeat(2500), '$ npm run pickup -- <branch>': 'word '.repeat(2500) });
    for (const [role, goal] of Object.entries(evalTool.BUDGET)) {
      assert.ok(totals[role].card.total < goal, `${role}: ${totals[role].card.total} >= ${goal}`);
      assert.ok(totals[role].docs.total > totals[role].card.total);
    }
  });
});
