/**
 * Unit: the hand-over page (lib/export/lens-handover.js, #1854): one file, a view picker, each view's player kept as data
 * the page cannot be broken out of, in a sandboxed frame.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { handOverHtml } = require('../../../lib/export/lens-handover.js');

const page = handOverHtml({
  title: 'Q3 <review>',
  lang: 'en',
  lenses: [
    { id: 'full', label: 'Full deck', html: '<!DOCTYPE html><html><body><script>var a = "</script>";</script>\u2028</body></html>' },
    { id: 'board', label: 'For the "board" & <co>', html: '<p>board</p>' },
  ],
});

test('one option per view, in order, labels escaped', () => {
  assert.match(page, /<option value="0">Full deck<\/option><option value="1">For the &quot;board&quot; &amp; &lt;co&gt;<\/option>/);
  assert.match(page, /<title>Q3 &lt;review&gt;<\/title>/);
});

test('each player rides as JSON no `</script>` or line separator can break out of', () => {
  const json = /<script type="application\/json" id="lh-docs">([^<]*)<\/script>/.exec(page);
  assert.ok(json, 'the views are one JSON script with no < inside');
  const docs = JSON.parse(json[1]);
  assert.equal(docs.length, 2);
  assert.match(docs[0], /<\/script>";<\/script>\u2028/);
  assert.doesNotMatch(json[1], /\u2028/);
});

test('the frame is sandboxed to scripts alone: no player reaches this page or another view', () => {
  assert.match(page, /<iframe [^>]*sandbox="allow-scripts"[^>]*>/);
  assert.doesNotMatch(page, /allow-same-origin/);
});

test('no view to hand over is an error, never an empty page', () => {
  assert.throws(() => handOverHtml({ title: 't', lenses: [] }), /no lens/);
});

test('the View bar takes each player\'s own light or dark, never the device\'s alone (the iPhone dark-mode clash)', () => {
  const { colorSchemeOf } = require('../../../lib/export/lens-handover.js');
  assert.equal(colorSchemeOf('<html lang="en" data-lp-scheme="light">'), 'light');
  assert.equal(colorSchemeOf('<html lang="en" data-lp-scheme="dark" data-lp-deck-mode="dark">'), 'dark');
  assert.equal(colorSchemeOf('<html data-lp-scheme="system">'), 'light dark');
  assert.equal(colorSchemeOf('<p>no scheme named</p>'), 'light');
  const two = handOverHtml({
    title: 't',
    lenses: [
      { id: 'a', label: 'A', html: '<html data-lp-scheme="light"></html>' },
      { id: 'b', label: 'B', html: '<html data-lp-scheme="dark"></html>' },
    ],
  });
  // The page itself is light until a view says otherwise: a device in dark mode alone must not turn it dark.
  assert.match(two, /:root\{color-scheme:light\}/);
  assert.doesNotMatch(two, /color-scheme:light dark/);
  const schemes = /<script type="application\/json" id="lh-schemes">([^<]*)<\/script>/.exec(two);
  assert.deepEqual(JSON.parse(schemes[1]), ['light', 'dark']);
  assert.match(two, /document\.documentElement\.style\.colorScheme=schemes\[i\]/);
});
