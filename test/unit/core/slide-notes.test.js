/**
 * lib/core/slide-notes.mjs: the one note reader the Studio and Lente's deck facts share. Notes join as the engine joins
 * them; names keep the order the slide first names them; a note shown in a code block is content, never a note.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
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
