#!/usr/bin/env node
/**
 * The Laticent design kit — Lattice's design language as Claude Code skills.
 * engineering/decisions/2026-12-02-design-kit.md is the design model.
 *
 * Sources: `design/kit/src/<name>.md`. Each is a short, rule-dense skill with `name` and
 * `description` front matter, plus directives this tool resolves from the canonical docs and code,
 * so the numbers in a skill cannot drift from the engine:
 *
 *   <!-- kit:include <path>#<heading> -->   that heading's section, verbatim, heading line dropped
 *   <!-- kit:type-scale -->                 the 12 --fs-* roles, from lib/typography/scale.js
 *   <!-- kit:z-planes -->                   the --z-* planes, from lib/base/base.tokens.css
 *   <!-- kit:counterexamples --a --b -->    tokens the skill names as WRONG names; prints nothing
 *
 * Outputs:
 *
 *   design/kit/skills/<name>/SKILL.md   COMMITTED. The assembled Foundations and Review skills. The
 *                                       Studio chat reads these files (agent-library.ts), so the chat
 *                                       and the kit serve the same text.
 *   design/kit/index.json               COMMITTED. One row per skill: the Studio's read_guide topics.
 *   dist/design-kit/                    The plugin, published to dist-kits:design/ by
 *                                       .github/workflows/publish-kits.yml: .claude-plugin/,
 *                                       skills/ (Foundations, Review, and design/skills/ as lattice-*),
 *                                       tokens.css, LICENSE (Apache-2.0), NOTICE, README.md.
 *
 * It fails on an unresolved directive, a cited path that does not exist, a `--token` no
 * stylesheet defines, or a description over 200 characters (claude.ai's cap for a skill).
 *
 * Usage:
 *   node tools/build-design-kit.mjs           write all outputs
 *   node tools/build-design-kit.mjs --check   exit 1 if a committed output is stale (build:check)
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'design', 'kit', 'src');
const SKILLS_OUT = path.join(ROOT, 'design', 'kit', 'skills');
const INDEX_OUT = path.join(ROOT, 'design', 'kit', 'index.json');
const DIST = path.join(ROOT, 'dist', 'design-kit');
const DECK_SKILLS = path.join(ROOT, 'design', 'skills');
const STARTER_THEME = 'themes/indaco/indaco.css';
const LICENSE_SRC = 'docs/src/lib/ltt/LICENSE'; // the Apache-2.0 text every @laticent library ships
const LICENSE_ID = 'Apache-2.0';
// The Lattice deck skills keep the repository's license, as the agent kit ships them, until the
// owner decides whether "Apache for the kit" covers them too (decision note § License).
const DECK_LICENSE_ID = 'AGPL-3.0-only';
const DESCRIPTION_MAX = 200;

export const GROUPS = { design: 'Foundations', review: 'Review' };

/** Read repo text with a BOM stripped and CRLF folded, so `^---` and heading anchors hold. */
const lf = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const read = (rel) => lf(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

/** Split `---\nkey: value\n---\n` front matter from a body. Values may be double-quoted. */
export function parseFrontMatter(raw) {
  const text = lf(raw);
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return { meta, body: text.slice(m[0].length) };
}

/** The body of the section under `heading` in a Markdown file, until the next heading of the same or a higher level. */
export function sectionOf(text, heading, where) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^#{1,6} /.test(l) && l.replace(/^#+ /, '').trim() === heading);
  if (start < 0) throw new Error(`${where}: no heading "${heading}"`);
  const level = /^#+/.exec(lines[start])[0].length;
  let end = lines.length;
  let fence = null; // the opening marker (``` or ~~~, any length); only a like marker closes it
  for (let i = start + 1; i < lines.length; i++) {
    const f = /^(`{3,}|~{3,})/.exec(lines[i]);
    if (f && !fence) fence = f[1];
    else if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^(`+|~+)\s*$/.test(lines[i])) fence = null;
    const h = !fence && /^(#{1,6}) /.exec(lines[i]);
    if (h && h[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n').trim();
}

/** The 12 type roles as a table: ratio to body on the landscape scale, and px at a 16px body. */
export function typeScaleTable() {
  const { ROLES, SCALES } = require(path.join(ROOT, 'lib/typography/scale.js'));
  const scale = SCALES.landscape;
  const body = scale.body;
  const rows = [...ROLES].sort((a, b) => scale[b] - scale[a]).map((role) => {
    const ratio = scale[role] / body;
    return `| \`--fs-${role}\` | ${ratio.toFixed(2)} | ${(ratio * 16).toFixed(1)}px |`;
  });
  return ['| Role token | × body | At a 16px body |', '|---|---|---|', ...rows].join('\n');
}

/** The --z-* planes as a table, lowest first, each with the first clause of its comment. */
export function zPlanesTable() {
  const css = read('lib/base/base.tokens.css');
  const rows = [];
  for (const m of css.matchAll(/^\s*--z-([a-z-]+):\s*(-?\d+);\s*\/\*\s*([^\n]*)/gm)) {
    const closed = m[3].includes('*/');
    let what = m[3].replace(/\*\/.*$/, '').split(/[.:;(—]/)[0].trim();
    // A comment that runs onto the next line is cut at its last whole item, never mid-list.
    if (!closed && what === m[3].trim() && what.includes(',')) what = what.slice(0, what.lastIndexOf(',')).trim();
    rows.push({ name: m[1], z: Number(m[2]), what });
  }
  if (rows.length < 5) throw new Error('lib/base/base.tokens.css: fewer than 5 --z-* planes found');
  rows.sort((a, b) => a.z - b.z);
  return ['| Plane | z | What sits there |', '|---|---|---|', ...rows.map((r) => `| \`--z-${r.name}\` | ${r.z} | ${r.what} |`)].join('\n');
}

/** Every custom property any shipped stylesheet defines, plus the --fs-* roles the scale emits. */
function definedTokens(starterCss) {
  const { ROLES } = require(path.join(ROOT, 'lib/typography/scale.js'));
  const names = new Set(ROLES.map((r) => `--fs-${r}`));
  for (const css of [read('lib/base/base.tokens.css'), read(STARTER_THEME), starterCss]) {
    for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) names.add(m[1]);
  }
  return names;
}

/** Resolve one source's directives; return the assembled body. */
export function resolveDirectives(body, name) {
  return body.replace(/<!--\s*kit:([a-z-]+)(?:\s+([^>]*?))?\s*-->/g, (_, kind, arg) => {
    if (kind === 'type-scale') return typeScaleTable();
    if (kind === 'z-planes') return zPlanesTable();
    if (kind === 'counterexamples') return '';
    if (kind === 'include') {
      const [file, heading] = String(arg).split('#');
      if (!file || !heading) throw new Error(`${name}: kit:include needs <path>#<heading>`);
      return sectionOf(read(file), heading, `${name} → ${file}`);
    }
    throw new Error(`${name}: unknown directive kit:${kind}`);
  });
}

/** Fail on a cited path that does not exist or a token nothing defines. */
function validate(name, meta, body, tokens, counter) {
  const problems = [];
  if (meta.name !== name) problems.push(`front matter name "${meta.name}" ≠ file name "${name}"`);
  if (!meta.description) problems.push('no description');
  else if (meta.description.length > DESCRIPTION_MAX) problems.push(`description is ${meta.description.length} chars (max ${DESCRIPTION_MAX})`);
  if (!GROUPS[name.split('-')[0]]) problems.push(`name must start with ${Object.keys(GROUPS).join('- or ')}-`);
  for (const m of body.matchAll(/`([a-z][\w./-]*\.(?:md|js|mjs|css|json))`/g)) {
    if (m[1].includes('/') && !fs.existsSync(path.join(ROOT, m[1]))) problems.push(`cites missing file ${m[1]}`);
  }
  for (const m of body.matchAll(/`(--[a-z0-9-]+)`/g)) {
    const t = m[1];
    if (t.includes('-N-') || t.endsWith('-*') || counter.has(t)) continue; // a pattern (--cat-N-fill) or a named wrong example
    if (!tokens.has(t)) problems.push(`names undefined token ${t}`);
  }
  for (const m of body.matchAll(/`((?:design|review)-[a-z0-9-]+)`/g)) {
    if (!fs.existsSync(path.join(SRC_DIR, `${m[1]}.md`))) problems.push(`points to unknown skill ${m[1]}`);
  }
  if (problems.length) throw new Error(`design/kit/src/${name}.md:\n  ${problems.join('\n  ')}`);
}

function skillFile(meta, body, from, license = LICENSE_ID) {
  return [
    '---',
    `name: ${meta.name}`,
    `description: ${JSON.stringify(meta.description)}`,
    `license: ${license}`,
    '---',
    '',
    `<!-- Generated by tools/build-design-kit.mjs from ${from}. Edit that file, not this one. -->`,
    '',
    body.trim(),
    '',
  ].join('\n');
}

/**
 * The starter tokens.css: the role contract (surfaces, ink, accent, signals, categories) with the
 * starter palette's values, light and dark. Every var() it reads must be defined inside it.
 */
export function starterTokens() {
  const css = read(STARTER_THEME);
  const KEEP = /^--(brand-[a-z-]+|bg|bg-alt|surface-inverse|border|text-[a-z]+|muted-mark|accent|accent-soft|accent-soft-body|on-accent|on-accent-soft|pass|fail|warn|pass-bg|fail-bg|warn-bg|scheme-dark-[a-z-]+|cat-\d+-(?:fill|mark|ink)|cat-on-(?:fill|mark))$/;
  const decls = new Map();
  for (const m of css.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)) {
    if (KEEP.test(m[1]) && !decls.has(m[1])) decls.set(m[1], m[2].trim());
  }
  // Tokens the base derives for every palette (--on-accent-soft is --accent) fill the gaps, when
  // everything they read is already in the starter.
  for (const m of read('lib/base/base.tokens.css').matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)) {
    const refs = [...m[2].matchAll(/var\((--[a-z0-9-]+)/g)].map((r) => r[1]);
    if (KEEP.test(m[1]) && !decls.has(m[1]) && refs.every((r) => decls.has(r))) decls.set(m[1], m[2].trim());
  }
  const missing = [];
  for (const [, v] of decls) for (const r of v.matchAll(/var\((--[a-z0-9-]+)/g)) if (!decls.has(r[1])) missing.push(r[1]);
  if (missing.length) throw new Error(`${STARTER_THEME}: the starter reads tokens it does not carry: ${[...new Set(missing)].join(', ')}`);
  const body = [...decls].map(([k, v]) => `  ${k}: ${v};`).join('\n');
  return [
    '/* Laticent starter tokens — the role contract with the indaco palette, light and dark.',
    ` * Generated by tools/build-design-kit.mjs from ${STARTER_THEME}. Licensed ${LICENSE_ID}.`,
    ' * Components read only var(--role). Re-hue the --brand-* and --scheme-dark-* inputs,',
    ' * then re-check every text pair at 4.5:1 in both modes (skills/design-color). */',
    '',
    ':root {',
    '  color-scheme: light dark; /* follow the OS; pin with `light` or `dark` */',
    body,
    '}',
    '',
  ].join('\n');
}

/** Assemble every Foundations and Review skill. Pure apart from reading the repo. */
export function assembleKit() {
  const starter = starterTokens();
  const tokens = definedTokens(starter);
  const skills = fs
    .readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const name = f.slice(0, -3);
      const { meta, body } = parseFrontMatter(lf(fs.readFileSync(path.join(SRC_DIR, f), 'utf8')));
      const counter = new Set([...body.matchAll(/<!--\s*kit:counterexamples\s+([^>]*?)\s*-->/g)].flatMap((m) => m[1].split(/\s+/)));
      const assembled = resolveDirectives(body, name).replace(/\n{3,}/g, '\n\n');
      validate(name, meta, assembled, tokens, counter);
      return { name, group: GROUPS[name.split('-')[0]], description: meta.description, text: skillFile(meta, assembled, `design/kit/src/${f}`) };
    });
  return { skills, starter };
}

/** The Lattice deck skills, as lattice-<name>, labeled Lattice-only. */
function deckSkills() {
  return fs
    .readdirSync(DECK_SKILLS)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .sort()
    .map((f) => {
      const { meta, body } = parseFrontMatter(lf(fs.readFileSync(path.join(DECK_SKILLS, f), 'utf8')));
      const name = `lattice-${meta.name}`;
      // "Lattice decks only." labels the group; it is dropped when the 200-character cap needs the room.
      const labeled = `Lattice decks only. ${meta.description}`;
      const description = labeled.length <= DESCRIPTION_MAX ? labeled : meta.description;
      if (description.length > DESCRIPTION_MAX) throw new Error(`design/skills/${f}: description is ${description.length} chars (max ${DESCRIPTION_MAX})`);
      return { name, group: 'Lattice', description, text: skillFile({ name, description }, body, `design/skills/${f}`, DECK_LICENSE_ID) };
    });
}

function indexJson(skills) {
  const rows = skills.map(({ name, group, description }) => ({ name, group, file: `design/kit/skills/${name}/SKILL.md`, description }));
  return `${JSON.stringify({ $generated: 'tools/build-design-kit.mjs: edit design/kit/src/, not this file', skills: rows }, null, 2)}\n`;
}

function notice() {
  return [
    'Laticent design kit',
    'Copyright 2026 Sharmarke Aden, doing business as Laticent.',
    '',
    `Licensed under the Apache License, Version 2.0. The full text ships in this`,
    'kit as LICENSE.',
    '',
    'Lattice and Laticent are trademarks of Sharmarke Aden; this license grants no',
    'trademark rights (see TRADEMARKS.md in the Lattice repository).',
    '',
  ].join('\n');
}

function readme(kit, deck) {
  const row = (s) => `| \`${s.name}\` | ${s.description.replace(/\|/g, '\\|')} |`;
  const table = (list) => ['| Skill | Use when |', '|---|---|', ...list.map(row)].join('\n');
  return [
    '# Laticent design kit',
    '',
    "Lattice's design language as Claude Code skills: the taste, the token system, type, color,",
    'space and voice that make a Lattice deck look boardroom-ready, written for any web app; the',
    'review loops that hold a surface to that bar; and the Lattice deck skills themselves.',
    '',
    'Each skill is a `SKILL.md` an agent loads only when its description matches the task, so the',
    'kit costs about 100 tokens a skill until one is used.',
    '',
    '## Install',
    '',
    'Copy the skills you want into `~/.claude/skills/` (everywhere) or `.claude/skills/` (one project):',
    '',
    '```sh',
    'cp -r skills/* ~/.claude/skills/',
    '```',
    '',
    'Copy `tokens.css` into your app as the start of its theme.',
    '',
    '`.claude-plugin/` holds the manifest pair for installing the kit as a marketplace plugin. These',
    'files publish to the `dist-kits` branch under `design/`, not to a repository root, so the copy',
    'above is the route that works today.',
    '',
    '## Foundations: portable to any web app',
    '',
    table(kit.filter((s) => s.group === 'Foundations')),
    '',
    '## Review loops',
    '',
    table(kit.filter((s) => s.group === 'Review')),
    '',
    '## Lattice decks only',
    '',
    'These teach the Lattice slide engine. They name Lattice files and syntax, and keep the Lattice',
    "repository's license (AGPL-3.0-only, with the Lattice Output Exception), as the agent kit ships them.",
    '',
    table(deck),
    '',
    '## License',
    '',
    `The Foundations and Review skills and \`tokens.css\`: ${LICENSE_ID} (\`LICENSE\`, \`NOTICE\`). The \`lattice-*\``,
    'skills: AGPL-3.0-only, as above. Generated from the Lattice repository by',
    '`tools/build-design-kit.mjs`; edit the sources there, not these files.',
    '',
  ].join('\n');
}

function pluginManifests() {
  const description = "Lattice's design language for any web app: taste, role-based tokens, type, color, space, voice, and the review loops that hold a screen to 10/10.";
  const manifest = { name: 'laticent-design', description, version: '1.0.0', author: { name: 'Laticent' }, homepage: 'https://lattice.style', license: LICENSE_ID };
  const marketplace = { name: 'laticent-design', owner: { name: 'Laticent' }, plugins: [{ name: 'laticent-design', source: './', description }] };
  return { manifest, marketplace };
}

function writeFile(abs, body) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** The committed outputs, as { absolutePath: contents }. */
export function committedOutputs(kit) {
  const out = { [INDEX_OUT]: indexJson(kit.skills) };
  for (const s of kit.skills) out[path.join(SKILLS_OUT, s.name, 'SKILL.md')] = s.text;
  return out;
}

function main(argv) {
  const check = argv.includes('--check');
  const kit = assembleKit();
  const committed = committedOutputs(kit);

  // A skill dropped from src/ must not linger in design/kit/skills/.
  const expected = new Set(kit.skills.map((s) => s.name));
  const stray = fs.existsSync(SKILLS_OUT) ? fs.readdirSync(SKILLS_OUT).filter((d) => !expected.has(d)) : [];

  if (check) {
    const stale = Object.entries(committed).filter(([abs, body]) => !fs.existsSync(abs) || fs.readFileSync(abs, 'utf8') !== body);
    if (stale.length || stray.length) {
      for (const [abs] of stale) console.error(`  ✗ stale: ${path.relative(ROOT, abs)}`);
      for (const d of stray) console.error(`  ✗ stray: design/kit/skills/${d}/ has no source in design/kit/src/`);
      console.error('design kit is stale. Run `node tools/build-design-kit.mjs` and commit.');
      process.exit(1);
    }
    console.log(`[build-design-kit] ${kit.skills.length} skills current.`);
    return;
  }

  for (const d of stray) fs.rmSync(path.join(SKILLS_OUT, d), { recursive: true, force: true });
  for (const [abs, body] of Object.entries(committed)) writeFile(abs, body);

  const deck = deckSkills();
  const { manifest, marketplace } = pluginManifests();
  fs.rmSync(DIST, { recursive: true, force: true });
  for (const s of [...kit.skills, ...deck]) writeFile(path.join(DIST, 'skills', s.name, 'SKILL.md'), s.text);
  writeFile(path.join(DIST, '.claude-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFile(path.join(DIST, '.claude-plugin', 'marketplace.json'), `${JSON.stringify(marketplace, null, 2)}\n`);
  writeFile(path.join(DIST, 'tokens.css'), kit.starter);
  writeFile(path.join(DIST, 'LICENSE'), read(LICENSE_SRC));
  writeFile(path.join(DIST, 'NOTICE'), notice());
  writeFile(path.join(DIST, 'README.md'), readme(kit.skills, deck));
  console.log(`[build-design-kit] ${kit.skills.length} design + ${deck.length} Lattice skills → dist/design-kit/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`[build-design-kit] ${err.message}`);
    process.exit(1);
  }
}
