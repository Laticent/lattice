import { waitFor } from '@testing-library/react';
import { STUDIO_PANELS } from '@/components/studio/studio-panels';

// The Studio's panels load on first open and show a look-alike shell until they arrive
// (`components/studio/lazy-panel.tsx`). A sheet's shell is a separate dialog element from the
// loaded sheet, so a test must wait for the shell to go before it queries the panel — a handle
// taken on the shell goes stale when the real sheet replaces it.

/** Resolve once no panel shell is on screen. A sheet holds its shell for its 500 ms slide-in. */
export async function waitForPanels(): Promise<void> {
	await waitFor(() => {
		if (document.querySelector('[data-panel-shell]')) throw new Error('a panel is still loading');
	}, { timeout: 5000 });
}

/**
 * Load the six panels before the Studio renders, as a warmed Studio would have. A jsdom test that
 * opens a panel then sees the panel on its first frame, never the shell, so it cannot race the
 * load. Use it (`beforeAll(loadStudioPanels)`) in every file that renders the Studio; the shells
 * have their own tests (`lazy-panel.test.tsx`, `docs/e2e/panel-shells.spec.ts`).
 */
export async function loadStudioPanels(): Promise<void> {
	await Promise.all(STUDIO_PANELS.map((panel) => panel.load()));
}

/**
 * Load Foundry before the Studio renders, for a file that opens it. Foundry is its own
 * `React.lazy` split (StudioShell.tsx), not one of the six panels, so `loadStudioPanels` leaves
 * it cold, and the first open in a file then transforms and loads the whole module inside the
 * test's `waitFor` for the Theme specimen. Under 4-way CPU contention that took longer than the
 * 3 s `asyncUtilTimeout` (`studio.theme-depth.test.tsx`, run 1 of the named loop, 2026-11-15).
 * Measured under 4 CPU burners, that file alone, 10 runs each: the first open waited 1485-1945 ms
 * cold and 3-564 ms warmed. Warmed, React.lazy finds the module in the cache and the wait times
 * only the render. A
 * returning user's Studio is warmed the same way (`studio-warm.ts`).
 */
export async function loadFoundry(): Promise<void> {
	await import('@/components/studio/Foundry');
}

/**
 * Load the chunks the Studio fetches on demand mid-test, for a file whose tests reach them: the
 * deck reader (`import('./deck-import')` in StudioShell's `importDeckFile`), Present (its
 * `React.lazy` loader also loads the authoring core) and the Coach (`coachCore`). Same reason as
 * `loadFoundry`: cold, each load ran inside a test's 3 s wait. Measured on 4 cores, cold, that
 * module alone: Present 1.31-1.39 s idle and 2.36-2.68 s with 8 CPU burners; the Coach core plus
 * its finding card 0.47-0.48 s idle. The import test failed its wait once in CI (docs-test job
 * 161596614093), and a `deck-import` held back 6 s reproduces that message. Keep the list in step
 * with those loaders: a chunk missing here only makes its test pay the cold load again.
 */
export async function loadOnDemandChunks(): Promise<void> {
	await Promise.all([
		import('@/components/studio/deck-import'),
		import('@/components/studio/PresentOverlay'),
		import('@/playground/authoring-door.js').then((door) => door.loadAuthoring()),
		import('@/components/studio/coach/coach-core'),
		import('@/components/studio/coach/FindingCard'),
	]);
}
