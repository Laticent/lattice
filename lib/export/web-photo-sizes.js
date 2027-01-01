/**
 * The sizes of photos on the web, for an export run with `--allow-remote`.
 *
 * The Studio asks the browser for a photo's size. The command line lays a slide out before any browser opens, so it reads
 * the size from the photo's own first bytes, with the reader it uses for files (lib/core/image-dimensions.js). Both then
 * pack one arrangement (#4887).
 *
 * The render is synchronous, so the download runs in a child process (this file, run by itself): addresses in on stdin as
 * JSON, sizes out on stdout. Nothing is fetched unless the author passed the flag; the caller decides.
 */

const { spawnSync } = require('node:child_process');
const { dimensionsOf } = require('../core/image-dimensions');

const ENOUGH = 256 * 1024; // the header of nearly every photo; one that hides it deeper is read on to MOST
const MOST = 64 * 1024 * 1024;
const WAIT_MS = 20000; // one photo, and with a margin the whole child: they download side by side

const known = new Map(); // address -> {w,h} or null, for the life of the run: the export renders a deck more than once

/**
 * @param {string[]} urls  `http(s)` addresses
 * @param {(missing: string[]) => void} [onMissing]  told once about each address that gave no size
 * @returns {(url: string) => ({w: number, h: number}|null)}
 */
function webPhotoSizes(urls, onMissing = () => {}) {
  const ask = [...new Set(urls)].filter((u) => !known.has(u));
  if (ask.length) {
    const r = spawnSync(process.execPath, [__filename], {
      input: JSON.stringify(ask),
      encoding: 'utf8',
      timeout: WAIT_MS + 5000,
      windowsHide: true,
      // Node reads the machine's proxy settings only when told to; the render's Chrome does by itself.
      env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
    });
    let sizes = [];
    try { sizes = JSON.parse(r.stdout); } catch { /* the child failed or was stopped: no size is known */ }
    for (const [i, u] of ask.entries()) known.set(u, sizes[i] || null);
    const missing = ask.filter((u) => !known.get(u));
    if (missing.length) onMissing(missing);
  }
  return (url) => known.get(url) || null;
}

/** Read only as much of a photo as its size takes. */
async function sizeOf(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });
  if (!res.ok || !res.body) return null;
  const parts = [];
  let got = 0;
  let next = ENOUGH;
  for await (const part of res.body) {
    parts.push(part);
    got += part.length;
    if (got < next) continue;
    const size = dimensionsOf(Buffer.concat(parts));
    if (size || got > MOST) return size;
    next = got * 2;
  }
  return dimensionsOf(Buffer.concat(parts));
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8').on('data', (t) => { input += t; }).on('end', async () => {
    const sizes = await Promise.all(JSON.parse(input).map((u) => sizeOf(u).catch(() => null)));
    process.stdout.write(JSON.stringify(sizes), () => process.exit(0));
  });
}

module.exports = { webPhotoSizes };
