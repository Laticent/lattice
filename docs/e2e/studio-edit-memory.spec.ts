import type { Page } from '@playwright/test';
import { appendToEditor, expect, gotoStudio, openCoach, test, typeDeck } from './studio-fixture';

// An edit must not keep what the Studio held before it. Three causes did, up to 0.6 MB for each edit on a large deck and
// never released (#4609):
//   1. two `useCallback`s in StudioShell.tsx that changed at different moments (the text on a keystroke, the findings when
//      lint landed) each kept the render that held the other's last version, so every past render stayed;
//   2. every lint pass an edit overtook waited on one shared promise that never settles (Editor.tsx `neverLint`), holding
//      the editor state it had linted;
//   3. the same chain as 1 in StudioMap.tsx, between the callbacks that follow the text and those that follow the pictures.
//
// This counts OBJECTS, not megabytes: each render of the shell holds the deck's text as it was then, so the number of whole
// decks in the heap after a forced collection is the number of past texts something still holds. A whole deck has the first
// slide AND a middle one. The renderer keeps its last 24 slides by design (single-slide-render.ts `SLICE_CACHE_MAX`), each
// cut free of its deck, and those do not count.
//
// Two leaks this cannot see: single letters are too short to show one in undo steps (lib/filo/patch.test.ts), and the
// fixture keeps decks in localStorage, so the vault does not run (lib/vault/deck-doc.test.ts).
const FIRST = 'EDIT-MEMORY-FIRST-SLIDE';
const MIDDLE = 'EDIT-MEMORY-MIDDLE-SLIDE';
// Under 1,024 characters, all a heap snapshot keeps of a string.
const deck = `---\nmarp: true\n---\n\n## ${FIRST}\n\n- One\n\n---\n\n## ${MIDDLE}\n\n- Two\n\n---\n\n## The last slide\n\n- Three\n`;
const EDITS = 24;
// Half of the smallest leak there is, one more deck for every edit. The count itself moves by up to 5: the last six documents
// (slide-boundaries.mjs `MEMO_MAX`) and the work in flight sometimes hold a second copy of the same text.
const LIMIT = EDITS / 2;

/** How many strings in the page's heap hold the whole deck, after a full collection (a heap snapshot collects first). */
async function deckCopies(page: Page): Promise<number> {
	const cdp = await page.context().newCDPSession(page);
	const chunks: string[] = [];
	cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk));
	await cdp.send('HeapProfiler.collectGarbage');
	await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
	await cdp.detach();
	const heap = JSON.parse(chunks.join('')) as { snapshot: { meta: { node_fields: string[] } }; nodes: number[]; strings: string[] };
	const width = heap.snapshot.meta.node_fields.length;
	const name = heap.snapshot.meta.node_fields.indexOf('name');
	const isDeck = heap.strings.map((s) => s.includes(FIRST) && s.includes(MIDDLE));
	let n = 0;
	for (let i = name; i < heap.nodes.length; i += width) if (isDeck[heap.nodes[i]]) n++;
	return n;
}

/** `edit` run `EDITS` times to fill the bounded caches, then `EDITS` times more: how many decks that second half left behind. */
async function decksKept(page: Page, edit: () => Promise<void>, atRest: () => Promise<void> = async () => {}): Promise<number> {
	for (let i = 0; i < EDITS; i++) await edit();
	await atRest();
	const before = await deckCopies(page);
	// Something current always holds the text, so 0 means the count looked for the wrong thing.
	expect(before).toBeGreaterThan(0);
	for (let i = 0; i < EDITS; i++) await edit();
	await atRest();
	return (await deckCopies(page)) - before;
}

// Two heap snapshots and 48 waits for lint: over the default 60 s on a busy machine.
test.describe.configure({ timeout: 240_000 });

for (const surface of ['Markdown source', 'Compose', 'Slide map open'] as const) {
	test(`${surface}: past renders are released while editing`, async ({ page }) => {
		// The map takes its pictures once typing stops, and each one waiting holds the deck it is of: count when all are in.
		const pictured = async () => {
			if (surface === 'Slide map open') await expect(page.locator('[data-map-rail] button[data-shows="poster"]')).toHaveCount(3, { timeout: 30_000 });
		};
		await gotoStudio(page);
		await typeDeck(page, deck);
		if (surface === 'Slide map open') {
			await page.getByRole('button', { name: 'Slide map' }).click();
			await expect(page.locator('[data-map-rail]')).toBeVisible();
			// Typing that starts before a tile's picture is taken drops it until that slide is drawn again, so start from all three.
			await pictured();
		}
		await openCoach(page);
		const root = page.locator('[data-studio-root]');
		await expect(root).toHaveAttribute('data-assessed-chars', String(deck.length));
		if (surface === 'Compose') {
			await page.getByRole('button', { name: 'Compose — rich editor' }).first().click();
			await page.locator('.ProseMirror p, .ProseMirror li').last().click();
		} else await appendToEditor(page, 'y');
		// One edit: a letter, then the wait for lint to answer for that text, so the two moments never fall in one render.
		const edit = async () => {
			const before = await root.getAttribute('data-assessed-chars');
			await page.keyboard.type('x');
			await expect(root).not.toHaveAttribute('data-assessed-chars', before ?? '');
		};
		const kept = await decksKept(page, edit, pictured);
		expect(kept, `${kept} more decks are held after ${EDITS} more edits`).toBeLessThan(LIMIT);
	});
}

test('Markdown source: a lint pass an edit overtakes is released', async ({ page }) => {
	// Hold each of the editor's lint passes at the worker's door, so an edit can land while it is under way.
	await page.addInitScript(() => {
		const w = window as unknown as { __heldLint?: () => void };
		const post = Worker.prototype.postMessage;
		Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
			if ((args[0] as { op?: string } | null)?.op !== 'lint') return post.apply(this, args);
			w.__heldLint = () => {
				w.__heldLint = undefined;
				post.apply(this, args);
			};
		} as Worker['postMessage'];
	});
	await gotoStudio(page);
	await typeDeck(page, deck);
	await appendToEditor(page, 'y');
	const kept = await decksKept(page, async () => {
		await page.waitForFunction(() => !!(window as unknown as { __heldLint?: () => void }).__heldLint);
		await page.keyboard.type('x');
		await page.evaluate(() => (window as unknown as { __heldLint?: () => void }).__heldLint?.());
	});
	expect(kept, `${kept} more decks are held after ${EDITS} more overtaken passes`).toBeLessThan(LIMIT);
});
