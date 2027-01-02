import type { Locator, Page } from '@playwright/test';
import { feybonCutAdapter } from '../../lib/core/lente-cut.mjs';
import { approvalHashV2, openDoc } from '../src/lib/lente/index';
import { pauseFrames, stepFrame } from './frame-clock';
import { GUIDE_DECK, type Mark, marksOf, proportionMisses, readToEnd as readMarksToEnd, recordMarks } from './guide-marks';
import { holdReading } from './hold-reading';
import { expect, gotoStudio, test, typeDeck } from './studio-fixture';

// A PLAY PRESSED BEFORE THE FULL READING IS IN WAITS FOR IT (src/components/studio/present-play-wait.ts, issue #4824). Present
// opens on a quick reading of the Markdown; the full one, which knows which sentence is which bullet, comes from a file of
// its own. A slide already being read never took it: somber lit the biggest figure instead of the key beat, the Guide
// drew other marks, and a slide paused early started over. The hand's side is in present-guide.spec.ts.
//
// That file is held here, so every run is the early press on any machine, and the page's clock is stepped: the 6 s limit
// and the reading run on virtual time (HARD RULE #32).

test.describe.configure({ timeout: 180_000 });

const TITLE = 'The quarter, line by line';
const KEY = 'Hiring continued on plan';
const FIGURE = 'ARR closed at $48.6M';
const NEXT_KEY = 'Two offices open in May';
const FRAMES_PER_S = 1000 / 16;

const deck = (delivery: string) =>
	[
		'---', 'marp: true', 'palette: indaco', `delivery: ${delivery}`, '---', '',
		`## ${TITLE}`, '', `- ${KEY} across every team.`, `- ${FIGURE}, ahead of plan.`, '- The office move finished in August.', '',
		'---', '',
		'## What comes next', '', `- ${NEXT_KEY}.`, '- Spending falls to $12.4M.', '- The board meets in June.', '',
	].join('\n');

/** `slide` is the picture on show and `page` the counter: for a moment between two slides they differ. */
type Step = { slide: string; page: string; cue: number; lit: string };

const playButton = (dialog: Locator) => dialog.getByRole('button', { name: 'Play the presentation' });
const waiting = (dialog: Locator) => expect(dialog).toHaveAttribute('data-play-wait', 'press');
const reading = (dialog: Locator) => expect(dialog).not.toHaveAttribute('data-play-wait');

async function openPresent(page: Page, text: string, highlight = true) {
	await gotoStudio(page);
	await typeDeck(page, text);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	// A hang guard, not a speed check: with every core busy, Present's own files took up to 20 s to load here.
	await expect(dialog.getByText(/^\d \/ \d$/).first()).toBeVisible({ timeout: 60_000 });
	await page.keyboard.press('Home'); // it opens on the slide being written
	await expect(dialog.getByText(/^1 \/ \d$/)).toBeVisible();
	const captions = dialog.getByRole('button', { name: 'Captions' }); // the sentence being read is seen in them
	if ((await captions.getAttribute('aria-pressed')) !== 'true') await captions.click();
	if (highlight) await dialog.getByRole('button', { name: /^Highlight (on|off)/ }).click();
	return dialog;
}

/** Record every change of slide, sentence and lit bullet, in order. */
async function record(page: Page): Promise<() => Promise<Step[]>> {
	await page.evaluate(() => {
		const w = window as unknown as { __steps: { slide: string; page: string; cue: number; lit: string }[] };
		w.__steps = [];
		let watched: Document | null = null;
		const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? '';
		/** The bullets standing out while others are dimmed. */
		const litIn = (doc: Document | null) => {
			const items = [...(doc?.querySelectorAll('li') ?? [])].filter((li) => !li.parentElement?.closest('li'));
			const up = items.filter((li) => !li.classList.contains('fey-guide-dim'));
			return up.length < items.length ? up.map(text).join(' | ') : '';
		};
		const said = () => {
			const dialog = document.querySelector('[role="dialog"][data-narration]');
			const now = dialog?.querySelector('[data-cue][data-state="now"]');
			return { page: /(\d) \/ \d/.exec(text(dialog))?.[1] ?? '', cue: now ? Number(now.getAttribute('data-cue')) : -1 };
		};
		const read = () => {
			const doc = document.querySelector<HTMLIFrameElement>('[aria-label="Presented slide"] iframe.live')?.contentDocument ?? null;
			if (doc?.body && doc !== watched) {
				watched = doc;
				new MutationObserver(read).observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
			}
			const step = { slide: text(doc?.querySelector('h2')), ...said(), lit: litIn(doc) };
			if (JSON.stringify(step) !== JSON.stringify(w.__steps.at(-1))) w.__steps.push(step);
		};
		new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state', 'data-cue', 'data-narration', 'class'] });
		read();
	});
	return () => page.evaluate(() => (window as unknown as { __steps: { slide: string; page: string; cue: number; lit: string }[] }).__steps);
}

const litOn = (steps: Step[], slide: string) => steps.filter((s) => s.slide.startsWith(slide) && s.lit).map((s) => s.lit).filter((l, i, all) => l !== all[i - 1]);

/** A reader that was restarted goes back to no sentence (-1), or to an earlier one, before the slide is over. */
function readsOnce(steps: Step[], page: string, sentences: number) {
	const cues = steps.filter((s) => s.page === page).map((s) => s.cue).filter((c, i, all) => c !== all[i - 1]);
	while (cues[0] === -1) cues.shift(); // before the first sentence
	while (cues.at(-1) === -1) cues.pop(); // after the last
	expect(cues, `each sentence of slide ${page} is read once, in order`).toEqual(Array.from({ length: sentences }, (_, i) => i));
}

/** Step the clock, `batch` frames at a time, until `done` or a minute of the page's time has passed. */
async function stepUntil(page: Page, done: () => Promise<boolean>, batch: number) {
	for (let frames = 0; frames < 3750 && !(await done()); frames += batch) await stepFrame(page, batch);
}

/** Step the clock until the deck has been read to its end and stopped. */
async function readToEnd(page: Page, dialog: Locator) {
	await stepUntil(page, () => dialog.getByText('2 / 2', { exact: true }).isVisible(), 25);
	await expect(dialog.getByText('2 / 2', { exact: true }), 'autoplay went on to the next slide').toBeVisible();
	const play = playButton(dialog);
	await stepUntil(page, () => play.isVisible(), 25);
	await expect(play, 'the reading ended by itself').toBeVisible();
}

const TAGS = '@gecko @webkit-tablet @webkit-phone';

for (const [delivery, first] of [
	['somber', [KEY]],
	['restrained', [KEY, FIGURE, 'The office move']],
	['expressive', [KEY, FIGURE, 'The office move']],
] as const) {
	test(`${delivery}: an early Play waits, then lights the right bullets and reads each slide once ${TAGS}`, async ({ page }) => {
		const letIn = await holdReading(page);
		await page.clock.install();
		const dialog = await openPresent(page, deck(delivery));
		await pauseFrames(page);
		const steps = await record(page);
		await playButton(dialog).click();
		await stepFrame(page, Math.floor(5 * FRAMES_PER_S));
		await letIn(dialog);
		await readToEnd(page, dialog);
		const seen = await steps();
		const lit = litOn(seen, TITLE);
		expect(lit.length, lit.join(' → ')).toBe(first.length);
		for (const [i, text] of first.entries()) expect(lit[i]).toContain(text);
		expect(litOn(seen, 'What comes next')[0], 'the next slide').toContain(NEXT_KEY);
		readsOnce(seen, '1', 4);
		readsOnce(seen, '2', 4);
	});
}

test(`the press shows on the next frame, and the button or Escape takes it back ${TAGS}`, async ({ page }) => {
	const letIn = await holdReading(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'), false);
	await pauseFrames(page);
	const cue = dialog.locator('[data-cue="1"][data-state="now"]');
	for (const back of [() => dialog.getByRole('button', { name: 'Pause' }).click(), () => page.keyboard.press('Escape')]) {
		await playButton(dialog).click();
		await stepFrame(page);
		await waiting(dialog);
		await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
		await expect(dialog.getByRole('status').filter({ hasText: 'Getting the slide ready' })).toHaveCount(1);
		await back();
		await reading(dialog);
		await expect(playButton(dialog)).toBeVisible();
	}
	await letIn(dialog);
	await stepFrame(page, Math.floor(10 * FRAMES_PER_S));
	await expect(playButton(dialog), 'nothing plays later').toBeVisible();
	await expect(cue).toHaveCount(0);
});

// Sideways, a phone presents in the immersive look, whose icon rule once shrank the ring to a dot in the button's corner.
for (const sideways of [false, true]) {
	test(`the waiting ring goes round the button, inside its pill${sideways ? ', on a short wide screen' : ''} ${TAGS}`, async ({ page }) => {
		await holdReading(page);
		await page.clock.install();
		const dialog = await openPresent(page, deck('somber'), false);
		if (sideways) await page.setViewportSize({ width: 852, height: 393 });
		await expect(playButton(dialog)).toBeVisible();
		await pauseFrames(page);
		const before = await playButton(dialog).boundingBox();
		await playButton(dialog).click();
		await waiting(dialog);
		const at = await dialog.locator('[data-play-ring]').evaluate((ring) => {
			(ring as SVGElement).style.animation = 'none'; // a box turned part of the way is wider than its ring
			const box = (e: Element | null | undefined) => e?.getBoundingClientRect() ?? new DOMRect();
			const [r, b, p] = [box(ring), box(ring.parentElement?.querySelector('button')), box(ring.closest(ring.closest('[data-immersive]') ? '[data-smoke="pill"]' : '[data-smoke="flat"]'))]; // the pill that is painted
			return { gaps: [b.left - r.left, b.top - r.top, r.right - b.right, r.bottom - b.bottom].map((n) => Math.round(n)), inPill: r.top >= p.top && r.bottom <= p.bottom && r.left >= p.left, button: [b.width, b.height].map(Math.round) };
		});
		expect(new Set(at.gaps).size, `the same gap on every side: ${at.gaps}`).toBe(1);
		expect(at.gaps[0]).toBeGreaterThanOrEqual(3);
		expect(at.inPill, 'it stays inside the pill').toBe(true);
		expect(at.button, 'the button keeps its size').toEqual([before?.width ?? 0, before?.height ?? 0].map(Math.round));
	});
}

test(`after 6 s it plays the quick reading, and the full one landing at 9 s moves nothing ${TAGS}`, async ({ page }) => {
	const letIn = await holdReading(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'));
	await pauseFrames(page);
	const steps = await record(page);
	await playButton(dialog).click();
	await stepFrame(page, Math.floor(5.9 * FRAMES_PER_S));
	await waiting(dialog);
	await stepFrame(page, Math.ceil(0.2 * FRAMES_PER_S));
	await reading(dialog);
	await stepFrame(page, Math.floor(2.9 * FRAMES_PER_S));
	const before = await steps();
	await letIn(dialog);
	await readToEnd(page, dialog);
	const seen = await steps();
	expect(before.at(-1)?.cue, 'the slide is being read when the full reading lands').toBeGreaterThanOrEqual(0);
	readsOnce(seen, '1', 4);
	readsOnce(seen, '2', 4);
	expect(litOn(seen, TITLE), 'one light, and it does not move').toHaveLength(1);
	expect(litOn(seen, 'What comes next')[0], 'the next slide has the full reading').toContain(NEXT_KEY);
});

test(`a slide paused before the full reading lands goes on from its sentence ${TAGS}`, async ({ page }) => {
	const letIn = await holdReading(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('restrained'));
	await pauseFrames(page);
	const steps = await record(page);
	await playButton(dialog).click();
	const third = dialog.locator('[data-cue="2"][data-state="now"]');
	await stepUntil(page, async () => (await third.count()) === 1, 5);
	await dialog.getByRole('button', { name: 'Pause' }).click();
	await letIn(dialog);
	await playButton(dialog).click();
	await readToEnd(page, dialog);
	// The pause itself shows no sentence (-1). A slide started over would say its title again.
	readsOnce((await steps()).filter((s) => s.cue >= 0), '1', 4);
});

test(`a slide with a line of its own is read at once ${TAGS}`, async ({ page }) => {
	await holdReading(page); // and never let in
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber').replace('\n---\n\n## What', '\n<!-- @say{This line is mine.} -->\n\n---\n\n## What'), false);
	await pauseFrames(page);
	await playButton(dialog).click();
	await stepFrame(page);
	await reading(dialog);
	await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
	await stepFrame(page, Math.floor(FRAMES_PER_S));
	await expect(dialog.locator('[data-cue][data-state="now"] [data-spoken="1"]').first(), 'it is being said').toBeAttached();
	await expect(dialog.locator('[data-cue][data-state="now"]')).toContainText('This line is mine.');
});

test(`a reader view picked during play goes on to its own next slide, with the right bullet lit ${TAGS}`, async ({ page }) => {
	// Three slides, and a view for readers that leaves the middle one out.
	const text = (approved = '') =>
		deck('somber')
			.replace('delivery: somber', `delivery: somber\nlenses:\n  board: { label: For the board, base: all${approved} }`)
			.replace('## What comes next', '<!-- @meta{lens=-board} -->\n\n## Backstage\n\n- Who speaks first.\n\n---\n\n## What comes next');
	const letIn = await holdReading(page);
	await page.clock.install();
	const dialog = await openPresent(page, text(`, approved: "${approvalHashV2(openDoc(feybonCutAdapter, text()), 'board')}"`));
	await expect(dialog.getByText('1 / 3', { exact: true })).toBeVisible();
	await letIn(dialog);
	await pauseFrames(page);
	const steps = await record(page);
	await playButton(dialog).click();
	await stepUntil(page, async () => (await dialog.locator('[data-cue="1"][data-state="now"]').count()) === 1, 5);
	await dialog.getByRole('button', { name: 'Reader view' }).click();
	await page.getByRole('menuitem', { name: /For the board/ }).click();
	await expect(dialog.getByText('1 / 2', { exact: true })).toBeVisible();
	await readToEnd(page, dialog);
	const seen = await steps();
	readsOnce(seen, '2', 4);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
	expect(seen.filter((s) => s.slide === 'Backstage'), 'the slide the view leaves out never shows').toEqual([]);
});

// The Stage window takes its reader from here. It has no test of its own: it never gets ready while Playwright intercepts
// requests, which is how the file is held (#4832).
test('the Guide draws the same marks for an early Play as for a late one', async ({ browser }) => {
	const runs: { size: string; marks: Mark[] }[] = [];
	for (const early of [false, true]) {
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const page = await ctx.newPage();
		const letIn = await holdReading(page);
		await page.clock.install();
		const dialog = await openPresent(page, GUIDE_DECK);
		await expect(page.locator('.vetrina-cursor')).toHaveCount(1);
		await recordMarks(page, 'console');
		if (!early) {
			await letIn(dialog);
			await readMarksToEnd(page, dialog);
		} else {
			await pauseFrames(page);
			await playButton(dialog).click();
			await stepFrame(page, Math.floor(3 * FRAMES_PER_S));
			await letIn(dialog);
			await readToEnd(page, dialog);
		}
		runs.push({ size: early ? 'early Play' : 'late Play', marks: await marksOf(page) });
		await ctx.close();
	}
	expect(runs[0].marks.length, 'no ink').toBeGreaterThanOrEqual(3);
	expect(proportionMisses(runs)).toEqual([]);
});

/** A second of a 220 Hz tone as a mono 24 kHz WAV: the reader places each caption by where the sound in its clip starts. */
function tone(): Buffer {
	const data = 48_000;
	const b = Buffer.alloc(44 + data);
	b.write('RIFF', 0);
	b.writeUInt32LE(36 + data, 4);
	b.write('WAVEfmt ', 8);
	b.writeUInt32LE(16, 16);
	b.writeUInt16LE(1, 20);
	b.writeUInt16LE(1, 22);
	b.writeUInt32LE(24_000, 24);
	b.writeUInt32LE(48_000, 28);
	b.writeUInt16LE(2, 32);
	b.writeUInt16LE(16, 34);
	b.write('data', 36);
	b.writeUInt32LE(data, 40);
	for (let i = 0; i < data / 2; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 220 * i) / 24_000)), 44 + i * 2);
	return b;
}

// Not in Firefox: it runs no audio clock on a machine without a sound device, so a voiced slide would never end.
test('with a voice: sound starts after the wait, says each sentence once and reads on to the end @webkit-tablet @webkit-phone', async ({ page }) => {
	const selection = { v: 1, last: {}, source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' };
	await page.addInitScript((sel) => {
		localStorage.setItem('feybon-db-or-key', 'sk-or-v1-0000000000000000');
		localStorage.setItem('feybon-studio-voice-selection', sel);
	}, JSON.stringify(selection));
	const spoken: string[] = [];
	await page.route('https://openrouter.ai/**', async (route) => {
		const url = route.request().url();
		if (url.includes('/audio/speech')) {
			const said = String(JSON.parse(route.request().postData() || '{}').input ?? '');
			spoken.push(said);
			return route.fulfill({ status: 200, contentType: 'audio/wav', body: tone() });
		}
		if (url.includes('/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: selection.model, name: 'Kokoro', pricing: { prompt: '0.0000006', completion: '0' }, architecture: { output_modalities: ['speech'] }, supported_voices: ['af_bella'] }] }) });
		return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' });
	});
	// Every sound the page starts, so a sentence said twice shows. The silent ones that wake the audio up do not count.
	await page.addInitScript(() => {
		const w = window as unknown as { __said: number };
		w.__said = 0;
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...at: Parameters<typeof start>) {
			if ((this.buffer?.duration ?? 0) > 0.5) w.__said++;
			return start.apply(this, at);
		};
	});
	const letIn = await holdReading(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'));
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	await pauseFrames(page);
	const steps = await record(page);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await stepFrame(page, Math.floor(3 * FRAMES_PER_S));
	expect(await page.evaluate(() => (window as unknown as { __said: number }).__said), 'nothing is said while it waits').toBe(0);
	await letIn(dialog);
	// The sound runs on its own clock, so the page is stepped until the reader says it has moved on.
	const stepTo = (what: Locator) =>
		expect
			.poll(
				async () => {
					await stepFrame(page, 2);
					return what.isVisible();
				},
				{ timeout: 80_000, intervals: [0] },
			)
			.toBe(true);
	await stepTo(dialog.getByText('2 / 2', { exact: true }));
	await stepTo(dialog.getByRole('button', { name: 'Play the presentation' }));
	const seen = await steps();
	const lit = litOn(seen, TITLE);
	expect(lit).toHaveLength(1);
	expect(lit[0]).toContain(KEY);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
	// The sounds, not the captions: the reader moves a caption when a clip's measured start arrives late, so one can step
	// back a sentence while nothing is said twice. A slide started again says its sentences again.
	expect(await page.evaluate(() => (window as unknown as { __said: number }).__said), 'each of the eight sentences is said once').toBe(8);
	for (const page of ['1', '2']) expect(seen.filter((s) => s.page === page).map((s) => s.cue), `slide ${page} is read to its last sentence`).toContain(3);
});
