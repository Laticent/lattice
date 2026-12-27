import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { expect, it } from 'vitest';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from './select';

const CITIES = ['Rome', 'Milan', 'Turin', 'Genoa'];
let mounted = new Set<string>();

/** A row's content, counted while it is mounted. */
function Row({ city }: { city: string }) {
	React.useEffect(() => {
		mounted.add(city);
		return () => void mounted.delete(city);
	}, [city]);
	return <>{city}</>;
}

function Picker({ start = 'Milan' }: { start?: string }) {
	const [city, setCity] = React.useState(start);
	return (
		<>
			<button type="button" onClick={() => setCity('Turin')}>Set Turin</button>
			<Select value={city} onValueChange={setCity}>
				<SelectTrigger aria-label="City"><SelectValue placeholder="Pick one" /></SelectTrigger>
				<SelectContent>
					<SelectGroup>
						<SelectLabel>Italy</SelectLabel>
						{CITIES.map((c) => <SelectItem key={c} value={c}><Row city={c} /></SelectItem>)}
					</SelectGroup>
				</SelectContent>
			</Select>
		</>
	);
}

const trigger = () => screen.getByRole('combobox', { name: 'City' });

// Settings opens a dozen lists at once: a closed one must cost one row, not all of them.
it('mounts only the chosen row until the trigger is focused', () => {
	mounted = new Set();
	render(<Picker />);
	expect(trigger().textContent).toBe('Milan');
	expect([...mounted]).toEqual(['Milan']);
	// The value can still change from outside, and the trigger shows the new row.
	fireEvent.click(screen.getByRole('button', { name: 'Set Turin' }));
	expect(trigger().textContent).toBe('Turin');
	expect([...mounted]).toEqual(['Turin']);
});

it('mounts nothing, and shows the placeholder, when no row is chosen', () => {
	mounted = new Set();
	render(<Picker start="" />);
	expect(trigger()).toHaveTextContent('Pick one');
	expect(mounted.size).toBe(0);
});

it('a letter typed on the closed, focused trigger picks a row the list had not mounted', async () => {
	render(<Picker />);
	const user = userEvent.setup();
	await user.tab();
	await user.tab();
	expect(trigger()).toHaveFocus();
	await user.keyboard('g');
	expect(trigger()).toHaveTextContent('Genoa');
	expect(screen.queryByRole('listbox')).toBeNull();
});

it('opens with every row', async () => {
	render(<Picker />);
	fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
	expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(CITIES);
});

it('shows the same value element before and after the first touch', () => {
	render(<Picker />);
	const value = () => trigger().querySelector('[data-slot="select-value"]')?.outerHTML;
	const before = value();
	expect(before).toContain('Milan');
	fireEvent.focus(trigger());
	expect(value()).toBe(before);
});
