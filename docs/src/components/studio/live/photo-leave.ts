// Which photos may leave this browser in a live session (#4901).
//
// That the deck names a photo is not enough. Everyone who edits writes in the same deck, so a guest could type names until one fits
// a photo in somebody's Library, and get it. So a browser sends a photo only when its own person brought the name into the deck:
// it was there when they started the session, or they added it. Who wrote a name first decides: what someone else wrote stays
// theirs, also when this person moves the slide, undoes its deletion or lets the AI rewrite it.

/** One change of the deck: `insert` in the place of `before.slice(from, to)`. */
export type DeckChange = { before: string; from: number; to: number; insert: string };

/** How long a name must have stood in the deck. Somebody who types `asset:hero` writes `asset:her` on the way, and that may be
 *  another photo. */
export const SETTLE_MS = 3000;
/** No photo has a longer name; the Library makes names of at most 48 letters. */
const MAX_NAME = 300;

const LETTER = /[a-z0-9._:-]/i;
type Ref = { name: string; from: number; to: number };

/** The photo names of `text` that touch `from` to `to`; `from` and `to` of each are those of the name alone. */
function namesAt(text: string, from: number, to: number): Ref[] {
	let a = from;
	while (a > 0 && from - a < MAX_NAME && LETTER.test(text[a - 1])) a--;
	let b = to;
	while (b < text.length && b - to < MAX_NAME && LETTER.test(text[b])) b++;
	const out: Ref[] = [];
	// Read as `assetNamesIn` reads the deck (media-urls.ts), so a name this misses is one no slide shows.
	for (const m of text.slice(Math.max(0, a - 1), b).matchAll(/\basset:([a-z0-9][a-z0-9._-]*)/gi)) {
		const start = Math.max(0, a - 1) + m.index + 'asset:'.length;
		const name = m[1].replace(/\.+$/, '');
		if (start <= to && start + name.length >= from) out.push({ name: name.toLowerCase(), from: start, to: start + name.length });
	}
	return out;
}

export class PhotoLeave {
	/** Each name, and since when. */
	private readonly mine = new Map<string, number>();
	private readonly theirs = new Map<string, number>();

	/** `mine`: the names in the deck of the person who starts the session. `theirs`: those in a deck that somebody shares. */
	constructor(start: { mine?: readonly string[]; theirs?: readonly string[] }) {
		for (const n of start.mine ?? []) this.mine.set(n.toLowerCase(), Number.NEGATIVE_INFINITY);
		for (const n of start.theirs ?? []) if (!this.mine.has(n.toLowerCase())) this.theirs.set(n.toLowerCase(), Number.NEGATIVE_INFINITY);
	}

	/** The deck changed, by this person here (`self`), by their Undo or Redo, or by someone else. An Undo can bring back letters that
	 *  somebody else wrote, so it makes no name this person's. */
	changed({ before, from, to, insert }: DeckChange, by: 'self' | 'undo' | 'other', now: number): void {
		// The change with its surroundings is enough, however long the deck is. All places below count from `at`.
		const near = MAX_NAME + 10;
		const at = Math.max(0, from - near);
		const [start, oldEnd, end] = [from - at, to - at, from - at + insert.length];
		const old = namesAt(before.slice(at, to + near), start, oldEnd);
		const fresh = namesAt(before.slice(at, from) + insert + before.slice(to, to + near), start, end);
		const written = old.filter((o) => this.mine.has(o.name));
		for (const o of old) if (!fresh.some((r) => r.name === o.name) && (fresh.length || o.from < start)) this.passedBy(o.name, by, now);
		for (const r of fresh) {
			if (this.theirs.has(r.name) || this.mine.has(r.name)) continue;
			// What stood there before and is part of the name now must be this person's as well.
			const head = r.from >= start || written.some((o) => o.from === r.from);
			const tail = r.to <= end || written.some((o) => o.from <= oldEnd && o.to === r.to - end + oldEnd);
			(by === 'self' && head && tail ? this.mine : this.theirs).set(r.name, now);
		}
	}

	/** `name` gave way to another. If it stood there for a moment only, it was never in the deck. What someone else wrote is forgotten
	 *  only when they change it themselves. (A name that is taken out whole stays known: Undo brings it back.) */
	private passedBy(name: string, by: 'self' | 'undo' | 'other', now: number): void {
		for (const names of by === 'other' ? [this.mine, this.theirs] : [this.mine]) if (now - (names.get(name) ?? Number.NEGATIVE_INFINITY) < SETTLE_MS) names.delete(name);
	}

	/** This person picked the photo itself from their Library, so it is theirs to share, whoever wrote the name before. */
	picked(name: string, now: number): void {
		this.theirs.delete(name.toLowerCase());
		this.mine.set(name.toLowerCase(), now);
	}

	/** May this person's photo `name` go to the others? `used`: the names in the deck now. */
	may(name: string, used: ReadonlySet<string>, now: number): boolean {
		const since = this.mine.get(name.toLowerCase());
		return since !== undefined && used.has(name.toLowerCase()) && now - since >= SETTLE_MS;
	}

	/** What a reload must not forget: without it, everything in the deck would count as this person's. */
	saved(): { mine: string[]; theirs: string[] } {
		return { mine: [...this.mine.keys()], theirs: [...this.theirs.keys()] };
	}
}
