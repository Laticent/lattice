#!/usr/bin/env node
/**
 * capture.mjs — turn a PDF or a web page into PNGs an agent can open and judge.
 *
 * Part of the Laticent design kit's `review-screen` skill (Apache-2.0). capture.py is the same tool
 * in Python, with the same commands, flags, file names, output lines and exit codes; change both
 * together. The rules they share are the small pure functions exported below, and a test runs each
 * one through both languages.
 *
 *   node capture.mjs pdf  <file.pdf> [--out DIR] [--pages 1,3-5] [--max-edge N] [--engine auto|poppler|pdfjs]
 *   node capture.mjs web  <url|file> [--out DIR] [--widths 1440,820,390] [--modes light,dark] [--zoom 1,2]
 *                                    [--height N] [--full] [--wait SELECTOR] [--delay MS] [--storage KEY=VALUE]
 *   node capture.mjs doctor          what this machine can capture, and what to install
 *
 * Every image it writes is at most --max-edge pixels on each side (default 1920): large enough to
 * read a footnote, small enough that agents do not downscale or reject it. PDF pages are rendered at
 * that size from the vector source, never shrunk from a bigger bitmap. A web viewport larger than the
 * cap is refused; a page taller than its viewport is captured whole with --full, in tiles.
 *
 * Engines, in the order `auto` tries them:
 *   PDF  poppler  `pdftoppm` on PATH. Fastest, the most exact.
 *        pdfjs    pdf.js inside Playwright's Chromium (npm: playwright, pdfjs-dist).
 *   Web  Playwright's Chromium (npm: playwright, then `npx playwright install chromium`).
 * The engine is printed on every run. Pin it with --engine when comparing two runs pixel for pixel.
 * A browser that is already installed can be used with --chrome PATH or CHROME_PATH.
 *
 * Output: one PNG per page / per width × mode × zoom (and per tile with --full), named
 * <stem>-p001.png or <stem>-1440-light.png, then one `wrote <path> <w>x<h>` line each, then
 * `engine <name>`. Exit 0 on success, 1 on a capture error, 2 on bad usage or a missing dependency.
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULTS = { maxEdge: 1920, widths: [1440, 820, 390], modes: ['light', 'dark'], zoom: [1], delay: 0 };
const USAGE = `usage:
  capture pdf <file.pdf> [--out DIR] [--pages 1,3-5] [--max-edge N] [--engine auto|poppler|pdfjs|mupdf]
  capture web <url|file> [--out DIR] [--widths 1440,820,390] [--modes light,dark] [--zoom 1,2]
                         [--height N] [--full] [--wait SELECTOR] [--delay MS] [--storage KEY=VALUE] [--max-edge N]
  capture doctor
flags for both: --chrome PATH (a Chrome or Chromium to use instead of Playwright's)`;

export class UsageError extends Error {}

/** The PDF engines both scripts name; each runs auto, poppler and its own fallback (pdfjs here, mupdf in capture.py). */
export const ENGINES = ['auto', 'poppler', 'pdfjs', 'mupdf'];

/** Round half up, the same in both languages (Python's round() rounds half to even). */
export const roundHalfUp = (x) => Math.floor(x + 0.5);

/** A page list "1,3-5" as sorted, unique, 1-based page numbers within 1..count. */
export function parsePages(spec, count) {
  if (!spec) return Array.from({ length: count }, (_, i) => i + 1);
  const pages = new Set();
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!m) throw new UsageError(`--pages: "${part}" is not a page or a range`);
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let p = Math.min(a, b); p <= Math.max(a, b); p++) if (p >= 1 && p <= count) pages.add(p);
  }
  if (!pages.size) throw new UsageError(`--pages ${spec}: no page between 1 and ${count}`);
  return [...pages].sort((x, y) => x - y);
}

/** One number flag: a whole number unless `decimal`, at least `min`. */
export function parseNumber(flag, text, { decimal = false, min = 0 } = {}) {
  const pattern = decimal ? /^\s*\d+(?:\.\d+)?\s*$/ : /^\s*\d+\s*$/;
  if (!pattern.test(String(text))) throw new UsageError(`${flag}: "${text}" is not a ${decimal ? 'number' : 'whole number'}`);
  const n = Number(text);
  if (n < min) throw new UsageError(`${flag} must be at least ${min}`);
  return n;
}

/** A comma list of number flags; an empty list is refused, not read as "none". */
export function parseNumberList(flag, text, options) {
  if (!String(text).trim()) throw new UsageError(`${flag} needs at least one value`);
  return String(text)
    .split(',')
    .map((p) => parseNumber(flag, p, options));
}

/** The viewport height a width gets when --height is not given: desktop, tablet, phone. */
export function defaultHeight(width) {
  return width >= 1024 ? 900 : width >= 700 ? 1180 : 844;
}

/** Whether a web target is a URL (scheme://, about:, data:) rather than a local file. */
export function isUrl(target) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) || /^(about|data):/i.test(target);
}

/** A file-name stem for a target: a URL's text after its scheme, or a file's name without extension. */
export function stemOf(target) {
  const text = isUrl(target)
    ? target.replace(/^[a-z][a-z0-9+.-]*:(\/\/)?/i, '').replace(/[?#].*$/, '')
    : target
        .split(/[\\/]/)
        .pop()
        .replace(/\.[A-Za-z0-9]+$/, '');
  return text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
}

/** A local file as the file: URL the browser opens, percent-encoded (spaces, #, non-ASCII). */
export function fileUrl(absolute) {
  return pathToFileURL(absolute).href;
}

/** The line printed for each image written. */
export function wroteLine(file, width, height) {
  return `wrote ${file} ${width}x${height}`;
}

/**
 * Pages split for pdftoppm: `workers` contiguous shares of the page list, each a list of [first, last]
 * runs (a gap in the pages starts a new run, since one call renders one range).
 */
export function popplerBatches(pages, workers) {
  const share = Math.ceil(pages.length / Math.max(1, Math.min(workers, pages.length)));
  const batches = [];
  for (let i = 0; i < pages.length; i += share) {
    const runs = [];
    for (const p of pages.slice(i, i + share)) {
      const run = runs[runs.length - 1];
      if (run && p === run[1] + 1) run[1] = p;
      else runs.push([p, p]);
    }
    batches.push(runs);
  }
  return batches;
}

/** The name of one web capture, before `.png`. */
export function shotName(stem, width, mode, zoom) {
  return `${stem}-${width}-${mode}${zoom === 1 ? '' : `-zoom${roundHalfUp(zoom * 100)}`}`;
}

/**
 * Browser zoom at Z: the page lays out in width/Z × height/Z CSS pixels, drawn at Z device pixels
 * each. Rounded down, so the image is never wider or taller than asked.
 */
export function viewportFor(width, height, zoom) {
  return { width: Math.floor(width / zoom), height: Math.floor(height / zoom) };
}

/** The tiles of a page `total` CSS pixels tall, as [top, height] pairs of at most maxEdge device pixels. */
export function tiles(total, maxEdge, zoom) {
  const tile = Math.max(1, Math.floor(maxEdge / zoom));
  const out = [];
  for (let y = 0; y < total; y += tile) out.push([y, Math.min(tile, total - y)]);
  return out;
}

export function parseArgs(argv) {
  const [command, target, ...rest] = argv;
  const opts = { command, target, out: 'captures', maxEdge: DEFAULTS.maxEdge, engine: 'auto', full: false, pages: null };
  Object.assign(opts, { widths: null, modes: null, zoom: null, height: null, wait: null, delay: DEFAULTS.delay, storage: [], chrome: null });
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = () => {
      if (i + 1 >= rest.length) throw new UsageError(`${flag} needs a value`);
      return rest[++i];
    };
    if (flag === '--out') opts.out = value();
    else if (flag === '--pages') opts.pages = value();
    else if (flag === '--max-edge') opts.maxEdge = parseNumber(flag, value(), { min: 200 });
    else if (flag === '--engine') opts.engine = value();
    else if (flag === '--widths') opts.widths = parseNumberList(flag, value(), { min: 1 });
    else if (flag === '--modes') {
      const v = value();
      if (!v.trim()) throw new UsageError('--modes needs at least one value');
      opts.modes = v.split(',').map((s) => s.trim());
    } else if (flag === '--zoom') opts.zoom = parseNumberList(flag, value(), { decimal: true, min: 0.25 });
    else if (flag === '--height') opts.height = parseNumber(flag, value(), { min: 1 });
    else if (flag === '--full') opts.full = true;
    else if (flag === '--wait') opts.wait = value();
    else if (flag === '--delay') opts.delay = parseNumber(flag, value());
    else if (flag === '--storage') {
      const pair = value();
      const eq = pair.indexOf('=');
      if (eq < 1) throw new UsageError(`--storage wants KEY=VALUE, got "${pair}"`);
      opts.storage.push([pair.slice(0, eq), pair.slice(eq + 1)]);
    } else if (flag === '--chrome') opts.chrome = value();
    else throw new UsageError(`unknown flag ${flag}`);
  }
  if (command === 'doctor') return opts;
  if (!['pdf', 'web'].includes(command) || !target) throw new UsageError(USAGE);
  for (const m of opts.modes ?? []) if (!['light', 'dark'].includes(m)) throw new UsageError(`--modes: "${m}" is not light or dark`);
  if (command === 'pdf' && !ENGINES.includes(opts.engine)) throw new UsageError(`--engine ${opts.engine}: use auto, poppler, pdfjs (capture.mjs) or mupdf (capture.py)`);
  if (command === 'web') {
    for (const w of opts.widths ?? DEFAULTS.widths) {
      const h = opts.height ?? defaultHeight(w);
      if (w > opts.maxEdge) throw new UsageError(`a ${w}px width is over --max-edge ${opts.maxEdge}`);
      if (h > opts.maxEdge && !opts.full) throw new UsageError(`a ${h}px height is over --max-edge ${opts.maxEdge}; use --full to capture a tall page in tiles`);
    }
  }
  return opts;
}

// ── Dependencies ─────────────────────────────────────────────────────────────

const has = (cmd) => spawnSync(cmd, ['-v'], { stdio: 'ignore' }).error === undefined;

/**
 * Find a package from this script's folder, the working directory, NODE_PATH or the global npm root.
 * Returns { mod, dir }; with `resolveOnly`, mod is null (pdf.js is served to the browser, not run here).
 */
function load(name, resolveOnly = false) {
  const bases = [import.meta.url, path.join(process.cwd(), 'noop.js')];
  try {
    const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' };
    bases.push(path.join(execFileSync('npm', ['root', '-g'], opts).trim(), 'noop.js'));
  } catch {}
  for (const base of bases) {
    try {
      const req = createRequire(base);
      const dir = path.dirname(req.resolve(`${name}/package.json`));
      return { mod: resolveOnly ? null : req(name), dir };
    } catch {}
  }
  return null;
}

async function launch(opts) {
  const pw = load('playwright');
  if (!pw) throw new UsageError('needs Playwright: npm i playwright && npx playwright install chromium');
  const executablePath = opts.chrome || undefined;
  try {
    return await pw.mod.chromium.launch({ executablePath });
  } catch (err) {
    if (!executablePath && process.env.CHROME_PATH) return pw.mod.chromium.launch({ executablePath: process.env.CHROME_PATH });
    throw new UsageError(`cannot start Chromium (${err.message.split('\n')[0]}). Run: npx playwright install chromium, or pass --chrome PATH`);
  }
}

/** Print the line for an image written, with its width and height read from the PNG's IHDR chunk. */
function wrote(file) {
  const b = fs.readFileSync(file);
  console.log(wroteLine(file, b.readUInt32BE(16), b.readUInt32BE(20)));
}

// ── PDF ──────────────────────────────────────────────────────────────────────

function pdfPopplerCount(file) {
  const out = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
  return Number(/^Pages:\s+(\d+)/m.exec(out)[1]);
}

/** Run one pdftoppm; resolves on exit 0, rejects with its stderr otherwise. */
function pdftoppm(args, children) {
  return new Promise((resolve, reject) => {
    const child = spawn('pdftoppm', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    children.add(child);
    child.on('exit', () => children.delete(child));
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `pdftoppm exited ${code}`))));
  });
}

/**
 * pdftoppm parses the whole PDF on every start, so pages go out in runs: each worker renders a
 * contiguous range in one call, and up to `workers` run at once.
 */
async function pdfPoppler(file, opts, stem) {
  const pages = parsePages(opts.pages, pdfPopplerCount(file));
  const workers = Math.min(4, os.availableParallelism?.() ?? os.cpus().length);
  const tmp = fs.mkdtempSync(path.join(opts.out, '.capture-'));
  // Node skips `finally` on Ctrl-C, so a signal stops the workers and removes the temp folder itself.
  const children = new Set();
  const onSignal = (signal) => {
    for (const child of children) child.kill('SIGKILL');
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', onSignal).once('SIGTERM', onSignal);
  try {
    const batches = popplerBatches(pages, workers);
    // Wait for every worker before cleanup, so none is still writing into tmp when it goes.
    const results = await Promise.allSettled(
      batches.map(async (runs, i) => {
        for (const [first, last] of runs) {
          await pdftoppm(['-f', String(first), '-l', String(last), '-png', '-scale-to', String(opts.maxEdge), file, path.join(tmp, `w${i}`)], children);
        }
      }),
    );
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    // pdftoppm names its files <prefix>-<page>, zero-padded to its own width; rename to ours, in page order.
    const made = new Map(fs.readdirSync(tmp).map((f) => [Number(/-(\d+)\.png$/.exec(f)[1]), f]));
    for (const p of pages) {
      const out = path.join(opts.out, `${stem}-p${String(p).padStart(3, '0')}.png`);
      fs.renameSync(path.join(tmp, made.get(p)), out);
      wrote(out);
    }
  } finally {
    process.off('SIGINT', onSignal).off('SIGTERM', onSignal);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function pdfPdfjs(file, opts, stem) {
  const pdfjs = load('pdfjs-dist', true);
  if (!pdfjs) throw new UsageError('the pdfjs engine needs pdf.js: npm i pdfjs-dist playwright && npx playwright install chromium');
  const browser = await launch(opts);
  try {
    const page = await browser.newPage();
    await page.route('http://capture.local/**', (route) => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname);
      if (rel === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
      if (rel === '/doc.pdf') return route.fulfill({ contentType: 'application/pdf', body: fs.readFileSync(file) });
      const abs = path.join(pdfjs.dir, rel.replace(/^\/pdfjs\//, ''));
      if (!abs.startsWith(pdfjs.dir) || !fs.existsSync(abs)) return route.fulfill({ status: 404, body: '' });
      const type = abs.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream';
      return route.fulfill({ contentType: type, body: fs.readFileSync(abs) });
    });
    await page.goto('http://capture.local/');
    const count = await page.evaluate(async () => {
      const pdfjsLib = await import('/pdfjs/build/pdf.min.mjs');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';
      const source = { url: '/doc.pdf', cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' };
      window.doc = await pdfjsLib.getDocument(source).promise;
      return window.doc.numPages;
    });
    for (const p of parsePages(opts.pages, count)) {
      const dataUrl = await page.evaluate(
        async ([n, maxEdge]) => {
          const pg = await window.doc.getPage(n);
          const base = pg.getViewport({ scale: 1 });
          const viewport = pg.getViewport({ scale: maxEdge / Math.max(base.width, base.height) });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff'; // paper: a PDF page with no background is white, as in a viewer
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await pg.render({ canvasContext: ctx, canvas, viewport }).promise;
          return canvas.toDataURL('image/png');
        },
        [p, opts.maxEdge],
      );
      const out = path.join(opts.out, `${stem}-p${String(p).padStart(3, '0')}.png`);
      fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
      wrote(out);
    }
  } finally {
    await browser.close();
  }
}

async function capturePdf(opts) {
  const file = opts.target;
  if (!fs.existsSync(file)) throw new UsageError(`no such file: ${file}`);
  fs.mkdirSync(opts.out, { recursive: true }); // only once the target exists: a typo makes no folder
  const stem = stemOf(file);
  const poppler = has('pdftoppm') && has('pdfinfo');
  const engine = opts.engine === 'auto' ? (poppler ? 'poppler' : 'pdfjs') : opts.engine;
  if (engine === 'poppler' && !poppler) throw new UsageError('the poppler engine needs pdftoppm and pdfinfo (poppler-utils)');
  if (engine === 'mupdf') throw new UsageError('the mupdf engine is in capture.py; here use poppler or pdfjs');
  if (engine === 'poppler') await pdfPoppler(file, opts, stem);
  else await pdfPdfjs(file, opts, stem);
  console.log(`engine ${engine}`);
}

// ── Web ──────────────────────────────────────────────────────────────────────

async function captureWeb(opts) {
  if (!isUrl(opts.target) && !fs.existsSync(opts.target)) throw new UsageError(`no such file: ${opts.target} (a URL needs its scheme, such as http://)`);
  fs.mkdirSync(opts.out, { recursive: true });
  const target = isUrl(opts.target) ? opts.target : fileUrl(path.resolve(opts.target));
  const stem = stemOf(opts.target);
  const browser = await launch(opts);
  try {
    for (const width of opts.widths ?? DEFAULTS.widths) {
      for (const mode of opts.modes ?? DEFAULTS.modes) {
        for (const zoom of opts.zoom ?? DEFAULTS.zoom) {
          const viewport = viewportFor(width, opts.height ?? defaultHeight(width), zoom);
          const context = await browser.newContext({ viewport, deviceScaleFactor: zoom, colorScheme: mode });
          // Seeded before any of the page's own script runs, so a stored theme paints from the start.
          if (opts.storage.length) {
            await context.addInitScript((pairs) => {
              try {
                for (const [k, v] of pairs) localStorage.setItem(k, v);
              } catch {}
            }, opts.storage);
          }
          const page = await context.newPage();
          await page.goto(target, { waitUntil: 'networkidle', timeout: 60000 });
          if (opts.wait) await page.waitForSelector(opts.wait);
          await page.evaluate(() => document.fonts?.ready.then(() => true));
          if (opts.delay) await page.waitForTimeout(opts.delay);
          const name = shotName(stem, width, mode, zoom);
          if (!opts.full) {
            const out = path.join(opts.out, `${name}.png`);
            await page.screenshot({ path: out });
            wrote(out);
          } else {
            const total = await page.evaluate(() => document.documentElement.scrollHeight);
            const all = tiles(total, opts.maxEdge, zoom);
            for (let i = 0; i < all.length; i++) {
              const [y, height] = all[i];
              const out = path.join(opts.out, `${name}-tile${String(i + 1).padStart(2, '0')}.png`);
              await page.screenshot({ path: out, fullPage: true, clip: { x: 0, y, width: viewport.width, height } });
              wrote(out);
            }
          }
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log('engine chromium');
}

// ── Doctor ───────────────────────────────────────────────────────────────────

async function doctor() {
  const pw = load('playwright');
  const pdfjs = load('pdfjs-dist', true);
  let chromium = 'no';
  if (pw) {
    try {
      await (await pw.mod.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })).close();
      chromium = 'yes';
    } catch {}
  }
  const poppler = has('pdftoppm') && has('pdfinfo') ? 'yes' : 'no';
  const rows = [
    ['node', process.version, ''],
    ['pdftoppm + pdfinfo', poppler, 'apt install poppler-utils · brew install poppler'],
    ['playwright', pw ? 'yes' : 'no', 'npm i playwright'],
    ['chromium', chromium, 'npx playwright install chromium'],
    ['pdfjs-dist', pdfjs ? 'yes' : 'no', 'npm i pdfjs-dist'],
  ];
  for (const [what, ok, fix] of rows) console.log(`${what.padEnd(20)} ${ok.padEnd(9)} ${ok === 'no' ? fix : ''}`.trimEnd());
  const pdf = poppler === 'yes' || (pdfjs && chromium === 'yes');
  console.log(`pdf capture: ${pdf ? 'ready' : 'not ready'}`);
  console.log(`web capture: ${chromium === 'yes' ? 'ready' : 'not ready'}`);
  return pdf || chromium === 'yes' ? 0 : 2;
}

// ── Main ─────────────────────────────────────────────────────────────────────

export async function main(argv) {
  try {
    if (!argv.length || argv[0] === '--help' || argv[0] === '-h') {
      console.log(USAGE);
      return argv.length ? 0 : 2;
    }
    const opts = parseArgs(argv);
    if (opts.command === 'doctor') return await doctor();
    if (opts.command === 'pdf') await capturePdf(opts);
    else await captureWeb(opts);
    return 0;
  } catch (err) {
    // A usage error prints whole (it may be the usage text); anything else, its first line.
    console.error(`capture: ${err instanceof UsageError ? err.message : err.message.split('\n')[0]}`);
    return err instanceof UsageError ? 2 : 1;
  }
}

const invoked = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : null;
if (invoked && invoked === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
