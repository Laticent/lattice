import type { EditorView } from '@codemirror/view';

// TYPED TEXT BEFORE ANY OTHER. CodeMirror does not always read what a person typed at once. On iOS it leaves a step that makes
// a composed word shorter (にほん to 日本), and a new paragraph, for the next frame; on Android it holds Enter and Backspace for a
// frame. When a change from anywhere else reaches the editor in that frame, CodeMirror drops what was waiting: with a
// co-editor typing, 27 of 40 words composed on iOS lost their last step (docs/e2e/typed-text-arriving.spec.ts).
//
// So whoever brings in text from outside calls `readTypedText` first, and the waiting text goes in as the person's own
// change, with its own caret and undo step. It must come BEFORE the outside text is taken in, never from inside the
// change: a live session's shared text and its editor have to agree on positions when the typing goes in. The callers are
// the live session (a co-editor's change, a write of the Studio's own, Undo and Redo), the deck editor's `value` sync (the
// assistant, another tab, a settings row) and every press outside the typing (StudioShell.tsx `catchUpEditor`).
//
// TYPES ONLY FROM CODEMIRROR HERE: the shell imports this file at start-up, and CodeMirror is 76 KB that loads with the editor.

/** The parts of CodeMirror (6.44) that hold typed text back. Not in its types. */
type Inside = {
	updateState: number;
	inputState: { lastKeyCode: number; lastKeyTime: number; lastFocusTime: number };
	observer: {
		delayedFlush: number;
		delayedAndroidKey: { key: string; keyCode: number; force: boolean } | null;
		clearDelayedAndroidKey(): void;
		flush(): boolean;
		forceFlush(): void;
	};
};

const editors = new Set<EditorView>();

/** An editor to read from, until the returned function is called. Editors come in through `typedTextFirst`. */
export function readFrom(view: EditorView): () => void {
	editors.add(view);
	return () => void editors.delete(view);
}

/** A key as CodeMirror sends it to its own handlers once it stops waiting for the browser (its `dispatchKey`). */
function press(view: EditorView, key: string, keyCode: number) {
	for (const type of ['keydown', 'keyup']) {
		const e = new KeyboardEvent(type, { key, code: key, keyCode, which: keyCode, cancelable: true } as KeyboardEventInit);
		view.contentDOM.dispatchEvent(Object.assign(e, { synthetic: true }));
	}
}

/** Take in what was typed and waits to be read, in every editor on the page. Nothing happens where nothing waits. */
export function readTypedText(): void {
	for (const view of editors) {
		const { updateState, inputState: input, observer } = view as unknown as Inside;
		// An editor in the middle of its own update has just read what waited.
		if (updateState !== 0) continue;
		const held = observer.delayedAndroidKey;
		if (held) {
			// The same steps CodeMirror takes when the frame comes.
			observer.clearDelayedAndroidKey();
			input.lastKeyCode = held.keyCode;
			input.lastKeyTime = Date.now();
			if (!observer.flush() && held.force) press(view, held.key, held.keyCode);
		} else if (observer.delayedFlush >= 0) {
			// Just after a focus CodeMirror takes a caret at the very start for the browser's own move, puts its old one back, and
			// that redraw drops the text.
			input.lastFocusTime = 0;
			observer.forceFlush();
		}
	}
}
