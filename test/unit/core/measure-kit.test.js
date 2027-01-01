/**
 * measure-kit — the shared measuring lifecycle behind `collage` and `logo-wall`
 * (lib/core/measure-kit.js; decision note 2026-10-16-mosaico-layout-library.md §4.5, §8 item 4).
 */
const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const kit = require('../../../lib/core/measure-kit');

const doc = () => new JSDOM('<!doctype html><body><ul id="l"><li></li></ul><ul id="m"><li></li></ul></body>').window.document;
// One event-loop turn: every settled promise's handlers have run when it resolves. A signal, not a duration (#32).
const tick = () => new Promise((r) => setImmediate(r));
const never = () => new Promise(() => {});

test.beforeEach(() => kit.forget());

test('run: every shape known now finishes in the same task, with no frame between', () => {
  const d = doc();
  const list = d.getElementById('l');
  const seen = [];
  kit.run({ list, attr: 'data-x', sources: [() => 1.5, () => 0.5], finish: (v) => { seen.push(v); list.setAttribute('data-x', 'packed'); } });
  assert.deepEqual(seen, [[1.5, 0.5]]);
  assert.equal(list.getAttribute('data-x'), 'packed', 'never observed as measuring after the call');
});

test('run: holds the list as measuring until the last shape arrives, then finishes once', async () => {
  const d = doc();
  const list = d.getElementById('l');
  let release;
  const slow = new Promise((r) => { release = r; });
  const calls = [];
  kit.run({ list, attr: 'data-x', sources: [() => 2, () => slow], finish: (v) => calls.push(v) });
  assert.equal(list.getAttribute('data-x'), 'measuring');
  assert.equal(calls.length, 0);
  release(0.75);
  await tick();
  assert.deepEqual(calls, [[2, 0.75]]);
});

test('stability rule: a second run on a list being measured is refused, and a late arrival never re-packs', async () => {
  const d = doc();
  const list = d.getElementById('l');
  let release;
  const slow = new Promise((r) => { release = r; });
  const calls = [];
  assert.equal(kit.run({ list, attr: 'data-x', sources: [() => slow], finish: (v) => calls.push(v) }), true);
  assert.equal(kit.run({ list, attr: 'data-x', sources: [() => 9], finish: (v) => calls.push(['second', v]) }), false);
  release(1);
  await tick();
  await tick();
  assert.deepEqual(calls, [[1]], 'one finish, from the first run');
});

test('cap: finishes with what is known when a shape never arrives', async (t) => {
  // The cap is a timer, so the test moves a mocked clock past it rather than sleeping three caps' worth.
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const d = doc();
  const list = d.getElementById('l');
  const calls = [];
  kit.run({ list, attr: 'data-x', sources: [() => 1, never], finish: (v) => calls.push(v), cap: 20 });
  await tick();
  mock.timers.tick(19);
  assert.deepEqual(calls, [], 'not before the cap');
  mock.timers.tick(1);
  await tick();
  assert.deepEqual(calls, [[1, null]]);
});

test('a source that throws or rejects reads as unknown and does not stop the others', async () => {
  const d = doc();
  const list = d.getElementById('l');
  const calls = [];
  kit.run({ list, attr: 'data-x', sources: [() => { throw new Error('x'); }, () => Promise.reject(new Error('y')), () => 3], finish: (v) => calls.push(v) });
  await tick();
  assert.deepEqual(calls, [[null, null, 3]]);
});

test('registry: idle resolves true when the last run finishes, false at its own cap', async () => {
  const d = doc();
  const a = d.getElementById('l');
  const b = d.getElementById('m');
  const reg = kit.registryOf(d);
  assert.equal(await reg.idle(10), true, 'nothing measuring: idle at once');
  let release;
  const slow = new Promise((r) => { release = r; });
  kit.run({ list: a, attr: 'data-x', sources: [() => slow], finish: () => {} });
  kit.run({ list: b, attr: 'data-y', sources: [never], finish: () => {}, cap: 5000 });
  assert.equal(await reg.idle(15), false, 'one list still measuring at the cap');
  release(1);
  await tick();
  const waiting = reg.idle(500);
  reg.settle();
  assert.equal(await waiting, true);
});

test('registry: settle finishes every run still measuring with what is known, and says how many', async () => {
  const d = doc();
  const a = d.getElementById('l');
  const calls = [];
  kit.run({ list: a, attr: 'data-x', sources: [() => 2, never], finish: (v) => { calls.push(v); a.setAttribute('data-x', 'fallback'); } });
  assert.equal(a.getAttribute('data-x'), 'measuring');
  assert.equal(kit.registryOf(d).settle(), 1);
  assert.deepEqual(calls, [[2, null]]);
  assert.equal(a.getAttribute('data-x'), 'fallback', 'never left measuring');
  assert.equal(kit.registryOf(d).settle(), 0);
});

test('remember: shares one Promise per key, keeps a shape, forgets a failure so a later visit retries', async () => {
  let loads = 0;
  const load = (v) => () => { loads++; return Promise.resolve(v); };
  const p1 = kit.remember('u', load(2));
  const p2 = kit.remember('u', load(99));
  assert.equal(p1, p2, 'the same Promise while it is in flight');
  assert.equal(await p1, 2);
  assert.equal(kit.remember('u', load(99)), 2, 'a kept shape answers at once, with no new load');
  assert.equal(loads, 1);
  assert.equal(await kit.remember('bad', () => Promise.resolve(null)), null);
  assert.equal(await kit.remember('bad', load(4)), 4, 'a null was not kept');
  assert.equal(await kit.remember('rej', () => Promise.reject(new Error('net'))), null);
  assert.equal(await kit.remember('rej', load(5)), 5, 'a rejection was forgotten');
});

test('aspectOfImage: a loaded image answers now; an unloaded one answers on load, and again from memory', async () => {
  const d = doc();
  const mk = (complete, w, h, src) => {
    const im = d.createElement('img');
    Object.defineProperties(im, { complete: { get: () => complete }, naturalWidth: { get: () => w }, naturalHeight: { get: () => h }, src: { get: () => src } });
    return im;
  };
  assert.equal(kit.aspectOfImage(mk(true, 300, 200, 'a.png')), 1.5);
  assert.equal(kit.aspectOfImage(mk(true, 0, 0, 'broken.png')), null, 'a broken image is complete and unknown, not awaited');
  let state = { complete: false, w: 0, h: 0 };
  const im = d.createElement('img');
  Object.defineProperties(im, { complete: { get: () => state.complete }, naturalWidth: { get: () => state.w }, naturalHeight: { get: () => state.h }, src: { get: () => 'late.png' } });
  const p = kit.aspectOfImage(im);
  assert.equal(typeof p.then, 'function');
  state = { complete: true, w: 100, h: 400 };
  im.dispatchEvent(new d.defaultView.Event('load'));
  assert.equal(await p, 0.25);
  const again = mk(false, 0, 0, 'late.png');
  assert.equal(kit.aspectOfImage(again), 0.25, 'a revisit that re-creates the image does not wait');
});

test('a finish that throws leaves the list as the unpacked grid, and settle still reaches the other lists', () => {
  const d = doc();
  const a = d.getElementById('l');
  const b = d.getElementById('m');
  const seen = [];
  kit.run({ list: a, attr: 'data-x', sources: [never], finish: () => { throw new Error('boom'); } });
  kit.run({ list: b, attr: 'data-x', sources: [never], finish: (v) => seen.push(v) });
  assert.doesNotThrow(() => kit.registryOf(d).settle());
  assert.equal(a.getAttribute('data-x'), 'fallback', 'never left measuring, which the CSS hides');
  assert.deepEqual(seen, [[null]]);
  assert.equal(kit.registryOf(d).runs.size, 0);
});

test('remember with keepNull keeps a successful read that found no shape, and still forgets a rejection', async () => {
  let loads = 0;
  const unreadable = () => { loads++; return Promise.resolve(null); };
  assert.equal(await kit.remember('svg', unreadable, { keepNull: true }), null);
  assert.equal(kit.remember('svg', unreadable, { keepNull: true }), null);
  assert.equal(loads, 1, 'asked once');
  await kit.remember('down', () => Promise.reject(new Error('net')), { keepNull: true });
  assert.equal(await kit.remember('down', () => Promise.resolve(2), { keepNull: true }), 2);
});

test('aspectOfImage forgets a URL whose image is broken now', () => {
  const d = doc();
  const mk = (complete, w, h) => {
    const im = d.createElement('img');
    Object.defineProperties(im, { complete: { get: () => complete }, naturalWidth: { get: () => w }, naturalHeight: { get: () => h }, src: { get: () => 'same.png' } });
    return im;
  };
  assert.equal(kit.aspectOfImage(mk(true, 300, 100)), 3);
  assert.equal(kit.aspectOfImage(mk(true, 0, 0)), null);
  const p = kit.aspectOfImage(mk(false, 0, 0));
  assert.equal(typeof p.then, 'function', 'an old shape does not answer for a broken image');
});

test('a late item: a list packed at the cap without it is packed once more when it arrives, and never again', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const d = doc();
  const list = d.getElementById('l');
  const calls = [];
  const arrive = [];
  const late = () => new Promise((r) => { arrive.push(r); });
  kit.run({ list, attr: 'data-x', sources: [() => 1, late, late], finish: (v) => calls.push(v), cap: 20 });
  const reg = kit.registryOf(d);
  mock.timers.tick(20);
  assert.deepEqual(calls, [[1, null, null]]);
  arrive[0](2);
  await tick();
  assert.equal(calls.length, 1, 'not packed for each arrival');
  assert.equal(reg.runs.size, 1, 'an export still waits for the last one');
  arrive[1](3);
  await tick();
  assert.deepEqual(calls[1], [1, 2, 3]);
  assert.equal(calls.length, 2);
  assert.equal(reg.runs.size, 0);
});

test('a late item that never loads changes nothing, and settle() ends the wait for one', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const d = doc();
  const calls = [];
  const arrive = [];
  const late = () => new Promise((r) => { arrive.push(r); });
  for (const id of ['l', 'm']) kit.run({ list: d.getElementById(id), attr: 'data-x', sources: [late], finish: (v) => calls.push(v), cap: 20 });
  mock.timers.tick(20);
  assert.deepEqual(calls, [[null], [null]]);
  arrive[0](null);
  await tick();
  assert.equal(calls.length, 2, 'a broken picture: the slide stays');
  assert.equal(kit.registryOf(d).settle(), 1);
  assert.equal(calls.length, 2, 'already packed with what is known');
  arrive[1](4);
  await tick();
  assert.equal(calls.length, 2, 'an export has read the slide: it may not move after');
});

// An SVG with no size of its own: the browser rounds it (300 x 188 in Firefox), the file says 800 x 500.
const svgPage = (answer) => {
  const d = new JSDOM('<!doctype html><body><img id="i"></body>', { url: 'https://deck.test/' }).window.document;
  const asked = [];
  d.defaultView.fetch = (url) => { asked.push(url); return answer(url); };
  const img = (src, w, h) => {
    const el = d.createElement('img');
    Object.defineProperties(el, { complete: { value: true }, naturalWidth: { value: w }, naturalHeight: { value: h } });
    el.setAttribute('src', src);
    return el;
  };
  return { asked, img };
};
const reply = (type, body) => Promise.resolve({ ok: true, status: 200, headers: { get: () => type }, text: () => Promise.resolve(body) });
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"/>';

test('an SVG answers with the shape its file states, not the one the browser rounded, and at once when seen before', async () => {
  const { asked, img } = svgPage(() => reply('image/svg+xml', SVG));
  for (const src of ['/a.svg', 'blob:https://deck.test/1']) {
    assert.equal(await kit.aspectOfImage(img(src, 300, 188)), 1.6);
    assert.equal(kit.aspectOfImage(img(src, 300, 188)), 1.6, 'known, in the same task');
  }
  assert.equal(asked.length, 2);
  assert.equal(kit.aspectOfImage(img(`data:image/svg+xml,${encodeURIComponent(SVG)}`, 300, 188)), 1.6, 'its own address holds the text');
});

test('the browser\'s own number stands for a photo, for another site\'s SVG, and for a file the page may not read', async () => {
  const { asked, img } = svgPage((url) => (/refused/.test(url) ? Promise.reject(new Error('refused')) : reply('image/png', '')));
  assert.equal(kit.aspectOfImage(img('/photo.jpg', 801, 533)), 801 / 533);
  assert.equal(kit.aspectOfImage(img('https://other.test/a.svg', 300, 188)), 300 / 188);
  assert.deepEqual(asked, []);
  assert.equal(await kit.aspectOfImage(img('blob:https://deck.test/photo', 801, 533)), 801 / 533);
  assert.equal(kit.aspectOfImage(img('blob:https://deck.test/photo', 801, 533)), 801 / 533, 'asked once');
  assert.equal(await kit.aspectOfImage(img('/refused.svg', 300, 188)), 300 / 188);
  assert.equal(kit.aspectOfImage(img('/gone.svg', 0, 0)), null, 'a broken picture has no shape');
});

test('a slide\'s shape comes from its size, so a hidden slide has one', () => {
  const d = new JSDOM('<!doctype html><body><section style="display:none;width:960px;height:720px"></section></body>').window.document;
  assert.equal(kit.slideAspectOf(d.querySelector('section')), 4 / 3);
  d.querySelector('section').style.cssText = 'display:none;width:100%;height:100%';
  assert.equal(kit.slideAspectOf(d.querySelector('section')), undefined, 'a percentage is not a size');
});

// A list on a mocked clock, with every pack it gets, for the cases past the cap.
function lateList(t) {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const d = doc();
  const list = d.getElementById('l');
  const calls = [];
  return { d, list, calls };
}

test('an SVG whose text never comes: the browser\'s number stands in at the cap, and the exact shape still wins later', async (t) => {
  const { d, list, calls } = lateList(t);
  let release;
  kit.run({ list, attr: 'data-x', sources: [() => 2, () => new Promise((r) => { release = r; }), never], standIn: (i) => (i === 1 ? 1.59 : null), finish: (v) => calls.push(v), cap: 50 });
  mock.timers.tick(50);
  assert.deepEqual(calls, [[2, 1.59, null]]);
  kit.registryOf(d).settle();
  kit.run({ list, attr: 'data-x', sources: [() => new Promise((r) => { release = r; })], standIn: () => 1.59, finish: (v) => calls.push(v), cap: 50 });
  mock.timers.tick(50);
  release(1.6);
  await tick();
  assert.deepEqual(calls.slice(1), [[1.59], [1.6]]);
});

test('a second run on a list that still waits for a late item takes over from the first', async (t) => {
  const { d, list, calls } = lateList(t);
  let first;
  kit.run({ list, attr: 'data-x', sources: [() => new Promise((r) => { first = r; })], finish: (v) => calls.push(['first', ...v]), cap: 50 });
  mock.timers.tick(50);
  let second;
  assert.equal(kit.run({ list, attr: 'data-x', sources: [() => new Promise((r) => { second = r; })], finish: (v) => calls.push(['second', ...v]), cap: 50 }), true);
  first(1);
  second(2);
  await tick();
  assert.deepEqual(calls, [['first', null], ['second', 2]], 'the first run packs nothing more');
  assert.equal(await kit.registryOf(d).idle(10), true);
});

test('nobody waits for a list that has left the page', async () => {
  const d = doc();
  const list = d.getElementById('l');
  kit.run({ list, attr: 'data-x', sources: [never], finish: () => {} });
  const reg = kit.registryOf(d);
  list.remove();
  assert.equal(await reg.idle(60000), true);
  assert.equal(reg.runs.size, 0);
});
