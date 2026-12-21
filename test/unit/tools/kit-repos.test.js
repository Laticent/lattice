/**
 * tools/build-kit-repos.mjs: what CI pushes to Laticent/skills, Laticent/kits and (once switched on)
 * Laticent/cabina. The skills and cabina repos are Claude Code marketplaces whose plugins carry every
 * skill they promise; the kits repo is the agent and Marp kits, file for file. engineering/decisions/2026-12-02-design-kit.md.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const load = () => import(path.join(ROOT, 'tools/build-kit-repos.mjs'));
const built = ['design-kit', 'agent-kit', 'marp-kit', 'command-center-kit', 'ui-kit'].every((d) => fs.existsSync(path.join(ROOT, 'dist', d)));
const skip = built ? false : 'dist/ kits not built — run `npm run build`';

test('a deck skill becomes lattice-<name>: name rewritten, Lattice-only keys dropped, body byte for byte', async () => {
  const { deckSkill } = await load();
  const body = '\n# Skill — Create a deck\n\nKeep `this` exactly.\r\n';
  const src = `﻿---\r\nname: deck\r\ndescription: "Use when writing a deck."\r\nkind: make\r\nstudio: true\r\n---\r\n${body}`;
  const out = deckSkill(src, 'deck.md');
  assert.equal(out.name, 'lattice-deck');
  assert.equal(out.text, `---\nname: lattice-deck\ndescription: "Use when writing a deck."\nlicense: AGPL-3.0-only\n---\n${body.replace(/\r\n/g, '\n')}`);
  assert.throws(() => deckSkill('# no front matter\n', 'x.md'), /no front matter/);
  assert.throws(() => deckSkill('---\nname: x\n---\nbody', 'x.md'), /name and description/);
  // A YAML block description would otherwise ship as the one character `>` and pass the length check.
  assert.throws(() => deckSkill('---\nname: x\ndescription: >\n  Use when.\n---\nbody', 'x.md'), /one line/);
});

test('the published skills repo carries design, and lattice only once LATTICE_PUBLISHED is on; Cabina has its own repo', { skip }, async () => {
  const { skillsRepo, LATTICE_PUBLISHED } = await load();
  const { text, copy } = skillsRepo();
  const names = JSON.parse(text['.claude-plugin/marketplace.json']).plugins.map((p) => p.name);
  assert.deepEqual(names, LATTICE_PUBLISHED ? ['design', 'lattice'] : ['design']);
  assert.doesNotMatch(text['README.md'], /command-center|cabina/, 'the agentic process kit lives in Laticent/cabina (owner, 2026-12-12)');
  if (!LATTICE_PUBLISHED) {
    const files = [...Object.keys(text), ...Object.keys(copy)];
    assert.ok(!files.some((f) => f.startsWith('plugins/lattice/')), 'plugins/lattice ships while held back');
    assert.doesNotMatch(text['README.md'], /lattice@/, 'the README offers a plugin that is not published');
  }
});

test('the skills repo is a `laticent` marketplace whose plugins exist and carry every skill', { skip }, async () => {
  const { skillsRepo, deckSkills, MARKETPLACE } = await load();
  // Assembled with lattice on, so the held-back plugin stays checked for the day it ships (plan S6).
  const { text, copy } = skillsRepo({ lattice: true });
  const files = new Set([...Object.keys(text), ...Object.keys(copy)]);
  const market = JSON.parse(text['.claude-plugin/marketplace.json']);
  assert.equal(market.name, MARKETPLACE);
  assert.deepEqual(market.plugins.map((p) => p.name), ['design', 'lattice']);
  for (const p of market.plugins) {
    const manifest = JSON.parse(text[`${p.source.replace(/^\.\//, '')}/.claude-plugin/plugin.json`]);
    assert.equal(manifest.name, p.name, `${p.source}: plugin.json names ${manifest.name}, the marketplace ${p.name}`);
    // Claude Code keys its cache on `version`: a fixed one keeps every installed copy on the first
    // publish (`/plugin update` says "already at the latest version"). Without it, each commit is one.
    assert.equal(manifest.version, undefined, `${p.source}: plugin.json pins version ${manifest.version}`);
  }
  // design: exactly the design kit's skills, its tokens and its license.
  const designSkills = fs.readdirSync(path.join(ROOT, 'dist/design-kit/skills'));
  for (const s of designSkills) assert.ok(files.has(`plugins/design/skills/${s}/SKILL.md`), `plugins/design lacks ${s}`);
  for (const f of ['tokens.css', 'LICENSE', 'NOTICE', 'README.md']) assert.ok(files.has(`plugins/design/${f}`), `plugins/design lacks ${f}`);
  assert.ok(![...files].some((f) => f.startsWith('plugins/design/.claude-plugin/marketplace')), 'a marketplace manifest inside a plugin');
  // lattice: lattice-decks plus every deck skill the agent kit ships, and the AGPL files.
  // The skills that build things author inside this repository until plan S7, so they stay out.
  const { EXTENDING } = require(path.join(ROOT, 'lib/authoring/skill-surface.js'));
  const kitSkills = fs.readdirSync(path.join(ROOT, 'dist/agent-kit/skills')).filter((f) => f.endsWith('.md') && f !== 'README.md');
  const decks = deckSkills(path.join(ROOT, 'dist/agent-kit'));
  assert.deepEqual(decks.map((d) => d.name).sort(), kitSkills.filter((f) => !EXTENDING.includes(f)).map((f) => `lattice-${f.replace(/\.md$/, '')}`).sort());
  assert.ok(decks.length >= 14, `only ${decks.length} deck skills`);
  for (const name of ['lattice-decks', ...decks.map((d) => d.name)]) assert.ok(files.has(`plugins/lattice/skills/${name}/SKILL.md`), `plugins/lattice lacks ${name}`);
  for (const f of EXTENDING) assert.ok(!files.has(`plugins/lattice/skills/lattice-${f.replace(/\.md$/, '')}/SKILL.md`), `plugins/lattice ships ${f}, which still needs this repository`);
  // Every shipped skill stands alone: the portability gate's checks, plus the kit files the plugin
  // does not carry (the checker, per-layout files, the flat index, the machine record).
  const { portabilityFindings } = require(path.join(ROOT, 'lib/authoring/skill-surface.js'));
  // cli.md names the kit's checker as the kit's ("From the agent kit: …"); lattice-decks must not send a
  // plugin reader to it, so check.mjs is banned there alone.
  const KIT_ONLY = /components\/<name>|\.\/<name>\.md|authoring\/rules\.md|_index\.md|components\.json|render\/lattice-export/;
  const shipped = [...files].filter((x) => x.startsWith('plugins/lattice/skills/') && x.endsWith('.md'));
  assert.ok(shipped.some((x) => x.includes('/lattice-decks/references/')), 'no lattice-decks references to check');
  for (const f of shipped) {
    const body = f in text ? text[f] : fs.readFileSync(copy[f], 'utf8');
    assert.doesNotMatch(body, KIT_ONLY, `${f} points at a kit-only file`);
    if (f.includes('/lattice-decks/')) assert.doesNotMatch(body, /check\.mjs/, `${f} sends a plugin reader to the kit's checker`);
    assert.deepEqual(portabilityFindings(body, f).map((x) => `${f}:${x.line} ${x.kind}: ${x.text}`), [], `${f} names a step that only works in a clone`);
  }
  for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS']) assert.ok(files.has(`plugins/lattice/${f}`), `plugins/lattice lacks ${f}`);
});

test('every skill and plugin description fits claude.ai and never says it is generated', { skip }, async () => {
  const { skillsRepo } = await load();
  const { text, copy } = skillsRepo({ lattice: true });
  const read = (f) => (f in text ? text[f] : fs.readFileSync(copy[f], 'utf8'));
  const descriptions = [];
  for (const f of [...Object.keys(text), ...Object.keys(copy)]) {
    if (f.endsWith('/SKILL.md')) {
      const m = read(f).match(/^description:\s*"?(.*?)"?\s*$/m);
      assert.ok(m, `${f} has no description`);
      assert.ok(m[1].length <= 200, `${f}: description is ${m[1].length} chars (claude.ai allows 200)`);
      descriptions.push([f, m[1]]);
    }
    if (f.endsWith('.claude-plugin/plugin.json') || f.endsWith('marketplace.json')) {
      const j = JSON.parse(read(f));
      for (const d of [j.description, j.metadata?.description, ...(j.plugins || []).map((p) => p.description)]) if (d) descriptions.push([f, d]);
    }
  }
  // The owner (2026-12-03): descriptions must not say they are generated from Lattice.
  for (const [f, d] of descriptions) assert.doesNotMatch(d, /generated (from|by)|from (the )?lattice repo/i, `${f}: "${d}"`);
});

test('the kits repo is ai/, marp/, ui/ and docs/, file for file the agent, Marp and ui kits', { skip }, async () => {
  const { kitsRepo, listFiles } = await load();
  const { copy } = kitsRepo();
  const files = Object.keys(copy);
  // ui/ is the React ui kit and docs/ its GitHub Pages site (ui-kit plan, #4421), both from dist/ui-kit/.
  for (const [folder, kit] of [['ai', 'agent-kit'], ['marp', 'marp-kit'], ['ui', 'ui-kit/ui'], ['docs', 'ui-kit/site']]) {
    const want = listFiles(path.join(ROOT, 'dist', kit)).map((f) => `${folder}/${f}`);
    const got = files.filter((f) => f.startsWith(`${folder}/`)).sort();
    assert.deepEqual(got, want, `${folder}/ is not dist/${kit}/`);
  }
  assert.ok(!files.some((f) => f.startsWith('agent/')), 'the AI kit is ai/, not agent/');
});


test('Cabina is held back, and its repo is a one-plugin `cabina` marketplace carrying every skill and agent', async (t) => {
  // Built into a fresh temp folder rather than skipped when dist/ is absent, and never into the shared
  // dist/command-center-kit: two runs rebuilding one folder race (rm while the other reads, F7).
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cc-kit-dist-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const { assembleKit, writeDist } = await import(path.join(ROOT, 'tools/build-command-center-kit.mjs'));
  writeDist(assembleKit(), out);
  const { cabinaRepo, CABINA_PUBLISHED, CABINA_MARKETPLACE, CABINA_PITCH } = await load();
  // Off until the owner switches it on, once every claim in its README holds (decision 2026-12-09 §Publishing as Cabina).
  assert.equal(CABINA_PUBLISHED, false, 'Cabina publishes only on the owner\'s word');
  const { text, copy } = cabinaRepo(out);
  const files = new Set([...Object.keys(text), ...Object.keys(copy)]);
  const market = JSON.parse(text['.claude-plugin/marketplace.json']);
  assert.equal(market.name, CABINA_MARKETPLACE);
  assert.deepEqual(market.plugins, [{ name: 'cabina', source: './plugins/cabina', description: market.plugins[0].description }]);
  const manifest = JSON.parse(text['plugins/cabina/.claude-plugin/plugin.json']);
  assert.equal(manifest.name, 'cabina');
  assert.equal(manifest.license, 'Apache-2.0');
  assert.equal(manifest.version, undefined, 'a pinned version freezes installed copies');
  // The label the owner asked for, the pitch, and install lines that name this repository.
  assert.match(text['README.md'], /Measured inside Lattice only/);
  assert.ok(text['README.md'].includes(CABINA_PITCH));
  // Interim description (owner, D3 on #4058): no claim the shipped core does not yet enforce.
  assert.doesNotMatch(CABINA_PITCH, /afk|checked by code/i);
  assert.match(text['README.md'], /\/plugin marketplace add Laticent\/cabina\n\/plugin install cabina@cabina/);
  const kit = JSON.parse(fs.readFileSync(path.join(ROOT, 'engineering/kit/kit.json'), 'utf8'));
  for (const s of kit.skills) assert.ok(files.has(`plugins/cabina/skills/${s.name}/SKILL.md`), `lacks skill ${s.name}`);
  for (const a of kit.agents) assert.ok(files.has(`plugins/cabina/agents/${a.name}.md`), `lacks agent ${a.name}`);
  for (const f of ['LICENSE', 'NOTICE', 'README.md']) assert.ok(files.has(`plugins/cabina/${f}`), `lacks ${f}`);
  // The plugin README installs from the same place the repo README does.
  assert.match(fs.readFileSync(copy['plugins/cabina/README.md'], 'utf8'), /^# Cabina\n[\s\S]*\/plugin install cabina@cabina/);
  // The from-scratch proof's answer key never ships, or any run with the plugin installed could read it.
  assert.ok(![...files].some((f) => f.includes('/evals/scratch/')), 'evals/scratch ships in the plugin');
  assert.ok(files.has('plugins/cabina/evals/route.json'), 'the routing eval should ship');
});
