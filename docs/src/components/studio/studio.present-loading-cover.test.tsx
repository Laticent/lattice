import { fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import StudioShell from './StudioShell';

// Present's first open lazy-loads its chunk, and a cover shows until it lands. A tap on that cover used to CANCEL the
// open it had started: the cover was one full-screen button. An impatient double-tap on Present on a slow phone landed
// the second tap there (engineering/decisions/2026-08-23-studio-shell-decomposition.md §2). The cover now takes no
// action; Cancel is its own button, or Escape. The chunk is held behind a gate here, so the cover stays up until the
// test lets it go. React.lazy caches the module once it lands, so the gate opens only in the last test.
const gate = vi.hoisted(() => {
	let open = () => {};
	const ready = new Promise<void>((r) => {
		open = r;
	});
	return { ready, open: () => open() };
});
vi.mock('./PresentOverlay', async () => {
	await gate.ready;
	return {
		PresentOverlay: ({ open, onReady }: { open: boolean; onReady?: () => void }) => {
			React.useEffect(() => onReady?.(), [onReady]);
			return open ? <div role="dialog" aria-label="Present" /> : null;
		},
	};
});

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const presentButton = () => screen.getByRole('button', { name: 'Present' });
const cover = () => screen.queryByText('Loading Present…');

describe('Present — the loading cover', () => {
	it('Cancel closes the cover', async () => {
		const { unmount } = render(<StudioShell options={options} />);
		fireEvent.click(presentButton());
		expect(cover()).not.toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Cancel opening Present' }));
		expect(cover()).toBeNull();
		unmount();
	});

	it('Escape closes the cover', async () => {
		const { unmount } = render(<StudioShell options={options} />);
		fireEvent.click(presentButton());
		expect(cover()).not.toBeNull();
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(cover()).toBeNull();
		unmount();
	});

	it('announces the load as a status, and names Cancel for what it cancels', async () => {
		const { unmount } = render(<StudioShell options={options} />);
		fireEvent.click(presentButton());
		const status = screen.getAllByRole('status').find((n) => n.textContent?.includes('Loading Present…'));
		expect(status).toBeTruthy();
		expect(status?.tagName).not.toBe('BUTTON');
		const cancel = screen.getByRole('button', { name: 'Cancel opening Present' });
		expect(cancel).toHaveTextContent('Cancel');
		// The status reads only the load: a reader that announces it says "Loading Present…", not the button too.
		expect(status).toHaveTextContent(/^Loading Present…$/);
		expect(status?.contains(cancel)).toBe(false);
		unmount();
	});

	it('Cancel does not take the focus, so a second Enter on Present cannot cancel', async () => {
		const { unmount } = render(<StudioShell options={options} />);
		presentButton().focus();
		fireEvent.click(presentButton());
		expect(cover()).not.toBeNull();
		expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Cancel opening Present' }));
		unmount();
	});

	it('Tab goes to Cancel and stays there, not to the hidden Studio behind the cover', async () => {
		const { unmount } = render(<StudioShell options={options} />);
		presentButton().focus();
		fireEvent.click(presentButton());
		const cancel = screen.getByRole('button', { name: 'Cancel opening Present' });
		fireEvent.keyDown(window, { key: 'Tab' });
		expect(document.activeElement).toBe(cancel);
		fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(cancel);
		unmount();
	});

	it('a second tap on the cover keeps the open, and Present opens when the chunk lands', async () => {
		render(<StudioShell options={options} />);
		fireEvent.click(presentButton());
		const c = cover();
		expect(c).not.toBeNull();
		fireEvent.click(c as Element);
		fireEvent.pointerDown(c as Element);
		fireEvent.click(c as Element);
		expect(cover()).not.toBeNull();
		gate.open();
		expect(await screen.findByRole('dialog', { name: 'Present' }, { timeout: 5000 })).toBeInTheDocument();
	});
});
