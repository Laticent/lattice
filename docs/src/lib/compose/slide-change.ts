import type { Node as PMNode } from 'prosemirror-model';

/** What Compose knows of a change to the slides themselves: `slide`, put in or taken out, or moved to there, and for a move
 *  `moved`, the new number of each slide. Undefined for a change inside slides. Two slides that read the same make one text
 *  whichever of them is new, and only the editor can say which (live/text-carry.ts `Known`). A slide nobody touched is the
 *  same node before and after. */
export function slideChange(was: PMNode, now: PMNode): { slide: number; moved?: number[] } | undefined {
	let at = 0;
	while (at < was.childCount && at < now.childCount && was.child(at) === now.child(at)) at++;
	if (was.childCount !== now.childCount) return { slide: at };
	if (at === was.childCount) return undefined;
	const numbers = new Map<PMNode, number>();
	now.forEach((slide, _, i) => {
		numbers.set(slide, i);
	});
	const moved = was.children.map((slide) => numbers.get(slide) ?? -1);
	if (moved.includes(-1)) return undefined;
	// Either the slide that stood here moved down, or another one moved up to here.
	return { slide: moved[at] === at + 1 ? at : moved[at], moved };
}
