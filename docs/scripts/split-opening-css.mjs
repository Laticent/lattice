#!/usr/bin/env node
// Post-build step: let the Studio's opening screen paint on the part of the stylesheet it uses.
//
// WHY. `/studio/` paints its shell, and the visitor's slide in it, before the app loads. That paint waited for the page's
// whole stylesheet (313 KB, 52 KB gzipped), most of it for app controls that do not exist yet. This writes the part the
// page's own HTML can use as a second file (lib/opening-css.mjs says how it is chosen), makes the paint wait for that one,
// and loads the whole sheet right behind it without blocking. The app still waits for the whole sheet (StudioIsland.tsx).
//
// NOTHING LOOKS DIFFERENT, AND THE BUILD PROVES IT. The built page is opened in Chrome with the app held back, and every
// element's computed style is read with the opening sheet alone and with both: at three widths, in both modes, in each
// posture, and for every palette. One difference fails the build and names the element, so a shell that starts to use a
// rule the opening sheet lacks cannot ship.
//
// Runs after hoist-stylesheets.mjs (the sheet's final place) and before csp.mjs (which hashes the script this adds).
// Decision: engineering/decisions/2026-12-27-studio-opening-stylesheet.md.
//
// Usage: node scripts/split-opening-css.mjs [--dist <dir>]

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';
import { distDir } from './lib/bake-harness.mjs';
import { chromePath } from './lib/chrome-path.mjs';
import { openingCss, SHEET_ID, splitSheet } from './lib/opening-css.mjs';
import { serveDist } from './lib/serve-dist.mjs';

const DIST = distDir();
const PAGE = path.join(DIST, 'studio/index.html');
const VIEWPORTS = [
	{ width: 390, height: 844 },
	{ width: 820, height: 1180 },
	{ width: 1440, height: 900 },
];
const POSTURES = ['read', 'write', 'craft'];

/** Runs in the page: the first differences between the opening sheet alone and both sheets, over `looks` of the root. */
function differences(sheetId, looks) {
	const root = document.documentElement;
	const link = document.getElementById(sheetId);
	// Without this a sheet that never switched on would be compared with itself, and pass.
	if (link?.media !== 'all' || !link.sheet?.cssRules.length) throw new Error('the whole sheet never applied');
	// The sheet's own switch, not the link's: turning a link back on loads its sheet again, later.
	const whole = link.sheet;
	const elements = [root, document.body, ...document.body.querySelectorAll('*')].filter((el) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName));
	// Listed once: every element has the same ones. A custom property draws nothing itself, and whatever reads it is compared.
	const properties = Array.from(getComputedStyle(root)).filter((p) => !p.startsWith('--'));
	const read = () => {
		// A transition is run to its end (one held at its start reads as the look before, whatever the sheets say), and one
		// ending can start another. An animation is held at its start: its value depends on when it is read.
		const running = () => document.getAnimations().filter((a) => a instanceof CSSTransition);
		for (let all = running(); all.length; all = running()) for (const a of all) a.finish();
		for (const a of document.getAnimations()) {
			a.pause();
			a.currentTime = 0;
		}
		return elements.map((el) =>
			['', '::before', '::after'].map((part) => {
				const style = getComputedStyle(el, part || null);
				return part && style.content === 'none' ? [] : properties.map((p) => style.getPropertyValue(p));
			}),
		);
	};
	const found = [];
	for (const look of looks) {
		for (const [name, value] of Object.entries(look)) root.setAttribute(name, value);
		whole.disabled = false;
		const both = read();
		whole.disabled = true;
		const alone = read();
		elements.forEach((el, i) => {
			['', '::before', '::after'].forEach((part, j) => {
				const [want, got] = [both[i][j], alone[i][j]];
				const at = properties.findIndex((_, k) => want[k] !== got[k]);
				if (at >= 0) found.push(`${JSON.stringify(look)} <${el.tagName.toLowerCase()} id="${el.id}" class="${el.getAttribute('class') ?? ''}">${part} ${properties[at]}: ${want[at]} with the whole sheet, ${got[at]} without`);
			});
		});
		if (found.length > 5) break;
	}
	whole.disabled = false;
	return { found, compared: elements.length * looks.length };
}

async function prove(palettes) {
	const executablePath = chromePath();
	if (!executablePath) throw new Error('no Chrome found: set CHROME_PATH or install Playwright Chromium');
	const server = serveDist(DIST, 0);
	if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
	const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	let compared = 0;
	try {
		for (const viewport of VIEWPORTS) {
			for (const posture of POSTURES) {
				const page = await browser.newPage();
				await page.setViewport(viewport);
				// The opening screen is what stands before the app: hold the app back.
				await page.setRequestInterception(true);
				page.on('request', (r) => (/\/StudioIsland\.[^/]*\.js$/.test(r.url()) ? r.abort() : r.continue()));
				await page.evaluateOnNewDocument((value) => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: value })), posture);
				await page.goto(`http://127.0.0.1:${server.address().port}/studio/`);
				if (!(await page.evaluate(() => window.__studioSheet?.then(() => true)))) throw new Error('the page has no __studioSheet: its script did not run');
				const everyPalette = viewport === VIEWPORTS.at(-1) && posture === POSTURES.at(-1);
				const looks = (everyPalette ? palettes : ['cuoio']).flatMap((palette) => ['light', 'dark'].map((mode) => ({ 'data-palette': palette, 'data-mode': mode })));
				const result = await page.evaluate(differences, SHEET_ID, looks);
				if (result.found.length) throw new Error(`the opening sheet is not enough at ${viewport.width}px, ${posture}:\n  ${result.found.slice(0, 6).join('\n  ')}`);
				compared += result.compared;
				await page.close();
			}
		}
	} finally {
		await browser.close();
		server.close();
	}
	return compared;
}

async function main() {
	const html = fs.readFileSync(PAGE, 'utf8');
	const sheets = [...new Set([...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="(\/_astro\/[^"]+)"/gi)].map(([, href]) => href))];
	const bytes = (href) => fs.statSync(path.join(DIST, href)).size;
	const [href] = sheets.sort((a, b) => bytes(b) - bytes(a));
	if (!href) throw new Error('dist/studio/index.html links no stylesheet');
	const css = fs.readFileSync(path.join(DIST, href), 'utf8');
	const opening = openingCss(css, html);
	const name = `/_astro/studio-opening.${createHash('sha256').update(opening).digest('base64url').slice(0, 8)}.css`;
	fs.writeFileSync(path.join(DIST, name), opening);
	fs.writeFileSync(PAGE, splitSheet(html, href, name));
	const palettes = [...new Set([...css.matchAll(/\[data-palette="?([\w-]+)"?\]/g)].map(([, p]) => p))];
	const compared = await prove(palettes);
	const kb = (text) => `${(gzipSync(text).length / 1024).toFixed(1)}KB`;
	console.log(`split-opening-css: the Studio paints on ${kb(opening)} of ${kb(css)} gzipped; ${compared} element styles compared across ${palettes.length} palettes, 0 differ`);
}

main().catch((e) => {
	console.error(`split-opening-css FAILED: ${e?.stack || e}`);
	process.exit(1);
});
