import type { Extension } from '@codemirror/state';
import { ViewPlugin } from '@codemirror/view';
import { readFrom } from './editor-typed-text';

/** Lets `readTypedText` read this editor (editor-typed-text.ts). `newEditor` gives it to every one. */
export const typedTextFirst: Extension = ViewPlugin.define((view) => ({ destroy: readFrom(view) }));
