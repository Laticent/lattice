import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { chunkLoadMessage } from '@/lib/chunk-load';

// The ⌘K palette's body loads on first use (#3644). When that load fails (offline, or a tab left open across a
// deploy), opening the palette must say so with the shared chunk-load card, not do nothing (#3645 review).
const failure = new TypeError('Failed to fetch dynamically imported module: /_astro/CommandPaletteBody.abc.js');
vi.mock('./studio-panels', async () => {
	const { lazyPanel } = await import('./lazy-panel');
	return { commandPalettePanel: lazyPanel('Command palette', () => Promise.reject(failure)) };
});

const { CommandPalette } = await import('./CommandPalette');
const { commandPalettePanel } = await import('./studio-panels');

const props = { open: true, onOpenChange: () => {} } as unknown as Parameters<typeof CommandPalette>[0];

describe('CommandPalette when its body fails to load', () => {
	it('opened inline (desktop), shows the chunk-load card beside the pill', async () => {
		await act(async () => commandPalettePanel.load());
		const { container } = render(<CommandPalette {...props} inline />);
		expect(await screen.findByText(chunkLoadMessage())).toBeInTheDocument();
		// The pill stays in the header row; the open sheet hides it from assistive tech while it is up.
		expect(container.querySelector('[data-demo="search"]')).not.toBeNull();
	});

	it('opened as the phone sheet, shows the chunk-load card', async () => {
		await act(async () => commandPalettePanel.load());
		render(<CommandPalette {...props} />);
		expect(await screen.findByText(chunkLoadMessage())).toBeInTheDocument();
	});

	it('closed, draws nothing extra', async () => {
		await act(async () => commandPalettePanel.load());
		render(<CommandPalette {...props} open={false} />);
		expect(screen.queryByText(chunkLoadMessage())).toBeNull();
	});
});
