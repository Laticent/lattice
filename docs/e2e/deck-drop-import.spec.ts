import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { pauseFrames } from './frame-clock';
import { expect, gotoStudio, railButtons, setEditorContent, test, toastText } from './studio-fixture';

// Drop a deck file on the Studio to open it (deck-drop.ts; owner's model, 2026-10-07: the
// whole shell, except the zones that own a drop). The drops are NATIVE: CDP
// `Input.dispatchDragEvent` sends them through the browser's own hit testing, so a drop
// over the preview iframe lands where a real one would. A `dispatchEvent('drop')` on a
// chosen element would skip exactly that routing, and pass while a real drop on the
// largest surface of the Studio went somewhere else.
//
// The native-drag arms are Chromium only: the CDP drag domain is Chromium's. One arm below
// builds its drag in the page instead, so it runs in WebKit and Gecko too (their CI projects
// pick it up by tag): it checks the shell's own logic in each engine, not the OS drag routing.

test.describe.configure({ timeout: 300_000 });

const DECK = [
	'# Halcyon quarterly — revue',
	'<!-- notes: open with the retention number -->\n\n## Retention held\n\n- 94% of accounts renewed.',
].join('\n\n---\n\n');
const SCRATCH = '# Scratch deck';

async function activeSource(page: Page): Promise<string> {
	return page.evaluate(() => {
		try {
			const active = JSON.parse(localStorage.getItem('lattice-studio-active') || '{}');
			return JSON.parse(localStorage.getItem(`lattice-studio-src-${active.deckId}`) || '""');
		} catch {
			return '';
		}
	});
}

/** The files a drop carries, written to disk (a CDP drag takes paths, as the OS does). */
async function deckFiles(): Promise<Record<'pdf' | 'lattice' | 'png' | 'md', string>> {
	const dir = mkdtempSync(join(tmpdir(), 'lattice-drop-'));
	writeFileSync(join(dir, 'deck.md'), DECK);
	const root = resolve(import.meta.dirname, '..', '..');
	// The PDF from the real CLI, as a recipient would get it.
	const r = spawnSync(process.execPath, [join(root, 'lattice.js'), join(dir, 'deck.md'), join(dir, 'Halcyon.pdf'), '--reopenable', '-q'], { encoding: 'utf8', timeout: 240_000 });
	expect(r.status, r.stderr).toBe(0);
	// The `.lattice` from the same kernel both writers use (lib/core/reopenable.js).
	const req = createRequire(join(root, 'package.json'));
	const bytes: Uint8Array = await req('./lib/core/reopenable.js').buildLatticeZip(req('jszip'), { source: DECK, title: 'Halcyon quarterly', comments: [], now: 0, packages: [], date: new Date(0) });
	writeFileSync(join(dir, 'Halcyon.lattice'), bytes);
	// Not a deck: a PNG header. The reader must refuse it by its bytes.
	writeFileSync(join(dir, 'photo.png'), Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
	// A Markdown file, for the code editor's own drop (it inserts the text).
	writeFileSync(join(dir, 'note.md'), 'dropped-line-7c3a');
	return { pdf: join(dir, 'Halcyon.pdf'), lattice: join(dir, 'Halcyon.lattice'), png: join(dir, 'photo.png'), md: join(dir, 'note.md') };
}

/**
 * Drag `paths` in from outside the window to the center of `target`, then drop or cancel.
 *
 * `confirmOver`: hold the drag the way a real one is held. A real drag sends `dragover` about every 350 ms while the
 * pointer sits still (HTML drag-and-drop processing model); a CDP drag sends only the one `dragOver` this helper
 * dispatches, so a single event the page never sees fails the test, where a real drag would bring the sign back on
 * its next `dragover`. That happened on #3920's head (1 run in 1,793, desktop, two workers): at the 820 px shot, right
 * after a real resize, no `dragover` reached the page at all (the #3463 witness logged only the 1440 shot's one). So
 * with `confirmOver`, the helper waits for its `dragover` to arrive at the point it dispatched, and sends the next one
 * at the browser's own cadence while none has; if the page never saw the `dragenter` either, it enters again first.
 * Only for a target in the main document: a drag over the preview's frame lands in that frame's document. If nothing
 * arrives after the bound, it fails and names which event never came, rather than going on to a sign check that can
 * only time out.
 */
async function nativeDrag(page: Page, target: Locator, paths: string[], { drop = true, before, confirmOver = false }: { drop?: boolean; before?: () => Promise<void>; confirmOver?: boolean } = {}) {
	const box = await target.boundingBox();
	if (!box) throw new Error('drop target is not on screen');
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const cdp = await page.context().newCDPSession(page);
	const data = { items: [], files: paths, dragOperationsMask: 1 };
	try {
		if (confirmOver) await page.evaluate(ARM_DRAG_SEEN);
		await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data });
		await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
		if (confirmOver) {
			const HELD_OVERS = 10; // ten of the browser's ~350 ms dragovers: a held drag of about 3.5 s
			let seen = await page.evaluate(DRAG_SEEN, { x, y });
			for (let n = 1; !seen.over && n < HELD_OVERS; n++) {
				await new Promise((r) => setTimeout(r, 350)); // flaky-ok: paces the re-sent dragovers at the browser's ~350 ms cadence; the wait is on the signal (seen.over)
				if (!seen.enter) await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data });
				await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
				seen = await page.evaluate(DRAG_SEEN, { x, y });
			}
			if (!seen.over) throw new Error(`a held drag at ${Math.round(x)},${Math.round(y)} reached the page with no dragover after ${HELD_OVERS} sent (dragenter seen: ${seen.enter})`);
		}
		if (before) await before();
		if (drop) await cdp.send('Input.dispatchDragEvent', { type: 'drop', x, y, data });
		else await cdp.send('Input.dispatchDragEvent', { type: 'dragCancel', x, y, data });
	} finally {
		await cdp.detach();
	}
}

/** Start counting the drag events that reach the page, per point (`nativeDrag`'s `confirmOver`). */
const ARM_DRAG_SEEN = () => {
	const w = window as unknown as { __dragSeen?: { enter: string[]; over: string[] } };
	if (!w.__dragSeen) {
		const seen = { enter: [] as string[], over: [] as string[] };
		w.__dragSeen = seen;
		window.addEventListener('dragenter', (e) => seen.enter.push(`${Math.round(e.clientX)},${Math.round(e.clientY)}`), true);
		window.addEventListener('dragover', (e) => seen.over.push(`${Math.round(e.clientX)},${Math.round(e.clientY)}`), true);
	}
	w.__dragSeen.enter.length = 0;
	w.__dragSeen.over.length = 0;
};

/** Did a `dragenter` and a `dragover` reach the page at this point since `ARM_DRAG_SEEN`? */
const DRAG_SEEN = ({ x, y }: { x: number; y: number }) => {
	const seen = (window as unknown as { __dragSeen?: { enter: string[]; over: string[] } }).__dragSeen;
	const at = `${Math.round(x)},${Math.round(y)}`;
	return { enter: !!seen?.enter.includes(at), over: !!seen?.over.includes(at) };
};

/**
 * How many deck imports the Studio has STARTED (`importDeckFile` counts them on `<html data-deck-imports>`). The shell
 * decides synchronously, inside `onDrop`, whether a file drop imports, so a refused drop is proven by this count not
 * moving once the drop has been handled: no wait for an import that must not happen (HARD RULE #32).
 */
const importsStarted = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset.deckImports ?? 0));

/** Resolve once the page has finished dispatching a `drop` (a window bubble listener runs after React's root one). */
async function armDropSeen(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as { __drops?: number };
		w.__drops = 0;
		window.addEventListener('drop', () => {
			w.__drops = (w.__drops ?? 0) + 1;
		});
	});
	return () => expect.poll(() => page.evaluate(() => (window as unknown as { __drops?: number }).__drops ?? 0), { message: 'the drop was never dispatched' }).toBeGreaterThan(0);
}

/**
 * #3463's witness. The sign arm failed about 2 runs in 35 on one runner with "element(s) not found", and no trace survived.
 * This records, from inside the page, every file `dragover` the window sees: what was under the pointer, which owned zone
 * (`OWN_DROP_ZONES`) it sat in, and whether anything accepted the drag. `whyNoSign` reads it back with what is under the
 * drag point now, so the next failure names its cause in the error itself. It reads; it changes nothing the shell decides.
 */
const DRAG_WITNESS = () => {
	const w = window as unknown as { __dragLog?: string[] };
	if (w.__dragLog) return;
	w.__dragLog = [];
	const own = '[data-file-drop], .cm-editor, [role="dialog"], [role="alertdialog"]';
	const name = (el: Element | null) => (el ? el.tagName.toLowerCase() + (el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : '') + (el.getAttribute('aria-label') ? `[aria-label="${el.getAttribute('aria-label')}"]` : '') : 'null');
	window.addEventListener('dragover', (e) => {
		const t = e.target as Element | null;
		const inRoot = !!t?.closest?.('[data-studio-root]');
		w.__dragLog!.push(`over ${e.clientX},${e.clientY} target=${name(t)} owned=${name(t?.closest?.(own) ?? null)} inStudioRoot=${inRoot}`);
	}, true);
	window.addEventListener('dragover', (e) => {
		w.__dragLog!.push(`  handled defaultPrevented=${e.defaultPrevented} dropEffect=${e.dataTransfer?.dropEffect}`);
	});
};

async function whyNoSign(page: Page, target: Locator): Promise<string> {
	const box = await target.boundingBox().catch(() => null);
	return page.evaluate((b) => {
		const w = window as unknown as { __dragLog?: string[] };
		const at = b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
		const chain: string[] = [];
		for (let el = at ? document.elementFromPoint(at.x, at.y) : null; el && chain.length < 8; el = el.parentElement) chain.push(el.tagName.toLowerCase() + (el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : '') + (el.id ? `#${el.id}` : ''));
		const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((d) => `${d.getAttribute('aria-label') ?? d.querySelector('h2,h3')?.textContent?.slice(0, 40) ?? '?'} ${JSON.stringify(d.getBoundingClientRect())}`);
		return [`viewport ${innerWidth}x${innerHeight} mode=${document.documentElement.dataset.mode} studioRoot=${!!document.querySelector('[data-studio-root]')}`, `drag point ${JSON.stringify(at)} under: ${chain.join(' < ')}`, `dialogs: ${dialogs.join(' | ') || 'none'}`, `dragover log (${w.__dragLog?.length ?? 'no witness'}):`, ...(w.__dragLog ?? []).slice(-12)].join('\n');
	}, box);
}

const sign = (page: Page) => page.locator('[data-deck-drop-sign]');
const preview = (page: Page) => page.locator('[aria-label="Live deck preview"]').first();

/** The source stored under every deck in the switcher (studio-store keys). */
async function allSources(page: Page): Promise<string[]> {
	return page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lattice-studio-src-')).map((k) => JSON.parse(localStorage.getItem(k) || '""')));
}

let files: Awaited<ReturnType<typeof deckFiles>>;
test.beforeAll(async () => {
	files = await deckFiles();
});

test.beforeEach(async ({ page, viewport }) => {
	// Seeding types into the code editor, which is off-screen at phone width; the one arm that
	// reaches the 390 px project (the cross-engine arm, by its `@crosswidth` tag) stands down there.
	test.skip((viewport?.width ?? 1440) < 600, 'the shared setup seeds the deck through the code editor, off-screen at phone width');
	await gotoStudio(page);
	await setEditorContent(page, SCRATCH);
	await expect.poll(() => activeSource(page)).toBe(SCRATCH);
});

// THE CROSS-ENGINE ARM. It needs `@crosswidth` so the desktop project keeps it (desktop drops
// any `@webkit` title without that tag), which also routes it to the 390 px `mobile` project.
// There the shared beforeEach cannot seed the deck: it types into the code editor, which is
// off-screen at phone width. This arm is about ENGINES, not widths (the sign at 390 px is the
// screenshot arm's), so the shared beforeEach stands it down below 600 px rather than reshaping the setup.
// The drag is built in the page (Playwright passes a real DataTransfer
// holding a real File), so it runs in WebKit and Gecko as well as Chromium. It replays the
// WebKit pattern the checker flagged: a `dragleave` between two children with a NULL
// `relatedTarget`, which must not take the sign down. Then the drop must import.
// The preview needs no native-routing arm in those engines: its frame sits inside a
// `pointer-events-none` box (StudioShell's slide frame), so hit testing never picks the iframe.
test.describe('cross-engine', () => {
	test('@crosswidth @gecko @webkit-tablet a dropped .lattice opens in this engine, and a null-relatedTarget leave keeps the sign', async ({ page }) => {
	const bytes = [...readFileSync(files.lattice)];
	const dt = await page.evaluateHandle((b) => {
		const d = new DataTransfer();
		d.items.add(new File([new Uint8Array(b)], 'Halcyon.lattice'));
		return d;
	}, bytes);
	const target = page.locator('header').first();
	const box = await target.boundingBox();
	if (!box) throw new Error('header is not on screen');
	const at = { clientX: Math.round(box.x + box.width / 2), clientY: Math.round(box.y + box.height / 2) };
	await target.dispatchEvent('dragenter', { dataTransfer: dt, ...at });
	await target.dispatchEvent('dragover', { dataTransfer: dt, ...at });
	await expect(sign(page)).toBeVisible();
	// A leave with no relatedTarget, the pointer still inside the window: the sign stays.
	await target.dispatchEvent('dragleave', { dataTransfer: dt, relatedTarget: null, ...at });
	await expect(sign(page)).toBeVisible();
	await target.dispatchEvent('drop', { dataTransfer: dt, ...at });
	await expect(sign(page)).toBeHidden();
	await expect(toastText(page)).toContainText('Imported');
	await expect.poll(() => activeSource(page)).toBe(DECK);
	expect(await allSources(page)).toContain(SCRATCH);
});
});

test.describe('native drags (Chromium CDP)', () => {
	test.skip(({ browserName }) => browserName !== 'chromium', 'CDP drag events are Chromium-only');

	test('a re-openable PDF dropped on the preview opens as a new deck, and the open one is kept', async ({ page }) => {
		const before = await importsStarted(page);
		await nativeDrag(page, preview(page), [files.pdf], {
			before: async () => {
				// The sign is up while the file is over the shell, and says what a drop does.
				await expect(sign(page)).toBeVisible();
				await expect(sign(page)).toContainText('Drop to open as a new deck');
			},
		});
		await expect(sign(page)).toBeHidden();
		await expect(toastText(page)).toContainText('Imported');
		await expect.poll(() => activeSource(page)).toBe(DECK);
		// The count the refused drops below are held to can see an import: this one moved it by exactly one.
		expect(await importsStarted(page)).toBe(before + 1);
		// A drop never edits the open deck: the scratch deck is still there, unchanged.
		expect(await allSources(page)).toContain(SCRATCH);
	});

	test('a .lattice dropped on the header opens the exact deck', async ({ page }) => {
		await nativeDrag(page, page.locator('header').first(), [files.lattice]);
		await expect(toastText(page)).toContainText('Imported');
		await expect.poll(() => activeSource(page)).toBe(DECK);
	});

	test('a drop that is not one deck is refused with the reason, and nothing opens', async ({ page }) => {
		await nativeDrag(page, preview(page), [files.pdf, files.lattice]);
		await expect(toastText(page)).toContainText('Drop one deck at a time');
		await nativeDrag(page, preview(page), [files.png]);
		await expect(toastText(page)).toContainText('can’t open that kind of file');
		expect(await activeSource(page)).toBe(SCRATCH);
		expect((await allSources(page)).filter((s) => s === DECK)).toHaveLength(0);
		await expect(railButtons(page)).toHaveCount(1);
	});

	test('the code editor keeps its own drop: no sign, no import', async ({ page }) => {
		const editor = page.locator('.cm-editor').first();
		test.skip(!(await editor.isVisible()), 'the code editor is not on screen at this width');
		const before = await importsStarted(page);
		const dropped = await armDropSeen(page);
		await nativeDrag(page, editor, [files.pdf], {
			before: async () => {
				await expect(sign(page)).toBeHidden();
			},
		});
		await dropped();
		expect(await importsStarted(page), 'the editor drop started an import').toBe(before);
		expect(await activeSource(page)).toBe(SCRATCH);
		expect((await allSources(page)).filter((s) => s === DECK)).toHaveLength(0);
	});

	// A file dropped on Compose opens as a new deck, as it would anywhere else on the shell: ProseMirror reads only
	// text from a drop, so its plugin lets a drag carrying `Files` pass uncancelled and the shell's funnel takes it
	// (the owner's ruling, engineering/decisions/2026-11-15-compose-markdown-clipboard.md §4). Before #3234 Compose was
	// a refusing zone, and a deck dropped there vanished with no message.
	test('a re-openable PDF dropped on the compose editor opens as a new deck, and the tab stays in the Studio', async ({ page }) => {
		const sourceTab = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
		if (await sourceTab.isVisible().catch(() => false)) await sourceTab.click();
		await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
		const compose = page.locator('.cs-host .ProseMirror').first();
		await compose.waitFor();
		const url = page.url();
		const before = await importsStarted(page);
		await nativeDrag(page, compose, [files.pdf], {
			before: async () => {
				// Over Compose the shell's sign is up, as over the preview: the editor no longer keeps file drags.
				await expect(sign(page)).toBeVisible();
			},
		});
		await expect(sign(page)).toBeHidden();
		await expect(toastText(page)).toContainText('Imported');
		await expect.poll(() => activeSource(page)).toBe(DECK);
		expect(await importsStarted(page), 'the compose drop started one import').toBe(before + 1);
		// The browser never navigated the tab to the file, and the open deck was kept.
		expect(page.url()).toBe(url);
		expect(await allSources(page)).toContain(SCRATCH);
	});

	// Present is a talk in progress: a drop must not swap the deck the audience is watching.
	test('a drop while presenting is refused, and Present stays on the open deck', async ({ page }) => {
		await page.getByRole('button', { name: 'Present' }).click();
		const present = page.getByRole('dialog', { name: 'Present' });
		await expect(present).toBeVisible();
		const url = page.url();
		const before = await importsStarted(page);
		await armDropSeen(page);
		await nativeDrag(page, page.locator('body'), [files.pdf], {
			before: async () => {
				await expect(sign(page)).toBeHidden();
			},
		});
		// While presenting the shell does not accept the drag (its `dragover` is left alone), so the browser never
		// dispatches `drop` at all, and an import starts only inside `onDrop`. `Input.dispatchDragEvent` resolves
		// once the browser has handled the drop, so both counts are final here.
		expect(await page.evaluate(() => (window as unknown as { __drops?: number }).__drops ?? 0), 'a drop reached the page while presenting').toBe(0);
		expect(await importsStarted(page), 'a drop while presenting started an import').toBe(before);
		await expect(present).toBeVisible();
		expect(page.url()).toBe(url);
		expect(await activeSource(page)).toBe(SCRATCH);
		expect((await allSources(page)).filter((s) => s === DECK)).toHaveLength(0);
	});

	// The refusal above must not reach the code editor, which takes a dropped text file itself.
	test('the code editor still takes a dropped Markdown file as text', async ({ page }) => {
		const editor = page.locator('.cm-editor').first();
		test.skip(!(await editor.isVisible()), 'the code editor is not on screen at this width');
		await nativeDrag(page, editor.locator('.cm-content'), [files.md]);
		await expect.poll(() => activeSource(page)).toContain('dropped-line-7c3a');
		expect((await allSources(page)).filter((s) => s === DECK)).toHaveLength(0);
	});

	// The sign at the three widths the site ships to. Taken here, not by tools/screenshot.js,
	// because it is only on screen DURING a drag, and that tool cannot hold one. Set
	// DROP_SHOTS=<dir> to keep the shots; they land in the test's output folder otherwise.
	test('the sign fits the screen at desktop, tablet and phone widths, light and dark', async ({ page }, info) => {
		const shots = [['1440', 1440, 900, 'light'], ['820', 820, 1180, 'light'], ['390', 390, 844, 'light'], ['1440-dark', 1440, 900, 'dark']] as const;
		// THE SIGN HAS A DEAD-MAN TIMER: it hides 1000 ms after the last `dragover` (deck-drop.ts `quiet`). A real drag
		// sends `dragover` all the time; this one sends ONE and then measures and screenshots, which on a loaded runner
		// took longer than a second, and the box read came back null (1 run in 3 under four workers, measured). So the
		// page's clock is stopped while the drag is held: the timer cannot fire, which is the state a real drag keeps
		// it in (HARD RULE #32).
		await page.clock.install();
		await page.addInitScript(DRAG_WITNESS);
		await page.evaluate(DRAG_WITNESS);
		for (const [label, width, height, colorScheme] of shots) {
			await page.setViewportSize({ width, height });
			if (colorScheme === 'dark') {
				// The site's own mode switch (the key its pre-paint script reads), then a reload.
				await page.evaluate(() => localStorage.setItem('lattice-docs-mode', 'dark'));
				await page.reload();
				await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
			}
			await pauseFrames(page);
			await nativeDrag(page, page.locator('header').first(), [files.pdf], {
				drop: false,
				confirmOver: true,
				before: async () => {
					await expect(sign(page)).toBeVisible().catch(async (err) => {
						throw new Error(`${err.message}\n\n#3463 witness at ${label}:\n${await whyNoSign(page, page.locator('header').first())}`);
					});
					const box = await sign(page).boundingBox();
					expect(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `sign inside the ${label}px viewport`).toBe(true);
					const out = process.env.DROP_SHOTS ? join(process.env.DROP_SHOTS, `drop-sign-${label}.png`) : info.outputPath(`drop-sign-${label}.png`);
					await page.screenshot({ path: out });
				},
			});
			// Past the sign's 1000 ms dead-man timer in the page's own time, and the clock stays paused. It was `resume()`, and
			// a running clock is not one clock: Playwright keeps one per frame, and `pauseAt` throws if ANY frame is already past
			// its target. `pauseFrames` reads only the main frame. A frame whose document is born later (the srcdoc preview
			// re-renders after a resize) replays Playwright's log of clock calls, and a log ending in `resume` adds every real
			// millisecond since the resume. A nightly trace read 81 ms of main-frame time across 2.1 s of real time, then a
			// srcdoc document booted, and the pause named a moment already past ("Cannot fast-forward to the past",
			// 2026-11-16). A log ending paused adds no real time, so every frame sits at the time the test reads.
			await page.clock.runFor(1100);
			await expect(sign(page)).toBeHidden();
		}
		expect(await activeSource(page)).toBe(SCRATCH);
	});
});
