import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { seeded } from '@/test/seeded';
import { SlideDoc } from './slide-doc';
import { sessionEditor } from './slide-editor';

// Two people, each with a Source editor on the same session: what one editor does, the other shows, and every caret keeps to
// its letter when its slide moves.

const DECK = '# One\n\nfirst\n\n---\n\n# Two\n\nsecond\n\n---\n\n# Three\n\nthird\n';
const MOVED = '# One\n\nfirst\n\n---\n\n# Three\n\nthird\n\n---\n\n# Two\n\nsecond\n';

/** Random sessions per run. */
const RUNS = Number(process.env.RUNS ?? 60);

/** `n` decides who comes first where both write at one place. */
function person(name: string, n: number) {
	const doc = Object.assign(new Y.Doc(), { clientID: n });
	const slides = new SlideDoc(doc);
	const presence = new Awareness(doc);
	presence.setLocalStateField('user', { name, color: '#123456' });
	return { doc, slides, presence };
}
const opened: EditorView[] = [];
function open({ slides, presence }: ReturnType<typeof person>): EditorView {
	const view = new EditorView({ state: EditorState.create({ doc: slides.toString(), extensions: sessionEditor(slides, presence) }), parent: document.body });
	opened.push(view);
	return view;
}

let [ann, ben] = [person('Ann', 1), person('Ben', 2)];
let [a, b] = [null, null] as unknown as [EditorView, EditorView];
/** While it is a list, what one person does waits here for the other. */
let held: (() => void)[] | null = null;
const arrive = () => {
	const all = held ?? [];
	held = null;
	for (const one of all) one();
};
const meet = (first: number, second: number) => {
	held = null;
	[ann, ben] = [person('Ann', first), person('Ben', second)];
	for (const [x, y] of [[ann, ben], [ben, ann]] as const) {
		x.doc.on('update', (u: Uint8Array, from: unknown) => {
			const reach = () => Y.applyUpdate(y.doc, u, 'wire');
			if (from === 'wire') return;
			if (held) held.push(reach);
			else reach();
		});
		x.presence.on('update', (_: unknown, from: unknown) => from !== 'wire' && applyAwarenessUpdate(y.presence, encodeAwarenessUpdate(x.presence, [x.doc.clientID]), 'wire'));
	}
	ann.slides.seed(DECK);
	[a, b] = [open(ann), open(ben)];
};
afterEach(() => {
	for (const v of opened.splice(0)) v.destroy();
	for (const p of [ann, ben]) {
		p.presence.destroy();
		p.slides.destroy();
	}
});
const at = (v: EditorView, text: string) => v.state.doc.toString().indexOf(text);
const caret = (v: EditorView, pos: number) => v.dispatch({ selection: { anchor: pos } });
const type = (v: EditorView, text: string) => v.dispatch(v.state.replaceSelection(text));
const key = (v: EditorView, k: string, more = {}) => v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true, ...more }));
const both = (text: string) => expect([a.state.doc.toString(), b.state.doc.toString()]).toEqual([text, text]);
/** What stands right before Ann's caret in Ben's editor: the caret's own place among the letters. */
const beforeCaretOf = (v: EditorView, name: string) => {
	const info = [...v.dom.querySelectorAll('.cm-ySelectionInfo')].find((x) => x.textContent === name);
	return info ? v.state.sliceDoc(0, v.posAtDOM(info.parentElement as HTMLElement)).split('\n').at(-1) : null;
};

describe.each([[1, 2], [2, 1]])('the session in a Source editor, with the ids %i and %i', (first, second) => {
	beforeEach(() => meet(first, second));

	it('shows what the other types, and several edits made at once', () => {
		caret(a, at(a, 'second') + 6);
		type(a, '!');
		both(DECK.replace('second', 'second!'));
		b.dispatch({ changes: [{ from: at(b, 'first'), insert: '>' }, { from: at(b, 'third'), to: at(b, 'third') + 5, insert: '3rd' }] });
		both(DECK.replace('second', 'second!').replace('first', '>first').replace('third', '3rd'));
	});

	it('a caret goes along with the slide someone else moves, and what is typed next is on it', () => {
		caret(b, at(b, 'second') + 3);
		ann.slides.write(MOVED);
		both(MOVED);
		type(b, 'X');
		both(MOVED.replace('second', 'secXond'));
		// The move undone takes the letter along.
		ann.slides.history.undo();
		both(DECK.replace('second', 'secXond'));
	});

	it('a change reaches the other whole: a move, a paste and a rewrite are one message each, never a deck without the slide', () => {
		for (const next of [MOVED, MOVED.replace('# Three', '# New\n\nwords\n\n---\n\n# Three'), DECK.replace('second', 'other words')]) {
			const seen: string[] = [];
			const note = () => seen.push(b.state.doc.toString());
			ben.slides.observe(note);
			ann.slides.write(next);
			ben.slides.unobserve(note);
			expect(seen).toEqual([next]);
		}
	});

	it('a selection inside a moved slide goes along; one across two slides stays in the text', () => {
		const s = at(b, 'second');
		b.dispatch({ selection: { anchor: s, head: s + 6 } });
		ann.slides.write(MOVED);
		expect(b.state.sliceDoc(b.state.selection.main.from, b.state.selection.main.to)).toBe('second');
		b.dispatch({ selection: { anchor: at(b, 'third'), head: at(b, 'second') + 6 } });
		ann.slides.write(DECK);
		expect(b.state.selection.main.to).toBeLessThanOrEqual(b.state.doc.length);
	});

	it('words typed on a slide while someone pastes over it and the next one keep that slide, whole', () => {
		held = [];
		a.dispatch({ changes: { from: at(a, '# Two'), to: at(a, 'third') + 5, insert: '# New\n\npasted' } });
		caret(b, at(b, 'second') + 6);
		type(b, ' and mine');
		arrive();
		both('# One\n\nfirst\n\n---\n\n# New\n\npasted\n\n---\n\n# Two\n\nsecond and mine\n\n');
		ann.slides.history.undo();
		both(DECK.replace('second', 'second and mine'));
	});

	it('words typed on a slide while someone pastes over it alone: on it when it is the same slide rewritten, else the old one stays too', () => {
		for (const [paste, want] of [['# Two\n\nnew words', '# Two\n\nnew words and mine'], ['# New\n\npasted', '# New\n\npasted\n\n---\n\n# Two\n\nsecond and mine']]) {
			held = [];
			a.dispatch({ changes: { from: at(a, '# Two'), to: at(a, 'second') + 6, insert: paste } });
			caret(b, at(b, 'second') + 6);
			type(b, ' and mine');
			arrive();
			both(DECK.replace('# Two\n\nsecond', want));
			ann.slides.history.undo();
			ben.slides.history.undo();
			both(DECK);
		}
	});

	it("Undo takes back only this person's change and puts the caret where it was; Redo brings it back", () => {
		const s = at(a, 'second');
		a.dispatch({ selection: { anchor: s, head: s + 6 } });
		type(a, 'new');
		caret(b, at(b, 'first'));
		type(b, 'their ');
		caret(a, 0);
		key(a, 'z');
		both(DECK.replace('first', 'their first'));
		expect(a.state.sliceDoc(a.state.selection.main.from, a.state.selection.main.to)).toBe('second');
		key(a, 'y');
		both(DECK.replace('first', 'their first').replace('second', 'new'));
	});

	it("the browser's own Undo (a phone's menu, a shake) is the session's Undo", () => {
		type(a, 'Z');
		const e = new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true });
		a.contentDOM.dispatchEvent(e);
		both(DECK);
		expect(e.defaultPrevented).toBe(true);
	});

	it("the browser's own Redo is the session's Redo", () => {
		type(a, 'Z');
		ann.slides.history.undo();
		const e = new InputEvent('beforeinput', { inputType: 'historyRedo', bubbles: true, cancelable: true });
		a.contentDOM.dispatchEvent(e);
		both(`Z${DECK}`);
		expect(e.defaultPrevented).toBe(true);
	});

	it('breaks typed, undone and typed again higher up: both editors show the deck, and what is typed next lands where its writer sees it', () => {
		for (const before of ['second', '# Two', '# Two']) {
			ann.slides.history.stopCapturing();
			caret(a, at(a, before));
			for (const c of '---\n\n') type(a, c);
			expect(a.state.doc.toString()).toBe(ann.slides.toString());
			if (before !== 'second' && ann.slides.history.undoStack.length > 1) break;
			ann.slides.history.undo();
			both(DECK);
		}
		caret(a, at(a, 'second'));
		type(a, 'X');
		both(a.state.doc.toString());
		expect(b.state.doc.toString()).toContain('Xsecond');
	});

	it('tells the others where its own caret is, and nobody once the editor is gone', () => {
		a.focus();
		caret(a, at(a, 'second') + 3);
		expect(beforeCaretOf(b, 'Ann')).toBe('sec');
		let drawn = 0;
		const gone = b.dispatch.bind(b);
		b.destroy();
		b.dispatch = (...x: unknown[]) => {
			drawn++;
			(gone as (...x: unknown[]) => void)(...x);
		};
		caret(a, at(a, 'first'));
		ann.slides.write(MOVED);
		expect(drawn).toBe(0);
	});

	it("draws the other's caret at its letter, before and after their slide moves, and takes it away with them", () => {
		const place = at(a, 'second') + 3;
		ann.presence.setLocalStateField('cursor', { anchor: ann.slides.toShared(place), head: ann.slides.toShared(place) });
		expect(beforeCaretOf(b, 'Ann')).toBe('sec');
		ben.slides.write(MOVED);
		b.dispatch({});
		expect(beforeCaretOf(b, 'Ann')).toBe('sec');
		ann.presence.setLocalState(null);
		expect(beforeCaretOf(b, 'Ann')).toBeNull();
	});

	it('a caret in letters that are gone, or from a document this one has not heard of, breaks nothing', () => {
		const far = person('Far', 9);
		far.slides.seed('# Far away');
		for (const cursor of [{ anchor: far.slides.toShared(3), head: far.slides.toShared(5) }, { anchor: ann.slides.toShared(DECK.length), head: ann.slides.toShared(0) }]) {
			ann.presence.setLocalStateField('cursor', cursor);
			ben.slides.write('# One\n');
			both('# One\n');
			type(b, 'k');
			ben.slides.history.undo();
			ben.slides.history.undo();
			both(DECK);
		}
		far.presence.destroy();
	});

	it('one to three people type, delete, move, undo and redo several steps deep in real editors: after every step each editor shows its deck, and once all is heard everyone shows the same', () => {
		for (let seed = 1; seed <= RUNS; seed++) {
			const r = seeded(seed);
			const all = Array.from({ length: 1 + (seed % 3) }, (_, n) => person(`P${n}`, n + 1));
			const hear = (x: number, y: number) => Y.applyUpdate(all[y].doc, Y.encodeStateAsUpdate(all[x].doc, Y.encodeStateVector(all[y].doc)), 'wire');
			const quiet = () => { for (let k = 0; k < 2; k++) for (const x of all.keys()) for (const y of all.keys()) if (x !== y) hear(x, y); };
			all[0].slides.seed(DECK);
			quiet();
			const views = all.map(open);
			const log: string[] = [];
			const same = () => { for (const [n, v] of views.entries()) expect(v.state.doc.toString(), `seed ${seed}, editor ${n}, after ${log.join('; ')}`).toBe(all[n].slides.toString()); };
			for (let k = 0; k < 20; k++) {
				const n = r(all.length);
				const [v, { slides }] = [views[n], all[n]];
				const what = r(10);
				if (what < 4) {
					const from = r(v.state.doc.length + 1);
					const to = Math.min(v.state.doc.length, from + (r(3) ? 0 : r(40)));
					const insert = to > from && r(2) ? '' : ['x', '\n', ' word', '---\n\n', '\n\n---\n\n# S\n\nnew'][r(5)];
					const want = v.state.doc.toString().slice(0, from) + insert + v.state.doc.toString().slice(to);
					slides.history.stopCapturing();
					v.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } });
					log.push(`${n} ${from}-${to} ${JSON.stringify(insert)}`);
					expect(v.state.doc.toString(), `seed ${seed}: ${log.join('; ')}`).toBe(want);
				} else if (what < 5) {
					const parts = slides.toString().split('\n---\n');
					parts.splice(r(parts.length), 0, ...parts.splice(r(parts.length), 1));
					slides.history.stopCapturing();
					slides.write(parts.join('\n---\n'));
					log.push(`${n} moves`);
				} else if (what < 8) {
					for (let steps = 1 + r(4); steps > 0; steps--) slides.history[what < 7 ? 'undo' : 'redo']();
					log.push(`${n} ${what < 7 ? 'undoes' : 'redoes'}`);
				} else if (all.length > 1) hear(n, (n + 1 + r(all.length - 1)) % all.length);
				same();
			}
			quiet();
			same();
			expect(new Set(views.map((v) => v.state.doc.toString())).size, `seed ${seed}: ${log.join('; ')}`).toBe(1);
			expect(all.map((p) => p.slides.remade), `seed ${seed}: ${log.join('; ')}`).toEqual(all.map(() => 0));
			for (const v of opened.splice(2)) v.destroy();
			for (const p of all) {
				p.presence.destroy();
				p.slides.destroy();
			}
		}
	}, 600_000);
});
