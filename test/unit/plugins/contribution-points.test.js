/**
 * The four contribution points the icons plugin added to the host
 * (engineering/decisions/2026-09-29-inline-icons.md § 6a): `inline` (an inline-code kind in the
 * host's dispatch table), `services` (a function other code asks the host for), `registers` (a
 * front-matter axis register declared as data) and `data` (data a plugin's kernels read only
 * through lib/core/plugin-data.js). Each failure arm is proven on SYNTHETIC plugins, as
 * resolve.test.js proves the older points; the in-tree wiring is pinned at the end.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { resolvePlugins, INLINE_TAGS, HOST_REGISTERS } = require('../../../lib/plugins/resolve');

const INLINE_FNS = ['resolve', 'html', 'element', 'diagnose'];

/** A minimal plugin with only the new points. */
function plugin(name, contributes, exports = {}) {
  return {
    folder: name,
    manifest: { type: 'plugin', format: 1, name, api: 1, title: name, description: name, contributes },
    exports: {
      inline: Object.keys(contributes.inline || {}),
      inlineFns: Object.fromEntries(Object.keys(contributes.inline || {}).map((k) => [k, INLINE_FNS])),
      services: contributes.services || [],
      hasData: contributes.data === true,
      detect: true,
      ...exports,
    },
  };
}

const errorsOf = (plugins) => resolvePlugins(plugins).errors;
const expectError = (plugins, pattern) => {
  const errors = errorsOf(plugins);
  assert.ok(errors.some((e) => pattern.test(e)), `expected ${pattern}; got:\n${errors.join('\n') || '(none)'}`);
};

describe('contributes.inline', () => {
  test('a well-formed kind resolves', () => {
    assert.deepEqual(errorsOf([plugin('glyphs', { inline: { glyph: { sigil: '^' } } })]), []);
  });
  test('the sigil must be a Segno tag, and the host claims none', () => {
    expectError([plugin('a', { inline: { k: { sigil: '@' } } })], /"@", which is not a Segno tag character/);
    // `~` was the host's spark until the sparks plugin took it: a plugin may claim it, once.
    assert.deepEqual(errorsOf([plugin('a', { inline: { k: { sigil: '~' } } })]), []);
    expectError([plugin('a', { inline: { k: { sigil: '~' } } }), plugin('b', { inline: { j: { sigil: '~' } } })], /claims the sigil "~", which plugin "a" \(k\) already claims/);
  });
  test('two plugins cannot share a sigil or a kind name, nor take the host\'s', () => {
    expectError([plugin('a', { inline: { k: { sigil: '^' } } }), plugin('b', { inline: { j: { sigil: '^' } } })], /claims the sigil "\^", which plugin "a" \(k\) already claims/);
    expectError([plugin('a', { inline: { pill: { sigil: '^' } } })], /inline kind "pill", which the host already owns/);
  });
  test('the bare record `{…}` is an UNTAGGED kind, and only an embedded plugin may claim it, once', () => {
    const embedded = (name, kind = 'pill', extra = {}) => {
      const p = plugin(name, { inline: { [kind]: { untagged: true, ...extra } } });
      p.manifest.embedded = true;
      return p;
    };
    assert.deepEqual(errorsOf([embedded('pills')]), []);
    expectError([plugin('a', { inline: { k: { untagged: true } } })], /is untagged, and only an embedded plugin may claim the bare record/);
    expectError([embedded('a', 'k'), embedded('b', 'j')], /is untagged, and plugin "a" already claims the bare record/);
    expectError([embedded('a', 'k', { sigil: '^' })], /is untagged and also declares the sigil "\^"/);
    // The kind NAME `pill` is the host's: a plugin that is not embedded can never draw `@pill{…}`.
    expectError([plugin('a', { inline: { pill: { sigil: '^' } } })], /inline kind "pill", which the host already owns/);
  });
  test('a SHORTCUT (`[x]`) is one ASCII punctuation character, embedded only, claimed once (2026-10-18-checks.md §18)', () => {
    const shortcut = (name, ch, kind = 'k', extra = {}) => {
      const p = plugin(name, { inline: { [kind]: { shortcut: ch, ...extra } } });
      p.manifest.embedded = true;
      return p;
    };
    assert.deepEqual(errorsOf([shortcut('checks', '[')]), []);
    expectError([plugin('a', { inline: { k: { shortcut: '[' } } })], /is a shortcut, and only an embedded plugin may declare one/);
    expectError([shortcut('a', '['), shortcut('b', '[', 'j')], /claims the shortcut "\[", which "a" \(k\) already claims/);
    // `\\` would be asked before the escape, so `\[x]` stopped escaping; a backtick is the span's own fence; a letter,
    // a space or a non-ASCII lead is no sigil at all, and a non-ASCII one threw when the dispatcher loaded.
    for (const ch of ['{', '@', '^', '\\', '`', ' ', 'a', 'é', '', '[['])
      expectError([shortcut('a', ch)], /which is not one free ASCII punctuation character/);
    // A kind is a shortcut OR the bare record, never both: the untagged branch used to win silently.
    expectError([shortcut('a', '[', 'k', { untagged: true })], /is untagged and also declares the shortcut "\["/);
  });
  test('an embedded plugin may require only embedded plugins, so no switch can take it down', () => {
    const base = plugin('pills', { inline: { pill: { untagged: true } } });
    base.manifest.embedded = true;
    base.manifest.requires = ['icons'];
    const icons = plugin('icons', { inline: { icon: { sigil: '^' } } });
    expectError([icons, base], /is embedded but requires "icons", which is not/);
    base.manifest.requires = [];
    base.manifest.optional = ['icons'];
    assert.deepEqual(errorsOf([icons, base]), []);
  });
  test('the module must export every kind, with all four functions, and nothing undeclared', () => {
    expectError([plugin('a', { inline: { k: { sigil: '^' } } }, { inline: [] })], /declares inline kind "k" but its a\.inline\.js exports none/);
    expectError([plugin('a', { inline: { k: { sigil: '^' } } }, { inlineFns: { k: ['resolve', 'html'] } })], /inline kind "k" exports no element\(\)/);
    expectError([plugin('a', { services: ['x'] }, { inline: ['stray'] })], /exports inline kind "stray" that its manifest does not declare/);
  });
  test('an inline kind needs a detect, so a browser can fetch what it draws', () => {
    expectError([plugin('a', { inline: { k: { sigil: '^' } } }, { detect: false })], /contributes an inline kind but its syntax module exports no detect/);
  });
  test('the copied tag list matches Segno\'s', () => {
    const { TAGS } = require('../../../docs/src/lib/segno/dist/read.mjs');
    if (TAGS) assert.deepEqual([...INLINE_TAGS].sort(), [...TAGS].sort());
    const src = require('node:fs').readFileSync(require.resolve('../../../docs/src/lib/segno/notation-grammar.ts'), 'utf8');
    const m = /export const TAGS = '([^']*)'/.exec(src);
    assert.ok(m, 'Segno still declares TAGS as a string literal');
    assert.deepEqual([...INLINE_TAGS].sort(), [...m[1]].sort());
  });
});

describe('contributes.services and contributes.data', () => {
  test('services are one-to-one with the module', () => {
    expectError([plugin('a', { services: ['draw'] }, { services: [] })], /declares service "draw" but its a\.services\.js exports none/);
    expectError([plugin('a', { services: ['draw'] }, { services: ['draw', 'extra'] })], /exports service "extra" that its manifest does not declare/);
  });
  test('data is declared exactly when the file exists', () => {
    expectError([plugin('a', { data: true }, { hasData: false })], /declares data but has no a\.data\.generated\.js/);
    expectError([plugin('a', { services: ['x'] }, { hasData: true })], /ships a\.data\.generated\.js but its manifest does not declare data/);
  });
});

describe('contributes.registers', () => {
  const axes = { frame: ['framed', 'bare'], look: ['pigment', 'etch'] };
  test('a register resolves; a host key or a second owner fails', () => {
    assert.deepEqual(errorsOf([plugin('a', { registers: { badge: { axes } } })]), []);
    expectError([plugin('a', { registers: { 'card-tag': { axes } } })], /declares register "card-tag", which the host already owns/);
    expectError([plugin('a', { registers: { badge: { axes } } }), plugin('b', { registers: { badge: { axes } } })], /register "badge", which plugin "a" already owns/);
  });
  // Failing arm: drop the `lintedKeys` check in resolve.js and these resolve, so lint would rewrite the plugin's key.
  test('a pre-1.0 deck key the linter rewrites is refused', () => {
    const lintedKeys = new Set(require('../../../lib/authoring/retired-deck-keys.js').RETIRED_DECK_KEYS.map((r) => r.key));
    for (const key of ['tone', 'rule', 'mode', 'cover', 'marks']) {
      const { errors } = resolvePlugins([plugin('a', { registers: { [key]: { axes } } })], { lintedKeys });
      assert.ok(errors.some((e) => e.includes(`declares register "${key}", a pre-1.0 deck key the linter rewrites`)), errors.join('\n'));
    }
  });
  test('a word on two axes fails', () => {
    expectError([plugin('a', { registers: { badge: { axes: { frame: ['bare', 'x'], look: ['bare', 'y'] } } } })], /lists "bare" on both "frame" and "look"/);
  });
  test('every first-party axis register is on the host list, and a plugin\'s is not', () => {
    for (const key of ['card-tag', 'backdrop']) assert.ok(HOST_REGISTERS.includes(key), key);
    // `spark:` is the sparks plugin's (sparks.manifest.json), so the host must not claim it.
    assert.ok(!HOST_REGISTERS.includes('spark'));
  });
});

describe('the register factory builds every plugin register', () => {
  const { makeRegister } = require('../../../lib/core/register-factory');
  const { axisRegisterTokenAxis, axisRegisterClassesFromFrontMatter, PLUGIN_AXIS_REGISTERS } = require('../../../lib/core/axis-registers');
  test('words to classes, axis by axis, first word wins', () => {
    const r = makeRegister('badge', [{ axis: 'frame', names: ['framed', 'bare'] }, { axis: 'look', names: ['ink', 'tint'] }]);
    assert.deepEqual(r.classes('tint bare framed'), ['badge-bare', 'badge-tint']);
    assert.deepEqual(r.parse('bare nope bare').unknown, ['nope']);
    assert.equal(r.tokenAxis('badge-tint'), 'look');
    assert.equal(r.classesFromFrontMatter('badge: [bare, ink]\nx: 1').join(' '), 'badge-bare badge-ink');
  });
  test('the icons plugin\'s `icon:` register is built, and its axes never collide with spark\'s', () => {
    const icon = PLUGIN_AXIS_REGISTERS.find((r) => r.key === 'icon');
    assert.ok(icon, 'the icons manifest declares `icon:`');
    assert.equal(icon.plugin, 'icons');
    // Plugin dependency order, which sorts by name among peers: icons before sparks.
    assert.deepEqual(axisRegisterClassesFromFrontMatter('spark: bare\nicon: etch rounded'), ['icon-etch', 'icon-rounded', 'spark-bare']);
    assert.equal(axisRegisterTokenAxis('icon-bare'), 'icon:frame');
    assert.equal(axisRegisterTokenAxis('spark-bare'), 'spark:frame');
  });
});

describe('services and plugin data at run time', () => {
  test('a service is handed out by name, and withheld when its plugin is off', () => {
    const { service } = require('../../../lib/core/plugin-services');
    assert.equal(typeof service('icons', 'drawHtml'), 'function');
    assert.equal(service('icons', 'drawHtml', new Set(['icons'])), null);
    assert.equal(service('icons', 'nope'), null);
    assert.equal(service('nope', 'drawHtml'), null);
    assert.equal(service('icons', 'constructor'), null, 'an Object member is not a service');
  });
  test('plugin data loads lazily, prefers a page global, and does not cache a miss', () => {
    // A fresh module instance, so this test owns its registry.
    const id = require.resolve('../../../lib/core/plugin-data');
    delete require.cache[id];
    const { provideData, pluginData } = require(id);
    let loads = 0;
    provideData('fake', () => { loads++; return { ok: 1 }; });
    assert.equal(loads, 0, 'registering loads nothing');
    assert.deepEqual(pluginData('fake'), { ok: 1 });
    pluginData('fake');
    assert.equal(loads, 1, 'loaded once');
    assert.equal(pluginData('absent'), null);
    globalThis.__latticePluginData = { absent: { late: true } };
    try {
      assert.deepEqual(pluginData('absent'), { late: true }, 'a miss is not cached, so data that arrives later is found');
    } finally {
      delete globalThis.__latticePluginData;
      delete require.cache[id];
    }
  });
  test('a Node render of a deck with no icon never loads the drawings', () => {
    const { execFileSync } = require('node:child_process');
    const out = execFileSync(process.execPath, ['-e', `
      const { createEngine } = require('./lib/engine');
      createEngine().render('---\\nmarp: true\\n---\\n\\n## A\\n\\n- \`{LIVE}\` \`~{1 2 3}\` \`[x]\`\\n');
      const loaded = Object.keys(require.cache).some((k) => k.endsWith('icons.data.generated.js'));
      createEngine().render('---\\nmarp: true\\n---\\n\\nA \`^{database}\`.\\n');
      const after = Object.keys(require.cache).some((k) => k.endsWith('icons.data.generated.js'));
      process.stdout.write(JSON.stringify({ loaded, after }));
    `], { cwd: require('node:path').join(__dirname, '../../..') }).toString();
    assert.deepEqual(JSON.parse(out), { loaded: false, after: true });
  });
});
