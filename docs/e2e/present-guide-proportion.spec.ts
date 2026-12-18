import { FRAME_MS, pauseFrames, stepFrame } from './frame-clock';
import { expect, openPresentWithGuide, test } from './studio-fixture';

// THE GUIDE'S MARKS IN PROPORTION, on the Studio's own Present (owner, 2026-12-18: "Size of the
// slide and the resolution of the screen should not matter";
// engineering/decisions/2026-12-18-guide-proportional-marks.md).
//
// The exported player's twin is test/integration/export/guide-proportion.test.js. This one drives
// Present's console, where the slide is an iframe scaled into its card, so the Guide's unit is the
// frame's scale times the slide's (`guideCueFor`). The same deck is read at three window sizes on a
// fake clock stepped one frame at a time (HARD RULE #32), and every ink node is recorded as it is
// added, read from its own layout box (`style`), which its draw animation does not move. Each mark
// must be the same gesture, in the same place, with the same stroke, as a share of the slide card,
// at every size; and the hand must be 28 x max(unit, 0.6) px.

test.describe.configure({ timeout: 240_000 });

const DECK = [
	'---',
	'marp: true',
	'theme: indaco',
	'delivery: expressive',
	'---',
	'',
	'<!-- @meta{layout=agenda} -->',
	'',
	'## What we will cover in forty minutes.',
	'',
	'1. The quarter in four numbers',
	'2. Where growth came from, and where it leaked',
	'3. What we are asking the board to approve',
	'',
	'---',
	'',
	// A chart's marks take the other strokes (a tap, a ring, a bracket); words take the underline.
	'<!-- @meta{layout=bar} -->',
	'',
	'## Revenue by region',
	'',
	'- North `42`',
	'- South `30`',
	'- West `18`',
	'',
].join('\n');

/** As a share of the slide card's width: 0.4% is 5px on a 1280 slide. */
const TOLERANCE = 0.004;

type Mark = { kind: string; box: number[]; stroke: number; handOff: number; crossed: string[] };

async function marksAt(page: import('@playwright/test').Page, width: number, height: number): Promise<Mark[]> {
	await page.setViewportSize({ width, height });
	await page.clock.install();
	const dialog = await openPresentWithGuide(page, DECK);
	// Present opens where the editor is, which `setEditorContent` leaves on the LAST slide.
	await dialog.getByRole('button', { name: 'Go to slide 1' }).click();
	await expect(dialog.getByText('1 / 2')).toBeVisible();
	await pauseFrames(page);
	await page.evaluate(() => {
		const w = window as unknown as { __marks: Mark[] };
		w.__marks = [];
		// Read at ADD time: a mark is laid out before it is appended (`inkNode`, `circleGesture`), and
		// the next sentence may take it down before any later read.
		new MutationObserver((records) => {
			const card = document.querySelector('[role="dialog"] [aria-label="Presented slide"] iframe.live') as HTMLIFrameElement | null;
			if (!card) return;
			const fr = card.getBoundingClientRect();
			const W = fr.width;
			// The slide's unit: the card's painted width over the slide's own layout width.
			const sec = card.contentDocument?.querySelector('section') as HTMLElement | null;
			const unit = sec?.offsetWidth ? (sec.getBoundingClientRect().width * (fr.width / (card.offsetWidth || fr.width))) / sec.offsetWidth : 1;
			for (const r of records) {
				for (const n of r.addedNodes) {
					const el = n as HTMLElement;
					const kind = el.dataset?.vtCue;
					if (!kind || !(Number.parseFloat(el.style.width) > 0)) continue;
					const px = (v: string) => Number.parseFloat(v) || 0;
					const tap = (el.style.transform || '').includes('-50%');
					const left = px(el.style.left) - (tap ? px(el.style.width) / 2 : 0);
					const top = px(el.style.top) - (tap ? px(el.style.height) / 2 : 0);
					const stroke = kind === 'underline' ? px(el.style.height) : px(el.style.borderTopWidth);
					const hand = px((document.querySelector('.vetrina-cursor') as HTMLElement | null)?.style.width ?? '') || 28;
					// NO EDGE CROSSES A WORD: a ring or box may hold whole words but never cut one. The
					// slide's lines are mapped out of the frame by its scale.
					const crossed: string[] = [];
					const doc = card.contentDocument;
					if (doc && ['circle', 'bracket', 'tap'].includes(kind)) {
						const S = card.offsetWidth ? fr.width / card.offsetWidth : 1;
						const bx = { l: left, t: top, r: left + px(el.style.width), b: top + px(el.style.height) };
						const e = Math.max(1.5, W * 0.002);
						const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
						for (let tn = walker.nextNode(); tn; tn = walker.nextNode()) {
							if (!(tn.textContent ?? '').trim()) continue;
							const rg = doc.createRange();
							rg.selectNodeContents(tn);
							for (const q of Array.from(rg.getClientRects())) {
								if (!q.width || !q.height) continue;
								const t = { l: fr.left + q.left * S, t: fr.top + q.top * S, r: fr.left + q.right * S, b: fr.top + q.bottom * S };
								const meets = t.l < bx.r - e && t.r > bx.l + e && t.t < bx.b - e && t.b > bx.t + e;
								const within = t.l >= bx.l - e && t.r <= bx.r + e && t.t >= bx.t - e && t.b <= bx.b + e;
								if (meets && !within) crossed.push((tn.textContent ?? '').trim().slice(0, 24));
							}
						}
					}
					w.__marks.push({
						kind,
						box: [(left - fr.left) / W, (top - fr.top) / W, px(el.style.width) / W, px(el.style.height) / W],
						stroke: stroke / W,
						handOff: Math.abs(hand - 28 * Math.max(unit, 0.6)),
						crossed: [...new Set(crossed)],
					});
				}
			}
		}).observe(document.body, { childList: true, subtree: true });
	});
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	// Both slides are read well inside 45 s of virtual time; the chart is read last, so step it all.
	for (let i = 0; i < Math.ceil(45_000 / FRAME_MS); i++) await stepFrame(page);
	return page.evaluate(() => (window as unknown as { __marks: Mark[] }).__marks);
}

test('Present: every Guide mark keeps its gesture, place, stroke and hand at any window size', async ({ browser }) => {
	const sizes: [number, number][] = [
		[1440, 900],
		[960, 600],
		[2560, 1440],
	];
	const runs: { size: string; marks: Mark[] }[] = [];
	for (const [w, h] of sizes) {
		const ctx = await browser.newContext();
		const page = await ctx.newPage();
		runs.push({ size: `${w}x${h}`, marks: await marksAt(page, w, h) });
		await ctx.close();
	}
	const [ref, ...rest] = runs;
	expect(ref.marks.length, 'the Guide drew no ink on Present').toBeGreaterThanOrEqual(3);
	expect(new Set(ref.marks.map((m) => m.kind)).size, `one kind of mark only: ${ref.marks.map((m) => m.kind)}`).toBeGreaterThanOrEqual(2);
	const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
	const misses: string[] = [];
	for (const { size, marks } of runs) for (const m of marks) if (m.crossed.length) misses.push(`${size} (${m.kind}): the edge crosses ${m.crossed.map((t) => `"${t}"`).join(', ')}`);
	for (const m of ref.marks) if (m.handOff > 0.5) misses.push(`${ref.size}: the hand is ${m.handOff.toFixed(1)}px off`);
	for (const { size, marks } of rest) {
		if (marks.length !== ref.marks.length) {
			misses.push(`${size}: ${marks.length} marks, ${ref.marks.length} at ${ref.size} (${marks.map((m) => m.kind)} vs ${ref.marks.map((m) => m.kind)})`);
			continue;
		}
		marks.forEach((m, i) => {
			const r = ref.marks[i];
			const where = `${size}, mark ${i + 1}`;
			if (m.kind !== r.kind) misses.push(`${where}: ${m.kind}, ${r.kind} at ${ref.size}`);
			m.box.forEach((v, j) => {
				if (Math.abs(v - r.box[j]) > TOLERANCE) misses.push(`${where} (${m.kind}): ${['x', 'y', 'width', 'height'][j]} is ${pct(v)} of the slide, ${pct(r.box[j])} at ${ref.size}`);
			});
			if (Math.abs(m.stroke - r.stroke) > TOLERANCE / 4) misses.push(`${where} (${m.kind}): stroke ${pct(m.stroke)}, ${pct(r.stroke)} at ${ref.size}`);
			if (m.handOff > 0.5) misses.push(`${where}: the hand is ${m.handOff.toFixed(1)}px off 28 x max(unit, 0.6)`);
		});
	}
	expect(misses, `${misses.length} marks changed with the window's size:\n  ${misses.join('\n  ')}`).toEqual([]);
});
