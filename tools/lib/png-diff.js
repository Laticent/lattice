/**
 * tools/lib/png-diff.js — pixel-diff two PNGs in pure JavaScript, the compare behind `pixel-check png`
 * (tools/pixel-check.js re-exports it) and the Studio-vs-player control check
 * (docs/e2e/control-parity.spec.ts, lib/ui/README.md). Its own module, with no dependency past `fs` and
 * `pngjs`, so a test loads it without pixel-check's renderer chain.
 */
const fs = require('node:fs');
const { PNG } = require('pngjs');

// Pixel-diff two PNGs (paths or Buffers) in pure JavaScript (pngjs, a root devDependency): the
// changed-pixel COUNT, like tools/pixel-check.js pixelDiff's ImageMagick AE metric, without needing ImageMagick on
// the machine. The Studio-vs-player control check (docs/e2e/control-parity.spec.ts, lib/ui/README.md)
// runs on the PR e2e job, which installs no apt packages by design (owner, #3034), and a pure decode
// is the same on every runner.
// A pixel differs when any channel (R, G, B or A) moves by more than `opts.tolerance` (0-255,
// default 0: exact). Different sizes fail up front (pixels = -1, with a note), never compare the
// overlap. `opts.diffPng` writes an overlay: changed pixels red over a faded copy of the first image.
function pngDiff(a, b, opts = {}) {
  const load = (x) => PNG.sync.read(Buffer.isBuffer(x) ? x : fs.readFileSync(x));
  const A = load(a);
  const B = load(b);
  const total = A.width * A.height;
  if (A.width !== B.width || A.height !== B.height) return { pixels: -1, total, note: `size ${A.width}x${A.height}→${B.width}x${B.height}` };
  const tol = opts.tolerance || 0;
  const out = opts.diffPng ? new PNG({ width: A.width, height: A.height }) : null;
  let pixels = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    const moved = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]), Math.abs(A.data[i + 3] - B.data[i + 3])) > tol;
    if (moved) pixels++;
    if (out) {
      const g = (A.data[i] + A.data[i + 1] + A.data[i + 2]) / 3;
      out.data[i] = moved ? 255 : 255 - (255 - g) * 0.25;
      out.data[i + 1] = moved ? 0 : 255 - (255 - g) * 0.25;
      out.data[i + 2] = moved ? 0 : 255 - (255 - g) * 0.25;
      out.data[i + 3] = 255;
    }
  }
  if (out) fs.writeFileSync(opts.diffPng, PNG.sync.write(out));
  return { pixels, total, ...(opts.diffPng ? { diffPng: opts.diffPng } : {}) };
}

module.exports = { pngDiff };
