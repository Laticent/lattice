// A rewrite of the whole document (a lint fix) as the changes in it, for an editor bound to a live session. Sent as one
// replacement of everything, it takes the co-editor's letters that are still on their way out of their place.

/** What turns `was` into `next`: each changed line when both have the same number of lines, else the one stretch that differs. */
export function rewriteLines(was: string, next: string): { from: number; to: number; insert: string }[] {
	const [a, b] = [was.split('\n'), next.split('\n')];
	if (a.length === b.length) {
		let at = 0;
		return a.flatMap((line, i) => {
			const from = at;
			at += line.length + 1;
			return line === b[i] ? [] : [{ from, to: from + line.length, insert: b[i] }];
		});
	}
	const max = Math.min(was.length, next.length);
	let start = 0;
	while (start < max && was[start] === next[start]) start++;
	let end = 0;
	while (end < max - start && was[was.length - 1 - end] === next[next.length - 1 - end]) end++;
	// A character stored as two halves (an emoji) is never cut.
	const low = (s: string, i: number) => (s.charCodeAt(i) & 0xfc00) === 0xdc00;
	if (start > 0 && (low(was, start) || low(next, start))) start--;
	if (end > 0 && (low(was, was.length - end) || low(next, next.length - end))) end--;
	return [{ from: start, to: was.length - end, insert: next.slice(start, next.length - end) }];
}
