#!/usr/bin/env node
// Bake the STUDIO'S FIRST SLIDE, READY TO PAINT: the saved-slide record (src/components/studio/saved-slide.ts) a visitor
// would have if they had been here before, made at build time for the one deck a first visit opens (the welcome deck,
// slide 1, cuoio). studio.astro's head fetches it on a first visit, and `paintSavedSlide` paints it in the shell's
// placeholder box before the app's code loads, with the same fade, guards and hand-off as a returning author's copy.
//
// IT IS THE STUDIO'S OWN RECORD, not a second model of one: this opens the built Studio in headless Chrome as a first
// visit, once per mode, waits for the app to save its slide, and keeps what it saved. Then two things happen to it:
//
//   1. PORTABLE (lib/portable-slide.mjs). The capture server's origin becomes `%O%` and the slide's on-screen width in
//      `--slide-edge-k` (100 / width, lib/core/slide-frame.mjs) becomes `%K%`; `paintSavedSlide` puts the visitor's own
//      in. The capture's script nonce goes: the copy has no scripts and its frame's sandbox allows none.
//   2. SLIM. The copy fades in once its fonts are in, and on a phone link four font files queued behind the app's code
//      for 0.9 s. So a face the page already preloads (FontPreloads.astro) is read from that URL, any other face the
//      slide uses is cut to the characters it draws and carried inside the copy, and a face it does not use goes.
//      The hidden accessibility-texture drawings, which this slide does not use, go too, with the rules only they matched.
//
// THE GATE: the slim copy and the record as saved are drawn in the same browser, and a difference past the home
// bake's slack (lib/pixel-slack.mjs, 0.01% of the slide) FAILS THE BUILD, as any other failure here does. It compares the
// copy with the app's save; e2e/studio-saved-slide.spec.ts compares it with the live slide. Needs Chrome (scripts/lib/chrome-path.mjs), as bake-home-slides.mjs does.
//
// Writes `studio-newcomer/<mode>.<key>.slide.json` beside the runtime, in the content-hashed `dist/playground/v/<hash>/`, and
// puts <key> where the page asks for it (`%SLIDES%`, studio.astro). <key> is a hash of both slides: that folder's hash does not
// cover them, and the service worker keeps what it holds from there for good, so a slide that changed needs a new name.
// Decision: engineering/decisions/2026-12-27-studio-first-visit-slide.md.
//
// Usage: node scripts/bake-studio-first-slide.mjs [--dist <dir>]

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { sanitizeStyleText } from '../../lib/core/sanitize-style-text.mjs';
import { DOCS, distDir } from './lib/bake-harness.mjs';
import { chromePath } from './lib/chrome-path.mjs';
import { pixelsOff, withinSlack } from './lib/pixel-slack.mjs';
import { fillSlide, nameSlides, portableSlide } from './lib/portable-slide.mjs';
import { serveDist } from './lib/serve-dist.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const subsetFont = require('subset-font');

const DIST = distDir();
const KEY = 'feybon-studio-saved-slide'; // saved-slide-core.ts SAVED_SLIDE_KEY
const MODES = ['light', 'dark'];
const STUDIO = fs.readFileSync(path.join(DIST, 'studio/index.html'), 'utf8');
/**
 * Kept in every cut font, set or not: the letters FreeType's light hinter measures a Latin font by (the "blue strings" in
 * its afblue.dat). Most Linux desktops hint text this way, and a font without them is drawn at other heights: 1,707 pixels
 * off on the CI runner, 0 where hinting is off.
 */
const HINT_LETTERS = 'THEZOCQSLUfijkdbhuvxzoescnrpqgjy';

/** The built file a site URL path names. */
const built = (pathname) => fs.readFileSync(path.join(DIST, pathname));

/** The app's own save, on a first visit in `mode`. */
async function savedRecord(browser, origin, mode) {
	const page = await (await browser.createBrowserContext()).newPage();
	const trouble = []; // quoted when the wait runs out: a bare timeout hides the cause
	page.on('pageerror', (e) => trouble.push(String(e?.message ?? e).split('\n')[0]));
	page.on('requestfailed', (r) => trouble.push(`${r.url()} (${r.failure()?.errorText ?? 'no reason'})`));
	page.on('response', (r) => r.status() >= 400 && trouble.push(`HTTP ${r.status()}: ${r.url()}`));
	await page.setViewport({ width: 1440, height: 900 });
	await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }]);
	await page.goto(`${origin}/studio/`);
	const saved = await page.waitForFunction((key) => localStorage.getItem(key), { timeout: 90_000 }, KEY).catch((e) => {
		throw new Error(`${mode}: the Studio saved no slide (${e.message}). On the page: ${trouble.join('; ') || 'no errors'}`);
	});
	return JSON.parse(await saved.jsonValue());
}

/** Draw `html` at its own size, wait for its fonts, and return its pixels. */
async function draw(page, html) {
	await page.setContent(html, { waitUntil: 'load' });
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => document.fonts.ready.then(() => requestAnimationFrame(r)))));
	return PNG.sync.read(Buffer.from(await page.screenshot()));
}

/**
 * Runs in the drawn copy. Takes out the hidden texture drawings with the rules only they matched, and the font faces the
 * slide did not load. Returns the document and, for each loaded face, its URL and the characters set in its family and style.
 */
function slimInPage() {
	const matches = (selector) => {
		try {
			return !!document.querySelector(selector);
		} catch {
			return true; // a selector this browser cannot parse is kept, as saved-slide.ts `ruleApplies` keeps it
		}
	};
	const faceKey = (family, style, weight, range) => [family.replace(/["']/g, ''), style || 'normal', weight || '400', range || 'U+0-10FFFF'].join('|').toLowerCase();
	const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => faceKey(f.family, f.style, f.weight, f.unicodeRange)));
	const style = [...document.querySelectorAll('style')].sort((a, b) => b.textContent.length - a.textContent.length)[0];
	const defs = document.querySelector('svg.fey-a11y-defs');
	const rules = [...style.sheet.cssRules].map((rule) => ({ rule, matched: !!rule.selectorText && matches(rule.selectorText) }));
	defs?.remove();
	// The characters each family and style sets, in both cases for `text-transform`. `''` is the element itself.
	const typeOf = (family, style) => `${family.split(',')[0].replace(/["']/g, '').trim()}|${style || 'normal'}`.toLowerCase();
	const texts = {};
	for (const el of document.querySelectorAll('.feybon, .feybon *')) {
		for (const part of ['', '::before', '::after']) {
			const cs = getComputedStyle(el, part || null);
			const text = part ? cs.content : [...el.childNodes].map((n) => (n.nodeType === 3 ? n.data : '')).join('');
			const type = typeOf(cs.fontFamily, cs.fontStyle);
			texts[type] = (texts[type] || '') + text + text.toUpperCase() + text.toLowerCase();
		}
	}
	const used = [];
	style.textContent = rules
		.filter(({ rule, matched }) => {
			if (rule instanceof CSSFontFaceRule) {
				const get = (p) => rule.style.getPropertyValue(p);
				if (!loaded.has(faceKey(get('font-family'), get('font-style'), get('font-weight'), get('unicode-range')))) return false;
				used.push({ url: /url\("([^"]+)"\)/.exec(rule.cssText)[1], text: texts[typeOf(get('font-family'), get('font-style'))] || '' });
				return true;
			}
			return !matched || matches(rule.selectorText);
		})
		.map(({ rule }) => rule.cssText)
		.join('\n');
	return { css: style.textContent, html: `<!doctype html>${document.documentElement.outerHTML}`, faces: loaded.size, used };
}

async function bake(browser, origin, mode, record, preloaded) {
	const page = await browser.newPage();
	await page.setViewport({ width: record.w, height: record.h });
	await page.goto(`${origin}/robots.txt`); // any page of the site: the copy's font policy names this origin
	const fill = (html) => fillSlide(html, origin, record.w);
	const whole = await draw(page, fill(record.html));
	const slim = await page.evaluate(slimInPage);
	if (!slim.faces || slim.used.length !== slim.faces) throw new Error(`${mode}: the slide loaded ${slim.faces} faces and ${slim.used.length} were found in its styles`);
	// The rules were written out again after the app's own save had passed the style sanitizer (HARD RULE #22): hold them to it.
	if (sanitizeStyleText(slim.css) !== slim.css) throw new Error(`${mode}: the slim copy's styles do not pass the style sanitizer`);
	let html = slim.html;
	for (const { url, text } of slim.used) {
		const bytes = built(new URL(url).pathname);
		const twin = preloaded.find((p) => p.bytes.equals(bytes));
		const src = twin ? `${origin}${twin.href}` : `data:font/woff2;base64,${(await subsetFont(bytes, text + HINT_LETTERS, { targetFormat: 'woff2' })).toString('base64')}`;
		html = html.replaceAll(url, src);
	}
	const done = portableSlide({ ...record, html }, origin); // again: what ships is held to the same contract as what was saved
	const off = pixelsOff(whole, await draw(page, fill(done.html)));
	if (!withinSlack(off, record.w, record.h)) throw new Error(`${mode}: the slim copy is ${off} pixels off the slide the Studio saved`);
	const text = JSON.stringify(done);
	await page.close();
	console.log(`bake-studio-first-slide: ${mode}, ${(text.length / 1024).toFixed(1)}KB (saved as ${(record.html.length / 1024).toFixed(1)}KB), ${off} pixels off`);
	return text;
}

/** Write the slides under a name that changes with them, and put that name into the page. */
function publish(texts, out) {
	const { key, html } = nameSlides(STUDIO, texts);
	for (const f of fs.readdirSync(out)) if (f.endsWith('.slide.json')) fs.rmSync(path.join(out, f));
	for (const [i, mode] of MODES.entries()) fs.writeFileSync(path.join(out, `${mode}.${key}.slide.json`), texts[i]);
	fs.writeFileSync(path.join(DIST, 'studio/index.html'), html);
	console.log(`bake-studio-first-slide: ${path.relative(DOCS, out)}/*.${key}.slide.json`);
}

async function main() {
	// `dist/playground/v/<hash>/studio-newcomer/`, the folder bake-studio-newcomer.mjs wrote for this build's page.
	const hash = /\/playground\/v\/([0-9a-f]+)\/feybon-runtime\.js/.exec(STUDIO)?.[1];
	if (!hash) throw new Error('dist/studio/index.html names no runtime');
	const out = path.join(DIST, 'playground/v', hash, 'studio-newcomer');
	const preloaded = [...STUDIO.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map(([, href]) => ({ href, bytes: built(href) }));
	const executablePath = chromePath();
	if (!executablePath) throw new Error('no Chrome found: set CHROME_PATH or install Playwright Chromium');
	const server = serveDist(DIST, 0);
	if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
	const origin = `http://127.0.0.1:${server.address().port}`;
	const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	try {
		const records = await Promise.all(MODES.map(async (mode) => portableSlide(await savedRecord(browser, origin, mode), origin)));
		// Drawn one at a time: Chrome gives a tab behind another no animation frames.
		const texts = [];
		for (const [i, mode] of MODES.entries()) texts.push(await bake(browser, origin, mode, records[i], preloaded));
		publish(texts, out);
	} finally {
		await browser.close();
		server.close();
	}
}

main().catch((e) => {
	console.error(`bake-studio-first-slide FAILED: ${e?.stack || e}`);
	process.exit(1);
});
