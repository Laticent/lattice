/**
 * docs/src/lib/chat-read.ts
 *
 * WHAT THE CHAT READS: Lente's built-in `chat` lens (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.5),
 * every written slide, hidden ones included, by its written place. The Studio chat's `deckSlides`
 * (../components/studio/mastro-agent.ts) reads its slides here.
 */

import { openDeck } from '../../../lib/core/lente-host.mjs';
import { CHAT_LENS_ID, type Doc, lensMembers } from './lente-host';

/** The deck as the chat last read it: one Lente Doc, advanced from source to source (`type`), so a turn's next draft or
 *  the cost readout's next keystroke re-reads only what changed. */
let last: { source: string; doc: Doc<unknown>; slides: string[] } | null = null;

/** A deck's slides as the chat reads them, numbered from 1 by their place in the array. A unit the source says renders
 *  nothing (a lead chunk of link definitions) is no slide: the kernel's numbers, which the chat's edit tools splice by,
 *  skip it too. A blank deck has none. The caller gets its own array. */
export function chatSlides(source: string): string[] {
	const text = String(source ?? '');
	if (last?.source !== text) {
		const doc = last ? last.doc.type(text).doc : (openDeck(text) as Doc<unknown>);
		const renders = doc.adapter.source.renders;
		const slides = lensMembers(doc, CHAT_LENS_ID)
			.filter((i) => !renders || renders(doc.state, i))
			.map((i) => doc.unitText(i).trim());
		last = { source: text, doc, slides: slides.every((s) => !s) ? [] : slides };
	}
	return last.slides.slice();
}
