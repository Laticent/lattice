import * as React from 'react';
import type { TourMeta } from '.';

/** While a list of tours is on screen, fetch their clip lists (26 KB for all six), so the tour the visitor presses
 *  speaks its first line at once. Both "Show me" menus use it. */
export function useWarmTours(shown: boolean, tours: readonly TourMeta[]): void {
	React.useEffect(() => {
		if (!shown) return;
		import('./tour-voice').then((m) => m.warmTourVoice(...tours.map((t) => t.dir))).catch(() => {});
	}, [shown, tours]);
}
