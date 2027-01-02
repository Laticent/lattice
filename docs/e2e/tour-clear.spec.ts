import type { Page } from '@playwright/test';
import { LESSONS } from '../src/lib/lesson-catalog';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';
import { watchHalfCovered } from './tour-half-covered';

// THE TOUR NEVER COVERS WHAT IT POINTS AT (owner, 2027-01-01: "things we want to highlight are obscured by close").
// Each time the cursor lands, in every tour a width offers, three things are measured: the tour's bar and buttons are
// off the target, the spot under the cursor really is the target, and no other note of the app is under the bar. Nor does
// the bar ever cover half a button (seen 2027-01-02: part of New slide stuck out from behind it on an upright tablet).
// A whole pane is taller than what is left beside the bar, so there the spot under the cursor is what must be free.

test.describe.configure({ timeout: 240_000 });

const TOURS = ['welcome', 'read', 'craft', 'present', 'share', 'first-look'];
interface Landing {
	what: string;
	line: string;
	problem: string;
}

/** The tours are minutes long, and nearly all of it is time to read. Run the page's clock four times as fast. */
const FASTER = 4;
async function hurry(page: Page): Promise<void> {
	await page.addInitScript((k) => {
		const now = performance.now.bind(performance);
		const later = window.setTimeout.bind(window);
		const frame = window.requestAnimationFrame.bind(window);
		performance.now = () => now() * k;
		window.setTimeout = ((fn: TimerHandler, ms = 0, ...a: unknown[]) => later(fn, ms / k, ...a)) as typeof window.setTimeout;
		window.requestAnimationFrame = (fn) => frame((t) => fn(t * k));
	}, FASTER);
}

/** Record every landing from the page itself, since a test that polled would miss the short ones. */
async function watchLandings(page: Page): Promise<void> {
	await watchHalfCovered(page);
	await page.addInitScript(() => {
		const log: Landing[] = [];
		Object.assign(window, { __landings: log, __ran: false });
		new MutationObserver((_, o) => {
			if (!document.querySelector('.vetrina-stage')) return;
			Object.assign(window, { __ran: true });
			o.disconnect();
		}).observe(document, { childList: true, subtree: true });
		const cross = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
		window.addEventListener(
			'vetrina:landed',
			(e) => {
				const target = (e as CustomEvent).detail.target as Element;
				const bar = document.querySelector('.vetrina-caption')?.getBoundingClientRect();
				const r = target.getBoundingClientRect();
				if (!bar) return;
				const problems: string[] = [];
				const at = { x: r.left + Math.min(r.width / 2, 22), y: r.top + Math.min(r.height / 2, 18) };
				if (r.height + bar.height + 100 < innerHeight) {
					if (cross(bar, r)) problems.push(`the bar covers it: bar ${Math.round(bar.top)}-${Math.round(bar.bottom)}, target ${Math.round(r.top)}-${Math.round(r.bottom)}`);
				} else if (at.y > bar.top && at.y < bar.bottom && at.x > bar.left && at.x < bar.right) problems.push('the bar covers the spot it points at');
				for (const note of document.querySelectorAll('[data-present-hint], [data-sonner-toast], [aria-label="Dismiss hint"]')) if (cross(bar, note.getBoundingClientRect())) problems.push(`the bar is over a note: ${note.textContent?.slice(0, 40)}`);
				problems.push(...(window as unknown as { __halfCovered: () => string[] }).__halfCovered());
				const entry = { what: target instanceof Element ? (target.getAttribute('aria-label') ?? target.id ?? target.tagName).slice(0, 40) : 'a region', line: document.querySelector('.vetrina-narration')?.textContent?.slice(0, 50) ?? '', problem: problems.join('; ') };
				log.push(entry);
				if (!(target instanceof Element)) return;
				// A sheet may still be fading out of the way in real time, which this page's hurried clock does not speed up:
				// what is on top is asked every frame until it is the target, or the tour has moved on without it ever being.
				const before = entry.problem;
				const ask = () => {
					const now = target.getBoundingClientRect();
					const top = document.elementFromPoint(now.left + Math.min(now.width / 2, 22), now.top + Math.min(now.height / 2, 18));
					if (top && target.contains(top)) {
						entry.problem = before;
						return;
					}
					entry.problem = [before, `something else is on top of it: ${top?.outerHTML.slice(0, 90) ?? 'nothing'}`].filter(Boolean).join('; ');
					if (log.at(-1) === entry && target.isConnected) requestAnimationFrame(ask);
				};
				ask();
			},
			true,
		);
	});
}
const landings = (page: Page) => page.evaluate(() => (window as unknown as { __landings: Landing[] }).__landings);

/** Everything a run pointed at that was covered. `open` starts it (false: not offered here); it is over when its stage has come and gone. */
async function covered(page: Page, size: Size, open: () => Promise<unknown>): Promise<Landing[] | null> {
	if (size) await page.setViewportSize(size);
	await hurry(page);
	await watchLandings(page);
	if ((await open()) === false) return null;
	await expect.poll(() => page.evaluate(() => (window as unknown as { __ran: boolean }).__ran), { timeout: 30_000 }).toBe(true);
	await expect(page.locator('.vetrina-stage')).toHaveCount(0, { timeout: 200_000 });
	return landings(page);
}

// An iPad held upright has the tablet's layout in a shape no browser project here has, so the desktop one takes it.
type Size = { width: number; height: number } | null;
/** Lessons that only say where a control is, because this width or posture does not show it. Every other one must point. */
const onlyTalks = (id: string, width: number) =>
	id === 'change-theme' || id === 'light-dark' || (width < 1024 && (id === 'fix-all' || id === 'reshape')) || (width < 700 && id === 'write-slide');
const SIZES: [string, Size][] = [
	['@crosswidth @webkit-tablet', null],
	['on an upright tablet', { width: 820, height: 1180 }],
];
for (const [where, size] of SIZES) {
	for (const id of TOURS)
		test(`${id} tour: the bar is never on what it points at ${where}`, async ({ page }) => {
			const all = await covered(page, size, async () => {
				await gotoStudio(page);
				await openShowMe(page);
				const row = page.locator(`[data-tour="${id}"]`).first();
				if ((await row.count()) === 0) return false;
				await row.click();
			});
			test.skip(!all, 'this width does not offer the tour');
			expect(all?.length).toBeGreaterThan(1);
			expect(all?.filter((l) => l.problem)).toEqual([]);
		});

	for (const { id } of LESSONS)
		test(`${id} lesson: the bar is never on what it points at ${where}`, async ({ page }) => {
			const all = await covered(page, size, () => gotoStudio(page, { query: `?lesson=${id}` }));
			if (!onlyTalks(id, page.viewportSize()?.width ?? 0)) expect(all?.length, 'it pointed at nothing, so this checked nothing').toBeGreaterThan(0);
			expect(all?.filter((l) => l.problem)).toEqual([]);
		});
}
