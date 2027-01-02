import { cleanName } from '@/lib/tavola';
import { coerceRecipe } from '../finish-generate';
import { RESERVED_FINISH_NAMES } from '../finish-library';
import { refuseImportedTheme } from '../import-gate';
import { RESERVED_PALETTE_NAMES } from '../library/reserved-names';
import type { LiveFinish, LiveTheme } from './live-store';

// WHAT A HOST'S RECORDS MAY BRING IN. A member takes the palettes and finishes of the host's Library through these checks, and
// nothing else of them (live-controller.ts `takeRecords`).

export const MAX_THEME_CSS = 128 * 1024;
export const MAX_FINISHES = 16;
export const THEME_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const FINISH_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A palette in the shape of one, small enough, and not under a name of ours. Its CSS is still to be checked. */
export const isTheme = (t: LiveTheme | null | undefined): t is LiveTheme =>
	!!t && typeof t.name === 'string' && THEME_NAME.test(t.name) && !RESERVED_PALETTE_NAMES.has(t.name) && typeof t.css === 'string' && t.css.length <= MAX_THEME_CSS;

/** Why a palette's CSS is refused, or null: the same gate as a theme in a file from someone else, so an off-device fetch is refused. */
export const themeRefused = (t: LiveTheme) => refuseImportedTheme(t.css, t.name).catch(() => ({ name: t.name, why: 'it could not be checked' }));

/** A finish travels as its recipe; coercing it keeps every value in the generator's vocabulary. A shipped finish's name is refused,
 *  as a saved one could never take it. */
export const takeFinishes = (v: unknown): LiveFinish[] =>
	(Array.isArray(v) ? (v as LiveFinish[]) : [])
		.slice(0, MAX_FINISHES)
		.filter((f) => f && typeof f.name === 'string' && FINISH_NAME.test(f.name) && !RESERVED_FINISH_NAMES.has(f.name))
		.map((f) => ({ name: f.name, label: typeof f.label === 'string' ? cleanName(f.label).slice(0, 60) || f.name : f.name, recipe: coerceRecipe(f.recipe) }));
