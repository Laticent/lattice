// The printed handout's paper and pages (docs/src/components/studio/export/handout-sheet.mjs): portrait Letter by
// default, and words that never get cut, only continued.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveHandoutSheet } = require('../../../docs/src/components/studio/export/handout-sheet.mjs');

test('a handout defaults to portrait Letter; an explicit paper or orientation wins', () => {
	assert.deepEqual(resolveHandoutSheet(1280, 720, {}), { paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 });
	assert.equal(resolveHandoutSheet(1280, 720, { paper: 'auto', orientation: 'auto' }).orientation, 'portrait');
	assert.equal(resolveHandoutSheet(1280, 720, { paper: 'a4' }).paper, 'a4');
	assert.equal(resolveHandoutSheet(1280, 720, { orientation: 'landscape' }).orientation, 'landscape');
});

test('the Print drawer reads the handout from @handout, never from the speaker notes', () => {
	const panel = fs.readFileSync(path.join(__dirname, '../../../docs/src/components/studio/PrintOptionsPanel.tsx'), 'utf8');
	assert.match(panel, /notesCore\.extractSlideHandouts\(/);
	// `.note` read off a note record is a speaker note; the handout's type sizes (HANDOUT_TYPE.note.size, .lead) are not.
	assert.doesNotMatch(panel, /extractSlideNotes|slideNoteRecord|\.note\b(?!\.(size|lead)\b)/, 'a speaker note must never feed a printed handout');
});
