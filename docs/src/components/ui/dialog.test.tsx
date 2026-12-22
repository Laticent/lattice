import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { resetLastInput } from '@/components/ui/focus-return';
import { touchWork } from '@/components/ui/touch-overlay';

const finePointer = ((q: string) => ({ matches: q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;

// ui-kit inbox round 1, fix 5: a dialog opened from state has no Trigger for Radix to hand focus back to, so Escape
// dropped focus to <body>. It now returns focus to what held it when the dialog opened, as a sheet does.
describe('DialogContent', () => {
	it('returns focus to its opener on Escape when it was opened from state', async () => {
		const real = window.matchMedia;
		window.matchMedia = finePointer;
		try {
			function Compose() {
				const [open, setOpen] = React.useState(false);
				return (
					<>
						<button type="button" onClick={() => setOpen(true)}>
							Compose
						</button>
						<Dialog open={open} onOpenChange={setOpen}>
							<DialogContent>
								<DialogTitle>New message</DialogTitle>
								<input aria-label="To" />
							</DialogContent>
						</Dialog>
					</>
				);
			}
			render(<Compose />);
			const opener = screen.getByText('Compose');
			opener.focus();
			fireEvent.click(opener);
			const field = await screen.findByLabelText('To');
			await waitFor(() => expect(document.activeElement).not.toBe(opener));
			fireEvent.keyDown(field, { key: 'Escape' });
			await waitFor(() => expect(screen.queryByLabelText('To')).toBeNull());
			expect(document.activeElement, 'focus is back on the control that opened it').toBe(opener);
		} finally {
			window.matchMedia = real;
		}
	});
});

// The owner's iPhone check of #4421: a dialog is a card centered in what you can see, so it publishes the visible area
// while it is open (and only then) and centers on it. The geometry with a keyboard is in docs/e2e/sheet-phone-fit.spec.ts.
describe('a dialog and the visible area', () => {
	const stubViewport = (listeners: string[]) => {
		const realVV = window.visualViewport;
		Object.defineProperty(window, 'visualViewport', {
			configurable: true,
			value: { height: 400, offsetTop: 0, addEventListener: (t: string) => listeners.push(t), removeEventListener() {} },
		});
		return () => Object.defineProperty(window, 'visualViewport', { configurable: true, value: realVV });
	};

	it('publishes the visible area while open, and centers on it', () => {
		const listeners: string[] = [];
		const restore = stubViewport(listeners);
		try {
			const { unmount } = render(
				<Dialog open>
					<DialogContent>
						<DialogTitle>x</DialogTitle>
					</DialogContent>
				</Dialog>,
			);
			expect(listeners).toContain('resize');
			expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('400px');
			expect(screen.getByRole('dialog').className.split(' ')).toContain('translate-y-[calc(var(--vv-top)+var(--vvh)/2-50%)]');
			unmount();
			expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('');
		} finally {
			restore();
		}
	});

	it('does not listen to the viewport while closed', () => {
		const listeners: string[] = [];
		const restore = stubViewport(listeners);
		try {
			const { unmount } = render(
				<Dialog open={false}>
					<DialogContent>
						<DialogTitle>x</DialogTitle>
					</DialogContent>
				</Dialog>,
			);
			expect(listeners).toEqual([]);
			unmount();
		} finally {
			restore();
		}
	});
});

// The owner's iPhone check of #4421 (round 3): on a touch screen a dialog or drawer holds the page still while open, and
// does not raise the keyboard on open. The real-page proof is in docs/e2e/sheet-phone-fit.spec.ts (`over a scrolling page`).
describe('a dialog on a touch screen', () => {
	const coarse = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
	const withPointer = async (media: typeof window.matchMedia, run: () => Promise<void> | void) => {
		const real = window.matchMedia;
		const realScrollTo = window.scrollTo;
		window.matchMedia = media;
		resetLastInput(); // an earlier test's Escape key marked the last input as a key
		try {
			await run();
		} finally {
			window.matchMedia = real;
			window.scrollTo = realScrollTo;
			Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
			document.documentElement.style.overflowY = '';
		}
	};
	const note = (open: boolean) => (
		<Dialog open={open}>
			<DialogContent>
				<DialogTitle>New note</DialogTitle>
				<input aria-label="Note" />
			</DialogContent>
		</Dialog>
	);

	it('pins the page where it was once a field has focus, and puts it back on close', () =>
		withPointer(coarse, async () => {
			const calls: unknown[] = [];
			window.scrollTo = ((arg: unknown) => calls.push(arg)) as typeof window.scrollTo;
			Object.defineProperty(window, 'scrollY', { configurable: true, value: 600 });
			const { rerender, unmount } = render(note(true));
			const body = document.body.style;
			await touchWork();
			expect(body.getPropertyValue('position')).toBe(''); // open, nothing typed into: the page is left alone
			screen.getByLabelText('Note').focus();
			expect([body.getPropertyValue('position'), body.getPropertyPriority('position')]).toEqual(['fixed', 'important']);
			expect(body.getPropertyValue('top')).toBe('-600px');
			rerender(note(false));
			expect(body.getPropertyValue('position')).toBe('');
			expect(body.getPropertyValue('top')).toBe('');
			expect(calls).toEqual([{ left: 0, top: 600, behavior: 'instant' }]);
			unmount();
		}));

	it('pins where the page was on open when a field had focus before the pin loaded', () =>
		withPointer(coarse, async () => {
			window.scrollTo = (() => {}) as typeof window.scrollTo;
			Object.defineProperty(window, 'scrollY', { configurable: true, value: 600 });
			const { unmount } = render(note(true));
			screen.getByLabelText('Note').focus(); // before the hook's import has resolved
			Object.defineProperty(window, 'scrollY', { configurable: true, value: 750 }); // iOS scrolled to it meanwhile
			await waitFor(() => expect(document.body.style.getPropertyValue('top')).toBe('-600px'));
			unmount();
		}));

	it('keeps the reader\'s place when a dialog takes over from another one that was typed in', () =>
		withPointer(coarse, async () => {
			let at = 600;
			// As a browser reports it: a pinned page has no scroll.
			Object.defineProperty(window, 'scrollY', { configurable: true, get: () => (document.body.style.position === 'fixed' ? 0 : at) });
			window.scrollTo = ((to: { top: number }) => {
				at = to.top;
			}) as typeof window.scrollTo;
			const two = (first: boolean, second: boolean) => (
				<>
					<Dialog open={first}>
						<DialogContent>
							<DialogTitle>First</DialogTitle>
							<input aria-label="First field" />
						</DialogContent>
					</Dialog>
					<Dialog open={second}>
						<DialogContent>
							<DialogTitle>Second</DialogTitle>
							<input aria-label="Second field" />
						</DialogContent>
					</Dialog>
				</>
			);
			const { rerender, unmount } = render(two(true, false));
			await touchWork();
			screen.getByLabelText('First field').focus();
			expect(document.body.style.position).toBe('fixed');
			rerender(two(true, true)); // the second opens while the first still has the page pinned
			await touchWork();
			rerender(two(false, true));
			await waitFor(() => expect(document.body.style.position).toBe(''));
			screen.getByLabelText('Second field').focus();
			expect(document.body.style.top).toBe('-600px');
			unmount();
			expect(at).toBe(600);
		}));

	it('focuses a tapped text field without scrolling to it, and leaves a radio to the browser', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(
				<Dialog open>
					<DialogContent>
						<DialogTitle>Export</DialogTitle>
						<label htmlFor="name-field">Name</label>
						<input id="name-field" />
						<input type="radio" aria-label="PDF" />
						<label>
							Size
							<input aria-label="Width" />
							<button type="button">Help</button>
							<input aria-label="Height" />
						</label>
					</DialogContent>
				</Dialog>
			);
			await touchWork();
			const name = screen.getByLabelText('Name');
			const radio = screen.getByLabelText('PDF');
			const calls: string[] = [];
			for (const el of [name, radio]) el.focus = (options) => void calls.push(`${el.id || 'radio'} ${options?.preventScroll}`);
			const press = (el: Element) => {
				for (const type of ['mousedown', 'click']) el.dispatchEvent(new MouseEvent(type, { bubbles: true }));
			};
			press(radio);
			expect(calls).toEqual([]);
			press(name);
			expect(calls).toEqual(['name-field true', 'name-field true']);
			screen.getByText('Name').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
			expect(calls[2]).toBe('name-field true');
			// A label around more than one control: the one that was tapped counts, not the label's first field.
			calls.length = 0;
			const [width, height] = [screen.getByLabelText('Width'), screen.getByLabelText('Height')];
			width.focus = () => void calls.push('width');
			height.focus = () => void calls.push('height');
			press(screen.getByRole('button', { name: 'Help' }));
			press(height);
			expect(calls).toEqual(['height', 'height']);
			unmount();
		}));

	it('leaves a mouse page, and a page whose root cannot scroll (the Studio), alone', () =>
		withPointer(finePointer, async () => {
			const { unmount } = render(note(true));
			await touchWork(); // a pin that had started loading would have landed by now
			screen.getByLabelText('Note').focus();
			expect(document.body.style.getPropertyValue('position')).toBe('');
			unmount();
			window.matchMedia = coarse;
			document.documentElement.style.overflowY = 'hidden'; // jsdom does not expand the `overflow` shorthand
			const again = render(note(true));
			await touchWork();
			screen.getByLabelText('Note').focus();
			expect(document.body.style.getPropertyValue('position')).toBe('');
			again.unmount();
		}));

	it('focuses the box, not the field, on open: the keyboard waits for a tap', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(note(true));
			await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
			expect(document.activeElement).not.toBe(screen.getByLabelText('Note'));
			unmount();
		}));

	it('focuses the box when a link comes before the field: Radix skips links and would focus the field', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(
				<Dialog open>
					<DialogContent>
						<DialogTitle>Sign up</DialogTitle>
						<a href="#terms">Terms</a>
						<input aria-label="Email" />
					</DialogContent>
				</Dialog>,
			);
			await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
			unmount();
		}));

	it('still focuses a search field on open: typing is why a search opens', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(
				<Dialog open>
					<DialogContent>
						<DialogTitle>Search</DialogTitle>
						<input aria-label="Find" role="combobox" aria-expanded aria-controls="none" />
					</DialogContent>
				</Dialog>,
			);
			await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Find")));
			unmount();
		}));

	it('still focuses the field first with a mouse', () =>
		withPointer(finePointer, async () => {
			const { unmount } = render(note(true));
			await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Note')));
			unmount();
		}));
});
