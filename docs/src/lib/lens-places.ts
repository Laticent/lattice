// A lens's cut keeps each slide's full-deck place (lib/core/lente-places.mjs), as the CLI's `--lens` does, now that the
// Studio shows a deck's front-matter `style:` (engineering/decisions/2026-12-22-positional-css.md §3b). The rewrite loads
// on demand (lente-places-load-stub.js); this is how a caller that cuts waits for it. The lens view and Present take
// `useLensPlaces`, and the Lenses panel's preview awaits `installLensPlaces`, so no cut is taken without the places and
// kept after they load. Present's reader gate and the v2 approval hash read units, never a cut, so they do not wait.
// This module loads with the Studio, so it imports nothing heavy: the cut's adapter is passed in by the caller.
import * as React from 'react';
import positionalGate from '../../../lib/core/positional-gate.js';
import type { Doc } from './lente-host';
import loadLensPlaces, { installLensPlaces, lensPlacesInstalled } from './lente-places-load-stub.js';

const { wantsPositional } = positionalGate;

/** Whether a lens cut of `deck` is the CLI's cut now: always for a deck that could hold no positional rule, otherwise
 *  once the place rewrite has loaded. */
export function lensPlacesReady(deck: string): boolean {
	return lensPlacesInstalled() || !wantsPositional(deck);
}

// A failed load is retried after these waits; past the last, the caller goes on with the cut as written. A lens or a
// presented set under a rule for the wrong slide is a wrong answer, but one that holds Present and the Stage window on
// a blank slide for good is worse (the #4485 inversion): a tab whose chunks a deploy replaced never loads the rewrite.
const RETRY_MS = [1000, 4000];

/** `lensPlacesReady`, as a hook: starts the load when it is needed, renders again when it lands, and says ready after a
 *  load that failed every retry, with the cut then kept as written. */
export function useLensPlaces(deck: string): boolean {
	const ready = lensPlacesReady(deck);
	const [gaveUp, setGaveUp] = React.useState(false);
	const [, landed] = React.useState(0);
	React.useEffect(() => {
		if (ready || gaveUp) return;
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const attempt = (tries: number) =>
			installLensPlaces().then(
				() => live && landed((n) => n + 1),
				(e) => {
					if (!live) return;
					if (tries < RETRY_MS.length) {
						timer = setTimeout(() => attempt(tries + 1), RETRY_MS[tries]);
						return;
					}
					console.warn('lattice: the lens place rewrite did not load; slides keep the places as written', e);
					setGaveUp(true);
				},
			);
		attempt(0);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [ready, gaveUp]);
	return ready || gaveUp;
}

/**
 * A deck made of some of `full`'s slides (Present's presented set: hidden slides out, or a lens's slides), with every
 * rule that picks a slide by its place rewritten to the place each slide takes in it, so a slide keeps the look its
 * place in the full deck gave it, as the CLI's player and `--lens` do (lib/core/lente-places.mjs). `places` is each
 * slide's full-deck slide, 1-based; `adapter` is the lens cut's (lib/core/lente-cut.mjs `latticeCutAdapter`), passed in
 * so this module, which the Studio loads at boot, does not pull the cut in with it. As written until the rewrite has loaded (`useLensPlaces`), and when nothing moved.
 */
export function withPresentedPlaces(deck: string, places: readonly number[], full: Doc<unknown>, adapter: unknown): string {
	return loadLensPlaces()?.withFullDeckPlaces(deck, places, full as never, adapter as never) ?? deck;
}
