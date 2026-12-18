/**
 * Unit: the hand-over page (lib/export/lens-handover.js, #1854, #4063): one file, each view's player kept as data the page
 * cannot be broken out of, in a sandboxed frame; the View picker is drawn by the player, from the list this page posts.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { handOverHtml } = require('../../../lib/export/lens-handover.js');

const page = handOverHtml({
  title: 'Q3 <review>',
  lang: 'en',
  lenses: [
    { id: 'full', label: 'Full deck', html: '<!DOCTYPE html><html><body><script>var a = "</script>";</script>\u2028</body></html>' },
    { id: 'board', label: 'For the "board" & <co>', html: '<p>board</p>' },
  ],
});

test('the view list rides as JSON, in order, and the page draws no bar of its own', () => {
  const views = /<script type="application\/json" id="lh-views">([^<]*)<\/script>/.exec(page);
  assert.ok(views, 'the labels are one JSON script with no < inside');
  assert.deepEqual(JSON.parse(views[1]), ['Full deck', 'For the "board" & <co>']);
  assert.match(page, /<title>Q3 &lt;review&gt;<\/title>/);
  assert.doesNotMatch(page, /lh-bar|<select|<header/);
  assert.match(page, /<iframe class="lh-frame" id="lh-frame" title="Full deck"/);
  assert.deepEqual(JSON.parse(/<script type="application\/json" id="lh-ids">([^<]*)<\/script>/.exec(page)[1]), ['full', 'board']);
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

test('the page carries no color scheme of its own: the player\'s bar is the only bar', () => {
  assert.doesNotMatch(page, /color-scheme|colorScheme|lh-schemes/);
});

// The page's script, run for real against a stub frame (node:vm): what it posts, what it accepts, and what it ignores.
function shell(lenses) {
  const html = handOverHtml({ title: 't', lenses });
  const script = /<script>\n([\s\S]*?)<\/script>/.exec(html)[1];
  const json = (id) => new RegExp(`<script type="application/json" id="${id}">([^<]*)</script>`).exec(html)[1];
  const posted = [];
  const frameListeners = {};
  const winListeners = {};
  // JSON round-trip: the script's objects come from the vm's realm, and deepStrictEqual compares prototypes.
  const contentWindow = { postMessage: (data, origin) => posted.push(JSON.parse(JSON.stringify({ data, origin }))) };
  const frame = { title: '', srcdoc: '', focused: 0, contentWindow, addEventListener: (t, f) => { frameListeners[t] = f; }, focus() { this.focused++; } };
  const els = { 'lh-docs': { textContent: json('lh-docs') }, 'lh-views': { textContent: json('lh-views') }, 'lh-ids': { textContent: json('lh-ids') }, 'lh-frame': frame };
  vm.runInNewContext(script, { document: { getElementById: (id) => els[id] }, addEventListener: (t, f) => { winListeners[t] = f; }, JSON });
  return {
    frame,
    posted,
    load: () => frameListeners.load(),
    message: (source, data) => winListeners.message({ source, data }),
  };
}

test('the page posts its views after its own load, swaps on a pick from its frame, and refocuses the new player', () => {
  const s = shell([{ id: 'a', label: 'A', html: '<p>a</p>' }, { id: 'b', label: 'B', html: '<p>b</p>' }]);
  assert.equal(s.frame.srcdoc, '<p>a</p>');
  s.load();
  assert.deepEqual(s.posted, [{ data: { type: 'lattice:lens-views', views: ['A', 'B'], ids: ['a', 'b'], current: 0, scheme: null, focus: false }, origin: '*' }]);
  s.message(s.frame.contentWindow, { type: 'lattice:lens-pick', index: 1, scheme: 'dark' });
  assert.equal(s.frame.srcdoc, '<p>b</p>');
  assert.equal(s.frame.title, 'B');
  s.load();
  assert.deepEqual(s.posted[1].data, { type: 'lattice:lens-views', views: ['A', 'B'], ids: ['a', 'b'], current: 1, scheme: 'dark', focus: true });
});

test('the page ignores a pick from any other window, out of range, or of the wrong shape', () => {
  const s = shell([{ id: 'a', label: 'A', html: '<p>a</p>' }, { id: 'b', label: 'B', html: '<p>b</p>' }]);
  s.load();
  for (const [source, data] of [
    [{}, { type: 'lattice:lens-pick', index: 1 }],
    [s.frame.contentWindow, { type: 'lattice:lens-pick', index: 2 }],
    [s.frame.contentWindow, { type: 'lattice:lens-pick', index: -1 }],
    [s.frame.contentWindow, { type: 'lattice:lens-pick', index: 0.5 }],
    [s.frame.contentWindow, { type: 'lattice:lens-pick', index: '1' }],
    [s.frame.contentWindow, { type: 'other', index: 1 }],
    [s.frame.contentWindow, null],
  ]) s.message(source, data);
  assert.equal(s.frame.srcdoc, '<p>a</p>');
});

test('once the frame leaves for another page, the page sends it nothing and takes no pick from it', () => {
  const s = shell([{ id: 'a', label: 'A', html: '<p>a</p>' }, { id: 'b', label: 'B', html: '<p>b</p>' }]);
  s.load();
  assert.equal(s.posted.length, 1);
  // A link in the player navigates the frame itself: a load the page did not start.
  s.load();
  assert.equal(s.posted.length, 1, 'the view list never reaches a page the reader followed a link to');
  s.message(s.frame.contentWindow, { type: 'lattice:lens-pick', index: 1 });
  assert.equal(s.frame.srcdoc, '<p>a</p>', 'that page cannot switch the view');
});
