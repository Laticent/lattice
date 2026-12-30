/**
 * Unit: the slide camera's arithmetic for drawing a picture at the size it covers (lib/core/slide-camera.mjs, PICTURES AT THE
 * SIZE THEY ARE DRAWN; decisions/2026-11-03-pictures-at-drawn-size.md). The draw itself needs a browser and is exercised by the
 * export e2e; these pin the numbers that decide how far a picture is shrunk, since a wrong one would blur a photo.
 */
const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../../lib/core/slide-camera.mjs');

test('splitCssList splits at top-level commas only: a data URL keeps its own', async () => {
  const { splitCssList } = await load();
  const d = 'url("data:image/png;base64,AAA,BBB")';
  assert.deepEqual(splitCssList(`${d}, linear-gradient(rgb(0, 0, 0), red), url('x,y.png')`), [d, 'linear-gradient(rgb(0, 0, 0), red)', "url('x,y.png')"]);
  assert.deepEqual(splitCssList('cover, 50% auto'), ['cover', '50% auto']);
});

test('backgroundScale: cover takes the larger ratio, contain the smaller', async () => {
  const { backgroundScale } = await load();
  // A 4032 x 3024 photo in a 552 x 345 box: cover fills the width (552 / 4032), contain fits the height (345 / 3024).
  assert.equal(backgroundScale('cover', 552, 345, 4032, 3024), 552 / 4032);
  assert.equal(backgroundScale('contain', 552, 345, 4032, 3024), 345 / 3024);
});

test('backgroundScale: lengths, percentages and auto', async () => {
  const { backgroundScale } = await load();
  assert.equal(backgroundScale('auto', 500, 500, 2000, 1000), 1, 'auto draws at the natural size: never shrunk');
  assert.equal(backgroundScale('auto auto', 500, 500, 2000, 1000), 1);
  assert.equal(backgroundScale('400px auto', 500, 500, 2000, 1000), 0.2);
  assert.equal(backgroundScale('auto 50%', 500, 400, 2000, 1000), 0.2);
  assert.equal(backgroundScale('100% 100%', 500, 400, 2000, 1000), 0.4, 'a stretch keeps the axis that needs the most pixels');
  assert.equal(backgroundScale('10em', 500, 400, 2000, 1000), null, 'a unit it cannot resolve leaves the picture alone');
  assert.equal(backgroundScale('cover', 500, 400, 0, 0), null);
});

test('objectFitScale follows object-fit', async () => {
  const { objectFitScale } = await load();
  assert.equal(objectFitScale('cover', 552, 345, 4032, 3024), 552 / 4032);
  assert.equal(objectFitScale('fill', 552, 345, 4032, 3024), 552 / 4032);
  assert.equal(objectFitScale('contain', 552, 345, 4032, 3024), 345 / 3024);
  assert.equal(objectFitScale('scale-down', 5000, 5000, 400, 300), 1, 'scale-down never enlarges');
  assert.equal(objectFitScale('none', 100, 100, 4000, 3000), 1);
});

/**
 * Run `fn` with canvases that copy the source 1:1 for a source-rectangle draw, as a browser does for an upright photo (an
 * EXIF-rotated one too: measured in Chromium and WebKit, a strip read by source rectangle matches one whole-image draw byte for
 * byte). They are the page's own document's: the camera makes its canvases there, whatever document the slide is in. Each strip
 * takes `stripMs` on a clock of its own, so when the page gets a turn does not depend on this machine.
 */
async function withCanvases(src, nw, fn, stripMs = 60) {
  let clock = 0;
  const now = mock.method(performance, 'now', () => clock);
  const real = { ImageData: globalThis.ImageData, document: globalThis.document };
  const seen = { canvases: [], put: null, drawnInTurn: [] };
  let turn = 0;
  let running = true;
  const count = () => {
    turn++;
    if (running) setImmediate(count);
  };
  setImmediate(count);
  globalThis.ImageData = class {
    constructor(d, w, h) {
      assert.equal(d.length, w * h * 4);
      this.data = d;
    }
  };
  globalThis.document = {
    createElement: () => {
      const c = { width: 0, height: 0, toDataURL: () => 'data:image/png;base64,AAAA' };
      let buf = null;
      c.getContext = () => ({
        clearRect() {
          buf = new Uint8ClampedArray(c.width * c.height * 4);
        },
        drawImage(_img, sx, sy, sw, sh, dx, dy, dw, dh) {
          assert.ok(sw === dw && sh === dh && sx === 0 && dx === 0 && dy === 0, 'a strip is a 1:1 copy');
          seen.drawnInTurn.push(turn);
          clock += stripMs;
          for (let r = 0; r < sh; r++) buf.set(src.subarray((sy + r) * nw * 4, ((sy + r) * nw + sw) * 4), r * c.width * 4);
        },
        getImageData: (_x, _y, w, h) => ({ data: buf.slice(0, w * h * 4) }),
        putImageData(d) {
          seen.put = d;
          buf = Uint8ClampedArray.from(d.data);
        },
        set imageSmoothingEnabled(_v) {},
      });
      seen.canvases.push(c);
      return c;
    },
  };
  try {
    return await fn(seen);
  } finally {
    running = false;
    now.mock.restore();
    Object.assign(globalThis, real);
  }
}

const NW = 301;
const NH = 203; // three full 64-row strips and a short one of 11
const photo = () => Uint8ClampedArray.from({ length: NW * NH * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 256));

test('resamplePicture: on a slow device reads the photo a strip per turn, and writes exactly what the whole-array resize writes', async () => {
  const { lanczosResize } = await import('@laticent/lastra');
  const { resamplePicture } = await load();
  const src = photo();
  await withCanvases(src, NW, async (seen) => {
    const out = await resamplePicture({}, NW, NH, 100, 67);
    assert.deepEqual([...seen.put.data], [...lanczosResize(src, NW, NH, 100, 67)]);
    assert.deepEqual([out.width, out.height], [100, 67]);
    assert.deepEqual([seen.canvases[0].width, seen.canvases[0].height], [0, 0], 'the scratch canvas is released');
    assert.equal(new Set(seen.drawnInTurn).size, 4, 'four strips, each in a turn of its own: the page is never held for the whole photo');
  });
});

test('resamplePicture: on a quick device the page gets a turn after about 50 ms of work, not after every strip', async () => {
  const { resamplePicture } = await load();
  await withCanvases(
    photo(),
    NW,
    async (seen) => {
      await resamplePicture({}, NW, NH, 100, 67);
      const perTurn = [...new Set(seen.drawnInTurn)].map((t) => seen.drawnInTurn.filter((x) => x === t).length);
      assert.deepEqual(perTurn, [2, 2]);
    },
    25,
  );
});

test('shrunkPicture: two captures that want one picture share one shrink, and a failed one is tried again', async () => {
  const { shrunkPicture } = await load();
  await withCanvases(photo(), NW, async (seen) => {
    const [a, b] = await Promise.all([0, 1].map(() => shrunkPicture('one', {}, NW, NH, 100, 67)));
    assert.equal(a, b);
    assert.equal(seen.drawnInTurn.length, 4, 'one shrink');
    const make = globalThis.document.createElement;
    globalThis.document.createElement = () => {
      throw new Error('no canvas');
    };
    await assert.rejects(shrunkPicture('two', {}, NW, NH, 100, 67), /no canvas/);
    globalThis.document.createElement = make;
    assert.equal(await shrunkPicture('two', {}, NW, NH, 100, 67), a);

    // One that fails after the memo dropped it leaves alone the newer shrink of the same picture.
    globalThis.document.createElement = () => {
      throw new Error('no canvas');
    };
    const dropped = shrunkPicture('three', {}, NW, NH, 100, 67);
    globalThis.document.createElement = make;
    const others = Array.from({ length: 6 }, (_, i) => shrunkPicture(`other ${i}`, {}, NW, NH, 100, 67));
    const newer = shrunkPicture('three', {}, NW, NH, 100, 67);
    await assert.rejects(dropped, /no canvas/);
    assert.equal(shrunkPicture('three', {}, NW, NH, 100, 67), newer, 'still in the memo');
    await Promise.all([...others, newer]);
  });
});

test('drawnSize: how large a drawing is drawn, for a layer and an element alike', async () => {
  const { drawnSize } = await load();
  const box = { w: 300, h: 300 };
  const own = { w: 480, h: 240, ratio: 2 };
  const shapeOnly = { w: null, h: null, ratio: 2 };
  const wide = { w: 200, h: null, ratio: 2 };
  const neither = { w: null, h: null, ratio: null };
  assert.deepEqual(drawnSize('auto', box, own), { w: 480, h: 240 });
  assert.deepEqual(drawnSize('auto', box, shapeOnly), { w: 300, h: 150 });
  assert.deepEqual(drawnSize('auto', box, wide), { w: 200, h: 100 }, 'the side it does not state follows its shape');
  assert.deepEqual(drawnSize('auto', box, neither), box);
  assert.deepEqual(drawnSize('auto', box, { ...neither, w: 200 }), { w: 200, h: 300 });
  assert.deepEqual(drawnSize('cover', box, own), { w: 600, h: 300 });
  assert.deepEqual(drawnSize('contain', box, own), { w: 300, h: 150 });
  assert.deepEqual(drawnSize('cover', box, neither), box);
  assert.deepEqual(drawnSize('100% 100%', box, own), box);
  assert.deepEqual(drawnSize('calc(100% - 10px) calc(50% + 5px)', box, own), { w: 290, h: 155 });
  assert.deepEqual(drawnSize('120px', box, own), { w: 120, h: 60 });
  assert.deepEqual(drawnSize('auto 60px', box, own), { w: 120, h: 60 });
  assert.deepEqual(drawnSize('120px auto', box, neither), { w: 120, h: 300 });
  assert.equal(drawnSize('min(100%, 40px) auto', box, own), null, 'one it cannot work out keeps its drawing');
  assert.deepEqual(drawnSize('scale-down', box, own), { w: 300, h: 150 });
  assert.deepEqual(drawnSize('scale-down', { w: 600, h: 300 }, own), { w: 480, h: 240 });
  assert.equal(drawnSize('scale-down', { w: 100, h: 100 }, wide), null, 'browsers disagree');
});

test('layerPicture: a url(), or an image-set() of one picture, with its density', async () => {
  const { layerPicture } = await load();
  assert.deepEqual(layerPicture('url("https://a.example/x.svg")'), { url: 'https://a.example/x.svg', density: 1 });
  assert.deepEqual(layerPicture('image-set(url("https://a.example/x.svg") 2dppx)'), { url: 'https://a.example/x.svg', density: 2 });
  assert.deepEqual(layerPicture('-webkit-image-set(url("https://a.example/x.svg") 1x type("image/svg+xml"))'), { url: 'https://a.example/x.svg', density: 1 });
  assert.equal(layerPicture('image-set(url("https://a.example/x.svg") 1x, url("https://a.example/y.svg") 2x)'), null);
  assert.equal(layerPicture('linear-gradient(red, blue)'), null);
});
