import { isTextField } from '@/components/ui/focus-return';

// The work behind ui/touch-overlay.ts's hooks, loaded only once a drawer or dialog opens: the site header mounts the kit
// sheet on every docs page, and these bytes would otherwise load there for everyone.

/**
 * HOLDS A PHONE SHEET STILL THROUGH THE TAP THAT ENDS THE TYPING.
 *
 * Three rules on a phone change the layout while a text field has focus: `MOBILE_HEIGHT` makes
 * the sheet 54px taller, `MOBILE_BASE` lifts it by `--kb`, and `PINNED_FIELD_ROW` (ui/panel.tsx) takes the
 * typed-in settings row out of flow and pins it above the keyboard. A tap on a control blurs the
 * field at `mousedown`, all three undo at once, and the `click` that follows lands on whatever
 * moved under the finger (followup 2547-p2). Measured in WebKit on the iPhone 15 Pro profile and
 * in Chromium at 390px with touch: in the phone Library, typing a search and tapping the Design
 * tab selected nothing (the sheet shrank and the tab slid 54px down); in Deck settings, typing a
 * deck name and tapping Language hit the help line above it (the pinned row dropped back into
 * the list and Language slid 94px down).
 *
 * The Live panel and the command palette fixed their own buttons by keeping focus in the field
 * (`onMouseDown` preventDefault). That is wrong as a rule for every sheet: the field never blurs
 * before the click, so a field that saves on blur (Deck name, the Workspace sheet's spending cap)
 * has not saved when the button's handler runs. So this keeps the blur and holds the LAYOUT: from
 * the press until its click has landed, the field that had focus carries `data-typing-held`, and
 * all three rules count `[data-typing-held]` as focus. It lets go on the next task after the
 * click, at once on `pointercancel` (the press became a scroll), and `HOLD_AFTER_UP_MS` after a
 * release that brings no click.
 *
 * A press on another field is left alone: focus moves field to field and the layout stays.
 *
 * On a real iPhone the keyboard also closes on that blur and iOS moves the visual viewport
 * itself; whether its hit test runs before that move is UNVERIFIED (no iOS device here).
 */
const HOLD_AFTER_UP_MS = 500;
const HOLD_MAX_MS = 5000;
export function holdTaps(): () => void {
	let held: Element | null = null;
	let timer = 0;
	const release = () => {
		window.clearTimeout(timer);
		held?.removeAttribute('data-typing-held');
		held = null;
	};
	const later = (ms: number) => {
		window.clearTimeout(timer);
		timer = window.setTimeout(release, ms);
	};
	const onDown = (e: PointerEvent) => {
		const target = e.target instanceof Element ? e.target : null;
		const sheet = target?.closest('[role="dialog"]');
		const field = document.activeElement;
		if (!target || !sheet || !field || target.closest('input,textarea,select')) return;
		if (!field.matches('input,textarea,select') || !sheet.contains(field)) return;
		release();
		held = field;
		field.setAttribute('data-typing-held', '');
		later(HOLD_MAX_MS);
	};
	const onUp = () => {
		if (held) later(HOLD_AFTER_UP_MS);
	};
	const onClick = () => {
		if (held) later(0);
	};
	document.addEventListener('pointerdown', onDown, true);
	document.addEventListener('pointerup', onUp, true);
	document.addEventListener('pointercancel', release, true);
	document.addEventListener('click', onClick, true);
	return () => {
		document.removeEventListener('pointerdown', onDown, true);
		document.removeEventListener('pointerup', onUp, true);
		document.removeEventListener('pointercancel', release, true);
		document.removeEventListener('click', onClick, true);
		release();
	};
}

/**
 * HOLDS THE PAGE STILL WHILE SOMEONE TYPES IN A DRAWER OR DIALOG ON A TOUCH SCREEN (owner, #4421). The Studio's page cannot scroll
 * (studio.astro: `html, body { height: 100%; overflow: hidden }`), so when a field in a sheet takes focus iOS moves the
 * visual viewport and nothing else, and `--kb` places the sheet right. On an ordinary scrolling page iOS also scrolls
 * the document, and leaves it there: on the owner's iPhone typing in a drawer took the page from 1826 to 2198, with
 * Radix's scroll lock on (`react-remove-scroll`: `overflow: hidden` and blocked touchmove does not stop that scroll). With
 * the body pinned where it was (`position: fixed` at minus the scroll) and put back on close, it did not move: the
 * standard fix (Vaul's `usePositionFixed` does the same). The pin waits for the first field to take focus and then stays
 * until the overlay closes: only typing moves the page, and a pinned page more often shows a strip without the backdrop
 * under Safari's toolbar (28 of 90 opens in the iOS Simulator, 1 of 20 unpinned). A page whose root cannot scroll, like
 * the Studio's, is left alone, and so is a mouse or trackpad, where the lock already holds. Refcounted: a dialog opened
 * over a drawer pins once.
 */
let pinRefs = 0;
let unpinPage: (() => void) | null = null;
const PINNED = ['position', 'top', 'left', 'right', 'width'];

function pinOnce(x: number, y: number): (() => void) | null {
	if (getComputedStyle(document.documentElement).overflowY === 'hidden' || window.matchMedia?.('(hover: hover) and (pointer: fine)').matches)
		return null;
	const { style } = document.body;
	const saved = PINNED.map((prop) => [prop, style.getPropertyValue(prop), style.getPropertyPriority(prop)]);
	// `important`: Radix's scroll lock writes `body[data-scroll-locked] { position: relative !important }`
	// (react-remove-scroll-bar), which beats a plain inline style; an inline `!important` beats it (Vaul does the same).
	const pinned = ['fixed', `${-y}px`, `${-x}px`, '0', '100%'];
	PINNED.forEach((prop, i) => {
		style.setProperty(prop, pinned[i], 'important');
	});
	return () => {
		// An empty value removes the property, so a body with no inline style of its own is left with none.
		for (const [prop, value, priority] of saved) style.setProperty(prop, value, priority);
		// `instant`: a page with `scroll-behavior: smooth` (the docs site's landing.css) would glide back into place.
		window.scrollTo({ left: x, top: y, behavior: 'instant' });
	};
}

const inDialog = (el: Element | null) => !!el?.closest('[role="dialog"]');
const typing = () => document.activeElement instanceof HTMLElement && isTextField(document.activeElement);

/** Pins the page once a text field or `select` has focus, where it is at that moment: iOS scrolls it only afterwards. A field that had
 *  focus before this module loaded may have moved it already, so that one uses `x`, `y`, read as the overlay opened. They
 *  are no use later: a dialog that opened while a drawer still had the page pinned read 0. Refcounted: a dialog opened over
 *  a drawer pins once, at the drawer's position. Returns the undo. */
function pinPage(x: number, y: number): () => void {
	let held = false;
	const pin = (left: number, top: number) => {
		// A `select` raises no keyboard, but iOS scrolls the page to it all the same.
		if (held || !(typing() || document.activeElement?.matches('select'))) return;
		held = true;
		if (!pinRefs++) unpinPage = pinOnce(left, top);
	};
	const onFocus = () => pin(window.scrollX, window.scrollY);
	pin(x, y);
	document.addEventListener('focusin', onFocus);
	return () => {
		document.removeEventListener('focusin', onFocus);
		if (!held) return;
		pinRefs -= 1;
		if (!pinRefs) {
			unpinPage?.();
			unpinPage = null;
		}
	};
}


/**
 * FOCUSES A TAPPED FIELD WITHOUT LETTING iOS SLIDE THE VIEW TO IT. With the keyboard's bar up, iOS centers every field that
 * takes focus, needed or not, by sliding the visual viewport over 200 ms. The page is told the final offset at once, so the
 * drawer moved the whole way first and then glided back: 67px, each time the owner's iPhone went into or out of a tall
 * field (#4421). The drawer and dialog already place themselves above the keyboard, so the slide has no work to do.
 * WebKit skips it for a focus made with `preventScroll` (WKContentView `_zoomToRevealFocusedElement`). Two events, because
 * the tap's own focus carries no such option and WebKit keeps only one of the two: with the keyboard up it ignores a second
 * focus of the same field, so ours has to come first (`mousedown`); with it down the last one wins (`click`). Neither
 * event is prevented, so the tap still puts the caret where the finger was.
 * `preventScroll` also stops the drawer's own scrolling to the field, so that is done here, now and when the keyboard has
 * changed the drawer's height (not on a zoomed page, where the person chose what to look at). A tap on a label's own
 * text counts as a tap on its field, at the `click`; a button or a second field inside the label is what was tapped.
 */
function focusInPlace(): () => void {
	if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return () => {};
	const viewport = window.visualViewport;
	const reveal = () => {
		if ((viewport?.scale ?? 1) <= 1 && typing() && inDialog(document.activeElement)) document.activeElement?.scrollIntoView?.({ block: 'nearest' });
	};
	const later = () => requestAnimationFrame(reveal); // after ui/keyboard-inset.ts has published the new height
	const onPress = (e: MouseEvent) => {
		if (!(e.target instanceof Element)) return;
		const tapped = e.target.closest<HTMLElement>('input,textarea,select,button,a,[contenteditable]');
		const field = tapped ?? (e.type === 'click' ? e.target.closest('label')?.control : null);
		if (!field || !isTextField(field) || !inDialog(field)) return;
		field.focus({ preventScroll: true });
		later();
	};
	document.addEventListener('mousedown', onPress, true);
	document.addEventListener('click', onPress, true);
	viewport?.addEventListener('resize', later);
	return () => {
		document.removeEventListener('mousedown', onPress, true);
		document.removeEventListener('click', onPress, true);
		viewport?.removeEventListener('resize', later);
	};
}

/** What an open drawer or dialog needs on a touch screen: the page pinned while someone types, and no slide to a field. */
export function holdStill(x: number, y: number): () => void {
	const unpin = pinPage(x, y);
	const stop = focusInPlace();
	return () => {
		stop();
		unpin();
	};
}
