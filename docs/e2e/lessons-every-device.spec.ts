import type { Page } from '@playwright/test';
import { LESSON_LINES, type LessonId, SHARED_LINES } from '../src/components/studio/lessons/lines';
import { LESSON_TRACKS, LESSONS } from '../src/lib/lesson-catalog';
import { isTurn } from './lesson-turns';
import { notices } from './notices';
import { expect, openLessons, test } from './studio-fixture';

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

/** One finding Fix all can repair (the cards' inline titles). */
const FIXABLE = '<!-- @meta{layout=cards-grid} -->\n\n# Bets\n\n- **Speed.** Ship weekly\n- **Trust.** Keep promises\n- **Reach.** Two markets\n';
/** A title slide with words of its own, saved, so the words can be compared after its look changes. */
const TITLED = '<!-- @meta{title} -->\n\n# Two bets for spring\n\nWhat we ask the board for\n\n---\n\n<!-- @meta{content} -->\n\n## Why now\n\nDemand doubled in a year.\n';

const slides = (page: Page) => page.evaluate(() => new Set([...document.querySelectorAll('button[aria-label^="Slide "]')].map((b) => /^Slide (\d+) — /.exec(b.getAttribute('aria-label') ?? '')?.[1]).filter(Boolean)).size);
const html = (page: Page, key: 'palette' | 'mode') => page.evaluate((k) => document.documentElement.dataset[k] ?? '', key);
const deckName = (page: Page) => page.locator('[data-demo="deck-switcher"]').filter({ visible: true }).first().textContent();
const shown = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).first();

/** The open deck as it is saved. */
const deckText = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('feybon-studio-src-welcome') ?? '""') as string);
/** The colors the live slide is drawn with: the palette's own tokens, resolved where the slide is. */
const slideColors = (page: Page) =>
	page
		.frameLocator('[aria-label="Live deck preview"] iframe.live')
		.locator('.feybon section')
		.first()
		.evaluate((el) => {
			const probe = el.appendChild(document.createElement('i'));
			const out = ['--accent', '--bg', '--text-heading'].map((t) => {
				probe.style.color = `var(${t})`;
				return getComputedStyle(probe).color;
			});
			probe.remove();
			return out.join(' ');
		});
const UNDO = 'button[aria-label^="Undo"]';

/** What each lesson promises, checked on the Studio itself. `before` is read once the lesson has started. */
const PROMISE: Record<LessonId, { before?: (p: Page) => Promise<unknown>; after: (p: Page, before: unknown) => Promise<void> }> = {
	'new-deck': { before: deckName, after: async (p, was) => expect(await deckName(p)).not.toBe(was) },
	// The sample is open under its own name, with its own words, and the deck that was open still holds what it held.
	'import-deck': {
		before: (p) => p.evaluate(() => localStorage.getItem('feybon-studio-src-welcome')),
		after: async (p, was) => {
			await expect(p.locator('[data-demo="deck-switcher"]').filter({ visible: true }).first()).toContainText('A sample');
			await expect(p.frameLocator('[aria-label="Live deck preview"] iframe.live').locator('.feybon').filter({ hasText: 'came in through Import' }).first()).toBeAttached();
			expect(await p.evaluate(() => localStorage.getItem('feybon-studio-src-welcome'))).toBe(was);
		},
	},
	'write-slide': { after: async (p) => void (await expect(p.frameLocator('[aria-label="Live deck preview"] iframe.live').locator('.feybon').filter({ hasText: 'Zebra' }).first()).toBeVisible()) },
	'add-slide': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	// The DECK's palette, written in the deck and drawn on the slide. The Studio keeps its own, and Undo takes the change back.
	'change-theme': {
		before: async (p) => ({ studio: await html(p, 'palette'), slide: await slideColors(p) }),
		after: async (p, was) => {
			const { studio, slide } = was as { studio: string; slide: string };
			await expect.poll(() => deckText(p)).toMatch(/^palette: \w+/m);
			expect(await deckText(p)).not.toContain(`palette: ${studio}`);
			expect(await html(p, 'palette'), 'the Studio kept its own palette').toBe(studio);
			await expect.poll(() => slideColors(p)).not.toBe(slide);
			if (!(await shown(p, UNDO).count())) await shown(p, '[aria-label="Expand editor"]').click();
			await shown(p, UNDO).click();
			await expect.poll(() => deckText(p)).not.toMatch(/^palette:/m);
		},
	},
	// The ways to move and to stop that its last line names.
	present: {
		after: async (p) => {
			const room = p.getByRole('dialog', { name: 'Present' });
			await expect(room).toBeVisible();
			const at = room.getByText(/^\d+ \/ \d+$/).filter({ visible: true }).first();
			await expect(at).toHaveText(/^1 /);
			if (await p.evaluate(() => matchMedia('(pointer: coarse)').matches)) await shown(p, '[aria-label="Exit present"]').click();
			else {
				await p.keyboard.press('ArrowRight');
				await expect(at).toHaveText(/^2 /);
				await p.keyboard.press('Escape');
			}
			await expect(room).toHaveCount(0);
		},
	},
	'export-pdf': { after: async (p) => void (await expect(shown(p, '[data-demo="pdf-download"]')).toBeEnabled()) },
	'add-chart': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	// The one button it names adds a row, on every screen. Source has no such button: a row there is a line of text.
	'add-table': {
		before: slides,
		after: async (p, n) => {
			await expect.poll(() => slides(p)).toBe((n as number) + 1);
			if (await shown(p, '[aria-label="Deck source"]').count()) return;
			const rows = p.locator('.cs-slide-active tr');
			const had = await rows.count();
			await shown(p, '.cs-slide-active td').click();
			await shown(p, '[aria-label="Table actions"]').click();
			await p.getByRole('menuitem', { name: 'Row below' }).click();
			await expect(rows).toHaveCount(had + 1);
		},
	},
	'add-comparison': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	'add-image': { before: slides, after: async (p, n) => void (await expect.poll(() => slides(p)).toBe((n as number) + 1)) },
	// The note is saved in the deck, and the slide does not show it.
	'speaker-notes': {
		after: async (p) => {
			await expect(shown(p, '[aria-label="Speaker notes for this slide"]')).toBeFocused();
			await p.keyboard.type('Thank the team');
			await p.keyboard.press('Tab');
			await expect.poll(() => deckText(p)).toContain('Thank the team');
			await expect(p.frameLocator('[aria-label="Live deck preview"] iframe.live').getByText('Thank the team').filter({ visible: true })).toHaveCount(0);
		},
	},
	// Each finding says which slide it is on, or that it is about the deck.
	coach: {
		after: async (p) => {
			await expect(shown(p, '[data-demo="coach-read"]')).toBeVisible();
			for (const t of await p.locator('[data-demo="coach-read"] ~ * li, [data-demo="coach-read"] li').allTextContents()) expect(t).toMatch(/^(Deck|Slide \d+)/);
		},
	},
	// The card it names is repaired, and Undo brings the text back.
	'fix-all': {
		after: async (p) => {
			await expect.poll(() => deckText(p)).not.toContain('**Speed.**');
			await shown(p, UNDO).click();
			await expect.poll(() => deckText(p)).toContain('**Speed.**');
		},
	},
	// Another look, and every word the same.
	reshape: {
		before: deckText,
		after: async (p, was) => {
			await expect.poll(() => deckText(p)).toMatch(/@meta\{title, class=/);
			const words = (t: string) => t.split('\n').filter((l) => l.trim() && !l.startsWith('<!--'));
			expect(words(await deckText(p))).toEqual(words(was as string));
		},
	},
	// The STUDIO's light or dark. The deck's text is not touched, and its slides follow: read on the second one, since a
	// title is dark in both.
	'light-dark': {
		before: async (p) => ({ mode: (await html(p, 'mode')) || 'light', deck: await deckText(p) }),
		after: async (p, was) => {
			const { mode, deck } = was as { mode: string; deck: string };
			const now = mode === 'dark' ? 'light' : 'dark';
			expect((await html(p, 'mode')) || 'light').toBe(now);
			expect(await deckText(p), 'the deck was not edited').toBe(deck);
			await shown(p, 'button[aria-label^="Slide 2 — "]').click();
			await expect.poll(async () => (Number(/(\d+)/.exec((await slideColors(p)).split(') ')[1])?.[1]) > 127 ? 'light' : 'dark')).toBe(now);
		},
	},
	'share-html': { after: async (p) => void (await expect(shown(p, '[data-demo="html-download"]')).toBeEnabled()) },
	'share-pptx': { after: async (p) => void (await expect(shown(p, '[data-demo="pptx-download"]')).toBeEnabled()) },
};

/** Where watching ends differently: the lesson adds a slide to write on, and leaves the notes to the person. */
const WATCHED: Partial<typeof PROMISE> = {
	'write-slide': PROMISE['add-slide'],
	'speaker-notes': { after: async (p) => void (await expect(shown(p, '[aria-label="Speaker notes for this slide"]')).toBeVisible()) },
};

const doneList = (page: Page) => page.evaluate((k) => localStorage.getItem(k) ?? '', DONE_KEY);

async function open(page: Page, id: string): Promise<void> {
	const seed = { 'fix-all': FIXABLE, reshape: TITLED }[id];
	if (seed) await page.addInitScript((src) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(src)), seed);
	await page.goto(`/studio/?lesson=${id}`);
	await expect(page.locator(STAGE)).toBeAttached({ timeout: 60_000 });
}

/** What the lesson shows now: its line, and where the tip of its cursor rests once it has stopped moving. Null at the end. */
const look = (page: Page) =>
	page.evaluate(async (sel) => {
		const read = () => {
			const stage = document.querySelector(sel);
			const r = stage?.querySelector('.vetrina-cursor')?.getBoundingClientRect();
			return stage ? { line: stage.querySelector('.vetrina-narration')?.textContent ?? '', x: r ? Math.round(r.left + r.width / 2) : -1, y: r ? Math.round(r.top + r.height / 2) : -1 } : null;
		};
		// At rest: the cursor moved after the line went up, and has stopped. The line goes up first (Vetrina waits for the eye,
		// `registerMs`), so a cursor that is merely still may not have set off yet. One that never moves is already there, or
		// belongs to a line that points at nothing: 3 s settles it, counting only time the page spends drawing: WebKit
		// stands still for seconds while the gallery draws, and the cursor cannot set off in that time either.
		let last = read();
		let first = last;
		let drawn = 0;
		let still = 0; // frames since the last change, and when that was
		let since = performance.now();
		for (let was = performance.now(); last; ) {
			const moved = last.x !== first?.x || last.y !== first?.y;
			if (moved ? still >= 3 && performance.now() - since > 300 : drawn > 3000) break;
			await new Promise((r) => requestAnimationFrame(r));
			const at = performance.now();
			drawn += Math.min(at - was, 50);
			was = at;
			const now = read();
			if (now?.line !== last.line) first = now;
			if (now?.line !== last.line || now.x !== last.x || now.y !== last.y) {
				drawn = 0;
				still = 0;
				since = at;
			} else still++;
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

/** Take one lesson to its end and hold it to everything it promises. */
async function takeLesson(page: Page, id: string, by: 'finger' | 'mouse' | 'nobody', start: () => Promise<void> = () => open(page, id)): Promise<string[]> {
	const promise = { ...PROMISE, ...(by === 'nobody' ? WATCHED : {}) }[id as LessonId];
	let downloads = 0;
	page.on('download', () => downloads++);
	await start();
	const before = await promise.before?.(page);
	const said = await follow(page, by);
	expect(await doneList(page), `the lesson did not finish. It said:\n${said.join('\n')}`).toContain(id);
	if (by !== 'nobody') {
		expect(said, 'the person pressed every control in time').not.toContain(SHARED_LINES.takeover);
		expect(said.filter(isTurn).length, 'it asked the person to do something').toBeGreaterThan(0);
	}
	await promise.after(page, before);
	expect(downloads, 'a lesson never downloads').toBe(0);
	return said;
}

/** FROM THE MENU ALONE: nobody types and nobody follows a link. Every lesson is on the list, one is taken to its end, and
 *  the list then says so. */
async function fromTheMenu(page: Page, by: 'finger' | 'mouse'): Promise<void> {
	const id = 'add-slide';
	await takeLesson(page, id, by, async () => {
		await page.goto('/studio/');
		await openLessons(page);
		for (const t of LESSON_TRACKS) await expect(page.getByText(t.label, { exact: true })).toBeVisible();
		expect(await page.locator('[data-lesson]').evaluateAll((els) => els.map((e) => e.getAttribute('data-lesson')))).toEqual(LESSONS.map((l) => l.id));
		await page.locator(`[data-lesson="${id}"]`).click();
		await expect(page.locator(STAGE)).toBeAttached({ timeout: 30_000 });
	});
	await openLessons(page);
	await expect(page.locator(`[data-lesson="${id}"]`).getByRole('img', { name: 'Done' })).toBeVisible();
	await expect(page.locator('[data-lesson]').getByRole('img', { name: 'Done' })).toHaveCount(1);
}

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SIDEWAYS = { width: 844, height: 390 };
/** Desktop runs in Firefox too (`gecko` has no `isMobile`, so it takes no phone). */
const SCREENS = [
	{ name: 'a phone', by: 'finger', watched: () => true, use: PHONE },
	{ name: 'an upright tablet', by: 'finger', watched: (id: string) => id === 'change-theme', use: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true } },
	{ name: 'a sideways tablet', by: 'finger', watched: () => false, use: { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true } },
	{ name: 'a desktop', by: 'mouse', watched: (id: string) => /^(write-slide|change-theme|coach|fix-all|reshape|speaker-notes)$/.test(id), use: { viewport: { width: 1440, height: 900 } } },
] as const;

for (const screen of SCREENS) {
	const gecko = screen.by === 'mouse' ? ' @gecko' : '';
	test.describe(`on ${screen.name}`, () => {
		test.use(screen.use);
		for (const { id, question } of LESSONS) {
			test(`"${question}" finishes, and does what it teaches${gecko}`, async ({ page }) => {
				await takeLesson(page, id, screen.by);
			});
		}
		test(`a lesson starts from the menu and finishes${gecko}`, async ({ page }) => {
			await fromTheMenu(page, screen.by);
		});
		// Nobody presses anything: after each turn the lesson takes the step itself, and still does what it teaches. All of them
		// on a phone; on a desktop, those that take another route there.
		for (const { id, question } of LESSONS.filter((l) => screen.watched(l.id))) {
			test(`"${question}" finishes for someone who only watches`, async ({ page }) => {
				await takeLesson(page, id, 'nobody');
			});
		}
	});
}

// SAFARI'S ENGINE, at the two sizes its projects stand for.
for (const [name, viewport, tag] of [
	['an iPhone', PHONE.viewport, '@webkit-phone'],
	['an iPad', { width: 1180, height: 820 }, '@webkit-tablet'],
] as const) {
	test.describe(`on ${name} ${tag}`, () => {
		test.use({ viewport, hasTouch: true, isMobile: true });
		for (const { id, question } of LESSONS) {
			test(`"${question}" finishes, and does what it teaches`, async ({ page }) => {
				await takeLesson(page, id, 'finger');
			});
		}
		test('a lesson starts from the menu and finishes', async ({ page }) => {
			await fromTheMenu(page, 'finger');
		});
	});
}

// WITH THE KEYBOARD: every level hands the focus on, Back returns it to the row it left, and a screen reader hears each row's name.
test('the lessons are reachable with the keyboard alone', async ({ page }) => {
	await page.goto('/studio/');
	const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
	const walkTo = async (row: RegExp) => {
		// The menu moves the focus a task after the key, so each press waits for its own move: a second key before then
		// would pass a row unread. On the last row nothing moves, and that fails here.
		for (let at = await focused(); !row.test(at); at = await focused()) {
			await page.keyboard.press('ArrowDown');
			await expect.poll(focused, `${row} is not below "${at}"`).not.toBe(at);
		}
	};
	await page.getByRole('button', { name: 'More controls' }).focus();
	await page.keyboard.press('Enter');
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="menu"]'))).toBe(true);
	await walkTo(/^Show me$/);
	await page.keyboard.press('Enter');
	await expect.poll(focused).toBe('Back');
	await walkTo(/^Lessons/);
	await page.keyboard.press('Enter');
	await expect.poll(focused).toBe('Back');
	await expect(page.getByRole('group', { name: LESSON_TRACKS[0].label })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect.poll(focused).toMatch(/^Lessons/);
	await page.keyboard.press('Enter');
	await expect.poll(focused).toBe('Back');
	await walkTo(/^How do I add a slide\?$/);
	await page.keyboard.press('Enter');
	await expect(page.locator(STAGE)).toBeAttached({ timeout: 30_000 });
	await follow(page, 'nobody');
	expect(await doneList(page)).toContain('add-slide');
});

// ON A PHONE each level is a screen: its name is the sheet's name, Back names where it goes, and Escape goes up one level.
test('on a phone, Back and Escape go up one level at a time', async ({ browser }) => {
	const context = await browser.newContext(PHONE);
	const page = await context.newPage();
	await page.goto('/studio/');
	await openLessons(page);
	await expect(page.getByRole('dialog', { name: 'Lessons' })).toBeVisible();
	await page.getByRole('button', { name: 'Back to Show me' }).click();
	const showMe = page.getByRole('dialog', { name: 'Show me' });
	await expect(showMe.getByRole('button', { name: 'Lessons' })).toBeFocused();
	await showMe.getByRole('button', { name: 'Lessons' }).click();
	await page.keyboard.press('Escape');
	await expect(showMe).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
	await context.close();
});

// OTHER STARTING POINTS. Everything above opens as a new visitor does. These are the states a lesson takes another route from.
test.describe('from where a regular left off', () => {
	const settings = (page: Page, s: object) => page.addInitScript((v) => localStorage.setItem('feybon-studio-settings', JSON.stringify(v)), s);
	for (const [where, s, ids] of [
		['writing in Source', { editMode: 'source' }, ['write-slide', 'add-table', 'add-image', 'reshape', 'fix-all', 'speaker-notes']],
		['at the Read stop', { posture: 'read' }, ['write-slide', 'add-slide', 'add-chart', 'speaker-notes', 'reshape', 'coach', 'fix-all']],
		['at the Craft stop', { posture: 'craft' }, ['coach', 'speaker-notes', 'change-theme', 'reshape']],
	] as const) {
		for (const id of ids) {
			test(`${id}, ${where}`, async ({ page }) => {
				await settings(page, s);
				await takeLesson(page, id, 'mouse');
			});
		}
	}
	for (const id of ['write-slide', 'reshape', 'add-slide', 'fix-all']) {
		test(`${id}, writing in Source on a phone`, async ({ browser }) => {
			const context = await browser.newContext(PHONE);
			const page = await context.newPage();
			await settings(page, { editMode: 'source' });
			await takeLesson(page, id, 'finger');
			await context.close();
		});
	}
	// A deck that sets its own light or dark keeps it, and the lesson says so instead of claiming the slides changed.
	for (const own of ['dark', 'system']) test(`light-dark, on a deck with its own setting: ${own}`, async ({ page }) => {
		await page.addInitScript((m) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(`---\ncolor-mode: ${m}\n---\n\n# One slide\n`)), own);
		await open(page, 'light-dark');
		const was = { mode: (await html(page, 'mode')) || 'light', slide: await slideColors(page) };
		const said = await follow(page, 'mouse');
		expect(said).toContain(LESSON_LINES['light-dark'].owns);
		expect(said).not.toContain(LESSON_LINES['light-dark'].follows);
		expect((await html(page, 'mode')) || 'light').not.toBe(was.mode);
		expect(await slideColors(page)).toBe(was.slide);
	});
	test('write-slide, with the text folded away', async ({ page }) => {
		await takeLesson(page, 'write-slide', 'mouse', async () => {
			await page.goto('/studio/');
			await shown(page, '[aria-label="Collapse editor"]').click();
			await expect(shown(page, '[aria-label="Expand editor"]')).toBeVisible();
			await page.keyboard.press('ControlOrMeta+k');
			await page.getByPlaceholder('Search or run a command…').fill('write');
			await page.locator('[data-lesson="write-slide"]').click();
			await expect(page.locator(STAGE)).toBeAttached({ timeout: 30_000 });
		});
	});
});

// A LESSON THAT CANNOT GO ON ENDS UNFINISHED, on the real Studio: no "Lesson done", nothing marked, and it says why.
test.describe('a lesson whose step fails is not done', () => {
	const unfinished = async (page: Page) => {
		await expect(page.locator(STAGE)).toContainText(SHARED_LINES.stuck, { timeout: 30_000 });
		await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 30_000 });
		expect(await doneList(page)).toBe('');
		expect((await notices(page)).some((n) => n.message.startsWith('Lesson done'))).toBe(false);
	};
	test('its control is gone', async ({ page }) => {
		await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '[aria-label="Present"],[data-demo="present"]{display:none!important}' }))));
		await open(page, 'present');
		await unfinished(page);
	});
	test('its control does nothing when pressed', async ({ page }) => {
		await page.addInitScript(() => window.addEventListener('click', (e) => (e.target as Element).closest?.('[data-demo="present"]') && e.stopImmediatePropagation(), true));
		await open(page, 'present');
		await expect(page.locator(STAGE)).toContainText(LESSON_LINES.present.press, { timeout: 30_000 });
		const at = await look(page);
		await page.mouse.click(at?.x ?? 0, at?.y ?? 0);
		await unfinished(page);
	});
});

// A PHONE ON ITS SIDE shows the slide alone: no header, no bar, no text (`useLandscapePhone`). A lesson that ran there
// pointed at nothing, and changed a deck nobody could see.
test.describe('on a phone held sideways', () => {
	test.use({ ...PHONE, viewport: SIDEWAYS });
	// The wait is one piece of code in front of every lesson (`lesson()` in steps.ts), so three stand for them all: one that
	// leaves the deck alone, one the person types in, one that opens the gallery.
	for (const { id, question } of LESSONS.filter((l) => ['present', 'write-slide', 'add-slide'].includes(l.id))) {
		test(`"${question}" asks for the phone to be turned, then goes on to the end`, async ({ page }) => {
			await takeLesson(page, id, 'finger', async () => {
				await open(page, id);
				await expect(page.locator(STAGE)).toContainText(SHARED_LINES.upright);
				await page.setViewportSize(PHONE.viewport);
				await expect(shown(page, '[data-demo="menu"]')).toBeVisible();
			});
		});
	}

	test('left sideways, a lesson ends without "Lesson done" and changes nothing', async ({ page }) => {
		await open(page, 'new-deck');
		const before = await page.evaluate(() => localStorage.getItem('feybon-studio-deck-index'));
		await expect(page.locator(STAGE)).toContainText(SHARED_LINES.upright);
		await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 45_000 });
		expect(await doneList(page)).toBe('');
		expect((await notices(page)).some((n) => n.message.startsWith('Lesson done'))).toBe(false);
		expect(await page.evaluate(() => localStorage.getItem('feybon-studio-deck-index'))).toBe(before);
	});

	test('turned on its side in the middle, a lesson waits for it to come back', async ({ page }) => {
		await page.setViewportSize(PHONE.viewport);
		await takeLesson(page, 'coach', 'finger', async () => {
			await open(page, 'coach');
			await expect(page.locator(STAGE)).toContainText(LESSON_LINES.coach.what, { timeout: 30_000 });
			await page.setViewportSize(SIDEWAYS);
			await expect(page.locator(STAGE)).toContainText(SHARED_LINES.upright, { timeout: 30_000 });
			await page.setViewportSize(PHONE.viewport);
		});
	});
});
