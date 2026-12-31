import { readToEnd } from './guide-marks';
import { expect, openPresentWithGuide, test } from './studio-fixture';

// WHERE THE GUIDE'S HAND STOPS (#4853), measured on the drawn hand in Present, at a phone's, a tablet's and a desktop's width.
//
// The code checked a box that hung down and to the right of the hand's point, while the stage centers the hand on it. On an
// upright phone, where the hand is large beside the slide, it stopped on the last agenda line and hung off the slide's left
// edge. The two 402 tests fail on that code; the wider four are guards. The clock is stepped frame by frame, so a "stop" is half a second of
// virtual time (HARD RULE #32).

test.describe.configure({ timeout: 240_000 });

const FRONT = '---\nmarp: true\npalette: indaco\ndelivery: expressive\n---\n\n';
const agenda = (last: string) => `<!-- @meta{layout=agenda} -->\n\n## The quarter in forty minutes.\n\n1. The quarter in four numbers\n2. Where growth came from, and where it leaked\n3. ${last}`;
const LONG = 'What we are asking the board to approve';
const PARAGRAPH = '## A heading over a paragraph\n\nRevenue grew because the northern region signed three contracts that had been waiting since the last spring. Good.';
const items = ['Hiring continued on plan', 'Revenue closed ahead of plan', 'The office move finished', 'Churn fell again', 'Two offices open in May', 'Spending falls next year', 'Support answers in four hours', 'The new pricing went live', 'Partners brought nine accounts', 'Travel stays inside budget', 'The audit closed clean', LONG];
const FULL = `## The last line sits at the bottom\n\n${items.map((t) => `- ${t}.`).join('\n')}`;

/** Each time the hand holds one place for 30 frames while it shows: the words under it, and how far it hangs off the slide. */
const watchHand = () => {
	const stops: { over: string[]; off: number }[] = [];
	(window as unknown as { __stops: typeof stops }).__stops = stops;
	let last = '';
	let held = 0;
	const tick = () => {
		requestAnimationFrame(tick);
		const hand = document.querySelector('.vetrina-cursor');
		const frame = document.querySelector<HTMLIFrameElement>('[role="dialog"] [aria-label="Presented slide"] iframe.live');
		const doc = frame?.contentDocument;
		if (!hand || !frame || !doc || getComputedStyle(hand).opacity === '0') {
			last = '';
			return;
		}
		const h = hand.getBoundingClientRect();
		const key = `${Math.round(h.left)},${Math.round(h.top)}`;
		held = key === last ? held + 1 : 0;
		last = key;
		if (held !== 30) return;
		const f = frame.getBoundingClientRect();
		const k = f.width / frame.offsetWidth;
		const over = new Set<string>();
		for (const el of doc.querySelectorAll('p, li, h1, h2, h3')) {
			const range = doc.createRange();
			range.selectNodeContents(el);
			for (const r of range.getClientRects()) {
				const x = Math.min(h.right, f.left + r.right * k) - Math.max(h.left, f.left + r.left * k);
				const y = Math.min(h.bottom, f.top + r.bottom * k) - Math.max(h.top, f.top + r.top * k);
				if (r.width > 0 && x > 0.5 && y > 0.5) over.add((el.textContent ?? '').trim().slice(0, 40));
			}
		}
		stops.push({ over: [...over], off: Math.max(f.left - h.left, h.right - f.right, f.top - h.top, h.bottom - f.bottom) });
	};
	requestAnimationFrame(tick);
};

for (const [name, first, second] of [
	['a long last line', agenda(LONG), PARAGRAPH],
	['a short last line, and one at the bottom of the slide', agenda('Your vote'), FULL],
] as const)
	for (const [w, h] of [
		[402, 874],
		[820, 1180],
		[1440, 900],
	] as const)
		test(`the Guide's hand stops on the slide and never on its words: ${name}, ${w} wide`, async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			await page.clock.install();
			const dialog = await openPresentWithGuide(page, `${FRONT}${first}\n\n---\n\n${second}\n`);
			await page.setViewportSize({ width: w, height: h });
			await page.keyboard.press('Home');
			await expect(dialog.getByText('1 / 2', { exact: true })).toBeVisible();
			await page.evaluate(watchHand);
			await readToEnd(page, dialog, 90_000);
			const stops = await page.evaluate(() => (window as unknown as { __stops: { over: string[]; off: number }[] }).__stops);
			expect(stops.length, 'the hand never came to rest').toBeGreaterThanOrEqual(3);
			expect(stops.flatMap((s) => s.over), 'words under the resting hand').toEqual([]);
			expect(Math.max(...stops.map((s) => s.off)), 'px of the resting hand off the slide').toBeLessThanOrEqual(1);
		});
