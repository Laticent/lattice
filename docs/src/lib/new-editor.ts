import { EditorState, type EditorStateConfig } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tapKeepsCaret } from './editor-tap-caret';

/** EVERY CODEMIRROR EDITOR ON THE SITE IS MADE HERE, so that what keeps a person's typing where they put it cannot be left out of
 *  one: the Playground's editor lacked the tap's guard for weeks after the Studio's two had it. `checkEditorsMadeInOnePlace`
 *  (tools/check-ownership.js) fails on a `new EditorView` anywhere else. */
export function newEditor(parent: HTMLElement, config: EditorStateConfig): EditorView {
	return new EditorView({ parent, state: EditorState.create({ ...config, extensions: [config.extensions ?? [], tapKeepsCaret()] }) });
}
