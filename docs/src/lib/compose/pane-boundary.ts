// THE COMPOSE PANE AS A MENU'S BOUNDARY. A Radix menu or popover opened from Compose flips and shifts to stay inside its
// collision boundary, which is the viewport by default. On a phone the Studio's header and tab bar sit inside the viewport,
// so the code-language picker opened above its chip and covered them, and the Insert menu sat flush on the screen's edge
// (Compose sweep, 2026-12-07). Keeping both inside the Compose pane keeps them off the Studio's chrome.

/** The Compose pane, or undefined when there is none (a test without the Studio shell), which leaves Radix's default. */
export function composePaneBoundary(): Element | undefined {
	return (typeof document !== 'undefined' && document.getElementById('studio-pane-editor')) || undefined;
}
