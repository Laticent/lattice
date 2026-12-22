// THE DOC — one open document, immutable per revision (engineering/decisions/2026-12-11-lente-deck-state-machine.md
// §2.2, §8.1; the slide spine, engineering/decisions/2026-11-28-slide-spine-on-segno.md §1, §2, §4).
//
// Lente's core knows a document of UNITS, with GROUPS above them and PARTS inside them, and the lenses cut from them.
// It does not know Markdown, slides or Lattice: a host plugs in a `DocAdapter` that cuts the text into units and reads
// each unit's facts. Lattice's adapter is lib/core/lente-host.mjs (section, slide, part, pane); this package's tests
// hold a second one with no Lattice code (a course: module, lesson, section, exercise).
//
// TWO TRANSITIONS, ONE WRITER. `doc.type(text, span?)` is typing: the adapter re-reads the region the edit touched and
// the Doc guesses ids for the units in it. `applyOps(doc, ops, { base })` (./apply.ts) is the exact transition: it
// carries every id by construction. Each returns the next Doc and a `Change`, so no caller diffs two outlines. A host
// keeps one Doc per open document and advances it from one place; two Docs on one text would guess different ids.
//
// IDS ARE LENTE'S ALONE (§10.3). A unit's id is `s<n>~<nonce>`: a counter, and a nonce minted once per session (a page
// load, a process), so an id from another session never names a unit here. Ids live in memory only (spine fork 2).
// Typing guesses them in three passes (`assignIds`), with one rule the outliner before this lacked: RETIREMENT. In an
// edit that changed the unit count, a unit the edit touched that lost most of its content hands its id to no one: its neighbor keeps its own (spine §2, fixture F8). It holds whether the edit came with the editor's span or
// as a whole new text, and key by key as well as in one stroke. A unit retyped in place, even all of it, keeps its id:
// to an editor that is typing, not a delete. Every comparison of two units' text uses the spine's one normalization.
//
// WHAT IT COSTS. A keystroke pays the adapter's region read, one id pass over the units the region held, and one
// shifted copy of each unit after it, as the outliner before it did. The revision and every fingerprint are hashed
// lazily, once per revision, only when read (spine §4). Lens tags are read through the adapter's carrier, never the
// module-level one (`setLensTagCarrier` stays for 1.0's pure functions).

import type { DocWriter, OpReceipt } from './apply.js';
import { sha256Hex } from './hash.js';
import { normalizeText, normalizeUnit } from './normalize.js';
import { parseLensRegistry } from './registry.js';
import { type LensTagCarrier, parseTagsWith } from './tags.js';
import { FULL_LENS_ID, isAuthorSideLens, type LensDef, type LensLayout, type LensRegistry, type SlideTags } from './types.js';

export { normalizeUnit };

/** A unit's identity: `s<n>~<nonce>`, opaque to every reader. Valid for one session. */
export type SlideId = string;
/** A lens's id, as the `lenses:` block names it. */
export type LensId = string;

/** One edit, as a span in both texts: the change starts at `from`, ends at `toA` in the old text, `toB` in the new. */
export interface EditSpan {
	from: number;
	toA: number;
	toB: number;
}

/** Where a unit sits in its text, as the adapter cuts it. Offsets are absolute. */
export interface UnitSpan {
	/** True when this unit opens a group (Lattice: an effective divider, spine slice 7). The adapter decides, because an
	 *  opener can depend on other units (a carried class); an edit that changes another unit's answer is a rebuild of
	 *  that range, which the adapter owns. Absent: false, and the document is one lead group. */
	readonly opens?: boolean;
	/** Where the unit begins: everything from here to `end` belongs to it. */
	readonly from: number;
	/** Where its content begins (past leading blank space). */
	readonly start: number;
	readonly end: number;
	/** Where each part begins, RELATIVE to `from`. One entry, `start - from`, when the unit has one part. */
	readonly parts: readonly number[];
}

/** A unit of a Doc: its span, its id, and whether it opens a group. */
export interface DocUnit extends UnitSpan {
	readonly id: SlideId;
	readonly opens: boolean;
}

/** A run of units from one group opener to the next. The run before the first opener is the LEAD group (`opener` null). */
export interface DocGroup {
	readonly opener: SlideId | null;
	/** Index of its first unit, and its last, in `doc.units`. */
	readonly first: number;
	readonly last: number;
}

/** What one adapter update says about the units. `lo`/`hi` index the OLD units: `[0, lo)` stand as they were, `[hi, n)`
 *  stand shifted by `delta`, and `fresh` replaces `[lo, hi)`. `rebuild` replaces them all. */
export type SourceUpdate<S> = { state: S; kind: 'splice'; lo: number; hi: number; fresh: UnitSpan[]; delta: number } | { state: S; kind: 'rebuild'; units: UnitSpan[] };

/** The text side of an adapter: it cuts text into units and keeps that current as the text changes (spine §1). */
export interface DeckSource<S> {
	/** Cut `text` from nothing. */
	open(text: string): { state: S; units: UnitSpan[] };
	/** Cut `text`, the old text changed over `span`, reusing what `prev` holds. */
	update(prev: { state: S; text: string; units: readonly UnitSpan[] }, text: string, span: EditSpan): SourceUpdate<S>;
	/** True when the same text would cut differently now (Lattice: the host narrowed its parser's rules). */
	stale?(state: S): boolean;
	/** The front-matter text the `lenses:` block lives in (between its fences), or '' when there is none. */
	frontMatter?(state: S, text: string): string;
	/** Where the first unit may begin: past the settings block (Lattice: the front matter and a BOM). `apply` holds every
	 *  byte before it, and reads a body whose cut starts past its own BOM as one carrying settings. Absent: 0. */
	bodyStart?(state: S): number;
	/** False when unit `i` renders no page although it is source an edit must keep (Lattice: a leading chunk holding only a
	 *  link reference definition, which the engine drops). Absent: every unit renders. */
	renders?(state: S, i: number): boolean;
}

/**
 * What a host's rule may read of a Doc's units, to remember work per unit across revisions (the state machine note §7:
 * a keystroke re-reads one unit). `text(j)` is the same reader on every call for one revision, `memo(j)` a map for unit
 * `j` that follows its record while its text holds (an edit elsewhere carries it), and `outside()` the text no unit
 * holds (the settings block and the separators). A memo holds nothing that is a view of the deck text (`flat`), or one
 * revision's text would outlive it.
 */
export interface UnitReader {
	readonly count: number;
	text(j: number): string;
	memo(j: number): Map<string, unknown>;
	outside(): string;
	/** A memo for answers about this whole revision. */
	revision(): Map<string, unknown>;
	/** When `type()` made this revision by editing inside units, one for one (the same count, nothing outside them
	 *  touched): the revision memo of the one before, and the units the edit re-read. Else null: derive nothing. */
	previous(): Lineage | null;
}

/** See `UnitReader.previous`. `edited` are unit indices, the same in both revisions. */
export type Lineage = { readonly memo: Map<string, unknown>; readonly edited: readonly number[] };

/** The host's rules for one unit's facts. */
export interface DocRules {
	/** Where a unit's lens tag lives (replaces the module-level carrier for Doc users, §8.1). */
	tags: LensTagCarrier;
	/** What earlier units pass into unit `i` (Lattice: a carried class; the note's `inputs(u)`, §8.1), as text the Doc
	 *  hashes. Read only when `doc.facts()` asks. Absent: nothing passes in. With `composed`, the text of a slide a lens
	 *  composes at position `i` (before unit `i`; after the last when `i` is `count`): what passes into it there. */
	inputs?(i: number, unitText: (j: number) => string, count: number, composed?: string, units?: UnitReader): string;
	/** The host's facts about one unit, a plain object (the facts seam: which facts, and how they fold, wait for their
	 *  design note). `from.context` is the deck's own settings (the front matter), `from.inputs` what earlier units pass
	 *  in. Called only when `doc.facts()` asks, and once per distinct (unit text, context, inputs): the Doc caches the
	 *  answer on all three, so an edit recomputes the units whose text or inputs it changed, and a context edit all of
	 *  them. Absent: every unit's facts are `{}`. */
	facts?(unitText: string, from: { context: string; inputs: string }): Readonly<Record<string, unknown>>;
	/** What the deck's own settings are to an approval (approval v2, note §4.1): `settings` is the front matter without
	 *  the lens registry; the host adds what else reaches every slide (Lattice: each `<style>` block). Absent: `settings`. */
	context?(settings: string, text: string, units?: UnitReader): string;
	/** After a key inside units (`units.previous()` is not null): true when every unit the key did not edit takes the same
	 *  `inputs` as in the revision before, so an approval hashes again only the members the key edited. Absent: false. */
	inputsStable?(units: UnitReader): boolean;
	/** The deck's own layout, from its front matter (Lattice: `size:` and `split:`), which a lens with no `layout` of its
	 *  own resolves to at approval. Absent: none. */
	layout?(frontMatter: string): { size?: string; split?: string };
	/** Whether a unit is hidden: it stays in the document, and takes no page (`pages`). Absent: no unit is. */
	hidden?(unitText: string): boolean;
	/** The host's facts about the deck itself (size, color mode, title), from its context alone, cached on it. */
	deckFacts?(context: string): Readonly<Record<string, unknown>>;
	/** What the outline shows of one unit, from its text alone: its title, whether it is hidden, and each piece's title
	 *  (§2.1). Read once per unit record, when `doc.outline()` first asks. Absent: every unit untitled, shown, no pieces. */
	outline?(unitText: string): UnitOutline;
	/** The source of piece `k` of a unit (Lattice: one pane, its marker record and its body), as a lens composes it
	 *  (note §3.4) and an approval hashes it. Null when the unit has no piece `k`. Absent: no unit's pieces can be
	 *  composed. */
	piece?(unitText: string, k: number): string | null;
}

/** One unit as the outline reads it (Lattice: the slide's heading or record `title`, `<!-- hide -->`, each pane's). */
export interface UnitOutline {
	readonly title: string | null;
	readonly hidden: boolean;
	readonly pieces: readonly (string | null)[];
}

/** A unit in the outline: its id, what the adapter read off it, and how many parts it renders as. */
export interface OutlineUnit extends UnitOutline {
	readonly id: SlideId;
	readonly parts: number;
}

/** A group in the outline: its opener (null for the lead group), its title, and its units in author order. */
export interface OutlineGroup {
	readonly opener: SlideId | null;
	/** The opener's title. Null for the lead group, an untitled opener, and, for readers, an opener they do not see. */
	readonly title: string | null;
	readonly units: readonly OutlineUnit[];
}

/** The document as groups of units (Lattice: sections of slides, §2.1). */
export interface Outline {
	readonly groups: readonly OutlineGroup[];
}

/** Everything Lente needs from a host (§8.1). */
export interface DocAdapter<S = unknown> {
	/** What the host calls each level (Lattice: section, slide, part, pane). */
	readonly kinds: { readonly group: string; readonly unit: string; readonly part: string; readonly piece: string };
	readonly source: DeckSource<S>;
	readonly rules: DocRules;
	/** The text side of `apply` (./apply.ts). Absent: the host cannot apply ops (every changeset is INVALID). */
	readonly writer?: DocWriter<S>;
	/** The text side of `materialize` (./materialize.ts). Absent: the host cannot materialize a lens. */
	readonly cut?: DocCut<S>;
}

/** The host's half of `materialize` (2026-12-11 note §5.2): the source of a deck holding only units `keep`, in author
 *  order, with what the host must carry onto them (settings earlier units pass in, definitions they use) and nothing
 *  else of the removed units, the lens registry or its tags. Lente re-parses the result and refuses it unless it holds
 *  exactly `keep.length` shown units. Private channels (speaker notes, narration) are the caller's to strip, with the
 *  host's own audited strip, so the cut never holds a second copy of what counts as private. */
export interface DocCut<S> {
	/** `o.layout`: the lens's own size and split (note §3.3), which the cut deck renders at. `o.compose`: the slides the
	 *  lens composes from pieces (note §3.4), each written after unit `after` (an index into the document, whether kept or
	 *  not; null: after the last), in order, as a slide of its own, never into the source. */
	cut(doc: Doc<S>, keep: readonly number[], o?: { layout?: LensLayout; compose?: readonly CutComposed[] }): string;
}

/** One composed slide as the cut writes it: its title, the pieces it holds (unit index, piece index), and where it goes. */
export interface CutComposed {
	readonly title: string;
	readonly pieces: readonly { readonly unit: number; readonly piece: number }[];
	readonly after: number | null;
}

/** What one transition changed, so no caller diffs two outlines (§2.2). Ids are this session's. */
export interface Change {
	/** The revision produced, and the one it was produced from. Hashed when read. */
	readonly revision: string;
	readonly base: string;
	readonly slides: { readonly added: SlideId[]; readonly removed: SlideId[]; readonly moved: SlideId[]; readonly edited: SlideId[] };
	readonly sections: { readonly changed: boolean };
	/** True when the deck's own settings (the front matter, `context` to the facts hook) changed: a host dirties deck-level
	 *  facts on it. A settings edit changes no unit, so `slides` alone would read as nothing happened. */
	readonly context: { readonly changed: boolean };
	/** `invalidated`: lenses whose projection may differ. `deapproved` (advisory, spine §6): approved lenses whose
	 *  approval hash the change moved, under today's hash, which binds each member's text and author index. */
	readonly lenses: { readonly invalidated: LensId[]; readonly deapproved: LensId[] };
	/** Where a reader on a removed unit should go: the unit that took its place, else the one before it (§10.3). */
	readonly land?: SlideId;
}

export interface Doc<S = unknown> {
	readonly adapter: DocAdapter<S>;
	/** The session nonce every id here carries. */
	readonly session: string;
	readonly text: string;
	/** The adapter's own state for this text (Lattice: separators and the deck model). */
	readonly state: S;
	readonly units: readonly DocUnit[];
	readonly groups: readonly DocGroup[];
	/** SHA-256 over the normalized text, 128 bits, hex (spine §4). Hashed once, when first read. */
	readonly revision: string;
	/** The lens registry from the front matter (the `full` lens first). Parsed once, when first read. */
	readonly registry: LensRegistry;
	/** The next Doc for `text`, and what changed. Returns this Doc itself, and an empty change, when nothing did. */
	type(text: string, span?: EditSpan): { doc: Doc<S>; change: Change };
	/** The index of the unit with this id, or -1 (an id from another session, or retired). */
	indexOf(id: SlideId): number;
	/** The unit's text, `from` to `end`. */
	unitText(i: number): string;
	/** SHA-256 over the unit's normalized text, hex (spine §3). Hashed once per unit record, when first read. */
	fingerprint(i: number): string;
	/** The unit's lens tags, through the adapter's carrier. */
	tags(i: number): SlideTags;
	/** Whether the unit is hidden (`rules.hidden`), read once per unit record. */
	hidden(i: number): boolean;
	/** The deck's facts (`rules.deckFacts`) and each unit's (`rules.facts`), in order, for the whole document or one
	 *  lens's members. No fold: how facts combine waits for the facts design note. */
	facts(lensId?: LensId): { deck: Readonly<Record<string, unknown>>; units: { id: SlideId; facts: Readonly<Record<string, unknown>> }[] };
	/** Groups, units, parts and pieces, with titles (§2.1, §9.1). `reader`: what a reader sees, so hidden units are left
	 *  out and a group whose opener is hidden stays, untitled (2026-12-11 §16 question 2); a group left empty goes. */
	outline(o?: { reader?: boolean }): Outline;
}

/** A changeset that landed: the next Doc, what changed, one receipt per op, and the anchors carried. */
export type Applied<S = unknown> = { ok: true; doc: Doc<S>; change: Change; receipts: OpReceipt[]; anchors?: (SlideId | null)[] };

// ── Identity ──────────────────────────────────────────────────────────────────

let idCounter = 1;
const mintNonce = (): string => {
	const c = (globalThis as { crypto?: { getRandomValues?(a: Uint32Array): Uint32Array } }).crypto;
	const n = c?.getRandomValues ? c.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 0x100000000);
	return n.toString(36).padStart(7, '0').slice(-7);
};
/** This process's (this page's) session nonce: one session, one nonce (spine §2). */
const PROCESS_SESSION = mintNonce();


/** The span over which two texts differ: their common prefix and suffix cut away. */
export function diffSpan(a: string, b: string): EditSpan {
	const BLOCK = 512;
	const max = Math.min(a.length, b.length);
	let p = 0;
	while (p + BLOCK <= max && a.slice(p, p + BLOCK) === b.slice(p, p + BLOCK)) p += BLOCK;
	while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++;
	const maxS = max - p;
	let s = 0;
	while (s + BLOCK <= maxS && a.slice(a.length - s - BLOCK, a.length - s) === b.slice(b.length - s - BLOCK, b.length - s)) s += BLOCK;
	while (s < maxS && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
	return { from: p, toA: a.length - s, toB: b.length - s };
}

/** `span` when it describes the change from `a` to `b` (everything outside it equal), else null. A caller's span is a
 *  claim: it is checked, never trusted. */
export function spanHolds(a: string, b: string, span: EditSpan): EditSpan | null {
	const { from, toA, toB } = span;
	if (!(from >= 0) || toA < from || toB < from || toA > a.length || toB > b.length) return null;
	if (a.length - toA !== b.length - toB) return null;
	if (a.slice(0, from) !== b.slice(0, from) || a.slice(toA) !== b.slice(toB)) return null;
	return span;
}

/**
 * Give each fresh unit an id, in three passes. `fresh` is the new units' text; `old` the units they may continue;
 * `byOffset[i]` the old unit fresh unit `i` sits where (through the edit), if any.
 *
 *   1. SAME PLACE, SAME TEXT: the offset candidate, when its text is unchanged. This settles every unit the edit did not
 *      touch before text gets a say, so of two identical units, typing in one cannot hand the untouched copy its id.
 *   2. SAME TEXT: a structural edit shifts units past fixed offsets, so a unit whose normalized text is an old unit's,
 *      unchanged, is that unit. Old units match in order, each once; blank units are skipped.
 *   3. SAME PLACE: what text cannot place, a unit being typed in, keeps the id of the unit at its offset.
 *
 * What none of them places is a new unit (`undefined`).
 */
function assignIds(fresh: readonly string[], old: readonly { id: SlideId; text: string }[], byOffset: readonly (SlideId | undefined)[]): (SlideId | undefined)[] {
	const textOf = new Map(old.map((o) => [o.id, normalizeUnit(o.text)]));
	const ids: (SlideId | undefined)[] = new Array(fresh.length);
	const used = new Set<SlideId>();
	const give = (i: number, id: SlideId) => {
		ids[i] = id;
		used.add(id);
	};
	for (let i = 0; i < fresh.length; i++) {
		const c = byOffset[i];
		if (c !== undefined && !used.has(c) && textOf.get(c) === normalizeUnit(fresh[i])) give(i, c);
	}
	const pool = new Map<string, SlideId[]>();
	for (const o of old) {
		const t = normalizeUnit(o.text);
		if (!t || used.has(o.id)) continue;
		const list = pool.get(t);
		if (list) list.push(o.id);
		else pool.set(t, [o.id]);
	}
	for (let i = 0; i < fresh.length; i++) {
		const t = normalizeUnit(fresh[i]);
		const id = ids[i] === undefined && t ? pool.get(t)?.shift() : undefined;
		if (id !== undefined) give(i, id);
	}
	for (let i = 0; i < fresh.length; i++) {
		const c = byOffset[i];
		if (ids[i] === undefined && c !== undefined && !used.has(c)) give(i, c);
	}
	return ids;
}

/**
 * The offset candidates for fresh units `F` among old units `I` (both one run of the document), through `span`.
 *
 * RETIREMENT: when the run's unit count changed, an old unit the edit touched is out of every offset match when no fresh
 * unit in the edited range keeps at least half of its normalized text (their common prefix plus suffix): no neighbor
 * inherits its id. A blank unit is never retired this way (it has no text to lose); an empty slide beside an edit keeps
 * its id, and one deleted key by key goes when its separator does. A split keeps its id (one half keeps most of the text, or the first half wins the
 * walk below), and so does a merge's upper unit. Judged on content, not offsets, so an editor's span, a text diff's
 * (which keeps any common prefix, `# ` of two headings) and a selection with or without a unit's trailing blank lines
 * all retire the same unit. Then, in order: match from the front while starts agree through the
 * edit; from the back while ends agree through it; and, when the count is unchanged, a unit edited in place is the unit
 * at its index (its start may have moved, an edit at its very top, but it is still the same unit). Last, a unit not yet
 * placed whose start, then whose end, is an old unit's through the edit continues that unit: delete B and edit C in one
 * change, and C's tail still ends where C ended (fixture F8).
 */
/** How much of `was` survives in `now`: their common prefix plus their common suffix, never overlapping. */
function kept(was: string, now: string): number {
	const max = Math.min(was.length, now.length);
	let p = 0;
	while (p < max && was.charCodeAt(p) === now.charCodeAt(p)) p++;
	let q = 0;
	while (q < max - p && was.charCodeAt(was.length - 1 - q) === now.charCodeAt(now.length - 1 - q)) q++;
	return p + q;
}

function offsetCandidates(I: readonly DocUnit[], F: readonly UnitSpan[], span: EditSpan, oldText: string, newText: string): (SlideId | undefined)[] {
	const delta = span.toB - span.toA;
	const mapped = (o: number) => (o <= span.from ? o : o >= span.toA ? o + delta : -1);
	const sameCount = F.length === I.length;
	const gone = new Set<DocUnit>();
	if (!sameCount) {
		// The fresh units in the edited range, normalized once.
		const near: string[] = [];
		for (const f of F) if (f.end >= span.from && f.from <= span.toB) near.push(normalizeUnit(newText.slice(f.from, f.end)));
		for (const u of I) {
			if (span.toA < u.from || span.from > u.end) continue; // the edit did not touch it
			const was = normalizeUnit(oldText.slice(u.from, u.end));
			if (was && near.every((t) => kept(was, t) * 2 < was.length)) gone.add(u);
		}
	}
	const retired = (u: DocUnit) => gone.has(u);
	const cand: (SlideId | undefined)[] = new Array(F.length);
	const taken = new Set<SlideId>();
	const put = (i: number, u: DocUnit) => {
		cand[i] = u.id;
		taken.add(u.id);
	};
	let f = 0;
	while (f < F.length && f < I.length && !retired(I[f]) && mapped(I[f].from) === F[f].from) {
		put(f, I[f]);
		f++;
	}
	let k = 0;
	while (F.length - 1 - k >= f && I.length - 1 - k >= f) {
		const u = I[I.length - 1 - k];
		const at = mapped(u.end);
		if (retired(u) || at < 0 || at !== F[F.length - 1 - k].end) break;
		put(F.length - 1 - k, u);
		k++;
	}
	if (sameCount) for (let i = 0; i < F.length; i++) if (cand[i] === undefined && !taken.has(I[i].id)) put(i, I[i]);
	// Then by start, and last by end, through the edit: what the two walks above stopped short of.
	for (const edge of ['from', 'end'] as const) {
		const by = new Map<number, DocUnit>();
		for (const u of I) {
			const at = mapped(u[edge]);
			if (at >= 0 && !retired(u) && !taken.has(u.id) && !by.has(at)) by.set(at, u);
		}
		if (!by.size) continue;
		for (let i = 0; i < F.length; i++) {
			const u = cand[i] === undefined ? by.get(F[i][edge]) : undefined;
			if (u && !taken.has(u.id)) put(i, u);
		}
	}
	return cand;
}

// ── The Doc ───────────────────────────────────────────────────────────────────

interface Internals<S> {
	adapter: DocAdapter<S>;
	session: string;
	text: string;
	state: S;
	units: DocUnit[];
	/** Front-matter text and the registry parsed from it, carried while the front matter is unchanged. */
	fm?: { text: string; registry: LensRegistry };
	/** Facts by unit fingerprint, shared down one line of Docs and pruned to the units a `facts()` call saw. */
	factsMemo: Map<string, Readonly<Record<string, unknown>>>;
}

const fingerprints = new WeakMap<DocUnit, string>();
/** Each unit record's memo (`UnitReader.memo`), carried with the record while its text holds, as its fingerprint is. */
const unitMemos = new WeakMap<DocUnit, Map<string, unknown>>();
/** Each revision's unit reader, built once. */
const readers = new WeakMap<object, UnitReader>();
/** Each revision's memo (`UnitReader.revision`), and the lineage `type()` left it (`UnitReader.previous`). A lineage holds
 *  the earlier revision's memo, never the earlier Doc, so no chain of revisions stays alive. */
const revisionMemos = new WeakMap<object, Map<string, unknown>>();
const lineages = new WeakMap<object, Lineage>();
/** Each unit record's parsed lens tags, carried with the record while its text holds. */
const tagsOf = new WeakMap<DocUnit, SlideTags>();

/** The revision's memo. */
export function revisionMemo<S>(doc: Doc<S>): Map<string, unknown> {
	let m = revisionMemos.get(doc);
	if (!m) {
		m = new Map();
		revisionMemos.set(doc, m);
	}
	return m;
}

/** An edit inside units, one for one (the same count, the span within the run it re-read): `b` may derive its answers from
 *  `a`'s (§7), so it keeps `a`'s revision memo. `I` is `a`'s re-read run, `n` how many units replaced it, from `lo`. */
function leaveLineage<S>(a: Doc<S>, b: Doc<S>, I: readonly DocUnit[], n: number, lo: number, edit: EditSpan): void {
	if (!I.length || I.length !== n || edit.from < I[0].from || edit.toA > I[I.length - 1].end) return;
	lineages.set(b, { memo: revisionMemo(a), edited: Array.from({ length: n }, (_, k) => lo + k) });
}

/** The revision's lineage, or null (`UnitReader.previous`). */
export function lineageOf<S>(doc: Doc<S>): Lineage | null {
	return lineages.get(doc) ?? null;
}

/** A copy of `s` that shares no storage with it: prepending makes a rope, and slicing a rope flattens it. A unit's text is
 *  a view of the whole deck, so a memo that kept it would keep every revision's deck alive (#4416). */
export const flat = (s: string): string => ` ${s}`.slice(1);

/** `u` holds the same text as `old`: it takes everything read from that text (fingerprint, memo, tags, hidden state,
 *  outline entry), so none of it is read again. `advance` carries a unit an edit shifted; `applyOps` one it moved. */
function carryUnit(old: DocUnit, u: DocUnit): void {
	const f = fingerprints.get(old);
	if (f !== undefined) fingerprints.set(u, f);
	const m = unitMemos.get(old);
	if (m !== undefined) unitMemos.set(u, m);
	const t = tagsOf.get(old);
	if (t !== undefined) tagsOf.set(u, t);
	const h = hiddenOf.get(old);
	if (h !== undefined) hiddenOf.set(u, h);
	const o = unitOutlines.get(old);
	if (o !== undefined) unitOutlines.set(u, o);
}

/** Unit `i`'s memo. */
export function unitMemo<S>(doc: Doc<S>, i: number): Map<string, unknown> {
	const u = doc.units[i];
	let m = unitMemos.get(u);
	if (!m) {
		m = new Map();
		unitMemos.set(u, m);
	}
	return m;
}

/** The revision's unit reader (`UnitReader`). */
export function unitReader<S>(doc: Doc<S>): UnitReader {
	let r = readers.get(doc);
	if (r) return r;
	let outside: string | undefined;
	r = {
		count: doc.units.length,
		text: (j: number) => doc.unitText(j),
		memo: (j: number) => unitMemo(doc, j),
		revision: () => revisionMemo(doc),
		previous: () => lineageOf(doc),
		outside: () => {
			if (outside === undefined) {
				const parts: string[] = [];
				let at = 0;
				for (const u of doc.units) {
					parts.push(doc.text.slice(at, u.from));
					at = u.end;
				}
				parts.push(doc.text.slice(at));
				outside = flat(parts.join(''));
			}
			return outside;
		},
	};
	readers.set(doc, r);
	return r;
}
/** Each unit record's hidden state (`rules.hidden`), read once: a record is shared until an edit touches its unit. */
const hiddenOf = new WeakMap<DocUnit, boolean>();
/** Each unit record's outline entry, read once (`rules.outline`) and carried with the record when an edit shifts it. */
const unitOutlines = new WeakMap<DocUnit, UnitOutline>();
const NO_OUTLINE: UnitOutline = Object.freeze({ title: null, hidden: false, pieces: Object.freeze([]) as readonly (string | null)[] });
/** For each `slides` record a transition made, the touched units' texts before and after it. */
const touchedTexts = new WeakMap<Change['slides'], { before: Map<SlideId, string>; after: Map<SlideId, string> }>();
const EMPTY: Change['slides'] = Object.freeze({ added: [], removed: [], moved: [], edited: [] }) as Change['slides'];

function groupsOf(units: readonly DocUnit[]): DocGroup[] {
	const out: DocGroup[] = [];
	let opener: SlideId | null = null;
	let first = 0;
	for (let i = 0; i < units.length; i++) {
		if (!units[i].opens) continue;
		if (i > first) out.push({ opener, first, last: i - 1 });
		opener = units[i].id;
		first = i;
	}
	if (units.length > first) out.push({ opener, first, last: units.length - 1 });
	return out;
}

function sameGroups(a: readonly DocGroup[], b: readonly DocGroup[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i].opener !== b[i].opener || a[i].first !== b[i].first || a[i].last !== b[i].last) return false;
	return true;
}

class DocImpl<S> implements Doc<S> {
	readonly adapter: DocAdapter<S>;
	readonly session: string;
	readonly text: string;
	readonly state: S;
	readonly units: readonly DocUnit[];
	#groups?: DocGroup[];
	#revision?: string;
	#fm?: { text: string; registry: LensRegistry };
	readonly #factsMemo: Map<string, Readonly<Record<string, unknown>>>;
	#index?: Map<SlideId, number>;
	#outline?: Outline;
	#readerOutline?: Outline;

	constructor(x: Internals<S>) {
		this.adapter = x.adapter;
		this.session = x.session;
		this.text = x.text;
		this.state = x.state;
		this.units = x.units;
		this.#fm = x.fm;
		this.#factsMemo = x.factsMemo;
	}

	get groups(): readonly DocGroup[] {
		this.#groups ??= groupsOf(this.units);
		return this.#groups;
	}

	get revision(): string {
		this.#revision ??= sha256Hex(normalizeText(this.text)).slice(0, 32);
		return this.#revision;
	}

	/** The front matter and its registry, carried from the Doc before when the front matter did not change. */
	frontMatter(): { text: string; registry: LensRegistry } {
		const text = this.adapter.source.frontMatter?.(this.state, this.text) ?? '';
		if (this.#fm?.text !== text) this.#fm = { text, registry: parseLensRegistry(text) };
		return this.#fm;
	}

	get registry(): LensRegistry {
		return this.frontMatter().registry;
	}

	indexOf(id: SlideId): number {
		this.#index ??= new Map(this.units.map((u, i) => [u.id, i]));
		return this.#index.get(id) ?? -1;
	}

	unitText(i: number): string {
		const u = this.units[i];
		return u ? this.text.slice(u.from, u.end) : '';
	}

	fingerprint(i: number): string {
		const u = this.units[i];
		if (!u) return '';
		let f = fingerprints.get(u);
		if (f === undefined) {
			f = `sha256:${sha256Hex(normalizeUnit(this.unitText(i)))}`;
			fingerprints.set(u, f);
		}
		return f;
	}

	tags(i: number): SlideTags {
		// Read once per unit record and carried with it; the ids are flat copies, so the record keeps no deck text alive.
		// Shared between callers: read it, never change it.
		const u = this.units[i];
		const hit = u && tagsOf.get(u);
		if (hit) return hit;
		const t = parseTagsWith(this.adapter.rules.tags, this.unitText(i));
		const out: SlideTags = { include: new Set([...t.include].map(flat)), exclude: new Set([...t.exclude].map(flat)) };
		if (u) tagsOf.set(u, out);
		return out;
	}

	hidden(i: number): boolean {
		const u = this.units[i];
		const rule = this.adapter.rules.hidden;
		if (!u || !rule) return false;
		let h = hiddenOf.get(u);
		if (h === undefined) {
			h = rule(this.unitText(i));
			hiddenOf.set(u, h);
		}
		return h;
	}

	facts(lensId?: LensId): { deck: Readonly<Record<string, unknown>>; units: { id: SlideId; facts: Readonly<Record<string, unknown>> }[] } {
		const { facts: read, deckFacts, inputs } = this.adapter.rules;
		const memo = this.#factsMemo;
		const context = this.frontMatter().text;
		const ctx = read || deckFacts ? sha256Hex(context).slice(0, 16) : '';
		let deck: Readonly<Record<string, unknown>> = EMPTY_FACTS;
		if (deckFacts) {
			const key = `deck|${ctx}`;
			deck = memo.get(key) ?? Object.freeze({ ...deckFacts(context) });
			memo.set(key, deck);
		}
		const lens = lensId && lensId !== FULL_LENS_ID ? this.registry.lenses.find((l) => l.id === lensId) : undefined;
		const units: { id: SlideId; facts: Readonly<Record<string, unknown>> }[] = [];
		const textOf = (j: number) => this.unitText(j);
		for (let i = 0; i < this.units.length; i++) {
			if (lens && !memberTags(this.tags(i), lens)) continue;
			let facts: Readonly<Record<string, unknown>> = EMPTY_FACTS;
			if (read) {
				const passed = inputs ? inputs(i, textOf, this.units.length) : '';
				const key = `${this.fingerprint(i)}|${ctx}${passed ? `|${sha256Hex(passed).slice(0, 16)}` : ''}`;
				let f = memo.get(key);
				if (f === undefined) {
					f = Object.freeze({ ...read(this.unitText(i), { context, inputs: passed }) });
					memo.set(key, f);
				}
				facts = f;
			}
			units.push({ id: this.units[i].id, facts });
			if (lens?.single) break;
		}
		// Bounded for every caller, a per-lens one included: past twice the units (and a margin), start over. The next
		// call recomputes only what it asks for.
		if (memo.size > 2 * this.units.length + 64) memo.clear();
		return { deck, units };
	}

	outline(o?: { reader?: boolean }): Outline {
		const reader = o?.reader === true;
		const held = reader ? this.#readerOutline : this.#outline;
		if (held) return held;
		const read = this.adapter.rules.outline;
		const entry = (i: number): UnitOutline => {
			const u = this.units[i];
			let e = unitOutlines.get(u);
			if (e === undefined) {
				e = read ? Object.freeze({ ...read(this.unitText(i)) }) : NO_OUTLINE;
				unitOutlines.set(u, e);
			}
			return e;
		};
		const groups: OutlineGroup[] = [];
		for (const g of this.groups) {
			const units: OutlineUnit[] = [];
			for (let i = g.first; i <= g.last; i++) {
				const e = entry(i);
				if (reader && e.hidden) continue;
				units.push(Object.freeze({ id: this.units[i].id, title: e.title, hidden: e.hidden, parts: this.units[i].parts.length, pieces: e.pieces }));
			}
			if (reader && !units.length) continue;
			const opener = g.opener === null ? null : entry(g.first);
			const title = opener && !(reader && opener.hidden) ? opener.title : null;
			groups.push(Object.freeze({ opener: g.opener, title, units: Object.freeze(units) }));
		}
		const out: Outline = Object.freeze({ groups: Object.freeze(groups) });
		if (reader) this.#readerOutline = out;
		else this.#outline = out;
		return out;
	}

	type(text: string, span?: EditSpan): { doc: Doc<S>; change: Change } {
		return this.advance(String(text ?? ''), span, false);
	}

	/** `type`, with `trusted` for `applyOps`, which builds each span from the two texts itself: a caller's span is checked
	 *  (`spanHolds`, a pass over both texts), `applyOps`' is not checked twice. */
	advance(next: string, span: EditSpan | undefined, trusted: boolean): { doc: DocImpl<S>; change: Change } {
		const src = this.adapter.source;
		if (next === this.text && !src.stale?.(this.state)) return { doc: this, change: changeOf(this, this, EMPTY, false, undefined) };
		const edit = (span && (trusted ? span : spanHolds(this.text, next, span))) || diffSpan(this.text, next);
		const up = src.update({ state: this.state, text: this.text, units: this.units }, next, edit);
		const unit = (s: UnitSpan, id: SlideId | undefined): DocUnit => ({ id: id ?? `s${idCounter++}~${this.session}`, from: s.from, start: s.start, end: s.end, parts: s.parts, opens: s.opens === true });
		let units: DocUnit[];
		let I: readonly DocUnit[];
		let mid: DocUnit[];
		let lo = 0;
		if (up.kind === 'splice') {
			lo = up.lo;
			I = this.units.slice(up.lo, up.hi);
			const ids = assignIds(
				up.fresh.map((r) => next.slice(r.from, r.end)),
				I.map((u) => ({ id: u.id, text: this.text.slice(u.from, u.end) })),
				offsetCandidates(I, up.fresh, edit, this.text, next),
			);
			mid = up.fresh.map((r, i) => unit(r, ids[i]));
			// One array, filled in place: the records before the region shared, the region's new, the tail's shifted.
			const d = up.delta;
			const old = this.units;
			units = new Array<DocUnit>(up.lo + mid.length + old.length - up.hi);
			let w = 0;
			for (let i = 0; i < up.lo; i++) units[w++] = old[i];
			for (const u of mid) units[w++] = u;
			for (let i = up.hi; i < old.length; i++) {
				const u = old[i];
				if (d === 0) units[w++] = u;
				else {
					const moved: DocUnit = { id: u.id, from: u.from + d, start: u.start + d, end: u.end + d, parts: u.parts, opens: u.opens };
					carryUnit(u, moved); // same text: fingerprint, hidden state, outline entry, tags and memo carried, never re-read
					units[w++] = moved;
				}
			}
		} else {
			I = this.units;
			const ids = assignIds(
				up.units.map((r) => next.slice(r.from, r.end)),
				I.map((u) => ({ id: u.id, text: this.text.slice(u.from, u.end) })),
				offsetCandidates(I, up.units, edit, this.text, next),
			);
			units = mid = up.units.map((r, i) => unit(r, ids[i]));
		}
		const doc = new DocImpl<S>({ adapter: this.adapter, session: this.session, text: next, state: up.state, units, fm: this.#fm, factsMemo: this.#factsMemo });
		// A splice that replaced its run one for one, with every opener the same unit as before, leaves the groups as they
		// were: the units around it are shared or shifted with their `opens` and ids. A key in a deck of sections then
		// derives no group list.
		let groupsSame = up.kind === 'splice' && I.length === mid.length;
		for (let k = 0; groupsSame && k < I.length; k++) groupsSame = I[k].opens === mid[k].opens && (!I[k].opens || I[k].id === mid[k].id);
		if (up.kind === 'splice') leaveLineage(this, doc, I, mid.length, lo, edit);
		return { doc, change: changeOf(this, doc, slidesChanged(this, doc, I, mid, lo), true, lo, groupsSame) };
	}

	/** The Doc after an exact transition (`applyOps`): the same line, sharing the settings and facts memos. */
	derive(text: string, state: S, units: DocUnit[]): DocImpl<S> {
		return new DocImpl<S>({ adapter: this.adapter, session: this.session, text, state, units, fm: this.#fm, factsMemo: this.#factsMemo });
	}
}

/** The Doc as `applyOps` (./apply.ts) drives it: the public `Doc`, plus the two transitions it runs and the front matter
 *  it reads. Only `docCore.of` hands one out, so a Doc another library made never reaches the planner. */
export interface DocCore<S> extends Doc<S> {
	frontMatter(): { text: string; registry: LensRegistry };
	advance(next: string, span: EditSpan | undefined, trusted: boolean): { doc: DocCore<S>; change: Change };
	derive(text: string, state: S, units: DocUnit[]): DocCore<S>;
}

/**
 * THE HOOKS `applyOps` RUNS ON. `applyOps` lives in ./apply.ts, which the package builds as its own entry
 * (`@laticent/lente/apply`), so a host that only types never loads the planner, the result check or the receipts: the
 * Studio fetches them with its first slide op. The Doc's state stays here, ONCE: the class, the id counter and the
 * WeakMaps of fingerprints, hidden states and outline entries. The build puts this module in a chunk both entries
 * share, so a Doc from `openDoc` is the one `applyOps` takes. Internal: index.ts does not re-export it.
 */
export const docCore = {
	/** The Doc's internals, or null for a Doc that `openDoc` did not make. */
	of<S>(doc: Doc<S>): DocCore<S> | null {
		return doc instanceof DocImpl ? doc : null;
	},
	/** A new unit id in `session`, from the one counter typing mints from too. */
	mintId(session: string): SlideId {
		return `s${idCounter++}~${session}`;
	},
	/** `u` holds the same text as `old` at a new place: it carries `old`'s fingerprint, hidden state and outline entry. */
	carry(old: DocUnit, u: DocUnit): void {
		carryUnit(old, u);
	},
	/** The change from `a` to `b`, reading only the run that changed (`I` old, `mid` new, both starting at `lo`). */
	change<S>(a: DocCore<S>, b: DocCore<S>, I: readonly DocUnit[], mid: readonly DocUnit[], lo: number): Change {
		const x = a as DocImpl<S>;
		const y = b as DocImpl<S>;
		return changeOf(x, y, slidesChanged(x, y, I, mid, lo), true, lo);
	},
};

/** Added, removed, moved and edited units within the run that changed (`I` old, `mid` new, both starting at `lo`). */
function slidesChanged<S>(a: DocImpl<S>, b: DocImpl<S>, I: readonly DocUnit[], mid: readonly DocUnit[], lo: number): Change['slides'] {
	const oldAt = new Map(I.map((u, i) => [u.id, i]));
	const newIds = new Set(mid.map((u) => u.id));
	const added: SlideId[] = [];
	const edited: SlideId[] = [];
	const kept: number[] = []; // old positions of kept units, in new order
	const keptIds: SlideId[] = [];
	for (let j = 0; j < mid.length; j++) {
		const u = mid[j];
		const i = oldAt.get(u.id);
		if (i === undefined) {
			added.push(u.id);
			continue;
		}
		kept.push(i);
		keptIds.push(u.id);
		const ta = a.unitText(lo + i);
		const tb = b.unitText(lo + j);
		if (ta !== tb && normalizeUnit(ta) !== normalizeUnit(tb)) edited.push(u.id);
	}
	const removed = I.filter((u) => !newIds.has(u.id)).map((u) => u.id);
	// The touched units' texts on each side, so the lens read needs no id lookup over the deck.
	const before = new Map<SlideId, string>();
	const after = new Map<SlideId, string>();
	const wasEdited = new Set(edited);
	for (let i = 0; i < I.length; i++) if (!newIds.has(I[i].id) || wasEdited.has(I[i].id)) before.set(I[i].id, a.unitText(lo + i));
	for (let j = 0; j < mid.length; j++) if (!oldAt.has(mid[j].id) || wasEdited.has(mid[j].id)) after.set(mid[j].id, b.unitText(lo + j));
	// Moved: kept units off the longest run that kept its order (patience LIS over old positions).
	const moved: SlideId[] = [];
	if (kept.length > 1) {
		const tails: number[] = [];
		const prevOf = new Array<number>(kept.length);
		for (let k = 0; k < kept.length; k++) {
			let l = 0;
			let h = tails.length;
			while (l < h) {
				const m = (l + h) >> 1;
				if (kept[tails[m]] < kept[k]) l = m + 1;
				else h = m;
			}
			prevOf[k] = l > 0 ? tails[l - 1] : -1;
			tails[l] = k;
		}
		const onRun = new Set<number>();
		for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prevOf[k]) onRun.add(k);
		for (let k = 0; k < kept.length; k++) if (!onRun.has(k)) moved.push(keptIds[k]);
	}
	for (const id of moved) after.set(id, b.unitText(lo + mid.findIndex((u) => u.id === id)));
	const out = { added, removed, moved, edited };
	touchedTexts.set(out, { before, after });
	return out;
}

const EMPTY_FACTS: Readonly<Record<string, unknown>> = Object.freeze({});

/** `memberOf` (./project.ts) through a carrier the caller holds: a contradiction (`brief -brief`) is out. */
function memberWith(carrier: LensTagCarrier, src: string, l: LensDef): boolean {
	return memberTags(parseTagsWith(carrier, src), l);
}

/** Whether a unit with tags `t` is in lens `l` (./project.ts `memberOf`, over tags already read). */
export function memberTags(t: SlideTags, l: LensDef): boolean {
	if (t.include.has(l.id) && t.exclude.has(l.id)) return false;
	return l.base === 'all' ? !t.exclude.has(l.id) : t.include.has(l.id);
}

/** The lenses a change touches, read from the units it changed only (never a pass over the deck for a keystroke). */
function lensesChanged<S>(a: DocImpl<S>, b: DocImpl<S>, s: Change['slides'], lo: number | undefined): Change['lenses'] {
	const fmA = a.frontMatter();
	const fmB = b.frontMatter();
	const lenses = fmB.registry.lenses.filter((l) => l.id !== FULL_LENS_ID);
	if (!lenses.length && fmA.registry.lenses.length <= 1) return { invalidated: [], deapproved: [] };
	const carrier = a.adapter.rules.tags;
	const member = (src: string, l: LensDef) => memberWith(carrier, src, l);
	const invalid = new Set<LensId>();
	const deapproved = new Set<LensId>();
	// A lens whose own record changed (added, removed, re-based, relabeled). Writing its `approved` value alone changes
	// nothing a reader sees, so it is neither: approving a lens never reports it de-approved. Today's hash binds the base.
	const rebased = new Set<LensId>();
	if (fmA.text !== fmB.text) {
		const shape = (l: LensDef) => JSON.stringify({ ...l, approved: undefined });
		const before = new Map(fmA.registry.lenses.map((l) => [l.id, l]));
		for (const l of fmB.registry.lenses) {
			const was = before.get(l.id);
			if (!was || shape(was) !== shape(l)) invalid.add(l.id);
			if (was && was.base !== l.base) rebased.add(l.id);
		}
		for (const l of fmA.registry.lenses) if (!fmB.registry.lenses.some((m) => m.id === l.id)) invalid.add(l.id);
	}
	const memberMoved = new Set<LensId>();
	const touched = touchedTexts.get(s);
	const textA = (id: SlideId) => touched?.before.get(id) ?? a.unitText(a.indexOf(id));
	const textB = (id: SlideId) => touched?.after.get(id) ?? b.unitText(b.indexOf(id));
	for (const l of lenses) {
		let hit = false;
		for (const id of s.added) if (member(textB(id), l)) hit = true;
		for (const id of s.removed) if (!hit && member(textA(id), l)) hit = true;
		for (const id of s.edited) if (!hit && (member(textA(id), l) || member(textB(id), l))) hit = true;
		for (const id of s.moved) if (!hit && member(textB(id), l)) hit = true;
		if (hit) memberMoved.add(l.id);
	}
	// A projection pairs each member with its author index, and today's approval hash binds that index: after any
	// structural change (a unit added, removed or moved, even when the count holds) every lens with a member at or after
	// the changed run moved. Read only on a structural change, never for a keystroke.
	if (lo !== undefined && (s.added.length || s.removed.length || s.moved.length)) {
		for (const l of lenses) {
			if (memberMoved.has(l.id)) continue;
			for (let i = b.units.length - 1; i >= lo; i--) {
				if (member(b.unitText(i), l)) {
					memberMoved.add(l.id);
					break;
				}
			}
		}
	}
	for (const id of memberMoved) invalid.add(id);
	// Approved lenses whose hash input moved: a member's text or author index, or the base. Known gaps, both advisory:
	// a line-end-only change inside a member (the Studio's slide text keeps a `\r`, the one normalization drops it), and
	// over-reports on edits the hash does not see (an append after the last member, a `single` lens's later members).
	for (const l of lenses) if (l.approved && (memberMoved.has(l.id) || rebased.has(l.id))) deapproved.add(l.id);
	return { invalidated: [...invalid], deapproved: [...deapproved] };
}

/** `groupsSame`: the caller knows the groups did not change (a splice that kept every opener where it was), so they are
 *  not derived and compared. */
function changeOf<S>(a: DocImpl<S>, b: DocImpl<S>, slides: Change['slides'], typed: boolean, lo: number | undefined, groupsSame = false): Change {
	const same = a === b;
	let land: SlideId | undefined;
	if (slides.removed.length) {
		// The unit now at the first removed one's place, else the last unit (the removed one was last).
		const first = a.indexOf(slides.removed[0]);
		land = b.units[Math.min(first, b.units.length - 1)]?.id;
	}
	let lenses: Change['lenses'] | undefined;
	const change: Change = {
		get revision() {
			return b.revision;
		},
		get base() {
			return a.revision;
		},
		slides,
		sections: { changed: typed && !same && !groupsSame && !sameGroups(a.groups, b.groups) },
		context: { changed: !same && (a.adapter.source.frontMatter?.(a.state, a.text) ?? '') !== (b.adapter.source.frontMatter?.(b.state, b.text) ?? '') },
		get lenses() {
			lenses ??= same ? { invalidated: [], deapproved: [] } : lensesChanged(a, b, slides, lo);
			return lenses;
		},
		...(land !== undefined ? { land } : {}),
	};
	return change;
}

// ── Pages (the state machine note §6; spine §7) ───────────────────────────────

/** One page a document makes: part `part` of unit `slide`, piece `piece` of that part (a pane the host splits off at this
 *  size, else 0), and its 1-based place among the pages. A position in a view, never an address for an edit (spine §2). */
export type Page = { readonly slide: SlideId; readonly part: number; readonly piece: number; readonly number: number };

export interface PagesOptions {
	/** Only this lens's members, in author order (a `single` lens: its first). Absent or `full`: every unit. `author` or
	 *  `chat` (built in, §3.5): every unit, hidden ones included. */
	lens?: LensId;
	/** How many pieces a unit's last part splits into at the size the caller renders (Lattice: a panes slide the engine
	 *  splits on a square, tall, story or mobile deck, or one whose panes do not fit). Absent: 1, every unit whole. The
	 *  host passes it per call, because its rule may load on demand (the Studio's pane rule lives in the lint core). */
	pieces?(unitText: string): number;
}

/**
 * THE `pages` VIEW (spine §7): the pages the document renders from its source alone. Every part of every unit that
 * renders, pieces split as `o.pieces` says; a hidden unit, and one the source says renders nothing, take none. What only
 * a render knows (Lattice: the measured split and the structural auto-split) is not here: a render's own pages map back
 * through `pageOf`. Its sibling, the `written` view, is `doc.units` itself.
 */
export function pages<S>(doc: Doc<S>, o: PagesOptions = {}): Page[] {
	const out: Page[] = [];
	const which = pagesLens(doc, o.lens);
	if (!which) return out;
	const { lens, withHidden } = which;
	const renders = doc.adapter.source.renders;
	for (let i = 0; i < doc.units.length; i++) {
		if (lens && !memberTags(doc.tags(i), lens)) continue;
		const u = doc.units[i];
		if (renders && !renders(doc.state, i)) continue;
		if (doc.hidden(i) && !withHidden) {
			if (lens?.single) break;
			continue;
		}
		const k = o.pieces ? Math.max(1, Math.trunc(o.pieces(doc.unitText(i))) || 1) : 1;
		for (let p = 0; p < u.parts.length; p++) {
			const n = p === u.parts.length - 1 ? k : 1;
			for (let q = 0; q < n; q++) out.push({ slide: u.id, part: p, piece: q, number: out.length + 1 });
		}
		if (lens?.single) break;
	}
	return out;
}

/** Which units `pages` reads for `lensId`: the registry lens whose members it keeps (none: every unit), and whether hidden
 *  units count; null for a lens the document does not have. `author` and `chat` keep hidden units (§3.5): the author
 *  edits them, and the chat may read and address them. */
function pagesLens<S>(doc: Doc<S>, lensId: LensId | undefined): { lens?: LensDef; withHidden: boolean } | null {
	const withHidden = isAuthorSideLens(lensId);
	if (!lensId || lensId === FULL_LENS_ID || withHidden) return { withHidden };
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	return lens ? { lens, withHidden } : null;
}

/** Where one page of a render comes from: part `part` of unit `slide`, piece `piece` of it (spine §7, `pageOf`). */
export type PageRef = { readonly slide: SlideId; readonly part: number; readonly piece: number; readonly hidden: boolean };

/**
 * THE RENDER'S OWN ORDER (spine §7, option D): every page a full render makes from the source, in order, HIDDEN ones
 * included, because a render keeps a hidden slide in its document (marked) and numbers its stamps over it. A unit the
 * source says renders nothing is not here. A host maps a render's stamp to its index here, and `pageOf` is that lookup:
 * the spine keeps no render map, so no render can be folded into the wrong revision. What only a render makes (Lattice:
 * the measured and structural splits) is the host's suffix on the stamp, never a page here.
 */
export function rendered<S>(doc: Doc<S>, o: Pick<PagesOptions, 'pieces'> = {}): PageRef[] {
	const out: PageRef[] = [];
	const renders = doc.adapter.source.renders;
	for (let i = 0; i < doc.units.length; i++) {
		if (renders && !renders(doc.state, i)) continue;
		const u = doc.units[i];
		const hidden = doc.hidden(i);
		const k = o.pieces ? Math.max(1, Math.trunc(o.pieces(doc.unitText(i))) || 1) : 1;
		for (let p = 0; p < u.parts.length; p++) {
			const n = p === u.parts.length - 1 ? k : 1;
			for (let q = 0; q < n; q++) out.push({ slide: u.id, part: p, piece: q, hidden });
		}
	}
	return out;
}

/** Open a Doc on `text` with this host's adapter. Every Doc in this process shares one session nonce, minted at load, and
 *  one id counter, so no two units in the process ever share an id. A nonce is never restored from outside: a restored
 *  nonce would meet a restarted counter and reissue an old id. */
export function openDoc<S>(adapter: DocAdapter<S>, text: string): Doc<S> {
	const src = String(text ?? '');
	const session = PROCESS_SESSION;
	const { state, units: spans } = adapter.source.open(src);
	const units = spans.map((s): DocUnit => ({ id: `s${idCounter++}~${session}`, from: s.from, start: s.start, end: s.end, parts: s.parts, opens: s.opens === true }));
	return new DocImpl<S>({ adapter, session, text: src, state, units, factsMemo: new Map() });
}
