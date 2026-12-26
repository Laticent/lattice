#!/usr/bin/env node
/**
 * The command-center kit: Feybon's agentic engineering process as a project-agnostic Claude Code
 * plugin, Cabina (`cabina@cabina`). engineering/decisions/2026-12-09-agentic-process-kit.md is the
 * design and the audit behind it. Inside Feybon the role keeps its name, command center.
 *
 * Source: `engineering/kit/`, laid out as the plugin itself:
 *
 *   kit.json                  the manifest: the plugin description, and every skill and agent with
 *                             its layer and adoption level (L0 solo, L1 team, L2 fleet, all)
 *   README.md                 the plugin README; `<!-- kit:skills -->` and `<!-- kit:agents -->`
 *                             become the tables, built from kit.json and each file's front matter
 *   skills/<name>/SKILL.md    one skill, plus any reference files beside it
 *   agents/<name>.md          one subagent
 *   scripts/, templates/      copied as they are
 *
 * The kit must work on ANY project, so the build refuses a file that leaks this repository: its name,
 * its rule numbers, its paths or its scripts (LEAKS below). It also fails on a skill or agent that
 * kit.json does not list (or the reverse), a name that does not match its folder, a description over
 * 200 characters or on more than one line, a SKILL.md over SKILL_TOKENS tokens, any other Markdown
 * file over REFERENCE_TOKENS, a relative link that leaves the plugin or resolves to nothing, and an
 * agent `model` outside MODELS.
 *
 * Output: dist/command-center-kit/ (uncommitted), which tools/build-kit-repos.mjs publishes as
 * plugins/cabina in its own repository, Laticent/cabina, once CABINA_PUBLISHED is on.
 *
 * Usage:
 *   node tools/build-command-center-kit.mjs           validate, then write dist/command-center-kit/
 *   node tools/build-command-center-kit.mjs --check   validate only (build:check)
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { mdCell } = require('./skill-index.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'engineering', 'kit');
const DIST = path.join(ROOT, 'dist', 'command-center-kit');
const LICENSE_SRC = 'docs/src/lib/battuta/LICENSE'; // the Apache-2.0 text the design kit ships too
export const LICENSE_ID = 'Apache-2.0';
export const PLUGIN = 'cabina';
/** The name a person reads: the README heading and the NOTICE. */
export const DISPLAY_NAME = 'Cabina';

export const DESCRIPTION_MAX = 200;
export const SKILL_TOKENS = 3000;
export const REFERENCE_TOKENS = 6000;
export const LEVELS = ['L0', 'L1', 'L2', 'all'];
export const LAYERS = ['Foundation', 'Work loop', 'Verification', 'Coordination', 'Improvement'];
export const MODELS = ['inherit', 'opus', 'sonnet', 'haiku'];

/**
 * Text that ties a file to this repository. Each entry: a pattern and the reason it cannot ship.
 * A generic skill says "the project's rules file", never this repo's path or rule number.
 */
export const LEAKS = [
  [/l[a]tti(?:ce|cent)|feybon|laticent/i, 'names this repository, its product or its owner'],
  [/\bmarp\b/i, 'names this repository\'s engine'],
  [/HARD RULE/i, 'cites this repository\'s rule registry; state the principle instead'],
  [/(^|[\s(`])#\d{1,4}\b/, 'cites a numbered rule or PR from this repository; use #N or state the principle'],
  [/\bengineering\//, 'points at this repository\'s docs folder'],
  [/\b(lib|tools|palettes|followups\.d)\/[\w.-]/, 'points at a path in this repository'],
  [/npm run (card|evidence|baton|queue:precheck|done-check|build:check|lint:deck)/, 'calls a script only this repository has'],
  [/FEYBON_|OPEN_ROUTER/, 'names an environment variable of this repository'],
  // Not `.claude/`: it is Claude Code's own folder for agents and skills, so a generic skill may name it.
  [/\b(design|examples|exemplars)\/[\w.-]/, 'points at a path in this repository'],
  [/Claude-Session|Relay-Actor|npm run relay/, 'names this repository\'s commit trailers or scripts'],
  [/\bboardroom\b|\b(slides?|decks?|palettes?|galler(y|ies))\b|\bstudio\b/i, 'uses this repository\'s product vocabulary as if it were general'],
];

/**
 * The sources are committed with LF endings, so the build reads them as they are. A carriage return
 * or a BOM is refused, loudly, rather than folded here: a second fold outside the repository's one
 * sanctioned boundary is what its line-ending gate exists to stop.
 */
function lf(text, file = 'a kit file') {
  if (text.charCodeAt(0) === 0xfeff) throw new Error(`${file}: starts with a byte-order mark; save it without one`);
  if (text.includes('\r')) throw new Error(`${file}: has CRLF or CR line endings; save it with LF`);
  return text;
}

/** `---` front matter as flat key: value pairs, plus the body after it. */
export function parseFrontMatter(text, file = 'file') {
  // assembleKit rejects a CR or a BOM in every kit file by name (lf, below); this fold serves
  // parseFrontMatter's other callers, so `^---` anchors whatever they pass.
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error(`${file}: no front matter`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    if (/^\s/.test(line) && line.trim()) throw new Error(`${file}: front matter must be flat, one line per key (${line.trim()})`);
    const kv = line.match(/^([a-z][\w-]*):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return { meta, body: src.slice(m[0].length) };
}

let encode;
/** Tokens in a text, by the o200k encoding the repository's other budgets use. */
export function countTokens(text) {
  encode ??= require('gpt-tokenizer/encoding/o200k_base').encode;
  return encode(text).length;
}

/** The plugin's own install coordinates: the one place the owner's name may appear. */
export const ALLOWED = [/Laticent\/cabina/g];

/** Every leak in a text, as "line N: reason (match)". Fenced and inline code count: they ship too. */
export function findLeaks(text) {
  const out = [];
  text
    .split('\n')
    .forEach((raw, i) => {
      const line = ALLOWED.reduce((l, re) => l.replace(re, ''), raw);
      for (const [re, why] of LEAKS) {
        const m = line.match(re);
        if (m) out.push(`line ${i + 1}: ${why} (${m[0].trim()})`);
      }
    });
  return out;
}

/** Relative Markdown links that leave `root` or resolve to nothing. */
export function badLinks(text, fileAbs, root) {
  const out = [];
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (!target || /^[a-z]+:/i.test(target)) continue;
    const abs = path.resolve(path.dirname(fileAbs), target);
    if (!abs.startsWith(root + path.sep) && abs !== root) out.push(`${m[1]} leaves the plugin`);
    else if (!fs.existsSync(abs)) out.push(`${m[1]} does not exist`);
  }
  return out;
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else out.push(abs);
    }
  };
  walk(dir);
  return out.sort();
}

function checkDescription(meta, file, errors) {
  const d = meta.description ?? '';
  if (!d) errors.push(`${file}: no description`);
  else if (/^[>|]/.test(d)) errors.push(`${file}: description must be one line, not a YAML block`);
  else if (d.length > DESCRIPTION_MAX) errors.push(`${file}: description is ${d.length} characters (max ${DESCRIPTION_MAX})`);
}

/**
 * Files the kit ships as byte copies of the approval core, so the plugin needs nothing outside itself
 * and its card is the one format every reader here parses: [kit path, source path from the repo root].
 * The build writes each copy; `--check` refuses a stale one.
 */
export const SHARED = [
  ['scripts/card-read.mjs', 'tools/cabina/core/card-read.mjs'],
  ['scripts/card-format.mjs', 'tools/cabina/core/card-format.mjs'],
];

/**
 * Every SHARED copy under `src` that differs from its source, as an error line. The real kit must hold
 * every copy; a fixture kit elsewhere is checked only for the copies it holds.
 */
export function staleShared(src = SRC) {
  return SHARED.filter(([kit, from]) => {
    const abs = path.join(src, kit);
    if (!fs.existsSync(abs)) return src === SRC;
    return fs.readFileSync(abs, 'utf8') !== fs.readFileSync(path.join(ROOT, from), 'utf8');
  }).map(([kit, from]) => `${kit}: stale copy of ${from}; run node tools/build-command-center-kit.mjs`);
}

/**
 * Read and validate the kit at `src`. Returns { manifest, skills, agents, files, errors }; the caller
 * decides what an error costs. Pure apart from reading `src`.
 */
export function assembleKit(src = SRC) {
  const errors = staleShared(src);
  const rel = (abs) => path.relative(src, abs).split(path.sep).join('/');
  const manifestPath = path.join(src, 'kit.json');
  if (!fs.existsSync(manifestPath)) return { errors: ['kit.json is missing'], skills: [], agents: [], files: [] };
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.description || manifest.description.length > DESCRIPTION_MAX) errors.push(`kit.json: plugin description missing or over ${DESCRIPTION_MAX} characters`);

  const listed = (kind) => new Map((manifest[kind] ?? []).map((e) => [e.name, e]));
  const skillEntries = listed('skills');
  const agentEntries = listed('agents');
  for (const [name, e] of skillEntries) {
    if (!LAYERS.includes(e.layer)) errors.push(`kit.json: skill ${name} has layer "${e.layer}" (one of ${LAYERS.join(', ')})`);
    if (!LEVELS.includes(e.level)) errors.push(`kit.json: skill ${name} has level "${e.level}" (one of ${LEVELS.join(', ')})`);
  }

  const skillsDir = path.join(src, 'skills');
  const skillDirs = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
  const skills = [];
  for (const name of skillDirs) {
    const file = `skills/${name}/SKILL.md`;
    if (!skillEntries.has(name)) errors.push(`${file}: not listed in kit.json`);
    const abs = path.join(skillsDir, name, 'SKILL.md');
    if (!fs.existsSync(abs)) {
      errors.push(`skills/${name}/: no SKILL.md`);
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    let meta;
    try {
      ({ meta } = parseFrontMatter(text, file));
    } catch (err) {
      errors.push(err.message);
      continue;
    }
    if (meta.name !== name) errors.push(`${file}: name "${meta.name}" does not match its folder`);
    if (meta.license !== LICENSE_ID) errors.push(`${file}: license must be ${LICENSE_ID}`);
    checkDescription(meta, file, errors);
    const tokens = countTokens(text);
    if (tokens > SKILL_TOKENS) errors.push(`${file}: ${tokens} tokens (budget ${SKILL_TOKENS}); move detail to a reference file beside it`);
    skills.push({ name, description: meta.description, tokens, ...skillEntries.get(name) });
  }
  for (const name of skillEntries.keys()) if (!skillDirs.includes(name)) errors.push(`kit.json: skill ${name} has no skills/${name}/SKILL.md`);

  const agentsDir = path.join(src, 'agents');
  const agentFiles = fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).sort() : [];
  const agents = [];
  for (const f of agentFiles) {
    const name = f.replace(/\.md$/, '');
    const file = `agents/${f}`;
    if (!agentEntries.has(name)) errors.push(`${file}: not listed in kit.json`);
    let meta;
    try {
      ({ meta } = parseFrontMatter(fs.readFileSync(path.join(agentsDir, f), 'utf8'), file));
    } catch (err) {
      errors.push(err.message);
      continue;
    }
    if (meta.name !== name) errors.push(`${file}: name "${meta.name}" does not match its file`);
    checkDescription(meta, file, errors);
    if (!meta.tools) errors.push(`${file}: no tools line`);
    if (!MODELS.includes(meta.model)) errors.push(`${file}: model "${meta.model}" (one of ${MODELS.join(', ')})`);
    agents.push({ name, description: meta.description, ...agentEntries.get(name) });
  }
  for (const name of agentEntries.keys()) if (!agentFiles.includes(`${name}.md`)) errors.push(`kit.json: agent ${name} has no agents/${name}.md`);

  const files = listFiles(src).filter((abs) => rel(abs) !== 'kit.json');
  for (const abs of files) {
    const r = rel(abs);
    if (!/\.(md|mjs|js|json|ya?ml|txt|sh)$/.test(r)) continue;
    let text;
    try {
      text = lf(fs.readFileSync(abs, 'utf8'), r);
    } catch (err) {
      errors.push(err.message);
      continue;
    }
    for (const leak of findLeaks(text)) errors.push(`${r}: ${leak}`);
    if (!r.endsWith('.md')) continue;
    for (const link of badLinks(text, abs, src)) errors.push(`${r}: link ${link}`);
    if (!/(^|\/)SKILL\.md$/.test(r) && !r.startsWith('agents/') && r !== 'README.md') {
      const tokens = countTokens(text);
      if (tokens > REFERENCE_TOKENS) errors.push(`${r}: ${tokens} tokens (budget ${REFERENCE_TOKENS}); split it`);
    }
  }
  return { manifest, skills, agents, files, errors };
}

/** The plugin README: the source README with its two table directives resolved. */
export function readme(kit, src = SRC) {
  const text = lf(fs.readFileSync(path.join(src, 'README.md'), 'utf8'), 'README.md');
  const skillsTable = LAYERS.flatMap((layer) => {
    const rows = kit.skills.filter((s) => s.layer === layer);
    if (!rows.length) return [];
    return [`### ${layer}`, '', '| Skill | Level | Use when |', '|---|---|---|', ...rows.map((s) => `| \`${s.name}\` | ${s.level} | ${mdCell(s.description)} |`), ''];
  });
  const agentsTable = ['| Agent | Use it to |', '|---|---|', ...kit.agents.map((a) => `| \`${a.name}\` | ${mdCell(a.description)} |`)];
  const out = text.replace('<!-- kit:skills -->', skillsTable.join('\n').trimEnd()).replace('<!-- kit:agents -->', agentsTable.join('\n'));
  if (/<!-- kit:/.test(out)) throw new Error('README.md: an unresolved <!-- kit: --> directive');
  return out;
}

function writeFile(abs, body) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/**
 * Source paths that never ship. evals/scratch holds the from-scratch proof's hidden acceptance test:
 * published, any later run with the plugin installed could read the answer key.
 */
export const UNPUBLISHED = [/^evals\/scratch\//];

/** Write the plugin for `kit` into `out` (replaced whole), minus UNPUBLISHED. */
export function writeDist(kit, out = DIST) {
  fs.rmSync(out, { recursive: true, force: true });
  for (const abs of kit.files) {
    const r = path.relative(SRC, abs).split(path.sep).join('/');
    if (r === 'README.md' || UNPUBLISHED.some((re) => re.test(r))) continue;
    writeFile(path.join(out, r), fs.readFileSync(abs));
  }
  writeFile(path.join(out, 'README.md'), readme(kit));
  writeFile(path.join(out, 'LICENSE'), fs.readFileSync(path.join(ROOT, LICENSE_SRC), 'utf8'));
  writeFile(path.join(out, 'NOTICE'), `${DISPLAY_NAME}\nCopyright 2026 Laticent.\n\nLicensed under the Apache License, Version 2.0: see LICENSE.\n`);
  const manifest = { name: PLUGIN, description: kit.manifest.description, author: { name: 'Laticent' }, homepage: 'https://lattice.style', license: LICENSE_ID };
  writeFile(path.join(out, '.claude-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function main(argv) {
  if (!argv.includes('--check')) for (const [kit, from] of SHARED) writeFile(path.join(SRC, kit), fs.readFileSync(path.join(ROOT, from)));
  const kit = assembleKit();
  if (kit.errors.length) {
    for (const e of kit.errors) console.error(`  ✗ engineering/kit/${e}`);
    throw new Error(`${kit.errors.length} problem(s) in the command-center kit`);
  }
  const summary = `${kit.skills.length} skills, ${kit.agents.length} agents`;
  if (argv.includes('--check')) {
    console.log(`[build-command-center-kit] ${summary} valid.`);
    return;
  }
  writeDist(kit);
  console.log(`[build-command-center-kit] ${summary} → dist/command-center-kit/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`[build-command-center-kit] ${err.message}`);
    process.exit(1);
  }
}
