import type { Page } from '@playwright/test';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';

// EVERY STEP OF EVERY TOUR, ON EVERY SCREEN (the specs beside this file run it: tour-steps-*.spec.ts).
//
// A tour that reaches its end can still have pointed at the wrong thing all the way there. This runs one from the menu
// to its last card, with nobody touching it, and watches the page the way a visitor does: what the caption says, what
// is under the cursor while it says it, which panel is open, which slide shows. It then compares that with the table
// below, which is written from the words, not from the tour's own script, so the two can disagree:
//
//   - the lines are these, in this order, and no others;
//   - the cursor comes to rest on the named control, on screen, with nothing over it (not even the caption or Exit);
//   - the panel the line is about opens, stays while it is explained, and no other one is open then;
//   - the thing the line promises happens (the slide turns, the chart is drawn);
//   - at the end nothing is left open, and the visitor has the view they had before.

export type Device = 'phone' | 'tablet' | 'tabletSideways' | 'desktop';
export const SIZE: Record<Device, { width: number; height: number }> = {
	phone: { width: 390, height: 844 },
	tablet: { width: 820, height: 1180 },
	tabletSideways: { width: 1180, height: 820 },
	desktop: { width: 1440, height: 900 },
};
export const TOURS = ['welcome', 'read', 'craft', 'present', 'share', 'first-look'] as const;
type Tour = (typeof TOURS)[number];

type Row = {
	/** How the line starts. */
	says: string;
	/** The control the cursor rests on while it is said: its name, or its pane's id. */
	at?: RegExp;
	/** The panel that is open while it is said, by its title. */
	open?: string;
	/** The panel opens or closes on a word of this line, so it shows for a part of it only. */
	part?: boolean;
	/** Slides the line shows, by number: each must be the current one at some moment of it. */
	slides?: number[];
	/** Words the live slide must show during it. */
	draws?: RegExp;
};

const EDITOR = /studio-pane-editor/;
const PREVIEW = /studio-pane-preview/;
const PRESENT = 'Present';

function script(tour: Tour, device: Device): Row[] {
	const phone = device === 'phone';
	const wide = device === 'tabletSideways' || device === 'desktop';
	const touch = device !== 'desktop';
	const menu = /^(Menu|More controls)\b/;
	// A phone's sheet holds both scopes under one name; beside the slide the heading names the scope.
	const deckTitle = phone ? 'Settings' : 'Deck settings';
	const slideTitle = phone ? 'Settings' : 'Slide settings';
	switch (tour) {
		case 'welcome': {
			const write: Row = { says: 'This is where you write, the way', at: phone ? /Compose — rich editor/ : EDITOR };
			const layout: Row = { says: 'The name above each slide is its layout', at: /^Layout: / };
			const source: Row = { says: 'Want the Markdown itself? Source', at: /Markdown source/ };
			const preview: Row = { says: 'And here is the result', at: PREVIEW };
			const strip: Row[] = [
				{ says: 'Every slide in your deck lives in this strip', at: /Slide navigator/, slides: [1, 3] },
				{ says: 'New slide brings you', at: /^New slide/ },
			];
			const look: Row = { says: 'Deck settings hold the palette', at: /Choose deck palette/, open: deckTitle };
			const posture: Row = { says: 'Read shows only the slides', at: /(Read|Write|Craft) — / };
			const ends: Row[] = [
				{ says: 'When you’re ready, Present plays', at: /^Present/ },
				{ says: 'Everything you can send someone lives under Share', at: /^Share/ },
				{ says: 'That is the whole shape of it' },
			];
			if (phone) return [{ says: 'Welcome to Feybon' }, write, layout, source, preview, ...strip, look, { says: 'Search finds everything', at: /^Search/, open: 'Menu' }, ...ends];
			const tools: Row[] = wide ? [{ says: 'Reshape shows', at: /^Reshape slide/ }, source, { says: 'Some problems have one sure fix', at: /^Fix all issues/ }] : [layout, source];
			return [{ says: 'Welcome to Feybon' }, write, preview, ...strip, ...tools, posture, look, { says: 'Search finds everything', at: /^Search/ }, ...ends];
		}
		case 'read':
			return [
				{ says: 'This is Read' },
				{ says: 'The strip along the bottom', at: /Slide navigator/, slides: [1, 3] },
				{ says: 'Light and dark are in the menu', at: /^Dark/, open: 'Menu' },
				{ says: 'Read as an article turns', at: /^Read as an article/ },
				{ says: 'Back to the deck', at: /^Back to the deck/ },
				{ says: 'And Edit this slide', at: /^Edit this slide/ },
				{ says: 'Present and Share are', at: /^Present/ },
				{ says: 'That is Read' },
			];
		case 'craft': {
			const deck: Row = { says: 'Deck settings change the whole deck', at: wide ? /^Deck scope/ : /^Slide & deck/, open: deckTitle };
			const slide: Row = { says: 'Slide settings change the slide', at: wide ? /^Slide settings/ : /^Slide scope/, open: slideTitle };
			const tail: Row[] = [
				{ says: 'Version history keeps', at: /^Version history/, open: 'Version history' },
				{ says: 'And Settings is your workspace', at: /^Settings/, open: 'Settings' },
				{ says: 'That is every panel' },
			];
			const named = (bar: RegExp, row: RegExp) => (wide ? bar : row);
			return [
				{ says: phone ? 'This is the full workshop' : 'This is Craft', at: phone || wide ? /^Toggle Coach/ : menu },
				{ says: 'Coach reads your deck', at: phone || wide ? /^Toggle Coach/ : /^Coach/, open: 'Coach' },
				{ says: 'Chat is the assistant', at: phone || wide ? /^Toggle Chat/ : /^Chat/, open: 'Chat' },
				{ says: 'Live lets you', at: named(/^Toggle Live/, /^Live/), open: 'Live' },
				{ says: 'Library holds', at: named(/^Open Library/, /^Library/), open: 'Library' },
				{ says: 'Views are for', at: named(/^Toggle Reader views/, /^Reader views/), open: 'Reader views' },
				...(wide ? [slide, deck] : [deck, slide]),
				...tail,
			];
		}
		case 'present':
			return [
				{ says: 'Present plays your deck full screen', at: /^Present/, open: PRESENT, part: true },
				{ says: touch ? 'Swipe to move' : 'Move with the arrow keys', at: /^Next slide/, open: PRESENT, slides: [1, 2] },
				{ says: 'Slides', at: /^Slides/, open: PRESENT },
				{ says: 'Venue sets', at: /^Venue/, open: PRESENT },
				{ says: 'Rehearse is', at: /^Rehearse/, open: PRESENT },
				{ says: 'Fullscreen', at: /^Fullscreen/, open: PRESENT },
				{ says: 'Captions show', at: /^Captions/, open: PRESENT },
				{ says: 'The rail shows', at: /^Progress rail/, open: PRESENT },
				{ says: touch ? 'Press the X' : 'Click the X', at: /^Exit present/, open: PRESENT, part: true },
				{ says: 'That is Present' },
			];
		case 'share': {
			const row = (says: string, at: RegExp): Row => ({ says, at, open: 'Share' });
			return [
				row('Share is where', /^Share/),
				row('Collaborate live', /^Collaborate live/),
				row('Present link', /^Present link/),
				row('PDF gives', /^PDF/),
				row('PowerPoint and', /^PowerPoint/),
				row('Images gives', /^Images/),
				row('Print deck', /^Print deck/),
				row('Webpage is', /^Webpage/),
				row('Captions makes', /^Captions/),
				row('Below that is the source', /^Markdown/),
				{ says: 'That is everything you need' },
			];
		}
		case 'first-look': {
			const compose = phone ? /Compose — rich editor/ : EDITOR;
			const result = phone ? /^Preview|studio-pane-preview/ : PREVIEW;
			return [
				{ says: 'The Studio builds' },
				{ says: 'Start with a blank deck', at: /You tell the story/ },
				{ says: '…“My First Deck.”', at: /New deck/ },
				{ says: 'Three lines of Markdown', at: compose },
				{ says: '…a boardroom title', at: result, draws: /Q4 Board Update/ },
				{ says: 'One number that matters', at: compose },
				{ says: 'The whole slide is the metric', at: result, draws: /127%/ },
				{ says: 'A few values in a list', at: compose },
				{ says: '…and the engine draws the chart', at: result, draws: /Where the platform bet is paying off/ },
				{ says: 'That fast', draws: /Where the platform bet is paying off/ },
			];
		}
	}
}

type Seen = {
	say: string;
	/** Every place the cursor came to rest, as the names around it from the inside out; "covered by …" when something lay over it. */
	at: string[];
	/** What was open, as titles, and for how long (ms). */
	open: Record<string, number>;
	slides: number[];
	drawn: string;
	/** How long the words were not wholly on screen (ms). */
	lost: number;
};

/** Runs in the page: writes down what each line of the tour had on screen, ten times a second. */
function watch(): void {
	const log: Seen[] = [];
	(window as unknown as { __tour: Seen[] }).__tour = log;
	let last = { x: Number.NaN, y: Number.NaN };
	let before = performance.now();
	// `closed` is a sheet or menu on its way out: it is leaving, not left open.
	const shown = (e: Element) => e.getClientRects().length > 0 && !e.closest('[inert], .vetrina-stage, [data-state="closed"]');
	const names = (el: Element | null) => {
		const out: string[] = [];
		for (let e = el; e && e !== document.body; e = e.parentElement) {
			const own = e.getAttribute('aria-label') ?? (e.matches('button, a, [role="menuitem"], [role="menuitemradio"]') ? (e.textContent ?? '').trim() : '');
			if (own) out.push(own);
			else if (e.id.startsWith('studio-pane')) out.push(e.id);
		}
		return out.join(' < ');
	};
	const title = (e: Element) => (e.querySelector('[aria-label="Exit present"]') ? 'Present' : e.getAttribute('role') === 'menu' ? (e.querySelector('[data-demo="mode-dark"]') ? 'Menu' : '') : (e.querySelector('h2')?.textContent ?? e.getAttribute('aria-label') ?? '').trim().replace(/^Share “.*/, 'Share'));
	setInterval(() => {
		const now = performance.now();
		const since = now - before;
		before = now;
		const stage = document.querySelector('.vetrina-stage');
		const say = stage?.querySelector('.vetrina-narration')?.textContent?.trim() ?? '';
		if (!stage || !say || /^(click|press) anywhere/.test(say)) return;
		let line = log.at(-1);
		if (line?.say !== say) {
			line = { say, at: [], open: {}, slides: [], drawn: '', lost: 0 };
			log.push(line);
		}
		const words = stage.querySelector('.vetrina-narration')?.getBoundingClientRect();
		if (!words?.height || words.top < 0 || words.left < 0 || words.bottom > innerHeight || words.right > innerWidth) line.lost += since;
		const cursor = document.querySelector<HTMLElement>('.vetrina-cursor');
		const x = Number.parseFloat(cursor?.style.left ?? '');
		const y = Number.parseFloat(cursor?.style.top ?? '');
		if (x === last.x && y === last.y) {
			// What is painted there: the words, Exit, or the bar. The gradient style's own box spans the screen and hides nothing.
			const over = [...document.querySelectorAll('.vetrina-caption, .vetrina-narration, .vetrina-exit')].find((e) => {
				if (e.matches('.vetrina-caption') && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') return false;
				const r = e.getBoundingClientRect();
				return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
			});
			const at = (over ? `covered by ${over.className}: ` : '') + names(document.elementsFromPoint(x, y).find((e) => !e.closest('.vetrina-stage')) ?? null);
			if (!line.at.includes(at)) line.at.push(at);
		}
		last = { x, y };
		const open = [...document.querySelectorAll('[role="dialog"], [role="menu"], [data-studio-pane], [data-settings-dock]')].filter((e) => shown(e)).map(title).filter(Boolean);
		const key = [...new Set(open)].sort().join(' + ');
		line.open[key] = (line.open[key] ?? 0) + since;
		const inPresent = [...document.querySelectorAll('[role="dialog"]')].find((e) => e.querySelector('[aria-label="Exit present"]'));
		const slide = inPresent ? Number(inPresent.textContent?.match(/(\d+)\s*\/\s*\d+/)?.[1]) : Number(document.querySelector('[aria-label="Slide navigator"] [aria-current="true"]')?.getAttribute('aria-label')?.match(/^Slide (\d+)/)?.[1]);
		if (slide && !line.slides.includes(slide)) line.slides.push(slide);
		const frame = document.querySelector<HTMLIFrameElement>('#studio-pane-preview [aria-label="Live deck preview"] iframe.live');
		if (frame && shown(frame)) line.drawn += ` ${frame.contentDocument?.querySelector('.feybon')?.textContent?.trim().slice(0, 300) ?? ''}`;
	}, 100);
}

/** A panel has to stay long enough to be looked at, not flash by. */
const EXPLAINED_MS = 2000;

function faults(rows: Row[], log: Seen[], oneSlot: boolean): string[] {
	const out: string[] = [];
	const said = log.map((l) => l.say);
	rows.forEach((row, i) => {
		const line = log.find((l) => l.say.startsWith(row.says));
		if (!line) {
			out.push(`never said: "${row.says}"`);
			return;
		}
		const where = `"${row.says}"`;
		if (row.at && !line.at.some((a) => a.split(' < ').some((n) => row.at?.test(n)))) out.push(`${where}: the cursor should rest on ${row.at}, and rested on ${JSON.stringify(line.at)}`);
		if (row.open && (line.open[row.open] ?? 0) < (row.part ? 500 : EXPLAINED_MS)) out.push(`${where}: "${row.open}" should be open alone, and what was open is ${JSON.stringify(line.open)}`);
		// Anything else that was open. The menu is the way to a panel; where every pane shares one slot, the last one stays until this one takes its
		// place, and so does the other tab of the settings panel.
		const before = rows[i - 1]?.open ?? '';
		const takesItsPlace = oneSlot || row.open === PRESENT || (row.open === 'Slide settings' && before === 'Deck settings');
		const allowed = new Set(['', row.open ?? '', 'Menu', ...(takesItsPlace ? [before] : [])]);
		for (const k of Object.keys(line.open)) if (!allowed.has(k)) out.push(`${where}: "${k}" was left open`);
		for (const n of row.slides ?? []) if (!line.slides.includes(n)) out.push(`${where}: slide ${n} should show, and the slides were ${JSON.stringify(line.slides)}`);
		if (line.lost > 500) out.push(`${where}: the words were off the screen for ${Math.round(line.lost)} ms`);
		if (row.draws && !row.draws.test(line.drawn)) out.push(`${where}: the preview should show ${row.draws}`);
	});
	for (const s of said) if (!rows.some((r) => s.startsWith(r.says))) out.push(`said, and not in the table: "${s}"`);
	const order = log.map((l) => rows.findIndex((r) => l.say.startsWith(r.says))).filter((i) => i >= 0);
	if (order.some((n, i) => i > 0 && n < order[i - 1])) out.push(`said out of order: ${JSON.stringify(said)}`);
	return out;
}

/** What the visitor has on screen: the pane or the stop they chose, the slide, light or dark. */
const view = (page: Page) =>
	page.evaluate(() => ({
		// The bars only: what the editor's own toolbar has pressed follows the caret.
		pressed: [...document.querySelectorAll('header [aria-pressed="true"], nav [aria-pressed="true"], fieldset [aria-pressed="true"]')].filter((e) => e.getClientRects().length && !e.closest('[role="dialog"], #studio-pane-editor')).map((e) => e.getAttribute('aria-label') ?? e.textContent?.trim()).sort(),
		mode: document.documentElement.dataset.mode,
		slide: document.querySelector('[aria-label="Slide navigator"] [aria-current="true"]')?.getAttribute('aria-label'),
	}));

export async function everyStep(page: Page, tour: Tour, device: Device): Promise<void> {
	await page.setViewportSize(SIZE[device]);
	// Captions only: the recorded voice keeps the same time, and no machine has to play it.
	await page.route('**/lesson-voice/**', (r) => r.abort());
	const stalled: string[] = [];
	page.on('console', (m) => {
		if (m.text().includes('until() advanced')) stalled.push(m.text());
	});
	// Compose, as the Studio ships; the fixture would open Source.
	await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ editMode: 'compose', ...JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}') })));
	await gotoStudio(page);
	// A view of the visitor's own: the third slide, and on a phone the editor.
	await page.locator('[aria-label^="Slide 3"]').first().click();
	await expect(page.locator('[aria-label="Slide navigator"] [aria-current="true"]')).toHaveAttribute('aria-label', /^Slide 3/);
	if (device === 'phone') await page.getByRole('button', { name: 'Compose — rich editor' }).click();
	const before = await view(page);

	if (device === 'phone') {
		await page.getByRole('button', { name: 'Menu', exact: true }).click();
		await page.getByRole('button', { name: 'Show me' }).click();
	} else await openShowMe(page);
	await page.evaluate(watch);
	await page.locator(`[data-tour="${tour}"]`).first().click();
	const stage = page.locator('.vetrina-stage');
	await expect(stage).toBeVisible();
	await expect(stage).toHaveCount(0, { timeout: 240_000 });

	const log = await page.evaluate(() => (window as unknown as { __tour: Seen[] }).__tour);
	await test.info().attach('tour.json', { body: JSON.stringify(log, null, 1), contentType: 'application/json' });
	expect([...faults(script(tour, device), log, device === 'tabletSideways' || device === 'desktop'), ...stalled]).toEqual([]);

	if (tour === 'first-look') return; // it leaves the visitor on the deck it built (demo.spec.ts)
	await expect(page.locator('[data-welcome="end"]')).toBeVisible();
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect.poll(() => view(page)).toEqual(before);
}
