import { Plugin, TextSelection } from 'prosemirror-state';

/**
 * A SECOND CLICK THAT FINDS NO WORD STILL PUTS THE CARET WHERE IT LANDED.
 *
 * prosemirror-view (1.44.1) calls a mousedown a double click when it comes within 500 ms and 10 px of the last one, on
 * the SCREEN, whatever is under the pointer now. Its double click then selects `getWordAt(doc, pos)`, which is null
 * when the point is not inside a text block (the gap between two paragraphs, the space beside a list). Then nothing is
 * selected at all and the caret stays where it was, even in another slide. A person meets it with a click, a quick
 * scroll and a click at the same spot: the second click lands on slide 2, the caret stays in slide 5, and the words
 * typed next go to slide 5. compose-stress.spec.ts met it as a machine: two clicks 214 ms apart at one screen point,
 * each after Playwright scrolled its slide to the middle of the pane.
 *
 * prosemirror-view runs `handleDoubleClick` on the mouseup of that click, after its own word selection. When the
 * selection does not reach the clicked position, this does what a single click there would: a text caret at the nearest
 * text (`TextSelection.between`, as prosemirror-view's `clickedRange` does, never a whole raw or comment block), or with
 * Shift held, the selection extended to it. A double click on a word is left alone: the word's selection contains the
 * position.
 */
export function doubleClickCaretPlugin(): Plugin {
	return new Plugin({
		props: {
			handleDoubleClick(view, pos, event) {
				const { selection, doc } = view.state;
				if (pos >= selection.from && pos <= selection.to) return false;
				const $pos = doc.resolve(pos);
				const $anchor = event.shiftKey ? doc.resolve(selection.anchor) : $pos;
				view.dispatch(view.state.tr.setSelection(TextSelection.between($anchor, $pos)).setMeta('pointer', true).scrollIntoView());
				return true;
			},
		},
	});
}
