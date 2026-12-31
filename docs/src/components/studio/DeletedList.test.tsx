import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DeletedList from './DeletedList';
import { STAGED_DELETES_EVENT } from './studio-store';
import type { TrashDeps } from './trash-list';

// The list must not move under a press: a row that leaves between press and release takes no click. Each case presses,
// lets the list change, and ends the press in one of the ways a press can end.

let staged: { id: string; name: string; at: number }[];
const deps = {
	vault: async () => ({ list: async () => [] }),
	staged: () => staged,
	settled: async () => {},
} as unknown as TrashDeps;

const names = () => screen.getAllByRole('button', { name: /^Restore/ }).map((b) => b.getAttribute('aria-label')?.replace(/^Restore “(.*)”$/, '$1'));
/** Let every read already under way finish. */
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const change = async () => {
	staged = [{ id: 'new', name: 'New', at: 2 }, ...staged];
	window.dispatchEvent(new Event(STAGED_DELETES_EVENT));
	await flush();
};
const row = () => screen.getByRole('button', { name: 'Restore “Old”' });

beforeEach(async () => {
	vi.useFakeTimers();
	staged = [{ id: 'old', name: 'Old', at: 1 }];
	render(<DeletedList deps={deps} now={() => 3} />);
	await flush();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('a change to the Deleted list', () => {
	it('shows at once when nothing is pressed', async () => {
		await change();
		expect(names()).toEqual(['New', 'Old']);
	});

	it('waits for a press, and for the click that follows the release', async () => {
		fireEvent.pointerDown(row());
		await change();
		expect(names()).toEqual(['Old']);
		fireEvent.pointerUp(row());
		await flush();
		expect(names(), "a finger's click comes after its release").toEqual(['Old']);
		fireEvent.click(screen.getByRole('list'));
		await flush();
		expect(names()).toEqual(['New', 'Old']);
	});

	it.each([
		['a scroll took it over', () => fireEvent.pointerCancel(window)],
		['a menu opened', () => fireEvent.contextMenu(row())],
		['the window was left', () => fireEvent.blur(window)],
		['its release never reached the page', () => window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }))],
	])('shows when the press ends without a click: %s', async (_, end) => {
		fireEvent.pointerDown(row());
		await change();
		expect(names()).toEqual(['Old']);
		end();
		await flush();
		expect(names()).toEqual(['New', 'Old']);
	});

	it('shows a moment after a release elsewhere, and a drag with the button down does not end the press', async () => {
		fireEvent.pointerDown(row());
		await change();
		window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1 }));
		await flush();
		expect(names()).toEqual(['Old']);
		fireEvent.pointerUp(document.body);
		await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
		expect(names()).toEqual(['New', 'Old']);
	});

	it('waits for a second press that begins before the first has gone, and for the last finger', async () => {
		// jsdom has no pointer numbers of its own.
		const send = (type: 'pointerdown' | 'pointerup', on: Element, pointerId: number) => fireEvent(on, Object.assign(new MouseEvent(type, { bubbles: true }), { pointerId }));
		const later = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
		send('pointerdown', row(), 1);
		await change();
		send('pointerup', document.body, 1);
		await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
		send('pointerdown', row(), 1);
		await later();
		expect(names(), 'the second press').toEqual(['Old']);
		send('pointerdown', row(), 2);
		send('pointerup', row(), 2);
		await later();
		expect(names(), 'one finger is still down').toEqual(['Old']);
		send('pointerup', document.body, 1);
		await later();
		expect(names()).toEqual(['New', 'Old']);
	});
});
