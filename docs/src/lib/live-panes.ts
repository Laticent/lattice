import packedBase from '../../../lib/engine/packed-base.js';

/**
 * Whether a live deck composes from the pane base (lib/engine/packed-base.js): when it may hold panes, and also when that is
 * the only packed base the engine holds. The pane base is the plain one plus rules that match nothing outside a pane, so a deck
 * with none looks the same, draws with no download, and still draws in a tab that went offline or outlived a deploy. A first
 * visit loads that one: the welcome deck holds a pane.
 */
export function livePanes(PG: { hasTheme(name: string): boolean } | undefined, mayHold: boolean): boolean {
	return mayHold || (PG !== undefined && !PG.hasTheme(packedBase.PACKED_BASE) && PG.hasTheme(packedBase.PACKED_PANE_BASE));
}
