// A slide's four notes: write them in its source. The reader is the engine's (lib/core/slide-notes.mjs `slideNote`),
// shared with Lente's deck facts.
//
// A note is a comment whose whole body is `@name{…}` (engineering/decisions/2026-11-20-four-notes.md):
//
//   @note{…}     speaker notes: Present, the PPTX notes field, the PDF note annotation
//   @say{…}      the voice and the captions: TTS, read-along, the `.vtt` sidecar
//   @alt{…}      alt text: screen readers, PPTX alt text, `aria-describedby`
//   @handout{…}  the handout PDF and the player's read view
//
// Any other comment is the author's own and is never read or touched here: a plain comment, a directive, a record,
// a panes marker. The grammar is the engine's (lib/core/note-grammar.mjs, through slide-directives.ts), and the scan
// is the shared fence-aware `comments()`, so a comment shown inside a code sample is content, never a note.

import { comments, type NoteName, readNoteBody, writeNoteComment } from '../../lib/slide-directives';

export type { NoteName };

/** `src` without its characters from `start` to `end`, a note, and without the blank lines that only it needed. Every other
 *  character stays, spaces at the end of a line too: in a live session someone can be typing right there. */
function withoutNote(src: string, start: number, end: number): string {
	const [above, below] = [src.slice(0, start), src.slice(end)];
	const text = above.replace(/\n\s*$/, '');
	const rest = below.replace(/^(?:[ \t]*\n)+/, '');
	if (!below.trim()) return text;
	if (!above.trim()) return rest;
	return text !== above && rest !== below ? `${text}\n\n${rest}` : above + below;
}

/**
 * Set (or clear, with empty text) the slide's note named `name`. A note that is the slide's last paragraph is written where it is. Else every
 * `@name{…}` comment on the slide is removed and one is added at the end, written by the engine's `writeNote`. Everything else
 * is left as it was: other comments (plain comments, the other three notes, directives, records, panes markers), fenced code
 * blocks, and the slide's own text.
 */
export function setSlideNote(chunk: string, name: NoteName, text: string): string {
	const src = String(chunk ?? '');
	const t = String(text ?? '').trim();
	const old = comments(src).filter((c) => readNoteBody(c.body)?.name === name);
	const [only] = old;
	// Inside a list item, a quote, a line of text or an HTML block, a note of several lines would end early and its rest would
	// show on the slide.
	const ownParagraph = only && (only.start === 0 || src.slice(0, only.start).endsWith('\n\n'));
	if (t && old.length === 1 && ownParagraph && !src.slice(only.end).trim()) return src.slice(0, only.start) + writeNoteComment(name, t);
	const out = old.reduceRight((s, c) => withoutNote(s, c.start, c.end), src);
	if (!t) return out;
	return out.trim() ? `${out.replace(/\n\s*$/, '')}\n\n${writeNoteComment(name, t)}` : writeNoteComment(name, t);
}
