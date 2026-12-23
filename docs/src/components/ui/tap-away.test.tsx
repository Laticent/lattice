import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { withClaimedFocus } from './tap-away';

// The tap-away layer (tap-away.tsx): a modal list draws it while open, and a pointerdown on it
// closes the list. WebKit delivers no event at all for a tap outside a modal Radix list (the
// body is `pointer-events: none`), so without this layer iOS left the list open and a second
// trigger opened a second list over it. jsdom cannot reproduce WebKit's hit-testing; what this
// pins is the WIRING — every select and every modal menu draws the layer, and it closes them.
const layer = () => document.querySelector('[data-slot="tap-away"]');

function TestSelect({ onOpenChange }: { onOpenChange?: (o: boolean) => void }) {
	return (
		<Select defaultOpen onOpenChange={onOpenChange}>
			<SelectTrigger aria-label="Pick">
				<SelectValue placeholder="Pick" />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="a">A</SelectItem>
			</SelectContent>
		</Select>
	);
}

describe('TapAway', () => {
	it('is drawn under an open select, and a tap on it closes the select', () => {
		const onOpenChange = vi.fn();
		render(<TestSelect onOpenChange={onOpenChange} />);
		expect(screen.getByRole('listbox')).toBeTruthy();
		expect(layer()).toBeTruthy();
		act(() => {
			fireEvent.pointerDown(layer() as Element);
		});
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(screen.queryByRole('listbox')).toBeNull();
		expect(layer()).toBeNull();
	});

	it('swallows the click the closing tap produces, so the tap never reaches the page beneath', () => {
		const beneath = vi.fn();
		render(
			<>
				<button type="button" onClick={beneath}>
					Beneath
				</button>
				<TestSelect />
			</>,
		);
		act(() => {
			fireEvent.pointerDown(layer() as Element);
		});
		fireEvent.click(screen.getByText('Beneath'));
		expect(beneath).not.toHaveBeenCalled();
		// Only that one click: the next one goes through.
		fireEvent.click(screen.getByText('Beneath'));
		expect(beneath).toHaveBeenCalledTimes(1);
	});

	it('tells the owner once when a tap closes the list, even with Radix\'s own outside handler armed', async () => {
		// Radix arms its document pointerdown listener a tick after opening, and it sees the same
		// press as outside: without the guard the owner heard `false` twice, and a toggling owner
		// reopened the list.
		const calls: boolean[] = [];
		function Toggling() {
			const [open, setOpen] = useState(true);
			return (
				<Select
					open={open}
					onOpenChange={(o) => {
						calls.push(o);
						setOpen((p) => !p);
					}}
				>
					<SelectTrigger aria-label="Pick">
						<SelectValue placeholder="Pick" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="a">A</SelectItem>
					</SelectContent>
				</Select>
			);
		}
		// Fake timers, so "a tick after opening" is a step the test takes, not a stretch it sleeps through.
		vi.useFakeTimers();
		try {
			render(<Toggling />);
			act(() => vi.runOnlyPendingTimers()); // Radix's outside listener is armed now
			act(() => {
				fireEvent.pointerDown(layer() as Element);
			});
			expect(calls).toEqual([false]);
			expect(screen.queryByRole('listbox')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it('stands the click guard down when the gesture ends without a click, so the next tap gets through', () => {
		const beneath = vi.fn();
		render(
			<>
				<button type="button" onClick={beneath}>
					Beneath
				</button>
				<TestSelect />
			</>,
		);
		// A swipe: the press closes the list, the browser cancels it, and no click follows.
		act(() => {
			fireEvent.pointerDown(layer() as Element);
		});
		fireEvent(document, new Event('pointercancel', { bubbles: true }));
		fireEvent.click(screen.getByText('Beneath'));
		expect(beneath).toHaveBeenCalledTimes(1);
		// The same holds when the next press starts before any click arrives.
		render(<TestSelect />);
		act(() => {
			fireEvent.pointerDown(layer() as Element);
		});
		fireEvent.pointerDown(screen.getByText('Beneath'));
		fireEvent.click(screen.getByText('Beneath'));
		expect(beneath).toHaveBeenCalledTimes(2);
	});

	it('is drawn under a modal menu, and not under a non-modal one (which never locks the page)', () => {
		const { unmount } = render(
			<DropdownMenu defaultOpen>
				<DropdownMenuTrigger>Menu</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>One</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
		expect(layer()).toBeTruthy();
		act(() => {
			fireEvent.pointerDown(layer() as Element);
		});
		expect(screen.queryByRole('menu')).toBeNull();
		unmount();
		render(
			<DropdownMenu defaultOpen modal={false}>
				<DropdownMenuTrigger>Menu</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>One</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
		expect(screen.getByRole('menu')).toBeTruthy();
		expect(layer()).toBeNull();
	});
});

const el = (html: string) => {
	const host = document.createElement('div');
	host.innerHTML = html;
	return host.firstElementChild as HTMLElement;
};

describe('withClaimedFocus', () => {
	const setup = () => {
		const box = el('<div><button>item</button></div>');
		const field = el('<textarea></textarea>');
		document.body.append(box, field);
		return { box, item: box.querySelector('button') as HTMLButtonElement, field, done: () => { box.remove(); field.remove(); } };
	};
	/** The close event as Radix dispatches it: cancelable, on the popup, heard there (so `currentTarget` is the popup). */
	const close = (box: HTMLElement, before?: (e: Event) => void) => {
		const e = new Event('focusScope.autoFocusOnUnmount', { cancelable: true });
		box.addEventListener(e.type, withClaimedFocus(before), { once: true });
		box.dispatchEvent(e);
		return e;
	};
	// A press on the page itself is never a claim: it resets what the last test pressed.
	afterEach(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
	const press = (at: Element) => at.dispatchEvent(new Event('pointerdown', { bubbles: true }));
	it('keeps focus the person moved out of the closing popup (a click in the editor during the exit animation)', () => {
		const { box, field, done } = setup();
		press(field);
		field.focus();
		expect(close(box).defaultPrevented).toBe(true);
		done();
	});
	it('hands back as before when focus is still in the popup (Escape, a chosen item) or on the page', () => {
		const { box, item, done } = setup();
		item.focus();
		expect(close(box).defaultPrevented).toBe(false);
		item.blur();
		expect(document.activeElement).toBe(document.body);
		expect(close(box).defaultPrevented).toBe(false);
		done();
	});
	it('hands back when focus moved with no press outside: an item that opens a dialog (keyboard or a click on the item)', () => {
		const { box, item, field, done } = setup();
		field.focus(); // moved by code: no press at all
		expect(close(box).defaultPrevented).toBe(false);
		press(item); // the click on the item itself, inside the popup
		field.focus();
		expect(close(box).defaultPrevented).toBe(false);
		done();
	});
	it('a press outside on something other than what holds focus is not a claim', () => {
		const { box, field, done } = setup();
		const other = el('<p>elsewhere</p>');
		document.body.append(other);
		press(other);
		field.focus();
		expect(close(box).defaultPrevented).toBe(false);
		// A press on a wide wrapper around the field (the page's own layout) is no claim either.
		const wrap = el('<div></div>');
		document.body.append(wrap);
		wrap.append(field);
		press(wrap);
		field.focus();
		expect(close(box).defaultPrevented).toBe(false);
		wrap.remove();
		other.remove();
		done();
	});
	// iOS: a tap outside lands on the tap-away layer, which closes the menu and leaves the page; Safari then focuses the
	// editor under the finger. The press's target is gone, so what counts is what sits under its point now (#4484).
	/** The close, with `under` standing in for jsdom's missing elementFromPoint. */
	const closeWithUnder = (box: HTMLElement, under: (x: number, y: number) => Element) => {
		const was = document.elementFromPoint;
		document.elementFromPoint = under;
		try {
			return close(box);
		} finally {
			document.elementFromPoint = was;
		}
	};
	const pressAt = (at: Element, x: number, y: number) => at.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { clientX: x, clientY: y }));
	it('keeps focus Safari gave the field under a tap that landed on the tap-away layer', () => {
		const { box, field, done } = setup();
		const layer = el('<div data-slot="tap-away"></div>');
		document.body.append(layer);
		pressAt(layer, 40, 300);
		layer.remove();
		field.focus();
		expect(closeWithUnder(box, (x, y) => (x === 40 && y === 300 ? field : document.body)).defaultPrevented).toBe(true);
		done();
	});
	it('a tap on the layer whose point is over something else is no claim', () => {
		const { box, field, done } = setup();
		const other = el('<p>elsewhere</p>');
		const layer = el('<div data-slot="tap-away"></div>');
		document.body.append(other, layer);
		pressAt(layer, 40, 300);
		layer.remove();
		field.focus(); // moved by code, not under the finger
		expect(closeWithUnder(box, () => other).defaultPrevented).toBe(false);
		other.remove();
		done();
	});
	it("leaves a caller's own choice alone", () => {
		const { box, field, done } = setup();
		press(field);
		field.focus();
		let seen = false;
		const e = close(box, (ev) => { seen = true; ev.preventDefault(); });
		expect(seen && e.defaultPrevented).toBe(true);
		done();
	});
});
