import type { Page } from '@playwright/test';
import { LESSON_LINES, type LessonId, SHARED_LINES } from '../src/components/studio/lessons/lines';
import { LESSONS } from '../src/lib/lesson-catalog';
import { notices } from './notices';
import { expect, test } from './studio-fixture';

// EVERY LESSON, ON EVERY SCREEN, THE WAY A PERSON TAKES IT (engineering/decisions/2026-10-05-studio-lessons.md §Every
// device). The test does what the caption says, where the cursor points, with a finger on a touchscreen and a mouse on a
// desktop. So a control that is missing, off screen or under something else is a press that lands on the wrong thing,
// and the lesson does not finish. Three things must hold at the end of each lesson: it reached "Lesson done", each
// step that asked for a press got it from the person (never "I'll do this one for you"), and the thing it teaches happened.
//
// It opens the Studio as a new visitor gets it: no stored settings, so Compose and the Write stop.

test.describe.configure({ timeout: 120_000 });

const STAGE = '.vetrina-stage';
const DONE_KEY = 'feybon-studio-lessons-done';

/** Lines that say "press" or "choose" about something the person may do later: nothing to press yet, or a download. */
const NOT_A_TURN = new Set<string>([
	LESSON_LINES['change-theme'].done,
	LESSON_LINES.present.keys,
	LESSON_LINES.present.swipe,
	LESSON_LINES['export-pdf'].download,
	LESSON_LINES['export-pdf'].next,
	LESSON_LINES['add-table'].editCompose,
	LESSON_LINES['add-image'].editCompose,
	LESSON_LINES.coach.list,
	LESSON_LINES['share-html'].download,
	LESSON_LINES['share-html'].next,
	LESSON_LINES['share-pptx'].download,
	LESSON_LINES['write-slide'].idle,
]);
const isTurn = (line: string): boolean => /\b(press|choose|pick)\b/i.test(line) && !NOT_A_TURN.has(line);

/** One finding Fix all can repair (the cards' inline titles). */
const FIXABLE = '<!-- @meta{layout=cards-grid} -->\n\n# Bets\n\n- **Speed.** Ship weekly\n- **Trust.** Keep promises\n- **Reach.** Two markets\n';

const slides = (page: Page) => page.evaluate(() => new Set([...document.querySelectorAll('button[aria-label^="Slide "]')].map((b) => /^Slide (\d+) — /.exec(b.getAttribute('aria-label') ?? '')?.[1]).filter(Boolean)).size);
const html = (page: Page, key: 'palette' | 'mode') => page.evaluate((k) => document.documentElement.dataset[k] ?? '', key);
const deckName = (page: Page) => page.locator('[data-demo="deck-switcher"]').filter({ visible: true }).first().textContent();
const shown = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).first();

/** What each lesson promises, checked on the Studio itself. `before` is read once the lesson has started. */
const PROMISE: Record<LessonId, { before?: (p: Page) => Promise<unknown>; after: (p: Page, before: unknown) => Promise<void> }> = {
	'new-deck': { before: deckName, after: async (p, was) => expect(await deckName(p)).not.toBe(was) },
	'write-slide': { after: async (p) => void (await expect(p.frameLocator('[aria-label="Live deck preview"] iframe.live').locator('.feybon').filter({ hasText: 'Zebra' }).first()).toBeVisible()) },
	'add-slide': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'change-theme': { before: (p) => html(p, 'palette'), after: async (p, was) => expect(await html(p, 'palette')).not.toBe(was) },
	present: { after: async (p) => void (await expect(p.getByRole('dialog', { name: 'Present' })).toBeVisible()) },
	'export-pdf': { after: async (p) => void (await expect(shown(p, '[data-demo="pdf-download"]')).toBeEnabled()) },
	'add-chart': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'add-table': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'add-comparison': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'add-image': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'speaker-notes': { after: async (p) => void (await expect(shown(p, '[aria-label="Speaker notes for this slide"]')).toBeFocused()) },
	coach: { after: async (p) => void (await expect(shown(p, '[data-demo="coach-read"]')).toBeVisible()) },
	'fix-all': { after: async (p) => void (await expect.poll(() => p.evaluate(() => localStorage.getItem('feybon-studio-src-welcome') ?? '')).not.toContain('**Speed.**')) },
	reshape: { after: async (p) => void (await expect.poll(() => p.evaluate(() => localStorage.getItem('feybon-studio-src-welcome') ?? '')).toMatch(/@meta\{title, class=/)) },
	'light-dark': { before: (p) => html(p, 'mode'), after: async (p, was) => expect((await html(p, 'mode')) || 'light').not.toBe(was || 'light') },
	'share-html': { after: async (p) => void (await expect(shown(p, '[data-demo="html-download"]')).toBeEnabled()) },
	'share-pptx': { after: async (p) => void (await expect(shown(p, '[data-demo="pptx-download"]')).toBeEnabled()) },
};

/** Where watching ends differently: the lesson adds a slide to write on, and leaves the notes to the person. */
const WATCHED: Partial<typeof PROMISE> = {
	'write-slide': PROMISE['add-slide'],
	'speaker-notes': { after: async (p) => void (await expect(shown(p, '[aria-label="Speaker notes for this slide"]')).toBeVisible()) },
};

async function open(page: Page, id: string): Promise<void> {
	if (id === 'fix-all') await page.addInitScript((src) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(src)), FIXABLE);
	await page.goto(`/studio/?lesson=${id}`);
	await expect(page.locator(STAGE)).toBeAttached({ timeout: 60_000 });
}

/** What the lesson shows now: its line, and where the tip of its cursor rests once it has stopped moving. Null at the end. */
const look = (page: Page) =>
	page.evaluate(async (sel) => {
		const read = () => {
			const stage = document.querySelector(sel);
			const r = stage?.querySelector('.vetrina-cursor')?.getBoundingClientRect();
			return stage ? { line: stage.querySelector('.vetrina-narration')?.textContent ?? '', x: r ? r.left + r.width / 2 : -1, y: r ? r.top + r.height / 2 : -1 } : null;
		};
		// At rest: nothing moved for 45 frames. A line goes up before its cursor sets off (Vetrina waits up to half a second for
		// the eye, `registerMs`), so a shorter stillness is the cursor still standing at the step before. Frames, not
		// milliseconds: on a slow machine they stretch, and the count still outlasts the pause.
		let last = read();
		for (let same = 0; last && same < 45; ) {
			await new Promise((r) => requestAnimationFrame(r));
			const now = read();
			same = JSON.stringify(now) === JSON.stringify(last) ? same + 1 : 0;
			last = now;
		}
		return last;
	}, STAGE);

/** Follow the lesson to its end, pressing where it points, or only watching. Returns the lines it said. */
async function follow(page: Page, by: 'finger' | 'mouse' | 'nobody'): Promise<string[]> {
	const said: string[] = [];
	for (let s = await look(page); s; s = await look(page)) {
		const line = s.line;
		if (line && line !== said.at(-1)) {
			said.push(line);
			if (by !== 'nobody' && isTurn(line)) {
				expect.soft(s.x >= 0 && s.y >= 0 && s.x <= (page.viewportSize()?.width ?? 0) && s.y <= (page.viewportSize()?.height ?? 0), `"${line}" points off the screen`).toBe(true);
				if (by === 'finger') await page.touchscreen.tap(s.x, s.y);
				else await page.mouse.click(s.x, s.y);
				if (line === LESSON_LINES['write-slide'].turn) await page.keyboard.type('Zebra ');
			}
		}
		// Wait for the next line, or for the lesson to end.
		await page.waitForFunction(([sel, was]) => (document.querySelector(`${sel} .vetrina-narration`)?.textContent ?? null) !== was, [STAGE, line] as const, { timeout: 45_000 });
	}
	return said;
}

const SCREENS = [
	{ name: 'a phone', by: 'finger', watched: true, use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
	{ name: 'an upright tablet', by: 'finger', watched: false, use: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true } },
	{ name: 'a sideways tablet', by: 'finger', watched: false, use: { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true } },
	{ name: 'a desktop', by: 'mouse', watched: true, use: { viewport: { width: 1440, height: 900 } } },
] as const;

for (const screen of SCREENS) {
	test.describe(`on ${screen.name}`, () => {
		test.use(screen.use);
		for (const { id, question } of LESSONS) {
			test(`"${question}" finishes, and does what it teaches`, async ({ page }) => {
				const promise = PROMISE[id as LessonId];
				let downloads = 0;
				page.on('download', () => downloads++);
				await open(page, id);
				const before = await promise.before?.(page);
				const said = await follow(page, screen.by);
				const done = await page.evaluate((k) => localStorage.getItem(k) ?? '', DONE_KEY);
				expect(done, `the lesson did not finish. It said:\n${said.join('\n')}`).toContain(id);
				expect(said, 'the person pressed every control in time').not.toContain(SHARED_LINES.takeover);
				expect(said.filter(isTurn).length, 'it asked the person to do something').toBeGreaterThan(0);
				await promise.after(page, before);
				expect(downloads, 'a lesson never downloads').toBe(0);
			});
		}
		// Nobody presses anything: after each turn the lesson takes the step itself, and still does what it teaches. On the
		// two screens whose routes differ most; the tablet takes one or the other.
		for (const { id, question } of screen.watched ? LESSONS : []) {
			test(`"${question}" finishes for someone who only watches`, async ({ page }) => {
				const promise = { ...PROMISE, ...WATCHED }[id as LessonId];
				let downloads = 0;
				page.on('download', () => downloads++);
				await open(page, id);
				const before = await promise.before?.(page);
				const said = await follow(page, 'nobody');
				const done = await page.evaluate((k) => localStorage.getItem(k) ?? '', DONE_KEY);
				expect(done, `the lesson did not finish. It said:\n${said.join('\n')}`).toContain(id);
				await promise.after(page, before);
				expect(downloads, 'a lesson never downloads').toBe(0);
			});
		}
	});
}

// A PHONE ON ITS SIDE shows the slide alone: no header, no bar, no text (`useLandscapePhone`). A lesson that ran there
// pointed at nothing, and changed a deck nobody could see.
test.describe('on a phone held sideways', () => {
	test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
	for (const { id, question } of LESSONS) {
		test(`"${question}" asks for the phone to be turned, then starts`, async ({ page }) => {
			await open(page, id);
			await expect(page.locator(STAGE)).toContainText(SHARED_LINES.upright);
			await page.setViewportSize({ width: 390, height: 844 });
			// Its own first line, or the one that takes the person to their text.
			const next: string[] = [...Object.values(LESSON_LINES[id as LessonId]), SHARED_LINES.openCompose];
			await expect.poll(async () => next.includes((await page.locator(`${STAGE} .vetrina-narration`).textContent()) ?? ''), { timeout: 20_000 }).toBe(true);
		});
	}
});

test('a lesson left sideways ends without "Lesson done", and changes nothing', async ({ browser }) => {
	const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	await open(page, 'new-deck');
	const before = await page.evaluate(() => localStorage.getItem('feybon-studio-deck-index'));
	await expect(page.locator(STAGE)).toContainText(SHARED_LINES.upright);
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 45_000 });
	expect(await page.evaluate((k) => localStorage.getItem(k), DONE_KEY)).toBeNull();
	expect((await notices(page)).some((n) => n.message.startsWith('Lesson done'))).toBe(false);
	expect(await page.evaluate(() => localStorage.getItem('feybon-studio-deck-index'))).toBe(before);
	await context.close();
});
