#!/usr/bin/env node
/**
 * Assemble the kit repositories from the built kits in dist/:
 *
 *   dist/kit-repos/skills/   → Laticent/skills, a Claude Code plugin marketplace named `laticent`:
 *     .claude-plugin/marketplace.json
 *     plugins/design/        the design kit (Apache-2.0), from dist/design-kit/
 *     plugins/lattice/       the deck skills (AGPL-3.0 + the output exception): lattice-decks from
 *                            dist/agent-kit/plugin/, plus every deck skill in dist/agent-kit/skills/
 *                            as skills/lattice-<name>/SKILL.md. Held back: LATTICE_PUBLISHED.
 *   dist/kit-repos/kits/     → Laticent/kits:
 *     ai/                    dist/agent-kit/, as is
 *     marp/                  dist/marp-kit/, as is
 *     ui/                    dist/ui-kit/ui/, as is: the React ui kit (Apache-2.0, ui-kit plan on #4365)
 *     docs/                  dist/ui-kit/site/, as is: the kits' GitHub Pages site (laticent.github.io/kits/),
 *                            which the owner turns on in the repository's settings (branch main, folder /docs)
 *   dist/kit-repos/cabina/   → Laticent/cabina, its own marketplace named `cabina`, written only while
 *                            CABINA_PUBLISHED is on (off):
 *     .claude-plugin/marketplace.json
 *     plugins/cabina/        the agentic process kit (Apache-2.0), from dist/command-center-kit/
 *
 * It is a lift and shift of what `npm run build` already produced: it copies, renames folders and
 * writes manifests and READMEs. It never edits a kit's own files. Each repository's whole tree is
 * generated: the publish replaces it, so a file added there by hand is removed by the next publish.
 * Neither has a root LICENSE on purpose: the licenses differ per folder and each folder carries its own. `.github/workflows/publish-kits.yml`
 * runs it after the build and pushes each folder to its repository (a normal commit on main, not a
 * force-push). The owner's design: engineering/decisions/2026-12-02-design-kit.md.
 *
 * Usage:
 *   node tools/build-kit-repos.mjs           write dist/kit-repos/ (run `npm run build` first)
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
export const OUT = path.join(DIST, 'kit-repos');

export const MARKETPLACE = 'laticent';
const OWNER = { name: 'Laticent' };
const HOMEPAGE = 'https://lattice.style';
export const DESIGN_DESCRIPTION =
  'A design system as Claude Code skills: medium-neutral taste, tokens, type, color, space and voice, review loops that hold a surface to 10/10, and a web adapter.';
export const LATTICE_DESCRIPTION =
  'Write, edit, restyle and review boardroom-quality slide decks in Markdown with the Lattice layout catalog.';

/** Read repo text with a BOM stripped and CRLF folded. */
const lf = (text) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

/** Every file under `dir`, as paths relative to it, sorted. */
export function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else out.push(path.relative(dir, abs).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

function requireKit(name) {
  const dir = path.join(DIST, name);
  if (!fs.existsSync(dir) || !listFiles(dir).length) throw new Error(`dist/${name} is missing or empty: run \`npm run build\` first`);
  return dir;
}

/**
 * A deck skill from dist/agent-kit/skills/<name>.md as a Claude Code skill: its front matter's
 * `name` becomes `lattice-<name>` (the name the skill already has in this repo's .claude/skills/),
 * and the Lattice-only keys (`kind`, `studio`) are dropped. Everything after the front matter is
 * kept byte for byte.
 */
export function deckSkill(text, file) {
  const src = lf(text);
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error(`${file}: no front matter`);
  const fields = new Map();
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (kv) fields.set(kv[1], kv[2]);
  }
  const name = fields.get('name');
  const description = fields.get('description');
  if (!name || !description) throw new Error(`${file}: front matter needs name and description`);
  if (/^[>|]/.test(description)) throw new Error(`${file}: description must be one line, not a YAML block (${description})`);
  const skillName = `lattice-${name}`;
  return { name: skillName, text: `---\nname: ${skillName}\ndescription: ${description}\nlicense: AGPL-3.0-only\n---\n${src.slice(m[0].length)}` };
}

/** The deck skills the agent kit ships, from its skills/ folder (README.md is its index, not a skill). */
export function deckSkills(agentKit) {
  const dir = path.join(agentKit, 'skills');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md' && !EXTENDING.includes(f))
    .sort()
    .map((f) => deckSkill(fs.readFileSync(path.join(dir, f), 'utf8'), `dist/agent-kit/skills/${f}`));
}

/** Description from a SKILL.md's front matter, unquoted. */
function skillDescription(text) {
  const m = lf(text).match(/^---\n[\s\S]*?^description:\s*(.*)$/m);
  return m ? m[1].replace(/^"(.*)"$/, '$1') : '';
}

// The one table-cell escaper the skill indexes share: backslash first, then pipe (#15).
const { mdCell: cell } = createRequire(import.meta.url)('./skill-index.js');
// The skills that author inside this repository until slice S7; the plugin ships the deck skills only.
const { EXTENDING } = createRequire(import.meta.url)('../lib/authoring/skill-surface.js');

/**
 * Whether the `lattice` plugin ships in Laticent/skills. Held back (owner, 2026-12-05) until the deck
 * skills work outside this repository with the npm CLI: today they cite `npm run` scripts and
 * `lib/layouts/` paths, and lattice-decks points at files the plugin does not carry. The
 * portable-skills plan on #3832 (slice S6) turns this on; until then latticePlugin() is built and
 * tested but not published.
 */
export const LATTICE_PUBLISHED = false;

/**
 * Whether Laticent/cabina is published. Cabina is the command-center kit under its own name, in its own
 * repository, labeled "measured inside Lattice only" (owner, 2026-12-12, on #4013). Off until the owner
 * switches it on; before then, every claim in its README and its repository description must hold in
 * the generated kit (engineering/decisions/2026-12-09-agentic-process-kit.md §Publishing as Cabina).
 */
export const CABINA_PUBLISHED = false;
export const CABINA_MARKETPLACE = 'cabina';
export const CABINA_DESCRIPTION =
  'A complete agentic engineering process: spec, ship, verify with independent checkers and real evidence, hand off, coordinate many sessions, and improve the process itself.';
/**
 * The repository description; the README leads with it. Interim (owner, 2026-12-12, choice D3 on #4058):
 * the afk-window and "checked by code" claims come back once the cabina-core plan (K2, K5) makes them
 * true in the shipped core. The "measured inside Lattice only" label follows it in the README.
 */
export const CABINA_PITCH =
  'Run a fleet of AI coding sessions without babysitting them: one place to steer them, a separate checker grading every change, and no work lost when a session dies.';

/** plugins/cabina: the command-center kit, minus its own plugin manifest (rewritten here). */
export function cabinaPlugin(kit = requireKit('command-center-kit')) {
  const text = {};
  const copy = {};
  for (const f of listFiles(kit)) {
    if (f.startsWith('.claude-plugin/')) continue;
    copy[`plugins/cabina/${f}`] = path.join(kit, f);
  }
  text['plugins/cabina/.claude-plugin/plugin.json'] = json({
    name: 'cabina',
    description: CABINA_DESCRIPTION,
    author: OWNER,
    homepage: 'https://github.com/Laticent/cabina',
    license: 'Apache-2.0',
  });
  return { text, copy, entry: { name: 'cabina', source: './plugins/cabina', description: CABINA_DESCRIPTION } };
}

/** The cabina repository: a one-plugin marketplace, and a README that says where it was measured. */
export function cabinaRepo(kit) {
  const plugin = cabinaPlugin(kit);
  const text = { ...plugin.text };
  text['.claude-plugin/marketplace.json'] = json({
    name: CABINA_MARKETPLACE,
    owner: OWNER,
    metadata: { description: CABINA_DESCRIPTION },
    plugins: [plugin.entry],
  });
  text['README.md'] = [
    '# Cabina',
    '',
    CABINA_PITCH,
    '',
    '> **Measured inside Lattice only.** Every skill here was built on, and measured against, one',
    '> production codebase, [Laticent/lattice](https://github.com/Laticent/lattice), run almost entirely',
    '> by agents. It is written to work on any project; it has not yet been measured on another one.',
    '',
    '```text',
    `/plugin marketplace add Laticent/cabina`,
    `/plugin install cabina@${CABINA_MARKETPLACE}`,
    '```',
    '',
    'What it holds, the adoption levels and where to start: [`plugins/cabina/README.md`](./plugins/cabina/README.md).',
    '',
    'Apache-2.0: see [`plugins/cabina/LICENSE`](./plugins/cabina/LICENSE). Changes land in',
    '[Laticent/lattice](https://github.com/Laticent/lattice); this repository is published from there.',
    '',
  ].join('\n');
  return { text, copy: plugin.copy };
}

/** plugins/design: the design kit, minus its own marketplace manifest (the repo root has one). */
export function designPlugin() {
  const design = requireKit('design-kit');
  const text = {};
  const copy = {};
  for (const f of listFiles(design)) {
    if (f.startsWith('.claude-plugin/')) continue;
    copy[`plugins/design/${f}`] = path.join(design, f);
  }
  text['plugins/design/.claude-plugin/plugin.json'] = json({
    name: 'design',
    description: DESIGN_DESCRIPTION,
    // No `version`: Claude Code keys its plugin cache on it, so a fixed one would stop every later
    // publish from reaching an installed copy. Without it each commit is a new version.
    author: OWNER,
    homepage: HOMEPAGE,
    license: 'Apache-2.0',
  });
  return {
    text,
    copy,
    entry: { name: 'design', source: './plugins/design', description: DESIGN_DESCRIPTION },
    row: `| [\`design\`](./plugins/design) | ${cell(DESIGN_DESCRIPTION)} Ships a starter \`tokens.css\`. | Apache-2.0 |`,
  };
}

/** plugins/lattice: lattice-decks, then every deck skill. */
export function latticePlugin() {
  const agent = requireKit('agent-kit');
  const text = {};
  const copy = {};
  for (const f of listFiles(path.join(agent, 'plugin', 'skills'))) copy[`plugins/lattice/skills/${f}`] = path.join(agent, 'plugin', 'skills', f);
  const decks = deckSkills(agent);
  for (const s of decks) text[`plugins/lattice/skills/${s.name}/SKILL.md`] = s.text;
  for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS', 'NOTICE.md', 'THIRD-PARTY-LICENSES.txt']) {
    if (fs.existsSync(path.join(agent, f))) copy[`plugins/lattice/${f}`] = path.join(agent, f);
  }
  text['plugins/lattice/.claude-plugin/plugin.json'] = json({
    name: 'lattice',
    description: LATTICE_DESCRIPTION,
    author: OWNER,
    homepage: HOMEPAGE,
    license: 'AGPL-3.0-only',
  });
  const deckRows = [
    { name: 'lattice-decks', description: skillDescription(fs.readFileSync(path.join(agent, 'plugin/skills/lattice-decks/SKILL.md'), 'utf8')) },
    ...decks.map((s) => ({ name: s.name, description: skillDescription(s.text) })),
  ];
  text['plugins/lattice/README.md'] = [
    '# lattice',
    '',
    `${LATTICE_DESCRIPTION} ${deckRows.length} skills; Claude loads one only when its description matches the task.`,
    '',
    '```text',
    '/plugin marketplace add Laticent/skills',
    `/plugin install lattice@${MARKETPLACE}`,
    '```',
    '',
    '| Skill | Use when |',
    '|---|---|',
    ...deckRows.map((r) => `| \`${r.name}\` | ${cell(r.description)} |`),
    '',
    '## License',
    '',
    'AGPL-3.0-only, with the Lattice output exception: see `LICENSE`, `LICENSE-EXCEPTIONS` and `NOTICE.md`.',
    'Decks you write with these skills are yours.',
    '',
  ].join('\n');
  return {
    text,
    copy,
    entry: { name: 'lattice', source: './plugins/lattice', description: LATTICE_DESCRIPTION },
    row: `| [\`lattice\`](./plugins/lattice) | ${cell(LATTICE_DESCRIPTION)} | AGPL-3.0-only + output exception |`,
  };
}

/**
 * The skills repository as { path: contents } (text) plus { path: absolute source } (files copied
 * as bytes). Pure apart from reading dist/. `lattice` defaults to LATTICE_PUBLISHED.
 */
export function skillsRepo({ lattice = LATTICE_PUBLISHED } = {}) {
  const plugins = [designPlugin(), ...(lattice ? [latticePlugin()] : [])];
  const text = Object.assign({}, ...plugins.map((p) => p.text));
  const copy = Object.assign({}, ...plugins.map((p) => p.copy));
  text['.claude-plugin/marketplace.json'] = json({
    name: MARKETPLACE,
    owner: OWNER,
    metadata: { description: 'Claude Code plugins from Laticent.' },
    plugins: plugins.map((p) => p.entry),
  });
  text['README.md'] = [
    '# Laticent skills',
    '',
    'Claude Code plugins from Laticent. Add the marketplace once, then install a plugin:',
    '',
    '```text',
    '/plugin marketplace add Laticent/skills',
    ...plugins.map((p) => `/plugin install ${p.entry.name}@${MARKETPLACE}`),
    '```',
    '',
    '| Plugin | What it is | License |',
    '|---|---|---|',
    ...plugins.map((p) => p.row),
    '',
    'Each plugin folder carries its own license files. Changes land in',
    '[Laticent/lattice](https://github.com/Laticent/lattice); this repository is published from there.',
    '',
  ].join('\n');
  return { text, copy };
}

/** The kits repository: ai/, marp/ and ui/, as is, the ui kit's Pages site in docs/, a README and the VS Code fallback. */
export function kitsRepo() {
  const agent = requireKit('agent-kit');
  const marp = requireKit('marp-kit');
  const ui = requireKit('ui-kit');
  const text = {};
  const copy = {};
  for (const f of listFiles(agent)) copy[`ai/${f}`] = path.join(agent, f);
  for (const f of listFiles(marp)) copy[`marp/${f}`] = path.join(marp, f);
  for (const f of listFiles(path.join(ui, 'ui'))) copy[`ui/${f}`] = path.join(ui, 'ui', f);
  for (const f of listFiles(path.join(ui, 'site'))) copy[`docs/${f}`] = path.join(ui, 'site', f);
  // Opening the repository root in VS Code works too: a root .vscode that points into marp/.
  const vscode = path.join(ROOT, 'tools/kit-repos/kits-root/.vscode');
  for (const f of listFiles(vscode)) copy[`.vscode/${f}`] = path.join(vscode, f);
  text['README.md'] = [
    '# Laticent kits',
    '',
    'Copy-and-go kits for Lattice decks and apps. No install, no build: take the folder you need.',
    '',
    '| Folder | What it is |',
    '|---|---|',
    '| [`ai/`](./ai) | **Lattice for AI**: teach any model to write Lattice decks. Start at [`ai/README.md`](./ai/README.md), which routes you by where you are putting it (a Claude Project, a Custom GPT, a Gemini Gem, a coding agent, a local model, or one paste into a chat). |',
    '| [`marp/`](./marp) | **The Marp kit**: engine CSS, palettes, fonts, a `marp.config.cjs` and a sample deck, for VS Code or `marp-cli`. Open `marp/` as your workspace root. |',
    '| [`ui/`](./ui) | **The ui kit**: React components for application UI, built on Radix and Tailwind v4 and themed from your palette. Start at [`ui/SKILL.md`](./ui/SKILL.md); browse it at [laticent.github.io/kits](https://laticent.github.io/kits/). |',
    '',
    `Claude Code plugins live in [Laticent/skills](https://github.com/Laticent/skills)${CABINA_PUBLISHED ? ' and [Laticent/cabina](https://github.com/Laticent/cabina)' : ''}.`,
    '',
    'Each folder carries its own license files. Changes land in',
    '[Laticent/lattice](https://github.com/Laticent/lattice); this repository is published from there.',
    '',
  ].join('\n');
  return { text, copy };
}

/**
 * The ui kit's site runs each UI component live (tools/build-ui-kit-demos.mjs). The build skips the demos when the docs
 * site's packages are not installed, so a publish checks here that every demo is in the site, and refuses rather than
 * ship pages whose demos never load.
 */
export function requireDemos(ui) {
  const demos = fs.existsSync(DEMO_SRC) ? fs.readdirSync(DEMO_SRC).filter((f) => f.endsWith('.demo.tsx')).map((f) => f.slice(0, -'.demo.tsx'.length)) : [];
  const missing = demos.filter((n) => !fs.existsSync(path.join(ui, 'site/demos', `${n}.js`)) || !fs.existsSync(path.join(ui, 'site/demos', `${n}.css`)));
  if (missing.length) throw new Error(`dist/ui-kit/site has no live demo for ${missing.join(', ')}: install the docs site's packages (cd docs && npm ci), then \`npm run build\``);
}
const DEMO_SRC = path.join(ROOT, 'docs/src/components/ui-kit-demos');

function writeRepo(dir, { text, copy }) {
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, abs] of Object.entries(copy)) {
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(abs, to);
  }
  for (const [rel, body] of Object.entries(text)) {
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, body);
  }
  return Object.keys(text).length + Object.keys(copy).length;
}

function main() {
  // The publish only, not kitsRepo(): a unit run without the docs site's packages still assembles the kits.
  requireDemos(requireKit('ui-kit'));
  const skills = writeRepo(path.join(OUT, 'skills'), skillsRepo());
  const kits = writeRepo(path.join(OUT, 'kits'), kitsRepo());
  // The publish pushes each folder dist/kit-repos/ holds, so a held-back repository has no folder.
  const cabinaDir = path.join(OUT, 'cabina');
  fs.rmSync(cabinaDir, { recursive: true, force: true });
  const cabina = CABINA_PUBLISHED ? `, dist/kit-repos/cabina (${writeRepo(cabinaDir, cabinaRepo())} files)` : ' (cabina held back)';
  console.log(`[build-kit-repos] dist/kit-repos/skills (${skills} files), dist/kit-repos/kits (${kits} files)${cabina}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`[build-kit-repos] ${err.message}`);
    process.exit(1);
  }
}
