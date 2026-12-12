#!/usr/bin/env node
/**
 * look — Lattice's one front door to visual QA: give it a deck, a PDF or a URL, get PNGs to open.
 *
 *   npm run look -- examples/a11y.md                 every slide, light and dark, as PDF pages
 *   npm run look -- out/deck.pdf --pages 1-3         pages of a PDF you already have
 *   npm run look -- http://127.0.0.1:4321/studio/    1440/820/390 × light/dark
 *   npm run look -- http://127.0.0.1:4321/ --zoom 1,2 --storage lattice-docs-palette=onyx
 *
 * It is a thin layer over the design kit's capture script, design/kit/src/review-screen/scripts/
 * capture.mjs: the same tool anyone outside Lattice gets with the `review-screen` skill, so what we run
 * and what we publish cannot drift. What look adds is the Lattice part:
 *
 *   - A deck (.md) is rendered with this repo's own engine (dist/lattice.js, #1: never a published
 *     copy) to a PDF per color mode, then each PDF's pages are captured. Dark renders a copy of the
 *     deck with `color-mode: dark` appended to its front matter (the last column-0 key wins), written
 *     beside the deck so relative image paths still resolve, and removed afterwards.
 *   - Output goes to .scratch/look/<name>/ (gitignored) unless --out says otherwise.
 *
 * Every flag after the target goes to capture.mjs (see its header): --pages, --max-edge, --engine,
 * --widths, --modes, --zoom, --height, --full, --wait, --delay, --storage, --chrome. For a deck,
 * --modes picks the color modes to render (default light,dark).
 *
 * Then open every image at full size: the review-slides skill for a deck, review-screen for anything
 * else. engineering/visual-review.md is the whole process.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontMatterFence } from '../lib/core/front-matter-fence.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The capture script's path, and the environment that finds the docs workspace's Playwright.
const { CAPTURE, captureEnv, captureHint } = createRequire(import.meta.url)('./lib/capture-env.js');

export { CAPTURE };

const ENGINE = path.join(ROOT, 'dist/lattice.js');

/** What the target is: a deck to render, a PDF to rasterize, or a page to screenshot. */
export function kindOf(target) {
  if (/^[a-z]+:\/\//i.test(target)) return 'web';
  if (/\.(md|markdown)$/i.test(target)) return 'deck';
  if (/\.pdf$/i.test(target)) return 'pdf';
  return 'web';
}

/** The deck's text with `color-mode: <mode>` as the last front-matter key (one added if it has none). */
export function withColorMode(source, mode) {
  const text = source.replace(/^﻿/, '');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const fence = frontMatterFence(text);
  if (!fence) return `---${eol}color-mode: ${mode}${eol}---${eol}${eol}${text}`;
  return `${text.slice(0, fence.yamlTo)}${eol}color-mode: ${mode}${text.slice(fence.yamlTo)}`;
}

/** Pull one flag and its value out of an argument list: [value or undefined, the rest]. */
export function takeFlag(args, flag) {
  const i = args.indexOf(flag);
  if (i < 0) return [undefined, args];
  return [args[i + 1], [...args.slice(0, i), ...args.slice(i + 2)]];
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8', env: captureEnv() });
  if (r.error) throw r.error;
  process.stderr.write(r.stderr ?? '');
  if (r.status === 2 && /needs Playwright/.test(r.stderr ?? '') && captureHint()) console.error(captureHint());
  return r.status ?? 1;
}

function captureArgs(command, target, out, rest) {
  return [CAPTURE, command, target, '--out', out, ...rest];
}

function lookDeck(deck, out, rest) {
  if (!fs.existsSync(ENGINE)) {
    console.error('look: dist/lattice.js is missing. Run `npm run build` first.');
    return 2;
  }
  const [modesArg, passOn] = takeFlag(rest, '--modes');
  const modes = (modesArg ?? 'light,dark').split(',').filter(Boolean);
  const stem = path.basename(deck).replace(/\.(md|markdown)$/i, '');
  for (const mode of modes) {
    const pdf = path.join(out, `${stem}-${mode}.pdf`);
    // Light is the deck as written; any other mode renders a sibling copy with that color-mode.
    // The pid keeps two runs on one deck apart; Ctrl-C still removes the copy.
    const copy = mode === 'light' ? null : path.join(path.dirname(deck), `.${stem}.look-${mode}-${process.pid}.md`);
    const cleanup = () => copy && fs.rmSync(copy, { force: true });
    process.once('SIGINT', cleanup);
    try {
      if (copy) fs.writeFileSync(copy, withColorMode(fs.readFileSync(deck, 'utf8'), mode));
      const status = run(process.execPath, [ENGINE, copy ?? deck, pdf]);
      if (status !== 0) return status;
    } finally {
      cleanup();
      process.removeListener('SIGINT', cleanup);
    }
    const status = run(process.execPath, captureArgs('pdf', pdf, out, passOn));
    if (status !== 0) return status;
  }
  return 0;
}

export function main(argv) {
  const [target, ...rest] = argv;
  if (!target || target === '--help' || target === '-h') {
    console.log('usage: npm run look -- <deck.md | file.pdf | url | file.html> [--out DIR] [capture flags]');
    console.log('       capture flags: node design/kit/src/review-screen/scripts/capture.mjs --help');
    return target ? 0 : 2;
  }
  const kind = kindOf(target);
  if (kind !== 'web' && !fs.existsSync(target)) {
    console.error(`look: no such file: ${target}`);
    return 2;
  }
  const [outArg, passOn] = takeFlag(rest, '--out');
  // A page is named by its host; a file (or a file:// URL, which has no host) by its file name.
  const host = /^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? new URL(target).hostname : '';
  const name = host || path.basename(target.replace(/[?#].*$/, '')).replace(/\.[a-z]+$/i, '') || 'page';
  const out = outArg ?? path.join(ROOT, '.scratch', 'look', name.replace(/[^a-z0-9.-]+/gi, '-'));
  fs.mkdirSync(out, { recursive: true });
  const status = kind === 'deck' ? lookDeck(target, out, passOn) : run(process.execPath, captureArgs(kind, target, out, passOn));
  if (status === 0) console.log(`look: open every image in ${path.relative(process.cwd(), out) || '.'} at full size (engineering/visual-review.md).`);
  return status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
