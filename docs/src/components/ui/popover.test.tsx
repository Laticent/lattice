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

// The moment Radix hands focus back is a tick after the panel leaves the page, and it does not know of a press whose click has
// not ended yet (e2e/menu-close-keeps-focus.spec.ts has the real presses). jsdom runs no exit animation, so the panel leaves
// at once and focus is moved inside that tick.
describe('where focus goes when a popover closes', () => {
	const setup = (keepFocus = false) => {
		pointer(true);
		vi.useFakeTimers();
		render(
			<>
				<textarea aria-label="Message" />
				<Popover>
					<PopoverTrigger>Size</PopoverTrigger>
					<PopoverContent aria-label="Size" onOpenAutoFocus={(e) => keepFocus && e.preventDefault()}><input aria-label="Width" /></PopoverContent>
				</Popover>
			</>,
		);
		const box = screen.getByLabelText('Message');
		if (keepFocus) box.focus();
		else screen.getByText('Size').focus();
		fireEvent.click(screen.getByText('Size'));
		fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).toBeNull();
		return { box, tick: () => act(() => { vi.runAllTimers(); }) };
	};
	it('back to its button after Escape or a pick', () => {
		setup().tick();
		expect(document.activeElement).toBe(screen.getByText('Size'));
	});
	it('nowhere else when a field took it meanwhile', () => {
		const { box, tick } = setup();
		box.focus();
		tick();
		expect(document.activeElement).toBe(box);
	});
	it('back to its button when focus never left the field, unless the field was pressed again', () => {
		setup(true).tick();
		expect(document.activeElement).toBe(screen.getByText('Size'));
		cleanup();
		const { box, tick } = setup(true);
		fireEvent.pointerDown(box);
		tick();
		expect(document.activeElement).toBe(box);
	});
	// Compose's code block options: the button sits inside the editor and never takes focus.
	it('back to a button inside the field that kept focus, though the button was pressed', () => {
		pointer(true);
		vi.useFakeTimers();
		render(
			<section tabIndex={-1} aria-label="Editor">
				<Popover>
					<PopoverTrigger>Options</PopoverTrigger>
					<PopoverContent aria-label="Options" onOpenAutoFocus={(e) => e.preventDefault()}>Rows</PopoverContent>
				</Popover>
			</section>,
		);
		const button = screen.getByText('Options');
		screen.getByLabelText('Editor').focus();
		fireEvent.pointerDown(button);
		fireEvent.click(button);
		fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
		act(() => { vi.runAllTimers(); });
		expect(document.activeElement).toBe(button);
	});
	it("back to its button when a dialog's box took the focus that was dropped", () => {
		const { tick } = setup();
		const box = document.body.appendChild(document.createElement('div'));
		box.setAttribute('role', 'dialog');
		box.tabIndex = -1;
		box.focus();
		tick();
		expect(document.activeElement).toBe(screen.getByText('Size'));
		box.remove();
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
