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

	/** A page a test can scroll, as a browser reports it. */
	const scrollingPage = (top: number) => {
		const page = { top };
		Object.defineProperty(window, 'scrollY', { configurable: true, get: () => page.top });
		window.scrollTo = ((to: { top: number }) => {
			page.top = to.top;
		}) as typeof window.scrollTo;
		return page;
	};

	/** Opens the note on a page at 600, runs `during`, closes it, and says where the page ends up. */
	const closedAt = async (during: (page: { top: number }) => void | Promise<void>, media = coarse) => {
		let end = 0;
		await withPointer(media, async () => {
			const page = scrollingPage(600);
			const { rerender, unmount } = render(note(true));
			await during(page);
			rerender(note(false));
			end = page.top;
			unmount();
		});
		return end;
	};
	const typeInNote = async () => {
		await touchWork();
		screen.getByLabelText('Note').focus();
	};
	const tap = () => screen.getByText('New note').click();
	const width = (value: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, value });

	it('puts the page back on close when typing moved it, and never pins it meanwhile', async () => {
		const end = await closedAt(async (page) => {
			await typeInNote();
			expect(document.body.style.position).toBe('');
			page.top = 750; // the keyboard's arrows: iOS scrolls the page to the next field
		});
		expect(end).toBe(600);
	});

	it('puts the page back when the field had focus before the work loaded', async () => {
		const end = await closedAt(async (page) => {
			screen.getByLabelText('Note').focus(); // before the hook's import has resolved
			page.top = 750;
			await touchWork();
		});
		expect(end).toBe(600);
	});

	it('puts the page back when the tap that closes comes after the move', async () => {
		const end = await closedAt(async (page) => {
			await typeInNote();
			page.top = 750;
			tap();
		});
		expect(end).toBe(600);
	});

	it('keeps a scroll the app made on the way out: a search result that jumps down the page', async () => {
		const end = await closedAt(async (page) => {
			await typeInNote();
			page.top = 750; // iOS
			tap();
			page.top = 4000; // the app
		});
		expect(end).toBe(4000);
	});

	it('leaves the page where it is when nobody typed', async () => {
		const end = await closedAt(async (page) => {
			await touchWork();
			page.top = 900;
		});
		expect(end).toBe(900);
	});

	it('leaves the page where it is when the phone was turned: the text has reflowed', async () => {
		const wide = window.innerWidth;
		const end = await closedAt(async (page) => {
			await typeInNote();
			page.top = 750;
			width(wide - 100);
		});
		width(wide);
		expect(end).toBe(750);
	});

	it('leaves a mouse page alone', async () => {
		const end = await closedAt(async (page) => {
			await typeInNote();
			page.top = 750;
		}, finePointer);
		expect(end).toBe(750);
	});

	it('brings a tapped field into view inside its own box, and asks nothing of the page', () =>
		withPointer(coarse, async () => {
			const page = scrollingPage(600);
			const { unmount } = render(
				<Dialog open>
					<DialogContent>
						<DialogTitle>Long</DialogTitle>
						<div data-testid="box" style={{ overflowY: 'auto' }}>
							<input aria-label="Low" />
						</div>
					</DialogContent>
				</Dialog>
			);
			await touchWork();
			const box = screen.getByTestId('box');
			const low = screen.getByLabelText('Low');
			Object.defineProperty(box, 'scrollHeight', { value: 900 });
			Object.defineProperty(box, 'clientHeight', { value: 300 });
			box.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300);
			low.getBoundingClientRect = () => new DOMRect(0, 460 - box.scrollTop, 300, 40);
			let asked = 0;
			low.scrollIntoView = () => void asked++;
			low.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			await waitFor(() => expect(box.scrollTop).toBe(112)); // its lower edge, and 12px for the focus ring
			expect([asked, page.top]).toEqual([0, 600]);
			unmount();
		}));

	it('keeps the reader\'s place when a dialog takes over from another one that was typed in', () =>
		withPointer(coarse, async () => {
			const page = scrollingPage(600);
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
			page.top = 750; // iOS moved the page while the first was typed in
			rerender(two(true, true)); // the second opens on the moved page
			await touchWork();
			rerender(two(false, true));
			screen.getByLabelText('Second field').focus();
			page.top = 800;
			rerender(two(false, false));
			expect(page.top).toBe(600);
			unmount();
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

	it('focuses the box, not the field, on open: the keyboard waits for a tap', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(note(true));
			await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
			expect(document.activeElement).not.toBe(screen.getByLabelText('Note'));
			unmount();
		}));

	it('focuses the box when a control nobody can use comes before the field: Radix skips it and would focus the field', () =>
		withPointer(coarse, async () => {
			const { unmount } = render(
				<Dialog open>
					<DialogContent showCloseButton={false}>
						<DialogTitle>New note</DialogTitle>
						<input type="hidden" />
						<input type="checkbox" aria-label="Pinned" disabled />
						<input aria-label="Note" />
					</DialogContent>
				</Dialog>
			);
			await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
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

// Rule 4 (engineering/motion.md): a surface opened from the keyboard many times a day appears at once. `still` drops the
// box's and the overlay's enter and exit animations; every other dialog keeps them (DIALOG_BOX is unchanged).
describe('DialogContent still', () => {
	const ANIM = /\b(?:data-\[state=(?:open|closed)\]:)?(?:animate-in|animate-out|zoom-in-95|zoom-out-95|fade-in-0|fade-out-0)\b/;
	function open(still: boolean) {
		const real = window.matchMedia;
		window.matchMedia = finePointer;
		try {
			render(
				<Dialog open>
					<DialogContent still={still}>
						<DialogTitle>Palette</DialogTitle>
					</DialogContent>
				</Dialog>,
			);
		} finally {
			window.matchMedia = real;
		}
		const box = document.querySelector('[data-slot="dialog-content"]') as HTMLElement;
		const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
		return { box: box.className, overlay: overlay.className };
	}
	it('a still dialog carries no enter or exit animation on its box or overlay', () => {
		const { box, overlay } = open(true);
		expect(box).not.toMatch(ANIM);
		expect(overlay).not.toMatch(ANIM);
		expect(box).toContain('lx-dialog-motion'); // the keyboard glide (a translate) stays
	});
	it('any other dialog keeps its fade and zoom, and its overlay its fade', () => {
		const { box, overlay } = open(false);
		expect(box).toMatch(/data-\[state=open\]:zoom-in-95/);
		expect(box).toMatch(/data-\[state=closed\]:zoom-out-95/);
		expect(overlay).toMatch(/data-\[state=closed\]:animation-duration-300/);
	});
});
