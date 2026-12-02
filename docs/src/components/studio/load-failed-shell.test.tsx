import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chunkLoadMessage } from '@/lib/chunk-load';
import { lazyPanel, PanelLoader } from './lazy-panel';
import { LoadFailedShell } from './load-failed-shell';

// The phone's Menu and the crash report draw nothing while they load. A FAILED load must still say so
// (#3645 review): before LoadFailedShell, their `shell={() => null}` dropped the error card PanelLoader passed.
const failure = new TypeError('Failed to fetch dynamically imported module: /_astro/StudioDrawer.abc.js');
const Never = () => <div data-testid="panel">panel</div>;
const shell = (body?: React.ReactNode) => (
	<LoadFailedShell open onOpenChange={() => {}} title="Menu">
		{body}
	</LoadFailedShell>
);

describe('LoadFailedShell', () => {
	it('shows the chunk-load card when the panel fails to load', async () => {
		const panel = lazyPanel('Menu', () => Promise.reject(failure));
		render(<PanelLoader panel={panel} shell={shell}>{(P: typeof Never) => <P />}</PanelLoader>);
		expect(await screen.findByText(chunkLoadMessage())).toBeInTheDocument();
	});

	it('draws nothing while the panel is still loading', async () => {
		const panel = lazyPanel('Menu', () => new Promise<typeof Never>(() => {}));
		const { container } = render(<PanelLoader panel={panel} shell={shell}>{(P: typeof Never) => <P />}</PanelLoader>);
		await act(async () => {});
		expect(container).toBeEmptyDOMElement();
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
