import * as React from 'react';

/**
 * Swipe down to dismiss a phone bottom sheet (engineering/motion.md rule 10). The gesture itself lives in
 * `swipe-dismiss.ts` and is imported the first time a sheet with `enabled` mounts: a desktop never loads it, and no page
 * pays its bytes up front (docs/route-budget.json counts eager JS on every route).
 */
export function useSwipeDismiss(el: HTMLElement | null, enabled: boolean, onDismiss: () => void): void {
	const dismiss = React.useRef(onDismiss);
	dismiss.current = onDismiss;
	React.useEffect(() => {
		if (!el || !enabled) return;
		let detach: (() => void) | null = null;
		let gone = false;
		void import('./swipe-dismiss').then((m) => {
			if (!gone) detach = m.attachSwipeDismiss(el, dismiss);
		});
		return () => {
			gone = true;
			detach?.();
		};
	}, [el, enabled]);
}
