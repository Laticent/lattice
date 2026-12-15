// The printed handout's paper and pages (#4024 follow-up; the owner, 2026-12-14: "@handout ... should
// be the only source for the notes in print"). Pure, no DOM: the Print drawer (its preview and its
// PDF) and the PDF export's "Include handout notes" share it. It lives beside the export, not in
// lib/core, so the playground's and the Studio's startup bundle never carry it.

import { resolvePrintSheet } from '../../../../../lib/core/print-sheet.mjs';

// The handout's paper: what `resolvePrintSheet` gives, except that `auto` means PORTRAIT Letter.
// A handout is read like a page of a report, the slide on top and its words below; the deck's
// own shape (16:9 → Legal landscape) left a thin strip for the words. An explicit paper or
// orientation still wins.
export function resolveHandoutSheet(gw, gh, opts) {
	const o = opts || {};
	return resolvePrintSheet(gw, gh, {
		paper: ['letter', 'legal', 'a4'].includes(o.paper) ? o.paper : 'letter',
		orientation: o.orientation === 'landscape' || o.orientation === 'portrait' ? o.orientation : 'portrait',
	});
}

// The paper for any print on the handout grid. With notes: the handout's (Auto = Letter portrait), and 4-up always portrait,
// since a landscape 4-up row leaves the notes about 28 characters wide (the owner's pick, 2026-12-14: "4-up with notes in
// portrait only"). Without notes: the deck's own least-wasteful sheet, as the slide-per-page print always chose.
export function handoutPrintSheet(gw, gh, opts) {
	const o = opts || {};
	if (o.notes === false) return resolvePrintSheet(gw, gh, { paper: o.paper, orientation: o.orientation });
	return resolveHandoutSheet(gw, gh, o.nup === 4 ? { ...o, orientation: 'portrait' } : o);
}
