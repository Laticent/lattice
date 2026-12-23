// A lens's cut keeps each slide's full-deck place (lib/core/lente-places.mjs), as the CLI's `--lens` does, now that the
// Studio shows a deck's front-matter `style:` (engineering/decisions/2026-12-22-positional-css.md §3b). The rewrite loads
// on demand (lente-places-load-stub.js); this is how a lens caller waits for it. Every caller that cuts or hashes a lens
// (the lens view, Present's reader gate, the Lenses panel) takes `useLensPlaces` and computes nothing until it says ready,
// so no cut, eligibility or approval hash is ever taken without the places and kept after they load.
import * as React from 'react';
import { latticeCutAdapter } from '../../../lib/core/lente-cut.mjs';
import { wantsPositional } from '../../../lib/core/positional-gate.js';
import type { Doc } from './lente-host';
import loadLensPlaces, { installLensPlaces, lensPlacesInstalled } from './lente-places-load-stub.js';

/** Whether a lens cut of `deck` is the CLI's cut now: always for a deck that could hold no positional rule, otherwise
 *  once the place rewrite has loaded. Starts the load when it is needed, and renders again when it lands. A load that
 *  fails leaves it false: a lens under a rule for the wrong slide would be a confident wrong answer. */
export function lensPlacesReady(deck: string): boolean {
	return lensPlacesInstalled() || !wantsPositional(deck);
}

export function useLensPlaces(deck: string): boolean {
	const ready = lensPlacesReady(deck);
	const [, landed] = React.useState(0);
	React.useEffect(() => {
		if (ready) return;
		let live = true;
		installLensPlaces().then(
			() => live && landed((n) => n + 1),
			(e) => console.warn('lattice: the lens place rewrite did not load', e),
		);
		return () => {
			live = false;
		};
	}, [ready]);
	return ready;
}

/**
 * A deck made of some of `full`'s slides (Present's presented set: hidden slides out, or a lens's slides), with every
 * rule that picks a slide by its place rewritten to the place each slide takes in it, so a slide keeps the look its
 * place in the full deck gave it, as the CLI's player and `--lens` do (lib/core/lente-places.mjs). `places` is each
 * slide's full-deck slide, 1-based. As written until the rewrite has loaded (`useLensPlaces`), and when nothing moved.
 */
export function withPresentedPlaces(deck: string, places: readonly number[], full: Doc<unknown>): string {
	return loadLensPlaces()?.withFullDeckPlaces(deck, places, full as never, latticeCutAdapter) ?? deck;
}
