#!/usr/bin/env node
// The vocabulary rename (engineering/decisions/2026-12-16-vocabulary-rename.md, #4273).
//
// One script, one rule map (tools/rename-vocabulary.map.json), run in a fixed order:
//   node tools/rename-vocabulary.mjs                  dry run: every rule's hits, per top folder
//   node tools/rename-vocabulary.mjs --json           the same, as JSON
//   node tools/rename-vocabulary.mjs --list <id>      every hit of one rule, file:line
//   node tools/rename-vocabulary.mjs --apply [--slice R4]   apply the rules (all, or one slice's)
//   node tools/rename-vocabulary.mjs --check          exit 1 while a retired word is left
//   --root <dir>                                      run on another tree (the tests' fixtures)
//
// Rule kinds: `frontmatter-value` renames `key: <value>` only when the value is in a named set, so a
// second run never touches the new key; `regex` replaces an exact pattern; `path` moves a file or a
// folder prefix with `git mv` (a plain rename outside a git tree); `census` only counts and lists,
// for work that needs a hand or a reviewed pass. Every applied rule is idempotent: its output never
// matches it again, and the test proves a second run changes nothing.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** `**` crosses folders, `*` stays inside one; a trailing `/` matches the folder's contents. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
  }
  return new RegExp(`^${re}${glob.endsWith('/') ? '.*' : ''}$`);
}

const matchesAny = (file, globs) => globs.some((g) => globToRegExp(g).test(file));

export function loadMap(mapPath = path.join(HERE, 'rename-vocabulary.map.json')) {
  return JSON.parse(fs.readFileSync(mapPath, 'utf8'));
}

/** The value sets a frontmatter-value rule names. `palettes` is read from the tree, so a new palette is covered. */
export function resolveSets(map, root) {
  const sets = {};
  for (const [name, spec] of Object.entries(map.sets)) {
    if (Array.isArray(spec)) sets[name] = spec;
    else {
      const dir = fs.existsSync(path.join(root, 'themes')) ? 'themes' : 'palettes';
      const full = path.join(root, dir);
      sets[name] = fs.existsSync(full)
        ? fs.readdirSync(full).filter((d) => fs.statSync(path.join(full, d)).isDirectory())
        : [];
    }
  }
  return sets;
}

export function listFiles(root, map) {
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0')
      .filter(Boolean);
  } catch {
    files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel);
        else files.push(rel);
      }
    };
    walk('');
  }
  const text = new Set(map.text);
  const names = new Set(map.textNames ?? []);
  const isText = (f) => text.has(path.extname(f).slice(1)) || names.has(path.basename(f));
  return files.filter((f) => isText(f) && !matchesAny(f, map.skip) && fs.existsSync(path.join(root, f)));
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const YAML_EXT = new Set(['md', 'mdx', 'yml', 'yaml']);

/**
 * Compile one rule for one file to { re, replace(match, ...groups) }, or null for a path rule.
 * A frontmatter-value key is matched as a deck writes it: a YAML line (only in a Markdown or YAML file),
 * or a deck inside a code string: right after a quote, a backtick or an escaped `\n`, or at the very start of a line
 * (a deck written as a multi-line template literal). Never an indented code object key (`{ theme: 'x' }`): its
 * readers are code, renamed with the identifiers.
 */
export function compile(rule, sets, file = '') {
  if (rule.kind === 'path') return null;
  if (rule.kind === 'frontmatter-value') {
    const values = [...sets[rule.values]].sort((a, b) => b.length - a.length).map(reEscape).join('|');
    const lead = YAML_EXT.has(path.extname(file).slice(1)) ? `(^[ \\t]*|\\\\n|['"\`])` : `(^|\\\\n|['"\`])`;
    const re = new RegExp(`${lead}${reEscape(rule.key)}(\\s*:\\s*['"]?)(${values})(?![\\w-])`, 'gm');
    return { re, replace: (_m, lead, sep, value) => `${lead}${rule.to}${sep}${value}` };
  }
  const re = new RegExp(rule.pattern, 'gm');
  if (rule.kind === 'census') return { re, replace: null };
  if (rule.map) return { re, replace: (m) => rule.map[m] ?? m };
  return { re, replace: (m) => m.replace(new RegExp(rule.pattern), rule.replace) };
}

/** The marker that keeps one line as written: a test or a doc that shows a retired word on purpose (the stale-key
 *  lint's own fixtures). It sits on the same line, in a comment. Neither --apply nor --check touches that line. */
export const KEEP = 'rename-vocabulary: keep';

/** Whether the line holding `index` in `src` carries the KEEP marker. */
function keptAt(src, index) {
  const start = src.lastIndexOf('\n', index - 1) + 1;
  const end = src.indexOf('\n', index);
  return src.slice(start, end < 0 ? src.length : end).includes(KEEP);
}

/** Whether the line holding `index` is a Markdown quote (`> …`) in a file the map's `quotesKept` names, dated before
 *  `quotesKeptBefore` (a `YYYY-MM-DD-` file or folder name): a quote keeps the words that were said, so neither --apply nor
 *  --check touches it. A record written after the rename began gets no pass: its callouts use the new words. */
function quotedAt(src, index, file, map) {
  if (!map.quotesKept || !matchesAny(file, map.quotesKept)) return false;
  const dated = /(?:^|\/)(\d{4}-\d{2}-\d{2})-/.exec(file);
  if (map.quotesKeptBefore && !(dated && dated[1] < map.quotesKeptBefore)) return false;
  const start = src.lastIndexOf('\n', index - 1) + 1;
  return /^[ \t]*>/.test(src.slice(start, index + 1));
}

function ruleApplies(rule, file) {
  if (rule.include && !matchesAny(file, rule.include)) return false;
  if (rule.exclude && matchesAny(file, rule.exclude)) return false;
  if (rule.ext && !rule.ext.includes(path.extname(file).slice(1))) return false;
  return true;
}

const topOf = (file) => (file.includes('/') ? file.slice(0, file.indexOf('/')) : '(root)');

/** Count every rule over the tree, without writing. */
export function census(root, map, { only } = {}) {
  const sets = resolveSets(map, root);
  const files = listFiles(root, map);
  const report = [];
  for (const rule of map.rules) {
    if (only && rule.id !== only) continue;
    const entry = { id: rule.id, slice: rule.slice, kind: rule.kind, retired: !!rule.retired, hits: 0, files: 0, byTop: {}, distinct: {}, list: [], kept: [], quoted: 0 };
    if (rule.kind === 'path') {
      for (const [from] of rule.moves) {
        const n = from.endsWith('/') ? listAll(root, from).length : fs.existsSync(path.join(root, from)) ? 1 : 0;
        entry.hits += n;
        entry.files += n;
        if (n) entry.byTop[topOf(from)] = (entry.byTop[topOf(from)] ?? 0) + n;
      }
      report.push(entry);
      continue;
    }
    for (const file of files) {
      if (!ruleApplies(rule, file)) continue;
      const { re } = compile(rule, sets, file);
      const src = fs.readFileSync(path.join(root, file), 'utf8');
      let n = 0;
      for (const m of src.matchAll(re)) {
        if (quotedAt(src, m.index, file, map)) {
          entry.quoted++;
          continue;
        }
        if (keptAt(src, m.index)) {
          entry.kept.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
          continue;
        }
        n++;
        if (rule.distinct) entry.distinct[m[0]] = (entry.distinct[m[0]] ?? 0) + 1;
        if (only) entry.list.push(`${file}:${src.slice(0, m.index).split('\n').length}: ${m[0].trim()}`);
      }
      if (n) {
        entry.hits += n;
        entry.files++;
        entry.byTop[topOf(file)] = (entry.byTop[topOf(file)] ?? 0) + n;
      }
    }
    report.push(entry);
  }
  return report;
}

function listAll(root, prefix) {
  const full = path.join(root, prefix);
  if (!fs.existsSync(full)) return [];
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else out.push(path.join(d, e.name));
    }
  };
  walk(full);
  return out;
}

function moveOne(root, from, to) {
  fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
  try {
    execFileSync('git', ['mv', from, to], { cwd: root, stdio: 'pipe' });
  } catch {
    fs.renameSync(path.join(root, from), path.join(root, to));
  }
}

/**
 * Move a file, or a folder's contents file by file, so a folder that already exists (a branch that
 * merged main and runs the script again) is merged into, never nested inside (`palettes/themes/…`).
 */
function move(root, from, to) {
  const src = path.join(root, from);
  if (!fs.existsSync(src)) return 0;
  if (!fs.statSync(src).isDirectory()) {
    moveOne(root, from, to);
    return 1;
  }
  const base = from.replace(/\/$/, '');
  const dest = to.replace(/\/$/, '');
  const files = listAll(root, base).map((f) => path.relative(root, f));
  for (const f of files) moveOne(root, f, `${dest}${f.slice(base.length)}`);
  fs.rmSync(src, { recursive: true, force: true });
  return files.length;
}

/**
 * The finish packages (`lib/finishes/<name>/`) named for a strength or mask word. `finish-40` is an axis class once
 * R7 lands, so a finish called `40` would draw as a strength. The words are the `finish-class` rule's `axisWords`.
 */
export function finishNameCollisions(root, map) {
  const words = new Set(map.rules.find((r) => r.id === 'finish-class')?.axisWords ?? []);
  const dir = path.join(root, 'lib', 'finishes');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((d) => words.has(d) && fs.statSync(path.join(dir, d)).isDirectory());
}

/** Apply every non-census rule (or one slice's), content first, then paths. Returns the change count. */
export function apply(root, map, { slice } = {}) {
  const clash = !slice || slice === 'R7' ? finishNameCollisions(root, map) : [];
  if (clash.length) throw new Error(`rename-vocabulary: finish package(s) named for a strength or mask word: ${clash.join(', ')}. Rename the finish before R7.`);
  const sets = resolveSets(map, root);
  const rules = map.rules.filter((r) => r.kind !== 'census' && (!slice || r.slice === slice));
  let changes = 0;
  for (const file of listFiles(root, map)) {
    const full = path.join(root, file);
    const src = fs.readFileSync(full, 'utf8');
    let out = src;
    for (const rule of rules) {
      if (rule.kind === 'path' || !ruleApplies(rule, file)) continue;
      const { re, replace } = compile(rule, sets, file);
      const text = out;
      out = out.replace(re, (...args) => {
        const at = args.findLast((a) => typeof a === 'number');
        return keptAt(text, at) || quotedAt(text, at, file, map) ? args[0] : replace(...args);
      });
    }
    if (out !== src) {
      fs.writeFileSync(full, out);
      changes++;
    }
  }
  for (const rule of rules.filter((r) => r.kind === 'path')) {
    for (const [from, to] of rule.moves) changes += move(root, from, to);
  }
  return changes;
}

/** The retired rules that still match: what --check reports. */
export function check(root, map) {
  return census(root, map).filter((e) => e.retired && e.hits > 0);
}

function printReport(report) {
  const rows = report.map((e) => {
    const tops = Object.entries(e.byTop)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([t, n]) => `${t} ${n}`)
      .join(', ');
    const kind = e.kind === 'census' ? 'census (hand / review)' : e.kind;
    return `| ${e.slice} | \`${e.id}\` | ${kind} | ${e.hits} | ${e.files} | ${tops || '—'} |`;
  });
  console.log('| Slice | Rule | Kind | Hits | Files | Where (top folders) |');
  console.log('|---|---|---|---:|---:|---|');
  console.log(rows.join('\n'));
  for (const e of report.filter((r) => Object.keys(r.distinct).length)) {
    const top = Object.entries(e.distinct).sort((a, b) => b[1] - a[1]);
    console.log(`\n<details><summary><code>${e.id}</code>: ${top.length} distinct forms</summary>\n`);
    console.log(top.slice(0, 80).map(([w, n]) => `\`${w}\` ${n}`).join(' · '));
    console.log('\n</details>');
  }
}

function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };
  const root = path.resolve(arg('--root') ?? path.join(HERE, '..'));
  const map = loadMap();
  if (argv.includes('--apply')) {
    console.log(`changed ${apply(root, map, { slice: arg('--slice') })} files or paths`);
    return 0;
  }
  if (argv.includes('--check')) {
    const report = census(root, map);
    const left = report.filter((e) => e.retired && e.hits > 0);
    // A kept line is visible, never silent: every --check names each line the KEEP marker holds back.
    for (const e of report.filter((r) => r.retired && r.kept.length)) {
      console.log(`kept: ${e.id} (${e.slice}) ${e.kept.length} line(s) marked "${KEEP}": ${e.kept.join(', ')}`);
    }
    const quoted = report.filter((r) => r.retired && r.quoted);
    if (quoted.length) console.log(`kept as quotes (map quotesKept): ${quoted.map((e) => `${e.id} ${e.quoted}`).join(', ')}`);
    for (const e of left) console.log(`retired: ${e.id} (${e.slice}) still matches ${e.hits} times in ${e.files} files`);
    const clash = finishNameCollisions(root, map);
    for (const name of clash) console.log(`collision: lib/finishes/${name}/ is named for a finish strength or mask word`);
    if (!left.length && !clash.length) console.log('rename-vocabulary: no retired word left');
    return left.length || clash.length ? 1 : 0;
  }
  const only = arg('--list');
  const report = census(root, map, { only });
  if (only) console.log(report[0]?.list.join('\n') ?? `no rule ${only}`);
  else if (argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
