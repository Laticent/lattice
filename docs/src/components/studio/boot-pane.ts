// THE PANE A PHONE OPENS A DECK ON (owner, 2026-12-07): an empty deck opens in Compose, a deck with slides in Preview.
// Decided before the first paint, from the deck text the tab already has in storage, so the phone never shows one pane
// and then flips to the other. Two places decide it and they must agree: the app (`StudioShell`'s first render) and the
// pre-paint seed in `studio.astro`, an inline script that cannot import. The seed gets `BLANK_DECK_RE` through
// `define:vars`; `boot-pane.test.ts` holds that pattern to `isBlankDeck`, the Studio's one rule for an empty deck.
// engineering/decisions/2026-12-07-studio-first-pane.md.

import { isBlankDeck } from '@/lib/deck-empty';

export type PhonePane = 'edit' | 'preview';

/**
 * The phone pane for a deck's text: Compose ('edit') when the deck is empty, Preview when it has a slide. `null` is text
 * the tab has not read yet (a vault deck with no boot cache): Preview, and the shell moves an empty one to Compose once
 * its text arrives.
 */
export function bootPhonePane(text: string | null | undefined): PhonePane {
	return text != null && isBlankDeck(text) ? 'edit' : 'preview';
}

/**
 * `isBlankDeck` as one regular expression, for the inline seed: an optional BOM, an optional front-matter block (the
 * engine's fence: a `---` line, anything that is not a line starting `---`, then that line), and nothing but whitespace
 * after it. A source string, because `define:vars` serializes values as JSON.
 */
export const BLANK_DECK_RE = '^\\uFEFF?(?:---\\r?\\n(?:(?!\\r?\\n---)[\\s\\S])*\\r?\\n---)?\\s*$';

/**
 * Where the empty deck's start grid sat last, as `{ w, top, y }`: the editor pane's width, the grid's top within the pane
 * (the app's) and in the window (the seed's, which has no pane to measure from, only the app's own number). The
 * grid sits under Compose's empty line, which exists only once Compose has built its view, a beat after the first paint.
 * Until then the shell places the grid where it sat at the same width, and the pre-paint seed draws it there too, so the
 * grid neither jumps when the line arrives nor sits over it. Any other width starts from `START_TOP_FALLBACK`.
 */
export const START_TOP_KEY = 'lattice-studio-start-top';

/**
 * Where the grid starts within the editor pane when this device has never placed one (a first visit): measured on the
 * built Studio, 2026-12-07. A phone's is the same at every width (320, 390 and 430 px, WebKit and Chromium), because
 * the line above it sits under fixed bars; a wider pane's edit bar wraps at some widths, so tablet and desktop are a
 * best first guess that Compose's line then corrects. Without it a first visit drew no grid until Compose had loaded:
 * 6.6 s on the deployed preview, the home page's "Start a deck" for every newcomer.
 */
export const START_TOP_FALLBACK = { mobile: 128, tablet: 164, desktop: 133 } as const;

export function readStartTop(width: number): number | null {
	try {
		const v = JSON.parse(localStorage.getItem(START_TOP_KEY) || 'null') as { w?: unknown; top?: unknown } | null;
		return v && v.w === Math.round(width) && typeof v.top === 'number' && Number.isFinite(v.top) && v.top >= 0 ? v.top : null;
	} catch {
		return null;
	}
}

export function writeStartTop(width: number, top: number, y: number): void {
	try {
		localStorage.setItem(START_TOP_KEY, JSON.stringify({ w: Math.round(width), top, y: Math.round(y * 100) / 100 }));
	} catch {
		// Storage refused: the next load waits for the line, as it does at a new width.
	}
}

/**
 * THE PANE A RELOAD RETURNS TO (owner, 2026-12-07, answer "B"): reloading the same deck on the same device returns to the
 * phone pane the author left; opening or switching to a deck applies the rule (`bootPhonePane`) afresh. One record,
 * `{ deck, pane }`, for the deck on screen; the pre-paint seed in `studio.astro` reads the same key.
 */
export const PHONE_PANE_KEY = 'lattice-studio-phone-pane';

/** The pane the author left `deckId` on, if this device remembers one for it. */
export function readPhonePane(deckId: string): PhonePane | null {
	try {
		const v = JSON.parse(localStorage.getItem(PHONE_PANE_KEY) || 'null') as { deck?: unknown; pane?: unknown } | null;
		return v && v.deck === deckId && (v.pane === 'edit' || v.pane === 'preview') ? v.pane : null;
	} catch {
		return null;
	}
}

export function writePhonePane(deckId: string, pane: PhonePane): void {
	try {
		localStorage.setItem(PHONE_PANE_KEY, JSON.stringify({ deck: deckId, pane }));
	} catch {
		// Storage refused: the next load follows the rule.
	}
}
