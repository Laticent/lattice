import { fireEvent, render } from '@testing-library/react';
import { splitBlock } from 'prosemirror-commands';
import { splitListItem } from 'prosemirror-schema-list';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Capture the LIVE ProseMirror view the component builds. There is no other handle
// on it from out here — PM hangs only a `pmViewDesc` off the DOM, and that desc does
// not carry a back-reference to its view. The real view is what matters: the
// caret→preview publish lives in `dispatchTransaction`, so a stub would test nothing.
let liveView: EditorView | null = null;
vi.mock('prosemirror-view', async (importOriginal) => {
	const actual = await importOriginal<typeof import('prosemirror-view')>();
	class CapturingView extends actual.EditorView {
		constructor(...args: ConstructorParameters<typeof actual.EditorView>) {
			super(...args);
			liveView = this as unknown as EditorView;
		}
	}
	return { ...actual, EditorView: CapturingView };
});

import { type ComposeHandle, ComposeView, collapseKey } from './ComposeView';

// #1288 — Compose had no sync with the preview in EITHER direction: moving the caret
// never moved the previewed slide, and picking a slide in the preview never moved
// Compose. These lock both halves in on the real ProseMirror view.

const DECK = ['<!-- @meta{layout=title} -->\n\n# One\n\nbody one', '<!-- @meta{layout=content} -->\n\n# Two\n\nbody two', '<!-- @meta{layout=quote} -->\n\n> Three'].join('\n\n---\n\n');

function mount(onCursorSlide?: (i: number) => void) {
	const ref = React.createRef<ComposeHandle>();
	const view = render(<ComposeView ref={ref} source={DECK} onChange={() => {}} onCursorSlide={onCursorSlide} />);
	return { ref, view };
}

function theView(): EditorView {
	if (!liveView) throw new Error('no live ProseMirror view — the editor fell back to its inert handle');
	return liveView;
}

/** Put the caret inside slide `index` the way a click would: a plain selection transaction. */
function moveCaretInto(view: EditorView, index: number): void {
	const node = view.dom.querySelectorAll('.cs-slide')[index];
	if (!node) throw new Error(`no slide ${index}`);
	const pos = view.posAtDOM(node, 0);
	view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
}

beforeEach(() => {
	liveView = null;
});

/** The index of the slide the caret currently sits in, read off the live editor. */
function caretSlide(container: HTMLElement): number {
	const active = container.querySelector('.cs-slide-active');
	if (!active) return -1;
	return [...container.querySelectorAll('.cs-slide')].indexOf(active);
}

describe('ComposeView — preview sync', () => {
	it('exposes revealSlide, which moves the caret into the requested slide', () => {
		const { ref, view } = mount();
		// jsdom can construct the ProseMirror view; if it ever can't, the component
		// falls back and the handle is inert — assert we got the real thing.
		expect(ref.current).not.toBeNull();
		ref.current?.revealSlide(2);
		expect(caretSlide(view.container)).toBe(2);
		ref.current?.revealSlide(0);
		expect(caretSlide(view.container)).toBe(0);
	});

	it('publishes the caret slide so the preview can follow the slide being written', () => {
		const seen: number[] = [];
		mount((i) => seen.push(i));
		// A USER caret move — a selection transaction the component did not initiate —
		// is the whole point of this direction, so drive the live ProseMirror view
		// rather than the handle. Going through `revealSlide` would only ever exercise
		// the suppression path below and could never observe a publish.
		const pmView = theView();
		moveCaretInto(pmView, 2);
		expect(seen).toEqual([2]);
		// Crossing again publishes again; staying put inside the same slide does not —
		// this is edge-triggered on slide crossings, not per keystroke.
		moveCaretInto(pmView, 0);
		expect(seen).toEqual([2, 0]);
		const before = seen.length;
		pmView.dispatch(pmView.state.tr.setSelection(TextSelection.near(pmView.state.doc.resolve(pmView.state.selection.from + 1))));
		expect(seen.length).toBe(before);
	});

	it('does not echo a programmatic reveal back out as a user move', () => {
		const seen: number[] = [];
		const { ref } = mount((i) => seen.push(i));
		ref.current?.revealSlide(1);
		// `revealSlide` pre-seeds its own index, so a jump the preview picker just
		// requested does not come back as "the user moved" — that round trip is what
		// would fight the picker that called it.
		expect(seen).not.toContain(1);
	});

	it('ignores an out-of-range index rather than throwing', () => {
		const { ref, view } = mount();
		expect(() => ref.current?.revealSlide(99)).not.toThrow();
		expect(() => ref.current?.revealSlide(-1)).not.toThrow();
		expect(caretSlide(view.container)).toBeLessThan(3);
	});

	// The regression this guards: `focus` once gated BOTH taking keyboard focus and
	// placing the caret. Suppressing it on touch (so a tablet's software keyboard stays
	// down) therefore also stopped the caret moving to the slide, so picking a slide in
	// the preview left the editor where it was. Setting a selection costs nothing on
	// touch — only `.focus()` raises the keyboard — so the two must stay independent.
	it('moves the caret to the slide WITHOUT focus, not only with it', () => {
		const { ref, view } = mount();
		ref.current?.revealSlide(2); // no opts at all — the touch path
		expect(caretSlide(view.container)).toBe(2);
		ref.current?.revealSlide(1, { focus: false }); // explicitly unfocused
		expect(caretSlide(view.container)).toBe(1);
	});

	it('focuses the editor only when asked', () => {
		const { ref, view } = mount();
		const pm = view.container.querySelector('.ProseMirror') as HTMLElement | null;
		expect(pm).not.toBeNull();
		const focus = vi.spyOn(pm as HTMLElement, 'focus');
		ref.current?.revealSlide(1);
		expect(focus).not.toHaveBeenCalled();
		ref.current?.revealSlide(2, { focus: true });
		expect(focus).toHaveBeenCalled();
	});
});

describe('revealTail — following what a tour types into Compose', () => {
	// A tour started in Compose types through the CONTROLLED `source` path (the markdown editor is
	// not mounted in this mode, so `buildTypeOps` never picks the native channel), which replaces
	// the document from React state and moves no caret. Nothing then scrolls to follow it — the
	// same defect the markdown editor's `revealTail` closes, on the other editor.
	//
	// jsdom has no layout: every box is 0x0 and `coordsAtPos` has nothing real to answer. So these
	// arms pin what jsdom CAN hold — that it is a pure scroll of the host, with no transaction —
	// and stub the two geometry reads. That the host is the element that actually scrolls is the
	// claim `revealSlide` already paid for with a browser measurement (see its note), and the
	// real-surface arm is a 390px Compose run in docs/e2e/demo-mobile.spec.ts (HARD RULE #23).

	/** Give the host and the document end real boxes: a 400px pane running to the BOTTOM of the
	 *  window, whose tail sits `below` px past that edge. The pane has to reach the window's
	 *  bottom for the caption arm to mean anything — that is where a stage paints its caption,
	 *  and `tourChromeOverlap` measures the band from there. */
	const WIN = () => window.innerHeight;
	function geometry(view: EditorView, host: HTMLElement, below: number) {
		const bottom = WIN();
		host.getBoundingClientRect = () => ({ left: 0, top: bottom - 400, width: 600, height: 400, right: 600, bottom, x: 0, y: bottom - 400, toJSON: () => ({}) }) as DOMRect;
		view.coordsAtPos = () => ({ top: bottom + below - 20, bottom: bottom + below, left: 0, right: 10 });
	}

	const hostOf = (c: HTMLElement) => c.querySelector('.cs-host') as HTMLElement;

	it('scrolls the host down to the end of the document, and writes nothing', () => {
		const { ref, view } = mount();
		const pm = theView();
		const host = hostOf(view.container as HTMLElement);
		geometry(pm, host, 120);
		const before = { doc: pm.state.doc, sel: pm.state.selection };
		host.scrollTop = 0;

		ref.current?.revealTail();

		// 120px past the bottom, plus the same 8px breathing room `revealSlide` leaves.
		expect(host.scrollTop, 'the host never scrolled — a tour typing into Compose follows nothing').toBe(128);
		// PURE scroll. A transaction here would move the caret, and the caret→slide channel would
		// jump the preview to the last slide on every keystroke of a demo.
		expect(pm.state.doc, 'revealTail wrote to the document').toBe(before.doc);
		expect(pm.state.selection, 'revealTail moved the caret — that is what fires the preview jump').toBe(before.sel);
	});

	it('does nothing when the tail is already on screen', () => {
		const { ref, view } = mount();
		const pm = theView();
		const host = hostOf(view.container as HTMLElement);
		geometry(pm, host, -60); // the tail sits 60px ABOVE the pane's bottom edge
		host.scrollTop = 42;
		ref.current?.revealTail();
		expect(host.scrollTop, 'it scrolled a tail that was already visible').toBe(42);
	});

	it('leaves room for a running tour\'s caption', () => {
		// The same occlusion the markdown editor's reveal clears: the stage paints its caption over
		// the bottom of the pane, so revealing to the pane's edge reveals under it.
		document.documentElement.style.setProperty('--vt-chrome-bottom', '150px');
		try {
			const { ref, view } = mount();
			const pm = theView();
			const host = hostOf(view.container as HTMLElement);
			geometry(pm, host, -60); // already inside the pane — but inside the CAPTION's band
			host.scrollTop = 0;
			ref.current?.revealTail();
			// The tail is 60px inside the pane, but the caption covers the pane's last 150px — so it
			// is 90px inside the covered band, and the reveal owes that plus the 8px breathing room.
			expect(host.scrollTop, 'the tail was revealed under the caption that is talking about it').toBe(98);
		} finally {
			document.documentElement.style.removeProperty('--vt-chrome-bottom');
		}
	});

	it('is a no-op after unmount rather than a throw', () => {
		// The demo's follow is a double-rAF, so it can land after a pane swap or a mode switch.
		const { ref, view } = mount();
		const handle = ref.current;
		view.unmount();
		expect(() => handle?.revealTail()).not.toThrow();
	});
});

describe('ComposeView: an outside change while a note is being written', () => {
	const NOTE_DECK = '<!-- @meta{layout=content} -->\n\n# One\n\nbody one\n\n<!-- a plain note. -->';
	const CHANGED = '<!-- @meta{layout=content} -->\n\n# One changed\n\nbody one\n\n<!-- a plain note. -->';

	// THE EDITOR'S TIMERS OUTLIVE IT. Opening a note holds its caret for a moment (`holdCaret`, ended by a timer), and the editor
	// asks for a frame to place its ghost caret (`ghostCaretPlugin`). A page torn down inside that moment (a test's jsdom, a closed
	// tab) met both reading the global `document` after it was gone: "document is not defined", vitest's one unhandled error on
	// #4038's docs-test. The hold now reaches only the field's own document, and the editor cancels its frame when it goes away.
	it('a note opened just before the page goes away leaves no timer that reads the global document', () => {
		vi.useFakeTimers();
		const realDocument = globalThis.document;
		try {
			const v = render(<ComposeView source={NOTE_DECK} onChange={() => {}} />);
			(v.container.querySelector('.cs-comment') as HTMLElement).click();
			expect(v.container.querySelector('.cs-comment-field'), 'the note opened, so its caret is held').not.toBeNull();
			v.unmount();
			// The page is gone; the hold's timer and the editor's frame have not run yet.
			vi.stubGlobal('document', undefined);
			expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
		} finally {
			vi.unstubAllGlobals();
			globalThis.document = realDocument;
			vi.useRealTimers();
		}
	});

	it('waits until the caret leaves the note field, then lands', async () => {
		const { view } = (() => {
			const v = render(<ComposeView source={NOTE_DECK} onChange={() => {}} />);
			return { view: v };
		})();
		(view.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		const field = view.container.querySelector('.cs-comment-field') as HTMLTextAreaElement;
		field.focus();
		expect(document.activeElement).toBe(field);
		view.rerender(<ComposeView source={CHANGED} onChange={() => {}} />);
		// Not applied while the author is writing in the note.
		expect(view.container.querySelector('h1')?.textContent).toBe('One');
		field.blur();
		await Promise.resolve();
		await Promise.resolve();
		expect(view.container.querySelector('h1')?.textContent).toBe('One changed');
	});

	it('does not land while the caret is on the panel, nor while the editor has it', async () => {
		const v = render(<ComposeView source={NOTE_DECK} onChange={() => {}} />);
		(v.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		const field = v.container.querySelector('.cs-comment-field') as HTMLTextAreaElement;
		field.focus();
		v.rerender(<ComposeView source={CHANGED} onChange={() => {}} />);
		// Tab to Remove: the panel keeps the caret, so the change still waits.
		(v.container.querySelector('.cs-comment-remove') as HTMLButtonElement).focus();
		await Promise.resolve();
		await Promise.resolve();
		expect(v.container.querySelector('h1')?.textContent).toBe('One');
		expect(v.container.querySelector('.cs-comment-field')).not.toBeNull();
	});

	it('an outside change that arrives while the caret is on Remove waits for it to leave', async () => {
		const v = render(<ComposeView source={NOTE_DECK} onChange={() => {}} />);
		(v.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		const remove = v.container.querySelector('.cs-comment-remove') as HTMLButtonElement;
		remove.focus();
		v.rerender(<ComposeView source={CHANGED} onChange={() => {}} />);
		expect(v.container.querySelector('h1')?.textContent).toBe('One');
		remove.blur();
		await Promise.resolve();
		await Promise.resolve();
		expect(v.container.querySelector('h1')?.textContent).toBe('One changed');
	});

	it('opens a deck that starts with a note without the note selected, so the first key cannot replace it', () => {
		render(<ComposeView source={'<!-- first note. -->\n\n---\n\n## B\n\nPara b.'} onChange={() => {}} />);
		expect(theView().state.selection.toJSON().type).not.toBe('node');
	});

	it('picking a slide that is only a note stays on that slide and does not echo another slide', () => {
		const ref = React.createRef<ComposeHandle>();
		const seen: number[] = [];
		render(<ComposeView ref={ref} source={'## A\n\nPara a.\n\n---\n\n<!-- only. -->\n\n---\n\n## C\n\nPara c.'} onChange={() => {}} onCursorSlide={(i: number) => seen.push(i)} />);
		seen.length = 0;
		ref.current?.revealSlide(1);
		expect(theView().state.selection.$from.index(0)).toBe(1);
		expect(seen).not.toContain(0);
	});

	it('picking a slide whose first block is a note puts the caret on text, not on the note', () => {
		const ref = React.createRef<ComposeHandle>();
		render(<ComposeView ref={ref} source={'## A\n\nPara a.\n\n---\n\n<!-- n2. -->\n\nPara two.'} onChange={() => {}} />);
		ref.current?.revealSlide(1);
		expect(theView().state.selection.toJSON().type).toBe('text');
	});
});

describe('ComposeView: the caret a reload starts on', () => {
	const FOLD_DECK = 'first paragraph, no heading.\n\nsecond paragraph, hidden when folded.\n\n---\n\n## B\n\nPara b.';
	const FOLD_DECK_EDITED = FOLD_DECK.replace('Para b.', 'Para b changed.');

	it('never starts in the text of a folded slide', () => {
		const v = render(<ComposeView source={FOLD_DECK} onChange={() => {}} />);
		const pmView = theView();
		// Fold slide 0 (a slide with no heading, so only its first block shows), then reload the deck from outside.
		pmView.dispatch(pmView.state.tr.setMeta(collapseKey, { pos: 0 }));
		expect(v.container.querySelectorAll('.cs-slide')[0]?.classList.contains('cs-collapsed')).toBe(true);
		v.rerender(<ComposeView source={FOLD_DECK_EDITED} onChange={() => {}} />);
		expect(v.container.querySelector('h2')?.nextElementSibling?.textContent).toBe('Para b changed.');
		const { $from } = theView().state.selection;
		expect($from.index(0), 'the caret sits on the open slide, not the folded one').toBe(1);
	});

	it('starts at the top of the deck when no slide is folded', () => {
		render(<ComposeView source={FOLD_DECK} onChange={() => {}} />);
		expect(theView().state.selection.$from.index(0)).toBe(0);
	});
});

describe('ComposeView: a note half written when the deck switches', () => {
	const A = '<!-- @meta{layout=content} -->\n\n# One\n\nbody one\n\n<!-- a plain note. -->';
	const B = '<!-- @meta{layout=content} -->\n\n# Other deck\n\nbody other';

	it('writes the words to the deck being left, not to the next deck', async () => {
		const onChange = vi.fn();
		const onRetire = vi.fn();
		const v = render(<ComposeView source={A} resetKey="deck-a" onChange={onChange} onRetire={onRetire} />);
		(v.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		const field = v.container.querySelector('.cs-comment-field') as HTMLTextAreaElement;
		field.focus();
		field.value = 'a plain note, half typed';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		// The deck switch: new source and a new key in the same render, no blur on the field.
		onChange.mockClear();
		v.rerender(<ComposeView source={B} resetKey="deck-b" onChange={onChange} onRetire={onRetire} />);
		expect(onRetire).toHaveBeenCalledTimes(1);
		expect(onRetire.mock.calls[0]?.[0]).toBe(A.replace('a plain note.', 'a plain note, half typed'));
		expect(onRetire.mock.calls[0]?.[1]).toBe('deck-a');
		expect(onChange, 'nothing reaches the next deck').not.toHaveBeenCalled();
		expect(v.container.querySelector('h1')?.textContent).toBe('Other deck');
	});

	it('writes nothing when the field was only opened', async () => {
		const onRetire = vi.fn();
		const v = render(<ComposeView source={A} resetKey="deck-a" onChange={() => {}} onRetire={onRetire} />);
		(v.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		v.rerender(<ComposeView source={B} resetKey="deck-b" onChange={() => {}} onRetire={onRetire} />);
		expect(onRetire).not.toHaveBeenCalled();
	});
});

describe('ComposeView: an outside change is shown, not applied twice', () => {
	const BASE = '<!-- @meta{layout=content} -->\n\n## Plan\n\nThe launch is on Monday.\n\nClosing words.';
	const CHANGED = BASE.replace('Monday', 'Tuesday morning');

	it('paints the changed line and words, and leaves the deck bytes and undo history alone', () => {
		const onChange = vi.fn();
		const v = render(<ComposeView source={BASE} onChange={onChange} />);
		const docBefore = theView().state.doc;
		v.rerender(<ComposeView source={CHANGED} onChange={onChange} />);
		expect(v.container.querySelectorAll('.cs-flash-block')).toHaveLength(1);
		expect(v.container.querySelector('.cs-flash-span')?.textContent).toBe('Tuesday morning');
		// The flash is decorations only: nothing is emitted, and the doc is the one the re-import built.
		expect(onChange).not.toHaveBeenCalled();
		expect(theView().state.doc.textContent).toContain('Tuesday morning');
		expect(theView().state.doc).not.toBe(docBefore);
	});

	it('does not paint the author\u2019s own edits', () => {
		const v = render(<ComposeView source={BASE} onChange={() => {}} />);
		const pmView = theView();
		const at = pmView.state.doc.textContent.indexOf('Closing');
		expect(at).toBeGreaterThan(-1);
		pmView.dispatch(pmView.state.tr.insertText('X', pmView.state.doc.content.size - 3));
		expect(v.container.querySelector('.cs-flash-block')).toBeNull();
	});

	it('does not move the preview to slide 1 when it paints', () => {
		const seen: number[] = [];
		const deck = (t: string) => `## A\n\none\n\n---\n\n## B\n\ntwo\n\n---\n\n## C\n\n${t}`;
		const v = render(<ComposeView source={deck('three')} onChange={() => {}} onCursorSlide={(i: number) => seen.push(i)} />);
		const ref = theView();
		ref.dispatch(ref.state.tr.setSelection(TextSelection.near(ref.state.doc.resolve(ref.state.doc.content.size - 2))));
		seen.length = 0;
		v.rerender(<ComposeView source={deck('three changed')} onChange={() => {}} onCursorSlide={(i: number) => seen.push(i)} />);
		expect(v.container.querySelector('.cs-flash-span')).not.toBeNull();
		expect(seen).toEqual([]);
	});
});

// Filo slice 4 (engineering/decisions/2026-10-27-filo-undo-history.md §3.3): an undo from the Studio's
// one history lands in Compose AT ONCE, even while the editor has focus. An outside change waits for
// blur; an undo that waited would look like it did nothing, and the next keystroke would emit from the
// stale document and put the undone change back.
describe('applyHistory — a Filo undo lands now, focused or not', () => {
	it('changes only the slide the undo touched, emits nothing, and puts the caret where the change was', () => {
		const onChange = vi.fn();
		const ref = React.createRef<ComposeHandle>();
		render(<ComposeView ref={ref} source={DECK} onChange={onChange} />);
		const view = theView();
		view.focus();
		moveCaretInto(view, 2);
		const [s0, s1, s2] = [view.state.doc.child(0), view.state.doc.child(1), view.state.doc.child(2)];
		const undone = DECK.replace('body two', 'body two, before');
		ref.current?.applyHistory(undone);
		expect(view.state.doc.child(1).textContent).toContain('body two, before');
		// Untouched slides keep their nodes (so their emit bytes stay exact), and the caret moves to the
		// end of the change (Filo note §3.4), as it does in the Markdown pane.
		expect(view.state.doc.child(0)).toBe(s0);
		expect(view.state.doc.child(2)).toBe(s2);
		expect(view.state.doc.child(1)).not.toBe(s1);
		expect(view.state.selection.$head.index(0)).toBe(1);
		// The Studio already holds this text: Compose does not echo it back as an edit.
		expect(onChange).not.toHaveBeenCalled();
		// The next keystroke emits from the NEW document, not the stale one.
		view.dispatch(view.state.tr.insertText('!', view.state.selection.head));
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange.mock.calls[0][0]).toContain('body two, before!');
	});

	// Found by the slice-4 checker: an outside change, then undone by ⌘Z, came back later and the next keystroke would have
	// re-recorded it. The change now lands at once (#4264); the undo still takes it back for good.
	it('an outside change that lands while focused, then undone, stays undone', () => {
		const onChange = vi.fn();
		const ref = React.createRef<ComposeHandle>();
		const { rerender } = render(<ComposeView ref={ref} source={DECK} onChange={onChange} />);
		const view = theView();
		view.focus();
		moveCaretInto(view, 1);
		const outside = DECK.replace('body two', 'body two AI');
		rerender(<ComposeView ref={ref} source={outside} onChange={onChange} />);
		expect(view.state.doc.child(1).textContent, 'witness: the outside change lands while focused').toContain('AI');
		ref.current?.applyHistory(DECK);
		rerender(<ComposeView ref={ref} source={DECK} onChange={onChange} />);
		view.dom.dispatchEvent(new FocusEvent('blur'));
		expect(view.state.doc.child(1).textContent).not.toContain('AI');
		expect(onChange).not.toHaveBeenCalled();
	});
});

// A slide's notes live on the slide (`<!-- @say{…} -->`, engineering/decisions/2026-11-20-four-notes.md), so Compose's
// own delete takes a slide's say line with it and leaves every other slide's where it was: there is no number to keep.
describe('Compose delete takes a slide’s notes with it', () => {
	it('deleting slide 1 removes its @say and keeps the others on their slides', () => {
		const deck = ['<!-- @meta{layout=title} -->\n\n# One\n\nbody one\n\n<!-- @say{Narrate one} -->', '<!-- @meta{layout=content} -->\n\n# Two\n\nbody two\n\n<!-- @say{Narrate two} -->'].join('\n\n---\n\n');
		const out: string[] = [];
		render(<ComposeView source={deck} onChange={(s) => out.push(s)} />);
		const view = theView();
		const first = view.dom.querySelectorAll('.cs-slide')[0];
		(first.querySelector('[aria-label="Delete slide"]') as HTMLElement).click();
		const after = out.at(-1) ?? '';
		expect(after).not.toContain('Narrate one');
		expect(after).toMatch(/# Two\n\nbody two\n\n<!-- @say\{Narrate two\} -->/);
	});
	// design/editorial.md §Studio buttons that commit: a delete acts at once and offers Undo, never a question first.
	it('one tap deletes, as its own step, and names what went for the Undo toast', () => {
		const deck = ['# One\n\nbody one', '# Two\n\nbody two'].join('\n\n---\n\n');
		const out: { src: string; meta?: { close?: boolean; label?: string; undo?: string } }[] = [];
		render(<ComposeView source={deck} onChange={(src, meta) => out.push({ src, meta })} describeDelete={() => '“One”'} />);
		const first = theView().dom.querySelectorAll('.cs-slide')[0];
		(first.querySelector('[aria-label="Delete slide"]') as HTMLElement).click();
		expect(first.querySelector('[aria-label="Confirm delete slide"]')).toBeNull();
		const last = out.at(-1);
		expect(last?.src).not.toContain('# One');
		expect(last?.meta).toEqual({ close: true, label: 'Delete slide', undo: 'Deleted “One”.', known: { slide: 0 } });
	});
	it('asks first while others are in a Live session, as the slide strip does', () => {
		const deck = ['# One\n\nbody one', '# Two\n\nbody two'].join('\n\n---\n\n');
		const out: string[] = [];
		render(<ComposeView source={deck} onChange={(src) => out.push(src)} askBeforeDelete />);
		const first = theView().dom.querySelectorAll('.cs-slide')[0];
		(first.querySelector('[aria-label="Delete slide"]') as HTMLElement).click();
		expect(out.at(-1) ?? deck, 'the first tap only asks').toContain('# One');
		(first.querySelector('[aria-label="Confirm delete slide"]') as HTMLElement).click();
		expect(out.at(-1)).not.toContain('# One');
	});
});

// Owner, iPhone (2026-11-11): Compose on slide 5, then Source, then Compose put the preview on slide 1, and a reload
// jumped there too. A view built while the author is on a slide starts there and says nothing; a resync keeps the
// slide the hub holds (by identity), not the old index.
describe('ComposeView — keeps the author on their slide', () => {
	beforeEach(() => {
		liveView = null;
	});
	const slideOf = (v: EditorView) => v.state.selection.$from.index(0);
	const blockOf = (v: EditorView) => v.state.selection.$from.parent.textContent;

	it('a view built while the author is on a slide starts there, on the caret line, and reports nothing', () => {
		const reports: number[] = [];
		render(<ComposeView source={DECK} onChange={() => {}} onCursorSlide={(i) => reports.push(i)} focusAtMount={() => ({ slide: 1, line: 'body two' })} />);
		const v = theView();
		expect(slideOf(v)).toBe(1);
		expect(blockOf(v)).toBe('body two');
		// A selection-only transaction, as the kernels' first pass makes: still the same slide, so still nothing to report.
		v.dispatch(v.state.tr.setMeta('probe', true));
		expect(reports).toEqual([]);
	});

	it('a caret line that matches no block lands on the slide, and a slide out of range falls back to the start', () => {
		render(<ComposeView source={DECK} onChange={() => {}} focusAtMount={() => ({ slide: 1, line: 'not on this slide' })} />);
		expect(slideOf(theView())).toBe(1);
		liveView = null;
		render(<ComposeView source={DECK} onChange={() => {}} focusAtMount={() => ({ slide: 9, line: null })} />);
		expect(slideOf(theView())).toBe(0);
	});

	it('a resync after a slide is inserted above follows the slide the hub holds, not the old index, and reports nothing', () => {
		const reports: number[] = [];
		let hubSlide = 2;
		const props = { onChange: () => {}, onCursorSlide: (i: number) => reports.push(i), focusAtMount: () => ({ slide: hubSlide, line: '' }) };
		const r = render(<ComposeView source={DECK} {...props} />);
		expect(slideOf(theView())).toBe(2);
		// An outside change puts a slide in front; the hub, matching slides by identity, now holds index 3 for the same slide.
		hubSlide = 3;
		r.rerender(<ComposeView source={['# Zero\n\nbody zero', DECK].join('\n\n---\n\n')} {...props} />);
		const v = theView();
		expect(slideOf(v)).toBe(3);
		expect(v.state.doc.child(3).textContent).toContain('Three');
		expect(reports).toEqual([]);
	});
});

// THE EMPTY FLAG FOLLOWS THE EDITOR'S TEXT, not the `source` prop (engineering/decisions/2026-11-17-compose-empty-deck.md;
// the checker on #3273). An outside change lands at once, even while the author is in the editor (#4264), so the flag must
// go in the same commit: the shell's start grid never sits over text.
describe('ComposeView: the empty state when an outside change lands', () => {
	it('reports the change as soon as it lands, focused or not', async () => {
		const seen: { blank: boolean }[] = [];
		const onEmpty = (e: { blank: boolean }) => seen.push(e);
		const v = render(<ComposeView source="" onChange={() => {}} emptyStart onEmpty={onEmpty} />);
		expect(seen.at(-1)?.blank).toBe(true);
		const pm = v.container.querySelector('.ProseMirror') as HTMLElement;
		pm.focus();
		expect(liveView?.hasFocus()).toBe(true);
		v.rerender(<ComposeView source={'## Hello\n\nA line.'} onChange={() => {}} emptyStart onEmpty={onEmpty} />);
		await Promise.resolve();
		expect(v.container.querySelector('h2')?.textContent).toBe('Hello');
		expect(seen.at(-1)?.blank).toBe(false);
	});
});

// EVERY VIEW IS LIVE (#4264). An outside change (another tab's edit, an actor's in this one) used to wait while the person
// typed in Compose, until a blur (D2). A hidden tab, or a window in the background, keeps its focused element, so the wait
// never ended there (the owner's iPhone, #4257). It now lands at once, in place, with the author's caret and selection kept.
/** The page as a person sees it: whether the tab is on screen, and whether its window has the focus. */
const at = (state: { visible: boolean; focused: boolean } = { visible: true, focused: true }) => {
	vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state.visible ? 'visible' : 'hidden');
	vi.spyOn(document, 'hasFocus').mockReturnValue(state.focused);
};

describe('ComposeView: an outside change lands at once, caret kept', () => {
	const BASE = '<!-- @meta{layout=content} -->\n\n# One\n\nbody one\n\n---\n\n## Two\n\nthe second slide, where the author types';
	afterEach(() => vi.restoreAllMocks());
	/** Put the caret (or a selection) on `word` in the slide at `index`, `from` characters into it. */
	const caretOn = (view: EditorView, word: string, from = 0, length = 0) => {
		let pos = -1;
		view.state.doc.descendants((n, p) => {
			if (pos < 0 && n.isText && n.text?.includes(word)) pos = p + (n.text?.indexOf(word) ?? 0) + from;
		});
		if (pos < 0) throw new Error(`no ${word}`);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos, pos + length)));
	};
	/** A person at the tab, typing in Compose on `BASE`, with the caret `from` characters into `word`. */
	const typingIn = (word: string, from: number) => {
		at();
		const v = render(<ComposeView source={BASE} onChange={() => {}} />);
		const view = theView();
		view.dom.focus();
		caretOn(view, word, from);
		return { v, view };
	};
	const around = (view: EditorView) => {
		const { from, to } = view.state.selection;
		return { before: view.state.doc.textBetween(Math.max(0, from - 6), from), chosen: view.state.doc.textBetween(from, to) };
	};

	for (const where of [
		{ name: 'while the person is at the tab with the caret in Compose', visible: true, focused: true },
		{ name: 'while the tab is hidden, though the editor keeps its focus', visible: false, focused: false },
		{ name: 'while the window is in the background', visible: true, focused: false },
	])
		it(`lands at once ${where.name}`, () => {
			at(where);
			const v = render(<ComposeView source={BASE} onChange={() => {}} />);
			theView().dom.focus();
			expect(theView().hasFocus()).toBe(true);
			v.rerender(<ComposeView source={BASE.replace('# One', '# One changed')} onChange={() => {}} />);
			expect(v.container.querySelector('h1')?.textContent).toBe('One changed');
		});

	it('a change in another slide leaves the caret and the selection exactly where they were, and emits nothing', () => {
		at({ visible: true, focused: true });
		const onChange = vi.fn();
		const v = render(<ComposeView source={BASE} onChange={onChange} />);
		const view = theView();
		view.dom.focus();
		caretOn(view, 'where the author', 0, 5);
		expect(around(view).chosen).toBe('where');
		v.rerender(<ComposeView source={BASE.replace('body one', 'body one, and a much longer line another tab wrote')} onChange={onChange} />);
		expect(v.container.textContent).toContain('another tab wrote');
		expect(around(view), 'the selection moved with its words').toEqual({ before: 'lide, ', chosen: 'where' });
		expect(onChange, 'an outside change is not the author\u2019s edit').not.toHaveBeenCalled();
		// The author's next key lands where they were, and goes out with the other tab's words.
		view.dispatch(view.state.tr.insertText('X'));
		expect(onChange.mock.calls.at(-1)?.[0]).toContain('slide, X the author types');
		expect(onChange.mock.calls.at(-1)?.[0]).toContain('another tab wrote');
	});

	it('a change earlier in the caret\u2019s own line moves the caret with its words', () => {
		const { v, view } = typingIn('author types', 'author'.length);
		expect(around(view).before).toBe('author');
		v.rerender(<ComposeView source={BASE.replace('the second slide', 'the much improved second slide')} onChange={() => {}} />);
		expect(view.state.doc.textContent).toContain('much improved');
		expect(around(view).before).toBe('author');
	});

	it('a change later in the caret\u2019s own line leaves the caret where it is', () => {
		const { v, view } = typingIn('second slide', 'second'.length);
		v.rerender(<ComposeView source={BASE.replace('author types', 'author types and keeps typing')} onChange={() => {}} />);
		expect(view.state.doc.textContent).toContain('keeps typing');
		expect(around(view).before).toBe('second');
	});

	// A blank line before the new item makes the list loose: the list node changes above the caret's own, untouched line.
	it('an item added after a blank line, which loosens the list, leaves the caret on its own line', () => {
		const LIST = '## Two\n\n- the caret line';
		at();
		const v = render(<ComposeView source={LIST} onChange={() => {}} />);
		const view = theView();
		view.dom.focus();
		caretOn(view, 'the caret line', 'the caret line'.length);
		v.rerender(<ComposeView source={`${LIST}\n\n- a line from tab B`} onChange={() => {}} />);
		expect(view.state.doc.textContent).toContain('a line from tab B');
		expect(view.state.selection.$head.parent.textContent).toBe('the caret line');
		expect(view.state.selection.$head.parentOffset).toBe('the caret line'.length);
	});

	it('a slide added above keeps the caret on its words', () => {
		const { v, view } = typingIn('author types', 'author'.length);
		v.rerender(<ComposeView source={`## New\n\na slide another tab added\n\n---\n\n${BASE}`} onChange={() => {}} />);
		expect(view.state.doc.childCount).toBe(3);
		expect(around(view).before).toBe('author');
		expect(view.state.selection.$from.index(0)).toBe(2);
	});
});

// Markdown holds neither a space at the end of a line nor an empty line, and another writer's change rebuilds the slide from
// its text: "second " and "third" became "secondthird", for everyone in the session (the iPhone run of #4879).
describe('ComposeView: what the author typed just before an outside change, and Markdown cannot hold yet', () => {
	afterEach(() => vi.restoreAllMocks());
	const slide = (title: string, body: string) => `<!-- @meta{layout=content} -->\n\n# ${title}\n\n${body}`;
	const swap = (deck: string) => {
		const [one, mine, last] = deck.split('\n\n---\n\n');
		return [one, last, mine].join('\n\n---\n\n');
	};
	const LINES = { text: 'the caret line', bullet: '- a bullet\n- the caret line', heading: '## the caret line', bold: 'some **the caret line**' };
	const THEIRS: Record<string, (deck: string) => string> = {
		'moves the slide': swap,
		'moves it and writes on it': (d) => swap(d.replace('# Mine', '# Mine THEIRS')),
		'writes above on this slide': (d) => d.replace('# Mine', '# Mine THEIRS'),
		'writes in this line': (d) => d.replace('the caret', 'THEIRS the caret'),
		'writes behind this line': (d) => d.replace(/caret line(\**)/, 'caret line$1 THEIRS'),
		'adds a line below': (d) => d.replace(/(# Mine[\s\S]*?)(\n\n---)/, '$1\n\nTHEIRS$2'),
		'writes on another slide': (d) => d.replace('body one', 'body one THEIRS'),
	};
	for (const [kind, body] of Object.entries(LINES))
		for (const [what, theirs] of Object.entries(THEIRS))
			it.each(['space', 'Enter'])(`${kind}: a co-editor ${what}, right after %s`, (key) => {
				at();
				let deck = [slide('One', 'body one'), slide('Mine', body), slide('Last', 'body last')].join('\n\n---\n\n');
				const onChange = (text: string) => {
					deck = text;
				};
				const v = render(<ComposeView source={deck} onChange={onChange} />);
				const show = () => v.rerender(<ComposeView source={deck} onChange={onChange} />);
				const view = theView();
				view.dom.focus();
				let end = -1;
				view.state.doc.descendants((n, p) => {
					if (n.isTextblock && n.textContent.endsWith('the caret line')) end = p + 1 + n.content.size;
				});
				view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
				if (key === 'space') view.dispatch(view.state.tr.insertText(' '));
				else if (kind === 'bullet') splitListItem(view.state.schema.nodes.list_item)(view.state, view.dispatch);
				else splitBlock(view.state, view.dispatch);
				show();
				deck = theirs(deck);
				show();
				view.dispatch(view.state.tr.insertText('NEXT'));
				const mine = deck.split('\n\n---\n\n').find((s) => s.includes('# Mine'))?.replaceAll('**', '').replace(/ +/g, ' ');
				expect(mine, 'the next word is not on its slide, behind the space or on the new line').toMatch(key === 'space' ? /the caret line( THEIRS)? NEXT/ : /the caret line( THEIRS)?\n+(- )?NEXT/);
			});
});

// The checker's three on #4264: a change held for a note is never dropped once the note is left; a fold survives another
// tab moving slides; and the caret follows ITS slide through a move, not the slide that now sits where it was.
describe('ComposeView: an outside change, held or moved', () => {
	afterEach(() => vi.restoreAllMocks());
	const NOTE = '<!-- @meta{layout=content} -->\n\n# One\n\nbody one\n\n<!-- a plain note. -->\n\n---\n\n<!-- @meta{layout=content} -->\n\n# Two\n\nbody two';
	/** A person writing in slide 1's note when tab B's change to slide 2 arrives. */
	const writingANote = async () => {
		at();
		const onChange = vi.fn();
		const v = render(<ComposeView source={NOTE} onChange={onChange} />);
		(v.container.querySelector('.cs-comment') as HTMLElement).click();
		await Promise.resolve();
		const field = v.container.querySelector('.cs-comment-field') as HTMLTextAreaElement;
		field.focus();
		v.rerender(<ComposeView source={NOTE.replace('# Two', '# Two from tab B')} onChange={onChange} />);
		return { field, onChange };
	};

	it('a change held while a note is written lands when the note is left by Escape, and the next key keeps it', async () => {
		const { field, onChange } = await writingANote();
		expect(theView().state.doc.textContent, 'held while the note is written').not.toContain('from tab B');
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await Promise.resolve();
		await Promise.resolve();
		const view = theView();
		expect(view.state.doc.textContent, 'landed once the note was left').toContain('from tab B');
		view.dispatch(view.state.tr.insertText('X'));
		expect(onChange.mock.calls.at(-1)?.[0]).toContain('# Two from tab B');
	});

	it('a note written while a change is held goes out with that change, not over it', async () => {
		const { field, onChange } = await writingANote();
		fireEvent.change(field, { target: { value: 'a rewritten note.' } });
		field.blur();
		await Promise.resolve();
		await Promise.resolve();
		const sent = onChange.mock.calls.at(-1)?.[0] as string;
		expect(sent).toContain('a rewritten note.');
		expect(sent, 'the other tab’s words were dropped').toContain('# Two from tab B');
	});

	const THREE = ['## Alpha\n\nalpha body', '## Bravo\n\nwhere the author types', '## Charlie\n\ncharlie body'];
	const deck = (order: string[]) => order.join('\n\n---\n\n');
	const mountThree = () => {
		at();
		const v = render(<ComposeView source={deck(THREE)} onChange={() => {}} />);
		return { v, view: theView() };
	};

	it('a fold stays on its slide when another tab moves it', () => {
		const { v, view } = mountThree();
		let charlie = 0;
		for (let i = 0; i < 2; i++) charlie += view.state.doc.child(i).nodeSize;
		view.dispatch(view.state.tr.setMeta(collapseKey, { pos: charlie }));
		v.rerender(<ComposeView source={deck([THREE[2], THREE[0], THREE[1]])} onChange={() => {}} />);
		const slides = [...v.container.querySelectorAll('.cs-slide')];
		expect(slides[0]?.textContent).toContain('Charlie');
		expect(slides[0]?.classList.contains('cs-collapsed'), 'the fold was lost in the move').toBe(true);
		expect(slides.filter((s) => s.classList.contains('cs-collapsed'))).toHaveLength(1);
	});

	for (const [name, order] of [
		['moved to the end', [THREE[0], THREE[2], THREE[1]]],
		['moved to the front', [THREE[1], THREE[0], THREE[2]]],
		['moved to the front and its heading rewritten', [THREE[1].replace('## Bravo', '## Bravo, rewritten'), THREE[0], THREE[2]]],
	] as const)
		it(`the caret stays in its own slide when another tab moves that slide (${name})`, () => {
			const { v, view } = mountThree();
			view.dom.focus();
			let pos = -1;
			view.state.doc.descendants((n, p) => {
				if (pos < 0 && n.isText && n.text?.includes('where the author')) pos = p + 'where the author'.length;
			});
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
			v.rerender(<ComposeView source={deck([...order])} onChange={() => {}} />);
			const { $head } = view.state.selection;
			expect($head.node(1).textContent, 'the caret landed in another slide').toContain('where the author types');
			expect($head.parent.textContent.slice(0, $head.parentOffset)).toBe('where the author');
		});
});

// The checker on #4300, round three: the full rebuild (`resyncFrom`) found a deleted caret slide's "match" by the
// `<!-- @meta{…} -->` line nearly every slide has, and sent the caret to the top of the deck. Only a slide that kept the
// caret's own line may win over the hub. A separator respelled (`ODD`) makes the scoped apply give up, so the rebuild runs.
describe('ComposeView: the full rebuild and the caret\u2019s slide', () => {
	const S = (t: string, b: string) => `<!-- @meta{layout=content} -->\n\n# ${t}\n\n${b}`;
	const A = S('Alpha', '- TODO\n- alpha line');
	const B = S('Bravo', '- bravo line');
	const C = S('Charlie', '- TODO\n- caret line here');
	const D = S('Delta', '- delta line');
	const SEP = '\n\n---\n\n';
	const ODD = '\n\n---\n\n\n';
	afterEach(() => vi.restoreAllMocks());
	const run = (next: string, hub: number, start = [A, B, C, D].join(SEP)) => {
		at();
		let hubSlide = -1;
		const focusAtMount = (peek?: boolean) => (peek && hubSlide >= 0 ? { slide: hubSlide, line: null } : null);
		const v = render(<ComposeView source={start} onChange={() => {}} focusAtMount={focusAtMount} />);
		const view = theView();
		view.dom.focus();
		let pos = -1;
		view.state.doc.descendants((n, p) => {
			if (pos < 0 && n.isText && n.text?.includes('caret line here')) pos = p + 'caret'.length;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
		hubSlide = hub;
		v.rerender(<ComposeView source={next} onChange={() => {}} focusAtMount={focusAtMount} />);
		return view.state.selection.$from;
	};

	it('a deleted caret slide sends the caret where the hub says, not to a slide that shares a stock line', () => {
		const $from = run(A + ODD + [B, D].join(SEP), 2);
		expect($from.index(0), 'the caret went to a slide that only shares "- TODO" and the layout line').toBe(2);
	});

	it('a moved and renamed slide keeps a caret on a bold line', () => {
		const BOLD = C.replace('- caret line here', '- **bold** caret line here');
		// The hub is stale (2): the slide moved to the front.
		const $from = run(BOLD.replace('# Charlie', '# Charlie renamed') + ODD + [A, B, D].join(SEP), 2, [A, B, BOLD, D].join(SEP));
		expect($from.index(0), 'a formatted caret line never matched, and the stale hub won').toBe(0);
		expect($from.parent.textContent).toBe('bold caret line here');
	});

	it('a rewritten heading keeps the caret on its line in its slide', () => {
		const $from = run(A + ODD + [B, C.replace('# Charlie', '# Charlie renamed'), D].join(SEP), 2);
		expect($from.index(0)).toBe(2);
		expect($from.parent.textContent.slice(0, $from.parentOffset)).toBe('caret');
	});
});

