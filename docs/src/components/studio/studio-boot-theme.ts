// The island's second module: starts the packed base (159KB gzipped, 183KB with pane twins) and the page's palette downloading, beside the
// engine that ./studio-boot has just started. They go into the fetcher's shared per-`themeBase` cache, the one the preview's
// own fetcher reads. Fetched only: registering them waits for the engine, and the preview does that.
//
// Apart from ./studio-boot because it asks the store which deck this page opens: a deck that may hold panes needs the packed
// base with pane twins, and the other one would be 160KB for nothing. The store is code the shell needs anyway, but the
// engine's download must not wait for it.
import { createThemeFetcher } from '@/lib/theme-fetch';
import paneDetect from '../../../../lib/core/pane-detect.js';
import { bootUrl } from './studio-boot';
import { deckSourceFor, loadBootDeck } from './studio-store';

declare global {
	interface Window {
		/** studio.astro's head seed: the packed base with pane twins, fetched beside a newcomer's bake; null when it did not load. */
		__studioPackedBase?: Promise<string | null>;
	}
}

try {
	const themeBase = bootUrl('themeBase');
	if (themeBase) {
		const { palette, mode } = document.documentElement.dataset;
		// The seed runs only for the welcome deck, which has a pane slide: the bake's build fails if it ever has none.
		const seeded = window.__studioPackedBase;
		// The fetcher holds it from here: a global would keep its 1.5 MB of text for the life of the page.
		window.__studioPackedBase = undefined;
		createThemeFetcher(themeBase, { live: true }).prefetchLive(palette || 'cuoio', mode === 'dark' ? 'dark' : 'light', seeded ? true : paneDetect.mayHavePanes(deckSourceFor(loadBootDeck())), seeded);
	}
} catch {
	// Saved data this cannot read is the shell's to report: a throw here would stop the island before its error card exists.
}
