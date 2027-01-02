import * as React from 'react';
import type { TourMeta } from '.';

/** While a list of tours is on screen, fetch their clip lists (26 KB for all six), so the tour the visitor presses
 *  speaks its first line at once. Both "Show me" menus use it. */
export function useWarmTours(shown: boolean, tours: readonly TourMeta[]): void {
	// A string, so a list built afresh on every render does not ask again on every render.
	const dirs = tours.map((t) => t.dir).join();
	React.useEffect(() => {
		if (!shown || !dirs) return;
		import('./tour-voice').then((m) => m.warmTourVoice(...dirs.split(','))).catch(() => {});
	}, [shown, dirs]);
}
