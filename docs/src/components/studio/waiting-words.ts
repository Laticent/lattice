// WORDS TYPED FOR A SLIDE THAT IS GONE (#4711). A co-editor can delete a slide while someone is typing in its panel. The words
// used to be saved on the slide that took its place, or were lost. Now they wait here, in this browser, until their author puts
// them on a slide or discards them. Nothing puts them on a slide by itself, not even when their slide comes back: a new slide
// can read exactly like the deleted one.

import type { NoteName } from './slide-notes';
import { WORDS_PREFIX } from './studio-store';

/** A field of the slide panel that holds typed words, or `text`: words of the slide itself, typed in Source or Compose. */
export type WordsField = NoteName | 'comment' | 'text';

export type WaitingWords = {
	/** Also the React key of the field they were typed in, so it keeps the caret when its slide goes. */
	id: string;
	field: WordsField;
	text: string;
	/** Their slide as it last was, to tell when it is back. */
	slide: string;
	/** The field's saved text when they were started. A slide that still has it gets the words in its place, not after it. */
	was?: string;
	/** Their slide was deleted, or moved while they were typed. Otherwise the panel closed on words that were not saved. */
	gone?: boolean;
};

const isWaiting = (x: unknown): x is WaitingWords => {
	const w = x as Partial<WaitingWords> | null;
	return !!w && typeof w.id === 'string' && typeof w.field === 'string' && typeof w.text === 'string' && typeof w.slide === 'string';
};

// What the browser refused to store (it is full) stays in memory, so the words live as long as the tab.
const unsaved = new Map<string, WaitingWords[]>();

/** Whether this deck's waiting words live only as long as the tab: the browser's storage is full. */
export const onlyInThisTab = (deckId: string): boolean => unsaved.has(deckId);

export function waitingWords(deckId: string): WaitingWords[] {
	const held = unsaved.get(deckId);
	if (held) return held;
	try {
		const list = JSON.parse(localStorage.getItem(WORDS_PREFIX + deckId) || '[]');
		return Array.isArray(list) ? list.filter(isWaiting) : [];
	} catch {
		return [];
	}
}

/** Fired on `window` when this tab changed a deck's waiting words. Another tab hears the same as a `storage` event. */
const WORDS_EVENT = 'feybon-studio-words-changed';

function write(deckId: string, list: WaitingWords[]): void {
	unsaved.delete(deckId);
	try {
		if (list.length) localStorage.setItem(WORDS_PREFIX + deckId, JSON.stringify(list));
		else localStorage.removeItem(WORDS_PREFIX + deckId);
	} catch {
		unsaved.set(deckId, list);
	}
	window.dispatchEvent(new CustomEvent(WORDS_EVENT, { detail: deckId }));
}

/** Keep `words`, in the place they already had. */
export function keepWords(deckId: string, words: WaitingWords): void {
	const list = waitingWords(deckId);
	write(deckId, list.some((w) => w.id === words.id) ? list.map((w) => (w.id === words.id ? words : w)) : [...list, words]);
}

export function dropWords(deckId: string, id: string): void {
	write(deckId, waitingWords(deckId).filter((w) => w.id !== id));
}

export function onWaitingWords(deckId: string, changed: () => void): () => void {
	const mine = (e: Event) => {
		if (e instanceof StorageEvent ? e.key === null || e.key === WORDS_PREFIX + deckId : (e as CustomEvent).detail === deckId) changed();
	};
	window.addEventListener(WORDS_EVENT, mine);
	window.addEventListener('storage', mine);
	return () => {
		window.removeEventListener(WORDS_EVENT, mine);
		window.removeEventListener('storage', mine);
	};
}

/** The one slide of `slides` that reads exactly like the one `words` were typed for, or -1. */
export function slideBack(slides: readonly string[], words: WaitingWords): number {
	const mine = words.slide.trim();
	const same = slides.flatMap((s, i) => (s.trim() === mine ? [i] : []));
	return mine && same.length === 1 ? same[0] : -1;
}
