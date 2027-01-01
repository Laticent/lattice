import * as React from 'react';
import { notify } from '@/lib/notify';
import { DeckWait } from './chrome-parts';
import { acceptDeckText, deckLoaded, decksReady, saveSource, textAwaited } from './studio-store';

// A deck whose text is still in the vault (`sourceToOpen`) shows as opening, and nothing reads, edits or saves it until the
// text is here (#4725). The Studio's one place for what that means: what shows, what refuses, and what runs once it is over.

/** Run `run` once the vault has been read, whether or not it could be. */
export const onceRead = (run: () => void): void => void decksReady().catch(() => {}).then(run);

/** Settles once deck `id` can be opened, and rejects when the vault could not give it. */
export async function deckReadable(id: string): Promise<void> {
	await decksReady();
	if (!deckLoaded(id)) throw new Error('the vault could not give this deck');
}

/** Save a live session's `text` as this browser's copy, deck `id`. Refused while the vault has not been read: `later` saves
 *  it once it has. `on`: the session's text this deck had last, so what was typed in the deck since stays in it. */
export function saveSharedCopy(id: string, text: string, later: () => void, on?: string): void {
	if (!saveSource(id, text, { on }) && !deckLoaded(id)) void deckReadable(id).then(later, () => {});
	acceptDeckText(id, text); // the editor shows it: its next save stands on this one, and does not put it in again (#4884)
}

type Steps = { undo: boolean; redo: boolean };
/** No Undo and no Redo to offer: a deck that waits has no history yet. */
export const noSteps = (c: Steps): Steps => (c.undo || c.redo ? { undo: false, redo: false } : c);

export function useDeckWait(deckId: string, deckIdRef: { readonly current: string }) {
	const waiting = textAwaited(deckId);
	/** The deck the vault could not give. */
	const [unread, setUnread] = React.useState<string | null>(null);
	/** The deck this page booted on. */
	const bootDeck = React.useRef(deckId).current;
	const failed = waiting && unread === deckId;
	/** Every action that reads or changes the open deck asks this first, and stops, so none of them shares, versions or
	 *  renames a deck that is not there. */
	const stillOpening = React.useCallback(() => {
		if (!textAwaited(deckIdRef.current)) return false;
		notify('This deck has not opened yet.');
		return true;
	}, [deckIdRef]);
	/** `run`, for a deck that has opened. */
	const whenOpen = React.useCallback(
		<A extends unknown[]>(run: (...args: A) => void) =>
			(...args: A) => {
				if (!stillOpening()) run(...args);
			},
		[stillOpening],
	);
	return {
		waiting,
		bootDeck,
		setUnread,
		stillOpening,
		whenOpen,
		/** `yes`, for a deck that is here: while it waits it is not blank, and offers nothing to edit. */
		here: (yes: boolean) => !waiting && yes,
		/** `node`, or `instead` while the deck waits: a count or a caption of nothing says nothing. */
		opened: (node: React.ReactNode, instead: React.ReactNode = null) => (waiting ? instead : node),
		/** What the slide counter says while there is no slide to count. */
		state: failed ? 'Not open' : 'Opening…',
		/** What stands where the editor will be. */
		editorStandIn: (skeleton: React.ReactNode) =>
			failed ? <p className="p-5 text-[13px] text-muted-foreground">Nothing to edit: this deck's text could not be read.</p> : skeleton,
		cover: waiting ? <DeckWait failed={failed} /> : null,
	};
}

/** Run `run` once, for the deck this page booted on, as soon as its text is here. */
export function useBootText(deckId: string, wait: { waiting: boolean; bootDeck: string }, run: () => void): void {
	const done = React.useRef(false);
	const late = React.useRef(wait.waiting).current;
	const settle = () => {
		if (wait.waiting || done.current) return;
		done.current = true;
		if (deckId === wait.bootDeck) run();
	};
	// A late text mounts the editor in this same commit, and the editor reads the slide and the keyboard request as it builds:
	// `run` restores that slide, so it goes first.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when the wait ends.
	React.useLayoutEffect(() => {
		if (late) settle();
	}, [wait.waiting]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, at mount, when there was no wait.
	React.useEffect(settle, [wait.waiting]);
}
