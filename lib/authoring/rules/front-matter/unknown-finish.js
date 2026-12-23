// `deck/unknown-finish`: a `finish:` word that is no finish name, strength or mask, or a second word on an axis already
// set (engineering/decisions/2026-12-16-vocabulary-rename.md §3.3). Not a row of ./index.js: the key takes up to three
// words, one per axis, so a line can carry more than one finding. The reading is ./finish-words.js, which lint-core's
// `unknown-finish` reads too, so the messages and hints are lint-core's by construction. The line is the register's
// `pick: 'loose'` (./register-value.js): the last column-0 `finish:` line, else the first indented one.
//
// Pure and fs-free: the Studio bundles the ruleset.

const { editsFix } = require('@laticent/squadra/runtime');
const { finishValueOf, finishWordIssues } = require('./finish-words');

/** Where `word` (lower-cased) sits in `text` at or after `from`, case-insensitively, as a whole word, or -1. */
function wordAt(text, word, from) {
  const low = text.toLowerCase();
  const sep = (c) => c === undefined || c === ' ' || c === '\t' || c === ',' || c === '[' || c === ']' || c === '"' || c === "'";
  for (let i = low.indexOf(word, from); i >= 0; i = low.indexOf(word, i + 1)) {
    if (sep(low[i - 1]) && sep(low[i + word.length])) return i;
  }
  return -1;
}

const rule = {
  id: 'deck/unknown-finish',
  language: 'lattice-deck',
  severity: 'warning',
  summary: 'A `finish:` word that is no finish name, strength or mask, or a second word on one axis.',
  examples: 'front-matter/unknown-finish.fixtures.md',
  legacy: 'unknown-finish',
  reads: { vocab: ['finishNames', 'finishAxisNames'] },
  fixable: true,
  budget: { ops: 20_000 },
  visit: {
    'front-matter'(node, ctx) {
      const named = node.kids.filter((k) => k.kind === 'fm-key' && k.attrs.name === 'finish');
      const key = named.findLast((k) => k.attrs.top) ?? named[0];
      if (!key) return;
      const written = ctx.raw(key.parts.value);
      let from = 0;
      for (const { word, message, hint, near } of finishWordIssues(finishValueOf(written), ctx.vocab('finishNames'), ctx.vocab('finishAxisNames'))) {
        const at = wordAt(written, word, from);
        if (at >= 0) from = at + word.length;
        const span = at >= 0 ? { from: key.parts.value.from + at, to: key.parts.value.from + at + word.length } : { from: key.from, to: key.to };
        const fixes = near && at >= 0 ? [editsFix(`Write \`${near}\`.`, [{ op: 'replace', span, text: near }])] : undefined;
        ctx.report({ span, message, hint, fixes, data: near ? { didYouMean: near } : undefined });
      }
    },
  },
};

module.exports = { rule };
