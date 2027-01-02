import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, type BrowserContextOptions, expect, type Page, test } from '@playwright/test';
import JSZip from 'jszip';
import { keepNotices } from './notices';
import { probeZip } from './probe-package';
import { cutNetwork, DIST, serveDist, workerInControl } from './serve-dist';
import { CHROME, openSettings, setCodeEditorContent, settingsSection, waitForStudioPaint } from './studio-fixture';
import { restoreAndReload } from './workspace-restore';

// Compose, Present, the reading view and Foundry open OFFLINE after an online visit that never
// opened them. They are React.lazy, and the service worker caches a /_astro/ chunk only once it has been
// fetched (docs/public/sw.js has no precache list), so without the idle warm-up
// (studio-warm.ts › startStudioWarmUp) an offline open shows the chunk-load card. Foundry warms
// only for a browser that has opened it before, so the first test also pins that a visitor who
// never has does not download it.
// See engineering/decisions/2026-09-26-studio-panel-lazy-loading.md § Warming Present,
// Foundry and the reading view.
//
// A real network cut, not context.setOffline() — see serve-dist.ts.
test.use({ serviceWorkers: 'allow' });

const chunk = (name: string) => new RegExp(`^/_astro/${name}\\.[\\w-]+\\.js$`);
const KATEX = /^\/playground\/v\/[0-9a-f]+\/feybon-katex\.js$/;
const MERMAID = /^\/playground\/v\/[0-9a-f]+\/mermaid\.min\.js$/;
// A deck with math OUTSIDE code. The starter deck's only math sits in inline code, and since the Studio stopped reading
// that as math (`sourceHasMathOutsideCode`), the warm-up rightly skips KaTeX for it, so the KaTeX case needs its own deck.
const MATH_DECK = '# Offline math\n\nEuler: $e^{i\\pi} + 1 = 0$\n\n---\n\n## Second slide\n\n- one\n- two\n';
// The sweep's own deck, never the starter deck, so rewriting the sample decks cannot move it (#3893). Its chart sits past the
// first slide, where the preview never draws it online: only the warm-up puts the kernel in the cache, and the reading view
// renders the whole deck in the page, so offline it needs that kernel (studio-warm.ts › chartKernelWarmFor).
const CHART_DECK = [
	'# Offline charts\n\nThe chart is on the last slide.',
	...['Two', 'Three', 'Four', 'Five'].map((n) => `## Slide ${n}\n\n- one\n- two`),
	'<!-- @meta{bar} -->\n\n## Sales by region\n\n- North `4`\n- South `3`\n- East `2`\n',
].join('\n\n---\n\n');
const CHART_BAR = /^\/playground\/v\/[0-9a-f]+\/esm\/chart-bar\.js$/;

async function cachedPaths(page: Page): Promise<string[]> {
	return page.evaluate(async () => {
		const name = (await caches.keys()).find((k) => k.includes('assets'));
		if (!name) return [];
		const keys = await (await caches.open(name)).keys();
		return keys.map((r) => new URL(r.url).pathname);
	});
}

/** Load the Studio controlled by the worker, and wait until the warm-up has cached `names`. */
async function warmOnline(
	page: Page,
	origin: string,
	names: Array<string | RegExp>,
	{ foundryUsed = false, legacyFoundryUsed = false, diagramsUsed = false, saveData = false, deck = null as string | null, tier = 'full' as 'full' | 'lite' } = {},
): Promise<void> {
	await page.addInitScript(
		([used, legacy, diagrams, save, deckSource, perf]) => {
			try {
				localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' }));
				// The device tier, set through Performance mode (the person's own setting). The warm-up is FULL behavior: a
				// LITE device prefetches nothing on a guess (device-capability-tiers §4.2), and this runner draws in
				// software, so unpinned it reads as LITE (HARD RULE #32: the runner's GPU never decides a result).
				localStorage.setItem('feybon-device-tier-override', perf);
				if (used) localStorage.setItem('feybon-studio-foundry-used', '1');
				// The key's name before the Fabricate → Foundry rename (2026-12-02): a browser that opened the view then.
				if (legacy) localStorage.setItem('feybon-studio-fabricate-used', '1');
				if (diagrams) localStorage.setItem('feybon-studio-diagrams-used', '1');
				// A test's own deck, stored as the starter deck's source (studio-store.ts SRC_PREFIX), as a JSON string.
				if (deckSource !== null) localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(deckSource));
			} catch {}
			if (save) Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		},
		[foundryUsed, legacyFoundryUsed, diagramsUsed, saveData, deck, tier] as const,
	);
	await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
	await workerInControl(page);
	// The first load ran before the worker claimed the page, so its fetches were not cached.
	// This controlled load is the "online session" the user had.
	await page.reload({ waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	await expect
		.poll(async () => {
			const cached = await cachedPaths(page);
			return names.every((n) => cached.some((p) => (typeof n === 'string' ? chunk(n) : n).test(p)));
		}, { timeout: 60_000, message: `the warm-up never cached ${names.join(', ')}` })
		.toBe(true);
	// The cache write trails the fetch (waitUntil); let the queue settle before the cut.
	let last = -1;
	await expect
		.poll(async () => {
			const n = (await cachedPaths(page)).length;
			const settled = n === last;
			last = n;
			return settled;
		}, { intervals: [1000], timeout: 30_000 })
		.toBe(true);
}

async function goOffline(page: Page, server: import('node:http').Server): Promise<void> {
	await cutNetwork(server);
	// What went wrong after the cut, kept for the failure message: every request that failed and every console error.
	// The sweep lost its offline paint once in a 2-worker full Chromium run (2026-11-19) and never in about 100 runs
	// alone or under load, so the next failure has to say what the page held.
	const cut = Date.now();
	const failed: string[] = [];
	const onFailed = (r: import('@playwright/test').Request) => failed.push(`${Date.now() - cut} ms ${r.failure()?.errorText ?? '?'} ${r.resourceType()} ${new URL(r.url()).pathname}`);
	const onConsole = (m: import('@playwright/test').ConsoleMessage) => {
		if (m.type() === 'error') failed.push(`${Date.now() - cut} ms console: ${m.text().slice(0, 200)}`);
	};
	page.on('requestfailed', onFailed);
	page.on('console', onConsole);
	try {
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
	} catch (cause) {
		// The page's own account, bounded: a wedged main thread must not hang the report.
		const held = await Promise.race([
			page
				.evaluate(() => ({
					url: location.pathname + location.search,
					title: document.title,
					controlled: Boolean(navigator.serviceWorker?.controller),
					preview: Boolean(document.querySelector('[aria-label="Live deck preview"]')),
					frames: [...document.querySelectorAll<HTMLIFrameElement>('[aria-label="Live deck preview"] iframe')].map((f) => `${f.className}:${f.contentDocument?.readyState ?? 'no-doc'}:${f.contentDocument?.querySelectorAll('.feybon').length ?? 0}`),
					alerts: [...document.querySelectorAll('[role="alert"]')].map((a) => (a.textContent ?? '').trim().slice(0, 120)),
				}))
				.then((v) => JSON.stringify(v))
				.catch((e: Error) => `unreadable: ${e.message}`),
			new Promise<string>((resolve) => setTimeout(() => resolve('no answer in 5 s'), 5_000)), // flaky-ok: a bound on a diagnostic read, never asserted
		]);
		throw new Error(`offline paint failed. The page held: ${held}. After the cut: ${failed.length ? failed.join(' | ') : 'no failed request, no console error'}`, { cause });
	} finally {
		page.off('requestfailed', onFailed);
		page.off('console', onConsole);
	}
}

/** Open the reading view and see the deck turned into an article. */
async function expectArticle(page: Page) {
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await page.getByRole('button', { name: CHROME.readArticle }).click();
	await expect(page.locator('article.st-read-article h1, article.st-read-article h2').first()).toBeVisible({ timeout: 30_000 });
	await expect(page.getByText('This deck could not be turned into an article')).toHaveCount(0);
}

const presentAndReadOffline = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		// Each surface's whole on-demand path, not just its own chunk: Present's narration and the
		// reading view import player-core and player-prune once open.
		await warmOnline(page, origin, ['PresentOverlay', 'ReadArticle', 'narration-projection', 'player-core\\.generated', 'player-prune\\.generated', KATEX], { deck: MATH_DECK });
		expect(hits.filter((p) => chunk('Foundry').test(p)), 'Foundry warmed for a browser that never opened it').toEqual([]);
		expect(hits.filter((p) => MERMAID.test(p)), 'Mermaid warmed for a browser that never showed a diagram').toEqual([]);

		await goOffline(page, server);

		await page.getByRole('button', { name: 'Present' }).click();
		const present = page.getByRole('dialog', { name: 'Present' });
		await expect(present.getByText(/^1 \/ \d+$/)).toBeVisible({ timeout: 30_000 });
		await page.keyboard.press('Escape');
		await expect(present).toBeHidden();

		await expectArticle(page);
		// The deck has math, so the article loaded the math plugin's library, offline, from the copy the warm-up cached.
		// Without it, math would fall back to source text. The host's ready signal is keyed by library, so the Studio's one
		// loader never names the plugin (#3666 S6: lib/plugins/math/shared/katex-provider.js).
		expect(await page.evaluate(() => (window as { __feybonLibraryReady?: Record<string, boolean> }).__feybonLibraryReady?.katex)).toBe(true);
		await expect(page.locator('article.st-read-article [data-feybon-inline="math"] .katex').first()).toBeVisible({ timeout: 30_000 });
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
// The reading view is a tablet-and-up stop (a phone has no Read), so its WebKit arm runs at iPad size: the surface
// #3749's real-iPad check covered, here on every nightly.
test('Present and the reading view open offline after a session that never opened them @journey-13', presentAndReadOffline);
test('Present and the reading view open offline after a session that never opened them (WebKit) @webkit-tablet', presentAndReadOffline);

test('Foundry opens offline after a deploy-fresh session, for a browser that has used it', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist();
	try {
		// Mermaid too: Foundry's gallery carries a Diagram specimen.
		await warmOnline(page, origin, ['Foundry', 'gallery-gate', MERMAID], { foundryUsed: true });
		await goOffline(page, server);

		await page.getByRole('button', { name: 'Workspace launcher' }).click();
		await page.getByRole('menuitem', { name: 'Foundry' }).click();
		await expect(page.getByRole('textbox', { name: 'Palette name' })).toBeVisible({ timeout: 30_000 });
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

// A browser that opened the view while it was still called Fabricate saved the OLD key. It still counts as having used
// Foundry: the warm-up caches Foundry, the view opens offline, and the value moves to the new key.
test('Foundry opens offline for a browser that used it under its old name (Fabricate)', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist();
	try {
		await warmOnline(page, origin, ['Foundry'], { legacyFoundryUsed: true });
		expect(
			await page.evaluate(() => [localStorage.getItem('feybon-studio-foundry-used'), localStorage.getItem('feybon-studio-fabricate-used')]),
			'the old key moved to the new one',
		).toEqual(['1', null]);
		await goOffline(page, server);

		await page.getByRole('button', { name: 'Workspace launcher' }).click();
		await page.getByRole('menuitem', { name: 'Foundry' }).click();
		await expect(page.getByRole('textbox', { name: 'Palette name' })).toBeVisible({ timeout: 30_000 });
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

// A diagram this browser has never rendered since the last deploy — here, one typed into a deck
// offline — draws from the Mermaid bundle the warm-up cached, because the browser has shown a
// diagram before. Without the warm-up the fence stays source text. The starter deck on screen
// during the online session has no diagram, so nothing but the warm-up can have fetched Mermaid.
// Registered twice, as mermaid-cache-bindings.spec.ts is: `@gecko` runs on desktop Chromium AND Firefox, and
// `@webkit-tablet` runs on WebKit only (desktop's grepInvert drops a WebKit-tagged title without `@crosswidth`).
const diagramDrawsOffline = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist();
	try {
		await warmOnline(page, origin, [MERMAID], { diagramsUsed: true });
		await goOffline(page, server);

		const editor = page.locator('.cm-content').first();
		// focus(), not click(): offline on Gecko, Playwright's mouse input hangs once serve-dist's server is closed, even on
		// the bare /offline/ page (the keyboard still works). studio-preview-sync.spec.ts covers the click online.
		await editor.focus();
		// The helper, never a bare select-all and insert: see engineering/gotchas/browser-engine.md, "typing over a selection".
		await setCodeEditorContent(page, 'Deck source', '# Flow\n\n```mermaid\nflowchart LR\n  A[Draft] --> B[Review]\n```\n');
		// Read the live frame through the page, not a contentFrame() locator: on Firefox the preview re-inserts its frame
		// to keep the service worker (docs/src/lib/srcdoc-write.js), and Playwright's Firefox frame tree does not follow it.
		const liveState = () =>
			page.evaluate(() => {
				const d = document.querySelector<HTMLIFrameElement>('[aria-label="Live deck preview"] iframe.live')?.contentDocument;
				const fence = d?.querySelector('pre[data-feybon-hydrate="mermaid"][data-feybon-settle]');
				const svg = !!d && [...d.querySelectorAll('svg')].some((s) => (s.textContent || '').includes('Review'));
				return `${fence?.getAttribute('data-feybon-settle') ?? 'none'} svg=${svg}`;
			});
		await expect.poll(liveState, { timeout: 30_000, message: 'the diagram did not render offline' }).toBe('rendered svg=true');
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a diagram never rendered online draws offline, for a browser that has shown one before @gecko', diagramDrawsOffline);
test('a diagram never rendered online draws offline, for a browser that has shown one before (WebKit) @webkit-tablet', diagramDrawsOffline);

test('under Save-Data the warm-up fetches the six panels but not Present or the reading view', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		// The last of the six panels, so the queue has reached the point where Present would start.
		// Flagged as a diagram user, so skipping Mermaid is Save-Data's doing, not the flag's.
		await warmOnline(page, origin, ['LensesPanel'], { saveData: true, diagramsUsed: true });
		const surfaces = [...['ComposeView', 'PresentOverlay', 'ReadArticle', 'Foundry'].map(chunk), KATEX, MERMAID];
		expect(hits.filter((p) => surfaces.some((re) => re.test(p))), 'Save-Data warmed a surface no visitor downloaded before').toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

test('on a LITE device the warm-up fetches the six panels but no surface, not even Foundry for a browser that used it', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		// The last of the six panels, so the queue has reached the point where the surfaces would start. Flagged as a
		// Foundry and diagram user, so skipping both is LITE's doing (device-capability-tiers §4.2), not the flags'.
		await warmOnline(page, origin, ['LensesPanel'], { tier: 'lite', foundryUsed: true, diagramsUsed: true });
		expect(await page.evaluate(() => document.documentElement.getAttribute('data-device-tier'))).toBe('lite');
		const surfaces = [...['ComposeView', 'PresentOverlay', 'ReadArticle', 'Foundry'].map(chunk), KATEX, MERMAID];
		expect(hits.filter((p) => surfaces.some((re) => re.test(p))), 'LITE warmed a surface on a guess').toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

/** Nothing on screen says a chunk failed: no reload card, and no panel still on its shell. */
async function expectLoaded(page: Page, what: string): Promise<void> {
	await expect(page.locator('[data-panel-shell]'), `${what} is still on its shell`).toHaveCount(0, { timeout: 15_000 });
	await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: /reload/i }) }), `${what} showed the chunk-load card`).toHaveCount(0);
}

// The SWEEP. Every surface the Studio loads on demand, opened offline in one session that never
// opened any of them online: the six panels, Editor, Compose, Present, Foundry and the reading
// view (the whole `React.lazy` / `lazyPanel` set in docs/src). The venue clip notice is the one
// exception: opening it needs a slide that clips at a venue, so the sweep checks only that its
// chunk is cached. The cases above prove each warm-up in isolation; this one is what would have
// caught Compose, which no single-surface case covered. A new on-demand surface belongs in this
// list: `grep -rn "React.lazy(\|lazyPanel(" docs/src` is the census.
const everySurfaceOffline = async ({ page }: { page: Page }) => {
	test.setTimeout(300_000);
	const { server, origin } = await serveDist();
	try {
		const panels = ['ShareSheet', 'WorkspaceSheet', 'SlideContext', 'MastroChat', 'Library', 'LensesPanel'];
		await warmOnline(page, origin, [...panels, 'Editor', 'ClipNotice', 'ComposeView', 'PresentOverlay', 'ReadArticle', 'Foundry', CHART_BAR], { foundryUsed: true, deck: CHART_DECK });
		await goOffline(page, server);
		await expect(page.locator('.cm-editor').first(), 'the Editor did not load offline').toBeVisible({ timeout: 30_000 });

		const opens: Array<[string, () => Promise<unknown>]> = [
			['Share', () => page.getByRole('button', { name: 'Share', exact: true }).first().click()],
			['Settings', () => openSettings(page)],
			['The Library', () => page.getByRole('button', { name: CHROME.library, exact: true }).first().click()],
			['Chat', () => page.getByRole('button', { name: CHROME.chat, exact: true }).first().click()],
			['Reader views', () => page.getByRole('button', { name: CHROME.lenses, exact: true }).first().click()],
			['Slide settings', () => page.getByRole('button', { name: CHROME.slideSettings, exact: true }).first().click()],
		];
		for (const [what, open] of opens) {
			await open();
			await expectLoaded(page, what);
			await page.keyboard.press('Escape');
		}

		await page.getByRole('button', { name: 'Compose — rich editor' }).click();
		await expect(page.locator('.ProseMirror').first(), 'Compose did not load offline').toBeVisible({ timeout: 30_000 });
		await expectLoaded(page, 'Compose');
		await page.getByRole('button', { name: 'Markdown source' }).click();

		await page.getByRole('button', { name: 'Present' }).first().click();
		await expect(page.getByRole('dialog', { name: 'Present' }).getByText(/^1 \/ \d+$/)).toBeVisible({ timeout: 30_000 });
		await page.keyboard.press('Escape');

		await page.getByRole('button', { name: 'Workspace launcher' }).click();
		await page.getByRole('menuitem', { name: 'Foundry' }).click();
		await expect(page.getByRole('textbox', { name: 'Palette name' })).toBeVisible({ timeout: 30_000 });
		await expectLoaded(page, 'Foundry');
		await page.getByRole('button', { name: 'Back to Compose' }).click();

		await expectArticle(page);
		await expectLoaded(page, 'the reading view');
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('every on-demand Studio surface opens offline after a session that opened none of them', everySurfaceOffline);
test('every on-demand Studio surface opens offline after a session that opened none of them (WebKit) @webkit-tablet', everySurfaceOffline);

// Compose is a primary tab on a phone, and before it was warmed, tapping it offline replaced the
// whole Studio with the chunk-load card: found on a real iPhone against the PR preview, then
// reproduced here. The phone layout is where the tab lives, so this case runs at phone size.
test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test('every tab opens offline after a session that never opened them', async ({ page }) => {
		test.setTimeout(240_000);
		const { server, origin } = await serveDist();
		try {
			await warmOnline(page, origin, ['ComposeView', 'PresentOverlay', 'MastroChat', 'SlideContext']);
			await goOffline(page, server);
			const tab = (name: string) => page.locator('button:visible').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
			// The bar's captions. 'Deck' is the Slide & deck cell, captioned "Settings" until #4130.
			for (const name of ['Source', 'Compose', 'Preview', 'Coach', 'Chat', 'Deck', 'Share', 'Present']) {
				await tab(name).tap();
				if (name === 'Compose') await expect(page.locator('.ProseMirror').first(), 'Compose did not load offline').toBeVisible({ timeout: 30_000 });
				if (name === 'Present') await expect(page.getByRole('dialog', { name: 'Present' }).getByText(/^1 \/ \d+$/)).toBeVisible({ timeout: 30_000 });
				await expectLoaded(page, `the ${name} tab`);
				await page.keyboard.press('Escape');
				await expect(page.getByRole('dialog')).toHaveCount(0);
			}
		} finally {
			server.closeAllConnections();
			server.close();
		}
	});
});

// THE DECK'S PALETTE, not the site's. The preview fetches the deck's palette, in dark with its `-dark` twin, which puts it in the cache
// (theme-fetch.ts); the reading view renders with no theme without it. The whole base it also needs comes from the warm-up.
for (const [palette, mode, files, site] of [
	['indaco', 'dark', ['indaco', 'indaco-dark']],
	['a11y-deuteranopia', 'light', ['a11y-deuteranopia', 'a11y-base', 'onyx']],
	['cuoio', 'light', ['cuoio'], 'indaco'],
] as const) {
	test(`the reading view opens offline in the deck's own palette (${palette}, ${mode}${site ? `, on a site in ${site}` : ''})`, async ({ page }) => {
		test.setTimeout(180_000);
		if (site) await page.addInitScript((p) => localStorage.setItem('feybon-docs-palette', p), site);
		const { server, origin } = await serveDist();
		try {
			const deck = `---\npalette: ${palette}\ncolor-mode: ${mode}\n---\n\n# Offline palette\n\n- one\n- two\n`;
			await warmOnline(page, origin, ['ReadArticle', 'player-core\\.generated', 'player-prune\\.generated', /\/palettes\/feybon\.font-paths\.css$/, ...files.map((f) => new RegExp(`/palettes/${f}\\.css$`))], { deck });
			await goOffline(page, server);
			await expectArticle(page);
		} finally {
			server.closeAllConnections();
			server.close();
		}
	});
}

// The FIRST backup and the FIRST restore a browser ever makes, with no network (#4712). Both load their code on the
// click, so without the warm-up each fails.

/** The files a backup asks for, and the ones a restore with Library items adds (studio-warm.ts › backupWarm, restoreLibraryWarm). */
const BACKUP_FILES = ['BackupRestoreDialog', 'workspace-backup', 'jszip\\.min', 'chat-engine', 'package-zip', 'json-guard', 'zip-read', 'import-gate', 'video-scrub', 'download-ios'];
const LIBRARY_FILES = ['packages-core\\.generated', 'theme-core\\.generated', 'layout-core\\.generated', 'import-parsed', 'code-syntax'];

/** Open Settings › Storage and backup, or the Library's own Backup and restore dialog. */
async function openBackup(page: Page, door: 'settings' | 'library' = 'settings'): Promise<void> {
	if (door === 'settings') {
		await openSettings(page);
		return settingsSection(page, 'Storage and backup');
	}
	await page.getByRole('button', { name: CHROME.library, exact: true }).first().click();
	await page.getByRole('button', { name: 'Backup and restore', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Backup and restore' })).toBeVisible({ timeout: 30_000 });
}

/** Import a layout and a palette into the Library, and close it. */
async function importProbe(page: Page): Promise<void> {
	await page.getByRole('button', { name: CHROME.library, exact: true }).first().click();
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: 'Import files', exact: true }).click();
	await (await chooser).setFiles([{ name: 'probe.zip', mimeType: 'application/zip', buffer: await probeZip({ palette: true }) }]);
	await expect(page.getByRole('button', { name: 'Share .probe-content' })).toBeVisible({ timeout: 30_000 });
	await page.keyboard.press('Escape');
}

/** With the backup controls open, press Download backup and return the zip's bytes. */
async function makeBackup(page: Page): Promise<Buffer> {
	const download = page.waitForEvent('download', { timeout: 60_000 });
	// A backup that fails never downloads: fail at once with what the Studio said, not at the deadline.
	const failed = page
		.waitForFunction(() => (window as unknown as { __feybonNotices?: { message: string }[] }).__feybonNotices?.find((n) => n.message.startsWith('Backup failed'))?.message, null, { timeout: 60_000 })
		.then(async (said) => {
			throw new Error(String(await said.jsonValue()));
		});
	failed.catch(() => {}); // settled by the race below
	download.catch(() => {});
	await page.getByRole('button', { name: 'Download backup' }).click();
	return readFileSync(await (await Promise.race([download, failed])).path());
}

/** Restore `zip` from the open backup controls, through the reload a restore ends with. Returns what the Studio said. */
async function restoreBackup(page: Page, zip: Buffer): Promise<string[]> {
	const said = await restoreAndReload(page, () => page.locator('input[type=file][accept=".zip"]').first().setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zip }), 60_000);
	await waitForStudioPaint(page);
	return said;
}

/** Another browser profile, online, with a layout and a palette in its Library. */
async function deviceWithLibrary(browser: Browser, origin: string): Promise<Page> {
	const page = await (await browser.newContext()).newPage();
	await keepNotices(page);
	await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' })));
	await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	await importProbe(page);
	return page;
}

const restoreLibraryOffline = async ({ page, browser }: { page: Page; browser: Browser }) => {
	test.setTimeout(240_000);
	const { server, origin } = await serveDist();
	try {
		const from = await deviceWithLibrary(browser, origin);
		await openBackup(from);
		const zip = await makeBackup(from);
		await from.context().close();

		await keepNotices(page);
		await warmOnline(page, origin, [...BACKUP_FILES, ...LIBRARY_FILES]);
		await goOffline(page, server);
		await openBackup(page);
		const said = (await restoreBackup(page, zip)).join('\n');
		expect(said).toContain('2 library assets');
		expect(said).not.toContain('Not restored');
		await page.getByRole('button', { name: CHROME.library, exact: true }).first().click();
		await expect(page.getByRole('button', { name: 'Share .probe-content' })).toBeVisible({ timeout: 30_000 });
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a first restore works offline, Library items included @gecko', restoreLibraryOffline);
test('a first restore works offline, Library items included (WebKit) @webkit-tablet', restoreLibraryOffline);

// A LITE device and one that saves data skip the heavy warm-ups. A backup, and restoring decks from it, still work.
// One case starts from Settings, the other from the Library, whose dialog is a file of its own.
const backupOffline = (door: 'settings' | 'library', how: { tier?: 'lite'; saveData?: boolean }) => async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		await keepNotices(page);
		await warmOnline(page, origin, BACKUP_FILES, how);
		expect(hits.filter((p) => ['packages-core\\.generated', 'code-syntax', 'theme-core\\.generated'].some((n) => chunk(n).test(p))), 'the Library restore checks warmed on a guess').toEqual([]);
		await goOffline(page, server);
		await openBackup(page, door);
		const zip = await makeBackup(page);
		expect(Object.keys((await JSZip.loadAsync(zip)).files)).toEqual(expect.arrayContaining(['manifest.json', 'workspace.json']));
		expect((await restoreBackup(page, zip)).join('\n')).toContain('Workspace restored');
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a first backup, and restoring it, work offline on a LITE device @gecko', backupOffline('library', { tier: 'lite' }));
test('a first backup, and restoring it, work offline on a LITE device (WebKit) @webkit-tablet', backupOffline('library', { tier: 'lite' }));
/** A browser with items in its Library. They come from a profile that saved them online; this one gets its saved data and
 *  none of its stored files, as after an update that renamed them. */
async function browserWithLibrary(browser: Browser, origin: string, serviceWorkers: 'allow' | 'block'): Promise<Page> {
	const from = await deviceWithLibrary(browser, origin);
	const storageState = await from.context().storageState({ indexedDB: true });
	await from.context().close();
	// `defaultBrowserType` is a device field, not a context option.
	const { defaultBrowserType: _engine, ...use } = test.info().project.use as BrowserContextOptions & { defaultBrowserType?: string };
	return (await browser.newContext({ ...use, serviceWorkers, storageState })).newPage();
}
/** The backup, with both Library items packed in it. */
async function expectLibraryPacked(backup: Buffer): Promise<void> {
	const library = await JSZip.loadAsync(await (await JSZip.loadAsync(backup)).file('library.zip')!.async('nodebuffer'));
	expect(Object.keys(library.files).filter((f) => /probe-(content|palette)\/.*\.css$/.test(f))).toHaveLength(2);
}
// With something saved in the Library a backup also packs it, which takes a file of its own.
const backupLibraryOffline = (how: { tier?: 'lite'; saveData?: boolean }) => async ({ browser }: { browser: Browser }) => {
	test.setTimeout(240_000);
	const { server, origin } = await serveDist();
	try {
		const page = await browserWithLibrary(browser, origin, 'allow');
		await keepNotices(page);
		await warmOnline(page, origin, BACKUP_FILES, how);
		await goOffline(page, server);
		await openBackup(page);
		await expectLibraryPacked(await makeBackup(page));
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a first backup works offline on a LITE device with items in its Library @gecko', backupLibraryOffline({ tier: 'lite' }));
test('a first backup works offline on a LITE device with items in its Library (WebKit) @webkit-tablet', backupLibraryOffline({ tier: 'lite' }));
test('a first backup works offline under Save-Data with items in the Library', backupLibraryOffline({ saveData: true }));
test('a first backup, and restoring it, work offline under Save-Data', backupOffline('settings', { saveData: true }));

// A page left open while a new version is published: the server is up, and this page's own files are gone from it.
const backupAfterPublish = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const root = mkdtempSync(join(tmpdir(), 'feybon-old-version-'));
	for (const entry of readdirSync(DIST)) if (entry !== '_astro') symlinkSync(join(DIST, entry), join(root, entry));
	mkdirSync(join(root, '_astro'));
	for (const file of readdirSync(join(DIST, '_astro'))) symlinkSync(join(DIST, '_astro', file), join(root, '_astro', file));
	const { server, origin } = await serveDist(root);
	try {
		await keepNotices(page);
		await warmOnline(page, origin, BACKUP_FILES);
		rmSync(join(root, '_astro'), { recursive: true });
		await openBackup(page);
		expect((await JSZip.loadAsync(await makeBackup(page))).file('workspace.json')).not.toBeNull();
	} finally {
		server.closeAllConnections();
		server.close();
		rmSync(root, { recursive: true, force: true });
	}
};
test('a page left open makes its first backup after a new version replaced its files @gecko', backupAfterPublish);
test('a page left open makes its first backup after a new version replaced its files (WebKit) @webkit-tablet', backupAfterPublish);

// The download ahead of the click is cut off, and the connection comes back. When a file that another one imports fails,
// WebKit never asks for it again on that page, so the files are fetched instead of imported (studio-warm.ts › warmFilesOf).
// `json-guard` is such a file: the package writer imports it. A file that only an `import()` names is asked for again in
// every browser, and one that a panel imports is lost on `main` too. No service worker: `page.route` does not see a worker's
// requests in WebKit.
const backupAfterCut = async ({ browser }: { browser: Browser }) => {
	test.setTimeout(240_000);
	const { server, origin } = await serveDist();
	try {
		const page = await browserWithLibrary(browser, origin, 'block');
		await page.addInitScript(() => localStorage.setItem('feybon-device-tier-override', 'full'));
		let down = true;
		let cut = 0;
		await page.route(/\/_astro\/json-guard\.[^/]+\.js/, (route) => {
			if (!down) return route.continue();
			cut++;
			return route.abort();
		});
		// The Library restore warms after the backup, so the backup's turn is over.
		const later = page.waitForRequest(/\/_astro\/packages-core\.generated\./, { timeout: 60_000 });
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await later;
		expect(cut).toBeGreaterThan(0);
		down = false;
		await openBackup(page);
		await expectLibraryPacked(await makeBackup(page));
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a backup works once the connection is back, though its download ahead was cut off @gecko', backupAfterCut);
test('a backup works once the connection is back, though its download ahead was cut off (WebKit) @webkit-tablet', backupAfterCut);
