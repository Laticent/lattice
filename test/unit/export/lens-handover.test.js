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
