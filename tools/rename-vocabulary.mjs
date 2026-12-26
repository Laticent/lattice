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
//   --paths <glob,glob>                               only the files these globs match
//   --diff <ref>                                      only the files changed since the merge base with <ref>; path
//                                                     rules move only the files the branch added
//
// The engine is shared: another rename runs it with its own map (tools/rename-feybon.mjs). A map may set `text: "*"`
// (every tracked file that is not binary), `allow` (patterns no rule rewrites and --check never reports), `flags` on a
// rule, `case` on a rule (each hit of `case.from` takes `case.to` in the hit's own case), the `path-pattern` kind (every
// tracked path the pattern matches moves, by the rule's `case`), and `keepMarker: null` (no line can opt out).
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

const BINARY = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'icns', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'zip', 'gz', 'tgz', 'br', 'wasm', 'mp3', 'mp4', 'webm', 'mov', 'wav', 'ogg', 'pptx', 'docx', 'xlsx', 'keynote', 'psd', 'sketch', 'heic']);

/** Whether a file reads as text: not a known binary extension, and no NUL byte in its first 8 KB. */
export function isTextFile(full) {
  if (BINARY.has(path.extname(full).slice(1).toLowerCase())) return false;
  const fd = fs.openSync(full, 'r');
  try {
    const buf = Buffer.alloc(8192);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return !buf.subarray(0, n).includes(0);
  } finally {
    fs.closeSync(fd);
  }
}

/** Every tracked file (a plain walk outside a git tree), before any filter. */
export function trackedFiles(root) {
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
  return files;
}

/**
 * The files a branch changed since its merge base with `ref` (the working tree included), and those it added.
 * Renames count as added at the new path, so a file the branch moved under an old-name path is moved again.
 */
export function diffFiles(root, ref) {
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean);
  const base = git(['merge-base', ref, 'HEAD'])[0];
  return {
    changed: new Set(git(['diff', '--name-only', '--no-renames', '--diff-filter=d', base])),
    added: new Set(git(['diff', '--name-only', '--no-renames', '--diff-filter=A', base])),
  };
}

/**
 * The text files the rules read. `scope.paths` (globs) and `scope.only` (a Set, from --diff) narrow them.
 */
export function listFiles(root, map, scope = {}) {
  let files = trackedFiles(root);
  if (scope.paths) files = files.filter((f) => matchesAny(f, scope.paths));
  if (scope.only) files = files.filter((f) => scope.only.has(f));
  if (map.text === '*') return files.filter((f) => !matchesAny(f, map.skip) && fs.existsSync(path.join(root, f)) && isTextFile(path.join(root, f)));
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
  const flags = rule.flags ?? '';
  const re = new RegExp(rule.pattern, `gm${flags}`);
  if (rule.kind === 'census') return { re, replace: null };
  if (rule.map) return { re, replace: (m) => rule.map[m] ?? m };
  if (rule.case) return { re, replace: (m) => recase(m, rule.case) };
  return { re, replace: (m) => m.replace(new RegExp(rule.pattern, flags), rule.replace) };
}

/** `to` in the case `word` is written in: all capitals, a leading capital, or lower case. */
export function caseLike(word, to) {
  if (word === word.toUpperCase() && word !== word.toLowerCase()) return to.toUpperCase();
  if (word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) return to[0].toUpperCase() + to.slice(1).toLowerCase();
  return to.toLowerCase();
}

/** Each hit of `spec.from` (any case) inside `text`, rewritten to `spec.to` in the hit's own case. */
export function recase(text, spec) {
  return text.replace(new RegExp(spec.from, 'gi'), (w) => caseLike(w, spec.to));
}

/** The marker that keeps one line as written: a test or a doc that shows a retired word on purpose (the stale-key
 *  lint's own fixtures). It sits on the same line, in a comment. Neither --apply nor --check touches that line. */
export const KEEP = 'rename-vocabulary: keep';

/** Whether the line holding `index` in `src` carries the KEEP marker. */
function keptAt(src, index, marker = KEEP) {
  if (!marker) return false;
  const start = src.lastIndexOf('\n', index - 1) + 1;
  const end = src.indexOf('\n', index);
  return src.slice(start, end < 0 ? src.length : end).includes(marker);
}

const markerOf = (map) => (map.keepMarker === undefined ? KEEP : map.keepMarker);

/** The spans `map.allow` protects in `src`, as [from, to) pairs. */
export function allowedSpans(src, map) {
  const spans = [];
  for (const entry of map.allow ?? []) {
    const pattern = typeof entry === 'string' ? entry : entry.pattern;
    for (const m of src.matchAll(new RegExp(pattern, 'gim'))) spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

const inSpans = (spans, from, to) => spans.some(([a, b]) => from < b && to > a);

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
export function census(root, map, { only, scope = {} } = {}) {
  const sets = resolveSets(map, root);
  const files = listFiles(root, map, scope);
  const marker = markerOf(map);
  const report = [];
  for (const rule of map.rules) {
    if (only && rule.id !== only) continue;
    const entry = { id: rule.id, slice: rule.slice, kind: rule.kind, retired: !!rule.retired, hits: 0, files: 0, byTop: {}, distinct: {}, list: [], kept: [], quoted: 0, allowed: 0 };
    if (rule.kind === 'path-pattern') censusPatternMoves(entry, root, rule, scope, only);
    else if (rule.kind === 'path') censusPathMoves(entry, root, rule);
    else for (const file of files) if (ruleApplies(rule, file)) censusFile(entry, { root, map, sets, marker, rule, file, only });
    report.push(entry);
  }
  return report;
}

/** Count one file's matches of a text rule into `entry`: allowed, quoted and kept matches apart from the hits. */
function censusFile(entry, { root, map, sets, marker, rule, file, only }) {
  const { re } = compile(rule, sets, file);
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const spans = allowedSpans(src, map);
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  let n = 0;
  for (const m of src.matchAll(re)) {
    if (inSpans(spans, m.index, m.index + m[0].length)) entry.allowed++;
    else if (quotedAt(src, m.index, file, map)) entry.quoted++;
    else if (keptAt(src, m.index, marker)) entry.kept.push(`${file}:${lineOf(m.index)}`);
    else {
      n++;
      if (rule.distinct) entry.distinct[m[0]] = (entry.distinct[m[0]] ?? 0) + 1;
      if (only) entry.list.push(`${file}:${lineOf(m.index)}: ${m[0].trim()}`);
    }
  }
  if (n) addHits(entry, file, n);
}

/** Count a `path-pattern` rule's moves into `entry`. */
function censusPatternMoves(entry, root, rule, scope, only) {
  for (const [from, to] of patternMoves(root, rule, scope)) {
    addHits(entry, from, 1);
    if (only) entry.list.push(`${from} -> ${to}`);
  }
}

/** Count a `path` rule's moves into `entry`: a folder counts each file under it. */
function censusPathMoves(entry, root, rule) {
  for (const [from] of rule.moves) {
    const n = from.endsWith('/') ? listAll(root, from).length : fs.existsSync(path.join(root, from)) ? 1 : 0;
    entry.hits += n;
    entry.files += n;
    if (n) entry.byTop[topOf(from)] = (entry.byTop[topOf(from)] ?? 0) + n;
  }
}

/** `n` hits in one file (or one moved path). */
function addHits(entry, file, n) {
  entry.hits += n;
  entry.files++;
  entry.byTop[topOf(file)] = (entry.byTop[topOf(file)] ?? 0) + n;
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

/**
 * The moves a `path-pattern` rule makes: every tracked file whose path matches, to the path with each hit recased.
 * Under --diff (`scope.added`), only the files the branch added. `scope.paths` narrows it too.
 */
export function patternMoves(root, rule, scope = {}) {
  const re = new RegExp(rule.pattern, `g${rule.flags ?? ''}`);
  let files = trackedFiles(root);
  if (scope.paths) files = files.filter((f) => matchesAny(f, scope.paths));
  if (scope.added) files = files.filter((f) => scope.added.has(f));
  return files
    .filter((f) => fs.existsSync(path.join(root, f)) && new RegExp(rule.pattern, rule.flags ?? '').test(f))
    .map((f) => [f, f.replace(re, (m) => recase(m, rule.case))]);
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
export function apply(root, map, { slice, scope = {} } = {}) {
  const clash = !slice || slice === 'R7' ? finishNameCollisions(root, map) : [];
  if (clash.length) throw new Error(`rename-vocabulary: finish package(s) named for a strength or mask word: ${clash.join(', ')}. Rename the finish before R7.`);
  const sets = resolveSets(map, root);
  const rules = map.rules.filter((r) => r.kind !== 'census' && (!slice || r.slice === slice));
  const marker = markerOf(map);
  let changes = 0;
  for (const file of listFiles(root, map, scope)) {
    const full = path.join(root, file);
    const src = fs.readFileSync(full, 'utf8');
    let out = src;
    for (const rule of rules) {
      if (rule.kind === 'path' || rule.kind === 'path-pattern' || !ruleApplies(rule, file)) continue;
      const { re, replace } = compile(rule, sets, file);
      const text = out;
      const spans = allowedSpans(text, map);
      out = out.replace(re, (...args) => {
        const at = args.findLast((a) => typeof a === 'number');
        if (inSpans(spans, at, at + args[0].length)) return args[0];
        return keptAt(text, at, marker) || quotedAt(text, at, file, map) ? args[0] : replace(...args);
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
  for (const rule of rules.filter((r) => r.kind === 'path-pattern')) {
    for (const [from, to] of patternMoves(root, rule, scope)) {
      moveOne(root, from, to);
      changes++;
    }
  }
  return changes;
}

/** The retired rules that still match: what --check reports. */
export function check(root, map, scope = {}) {
  return census(root, map, { scope }).filter((e) => e.retired && e.hits > 0);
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

/** The command line. Another rename passes its own map and name (tools/rename-feybon.mjs). */
/** The value after `flag` in `argv`, or undefined. */
export function flagValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i === -1 ? undefined : argv[i + 1];
}

/** `--check`: report what a retired rule still matches, the kept and quoted lines, and finish-name collisions. */
function checkRetired(root, map, scope, name) {
  const report = census(root, map, { scope });
  const left = report.filter((e) => e.retired && e.hits > 0);
  // A kept line is visible, never silent: every --check names each line the KEEP marker holds back.
  for (const e of report.filter((r) => r.retired && r.kept.length)) {
    console.log(`kept: ${e.id} (${e.slice}) ${e.kept.length} line(s) marked "${KEEP}": ${e.kept.join(', ')}`);
  }
  const quoted = report.filter((r) => r.retired && r.quoted);
  if (quoted.length) console.log(`kept as quotes (map quotesKept): ${quoted.map((e) => `${e.id} ${e.quoted}`).join(', ')}`);
  for (const e of left) console.log(`retired: ${e.id} (${e.slice}) still matches ${e.hits} times in ${e.files} files`);
  const clash = finishNameCollisions(root, map);
  for (const finish of clash) console.log(`collision: lib/finishes/${finish}/ is named for a finish strength or mask word`);
  if (!left.length && !clash.length) console.log(`${name}: no retired word left`);
  return left.length || clash.length ? 1 : 0;
}

export function main(argv, { mapPath, name = 'rename-vocabulary' } = {}) {
  const arg = (flag) => flagValue(argv, flag);
  const root = path.resolve(arg('--root') ?? path.join(HERE, '..'));
  const map = loadMap(mapPath);
  const scope = {};
  if (arg('--paths')) scope.paths = arg('--paths').split(',').filter(Boolean);
  if (arg('--diff')) {
    const { changed, added } = diffFiles(root, arg('--diff'));
    scope.only = changed;
    scope.added = added;
  }
  if (argv.includes('--apply')) {
    console.log(`changed ${apply(root, map, { slice: arg('--slice'), scope })} files or paths`);
    return 0;
  }
  if (argv.includes('--check')) return checkRetired(root, map, scope, name);
  const only = arg('--list');
  const report = census(root, map, { only, scope });
  if (only) console.log(report[0]?.list.join('\n') ?? `no rule ${only}`);
  else if (argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
