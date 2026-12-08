/**
 * Unit: the `%%{init}%%` reconciliation kernel (#1311).
 *
 * The bug: any author `%%{init}%%` in a fence made the PDF path skip the
 * engine's `themeVariables` entirely, so a directive that touched nothing but
 * curve style dropped the whole palette and the figure rendered in Mermaid's
 * stock colors — silently, because the diagram still rendered.
 *
 * These tests pin the merge CONTRACT (what goes in the source, and in what
 * order). The behavioral proof that Mermaid then resolves the merged source to
 * theme tokens lives in test/integration/mermaid/mermaid-init-merge.test.js,
 * which renders through mmdc and reads the emitted `.cluster rect` fill.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const path   = require('path');
const { charReads } = require('../../helpers/work-count');
const { assertLinearRegexes } = require('../../helpers/regex-trace');

const {
  readAuthorInit,
  authorPinsTheme,
} = require('../../../lib/plugins/mermaid/shared/init-directive');

// `VARS` / `ENGINE` / `firstPayload` are gone with the directive transport they served
// (#1674) — there is no emitted payload left to parse.

describe('mermaid init-directive: readAuthorInit', () => {
  test('reports absent when the source has no directive', () => {
    assert.deepEqual(readAuthorInit('flowchart TB\n  A --> B'), { present: false, config: null });
  });

  test('a plain `%%` comment is not an init directive', () => {
    assert.equal(readAuthorInit('%% just a comment\nflowchart TB').present, false);
  });

  test('parses a JSON payload', () => {
    const { present, config } = readAuthorInit('%%{init: {"flowchart": {"curve": "linear"}}}%%\nflowchart TB');
    assert.equal(present, true);
    assert.deepEqual(config, { flowchart: { curve: 'linear' } });
  });

  test("parses mermaid's single-quoted payload form", () => {
    // `{'theme':'forest'}` is valid mermaid: detectDirective swaps ' for " before JSON.parse.
    assert.deepEqual(readAuthorInit("%%{init: {'theme':'forest'}}%%\nflowchart TB").config, { theme: 'forest' });
  });

  test('accepts the `initialize` spelling', () => {
    assert.deepEqual(readAuthorInit('%%{initialize: {"theme":"dark"}}%%\nflowchart TB').config, { theme: 'dark' });
  });

  test('merges multiple directives in document order, later winning', () => {
    const src = '%%{init: {"theme":"base","flowchart":{"curve":"linear","padding":8}}}%%\n'
      + '%%{init: {"flowchart":{"padding":20}}}%%\nflowchart TB';
    assert.deepEqual(readAuthorInit(src).config, {
      theme: 'base', flowchart: { curve: 'linear', padding: 20 },
    });
  });

  test('parses a MULTI-LINE payload — the shape the old §5.3 doc taught', () => {
    // engineering/mermaid.md §5.3 used to print a pretty-printed, single-quoted,
    // multi-line `theme: base` + `themeVariables` block as THE way to theme a
    // diagram. Authors following that doc are the population this fix exists
    // for, so their exact spelling has to parse.
    const src = "%%{init: {'theme': 'base', 'themeVariables': {\n"
      + "  'primaryColor': '#F2F5FA',\n"
      + "  'lineColor': '#1A1A1A'\n"
      + '}}}%%\nflowchart TB\n  A --> B';
    assert.deepEqual(readAuthorInit(src).config, {
      theme: 'base',
      themeVariables: { primaryColor: '#F2F5FA', lineColor: '#1A1A1A' },
    });
    // `theme: base` is the engine's own theme, so this is a partial override,
    // not an opt-out: the engine still fills every key the author didn't list.
    assert.equal(authorPinsTheme(src), false);
  });

  test('an unparseable payload reports present-but-unknown, not absent', () => {
    const { present, config } = readAuthorInit('%%{init: {not json at all}}%%\nflowchart TB');
    assert.equal(present, true);
    assert.equal(config, null);
  });

  test('a __proto__ key in a payload cannot touch the merged config\'s prototype', () => {
    // JSON.parse is one of the few things that creates a real OWN `__proto__`
    // property, and a plain `out[k] = v` would hit Object.prototype's setter and
    // swap the config's prototype for author-controlled data — so `config.theme`
    // would read `forest` off an inherited object and stand the engine down.
    const src = '%%{init: {"__proto__": {"theme": "forest"}}}%%\nflowchart TB';
    const { config } = readAuthorInit(src);
    assert.equal(Object.getPrototypeOf(config), Object.prototype, 'prototype untouched');
    assert.deepEqual(config, {}, 'the unsafe key is dropped, not merged');
    assert.equal(authorPinsTheme(src), false, 'no theme was actually pinned');
    assert.equal({}.theme, undefined, 'Object.prototype is clean');
  });

  test('a theme pinned inside a diagram section is a pin (Mermaid 12 reads it first)', () => {
    assert.equal(authorPinsTheme('%%{init: {"flowchart": {"theme": "forest"}}}%%\nflowchart TB'), true);
    assert.equal(authorPinsTheme('%%{init: {"flowchart": {"theme": "base"}}}%%\nflowchart TB'), false, 'base is the engine\'s own theme');
    assert.equal(authorPinsTheme('%%{init: {"flowchart": {"theme": "Forest"}}}%%\nflowchart TB'), false, 'an unresolvable name is not a pin');
    assert.equal(authorPinsTheme('%%{init: {"flowchart": {"curve": "linear"}}}%%\nflowchart TB'), false);
  });

  test('`constructor` and `prototype` payload keys are dropped too', () => {
    assert.deepEqual(readAuthorInit('%%{init: {"constructor": {"x": 1}, "theme": "base"}}%%').config,
      { theme: 'base' });
  });

  test('every hostile-input class scans in linear time', () => {
    // Locating directives is an indexOf walk, not a regex, because EVERY regex
    // of the shape `%%\{…:(payload-until-`}%%`)\}%%` is polynomial on author
    // text: with no terminator, the engine rescans to end-of-string from every
    // candidate start. Measured before the rewrite: 20 000 repeated `%%{init:`
    // prefixes took 5.9 s, on the build path, from deck source.
    const N = 50000;
    const hostile = {
      'repeated opener':   '%%{init:'.repeat(N),
      'whitespace run':    `%%{init: ${' '.repeat(N)}X`,
      'brace run':         `%%{init:${'}'.repeat(N)}`,
      'bare openers':      '%%{'.repeat(N),
      'openers + payload': `${'%%{init:'.repeat(N)}{"theme":"forest"}}%%`,
    };
    // Work, not milliseconds (HARD RULE #32): every regex it runs is linear, and the walk touches each character a
    // bounded number of times (1 to 6 today). A walk that searched for the terminator from every opener reads tens of
    // thousands per character here.
    for (const [name, input] of Object.entries(hostile)) {
      const { reads, scanned } = charReads(() => assertLinearRegexes(() => readAuthorInit(input)));
      assert.ok(reads + scanned <= 16 * input.length, `${name}: expected a linear scan, read ${reads + scanned} characters for ${input.length}`);
    }
  });

  test('a deeply nested payload degrades instead of exhausting the call stack', () => {
    // deepMerge recurses, and this runs on author deck content (including
    // untrusted Playground input) — so an uncaught RangeError is a crash, not a
    // bad diagram. TWO deep directives are needed to make it recurse at all: with
    // one, the first assignment short-circuits because the destination key is
    // absent. Reported by Copilot on #1314.
    const D = 40000;
    const deep = `${'{"a":'.repeat(D)}1${'}'.repeat(D)}`;
    const src = `%%{init: ${deep}}%%\n%%{init: ${deep}}%%\nflowchart TB`;
    assert.deepEqual(readAuthorInit(src), { present: true, config: null });
    assert.doesNotThrow(() => authorPinsTheme(src));
  });

  test('`initfoo:` is not an init directive', () => {
    // We require the keyword to stand alone. Mermaid's own type test is an
    // UNANCHORED /init\b/, so it is looser here — being stricter is the safe
    // direction: an undetected directive means we inject ours FIRST and mermaid
    // still lets the author's win, so the palette lands either way.
    assert.equal(readAuthorInit('%%{initfoo: {"theme":"forest"}}%%').present, false);
    // …and it is therefore not a theme pin either, so the engine keeps the diagram.
    assert.equal(authorPinsTheme('%%{initfoo: {"theme":"forest"}}%%'), false);
  });

  test('payload whitespace is trimmed in code, since the regex no longer does it', () => {
    assert.deepEqual(readAuthorInit('%%{init:   {"theme":"forest"}   }%%').config, { theme: 'forest' });
    assert.deepEqual(readAuthorInit('%%{init:\n  {"theme":"dark"}\n}%%').config, { theme: 'dark' });
  });

  test('an unterminated directive still counts as present', () => {
    assert.deepEqual(readAuthorInit('%%{init: {"theme":"forest"\nflowchart TB'), { present: true, config: null });
  });
});

describe('mermaid init-directive: authorPinsTheme', () => {
  test('false with no directive', () => {
    assert.equal(authorPinsTheme('flowchart TB\n  A --> B'), false);
  });

  test('false for a color-neutral directive — this is the #1311 case', () => {
    assert.equal(authorPinsTheme('%%{init: {"flowchart": {"curve": "linear"}}}%%\nflowchart TB'), false);
    assert.equal(authorPinsTheme('%%{init: {"layout": "elk"}}%%\nflowchart TB'), false);
  });

  test('false when the author only overrides individual themeVariables', () => {
    // A partial override is not an opt-out: the engine still owns every key the
    // author did not name.
    assert.equal(authorPinsTheme('%%{init: {"themeVariables": {"lineColor": "#f0f"}}}%%\nflowchart TB'), false);
  });

  test('false for an explicit `theme: base` (that IS the engine theme)', () => {
    assert.equal(authorPinsTheme('%%{init: {"theme":"base"}}%%\nflowchart TB'), false);
    assert.equal(authorPinsTheme('%%{init: {"theme":"BASE"}}%%\nflowchart TB'), false);
  });

  test('true for any other Mermaid theme', () => {
    assert.equal(authorPinsTheme("%%{init: {'theme':'forest'}}%%\nflowchart TB"), true);
    assert.equal(authorPinsTheme('%%{init: {"theme":"dark"}}%%\nflowchart TB'), true);
  });

  test('a theme name Mermaid cannot resolve is NOT a pin — it would strand the diagram', () => {
    // Mermaid re-derives themeVariables only for `theme in themes_default`, an
    // exact case-sensitive lookup. Treating an unresolvable name as an opt-out
    // meant the engine stood down, Mermaid resolved no theme either, and the
    // figure rendered in stock #ffffde — the #1311 symptom, reachable from a
    // typo. It also made the export re-bake report "kept their own colors" about
    // a diagram whose author kept nothing.
    for (const bogus of ['', 'Forest', 'FOREST', 'nonsense', 'Dark']) {
      assert.equal(authorPinsTheme(`%%{init: {"theme":"${bogus}"}}%%\nflowchart TB`), false,
        `theme:"${bogus}" is not resolvable by Mermaid, so it must not read as an opt-out`);
    }
  });

  test('every theme name Mermaid DOES resolve pins, and only `base` does not', () => {
    for (const real of ['dark', 'forest', 'neutral', 'default', 'neo', 'neo-dark', 'redux']) {
      assert.equal(authorPinsTheme(`%%{init: {"theme":"${real}"}}%%\nflowchart TB`), true, real);
    }
    assert.equal(authorPinsTheme('%%{init: {"theme":"base"}}%%\nflowchart TB'), false);
  });

  test('true when the directive is unparseable — unknown contents, hands off', () => {
    assert.equal(authorPinsTheme('%%{init: {broken}}%%\nflowchart TB'), true);
  });

  test('an UPPERCASE %%{INIT}%% is not an init directive — mermaid ignores it, so do we', () => {
    // mermaid's outer directiveRegex is /gi, but detectInit filters types with
    // /(?:init\b)|(?:initialize\b)/ — no `i`. So mermaid applies NOTHING from
    // `%%{INIT: …}%%`. Reading it case-insensitively would make us see an author
    // theme pin, stand down, and leave the diagram with no palette from anyone.
    assert.equal(authorPinsTheme("%%{INIT: {'theme':'forest'}}%%\nflowchart TB"), false);
    assert.equal(readAuthorInit("%%{INIT: {'theme':'forest'}}%%\nflowchart TB").present, false);
    assert.equal(authorPinsTheme("%%{Init: {'theme':'forest'}}%%\nflowchart TB"), false);
  });
});

describe('mermaid init-directive: the retired directive transport', () => {
  // TWO WHOLE DESCRIBES LIVED HERE — `engineInitDirective` (14 assertions about the
  // emitted payload surviving mermaid's quote swap, its value allow-list, and its
  // empty-value trap) and `withEngineInit` (placement relative to YAML front matter and
  // an author's own directive).
  //
  // #1674 deleted the functions, because it deleted the reason for them. They existed
  // to carry the engine's config INTO the diagram source, which was the only channel
  // available while the export shelled out to the `mmdc` binary. The export renders in a
  // page the engine owns now and calls `mermaid.initialize`, so the config never becomes
  // text and none of those hazards are on the engine's path.
  //
  // The coverage did not evaporate — it moved to where the behavior went:
  //   - both paths send one config          → init-config-parity.test.js
  //   - both paths resolve one palette      → ../core/diagram-theme-parity.test.js
  //   - an author directive still wins      → the merge is Mermaid's own, exercised end
  //                                           to end by test/integration/mermaid/
  //   - the worker's page and isolation     → render-worker.test.js
  //
  // What remains here is the one assertion worth keeping: the transport stays retired.
  test('the retired exports are gone, and no path rebuilds a directive', () => {
    const mod = require('../../../lib/plugins/mermaid/shared/init-directive');
    for (const gone of ['engineInitDirective', 'withEngineInit', 'DIRECTIVE_VALUE_OK', 'DIAGRAM_FONT_STACK']) {
      assert.equal(gone in mod, false, `${gone} was retired in #1674`);
    }
    // The reading half stays — an author's `theme:` pin is still an opt-out the export's
    // look re-bake reports on, and Mermaid honors it natively.
    for (const kept of ['readAuthorInit', 'authorPinsTheme', 'engineInitConfig', 'scanInitDirectives']) {
      assert.equal(typeof mod[kept] === 'function', true, `${kept} must survive the retirement`);
    }
  });
});

describe('mermaid init-directive: render-path wiring', () => {
  const ROOT = path.join(__dirname, '..', '..', '..');
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  // The PDF path: the emulator, and the mermaid plugin's bake it runs (plugin-system phase D).
  const pdfPath = () => read('lattice.js') + read('lib/plugins/mermaid/mermaid.bake.js');

  test('the PDF path hands its config to the worker, and leaves the source alone', () => {
    const src = pdfPath();
    assert.match(src, /require\('\.\/shared\/init-directive'\)/);
    // #1674: the config is DATA in the worker job, not text prepended to the diagram.
    assert.match(src, /config: engineInitConfig\(r\.themeVars, \{/,
      'the worker job carries the engine config per diagram');
    // And the theme STAND-DOWN rides with it. It used to be implicit — the old kernel
    // returned the definition untouched when the author pinned a theme, so no engine
    // config reached Mermaid at all. Config travels beside the source now, so a missing
    // `omitPalette` would silently repaint a pinned diagram in the deck palette.
    assert.match(src, /omitPalette: authorPinsTheme\(r\.definition\)/,
      'a pinned Mermaid theme must still stand the engine palette down');
    assert.doesNotMatch(src, /withEngineInit\(/,
      'the export must not compose a %%{init}%% directive again — that reintroduces the '
      + 'sanitizer allow-list that forced DIVERGENT_KEYS');
    assert.doesNotMatch(src, /const hasInit = definition\.includes/,
      'the old all-or-nothing "has an init directive" skip is gone');
    // And the definition reaches Mermaid AS AUTHORED, which is what makes the author's
    // own directive the only one in the source.
    assert.match(src, /definition: r\.definition,/);
  });

  test('the look re-bake asks whether the author PINNED a theme, not whether a directive exists', () => {
    // A color-neutral directive keeps the engine palette, so it re-bakes like
    // any other diagram. Testing for the mere presence of `%%{init` here would
    // silently drop it from the re-bake and over-report "kept their own colors".
    // The decision lives in the mermaid bake's re-bake hook (`state.rebake.render`) since the
    // export's image-set look stopped naming Mermaid; the emulator only counts the `kept` answer.
    const src = read('lib/plugins/mermaid/mermaid.bake.js');
    assert.match(src, /if \(authorPinsTheme\(def\)\) return \{ kept: true \};/);
    assert.doesNotMatch(src, /\/%%\\\{\\s\*init\/i\.test\(def\)/,
      'no surviving raw `%%{init` regex test on a diagram definition');
  });

  test('the runtime keeps the palette on the GLOBAL config, not in the diagram source', () => {
    // Both paths are now in-process with respect to Mermaid — the runtime in the
    // preview frame, the export in the worker's page — so mermaid's own
    // `updateCurrentConfig` merges an author `%%{init}%%` OVER siteConfig on every
    // render and the #1311 guarantee comes free on both, with no per-diagram injection. Injecting into runtime sources too was tried and
    // reverted: a directive's themeVariables go through mermaid's much stricter
    // `sanitizeDirective`, which blanked the hyphenated font stack and left
    // Mermaid measuring in one font while the page rendered in another.
    const src = read('lib/plugins/mermaid/mermaid.hydrate.js');
    // Per SLIDE since #1332 step 3, resolved by the KERNEL since step 4, and built from
    // the SHARED non-palette config since #1347: the palette still rides the global
    // config, but that config is `engineInitConfig` plus the enumerated preview-only
    // keys, re-applied per band with the variables `renderDiagrams` resolved from that
    // slide's own reader — not once per document from slide 1.
    assert.match(src, /mermaid\.initialize\(previewInitConfig\(themeVars[^)]*\)\)/,
      'the global config carries the palette');
    assert.match(src, /const shared = engineInitConfig\(themeVars[^)]*\);/,
      'and it is composed from the shared non-palette config (#1347)');
    // The reader is the host's since #3666 S5 (lib/theme/voice-reader.js), handed the section per scope.
    assert.match(src, /reader = ctx\.voice\(scopeEl\)/,
      'and the palette is read from the SECTION handed in, not from document.querySelector');
    assert.doesNotMatch(src, /withEngineInit/,
      'the runtime does not inject the palette into diagram sources');
    assert.match(src, /const source = monthlyGanttTicks\(reorientMermaidForPortrait\(/,
      'the fence source reaches mermaid.render as authored (plus reorientation and a month-level gantt\'s monthly ticks)');
  });

  test('the runtime pins Mermaid to strict — a click directive was live XSS', () => {
    // `loose` let `click X "javascript:…"` reach innerHTML as a working anchor in
    // the docs Studio's same-origin, un-sandboxed preview frame (HARD RULE #22).
    // strict is also mermaid's own default, which the PDF path never overrode.
    const src = read('lib/plugins/mermaid/mermaid.hydrate.js');
    // It moved into PREVIEW_ONLY_CONFIG with #1347 (a Mermaid secure key could not ride
    // a directive, so the export could not share it) and moved OUT again with #1674,
    // into `engineInitConfig`, once the export got its own page and called `initialize`.
    // So the value is now asserted where it lives: the shared config, sent by BOTH paths.
    assert.doesNotMatch(src, /securityLevel: ['"]loose['"]/,
      'the runtime must never reintroduce loose — it was a live XSS in the Studio frame');
    const { engineInitConfig: cfg } = require('../../../lib/plugins/mermaid/shared/init-directive');
    assert.equal(cfg({}).securityLevel, 'strict',
      'strict must be stated in the SHARED config, so the export carries it too');
    const { DIVERGENT_CONFIG } = require('../../../lib/plugins/mermaid/shared/init-directive');
    assert.equal(DIVERGENT_CONFIG.includes('securityLevel'), false,
      'securityLevel is SHARED since #1674 — leaving it enumerated as divergent would '
      + 'license the export to drop back to Mermaid\'s default without a gate noticing');
  });

  test('both paths read the cluster fill from the containment token', () => {
    // Was two source-text `assert.match`es, one per render path, because each
    // path held its own copy of the map. There is one copy now
    // (lib/plugins/mermaid/shared/mermaid-theme-map.js), so this reads the actual object — an
    // assertion that fails for a SEMANTIC error rather than for a reformat.
    // The subgraph box is a CONTAINMENT surface, not the deck's card fill: it
    // sits behind the categorical node fills and must not compete with them,
    // which is what the per-theme `--mermaid-container` rung is curated for. Its EDGE
    // is scheme-aware for the same reason `--mermaid-stroke` cannot be — a flat
    // saturated hex went dark-on-dark on a dark container in 12 of 14 themes.
    const { MERMAID_VAR_MAP } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map');
    assert.deepEqual(MERMAID_VAR_MAP.clusterBkg, { var: 'mermaid-container' });
    assert.deepEqual(MERMAID_VAR_MAP.clusterBorder, { var: 'mermaid-container-edge' });
  });});
