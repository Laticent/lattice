import { act, cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StudioIsland from './StudioIsland';

vi.mock('./studio-boot', () => ({}));
vi.mock('@/lib/device-gate', () => ({ startDeviceGate: () => {} }));
vi.mock('./lint-vocab-names', () => ({ withUnpackedNames: (v: unknown) => v }));
vi.mock('./StudioShell.tsx', () => ({ default: () => <p>the app</p> }));

const island = () => render(<StudioIsland {...({} as ComponentProps<typeof StudioIsland>)} />);

/** The page as the build leaves it while the whole sheet is on the wire (scripts/lib/opening-css.mjs). */
function splitPage() {
	const link = document.createElement('link');
	link.id = 'studio-sheet';
	link.media = 'print';
	document.head.append(link);
	let settle: () => void = () => {};
	window.__studioSheet = new Promise((resolve) => {
		settle = resolve;
	});
	return () => {
		link.media = 'all';
		settle();
	};
}

afterEach(() => {
	cleanup();
	document.querySelector('#studio-sheet')?.remove();
	delete window.__studioSheet;
});

describe('StudioIsland and the page stylesheet', () => {
	it('starts the app only once the whole sheet is in', async () => {
		const settle = splitPage();
		island();
		expect(screen.queryByText('the app')).toBeNull();
		await act(async () => settle());
		expect(screen.queryByText('the app')).not.toBeNull();
	});

	it('starts at once when the sheet is already in', () => {
		splitPage()();
		island();
		expect(screen.queryByText('the app')).not.toBeNull();
	});

	it('starts at once on a page whose sheet was not split', () => {
		island();
		expect(screen.queryByText('the app')).not.toBeNull();
	});
});
