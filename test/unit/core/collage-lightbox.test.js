// The collage lightbox core: DOM only, so JSDOM exercises the parts that do not need layout —
// the source allowlist, caption safety, the close paths, scroll lock and focus return. The glide
// math needs real rects and is driven in a real browser (see the PR's evidence section).
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { virtualClock } = require('../../helpers/runtime-boot');

let open;
test.before(async () => {
  ({ openCollageLightbox: open } = await import('../../../lib/core/collage-lightbox.mjs'));
});

function page() {
  const dom = new JSDOM('<!doctype html><body><button id="t">tile</button></body>', { pretendToBeVisual: true });
  const doc = dom.window.document;
  // The close tears down on a timer (`setTimeout(teardown, 0)` under reduced motion). A virtual clock lets a test wait
  // for that timer to have run, a signal, where a 20 ms sleep hoped it had (HARD RULE #32).
  const { settle } = virtualClock(dom.window);
  return { dom, doc, win: dom.window, settle };
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('refuses a source outside the allowlist', () => {
  const { doc } = page();
  for (const src of ['javascript:alert(1)', 'data:text/html,<b>', 'file:///etc/passwd', '//evil.test/a.png', '', 'vbscript:x']) {
    assert.equal(open(doc, { src, reducedMotion: true }), null, src);
  }
  assert.equal(doc.querySelector('.collage-lightbox'), null);
});

test('accepts http, https, blob and data:image sources', () => {
  for (const src of ['http://a.test/x.jpg', 'https://a.test/x.jpg', 'blob:https://a.test/1', PNG]) {
    const { doc } = page();
    const h = open(doc, { src, reducedMotion: true });
    assert.ok(h, src);
    assert.equal(doc.querySelector('.collage-lightbox img').getAttribute('src'), src);
  }
});

test('the caption is text, never markup', () => {
  const { doc } = page();
  const hostile = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';
  open(doc, { src: PNG, alt: hostile, reducedMotion: true });
  const p = doc.querySelector('.collage-lightbox p');
  assert.equal(p.textContent, hostile);
  assert.equal(p.children.length, 0);
  assert.equal(doc.querySelectorAll('.collage-lightbox img').length, 1, 'only the photo itself');
  assert.equal(doc.querySelectorAll('script').length, 0);
});

test('Escape closes it, returns focus and restores scroll', async () => {
  const { doc, win, settle } = page();
  doc.getElementById('t').focus();
  doc.documentElement.style.overflow = 'auto';
  let closed = 0;
  open(doc, { src: PNG, alt: 'x', reducedMotion: true, onClose: () => closed++ });
  assert.equal(doc.documentElement.style.overflow, 'hidden');
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  assert.equal(doc.querySelector('.collage-lightbox'), null);
  assert.equal(doc.documentElement.style.overflow, 'auto');
  assert.equal(doc.activeElement.id, 't');
  assert.equal(closed, 1, 'onClose fires once');
});

test('the close button closes it; a click on the photo does not', async () => {
  const { doc, win, settle } = page();
  open(doc, { src: PNG, alt: 'x', reducedMotion: true });
  doc.querySelector('.collage-lightbox img').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  assert.ok(doc.querySelector('.collage-lightbox'), 'photo click leaves it open');
  doc.querySelector('.collage-lightbox button').click();
  await settle();
  assert.equal(doc.querySelector('.collage-lightbox'), null);
});

test('a backdrop click inside the first 400 ms is the opening gesture\'s ghost click and is ignored', () => {
  const { doc, win } = page();
  open(doc, { src: PNG, alt: 'x', reducedMotion: true });
  doc.querySelector('.collage-lightbox').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  assert.ok(doc.querySelector('.collage-lightbox'));
});

test('while open it consumes Space and arrows so the deck behind does not advance', () => {
  const { doc, win } = page();
  open(doc, { src: PNG, alt: 'x', reducedMotion: true });
  for (const key of [' ', 'ArrowRight', 'ArrowLeft', 'PageDown']) {
    const e = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    doc.dispatchEvent(e);
    assert.equal(e.defaultPrevented, true, key);
  }
});

test('while open NO key reaches the deck behind it (Home, End, n, digits)', () => {
  const { doc, win } = page();
  const seen = [];
  win.addEventListener('keydown', (e) => seen.push(e.key));
  open(doc, { src: PNG, alt: 'x', reducedMotion: true });
  for (const key of ['Home', 'End', 'n', 'N', '3', 'f', ' ', 'ArrowRight']) {
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
  assert.deepEqual(seen, [], 'a window-level listener (the deck transport) saw nothing');
});

test('closeNow tears down at once and restores scroll, so a second open cannot stack locks', () => {
  const { doc } = page();
  doc.documentElement.style.overflow = 'auto';
  const a = open(doc, { src: PNG, alt: 'a', reducedMotion: true });
  a.closeNow();
  assert.equal(doc.querySelector('.collage-lightbox'), null);
  assert.equal(doc.documentElement.style.overflow, 'auto');
  const b = open(doc, { src: PNG, alt: 'b', reducedMotion: true });
  b.closeNow();
  assert.equal(doc.documentElement.style.overflow, 'auto', 'the page is scrollable again');
});

test('closing twice is safe and onClose still fires once', async () => {
  const { doc, settle } = page();
  let closed = 0;
  const h = open(doc, { src: PNG, reducedMotion: true, onClose: () => closed++ });
  h.close();
  h.close();
  await settle();
  assert.equal(closed, 1);
  assert.equal(doc.querySelector('.collage-lightbox'), null);
});

test('the core closes over nothing at module scope, so .toString() inlining holds', async () => {
  const src = open.toString();
  // Re-create the function from its own source in a bare scope: any module-level reference throws.
  const rebuilt = new Function(`return (${src})`)();
  const { doc } = page();
  assert.ok(rebuilt(doc, { src: PNG, reducedMotion: true }));
});

// ── tap versus drag (lib/core/collage-tap.mjs, shared by the Studio and the exported player) ──
test('collageDragged: travel past 8 px (|dx| + |dy|) is a drag; less, or no press, is a tap', async () => {
  const { collageDragged, COLLAGE_TAP_SLOP } = await import('../../../lib/core/collage-tap.mjs');
  assert.equal(COLLAGE_TAP_SLOP, 8);
  const down = { x: 100, y: 100 };
  assert.equal(collageDragged(down, 100, 100), false, 'a still click is a tap');
  assert.equal(collageDragged(down, 104, 104), false, 'exactly 8 px is a tap');
  assert.equal(collageDragged(down, 105, 104), true, '9 px is a drag');
  assert.equal(collageDragged(down, 40, 100), true, 'a drag to the left');
  assert.equal(collageDragged(down, 100, 160), true, 'a drag downward');
  assert.equal(collageDragged(null, 500, 500), false, 'no recorded press: never a drag');
  assert.equal(collageDragged(undefined, 0, 0), false);
});

test('the exported player takes its drag slop and its tap rule from the shared ones', async () => {
  const { buildPlayerHtml } = require('../../../lib/export/html-player.js');
  const { COLLAGE_TAP_SLOP } = await import('../../../lib/core/collage-tap.mjs');
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const docHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>D</title></head><body>
<section data-feybon-slide="1" id="1" class="collage"><h1>A</h1><ul class="collage-list" data-collage="packed"><li class="collage-tile"><img src="${png}" alt="x"></li></ul></section></body></html>`;
  const { html } = await buildPlayerHtml({ docHtml, source: '---\npalette: indaco\n---\n\n# A\n', now: 0 });
  assert.ok(html.includes(`Math.abs(e.clientY-down.y)>${COLLAGE_TAP_SLOP})return;`), 'the player compares against the shared slop');
  const { createTapWobble, TAP_WOBBLE } = await import('../../../lib/core/tap-wobble.mjs');
  assert.ok(html.includes(`var createTapWobble=${createTapWobble.toString()};`) && html.includes(`tap:createTapWobble(${TAP_WOBBLE})`), 'and hands the viewer the shared tap rule');
});

// ── stepping and swipe (#2641 P5) ──────────────────────────────────────────────
// The input RULES live in lib/core/present-transport.mjs and are handed in as `o.kernel`; these tests
// pass the real kernel, so a rule changed there changes what is tested here.
let kernel;
test.before(async () => {
  const t = await import('../../../lib/core/present-transport.mjs');
  kernel = { keyAction: t.keyAction, swipeAction: t.swipeAction, digitAction: t.digitAction, createWheelGate: t.createWheelGate, createZoomGesture: t.createZoomGesture, zoomStep: t.zoomStep };
});

const SET = ['https://a.test/1.jpg', 'https://a.test/2.jpg', 'https://a.test/3.jpg', 'https://a.test/4.jpg'].map((src, i) => ({ src, alt: `Photo ${i + 1}` }));
// JSDOM loads no image and lays nothing out, so every photo is a 0×0 box that never arrives. A real
// browser gives the photo its size; `withLayout` stands in for that: every image reads as loaded at
// 800×500 and every box measures 800×500. `loaded: false` keeps the photo pending until the test
// fires its `load`, which is the window #3197 is about.
const W = 800;
const H = 500;
function withLayout(win, { loaded = true } = {}) {
  const state = { loaded };
  const IMG = win.HTMLImageElement.prototype;
  Object.defineProperty(IMG, 'complete', { configurable: true, get: () => state.loaded });
  Object.defineProperty(IMG, 'naturalWidth', { configurable: true, get: () => (state.loaded ? W : 0) });
  const EL = win.HTMLElement.prototype;
  const sizeOf = () => (state.loaded ? { w: W, h: H } : { w: 0, h: 0 });
  Object.defineProperty(EL, 'offsetWidth', { configurable: true, get: () => sizeOf().w });
  Object.defineProperty(EL, 'offsetHeight', { configurable: true, get: () => sizeOf().h });
  EL.getBoundingClientRect = () => {
    const { w, h } = sizeOf();
    return { left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0 };
  };
  return state;
}
const stepper = (extra = {}, layout = {}) => {
  const p = page();
  const lay = withLayout(p.win, layout);
  const h = open(p.doc, { items: SET, index: 0, reducedMotion: true, kernel, ...extra });
  const root = p.doc.querySelector('.collage-lightbox');
  const key = (k, init = {}) => {
    const e = new p.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    p.doc.dispatchEvent(e);
    return e;
  };
  const shown = () => ({ src: root.querySelector('img').getAttribute('src'), caption: root.querySelector('p').textContent, count: root.querySelectorAll('p')[1].textContent });
  return { ...p, h, root, key, shown, lay };
};

test('stepping: arrows, page keys, Home and End walk the photos in written order and wrap', () => {
  const { key, shown, h } = stepper();
  assert.deepEqual(shown(), { src: SET[0].src, caption: 'Photo 1', count: '1 / 4' });
  key('ArrowRight');
  assert.deepEqual(shown(), { src: SET[1].src, caption: 'Photo 2', count: '2 / 4' });
  key('PageDown');
  assert.equal(h.index(), 2);
  key('ArrowLeft');
  key('PageUp');
  assert.equal(h.index(), 0);
  key('ArrowLeft');
  assert.equal(h.index(), 3, 'previous from the first wraps to the last');
  key('ArrowRight');
  assert.equal(h.index(), 0, 'next from the last wraps to the first');
  key('End');
  assert.equal(h.index(), 3);
  key('Home');
  assert.equal(h.index(), 0);
});

test('stepping: step() ignores a bad number, and a call with no options opens nothing', () => {
  const p = page();
  const h = open(p.doc, { items: SET, reducedMotion: true, kernel });
  h.step(NaN);
  h.step(1.5);
  assert.ok(h.index() >= 0 && h.index() <= 3);
  assert.equal(open(p.doc), null);
});

test('stepping: it opens at the photo that was clicked, and a modified chord does not step', () => {
  const p = page();
  const h = open(p.doc, { items: SET, index: 2, reducedMotion: true, kernel });
  assert.equal(h.index(), 2);
  const e = new p.win.KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true });
  p.doc.dispatchEvent(e);
  assert.equal(h.index(), 2, 'Ctrl+Arrow is the browser\'s, not a step');
});

test('stepping: Space and the keys of the deck behind never reach it, and Space does not step', () => {
  const p = page();
  const seen = [];
  p.win.addEventListener('keydown', (e) => seen.push(e.key));
  const h = open(p.doc, { items: SET, index: 0, reducedMotion: true, kernel });
  const press = (k) => p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  press(' ');
  press('n');
  assert.equal(h.index(), 0, 'Space and n do not step');
  press('ArrowRight');
  press('Home');
  assert.deepEqual(seen, [], 'no key reached the deck behind');
});

test('stepping: the two arrow buttons exist only with more than one photo, and step', () => {
  const one = page();
  open(one.doc, { items: [SET[0]], reducedMotion: true, kernel });
  assert.equal(one.doc.querySelector('[aria-label="Next photo"]'), null);
  assert.equal(one.doc.querySelectorAll('.collage-lightbox p')[1].style.display, 'none', 'no counter for a single photo');
  const { doc, h } = stepper();
  doc.querySelector('[aria-label="Next photo"]').click();
  assert.equal(h.index(), 1);
  doc.querySelector('[aria-label="Previous photo"]').click();
  doc.querySelector('[aria-label="Previous photo"]').click();
  assert.equal(h.index(), 3);
  assert.ok(doc.querySelector('.collage-lightbox'), 'a button click does not close it');
});

test('stepping: a photo with a disallowed source is dropped from the set, not reachable by stepping', () => {
  const p = page();
  const items = [SET[0], { src: 'javascript:alert(1)', alt: 'bad' }, SET[1], { src: 'file:///etc/passwd', alt: 'bad' }, SET[2]];
  const h = open(p.doc, { items, index: 2, reducedMotion: true, kernel });
  assert.equal(h.index(), 1, 'the clicked photo keeps its place among the survivors');
  assert.equal(p.doc.querySelectorAll('.collage-lightbox p')[1].textContent, '2 / 3');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    seen.push(p.doc.querySelector('.collage-lightbox img').getAttribute('src'));
    p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  }
  assert.ok(seen.every((s) => /^https:/.test(s)), seen.join(' '));
  assert.equal(open(p.doc, { items: [{ src: 'javascript:x' }], reducedMotion: true, kernel }), null, 'no allowed photo: nothing opens');
});

test('stepping: the caption stays text for every photo it steps to', () => {
  const p = page();
  const hostile = '<img src=x onerror="window.pwned=1">';
  const h = open(p.doc, { items: [SET[0], { src: SET[1].src, alt: hostile }], reducedMotion: true, kernel });
  h.step('next');
  const cap = p.doc.querySelector('.collage-lightbox p');
  assert.equal(cap.textContent, hostile);
  assert.equal(cap.children.length, 0);
  assert.equal(p.doc.querySelectorAll('.collage-lightbox img').length, 1);
});

test('stepping: a close glides back to the tile of the photo it is on', async () => {
  const p = page();
  const asked = [];
  const items = SET.map((s, i) => ({ ...s, getFrom: () => { asked.push(i); return null; } }));
  const h = open(p.doc, { items, index: 0, reducedMotion: true, kernel });
  h.step(2);
  h.close();
  await p.settle();
  assert.deepEqual(asked, [2]);
});

test('without the kernel the buttons still step, and the keys do not', () => {
  const p = page();
  const h = open(p.doc, { items: SET, reducedMotion: true });
  p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(h.index(), 0);
  p.doc.querySelector('[aria-label="Next photo"]').click();
  assert.equal(h.index(), 1);
});

test('Tab cycles through the visible controls and never leaves the overlay', () => {
  const { doc, win } = stepper();
  const order = ['Close photo', 'Previous photo', 'Next photo'];
  const tab = (shiftKey) => {
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    return doc.activeElement.getAttribute('aria-label');
  };
  assert.equal(doc.activeElement.getAttribute('aria-label'), order[0]);
  assert.equal(tab(false), order[1]);
  assert.equal(tab(false), order[2]);
  assert.equal(tab(false), order[0], 'wraps');
  assert.equal(tab(true), order[2], 'Shift+Tab wraps backward');
});

// A touch event JSDOM does not build for us: a plain Event carrying `touches` and `changedTouches`.
function touch(win, type, pts, changed = pts) {
  const e = new win.Event(type, { bubbles: true, cancelable: true });
  const mk = (list) => list.map(([clientX, clientY]) => ({ clientX, clientY, identifier: 0 }));
  Object.defineProperty(e, 'touches', { value: mk(pts) });
  Object.defineProperty(e, 'changedTouches', { value: mk(changed) });
  return e;
}

test('swipe: a decisive horizontal one-finger move steps; a vertical or short one does not', () => {
  const { root, win, h } = stepper();
  const swipe = (from, to) => {
    root.dispatchEvent(touch(win, 'touchstart', [from]));
    root.dispatchEvent(touch(win, 'touchmove', [to]));
    root.dispatchEvent(touch(win, 'touchend', [], [to]));
  };
  swipe([300, 200], [150, 205]); // left: next
  assert.equal(h.index(), 1);
  swipe([150, 200], [300, 204]); // right: prev
  assert.equal(h.index(), 0);
  swipe([200, 100], [205, 300]); // vertical
  swipe([200, 200], [220, 200]); // short
  assert.equal(h.index(), 0);
});

test('swipe: a pinch never steps, even when one finger lifts first', () => {
  const { root, win, h } = stepper();
  root.dispatchEvent(touch(win, 'touchstart', [[100, 200]]));
  root.dispatchEvent(touch(win, 'touchstart', [[100, 200], [200, 200]]));
  root.dispatchEvent(touch(win, 'touchmove', [[40, 200], [260, 200]]));
  root.dispatchEvent(touch(win, 'touchend', [[260, 200]], [[40, 200]]));
  root.dispatchEvent(touch(win, 'touchend', [], [[260, 200]]));
  assert.equal(h.index(), 0, 'a two-finger gesture is a pinch');
});

// Safari on iOS sends no click after a stopped touchmove, so a control misses a tap whose finger moved a little. No
// browser here drops that click; what can be read is its cause, whether the move was stopped.
test('a tap that moves a little is not stopped, on any control or the backdrop; a drag and two fingers are', async () => {
  const { createTapWobble, TAP_WOBBLE } = await import('../../../lib/core/tap-wobble.mjs');
  const { doc, win } = page();
  const h = open(doc, { items: SET, reducedMotion: true, kernel: { ...kernel, tap: createTapWobble(TAP_WOBBLE) } });
  const stopped = (el, from, ...moves) => {
    el.dispatchEvent(touch(win, 'touchstart', from));
    const out = moves.map((pts) => !el.dispatchEvent(touch(win, 'touchmove', pts)));
    el.dispatchEvent(touch(win, 'touchend', [], [moves.at(-1)[0]]));
    return out;
  };
  const targets = [...h.el.querySelectorAll('button'), h.el];
  assert.equal(targets.length, 5, 'Close, Previous, Next, the zoom pill and the backdrop');
  for (const el of targets) {
    const name = el.getAttribute('aria-label') || 'zoom pill';
    assert.deepEqual(stopped(el, [[100, 100]], [[100, 100]], [[101, 100]], [[100, 108]], [[100, 109]]), [false, false, false, true], name);
    assert.deepEqual(stopped(el, [[100, 100]], [[100, 103]], [[100, 140]], [[100, 101]]), [false, true, true], `${name}: a drag, even one that comes back`);
    assert.deepEqual(stopped(el, [[100, 100], [140, 100]], [[100, 101], [140, 100]]), [true], `${name}: two fingers`);
  }
  // A second finger that lands after a small move makes it a pinch, to the end of the touch.
  h.el.dispatchEvent(touch(win, 'touchstart', [[100, 100]]));
  assert.equal(h.el.dispatchEvent(touch(win, 'touchmove', [[102, 100]])), true);
  h.el.dispatchEvent(touch(win, 'touchstart', [[102, 100], [180, 100]]));
  assert.equal(h.el.dispatchEvent(touch(win, 'touchmove', [[102, 100], [181, 100]])), false);
  h.el.dispatchEvent(touch(win, 'touchend', [[102, 100]], [[181, 100]]));
  assert.equal(h.el.dispatchEvent(touch(win, 'touchmove', [[103, 100]])), false, 'one finger left of a pinch');
  h.el.dispatchEvent(touch(win, 'touchend', [], [[103, 100]]));
  assert.equal(h.index(), 0, 'none of it stepped');
  win.visualViewport = { scale: 2 };
  assert.deepEqual(stopped(h.el, [[100, 100]], [[100, 104]], [[100, 105]]), [false, true], 'on a page pinched to twice its size, half as far');
});

test('the zoom still hears a move that is left alone: a slow pan does not lose its first pixels', async () => {
  const { createTapWobble, TAP_WOBBLE } = await import('../../../lib/core/tap-wobble.mjs');
  const heard = [];
  const gesture = { down() {}, up: () => ({}), move: (pts) => heard.push(pts[0].x), by() {}, reset() {}, zoomed: () => true, nudge() {} };
  const { doc, win } = page();
  const h = open(doc, { items: SET, reducedMotion: true, kernel: { ...kernel, createZoomGesture: () => gesture, tap: createTapWobble(TAP_WOBBLE) } });
  const img = h.el.querySelector('img');
  Object.defineProperty(img, 'naturalWidth', { value: 400 });
  img.parentNode.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 });
  img.dispatchEvent(new win.Event('load'));
  img.dispatchEvent(touch(win, 'touchstart', [[100, 100]]));
  for (const x of [103, 106, 120]) img.dispatchEvent(touch(win, 'touchmove', [[x, 100]]));
  assert.deepEqual(heard, [103, 106, 120]);
});

test('the tap rule closes over nothing, so the exported player can carry its source', async () => {
  const { createTapWobble } = await import('../../../lib/core/tap-wobble.mjs');
  const tap = new Function(`return (${createTapWobble.toString()})`)()(8);
  const at = (x) => [{ clientX: x, clientY: 0 }];
  assert.equal(tap.still(at(0)), false, 'no finger has landed');
  tap.down(at(0));
  assert.deepEqual([tap.still(at(8)), tap.still(at(9)), tap.still(at(0))], [true, false, false]);
});

test('the core still closes over nothing at module scope with the kernel passed in', async () => {
  const rebuilt = new Function(`return (${open.toString()})`)();
  const { doc } = page();
  const h = rebuilt(doc, { items: SET, reducedMotion: true, kernel });
  assert.ok(h);
  doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(h.index(), 1);
});
const scaleOf = (root) => {
  const t = root.querySelector('img').style.transform;
  const m = /scale\(([\d.]+)\)/.exec(t);
  return m ? Number(m[1]) : 1;
};
const pillOf = (root) => root.querySelector('button:last-of-type');

test('zoom: ctrl + wheel (a trackpad pinch) zooms about the cursor and shows the percentage pill', () => {
  const { root, win } = stepper();
  assert.equal(scaleOf(root), 1);
  root.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -400, ctrlKey: true, bubbles: true, cancelable: true }));
  assert.ok(scaleOf(root) > 1.5, `zoomed in: ${scaleOf(root)}`);
  const pill = pillOf(root);
  assert.notEqual(pill.style.display, 'none');
  assert.match(pill.textContent, /^\d+%$/);
  assert.match(pill.getAttribute('aria-label'), /Reset zoom to fit/);
  const plain = new win.WheelEvent('wheel', { deltaY: -400, bubbles: true, cancelable: true });
  const before = scaleOf(root);
  root.dispatchEvent(plain);
  assert.equal(plain.defaultPrevented, true, 'a plain wheel does not scroll what is behind');
  assert.equal(scaleOf(root), before, 'a plain wheel does not zoom');
});

test('zoom: + and - step it, 0 and the pill return to fit, and it never goes past the bounds', () => {
  const { root, key, doc } = stepper();
  key('+');
  key('=');
  assert.ok(scaleOf(root) > 1.5);
  key('-');
  key('-');
  key('-');
  assert.equal(scaleOf(root), 1, 'zoom out stops at fit');
  assert.equal(pillOf(root).style.display, 'none');
  for (let i = 0; i < 30; i++) key('+');
  assert.ok(scaleOf(root) <= 5 + 1e-9, `capped at 500%: ${scaleOf(root)}`);
  key('0');
  assert.equal(scaleOf(root), 1);
  key('+');
  pillOf(root).click();
  assert.equal(scaleOf(root), 1, 'the pill resets');
  assert.ok(doc.querySelector('.collage-lightbox'), 'the pill does not close it');
});

test('zoom: stepping to another photo, and closing, return to fit first', async () => {
  const { root, key, h, settle } = stepper();
  key('+');
  assert.ok(scaleOf(root) > 1);
  key('ArrowRight');
  assert.equal(scaleOf(root), 1, 'a new photo opens at fit');
  key('+');
  h.close();
  assert.equal(scaleOf(root), 1, 'a close starts from fit');
  await settle();
});

test('zoom: a double click toggles between fit and zoomed', () => {
  const { root, win } = stepper();
  const img = root.querySelector('img');
  img.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  assert.ok(scaleOf(root) > 2);
  img.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  assert.equal(scaleOf(root), 1);
});

test('zoom: a pinch (two fingers apart) zooms and does not step; one finger then pans, not swipes', () => {
  const { root, win, h } = stepper();
  root.dispatchEvent(touch(win, 'touchstart', [[100, 200], [140, 200]]));
  root.dispatchEvent(touch(win, 'touchmove', [[60, 200], [180, 200]]));
  root.dispatchEvent(touch(win, 'touchend', [], [[60, 200], [180, 200]]));
  assert.ok(scaleOf(root) > 1.5, `pinched: ${scaleOf(root)}`);
  assert.equal(h.index(), 0);
  // zoomed in: a one-finger horizontal move pans and must not turn to the next photo
  root.dispatchEvent(touch(win, 'touchstart', [[200, 200]]));
  root.dispatchEvent(touch(win, 'touchmove', [[40, 205]]));
  root.dispatchEvent(touch(win, 'touchend', [], [[40, 205]]));
  assert.equal(h.index(), 0, 'a pan while zoomed is not a swipe');
});


test('zoom has no private copy: the opener carries no pinch or pan math of its own', () => {
  // The gesture machine is `createZoomGesture` in lib/core/present-transport.mjs, handed in as
  // `kernel`. A distance between two fingers (Math.hypot) or a clamp of the scale here would be a second copy.
  const src = open.toString();
  assert.ok(!/Math\.hypot|Math\.exp/.test(src), 'no pinch distance or zoom-rate math in the opener');
  assert.ok(/K\.createZoomGesture/.test(src) && /K\.zoomStep/.test(src), 'it reads both from the kernel');
});

test('zoom: a resize re-clamps the pan, and the pill is a corner control that hands focus back when it hides', () => {
  const { root, win, key, doc } = stepper();
  key('+');
  const pill = root.querySelector('button:last-of-type');
  assert.match(pill.style.cssText, /position:\s*absolute/, 'the pill is off the counter; docs/e2e/collage-lightbox.spec.ts measures its corner');
  pill.focus();
  pill.click();
  assert.equal(doc.activeElement.getAttribute('aria-label'), 'Close photo', 'focus moves to Close before the pill hides');
  key('+');
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(scaleOf(root) > 1, 'a resize leaves the zoom in place');
});

// ── zoom before the photo has its size (#3197) ─────────────────────────────────────────────
// Until the photo loads the frame is a 0×0 box: a zoom computed against it pins the top-left
// corner, and the open glide then runs under a zoomed photo. A step key is queued and replayed about
// the center once the photo lands; an anchored gesture has nothing to aim at and is dropped.
const translateOf = (root) => {
  const m = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)/.exec(root.querySelector('img').style.transform);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
};
const arrive = (s) => {
  s.lay.loaded = true;
  s.root.querySelector('img').dispatchEvent(new s.win.Event('load'));
};

test('zoom before load: + pressed while the photo loads is replayed about the center once it lands', () => {
  const s = stepper({}, { loaded: false });
  s.key('+');
  s.key('+');
  s.key('+');
  assert.equal(scaleOf(s.root), 1, 'nothing zooms a photo that has no size yet');
  assert.equal(pillOf(s.root).style.display, 'none');
  assert.equal(frameOf(s.root).getAttribute('aria-busy'), 'true', 'the photo frame says it is still loading');
  arrive(s);
  assert.equal(frameOf(s.root).hasAttribute('aria-busy'), false, 'and stops saying so once it has');
  const k = 1.25 ** 3;
  assert.ok(Math.abs(scaleOf(s.root) - k) < 1e-6, `the three presses land: ${scaleOf(s.root)}`);
  const t = translateOf(s.root);
  assert.ok(Math.abs(t.x - (W / 2) * (1 - k)) < 1e-6, `centered horizontally, not pinned to the left edge: ${t.x}`);
  assert.ok(Math.abs(t.y - (H / 2) * (1 - k)) < 1e-6, `centered vertically, not pinned to the top edge: ${t.y}`);
  assert.notEqual(pillOf(s.root).style.display, 'none', 'the pill says the scale');
});

test('zoom before load: the keys replay in order, and 0 clears what was queued', () => {
  const a = stepper({}, { loaded: false });
  a.key('-');
  a.key('+');
  arrive(a);
  assert.ok(Math.abs(scaleOf(a.root) - 1.25) < 1e-6, `- then + is fit then 125%, as if pressed after load: ${scaleOf(a.root)}`);
  const b = stepper({}, { loaded: false });
  b.key('+');
  b.key('+');
  b.key('0');
  arrive(b);
  assert.equal(scaleOf(b.root), 1, '0 returns to fit, queued presses included');
});

test('zoom before load: a double click, ctrl + wheel or a pinch has nothing to aim at and is dropped', () => {
  const s = stepper({}, { loaded: false });
  const img = s.root.querySelector('img');
  img.dispatchEvent(new s.win.MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  wheel(s.win, s.root, { deltaY: -400, ctrlKey: true });
  s.root.dispatchEvent(touch(s.win, 'touchstart', [[100, 200], [140, 200]]));
  s.root.dispatchEvent(touch(s.win, 'touchmove', [[60, 200], [180, 200]]));
  s.root.dispatchEvent(touch(s.win, 'touchend', [], [[60, 200], [180, 200]]));
  assert.equal(scaleOf(s.root), 1);
  arrive(s);
  assert.equal(scaleOf(s.root), 1, 'nothing was queued: the photo opens at fit');
  assert.equal(s.h.index(), 0);
});

test('zoom before load: a photo that fails to load drops the queue and keeps zoom off', () => {
  const s = stepper({}, { loaded: false });
  s.key('+');
  s.root.querySelector('img').dispatchEvent(new s.win.Event('error'));
  assert.equal(frameOf(s.root).hasAttribute('aria-busy'), false, 'a failed load is no longer loading');
  assert.equal(scaleOf(s.root), 1);
  s.key('+');
  assert.equal(scaleOf(s.root), 1, 'a broken photo has no size to zoom against');
});

test('zoom before load: a step to a photo still loading queues the same way', () => {
  const s = stepper();
  s.lay.loaded = false;
  s.key('ArrowRight');
  assert.equal(frameOf(s.root).getAttribute('aria-busy'), 'true', 'a step to a photo still loading is busy again');
  s.key('+');
  assert.equal(scaleOf(s.root), 1, 'the new photo has no size yet');
  arrive(s);
  assert.equal(frameOf(s.root).hasAttribute('aria-busy'), false);
  assert.ok(Math.abs(scaleOf(s.root) - 1.25) < 1e-6, `it lands on the new photo: ${scaleOf(s.root)}`);
  assert.equal(s.h.index(), 1);
});

// The arms above run with reduced motion, where the glide lands at once. These run the glide frame by
// frame on a manual rAF and clock, so "the glide never runs under a zoomed photo" is read, not assumed.
function motion(win) {
  const frames = [];
  const clock = { t: 1000 };
  win.performance.now = () => clock.t;
  win.requestAnimationFrame = (fn) => frames.push(fn);
  win.cancelAnimationFrame = () => frames.splice(0);
  const tick = (ms = 16) => {
    clock.t += ms;
    const run = frames.splice(0);
    for (const fn of run) fn(clock.t);
    return frames.length;
  };
  return { tick, land: () => { for (let i = 0; i < 200 && tick(); i++); } };
}
const TILED = SET.map((it, i) => ({ ...it, from: { left: 10 + i * 60, top: 10, width: 50, height: 30 } }));
const frameOf = (root) => root.querySelector('img').parentElement;

test('zoom before load, with motion: the queued keys wait for the open glide to land', () => {
  const p = page();
  const lay = withLayout(p.win, { loaded: false });
  const m = motion(p.win);
  const h = open(p.doc, { items: TILED, index: 0, reducedMotion: false, kernel });
  const root = p.doc.querySelector('.collage-lightbox');
  const key = (k) => p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('+');
  lay.loaded = true;
  root.querySelector('img').dispatchEvent(new p.win.Event('load'));
  m.tick();
  assert.notEqual(frameOf(root).style.transform, '', 'the open glide is running');
  assert.equal(scaleOf(root), 1, 'and the photo under it is not zoomed');
  m.land();
  assert.equal(frameOf(root).style.transform, '', 'the glide has landed');
  assert.ok(Math.abs(scaleOf(root) - 1.25) < 1e-6, `then the key lands, about the center: ${scaleOf(root)}`);
  assert.ok(Math.abs(translateOf(root).x - (W / 2) * (1 - 1.25)) < 1e-6);
  h.closeNow();
});

test('zoom before load, with motion: a key during the glide finishes it and replays the queue first, in order', () => {
  const p = page();
  const lay = withLayout(p.win, { loaded: false });
  const m = motion(p.win);
  open(p.doc, { items: TILED, index: 0, reducedMotion: false, kernel });
  const root = p.doc.querySelector('.collage-lightbox');
  const key = (k) => p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('+');
  lay.loaded = true;
  root.querySelector('img').dispatchEvent(new p.win.Event('load'));
  m.tick();
  key('+');
  assert.equal(frameOf(root).style.transform, '', 'the zoom finished the glide first');
  assert.ok(Math.abs(scaleOf(root) - 1.25 ** 2) < 1e-6, `both presses, queued one first: ${scaleOf(root)}`);
});

test('zoom before load, with motion: a step before the first photo loads starts no glide on the next photo', () => {
  // The first photo's open-glide listener used to fire on the NEXT photo's load: it glided from the
  // wrong tile while the queued key zoomed the photo under it (the checker on #3197).
  const p = page();
  const lay = withLayout(p.win, { loaded: false });
  const m = motion(p.win);
  const h = open(p.doc, { items: TILED, index: 0, reducedMotion: false, kernel });
  const root = p.doc.querySelector('.collage-lightbox');
  const key = (k) => p.doc.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowRight');
  key('+');
  lay.loaded = true;
  root.querySelector('img').dispatchEvent(new p.win.Event('load'));
  m.tick();
  assert.equal(frameOf(root).style.transform, '', 'no glide runs on a stepped-to photo');
  assert.ok(Math.abs(scaleOf(root) - 1.25) < 1e-6, `the key lands on the new photo: ${scaleOf(root)}`);
  assert.equal(h.index(), 1);
});

test('zoom before load: a pinch made before the photo loads is still a pinch, never a swipe', () => {
  // Gating the kernel's `down` lost its "this gesture held two fingers" mark, so a wide pinch read as a
  // swipe and stepped (the checker on #3197). Travel well past the 45 px swipe threshold.
  const s = stepper({}, { loaded: false });
  s.root.dispatchEvent(touch(s.win, 'touchstart', [[100, 200], [140, 200]]));
  s.root.dispatchEvent(touch(s.win, 'touchmove', [[0, 200], [240, 200]]));
  s.root.dispatchEvent(touch(s.win, 'touchend', [], [[0, 200], [240, 200]]));
  assert.equal(s.h.index(), 0, 'a pinch never steps');
  assert.equal(scaleOf(s.root), 1, 'and zooms nothing with no photo');
});

test('zoom before load: two fingers that land before the photo do not anchor a pinch on the empty frame', () => {
  const s = stepper({}, { loaded: false });
  s.root.dispatchEvent(touch(s.win, 'touchstart', [[0, 0], [10, 0]]));
  arrive(s);
  s.root.dispatchEvent(touch(s.win, 'touchmove', [[300, 250], [500, 250]]));
  assert.equal(scaleOf(s.root), 1, 'the first move after the load is the baseline, not a 20x pinch');
  s.root.dispatchEvent(touch(s.win, 'touchmove', [[250, 250], [550, 250]]));
  assert.ok(Math.abs(scaleOf(s.root) - 1.5) < 1e-6, `then it pinches from there: ${scaleOf(s.root)}`);
});

// ── wheel stepping (#2641 P2) and digit jumps (#2635 P3) ───────────────────────────────────────
const wheel = (win, root, init) => {
  const e = new win.WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  root.dispatchEvent(e);
  return e;
};

test('wheel: a decisive plain flick steps, the gate\'s cooldown holds a burst to one step, and it cannot scroll behind', () => {
  const { root, win, h } = stepper();
  const clock = { t: 10000 };
  win.performance.now = () => clock.t;
  const first = wheel(win, root, { deltaY: 120 });
  assert.equal(h.index(), 1, 'a downward flick is next');
  assert.equal(first.defaultPrevented, true);
  wheel(win, root, { deltaY: 120 });
  wheel(win, root, { deltaY: 300 });
  assert.equal(h.index(), 1, 'the rest of the burst, inside the cooldown, does not skip photos');
  clock.t += 500;
  wheel(win, root, { deltaY: -120 });
  assert.equal(h.index(), 0, 'after the cooldown an upward flick is previous');
  clock.t += 500;
  wheel(win, root, { deltaX: 90, deltaY: 5 });
  assert.equal(h.index(), 1, 'a horizontal trackpad flick steps too (dominant axis)');
});

test('wheel: a small scroll does not step, and a line-mode wheel is measured in pixels', () => {
  const { root, win, h } = stepper();
  win.performance.now = () => 20000;
  wheel(win, root, { deltaY: 10 });
  assert.equal(h.index(), 0, 'under the gate threshold is a reflexive scroll, not a flick');
  wheel(win, root, { deltaY: 3, deltaMode: 1 });
  assert.equal(h.index(), 1, 'three lines is 48 px, past the threshold');
});

test('wheel: ctrl or cmd + wheel zooms and never steps, even in a burst', () => {
  const { root, win, h } = stepper();
  win.performance.now = () => 30000;
  wheel(win, root, { deltaY: -400, ctrlKey: true });
  wheel(win, root, { deltaY: 400, metaKey: true });
  wheel(win, root, { deltaY: 400, ctrlKey: true });
  assert.equal(h.index(), 0, 'a trackpad pinch (ctrl + wheel) never steps');
});

test('wheel: a zoomed photo keeps the wheel; without the gate a plain wheel is only blocked', () => {
  const z = stepper();
  z.win.performance.now = () => 40000;
  wheel(z.win, z.root, { deltaY: -400, ctrlKey: true });
  wheel(z.win, z.root, { deltaY: 200 });
  assert.equal(z.h.index(), 0, 'stepping would drop the zoom the reader chose');
  const bare = stepper({ kernel: { keyAction: kernel.keyAction } });
  const e = wheel(bare.win, bare.root, { deltaY: 200 });
  assert.equal(bare.h.index(), 0);
  assert.equal(e.defaultPrevented, true);
});

test('wheel: each open gets its own gate, so one lightbox\'s cooldown never mutes the next', () => {
  const a = stepper();
  a.win.performance.now = () => 50000;
  wheel(a.win, a.root, { deltaY: 200 });
  assert.equal(a.h.index(), 1);
  a.h.closeNow();
  const b = open(a.doc, { items: SET, reducedMotion: true, kernel });
  wheel(a.win, a.doc.querySelector('.collage-lightbox'), { deltaY: 200 });
  assert.equal(b.index(), 1, 'the second lightbox steps at the same instant');
});

test('digits: 1 to 6 jump to that photo, past the set is ignored, and 0 and 7 to 9 are not jumps', () => {
  const { key, h } = stepper();
  key('3');
  assert.equal(h.index(), 2);
  key('1');
  assert.equal(h.index(), 0);
  key('4');
  assert.equal(h.index(), 3);
  key('5');
  key('6');
  assert.equal(h.index(), 3, 'a four-photo set ignores 5 and 6 instead of clamping');
  for (const k of ['7', '8', '9']) key(k);
  assert.equal(h.index(), 3);
  key('0');
  assert.equal(h.index(), 3, '0 stays the zoom reset');
});

test('digits: a modified digit is the browser\'s, and a single photo or no kernel ignores them', () => {
  const { key, h } = stepper();
  key('3', { ctrlKey: true });
  key('3', { metaKey: true });
  key('3', { altKey: true });
  assert.equal(h.index(), 0, 'Ctrl/Cmd/Alt + digit switches tabs, not photos');
  const bare = stepper({ kernel: { keyAction: kernel.keyAction } });
  bare.key('3');
  assert.equal(bare.h.index(), 0, 'without the kernel there is no digit verb');
});

test('digits: no collision with the deck - open swallows them, closed leaves them to the deck', async () => {
  const { doc, win } = page();
  const seen = [];
  win.addEventListener('keydown', (e) => seen.push(e.key));
  const h = open(doc, { items: SET, reducedMotion: true, kernel });
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
  assert.deepEqual(seen, [], 'while open the deck never hears the digit');
  assert.equal(h.index(), 1);
  h.closeNow();
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
  assert.deepEqual(seen, ['2'], 'once closed the lightbox is gone and the digit is the deck\'s again');
});

test('the opener reads the digit and wheel rules from the kernel, with no private copy', () => {
  const src = open.toString();
  assert.ok(/K\.digitAction/.test(src) && /K\.createWheelGate/.test(src));
  assert.ok(!/\[1-6\]/.test(src), 'the 1 to 6 range lives in the kernel');
  assert.ok(!/Math\.abs\(e\.delta/.test(src), 'the flick threshold lives in the kernel');
});
