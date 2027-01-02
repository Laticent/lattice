import type { Theme } from '@/lib/vetrina/index.js';

/** How every tour and lesson looks, and where its bar may not stand. The cursor and its marks follow the app's accent,
 *  falling back to the house blue. `bar` at every width: the phone's former `scrim` painted 34% of the screen and covered
 *  the control the lesson was pointing at (2026-10-06, decision record §Caption). The bar stands beyond the Studio's rows
 *  of controls, its floating New slide button and a toast that is up, so it never half covers one. */
export const TOUR_LOOK: Theme = {
	accent: 'var(--accent, #2b6ef2)',
	caption: 'bar',
	keepClear: () => document.querySelectorAll('[data-tour-clear], [data-slot="preview-bar"], [data-slot="edit-bar"], [data-new-slide="fab"], [data-sonner-toast]'),
};
