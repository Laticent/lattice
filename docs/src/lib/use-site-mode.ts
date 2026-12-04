import * as React from 'react';
import { getMode, type Mode } from './site-chrome';

/**
 * The site's RESOLVED light/dark mode, kept current as the reader flips it.
 *
 * Reads `<html data-mode>` (site-chrome.ts), the one attribute every surface switches on, and
 * watches it, so a component that labels a control by the mode ("Light" while the site is dark)
 * never shows a stale label. Starts at "light" for the server render and settles on mount.
 */
export function useSiteMode(): Mode {
	const [mode, setMode] = React.useState<Mode>('light');
	React.useEffect(() => {
		const read = () => setMode(getMode());
		read();
		const obs = new MutationObserver(read);
		obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
		return () => obs.disconnect();
	}, []);
	return mode;
}
