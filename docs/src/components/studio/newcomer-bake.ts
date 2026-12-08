// The app half of the STUDIO NEWCOMER BAKE. studio.astro's head seed fetches the build-time first
// write (scripts/bake-studio-newcomer.mjs) for a first-time visitor and leaves the pending fetch on
// `window.__studioBake`. StudioShell takes it ONCE, at mount, and hands it to the editing preview,
// whose renderer writes it before the engine has loaded (single-slide-render.ts `adoptBake`). The light
// bake carries no sheet: it names the build-composed preview sheet, and the take puts the text back.
// Decision: engineering/decisions/2026-11-08-studio-newcomer-bake.md.

import { preparePreviewCss } from '@/lib/preview-sheet';
import type { NewcomerBake } from '@/playground/single-slide-render';

declare global {
	interface Window {
		__studioBake?: Promise<NewcomerBake | null>;
	}
}

let taken: Promise<NewcomerBake | null> | null | undefined;

/**
 * The head's pending bake fetch, or `null` when this visit fetched none. Read from the global once
 * per page and remembered, so React calling a state initializer twice (StrictMode) hands both calls
 * the same promise. A later mount that gets it again is harmless: `adoptBake` writes only into a host
 * with no frame yet, and only when the bake still matches the render about to happen.
 */
export function takeNewcomerBake(): Promise<NewcomerBake | null> | null {
	if (taken !== undefined) return taken;
	if (typeof window === 'undefined') return null;
	const seeded = window.__studioBake;
	window.__studioBake = undefined;
	taken = seeded ? seeded.then(withSheet) : null;
	return taken;
}

/**
 * The bake with its sheet: a bake that names the build-composed preview sheet (`sheet`, the light one) gets that
 * text back, from the fetch the head seed started beside it (preview-sheet.ts). `null`, so nothing is adopted and the
 * first render writes as before, when the sheet will not load.
 */
async function withSheet(bake: NewcomerBake | null): Promise<NewcomerBake | null> {
	if (!bake?.sheet) return bake;
	const sheet = await preparePreviewCss(bake.sheet.themeBase);
	if (!sheet) return null;
	const { sheet: _named, ...rest } = bake;
	return { ...rest, write: { ...bake.write, css: sheet.css } };
}
