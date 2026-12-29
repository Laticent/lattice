#!/usr/bin/env node
// Spike: how should the Guide address what it names? (engineering/decisions/2026-12-18-guide-addressing.md)
//
// Measures, on real rendered decks in Chromium at 1440x900, the cost and fidelity of the three ways to
// get a word's or a block's box:
//
//   1. RANGE   a DOM Range over a word's characters, then getClientRects() (no new nodes);
//   2. BLOCK   getBoundingClientRect() on an element the engine already renders (a declared container);
//   3. SPANS   every word wrapped in its own <span> (the "make each word an element" option).
//
// and today's cost: the Guide resolving one spoken sentence in the exported player (`beat`).
//
// For SPANS it also measures what the wrapping costs the page (DOM nodes, JS heap, layout time after a
// width change) and whether it changes what is painted (a pixel diff of the same slides before and after).
//
// Run from a built tree (npm run build):  node tools/spike-guide-addressing.mjs [--out=.scratch/spike-addressing]
// Every timing is the median of REPEATS runs; nothing here is a test, and nothing asserts.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { median } from './lib/median.mjs';

// FEYBON_CSS_TRIM=on: the spike measures the export a viewer gets, so it keeps the shipped, trimmed sheet; an
// inherited `off` would add the whole sheet's rules to every layout it times.
const SHIPPED = { ...process.env, FEYBON_CSS_TRIM: 'on' };

const ROOT = process.cwd();
const require = createRequire(path.join(ROOT, 'package.json'));
const { chromium } = require(path.join(ROOT, 'docs/node_modules/playwright'));
const { pngDiff } = require(path.join(ROOT, 'tools/lib/png-diff.js'));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const OUT = path.resolve(args.out || '.scratch/spike-addressing');
const REPEATS = 5;
const SAMPLE = 2000; // words and blocks sampled per deck
mkdirSync(OUT, { recursive: true });

const DECKS = [
	{ name: 'q3 board review (17 slides)', file: 'test/fixtures/q3-board-review.md' },
	{ name: 'baseline gallery (every layout)', file: 'test/integration/baseline-decks/gallery.md' },
	{ name: 'system design foundations (large)', file: 'examples/system-design-foundations.md' },
];


function render(deck) {
	const base = path.join(OUT, path.basename(deck.file, '.md'));
	execFileSync(process.execPath, [path.join(ROOT, 'feybon.js'), deck.file, `${base}.html`, '-q'], { stdio: 'pipe', cwd: ROOT, env: SHIPPED });
	return `${base}.html`;
}

/** Page-side helpers, installed once per page. */
const HELPERS = () => {
	const W = window;
	W.__spike = {
		texts() {
			const out = [];
			for (const sec of document.querySelectorAll('section')) {
				const w = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
				for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim() && n.parentElement && !n.parentElement.closest('script, style')) out.push(n);
			}
			return out;
		},
		words(texts) {
			const out = [];
			texts.forEach((n, i) => {
				for (const m of n.data.matchAll(/\S+/g)) out.push([i, m.index, m.index + m[0].length]);
			});
			return out;
		},
		sample(n, k) {
			let seed = 7;
			const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
			return Array.from({ length: Math.min(k, n) }, () => Math.floor(rnd() * n));
		},
		relayout() {
			const t0 = performance.now();
			document.body.style.width = document.body.style.width === '1300px' ? '1400px' : '1300px';
			void document.body.offsetHeight;
			for (const s of document.querySelectorAll('section')) void s.getBoundingClientRect();
			return performance.now() - t0;
		},
	};
};

async function metrics(cdp) {
	await cdp.send('HeapProfiler.collectGarbage');
	const { metrics: m } = await cdp.send('Performance.getMetrics');
	const get = (k) => m.find((x) => x.name === k)?.value ?? null;
	return { nodes: get('Nodes'), heapMB: (get('JSHeapUsedSize') ?? 0) / 1048576, layoutCount: get('LayoutCount') };
}

async function measureDeck(browser, deck) {
	const html = render(deck);
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Performance.enable');
	await page.goto(`file://${html}`, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	// The export lays its far slides out in steps (lib/export/offscreen-layout.js): time the page once that is done.
	await page.waitForFunction(() => !document.documentElement.hasAttribute('data-fey-opening'), undefined, { polling: 50 });
	await page.evaluate(HELPERS);
	const before = await metrics(cdp);
	const shape = await page.evaluate(() => {
		const t = window.__spike.texts();
		return { slides: document.querySelectorAll('section').length, textNodes: t.length, words: window.__spike.words(t).length };
	});
	const relayoutBefore = median(await page.evaluate((r) => Array.from({ length: r }, () => window.__spike.relayout()), REPEATS));

	// RANGE: a word's own characters, one Range each, measured and dropped.
	const range = await page.evaluate(
		({ k, r }) => {
			const t = window.__spike.texts();
			const w = window.__spike.words(t);
			const pick = window.__spike.sample(w.length, k).map((i) => w[i]);
			const runs = [];
			for (let rep = 0; rep < r; rep++) {
				const t0 = performance.now();
				for (const [ni, a, b] of pick) {
					const rg = document.createRange();
					rg.setStart(t[ni], a);
					rg.setEnd(t[ni], b);
					rg.getClientRects();
				}
				runs.push(((performance.now() - t0) * 1000) / pick.length);
			}
			return runs;
		},
		{ k: SAMPLE, r: REPEATS },
	);

	// BLOCK: a container the engine already renders.
	const block = await page.evaluate(
		({ k, r }) => {
			const els = [...document.querySelectorAll('section li, section p, section h1, section h2, section h3, section td, section th, section figure')];
			const pick = window.__spike.sample(els.length, k).map((i) => els[i]);
			const runs = [];
			for (let rep = 0; rep < r; rep++) {
				const t0 = performance.now();
				for (const e of pick) e.getBoundingClientRect();
				runs.push(((performance.now() - t0) * 1000) / pick.length);
			}
			return { blocks: els.length, runs };
		},
		{ k: SAMPLE, r: REPEATS },
	);

	// GLYPH BOXES: canvas measureText for an element's font, the tight-box fallback.
	const glyph = await page.evaluate(
		({ r }) => {
			const els = [...document.querySelectorAll('section p, section li, section h1, section h2')].slice(0, 400);
			const ctx = document.createElement('canvas').getContext('2d');
			const runs = [];
			for (let rep = 0; rep < r; rep++) {
				const t0 = performance.now();
				for (const e of els) {
					ctx.font = getComputedStyle(e).font;
					ctx.measureText(e.textContent || '');
				}
				runs.push(((performance.now() - t0) * 1000) / Math.max(1, els.length));
			}
			return runs;
		},
		{ r: REPEATS },
	);

	// SPANS: screenshots first, so the fidelity check compares the same slides.
	const shots = Math.min(8, shape.slides);
	const pngBefore = [];
	for (let i = 0; i < shots; i++) pngBefore.push(await page.locator('section').nth(i).screenshot());
	// THE CONTROL: the same slides shot again with nothing changed. A nonzero diff here is rendering
	// noise, and the span diff below means nothing unless it is well above it.
	let noisePx = 0;
	for (let i = 0; i < shots; i++) {
		const d = pngDiff(pngBefore[i], await page.locator('section').nth(i).screenshot());
		noisePx += d.pixels < 0 ? d.total : d.pixels;
	}
	const wrapMs = await page.evaluate(() => {
		const t0 = performance.now();
		for (const n of window.__spike.texts()) {
			const frag = document.createDocumentFragment();
			for (const part of n.data.split(/(\s+)/)) {
				if (!part) continue;
				if (/^\s+$/.test(part)) frag.append(part);
				else {
					const s = document.createElement('span');
					s.textContent = part;
					frag.append(s);
				}
			}
			n.replaceWith(frag);
		}
		void document.body.offsetHeight;
		return performance.now() - t0;
	});
	await page.evaluate(() => document.fonts.ready);
	const after = await metrics(cdp);
	const relayoutAfter = median(await page.evaluate((r) => Array.from({ length: r }, () => window.__spike.relayout()), REPEATS));
	const spanRect = await page.evaluate(
		({ k, r }) => {
			const spans = [...document.querySelectorAll('section span')];
			const pick = window.__spike.sample(spans.length, k).map((i) => spans[i]);
			const runs = [];
			for (let rep = 0; rep < r; rep++) {
				const t0 = performance.now();
				for (const s of pick) s.getBoundingClientRect();
				runs.push(((performance.now() - t0) * 1000) / pick.length);
			}
			return runs;
		},
		{ k: SAMPLE, r: REPEATS },
	);
	await page.evaluate(() => {
		document.body.style.width = '';
	});
	let changedPx = 0;
	let totalPx = 0;
	let slidesChanged = 0;
	for (let i = 0; i < shots; i++) {
		const a = pngBefore[i];
		const b = await page.locator('section').nth(i).screenshot();
		const d = pngDiff(a, b);
		const px = d.pixels < 0 ? d.total : d.pixels; // a size change counts as every pixel
		if (px > 0 && slidesChanged === 0) {
			writeFileSync(path.join(OUT, `${path.basename(deck.file, '.md')}-before.png`), a);
			writeFileSync(path.join(OUT, `${path.basename(deck.file, '.md')}-spans.png`), b);
		}
		changedPx += px;
		totalPx += d.total;
		if (px > 0) slidesChanged++;
	}
	await page.close();
	return {
		deck: deck.name,
		...shape,
		blocks: block.blocks,
		perLookupMicroseconds: { range: median(range), block: median(block.runs), span: median(spanRect), glyphMeasure: median(glyph) },
		spans: {
			wrapMs,
			nodesBefore: before.nodes,
			nodesAfter: after.nodes,
			heapMBBefore: before.heapMB,
			heapMBAfter: after.heapMB,
			relayoutMsBefore: relayoutBefore,
			relayoutMsAfter: relayoutAfter,
			fidelity: { slides: shots, slidesChanged, changedPx, totalPx, noisePx },
		},
	};
}

/** Today's cost: the Guide resolving one sentence in the exported player (`beat`). */
async function measureResolver(browser) {
	const deck = 'test/fixtures/q3-board-review.md';
	const { buildPlayerHtml } = require(path.join(ROOT, 'lib/export/html-player.js'));
	const { buildTrack } = require('@laticent/cadenza');
	const base = path.join(OUT, 'q3-narrated');
	execFileSync(process.execPath, [path.join(ROOT, 'feybon.js'), deck, base, '-q', '--captions', '--keep-html'], { stdio: 'pipe', cwd: ROOT, env: SHIPPED });
	const docHtml = readFileSync(`${base}.html`, 'utf8');
	const source = readFileSync(deck, 'utf8');
	const n = (docHtml.match(/<section[^>]*data-feybon-slide=/g) || []).length;
	const pad = Math.max(2, String(n).length);
	const texts = Array.from({ length: n }, (_, i) => {
		try {
			return readFileSync(`${base}.${String(i + 1).padStart(pad, '0')}.vtt`, 'utf8')
				.split(/\n\n+/)
				.slice(1)
				.map((b) => b.split('\n').slice(1).join(' ').replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, '').replace(/[<>]/g, '').trim())
				.filter(Boolean)
				.join(' ');
		} catch {
			return '';
		}
	});
	const wav = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
	const clip = `sha256:${createHash('sha256').update(wav).digest('hex')}`;
	const slides = texts.map((text) => {
		if (!text) return null;
		const track = buildTrack(text);
		return { text, track, clips: track.cues.map(() => ({ audio: wav, clip, leadMs: 0 })) };
	});
	const tracks = slides.map((s) => (s ? { cues: s.track.cues.map((c) => ({ charOffset: c.charOffset, words: c.words.map((w) => ({ display: w.display })) })) } : null));
	const { html } = await buildPlayerHtml({ docHtml, source, title: 'spike', now: 0, narration: { voice: { model: 'spike', voice: 'spike', speed: 1 }, captions: false, slides }, theme: { name: 'indaco', mode: 'dark' } });
	const delivery = JSON.parse(/var GUIDE_DELIVERY=(\{.*?\});/.exec(html)[1]);
	delivery.motion = 'legible';
	writeFileSync(path.join(OUT, 'q3-player.html'), html);
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	await page.goto(`file://${path.join(OUT, 'q3-player.html')}`, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	const perCue = [];
	for (let s = 0; s < tracks.length; s++) {
		if (s > 0) {
			await page.keyboard.press('ArrowRight');
			await page.waitForFunction((id) => document.querySelector('.lp-frame.lp-active section')?.id === id, String(s + 1));
		}
		if (!tracks[s]) continue;
		const ms = await page.evaluate(
			({ d, t, s, r }) => {
				const g = window.__lpGuide.create(d, () => document.querySelector('.lp-frame.lp-active section'));
				const out = [];
				for (let k = 0; k < t.cues.length; k++) {
					const runs = [];
					for (let rep = 0; rep < r; rep++) {
						g.reset();
						const t0 = performance.now();
						g.beat(s, k, t, true);
						runs.push(performance.now() - t0);
					}
					runs.sort((a, b) => a - b);
					out.push(runs[Math.floor(runs.length / 2)]);
				}
				g.reset();
				return out;
			},
			{ d: delivery, t: tracks[s], s, r: REPEATS },
		);
		perCue.push(...ms);
	}
	await page.close();
	const sorted = [...perCue].sort((a, b) => a - b);
	return { deck: 'q3 board review, narrated export', cues: perCue.length, medianMs: median(perCue), p90Ms: sorted[Math.floor(sorted.length * 0.9)], maxMs: sorted.at(-1) };
}

const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const decks = [];
for (const d of DECKS) {
	process.stderr.write(`spike: ${d.name}\n`);
	decks.push(await measureDeck(browser, d));
}
process.stderr.write('spike: resolver\n');
const resolver = await measureResolver(browser);
await browser.close();
const report = { chromium: browser.version?.() ?? 'chromium', at: new Date().toISOString(), repeats: REPEATS, sample: SAMPLE, decks, resolver };
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
