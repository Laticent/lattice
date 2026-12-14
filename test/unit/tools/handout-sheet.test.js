// The printed handout's paper and pages (docs/src/components/studio/export/handout-sheet.mjs): portrait Letter by
// default, and words that never get cut, only continued.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveHandoutSheet, paginateHandoutLines } = require('../../../docs/src/components/studio/export/handout-sheet.mjs');

test('a handout defaults to portrait Letter; an explicit paper or orientation wins', () => {
	assert.deepEqual(resolveHandoutSheet(1280, 720, {}), { paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 });
	assert.equal(resolveHandoutSheet(1280, 720, { paper: 'auto', orientation: 'auto' }).orientation, 'portrait');
	assert.equal(resolveHandoutSheet(1280, 720, { paper: 'a4' }).paper, 'a4');
	assert.equal(resolveHandoutSheet(1280, 720, { orientation: 'landscape' }).orientation, 'landscape');
});

test('paginateHandoutLines keeps every line: the first page under the slide, the rest on continuation pages', () => {
	const lines = Array.from({ length: 23 }, (_, i) => `line ${i}`);
	const pages = paginateHandoutLines(lines, 5, 8);
	assert.deepEqual(pages.map((p) => p.lines.length), [5, 8, 8, 2]);
	assert.deepEqual(pages.map((p) => p.continued), [false, true, true, true]);
	assert.deepEqual(pages.flatMap((p) => p.lines), lines, 'nothing dropped, nothing reordered');
	assert.deepEqual(paginateHandoutLines([], 5, 8), [{ lines: [], continued: false }], 'no words: the slide alone');
});

test('the Print drawer reads the handout from @handout, never from the speaker notes', () => {
	const panel = fs.readFileSync(path.join(__dirname, '../../../docs/src/components/studio/PrintOptionsPanel.tsx'), 'utf8');
	assert.match(panel, /notesCore\.extractSlideHandouts\(/);
	assert.doesNotMatch(panel, /extractSlideNotes|slideNoteRecord|\.note\b/, 'a speaker note must never feed a printed handout');
});
