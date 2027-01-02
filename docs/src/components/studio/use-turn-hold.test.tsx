// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTurnHold } from './use-turn-hold';

const phone = vi.hoisted(() => ({ ios: false }));
vi.mock('./ios-like', () => ({ isIOSLike: () => phone.ios }));

function Pane({ sideways }: { sideways: boolean }) {
	const pane = React.useRef<HTMLDivElement | null>(null);
	const held = useTurnHold(sideways, pane);
	return <><div ref={pane} data-held={held}><input id="in" /><input id="in2" inputMode="search" /><button id="btn" type="button">x</button></div><input id="out" /></>;
}
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const held = () => el('in').parentElement?.dataset.held;
const moveFakeClock = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => { phone.ios = false; });
beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('holds the field that is typed in, sends its keyboard away once it is quiet, and brings it back on the turn back', () => {
	const { rerender } = render(<Pane sideways={false} />);
	el('in').focus();
	rerender(<Pane sideways />);
	expect(held()).toBe('true');
	expect(el('in').getAttribute('inputmode')).toBeNull();
	moveFakeClock(1000);
	expect(el('in').getAttribute('inputmode')).toBe('none');
	expect(document.activeElement).toBe(el('in'));
	rerender(<Pane sideways={false} />);
	expect(held()).toBe('false');
	expect(el('in').getAttribute('inputmode')).toBeNull();
});

it('gives a field back the keyboard it asked for', () => {
	const { rerender } = render(<Pane sideways={false} />);
	el('in2').focus();
	rerender(<Pane sideways />);
	moveFakeClock(1000);
	expect(el('in2').getAttribute('inputmode')).toBe('none');
	rerender(<Pane sideways={false} />);
	expect(el('in2').getAttribute('inputmode')).toBe('search');
});

it('holds nothing when nobody types in the pane, and lets go when the focus leaves it', () => {
	const { rerender } = render(<Pane sideways={false} />);
	el('out').focus();
	rerender(<Pane sideways />);
	expect(held()).toBe('false');
	rerender(<Pane sideways={false} />);
	el('btn').focus();
	rerender(<Pane sideways />);
	expect(held()).toBe('false');
	rerender(<Pane sideways={false} />);
	el('in').focus();
	rerender(<Pane sideways />);
	moveFakeClock(1000);
	act(() => el('out').focus());
	moveFakeClock(10);
	expect(held()).toBe('false');
	expect(el('in').getAttribute('inputmode')).toBeNull();
});

/** Every field that gets the focus from now on, and every focus event that code of ours would hear. */
function watchFocus() {
	const went: string[] = [];
	const heard: string[] = [];
	const focus = HTMLElement.prototype.focus;
	vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, ...a) {
		went.push(`${this.id || 'a field of its own'}, keyboard ${this.getAttribute('inputmode') ?? 'shown'}`);
		focus.apply(this, a);
	});
	for (const type of ['focus', 'blur', 'focusin', 'focusout']) document.addEventListener(type, () => heard.push(type), true);
	return { went, heard };
}

it('on iOS passes the focus by way of another field once the keyboard is switched off, and nobody hears of it', () => {
	phone.ios = true;
	const { rerender } = render(<Pane sideways={false} />);
	el('in').value = 'typed';
	el('in').focus();
	el('in').setSelectionRange(2, 2);
	const { went, heard } = watchFocus();
	rerender(<Pane sideways />);
	expect(went).toEqual([]);
	moveFakeClock(1000);
	expect(went).toEqual(['a field of its own, keyboard none', 'in, keyboard none']);
	expect(heard).toEqual([]);
	expect(document.activeElement).toBe(el('in'));
	expect(el('in').selectionStart).toBe(2);
	expect(el('in').style.visibility).toBe('');
	expect(document.querySelectorAll('input')).toHaveLength(3);
	expect(held()).toBe('true');
});

it('elsewhere the focus stays where it is', () => {
	const { rerender } = render(<Pane sideways={false} />);
	el('in').focus();
	const { went } = watchFocus();
	rerender(<Pane sideways />);
	moveFakeClock(1000);
	expect(el('in').getAttribute('inputmode')).toBe('none');
	expect(went).toEqual([]);
});

it('on iOS does not cut off a word an input method is composing', () => {
	phone.ios = true;
	const { rerender } = render(<Pane sideways={false} />);
	el('in').focus();
	el('in').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
	const { went } = watchFocus();
	rerender(<Pane sideways />);
	moveFakeClock(1000);
	expect(went).toEqual([]);
	el('in').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
	// The next word starts before it is quiet: that one is finished first too.
	moveFakeClock(200);
	el('in').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
	moveFakeClock(3000);
	expect(went).toEqual([]);
	el('in').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
	moveFakeClock(1000);
	expect(went).toHaveLength(2);
	// Upright again before the word is done, the focus stays.
	rerender(<Pane sideways={false} />);
	el('in').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
	rerender(<Pane sideways />);
	moveFakeClock(1000);
	rerender(<Pane sideways={false} />);
	el('in').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
	moveFakeClock(1000);
	expect(went).toHaveLength(2);
});
