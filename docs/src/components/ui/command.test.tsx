import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from './command';

// A listbox may hold only options and groups. cmdk's own Separator forces role="separator" inside it,
// which axe reports as a critical aria-required-children error on every palette (inbox round 1, ui-kit S3).
function Palette({ always = false }: { always?: boolean }) {
	return (
		<Command>
			<CommandInput placeholder="Search" />
			<CommandList>
				<CommandGroup heading="One"><CommandItem>Alpha</CommandItem></CommandGroup>
				<CommandSeparator alwaysRender={always} />
				<CommandGroup heading="Two"><CommandItem>Beta</CommandItem></CommandGroup>
			</CommandList>
		</Command>
	);
}

describe('CommandSeparator', () => {
	it('puts no separator role inside the listbox, and hides the rule from assistive tech', () => {
		const { container } = render(<Palette />);
		expect(screen.getByRole('listbox').querySelector('[role="separator"]')).toBeNull();
		const rule = container.querySelector('[data-slot="command-separator"]');
		expect(rule?.getAttribute('aria-hidden')).toBe('true');
		expect(rule?.getAttribute('role')).toBe('none');
	});

	it('steps out while the reader searches, unless alwaysRender', () => {
		const { container, unmount } = render(<Palette />);
		fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'a' } });
		expect(container.querySelector('[data-slot="command-separator"]')).toBeNull();
		unmount();
		const always = render(<Palette always />);
		fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'a' } });
		expect(always.container.querySelector('[data-slot="command-separator"]')).not.toBeNull();
	});
});

// ui-kit inbox round 1, fix 2: after a keystroke the list kept its old scroll offset, so the best match could sit above
// the fold. jsdom's scrollTop is a no-op, so the list gets a real one here.
describe('CommandList', () => {
	it('scrolls back to the top when the search changes', async () => {
		render(
			<Command>
				<CommandInput placeholder="Jump to" />
				<CommandList>
					<CommandGroup heading="Folders">
						{['Inbox', 'Drafts', 'Sent', 'Archive', 'Spam', 'Trash'].map((f) => <CommandItem key={f}>{f}</CommandItem>)}
					</CommandGroup>
				</CommandList>
			</Command>,
		);
		const list = document.querySelector('[data-slot="command-list"]') as HTMLElement;
		let top = 0;
		Object.defineProperty(list, 'scrollTop', { get: () => top, set: (v: number) => { top = v; }, configurable: true });
		list.scrollTop = 88;
		fireEvent.change(screen.getByPlaceholderText('Jump to'), { target: { value: 'dr' } });
		await screen.findByText('Drafts');
		expect(list.scrollTop).toBe(0);
	});
});

// Rule 4 (engineering/motion.md): the palette is opened from the keyboard many times a day, so it appears and leaves at
// once. Found zooming like any dialog by the ui-kit inbox motion test (2026-12-23).
describe('CommandDialog', () => {
	it('opens with no fade or zoom on its box or its overlay', () => {
		const real = window.matchMedia;
		window.matchMedia = ((q: string) => ({ matches: q.includes('pointer: fine'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
		try {
			render(<CommandDialog open title="Commands"><CommandInput placeholder="Search" /></CommandDialog>);
		} finally {
			window.matchMedia = real;
		}
		const anim = /animate-in|animate-out|zoom-in-95|fade-in-0/;
		expect((document.querySelector('[data-slot="dialog-content"]') as HTMLElement).className).not.toMatch(anim);
		expect((document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement).className).not.toMatch(anim);
	});
});
