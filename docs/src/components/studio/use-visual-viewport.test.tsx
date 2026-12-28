import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVisualViewport } from './use-visual-viewport';

// A variable on <html> is inherited, so every write restyles the whole Studio. With no keyboard up there is nothing to say,
// and opening Compose used to write `0px` anyway: one of the full restyles behind its freeze on a long deck.
const VAR = '--cs-kb-inset';

describe('useVisualViewport', () => {
	let vv: EventTarget & { height: number; offsetTop: number };
	let writes: ReturnType<typeof vi.spyOn>[];
	const root = document.documentElement;
	const keyboard = (covered: number) => {
		vv.height = window.innerHeight - covered;
		act(() => {
			vv.dispatchEvent(new Event('resize'));
			vi.runAllTimers();
		});
	};
	const written = () => writes.reduce((n, w) => n + w.mock.calls.filter((args: unknown[]) => args[0] === VAR).length, 0);

	beforeEach(() => {
		vi.useFakeTimers();
		vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
		vi.stubGlobal('visualViewport', vv);
		writes = [vi.spyOn(root.style, 'setProperty'), vi.spyOn(root.style, 'removeProperty')];
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		root.removeAttribute('style');
	});

	it('writes nothing on <html> while no keyboard is up: on opening, on a resize, on closing', () => {
		const { result, unmount } = renderHook(() => useVisualViewport(true));
		keyboard(0);
		expect(result.current.inset).toBe(0);
		unmount();
		expect(written()).toBe(0);
	});

	it('publishes the keyboard once per height, and takes it back when the keyboard goes', () => {
		const { result } = renderHook(() => useVisualViewport(true));
		keyboard(300);
		expect(root.style.getPropertyValue(VAR)).toBe('300px');
		expect(result.current.inset).toBe(300);
		keyboard(300);
		expect(written()).toBe(1);
		keyboard(0);
		expect(root.style.getPropertyValue(VAR)).toBe('');
		expect(result.current.inset).toBe(0);
	});

	it('leaves no inset behind when it stops with the keyboard up', () => {
		const { unmount } = renderHook(() => useVisualViewport(true));
		keyboard(300);
		unmount();
		expect(root.style.getPropertyValue(VAR)).toBe('');
	});
});
