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
// that lift, so the next tap is the holder's again. The host owns selection too: the frame box never takes one
// (`noSelect`), and while a finger is down the whole page refuses one (see `guard` below). The bubble is the one
// every page shares (link-tip.js).

import { frameGeom } from './frame-geom.js';
import { hideLinkTip, hideLinkTipSoon, linkTipContains, linkTipShown, showLinkTip } from './link-tip.js';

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
	let swallowUntil = 0;
	// THE WHOLE PAGE takes no selection while a finger is down on the slide. iOS answers a long press over an element
	// with no text by selecting the NEAREST text it can find, anywhere on the page: the status bar's "Live" under a
	// zoomed preview (owner, 2026-12-23, event cd7cd6da), the preview caption behind Present (iOS Simulator, harness
	// run 51337143524). Refusing selection on the slide box alone left the rest of the page to that search, so the
	// guard covers the document from the press until shortly after the lift (iOS can end a long press with a
	// pointercancel, the very moment it would select), and a selection that starts anyway outside a text field is
	// dropped. Between presses the page selects as before: the editor, the notes, the panels.
	const root = doc.documentElement;
	let guardT = 0;
	let added = null;
	const dropSelection = () => {
		const sel = doc.getSelection?.();
		const at = sel?.anchorNode;
		const el = at && (at.nodeType === 1 ? at : at.parentElement);
		// A text field's selection is the reader's: its anchor is often the field's parent, so ask the focus too.
		if (sel?.rangeCount && !el?.closest?.(FIELD) && !doc.activeElement?.closest?.(FIELD)) sel.removeAllRanges();
	};
	// A lift anywhere ends the press: an up the surface never saw must not leave the page unselectable.
	const onPageLift = (e) => {
		if (!added) return;
		down.delete(e.pointerId);
		if (down.size) return;
		if (e.type === 'pointercancel' && hold && !hold.shown) hold.cancelled = true;
		else finish();
	};
	// A selection never STARTS outside a text field while guarded: iOS fires `selectstart` before it selects, so
	// cancelling it stops the selection and its Copy / Look Up menu before they show, where `dropSelection` can only
	// clear them after.
	const refuseStart = (e) => {
		const t = e.target;
		const el = t && (t.nodeType === 1 ? t : t.parentElement);
		if (!el?.closest?.(FIELD)) e.preventDefault();
	};
	// THE SLIDE'S OWN DOCUMENT too. The frame ignores the pointer, but iOS's text search does not: with the page
	// guarded, a real iPhone's long press selected the slide's text inside the frame, the whole slide at 396% zoom
	// (owner's screen recording, 2026-12-24). The frame is the host's own srcdoc, so its root takes the same rule.
	let frameRoot = null;
	const guardFrame = () => {
		try {
			const fd = getFrame()?.contentDocument;
			if (!fd?.documentElement) return;
			frameRoot = fd.documentElement;
			const el = frameRoot;
			pin(el, () => {
				const prior = FRAME_RULES.map((k) => el.style.getPropertyValue(k));
				for (const k of FRAME_RULES) el.style.setProperty(k, 'none');
				return () =>
					FRAME_RULES.forEach((k, i) => {
						if (prior[i]) el.style.setProperty(k, prior[i]);
						else el.style.removeProperty(k);
					});
			});
			fd.addEventListener('selectstart', refuseStart, true);
		} catch (_e) {
			frameRoot = null; // a torn-down frame has nothing to guard
		}
	};
	const unguardFrame = () => {
		if (!frameRoot) return;
		try {
			unpin(frameRoot);
			frameRoot.ownerDocument.removeEventListener('selectstart', refuseStart, true);
		} catch (_e) {}
		frameRoot = null;
	};
	const guard = () => {
		clearTimeout(guardT);
		if (added) return;
		added = true;
		pin(root, () => {
			const on = NO_SELECT.filter((c) => !root.classList.contains(c));
			root.classList.add(...on);
			return () => root.classList.remove(...on);
		});
		guardFrame();
		doc.addEventListener('selectstart', refuseStart, true);
		doc.addEventListener('selectionchange', dropSelection);
		doc.addEventListener('pointerup', onPageLift, true);
		doc.addEventListener('pointercancel', onPageLift, true);
	};
	const unguard = () => {
		clearTimeout(guardT);
		if (!added) return;
		added = false;
		unpin(root);
		unguardFrame();
		doc.removeEventListener('selectstart', refuseStart, true);
		doc.removeEventListener('selectionchange', dropSelection);
		doc.removeEventListener('pointerup', onPageLift, true);
		doc.removeEventListener('pointercancel', onPageLift, true);
	};
	const end = () => {
		if (!hold) return;
		clearTimeout(hold.t);
		hold = null;
	};
	const onDown = (e) => {
		end();
		hideLinkTip();
		swallowUntil = 0;
		if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
		if (e.isPrimary !== false) down.clear();
		down.add(e.pointerId);
		guard();
		if (down.size > 1) return;
		const x = e.clientX;
		const y = e.clientY;
		hold = {
			x,
			y,
			shown: false,
			cancelled: false,
			t: setTimeout(() => {
				if (!hold) return;
				const link = linkAt(getFrame(), x, y);
				if (link) {
					hold.shown = true;
					showLinkTip(link.label, x, y);
				}
				// iOS took the touch (see onCancel): no lift will come, so the hold ends here as a lift would end it.
				if (hold.cancelled) finish();
			}, HOLD_MS),
		};
	};
	const finish = () => {
		if (hold?.shown) {
			swallowUntil = Date.now() + SWALLOW_MS;
			hideLinkTipSoon(TIP_MS);
		}
		end();
		if (!down.size) {
			clearTimeout(guardT);
			guardT = setTimeout(unguard, SWALLOW_MS);
		}
	};
	// A REAL iPhone's own long-press recognizer can claim a still finger near the same moment as HOLD_MS and cancel the
	// page's pointer. That cancel is the system's, not the reader's lift: the pending hold keeps its timer and shows
	// the address, rather than vanishing (the owner's recording: a hold showed nothing). A move still ends it.
	const onCancel = (e) => {
		down.delete(e.pointerId);
		if (hold && !hold.shown && !down.size) {
			hold.cancelled = true;
			return;
		}
		finish();
	};
	const onMove = (e) => {
		// Only the finger that pressed: a mouse, a trackpad or a hovering Pencil moving elsewhere must not end the hold,
		// least of all a cancelled one, whose timer is the only thing left to end the guard (checker, b27c6b32).
		if (!down.has(e.pointerId)) return;
		if (hold && !hold.shown && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > SLOP) end();
	};
	const onLift = (e) => {
		down.delete(e.pointerId);
		finish();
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
		if (hold?.shown || linkTipShown()) e.preventDefault();
	};
	// Any press elsewhere on the page puts the bubble away: a tap on Present, a menu, the editor.
	const onPagePress = (e) => {
		// A press on the bubble's own Open button is the bubble's (link-tip.js), not a press elsewhere.
		if (linkTipShown() && !surface.contains(e.target) && !linkTipContains(e.target)) hideLinkTip();
	};
	const opts = { capture: true };
	surface.addEventListener('pointerdown', onDown, opts);
	surface.addEventListener('pointermove', onMove, opts);
	surface.addEventListener('pointerup', onLift, opts);
	surface.addEventListener('pointercancel', onCancel, opts);
	surface.addEventListener('click', onClick, opts);
	surface.addEventListener('contextmenu', onMenu, opts);
	doc.addEventListener('pointerdown', onPagePress, opts);
	return () => {
		end();
		hideLinkTip();
		unguard();
		surface.removeEventListener('pointerdown', onDown, opts);
		surface.removeEventListener('pointermove', onMove, opts);
		surface.removeEventListener('pointerup', onLift, opts);
		surface.removeEventListener('pointercancel', onCancel, opts);
		surface.removeEventListener('click', onClick, opts);
		surface.removeEventListener('contextmenu', onMenu, opts);
		doc.removeEventListener('pointerdown', onPagePress, opts);
	};
}

/** The classes a preview's frame box carries so a press-and-hold on it selects no text and raises no system menu. */
export const noSelect = 'select-none [-webkit-touch-callout:none]';
const NO_SELECT = noSelect.split(' ');
// ONE GUARD PER ELEMENT, however many holds share it: Present attaches a hold to its gesture layer and one to its card,
// on the same frame, and a second press within the first's tail read the first's "none" as the rule to restore, which
// left the frame unselectable for good (checker, b27c6b32). The first hold applies the rule, the last one undoes it.
const pins = new WeakMap();
function pin(el, apply) {
	const p = pins.get(el);
	if (p) p.n++;
	else pins.set(el, { n: 1, undo: apply() });
}
function unpin(el) {
	const p = pins.get(el);
	if (!p || --p.n > 0) return;
	pins.delete(el);
	p.undo();
}
const FIELD = 'input,textarea,[contenteditable]';
const FRAME_RULES = ['-webkit-user-select', 'user-select', '-webkit-touch-callout'];
