import { buildDeckIndex, deckPageCount } from '@/lib/deck-outline/deck-outline';
import { DECKS, deckSource } from './decks';
import { deckCaption, deckRatio } from './slide-size';

/**
 * Built-in deckId → the preview status strip's caption ("16 : 9 · 7 slides"), as the app shows it at
 * boot: the full deck (the lens the app boots with), counted as StudioShell's caption counts (`viewPageTotal`: pages,
 * hidden slides out), over the same slide index its focus hub builds. studio.astro feeds it to the pre-paint
 * shell (issue #2085); deck-captions.test.ts pins it to the app's own count.
 */
export function builtinDeckCaptions(): Record<string, string> {
	return Object.fromEntries(
		DECKS.map((d) => {
			const src = deckSource(d);
			const n = deckPageCount(buildDeckIndex(src));
			return [d.id, deckCaption(deckRatio(src), n)];
		}),
	);
}
