// The hand-over between the deck store (studio-store.ts) and its vault side (deck-shelf-io.ts, loaded on first use).
// studio-store binds its internals here when it loads; deck-shelf-io reads them from here, so it never imports
// studio-store back (a cycle the quality gate's no-circular rule refuses). Every surface that loads deck-shelf-io
// runs inside the Studio, which loads studio-store at startup, so the internals are bound before any call.

import type { shelfInternals } from './studio-store';

export type ShelfInternals = typeof shelfInternals;

let bound: ShelfInternals | null = null;

/** studio-store.ts calls this once, as it loads. */
export function bindShelf(internals: ShelfInternals): void {
	bound = internals;
}

/** The store's internals, for deck-shelf-io.ts only. */
export function shelfOf(): ShelfInternals {
	if (!bound) throw new Error('feybon: the deck store (studio-store.ts) must load before its vault side');
	return bound;
}

/** `<prefix><page>`: the Web Lock a page holds while it is open. */
export const TAB_LOCK = 'feybon-tab-';
/** `<prefix><page>-<deck id>`: what a page typed and the vault does not hold yet (typed-records.ts). Here, so the Studio's
 *  first load can sweep the entries without loading that module. */
export const TYPED_PREFIX = 'feybon-studio-typed-';
