import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const pointer = (fine: boolean) =>
	((q: string) => ({ matches: fine && q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;

describe('SheetContent', () => {
	it('returns focus to a text field only on a fine pointer: on touch it can raise the keyboard', async () => {
		const real = window.matchMedia;
		for (const fine of [true, false]) {
			window.matchMedia = pointer(fine);
			try {
				function FromEditor() {
					const [open, setOpen] = React.useState(false);
					return (
						<>
							<textarea data-testid="editor" />
							<button type="button" onClick={() => setOpen(true)}>
								open
							</button>
							<Sheet open={open} onOpenChange={setOpen}>
								<SheetContent>
									<SheetTitle>Sheet</SheetTitle>
									<SheetClose>done</SheetClose>
								</SheetContent>
							</Sheet>
						</>
					);
				}
				const { unmount } = render(<FromEditor />);
				const editor = screen.getByTestId('editor');
				editor.focus();
				// Opened from a control that keeps the editor focused, as Compose's slide bar does.
				// A real tap: pointerdown, then click. The launcher is what a touch close focuses instead of the editor.
				if (!fine) fireEvent.pointerDown(screen.getByText('open'));
				fireEvent.click(screen.getByText('open'));
				await waitFor(() => expect(screen.getByText('done')).toBeTruthy());
				fireEvent.click(screen.getByText('done'));
				await waitFor(() => expect(screen.queryByText('done')).toBeNull());
				if (fine) expect(document.activeElement, 'a mouse gets its caret back').toBe(editor);
				else expect(document.activeElement, 'a touch close focuses the control that opened the sheet, not the editor').toBe(screen.getByText('open'));
				unmount();
			} finally {
				window.matchMedia = real;
			}
		}
	});
});

// ui-kit inbox round 1, fix 9: a bottom sheet's field sat behind a 336px keyboard. While a field in it has focus, it
// lifts by --kb and caps at the visible height less a 54px band (the panels' own selector, so a panel built on sheetBox is unchanged).
// jsdom has no keyboard, so the classes are pinned; the lift, the band and the gaps are measured in WebKit and Chromium
// with a simulated keyboard in docs/e2e/sheet-phone-fit.spec.ts (#4421, proof plan row 13).
describe('sheetBox', () => {
	it('lifts a bottom sheet above the keyboard while a field in it has focus, and only then', async () => {
		const { sheetBox } = await import('@/components/ui/sheet');
		const bottom = sheetBox('bottom');
		const focus = '[&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]';
		expect(bottom).toContain(`${focus}:bottom-[var(--kb)]`);
		expect(bottom).toContain(`${focus}:max-h-[calc(var(--vvh)-3.375rem)]`);
		expect(bottom.split(' ')).not.toContain('max-h-(--vvh)');
		expect(sheetBox('right')).not.toContain('--kb');
	});

	// The owner's bar for a phone sheet (#4421): sized for the screen, above the keyboard, with room at its edges. After the
	// owner's iPhone check, a plain (not docked) bottom sheet is placed from the visible area: it rests on the visible
	// bottom, and while a field has focus it floats as a centered card. The geometry is in docs/e2e/sheet-phone-fit.spec.ts.
	it('places a plain bottom sheet from the visible area, and floats it as a centered card while typing', async () => {
		const { sheetBox } = await import('@/components/ui/sheet');
		const bottom = sheetBox('bottom').split(' ');
		const plain = '[&:not(.lx-docked)]';
		const typing = '[&:not(.lx-docked):has(input:focus,textarea:focus,select:focus,[data-typing-held])]';
		// At rest: a 54px band of the page stays in view above it, a taller sheet scrolls inside, and it stands on the
		// visible bottom, clear of the home indicator.
		expect(bottom).toContain('max-h-[calc(var(--vvh)-3.375rem)]');
		expect(bottom).toContain('overflow-y-auto');
		expect(bottom).toContain('pb-[max(env(safe-area-inset-bottom),1rem)]');
		expect(bottom).toContain(`${plain}:[transform:translateY(calc(var(--vv-top)+var(--vvh)-100%))]`);
		// Typing: centered in the visible area, 16px from each side and from its top and bottom, rounded all round.
		expect(bottom).toContain(`${typing}:[transform:translateY(calc(var(--vv-top)+var(--vvh)/2-50%))]`);
		expect(bottom).toContain(`${typing}:inset-x-4`);
		expect(bottom).toContain(`${typing}:bottom-auto`);
		expect(bottom).toContain(`${typing}:max-h-[calc(var(--vvh)-2rem)]`);
		expect(bottom).toContain(`${typing}:rounded-2xl`);
	});

	it('keeps a phone panel box as it was: its own height, padding and overflow replace the sheet box', async () => {
		const { sheetBox } = await import('@/components/ui/sheet');
		const { panelBox } = await import('@/components/ui/panel');
		const merged = cn('flex w-full flex-col gap-0 p-0', sheetBox('bottom'), panelBox(true, 'right', 'md')).split(' ');
		// Docked: the plain sheet's visible-area placement and floating card do not apply to a full-height panel.
		expect(merged).toContain('lx-docked');
		expect(merged).toContain('overflow-visible');
		expect(merged).not.toContain('overflow-y-auto');
		expect(merged).not.toContain('pb-[max(env(safe-area-inset-bottom),1rem)]');
		expect(merged.filter((c) => c.endsWith(':pb-4'))).toEqual([]);
		// While a field has focus a panel takes the whole visible height, not the plain sheet's 54px band.
		const focus = '[&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]';
		expect(merged).toContain(`${focus}:max-h-(--vvh)`);
		expect(merged).not.toContain(`${focus}:max-h-[calc(var(--vvh)-3.375rem)]`);
	});
});

// The code review of #4421: SheetContent's body runs for a CLOSED sheet too (a kept-mounted drawer, a sheet per row), so
// a bottom sheet published --kb and kept a viewport listener with nothing open. It listens only while its box is in
// the page, and a closed one leaves --kb unset (keyboard-inset.ts: remove, never zero).
describe('a closed bottom sheet', () => {
	it('does not listen to the viewport or publish --kb', () => {
		const listeners: string[] = [];
		const realVV = window.visualViewport;
		Object.defineProperty(window, 'visualViewport', { configurable: true, value: { height: 400, offsetTop: 0, addEventListener: (t: string) => listeners.push(t), removeEventListener() {} } });
		try {
			const { unmount } = render(
				<Sheet open={false}>
					<SheetContent side="bottom">
						<SheetTitle>x</SheetTitle>
					</SheetContent>
				</Sheet>,
			);
			expect(listeners).toEqual([]);
			expect(document.documentElement.style.getPropertyValue('--kb')).toBe('');
			unmount();
		} finally {
			Object.defineProperty(window, 'visualViewport', { configurable: true, value: realVV });
		}
	});
});
