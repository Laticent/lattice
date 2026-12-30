#!/usr/bin/env node
/**
 * Measure the smallest size each drawing holds at, on a 1x screen, and write source/minsize.json.
 *
 * Symbol: every outer line must still reach 3:1 against its ground, and every dot must keep a line's
 * worth of ground between it and the next. Name: the pixels that reach 3:1 must form six letters with three
 * openings (e, b, o); fewer means two letters touched or an opening filled, more means a stroke broke.
 * Symbol plus name: both tests.
 * Each size is drawn at four sub-pixel offsets on both grounds, and all eight must hold, there and at
 * every larger size measured.
 *
 *   node design/logo/source/minsize.js
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { KIT, svg, withBrowser } = require('./browser');

const { TILE_SCALE, LOCKUP } = JSON.parse(execFileSync('python3', ['-c', `import sys, json; sys.path[:0] = [${JSON.stringify(KIT)}, ${JSON.stringify(__dirname)}]
from generate import TILE_SCALE, lockup_layout
print(json.dumps(dict(TILE_SCALE=TILE_SCALE, LOCKUP={'lockup': lockup_layout(), 'lockup-min': lockup_layout(True)})))`], { encoding: 'utf8' }));

const CASES = [
  { name: 'mark', sizes: [16, 96], step: 1, kind: 'symbol', grid: 25, dot: 8 },
  { name: 'mark-min', sizes: [8, 64], step: 1, kind: 'symbol', grid: 66, dot: 11 },
  // A tile scales the symbol inside its square: generate.py's TILE_SCALE.
  { name: 'tile', sizes: [16, 96], step: 1, kind: 'symbol', grid: 25, dot: 8, scale: TILE_SCALE.false },
  { name: 'tile-min', sizes: [8, 64], step: 1, kind: 'symbol', grid: 66, dot: 11, scale: TILE_SCALE.true },
  { name: 'wordmark', sizes: [24, 200], step: 2, kind: 'name' },
  { name: 'lockup', sizes: [60, 320], step: 2, kind: 'both', grid: 25, dot: 8, at: LOCKUP.lockup },
  { name: 'lockup-min', sizes: [40, 200], step: 2, kind: 'both', grid: 66, dot: 11, at: LOCKUP['lockup-min'] },
];

/** Runs in the page: {size: true when every offset holds}. */
async function measure({ kind, sizes, step, grid, dot, scale = 1, at, src, ground }) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const ratio = image.naturalHeight / image.naturalWidth;
  const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (d, i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  const out = {};
  for (let w = sizes[0]; w <= sizes[1]; w += step) {
    let ok = true;
    for (const [ox, oy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) {
      const W = w + 2, H = Math.ceil(w * ratio) + 2;
      const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
      c.fillStyle = ground;
      c.fillRect(0, 0, W, H);
      c.drawImage(image, 1 + ox, 1 + oy, w, w * ratio);
      const { data } = c.getImageData(0, 0, W, H);
      const g = lum(data, 0);
      const con = (x, y) => { const l = lum(data, (y * W + x) * 4); return (Math.max(l, g) + 0.05) / (Math.min(l, g) + 0.05); };
      if (kind !== 'name') {
        // The strongest pixel within half a pixel of each outer line's middle.
        const k = at ? at.scale * w / at.w : scale * w / 128, mid = at ? at.center * w / at.w : w / 2, r = Math.SQRT1_2 * (grid === 66 ? 66 : 50), mids = [];
        const corner = [[0, -r], [r, 0], [0, r], [-r, 0]];
        for (let i = 0; i < 4; i++) {
          const [a, b] = [corner[i], corner[(i + 1) % 4]];
          for (const t of grid === 66 ? [0.5] : [0.25, 0.75]) mids.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
        for (const [mx, my] of mids) {
          const x = 1 + ox + mid + mx * k, y = 1 + oy + mid + my * k;
          const near = [];
          for (const dx of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) near.push(con(Math.floor(x + dx), Math.floor(y + dy)));
          if (Math.max(...near) < 3) ok = false;
        }
        if ((grid - 2 * dot) * k < 1) ok = false;
      }
      if (kind !== 'symbol') {
        // Past the symbol: the middle of the gap before the name.
        const x0 = at ? Math.floor((at.name_x - at.dot / 2) * w / at.w) : 0, n = W * H, ink = new Uint8Array(n);
        for (let y = 0; y < H; y++) for (let x = x0; x < W; x++) ink[y * W + x] = con(x, y) >= 3 ? 1 : 0;
        const count = (value, diagonal) => {
          const seen = new Uint8Array(n);
          let parts = 0;
          for (let s = 0; s < n; s++) {
            if (seen[s] || ink[s] !== value) continue;
            parts++;
            const stack = [s];
            seen[s] = 1;
            while (stack.length) {
              const q = stack.pop(), x = q % W, y = (q - x) / W;
              for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if ((!dx && !dy) || (!diagonal && dx && dy)) continue;
                const X = x + dx, Y = y + dy, p = Y * W + X;
                if (X < 0 || Y < 0 || X >= W || Y >= H || seen[p] || ink[p] !== value) continue;
                seen[p] = 1;
                stack.push(p);
              }
            }
          }
          return parts;
        };
        if (count(1, true) !== 6 || count(0, false) !== 4) ok = false; // three openings and the ground
      }
    }
    out[w] = ok;
  }
  return out;
}

withBrowser(async b => {
  const page = await b.newPage();
  const result = {};
  for (const c of CASES) {
    const held = {};
    for (const [on, ground] of [['light', '#FAF7F2'], ['dark', '#15110D']]) {
      const src = `data:image/svg+xml;base64,${Buffer.from(svg(`feybon-${c.name}-${/tile/.test(c.name) ? { light: 'cream', dark: 'night' }[on] : `on-${on}`}`)).toString('base64')}`;
      const r = await page.evaluate(measure, { ...c, src, ground });
      for (const [w, ok] of Object.entries(r)) held[w] = (held[w] ?? true) && ok;
    }
    const sizes = Object.keys(held).map(Number).sort((x, y) => x - y);
    const lastBad = sizes.filter(w => !held[w]).pop();
    if (lastBad === sizes[sizes.length - 1]) throw new Error(`${c.name}: no size in the range holds`);
    result[c.name] = lastBad === undefined ? sizes[0] : lastBad + c.step;
  }
  fs.writeFileSync(path.join(__dirname, 'minsize.json'), `${JSON.stringify({ unit: 'px wide on a 1x screen', smallest: result }, null, 1)}\n`);
  console.log(result);
}).catch(e => { console.error(e); process.exit(1); });
