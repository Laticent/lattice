/**
 * css-scan's on-device test (`urlIsLocal`) strips quotes only from a target that was written quoted (Segno P5c PR 2).
 * An unquoted url whose decoded value starts and ends with a quote (`u\72l(\"#f\")`), and an image-set() string whose
 * contents hold quotes, name a relative path the browser fetches from its own origin; the old default strip read them as
 * the fragment `#f` or as a `data:` URI and passed them. Chromium fetched `…/collect?deck=secret%22` for the image-set one.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findCssExfil } = require('../../../lib/core/css-scan.js');

const rules = (css) => findCssExfil(css).map((f) => f.rule);

test('quotes inside an unquoted url or an image-set string are part of the address', () => {
  for (const css of [
    'a{b:u\\72l(\\"#f\\")}',
    'a{b:url(\\"#f\\")}',
    "a{b:url(\\'#f\\')}",
    `section.x{background-image:image-set('"data:x/../../../collect?deck=secret"' 1x)}`,
    'a{b:image-set("\\"#f\\"" 1x)}',
  ]) assert.deepEqual(rules(css), ['css-url-remote'], css);
});

test('a quoted or plain fragment and a data: URI stay on the device', () => {
  for (const css of ['a{b:url("#f")}', 'a{b:url(#f)}', 'a{b:url( "#f" )}', 'a{b:image-set("#f" 1x)}', 'a{b:url(data:image/png,AA)}']) {
    assert.deepEqual(rules(css), [], css);
  }
});

test('only C0 controls and space are trimmed from an address, as the URL parser trims (the #3746 red team, round 2)', () => {
  // `String.prototype.trim` also took U+00A0, U+FEFF, U+2028 and the other Unicode spaces. Chromium keeps them, so each of
  // these resolved a relative path and fetched `/collect` from the page's own origin.
  for (const sp of ['\\a0 ', '\\feff ', '\\2028 ', '\\2029 ', '\\1680 ', '\\202f ', '\\3000 ', ' ']) {
    for (const css of [
      `section.x .a{background:url("${sp}data:/../collect?deck=secret")}`,
      `section.x .a{background:image-set("${sp}data:/../collect?deck=secret" 1x)}`,
      `section.x .a{background:url(${sp}data:/../collect?unq=1)}`,
      `section.x .a{background:url("${sp}#a")}`,
    ]) assert.deepEqual(rules(css), ['css-url-remote'], JSON.stringify(css));
  }
  // The URL parser does trim C0 controls and space, so those stay on the device.
  for (const css of ['a{b:url(" #f ")}', 'a{b:url("\\9 #f")}', 'a{b:url("\\c data:,x")}']) assert.deepEqual(rules(css), [], css);
});
