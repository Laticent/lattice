/**
 * The open deck's local save: the guarded write, the 400 ms autosave, the flush every "leaving this deck" path calls,
 * and the page-exit and pre-reload flushes. Moved out of StudioShell.tsx unchanged (#4278), so a save-path change
 * reads and tests here without the shell. The shell calls it where the autosave block stood, so the effects run in
 * the order they always did. Storage formats, sync and conflict policy stay in studio-store and the vault.
 */
import * as React from 'react';
import type { DeckIndex } from '@/lib/deck-outline';
import type { CarriedColumn } from '@/lib/deck-outline/caret-line';
import type { FocusHub } from '@/lib/fuoco/hub';
import { hashString } from '@/playground/deck-preview-attrs.js';
import { frontMatterBlock } from '../../lib/front-matter';
import { deckPages, deckVaultSettled, FLUSH_EVENT, loadTabDeck, resolveTitle, saveActiveDeck, saveSource, saveSourceSum, syncDerivedTitle } from './studio-store';

type Ref<T> = { readonly current: T };

export interface LocalSaveInputs {
	/** The editor's latest text, ahead of `source` while a typing transition is pending. */
	sourceRef: Ref<string>;
	/** The deck the shell has committed, read at write time. */
	deckIdRef: Ref<string>;
	/** A tour's practice deck: never saved, the shared text is written instead. */
	practiceRef: Ref<{ real: string } | null>;
	/** A live session is on. Stable, and read at write time: the shell declares its ref further down. */
	liveShared: () => unknown;
	caretColumnNowRef: Ref<() => CarriedColumn>;
	hub: FocusHub;
	/** The stores were cleared or are being replaced: nothing is written back. */
	writesStopped: () => boolean;
	/** Which deck `sourceRef` holds the text of. The shell's switch paths move it with `sourceRef`. */
	sourceOwnerRef: Ref<string>;
	/** The open deck still waits for its text: the text it was loaded with is the one that ends the wait, never the '' before. */
	awaitingText?: boolean;
}

export function useLocalSave(deckId: string, source: string, { sourceRef, deckIdRef, practiceRef, liveShared, caretColumnNowRef, hub, writesStopped, sourceOwnerRef, awaitingText }: LocalSaveInputs) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: the refs and `liveShared` are the shell's, stable, and read at call time.
	const saveSourceGuarded = React.useCallback((id: string, src: string) => {
		if (writesStopped()) return;
		// A practice deck is never saved: the deck keeps the shared text.
		if (practiceRef.current) src = practiceRef.current.real;
		// A refused write (a full quota) leaves the stored source, its sidecar and its title mirror
		// as they were, still in step with each other; the author hears about it below.
		// The open deck's save merges against the text its editor derives from (vault slice 3, `saveSource` fromShell).
		const open = id === deckIdRef.current;
		// The page count for the deck list, only for the very text the hub outlines: a newer text (a pending keystroke)
		// stores none, and the switcher counts that deck once when it opens (studio-store `deckMetaFor`).
		const ix = open ? (hub.outline() as DeckIndex | null) : null;
		const exact = ix?.source === src ? ix : null;
		if (!saveSource(id, src, { fromShell: open, pages: exact ? deckPages(exact, frontMatterBlock(src)) : undefined })) return;
		// The deck's layouts, classes and panes, beside its count and on the same terms: noted here, written once per burst
		// by the lazy store (deck-facts-store.ts), never on first paint.
		if (exact) import('./deck-facts-store').then((m) => m.factsSaved(id, exact)).catch(() => {});
		// Filo's reload sidecar, in the same synchronous write: the Studio wrote this text through the
		// open deck's history. Not for another deck (a retired-plugin rewrite, `onRetire`), and not
		// during a live session: the history did not record those, so they read as outside changes.
		saveSourceSum(id, liveShared() || id !== deckIdRef.current ? null : hashString(src));
		// Refresh the pre-paint shell's mirror. Deliberately derived from `src` HERE
		// rather than passed in: this is the deck's real title as the deck states it —
		// its `title:` override, else its heading — never its creation label (which stays
		// put; see IndexEntry). Mirroring the RESOLVED title is what keeps the pre-paint
		// shell from flashing a cover heading the override was set to replace.
		syncDerivedTitle(id, resolveTitle(src)?.text ?? null);
	}, [writesStopped]);

	// Persist the active deck's source (debounced) so edits survive a switch AND a reload.
	//
	// WHAT DID THIS DECK LOOK LIKE WHEN IT LOADED? The id AND the text, because the question the
	// flush has to answer — "did the user change anything?" — is about VALUES, and any answer
	// phrased in terms of how many times an effect has run is wrong on a build that runs effects
	// twice.
	//
	// That is not hypothetical, it is where this landed twice. First attempt: a `firstSave`
	// boolean plus a second effect keyed on `deckId`; React runs effects in declaration order,
	// so on mount the debounce consumed the flag and the reset effect put it straight back,
	// swallowing the first edit of the session. Second attempt: this ref holding only the id,
	// on the theory that "the first run for any deck is its LOAD and every later run is an
	// edit". STRICTMODE FALSIFIES THAT — `StudioIsland.tsx` wraps the shell in `<StrictMode>`
	// deliberately, and its mount → cleanup → mount replays this body with IDENTICAL deps, so
	// run 2 took the edit branch and wrote a deck nobody had touched. Production React makes
	// StrictMode inert, so the shipped site was fine and `npm run dev` was not — a split no
	// guard here could see, since the unit tests render without a StrictMode wrapper and every
	// e2e runs the production bundle.
	//
	// Comparing the TEXT is immune to both: a replayed run carries the same `source` it just
	// saw, so it is not an edit, however many times it runs.
	const loadedFor = React.useRef<{ id: string; src: string } | null>(null);
	// Has THIS deck's source actually changed since it was loaded?
	//
	// WITHOUT IT THE FLUSH WRITES A DECK NOBODY EDITED — measured: open the Studio at Read,
	// touch nothing, leave, and `feybon-studio-src-welcome` exists. That is not harmless.
	// `studio-store.ts`'s `loadSource(id) ?? canonicalSource(deck)` then PINS a built-in deck
	// to the copy shipped on the day you first visited, so a later release's improved sample
	// never reaches you; and `shouldNudgeBackup` counts "decks carrying edits" as
	// `loadSource(id) != null`, so merely browsing would arm the backup nudge its own docblock
	// reserves for "real unbacked-up work".
	//
	// STICKY once set, deliberately: undoing back to the loaded text still leaves a deck the
	// user edited, and writing a row identical to the canonical source is a far cheaper mistake
	// than dropping a real one.
	const dirty = React.useRef(false);
	// The pending debounced save, so a departure flush can cancel it (below).
	const autosaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(() => {
		if (awaitingText) {
			loadedFor.current = null;
			dirty.current = false;
			return;
		}
		if (loadedFor.current?.id !== deckId) {
			loadedFor.current = { id: deckId, src: source };
			dirty.current = false;
			return;
		}
		if (!dirty.current && source === loadedFor.current.src) return; // a StrictMode replay, not an edit
		dirty.current = true;
		const id = setTimeout(() => { autosaveTimer.current = null; saveSourceGuarded(deckId, source); }, 400);
		autosaveTimer.current = id;
		return () => { clearTimeout(id); if (autosaveTimer.current === id) autosaveTimer.current = null; };
	}, [source, deckId, saveSourceGuarded, awaitingText]);
	/**
	 * Write the active deck through NOW, skipping the debounce — but only if it was edited.
	 *
	 * Every "I am leaving this deck" path funnels through here: the shell's switch-away callers
	 * (switch, new, the demo's first deck, import, a delete) and the departure listeners below.
	 * One helper because the `dirty` rule has to hold at all of them or it holds at none —
	 * gating the departure flush while `loadDeck` still wrote unconditionally would have left
	 * the incoherent state where browsing writes nothing but browsing-then-switching does.
	 *
	 * Skipping a clean deck is not a shortcut, it is the correct write: `source` was loaded as
	 * `loadSource(id) ?? deckSource(d)`, so re-writing it changes no CONTENT — it only creates
	 * a row whose mere existence means "this deck is edited" to `loadSource`'s fallback and to
	 * `shouldNudgeBackup`.
	 */
	// biome-ignore lint/correctness/useExhaustiveDependencies: the refs and `liveShared` are the shell's, stable, and read at call time.
	const flushActiveDeck = React.useCallback(() => {
		// `sourceRef` moves to the next deck's text the moment a switch writes it, while `deckId` here is the
		// last COMMITTED deck. A switch that lands outside an event (an import after an await, a live session's
		// callback) commits a task later, and a flush in that gap would write the new deck's text under the old
		// id. Every switch path flushed the old deck before it wrote the new text, so there is nothing to save.
		if (sourceOwnerRef.current !== deckId) return;
		// The caret's line, as it is now: a reload puts the caret back on it (the slide effect saves only on a slide change).
		{
			const active = loadTabDeck();
			const line = hub.get().line;
			if (active && active.deckId === deckId && line && !writesStopped()) saveActiveDeck(active.deckId, active.slideIndex, line, caretColumnNowRef.current());
		}
		// The LATEST text: the last keystrokes may not have reached `source` (or the autosave effect) yet.
		const latest = sourceRef.current;
		if (dirty.current || (loadedFor.current?.id === deckId && latest !== loadedFor.current.src)) {
			// A save armed from an earlier render carries the text that render saw. Typing is a transition, so that can
			// trail `latest`, and a page that lives on (a hidden tab, a back-forward cache restore) would let it land
			// after this write and put the older text back. The next commit re-arms the timer with the newest text.
			if (autosaveTimer.current !== null) { clearTimeout(autosaveTimer.current); autosaveTimer.current = null; }
			saveSourceGuarded(deckId, latest);
		}
	}, [deckId, saveSourceGuarded, hub, writesStopped]);
	// The backup path (workspace-backup.packWorkspace → requestSourceFlush) asks
	// for an immediate write-through, so a download can't race the 400ms timer
	// above — without this, a JUST-edited built-in deck could drop out of the
	// backup entirely (no stored source yet at pack time).
	//
	// `pagehide` and a hide `visibilitychange` are on the SAME flush, and they are here
	// because of the brand mark: it is an `<a href>` to the site home now, so the Studio
	// has an in-app control that LEAVES THE PAGE, one tap from the editor. The 400ms
	// debounce above means the last keystrokes before that tap were still in a pending
	// timer, and an unmount does not run it — it clears it. The exposure predates the
	// link (the browser's own back button, a bookmark, a closed tab all did this), but
	// the link is what makes it a routine path rather than an edge, so it is fixed here
	// rather than logged (HARD RULE #18: a latent fragility your change tips into
	// failure is yours). Same two events, in the same order, as the preview-rect
	// snapshot above: `pagehide` for a real navigation, `visibilitychange` for the
	// mobile tab-switch that may never fire `pagehide` at all.
	React.useEffect(() => {
		const onVisibility = () => { if (document.visibilityState === 'hidden') flushActiveDeck(); };
		window.addEventListener(FLUSH_EVENT, flushActiveDeck);
		window.addEventListener('pagehide', flushActiveDeck);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			window.removeEventListener(FLUSH_EVENT, flushActiveDeck);
			window.removeEventListener('pagehide', flushActiveDeck);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [flushActiveDeck]);
	// The Studio going down (a part of it did not load) clears the pending save above, and the last words typed with it.
	// A layout effect: its cleanup runs before PartMissing.tsx asks whether everything is saved.
	const flushLatest = React.useRef(flushActiveDeck);
	// Set on commit: a render that fails must not hand this the deck it was about to show.
	React.useLayoutEffect(() => {
		flushLatest.current = flushActiveDeck;
	}, [flushActiveDeck]);
	React.useLayoutEffect(() => () => flushLatest.current(), []);
	// Before the preview swaps this tab onto a newer deploy (DeckPreview `beforeReload`): save the deck now and wait
	// until the vault holds it. `pagehide` alone starts that write, and a navigation can cut an async write short.
	const flushForReload = React.useCallback(async () => {
		flushActiveDeck();
		await deckVaultSettled();
	}, [flushActiveDeck]);

	// The shelf cancels a pending autosave before it takes another tab's save as an undo step (deck-shelf-shell.ts).
	const cancelAutosave = React.useCallback(() => {
		if (autosaveTimer.current !== null) clearTimeout(autosaveTimer.current);
		autosaveTimer.current = null;
	}, []);
	return { saveSourceGuarded, flushActiveDeck, flushForReload, cancelAutosave };
}
