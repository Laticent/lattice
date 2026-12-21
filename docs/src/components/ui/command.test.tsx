import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from './command';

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
