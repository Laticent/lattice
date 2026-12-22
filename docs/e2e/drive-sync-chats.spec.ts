import type { BrowserContext, Page } from '@playwright/test';
import { fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { CADENCE, closeLibrary, connect, deckText, ID, resume, secondDevice, seedDeck, stubGoogle, test } from './drive-fixture';
import { expect, livePreview, openChatAtWidth, openSettings, reloadAsNewTab, settingsSection } from './studio-fixture';

// STORAGE SLICE 8: CHATS AND THE SETTINGS THAT ROAM, ON THE REAL STUDIO (lib/drive-sync/README.md §Chats and settings;
// engineering/decisions/2026-11-22-local-first-drive-storage.md §10 row 8: "Two-context e2e"). Two persistent contexts are
// two devices on one Google account over the fake Drive (drive-fixture.ts). Device A works at desktop size; device B, the
// Studio under test, keeps the project's width and engine, and never reloads once it is synced. The merge rules
// themselves (Yjs for chats, last writer per key for settings) are proved on a controlled clock in engine.merge.test.ts;
// here the clock is real, so every wait is a signal with room for a loaded runner (#32). A real Drive is UNVERIFIED (#23).

test.use({ helperDesktop: true });
test.describe.configure({ timeout: 480_000 });

/** A change on A shows on B: up to 10 s to Drive (A's next poll publishes it) and up to 10 s to B's next poll. */
const LIVE = { timeout: 90_000 };
const MODELS = [{ id: 'test/model', name: 'Test Model', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } }];
const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;

/** The model, mocked for one device: every reply is "<device> reply N". No real model is called. */
async function mockModel(ctx: BrowserContext, who: string): Promise<void> {
	await ctx.addInitScript(() => {
		localStorage.setItem('lattice-db-or-key', 'sk-e2e-mock-not-a-real-key');
		localStorage.setItem('lattice-db-or-model', 'test/model');
	});
	let n = 0;
	await ctx.route('https://openrouter.ai/**', async (route) => {
		const url = route.request().url();
		if (!url.includes('/chat/completions')) {
			await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? { data: MODELS } : { data: [] }) });
			return;
		}
		const k = ++n;
		const frames = [
			{ id: `${who}${k}`, choices: [{ index: 0, delta: { content: `${who} reply ${k}` } }] },
			{ id: `${who}${k}`, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
		];
		await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(frames) });
	});
}

const width = (p: Page) => p.viewportSize()?.width ?? 1440;
async function send(page: Page, text: string): Promise<void> {
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill(text);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
}
const turn = (page: Page, text: string) => page.getByText(text, { exact: true });

/** Two devices, the deck synced to both and open on B, B's sync resumed after the reload that opened it. */
async function pair(devices: { a: BrowserContext; b: BrowserContext }) {
	const drive = fakeDrive();
	await stubGoogle(devices.a, drive, undefined, 'a');
	await stubGoogle(devices.b, drive, undefined, 'b');
	await mockModel(devices.a, 'A');
	await mockModel(devices.b, 'B');
	const a = await devices.a.newPage();
	await seedDeck(a);
	await connect(a);
	await closeLibrary(a);
	await expect.poll(() => drive.files().some((f) => f.path === `Lattice/Decks/${ID}.md` && !f.trashed), CADENCE).toBe(true);
	const b = await secondDevice(devices);
	await reloadAsNewTab(b, ID);
	await expect.poll(() => deckText(b), { timeout: 30_000 }).toContain('- first line');
	await resume(b);
	return { drive, a, b };
}

test.describe('Deck chats and roaming settings reach another open Studio, with no reload (storage S8) @crosswidth @webkit-phone @gecko', () => {
	test('a chat turn on one device shows in the open chat of the other both ways, and a setting changed on one applies on the other', async ({ devices }) => {
		const { drive, a, b } = await pair(devices);
		let loads = 0;
		b.on('load', () => loads++);

		// 1. A chats about the deck; B's open chat shows the question and the reply.
		await openChatAtWidth(b, width(b));
		await openChatAtWidth(a, width(a));
		await send(a, 'Question from device A');
		await expect(turn(a, 'A reply 1')).toBeVisible({ timeout: 30_000 });
		await expect(turn(b, 'Question from device A')).toBeVisible(LIVE);
		await expect(turn(b, 'A reply 1')).toBeVisible(LIVE);
		expect(drive.files().some((f) => f.path === `Lattice/.lattice/chats/${ID}.yjs` && !f.trashed)).toBe(true);

		// 2. B answers in the same chat; A's open chat shows it, after its own turns (nothing lost, nothing twice).
		await send(b, 'Follow-up from device B');
		await expect(turn(b, 'B reply 1')).toBeVisible({ timeout: 30_000 });
		await expect(turn(a, 'Follow-up from device B')).toBeVisible(LIVE);
		await expect(turn(a, 'B reply 1')).toBeVisible(LIVE);
		await expect(turn(a, 'Question from device A')).toHaveCount(1);
		await expect(turn(b, 'Question from device A')).toHaveCount(1);

		// 3. A turns the callout grid on in its Workspace settings; B's open preview shows the grid.
		await expect(livePreview(b).locator('html')).not.toHaveAttribute('data-callout-grid', /.*/);
		await openSettings(a);
		await settingsSection(a, 'Editing');
		const grid = a.getByRole('switch', { name: 'Show callout grid' });
		await grid.scrollIntoViewIfNeeded();
		await grid.click();
		await expect(grid).toBeChecked();
		await expect(livePreview(b).locator('html')).toHaveAttribute('data-callout-grid', /.*/, LIVE);
		expect(await b.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-settings') ?? '{}').calloutGrid)).toBe(true);

		expect(loads, 'B never reloaded').toBe(0);
	});
});
