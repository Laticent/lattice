// The two gates (lib/core/positional-gate.js): the engine's narrow one, and the host's, which also loads the rewrite for a
// neighbor rule so the linter names it in the browser as the CLI does.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { wantsPositional, readsPositional } = require('../../../lib/core/positional-gate.js');

const deck = (css) => `---\nstyle: |\n  ${css}\n---\n\n# One\n`;

test('a positional rule passes both gates', () => {
  assert.equal(wantsPositional(deck('section:nth-of-type(2) h1 { color: red }')), true);
  assert.equal(readsPositional(deck('section:nth-of-type(2) h1 { color: red }')), true);
});

test('a neighbor rule passes only the host gate: the engine has nothing to do for it', () => {
  for (const css of ['section + section h1 { color: red }', 'section ~ section p { color: red }', 'section:has(+ section) h1 { color: red }']) {
    assert.equal(wantsPositional(deck(css)), false, css);
    assert.equal(readsPositional(deck(css)), true, css);
  }
});

test('a deck with no CSS of its own passes neither', () => {
  assert.equal(readsPositional('# One + two ~ three\n\n---\n\n# section\n'), false);
});
