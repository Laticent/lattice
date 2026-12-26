// THE ADDRESS BUBBLE: one look for every page that shows a deck link's address on a press-and-hold.
//
// The Studio's preview and Present draw it from their holder (link-hold-host.js). The Playground's frame draws it
// through `window.__feyLinkTip`, which this module sets on the page that hosts the frame (lib/core/frame-agents.mjs
// `linkGuardAgent` looks for it and maps its point out of the scaled frame). So the bubble lives in the page, at
// the page's size however small the slide is drawn, and looks the same everywhere (owner, 2026-12-23: the
// Playground's bubble had a different look). A frame with no host, such as one whose page never loaded this
// module, falls back to a bubble of its own in the same shape.

import contentPolicy from '../../../lib/core/content-policy.js';
import { handOffLink, openLinkHref } from '../../../lib/core/link-open.mjs';

let tip = null;
let tipT = 0;
let outside = null;
let onKey = null;
let returnTo = null;

/** Put the bubble away now. Focus goes back where it was if it was on the bubble's Open. */
export function hideLinkTip() {
	clearTimeout(tipT);
	const hadFocus = Boolean(tip && document.activeElement && tip.contains(document.activeElement));
	tip?.remove();
	tip = null;
	if (outside) document.removeEventListener('pointerdown', outside, true);
	if (onKey) document.removeEventListener('keydown', onKey, true);
	outside = null;
	onKey = null;
	const back = returnTo;
	returnTo = null;
	if (hadFocus && back?.isConnected) back.focus({ preventScroll: true });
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

/** Whether a node is inside the bubble: a press on its Open button is the bubble's, not a press elsewhere. */
export function linkTipContains(node) {
	return Boolean(tip && node && tip.contains(node));
}

/**
 * Show `label` (the link's address) above the point, or below it near the top edge, kept inside the viewport.
 * Text only: the label is the deck's, so it never becomes markup.
 *
 * With `opts.open`, the bubble also carries an **Open** button and takes the pointer: a tap on a link in a preview
 * someone is writing shows where it goes, and opens only on Open (owner, 2026-12-23, "Edit shows, present opens";
 * engineering/decisions/2026-12-23-link-gesture-model.md). `open` runs inside the button's own click, so the new tab
 * carries this page's user activation.
 * @param {string} label
 * @param {number} x  client x on this page
 * @param {number} y  client y on this page
 * @param {{ open?: () => void }} [opts]
 */
export function showLinkTip(label, x, y, opts = {}) {
	hideLinkTip();
	if (!label) return;
	const open = typeof opts.open === 'function' ? opts.open : null;
	tip = document.createElement('div');
	tip.setAttribute('role', open ? 'group' : 'tooltip');
	if (open) tip.setAttribute('aria-label', `Link: ${label}`);
	tip.setAttribute('data-fey-link-tip', '');
	tip.className = `lx-ui ${open ? 'flex items-center gap-2' : 'pointer-events-none'} fixed z-(--z-popup) max-w-64 rounded-md border bg-popover px-2 py-1 text-[12px] font-medium text-popover-foreground shadow-md`;
	tip.style.cssText = 'left:0;top:0;visibility:hidden;overflow-wrap:anywhere';
	if (open) {
		const text = document.createElement('span');
		text.className = 'min-w-0';
		text.textContent = label;
		const b = document.createElement('button');
		b.type = 'button';
		b.textContent = 'Open';
		b.setAttribute('data-link-open', '');
		b.className = 'shrink-0 rounded-sm border px-2 py-0.5 font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]';
		b.addEventListener('click', (e) => {
			e.stopPropagation();
			hideLinkTip();
			open();
		});
		tip.append(text, b);
		// A press anywhere else puts a bubble that waits for Open away: the editor, a menu, another slide.
		outside = (e) => {
			if (!tip?.contains(e.target)) hideLinkTip();
		};
		document.addEventListener('pointerdown', outside, true);
		// Keys: Escape puts it away; Tab, Enter and Space stay with Open; any other key (an arrow moves the slide)
		// puts it away too, so Open never waits over a link that is gone.
		onKey = (e) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				hideLinkTip();
			} else if (!(tip?.contains(e.target) && (e.key === 'Tab' || e.key === 'Enter' || e.key === ' '))) {
				if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hideLinkTip();
			}
		};
		document.addEventListener('keydown', onKey, true);
	} else tip.textContent = label;
	document.body.appendChild(tip);
	const w = tip.offsetWidth;
	const h = tip.offsetHeight;
	const vw = document.documentElement.clientWidth;
	const top = y - h - 28 < 8 ? y + 28 : y - h - 28;
	tip.style.left = `${Math.max(8, Math.min(x - w / 2, vw - w - 8))}px`;
	tip.style.top = `${top}px`;
	tip.style.visibility = 'visible';
	// Focus moves to Open, so a screen reader announces the bubble ("Link: <address>, Open") and a keyboard reaches
	// it; it goes back when the bubble goes away.
	if (open) {
		const active = document.activeElement;
		returnTo = active instanceof HTMLElement && active !== document.body ? active : null;
		tip.querySelector('button')?.focus({ preventScroll: true });
	}
}

/**
 * The bubble a preview FRAME asks for (lib/core/frame-agents.mjs `linkGuardAgent`). A frame passes `{ href }`, never
 * a function: the address is opened HERE, by #4352's rule (lib/core/link-open.mjs), inside the Open button's click on
 * this page, so the new tab carries this page's user activation. `tapShows`: a frame's plain tap on a link shows this
 * bubble with Open instead of opening (owner, 2026-12-23, "Edit shows, present opens").
 * @param {string} label
 * @param {number} x
 * @param {number} y
 * @param {{ href?: string }} [opts]
 */
function showForFrame(label, x, y, opts = {}) {
	const href = typeof opts.href === 'string' ? opts.href : null;
	// The page names the address itself (an SVG link carries no `title`, and the label escapes bidi and zero-width marks).
	if (href) label = contentPolicy.linkAddressLabel(href) || '';
	showLinkTip(label, x, y, href ? { open: () => openLinkHref(href, { win: window }) === 'handoff' && handOffLink(href) } : {});
}

if (typeof window !== 'undefined') window.__feyLinkTip = { show: showForFrame, hide: hideLinkTip, contains: linkTipContains, tapShows: true };
