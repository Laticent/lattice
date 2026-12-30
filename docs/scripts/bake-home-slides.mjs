// THE HOME BAKE: every slide the home page shows in a frame (the venue demo's three, the Thursday scene's
// one slide in three layouts, the close's three), drawn once at build time so the page needs no engine and no 1.4 MB stylesheet to show them
// (engineering/decisions/2026-12-05-home-bake.md; the page's half is src/components/landing/baked-slides.tsx).
//
// After `astro build`, this opens the built home page in headless Chrome with its slides forced live
// (`?slides=source`: the DeckPreview path a reader gets without the bake, with the slides' motion off, so
// each is kept finished, not mid build-in), once per palette and mode in CAPTURES. It waits for every
// frame the page marks `data-bake-id` to finish drawing (the runtime draws Mermaid; the engine fits the
// text; the overflow watcher marks what does not fit), and keeps each frame's document. Then:
//
//   1. ALARMS. Only the frame the page declares a demonstration (`data-alarm-demo`, the venue scene) may
//      paint an authoring alarm, and it must. Then the positive control: a 4px figure goes into every
//      frame and the watcher must mark each one, so "no alarm" never passes because nothing watched. The
//      kept documents carry `data-feybon-watched` (e2e/reader-alarms.spec.ts reads it).
//   2. TOKENS. Mermaid writes the palette into its drawing as literal colors, so a kept diagram would
//      keep the capture's palette. Every color that differs between the captures is written back as the
//      token that matches it in all of them (`var(--t)`, or a `color-mix` for a see-through one). A color
//      no token explains fails the build; a tie that matters is broken by one more capture.
//   3. PRUNE. The base sheet (`palettes/feybon.css`, palette-free: it sets no color token) is cut to the
//      rules the documents use, by the export's own kernel (lib/export/player-prune.js:
//      `probeUsedSelectors` in the real DOM, then `prunePlayerCss`).
//   4. PALETTES. Each palette's `palettes/<name>.css` is its tokens on `:root` plus an `@import` of the
//      palette it extends; the bake writes each with the chain inlined and `feybon` dropped, so the
//      page loads only the reader's palette, about 8 KB.
//   5. GATE. The computed style of every element must match the full sheet's exactly (`probeGate`, the
//      export's gate), and every kept slide, drawn as the page draws it, must match the live capture in every
//      palette and mode captured to within 0.01% of its pixels (92 of a 1280x720 slide; scripts/lib/
//      pixel-slack.mjs): text antialiasing differs by machine, and a real drift moves thousands. A style
//      difference, a different size or more pixels off than that fails the build.
//   6. SHARE. Every document carries the same hidden block of texture definitions, about 41 KB that a
//      palette block points into. The bake keeps one copy and a marker in each slide, and the page puts
//      it back (src/components/landing/bake-defs.mjs). The build fails unless the document the page
//      rebuilds is the one the gate passed, byte for byte, and unless nothing in the file runs: no
//      script, no event handler, and no stylesheet the sanitizer would change (scripts/lib/bake-inert.mjs).
//   7. CEILING. The page loads `bake.json` whole before its first baked slide shows, and no route budget
//      counts it (check-route-budget.mjs measures a route's HTML and script). So it has a ceiling of its
//      own (scripts/lib/bake-ceiling.mjs), gzipped the way the route budget gzips. Over it, the build fails.
//
// Writes `playground/v/<hash>/home-bake/bake.json` and `home-bake/palettes/<name>.css` under the built
// site. Needs Chrome (scripts/lib/chrome-path.mjs). Run by `npm run build` and `build:e2e`.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { hoistDefs, restoreDefs } from '../src/components/landing/bake-defs.mjs';
import { BAKE_GZ_CEILING, gzBytes, overCeiling } from './lib/bake-ceiling.mjs';
import { notInert, readMarkup } from './lib/bake-inert.mjs';
import { chromePath } from './lib/chrome-path.mjs';
import { allowedPixels, pixelsOff, withinSlack } from './lib/pixel-slack.mjs';
import { serveDist } from './lib/serve-dist.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.CLOSE_BAKE_DIST || path.join(HERE, '..', 'dist'));
const PORT = Number(process.env.CLOSE_BAKE_PORT || 4391);
const { collectBaseSelectors, probeUsedSelectors, probeGate, prunePlayerCss, GATE_PROPS } = require('../../lib/export/player-prune.js');
const { composeCss, packTheme } = require('../../lib/engine/css.js');
const { diagramThemeTokens } = require('../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
const { PNG } = require('pngjs');
const { sanitizeStyleText } = await import('../../lib/core/sanitize-style-text.mjs');

// The palettes and modes the bake draws live. The first is the one the kept documents come from. A
// light-first, a dark-first and a cool palette, in both modes: enough to tell most tokens apart, and each
// capture is also a live reference for the pixel gate.
const CAPTURES = [
	['cuoio', 'light'],
	['cuoio', 'dark'],
	['onyx', 'light'],
	['onyx', 'dark'],
	['indaco', 'light'],
	['indaco', 'dark'],
];
// At most this many more captures to break token ties, before the bake gives up and names them.
const MAX_TIEBREAKS = 4;

const BAKE_IDS = ['venue-one', 'venue-split-0', 'venue-split-1', 'design-waterfall', 'design-bars', 'design-table', 'close-0', 'close-1', 'close-2'];

function fail(msg) {
	console.error(`✗ home bake: ${msg}`);
	process.exit(1);
}

/** The staged playground folder, `playground/v/<hash>/`, the one the home page loads. */
function playgroundDir() {
	const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
	// The URL sits in attribute values and in HTML-escaped island props, so it ends at a quote of either kind.
	const m = /(?:["']|&quot;)([^"'&\s]*\/playground\/v\/([0-9a-f]+)\/)feybon-runtime\.js/.exec(html);
	if (!m) fail('the home page names no playground runtime');
	return { urlBase: m[1], dir: path.join(DIST, 'playground', 'v', m[2]) };
}

/** A palette's own CSS with its `@import` chain inlined and the base sheet (`feybon`) left out. */
function paletteBlock(themes, name, seen = new Set()) {
	if (seen.has(name)) fail(`palette import cycle at ${name}`);
	seen.add(name);
	let text = fs.readFileSync(path.join(themes, `${name}.css`), 'utf8');
	text = text.replace(/\/\*[\s\S]*?\*\//g, '');
	return text
		.replace(/@import\s*(?:url\()?["']?([\w-]+)(?:\.css)?["']?\)?\s*;/g, (_, dep) => (dep === 'feybon' ? '' : paletteBlock(themes, dep, seen)))
		.trim();
}

/** The palettes the site offers: every staged `<name>.css` that is not a dark wrapper or a sheet. */
function palettes(themes) {
	return fs
		.readdirSync(themes)
		.filter((f) => f.endsWith('.css') && !f.endsWith('-dark.css') && !/^feybon|\.preview-|font-paths/.test(f))
		.map((f) => f.slice(0, -4));
}

/** Chrome's resident memory and live renderers, for a failure quote: whether the machine was short of memory when a load died. */
function chromeMemory(browser) {
	try {
		const exe = browser.process()?.spawnfile;
		if (!exe) return 'not read';
		let mb = 0;
		let renderers = 0;
		for (const line of execFileSync('ps', ['-eo', 'rss=,args='], { encoding: 'utf8' }).split('\n')) {
			if (!line.includes(exe)) continue;
			mb += Number.parseInt(line, 10) / 1024 || 0;
			if (line.includes('--type=renderer')) renderers++;
		}
		return `${Math.round(mb)} MB in all, ${renderers} renderer${renderers === 1 ? '' : 's'}`;
	} catch {
		return 'not read';
	}
}

/** The home page's slides in one palette and mode, drawn live, alarm-checked and kept. */
async function captureLive(browser, base, palette, mode) {
	// Each capture in its own browser context: a first visit, as a reader's is. Sharing the default context kept every
	// closed capture's renderer alive (measured: 4 renderers and 1.36 GB of Chrome at capture 1, 10 and 3.27 GB by
	// capture 10; one context per capture holds 1 renderer and ~790 MB throughout), and handed captures 2 on to the
	// service worker capture 1 installed (PwaHead registers /sw.js on load), so they loaded the engine from its cache
	// while capture 1 fetched it. All five nightly aborts (Studio E2E, 2026-12-09 to 12-12) were captures 6 and on.
	const context = await browser.createBrowserContext();
	const page = await context.newPage();
	await page.setViewport({ width: 1440, height: 900 });
	// Reduced motion: the slides are kept as drawn, before the page's motion host touches them. The
	// baked page runs that same host over the baked document.
	await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
	// The runtime draws a diagram in Mermaid's own colors when the slide's tokens are not there in time,
	// and says so. That drawing is not the slide, so the bake stops on it.
	let fallback = '';
	// What went wrong on the page, quoted when a wait runs out: a script that threw, a chunk that did not load.
	const trouble = [];
	page.on('pageerror', (e) => trouble.push(`error: ${String(e?.message ?? e).split('\n')[0]}`));
	// Each failed request says what asked for it and from where: an aborted `prefetch` hint is not the module the engine
	// imports, and a request from a frame dies with that frame. Two Studio E2E nightly runs (48372987235, 48959480105) logged
	// only "net::ERR_ABORTED", with no way to tell those apart.
	page.on('requestfailed', (r) => {
		const f = r.frame();
		const from = !f ? 'no frame' : f === page.mainFrame() ? 'page' : `frame ${f.url().replace(base, '').slice(0, 40) || 'about:blank'}`;
		trouble.push(`failed: ${r.url().replace(base, '')} (${r.failure()?.errorText ?? 'no reason'}; ${r.resourceType()} from ${from})`);
	});
	// A page that navigates drops every request in flight as ERR_ABORTED, and a renderer that dies drops all of them.
	page.on('framenavigated', (f) => {
		if (f === page.mainFrame() && !f.url().startsWith(`${base}/?slides=source`)) trouble.push(`the page navigated to ${f.url().replace(base, '')}`);
	});
	// A crashed renderer answers no wait and no evaluate, so a later step would throw a bare protocol error: stop here instead.
	page.on('error', (e) => {
		trouble.push(`the page crashed: ${String(e?.message ?? e).split('\n')[0]}`);
		fail(`${palette} ${mode}: the page's renderer crashed${why()}`);
	});
	// An HTTP error is a finished response, so `requestfailed` does not always name it, and Chrome reports a module that got
	// one as `net::ERR_ABORTED`. Name its status, which serveDist sets apart: 404 for a missing file, 500 for a failed read.
	page.on('response', (r) => {
		if (r.status() >= 400) trouble.push(`HTTP ${r.status()}${r.headers()['x-serve-dist-error'] ? ` ${r.headers()['x-serve-dist-error']}` : ''}: ${r.url().replace(base, '')}`);
	});
	// The first lines are the cause and the rest its echoes, so the quote keeps the first and counts the others.
	// Whether the site's service worker controlled the page at its last check, read by the waits below. It is the one
	// part of a load that differs between a reader's first visit and a later one.
	let sw = 'not read';
	const swRead = () =>
		page
			.evaluate(() => (navigator.serviceWorker?.controller ? 'controlled the page' : 'not in control'))
			.then((v) => {
				sw = v;
			})
			.catch(() => {});
	const why = () => {
		const all = [...new Set(trouble)];
		const list = all.length ? `\n  on the page:\n    ${all.slice(0, 12).join('\n    ')}${all.length > 12 ? `\n    … and ${all.length - 12} more` : ''}` : '';
		return `${list}\n  the service worker: ${sw}; Chrome: ${chromeMemory(browser)}`;
	};
	page.on('console', (msg) => {
		if (/theme CSS vars not resolved/.test(msg.text())) fallback = msg.text();
		// The preview's card says "the slide engine did not load"; the error behind it goes only to the console.
		// Puppeteer prints an Error argument as `JSHandle@error`, so read each argument's message from the page.
		else if (/^\[preview\]/.test(msg.text()))
			Promise.all(msg.args().map((a) => a.evaluate((v) => (v instanceof Error ? `${v.name}: ${v.message}` : String(v))).catch(() => '?')))
				.then((parts) => trouble.push(`console: ${parts.join(' ').split('\n')[0].slice(0, 240)}`))
				.catch(() => {});
	});
	// The live sheet reaches each frame as a `blob:` URL the page's CSP will not let us fetch back, and
	// reading it through CSSOM re-serializes it (lossy for some shorthands). So keep the text of every CSS
	// blob as the page makes it.
	await page.evaluateOnNewDocument(
		(palette, mode) => {
			const make = URL.createObjectURL;
			window.__bakeCss = new Map();
			URL.createObjectURL = (obj) => {
				const url = make.call(URL, obj);
				if (obj instanceof Blob && /css/.test(obj.type)) window.__bakeCss.set(url, obj.text());
				return url;
			};
			try {
				localStorage.setItem('feybon-docs-palette', palette);
				localStorage.setItem('feybon-docs-mode', mode);
			} catch {}
		},
		palette,
		mode,
	);
	await page.goto(`${base}/?slides=source`, { waitUntil: 'load', timeout: 120000 });
	// The demos mount as they come near the viewport, and only once their island has hydrated: a scroll
	// that runs ahead of the hydration passes them by (measured, under load). So wait for the islands,
	// then bring each demo still loading into view until every slide host the bake keeps is there.
	// A wait that runs out says what happened on the page, like the two below: a crashed renderer never hydrates, and a bare
	// TimeoutError here used to hide the crash line.
	await page
		.waitForFunction(() => [...document.querySelectorAll('astro-island[component-url*="LiveDemos"]')].every((el) => !el.hasAttribute('ssr')), { timeout: 60000, polling: 100 })
		.catch(() => fail(`${palette} ${mode}: the demo islands never hydrated${why()}`));
	const hostsBy = Date.now() + 60000;
	for (;;) {
		await swRead();
		const missing = await page.evaluate(async (ids) => {
			for (const el of document.querySelectorAll('[aria-busy="true"]')) {
				el.scrollIntoView({ block: 'center' });
				await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
			}
			return ids.filter((id) => !document.querySelector(`[data-bake-id="${id}"]`));
		}, BAKE_IDS);
		if (!missing.length) break;
		if (Date.now() > hostsBy) {
			// Where the page stood: what still says it is loading, and how far it scrolled.
			const at = await page.evaluate(() => ({
				busy: [...document.querySelectorAll('[aria-busy="true"]')].map((el) => el.textContent.trim() || el.tagName.toLowerCase()),
				y: Math.round(scrollY),
				h: document.documentElement.scrollHeight,
			}));
			fail(`${palette} ${mode}: these slides never mounted on the page: ${missing.join(', ')}\n  still loading: ${at.busy.join('; ') || 'nothing'}; scrolled to ${at.y} of ${at.h}px${why()}`);
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	// Drawn: the runtime is in, every hydrated figure has settled, and the overflow watcher has booted
	// (it stamps each slide with its marker level).
	// On a timeout, say which slides never finished and where each one stopped.
	const pending = (ids) =>
		ids.flatMap((id) => {
			const host = document.querySelector(`[data-bake-id="${id}"]`);
			const d = host?.querySelector('iframe.live')?.contentDocument;
			if (!host) return [`${id}: not on the page`];
			// The preview's failure card says why it gave up. The card clears itself if the frame draws later, so it
			// does not end the wait; it names the reason if the wait runs out. A close screen still blank is waiting
			// its turn (CloseScreens draws one at a time on the live path), not drawing.
			const card = host.querySelector('.nacre-failed__text')?.textContent?.trim();
			if (!d?.documentElement) return [`${id}: no live frame yet${card ? ` (the preview shows "${card}")` : host.querySelector('[data-slide-frame]') ? '' : ' (its preview has not started)'}`];
			if (d.documentElement.getAttribute('data-feybon-runtime') !== 'loaded') return [`${id}: runtime ${d.documentElement.getAttribute('data-feybon-runtime') ?? 'not started'}`];
			if (!d.querySelector('section[data-feybon-overflow-marker]')) return [`${id}: the overflow watcher has not marked the slide`];
			const open = [...d.querySelectorAll('[data-feybon-hydrate]')].filter((h) => h.getAttribute('data-feybon-settle') !== 'rendered');
			return open.length ? [`${id}: ${open.map((h) => `${h.getAttribute('data-feybon-hydrate')} ${h.getAttribute('data-feybon-settle') ?? 'unsettled'}`).join(', ')}`] : [];
		});
	const deadline = Date.now() + 120000;
	for (let left = await page.evaluate(pending, BAKE_IDS); left.length; left = await page.evaluate(pending, BAKE_IDS)) {
		await swRead();
		if (Date.now() > deadline) fail(`${palette} ${mode}: these slides never finished drawing:\n  ${left.join('\n  ')}${why()}`);
		await new Promise((r) => setTimeout(r, 250));
	}
	// The page marks exactly the slides the bake keeps: one it marks and the bake skips would fall back to
	// the engine without a word, and one the bake keeps that the page dropped is dead weight.
	const marked = await page.evaluate(() => [...document.querySelectorAll('[data-bake-id]')].map((el) => el.getAttribute('data-bake-id')));
	if ([...marked].sort().join() !== [...BAKE_IDS].sort().join()) fail(`the page marks ${marked.join(', ') || 'no slide'} for the bake, but BAKE_IDS is ${BAKE_IDS.join(', ')}`);
	// Fonts in, then the watcher's re-measure after them, and the fit settled.
	await page.evaluate((ids) => Promise.all(ids.map((id) => document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument.fonts.ready)), BAKE_IDS);
	await new Promise((r) => setTimeout(r, 1500));
	if (fallback) fail(`${palette} ${mode}: a diagram was drawn before its palette loaded ("${fallback}"); the machine was too loaded to draw it in time`);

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
			if (!(a.rings > 0 && a.tabs > 0)) fail(`${a.id} (${palette} ${mode}) is the declared ${a.demo} demonstration but paints no alarm (rings ${a.rings}, tabs ${a.tabs})`);
		} else if (a.rings + a.tabs + a.culprits > 0) fail(`${a.id} (${palette} ${mode}) paints an authoring alarm to a reader (rings ${a.rings}, tabs ${a.tabs}, culprits ${a.culprits})`);
	}

	const frames = await page.evaluate(async (ids) => {
		const out = [];
		for (const id of ids) {
			const d = document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument;
			const link = d.getElementById('feybon-sheet');
			const linked = link?.href ? await window.__bakeCss.get(link.href) : '';
			if (!linked) throw new Error(`${id} has no recorded sheet`);
			// A dark palette's mode rule rides beside the shared sheet, right after it (single-slide-render.ts
			// `splitModeRule`). Appended here it keeps that place in the cascade, and the kept document drops the element.
			const sheet = linked + (d.getElementById('feybon-sheet-mode')?.textContent ?? '');
			const root = d.documentElement.cloneNode(true);
			// The kept document runs nothing, so it keeps no script and no fetch hint for one. The frame
			// builder preloads a diagram library unless the page's draw host already offers its kind, and that
			// host boots on its own clock: one capture carried the hint and another did not (#3817).
			for (const s of root.querySelectorAll('script, link[rel="preload"], link[rel="modulepreload"]')) s.remove();
			root.querySelector('#feybon-sheet')?.remove();
			root.querySelector('#feybon-sheet-mode')?.remove();
			out.push({ id, root, sheet });
		}
		// The positive control, AFTER the documents are kept: a figure far below the type floor in every
		// frame, which a running watcher marks `illegible`.
		for (const id of ids) {
			const d = document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument;
			d.querySelector('section[data-feybon-slide]').insertAdjacentHTML('beforeend', '<svg viewBox="0 0 900 60" width="900" height="60"><text x="0" y="40" font-size="4">tiny</text></svg>');
		}
		for (const f of out) f.root.setAttribute('data-feybon-watched', '');
		return out.map((f) => ({ id: f.id, sheet: f.sheet, html: f.root.outerHTML }));
	}, BAKE_IDS);
	await page
		.waitForFunction((ids) => ids.every((id) => document.querySelector(`[data-bake-id="${id}"] iframe.live`).contentDocument.querySelector('section.illegible')), { timeout: 30000, polling: 250 }, BAKE_IDS)
		.catch(() => fail(`${palette} ${mode}: the overflow watcher did not mark the control figure in every frame: "no alarm" would prove nothing`));
	await context.close();
	return { palette, mode, frames: frames.map((f) => ({ id: f.id, doc: f.html, sheet: f.sheet })) };
}

// ── 2. TOKENS ──────────────────────────────────────────────────────────────────────────────────────

/** A color as written in a drawing: hex, rgb(a), hsl(a), the forms Mermaid writes. */
const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

/** `[r, g, b, a]` (0–255, alpha 0–1) for a color in any form COLOR_RE matches or Chrome computes. */
function parseColor(text) {
	const t = text.trim();
	const nums = (s) => s.split(/[\s,/]+/).filter(Boolean).map(parseFloat);
	let m = /^#([0-9a-f]+)$/i.exec(t);
	if (m) {
		const h = m[1].length <= 4 ? [...m[1]].map((c) => c + c).join('') : m[1];
		const n = (i) => parseInt(h.slice(i, i + 2), 16);
		return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
	}
	m = /^rgba?\(([^)]*)\)$/i.exec(t);
	if (m) {
		const p = nums(m[1]);
		return [p[0], p[1], p[2], p[3] ?? 1];
	}
	m = /^hsla?\(([^)]*)\)$/i.exec(t);
	if (m) {
		const p = nums(m[1]);
		const [h, s, l] = [p[0] / 360, p[1] / 100, p[2] / 100];
		const f = (n) => {
			const k = (n + h * 12) % 12;
			return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
		};
		return [f(0), f(8), f(4), p[3] ?? 1];
	}
	m = /^color\(srgb ([^)]*)\)$/i.exec(t);
	if (m) {
		const p = nums(m[1]);
		return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1];
	}
	return null;
}
const sameRgb = (a, b) => !!a && !!b && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1 && Math.abs(a[2] - b[2]) <= 1;

/**
 * In the page: each named token as the slide resolves it (`color: var(--t)` on a probe); none if not a
 * color. With `theme`, first writes it into the document's `bk-pal` and `bk-mode` blocks.
 */
function readTokens(names, theme) {
	if (theme) {
		document.getElementById('bk-pal').textContent = theme.palette;
		document.getElementById('bk-mode').textContent = `:root{color-scheme:${theme.mode}}`;
	}
	const sec = document.querySelector('section[data-feybon-slide]');
	// A token that is not a color is invalid at computed-value time, so the probe inherits; its wrapper
	// carries a color no token has.
	const wrap = document.createElement('span');
	wrap.style.cssText = 'position:absolute;visibility:hidden;color:rgb(1, 2, 3)';
	const probe = document.createElement('span');
	wrap.appendChild(probe);
	sec.appendChild(wrap);
	const out = {};
	for (const n of names) {
		probe.style.color = `var(${n})`;
		const c = getComputedStyle(probe).color;
		if (c !== 'rgb(1, 2, 3)') out[n] = c;
	}
	wrap.remove();
	return out;
}

/**
 * What changes with the palette and mode in a kept document besides its drawn colors: the order the
 * runtime set the root element's attributes in (it races), the frame's CSP nonce, the page's palette and mode attributes, the mode rule, the theme name Marp stamps on each slide
 * (`--theme`, a label nothing draws), and Mermaid's per-render ids. None of
 * them holds a color, so the color slots of a normalized document line up with the raw one's.
 */
function normalize(doc) {
	let n = 0;
	const ids = new Map();
	return doc
		.replace(/^<html([^>]*)>/, (_, attrs) => `<html${(attrs.match(/\s[^\s=]+(?:="[^"]*")?/g) || []).sort().join('')}>`)
		.replace(/ nonce="[^"]*"/g, '')
		.replace(/'nonce-[^']*'/g, '')
		.replace(/ data-(?:theme|palette|mode)="[^"]*"/g, '')
		.replace(/:root\{color-scheme:(?:light|dark)\}/g, '')
		.replace(/--theme: &quot;[\w-]+&quot;/g, '--theme:')
		.replace(/feybon-mmd-\d+/g, (id) => {
			if (!ids.has(id)) ids.set(id, `feybon-mmd-n${n++}`);
			return ids.get(id);
		});
}

/** Only a stylesheet or a `style` attribute can take `var()`; an SVG presentation attribute cannot. */
function takesVar(before) {
	if (before.lastIndexOf('<style') > before.lastIndexOf('</style')) return true;
	if (before.lastIndexOf('<') <= before.lastIndexOf('>')) return false;
	return /\bstyle\s*=\s*["'][^"']*$/.test(before);
}

/**
 * Each kept document (from the first capture) with every color that differs between the captures
 * written as the token that explains it. `tokensOf(capture, i)` resolves every token in a capture's
 * frame i; `siteTokens(i, names)` resolves the names in every palette and mode the site offers, from the
 * sheets alone; `captureMore(palette, mode)` draws one more capture; `prefer` orders equal candidates.
 */
async function tokenize(caps, { tokensOf, siteTokens, captureMore, prefer }) {
	const out = [];
	for (let i = 0; i < BAKE_IDS.length; i++) {
		const id = BAKE_IDS[i];
		const ref = caps[0].frames[i].doc;
		const colors = (c) => normalize(c.frames[i].doc).match(COLOR_RE) || [];
		const segsRef = normalize(ref).split(COLOR_RE);
		for (const c of caps.slice(1)) {
			const s = normalize(c.frames[i].doc).split(COLOR_RE);
			const k = s.length !== segsRef.length ? Math.min(s.length, segsRef.length) - 1 : s.findIndex((x, q) => x !== segsRef[q]);
			if (k === -1) continue;
			const a = segsRef[k] ?? '';
			const b = s[k] ?? '';
			let q = 0;
			while (q < a.length && a[q] === b[q]) q++;
			fail(`${id}: the ${c.palette} ${c.mode} capture differs from ${caps[0].palette} ${caps[0].mode} in more than its colors:\n  ${JSON.stringify(a.slice(Math.max(0, q - 80), q + 80))}\n  ${JSON.stringify(b.slice(Math.max(0, q - 80), q + 80))}`);
		}
		const colsRef = colors(caps[0]);
		const before = (k) => segsRef.slice(0, k + 1).join('');
		const vary = [];
		for (let k = 0; k < colsRef.length; k++) {
			if (caps.every((c) => colors(c)[k] === colsRef[k])) continue;
			if (!takesVar(before(k))) fail(`${id}: the color after ${JSON.stringify(before(k).slice(-80))} changes with the palette but sits where var() cannot reach`);
			vary.push({ k, alpha: parseColor(colsRef[k])?.[3] ?? 1, cands: null });
		}
		if (!vary.length) {
			out.push(ref);
			continue;
		}
		// Keep, for each varying color, the tokens that match it in one more capture.
		const narrow = async (c) => {
			const cols = colors(c);
			const toks = await tokensOf(c, i);
			for (const v of vary) {
				const want = parseColor(cols[v.k]);
				if (!want || Math.abs(want[3] - v.alpha) > 0.002) fail(`${id}: a color changes its opacity with the palette (${colsRef[v.k]} → ${cols[v.k]}), which no token explains`);
				v.cands = (v.cands ?? Object.keys(toks)).filter((n) => {
					const t = toks[n] && parseColor(toks[n]);
					return sameRgb(t, want) && (Math.abs(t[3] - want[3]) < 0.002 || t[3] === 1);
				});
				if (!v.cands.length) fail(`${id}: no token is ${colsRef[v.k]} in ${caps[0].palette} ${caps[0].mode} and ${cols[v.k]} in ${c.palette} ${c.mode} (after ${JSON.stringify(before(v.k).slice(-60))})`);
			}
		};
		for (const c of caps) await narrow(c);
		// A tie is harmless when the tied tokens agree in every palette and mode the site offers. One that
		// is not gets one more capture, in the palette and mode that splits the most ties.
		for (let round = 0; ; round++) {
			const names = [...new Set(vary.flatMap((v) => (v.cands.length > 1 ? v.cands : [])))];
			if (!names.length) break;
			let best = null;
			for (const row of await siteTokens(i, names)) {
				// By hue only: every candidate is drawn at the color's own opacity (an opaque token through color-mix).
				const rgb = (n) => (parseColor(row.values[n] ?? '') ?? []).slice(0, 3).map(Math.round).join();
				const splits = vary.filter((v) => v.cands.length > 1 && new Set(v.cands.map(rgb)).size > 1).length;
				if (splits && (!best || splits > best.splits)) best = { row, splits };
			}
			if (!best) break;
			if (round >= MAX_TIEBREAKS) fail(`${id}: ${best.splits} colors still match tokens that differ in ${best.row.palette} ${best.row.mode}, after ${MAX_TIEBREAKS} more captures`);
			console.log(`home bake: ${id}: one more capture, ${best.row.palette} ${best.row.mode}, to tell ${best.splits} tied colors apart`);
			const more = await captureMore(best.row.palette, best.row.mode);
			caps.push(more);
			await narrow(more);
		}
		const refTokens = await tokensOf(caps[0], i);
		const byK = new Map(vary.map((v) => [v.k, v]));
		const raw = ref.split(COLOR_RE);
		const rawCols = ref.match(COLOR_RE) || [];
		if (raw.length !== segsRef.length) fail(`${id}: normalizing moved a color`);
		let doc = raw[0];
		for (let k = 0; k < rawCols.length; k++) {
			const v = byK.get(k);
			let color = rawCols[k];
			if (v) {
				const name = [...v.cands].sort(prefer)[0];
				color = Math.abs(parseColor(refTokens[name])[3] - v.alpha) < 0.002 ? `var(${name})` : `color-mix(in srgb, var(${name}) ${+(v.alpha * 100).toFixed(2)}%, transparent)`;
			}
			doc += color + raw[k + 1];
		}
		out.push(doc);
		console.log(`home bake: ${id}: ${vary.length} palette colors written as tokens`);
	}
	return out;
}

// 6. SHARE: every slide's document carries the same block of texture definitions, so the bake keeps one
// copy and a marker in each slide; the page puts it back (src/components/landing/bake-defs.mjs).
// The documents the gates passed are the ones the page rebuilds, or nothing ships.
async function shareDefs(page, frames, origin) {
	const drawn = Object.fromEntries(frames.map((f) => [f.id, f.doc.replaceAll(origin, '')]));
	const shared = hoistDefs(drawn);
	for (const [id, doc] of Object.entries(drawn)) {
		if (restoreDefs(shared.slides[id], shared.defs) !== doc) fail(`${id}: the document the page rebuilds from the shared texture definitions is not the one the gates passed`);
	}
	// The page writes these documents into frames that run no script. Hold them to that too, whole, as the page
	// rebuilds them, and the shared block on its own (HARD RULE #22).
	for (const [name, markup] of [['the shared texture definitions', shared.defs], ...Object.entries(drawn)]) {
		const runs = notInert(name, await page.evaluate(readMarkup, markup), sanitizeStyleText);
		if (runs) fail(`${runs}; nothing in a baked frame may run`);
	}
	return shared;
}

// 7. CEILING: the bake as the file holds it. A bake over the ceiling, or one that names this script's own
// server, ships nothing.
function sealBake(bake) {
	const json = JSON.stringify(bake);
	const at = json.indexOf('127.0.0.1');
	if (at >= 0) fail(`the bake names the local server; it would break on the site: …${json.slice(at - 120, at + 80)}…`);
	const heavy = overCeiling(bake);
	if (heavy) fail(heavy);
	return json;
}

async function main() {
	const started = Date.now();
	const exe = chromePath();
	if (!exe) fail('no Chrome found: set CHROME_PATH or install Playwright Chromium');
	const { urlBase, dir } = playgroundDir();
	const themes = path.join(dir, 'palettes');
	const server = serveDist(DIST, PORT);
	const browser = await puppeteer.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	const origin = `http://127.0.0.1:${PORT}`;
	try {
		// One capture at a time: six at once loaded a busy machine enough that the runtime drew a diagram
		// before its palette was in (measured, one capture in six).
		const caps = [];
		for (const [p, m] of CAPTURES) caps.push(await captureLive(browser, origin, p, m));
		const captured = Date.now();

		// The palette-free half of the live sheet: the engine's own composition (lib/engine/css.js
		// `composeCss`: the scaffold, the base sheet scoped to the slide, the geometry) of a theme that is
		// nothing but the base. Each palette's half is its block run through the same pack (`packTheme`).
		// The fonts are staged beside the themes (`palettes/fonts/`) and the base sheet names them relative to
		// itself; the live host makes them absolute, and so does the bake (from the site root on the site;
		// from this server while the gates run, so they measure with the real faces loaded).
		const composed = composeCss({ themeCss: '@import "feybon";', baseFeybonCss: fs.readFileSync(path.join(themes, 'feybon.css'), 'utf8') });
		const fontsAt = (prefix) => (css) => css.replace(/url\((["']?)fonts\//g, `url($1${prefix}${urlBase}palettes/fonts/`);
		const baseCss = fontsAt(origin)(composed);
		const blocks = new Map(palettes(themes).map((p) => [p, packTheme(paletteBlock(themes, p))]));

		const page = await browser.newPage();
		await page.goto(`${origin}/404.html`).catch(() => {});
		await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
		const FACE_RE = /@font-face\s*\{[^}]*\}/g;
		const faces = (c) => (c.match(FACE_RE) || []).join('');
		const noFaces = (c) => c.replace(FACE_RE, '');
		const esc = (c) => c.replace(/<\/style/gi, '<\\/style');
		// A document with one sheet in it, as the gates load it: the faces in their own block (see the
		// gate), then the sheet, then the mode, as the page's `bk-mode` sets it.
		const withSheet = (doc, sheet, mode) => doc.replace('</head>', () => `<style id="bk-fonts">${esc(faces(sheet))}</style><style id="feybon-sheet">${esc(noFaces(sheet))}</style><style id="bk-mode">:root{color-scheme:${mode}}</style></head>`);
		const load = async (html) => {
			await page.setContent(html, { waitUntil: 'load' });
			await page.evaluate(() => document.fonts.ready);
		};

		// 2. TOKENS.
		const tokenNames = [...new Set(caps[0].frames.flatMap((f) => f.sheet.match(/--[\w-]+(?=\s*:)/g) || []))];
		const tokenCache = new Map();
		const tokensOf = async (c, i) => {
			const key = `${c.palette}/${c.mode}/${i}`;
			if (!tokenCache.has(key)) {
				await load(withSheet(c.frames[i].doc, c.frames[i].sheet, c.mode));
				tokenCache.set(key, await page.evaluate(readTokens, tokenNames));
			}
			return tokenCache.get(key);
		};
		// One load of the base sheet; each palette and mode is a swap of the two small blocks after it.
		const siteTokens = async (i, names) => {
			await load(withSheet(caps[0].frames[i].doc, baseCss, 'light').replace('<style id="bk-mode">', '<style id="bk-pal"></style><style id="bk-mode">'));
			const rows = [];
			for (const [p, block] of blocks) {
				for (const mode of ['light', 'dark']) {
					const values = await page.evaluate(readTokens, names, { palette: block, mode });
					rows.push({ palette: p, mode, values });
				}
			}
			return rows;
		};
		// Among tokens that agree everywhere, the one the diagram map reads, then the shortest name.
		const diagram = new Set(diagramThemeTokens().map((n) => `--${n}`));
		const prefer = (a, b) => (diagram.has(b) ? 1 : 0) - (diagram.has(a) ? 1 : 0) || a.length - b.length || (a < b ? -1 : 1);
		const captureMore = (p, m) => captureLive(browser, origin, p, m);
		const tokenized = await tokenize(caps, { tokensOf, siteTokens, captureMore, prefer });
		const tokensDone = Date.now();
		// Every stylesheet in a kept document goes through the sanitizer here (rule #22): the page writes
		// these documents into its frames as they are.
		const docs = tokenized.map((d) => d.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open, text, close) => open + esc(sanitizeStyleText(text)) + close));
		const frames = BAKE_IDS.map((id, i) => ({ id, doc: docs[i], sheet: caps[0].frames[i].sheet }));

		// 3. PRUNE. Which base selectors the documents use, asked of the real DOM.
		const selectors = collectBaseSelectors(baseCss, { legacyPseudoElements: true });
		const used = new Set();
		for (const f of frames) {
			await page.setContent(f.doc.replace('</head>', () => `<style id="feybon-sheet">${esc(f.sheet)}</style></head>`), { waitUntil: 'load' });
			const r = await page.evaluate(probeUsedSelectors, { selectors, states: [], reset: [] });
			for (const s of r.used) used.add(s);
		}
		const pruned = prunePlayerCss(baseCss, (s) => used.has(s), { legacyPseudoElements: true });
		if (!pruned.applied) fail('the prune did not apply (css-tree missing or the sheet did not parse)');
		const css = pruned.css;
		const prunedAt = Date.now();

		// 5. GATE. First computed style, which names the property that differs: (a) the base sheet plus the
		// cuoio block draws exactly what the live, engine-composed sheet drew, so a palette block is a
		// faithful split of the live theme; (b) in every captured palette and mode, the pruned sheet draws
		// exactly what the full one does. The font faces sit in their own block, as the export's gate keeps
		// them (`fontBlockId`): swapping a sheet that declares them re-creates every face, and the first
		// snapshot after the swap would catch the text in a fallback font while the real one reloads.
		const gate = async (doc, full, candidate, mode) => {
			await load(withSheet(doc, full, mode));
			return page.evaluate(probeGate, { prunedCss: noFaces(candidate), props: GATE_PROPS, skip: ['bk-mode', 'feybon-frame'], root: 'html', states: [[]], reset: [], fontBlockId: 'bk-fonts', freezeMotion: true });
		};
		// On a failure, name the first differences, so the cause is a read, not a hunt.
		const explain = async (doc, full, candidate, mode) => {
			await page.setContent(withSheet(doc, full, mode), { waitUntil: 'load' });
			const diff = await page.evaluate(
				(candidate, props) => {
					const snap = () => [...document.querySelectorAll('html *')].flatMap((el) => [null, '::before', '::after'].map((ps) => ({ el, ps, v: props.map((p) => getComputedStyle(el, ps).getPropertyValue(p)) })));
					const a = snap();
					document.getElementById('feybon-sheet').textContent = candidate.replace(/@font-face\s*\{[^}]*\}/g, '');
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
		const combos = caps.map((c) => [c.palette, c.mode]);
		for (const f of frames) {
			if (!(await gate(f.doc, f.sheet, baseCss + blocks.get('cuoio'), 'light'))) {
				await explain(f.doc, f.sheet, baseCss + blocks.get('cuoio'), 'light');
				fail(`${f.id}: the base sheet plus the cuoio block does not draw what the live sheet drew`);
			}
			for (const [p, mode] of combos) {
				if (!(await gate(f.doc, baseCss + blocks.get(p), css + blocks.get(p), mode))) {
					await explain(f.doc, baseCss + blocks.get(p), css + blocks.get(p), mode);
					fail(`${f.id}: the pruned sheet draws differently in ${p} ${mode}`);
				}
			}
		}
		const styleGated = Date.now();
		// Then pixels, which is the promise itself: each kept slide with the sheets the page loads, in each
		// captured palette and mode, against the live slide drawn in that palette and mode.
		await page.setViewport({ width: 1280, height: 720 });
		const shot = async (html) => {
			await load(html);
			return (await page.$('section[data-feybon-slide]')).screenshot({ type: 'png' });
		};
		// As the page writes a baked frame (baked-slides.tsx `themeStyles`), with the faces from this server.
		const asPage = (doc, palette, mode) => doc.replace('</head>', () => `<style id="bk-fonts">${esc(faces(css))}</style><style id="bk-base">${esc(sanitizeStyleText(noFaces(css)))}</style><style id="bk-pal">${esc(sanitizeStyleText(blocks.get(palette)))}</style><style id="bk-mode">:root{color-scheme:${mode}}</style></head>`);
		let shots = 0;
		// The pairs that matched within the slack but not exactly, printed so a creeping difference shows before it fails.
		const nearlyExact = [];
		let worstOff = 0;
		for (const c of caps) {
			for (let i = 0; i < frames.length; i++) {
				const live = await shot(withSheet(c.frames[i].doc, c.frames[i].sheet, c.mode));
				const baked = await shot(asPage(frames[i].doc, c.palette, c.mode));
				shots++;
				if (live.equals(baked)) continue;
				const a = PNG.sync.read(live);
				const b = PNG.sync.read(baked);
				const off = pixelsOff(a, b);
				if (off === 0) continue;
				if (withinSlack(off, a.width, a.height)) {
					nearlyExact.push(`${frames[i].id} ${c.palette} ${c.mode} ${off}`);
					worstOff = Math.max(worstOff, off);
					continue;
				}
				const where = fs.mkdtempSync(path.join(os.tmpdir(), 'home-bake-'));
				fs.writeFileSync(path.join(where, 'live.png'), live);
				fs.writeFileSync(path.join(where, 'baked.png'), baked);
				fail(`${frames[i].id} in ${c.palette} ${c.mode} does not look like the live slide (${off < 0 ? `${a.width}x${a.height} against ${b.width}x${b.height}` : `${off} pixels differ, more than the ${allowedPixels(a.width, a.height)} allowed`}); both are in ${where}`);
			}
		}

		// On the site the fonts load from the site root.
		const absCss = css.replaceAll(`${origin}${urlBase}`, urlBase);
		const out = path.join(dir, 'home-bake');
		fs.rmSync(out, { recursive: true, force: true });
		fs.mkdirSync(path.join(out, 'palettes'), { recursive: true });
		for (const [p, block] of blocks) fs.writeFileSync(path.join(out, 'palettes', `${p}.css`), sanitizeStyleText(block));
		const shared = await shareDefs(page, frames, origin);
		const bake = { v: 3, css: sanitizeStyleText(absCss), defs: shared.defs, slides: shared.slides, palettes: [...blocks.keys()] };
		const json = sealBake(bake);
		fs.writeFileSync(path.join(out, 'bake.json'), json);
		const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
		const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
		console.log(
			`home bake: base sheet ${kb(baseCss.length)} → ${kb(css.length)} (${pruned.keptRules}/${pruned.totalRules} rules); bake.json ${kb(json.length)} (${gzBytes(json)} B gzipped of ${BAKE_GZ_CEILING} allowed; texture definitions ${shared.defs ? `shared, one copy of ${kb(shared.defs.length)} for ${frames.length} slides` : 'NOT shared, a copy in each slide'}; nothing in it runs); palette blocks ${kb(Math.max(...[...blocks.values()].map((b) => b.length)))} at most; ${shots} slides match live in ${combos.map((c) => c.join(' ')).join(', ')} (${nearlyExact.length ? `${shots - nearlyExact.length} exactly, ${nearlyExact.length} within the pixel slack, at most ${worstOff} off: ${nearlyExact.join('; ')}` : 'every one exactly'}); ${sec(Date.now() - started)} (captures ${sec(captured - started)}, tokens ${sec(tokensDone - captured)}, prune ${sec(prunedAt - tokensDone)}, style gate ${sec(styleGated - prunedAt)}, pixel gate ${sec(Date.now() - styleGated)})`,
		);
	} finally {
		await browser.close();
		server.close();
	}
}

await main();
