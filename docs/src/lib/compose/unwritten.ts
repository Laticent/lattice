// What the author has just typed that Markdown cannot hold yet: a space at the end of a line, and a new, empty line.
// Another writer's change rebuilds the slide from its text, where neither is, and the author's next word would stick to
// the last one ("secondthird") or join the line above. So they are taken out of the old deck before the caret is placed in
// the new one, which then compares like with like, and put back at the caret.
import type { Node as PMNode } from 'prosemirror-model';
import { Selection, TextSelection, type Transaction } from 'prosemirror-state';
import { Transform } from 'prosemirror-transform';

/** A pill or a line break reads as this, so a space beside one is told from a space at the end of the line. */
const LEAF = '\ufffc';

export type Unwritten = { doc: PMNode; sel: TextSelection; putBack: (tr: Transaction) => void };

/** `doc` and the caret in it without what Markdown cannot hold there, or null when it holds all of it. */
export function takeUnwritten(doc: PMNode, sel: Selection): Unwritten | null {
	if (!(sel instanceof TextSelection) || !sel.empty) return null;
	const { $head } = sel;
	return $head.parent.content.size ? spaceAtEnd(doc, sel) : emptyLine(doc, sel);
}

function spaceAtEnd(doc: PMNode, { $head }: TextSelection): Unwritten | null {
	const line = $head.parent;
	const typed = line.textBetween(0, $head.parentOffset, undefined, LEAF);
	const rest = line.textBetween($head.parentOffset, line.content.size, undefined, LEAF);
	const space = /\s+$/.exec(typed)?.[0];
	if (!space || space.length === typed.length || (rest && !rest.startsWith(LEAF))) return null;
	const marks = $head.marks();
	const at = $head.pos - space.length;
	const without = new Transform(doc).delete(at, $head.pos).doc;
	return {
		doc: without,
		sel: TextSelection.create(without, at),
		putBack: (tr) => {
			const { $head: $at } = tr.selection;
			const before = $at.parent.isTextblock ? $at.parent.textBetween(0, $at.parentOffset, undefined, LEAF) : '';
			if (!before || /\s$/.test(before)) return;
			tr.insert($at.pos, doc.type.schema.text(space, marks));
			tr.setSelection(TextSelection.create(tr.doc, $at.pos + space.length));
		},
	};
}

function emptyLine(doc: PMNode, { $head }: TextSelection): Unwritten | null {
	const d = $head.depth;
	const line = $head.parent;
	// The first paragraph of a slide, a list item or a cell is in the text, or is filled in again.
	if (line.type.name !== 'paragraph' || d < 2 || !$head.index(d - 1)) return null;
	const without = new Transform(doc).delete($head.before(d), $head.after(d)).doc;
	const above = Selection.findFrom(without.resolve($head.before(d)), -1, true);
	if (!(above instanceof TextSelection) || above.$head.depth < d || above.$head.start(d - 1) !== $head.start(d - 1)) return null;
	return {
		doc: without,
		sel: above,
		putBack: (tr) => {
			const { $head: $at } = tr.selection;
			if ($at.depth < d) return;
			const index = $at.indexAfter(d - 1);
			if (!$at.node(d - 1).canReplaceWith(index, index, line.type)) return;
			const pos = $at.after(d);
			tr.insert(pos, line.type.create(line.attrs));
			tr.setSelection(TextSelection.create(tr.doc, pos + 1));
		},
	};
}
