/**
 * Unit: lib/core/front-matter-groups.js keyGroups — the one reader of a front-matter body's top-level keys, shared by
 * the Marp-bundle exporter, the runtime's merge, the settings-block fold, the legend and the Compose paste merge.
 * A list at its key's own column split wrong before 2026-11-16 (PR #3234); an apostrophe must open nothing.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { keyGroups } = require('../../../lib/core/front-matter-groups');

const keys = (yaml) => keyGroups(yaml).groups.map((g) => g.key);
const rejoin = (yaml) => {
  const { groups, tail } = keyGroups(yaml);
  return [...groups.map((g) => g.text), ...(tail ? [tail] : [])].join('\n');
};

describe('keyGroups', () => {
  test('a list written at the key’s own column stays with its key', () => {
    const { groups } = keyGroups('class:\n- lead\n- dark\npalette: x');
    assert.deepEqual(groups, [
      { key: 'class', text: 'class:\n- lead\n- dark' },
      { key: 'palette', text: 'palette: x' },
    ]);
  });

  // The checker on 31c16ce9: tracking an open quote let one apostrophe swallow every key after it, in the Marp
  // bundle split and the legend. A quoted value continued at column 0 is a shape Marp rejects anyway.
  test('an apostrophe or an unclosed quote opens nothing: every later key is its own', () => {
    assert.deepEqual(keys("title: 'Tis the season\nmode: dark\nfinish: velvet\nclass: lead"), ['title', 'mode', 'finish', 'class']);
    assert.deepEqual(keys('title: "Q3 review\nclass: no-callout'), ['title', 'class']);
  });

  test('a quoted value continued on an INDENTED line stays with its key', () => {
    assert.deepEqual(keys('title: "Q3 review,\n  agenda part two"\npalette: indaco'), ['title', 'palette']);
  });

  test('keys with no space after the colon, dots and a dollar sign are keys; a trailing comment is the tail', () => {
    const { groups, tail } = keyGroups('palette:cuoio\nx.y: 1\n$schema: ./s.json\n# keep me');
    assert.deepEqual(groups.map((g) => g.key), ['palette', 'x.y', '$schema']);
    assert.equal(tail, '# keep me');
  });

  test('joining the groups and the tail gives the input back', () => {
    for (const yaml of [
      'class:\n- lead\n- dark\npalette: x',
      "title: 'Tis the season\nmode: dark",
      'lenses:\n  a:\n    x: 1\n\n  b:\n    y: 2\npalette: x',
      '# head\npalette: x\n# between\nstyle: |\n  h1 { color: #111; }\n\n# tail',
    ]) assert.equal(rejoin(yaml), yaml);
  });
});

// The callers the checker on 31c16ce9 measured: an apostrophe in a title must not move other keys out of reach.
describe('keyGroups callers: an apostrophe in a value', () => {
  test('the Marp bundle still moves the Lattice keys into the settings block', () => {
    const { withBundleFrontMatter } = require('../../../lib/export/bundle-front-matter.js');
    const out = withBundleFrontMatter("---\ntitle: 'Tis the season\nmode: dark\nfinish: velvet\nclass: lead\n---\n\n# Hi\n");
    const block = /<script type="application\/lattice-settings">\n([\s\S]*?)<\/script>/.exec(out);
    assert.ok(block, 'a settings block is written');
    assert.match(block[1], /^mode: dark$/m);
    assert.match(block[1], /^class: lead$/m);
  });

  test('the legend reads a `class:` after an unclosed quote, as the engine does', () => {
    const { calloutsOff } = require('../../../lib/core/legend.js');
    assert.equal(calloutsOff({ frontMatter: 'title: "Q3 review\nclass: no-callout' }), true);
  });
});

// The checker on cc4e3754: once keyGroups saw a column-0 `class:` list, the legend read `no-callout` from it while the
// engine, which applies no YAML list under `class:`, still drew the callouts. The legend now reads the class the way the
// engine does; this pins the two together on every shape.
describe('calloutsOff agrees with the engine about the deck class', () => {
  const { createEngine } = require('../../../lib/engine');
  const { calloutsOff } = require('../../../lib/core/legend.js');
  for (const [label, fm] of [
    ['a string', 'class: no-callout'],
    ['a list at the key column', 'class:\n- no-callout'],
    ['an indented list', 'class:\n  - no-callout'],
    ['no class', 'palette: indaco'],
  ]) {
    test(label, () => {
      const { html } = createEngine().render(`---\n${fm}\n---\n\n# A\n`, 'indaco');
      const stamped = /<section[^>]*class="[^"]*\bno-callout\b/.test(html);
      assert.equal(calloutsOff({ frontMatter: fm }), stamped);
    });
  }
});
