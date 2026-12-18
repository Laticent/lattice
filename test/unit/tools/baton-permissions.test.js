/**
 * Unit: the baton rules in .claude/settings.json resolve the way the owner chose (2026-11-30,
 * command center event 63ebffad-ab1e-4f34-b4e5-f75fbffbbb14: "Yes, add both rules").
 *
 * A relayed take and a plain take run without a prompt; a take with `--override`, wherever the flag
 * sits, still prompts. The matcher follows Claude Code's documented rules
 * (code.claude.com/docs/en/permissions, "Manage permissions" and "Wildcard patterns"): a `*` in a
 * Bash rule matches any text, spaces included, anywhere in the rule; rules are checked deny, then
 * ask, then allow, and the first list that matches decides. So `take *` on the allow list cannot
 * swallow an override: the ask rule is checked first.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SETTINGS = path.join(__dirname, '..', '..', '..', '.claude', 'settings.json');
const permissions = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).permissions;

/** A `Bash(<pattern>)` rule as a whole-command RegExp: `*` is any text, the rest is literal. */
function bashRule(rule) {
  const m = /^Bash\((.*)\)$/s.exec(rule);
  if (!m) return null;
  const body = m[1]
    .split('*')
    .map((part) => part.replace(/[\\^$.+?()[\]{}|/-]/g, '\\$&'))
    .join('[\\s\\S]*');
  return new RegExp(`^${body}$`);
}

/** Pure: 'deny', 'ask', 'allow' or 'prompt' (no rule matched) for one Bash command. */
function decide(command, perms) {
  for (const list of ['deny', 'ask', 'allow']) {
    if ((perms[list] ?? []).some((r) => bashRule(r)?.test(command))) return list;
  }
  return 'prompt';
}

const RELAY = "npm run baton -- take ci/disarm-contents-write --relay '[owner, via command center session_01X event 9ac81d09-394e-455c-b7b7-bc34feb1052e] release all' --event a.txt --sessions b.txt --digest c.txt";

test('a relayed take and a plain take run without a prompt', () => {
  assert.equal(decide(RELAY, permissions), 'allow');
  assert.equal(decide('npm run baton -- take docs/merge-ask-context', permissions), 'allow');
});

test('a take with --override prompts, wherever the flag sits', () => {
  for (const cmd of [
    'npm run baton -- take my-branch --override',
    'npm run baton -- take --override my-branch',
    'npm run baton -- take my-branch --override --reason x',
    `${RELAY} --override`,
  ]) {
    assert.equal(decide(cmd, permissions), 'ask', cmd);
  }
});

test('the ask rule is what keeps --override prompting (the failing arm)', () => {
  const withoutAsk = { ...permissions, ask: [] };
  assert.equal(decide('npm run baton -- take my-branch --override', withoutAsk), 'allow');
});

test('the -s forms (relay once, 2026-12-13): take, park and ready run; --override still prompts', () => {
  assert.equal(decide('npm run -s baton -- take docs/x', permissions), 'allow');
  assert.equal(decide(RELAY.replace('npm run baton', 'npm run -s baton'), permissions), 'allow');
  assert.equal(decide('npm run -s pr:park -- 4084', permissions), 'allow');
  assert.equal(decide('npm run -s pr:ready -- 4084', permissions), 'allow');
  for (const cmd of ['npm run -s baton -- take x --override', 'npm run -s baton -- take --override x']) assert.equal(decide(cmd, permissions), 'ask', cmd);
  const withoutAsk = { ...permissions, ask: permissions.ask.filter((r) => !r.includes('-s ')) };
  assert.equal(decide('npm run -s baton -- take x --override', withoutAsk), 'allow', 'the failing arm: the -s ask rule is what keeps it prompting');
});

test('the matcher reads * as any text, spaces included, and nothing else as a wildcard', () => {
  assert.ok(bashRule('Bash(git log * main)').test('git log --oneline main'));
  assert.ok(!bashRule('Bash(npm run baton -- take *)').test('npm run baton -- status x'));
  assert.ok(!bashRule('Bash(a.b)').test('axb'));
  assert.equal(decide('npm run baton -- release', permissions), 'prompt');
});
