import { configure, getConfig, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findPopup, findRegion, findSection } from './regions';

// The scoped waits must keep `screen.findByRole`'s guarantees: exactly one match, by role, name and visibility. Each
// rejection below is a case where a looser finder would hand a test the wrong element, or none, and pass.

const budget = getConfig().asyncUtilTimeout;
beforeEach(() => configure({ asyncUtilTimeout: 150 }));
afterEach(() => configure({ asyncUtilTimeout: budget }));

/** A popup outside the app, the way a Radix portal mounts it. */
function portal(html: string): HTMLElement {
	const host = document.createElement('div');
	host.innerHTML = html;
	document.body.append(host);
	return host;
}
afterEach(() => {
	for (const el of Array.from(document.body.children)) el.remove();
});

describe('findRegion', () => {
	it('returns the one element the selector names', async () => {
		render(<div data-settings-dock="">dock</div>);
		expect((await findRegion('[data-settings-dock]')).textContent).toBe('dock');
	});

	it('waits for a region that mounts after the call', async () => {
		const pending = findRegion('#late');
		setTimeout(() => portal('<div id="late">here</div>'), 30);
		expect((await pending).textContent).toBe('here');
	});

	it('waits past the default budget when the caller passes a longer one (a cold-load wait)', async () => {
		const pending = findRegion('#cold', { timeout: 1000 });
		setTimeout(() => portal('<div id="cold">loaded</div>'), 300);
		expect((await pending).textContent).toBe('loaded');
	});

	it('rejects when no element matches', async () => {
		render(<div />);
		await expect(findRegion('[data-settings-dock]')).rejects.toThrow(/found 0/);
	});

	it('rejects when two elements match, rather than picking one', async () => {
		render(<><div data-settings-dock="" /><div data-settings-dock="" /></>);
		await expect(findRegion('[data-settings-dock]')).rejects.toThrow(/found 2/);
	});
});

describe('findSection', () => {
	it('finds a settings section by name, nested sections included', async () => {
		render(
			<section aria-label="General" data-settings-section="General">
				<div data-settings-section="Developer">dev</div>
			</section>,
		);
		expect((await findSection('Developer')).textContent).toBe('dev');
		expect((await findSection('General')).getAttribute('aria-label')).toBe('General');
	});
});

describe('findPopup', () => {
	it('finds a portaled menu, and the item query runs inside it', async () => {
		render(<button type="button">Rename</button>);
		portal('<div role="menu"><div role="menuitem">Rename</div></div>');
		const menu = await findPopup('menu');
		expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
	});

	it('finds an in-app dialog by its accessible name among several', async () => {
		render(
			<>
				<div role="dialog" aria-label="Share" />
				<div role="dialog" aria-label="Present">deck</div>
			</>,
		);
		expect((await findPopup('dialog', { name: 'Present' })).textContent).toBe('deck');
	});

	it('rejects a popup with the wrong name', async () => {
		portal('<div role="dialog" aria-label="Share"></div>');
		await expect(findPopup('dialog', { name: 'Present' })).rejects.toThrow(/found 0/);
	});

	it('rejects a popup that is hidden, the way getByRole does', async () => {
		portal('<div role="menu" style="display: none"></div><div aria-hidden="true"><div role="listbox"></div></div>');
		await expect(findPopup('menu')).rejects.toThrow(/found 0/);
		await expect(findPopup('listbox')).rejects.toThrow(/found 0/);
	});

	it('rejects two open popups of the role, rather than picking one', async () => {
		portal('<div role="menu"></div>');
		portal('<div role="menu"></div>');
		await expect(findPopup('menu')).rejects.toThrow(/found 2/);
	});

	it('waits past the default budget when the caller passes a longer one (a cold-load wait)', async () => {
		const pending = findPopup('dialog', { name: 'Present' }, { timeout: 1000 });
		setTimeout(() => portal('<div role="dialog" aria-label="Present"></div>'), 300);
		expect((await pending).getAttribute('aria-label')).toBe('Present');
	});

	it('waits for a popup that opens after the call', async () => {
		const pending = findPopup('listbox');
		setTimeout(() => portal('<div role="listbox"><div role="option">Square</div></div>'), 30);
		expect(within(await pending).getByRole('option', { name: 'Square' })).toBeInTheDocument();
	});
});
