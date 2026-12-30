import { useCommandState } from 'cmdk';
import * as React from 'react';

/** The groups as the search writes them, and as it shows them with nothing typed. One missing here goes last. */
const WRITTEN = ['Actions', 'Learn', 'Layout', 'Switch deck', 'Palette'];
function place(group: HTMLElement) {
	const at = WRITTEN.indexOf(group.dataset.value ?? '');
	return at < 0 ? WRITTEN.length : at;
}

/**
 * A group's best score, to the nearest tenth: 10 is a name that starts with the search, 9 a word further in, 8 the first
 * letters of two words, and scattered letters are far below. A PALETTE'S NAME COUNTS AS 8 UNTIL IT IS TYPED IN FULL, so any of
 * those in a command wins: "la" offers Library (its palettes & layouts), and does not recolor the Studio with laguna.
 */
function rank(group: HTMLElement, best: { row: Element; score: number } | undefined, search: string) {
	const tenths = Math.round((best?.score ?? 0) * 10);
	const plain = (text: string) => text.trim().toLowerCase().replace(/[\s-]/g, ' '); // cmdk reads a hyphen as a space
	const typedInFull = plain(best?.row.getAttribute('data-value') ?? '') === plain(search);
	return group.dataset.value === 'Palette' && !typedInFull ? Math.min(tenths, 8) : tenths;
}

/**
 * BEST GROUP FIRST. Put this inside the search's `CommandList`. "New deck" and Enter started the lesson "How do I start a
 * new deck?" (#4806): cmdk 1.1.1 means to sort the groups by their best row, but looks each one up by an internal id where
 * the page holds its heading, finds nothing, and leaves them as written. It sorts only the rows inside a group.
 *
 * So the groups are sorted here, from cmdk's own scores (`rank`). Groups that match alike keep the written order, so "pdf"
 * still offers Export before its lesson.
 *
 * The rows in a group are sorted too, for one case cmdk misses: it skips a row that is `disabled`, and the lessons still are
 * at the first change to the search, so pasted text left them as written.
 *
 * ONCE PER SEARCH, never when a row arrives late (a deck the index found, a command that starts to apply). cmdk chooses a row
 * when the text changes and then keeps it, so a late sort put one row on top while Enter ran another. It would also move
 * the list under a press, which can cost the press its click (#4753).
 */
export function BestGroupFirst() {
	const at = React.useRef<HTMLSpanElement>(null);
	const search = useCommandState((s) => s.search);
	const scores = useCommandState((s) => s.filtered.items); // one Map, changed in place
	const matched = useCommandState((s) => s.filtered.groups); // new on every filter pass
	const named = useCommandState((s) => s.selectedItemId);
	const value = useCommandState((s) => s.value); // the chosen row; it can change while `named` stays, because cmdk names it late

	// biome-ignore lint/correctness/useExhaustiveDependencies: once per search, as above. cmdk has scored every row by then.
	React.useLayoutEffect(() => {
		const list = at.current?.parentElement;
		if (!list) return;
		const groups = [...list.querySelectorAll<HTMLElement>('[cmdk-group]')].map((group) => {
			const rows = [...group.querySelectorAll('[cmdk-item]')].map((row) => ({ row, score: scores.get(row.id) ?? 0 }));
			const byScore = [...rows].sort((a, b) => b.score - a.score);
			if (search && byScore.some((r, i) => r !== rows[i])) for (const { row } of byScore) row.parentElement?.append(row);
			// What moves: the list's own child, which for Learn is a box around the group, and the rule above it.
			let block: Element = group;
			while (block.parentElement && block.parentElement !== list) block = block.parentElement;
			const rule = block.previousElementSibling;
			return { block, rule: rule?.matches('[data-slot="command-separator"]') ? rule : null, best: search ? rank(group, byScore[0], search) : 0, place: place(group) };
		});
		const sorted = [...groups].sort((a, b) => b.best - a.best || a.place - b.place);
		if (sorted.every((g, i) => g === groups[i])) return;
		for (const g of sorted) list.append(...(g.rule ? [g.rule, g.block] : [g.block]));
	}, [search]);

	// Two things cmdk does for the row it chose before the sort. It scrolls to that row, which is now further down, so the
	// list opened past its own top. And it goes on naming a deck's old row to a screen reader once the deck index has
	// answered and a new row is in its place: it looks again only when a different row is chosen.
	// biome-ignore lint/correctness/useExhaustiveDependencies: checked again after each filter pass, and each time cmdk chooses or names a row.
	React.useLayoutEffect(() => {
		const list = at.current?.closest('[cmdk-list]');
		const chosen = list?.querySelector('[cmdk-item][data-selected="true"]');
		if (!list || !chosen) return;
		if (chosen === list.querySelector('[cmdk-item]')) list.scrollTop = 0;
		list.closest('[cmdk-root]')?.querySelector('[cmdk-input]')?.setAttribute('aria-activedescendant', chosen.id);
	}, [matched, named, value]);
	return <span ref={at} hidden />;
}
