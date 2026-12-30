import { useCommandState } from 'cmdk';
import * as React from 'react';

/** The groups as the search writes them, and as it shows them with nothing typed. */
const WRITTEN = ['Actions', 'Learn', 'Layout', 'Switch deck', 'Palette'];

/**
 * BEST GROUP FIRST. Put this inside the search's `CommandList`. "New deck" and Enter started the lesson "How do I start a
 * new deck?" (#4806): cmdk 1.1.1 means to sort the groups by their best row, but looks each one up by an internal id where
 * the page holds its heading, finds nothing, and leaves them as written. It sorts only the rows inside a group.
 *
 * So the groups are sorted here, from cmdk's own scores. To the nearest tenth: a full match (0.99) passes a word found
 * inside a longer line (0.9 or 0.89), and between two of those the written order holds, so "pdf" still offers Export
 * before its lesson.
 *
 * The rows in a group are sorted too, for one case cmdk misses: it skips a row that is `disabled`, and the lessons still are
 * at the first change to the search, so pasted text left them as written.
 */
export function BestGroupFirst() {
	const at = React.useRef<HTMLSpanElement>(null);
	const search = useCommandState((s) => s.search);
	const scores = useCommandState((s) => s.filtered.items);
	const matched = useCommandState((s) => s.filtered.groups);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `matched` is new on every filter pass; `scores` is one Map, changed in place.
	React.useLayoutEffect(() => {
		const list = at.current?.parentElement;
		if (!list) return;
		const groups = [...list.querySelectorAll<HTMLElement>('[cmdk-group]')].map((group) => {
			const rows = [...group.querySelectorAll('[cmdk-item]')].map((row) => ({ row, score: scores.get(row.id) ?? 0 }));
			const byScore = [...rows].sort((a, b) => b.score - a.score);
			if (search && byScore.some((r, i) => r !== rows[i])) for (const { row } of byScore) row.parentElement?.append(row);
			const best = byScore[0]?.score ?? 0;
			// What moves: the list's own child, which for Learn is a box around the group, and the rule above it.
			let block: Element = group;
			while (block.parentElement && block.parentElement !== list) block = block.parentElement;
			const rule = block.previousElementSibling;
			return { block, rule: rule?.matches('[data-slot="command-separator"]') ? rule : null, best: search ? Math.round(best * 10) : 0, place: WRITTEN.indexOf(group.dataset.value ?? '') };
		});
		const sorted = [...groups].sort((a, b) => b.best - a.best || a.place - b.place);
		if (sorted.every((g, i) => g === groups[i])) return; // a row that moves under a press can lose its click (#4753)
		for (const g of sorted) list.append(...(g.rule ? [g.rule, g.block] : [g.block]));
	}, [search, matched]);
	// A deck row is replaced when the deck index answers, and cmdk goes on naming the old one to a screen reader: it looks
	// again only when a different row is chosen.
	const named = useCommandState((s) => s.selectedItemId);
	// biome-ignore lint/correctness/useExhaustiveDependencies: checked again after each filter pass, and each time cmdk names a row.
	React.useLayoutEffect(() => {
		const root = at.current?.closest('[cmdk-root]');
		const chosen = root?.querySelector('[cmdk-item][data-selected="true"]');
		if (chosen) root?.querySelector('[cmdk-input]')?.setAttribute('aria-activedescendant', chosen.id);
	}, [matched, named]);
	return <span ref={at} hidden />;
}
