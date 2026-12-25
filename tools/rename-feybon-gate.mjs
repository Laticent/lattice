#!/usr/bin/env node
// The brand gate (#4223, plan v2 §3 and §5), run by `build:check` (tools/build.js, checkOnly).
//
// Two checks:
//   1. The desktop app keeps its own name; no live file gives it the company's (engineering/decisions/2026-12-06-brand-names.md). Blocking.
//   2. No old name outside the allowlist: the old product name in any case or compound, its short prefixes (`l[a]t-`,
//      `l[a]tt-`, `__l[a]tX`), in file contents and in tracked paths. The allowlist is the codemod's (tools/rename-feybon.map.json `allow`: the
//      repository, the domain, the Cloudflare Pages project and the clone path) plus `EXTRA_ALLOW` below.
//      REPORT-ONLY until S7 of the rename sets BLOCKING to true; `--blocking` forces it now.
//   3. No file tells a user to run the bare command through npx (`npx feybon`, `npx fey`): the unscoped npm names are
//      not ours (owner, 2026-12-24). npx names the scoped package, `npx @laticent/feybon`. Blocking.
//
//   node tools/rename-feybon-gate.mjs                 both checks; exit 1 only on a blocking failure
//   node tools/rename-feybon-gate.mjs --list          every old-name line, file:line
//   node tools/rename-feybon-gate.mjs --no-ignore     scan every file on disk (ignored build output too), not only tracked ones
//   node tools/rename-feybon-gate.mjs --blocking      fail on an old name now
//   --root <dir>                                      run on another tree (the tests')
//
// The old name is spelled l[a]ttice here, so this file never matches itself.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_PATH } from './rename-feybon.mjs';
import { allowedSpans, isTextFile, listFiles, loadMap, trackedFiles } from './rename-vocabulary.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** S7 flips this to true; from then on an old name fails `build:check`. */
export const BLOCKING = false;

/**
 * Allowlisted files beyond the codemod's four names, each with its reason. S2 adds the one saved-data migration file
 * here once it names it (plan v2 question 7); S8 removes every entry.
 */
export const EXTRA_ALLOW_FILES = [];

/** The old name in file contents: the word in any case or compound, and the short prefix after a non-letter. */
export const OLD_NAME = [
  /l[a]ttice/gi,
  /(?:(?<![A-Za-z])|(?<=\\[A-Za-z]))l[a]tt?(?:-|&#x2d;)/gi,
  /__l[a]t(?=[A-Z])/g,
  /l[a]tti(?=…|\.\.\.)/gi, // the name cut short, as a truncated label prints it
];

/** Check 3: npx with the bare command, which would fetch whatever package holds that unscoped name. */
export const BARE_NPX = /(?:\b|(?<=\\[a-z]))npx\s+(?:feybon|fey)(?![\w@/.-])/;

/** The one command a branch cut before the rename runs to rename its own changes, then take main. It needs nothing
 *  from the branch: it fetches the codemod from origin/main (node built-ins only) into a temp folder. */
export const BRANCH_COMMAND =
  'T=$(mktemp -d) && git fetch -q origin main' +
  ' && git show origin/main:tools/rename-vocabulary.mjs > "$T/rename-vocabulary.mjs"' +
  ' && git show origin/main:tools/rename-feybon.mjs > "$T/rename-feybon.mjs"' +
  ' && git show origin/main:tools/rename-feybon.map.json > "$T/rename-feybon.map.json"' +
  ' && node "$T/rename-feybon.mjs" --root "$(git rev-parse --show-toplevel)" --apply --diff origin/main' +
  ' && git add -A && git commit -m "chore(rename): run the Feybon codemod on this branch\'s changes" && git merge origin/main';

// Check 1: the desktop app is never given the company's name.
export const CLAIMS = [
  /Laticent(?:<\/[a-z]+>)?,? (?:the |a )?desktop/i,
  /Laticent desktop/i,
  /\*\*Laticent\*\* is the editor/i,
  /Laticent waitlist/i,
  /Laticent (?:wrapper|app)\b/i,
  /and the desktop app \(under development\)/i,
];
const CLAIM_EXT = new Set(['md', 'mdx', 'astro', 'tsx', 'ts', 'css', 'js', 'mjs', 'cjs', 'json']);
const CLAIM_SKIP = ['engineering/decisions/', 'changelog/', 'CHANGELOG.md', 'backlog.d/', 'BACKLOG.md'];
const CLAIM_SELF = ['test/unit/tools/brand-names.test.js', 'tools/rename-feybon-gate.mjs'];

/** Every line of `text` that gives the desktop app the company's name, as `file:line: text`. */
export function findClaims(file, text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    if (CLAIMS.some((re) => re.test(line))) hits.push(`${file}:${i + 1}: ${line.trim()}`);
  });
  return hits;
}

/** Every old-name hit in `text` outside the allowlist, as `file:line: text`. */
export function findOldNames(file, text, map) {
  const spans = allowedSpans(text, map);
  const lines = new Set();
  for (const re of OLD_NAME) {
    for (const m of text.matchAll(re)) {
      if (spans.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
      lines.add(text.slice(0, m.index).split('\n').length);
    }
  }
  const all = text.split('\n');
  return [...lines].sort((a, b) => a - b).map((n) => `${file}:${n}: ${all[n - 1].trim().slice(0, 200)}`);
}

/** Every file on disk under `root`, except .git and node_modules. */
function walkAll(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) out.push(rel);
    }
  };
  walk('');
  return out;
}

/** Run both checks over `root`. */
export function gate(root, { noIgnore = false, map = loadMap(MAP_PATH) } = {}) {
  let files = listFiles(root, map);
  let paths = trackedFiles(root);
  if (noIgnore) {
    paths = walkAll(root);
    files = paths.filter((f) => isTextFile(path.join(root, f)));
  }
  const extra = new Set(EXTRA_ALLOW_FILES.map((e) => e.file));
  const claims = [];
  const oldNames = [];
  const bareNpx = [];
  for (const file of files) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (CLAIM_EXT.has(path.extname(file).slice(1)) && !CLAIM_SELF.includes(file) && !CLAIM_SKIP.some((s) => file.startsWith(s) || file.endsWith(s))) {
      claims.push(...findClaims(file, text));
    }
    if (!extra.has(file)) oldNames.push(...findOldNames(file, text, map));
    if (!CLAIM_SELF.includes(file)) {
      text.split('\n').forEach((line, i) => {
        if (BARE_NPX.test(line)) bareNpx.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
  }
  // A path holds the old name or one of its short prefixes (`followups.d/…-l[a]tt-npx-alias.md`).
  const oldPaths = paths.filter((f) => OLD_NAME.some((re) => new RegExp(re.source, re.flags.replace('g', '')).test(f)) && !extra.has(f));
  return { claims, oldNames, oldPaths, bareNpx };
}

export function main(argv) {
  const arg = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const root = path.resolve(arg('--root') ?? path.join(HERE, '..'));
  const blocking = BLOCKING || argv.includes('--blocking');
  const { claims, oldNames, oldPaths, bareNpx } = gate(root, { noIgnore: argv.includes('--no-ignore') });
  if (claims.length) {
    console.error(`brand gate: Laticent is the company; the desktop app has its own name (engineering/decisions/2026-12-06-brand-names.md). Fix these lines:\n${claims.join('\n')}`);
  }
  if (bareNpx.length) {
    console.error(`brand gate: npx names the scoped package, \`npx @laticent/feybon\`; the unscoped names are not ours. Fix these lines:\n${bareNpx.join('\n')}`);
  }
  if (argv.includes('--list')) for (const line of [...oldNames, ...oldPaths.map((p) => `${p}: (path)`)]) console.log(line);
  const files = new Set(oldNames.map((l) => l.slice(0, l.indexOf(':'))));
  const total = oldNames.length + oldPaths.length;
  const verdict = total ? (blocking ? 'FAIL' : 'report-only') : 'clean';
  console.log(`brand gate: old name on ${oldNames.length} lines in ${files.size} files, and in ${oldPaths.length} paths (${verdict}; --list names each)`);
  if (blocking && total) {
    console.error(`brand gate: a branch cut before the rename renames its own changes with one command, run at its root:\n  ${BRANCH_COMMAND}`);
  }
  return claims.length || bareNpx.length || (blocking && total) ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
