import * as React from 'react';
import { type Doc, type LensRegistry, lensMembers } from '@/lib/lente-host';
import { presentationIndices } from '../../lib/deck-lint';
import { useLensPlaces } from '../../lib/lens-places';
import { SLIDE_SEP } from './deck-ops';

/**
 * The slides a Compose view shows, as indices into the deck. A lens that selects by section (Lente note §3.2) is read
 * off the deck's Doc, which knows its sections; a tag lens as before. Hidden slides are never in a view either way.
 */
export function lensViewChunks(slides: string[], composeLens: string, lensReg: LensRegistry, doc: Doc<unknown>): number[] {
	if (composeLens === 'full') return slides.map((_, i) => i);
	const def = lensReg.lenses.find((l) => l.id === composeLens);
	if (def?.select && doc.units.length === slides.length) return lensMembers(doc, composeLens, def).filter((i) => !doc.hidden(i));
	return presentationIndices(slides, composeLens, lensReg);
}

/** Where the preview starts when the author picks a lens: its first member as the view reads it (so a section-select
 *  lens starts on its own first slide), the top for the full deck. Undefined when the lens has no member. */
export function lensStart(slides: string[], lens: string, lensReg: LensRegistry, doc: Doc<unknown>): number | undefined {
	return lens === 'full' ? 0 : lensViewChunks(slides, lens, lensReg, doc)[0];
}

/**
 * UNDER A LENS, THE DECK A READER GETS (the Lente note §4.3): the same cut `--lens` exports (lib/core/lente-cut.mjs), so
 * a carried setting from a slide outside the lens still reaches its slides, and the author approves what ships. Loaded
 * on the first lens preview, so a session that never picks a lens never carries it. Until it loads, and in the full
 * deck, the view's slides as they are.
 */
export function useLensEditorSample(composeLens: string, previewFm: string, slides: string[], viewSlides: string[], viewChunks: number[]): string {
	const [lensCut, setLensCut] = React.useState<typeof import('../../../../lib/core/lente-cut.mjs') | null>(null);
	React.useEffect(() => {
		if (composeLens === 'full' || lensCut) return;
		let live = true;
		import('../../../../lib/core/lente-cut.mjs').then((m) => live && setLensCut(m));
		return () => {
			live = false;
		};
	}, [composeLens, lensCut]);
	// The cut waits for the place rewrite too (lens-places.ts), so a slide keeps its full-deck look under the deck's
	// `style:`; `placesReady` is a dependency, so a cut taken before the rewrite loaded is not kept after.
	const deck = React.useMemo(() => previewFm + slides.join(SLIDE_SEP), [previewFm, slides]);
	const placesReady = useLensPlaces(composeLens === 'full' ? '' : deck);
	return React.useMemo(() => {
		const cut = composeLens !== 'full' && lensCut && placesReady ? lensCut.lensPreviewDeck(deck, viewChunks, slides.length) : null;
		return cut ?? previewFm + viewSlides.join(SLIDE_SEP);
	}, [previewFm, viewSlides, composeLens, lensCut, placesReady, deck, slides.length, viewChunks]);
}
