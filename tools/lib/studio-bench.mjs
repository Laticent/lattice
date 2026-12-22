/**
 * studio-bench — the setup the Studio browser benches share (studio-sync-bench, typing-latency-census): this repo's
 * Playwright, a deck of N slides cut from the gallery deck, and a Studio page opened in Source with that deck loaded.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { joinSlides, splitDeck } from './lente-views.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const playwright = createRequire(path.join(ROOT, 'docs', 'package.json'))('playwright');

// N slides, the gallery's slides repeated in order. `edit(parts)` may change the list before it is cut to N.
export function galleryDeck(n, edit = () => {}) {
  const gallery = fs.readFileSync(path.join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8');
  const { front, slides } = splitDeck(gallery);
  const parts = [];
  while (parts.length < n) parts.push(...slides);
  edit(parts);
  return front + joinSlides(parts.slice(0, n));
}

// A 1440×900 page whose Studio opens in Source, whatever the default (the deck goes in through the Markdown editor;
// the Studio opens in Compose since 2026-11-10, and a build before that ignores the key and opens in Source anyway).
export async function studioPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    try { localStorage.setItem('lattice-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' })); } catch {}
  });
  return page;
}

// Open the Studio, replace the editor's text with `deck`, and give it `settleMs` to render.
export async function loadDeck(page, base, deck, settleMs) {
  await page.goto(`${base}/studio/`, { waitUntil: 'domcontentloaded' });
  const ed = page.getByLabel('Deck source');
  await ed.waitFor({ timeout: 60000 });
  await ed.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(deck);
  await page.waitForTimeout(settleMs);
}
