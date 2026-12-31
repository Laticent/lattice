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

/** The one shared type in a deck doc. */
export const DECK_TEXT = 'source';

/** A client id for one opening of one doc: random, from 2^32 to 2^53, so never one of `clientIdFor`'s 30-bit ids. Never
 *  stored or used again. Each one that edits stays in the deck's stamp for good, 16 to 22 bytes (#4617). */
export const pageClient = (): number => 2 ** 32 + Math.floor(Math.random() * (2 ** 53 - 2 ** 32));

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

type LineOp = ['=' | '-' | '+', string];
/** Above this many cells the LCS table costs more memory than the history it saves; the middle is replaced whole. */
const LCS_CELLS_MAX = 4_000_000;

export function lineDiff(a: string, b: string): LineOp[] {
	const A = a.split('\n');
	const B = b.split('\n');
	let s = 0;
	while (s < A.length && s < B.length && A[s] === B[s]) s++;
	let e = 0;
	while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
	const a2 = A.slice(s, A.length - e);
	const b2 = B.slice(s, B.length - e);
	const n = a2.length;
	const m = b2.length;
	const ops: LineOp[] = [];
	for (let k = 0; k < s; k++) ops.push(['=', A[k]]);
	if (n * m > LCS_CELLS_MAX) {
		for (const l of a2) ops.push(['-', l]);
		for (const l of b2) ops.push(['+', l]);
	} else {
		const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
		for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
		let i = 0;
		let j = 0;
		while (i < n && j < m) {
			if (a2[i] === b2[j]) {
				ops.push(['=', a2[i]]);
				i++;
				j++;
			} else if (L[i + 1][j] >= L[i][j + 1]) ops.push(['-', a2[i++]]);
			else ops.push(['+', b2[j++]]);
		}
		while (i < n) ops.push(['-', a2[i++]]);
		while (j < m) ops.push(['+', b2[j++]]);
	}
	for (let k = A.length - e; k < A.length; k++) ops.push(['=', A[k]]);
	return ops;
}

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
	const ops = lineDiff(from, to);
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

/**
 * A page's own edit, as whole lines, like `applyLineDiff`, but a line written again goes in where the old one stood, among its
 * letters. So a line another page put above it stays above, one put below stays below, and the break ahead of the deck's last
 * line stays. (`applyLineDiff` puts it beside the old one, and then the pages' ids decide. An edit from outside keeps that
 * one: two devices, perhaps on two versions of the code, must make the same letters of it.)
 */
export function applyLineEdit(ytext: Y.Text, from: string, to: string): void {
	if (ytext.toString() !== from) throw new Error('applyLineEdit: the text is not at `from`');
	if (from === to) return;
	let left = from.split('\n').length; // lines of `from` not yet passed
	let pos = 0;
	const out: string[] = [];
	let put: string[] = [];
	const change = () => {
		while (out.length) {
			const old = out.shift() as string;
			const last = left-- === 1;
			const line = out.length ? put.splice(0, 1) : put.splice(0);
			if (!line.length) {
				const ahead = last && pos > 0 ? 1 : 0; // the break before the last line goes with it
				pos -= ahead;
				ytext.delete(pos, old.length + (last ? ahead : 1));
				continue;
			}
			const text = line.join('\n') + (last ? '' : '\n');
			const inside = last ? Math.max(0, old.length - 1) : old.length;
			ytext.insert(pos + inside, unsliced(text));
			ytext.delete(pos + inside + text.length, old.length - inside + (last ? 0 : 1));
			ytext.delete(pos, inside);
			pos += text.length;
		}
		if (!put.length) return;
		const text = left ? `${put.join('\n')}\n` : `\n${put.join('\n')}`;
		ytext.insert(pos, unsliced(text));
		pos += text.length;
		put = [];
	};
	for (const [op, line] of lineDiff(from, to)) {
		if (op === '-') out.push(line);
		else if (op === '+') put.push(line);
		else {
			change();
			pos += line.length + (--left ? 1 : 0);
		}
	}
	change();
	spliceTo(ytext, to);
}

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

/**
 * Three-way text merge over lines: `ours` (base → ours) applied onto `theirs` (base → theirs). Both sides are
 * diffs on forks of one doc built from `base`, so Yjs places them; an overlap keeps both sides' inserts, and
 * a line one side deleted and the other kept stays deleted. Never fails.
 */
export function threeWayText(base: string, ours: string, theirs: string): string {
	if (ours === base) return theirs;
	if (theirs === base || theirs === ours) return ours;
	// Each with a break at its end: without one, a side that writes the last line again takes out the break ahead of it.
	const [b, o1, t1] = [base, ours, theirs].map((x) => `${x}\n`);
	const root = deckDoc(1);
	root.getText(DECK_TEXT).insert(0, b);
	const sv = Y.encodeStateVector(root);
	const baseUpdate = Y.encodeStateAsUpdate(root);
	const o = deckDoc(2);
	Y.applyUpdate(o, baseUpdate);
	applyLineEdit(o.getText(DECK_TEXT), b, o1);
	const t = deckDoc(3);
	Y.applyUpdate(t, baseUpdate);
	applyLineEdit(t.getText(DECK_TEXT), b, t1);
	appliedApart(t, Y.encodeStateAsUpdate(o, sv));
	return docText(t).slice(0, -1);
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
	const merged = cur === baseText ? newText : threeWayText(baseText, newText, cur);
	if (merged === cur) return { merged, delta: null };
	return { merged, delta: changeOf(doc, () => applyLineEdit(doc.getText(DECK_TEXT), cur, merged)) };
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
 * Apply another page's update as `applied` does, and put a line break wherever the merge ran two lines together. A save writes
 * whole lines (`applyLineEdit`), so letters on one line are always one run of one page's. Two runs side by side had a break
 * between them on each page: one page took the last line's break out to write that line again, or both typed on one empty line.
 * The break's id is made from the two it is put between, so pages that know the same make the same one.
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
		const right = p.right as Y.Item;
		const by = BREAKS + clientIdFor(`break:${p.lastId.client}:${p.lastId.clock}:${right.id.client}:${right.id.clock}`); // above other ids: what still comes in for the line ahead lands before the break
		if (Y.getState(doc.store, by)) continue;
		// As an edit that came in, so Yjs drops the places it remembers in the text.
		const put = changeOf(doc, (tr) => new Y.Item(Y.createID(by, 0), p, p.lastId, right, right.id, doc.getText(DECK_TEXT), null, new Y.ContentString('\n')).integrate(tr, 0), false);
		if (put) breaks.push(put);
	}
	return breaks;
}
const BREAKS = Number.MAX_SAFE_INTEGER - 2 ** 30;
const stringOf = (i: Y.Item): string => (!i.deleted && i.content instanceof Y.ContentString ? i.content.str : '');
/** Where two runs of letters stand on one line: the first of the two, by the letters that meet. */
export type Joined = ReadonlyMap<string, Y.Item>;
export function joinedIn(doc: Y.Doc): Joined {
	const joined = new Map<string, Y.Item>();
	let p: Y.Item | null = null; // the last item with letters in it
	for (let i = doc.getText(DECK_TEXT)._start; i; i = i.right) {
		const s = stringOf(i);
		if (!s) continue;
		// Typed right behind it: numbers that follow on are not enough, for another page's break can have stood between and gone.
		const oneRun = p && Y.compareIDs(i.origin, p.lastId) && p.id.client === i.id.client && p.id.clock + p.length === i.id.clock;
		if (p && !oneRun && !stringOf(p).endsWith('\n') && !s.startsWith('\n')) joined.set(`${p.id.client}:${p.lastId.clock}:${i.id.client}:${i.id.clock}`, p);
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

/** Whether `head` already has letters of one of `clients`. */
export const headHas = (head: Uint8Array, clients: readonly number[]): boolean => {
	const { sv } = Y.decodeSnapshot(head);
	return clients.some((c) => sv.has(c));
};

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

/** What a page typed before it had the deck's doc (studio/typed-early.ts): whole-line steps, in order, under one client id. */
type TextStep = readonly [at: number, out: number, add: string];
export type StepRun = { by: number; steps: readonly TextStep[] };
const stepOn = (text: string, [at, out, add]: TextStep) => text.slice(0, at) + add + (out < 0 ? '' : text.slice(at + out));
/**
 * The update `runs` make on the state `head`, or null when `doc` does not hold it. The letters' ids come from the runs alone,
 * so whoever plays them, and however often, makes the same letters; a run with more steps at its end makes the same ones and
 * then its new ones. `view`: the steps were typed on a text that was behind `head`, which is that state's text after this step.
 * They go in as a save from a stale tab does, and what the page did not show stays.
 */
export function playSteps(doc: Y.Doc, head: Uint8Array, runs: readonly StepRun[], view?: TextStep): Uint8Array | null {
	const fork = forkAt(doc, head, 1);
	if (!fork) return null;
	const sv = Y.encodeStateVector(fork);
	let shown = view ? stepOn(docText(fork), view) : docText(fork);
	for (const { by, steps } of runs) {
		fork.clientID = by;
		for (const step of steps) {
			const next = stepOn(shown, step);
			localSave(fork, shown, next);
			shown = next;
		}
	}
	return Y.encodeStateAsUpdate(fork, sv);
}

/**
 * The text the last of `runs` was typed on, when putting that run on the state it names would keep a line that it changes. Null
 * when not, or when `doc` lacks a run before it. Another page changed the line and changed it back: it reads the same and its
 * letters are new, so the steps take out ones that are gone. By the text alone, as a stale tab's save goes in, the line changes.
 */
export function keepsLine(doc: Y.Doc, head: Uint8Array, runs: readonly StepRun[], view?: TextStep): string | null {
	const { by, steps: last } = runs.at(-1) ?? { by: 0, steps: [] };
	if (!last.length || Y.getState(doc.store, by)) return null; // nothing typed, or its letters are in, from another page that had the run
	const now = headOf(doc);
	if (now.length === head.length && now.every((x, i) => x === head[i])) return null; // nothing else is in it
	const copy = deckDoc(LOADING_CLIENT);
	Y.applyUpdate(copy, encodeDoc(doc));
	const before = playSteps(doc, head, runs.slice(0, -1), view);
	const u = playSteps(doc, head, runs, view);
	if (!before || !u || applied(copy, before).delta) return null;
	const was = textAt(doc, head) as string;
	const base = runs.slice(0, -1).flatMap((r) => r.steps).reduce(stepOn, view ? stepOn(was, view) : was);
	const next = last.reduce(stepOn, base);
	const cur = docText(doc);
	appliedApart(copy, u);
	const count = (text: string, line: string) => text.split('\n').filter((l) => l === line).length;
	const played = docText(copy);
	const asText = cur === base ? next : threeWayText(base, next, cur);
	return [...new Set(base.split('\n'))].some((l) => l && count(next, l) < count(base, l) && count(played, l) > count(asText, l)) ? base : null;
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
