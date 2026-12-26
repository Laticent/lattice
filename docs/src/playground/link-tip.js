// THE ADDRESS BUBBLE: one look for every page that shows a deck link's address on a press-and-hold.
//
// The Studio's preview and Present draw it from their holder (link-hold-host.js). The Playground's frame draws it
// through `window.__feyLinkTip`, which this module sets on the page that hosts the frame (lib/core/frame-agents.mjs
// `linkGuardAgent` looks for it and maps its point out of the scaled frame). So the bubble lives in the page, at
// the page's size however small the slide is drawn, and looks the same everywhere (owner, 2026-12-23: the
// Playground's bubble had a different look). A frame with no host, such as one whose page never loaded this
// module, falls back to a bubble of its own in the same shape.

let tip = null;
let tipT = 0;

/** Put the bubble away now. */
export function hideLinkTip() {
	clearTimeout(tipT);
	tip?.remove();
	tip = null;
}

/** Put the bubble away after `ms`, unless it is shown again first. */
export function hideLinkTipSoon(ms) {
	clearTimeout(tipT);
	if (tip) tipT = setTimeout(hideLinkTip, ms);
}

/** Whether the bubble is up. */
export function linkTipShown() {
	return tip !== null;
}

/**
 * Show `label` (the link's address) above the point, or below it near the top edge, kept inside the viewport.
 * Text only: the label is the deck's, so it never becomes markup.
 * @param {string} label
 * @param {number} x  client x on this page
 * @param {number} y  client y on this page
 */
export function showLinkTip(label, x, y) {
	hideLinkTip();
	if (!label) return;
	tip = document.createElement('div');
	tip.setAttribute('role', 'tooltip');
	tip.setAttribute('data-fey-link-tip', '');
	tip.className = 'lx-ui pointer-events-none fixed z-(--z-popup) max-w-64 rounded-md border bg-popover px-2 py-1 text-[12px] font-medium text-popover-foreground shadow-md';
	tip.style.cssText = 'left:0;top:0;visibility:hidden;overflow-wrap:anywhere';
	tip.textContent = label;
	document.body.appendChild(tip);
	const w = tip.offsetWidth;
	const h = tip.offsetHeight;
	const vw = document.documentElement.clientWidth;
	const top = y - h - 28 < 8 ? y + 28 : y - h - 28;
	tip.style.left = `${Math.max(8, Math.min(x - w / 2, vw - w - 8))}px`;
	tip.style.top = `${top}px`;
	tip.style.visibility = 'visible';
}

if (typeof window !== 'undefined') window.__feyLinkTip = { show: showLinkTip, hide: hideLinkTip };
