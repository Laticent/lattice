// Chats live in IndexedDB, and the Studio warns before localStorage fills, on the real Studio
// (HARD RULE #23; engineering/decisions/2026-11-11-studio-storage-pointer-records.md §4 item 4,
// §11). Deck text and every chat used to share localStorage's ~5.2 M characters; a full allowance
// refuses deck edits, so the chats moved out (chat-store.ts) and Privacy & Data now says when the
// space passes 80% (local-quota.ts). Run in Chromium, Firefox and WebKit: the allowance and how
// WebKit counts non-Latin-1 text differ by engine.
//
// Since the Yjs store (engineering/decisions/2026-11-12-chat-threads-crdt.md §11), a deck's chat is one document that
// every tab's changes merge into: two tabs both chatting keep every turn, and each shows the other's as it lands.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, gotoStudio, openChatAtWidth, openSettings, settingsSection, test, waitForStudioPaint } from './studio-fixture';

const MODELS = [{ id: 'test/model', name: 'Test Model', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } }];
const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;

/** Whether the chat database holds a v2 document for a deck (chat-store.ts; a Yjs state, read back through a tab). */
const storedDoc = (page: Page, deckId: string) =>
	page.evaluate(
		(id) =>
			new Promise<boolean>((resolve) => {
				const open = indexedDB.open('lattice-studio-chats-v2');
				open.onerror = () => resolve(false);
				open.onsuccess = () => {
					const db = open.result;
					if (!db.objectStoreNames.contains('chats')) return resolve(false);
					const get = db.transaction('chats').objectStore('chats').get(id);
					get.onsuccess = () => resolve(get.result?.v === 2 && get.result.update instanceof Uint8Array && get.result.update.byteLength > 0);
					get.onerror = () => resolve(false);
				};
			}),
		deckId,
	);
/** A new tab's chat panel on the active deck: what a reload reads back from storage. */
async function freshTab(page: Page): Promise<Page> {
	const c = await page.context().newPage();
	await gotoStudio(c);
	await openChatAtWidth(c, c.viewportSize()?.width ?? 1440);
	return c;
}

const activeDeck = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('lattice-studio-active') || 'null') as { deckId?: string } | null)?.deckId ?? null);
// The chat's model choice shares the prefix and stays in localStorage: it is a preference, not a thread.
const legacyKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lattice-studio-chat-') && k !== 'lattice-studio-chat-selection'));

for (const tag of ['', ' @gecko', ' @webkit-tablet']) test.describe(`chat storage${tag}`, () => {
	/** Mock the model: each request answers "reply number N" (N counts requests in this context), unless `hold` says
	 *  to wait for a release first. */
	async function mockModel(ctx: BrowserContext, hold: (body: string) => Promise<void> | void = () => {}): Promise<void> {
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
			await hold(route.request().postData() ?? '');
			const frames = [
				{ id: `g${k}`, choices: [{ index: 0, delta: { content: `reply number ${k}` } }] },
				{ id: `g${k}`, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
			];
			await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(frames) });
		});
	}
	// The mock holds each reply whose request body matches until the returned release() is called.
	async function holdReplies(ctx: BrowserContext, matches: (body: string) => boolean): Promise<() => void> {
		let release: () => void = () => {};
		const held = new Promise<void>((r) => {
			release = r;
		});
		await mockModel(ctx, (body) => (matches(body) ? held : undefined));
		return () => release();
	}
	const width = (p: Page) => p.viewportSize()?.width ?? 1440;
	const send = async (page: Page, text: string) => {
		await page.getByRole('textbox', { name: 'Message Mastro' }).fill(text);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
	};
	const sees = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible({ timeout: 30_000 });

	test('a chat is stored in IndexedDB, not localStorage, and is there after a reload', async ({ context, page }) => {
		await mockModel(context);
		await gotoStudio(page);
		const deckId = (await activeDeck(page)) as string;
		await openChatAtWidth(page, width(page));
		await send(page, 'where does this chat live?');
		await sees(page, 'reply number 1');
		await expect.poll(() => storedDoc(page, deckId)).toBe(true);
		expect(await legacyKeys(page)).toEqual([]);
		await page.reload();
		await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
		await openChatAtWidth(page, width(page));
		await sees(page, 'where does this chat live?');
		await sees(page, 'reply number 1');
	});

	test('the Studio boots without the chat store; opening the chat loads it', async ({ page }) => {
		// Decision note §11.5: the store (chat-engine) and its operations (chat-doc) load with import() on the first chat
		// read, never at boot. The route budget counts eager bytes; this watches the wire. (`yjs` itself is fetched at
		// boot on main too, about 0.9 s in, by the live session's code, live-model; the chat store adds none of it.)
		const STORE = /\/_astro\/(chat-engine|chat-doc)\.[\w-]+\.js/;
		const fetched: string[] = [];
		page.on('request', (r) => {
			if (STORE.test(r.url())) fetched.push(r.url());
		});
		// Boot, first paint (gotoStudio waits for it), then two idle periods: the warm-ups the Studio runs once it is idle
		// have had their turn. Signals, not a network-idle wait, which never comes under load (#32).
		await gotoStudio(page);
		await page.evaluate(
			() =>
				new Promise<void>((done) => {
					const idle = (globalThis as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 0));
					idle(() => idle(done));
				}),
		);
		expect(fetched, 'the chat store reached the boot path').toEqual([]);
		const loading = page.waitForRequest((r) => /\/_astro\/chat-engine\.[\w-]+\.js/.test(r.url()));
		await openChatAtWidth(page, width(page));
		await loading;
	});

	test('two tabs both chat and neither loses a turn; each shows the other’s as it lands', async ({ context }) => {
		test.setTimeout(150_000);
		await mockModel(context);
		// Both tabs open the deck's chat before either says anything: each holds the same empty thread.
		const a = await context.newPage();
		await gotoStudio(a);
		await openChatAtWidth(a, width(a));
		const b = await context.newPage();
		await gotoStudio(b);
		await openChatAtWidth(b, width(b));
		// Tab A asks and is answered. Tab B then asks from the panel it already had. On main, B saved the thread IT showed,
		// and tab A's turn was gone from storage (last writer wins; the decision note §2).
		await send(a, 'first from tab a');
		await sees(a, 'reply number 1');
		await send(b, 'from tab b');
		await sees(b, 'reply number 2');
		// A fresh tab reads storage: every turn of both tabs is there.
		const c = await freshTab(a);
		for (const text of ['first from tab a', 'reply number 1', 'from tab b', 'reply number 2']) await sees(c, text);
		// And each open panel shows the other tab's turns, with no reload.
		for (const p of [a, b]) for (const text of ['first from tab a', 'reply number 1', 'from tab b', 'reply number 2']) await sees(p, text);
	});

	test('three tabs: a reply streams in one while another asks and a third regenerates; all agree', async ({ context }) => {
		test.setTimeout(180_000);
		// Only A's own request waits: B's and C's later requests carry A's question in their history too.
		const release = await holdReplies(context, (body) => body.includes('slow question from a') && !body.includes('quick question from b'));
		const tabs: Page[] = [];
		for (let i = 0; i < 3; i++) {
			const p = await context.newPage();
			await gotoStudio(p);
			await openChatAtWidth(p, width(p));
			tabs.push(p);
		}
		const [a, b, c] = tabs;
		await send(a, 'slow question from a'); // reply number 1, held open
		await sees(b, 'slow question from a');
		await send(b, 'quick question from b');
		await sees(b, 'reply number 2');
		await sees(c, 'reply number 2');
		// C regenerates the last reply (B's): reply number 3 replaces reply number 2 in every tab.
		await c.getByRole('button', { name: 'Regenerate last reply' }).click();
		await sees(c, 'reply number 3');
		release();
		await sees(a, 'reply number 1');
		const fresh = await freshTab(a);
		for (const p of [a, b, c, fresh]) {
			for (const text of ['slow question from a', 'reply number 1', 'quick question from b', 'reply number 3']) await sees(p, text);
			await expect(p.getByText('reply number 2', { exact: true }), 'the regenerated reply came back').toHaveCount(0);
		}
		// A's reply sits under A's question, above B's, though B asked while it streamed: read top to bottom.
		const top = async (text: string) => (await fresh.getByText(text, { exact: true }).boundingBox())?.y ?? Number.NaN;
		const ys = [await top('slow question from a'), await top('reply number 1'), await top('quick question from b'), await top('reply number 3')];
		expect(ys, `turns out of order: ${ys.join(', ')}`).toEqual([...ys].sort((x, y) => x - y));
	});

	test('a write that falls back to localStorage after another tab wrote is merged, never put over it', async ({ context }) => {
		test.setTimeout(150_000);
		await mockModel(context);
		const a = await context.newPage();
		await gotoStudio(a);
		await openChatAtWidth(a, width(a));
		await send(a, 'first from tab a');
		await sees(a, 'reply number 1');
		const deckId = (await activeDeck(a)) as string;
		const b = await context.newPage();
		await gotoStudio(b);
		await openChatAtWidth(b, width(b));
		await sees(b, 'reply number 1');
		// Tab B's database now refuses every write, so its next turn goes to its localStorage fallback key.
		await b.evaluate(() => {
			IDBObjectStore.prototype.put = () => {
				throw new DOMException('refused for the test', 'UnknownError');
			};
		});
		await send(b, 'from tab b');
		await sees(b, 'reply number 2');
		await expect.poll(() => b.evaluate((id) => localStorage.getItem(`lattice-studio-chatdoc-${id}`), deckId)).not.toBeNull();
		await send(a, 'second from tab a');
		await sees(a, 'reply number 3');
		// A fresh tab merges the fallback key in: every turn of both tabs is there, and the key is gone.
		const c = await freshTab(a);
		for (const text of ['first from tab a', 'from tab b', 'second from tab a', 'reply number 2', 'reply number 3']) await sees(c, text);
		await expect.poll(() => c.evaluate((id) => localStorage.getItem(`lattice-studio-chatdoc-${id}`), deckId)).toBeNull();
	});

	test('an edit applied while a reply streams stays applied, and edits the deck once', async ({ context, page }) => {
		test.setTimeout(120_000);
		// The reply is held open until the test releases it: Apply is clicked while it is still arriving.
		const release = await holdReplies(context, (body) => body.includes('and one more thing?'));
		await gotoStudio(page);
		const deckId = (await activeDeck(page)) as string;
		// An earlier turn whose reply proposed inserting a slide, left by an older build in its localStorage key.
		const MARK = 'Inserted-by-proposal-7f3a';
		await page.evaluate(
			([id, mark]) => {
				const body = `# ${mark}`;
				localStorage.setItem(
					`lattice-studio-chat-${id}`,
					JSON.stringify([
						{ role: 'user', content: 'add a slide' },
						{ role: 'assistant', content: 'Here is a new slide.', proposed: [{ label: 'New slide', slide: 1, action: 'insert', raw: { action: 'insert', slide: 1, body }, before: '', after: body, diff: [{ type: 'add', text: body }] }] },
					]),
				);
			},
			[deckId, MARK],
		);
		await page.reload();
		await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
		await openChatAtWidth(page, width(page));
		await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeVisible();
		await send(page, 'and one more thing?');
		// Mid-reply: apply the earlier proposal.
		await page.getByRole('button', { name: 'Apply', exact: true }).click();
		await expect(page.getByText('Applied', { exact: true })).toBeVisible();
		release();
		await sees(page, 'reply number 1');
		// The edit is still applied: no Apply button came back, here or after a reload from storage.
		await expect(page.getByRole('button', { name: 'Apply' })).toHaveCount(0);
		const fresh = await freshTab(page);
		await sees(fresh, 'reply number 1');
		await expect(fresh.getByRole('button', { name: 'Apply' })).toHaveCount(0);
		// The deck was edited once.
		await expect.poll(() => page.evaluate(([id, mark]) => (localStorage.getItem(`lattice-studio-src-${id}`) || '').split(mark).length - 1, [deckId, MARK])).toBe(1);
	});

	test('a chat saved by an older build moves out of localStorage and still shows', async ({ page }) => {
		await gotoStudio(page);
		const deckId = await activeDeck(page);
		expect(deckId).toBeTruthy();
		// What the previous build left: this deck's thread and one of a deck never opened here.
		await page.evaluate((id) => {
			localStorage.setItem(`lattice-studio-chat-${id}`, JSON.stringify([{ role: 'user', content: 'asked before the upgrade' }, { role: 'assistant', content: 'answered before the upgrade' }]));
			localStorage.setItem('lattice-studio-chat-never-opened', JSON.stringify([{ role: 'user', content: 'another deck' }]));
		}, deckId as string);
		await page.reload();
		await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
		// The idle migration empties localStorage of chats without the author opening either one.
		await expect.poll(() => legacyKeys(page), { timeout: 20_000 }).toEqual([]);
		expect(await storedDoc(page, 'never-opened')).toBe(true);
		expect(await storedDoc(page, deckId as string)).toBe(true);
		await openChatAtWidth(page, width(page));
		await sees(page, 'answered before the upgrade');
	});

	test('Privacy & Data warns once localStorage passes 80% of its allowance, while a deck still lives there', async ({ page }) => {
		await gotoStudio(page);
		const openData = async () => {
			await openSettings(page);
			await settingsSection(page, 'Storage and backup');
		};
		await openData();
		await expect(page.getByText('Stored in this browser', { exact: true })).toBeVisible();
		await expect(page.getByTestId('local-quota-warning')).toHaveCount(0);
		await page.keyboard.press('Escape');
		// Top localStorage up to 85% of the measured allowance (local-quota.ts), as Latin-1 text so
		// every engine counts it alike.
		await page.evaluate(() => {
			let used = 0;
			for (let i = 0; i < localStorage.length; i++) {
				const k = localStorage.key(i) as string;
				used += k.length + (localStorage.getItem(k) ?? '').length;
			}
			localStorage.setItem('lattice-e2e-filler', 'x'.repeat(Math.ceil(5_242_272 * 0.85) - used));
		});
		await openData();
		const warning = page.getByTestId('local-quota-warning');
		// Vault slice 3: no deck text lives in localStorage, so a full localStorage no longer stops deck saves, and the
		// warning, which says it does, stays away.
		await expect(page.getByText('Stored in this browser', { exact: true })).toBeVisible();
		await expect(warning).toHaveCount(0);
		await page.keyboard.press('Escape');
		// A deck still stored the old way (the move has not taken it in yet): now a full localStorage matters.
		await page.evaluate(() => {
			const idx = JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]');
			localStorage.setItem('lattice-studio-deck-index', JSON.stringify([...idx, { id: 'e2e-legacy', title: 'Legacy', builtin: false }]));
			localStorage.setItem('lattice-studio-src-e2e-legacy', JSON.stringify('# Legacy\n'));
		});
		await openData();
		await expect(warning).toBeVisible();
		await expect(warning).toContainText(/Deck storage is 8\d% full/);
		await expect(warning).toContainText(/of 5\.2\s?M characters/);
	});
});
