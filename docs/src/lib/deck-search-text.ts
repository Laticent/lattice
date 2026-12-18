/**
 * The text half of deck search (`deck-search.ts` holds the index): what a deck's search document is, its stamp, and
 * the line that shows why it matched. No MiniSearch here, so the Studio's eager bundle can stamp decks and draw the
 * matched line without loading the library.
 */

export type DeckSearchDoc = { id: string; title: string; headings: string; body: string };
export type DeckInput = { id: string; title: string; text: string };
export type StampedDeck = DeckInput & { stamp: string };
export type DeckHit = { id: string; score: number; terms: string[] };

/** Below two letters a query searches titles only: ⌘K's own filter already matches them from the first letter. */
export const MIN_QUERY = 2;

/** Markdown down to its words: no comments, code, images, link targets or markup. Mirrors the bake-off corpus's
 *  `clean` (tools/intent-bakeoff/corpus.mjs), so the graded numbers describe what ships. */
export function plainWords(text: string): string {
	return text
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/<\/?[A-Za-z][^>]*>/g, ' ')
		.replace(/[#*_>`|:-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

const FRONT = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
const HEADING = /^#{1,6}\s+(.+)$/gm;

/** The search document for one deck: its front matter dropped, its headings apart from its body. */
export function deckSearchDoc({ id, title, text }: DeckInput): DeckSearchDoc {
	const rest = text.replace(FRONT, '');
	const headings = [...rest.matchAll(HEADING)].map((m) => plainWords(m[1] ?? '')).filter(Boolean);
	return { id, title: plainWords(title), headings: headings.join(' · '), body: plainWords(rest.replace(HEADING, ' ')) };
}

/** A cheap fingerprint of what the index holds for a deck. A collision costs one stale deck until its next edit. */
export function deckStamp(title: string, text: string): string {
	let h = 5381;
	for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
	return `${text.length}.${(h >>> 0).toString(36)}.${title}`;
}

/**
 * The line of a deck that shows why it matched: the first heading, else the first line, holding a matched word,
 * cut to `max` characters around that word. Null when no line holds one.
 */
export function matchLine(text: string, terms: readonly string[], max = 72): string | null {
	const words = terms.map((t) => t.toLowerCase()).filter(Boolean);
	if (!words.length) return null;
	const has = (l: string) => {
		const low = l.toLowerCase();
		return words.some((w) => low.includes(w));
	};
	const lines = text
		.replace(FRONT, '')
		.split('\n')
		.filter((l) => !/^\s*<!--/.test(l));
	const heading = lines.find((l) => /^\s{0,3}#{1,6}\s/.test(l) && has(plainWords(l)));
	const plain = heading ? plainWords(heading) : lines.map(plainWords).find((l) => l && has(l));
	if (!plain) return null;
	if (plain.length <= max) return plain;
	const low = plain.toLowerCase();
	const at = Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0));
	const start = Math.max(0, Math.min(at - Math.floor(max / 3), plain.length - max));
	return `${start > 0 ? '…' : ''}${plain.slice(start, start + max).trim()}${start + max < plain.length ? '…' : ''}`;
}
