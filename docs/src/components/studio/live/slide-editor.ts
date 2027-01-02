// Ties a Source editor to the session's deck: what is typed goes into the deck's slides, everyone else's changes come into the
// editor, and a caret (yours, theirs, and the one Undo goes back to) stays at its letter when its slide moves.

import { Annotation, ChangeSet, EditorSelection, type Extension, Facet, type Range, type SelectionRange } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap, type PluginValue, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { readTypedText } from '../editor-typed-text';
import type { SlideDoc, SlideEvent } from './slide-doc';
import { editOf, type Span } from './text-carry';

type Shared = { slides: SlideDoc; presence: Awareness };
const shared = Facet.define<Shared, Shared>({ combine: (all) => all[all.length - 1] });
/** On a change that came from the session: someone else's, a write of the Studio, or an Undo. */
export const fromSession = Annotation.define<true>();

/** Where `at` went with a slide that moved, or null when it is in none. */
function carried(at: number, { moved }: SlideEvent): number | null {
	const x = moved.find((m) => at >= m.from && at <= m.from + m.was.length);
	if (!x) return null;
	const [inside, e] = [at - x.from, editOf(x.was, x.text)];
	if (!e || inside <= e.from) return x.to + inside;
	return x.to + (inside >= e.to ? inside + e.insert.length - (e.to - e.from) : Math.min(inside, e.from + e.insert.length));
}
/** `steps`, each placed in the text the ones before it left, as one change of a text of `length` characters. */
function changeOf(steps: readonly Span[], length: number): ChangeSet {
	return steps.reduce((all, s) => all.compose(ChangeSet.of(s, all.newLength)), ChangeSet.empty(length));
}

/** The edits of `changes`, each placed in the text the ones before it left. */
export function spansOf(changes: ChangeSet): Span[] {
	const typed: Span[] = [];
	let moved = 0;
	changes.iterChanges((from, to, _from, _to, text) => {
		const insert = text.sliceString(0, text.length, '\n');
		typed.push({ from: from + moved, to: to + moved, insert });
		moved += insert.length - (to - from);
	});
	return typed;
}

class Sync implements PluginValue {
	private typing = false;
	private readonly slides: SlideDoc;
	constructor(private readonly view: EditorView) {
		this.slides = view.state.facet(shared).slides;
		this.slides.observe(this.take);
	}
	private readonly take = (e: SlideEvent): void => {
		if (this.typing) return;
		const { state } = this.view;
		const changes = changeOf(e.steps, state.doc.length);
		const follow = (r: SelectionRange) => {
			const [anchor, head] = [carried(r.anchor, e), carried(r.head, e)];
			return anchor === null || head === null ? r.map(changes) : EditorSelection.range(anchor, head);
		};
		const { ranges, mainIndex } = state.selection;
		this.view.dispatch({ changes, annotations: fromSession.of(true), ...(e.moved.length ? { selection: EditorSelection.create(ranges.map(follow), mainIndex) } : {}) });
	};
	update(u: ViewUpdate): void {
		if (!u.docChanged || u.transactions.some((t) => t.annotation(fromSession))) return;
		this.typing = true;
		try {
			this.slides.type(spansOf(u.changes));
		} finally {
			this.typing = false;
		}
	}
	destroy(): void {
		this.slides.unobserve(this.take);
	}
}
/** Off after its first error, which CodeMirror does to any plugin: `checkLink` in live-controller.ts looks for that. */
export const sessionLink = ViewPlugin.fromClass(Sync);

type Place = { anchor: Y.RelativePosition; head: Y.RelativePosition };
const placeOf = (slides: SlideDoc, r: SelectionRange): Place => ({ anchor: slides.toShared(r.anchor), head: slides.toShared(r.head) });
type Popped = { stackItem: { meta: Map<unknown, unknown> } };

/** Undo puts the caret back where it was before the change it takes back. */
class UndoCaret implements PluginValue {
	private before: Place;
	private readonly slides: SlideDoc;
	constructor(private readonly view: EditorView) {
		this.slides = view.state.facet(shared).slides;
		this.before = placeOf(this.slides, view.state.selection.main);
		this.slides.history.on('stack-item-added', this.added);
		this.slides.history.on('stack-item-popped', this.popped);
	}
	private readonly added = ({ stackItem }: Popped): void => {
		if (!stackItem.meta.has(this)) stackItem.meta.set(this, this.before);
	};
	private readonly popped = ({ stackItem }: Popped): void => {
		const was = stackItem.meta.get(this) as Place | undefined;
		const [anchor, head] = [was && this.slides.fromShared(was.anchor), was && this.slides.fromShared(was.head)];
		if (typeof anchor !== 'number' || typeof head !== 'number') return;
		const selection = EditorSelection.single(anchor, head);
		this.view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.main) });
	};
	update(u: ViewUpdate): void {
		if (u.selectionSet && !u.transactions.some((t) => t.annotation(fromSession))) this.before = placeOf(this.slides, u.state.selection.main);
	}
	destroy(): void {
		this.slides.history.off('stack-item-added', this.added);
		this.slides.history.off('stack-item-popped', this.popped);
	}
}

/** Another person's caret, with their name on hover. */
class Caret extends WidgetType {
	constructor(
		private readonly color: string,
		private readonly name: string,
	) {
		super();
	}
	override eq(other: Caret): boolean {
		return other.color === this.color && other.name === this.name;
	}
	toDOM(): HTMLElement {
		const el = (tag: string, cls: string, ...inside: (string | Node)[]) => {
			const e = Object.assign(document.createElement(tag), { className: cls });
			e.append(...inside);
			return e;
		};
		const gap = '\u2060';
		const caret = el('span', 'cm-ySelectionCaret', gap, el('div', 'cm-ySelectionCaretDot'), gap, el('div', 'cm-ySelectionInfo', this.name), gap);
		caret.style.backgroundColor = caret.style.borderColor = this.color;
		return caret;
	}
	override ignoreEvent(): boolean {
		return true;
	}
}
const caretTheme = EditorView.baseTheme({
	'.cm-yLineSelection': { padding: '0', margin: '0 2px 0 4px' },
	'.cm-ySelectionCaret': { position: 'relative', borderLeft: '1px solid', borderRight: '1px solid', marginLeft: '-1px', marginRight: '-1px', boxSizing: 'border-box', display: 'inline' },
	'.cm-ySelectionCaretDot': { borderRadius: '50%', position: 'absolute', width: '.4em', height: '.4em', top: '-.2em', left: '-.2em', backgroundColor: 'inherit', transition: 'opacity .3s ease-in-out', boxSizing: 'border-box' },
	'.cm-ySelectionCaret:hover > .cm-ySelectionCaretDot': { opacity: '0' },
	'.cm-ySelectionInfo': { position: 'absolute', top: '-1.05em', left: '-1px', fontSize: '.75em', fontFamily: 'serif', fontStyle: 'normal', fontWeight: 'normal', lineHeight: 'normal', userSelect: 'none', color: 'white', padding: '0 2px', zIndex: '101', transition: 'opacity .3s ease-in-out', backgroundColor: 'inherit', opacity: '0', whiteSpace: 'nowrap' },
	'.cm-ySelectionCaret:hover > .cm-ySelectionInfo': { opacity: '1' },
});

type Member = { cursor?: Place | null; user?: { name?: string; color?: string; colorLight?: string } };
const presenceMoved = Annotation.define<true>();

/** Tells the others where this caret is, and draws theirs. */
class Carets implements PluginValue {
	decorations: DecorationSet = Decoration.none;
	private readonly slides: SlideDoc;
	private readonly presence: Awareness;
	constructor(private readonly view: EditorView) {
		({ slides: this.slides, presence: this.presence } = view.state.facet(shared));
		this.presence.on('change', this.changed);
	}
	private readonly changed = ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>): void => {
		if ([...added, ...updated, ...removed].some((id) => id !== this.presence.clientID)) this.view.dispatch({ annotations: presenceMoved.of(true) });
	};
	update(u: ViewUpdate): void {
		this.say(u);
		this.decorations = Decoration.set([...this.presence.getStates()].flatMap(([id, m]) => (id === this.presence.clientID ? [] : this.draw(u, m as Member))), true);
	}
	private say(u: ViewUpdate): void {
		const me = this.presence.getLocalState() as Member | null;
		if (!me || !u.view.hasFocus || !u.view.dom.ownerDocument.hasFocus()) return;
		const place = placeOf(this.slides, u.state.selection.main);
		const same = (a: Y.RelativePosition | undefined, b: Y.RelativePosition) => !!a && Y.compareRelativePositions(Y.createRelativePositionFromJSON(a), b);
		if (!same(me.cursor?.anchor, place.anchor) || !same(me.cursor?.head, place.head)) this.presence.setLocalStateField('cursor', place);
	}
	private draw(u: ViewUpdate, { cursor, user }: Member): Range<Decoration>[] {
		const { doc } = u.state;
		const [anchor, head] = [cursor && this.slides.fromShared(cursor.anchor), cursor && this.slides.fromShared(cursor.head)];
		if (typeof anchor !== 'number' || typeof head !== 'number' || Math.max(anchor, head) > doc.length) return [];
		const color = user?.color ?? '#30bced';
		const style = { style: `background-color: ${user?.colorLight ?? `${color}33`}` };
		const text = Decoration.mark({ attributes: style, class: 'cm-ySelection' });
		const line = Decoration.line({ attributes: { ...style, class: 'cm-yLineSelection' } });
		const [from, to] = [Math.min(anchor, head), Math.max(anchor, head)];
		const [first, last] = [doc.lineAt(from), doc.lineAt(to)];
		const marks: Range<Decoration>[] = [];
		const mark = (a: number, b: number) => b > a && marks.push(text.range(a, b));
		mark(from, Math.min(to, first.to));
		if (last.number > first.number) mark(last.from, to);
		for (let n = first.number + 1; n < last.number; n++) marks.push(line.range(doc.line(n).from));
		// Your own caret is drawn outside what they selected.
		marks.push(Decoration.widget({ side: head > anchor ? -1 : 1, widget: new Caret(color, user?.name ?? 'Anonymous') }).range(head));
		return marks;
	}
	destroy(): void {
		this.presence.off('change', this.changed);
	}
}

const undo = ({ state }: EditorView): true => {
	readTypedText();
	state.facet(shared).slides.history.undo();
	return true;
};
const redo = ({ state }: EditorView): true => {
	readTypedText();
	state.facet(shared).slides.history.redo();
	return true;
};

/** What makes a Source editor one of the session's. Undo takes back only this browser's changes. */
export function sessionEditor(slides: SlideDoc, presence: Awareness): Extension {
	return [
		shared.of({ slides, presence }),
		sessionLink,
		// After the link: while that writes a change, this still has the caret from before it.
		ViewPlugin.fromClass(UndoCaret),
		caretTheme,
		ViewPlugin.fromClass(Carets, { decorations: (c) => c.decorations }),
		keymap.of([
			{ key: 'Mod-z', run: undo, preventDefault: true },
			{ key: 'Mod-y', mac: 'Mod-Shift-z', run: redo, preventDefault: true },
			{ key: 'Mod-Shift-z', run: redo, preventDefault: true },
		]),
		EditorView.domEventHandlers({
			beforeinput(e, view) {
				if (e.inputType === 'historyUndo') return undo(view);
				if (e.inputType === 'historyRedo') return redo(view);
				return false;
			},
		}),
	];
}
