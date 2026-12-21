import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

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
