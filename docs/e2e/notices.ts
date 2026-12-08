import { expect, type Page } from '@playwright/test';

/**
 * What the app said, in an e2e test. Toasts are OFF in every spec: the config's storage pin (e2e/storage-pin.ts) sets
 * `lattice-notices: record`, and lib/notify.ts then appends each notice to `window.__latticeNotices` instead of drawing
 * a pill (its "Record mode" header). Nothing floats over the next control, so no spec dismisses, waits out or steps
 * around a toast. Read the log here; press a notice's action ("Undo") through `pressNotice`.
 *
 * A spec about the toast itself opts back in at its top: `test.use({ storageState: RENDER_NOTICES })`.
 *
 * The log belongs to the page's document: a reload or a navigation starts a new one.
 */

/** One notice, as lib/notify.ts `NoticeRecord` keeps it. */
export type Notice = {
	id: string;
	kind: 'status' | 'action' | 'sticky';
	message: string;
	description?: string;
	actions: string[];
	time: number;
	open: boolean;
};

type Text = string | RegExp;
const matches = (text: Text, m: string) => (typeof text === 'string' ? m.includes(text) : text.test(m));

/** Every notice this page raised, oldest first. Throws when the page has no log (toasts render, or notify never loaded). */
export async function notices(page: Page): Promise<Notice[]> {
	const log = await page.evaluate(() => (window as unknown as { __latticeNotices?: unknown }).__latticeNotices ?? null);
	if (!Array.isArray(log)) throw new Error('notices: this page has no notice log (it renders its toasts, or lib/notify.ts never loaded)');
	return log as Notice[];
}

/** The messages this page raised, oldest first, a notice's description after its message. Poll it: `expect.poll(() => noticeTexts(page))`. */
export async function noticeTexts(page: Page): Promise<string[]> {
	return (await notices(page)).map((n) => (n.description ? `${n.message}\n${n.description}` : n.message));
}

/** Wait for a notice whose message (or description) matches `text`, and return the newest such. */
export async function expectNotice(page: Page, text: Text, { timeout }: { timeout?: number } = {}): Promise<Notice> {
	let hit: Notice | undefined;
	await expect
		.poll(
			async () => {
				// Right after a load the log may not exist yet: notify.ts creates it when its chunk runs.
				const log = await page.evaluate(() => (window as unknown as { __latticeNotices?: Notice[] }).__latticeNotices ?? null);
				if (!log) return 'no notice log on this page yet';
				hit = log.findLast((n) => matches(text, n.message) || (n.description != null && matches(text, n.description)));
				return hit ? true : log.map((n) => n.message);
			},
			{ message: `a notice matching ${String(text)}`, timeout },
		)
		.toBe(true);
	return hit as Notice;
}

/** How many notices so far match `text`, in message or description. The log keeps every raise, a rewrite included. */
export async function countNotices(page: Page, text: Text): Promise<number> {
	return (await noticeTexts(page)).filter((m) => matches(text, m)).length;
}

/**
 * Run `act` and wait until the page has raised one MORE notice matching `text` than it had before. Use it where an
 * earlier step already raised the same words (a second import, a second save): `expectNotice` would find the old one.
 */
export async function raisesNotice(page: Page, text: Text, act: () => Promise<unknown>, { timeout }: { timeout?: number } = {}): Promise<void> {
	const before = await countNotices(page, text);
	await act();
	await expect.poll(() => countNotices(page, text), { message: `a new notice matching ${String(text)}`, timeout }).toBe(before + 1);
}

/** True when no notice so far matches `text`. Read it after the step that could have raised one has finished. */
export async function noNotice(page: Page, text: Text): Promise<boolean> {
	return !(await noticeTexts(page)).some((m) => matches(text, m));
}

/**
 * Press `label` on the newest OPEN notice matching `text`, as a click on its button would. Waits for that notice first;
 * fails if the notice it finds has closed (replaced, dismissed or already pressed), because a gone pill has no button.
 */
export async function pressNotice(page: Page, text: Text, label = 'Undo', { timeout }: { timeout?: number } = {}): Promise<void> {
	await expectNotice(page, text, { timeout });
	await page.evaluate(
		({ source, flags, label }) => {
			const w = window as unknown as { __latticeNotices: (Notice & { press?: (label: string) => void })[] };
			const re = new RegExp(source, flags);
			const entry = w.__latticeNotices.findLast((n) => re.test(n.message) || (n.description != null && re.test(n.description)));
			if (!entry) throw new Error(`pressNotice: no notice matching ${re}`);
			if (!entry.open) throw new Error(`pressNotice: "${entry.message}" is no longer on screen, so "${label}" cannot be pressed`);
			if (!entry.actions.includes(label)) throw new Error(`pressNotice: "${entry.message}" has no "${label}" (it has: ${entry.actions.join(', ') || 'none'})`);
			entry.press?.(label);
		},
		{ ...asPattern(text), label },
	);
}

function asPattern(text: Text): { source: string; flags: string } {
	if (typeof text !== 'string') return { source: text.source, flags: text.flags };
	return { source: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags: '' };
}

const KEPT = 'e2e-kept-notices';

/**
 * Keep this tab's notices across reloads, for a step that raises a notice and then reloads the page (a Workspace
 * restore says "restored" and reloads 1.1 s later, which starts a new log). Call before the first load. Every notice
 * is copied into sessionStorage as it is raised; read them with `keptNotices`, start over with `forgetKeptNotices`.
 */
export async function keepNotices(page: Page): Promise<void> {
	await page.addInitScript((key) => {
		// lib/notify.ts appends to an existing `__latticeNotices` array, so this one sees every raise.
		const log: { message: string; description?: string }[] = [];
		log.push = (...items) => {
			try {
				const all = JSON.parse(sessionStorage.getItem(key) || '[]') as string[];
				for (const n of items) all.push(n.description ? `${n.message}\n${n.description}` : n.message);
				sessionStorage.setItem(key, JSON.stringify(all));
			} catch {
				// about:blank has no sessionStorage, and notify never runs there.
			}
			return Array.prototype.push.apply(log, items);
		};
		(window as unknown as { __latticeNotices: unknown[] }).__latticeNotices = log;
	}, KEPT);
}

/** Every notice kept since `keepNotices` (or the last `forgetKeptNotices`), across reloads, as `noticeTexts` words them. */
export function keptNotices(page: Page): Promise<string[]> {
	return page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || '[]') as string[], KEPT);
}

/** Start the kept notices over. */
export async function forgetKeptNotices(page: Page): Promise<void> {
	await page.evaluate((key) => sessionStorage.removeItem(key), KEPT);
}
