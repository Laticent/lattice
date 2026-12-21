/**
 * STARTUP TIMING ON THE ANDROID EMULATOR (#4380). Chrome on an Android emulator, reached over its DevTools socket
 * (`adb forward tcp:9222 localabstract:chrome_devtools_remote`), loads two builds of the Studio served side by side and
 * times each the way docs/scripts/startup-bench.mjs does: the probe from docs/scripts/startup-probe.mjs stamps the
 * milestones in the page's own clock (`clear`: the first slide visible and uncovered; `workspace`: the controls usable),
 * then one input, Next slide, timed from the pointer event to the next slide clear. Every run is cold: cache, storage and
 * service workers cleared first. Arms alternate, the order rotated each round, so drift lands on both.
 *
 * This is EMULATOR evidence, never device evidence (HARD RULE #23): the emulator runs on a CI runner's CPU with no
 * throttling, so its absolute numbers mean little; only the base against head difference is read.
 *
 *   ARMS=base=http://10.0.2.2:4321/studio/,head=http://10.0.2.2:4322/studio/ RUNS=10 OUT=<dir> node startup-timing.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { installStartupProbe } from '../startup-probe.mjs';

const RUNS = Number(process.env.RUNS || 10);
const OUT = process.env.OUT || 'platform-suite-artifacts/android';
const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const GIVE_UP = Number(process.env.GIVE_UP || 90_000);
const ARMS = (process.env.ARMS || '').split(',').filter(Boolean).map((a) => {
	const i = a.indexOf('=');
	return { label: a.slice(0, i), url: a.slice(i + 1) };
});
if (ARMS.length < 2) throw new Error('ARMS needs two builds: base=<url>,head=<url>');
fs.mkdirSync(OUT, { recursive: true });

// The welcome deck, as startup-bench's `welcome` case: the first slide and the one Next slide lands on.
const DECK = { slideIndex: 0, title: 'You tell the story. The room gets it.', next: 'Spend the evening on the argument, not the slides.' };
// A phone: the editor mounts only once its pane is chosen, so the bottom bar's controls stand in for it (startup-bench WORKSPACE.phone).
const PROBE = { title: DECK.title, slideIndex: DECK.slideIndex, giveUpMs: GIVE_UP, afterMs: 1000, editor: null, controls: ['Preview', 'Compose — rich editor'] };

const browser = await chromium.connectOverCDP(CDP);
const ctx = browser.contexts()[0];
await ctx.addInitScript({ content: `(${installStartupProbe.toString()})(${JSON.stringify(PROBE)});` });

async function cold(page) {
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('Network.clearBrowserCache');
	for (const a of ARMS) await cdp.send('Storage.clearDataForOrigin', { origin: new URL(a.url).origin, storageTypes: 'all' });
	await cdp.detach();
}

async function input(page) {
	const btn = page.locator('[aria-label="Next slide"]:visible').first();
	if (!(await btn.count())) return { outcome: 'no-control' };
	const watch = page.evaluate(
		(c) =>
			new Promise((resolve) => {
				let first = null;
				let downAt = null;
				addEventListener('pointerdown', (e) => (downAt ??= e.timeStamp), { capture: true, once: true });
				const t0 = performance.now();
				const tick = () => {
					const now = performance.now();
					const r = window.__latticePreviewReady(c);
					if (r.clear) {
						if (first && first[1] === r.rect) return resolve({ downAt, clearAt: first[0] });
						first = [now, r.rect];
					} else first = null;
					if (now - t0 > 30_000) return resolve({ downAt, clearAt: null, why: r.why });
					requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			}),
		{ title: DECK.next, slideIndex: DECK.slideIndex + 1 },
	).catch((e) => ({ downAt: null, clearAt: null, why: `page gone: ${String(e.message || e).slice(0, 120)}` }));
	// A tap, and a mouse click when the context has no touch: either way one pointerdown.
	await btn.tap().catch(() => btn.click());
	const r = await watch;
	if (r.clearAt == null || r.downAt == null) return { outcome: 'timeout', waitingOn: r.why ?? 'no pointerdown' };
	return { outcome: 'ok', inputToClearMs: Math.round(r.clearAt - r.downAt) };
}

const records = [];
for (let round = 0; round < RUNS; round++) {
	const arms = ARMS.map((_, i) => ARMS[(i + round) % ARMS.length]);
	for (const arm of arms) {
		const page = await ctx.newPage();
		const rec = { arm: arm.label, round };
		page.on('crash', () => (rec.crashed = true));
		page.on('close', () => (rec.closedAt ??= Date.now()));
		try {
			await cold(page);
			await page.goto(arm.url, { waitUntil: 'commit' });
			await page.waitForFunction(() => window.__latticeStartup?.done, null, { polling: 250, timeout: GIVE_UP + 15_000 });
			const s = await page.evaluate(() => ({ marks: window.__latticeStartup.marks, timedOut: window.__latticeStartup.timedOut, why: window.__latticeStartup.why }));
			Object.assign(rec, { outcome: s.timedOut ? 'timeout' : 'ok', marks: s.marks, waitingOn: s.timedOut ? s.why : null });
			if (!s.timedOut) rec.input = await input(page);
		} catch (e) {
			if (!rec.marks) Object.assign(rec, { outcome: 'error', waitingOn: String(e.message || e).slice(0, 200) });
			else rec.input = { outcome: 'error', why: String(e.message || e).slice(0, 200) };
		}
		await page.close().catch(() => {});
		delete rec.closedAt;
		records.push(rec);
		process.stderr.write(`round ${round + 1}/${RUNS} ${arm.label}: clear ${rec.marks?.clear ?? '-'} workspace ${rec.marks?.workspace ?? '-'} input ${rec.input?.inputToClearMs ?? rec.input?.outcome ?? '-'}\n`);
	}
}
await browser.close().catch(() => {});

const q = (xs, p) => {
	const s = [...xs].sort((a, b) => a - b);
	if (!s.length) return null;
	const i = (s.length - 1) * p;
	return Math.round(s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i)));
};
const summary = {};
for (const a of ARMS) {
	const ok = records.filter((r) => r.arm === a.label && r.outcome === 'ok');
	const col = (f) => ok.map(f).filter((v) => typeof v === 'number');
	const row = (xs) => ({ n: xs.length, p25: q(xs, 0.25), median: q(xs, 0.5), p75: q(xs, 0.75), min: q(xs, 0), max: q(xs, 1) });
	summary[a.label] = {
		runs: records.filter((r) => r.arm === a.label).length,
		clear: row(col((r) => r.marks.clear)),
		workspace: row(col((r) => r.marks.workspace)),
		firstNextSlide: row(col((r) => (r.input?.outcome === 'ok' ? r.input.inputToClearMs : undefined))),
	};
}
fs.writeFileSync(path.join(OUT, 'startup-timing.json'), JSON.stringify({ surface: 'android-emulator', records, summary }, null, 2));
console.log(JSON.stringify(summary, null, 2));
