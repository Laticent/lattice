import type { Page } from '@playwright/test';
import { schedulerDrained } from './barriers';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';

// EVERY STEP OF EVERY TOUR, ON EVERY SCREEN (the specs beside this file run it: tour-steps-*.spec.ts).
//
// A tour that reaches its end can still have pointed at the wrong thing all the way there. This runs one from the menu
// to its last card, with nobody touching it, and watches the page the way a visitor does: what the caption says, what
// is under the cursor while it says it, which panel is open, which slide shows. It then compares that with the table
// below, which is written from the words, not from the tour's own script, so the two can disagree:
//
//   - the lines are these, in this order, and no others;
//   - the cursor comes to rest on the named control, on screen, and neither the caption nor Exit lies over it or over
//     the title of the panel it opened;
//   - the panel the line is about opens, stays while it is explained, and no other one is open then;
//   - the thing the line promises happens (the slide turns, the chart is drawn);
//   - at the end nothing is left open, and the visitor has the view they had before;
//   - Go further opens the next tour, and stopping that one gives the view back too.

export type Device = 'phone' | 'tabletNarrow' | 'tablet' | 'tabletSideways' | 'desktop';
export const SIZE: Record<Device, { width: number; height: number }> = {
	phone: { width: 390, height: 844 },
	/** An iPad mini: under 768 px the header drops Present and Share, and Present drops Stage. */
	tabletNarrow: { width: 744, height: 1133 },
	tablet: { width: 820, height: 1180 },
	tabletSideways: { width: 1180, height: 820 },
	desktop: { width: 1440, height: 900 },
};
export const TOURS = ['welcome', 'read', 'craft', 'present', 'share', 'first-look'] as const;
type Tour = (typeof TOURS)[number];
const NEXT: Partial<Record<Tour, Tour>> = { welcome: 'read', read: 'craft', craft: 'present', present: 'share' };

type Row = {
	/** How the line starts. */
	says: string;
	/** The control the cursor rests on while it is said: its name, or its pane's id. */
	at?: RegExp;
	/** The panel that is open while it is said, by its title. */
	open?: string;
	/** The panel opens or closes on a word of this line, so it shows for a part of it only. */
	part?: boolean;
	/** The ☰ menu is the way to it. */
	menu?: boolean;
	/** The deck shows as an article. */
	article?: boolean;
	/** Slides the line shows, by number: each must be the current one at some moment of it. */
	slides?: number[];
	/** Words the live slide must show during it. */
	draws?: RegExp;
};

const EDITOR = /studio-pane-editor/;
const PREVIEW = /studio-pane-preview/;
const PRESENT = 'Present';

/** What a script needs to know about the screen it runs on. */
const layout = (device: Device) => {
	const phone = device === 'phone';
	return {
		phone,
		wide: device === 'tabletSideways' || device === 'desktop',
		touch: device !== 'desktop',
		narrow: device === 'tabletNarrow',
		// A phone's sheet holds both scopes under one name; beside the slide the heading names the scope.
		deckTitle: phone ? 'Settings' : 'Deck settings',
		slideTitle: phone ? 'Settings' : 'Slide settings',
	};
};
type Layout = ReturnType<typeof layout>;

function welcomeRows({ phone, wide, narrow, deckTitle }: Layout): Row[] {
	const write: Row = { says: 'This is where you write, the way', at: phone ? /Compose — rich editor/ : EDITOR };
	const names: Row = { says: 'The name above each slide is its layout', at: /^Layout: / };
	const source: Row = { says: 'Want the Markdown itself? Source', at: /Markdown source/ };
	const preview: Row = { says: 'And here is the result', at: PREVIEW };
	const strip: Row[] = [
		{ says: 'Every slide in your deck lives in this strip', at: /Slide navigator/, slides: [1, 3] },
		{ says: 'New slide brings you', at: /^New slide/ },
	];
	const look: Row = { says: 'Deck settings hold the palette', at: /Choose deck palette/, open: deckTitle, menu: !phone && !wide };
	const posture: Row = { says: 'Read shows only the slides', at: /(Read|Write|Craft) — / };
	const ends: Row[] = [
		{ says: 'When you’re ready, Present shows', at: /^Present/, menu: narrow },
		{ says: 'Everything you can send someone lives under Share', at: /^Share/, menu: narrow },
		{ says: 'That is the whole shape of it' },
	];
	if (phone) return [{ says: 'Welcome to Feybon' }, write, names, source, preview, ...strip, look, { says: 'Search finds commands', at: /^Search/, open: 'Menu', menu: true }, ...ends];
	const tools: Row[] = wide ? [{ says: 'Reshape shows', at: /^Reshape slide/ }, source, { says: 'Some problems have one sure fix', at: /^Fix all issues/ }] : [names, source];
	return [{ says: 'Welcome to Feybon' }, write, preview, ...strip, ...tools, posture, look, { says: 'Search finds commands', at: /^Search/ }, ...ends];
}

function readRows({ narrow }: Layout): Row[] {
	return [
		{ says: 'This is Read' },
		{ says: 'The strip along the bottom', at: /Slide navigator/, slides: [1, 3] },
		{ says: 'Light and dark are in the menu', at: /^Dark/, open: 'Menu', menu: true },
		{ says: 'Read as an article turns', at: /^Read as an article/, article: true },
		{ says: 'Back to the deck', at: /^Back to the deck/ },
		{ says: 'And Edit this slide', at: /^Edit this slide/ },
		{ says: 'Present and Share are', at: /^Present/, menu: narrow },
		{ says: 'That is Read' },
	];
}

function craftRows({ phone, wide, deckTitle, slideTitle }: Layout): Row[] {
	const deck: Row = { says: 'Deck settings change the whole deck', at: wide ? /^Deck scope/ : /^Slide & deck/, open: deckTitle, menu: !phone && !wide };
	const slide: Row = { says: 'Slide settings change the slide', at: wide ? /^Slide settings/ : /^Slide scope/, open: slideTitle };
	const tail: Row[] = [
		{ says: 'Version history keeps', at: /^Version history/, open: 'Version history', menu: true },
		{ says: 'And Settings is your workspace', at: /^Settings/, open: 'Settings', menu: true },
		{ says: 'That is every panel' },
	];
	const named = (bar: RegExp, row: RegExp) => (wide ? bar : row);
	return [
		{ says: phone ? 'This is the full workshop' : 'This is Craft', at: phone || wide ? /^Toggle Coach/ : /^(Menu|More controls)\b/ },
		{ says: 'Coach reads your deck', at: phone || wide ? /^Toggle Coach/ : /^Coach/, open: 'Coach', menu: !phone && !wide },
		{ says: 'Chat is the assistant', at: phone || wide ? /^Toggle Chat/ : /^Chat/, open: 'Chat', menu: !phone && !wide },
		{ says: 'Live lets you', at: named(/^Toggle Live/, /^Live/), open: 'Live', menu: !wide },
		{ says: 'Library holds', at: named(/^Open Library/, /^Library/), open: 'Library', menu: !wide },
		{ says: 'Views are for', at: named(/^Toggle Reader views/, /^Reader views/), open: 'Reader views', menu: !wide },
		...(wide ? [slide, deck] : [deck, slide]),
		...tail,
	];
}

function presentRows({ touch, narrow }: Layout): Row[] {
	return [
		{ says: 'Present fills this window', at: /^Present/, open: PRESENT, part: true, menu: narrow },
		{ says: touch ? 'Swipe to move' : 'Move with the arrow keys', at: /^Next slide/, open: PRESENT, slides: [1, 2] },
		{ says: 'Slides', at: /^Slides/, open: PRESENT },
		{ says: 'This is the venue', at: /^Venue/, open: PRESENT },
		{ says: 'Rehearse is', at: /^Rehearse/, open: PRESENT },
		{ says: 'Fullscreen', at: /^Fullscreen/, open: PRESENT },
		{ says: 'Captions show', at: /^Captions/, open: PRESENT },
		{ says: 'The rail shows', at: /^Progress rail/, open: PRESENT },
		{ says: touch ? 'Press the X' : 'Click the X', at: /^Exit present/, open: PRESENT, part: true },
		{ says: 'That is Present' },
	];
}

function shareRows({ narrow }: Layout): Row[] {
	const row = (says: string, at: RegExp): Row => ({ says, at, open: 'Share' });
	return [
		{ ...row('Share is where', /^Share/), menu: narrow },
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

function firstLookRows({ phone }: Layout): Row[] {
	const compose = phone ? /Compose — rich editor/ : EDITOR;
	const result = phone ? /^Preview|studio-pane-preview/ : PREVIEW;
	return [
		{ says: 'The Studio builds' },
		{ says: 'Start with a blank deck', at: /You tell the story/ },
		{ says: '…“My First Deck.”', at: /New deck/ },
		{ says: 'A few lines of text', at: compose },
		{ says: '…a boardroom title', at: result, draws: /Q4 Board Update/ },
		{ says: 'One number that matters', at: compose },
		{ says: 'The whole slide is the metric', at: result, draws: /127%/ },
		{ says: 'A few values in a list', at: compose },
		{ says: '…and the engine draws the chart', at: result, draws: /Where the platform bet is paying off/ },
		{ says: 'That fast', draws: /Where the platform bet is paying off/ },
	];
}

const SCRIPTS: Record<Tour, (on: Layout) => Row[]> = { welcome: welcomeRows, read: readRows, craft: craftRows, present: presentRows, share: shareRows, 'first-look': firstLookRows };
const script = (tour: Tour, device: Device): Row[] => SCRIPTS[tour](layout(device));

type Seen = {
	say: string;
	/** Every place the cursor came to rest: the names around it from the inside out, whether the caption or Exit lay over it, and how long (ms). */
	rests: { at: string; covered: boolean; ms: number }[];
	/** How long the caption or Exit lay over the title of an open panel (ms), and how long the resting cursor lay over its words. */
	titleCovered: number;
	titleUnderCursor: number;
	/** How long the cursor rested off the edge of the screen (ms). */
	away: number;
	/** How long the deck was there to read as an article (ms). */
	article: number;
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
	const landed: string[] = [];
	Object.assign(window, { __tour: log, __landed: landed });
	// Each time the cursor arrives: the bar is off the whole control, not only off the point it rests on, and off any note of
	// the app's own. A pane too tall to stand clear of the bar is judged by where the cursor rests, below.
	const cross = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
	document.addEventListener(
		'vetrina:landed',
		(e) => {
			const target: unknown = (e as CustomEvent).detail?.target;
			const bar = document.querySelector('.vetrina-caption')?.getBoundingClientRect();
			if (!bar || !(target instanceof Element)) return;
			const box = target.getBoundingClientRect();
			const say = document.querySelector('.vetrina-narration')?.textContent?.slice(0, 40);
			const on = names(target) || target.tagName;
			landed.push(box.height + bar.height + 100 < innerHeight && cross(bar, box) ? `"${say}": the caption (${Math.round(bar.top)} to ${Math.round(bar.bottom)}) lay over "${on}" (${Math.round(box.top)} to ${Math.round(box.bottom)})` : '');
			for (const note of document.querySelectorAll('[data-present-hint], [data-sonner-toast]')) if (cross(bar, note.getBoundingClientRect())) landed.push(`"${say}": the caption lay over the note "${note.textContent?.slice(0, 40)}"`);
		},
		true,
	);
	let last = { x: Number.NaN, y: Number.NaN };
	let before = performance.now();
	let seen = { say: '', key: '', article: false };
	// `closed` is a sheet or menu on its way out: it is leaving, not left open.
	const shown = (e: Element) => e.getClientRects().length > 0 && !e.closest('[inert], .vetrina-stage, [data-state="closed"]');
	const names = (el: Element | null) => {
		const out: string[] = [];
		for (let e = el; e && e !== document.body; e = e.parentElement) {
			const own = e.getAttribute('aria-label') ?? (e.matches('button, a, [role="menuitem"], [role="menuitemradio"]') ? (e.textContent ?? '').trim() : '');
			if (own) out.push(own);
			else if (/^(studio-pane|editor-host)/.test(e.id)) out.push(e.id);
		}
		return out.join(' < ');
	};
	const title = (e: Element) => (e.querySelector('[aria-label="Exit present"]') ? 'Present' : e.getAttribute('role') === 'menu' ? (e.querySelector('[data-demo="mode-dark"]') ? 'Menu' : '') : (e.querySelector('h2')?.textContent ?? e.getAttribute('aria-label') ?? '').trim().replace(/^Share “.*/, 'Share'));
	setInterval(() => {
		const now = performance.now();
		// A page that froze says nothing about the time it was frozen, except that what was up before and after was up all along.
		const gap = now - before;
		const since = Math.min(gap, 250);
		before = now;
		const stage = document.querySelector('.vetrina-stage');
		const say = stage?.querySelector('.vetrina-narration')?.textContent?.trim() ?? '';
		if (!stage || !say || /^(click|press) anywhere/.test(say)) return;
		let line = log.at(-1);
		if (line?.say !== say) {
			line = { say, rests: [], titleCovered: 0, titleUnderCursor: 0, article: 0, away: 0, open: {}, slides: [], drawn: '', lost: 0 };
			log.push(line);
		}
		const words = stage.querySelector('.vetrina-narration')?.getBoundingClientRect();
		if (!words?.height || words.top < 0 || words.left < 0 || words.bottom > innerHeight || words.right > innerWidth) line.lost += since;
		const cursor = document.querySelector<HTMLElement>('.vetrina-cursor');
		const x = Number.parseFloat(cursor?.style.left ?? '');
		const y = Number.parseFloat(cursor?.style.top ?? '');
		// What is painted over the page: the words, Exit, or the bar. The gradient style's own box spans the screen and hides nothing.
		const over = [...document.querySelectorAll('.vetrina-caption, .vetrina-narration, .vetrina-exit')].filter((e) => !e.matches('.vetrina-caption') || getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').map((e) => e.getBoundingClientRect());
		if (x === last.x && y === last.y) {
			const covered = over.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
			const at = names(document.elementsFromPoint(x, y).find((e) => !e.closest('.vetrina-stage')) ?? null);
			const rest = line.rests.at(-1);
			if (rest?.at === at && rest.covered === covered) rest.ms += since;
			else line.rests.push({ at, covered, ms: since });
		}
		const resting = x === last.x && y === last.y;
		last = { x, y };
		const panels = [...document.querySelectorAll('[role="dialog"], [role="menu"], [data-studio-pane], [data-settings-dock]')].filter((e) => shown(e));
		const open = panels.map(title).filter(Boolean);
		const titles = panels.flatMap((e) => [...e.querySelectorAll('h2')].slice(0, 1)).map((e) => e.getBoundingClientRect());
		if (titles.some((t) => t.width && over.some((r) => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top))) line.titleCovered += since;
		// The arrow's own size, from its tip. A phone's title runs the width of the sheet, so it is the words that count.
		const titleWords = panels.flatMap((e) => [...e.querySelectorAll('h2')].slice(0, 1)).map((e) => {
			const range = document.createRange();
			range.selectNodeContents(e);
			return range.getBoundingClientRect();
		});
		if (resting && titleWords.some((t) => t.width && x < t.right && x + 14 > t.left && y < t.bottom && y + 18 > t.top)) line.titleUnderCursor += since;
		if (resting && (x < 0 || y < 0 || x > innerWidth || y > innerHeight)) line.away += since;
		const key = [...new Set(open)].sort().join(' + ');
		const article = !!document.querySelector('.st-read-article');
		line.open[key] = (line.open[key] ?? 0) + (seen.say === say && seen.key === key ? gap : since);
		if (article) line.article += seen.say === say && seen.article ? gap : since;
		seen = { say, key, article };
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
		const named = (r: Seen['rests'][number]) => r.at.split(' < ').some((n) => row.at?.test(n));
		if (row.at && !line.rests.some((r) => !r.covered && named(r))) out.push(`${where}: the cursor should rest on ${row.at} in plain sight, and its rests were ${JSON.stringify(line.rests)}`);
		if (row.at) for (const r of line.rests) if (r.covered && r.ms > 1000) out.push(`${where}: the caption lay over the cursor on "${r.at}" for ${Math.round(r.ms)} ms`);
		// Only where the line opens the panel: a line about a row low in it may put the caption over the title.
		if (row.open !== rows[i - 1]?.open && line.titleCovered > 1000) out.push(`${where}: the caption lay over the panel's title for ${Math.round(line.titleCovered)} ms`);
		// A sheet may slide in under the cursor that opened it; the cursor has to leave, and a slow machine takes up to 1.5 s.
		if (line.titleUnderCursor > 2500) out.push(`${where}: the cursor rested on the words of the panel's title for ${Math.round(line.titleUnderCursor)} ms`);
		if (line.away > 1000) out.push(`${where}: the cursor was off the screen for ${Math.round(line.away)} ms`);
		if (row.article && line.article < 1000) out.push(`${where}: the article was there for ${Math.round(line.article)} ms`);
		if (row.open && (line.open[row.open] ?? 0) < (row.part ? 500 : EXPLAINED_MS)) out.push(`${where}: "${row.open}" should be open alone, and what was open is ${JSON.stringify(line.open)}`);
		// Anything else that was open. The menu may show on a line that goes through it and at the end of the line before; where every pane shares
		// one slot, the last one stays until this one takes its place, and so does the other tab of the settings panel.
		const before = rows[i - 1]?.open ?? '';
		const takesItsPlace = oneSlot || row.open === PRESENT || (row.open === 'Slide settings' && before === 'Deck settings');
		const allowed = new Set(['', row.open ?? '', ...(row.menu || rows[i + 1]?.menu ? ['Menu'] : []), ...(takesItsPlace ? [before] : [])]);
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

/** What the visitor has on screen: the pane or the stop they chose, the panels beside it, the slide, light or dark. */
const view = (page: Page) =>
	page.evaluate(() => {
		const seen = (e: Element) => e.getClientRects().length > 0 && !e.closest('[inert], [data-state="closed"]');
		return {
			// The bars only: what the editor's own toolbar has pressed follows the caret.
			pressed: [...document.querySelectorAll('header [aria-pressed="true"], nav [aria-pressed="true"], fieldset [aria-pressed="true"]')].filter((e) => seen(e) && !e.closest('[role="dialog"], #studio-pane-editor')).map((e) => e.getAttribute('aria-label') ?? e.textContent?.trim()).sort(),
			open: [...document.querySelectorAll('[role="dialog"], [role="menu"], [data-studio-pane], [data-settings-dock]')].filter(seen).map((e) => e.querySelector('h2')?.textContent?.trim() ?? e.getAttribute('role') ?? '').filter(Boolean).sort(),
			mode: document.documentElement.dataset.mode,
			slide: document.querySelector('[aria-label="Slide navigator"] [aria-current="true"]')?.getAttribute('aria-label'),
		};
	});

const stage = (page: Page) => page.locator('.vetrina-stage');

/** Open the Studio at this size, in a view of the visitor's own: the third slide, and the stop, pane or panel given. */
async function visit(page: Page, device: Device, own: 'Read' | 'Write' | 'Craft' | 'Coach'): Promise<Awaited<ReturnType<typeof view>>> {
	// A phone project brings its own size, with the browser's bars taken off.
	if (test.info().project.name !== 'webkit-phone') await page.setViewportSize(SIZE[device]);
	// Captions only: the recorded voice keeps the same time, and no machine has to play it.
	await page.route('**/lesson-voice/**', (r) => r.abort());
	// Compose, as the Studio ships; the fixture would open Source.
	await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ editMode: 'compose', ...JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}') })));
	await gotoStudio(page);
	await page.locator('[aria-label^="Slide 3"]').first().click();
	await expect(page.locator('[aria-label="Slide navigator"] [aria-current="true"]')).toHaveAttribute('aria-label', /^Slide 3/);
	if (device === 'phone') await page.getByRole('button', { name: 'Compose — rich editor' }).click();
	else if (own === 'Coach') {
		if (device === 'desktop' || device === 'tabletSideways') await page.getByRole('button', { name: 'Toggle Coach' }).first().click();
	} else await page.getByRole('button', { name: new RegExp(`^${own} — `) }).click();
	let was = '';
	// The panel slides in, so the view counts once it has stopped changing.
	await expect.poll(async () => {
		const now = JSON.stringify(await view(page));
		const same = now === was;
		was = now;
		return same;
	}).toBe(true);
	return view(page);
}

async function startTour(page: Page, tour: Tour, device: Device): Promise<void> {
	if (device === 'phone') {
		await page.getByRole('button', { name: 'Menu', exact: true }).click();
		await page.getByRole('button', { name: 'Show me' }).click();
	} else await openShowMe(page);
	await page.evaluate(watch);
	await page.locator(`[data-tour="${tour}"]`).first().click();
	await expect(stage(page)).toBeVisible();
}

/** The visitor's view is back, and it stays: nothing opens again behind a tour that has gone. */
async function viewIsBack(page: Page, before: unknown): Promise<void> {
	await expect(stage(page)).toHaveCount(0);
	await expect.poll(() => view(page)).toEqual(before);
	// The menu comes back, if it does, as the panel it opened leaves: so once every closing one has gone and React has settled.
	await expect(page.locator('[role="dialog"][data-state="closed"], [role="menu"][data-state="closed"]')).toHaveCount(0);
	await schedulerDrained(page);
	expect(await view(page)).toEqual(before);
}

/** Where the visitor was before each tour, so that every stop and an open panel are given back by some run. */
const OWN = { welcome: 'Read', read: 'Write', craft: 'Write', present: 'Coach', share: 'Write', 'first-look': 'Craft' } as const;

/** The waits that gave up, as they are reported. */
function stalls(page: Page): string[] {
	const out: string[] = [];
	page.on('console', (m) => {
		if (m.text().includes('until() advanced')) out.push(m.text());
	});
	return out;
}

/** Wait for a running tour to end, and say what was wrong on the way. */
async function toTheEnd(page: Page, rows: Row[], oneSlot: boolean): Promise<string[]> {
	// As long as it keeps talking it is running; no line takes a minute.
	for (let lines = 0; lines >= 0; ) {
		const more = await page.waitForFunction((n) => (document.querySelector('.vetrina-stage') ? (window as unknown as { __tour: Seen[] }).__tour.length > n && 1 : -1), lines, { timeout: 60_000 });
		lines = (await more.jsonValue()) === -1 ? -1 : await page.evaluate(() => (window as unknown as { __tour: Seen[] }).__tour.length);
	}

	const log = await page.evaluate(() => (window as unknown as { __tour: Seen[] }).__tour);
	await test.info().attach('tour.json', { body: JSON.stringify(log, null, 1), contentType: 'application/json' });
	const landed = await page.evaluate(() => (window as unknown as { __landed: string[] }).__landed);
	expect(landed.length, 'times the cursor arrived').toBeGreaterThan(1);
	return [...faults(rows, log, oneSlot), ...landed.filter(Boolean)];
}

export async function everyStep(page: Page, tour: Tour, device: Device): Promise<void> {
	const stalled = stalls(page);
	const before = await visit(page, device, OWN[tour]);
	await startTour(page, tour, device);
	const found = await toTheEnd(page, script(tour, device), device === 'tabletSideways' || device === 'desktop');
	expect([...found, ...stalled]).toEqual([]);

	if (tour === 'first-look') return; // it leaves the visitor on the deck it built (demo.spec.ts)
	await expect(page.locator('[data-welcome="end"]')).toBeVisible();
	const next = NEXT[tour];
	if (next) {
		await page.getByRole('button', { name: `Go further: ${next} tour` }).click();
		await expect(page.locator('.vetrina-narration')).toContainText(script(next, device)[0].says);
		await page.keyboard.press('Escape');
	} else await page.getByRole('button', { name: 'Start building' }).click();
	await viewIsBack(page, before);
}

/** Stop a tour while it has something open: a panel from the bar, one from the menu, and Present. */
export async function stopHalfway(page: Page, device: Device): Promise<void> {
	const before = await visit(page, device, 'Write');
	for (const [tour, says, open] of [
		['craft', 'Chat is the assistant', 'Chat'],
		['craft', 'Library holds', 'Library'],
		['present', 'This is the venue', null],
	] as const) {
		await startTour(page, tour, device);
		await expect(page.locator('.vetrina-narration')).toContainText(says, { timeout: 90_000 });
		if (open) await expect(page.getByRole('heading', { name: open, exact: true }).first()).toBeVisible();
		else await expect(page.getByRole('button', { name: 'Exit present' })).toBeVisible();
		await page.keyboard.press('Escape');
		await viewIsBack(page, before);
	}
}

/** The Playground's tour: what it says and points at depends on what the screen shows. */
function playgroundRows(device: Device): Row[] {
	const desktop = device === 'desktop';
	return [
		{ says: 'Welcome to the Playground' },
		{ says: 'This switch flips between', at: /^(Explore|Edit)\b/ },
		{ says: 'Pick any component', at: /^Pick a layout/ },
		{ says: desktop ? 'Step through with the arrow keys' : 'Swipe, or press Next', at: /^Layout walkthrough/ },
		{ says: 'The Step menu', at: /^Jump to slide/ },
		{ says: 'In Edit you see', at: /^editor-host/ },
		{ says: 'Galleries load', at: /^Galleries/ },
		{ says: 'Deck settings hold', at: /^Deck settings/ },
		desktop ? { says: 'This palette colors the site', at: /^Palette/ } : { says: 'The menu has a palette for the site', at: /^Menu/ },
		{ says: 'That is the Playground. Explore the catalog, grab any deck, and make it yours. The ' + (device === 'phone' ? 'question mark' : 'Tour button') },
	];
}

/** Every step of the Playground's tour, from its start card, and the visitor's own view back at the end. */
export async function playgroundSteps(page: Page, device: Device): Promise<void> {
	const stalled = stalls(page);
	if (test.info().project.name !== 'webkit-phone') await page.setViewportSize(SIZE[device]);
	await page.goto('/playground/?tour=1');
	const start = page.locator('[data-welcome="silent"]');
	await expect(start).toBeVisible();
	const before = await page.locator('body').getAttribute('data-view');
	await page.evaluate(watch);
	await start.click();
	await expect(stage(page)).toBeVisible();
	expect([...(await toTheEnd(page, playgroundRows(device), false)), ...stalled]).toEqual([]);
	await expect(page.locator('body')).toHaveAttribute('data-view', before ?? '');
}
