// Find and rewrite `asset:<name>` references in a deck's markdown, leaving code alone. Pure: no storage, no DOM.
// Decision note: engineering/decisions/2026-10-12-library-media-assets.md § Rename can rewrite the decks.
//
// WHY CODE IS LEFT ALONE. A deck that teaches the syntax shows `asset:hero` inside a fenced block or an inline code span.
// That text is documentation, and rewriting it would change what the slide says. Only a reference that renders is a reference.
//
// THE PARSER DECIDES, NOT THIS FILE. Where a code block, an HTML block or a paragraph starts and ends is exactly what the engine's
// own markdown-it (the `commonmark` preset, HTML on, tables and strikethrough) says it is. An earlier version re-implemented those
// block rules by hand, and three independent reviews kept finding one more shape it read differently from the renderer (a table row,
// a setext heading, a fence in a list item). Now the block structure comes from `parse()`, and the only rule written here is how
// backticks pair inside ONE paragraph, which CommonMark defines as a run of N backticks closing at the next run of exactly N.
//
// WHAT IS A REFERENCE. The engine resolves `asset:` in more places than an image destination: a component can take a bare
// `asset:name` (a video's poster bullet), a directive can carry `url(asset:name)` in an HTML comment, and an inline or multi-line
// `<img src="asset:name">` is resolved like any image. So the rule is "anything the parser does not say is code": every `asset:name`
// is rewritten EXCEPT in
//   - a fenced or indented code block;
//   - the lines of a raw-text HTML block (`<pre>`, `<script>`, `<style>`, `<textarea>`), which are text, not markup;
//   - an inline code span.
// A sentence that merely mentions a photo name is rewritten too: it follows the rename, which is harmless, where a reference wrongly
// left alone would show a placeholder once the old name is removed. If the references in a paragraph cannot be matched one-to-one with
// the parser's text for it, that paragraph is left alone.

import MarkdownIt from 'markdown-it';
import { deckFrontMatter } from '../../../../lib/core/slide-boundaries.mjs';

let parser: MarkdownIt | null = null;
/** The engine's own configuration (lib/engine/index.js): the `commonmark` preset, raw HTML on, plus tables and strikethrough. */
const markdown = (): MarkdownIt => {
	parser ??= new MarkdownIt('commonmark', { html: true }).enable(['table', 'strikethrough']);
	return parser;
};

/** A whole name only: not `asset:hero-2`, and not `asset:hero.jpg`, which the grammar does not accept as a reference
 *  (lib/core/remote-ref.js `assetName`) and a deck that wrote it shows the stand-in either way. */
const refPattern = () => /\basset:([A-Za-z0-9][A-Za-z0-9_-]*)(?![A-Za-z0-9_-]|\.[A-Za-z0-9])/gi;
/** A raw-text HTML block (CommonMark type 1): its lines are text up to the closing tag, never markup. */
const RAW_TEXT_BLOCK = /^\s{0,3}<(?:pre|script|style|textarea)(?:[\s>]|$)/i;

/** The ranges `[start, end)` of the inline code spans in one paragraph's text: a run of N backticks closes at the next run of exactly
 *  N, and an unmatched run is plain text. A backslash before an OPENING backtick makes it a literal backtick (a closer needs no such
 *  check: backslashes are literal inside a span). One pass to list the runs, then a pointer per run length that only moves ahead. */
export function codeSpanRanges(text: string): [number, number][] {
	const out: [number, number][] = [];
	if (!text.includes('`')) return out;
	const runs: { at: number; len: number }[] = [];
	for (let i = 0; i < text.length; ) {
		if (text[i] !== '`') {
			i++;
			continue;
		}
		let j = i;
		while (text[j] === '`') j++;
		runs.push({ at: i, len: j - i });
		i = j;
	}
	const byLen = new Map<number, number[]>();
	for (let idx = 0; idx < runs.length; idx++) {
		const list = byLen.get(runs[idx].len);
		if (list) list.push(idx);
		else byLen.set(runs[idx].len, [idx]);
	}
	const ptr = new Map<number, number>();
	for (let k = 0; k < runs.length; k++) {
		let slashes = 0;
		for (let b = runs[k].at - 1; b >= 0 && text[b] === '\\'; b--) slashes++;
		if (slashes % 2 === 1) continue; // an escaped backtick is text, not an opener
		const list = byLen.get(runs[k].len) as number[];
		let p = ptr.get(runs[k].len) ?? 0;
		while (p < list.length && list[p] <= k) p++;
		ptr.set(runs[k].len, p);
		if (p >= list.length) continue; // no closer: plain text
		const close = runs[list[p]];
		out.push([runs[k].at, close.at + close.len]);
		k = list[p];
	}
	return out;
}

type Group = { first: number; last: number; flags: boolean[] };

/** `source` with every `asset:<from>` that renders rewritten to `asset:<to>`. Whole names only, case-insensitive like the grammar. */
export function renameAssetRefsOutsideCode(source: string, from: string, to: string): string {
	if (!/asset:/i.test(source)) return source;
	const want = from.toLowerCase();
	const swap = (whole: string, name: string) => (name.toLowerCase() === want ? `asset:${to}` : whole);

	const frontMatter = source.slice(0, deckFrontMatter(source)?.end ?? 0);
	const body = source.slice(frontMatter.length);
	const lines = body.split('\n');
	const tokens = markdown().parse(body, {});

	// What each line is, as the parser sees it. Default `prose`: a line no block claimed (a link reference definition) is a reference.
	const kind: ('prose' | 'code' | 'group')[] = lines.map(() => 'prose');
	const groups = new Map<string, Group>();
	// markdown-it gives a table CELL's inline token no line range of its own; the row (`tr_open`) has one. A cell reads with its row's.
	let rowMap: [number, number] | null = null;
	for (const t of tokens) {
		if (t.type === 'tr_open') rowMap = t.map;
		else if (t.type === 'tr_close') rowMap = null;
		const range = t.map ?? (t.type === 'inline' ? rowMap : null);
		if (!range) continue;
		const [a, b] = range;
		if (t.type === 'fence' || t.type === 'code_block') for (let l = a; l < b; l++) kind[l] = 'code';
		else if (t.type === 'html_block') for (let l = a; l < b; l++) kind[l] = RAW_TEXT_BLOCK.test(t.content) ? 'code' : 'prose';
		else if (t.type === 'inline') {
			// A table row is several inline tokens (one per cell) over the same lines, so they share one group, in order.
			const key = `${a}:${b}`;
			const group = groups.get(key) ?? { first: a, last: b, flags: [] };
			// The spans come out sorted and apart, and the matches in order, so one pointer walks both: a `some` per match
			// rescanned the spans from the start and made a line of many refs and backticks quadratic (followups.d 3045).
			const spans = codeSpanRanges(t.content);
			let sp = 0;
			for (const m of t.content.matchAll(refPattern())) {
				const at = m.index ?? 0;
				while (sp < spans.length && spans[sp][1] <= at) sp++;
				group.flags.push(!(sp < spans.length && at >= spans[sp][0]));
			}
			groups.set(key, group);
			for (let l = a; l < b; l++) kind[l] = 'group';
		}
	}

	const byFirstLine = new Map<number, Group>();
	for (const g of groups.values()) byFirstLine.set(g.first, g);

	const out: string[] = [];
	for (let l = 0; l < lines.length; l++) {
		const line = lines[l];
		if (kind[l] === 'prose') {
			// A line the parser gave to no code: a reference wherever it stands (a directive comment, a tag, a definition).
			out.push(line.replace(refPattern(), swap));
		} else if (kind[l] === 'group') {
			const g = byFirstLine.get(l);
			if (!g) continue; // a later line of a group already emitted
			const text = lines.slice(g.first, g.last).join('\n');
			const found = [...text.matchAll(refPattern())].length;
			if (found !== g.flags.length) {
				// The parser's text and the source disagree on how many references there are: leave the paragraph alone.
				for (const original of lines.slice(g.first, g.last)) out.push(original);
				continue;
			}
			let n = 0;
			const rewritten = text.replace(refPattern(), (whole, name: string) => (g.flags[n++] ? swap(whole, name) : whole));
			for (const piece of rewritten.split('\n')) out.push(piece);
		} else {
			out.push(line);
		}
	}
	return frontMatter.replace(refPattern(), swap) + out.join('\n');
}

/** Does `source` write `asset:<name>` anywhere that renders? The same test the rewrite uses, so a count of decks that
 *  "still use the old name" is exactly the decks the rewrite would change. */
export function usesAssetOutsideCode(source: string, name: string): boolean {
	return renameAssetRefsOutsideCode(source, name, `${name}-x`) !== source;
}

/** How many of `sources` write `asset:<name>` anywhere that renders. */
export function decksUsingOutsideCode(name: string, sources: readonly string[]): number {
	return sources.filter((s) => usesAssetOutsideCode(s, name)).length;
}

/** What `renameInDecks` reads and writes. Passed in, so this file stays free of storage and the shell. */
export type DeckRenameIO = {
	/** Every deck's id, the open one included. */
	decks: readonly string[];
	/** Whether this deck is the one open in the editor NOW. Asked again after each wait: the author can switch decks. */
	isOpen: (id: string) => boolean;
	/** The open deck's text as the editor has it now. */
	openText: () => string | undefined;
	/** A stored deck's text, or null. */
	load: (id: string) => string | null;
	/** Write a stored deck. False when the write did not stick (no room in localStorage; a vault write fails later, unseen here). */
	save: (id: string, text: string) => boolean;
	/** Save the way back. Resolves false when it could not be made durable. */
	checkpoint: (id: string, text: string) => Promise<boolean>;
	/** Rewrite the open deck through the editor, from its text at that moment. */
	replaceOpen: (edit: (latest: string) => string) => void;
};

/** Rewrite every deck that writes `asset:<from>` to `asset:<to>`, a checkpoint first for each. Stops at the first write
 *  that finds no room.
 *
 *  THE RENAME LANDS ON THE TEXT AS IT IS AFTER THE CHECKPOINT. The checkpoint is awaited, and during that wait the author
 *  can type in the open deck and another tab can save, or delete, any deck. Writing the copy read before the wait would put
 *  that copy back over those edits. So the rename is applied again to the text at write time: the open deck through the
 *  shell's own latest source, a stored deck by reading it again right before the write, in the same turn, with no wait in
 *  between. The rename is per reference, so applying it to newer text loses nothing. */
export async function renameInDecks(io: DeckRenameIO, from: string, to: string): Promise<{ changed: number; outOfRoom: boolean }> {
	const rename = (text: string) => renameAssetRefsOutsideCode(text, from, to);
	let changed = 0;
	for (const id of io.decks) {
		const src = io.isOpen(id) ? (io.openText() ?? io.load(id)) : io.load(id);
		if (src == null || rename(src) === src) continue;
		if (!(await io.checkpoint(id, src))) return { changed, outOfRoom: true };
		// Asked again: a deck the author switched to during the wait is now the shell's, and one they left is in storage.
		if (io.isOpen(id)) io.replaceOpen(rename);
		else {
			const now = io.load(id);
			// Deleted during the wait: writing would bring it back.
			if (now == null) continue;
			const next = rename(now);
			if (next !== now && !io.save(id, next)) return { changed, outOfRoom: true };
		}
		changed++;
	}
	return { changed, outOfRoom: false };
}
