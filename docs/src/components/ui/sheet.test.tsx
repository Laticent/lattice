import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet';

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
// lifts by --kb and caps at the visible height (the panels' own selector, so a panel built on sheetBox is unchanged).
// jsdom has no keyboard, so the classes are pinned; the lift is measured in WebKit's iPhone profile with a synthetic
// keyboard in the PR's outside-app evidence (#4421, proof plan row 13).
describe('sheetBox', () => {
	it('lifts a bottom sheet above the keyboard while a field in it has focus, and only then', async () => {
		const { sheetBox } = await import('@/components/ui/sheet');
		const bottom = sheetBox('bottom');
		const focus = '[&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]';
		expect(bottom).toContain(`${focus}:bottom-[var(--kb)]`);
		expect(bottom).toContain(`${focus}:max-h-(--vvh)`);
		expect(bottom.split(' ')).not.toContain('max-h-(--vvh)');
		expect(sheetBox('right')).not.toContain('--kb');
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
