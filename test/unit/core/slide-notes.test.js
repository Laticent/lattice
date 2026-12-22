/**
 * lib/core/slide-notes.mjs: the one note reader the Studio and Lente's deck facts share. Notes join as the engine joins
 * them; names keep the order the slide first names them; a note shown in a code block is content, never a note.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { comments } from '../../../lib/core/meta-record.mjs';
import { readNote } from '../../../lib/core/note-grammar.mjs';
import { splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';
import { slideNote, slideNoteNames, slideNotes } from '../../../lib/core/slide-notes.mjs';

test('notes join as the engine joins them, and an absent name reads empty', () => {
  const s = 'Body\n\n<!-- @say{One.} -->\n<!-- @note{First.} -->\n<!-- @note{Second.} -->\n<!-- @say{Two.} -->';
  assert.deepEqual(slideNotes(s), { note: 'First.\n\nSecond.', say: 'One. Two.', alt: '', handout: '' });
  assert.equal(slideNote(s, 'say'), 'One. Two.');
  assert.deepEqual(slideNoteNames(s), ['say', 'note'], 'first-seen order');
  assert.deepEqual(slideNoteNames('<!-- @alt{} -->'), ['alt'], 'an empty note still names its kind');
});

test('a note inside a fence or indented code is content, never a note', () => {
  assert.deepEqual(slideNoteNames('```\n<!-- @note{in a fence} -->\n```'), []);
  assert.deepEqual(slideNoteNames('Text\n\n    <!-- @note{in indented code} -->'), []);
  assert.equal(slideNote('    <!-- @note{a b c} -->', 'note'), '');
});

// The opener pre-check (a slide without `@note{`, `@say{`, `@alt{` or `@handout{` skips the structural read) against
// the full read it replaces, on every slide of every example deck and the gallery: the same notes, slide for slide.

const fullRead = (chunk) => {
  const out = new Map();
  for (const c of comments(chunk)) {
    const n = readNote(c.body);
    if (!n) continue;
    const texts = out.get(n.name) ?? [];
    if (n.text.trim()) texts.push(n.text.trim());
    out.set(n.name, texts);
  }
  return [...out.keys()];
};
const corpus = () => {
  const root = new URL('../../../examples/', import.meta.url);
  const decks = readdirSync(root).filter((f) => f.endsWith('.md')).map((f) => readFileSync(new URL(f, root), 'utf8'));
  decks.push(readFileSync(new URL('../../integration/baseline-decks/gallery.md', import.meta.url), 'utf8'));
  return decks.flatMap((d) => splitSlideChunks(d).chunks);
};

test('the opener pre-check reads the same notes as the full read, on every example slide', () => {
  const slides = corpus();
  const seen = new Set();
  for (const s of slides) {
    const want = fullRead(s);
    for (const n of want) seen.add(n);
    assert.deepEqual(slideNoteNames(s), want, s.slice(0, 120));
  }
  // FAILING ARM: the corpus holds every note name, so a pre-check that left one out would drop that name's notes above.
  assert.deepEqual([...seen].sort(), ['alt', 'handout', 'note', 'say']);
  assert.ok(slides.length > 2000, `${slides.length} slides`);
});
