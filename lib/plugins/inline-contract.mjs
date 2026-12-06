/**
 * lib/plugins/inline-contract.mjs — the source ranges an editing surface must treat as ONE UNIT (spec/LPM.md §3.5; the
 * manifest's `atomic`): math's `$…$` and `$$…$$` today. Find and replace finds a match inside one but never writes into
 * it, and an editor draws it as one node. Built from the plugins' own rules, installed by the host at their declared
 * anchors (./host-grammar.mjs `installGrammar`), on a CommonMark parser, so a surface agrees with the render about where
 * a span starts and ends (HARD RULE #1) and writes no scanner of its own: a price like `$5M-$6M` stays text because the
 * rule says so, and a `$` inside a code span is code because the parser says so.
 *
 * Pure and browser-safe: markdown-it and the generated grammar table, nothing else.
 */
import MarkdownIt from 'markdown-it';
import { installGrammar } from './host-grammar.mjs';

let found = null; // the ranges the parse in progress records; one parse at a time (synchronous)
let inlineMd = null;
let blockMd = null;

const atomic = (rule) => rule.atomic === true;

/** A CommonMark parser with every atomic rule of `kind` installed, each recording what it consumed. */
function parserFor(kind) {
  const md = new MarkdownIt('commonmark', { html: false });
  installGrammar(md, {
    kinds: [kind],
    only: atomic,
    wrap: (run, { plugin, token }) => ({
      name: `opaque_${token}`,
      run: kind === 'inline'
        ? (state, silent) => {
            const from = state.pos;
            const ok = run(state, silent);
            if (ok && !silent && found) found.push([from, state.pos, plugin]);
            return ok;
          }
        : (state, startLine, endLine, silent) => {
            const ok = run(state, startLine, endLine, silent);
            if (ok && !silent && found) found.push([startLine, state.line, plugin]);
            return ok;
          },
    }),
  });
  return md;
}

/**
 * The atomic typed spans in one line of prose, as `[start, end, plugin]` character ranges, in order. A span inside a
 * code span or an escape is not one, exactly as the render reads it.
 * @param {string} text
 * @returns {Array<[number, number, string]>}
 */
export function opaqueInlineRanges(text) {
  const src = String(text ?? '');
  if (!src) return [];
  inlineMd ??= parserFor('inline');
  found = [];
  try {
    inlineMd.parseInline(src, {});
    return found.sort((a, b) => a[0] - b[0]);
  } finally {
    found = null;
  }
}

/**
 * The LINES of a source an atomic typed span covers, as `[firstLine, endLine, plugin]` (0-based, end exclusive), in order:
 * the lines a replace must not touch. Two shapes, both as the render reads them: an atomic BLOCK (math's `$$…$$` on lines
 * of its own), and an atomic INLINE span that runs over more than one line of a paragraph. The second is what a `$$`
 * block becomes when it cannot open a block, right after a paragraph line or inside a list item's paragraph: the render
 * draws it as inline math across the lines (the inversion review on #3864), so its lines are protected too.
 * @param {string} source
 * @returns {Array<[number, number, string]>}
 */
export function opaqueBlockLines(source) {
  const src = String(source ?? '');
  if (!src) return [];
  blockMd ??= parserFor('block');
  inlineMd ??= parserFor('inline');
  const out = [];
  found = [];
  let tokens;
  try {
    tokens = blockMd.parse(src, {});
    out.push(...found);
  } finally {
    found = null;
  }
  for (const t of tokens) {
    if (t.type !== 'inline' || !t.map || !t.content.includes('\n')) continue;
    found = [];
    try {
      inlineMd.parseInline(t.content, {});
      for (const [a, z, plugin] of found) {
        const first = t.map[0] + lineOf(t.content, a);
        const last = t.map[0] + lineOf(t.content, Math.max(a, z - 1));
        if (last > first) out.push([first, last + 1, plugin]);
      }
    } finally {
      found = null;
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** How many line breaks come before offset `at` in `text`. */
function lineOf(text, at) {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) n += 1;
  return n;
}
