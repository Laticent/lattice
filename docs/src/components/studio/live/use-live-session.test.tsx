import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveShell } from './live-store';

// THE MOMENT BEFORE THE SESSION CODE IS HERE. A reloaded host's session comes back once that code has loaded, which a slow
// connection can hold up for seconds. Leaving its deck ends the session, so the Studio has to ask then too.

const load = vi.hoisted(() => {
	let arrive: () => void = () => {};
	const code = new Promise<void>((done) => {
		arrive = done;
	});
	return { code, arrive: () => arrive() };
});
const resumed = vi.fn();
vi.mock('./live-controller', async () => {
	await load.code;
	return { openController: () => ({ resume: () => resumed(sessionStorage.getItem('feybon-live-host')), dispose() {}, update() {}, drawn() {}, flushSave() {}, shouldWarnOnUnload: () => false, view: () => ({}), lobby: () => null, collab: () => null, leaveQuestion: () => null, leaveNow() {} }) };
});
const notes = vi.hoisted(() => [] as string[]);
vi.mock('@/lib/notify', () => ({ notify: (m: string) => void notes.push(m) }));

import { useLiveSession } from './use-live-session';

const on = (deckId: string) => renderHook(() => useLiveSession({ deckId, source: '# Deck' } as LiveShell));

beforeEach(() => sessionStorage.setItem('feybon-live-host', JSON.stringify({ deckId: 'mine' })));

describe('a reloaded host, before the session code is here', () => {
	it('is asked before leaving its deck, and a yes is kept for the session code, which tells the others', async () => {
		expect(on('another').result.current.leaveQuestion(), 'a deck with no session asks nothing').toBeNull();
		const { result } = on('mine');
		expect(result.current.leaveQuestion()?.verb).toBe('End session');
		act(() => result.current.leaveNow());
		expect(notes).toContain('Live session ended. The deck stays as it is.');
		expect(result.current.leaveQuestion()).toBeNull();
		await act(async () => load.arrive());
		await vi.waitFor(() => expect(resumed).toHaveBeenCalled());
		expect(resumed.mock.calls.every(([save]) => JSON.parse(save).ended), 'the session code is not told that it ended').toBe(true);
	});
});
