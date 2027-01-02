/**
 * A deck's shared document: the Yjs half of the deck format (design §6.4, "Markdown plus Yjs update files").
 * Pure: no vault, no clock, no storage. The Studio's deck store (`components/studio/deck-vault.ts`) reads and
 * writes the files; this module only builds, merges and diffs documents.
 *
 * WHAT IS HERE, and the spike finding each rule rests on (spike #3443, Node 22, yjs 13.6.33):
 *   · `localSave`: a tab's save is a THREE-WAY merge against the text that tab last loaded, never a diff
 *     against the doc's current text (finding 3: the naive save lost newer text in 296 of 300 trials).
 *   · `loadDoc`: after every `applyUpdate`, check `pendingStructs` / `pendingDs`. An update made against a
 *     base with new history (`.feybon/` rebuilt from `deck.md`) sits pending with no error and no text
 *     change (finding 2b-ii), so the loader sets it aside and says so.
 *   · `adoptOutside`: an edit made outside Feybon is applied on a FORK at the chained base's Yjs state, as a
 *     synthetic client named by the edit's revision, and only the fork's delta reaches the live doc. Applied
 *     straight onto a live doc with unsynced local edits, 11 of 200 trials diverged for good (2c-ii); the fork
 *     passed 200 of 200 (2c-iii).
 *   · `pageClient`: a new client id each time a page opens a deck's doc (#4617). One id per tab slot, reused by the next
 *     page, gave two edits the same item ids when a page closed before its save landed; one of them was then lost.
 *   · `clientIdFor`: the same id from the same key, for an edit several devices make alike (an outside edit, a deck's
 *     first version), so its text appears once.
 *
 * Every doc keeps its history (`gc: false`): forking at a past state needs it, and §6.4 trims nothing.
 */
import * as Y from 'yjs';
import { unsliced } from '../filo/patch';
import { bothTyped, cutsId, diffOf, idFor, markId, newPageId, oneIsMore, type Step, sameStretch, stepped, stepsOf } from './text-steps';

/** The deck's text. */
export const DECK_TEXT = 'source';
/** One entry for each step played that only took out (`cutsId`). */
const DECK_CUTS = 'cuts';

/** A client id for one opening of one doc: random, from 2^32 to 2^53, so never one of `clientIdFor`'s 30-bit ids. Never
 *  stored or used again. Each one that edits stays in the deck's stamp for good, 16 to 22 bytes (#4617). */
export const pageClient = newPageId;

/** A 30-bit client id from a key: FNV-1a, never 0. Deterministic, so two devices adopting the same outside revision
 *  create the same items (2c-i). */
export function clientIdFor(key: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < key.length; i++) {
		h ^= key.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0 & 0x3fffffff) || 1;
}

export function deckDoc(clientID: number): Y.Doc {
	const doc = new Y.Doc({ gc: false });
	doc.clientID = clientID;
	return doc;
}

export const docText = (doc: Y.Doc): string => doc.getText(DECK_TEXT).toString();

/** True when the doc holds structs or deletes it could not place: an update made against history it lacks. */
export function hasPending(doc: Y.Doc): boolean {
	return doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
}

// ── Minimal line diffs ──────────────────────────────────────────────────────────────────────────────────────
// Lines are joined by '\n'; every line but the last owns its trailing '\n'. A minimal diff keeps history small:
// delete-all plus insert measured 5.9 times bigger (spike 2e).

/**
 * Turn `ytext` from `from` into `to` with a minimal line diff. Throws when `ytext` is not at `from`.
 *
 * A run of added lines goes in as ONE insert. Inserting them line by line made Yjs walk the text once per line, so
 * a deck's first base (writeGenesis: every line added) cost the square of its size: about 3 s for 1,000 slides on a
 * desktop. The bytes are the same either way. Each line of a line-by-line run lands right after the line before it
 * and before the same next live item (`YText.insert` steps over tombstones before it places text), and Yjs merges a
 * client's items with those origins into one. So a device on the old code and one on this code still write
 * byte-identical bases, which sync merges as one. deck-doc.test.ts compares the bytes on random diffs; it would also
 * catch a Yjs upgrade that changed this.
 *
 * What goes in is `unsliced`: the doc keeps the string it is given, so each saved edit held one more deck for as long as
 * the doc was open (#4609).
 */
export function applyLineDiff(ytext: Y.Text, from: string, to: string): void {
	if (ytext.toString() !== from) throw new Error('applyLineDiff: the text is not at `from`');
	if (from === to) return;
	const ops = diffOf(from.split('\n'), to.split('\n'));
	const total = from.split('\n').length;
	let pos = 0;
	let srcLine = 0;
	// Added lines waiting to go in at `pos`. srcLine does not move during a run of adds, so every line in it has the
	// same shape (a trailing or a leading newline), and the run is their concatenation.
	let run = '';
	const flush = () => {
		if (!run) return;
		ytext.insert(pos, unsliced(run));
		pos += run.length;
		run = '';
	};
	for (const [op, line] of ops) {
		if (op !== '+') flush();
		if (op === '=') {
			pos += line.length + (srcLine < total - 1 ? 1 : 0);
			srcLine++;
		} else if (op === '-') {
			const last = srcLine === total - 1;
			if (last && pos > 0) {
				ytext.delete(pos - 1, line.length + 1); // the '\n' before the last line goes with it
				pos -= 1;
			} else ytext.delete(pos, line.length + (last ? 0 : 1));
			srcLine++;
		} else run += srcLine === total ? `\n${line}` : `${line}\n`;
	}
	flush();
	spliceTo(ytext, to);
}

/** A page's own edit: only the letters that changed (`stepsOf`). An edit from outside keeps to `applyLineDiff`: two devices, perhaps
 *  on two versions of the code, must make the same letters of it. */
export function applyEdit(ytext: Y.Text, from: string, to: string): void {
	if (ytext.toString() !== from) throw new Error('applyEdit: the text is not at `from`');
	const doc = ytext.doc as Y.Doc;
	const by = doc.clientID;
	const mark = markId(by);
	let text = from;
	doc.transact((tr) => {
		for (const [at, out, add] of stepsOf(from, to)) {
			if (add && !text && mark !== null) markEmpty(tr, ytext, mark);
			doc.clientID = idFor(by, add);
			const starts = !at || text[at - 1] === '\n';
			if (add && ((starts && text) || !insertBehind(tr, ytext, at, add))) ytext.insert(at, unsliced(add));
			const gone = text.slice(at, at + out);
			const last = at + out === text.length;
			if (mark !== null && !add && gone && (starts ? last || gone.endsWith('\n') : last && gone[0] === '\n')) {
				doc.clientID = mark;
				// From the last to the first, so the places before stay.
				for (let i = gone.length; i; i--) {
					if (gone[i - 1] !== '\n' && (!starts || i < gone.length)) continue; // the deck's last line has no break
					if (!insertBehind(tr, ytext, at + i, LINE_WENT)) ytext.insert(at + i, LINE_WENT);
					ytext.delete(at + i, 1);
				}
			}
			if (out) ytext.delete(at + add.length, out);
			text = stepped(text, [at, out, add]);
		}
	});
	doc.clientID = by;
}
/** Behind the break of a line that was taken out whole: a letter put in and taken out again, so no text shows it. What another
 *  page typed in that line meanwhile gets a break of its own there (`joinedIn`): nothing else tells it from a person's own join. */
const LINE_WENT = '\0';
const isMark = (i: Y.Item): boolean => i.deleted && i.content instanceof Y.ContentString && i.content.str === LINE_WENT;
/** On an emptied deck every page types behind a mark, so what two of them type there is told apart. */
function markEmpty(tr: Y.Transaction, ytext: Y.Text, by: number): void {
	let last = ytext._start;
	while (last?.right) last = last.right;
	if (!last || isMark(last)) return;
	putBehind(tr, ytext, last, by, LINE_WENT);
	ytext._searchMarker = [];
	ytext.delete(0, 1);
}
/** Insert right behind the letter it was typed after. Yjs steps over the letters that are gone first, and a line can have gone
 *  there: what goes on in the line above it would be on the line below. False when there are none. */
function insertBehind(tr: Y.Transaction, ytext: Y.Text, at: number, add: string): boolean {
	let seen = 0;
	let left = ytext._start;
	// On an emptied deck, behind all that went: there it stands alone, as on a new one.
	if (!ytext.length) while (left?.right) left = left.right;
	else for (; left; left = left.right) if (!left.deleted && (seen += left.length) >= at) break;
	if (!left || seen !== at || (ytext.length ? !left.right?.deleted : !isMark(left))) return false;
	putBehind(tr, ytext, left, tr.doc.clientID, unsliced(add));
	ytext._searchMarker = []; // the places Yjs remembers in the text are older than this letter
	return true;
}
const putBehind = (tr: Y.Transaction, ytext: Y.Text, left: Y.Item, by: number, add: string) =>
	new Y.Item(Y.createID(by, Y.getState(tr.doc.store, by)), left, left.lastId, left.right, left.right?.id ?? null, ytext, null, new Y.ContentString(add)).integrate(tr, 0);

/** Bring `ytext` to `to` with one character splice: the line diff's trailing-line edge cases. Always exact. */
export function spliceTo(ytext: Y.Text, to: string): void {
	const cur = ytext.toString();
	if (cur === to) return;
	let p = 0;
	while (p < cur.length && p < to.length && cur[p] === to[p]) p++;
	let q = 0;
	while (q < cur.length - p && q < to.length - p && cur[cur.length - 1 - q] === to[to.length - 1 - q]) q++;
	ytext.delete(p, cur.length - p - q);
	ytext.insert(p, unsliced(to.slice(p, to.length - q)));
}

// ── Loading ─────────────────────────────────────────────────────────────────────────────────────────────────

export type LoadedDoc = {
	doc: Y.Doc;
	/** Lines that ran together in the base already (`partLines`). */
	joined: Joined;
	/** Updates that could not be placed (they were made against history this doc lacks), by name. Their files
	 *  are kept; `deck.md` carries their text, and the caller adopts it (finding 2b-ii). */
	pending: string[];
};

/** The client id a doc loads under: it makes no items, and loading under it keeps Yjs from seeing the slot's own id
 *  arrive in a "remote" update, which makes Yjs pick a random id (the inversion review's finding). */
const LOADING_CLIENT = 0x3fffffff;

/**
 * Build a deck's doc from its base and update files. Order does not matter: the vault lists files by path, which is
 * not causal order (`dev-10` before `dev-9`, `pending/` before `updates/`), and Yjs parks an early update until what
 * it depends on arrives. So every file is applied first, and only what is STILL unplaceable after all of them counts
 * as made against history this doc lacks (finding 2b-ii). Those are found by adding the files back in rounds until a
 * round makes no progress, and the doc is rebuilt without them. An update applied twice is a no-op.
 *
 * Two files can each need the other: windows that type in turn write them (#4696), and no round places either. Merged into one
 * update first, they place. So what the rounds leave is tried merged, less what still does not fit, until it all does. The
 * rounds come first: where one client wrote two histories, the files they place keep their clocks, and never give way.
 *
 * Pass a new `clientID` (`pageClient`). When something was set aside the doc gets another new one: a set-aside file may
 * hold clocks of an id used before, and reusing them for new text would put two items under one id.
 */
export function loadDoc(clientID: number, base: Uint8Array | null, updates: readonly { name: string; bytes: Uint8Array }[]): LoadedDoc {
	const of = (parts: Uint8Array[]) => {
		const d = deckDoc(LOADING_CLIENT);
		for (const u of parts) Y.applyUpdate(d, u);
		return d;
	};
	const root = base ? [base] : [];
	const from = of(root);
	if (hasPending(from)) throw new Error('the deck base is not a whole document');
	let doc = of([...root, ...updates.map((u) => u.bytes)]);
	const pending: string[] = [];
	if (hasPending(doc)) {
		const good: Uint8Array[] = [...root];
		let rest = [...updates];
		for (let progress = true; progress && rest.length; ) {
			progress = false;
			const next: typeof rest = [];
			for (const u of rest) {
				const probe = of([...good, u.bytes]);
				if (hasPending(probe)) next.push(u);
				else {
					good.push(u.bytes);
					progress = true;
				}
			}
			rest = next;
		}
		while (rest.length > 1) {
			const knot = Y.mergeUpdates(rest.map((u) => u.bytes));
			const tried = of([...good, knot]);
			if (!hasPending(tried)) {
				good.push(knot);
				rest = [];
				break;
			}
			tried.store.pendingStructs = null;
			tried.store.pendingDs = null;
			const placed = Y.encodeStateAsUpdate(tried);
			const fits = rest.filter((u) => !hasPending(of([placed, u.bytes])));
			if (fits.length === rest.length) break; // two histories of one client: set them all aside
			pending.push(...rest.filter((u) => !fits.includes(u)).map((u) => u.name));
			rest = fits;
		}
		pending.push(...rest.map((u) => u.name));
		doc = of(good);
	}
	doc.clientID = pending.length ? pageClient() : clientID;
	return { doc, joined: joinedIn(from), pending };
}

// ── Saving ──────────────────────────────────────────────────────────────────────────────────────────────────

export type SaveResult = {
	/** The doc's text after the save: `newText` unless another tab or device changed the doc since `baseText`. */
	merged: string;
	/** The update this save made, or null when it changed nothing. */
	delta: Uint8Array | null;
};

/**
 * A tab's save. `baseText` is the text this tab last loaded from the doc; `newText` is what the author has now.
 * When the doc moved on meanwhile (another tab saved), the tab's edits are merged three-way onto the doc's
 * current text, so a stale tab, a checkpoint restore or an AI apply never deletes newer text (§6.4).
 * The edit is made as the doc's own client id, which belongs to this tab alone.
 */
export function localSave(doc: Y.Doc, baseText: string, newText: string): SaveResult {
	const cur = docText(doc);
	const merged = cur === baseText ? newText : bothTyped(baseText, cur, newText);
	if (merged === cur) return { merged, delta: null };
	return { merged, delta: changeOf(doc, () => applyEdit(doc.getText(DECK_TEXT), cur, merged)) };
}

/** What `fn` changes in `doc`, as the update Yjs reports for it; null when nothing. `encodeStateAsUpdate(doc, sv)` would
 *  also carry every delete the doc has ever seen. */
function changeOf(doc: Y.Doc, fn: (tr: Y.Transaction) => void, local = true): Uint8Array | null {
	let delta: Uint8Array | null = null;
	const take = (update: Uint8Array) => {
		delta = update;
	};
	doc.on('update', take);
	Y.transact(doc, fn, null, local);
	doc.off('update', take);
	return delta;
}

/** Apply another page's update: `delta` is what it changed here, null when `doc` held all of it. */
export const applied = (doc: Y.Doc, update: Uint8Array): { delta: Uint8Array | null } => ({ delta: changeOf(doc, () => Y.applyUpdate(doc, update)) });

/**
 * Apply another page's update as `applied` does, and put a line break wherever the merge ran two lines together (`joinedIn`): both
 * typed on one empty line, or letters are left on a line that one of them took out. The break's id is made from the two it is put
 * between, so pages that know the same make the same one.
 */
export function appliedApart(doc: Y.Doc, update: Uint8Array): Uint8Array[] {
	const had = joinedIn(doc);
	const { delta } = applied(doc, update);
	return delta ? [delta, ...partLines(doc, had)] : [];
}
/** The breaks `appliedApart` puts in, where two lines run together in `doc` that did not in `had`. A merge joins them with letters,
 *  or by taking the break between them out. */
export function partLines(doc: Y.Doc, had: Joined): Uint8Array[] {
	const breaks: Uint8Array[] = [];
	for (const [key, p] of joinedIn(doc)) {
		if (had.has(key)) continue;
		// Right behind the line's last letter, ahead of what was deleted there: Yjs brings pages together only when an item names
		// the two it was put between. A page can know of less that was deleted. So the id is made from the same two: the same id
		// never stands for two places, and at worst two breaks stand side by side.
		const right = p.right;
		const by = (isMark(p) ? BREAKS_BELOW : BREAKS) + clientIdFor(`break:${p.lastId.client}:${p.lastId.clock}:${right?.id.client}:${right?.id.clock}`);
		if (Y.getState(doc.store, by)) continue;
		// As an edit that came in, so Yjs drops the places it remembers in the text.
		const put = changeOf(doc, (tr) => putBehind(tr, doc.getText(DECK_TEXT), p, by, '\n'), false);
		if (put) breaks.push(put);
	}
	return breaks;
}
/** Above other ids: what still comes in for the line ahead lands before the break. */
const BREAKS = Number.MAX_SAFE_INTEGER - 2 ** 30;
/** Below them: behind a mark, what still comes in is for the line below. */
const BREAKS_BELOW = 2 ** 31;
/** Whether a merge put `i` in, between two lines (`partLines`). */
const isBreak = ({ client }: Y.ID): boolean => client >= BREAKS || (client >= BREAKS_BELOW && client < BREAKS_BELOW + 2 ** 30);
const stringOf = (i: Y.Item): string => (!i.deleted && i.content instanceof Y.ContentString ? i.content.str : '');
/** Whether what was typed right behind `id` began a line. */
function lineStart(doc: Y.Doc, id: Y.ID | null): boolean {
	const at = id && Y.getItem(doc.store, id);
	return !at || (at.content instanceof Y.ContentString && '\n\0'.includes(at.content.str[id.clock - at.id.clock]));
}
/** Whether `item` began a line with nothing after it when it was typed: an empty last line, or a deck with nothing in it. */
const atEnd = (doc: Y.Doc, item: Y.Item): boolean => !item.rightOrigin && lineStart(doc, item.origin);
/** Whether `b` right behind `a` goes on in its line. */
const meet = (a: string, b: string): boolean => !a.endsWith('\n') && !b.startsWith('\n');
/** How many line breaks went with `item`. */
const breaksIn = ({ content }: Y.Item): number => (content instanceof Y.ContentString ? content.str.split('\n').length - 1 : 0);
/** Where two runs of letters stand on one line: the first of the two, by the letters that meet. */
export type Joined = ReadonlyMap<string, Y.Item>;
export function joinedIn(doc: Y.Doc): Joined {
	const joined = new Map<string, Y.Item>();
	let p: Y.Item | null = null; // the last item with letters in it
	let head: Y.Item | null = null; // the last one typed at an end of the text
	let open: Y.Item | null = null; // the mark behind a line that went, while letters are left on it
	const close = () => {
		if (open) joined.set(`${open.id.client}:${open.id.clock}`, open);
		open = null;
	};
	let live = false; // whether letters are left since the last break, there or gone
	let left = false; // the same for the line which that break ended
	const gone = (i: Y.Item) => {
		const breaks = breaksIn(i);
		if ((left || live) && isMark(i)) open = i;
		if (breaks) [left, live] = [live && breaks === 1, false];
	};
	for (let i = doc.getText(DECK_TEXT)._start; i; i = i.right) {
		const s = stringOf(i);
		if (!s) {
			gone(i);
			continue;
		}
		close();
		live = !s.endsWith('\n');
		const starts = atEnd(doc, i);
		if (p && starts && head && Y.compareIDs(i.origin, head.origin) && meet(stringOf(p), s)) joined.set(`${p.id.client}:${p.lastId.clock}:${i.id.client}:${i.id.clock}`, p);
		if (starts) head = i;
		p = i;
	}
	return joined;
}

/** Apply `update` to `doc`, and the text `doc` had, less the letters `update` both puts in and takes out. */
export function lessTakenBack(doc: Y.Doc, update: Uint8Array): string {
	const was = Y.snapshot(doc);
	// Its own letters, from where they start in it: who typed it can have saved others before.
	const own = Y.parseUpdateMeta(update).from;
	Y.applyUpdate(doc, update);
	const now = Y.snapshot(doc);
	const parts = doc.transact((t) => {
		// Letters typed on in one go are one item: part it where the update's begin. Yjs joins it again after.
		for (const [client, clock] of own) if ((now.sv.get(client) ?? 0) > clock) Y.getItemCleanStart(t, Y.createID(client, clock));
		return doc.getText(DECK_TEXT).toDelta(now, was, (type, id) => ({ type, own: id.clock >= (own.get(id.client) ?? Number.POSITIVE_INFINITY) })) as { insert: string; attributes?: { ychange?: { type: 'added' | 'removed'; own: boolean } } }[];
	});
	return parts.map(({ insert, attributes: a }) => (a?.ychange && (a.ychange.type === 'added' || a.ychange.own) ? '' : insert)).join('');
}

/**
 * One change made in two tabs at once, each before it had the other's (one live session open in both, one Replace all in each), is
 * there once: of what `update` put in, and what others put in at the very same place without knowing it, whole lines or a whole
 * change that are the same go in one of the two. A change is what was put in at first: a copy that was typed in since stays, and
 * the other one goes. What it took out, or null. The rest keeps its order, so nothing else moves.
 */
export function onlyOnce(doc: Y.Doc, update: Uint8Array): Uint8Array | null {
	const { from, to } = Y.parseUpdateMeta(update);
	const isOwn = (id: Y.ID | null) => !!id && !isBreak(id) && id.clock >= (from.get(id.client) ?? Number.POSITIVE_INFINITY) && id.clock < (to.get(id.client) ?? 0);
	const text = doc.getText(DECK_TEXT);
	const cut = changeOf(doc, (tr) => {
		for (const [client, clock] of from) if (Y.getState(doc.store, client) > clock) Y.getItemCleanStart(tr, Y.createID(client, clock));
		/** Letters side by side, `at` a place in the text; `first`: what was put in there before any was typed in between, and `places`: where
		 *  that is. */
		type Run = { items: Y.Item[]; at: number; text: string; first: string; places: [at: number, length: number][] };
		const runOf = (items: Y.Item[], at: number): Run => {
			const here = new Set(items);
			const has = (id: Y.ID | null) => !!id && here.has(Y.getItem(doc.store, id));
			const run: Run = { items, at, text: '', first: '', places: [] };
			for (const i of items) {
				const s = stringOf(i);
				if (!has(i.rightOrigin)) {
					run.first += s;
					run.places.push([at + run.text.length, s.length]);
				}
				run.text += s;
			}
			return run;
		};
		const runs: Run[] = [];
		let own: Y.Item[] = [];
		let at = 0;
		const end = () => {
			if (own.length) runs.push(runOf(own, at - own.reduce((n, i) => n + stringOf(i).length, 0)));
			own = [];
		};
		for (let i = text._start; i; i = i.right) {
			const s = stringOf(i);
			if (!s) continue;
			if (isOwn(i.id)) own.push(i);
			else end();
			at += s.length;
		}
		end();
		/** What `client` put in from `clock` on, `length` letters; what was typed in between is not in it. */
		const putIn = ({ client, clock }: Y.ID, length: number): string => {
			let s = '';
			for (let at = clock; at < clock + length && at < Y.getState(doc.store, client); ) {
				const i = Y.getItem(doc.store, Y.createID(client, at));
				s += ((i.content as { str?: string }).str ?? '\0').slice(at - i.id.clock);
				at = i.id.clock + i.length;
			}
			return s.slice(0, length);
		};
		/** The place `i` was put in at, on its `side`; and the letter of `i` that is next to what stands on its other side. */
		const edgeOf = (i: Y.Item, side: 'left' | 'right') => (side === 'left' ? i.origin : i.rightOrigin);
		const endOf = (i: Y.Item, side: 'left' | 'right') => (side === 'left' ? i.lastId : i.id);
		/** Where what was typed next to `gone` stands, seen to `side`, when `gone` went as the second of two: next to the other copy, the same
		 *  letters put in at the same place, or where both were put in when that one is on the other side. Undefined when it is no copy. */
		const standsAt = (gone: Y.Item, side: 'left' | 'right'): Y.ID | null | undefined => {
			const letters = gone.deleted && (gone.content as { str?: string }).str;
			if (!letters) return undefined;
			for (const way of ['left', 'right'] as const) {
				for (let i = gone[way]; i && !Y.compareIDs(endOf(i, way), edgeOf(gone, way)); i = i[way]) {
					if (isOwn(i.id) || !Y.compareIDs(i.origin, gone.origin) || !Y.compareIDs(i.rightOrigin, gone.rightOrigin) || putIn(i.id, gone.length) !== letters) continue;
					if (way !== side) return edgeOf(gone, side);
					return side === 'right' ? i.id : Y.getItemCleanEnd(tr, doc.store, Y.createID(i.id.client, i.id.clock + gone.length - 1)).lastId;
				}
			}
			return undefined;
		};
		/** What others put in next to `run` that it was typed without, and the break a merge put between them. */
		const beside = ({ items, at, text }: Run, side: 'left' | 'right'): { theirs: Run; between: Run['places'] } => {
			const start = side === 'left' ? items[0] : (items.at(-1) as Y.Item);
			let stop: Y.ID | null | undefined = edgeOf(start, side);
			const found: Y.Item[] = [];
			let parted = 0;
			for (let i = start[side]; i; i = i[side]) {
				if (Y.compareIDs(endOf(i, side), stop)) stop = standsAt(i, side);
				if (stop === undefined) break;
				if (!stringOf(i)) continue; // a mark, or letters that went
				if (isBreak(i.id) && !found.length) parted = 1;
				else if ([i.id, i.origin, i.rightOrigin].some(isOwn)) break;
				else found.push(i);
			}
			if (side === 'left') found.reverse();
			const length = found.reduce((n, i) => n + stringOf(i).length, 0);
			const [from, gap] = side === 'left' ? [at - parted - length, at - parted] : [at + text.length + parted, at + text.length];
			return { theirs: runOf(found, from), between: parted ? [[gap, 1]] : [] };
		};
		const cuts: [at: number, length: number][] = [];
		for (const run of runs) {
			for (const side of ['left', 'right'] as const) {
				const { theirs, between } = beside(run, side);
				const more = oneIsMore(run.text, theirs.text);
				const { length, from: end } = more ? { length: more, from: 'start' } : sameStretch(run.text, theirs.text);
				if (theirs.first === run.first && length <= run.first.length) {
					cuts.push(...(theirs.text === theirs.first && run.text !== run.first ? theirs : run).places, ...between);
					break;
				}
				if (!length) continue;
				// Of the same start the later one goes, of the same end the earlier: what is left of both stays in its order.
				const { at, text } = length === run.text.length || (end === 'start') === (side === 'left') ? run : theirs;
				cuts.push([end === 'start' ? at : at + text.length - length, length], ...(length === text.length ? between : []));
				break;
			}
		}
		for (const [p, n] of cuts.sort((a, b) => b[0] - a[0])) text.delete(p, n);
	});
	// Once more: what is next to it now can be another page's copy of what is left.
	const more = cut && onlyOnce(doc, update);
	return more ? Y.mergeUpdates([cut, more]) : cut;
}

/** Whether `doc` holds everything `update` was typed on. Tried on a copy: an update that does not fit stays parked in a doc. */
export function fits(doc: Y.Doc, update: Uint8Array): boolean {
	const copy = deckDoc(LOADING_CLIENT);
	Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
	Y.applyUpdate(copy, update);
	return !hasPending(copy);
}

/**
 * A deck's first version, as one base: `first` (the text it started from), then `text` when the person had changed it.
 * Both steps are named by their texts, so every tab and device that starts from the same text makes the same items, and
 * sync merges them as one (the vault inversion review's finding 2; #4660). An empty one has a letter too, put in and taken
 * out: what is typed on it hangs on that letter, so it fits this deck and no other with the same id.
 */
export function firstVersion(id: string, first: { text: string; sha: string }, next: { text: string; sha: string }): Uint8Array {
	const doc = deckDoc(clientIdFor(`genesis:${id}:${first.sha}`));
	// `applyLineDiff`, as every version has written it: two devices must make the same letters of one text.
	const save = (from: string, to: string) => doc.transact(() => applyLineDiff(doc.getText(DECK_TEXT), from, to));
	save('', first.text || '\n');
	if (!first.text) save('\n', '');
	if (next.text !== first.text) {
		doc.clientID = clientIdFor(`edited:${id}:${first.sha}:${next.sha}`);
		save(first.text, next.text);
	}
	return encodeDoc(doc);
}

/** The doc's state as a compact snapshot (state vector plus delete set): the `deck.md` stamp's sidecar (§6.4). */
export function headOf(doc: Y.Doc): Uint8Array {
	return Y.encodeSnapshot(Y.snapshot(doc));
}

/** How far each page's letters go in `head`. */
export const clocksAt = (head: Uint8Array): Map<number, number> => Y.decodeSnapshot(head).sv;

/** The text the doc had at `head`, or null when the doc does not hold that state. */
export function textAt(doc: Y.Doc, head: Uint8Array): string | null {
	const fork = forkAt(doc, head, 1);
	return fork ? docText(fork) : null;
}

function forkAt(doc: Y.Doc, head: Uint8Array, clientID: number): Y.Doc | null {
	let snap: Y.Snapshot;
	try {
		snap = Y.decodeSnapshot(head);
	} catch {
		return null;
	}
	// The doc must hold every struct the snapshot names, or the fork would be missing text without saying so.
	const have = Y.decodeStateVector(Y.encodeStateVector(doc));
	for (const [client, clock] of snap.sv) if ((have.get(client) ?? 0) < clock) return null;
	const fork = deckDoc(clientID);
	return Y.createDocFromSnapshot(doc, snap, fork);
}

/**
 * Adopt an edit made outside Feybon: `deck.md` changed, and `head` is the stamp of the doc state it was last
 * written from (the chained base). The diff from that state's text to `outsideText` is made on a fork at that
 * state, as a synthetic client named by `revisionKey`, and only the fork's delta reaches `doc`. Two devices
 * adopting the same revision create the same items, so the text appears once (2c-i), and local edits made
 * since the base are kept (2c-iii).
 *
 * Returns null when `doc` does not hold the base state (a rebuilt `.feybon/`); the caller then merges three-way
 * on text alone.
 */
export const adoptOutside = (doc: Y.Doc, head: Uint8Array, outsideText: string, revisionKey: string): SaveResult | null => adoptChain(doc, head, [{ text: outsideText, key: revisionKey }]);

/** What a page typed before it had the deck's doc (studio/typed-early.ts): its steps, in order, under one client id. */
export type StepRun = { by: number; steps: readonly Step[] };
/**
 * The update `runs` make on the state `head`, or null when `doc` does not hold it. The letters' ids come from the runs alone,
 * so whoever plays them, and however often, makes the same letters; a run with more steps at its end makes the same ones and
 * then its new ones. `view`: the steps were typed on a text that was behind `head`, which is that state's text after this step.
 * They go in as a save from a stale tab does, and what the page did not show stays.
 */
export function playSteps(doc: Y.Doc, head: Uint8Array, runs: readonly StepRun[], view: readonly Step[] = []): Uint8Array | null {
	const fork = forkAt(doc, head, 1);
	if (!fork) return null;
	const sv = Y.encodeStateVector(fork);
	let shown = view.reduce(stepped, docText(fork));
	for (const { by, steps } of runs) {
		fork.clientID = by;
		for (const step of steps) {
			const next = stepped(shown, step);
			localSave(fork, shown, next);
			shown = next;
			const cuts = step[2] ? null : cutsId(by);
			if (cuts === null) continue;
			fork.clientID = cuts;
			fork.getArray(DECK_CUTS).push([0]);
			fork.clientID = by;
		}
	}
	return Y.encodeStateAsUpdate(fork, sv);
}

/**
 * Adopt a run of outside edits in order (sync, §6.4 "A chained base"): each step's diff base is the step before it, on a
 * fork at that step's state, as a synthetic client named by the step's key (the Drive revision). So a second outside edit
 * never re-applies the first, and two devices walking the same revisions make the same items. Returns null when `doc`
 * does not hold `head`.
 */
export function adoptChain(doc: Y.Doc, head: Uint8Array, steps: readonly { text: string; key: string }[]): SaveResult | null {
	let base = head;
	const deltas: Uint8Array[] = [];
	for (const step of steps) {
		const fork = forkAt(doc, base, clientIdFor(`outside:${step.key}`));
		if (!fork) return deltas.length ? { merged: docText(doc), delta: Y.mergeUpdates(deltas) } : null;
		const baseText = docText(fork);
		if (baseText !== step.text) {
			const sv = Y.encodeStateVector(fork);
			fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), baseText, step.text));
			const delta = Y.encodeStateAsUpdate(fork, sv);
			deltas.push(delta, ...appliedApart(doc, delta).slice(1));
		}
		base = headOf(fork);
	}
	return { merged: docText(doc), delta: deltas.length ? Y.mergeUpdates(deltas) : null };
}

/**
 * Compaction (§6.4, Compaction and files): one base from every base and update file, merged losslessly
 * (`Y.mergeUpdates`, which trims nothing). An update that would sit pending on the merged history (made against a base
 * this device lacks, finding 2b-ii) is left out and keeps its file, so the base is always a whole document.
 * `absorbed` names the update files the base holds, text included; only those may be deleted, and only after the base is
 * read back. Null when the merge would not load again, or would lose an old base's text: write and delete nothing then.
 */
export function compactDoc(bases: readonly Uint8Array[], updates: readonly { name: string; bytes: Uint8Array }[]): { base: Uint8Array; absorbed: string[] } | null {
	const { pending } = loadDoc(LOADING_CLIENT, bases.length ? Y.mergeUpdates([...bases]) : null, updates);
	const left = new Set(pending);
	const kept = updates.filter((u) => !left.has(u.name));
	const base = Y.mergeUpdates([...bases, ...kept.map((u) => u.bytes)]);
	const whole = () => {
		const d = deckDoc(LOADING_CLIENT);
		Y.applyUpdate(d, base);
		return d;
	};
	let doc = whole();
	if (hasPending(doc)) return null;
	// Where one client wrote two histories, a merge keeps one of two texts under the same clock: the other file stays.
	const has = (u: Uint8Array) => {
		const before = Y.snapshot(doc);
		Y.applyUpdate(doc, u);
		if (!hasPending(doc) && Y.equalSnapshots(before, Y.snapshot(doc))) return true;
		doc = whole();
		return false;
	};
	const written = writing(base);
	if (bases.some((b) => !wroteAll(written, b))) return null; // every old base goes, so the new one must have it all
	return { base, absorbed: kept.filter((u) => has(u.bytes) && wroteAll(written, u.bytes)).map((u) => u.name) };
}

/** Whether `doc` has every item `other` has: false when `other` stands on a history `doc` does not share. */
export function covers(doc: Y.Doc, other: Y.Doc): boolean {
	const have = Y.decodeStateVector(Y.encodeStateVector(doc));
	for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(other))) if ((have.get(client) ?? 0) < clock) return false;
	return true;
}

/** How far each page's edits go in `update`: client id to clock. */
export const clocksOf = (update: Uint8Array): Map<number, number> => Y.parseUpdateMeta(update).to;

/** Each client's writing in an update: its characters at their clocks, and what each run was typed after. */
function writing(update: Uint8Array): Map<number, { text: string; after: Map<number, string> }> {
	const out = new Map<number, { text: string; after: Map<number, string> }>();
	for (const x of Y.decodeUpdate(update).structs) {
		if (!(x instanceof Y.Item)) continue;
		const { client, clock } = x.id;
		const w = out.get(client) ?? { text: '', after: new Map() };
		w.text = w.text.padEnd(clock, '\0') + (x.content instanceof Y.ContentString ? x.content.str : '\0'.repeat(x.length));
		w.after.set(clock, x.origin ? `${x.origin.client}:${x.origin.clock}` : '');
		out.set(client, w);
	}
	return out;
}
/** `base` has the very characters `update` wrote, in the same places. Equal clocks do not say so: a deck deleted and made
 *  again starts its clients at 0 again, so two texts can share them, and a merge keeps one (#4703). */
function wroteAll(base: ReturnType<typeof writing>, update: Uint8Array): boolean {
	for (const [client, mine] of writing(update)) {
		const theirs = base.get(client);
		if (!theirs) return false;
		const after = (w: typeof mine, c: number) => w.after.get(c) ?? `${client}:${c - 1}`;
		for (let c = mine.after.keys().next().value ?? 0; c < mine.text.length; c++) {
			if (mine.text[c] === '\0') continue;
			if (mine.text[c] !== theirs.text[c] || after(mine, c) !== after(theirs, c)) return false;
		}
	}
	return true;
}
/** True when `bases` already hold every struct and every delete of `update`: applying it changes nothing and leaves
 *  nothing pending. Decides whether a doc file another device compacted away may go here too. */
export function holds(bases: readonly Uint8Array[], update: Uint8Array): boolean {
	if (!bases.length) return false;
	const doc = deckDoc(LOADING_CLIENT);
	const base = Y.mergeUpdates([...bases]);
	Y.applyUpdate(doc, base);
	if (hasPending(doc)) return false;
	const before = Y.snapshot(doc);
	Y.applyUpdate(doc, update);
	return !hasPending(doc) && Y.equalSnapshots(before, Y.snapshot(doc)) && wroteAll(writing(base), update);
}

/** A whole doc as one update (a base file). Lossless: `Y.mergeUpdates` only, nothing trims history (§6.4). */
export const encodeDoc = (doc: Y.Doc): Uint8Array => Y.encodeStateAsUpdate(doc);
export const mergeUpdates = (updates: Uint8Array[]): Uint8Array => Y.mergeUpdates(updates);
export const applyUpdate = (doc: Y.Doc, update: Uint8Array): void => Y.applyUpdate(doc, update);
export type { Doc as DeckDoc } from 'yjs';
