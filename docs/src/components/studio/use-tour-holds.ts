import * as React from 'react';
import { hasBackGesture, useOverlayBack } from '@/lib/overlay-back';
import { useLandscapePhone } from '@/lib/use-breakpoint';
import type { WalkthroughControls } from '../../lib/vetrina/react';

/** What a held tour says. It is written against one arrangement of the Studio, the phone's, the wide one, or the slide alone. */
export const SCREEN_CHANGED = 'Turn or resize the screen back to go on.';

/**
 * What a tour and a lesson both do about the device they run on.
 *
 * Back ends it and stays on the page, ahead of any sheet it opened. And while the Studio shows the other
 * arrangement than the one it started in (a narrow window made wide, a phone turned sideways), the controls it talks
 * about are not where it says: it waits, says why, and goes on when the screen is back.
 */
export function useTourHolds(run: Pick<WalkthroughControls, 'active' | 'stop' | 'pause' | 'resume'>, mobile: boolean): void {
	const { active, stop, pause, resume } = run;
	useOverlayBack(active && hasBackGesture(), stop, { top: true });
	// A phone on its side is `mobile` too, but shows the slide and none of the controls.
	const sideways = useLandscapePhone();
	const layout = sideways ? 'sideways' : mobile ? 'phone' : 'wide';
	const startedOn = React.useRef<string | null>(null);
	React.useEffect(() => {
		if (!active) {
			startedOn.current = null;
			return;
		}
		// Nothing it teaches is on a phone held sideways, so that is never the arrangement it was made for: one started
		// there plays on, and is held only once the phone has been upright and is turned back.
		if (layout !== 'sideways') startedOn.current ??= layout;
		if (!startedOn.current || layout === startedOn.current) resume();
		else pause({ note: SCREEN_CHANGED, hold: true });
	}, [active, layout, pause, resume]);
}
