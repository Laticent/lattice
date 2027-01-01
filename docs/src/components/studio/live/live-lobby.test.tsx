// @vitest-environment jsdom
// What the lobby says while it waits: a newcomer waits for the host's answer, a reloaded guest waits for no one's.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LiveLobby, LONG_WAIT_MS } from './LiveLobby';
import type { LobbyView } from './live-model';

afterEach(cleanup);
const noop = () => {};
const said = (view: Partial<LobbyView>) => render(<LiveLobby view={{ stage: 'waiting', title: 'Deck', hostName: 'Ada', slides: 3, theme: null, name: 'Amina', ...view }} actions={{ setName: noop, knock: noop, cancel: noop, retry: noop }} />).container.querySelector('[aria-live]')?.textContent;

it('says the host was asked only when the host was asked', () => {
	expect(said({})).toContain('Ada has been asked to let you in.');
	cleanup();
	const back = said({ returning: true });
	expect(back).toContain('Getting you back in');
	expect(back).not.toContain('has been asked');
});

it('after a long wait says that it goes on, and keeps the way out', () => {
	vi.useFakeTimers();
	try {
		said({ returning: true });
		act(() => void vi.advanceTimersByTime(LONG_WAIT_MS));
		expect(screen.getByText('Still getting you back in…')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
	} finally {
		vi.useRealTimers();
	}
});

it('a returning guest who is not let back in can try again, and is not told that the host said no', () => {
	expect(said({ stage: 'denied', returning: true })).not.toContain("The host didn't let you in");
	expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
	cleanup();
	expect(said({ stage: 'denied' })).toContain("The host didn't let you in");
	expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
