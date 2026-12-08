// THE EDGE OF A CODE SPAN — a way out of the box.
//
// An inline code span is drawn as a box, and its mark is inclusive: a caret at the box's end types INTO the box. That is
// right for extending `CATEGORY · DATE`, and a trap for writing after it: a desktop can press → and hope, a phone has no
// arrow keys at all, and a tap past the box's end lands the caret back inside it (owner, iPhone, 2026-12-08).
//
// So the end of a code span has two sides, and the screen says which one the caret is on:
//   · INSIDE (the default): typing extends the span, as before.
//   · OUTSIDE: typing writes plain text after the box. The native caret is hidden and one is drawn after the box.
// The way between them:
//   · a tap or click in the empty space after the box goes outside; a tap on the box's text stays inside;
//   · → at the end, inside, steps outside without moving; ← steps back in (the same rule as Tiptap's exitable marks).
// "Outside" is ProseMirror's own stored marks (the span's marks without `code`), so any caret move or edit ends it, and
// the first letter typed takes it and becomes ordinary text. Nothing here writes the document.

import type { Mark, ResolvedPos } from 'prosemirror-model';
import { type Command, type EditorState, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

/** The caret's position when it sits at the END of a code span (code before it, none after), else null. */
export function codeEnd(state: EditorState): number | null {
	const { selection, schema } = state;
	if (!selection.empty || !(selection instanceof TextSelection)) return null;
	return endAt(selection.$from, schema.marks.code);
}

function endAt($pos: ResolvedPos, code: EditorState['schema']['marks'][string] | undefined): number | null {
	if (!code || !$pos.parent.inlineContent) return null;
	const before = $pos.nodeBefore;
	const after = $pos.nodeAfter;
	if (!before || !code.isInSet(before.marks)) return null;
	if (after && code.isInSet(after.marks)) return null;
	return $pos.pos;
}

/** Whether the caret is at a code span's end, on its OUTSIDE (the next letter is plain text). */
export function outsideCode(state: EditorState): boolean {
	const code = state.schema.marks.code;
	return codeEnd(state) !== null && !!state.storedMarks && !code.isInSet(state.storedMarks);
}

function outsideMarks(state: EditorState, $pos: ResolvedPos): readonly Mark[] {
	return state.schema.marks.code.removeFromSet($pos.marks());
}

/** → at a code span's end, inside: step outside without moving. Otherwise it leaves → alone. */
export const stepOutOfCode: Command = (state, dispatch) => {
	if (codeEnd(state) === null || outsideCode(state)) return false;
	dispatch?.(state.tr.setStoredMarks(outsideMarks(state, state.selection.$from)));
	return true;
};

/** ← at a code span's end, outside: step back in without moving. Otherwise it leaves ← alone. */
export const stepIntoCode: Command = (state, dispatch) => {
	if (!outsideCode(state)) return false;
	dispatch?.(state.tr.setStoredMarks(null));
	return true;
};

/** The <code> element that ends at `pos`. `domAtPos` answers with the text inside it on some engines, and with its parent
 * and a child index on others (WebKit), so both are read. */
function boxBefore(view: EditorView, pos: number): Element | null {
	const { node, offset } = view.domAtPos(pos, -1);
	const at = node instanceof Element && offset > 0 ? node.childNodes[offset - 1] : node;
	const el = at instanceof Element ? at : at?.parentElement;
	return el?.closest('code') ?? (el?.querySelector('code:last-of-type') as Element | null) ?? null;
}

/**
 * A click or tap that left the caret at a code box's end, with the pointer past the box's right edge: the caret goes outside.
 * Read on the DOM `click`, from the pointer's own position: on an iPhone ProseMirror leaves a tap's caret to the browser, never
 * calls `handleClick`, and the browser moves the caret only after the click.
 */
function clickPastBox(view: EditorView, event: MouseEvent): boolean {
	// A double or triple click, or a drag, has selected a range on purpose: leave it.
	if (event.button !== 0 || event.shiftKey || event.detail > 1 || !view.state.selection.empty) return false;
	// From the pointer, not the selection: on an iPhone the browser moves the caret after `click`, so the state still holds the old one.
	let pos: number | undefined;
	try {
		pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
	} catch {
		return false; // no layout to read (a DOM without elementFromPoint, as in unit tests)
	}
	if (pos === undefined) return false;
	const $pos = view.state.doc.resolve(pos);
	if (endAt($pos, view.state.schema.marks.code) === null) return false;
	const box = boxBefore(view, pos);
	// The box's LAST line: a box that wraps has one rect per line, and the union's right edge belongs to a longer line. No height
	// check: the tap's position is already the box's end, so it is on that line, anywhere in the line's height (a finger is not
	// precise, and the box is shorter than its line).
	const rects = box?.getClientRects();
	const last = rects?.length ? rects[rects.length - 1] : null;
	if (!last || event.clientX <= last.right) return false;
	// The caret is the browser's to place; this only marks it as outside. Writing a selection here, right after a tap, made an
	// iPhone treat the tap as one on the caret and open its Paste / Select menu (owner, iPhone, 2026-12-08). Where the editor
	// already holds the caret there (a mouse click), mark it now; otherwise (an iPhone, whose caret lands after the click) wait
	// for the caret to arrive at `pos` and mark it then (`appendTransaction` below).
	const sel = view.state.selection;
	if (sel.empty && sel.from === pos) view.dispatch(view.state.tr.setStoredMarks(outsideMarks(view.state, $pos)));
	else view.dispatch(view.state.tr.setMeta(edgeKey, { pos, until: Date.now() + PENDING_MS }));
	return true;
}

/** How long a tap past a box waits for the browser to put the caret there. */
const PENDING_MS = 800;

type Pending = { pos: number; until: number } | null;
const edgeKey = new PluginKey<Pending>('code-edge');

/** The first letter or digit typed outside a box that touches its next word gets a space before it; punctuation does not. */
function spaced(state: EditorState, pos: number, text: string): string {
	const before = pos > 0 ? state.doc.textBetween(pos - 1, pos, '\n', '\ufffc') : '';
	return /^[\p{L}\p{N}]/u.test(text) && before !== '' && !/\s/.test(before) ? ` ${text}` : text;
}

/** The caret drawn after the box while it is outside: the native one would sit inside the box. */
function caretMark(): HTMLElement {
	const el = document.createElement('span');
	el.className = 'cs-code-out-caret';
	el.setAttribute('aria-hidden', 'true');
	return el;
}

export function codeEdgePlugin(): Plugin<Pending> {
	return new Plugin<Pending>({
		key: edgeKey,
		state: {
			init: () => null,
			apply(tr, pending) {
				const meta = tr.getMeta(edgeKey) as Pending | undefined;
				if (meta !== undefined) return meta;
				if (!pending) return null;
				return tr.docChanged || Date.now() > pending.until ? null : { pos: tr.mapping.map(pending.pos), until: pending.until };
			},
		},
		// The caret a tap placed has arrived at the box's end: mark it as outside.
		appendTransaction(trs, _old, state) {
			const pending = edgeKey.getState(state);
			if (!pending || !trs.some((t) => t.selectionSet)) return null;
			const sel = state.selection;
			if (!sel.empty || sel.from !== pending.pos || codeEnd(state) === null || outsideCode(state)) return null;
			return state.tr.setStoredMarks(outsideMarks(state, sel.$from)).setMeta(edgeKey, null);
		},
		props: {
			handleDOMEvents: {
				click(view, event) {
					clickPastBox(view, event);
					return false;
				},
			},
			// The first letter typed outside: the browser puts it in the <code> element (the native caret is there), and writes a
			// lone space there as a no-break space. Written here instead, with the stored marks, as the plain text it is, with a
			// space before a word: an iPhone's keyboard read the box's last word as the one being typed, and joined them (owner).
			// Only a plain insertion at the caret: an autocorrect that replaces the box's last word keeps its own marks.
			handleTextInput(view, from, to, text) {
				if (!outsideCode(view.state) || from !== to || from !== view.state.selection.from) return false;
				view.dispatch(view.state.tr.insertText(spaced(view.state, from, text.replace(/\u00a0/g, ' ')), from, to));
				return true;
			},
			attributes: (state): Record<string, string> => (outsideCode(state) ? { class: 'cs-caret-out' } : {}),
			decorations(state) {
				if (!outsideCode(state)) return null;
				const pos = state.selection.from;
				return DecorationSet.create(state.doc, [Decoration.widget(pos, caretMark, { side: 1, marks: [], key: 'code-out-caret' })]);
			},
		},
	});
}
