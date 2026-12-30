import type { Locator, Page } from '@playwright/test';
import { pauseFrames, stepFrame } from './frame-clock';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// PLAY PRESSED BEFORE THE FULL NARRATION IS IN (src/components/studio/late-binding.ts). Present opens on a quick reading
// of the Markdown; the full one, which knows which sentence is which bullet, comes from a file of its own. On a slide
// already being read it was never used, so somber lit the slide's biggest figure instead of its key beat to the end.
//
// That file is held here, so every run is the early press. Nothing depends on how fast the machine is: the silent
// reader runs on a stepped clock that stands on the title until the file has landed. With a voice, the page's clock stands
// still from Play until then too: the reader gives a voice 2.5 s to get ready and then reads on without it, and a loaded
// machine can spend that before the file is let in.

test.describe.configure({ timeout: 180_000 });

// `@crosswidth` keeps these in Chromium beside WebKit; it also brings the phone width, whose editor is behind a tab.
test.beforeEach(async ({ page: _page }, info) => {
	test.skip(info.project.name === 'mobile', 'the three engines run this at desktop and tablet size');
});

const TITLE = 'The quarter, line by line';
const KEY = 'Hiring continued on plan';
const FIGURE = 'ARR closed at $48.6M';
const NEXT_KEY = 'Two offices open in May';

const deck = (delivery: string) =>
	[
		'---', 'marp: true', 'palette: indaco', `delivery: ${delivery}`, '---', '',
		`## ${TITLE}`, '', `- ${KEY} across every team.`, `- ${FIGURE}, ahead of plan.`, '- The office move finished in August.', '',
		'---', '',
		'## What comes next', '', `- ${NEXT_KEY}.`, '- Spending falls to $12.4M.', '- The board meets in June.', '',
	].join('\n');

/** `slide` is the picture on show and `page` the counter: for a moment between two slides they differ. */
type Step = { slide: string; page: string; cue: number; lit: string };

/** Hold the full narration's file. `release` lets it in, and resolves once Present has it. */
async function holdNarration(page: Page) {
	let open = () => {};
	const gate = new Promise<void>((r) => {
		open = r;
	});
	await page.route(/\/narration-projection\.[^/]*\.js/, async (route) => {
		await gate;
		await route.continue();
	});
	return async (dialog: Locator) => {
		await expect(dialog).toHaveAttribute('data-narration', 'flatten');
		open();
		await expect(dialog).toHaveAttribute('data-narration', 'landed', { timeout: 60_000 });
	};
}

async function openPresent(page: Page, text: string, highlight = true) {
	await gotoStudio(page);
	await setEditorContent(page, text);
	await page.keyboard.press('ControlOrMeta+Home'); // Present opens on the cursor's slide
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	// A hang guard, not a speed check: with every core busy, Present's own files took up to 20 s to load here.
	await expect(dialog.getByText('1 / 2', { exact: true })).toBeVisible({ timeout: 60_000 });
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
			return { page: /(\d) \/ 2/.exec(text(dialog))?.[1] ?? '', cue: now ? Number(now.getAttribute('data-cue')) : -1 };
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
	const play = dialog.getByRole('button', { name: 'Play the presentation' });
	await stepUntil(page, () => play.isVisible(), 25);
	await expect(play, 'the reading ended by itself').toBeVisible();
}

const TAGS = '@gecko @webkit-tablet @crosswidth';

for (const [delivery, first] of [
	['somber', [KEY]],
	['restrained', [KEY, FIGURE, 'The office move']],
	['expressive', [KEY, FIGURE, 'The office move']],
] as const) {
	test(`${delivery}: Play pressed before the full narration is in still lights the right bullets ${TAGS}`, async ({ page }) => {
		const letIn = await holdNarration(page);
		await page.clock.install();
		const dialog = await openPresent(page, deck(delivery));
		await pauseFrames(page);
		const steps = await record(page);
		await dialog.getByRole('button', { name: 'Play the presentation' }).click();
		await stepFrame(page, 10);
		await expect(dialog.locator('[data-cue="0"][data-state="now"]')).toHaveCount(1);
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

test(`somber: the two readings split the key bullet's sentences differently ${TAGS}`, async ({ page }) => {
	const letIn = await holdNarration(page);
	await page.clock.install();
	// A label with a line under it: the quick text reads "Hiring. Continued…", the full one "Hiring: Continued…".
	const cards = `<!-- _class: list-steps -->\n\n## ${TITLE}\n\n1. Hiring\n   - Continued on plan across every team.\n2. Sales\n   - ARR closed at $48.6M, ahead of plan.\n`;
	const dialog = await openPresent(page, `---\nmarp: true\npalette: indaco\ndelivery: somber\n---\n\n${cards}\n---\n\n## What comes next\n\n- ${NEXT_KEY}.\n- Spending falls to $12.4M.\n`);
	await pauseFrames(page);
	const steps = await record(page);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await stepFrame(page, 10);
	await letIn(dialog);
	await readToEnd(page, dialog);
	const seen = await steps();
	const lit = litOn(seen, TITLE);
	expect(lit, 'one light, held').toHaveLength(1);
	expect(lit[0]).toContain('Hiring');
	expect(lit[0]).not.toContain('Sales');
	readsOnce(seen, '1', 5);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
});

test(`somber: a key beat already read is left alone, and the next slide is right ${TAGS}`, async ({ page }) => {
	const letIn = await holdNarration(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'));
	await pauseFrames(page);
	const steps = await record(page);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	const figureRead = dialog.locator('[data-cue="2"][data-state="now"]');
	await stepUntil(page, async () => (await figureRead.count()) === 1, 5);
	await stepFrame(page, 20);
	const before = litOn(await steps(), TITLE);
	await letIn(dialog);
	await readToEnd(page, dialog);
	const seen = await steps();
	expect(litOn(seen, TITLE), 'the light on this slide does not move').toEqual(before);
	expect(litOn(seen, 'What comes next')).toHaveLength(1);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
	readsOnce(seen, '1', 4);
});

test(`somber: paused as the full narration lands, the slide goes on from its sentence ${TAGS}`, async ({ page }) => {
	const letIn = await holdNarration(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'));
	await pauseFrames(page);
	const steps = await record(page);
	const play = dialog.getByRole('button', { name: 'Play the presentation' });
	await play.click();
	const keyRead = dialog.locator('[data-cue="1"][data-state="now"]');
	await stepUntil(page, async () => (await keyRead.count()) === 1, 5);
	await stepFrame(page, 20);
	await dialog.getByRole('button', { name: 'Pause' }).click();
	await letIn(dialog);
	await play.click();
	await stepFrame(page, 10);
	await expect(keyRead, 'still on the sentence it was paused in').toHaveCount(1);
	expect(litOn(await steps(), TITLE), 'nothing lights partway through a sentence').toEqual([]);
	await readToEnd(page, dialog);
	const seen = await steps();
	// The caption marks no sentence while paused, so only the sentences are compared here.
	readsOnce(seen.filter((s) => s.cue >= 0), '1', 4);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
});

test(`paused in the greeting as the full narration lands, the first slide is read from it ${TAGS}`, async ({ page }) => {
	const letIn = await holdNarration(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('restrained').replace('delivery: restrained', 'delivery: restrained\ngreeting: Good morning, everyone.'));
	await pauseFrames(page);
	const steps = await record(page);
	const play = dialog.getByRole('button', { name: 'Play the presentation' });
	await play.click();
	const greeting = dialog.locator('[data-cue]').filter({ hasText: 'Good morning' });
	await stepUntil(page, async () => (await greeting.count()) > 0, 5);
	await expect(greeting.first()).toBeVisible();
	await stepFrame(page, 10);
	await dialog.getByRole('button', { name: 'Pause' }).click();
	await letIn(dialog);
	await play.click();
	await stepUntil(page, async () => (await dialog.locator('[data-cue]').filter({ hasText: KEY }).count()) > 0, 5);
	await expect(dialog, 'the slide is read from the full narration').toHaveAttribute('data-narration', 'projected');
	await readToEnd(page, dialog);
	expect(litOn(await steps(), TITLE)[0]).toContain(KEY);
});

test(`somber: Highlight turned on, off and on again while the slide is read ${TAGS}`, async ({ page }) => {
	const letIn = await holdNarration(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'), false);
	await pauseFrames(page);
	const steps = await record(page);
	const highlight = dialog.getByRole('button', { name: /^Highlight (on|off)/ });
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await stepFrame(page, 10);
	await letIn(dialog);
	await highlight.click();
	const keyRead = dialog.locator('[data-cue="1"][data-state="now"]');
	await stepUntil(page, async () => (await keyRead.count()) === 1, 5);
	await stepFrame(page, 20);
	expect(litOn(await steps(), TITLE).join(' → ')).toContain(KEY);
	await highlight.click();
	await stepFrame(page, 10);
	expect((await steps()).at(-1)?.lit, 'off takes the light down').toBe('');
	await highlight.click();
	await readToEnd(page, dialog);
	const seen = await steps();
	for (const lit of litOn(seen, TITLE)) expect(lit, 'never the wrong bullet').toContain(KEY);
	expect(litOn(seen, 'What comes next')[0]).toContain(NEXT_KEY);
	readsOnce(seen, '1', 4);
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
test('somber, with a voice: the same, and the deck reads on to its end @webkit-tablet @crosswidth', async ({ page }) => {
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
	const letIn = await holdNarration(page);
	await page.clock.install();
	const dialog = await openPresent(page, deck('somber'));
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	await pauseFrames(page);
	const steps = await record(page);
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await expect.poll(() => spoken.some((s) => s.includes(TITLE)), { timeout: 60_000 }).toBe(true);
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
