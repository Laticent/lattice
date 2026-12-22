// Where Present stands, on the hook alone (#4277, rank 3): the rules first open, close and reopen rest on.
import { act, renderHook } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { presentedStart, usePresentPlace } from './use-present-place';

const HIDDEN = '<!-- @meta{hide} -->\n# Hidden';
const DECK = ['# One', '# Two', HIDDEN, '# Four', '# Five'];

type Props = { open: boolean; startIndex: number; landingLens?: string };

function setup(first: Props, opts: { strict?: boolean; carry?: () => boolean } = {}) {
	const detach = vi.fn();
	const carryPlay = vi.fn(opts.carry ?? (() => false));
	const view = renderHook(({ open, startIndex, landingLens = 'full' }: Props) => usePresentPlace(open, { slides: DECK, startIndex, landingLens, detach, carryPlay }), {
		initialProps: first,
		wrapper: opts.strict ? React.StrictMode : undefined,
	});
	return { ...view, detach, carryPlay };
}

describe('presentedStart', () => {
	it('counts only presented slides before the editor slide', () => {
		expect(presentedStart(DECK, 0)).toBe(0);
		expect(presentedStart(DECK, 3)).toBe(2);
	});
	it('lands a hidden editor slide on the next shown one, and past the end on the last', () => {
		expect(presentedStart(DECK, 2)).toBe(2);
		expect(presentedStart(DECK, 99)).toBe(3);
		expect(presentedStart(DECK, -4)).toBe(0);
	});
});

describe('usePresentPlace', () => {
	it('a Present that mounts open starts on the editor slide with its jump pending', () => {
		const { result } = setup({ open: true, startIndex: 4 });
		expect(result.current.idx).toBe(3);
		expect(result.current.lens).toBe('full');
		expect(result.current.enterRef.current).toBe('jump');
	});

	it('a Present that mounts closed has no jump pending, and its first open lands on the editor slide', () => {
		const { result, rerender, detach } = setup({ open: false, startIndex: 0 });
		expect(result.current.enterRef.current).toBe(null);
		rerender({ open: true, startIndex: 3 });
		expect(result.current.idx).toBe(2);
		expect(result.current.enterRef.current).toBe('jump');
		// Opening is not this person moving: it never detaches them from a presentation they follow.
		expect(detach).not.toHaveBeenCalled();
	});

	it('closing keeps the place; reopening lands on the editor slide again, page and step at rest', () => {
		const { result, rerender, detach } = setup({ open: true, startIndex: 0 });
		act(() => {
			result.current.setIdxRaw(3);
			result.current.setPageAt({ idx: 3, page: 1, slide: '# Five' });
			result.current.setStepAt({ idx: 3, slide: '# Five', step: 2 });
			result.current.setLens('board');
			result.current.lastPlaceRef.current = { clamped: 3, cur: '# Five' };
			result.current.enterRef.current = null;
		});
		rerender({ open: false, startIndex: 1 });
		expect(result.current.idx).toBe(3);
		expect(result.current.pageAt.page).toBe(1);
		expect(result.current.lens).toBe('board');
		rerender({ open: true, startIndex: 1 });
		expect(result.current.idx).toBe(1);
		expect(result.current.lens).toBe('full');
		expect(result.current.pageAt).toEqual({ idx: -1, page: 0, slide: '' });
		expect(result.current.stepAt).toEqual({ idx: -1, slide: '', step: null });
		expect(result.current.lastPlaceRef.current).toEqual({ clamped: -1, cur: '' });
		expect(result.current.enterRef.current).toBe('jump');
		expect(detach).not.toHaveBeenCalled();
	});

	it('a reopen on the slide it closed on is still a jump', () => {
		const { result, rerender } = setup({ open: true, startIndex: 1 });
		act(() => void (result.current.enterRef.current = null));
		rerender({ open: false, startIndex: 1 });
		rerender({ open: true, startIndex: 1 });
		expect(result.current.idx).toBe(1);
		expect(result.current.enterRef.current).toBe('jump');
	});

	it('under a landing view, every open starts at the top of that view, not the editor slide', () => {
		const { result, rerender } = setup({ open: true, startIndex: 4, landingLens: 'board' });
		expect(result.current.idx).toBe(0);
		expect(result.current.lens).toBe('board');
		act(() => result.current.setIdxRaw(2));
		rerender({ open: false, startIndex: 4, landingLens: 'board' });
		rerender({ open: true, startIndex: 4, landingLens: 'board' });
		expect(result.current.idx).toBe(0);
	});

	it('a jump detaches, starts the slide on its first page, drops queued moves and marks the entry a jump', () => {
		const { result, detach } = setup({ open: true, startIndex: 0 });
		act(() => {
			result.current.enterRef.current = null;
			result.current.queuedNavRef.current = ['next', 'next'];
			result.current.setPageAt({ idx: 0, page: 1, slide: '# One' });
		});
		act(() => result.current.setIdx(2));
		expect(detach).toHaveBeenCalledTimes(1);
		expect(result.current.idx).toBe(2);
		expect(result.current.pageAt).toEqual({ idx: -1, page: 0, slide: '' });
		expect(result.current.queuedNavRef.current).toEqual([]);
		expect(result.current.enterRef.current).toBe('jump');
	});

	it('a jump keeps the entry a mover already set', () => {
		const { result } = setup({ open: true, startIndex: 0 });
		act(() => void (result.current.enterRef.current = 'next'));
		act(() => result.current.setIdx(1));
		expect(result.current.enterRef.current).toBe('next');
	});

	it('a jump while the deck plays leaves the entry to carryPlay, read at move time', () => {
		let playing = false;
		const { result, carryPlay } = setup({ open: true, startIndex: 0 }, { carry: () => playing });
		act(() => void (result.current.enterRef.current = null));
		playing = true;
		act(() => result.current.setIdx(1));
		expect(carryPlay).toHaveBeenCalledTimes(1);
		expect(result.current.enterRef.current).toBe(null);
	});

	it('the jump setter keeps its identity across renders and a close and reopen', () => {
		const { result, rerender } = setup({ open: true, startIndex: 0 });
		const first = result.current.setIdx;
		rerender({ open: false, startIndex: 0 });
		rerender({ open: true, startIndex: 2 });
		expect(result.current.setIdx).toBe(first);
	});

	it('holds under StrictMode: a reopen lands once, on the editor slide', () => {
		const { result, rerender } = setup({ open: false, startIndex: 0 }, { strict: true });
		rerender({ open: true, startIndex: 4 });
		expect(result.current.idx).toBe(3);
		expect(result.current.enterRef.current).toBe('jump');
	});
});
