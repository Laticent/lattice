import { render } from '@testing-library/react';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';

let live: EditorView | null = null;
vi.mock('prosemirror-view', async (importOriginal) => {
	const actual = await importOriginal<typeof import('prosemirror-view')>();
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof actual.EditorView>) {
			super(...args);
			live = this as unknown as EditorView;
		}
	}
	return { ...actual, EditorView: CapturingView };
});

import { adoptRootAttrs } from '@/lib/compose/root-attrs';
import { ComposeView } from './ComposeView';

// A setting the editor draws nothing from leaves every slide's DOM in place; one it does draw from still redraws.
const body = '# One\n\n![a photo](asset:harbor)\n\n---\n\n# Two\n\nbody two\n\n---\n\n# Three\n\nbody three\n';
const deck = (fm: string) => `---\nmarp: true\n${fm}---\n\n${body}`;
function change(from: string, to: string) {
	const onChange = vi.fn();
	const ui = (source: string) => <ComposeView source={source} onChange={onChange} />;
	const { container, rerender } = render(ui(deck(from)));
	const v = live as EditorView;
	const at = v.posAtDOM(container.querySelectorAll('.cs-slide')[1], 0);
	v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at + 6))));
	const slides = () => [...container.querySelectorAll('.cs-slide')];
	const badge = () => container.querySelector('.cs-img-badge')?.textContent ?? null;
	const before = { slides: slides(), caret: v.state.selection.from, badge: badge() };
	rerender(ui(deck(to)));
	return { v, onChange, before, badge, kept: slides().every((s, i) => s === before.slides[i]), caret: v.state.selection.from };
}

describe('a front-matter change in Compose', () => {
	it.each([
		['finish', '', 'finish: atrium\n'],
		['chart-finish', 'chart-finish: flat\n', 'chart-finish: glass\n'],
		['palette', 'palette: cuoio\n', 'palette: indaco\n'],
		['color-mode', '', 'color-mode: dark\n'],
		['the front matter\'s first key', 'finish: atrium\n', 'palette: indaco\nfinish: atrium\n'],
	])('%s keeps every slide in place, with the caret, and emits nothing', (_key, from, to) => {
		const r = change(from, to);
		expect(r.v.state.doc.attrs.frontMatter).toContain(to);
		expect(r.kept).toBe(true);
		expect(r.caret).toBe(r.before.caret);
		expect(r.onChange).not.toHaveBeenCalled();
	});

	it('a deck with no front matter keeps its slides when it gets a first setting', () => {
		// The editor writes the block with only the setting in it.
		const { container, rerender } = render(<ComposeView source={body} onChange={() => {}} />);
		const slides = [...container.querySelectorAll('.cs-slide')];
		rerender(<ComposeView source={`---\nfinish: atrium\n---\n\n${body}`} onChange={() => {}} />);
		expect((live as EditorView).state.doc.attrs.frontMatter).toContain('finish: atrium');
		expect([...container.querySelectorAll('.cs-slide')].every((s, i) => s === slides[i])).toBe(true);
	});

	it.each([['class: bleed\n'], ['split: rule\n'], ['backgroundImage: url(a.png)\n'], ['title: New\n'], ['finish: atrium\n  split: rule\n']])('%j still redraws', (to) => {
		expect(change('', to).kept).toBe(false);
	});

	it('without the library field it does nothing, so the editor redraws as it always did', () => {
		const { v } = change('', '');
		const doc = v.state.doc.type.create({ ...v.state.doc.attrs, frontMatter: '---\nfinish: atrium\n---\n\n' }, v.state.doc.content);
		expect(adoptRootAttrs({} as EditorView, doc)).toBe(false);
		expect(adoptRootAttrs({ docView: {} } as unknown as EditorView, doc)).toBe(false);
	});

	it('a deck class the picture badge reads still redraws it', () => {
		const r = change('', 'class: bleed\n');
		expect(r.before.badge).toBeNull();
		expect(r.badge()).not.toBeNull();
	});
});
