import { render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PENDING_ATTR, PILL_SELECTOR } from '@/lib/compose/pill-context';

// A layout that colors its pills, with no preview to read a color from.
vi.mock('@/lib/compose/pill-sheet', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/lib/compose/pill-sheet')>()),
	contextClasses: () => new Set(['kpi']),
	pillSheetReady: () => true,
	liveFrame: () => null,
	syncPillSheet: () => {},
}));

import { ComposeView } from './ComposeView';

const deck = (mode: string) => `---\npalette: ardesia\ncolor-mode: ${mode}\n---\n\n<!-- @meta{kpi} -->\n\n## Revenue\n\n1. 2.4%\n   - Churn\n   - target \`{At risk}\`\n`;

// Leaving the slides in place (root-attrs.ts) saves the rebuild that also dropped each pill's old color.
it('a deck setting takes the old color off a pill its layout colors', async () => {
	const { container, rerender } = render(<ComposeView source={deck('light')} onChange={() => {}} />);
	const pill = await waitFor(() => {
		const el = container.querySelector<HTMLElement>(PILL_SELECTOR);
		expect(el?.hasAttribute(PENDING_ATTR)).toBe(true);
		return el as HTMLElement;
	});
	pill.style.setProperty('--fey-pill-bg', 'red');
	pill.removeAttribute(PENDING_ATTR);
	rerender(<ComposeView source={deck('dark')} onChange={() => {}} />);
	await waitFor(() => expect(pill.hasAttribute(PENDING_ATTR)).toBe(true));
	expect(pill.isConnected).toBe(true);
	expect(pill.style.getPropertyValue('--fey-pill-bg')).toBe('');
});
