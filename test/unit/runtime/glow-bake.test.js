// lib/runtime/glow-bake.mjs: the glow bake's pure half (spec parsing, the dithered opacity field, the palette picture, the
// cache), and the generator's `--fin-bake` numbers pinned to the CSS they mirror.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');

let m;
before(async () => {
  m = await import(path.join(__dirname, '../../../lib/runtime/glow-bake.mjs'));
});

const NIMBUS = '"w 60 60 12 18 15 60;w 58 58 88 24 11 58;w 64 64 78 90 9 62;w 50 50 28 88 9 58;e 78 78 50 50 60 8"';

test('parseBakeSpec: blooms top first, the vignette apart; none and malformed answer null', () => {
  const s = m.parseBakeSpec(NIMBUS);
  assert.equal(s.blooms.length, 4);
  assert.deepEqual(s.blooms[0], { rx: 60, ry: 60, x: 12, y: 18, pct: 15, end: 60 });
  assert.deepEqual(s.edge, { rx: 78, ry: 78, x: 50, y: 50, from: 60, pct: 8 });
  for (const bad of ['none', '', '"w 1 2 3"', '"q 1 2 3 4 5 6"', '"w 1 2 x 4 5 6"', '"w 60 12 18 15 60"', '"e 78 78 50 50 60 8"']) assert.equal(m.parseBakeSpec(bad), null, bad);
});

test('glowOpacity: the peak at a bloom center, nothing past every bloom, layers composite as 1 - Π(1 - a)', () => {
  const op = m.glowOpacity({ blooms: [{ rx: 60, ry: 60, x: 50, y: 50, pct: 20, end: 60 }, { rx: 60, ry: 60, x: 50, y: 50, pct: 10, end: 60 }] }, 1000, 1000);
  assert.ok(Math.abs(op(500, 500) - (1 - 0.8 * 0.9)) < 1e-3);
  assert.equal(op(0, 0), 0);
});

test('edgeOpacity: clear inside `from`, the full rim strength at the rim and past it', () => {
  const op = m.edgeOpacity(m.parseBakeSpec(NIMBUS), 1000, 1000);
  assert.equal(op(500, 500), 0);
  assert.ok(Math.abs(op(500 + 780, 500) - 0.08) < 1e-9);
});

test('bakeInkIndices: the dither averages to the exact opacity (no bias), and the palette is one ink', () => {
  const want = 0.1234;
  const { palette, alpha, indices } = m.bakeInkIndices({ width: 64, height: 64, ink: [130, 200, 229], opacityAt: () => want });
  let sum = 0;
  for (const i of indices) sum += alpha[i];
  assert.ok(Math.abs(sum / indices.length / 255 - want) < 0.5 / 255, `mean ${sum / indices.length / 255}`);
  for (let i = 0; i < palette.length; i += 3) assert.deepEqual([...palette.subarray(i, i + 3)], [130, 200, 229]);
});

test('bakeInkIndices: each 2×2 block tracks a ramp within a quarter level (plain rounding is off by up to half)', () => {
  const W = 1200;
  const exact = (px) => 0.15 * (px / W);
  const { alpha, indices } = m.bakeInkIndices({ width: W, height: 2, ink: [0, 0, 0], opacityAt: exact });
  let worst = 0;
  let worstRounded = 0;
  for (let x = 0; x < W; x += 2) {
    const mean = (alpha[indices[x]] + alpha[indices[x + 1]] + alpha[indices[W + x]] + alpha[indices[W + x + 1]]) / 4;
    const truth = ((exact(x + 0.5) + exact(x + 1.5)) / 2) * 255;
    worst = Math.max(worst, Math.abs(mean - truth));
    worstRounded = Math.max(worstRounded, Math.abs(Math.round(truth) - truth));
  }
  assert.ok(worstRounded > 0.45, 'the ramp crosses whole levels, so plain rounding is off by nearly half a level');
  assert.ok(worst <= 0.3, `worst 2×2 block error ${worst.toFixed(3)} levels`);
});

test('bakeInkIndices: grain still breaks the steps after a half-pixel redraw; the 2×2 pattern does not', () => {
  // A browser that scales a slide, or draws it half a pixel off, averages each 2×2 neighborhood before the screen rounds
  // to whole levels. The 2×2 pattern averages back to the undithered value, so the rounded steps return at full width.
  const W = 1920, H = 1080;
  const opacityAt = m.glowOpacity(m.parseBakeSpec(NIMBUS), W, H);
  const C = 51, A = 229; // a dark canvas and a light accent, one channel: the widest span a Nimbus glow covers
  const meanRun = (dither) => {
    const { indices } = m.bakeInkIndices({ width: W, height: H, ink: [130, 200, A], opacityAt, dither });
    const at = (x, y) => indices[y * W + x] / 255;
    let runs = 0, n = 0;
    for (const y of [200, 300, 900]) {
      let prev = null;
      for (let x = 40; x < 900; x++, n++) {
        const v = Math.round(C + (A - C) * ((at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 4));
        if (v !== prev) runs++;
        prev = v;
      }
    }
    return n / runs;
  };
  const ordered = meanRun('ordered');
  assert.ok(ordered > 30, `the 2×2 pattern should leave wide flat bands after the redraw, got ${ordered.toFixed(1)} px`);
  for (const dither of ['grain', 'grain2']) {
    const r = meanRun(dither);
    assert.ok(r < 8, `${dither} should keep the flat runs short after the redraw, got ${r.toFixed(1)} px`);
  }
});

test('bakeInkPng: a palette PNG with transparency, small for a full-HD glow, the same with or without breathing', async () => {
  const spec = m.parseBakeSpec(NIMBUS);
  const o = { width: 1920, height: 1080, ink: [130, 200, 229], opacityAt: m.glowOpacity(spec, 1920, 1080) };
  const png = await m.bakeInkPng(o);
  assert.equal(png[25], 3, 'color type 3: palette');
  assert.ok(png.length < 64 * 1024, `${png.length} bytes`);
  let breaths = 0;
  const again = await m.bakeInkPng({ ...o, breathe: async () => { breaths++; } });
  assert.ok(breaths > 5, 'yields between bands');
  assert.deepEqual([...again], [...png]);
});

test('parseCssColor: rgb(), rgba(), color(srgb …); a fully transparent color (an unset token) is null', () => {
  assert.deepEqual(m.parseCssColor('rgb(1, 2, 3)'), [1, 2, 3]);
  assert.deepEqual(m.parseCssColor('rgba(1, 2, 3, 0.5)'), [1, 2, 3]);
  assert.deepEqual(m.parseCssColor('color(srgb 0 0.5 1)'), [0, 127.5, 255]);
  assert.equal(m.parseCssColor('rgba(0, 0, 0, 0)'), null);
  assert.equal(m.parseCssColor('color(srgb 0 0 0 / 0)'), null);
  assert.equal(m.parseCssColor('transparent'), null);
});

// A fake page for glow-apply.mjs: finish layers with a computed style, a box and a visibility, a window whose images decode
// when the test says so, and an IntersectionObserver the test drives.
function fakePage() {
  const decodes = [];
  const ioCallbacks = [];
  const observed = new Set();
  let blobs = 0;
  let frames = [];
  const win = {
    innerWidth: 1280, innerHeight: 720, location: { origin: 'https://x' }, opener: null,
    Object, Map, Set, URL: { createObjectURL: () => `blob:${++blobs}`, revokeObjectURL: () => {} }, Blob,
    getComputedStyle: (el) => ({ getPropertyValue: (p) => el.cs[p] || '' }),
    Image: class { decode() { return new Promise((res) => decodes.push(res)); } },
    requestAnimationFrame: (fn) => frames.push(fn),
    // Idle at once (a microtask): the drawing waits for idle in a browser, and the tests need no clock.
    requestIdleCallback: (fn) => queueMicrotask(fn),
    IntersectionObserver: class { constructor(cb) { ioCallbacks.push(cb); } observe(el) { observed.add(el); } unobserve(el) { observed.delete(el); } },
  };
  win.top = win;
  const layers = [];
  const doc = { defaultView: win, querySelectorAll: () => layers, querySelector: (sel) => (sel.includes('finish-layer') ? layers[0] ?? null : null) };
  const layer = (spec = 'nimbus') => {
    const attrs = new Map();
    const style = new Map();
    const bd = {
      ownerDocument: doc, onScreen: true, isConnected: true, offsetWidth: 1280, offsetHeight: 720,
      cs: { '--fin-bake': spec, '--fin-bake-accent': 'rgb(1, 2, 3)', '--fin-bake-ink': 'rgb(4, 5, 6)' },
      style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k), get: (k) => style.get(k) },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k), hasAttribute: (k) => attrs.has(k),
      checkVisibility: () => bd.onScreen,
      getBoundingClientRect: () => ({ width: 1280, height: 720, top: 0, left: 0, bottom: 720, right: 1280 }),
      baked: () => attrs.has('data-glow-baked'),
    };
    layers.push(bd);
    return bd;
  };
  // Resolve every pending decode and let its continuation run (a decode's then-callback starts a pass, which may start
  // more decodes): microtask turns, no clock.
  const decodeAll = async () => {
    for (let turn = 0; turn < 20; turn++) {
      while (decodes.length) decodes.shift()();
      await Promise.resolve();
    }
  };
  const leaveView = (bd) => { bd.onScreen = false; for (const cb of ioCallbacks) cb([{ target: bd, isIntersecting: false }]); };
  // Draw frames: whatever was on the page is now painted (two animation frames, as the browser runs them).
  const frame = () => {
    const due = frames;
    frames = [];
    for (const fn of due) fn();
  };
  const paint = () => {
    frame();
    frame();
  };
  return { win, doc, layer, layers, decodeAll, leaveView, observed, paint, frame, ioCallbacks: () => ioCallbacks };
}

test('glow-apply: a slide is born with a ready picture; a slide already on screen keeps its glow until it leaves view', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const seen = page.layer(); // on screen, painted before the picture exists
  assert.deepEqual([...ga.applyReadyGlows(page.doc)].length, 1, 'nothing drawn yet: the key is missing');
  page.paint();
  const store = ga.glowStore(page.win);
  const key = ga.glowKey(seen, page.win);
  const pic = new page.win.Object();
  pic.glow = 'blob:glow';
  pic.edge = 'blob:edge';
  store.pics.set(key, pic);
  ga.applyReadyGlows(page.doc); // the picture exists but is not decoded in this document yet
  assert.equal(seen.baked(), false, 'an undecoded picture is never shown');
  await page.decodeAll();
  assert.equal(seen.baked(), false, 'a slide the audience is looking at does not change');
  const next = page.layer(); // the next slide, created in this pass: not painted yet
  ga.applyReadyGlows(page.doc);
  assert.equal(next.baked(), true, 'a new slide takes the decoded picture before its first paint');
  assert.equal(next.style.get('--fin-wash-baked'), 'url("blob:glow")');
  assert.equal(seen.baked(), false, 'still on screen, still unchanged');
  page.leaveView(seen);
  assert.equal(seen.baked(), true, 'off screen, it takes the picture');
});

// Put a picture for this finish layer's key in the shared store.
function givePicture(ga, page, bd, glow = 'blob:g', edge = '') {
  const pic = Object.assign(new page.win.Object(), { glow, edge });
  ga.glowStore(page.win).pics.set(ga.glowKey(bd, page.win), pic);
  return pic;
}

// Present's frame before it is revealed, with slide 1 (Nimbus) and its picture in the store.
async function hiddenPresent() {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  let shown = false;
  page.win.frameElement = { checkVisibility: () => shown };
  const bd = page.layer(NIMBUS);
  givePicture(ga, page, bd, 'blob:n', 'blob:e');
  return { ga, page, bd, reveal: () => { shown = true; } };
}

// One slide on screen, painted before its picture existed, with the picture now decoded: it holds its CSS glow.
async function heldOnScreen() {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const bd = page.layer();
  ga.applyReadyGlows(page.doc);
  page.paint(); // painted with nothing drawn yet
  givePicture(ga, page, bd);
  ga.applyReadyGlows(page.doc); // starts the decode
  await page.decodeAll();
  return { ga, page, bd };
}

test('glow-apply: a slide on screen does not fall back to the CSS glow either; it changes once it is off screen', async () => {
  const { ga, page, bd } = await heldOnScreen(); // decoded, but the slide was painted meanwhile and is on screen
  assert.equal(bd.baked(), false);
  page.leaveView(bd);
  assert.equal(bd.baked(), true);
  bd.onScreen = true;
  bd.cs['--fin-bake'] = 'none'; // the author removed the finish's glow while the slide shows
  ga.applyReadyGlows(page.doc);
  assert.equal(bd.baked(), true, 'no swap back while visible');
  bd.onScreen = false;
  ga.applyReadyGlows(page.doc);
  assert.equal(bd.baked(), false);
});

test('glow-apply: the observer decides off screen; a frame scrolled out of its parent is released once, not watched forever', async () => {
  const { page, bd } = await heldOnScreen(); // held: painted and on screen by this frame's own viewport
  assert.equal(bd.baked(), false);
  assert.equal(page.observed.has(bd), true);
  // The frame left its parent's view: the observer says so, this frame's viewport still says on screen.
  for (const cb of page.ioCallbacks()) cb([{ target: bd, isIntersecting: false }]);
  assert.equal(bd.baked(), true, 'the observer\'s answer is final');
  assert.equal(page.observed.has(bd), false, 'and nothing is watched again');
});

test('glowKey: no ink for a finish with no vignette, and one key for slides a rail trims by a few pixels', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const plain = page.layer('"w 120 90 100 0 13 60"');
  const railed = page.layer('"w 120 90 100 0 13 60"');
  railed.offsetWidth = 1272; // a tone slide's 8 px rail
  railed.cs['--fin-bake-ink'] = 'rgb(9, 9, 9)'; // a different heading ink: unused without a vignette
  assert.equal(ga.glowKey(plain, page.win), ga.glowKey(railed, page.win));
  assert.ok(ga.glowKey(page.layer(NIMBUS), page.win).includes('|rgb(4, 5, 6)|'), 'a vignette keeps its ink');
});

test('glow-apply: a document lets go of decoded pictures it no longer asks for or warms', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const store = ga.glowStore(page.win);
  const bd = page.layer();
  bd.onScreen = false;
  const pic = (u) => Object.assign(new page.win.Object(), { glow: u, edge: '' });
  store.pics.set(ga.glowKey(bd, page.win), pic('blob:dark'));
  ga.applyReadyGlows(page.doc);
  await page.decodeAll();
  assert.equal(bd.baked(), true);
  bd.cs['--fin-bake-accent'] = 'rgb(7, 7, 7)'; // a mode flip: new colors, new picture
  store.pics.clear();
  store.pics.set(ga.glowKey(bd, page.win), pic('blob:light'));
  ga.applyReadyGlows(page.doc);
  await page.decodeAll();
  const here = page.win.__feybonGlowLocal;
  assert.deepEqual([...here.images.keys()], ['blob:light']);
  assert.deepEqual([...here.decoded], ['blob:light']);
});

test('glow-apply: a slide edited in place keeps holding its glow; a step to the next slide does not', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const fp = await import(path.join(__dirname, '../../../lib/runtime/glow-first-paint.mjs'));
  for (const inPlace of [true, false]) {
    const page = fakePage();
    const store = ga.glowStore(page.win);
    const old = page.layer();
    const pic = Object.assign(new page.win.Object(), { glow: 'blob:g', edge: '' });
    store.pics.set(ga.glowKey(old, page.win), pic);
    ga.applyReadyGlows(page.doc);
    page.paint();
    await page.decodeAll(); // held on screen, CSS glow
    assert.equal(old.baked(), false);
    old.isConnected = false; // the section is swapped out ...
    page.layers.splice(0, 1);
    const replacement = page.layer(); // ... for its re-render, on screen in the same place
    // The runtime's order: the first-paint pass as the finish layer is created, then the bake's pass in the same task, both
    // told of the swap (the host's stamp is gone by then: a plugin pass clears it first).
    fp.applyAtFirstPaint(page.doc, inPlace);
    ga.applyReadyGlows(page.doc, inPlace);
    assert.equal(replacement.baked(), !inPlace, inPlace ? 'an in-place edit must not flip the glow' : 'a new slide is born with the picture');
    // A later pass before the replacement's first frame (a decode finishing) knows nothing of the swap: it still holds.
    fp.applyAtFirstPaint(page.doc);
    ga.applyReadyGlows(page.doc);
    assert.equal(replacement.baked(), !inPlace, 'the hold outlives the pass that saw the swap');
  }
});

test('bakeGlows: the store drops its least recently used picture, never one a pass just met', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  page.win.performance = { now: () => 0 };
  const shown = page.layer(NIMBUS);
  shown.onScreen = false;
  await m.bakeGlows(page.doc, { longEdge: 24, tier: 'grain2' });
  const store = ga.glowStore(page.win);
  const keepKey = ga.glowKey(shown, page.win);
  const firstPic = store.pics.get(keepKey);
  for (let i = 0; i < m.STORE_PICTURE_CAP + 3; i++) {
    const extra = page.layer(NIMBUS);
    extra.cs['--fin-bake-accent'] = `rgb(${i}, 1, 1)`;
    await m.bakeGlows(page.doc, { longEdge: 24 });
    page.layers.pop(); // that slide is gone again; the shown one stays and is met by every pass
  }
  assert.equal(store.pics.size, m.STORE_PICTURE_CAP);
  assert.equal(store.pics.get(keepKey), firstPic, 'the picture a slide still shows survives (never evicted, revoked and re-baked)');
});

test('glow-apply: a slide met by a pass before its picture is decoded still takes it, if no frame was drawn in between', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const bd = page.layer();
  givePicture(ga, page, bd);
  ga.applyReadyGlows(page.doc); // met, picture not decoded yet: CSS glow, nothing painted yet
  await page.decodeAll(); // a later pass, still before the first frame
  assert.equal(bd.baked(), true, 'not painted yet, so the change cannot be seen');
});

test('glow-apply: a page hears about a picture another page drew, and a page that is gone is dropped', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const preview = fakePage();
  const present = fakePage();
  present.win.top = preview.win; // both frames under the same top window: one store
  preview.win.performance = { now: () => 0 };
  const shown = present.layer(NIMBUS);
  ga.applyReadyGlows(present.doc); // Present's pass ran while the store was empty
  const gone = fakePage();
  gone.win.top = preview.win;
  gone.layer(NIMBUS);
  ga.applyReadyGlows(gone.doc);
  gone.doc.defaultView = null; // that frame was torn down
  const store = ga.glowStore(preview.win);
  assert.equal(store.listeners.size, 2);
  preview.layer(NIMBUS).onScreen = false;
  await m.bakeGlows(preview.doc, { longEdge: 24, tier: 'grain2' }); // the preview draws the picture
  assert.equal(store.listeners.size, 2, 'the preview listens now; the page that is gone was dropped');
  await present.decodeAll();
  assert.equal(present.win.__feybonGlowLocal.decoded.size > 0, true, 'Present decoded the picture the preview drew');
  assert.equal(shown.baked(), true, 'and its unpainted slide shows it');
});

test('glow-apply: a picture that lands after the slide\'s first frame waits until the slide leaves view', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const bd = page.layer(NIMBUS);
  const pic = Object.assign(new page.win.Object(), { glow: 'blob:n', edge: 'blob:e' });
  ga.glowStore(page.win).pics.set(ga.glowKey(bd, page.win), pic);
  ga.applyReadyGlows(page.doc); // met; its picture starts decoding
  page.frame(); // one frame: its callbacks run, then the slide is painted with the CSS glow
  await page.decodeAll(); // the picture is ready only now
  assert.equal(bd.baked(), false, 'the audience has seen this slide: it keeps its glow');
});

test('glow-apply: a frame nobody can see paints for no one; its slide takes the picture once decoded', async () => {
  const { ga, page, bd, reveal } = await hiddenPresent();
  ga.applyReadyGlows(page.doc); // slide 1 met while the frame is hidden; its picture starts decoding
  page.paint(); // frames run, but nobody sees them
  await page.decodeAll();
  assert.equal(bd.baked(), true, 'decoded while hidden, so slide 1 shows the grain from its first visible frame');
  reveal();
  const next = page.layer('"w 120 90 0 0 14 60"');
  givePicture(ga, page, next, 'blob:l');
  ga.applyReadyGlows(page.doc); // starts decoding; the frame is visible now
  page.paint(); // the next slide is seen with the CSS glow
  await page.decodeAll();
  assert.equal(next.baked(), false, 'once the frame shows, a seen slide holds its glow');
});

test('bakeLayer: the worker\'s plain-data job draws the same bytes as the page would', async () => {
  const W = 64, H = 36;
  const spec = m.parseBakeSpec(NIMBUS);
  for (const layer of ['glow', 'edge']) {
    const viaJob = await m.bakeLayer({ specText: NIMBUS, layer, width: W, height: H, ink: [10, 20, 30], dither: 'grain' });
    const opacityAt = layer === 'edge' ? m.edgeOpacity(spec, W, H) : m.glowOpacity(spec, W, H);
    const direct = await m.bakeInkPng({ width: W, height: H, ink: [10, 20, 30], opacityAt, dither: 'grain' });
    assert.deepEqual(Buffer.from(viaJob), Buffer.from(direct), layer);
  }
});

test('bakeGlows: draws in the worker when one starts, and on the page when the worker fails', async () => {
  for (const fails of [false, true]) {
    const page = fakePage();
    page.win.performance = { now: () => 0 };
    const posted = [];
    page.win.Worker = class {
      constructor(src) { this.src = src; }
      postMessage(msg) {
        posted.push(msg.job.layer);
        // A worker answers on its own turn: the real one draws with the same bakeLayer.
        Promise.resolve().then(async () => {
          if (fails) return this.onerror?.(new Error('refused'));
          const png = await m.bakeLayer(msg.job);
          this.onmessage({ data: { id: msg.id, png } });
        });
      }
    };
    page.layer(NIMBUS).onScreen = false;
    await m.bakeGlows(page.doc, { longEdge: 24, tier: 'grain2', workerSrc: 'https://x/feybon-glow-bake.js' });
    const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
    assert.equal(ga.glowStore(page.win).pics.size, 1, fails ? 'drawn on the page after the worker failed' : 'drawn in the worker');
    assert.deepEqual(posted.sort(), ['edge', 'glow'], 'both layers went to the worker first');
  }
});

test('glowBakeAllowed: only a live, non-lite page on a screen under 2x with more than 2 GB of memory bakes', async () => {
  const { glowBakeAllowed: ok } = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  assert.equal(ok({ live: '', dpr: 1.25 }), true);
  assert.equal(ok({ live: '', dpr: 1, deviceMemory: 8 }), true);
  assert.equal(ok({ live: null, dpr: 1 }), false, 'no live media: an export or a static page');
  assert.equal(ok({ live: 'still', dpr: 1 }), false, 'a lite device');
  assert.equal(ok({ live: '', dpr: 2 }), false, 'a sharp screen: phones, tablets, Retina');
  assert.equal(ok({ live: '', dpr: 1, deviceMemory: 2 }), false, 'little memory');
});

test('glow-apply: a hidden page lets go of what it warmed when a page the audience sees runs a pass', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const preview = fakePage();
  const present = fakePage();
  present.win.top = preview.win;
  const shown = preview.layer(NIMBUS);
  shown.onScreen = false;
  const store = ga.glowStore(preview.win);
  givePicture(ga, preview, shown, 'blob:nimbus', 'blob:nimbus-edge');
  const other = Object.assign(new preview.win.Object(), { glow: 'blob:loom', edge: '' });
  store.pics.set(`"w 120 90 0 0 14 60"|rgb(1, 2, 3)||1.8`, other); // another finish in the same colors: warmed ahead
  ga.applyReadyGlows(preview.doc);
  await preview.decodeAll();
  assert.ok(preview.win.__feybonGlowLocal.decoded.has('blob:loom'), 'a visible page warms the other finish');
  preview.win.frameElement = { checkVisibility: () => false }; // Present opens over the preview
  present.layer(NIMBUS);
  ga.applyReadyGlows(present.doc); // a pass on the page the audience sees
  assert.deepEqual([...preview.win.__feybonGlowLocal.images.keys()].sort(), ['blob:nimbus', 'blob:nimbus-edge'], 'the hidden preview keeps only what its slide shows');
});

test('glow-apply: a page that becomes visible warms what it skipped while hidden', async () => {
  const { ga, page, reveal } = await hiddenPresent();
  const next = Object.assign(new page.win.Object(), { glow: 'blob:next', edge: '' });
  ga.glowStore(page.win).pics.set(`"w 120 90 0 0 14 60"|rgb(1, 2, 3)||1.8`, next);
  ga.applyReadyGlows(page.doc);
  await page.decodeAll();
  assert.equal(page.win.__feybonGlowLocal.images.has('blob:next'), false, 'hidden: nothing warmed ahead');
  reveal();
  page.paint();
  await page.decodeAll();
  assert.equal(page.win.__feybonGlowLocal.decoded.has('blob:next'), true, 'shown: the next slide\'s picture is warmed');
});

test('bakeLayer: a worker job with a bad size, color or dither name draws nothing it should not', async () => {
  const good = { specText: NIMBUS, layer: 'glow', width: 16, height: 9, ink: [1, 2, 3] };
  for (const bad of [{ width: 0 }, { width: 1e6 }, { height: 2.5 }, { ink: [1, 2] }, { ink: 'red' }, { ink: [1, 2, Number.NaN] }]) {
    await assert.rejects(m.bakeLayer({ ...good, ...bad }), /bad job/, JSON.stringify(bad));
  }
  // An unknown dither name, even one that names an object method, falls back to the 2×2 pattern.
  const odd = await m.bakeLayer({ ...good, dither: 'constructor' });
  const ordered = await m.bakeLayer({ ...good, dither: 'ordered' });
  assert.deepEqual(Buffer.from(odd), Buffer.from(ordered));
});

test('glow-first-paint: a slide born with a decoded picture shows it at once; a painted slide or an undecoded picture waits', async () => {
  const fp = await import(path.join(__dirname, '../../../lib/runtime/glow-first-paint.mjs'));
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const seen = page.layer(NIMBUS);
  assert.equal(fp.applyAtFirstPaint(page.doc), true, 'a finish layer asks for a picture');
  page.paint(); // the first slide is on screen now
  givePicture(ga, page, seen, 'blob:n', 'blob:e');
  for (const u of ['blob:n', 'blob:e']) page.win.__feybonGlowLocal.decoded.add(u); // decoded by the idle pass
  const next = page.layer(NIMBUS);
  fp.applyAtFirstPaint(page.doc);
  assert.equal(next.baked(), true, 'the new slide takes the decoded picture before its first paint');
  assert.equal(seen.baked(), false, 'the painted slide is left to the idle pass, which holds it');
  const other = page.layer('"w 120 90 0 0 14 60"');
  givePicture(ga, page, other, 'blob:loom');
  fp.applyAtFirstPaint(page.doc);
  assert.equal(other.baked(), false, 'not decoded here yet: nothing to show');
  page.layers.splice(0);
  page.layer('none');
  assert.equal(fp.applyAtFirstPaint(page.doc), true, 'nothing asks, but the page holds decoded pictures: the bake runs to let them go');
  const bare = fakePage();
  bare.layer('none');
  assert.equal(fp.applyAtFirstPaint(bare.doc), false, 'nothing asks and nothing held: the runtime loads no bake');
});

test('glow-bake-lazy: before the bake loads, the first-paint pass meets layers and decodes; a painted one keeps its CSS glow, a hidden one takes the picture', async () => {
  const lazy = await import(path.join(__dirname, '../../../lib/runtime/glow-bake-lazy.mjs'));
  // A shown page: the first-paint pass meets slide 1, which paints; the picture decodes later.
  const page = fakePage();
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const seen = page.layer(NIMBUS);
  assert.equal(lazy.applyAtFirstPaint(page.doc), true, 'a finish layer asks, so the runtime loads the bake');
  page.paint();
  givePicture(ga, page, seen, 'blob:n', 'blob:e');
  ga.applyReadyGlows(page.doc);
  await page.decodeAll();
  assert.equal(seen.baked(), false, 'met and painted, so the audience saw it: it holds its glow');
  const next = page.layer(NIMBUS);
  ga.applyReadyGlows(page.doc);
  assert.equal(next.baked(), true, 'a slide born after the bake loaded takes the picture before its first paint');
  // Present before it is revealed: slide 1 takes its picture while hidden, with no bake file yet.
  const { page: hidden, bd } = await hiddenPresent();
  assert.equal(lazy.applyAtFirstPaint(hidden.doc), true);
  hidden.paint(); // frames run, but nobody sees them
  await hidden.decodeAll();
  assert.equal(bd.baked(), true, 'decoded and shown before the bake file arrives: nobody saw slide 1 yet');
  const bare = fakePage();
  bare.layer('none');
  assert.equal(lazy.applyAtFirstPaint(bare.doc), false, 'nothing asks: no bake to load');
});

test('chooseGrain: fine grain unless the machine saves data, has 2 GB or less, or would take past the budget', () => {
  assert.equal(m.chooseGrain({}), 'grain');
  assert.equal(m.chooseGrain({ projectedMs: m.GRAIN_BUDGET_MS }), 'grain');
  assert.equal(m.chooseGrain({ projectedMs: m.GRAIN_BUDGET_MS + 1 }), 'grain2');
  assert.equal(m.chooseGrain({ deviceMemory: 2 }), 'grain2');
  assert.equal(m.chooseGrain({ deviceMemory: 4 }), 'grain');
  assert.equal(m.chooseGrain({ saveData: true }), 'grain2');
});

test('bakeGlows: draws each missing picture once into the shared store, at the chosen tier, and shows it on an unseen slide', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const made = [];
  const revoked = [];
  page.win.URL = { createObjectURL: (b) => { made.push(b); return `blob:${made.length}`; }, revokeObjectURL: (u) => revoked.push(u) };
  page.win.performance = { now: () => 0 };
  const spec = NIMBUS;
  const a = page.layer(spec);
  const b = page.layer(spec); // the same finish and colors: one picture
  a.onScreen = false;
  b.onScreen = false;
  const baking = m.bakeGlows(page.doc, { longEdge: 64, tier: 'grain' });
  await baking;
  const store = ga.glowStore(page.win);
  assert.equal(store.tier, 'grain');
  assert.equal(store.pics.size, 1);
  assert.equal(made.length, 2, 'one glow and one vignette picture');
  await page.decodeAll();
  assert.equal(a.baked() && b.baked(), true);
  for (let i = 0; i < m.STORE_PICTURE_CAP + 2; i++) {
    const extra = page.layer(spec);
    extra.cs['--fin-bake-accent'] = `rgb(${i}, 0, 0)`;
  }
  await m.bakeGlows(page.doc, { longEdge: 32 });
  assert.equal(store.pics.size, m.STORE_PICTURE_CAP, 'the store keeps at most its cap');
  assert.ok(revoked.length >= 2, 'a dropped picture gives its blob URLs back');
});

test('bakeGlows: starts decoding what is drawn at once, draws only once the page is idle, and a burst of calls waits once', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  const idle = [];
  page.win.requestIdleCallback = (fn) => idle.push(fn);
  page.win.performance = { now: () => 0 };
  const drawn = page.layer(NIMBUS); // its picture exists: Present's slide 1, hidden while Present gets ready
  givePicture(ga, page, drawn, 'blob:n', 'blob:e');
  const missing = page.layer('"w 120 90 0 0 14 60"'); // no picture yet
  const first = m.bakeGlows(page.doc, { longEdge: 32, tier: 'grain' });
  assert.equal(page.win.__feybonGlowLocal.images.size, 2, 'the drawn picture and its vignette decode before the page is idle');
  assert.equal(ga.glowStore(page.win).pics.size, 1, 'nothing is drawn before the page is idle');
  await m.bakeGlows(page.doc, { longEdge: 32, tier: 'grain' }); // joins the wait already queued
  assert.equal(idle.length, 1, 'one idle wait for the burst');
  idle.shift()();
  await first;
  assert.ok(ga.glowStore(page.win).pics.has(ga.glowKey(missing, page.win)), 'drawn once the page is idle');
});

test('bakeGlows: starts no worker when there is nothing to draw', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  let workers = 0;
  for (const spec of ['none', NIMBUS]) {
    const page = fakePage();
    page.win.Worker = class { constructor() { workers++; } postMessage() {} };
    const bd = page.layer(spec);
    if (spec !== 'none') givePicture(ga, page, bd, 'blob:n', 'blob:e'); // every picture already drawn
    await m.bakeGlows(page.doc, { longEdge: 32, tier: 'grain', workerSrc: 'https://site.test/feybon-glow-bake.js' });
  }
  assert.equal(workers, 0, 'a finish with no glow, and a page whose pictures are all in the store, start none');
});

test('bakeGlows: also draws every other radial finish the stylesheets define, in the slide colors, so the next slide is ready', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  page.win.performance = { now: () => 0 };
  const HALO = '"w 80 70 50 42 9 60;e 78 78 50 50 60 7"';
  const rule = (v) => ({ style: { getPropertyValue: (p) => (p === '--fin-bake' ? v : '') } });
  page.doc.styleSheets = [{ cssRules: [rule(NIMBUS), { cssRules: [rule(HALO), rule('none')] }, rule('')] }];
  const shown = page.layer(NIMBUS);
  await m.bakeGlows(page.doc, { longEdge: 48, tier: 'grain2' });
  const store = ga.glowStore(page.win);
  const keys = [...store.pics.keys()];
  const own = ga.glowKey(shown, page.win);
  const other = keys.find((k) => k !== own);
  assert.equal(keys.length, 2, 'the slide on screen and the one other radial finish; none is skipped');
  assert.ok(keys.includes(own), 'the slide on screen');
  assert.ok(other.startsWith(HALO) && other.endsWith(own.slice(own.indexOf('|'))), 'the other finish in the same colors and aspect');
  await page.decodeAll();
  const next = page.layer(HALO); // the next slide, another finish
  ga.applyReadyGlows(page.doc);
  assert.equal(next.baked(), true, 'decoded ahead, so it shows the grain from its first paint');
});

test('glow-apply: a slide whose finish has no vignette still warms the next slide\'s finish that has one', async () => {
  const ga = await import(path.join(__dirname, '../../../lib/runtime/glow-apply.mjs'));
  const page = fakePage();
  page.win.performance = { now: () => 0 };
  const ATRIUM = '"w 120 90 100 0 13 60"';
  const rule = (v) => ({ style: { getPropertyValue: (p) => (p === '--fin-bake' ? v : '') } });
  page.doc.styleSheets = [{ cssRules: [rule(ATRIUM), rule(NIMBUS)] }];
  page.layer(ATRIUM); // the slide on screen: no vignette, so its key carries no ink
  await m.bakeGlows(page.doc, { longEdge: 48, tier: 'grain2' });
  await page.decodeAll();
  const next = page.layer(NIMBUS); // the next slide: a vignette
  ga.applyReadyGlows(page.doc);
  assert.equal(next.baked(), true, 'its picture was drawn with the page ink and decoded ahead');
});

test('--fin-bake mirrors the CSS it stands in for, for every radial wash, strength, spread and position', () => {
  const gen = require('../../../lib/finishes/finish-generate.js');
  const { layerPlan, ENGINE_TOKENS } = gen._builtinInternals;
  const { bakeSpec } = require('../../../lib/finishes/finish-bake-spec.js');
  const num = String.raw`([\d.]+)`;
  const bloomRe = new RegExp(String.raw`radial-gradient\((?:ellipse )?${num}% ${num}% at ${num}% ${num}%, color-mix\(in srgb, [^)]*\) ${num}%, transparent\) 0%, (?:transparent|[^ ]+) ${num}%\)`);
  const edgeRe = /radial-gradient\(78% 78% at 50% 50%, transparent 60%, color-mix\(in srgb, var\(--text-heading\) ([\d.]+)%, transparent\) 100%\)/;
  let baked = 0;
  for (const type of ['mesh', 'corner-glow', 'spotlight', 'duotone', 'bands', 'none'])
    for (let i = 0; i <= 30; i += 1.5)
      for (const spread of [40, 100, 200])
        for (const [x, y] of [[0, 0], [100, 0], [50, 42], [-5, 120]]) {
          const recipe = { wash: { type, intensity: i, x, y, spread }, texture: { type: 'none' }, mark: { type: 'none' }, edge: { type: 'vignette', intensity: i } };
          const plan = layerPlan(gen.coerceRecipe(recipe), 'rich', ENGINE_TOKENS);
          const spec = m.parseBakeSpec(bakeSpec(recipe));
          if (!['mesh', 'corner-glow', 'spotlight'].includes(type)) {
            assert.equal(spec, null, `${type} is not baked`);
            continue;
          }
          baked++;
          const css = plan.wash.map((g) => (g.match(bloomRe) || []).slice(1).map(Number));
          assert.deepEqual(css, spec.blooms.map((b) => [b.rx, b.ry, b.x, b.y, b.pct, b.end]), `${type} ${i} ${spread} ${x},${y}`);
          assert.equal(Number(String(plan.edge).match(edgeRe)[1]), spec.edge.pct);
        }
  assert.ok(baked > 600, `${baked} recipes checked`);
});

test('glow-bake-lazy: hands the page to a bake already loaded; with no runtime URL of its own it loads nothing', async () => {
  const lazy = await import(path.join(__dirname, '../../../lib/runtime/glow-bake-lazy.mjs'));
  const calls = [];
  const doc = { defaultView: { FeybonGlowBake: { bakeGlows: async (d, o) => calls.push([d, o]) } } };
  await lazy.bakeGlows(doc, { tier: 'grain' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].tier, 'grain');
  assert.equal(calls[0][1].workerSrc, '', 'no runtime URL, so no worker: the bake draws on the page');
  let created = 0;
  const bare = { defaultView: {}, createElement: () => { created++; return {}; } };
  assert.equal(await lazy.bakeGlows(bare), undefined);
  assert.equal(created, 0, 'no <script> without the runtime URL to resolve it against');
  // With the runtime's own URL, the bake file beside it is also the worker's script.
  await lazy.bakeGlows(doc, { src: 'https://site.test/playground/v/1/feybon-runtime.js' });
  assert.equal(calls[1][1].workerSrc, 'https://site.test/playground/v/1/feybon-glow-bake.js');
});

test('the preview loader asks the page before it loads the bake: yes loads, no never, undecided when it answers', async () => {
  let fresh = 0;
  const open = async (gate) => {
    // One module per page, as each frame has its own runtime.
    const lazy = await import(`${path.join(__dirname, '../../../lib/runtime/glow-bake-lazy.mjs')}?page=${fresh++}`);
    const win = { ...(gate && { __feybonGlowGate: gate }) };
    win.top = win;
    const calls = [];
    const tags = [];
    const head = {
      appendChild: (tag) => {
        tags.push(tag.src);
        win.FeybonGlowBake = { bakeGlows: (_doc, o) => calls.push(o.inPlace) };
        tag.onload();
      },
    };
    const doc = { defaultView: win, head, createElement: () => ({}) };
    return { win, calls, tags, doc, bake: () => lazy.bakeGlows(doc, { inPlace: true, src: 'https://x.test/feybon-runtime.js' }) };
  };
  const throws = () => {
    throw new Error('SecurityError');
  };
  for (const [gate, why] of [[undefined, 'a page with no gate'], [() => true, 'a known yes'], [throws, 'a page that cannot be asked: as if it had no gate']]) {
    const page = await open(gate);
    const done = page.bake();
    assert.equal(page.tags.length, 1, `${why}: loads in the same task`);
    await done;
    assert.deepEqual(page.calls, [true], why);
  }
  const no = await open(() => false);
  await no.bake();
  assert.deepEqual([no.tags, no.calls], [[], []], 'a lite device');
  for (const [answer, want] of [[true, [false]], [false, []]]) {
    let decide;
    const page = await open(() => new Promise((r) => (decide = r)));
    const done = page.bake();
    await null;
    assert.deepEqual(page.tags, [], 'undecided: nothing yet');
    decide(answer);
    await done;
    assert.deepEqual(page.calls, want, 'a late yes is not part of the edit it followed');
  }
  let late;
  const gone = await open(() => new Promise((r) => (late = r)));
  const done = gone.bake();
  gone.doc.defaultView = null; // the frame was rewritten while the page decided
  late(true);
  await done;
  assert.deepEqual(gone.tags, []);

  // A device that drops to lite once the bake is here: its pass still runs, in the same task, to hold the glow on screen.
  // So does the pass of a frame written after the drop, which shows the pictures this page drew before it.
  let may = true;
  const drops = await open(() => may);
  await drops.bake();
  may = false;
  drops.bake();
  assert.deepEqual(drops.calls, [true, true]);
  const written = await open(() => false);
  written.win.__feybonGlowStore = { pics: new Map() };
  await written.bake();
  assert.deepEqual(written.calls, [true]);
});
