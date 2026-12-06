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
 * The atomic typed BLOCKS in a source (math's `$$…$$`), as `[firstLine, endLine, plugin]` (0-based, end exclusive), in
 * order: the lines a replace must not touch.
 * @param {string} source
 * @returns {Array<[number, number, string]>}
 */
export function opaqueBlockLines(source) {
  const src = String(source ?? '');
  if (!src) return [];
  blockMd ??= parserFor('block');
  found = [];
  try {
    blockMd.parse(src, {});
    return found.sort((a, b) => a[0] - b[0]);
  } finally {
    found = null;
  }
}
