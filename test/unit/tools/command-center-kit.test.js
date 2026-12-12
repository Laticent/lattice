/**
 * tools/build-command-center-kit.mjs: the command-center plugin (engineering/kit/) is valid, and the
 * validator catches each defect it claims to. engineering/decisions/2026-12-09-agentic-process-kit.md.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const load = () => import(path.join(ROOT, 'tools/build-command-center-kit.mjs'));

/** A minimal valid kit in a temp folder; `mutate` edits its files before validation. */
function fixture(mutate = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-kit-'));
  const files = {
    'kit.json': JSON.stringify({ description: 'A test kit.', skills: [{ name: 'alpha', layer: 'Foundation', level: 'L0' }], agents: [{ name: 'beta' }] }),
    'README.md': '# kit\n\n<!-- kit:skills -->\n\n<!-- kit:agents -->\n',
    'skills/alpha/SKILL.md': '---\nname: alpha\ndescription: Use when testing.\nlicense: Apache-2.0\n---\n\n# Alpha\n\nSee [the ref](ref.md).\n',
    'skills/alpha/ref.md': '# Ref\n',
    'agents/beta.md': '---\nname: beta\ndescription: A test agent.\ntools: Read\nmodel: inherit\n---\n\nBody.\n',
  };
  mutate(files);
  for (const [rel, body] of Object.entries(files)) {
    if (body === null) continue;
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}

test('the real kit validates with no errors, and every kit.json entry has its file', async () => {
  const { assembleKit, readme } = await load();
  const kit = assembleKit();
  assert.deepEqual(kit.errors, []);
  assert.ok(kit.skills.length >= 20, `only ${kit.skills.length} skills`);
  assert.ok(kit.agents.length >= 12, `only ${kit.agents.length} agents`);
  for (const want of ['verify-claims', 'pre-merge-card', 'command-center', 'relay', 'bootstrap', 'retro']) {
    assert.ok(kit.skills.some((s) => s.name === want), `missing skill ${want}`);
  }
  for (const want of ['checker', 'red-team', 'inversion', 'fact-checker', 'intent-checker', 'security-reviewer']) {
    assert.ok(kit.agents.some((a) => a.name === want), `missing agent ${want}`);
  }
  const text = readme(kit);
  for (const s of kit.skills) assert.match(text, new RegExp(`\`${s.name}\``), `README table lacks ${s.name}`);
  assert.doesNotMatch(text, /<!-- kit:/);
});

test('a clean fixture passes (the null run)', async () => {
  const { assembleKit } = await load();
  assert.deepEqual(assembleKit(fixture()).errors, []);
});

test('each defect class fails the build, naming the file (failing arms)', async () => {
  const { assembleKit } = await load();
  const cases = [
    [(f) => { f['skills/alpha/SKILL.md'] = f['skills/alpha/SKILL.md'].replace('# Alpha', '# Alpha for Lattice'); }, /SKILL\.md: line \d+: names this repository/],
    [(f) => { f['skills/alpha/ref.md'] = 'Follow HARD RULE #23.\n'; }, /ref\.md: line 1: cites this repository's rule registry/],
    [(f) => { f['skills/alpha/ref.md'] = 'Read engineering/workflow.md first.\n'; }, /points at this repository's docs folder/],
    [(f) => { f['skills/alpha/ref.md'] = 'Run `npm run card`.\n'; }, /calls a script only this repository has/],
    [(f) => { f['skills/alpha/SKILL.md'] = f['skills/alpha/SKILL.md'].replace('Use when testing.', 'x'.repeat(201)); }, /description is 201 characters/],
    [(f) => { f['skills/alpha/SKILL.md'] = f['skills/alpha/SKILL.md'].replace('name: alpha', 'name: gamma'); }, /does not match its folder/],
    [(f) => { f['skills/alpha/SKILL.md'] = f['skills/alpha/SKILL.md'].replace('license: Apache-2.0\n', ''); }, /license must be Apache-2\.0/],
    [(f) => { f['skills/alpha/SKILL.md'] += 'word '.repeat(3200); }, /tokens \(budget 3000\)/],
    [(f) => { f['skills/alpha/ref.md'] = null; }, /link ref\.md does not exist/],
    [(f) => { f['skills/alpha/ref.md'] = '[out](../../../../etc/passwd)\n'; }, /leaves the plugin/],
    [(f) => { f['skills/stray/SKILL.md'] = '---\nname: stray\ndescription: x\nlicense: Apache-2.0\n---\n'; }, /skills\/stray\/SKILL\.md: not listed in kit\.json/],
    [(f) => { f['agents/beta.md'] = null; }, /agent beta has no agents\/beta\.md/],
    [(f) => { f['agents/beta.md'] = f['agents/beta.md'].replace('model: inherit', 'model: gpt'); }, /model "gpt"/],
    [(f) => { f['agents/beta.md'] = f['agents/beta.md'].replace('A test agent.', 'y'.repeat(201)); }, /agents\/beta\.md: description is 201 characters/],
    [(f) => { f['skills/alpha/ref.md'] = 'Make the deck boardroom-ready.\n'; }, /product vocabulary/],
    [(f) => { f['skills/alpha/ref.md'] = 'Copy design/kit/src first.\n'; }, /points at a path in this repository/],
  ];
  for (const [mutate, want] of cases) {
    const { errors } = assembleKit(fixture(mutate));
    assert.ok(errors.some((e) => want.test(e)), `expected ${want} in:\n${errors.join('\n')}`);
  }
});

test('the plugin install coordinates are not leaks, but other mentions of the owner are', async () => {
  const { findLeaks } = await load();
  assert.deepEqual(findLeaks('/plugin marketplace add Laticent/cabina\n/plugin install cabina@cabina\n'), []);
  assert.equal(findLeaks('Built at Laticent.').length, 1);
  // Cabina moved to its own repository: the old coordinates now name the owner, nothing more.
  assert.equal(findLeaks('/plugin install command-center@laticent from Laticent/skills').length, 1);
  // Claude Code's own folder is fair game in a generic skill.
  assert.deepEqual(findLeaks('Put agents in `.claude/agents/` and skills in (.claude/skills).'), []);
});

test('the kit is a build step, so build:check validates it (wiring)', () => {
  const build = fs.readFileSync(path.join(ROOT, 'tools/build.js'), 'utf8');
  assert.match(build, /script: 'build-command-center-kit\.mjs'/);
});

test('a CRLF or BOM source is refused, not folded', async () => {
  const { assembleKit } = await load();
  const crlf = assembleKit(fixture((f) => { f['skills/alpha/ref.md'] = '# Ref\r\n'; })).errors;
  assert.ok(crlf.some((e) => /ref\.md: has CRLF/.test(e)), crlf.join('\n'));
  const bom = assembleKit(fixture((f) => { f['skills/alpha/SKILL.md'] = `\uFEFF${f['skills/alpha/SKILL.md']}`; })).errors;
  assert.ok(bom.some((e) => /byte-order mark/.test(e)), bom.join('\n'));
});
