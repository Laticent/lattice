// HOW MANY PAGES EACH SLIDE MAKES, for the Studio's preview, Present and the deck chip: Lente counts
// (lib/core/lente-host.mjs `pageRuns`, corrected by what a render measured: studio-store `deckPages`), and this module only decides which
// pane rule rides along. The rule lives in ./pane-pages, which loads lazily for a deck with a pane marker
// (it keeps the lint core out of the Studio's boot), so until it arrives a panes deck either waits (the chip)
// or counts its panes whole (the preview, as before the rule loads). A deck with no pane marker needs no rule.

import * as React from 'react';
import type { DeckIndex } from '@/lib/deck-outline';
import { openDeck, pageRuns } from '../../../../lib/core/lente-host.mjs';
import { frontMatterBlock } from '../../lib/front-matter';
import { deckPages, onPagesMeasured, pagesLabel, pagesMeasuredRev, storeDeckPages } from './studio-store';

/** The lazily loaded pane module, or null before it arrives. */
type PaneRuleMod = { paneRule(deck: string): (unitText: string) => number } | null;

/** The pane rule for `deck` when the deck has a pane marker and the module has loaded, else none. */
function piecesFor(mod: PaneRuleMod, hasPaneMarker: boolean, deck: string): { pieces?: (unitText: string) => number } {
	return hasPaneMarker && mod ? { pieces: mod.paneRule(deck) } : {};
}

/** `runs`, or undefined when every slide is one page and no pane rule applies, so the preview renders as it always
 *  has. A panes deck always hands over its map, even when nothing splits: the shared position guard
 *  (lib/diagnostics/slice-equivalence-core.mjs `positionIsTrustworthy`) cannot tell by itself. */
function mapOrNone(runs: number[], panesOn: boolean): number[] | undefined {
	return !panesOn && runs.every((n) => n === 1) ? undefined : runs;
}

/** The editor preview's map: the pages each viewed slide makes in the preview's render (hidden slides included,
 *  heading parts and split panes each one page, a leading link definition none), picked by `viewChunks`. */
export function previewPageRuns(ix: DeckIndex, viewChunks: readonly number[], mod: PaneRuleMod, hasPaneMarker: boolean, deck: string): number[] | undefined {
	const runs = pageRuns(ix.doc, piecesFor(mod, hasPaneMarker, deck));
	return mapOrNone(
		viewChunks.map((c) => runs[c] ?? 1),
		hasPaneMarker && !!mod,
	);
}

/** Present's map, counted on the presented deck itself (`frontMatter` + the set), so its slides ARE the set under any
 *  lens, hidden slides already out. Undefined when Lente reads the set as a different number of slides. */
export function presentPageRuns(set: readonly string[], frontMatter: string, sep: string, mod: PaneRuleMod, hasPaneMarker: boolean): number[] | undefined {
	const deck = frontMatter + set.join(sep);
	const doc = openDeck(deck);
	if (doc.units.length !== set.length) return undefined;
	return mapOrNone(pageRuns(doc, piecesFor(mod, hasPaneMarker, deck)), hasPaneMarker && !!mod);
}

/** The pages the deck makes as last known (`deckPages`), with the pane rule once it loads: every slide, or only `units`
 *  (a lens's view). The deck chip (engineering/decisions/2026-12-11-lente-deck-state-machine.md §6), the switcher's row
 *  for the open deck and the status bar all read it, so they name the same number. */
export function shownPages(ix: DeckIndex, mod: PaneRuleMod, hasPaneMarker: boolean, deck: string, units?: readonly number[]): number {
	return deckPages(ix, frontMatterBlock(deck), { units, ...piecesFor(mod, hasPaneMarker, deck) });
}

/** The open deck's pages for the shell: `inView` (the status strip's caption, the lens's view),
 *  `label` (the switcher's open row) and `chip` (the deck chip, null while a panes deck's rule loads, so its number
 *  never changes in front of the reader). A count a render measures recounts them, and reaches the open deck's row in
 *  the switcher at once, without waiting for another save (studio-store `storeDeckPages`). */
export function useDeckPages(ix: DeckIndex, mod: PaneRuleMod, hasPaneMarker: boolean, deck: string, deckId: string, viewChunks: readonly number[]) {
	const rev = React.useSyncExternalStore(onPagesMeasured, pagesMeasuredRev, pagesMeasuredRev);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `rev` is a recount trigger: a render measured a count `deckPages` reads.
	const total = React.useMemo(() => shownPages(ix, mod, hasPaneMarker, deck), [ix, mod, hasPaneMarker, deck, rev]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when a render measures a count, with this render's values.
	React.useEffect(() => {
		if (rev) storeDeckPages(deckId, deck, total);
	}, [rev]);
	const inView = React.useMemo(() => (viewChunks.length === ix.units.length ? total : shownPages(ix, mod, hasPaneMarker, deck, viewChunks)), [total, ix, mod, hasPaneMarker, deck, viewChunks]);
	const label = pagesLabel(total);
	return { inView, label, chip: hasPaneMarker && !mod ? null : label };
}
