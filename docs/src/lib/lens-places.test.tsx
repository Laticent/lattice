// A lens's cut in the Studio keeps each slide's full-deck place, as `--lens` does (lib/core/lente-places.mjs), now that the
// Studio shows the deck's `style:` (engineering/decisions/2026-12-22-positional-css.md §3b). The docs build swaps the cut's
// loader for the on-demand stand-in (docs/astro.config.mjs); this suite does the same, so it runs the site's code path.
// Pinned: no lens view is ever cut before the rewrite loads (the race the plan review named), a cut taken before it does
// not outlive it, and a deck with no positional rule loads nothing.

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/core/lente-places-load.js', async () => await import('./lente-places-load-stub.js'));
// The rewrite's chunk lands only when the test opens this gate, so the cut module always arrives first: the race the
// plan review named, forced rather than left to load order.
let openGate: () => void = () => {};
const gate = new Promise<void>((resolve) => {
	openGate = resolve;
});
vi.mock('../../../lib/core/lente-places.mjs', async (importOriginal) => {
	await gate;
	return await importOriginal();
});

import { latticeCutAdapter } from '../../../lib/core/lente-cut.mjs';
import { useLensEditorSample } from '../components/studio/use-lens-view';
import { lensPlacesReady, useLensPlaces, withPresentedPlaces } from './lens-places';
import { openDoc } from './lente-host';
import { installLensPlaces, lensPlacesInstalled } from './lente-places-load-stub.js';

const FM = '---\npalette: indaco\nstyle: |\n  section:nth-of-type(3) h1 { color: rgb(200, 30, 30); }\n---\n\n';
const SLIDES = ['# One', '# Two', '# Three'];
const SEP = '\n\n---\n\n';

describe('the lens place rewrite in the Studio', () => {
	// The rewrite is module state, loaded once: the deck that needs none runs first, and each later test loads it itself.
	it('a deck with no positional rule is ready at once and loads nothing', () => {
		const plain = '---\npalette: indaco\nstyle: "h1{color:red}"\n---\n\n# One';
		const { result } = renderHook(() => useLensPlaces(plain));
		expect(result.current).toBe(true);
		expect(lensPlacesInstalled()).toBe(false);
	});

	it('a lens view is never cut before the rewrite loads, and is cut with the places once it has', async () => {
		expect(lensPlacesReady(FM + SLIDES.join(SEP))).toBe(false);
		await import('../../../lib/core/lente-cut.mjs');
		const { result } = renderHook(() => useLensEditorSample('short', FM, SLIDES, [SLIDES[0], SLIDES[2]], [0, 2]));
		// Before: the view's own slides, the fallback the hook has always shown while the cut loads, even once the cut
		// module is in. Never a cut taken without the places, which `--lens` would not make.
		const fallback = FM + [SLIDES[0], SLIDES[2]].join(SEP);
		// The hook's own import of the (already loaded) cut module settles before this one, which registered later; `act`
		// then flushes the state it set. A signal, not a sleep (HARD RULE #32).
		await act(async () => {
			await import('../../../lib/core/lente-cut.mjs');
		});
		expect(result.current).toBe(fallback);
		openGate();
		await waitFor(() => expect(result.current).toMatch(/:nth-of-type\(2\)/));
		expect(lensPlacesInstalled()).toBe(true);
		// The full deck's third slide is the lens's second: the rule follows it, and the old place is gone.
		expect(result.current).not.toContain('section:nth-of-type(3)');
		expect(result.current).toContain('# Three');
		expect(result.current).not.toContain('# Two');
	});

	it("Present's set, a hidden slide out, keeps each slide's full-deck look (after the rewrite has loaded)", async () => {
		// Loads the rewrite itself, so it holds when run alone (HARD RULE #32).
		openGate();
		await installLensPlaces();
		const hidden = ['# One', '<!-- @meta{hide} -->\n\n# Two', '# Three'];
		const full = openDoc(latticeCutAdapter, FM + hidden.join(SEP));
		const presented = withPresentedPlaces(FM + [hidden[0], hidden[2]].join(SEP), [1, 3], full, latticeCutAdapter);
		expect(presented).toMatch(/section:is\(:nth-of-type\(2\)\) h1/);
		expect(presented).not.toContain('section:nth-of-type(3)');
		// Nothing moved: the deck as written, byte for byte.
		const all = FM + SLIDES.join(SEP);
		expect(withPresentedPlaces(all, [1, 2, 3], openDoc(latticeCutAdapter, all), latticeCutAdapter)).toBe(all);
	});
});
