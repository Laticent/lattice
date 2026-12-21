import * as React from 'react';

/**
 * Swipe down to dismiss a phone bottom sheet (engineering/motion.md rule 10). The gesture itself lives in
 * `swipe-dismiss.ts` and is imported the first time a bottom sheet (or a kept-mounted phone sheet) mounts, so no page
 * pays its bytes up front (docs/route-budget.json counts eager JS on every route). A desktop loads it only if it opens a
 * bottom sheet; the gesture itself listens to touch and pen only.
 */
export function useSwipeDismiss(el: HTMLElement | null, enabled: boolean, onDismiss: () => void): void {
	const dismiss = React.useRef(onDismiss);
	dismiss.current = onDismiss;
	React.useEffect(() => {
		if (!el || !enabled) return;
		let detach: (() => void) | null = null;
		let gone = false;
		// A chunk that cannot load (offline, a deploy in between) leaves the sheet without swipe; the browser reports the
		// rejection in the console itself, so no catch here: it would cost every route bytes to say the same thing.
		void import('./swipe-dismiss').then((m) => {
			if (!gone) detach = m.attachSwipeDismiss(el, dismiss);
		});
		return () => {
			gone = true;
			detach?.();
		};
	}, [el, enabled]);
}
