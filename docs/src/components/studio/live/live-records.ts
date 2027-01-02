// What a member takes from the host's Library (themes, finishes, layout names), checked before it is held. It comes from
// another browser, so each part is bounded, named in the shape the Library allows, and a theme passes the import gate.

import { cleanName } from '@/lib/tavola';
import { coerceRecipe } from '../finish-generate';
import { RESERVED_FINISH_NAMES } from '../finish-library';
import { refuseImportedTheme } from '../import-gate';
import { RESERVED_PALETTE_NAMES } from '../library/reserved-names';
import type { LiveFinish, LiveTheme } from './live-store';

/** Bounds on what a member takes, so one message stays far under Tavola's limit and nothing grows unbounded. */
export const MAX_THEMES = 8;
export const MAX_THEME_CSS = 128 * 1024;
export const MAX_FINISHES = 16;
export const MAX_LAYOUTS = 50;
export const THEME_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const FINISH_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LAYOUT_NAME = /^[a-z][a-z0-9-]{0,63}$/;

const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The themes that may be shown once `whyRefused` has passed them. */
export function themesIn(v: unknown): LiveTheme[] {
	return listOf(v)
		.slice(0, MAX_THEMES)
		.map((t) => t as Partial<LiveTheme> | null)
		.filter((t): t is LiveTheme => !!t && typeof t.name === 'string' && THEME_NAME.test(t.name) && !RESERVED_PALETTE_NAMES.has(t.name) && typeof t.css === 'string' && t.css.length <= MAX_THEME_CSS);
}

/** Why a theme can't be shown here, or undefined. The same gate as a theme in a file from someone else: an off-device fetch is refused. */
export async function whyRefused({ name, css }: LiveTheme): Promise<string | undefined> {
	return (await refuseImportedTheme(css, name).catch(() => ({ why: 'it could not be checked' })))?.why;
}

/** A finish travels as its recipe; coercing it keeps every value in the generator's vocabulary. A shipped finish's name is
 *  refused, as a saved one could never take it. */
export function finishesIn(v: unknown): LiveFinish[] {
	return listOf(v)
		.slice(0, MAX_FINISHES)
		.map((f) => f as LiveFinish | null)
		.filter((f): f is LiveFinish => !!f && typeof f.name === 'string' && FINISH_NAME.test(f.name) && !RESERVED_FINISH_NAMES.has(f.name))
		.map((f) => ({ name: f.name, label: typeof f.label === 'string' ? cleanName(f.label).slice(0, 60) || f.name : f.name, recipe: coerceRecipe(f.recipe) }));
}

export const layoutsIn = (v: unknown): string[] => listOf(v).filter((c): c is string => typeof c === 'string' && LAYOUT_NAME.test(c)).slice(0, MAX_LAYOUTS);
