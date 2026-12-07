#!/usr/bin/env node
/**
 * Retired words: the old merge modes the owner retired on 2026-12-01 (phase 1 of the fleet workflow
 * design, "A", event 88a9ec6d): auto on/off, turbo on/off, night mode, good night/afk and the night
 * desk. Since 2026-12-05 the owner's typed `merge #N` is the one switch
 * (engineering/workflow/merging.md §Merging). A word left in a skill, a doc or a tool would teach a
 * session to type or obey a switch that no longer exists, so this check fails on any of them.
 *
 * Scope: every tracked file under SCOPE, minus SKIP (dated records: what was true then stays true
 * of then). A line that must name a retired word on purpose, such as a test proving the word does
 * nothing now, carries the marker `retired-word-ok` on the same line.
 *
 *   node tools/retired-words.mjs        exit 0 clean · 1 a retired word is left (each hit prints)
 * The unit test test/unit/tools/retired-words.test.js runs it, so CI fails on a hit.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Each retired word, as a pattern, with what replaced it. Case-blind. */
export const RETIRED = [
  { re: /\bauto[ -]?(?:on|off)\b/i, now: "nothing: the owner's typed merge #N merges a PR" },
  { re: /\bauto[ -]mode\b/i, now: "the owner's typed merge #N" },
  { re: /(?<![\w-])turbo\b(?![-.]\w)/i, now: 'nothing: pace is the usage target (phase 2)' },
  { re: /\bnight[ -](?:mode|desk)\b|\bdesk[-:]night\b|\bnight-eligible\b/i, now: "the owner's typed merge #N" },
  { re: /\bgood ?night\b/i, now: "afk: the owner's standing merge of VERY HIGH PRs (engineering/workflow/merging.md §Merging)" },
];
/** Where a retired word may not appear. */
export const SCOPE = ['.claude/', 'CLAUDE.md', 'AGENTS.md', 'engineering/', 'tools/', 'test/unit/tools/', 'test/fixtures/', '.github/', 'docs/route-budget.d/'];
/** This check and its test (they name the words), dated records and third-party text, which keep the words they were written with. followups.d/ is out of
 * SCOPE: only the backlog desk retires a follow-up (engineering/workflow/fleet.md §Desks). */
export const SKIP = [/^tools\/retired-words\.mjs$/, /^test\/unit\/tools\/retired-words\.test\.js$/, /^engineering\/decisions\//, /^docs\/src\/lib\/lastra\//, /^tools\/lastra-corpus\//, /^test\/fixtures\/lastra/];
export const MARKER = 'retired-word-ok';

/** Every hit in one file's text: `{ line, text, word, now }`. PURE. */
export function hitsIn(text) {
  const out = [];
  String(text)
    .split('\n')
    .forEach((line, i) => {
      if (line.includes(MARKER)) return;
      for (const r of RETIRED) {
        const m = r.re.exec(line);
        if (m) out.push({ line: i + 1, text: line.trim().slice(0, 140), word: m[0], now: r.now });
      }
    });
  return out;
}

/** Is `file` (repo-relative, forward slashes) checked? PURE. */
export const inScope = (file) => SCOPE.some((s) => (s.endsWith('/') ? file.startsWith(s) : file === s)) && !SKIP.some((re) => re.test(file));

/** Every hit in the tracked tree, `{ file, line, text, word, now }`. */
export function scan(root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean).filter(inScope);
  const out = [];
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, file), 'utf8');
    } catch {
      continue; // deleted in the working tree
    }
    if (text.includes('\0')) continue; // binary
    for (const h of hitsIn(text)) out.push({ file, ...h });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const hits = scan();
  for (const h of hits) console.log(`${h.file}:${h.line}: "${h.word}" is retired (now: ${h.now})\n    ${h.text}`);
  console.log(`retired-words: ${hits.length} hit(s)`);
  process.exit(hits.length ? 1 : 0);
}
