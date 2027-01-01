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
const lastChar = (page: Page, text: string, back = 1, into = 0.1): Promise<Spot> =>
	page.evaluate(
		([editor, text, back, into]) => {
			const block = [...document.querySelectorAll(`${editor} :is(h1,h2,p,td)`)].find((b) => b.textContent === text);
			if (!block) throw new Error(`no block says ${text}`);
			block.scrollIntoView({ block: 'center', behavior: 'instant' });
			const words = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode() as Text;
			const r = document.createRange();
			r.setStart(words, words.length - back);
			r.setEnd(words, words.length - back + 1);
			const box = r.getBoundingClientRect();
			return { x: box.left + box.width * into, y: box.top + box.height / 2 };
		},
		[EDITOR, text, back, into] as const,
	);

/** From now on a tap's caret goes where Safari sends it from a last word: to the end of the deck. The editor has no focus, as when the
 *  tap is the one that brings up the keyboard; its caret was `left` at the end of the deck, where a phone opens it, or at the start. */
const asSafari = (page: Page, left: 'end' | 'start' = 'end') =>
	page.evaluate(([editor, left]) => {
		const last = [...document.querySelectorAll(`${editor} p`)].at(-1)?.firstChild as Text;
		const toEnd = () => getSelection()?.collapse(last, last.length);
		if (left === 'end') toEnd();
		else getSelection()?.collapse(document.querySelector(`${editor} h1`)?.firstChild as Text, 0);
		(document.activeElement as HTMLElement).blur();
		window.addEventListener('mouseup', toEnd, true);
	}, [EDITOR, left] as const);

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
		const at = await lastChar(page, text);
		await asSafari(page);
		await page.touchscreen.tap(at.x, at.y);
		await page.keyboard.type('!?');
		const typed = text.endsWith('.') ? `${text.slice(0, -1)}!?.` : `${text.slice(0, -1)}!?${text.at(-1)}`;
		await expect.poll(() => savedDeck(page)).toContain('!?');
		expect(await savedDeck(page)).toBe(DECK.replace(text, text === 'That was all.' ? `${text}!?` : typed));
	});

test('@parity @webkit-phone the slide on show stays the tapped one', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const at = await lastChar(page, 'We ship it on Friday night.');
	// Every slide the caret was on, as ProseMirror told the Studio of it.
	await page.evaluate((editor) => {
		const seen = ((window as unknown as { __slides: number[] }).__slides = []) as number[];
		document.addEventListener('selectionchange', () => {
			const slides = [...document.querySelectorAll(`${editor} > .cs-slide`)];
			seen.push(slides.findIndex((s) => s.contains(getSelection()?.anchorNode ?? null)));
		});
	}, EDITOR);
	await asSafari(page, 'start');
	await page.touchscreen.tap(at.x, at.y);
	await page.keyboard.type('!');
	await expect.poll(() => savedDeck(page)).toContain('night!.');
	expect(new Set(await page.evaluate(() => (window as unknown as { __slides: number[] }).__slides))).toEqual(new Set([0]));
});
