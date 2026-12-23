// PARENT-HOSTED press-and-hold on a deck link — shows the link's address where the slide ignores the pointer.
//
// The Studio's preview and Present's card are `pointer-events-none` on purpose: their holder owns swipe, pinch
// and zoom (lib/preview-zoom.ts). So a touch never reaches the frame's own link guard (lib/core/frame-agents.mjs
// `linkGuardAgent`, which shows this same bubble in the Playground), and on an iPhone a press-and-hold selected
// the WHOLE slide in the parent page instead and raised Copy / Look Up / Translate (owner, 2026-12-23, event
// 1daff00b; "Extend #4352 to the Studio", event fef9afa0). The holder catches the hold here, hit-tests it into the
// scaled frame through `frameGeom`, the pattern video-overlay.js `tapVideoAt` and collage-host.js use, and draws the
// bubble in the PARENT, where it keeps its size however small the slide is drawn. A tap, a swipe and a pinch are
// left to the holder; opening a link from a Studio tap is not this file's (the preview-links bakeoff owns it).
//
// The rule matches the frame's: a touch or a pen held still for HOLD_MS on a link the deck may carry shows its
// address (its `title`, content-policy.js `linkAddressLabel`, which the engine and the sanitizer set); a second
// finger (a pinch) or a move past SLOP cancels; the click a lift can bring is swallowed, and the mark lasts only
// that lift, so the next tap is the holder's again. The host owns the frame box's `user-select` and callout too
// (`noSelect`), so iOS has no text to select under the finger.

import { frameGeom } from './frame-geom.js';

const HOLD_MS = 500;
const SLOP = 10;
const TIP_MS = 4000;
const SWALLOW_MS = 700;
// The four kinds a deck link may be. The engine and the sanitizer already turned every other address into plain text
// (content-policy.js `linkHrefKind`, the one rule), so this only refuses what no slide should hold; it is a guard, not
// the rule, and it keeps the full policy out of the Studio's startup code.
const KIND = /^\s*(?:https:|mailto:|tel:|#)/i;

/**
 * The deck link at a client point over a preview frame, or null. The frame may be CSS-scaled and zoomed, so the
 * point is mapped into the frame's own layout coordinates first. A frame the host has hidden (the load window, a
 * failed render) holds nothing the reader pressed.
 * @param {HTMLIFrameElement|null|undefined} frame
 * @param {number} clientX
 * @param {number} clientY
 * @returns {{ label: string }|null}
 */
export function linkAt(frame, clientX, clientY) {
	try {
		if (!frame || frame.style.opacity === '0') return null;
		const doc = frame.contentDocument;
		const g = frameGeom(frame);
		if (!doc || !g?.S) return null;
		const el = doc.elementFromPoint((clientX - g.fr.left) / g.S, (clientY - g.fr.top) / g.S);
		const a = el?.closest?.('a[href],area[href]');
		if (!a?.closest('section[data-lattice-slide]')) return null;
		const href = a.getAttribute('href') || '';
		if (!KIND.test(href)) return null;
		return { label: a.getAttribute('title') || href };
	} catch (_e) {
		return null; // a torn-down frame has no link to read
	}
}

/**
 * Attach the press-and-hold to the element that owns a preview's touches. Returns the detach function.
 * @param {HTMLElement} surface  the holder (the Studio's preview holder, Present's gesture layer)
 * @param {() => HTMLIFrameElement|null|undefined} getFrame  the live preview frame
 * @returns {() => void}
 */
export function attachLinkHold(surface, getFrame) {
	const doc = surface.ownerDocument;
	let hold = null;
	// The touch and pen pointers down on the surface, by id. A primary press starts a new gesture and clears the set,
	// so an up the surface never saw (a press released outside it) cannot leave a phantom finger that reads as a pinch
	// forever (lib/preview-zoom.ts trusts the browser's list over its own count for the same reason).
	const down = new Set();
	let tip = null;
	let tipT = 0;
	let swallowUntil = 0;
	const hideTip = () => {
		clearTimeout(tipT);
		tip?.remove();
		tip = null;
	};
	const showTip = (label, x, y) => {
		hideTip();
		tip = doc.createElement('div');
		tip.setAttribute('role', 'tooltip');
		tip.setAttribute('data-lat-link-tip', '');
		tip.className = 'lx-ui pointer-events-none fixed z-(--z-popup) max-w-64 rounded-md border bg-popover px-2 py-1 text-[12px] font-medium text-popover-foreground shadow-md';
		tip.style.cssText = 'left:0;top:0;visibility:hidden;overflow-wrap:anywhere';
		tip.textContent = label;
		doc.body.appendChild(tip);
		const w = tip.offsetWidth;
		const h = tip.offsetHeight;
		const vw = doc.documentElement.clientWidth;
		const top = y - h - 28 < 8 ? y + 28 : y - h - 28;
		tip.style.left = `${Math.max(8, Math.min(x - w / 2, vw - w - 8))}px`;
		tip.style.top = `${top}px`;
		tip.style.visibility = 'visible';
	};
	const end = () => {
		if (!hold) return;
		clearTimeout(hold.t);
		hold = null;
	};
	const onDown = (e) => {
		end();
		hideTip();
		swallowUntil = 0;
		if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
		if (e.isPrimary !== false) down.clear();
		down.add(e.pointerId);
		if (down.size > 1) return;
		const x = e.clientX;
		const y = e.clientY;
		hold = {
			x,
			y,
			shown: false,
			t: setTimeout(() => {
				const link = hold && linkAt(getFrame(), x, y);
				if (!link) return;
				hold.shown = true;
				showTip(link.label, x, y);
			}, HOLD_MS),
		};
	};
	const onMove = (e) => {
		if (hold && !hold.shown && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > SLOP) end();
	};
	const onLift = (e) => {
		down.delete(e.pointerId);
		if (hold?.shown) {
			swallowUntil = Date.now() + SWALLOW_MS;
			clearTimeout(tipT);
			tipT = setTimeout(hideTip, TIP_MS);
		}
		end();
	};
	// The click a held finger's lift can bring is the reader reading an address, not a tap: it turns no slide and
	// opens nothing. Capture on the holder runs before its own tap handlers.
	const onClick = (e) => {
		if (Date.now() >= swallowUntil) return;
		swallowUntil = 0;
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	const onMenu = (e) => {
		if (hold?.shown || tip) e.preventDefault();
	};
	// Any press elsewhere on the page puts the bubble away: a tap on Present, a menu, the editor.
	const onPagePress = (e) => {
		if (tip && !surface.contains(e.target)) hideTip();
	};
	const opts = { capture: true };
	surface.addEventListener('pointerdown', onDown, opts);
	surface.addEventListener('pointermove', onMove, opts);
	surface.addEventListener('pointerup', onLift, opts);
	surface.addEventListener('pointercancel', onLift, opts);
	surface.addEventListener('click', onClick, opts);
	surface.addEventListener('contextmenu', onMenu, opts);
	doc.addEventListener('pointerdown', onPagePress, opts);
	return () => {
		end();
		hideTip();
		surface.removeEventListener('pointerdown', onDown, opts);
		surface.removeEventListener('pointermove', onMove, opts);
		surface.removeEventListener('pointerup', onLift, opts);
		surface.removeEventListener('pointercancel', onLift, opts);
		surface.removeEventListener('click', onClick, opts);
		surface.removeEventListener('contextmenu', onMenu, opts);
		doc.removeEventListener('pointerdown', onPagePress, opts);
	};
}

/** The classes a preview's frame box carries so a press-and-hold on it selects no text and raises no system menu. */
export const noSelect = 'select-none [-webkit-touch-callout:none]';
