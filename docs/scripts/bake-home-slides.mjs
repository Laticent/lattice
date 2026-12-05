// THE HOME BAKE: every slide the home page shows in a frame (the venue demo's three, the close's three),
// drawn once at build time so the page needs no engine and no 1.4 MB stylesheet to show them
// (engineering/decisions/2026-12-05-home-bake.md; the page's half is src/components/landing/baked-slides.tsx).
//
// After `astro build`, this opens the built home page in headless Chrome with its slides forced live
// (`?slides=source`: the DeckPreview path a reader gets without the bake, with the slides' motion off, so
// each is kept finished, not mid build-in), waits for every frame the page marks `data-bake-id` to finish
// drawing (the runtime draws Mermaid; the engine fits the text; the overflow watcher marks what does not
// fit), and keeps each frame's document. Then:
//
//   1. ALARMS. Only the frame the page declares a demonstration (`data-alarm-demo`, the venue scene) may
//      paint an authoring alarm, and it must. Then the positive control: a 4px figure goes into every
//      frame and the watcher must mark each one, so "no alarm" never passes because nothing watched. The
//      kept documents carry `data-lattice-watched` (e2e/reader-alarms.spec.ts reads it).
//   2. PRUNE. The base sheet (`themes/lattice.css`, palette-free: it sets no color token) is cut to the
//      rules the documents use, by the export's own kernel (lib/export/player-prune.js:
//      `probeUsedSelectors` in the real DOM, then `prunePlayerCss`).
//   3. PALETTES. Each palette's `themes/<name>.css` is its tokens on `:root` plus an `@import` of the
//      palette it extends; the bake writes each with the chain inlined and `lattice` dropped, so the
//      page loads only the reader's palette, about 8 KB.
//   4. GATE. For every slide, in two palettes and both modes, the computed style of every element
//      with the live sheet must equal the one with the pruned sheet plus the palette block
//      (`probeGate`, the export's gate). Any difference fails the build: the bake never ships a
//      slide that looks different from the live one.
//
// Writes `playground/v/<hash>/home-bake/bake.json` and `home-bake/palettes/<name>.css` under the built
// site. Needs Chrome (scripts/lib/chrome-path.mjs). Run by `npm run build` and `build:e2e`.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { chromePath } from './lib/chrome-path.mjs';
import { serveDist } from './lib/serve-dist.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.CLOSE_BAKE_DIST || path.join(HERE, '..', 'dist'));
const PORT = Number(process.env.CLOSE_BAKE_PORT || 4391);
const { collectBaseSelectors, probeUsedSelectors, probeGate, prunePlayerCss, GATE_PROPS } = require('../../lib/export/player-prune.js');
const { composeCss, packTheme } = require('../../lib/engine/css.js');
const { sanitizeStyleText } = await import('../../lib/core/sanitize-style-text.mjs');

// The two palettes the gate checks besides the one the bake renders in: a light-first and a
// dark-first palette, so a rule that only a dark ground reads is exercised.
const GATE_PALETTES = ['cuoio', 'onyx'];

function fail(msg) {
	console.error(`✗ home bake: ${msg}`);
	process.exit(1);
}

/** The staged playground folder, `playground/v/<hash>/`, the one the home page loads. */
function playgroundDir() {
	const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
	// The URL sits in attribute values and in HTML-escaped island props, so it ends at a quote of either kind.
	const m = /(?:["']|&quot;)([^"'&\s]*\/playground\/v\/([0-9a-f]+)\/)lattice-runtime\.js/.exec(html);
	if (!m) fail('the home page names no playground runtime');
	return { urlBase: m[1], dir: path.join(DIST, 'playground', 'v', m[2]) };
}

/** A palette's own CSS with its `@import` chain inlined and the base sheet (`lattice`) left out. */
function paletteBlock(themes, name, seen = new Set()) {
	if (seen.has(name)) fail(`palette import cycle at ${name}`);
	seen.add(name);
	let text = fs.readFileSync(path.join(themes, `${name}.css`), 'utf8');
	text = text.replace(/\/\*[\s\S]*?\*\//g, '');
	return text
		.replace(/@import\s*(?:url\()?["']?([\w-]+)(?:\.css)?["']?\)?\s*;/g, (_, dep) => (dep === 'lattice' ? '' : paletteBlock(themes, dep, seen)))
		.trim();
}

/** The palettes the site offers: every staged `<name>.css` that is not a dark wrapper or a sheet. */
function palettes(themes) {
	return fs
		.readdirSync(themes)
		.filter((f) => f.endsWith('.css') && !f.endsWith('-dark.css') && !/^lattice|\.preview-|font-paths/.test(f))
		.map((f) => f.slice(0, -4));
}

/** The frames the home page marks for the bake (`data-bake-id` on each slide's host), every one required. */
const BAKE_IDS = ['venue-one', 'venue-split-0', 'venue-split-1', 'close-0', 'close-1', 'close-2'];

async function captureLive(browser, base) {
	const page = await browser.newPage();
	await page.setViewport({ width: 1440, height: 900 });
	// Reduced motion: the slides are kept as drawn, before the page's motion host touches them. The
	// baked page runs that same host over the baked document.
	await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
	// The live sheet reaches each frame as a `blob:` URL the page's CSP will not let us fetch back, and
	// reading it through CSSOM re-serializes it (lossy for some shorthands). So keep the text of every CSS
	// blob as the page makes it.
	await page.evaluateOnNewDocument(() => {
		const make = URL.createObjectURL;
		window.__bakeCss = new Map();
		URL.createObjectURL = (obj) => {
			const url = make.call(URL, obj);
			if (obj instanceof Blob && /css/.test(obj.type)) window.__bakeCss.set(url, obj.text());
			return url;
		};
		try {
			localStorage.setItem('lattice-docs-palette', 'cuoio');
			localStorage.setItem('lattice-docs-mode', 'light');
		} catch {}
	});
	await page.goto(`${base}/?slides=source`, { waitUntil: 'load', timeout: 120000 });
	// The demos mount as they come near the viewport, so walk the page down once.
	await page.evaluate(async () => {
		for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
			window.scrollTo(0, y);
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		}
	});
	// Drawn: the runtime is in, every hydrated figure has settled, and the overflow watcher has booted
	// (it stamps each slide with its marker level).
	await page.waitForFunction(
		(ids) =>
			ids.every((id) => {
				const d = document.querySelector(`[data-bake-id="${id}"] iframe.live`)?.contentDocument;
				return (
					d?.documentElement.getAttribute('data-lattice-runtime') === 'loaded' &&
					d.querySelector('section[data-lattice-overflow-marker]') &&
					![...d.querySelectorAll('[data-lattice-hydrate]')].some((h) => h.getAttribute('data-lattice-settle') !== 'rendered')
				);
			}),
		{ timeout: 120000, polling: 250 },
		BAKE_IDS,
	);
	// Fonts in, then the watcher's re-measure after them, and the fit settled.
	await page.evaluate((ids) => Promise.all(ids.map((id) => document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument.fonts.ready)), BAKE_IDS);
	await new Promise((r) => setTimeout(r, 1500));

	// 1. ALARMS. The painted-marker count of e2e/marker-chrome.ts `paintedMarkers`, read the same way.
	const alarms = await page.evaluate(
		(ids) =>
			ids.map((id) => {
				const host = document.querySelector(`[data-bake-id="${id}"]`);
				const d = host.querySelector('iframe.live').contentDocument;
				const rings = d.querySelectorAll('section.overflow, section.illegible, section.clip-marked, section.fit-marked').length;
				const culprits = d.querySelectorAll('.fit-culprit').length;
				const tabs = [...d.querySelectorAll('.overflow-tab, .illegible-tab, .fixme-tab')].filter((el) => (el.textContent || '').trim() !== '' && d.defaultView.getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0).length;
				return { id, demo: host.closest('[data-alarm-demo]')?.getAttribute('data-alarm-demo') ?? null, rings, tabs, culprits };
			}),
		BAKE_IDS,
	);
	for (const a of alarms) {
		if (a.demo) {
			if (!(a.rings > 0 && a.tabs > 0)) fail(`${a.id} is the declared ${a.demo} demonstration but paints no alarm (rings ${a.rings}, tabs ${a.tabs})`);
		} else if (a.rings + a.tabs + a.culprits > 0) fail(`${a.id} paints an authoring alarm to a reader (rings ${a.rings}, tabs ${a.tabs}, culprits ${a.culprits})`);
	}

	const frames = await page.evaluate(async (ids) => {
		const out = [];
		for (const id of ids) {
			const d = document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument;
			const link = d.getElementById('lattice-sheet');
			const sheet = link?.href ? await window.__bakeCss.get(link.href) : '';
			if (!sheet) throw new Error(`${id} has no recorded sheet`);
			const root = d.documentElement.cloneNode(true);
			for (const s of root.querySelectorAll('script')) s.remove();
			root.querySelector('#lattice-sheet')?.remove();
			out.push({ id, root, sheet });
		}
		// The positive control, AFTER the documents are kept: a figure far below the type floor in every
		// frame, which a running watcher marks `illegible`.
		for (const id of ids) {
			const d = document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument;
			d.querySelector('section[data-lattice-slide]').insertAdjacentHTML('beforeend', '<svg viewBox="0 0 900 60" width="900" height="60"><text x="0" y="40" font-size="4">tiny</text></svg>');
		}
		for (const f of out) f.root.setAttribute('data-lattice-watched', '');
		return out.map((f) => ({ id: f.id, sheet: f.sheet, html: f.root.outerHTML }));
	}, BAKE_IDS);
	await page
		.waitForFunction((ids) => ids.every((id) => document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument.querySelector('section.illegible')), { timeout: 30000, polling: 250 }, BAKE_IDS)
		.catch(() => fail('the overflow watcher did not mark the control figure in every frame: "no alarm" would prove nothing'));
	await page.close();
	return frames.map((f) => ({ id: f.id, doc: f.html, sheet: f.sheet }));
}

async function main() {
	const exe = chromePath();
	if (!exe) fail('no Chrome found: set CHROME_PATH or install Playwright Chromium');
	const { urlBase, dir } = playgroundDir();
	const themes = path.join(dir, 'themes');
	const server = serveDist(DIST, PORT);
	const browser = await puppeteer.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	try {
		const frames = await captureLive(browser, `http://127.0.0.1:${PORT}`);
		// The palette-free half of the live sheet: the engine's own composition (lib/engine/css.js
		// `composeCss`: the scaffold, the base sheet scoped to the slide, the geometry) of a theme that is
		// nothing but the base. Each palette's half is its block run through the same pack (`packTheme`).
		// The fonts are staged beside the themes (`themes/fonts/`) and the base sheet names them relative to
		// itself; the live host makes them absolute, and so does the bake (from the site root on the site;
		// from this server while the gate runs, so the gate measures with the real faces loaded).
		const composed = composeCss({ themeCss: '@import "lattice";', baseLatticeCss: fs.readFileSync(path.join(themes, 'lattice.css'), 'utf8') });
		const fontsAt = (prefix) => (css) => css.replace(/url\((["']?)fonts\//g, `url($1${prefix}${urlBase}themes/fonts/`);
		const baseCss = fontsAt(`http://127.0.0.1:${PORT}`)(composed);
		const selectors = collectBaseSelectors(baseCss, { legacyPseudoElements: true });
		// Which base selectors the three documents use, asked of the real DOM.
		const page = await browser.newPage();
		await page.goto(`http://127.0.0.1:${PORT}/404.html`).catch(() => {});
		const used = new Set();
		for (const f of frames) {
			await page.setContent(f.doc.replace('</head>', () => `<style id="lattice-sheet">${f.sheet.replace(/<\/style/gi, '<\\/style')}</style></head>`), { waitUntil: 'load' });
			const r = await page.evaluate(probeUsedSelectors, { selectors, states: [], reset: [] });
			for (const s of r.used) used.add(s);
		}
		const pruned = prunePlayerCss(baseCss, (s) => used.has(s), { legacyPseudoElements: true });
		if (!pruned.applied) fail('the prune did not apply (css-tree missing or the sheet did not parse)');
		const css = pruned.css;

		// THE GATE. Two checks per screen, each a computed-style comparison of every element and its
		// ::before/::after (the export's `probeGate`): (a) the base sheet plus the cuoio block draws exactly
		// what the live, engine-composed sheet drew, so a palette block is a faithful split of the live
		// theme; (b) for each gate palette and mode, the pruned sheet draws exactly what the full one does.
		// The font faces sit in their own block, as the export's gate keeps them (`fontBlockId`): swapping a
		// sheet that declares them re-creates every face, and the first snapshot after the swap would catch
		// the text in a fallback font while the real one reloads.
		const FACE_RE = /@font-face\s*\{[^}]*\}/g;
		const faces = (c) => (c.match(FACE_RE) || []).join('');
		const noFaces = (c) => c.replace(FACE_RE, '');
		const esc = (c) => c.replace(/<\/style/gi, '<\\/style');
		const withSheet = (doc, sheet, mode) => doc.replace('</head>', () => `<style id="bk-fonts">${esc(faces(sheet))}</style><style id="lattice-sheet">${esc(noFaces(sheet))}</style><style id="bk-mode">:root{color-scheme:${mode}}</style></head>`);
		const gate = async (doc, full, candidate, mode) => {
			await page.setContent(withSheet(doc, full, mode), { waitUntil: 'load' });
			await page.evaluate(() => document.fonts.ready);
			return page.evaluate(probeGate, { prunedCss: noFaces(candidate), props: GATE_PROPS, skip: ['bk-mode', 'lattice-frame'], root: 'html', states: [[]], reset: [], fontBlockId: 'bk-fonts', freezeMotion: true });
		};
		// On a failure, name the first differences, so the cause is a read, not a hunt.
		const explain = async (doc, full, candidate, mode) => {
			await page.setContent(withSheet(doc, full, mode), { waitUntil: 'load' });
			const diff = await page.evaluate(
				(candidate, props) => {
					const snap = () => [...document.querySelectorAll('html *')].flatMap((el) => [null, '::before', '::after'].map((ps) => { const cs = getComputedStyle(el, ps); return { el, ps, v: props.map((p) => cs.getPropertyValue(p)) }; }));
					const a = snap();
					document.getElementById('lattice-sheet').textContent = candidate.replace(/@font-face\s*\{[^}]*\}/g, '');
					const b = snap();
					const out = [];
					for (let i = 0; i < a.length && out.length < 12; i++) for (let j = 0; j < props.length && out.length < 12; j++) if (a[i].v[j] !== b[i].v[j]) out.push(`${a[i].el.tagName.toLowerCase()}.${String(a[i].el.className?.baseVal ?? a[i].el.className).slice(0, 40)}${a[i].ps || ''} ${props[j]}: ${a[i].v[j].slice(0, 80)} → ${b[i].v[j].slice(0, 80)}`);
					return out;
				},
				candidate,
				GATE_PROPS,
			);
			console.error(diff.join('\n'));
		};
		const blocks = new Map(palettes(themes).map((p) => [p, packTheme(paletteBlock(themes, p))]));
		for (const f of frames) {
			if (!(await gate(f.doc, f.sheet, baseCss + blocks.get('cuoio'), 'light'))) {
				await explain(f.doc, f.sheet, baseCss + blocks.get('cuoio'), 'light');
				fail(`${f.id}: the base sheet plus the cuoio block does not draw what the live sheet drew`);
			}
			for (const p of GATE_PALETTES) {
				for (const mode of ['light', 'dark']) {
					if (!(await gate(f.doc, baseCss + blocks.get(p), css + blocks.get(p), mode))) {
						await explain(f.doc, baseCss + blocks.get(p), css + blocks.get(p), mode);
						fail(`${f.id}: the pruned sheet draws differently in ${p} ${mode}`);
					}
				}
			}
		}

		// On the site the fonts load from the site root.
		const absCss = css.replaceAll(`http://127.0.0.1:${PORT}${urlBase}`, urlBase);
		const out = path.join(dir, 'home-bake');
		fs.rmSync(out, { recursive: true, force: true });
		fs.mkdirSync(path.join(out, 'palettes'), { recursive: true });
		for (const [p, block] of blocks) fs.writeFileSync(path.join(out, 'palettes', `${p}.css`), sanitizeStyleText(block));
		const bake = { v: 2, css: sanitizeStyleText(absCss), slides: Object.fromEntries(frames.map((f) => [f.id, f.doc.replaceAll(`http://127.0.0.1:${PORT}`, '')])), palettes: [...blocks.keys()] };
		const json = JSON.stringify(bake);
		if (json.includes('127.0.0.1')) {
			const at = json.indexOf('127.0.0.1');
			fail(`the bake names the local server; it would break on the site: …${json.slice(at - 120, at + 80)}…`);
		}
		fs.writeFileSync(path.join(out, 'bake.json'), json);
		const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
		console.log(`home bake: base sheet ${kb(baseCss.length)} → ${kb(css.length)} (${pruned.keptRules}/${pruned.totalRules} rules); bake.json ${kb(json.length)}; palette blocks ${kb(Math.max(...[...blocks.values()].map((b) => b.length)))} at most; gate passed for ${frames.length} slides × ${GATE_PALETTES.join(', ')} × light, dark`);
	} finally {
		await browser.close();
		server.close();
	}
}

await main();
