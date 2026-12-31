import { expect, type Locator, type Page } from '@playwright/test';
import { FRAME_MS, pauseFrames, stepFrame } from './frame-clock';

// THE GUIDE'S MARKS, MEASURED THE SAME WAY ON EVERY STUDIO SURFACE (owner, 2026-12-18: "Size of the slide and the
// resolution of the screen should not matter"; engineering/decisions/2026-12-18-guide-proportional-marks.md).
//
// One oracle for Present's console (the slide is an iframe scaled into its card) and Present's Stage window (the slide
// is the document's own section, fitted by a transform). Every ink node is recorded as it is added, read from its own
// layout box (`style`), which its draw animation does not move, and stated as a share of the slide's painted width. The
// exported player's twin is test/integration/export/guide-proportion.test.js.

/** As a share of the slide's width: 0.4% is 5px on a 1280 slide. */
export const TOLERANCE = 0.004;

export type Mark = { kind: string; box: number[]; stroke: number; handOff: number; crossed: string[] };

/** Where the slide is on this surface: `console` (an iframe card) or `stage` (the Stage window's own film). */
export type Surface = 'console' | 'stage';

/** Start recording every ink node the Guide adds to `page`'s document. Read them back with `marksOf`. */
export async function recordMarks(page: Page, surface: Surface): Promise<void> {
	await page.evaluate((surface) => {
		const w = window as unknown as { __marks: Mark[] };
		w.__marks = [];
		// The slide on this surface: its painted rect, the document its words live in, the scale from that document's
		// px to the screen (S) and the screen px per slide px (unit).
		const slide = () => {
			if (surface === 'stage') {
				const sec = Array.from(document.querySelectorAll<HTMLElement>('#fey-film .feybon > section')).find((s) => s.style.visibility !== 'hidden');
				if (!sec?.offsetWidth) return null;
				const r = sec.getBoundingClientRect();
				return { r, doc: document, root: sec as Node, S: 1, ox: 0, oy: 0, unit: r.width / sec.offsetWidth };
			}
			const card = document.querySelector('[role="dialog"] [aria-label="Presented slide"] iframe.live') as HTMLIFrameElement | null;
			const doc = card?.contentDocument;
			if (!card || !doc) return null;
			const r = card.getBoundingClientRect();
			const S = card.offsetWidth ? r.width / card.offsetWidth : 1;
			const sec = doc.querySelector('section') as HTMLElement | null;
			const unit = sec?.offsetWidth ? (sec.getBoundingClientRect().width * S) / sec.offsetWidth : 1;
			return { r, doc, root: doc.body as Node, S, ox: r.left, oy: r.top, unit };
		};
		// Read at ADD time: a mark is laid out before it is appended (`inkNode`, `circleGesture`), and the next sentence
		// may take it down before any later read.
		new MutationObserver((records) => {
			const s = slide();
			if (!s) return;
			const W = s.r.width;
			const px = (v: string) => Number.parseFloat(v) || 0;
			for (const rec of records) {
				for (const n of rec.addedNodes) {
					const el = n as HTMLElement;
					const kind = el.dataset?.vtCue;
					if (!kind || !(px(el.style.width) > 0)) continue;
					const tap = (el.style.transform || '').includes('-50%');
					const left = px(el.style.left) - (tap ? px(el.style.width) / 2 : 0);
					const top = px(el.style.top) - (tap ? px(el.style.height) / 2 : 0);
					const stroke = kind === 'underline' ? px(el.style.height) : px(el.style.borderTopWidth);
					const hand = px((document.querySelector('.vetrina-cursor') as HTMLElement | null)?.style.width ?? '') || 28;
					// NO EDGE CROSSES A WORD: a ring or box may hold whole words but never cut one.
					const crossed: string[] = [];
					if (['circle', 'bracket', 'tap'].includes(kind)) {
						const bx = { l: left, t: top, r: left + px(el.style.width), b: top + px(el.style.height) };
						const e = Math.max(1.5, W * 0.002);
						const walker = s.doc.createTreeWalker(s.root, NodeFilter.SHOW_TEXT);
						for (let tn = walker.nextNode(); tn; tn = walker.nextNode()) {
							if (!(tn.textContent ?? '').trim()) continue;
							const rg = s.doc.createRange();
							rg.selectNodeContents(tn);
							for (const q of Array.from(rg.getClientRects())) {
								if (!q.width || !q.height) continue;
								const t = { l: s.ox + q.left * s.S, t: s.oy + q.top * s.S, r: s.ox + q.right * s.S, b: s.oy + q.bottom * s.S };
								const meets = t.l < bx.r - e && t.r > bx.l + e && t.t < bx.b - e && t.b > bx.t + e;
								const within = t.l >= bx.l - e && t.r <= bx.r + e && t.t >= bx.t - e && t.b <= bx.b + e;
								if (meets && !within) crossed.push((tn.textContent ?? '').trim().slice(0, 24));
							}
						}
					}
					w.__marks.push({
						kind,
						box: [(left - s.r.left) / W, (top - s.r.top) / W, px(el.style.width) / W, px(el.style.height) / W],
						stroke: stroke / W,
						handOff: Math.abs(hand - 28 * Math.max(s.unit, 0.6)),
						crossed: [...new Set(crossed)],
					});
				}
			}
		}).observe(document.body, { childList: true, subtree: true });
	}, surface);
}

/**
 * Stop `page`'s clock, press Play on `dialog` (Present's console) and step `page`'s frames until the reader has read the
 * whole deck: the dock shows Play again, on the last slide. A reading still going at `limitMs` of virtual time is a hang,
 * not a slow runner, and fails here.
 *
 * WAIT ON PROGRESS, NOT A FIXED TOTAL, AND IN BATCHES (F4 in engineering/decisions/2026-11-06-flaky-tests.md). The
 * two-slide deck is read by frame 1,375 (22 s of virtual time) at every window size. The specs used to step a flat
 * 45 s one frame per call: 2,813 calls per size, each a traced round trip, and the Stage spec took 4.4 of its 5 minutes
 * on a CI runner. Now the frames go `BATCH` at a time and Play is asked after each batch. A batch keeps each window's
 * frames, not their timing against each other (`stepFrame`), and this oracle reads where a mark is, not when. The
 * Guide draws only on the reader's cues, so once Play is back no mark can come: measured, all eight marks are in by
 * then, the same eight the flat 45 s recorded.
 *
 * PLAY WAITS FOR THE FULL READING, then the clock stops. Present opens on a quick reading of the Markdown, and the full
 * one, which binds each sentence to what it is about, lands later. Play before it reads that slide with other marks, so a
 * size that lost the race disagreed with the rest. The wait comes before the pause: the page's work runs on its clock.
 * What a person sees who presses Play that early is #4824.
 */
export async function readToEnd(page: Page, dialog: Locator, limitMs = 45_000): Promise<void> {
	const BATCH = 25;
	await expect(dialog).toHaveAttribute('data-narration', 'projected');
	await pauseFrames(page);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	// The reading has started before the first ask, or that ask would see the Play it just pressed.
	await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
	const play = dialog.getByRole('button', { name: 'Play the presentation' });
	for (let b = 0; b < Math.ceil(limitMs / FRAME_MS / BATCH) && (await play.count()) === 0; b++) await stepFrame(page, BATCH);
	await expect(play, `the reader did not finish the deck inside ${limitMs / 1000} s of virtual time`).toHaveCount(1, { timeout: 1 });
	// Play back between slides would end the reading early: it must be back on the last slide.
	await expect(dialog.getByText('2 / 2', { exact: true }), 'Play came back before the last slide').toBeVisible({ timeout: 1 });
}

export const marksOf = (page: Page) => page.evaluate(() => (window as unknown as { __marks: Mark[] }).__marks);

/**
 * Every way the runs disagree with the first: a crossed word or an off-size hand anywhere, and a mark that changed its
 * gesture, place or stroke as a share of the slide.
 */
export function proportionMisses(runs: { size: string; marks: Mark[] }[]): string[] {
	const [ref, ...rest] = runs;
	const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
	const misses: string[] = [];
	for (const { size, marks } of runs) {
		for (const m of marks) if (m.crossed.length) misses.push(`${size} (${m.kind}): the edge crosses ${m.crossed.map((t) => `"${t}"`).join(', ')}`);
		for (const m of marks) if (m.handOff > 0.5) misses.push(`${size}: the hand is ${m.handOff.toFixed(1)}px off 28 x max(unit, 0.6)`);
	}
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
		});
	}
	return misses;
}

/** The two-slide deck both specs read: an agenda (words take the underline) and a bar chart (marks take the rest). */
export const GUIDE_DECK = [
	'---',
	'marp: true',
	'palette: indaco',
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
	'<!-- @meta{layout=bar} -->',
	'',
	'## Revenue by region',
	'',
	'- North `42`',
	'- South `30`',
	'- West `18`',
	'',
].join('\n');
