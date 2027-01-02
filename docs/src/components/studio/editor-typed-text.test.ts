// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { history, undo } from '@codemirror/commands';
import { EditorView, keymap } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { readTypedText } from './editor-typed-text';
import { typedTextFirst } from './editor-typed-text-first';
import { SlideDoc } from './live/slide-doc';
import { sessionEditor } from './live/slide-editor';

// What docs/e2e/typed-text-arriving.spec.ts and filo-live.spec.ts do in real browsers, one part at a time. jsdom is neither iOS
// nor Android, so each test puts the read off the way CodeMirror does there.
type Observer = { flushSoon(): void; delayAndroidKey(key: string, keyCode: number): void };
let view: EditorView;
const observer = () => (view as unknown as { observer: Observer }).observer;
const text = () => view.state.doc.toString();
const theirs = () => view.dispatch({ changes: { from: 0, insert: 'theirs ' } });

/** The same text in a live session's editor. */
function inSession() {
	view.destroy();
	const slides = new SlideDoc(new Y.Doc());
	slides.seed('one にほん');
	view = new EditorView({ doc: slides.toString(), extensions: [typedTextFirst, sessionEditor(slides, new Awareness(slides.doc))], parent: document.body });
	view.focus();
	return slides;
}

/** Undo or Redo, as a phone asks for it. */
const ask = (inputType: string) => view.contentDOM.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));

/** The browser turns the last three letters into `to`, and CodeMirror puts the read off. */
async function typeAndWait(to: string, was = 'one にほん') {
	const node = view.contentDOM.lastElementChild?.firstChild as Text;
	observer().flushSoon();
	node.data = node.data.slice(0, -3) + to;
	document.getSelection()?.collapse(node, node.data.length);
	await Promise.resolve();
	expect(text()).toBe(was);
}

beforeEach(() => {
	view = new EditorView({ doc: 'one にほん', extensions: [typedTextFirst, history(), keymap.of([{ key: 'Enter', run: (v) => (v.dispatch(v.state.replaceSelection('\n')), true) }])], parent: document.body });
	view.focus();
	view.dispatch({ selection: { anchor: view.state.doc.length } });
});
afterEach(() => view.destroy());

describe('readTypedText', () => {
	it('takes the waiting text in before another change, which alone drops it', async () => {
		await typeAndWait('日本');
		readTypedText();
		theirs();
		expect(text()).toBe('theirs one 日本');
		expect(view.contentDOM.textContent).toBe('theirs one 日本');
	});

	it('keeps the caret after the typed text, and makes the typing a step Undo takes back', async () => {
		await typeAndWait('日本');
		readTypedText();
		expect(view.state.selection.main.head).toBe('one 日本'.length);
		undo(view);
		expect(text()).toBe('one にほん');
	});

	it('keeps text that reached an editor just after its focus, with the caret at the very start', async () => {
		view.dispatch({ selection: { anchor: 0 } });
		(view as unknown as { inputState: { lastFocusTime: number } }).inputState.lastFocusTime = Date.now();
		await typeAndWait('日本');
		readTypedText();
		expect(text()).toBe('one 日本');
	});

	it('runs the Enter that Android holds', () => {
		observer().delayAndroidKey('Enter', 13);
		readTypedText();
		theirs();
		expect(text()).toBe('theirs one にほん\n');
	});

	it("in a live session, the phone's own Undo takes back the word that waits, and Redo brings it back", async () => {
		const slides = inSession();
		slides.history.captureTimeout = 0;
		view.dispatch({ changes: { from: 3, insert: '!' }, selection: { anchor: view.state.doc.length + 1 } });
		await typeAndWait('日本', 'one! にほん');
		ask('historyUndo');
		expect(text()).toBe('one! にほん');
		ask('historyRedo');
		expect(text()).toBe('one! 日本');
		expect(slides.toString()).toBe('one! 日本');
	});

	it("in a live session, the phone's own Redo keeps a word typed after an Undo", async () => {
		const slides = inSession();
		view.dispatch({ changes: { from: 0, insert: 'E ' }, selection: { anchor: view.state.doc.length + 2 } });
		slides.history.undo();
		await typeAndWait('日本');
		ask('historyRedo');
		expect(text()).toBe('one 日本');
		expect(slides.toString()).toBe('one 日本');
	});

	it('does nothing where nothing waits, and forgets an editor that is gone', () => {
		const before = view.state;
		readTypedText();
		expect(view.state).toBe(before);
		observer().flushSoon();
		view.destroy();
		expect(readTypedText).not.toThrow();
	});
});

// EVERY WAY TEXT GETS INTO AN EDITOR, by list. A new one fails here until it takes the typing first and is added.
describe('every way in takes the typed text first', () => {
	const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');

	it('the Studio: each writer of the deck text (tools/check-ownership.js keeps them all in this block)', () => {
		const shell = read('StudioShell.tsx');
		const block = shell.slice(shell.indexOf('filo:commit-path begin'), shell.indexOf('filo:commit-path end'));
		const writers: string[] = [];
		let name = '';
		for (const line of block.split('\n')) {
			name = line.match(/^\tconst (\w+)[^=]*= React\.useCallback/)?.[1] ?? name;
			if (!/^\s*(?:\/\/|\*|\/\*)/.test(line) && /\bsetSourceRaw\(/.test(line)) writers.push(name);
		}
		// The assistant, another tab, a settings row, a lint fix, a restore and Undo all come through `landSource`, which
		// remembers the text until the editor shows it. The others hand on what the editor itself said.
		expect(writers).toEqual(['catchUpEditor', 'landSource', 'setSourceFromEditor', 'setSourceFromEditor']);
		expect(block).toMatch(/const landSource = [\s\S]*?unshownRef\.current = [\s\S]*?setSourceRaw\(text\)/);
	});

	it('a live session: each change to the shared text reads the typing just before', () => {
		const lines = read('live/live-controller.ts').split('\n');
		const at = (re: RegExp) => lines.flatMap((l, i) => (re.test(l) ? [i] : []));
		const writes = lines.flatMap((l) => l.match(/Y\.applyUpdate\(doc, (?:\w|\.)+|\bslides\.(?:open|seed|write|type|insert|delete)\(\w+|\bhistory\.(?:undo|redo)\(/g) ?? []);
		expect(writes).toEqual([
			// The session's start, before an editor is there.
			'slides.open(d',
			// A co-editor's change.
			'Y.applyUpdate(doc, u',
			// The Studio's own, in `push`, which only `write` calls.
			'slides.write(text',
			'history.undo(',
			'history.redo(',
		]);
		expect(lines[at(/applyRemote: \(u/)[0] + 1].trim()).toBe('readTypedText();');
		expect(lines[at(/private write\(on: string/)[0] + 1].trim()).toBe('readTypedText();');
		expect(at(/this\.push\(r, /)).toHaveLength(1);
		const session = lines[at(/undo: \(\) => /)[0]];
		expect(session).toContain('undo: () => (readTypedText(), !!r.slides.history.undo())');
		expect(session).toContain('redo: () => (readTypedText(), !!r.slides.history.redo())');
	});

	it('each CodeMirror editor is one that `readTypedText` reads', () => {
		const src = join(__dirname, '../..');
		const made = readdirSync(src, { recursive: true, encoding: 'utf8' })
			.filter((f) => /\.(?:ts|tsx|js|mjs)$/.test(f) && !/\.test\./.test(f))
			.map((f) => ({ f: f.replaceAll('\\', '/'), text: readFileSync(join(src, f), 'utf8') }))
			.filter(({ text }) => /from '@codemirror\/view'/.test(text) && /new EditorView\(/.test(text));
		expect(made.map(({ f }) => f).sort()).toEqual(['components/studio/CodeField.tsx', 'components/studio/Editor.tsx', 'playground/editor.js']);
		// The Playground has one tab, no session and no assistant: text comes in only when its one author presses something.
		for (const { f, text } of made) expect(text.includes('typedTextFirst'), f).toBe(f !== 'playground/editor.js');
	});
});
