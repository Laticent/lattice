import { fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { matchesShortcut, useShortcut } from './use-shortcut';

// ui-kit inbox round 1, fix 8: every app needs a ⌘K / Ctrl+K listener; the round's agent wrote its own.
const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('matchesShortcut', () => {
	it('reads mod as ⌘ on Apple platforms and Ctrl elsewhere', () => {
		expect(matchesShortcut(key({ key: 'k', metaKey: true }), 'mod+k', true)).toBe(true);
		expect(matchesShortcut(key({ key: 'k', ctrlKey: true }), 'mod+k', true)).toBe(false);
		expect(matchesShortcut(key({ key: 'k', ctrlKey: true }), 'mod+k', false)).toBe(true);
		expect(matchesShortcut(key({ key: 'k', metaKey: true }), 'mod+k', false)).toBe(false);
	});

	it('needs the modifier, and no other', () => {
		expect(matchesShortcut(key({ key: 'k' }), 'mod+k', false)).toBe(false);
		expect(matchesShortcut(key({ key: 'k', ctrlKey: true, altKey: true }), 'mod+k', false)).toBe(false);
		expect(matchesShortcut(key({ key: 'K', ctrlKey: true, shiftKey: true }), 'mod+shift+k', false)).toBe(true);
	});

	it('takes a shifted symbol as typed', () => {
		expect(matchesShortcut(key({ key: '?', shiftKey: true }), '?', false)).toBe(true);
	});
});

describe('useShortcut', () => {
	it('fires a mod shortcut even in a text field, and a bare key only outside one', () => {
		const palette = vi.fn();
		const slash = vi.fn();
		renderHook(() => {
			useShortcut('mod+k', palette);
			useShortcut('/', slash);
		});
		const field = document.body.appendChild(document.createElement('input'));
		const mac = /mac|iphone|ipad/i.test(navigator.platform);
		fireEvent.keyDown(field, { key: 'k', metaKey: mac, ctrlKey: !mac });
		expect(palette).toHaveBeenCalledTimes(1);
		fireEvent.keyDown(field, { key: '/' });
		expect(slash, 'typing a slash in a field is text, not a shortcut').not.toHaveBeenCalled();
		fireEvent.keyDown(document.body, { key: '/' });
		expect(slash).toHaveBeenCalledTimes(1);
		field.remove();
	});
});
