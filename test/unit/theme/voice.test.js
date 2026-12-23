/**
 * Unit: the design voice (lib/palette/voice.js, lib/plugins/host-voice.js; #3666 S5).
 *
 * What a library adapter is handed as `ctx.voice`: color roles the theme contract promises, faces by token, and text
 * roles whose px is the product the slide's own `--fs-*` token computes to (the coefficient and the venue-type table).
 * Each test below names the property it holds; the reader parity on real palettes is
 * test/integration/voice/voice-reader-parity.test.js, and the px against the real cascade is
 * test/integration/voice/voice-type-parity.test.js.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { VOICE_COLOR, VOICE_TEXT, VOICE_FACE, REFERENCE_WIDTH, textPx, resolveVoice, firstFamily, bodyFamilyOf } = require('../../../lib/palette/voice.js');
const { contractPairs } = require('../../../lib/palette/contract.js');
const { SCALES } = require('../../../lib/typography/scale.js');
const { TYPOGRAPHY_SETS } = require('../../../lib/core/resolve-typography.js');
const { VENUE_TYPE, SCALE_STEPS, typeVenue, typeScale } = require('../../../lib/typography/venue-type.js');
const { VENUE_NAMES } = require('../../../lib/core/resolve-venue.js');
const { FAMILY_TO_ORIENTATION } = require('../../../lib/adaptive/families.js');
const { VOICE_TYPE_TABLE, typeVoiceOf, bakeVoice } = require('../../../lib/plugins/host-voice.js');

describe('the voice\'s color roles are pairs the theme promises', () => {
  test('every (ink, ground) is a TEXT pair in contractPairs(), so no library is handed a pair no theme owes', () => {
    const text = new Set(contractPairs().filter((p) => p[4] === 'text').map((p) => `${p[0]}|${p[1]}`));
    for (const [role, { ink, ground }] of Object.entries(VOICE_COLOR)) assert.ok(text.has(`${ink}|${ground}`), `${role}: ${ink} on ${ground} is not a promised text pair`);
  });

  test('a pair the contract does not promise fails that check (the check can fail)', () => {
    const text = new Set(contractPairs().filter((p) => p[4] === 'text').map((p) => `${p[0]}|${p[1]}`));
    assert.equal(text.has('cat-1-edge|bg'), false, 'a graphic pair must not pass as text');
    assert.equal(text.has('text-muted|accent'), false);
  });
});

describe('text roles are --fs-* roles, sized by the scale and the venue', () => {
  test('each role names a real --fs-* role in every orientation', () => {
    for (const [role, fs] of Object.entries(VOICE_TEXT)) {
      for (const cat of Object.keys(REFERENCE_WIDTH)) assert.ok(SCALES[cat][fs] > 0, `${role} → ${fs} has no ${cat} coefficient`);
    }
  });

  test('at laptop each role lands within a pixel of the literal it replaced (Mermaid 14, 18, 22, 20)', () => {
    assert.equal(textPx('label'), 15);
    assert.equal(textPx('title'), 17.9);
    assert.equal(textPx('node'), 17.9);
    assert.equal(textPx('value'), 21.4);
    assert.equal(textPx('key'), 21.4);
    for (const [role, was] of [['label', 14], ['title', 18], ['value', 22], ['key', 20]]) assert.ok(Math.abs(textPx(role) - was) <= 1.6, `${role}`);
  });

  test('the px is the product the role\'s --fs-* token computes: coefficient × reference width × --fs-scale × its lift', () => {
    const lift = { label: 'metaLift', node: 'compactLift', title: 'compactLift', key: null, value: null };
    for (const [family, venues] of Object.entries(VENUE_TYPE)) {
      const cat = FAMILY_TO_ORIENTATION[family];
      for (const [venue, step] of Object.entries(venues)) {
        for (const role of Object.keys(VOICE_TEXT)) {
          const want = Math.round(SCALES[cat][VOICE_TEXT[role]] * REFERENCE_WIDTH[cat] * step.scale * (lift[role] ? step[lift[role]] : 1) / 100 * 10) / 10;
          assert.equal(textPx(role, { family, venue }), want, `${family} ${venue} ${role}`);
        }
      }
    }
  });

  test('it matches the slide\'s --fs-meta where the chart factor did not (the inversion review\'s five cases)', () => {
    assert.equal(textPx('label', { family: 'square', venue: 'phone' }), 36);
    assert.equal(textPx('label', { family: 'tall', venue: 'phone' }), 36);
    assert.equal(textPx('label', { family: 'tall', venue: 'hall' }), 47.6);
    assert.equal(textPx('label', { family: 'wide', venue: 'hall' }), 29.2);
    assert.equal(textPx('label', { scale: '2xl' }), 22.5);
  });

  test('a scale-* rung sets --fs-scale and keeps the venue\'s lifts', () => {
    assert.equal(textPx('label', { venue: 'hall', scale: 'l' }), Math.round(1.17 * 1280 * 1.15 * 1.3 / 100 * 10) / 10);
    assert.equal(textPx('key', { venue: 'hall', scale: 'l' }), textPx('key', { scale: 'l' }));
  });

  test('an unknown role throws; an unknown family reads wide and an unknown venue the designed size', () => {
    assert.throws(() => textPx('headline'), /no text role/);
    assert.equal(textPx('label', { family: 'diagonal' }), textPx('label'));
    assert.equal(textPx('label', { venue: 'stadium' }), textPx('label'));
  });
});

describe('resolveVoice has three states', () => {
  const all = (v) => () => v;
  test('resolved: every token read', () => {
    const v = resolveVoice(all('#123456'));
    assert.equal(v.state, 'resolved');
    assert.deepEqual(v.diagnostics, []);
    assert.equal(v.color.text.ink, '#123456');
    assert.equal(v.type.label.fs, 'fs-meta');
  });
  test('pending: the preview\'s empty string, with no diagnostic', () => {
    const v = resolveVoice(all(''));
    assert.equal(v.state, 'pending');
    assert.deepEqual(v.diagnostics, []);
    assert.ok(v.pending.includes('text-body'));
  });
  test('missing: null is a voice/missing-token diagnostic, and it outranks pending', () => {
    const v = resolveVoice((name) => (name === 'warn' ? null : ''));
    assert.equal(v.state, 'missing');
    assert.deepEqual(v.missing, ['warn']);
    assert.equal(v.diagnostics[0].code, 'voice/missing-token');
    assert.equal(v.color.error.ink, '', 'a missing token reaches the library as empty, never as a color');
  });
  test('faces are read as TEXT, colors as color (the browser reader probes only colors)', () => {
    const kinds = {};
    resolveVoice((name, kind) => { kinds[name] = kind; return 'x'; });
    for (const token of Object.values(VOICE_FACE)) assert.equal(kinds[token], 'text', token);
    for (const { ink, ground } of Object.values(VOICE_COLOR)) {
      assert.equal(kinds[ink], 'color', ink);
      assert.equal(kinds[ground], 'color', ground);
    }
  });
});

describe('the bake voice: the miss policy replaces #000000', () => {
  test('a missing token warns voice/missing-token ONCE and reads as \'\'', () => {
    const warnings = [];
    const voice = bakeVoice((name) => (name === 'cat-9-pale' ? null : '#ABCDEF'), { warn: (m) => warnings.push(m) });
    assert.equal(voice.read('cat-9-pale'), '');
    assert.equal(voice.read('cat-9-pale'), '');
    assert.equal(voice.read('bg'), '#ABCDEF');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /voice\/missing-token: the palette defines no --cat-9-pale/);
  });
  test('where the slide is sizes the type', () => {
    assert.equal(bakeVoice(() => '#000', { venue: 'hall' }).type.label.px, textPx('label', { venue: 'hall' }));
    assert.equal(bakeVoice(() => '#000', { family: 'square', venue: 'phone' }).type.label.px, 36);
    assert.equal(bakeVoice(() => '#000', { scale: 'xl' }).type.label.px, textPx('label', { scale: 'xl' }));
  });
});

describe('typeVoiceOf: the hydrate\'s type half, serializable and equal to the voice', () => {
  const section = (cls, family, w = 1280) => ({ className: cls, offsetWidth: w, getAttribute: (n) => (n === 'data-family' ? family : null) });
  test('it reads the shape stamp and the classes, and agrees with textPx', () => {
    const at = typeVoiceOf(section('content venue-conference', null), VOICE_TYPE_TABLE);
    assert.equal(at.venue, 'conference');
    assert.equal(at.type.label.px, textPx('label', { venue: 'conference' }));
    const story = typeVoiceOf(section('content', 'tall', 1080), VOICE_TYPE_TABLE);
    assert.deepEqual([story.orientation, story.venue, story.type.label.px], ['portrait', 'phone', textPx('label', { family: 'tall', venue: 'phone' })]);
    assert.equal(typeVoiceOf(section('content scale-2xl', null), VOICE_TYPE_TABLE).type.label.px, 22.5);
    assert.equal(typeVoiceOf(section('content', null, 640), VOICE_TYPE_TABLE).slidePx, 0.5);
    assert.equal(typeVoiceOf(null, VOICE_TYPE_TABLE).venue, 'laptop');
  });
  test('its venue and scale are venue-type.js typeVenue and typeScale, on every shape and class mix', () => {
    const classes = ['', 'chart-frame', 'keeps-laptop', 'scale-l', 'scale-2xl scale-l', ...VENUE_NAMES.map((v) => `venue-${v}`), 'venue-tablet scale-xl', 'venue-phone chart-frame', 'venue-hall venue-laptop', 'venue-huddle venue-hall', 'venue-tablet venue-conference'];
    for (const family of Object.keys(VENUE_TYPE)) {
      for (const cls of classes) {
        const tokens = cls.split(' ').filter(Boolean);
        const at = typeVoiceOf(section(cls, family === 'wide' ? null : family), VOICE_TYPE_TABLE);
        assert.deepEqual([at.venue, at.scale], [typeVenue(family, tokens), typeScale(tokens)], `${family} "${cls}"`);
      }
    }
    assert.equal(SCALE_STEPS.length, VOICE_TYPE_TABLE.scales.length);
  });
  test('it is self-contained: its source runs with only the table handed in', () => {
    // biome-ignore lint/security/noGlobalEval: the export page runs this function from its source text.
    const copy = eval(`(${typeVoiceOf.toString()})`);
    const table = JSON.parse(JSON.stringify(VOICE_TYPE_TABLE));
    for (const [cls, fam] of [['venue-hall', null], ['content', 'square'], ['scale-xl venue-tablet', 'strip']]) {
      assert.deepEqual(copy(section(cls, fam), table), typeVoiceOf(section(cls, fam), VOICE_TYPE_TABLE));
    }
  });
});

describe('faces', () => {
  test('firstFamily unquotes the head of a stack', () => {
    assert.equal(firstFamily("'Outfit', 'Lattice Symbols', sans-serif"), 'Outfit');
    assert.equal(firstFamily('"Shantell Sans", cursive'), 'Shantell Sans');
    assert.equal(firstFamily(''), '');
  });
  test('bodyFamilyOf reads the type-set table, the sketch hand and a slide\'s own classic', () => {
    assert.equal(bodyFamilyOf([]), TYPOGRAPHY_SETS.classic.body);
    for (const set of Object.values(TYPOGRAPHY_SETS)) if (set.cls) assert.equal(bodyFamilyOf([set.cls]), set.body, set.cls);
    assert.equal(bodyFamilyOf(['typography-editorial', 'typography-classic']), TYPOGRAPHY_SETS.classic.body);
    assert.equal(bodyFamilyOf(['sketch']), 'Shantell Sans');
    assert.equal(bodyFamilyOf(['sketch', 'sketch-headings', 'typography-condensed']), 'Inter');
  });
});

describe('the bake host\'s venue agrees with the section the engine stamps', () => {
  // The browser reads the section's `venue-*` class (typeVoiceOf); the CLI reads slideAt. A front-matter `class:` that
  // names a venue stamps every section, so the CLI must read it too (the checker's finding on #3666 S5).
  const { bakeDeck } = require('../../../lib/plugins/host-bake.js');
  const fence = '\n```mermaid\ngraph LR\nA-->B\n```\n';
  const whereOf = (src) => {
    let at;
    const baker = { name: 'mermaid', load: () => ({ bake: (s, ctx) => { at = ctx.slideAt(s.lastIndexOf('```mermaid')); return s; } }) };
    bakeDeck(src, { print: false, paletteUsesTexture: false }, { bakers: [baker] });
    return at;
  };
  const venueOf = (src) => whereOf(src).venue;
  test('venue:, a front-matter class, a slide\'s own class, and none', () => {
    assert.equal(venueOf(`---\nmarp: true\nvenue: hall\n---\n\n<!-- @meta{layout=diagram} -->\n# A\n${fence}`), 'hall');
    assert.equal(venueOf(`---\nmarp: true\nclass: venue-hall\n---\n\n<!-- @meta{layout=diagram} -->\n# A\n${fence}`), 'hall');
    assert.equal(venueOf(`---\nmarp: true\nvenue: hall\n---\n\n<!-- @meta{layout=diagram, class=venue-huddle} -->\n# A\n${fence}`), 'huddle');
    assert.equal(venueOf(`---\nmarp: true\n---\n\n<!-- @meta{layout=diagram} -->\n# A\n${fence}`), 'laptop');
  });
  test('the deck shape, its handheld default and a slide\'s scale-*, as the cascade resolves them', () => {
    const pick = (at) => [at.family, at.venue, at.scale];
    assert.deepEqual(pick(whereOf(`---\nmarp: true\nsize: square\n---\n\n# A\n${fence}`)), ['square', 'phone', '']);
    assert.deepEqual(pick(whereOf(`---\nmarp: true\nsize: story\nvenue: hall\n---\n\n# A\n${fence}`)), ['tall', 'hall', '']);
    assert.deepEqual(pick(whereOf(`---\nmarp: true\nsize: story\nvenue: laptop\n---\n\n# A\n${fence}`)), ['tall', 'laptop', '']);
    assert.deepEqual(pick(whereOf(`---\nmarp: true\nclass: scale-2xl\n---\n\n# A\n${fence}`)), ['wide', 'laptop', '2xl']);
    assert.deepEqual(pick(whereOf(`---\nmarp: true\nsize: square\n---\n\n<!-- @meta{layout=code} -->\n# A\n${fence}`)), ['square', 'laptop', ''], 'a code slide keeps laptop');
  });
});

describe('a list the reader cannot complete is dropped whole, never sent with a gap', () => {
  // `xyChart.plotColorPalette` joins six series colors. With one missing, `#a,,#c` reached Mermaid, which split it and
  // painted that series with an empty fill: black in SVG (the red team's finding on #3829).
  const { buildDiagramTheme } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
  test('one missing member drops the key; a complete list still joins', () => {
    // The gap is the list's own third member, read from the map, so a renamed tier cannot leave it naming nothing.
    const third = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js').MERMAID_VAR_MAP.xyChart.nested.plotColorPalette.joinVars[2];
    const gap = bakeVoice((n) => (n === third ? null : '#123456'), { warn: () => {} });
    assert.equal(buildDiagramTheme(gap.read, gap).xyChart.plotColorPalette, '');
    const full = bakeVoice(() => '#123456', { warn: () => {} });
    assert.equal(buildDiagramTheme(full.read, full).xyChart.plotColorPalette, Array(6).fill('#123456').join(','));
  });
});
