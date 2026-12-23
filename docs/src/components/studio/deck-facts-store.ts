/**
 * THE DECK FACTS STORE: each deck's slide structure, kept beside its page count under the same `fnv` fingerprint
 * (#4482, #4491). Per deck: each slide's layout and classes (Lente's `slide.component`, `variant`, `modifiers`,
 * `unrecognized`, `hidden`), its panes with theirs (`pane.component`, `variant`, `modifiers`, `unrecognized`,
 * `classWords`), the deck-wide `components` union, and the images its shown slides use. A later loader asks "which
 * layouts, class words, CSS modules does this deck need" without parsing any deck.
 *
 * LAZY: the save hook imports this chunk after a save of the open deck (use-local-save.ts), never at first paint; its
 * first save loads lib/core/deck-facts.mjs from the engine build (`esm/deck-facts.js`, playground/deck-facts-source.js)
 * and installs its readers (`DECK_FACTS_RULES`) into the page's own lente-host, the copy the editor's Doc comes from, so
 * `doc.facts()` answers there too. The record reads the editor's Doc, split under the deck's plugin admission, with
 * deck-facts' own readers over its slides (`recordsFor`, the `components` and `media` folds): no second parse. Not the
 * `pages.*` folds: they call the build's own Lente functions, whose memos are not the page's. Nothing here runs on the
 * typing path.
 *
 * TWO KEYS (plan: https://github.com/Laticent/lattice/pull/4491#issuecomment-7979580933):
 * - `lattice-studio-facts-<id>`: the compact record. Every layout and class word once in `n`; slides refer to them by
 *   index; empty tails dropped, so a plain slide is `[3]`. No fingerprint: the index holds it.
 * - `lattice-studio-facts-index`: `{ v, h, n, d: { id: [of, layouts, words, unread?] } }`, one name table across decks, shown slides
 *   only, under the deck-facts catalog `h` it was classified with. `of` is the fingerprint the deck's record describes. A deck's record counts only while `of` equals the list
 *   mirror's `[4]` (the fingerprint of the deck's current text, studio-store `listEntry`); any other deck answers
 *   unknown, never "no".
 *
 * ONE WRITE PER BURST: a save only notes the deck; a flush ~2 s after the last save (at once on another deck's save, or
 * when the page hides) writes the record when its content changed, THEN the index entry. A words-only burst writes the
 * index alone. Index last, so a record write that fails leaves the old `of` and the deck reads unknown.
 */

import type { DeckIndex } from '@/lib/deck-outline';
import { normalizeSourceText } from '@/lib/normalize-source-text';
import { deckPluginsOff } from '@/lib/plugin-admission';
import { loadDeckFacts } from '@/playground/deck-facts-source.js';
import { setDeckFactsRules } from '../../../../lib/core/lente-host.mjs';
import { LIST_TITLES_LS, shelfInternals } from './studio-store';

export const FACTS_PREFIX = 'lattice-studio-facts-';
export const FACTS_INDEX_LS = 'lattice-studio-facts-index';
/** How long after the last save the flush waits: one write per run of typing, not per 400 ms save. */
export const FACTS_FLUSH_MS = 2000;

/** One pane: [layout, variant, modifiers, unrecognized, classWords], indexes into the record's `n`, empty tail dropped. */
export type PaneRow = [number, number[]?, number[]?, number[]?, number[]?];
/** One slide: [layout, variant, modifiers, unrecognized, hidden (1/0), panes], empty tail dropped. */
export type SlideRow = [number, number[]?, number[]?, number[]?, (0 | 1)?, PaneRow[]?];
export type FactsRecord = { v: 1; n: string[]; s: SlideRow[]; c: number[]; i: string[] };
/** Per deck: [of, layouts, class words, unread]: `unread` is 1 when a shown slide or pane holds a word no catalog knows,
 *  which might name any layout, so "does it use X" answers unknown rather than no (deck-facts `usesLayout`). */
export type FactsIndex = { v: 1; h: string; n: string[]; d: Record<string, [of: string, layouts: number[], words: number[], unread?: 1]> };
type Core = Awaited<ReturnType<typeof loadDeckFacts>>;
type Doc = DeckIndex['doc'];
/** deck-facts, once loaded (`loadFacts`). Until then nothing is written, and every deck reads unknown. */
let core: Core | null = null;
/** Load deck-facts from the engine build, once, and install its readers into the page's lente-host; the save hook starts
 *  it. The readers (`decksUsing`, `deckFacts`) answer unknown until it resolves: a caller that needs answers awaits it. */
export function loadFacts(): Promise<Core> {
	return loadDeckFacts().then((m) => {
		setDeckFactsRules(m.DECK_FACTS_RULES);
		return (core = m);
	});
}
/** What the index was classified under: the deck-facts catalog, and the host's plugin defaults. Another catalog may read
 *  a word as a layout this one called a modifier; other defaults admit other plugins, and a `$$` read as math under one
 *  and as text under another holds different comments (`LatticePlayground.setPluginDefaults` changes them with no edit).
 *  An index under either other reads as empty (every deck unknown) and is rebuilt deck by deck. With deck-facts not
 *  loaded there is no catalog, and no index reads as current. */
const catalog = (): string | null =>
	core ? `${String(core.CATALOG_HASH).slice(0, 12)}|${(typeof window !== 'undefined' && window.LatticePlayground?.pluginDefaultsKey?.()) || '*'}` : null;
/** The plugins the build's boundary parser was last told are off (`setFactsPluginsOff`), joined: set only when a deck's
 *  differ, since each call moves the parser's generation and starts deck-facts' caches over. */
let appliedOff = '';
/** A slide or a pane as Lente's deck facts give it (lib/core/deck-facts.mjs `slideFacts`). */
type Classes = { component: string; variant: string[]; modifiers: string[]; unrecognized: string[] };
type SlideFacts = Classes & { hidden: boolean; panes: (Classes & { classWords: string[] })[] };

// Storage through studio-store's own helpers: a failed read is null, a refused write is false.
const read = <T>(key: string): T | null => shelfInternals.read<T>(key);
const write = (key: string, raw: string): boolean => shelfInternals.writeOrError(key, raw) === null;
const fingerprint = (text: string) => shelfInternals.fnv(normalizeSourceText(text));
/** The fingerprint of each deck's current text, as the list mirror stores it beside the page count. */
function currentOf(): Record<string, string | undefined> {
	const titles = read<Record<string, unknown[]>>(LIST_TITLES_LS) ?? {};
	const out: Record<string, string | undefined> = {};
	for (const [id, e] of Object.entries(titles)) out[id] = Array.isArray(e) && typeof e[4] === 'string' ? e[4] : undefined;
	return out;
}

/** A name table: each word once, by first use. */
function table() {
	const n: string[] = [];
	const at = new Map<string, number>();
	const id = (w: string) => {
		let k = at.get(w);
		if (k === undefined) {
			k = n.length;
			n.push(w);
			at.set(w, k);
		}
		return k;
	};
	return { n, id, ids: (ws: readonly string[]) => ws.map(id) };
}
/** Drop the empty tail of a row: `[]` lists and a 0 flag at the end. */
function trim<T extends unknown[]>(row: T): T {
	while (row.length > 1) {
		const last = row[row.length - 1];
		if (last === 0 || (Array.isArray(last) && last.length === 0)) row.pop();
		else break;
	}
	return row;
}

/** The compact record of one revision of a deck: its Lente Doc (`DeckIndex.doc`), read through deck-facts. */
export function factsRecord(doc: Doc): FactsRecord {
	const c = core;
	if (!c) throw new Error('deck-facts is not loaded: await loadFacts() first');
	const t = table();
	const s = (c.recordsFor(doc) as [string, SlideFacts][]).map(([, f]) =>
		trim<SlideRow>([
			t.id(f.component),
			t.ids(f.variant),
			t.ids(f.modifiers),
			t.ids(f.unrecognized),
			f.hidden ? 1 : 0,
			f.panes.map((p) => trim<PaneRow>([t.id(p.component), t.ids(p.variant), t.ids(p.modifiers), t.ids(p.unrecognized), t.ids(p.classWords)])),
		]),
	);
	return { v: 1, n: t.n, s, c: t.ids((c.derivedFact(doc, 'components') as { value: string[] }).value), i: imagesOf(c, doc) };
}
/** The planned image list: each image source the shown slides use, once, in slide order. A separate piece, so it can
 *  change or drop out alone (the owner's reading of "planned image list" is open, 2026-12-23). */
function imagesOf(c: Core, doc: Doc): string[] {
	const media = (c.derivedFact(doc, 'media') as { value: { kind: string; src: string }[] }).value;
	return [...new Set(media.filter((m) => m.kind === 'image' && m.src).map((m) => m.src))];
}

/** The words a deck's shown slides use: layouts (`components`) and every class word, the panes' included. */
function wordsOf(r: FactsRecord): { layouts: string[]; words: string[]; unread: boolean } {
	const words = new Set<number>();
	let unread = false;
	const add = (xs: number[] | undefined) => {
		for (const x of xs ?? []) words.add(x);
	};
	for (const row of r.s) {
		if (row[4] === 1) continue;
		words.add(row[0]);
		add(row[1]);
		add(row[2]);
		add(row[3]);
		if (row[3]?.length) unread = true;
		for (const p of row[5] ?? []) {
			if (p[3]?.length) unread = true;
			words.add(p[0]);
			add(p[1]);
			add(p[2]);
			add(p[3]);
			add(p[4]);
		}
	}
	return { layouts: r.c.map((x) => r.n[x]), words: [...words].map((x) => r.n[x]), unread };
}

// ── The burst ────────────────────────────────────────────────────────────────────────────────────────────────────
/** The decks noted since the last flush, by id. One while deck-facts is in (another deck's save flushes the first); more
 *  only while it loads, so a burst that outruns the load loses no deck. */
const pending = new Map<string, DeckIndex>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

/**
 * The open deck `id` was saved, and the editor's index `ix` is of the very text saved (the save hook checks
 * `ix.source === src`, as it does for the page count). Noted, not written: the flush writes once per burst. Another
 * deck's save flushes this one first. The first save starts loading deck-facts.
 */
export function factsSaved(id: string, ix: DeckIndex): void {
	if (!core) void loadFacts().catch(() => {});
	else if (pending.size && !pending.has(id)) flushFacts();
	pending.set(id, ix);
	if (timer) clearTimeout(timer);
	timer = setTimeout(flushFacts, FACTS_FLUSH_MS);
	if (!listening && typeof addEventListener === 'function') {
		listening = true;
		addEventListener('pagehide', flushFacts);
		addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'hidden') flushFacts();
		});
	}
}

/** Write each noted deck's record (when it changed) and then its index entry. False unless every one was written as
 *  current. While deck-facts loads, the decks stay noted and flush once it is in; a load that fails writes nothing, and a
 *  page that closes first writes nothing either (those decks read unknown until their next save). */
export function flushFacts(): boolean {
	if (timer) clearTimeout(timer);
	timer = null;
	if (!pending.size) return false;
	if (!core) {
		loadFacts().then(() => flushFacts(), () => {});
		return false;
	}
	const decks = [...pending];
	pending.clear();
	let all = true;
	for (const [id, ix] of decks) all = flushDeck(id, ix) && all;
	return all;
}
function flushDeck(id: string, ix: DeckIndex): boolean {
	const p = { id, ix };
	const of = fingerprint(p.ix.source);
	const current = currentOf();
	const index = readIndex();
	// The list entry must name this very text: a newer save stored none (a pending keystroke), and its own flush follows.
	// When the entry still names an older text (its best-effort write was refused, a full storage), the index entry may
	// name that same older text and would read as current: it goes, and the deck reads unknown until a save lands.
	if (current[p.id] !== of) {
		if (index.d[p.id]) {
			delete index.d[p.id];
			write(FACTS_INDEX_LS, JSON.stringify(index));
		}
		return false;
	}
	if (index.d[p.id]?.[0] === of) return true;
	// The build's boundary parser reads each slide's classes: under the deck's admission, as the editor's copy splits it.
	const off = deckPluginsOff(p.ix.source);
	if (core && off.join(',') !== appliedOff) {
		core.setFactsPluginsOff(off);
		appliedOff = off.join(',');
	}
	const record = factsRecord(p.ix.doc);
	const raw = JSON.stringify(record);
	if (localStorageRaw(FACTS_PREFIX + p.id) !== raw && !write(FACTS_PREFIX + p.id, raw)) return false;
	return writeIndex(index, p.id, of, record, current);
}

/** The stored record as raw text, to compare with the new one byte for byte (`read` parses, and a parse would cost the
 *  compare it saves). */
function localStorageRaw(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function readIndex(): FactsIndex {
	const h = catalog() ?? '';
	const v = read<FactsIndex>(FACTS_INDEX_LS);
	return h && v && v.v === 1 && v.h === h && Array.isArray(v.n) && v.d && typeof v.d === 'object' ? v : { v: 1, h, n: [], d: {} };
}
/** The index with deck `id`'s entry set, decks no longer listed dropped (their records removed), and the name table
 *  rebuilt from the entries left, so a word no deck uses leaves it. */
function writeIndex(index: FactsIndex, id: string, of: string, record: FactsRecord, current: Record<string, string | undefined>): boolean {
	const entries: Record<string, { of: string; layouts: string[]; words: string[]; unread: boolean }> = {};
	for (const [k, [o, l, w, u]] of Object.entries(index.d)) {
		if (k === id) continue;
		if (!(k in current)) {
			try {
				localStorage.removeItem(FACTS_PREFIX + k);
			} catch {
				/* best effort: a stray record no index entry names is never read */
			}
			continue;
		}
		entries[k] = { of: o, layouts: l.map((x) => index.n[x]), words: w.map((x) => index.n[x]), unread: u === 1 };
	}
	entries[id] = { of, ...wordsOf(record) };
	const t = table();
	const d: FactsIndex['d'] = {};
	for (const [k, e] of Object.entries(entries)) d[k] = e.unread ? [e.of, t.ids(e.layouts), t.ids(e.words), 1] : [e.of, t.ids(e.layouts), t.ids(e.words)];
	return write(FACTS_INDEX_LS, JSON.stringify({ v: 1, h: index.h, n: t.n, d } satisfies FactsIndex));
}

// ── The readers ──────────────────────────────────────────────────────────────────────────────────────────────────
/** Deck `id`'s record, when it describes the deck's current text; null when unknown. */
export function deckFacts(id: string): FactsRecord | null {
	const entry = readIndex().d[id];
	if (!entry || currentOf()[id] !== entry[0]) return null;
	return read<FactsRecord>(FACTS_PREFIX + id);
}

/**
 * Which decks use `word` (a layout, or any class word with `{ classes: true }`) on a shown slide, from two reads: the
 * index and the list mirror. `ids`: the decks to ask about (the caller's deck list); by default every deck the mirror
 * holds, which leaves out a deck never saved. A deck with no current record is `unknown`, never `no`; so is a deck whose shown slides
 * hold a word no catalog knows, when it does not name `word` (deck-facts `usesLayout`).
 */
export function decksUsing(word: string, o: { classes?: boolean; ids?: readonly string[] } = {}): { yes: string[]; no: string[]; unknown: string[] } {
	const index = readIndex();
	const current = currentOf();
	const k = index.n.indexOf(word);
	const out = { yes: [] as string[], no: [] as string[], unknown: [] as string[] };
	for (const id of o.ids ?? Object.keys(current)) {
		const e = index.d[id];
		if (!e || !current[id] || e[0] !== current[id]) out.unknown.push(id);
		else if (k >= 0 && (o.classes ? e[2] : e[1]).includes(k)) out.yes.push(id);
		else if (e[3] === 1) out.unknown.push(id);
		else out.no.push(id);
	}
	return out;
}

/** Tests only: drop the pending burst and its timer. */
export function resetFactsForTests(): void {
	if (timer) clearTimeout(timer);
	timer = null;
	pending.clear();
	appliedOff = '';
}
