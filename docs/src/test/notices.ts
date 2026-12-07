import { act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, vi } from 'vitest';
import { __resetNotify, type NoticeRecord } from '@/lib/notify';

/**
 * What the app said, in a unit test. Toasts are OFF in every unit test: vitest.setup.ts installs a fresh notice log
 * before each one, and lib/notify.ts appends to it instead of drawing a pill (its "Record mode" header). Read the log
 * here, and press a notice's action through `pressNotice`, the way a click on its button would.
 *
 * A file about the toast itself calls `renderNotices()` once at its top level, and its pills draw for real.
 */

type NoticeGlobal = { __latticeNotices?: NoticeRecord[] };
const g = globalThis as NoticeGlobal;

/** Every notice raised in this test, oldest first. Throws in a file that called `renderNotices()`. */
export function notices(): NoticeRecord[] {
	if (!g.__latticeNotices) throw new Error('notices: this file renders its toasts (renderNotices), so it has no log');
	return g.__latticeNotices;
}

/** The messages raised in this test, oldest first. */
export function noticeTexts(): string[] {
	return notices().map((n) => n.message);
}

/** The newest notice whose message matches `text` (a substring or a pattern), or undefined. */
export function findNotice(text: string | RegExp): NoticeRecord | undefined {
	const hit = (m: string) => (typeof text === 'string' ? m.includes(text) : text.test(m));
	return [...notices()].reverse().find((n) => hit(n.message));
}

/** Wait for a notice whose message matches `text`, and return it. */
export function waitForNotice(text: string | RegExp, opts?: { timeout?: number }): Promise<NoticeRecord> {
	return waitFor(() => {
		const n = findNotice(text);
		if (!n) throw new Error(`waitForNotice: nothing matching ${String(text)} yet. Log: ${JSON.stringify(noticeTexts())}`);
		return n;
	}, opts);
}

/** Press `label` on the newest OPEN notice matching `text`, as a click on its button would. Throws if there is none. */
export function pressNotice(text: string | RegExp, label = 'Undo'): void {
	const hit = (m: string) => (typeof text === 'string' ? m.includes(text) : text.test(m));
	const entry = [...notices()].reverse().find((n) => n.open && hit(n.message) && n.actions.includes(label));
	if (!entry) throw new Error(`pressNotice: no open notice matching ${String(text)} with "${label}". Log: ${JSON.stringify(notices().map((n) => [n.message, n.actions, n.open]))}`);
	act(() => entry.press?.());
}

/**
 * Draw this file's toasts for real, for a suite that tests the toast itself. Call once at the file's top level.
 *
 * Each test starts with no toast: Sonner's store and the kernel's slots are module-global and outlive a test's
 * unmount, and the next test's Toaster replays every toast still active in the store, which once buried a new Undo
 * past Sonner's third pill, where `pointer-events: none` refuses the click (merge-queue run 47541814002, #3843).
 */
export function renderNotices(): void {
	const start = () => {
		delete g.__latticeNotices;
		toast.dismiss();
		__resetNotify();
	};
	beforeEach(start);
	// End every drawn toast AND wait out its exit before the file's DOM goes. Sonner deletes a closed toast 200 ms after
	// it closes (`TIME_BEFORE_UNMOUNT`), on a timer its unmount does not clear (`removeToast`, sonner dist/index.mjs:1011).
	// One that fires after jsdom's teardown throws `ReferenceError: window is not defined` as an unhandled error, which
	// fails the whole run with every test green: merge-queue run 47887743785 ejected #3959 that way, from the dismiss
	// vitest.setup.ts used to run after every test. So the dismiss here waits until no toast is left on the page; a
	// fake clock is stepped past the exit instead. notices.teardown.test.tsx holds it.
	afterEach(async () => {
		toast.dismiss();
		if (vi.isFakeTimers()) await act(() => vi.advanceTimersByTimeAsync(400));
		else
			await waitFor(() => {
				if (document.querySelector('[data-sonner-toast]')) throw new Error('a drawn toast is still leaving');
			});
	});
}
