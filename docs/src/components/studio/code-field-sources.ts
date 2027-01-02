// The suggestion sources a code field (CodeField.tsx) adds beside its language's own.
import type { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { forceParsing } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { cssTokenCompletion } from './css-token-complete';

/**
 * Finishes the syntax tree up to the caret, and suggests nothing itself. CodeMirror gives the parser 20 ms per
 * keystroke and finishes the rest when the browser is idle. On a busy machine the last letter's tree can still be
 * short when the suggestions are asked for; the language's own source then finds no CSS at the caret and answers
 * "nothing", and nobody asks again, so the menu never opened until the next letter. It has to come FIRST: CodeMirror
 * asks the sources in order, each with the editor's state at that moment. No time limit, because a parse that is cut
 * off again is the same fault; only what is missing up to the caret is parsed. A whole
 * tree the parser has already finished but not yet handed over is handed over here.
 */
export const parseToCaret: CompletionSource = ({ pos, view }) => {
	if (view) forceParsing(view, pos, Number.POSITIVE_INFINITY);
	return null;
};

/**
 * `caller` reads the field's current `completion` prop. Each source is ONE function for the life of the editor:
 * CodeMirror knows a source by identity, and one built anew per call never counts as answered, so it was asked again
 * about ten times a second for as long as a menu was open.
 */
export function codeFieldSources(language: string, caller: (ctx: CompletionContext) => CompletionResult | null): Extension {
	const sources = [parseToCaret, caller, ...(language === 'css' ? [cssTokenCompletion] : [])].map((autocomplete) => ({ autocomplete }));
	return EditorState.languageData.of(() => sources);
}
