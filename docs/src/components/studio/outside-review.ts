// The per-slide review of an edit made to a deck outside Lattice (§6.4 and §7 of
// engineering/decisions/2026-11-22-local-first-drive-storage.md: "typed rows, Lattice's side as the default, 'Apply N
// choices', and Undo through Filo"). Pure: no vault, no React. The record is written by the device that adopted the
// edit (deck-vault.ts `syncAdopt`), the dialog is OutsideReview.tsx.
//
// WHAT A ROW IS. Sync has already adopted the outside edit into the deck (the merge never loses either side), so the
// review asks one question per slide the edit touched: keep it as Lattice had it, or as it came from Drive. Slides are
// paired in order by their text (a longest common subsequence over whole slides), so an edit to one slide is one
// `changed` row, a slide the outside edit added is `added`, and one it deleted is `removed`.
//
// APPLYING. The choices are applied to the deck AS IT IS NOW, not to the text the review was made from: the person may
// have typed since. A Lattice choice finds the Drive version of that slide in the current deck and puts Lattice's back
// (or deletes a slide Drive added, or puts back one Drive removed, after the slide that came before it); a slide no
// longer in the deck as Drive left it is skipped and counted, never guessed at.

import { buildDeckIndex } from '@/lib/deck-outline';
import { deckEdit } from '@/lib/deck-slots.mjs';

export type ReviewRecord = {
	v: 1;
	deck: string;
	/** The last adopted Drive revision's key: a review of a later edit replaces this one. */
	key: string;
	/** The deck's text just before the adoption (Lattice's side) and just after it (with Drive's edit). */
	before: string;
	after: string;
	/** The device that adopted it: the one device that shows the review (§6.4, "a claim decides which device"). */
	by: string;
	at: number;
};

export type RowKind = 'changed' | 'added' | 'removed';
export type ReviewRow = {
	kind: RowKind;
	/** Slide text as Lattice had it (null for `added`) and as Drive left it (null for `removed`). */
	lattice: string | null;
	drive: string | null;
	/** Lattice's slide this row sits after, by its text, for putting a removed slide back (null: the deck's start). */
	afterLattice: string | null;
	/** The slide's position in the Drive version, 1-based, for the row's label. */
	n: number;
};

export type Choice = 'lattice' | 'drive';

/** The written slides of `source`, as text. */
export function slidesOf(source: string): string[] {
	const idx = buildDeckIndex(source);
	return idx.units.map((u) => source.slice(u.start, u.end).trim());
}

/** One row per slide the outside edit touched, in deck order. */
export function reviewRows(before: string, after: string): ReviewRow[] {
	const a = slidesOf(before);
	const b = slidesOf(after);
	// LCS over whole slides.
	const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
	const rows: ReviewRow[] = [];
	let i = 0;
	let j = 0;
	let prev: string | null = null;
	const gone: string[] = [];
	const came: number[] = [];
	const flush = () => {
		// A removed slide and an added one in the same place are one changed slide.
		const pairs = Math.min(gone.length, came.length);
		for (let k = 0; k < pairs; k++) rows.push({ kind: 'changed', lattice: gone[k], drive: b[came[k]], afterLattice: prev, n: came[k] + 1 });
		for (let k = pairs; k < gone.length; k++) rows.push({ kind: 'removed', lattice: gone[k], drive: null, afterLattice: k > 0 ? gone[k - 1] : prev, n: (came.length ? came[came.length - 1] : j) + 1 });
		for (let k = pairs; k < came.length; k++) rows.push({ kind: 'added', lattice: null, drive: b[came[k]], afterLattice: prev, n: came[k] + 1 });
		if (gone.length) prev = gone[gone.length - 1];
		gone.length = 0;
		came.length = 0;
	};
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			flush();
			prev = a[i];
			i++;
			j++;
		} else if (j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])) came.push(j++);
		else gone.push(a[i++]);
	}
	flush();
	return rows;
}

/** `current` with each row's choice applied. Rows chosen `drive` change nothing (the edit is already in). Returns the
 *  new text and how many Lattice choices found nothing to change (the slide changed again since). */
export function applyChoices(current: string, rows: readonly ReviewRow[], choices: readonly Choice[]): { text: string; skipped: number } {
	let text = current;
	let skipped = 0;
	rows.forEach((row, k) => {
		if (choices[k] !== 'lattice') return;
		const slides = slidesOf(text);
		const e = deckEdit({ text, units: buildDeckIndex(text).units });
		if (row.kind === 'removed') {
			if (row.lattice !== null && slides.includes(row.lattice)) return; // already back
			const at = row.afterLattice === null ? 0 : slides.indexOf(row.afterLattice) + 1;
			if (row.afterLattice !== null && at === 0) {
				skipped++;
				return;
			}
			e.insert(at, row.lattice ?? '');
		} else {
			const at = row.drive === null ? -1 : slides.indexOf(row.drive);
			if (at < 0) {
				skipped++;
				return;
			}
			if (row.kind === 'added') {
				if (slides.length < 2) {
					skipped++;
					return;
				}
				e.remove(at);
			} else e.replace(at, row.lattice ?? '');
		}
		text = e.text();
	});
	return { text, skipped };
}

/** A record file's text, checked: null when anything is off (it came from Drive, so anyone could have written it). */
export function parseReview(text: string, deck: string): ReviewRecord | null {
	try {
		const r = JSON.parse(text) as Partial<ReviewRecord>;
		if (r?.v !== 1 || r.deck !== deck) return null;
		if (typeof r.key !== 'string' || typeof r.before !== 'string' || typeof r.after !== 'string' || typeof r.by !== 'string' || typeof r.at !== 'number') return null;
		if (r.key.length > 512 || r.by.length > 128 || r.before.length > 4_000_000 || r.after.length > 4_000_000) return null;
		return r as ReviewRecord;
	} catch {
		return null;
	}
}

export const REVIEW_DIR = '.lattice/reviews';
export const reviewPath = (deck: string) => `${REVIEW_DIR}/${deck}.json`;
