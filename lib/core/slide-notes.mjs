/**
 * lib/core/slide-notes.mjs — A SLIDE'S NOTES, read from the slide's text alone: the one reader the Studio (the notes
 * panel, Present, narration, the agent, library refs) and Lente's deck facts share (HARD RULE #1).
 *
 * A note is a comment whose whole body is `@name{…}` (engineering/decisions/2026-11-20-four-notes.md): `@note` (speaker
 * notes), `@say` (voice and captions), `@alt` (alt text), `@handout`. The grammar is the engine's
 * (lib/core/note-grammar.mjs), and the scan is the fence-aware notes channel (lib/core/meta-record.mjs `comments`), so a
 * comment shown inside a code sample is content, never a note. The writer stays with the Studio
 * (docs/src/components/studio/slide-notes.ts `setSlideNote`).
 */

import { comments } from './meta-record.mjs';
import { NOTE_NAMES, readNote } from './note-grammar.mjs';

/** How several notes of one name join, as the engine joins them (lib/authoring/notes-core.js `noteTexts`): paragraphs
 *  for `@note` and `@handout`, one line for `@say` and `@alt`, each of which is one string to its reader. */
const JOIN = { note: '\n\n', say: ' ', alt: ' ', handout: '\n\n' };

/**
 * Every note on the slide, by name: each `@name{…}` in source order, trimmed and joined as the engine joins them; ''
 * for a name the slide has none of. The grammar has already undone the comment escapes, so the text is what the author
 * wrote.
 * @param {string} chunk  the slide's text
 * @returns {{ note: string, say: string, alt: string, handout: string }}
 */
export function slideNotes(chunk) {
  const read = readNotes(chunk);
  return /** @type {any} */ (Object.fromEntries(NOTE_NAMES.map((name) => [name, (read.get(name) ?? []).join(JOIN[name])])));
}

/** The names of the notes the slide carries, in the order it first names each (an empty `@say{}` counts): the order
 *  Lente's deck facts report them in. */
export const slideNoteNames = (/** @type {string} */ chunk) => [...readNotes(chunk).keys()];

/** A note's opener as the source spells it: a note's body starts with exactly `@name{`, a name in lowercase
 *  (note-grammar.mjs `noteShape`), and a comment's body is the source's own text, so a slide without one of these
 *  holds no note, and its comments need no structural read. Most slides have none: this skips a parse per slide. */
const NOTE_OPENER = new RegExp(`@(?:${NOTE_NAMES.join('|')})\\{`);

/** Each note comment's trimmed text, by name, names in first-seen order. @param {string} chunk */
function readNotes(chunk) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  const text = String(chunk ?? '');
  if (!NOTE_OPENER.test(text)) return out;
  for (const c of comments(text)) {
    const n = readNote(c.body);
    if (!n) continue;
    const texts = out.get(n.name) ?? [];
    const text = n.text.trim();
    if (text) texts.push(text);
    out.set(n.name, texts);
  }
  return out;
}

/** The slide's note named `name` (see `slideNotes`); '' when it has none. */
export const slideNote = (/** @type {string} */ chunk, /** @type {'note'|'say'|'alt'|'handout'} */ name) => slideNotes(chunk)[name];
