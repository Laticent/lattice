import { isTextField } from '@/components/ui/focus-return';

// The work behind ui/touch-overlay.ts's hook, loaded only once a drawer or dialog opens: the site header mounts the kit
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
function holdTaps(): () => void {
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

const finePointer = () => !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
const inDialog = (el: Element | null) => !!el?.closest('[role="dialog"]');
const typing = () => document.activeElement instanceof HTMLElement && isTextField(document.activeElement);

/** The room a field gets from the edge of its box: for its focus ring, or the border a search field has around it (10px). */
const EDGE = 12;
/** Scrolls the field into view in its own scrolling box, inside the dialog. Not `scrollIntoView`: that may scroll every box
 *  around the field, the page included, which is the move this file exists to stop. */
function revealInBox(field: HTMLElement): void {
	let box = field.parentElement;
	for (; box; box = box.parentElement) {
		const style = getComputedStyle(box);
		if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(style.overflowY)) break;
		// A row pinned above the keyboard (ui/panel.tsx PINNED_FIELD_ROW) shows already, and scrolling would not move it.
		if (style.position === 'fixed' || box.matches('[role="dialog"]')) return;
	}
	if (!box) return;
	const f = field.getBoundingClientRect();
	const b = box.getBoundingClientRect();
	// Text that fills the box, showing at both edges, stays as it is: the caret can be anywhere in it.
	if (field instanceof HTMLTextAreaElement && f.top < b.top && f.bottom > b.bottom) return;
	// What is pinned at the box's top edge (a photo over its details) would cover the field, so the field stops below it.
	const pinned = [...box.querySelectorAll<HTMLElement>('.sticky.top-0')].filter((el) => getComputedStyle(el).position === 'sticky' && getComputedStyle(el).top === '0px');
	const pad = Math.max(0, ...pinned.map((el) => el.offsetHeight));
	// Below 0 for a one-line field taller than the box (a phone held sideways): it is centered, so its line of text shows.
	const edge = Math.min(EDGE, (b.height - pad - f.height) / 2);
	const above = f.top - b.top - pad - edge;
	const below = f.bottom - b.bottom + edge;
	if (above < 0) box.scrollTop += above;
	else if (below > 0) box.scrollTop += below;
}

/**
 * KEEPS THE TAPPED FIELD IN VIEW in every drawer, panel and dialog, upright and sideways (#4872): the keyboard shortens the
 * surface after the tap, and iOS then leaves the field where it was, below the edge, until the first letter. So it is scrolled
 * into view as it takes focus and each time the visible height changes. In between a finger scrolls freely. It compares the
 * field with its box, which the keyboard shortens, and never with the screen, which iOS does not. Not CSS scroll snapping:
 * `mandatory` holds the panel against a finger, and `proximity` misses a field far from the middle.
 */
function keepInView(): () => void {
	const viewport = window.visualViewport;
	const reveal = () => {
		// Not on a zoomed page, where the person chose what to look at.
		if ((viewport?.scale ?? 1) <= 1 && typing() && inDialog(document.activeElement)) revealInBox(document.activeElement as HTMLElement);
	};
	const later = () => requestAnimationFrame(reveal); // after ui/keyboard-inset.ts has published the new height
	later(); // a field that took focus as the overlay opened
	document.addEventListener('focusin', later);
	viewport?.addEventListener('resize', later);
	return () => {
		document.removeEventListener('focusin', later);
		viewport?.removeEventListener('resize', later);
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
 * `preventScroll` also stops the drawer's own scrolling to the field, so `keepInView` does that. A tap on a label's own
 * text counts as a tap on its field, at the `click`; a button or a second field inside the label is what was tapped.
 */
function focusInPlace(): () => void {
	const onPress = (e: MouseEvent) => {
		if (!(e.target instanceof Element)) return;
		const tapped = e.target.closest<HTMLElement>('input,textarea,select,button,a,[contenteditable]');
		const field = tapped ?? (e.type === 'click' ? e.target.closest('label')?.control : null);
		if (!field || !isTextField(field) || !inDialog(field)) return;
		field.focus({ preventScroll: true });
	};
	document.addEventListener('mousedown', onPress, true);
	document.addEventListener('click', onPress, true);
	return () => {
		document.removeEventListener('mousedown', onPress, true);
		document.removeEventListener('click', onPress, true);
	};
}

/**
 * PUTS THE PAGE BACK WHERE IT WAS when a drawer or dialog closes, if typing in it moved the page. `focusInPlace` stops the
 * move a tap makes; the keyboard's own arrows, and a field focused some other way, can still make one, and iOS leaves the
 * page there (the owner's iPhone went from 1826 to 2198, #4421). The page is NOT pinned meanwhile (`position: fixed` on the
 * body, as Vaul does): pinning a scrolled page as a field took focus drew a blank screen for 117 to 183 ms on that iPhone,
 * and in the Simulator it left a strip without the backdrop under Safari's toolbar more often (28 of 90 opens, 1 of 20
 * without). Overlays that overlap share the first one's
 * position: a dialog that opens over a drawer may open on a page the drawer's typing has moved. A mouse is left alone.
 * So is a scroll the APP made on the way out, such as a search result that jumps down the page: the scroll then differs
 * from what it was at the person's last tap or key. And so is a page whose width changed (the phone was turned): its text
 * has reflowed, and the old position is somewhere else in it.
 */
let open = 0;
let place = { left: 0, top: 0 };
function holdStill(x: number, y: number): () => void {
	if (finePointer()) return () => {};
	if (!open++) place = { left: x, top: y };
	const stop = focusInPlace();
	let typed = typing();
	const onFocus = () => {
		typed ||= typing() || !!document.activeElement?.matches('select');
	};
	const width = window.innerWidth;
	let acted: number | null = null;
	const onAct = () => {
		acted = window.scrollY;
	};
	document.addEventListener('focusin', onFocus);
	document.addEventListener('click', onAct, true);
	document.addEventListener('keydown', onAct, true);
	return () => {
		stop();
		document.removeEventListener('focusin', onFocus);
		document.removeEventListener('click', onAct, true);
		document.removeEventListener('keydown', onAct, true);
		open -= 1;
		if (!typed || window.innerWidth !== width || (acted !== null && acted !== window.scrollY)) return;
		// `instant`: a page with `scroll-behavior: smooth` (the docs site's landing.css) would glide back into place.
		if (window.scrollX !== place.left || window.scrollY !== place.top) window.scrollTo({ ...place, behavior: 'instant' });
	};
}

/** Starts what `useTouchHold` asked for; `x`, `y` is the page's scroll as the overlay opened. Returns the undo. */
export function hold(what: 'taps' | 'page' | 'both', x: number, y: number): () => void {
	const undo = [what !== 'page' && holdTaps(), what !== 'taps' && holdStill(x, y), !finePointer() && keepInView()];
	return () => {
		for (const stop of undo) if (stop) stop();
	};
}
