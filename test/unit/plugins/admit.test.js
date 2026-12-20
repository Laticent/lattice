/**
 * What loads a plugin (engineering/decisions/2026-09-27-plugin-system.md §9 decision 6): the
 * default set, the deck's front-matter `plugins:` import list, and the plugins a slide class the
 * deck uses requires — and nothing else. lib/plugins/host-grammar.mjs `admitPlugins` decides it;
 * lib/core/deck-plugins.mjs reads and writes the list.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { admitPlugins, activePlugins, withoutEmbedded, DEFAULT_PLUGINS } = require('../../../lib/plugins/host-grammar.mjs');
const { deckPluginList, writeDeckPlugins, deckClassTokens } = require('../../../lib/core/deck-plugins.mjs');
const { createEngine } = require('../../../lib/engine');
const { charReads } = require('../../helpers/work-count');
const { assertLinearRegexes } = require('../../helpers/regex-trace');
const { bakeDeck } = require('../../../lib/plugins/host-bake.js');

// The plugins a deck loads BY A ROUTE: less `meta`, which is embedded like `pills` (its own tests are below).
const names = (admission) => admission.active.filter((g) => g.name !== 'meta').map((g) => g.name);
/** The embedded plugins a route lists, in admission order (`meta` is filtered out above). */
// The embedded plugins, in admission order: pills (2026-10-17-pills-plugin.md § 4.5), then checks, which requires it
// (2026-10-18-checks.md §12 decision 3).
const EMBEDDED = ['pills', 'checks'];

describe('the plugins: import list — reader', () => {
  for (const [label, fm] of [
    ['a flow sequence', 'plugins: [math, mermaid]'],
    ['a comma scalar', 'plugins: math, mermaid'],
    ['a space scalar', 'plugins: math mermaid'],
    ['quoted items and a comment', `plugins: ["math", 'mermaid']  # the two I use`],
    ['a block sequence', 'plugins:\n  - math\n  - mermaid'],
    ['a column-0 block sequence', 'plugins:\n- math\n- mermaid'],
  ]) {
    it(`reads ${label}`, () => {
      assert.deepEqual(deckPluginList(`---\npalette: indaco\n${fm}\nsize: 4:3\n---\n\n# Hi\n`), ['math', 'mermaid']);
    });
  }

  it('reads nothing from a deck with no list, a nested key, or the body', () => {
    assert.deepEqual(deckPluginList('# Hi\n\nplugins: [math]\n'), []);
    assert.deepEqual(deckPluginList('---\nmeta:\n  plugins: [math]\n---\n# Hi\n'), []);
    assert.deepEqual(deckPluginList('---\nplugins:\n---\n# Hi\n'), []);
  });

  it('reads a CRLF deck', () => {
    assert.deepEqual(deckPluginList('---\r\nplugins: [math]\r\n---\r\n# Hi\r\n'), ['math']);
  });
});

describe('the plugins: import list — writer', () => {
  it('adds the key to existing front matter, and front matter to a deck with none', () => {
    assert.equal(writeDeckPlugins('---\npalette: indaco\n---\n\n# Hi\n', ['math']), '---\npalette: indaco\nplugins: [math]\n---\n\n# Hi\n');
    assert.equal(writeDeckPlugins('# Hi\n', ['math', 'mermaid']), '---\nplugins: [math, mermaid]\n---\n\n# Hi\n');
  });

  it('replaces any spelling with one line, block-sequence items included', () => {
    const src = '---\nplugins:\n  - math\n  - anima\n\npalette: indaco\n---\n# Hi\n';
    assert.equal(writeDeckPlugins(src, ['math']), '---\nplugins: [math]\n\npalette: indaco\n---\n# Hi\n');
  });

  it('removes the key — and the front matter when nothing else is in it', () => {
    assert.equal(writeDeckPlugins('---\npalette: indaco\nplugins: [math]\n---\n# Hi\n', []), '---\npalette: indaco\n---\n# Hi\n');
    assert.equal(writeDeckPlugins('---\nplugins: [math]\npalette: indaco\n---\n# Hi\n', []), '---\npalette: indaco\n---\n# Hi\n');
    assert.equal(writeDeckPlugins('---\nplugins: [math]\n---\n# Hi\n', []), '# Hi\n');
    assert.equal(writeDeckPlugins('# Hi\n', []), '# Hi\n');
  });

  it("keeps a CRLF deck's line endings", () => {
    assert.equal(writeDeckPlugins('---\r\npalette: indaco\r\n---\r\n# Hi\r\n', ['math']), '---\r\npalette: indaco\r\nplugins: [math]\r\n---\r\n# Hi\r\n');
  });

  it('round-trips through the reader', () => {
    for (const list of [['math'], ['anima', 'function-plot', 'math', 'mermaid'], []]) {
      assert.deepEqual(deckPluginList(writeDeckPlugins('---\npalette: indaco\n---\n# Hi\n', list)), list);
    }
  });
});

describe('the plugins: register — every YAML spelling, and no orphaned lines (HARD RULE #25 red team, E0)', () => {
  for (const [label, fm, list] of [
    ['a multi-line flow list', 'plugins: [math,\n  mermaid]', ['math', 'mermaid']],
    ['a commented block sequence', 'plugins:\n  # the two I use\n  - math\n  - mermaid', ['math', 'mermaid']],
    ['a quoted scalar', 'plugins: "math, mermaid"', ['math', 'mermaid']],
    ['a block scalar', 'plugins: >\n  math mermaid', ['math', 'mermaid']],
    ['a null', 'plugins: ~', []],
  ]) {
    it(`reads ${label}, and the writer replaces every line of it`, () => {
      const src = `---\npalette: cuoio\n${fm}\ntitle: x\n---\n\n# Hi\n`;
      assert.deepEqual(deckPluginList(src), list);
      assert.equal(writeDeckPlugins(src, ['anima']), '---\npalette: cuoio\nplugins: [anima]\ntitle: x\n---\n\n# Hi\n');
      assert.equal(writeDeckPlugins(src, []), '---\npalette: cuoio\ntitle: x\n---\n\n# Hi\n');
    });
  }

  it("reads the engine's front matter, BOM included, and writes after the BOM", () => {
    assert.deepEqual(deckPluginList('\uFEFF---\nplugins: [math]\n---\n# Hi\n'), ['math']);
    assert.equal(writeDeckPlugins('\uFEFF# Hi\n', ['math']), '\uFEFF---\nplugins: [math]\n---\n\n# Hi\n');
    // A `--- ` opener (trailing space) is not front matter to the engine, so it is not to the writer.
    assert.deepEqual(deckPluginList('--- \nplugins: [math]\n---\n# Hi\n'), []);
  });

  it('stays linear on hostile input (each shape was quadratic or cubic in the first cut)', () => {
    // Work, not milliseconds (HARD RULE #32). The first cut took 5,099 / 1,289 / 20,800 ms on these. Two checks: every
    // regex each reader runs is linear by tools/regex-census.json, and the reader touches each character a bounded
    // number of times (2 to 11 today; the blank-line flood is the 11, a `split` and a trim per line).
    const work = (fn, input) => {
      const { reads, scanned } = charReads(() => assertLinearRegexes(() => fn(input)));
      return (reads + scanned) / input.length;
    };
    for (const [fn, input, what] of [
      [deckPluginList, `---\nplugins:\n${'\n'.repeat(40000)}  - x\n---\n`, 'blank lines in a block sequence'],
      [deckPluginList, `---\nplugins:\n  - a${' '.repeat(80000)}b\n---\n`, 'a long run of spaces in an item'],
      [deckClassTokens, `<!-- class: ${' '.repeat(4000)}x\n`, 'an unclosed class directive'],
      [deckClassTokens, `<!-- class:${' '.repeat(50)}`.repeat(400), 'many unclosed class directives'],
    ]) {
      const perChar = work(fn, input);
      assert.ok(perChar <= 32, `${what}: ${perChar.toFixed(1)} reads per character`);
    }
  });
});

describe('admitPlugins — the three routes', () => {
  it('the default set is every shipped plugin, and a deck that lists nothing loads all of it', () => {
    assert.deepEqual([...DEFAULT_PLUGINS].sort(), ['anima', 'avatars', 'callout', 'chart-family', 'checks', 'code', 'function-plot', 'icons', 'image', 'legend', 'math', 'mermaid', 'meta', 'pills', 'sparks', 'video']);
    const a = admitPlugins('# Hi\n');
    assert.deepEqual(a.off, []);
    assert.deepEqual(a.active.map((g) => g.name).sort(), [...DEFAULT_PLUGINS].sort());
  });

  it('with an empty default set, a plugin loads only when listed or required by a class (and the embedded checks and pills always load)', () => {
    // `checks` and `pills` are embedded: admitted before every route, so even an empty default set loads them.
    const noPills = (a) => names(a).filter((n) => !EMBEDDED.includes(n));
    assert.deepEqual(names(admitPlugins('# Hi $x$\n', { defaults: [] })), EMBEDDED);
    assert.deepEqual(noPills(admitPlugins('---\nplugins: [math]\n---\n# Hi\n', { defaults: [] })), ['math']);
    assert.deepEqual(noPills(admitPlugins('<!-- @meta{layout=diagram} -->\n# Flow\n', { defaults: [] })), ['mermaid']);
    assert.deepEqual(noPills(admitPlugins('---\nclass: scene\n---\n# Flow\n', { defaults: [] })), ['anima']);
    // A pane renders as its component's class, so a pane marker is the component route too.
    assert.deepEqual(noPills(admitPlugins('<!-- @meta{pane=math} -->\n$$x^2$$\n', { defaults: [] })), ['math']);
    // A chart FILLS the chart family's `kernel` slot, and filling it is requiring it (phase F): no
    // chart manifest carries a `plugins` block, and the class still loads the family.
    assert.deepEqual(noPills(admitPlugins('<!-- @meta{layout=bar} -->\n## Revenue\n', { defaults: [] })), ['chart-family']);
    assert.deepEqual(noPills(admitPlugins('<!-- @meta{pane=gantt} -->\n- A `Q1`\n', { defaults: [] })), ['chart-family']);
    // A stray `<!--` quoted earlier (a code span, a fence) must not swallow a later directive: it
    // used to pair with the directive's `-->`, so the chart class was never read (red team).
    assert.deepEqual(noPills(admitPlugins('# Intro\n\nWrite `<!--` to open one.\n\n---\n\n<!-- _class: bar -->\n\n## G\n', { defaults: [] })), ['chart-family']);
    assert.deepEqual(noPills(admitPlugins('```html\n<!--\n```\n\n---\n\n<!-- _class: math -->\n', { defaults: [] })), ['math']);
  });

  it('the usage probe admits nothing: a deck that USES a plugin it never loads keeps it off', () => {
    const a = admitPlugins('# Hi\n\n```mermaid\ngraph LR; A-->B\n```\n', { defaults: [] });
    assert.deepEqual(a.off, ['anima', 'avatars', 'callout', 'chart-family', 'code', 'function-plot', 'icons', 'image', 'legend', 'math', 'mermaid', 'sparks', 'video']);
  });

  it('a loaded plugin loads what it requires, transitively; optional loads nothing', () => {
    const g = (name, requires = [], optional = []) => ({ name, requires, optional, syntax: {}, fences: {} });
    const grammar = [g('a'), g('b', ['a']), g('c', ['b'], ['d']), g('d')];
    const a = admitPlugins('---\nplugins: [c]\n---\n', { defaults: [], grammar, componentPlugins: {}, explain: true });
    assert.deepEqual(names(a), ['a', 'b', 'c']);
    assert.deepEqual(a.reasons.a, [{ kind: 'required', by: 'b' }]);
    assert.deepEqual(a.off, ['d']);
  });

  it('`meta` is embedded: no default set, switch or cascade turns it off, and it is never an error', () => {
    const active = (opts) => admitPlugins('# Hi\n', { explain: true, ...opts }).active.map((g) => g.name);
    assert.ok(active({ defaults: [] }).includes('meta'), 'an empty default set');
    assert.ok(active({ defaults: ['math'] }).includes('meta'), 'a narrowed default set');
    assert.ok(active({ disabled: ['meta'] }).includes('meta'), "the host's switch");
    assert.ok(activePlugins(['meta', 'math']).some((g) => g.name === 'meta'), 'activePlugins');
    assert.ok(!activePlugins(['meta', 'math']).some((g) => g.name === 'math'), 'the rest of the list still applies');
    const a = admitPlugins('---\nplugins: [meta]\n---\n', { defaults: [], disabled: ['meta'] });
    assert.deepEqual(a.off.includes('meta'), false);
    assert.deepEqual(a.unknown, []);
    assert.deepEqual(withoutEmbedded(['meta', 'math']), ['math']);
    assert.deepEqual(admitPlugins('# Hi\n', { defaults: [], explain: true }).reasons.meta, [{ kind: 'embedded' }]);
  });

  it("the host's switch wins over every route", () => {
    const a = admitPlugins('---\nplugins: [math]\n---\n<!-- @meta{layout=math} -->\n', { disabled: ['math'] });
    assert.ok(!names(a).includes('math'));
    assert.ok(a.off.includes('math'));
  });

  it("the host's switch cascades to what requires it, even when that is listed", () => {
    const g = (name, requires = []) => ({ name, requires, optional: [], syntax: {}, fences: {} });
    const grammar = [g('a'), g('b', ['a']), g('c')];
    const a = admitPlugins('---\nplugins: [b]\n---\n', { disabled: ['a'], grammar, componentPlugins: {} });
    assert.deepEqual(names(a), ['c']);
    assert.deepEqual(a.off, ['a', 'b']);
  });

  it('warns — never admits — when a deck uses a plugin nothing loaded', () => {
    const deck = '# Hi $x$\n\n```mermaid\ngraph LR; A-->B\n```\n';
    assert.deepEqual(admitPlugins(deck).unloaded, [], 'the default set loads everything; the probe has nothing to say');
    const a = admitPlugins(deck, { defaults: [] });
    assert.deepEqual(a.unloaded.sort(), ['math', 'mermaid']);
    assert.deepEqual(names(a), EMBEDDED, 'only the embedded plugins load');
    assert.deepEqual(admitPlugins(deck, { disabled: ['math'] }).unloaded, [], "the host's own switch is not reported");
    assert.deepEqual(admitPlugins(deck, { defaults: [], disabled: ['math'] }).unloaded, ['mermaid'], 'listing cannot beat the switch, so it is not advised');
  });

  it('an EMBEDDED plugin is admitted first and nothing switches it off', () => {
    const grammar = [
      { name: 'core-ish', embedded: true, requires: [], optional: [], syntax: {}, fences: {}, detect: null },
      { name: 'extra', embedded: false, requires: [], optional: [], syntax: {}, fences: {}, detect: null },
    ];
    const at = (opts) => admitPlugins('# Hi\n', { grammar, componentPlugins: {}, ...opts });
    assert.deepEqual(names(at({ defaults: [] })), ['core-ish'], 'an empty default set still loads it');
    assert.deepEqual(names(at({ disabled: ['core-ish', 'extra'] })), ['core-ish'], "the host's switch cannot turn it off");
    assert.deepEqual(at({ disabled: ['core-ish'] }).off, [], 'and it is not reported off');
    assert.deepEqual(at({ defaults: [], explain: true }).reasons['core-ish'], [{ kind: 'embedded' }]);
    assert.deepEqual(at({ defaults: [], disabled: ['core-ish'] }).unloaded, []);
  });

  it('explains every route that admitted a plugin', () => {
    const { reasons } = admitPlugins('---\nplugins: [math]\n---\n<!-- @meta{layout=math} -->\n', { explain: true });
    assert.deepEqual(reasons.math, [{ kind: 'default' }, { kind: 'listed' }, { kind: 'component', component: 'math' }]);
  });

  it('reports a listed name no plugin has, and marks one that is not name-shaped', () => {
    const a = admitPlugins('---\nplugins: [math, mermiad, $x]\n---\n');
    assert.deepEqual(a.unknown, [{ name: 'mermiad', malformed: false }, { name: '$x', malformed: true }]);
  });

  it('reads class directives in every form, from the source', () => {
    assert.deepEqual(deckClassTokens('---\nclass: dark wide\n---\n<!-- @meta{layout=math} -->\n<!-- @meta{layout=diagram, carry} -->\n'), ['dark', 'wide', 'math', 'diagram']);
    assert.deepEqual(deckClassTokens('---\nclass: [dark, wide]\n---\n<!-- @meta{layout=math} -->\n'), ['dark', 'wide', 'math']);
  });
});

describe('admission on the render paths', () => {
  const MATH = '# Area\n\nThe area is $\\pi r^2$.\n';

  it('a deck that lists a default plugin renders byte-identical to one that does not', () => {
    const e = createEngine();
    const plain = e.render(`---\npalette: indaco\n---\n\n${MATH}`);
    const listed = e.render(`---\npalette: indaco\nplugins: [math, mermaid]\n---\n\n${MATH}`);
    assert.equal(listed.html, plain.html);
    assert.equal(listed.css, plain.css);
    assert.equal(listed.diagnostics, undefined);
  });

  it('the engine installs a plugin by each route, and only by a route', () => {
    const e = createEngine({ plugins: { defaults: [] } });
    assert.ok(!e.render(MATH).html.includes('katex'), 'not loaded: not default, not listed, no class');
    assert.ok(e.render(`---\nplugins: [math]\n---\n${MATH}`).html.includes('katex'), 'listed');
    assert.ok(e.render(`<!-- @meta{layout=math} -->\n${MATH}`).html.includes('katex'), 'required by the math class');
    assert.ok(!e.render(MATH).html.includes('katex'), 'the memoized parser does not leak the last deck\'s set');
  });

  it('a used plugin nothing loaded is a render diagnostic, so a narrowed default set is never silent', () => {
    const r = createEngine({ plugins: { defaults: [] } }).render(MATH);
    assert.ok(!r.html.includes('katex'));
    assert.deepEqual(r.diagnostics.map((d) => [d.id, d.plugin]), [['plugin/used-not-loaded', 'math']]);
    assert.equal(createEngine().render(MATH).diagnostics, undefined);
  });

  it('a listed name no plugin has is a render diagnostic, and the deck still renders', () => {
    const r = createEngine().render(`---\nplugins: [mermiad]\n---\n${MATH}`);
    assert.ok(r.html.includes('katex'));
    assert.deepEqual(r.diagnostics.map((d) => [d.id, d.plugin]), [['plugin/unknown-plugin', 'mermiad']]);
  });

  it('a listed name the HOST holds as data (a zip plugin) is not unknown: admission reports it as external, the engine says nothing, the lint stays quiet', () => {
    const deck = `---\nplugins: [gantt-plugin, mermiad]\n---\n${MATH}`;
    const a = admitPlugins(deck, { external: ['gantt-plugin'] });
    assert.deepEqual(a.external, ['gantt-plugin']);
    assert.deepEqual(a.unknown, [{ name: 'mermiad', malformed: false }], 'a typo is still unknown');
    assert.deepEqual(names(a), names(admitPlugins(deck)), 'an external name loads nothing in the grammar');
    const r = createEngine().render(deck, 'indaco', { externalPlugins: ['gantt-plugin'] });
    assert.deepEqual(r.diagnostics.map((d) => [d.id, d.plugin]), [['plugin/unknown-plugin', 'mermiad']]);
    assert.deepEqual(createEngine().render(deck).diagnostics.map((d) => d.plugin), ['gantt-plugin', 'mermiad'], 'without the host naming it, it is unknown, as before');
    const core = require('../../../lib/authoring/lint-core.js');
    const vocab = { names: new Set(), modifiers: new Set() };
    const lint = (v) => core.lintTextWith(deck, v).filter((f) => f.rule === 'unknown-plugin').map((f) => f.classToken);
    assert.deepEqual(lint({ ...vocab, externalPlugins: ['gantt-plugin'] }), ['mermiad']);
    assert.deepEqual(lint(vocab), ['gantt-plugin', 'mermiad']);
  });

  it('attributes after a zip plugin’s fence name are reported once, only for fences the host holds as data', () => {
    const core = require('../../../lib/authoring/lint-core.js');
    const src = '---\nplugins: [gantt-plugin]\n---\n\n## P\n\n```gantt title="Q3" {a=1}\nA 1\n```\n\n```gantt\nB 2\n```\n\n```js title="x"\nlet a;\n```\n';
    const vocab = { names: new Set(), modifiers: new Set(), externalPlugins: ['gantt-plugin'], externalFenceOf: { 'gantt-plugin': 'gantt' } };
    const hits = core.lintTextWith(src, vocab).filter((f) => f.rule === 'plugin-fence-attributes');
    assert.equal(hits.length, 1, 'only the fence with words after its name');
    assert.equal(hits[0].classToken, 'gantt');
    assert.match(hits[0].message, /title="Q3"/);
    assert.deepEqual(core.lintTextWith(src, { names: new Set(), modifiers: new Set() }).filter((f) => f.rule === 'plugin-fence-attributes'), [], 'a host with no such plugin says nothing');
    const unlisted = src.replace('plugins: [gantt-plugin]\n', '');
    assert.deepEqual(core.lintTextWith(unlisted, vocab).filter((f) => f.rule === 'plugin-fence-attributes'), [], 'an installed plugin the deck does not list draws nothing, so its attributes are not "ignored"');
  });

  it('the CLI bake runs only for an admitted plugin', () => {
    const ran = [];
    const bakers = [{ name: 'mermaid', load: () => ({ bake: (s) => { ran.push('mermaid'); return s; } }) }];
    const deck = '```mermaid\ngraph LR; A-->B\n```\n';
    bakeDeck(deck, {}, { bakers, defaults: [] });
    assert.deepEqual(ran, [], 'not admitted: used, but never loaded');
    bakeDeck(`---\nplugins: [mermaid]\n---\n${deck}`, {}, { bakers, defaults: [] });
    assert.deepEqual(ran, ['mermaid'], 'listed');
    bakeDeck(deck, {}, { bakers });
    assert.deepEqual(ran, ['mermaid', 'mermaid'], 'the default set');
  });
});

describe('the embedded set', () => { it('is pinned: adding a second embedded plugin is a decision, not a side effect', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', '..', '..', 'lib', 'plugins');
  const embedded = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, `${e.name}.manifest.json`)))
    .filter((e) => JSON.parse(fs.readFileSync(path.join(dir, e.name, `${e.name}.manifest.json`), 'utf8')).embedded === true)
    .map((e) => e.name)
    .sort();
  // checks joined by the owner's decision (engineering/decisions/2026-10-18-checks.md §12 decision 3).
  assert.deepEqual(embedded, ['checks', 'meta', 'pills']);
});
});
