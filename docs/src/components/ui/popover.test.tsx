import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLastInput } from '@/components/ui/focus-return';
import { useKeyboardInset } from '@/components/ui/keyboard-inset';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

// The owner's iPhone check of #4519: a popover with a field raised the keyboard over itself as it opened, and a dialog in a
// page shown inside an app stood still with its buttons under the keys.
const pointer = (fine: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: fine, addEventListener() {}, removeEventListener() {} }));
afterEach(() => {
	cleanup();
	resetLastInput();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const open = () => {
	render(
		<Popover>
			<PopoverTrigger>Size</PopoverTrigger>
			<PopoverContent aria-label="Size"><input aria-label="Width" /></PopoverContent>
		</Popover>,
	);
	const button = screen.getByText('Size');
	fireEvent.pointerDown(button);
	fireEvent.click(button);
};

describe('a popover with a text field', () => {
	it('on a touch screen focuses its panel, so no keyboard rises over it', () => {
		pointer(false);
		open();
		expect(document.activeElement).toBe(screen.getByRole('dialog'));
	});
	it('with a mouse focuses the field', () => {
		pointer(true);
		open();
		expect(document.activeElement).toBe(screen.getByLabelText('Width'));
	});
});

function Typing() {
	useKeyboardInset(true);
	return <input aria-label="Name" />;
}
const kb = () => document.documentElement.style.getPropertyValue('--kb');

describe('the keyboard inside a frame', () => {
	const mount = (framed: boolean) => {
		vi.useFakeTimers();
		pointer(false);
		vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { height: 736, scale: 1, offsetTop: 0 }));
		vi.stubGlobal('innerHeight', 736);
		vi.stubGlobal('screen', { height: 852 });
		if (framed) vi.stubGlobal('parent', {});
		render(<Typing />);
	};
	const type = (on: boolean) => act(() => {
		const field = screen.getByLabelText('Name');
		if (on) field.focus();
		else field.blur();
		vi.runAllTimers();
	});
	it('is assumed while a field has focus, and gone after', () => {
		mount(true);
		expect(kb()).toBe('0px');
		type(true);
		expect(kb()).toBe('339px');
		type(false);
		expect(kb()).toBe('0px');
	});
	it('is never assumed on a page of its own, which Safari tells', () => {
		mount(false);
		type(true);
		expect(kb()).toBe('0px');
	});
});
