import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { type NoteName, setSlideNote } from './slide-notes';
import type { WaitingWords } from './waiting-words';

/** Whether the words that a page kept aside as it closed are on their own slide after all: the slide they were typed on, with
 *  them in it, and no twin of it without. Other slides can have the same words. A guest's are never judged: until the session
 *  is back, this browser's copy of the deck can have words that the others never got. */
export function wordsArrived(w: WaitingWords, slides: readonly string[]): boolean {
	if (w.field === 'comment' || w.gone || w.guest) return false;
	const name: NoteName = w.field;
	const rest = (slide: string) => setSlideNote(slide, name, '').trim();
	const own = rest(w.slide);
	const same = slides.filter((s) => rest(s) === own);
	return same.length > 0 && same.every((s) => slideNote(s, name) === w.text.trim());
}
