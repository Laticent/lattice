import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { codeEnd, outsideCode, stepIntoCode, stepOutOfCode } from './code-edge';
import { deckToDoc, docToDeck } from './deck-doc';

const DECK = ['<!-- @meta{layout=title} -->', '', '# Deck title', '', '`Category · Date`', '', 'Run `npm test` now.'].join('\n');

/** The document position just after the first occurrence of `text`. */
function endOf(state: EditorState, text: string): number {
	let found = -1;
	state.doc.descendants((node, pos) => {
		if (found >= 0 || !node.isText) return found < 0;
		const i = (node.text ?? '').indexOf(text);
		if (i >= 0) found = pos + i + text.length;
		return false;
	});
	if (found < 0) throw new Error(`no ${text}`);
	return found;
}

function at(text: string, shift = 0): EditorState {
	const base = EditorState.create({ doc: deckToDoc(DECK) });
	return base.apply(base.tr.setSelection(TextSelection.create(base.doc, endOf(base, text) + shift)));
}

function run(state: EditorState, cmd: (s: EditorState, d?: (tr: Transaction) => void) => boolean): { ok: boolean; state: EditorState } {
	let next = state;
	const ok = cmd(state, (tr) => {
		next = state.apply(tr);
	});
	return { ok, state: next };
}

const typed = (state: EditorState, text: string) => docToDeck(state.apply(state.tr.insertText(text)).doc);

describe('the edge of a code span', () => {
	it('finds the end of a span that closes a line, and of one followed by text', () => {
		expect(codeEnd(at('Category · Date'))).not.toBeNull();
		expect(codeEnd(at('npm test'))).not.toBeNull();
	});

	it('is not an edge inside a span or in plain text', () => {
		expect(codeEnd(at('Category', 0))).toBeNull();
		expect(codeEnd(at('Deck title'))).toBeNull();
		expect(codeEnd(at('Run '))).toBeNull();
	});

	it('types INTO the span by default, as before', () => {
		const s = at('Category · Date');
		expect(outsideCode(s)).toBe(false);
		expect(typed(s, ' 2026')).toContain('`Category · Date 2026`');
	});

	it('→ at the end steps outside without moving; the next letters are plain text', () => {
		const s = at('Category · Date');
		const out = run(s, stepOutOfCode);
		expect(out.ok).toBe(true);
		expect(out.state.selection.from).toBe(s.selection.from);
		expect(outsideCode(out.state)).toBe(true);
		expect(typed(out.state, ' for the board')).toContain('`Category · Date` for the board');
	});

	it('→ mid-line, between a span and its text, steps outside first and moves only on a second press', () => {
		const s = at('npm test');
		const out = run(s, stepOutOfCode);
		expect(out.ok).toBe(true);
		expect(typed(out.state, '!')).toContain('`npm test`! now.');
		expect(run(out.state, stepOutOfCode).ok).toBe(false);
	});

	it('← outside steps back in; ← inside is left to the editor', () => {
		const out = run(at('Category · Date'), stepOutOfCode).state;
		const back = run(out, stepIntoCode);
		expect(back.ok).toBe(true);
		expect(outsideCode(back.state)).toBe(false);
		expect(typed(back.state, 'x')).toContain('`Category · Datex`');
		expect(run(back.state, stepIntoCode).ok).toBe(false);
	});

	it('leaves → alone away from a span', () => {
		expect(run(at('Deck title'), stepOutOfCode).ok).toBe(false);
		expect(run(at('Category', 0), stepOutOfCode).ok).toBe(false);
	});

	it('ends "outside" the moment the caret moves', () => {
		const out = run(at('Category · Date'), stepOutOfCode).state;
		const moved = out.apply(out.tr.setSelection(TextSelection.create(out.doc, out.selection.from - 1)));
		expect(outsideCode(moved)).toBe(false);
	});

	it('writes nothing to the document on its own', () => {
		const s = at('Category · Date');
		const out = run(s, stepOutOfCode).state;
		expect(docToDeck(out.doc)).toBe(docToDeck(s.doc));
	});
});
