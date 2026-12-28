import packedBase from '../../../lib/engine/packed-base.js';

type Engine = { hasTheme(name: string): boolean } | undefined;

/** The palettes a deck without panes was drawn in from the pane base. Each keeps it until the page closes (`livePanes`). */
const standIns = new Set<string>();
/** More than every shipped palette. Past it the oldest entry goes: a saved theme is its text here, and each edit adds one. */
const STAND_INS_MAX = 24;

/**
 * Whether a live deck composes from the pane base (lib/engine/packed-base.js): when it may hold panes, and also when that is
 * the only packed base the engine holds. The pane base is the plain one plus rules that match nothing outside a pane, so a deck
 * with none looks the same, draws with no download, and still draws in a tab that went offline or outlived a deploy. A first
 * visit loads that one: the welcome deck holds a pane.
 *
 * It is also a third longer, and the page keeps the sheets of several palettes. So once a second palette is drawn from it, the
 * preview fetches the plain base (`standsIn`), and the palettes after that take the plain one. One already drawn from the pane
 * base stays on it: the plain base arriving never loads another sheet under someone's typing.
 */
export function livePanes(PG: Engine, mayHold: boolean, palette: string): boolean {
	if (mayHold) return true;
	if (PG === undefined || !PG.hasTheme(packedBase.PACKED_PANE_BASE)) return false;
	return !PG.hasTheme(packedBase.PACKED_BASE) || standIns.has(palette);
}

/** Record that a deck without panes is drawn in `palette` from the pane base. True when this is another palette after the
 *  first: time to fetch the plain base. A visit that stays in one palette never downloads it, and a failed download is not
 *  tried again before the next palette. */
export function standsIn(palette: string): boolean {
	if (standIns.has(palette)) return false;
	standIns.add(palette);
	if (standIns.size > STAND_INS_MAX) standIns.delete(standIns.values().next().value as string);
	return standIns.size > 1;
}

/** Test-only: forget the palettes drawn so far. */
export function __resetStandInsForTest(): void {
	standIns.clear();
}
