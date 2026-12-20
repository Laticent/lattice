import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StudioShell from './StudioShell';

// The component catalog's FIRST fetch waits for the first slide (StudioShell, first-slide.ts): 93 KB of catalog raced
// the slide's own boot for the same pipe and cost a Fast 4G first visit about 0.5 s of first paint. Nothing the first
// slide shows reads it. This file holds the gate closed, so it can see that the fetch waits, and then opens it.
// No panel opens here, so the panels are not preloaded (`loadStudioPanels` is a cold transform that outlasts the hook
// timeout on a loaded machine).
//
// Opening the gate also starts the Studio's after-first-slide work, each piece a lazy import: the editors' warm-up at
// once, the Coach's first assessment after 400 ms (coach-core and the lint core), the Compose lint pass after 1 s
// (deck-lint), the panel warm-ups after a pause. An import still loading when the file ends fails the run on an
// EnvironmentTeardownError blamed on this file (run 49179197683, which ejected #4153 from the merge queue). So the test
// waits for the assessment (`data-assessed-chars` on the root), unmounts, which cancels the timers not yet fired, and
// then waits for every import already started (`vi.dynamicImportSettled`).

const gate = vi.hoisted(() => {
	let open: () => void = () => {};
	const shown = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { shown, open: () => open() };
});
vi.mock('./first-slide', async (importOriginal) => ({ ...(await importOriginal<typeof import('./first-slide')>()), firstSlideShown: gate.shown }));
vi.mock('@/components/DeckPreview', () => ({
	default: ({ 'aria-label': label }: { 'aria-label'?: string }) => <div data-testid="deck-preview">{label}</div>,
}));

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
	localStorage.clear();
});

const options = { themeBase: '/palettes/', engineUrl: '/e.js', runtimeUrl: '/r.js' } as never;
const CATALOG_URL = '/studio/component-catalog.json';

describe('StudioShell — the catalog waits for the first slide', () => {
	it('fetches nothing from the catalog until the first slide is shown, then fetches it', async () => {
		const spy = vi.fn(async () => new Response('[]', { status: 200 }));
		globalThis.fetch = spy as never;
		const { container, unmount } = render(<StudioShell options={options} catalogUrl={CATALOG_URL} />);
		// `render` ran the mount effects, where the fetch used to start; flush what they queued. The gate is still closed.
		await act(async () => {});
		expect(spy).not.toHaveBeenCalledWith(CATALOG_URL);
		gate.open();
		await waitFor(() => expect(spy).toHaveBeenCalledWith(CATALOG_URL));
		// The work the open gate started: the first assessment, then every lazy import still loading.
		await waitFor(() => expect(container.querySelector('[data-studio-root]')).toHaveAttribute('data-assessed-chars'));
		unmount();
		await vi.dynamicImportSettled();
	});
});
