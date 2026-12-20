// PARENT-HOSTED links for the Studio's live preview (owner decision 2026-12-18, event fc7c8b97: a deck link opens
// one safe way on every surface, and shows its real address on hover and long-press).
//
// The Studio's live preview sits in a `pointer-events-none` box, so a swipe or a pinch over the slide reaches the
// shell's gesture controller (engineering/decisions/2026-08-10-preview-pinch-zoom.md). The cost is that a tap never
// reaches the frame's own link guard (frame-agents.mjs `linkGuardAgent`): a link in the preview was dead on every
// device, and a press-and-hold selected the shell's text instead of showing the address. The Studio hit-tests the tap
// itself, as `tapVideoAt` and `tapCodeCopyAt` do, and opens the link the way lib/core/link-open.mjs does, from the
// PARENT: the tap's user activation belongs to this page, so a popup blocker lets the new tab through. Hosts whose
// frame takes clicks (the Playground, Present) need none of this.
//
// One rule decides every link: content-policy.js `linkHrefKind`. Nothing crosses the boundary but the link's
// address, read as text; nothing is written into the frame (HARD RULE #22).
import contentPolicy from '../../../lib/core/content-policy.js';
import { frameGeom } from './frame-geom.js';

const XLINK = 'http://www.w3.org/1999/xlink';

/**
 * The link under a viewport point over the preview frame, or null.
 * @param {HTMLIFrameElement|null|undefined} frame  the live preview frame
 * @param {number} clientX
 * @param {number} clientY
 * @returns {{ href: string, kind: 'slide'|'https'|'mailto'|'tel'|null }|null}
 */
export function linkAt(frame, clientX, clientY) {
	try {
		// A frame the host has hidden (the load window, or parked behind a failed-render card) is not what was tapped.
		if (!frame || frame.style.opacity === '0') return null;
		const doc = frame.contentDocument;
		const g = frameGeom(frame);
		if (!doc || !g?.S) return null;
		const el = doc.elementFromPoint((clientX - g.fr.left) / g.S, (clientY - g.fr.top) / g.S);
		// The nearest ancestor that carries an address: an address-less `<a>` nested in a link is the outer link's.
		for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
			const tag = String(n.localName || '').toLowerCase();
			if (tag !== 'a' && tag !== 'area') continue;
			const href = n.getAttribute('href') ?? n.getAttributeNS(XLINK, 'href');
			if (href == null) continue;
			return { href, kind: contentPolicy.linkHrefKind(href) };
		}
		return null;
	} catch (_e) {
		return null; // a torn-down or cross-origin frame has no link to tap
	}
}

/**
 * A tap the HOST caught over the preview frame. If it lands on a link, open it the one safe way: a web page in a new
 * tab with no opener and no referrer, an email or a phone number to the system, a slide link to that slide
 * (`onSlide`, given the id after `#`); any other address opens nothing. Returns true when the tap was a link tap, so
 * the host stops treating it as anything else.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} clientX
 * @param {number} clientY
 * @param {(id: string) => void} [onSlide]
 * @returns {boolean}
 */
export function tapLinkAt(frame, clientX, clientY, onSlide) {
	const hit = linkAt(frame, clientX, clientY);
	if (!hit) return false;
	// The address as the predicate read it: a tab, LF or CR deleted, the ends trimmed.
	const u = hit.href.replace(/[\t\n\r]/g, '').trim();
	if (hit.kind === 'https') window.open(u, '_blank', 'noopener,noreferrer');
	else if (hit.kind === 'mailto' || hit.kind === 'tel') {
		// To the system's mail or phone app, as a click on the link would; the page itself stays.
		const a = document.createElement('a');
		a.href = u;
		a.rel = 'noopener noreferrer';
		a.click();
	} else if (hit.kind === 'slide' && typeof onSlide === 'function') {
		let id = u.slice(1);
		try {
			id = decodeURIComponent(id);
		} catch (_d) {}
		onSlide(id);
	}
	return true;
}

/**
 * The text a press-and-hold shows for the link under a point: its real address (content-policy.js
 * `linkAddressLabel`), or '' when there is no link there or it is a slide link.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} clientX
 * @param {number} clientY
 * @returns {string}
 */
export function linkLabelAt(frame, clientX, clientY) {
	const hit = linkAt(frame, clientX, clientY);
	if (!hit || hit.kind === null || hit.kind === 'slide') return '';
	return contentPolicy.linkAddressLabel(hit.href) || '';
}
