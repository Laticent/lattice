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

// Split one slide's wrapped handout lines across pages: the first page holds `firstCap` lines
// under the slide, every continuation page `nextCap` lines across its whole printable area. Never
// truncates. Returns one entry per page: `{ lines, continued }` (`continued` on every page after
// the first). An empty slide gives one page with no lines, the slide alone.
export function paginateHandoutLines(lines, firstCap, nextCap) {
	const list = Array.isArray(lines) ? lines : [];
	const first = Math.max(1, Math.floor(firstCap) || 1);
	const next = Math.max(1, Math.floor(nextCap) || 1);
	const pages = [{ lines: list.slice(0, first), continued: false }];
	for (let i = first; i < list.length; i += next) pages.push({ lines: list.slice(i, i + next), continued: true });
	return pages;
}
