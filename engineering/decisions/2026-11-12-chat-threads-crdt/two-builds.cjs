// Two builds, one origin: the previous build's chat store (one `{ deckId, messages }` record per deck in
// `lattice-studio-chats`) and this build's Yjs store (`lattice-studio-chats-v2`), open side by side. Does anything get
// lost either way? (engineering/decisions/2026-11-12-chat-threads-crdt.md §11.4, proof plan row 6.)
//
// usage: node two-builds.cjs <previous-build-dist> <this-build-dist> <scratch-dir>
// Build each with `npm run build:e2e` in docs/ and copy its dist/ aside. The script serves the union of both builds'
// files on one origin (their hashed chunks do not collide) and serves either build's /studio/ page by the `?build=`
// query, so the two builds share one localStorage and IndexedDB. The model is mocked. Every wait is on a signal.
//
//   1. The previous build stores a thread.
//   2. This build moves it over, whole.
//   3. A previous-build tab, still open, chats on: its database now holds two more turns.
//   4. This build merges those turns in, tail only, once.
//   5. The previous build still shows its own thread: a rollback loses nothing this build did not write.
// Exits 0 when every step holds.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const [PREV, THIS, S] = process.argv.slice(2);
const ROOT = path.join(S, 'union');
fs.rmSync(ROOT, { recursive: true, force: true });
cp.execFileSync('cp', ['-r', THIS, ROOT]);
cp.execFileSync('cp', ['-r', '--update=none', `${PREV}/.`, `${ROOT}/`]);
const PAGES = { prev: fs.readFileSync(path.join(PREV, 'studio/index.html')), this: fs.readFileSync(path.join(THIS, 'studio/index.html')) };
const FILES = new Map();
(function index(dir, url) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const abs = path.join(dir, e.name);
		if (e.isDirectory()) index(abs, `${url}${e.name}/`);
		else FILES.set(`${url}${e.name}`, abs);
	}
})(ROOT, '/');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const MODELS = [{ id: 'test/model', name: 'Test Model', context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } }];
const sse = (frames) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;

const srv = http
	.createServer((req, res) => {
		const [p, q] = decodeURIComponent(req.url).split('?');
		if (p === '/studio' || p === '/studio/') {
			res.writeHead(200, { 'content-type': 'text/html' });
			return res.end(PAGES[new URLSearchParams(q).get('build') === 'prev' ? 'prev' : 'this']);
		}
		const f = FILES.get(p) ?? FILES.get(`${p.replace(/\/$/, '')}/index.html`);
		if (!f) {
			res.writeHead(404);
			return res.end();
		}
		res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
		fs.createReadStream(f).pipe(res);
	})
	.listen(4399, '127.0.0.1', async () => {
		const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
		const browser = await chromium.launch();
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
		await ctx.addInitScript(() => {
			localStorage.setItem('lattice-db-or-key', 'sk-e2e-mock-not-a-real-key');
			localStorage.setItem('lattice-db-or-model', 'test/model');
			const k = 'lattice-studio-settings';
			const cur = JSON.parse(localStorage.getItem(k) || '{}');
			if (cur.posture !== 'craft') localStorage.setItem(k, JSON.stringify({ ...cur, posture: 'craft' }));
		});
		let n = 0;
		await ctx.route('https://openrouter.ai/**', async (route) => {
			const url = route.request().url();
			if (!url.includes('/chat/completions')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? { data: MODELS } : { data: [] }) });
			const k = ++n;
			return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([{ id: `g${k}`, choices: [{ index: 0, delta: { content: `old build reply ${k}` } }] }, { id: `g${k}`, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }]) });
		});
		const URL = (build) => `http://localhost:4399/studio/?build=${build}`;
		const ready = (p) => p.frameLocator('[aria-label="Live deck preview"] iframe.live').locator('.lattice').first().waitFor({ timeout: 90000 });
		const openChat = async (p) => {
			if (await p.getByRole('textbox', { name: 'Message Mastro' }).isVisible()) return;
			await p.getByRole('button', { name: /Toggle Chat|^Chat$/ }).first().click();
			await p.getByRole('textbox', { name: 'Message Mastro' }).waitFor({ timeout: 30000 });
		};
		const sees = (p, text) => p.getByText(text, { exact: true }).waitFor({ timeout: 30000 }).then(() => true, () => false);
		const oldRecord = (p, id) =>
			p.evaluate(
				(id) =>
					new Promise((r) => {
						const o = indexedDB.open('lattice-studio-chats');
						o.onsuccess = () => {
							const db = o.result;
							if (!db.objectStoreNames.contains('chats')) return r(null);
							const g = db.transaction('chats').objectStore('chats').get(id);
							g.onsuccess = () => r(g.result ? g.result.messages.map((m) => m.content) : null);
						};
						o.onerror = () => r(null);
					}),
				id,
			);
		const results = [];
		const step = (name, ok, detail = '') => {
			results.push(ok);
			console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`);
		};
		try {
			// 1. The previous build, with a thread on the open deck (its own store, read back).
			const a = await ctx.newPage();
			await a.goto(URL('prev'));
			await ready(a);
			const deck = await a.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').deckId);
			await a.evaluate((id) => localStorage.setItem(`lattice-studio-chat-${id}`, JSON.stringify([{ role: 'user', content: 'question kept across builds' }, { role: 'assistant', content: 'answer kept across builds' }])), deck);
			await a.reload();
			await ready(a);
			await openChat(a);
			step('1 the previous build shows its thread', await sees(a, 'answer kept across builds'));
			// Its idle migration moves the key into its database: wait for that record, a signal, not a timer.
			const moved = await a
				.waitForFunction(
					(id) =>
						new Promise((r) => {
							const o = indexedDB.open('lattice-studio-chats');
							o.onsuccess = () => {
								const db = o.result;
								if (!db.objectStoreNames.contains('chats')) return r(false);
								const g = db.transaction('chats').objectStore('chats').get(id);
								g.onsuccess = () => r((g.result?.messages?.length ?? 0) === 2);
							};
							o.onerror = () => r(false);
						}),
					deck,
					{ polling: 250, timeout: 60000 },
				)
				.then(() => true, () => false);
			step('1 and stores it in its own database', moved, JSON.stringify(await oldRecord(a, deck)));

			// 2. This build, in another tab, moves it over.
			const b = await ctx.newPage();
			await b.goto(URL('this'));
			await ready(b);
			await openChat(b);
			step('2 this build shows the moved thread', (await sees(b, 'question kept across builds')) && (await sees(b, 'answer kept across builds')));

			// 3. The previous-build tab, still open, chats on: its database gets two more turns.
			await a.getByRole('textbox', { name: 'Message Mastro' }).fill('asked in the old tab');
			await a.getByRole('button', { name: 'Send', exact: true }).click();
			step('3 the previous build answers in its tab', await sees(a, 'old build reply 1'));

			// 4. This build, reloaded, merges the old tab's two turns in, once, after the shared answer.
			await b.reload();
			await ready(b);
			await openChat(b);
			const merged = (await sees(b, 'asked in the old tab')) && (await sees(b, 'old build reply 1'));
			step('4 this build merges the old tab’s turns in', merged);
			step('4 once', (await b.getByText('answer kept across builds', { exact: true }).count()) === 1);
			await b.screenshot({ path: path.join(S, 'two-builds-step4.png') });

			// 5. Roll back: the previous build still shows its own thread, read from its untouched database.
			const c = await ctx.newPage();
			await c.goto(URL('prev'));
			await ready(c);
			await openChat(c);
			step('5 after a rollback, the previous build still shows its thread', (await sees(c, 'answer kept across builds')) && (await sees(c, 'asked in the old tab')));
		} catch (e) {
			step('the run', false, String(e?.message ?? e).split('\n')[0]);
		}
		await browser.close();
		srv.close();
		process.exit(results.every(Boolean) ? 0 : 1);
	});
