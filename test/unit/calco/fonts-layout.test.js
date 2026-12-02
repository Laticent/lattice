/**
 * Unit: Calco's font helpers and the placement maths (docs/src/lib/calco/fonts.ts,
 * layout.ts). The placement is the part that makes an office suite draw a line where the
 * browser did, so the numbers are pinned here against the rule in layout.ts's header.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFontMetrics, facesUsed, faceFor, prepareFonts, placeFrame, applyTransform } = require('@laticent/calco');
const { ONE_PX_PNG, style, frame, ttf, synthFont } = require('./_fixtures');

describe('calco fonts', () => {
  test('readFontMetrics reads the typographic metrics a USE_TYPO_METRICS face declares', async () => {
    // Outfit: typo ascender 1000, descender -260, 1000 units per em.
    assert.deepEqual(readFontMetrics(await ttf('outfit-400')), { ascent: 1, descent: 0.26, lineGap: 0 });
    assert.equal(readFontMetrics(new Uint8Array([1, 2, 3])), null);
    assert.equal(readFontMetrics(new TextEncoder().encode('not a font at all, really')), null);
  });

  test('facesUsed dedupes faces and drops ligatures if ANY run of the face turned them off', () => {
    const deck = { width: 1, height: 1, slides: [{ image: ONE_PX_PNG, frames: [frame([[
      { text: 'a', style: style({ family: 'JetBrains Mono' }) },
      { text: '<!--', style: style({ family: 'JetBrains Mono', ligatures: false }) },
      { text: 'b', style: style() },
    ]])] }] };
    const faces = facesUsed(deck);
    assert.equal(faces.length, 2);
    assert.equal(faces.find((f) => f.family === 'JetBrains Mono').ligatures, false);
    assert.equal(faces.find((f) => f.family === 'Outfit').ligatures, true);
  });

  test('faceFor picks the same family and slant at the nearest weight', () => {
    const fonts = [400, 700].map((weight) => ({ family: 'Outfit', weight, italic: false, bytes: ONE_PX_PNG }));
    assert.equal(faceFor({ family: 'Outfit', weight: 600, italic: false }, fonts).weight, 700);
    assert.equal(faceFor({ family: 'Outfit', weight: 500, italic: true }, fonts), null);
  });

  test('prepareFonts asks the host once per face, hands it the characters the deck draws in it, and skips what the host has no file for', async () => {
    const asked = [];
    const deck = { width: 1, height: 1, slides: [{ image: ONE_PX_PNG, frames: [frame([[{ text: 'a', style: style() }, { text: 'b', style: style() }, { text: 'c', style: style({ family: 'System Only' }) }]])] }] };
    const skipped = [];
    const fonts = await prepareFonts(deck, {
      font: (face) => {
        asked.push([face.family, face.chars, face.weight, face.ligatures]);
        return face.family === 'Outfit' ? synthFont() : null;
      },
    }, (face, why) => skipped.push([face.family, why]));
    assert.equal(fonts.length, 1);
    assert.deepEqual(asked, [['Outfit', 'ab', 400, true], ['System Only', 'c', 400, true]]);
    // Not silent: each face left out is reported, with the reason, so a host can tell the author.
    assert.deepEqual(skipped, [['System Only', 'unavailable']]);
  });
});

describe('calco layout', () => {
  const metrics = { ascent: 1, descent: 0.26 };

  test('the box is placed from the browser baseline, so all the leading sits above (LibreOffice)', () => {
    // 28px Outfit: glyph box 35.28px, baseline 28px below its top. Line pitch 47.6px.
    const f = frame([[{ text: 'x', style: style() }], [{ text: 'y', style: style() }]], { y: 400, firstLineHeight: 35.28, lineHeight: 47.6 });
    const box = placeFrame(f, 1280, metrics, 28);
    const baseline = 400 + 28;
    assert.ok(Math.abs(box.y - (baseline - (47.6 - 0.26 * 28))) < 1e-9);
    assert.equal(box.h, 47.6 * 2);
  });

  test("a face with an ascent/descent override: the browser baseline comes from the override, the box from the file's metrics", () => {
    // Newsreader in `typography: editorial`: file metrics 0.735 / 0.265, @font-face override 0.98 / 0.26. At 28px the
    // browser's glyph box is 1.24 em = 34.72px with the baseline 0.98 em = 27.44px below its top. Read with the file's
    // ratio the baseline lands at 34.72 × 0.735 = 25.5px, 0.07 em high.
    const file = { ascent: 0.735, descent: 0.265 };
    const f = frame([[{ text: 'x', style: style() }]], { y: 400, firstLineHeight: 34.72, lineHeight: 47.6 });
    const box = placeFrame(f, 1280, { ...file, line: [0.98, 0.26] }, 28);
    assert.ok(Math.abs(box.y - (400 + 27.44 - (47.6 - 0.265 * 28))) < 1e-9, `top ${box.y}`);
    const legacy = placeFrame(f, 1280, file, 28);
    assert.ok(box.y - legacy.y > 1.5, 'the override moves the baseline down by about 0.07 em');
  });

  test('proportional spacing: the multiple is pitch over the natural line, and the box top is baseline minus multiple × ascent', () => {
    const { spacingMultiple } = require('@laticent/calco');
    const f = frame([[{ text: 'x', style: style() }], [{ text: 'y', style: style() }]], { y: 400, firstLineHeight: 35.28, lineHeight: 47.6 });
    const m = spacingMultiple(f, metrics, 28);
    assert.ok(Math.abs(m - 47.6 / (1.26 * 28)) < 1e-9);
    const box = placeFrame(f, 1280, metrics, 28, 'proportional');
    assert.ok(Math.abs(box.y - (400 + 28 - m * 28)) < 1e-9, `top ${box.y}`);
    assert.equal(box.h, 47.6 * 2);
  });

  // A piece of a line split at an inline icon (reader.ts, SPLIT AT ROOM) carries `before`: PowerPoint, whose boxes never
  // wrap, ends the box there so it does not reach over the icon after it; LibreOffice wraps an .odp box at its width, so
  // there the box keeps its usual slack, or its last word would drop a line.
  test('a split piece\'s box ends at `before` only when capped (PowerPoint), and keeps its slack otherwise (ODP)', () => {
    const f = frame([[{ text: 'Storage', style: style() }]], { x: 100, w: 80, y: 300, firstLineHeight: 35.28, lineHeight: 35.28, before: 181 });
    assert.equal(placeFrame(f, 1280, metrics, 28, 'proportional', true).w, 81);
    assert.ok(placeFrame(f, 1280, metrics, 28).w > 81 + 20, 'uncapped keeps its slack');
    const { before: _b, ...whole } = f;
    assert.equal(placeFrame(whole, 1280, metrics, 28, 'proportional', true).w, placeFrame(whole, 1280, metrics, 28).w, 'a frame with no before is unchanged');
  });

  // One line states 100%: apps disagree where a multiple puts the first baseline (Google Slides drew a 1.3x line about
  // 0.3 em higher), and one line has no pitch to keep. Placed to match, the glyphs land where they did.
  test('a single line states 100% line spacing, placed so its baseline does not move', () => {
    const { spacingMultiple } = require('@laticent/calco');
    const one = frame([[{ text: 'x', style: style() }]], { y: 400, firstLineHeight: 35.28, lineHeight: 47.6 });
    assert.equal(spacingMultiple(one, metrics, 28), 1);
    const box = placeFrame(one, 1280, metrics, 28, 'proportional');
    assert.ok(Math.abs(box.y - (400 + 28 - 28)) < 1e-9, `top ${box.y}: the baseline less one ascent`);
  });

  test('a single line with no leading starts at the glyph top', () => {
    const f = frame([[{ text: 'x', style: style() }]], { y: 300, firstLineHeight: 35.28, lineHeight: 35.28 });
    assert.ok(Math.abs(placeFrame(f, 1280, metrics, 28).y - 300) < 1e-9);
  });

  test('spare width grows on the alignment side and never off the slide', () => {
    const base = { w: 400, lines: [[{ text: 'x', style: style() }]] };
    const left = placeFrame(frame(base.lines, { ...base, x: 100 }), 1280, metrics, 28);
    assert.equal(left.x, 100);
    assert.ok(left.w > 400);
    const center = placeFrame(frame(base.lines, { ...base, x: 440, align: 'center' }), 1280, metrics, 28);
    assert.ok(Math.abs(center.x + center.w / 2 - 640) < 1e-9, 'stays centered');
    const tight = placeFrame(frame(base.lines, { ...base, x: 878 }), 1280, metrics, 28);
    assert.ok(tight.x + tight.w <= 1280 + 1e-9, 'kept on the slide');
  });

  test('applyTransform follows CSS text-transform', () => {
    assert.equal(applyTransform('every slide', 'uppercase'), 'EVERY SLIDE');
    assert.equal(applyTransform('Every Slide', 'lowercase'), 'every slide');
    assert.equal(applyTransform('every slide', 'capitalize'), 'Every Slide');
    assert.equal(applyTransform('as is', 'none'), 'as is');
  });
});


describe('calco fonts — table reads', () => {
  const { embeddingAllowed } = require('@laticent/calco');

  test('USE_TYPO_METRICS picks the OS/2 typographic metrics; without it, hhea', () => {
    assert.deepEqual(readFontMetrics(synthFont()), { ascent: 0.8, descent: 0.3, lineGap: 0 });
    assert.deepEqual(readFontMetrics(synthFont({ useTypo: false })), { ascent: 0.9, descent: 0.2, lineGap: 0 });
  });

  test('a hostile table offset returns null instead of throwing', () => {
    assert.equal(readFontMetrics(synthFont({ headAt: 0x7ffffff0 })), null);
    assert.equal(readFontMetrics(synthFont({ hheaAt: 0x7ffffff0 })), null);
  });

  test('fsType: restricted-license faces are refused, every other kind embeds', () => {
    assert.equal(embeddingAllowed(synthFont({ fsType: 0x0002 })), false, 'restricted');
    for (const fsType of [0x0000, 0x0004, 0x0008]) assert.equal(embeddingAllowed(synthFont({ fsType })), true, `fsType ${fsType}`);
    assert.equal(embeddingAllowed(new Uint8Array(4)), false, 'unreadable');
  });

  test('prepareFonts drops a face whose license forbids embedding', async () => {
    const deck = { width: 1, height: 1, slides: [{ image: ONE_PX_PNG, frames: [frame([[{ text: 'a', style: style() }]])] }] };
    const skipped = [];
    const fonts = await prepareFonts(deck, { font: () => synthFont({ fsType: 0x0002 }) }, (face, why) => skipped.push([face.family, why]));
    assert.deepEqual(fonts, []);
    assert.deepEqual(skipped.map(([, why]) => why), ['license'], 'the refusal is reported, not silent');
  });
});
