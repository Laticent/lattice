/**
 * The plugin resolver (lib/plugins/resolve.js) and the host's install order
 * (lib/plugins/host-grammar.mjs), proven on SYNTHETIC plugins.
 *
 * The in-tree set has no dependency edge yet — math and function-plot are independent, and the
 * first real `requires` edges are the chart kernels on the family — so the failure arms are
 * proven here, where fixtures are exactly the right tool: each test builds the smallest plugin
 * set that must fail one way and checks the build names the plugin that caused it.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const MarkdownIt = require('markdown-it');

const { resolvePlugins, HOST_ANCHORS, TEXT_TERMINATORS } = require('../../../lib/plugins/resolve');

let host;
const grammarHost = () => (host ??= require('../../../lib/plugins/host-grammar.mjs'));

/** A minimal valid plugin: one inline rule on `trigger`, modules exporting exactly it. */
function plugin(name, { requires, optional, token = `${name}_tok`, trigger = '@', kind = 'inline', anchor, diagnostics, exports } = {}) {
  const syntax = { [token]: { kind, anchor: anchor || (kind === 'inline' ? { after: 'escape' } : { before: 'fence' }), triggers: [trigger], ...(kind === 'block' ? { scansAhead: false } : {}) } };
  return {
    folder: name,
    manifest: {
      type: 'plugin', format: 1, name, api: 1, title: name, description: name,
      ...(requires ? { requires } : {}), ...(optional ? { optional } : {}),
      contributes: { syntax, ...(diagnostics ? { diagnostics } : {}) },
    },
    exports: exports || { rules: [token], renderers: [token], detect: true },
  };
}

const expectError = (plugins, pattern, context) => {
  const { errors, order } = resolvePlugins(plugins, context);
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}; got:\n${errors.join('\n') || '(none)'}`);
  assert.deepEqual(order, [], 'a failed resolve must return no order');
};

describe('resolvePlugins — dependencies', () => {
  test('order is dependencies first, ties broken by name, optional counted when present', () => {
    const { errors, order } = resolvePlugins([
      plugin('zeta', { trigger: '%' }),
      plugin('beta', { requires: ['zeta'], trigger: '&' }),
      plugin('alpha', { optional: ['beta', 'absent'], trigger: '~' }),
    ]);
    assert.deepEqual(errors, []);
    assert.deepEqual(order, ['zeta', 'beta', 'alpha']);
  });
  test('a missing requirement fails by name; a missing optional one does not', () => {
    expectError([plugin('a', { requires: ['ghost'] })], /"a" requires "ghost", which is not installed/);
    assert.deepEqual(resolvePlugins([plugin('a', { optional: ['ghost'] })]).errors, []);
  });
  test('a cycle fails and names the path', () => {
    expectError([
      plugin('a', { requires: ['b'], trigger: '%' }),
      plugin('b', { optional: ['c'], trigger: '&' }),
      plugin('c', { requires: ['a'], trigger: '~' }),
    ], /cycle among: a → b → c → a/);
  });
  test('self-dependency and required-and-optional both fail', () => {
    expectError([plugin('a', { optional: ['a'] })], /"a" depends on itself/);
    expectError([plugin('a', { trigger: '%' }), plugin('b', { requires: ['a'], optional: ['a'] })], /both required and optional/);
  });
  test('a duplicate name, a folder that disagrees, an unknown api', () => {
    expectError([plugin('a'), plugin('a')], /"a" is declared twice/);
    expectError([{ ...plugin('a'), folder: 'b' }], /lives in folder "b"/);
    const future = plugin('a');
    future.manifest.api = 2;
    expectError([future], /written for api 2, and this Lattice implements api 1\.0: it needs a newer Lattice/);
  });
});

describe('resolvePlugins — the manifest and the modules agree one-to-one', () => {
  test('a declared token with no rule, or no renderer, fails', () => {
    expectError([plugin('a', { exports: { rules: [], renderers: ['a_tok'], detect: true } })], /declares syntax "a_tok" but its syntax rule exports none/);
    expectError([plugin('a', { exports: { rules: ['a_tok'], renderers: [], detect: true } })], /declares syntax "a_tok" but its renderer exports none/);
  });
  test('an exported rule the manifest does not declare fails', () => {
    expectError([plugin('a', { exports: { rules: ['a_tok', 'stray'], renderers: ['a_tok'], detect: true } })], /exports syntax rule "stray" that its manifest does not declare/);
  });
  test('syntax with no detect() fails', () => {
    expectError([plugin('a', { exports: { rules: ['a_tok'], renderers: ['a_tok'], detect: false } })], /exports no detect/);
  });
});

describe('resolvePlugins — scansAhead', () => {
  const block = (scansAhead) => {
    const p = plugin('b', { kind: 'block' });
    const rule = p.manifest.contributes.syntax.b_tok;
    if (scansAhead === undefined) delete rule.scansAhead;
    else rule.scansAhead = scansAhead;
    return p;
  };
  test('a block rule must say whether it reads ahead', () => {
    assert.match(resolvePlugins([block(undefined)]).errors.join('\n'), /must declare scansAhead/);
  });
  test('false and a valid pattern are both accepted', () => {
    assert.deepEqual(resolvePlugins([block(false)]).errors, []);
    assert.deepEqual(resolvePlugins([block('^\\$\\$')]).errors, []);
  });
  test('an invalid pattern is refused', () => {
    assert.match(resolvePlugins([block('(')]).errors.join('\n'), /not a valid pattern/);
  });
});

describe('resolvePlugins — syntax claims', () => {
  test('an anchor must be a host rule, never another plugin\'s', () => {
    expectError([plugin('a', { anchor: { after: 'b_tok' } }), plugin('b', { trigger: '%' })], /anchors syntax "a_tok" after "b_tok", which is not a host inline rule/);
  });
  test('two plugins on one trigger in one ruler fail, naming both', () => {
    expectError([plugin('a', { trigger: '@' }), plugin('b', { trigger: '@' })], /"a" and "b" both claim the inline trigger "@"/);
  });
  test('one trigger in DIFFERENT rulers is fine', () => {
    const { errors } = resolvePlugins([plugin('a', { trigger: '@' }), plugin('b', { trigger: '@', kind: 'block' })]);
    assert.deepEqual(errors, []);
  });
  test('two plugins emitting one token type fail', () => {
    expectError([plugin('a', { token: 'shared', trigger: '%' }), plugin('b', { token: 'shared', trigger: '&' })], /both emit token "shared"/);
  });
  test('an inline trigger the text rule swallows is refused', () => {
    expectError([plugin('a', { trigger: 'x' })], /on "x", which markdown-it's text rule consumes/);
  });
  test('only a block may be opaque', () => {
    const p = plugin('a');
    p.manifest.contributes.syntax.a_tok.opaque = true;
    expectError([p], /marks inline syntax "a_tok" opaque/);
  });
});

describe('resolvePlugins — components that depend on plugins, and diagnostics', () => {
  test('a component\'s required plugin must exist', () => {
    // The dependency points from the component to the plugin.
    expectError([plugin('a')], /component "slide" requires plugin "ghost", which is not installed/, { components: [{ name: 'slide', requires: ['ghost'] }] });
    assert.deepEqual(resolvePlugins([plugin('a')], { components: [{ name: 'slide', requires: ['a'], uses: ['a'] }] }).errors, []);
  });
  test('a component whose gallery uses a plugin must declare it — required or optional', () => {
    expectError([plugin('a')], /component "slide"'s gallery uses the "a" plugin, but its manifest does not declare it/, { components: [{ name: 'slide', uses: ['a'] }] });
    assert.deepEqual(resolvePlugins([plugin('a')], { components: [{ name: 'slide', optional: ['a'], uses: ['a'] }] }).errors, []);
    // An optional dependency on a plugin that is not installed is allowed, as between plugins.
    assert.deepEqual(resolvePlugins([plugin('a')], { components: [{ name: 'slide', optional: ['ghost'] }] }).errors, []);
  });
  test('diagnostics are namespaced to their plugin', () => {
    expectError([plugin('a', { diagnostics: { 'b/oops': 'x' } })], /outside its own namespace "a\/"/);
  });
});

describe('resolvePlugins — vendored library copies', () => {
  /** A plugin owning one library copy, with the reader's facts about its vendor/ folder. */
  const owner = (exports) => {
    const p = plugin('lib', { exports: { rules: ['lib_tok'], renderers: ['lib_tok'], detect: true, ...exports } });
    p.manifest.payload = { lib: { from: 'npm:lib/dist/lib.min.js', vendored: { file: 'vendor/lib.min.js', version: '1.0.0', sha256: 'a'.repeat(64) }, global: 'lib', when: 'used' } };
    return p;
  };
  test('the copy the manifest records resolves', () => {
    // (The fixture carries no hydrate, which the resolver reports separately; this arm asks only
    // whether the copy's record holds.)
    const { errors } = resolvePlugins([owner({ vendored: { 'vendor/lib.min.js': 'a'.repeat(64) }, vendorFiles: ['vendor/lib.min.js'] })]);
    assert.deepEqual(errors.filter((e) => /vendor/.test(e)), []);
  });
  test('a missing copy is an error naming the refresh', () => {
    expectError([owner({ vendored: { 'vendor/lib.min.js': '' }, vendorFiles: [] })], /plugin "lib" vendors vendor\/lib\.min\.js, which is missing — run npm run vendor:plugins/);
  });
  test('a copy whose bytes drifted from the record is an error', () => {
    expectError([owner({ vendored: { 'vendor/lib.min.js': 'b'.repeat(64) }, vendorFiles: ['vendor/lib.min.js'] })], /plugin "lib"'s vendor\/lib\.min\.js does not match its manifest's sha256/);
  });
  test('a file in vendor/ that no payload names is an error: the source gates skip the folder', () => {
    expectError([owner({ vendored: { 'vendor/lib.min.js': 'a'.repeat(64) }, vendorFiles: ['vendor/lib.min.js', 'vendor/helper.js'] })], /plugin "lib" has vendor\/helper\.js, which no copy in its manifest vendors/);
  });
  // `vendor` holds the copies that are not the browser payload (a renderer's library, the bake's),
  // and a copy may be a whole directory, hashed as a tree (lib/core/payload-path.js treeSha).
  const withDir = (exports) => {
    const p = owner(exports);
    p.manifest.vendor = { page: { from: 'npm:cli/dist/', file: 'vendor/cli/', version: '1.0.0', sha256: 'c'.repeat(64) } };
    return p;
  };
  const both = { 'vendor/lib.min.js': 'a'.repeat(64), 'vendor/cli/': 'c'.repeat(64) };
  test('a `vendor` directory copy covers every file under it', () => {
    const { errors } = resolvePlugins([withDir({ vendored: both, vendorFiles: ['vendor/lib.min.js', 'vendor/cli/index.html', 'vendor/cli/assets/a.js'] })]);
    assert.deepEqual(errors.filter((e) => /vendor/.test(e)), []);
  });
  test('a `vendor` copy is held to its record like a payload\'s', () => {
    expectError([withDir({ vendored: { ...both, 'vendor/cli/': 'd'.repeat(64) }, vendorFiles: ['vendor/lib.min.js', 'vendor/cli/index.html'] })], /plugin "lib"'s vendor\/cli\/ does not match its manifest's sha256/);
    expectError([withDir({ vendored: { ...both, 'vendor/cli/': '' }, vendorFiles: ['vendor/lib.min.js'] })], /plugin "lib" vendors vendor\/cli\/, which is missing/);
  });
  test('a file beside a directory copy, not in it, is still undeclared', () => {
    expectError([withDir({ vendored: both, vendorFiles: ['vendor/lib.min.js', 'vendor/cli-extra.js'] })], /plugin "lib" has vendor\/cli-extra\.js, which no copy/);
  });
});

describe('resolvePlugins — extension points (phase F)', () => {
  /** A plugin offering one slot, with no syntax: what the chart family is. */
  const family = (name, slot = 'kernel', bucket = 'chart', block) => ({
    folder: name,
    manifest: {
      type: 'plugin', format: 1, name, api: 1, title: name, description: name,
      contributes: { extensionPoints: { [slot]: { ...(block ? { block } : {}), bucket, role: 'transform', entry: 'transformSection', description: 'x' } } },
    },
    exports: { hasDispatch: true },
  });
  const blocks = new Set(['kernel', 'name', 'plugins']);
  test('filling a slot is requiring its plugin: fills come back per component', () => {
    const r = resolvePlugins([family('charts')], { componentBlocks: blocks, components: [
      { name: 'bar', bucket: 'chart', blocks: ['name', 'kernel'] },
      { name: 'title', bucket: 'anchor', blocks: ['name'] },
    ] });
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.fills, { bar: ['charts'] });
  });
  test('a block declared outside the slot\'s bucket is an error naming both', () => {
    expectError([family('charts')], /component "hero" declares a `kernel` block, but the "charts" plugin's extension point "kernel" is filled from the "chart" bucket and this component is in "anchor"/,
      { componentBlocks: blocks, components: [{ name: 'hero', bucket: 'anchor', blocks: ['kernel'] }] });
  });
  test('one plugin per block, one slot per bucket — slot names are the plugin\'s own', () => {
    expectError([family('a'), family('b')], /plugins "a" and "b" both offer an extension point filled by the `kernel` block/, { componentBlocks: blocks });
    expectError([family('a'), family('b', 'renderer', 'chart', 'plugins')], /extension points "a.kernel" and "b.renderer" both claim the "chart" bucket/, { componentBlocks: blocks });
    // Two plugins may both call their slot `kernel` when they read different blocks.
    assert.deepEqual(resolvePlugins([family('a'), family('b', 'kernel', 'diagram', 'plugins')], { componentBlocks: blocks }).errors, []);
  });
  test('the plugin that offers a slot ships the dispatch that calls its fillers, and no other plugin does', () => {
    const lone = family('charts');
    lone.exports = {};
    expectError([lone], /plugin "charts" offers an extension point but has no charts\.dispatch\.js holding the code that calls its fillers/, { componentBlocks: blocks });
    const stray = plugin('a', { exports: { rules: ['a_tok'], renderers: ['a_tok'], detect: true, hasDispatch: true } });
    expectError([stray], /plugin "a" ships a\.dispatch\.js but offers no extension point/);
  });
  test('a slot\'s block must be an object block the component schema defines, or nothing could fill it', () => {
    expectError([family('a', 'renderer')], /extension point "renderer" is filled by the `renderer` block, which is not an object block the component manifest schema defines/, { componentBlocks: blocks });
    // `block` names it explicitly, and the fill reads that block.
    const r = resolvePlugins([family('a', 'renderer', 'chart', 'kernel')], { componentBlocks: blocks, components: [{ name: 'bar', bucket: 'chart', blocks: ['kernel'] }] });
    assert.deepEqual([r.errors, r.fills], [[], { bar: ['a'] }]);
  });
});

describe('host constants match the installed markdown-it', () => {
  test('HOST_ANCHORS are exactly markdown-it\'s own rule names', () => {
    const md = new MarkdownIt('commonmark');
    assert.deepEqual([...HOST_ANCHORS.inline], md.inline.ruler.__rules__.map((r) => r.name));
    assert.deepEqual([...HOST_ANCHORS.block], md.block.ruler.__rules__.map((r) => r.name));
  });
  test('TEXT_TERMINATORS are exactly the characters the text rule stops at', () => {
    const md = new MarkdownIt('commonmark');
    const stops = [];
    for (let c = 1; c < 128; c++) {
      const ch = String.fromCharCode(c);
      const state = new md.inline.State(`a${ch}b`, md, {}, []);
      state.pos = 0;
      md.inline.ruler.getRules('')[0](state, false); // the `text` rule
      if (state.pos === 1) stops.push(ch);
    }
    assert.deepEqual(stops.sort(), [...TEXT_TERMINATORS].sort());
  });
});

describe('host-grammar — install order and disabling', () => {
  // Grammar entries in the generated shape: dependency order, each rule's `run` a real rule.
  const rule = (name) => (state, silent) => {
    if (state.src[state.pos] !== '%') return false;
    if (!silent) state.push(`${name}_tok`, '', 0);
    state.pos += 1;
    return true;
  };
  const entry = (name, requires = []) => ({
    name, requires, optional: [], degradesTo: 'source', diagnostics: {}, detect: () => true,
    syntax: { [`${name}_tok`]: { kind: 'inline', anchor: { after: 'escape' }, triggers: ['%'], opaque: false, run: rule(name) } },
  });

  test('rules anchored AFTER one host rule run in dependency order (markdown-it reverses same-anchor inserts)', () => {
    const md = new MarkdownIt('commonmark');
    grammarHost().installGrammar(md, { grammar: [entry('base'), entry('dependent', ['base'])] });
    const names = md.inline.ruler.__rules__.map((r) => r.name);
    assert.deepEqual(names.slice(names.indexOf('escape'), names.indexOf('escape') + 3), ['escape', 'base_tok', 'dependent_tok']);
    // …so the dependency's rule is the one that claims the input.
    const tokens = md.parseInline('%', {})[0].children;
    assert.equal(tokens[0].type, 'base_tok');
  });
  test('rules anchored BEFORE one host rule keep dependency order', () => {
    const md = new MarkdownIt('commonmark');
    const before = (name, requires) => {
      const e = entry(name, requires);
      e.syntax[`${name}_tok`] = { ...e.syntax[`${name}_tok`], kind: 'block', anchor: { before: 'fence' }, scansAhead: false };
      return e;
    };
    grammarHost().installGrammar(md, { grammar: [before('base'), before('dependent', ['base'])], kinds: ['block'] });
    const names = md.block.ruler.__rules__.map((r) => r.name);
    assert.deepEqual(names.slice(names.indexOf('base_tok'), names.indexOf('fence') + 1), ['base_tok', 'dependent_tok', 'fence']);
  });
  test('disabling a plugin disables what requires it, transitively; optional users keep running', () => {
    const grammar = [entry('a'), entry('b', ['a']), entry('c', ['b']), { ...entry('d'), optional: ['a'] }];
    assert.deepEqual(grammarHost().activePlugins(['a'], grammar).map((p) => p.name), ['d']);
    assert.deepEqual(grammarHost().activePlugins([], grammar).map((p) => p.name), ['a', 'b', 'c', 'd']);
  });
});

describe('the boundary parser\'s generated block installer agrees with the host', () => {
  // blocks.generated.mjs is a straight-line copy of the host's block install order, written by
  // the build so the Studio's startup bundle carries no generic host. If the two ever disagree,
  // the render and the source-side slide splitter disagree about where a slide starts.
  test('same rules, same order, same functions, same opaque set', async () => {
    const blocks = await import('../../../lib/plugins/blocks.generated.mjs');
    const viaHost = new MarkdownIt('commonmark');
    grammarHost().installGrammar(viaHost, { kinds: ['block'] });
    const viaGenerated = new MarkdownIt('commonmark');
    blocks.installPluginBlocks(viaGenerated);
    // Both installers wrap each rule in the state facade; compare the plugin's own rule under it.
    const rules = (md) => md.block.ruler.__rules__.map((r) => [r.name, r.fn.rule || r.fn]);
    assert.deepEqual(rules(viaGenerated), rules(viaHost));
    const { PLUGIN_GRAMMAR } = await import('../../../lib/plugins/grammar.generated.mjs');
    const opaque = PLUGIN_GRAMMAR.flatMap((p) => Object.entries(p.syntax).filter(([, r]) => r.kind === 'block' && r.opaque).map(([t]) => t));
    assert.deepEqual([...blocks.OPAQUE_BLOCK_TOKENS], opaque);
  });
});

describe('resolvePlugins — the meta data provider', () => {
  const provider = (fields, extra = {}) => ({
    folder: 'meta',
    manifest: {
      type: 'plugin', format: 1, name: 'meta', api: 1, title: 'meta', description: 'meta', embedded: true,
      contributes: { meta: { fields, ...extra } },
    },
    exports: {},
  });
  const withRegister = (key) => ({
    ...plugin('badge', { trigger: '%' }),
    manifest: { ...plugin('badge', { trigger: '%' }).manifest, contributes: { ...plugin('badge', { trigger: '%' }).manifest.contributes, registers: { [key]: { axes: { look: ['a', 'b'] } } } } },
  });

  test('a provider alone resolves', () => {
    const { errors, order } = resolvePlugins([provider({ footer: { type: 'text' } })]);
    assert.deepEqual(errors, []);
    assert.deepEqual(order, ['meta']);
  });
  test('a provider that is not embedded fails by name: without it a deck cannot be read', () => {
    const p = provider({ footer: { type: 'text' } });
    delete p.manifest.embedded;
    expectError([p], /plugin "meta" contributes meta, so it must be embedded/);
  });
  test('two providers fail by name', () => {
    const other = { ...provider({ footer: { type: 'text' } }), folder: 'meta2' };
    other.manifest = { ...other.manifest, name: 'meta2' };
    expectError([provider({ header: { type: 'text' } }), other], /both contribute meta/);
  });
  test('a plugin register named like a metadata field fails by name', () => {
    expectError([provider({ footer: { type: 'text' } }), withRegister('footer')], /plugin "badge" declares register "footer", which is a slide-metadata field/);
  });
  test('without `meta` among the resolved plugins, a register named like a record field still fails (the in-tree manifest)', () => {
    for (const key of ['footer', 'note', 'layout', 'pane', 'focus-style']) {
      expectError([withRegister(key)], new RegExp(`declares register "${key}", which is a slide-metadata field`));
    }
  });
  test('a register with a free name resolves beside the provider', () => {
    const { errors } = resolvePlugins([provider({ footer: { type: 'text' } }), withRegister('badge')]);
    assert.deepEqual(errors, []);
  });
  test('a comment key may not repeat a field', () => {
    expectError([provider({ footer: { type: 'text' } }, { comments: { footer: { kind: 'channel' } } })], /both a meta field and a meta comment key/);
  });
});
