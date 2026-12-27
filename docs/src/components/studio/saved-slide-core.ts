// THE SAVED SLIDE'S SMALL HALF (saved-slide.ts says what the feature is): the names, the fingerprint, and the calls the
// Studio makes at startup or from the store. Kept apart so the startup bundle carries only these; the copying,
// trimming and sanitizing in saved-slide.ts load on demand, after the first slide is on screen.

export const SAVED_SLIDE_KEY = 'feybon-studio-saved-slide';

/** The largest record kept, in characters. A copy is a disposable cache sharing localStorage with deck sources, so a
 *  slide whose copy would be larger (big inline drawings) is simply not saved. */
export const SAVED_SLIDE_MAX = 300_000;

/** How long the preview must be still before the Studio saves it: typing repaints constantly, and a save trims the
 *  whole preview sheet. Leaving sooner keeps the previous copy, which then matches no slide and is not painted. */
export const SAVED_SLIDE_QUIET_MS = 1500;

/** The longest the shell holds a painted copy after the live slide starts fading in (StudioShell dismissSsrShell):
 *  the live frame's own fade is 0.2 s, so this only ever bounds a frame that never finishes it. */
export const SAVED_SLIDE_HOLD_MS = 1000;

/** What is stored. `sig` is `deckSignature` of the deck the copy shows (its text and the site mode). */
export type SavedSlide = { v: 1; deckId: string; slideIndex: number; sig: string; w: number; h: number; bg: string; html: string };

/** A short, stable fingerprint of a string (FNV-1a, 32-bit). Collisions only cost a stale copy one frame early. */
export function fingerprint(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(36);
}

/** The deck fingerprint the copy is tied to: the deck's text and the site's light or dark mode, both known on the
 *  Studio's first render. Not the preview's palette: a saved (Foundry) palette resolves only after the Studio's
 *  themes load, so a fingerprint over it read differently in the first commit and dropped a good copy. A palette
 *  changed in another tab shows its old colors until the live slide. */
export function deckSignature(source: string, mode = ''): string {
	return fingerprint(`${mode}\u0000${source}`);
}

/** Remove the saved slide: always, or only when it was saved from deck `deckId`. Deleting a deck and "Delete
 *  Everything" call this, because the copy is the deck's content (studio-store.ts dropSource, clearAllDecks). */
export function forgetSavedSlide(deckId?: string, storage?: Storage): void {
	try {
		const s = storage ?? localStorage;
		if (deckId !== undefined && (JSON.parse(s.getItem(SAVED_SLIDE_KEY) || 'null') as SavedSlide | null)?.deckId !== deckId) return;
		s.removeItem(SAVED_SLIDE_KEY);
	} catch {}
}

/** The painted copy, if the shell painted one. */
export function paintedSavedSlide(): HTMLIFrameElement | null {
	return document.querySelector<HTMLIFrameElement>('#ssr-slidebox iframe.ssr-saved-slide');
}

/** Fade the painted copy out if it shows another version of the deck, or a slide the author has left (`slideIndex`, when the app
 *  knows which slide it is on). Returns whether it did. */
export function dropStaleSavedSlide(sig: string, slideIndex?: number): boolean {
	const copy = paintedSavedSlide();
	if (!copy || (copy.dataset.sig === sig && (slideIndex === undefined || copy.dataset.slide === String(slideIndex)))) return false;
	copy.dataset.dropped = ''; // a copy still waiting for its fonts must not show after this
	copy.style.opacity = '0';
	// Without the copy the shell is the plain placeholder again: back to its own layer (studio.astro), under the app.
	document.documentElement.removeAttribute('data-ssr-saved-slide');
	setTimeout(() => copy.remove(), 220);
	return true;
}
