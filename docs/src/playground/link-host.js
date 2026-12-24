// PARENT-HOSTED links for a slide frame that takes no clicks: the Studio's editing preview and Present.
//
// Both put the slide in a `pointer-events: none` box so a swipe or a pinch over it reaches the pane's gesture
// controller (engineering/decisions/2026-08-10-preview-pinch-zoom.md). The cost was that a tap never reached the
// frame's own link guard (frame-agents.mjs `linkGuardAgent`), so a link on the slide was dead on every device. The
// pane hit-tests the tap itself, as `tapVideoAt` and `tapCodeCopyAt` do, and opens the link by #4352's one rule
// (lib/core/link-open.mjs `openLinkHref`) from the PARENT, so the tap's user activation lets the new tab through.
// Measured against three other designs (per-link hit boxes, a real-link overlay, and this plus a roaming anchor):
// engineering/decisions/2026-12-20-preview-link-taps.md.
//
// Nothing crosses the boundary but the link's address, read as text; nothing is written into the frame (HARD RULE #22).
import contentPolicy from '../../../lib/core/content-policy.js';
import { linkHrefOf, linkOfTarget } from '../../../lib/core/link-open.mjs';
import { frameGeom } from './frame-geom.js';

/**
 * Is the frame showing the slide the reader is on? A slide change reaches the host before the frame: a full write
 * leaves the outgoing document in place until the new one loads (`__latticePendingLoad`), and the host stamps the
 * index it last drew (`__latticeShownSlide`, single-slide-render.ts `renderInto`). A tap in that window would land on
 * the slide just left. The same two stamps the hover loop (StudioShell) and pool-capture.ts `slotShows` read.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} [expect]  the slide index the reader is on; omitted, only a pending load counts
 * @returns {boolean}
 */
export function frameSettled(frame, expect) {
	if (!frame || frame.style.opacity === '0') return false;
	const host = /** @type {(HTMLElement & { __latticePendingLoad?: boolean, __latticeShownSlide?: { index: number } }) | null} */ (frame.parentElement);
	if (host?.__latticePendingLoad === true) return false;
	if (typeof expect === 'number' && host?.__latticeShownSlide && host.__latticeShownSlide.index !== expect) return false;
	return true;
}

/**
 * The link under a viewport point over the frame, or null.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} clientX
 * @param {number} clientY
 * @param {number} [expect]  see `frameSettled`
 * @returns {{ href: string, kind: 'slide'|'https'|'mailto'|'tel'|null, rect: DOMRect }|null}  `rect` in parent viewport px
 */
export function linkAt(frame, clientX, clientY, expect) {
	try {
		if (!frameSettled(frame, expect)) return null;
		const doc = frame.contentDocument;
		const g = frameGeom(frame);
		if (!doc || !g?.S) return null;
		const x = (clientX - g.fr.left) / g.S;
		const y = (clientY - g.fr.top) / g.S;
		const a = linkOfTarget(doc.elementFromPoint(x, y));
		const href = a ? linkHrefOf(a) : null;
		if (!a || href == null) return null;
		// The line box the point is in, for a wrapped link; the whole box otherwise.
		const boxes = Array.from(a.getClientRects());
		const r = boxes.find((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) ?? a.getBoundingClientRect();
		const rect = new DOMRect(g.fr.left + r.left * g.S, g.fr.top + r.top * g.S, r.width * g.S, r.height * g.S);
		return { href, kind: contentPolicy.linkHrefKind(href), rect };
	} catch (_e) {
		return null; // a torn-down or cross-origin frame has no link to tap
	}
}

/**
 * What a reader sees for a link: its real address (content-policy.js `linkAddressLabel`), '' for a refused one.
 * A slide link reads as the slide it goes to.
 * @param {{ href: string, kind: string|null }} hit
 * @returns {string}
 */
export function linkLabel(hit) {
	if (!hit || hit.kind === null) return '';
	if (hit.kind === 'slide') {
		// A slide number reads as the slide. A heading's id names a place on another slide, which a one-slide frame cannot
		// reach (engineering/decisions/2026-12-20-preview-link-taps.md, Known gap): no label promises it.
		const id = hit.href.replace(/[\t\n\r]/g, '').trim().slice(1);
		return /^\d+$/.test(id) ? `Slide ${id}` : '';
	}
	return contentPolicy.linkAddressLabel(hit.href) || '';
}
