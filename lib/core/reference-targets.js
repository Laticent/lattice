'use strict';
const MarkdownIt = require('markdown-it');

// A bare CommonMark parser for `referenceTargets`: a link reference definition is core
// CommonMark, and none of the engine's plugins changes how one is read.
let referenceParser = null;
/**
 * The target of every link reference definition in `markdown` (`[label]: target`), used or
 * not, as markdown-it normalizes it. A definition that renders nothing where it is written
 * still resolves an image elsewhere in the document, and the FIRST definition of a label
 * wins — so a component's sample slide inserted into a deck can hand the deck's own
 * `![logo]` a remote target. The package gallery gate refuses on any remote one
 * (lib/cli/gallery-gate.js, docs/.../library/gallery-gate.ts).
 * @param {string} markdown
 * @returns {string[]}
 */
function referenceTargets(markdown) {
  if (!referenceParser) referenceParser = new MarkdownIt('commonmark');
  const env = {};
  referenceParser.parse(String(markdown ?? ''), env);
  return Object.values(env.references || {}).map((r) => r.href);
}

module.exports = { referenceTargets };
