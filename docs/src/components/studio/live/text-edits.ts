// One text to the next, as an edit of the characters that differ.

import { unsliced } from '@/lib/filo/patch';

/** One replacement: `insert` in place of the characters from `from` to `to`. */
export type Span = { from: number; to: number; insert: string };

const isLowHalf = (s: string, i: number) => (s.charCodeAt(i) & 0xfc00) === 0xdc00;

/** How many characters `a` and `b` share at the start, up to `max`. */
export function sharedStart(a: string, b: string, max: number): number {
	let n = 0;
	while (n < max && a.charCodeAt(n) === b.charCodeAt(n)) n++;
	return n;
}
/** The same at the end. */
export function sharedEnd(a: string, b: string, max: number): number {
	let n = 0;
	while (n < max && a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n)) n++;
	return n;
}
/** `size` characters were put into or taken out of `long` at `p`. The same change can be read further left (`x\n|y\n|` is also
 *  `|x\ny|\n`): where it then starts a line, or `p` when it cannot. */
function lineStart(long: string, p: number, size: number): number {
	let start = p;
	while (start > 0 && long[start - 1] !== '\n' && long[start - 1] === long[start - 1 + size]) start--;
	return start === 0 || long[start - 1] === '\n' ? start : p;
}

/**
 * The one span where `a` and `b` differ, or null when they are equal. Whole lines put in or taken out are read as starting
 * at a line start. A character stored as two halves (an emoji) is never cut. For slides, see `slideSteps`.
 */
export function editOf(a: string, b: string): Span | null {
	if (a === b) return null;
	const min = Math.min(a.length, b.length);
	let p = sharedStart(a, b, min);
	let s = sharedEnd(a, b, min - p);
	if (p + s === min) {
		// Nothing was replaced, only put in or taken out.
		const start = lineStart(a.length > b.length ? a : b, p, Math.abs(a.length - b.length));
		s += p - start;
		p = start;
	}
	if (p > 0 && (isLowHalf(a, p) || isLowHalf(b, p))) p--;
	if (s > 0 && (isLowHalf(a, a.length - s) || isLowHalf(b, b.length - s))) s--;
	return { from: p, to: a.length - s, insert: unsliced(b.slice(p, b.length - s)) }; // the shared text keeps it all session
}
