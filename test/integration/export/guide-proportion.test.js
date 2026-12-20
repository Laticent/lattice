/**
 * Integration: the Guide's marks keep their place and their proportion at ANY slide size.
 *
 * The owner, 2026-12-18: "the guide should be proportional to what it is highlighting … size of
 * the slide and the resolution of the screen should not matter." Two defects broke that, both in
 * the shared kernel the exported player and the Studio's Present run
 * (engineering/decisions/2026-12-18-guide-proportional-marks.md):
 *
 *   1. MIXED SPACES. The resolver measured boxes in painted px and read a marker's size, a font
 *      size, a gutter and a line height from computed style in layout px. They agree only at
 *      scale 1: on a phone a bullet's marker was not found (the gesture changed to an underline),
 *      and at a scale of 2 a one-line target counted as two lines (it changed to a bracket).
 *   2. FIXED PIXELS. Vetrina drew every stroke, gap, pad, radius and the hand in screen px, so a
 *      phone's underline was as thick as the words and a 4K ring was smaller than its row.
 *
 * WHAT THIS PINS. One narrated export of test/fixtures/guide-proportion.md, opened in Chromium at
 * six sizes and pixel densities, with and without the player's bar. In each, the export's own Guide
 * bundle is driven one sentence at a time (`__lpGuide.create(...).beat`), with no audio clock: a
 * beat is followed by waiting for its ink node to appear, which is a signal, not a sleep (#32).
 * Each mark is read from its own layout box (`style`), which its draw animation does not move.
 * Then, per cue:
 *   - the gesture is the SAME at every size;
 *   - its box and stroke, as a share of the slide's width, match the 1440 reference within
 *     TOLERANCE;
 *   - it lands on what the conductor focused: the box meets the focused element's box;
 *   - its stroke is readable (non-zero) and in proportion, and the hand is 28 x max(unit, 0.6) px.
 *
 * Failing arm (#34): on the code before this change the phone and 4K configurations fail the
 * first two checks (see the decision note §Verification for the run).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { buildPlayerHtml } = require('../../../lib/export/html-player.js');
const ROOT = path.join(__dirname, '../../..');
const DECK = path.join(ROOT, 'test/fixtures/guide-proportion.md');

/** As a share of the slide's width. 0.4% is 5px on a 1280 slide: well under any visible drift, well
 *  over float noise (layout happens once at 1280; every size only scales the paint). */
const TOLERANCE = 0.004;

/** The configurations. `bar: false` hides the player's bar and re-fits, so the slide moves and grows
 *  under the same Guide. The first is the reference. */
const CONFIGS = [
	{ name: 'desktop 1440', width: 1440, height: 900, dpr: 1, bar: true },
	{ name: 'desktop 1440, no bar', width: 1440, height: 900, dpr: 1, bar: false },
	{ name: 'small embed', width: 480, height: 300, dpr: 1, bar: true },
	{ name: 'phone', width: 390, height: 844, dpr: 3, bar: true },
	{ name: '4K', width: 3840, height: 2160, dpr: 1, bar: true },
	{ name: '1080p at 2x, no bar', width: 1920, height: 1080, dpr: 2, bar: false },
];

/** A real, decodable WAV: the export needs clips to be narrated; nothing here plays them. */
function wav(ms) {
	const rate = 8000;
	const n = Math.round((rate * ms) / 1000);
	const b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0);
	b.writeUInt32LE(36 + n * 2, 4);
	b.write('WAVE', 8);
	b.write('fmt ', 12);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(rate, 24);
	b.writeUInt32LE(rate * 2, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write('data', 36);
	b.writeUInt32LE(n * 2, 40);
	return `data:audio/wav;base64,${b.toString('base64')}`;
}

let tmp;
let file;
let tracks;
let delivery;
let browser;

before(async () => {
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-guide-proportion-'));
	execFileSync(process.execPath, [path.join(ROOT, 'lattice.js'), DECK, path.join(tmp, 'deck.html'), '-q'], { stdio: 'pipe' });
	const docHtml = fs.readFileSync(path.join(tmp, 'deck.html'), 'utf8');
	const source = fs.readFileSync(DECK, 'utf8');
	const { buildTrack } = await import('@laticent/cadenza');
	const says = [...source.matchAll(/<!-- @say\{([^}]*)\} -->/g)].map((m) => m[1]);
	const slides = says.map((text) => {
		const track = buildTrack(text);
		return { text, track, clips: track.cues.map(() => ({ audio: wav(200), clip: `sha256:${createHash('sha256').update(wav(200)).digest('hex')}`, leadMs: 0 })) };
	});
	tracks = slides.map((s) => ({ cues: s.track.cues.map((c) => ({ charOffset: c.charOffset, words: c.words.map((w) => ({ display: w.display })) })) }));
	const { html } = await buildPlayerHtml({ docHtml, source, title: 'Guide proportion', now: 0, narration: { voice: { model: 'test/tone', voice: 'tone', speed: 1 }, captions: false, slides }, theme: { name: 'indaco', mode: 'dark' } });
	delivery = JSON.parse(/var GUIDE_DELIVERY=(\{.*?\});/.exec(html)[1]);
	// LEGIBLE motion: the ink is placed at once and the hand teleports, so a beat settles in a frame or two.
	delivery.motion = 'legible';
	file = path.join(tmp, 'player.html');
	fs.writeFileSync(file, html);
	const opts = { headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] };
	if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
	browser = await require('puppeteer').launch(opts);
});

after(async () => {
	await browser?.close();
	if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/** Every cue's mark in one configuration: `{ key, kind, box, stroke, onTarget }`, box and stroke as
 *  shares of the slide's width, measured from the slide's own top-left corner. */
async function marks(cfg) {
	const page = await browser.newPage();
	try {
		await page.setViewport({ width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.dpr });
		await page.goto(`file://${file}`, { waitUntil: 'load' });
		if (!cfg.bar) {
			await page.evaluate(() => {
				document.querySelector('body > #lp-bar').style.display = 'none';
				dispatchEvent(new Event('resize'));
			});
		}
		// The fit has settled when the shown slide's box holds still across two frames.
		const settled = () =>
			page.waitForFunction(
				() =>
					new Promise((done) => {
						const at = () => JSON.stringify(document.querySelector('.lp-frame.lp-active section')?.getBoundingClientRect());
						const a = at();
						requestAnimationFrame(() => requestAnimationFrame(() => done(a === at())));
					}),
				{ timeout: 10000 },
			);
		await settled();
		await page.evaluate(
			(d) => {
				window.__g = window.__lpGuide.create(d, () => document.querySelector('.lp-frame.lp-active section'));
			},
			delivery,
		);
		const out = [];
		for (let s = 0; s < tracks.length; s++) {
			if (s > 0) {
				await page.keyboard.press('ArrowRight');
				await page.waitForFunction((id) => document.querySelector('.lp-frame.lp-active section')?.id === id, { timeout: 10000 }, String(s + 1));
				await settled();
			}
			for (let k = 0; k < tracks[s].cues.length; k++) {
				await page.evaluate((slide, cue, track) => window.__g.beat(slide, cue, track, true), s, k, tracks[s]);
				// THE SIGNALS: the beat's ink node, laid out, and its focus applied. Every cue on this deck
				// draws one and focuses something, so a timeout here is a defect, not a slow machine.
				await page.waitForFunction(() => [...document.querySelectorAll('.vetrina-stage [data-vt-cue]')].some((e) => Number.parseFloat(e.style.width) > 0) && !!document.querySelector('.lat-guide-undim'), { timeout: 10000 });
				const m = await page.evaluate(() => {
					const sec = document.querySelector('.lp-frame.lp-active section').getBoundingClientRect();
					const ink = [...document.querySelectorAll('.vetrina-stage [data-vt-cue]')].find((e) => Number.parseFloat(e.style.width) > 0);
					const st = ink.style;
					const px = (v) => Number.parseFloat(v) || 0;
					// A tap is placed by its center (translate -50%); every other ink by its corner.
					// A ripple is placed by its center (translate -50%); every other ink, the Guide's tap pill included, by its corner.
					const tap = (st.transform || '').includes('-50%');
					const box = { left: px(st.left) - (tap ? px(st.width) / 2 : 0), top: px(st.top) - (tap ? px(st.height) / 2 : 0), width: px(st.width), height: px(st.height) };
					const stroke = ink.dataset.vtCue === 'underline' ? box.height : px(st.borderTopWidth);
					// THE HAND, drawn at 28 * max(unit, HAND_MIN) screen px (`handScale`), unit being the slide's scale.
					const secEl = document.querySelector('.lp-frame.lp-active section');
					const unit = sec.width / secEl.offsetWidth;
					const hand = px(document.querySelector('.vetrina-stage .vetrina-cursor').style.width) || 28;
					const handExpected = 28 * Math.max(unit, 0.6);
					const focus = [...document.querySelectorAll('.lat-guide-undim')].map((e) => e.getBoundingClientRect());
					const slack = sec.width * 0.02;
					const meets = (r) => box.left < r.right + slack && box.left + box.width > r.left - slack && box.top < r.bottom + slack && box.top + box.height > r.top - slack;
					const W = sec.width;
					// NO EDGE CROSSES A WORD (owner, 2026-12-18): a ring or box may hold whole words (its
					// target's own) but never cut one. Every painted line on the slide is checked.
					const crossed = [];
					if (['circle', 'bracket', 'tap'].includes(ink.dataset.vtCue)) {
						const walker = document.createTreeWalker(secEl, NodeFilter.SHOW_TEXT);
						for (let n = walker.nextNode(); n; n = walker.nextNode()) {
							if (!n.data.trim()) continue;
							const r = document.createRange();
							r.selectNodeContents(n);
							for (const t of r.getClientRects()) {
								if (!t.width || !t.height) continue;
								// A pixel of rounding at a line box's edge (inside its leading, not its glyphs) is not a cut.
								const e = Math.max(1.5, sec.width * 0.002);
								const meets = t.left < box.left + box.width - e && t.right > box.left + e && t.top < box.top + box.height - e && t.bottom > box.top + e;
								const within = t.left >= box.left - e && t.right <= box.left + box.width + e && t.top >= box.top - e && t.bottom <= box.top + box.height + e;
								if (meets && !within) crossed.push(n.data.trim().slice(0, 24));
							}
						}
					}
					// A DECLARED UNIT IS ENCLOSED WHOLE (#4324): a ring, box or pill that meets any part of a
					// stamped unit (a kpi stat, a divider eyebrow) holds every part's painted lines.
					const unitCut = [];
					let unitWhole = 0;
					if (['circle', 'bracket', 'tap'].includes(ink.dataset.vtCue)) {
						const e = Math.max(1.5, sec.width * 0.002);
						for (const u of secEl.querySelectorAll('[data-guide-unit]')) {
							const lines = [...u.querySelectorAll('[data-guide-part]')].filter((p) => p.closest('[data-guide-unit]') === u).flatMap((p) => {
								const r = document.createRange();
								r.selectNodeContents(p);
								return [...r.getClientRects()].filter((t) => t.width && t.height);
							});
							const hit = lines.filter((t) => t.left < box.left + box.width && t.right > box.left && t.top < box.top + box.height && t.bottom > box.top);
							if (!hit.length) continue;
							const whole = lines.every((t) => t.left >= box.left - e && t.right <= box.left + box.width + e && t.top >= box.top - e && t.bottom <= box.top + box.height + e);
							if (whole) unitWhole += 1;
							else unitCut.push(`${u.getAttribute('data-guide-unit')} "${u.textContent.trim().slice(0, 24)}"`);
						}
					}
					// A DECLARED HANDLE (team-profile's `.person-name`): the mark stays on the name, never across
					// the card it sits in. Growing to the card's close words wrapped the whole card (#4303's
					// growth, fixed on the handle). The name is the narrowest token the ink may hold.
					const names = [...secEl.querySelectorAll('.person-name')].map((e) => e.getBoundingClientRect()).filter((r) => box.left < r.right && box.left + box.width > r.left && box.top < r.bottom && box.top + box.height > r.top);
					const overName = names.length ? box.width / Math.max(...names.map((r) => r.width)) : null;
					return {
						unitCut,
						unitWhole,
						overName,
						kind: ink.dataset.vtCue,
						box: [(box.left - sec.left) / W, (box.top - sec.top) / W, box.width / W, box.height / W],
						stroke: stroke / W,
						onTarget: focus.some(meets),
						crossed: [...new Set(crossed)],
						handOff: Math.abs(hand - handExpected),
						stroked: stroke > 0,
					};
				});
				out.push({ key: `slide ${s + 1}, cue ${k + 1}`, ...m });
				// Clear before the next beat, and wait for the ink AND the focus to go: the next read must be
				// the next cue's, not a peer the last focus is still fading back in.
				await page.evaluate(() => window.__g.reset());
				await page.waitForFunction(() => !document.querySelector('.vetrina-stage [data-vt-cue]') && !document.querySelector('.lat-guide-undim'), { timeout: 10000 });
			}
		}
		return out;
	} finally {
		await page.close();
	}
}

test('every Guide mark keeps its gesture, its place and its proportion at any slide size, density or chrome', async () => {
	const results = [];
	for (const cfg of CONFIGS) results.push({ cfg, marks: await marks(cfg) });
	const [ref, ...rest] = results;
	assert.ok(ref.marks.length >= 8, `the fixture draws a mark per cue (got ${ref.marks.length})`);
	const kinds = new Set(ref.marks.map((m) => m.kind));
	for (const k of ['underline', 'circle']) assert.ok(kinds.has(k), `the fixture exercises ${k} (got ${[...kinds].join(', ')})`);
	const pct = (x) => `${(x * 100).toFixed(2)}%`;
	// Every miss, not the first: a regression usually moves many marks, and the list says which sizes.
	const misses = [];
	for (const m of ref.marks) {
		const where = `${ref.cfg.name}, ${m.key}`;
		if (!m.onTarget) misses.push(`${where}: the ${m.kind} misses what it focused`);
		if (!m.stroked) misses.push(`${where}: the ${m.kind}'s stroke reads 0, so nothing guards it`);
		if (m.handOff > 0.5) misses.push(`${where}: the hand is ${m.handOff.toFixed(1)}px off 28 x max(unit, 0.6)`);
		if (m.crossed.length) misses.push(`${where}: the ${m.kind}'s edge crosses ${m.crossed.map((t) => `"${t}"`).join(', ')}`);
		if (m.unitCut.length) misses.push(`${where}: the ${m.kind} cuts the declared ${m.unitCut.join(', ')}`);
		if (m.overName !== null && m.overName > 1.6) misses.push(`${where}: the ${m.kind} is ${m.overName.toFixed(1)}x the name it names, so it wraps the card`);
	}
	// The fixture's kpi stat and divider eyebrow are each enclosed whole at least once: proof the export
	// stamps and reads the units, not only that no mark happened to touch one.
	assert.ok(ref.marks.reduce((n, m) => n + m.unitWhole, 0) >= 2, 'no mark enclosed a declared unit whole: the export never stamped or read one');
	assert.ok(ref.marks.some((m) => m.overName !== null), 'the fixture inks a team-profile name (a declared handle)');
	for (const { cfg, marks: got } of rest) {
		if (got.length !== ref.marks.length) {
			misses.push(`${cfg.name}: ${got.length} marks drew, ${ref.marks.length} at 1440`);
			continue;
		}
		got.forEach((m, i) => {
			const r = ref.marks[i];
			const where = `${cfg.name}, ${m.key}`;
			if (m.kind !== r.kind) misses.push(`${where}: ${m.kind}, ${r.kind} at 1440`);
			if (!m.onTarget) misses.push(`${where}: the ${m.kind} misses what it focused`);
			if (m.handOff > 0.5) misses.push(`${where}: the hand is ${m.handOff.toFixed(1)}px off 28 x max(unit, 0.6)`);
			if (m.crossed.length) misses.push(`${where}: the ${m.kind}'s edge crosses ${m.crossed.map((t) => `"${t}"`).join(', ')}`);
			m.box.forEach((v, j) => {
				if (Math.abs(v - r.box[j]) > TOLERANCE) misses.push(`${where}: ${['x', 'y', 'width', 'height'][j]} is ${pct(v)} of the slide, ${pct(r.box[j])} at 1440`);
			});
			if (Math.abs(m.stroke - r.stroke) > TOLERANCE / 4) misses.push(`${where}: the stroke is ${pct(m.stroke)} of the slide, ${pct(r.stroke)} at 1440`);
		});
	}
	assert.deepEqual(misses, [], `${misses.length} marks moved or changed with the slide's size:\n  ${misses.join('\n  ')}`);
});
