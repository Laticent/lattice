import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AppMenu, type AppMenuGroup } from './app-menu';
import { Dialog, DialogContent, DialogTitle } from './dialog';

const groups = (onSelect: (id: string) => void): AppMenuGroup[] => [
	{ rows: [{ id: 'compose', label: 'Compose', shortcut: 'C', onSelect: () => onSelect('compose') }] },
	{
		label: 'Help',
		rows: [
			{ id: 'tours', label: 'Show me', rows: [{ id: 'tour-1', label: 'The inbox', description: 'Two minutes', onSelect: () => onSelect('tour-1') }] },
			{ id: 'feedback', label: 'Send feedback', onSelect: () => onSelect('feedback') },
		],
	},
];
const trigger = <button type="button" aria-label="Menu">☰</button>;

describe('AppMenu', () => {
	for (const phone of [false, true]) {
		const where = phone ? 'phone drawer' : 'dropdown';
		const pick = (name: string) => (phone ? screen.getByRole('button', { name: new RegExp(`^${name}`) }) : screen.getByRole('menuitem', { name: new RegExp(`^${name}`) }));
		const choose = (el: HTMLElement) => (phone ? fireEvent.click(el) : fireEvent.click(el));

		it(`${where}: draws every group from one definition, and a row runs its action and closes`, async () => {
			const onSelect = vi.fn();
			const onOpenChange = vi.fn();
			// Open held in state, as a real caller holds it: a row runs once the menu has closed.
			function Held() {
				const [open, setOpen] = React.useState(true);
				return <AppMenu trigger={trigger} groups={groups(onSelect)} phone={phone} open={open} onOpenChange={(o) => { onOpenChange(o); setOpen(o); }} />;
			}
			render(<Held />);
			expect(pick('Compose')).toBeTruthy();
			expect(screen.getByText('Help')).toBeTruthy();
			choose(pick('Send feedback'));
			await waitFor(() => expect(onSelect).toHaveBeenCalledWith('feedback'));
			expect(onOpenChange).toHaveBeenCalledWith(false);
		});

		it(`${where}: a row with rows drills in, with Back on top, and stays open`, async () => {
			const onSelect = vi.fn();
			const onOpenChange = vi.fn();
			render(<AppMenu trigger={trigger} groups={groups(onSelect)} phone={phone} open onOpenChange={onOpenChange} label="Menu" />);
			choose(pick('Show me'));
			await waitFor(() => expect(pick('The inbox')).toBeTruthy());
			expect(screen.queryByText('Send feedback')).toBeNull();
			expect(onOpenChange).not.toHaveBeenCalledWith(false);
			choose(pick('Menu'));
			await waitFor(() => expect(pick('Send feedback')).toBeTruthy());
		});
	}

	it('phone drawer: Escape inside a level steps back instead of closing', async () => {
		const onOpenChange = vi.fn();
		render(<AppMenu trigger={trigger} groups={groups(() => {})} phone open onOpenChange={onOpenChange} label="Menu" />);
		fireEvent.click(screen.getByRole('button', { name: /^Show me/ }));
		await screen.findByRole('button', { name: /^The inbox/ });
		fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
		await waitFor(() => expect(screen.getByRole('button', { name: /^Send feedback/ })).toBeTruthy());
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
	});
});

describe('AppMenu dropdown, inbox round 2', () => {
	it('Escape inside a level steps back instead of closing, and the level is named', async () => {
		const onOpenChange = vi.fn();
		render(<AppMenu trigger={trigger} groups={groups(() => {})} phone={false} open onOpenChange={onOpenChange} label="Menu" />);
		fireEvent.click(screen.getByRole('menuitem', { name: /^Show me/ }));
		await screen.findByRole('menuitem', { name: /^The inbox/ });
		expect(screen.getByText('Show me')).toBeTruthy();
		fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
		await waitFor(() => expect(screen.getByRole('menuitem', { name: /^Send feedback/ })).toBeTruthy());
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
	});

	it('the phone drawer shows no shortcut hints', () => {
		render(<AppMenu trigger={trigger} groups={groups(() => {})} phone open />);
		expect(screen.getByRole('button', { name: /^Compose/ }).textContent).not.toContain('C'.repeat(2));
		expect(screen.queryByText('C', { exact: true })).toBeNull();
	});
});

// The code review of #4421: a row that opens a dialog ran while its menu item unmounted, so the dialog found nothing to
// hand focus back to and Escape dropped it to <body>. A row now runs after the menu has closed and focused its trigger.
describe('AppMenu row that opens a dialog', () => {
	it('focus returns to the menu button when the dialog closes', async () => {
		const real = window.matchMedia;
		window.matchMedia = ((q: string) => ({ matches: q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
		try {
			function App() {
				const [open, setOpen] = React.useState(false);
				return (
					<>
						<AppMenu phone={false} trigger={<button type="button">Menu</button>} groups={[{ rows: [{ id: 's', label: 'Settings', onSelect: () => setOpen(true) }] }]} />
						<Dialog open={open} onOpenChange={setOpen}>
							<DialogContent>
								<DialogTitle>Settings</DialogTitle>
								<input aria-label="Name" />
							</DialogContent>
						</Dialog>
					</>
				);
			}
			const user = userEvent.setup();
			render(<App />);
			const button = screen.getByText('Menu');
			button.focus();
			await user.keyboard('{Enter}');
			const item = await screen.findByRole('menuitem', { name: 'Settings' });
			await waitFor(() => expect(document.activeElement).toBe(item));
			await user.keyboard('{Enter}');
			await screen.findByLabelText('Name');
			await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).toBeTruthy());
			await user.keyboard('{Escape}');
			await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull());
			await waitFor(() => expect(document.activeElement).toBe(button));
		} finally {
			window.matchMedia = real;
		}
	});
});
