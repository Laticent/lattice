// What the author has just typed that Markdown cannot hold yet: a space at the end of a line, a new and empty line.
// Another writer's change rebuilds the slide from its text, where neither is, and the author's next word would stick to
// the last one ("secondthird") or join the line above. So they are taken out of the old deck before the caret is placed in
// the new one, which then compares like with like, and put back at the caret.
//
// ONE RULE, no list of cases: of the spaces and line breaks around the caret, the most that can go with the slide's text
// staying what the session holds. After the first change their words can stand behind the author's space ("line ␣ theirs"):
// a space that Markdown could hold, and that is still in nobody's text but this editor's.
import { type Node as PMNode, Slice } from 'prosemirror-model';
import { type Selection, TextSelection, type Transaction } from 'prosemirror-state';
import { ReplaceStep } from 'prosemirror-transform';
import { deckToDoc, type EmitBaseline, serializeSlideNode } from './deck-doc';

/** More than anyone leaves between two words; past it, the rest stays where the text has it. */
const REACH = 24;

export type Unwritten = { doc: PMNode; sel: TextSelection; putBack: (tr: Transaction) => void };

/** Places in `slide` from `from` on, one way, with nothing but spaces and the ends of blocks between. Only places for a caret. */
function blanks(slide: PMNode, from: number, step: 1 | -1): number[] {
	const out = [from];
	for (let at = from + step; at > 0 && at < slide.content.size && Math.abs(at - from) <= REACH; at += step) {
		const [a, b] = step < 0 ? [at, at + 1] : [at - 1, at];
		if (slide.textBetween(a, b, undefined, 'x').trim()) break;
		if (slide.resolve(at).parent.isTextblock) out.push(at);
	}
	return out;
}

/** `doc` and the caret in it without what the session's text (`baseline`) does not hold there, or null when it holds all of it. */
export function takeUnwritten(doc: PMNode, sel: Selection, baseline: EmitBaseline): Unwritten | null {
	if (!(sel instanceof TextSelection) || !sel.empty) return null;
	const i = sel.$head.index(0);
	const slide = doc.child(i);
	if (baseline.nodes[i] !== slide || slide.attrs.locked) return null;
	const start = sel.$head.start(1);
	const caret = sel.head - start;
	const before = blanks(slide, caret, -1);
	const after = blanks(slide, caret, 1);
	const read = deckToDoc(baseline.raws[i]);
	if (read.childCount !== 1) return null;
	const stored = read.child(0);
	const text = serializeSlideNode(stored);
	// As the text reads, where that is the same words: a space typed inside bold stands behind it once it is read again.
	const as = (shown: PMNode) => doc.copy(doc.content.replaceChild(i, stored.content.size === shown.content.size && stored.textContent === shown.textContent ? slide.copy(stored.content) : shown));
	// The most first; of two alike, the one behind the author's own words.
	const runs = before.flatMap((a) => after.map((b) => [a, b])).filter(([a, b]) => b > a).sort(([a, b], [c, d]) => d - c - (b - a) || a - c);
	for (const [a, b] of runs) {
		let without: PMNode;
		try {
			without = slide.replace(a, b, Slice.empty);
		} catch {
			continue; // the two places are in different lists: not one run
		}
		if (serializeSlideNode(without) !== text) continue;
		const run = slide.slice(a, b);
		const old = as(without);
		return {
			doc: old,
			sel: TextSelection.create(old, start + a),
			putBack: (tr) => {
				const at = tr.selection.head;
				if (!tr.selection.empty || !tr.selection.$head.parent.isTextblock || tr.maybeStep(new ReplaceStep(at, at, run)).failed) return;
				tr.setSelection(TextSelection.create(tr.doc, at + caret - a));
			},
		};
	}
	const old = as(slide);
	return { doc: old, sel: TextSelection.create(old, sel.head), putBack: () => {} };
}
