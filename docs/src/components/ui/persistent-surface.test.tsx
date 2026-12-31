import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DismissableLayer } from 'radix-ui/internal';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { DialogClose, DialogTitle } from '@/components/ui/dialog';
import { PersistentSurface } from '@/components/ui/persistent-surface';

// The property the surface exists for is that its CONTENT IS NEVER UNMOUNTED after the first
// open: WebKit never frees a preview document whose frame is destroyed. The mount counter is that
// contract; the DOM alone cannot tell a kept subtree from a rebuilt one.
let mounts = 0;
let unmounts = 0;
function Probe() {
	React.useEffect(() => {
		mounts++;
		return () => {
			unmounts++;
		};
	}, []);
	return <input data-testid="inside" />;
}

function Harness({ initial = false }: { initial?: boolean }) {
	const [open, setOpen] = React.useState(initial);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				launch
			</button>
			<PersistentSurface open={open} onOpenChange={setOpen}>
				<DialogTitle>Add a slide</DialogTitle>
				<Probe />
				<DialogClose>close</DialogClose>
			</PersistentSurface>
		</>
	);
}

const dialog = () => document.querySelector('[data-slot="persistent-surface-box"]') as HTMLElement | null;

describe('PersistentSurface', () => {
	it('mounts nothing until the first open', () => {
		render(<Harness />);
		expect(dialog()).toBeNull();
	});

	it('keeps its content mounted, hidden, across close and reopen', () => {
		mounts = 0;
		unmounts = 0;
		render(<Harness />);
		fireEvent.click(screen.getByText('launch'));
		expect(dialog()?.getAttribute('data-state')).toBe('open');
		fireEvent.click(screen.getByText('close'));
		expect(dialog()?.getAttribute('data-state'), 'a closed surface was torn down').toBe('closed');
		fireEvent.click(screen.getByText('launch'));
		expect(mounts).toBe(1);
		expect(unmounts, 'closing unmounted the content — every frame in it would be a fresh document on reopen').toBe(0);
	});

	it('is labelled by the shared DialogTitle', () => {
		render(<Harness initial />);
		const id = dialog()?.getAttribute('aria-labelledby');
		expect(id && document.getElementById(id)?.textContent).toBe('Add a slide');
	});

	// Safari hides all that is outside an `aria-modal` box from VoiceOver, a notice and its Undo included.
	it('leaves a notice raised over it to a screen reader, and only that', () => {
		render(<><Harness initial /><section aria-live="polite" data-react-aria-top-layer="true"><button type="button">Undo</button></section></>);
		expect(document.querySelector('[aria-modal]')).toBeNull();
		expect(screen.getByText('Undo').closest('[inert], [aria-hidden="true"]')).toBeNull();
		expect(screen.getByText('launch').closest('[inert]')).not.toBeNull();
	});

	it('makes the rest of the page inert only while open, and returns focus', async () => {
		render(<Harness />);
		const launch = screen.getByText('launch');
		launch.focus();
		fireEvent.click(launch);
		const page = launch.closest('body > div') as HTMLElement;
		expect(page.hasAttribute('inert'), 'the page behind stayed reachable').toBe(true);
		expect(dialog()?.contains(document.activeElement)).toBe(true);
		fireEvent.click(screen.getByText('close'));
		expect(page.hasAttribute('inert'), 'the page stayed inert after close').toBe(false);
		await waitFor(() => expect(document.activeElement).toBe(launch));
	});

	// Turning a phone mounts the slide's own controls beside a live region, behind the open panel.
	it('keeps out what mounts behind it while open, but not a window opened over it', async () => {
		const page = document.createElement('main');
		page.innerHTML = '<p aria-live="polite">Slide 1 of 6</p>';
		document.body.append(page);
		render(<Harness initial />);
		const late = document.createElement('button');
		page.append(late);
		const list = document.createElement('div');
		document.body.append(list);
		await waitFor(() => expect(late.hasAttribute('inert')).toBe(true));
		expect(list.hasAttribute('inert'), 'a list opened from the panel was blocked').toBe(false);
		fireEvent.click(screen.getByText('close'));
		expect(late.hasAttribute('inert'), 'it stayed blocked after the close').toBe(false);
		page.remove();
		list.remove();
	});

	it('keeps out a control in a live region that is not a notice, and leaves the region to speak', () => {
		render(<><Harness initial /><section aria-live="polite">Previewing<button type="button">Apply</button></section></>);
		const apply = screen.getByText('Apply');
		expect(apply.hasAttribute('inert')).toBe(true);
		expect(apply.parentElement?.closest('[inert]')).toBeNull();
	});

	it('does not take focus back from something that claimed it during the close', async () => {
		// An insert moves the caret into the new slide a frame after the close. Returning focus to
		// the launcher over it pulled the author back to the old slide.
		render(
			<>
				<Harness />
				<input data-testid="new-slide" />
			</>,
		);
		const launch = screen.getByText('launch');
		launch.focus();
		fireEvent.click(launch);
		fireEvent.click(screen.getByText('close'));
		const caret = screen.getByTestId('new-slide');
		caret.focus();
		await waitFor(() => expect(dialog()?.hasAttribute('data-hidden')).toBe(true));
		expect(document.activeElement, 'focus was taken back from the new slide').toBe(caret);
	});

	it('returns focus to a text field only on a fine pointer: on touch it can raise the keyboard', async () => {
		const real = window.matchMedia;
		for (const fine of [true, false]) {
			window.matchMedia = ((q: string) => ({ matches: fine && q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
			try {
				function FromEditor() {
					const [open, setOpen] = React.useState(false);
					return (
						<>
							<textarea data-testid="editor" />
							<button type="button" onClick={() => setOpen(true)}>
								gallery
							</button>
							<PersistentSurface open={open} onOpenChange={setOpen}>
								<DialogTitle>Add a slide</DialogTitle>
								<DialogClose>done</DialogClose>
							</PersistentSurface>
						</>
					);
				}
				const { unmount } = render(<FromEditor />);
				const editor = screen.getByTestId('editor');
				editor.focus();
				// Opened from the editor's own toolbar, which keeps the editor focused (as Compose's slide bar does).
				// A real tap: pointerdown, then click. The launcher is what a touch close focuses instead of the editor.
				if (!fine) fireEvent.pointerDown(screen.getByText('gallery'));
				fireEvent.click(screen.getByText('gallery'));
				fireEvent.click(screen.getByText('done'));
				await waitFor(() => expect(dialog()?.hasAttribute('data-hidden')).toBe(true));
				if (fine) await waitFor(() => expect(document.activeElement, 'a mouse gets its caret back').toBe(editor));
				else await waitFor(() => expect(document.activeElement, 'a touch close focuses the control that opened the sheet, not the editor').toBe(screen.getByText('gallery')));
				unmount();
			} finally {
				window.matchMedia = real;
			}
		}
	});

	// A lazy panel's shell is a surface of its own, and the real panel replaces it (studio/lazy-panel.tsx PanelLoader). On a
	// cold open from Compose (the shipped site's first open of the gallery) the swap dropped the caret: the new surface read
	// focus from the page, and the shell, unmounted mid-close, never ran its close (compose-stress.spec.ts on the production build).
	describe('a surface replaced by another (a lazy shell, then the real panel)', () => {
		const real = window.matchMedia;
		const fine = () => {
			window.matchMedia = ((q: string) => ({ matches: q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
		};
		function Swapped({ open, live, onOpenChange }: { open: boolean; live: boolean; onOpenChange: (v: boolean) => void }) {
			const surface = (
				<PersistentSurface open={open} onOpenChange={onOpenChange}>
					<DialogTitle>Add a slide</DialogTitle>
					<DialogClose>done</DialogClose>
				</PersistentSurface>
			);
			// Two positions, as the shell and the panel are: React mounts the second fresh.
			return (
				<>
					<textarea data-testid="editor" />
					{live ? null : surface}
					{live ? <div>{surface}</div> : null}
				</>
			);
		}
		function Host() {
			const [open, setOpen] = React.useState(false);
			const [live, setLive] = React.useState(false);
			return (
				<>
					<button type="button" onClick={() => setOpen(true)}>
						gallery
					</button>
					<button type="button" data-testid="swap" onClick={() => setLive(true)}>
						swap
					</button>
					<Swapped open={open} live={live} onOpenChange={setOpen} />
				</>
			);
		}

		it('the surface that opens in its place gives the caret back on close', async () => {
			fine();
			try {
				// StrictMode, as the Studio island mounts (StudioIsland.tsx): dev runs the new surface's open twice.
				render(
					<React.StrictMode>
						<Host />
					</React.StrictMode>,
				);
				const editor = screen.getByTestId('editor');
				editor.focus();
				fireEvent.click(screen.getByText('gallery'));
				expect(dialog()?.contains(document.activeElement)).toBe(true);
				// The shell goes with focus inside it, as the real panel arrives (fired from code: the page is inert).
				act(() => screen.getByTestId('swap').click());
				expect(dialog()?.contains(document.activeElement), 'the real panel takes focus').toBe(true);
				fireEvent.click(screen.getByText('done'));
				await waitFor(() => expect(document.activeElement, 'the caret went to the page, not the editor').toBe(editor));
			} finally {
				window.matchMedia = real;
			}
		});

		it('a surface unmounted while it closes still gives the caret back', async () => {
			fine();
			try {
				render(<Host />);
				const editor = screen.getByTestId('editor');
				editor.focus();
				fireEvent.click(screen.getByText('gallery'));
				fireEvent.click(screen.getByText('done'));
				// Still drawn for its exit motion when the real panel replaces it, closed.
				expect(dialog()?.hasAttribute('data-hidden')).toBe(false);
				act(() => screen.getByTestId('swap').click());
				await waitFor(() => expect(document.activeElement, 'the caret went to the page, not the editor').toBe(editor));
			} finally {
				window.matchMedia = real;
			}
		});
	});

	it('closes on Escape, but a Radix layer opened from inside takes Escape first', () => {
		function WithMenu() {
			const [open, setOpen] = React.useState(true);
			const [menu, setMenu] = React.useState(false);
			return (
				<PersistentSurface open={open} onOpenChange={setOpen}>
					<DialogTitle>Add a slide</DialogTitle>
					<button type="button" onClick={() => setMenu(true)}>
						looks
					</button>
					{menu && (
						<DismissableLayer.Root data-testid="menu" onDismiss={() => setMenu(false)}>
							menu
						</DismissableLayer.Root>
					)}
				</PersistentSurface>
			);
		}
		render(<WithMenu />);
		fireEvent.click(screen.getByText('looks')); // a menu opened from inside, as a user would
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(screen.queryByTestId('menu'), 'the inner layer did not take the first Escape').toBeNull();
		expect(dialog()?.getAttribute('data-state')).toBe('open');
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(dialog()?.getAttribute('data-state')).toBe('closed');
	});

	it('is the top Radix layer while open, so a sheet beneath it keeps Escape to itself', () => {
		let under = 0;
		function Stack() {
			const [open, setOpen] = React.useState(false);
			return (
				<>
					<DismissableLayer.Root onEscapeKeyDown={() => under++}>
						<button type="button" onClick={() => setOpen(true)}>
							launch
						</button>
					</DismissableLayer.Root>
					<PersistentSurface open={open} onOpenChange={setOpen}>
						<DialogTitle>Add a slide</DialogTitle>
					</PersistentSurface>
				</>
			);
		}
		render(<Stack />);
		fireEvent.click(screen.getByText('launch'));
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(dialog()?.getAttribute('data-state')).toBe('closed');
		expect(under, 'the sheet beneath answered an Escape meant for the surface on top of it').toBe(0);
	});

	it('answers no key while closed — a hidden surface must not eat the page\'s Escape', () => {
		render(<Harness />);
		fireEvent.click(screen.getByText('launch'));
		fireEvent.click(screen.getByText('close'));
		const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
		act(() => {
			document.dispatchEvent(esc);
		});
		expect(esc.defaultPrevented).toBe(false);
	});

	it('closes on a backdrop click', () => {
		render(<Harness initial />);
		const backdrop = document.querySelector('[data-slot="persistent-surface"] > [aria-hidden][data-state]') as HTMLElement;
		fireEvent.click(backdrop);
		expect(dialog()?.getAttribute('data-state')).toBe('closed');
	});

	it('plays its exit, then is nothing to anyone: hidden, and no longer a dialog', async () => {
		render(<Harness initial />);
		fireEvent.click(screen.getByText('close'));
		expect(dialog()?.getAttribute('role'), 'the dialog vanished before its exit animation').toBe('dialog');
		expect(dialog()?.hasAttribute('data-hidden')).toBe(false);
		await waitFor(() => expect(dialog()?.hasAttribute('data-hidden')).toBe(true));
		expect(document.querySelector('[role="dialog"]'), 'a closed surface still answers as a dialog').toBeNull();
	});

	it('lifts an aria-hidden a Radix modal left on it while it is open, and puts it back on close', () => {
		// The phone reaches Add slide through the drawer, a Radix modal whose `hideOthers` marks every
		// <body> child aria-hidden — the closed surface's root included, from the second open on.
		render(<Harness />);
		const launch = screen.getByText('launch');
		fireEvent.click(launch);
		fireEvent.click(screen.getByText('close'));
		const root = document.querySelector('[data-slot="persistent-surface"]') as HTMLElement;
		root.setAttribute('aria-hidden', 'true'); // what hideOthers does when the drawer opens again
		fireEvent.click(launch);
		expect(root.hasAttribute('aria-hidden'), 'the open gallery is hidden from assistive tech').toBe(false);
		fireEvent.click(screen.getByText('close'));
		expect(root.getAttribute('aria-hidden'), "the drawer's mark was not restored").toBe('true');
	});

	it('leaves a live region reachable, so a toast raised while open is still announced', () => {
		const island = document.body.appendChild(document.createElement('div'));
		const other = island.appendChild(document.createElement('div'));
		const live = island.appendChild(document.createElement('section'));
		live.setAttribute('aria-live', 'polite');
		render(<Harness initial />);
		expect(live.closest('[inert]'), 'the toaster went inert').toBeNull();
		expect(other.hasAttribute('inert'), 'the rest of that island stayed reachable').toBe(true);
		island.remove();
	});

	it('leaves a data-modal-exempt overlay whole: a walkthrough’s Exit beside its live caption stays usable', () => {
		// The shape of Vetrina's stage: a live narration with the Exit button as its sibling. The
		// live-region walk used to descend into it and mark Exit inert (2026-10-06).
		const stage = document.body.appendChild(document.createElement('div'));
		stage.setAttribute('data-modal-exempt', '');
		const caption = stage.appendChild(document.createElement('div'));
		const live = caption.appendChild(document.createElement('span'));
		live.setAttribute('aria-live', 'polite');
		const exit = caption.appendChild(document.createElement('button'));
		const plain = document.body.appendChild(document.createElement('div'));
		render(<Harness initial />);
		expect(exit.closest('[inert]'), 'Exit went inert under the open surface').toBeNull();
		expect(plain.hasAttribute('inert'), 'an unmarked sibling stayed reachable').toBe(true);
		stage.remove();
		plain.remove();
	});

	it('leaves a full-screen dialog that opens inside the page usable: Present, when a live session starts it', async () => {
		const page = document.body.appendChild(document.createElement('div'));
		page.innerHTML = '<span aria-live="polite"></span><div id="pane"><button>edit</button></div>';
		render(<Harness initial />);
		const present = document.createElement('div');
		present.setAttribute('role', 'dialog');
		present.setAttribute('aria-modal', 'true');
		present.innerHTML = '<div aria-live="polite"><button>Exit present</button></div>';
		const late = document.createElement('div');
		page.append(present, late);
		await waitFor(() => expect(late.hasAttribute('inert')).toBe(true));
		expect(present.querySelector('button')?.closest('[inert]'), 'Exit present went inert').toBeNull();
		page.remove();
	});

	it('marks a pane whose own inert the page takes off while it is open', async () => {
		const page = document.body.appendChild(document.createElement('div'));
		page.innerHTML = '<span aria-live="polite"></span><div inert></div>';
		const pane = page.lastElementChild as HTMLElement;
		render(<Harness initial />);
		pane.removeAttribute('inert');
		await waitFor(() => expect(pane.hasAttribute('inert')).toBe(true));
		fireEvent.click(screen.getByText('close'));
		expect(pane.hasAttribute('inert')).toBe(false);
		page.remove();
	});
});
