/**
 * THE FENCE: the records and measuring tools a PR may not edit without the owner's explicit line on
 * its card, so nobody can "fix" a measurement by editing what measures it.
 *
 * Design: engineering/decisions/2026-11-16-blessing-invariants-attribution.md §7, the laundering route
 * the red team found (a session sanctioning a clip, or re-blessing a record by hand). The golden-kernel
 * line adds its own data files, which would launder a miss the same way
 * (engineering/decisions/2026-11-29-check-the-seam.md §6, T3): the theme contract, the two contract
 * baselines, the matrix's setting classes and reach record (C1), and its page-count baseline (C2).
 *
 * One list, read by `npm run card` (tools/card.js), which prints a FENCE section on a pre-merge card
 * and refuses the card without a `fence_ask` line for the owner. A CI check that names these paths is
 * the 16 Nov note's rollout step 2 and is not built here. This module joins its own fence.
 */
const { execFileSync } = require('node:child_process');

/** [pattern, why]: a repo-relative path matches when the pattern does. */
const FENCE = [
  [/^test\/oracle\//, 'an oracle record'],
  [/^docs\/route-budget\.json$/, 'the route budget'],
  [/^exceptions\.d\//, 'an exception file'],
  [/^tools\/check-[^/]+\.js$/, 'a measuring tool'],
  [/^tools\/regression-gate\.mjs$/, 'a measuring tool'],
  [/^tools\/lib\/golden-[^/]+$/, 'a measuring tool'],
  [/^tools\/lib\/fence\.js$/, 'the fence itself'],
  // The golden-kernel line (T3).
  [/^lib\/palette\/contract\.js$/, 'the palette contract'],
  [/^test\/unit\/palette\/theme-contract\.baseline\.json$/, 'accepted theme-contract misses'],
  [/^test\/unit\/palette\/seam\.baseline\.json$/, 'accepted seam violations'],
  // The component matrix (C1): the setting classes prune what renders, and the probe record says
  // what each setting reaches. Editing either can make a failing cell disappear.
  [/^tools\/lib\/matrix-settings\.js$/, 'the matrix setting classes'],
  [/^test\/conformance\/matrix-reach\.json$/, 'the matrix reach record'],
  // The page-count baseline (C2): a cell that splits into more pages than it records fails.
  [/^test\/conformance\/matrix-pages\.json$/, 'the matrix page-count baseline'],
];

/** A `SANCTIONED_*` allowlist anywhere: an edit inside its declaration is fenced, wherever it lives. */
// A declaration starts its line (`const SANCTIONED_X = …`, `export const …`, `SANCTIONED_X = …`), so the
// name inside a string or a comment (a test fixture, a note) is not one.
const SANCTIONED_DECL = /^[ \t]*(?:export[ \t]+)?(?:(?:const|let|var)[ \t]+)?SANCTIONED_[A-Z0-9_]+[ \t]*=/gm;

/** Line ranges [first, last] (1-based) of every `SANCTIONED_* = …` declaration in a source text. */
function sanctionedRanges(text) {
  const ranges = [];
  const lineAt = (i) => text.slice(0, i).split('\n').length;
  for (const m of text.matchAll(SANCTIONED_DECL)) {
    let i = m.index + m[0].length;
    let depth = 0;
    let opened = false;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '[' || c === '{' || c === '(') { depth++; opened = true; } else if (c === ']' || c === '}' || c === ')') depth--;
      if ((opened && depth === 0) || (!opened && (c === ';' || c === '\n'))) break;
    }
    ranges.push([lineAt(m.index), lineAt(i)]);
  }
  return ranges;
}

const within = (lines, ranges) => lines.some((n) => ranges.some(([a, b]) => n >= a && n <= b));

/**
 * Which changed files touch the fence. Pure: `files` is tools/pr-growth.js `parseDiff` output and
 * `read(side, path)` returns that file's text on the 'old' or 'new' side ('' when absent).
 * @returns {{path: string, why: string}[]}
 */
function fenceHits(files, read) {
  const hits = [];
  for (const f of files) {
    const p = f.newPath || f.oldPath;
    const rule = FENCE.find(([re]) => re.test(f.newPath || '') || re.test(f.oldPath || ''));
    if (rule) { hits.push({ path: p, why: rule[1] }); continue; }
    if (f.binary || !/\.(?:c|m)?js$/.test(p)) continue;
    const before = f.oldPath && f.removed.length ? sanctionedRanges(read('old', f.oldPath)) : [];
    const after = f.newPath && f.added.length ? sanctionedRanges(read('new', f.newPath)) : [];
    if (within(f.removed, before) || within(f.added, after)) hits.push({ path: p, why: 'a SANCTIONED_* list' });
  }
  return hits.sort((a, b) => a.path.localeCompare(b.path));
}

/** The fence hits of HEAD over its merge base with `base`, read from git. */
function fence({ base = 'origin/main', head = 'HEAD', cwd = process.cwd() } = {}) {
  const { parseDiff, DIFF_ARGS } = require('../pr-growth');
  const run = (args) => execFileSync('git', args, { cwd, maxBuffer: 1 << 30, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const mergeBase = run(['merge-base', base, head]).trim();
  const headSha = run(['rev-parse', head]).trim();
  const files = parseDiff(run([...DIFF_ARGS, mergeBase, headSha]));
  const read = (side, p) => {
    try { return run(['show', `${side === 'old' ? mergeBase : headSha}:${p}`]); } catch { return ''; }
  };
  return { base, paths: fenceHits(files, read) };
}

module.exports = { FENCE, fence, fenceHits, sanctionedRanges };
