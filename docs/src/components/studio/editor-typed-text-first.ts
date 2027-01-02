import type { Extension } from '@codemirror/state';
import { ViewPlugin } from '@codemirror/view';
import { readFrom } from './editor-typed-text';

/** Every CodeMirror editor that a person types in and that text can also reach from outside takes this (editor-typed-text.ts). */
export const typedTextFirst: Extension = ViewPlugin.define((view) => ({ destroy: readFrom(view) }));
