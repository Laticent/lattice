/**
 * test/helpers/lint-titles.js — what the title rules' tests share (`title-missing`, `title-marks`, both in
 * lib/authoring/slide-titles.js): the lint core with the shipped components' vocabulary, a deck built from slides,
 * and one rule's findings.
 */
const path = require('node:path');
const core = require('../../lib/authoring/lint-core.js');
const { buildVocab } = require('../../lib/authoring/lint');
const { loadAll } = require('../../lib/components');

const vocab = buildVocab(loadAll(path.join(__dirname, '../../lib/components')));

/** A deck of `slides`, behind an indaco front matter. */
const deck = (...slides) => `---\ntheme: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;

/** The findings of `rule` alone on `src`. */
const findingsOf = (rule) => (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === rule);

module.exports = { core, vocab, deck, findingsOf };
