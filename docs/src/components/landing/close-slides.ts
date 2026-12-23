// The three slides the home page's close powers on (sections.tsx `Close`), read at BUILD time from
// the finished decks the close links to (exemplars/), so the screens always show the decks' own
// words. Node-only, like engine-facts.ts: the island receives the plain strings as props.
//
// Each screen renders live in the reader's palette: the deck's `palette:` is dropped, its header is
// kept, and `motion: on` lets a diagram build in as its screen powers on.
import { readFileSync } from 'node:fs';
import { deckFrontMatter, splitSlideChunks } from '../../../../lib/core/slide-boundaries.mjs';
import { sourceHasDrawnFence } from '../../../../lib/plugins/drawn-probe.mjs';

export type CloseScreen = { file: string; room: string; deck: string; drawn: boolean };

// [the deck's PDF and source, its room, the slide's number in the deck]. Order is the fan's,
// left to right; the middle one stands in front. Chosen to look different at a glance: a
// diagram, one big number, a dashboard.
const PICKS: [string, string, string, number][] = [
	['lecture', 'academic/lecture', 'A lecture hall', 6],
	['sales-deck', 'corporate/sales-deck', 'A client pitch', 4],
	['impact-annual-report', 'nonprofit/impact-annual-report', 'A donor report', 3],
];

// The deck's running header and footer stay; page numbers go (every screen would say 1).
const KEEP = /^(header|footer):/;

export function closeScreens(): CloseScreen[] {
	return PICKS.map(([file, src, room, n]) => {
		// The tree is LF by .gitattributes, so our own exemplars need no line-ending fold.
		const text = readFileSync(new URL(`../../../../exemplars/${src}.md`, import.meta.url), 'utf8');
		// The deck's front matter and slides as the engine cuts them (lib/core/slide-boundaries.mjs, spine slice 3).
		const fm = deckFrontMatter(text);
		if (!fm) throw new Error(`close-slides: ${src}.md has no front matter`);
		const slides = splitSlideChunks(text.slice(fm.end)).chunks;
		const slide = slides[n - 1];
		if (!slide?.includes('@meta{')) throw new Error(`close-slides: ${src}.md has no slide ${n}; pick again on purpose`);
		const front = fm.yaml.split('\n').filter((l) => KEEP.test(l));
		const deck = `---\n${[...front, 'motion: on'].join('\n')}\n---\n${slide.trimEnd()}\n`;
		return { file, room, deck, drawn: sourceHasDrawnFence(deck) };
	});
}
