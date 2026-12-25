import { expect, type Locator, type Page, test } from '@playwright/test';
import { pauseFrames } from './frame-clock';
import { engageWhenShown, revealComposeStack } from './quick-scroll-reveal';
import { gotoStudio } from './studio-fixture';

// PROBE, never merged: quick-scroll:665 (CI 51693489637). Registers only the tall-last-slide case, with a recorder.
const probe = (title: string, fn: Parameters<typeof test>[2]) => {
	if (title.includes('a last slide taller than the pane')) test(title, fn);
};

/**
 * Quick scroll — the jump-to-top / jump-to-bottom control (components/ui/quick-scroll.tsx, lib/quick-scroll.ts).
 *
 * What a reader would notice if it broke, one test each:
 *   - it never shows up, or a click does not reach the end (Playground preview, a frame's own document);
 *   - it shows up when the APP scrolls a pane, not the reader (the preview following the editor's caret);
 *   - on a mouse, the rail sits on a slide's delete button in Compose (a misclick next to a delete);
 *   - on a phone, the corner stack sits on the Studio's "New slide" button;
 *   - in a Studio editor, "Jump to bottom" goes past the last slide into the give below it (owner, 2026-12-18).
 * Every wait is on a state (a data attribute, a scroll position), never a duration (HARD RULE #32).
 */

const control = (page: Page, dir: 'top' | 'bottom') => page.locator(`[data-slot=quick-scroll][data-dir=${dir}]`);
const shown = (l: Locator) => expect(l).toHaveAttribute('data-state', 'shown');
const hidden = (l: Locator, timeout?: number) => expect(l).toHaveAttribute('data-state', 'hidden', timeout ? { timeout } : undefined);

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function openPlayground(page: Page) {
	await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/);
	await expect.poll(() => page.evaluate(() => {
		const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window;
		return w.document.documentElement.scrollHeight > w.innerHeight * 2;
	})).toBe(true);
}

probe('@gecko @crosswidth @webkit-tablet Playground preview: a wheel shows the rail, a click reaches the last slide, and it hides when idle', async ({ page }) => {
	await openPlayground(page);
	const box = await page.locator('#preview').boundingBox();
	if (!box) throw new Error('preview frame has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 600);

	const down = control(page, 'bottom');
	await shown(down);
	await expect(down).toHaveAttribute('data-layout', 'rail');
	await shown(control(page, 'top'));

	await down.click();
	await expect.poll(() => page.evaluate(() => {
		const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window;
		return w.document.documentElement.scrollHeight - w.innerHeight - w.scrollY;
	})).toBeLessThanOrEqual(4);
	// At the end, the arrow for that end goes; then, with the pointer elsewhere, the whole control idles out.
	await hidden(down);
	await page.mouse.move(5, 5);
	await hidden(control(page, 'top'), 5000);
});

probe('@gecko @crosswidth @webkit-tablet Playground preview: the app scrolling the preview does not show the control; the reader does', async ({ page }) => {
	await openPlayground(page);
	// Scroll it the way the editor's caret-follow does: from script, with no reader input on the frame. ONE read,
	// taken after the frame's scroll event and two frames, never a retrying "count is 0": that would pass once the
	// control idled out 1.5s later, which is how this test's first draft survived its own failing arm.
	const shownAfterAppScroll = await page.evaluate(() => new Promise<number>((done) => {
		const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window;
		w.addEventListener('scroll', () => requestAnimationFrame(() => requestAnimationFrame(() =>
			done(document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]').length))), { once: true });
		w.scrollTo(0, 900);
	}));
	expect(shownAfterAppScroll).toBe(0);
	// The control is alive, so the 0 above was a decision: a reader's wheel on the same frame shows it.
	const box = await page.locator('#preview').boundingBox();
	if (!box) throw new Error('preview frame has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 300);
	await shown(control(page, 'top'));
});

probe('Studio Compose: on a mouse the rail clears every slide delete button', async ({ page }) => {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	const host = page.locator('.cs-host');
	await expect(host.locator('.ProseMirror')).toBeVisible();
	const box = await host.boundingBox();
	if (!box) throw new Error('Compose has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 500);

	const up = control(page, 'top');
	await shown(up);
	const rail = await up.boundingBox();
	if (!rail) throw new Error('rail has no box');
	const deletes = await host.locator('.cs-sc-delete').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right).filter((r) => r > 0));
	expect(deletes.length).toBeGreaterThan(0);
	for (const right of deletes) expect(right).toBeLessThanOrEqual(rail.x - 4);
});

probe('@webkit-phone Studio Compose: on a phone the stack sits above the New slide button', async ({ page }) => {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await revealComposeStack(page);

	const up = control(page, 'top');
	const down = control(page, 'bottom');
	await shown(down);
	await expect(down).toHaveAttribute('data-layout', 'stack');
	const fab = await page.locator('[data-new-slide=fab]').boundingBox();
	const a = await up.boundingBox();
	const b = await down.boundingBox();
	if (!fab || !a || !b) throw new Error('missing a box');
	expect(b.width).toBeGreaterThanOrEqual(44);
	expect(overlaps(a, fab)).toBe(false);
	expect(overlaps(b, fab)).toBe(false);
	expect(b.y + b.height).toBeLessThanOrEqual(fab.y);
});

/** Wait until the pane holds still: its box and scrollTop unchanged across two animation frames. The Studio
 *  keeps laying out and scrolling for a moment after Compose appears (and after a click into it), and a test
 *  that reads a position or scrolls during that settling races it (seen 1 in 144: a `before` read mid-scroll;
 *  a pane resize dropping a just-shown control). A signal, not a sleep (HARD RULE #32). */
async function settled(host: Locator) {
	await expect
		.poll(() =>
			host.evaluate(
				(el) =>
					new Promise<boolean>((done) => {
						const sig = () => {
							const r = el.getBoundingClientRect();
							return `${r.width}x${r.height}@${el.scrollTop}`;
						};
						const a = sig();
						requestAnimationFrame(() => requestAnimationFrame(() => done(sig() === a)));
					}),
			),
		)
		.toBe(true);
}

async function openCompose(page: Page) {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	const host = page.locator('.cs-host');
	await expect(host.locator('.ProseMirror')).toBeVisible();
	await settled(host);
	const box = await host.boundingBox();
	if (!box) throw new Error('Compose has no box');
	return { host, box };
}

probe('@gecko Studio Compose: typing that scrolls the pane (spaces included) does not show the control', async ({ page }) => {
	const { host, box } = await openCompose(page);
	// The pointer rests on the pane, as it does while someone types: the hover path must still refuse a
	// scroll that typing caused. A click into the text is not reader scroll intent either. Click a paragraph
	// ALREADY in view: clicking the last one made Playwright scroll it into view under the hovering pointer
	// before the press (seen in Gecko, 6 of 20), a scroll no reader makes, which the hover path rightly counted.
	await host.locator('.ProseMirror p').first().click();
	await settled(host);
	await page.keyboard.press('ControlOrMeta+End');
	await settled(host);
	const before = await host.evaluate((el) => el.scrollTop);
	await page.keyboard.type('one two three ');
	for (let i = 0; i < 12; i++) await page.keyboard.press('Enter');
	await page.keyboard.type('four five ');
	// ONE read once the caret-follow scroll has moved the pane and two frames have passed (not a retrying count).
	await expect.poll(() => host.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
	const shownWhileTyping = await page.evaluate(() => new Promise<number>((done) =>
		requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]').length)))));
	expect(shownWhileTyping).toBe(0);
	// Alive, so the 0 was a decision: the reader's wheel on the same pane shows it.
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, -400);
	await shown(control(page, 'top'));
});

probe('@gecko Studio Compose: a scroll with no DOM event, under a resting pointer, shows the control', async ({ page }) => {
	// The shape of a scrollbar drag in an engine that sends no event for the press: the pointer is over the
	// pane, nobody typed, and the pane moves.
	const { host, box } = await openCompose(page);
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await host.evaluate((el) => {
		el.scrollTop = el.scrollHeight / 3;
	});
	await shown(control(page, 'top'));
});

probe('Studio Compose: a wheel over a shown button scrolls the pane under it', async ({ page }) => {
	// On Playwright's clock, paused before the wheel (below): the 1.5 s idle (lib/quick-scroll.ts IDLE_MS) cannot hide the
	// button between the wheel that shows it and the move onto it, however loaded the runner is.
	await page.clock.install();
	const { host, box } = await openCompose(page);
	// Aim at where the TOP rail button appears (lib/quick-scroll.ts: INSET 8, rail SIZE 28), so the wheel that
	// reveals it leaves the pointer on it. The precondition is a STATE, not a race against the 1.5s idle: the
	// button is shown, under the pointer and hovered, which holds it open. Under load the first draft lost that
	// race and wheeled the bare pane; its retry then wheeled DOWN onto the bottom button until the pane reached
	// the end, where that arrow hides by design. The top arrow stays wanted the whole way down.
	const gutter = await host.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth);
	const x = box.x + box.width - gutter - 8 - 14;
	const y = box.y + 8 + 14;
	const up = control(page, 'top');
	await pauseFrames(page);
	await page.mouse.move(x - 1, y);
	await page.mouse.wheel(0, 120);
	await expect(up).toHaveAttribute('data-state', 'shown');
	await page.mouse.move(x, y);
	expect(await up.evaluate((el) => el.matches(':hover')), 'the pointer rests on the shown button').toBe(true);
	await expect(up).toHaveAttribute('data-state', 'shown');
	const before = await host.evaluate((el) => el.scrollTop);
	await page.mouse.wheel(0, 300);
	await expect.poll(() => host.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
});

probe('Studio Compose: a resize while a button is hovered does not leave the control stuck on screen', async ({ page }) => {
	const { box } = await openCompose(page);
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 300);
	const up = control(page, 'top');
	await shown(up);
	await up.hover();
	await page.setViewportSize({ width: 1400, height: 900 });
	await expect(up).toHaveCount(0);
	const nb = await page.locator('.cs-host').boundingBox();
	if (!nb) throw new Error('Compose has no box');
	await page.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2);
	await page.mouse.wheel(0, 200);
	await shown(control(page, 'top'));
	// It must idle out again: before the fix the stale hover kept it shown indefinitely.
	await hidden(control(page, 'top'), 5000);
});

probe('@gecko Playground: typing in the editor, with the pointer resting on the preview, does not show the preview control', async ({ page }) => {
	await openPlayground(page);
	await page.locator('.pg-mode button, .pg-mode [role=tab]').nth(1).click();
	const editor = page.locator('#editor-host .cm-content');
	await expect(editor).toBeVisible();
	await editor.click();
	// Rest the pointer on the preview, the way a reader watches it while typing.
	const box = await page.locator('#preview').boundingBox();
	if (!box) throw new Error('preview frame has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.type(' typed');
	// The preview following the caret, done the way the app does it: a keystroke in the editor, then the preview
	// scrolled from script, in ONE task so no timing separates them. (The first draft waited for the app's own
	// follow, which did not always move the preview, and failed 8 times in 10.) The read comes after the
	// preview's scroll event and two frames, never a retrying count.
	const shownWhileTyping = await page.evaluate(
		() =>
			new Promise<number>((done) => {
				const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window;
				const typed = document.querySelector('#editor-host .cm-content') as HTMLElement;
				w.addEventListener(
					'scroll',
					() => requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]').length))),
					{ once: true },
				);
				typed.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
				w.scrollTo(0, w.scrollY + 600);
			}),
	);
	expect(shownWhileTyping).toBe(0);
	// Alive, so the 0 was a decision: the reader's wheel on the preview shows it.
	await page.mouse.wheel(0, 400);
	await shown(control(page, 'top'));
});

probe('@gecko Playground preview: a typing key inside the preview frame is not reader scroll intent', async ({ page }) => {
	await openPlayground(page);
	// The key is built from the FRAME's own KeyboardEvent, as a real key in the frame is: an `instanceof` check
	// against the top page's constructors misread it as a paging key, so the next app scroll showed the control.
	const shownAfterFrameKey = await page.evaluate(
		() =>
			new Promise<number>((done) => {
				const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window & typeof globalThis;
				w.addEventListener(
					'scroll',
					() => requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]').length))),
					{ once: true },
				);
				w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'a', bubbles: true }));
				w.scrollTo(0, w.scrollY + 600);
			}),
	);
	expect(shownAfterFrameKey).toBe(0);
	// A PAGING key inside the frame is reader intent, so the same app scroll after it shows the control.
	await page.evaluate(() => {
		const w = (document.getElementById('preview') as HTMLIFrameElement).contentWindow as Window & typeof globalThis;
		w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
		w.scrollTo(0, w.scrollY + 600);
	});
	await shown(control(page, 'top'));
});

probe('@gecko Studio Compose: a click into the text, then the app scrolling the pane, does not show the control', async ({ page }) => {
	const { host } = await openCompose(page);
	// Clicking into Compose makes the Studio scroll the active slide into view about 10 ms later. The pointer then
	// rests on the pane, and nobody has typed, so that app scroll used to pass the hover path. Here the app's scroll is
	// made from script 10 ms after the press, scheduled IN the page by the press itself: made from the test after
	// `click()` returned, it landed past the press's 1.2 s veto (INTENT_MS) when a loaded runner was slow to answer,
	// and the hover path then rightly counted it (5 runs in 10 on CI at 4 workers, desktop and Gecko, 2026-12-24).
	// WHEN THE CONTROL FIRST SHOWS is recorded by a MutationObserver, tagged with the phase: `app` from the press on, then
	// `reader` once the reader wheels the pane. The reader's wheel is the positive control: it must show the control, and
	// React commits in order, so a show the app scroll caused is recorded first. Counting buttons two frames after the app
	// scroll missed a show React had not committed yet: with the press veto off, 1 run in 14 still passed.
	await host.evaluate((el) => {
		const w = window as unknown as { __phase?: string; __firstShown?: string; __appScrolled?: boolean };
		w.__phase = 'app';
		w.__firstShown = undefined;
		w.__appScrolled = false;
		const shown = () => !!document.querySelector('[data-slot=quick-scroll][data-state=shown]');
		const mo = new MutationObserver(() => {
			if (!shown()) return;
			w.__firstShown = w.__phase;
			mo.disconnect();
		});
		mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
		const appScroll = () => {
			el.addEventListener('scroll', () => requestAnimationFrame(() => requestAnimationFrame(() => (w.__appScrolled = true))), { once: true });
			el.scrollTop = el.scrollTop + 700;
		};
		// From the press, the veto's own clock (`notePress` stamps it on `pointerdown`), not the click after the release.
		document.addEventListener('pointerdown', () => setTimeout(appScroll, 10), { capture: true, once: true });
	});
	await host.locator('.ProseMirror p').first().click();
	type W = { __phase?: string; __firstShown?: string; __appScrolled?: boolean };
	await expect.poll(() => page.evaluate(() => !!(window as unknown as W).__appScrolled), { message: 'the app scroll after the press landed' }).toBe(true);
	await page.evaluate(() => ((window as unknown as W).__phase = 'reader'));
	await page.mouse.wheel(0, 200);
	await expect.poll(() => page.evaluate(() => (window as unknown as W).__firstShown), { message: "the reader's wheel showed the control" }).toBeDefined();
	expect(await page.evaluate(() => (window as unknown as W).__firstShown), 'the control first showed for the app scroll').toBe('reader');
});

probe('@gecko Studio Compose: a press on an overlay scrollbar, then the drag, shows the control', async ({ page }) => {
	const { host } = await openCompose(page);
	// Headless browsers draw no scrollbar gutter, like an overlay bar (macOS by default): the press lands on the
	// scroller itself, inside its right edge. It must read as a press on the bar, not a click into content,
	// which would veto the hover path for the drag that follows (the card grader's final-round finding). The
	// pointer is never moved onto the pane, so only the press can make this scroll count.
	await host.evaluate((el) => {
		const r = el.getBoundingClientRect();
		el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.right - 6, clientY: r.top + r.height / 2 }));
		el.scrollTop = el.scrollTop + 700;
	});
	// A POSITIVE outcome waits for the state: a one-shot read two frames later raced React's render in Gecko
	// (1 in 120 under load) and read 0 for a control about to show.
	await shown(control(page, 'top'));
});

probe('@gecko Studio Compose: a press on the overlay scrollbar of a bordered pane still counts as on the bar', async ({ page }) => {
	const { host } = await openCompose(page);
	// A border widens offsetWidth - clientWidth, which once read as a scrollbar gutter and switched the overlay
	// band off (card grader, final round). Give the pane a border, then press inside its right edge as the
	// overlay-bar test does.
	await host.evaluate((el) => {
		(el as HTMLElement).style.border = '3px solid transparent';
	});
	await settled(host);
	await host.evaluate((el) => {
		const r = el.getBoundingClientRect();
		el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.right - 9, clientY: r.top + r.height / 2 }));
		el.scrollTop = el.scrollTop + 700;
	});
	await shown(control(page, 'top'));
});

/**
 * Hold ResizeObserver callbacks until `release` runs: `first` holds each observer's first callback, `pane` holds every
 * callback of an observer that watches `.cs-host` alone. Every Compose observer of `.cs-host` also watches a second
 * element (the editor, or the last slide once one exists, which `revealInCompose`'s scrollHeight wait guarantees), so
 * the one watching `.cs-host` alone is the control's own.
 */
async function holdResizes(page: Page, mode: 'first' | 'pane') {
	await page.addInitScript((mode) => {
		const Native = window.ResizeObserver;
		let holding = true;
		const held: Array<() => void> = [];
		(window as unknown as { __releaseResizes: () => number }).__releaseResizes = () => {
			holding = false;
			const n = held.length;
			for (const f of held.splice(0)) f();
			return n;
		};
		window.ResizeObserver = class extends Native {
			private watched: Element[] = [];
			constructor(cb: ResizeObserverCallback) {
				let first = true;
				super((entries, obs) => {
					const hold = mode === 'first' ? first : this.watched.length === 1 && this.watched[0].classList.contains('cs-host');
					first = false;
					if (holding && hold) held.push(() => cb(entries, obs));
					else cb(entries, obs);
				});
			}
			observe(el: Element, opts?: ResizeObserverOptions) {
				this.watched.push(el);
				super.observe(el, opts);
			}
		};
	}, mode);
}

/** Frames to watch the control after the held callbacks are released (`revealThenRelease`). */
const RELEASE_FRAMES = 30;

/**
 * Open Compose, run `before` on its pane, reveal the control with a touch scroll, release the held callbacks, and return
 * the fewest down buttons mounted in the frames that follow. A drop UNMOUNTS the buttons, so the claim is "still mounted",
 * never "still shown": a shown control hides itself after IDLE_MS (1.5 s) without a scroll, which is correct, and on a
 * slow runner the reveal, the release and the read took longer than that. Asserting `shown` failed 5 to 9 in 20 there
 * with `Received: "hidden"` (Studio e2e nightly dispatches 50437627427 on main and 50437629483 on this fix), a race with
 * the clock, not the drop. The count is read on every frame for RELEASE_FRAMES frames after the release, and the least
 * count is returned: the unmount a drop causes commits a few frames after the callback (two frames was too soon, and the
 * failing arm on main's code passed), and a control that is ever unmounted in that window was dropped.
 */
async function revealThenRelease(page: Page, before?: (host: Locator) => Promise<void>) {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await page.getByRole('button', { name: /^Compose/ }).first().click();
	const host = page.locator('.cs-host');
	await expect(host.locator('.ProseMirror')).toBeVisible();
	await expect.poll(() => host.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(200);
	await before?.(host);
	await host.evaluate((el) => {
		el.dispatchEvent(new Event('touchstart', { bubbles: true }));
		el.scrollTop = el.scrollHeight / 3;
	});
	const down = control(page, 'bottom');
	await shown(down);
	const [released, mounted] = await page.evaluate(
		(frames) => {
			const n = (window as unknown as { __releaseResizes: () => number }).__releaseResizes();
			const count = () => document.querySelectorAll('[data-slot=quick-scroll][data-dir=bottom]').length;
			return new Promise<[number, number]>((done) => {
				let least = count();
				let left = frames;
				const tick = () => {
					least = Math.min(least, count());
					if (--left > 0) requestAnimationFrame(tick);
					else done([n, least]);
				};
				requestAnimationFrame(tick);
			});
		},
		RELEASE_FRAMES,
	);
	expect(released).toBeGreaterThan(0);
	return mounted;
}

// A ResizeObserver calls back once right after `observe()` with the box unchanged. The control took that for a resize
// and unmounted itself, so when the callback arrived late (a loaded machine) it removed a control the reader had just
// revealed: quick-scroll:91 failed about 1 run in 190 under 4 workers, on main and on #2988 alike. Here every
// observer's first callback is held until the control is shown, then released: the control must stay.
probe('@webkit-phone @crosswidth a late first ResizeObserver callback does not drop a revealed control', async ({ page }) => {
	await holdResizes(page, 'first');
	expect(await revealThenRelease(page), 'the late callback dropped (unmounted) the revealed control').toBe(1);
});

// The same late delivery, for a box that DID change before the reveal. The control drops itself when the pane's box
// changes, so it is never left at an old box; it compared against the box at `observe()`, not the box it was placed
// in. On a loaded machine the pane settles narrower after the observer starts (Compose at 1440: 720 px at `observe()`,
// 662 px by its first callback), the reveal places the control in the new box, and that callback, arriving after the
// reveal, read "changed" and dropped it. The test above hid this: releasing every observer at once also let Compose
// scroll the pane, and that scroll re-revealed the control while the touch was still within INTENT_MS. Under load the
// release came later, nothing re-revealed it, and it was gone (3 to 8 in 20 under 4 workers on desktop). Here only the
// control's own observer is held while the pane narrows by 40 px and the reader reveals the control; Compose's
// observers run as usual, so nothing can scroll the control back.
probe('@webkit-phone @crosswidth a late callback for a box that changed before the reveal does not drop the control', async ({ page }) => {
	await holdResizes(page, 'pane');
	const mounted = await revealThenRelease(page, async (host) => {
		const [was, now] = await host.evaluate((el) => {
			const w = el.getBoundingClientRect().width;
			(el as HTMLElement).style.maxWidth = `${w - 40}px`;
			return [w, el.getBoundingClientRect().width];
		});
		expect(now).toBeLessThan(was);
	});
	expect(mounted, 'the late callback dropped (unmounted) the control placed in the new box').toBe(1);
});

// ── THE STUDIO EDITORS' END IS THE LAST SLIDE'S TOP ─────────────────────────────────────────────────────────────────────
// Owner, 2026-12-18: "clicking on the scroll to the end button over shoots instead of showing the top of the last slide".
// Both editors scroll past their content on purpose (#1290, #1301): CodeMirror's `scrollPastEnd()` and Compose's bottom
// padding. A jump to `scrollHeight` landed in that give: Source showed its blank last line with the last heading 106 to
// 341 px above the pane, Compose stopped with the last slide's top 46 to 223 px off (the failing arm, every project
// below). Each editor now names its end (QuickScroll `endAt`), Compose sizes its give so that end can reach the top, and
// the jump lands the last slide's first line (Source) or box (Compose) at the pane's top.
//
// Tags: desktop and phone (`@crosswidth`); a touchscreen at 1440, 820 and 390, which gets the stack (`@parity`:
// desktop-touch, tablet-touch, mobile-touch); WebKit at an iPad's landscape box (`@webkit-tablet`). The jump's landing
// is read once the control says the jump is over (`data-quick-scroll-jump` gone: re-aims included), never after a wait.

type Mode = 'source' | 'compose';
const SLIDES = 14;
const DECK = `---\npalette: indaco\n---\n\n${Array.from({ length: SLIDES }, (_, i) => {
	const n = i + 1;
	return `## Heading ${n}\n\nSlide ${n} opens with a sentence long enough to wrap on a phone, so the pane runs well past two screens.\n\n- First point on slide ${n}\n- Second point on slide ${n}\n- Third point on slide ${n}\n\nA closing line for slide ${n}.`;
}).join('\n\n---\n\n')}\n`;
const LAST_HEADING = `## Heading ${SLIDES}`;
/** How far from the pane's top the last slide may land, px: the kernel's EDGE_SLOP (lib/quick-scroll.ts). */
const TOLERANCE = 4;
type PaneWindow = Window & { __qsPane: (mode: Mode) => HTMLElement };

async function openEditor(page: Page, mode: Mode, deck = DECK) {
	await page.addInitScript((deck) => {
		localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck));
		// The element that scrolls the pane under test: Compose's host; in Source, `.cm-scroller`, or its host when the
		// editor grows to its content (QuickScroll follows whichever moves).
		(window as unknown as PaneWindow).__qsPane = (m) => {
			if (m === 'compose') return document.querySelector('#studio-pane-editor .cs-host') as HTMLElement;
			const s = document.querySelector('#studio-pane-editor .cm-scroller') as HTMLElement;
			return s.scrollHeight > s.clientHeight + 1 ? s : (s.closest('.cm-editor')?.parentElement as HTMLElement);
		};
	}, deck);
	await gotoStudio(page);
	if (mode === 'source') {
		const source = page.getByLabel('Deck source');
		if (!(await source.isVisible())) await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(source).toBeVisible();
	} else {
		const compose = page.locator('#studio-pane-editor .cs-host .ProseMirror');
		if (!(await compose.isVisible())) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
		await expect(compose).toBeVisible();
		await expect(page.locator('#studio-pane-editor .ProseMirror > .cs-slide')).toHaveCount(SLIDES);
	}
	await expect.poll(() => page.evaluate((m) => {
		const el = (window as unknown as PaneWindow).__qsPane(m);
		return !!el && el.scrollHeight > el.clientHeight * 2;
	}, mode)).toBe(true);
}

/** Where the last slide's top sits against the pane's top, px (positive: below it). */
function lastSlideOffset(page: Page, mode: Mode) {
	return page.evaluate(([m, heading]) => {
		const el = (window as unknown as PaneWindow).__qsPane(m);
		const top = el.getBoundingClientRect().top + el.clientTop;
		const last = m === 'compose'
			? [...document.querySelectorAll('#studio-pane-editor .ProseMirror > .cs-slide')].pop()
			: [...document.querySelectorAll('#studio-pane-editor .cm-line')].find((l) => l.textContent === heading);
		return { offset: last ? Math.round(last.getBoundingClientRect().top - top) : null, scrollTop: Math.round(el.scrollTop), max: el.scrollHeight - el.clientHeight };
	}, [mode, LAST_HEADING] as const);
}

/** Reveal the control as a reader does on any pointer (a touch on the pane, then the pane moving: to a quarter of the way
 *  down, or 1 px from where it is), press "Jump to bottom", and wait until the jump is over: its flight attribute gone and
 *  the pane moved. */
async function pressDown(page: Page, mode: Mode, reveal: 'quarter' | 'nudge') {
	const from = (await engageWhenShown(page, 'bottom', () =>
		page.evaluate(([m, how]) => {
			const el = (window as unknown as PaneWindow).__qsPane(m);
			// A FINGER'S SCROLL: a touch, the scroll, and touch moves while it travels. The spec sent only the touch, so the
			// reveal counted the scroll as the reader's only if its event came within INTENT_MS (1.2 s) of that touch, and on
			// a loaded WebKit runner Source's scroll event came later: "never showed", 2 runs in 100 on webkit-tablet (Studio
			// e2e nightly dispatch 50477796664). A finger keeps sending touchmove, which reveals the control itself
			// (QuickScroll's `nudge`), so the touch moves follow the scroll's own event here.
			el.dispatchEvent(new Event('touchstart', { bubbles: true }));
			el.scrollTop = how === 'quarter' ? Math.round(el.scrollHeight / 4) : el.scrollTop + 1;
			return new Promise<number>((done) =>
				el.addEventListener(
					'scroll',
					() => {
						el.dispatchEvent(new Event('touchstart', { bubbles: true }));
						el.dispatchEvent(new Event('touchmove', { bubbles: true }));
						done(el.scrollTop);
					},
					{ once: true },
				),
			);
		}, [mode, reveal] as const),
	)) as number;
	const down = control(page, 'bottom');
	await down.click();
	await expect.poll(() => page.evaluate(([m, start]) => {
		const el = (window as unknown as PaneWindow).__qsPane(m);
		return !el.hasAttribute('data-quick-scroll-jump') && Math.abs(el.scrollTop - start) > 1;
	}, [mode, from] as const)).toBe(true);
}

/** Jump to bottom from a quarter of the way down, and return where the last slide landed. */
async function jumpToEnd(page: Page, mode: Mode) {
	await pressDown(page, mode, 'quarter');
	const at = await lastSlideOffset(page, mode);
	test.info().annotations.push({ type: 'landed', description: JSON.stringify({ mode, viewport: page.viewportSize(), ...at }) });
	return at;
}

for (const mode of ['source', 'compose'] as const) {
	probe(`@crosswidth @parity @webkit-tablet Studio ${mode}: "Jump to bottom" puts the last slide's top at the pane's top`, async ({ page }) => {
		await openEditor(page, mode);
		const at = await jumpToEnd(page, mode);
		expect(at.offset, 'the last slide is drawn').not.toBeNull();
		expect(Math.abs(at.offset as number), `the last slide's top against the pane's top (scrollTop ${at.scrollTop} of ${at.max})`).toBeLessThanOrEqual(TOLERANCE);
		// At its end the down arrow goes, as at any pane's bottom.
		await hidden(control(page, 'bottom'));
	});
}

// A rail pick starts Source's framing (Editor.tsx `frameSlide`): for 3 s it scrolls the picked slide's caret back into view
// whenever the visual viewport resizes (a tablet's keyboard rising, iOS Safari's toolbar collapsing as the page scrolls),
// until the author takes over with a wheel, a tap or a key ON THE EDITOR. QuickScroll's buttons live in `document.body`, so
// a press on one is none of those (followups.d/3677). The order that reaches it: the control is already shown, the pointer
// rests on "Jump to bottom" (which holds it open), a slide is picked on the rail, and the button is pressed. A jump is the
// author's gesture: it must hold.
probe('@crosswidth @webkit-tablet Studio source: "Jump to bottom" right after a rail pick is not pulled back to the picked slide', async ({ page }) => {
	// The framing ends itself 3 s after the pick (Editor.tsx `frameSlide`). A loaded runner can spend that long between the
	// pick and the resize below, and then this test would pass with the fix removed (maker-checker on #4301). Hold that one
	// timer open: a 3000 ms timeout never fires here, so the framing is live when the resize comes, however slow the run.
	await page.addInitScript(() => {
		const native = window.setTimeout;
		window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
			ms === 3000 ? native(() => {}, 2 ** 31 - 1) : native(fn, ms, ...rest)) as typeof window.setTimeout;
	});
	await openEditor(page, 'source');
	const rail = page.locator('nav[aria-label="Slide navigator"] button[data-unit]');
	test.skip(!(await rail.first().isVisible()), 'no slide rail at this width');
	const from = (await engageWhenShown(page, 'bottom', () =>
		page.evaluate(() => {
			const el = (window as unknown as PaneWindow).__qsPane('source');
			// A finger's scroll, as in `pressDown`: the touch moves follow the scroll's own event.
			el.dispatchEvent(new Event('touchstart', { bubbles: true }));
			el.scrollTop = Math.round(el.scrollHeight / 4);
			return new Promise<number>((done) =>
				el.addEventListener(
					'scroll',
					() => {
						el.dispatchEvent(new Event('touchstart', { bubbles: true }));
						el.dispatchEvent(new Event('touchmove', { bubbles: true }));
						done(el.scrollTop);
					},
					{ once: true },
				),
			);
		}),
	)) as number;
	const down = control(page, 'bottom');
	await down.hover();
	// The pick, from the rail, with the pointer still resting on the button: a click() on the rail's own element.
	await rail.nth(1).evaluate((b) => (b as HTMLElement).click());
	await expect.poll(() => page.evaluate(() => {
		const s = document.querySelector('#studio-pane-editor .cm-scroller')?.getBoundingClientRect();
		const l = [...document.querySelectorAll('#studio-pane-editor .cm-line')].find((e) => e.textContent === '## Heading 2')?.getBoundingClientRect();
		return !!s && !!l && l.top >= s.top - 1 && l.bottom <= s.bottom + 1;
	}), 'the pick framed slide 2').toBe(true);
	await engageWhenShown(page, 'bottom');
	await down.click();
	await expect.poll(() => page.evaluate((start) => {
		const el = (window as unknown as PaneWindow).__qsPane('source');
		return !el.hasAttribute('data-quick-scroll-jump') && Math.abs(el.scrollTop - start) > 1;
	}, from)).toBe(true);
	expect(Math.abs((await lastSlideOffset(page, 'source')).offset ?? Number.POSITIVE_INFINITY), 'landed on the last slide').toBeLessThanOrEqual(TOLERANCE);
	// The visual viewport resizes, as the browser would, inside the framing's 3 s; read once its check has run (a
	// measure, then the frame after: three frames).
	await page.evaluate(() => {
		window.visualViewport?.dispatchEvent(new Event('resize'));
		return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
	});
	const after = await lastSlideOffset(page, 'source');
	test.info().annotations.push({ type: 'after-resize', description: JSON.stringify(after) });
	expect(Math.abs(after.offset ?? Number.POSITIVE_INFINITY), `pulled back to scrollTop ${after.scrollTop}`).toBeLessThanOrEqual(TOLERANCE);
});

// ── A LAST SLIDE TALLER THAN THE PANE ────────────────────────────────────────────────────────────────────
// Maker-checker on #4301. A long last slide (an appendix, a big code block): the first press shows its top, the down arrow
// stays, and the second shows its bottom at the pane's bottom, never the give past it.

const TALL_DECK = DECK.replace(
	`A closing line for slide ${SLIDES}.`,
	`${Array.from({ length: 40 }, (_, i) => `- Appendix line ${i + 1} on the last slide`).join('\n')}\n\nA closing line for slide ${SLIDES}.`,
);

for (const mode of ['source', 'compose'] as const) {
	probe(`@crosswidth @webkit-tablet Studio ${mode}: a last slide taller than the pane shows its top, then its bottom, never the give`, async ({ page }) => {

		await page.addInitScript(() => {
			const log: unknown[] = [];
			(window as unknown as { __qsLog: unknown[] }).__qsLog = log;
			const lastBox = (el: Element) => {
				const pm = el.querySelector(':scope > .ProseMirror');
				const last = pm ? pm.lastElementChild : [...el.querySelectorAll('.cm-line')].find((l) => /^A closing line for slide/.test(l.textContent ?? ''));
				if (!last) return null;
				const r = last.getBoundingClientRect();
				const shift = el.scrollTop - (el.getBoundingClientRect().top + el.clientTop);
				return { top: r.top + shift, bottom: r.bottom + shift };
			};
			const snap = (el: Element, why: string) => {
				const st = el.scrollTop, sh = el.scrollHeight, ch = el.clientHeight, b = lastBox(el);
				let end: number | null = null;
				if (b) {
					const max = Math.max(0, sh - ch), clamp = (y: number) => Math.min(max, Math.max(0, Math.round(y)));
					end = b.bottom - b.top > ch + 4 && st >= clamp(b.top) - 4 ? clamp(b.bottom - ch) : clamp(b.top);
				}
				log.push({ t: Math.round(performance.now()), why, st, sh, ch, top: b && +b.top.toFixed(1), bottom: b && +b.bottom.toFixed(1), end, atBottom: end === null ? null : st >= end - 4, jump: el.getAttribute('data-quick-scroll-jump') });
			};
			document.addEventListener('scroll', (e) => {
				const el = e.target as Element;
				if (el instanceof Element && (el.classList.contains('cs-host') || el.classList.contains('cm-scroller'))) snap(el, 'scroll');
			}, { capture: true, passive: true });
			new MutationObserver((rs) => {
				for (const r of rs) {
					const el = r.target as Element;
					if (r.attributeName === 'data-state' && el.getAttribute('data-slot') === 'quick-scroll') log.push({ t: Math.round(performance.now()), btn: el.getAttribute('data-dir'), state: el.getAttribute('data-state') });
					if (r.attributeName === 'data-quick-scroll-jump') snap(el, `jump:${el.getAttribute('data-quick-scroll-jump')}`);
				}
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-state', 'data-quick-scroll-jump'] });
			const ro = new ResizeObserver((es) => { for (const e of es) log.push({ t: Math.round(performance.now()), resize: String((e.target as Element).className).slice(0, 24), h: Math.round(e.contentRect.height) }); });
			const watch = () => { const last = document.querySelector('#studio-pane-editor .ProseMirror')?.lastElementChild; if (last) ro.observe(last); };
			document.addEventListener('DOMContentLoaded', () => setInterval(watch, 500));
		});
		try {
		await openEditor(page, mode, TALL_DECK);
		const first = await jumpToEnd(page, mode);
		expect(Math.abs(first.offset ?? Number.POSITIVE_INFINITY), 'first press: its top at the pane top').toBeLessThanOrEqual(TOLERANCE);
		await pressDown(page, mode, 'nudge');
		const gap = await page.evaluate(([m, closing]) => {
			const el = (window as unknown as PaneWindow).__qsPane(m);
			const paneBottom = el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
			const end = m === 'compose'
				? [...document.querySelectorAll('#studio-pane-editor .ProseMirror > .cs-slide')].pop()
				: [...document.querySelectorAll('#studio-pane-editor .cm-line')].find((l) => l.textContent === closing);
			return end ? Math.round(paneBottom - end.getBoundingClientRect().bottom) : null;
		}, [mode, `A closing line for slide ${SLIDES}.`] as const);
		expect(gap, 'second press: its end at the pane bottom').not.toBeNull();
		expect(Math.abs(gap as number)).toBeLessThanOrEqual(TOLERANCE);
		await hidden(control(page, 'bottom'));
		} finally {
			const log = await page.evaluate(() => (window as unknown as { __qsLog?: unknown[] }).__qsLog ?? []).catch(() => ['page gone']);
			const ends = await page.evaluate(() => [...document.querySelectorAll('.cs-host, .cm-scroller')].map((el) => ({ cls: el.className.slice(0, 20), st: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight }))).catch(() => null);
			await test.info().attach('qs-log', { body: JSON.stringify({ ends, log }, null, 1), contentType: 'application/json' });
			if (test.info().status !== test.info().expectedStatus) console.log('QSLOG ' + JSON.stringify({ ends, log: (log as unknown[]).slice(-60) }));
		}
	});
}
