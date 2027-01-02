// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTurnHold } from './use-turn-hold';

function Pane({ sideways }: { sideways: boolean }) {
	const pane = React.useRef<HTMLDivElement | null>(null);
	const held = useTurnHold(sideways, pane);
	return <><div ref={pane} data-held={held}><input id="in" /><input id="in2" inputMode="search" /><button id="btn" type="button">x</button></div><input id="out" /></>;
}
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const held = () => el('in').parentElement?.dataset.held;
const moveFakeClock = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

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
