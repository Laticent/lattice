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
