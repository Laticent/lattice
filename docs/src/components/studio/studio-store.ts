import { buildDeckIndex, type DeckIndex } from '@/lib/deck-outline';
import { normalizeSourceText } from '@/lib/normalize-source-text';
import { bothTyped } from '@/lib/vault/text-steps';
import { deckTitle } from '../../../../lib/core/deck-title.mjs';
import { pageRuns } from '../../../../lib/core/lente-host.mjs';
import { paragraphLine } from '../../../../lib/core/slide-title.mjs';
import { splitSlides } from '../../lib/deck-lint';
import { frontMatterBlock, frontMatterKeySpan, frontMatterValue, stripFrontMatter } from '../../lib/front-matter';
import BUILTIN_PAGES from './builtin-pages.json';
import { CHAT_CAP, CHAT_TRACE_KEEP } from './chat-limits';
import { CHAT_DOC_PREFIX, CHAT_PREFIX, chatChars, clearChats, dropChat, NOT_A_THREAD, readChat, writeChat } from './chat-store';
import { appendCheckpoint, type Checkpoint, checkpointBytes, clearCheckpoints, dropCheckpoints, mapCheckpoints, readCheckpoints, replaceCheckpoints, SNAP_CAP, SNAP_PREFIX } from './checkpoint-store';
import { bindShelf, TAB_LOCK, TYPED_PREFIX } from './deck-shelf-bridge';
import { DECKS, deckSource, type StudioDeck } from './decks';
import { asImageLook, DEFAULT_IMAGE_LOOK, DEFAULT_IMAGE_MODEL, type ImageLook } from './image-look';
import { forgetSavedSlide, SAVED_SLIDE_KEY } from './saved-slide-core';
import { COMMENTS_KEY_PREFIX, clearComments } from './slide-comments';
import { sizeFromSource } from './slide-size';
import { setTitleField } from './slide-title-edit.mjs';
import { DEFAULT_LANGUAGE, detectLanguage } from './studio-language';
import { EARLY_PREFIX, type Early, earlyTyped, sumOf as fnv, newPageName } from './typed-early';

// Studio persistence — localStorage-backed, Studio-scoped (feybon-studio-*).
// Three concerns, kept independent so a corrupt value in one never breaks the
// others (every read is try/caught and falls back):
//   1. The deck INDEX — which decks exist, their titles + order (seeded from the
//      built-in DECKS, then user-mutable: new / rename / delete).
//   2. Per-deck edited SOURCE — your edits, so switching decks and coming back
//      restores what you wrote (the gap this closes).
//   3. SETTINGS — the Workspace/Inspector toggles that should survive a reload.

const INDEX_LS = 'feybon-studio-deck-index'; // [{id,title,builtin}]
// Exported so the storage-overlay's category matchers can be drift-tested against
// the REAL prefix (storage-metrics.test.ts) — a rename here then fails that test
// instead of silently mis-bucketing the overlay's breakdown.
export const SRC_PREFIX = 'feybon-studio-src-'; // + deckId → edited source
/** + deckId → the hash of the source the Studio itself last wrote (Filo's reload sidecar, studio-filo-persist.ts).
 *  Its own prefix, never under SRC_PREFIX: a prefix scan for sources must not read it as a deck. */
export const FILO_SUM_PREFIX = 'feybon-studio-filo-sum-';
/** `{ [deckId]: [storedLength, listTitle | null] }`: `saveSource`'s mirror of each stored deck's list
 *  title, so the deck list need not parse every deck to name it (see `loadDeckList`). */
export const LIST_TITLES_LS = 'feybon-studio-list-titles';
// THE DECK LAST USED, IN ANY TAB: { deckId, slideIndex, line?, col? }. Every tab shares it and the last tab to move writes
// it, so it answers only "which deck does a NEW tab open". A tab's own open deck is `TAB_SS` (below): reading this key as
// "my deck" let a switch in one tab stop the others from taking each other's edits live, and the next save from a stale
// editor erased the other tab's save (followups.d/4323-p2, PR "each tab has its own open deck").
const ACTIVE_LS = 'feybon-studio-active';
// THIS TAB'S OWN OPEN DECK, same shape: sessionStorage, so it survives a reload of this tab and never reaches another.
const TAB_SS = 'feybon-studio-tab-deck';
export const SETTINGS_LS = 'feybon-studio-settings'; // { validation, pageNumbers, headerFooter, language }
const INSTRUCTIONS_LS = 'feybon-studio-instructions'; // CLOUD standing instructions (free text)
const ONDEVICE_INSTRUCTIONS_LS = 'feybon-studio-ondevice-instructions'; // ON-DEVICE standing instructions (free text, capped)

function read<T>(key: string): T | null {
	try {
		const v = localStorage.getItem(key);
		return v ? (JSON.parse(v) as T) : null;
	} catch {
		return null;
	}
}
function write(key: string, value: unknown): boolean {
	return writeOrError(key, JSON.stringify(value)) === null;
}
/** Store an already-serialized value, handing back what was thrown (a full quota is a
 *  `QuotaExceededError`), or null. */
function writeOrError(key: string, raw: string): unknown {
	try {
		localStorage.setItem(key, raw);
		return null;
	} catch (e) {
		/* storage full / unavailable — non-fatal to the caller, but see saveSource */
		return e ?? new Error('localStorage write failed');
	}
}
function remove(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		/* storage unavailable — non-fatal */
	}
}

// ── The deck's title IS its first heading ──────────────────────────────────
// A deck has ONE name and the deck itself carries it: the `title:` front-matter
// override when the author set one, else the first heading in the source.
// Everything that shows a deck title (the switcher, the header, ⌘K, Share, the
// export filename) resolves it through `resolveTitle`, so typing a real `# Title`
// renames the deck everywhere with no second step — the bug this closes was a
// new deck staying "Untitled deck" in the switcher forever after its heading
// changed — and a deck that needs a shelf name distinct from its cover says so in
// one directive instead of writing that name onto the slide. The stored index
// label is only a FALLBACK (a deck with neither override nor heading) plus a
// mirror for the surfaces that read localStorage before the app hydrates;
// `syncDerivedTitle` keeps that mirror fresh, and Rename rewrites whichever of the
// two the title actually came from (`retitleSource`) rather than storing a name
// that disagrees with the deck.

/** The deck's title by the one rule (lib/core/deck-title.mjs `deckTitle`, owner event eb0218b2): the front matter's
 *  `title:`, else slide 1's title (any heading level, ATX or setext, else its record's `title`). The skips matter
 *  twice over: a `# install deps` line in a bash block, or a `<!-- Notes: # rewrite this -->` aside, is not the
 *  deck's title, and since Rename WRITES the title's span back, treating one as the title would destroy the
 *  author's code or note. */
const titleOf = (source: string) => deckTitle(String(source ?? ''));

/** Slide 1's heading as its author wrote it, front matter aside: RAW, no markdown stripping, no length cap (a setext heading's lines
 *  joined by a space). Null when the deck has none. This is what Rename must round-trip: `titleFromSource`
 *  normalizes for DISPLAY, and feeding that normalized string back through `retitleSource` would silently delete
 *  the author's emphasis and everything past 60 characters from their cover slide. */
export function headingText(source: string): string | null {
	const src = String(source ?? '');
	const h = deckTitle(src.slice(frontMatterBlock(src).length));
	return h?.from === 'heading' ? h.raw.replace(/\s*\r?\n\s*/g, ' ') : null;
}

/** Where a deck's title actually lives: its `title:` front-matter override, slide 1's heading, or slide 1's record
 *  `title`. The distinction is load-bearing for the WRITE half (`retitleSource`) and for display normalization,
 *  which differs between them (see `titleFromSource`). */
export type TitleOrigin = { text: string; from: 'front-matter' | 'heading' | 'record' };

/**
 * The deck's title, RAW, plus WHERE it comes from: the resolver every other title function is built on. Precedence:
 *
 *   1. the `title:` front-matter override: a deliberate, deck-carried SHELF name
 *   2. slide 1's title: its first heading (any level, ATX or setext), else its record's `title`
 *   3. (the caller's fallback: the stored creation label)
 *
 * The override exists because a deck's shelf name and its cover are not always the same fact: "Board pack — Q4
 * FY26 (final)" is the right name in the switcher and the export filename, and the wrong words to put in 90pt on
 * the title slide. The engine does NOT consume it (`title` is absent from `lib/engine/directives.js`'s
 * KNOWN_DIRECTIVES). An EMPTY or whitespace-only `title:` is treated as absent, so a stray key can't blank the
 * deck's name. Only a column-0 `title:` counts, the line `frontMatterKeySpan` writes, so a folded scalar's
 * continuation (`header: >` / `  title: folded`) never names the deck or becomes Rename's target.
 */
export function resolveTitle(source: string): TitleOrigin | null {
	const t = titleOf(source);
	if (!t) return null;
	if (t.from === 'heading') return { text: t.raw.replace(/\s*\r?\n\s*/g, ' '), from: 'heading' };
	return { text: t.text, from: t.from };
}

/** Derive a deck title from its source — the `title:` override, else the first heading,
 *  else a fallback. The stripping and the 60-char cap are DISPLAY concerns; never write
 *  the result back into a deck (see resolveTitle / headingText). */
export function titleFromSource(source: string, fallback = 'Imported deck'): string {
	const t = resolveTitle(source);
	if (!t) return fallback;
	// Markdown is stripped ONLY from a heading, by the kernel's own `clean` (lib/core/slide-title.mjs): that text is
	// rendered markdown, so a cover reading `# **Q4** [Board](u) Pack` lists as "Q4 Board Pack". A front-matter title
	// is a plain YAML scalar (nothing renders it), so stripping there would eat the literal characters of a name the
	// author typed, turning `Q4_final` into `Q4final`.
	const display = t.from === 'heading' ? (titleOf(source)?.text ?? t.text) : t.text;
	// Cap at a CODE POINT boundary, never a raw `.slice` — a plain cut at 60 UTF-16 units
	// splits an astral character (emoji, some CJK) into a lone surrogate, which then renders
	// as a replacement glyph in the switcher, the header, ⌘K and the Share title. The store
	// already solved this for the instructions field; a front-matter title is arbitrary
	// author-typed text, so it feeds the same hazard.
	return truncateCodePoints(display.trim(), 60) || fallback;
}

/**
 * Rewrite the deck's title to `title` — the write half of `resolveTitle`, used by Rename
 * so a renamed deck says so in the place its name actually comes from. **Rename edits
 * whatever currently DETERMINES the title**: a deck carrying a `title:` override has its
 * override rewritten (its cover slide is left alone — the whole point of having named the
 * deck separately), and any other deck has its first heading rewritten, preserving the
 * level. Returns null when there is nothing to write — a deck with no override and no
 * heading — and the caller falls back to the stored index label.
 *
 * The title is flattened to one line for both targets, for two different reasons: in a
 * heading a newline would inject raw markdown (including a `---` slide break), and in
 * front matter it would break out of the `---` block entirely. Quoting/escaping of the
 * front-matter value is `setFrontMatter`'s job.
 */
export function retitleSource(source: string, title: string): string | null {
	const flat = title.replace(/\s+/g, ' ').trim();
	if (!flat) return null;
	const src = String(source ?? '');
	const cur = titleOf(src);
	if (!cur) return null;
	if (cur.from === 'front-matter') return retitleFrontMatter(src, flat);
	if (cur.from === 'record') return retitleRecord(src, cur, flat);
	return retitleHeading(src, cur, flat);
}

/** Rename's front-matter half. */
function retitleFrontMatter(src: string, flat: string): string | null {
	// SPLICE the `title:` line — never `setFrontMatter`, which re-emits the whole block and
	// would silently take the author's YAML comments, `_class:`/`_paginate:` keys, `style: |`
	// block scalars and flow sequences with it, reorder the survivors, and convert a
	// CRLF (Windows-authored) block to LF. Rename must touch one line and leave the file
	// otherwise byte-identical. Note `#` is NOT stripped here: a front-matter title is a
	// plain scalar, so `#1 Priority` is a legitimate name (see titleFromSource).
	const span = frontMatterKeySpan(src, 'title');
	if (!span) return null; // unreachable: `from: 'front-matter'` means the reader just found it
	return `${src.slice(0, span.start)}${span.indent}title: ${frontMatterValue(flat)}${src.slice(span.end)}`;
}

/** Rename's record half: the record writer rewrites the one record comment, every other item kept. */
function retitleRecord(src: string, r: { start: number; end: number }, flat: string): string | null {
	const rec = setTitleField(src.slice(r.start, r.end), flat);
	return rec ? `${src.slice(0, r.start)}${rec}${src.slice(r.end)}` : null;
}

/**
 * Rename's heading half. It strips a leading `#` so that retyping the prefilled `# Title` doesn't double it, then
 * splices the heading's raw text only: an ATX heading keeps its `#` run, a setext heading its underline. A title that
 * would not read as paragraph text over that underline (`1. Intro` or `- Plan` over `---` is a list and a slide
 * break) becomes an ATX heading of the same level instead, underline and all replaced.
 */
function retitleHeading(src: string, h: { start: number; end: number; setext: { level: number; end: number } | null }, flat: string): string | null {
	const t = flat.replace(/^#+\s*/, '').trim();
	if (!t) return null;
	if (h.setext && !paragraphLine(t)) return `${src.slice(0, h.start)}${'#'.repeat(h.setext.level)} ${t}${src.slice(h.setext.end)}`;
	return `${src.slice(0, h.start)}${t}${src.slice(h.end)}`;
}

/** What `retitleSource` would actually STORE for `title` — the flattened value, with the
 *  heading path's `#` strip applied only where it applies. The Rename toast reports this
 *  rather than the raw input, so the confirmation can never name a title the deck doesn't
 *  have (typing `#1 Priority` on a heading deck stores `1 Priority`). */
export function storedTitleFor(source: string, title: string): string | null {
	const flat = title.replace(/\s+/g, ' ').trim();
	if (!flat) return null;
	const cur = resolveTitle(source);
	if (!cur) return null;
	return cur.from === 'heading' ? flat.replace(/^#+\s*/, '').trim() || null : flat;
}

/** The starter source for a brand-new deck — its heading seeded with `title`, so the
 *  deck's name and its cover slide agree from birth (the title is the heading). */
export function newDeckSource(title = 'Untitled deck'): string {
	return `<!-- @meta{title} -->\n\n# ${title.trim() || 'Untitled deck'}\n\n\`Draft\`\n\nStart typing to build your deck.`;
}

/** `N slides` for the deck-switcher meta line — the SAME splitter the live rail
 *  uses (splitSlides), front-matter excluded, so the count never disagrees with
 *  the rendered rail. */
// Deck lists and the history panel ask for the same few decks' labels on every render; an index
// build is a parse, so remember the last answers by text.
const META_MAX = 64;
const countMemo = new Map<string, number>();
/** The deck's page count (Lente's `pages` view: heading splits in, hidden slides out), remembered by text. A version
 *  saved before 2026-12-12 stored its count with hidden slides in; `checkpointMeta` shows the stored number as it was. */
export function slideCount(source: string): number {
	let n = countMemo.get(source);
	if (n === undefined) {
		n = deckPages(buildDeckIndex(source), frontMatterBlock(source));
		if (countMemo.size >= META_MAX) countMemo.delete(countMemo.keys().next().value as string);
		countMemo.set(source, n);
	}
	return n;
}
export function metaFor(source: string): string {
	return pagesLabel(slideCount(source));
}

/** A Version history row's "N slides": the count stored with the version, else counted from its text
 *  (a version saved before counts were stored). The list used to parse every version, up to 25 deck
 *  copies, each time it opened (2026-11-11-studio-storage-pointer-records.md §4 item 2). */
export function checkpointMeta(cp: Checkpoint): string {
	return Number.isInteger(cp.slides) && (cp.slides as number) > 0 ? pagesLabel(cp.slides as number) : metaFor(cp.source);
}

/** A deck's pages, in one unit and with no hedge, wherever the Studio names them: the deck chip, the deck switcher, the
 *  status bar and Version history (owner, 2026-12-22, event a4895bb3: "N pages or more makes us seem incompetent").
 *  The count is the last one known (`deckPages`), so a slide the preview measured counts as it rendered. */
export function pagesLabel(pages: number): string {
	// An empty deck has none, and says so: it used to read "1 slide" beside a status bar's "0 slides"
	// (2026-11-17-compose-empty-deck.md).
	if (!pages) return 'No pages';
	return `${pages} page${pages === 1 ? '' : 's'}`;
}

// THE PAGES A RENDER MEASURED (owner, 2026-12-22, event bad7dac7: no extra render, ever). Each entry is a page count
// under the `fnv` fingerprint of the text a render drew: a whole deck (an export, `deckRendered`) or one slide with its
// deck's front matter (the preview, `slideRendered`). The built-in decks' counts ship measured by the PDF's render
// (builtin-pages.json, tools/build-builtin-pages.mjs). A count is kept for its exact text and front matter. What lives
// outside both (a saved finish, a custom palette's CSS, the palette picker) can change a split: the count then stands until
// the preview draws that slide again.
const PAGES_LS = 'feybon-studio-pages';
const PAGES_MAX = 400;
let pagesMemo: Record<string, number> | undefined;
const measured = () => (pagesMemo ??= read<Record<string, number>>(PAGES_LS) ?? {});
const pageListeners = new Set<() => void>();
let pagesRev = 0;
/** Store `n` pages for `text`. A count Lente already gives (`base`) is not stored, and drops one stored before, so a
 *  render of a slide that does not split writes nothing and the cap holds only the counts that correct Lente's. */
function notePages(text: string, n: number, base = 0): void {
	const m = measured();
	const k = fnv(text);
	if (n === base ? !(k in m) : m[k] === n || !(n > 0)) return;
	delete m[k]; // the newest last, so the oldest goes first past the cap
	if (n !== base) m[k] = n;
	const keys = Object.keys(m);
	if (keys.length > PAGES_MAX) delete m[keys[0]];
	write(PAGES_LS, m);
	countMemo.clear();
	pagesRev++;
	for (const l of pageListeners) l();
}
/** The preview drew slide `slide` (its text, with its deck's front matter `fm`) as `n` pages; Lente counts `base`. */
export const slideRendered = (fm: string, slide: string, n: number, base: number) => notePages(fm + slide, n, base);
/** An export drew the whole deck `source` as `n` pages. */
export const deckRendered = (source: string, n: number) => notePages(source, n);
/** For `useSyncExternalStore`: a count changed. */
export function onPagesMeasured(l: () => void): () => void {
	pageListeners.add(l);
	return () => pageListeners.delete(l);
}
export const pagesMeasuredRev = () => pagesRev;
/** The open deck's list entry takes the count the chip now shows, when the entry is of this very text: a measurement after
 *  the save (a slide the preview drew later, an export) reaches the switcher's row without another save. */
export function storeDeckPages(id: string, source: string, pages: number): void {
	const known = readListTitles()[id];
	if (known?.[4] && known[4] === fnv(normalizeSourceText(source)) && known[3] !== pages) recordListTitles({ [id]: withPages(known, pages, known[4]) });
}

/**
 * The pages deck `ix` makes, as last known: an exact count for this very text (a built-in, an export), else Lente's
 * count per slide (`pageRuns`: heading splits in, hidden slides out), each one-part slide counted as the preview last
 * drew it under the deck's front matter `fm`. `units`: only these slides (a lens's view); `pieces`: the pane rule.
 */
export function deckPages(ix: DeckIndex, fm: string, o: { units?: readonly number[]; pieces?: (unitText: string) => number } = {}): number {
	const m = measured();
	const exported = o.units ? undefined : m[fnv(ix.source)];
	if (exported) return exported;
	const runs = pageRuns(ix.doc, { shown: true, pieces: o.pieces });
	let n = 0;
	let drawn = false;
	for (const u of o.units ?? runs.keys()) {
		const k = runs[u] && ix.units[u]?.parts.length === 1 ? m[fnv(fm + ix.source.slice(ix.units[u].from, ix.units[u].end).trim())] : undefined;
		if (k) drawn = true;
		n += k || runs[u];
	}
	// A built-in's shipped count stands until the preview draws one of its slides otherwise: a render here is newer
	// evidence than the build's (an engine change since can split a slide).
	return (!drawn && !o.units && (BUILTIN_PAGES as Record<string, number>)[fnv(ix.source)]) || n;
}

/**
 * A deck's row in the persisted index.
 *
 * `title` is the deck's CREATION/RENAME label, written only by a deliberate act (create,
 * import, restore-copy, an explicit Rename on a heading-less deck). It is deliberately
 * NOT overwritten as the author types: it is the only record that a deck was ever
 * explicitly named, it is what the demo dedupes its starter deck by, and destroying it
 * would be the one irreversible thing in the derived-title model.
 *
 * `derived` is the MIRROR — the deck's RESOLVED title (its `title:` override, else its
 * heading), refreshed on save, read only by
 * studio.astro's pre-paint shell (which cannot run the deriver before hydration). A cache
 * with a single writer, never an authority: nothing in the app reads it.
 *
 * `restored` marks a copy laid down beside a diverged deck by a backup restore. A DISPLAY
 * tag, not a name — the copy's source is byte-faithful to the backup, so the marker
 * cannot live in its heading without editing content the user asked us to restore.
 */
/** `webOrigins`: the web origins the reader chose to load this deck's images from (trio
 *  follow-up 11). Absent = none, which is the default for every deck, including one you wrote:
 *  authorship is not provable (a paste, an AI edit or a restored backup can add a web image),
 *  so the choice is per deck AND per origin, and a new origin asks again. */
/** `vault`: the deck's text lives in the storage vault (vault slice 3), not in `SRC_PREFIX + id`. The index is the
 *  pre-paint deck list, a cache the vault rebuilds (design §8); the flag tells a sync read that the text exists. */
export type IndexEntry = { id: string; title: string; builtin: boolean; derived?: string; restored?: boolean; webOrigins?: string[]; vault?: true };

// One-time flag: have we offered the welcome deck to a pre-existing user whose
// saved index predates it? Set once the migration runs, so a user who then
// deletes the welcome deck doesn't get it re-added on every load.
const WELCOME_MIGRATED_LS = 'feybon-studio-welcome-migrated';

/** The persisted deck index, seeded from the built-ins on first run. */
function loadIndex(): IndexEntry[] {
	const saved = read<IndexEntry[]>(INDEX_LS);
	if (saved?.length) return migrateWelcome(saved);
	// Not one just deleted (staged): it would be stored again with the next deck made, and its delete forgotten.
	const gone = new Set(loadStaged().map((s) => s.entry.id));
	return builtInIndex().filter((e) => !gone.has(e.id));
}
const builtInIndex = (): IndexEntry[] => DECKS.map((d) => ({ id: d.id, title: d.title, builtin: true }));

// Surface the welcome deck to returning users ONCE: a saved index created before
// the welcome deck existed never lists it. Append it (don't prepend — that would
// hijack the active deck, which is index[0], on their next load) and persist, then
// set the flag so it's a one-time offer. Built-in source comes from DECKS, so a
// stale title can't drift in.
function migrateWelcome(saved: IndexEntry[]): IndexEntry[] {
	try {
		if (localStorage.getItem(WELCOME_MIGRATED_LS)) return saved;
		localStorage.setItem(WELCOME_MIGRATED_LS, '1');
		const welcome = DECKS.find((d) => d.id === 'welcome');
		if (!welcome || saved.some((e) => e.id === welcome.id)) return saved;
		const migrated = [...saved, { id: welcome.id, title: welcome.title, builtin: true }];
		saveIndex(migrated);
		return migrated;
	} catch {
		return saved;
	}
}
/**
 * Whether a `storage` event's key feeds the deck list: the index (another tab added or deleted a deck) or the list's
 * title mirror (another tab's edit renamed one; a new deck's title lands there once its heading is typed).
 */
export function isDeckListKey(key: string | null): boolean {
	return key === INDEX_LS || key === LIST_TITLES_LS;
}
/** True when the list as stored holds `id`. Not `loadIndex`, which fills an empty list with the built-ins: a built-in just
 *  deleted as the last deck, or by Delete everything, would look listed. */
const isListed = (id: string): boolean => !!read<IndexEntry[]>(INDEX_LS)?.some((e) => e.id === id);
/** False when the browser refused the write (its storage is full): the list stored before stays. */
function saveIndex(index: IndexEntry[]): boolean {
	// A deck saved into the vault before its index entry existed (a restore writes the text first) gets its mark now.
	for (const e of index) if (unmarked.has(e.id) && !e.vault) e.vault = true;
	// The first list ever saved here came from the built-ins, so it has offered the welcome deck: deleting that deck must
	// not make the one-time offer put it back (`migrateWelcome`).
	if (!read<IndexEntry[]>(INDEX_LS)?.length) write(WELCOME_MIGRATED_LS, 1);
	const ok = write(INDEX_LS, index);
	for (const e of index) unmarked.delete(e.id);
	return ok;
}

/** Edited source for a deck, or null if it has never been edited. */
export function loadSource(id: string): string | null {
	// AN INGEST BOUNDARY (the EOL/BOM policy — `docs/src/lib/normalize-source-text.ts`, and
	// `engineering/decisions/2026-08-04-line-endings-lf-boundaries.md`; it carries no rule number).
	// A deck's stored bytes are author text arriving from outside the running app: written by
	// an older build, by a hand-edited `localStorage`, or by any import path that reached the
	// store without passing the file-open door. A leading U+FEFF there defeats the `^---`
	// front-matter anchor, so the block renders AS the first slide with `palette:`/`size:`/
	// `paginate:` ignored — measured on the built Studio.
	//
	// IT HAS TO BE HERE rather than in the editor, and that is worth stating because the fix
	// was attempted there first. The editor canonicalizes its own document, but the rail, the
	// preview and every export read the SHELL's `source` — and opening a deck is not a document
	// CHANGE, so nothing flows back out through `onChange`. The editor showed clean text over a
	// deck that still rendered its front matter as a slide.
	const raw = read<string>(SRC_PREFIX + id);
	if (raw != null) return normalizeSourceText(raw);
	// A deck in the vault: its text is on the shelf once loaded (the boot deck from its cache, the rest when the
	// shelf hydrates). Null before that, and `saveSource` refuses such a deck until then (`deckLoaded`).
	return shelfText(id);
}
/**
 * Persist a deck's edited source. False when the browser refused the write — a full localStorage,
 * most often — and every `onSourceWriteError` listener hears why. This used to be swallowed, so a
 * full quota lost the author's edits without a word
 * (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §3).
 *
 * `pages`: the open deck's page count for exactly this text (`deckPages`, the unit `deckMetaFor` counts), stored with
 * the deck's list entry so the switcher names a saved deck's pages without reading it. Left out when the caller holds
 * no count for this text: the switcher counts the deck once when it opens and stores the answer.
 */
export function saveSource(id: string, source: string, opts: { fromShell?: boolean; pages?: number; on?: string } = {}): boolean {
	if (opts.fromShell && awaited.has(id)) {
		console.warn('feybon: refused a save of a deck whose text the editor does not have yet', id);
		return false;
	}
	// Into the vault: a deck already there, or a new one once this tab knows it has a vault. A deck still in its
	// localStorage key stays there until the move takes it (deck-vault-move.ts).
	if (!hasLegacySource(id) && (isVaultDeck(id) || shelfTakesNewDecks())) return saveToShelf(id, source, opts.fromShell === true, opts.pages, opts.on);
	return saveToKey(id, source, opts);
}
/** `saveSource` for a deck in its localStorage key. */
function saveToKey(id: string, source: string, opts: { fromShell?: boolean; pages?: number }): boolean {
	// Another tab may have saved the deck to this key since this editor's text left it: that tab's lines stay (#4728).
	const on = opts.fromShell ? openedText.get(id) : undefined;
	const now = on === undefined ? null : loadSource(id);
	const text = on === undefined || now === null || now === on ? source : bothTyped(on, now, normalizeSourceText(source));
	const raw = JSON.stringify(text);
	let error = writeOrError(SRC_PREFIX + id, raw);
	// The saved slide (saved-slide.ts) is a disposable cache of about 100 KB: a deck's text always outranks it.
	if (error !== null) {
		forgetSavedSlide();
		error = writeOrError(SRC_PREFIX + id, raw);
	}
	if (error === null) {
		// Another tab may move this key into the vault: what is typed next here is built on this text, not on the one opened.
		if (opts.fromShell || openedText.has(id)) openedText.set(id, normalizeSourceText(source)); // as `loadSource` reads the key
		// Read back through `loadSource`, which normalizes: name the deck from the same text.
		recordListTitles({ [id]: listEntry(raw.length, normalizeSourceText(text), text === source ? opts.pages : undefined) });
		if (text !== source && openDeckId() === id) for (const fn of mergedListeners) fn({ deckId: id, from: source, text });
		return true;
	}
	reportSourceWriteError(id, error);
	return false;
}
function reportSourceWriteError(deckId: string, error: unknown): void {
	for (const fn of sourceWriteErrorListeners) {
		try {
			fn({ deckId, error });
		} catch {
			/* one listener's failure must not hide the next one */
		}
	}
}
export type SourceWriteError = { deckId: string; error: unknown };
const sourceWriteErrorListeners = new Set<(e: SourceWriteError) => void>();
/** Called whenever a deck's source could not be saved. The Studio tells the author. */
export function onSourceWriteError(fn: (e: SourceWriteError) => void): () => void {
	sourceWriteErrorListeners.add(fn);
	return () => sourceWriteErrorListeners.delete(fn);
}
/**
 * Record the hash of the source the Studio just wrote for `id`, in the same synchronous moment, or
 * remove it (`null`) for a write the history did not see. Filo compares it on the next open: equal
 * to the source means the Studio wrote it; different means something outside the Studio did.
 */
export function saveSourceSum(id: string, hash: number | null): void {
	if (hash === null) remove(FILO_SUM_PREFIX + id);
	else write(FILO_SUM_PREFIX + id, hash);
}
function dropSource(id: string, files = true): void {
	remove(FILO_SUM_PREFIX + id);
	recordListTitles({ [id]: undefined });
	dropFromShelf(id, files);
	forgetSavedSlide(id); // the saved slide is deck content: it goes with its deck (saved-slide.ts)
	try {
		localStorage.removeItem(SRC_PREFIX + id);
	} catch {
		/* non-fatal */
	}
}

// ── The deck shelf: decks in the storage vault (vault slice 3) ─────────────────────────────────────────────
// engineering/decisions/2026-11-28-vault-slice-3-as-built.md. A deck's text lives in the vault (`Decks/<id>.md`
// plus its Yjs files, deck-vault.ts) once the move has taken it in. Every reader here stays SYNCHRONOUS, so the
// shelf holds each vault deck's text in memory: the boot deck from `BOOT_SRC_LS` before the first paint, the
// rest when `decksReady()` has read the vault. localStorage keeps only caches the vault rebuilds (design §8).
// Only the synchronous half is here; the vault side (hydration, the write queue, the move's hand-overs) is
// deck-shelf-io.ts, loaded on first use, so the Studio's eager bundle stays inside its ceiling.
//
// THE GUARD (the storage desk's must-fix): a vault deck the shelf has not loaded yet reads as null, and
// `saveSource` REFUSES it, before anything is queued. A save that fires before hydration therefore never reaches
// the vault and can never write a short or canonical text over the real deck.

/** The text of the deck LAST USED in any tab (`BootSlot`), for studio.astro's pre-paint shell and the first slide.
 *  A cache, one slot per origin: what a NEW tab boots on. A reload boots on the tab's own deck, from `TAB_BOOT_SRC_SS`. */
export const BOOT_SRC_LS = 'feybon-studio-boot-src';
/** THIS TAB's open deck's text, the same shape, in sessionStorage beside `TAB_SS`: a reload of a tab whose deck is not
 *  the last used paints its own text and ratio at once. One slot per tab, so it is
 *  bounded by the tabs open and goes when the tab closes; a deleted deck's slot is dropped here and ignored elsewhere. */
export const TAB_BOOT_SRC_SS = 'feybon-studio-tab-boot-src';
/** `v: 1`: the text is only shown. What of it is not saved yet is in the page's records (typed-early.ts, typed-records.ts), and
 *  `early` says how the text is made, so a page that types on it can say what it typed on. `sum`: the hash of the saved text it
 *  stands on, for when a record cannot be read (`rescue`). Without `v`, an older version wrote it: the text may be the only
 *  copy of a save, typed on the text that hashes to `base`. */
type BootSlot = { id?: string; text?: string; v?: 1; early?: Early; sum?: string; base?: string };
type FilledSlot = BootSlot & { id: string; text: string };
const filled = (c: BootSlot | null): c is FilledSlot => typeof c?.id === 'string' && typeof c.text === 'string';
// Only this tab writes its sessionStorage, so the slot is parsed once per page and then kept in memory: a save parses the
// shared slot alone, as before this slot existed (undefined: not read yet).
let tabSlotMemo: BootSlot | null | undefined;
/** True while the page is being hidden or frozen (`onLeave`): a big deck goes in the tab's own slot too. */
let leaving = false;
/** While the page is hidden, a big deck goes in the tab's own slot on every save too. The shell's own leave-time flush saves
 *  after `onLeave` has run, and must not clear the copy `onLeave` just wrote. */
const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
function readTabSlot(): BootSlot | null {
	if (tabSlotMemo !== undefined) return tabSlotMemo;
	try {
		const v = sessionStorage.getItem(TAB_BOOT_SRC_SS);
		tabSlotMemo = v ? (JSON.parse(v) as BootSlot) : null;
		return tabSlotMemo;
	} catch {
		return null;
	}
}
/** Write `slot` (serialized as `raw`) or clear it (null); false when sessionStorage refused, which leaves no slot at all. */
function writeTabSlot(raw: string | null, slot: BootSlot | null = null): boolean {
	try {
		if (raw === null) sessionStorage.removeItem(TAB_BOOT_SRC_SS);
		else sessionStorage.setItem(TAB_BOOT_SRC_SS, raw);
		tabSlotMemo = raw === null ? null : slot;
		return true;
	} catch {
		tabSlotMemo = null;
		try {
			sessionStorage.removeItem(TAB_BOOT_SRC_SS);
		} catch {
			/* no sessionStorage at all */
		}
		return false;
	}
}
/** Drop every boot slot that holds `id` (every slot, with no id): the deck left the shelf. */
function dropBootSlots(id?: string): void {
	if (id === undefined || read<BootSlot>(BOOT_SRC_LS)?.id === id) remove(BOOT_SRC_LS);
	if (id === undefined || readTabSlot()?.id === id) writeTabSlot(null);
}
/** Past this the boot deck is not cached, and its text waits for the vault (storage desk D3). */
export const BOOT_CACHE_MAX = 512 * 1024;
/** Up to this, a save writes this tab's slot too while its deck is the last used: a sessionStorage write is cheap at this size
 *  (0.1 to 0.4 ms up to 100 KB on Chromium, measured) and covers a tab frozen mid-save that never hears another tab's switch. */
export const TAB_SLOT_EAGER_MAX = 64 * 1024;
/**
 * WHICH WAY DECKS GO: the undo path for vault slice 3, the same shape as slice 2's `MEDIA_DIRECTION`. `'vault'` as
 * shipped. `'local'` saves decks in localStorage again and, at boot, moves every vault deck back into its
 * `SRC_PREFIX` key (deck-vault-move.ts). Undoing the slice is two releases: one with `'local'`, then the revert,
 * which keeps the vault reader for one more release. `feybon-deck-storage: local` turns it on for one browser.
 */
export const DECK_DIRECTION: 'vault' | 'local' = 'vault';
export const DECK_DIRECTION_KEY = 'feybon-deck-storage';
export function deckDirection(): 'vault' | 'local' {
	try {
		if (localStorage.getItem(DECK_DIRECTION_KEY) === 'local') return 'local';
	} catch {
		/* no localStorage: the shipped direction */
	}
	return DECK_DIRECTION;
}

/** `text`: what `loadSource` hands out. `base`: the text the open deck's editor derives from; a save from the shell
 *  merges against it, so another tab's edit the editor has not taken yet is kept, not deleted. */
type ShelfEntry = { text: string; base: string };
const shelf = new Map<string, ShelfEntry>();
/** The text this tab last knew the vault to hold, per deck. */
const vaultText = new Map<string, string>();
/** The text this tab's editor derives from, for a deck that had no shelf entry when it opened: a built-in nothing had
 *  saved, or a deck still in its localStorage key. `deckSourceFor` records it, and a save to that key (before the vault is
 *  read) moves it on. It is the base of the first save to the vault here and of the first text heard from another tab;
 *  without it, the next save here deleted what the other tab typed (#4603). Never set for a saved deck this tab has
 *  not read yet.
 *  Once the deck has a shelf entry, that entry's base is the one used. */
const openedText = new Map<string, string>();
/** A deck beside the open one (the copy of what a live session could not take) is not on the screen: a reload before its save lands
 *  would lose it, so the person is told at once. */
const noRoom = (deck: string): void => {
	if (deck !== openDeckId()) reportSourceWriteError(deck, Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
};
/** What this page typed and no doc has yet. A new one for each page. */
const newEarly = () =>
	earlyTyped(newPageName(), {
		get local() {
			return localStorage;
		},
		get session() {
			return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
		},
		spare: BOOT_SRC_LS,
		full: noRoom,
	});
let early = newEarly();
/** Decks this tab opened before the vault gave it their text: a deck too big for the boot cache, or one the cache could not
 *  hold. The editor has nothing of theirs, so the Studio shows them loading and `saveSource` refuses the shell's saves,
 *  until `deckSourceFor` hands the text over. Without it, a starter stood in for the deck, and what was typed on it was
 *  saved over the deck the moment its text arrived (#4725). */
const awaited = new Set<string>();
/** Whether the open deck `id` still waits for its text. */
export const textAwaited = (id: string): boolean => awaited.has(id);
/** The editor shows a text of its own for `id` (a live session's): it no longer waits for the vault's. */
export const endWait = (id: string): void => void awaited.delete(id);
/** The text to open `deck` with, or '' while its own text is not here (`textAwaited`). */
export function sourceToOpen(deck: StudioDeck): string {
	if (deckLoaded(deck.id)) return deckSourceFor(deck);
	awaited.add(deck.id);
	return '';
}
/** Whether this tab has a vault: unknown until `decksReady()`. New decks go to localStorage until it is known. */
let shelfVault: 'unknown' | 'yes' | 'no' = 'unknown';
let vaultIdsRaw: string | null | undefined;
let vaultIdsMemo = new Set<string>();
/** The ids the index marks as vault decks, parsed once per change of the index. */
function vaultIds(): Set<string> {
	let raw: string | null = null;
	try {
		raw = localStorage.getItem(INDEX_LS);
	} catch {
		/* unavailable */
	}
	if (raw !== vaultIdsRaw) {
		vaultIdsRaw = raw;
		let parsed: unknown = [];
		try {
			parsed = raw ? JSON.parse(raw) : [];
		} catch {
			/* a corrupt index marks nothing */
		}
		vaultIdsMemo = new Set(Array.isArray(parsed) ? (parsed as IndexEntry[]).filter((e) => e?.vault).map((e) => e.id) : []);
	}
	return vaultIdsMemo;
}
/** Vault decks whose index entry did not exist yet when they were saved: marked by the next `saveIndex`. */
const unmarked = new Set<string>();
const isVaultDeck = (id: string) => vaultIds().has(id) || unmarked.has(id);
function hasLegacySource(id: string): boolean {
	try {
		return localStorage.getItem(SRC_PREFIX + id) !== null;
	} catch {
		return false;
	}
}
const shelfTakesNewDecks = () => shelfVault === 'yes' && deckDirection() === 'vault';
/** As `shelfTakesNewDecks`, while the vault is still being read too: what a list may promise before the first read ends.
 *  A slow first read (an iPhone's first visit took over 35 s in the iOS Simulator, #4457) must not hide a delete. */
const shelfWillTakeNewDecks = () => shelfVault !== 'no' && deckDirection() === 'vault';
let bootSeeded = false;
/** Say that this page is open, by a lock with its name, until it closes: while it holds, no other page takes in what this one
 *  has waiting. From the page's first use of the store, so before anything is typed. */
function holdPageLock(): void {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	void locks?.request?.(TAB_LOCK + early.page, () => new Promise<void>(() => {})).catch(() => {});
}
/** Put the boot cache on the shelf, once. Before the vault is read, it is the only text the shelf has. */
function seedBoot(): void {
	if (bootSeeded) return;
	bootSeeded = true;
	holdPageLock();
	// This tab's own slot first: for the deck both slots hold, it is this tab's text, typed here.
	for (const c of [readTabSlot(), read<BootSlot>(BOOT_SRC_LS)]) {
		if (!filled(c) || !isVaultDeck(c.id)) continue;
		keepOldSlot(c);
		if (c.sum) early.copy(c.id, c.sum, normalizeSourceText(c.text));
		if (!shelf.has(c.id)) shelveSlot(c);
	}
}
/** A slot an older version left can hold text that was never saved: it goes into a record. */
function keepOldSlot(c: FilledSlot): void {
	if (c.v || typeof c.base !== 'string') return;
	const text = normalizeSourceText(c.text);
	const had = new Set(shelf.get(c.id)?.text.split('\n'));
	// The shared slot can hold this tab's text of a moment ago: with no line of its own, it adds nothing.
	if (!text.split('\n').every((l) => had.has(l))) early.keepOld(c.id, c.base, text);
}
function shelveSlot(c: FilledSlot): void {
	// A deck this tab opened from its key: its editor shows that text, and the copy is another tab's by now.
	const text = openedText.get(c.id) ?? normalizeSourceText(c.text);
	shelf.set(c.id, { text, base: text });
	if (c.early && text === c.text) early.know(c.id, text, c.early, shelf.get(c.id)?.base);
}
function shelfText(id: string): string | null {
	if (!isVaultDeck(id)) return null;
	seedBoot();
	return shelf.get(id)?.text ?? null;
}
/** False only for a vault deck whose text this tab has not read yet: `saveSource` refuses it, `loadSource` is null. */
export function deckLoaded(id: string): boolean {
	if (hasLegacySource(id) || !isVaultDeck(id)) return true;
	seedBoot();
	return shelf.has(id);
}
/** Settles once deck `id` can be opened, and rejects when the vault could not give it. A deck made just before a reload may
 *  have no file yet: what was typed in it waits in a record, and is put in first. */
export async function deckReadable(id: string): Promise<void> {
	await decksReady();
	if (!deckLoaded(id)) await ioMod?.arrives(id);
	if (!deckLoaded(id)) throw new Error('the vault could not give this deck');
}
/** Write the shared slot (`raw`, or none when it does not fit). True when it holds the text. */
function writeSharedSlot(raw: string | null): boolean {
	const ok = raw !== null && raw.length <= BOOT_CACHE_MAX && writeOrError(BOOT_SRC_LS, raw) === null;
	if (!ok) remove(BOOT_SRC_LS);
	return ok;
}
/** Write this tab's slot. Always when the deck is only this tab's; for a deck in both roles, when it is small, or when the
 *  shared write was refused (the tab's slot is then the only copy). Otherwise no older copy stays in it. */
function writeOwnSlot(slot: BootSlot | null, raw: string | null, shared: 'no' | 'held' | 'refused', hadSlot: boolean): void {
	const small = raw !== null && raw.length <= TAB_SLOT_EAGER_MAX;
	if (shared === 'held' && !small && !leaving && !pageHidden()) {
		if (hadSlot) writeTabSlot(null);
		return;
	}
	writeTabSlot(raw !== null && raw.length <= BOOT_CACHE_MAX ? raw : null, slot);
}
/** How `text` of `id` is made: this page's doc says so once it is open, else the slot or the stamp it came from. */
function originOf(id: string, text: string): Early | undefined {
	const at = ioMod?.stateOf(id, text);
	const know = () => at && early.know(id, text, { on: at, runs: [], from: '' }, shelf.get(id)?.base);
	if (!at?.view) know();
	const known = early.originOf(id, text);
	if (known) return known;
	// Heard from the tab that saved it: that tab's copy says it, and this one goes over it.
	const theirs = read<BootSlot>(BOOT_SRC_LS);
	if (theirs?.early && theirs.id === id && theirs.text === text) early.know(id, text, theirs.early, shelf.get(id)?.base);
	else know(); // the screen is behind this page's doc: another tab's line is in it and not shown yet
	return early.originOf(id, text);
}
/** What a boot slot says of `id`; null when this tab has no text of it. */
function slotFor(id: string): FilledSlot | null {
	const text = isVaultDeck(id) ? shelf.get(id)?.text : undefined;
	if (text == null) return null;
	const from = originOf(id, text);
	const saved = vaultText.get(id);
	const sum = saved === undefined ? early.copyOf(id)?.base : fnv(saved);
	return { id, text, v: 1, ...(sum ? { sum } : {}), ...(from ? { early: from } : {}) };
}
function slotJson(slot: BootSlot): string {
	const raw = JSON.stringify(slot);
	// How it is made can hold the text a second time: a big deck's copy goes without that.
	return raw.length > BOOT_CACHE_MAX && slot.early ? JSON.stringify({ ...slot, early: undefined }) : raw;
}
/** Cache `id`'s text in the boot slots it belongs in: the shared slot when it is the deck last used in any tab, this tab's
 *  slot when it is this tab's open deck. Any other deck is not cached. A deck in BOTH roles goes in this tab's slot too only
 *  up to `TAB_SLOT_EAGER_MAX`: a sessionStorage write of a big deck is slow on Chromium (6 to 12 ms at 400 KB, against
 *  0.5 ms for localStorage), so a big deck's tab takes its own copy when another tab takes the last-used key
 *  (`tabLeftLastUsed`), and when the shared write is refused. */
function writeBootCache(id: string): void {
	const toTab = openDeckId() === id;
	const toShared = loadActiveDeck()?.deckId === id;
	if (!toTab && !toShared) return;
	const hadSlot = toTab && readTabSlot() !== null;
	const slot = slotFor(id);
	const raw = slot && slotJson(slot);
	if (slot) learnSize(id, slot.text);
	// Too big, or refused: no cache at all, never a stale one.
	const inShared = toShared && writeSharedSlot(raw);
	if (toTab) writeOwnSlot(slot, raw, !toShared ? 'no' : inShared ? 'held' : 'refused', hadSlot);
}
/** This tab's open deck, typed and maybe not yet in the vault, goes in this tab's own slot now, for its next reload.
 *  Nothing when the slot already holds that text. */
function keepOwnCopy(): void {
	const open = openDeckId();
	if (!open) return;
	seedBoot();
	const text = shelf.get(open)?.text;
	if (text == null || (tabSlotMemo?.id === open && tabSlotMemo.text === text)) return;
	writeBootCache(open);
}
/** Another tab took the last-used key, so the shared slot is about to hold its deck. */
function tabLeftLastUsed(): void {
	if (loadActiveDeck()?.deckId !== openDeckId()) keepOwnCopy();
}
/** The page is going away: hidden (every engine, before a freeze or a discard), frozen (Chromium) or unloaded. It may never
 *  run again, so it hears no other tab's switch: a big deck that is also the last used goes in its own slot now, one write
 *  per hide. A small one is there already. */
function onLeave(): void {
	if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;
	leaving = true;
	try {
		keepOwnCopy();
	} finally {
		leaving = false;
	}
}
const deckOf = (raw: string | null) => {
	try {
		return asActive(JSON.parse(raw ?? 'null'))?.deckId;
	} catch {
		return undefined;
	}
};
/** A key another tab changed. The last-used key changes on every slide and caret move there, so only a change of DECK, off
 *  this tab's deck, copies anything (a big deck's copy costs milliseconds). */
function heardActive(e: { key: string | null; oldValue: string | null; newValue: string | null }): void {
	const was = e.key === ACTIVE_LS ? deckOf(e.oldValue) : undefined;
	// A clear (`key` null) ends the shared slot too.
	if (e.key === null || (e.key === ACTIVE_LS && was !== deckOf(e.newValue) && was === openDeckId())) tabLeftLastUsed();
	// Settings another tab wrote (the tab that syncs applies the ones that roam from Drive): this tab's listeners hear them
	// as their own, since the native event fires only in other tabs.
	if (e.key === SETTINGS_LS) window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
}
if (typeof window !== 'undefined') {
	window.addEventListener('storage', heardActive);
	window.addEventListener('pagehide', onLeave);
	document.addEventListener('visibilitychange', onLeave);
	document.addEventListener('freeze', onLeave);
}
function markVault(id: string, on: boolean): void {
	const index = loadIndex();
	const e = index.find((x) => x.id === id);
	if (!e) {
		if (on) unmarked.add(id);
		else unmarked.delete(id);
		return;
	}
	if (!!e.vault === on) return;
	if (on) e.vault = true;
	else delete e.vault;
	saveIndex(index);
}
function shelfChars(): number {
	let n = 0;
	for (const [id, e] of shelf) if (!hasLegacySource(id)) n += e.text.length;
	return n;
}

export type DeckMerged = { deckId: string; from: string; text: string };
const mergedListeners = new Set<(e: DeckMerged) => void>();
/** Another tab changed the open deck: `text` is the merged result, `from` the text this tab's editor derives from.
 *  The shell takes it as one undo step when its editor still shows `from` (and calls `acceptDeckText`). */
export function onDeckMerged(fn: (e: DeckMerged) => void): () => void {
	mergedListeners.add(fn);
	// What came before the shell listened: its editor shows the text from then.
	const deckId = openDeckId();
	const e = deckId ? shelf.get(deckId) : undefined;
	if (deckId && e && e.base !== e.text) fn({ deckId, from: e.base, text: e.text });
	return () => mergedListeners.delete(fn);
}
export function acceptDeckText(id: string, text: string): void {
	const e = shelf.get(id);
	if (e?.text === text) e.base = text;
	else if (!e && openedText.has(id)) openedText.set(id, text); // still in its key
}

// The vault side, on first use.
type ShelfIo = typeof import('./deck-shelf-io');
let ioMod: ShelfIo | null = null;
let ioP: Promise<ShelfIo> | null = null;
/** One load for every caller, so work handed over while it loads arrives in the order it was made. */
const io = (): Promise<ShelfIo> =>
	(ioP ??= import('./deck-shelf-io').then((m) => {
		ioMod = m;
		return m;
	}).catch((err) => {
		ioP = null;
		throw err;
	}));
/** Work handed to the vault side that has not reached its queue yet (the module may still be loading). */
const handing = new Set<Promise<unknown>>();
/** The part of it that has not been called: what is typed meanwhile goes after it. */
const uncalled = new Set<object>();
function toIo(fn: (m: ShelfIo) => unknown): void {
	const call = {};
	uncalled.add(call);
	const p = io()
		.finally(() => uncalled.delete(call))
		.then(fn);
	handing.add(p);
	void p.catch(() => {}).then(() => handing.delete(p));
}
/** Fired when the deck list changed under the open Studio: a deck's text arrived from the vault (another tab's save), sync
 *  brought a deck (`detail` empty), or another device deleted one (`detail.removed`), so the list and the open deck follow
 *  with no reload (S6c, deck-shelf-io.ts). */
export const DECK_LIST_EVENT = 'feybon:deck-list';
/** Returns true when a listener took the removal on itself (`preventDefault`). `away`: the deck's file left the desktop
 *  folder (`awayDeck`), so its history stays. */
function announceDeckList(removed?: string, away = false): boolean {
	if (typeof window === 'undefined') return false;
	return !window.dispatchEvent(new CustomEvent(DECK_LIST_EVENT, { detail: removed ? { removed, away } : {}, cancelable: true }));
}

// ── A deck whose file went away (the desktop folder, vault slice 10a) ─────────────────────────────────────────
// A deck file that leaves the Feybon folder outside the app (a sync client, a drive, a person) takes the deck off the
// list, but nothing else: its checkpoints, chat, comments and Filo history stay, as a deck in the Trash keeps its bytes.
// When the file comes back, the deck takes its old list entry again and its history is there. Only `AWAY_KEEP_MS`
// without it, or the person's own delete, ends the history (`purgeAwayDecks`).
const AWAY_LS = 'feybon-studio-away-decks'; // [{ entry, t }]
type AwayDeck = { entry: IndexEntry; t: number };
/** How long a deck whose file went away keeps its history: the vault Trash's 7 days. */
export const AWAY_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const loadAway = () => read<AwayDeck[]>(AWAY_LS) ?? [];
function saveAway(list: AwayDeck[]): void {
	if (list.length) write(AWAY_LS, list);
	else remove(AWAY_LS);
}
/** Take a deck whose file went away off the list, keeping its history. False when it is not listed. */
export function awayDeck(id: string, now = Date.now()): boolean {
	const index = loadIndex();
	const entry = index.find((e) => e.id === id);
	if (!entry) return false;
	saveAway([...loadAway().filter((a) => a.entry.id !== id), { entry, t: now }]);
	saveIndex(index.filter((e) => e.id !== id));
	recordListTitles({ [id]: undefined });
	dropFromShelf(id, false);
	clearActiveDeckIf(id);
	return true;
}
/** The list entry of a deck whose file went away, now back: it leaves the away list. Null when it was not away. */
export function takeAwayDeck(id: string): IndexEntry | null {
	const list = loadAway();
	const hit = list.find((a) => a.entry.id === id);
	if (!hit) return null;
	saveAway(list.filter((a) => a !== hit));
	return hit.entry;
}
/** End the history of every deck away longer than `AWAY_KEEP_MS`. Returns their ids. */
export function purgeAwayDecks(now = Date.now()): string[] {
	const list = loadAway();
	const due = list.filter((a) => now - a.t >= AWAY_KEEP_MS);
	if (!due.length) return [];
	saveAway(list.filter((a) => !due.includes(a)));
	for (const a of due) deleteDeck(a.entry.id, { files: false });
	return due.map((a) => a.entry.id);
}
/** Internals the vault side (deck-shelf-io.ts) works on. Not for anything else. */
export const shelfInternals = {
	noteShelfDrop,
	lastShelfDrop: (id: string) => shelfDrops.get(id),
	announceDeckList,
	deleteDeck: (id: string, o?: { files?: boolean }) => deleteDeck(id, o),
	awayDeck: (id: string) => awayDeck(id),
	takeAwayDeck: (id: string) => takeAwayDeck(id),
	/** Decks deleted with Undo still open (`stageDeckDelete`): off the list, their files still in the vault. */
	stagedIds: () => new Set(loadStaged().map((s) => s.entry.id)),
	shelf, vaultText, openedText, fnv, mergedListeners, unmarked, BOOT_SRC_LS, readTabSlot, dropBootSlots, seedBoot,
	isVaultDeck, hasLegacySource, markVault, writeBootCache, heardActive, onLeave, vaultIds,
	loadIndex: () => loadIndex(), saveIndex: (i: IndexEntry[]) => saveIndex(i), read, remove, writeOrError,
	recordListTitles: (e: Record<string, ListTitle | undefined>) => recordListTitles(e), listEntry: (n: number, s: string, pages?: number) => listEntry(n, s, pages),
	/** The entry for `source` as the vault hands it over (a boot's hydrate, another tab's save, a deck moving in): its
	 *  stored page count stays only when the text's `fnv` fingerprint is the one stored with the count. Every writer of a
	 *  deck's text rewrites its entry this way, so `deckMetaFor`'s read trusts the cheaper length check. */
	heardEntry: (id: string, n: number, s: string) => {
		const known = readListTitles()[id];
		const text = normalizeSourceText(s); // the text `saveSource` fingerprints
		return listEntry(n, text, known?.[4] === fnv(text) ? known[3] : undefined);
	},
	/** What this page typed and no doc has yet. */
	early: () => early,
	reportSourceWriteError: (id: string, e: unknown) => reportSourceWriteError(id, e), noRoom, loadActiveDeck: () => loadActiveDeck(), openDeckId: () => openDeckId(),
	/** A fresh page's tab state, for tests that render the Studio more than once in one module. */
	resetTabDeck: () => {
		tabDeckInMemory = null;
		tabDeckMemoryOnly = false;
		bootDeckId = undefined;
		setUrlDeck(undefined);
		tabSlotMemo = undefined;
	},
	setVault: (v: 'yes' | 'no') => {
		shelfVault = v;
	},
	decksReady: () => decksReady(),
	titleFromSource,
	SRC_PREFIX,
	isKeeping: (id: string) => isKeeping(id),
	isListed,
};
bindShelf(shelfInternals);

function saveToShelf(id: string, source: string, fromShell: boolean, pages?: number, on?: string): boolean {
	seedBoot();
	// A deck this tab opened before anything saved it stands on the text it opened, as if the shelf held that text: another
	// tab may have saved it since, and this save merges from there.
	const held = shelf.get(id);
	const opened = openedText.get(id);
	const entry: ShelfEntry | undefined = held ?? (opened === undefined ? undefined : { text: opened, base: opened });
	const isNew = !isVaultDeck(id);
	if (!entry && !isNew) {
		// The guard: this tab has not read this deck's text from the vault, so whatever the caller holds is not based
		// on it. Refused before anything is queued, so it never reaches the vault.
		console.warn('feybon: refused a save of a deck not loaded yet', id);
		return false;
	}
	const base = on ?? (entry ? (fromShell ? entry.base : entry.text) : '');
	shelf.set(id, { text: source, base: fromShell || !held ? source : held.base });
	openedText.delete(id);
	if (isNew) markVault(id, true);
	// In this turn, for the page may be stopped after it: into the doc when it is open here, else into this page's record.
	const io = uncalled.size ? null : ioMod;
	const kept = io?.takesEdit(id, base) ? undefined : early.note(id, base, source, isNew);
	if (io) void io.queueSave(id, base, source, kept);
	else toIo((m) => m.queueSave(id, base, source, kept));
	writeBootCache(id);
	recordListTitles({ [id]: listEntry(JSON.stringify(source).length, normalizeSourceText(source), pages) });
	return true;
}
function dropFromShelf(id: string, files = true): void {
	noteShelfDrop(id, files ? 'delete' : 'away or watch');
	shelf.delete(id);
	vaultText.delete(id);
	openedText.delete(id);
	awaited.delete(id);
	dropBootSlots(id);
	// Always, not only once the vault is known: a vault deck deleted before hydration must not come back (C3). Not for a
	// deck sync already removed (`files: false`): its files are gone, and another tab may be writing it back.
	if (files) toIo((m) => m.removeDeck(id));
}
function clearShelf(): void {
	const ids = [...new Set([...shelf.keys(), ...vaultIds()])];
	for (const id of shelf.keys()) noteShelfDrop(id, 'clear');
	shelf.clear();
	vaultText.clear();
	dropBootSlots();
	toIo((m) => m.clearDecks(ids));
}

/** Who last took each deck's text off this shelf, with the caller's frames: `readLostDecks` names it when a listed deck
 *  turns up without its text, so a red run shows what dropped it (studio-deleted:361, cause still open). */
const shelfDrops = new Map<string, string>();
function noteShelfDrop(id: string, how: string): void {
	const frames = (new Error().stack ?? '').split('\n').slice(2, 6).map((l) => l.trim()).join(' < ');
	shelfDrops.set(id, `${how}: ${frames}`);
}
let readyP: Promise<void> | null = null;
/** True once this tab's shelf has been built from the vault (`decksReady`). From then on, a listed vault deck with no
 *  text on the shelf is not one still to be read, and `loadDeckList` reads it again. */
let shelfBuilt = false;
/** Read every vault deck onto the shelf and rebuild the caches from the vault (deck-shelf-io.ts `hydrate`). Starts
 *  once per tab; the shell calls it after the first paint. */
export function decksReady(): Promise<void> {
	readyP ??= io()
		.then((m) => m.hydrate())
		.then(() => {
			shelfBuilt = true;
		})
		.catch((err) => {
			readyP = null;
			throw err;
		});
	return readyP;
}
/** Resolves when every queued deck write and delete has landed (or failed and been reported). */
export async function deckVaultSettled(): Promise<void> {
	while (handing.size) await Promise.all([...handing].map((p) => p.catch(() => {})));
	if (ioMod) await ioMod.settled();
}
/** Tests only: drop every in-memory piece of the shelf, as a reload would. */
export function resetShelfForTests(): void {
	shelf.clear();
	vaultText.clear();
	openedText.clear();
	awaited.clear();
	unmarked.clear();
	shelfVault = 'unknown';
	bootSeeded = false;
	vaultIdsRaw = undefined;
	readyP = null;
	shelfBuilt = false;
	shelfDrops.clear();
	handing.clear();
	uncalled.clear();
	early = newEarly();
	ending.clear();
	ioMod?.reset();
}

// The canonical (unedited) source for a deck. Built-ins come from DECKS; a
// user-created deck stores its starter slides in the index-paired template.
function canonicalSource(entry: IndexEntry): string {
	const builtin = DECKS.find((d) => d.id === entry.id);
	return builtin ? deckSource(builtin) : newDeckSource(entry.title);
}

/**
 * Resolve the full deck list with each deck's CURRENT source (edited override,
 * else canonical). This is what the shell renders + switches between. Each title
 * is DERIVED from that source (its `title:` override, else its first heading), so
 * the switcher can never disagree with what the deck itself says; the index label
 * is the fallback for a deck carrying neither.
 */
export function loadDeckList(): StudioDeck[] {
	// NAMED WITHOUT READING. Each stored deck's title comes from the mirror `saveSource` keeps, which
	// is trusted only while the stored text is still the length it recorded: checking that is one
	// `getItem`, where naming from the text is a JSON.parse of the whole deck and a heading scan.
	// Doing that for every deck on every boot cost a phone-speed boot ~250 ms with 40 decks
	// (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §2). A deck the mirror
	// does not cover (an older build wrote it, or a hand edit) is read once and recorded.
	const titles = readListTitles();
	const learned: Record<string, ListTitle> = {};
	const lost: string[] = [];
	const index = loadIndex();
	// Every built-in was just deleted: there is always a deck to open, so they show, and none is stored again.
	const list = (index.length ? index : builtInIndex()).map((e) => {
		let source: string | undefined;
		const text = () => (source ??= loadSource(e.id) ?? canonicalSource(e));
		const stored = storedLength(e.id);
		const known = titles[e.id];
		// A vault deck this built shelf does not hold: its record can only vouch for itself (`storedLength`), so a record
		// another tab wrote from an older copy would name it for good. It is read again; the read names it (studio-deleted:361).
		if (shelfBuilt && !deckLoaded(e.id)) lost.push(e.id);
		let derived: string;
		if (known && stored !== null && known[0] === stored) derived = known[1] ?? e.title;
		else {
			derived = titleFromSource(text(), e.title);
			if (stored !== null) learned[e.id] = listEntry(stored, text());
		}
		// The restore tag is appended for DISPLAY only — two copies of the same deck would
		// otherwise sit in the switcher under one identical name.
		// `slides` is split on first READ, not here. Splitting is the slide-boundary parse, and at
		// boot nothing reads a saved deck's slides (the shell parses the open deck's source itself;
		// `deckSource(d)` reads them only on a switch to a deck with no stored source). Splitting
		// every deck here cost a phone ~28 ms before the first slide, measured
		// (engineering/decisions/2026-11-09-studio-react-mount-profile.md §4 lever 2).
		return {
			id: e.id,
			title: e.restored ? `${derived} (restored)` : derived,
			get slides() {
				return slidesFor(text());
			},
		};
	});
	if (Object.keys(learned).length) recordListTitles(learned);
	if (lost.length) toIo((m) => m.readLostDecks(lost));
	return list;
}

// The deck's `size:` rides along when it names one, for the pre-paint of a tab that has no copy of the deck's text (a tab iOS
// Safari restored from its address: studio.astro reads it to draw the right slide shape before the app loads).
// `pages` is the deck's page count (`saveSource`'s `pages`, or counted once by `deckMetaFor`), so the switcher never reads a
// saved deck to label it, and `of` is the `fnv` fingerprint of the text it counted: text that arrives from elsewhere keeps
// the count only when its fingerprint matches (`heardEntry`; owner, 2026-12-22, event 91885979). A deck with a count and
// no size holds null for the size.
type ListTitle = [storedLength: number, title: string | null, size?: string | null, pages?: number, of?: string];
/** A deck's list title from its text, or null when the text names none (the index label stands in). */
function listTitleOf(source: string): string | null {
	return titleFromSource(source, '') || null;
}
/** A mirror entry from before it carried the size learns it when its deck is opened, for the pre-paint of a restored tab. */
function learnSize(id: string, text: string): void {
	const known = readListTitles()[id];
	const size = known && typeof known[2] !== 'string' ? sizeFromSource(text) : '';
	if (size) recordListTitles({ [id]: withPages([known[0], known[1], size], known[3], known[4]) });
}
/** The mirror's entry for a deck whose stored text is `length` long and reads `source`, with its page count if known. */
function listEntry(length: number, source: string, pages?: number): ListTitle {
	const size = sizeFromSource(source);
	return withPages(size ? [length, listTitleOf(source), size] : [length, listTitleOf(source)], pages, pages === undefined ? undefined : fnv(source));
}
function withPages(e: ListTitle, pages: number | undefined, of: string | undefined): ListTitle {
	return Number.isInteger(pages) && (pages as number) >= 0 && of ? [e[0], e[1], e[2] ?? null, pages, of] : e;
}
function readListTitles(): Record<string, ListTitle> {
	const v = read<Record<string, ListTitle>>(LIST_TITLES_LS);
	return v && typeof v === 'object' ? v : {};
}
/** Merge entries into the mirror; `undefined` removes a deck's entry. Best effort: a refused write
 *  only means the next list reads that deck's text. */
function recordListTitles(entries: Record<string, ListTitle | undefined>): void {
	const all = readListTitles();
	for (const [id, t] of Object.entries(entries)) {
		if (t) all[id] = t;
		else delete all[id];
	}
	write(LIST_TITLES_LS, all);
}
/** The stored source's serialized length, or null when the deck has none. */
function storedLength(id: string): number | null {
	try {
		const legacy = localStorage.getItem(SRC_PREFIX + id);
		if (legacy != null) return legacy.length;
	} catch {
		return null;
	}
	// A vault deck: the length its text serializes to. Before the shelf has it, the mirror's own record stands (it
	// was written from the vault's text); -1 when the mirror has none either, so the list names it from the index.
	if (!isVaultDeck(id)) return null;
	const text = shelfText(id);
	return text != null ? JSON.stringify(text).length : (readListTitles()[id]?.[0] ?? -1);
}

/**
 * The deck switcher's "N pages" for one saved deck: the open deck's chip says the same in the same unit
 * (`pagesLabel`, engineering/decisions/2026-12-11-lente-deck-state-machine.md §6).
 *
 * Asked for when the switcher OPENS, not when the list loads: a boot calls `loadDeckList` five times, and counting
 * is a full `buildDeckIndex` parse per deck (engineering/decisions/2026-11-09-studio-react-mount-profile.md §3 row 1a,
 * §4 lever 2). The count is stored with the deck's list entry, so a deck is counted at most once per change.
 */
export function deckMetaFor(id: string): string {
	// The count stored with the list entry, trusted while the stored text is still the length it was counted at (one
	// `getItem`). Otherwise the deck is counted once and the count stored, so the next open reads it: eventually
	// consistent, like the title (owner, 2026-12-22, event b26e3f48).
	const stored = storedLength(id);
	const known = readListTitles()[id];
	if (known && stored !== null && known[0] === stored && Number.isInteger(known[3])) return pagesLabel((known[4] && measured()[known[4]]) || (known[3] as number));
	const entry = loadIndex().find((e) => e.id === id);
	const own = loadSource(id);
	const text = own ?? (entry ? canonicalSource(entry) : '');
	const pages = slideCount(text);
	// Stored only when the count is of the deck's own text: a vault deck the shelf has not read yet is counted from its
	// stand-in text, which says nothing true about its pages.
	if (stored !== null && stored >= 0 && own !== null) recordListTitles({ [id]: known && known[0] === stored ? withPages(known, pages, fnv(text)) : listEntry(stored, text, pages) });
	return pagesLabel(pages);
}

/**
 * A deck's CURRENT source: the stored edit, else its canonical text. The same text as
 * `loadSource(d.id) ?? deckSource(d)`, without the split: `deckSource` joins `d.slides`, and on a
 * list row that read splits the deck only to join it again. On a first visit (nothing stored)
 * that split was the boot deck's whole slide-boundary parse, ~25 ms on a phone before the
 * first slide (engineering/decisions/2026-11-09-studio-react-mount-profile.md §4 lever 2).
 */
export function deckSourceFor(deck: StudioDeck): string {
	const stored = loadSource(deck.id);
	if (deckLoaded(deck.id)) awaited.delete(deck.id);
	if (stored != null) {
		if (openedText.has(deck.id) || hasLegacySource(deck.id)) openedText.set(deck.id, stored); // over what its key holds now
		acceptDeckText(deck.id, stored); // the editor shows this text from here on, so its next save starts from it (#4618)
		return stored;
	}
	const entry = loadIndex().find((e) => e.id === deck.id);
	const text = entry ? canonicalSource(entry) : deckSource(deck);
	if (deckLoaded(deck.id)) openedText.set(deck.id, text);
	return text;
}

// One boot calls loadDeckList five times (the list, loadBootDeck twice, the checkpoints, and
// loadBootSlide), and each call used to split every deck again: 41 ms for 16 gallery-size decks
// on a desktop, about four times that on a phone (#1930). Remembered by text like `metaFor`,
// so an edited deck simply misses. A copy goes out each time: deck-ops splice the array.
const SLIDES_MAX = 64;
const slidesMemo = new Map<string, readonly string[]>();
function slidesFor(source: string): string[] {
	let slides = slidesMemo.get(source);
	if (slides === undefined) {
		slides = splitSlides(stripFrontMatter(source));
		if (slidesMemo.size >= SLIDES_MAX) slidesMemo.delete(slidesMemo.keys().next().value as string);
		slidesMemo.set(source, slides);
	}
	return [...slides];
}

/** Every index row's stable creation/rename LABEL (not the derived title) — the handle
 *  for anything that must recognize a deck it created earlier regardless of what the
 *  author has since typed into it (the demo's starter deck; the e2e specs that assert on
 *  it). Exported rather than exposing the whole index: callers get identity, not state. */
export function deckLabels(): { id: string; label: string }[] {
	return loadIndex().map((e) => ({ id: e.id, label: e.title }));
}

// ── Last-active deck + slide (boot where you left off) ──────────────────────
// The Studio historically ALWAYS booted loadDeckList()[0] (the first deck), even
// when you'd switched to another one — so a reload (or an iOS memory-reclaim tab
// discard) dropped you back on deck #1. Worse: the returning-visitor instant-shell
// (studio.astro's pre-paint replay) gates its snapshot on `snap.deckId === bootId`
// with bootId = index[0].id, so leaving from any non-first deck meant the snapshot
// never matched and the user stared at a blank cold-boot preview — verified on real
// WebKit (engineering/decisions/2026-07-11-preview-performance-diagnosis.md logged
// this "boot the last-active deck + slide" follow-up; this is it). We now persist the
// deck+slide last viewed and boot from it, and studio.astro derives its bootId from
// the SAME key so the shell and the hydrated app agree on which deck (and slide) leads.

/** `line`: the caret line's text when it was saved, so a reload lands the caret on it (compose-first decision note). */
export type ActiveDeck = { deckId: string; slideIndex: number; line?: string; col?: number; colRaw?: boolean };

function asActive(v: Partial<ActiveDeck> | null): ActiveDeck | null {
	if (!v || typeof v.deckId !== 'string' || !v.deckId) return null;
	return { deckId: v.deckId, slideIndex: typeof v.slideIndex === 'number' && v.slideIndex >= 0 ? v.slideIndex : 0, ...(typeof v.line === 'string' && v.line ? { line: v.line.slice(0, 500) } : {}), ...(typeof v.col === 'number' && v.col > 0 ? { col: Math.floor(v.col), ...(v.colRaw === true ? { colRaw: true } : {}) } : {}) };
}
/** The deck + slide last viewed in ANY tab, or null if never recorded: the deck a new tab opens. */
export function loadActiveDeck(): ActiveDeck | null {
	return asActive(read<Partial<ActiveDeck>>(ACTIVE_LS));
}
// This tab's deck in memory too. Once sessionStorage refuses a write (full, or a locked-down browser), memory is the
// truth for the rest of the page's life: a stored record left behind would be stale.
let tabDeckInMemory: ActiveDeck | null = null;
let tabDeckMemoryOnly = false;
// Unit tests render the Studio many times in one module, each test a fresh tab: vitest.setup.ts resets this per-page state
// after every test. `MODE` is a build-time constant, so the site's build drops this line.
if (import.meta.env.MODE === 'test') (globalThis as { __feybonResetTabDeck?: () => void }).__feybonResetTabDeck = () => shelfInternals.resetTabDeck();
/** This tab's own deck + slide, or null before this tab has recorded one. */
export function loadTabDeck(): ActiveDeck | null {
	if (tabDeckMemoryOnly) return tabDeckInMemory;
	try {
		return asActive(JSON.parse(sessionStorage.getItem(TAB_SS) ?? 'null'));
	} catch {
		return tabDeckInMemory;
	}
}
// The tab's deck also rides in the page's own address, `/studio/?deck=<id>`: iOS Safari restores a tab's URL after it is
// killed or drops a background tab, but not its sessionStorage, window.name or history.state (the owner's iPhone,
// 2026-12-20: engineering/decisions/2026-12-20-studio-deck-in-the-url.md). The id is a local key, never content.
const DECK_PARAM = 'deck';
/** A deck id's shape: `deck-<time>-<xxxx>` for a deck made here, a built-in's slug (`welcome`, `q3-board`). */
const DECK_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The address's `deck=` param as typed: compared, never used as an id. */
function urlDeckParam(): string | null {
	try {
		return new URLSearchParams(location.search).get(DECK_PARAM);
	} catch {
		return null;
	}
}
/** The deck this page's address names, when this device has it: the id as the deck index stores it, never the
 *  address's own text, so nothing downstream carries what a link typed. A malformed or unknown id is undefined. */
export function urlDeckId(): string | undefined {
	const named = urlDeckParam();
	if (!named || !DECK_ID_SHAPE.test(named)) return undefined;
	return loadIndex().find((e) => e.id === named)?.id;
}
/** Point this page's address at `id` (or drop the param), keeping every other param, the hash and history.state. */
function setUrlDeck(id: string | undefined): void {
	try {
		if ((urlDeckParam() ?? undefined) === id) return;
		const url = new URL(location.href);
		if (id) url.searchParams.set(DECK_PARAM, id);
		else url.searchParams.delete(DECK_PARAM);
		history.replaceState(history.state, '', url.pathname + url.search + url.hash);
	} catch {
		/* no history (a test, a locked-down frame): sessionStorage still holds the tab's deck */
	}
}
// Going Back or Forward (closing a panel's history entry, overlay-back.ts) restores an entry whose address may name the deck
// the tab had when that entry was made. Point it at the deck open now. Before boot there is nothing to assert.
if (typeof window !== 'undefined') {
	const reassert = () => {
		if (bootDeckId !== undefined) setUrlDeck(openDeckId());
	};
	window.addEventListener('popstate', reassert);
	window.addEventListener('pageshow', reassert);
}
function setTabDeck(v: ActiveDeck | null): void {
	tabDeckInMemory = v;
	setUrlDeck(v?.deckId);
	try {
		if (v) sessionStorage.setItem(TAB_SS, JSON.stringify(v));
		else sessionStorage.removeItem(TAB_SS);
	} catch {
		tabDeckMemoryOnly = true;
		try {
			sessionStorage.removeItem(TAB_SS);
		} catch {
			/* no sessionStorage at all */
		}
	}
}
// The deck this page booted on, held from the first boot read: until the tab records its own deck, it is the one open
// here. Never the live shared key, which another tab can move in that window.
// '' once this tab's open deck was deleted: no deck is open here until the tab records the next one.
let bootDeckId: string | undefined;
/** The deck THIS tab has open: its own record, else the deck this page booted on. */
export function openDeckId(): string | undefined {
	const own = loadTabDeck()?.deckId;
	if (own) return own;
	return bootDeckId === undefined ? loadActiveDeck()?.deckId : bootDeckId || undefined;
}
/** Record the deck + slide currently in view (called on every deck/slide change). */
/** `col`: the caret's column on `line`, raw (a Source caret, `line` is its Markdown) or plain (a Compose caret). */
export function saveActiveDeck(deckId: string, slideIndex: number, line?: string, col?: { col: number; raw?: string } | null): void {
	const c = line && col && col.col > 0 ? { col: Math.floor(col.col), ...(col.raw !== undefined ? { colRaw: true } : {}) } : {};
	const was = read<Partial<ActiveDeck>>(ACTIVE_LS)?.deckId;
	const wasHere = loadTabDeck()?.deckId;
	const at = { deckId, slideIndex: Math.max(0, slideIndex | 0), ...(line ? { line: line.slice(0, 500) } : {}), ...c };
	write(ACTIVE_LS, at);
	setTabDeck(asActive(at));
	if (was === deckId && wasHere === deckId) return;
	writeBootCache(deckId);
	if (shelf.has(deckId)) toIo((m) => m.learnState(deckId));
}
/** Forget the last-active pointer if it names `deckId` (a deck being deleted) — so it
 *  can never dangle at a deck that no longer exists, which would make the app boot the
 *  fallback while the instant-shell still trusts the stale id (a wrong-deck flash). */
function clearActiveDeckIf(deckId: string): void {
	if (loadActiveDeck()?.deckId === deckId) remove(ACTIVE_LS);
	// This tab's open deck went: forget it, and the boot deck behind it, so the tab answers "no deck open" until it records
	// the next one, as the shared key did before (never a deleted deck, or the deck the page booted on long ago).
	if ((loadTabDeck()?.deckId ?? bootDeckId) === deckId) {
		setTabDeck(null);
		bootDeckId = '';
	}
}

/**
 * The deck to boot: the last-active deck when it still exists in the list, else the
 * first deck, else the built-in first deck. Mirrors studio.astro's inline bootId
 * resolution EXACTLY (last-active id → index[0].id → DECKS[0].id) so the pre-paint
 * instant-shell and the hydrated app never disagree on which deck leads.
 */
let queryDeck: StudioDeck | null | undefined;
/**
 * The deck `?new=1` asks for (the home page's "Start a deck" and the installed app's "New deck"), made ONCE per page load
 * and before the Studio's first render, so the Studio boots on the new, empty deck. Made in an effect after mount, it
 * booted on the last deck and then switched: a phone showed that deck in Preview, then flipped to the new one in Compose
 * (the owner's iPhone recording, 2026-12-07). Module-cached because StrictMode runs state initializers twice; the shell
 * scrubs the query from the URL after mount, so a reload does not make another.
 */
export function newDeckFromQuery(): StudioDeck | null {
	if (queryDeck !== undefined) return queryDeck;
	queryDeck = null;
	try {
		if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('new')) queryDeck = createDeck(undefined, undefined, { blank: true });
	} catch {
		queryDeck = null;
	}
	return queryDeck;
}

export function loadBootDeck(): StudioDeck {
	const deck = bootDeckOf();
	if (bootDeckId === undefined) {
		bootDeckId = deck.id;
		// The deck this page opened is this tab's from now on: a tab Safari restored from its address, or a bookmark opened
		// in a tab whose sessionStorage named another deck, records it, so the tab's own record (which `openDeckId` reads)
		// and its address agree. The address then names the deck: an unknown or deleted id is replaced, a missing one added.
		if (loadTabDeck()?.deckId !== deck.id && !newDeckFromQuery()) setTabDeck(bootCandidates().find((at) => at?.deckId === deck.id) ?? { deckId: deck.id, slideIndex: 0 });
		else setUrlDeck(deck.id);
	}
	return deck;
}
/** The records a boot reads, in order: the deck the address names (a tab Safari restored without its sessionStorage),
 *  this tab's own deck (a reload), then the deck last used in any tab (a new tab). The address carries an id only, so its
 *  record borrows the slide and caret from whichever record names the same deck. */
function bootCandidates(): (ActiveDeck | null)[] {
	const own = loadTabDeck();
	const last = loadActiveDeck();
	const id = urlDeckId();
	const fromUrl = id ? ([own, last].find((at) => at?.deckId === id) ?? { deckId: id, slideIndex: 0 }) : null;
	return [fromUrl, own, last];
}
function bootDeckOf(): StudioDeck {
	const fresh = newDeckFromQuery();
	if (fresh) return fresh;
	const list = loadDeckList();
	for (const at of bootCandidates()) {
		const hit = at && list.find((d) => d.id === at.deckId);
		if (hit) return hit;
	}
	return list[0] ?? DECKS[0];
}
/** The record the boot deck came from, for its slide and caret. */
function bootRecord(): ActiveDeck | null {
	const id = loadBootDeck().id;
	return bootCandidates().find((at) => at?.deckId === id) ?? null;
}
/** The slide index to boot at — the last-active slide when it belongs to the boot deck
 *  (else 0). Clamping to the deck's real slide count is left to the shell (it already
 *  clamps activeSlide against the viewed set, which can be lens-reshaped). */
export function loadBootSlide(): number {
	return bootRecord()?.slideIndex ?? 0;
}
/** The caret saved with the boot slide: its line's text ('' for another deck, or none saved) and its column, in the
 *  shape the editors carry (`raw` is the Markdown line when the column was a Source caret's). */
export function loadBootCaret(): { line: string; col: { col: number; raw?: string } | null } {
	const a = bootRecord();
	if (!a?.line) return { line: '', col: null };
	return { line: a.line, col: a.col ? (a.colRaw ? { col: a.col, raw: a.line } : { col: a.col }) : null };
}

/**
 * Create + persist a new deck. With `source` given (a deck import) the deck is
 * seeded with that content; otherwise the blank starter, whose heading carries
 * `title` so the deck's name and its cover slide agree from birth. `id` is passed
 * only by a caller that needs a STABLE id across runs (the demo's starter deck,
 * which dedupes itself); everything else mints one. Returns the new deck.
 */
export function createDeck(title = 'Untitled deck', source?: string, { blank = false }: { blank?: boolean } = {}): StudioDeck {
	// Date.now is fine in app code (unlike workflow scripts). Add a short random
	// suffix so two creates in the same millisecond (double-click) can't collide.
	const id = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
	// `blank`: the Studio's own "New deck" stores an empty deck, so Compose opens on its start grid with the caret
	// ready (#3782 A1; the owner's D1 answer). Without it, an empty `source` still seeds the starter slide.
	const body = blank ? '' : source?.trim() ? source : newDeckSource(title);
	const index = loadIndex();
	index.push({ id, title, builtin: false });
	saveIndex(index);
	saveSource(id, body);
	if (hasLegacySource(id)) openedText.set(id, normalizeSourceText(body)); // the editor shows it next
	return { id, title: titleFromSource(body, title), slides: splitSlides(stripFrontMatter(body)) };
}

/**
 * Mirror a deck's RESOLVED title into the index. The title itself lives in the deck —
 * its `title:` override, else its first heading (see resolveTitle) — this keeps the
 * stored mirror in step so the surfaces that read localStorage WITHOUT the app do too:
 * studio.astro's pre-paint instant shell (which would otherwise flash the previous name
 * through hydration) and the backup's readable per-deck filenames. Callers pass
 * `resolveTitle(src)?.text`, NOT the heading: mirroring the heading on a deck that
 * overrides it would paint the cover name the override exists to replace.
 */
export function syncDerivedTitle(id: string, title: string | null): void {
	const t = title?.trim();
	const index = loadIndex();
	const entry = index.find((e) => e.id === id);
	if (!t || !entry || entry.derived === t) return; // unchanged → no write
	saveIndex(index.map((e) => (e.id === id ? { ...e, derived: t } : e)));
}

/** The web origins the reader allowed this deck's images to load from (none by default). */
export function deckWebOrigins(id: string): string[] {
	const o = loadIndex().find((e) => e.id === id)?.webOrigins;
	return Array.isArray(o) ? o.filter((x) => typeof x === 'string') : [];
}

/** Record which web origins this deck may load images from; an empty list blocks them all again. */
export function setDeckWebOrigins(id: string, origins: string[]): void {
	const next = [...new Set(origins)].sort();
	const index = loadIndex();
	if (!index.some((e) => e.id === id)) return;
	saveIndex(
		index.map((e) => {
			if (e.id !== id) return e;
			const { webOrigins: _drop, ...rest } = e;
			return next.length ? { ...rest, webOrigins: next } : rest;
		}),
	);
}

/** Set a deck's explicit creation/rename LABEL — the deliberate act `title` records.
 *  Today only Rename on a deck with no heading to carry the name instead. */
export function setDeckLabel(id: string, title: string): void {
	const t = title.trim();
	const index = loadIndex();
	const entry = index.find((e) => e.id === id);
	if (!t || !entry || entry.title === t) return;
	saveIndex(index.map((e) => (e.id === id ? { ...e, title: t } : e)));
}

/** Remove a deck (index entry + its edited source, checkpoints, chat, chat
 *  draft, and review comments). Every per-deck sidecar this module and
 *  slide-comments.ts own is dropped here — leaving any of them behind orphans
 *  that id's content in localStorage forever (past deletions left checkpoint/
 *  chat/chat-draft keys behind; clearAllDecks's prefix sweep below cleans up
 *  any that predate this fix, but new deletes should never create more). */
export function deleteDeck(id: string, { files = true }: { files?: boolean } = {}): void {
	saveIndex(loadIndex().filter((e) => e.id !== id));
	dropSource(id, files);
	void dropCheckpoints(id);
	void dropChat(id);
	remove(CHAT_DRAFT_PREFIX + id);
	remove(WORDS_PREFIX + id);
	clearComments(id);
	clearActiveDeckIf(id); // don't leave the boot pointer dangling at a deleted deck
}

// ── A deck delete with Undo (design/editorial.md §Studio buttons that commit) ─────────────────────
// A delete leaves the list at once and keeps the deck's data until the Undo window ends: `stageDeckDelete`
// takes it off the list, `restoreDeckDelete` puts it back where it was, `purgeDeckDelete` deletes the data.
// The staged ids are stored, so a tab closed inside the window still finishes the delete at the next boot
// (`stagedDeckDeletes`), and a deck is never left half-deleted. The stage stays until the deck's files are in the Trash: a
// vault that refuses the remove (a full disk) or a tab closed meanwhile once left a file nobody had marked as deleted,
// and the next boot listed the deck again. Refused, the deck waits in Deleted, whole, and the next boot tries again.
const STAGED_DELETES_LS = 'feybon-studio-staged-deletes'; // [{ entry, at, t }]
// `at` is the deck's place in the list; `t` when it was staged, so another tab's boot leaves a live Undo window alone.
// `moving`: 1 while a tab's purge has claimed it and its files are on their way to the Trash. From then on no tab puts it
// back from its stage: a Restore waits for the move and takes it from the Trash. Written as 0 from the start, so the claim
// needs no more room on a full disk.
type StagedDelete = { entry: IndexEntry; at: number; t?: number; moving?: 0 | 1 };
function loadStaged(): StagedDelete[] {
	return read<StagedDelete[]>(STAGED_DELETES_LS) ?? [];
}
/** Fired in this tab when the staged set changes (a delete, its Undo, its purge), so the Deleted tab reads its list again.
 *  Another tab hears the same change as a `storage` event on `STAGED_DELETES_LS` (`isStagedDeletesKey`). */
export const STAGED_DELETES_EVENT = 'feybon:staged-deletes';
export const isStagedDeletesKey = (key: string | null): boolean => key === STAGED_DELETES_LS;
/** False when the browser refused the write (its storage is full): the list stored before stays. */
function saveStaged(list: StagedDelete[]): boolean {
	const ok = !list.length || write(STAGED_DELETES_LS, list);
	if (!list.length) remove(STAGED_DELETES_LS);
	if (typeof window !== 'undefined') window.dispatchEvent(new Event(STAGED_DELETES_EVENT));
	return ok;
}
// A deck whose text is being written to the vault only to go to the Trash (`purgeDeckDelete`'s `keep`): every tab's shelf
// skips it while the write and the remove land, so no tab lists it again from the file that lives for that moment
// (deck-shelf-io `hydrate`). A mark older than a minute is stale (a tab closed mid-way) and ignored.
const KEEPING_LS = 'feybon-studio-keeping'; // { [id]: ms }
const KEEPING_MS = 60_000;
function markKeeping(id: string): void {
	write(KEEPING_LS, { ...(read<Record<string, number>>(KEEPING_LS) ?? {}), [id]: Date.now() });
}
/** Whether a deck is on its way to the Trash through its text's write (see `markKeeping`). */
function isKeeping(id: string): boolean {
	const at = read<Record<string, number>>(KEEPING_LS)?.[id];
	return at !== undefined && Date.now() - at < KEEPING_MS;
}
/** The write and the remove landed: the deck is in the Trash. */
function doneKeeping(id: string): void {
	const marks = read<Record<string, number>>(KEEPING_LS) ?? {};
	delete marks[id];
	if (Object.keys(marks).length) write(KEEPING_LS, marks);
	else remove(KEEPING_LS);
}
/** The decks inside their Undo window that will reach the vault's Trash, for the Deleted tab (Pentimento §5: the list
 *  of deleted things undoes a delete too). Each with its name as the switcher showed it and when it went. A deck that
 *  will not reach the Trash (no vault in this browser, or decks kept in localStorage) is left out: its row could not keep the 7 days it promises.
 *  Before the vault's first read ends, a deck that will reach it is listed: its purge waits for that read (StudioShell
 *  `removeDeck`), so its text goes to the Trash. */
export function stagedDecks(): { id: string; name: string; at: number }[] {
	return loadStaged()
		.filter((s) => s.entry.vault || shelfWillTakeNewDecks())
		.map((s) => {
			// The text while the shelf still holds it; else the title the list last derived (a vault deck leaves the shelf's
			// reach once it is off the index), else its canonical text's.
			const text = loadSource(s.entry.id);
			const name = text !== null ? titleFromSource(text, s.entry.title) : (s.entry.derived ?? titleFromSource(canonicalSource(s.entry), s.entry.title));
			return { id: s.entry.id, name, at: s.t ?? Date.now() };
		});
}
/** Take a deck off the list and keep its data for Undo. False when the deck is not on the list, or when the browser has no
 *  room for the stage: the deck then stays listed, since a delete nobody can remember would come back. */
export function stageDeckDelete(id: string): boolean {
	const index = loadIndex();
	const at = index.findIndex((e) => e.id === id);
	if (at < 0) return false;
	if (!saveStaged([...loadStaged().filter((s) => s.entry.id !== id), { entry: index[at], at, t: Date.now(), moving: 0 }])) return false;
	if (!saveIndex(index.filter((e) => e.id !== id))) {
		saveStaged(loadStaged().filter((s) => s.entry.id !== id));
		return false;
	}
	clearActiveDeckIf(id);
	return true;
}
/** Put a staged deck back at its old place in the list. False when it is no longer staged, when the browser has no room for
 *  the list (the deck then stays staged), or when a purge has
 *  claimed it: its files come back from the Trash then (trash-list `restoreDeckItem`). */
export function restoreDeckDelete(id: string): boolean {
	const staged = loadStaged();
	const s = staged.find((x) => x.entry.id === id);
	if (!s || s.moving || ending.has(id)) return false;
	const index = loadIndex().filter((e) => e.id !== id);
	index.splice(Math.min(s.at, index.length), 0, s.entry);
	// The stage goes first, which makes room for the list's entry. A list the browser still refuses leaves the deck staged,
	// so it is never on neither.
	saveStaged(staged.filter((x) => x !== s));
	if (!saveIndex(index)) {
		saveStaged(staged);
		return false;
	}
	// A vault deck's files may have gone while it was staged (another device deleted it too): they come back from the
	// vault's Trash before any later save is queued, so its history survives (deck-shelf-io `bringBackDeck`).
	if (s.entry.vault) toIo((m) => m.bringBackDeck(id, s.entry.title));
	return true;
}
/** When a staged deck was staged (`t`), so a purge timer ends only the stage it was set for. */
export function stagedAt(id: string): number | undefined {
	return loadStaged().find((x) => x.entry.id === id)?.t;
}
/** Claim a stage for a purge, or give it back. False when the browser refused the write. */
function setMoving(id: string, moving: 0 | 1, more: Partial<IndexEntry> = {}): boolean {
	return saveStaged(loadStaged().map((x) => (x.entry.id === id ? { ...x, entry: { ...x.entry, ...more }, moving } : x)));
}
/** Wait for a purge of a claimed stage, in any tab, then settle what this tab still reads of it. Its files are in the
 *  Trash: the stage is over. They are not (its tab closed, or the vault refused): the stage is free to restore. */
export async function freeStagedDeck(id: string): Promise<void> {
	await deckVaultSettled();
	if (!loadStaged().some((x) => x.entry.id === id && x.moving)) return;
	const trashed = await io().then((m) => m.movedToTrash(id));
	if (trashed) saveStaged(loadStaged().filter((x) => x.entry.id !== id));
	else if (loadStaged().some((x) => x.entry.id === id && x.moving)) setMoving(id, 0);
}
/** Decks whose purge this tab has started and the vault has not answered yet. */
const ending = new Set<string>();
/** Delete a staged deck's data for good: its files go to the vault's Trash, and only once they are there does its stage end
 *  and the rest of it go (`onGone` then runs). A remove the vault refuses changes nothing: the deck stays staged, so it
 *  stays in Deleted and off the list, and the next boot tries again. False when it is not staged (restored, or purged
 *  already), or its purge is under way here. `at`: the stage's time, from the timer set when
 *  it was staged; a stage made since (the deck restored from Deleted, then deleted again) is not this timer's to end. The
 *  boot passes none, and takes over the claim of a tab that closed. */
export function purgeDeckDelete(id: string, at?: number, onGone?: () => void): boolean {
	const s = loadStaged().find((x) => x.entry.id === id);
	if (!s || ending.has(id) || (at !== undefined && s.t !== at)) return false;
	const unstage = (): void => void saveStaged(loadStaged().filter((x) => x.entry.id !== id));
	// Back on the list with its stage still stored (the browser refused the write that ends one): restored, so never deleted.
	if (isListed(id)) {
		unstage();
		return false;
	}
	const end = (files: boolean): void => {
		unstage();
		deleteDeck(id, { files });
		onGone?.();
	};
	// A deck with no file in the vault (a built-in never edited, or one still in its localStorage key) would leave nothing
	// in the Trash, so Deleted could not bring it back (Pentimento §5, the owner's pick "2A"): its text goes to the vault
	// first, and the remove sends it to the Trash for 7 days. A Restore lists it again as the same built-in (deck-shelf-io
	// `entryFor`), its text in the vault from then on, as an edited built-in's is.
	const toWrite = !s.entry.vault && shelfTakesNewDecks();
	// No vault holds it and none will: there is no remove to wait for.
	if (!s.entry.vault && !toWrite) {
		end(true);
		return true;
	}
	const own = loadSource(id);
	if (toWrite) markKeeping(id);
	ending.add(id);
	io().catch(() => ending.delete(id)); // its code did not load: the deck waits in Deleted for the next boot
	toIo(async (m) => {
		const took = await m
			.endDeck(id, {
				claim: () => !isListed(id) && stagedAt(id) === s.t && setMoving(id, 1),
				kept: () => isListed(id) || !loadStaged().some((x) => x.entry.id === id && x.t === s.t && x.moving),
				gone: () => end(false),
				...(toWrite ? { text: own ?? canonicalSource(s.entry) } : {}),
				typed: own !== null,
				// The text now has a file. Should the remove then be refused, the deck is a vault deck from here on, on this shelf
				// with that text: restored as one without a file, its next save would add its whole text to the file's.
				landed: (text) => {
					if (hasLegacySource(id)) return; // its key still holds its text; the boot move sorts the two out
					shelf.set(id, { text, base: text });
					vaultText.set(id, text);
					setMoving(id, 1, { vault: true });
				},
			})
			.finally(() => ending.delete(id));
		if (toWrite) doneKeeping(id);
		if (!took) setMoving(id, 0); // still staged, and free to restore: an open Deleted list hears it and reads again
	});
	return true;
}
/** The decks staged for delete, oldest first: a boot purges them, since their Undo window closed with the tab.
 *  `minAgeMs` skips one staged more recently than that: another open tab may still be showing its Undo. */
export function stagedDeckDeletes(minAgeMs = 0): string[] {
	const now = Date.now();
	return loadStaged()
		.filter((s) => !(minAgeMs && s.t && now - s.t < minAgeMs))
		.map((s) => s.entry.id);
}

// ── Privacy & Data (Workspace → Privacy & Data tab) ─────────────────────────
// This module already owns the knowledge of which keys make up deck CONTENT
// (as opposed to settings/instructions, kept deliberately separate below) — so
// the Privacy & Data tab's stats + "clear decks" action live here too, rather
// than re-deriving the key list in the UI layer.

/** Deck count + a rough byte size for everything this module (+ slide-comments.ts,
 *  a per-deck sidecar) persists as deck CONTENT — used by the Privacy & Data tab's
 *  "Decks" row. Settings/instructions are excluded; they're preferences, not data. */
export function deckContentStats(): { count: number; bytes: number } {
	const count = loadIndex().length;
	let bytes = 0;
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (!k) continue;
			if (k === INDEX_LS || k === ACTIVE_LS || isDeckContentKey(k)) {
				bytes += k.length + (localStorage.getItem(k)?.length ?? 0);
			}
		}
	} catch {
		/* storage unavailable */
	}
	// Checkpoints and chats moved to IndexedDB, so the localStorage scan above no longer sees them.
	// Chats count only once loaded (`hydrateAllChats`); a thread still in localStorage is in the scan.
	bytes += checkpointBytes() + chatChars() + shelfChars();
	return { count, bytes };
}

/**
 * Delete every deck's content — index, edited sources, checkpoints, chats, chat
 * drafts, and comments — resetting the workspace to the built-in starter decks
 * (an empty index re-seeds from DECKS on next load; see loadIndex). Settings and
 * standing instructions are untouched: Privacy & Data clears DATA, not preferences.
 *
 * Sweeps by KEY PREFIX, not just ids in the current index: a deck removed
 * earlier via the ordinary deck-switcher delete could leave its checkpoint/
 * chat/chat-draft/comment keys orphaned once its id fell out of the index
 * (deleteDeck didn't clean those up before this fix) — "Delete Everything"
 * must not leave that behind, or the privacy promise is false. The prefix
 * scan mirrors deckContentStats' own byte count above, which already reads
 * by prefix rather than by index membership for the same reason.
 */
export function clearAllDecks(): void {
	// Known ids first, through the real per-deck API (clearComments dispatches
	// COMMENTS_EVENT so any open comment view refreshes — the prefix sweep below
	// can't do that, since it doesn't know which ids it's touching).
	for (const { id } of loadIndex()) {
		dropSource(id);
		remove(CHAT_DRAFT_PREFIX + id);
		clearComments(id);
	}
	// A deck still inside its Undo window: its entry names the deck, and an Undo after the clear would bring back an
	// empty one, so the staged list goes too (its content goes with the sweep below).
	for (const s of loadStaged()) dropSource(s.entry.id);
	saveStaged([]); // through saveStaged, so an open Deleted list drops the staged rows too
	// Then sweep by KEY PREFIX for anything the index no longer knows about: a
	// deck removed earlier via the ordinary deck-switcher delete could leave its
	// checkpoint/chat/chat-draft/comment keys orphaned once its id fell out of
	// the index (deleteDeck didn't clean those up before this fix) — "Delete
	// Everything" must not leave that behind, or the privacy promise is false.
	// The prefix scan mirrors deckContentStats' own byte count above, which
	// already reads by prefix rather than by index membership for the same
	// reason. Collected into an array before removing anything — mutating
	// localStorage mid-forward-iteration over its own live index would skip keys.
	try {
		const orphaned: string[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k && isDeckContentKey(k)) orphaned.push(k);
		}
		for (const k of orphaned) remove(k);
	} catch {
		/* storage unavailable — non-fatal, matches the read-side scan above */
	}
	// Checkpoints live in IndexedDB now, so clearing them is asynchronous: callers that
	// reload afterwards await `checkpointsSettled()` first, and read the outcome from
	// `lastCheckpointClear()`. Like the source writes guarded by DECKS_CLEARED_EVENT, a
	// checkpoint saved in the moment before that reload is not refused here.
	void clearCheckpoints();
	// Chats too (IndexedDB, chat-store.ts); callers await `chatsSettled()` and read `lastChatClear()`.
	void clearChats();
	// Every deck's undo history (Filo, IndexedDB) is cleared by the caller, governance.ts, which
	// awaits it: this module stays free of the history store, which only the Studio loads.
	// Decks in the vault: their files go asynchronously; callers await `deckVaultSettled()`.
	clearShelf();
	remove(INDEX_LS);
	remove(LIST_TITLES_LS); // deck titles: deck content, cleared with it
	remove(PAGES_LS); // the measured page counts: fingerprints of deck and slide text
	pagesMemo = undefined;
	remove(ACTIVE_LS); // the boot pointer is deck CONTENT state — clear it with the rest
	setTabDeck(null);
	bootDeckId = ''; // no deck open here until the tab records one, as after a delete
	forgetSavedSlide(); // the copy of the last slide shown is deck content too (saved-slide.ts)
	// The live editor has no other way to learn its in-memory deck/source state
	// just went stale — without this, the user could keep typing in the still-
	// focused editor and the existing 400ms debounced autosave (StudioShell)
	// would silently re-write the just-cleared deck's content back to
	// localStorage before the Workspace sheet's reload catches up.
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DECKS_CLEARED_EVENT));
}

/** Fired the instant clearAllDecks finishes — StudioShell listens and stops
 *  every saveSource call for the rest of its lifetime (it's about to be
 *  torn down by a reload anyway; see clearAllDecks above for why this exists). */
export const DECKS_CLEARED_EVENT = 'feybon:decks-cleared';

// HELD SHELL WRITES — a Workspace restore rewrites the stores under this tab, as Delete everything does, and reloads
// 1.1 s after it says so (BackupRestore.tsx). The open editor still holds the deck it had before; a keystroke in that
// window saved it over the deck the restore had just written in place, so the reload booted the old deck plus the
// keystroke and the restored one was gone, with no sign (restore-window-keystroke.spec.ts, every engine, 2026-12-20).
// So the shell's writes of a deck (its text, the boot pointer, the saved slide, a label) are held from the moment the
// restore starts writing decks (`restoreWorkspace`, just before `importStudioState`) until the reload, after one flush so
// the restore compares against the newest edits. Before that moment nothing is held: an edit made while the backup is
// still being read is saved, and the restore keeps it beside the backup's copy. The hold is never released: once decks
// are written this tab's view of them is stale, so a restore that fails after that point reloads too.
let shellWritesHeldFlag = false;
/** Flush the open deck's pending save, then hold the shell's deck writes until the page goes. */
export function holdShellWrites(): void {
	requestSourceFlush();
	shellWritesHeldFlag = true;
}
/** True once a restore has started writing decks: this tab's in-memory deck is stale until the reload. */
export function shellWritesHeld(): boolean {
	return shellWritesHeldFlag;
}
// A test's hold must not reach the next test (#32): vitest.setup.ts lets it go after each one.
if (import.meta.env.MODE === 'test') (globalThis as { __feybonResetShellWrites?: () => void }).__feybonResetShellWrites = () => {
	shellWritesHeldFlag = false;
};

// ── Version history (checkpoints) ──────────────────────────────────────────
// Stored in IndexedDB behind a synchronous cache, with failed writes reported rather
// than swallowed (checkpoint-store.ts). The legacy localStorage prefix is re-exported
// for the storage-overlay drift test and the Clear-all sweep.
export { type Checkpoint, SNAP_PREFIX };

/** Checkpoints for a deck, newest first. */
export function loadCheckpoints(deckId: string): Checkpoint[] {
	return readCheckpoints(deckId);
}
/**
 * Save a checkpoint of `source` (skipping a no-op if it matches the latest), cap
 * the list, and return the updated list. `ts` is passed in so the store stays
 * free of Date.now (callers stamp it).
 */
export function saveCheckpoint(deckId: string, source: string, label: string, ts: number): Checkpoint[] {
	const list = loadCheckpoints(deckId);
	if (list[0]?.source === source) return list; // nothing changed since the last one
	const cp: Checkpoint = { id: `cp-${ts.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ts, label, source, slides: slideCount(source) };
	void appendCheckpoint(deckId, cp);
	return [cp, ...list].slice(0, SNAP_CAP); // the list shown now; the store keeps pinned versions past the cap (`capped`)
}


/**
 * `saveCheckpoint`, but settles once the checkpoint is durable: true when it is stored (or
 * nothing needed saving), false when the write failed. For a caller that is about to change
 * something on the promise of this undo, and must not if the undo was never written.
 */
export function saveCheckpointDurably(deckId: string, source: string, label: string, ts: number): Promise<boolean> {
	const list = loadCheckpoints(deckId);
	if (list[0]?.source === source) return Promise.resolve(true);
	const cp: Checkpoint = { id: `cp-${ts.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ts, label, source, slides: slideCount(source) };
	return appendCheckpoint(deckId, cp);
}

// ANSWER THE WAITING MESSAGE AFTER CONNECTING (engineering/decisions/2026-11-19-chat-card-apply-undo.md, PR #3317).
// An author who asks the chat with no model connected is sent to connect one. OpenRouter's sign-in reloads the page,
// and the message used to sit unanswered after it; now the chat marks the deck that is waiting and answers it once a
// model is ready, and the Studio reopens the chat after the sign-in. sessionStorage, because the mark must survive the
// sign-in's round trip and nothing longer: yesterday's mark must not fire a paid turn by itself. Here, in a module the
// Studio's first load already holds, because the shell reads it on load: a module of its own, shared by the shell and
// the lazy chat, became a chunk the first load fetched (+573 bytes gzipped).
const ANSWER_AFTER_CONNECT_KEY = 'feybon-chat-answer-after-connect';

/** The decks whose last message waits for a model. One entry per deck, so marking one deck never drops another's. */
function waitingDecks(): string[] {
	try {
		const raw = sessionStorage.getItem(ANSWER_AFTER_CONNECT_KEY);
		const list: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(list) ? list.filter((d): d is string => typeof d === 'string') : [];
	} catch {
		return [];
	}
}

function storeWaitingDecks(decks: string[]): void {
	try {
		if (decks.length) sessionStorage.setItem(ANSWER_AFTER_CONNECT_KEY, JSON.stringify(decks));
		else sessionStorage.removeItem(ANSWER_AFTER_CONNECT_KEY);
	} catch {
		/* storage unavailable: the author asks again */
	}
}

/** Remember that `deckId`'s last message is waiting for a model. */
export function markAnswerAfterConnect(deckId: string): void {
	const decks = waitingDecks();
	if (!decks.includes(deckId)) storeWaitingDecks([...decks, deckId]);
}

/** Whether `deckId` has a message waiting for a model. */
export function hasAnswerAfterConnect(deckId: string): boolean {
	return waitingDecks().includes(deckId);
}

/** Take (read and clear) the mark for `deckId`: true at most once per mark, so the waiting message is answered once. */
export function takeAnswerAfterConnect(deckId: string): boolean {
	const decks = waitingDecks();
	if (!decks.includes(deckId)) return false;
	storeWaitingDecks(decks.filter((d) => d !== deckId));
	return true;
}

/** The chat change card's mark for "this card never saves a History entry of its own" (change-card-types.ts
 *  `NO_ENTRY`). Here, in a module the Studio's first load already holds, so the shell reads it for free. */
export const CHAT_CARD_NO_ENTRY = 'none';

/**
 * Save a checkpoint like `saveCheckpoint`, and return its id with the list, so a caller can relabel it later.
 * The id is null when nothing was saved (the deck already matched the newest checkpoint).
 */
export function saveCheckpointWithId(deckId: string, source: string, label: string, ts: number): { list: Checkpoint[]; id: string | null } {
	const list = saveCheckpoint(deckId, source, label, ts);
	return { list, id: list[0]?.source === source && list[0].label === label && list[0].ts === ts ? list[0].id : null };
}

/**
 * Rename one checkpoint in place, keeping its source, time and place in the list: the chat's change card keeps ONE
 * History entry per card and updates its label as rows are applied and undone
 * (engineering/decisions/2026-11-19-chat-card-apply-undo.md §6). Returns the updated list; unchanged when the id is gone.
 */
export function relabelCheckpoint(deckId: string, id: string, label: string): Checkpoint[] {
	const list = loadCheckpoints(deckId);
	if (!list.some((c) => c.id === id && c.label !== label)) return list;
	const next = list.map((c) => (c.id === id ? { ...c, label } : c));
	void replaceCheckpoints(deckId, next);
	return next;
}

/** Rewrite every checkpoint's source of one deck through `fn`, leaving ids, times and labels alone. For a
 *  restore that renamed a photo: a checkpoint that still named the old name would bring back the wrong picture. */
export function mapCheckpointSources(deckId: string, fn: (source: string) => string): Promise<boolean> {
	return mapCheckpoints(deckId, fn);
}

// ── Mastro chat history (per deck) ──────────────────────────────────────
// Threads live in IndexedDB (chat-store.ts); CHAT_PREFIX is their legacy localStorage key and fallback,
// re-exported here for the storage-overlay drift test and the prefix sweeps below.
export { CHAT_DOC_PREFIX, CHAT_PREFIX };

/** A reviewable, re-appliable proposed edit persisted on an assistant turn. Structural
 *  (matches mastro.ts ProposedEdit) so the store doesn't import the AI module. `raw`
 *  is re-fed to applyEdit against the CURRENT deck at Apply-time — never a stale snapshot. */
export type ChatProposal = {
	label: string;
	slide: number;
	action: string;
	raw: { action: string; slide: number; body: string; key?: string; value?: string | null; block?: boolean };
	before: string;
	after: string;
	diff: { type: string; text: string }[];
	/** Insert: the slide it goes after; delete: the slide before it (by text). Absent on older threads. */
	anchor?: string;
};

/** A photo attached to a user turn — a REFERENCE to a Library asset, never the bytes. The picture
 *  lives in the media store (`asset:<name>`); the thread keeps only the name and its size, so a
 *  conversation stays a few kilobytes however many photos it has seen. */
export type ChatPhoto = { name: string; width: number; height: number };

/** A short video attached to a user turn: what the thread keeps of it. */
export type ChatVideo = {
	/** The clip's name in the Library (Videos). The poster is read from there, so the thread stays small. */
	name: string;
	durationMs: number;
	/** Only on a thread saved before clips lived in the Library: a small JPEG data URL of the first frame. */
	poster?: string;
};

/** What one assistant reply cost and how full the model's window was after it. All of it comes
 *  back in the response's own `usage` block, so recording it adds no request and no charge.
 *  `prompt` is the LAST round's input — the conversation the model had to read, i.e. the context
 *  fill, and `cached` is the part of it read from cache — while `cost`, `completion` and `reasoning` are summed over the turn's rounds. */
export type ChatUsage = {
	cost: number;
	prompt: number;
	completion: number;
	/** Of `prompt`, the tokens served from the prompt cache (the last round's, like `prompt`). null when the provider reported no
	 *  cache figure: unknown, never 0 (#3533 S02). A thread saved before this reads its 0 as 0. */
	cached: number | null;
	/** Output tokens the model spent thinking (already inside `completion`). 0 on a model that does not report it. */
	reasoning: number;
	rounds: number;
	/** The model's context window in tokens, or null when the catalog did not know it. */
	window: number | null;
	model: string;
	/** True when a figure here is ours, not the provider's: after a compaction (until the next reply) `prompt` estimates the
	 *  smaller thread, and on a stopped or failed turn the round that never reported its usage is priced as an estimate (#3533 S01). */
	estimated?: boolean;
	/** True when `cost` includes a round priced by our estimate because it never reported its usage (a Stop, a dropped
	 *  connection). Apart from `estimated`, which compaction also sets for `prompt` alone (#3533 S01). */
	costEstimated?: boolean;
};

/** One command the agent ran: its name, the arguments it sent, and a short form of what came back. */
export type ChatTraceCall = { name: string; args: string; result: string };

/** One model call within a reply. `reasoning` is the model's own thinking when its provider streams it. */
export type ChatTraceRound = {
	reasoning?: string;
	/** The prose the model wrote beside its tool calls (or its final answer). */
	text?: string;
	calls: ChatTraceCall[];
	cost: number;
	/** This call's input and output tokens. */
	prompt: number;
	completion: number;
	/** Of `prompt`, the tokens read from the prompt cache; null when the provider reported none (unknown, not 0). Absent on a
	 *  trace saved before this was kept. */
	cached?: number | null;
	/** The call was stopped or failed before it reported its usage, so `cost` and the tokens are our estimate (#3533 S01). */
	estimated?: boolean;
};

/** Everything "Show work" lists for a reply. Bounded by `boundTrace` (chat-trace.ts) before it is saved. */
export type ChatTrace = {
	rounds: ChatTraceRound[];
	/** Estimated tokens by part of the FIRST call's input — what we sent, not what we were billed (the billed total is `usage.prompt`). */
	sent: { primer: number; deck: number; history: number; tools: number; docs: number; photos: number };
};

export type ChatMessage = {
	/** A permanent id, 128 random bits (chat-doc.ts `newMessageId`): how a save names the message it changes or
	 *  deletes (engineering/decisions/2026-11-12-chat-threads-crdt.md §11.2). Never sent to the model. Stamped by the
	 *  store when a new message reaches it without one. */
	id?: string;
	/** Assistant turn only: the id of the question it answers, so it stays next to it (chat-doc.ts `viewOf`). */
	replyTo?: string;
	role: 'user' | 'assistant';
	content: string;
	/** User turn only: the photos attached to it. */
	photos?: ChatPhoto[];
	/** User turn only: the video attached to it — its Library name and length, never the bytes. */
	videos?: ChatVideo[];
	/** Assistant turn only: the edits it proposes (reviewable per-slide diffs). */
	proposed?: ChatProposal[];
	/** Assistant turn only: an act it queued for the author to confirm (structural copy of
	 *  chat-actions.ts ChatAction, so the store does not import the AI modules). */
	action?: { kind: 'create_deck'; title: string; markdown: string; outline: string[]; slides: number; errors: number; state?: 'done' | 'declined' };
	/** Assistant turn only: Auto applied its edits (the card stays as a read-only record of them). */
	autoApplied?: boolean;
	/** Assistant turn only: why Auto left its edits for the author to apply. */
	autoHeld?: string;
	/** Whether that proposal has been applied. Only ever set when at least one edit
	 *  actually changed the deck — a fully-refused run leaves it unset, so the log can't
	 *  show a green tick over a deck that never moved. */
	applied?: boolean;
	/** How many edits landed, and how many the splice refused — set only on a PARTIAL
	 *  run, so the badge can say "Applied 2 of 3" instead of a flat "Applied". */
	appliedCount?: number;
	refused?: number;
	/** Assistant turn only: each proposed edit's state on the change card (change-card.ts `RowState`: waiting,
	 *  applied, discarded, undone), index-aligned with `proposed`. Absent on threads from before per-row apply,
	 *  which read as all applied when `applied` is set (`rowStates`). */
	rows?: ('waiting' | 'applied' | 'discarded' | 'undone')[];
	/** Assistant turn only: the id of the card's ONE History entry, so later actions relabel it instead of adding
	 *  more (engineering/decisions/2026-11-19-chat-card-apply-undo.md §6). */
	cardCheckpoint?: string;
	/** Assistant turn only: when the card first changed the deck (ms), for that History entry's label. */
	cardAt?: number;
	/** Assistant turn only: what the chat agent read, changed and checked to produce it
	 *  ("read about the kpi layout", "checked the deck") — shown under the reply as one sentence (chat-activity.ts) so the author can see the
	 *  answer was grounded, not guessed. Never sent back to the model. */
	activity?: string[];
	/** Assistant turn only: cost and context fill for this reply (ChatUsage). Never sent back to the model. */
	usage?: ChatUsage;
	/** The first message kept after a compaction: the briefing that stands in for the `count` messages before it, and the tokens it saves per turn (estimated). The model reads it ahead of this message (chat-compact.ts `modelText`); the author sees it as a divider. */
	compacted?: { summary: string; count: number; saved: number };
	/** Assistant turn only: the rounds behind this reply — reasoning, commands, per-call cost (ChatTrace). Never sent back to the model. */
	trace?: ChatTrace;
};

/** A deck's thread, synchronously. Until the deck's chat has loaded (`hydrateChat`, chat-store.ts)
 *  this is its legacy localStorage thread or []; a panel that saves must wait for `chatLoaded`. */
export function loadChat(deckId: string): ChatMessage[] {
	return readChat(deckId);
}
/** Only this many of a thread's newest replies keep their Show-work trace (chat-doc.ts, where the store applies it). */
export { CHAT_TRACE_KEEP };

/** Store a change to a deck's chat (chat-store.ts `writeChat`): the difference from `base`, the thread `next` was built
 *  from, to `next`. Without `base`, add-only (a restore, a new deck's first line). The cap (`CHAT_CAP`) and old traces
 *  are trimmed by the store on the merged thread. Resolves true once stored. */
export function saveChat(deckId: string, next: ChatMessage[], base?: readonly ChatMessage[]): Promise<boolean> {
	return writeChat(deckId, next, base);
}
export { CHAT_CAP };

// The unsent chat draft, per deck — so a closed (or unmounted) Mastro panel
// keeps what the author was typing. Paired with the persisted history above, the
// chat's full state survives the panel going away (the activity-bar model closes
// it entirely; nothing should be lost on the way out).
export const WORDS_PREFIX = 'feybon-studio-words-'; // + deckId → words typed for a deleted slide (waiting-words.ts)
export const CHAT_DRAFT_PREFIX = 'feybon-studio-chatdraft-'; // + deckId → string (exported for the storage-overlay drift test)

/**
 * Every per-deck CONTENT key prefix, in one list: `deckContentStats` counts these, `clearAllDecks`
 * sweeps them, and the storage overlay's drift test checks each routes to its own category. The
 * test also reads this file and slide-comments.ts for any `feybon-studio-…-` prefix literal, so a
 * new content prefix fails CI until it is listed here (#1930; the two sweeps used to spell the
 * set out inline, and a prefix with no export of its own could drift past the overlay).
 */
export const DECK_CONTENT_PREFIXES: readonly string[] = Object.freeze([SRC_PREFIX, FILO_SUM_PREFIX, SNAP_PREFIX, CHAT_PREFIX, CHAT_DOC_PREFIX, CHAT_DRAFT_PREFIX, COMMENTS_KEY_PREFIX, WORDS_PREFIX, SAVED_SLIDE_KEY, TYPED_PREFIX, EARLY_PREFIX]);
// The chat's model choice shares CHAT_PREFIX but is a preference: Privacy & Data clears data, not preferences.
const isDeckContentKey = (k: string) => !NOT_A_THREAD.has(k) && DECK_CONTENT_PREFIXES.some((p) => k.startsWith(p));
export function loadChatDraft(deckId: string): string {
	return read<string>(CHAT_DRAFT_PREFIX + deckId) ?? '';
}
export function saveChatDraft(deckId: string, draft: string): void {
	if (draft) write(CHAT_DRAFT_PREFIX + deckId, draft);
	else remove(CHAT_DRAFT_PREFIX + deckId);
}

// `language` is the BCP-47 output locale for AI deck content (see studio-language).
// `posture` is the persisted density stop — the always-visible, reversible dial
// that replaced the one-way `onboarded` ratchet + welcome banner (2026-07-17-studio-persona-dial.md).
// It is written ONLY by an explicit dial interaction (never by engagement), so a
// user boots where they left off and the surface never drifts. `'write'` = today's
// Focus body (editor + preview), `'craft'` = the full desktop. (The `'read'`
// newcomer home lands in a later milestone; the union widens then.)
// `handleStyle` — how the Foundry finish designer draws its on-canvas placement
// handles (wash hotspot / mark / spotlight). 'knob' is the familiar slider-thumb (the
// default, most obviously grabbable); 'reticle' is a precise, see-through crosshair for
// designers. A workspace preference, so the whole team's Studio reads the same way.
export type HandleStyle = 'knob' | 'reticle';
// `pdfPages` — the page-image format Share → PDF embeds. 'png' (default) is
// pixel-lossless; 'jpeg' (q95) exports about twice as fast and several times
// smaller, at the price of JPEG's edge artifacts (visually clean, never
// mathematically lossless). A fidelity-vs-speed call that belongs to the USER,
// so it lives here as a workspace preference rather than a hardcoded default.
export type PdfPages = 'png' | 'jpeg';
// `pdfWriter` — how Share → PDF builds the file. 'text' (default) is the shared writer
// the CLI uses too (lib/core/pdf-compose): the words, charts and images are real text,
// vectors and original images over one photo of each slide's background, so the PDF is
// sharp at any zoom, small, and fast to open. 'photo' is one picture per page (with an
// invisible text layer), the lane `pdfPages` then formats. A user's escape hatch, and
// the fallback the export takes by itself if the shared writer cannot run.
export type PdfWriter = 'text' | 'photo';
// `overflowMarker` — who the overflow signal is addressed to in a deck you EXPORT.
// A slide whose content exceeds the frame is clipped (not scrollable, not printed),
// so the artifact says so; this decides in whose language. 'reader' (default) is a
// calm "Content clipped" pill for a recipient; 'author' is the full authoring signal
// (red ring, per-cell "Fix Me" overlays) you see while editing; 'off' shows nothing
// and is for a deck you have already checked fits.
//
// A workspace preference rather than a deck key, deliberately: one deck source is
// previewed while authoring, exported for a recipient, and printed to PDF, and those
// three want different answers — so it is a property of what you are producing, not
// of the deck. Same altitude as `pdfPages` above. It reaches Share → Marp bundle (as the
// per-export step's default) and Share → Webpage (as the level its bake runs at, so a player
// never ships the authoring ring to its reader); the image exports have their own steps.
//
// `off` is a valid LEVEL but never a valid STANDING default (the Workspace card does
// not offer it, and lib/core/resolve-overflow-marker.js rejects it there): a silence
// that applies to every future export with nothing to notice it by is the failure
// this setting exists to prevent. Choose it per export in the Share step instead.
// engineering/decisions/2026-07-30-overflow-marker-register.md
export type OverflowMarker = 'author' | 'reader' | 'off';
/** The subset a stored workspace default may take. */
export type StandingOverflowMarker = Exclude<OverflowMarker, 'off'>;
// `lensDefaults` — whether decks INHERIT the workspace default reader views (the curated two,
// workspace-lenses.ts). ON by default: a fresh deck shows the two starter views in its Lenses panel
// without baking anything into its source (the delta model — see workspace-lenses.ts). Turning it off
// drops the inherited starters from every deck that never materialized (approved/edited/dropped) one.
// The persisted density stop. (`'read'` — the full-bleed newcomer home — widens
// this union in a later milestone; today's two stops map to the existing surfaces.)
export type Posture = 'read' | 'write' | 'craft';
export const POSTURES: readonly Posture[] = ['read', 'write', 'craft'];
/**
 * Stored posture values that a PREVIOUS build wrote under a different name, mapped
 * to the stop they are today. Read on every load, written by nothing.
 *
 * The full stop used to be called `'build'` (2026-07-17-studio-persona-dial.md); it
 * is `'craft'` as of 2026-08-11-studio-craft-stop-rename.md. Without this map the
 * rename would be a silent DEMOTION rather than a rename: `isPosture('build')` goes
 * false, the stored value is discarded as corruption, and every returning power user
 * boots into Write with their saved home gone. An alias is the whole migration —
 * there is no rewrite pass over storage, because `saveSettings` re-persists the
 * normalized value the next time anything is saved, and until then the alias answers.
 *
 * Exported because the pre-paint seed in `studio.astro` reads the same key from the
 * same storage and MUST resolve it the same way (it receives this through
 * `define:vars`). A seed that resolved a different stop than the store paints the
 * wrong skeleton and the hand-off shows as a jump — see BOOT_POSTURE below.
 */
export const POSTURE_ALIASES: Readonly<Record<string, Posture>> = { build: 'craft' };
/**
 * Resolve a stored value (current name or legacy alias) to a stop, else null.
 *
 * `Object.hasOwn` rather than a bare `POSTURE_ALIASES[v]` truthiness test: the map is
 * an object literal, so `'constructor'` / `'toString'` / `'__proto__'` would look up
 * INHERITED members and hand back a truthy non-Posture. Storage is attacker-adjacent
 * enough for that to matter — `importStudioState` restores `settings` verbatim from a
 * `.json` a person was handed — and the symptom is the exact one the validation below
 * exists to prevent: a "valid" stop that no dial segment matches, so the dial lights
 * nothing. (Found by the independent checker on this rename.)
 */
const asPosture = (v: unknown): Posture | null => {
	if (POSTURES.includes(v as Posture)) return v as Posture;
	return typeof v === 'string' && Object.hasOwn(POSTURE_ALIASES, v) ? POSTURE_ALIASES[v] : null;
};
/**
 * The stop a browser with no explicitly-stored posture boots on — the ONE
 * declaration of that answer.
 *
 * It has to be one, because three places need it and they are not free to
 * disagree: `DEFAULT_SETTINGS` below, `derivePosture` below that, and the
 * pre-paint seed in `studio.astro` (which receives it through `define:vars`).
 * The seed computes the skeleton's preview box from the stop it expects the app
 * to render, so a seed that derives a DIFFERENT stop than the store paints a
 * full-bleed box against a split — or the reverse — and the hand-off to the
 * hydrated app shows as a jump. That drift is not hypothetical: it shipped twice
 * during #1286/#1283, once per constant that was written down more than once.
 */
export const BOOT_POSTURE: Posture = 'write';
/**
 * The stop a LEGACY `onboarded: true` visitor keeps — they had already reached the
 * full surface, so the migration must not demote them. Named for the same reason
 * BOOT_POSTURE is: the pre-paint seed needs the identical answer, and a second
 * hand-written copy of it is how #1286 shipped twice.
 */
export const LEGACY_ONBOARDED_POSTURE: Posture = 'craft';
// `readHintSeen` — the one-time "this sample deck is yours → Edit this slide"
// orientation hint on the Read stop is shown until the newcomer edits or dismisses
// it, then never again. (It is content attached to the Edit button, not a banner —
// it points INTO the app, never recurs, and blocks nothing.)
// `intentSearch` is the On-Device tab's one switch: when on, the add-slide gallery
// answers a described intent ("who owns what") as well as a remembered name. It runs
// entirely in this tab — no model, no download, no request — so the only reason to
// turn it off is a preference for literal matching. Default on.
// `crashReports` — whether the crash sentinel RECORDS (docs/src/lib/crash-sentinel.ts).
// OFF by default, and the only setting here that is. Everything else in this type is
// a preference about how the Studio behaves; this one decides whether a background
// process writes a diary of your session to this device — breadcrumbs, a heap
// trajectory, and every error, INCLUDING whatever a third-party library chose to put
// in a `console.error` argument. That is not a thing to switch on for someone.
// See `2026-08-18-crash-toast-retirement.md` §"Opt-in".
/**
 * How the editor pane writes the deck: COMPOSE (the rich editor, the default since 2026-11-10) or SOURCE (the
 * Markdown itself, for power users). Stored so a power user picks Source once. Anything else reads as Compose,
 * including the `'markdown'` an earlier build held in memory under that name.
 * engineering/decisions/2026-11-10-compose-first.md.
 */
export type EditMode = 'compose' | 'source';
export const asEditMode = (v: unknown): EditMode => (v === 'source' ? 'source' : 'compose');
export type StudioSettings = { validation: boolean; pageNumbers: boolean; headerFooter: boolean; language: string; posture: Posture; readHintSeen: boolean; handleStyle: HandleStyle; pdfPages: PdfPages; pdfWriter: PdfWriter; overflowMarker: StandingOverflowMarker; lensDefaults: boolean; intentSearch: boolean; crashReports: boolean; imageModel: string; imageLook: ImageLook; editMode: EditMode; calloutGrid: boolean };
const DEFAULT_SETTINGS: StudioSettings = { validation: true, pageNumbers: true, headerFooter: false, language: DEFAULT_LANGUAGE, posture: BOOT_POSTURE, readHintSeen: false, handleStyle: 'knob', pdfPages: 'png', pdfWriter: 'text', overflowMarker: 'reader', lensDefaults: true, intentSearch: true, crashReports: false, imageModel: DEFAULT_IMAGE_MODEL, imageLook: DEFAULT_IMAGE_LOOK, editMode: 'compose', calloutGrid: false };

// Derive the boot stop for a browser with no explicitly-stored posture — the
// hardened three-population form (R4/R6, prior-use-first so an actively-editing
// user is never demoted): an explicit legacy `onboarded:true` (they reached the
// full surface) → keep it → 'craft'; everyone else → 'write'. Once derived for a
// fresh visitor, the boot stop is persisted ONCE (see hasStoredPosture + the
// mount effect in StudioShell) so a first-session action like creating a deck
// can never silently re-derive it upward.
//
// A true first visit used to land on 'read' — the gentlest home. That is the
// wrong default for what the Studio IS: people arrive to make a deck, and Read
// hides the editor, so the first act of every newcomer was to work out how to
// leave the stop they were put on (#1286). Write is the calm middle — editor
// plus preview, no Craft chrome — so it orients without hiding the point. Read
// remains one click away on the posture dial, and is still what an explicitly
// stored 'read' restores.
function derivePosture(legacyOnboarded: boolean | undefined): Posture {
	if (legacyOnboarded === true) return LEGACY_ONBOARDED_POSTURE;
	return BOOT_POSTURE;
}
// True only when a posture was EXPLICITLY written to storage (not merely derived).
// The mount effect uses this to persist a fresh visitor's derived stop exactly once.
// A legacy `'build'` counts as stored — it IS an explicit choice, just under the old
// name — so the rename never re-derives over a stop the user picked.
export function hasStoredPosture(): boolean {
	try {
		return asPosture(read<Partial<StudioSettings>>(SETTINGS_LS)?.posture) !== null;
	} catch {
		return false;
	}
}

export function loadSettings(): StudioSettings {
	// `onboarded` is read for one migration cycle then dropped from the persisted
	// object (excluded from the spread below), so it never lingers as a stale second
	// source of truth beside `posture`.
	const { onboarded: legacyOnboarded, ...saved } = (read<Partial<StudioSettings> & { onboarded?: boolean }>(SETTINGS_LS) ?? {});
	// Seed the language from the browser the FIRST time only (no saved value); the
	// user's explicit pick wins forever after. detectLanguage falls back to en-US.
	const language = saved.language ?? detectLanguage();
	// Validate rather than trust: an unknown stored value (corruption, or a `'read'`
	// written by a later build then rolled back) must fall back to the derived stop,
	// never flow through to leave the dial lighting no segment. `asPosture` also folds
	// in POSTURE_ALIASES, so a pre-rename `'build'` resolves to Craft instead of being
	// read as corruption and demoted to Write.
	const posture = asPosture(saved.posture) ?? derivePosture(legacyOnboarded);
	// Same "validate rather than trust" as `posture`. The search core tests `intent !== false`,
	// so any non-boolean falsy value (0, null, "", an explicit undefined from a hand-edited or
	// third-party workspace backup) would render the Switch OFF while the feature kept running.
	const intentSearch = typeof saved.intentSearch === 'boolean' ? saved.intentSearch : DEFAULT_SETTINGS.intentSearch;
	// FAILS CLOSED, which is the difference between this flag and `intentSearch`
	// above. That one validates so a junk value cannot render the Switch OFF while
	// the feature keeps running; this one has a SAFE direction — only an explicit
	// `true` records. A corrupted, hand-edited, or third-party-backup value can
	// therefore only ever turn recording off, never silently on. The recorder reads
	// the same field the same way from its hoisted page script (see
	// `crashRecordingEnabled` in lib/crash-sentinel.ts, pinned against this line by
	// a unit test) — both must agree that anything other than `true` means no.
	const crashReports = saved.crashReports === true;
	// The author grid over every picture (`@callout{for=C3}`): an authoring aid, off unless the author turns it on.
	const calloutGrid = saved.calloutGrid === true;
	// Only an explicit 'photo' opts out of the shared writer; anything else is the default.
	const pdfWriter: PdfWriter = saved.pdfWriter === 'photo' ? 'photo' : 'text';
	// The photo-looking model is an OpenRouter id (`vendor/name`, or the `~vendor/name-latest` alias); anything else reads as the default.
	const imageModel = typeof saved.imageModel === 'string' && /^~?[\w.-]+\/[\w.:-]+$/.test(saved.imageModel) ? saved.imageModel : DEFAULT_IMAGE_MODEL;
	return { ...DEFAULT_SETTINGS, ...saved, language, posture, intentSearch, crashReports, calloutGrid, pdfWriter, imageModel, imageLook: asImageLook(saved.imageLook), editMode: asEditMode(saved.editMode) };
}
// Notify same-tab listeners a setting changed (the native `storage` event only fires in
// OTHER tabs). The Foundry designer listens so a handle-style switch in the Workspace
// sheet reflects live without a remount.
export const SETTINGS_EVENT = 'feybon:settings';
export function saveSettings(partial: Partial<StudioSettings>): void {
	const next = { ...loadSettings(), ...partial };
	// Normalize the stop at the WRITE boundary, not just the read one. `partial` can
	// carry a legacy or junk value straight past `loadSettings`'s normalization —
	// `importStudioState` passes a whole `settings` object lifted verbatim out of a
	// backup file, and a backup taken before the Craft rename holds `posture: 'build'`.
	// Without this the old spelling re-enters storage at an arbitrary future date, so
	// POSTURE_ALIASES would have to live forever instead of covering one load.
	write(SETTINGS_LS, { ...next, posture: asPosture(next.posture) ?? BOOT_POSTURE });
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
}

// ── The add-slide gallery's layout (#1657) ──────────────────────────────────
// GRID (a dense wall of previews — recognition first) or LIST (one row per slide,
// the preview beside its prose — names and purpose first). Persisted so the choice
// survives closing the gallery, the way a file browser remembers its view.
//
// Deliberately NOT part of `StudioSettings`: that type is the workspace's authored
// state and rides along in the backup file. This is furniture — it belongs to the
// screen you are sitting at, not to the deck you would restore onto another one.
const PICKER_VIEW_LS = 'feybon-studio-picker-view';
export type PickerView = 'grid' | 'list';
/** Anything but a stored `'list'` reads as the grid default — a junk or absent
 *  value can only ever fall back, never throw. */
export function loadPickerView(): PickerView {
	return read<PickerView>(PICKER_VIEW_LS) === 'list' ? 'list' : 'grid';
}
export function savePickerView(view: PickerView): void {
	write(PICKER_VIEW_LS, view);
}

// ── The chat's mode (Talk / Review / Auto) ─────────────────────────────────
// One choice for the workspace, not per deck: it says how much the author lets the chat do, and
// that does not change when they open another deck. Furniture like the picker view, so it stays out
// of the backup. Named `chatmode`, not `chat-mode`: `feybon-studio-chat-` is the per-deck history
// prefix, and `clearAllDecks` would sweep a key under it. Anything unknown reads as Review.
const CHAT_MODE_LS = 'feybon-studio-chatmode';
export type StoredChatMode = 'talk' | 'review' | 'auto';
export function loadChatMode(): StoredChatMode {
	const v = read<string>(CHAT_MODE_LS);
	return v === 'talk' || v === 'auto' ? v : 'review';
}
export function saveChatMode(mode: StoredChatMode): void {
	write(CHAT_MODE_LS, mode);
}

// ── The Inspector's settings view (deck + slide scopes share ONE choice) ────
// GROUP (the pill-tabbed panel — one section at a time) or LIST (every section down
// one continuous scroll under its own heading). Furniture, for the same reason
// `PickerView` is: it belongs to the screen you are sitting at, not to the deck you
// would restore onto another one, so it stays out of `StudioSettings` and out of the
// backup file.
//
// ONE key for both scopes on purpose. Someone who wants the flat list wants it for
// settings, not for the deck half of settings — two keys would let the two panels
// disagree about a preference the user expressed once.
const SETTINGS_VIEW_LS = 'feybon-studio-settings-view';
export type SettingsPanelView = 'group' | 'list';
/** Anything but a stored `'list'` reads as the grouped default — a junk or absent
 *  value can only ever fall back, never throw. */
export function loadSettingsView(): SettingsPanelView {
	return read<SettingsPanelView>(SETTINGS_VIEW_LS) === 'list' ? 'list' : 'group';
}
export function saveSettingsView(view: SettingsPanelView): void {
	write(SETTINGS_VIEW_LS, view);
}

// ── The Inspector's settings TIER (Basic / Advanced — both scopes share ONE choice) ────
// How MUCH of each panel shows, a separate axis from the grouped/list layout above
// (ui/settings-view.tsx `SettingsTier`). Furniture again, for the same reason: it is about
// the person at the screen, not the deck. BASIC is the default, and anything but a stored
// `'advanced'` reads as it — the short list is what a first visit should meet.
const SETTINGS_TIER_LS = 'feybon-studio-settings-tier';
export type SettingsPanelTier = 'basic' | 'advanced';
export function loadSettingsTier(): SettingsPanelTier {
	return read<SettingsPanelTier>(SETTINGS_TIER_LS) === 'advanced' ? 'advanced' : 'basic';
}
export function saveSettingsTier(tier: SettingsPanelTier): void {
	write(SETTINGS_TIER_LS, tier);
}

// ── Workspace export / import (the backup feature's store half) ─────────────
// The knowledge of WHICH keys make up a Studio workspace stays in this module;
// workspace-backup.ts only packs/unpacks what these two functions hand it.
// Excluded on purpose: the OpenRouter key + PKCE verifier (secrets never enter
// a backup file that may be emailed or synced) and site-chrome palette prefs.

const LAST_BACKUP_LS = 'feybon-studio-last-backup'; // epoch ms of the last download
const BACKUP_NUDGE_LS = 'feybon-studio-backup-nudge-at'; // epoch ms of the last nudge shown

export type StudioExport = {
	index: IndexEntry[];
	/** EDITED sources only, by deck id — built-ins that were never touched
	 *  restore from their canonical source, so a backup can't pin stale copies. */
	sources: Record<string, string>;
	checkpoints: Record<string, Checkpoint[]>;
	chats: Record<string, ChatMessage[]>;
	settings: StudioSettings;
	/** CLOUD standing instructions — unlimited. */
	instructions: string;
	/** ON-DEVICE standing instructions — separate from the cloud field, capped at
	 *  ON_DEVICE_INSTRUCTIONS_MAX (see below). */
	onDeviceInstructions: string;
};

/**
 * Every deck's CURRENT full source — edited override where one exists, the
 * canonical built-in source otherwise. This is what the backup's readable
 * decks/ copies pack: a person inspecting their backup must see EVERY deck
 * from the switcher, not just the ones they happen to have touched (the
 * edited-only variant shipped first and read as "my decks weren't backed up").
 */
export function resolvedSources(): { entry: IndexEntry; source: string }[] {
	return loadIndex().map((entry) => ({ entry, source: loadSource(entry.id) ?? canonicalSource(entry) }));
}

// Ask the live shell to flush its debounced editor save (StudioShell persists
// the active deck's source on a 400ms debounce) — dispatched by the backup
// path so a download taken mid-keystroke can't miss the newest edits.
export const FLUSH_EVENT = 'feybon:flush-deck';
export function requestSourceFlush(): void {
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FLUSH_EVENT));
}

/** Snapshot everything user-authored in the Studio's localStorage. */
export function exportStudioState(): StudioExport {
	const index = loadIndex();
	const sources: Record<string, string> = {};
	const checkpoints: Record<string, Checkpoint[]> = {};
	const chats: Record<string, ChatMessage[]> = {};
	for (const e of index) {
		const src = loadSource(e.id);
		if (src != null) sources[e.id] = src;
		const cps = loadCheckpoints(e.id);
		if (cps.length) checkpoints[e.id] = cps;
		const chat = loadChat(e.id);
		if (chat.length) chats[e.id] = chat;
	}
	return { index, sources, checkpoints, chats, settings: loadSettings(), instructions: loadInstructions(), onDeviceInstructions: loadOnDeviceInstructions() };
}

export type ImportSummary = {
	added: number;
	restoredCopies: number;
	skipped: number;
	/** Every deck id this import WROTE (added as-is, restored in place, or a new copy). A deck it
	 *  skipped because the same source was already here is not in it. */
	written: string[];
	/** Backup deck id → the new id its copy was stored under, for a deck that diverged. */
	copies: Record<string, string>;
	/** Decks this browser refused to store (a full quota, most often): not restored, not counted
	 *  above, each named with the reason, the shape the restore report lists. */
	refused: { name: string; why: string }[];
	/** The backup deck ids behind `refused`, so the photo lane skips their deck-scoped photos. */
	refusedIds: string[];
};

/**
 * Merge a backup into the current workspace (never destructive):
 *   · a deck id we don't have → added as-is (source, checkpoints, chat ride along);
 *   · a deck id we DO have with the same source (or none) → skipped, but its
 *     checkpoints/chat fill in wherever ours are empty;
 *   · a deck id we have with a DIFFERENT source → imported as a NEW deck titled
 *     "<title> (restored)" so nothing on this device is overwritten.
 * Settings + instructions are restored from the backup (they're the user's own
 * values either way). `ts` is passed in so the store stays free of Date.now.
 */
/** A backup's versions, capped, without their stored slide counts: a backup is outside input, and a
 *  count it carries is not checked against the text, so the row counts from the text instead. */
// `pinned` is not taken from a file either: a backup that pinned every version would grow the history without end.
const fromBackup = (list: Checkpoint[]): Checkpoint[] => list.slice(0, SNAP_CAP).map(({ slides: _untrusted, pinned: _pin, ...c }) => c);

export function importStudioState(data: StudioExport, ts: number): ImportSummary {
	const summary: ImportSummary = { added: 0, restoredCopies: 0, skipped: 0, written: [], copies: {}, refused: [], refusedIds: [] };
	// A deck whose source this browser will not store is not restored: no index row (it would list
	// an empty deck), no history, and it is named rather than counted as added.
	const refuse = (entry: IndexEntry) => {
		summary.refused.push({ name: `deck ${entry.title.slice(0, 60)}`, why: "this browser's storage would not take it" });
		summary.refusedIds.push(entry.id);
	};
	const index = loadIndex();
	const have = new Map(index.map((e) => [e.id, e]));
	let n = 0;
	for (const entry of data.index) {
		// LINE ENDINGS: a backup is EXTERNAL INPUT — a `.json` that traveled through another
		// machine, possibly a Windows editor — so it crosses the same boundary an imported `.md`
		// does and normalizes here, at the ingest, rather than in `saveSource` (whose byte-faithful
		// contract for editor writes must stay untouched).
		const incomingSrc = normalizeSourceText(data.sources[entry.id]);
		const existing = have.get(entry.id);
		if (!existing) {
			// TRUST IS NOT RESTORABLE, for the reason `crashReports` is not (below): a backup can
			// be someone else's file, and "load this deck's web images" is a choice the reader
			// makes on this device. The deck arrives with its images blocked.
			const { webOrigins: _untrusted, ...incoming } = entry;
			if (incomingSrc != null && !saveSource(entry.id, incomingSrc)) {
				refuse(entry);
				continue;
			}
			index.push(incoming);
			if (data.checkpoints[entry.id]?.length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length) saveChat(entry.id, data.chats[entry.id]);
			summary.added++;
			summary.written.push(entry.id);
			continue;
		}
		const currentSrc = loadSource(entry.id);
		// COMPARE LIKE WITH LIKE, OR THIS FORKS THE DECK. `incomingSrc` is normalized above and
		// `currentSrc` is whatever is in localStorage — which for a deck stored before these
		// boundaries landed is CRLF, since no ingest re-crosses persisted source. A raw `===` is
		// therefore ASYMMETRIC, and it does not merely fail to fix the old fork: it MOVES it.
		// A first cut normalized only the incoming side, which fixed local-LF-vs-backup-CRLF and
		// newly BROKE local-CRLF-vs-backup-CRLF — identical content, restored as a duplicate
		// "(restored)" deck. Normalize both sides for the identity test; the STORED bytes are
		// still whatever each side already had, so nothing is rewritten under the user.
		if (incomingSrc == null || incomingSrc === normalizeSourceText(currentSrc)) {
			// Same deck — take the backup's history wherever ours is missing.
			if (data.checkpoints[entry.id]?.length && !loadCheckpoints(entry.id).length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length && !loadChat(entry.id).length) saveChat(entry.id, data.chats[entry.id]);
			summary.skipped++;
			continue;
		}
		if (currentSrc == null) {
			// The id exists (a built-in seeded into every fresh index) but carries no
			// local edits — there is nothing to protect, so the backup's source
			// restores IN PLACE. This is the whole-point case: a fresh browser after
			// storage loss, where every built-in id is present but untouched.
			if (!saveSource(entry.id, incomingSrc)) {
				refuse(entry);
				continue;
			}
			if (data.checkpoints[entry.id]?.length && !loadCheckpoints(entry.id).length) void replaceCheckpoints(entry.id, fromBackup(data.checkpoints[entry.id]));
			if (data.chats[entry.id]?.length && !loadChat(entry.id).length) saveChat(entry.id, data.chats[entry.id]);
			summary.added++;
			summary.written.push(entry.id);
			continue;
		}
		// Truly diverged (both sides carry edits) — restore beside, never over. The source is
		// stored as it arrived apart from the LF normalization at ingest above: restore fidelity
		// is the whole point of this path, and
		// the `(restored)` marker is a display tag on the index row instead (see
		// IndexEntry.restored). Writing the marker into the copy's heading — which this
		// briefly did — corrupted the very content the user asked us to restore: it
		// stripped inline markdown, truncated mid-word against a DISPLAY cap, could split
		// a surrogate pair, and on a deck whose cover is heading-less by design
		// (big-number) it rewrote a body slide's H2 instead of the cover.
		const newId = `deck-${ts.toString(36)}-r${(n++).toString(36)}`;
		if (!saveSource(newId, incomingSrc)) {
			refuse(entry);
			continue;
		}
		index.push({ id: newId, title: `${entry.title} (restored)`, builtin: false, restored: true });
		if (data.checkpoints[entry.id]?.length) void replaceCheckpoints(newId, fromBackup(data.checkpoints[entry.id]));
		if (data.chats[entry.id]?.length) saveChat(newId, data.chats[entry.id]);
		summary.restoredCopies++;
		summary.written.push(newId);
		summary.copies[entry.id] = newId;
	}
	saveIndex(index);
	// CONSENT IS NOT RESTORABLE. Every other field in `settings` is a preference
	// about how the Studio behaves, and restoring it is the point of a backup.
	// `crashReports` is not that: it is permission for a background process to
	// start writing a diary of this session — including whatever a third-party
	// library passes to `console.error` — to THIS device. A `.json` a person was
	// handed must not be able to switch that on for them, and this function
	// already treats a backup as attacker-adjacent input (see `asPosture` and the
	// line-ending normalization above). Dropping the key leaves the local answer
	// standing, because `saveSettings` merges over `loadSettings()`.
	const importedSettings: Partial<StudioSettings> = { ...data.settings };
	delete importedSettings.crashReports;
	// The model that looks at the person's photos is a consent too: it decides which provider receives them. Like the chat's model
	// (never in a backup), it is not restorable from a file; the local choice stands. The look dial is only a cost knob and does restore.
	delete importedSettings.imageModel;
	saveSettings(importedSettings);
	saveInstructions(data.instructions);
	saveOnDeviceInstructions(data.onDeviceInstructions ?? ''); // absent in a pre-split backup — restores empty, never throws
	return summary;
}

/** Epoch ms of the last backup download, or null if never. */
export function lastBackupAt(): number | null {
	const v = read<number>(LAST_BACKUP_LS);
	return typeof v === 'number' ? v : null;
}
export function markBackupTaken(ts: number): void {
	write(LAST_BACKUP_LS, ts);
}

/**
 * Should the once-in-a-while backup nudge show? Earned only: real unbacked-up
 * work exists (3+ decks carrying edits, no backup ever or older than 30 days)
 * and we haven't nudged in 14 days. Callers pass `now` (no Date.now here).
 */
export function shouldNudgeBackup(now: number): boolean {
	const edited = loadIndex().filter((e) => loadSource(e.id) != null).length;
	if (edited < 3) return false;
	const backedUp = lastBackupAt();
	if (backedUp != null && now - backedUp < 30 * 86_400_000) return false;
	const nudged = read<number>(BACKUP_NUDGE_LS);
	if (typeof nudged === 'number' && now - nudged < 14 * 86_400_000) return false;
	return true;
}
export function markBackupNudged(now: number): void {
	write(BACKUP_NUDGE_LS, now);
}

// Standing instructions — a free-text voice prefix the AI honors on every
// DECK-CONTENT call (kept beside language; both ride through Mastro's
// withStudioVoice). Empty by default, so an untouched field injects nothing.
// Stored as a RAW string (not JSON) — the format the Workspace drawer has always
// written, so existing values keep working.
//
// CLOUD field — unlimited. See loadOnDeviceInstructions below for the separate,
// capped ON-DEVICE field: cloud and on-device are fully separate namespaces (not
// one shared field), per engineering/decisions/2026-07-09-studio-cloud-ondevice-
// config-split.md — a small local model loses the thread past a short brief, so
// its instructions field is its own setting, not a truncation of this one.
export function loadInstructions(): string {
	try {
		return localStorage.getItem(INSTRUCTIONS_LS) ?? '';
	} catch {
		return '';
	}
}
export function saveInstructions(text: string): void {
	try {
		localStorage.setItem(INSTRUCTIONS_LS, text);
	} catch {
		/* storage full / unavailable — non-fatal */
	}
}

// ON-DEVICE standing instructions — the same idea as loadInstructions, but a
// wholly separate field + key, capped at ON_DEVICE_INSTRUCTIONS_MAX characters.
// The cap is enforced HERE (not just the textarea's `maxLength`) so a value
// written before the cap existed, or restored from an older backup, can't inject
// an oversized block into a small local model's system prompt.
export const ON_DEVICE_INSTRUCTIONS_MAX = 300;

// A plain `.slice(0, N)` counts UTF-16 CODE UNITS, not characters — it can split a
// surrogate pair (an emoji, any astral-plane character) exactly at the boundary,
// corrupting the last character into a lone surrogate. `Array.from` iterates by
// CODE POINT, so the cap always lands on a real character boundary. Exported so
// the live-typing truncation in the Workspace drawer matches what actually gets
// persisted (the textarea's native `maxLength` is itself UTF-16-unit-based and
// can already truncate mid-codepoint before this ever runs — a residual browser-
// level edge case this doesn't fully close, only what our own logic controls).
export function truncateCodePoints(s: string, n: number): string {
	return Array.from(s).slice(0, n).join('');
}

export function loadOnDeviceInstructions(): string {
	try {
		return truncateCodePoints(localStorage.getItem(ONDEVICE_INSTRUCTIONS_LS) ?? '', ON_DEVICE_INSTRUCTIONS_MAX);
	} catch {
		return '';
	}
}
export function saveOnDeviceInstructions(text: string): void {
	try {
		localStorage.setItem(ONDEVICE_INSTRUCTIONS_LS, truncateCodePoints(text, ON_DEVICE_INSTRUCTIONS_MAX));
	} catch {
		/* storage full / unavailable — non-fatal */
	}
}
