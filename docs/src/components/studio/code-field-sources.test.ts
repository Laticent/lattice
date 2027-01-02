import { CompletionContext } from '@codemirror/autocomplete';
import { css } from '@codemirror/lang-css';
import { syntaxTreeAvailable } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeFieldSources, parseToCaret } from './code-field-sources';

afterEach(() => vi.restoreAllMocks());

describe('codeFieldSources', () => {
	it('gives CodeMirror the same functions every time, so an answered source counts as answered', () => {
		const state = EditorState.create({ doc: 'a { }', extensions: [codeFieldSources('css', () => null), css()] });
		const first = state.languageDataAt('autocomplete', 1);
		const later = state.update({ changes: { from: 0, insert: 'b ' } }).state.languageDataAt('autocomplete', 1);
		expect(first).toHaveLength(4);
		expect(later.every((source, i) => source === first[i])).toBe(true);
	});

	it('parses before any other source is asked, and adds the token names to CSS only', () => {
		const sources = (language: string) => EditorState.create({ extensions: [codeFieldSources(language, () => null), css()] }).languageDataAt('autocomplete', 0);
		expect(sources('css')[0]).toBe(parseToCaret);
		expect(sources('json')).toHaveLength(3);
	});
});

describe('parseToCaret', () => {
	it('finishes a tree that a stall cut short', () => {
		const view = new EditorView({ state: EditorState.create({ doc: 'section { backg', extensions: [css()] }) });
		const real = Date.now();
		let ahead = 0;
		const clock = vi.spyOn(Date, 'now').mockImplementation(() => real + (ahead += 30));
		view.dispatch({ changes: { from: view.state.doc.length, insert: 'r' } });
		clock.mockRestore();
		const end = view.state.doc.length;
		expect(syntaxTreeAvailable(view.state, end)).toBe(false);
		expect(parseToCaret(new CompletionContext(view.state, end, false, view))).toBeNull();
		expect(syntaxTreeAvailable(view.state, end)).toBe(true);
		view.destroy();
	});
});
