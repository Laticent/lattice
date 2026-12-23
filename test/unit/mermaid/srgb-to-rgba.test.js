/**
 * Unit: the preview reader hands Mermaid a see-through color in the form the PDF path does.
 *
 * Chromium serializes a computed `color-mix(…, transparent)` (the containment washes, token system 1.0,
 * #3562) as `color(srgb r g b / a)`, which Mermaid's color parser rejects. `srgbToRgba` (lib/palette/voice-reader.js) turns it into the
 * `rgba(R,G,B,a)` the offline resolver writes for the same token, so both paths agree. The HTML player's
 * bake carries an inline copy of the parse (standalone-svg.js `resolveColor`); the last test holds the two
 * together on what Chromium actually emits.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { srgbToRgba } = require('../../../lib/palette/voice-reader');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr');

test('a computed wash becomes the offline resolver\'s rgba(), byte for byte', () => {
  // The value Chromium reports for `color-mix(in srgb, #0A1628 5%, transparent)`, measured.
  const computed = 'color(srgb 0.0392157 0.0862745 0.156863 / 0.05)';
  const offline = resolveTokenExpr('color-mix(in srgb, #0A1628 5%, transparent)', {}, false);
  assert.equal(offline, 'rgba(10,22,40,0.050)');
  assert.equal(srgbToRgba(computed), offline);
});

test('`none` reads as 0, and a channel or the alpha may be a percentage', () => {
  assert.equal(srgbToRgba('color(srgb none 1 none / 0.5)'), 'rgba(0,255,0,0.500)');
  assert.equal(srgbToRgba('color(srgb 100% 50% 0% / 25%)'), 'rgba(255,128,0,0.250)');
  assert.equal(srgbToRgba('color(srgb 1 1 1 / none)'), 'rgba(0, 0, 0, 0)', '`none` alpha is 0, so transparent');
});

test('an alpha that rounds to 1 is opaque rgb(); an alpha of 0 is the reader\'s "resolved nothing" string', () => {
  assert.equal(srgbToRgba('color(srgb 1 1 1)'), 'rgb(255, 255, 255)');
  assert.equal(srgbToRgba('color(srgb 1 1 1 / 0.9995)'), 'rgb(255, 255, 255)');
  assert.equal(srgbToRgba('color(srgb 1 1 1 / 0.9994)'), 'rgba(255,255,255,0.999)');
  // The browser voice reader (lib/palette/voice-reader.js, moved from mermaid.hydrate.js in #3666 S5) treats exactly
  // `rgba(0, 0, 0, 0)` as an unresolved probe; a transparent token must land there.
  assert.equal(srgbToRgba('color(srgb 0.2 0.4 0.6 / 0)'), 'rgba(0, 0, 0, 0)');
  const hydrate = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'palette', 'voice-reader.js'), 'utf8');
  assert.match(hydrate, /c !== 'rgba\(0, 0, 0, 0\)'/, 'the reader still checks that exact string');
});

test('every other form passes through untouched', () => {
  for (const v of ['#0A1628', 'rgb(10, 22, 40)', 'rgba(10, 22, 40, 0.5)', '', 'color(display-p3 1 0 0)', 'color(srgb red 0 0)']) {
    assert.equal(srgbToRgba(v), v);
  }
});

test('the player bake\'s inline copy reads Chromium\'s output the same way', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'chart-family', 'shared', 'standalone-svg.js'), 'utf8');
  const lit = /const m = (\/\^color\\\(srgb [^\n]*?\$\/)\.exec\(c\);/.exec(src);
  assert.ok(lit, 'standalone-svg.js resolveColor must still carry its color(srgb) regex');
  // biome-ignore lint/security/noGlobalEval: the shipped regex literal, evaluated as written.
  const inline = eval(lit[1]);
  // What Chromium computes: plain numbers, single spaces, ` / ` before the alpha.
  for (const computed of [
    'color(srgb 0.0392157 0.0862745 0.156863 / 0.05)',
    'color(srgb 1 1 1 / 0.05)',
    'color(srgb 0.0588235 0.0588235 0.054902 / 0.05)',
  ]) {
    const m = inline.exec(computed);
    assert.ok(m, `the inline regex must read ${computed}`);
    const inlineCh = [m[1], m[2], m[3]].map((x) => Math.round(Math.min(1, Math.max(0, Number(x))) * 255));
    const shared = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(srgbToRgba(computed));
    assert.deepEqual(inlineCh, shared.slice(1, 4).map(Number), computed);
    assert.equal(Number(m[4]), Number(shared[4]), computed);
  }
});
