import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { type SettingsGroup, SettingsSectionTitle, SettingsWindow } from './settings-window';

const GROUPS: SettingsGroup[] = [
	{ label: 'Account', sections: [{ id: 'profile', label: 'Profile' }, { id: 'mail', label: 'Mail', status: { text: 'Not connected', tone: 'warn' } }] },
	{ label: 'Advanced', sections: [{ id: 'advanced', label: 'Advanced' }] },
];

function Harness({ phone, start = null }: { phone: boolean; start?: string | null }) {
	const [value, setValue] = React.useState<string | null>(start);
	return (
		<SettingsWindow groups={GROUPS} value={value} onValueChange={setValue} phone={phone}>
			{value ? <SettingsSectionTitle>{GROUPS.flatMap((g) => g.sections).find((s) => s.id === value)?.label}</SettingsSectionTitle> : null}
		</SettingsWindow>
	);
}

describe('SettingsWindow', () => {
	it('from 768px up: the list beside the open section, the open row marked', () => {
		render(<Harness phone={false} start="profile" />);
		expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeTruthy();
		expect(screen.getByRole('button', { name: /^Profile/ }).getAttribute('aria-current')).toBe('page');
		expect(screen.getByRole('heading', { name: 'Profile' })).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: /^Mail/ }));
		expect(screen.getByRole('heading', { name: 'Mail' })).toBeTruthy();
		expect(screen.getByText('Not connected')).toBeTruthy();
	});

	it('a group of one named as its section shows no heading', () => {
		render(<Harness phone={false} start="profile" />);
		expect(screen.getAllByText('Advanced')).toHaveLength(1);
	});

	it('on a phone: the list, then a pushed section with Back; focus lands on the title, then back on the row', async () => {
		render(<Harness phone />);
		expect(screen.queryByRole('heading')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: /^Mail/ }));
		const title = await screen.findByRole('heading', { name: 'Mail' });
		expect(screen.queryByRole('navigation')).toBeNull();
		await waitFor(() => expect(document.activeElement).toBe(title));
		fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
		const row = await screen.findByRole('button', { name: /^Mail/ });
		await waitFor(() => expect(document.activeElement).toBe(row));
	});
});
