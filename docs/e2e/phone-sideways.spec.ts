import { expect, type Locator, type Page, type Route, test } from '@playwright/test';
import { openWithCutout, underCutout } from './side-cutout';

// A PHONE HELD SIDEWAYS (#4762). The Playground's header, toolbar and walk bar left the slide 26x15 px there. Now the slide
// has the screen's height, in both views, with Prev and Next beside it; the rest is back when the phone is upright.
// The sizes are what Safari leaves a page (a phone's screen less the browser's own bars), smallest and largest included.

test.use({ hasTouch: true });

const SIDEWAYS = [
	[568, 232],
	[667, 311],
	[750, 338],
	[874, 338],
	[932, 366],
] as const;
const UPRIGHT = [
	[320, 454],
	[375, 553],
	[402, 714],
	[430, 739],
] as const;

async function open(page: Page, view: 'read' | 'edit', [width, height]: readonly [number, number]) {
	await page.setViewportSize({ width, height });
	await page.goto(`/playground/?c=kpi&view=${view}`, { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
}

/** The part of the slide most in view that a person can see: its size on screen, and how much of its height shows. */
const slideSeen = (page: Page) =>
	page.evaluate(() => {
		const frame = document.getElementById('preview') as HTMLIFrameElement;
		const pane = frame.getBoundingClientRect();
		let best = { width: 0, height: 0, whole: 0 };
		for (const s of frame.contentDocument?.querySelectorAll('.feybon > section') ?? []) {
			const r = s.getBoundingClientRect();
			const top = Math.max(0, pane.top + r.top);
			const bottom = Math.min(innerHeight, pane.bottom, pane.top + r.bottom);
			const left = Math.max(0, pane.left + r.left);
			const right = Math.min(innerWidth, pane.right, pane.left + r.right);
			const height = Math.max(0, bottom - top);
			if (height > best.height) best = { width: Math.round(right - left), height: Math.round(height), whole: height / r.height };
		}
		return best;
	});

/** READABLE, as a number: sideways a slide takes at least 80% of the height; upright at least 75% of the width. */
for (const size of SIDEWAYS) {
	for (const view of ['read', 'edit'] as const) {
		test(`${size.join('x')} sideways, ${view}: a whole slide, as tall as the screen allows @webkit-phone${size[0] === 874 ? ' @crosswidth' : ''}`, async ({ page }) => {
			await open(page, view, size);
			await expect(async () => {
				const seen = await slideSeen(page);
				expect(seen.height).toBeGreaterThan(size[1] * 0.8);
				expect(seen.width).toBeGreaterThan(size[0] * 0.55);
				expect(seen.whole).toBeGreaterThan(0.99);
			}).toPass({ timeout: 15_000 });
			await expect(page.locator('.pg-bar')).toBeHidden();
			await expect(page.locator('#pg-pane-editor')).toBeHidden();
		});
	}
}
for (const size of UPRIGHT) {
	test(`${size.join('x')} upright: the slide takes the width @webkit-phone`, async ({ page }) => {
		await open(page, 'read', size);
		await expect.poll(async () => (await slideSeen(page)).width, { timeout: 15_000 }).toBeGreaterThan(size[0] * 0.75);
		await expect(page.locator('.pg-bar')).toBeVisible();
	});
}

/** The author's own deck of 8 slides, in Edit, with the caret put on slide 5 by typing there. */
async function editSlideFive(page: Page) {
	const deck = Array.from({ length: 8 }, (_, i) => `<!-- @meta{content} -->\n\n## Slide number ${i + 1}\n\nBody ${i + 1}\n`).join('\n---\n\n');
	await page.addInitScript((md) => {
		if (!localStorage.getItem('feybon-docs-pg-source')) localStorage.setItem('feybon-docs-pg-source', md);
		localStorage.setItem('feybon-docs-pg-inserted-hash', 'zz');
	}, deck);
	await page.setViewportSize({ width: 402, height: 714 });
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
	const line = page.locator('.cm-line', { hasText: 'Body 5' });
	await expect(async () => {
		await page.locator('.cm-scroller').evaluate((el) => el.scrollTo(0, 400));
		await line.click({ timeout: 1000 });
	}).toPass();
	await page.keyboard.press('End');
	await page.keyboard.type(' EDITED');
	await expect(page.locator('.cm-line', { hasText: 'Body 5 EDITED' })).toBeVisible();
}
/** Opens Galleries beside the editor, upright, and turns the phone sideways. */
async function galleriesInEditThenTurn(page: Page) {
	await page.locator('#pg-galleries-trigger').click();
	const sheet = page.locator('[data-slot="sheet-content"]');
	await expect(sheet).toBeVisible();
	await page.setViewportSize({ width: 874, height: 338 });
	await expect(page.locator('#pg-pane-editor')).toBeHidden();
	return sheet;
}
/** The title of the slide that is whole on the screen. */
const wholeSlide = (page: Page) =>
	page.evaluate(() => {
		const frame = document.getElementById('preview') as HTMLIFrameElement;
		const height = frame.getBoundingClientRect().height;
		const whole = [...(frame.contentDocument?.querySelectorAll('.feybon > section') ?? [])].filter((s) => {
			const r = s.getBoundingClientRect();
			return r.height > height * 0.8 && r.top >= -2 && r.bottom <= height + 2;
		});
		return whole.map((s) => s.querySelector('h2')?.textContent).join(' and ');
	});

test('turned sideways in Edit, the slide being edited fills the screen with Prev and Next; upright, the editor is back @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	await editSlideFive(page);
	const editor = page.locator('.cm-content');
	await page.setViewportSize({ width: 874, height: 338 });
	await expect(page.locator('#pg-pane-editor')).toBeHidden();
	await expect.poll(() => wholeSlide(page), { timeout: 15_000 }).toBe('Slide number 5');
	await expect(page.locator('.pg-walk-pos')).toHaveText('5 / 8');
	await page.locator('.pg-walk-step.next').tap();
	await expect.poll(() => wholeSlide(page)).toBe('Slide number 6');
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(editor).toBeVisible();
	await expect(page.locator('.cm-line', { hasText: 'Body 5 EDITED' })).toBeVisible();
	await expect(page.locator('.pg-bar')).toBeVisible();
	// The undo history came along, and a reload opens Edit, for nobody chose Explore.
	await page.locator('.cm-line', { hasText: 'Body 5' }).click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(page.locator('.cm-line', { hasText: 'EDITED' })).toHaveCount(0);
	expect(await stored(page, 'view')).toBe('edit');
});

test('turned sideways in Edit on a busy phone, where React draws late, the position still shows @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	// React draws at once only inside some events. Hide them and hold its own message back: each draw then comes 150 ms late,
	// after the step that opens Explore on the caret's slide. That step once wrote the old slide count, 0, back for good.
	await page.addInitScript(() => {
		Object.defineProperty(window, 'event', { get: () => undefined, set: () => {}, configurable: true });
		const post = MessagePort.prototype.postMessage;
		MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
			setTimeout(() => Reflect.apply(post, this, args), (window as { drawsLate?: boolean }).drawsLate ? 150 : 0);
		};
	});
	await editSlideFive(page);
	// Turn once the typing is in the preview: a render still owed would count the slides a second time and hide the fault.
	await expect(page.frameLocator('#preview').getByText('Body 5 EDITED')).toBeAttached();
	await page.evaluate(() => Object.assign(window, { drawsLate: true }));
	await page.setViewportSize({ width: 874, height: 338 });
	await expect.poll(() => wholeSlide(page), { timeout: 15_000 }).toBe('Slide number 5');
	await expect(page.locator('.pg-walk-pos')).toHaveText('5 / 8');
});

test("turned sideways in Edit with a layout's own deck, Next stops at its last slide, and upright the editor still holds it @webkit-phone @crosswidth", async ({ page }) => {
	test.setTimeout(90_000);
	const text = () => stored(page, 'source');
	await open(page, 'read', [402, 714]);
	await page.locator('[data-pg-mode=edit]').click();
	await expect(page.locator('.cm-content')).toBeVisible();
	await expect.poll(text).toContain('kpi');
	const before = await text();
	await page.setViewportSize({ width: 874, height: 338 });
	const at = page.locator('.pg-walk-pos');
	await expect(at).toHaveText(/^\d+ \/ \d+$/);
	const [first, last] = ((await at.textContent()) ?? '').split(' / ').map(Number);
	const next = page.locator('.pg-walk-step.next');
	for (let n = first + 1; n <= last; n++) {
		await next.tap();
		await expect(at).toHaveText(`${n} / ${last}`);
	}
	await expect(next).toBeDisabled();
	// A reload while sideways forgets neither the deck nor Edit.
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.cm-content')).toBeVisible();
	expect(await text()).toBe(before);
});

for (const [width, height] of [[744, 1060], [810, 1007]] as const) {
	test(`an iPad (${width}x${height}) turned to landscape in Edit shows the editor and the slide side by side @webkit-phone @crosswidth`, async ({ page }) => {
		await open(page, 'edit', [width, height]);
		await page.locator('.cm-content').click();
		await page.setViewportSize({ width: height, height: width - 74 });
		await expect.poll(async () => (await page.locator('#pg-pane-editor').boundingBox())?.width ?? 0).toBeGreaterThan(290);
		await expect.poll(async () => (await slideSeen(page)).width).toBeGreaterThan(290);
		const [editor, preview] = [await page.locator('#pg-pane-editor').boundingBox(), await page.locator('#pg-pane-preview').boundingBox()];
		expect(preview?.x).toBeGreaterThan(editor?.x ?? Number.POSITIVE_INFINITY);
		await page.setViewportSize({ width, height });
		await expect(page.locator('#pg-pane-preview')).toBeHidden();
		await expect.poll(async () => (await page.locator('#pg-pane-editor').boundingBox())?.width).toBe(width);
	});
}

test('an upright phone in split screen keeps its toolbar, and the editor keeps the focus when the window gets short @webkit-phone @crosswidth', async ({ page }) => {
	await open(page, 'edit', [412, 700]);
	await page.locator('.cm-content').click();
	await page.setViewportSize({ width: 412, height: 300 });
	await expect(page.locator('.pg-bar')).toBeVisible();
	await expect(page.locator('.cm-content')).toBeFocused();
});

test('sideways, a deck that waits can be put off as well as taken @webkit-phone @crosswidth', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('feybon-docs-pg-source', '# my own draft\n');
		localStorage.setItem('feybon-docs-pg-inserted-hash', 'zz');
		localStorage.setItem('feybon-docs-pg-handoff', JSON.stringify({ md: '# incoming\n', from: 'a shared link', ts: Date.now() }));
	});
	await page.setViewportSize({ width: 874, height: 338 });
	await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
	await page.locator('.pg-handoff-later').tap({ timeout: 15_000 });
	await expect(page.locator('.pg-handoff-bar')).toHaveCount(0);
});

test('sideways, the tour waits until the phone is upright, and a turn ends it @webkit-phone @crosswidth', async ({ page }) => {
	await page.setViewportSize({ width: 874, height: 338 });
	await page.goto('/playground/?tour=1&c=kpi&view=read', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
	const start = page.getByRole('button', { name: 'Start without sound' });
	await page.waitForFunction(() => '__pgTourOffer' in window);
	await expect(start).toHaveCount(0);
	await page.setViewportSize({ width: 402, height: 714 });
	await start.click();
	const stage = page.locator('.vetrina-stage');
	await expect(stage).toBeAttached();
	await page.setViewportSize({ width: 874, height: 338 });
	await expect(stage).toHaveCount(0);
});

test('a tour that began in Explore and ends by a turn in its Edit step leaves Explore @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 402, height: 714 });
	await page.goto('/playground/?tour=1&c=kpi&view=read', { waitUntil: 'domcontentloaded' });
	await page.getByRole('button', { name: 'Start without sound' }).click({ timeout: 30_000 });
	const body = page.locator('body');
	await expect(body).toHaveAttribute('data-view', 'edit', { timeout: 60_000 });
	await page.setViewportSize({ width: 874, height: 338 });
	await expect(page.locator('.vetrina-stage')).toHaveCount(0);
	await expect(body).toHaveAttribute('data-view', 'read');
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.pg-bar')).toBeVisible();
	await expect(body).toHaveAttribute('data-view', 'read');
	expect(await stored(page, 'view')).toBe('read');
	// Still the layout's own walk: its name is in the address, and Next can go on to the next layout.
	await expect.poll(() => new URL(page.url()).searchParams.get('c')).toBe('kpi');
	await expect(page.locator('#pg-step')).not.toHaveText('—');
});

test('a reset while sideways shows the example, and it is in the editor when the phone turns back @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	await editSlideFive(page);
	const sheet = await galleriesInEditThenTurn(page);
	await sheet.getByRole('button', { name: /^Reset to/ }).click();
	await sheet.getByRole('button', { name: /^Replace your draft/ }).click();
	await expect(page.frameLocator('#preview').getByText('Body 5 EDITED')).toHaveCount(0);
	await expect(sheet).toHaveCount(0);
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.cm-content')).toBeVisible();
	await expect(page.locator('.cm-content')).not.toContainText('Slide number');
});

test('a reset while sideways of a layout that was being explored: Explore counts the deck it shows @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	await page.setViewportSize({ width: 402, height: 714 });
	await page.goto('/playground/?c=kpi&view=read', { waitUntil: 'domcontentloaded' });
	const pos = page.locator('.pg-walk-pos');
	await expect(pos).toHaveText(/^1 \/ \d{2}$/, { timeout: 30_000 });
	await page.getByRole('tab', { name: 'Edit' }).click();
	await expect(page.locator('.cm-content')).toBeVisible();
	const sheet = await galleriesInEditThenTurn(page);
	await sheet.getByRole('button', { name: /^Reset to/ }).click();
	await sheet.getByRole('button', { name: /^Replace your draft/ }).click();
	await expect(sheet).toHaveCount(0);
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.cm-content')).toBeVisible();
	await page.getByRole('tab', { name: 'Explore' }).click();
	await expect(pos).toHaveText('1 / 1');
	expect(new URL(page.url()).searchParams.get('c')).toBeNull();
});

/** The galleries' files wait until the returned function is called, then `answer` decides. */
async function holdGalleries(page: Page, answer: (route: Route) => Promise<void>): Promise<() => void> {
	let send = () => {};
	const sent = new Promise<void>((resolve) => (send = resolve));
	await page.route('**/galleries/**/*.md', async (route) => {
		await sent;
		await answer(route);
	});
	return () => send();
}
const stored = (page: Page, what: 'source' | 'view') => page.evaluate((key) => localStorage.getItem(key), `feybon-docs-pg-${what}`);
/** The edited deck as it is stored, once it is. */
async function editedDraft(page: Page) {
	await editSlideFive(page);
	await expect.poll(() => stored(page, 'source')).toContain('EDITED');
	return stored(page, 'source');
}
/** Picks a gallery in an open sheet and waits until its file is asked for. */
async function pickGallery(page: Page, sheet: Locator, n = 0) {
	const asked = page.waitForRequest(/galleries\/.*\.md/);
	await sheet.locator('button', { hasText: /\d+\s+slides?/ }).nth(n).click();
	return asked;
}
/** The layout the address names. */
const layout = (page: Page) => new URL(page.url()).searchParams.get('c');
async function turnUpright(page: Page) {
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.pg-bar')).toBeVisible();
}

test('a gallery that arrives after the phone turned back still opens @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	const send = await holdGalleries(page, (route) => route.continue());
	await editSlideFive(page);
	await pickGallery(page, await galleriesInEditThenTurn(page));
	await turnUpright(page);
	send();
	await expect(page.locator('.pg-walk-pos')).toHaveText(/^1 \/ \d{2}$/);
	await expect(page.locator('body')).toHaveAttribute('data-view', 'read');
});

test.describe('a gallery that cannot load', () => {
	const fail = (route: Route) => route.fulfill({ status: 500 });
	test.describe.configure({ timeout: 90_000 });

	test('while sideways: upright, Edit is back with its deck @webkit-phone @crosswidth', async ({ page }) => {
		const send = await holdGalleries(page, fail);
		const before = await editedDraft(page);
		await pickGallery(page, await galleriesInEditThenTurn(page));
		send();
		await expect.poll(() => stored(page, 'view')).toBe('edit');
		await turnUpright(page);
		await expect(page.locator('body')).toHaveAttribute('data-view', 'edit');
		expect(await stored(page, 'source')).toBe(before);
	});

	for (const picks of [1, 2]) {
		test(`after the phone turned back, ${picks} picked: Edit is back with its deck @webkit-phone @crosswidth`, async ({ page }) => {
			const send = await holdGalleries(page, fail);
			const before = await editedDraft(page);
			await pickGallery(page, await galleriesInEditThenTurn(page));
			await turnUpright(page);
			if (picks === 2) {
				await page.locator('#pg-galleries-trigger').click();
				await pickGallery(page, page.locator('[data-slot="sheet-content"]'), 1);
			}
			send();
			await expect(page.locator('body')).toHaveAttribute('data-view', 'edit');
			expect(await stored(page, 'source')).toBe(before);
			expect(await stored(page, 'view')).toBe('edit');
		});
	}

	test("with a layout's own deck in the editor: pressing Explore again brings its Step list back @webkit-phone @crosswidth", async ({ page }) => {
		const send = await holdGalleries(page, fail);
		await open(page, 'read', [402, 714]);
		await expect(page.locator('#pg-step')).not.toHaveText('—');
		await page.locator('[data-pg-mode=edit]').click();
		await pickGallery(page, await galleriesInEditThenTurn(page));
		await turnUpright(page);
		await page.locator('[data-pg-mode=read]').click();
		expect(layout(page)).toBeNull();
		await page.locator('.pg-walk-step.next').click();
		await expect(page.locator('.pg-walk-pos')).toHaveText(/^2 \/ /);
		send();
		await expect.poll(() => layout(page)).toBe('kpi');
		await expect(page.locator('#pg-step')).not.toHaveText('—');
		await expect(page.locator('.pg-walk-pos'), 'the slide they had stepped to').toHaveText(/^2 \/ /);
	});

	test('after another gallery opened: that one stays, not the layout from before the turn @webkit-phone @crosswidth', async ({ page }) => {
		let asked = 0;
		await page.route(/galleries\/.*\.md/, (route) => (asked++ ? fail(route) : route.continue()));
		await open(page, 'read', [402, 714]);
		await page.locator('[data-pg-mode=edit]').click();
		await pickGallery(page, await galleriesInEditThenTurn(page));
		await turnUpright(page);
		const pos = page.locator('.pg-walk-pos');
		await expect(pos).toHaveText(/^1 \/ \d{2}$/);
		const opened = await pos.textContent();
		await page.locator('#pg-galleries-trigger').click();
		await pickGallery(page, page.locator('[data-slot="sheet-content"]'), 1);
		await expect(page.getByText('Gallery unavailable.').first()).toBeAttached();
		// A layout walked again is fetched first: give it the time that fetch needs.
		await page.waitForLoadState('networkidle');
		expect(layout(page)).toBeNull();
		await expect(pos).toHaveText(opened ?? '');
	});

	test('leaves the person in Explore if they chose it since @webkit-phone @crosswidth', async ({ page }) => {
		const send = await holdGalleries(page, fail);
		await editSlideFive(page);
		await pickGallery(page, await galleriesInEditThenTurn(page));
		await turnUpright(page);
		await page.locator('[data-pg-mode=edit]').click();
		await page.locator('[data-pg-mode=read]').click();
		const answered = page.waitForEvent('requestfinished', (r) => /galleries\/.*\.md/.test(r.url()));
		send();
		await answered;
		await expect(page.getByText('Gallery unavailable.').first()).toBeAttached();
		await expect(page.locator('body')).toHaveAttribute('data-view', 'read');
		expect(await stored(page, 'view')).toBe('read');
	});
});

test('a gallery picked while sideways leaves the deck in the editor alone when the phone turns back @webkit-phone @crosswidth', async ({ page }) => {
	test.setTimeout(90_000);
	const before = await editedDraft(page);
	const sheet = await galleriesInEditThenTurn(page);
	await sheet.locator('button', { hasText: /\d+\s+slides?/ }).first().click();
	await expect(sheet).toHaveCount(0);
	await expect(page.locator('.pg-walk-pos')).toHaveText(/^1 \/ \d+$/);
	await expect(page.locator('.pg-walk-pos')).not.toHaveText('1 / 8');
	await page.setViewportSize({ width: 402, height: 714 });
	await expect(page.locator('.pg-bar')).toBeVisible();
	await expect(page.locator('body')).toHaveAttribute('data-view', 'read');
	await expect(page.locator('.pg-walk-pos'), 'the slide the caret was in is of the other deck').toHaveText(/^1 \/ \d+$/);
	expect(await stored(page, 'source')).toBe(before);
	expect(await stored(page, 'view')).toBe('read');
});

test('sideways, Prev and Next stand beside the slide, a tap steps one slide, and a long label moves no button @webkit-phone @crosswidth', async ({ page }) => {
	await open(page, 'read', [874, 338]);
	const pos = page.locator('.pg-walk-pos');
	const [prev, next] = [page.locator('.pg-walk-step').first(), page.locator('.pg-walk-step.next')];
	await expect(pos).toHaveText(/^1 \/ \d+$/);
	const count = Number((await pos.textContent())?.split('/')[1]);
	await next.tap();
	await expect(pos).toHaveText(`2 / ${count}`);
	await prev.tap();
	await expect(pos).toHaveText(`1 / ${count}`);
	const before = [await prev.boundingBox(), (await next.boundingBox())?.y];
	expect((await prev.boundingBox())?.x, 'the buttons stand beside the slide, not under it').toBeGreaterThan(874 - 92);
	// The last slide's Next names the next layout: the longest label this column holds.
	await page.goto('/playground/?c=matrix-grid&view=read');
	await expect(pos).toHaveText(/^1 \/ \d+$/);
	const last = Number((await pos.textContent())?.split('/')[1]);
	for (let i = 2; i <= last; i++) {
		await next.tap();
		await expect(pos).toHaveText(`${i} / ${last}`);
	}
	await expect(next).toContainText('Next layout');
	expect([await prev.boundingBox(), (await next.boundingBox())?.y]).toEqual(before);
	const label = await next.evaluate((el) => ({ over: el.scrollWidth - el.clientWidth, bottom: el.getBoundingClientRect().bottom }));
	expect(label.over, 'the label is not cut off').toBeLessThanOrEqual(0);
	expect(label.bottom).toBeLessThanOrEqual(338);
});

for (const view of ['read', 'edit']) {
	test(`the Playground (${view}) keeps its text, buttons and slide clear of the camera cutout`, async ({ page }) => {
		await page.setViewportSize({ width: 874, height: 338 });
		await openWithCutout(page, `/playground/?c=kpi&view=${view}`);
		await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
		const { read, covered } = await underCutout(page, 'body');
		expect(read, 'there was something to check').toBeGreaterThanOrEqual(6);
		expect(covered).toEqual([]);
	});
}

for (const name of ['Galleries', 'Deck settings']) {
	test(`${name}, open while the phone turns, keeps its text and buttons clear of the camera cutout`, async ({ page }) => {
		await page.setViewportSize({ width: 402, height: 714 });
		await openWithCutout(page, '/playground/?c=kpi&view=read');
		await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/, { timeout: 30_000 });
		await page.locator(name === 'Galleries' ? '#pg-galleries-trigger' : '#pg-setup-trigger').click();
		const sheet = page.locator('[data-slot="sheet-content"]');
		await expect(sheet).toBeVisible();
		await page.setViewportSize({ width: 874, height: 338 });
		await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		const { read, covered } = await underCutout(page, '[data-slot="sheet-content"]');
		expect(read, 'there was something to check').toBeGreaterThan(3);
		expect(covered).toEqual([]);
	});
}

/** Opens Send feedback from the home page's menu, sideways, and checks it against the cutout. */
function feedbackIsClear(box: 'bottom' | 'right') {
	return async ({ page }: { page: Page }) => {
		await page.setViewportSize({ width: 874, height: 338 });
		await openWithCutout(page, '/');
		const menu = page.getByRole('button', { name: 'Menu', exact: true });
		await expect(async () => {
			if (!(await page.getByRole('dialog', { name: 'Feybon' }).isVisible())) await menu.click();
			await expect(page.getByRole('dialog', { name: 'Feybon' })).toBeVisible({ timeout: 1000 });
		}).toPass();
		await page.getByRole('dialog', { name: 'Feybon' }).getByRole('button', { name: 'Send feedback' }).click();
		const sheet = page.getByRole('dialog', { name: 'Send feedback' });
		await expect(sheet).toBeVisible();
		await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		expect((await sheet.boundingBox())?.x, `the ${box} sheet`)[box === 'bottom' ? 'toBe' : 'toBeGreaterThan'](0);
		const { read, covered } = await underCutout(page, '[role="dialog"]:has(#feedback-text)');
		expect(read, 'there was something to check').toBeGreaterThan(8);
		expect(covered).toEqual([]);
	};
}
test('Send feedback keeps its text and buttons clear of the camera cutout', feedbackIsClear('bottom'));

test.describe('with a mouse', () => {
	test.use({ hasTouch: false });
	test('Send feedback at the right edge keeps clear of the camera cutout too', feedbackIsClear('right'));
	test('a short desktop window keeps its toolbar and editor', async ({ page }) => {
		await open(page, 'edit', [900, 400]);
		await expect(page.locator('.pg-bar')).toBeVisible();
		await expect(page.locator('#pg-pane-editor')).toBeVisible();
	});
});
