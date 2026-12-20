/**
 * crosswalk — the permanent old→new token rename map: the universal token system
 * (engineering/decisions/2026-06-11-universal-token-system.md) and THEME 1.0's names (token system T6,
 * engineering/decisions/2026-11-27-token-system-1-0.md §9.12; the registry is that note's names.md).
 *
 * Two maps:
 *   - PAIRS_1_0, THEME 1.0's renames. `lattice lint --fix` (lint-core `retired-token`) migrates a deck or a
 *     theme with THESE ONLY: an older name (`--dark-bg`, `--c-line`) is ordinary enough that an author may use
 *     it for a private token, and renaming it onto a live engine token would change what the author wrote.
 *   - PAIRS, the complete historical map (the universal-token flip's groups 1–5, the syntax roles, then
 *     PAIRS_1_0). Every older pair points straight at its 1.0 name, so one pass lands on today's names.
 * And SPLITS, a token whose job became two (below).
 *
 * The rewriting itself is lib/tokens/migrate.js (CSS-tokenizer based, so comments and strings are never
 * touched): `flipTheme` here runs it with PAIRS, lint runs it with PAIRS_1_0, and both apply SPLITS the same way.
 *
 * Consumed by: lib/authoring/lint-core.js (`retired-token`, `on-mark-split`), tools/check-ownership.js (no
 * declaration may reuse a retired name), test/unit/tokens/crosswalk.test.js.
 *
 * Pure: no fs — bundles cleanly and runs in the browser.
 */

const { migrate } = require('./migrate');

// ── THEME 1.0 (token system T6): the renames `lattice lint --fix` applies ──────
const STATUS_FILLS = ['pass', 'warn', 'fail', 'info'];
const STATUS = [...STATUS_FILLS, 'mute'];
const PAIRS_1_0 = [
  // The category set: the strong solid, the pale tier, the edge mark, the text ink and the two inks on them.
  // `--chart-catN-ink` is not here: the owner keeps it as it is (§9.12).
  ...Array.from({ length: 12 }, (_, i) => ({ old: `chart-cat${i + 1}`, new: `cat-${i + 1}` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `cat-${i + 1}-fill`, new: `cat-${i + 1}-pale` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `cat-${i + 1}-mark`, new: `cat-${i + 1}-edge` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `cat-${i + 1}-ink`, new: `cat-${i + 1}-text` })),
  { old: 'cat-on-fill', new: 'on-cat-pale' },
  { old: 'cat-on-mark', new: 'on-cat-edge' },
  { old: 'chart-neutral-mark', new: 'cat-neutral' },
  // The print band's copies of the category set (lib/base/base.tokens.css § Print band).
  ...Array.from({ length: 12 }, (_, i) => ({ old: `print-cat-${i + 1}-fill`, new: `print-cat-${i + 1}-pale` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `print-cat-${i + 1}-mark`, new: `print-cat-${i + 1}-edge` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `print-cat-${i + 1}-ink`, new: `print-cat-${i + 1}-text` })),
  { old: 'print-cat-on-fill', new: 'print-on-cat-pale' },
  { old: 'print-cat-on-mark', new: 'print-on-cat-edge' },
  // The inverse page and the inks on it (names.md § Surfaces and text).
  { old: 'surface-inverse', new: 'bg-inverse' },
  { old: 'print-surface-inverse', new: 'print-bg-inverse' },
  { old: 'on-dark-primary', new: 'on-bg-inverse' },
  { old: 'on-dark-secondary', new: 'on-bg-inverse-secondary' },
  { old: 'on-dark-ghost', new: 'on-bg-inverse-ghost' },
  { old: 'on-dark-watermark', new: 'on-bg-inverse-watermark' },
  { old: 'on-inverse-muted', new: 'on-bg-inverse-muted' },
  // Status: the variant after the role (names.md § Status). `--mute-mark` has no vivid.
  ...STATUS_FILLS.map((s) => ({ old: `${s}-vivid-mark`, new: `${s}-mark-vivid` })),
  ...['warn', 'fail'].map((s) => ({ old: `${s}-signal-mark`, new: `${s}-signal` })),
  // Code: no other token ends in `-fg`.
  { old: 'code-inline-fg', new: 'code-inline' },
  // Status inks and edges: the ink ON a surface is `--on-{surface}`, and an edge needs no `-mark` (names.md § Status).
  // `--mute` has no vivid register, so it has no vivid edge.
  ...STATUS.map((s) => ({ old: `${s}-on-mark`, new: `on-${s}-mark` })),
  ...STATUS.map((s) => ({ old: `${s}-edge-mark`, new: `${s}-edge` })),
  ...STATUS_FILLS.map((s) => ({ old: `${s}-vivid-edge-mark`, new: `${s}-vivid-edge` })),
  // The ramp anchor the word cloud's lightest tier read is the first text tier now (THEME 1.0 §4.1); the rest of the
  // old ten-stop ramp has no successor (DROPPED_1_0).
  { old: 'seq-500', new: 'seq-text-1' },
  { old: 'print-seq-500', new: 'print-seq-text-1' },
];

// ── The crosswalk: { old, new } pairs (the complete historical map) ───────────
const PAIRS = [
  // categorical (group 5): pale fill, deep mark, on-fill / on-mark ink. Each points at its 1.0 name (the token system's
  // T6, below), so an old deck lands on today's names in one pass.
  ...Array.from({ length: 12 }, (_, i) => ({ old: `c${i + 1}-light`, new: `cat-${i + 1}-pale` })),
  ...Array.from({ length: 12 }, (_, i) => ({ old: `c${i + 1}-dark`, new: `cat-${i + 1}-edge` })),
  { old: 'c-ink-light', new: 'on-cat-pale' },
  { old: 'c-ink-dark', new: 'on-cat-edge' },

  // diagram-structural (group 2)
  { old: 'c-stroke', new: 'mermaid-stroke' },
  { old: 'c-line', new: 'mermaid-line' },
  { old: 'c-accent-warm', new: 'mermaid-accent-warm' },

  // diagram lifecycle / annotation (group 3)
  { old: 'c-warm-light', new: 'mermaid-active' },
  { old: 'c-warm-dark', new: 'mermaid-active-mark' },
  { old: 'c-cool-light', new: 'mermaid-done' },
  { old: 'c-cool-dark', new: 'mermaid-done-mark' },
  { old: 'c-alarm-dark', new: 'mermaid-critical-mark' },
  { old: 'c-alarm', new: 'mermaid-critical' },
  { old: 'c-mark', new: 'mermaid-today' },
  { old: 'c-note', new: 'mermaid-note' },

  // surfaces / scheme (group 4). The group's `--dark-*` → `--scheme-dark-*` pairs left with THEME 1.0, which dropped the
  // `--scheme-dark-*` inputs (a theme writes its dark values inside `light-dark()`): a pair may not point at a name
  // that no longer exists, and `--dark-bg` is ordinary enough to be an author's own token.
  { old: 'bg-dark', new: 'bg-inverse' },

  // sequential ramp (group 1): --scale-500 was the anchor, the word cloud's first text tier since THEME 1.0. The other
  // nine stops have no successor: their --seq-50..900 heirs are retired too (DROPPED_1_0), and a pair may not point at
  // a retired name, so flip leaves a pre-1.0 --scale-N in place, as it leaves --dark-* (group 4).
  { old: 'scale-500', new: 'seq-text-1' },

  // syntax roles (2026-10-15): the `--hljs-*` tokens named a library; the code plugin maps every
  // highlight.js class onto a ROLE instead (engineering/decisions/2026-10-15-code-plugin.md §5).
  ...Object.entries({
    comment: 'comment', keyword: 'keyword', built_in: 'builtin', number: 'number', literal: 'constant',
    string: 'string', title: 'entity', type: 'type', variable: 'variable', params: 'parameter',
    tag: 'markup', punctuation: 'punctuation',
  }).map(([from, to]) => ({ old: `hljs-${from}`, new: `syntax-${to}` })),

  ...PAIRS_1_0,
];

/**
 * DROPPED_1_0: tokens THEME 1.0 removed with no successor. Nothing to rename them to, so lint only warns
 * (`dropped-token`): a theme or deck that still reads one paints nothing there.
 */
const DROPPED_1_0 = [
  'bg-warm-mid',
  // The dark-scheme inputs: a theme writes its dark values inside `light-dark()` (spec/PALETTE-1.0.md §4.2).
  ...['bg', 'bg-alt', 'border', 'text-heading', 'text-body', 'text-display', 'text-secondary', 'text-label', 'text-muted', 'muted-mark']
    .map((t) => `scheme-dark-${t}`),
  // The old ten-stop ramp the base derived from --seq-500 (its anchor became --seq-text-1, PAIRS_1_0) and its poles.
  ...[50, 100, 200, 300, 400, 600, 700, 800, 900].map((n) => `seq-${n}`),
  'seq-pole-low', 'seq-pole-high',
  // The heatmap's stop positions and inks, on the slide and in the print band: the heatmap paints --seq-N / --on-seq-N.
  ...[1, 2, 3, 4, 5].flatMap((n) => [`heatmap-step${n}`, `heatmap-step${n}-ink`, `print-heatmap-step${n}`, `print-heatmap-step${n}-ink`]),
];

/**
 * SPLITS: one old token whose job became two. The old name STAYS (it keeps one of the jobs), so it is not a rename and
 * cannot be a PAIR: a pair's old name is retired, and declaring it fails the ownership gate. `--on-mark` was the ink on
 * every solid; since T6 it inks the status solids and `--on-cat` inks the category solids and the neutral. A theme
 * written before the split declares `--on-mark` only, so the migration declares `--on-cat` beside it at the same value,
 * which paints what the theme painted before.
 */
const SPLITS = [
  { from: 'on-mark', also: 'on-cat' },
];

/**
 * Flip a THEME stylesheet to today's names: rename every `--old` (definition AND reference) to `--new`, and apply
 * SPLITS. The rewrite is lib/tokens/migrate.js, the same code `lattice lint --fix` runs: it reads the CSS through the
 * tokenizer, so a comment or a string is never touched and `--c1-light` never touches `--c10-light`.
 */
function flipTheme(css) {
  return migrate(css, { kind: 'css', pairs: PAIRS, splits: SPLITS }).text;
}

/** Apply SPLITS alone (migrate.js § THE SPLIT): `--on-cat` beside each `--on-mark`, unless the text declares `--on-cat`. */
function splitTheme(css) {
  return migrate(css, { kind: 'css', splits: SPLITS, rename: false }).text;
}

/**
 * Flip ANY stylesheet (engine or theme) to the new-canonical system: rename
 * every old name to new (so every `var(--old)` consumer in mermaid.css /
 * component CSS and any derivation off an old name follow), then drop the
 * declarations that thereby became self-referential — the phase blocks'
 * forward aliases `--new: var(--old)` rename to `--new: var(--new)` and are
 * removed. The result reads the new names end-to-end and resolves identically
 * to the current system (asserted by test/unit/tokens/crosswalk.test.js).
 * Idempotent on already-new tokens (status, --chart-cat-*) — they aren't in the
 * crosswalk, so they're untouched.
 */
function flip(css) {
  return flipTheme(css).replace(/--([a-z0-9-]+)\s*:\s*var\(\s*--\1\s*\)\s*;?/gi, '');
}

module.exports = { PAIRS, PAIRS_1_0, DROPPED_1_0, SPLITS, flipTheme, splitTheme, flip };
