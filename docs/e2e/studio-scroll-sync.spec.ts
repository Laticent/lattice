import type { CDPSession, Locator, Page } from '@playwright/test';
import { engageWhenShown } from './quick-scroll-reveal';
import { expect, gotoStudio, isPhone, test, typeDeck } from './studio-fixture';

// ONE OWNER OF THE CURRENT SLIDE, AND EVERY PANE FOLLOWS IT BOTH WAYS (engineering/decisions/2026-12-18-reader-scroll-moves-the-focus.md).
//
// The owner (2026-12-18): "when we swipe or scroll the preview my expectation is that the slide shown in the preview
// triggers scrolling to that slide in the source and compose view. and vice versa." Before the fix an editor reported only
// its caret to the Fuoco hub, so a reader's scroll of Source or Compose moved nothing: wheel Compose to slide 13 and the
// preview stayed on 8, and the jump to the end of either editor left the preview on 1. Each test here samples the slide
// counter on every frame and asserts it changes once per crossing, never back (no bounce).
//
// Tags: `@parity` runs desktop-touch, tablet-touch and mobile-touch; `@crosswidth` keeps desktop and adds mobile; the
// two WebKit tags add the iPhone and iPad-landscape projects (playwright.config.ts).

const N = 14;
const para = (n: number, k: number) => `Paragraph ${k} of slide ${n} holds enough words to wrap a little on a phone and give the slide some height in both editors.`;
const DECK = `${Array.from({ length: N }, (_, i) => `# Heading ${i + 1}\n\n${[1, 2, 3, 4].map((k) => para(i + 1, k)).join('\n\n')}`).join('\n\n---\n\n')}\n`;

const COMPOSE = 'Compose — rich editor';
const SOURCE = 'Markdown source';
const SOURCE_SCROLLER = '#studio-pane-editor .cm-scroller';
const COMPOSE_SCROLLER = '#studio-pane-editor .cs-host';
/** Where the reading line sits under a pane's top edge, and how far past a boundary it must go before the slide changes
 *  (lib/fuoco/read.ts READ_LINE, READ_HYSTERESIS). */
const READ_LINE = 40;
const READ_HYSTERESIS = 16;

type Pane = 'source' | 'compose';

/** The slide the Studio's counter shows, or 0 when no counter is on screen (a phone showing an editor). Installed in the
 *  page before it loads (`open`), so the per-frame sampler and the spec read it the same way. */
function installCounter(): void {
	const w = window as unknown as { __counter: () => number };
	w.__counter = () => {
		for (const e of document.querySelectorAll('button, span, div')) {
			const m = /^(?:Slide\s+)?(\d+)\s*\/\s*(\d+)$/.exec(e.textContent?.trim() ?? '');
			if (m && (e as HTMLElement).offsetParent !== null) return Number(m[1]);
		}
		return 0;
	};
}
const counter = (page: Page) => page.evaluate(() => (window as unknown as { __counter: () => number }).__counter());

/** Record every change of the counter, once a frame, from now on. Read with `samples`. */
async function sampleCounter(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __slides: number[]; __sampling?: boolean; __counter: () => number };
		w.__slides = [];
		if (w.__sampling) return;
		w.__sampling = true;
		const tick = () => {
			const n = w.__counter();
			if (n && w.__slides[w.__slides.length - 1] !== n) w.__slides.push(n);
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
}
const samples = (page: Page) => page.evaluate(() => (window as unknown as { __slides: number[] }).__slides.slice());

/** No bounce: after the first value the counter only moves one way, and never returns to a value it left. */
function expectNoBounce(seen: number[], dir: 1 | -1): void {
	for (let i = 1; i < seen.length; i++) expect(Math.sign(seen[i] - seen[i - 1]), `the counter went ${seen.join(' → ')}`).toBe(dir);
}

/** A signal, not a sleep: the pane's scrollTop held still across two frames (a touch drag's scroll lands a frame or more
 *  after the finger lifts). */
const scrollStill = (scroller: Locator) =>
	expect
		.poll(() =>
			scroller.evaluate(
				(el) =>
					new Promise<boolean>((done) => {
						const a = el.scrollTop;
						requestAnimationFrame(() => requestAnimationFrame(() => done(el.scrollTop === a)));
					}),
			),
		)
		.toBe(true);

/** A signal, not a sleep: the next two frames have run (the hub delivers on the frame lane). */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function show(page: Page, name: string): Promise<void> {
	const b = page.getByRole('button', { name, exact: true }).first();
	if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
}
async function openPane(page: Page, pane: Pane): Promise<Locator> {
	await show(page, pane === 'source' ? SOURCE : COMPOSE);
	const scroller = page.locator(pane === 'source' ? SOURCE_SCROLLER : COMPOSE_SCROLLER).first();
	await expect(scroller).toBeVisible();
	return scroller;
}
/** The preview, on screen: a phone shows one pane at a time. */
async function previewShown(page: Page): Promise<void> {
	if (isPhone(page)) await show(page, 'Preview');
}

/** The Studio on the 14-slide deck, on slide 1, with both editors' tops on screen and nothing focused. Loading a deck puts
 *  the caret at its end, so the caret goes to the start first. */
async function open(page: Page): Promise<void> {
	await page.addInitScript(installCounter);
	await gotoStudio(page);
	await typeDeck(page, DECK);
	if (isPhone(page)) await show(page, SOURCE);
	// The caret to the start as the author's own selection (a Ctrl+Home is Meta+Up on an iPhone): CodeMirror's view, as
	// studio-pane-sync.spec.ts reads it.
	await expect(page.locator('.cm-content')).toBeVisible();
	await page.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror keeps its view on the content element.
		const v = (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
		v.dispatch({ selection: { anchor: 0 }, scrollIntoView: true, userEvent: 'select' });
	});
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await previewShown(page);
	await expect.poll(() => counter(page)).toBe(1);
}

/** The heading (as a slide number) whose slide holds the pane's reading line, read from the pane's own DOM. */
const slideAtLine = (scroller: Locator, pane: Pane, line = READ_LINE) =>
	scroller.evaluate(
		(el, { pane, line }) => {
			const top = el.getBoundingClientRect().top + line;
			const heads = pane === 'source' ? [...el.querySelectorAll('.cm-line')].filter((l) => /^# Heading \d+$/.test(l.textContent ?? '')) : [...el.querySelectorAll('.ProseMirror > .cs-slide')];
			let at = 1;
			for (const h of heads) {
				const n = pane === 'source' ? Number(/\d+/.exec(h.textContent ?? '')?.[0]) : heads.indexOf(h) + 1;
				if (h.getBoundingClientRect().top <= top) at = n;
			}
			return at;
		},
		{ pane, line },
	);
/** `slideAtLine`, for a pane scrolled anywhere: CodeMirror renders only the lines near its view, so a heading far above
 *  it is not in the DOM. Source reads the line at the reading line from CodeMirror's own view and counts the headings
 *  above it in the document; Compose renders every slide, so its DOM answer stands. */
const slideAtLineInDoc = (scroller: Locator, pane: Pane, line = READ_LINE) =>
	pane === 'compose'
		? slideAtLine(scroller, pane, line)
		: scroller.evaluate((el, line) => {
				// biome-ignore lint/suspicious/noExplicitAny: CodeMirror keeps its view on the content element.
				const v = (document.querySelector('.cm-content') as any)?.cmTile?.root?.view;
				const block = v.lineBlockAtHeight(el.getBoundingClientRect().top + line - v.documentTop);
				return Math.max(1, (v.state.doc.sliceString(0, block.to).match(/^# Heading \d+$/gm) ?? []).length);
			}, line);
let cdp: CDPSession | null = null;
const engine = (page: Page) => page.context().browser()?.browserType().name() ?? '';
/** The reader scrolls `scroller` by `dy` px, by the realest input the engine lets a test send:
 *   - Chromium with a touchscreen: a finger drag through DevTools touch points (real touch events, real compositor scroll);
 *   - a mouse: the wheel;
 *   - WebKit with a touchscreen, which has neither DevTools input nor a wheel in Playwright: a dispatched `touchstart` and
 *     `touchmove` (what lib/reader-intent.ts reads as intent) and a script scroll. EMULATION: a real iPhone's finger scroll is
 *     UNVERIFIED by this run (HARD RULE #23). */
async function readerScroll(page: Page, scroller: Locator, dy: number): Promise<void> {
	const box = await scroller.boundingBox();
	if (!box) throw new Error('the pane has no box');
	const x = box.x + box.width / 2;
	const touch = !!test.info().project.use.hasTouch;
	if (touch && engine(page) === 'chromium') {
		cdp ??= await page.context().newCDPSession(page);
		const y0 = box.y + box.height * 0.6;
		const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) => cdp?.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 8, radiusY: 8, force: 1 }] });
		await send('touchStart', y0);
		for (let i = 1; i <= 4; i++) await send('touchMove', y0 - (dy * i) / 4);
		// The finger rests before it lifts, so the drag ends without a fling: the step is exactly `dy`.
		for (let i = 0; i < 3; i++) await send('touchMove', y0 - dy);
		await send('touchEnd', y0 - dy);
		await scrollStill(scroller);
	} else if (touch) {
		await scroller.evaluate((el, dy) => {
			el.dispatchEvent(new Event('touchstart', { bubbles: true }));
			el.dispatchEvent(new Event('touchmove', { bubbles: true }));
			el.scrollTop += dy;
		}, dy);
	} else {
		await page.mouse.move(x, box.y + box.height / 2);
		await page.mouse.wheel(0, dy);
	}
	await frames(page);
}

/** Scroll the pane down in reader steps until the reading line is past slide `n`'s top by more than the hysteresis, and
 *  return the slide the line is on. Usually `n`; a touch drag on a loaded machine can carry a step past a whole slide
 *  (seen under 4 workers: 9 → 11), so the spec asserts the preview shows the slide the line REACHED, which is the
 *  product's promise, not the harness's step size. */
async function readDownTo(page: Page, scroller: Locator, pane: Pane, n: number): Promise<number> {
	for (let i = 0; i < 200 && (await slideAtLine(scroller, pane, READ_LINE - READ_HYSTERESIS - 1)) < n; i++) await readerScroll(page, scroller, 70);
	const at = await slideAtLine(scroller, pane);
	expect(at).toBeGreaterThanOrEqual(n);
	expect(at).toBeLessThan(N);
	return at;
}

test.afterEach(() => {
	cdp = null;
});

for (const pane of ['source', 'compose'] as const) {
	test(`@parity @crosswidth @webkit-phone @webkit-tablet a reader's scroll of ${pane} moves the preview to the slide at the reading line, once per crossing`, async ({ page }) => {
		await open(page);
		const scroller = await openPane(page, pane);
		await sampleCounter(page);
		const at = await readDownTo(page, scroller, pane, 9);
		await previewShown(page);
		await expect.poll(() => counter(page)).toBe(at);
		await frames(page);
		const seen = await samples(page);
		// On a wide box the counter is on screen the whole way: it walked 1 → 9 and never stepped back.
		if (!isPhone(page)) {
			expect(seen[seen.length - 1]).toBe(at);
			expectNoBounce(seen, 1);
		}
		// The caret did not move: the editor's own active slide is still the first.
		if (pane === 'compose') expect(await page.locator('#studio-pane-editor .cs-slide-active').count()).toBeLessThanOrEqual(1);
	});

	test(`@parity @crosswidth @webkit-phone @webkit-tablet the jump to the end of ${pane} moves the preview to the last slide`, async ({ page }) => {
		await open(page);
		const scroller = await openPane(page, pane);
		// The control shows for a reader's scroll; then its bottom button jumps. The sampler starts first: the control hides
		// 1.5 s after the last scroll (IDLE_MS), so nothing else stands between it showing and the press.
		await sampleCounter(page);
		await readerScroll(page, scroller, 200);
		const bottom = page.locator('[data-slot=quick-scroll][data-dir=bottom]');
		await expect(bottom).toBeVisible();
		const from = await scroller.evaluate((el) => el.scrollTop);
		await bottom.click();
		// The jump lands with the last slide at the pane's top (#4301), not at the end of the room below it: wait for the
		// control to say it has landed (`data-quick-scroll-jump` gone, re-aims included), below where the press was made.
		// A still scrollTop is not that signal: Source's first landing uses CodeMirror's estimated heights, and the re-aim
		// comes 150 ms after the scroll stops. Read still, the jump was still in flight in 18 of 60 runs under load, and in 6
		// a phone switched to the preview with the reading line on slide 7, 12 or 13 (HARD RULE #32, F3).
		await expect.poll(() => scroller.evaluate((el, from) => !el.hasAttribute('data-quick-scroll-jump') && el.scrollTop > from + 1, from)).toBe(true);
		await previewShown(page);
		await expect.poll(() => counter(page)).toBe(N);
		if (!isPhone(page)) expectNoBounce(await samples(page), 1);
	});

	test(`@parity @crosswidth @webkit-tablet a reader who takes over a jump mid-flight in ${pane} moves the preview with their own scroll`, async ({ page }) => {
		// A phone shows one pane at a time, so the preview cannot be read during the flight.
		test.skip(isPhone(page), 'one pane at a time');
		await open(page);
		const scroller = await openPane(page, pane);
		// The reader's wheel lands while the jump is in flight, timed in the page by the flight's own scroll: a wheel event,
		// then the scroll it makes, up. Made from the test, it could arrive after the landing on a fast runner.
		await scroller.evaluate((el) => {
			const w = window as unknown as { __tookOver?: boolean };
			w.__tookOver = false;
			const from = el.scrollTop;
			const onScroll = () => {
				if (!el.hasAttribute('data-quick-scroll-jump') || el.scrollTop < from + 600) return;
				el.removeEventListener('scroll', onScroll);
				el.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true }));
				el.scrollTop -= 300;
				w.__tookOver = true;
			};
			el.addEventListener('scroll', onScroll);
		});
		// Engaged the moment it shows, so the control's idle hide cannot beat the press on a loaded runner (CI 51650794152).
		await engageWhenShown(page, 'bottom', () => readerScroll(page, scroller, 200));
		await page.locator('[data-slot=quick-scroll][data-dir=bottom]').click();
		await expect.poll(() => page.evaluate(() => (window as unknown as { __tookOver?: boolean }).__tookOver), { message: 'the wheel landed during the flight' }).toBe(true);
		await expect.poll(() => scroller.evaluate((el) => el.hasAttribute('data-quick-scroll-jump'))).toBe(false);
		await scrollStill(scroller);
		// The preview shows the slide at the reader's line, within the hysteresis, not the jump's target.
		const lo = await slideAtLineInDoc(scroller, pane, READ_LINE - READ_HYSTERESIS);
		const hi = await slideAtLineInDoc(scroller, pane, READ_LINE + READ_HYSTERESIS);
		expect(hi).toBeLessThan(N);
		await expect.poll(() => counter(page)).toBeGreaterThanOrEqual(lo);
		expect(await counter(page)).toBeLessThanOrEqual(hi);
	});

	test(`@parity @crosswidth @webkit-phone @webkit-tablet after a read, the author's caret takes the preview back to its slide in ${pane}`, async ({ page }) => {
		await open(page);
		const scroller = await openPane(page, pane);
		// Put the caret on slide 2's heading.
		const head2 = pane === 'source' ? scroller.locator('.cm-line', { hasText: /^# Heading 2$/ }) : scroller.locator('.ProseMirror > .cs-slide').nth(1).locator('h1');
		await head2.click();
		if (!isPhone(page)) await expect.poll(() => counter(page)).toBe(2);
		const at = await readDownTo(page, scroller, pane, 8);
		if (!isPhone(page)) await expect.poll(() => counter(page)).toBe(at);
		// A caret move inside the same line is the author again: the caret's slide wins.
		await page.keyboard.press('ArrowRight');
		await previewShown(page);
		await expect.poll(() => counter(page)).toBe(2);
	});
}

test('@parity @crosswidth @webkit-phone @webkit-tablet the preview\'s keys move Source and Compose to that slide\'s top', async ({ page }) => {
	await open(page);
	// Keys turn the deck when no text field has them (preview-nav.spec.ts); `open` leaves nothing focused.
	await sampleCounter(page);
	for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
	await expect.poll(() => counter(page)).toBe(7);
	expectNoBounce(await samples(page), 1);
	for (const pane of ['source', 'compose'] as const) {
		const scroller = await openPane(page, pane);
		await expect.poll(() => slideAtLine(scroller, pane)).toBe(7);
		await previewShown(page);
		await expect.poll(() => counter(page)).toBe(7);
	}
});

test('@parity @crosswidth the preview\'s touch swipe moves Source and Compose to that slide\'s top', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	test.skip(engine(page) !== 'chromium', 'a touch swipe is sent through Chromium DevTools; WebKit runs the keys test');
	await open(page);
	const surface = page.locator('[aria-label="Live deck preview"] iframe.live').first();
	const box = await surface.boundingBox();
	if (!box) throw new Error('the preview has no box');
	cdp ??= await page.context().newCDPSession(page);
	const y = box.y + box.height / 2;
	const from = box.x + box.width * 0.7;
	for (let k = 0; k < 4; k++) {
		const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => cdp?.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 12, radiusY: 12, force: 1 }] });
		await send('touchStart', from);
		for (let i = 1; i <= 5; i++) await send('touchMove', from - (Math.min(200, box.width * 0.5) * i) / 5);
		await send('touchEnd', from - Math.min(200, box.width * 0.5));
		await expect.poll(() => counter(page)).toBe(k + 2);
	}
	for (const pane of ['source', 'compose'] as const) {
		const scroller = await openPane(page, pane);
		await expect.poll(() => slideAtLine(scroller, pane)).toBe(5);
		await previewShown(page);
		await expect.poll(() => counter(page)).toBe(5);
	}
});
