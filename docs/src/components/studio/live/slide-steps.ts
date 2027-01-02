// What changed in a live deck, as edits of its Markdown: slide by slide, so a caret and a write on their way keep their letter.

import { unsliced } from '@/lib/filo/patch';
import { editOf, type Span } from './text-carry';

/** A slide in the Markdown: its letters start at `from`, and the break above them at `gap`. `cut`: the slide it was cut from. */
export type Place = { id: string; cut?: string; gap: number; from: number; text: string };
/** `steps`: one edit after the other, each placed in the text the ones before it left. `moved`: slides whose letters those take
 *  out in one place and put in at another: where they started, their text, and where they start now. */
export type Change = { steps: Span[]; moved: { from: number; was: string; to: number; text: string }[] };
type Deck = { text: string; slides: Place[] };

/** A slide cut in two holds its second half's letters still: in `was` too it is two then, so those letters stay where they are. */
function halves(was: Place[], now: Place[]): Place[] {
	const known = new Set(was.map((x) => x.id));
	const cuts = now.filter((x) => x.cut && !known.has(x.id));
	return !cuts.length
		? was
		: was.flatMap((x) => {
				const list = [x];
				for (const half of cuts.filter((c) => c.cut === x.id).reverse()) {
					if (!list[0].text.endsWith(half.text)) break;
					const text = list[0].text.slice(0, list[0].text.length - half.text.length);
					const at = x.from + text.length;
					list.splice(0, 1, { ...x, text }, { id: half.id, gap: at, from: at, text: half.text });
				}
				return list;
			});
}

/** Which slides stand still while the others go past them: in the same order, with as many letters as can be. */
function still(was: Place[], now: Place[]): Set<string> {
	const at = new Map(was.map((x, i) => [x.id, i]));
	const both = now.filter((x) => at.has(x.id));
	const order = both.map((x) => at.get(x.id) as number);
	if (order.every((n, k) => !k || n > order[k - 1])) return new Set(both.map((x) => x.id));
	const best: { size: number; before: number }[] = [];
	let last = -1;
	for (const [k, n] of order.entries()) {
		let before = -1;
		for (let j = 0; j < k; j++) if (order[j] < n && (before < 0 || best[j].size > best[before].size)) before = j;
		best.push({ size: both[k].text.length + 1 + (best[before]?.size ?? 0), before });
		if (last < 0 || best[k].size > best[last].size) last = k;
	}
	const out = new Set<string>();
	for (let k = last; k >= 0; k = best[k].before) out.add(both[k].id);
	return out;
}

/** `text` with `edits` made in it, or undefined when they are of another text. */
export const applied = (text: string, edits: readonly Span[]) =>
	edits.reduce<string | undefined>((t, e) => (t === undefined || e.to > t.length ? undefined : t.slice(0, e.from) + e.insert + t.slice(e.to)), text);

/** From `was` to `now`. `edits`: the letters changed inside each slide, where that is known. */
export function stepsBetween(was: Deck, now: Deck, edits?: Map<string, Span[]>): Change {
	const old = halves(was.slides, now.slides);
	const stay = still(old, now.slides);
	const steps: Span[] = [];
	const put = (from: number, to: number, insert: string) => {
		if (to > from || insert) steps.push({ from, to, insert: unsliced(insert) });
	};
	let [i, at] = [0, 0];
	const takeOut = () => {
		for (; i < old.length && !stay.has(old[i].id); i++) put(at, at + old[i].from + old[i].text.length - old[i].gap, '');
	};
	for (const x of now.slides) {
		const gap = now.text.slice(x.gap, x.from);
		if (stay.has(x.id)) {
			takeOut();
			const o = old[i++];
			const above = editOf(was.text.slice(o.gap, o.from), gap);
			if (above) put(at + above.from, at + above.to, above.insert);
			const known = edits?.get(x.id) ?? [];
			const inside = applied(o.text, known) === x.text ? known : [editOf(o.text, x.text)];
			for (const e of inside) if (e) put(at + gap.length + e.from, at + gap.length + e.to, e.insert);
		} else put(at, at, gap + x.text);
		at += gap.length + x.text.length;
	}
	takeOut();
	const gone = new Map(old.filter((x) => !stay.has(x.id)).map((x) => [x.id, x]));
	const moved = now.slides.flatMap((x) => {
		const o = gone.get(x.id);
		return o ? [{ from: o.from, was: o.text, to: x.from, text: x.text }] : [];
	});
	return { steps, moved };
}

/** For each pair of lines, the most that `a` from the one and `b` from the other have in common. */
function keptLines(a: string[], b: string[], same: (i: number, j: number) => boolean): Uint32Array {
	const w = b.length + 1;
	const most = new Uint32Array((a.length + 1) * w);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) most[i * w + j] = same(i, j) ? most[(i + 1) * w + j + 1] + (a[i].trim() ? 4 : 1) : Math.max(most[(i + 1) * w + j], most[i * w + j + 1]);
	}
	return most;
}

/** From `was` to `now`, line by line: what someone else types in another line of the slide stays beside it.
 *  `breaks`: a `---` is the same one in both. Inside one slide it says nothing about which line it was. */
export function lineEdits(was: string, now: string, breaks = false): Span[] {
	const one = editOf(was, now);
	if (!one) return [];
	const [a, b] = [was.split(/(?<=\n)/), now.split(/(?<=\n)/)];
	if (a.length * b.length > 250_000) return [one];
	const same = (i: number, j: number) => a[i] === b[j] && (breaks || !/^---\s*$/.test(a[i]));
	const w = b.length + 1;
	const most = keptLines(a, b, same);
	const out: Span[] = [];
	let [i, j, from, x, y] = [0, 0, 0, '', ''];
	const flush = () => {
		const e = editOf(x, y);
		// Other words, not a changed word: whole lines, so taking them back does not run into the lines beside them.
		const whole = !!e && e.to - e.from > x.length / 2 && e.insert.length > 1;
		if (e) out.push(whole ? { from, to: from + x.length, insert: y } : { from: from + e.from, to: from + e.to, insert: e.insert });
		from += x.length;
		[x, y] = ['', ''];
	};
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && same(i, j)) {
			flush();
			from += a[i++].length;
			j++;
		} else if (j === b.length || (i < a.length && most[(i + 1) * w + j] >= most[i * w + j + 1])) x += a[i++];
		else y += b[j++];
	}
	flush();
	return out;
}
