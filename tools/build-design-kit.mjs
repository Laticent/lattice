#!/usr/bin/env node
/**
 * The Laticent design kit — Lattice's design language as Claude Code skills.
 * engineering/decisions/2026-12-02-design-kit.md is the design model.
 *
 * Sources: `design/kit/src/<name>.md`, plus an optional `design/kit/src/<name>/` folder of files the
 * skill bundles (review-screen's `scripts/`), copied verbatim beside the skill in dist/design-kit/.
 * Each skill is short and rule-dense, with `name` and
 * `description` front matter, plus directives this tool resolves from the canonical docs and code,
 * so the numbers in a skill cannot drift from the engine:
 *
 *   <!-- kit:include <path>#<heading> -->   that heading's section, verbatim, heading line dropped
 *   <!-- kit:type-ratios -->                the 12 roles × body on wide, square and narrow frames,
 *                                           from lib/typography/scale.js
 *   <!-- kit:web-type -->                   the web translation: rem + clamp() per role, generated
 *                                           from the same scale (narrow → min, wide → max)
 *   <!-- kit:web-space -->                  the --sp-* scale in rem, from lib/base/base.tokens.css
 *   <!-- kit:web-z -->                      the web z-index planes (WEB_Z_PLANES below), each with
 *                                           the medium-neutral plane it implements (design-space)
 *   <!-- kit:web-radius -->                 the --radius-* scale in rem, from lib/base/base.tokens.css
 *   <!-- kit:counterexamples --a --b -->    tokens the skill names as WRONG names; prints nothing
 *   <!-- kit:flags --a --b -->              command-line flags the skill names, not tokens; prints nothing
 *
 * Outputs:
 *
 *   design/kit/skills/<name>/SKILL.md   COMMITTED. The assembled skills: the medium-neutral core
 *                                       (design-*), the review loops (review-*) and the web adapter
 *                                       (web-*). The Studio chat reads the core and review files
 *                                       (agent-library.ts), so the chat and the kit serve the same text.
 *   design/kit/index.json               COMMITTED. One row per skill; `studio` marks the chat's topics.
 *   dist/design-kit/                    The plugin, published to Laticent/skills by
 *                                       .github/workflows/publish-kits.yml: .claude-plugin/, skills/,
 *                                       tokens.css (the web starter), LICENSE (Apache-2.0), NOTICE,
 *                                       README.md. Lattice's deck skills are NOT here: they are the
 *                                       slides adapter and ship in the agent kit (Laticent/kits ai/).
 *
 * It fails on an unresolved directive, a cited path that does not exist, a `--token` no
 * stylesheet defines, a description over 200 characters (claude.ai's cap for a skill), or a web
 * skill that names a repo file anywhere but its `Sources:` line.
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
// A table cell, backslashes escaped before pipes (the one escape every generated index shares).
const { mdCell } = require('./skill-index.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'design', 'kit', 'src');
const SKILLS_OUT = path.join(ROOT, 'design', 'kit', 'skills');
const INDEX_OUT = path.join(ROOT, 'design', 'kit', 'index.json');
const DIST = path.join(ROOT, 'dist', 'design-kit');
const STARTER_THEME = 'palettes/indaco/indaco.css';
const LICENSE_SRC = 'docs/src/lib/battuta/LICENSE'; // the Apache-2.0 text every @laticent library ships
const LICENSE_ID = 'Apache-2.0';
const DESCRIPTION_MAX = 200;

export const GROUPS = { design: 'Core', review: 'Review', web: 'Web' };

// The web translation's frame bounds: the narrow scale holds at a 360px phone, the wide scale at
// 1280px (Lattice's HD reference width), and clamp() interpolates between them.
export const WEB_NARROW_PX = 360;
export const WEB_WIDE_PX = 1280;
// The web reading floor: no role below 12px at the user's default size (design-type).
const WEB_MIN_REM = 0.75;
// Roles whose narrow and wide ratios differ by less than this stay one fixed rem size.
const FLUID_EPSILON = 0.05;

// Web z-index planes, lowest first. A convention, not a Lattice number: gaps of 100 so a new plane
// fits between two without renumbering.
// The fourth column is the design-space plane each web plane implements.
export const WEB_Z_PLANES = [
  ['below', -1, 'decoration behind content: backgrounds, watermarks', 'Below'],
  ['content', 0, 'the page itself', 'Content'],
  ['raised', 100, 'sticky headers, floating action buttons', 'Chrome'],
  ['dropdown', 200, 'menus, popovers, autocomplete', 'Transient'],
  ['overlay', 300, 'the scrim behind a dialog', 'Transient'],
  ['dialog', 400, 'dialogs and sheets', 'Transient'],
  ['toast', 500, 'toasts and alerts', 'Alerts'],
  ['tooltip', 600, 'tooltips, always on top', 'Marks'],
];

// The card shadow: design/design-principles.md §1.8 allows blur 8-16px at opacity 0.03-0.06. Blur
// 12px (the middle) at 0.05, in the light ink's hue; on a dark canvas it reads as nothing, which is
// the intent.
export const WEB_SHADOW_CARD = '0 2px 12px rgb(10 22 40 / 0.05)';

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

const r3 = (n) => Math.round(n * 1000) / 1000;

function scaleModule() {
  return require(path.join(ROOT, 'lib/typography/scale.js'));
}

/** Each role as a multiple of body, on the wide (landscape), square and narrow (portrait) frames. */
export function typeRatios() {
  const { ROLES, SCALES } = scaleModule();
  const ratio = (frame, role) => SCALES[frame][role] / SCALES[frame].body;
  return [...ROLES]
    .map((role) => ({ role, wide: ratio('landscape', role), square: ratio('square', role), narrow: ratio('portrait', role) }))
    .sort((a, b) => b.wide - a.wide);
}

export function typeRatiosTable() {
  const rows = typeRatios().map((r) => `| ${r.role} | ${r.wide.toFixed(2)} | ${r.square.toFixed(2)} | ${r.narrow.toFixed(2)} |`);
  return ['| Role | Wide frame | Square frame | Narrow frame |', '|---|---|---|---|', ...rows].join('\n');
}

/**
 * The web translation of the type scale. Body is pinned at 1rem: the user's own default size.
 * Every other role's min is its narrow ratio and its max its wide ratio (both floored at 0.75rem);
 * clamp() interpolates linearly from WEB_NARROW_PX to WEB_WIDE_PX with a rem term in the preferred
 * value, so browser zoom and the user's text-size setting still scale it.
 */
export function webType() {
  return typeRatios().map(({ role, wide, narrow }) => {
    const max = r3(Math.max(WEB_MIN_REM, role === 'body' || role === 'h5' ? 1 : wide));
    const min = r3(Math.max(WEB_MIN_REM, role === 'body' || role === 'h5' ? 1 : Math.min(narrow, wide)));
    if (max - min < FLUID_EPSILON) return { role, min: max, max, css: `${max}rem` };
    const slope = ((max - min) * 16) / (WEB_WIDE_PX - WEB_NARROW_PX); // px per px of viewport
    const vw = r3(slope * 100);
    const base = r3((min * 16 - slope * WEB_NARROW_PX) / 16);
    return { role, min, max, css: `clamp(${min}rem, ${base}rem + ${vw}vw, ${max}rem)` };
  });
}

export function webTypeTable() {
  const rows = webType().map((r) => `| \`--fs-${r.role}\` | ${r.min}rem | ${r.max}rem | \`${r.css}\` |`);
  return [`| Token | At ${WEB_NARROW_PX}px | At ${WEB_WIDE_PX}px+ | CSS |`, '|---|---|---|---|', ...rows].join('\n');
}

/** The --sp-* scale in rem: Lattice's coefficients at its 1280px reference (1cqi = 12.8px), over 16px. */
export function webSpace() {
  const css = read('lib/base/base.tokens.css');
  const rows = [];
  for (const m of css.matchAll(/^\s*--sp-([0-9a-z]+):\s*calc\(\s*([\d.]+)\s*\*/gm)) rows.push({ name: m[1], rem: r3((Number(m[2]) * 12.8) / 16) });
  if (rows.length < 6) throw new Error('lib/base/base.tokens.css: fewer than 6 --sp-* steps found');
  return rows.sort((a, b) => a.rem - b.rem);
}

export function webSpaceTable() {
  return ['| Token | rem | At 16px |', '|---|---|---|', ...webSpace().map((r) => `| \`--sp-${r.name}\` | ${r.rem}rem | ${r3(r.rem * 16)}px |`)].join('\n');
}

export function webZTable() {
  return ['| Token | z-index | Plane (`design-space`) | What sits there |', '|---|---|---|---|', ...WEB_Z_PLANES.map(([n, z, w, plane]) => `| \`--z-${n}\` | ${z} | ${plane} | ${w} |`)].join('\n');
}

/** The --radius-* scale in rem: Lattice's cqi coefficients at its 1280px reference, over 16px, plus the pill. */
export function webRadius() {
  const css = read('lib/base/base.tokens.css');
  const rows = [];
  for (const m of css.matchAll(/--radius-(sm|md|lg):\s*([\d.]+)cqi/g)) rows.push({ name: m[1], rem: r3((Number(m[2]) * 12.8) / 16) });
  if (rows.length !== 3) throw new Error('lib/base/base.tokens.css: expected --radius-sm, --radius-md and --radius-lg in cqi');
  return rows;
}

export function webRadiusTable() {
  return [
    '| Token | rem | At 16px |',
    '|---|---|---|',
    ...webRadius().map((r) => `| \`--radius-${r.name}\` | ${r.rem}rem | ${r3(r.rem * 16)}px |`),
    '| `--radius-full` | 999px | a pill |',
  ].join('\n');
}

/** Every custom property any shipped stylesheet defines, plus the --fs-* roles the scale emits. */
function definedTokens(starterCss) {
  const { ROLES } = require(path.join(ROOT, 'lib/typography/scale.js'));
  const names = new Set(ROLES.map((r) => `--fs-${r}`));
  for (const css of [read('lib/base/base.tokens.css'), read(STARTER_THEME), starterCss]) {
    for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) names.add(m[1]);
  }
  // From the UI kit's stylesheet, only the motion tokens web-motion names: its shadcn and Tailwind
  // names are not roles, and no skill may cite them.
  for (const m of read('docs/src/components/ui/tokens.css').matchAll(/(--(?:ease|dur)-[a-z0-9-]+)\s*:/g)) names.add(m[1]);
  return names;
}

/** Resolve one source's directives; return the assembled body. */
export function resolveDirectives(body, name) {
  return body.replace(/<!--\s*kit:([a-z-]+)(?:\s+([^>]*?))?\s*-->/g, (_, kind, arg) => {
    if (kind === 'type-ratios') return typeRatiosTable();
    if (kind === 'web-type') return webTypeTable();
    if (kind === 'web-space') return webSpaceTable();
    if (kind === 'web-z') return webZTable();
    if (kind === 'web-radius') return webRadiusTable();
    if (kind === 'counterexamples' || kind === 'flags') return '';
    if (kind === 'include') {
      const [file, heading] = String(arg).split('#');
      if (!file || !heading) throw new Error(`${name}: kit:include needs <path>#<heading>`);
      return sectionOf(read(file), heading, `${name} → ${file}`);
    }
    throw new Error(`${name}: unknown directive kit:${kind}`);
  });
}

/**
 * A web skill is read by someone building their own app, who has none of our files, so a repo path (any `dir/file.ext`,
 * backticked or bare, outside a URL) may appear only on its `Sources:` line, as provenance. web-motion once included rules that sent readers to `ui/sheet.tsx`. Returns one
 * problem per path named anywhere else; other groups return none.
 */
export function webPathLeaks(name, body) {
  if (!name.startsWith('web-')) return [];
  const problems = [];
  for (const line of body.split('\n')) {
    if (/^Sources:|^<!-- Generated by /.test(line)) continue; // provenance, as the Sources line is
    // Backticked or bare, a dot-directory or a capital included; never part of a URL (`https://…/x.md`).
    for (const m of line.matchAll(/(?<![\w:/.-])(\.?[A-Za-z][\w.-]*\/[\w./-]*\.(?:md|js|mjs|cjs|ts|tsx|jsx|astro|css|json|ya?ml|html|sh))(?![\w/-])/g)) {
      problems.push(`names repo file ${m[1]} outside its Sources line (a web skill's reader does not have it)`);
    }
  }
  return problems;
}

/** Fail on a cited path that does not exist or a token nothing defines. */
function validate(name, meta, body, tokens, counter) {
  const problems = [];
  if (meta.name !== name) problems.push(`front matter name "${meta.name}" ≠ file name "${name}"`);
  if (!meta.description) problems.push('no description');
  else if (meta.description.length > DESCRIPTION_MAX) problems.push(`description is ${meta.description.length} chars (max ${DESCRIPTION_MAX})`);
  if (!GROUPS[name.split('-')[0]]) problems.push(`name must start with ${Object.keys(GROUPS).join('- or ')}-`);
  for (const m of body.matchAll(/`([a-z][\w./-]*\.(?:md|js|mjs|css|json))`/g)) {
    // A path is the repo's, or one of the files the skill bundles (`scripts/capture.mjs`).
    const cited = [path.join(ROOT, m[1]), path.join(SRC_DIR, name, m[1])];
    if (m[1].includes('/') && !cited.some((p) => fs.existsSync(p))) problems.push(`cites missing file ${m[1]}`);
  }
  problems.push(...webPathLeaks(name, body));
  for (const m of body.matchAll(/`(--[a-z0-9-]+)`/g)) {
    const t = m[1];
    if (t.includes('-N-') || t.endsWith('-*') || counter.has(t)) continue; // a pattern (--cat-N-pale) or a named wrong example
    if (!tokens.has(t)) problems.push(`names undefined token ${t}`);
  }
  for (const m of body.matchAll(/`((?:design|review|web)-[a-z0-9-]+)`/g)) {
    if (!fs.existsSync(path.join(SRC_DIR, `${m[1]}.md`))) problems.push(`points to unknown skill ${m[1]}`);
  }
  if (problems.length) throw new Error(`design/kit/src/${name}.md:\n  ${problems.join('\n  ')}`);
}

function skillFile(meta, body, from) {
  return [
    '---',
    `name: ${meta.name}`,
    `description: ${JSON.stringify(meta.description)}`,
    `license: ${LICENSE_ID}`,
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
  const KEEP = /^--(brand-[a-z-]+|bg|bg-alt|bg-inverse|border|text-[a-z]+|muted-mark|accent|accent-soft|accent-soft-body|on-accent|on-accent-soft|pass|fail|warn|pass-bg|fail-bg|warn-bg|cat-\d+-(?:pale|edge|text)|on-cat-(?:pale|edge))$/;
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
  const color = [...decls].map(([k, v]) => `  ${k}: ${v};`).join('\n');
  const type = webType().map((r) => `  --fs-${r.role}: ${r.css};`).join('\n');
  const space = webSpace().map((r) => `  --sp-${r.name}: ${r.rem}rem;`).join('\n');
  const z = WEB_Z_PLANES.map(([n, v]) => `  --z-${n}: ${v};`).join('\n');
  const radius = [...webRadius().map((r) => `  --radius-${r.name}: ${r.rem}rem;`), '  --radius-full: 999px;'].join('\n');
  return [
    '/* Laticent web starter tokens. Generated by tools/build-design-kit.mjs. Licensed Apache-2.0.',
    ` * Color: the role contract with the indaco palette (${STARTER_THEME}), light and dark.`,
    ' * Type: rem + clamp() from Lattice\'s type scale (skills/web-type). Space: rem (skills/web-layout).',
    ' * Layouts read only var(--role). To re-hue, give EVERY color token below its light and dark',
    ' * value: the --brand-* inputs feed only --accent, --text-label and --bg-inverse. Then',
    ' * re-check every text pair at 4.5:1 in both modes (skills/design-color). */',
    '',
    ':root {',
    '  color-scheme: light dark; /* follow the OS; pin with `light` or `dark` */',
    '',
    '  /* Color */',
    color,
    '',
    `  /* Type: body is 1rem (the user's size); display roles grow from ${WEB_NARROW_PX}px to ${WEB_WIDE_PX}px. */`,
    type,
    '  --measure: 65ch; /* reading line length: 45–75 characters */',
    '',
    '  /* Space */',
    space,
    '',
    '  /* Shape: corners and the one card shadow (skills/design-space) */',
    radius,
    `  --shadow-card: ${WEB_SHADOW_CARD};`,
    '',
    '  /* Depth: z-index planes */',
    z,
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
      const counter = new Set([...body.matchAll(/<!--\s*kit:(?:counterexamples|flags)\s+([^>]*?)\s*-->/g)].flatMap((m) => m[1].split(/\s+/)));
      const assembled = resolveDirectives(body, name).replace(/\n{3,}/g, '\n\n');
      validate(name, meta, assembled, tokens, counter);
      return { name, group: GROUPS[name.split('-')[0]], description: meta.description, text: skillFile(meta, assembled, `design/kit/src/${f}`) };
    });
  return { skills, starter };
}

function indexJson(skills) {
  // The Studio chat helps write decks, so it offers the core and the review loops, not the web adapter.
  const rows = skills.map(({ name, group, description }) => ({ name, group, studio: group !== 'Web', file: `design/kit/skills/${name}/SKILL.md`, description }));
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

function readme(kit) {
  const row = (s) => `| \`${s.name}\` | ${mdCell(s.description)} |`;
  const table = (group) => ['| Skill | Use when |', '|---|---|', ...kit.filter((s) => s.group === group).map(row)].join('\n');
  return [
    '# Laticent design kit',
    '',
    "Lattice's design system as Claude Code skills. The system is medium-neutral; each medium gets an",
    'adapter that says how the system maps onto it.',
    '',
    '- **Core** (`design-*`): taste, token roles, type, color, space and depth, voice. True on any medium.',
    '- **Review** (`review-*`): the loops that hold a surface to the bar. Any medium.',
    '- **Web adapter** (`web-*`): the core translated for a web app: rem and `clamp()` type, rem space,',
    '  CSS custom properties, `light-dark()`, z-index planes, zoom and reflow, and how chrome moves. Plus `tokens.css`.',
    '- **Slides adapter:** Lattice itself. Its deck skills ship in the AI kit,',
    '  [Laticent/kits](https://github.com/Laticent/kits) under `ai/`.',
    '- **Print adapter:** not built yet.',
    '',
    'Each skill is a `SKILL.md` an agent loads only when its description matches the task, so the kit',
    'costs about 100 tokens a skill until one is used.',
    '',
    '## Install',
    '',
    'As a Claude Code plugin, from the `laticent` marketplace in',
    '[Laticent/skills](https://github.com/Laticent/skills) (it publishes from Lattice\'s `main`):',
    '',
    '```text',
    '/plugin marketplace add Laticent/skills',
    '/plugin install design@laticent',
    '```',
    '',
    'Or copy the skills into `~/.claude/skills/` (everywhere) or `.claude/skills/` (one project):',
    '',
    '```sh',
    'cp -r skills/* ~/.claude/skills/',
    '```',
    '',
    'Either way, copy `tokens.css` into your app as the start of its theme. A plugin install keeps it',
    'in the plugin\'s folder, `~/.claude/plugins/cache/laticent/design/<version>/tokens.css`; a copy',
    'keeps it beside `skills/` here.',
    '',
    '## Core',
    '',
    table('Core'),
    '',
    '## Review',
    '',
    table('Review'),
    '',
    '## Web adapter',
    '',
    table('Web'),
    '',
    '## License',
    '',
    `${LICENSE_ID}: see \`LICENSE\` and \`NOTICE\`. Generated from the Lattice repository by`,
    '`tools/build-design-kit.mjs`; edit the sources there, not these files.',
    '',
  ].join('\n');
}

function pluginManifests() {
  const description = "Lattice's design system: medium-neutral taste, tokens, type, color, space and voice, the review loops that hold a surface to 10/10, and a web adapter.";
  const manifest = { name: 'laticent-design', description, version: '1.0.0', author: { name: 'Laticent' }, homepage: 'https://lattice.style', license: LICENSE_ID };
  const marketplace = { name: 'laticent-design', owner: { name: 'Laticent' }, metadata: { description }, plugins: [{ name: 'laticent-design', source: './', description }] };
  return { manifest, marketplace };
}

/** The files a skill bundles: every file under design/kit/src/<name>/, as paths relative to it. */
export function bundledFiles(name) {
  const dir = path.join(SRC_DIR, name);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.') && !e.name.endsWith('.pyc'))
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/'))
    .sort();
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

  const { manifest, marketplace } = pluginManifests();
  fs.rmSync(DIST, { recursive: true, force: true });
  for (const s of kit.skills) {
    writeFile(path.join(DIST, 'skills', s.name, 'SKILL.md'), s.text);
    for (const rel of bundledFiles(s.name)) {
      const to = path.join(DIST, 'skills', s.name, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(SRC_DIR, s.name, rel), to);
      fs.chmodSync(to, fs.statSync(path.join(SRC_DIR, s.name, rel)).mode);
    }
  }
  writeFile(path.join(DIST, '.claude-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFile(path.join(DIST, '.claude-plugin', 'marketplace.json'), `${JSON.stringify(marketplace, null, 2)}\n`);
  writeFile(path.join(DIST, 'tokens.css'), kit.starter);
  writeFile(path.join(DIST, 'LICENSE'), read(LICENSE_SRC));
  writeFile(path.join(DIST, 'NOTICE'), notice());
  writeFile(path.join(DIST, 'README.md'), readme(kit.skills));
  console.log(`[build-design-kit] ${kit.skills.length} skills → dist/design-kit/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`[build-design-kit] ${err.message}`);
    process.exit(1);
  }
}
