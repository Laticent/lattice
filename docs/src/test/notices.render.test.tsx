import { cleanup, render } from '@testing-library/react';
import { act } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { __resetNotify, notify, notifyAction, notifySticky } from '@/lib/notify';
import { renderNotices } from './notices';

// A file that draws its toasts (`renderNotices`) starts each test with none. This drives one test boundary by hand: the
// page a test leaves, the cleanup between, and the next test's Toaster, against the real Sonner and the real kernel.
// The leftovers are the ones studio.controls left in merge-queue run 47541814002: a live Undo, newer pills of the
// other kinds, and a pill whose 200 ms exit never finished before its Toaster unmounted.

const FAKE: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] };
async function tick(ms = 0): Promise<void> {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

renderNotices();
// The hook renderNotices registers, run by hand at the boundary this file builds.
const startClean = () => {
	toast.dismiss();
	__resetNotify();
};
beforeEach(() => {
	vi.useFakeTimers(FAKE);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it('the next test’s Undo is on top and clickable, whatever the last test left raised', async () => {
	// The test before: an Undo still live, then three newer pills, all unmounted before their dwell ran out.
	render(<Toaster />);
	act(() => {
		notifyAction('Pagination on', { label: 'Undo', onClick: () => {} });
		notify('Version restored.');
		notifySticky('This page is out of date.', { label: 'Reload', onClick: () => {} });
		// What the kernel does not raise: a pill that auto-closed in the last 200 ms, still active in Sonner's store.
		toast('A closing pill', { id: 'closing' });
	});
	await tick(50);
	cleanup();
	startClean();

	// The next test.
	render(<Toaster />);
	act(() => {
		notifyAction('Pagination off', { label: 'Undo', onClick: () => {} });
	});
	await tick(50);
	const pill = [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')].find((p) => p.textContent?.includes('Pagination off'));
	expect(pill).toBeDefined();
	// Sonner hides a toast past its third (`data-visible=false`) with `pointer-events: none`: an Undo nobody can click.
	expect(pill?.dataset.visible).toBe('true');
	expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
});

it('renderNotices ends what a test left raised, before the next test starts', async () => {
	render(<Toaster />);
	act(() => {
		notifyAction('Pagination on', { label: 'Undo', onClick: () => {} });
		notify('Version restored.');
	});
	await tick(50);
	expect(toast.getToasts()).toHaveLength(2);
	// Runs after every afterEach, renderNotices' included: by then nothing may be left for the next Toaster to replay.
	onTestFinished(() => {
		expect(toast.getToasts()).toHaveLength(0);
	});
});
