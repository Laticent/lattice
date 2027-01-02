// The open deck's local save, on the hook alone (#4278): the ordering rules the shell's storage fixes rest on.
import { act, renderHook } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDeckIndex } from '@/lib/deck-outline';

const store = vi.hoisted(() => ({
	saveSource: vi.fn((_id: string, _src: string, _opts?: { fromShell?: boolean; pages?: number }) => true),
	saveSourceSum: vi.fn(),
	syncDerivedTitle: vi.fn(),
	saveActiveDeck: vi.fn(),
	loadTabDeck: vi.fn(() => null),
	settle: { resolve: () => {} },
	deckVaultSettled: vi.fn(),
	factsSaved: vi.fn(),
}));
vi.mock('./deck-facts-store', () => ({ factsSaved: store.factsSaved }));
vi.mock('./studio-store', async (importOriginal) => ({
	...(await importOriginal<typeof import('./studio-store')>()),
	saveSource: store.saveSource,
	saveSourceSum: store.saveSourceSum,
	syncDerivedTitle: store.syncDerivedTitle,
	saveActiveDeck: store.saveActiveDeck,
	loadTabDeck: store.loadTabDeck,
	deckVaultSettled: store.deckVaultSettled,
}));

import { FLUSH_EVENT } from './studio-store';
import { useLocalSave } from './use-local-save';

type Props = { deckId: string; source: string; awaitingText?: boolean };

function setup(first: Props, opts: { strict?: boolean; stopped?: boolean; live?: { on: boolean }; practice?: { real: string }; outlined?: string } = {}) {
	const sourceRef = { current: first.source };
	const sourceOwnerRef = { current: first.deckId };
	const deckIdRef = { current: first.deckId };
	const inputs = {
		sourceRef,
		deckIdRef,
		sourceOwnerRef,
		practiceRef: { current: opts.practice ?? null },
		liveShared: () => !!opts.live?.on,
		caretColumnNowRef: { current: () => null },
		hub: { get: () => ({ line: '' }), outline: () => (opts.outlined === undefined ? null : buildDeckIndex(opts.outlined)) } as never,
		writesStopped: () => !!opts.stopped,
	};
	const view = renderHook(({ deckId, source, awaitingText }: Props) => useLocalSave(deckId, source, { ...inputs, awaitingText }), {
		initialProps: first,
		wrapper: opts.strict ? React.StrictMode : undefined,
	});
	// The shell moves `sourceRef` with every keystroke before the render that carries it.
	const type = (source: string) => {
		sourceRef.current = source;
		view.rerender({ deckId: deckIdRef.current, source });
	};
	return { ...view, type, sourceRef, sourceOwnerRef };
}

const saved = () => store.saveSource.mock.calls.map(([id, src]) => `${id}:${src}`);
const pagesSaved = () => store.saveSource.mock.calls.map(([id, src, o]) => `${id}:${src}:${o?.pages}`);

beforeEach(() => {
	vi.useFakeTimers();
	for (const fn of [store.saveSource, store.saveSourceSum, store.syncDerivedTitle, store.saveActiveDeck, store.factsSaved]) fn.mockClear();
	store.saveSource.mockImplementation(() => true);
	store.deckVaultSettled.mockImplementation(() => new Promise<void>((resolve) => { store.settle.resolve = resolve; }));
});
afterEach(() => vi.useRealTimers());

describe('useLocalSave', () => {
	it('saves an edit once, 400 ms after the last keystroke', () => {
		const { type } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => void vi.advanceTimersByTime(399));
		expect(saved()).toEqual([]);
		act(() => void vi.advanceTimersByTime(1));
		expect(saved()).toEqual(['d1:# AB']);
	});

	it('saves words typed a moment before the Studio goes down, and nothing for a deck nobody edited', () => {
		const edited = setup({ deckId: 'd1', source: '# A' }, { strict: true });
		edited.type('# AB');
		edited.unmount();
		expect(saved()).toEqual(['d1:# AB']);
		setup({ deckId: 'd2', source: '# B' }, { strict: true }).unmount();
		expect(saved()).toEqual(['d1:# AB']);
	});

	it('going down in the render that would show another deck writes nothing to that deck', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const sourceRef = { current: '# A' };
		const sourceOwnerRef = { current: 'd1' };
		const inputs = { sourceRef, sourceOwnerRef, deckIdRef: { current: 'd1' }, practiceRef: { current: null }, liveShared: () => false, caretColumnNowRef: { current: () => null }, hub: { get: () => ({ line: '' }), outline: () => null } as never, writesStopped: () => false };
		const view = renderHook(
			({ id, text, breaks }: { id: string; text: string; breaks?: boolean }) => {
				useLocalSave(id, text, { ...inputs, awaitingText: false });
				if (breaks) throw new Error('the next deck does not draw');
			},
			{ initialProps: { id: 'd1', text: '# A' } as { id: string; text: string; breaks?: boolean } },
		);
		sourceRef.current = '# AB';
		view.rerender({ id: 'd1', text: '# AB' });
		sourceRef.current = '# B';
		sourceOwnerRef.current = 'd2';
		expect(() => view.rerender({ id: 'd2', text: '# B', breaks: true })).toThrow('does not draw');
		expect(saved().filter((s) => s.startsWith('d2'))).toEqual([]);
	});

	it('writes nothing for a deck nobody edited: not on flush, not after the debounce', () => {
		const { result } = setup({ deckId: 'd1', source: '# A' });
		act(() => result.current.flushActiveDeck());
		act(() => void vi.advanceTimersByTime(1000));
		expect(saved()).toEqual([]);
	});

	it('writes nothing when a deck that waited for its text gets it: that text is what it opened with (#4725)', () => {
		const { rerender, result, sourceRef } = setup({ deckId: 'd1', source: '', awaitingText: true });
		act(() => result.current.flushActiveDeck());
		sourceRef.current = '# A';
		rerender({ deckId: 'd1', source: '# A', awaitingText: false });
		act(() => void vi.advanceTimersByTime(1000));
		act(() => result.current.flushActiveDeck());
		expect(saved()).toEqual([]);
		sourceRef.current = '# AB';
		rerender({ deckId: 'd1', source: '# AB', awaitingText: false });
		act(() => void vi.advanceTimersByTime(1000));
		expect(saved()).toEqual(['d1:# AB']);
	});

	it('writes nothing for an unedited deck under StrictMode replay', () => {
		const { rerender, result } = setup({ deckId: 'd1', source: '# A' }, { strict: true });
		rerender({ deckId: 'd1', source: '# A' });
		act(() => void vi.advanceTimersByTime(1000));
		act(() => result.current.flushActiveDeck());
		expect(saved()).toEqual([]);
	});

	it('an older pending timer never lands after a newer flush', () => {
		const { type, result, sourceRef } = setup({ deckId: 'd1', source: '# A' });
		type('# AB'); // arms the timer with "# AB"
		sourceRef.current = '# ABC'; // a keystroke the render has not carried yet
		act(() => result.current.flushActiveDeck());
		act(() => void vi.advanceTimersByTime(1000));
		expect(saved()).toEqual(['d1:# ABC']);
	});

	it('a flush while the editor holds another deck writes nothing under the old id', () => {
		const { type, result, sourceRef, sourceOwnerRef } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => void vi.advanceTimersByTime(400));
		store.saveSource.mockClear();
		// A switch wrote the next deck's text, and the render that commits it has not run.
		sourceOwnerRef.current = 'd2';
		sourceRef.current = '# Deck two';
		act(() => result.current.flushActiveDeck());
		expect(saved()).toEqual([]);
	});

	it('a refused save leaves the history sidecar and the title mirror as they were', () => {
		store.saveSource.mockImplementation(() => false);
		const { type } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => void vi.advanceTimersByTime(400));
		expect(saved()).toEqual(['d1:# AB']);
		expect(store.saveSourceSum).not.toHaveBeenCalled();
		expect(store.syncDerivedTitle).not.toHaveBeenCalled();
	});

	it('saves nothing while writes are stopped (a clear or a restore is under way)', () => {
		const { type, result } = setup({ deckId: 'd1', source: '# A' }, { stopped: true });
		type('# AB');
		act(() => void vi.advanceTimersByTime(400));
		act(() => result.current.flushActiveDeck());
		expect(saved()).toEqual([]);
	});

	it.each([
		['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
		['a hide', () => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
			document.dispatchEvent(new Event('visibilitychange'));
			Reflect.deleteProperty(document, 'visibilityState');
		}],
		['the backup flush', () => window.dispatchEvent(new Event(FLUSH_EVENT))],
	])('%s writes the last keystrokes before the debounce fires', (_name, leave) => {
		const { type } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => leave());
		expect(saved()).toEqual(['d1:# AB']);
		act(() => void vi.advanceTimersByTime(1000));
		expect(saved()).toEqual(['d1:# AB']);
	});

	it('the reload flush saves now and resolves only once the vault has settled', async () => {
		const { type, result } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		let done = false;
		let flushed: Promise<void> = Promise.resolve();
		act(() => {
			flushed = result.current.flushForReload().then(() => { done = true; });
		});
		expect(saved()).toEqual(['d1:# AB']);
		await act(async () => { await Promise.resolve(); });
		expect(done).toBe(false);
		await act(async () => { store.settle.resolve(); await flushed; });
		expect(done).toBe(true);
	});

	it('cancelAutosave drops the pending save', () => {
		const { type, result } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => result.current.cancelAutosave());
		act(() => void vi.advanceTimersByTime(1000));
		expect(saved()).toEqual([]);
	});
	it('a live session writes the text but no history sidecar, read at write time', () => {
		const live = { on: false };
		const { type } = setup({ deckId: 'd1', source: '# A' }, { live });
		live.on = true; // the session starts after mount: the getter is read when the save runs
		type('# AB');
		act(() => void vi.advanceTimersByTime(400));
		expect(saved()).toEqual(['d1:# AB']);
		expect(store.saveSourceSum).toHaveBeenCalledWith('d1', null);
	});

	it('outside a live session the open deck gets its history sidecar', () => {
		const { type } = setup({ deckId: 'd1', source: '# A' });
		type('# AB');
		act(() => void vi.advanceTimersByTime(400));
		expect(store.saveSourceSum).toHaveBeenCalledWith('d1', expect.any(Number));
	});

	// The hub outlines THREE (three pages). Three saves: THREE itself; a pending keystroke the hub has not outlined; another
	// deck with the same text. Only the first is of exactly the text the hub outlines, as the open deck's.
	const THREE = '# A\n\n---\n\n# B\n\n---\n\n# C';
	function saveThreeWays() {
		const saves = setup({ deckId: 'd1', source: '# A' }, { outlined: THREE });
		saves.type(THREE);
		act(() => void vi.advanceTimersByTime(400));
		saves.type(`${THREE}!`);
		act(() => saves.result.current.flushActiveDeck());
		act(() => void saves.result.current.saveSourceGuarded('d2', THREE));
		return saves;
	}

	it('the open deck\'s save carries the page count of exactly the text the hub outlines', () => {
		saveThreeWays();
		expect(pagesSaved()).toEqual([`d1:${THREE}:3`, `d1:${THREE}!:undefined`, `d2:${THREE}:undefined`]);
	});

	it('hands the deck facts store the save of exactly the text the hub outlines, and nothing else', async () => {
		// The same rule as the page count: the lazy store (deck-facts-store.ts) hears the open deck's save with the index of
		// the very text saved; a pending keystroke, another deck and a refused write hand it nothing.
		const { type, result } = saveThreeWays();
		store.saveSource.mockImplementation(() => false);
		type(THREE);
		act(() => result.current.flushActiveDeck());
		await vi.dynamicImportSettled();
		expect(store.factsSaved.mock.calls.map(([id, ix]) => `${id}:${(ix as { source: string }).source}`)).toEqual([`d1:${THREE}`]);
	});

	it('a practice deck\'s save carries no count: the text written is the shared one, not the text the hub outlines', () => {
		const { type } = setup({ deckId: 'd1', source: '# Practice' }, { practice: { real: '# Shared' }, outlined: '# Practice!' });
		type('# Practice!');
		act(() => void vi.advanceTimersByTime(400));
		expect(pagesSaved()).toEqual(['d1:# Shared:undefined']);
	});

	it('a practice deck is never saved: the shared text is written instead', () => {
		const { type } = setup({ deckId: 'd1', source: '# Shared' }, { practice: { real: '# Shared' } });
		type('# Practice edit');
		act(() => void vi.advanceTimersByTime(400));
		expect(saved()).toEqual(['d1:# Shared']);
	});
});
