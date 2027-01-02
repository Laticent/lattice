import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

/** The ProseMirror view a component built last. Nothing outside holds it: the DOM has only its `pmViewDesc`. */
export const live: { view: EditorView | null } = { view: null };

/** `prosemirror-view` with every view it builds kept in `live`, for `vi.mock('prosemirror-view', async (original) => capturing(await original()))`. */
export function capturing<T extends typeof import('prosemirror-view')>(actual: T): T {
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof EditorView>) {
			super(...args);
			live.view = this;
		}
	}
	return { ...actual, EditorView: CapturingView };
}

/** The caret behind the last line that ends with `words`, as a click there puts it. */
export function caretBehind(view: EditorView, words: string): void {
	let end = -1;
	view.state.doc.descendants((n, p) => {
		if (n.isTextblock && n.textContent.endsWith(words)) end = p + 1 + n.content.size;
	});
	view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
}
