/** Where a caret at `head` of `was` belongs in `now`, a later text of the same deck: after the same words before it, else before
 *  the same words after it, else where the two texts part. */
export function sameCaret(was: string, head: number, now: string): number {
	const min = Math.min(was.length, now.length);
	let start = 0;
	while (start < min && was[start] === now[start]) start++;
	if (head <= start) return head;
	const after = was.length - head;
	let end = 0;
	while (end < min - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
	return after <= end ? now.length - after : start;
}
