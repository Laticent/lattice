// The Studio shell's side of the deck shelf (vault slice 3), loaded after the first paint, so none of it is in the
// eager bundle. Two jobs:
//   · read the vault onto the shelf at the first idle moment, and hand the open deck its text when it waits for it: it was
//     too big for the pre-paint cache, or the cache had no room (studio-store `sourceToOpen`);
//   · take another tab's save of the open deck. Its text and ours are already merged in the vault (deck-doc
//     `localSave`). When the editor still shows what it was merged from, the result goes in as one undo step;
//     otherwise the shell saves now, so the merge folds in what was typed since and comes back once more.
// As built: engineering/decisions/2026-11-28-vault-slice-3-as-built.md.
import type { TextIntent } from './studio-filo';
import { acceptDeckText, deckReadable, onDeckMerged, textAwaited } from './studio-store';

export type ShelfShell = {
	/** The open deck's id. */
	deckId(): string;
	/** The latest text the editor holds. */
	source(): string;
	setSource(text: string, intent: TextIntent): void;
	cancelAutosave(): void;
	flush(): void;
	cleared(): boolean;
	/** The vault answered for a deck that waits for its text: show it, or say that it could not be read. */
	openAwaited(id: string): void;
};

export function startShelf(s: ShelfShell): () => void {
	let gone = false;
	const answer = (id = s.deckId()) => {
		if (!gone && !s.cleared()) s.openAwaited(id);
	};
	const start = () => {
		const id = s.deckId();
		void deckReadable(id)
			.catch((e) => console.warn('feybon: the deck shelf could not read the storage vault', e))
			.then(() => answer(id));
	};
	const ric = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
	if (typeof ric === 'function') ric(start, { timeout: 2000 });
	else setTimeout(start, 0);
	const stop = onDeckMerged(({ deckId, from, text }) => {
		if (deckId !== s.deckId() || s.cleared()) return;
		// The editor holds nothing of this deck yet, so there is nothing to merge or to save.
		if (textAwaited(deckId)) return answer();
		if (s.source() === text) acceptDeckText(deckId, text);
		else if (s.source() === from) {
			s.cancelAutosave();
			s.setSource(text, { label: 'Changes from another tab', origin: 'sync', on: from });
			// A live session can refuse it, as it does for someone who only views. Taken as shown all the same, the next save
			// would take the other tab's lines out of the deck.
			if (s.source() !== from) acceptDeckText(deckId, text);
		} else s.flush();
	});
	return () => {
		gone = true;
		stop();
	};
}
