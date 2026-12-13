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
	/** Where the row sits in Drive's version: the slide's index there (`changed`, `added`), or, for `removed`, how many
	 *  of Drive's slides come before the place it was deleted from. Apply finds slides by this position, never by text,
	 *  so a deck that repeats a slide (a divider, a "Questions?") never has the wrong copy changed. */
	at: number;
	/** The slide's position in the Drive version, 1-based, for the row's label. */
	n: number;
};

export type Choice = 'lattice' | 'drive';

/** More slides than this on either side and there is no review: the pairing is quadratic, and a record from Drive could
 *  otherwise ask for billions of steps (the checker's finding 6). A real deck is far below it. */
export const MAX_REVIEW_SLIDES = 1500;

/** The written slides of `source`, as text. */
export function slidesOf(source: string): string[] {
	const idx = buildDeckIndex(source);
	return idx.units.map((u) => source.slice(u.start, u.end).trim());
}

/** Longest common subsequence of two slide lists: for each slide of `a`, its index in `b`, or -1. */
function align(a: readonly string[], b: readonly string[]): number[] {
	const dp: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
	const out = new Array<number>(a.length).fill(-1);
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) out[i++] = j++;
		else if (dp[i][j + 1] >= dp[i + 1][j]) j++;
		else i++;
	}
	return out;
}

/** One row per slide the outside edit touched, in deck order. None when either side is past MAX_REVIEW_SLIDES. */
export function reviewRows(before: string, after: string): ReviewRow[] {
	const a = slidesOf(before);
	const b = slidesOf(after);
	if (a.length > MAX_REVIEW_SLIDES || b.length > MAX_REVIEW_SLIDES) return [];
	const map = align(a, b);
	const rows: ReviewRow[] = [];
	let i = 0;
	let j = 0;
	const gone: number[] = [];
	const came: number[] = [];
	const flush = () => {
		// A removed slide and an added one in the same place are one changed slide.
		const pairs = Math.min(gone.length, came.length);
		for (let k = 0; k < pairs; k++) rows.push({ kind: 'changed', lattice: a[gone[k]], drive: b[came[k]], at: came[k], n: came[k] + 1 });
		for (let k = pairs; k < gone.length; k++) rows.push({ kind: 'removed', lattice: a[gone[k]], drive: null, at: j, n: j + 1 });
		for (let k = pairs; k < came.length; k++) rows.push({ kind: 'added', lattice: null, drive: b[came[k]], at: came[k], n: came[k] + 1 });
		gone.length = 0;
		came.length = 0;
	};
	while (i < a.length || j < b.length) {
		if (i < a.length && map[i] === j) {
			flush();
			i++;
			j++;
		} else if (i < a.length && map[i] === -1) gone.push(i++);
		else came.push(j++);
	}
	flush();
	return rows;
}

/**
 * `current` with each row's choice applied. Rows chosen `drive` change nothing (the edit is already in). The deck as it
 * is now is aligned with Drive's version (`after`), so each Lattice choice lands on the slide at the row's position: a
 * slide no longer in the deck as Drive left it is skipped and counted, and a deleted slide goes back after the nearest
 * slide before it that is still there. Typing since the review is kept.
 */
export function applyChoices(current: string, after: string, rows: readonly ReviewRow[], choices: readonly Choice[]): { text: string; skipped: number } {
	const drive = slidesOf(after);
	const now = slidesOf(current);
	if (drive.length > MAX_REVIEW_SLIDES || now.length > MAX_REVIEW_SLIDES) return { text: current, skipped: rows.filter((_, k) => choices[k] === 'lattice').length };
	const toNow = align(drive, now);
	type Op = { pos: number; kind: 'replace' | 'remove' | 'insert'; body?: string; order: number };
	const ops: Op[] = [];
	let skipped = 0;
	let removals = 0;
	rows.forEach((row, k) => {
		if (choices[k] !== 'lattice') return;
		if (row.kind === 'removed') {
			// After the nearest earlier Drive slide still in the deck; at the start when nothing came before it.
			let d = row.at - 1;
			while (d >= 0 && toNow[d] < 0) d--;
			const pos = d < 0 ? 0 : toNow[d] + 1;
			if (now[pos] === row.lattice) return; // already put back by hand since the review (the checker's N2)
			ops.push({ pos, kind: 'insert', body: row.lattice ?? '', order: k });
			return;
		}
		const pos = toNow[row.at] ?? -1;
		if (pos < 0 || now[pos] !== row.drive) {
			skipped++;
			return;
		}
		if (row.kind === 'added') {
			removals++;
			ops.push({ pos, kind: 'remove', order: k });
		} else ops.push({ pos, kind: 'replace', body: row.lattice ?? '', order: k });
	});
	// A deck keeps at least one slide: removing every slide Drive added from a deck of only those is skipped.
	if (removals && removals >= now.length + ops.filter((o) => o.kind === 'insert').length) {
		for (let x = ops.length - 1; x >= 0; x--) if (ops[x].kind === 'remove') ops.splice(x, 1);
		skipped += removals;
	}
	// From the end, so every position stays true; at one position a replace or remove goes before an insert (an insert
	// there sits after the slide before it), and inserts at one position go in reverse so they end up in row order.
	const rank = (o: Op) => (o.kind === 'insert' ? 1 : 0);
	ops.sort((x, y) => y.pos - x.pos || rank(x) - rank(y) || y.order - x.order);
	let text = current;
	for (const o of ops) {
		const e = deckEdit({ text, units: buildDeckIndex(text).units });
		if (o.kind === 'insert') e.insert(o.pos, o.body ?? '');
		else if (o.kind === 'remove') e.remove(o.pos);
		else e.replace(o.pos, o.body ?? '');
		text = e.text();
	}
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
