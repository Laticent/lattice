import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { expect, test } from './studio-fixture';

// A TAP ON A LAST WORD (docs/src/lib/compose/tap-caret.ts, #4675, #4747). Safari on an iPhone or iPad moves a tap's caret to a word's edge,
// and from a last word it can go on to the next word: in the next block, or at the end of the deck. Only Apple's Safari does
// that, so these tests put the caret where Safari puts it, at the moment Safari does: before the tap's `mouseup`. What they
// check is the rest: the words typed next. The Simulator run in the pull request has the real thing.

const DECK = [
	'<!-- @meta{layout=title} -->', '', '# The plan is done.', '', 'We ship it on Friday night.', '', '---', '',
	'<!-- @meta{layout=list-steps} -->', '', '## Three steps', '', '- Write it', '- Read it.', '', '---', '',
	'<!-- @meta{layout=table} -->', '', '## Costs', '', '| Item | Cost |', '| --- | --- |', '| Paper | Ten. |', '| Ink | Two |', '', '---', '',
	'<!-- @meta{layout=title} -->', '', '# The end', '', 'That was all.',
].join('\n');

const EDITOR = '#studio-pane-editor .ProseMirror';
type Spot = { x: number; y: number };

/** The point `into` the character `back` places from the end of the block that holds exactly `text`. */
const lastChar = (page: Page, text: string, back = 1, into = 0.1, place: ScrollLogicalPosition = 'center'): Promise<Spot> =>
	page.evaluate(
		([editor, text, back, into, place]) => {
			const block = [...document.querySelectorAll(`${editor} :is(h1,h2,p,td)`)].find((b) => b.textContent === text);
			if (!block) throw new Error(`no block says ${text}`);
			block.scrollIntoView({ block: place, behavior: 'instant' });
			const words = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode() as Text;
			const r = document.createRange();
			r.setStart(words, words.length - back);
			r.setEnd(words, words.length - back + 1);
			const box = r.getBoundingClientRect();
			return { x: box.left + box.width * into, y: box.top + box.height / 2 };
		},
		[EDITOR, text, back, into, place] as const,
	);

/** A tap leaves the caret at the end of `left`, with the editor focused. */
async function caretAfter(page: Page, left: string): Promise<void> {
	// Elsewhere on the screen than the next tap: two quick taps on one spot are a double tap.
	const at = await lastChar(page, left, 1, 0.9, 'start');
	await page.evaluate(() => window.addEventListener('mousedown', (e) => Object.assign(window, { __detail: e.detail }), true));
	await page.touchscreen.tap(at.x, at.y);
	await expect.poll(() => page.evaluate(() => [getSelection()?.anchorNode?.textContent, getSelection()?.anchorOffset])).toEqual([left, left.length]);
}

/** The same, with the editor focused (the keyboard up) or not. From then on a tap's caret goes where Safari sends it from a last word: to
 *  the end of the deck. */
async function asSafari(page: Page, left: string, focused = false): Promise<void> {
	await caretAfter(page, left);
	await page.evaluate(
		([editor, focused]) => {
			if (!focused) (document.activeElement as HTMLElement).blur();
			window.addEventListener(
				'mouseup',
				() => {
					const last = [...document.querySelectorAll(`${editor} p`)].at(-1)?.firstChild as Text;
					getSelection()?.collapse(last, last.length);
				},
				true,
			);
		},
		[EDITOR, focused] as const,
	);
}

for (const [what, text] of [
	['a title', 'The plan is done.'],
	['a paragraph', 'We ship it on Friday night.'],
	['a title with no full stop', 'Three steps'],
	['a bullet', 'Read it.'],
	['a bullet with no full stop', 'Write it'],
	['a table cell', 'Ten.'],
	['the last line of the deck', 'That was all.'],
] as const)
	test(`@parity @webkit-phone words typed after a tap on the last word of ${what} go there`, async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await asSafari(page, text === 'That was all.' ? 'The plan is done.' : 'That was all.');
		const at = await lastChar(page, text);
		await page.touchscreen.tap(at.x, at.y);
		expect(await page.evaluate(() => (window as unknown as { __detail: number }).__detail), 'a single tap').toBe(1);
		await page.keyboard.type('!?');
		const typed = text.endsWith('.') ? `${text.slice(0, -1)}!?.` : `${text.slice(0, -1)}!?${text.at(-1)}`;
		await expect.poll(() => savedDeck(page)).toContain('!?');
		expect(await savedDeck(page)).toBe(DECK.replace(text, text === 'That was all.' ? `${text}!?` : typed));
	});

// A phone opens Compose focused, at the deck's end: the very place Safari sends the tap's caret to, so nothing moves it.
for (const wait of [false, true])
	test(`@parity @webkit-phone with the keyboard up and the caret at the deck's end, words typed ${wait ? 'a moment' : 'at once'} after the tap go there`, async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await asSafari(page, 'That was all.', true);
		const at = await lastChar(page, 'We ship it on Friday night.');
		await page.touchscreen.tap(at.x, at.y);
		if (wait) await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('We ship it on Friday night.');
		await page.keyboard.type('!?');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('night.', 'night!?.'));
	});

// With the keyboard up, iOS can answer a tap with its text gesture alone: no mouse events and no click, and the caret moves a moment later.
// The gesture also brings the caret's new place into view, so the tapped line is no longer under the tapped point.
for (const stood of ['That was all.', 'The plan is done.'])
	test(`@parity @webkit-phone a tap with no mouse events keeps its line, from a caret that stood in "${stood}"`, async ({ page }) => {
		await openDeckInCompose(page, DECK);
		await caretAfter(page, stood);
		const at = await lastChar(page, 'We ship it on Friday night.');
		// At rest: a touch on a page that still scrolls is not a tap.
		await page.evaluate(() => {
			let at = performance.now();
			document.addEventListener('scroll', () => { at = performance.now(); }, true);
			return new Promise<void>((done) => { const t = setInterval(() => { if (performance.now() - at > 200) { clearInterval(t); done(); } }, 20); });
		});
		await page.evaluate((editor) => {
			for (const type of ['mousedown', 'mouseup', 'click'])
				window.addEventListener(type, (e) => {
					e.preventDefault();
					e.stopImmediatePropagation();
				}, true);
			window.addEventListener('touchend', () => setTimeout(() => {
				const last = [...document.querySelectorAll(`${editor} p`)].at(-1)?.firstChild as Text;
				last.parentElement?.scrollIntoView({ behavior: 'instant' });
				getSelection()?.collapse(last, last.length);
				Object.assign(window, { __moved: true });
			}, 100), true);
		}, EDITOR);
		await page.touchscreen.tap(at.x, at.y);
		await page.waitForFunction(() => '__moved' in window);
		await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('We ship it on Friday night.');
		// Nothing but the caret moved: the tapped line is still under the finger.
		const held = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, at);
		expect(held, 'what is under the finger').toBe('We ship it on Friday night.');
		await page.keyboard.type('!?');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('night.', 'night!?.'));
	});

test('@parity @webkit-phone the slide on show stays the tapped one', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await asSafari(page, 'The plan is done.');
	const at = await lastChar(page, 'We ship it on Friday night.');
	// Every slide the caret was on, as ProseMirror told the Studio of it.
	await page.evaluate((editor) => {
		const seen = ((window as unknown as { __slides: number[] }).__slides = []) as number[];
		document.addEventListener('selectionchange', () => {
			const slides = [...document.querySelectorAll(`${editor} > .cs-slide`)];
			seen.push(slides.findIndex((s) => s.contains(getSelection()?.anchorNode ?? null)));
		});
	}, EDITOR);
	await page.touchscreen.tap(at.x, at.y);
	await page.keyboard.type('!');
	await expect.poll(() => savedDeck(page)).toContain('night!.');
	expect(new Set(await page.evaluate(() => (window as unknown as { __slides: number[] }).__slides))).toEqual(new Set([0]));
});

// Safari before 27 has no `overflow-anchor`, and there ProseMirror holds the scroll position itself (docs/src/lib/compose/slide-hold.ts,
// #4926). It held on to the old slide's sticky bar, so a tap on another slide moved the text under the finger.
test('@webkit-phone a tap on another slide leaves the text where it is, without the browser\'s own scroll anchoring', async ({ page }) => {
	await page.addInitScript(() => {
		let proto = Object.getPrototypeOf(document.createElement('p').style);
		while (proto && !Object.getOwnPropertyDescriptor(proto, 'overflowAnchor')) proto = Object.getPrototypeOf(proto);
		if (proto) delete proto.overflowAnchor;
	});
	await openDeckInCompose(page, DECK);
	expect(await page.evaluate(() => document.body.style.overflowAnchor), 'what ProseMirror asks the browser').toBeUndefined();
	await page.addStyleTag({ content: '* { overflow-anchor: none !important }' });
	await caretAfter(page, 'The plan is done.');
	for (const text of ['Read it.', 'Ten.']) {
		const at = await lastChar(page, text, 3, 0.5);
		// The end of the slide before it still shows, so that slide's bar sticks to the top.
		at.y += await page.evaluate(([editor, text]) => {
			const slide = [...document.querySelectorAll(`${editor} > .cs-slide`)].find((s) => s.textContent?.includes(text)) as Element;
			const pane = slide.closest('.cs-host') as Element;
			const was = pane.scrollTop;
			pane.scrollTop += slide.getBoundingClientRect().top - pane.getBoundingClientRect().top - 120;
			return was - pane.scrollTop;
		}, [EDITOR, text] as const);
		const stuck = await page.locator(`${EDITOR} > .cs-slide-active > .cs-slide-bar`).evaluate((bar) => {
			const top = (bar.closest('.cs-host') as Element).getBoundingClientRect().top;
			return [Math.round(bar.getBoundingClientRect().top - top), (bar.parentElement as Element).getBoundingClientRect().top < top - 50];
		});
		expect(stuck, "the old slide's bar sticks to the top, its slide starts above").toEqual([0, true]);
		const stands = () => page.evaluate(([editor, text]) => [...document.querySelectorAll(`${editor} :is(p,td)`)].find((b) => b.textContent === text)?.getBoundingClientRect().top, [EDITOR, text] as const);
		const before = (await stands()) as number;
		await page.touchscreen.tap(at.x, at.y);
		await expect(page.locator(`${EDITOR} > .cs-slide-active`), 'the tapped slide is the active one').toContainText(text);
		expect(Math.abs(((await stands()) as number) - before), `how far "${text}" moved`).toBeLessThanOrEqual(1);
	}
});
