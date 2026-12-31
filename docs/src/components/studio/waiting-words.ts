// WORDS TYPED FOR A SLIDE THAT IS GONE (#4711). A co-editor can delete a slide while someone is typing in its panel. The words
// used to be saved on the slide that took its place, or were lost. Now they wait here, in this browser, until their author puts
// them on a slide or discards them. They go back by themselves only on their own slide, when Undo brings it back (`goesBack`).

import type { NoteName } from './slide-notes';
import { WORDS_PREFIX } from './studio-store';

/** A field of the slide panel that holds typed words. */
export type WordsField = NoteName | 'comment';

export type WaitingWords = {
	/** Also the React key of the field they were typed in, so it keeps the caret when its slide goes. */
	id: string;
	field: WordsField;
	text: string;
	/** Their slide as it last was, to tell when it is back. */
	slide: string;
	/** The field's saved text when they were started. A slide that still has it gets the words in its place, not after it. */
	was?: string;
	/** Their slide was deleted. Otherwise the panel closed on words that were not saved. */
	gone?: boolean;
	/** When it was deleted, no other slide read like it. So one that does later is that slide again. */
	only?: boolean;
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

/** Whether no slide of `slides` reads exactly like `slide`. */
export const readsLikeNone = (slides: readonly string[], slide: string): boolean => slides.every((s) => s.trim() !== slide.trim());

/** The one slide of `slides` that reads exactly like the one `words` were typed for, or -1. */
export function slideBack(slides: readonly string[], words: WaitingWords): number {
	const mine = words.slide.trim();
	const same = slides.flatMap((s, i) => (s.trim() === mine ? [i] : []));
	return mine && same.length === 1 ? same[0] : -1;
}

/** A slide's words without its comments, so two looks of one layout read the same. */
const plain = (slide: string) => slide.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();

/**
 * Where `words` go back by themselves: on their own slide, which Undo brought back, with its field as they found it (`has` reads
 * it). Else -1, and they wait for a press. A slide nobody has written on yet reads like every new one (`starters`), so it can be
 * another one. A comment is only ever added by its button.
 */
export function goesBack(slides: readonly string[], words: WaitingWords, has: (slide: string, field: NoteName) => string, starters: readonly string[]): number {
	if (!words.gone || !words.only || words.field === 'comment' || !words.text.trim()) return -1;
	const at = slideBack(slides, words);
	if (at < 0 || has(slides[at], words.field) !== (words.was ?? '')) return -1;
	const mine = plain(words.slide);
	return starters.some((s) => plain(s) === mine) ? -1 : at;
}
