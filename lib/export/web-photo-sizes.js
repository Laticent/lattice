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
const MOST = 8 * 1024 * 1024;
const AT_ONCE = 6; // as a browser does for one site; with MOST, it bounds the child's memory
const PHOTO_MS = 8000; // one photo, so a silent site cannot keep the others waiting
const WAIT_MS = 20000; // the whole child: a photo still on its way then has no size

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
      timeout: WAIT_MS + 5000, // it stops itself first, and then still answers with the sizes it has
      windowsHide: true,
      env: childEnv(process.env),
    });
    let sizes = [];
    try { sizes = JSON.parse(r.stdout); } catch { /* the child failed or was stopped: no size is known */ }
    for (const [i, u] of ask.entries()) known.set(u, sizes[i] || null);
    const missing = ask.filter((u) => !known.get(u));
    if (missing.length) onMissing(missing);
  }
  return (url) => known.get(url) || null;
}

/**
 * Node reads the machine's proxy settings only when told to (22.21 and later); the render's Chrome does by itself. Chrome
 * also never sends this machine's own addresses to a proxy.
 */
function childEnv(env) {
  const direct = [env.NO_PROXY || env.no_proxy, 'localhost,127.0.0.1,::1'].filter(Boolean).join(',');
  return { ...env, NODE_USE_ENV_PROXY: '1', NO_PROXY: direct, no_proxy: direct };
}

/** Read only as much of a photo as its size takes. */
async function sizeOf(url, signal) {
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(PHOTO_MS)]) });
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
    const urls = JSON.parse(input);
    const sizes = urls.map(() => null);
    const signal = AbortSignal.timeout(WAIT_MS);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < urls.length; i = next++) sizes[i] = await sizeOf(urls[i], signal).catch(() => null);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    process.stdout.write(JSON.stringify(sizes), () => process.exit(0));
  });
}

module.exports = { webPhotoSizes };
