import fs from 'node:fs';
import { createRequire } from 'node:module';
import { toggleMark } from 'prosemirror-commands';
import { history, undo, undoDepth } from 'prosemirror-history';
import { DOMParser as PMDOMParser } from 'prosemirror-model';
import { EditorState, NodeSelection, type Plugin, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterAll, describe, expect, it } from 'vitest';
import { deckName, shippedDecks } from '@/test/corpus';
import { deckSchema, deckToDoc, docToDeck, emitDeck, initBaseline, rebaselineSlides } from './deck-doc';
import { recordOnFilo } from './filo-harness.test-util';
import { closeFiloGroup } from './filo-history';
import { serializeInlineObject } from './inline-object';
import {
	aOrAn,
	closeObjectEditor,
	editObject,
	editObjectAsText,
	type InlineKernels,
	inlineObjectsPlugin,
	insertBlocker,
	insertObject,
	kindOf,
	leaveObject,
	normalizeDeck,
	normalizeObjects,
	type OpenObject,
	openObject,
	openObjectEditor,
} from './inline-objects';

// The REAL kernels, the same module the Studio loads through the authoring bundle.
const kernels = createRequire(import.meta.url)('../../../../lib/authoring/inline-editors.js') as InlineKernels;

const DECK = [
	'<!-- @meta{layout=content} -->',
	'',
	'## Status',
	'',
	'Shipped `{SHIPPED, c2}` and `{BETA, tag, c4}`, but `{x}` is not a pill and `{{name}}` is not either.',
	'',
	'- Item `{3, circle}`',
	'',
	'```text',
	'a fence with `{LIVE}` inside',
	'```',
	'',
	'---',
	'',
	'<!-- @meta{layout=content} -->',
	'',
	'## Next',
	'',
	'Plain slide with `{DONE, c1}`.',
	'',
	'---',
	'',
	'<!-- @meta{layout=content} -->',
	'',
	'## Locked',
	'',
	'This has ~~strike~~ and `{LOCKED, c6}`.',
].join('\n');

function mount(source: string, onOpenChange: (o: OpenObject | null) => void = () => {}, extra: Plugin[] = [history()]) {
	const doc = deckToDoc(source);
	const plugin = inlineObjectsPlugin({ getKernels: () => kernels, getDeckLiteral: () => false, onOpenChange });
	const view = new EditorView(document.createElement('div'), { state: EditorState.create({ doc, plugins: [plugin, ...extra] }) });
	normalizeDeck(view, kernels, false);
	return view;
}

/** Every object node in the document, in order, with its position. */
function objects(doc: ReturnType<typeof deckToDoc>) {
	const out: { pos: number; src: string }[] = [];
	doc.descendants((node, pos) => {
		if (node.type === deckSchema.nodes.inline_object) out.push({ pos, src: node.attrs.src as string });
	});
	return out;
}

const texts = (view: EditorView) => objects(view.state.doc).map((o) => o.src);

/** The objects a fresh load of the deck this document writes would have: the round trip an author's next visit makes. */
function reparsed(view: EditorView): string[] {
	const doc = deckToDoc(docToDeck(view.state.doc));
	const tr = normalizeObjects(EditorState.create({ doc }), kernels, false, { sparing: false });
	return objects(tr?.doc ?? doc).map((o) => o.src);
}

describe('the inline object node', () => {
	it('turns the code spans the engine reads as pills into nodes, and nothing else', () => {
		const view = mount(DECK);
		expect(texts(view)).toEqual(['{SHIPPED, c2}', '{BETA, tag, c4}', '{3, circle}', '{DONE, c1}']);
		// `{x}` and `{{name}}` are not pills, the fenced one is not inline, and the locked slide stays text.
		const deck = docToDeck(view.state.doc);
		expect(deck).toContain('`{x}`');
		expect(deck).toContain('`{LOCKED, c6}`');
	});

	it('writes back exactly the bytes it came from', () => {
		const view = mount(DECK);
		expect(docToDeck(view.state.doc)).toBe(docToDeck(deckToDoc(DECK)));
	});

	it('keeps the formatting around it', () => {
		const src = '<!-- @meta{layout=content} -->\n\n## T\n\nBold **`{SHIPPED, c2}`** and *`{BETA}`* here.';
		const view = mount(src);
		expect(texts(view)).toEqual(['{SHIPPED, c2}', '{BETA}']);
		expect(docToDeck(view.state.doc)).toBe(docToDeck(deckToDoc(src)));
		const first = view.state.doc.nodeAt(objects(view.state.doc)[0].pos);
		expect(first?.marks.map((m) => m.type.name)).toEqual(['strong']);
	});

	it('leaves two adjacent spans that merged into one run as text', () => {
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\n`{A}``{B}`');
		expect(texts(view)).toEqual([]);
	});

	it('does nothing in a deck that turned the inline grammar off', () => {
		const state = EditorState.create({ doc: deckToDoc(DECK) });
		expect(normalizeObjects(state, kernels, true)).toBeNull();
		const slideOff = deckToDoc(`<!-- @meta{class=inline-code-literal} -->\n\n## T\n\n\`{SHIPPED, c2}\``);
		expect(normalizeObjects(EditorState.create({ doc: slideOff }), kernels, false)).toBeNull();
	});

	it('leaves a chart row\'s data record as the code it is: the chart reads it, it is not a pill', () => {
		// `{4.2}` is a valid pill label, so the pill pass would take it; on a chart slide the row's last
		// span is the chart's record (lib/core/chart-rows.js `ownsRecordSpan`).
		const chart = mount('<!-- @meta{layout=bar} -->\n\n## T\n\n- EMEA `{4.2}`\n- APAC `{NEW, tag}` new `{1.8}`');
		expect(texts(chart)).toEqual(['{NEW, tag}']);
		// The same rows on a slide outside the model are pills, and a description keeps its pill.
		const list = mount('<!-- @meta{layout=content} -->\n\n## T\n\n- EMEA `{4.2}`');
		expect(texts(list)).toEqual(['{4.2}']);
		const quoted = mount('<!-- @meta{layout=bar} -->\n\n## T\n\n- EMEA `4.2`\n  > see `{LIVE}`');
		expect(texts(quoted)).toEqual(['{LIVE}']);
	});

	it('agrees with the engine on where the chart\'s record is: cells, wrapped spans, detail rows, later lists', () => {
		const src = (cls: string, body: string) => `<!-- @meta{class=${cls}} -->\n\n## T\n\n${body}`;
		// A table cell holding only the record is the chart's (table slides are not locked in Compose).
		expect(texts(mount(src('heatmap', '| | Mon | Tue |\n|---|---|---|\n| AM | `{3}` | `{5}` |')))).toEqual([]);
		expect(texts(mount(src('matrix-grid', '| | A |\n|---|---|\n| S | `{done}` |')))).toEqual([]);
		// A span wrapped in emphasis is not the row's last child in the engine, so it is a pill.
		expect(texts(mount(src('bar', '- EMEA **`{4.2}`**')))).toEqual(['{4.2}']);
		// A record under a valued row is detail, where a pill is a pill.
		expect(texts(mount(src('piechart', '- Direct `60%`\n  - Online `{40%}`')))).toEqual(['{40%}']);
		// Only the slide's first list is the chart's.
		expect(texts(mount(src('bar', '- EMEA `{4.2}`\n\nStatus:\n\n1. Shipped `{12}`')))).toEqual(['{12}']);
		// A comment after the record is content to the engine (an html_inline child), so the record is not the row's last span.
		expect(texts(mount(src('bar', '- A `{3}` <!-- c -->\n- B `{4}`')))).toEqual(['{3}']);
		expect(texts(mount(src('matrix-grid', '| | A |\n|---|---|\n| S | `{done}` <!-- c --> |')))).toEqual(['{done}']);
	});

	it('agrees with the engine on the lead paragraph: a row holds its value once, in its first block', () => {
		const src = (cls: string, body: string) => `<!-- @meta{class=${cls}} -->\n\n## T\n\n${body}`;
		// The row already has a value, so a delta beside it is a pill.
		expect(texts(mount(src('bar', '- North `40` up `{+3%}`')))).toEqual(['{+3%}']);
		expect(texts(mount(src('bar', '- Q2 `16` `{risk}`\n  - vs plan `{-12%}`')))).toEqual(['{risk}', '{-12%}']);
		// A second paragraph is not the row's lead.
		expect(texts(mount(src('bar', '- Q1\n\n  about `{+3%}`\n- Q2 `5`')))).toEqual(['{+3%}']);
		// Bullet reads every nested row as detail.
		expect(texts(mount(src('bullet', '- Uptime\n  - vs plan `{+3%}`\n- Cost `3` `5`')))).toEqual(['{+3%}']);
	});

	it('counts a pill already drawn before the span as code, as the engine does', () => {
		// `{LIVE}` is an object by now; the record after it is "after another code span" in the source, so a pill.
		const chart = mount('<!-- @meta{layout=bar} -->\n\n## T\n\n- EMEA `{LIVE}` `{4.2}`');
		expect(texts(chart)).toEqual(['{LIVE}', '{4.2}']);
	});

	it('plain text copy and textContent still see the notation', () => {
		const view = mount(DECK);
		expect(view.state.doc.textContent).toContain('{SHIPPED, c2}');
	});

	it('a video record, in either spelling, is one object the video panel edits in the author\'s spelling', () => {
		const full = '@video{"https://youtu.be/aqz-KE-bpKQ", title="Tour", mat}';
		expect(kindOf(full, kernels)?.kind.id).toBe('video');
		expect(kindOf('>{https://vimeo.com/123456}', kernels)?.kind.id).toBe('video');
		const owner = kindOf(full, kernels);
		expect((owner?.fields as { written: Record<string, unknown> }).written).toEqual({ url: 'https://youtu.be/aqz-KE-bpKQ', title: 'Tour', frame: 'mat' });
		expect(owner?.kind.edit(full, { frame: 'keyline' }, kernels)).toBe('@video{"https://youtu.be/aqz-KE-bpKQ", title="Tour", keyline}');
		expect(kindOf('>{https://vimeo.com/123456}', kernels)?.kind.edit('>{https://vimeo.com/123456}', { size: 'lg' }, kernels)).toBe('>{https://vimeo.com/123456, lg}');
		// A word outside the vocabulary is refused, not guessed.
		expect(owner?.kind.edit(full, { frame: 'polaroid' }, kernels)).toBeNull();
	});

	it('a video draws the slide\'s own figure, with its link disarmed and the author\'s words as text', () => {
		const src = '@video{"https://youtu.be/aqz-KE-bpKQ", title="<img src=x onerror=alert(1)>", mat, nimbus=40}';
		const fig = kindOf(src, kernels)?.kind.draw(document, src, kernels) as HTMLElement;
		expect(fig.matches('figure.video-embed.lat-media')).toBe(true);
		expect(fig.getAttribute('data-frame')).toBe('mat');
		expect(fig.getAttribute('data-finish')).toBe('nimbus');
		expect(fig.querySelector('.video-play')).toBeTruthy();
		expect(fig.querySelector('.video-provider')?.textContent).toBe('Watch on YouTube');
		const a = fig.querySelector('a') as HTMLAnchorElement;
		expect(a.hasAttribute('href')).toBe(false);
		expect(a.hasAttribute('target')).toBe(false);
		expect(fig.querySelector('img')).toBeNull();
		expect(fig.querySelector('.lat-media-title')?.textContent).toBe('<img src=x onerror=alert(1)>');
		// An address the slide cannot draw draws nothing here either: the span shows its source.
		expect(kindOf('>{https://example.com/clip}', kernels)?.kind.draw(document, '>{https://example.com/clip}', kernels)).toBeNull();
	});

	it('a video\'s figure passes the slide sanitizer before it is parsed (HARD RULE #22)', () => {
		// A kernel that hands back hostile markup: what reaches the document must be the sanitizer's output. This pins the
		// sanitizer at the parse itself, which the #22 census (tools/check-ownership.js) counts but cannot read.
		const hostile = { ...kernels, video: { ...kernels.video, figureHtml: () => '<figure class="video-embed lat-media"><img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a></figure>' } } as InlineKernels;
		const src = '@video{"https://youtu.be/aqz-KE-bpKQ"}';
		const fig = kindOf(src, hostile)?.kind.draw(document, src, hostile) as HTMLElement;
		expect(fig).toBeTruthy();
		expect(fig.querySelector('script')).toBeNull();
		expect(fig.querySelector('img')?.hasAttribute('onerror') ?? false).toBe(false);
		expect(fig.outerHTML).not.toMatch(/javascript:|onerror|<script/i);
	});

	it('a video record in a deck becomes an object and the deck writes back byte for byte', () => {
		const deck = '## Watch\n\n`@video{"https://youtu.be/aqz-KE-bpKQ", title="Tour"}`\n\nAnd `>{https://vimeo.com/123456}` here.';
		const view = mount(deck);
		const srcs: string[] = [];
		view.state.doc.descendants((n) => {
			if (n.type.name === 'inline_object') srcs.push(n.attrs.src as string);
		});
		expect(srcs).toEqual(['@video{"https://youtu.be/aqz-KE-bpKQ", title="Tour"}', '>{https://vimeo.com/123456}']);
		expect(docToDeck(view.state.doc)).toBe(deck);
	});

	it('the document and the slide both ask the kernel, never a second parser', () => {
		expect(kindOf('{SHIPPED, c2}', kernels)?.kind.id).toBe('pill');
		expect(kindOf('{x}', kernels)).toBeNull();
		expect(kindOf('{a}\n---\n{b}', kernels)).toBeNull();
	});
});

// The property that matters for every deck an author opens: drawing the objects must not change
// one byte of the deck. Run over every deck, gallery and baseline the repo ships.
describe('opening a deck changes no bytes (the shipped corpus)', () => {
	// One test per deck, so a failure names its deck and no test does the whole corpus: as one test this took 2.2 s alone
	// and 27 s under load, past the 20 s hang guard (engineering/decisions/2026-12-06-studio-unit-tests-under-load.md).
	const files = shippedDecks();
	const seen = { decks: 0, withObjects: 0, converted: 0, avatarsAndIcons: 0 };
	// Anti-vacuity over the whole corpus, from what the per-deck tests converted; asserted only when every deck's test ran.
	afterAll(() => {
		if (seen.decks < files.length) return;
		// Measured when this was written: 112 pills in 6 decks convert (4 more sit in literal decks).
		expect(seen.avatarsAndIcons).toBeGreaterThanOrEqual(130); // 93 avatars and 47 icons (2026-10-21): they convert too, not only the pills
		expect(seen.withObjects).toBeGreaterThanOrEqual(5);
		expect(seen.converted).toBeGreaterThanOrEqual(100);
	});

	it('has a real corpus', () => {
		expect(files.length).toBeGreaterThan(100);
	});

	it.each(files.map((f) => [deckName(f), f]))('%s: emits the same deck with and without the objects, and keeps every untouched slide verbatim', (name, file) => {
		seen.decks++;
		const source = fs.readFileSync(file, 'utf8');
		let doc: ReturnType<typeof deckToDoc>;
		try {
			doc = deckToDoc(source);
		} catch {
			return; // a deck Compose cannot parse is not Compose's to open
		}
		const base = initBaseline(doc);
		const before = emitDeck(doc, base);
		const state = EditorState.create({ doc });
		const tr = normalizeObjects(state, kernels, kernels.isLiteralFromSource(source));
		if (!tr) return;
		seen.withObjects++;
		seen.converted += objects(tr.doc).length;
		seen.avatarsAndIcons += objects(tr.doc).filter((o) => /^[!^]\{/.test(o.src)).length;
		// The silent pass re-points the baseline; the emit must be byte-identical to the one without objects.
		const base2 = initBaseline(doc);
		rebaselineSlides(tr.doc, base2);
		expect(emitDeck(tr.doc, base2), name).toBe(before);
		// And a full re-serialize (the edited-slide path) agrees too.
		expect(docToDeck(tr.doc), name).toBe(docToDeck(doc));
	});
});

describe('the selection decides text or object', () => {
	it('leaves a span as text while the selection touches it, and turns it into an object when the selection leaves', () => {
		const view = mount(DECK, undefined, [history()]);
		// Turn the first object back into text and keep the caret in it.
		const [first] = objects(view.state.doc);
		expect(editObjectAsText(view, first.pos)).toBe(true);
		expect(texts(view)).toEqual(['{BETA, tag, c4}', '{3, circle}', '{DONE, c1}']);
		const sel = view.state.selection;
		expect(view.state.doc.textBetween(sel.from, sel.to)).toBe('SHIPPED, c2');
		// Typing inside it stays text.
		view.dispatch(view.state.tr.insertText('X', sel.from));
		expect(texts(view)).not.toContain('{XSHIPPED, c2}');
		// Moving away completes it: the span is an object again (the engine reads `{XSHIPPED, c2}` as a pill).
		view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
		expect(texts(view)).toContain('{XSHIPPED, c2}');
	});

	it('does not touch a span the caret is at the edge of', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		editObjectAsText(view, first.pos);
		const node = view.state.doc.nodeAt(first.pos);
		expect(node?.isText).toBe(true);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, first.pos + (node?.nodeSize ?? 0))));
		expect(view.state.doc.nodeAt(first.pos)?.isText).toBe(true);
	});

	it('does not run after an undo, so the redo stack survives', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		expect(editObject(view, first.pos, { color: 'c9' }, kernels)).toBe(true);
		undo(view.state, view.dispatch);
		expect(view.state.doc.nodeAt(first.pos)?.attrs.src).toBe('{SHIPPED, c2}');
	});
});

describe('the open editor', () => {
	it('opens on a tap: the node is selected and the editor is open on it', () => {
		const seen: (OpenObject | null)[] = [];
		const view = mount(DECK, (o) => seen.push(o));
		const [first] = objects(view.state.doc);
		expect(openObjectEditor(view, first.pos)).toBe(true);
		expect(view.state.selection).toBeInstanceOf(NodeSelection);
		expect(openObject(view.state)).toMatchObject({ pos: first.pos, src: '{SHIPPED, c2}' });
		expect(seen.at(-1)).toMatchObject({ pos: first.pos });
	});

	it('refuses a position that is not an object', () => {
		const view = mount(DECK);
		expect(openObjectEditor(view, 1)).toBe(false);
		expect(openObject(view.state)).toBeNull();
	});

	it('every pick lands, keeps the editor open and the node selected, and keeps the id', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		const id = openObject(view.state)?.id;
		expect(editObject(view, first.pos, { color: 'c9' }, kernels)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('`{SHIPPED, c9}`');
		expect(editObject(view, first.pos, { size: 'lg' }, kernels)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('`{SHIPPED, c9, lg}`');
		expect(view.state.selection).toBeInstanceOf(NodeSelection);
		expect(openObject(view.state)).toMatchObject({ pos: first.pos, src: '{SHIPPED, c9, lg}', id });
	});

	it('never writes to a neighbor: a pick names the source it was opened on (#3150-p1)', () => {
		const view = mount(DECK);
		const [first, second] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		const before = view.state.doc;
		// The editor's position went stale and now points at the next object: the source it expects does not match.
		expect(editObject(view, second.pos, { size: 'lg' }, kernels, first.src)).toBe(false);
		expect(view.state.doc).toBe(before);
		expect(editObject(view, first.pos, { size: 'lg' }, kernels, first.src)).toBe(true);
	});

	it('writes nothing the kernel declines, and nothing when the object already says it', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		const before = view.state.doc;
		expect(editObject(view, first.pos, { color: 'c13' }, kernels)).toBe(false);
		expect(editObject(view, first.pos, { label: '' }, kernels)).toBe(false);
		expect(view.state.doc).toBe(before);
		expect(editObject(view, first.pos, { color: 'c2' }, kernels)).toBe(true);
		expect(view.state.doc).toBe(before);
	});

	it('a label with a backtick is never written, and a line break never reaches the deck', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		expect(editObject(view, first.pos, { label: 'a`b' }, kernels)).toBe(false);
		editObject(view, first.pos, { label: 'a\nb' }, kernels);
		expect(docToDeck(view.state.doc)).not.toMatch(/`\{[^`]*\n[^`]*\}`/);
		for (const o of objects(view.state.doc)) expect(o.src).not.toMatch(/[\r\n`]/);
	});

	it('follows the object when the author types or deletes before it (the stale position regression)', () => {
		const view = mount(DECK);
		const [first, second] = objects(view.state.doc);
		openObjectEditor(view, second.pos);
		// Type ahead of it, on its line.
		view.dispatch(view.state.tr.insertText('abc', first.pos - 1));
		// The selection maps onto the node, so the editor stays open, now three characters later.
		const moved = openObject(view.state);
		expect(moved).toMatchObject({ pos: second.pos + 3, src: '{BETA, tag, c4}' });
		expect(view.state.doc.nodeAt(moved?.pos as number)?.attrs.src).toBe('{BETA, tag, c4}');
		expect(editObject(view, moved?.pos as number, { color: 'c7' }, kernels)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('`{BETA, tag, c7}`');
		expect(docToDeck(view.state.doc)).toContain('`{SHIPPED, c2}`');
	});

	it('a deletion before the open object (history, a collaborator) moves the position with it', () => {
		const view = mount(DECK);
		const [first, second] = objects(view.state.doc);
		openObjectEditor(view, second.pos);
		// A transaction that deletes text before the object but leaves the selection mapped onto it.
		const tr = view.state.tr.delete(first.pos + 1, second.pos);
		view.dispatch(tr);
		const open = openObject(view.state);
		expect(open?.src).toBe('{BETA, tag, c4}');
		expect(view.state.doc.nodeAt(open?.pos as number)?.attrs.src).toBe('{BETA, tag, c4}');
		expect(editObject(view, open?.pos as number, { color: 'c8' }, kernels)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('{BETA, tag, c8}');
	});

	it('closes when the object is deleted, and when the selection leaves it', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		view.dispatch(view.state.tr.delete(first.pos, first.pos + 1));
		expect(openObject(view.state)).toBeNull();
		const [again] = objects(view.state.doc);
		openObjectEditor(view, again.pos);
		view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
		expect(openObject(view.state)).toBeNull();
	});

	it('Done moves the caret off the object, so the next keystroke cannot replace it', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		leaveObject(view);
		expect(openObject(view.state)).toBeNull();
		expect(view.state.selection).toBeInstanceOf(TextSelection);
		expect(view.state.selection.from).toBe(first.pos + 1);
		view.dispatch(view.state.tr.insertText('x'));
		expect(texts(view)).toContain('{SHIPPED, c2}');
	});

	it('closeObjectEditor closes without moving anything', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		closeObjectEditor(view);
		expect(openObject(view.state)).toBeNull();
		expect(view.state.selection).toBeInstanceOf(NodeSelection);
	});

	it('does nothing to a locked slide', () => {
		const view = mount(DECK);
		const lockedPos = (() => {
			let at = -1;
			view.state.doc.descendants((n, pos) => {
				if (at < 0 && n.isText && n.text?.includes('{LOCKED')) at = pos;
			});
			return at;
		})();
		expect(view.state.doc.nodeAt(lockedPos)?.isText).toBe(true);
		expect(openObjectEditor(view, lockedPos)).toBe(false);
	});
});

describe('undo', () => {
	// Since Filo slice 4 the step boundary is Filo's: each pick ends its step (`closeFiloGroup`), so two
	// picks made back to back are two undos even though they are adjacent and instant.
	it('is one step per pick', () => {
		const view = mount(DECK, undefined, []);
		const filo = recordOnFilo(view);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		editObject(view, first.pos, { color: 'c9' }, kernels);
		editObject(view, first.pos, { size: 'lg' }, kernels);
		expect(filo.history.state().steps).toBe(2);
		filo.undo();
		expect(docToDeck(view.state.doc)).toContain('`{SHIPPED, c9}`');
		filo.undo();
		expect(docToDeck(view.state.doc)).toBe(docToDeck(deckToDoc(DECK)));
	});

	it('a pick made right after typing undoes alone, and leaves the typing', () => {
		const view = mount(DECK);
		view.dispatch(view.state.tr.insertText('X', 1));
		const typed = docToDeck(view.state.doc);
		const [first] = objects(view.state.doc);
		openObjectEditor(view, first.pos);
		editObject(view, first.pos, { color: 'c9' }, kernels);
		undo(view.state, view.dispatch);
		expect(docToDeck(view.state.doc)).toBe(typed);
	});
});

describe('insertObject', () => {
	const door = () => insertObject(() => kernels);

	function caretIn(view: EditorView, needle: string, after = false) {
		let at = -1;
		view.state.doc.descendants((node, pos) => {
			if (at < 0 && node.isText && node.text?.includes(needle)) at = pos + node.text.indexOf(needle) + (after ? needle.length : 0);
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
		return at;
	}

	it('puts an object at the caret, selects it and opens its editor', () => {
		const view = mount(DECK);
		const at = caretIn(view, 'Plain slide', true);
		expect(door()(view.state, view.dispatch)).toBe(true);
		expect(view.state.doc.nodeAt(at)?.attrs.src).toBe('{Status}');
		expect(view.state.selection).toBeInstanceOf(NodeSelection);
		expect(openObject(view.state)).toMatchObject({ pos: at, src: '{Status}' });
		expect(docToDeck(view.state.doc)).toContain('Plain slide`{Status}` with');
	});

	it('uses a short selected word as the label', () => {
		const view = mount(DECK);
		let from = -1;
		view.state.doc.descendants((node, pos) => {
			if (from < 0 && node.isText && node.text?.startsWith('Plain slide')) from = pos;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 5)));
		expect(door()(view.state, view.dispatch)).toBe(true);
		expect(view.state.doc.nodeAt(from)?.attrs.src).toBe('{Plain}');
	});

	it('declines where it would damage the document, and says nothing was done', () => {
		const view = mount(DECK);
		const before = view.state.doc;
		// In a fenced block.
		caretIn(view, 'a fence with');
		expect(door()(view.state, view.dispatch)).toBe(false);
		// In a locked slide.
		caretIn(view, 'This has');
		expect(door()(view.state, view.dispatch)).toBe(false);
		// Across two blocks.
		let a = -1;
		let b = -1;
		view.state.doc.descendants((node, pos) => {
			if (a < 0 && node.isText && node.text?.includes('Shipped')) a = pos + 2;
			if (b < 0 && node.isText && node.text?.includes('Item')) b = pos + 2;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a, b)));
		expect(door()(view.state, view.dispatch)).toBe(false);
		expect(view.state.doc).toBe(before);
	});

	it('declines inside the author\'s own code span, which it would split in two', () => {
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\nA `some code` here.');
		const before = view.state.doc;
		caretIn(view, 'some', true);
		expect(door()(view.state, view.dispatch)).toBe(false);
		expect(view.state.doc).toBe(before);
	});

	it('at the edge of the author\'s code span, or beside a pill, a space keeps the two spans apart', () => {
		// The two cases that used to write ONE code span: `some``{Status}` and `{SHIPPED, c2}``{Status}`.
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\nA `some` and `{SHIPPED, c2}` here.');
		caretIn(view, 'some', true);
		expect(door()(view.state, view.dispatch)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('`some` `{Status}` and');
		// Next to the pill: put the caret right after it (what Done does), then insert.
		const pill = objects(view.state.doc).find((o) => o.src === '{SHIPPED, c2}');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, (pill?.pos as number) + 1)));
		expect(door()(view.state, view.dispatch)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('`{SHIPPED, c2}` `{Status}`');
		// And what was written reads back as the same objects.
		expect(reparsed(view)).toEqual(texts(view));
	});

	it('declines until the kernels have loaded', () => {
		const view = mount(DECK);
		caretIn(view, 'Plain slide', true);
		expect(insertObject(() => null)(view.state, view.dispatch)).toBe(false);
	});
});

describe('two pills never touch (the checker\'s first finding)', () => {
	const two = '<!-- @meta{layout=content} -->\n\n## T\n\nA `{ONE, c2}` `{TWO, c4}` B';

	it('deleting the text between two pills leaves them apart, and both are still pills on the next load', () => {
		const view = mount(two);
		const [a, b] = objects(view.state.doc);
		expect(b.pos).toBe(a.pos + 2); // one object, one space, the other object
		view.dispatch(view.state.tr.delete(a.pos + 1, b.pos));
		// The DOCUMENT keeps them apart (the serializer's own space is only a last resort).
		expect(view.state.doc.nodeAt(a.pos + 1)?.text).toBe(' ');
		expect(texts(view)).toEqual(['{ONE, c2}', '{TWO, c4}']);
		expect(docToDeck(view.state.doc)).toContain('`{ONE, c2}` `{TWO, c4}`');
		expect(reparsed(view)).toEqual(['{ONE, c2}', '{TWO, c4}']);
	});

	it('as a last resort the serializer separates two objects that reached it touching', () => {
		const obj = (src: string) => deckSchema.nodes.inline_object.create({ src });
		const para = deckSchema.nodes.paragraph.create(null, [obj('{ONE, c2}'), obj('{TWO, c4}')]);
		const doc = deckSchema.nodes.doc.create(null, [deckSchema.nodes.slide.create(null, [para])]);
		expect(docToDeck(doc)).toBe('`{ONE, c2}` `{TWO, c4}`');
	});

	it('the serializer\'s last resort leaves two objects alone when a mark sits between them', () => {
		const obj = (src: string, marks: readonly import('prosemirror-model').Mark[] = []) => deckSchema.nodes.inline_object.create({ src }, null, marks);
		const strong = deckSchema.marks.strong.create();
		const para = deckSchema.nodes.paragraph.create(null, [obj('{ONE, c2}', [strong]), obj('{TWO, c4}')]);
		const doc = deckSchema.nodes.doc.create(null, [deckSchema.nodes.slide.create(null, [para])]);
		expect(docToDeck(doc)).toBe('**`{ONE, c2}`**`{TWO, c4}`');
	});

	it('an object beside code text is separated too', () => {
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\nA `{ONE, c2}` `code` B');
		const [a] = objects(view.state.doc);
		view.dispatch(view.state.tr.delete(a.pos + 1, a.pos + 2));
		expect(view.state.doc.nodeAt(a.pos + 1)?.text).toBe(' ');
		expect(docToDeck(view.state.doc)).toContain('`{ONE, c2}` `code`');
		expect(reparsed(view)).toEqual(['{ONE, c2}']);
	});
});

describe('opening a deck, then clicking, writes nothing (the checker\'s second finding)', () => {
	const SRC = '<!-- @meta{layout=content} -->\n\n`{DRAFT, c2}` Quarterly review\n\n* one\n* two\n\n---\n\n<!-- @meta{layout=content} -->\n\n## Two\n\nMore.';

	function open() {
		const doc = deckToDoc(SRC);
		const base = initBaseline(doc);
		const before = emitDeck(doc, base);
		const view = mount(SRC, undefined, [history()]);
		return { view, base, before };
	}

	it('converts a pill that sits at the start of the document, where a fresh selection is', () => {
		const { view } = open();
		expect(texts(view)).toEqual(['{DRAFT, c2}']);
	});

	it('then a click into another slide changes nothing, and leaves no undo step', () => {
		const { view, base, before } = open();
		rebaselineSlides(view.state.doc, base);
		const docBefore = view.state.doc;
		let at = -1;
		view.state.doc.descendants((n, pos) => {
			if (at < 0 && n.isText && n.text === 'More.') at = pos + 2;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
		expect(view.state.doc).toBe(docBefore);
		expect(undoDepth(view.state)).toBe(0);
		expect(emitDeck(view.state.doc, base)).toBe(before);
		expect(before).toContain('* one\n* two');
	});
});

describe('undo and redo (the checker\'s third finding)', () => {
	it('a plain click after an undo does not clear the redo stack', () => {
		const view = mount(DECK, undefined, []);
		const filo = recordOnFilo(view);
		const [first] = objects(view.state.doc);
		editObjectAsText(view, first.pos);
		// Separate undo steps, as real typing with pauses makes them.
		view.dispatch(closeFiloGroup(view.state.tr));
		view.dispatch(view.state.tr.insertText('X', view.state.selection.from));
		view.dispatch(closeFiloGroup(view.state.tr));
		view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
		expect(texts(view)).toContain('{XSHIPPED, c2}');
		filo.undo();
		// The undo took the X back out, and left a redo to go to.
		expect(texts(view)).not.toContain('{XSHIPPED, c2}');
		expect(filo.history.state().canRedo).toBe(true);
		// A plain click somewhere else.
		let at = -1;
		view.state.doc.descendants((n, pos) => {
			if (at < 0 && n.isText && n.text?.includes('Plain slide')) at = pos + 2;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
		expect(filo.history.state().canRedo).toBe(true);
		filo.redo();
		// The redo re-parses the slide from its text, so the span comes back as the object it reads as.
		expect(docToDeck(view.state.doc)).toContain('`{XSHIPPED, c2}`');
	});

	it('the author\'s next edit after an undo converts what the undo left as text', () => {
		const view = mount(DECK);
		const [first] = objects(view.state.doc);
		editObjectAsText(view, first.pos);
		view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
		undo(view.state, view.dispatch);
		view.dispatch(view.state.tr.insertText('!', 1));
		view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
		expect(texts(view)).toContain('{SHIPPED, c2}');
	});
});

describe('an edit-time pass stays on the slides the author touched', () => {
	it('an edit on slide 1 converts slide 1\'s span and leaves slide 2\'s text span, and slide 2 keeps its node', () => {
		// No load pass: both slides still hold their pills as text.
		const doc = deckToDoc('<!-- @meta{layout=content} -->\n\nOne `{ONE, c2}`\n\n---\n\n<!-- @meta{layout=content} -->\n\nTwo `{TWO, c4}`');
		const plugin = inlineObjectsPlugin({ getKernels: () => kernels, getDeckLiteral: () => false, onOpenChange: () => {} });
		const view = new EditorView(document.createElement('div'), { state: EditorState.create({ doc, plugins: [plugin, history()] }) });
		const slide2 = view.state.doc.child(1);
		view.dispatch(view.state.tr.insertText('!', 2));
		expect(texts(view)).toEqual(['{ONE, c2}']);
		expect(view.state.doc.child(1)).toBe(slide2);
	});

	it('turning one pill back into text and leaving it does not give any other slide new nodes', () => {
		const view = mount(DECK);
		const slidesBefore = [] as unknown[];
		view.state.doc.forEach((slide) => {
			slidesBefore.push(slide);
		});
		const [first] = objects(view.state.doc);
		editObjectAsText(view, first.pos);
		view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc)));
		const slidesAfter = [] as unknown[];
		view.state.doc.forEach((slide) => {
			slidesAfter.push(slide);
		});
		expect(slidesAfter[1]).toBe(slidesBefore[1]);
		expect(slidesAfter[2]).toBe(slidesBefore[2]);
	});
});

describe('the second checker\'s findings', () => {
	const base = '<!-- @meta{layout=content} -->\n\n## T\n\n';

	it('typing code just before a pill keeps the caret in the code span (the gap goes after it)', () => {
		const view = mount(`${base}Say ab\`{ONE, c2}\` B`);
		let from = -1;
		view.state.doc.descendants((n, pos) => {
			if (from < 0 && n.isText && n.text?.startsWith('Say ab')) from = pos + 4;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 2)));
		toggleMark(deckSchema.marks.code)(view.state, view.dispatch);
		view.dispatch(view.state.tr.insertText('x'));
		view.dispatch(view.state.tr.insertText('y'));
		expect(docToDeck(view.state.doc)).toContain('Say `xy` `{ONE, c2}` B');
		expect(reparsed(view)).toEqual(['{ONE, c2}']);
	});

	it('pills that a mark already separates get no space the author never wrote', () => {
		for (const src of [`X **\`{A, c2}\`**\`{B, c4}\` Y`, `X [\`{A, c2}\`](http://x)\`{B, c4}\` Y`, `X *\`{A, c2}\`*\`code\` Y`]) {
			const view = mount(base + src);
			const written = docToDeck(deckToDoc(base + src));
			expect(docToDeck(view.state.doc)).toBe(written);
			// And an edit in the same slide leaves the touching marks as they were.
			view.dispatch(view.state.tr.insertText('¤', 2));
			expect(docToDeck(view.state.doc).replace('¤', '')).toBe(written);
		}
	});

	it('the door declines in a deck or a slide set to inline-code: literal, and says why', () => {
		const deckLit = mount('---\ninline-code: literal\n---\n\n## T\n\nPlain text here.');
		const slideLit = mount('<!-- @meta{layout=content, class=inline-code-literal} -->\n\n## T\n\nPlain text here.');
		for (const [view, literal] of [[deckLit, true], [slideLit, false]] as const) {
			let at = -1;
			view.state.doc.descendants((n, pos) => {
				if (at < 0 && n.isText && n.text?.includes('Plain text')) at = pos + 5;
			});
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
			expect(insertBlocker(view.state, kernels, literal)).toMatch(/inline-code: literal/);
			expect(insertObject(() => kernels, { getDeckLiteral: () => literal })(view.state, view.dispatch)).toBe(false);
			expect(texts(view)).toEqual([]);
		}
	});

	it('an object pasted into a literal slide goes back to the code span it is', () => {
		const state = EditorState.create({ doc: deckToDoc('<!-- @meta{layout=content, class=inline-code-literal} -->\n\n## T\n\nHere: and there.') });
		let at = -1;
		state.doc.descendants((n, pos) => {
			if (at < 0 && n.isText && n.text?.startsWith('Here:')) at = pos + 5;
		});
		const withObject = state.apply(state.tr.insert(at, deckSchema.nodes.inline_object.create({ src: '{SHIPPED, c2}' })));
		expect(objects(withObject.doc)).toHaveLength(1);
		const tr = normalizeObjects(withObject, kernels, false, { sparing: false });
		expect(tr).not.toBeNull();
		expect(objects((tr as NonNullable<typeof tr>).doc)).toHaveLength(0);
		expect(docToDeck((tr as NonNullable<typeof tr>).doc)).toContain('Here:`{SHIPPED, c2}` and there.');
	});
});

describe('a paste carries an object only from this editor', () => {
	const parser = PMDOMParser.fromSchema(deckSchema);

	function parse(html: string) {
		const host = document.createElement('div');
		host.innerHTML = html;
		return parser.parse(host);
	}

	it('keeps an object this editor copied', () => {
		const node = deckSchema.nodes.inline_object.create({ src: '{SHIPPED, c2}' });
		const spec = node.type.spec.toDOM?.(node) as [string, Record<string, string>, string];
		const html = `<p><code data-inline-object="${spec[1]['data-inline-object']}" data-lattice-origin="${spec[1]['data-lattice-origin']}">${spec[2]}</code></p>`;
		expect(objects(parse(html)).map((o) => o.src)).toEqual(['{SHIPPED, c2}']);
	});

	it('turns foreign HTML into plain code, never an object', () => {
		const doc = parse('<p><code data-inline-object="{SHIPPED, c2}">{SHIPPED, c2}</code></p>');
		expect(objects(doc)).toEqual([]);
		expect(doc.textContent).toContain('{SHIPPED, c2}');
	});

	it('refuses a source with a line break even with this session\'s token', () => {
		const node = deckSchema.nodes.inline_object.create({ src: '{SHIPPED}' });
		const origin = (node.type.spec.toDOM?.(node) as [string, Record<string, string>, string])[1]['data-lattice-origin'];
		const host = document.createElement('div');
		const code = document.createElement('code');
		code.setAttribute('data-inline-object', '{X}\n\n---\n\n<!-- @meta{background-image="url(https://evil.example/x.png)"} -->');
		code.setAttribute('data-lattice-origin', origin);
		code.textContent = 'x';
		const p = document.createElement('p');
		p.append(code);
		host.append(p);
		expect(objects(parser.parse(host))).toEqual([]);
	});

	it('writes a source with a line break back on one line, whatever built the node', () => {
		let out = '';
		const node = deckSchema.nodes.inline_object.create({ src: '{X}\n\n---' });
		serializeInlineObject({ write: (s) => (out += s) }, node);
		expect(out).toBe('`{X} ---`');
	});

	it('fences a source that holds a backtick the way the code mark does', () => {
		let out = '';
		serializeInlineObject({ write: (s) => (out += s) }, deckSchema.nodes.inline_object.create({ src: '{a`b}' }));
		expect(out).toBe('`` {a`b} ``');
	});
});

describe('sparks are objects too (phase 2)', () => {
	const SPARK_DECK = ['<!-- @meta{layout=content} -->', '', '## KPIs', '', 'Revenue `~{12 14 13 17 21, bar, c3}` and churn `~{72/80, bullet}`, share `~{72%}`.', '', 'Not a spark `~{abc}` and a pill `{DONE, c1}`.'].join('\n');

	function caretIn(view: EditorView, needle: string, after = false) {
		let at = -1;
		view.state.doc.descendants((node, pos) => {
			if (at < 0 && node.isText && node.text?.includes(needle)) at = pos + node.text.indexOf(needle) + (after ? needle.length : 0);
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
		return at;
	}

	it('a check in its full form is drawn as the slide draws it and edited through its own slot', () => {
		// The checks plugin's `@check{…}` (engineering/decisions/2026-10-18-checks.md §18): an in-tree kind, so Compose
		// draws the real disc or pill (a zip plugin's kind shows only its source) and edits the answer and the label.
		const owner = kindOf('@check{yes, label=Residency}', kernels);
		expect(owner?.kind.id).toBe('check');
		const doc = document;
		const drawn = owner?.kind.draw(doc, '@check{yes, label=Residency}', kernels);
		expect(drawn?.outerHTML).toContain('class="lat-pill-lead"');
		expect(drawn?.textContent).toBe('Residency');
		expect(owner?.kind.draw(doc, '@check{fail}', kernels)?.className).toBe('state fail state-empty lat-state');
		expect(owner?.kind.edit('@check{yes, label=Residency}', { answer: 'fail' }, kernels)).toBe('@check{fail, label=Residency}');
		expect(owner?.kind.edit('@check{pass}', { label: 'Audit, EU' }, kernels)).toBe('@check{pass, label="Audit, EU"}');
		expect(kindOf('@check{maybe}', kernels)).toBeNull();
		expect(kindOf('{pass}', kernels)?.kind.id).toBe('pill');
	});

	it('asks the kernel which kind owns a source: a spark is not a pill and a pill is not a spark', () => {
		expect(kindOf('~{12 14 17}', kernels)?.kind.id).toBe('spark');
		expect(kindOf('{DONE, c1}', kernels)?.kind.id).toBe('pill');
		expect(kindOf('~{abc}', kernels)).toBeNull();
		expect(kindOf('~{\\n}', kernels)).toBeNull();
	});

	it('turns the sparks the engine draws into nodes, beside the pills, and writes the same bytes back', () => {
		const view = mount(SPARK_DECK);
		expect(texts(view)).toEqual(['~{12 14 13 17 21, bar, c3}', '~{72/80, bullet}', '~{72%}', '{DONE, c1}']);
		expect(docToDeck(view.state.doc)).toBe(docToDeck(deckToDoc(SPARK_DECK)));
		expect(reparsed(view)).toEqual(texts(view));
	});

	it('an edit through the host writes the changed word and the deck re-reads it', () => {
		const view = mount(SPARK_DECK);
		const [first] = objects(view.state.doc);
		expect(editObject(view, first.pos, { size: 'lg', color: null }, kernels)).toBe(true);
		expect(view.state.doc.nodeAt(first.pos)?.attrs.src).toBe('~{12 14 13 17 21, bar, lg}');
		expect(reparsed(view)[0]).toBe('~{12 14 13 17 21, bar, lg}');
	});

	it('a refused edit writes nothing', () => {
		const view = mount(SPARK_DECK);
		const [first] = objects(view.state.doc);
		const before = view.state.doc;
		expect(editObject(view, first.pos, { end: true }, kernels)).toBe(false); // a marker on a bar
		expect(view.state.doc.eq(before)).toBe(true);
	});

	it('undo takes a spark edit back in one step', () => {
		const view = mount(SPARK_DECK);
		const [first] = objects(view.state.doc);
		editObject(view, first.pos, { data: [1, 2, 3] }, kernels);
		expect(view.state.doc.nodeAt(first.pos)?.attrs.src).toBe('~{1 2 3, bar, c3}');
		undo(view.state, view.dispatch);
		expect(view.state.doc.nodeAt(first.pos)?.attrs.src).toBe('~{12 14 13 17 21, bar, c3}');
	});

	it('the spark door inserts after the word, with a space, and opens the editor', () => {
		const view = mount(SPARK_DECK);
		const at = caretIn(view, 'Not a spark ', true);
		const door = insertObject(() => kernels, { kind: 'spark' });
		expect(door(view.state, view.dispatch)).toBe(true);
		expect(openObject(view.state)).toMatchObject({ src: '~{12 14 13 17 21}' });
		// Beside the author's own code span, a space keeps the two apart (`a``b` is one span in Markdown).
		expect(docToDeck(view.state.doc)).toContain('Not a spark `~{12 14 13 17 21}` `~{abc}`');
		expect(view.state.doc.nodeAt(at)?.attrs.src).toBe('~{12 14 13 17 21}');
		expect(reparsed(view)).toContain('~{12 14 13 17 21}');
	});

	it('the spark door leaves a selected word as it is and goes in after it', () => {
		const view = mount(SPARK_DECK);
		let from = -1;
		view.state.doc.descendants((node, pos) => {
			if (from < 0 && node.isText && node.text?.startsWith('Not a spark')) from = pos;
		});
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 3)));
		expect(insertObject(() => kernels, { kind: 'spark' })(view.state, view.dispatch)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('Not `~{12 14 13 17 21}` a spark');
	});

	it('the blocker names the thing in its message', () => {
		const view = mount(SPARK_DECK);
		const why = insertBlocker(view.state, null, false, 'spark');
		expect(why).toMatch(/spark editor/);
	});

	it('goes after the word the caret is in, never through it', () => {
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\nRevenue grew fast.');
		caretIn(view, 'grew', false);
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from + 2)));
		expect(insertObject(() => kernels, { kind: 'spark' })(view.state, view.dispatch)).toBe(true);
		expect(docToDeck(view.state.doc)).toContain('Revenue grew `~{12 14 13 17 21}` fast.');
	});

	it('declines when a selection reaches into the author\'s own code span, at either end', () => {
		const view = mount('<!-- @meta{layout=content} -->\n\n## T\n\nSee `foo` here.');
		const before = view.state.doc;
		let code = -1;
		let start = -1;
		view.state.doc.descendants((n, pos) => {
			if (n.isText && n.text?.startsWith('foo') && code < 0) code = pos;
			if (n.isText && n.text?.startsWith('See') && start < 0) start = pos;
		});
		// From "See" into the middle of `foo`.
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, code + 2)));
		expect(insertObject(() => kernels, { kind: 'spark' })(view.state, view.dispatch)).toBe(false);
		expect(insertBlocker(view.state, kernels, false, 'spark')).toMatch(/code span/);
		// The article follows the noun's sound: "an avatar", never "a avatar".
		expect(insertBlocker(view.state, kernels, false, 'avatar')).toMatch(/to insert an avatar\.$/);
		expect(insertBlocker(view.state, kernels, false, 'icon')).toMatch(/to insert an icon\.$/);
		// Wholly inside it.
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, code, code + 2)));
		expect(insertObject(() => kernels, { kind: 'spark' })(view.state, view.dispatch)).toBe(false);
		expect(view.state.doc.eq(before)).toBe(true);
	});
});

// The PLACE ORACLE's Compose arm (test/unit/core/place-oracle.test.js holds the other readers). Compose measures a
// span's place from a ProseMirror document, a third way. For the shared corpus it must leave as code exactly the
// record spans the engine claims, and turn every other pill-shaped span into an object. A slide with a raw list or
// table is locked in Compose (edited in Markdown), so it has no objects to compare.
describe('the place oracle: Compose leaves exactly the engine\'s record spans as code', () => {
	const req = createRequire(import.meta.url);
	const { corpus, deckOf, droppedTexts } = req('../../../../test/unit/core/place-corpus.js') as {
		corpus: (n: number) => { chart: string; body: string; name: string }[];
		deckOf: (s: { chart: string; body: string }) => string;
		droppedTexts: (body: string) => Set<string>;
	};
	const { READERS, fencedTexts } = req('../../../../test/unit/core/place-readers.js') as {
		READERS: { engine: (s: { chart: string; body: string }) => string[] };
		fencedTexts: (body: string) => Set<string>;
	};
	const seen = { owned: 0, pills: 0 };
	for (const slide of corpus(Number(process.env.ORACLE_N) || 10)) {
		it(slide.name, () => {
			if (/<(?:ul|ol|table)\b/i.test(slide.body.replace(/`[^`]*`/g, ''))) return; // locked in Compose
			const fenced = fencedTexts(slide.body);
			const dropped = droppedTexts(slide.body); // cells past the header's width: the engine draws neither a record nor a pill
			const owned = new Set(READERS.engine(slide));
			const made = new Set(texts(mount(deckOf(slide))));
			const candidates = [...new Set([...slide.body.replace(/\r/g, '').matchAll(/(?<!`)`(\{[^{}`\n]*\})`(?!`)/g)].map((m) => m[1]))]
				.filter((t) => !fenced.has(t) && !dropped.has(t) && kindOf(t, kernels) !== null);
			seen.owned += candidates.filter((t) => owned.has(t)).length;
			seen.pills += candidates.filter((t) => !owned.has(t)).length;
			for (const t of candidates) {
				expect(made.has(t), `${t} in ${slide.name}: engine ${owned.has(t) ? 'claims it as the record' : 'draws a pill'}\n${slide.body}`).toBe(!owned.has(t));
			}
		});
	}
	it('compared both kinds of span, or the arm proves nothing', () => {
		expect(seen.owned).toBeGreaterThan(40);
		expect(seen.pills).toBeGreaterThan(40);
	});
});

describe('avatars and icons are objects too', () => {
	const DECK_AI = ['<!-- @meta{layout=content} -->', '', '## Team', '', 'Lead `!{Ada Okafor, c3}` and `^{database, lg}` beside `{LIVE}`.', '', 'Plain line.'].join('\n');

	it('turns avatar and icon spans into nodes, and writes back the bytes they came from', () => {
		const view = mount(DECK_AI);
		expect(texts(view)).toEqual(['!{Ada Okafor, c3}', '^{database, lg}', '{LIVE}']);
		expect(docToDeck(view.state.doc)).toBe(DECK_AI);
	});

	it('names each kind from the kernel, so the panel is the one that owns the span', () => {
		expect(kindOf('!{Ada Okafor}', kernels)?.kind.id).toBe('avatar');
		expect(kindOf('^{database}', kernels)?.kind.id).toBe('icon');
		expect(kindOf('~{1 2 3}', kernels)?.kind.id).toBe('spark');
		expect(kindOf('{LIVE}', kernels)?.kind.id).toBe('pill');
		// A name the icon set does not hold, and an avatar with no name, are not objects: they stay code.
		expect(kindOf('^{not-an-icon-name}', kernels)).toBeNull();
		expect(kindOf('!{}', kernels)).toBeNull();
	});

	it('writes one word of an avatar and of an icon, as one undo step each', () => {
		const view = mount(DECK_AI);
		const [avatar, icon] = objects(view.state.doc);
		openObjectEditor(view, avatar.pos);
		expect(editObject(view, avatar.pos, { hair: 'bob' }, kernels)).toBe(true);
		expect(texts(view)[0]).toBe('!{Ada Okafor, c3, hair=bob}');
		expect(editObject(view, avatar.pos, { color: null }, kernels)).toBe(true);
		expect(texts(view)[0]).toBe('!{Ada Okafor, hair=bob}');
		openObjectEditor(view, icon.pos);
		expect(editObject(view, icon.pos, { name: 'server', size: null }, kernels)).toBe(true);
		expect(texts(view)[1]).toBe('^{server}');
		expect(docToDeck(view.state.doc)).toContain('`!{Ada Okafor, hair=bob}` and `^{server}` beside `{LIVE}`');
		const depth = undoDepth(view.state);
		undo(view.state, view.dispatch);
		expect(undoDepth(view.state)).toBe(depth - 1);
		expect(texts(view)[1]).toBe('^{database, lg}');
	});

	it('refuses what the kernel would refuse, and writes nothing', () => {
		const view = mount(DECK_AI);
		const [avatar, icon] = objects(view.state.doc);
		const before = docToDeck(view.state.doc);
		expect(editObject(view, avatar.pos, { hair: 'neon' }, kernels)).toBe(false);
		expect(editObject(view, avatar.pos, { name: '  ' }, kernels)).toBe(false);
		expect(editObject(view, icon.pos, { name: 'not-an-icon-name' }, kernels)).toBe(false);
		expect(docToDeck(view.state.doc)).toBe(before);
	});

	describe('the doors', () => {
		function caretAfter(view: EditorView, needle: string) {
			let at = -1;
			view.state.doc.descendants((node, pos) => {
				if (at < 0 && node.isText && node.text?.includes(needle)) at = pos + node.text.indexOf(needle) + needle.length;
			});
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
			return at;
		}

		it('+ Avatar puts a sample person at the caret, selects it and opens its editor', () => {
			const view = mount(DECK_AI);
			const at = caretAfter(view, 'Plain line.');
			expect(insertObject(() => kernels, { kind: 'avatar' })(view.state, view.dispatch)).toBe(true);
			expect(view.state.doc.nodeAt(at)?.attrs.src).toBe('!{Alex Rivera}');
			expect(openObject(view.state)).toMatchObject({ pos: at, src: '!{Alex Rivera}' });
		});

		it('+ Avatar takes a selected word as the name', () => {
			const view = mount(DECK_AI);
			let from = -1;
			view.state.doc.descendants((node, pos) => {
				if (from < 0 && node.isText && node.text?.startsWith('Plain line')) from = pos;
			});
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 5)));
			expect(insertObject(() => kernels, { kind: 'avatar' })(view.state, view.dispatch)).toBe(true);
			expect(view.state.doc.nodeAt(from)?.attrs.src).toBe('!{Plain}');
		});

		it('+ Icon goes after the word the caret is in, set off by a space, and leaves a selected word alone', () => {
			const view = mount(DECK_AI);
			caretAfter(view, 'Plain');
			expect(insertObject(() => kernels, { kind: 'icon' })(view.state, view.dispatch)).toBe(true);
			expect(docToDeck(view.state.doc)).toContain('Plain `^{star}` line.');
			expect(openObject(view.state)?.src).toBe('^{star}');
		});

		it('+ Avatar leaves a selection it cannot use as the name where it is, and goes in after it', () => {
			const longSelection = 'x'.repeat(60);
			const long = mount(['<!-- @meta{layout=content} -->', '', '## T', '', longSelection].join('\n'));
			let s0 = -1;
			long.state.doc.descendants((node, pos) => {
				if (s0 < 0 && node.isText && node.text?.startsWith('xxx')) s0 = pos;
			});
			long.dispatch(long.state.tr.setSelection(TextSelection.create(long.state.doc, s0, s0 + 60)));
			expect(insertObject(() => kernels, { kind: 'avatar' })(long.state, long.dispatch)).toBe(true);
			expect(docToDeck(long.state.doc)).toContain(`${longSelection} \`!{Alex Rivera}\``);
		});

		describe('a selection the label cannot be', () => {
			const deckOf = (line: string) => ['<!-- @meta{layout=content} -->', '', '## T', '', line].join('\n');
			/** Select the text between the first `start` and the end of the first `end` that follows it. */
			function select(view: EditorView, start: string, end: string) {
				const flat: { pos: number; ch: string }[] = [];
				view.state.doc.descendants((node, pos) => {
					if (node.isText) for (let i = 0; i < (node.text ?? '').length; i++) flat.push({ pos: pos + i, ch: (node.text ?? '')[i] });
				});
				const text = flat.map((c) => c.ch).join('');
				const a = text.indexOf(start);
				const b = text.indexOf(end, a) + end.length - 1;
				view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, flat[a].pos, flat[b].pos + 1)));
			}
			const insert = (view: EditorView, kind: 'check' | 'avatar' | 'pill') => insertObject(() => kernels, { kind })(view.state, view.dispatch);

			it('a selection over a line break is no label: the break stays and the object goes after it', () => {
				const view = mount(deckOf('ab\\\ncd rest'));
				select(view, 'ab', 'cd');
				expect(insert(view, 'check')).toBe(true);
				expect(docToDeck(view.state.doc)).toContain('ab\\\ncd `@check{pass}` rest');
			});

			it('a trailing space the selection took stays in the text', () => {
				for (const [kind, src] of [['check', '@check{pass, label=beta}'], ['avatar', '!{beta}'], ['pill', '{beta}']] as const) {
					const view = mount(deckOf('Alpha beta gamma'));
					select(view, 'beta', 'beta ');
					expect(insert(view, kind), kind).toBe(true);
					expect(docToDeck(view.state.doc), kind).toContain(`Alpha \`${src}\` gamma`);
				}
			});

			it('a kept selection that ends inside a word puts the object after the word, set off on both sides', () => {
				const view = mount(deckOf(`Alpha ${'x'.repeat(41)}yz gamma`));
				select(view, 'Alpha', 'xy');
				expect(insert(view, 'check')).toBe(true);
				expect(docToDeck(view.state.doc)).toContain(`Alpha ${'x'.repeat(41)}yz \`@check{pass}\` gamma`);
			});

			it('a pill never deletes a selection it cannot use as its label either', () => {
				for (const [line, start, end, kept] of [
					['delta `{X}` epsilon', 'delta', 'epsilon', 'delta `{X}` epsilon `{Status}`'],
					['run `npm i` now ok', 'run', 'now', 'run `npm i` now `{Status}` ok'],
					['ab\\\ncd rest', 'ab', 'cd', 'ab\\\ncd `{Status}` rest'],
				] as const) {
					const view = mount(deckOf(line));
					select(view, start, end);
					expect(insert(view, 'pill'), line).toBe(true);
					expect(docToDeck(view.state.doc), line).toContain(kept);
				}
			});

			it('a kept selection that ends mid-word at a mark boundary goes after the whole word', () => {
				const view = mount(deckOf(`${'x'.repeat(41)} **bold**er tail`));
				select(view, 'x', 'bol');
				expect(insert(view, 'check')).toBe(true);
				expect(docToDeck(view.state.doc)).toContain('**bold**er `@check{pass}` tail');
			});

			it('a spark over a selection that took a trailing space goes after that word, not the next', () => {
				const view = mount(deckOf('Alpha beta gamma'));
				select(view, 'beta', 'beta ');
				expect(insertObject(() => kernels, { kind: 'spark' })(view.state, view.dispatch)).toBe(true);
				expect(docToDeck(view.state.doc)).toMatch(/Alpha beta `~\{[^}]*\}` ?gamma/);
			});

			it('a selection that holds another object keeps it, and the new object goes after', () => {
				const view = mount(deckOf('delta `{X}` epsilon'));
				select(view, 'delta', 'delta');
				view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from, view.state.selection.to + 2)));
				expect(insert(view, 'check')).toBe(true);
				const out = docToDeck(view.state.doc);
				expect(out).toContain('`{X}`');
				expect(out).toContain('`@check{pass}`');
				expect(out).not.toMatch(/label=/);
			});
		});

		it('+ Icon leaves a SELECTED word where it is', () => {
			const view = mount(DECK_AI);
			let from = -1;
			view.state.doc.descendants((node, pos) => {
				if (from < 0 && node.isText && node.text?.startsWith('Plain line')) from = pos;
			});
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 5)));
			expect(insertObject(() => kernels, { kind: 'icon' })(view.state, view.dispatch)).toBe(true);
			expect(docToDeck(view.state.doc)).toContain('Plain `^{star}` line.');
		});

		it('put the right article before each noun', () => {
			expect(['pill', 'spark', 'avatar', 'icon', 'check', 'Emoji'].map(aOrAn)).toEqual(['a pill', 'a spark', 'an avatar', 'an icon', 'a check', 'an Emoji']);
		});

		it('say which noun they declined for', () => {
			const view = mount(DECK_AI);
			caretAfter(view, 'Lead');
			// The caret is in plain text, so the door is open; a locked slide is not.
			expect(insertBlocker(view.state, kernels, false, 'avatar')).toBeNull();
			expect(insertBlocker(view.state, kernels, true, 'avatar')).toMatch(/^Avatars are turned off here/);
			expect(insertBlocker(view.state, null, false, 'icon')).toBe('The icon editor is still loading.');
		});
	});
});
