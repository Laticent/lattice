import type { BrowserContext, Locator } from '@playwright/test';
import { fakeKey } from '../src/test/fake-key';
import { fakeKokoroModule, unblockKokoroWorker } from './fake-kokoro';
import { expectCutout, reserveCutout, SIDE_INSET } from './side-cutout';
import { expect, expectNotice, gotoStudio, isPhone, openChatAtWidth, openSettings, pressAcrossPopoverClose, setEditorContent, settingsSection, test, waitForStudioPaint } from './studio-fixture';

// THE MODEL SPINE on the real Studio (engineering/decisions/2026-11-07-studio-model-spine.md).
//
// One stored chat selection and one stored voice selection decide who answers and who speaks:
// they survive a reload, follow another tab, are pinned for a whole chat turn, never fall back
// to another model while a key opens, and stay independent of each other. Present reads in the
// selected voice, and saving a key selects its provider (owner decision 3).
//
// MOCKED, NOT SPENT (HARD RULE #24): every openrouter.ai and Gemini request is answered by a
// route handler, and the keys are throwaway strings. `SPINE_SHOTS=<dir>` saves screenshots.

type Page = Parameters<typeof gotoStudio>[0];

const MODELS = [
	{ id: 'test/model', name: 'Test Model', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } },
	{ id: 'test/big', name: 'Big Model', context_length: 1000000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } },
	{ id: 'hexgrad/kokoro-82m', name: 'Kokoro 82M', pricing: { prompt: '0.0000006', completion: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['speech'] }, supported_voices: ['af_heart', 'af_bella'] },
];
const USAGE = { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1240, cost: 0.001 };
const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;
const textReply = (text: string) => sse([{ id: 'g', choices: [{ index: 0, delta: { content: text } }] }, { id: 'g', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: USAGE }]);
const toolReply = () =>
	sse([
		{ id: 't', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call1', type: 'function', function: { name: 'read_slides', arguments: '{"from":1}' } }] } }] },
		{ id: 't', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: USAGE },
	]);
const OR_KEY = fakeKey('sk-or-v1-', 'e2e-spine-mock-key-0a0a');
const SEL = (o: object) => JSON.stringify({ v: 1, last: {}, ...o });
const shot = async (page: Page, name: string) => {
	if (process.env.SPINE_SHOTS) await page.screenshot({ path: `${process.env.SPINE_SHOTS}/${name}.png` });
};

/** Seed storage once (not on reload), plus a stubbed browser built-in model. */
async function seed(page: Page, entries: Record<string, string>, { promptApi = true } = {}) {
	await page.addInitScript(
		([e, p]) => {
			if (!sessionStorage.getItem('spine-seeded')) {
				for (const [k, v] of Object.entries(e as Record<string, string>)) localStorage.setItem(k, v);
				localStorage.setItem('feybon-db-dedup', 'off');
				sessionStorage.setItem('spine-seeded', '1');
			}
			if (p) {
				const w = window as unknown as { LanguageModel: unknown; __promptApiUsed: number };
				w.__promptApiUsed = 0;
				w.LanguageModel = {
					availability: async () => 'available',
					create: async () => {
						w.__promptApiUsed++;
						return { prompt: async () => 'from the built-in model', promptStreaming: async function* () { yield 'from the built-in model'; }, destroy() {} };
					},
				};
			}
		},
		[entries, promptApi] as const,
	);
}

/** Answer openrouter.ai; `chat` handles each chat request (its parsed body) and returns the SSE body. */
async function mockOpenRouter(page: Page, chat: (body: { model: string }, n: number) => Promise<string> | string = () => textReply('ok')) {
	let n = 0;
	const seen = { chat: [] as string[], speech: [] as { model: string; voice: string }[] };
	await page.route('https://openrouter.ai/**', async (route) => {
		const url = route.request().url();
		if (url.includes('/chat/completions')) {
			const body = JSON.parse(route.request().postData() || '{}');
			seen.chat.push(body.model);
			const out = await chat(body, ++n);
			await route.fulfill({ status: 200, contentType: 'text/event-stream', body: out });
			return;
		}
		if (url.includes('/audio/speech')) {
			const body = JSON.parse(route.request().postData() || '{}');
			seen.speech.push({ model: body.model, voice: body.voice });
			await route.fulfill({ status: 500, body: 'mock: no audio' });
			return;
		}
		if (/\/api\/v1\/(auth\/)?key(\?|$)/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"usage":0,"limit":null}}' });
		const body = url.includes('/models') ? { data: MODELS } : { data: [] };
		await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
	});
	return seen;
}

async function openWorkspaceAi(page: Page) {
	await openSettings(page);
	return showWorkspaceAi(page);
}

/** The open Settings sheet's Models section, and its two model cards. */
async function showWorkspaceAi(page: Page) {
	await settingsSection(page, 'Models');
	return { chat: page.getByTestId('chat-model-card'), voice: page.getByTestId('voice-model-card') };
}

/**
 * Put the chat away before reaching for the Workspace. On a phone the chat is a bottom sheet, and a phone user leaves
 * it with its back control, so that is what this taps. Not Escape: a key press makes the focus the sheet hands back to
 * its launcher a keyboard focus (`:focus-visible`), so the Chat cell's hint opens as it should for a keyboard user
 * (ui/tooltip.tsx `KeyboardFocusTip`), and at 390px that hint sits over the header's Workspace settings button. Since
 * #3155 made the sheet's overlay leave after its box, the hint is always up before the overlay is gone, and the click
 * landed on the hint every run. Wider, the chat sits at the side, where the hint covers no header control, and Escape
 * closes it.
 */
async function closeChat(page: Page) {
	if (isPhone(page)) {
		await page.getByRole('dialog', { name: 'Chat' }).getByRole('button', { name: /^Back\b/ }).click();
		await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(0);
		return;
	}
	await page.keyboard.press('Escape');
}

async function useBuiltIn(page: Page) {
	await page.getByTestId('chat-model-card').getByRole('button', { name: /Change/ }).click();
	await page.getByRole('radiogroup', { name: 'Chat model source' }).getByRole('radio', { name: /On-device/ }).click();
	await page.locator('div.rounded-xl', { hasText: 'Browser built-in' }).getByRole('button', { name: 'Use' }).click();
}

async function send(page: Page, text: string) {
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill(text);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
}

const stored = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

test('@crosswidth @webkit-phone @webkit-tablet @gecko the chat and voice selections survive a reload', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY });
	await mockOpenRouter(page);
	await gotoStudio(page);
	const ws = await openWorkspaceAi(page);
	await useBuiltIn(page);
	await expect(ws.chat.getByTestId('chat-model-card-name')).toHaveText('Browser built-in model');
	await ws.voice.getByRole('button', { name: /Change/ }).click();
	await page.getByRole('radiogroup', { name: 'Voice engine' }).getByRole('radio', { name: 'On-device' }).click();
	await expect(ws.voice.getByTestId('voice-model-card-name')).toHaveText(/^Kokoro/);

	await page.reload();
	await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
	const again = await openWorkspaceAi(page);
	await expect(again.chat.getByTestId('chat-model-card-name')).toHaveText('Browser built-in model');
	await expect(again.chat.getByTestId('chat-model-card-state')).toHaveText('Ready');
	await expect(again.voice.getByTestId('voice-model-card-name')).toHaveText(/^Kokoro/);
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ v: 1, source: 'device', provider: 'prompt-api' });
	expect(await stored(page, 'feybon-studio-voice-selection')).toMatchObject({ v: 1, source: 'device', provider: 'kokoro' });
	await shot(page, `workspace-ai-${page.viewportSize()?.width}`);
});

test('@webkit-tablet @gecko a model switch in the middle of a turn does not change who answers the rest of it', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	const seen = await mockOpenRouter(page, async (_body, n) => {
		if (n === 1) {
			// The author picks another model while round 1 is answering (as the chip or the Workspace would).
			await page.evaluate((rec) => {
				localStorage.setItem('feybon-studio-chat-selection', rec);
				window.dispatchEvent(new Event('db-model-changed'));
			}, SEL({ source: 'cloud', provider: 'openrouter', model: 'test/big' }));
			return toolReply();
		}
		return textReply('Slide 1 reads well.');
	});
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await send(page, 'does slide 1 read well?');
	await expect(page.getByText('Slide 1 reads well.')).toBeVisible({ timeout: 30_000 });
	expect(seen.chat.length).toBeGreaterThanOrEqual(2);
	expect(new Set(seen.chat), 'every round of the turn ran on the model pinned at its start').toEqual(new Set(['test/model']));
	// The NEXT turn runs on the new selection, and the chip already names it.
	await expect(page.getByTestId('chat-model-chip-name')).toHaveText('Big Model');
	await send(page, 'and slide 2?');
	await expect.poll(() => seen.chat.at(-1)).toBe('test/big');
});

test('@crosswidth @webkit-tablet @gecko the chip names the model that answered, and picking in the chip is the global selection', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	const seen = await mockOpenRouter(page, () => textReply('Answered.'));
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	const chip = page.getByTestId('chat-model-chip-name');
	await expect(chip).toHaveText('Test Model');
	await send(page, 'hello');
	await expect(page.getByText('Answered.')).toBeVisible({ timeout: 30_000 });
	expect(seen.chat).toEqual(['test/model']);
	await shot(page, `chat-chip-${page.viewportSize()?.width}`);

	await chip.click();
	const search = page.getByRole('searchbox', { name: 'Search OpenRouter models' });
	// With a mouse the menu opens in its search, ready to type.
	if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) await expect(search).toBeFocused();
	await page.getByRole('tab', { name: 'All', exact: true }).click();
	await search.fill('Big');
	// A click, not `check()`: picking closes the popover, so the radio can be gone before `check()` reads it back
	// (it timed out that way under load). The chip below is the proof the pick took.
	await page.getByRole('radio', { name: /Big Model/ }).click();
	await expect(chip).toHaveText('Big Model');
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ provider: 'openrouter', model: 'test/big' });
	await send(page, 'again');
	await expect.poll(() => seen.chat.at(-1)).toBe('test/big');
	// The Workspace shows the same selection (on a phone the chat is a sheet: close it first).
	await closeChat(page);
	const ws = await openWorkspaceAi(page);
	await expect(ws.chat.getByTestId('chat-model-card-name')).toHaveText('Big Model');
});

// Typing right after a pick was lost: the menu was still leaving when the box was pressed, and then took the focus back to
// its button (seen once in the test above, Send stayed off). The rule is in ui/popover.tsx; menu-close-keeps-focus.spec.ts
// has the popovers beside the deck source.
async function openMockedChat(page: Page) {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	return { box: page.getByRole('textbox', { name: 'Message Mastro' }), panel: page.locator('[data-slot="popover-content"]') };
}
test('@crosswidth @webkit-tablet @gecko a press on the message box while the model menu closes keeps what is typed', async ({ page }) => {
	const { box, panel } = await openMockedChat(page);
	await page.getByTestId('chat-model-chip-name').click();
	await page.getByRole('tab', { name: 'All', exact: true }).click();
	const pick = page.getByRole('radio', { name: /Big Model/ });
	await expect(pick).toBeVisible();
	await pressAcrossPopoverClose(page, panel, () => pick.click(), box, 'again');
	await expect(box).toHaveValue('again');
	await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
});
test('@crosswidth @webkit-tablet @gecko a press on the message box while the cost panel closes keeps what is typed', async ({ page }) => {
	const { box, panel } = await openMockedChat(page);
	const opener = page.getByRole('button', { name: /^Chat metrics:/ });
	await opener.click();
	await expect(panel).toBeVisible();
	await pressAcrossPopoverClose(page, panel, () => page.keyboard.press('Escape'), box, 'again');
	await expect(box).toHaveValue('again');
	// Escape alone still gives the button its focus back.
	await opener.click();
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0, { timeout: 15_000 });
	await expect(opener).toBeFocused();
});

// A phone held sideways shows the slide alone, but a chat opened upright stays open through the turn. Its screen is about
// 340 px high: the model menu ran 160 px past the foot of it and did not scroll, so no model could be picked. Every panel
// the chat opens there keeps inside the screen, and its last control can be reached.
async function chatOnItsSide(page: Page) {
	test.skip(!isPhone(page), 'a phone only: wider screens keep their own layout sideways');
	const { panel } = await openMockedChat(page);
	await page.setViewportSize({ width: 874, height: 338 });
	return panel;
}
async function fitsTheScreen(panel: Locator, name: string) {
	await expect(panel).toBeVisible({ timeout: 15_000 });
	// Asked together, and again until it holds: a panel that fills in after it opens (the model list) moves its own foot.
	await expect
		.poll(
			() =>
				panel.evaluate((el) => {
					const box = el.getBoundingClientRect();
					for (const e of [el, ...el.querySelectorAll('*')]) if (getComputedStyle(e).overflowY === 'auto') e.scrollTop = e.scrollHeight;
					const last = [...el.querySelectorAll('button, a, input')].filter((e) => e.getClientRects().length).pop()?.getBoundingClientRect();
					return { onScreen: box.top >= -1 && box.bottom <= window.innerHeight + 1, footInPanel: !last || (last.top >= box.top - 1 && last.bottom <= box.bottom + 1) };
				}),
			{ message: `${name} is on the screen, down to its last control`, timeout: 15_000 },
		)
		.toEqual({ onScreen: true, footInPanel: true });
}
test('@webkit-phone @phone-smoke turned sideways with the chat open, the model menu fits the screen and a model can be picked', async ({ page }) => {
	const panel = await chatOnItsSide(page);
	await page.getByTestId('chat-model-chip-name').click();
	// Not its search field: that raised the keyboard over the list, which left one row of it on an iPhone (#4421's rule).
	await expect(panel).toBeFocused();
	await fitsTheScreen(panel, 'the model menu');
	await page.getByRole('tab', { name: 'All', exact: true }).click();
	await page.getByRole('radio', { name: /Big Model/ }).click();
	await expect(page.getByTestId('chat-model-chip-name')).toHaveText(/Big Model/);
});
test('@webkit-phone turned sideways with the chat open, the cost and Library panels fit the screen', async ({ page }) => {
	const panel = await chatOnItsSide(page);
	await page.getByRole('button', { name: /^Chat metrics:/ }).click();
	await fitsTheScreen(panel, 'the cost panel');
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0, { timeout: 15_000 });
	await page.getByRole('button', { name: 'Attach from your Library' }).click();
	await fitsTheScreen(panel, 'the Library panel');
});
// The camera's strip, at either side: the Library panel opens at the chat's left edge and lay 50 px into it (#4859).
// Chromium only: no other browser can set the strips.
test('@mobile turned sideways with the chat open, its panels keep clear of the camera', async ({ page }) => {
	const panel = await chatOnItsSide(page);
	// The strips come after the turn, and under an open panel: no `resize` says so, and the panel has to move all the same.
	const library = page.getByRole('button', { name: 'Attach from your Library' });
	const nearest = () => panel.evaluate((el) => Math.min(...[el.getBoundingClientRect().left, innerWidth - el.getBoundingClientRect().right].map((side) => Math.round(side))));
	await library.click();
	await expect.poll(nearest).toBeLessThan(SIDE_INSET);
	await reserveCutout(page);
	await expectCutout(page);
	await expect.poll(nearest).toBeGreaterThanOrEqual(SIDE_INSET);
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0, { timeout: 15_000 });
	for (const opener of [page.getByTestId('chat-model-chip-name'), page.getByRole('button', { name: /^Chat metrics:/ }), library]) {
		await opener.click();
		await expect(panel).toBeVisible();
		await expect.poll(nearest).toBeGreaterThanOrEqual(SIDE_INSET);
		await page.keyboard.press('Escape');
		await expect(panel).toHaveCount(0, { timeout: 15_000 });
	}
});

// Settings opens its lists in place, so nothing takes focus for them: on touch the keyboard must not rise over the list,
// and with a mouse the search is ready to type in. The chat's menu above has the same rule (focus-return.ts).
test('@webkit-phone @webkit-tablet @gecko a model list opened in Settings leaves a touch keyboard down', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	const { chat } = await openWorkspaceAi(page);
	await chat.getByRole('button', { name: /Change/ }).click();
	const opener = page.getByRole('button', { name: /^Test Model/, expanded: false });
	await opener.click();
	const search = page.getByRole('searchbox', { name: 'Search OpenRouter models' });
	await expect(search).toBeVisible();
	if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) return expect(search).toBeFocused();
	// The focus was asked for one frame after the press: look two frames later.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	await expect(search).not.toBeFocused();
	await search.click();
	await expect(search).toBeFocused();
});
test('@crosswidth @webkit-phone @webkit-tablet @gecko the chip reaches every source: a saved provider and the on-device models', async ({ page }) => {
	// The key store logs every path that removes a key or refuses to (`[feybon-key] …`). WebKit once
	// read "needs a key" here after the source switch (followups 3079-p2): a failure carries the trace.
	const keyLog: string[] = [];
	page.on('console', (m) => {
		if (m.text().startsWith('[feybon-key]')) keyLog.push(m.text());
	});
	try {
		await chipReachesEverySource(page);
	} finally {
		if (keyLog.length) await test.info().attach('key-store-log', { body: keyLog.join('\n'), contentType: 'text/plain' });
	}
	// A stored key is never removed on this path, whatever the UI showed.
	expect(keyLog.filter((l) => l.includes('removed'))).toEqual([]);
});

async function chipReachesEverySource(page: Page) {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	const chip = page.getByTestId('chat-model-chip-name');
	await expect(chip).toHaveText('Test Model');
	await chip.click();
	await page.getByRole('radiogroup', { name: 'Chat source' }).getByRole('radio', { name: 'On-device' }).click();
	await page.getByRole('radiogroup', { name: 'On-device model' }).getByRole('radio', { name: /Browser built-in/ }).click();
	await expect(chip).toHaveText('Browser built-in model');
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ source: 'device', provider: 'prompt-api' });
	// And back to OpenRouter, on the model last picked there.
	await page.getByRole('radiogroup', { name: 'Chat source' }).getByRole('radio', { name: 'OpenRouter' }).click();
	await expect(chip).toHaveText('Test Model');
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ source: 'cloud', provider: 'openrouter', model: 'test/model' });
}

// The session figure came 0.1 to 0.4 s after the chip and pushed it 63 px to the left. A press begun in between ended
// beside the chip and opened nothing. Every change to the page is recorded, so no moment has to be hit.
test('@crosswidth @webkit-phone @webkit-tablet @gecko the model chip holds still from its first frame, and as the figure grows', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	await page.evaluate(() => {
		const w = window as unknown as { __chip: string[] };
		w.__chip = [];
		const look = () => {
			const chip = document.querySelector('[data-testid="chat-model-chip-name"]')?.closest('button');
			// A sheet slides in and the chip moves with it: measured from the sheet's own edge. A docked panel stands at once.
			const edge = chip?.closest('[role="dialog"], aside, section')?.getBoundingClientRect().right ?? 0;
			const seen = chip ? `${Math.round(edge - chip.getBoundingClientRect().right)} px from the edge, figure ${!!chip.parentElement?.querySelector('[aria-label^="Chat metrics:"]')}` : '';
			if (seen && w.__chip.at(-1) !== seen) w.__chip.push(seen);
		};
		new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
	});
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	const chip = page.getByTestId('chat-model-chip-name');
	// The name from the catalog: the model module has loaded and answered.
	await expect(chip).toHaveText('Test Model');
	expect(await page.evaluate(() => (window as unknown as { __chip: string[] }).__chip)).toEqual([expect.stringMatching(/figure true$/)]);
	const figure = page.getByRole('button', { name: /^Chat metrics:/ });
	// Both measured in one step: on a phone the sheet may still be sliding up.
	const grown = await figure.getByText('$0.00').evaluate((e) => {
		const buttons = [e.closest('button'), document.querySelector('[data-testid="chat-model-chip-name"]')?.closest('button')];
		const boxes = () => JSON.stringify(buttons.map((b) => b?.getBoundingClientRect()));
		const before = boxes();
		e.textContent = '$40.00'; // 0 is the widest digit
		return { before, after: boxes() };
	});
	expect(grown.after).toBe(grown.before);
	// One pixel apart: the figure's focus outline stays inside its own button.
	await page.keyboard.press('Tab');
	await figure.focus();
	expect(await figure.evaluate((e) => `${getComputedStyle(e).outlineStyle} ${getComputedStyle(e).outlineOffset}`)).toBe('solid -2px');
});

// The chip's popover prices a turn once the model catalog lands, in rows ABOVE the source switch.
// If those rows arrive between a press and its release, the switch slides away under the pointer:
// the radio takes focus but never the click, and "On-device" stays unpicked (model-spine:206 on
// mobile in a loaded full Chromium run, 2026-11-20). Hold the catalog, aim, release it, compare.
test('@crosswidth @webkit-phone @webkit-tablet @gecko the source switch stays where it was when the turn prices land', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	let release!: () => void;
	const held = new Promise<void>((r) => {
		release = r;
	});
	// Registered after mockOpenRouter, so it answers the catalog first: same body, held until released.
	await page.route(/openrouter\.ai\/api\/v1\/models/, async (route) => {
		await held;
		await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: MODELS }) });
	});
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await page.getByTestId('chat-model-chip-name').click();
	const onDevice = page.getByRole('radiogroup', { name: 'Chat source' }).getByRole('radio', { name: 'On-device' });
	await expect(onDevice).toBeVisible();
	// Aim once the popover's opening zoom has finished, as a person's eye and Playwright's click both do.
	// Only the popover's own finite animations: the page keeps endless ones (a spinner) that never finish.
	await onDevice.evaluate((el) => {
		const pop = el.closest('[data-radix-popper-content-wrapper]') ?? el;
		const finite = pop.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
		return Promise.all(finite.map((a) => a.finished));
	});
	const before = await onDevice.boundingBox();
	release();
	// The prices are what moved it: wait for the figure itself (the label stands from the first frame).
	await expect(page.getByText('Ask a question', { exact: true }).locator('xpath=following-sibling::span[@data-usd]')).toBeVisible();
	expect(await onDevice.boundingBox()).toEqual(before);
});

test('@webkit-tablet @gecko another tab follows a selection change without a reload', async ({ page, context }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'test/model' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await expect(page.getByTestId('chat-model-chip-name')).toHaveText('Test Model');

	const other = await context.newPage();
	await seed(other, {});
	await mockOpenRouter(other);
	await gotoStudio(other);
	await openWorkspaceAi(other);
	await useBuiltIn(other);
	await expect(other.getByTestId('chat-model-card-name')).toHaveText('Browser built-in model');

	// The first tab never reloaded: the storage event brought the change.
	await expect(page.getByTestId('chat-model-chip-name')).toHaveText('Browser built-in model');
});

test('@webkit-tablet @gecko a chosen direct key that is still opening reads "still opening": no OpenRouter, no built-in model', async ({ page }) => {
	// The race: the sealed Anthropic key cannot be opened yet. The secrets database answers every
	// open with a transient error, so the key stays stored but closed (lib/openrouter-key.js keeps
	// retrying) — the window in which the old ladder fell through to another model.
	await page.addInitScript(() => {
		// On the prototype: WebKit does not let an own property shadow `indexedDB.open`.
		const proto = IDBFactory.prototype;
		const open = proto.open;
		proto.open = function (this: IDBFactory, name: string, v?: number) {
			if (name !== 'feybon-secrets') return open.call(this, name, v);
			const req = { error: new DOMException('transient', 'UnknownError') } as unknown as IDBOpenDBRequest & { onerror: ((e: unknown) => void) | null };
			queueMicrotask(() => queueMicrotask(() => req.onerror?.({ target: req })));
			return req;
		} as typeof proto.open;
	});
	await seed(page, {
		'feybon-db-or-key': OR_KEY, // a working OpenRouter key, which the old ladder would have billed
		'feybon-db-anthropic-key': 'v1:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBBBBBB',
		'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'anthropic', model: 'claude-sonnet-5-5' }),
	});
	const seen = await mockOpenRouter(page);
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await send(page, 'hello');
	await expect(page.getByText(/Your API key is still opening/)).toBeVisible({ timeout: 30_000 });
	expect(seen.chat).toEqual([]);
	expect(await page.evaluate(() => (window as unknown as { __promptApiUsed: number }).__promptApiUsed)).toBe(0);
});

test('@crosswidth @webkit-tablet @gecko the voice selection is independent of the chat selection', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' }) });
	await mockOpenRouter(page);
	await gotoStudio(page);
	const ws = await openWorkspaceAi(page);
	await expect(ws.voice.getByTestId('voice-model-card-name')).toHaveText(/Bella/);
	await useBuiltIn(page);
	await expect(ws.chat.getByTestId('chat-model-card-name')).toHaveText('Browser built-in model');
	await expect(ws.voice.getByTestId('voice-model-card-name')).toHaveText(/Bella/);
	expect(await stored(page, 'feybon-studio-voice-selection')).toMatchObject({ provider: 'openrouter', voice: 'af_bella' });
	// And the other way round: changing the voice leaves chat alone.
	await ws.voice.getByRole('button', { name: /Change/ }).click();
	await page.getByRole('radiogroup', { name: 'Voice engine' }).getByRole('radio', { name: 'On-device' }).click();
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ provider: 'prompt-api' });
});

test('@webkit-tablet @gecko Present reads in the selected voice and names it', async ({ page }) => {
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' }) });
	const seen = await mockOpenRouter(page);
	await gotoStudio(page);
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Spine\n\n<!-- @say{The selected voice reads this line.} -->\n\n---\n\n# Two\n');
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await expect.poll(() => seen.speech.length, { timeout: 30_000 }).toBeGreaterThan(0);
	expect(seen.speech[0]).toEqual({ model: 'hexgrad/kokoro-82m', voice: 'af_bella' });
	if ((page.viewportSize()?.width ?? 0) >= 640) await expect(voice).toHaveAttribute('data-voice-status', /Bella · OpenRouter/);
	await shot(page, `present-voice-${page.viewportSize()?.width}`);
});

// Gemini answers each clip as base64 inside JSON, and decoding that blocked Present's main thread for 75-87 ms per
// 20 s clip on a 4x-throttled CPU (engineering/decisions/2026-11-11-voice-synthesis-spine.md §9.6). The decode now runs
// on a worker. This pins WHERE it runs and that its bytes are right, never how long it takes (HARD RULE #32): the mock
// answers headerless 16 kHz L16, so a clip that plays at exactly 1.25 s was wrapped at the rate the answer declared.
// Registered twice, because a `@webkit` tag keeps a test off the Chromium projects: the first title runs on Chromium at
// desktop and phone width and on Firefox, the second on WebKit's iPad and iPhone. The phone matters most: it is where a
// decode on the main thread costs the most.
for (const tags of ['@crosswidth @gecko', '@webkit-tablet @webkit-phone'])
test(`${tags} Present decodes a Gemini clip on a worker and plays it at the declared rate`, async ({ page }) => {
	const GEM = fakeKey('AIza', 'E2eSpineGeminiKey0000a1b2');
	await seed(page, { 'feybon-db-gemini-key': GEM, 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'gemini', model: 'gemini-3.8-flash-lite-tts', voice: 'Kore' }) }, { promptApi: false });
	await page.addInitScript(() => {
		const w = window as unknown as { __played: number[] };
		w.__played = [];
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
			// Past the 1-sample unlock blip and the keep-alive tone: a real clip is longer than 0.3 s.
			if (this.buffer && this.buffer.duration > 0.3) w.__played.push(this.buffer.duration);
			return start.apply(this, a);
		};
	});
	const seen = await mockOpenRouter(page);
	const pcm = Buffer.alloc(20000 * 2);
	for (let i = 0; i < 20000; i++) pcm.writeInt16LE(Math.round(3000 * Math.sin((2 * Math.PI * 220 * i) / 16000)), i * 2);
	const answer = JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=16000', data: pcm.toString('base64') } }] } }] });
	let asked = 0;
	await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
		const req = route.request();
		if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
		const url = req.url().split('?')[0];
		if (url.endsWith(':generateContent')) {
			asked++;
			return route.fulfill({ status: 200, contentType: 'application/json', body: answer });
		}
		if (url.endsWith('/v1beta/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash-lite-tts' }] }) });
		return route.fulfill({ status: 200, contentType: 'application/json', body: '{"voices":[]}' });
	});
	const workers: string[] = [];
	page.on('worker', (w) => workers.push(w.url()));
	// The pool falls back to the main thread when the worker fails, and the clip still plays; the pool's warning is what
	// tells a decode that ran on the worker from one that only started it.
	const warnings: string[] = [];
	page.on('console', (m) => {
		if (m.type() === 'warning') warnings.push(m.text());
	});
	await gotoStudio(page);
	// A phone shows the slides first; its Markdown source tab reveals the editor.
	const source = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
	if (await source.isVisible()) await source.click();
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Spine\n\n<!-- @say{The decoded clip reads this line.} -->\n\n---\n\n# Two\n\n<!-- @say{The decoded clip reads this line.} -->\n');
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	const played = () => page.evaluate(() => (window as unknown as { __played: number[] }).__played);
	await expect.poll(async () => (await played()).length, { timeout: 30_000 }).toBeGreaterThan(0);
	expect((await played())[0]).toBeCloseTo(1.25, 2);
	expect(asked).toBeGreaterThan(0);
	expect(workers.some((u) => /voice-decode-worker/.test(u))).toBe(true);
	expect(warnings.filter((w) => /voice decode worker failed/.test(w))).toEqual([]);
	expect(seen.speech).toEqual([]);
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko saving a Gemini key fills a chat model that is not set, and never moves a voice that is', async ({ page }) => {
	const GEM = fakeKey('AIza', 'E2eSpineGeminiKey0000a1b2');
	await seed(page, { 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' }) }, { promptApi: false });
	await mockOpenRouter(page);
	const gemini = { calls: [] as string[] };
	await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
		const req = route.request();
		if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
		gemini.calls.push(req.url());
		const url = req.url().split('?')[0];
		if (url.endsWith('/openai/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'models/gemini-3.8-flash' }] }) });
		if (url.endsWith('/v1beta/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash-tts' }, { name: 'models/gemini-3.8-flash-lite-tts' }] }) });
		if (url.endsWith('/v1beta/voices')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ voices: [{ id: 'Kore' }, { id: 'Puck' }] }) });
		return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
	});
	await gotoStudio(page);
	const ws = await openWorkspaceAi(page);
	// Nothing chosen yet: the chat model reads Not set (2026-11-08-studio-ai-routes-ux.md rule 1).
	await expect(ws.chat.getByTestId('chat-model-card-state')).toHaveText('Not set');
	// A key provider lives in Settings › Other providers, one provider at a time.
	await settingsSection(page, 'Other providers');
	await page.getByTestId('provider-open-gemini').click();
	await page.getByRole('button', { name: 'Add a Gemini key' }).click();
	await page.getByLabel('Gemini API key').fill(GEM);
	await page.getByRole('button', { name: 'Check & save' }).click();
	// The chat model was not set, so the key fills it, and the Studio says so.
	await settingsSection(page, 'Models');
	await expect(ws.chat).toContainText('Gemini · your own key');
	await expect(ws.chat.getByTestId('chat-model-card-state')).toHaveText('Ready');
	await expectNotice(page, /Nothing was set, so chat \(and Image reader\) now run on your Gemini key/);
	// The voice WAS set (on OpenRouter, with no key): connecting never moves a set selection.
	expect(await stored(page, 'feybon-studio-voice-selection')).toMatchObject({ source: 'cloud', provider: 'openrouter', voice: 'af_bella' });
	await expect(ws.voice).toContainText('Add a key or choose on-device');
});

test('@crosswidth @webkit-tablet @gecko a chat model the config retires stops chat and says so, never another model', async ({ page }) => {
	// `qwen/qwq` is in models.config.json `retired.openrouter` (OpenRouter dropped it, 2026-11-08); a selection
	// stored the real id the Value lens listed under that prefix.
	// The selection reads retired before any request; the chat sends nothing and substitutes nothing.
	await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-chat-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'qwen/qwq-32b' }) }, { promptApi: true });
	const seen = await mockOpenRouter(page, () => textReply('should not answer'));
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await expect(page.getByTestId('chat-model-chip-name')).toHaveText('Model retired · choose another');
	await send(page, 'hello');
	await expect(page.getByText('Your chat model was retired and OpenRouter has no newer version of it. Choose another in Settings › Models.')).toBeVisible({ timeout: 30_000 });
	expect(seen.chat).toEqual([]);
	expect(await page.evaluate(() => (window as unknown as { __promptApiUsed: number }).__promptApiUsed)).toBe(0);
	expect(await stored(page, 'feybon-studio-chat-selection')).toMatchObject({ provider: 'openrouter', model: 'qwen/qwq-32b' });
	await shot(page, `chat-retired-${page.viewportSize()?.width}`);
	// The refused send opened the Workspace over the chat (MastroChat's `onConnect`). On a phone that sheet is what
	// the author is looking at, so read the AI tab there: going back out to the header's Workspace settings button by
	// keyboard pops the Chat cell's hint over it (see closeChat). Wider, the first Escape only leaves the composer: press
	// until every sheet is gone, then open the Workspace from the header.
	let ws: Awaited<ReturnType<typeof showWorkspaceAi>>;
	if (isPhone(page)) {
		await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
		ws = await showWorkspaceAi(page);
	} else {
		// One level per press, each press waiting for its own effect, so a lost Escape fails instead of being pressed
		// again (F9): first out of the composer, then one open sheet per press.
		const typing = () => page.evaluate(() => !!document.activeElement?.closest('textarea, input, [contenteditable="true"]'));
		if (await typing()) {
			await page.keyboard.press('Escape');
			await expect.poll(typing, { message: 'the first Escape leaves the composer' }).toBe(false);
		}
		const sheets = page.locator('[data-slot="sheet-overlay"][data-state="open"]');
		for (let open = await sheets.count(); open > 0; open--) {
			await page.keyboard.press('Escape');
			await expect(sheets, 'each Escape closes one sheet').toHaveCount(open - 1);
		}
		ws = await openWorkspaceAi(page);
	}
	await expect(ws.chat.getByTestId('chat-model-card-state')).toHaveText('Model retired');
});

test('@webkit-tablet @gecko a voice model Gemini retired turns read-aloud off and says so, never another voice', async ({ page }) => {
	const GEM = fakeKey('AIza', 'E2eSpineGeminiKey0000a1b2');
	await seed(page, { 'feybon-db-gemini-key': GEM, 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'gemini', model: 'gemini-3.8-flash-lite-tts', voice: 'Kore' }) }, { promptApi: false });
	const seen = await mockOpenRouter(page);
	const speak: string[] = [];
	await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
		const req = route.request();
		if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 });
		const url = req.url().split('?')[0];
		if (url.endsWith(':generateContent')) {
			speak.push(url);
			return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 404, message: 'models/gemini-3.8-flash-lite-tts is not found for API version v1beta', status: 'NOT_FOUND' } }) });
		}
		if (url.endsWith('/v1beta/models')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash-lite-tts' }, { name: 'models/gemini-3.8-flash-tts' }] }) });
		return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
	});
	await gotoStudio(page);
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Spine\n\n<!-- @say{First line. Second line. Third line.} -->\n\n---\n\n# Two\n');
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	await expectNotice(page, 'Gemini retired your voice model, so read-aloud is off.', { timeout: 30_000 });
	// Gemini was asked once; nothing was sent to OpenRouter in its place.
	expect(speak).toHaveLength(1);
	expect(seen.speech).toEqual([]);
	if (process.env.SPINE_SHOTS) await page.screenshot({ path: `${process.env.SPINE_SHOTS}/present-voice-retired.png`, animations: 'disabled' });
	await page.keyboard.press('Escape');
	const ws = await openWorkspaceAi(page);
	await expect(ws.voice.getByTestId('voice-model-card-state')).toHaveText('Model retired');
	await expect(ws.voice).toContainText('Gemini no longer offers this model');
});

// The on-device voice's stand-in reports 42%, then waits for the test's release (fake-kokoro.ts).
const FAKE_KOKORO = fakeKokoroModule({ progress: 42, listVoices: true });

/** Open Present on a deck whose first slide is narrated, with the on-device voice selected and still loading, and press
 *  Play. The page ends the fake "download" the moment the pill shows 42%. `holdSpeechCatalog` holds OpenRouter's speech
 *  catalog until `release()`: a read waits for it (`normalizeVoiceSelection`) before it chooses its rung, so while it is
 *  held the voice is ready and the read has not chosen, the order that made the pill read "Captions" (#3823). */
async function playFirstRead(page: Page, context: BrowserContext, { holdSpeechCatalog = false } = {}) {
	await seed(page, { 'feybon-studio-voice-selection': SEL({ source: 'device', provider: 'kokoro', model: '', voice: 'af_heart' }) }, { promptApi: false });
	await context.route('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FAKE_KOKORO }));
	await mockOpenRouter(page);
	let release = () => {};
	if (holdSpeechCatalog) {
		const held = new Promise<void>((r) => {
			release = r;
		});
		await page.route(/output_modalities=speech/, async (route) => {
			await held;
			await route.fallback();
		});
	}
	// THE TIER IS PINNED FULL. A LITE device does not offer the on-device voice (voice-model.js `kokoroSupported`), so Present
	// reads captions, as it should. Every context starts with the stored choice LITE (e2e/storage-pin.ts `storagePin`), which
	// device-tier.ts applies only after the first slide shows, so on a loaded machine LITE landed before Play: 3 in 24 runs at
	// 4 workers read "Captions" instead of "Loading voice… 42%". A `?tier=` pin applies before first paint and outranks it.
	// The page clock is ours (installed running, so the Studio boots normally), and it is paused before Play below.
	await page.clock.install();
	await gotoStudio(page, { query: '?tier=full' });
	// Undo the fixture's worker block: a read loads the on-device voice OFF the main thread only,
	// so with the block in place the load fails and Present reads captions (see share-ondevice-narration.spec.ts).
	await unblockKokoroWorker(page);
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Spine\n\n<!-- @say{The on-device voice reads this line.} -->\n\n---\n\n# Two\n');
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
	if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
	// The page itself ends the "download" the moment the pill shows its progress, and records every label the pill
	// shows with its time since Play (page time, so a paused clock reads 0: a record, never an assertion).
	await page.evaluate(() => {
		const w = window as unknown as { __pill: { label: string; ms: number }[]; __playAt: number };
		w.__pill = [];
		w.__playAt = 0;
		document.addEventListener('click', (e) => {
			if ((e.target as Element)?.closest?.('[aria-label="Play the presentation"]') && !w.__playAt) w.__playAt = performance.now();
		}, true);
		let released = false;
		const note = () => {
			const pill = [...document.querySelectorAll('button')].find((b) => /^Narration (on|off)/.test(b.getAttribute('aria-label') ?? ''));
			// The button's NAME is fixed ("Narration"); its status rides in `data-voice-status`, the text this record pins.
			const label = pill?.getAttribute('data-voice-status') ?? '';
			if (w.__pill[w.__pill.length - 1]?.label !== label) w.__pill.push({ label, ms: w.__playAt ? Math.round(performance.now() - w.__playAt) : -1 });
			if (!released && label.includes('Loading voice… 42%')) {
				released = true;
				// The pill shows the progress the worker reported after its fake began listening, so the release lands.
				for (const k of (window as unknown as { __kokoroWorkers?: Worker[] }).__kokoroWorkers ?? []) k.postMessage({ fakeKokoro: 'go' });
			}
		};
		note();
		new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
	});
	// Pause the page clock: a read waits at most PREPARE_WAIT_MS (2.5 s, read-aloud.ts) for a voice still loading, and
	// that timer must not fire on the machine's load. Nothing between Play and the voice being ready waits on a page
	// timer (the worker's clock is its own), so the load finishes and the wait is never cut short.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
	await dialog.getByRole('button', { name: 'Play the presentation' }).click();
	const pill = () => page.evaluate(() => (window as unknown as { __pill: { label: string; ms: number }[] }).__pill);
	const labels = async () => (await pill()).map((p) => p.label).join(' | ');
	return { pill, labels, release };
}

test('Present waits for the on-device voice on its first read, and its voice pill says how far the load is', async ({ page, context }) => {
	const { pill, labels } = await playFirstRead(page, context);
	// The first read starts the load and waits for it, visibly (no other voice stands in), then reads in the chosen voice.
	await expect.poll(labels, { timeout: 30_000 }).toMatch(/Loading voice… 42%.*Heart · on-device/);
	expect(await labels()).not.toMatch(/Loading voice… 42%.*Captions/); // nothing read on captions after the load showed
	// The times are a record for whoever reads a failure, never an assertion (HARD RULE #32).
	test.info().annotations.push({ type: 'pill-timeline', description: JSON.stringify(await pill()) });
});

// THE ORDER THAT FLASHED "Captions" (#3823): the voice turns ready before the first read has chosen its rung. The pill
// reads two pieces of state that settle separately, and it used to fall through to "Captions" between them, 1 run in 70
// by chance. Holding the speech catalog holds the rung, so the order is forced: the pill must name the voice the read is
// waiting for, and still name it once the read chooses.
test('while a first read has not chosen yet, a ready voice is named on the pill, not Captions', async ({ page, context }) => {
	const { labels, release } = await playFirstRead(page, context, { holdSpeechCatalog: true });
	await expect.poll(labels, { timeout: 30_000, message: 'the pill named the ready voice while the read waited' }).toMatch(/Loading voice… 42% \| Heart · on-device$/);
	release();
	await expect.poll(labels, { timeout: 30_000 }).toMatch(/Heart · on-device$/);
	expect(await labels()).not.toMatch(/Loading voice… 42%.*Captions/);
});

// CLS 0 opening Workspace › AI, at the three widths the Studio ships to. Every card paints its
// final shape from the stored selection on the first frame, and readiness changes IN PLACE, so
// nothing on the tab may move once it is shown. Layout-shift entries are counted whether or not
// they follow input: the tab click is input, and Chromium would otherwise drop the shifts of the
// next 500 ms, which is exactly when the model and voice modules answer.
for (const width of [1440, 820, 390]) {
	test(`nothing moves on Settings › Models once it is shown — ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width < 640 ? 844 : 900 });
		await seed(page, { 'feybon-db-or-key': OR_KEY, 'feybon-studio-voice-selection': SEL({ source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' }) });
		await mockOpenRouter(page);
		await gotoStudio(page);
		await page.evaluate(() => {
			const w = window as unknown as { __shifts: { value: number; at: number; nodes: string[] }[] };
			w.__shifts = [];
			new PerformanceObserver((list) => {
				for (const e of list.getEntries() as unknown as { value: number; startTime: number; sources?: { node?: Node }[] }[]) {
					w.__shifts.push({ value: e.value, at: e.startTime, nodes: (e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.tagName}.${s.node.className}`.slice(0, 120) : String(s.node?.nodeName))) });
				}
			}).observe({ type: 'layout-shift' });
		});
		const ws = await openWorkspaceAi(page);
		const t0 = await page.evaluate(() => performance.now());
		await expect(ws.chat.getByTestId('chat-model-card-state')).toHaveAttribute('data-state', 'ready');
		await expect(ws.voice.getByTestId('voice-model-card-state')).toHaveAttribute('data-state', 'ready');
		// The image reader sits between the two cards, so it has to have painted its final text too.
		await expect(page.getByTestId('image-reader-card-state')).toHaveAttribute('data-state', 'ready');
		// Two frames, so a shift caused by the last answer has been recorded.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		const shifts = await page.evaluate((from) => (window as unknown as { __shifts: { value: number; at: number; nodes: string[] }[] }).__shifts.filter((s) => s.at >= from), t0);
		const cls = shifts.reduce((n, s) => n + s.value, 0);
		expect(cls, `layout shifts after the AI tab was shown: ${JSON.stringify(shifts)}`).toBe(0);
		await shot(page, `workspace-ai-cls-${width}`);
	});
}
