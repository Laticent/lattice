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
/** Every drawer, panel and dialog, a confirmation (`alertdialog`) included. */
const DIALOG = '[role$="dialog"]';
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
		const sheet = target?.closest(DIALOG);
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
const inDialog = (el: Element | null) => !!el?.closest(DIALOG);
const typing = () => document.activeElement instanceof HTMLElement && isTextField(document.activeElement);

/** The room a field gets from the edge of its box: for its focus ring, or the border a search field has around it (10px). */
const EDGE = 12;
const KEYBOARD_MIN = 100;
/** Where the line with the caret starts in a text area's content, and its height. A text area does not say, so a copy of its text,
 *  wrapped the same way, is measured for a moment. Null where nothing can be measured. */
function caretLine(area: HTMLTextAreaElement): { top: number; height: number } | null {
	const style = getComputedStyle(area);
	const copy = document.createElement('div');
	Object.assign(copy.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', boxSizing: 'border-box', border: '0', width: `${area.clientWidth}px` });
	for (const k of ['font', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingLeft', 'paddingRight', 'tabSize', 'direction'] as const) copy.style[k] = style[k];
	copy.textContent = `${area.value}.`; // the full stop is what a caret at the very end stands before
	document.body.append(copy);
	const range = document.createRange();
	const at = area.selectionEnd;
	range.setStart(copy.firstChild as Text, at);
	range.setEnd(copy.firstChild as Text, at + 1);
	const line = range.getClientRects?.()[0];
	const from = copy.getBoundingClientRect().top;
	copy.remove();
	if (!line) return null;
	// The rectangle is as tall as the letters; the line around them is taller.
	const height = Math.max(line.height, Number.parseFloat(style.lineHeight) || 0);
	return { top: line.top - from - (height - line.height) / 2, height };
}
/** Scrolls a text area so the line with the caret shows in it: it shrank to the box, and a tap low in it put the caret below its edge.
 *  Where the whole field does not fit in `room`, returns where that line is: then that is what has to show. */
function showLine(field: HTMLElement, line: { top: number; height: number }, room: number): { top: number; bottom: number; height: number } | null {
	const spare = Math.max(0, Math.min(2, (field.clientHeight - line.height) / 2)); // none where the field is one line tall
	const low = line.top + line.height + spare - field.clientHeight;
	if (field.scrollTop < low) field.scrollTop = low;
	else if (field.scrollTop > line.top - spare) field.scrollTop = line.top - spare;
	const f = field.getBoundingClientRect();
	if (f.height <= room) return null;
	const top = f.top + field.clientTop + line.top - field.scrollTop;
	return { top, bottom: top + line.height, height: line.height };
}

/** Scrolls the field into view in its own scrolling box, inside the dialog. Not `scrollIntoView`: that may scroll every box
 *  around the field, the page included, which is the move this file exists to stop. */
function revealInBox(field: HTMLElement): void {
	let box = field.parentElement;
	for (; box; box = box.parentElement) {
		const style = getComputedStyle(box);
		if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(style.overflowY)) break;
		// A row pinned above the keyboard (ui/panel.tsx PINNED_FIELD_ROW) shows already, and scrolling would not move it.
		if (style.position === 'fixed' || box.matches(DIALOG)) return;
	}
	if (!box) return;
	// Before any position is read: the copy it lays out makes Safari finish a scroll correction of its own, which moved the
	// panel by 16px after the field had been measured.
	const line = field instanceof HTMLTextAreaElement ? caretLine(field) : null;
	const b = box.getBoundingClientRect();
	// What is pinned at the box's top edge (a photo over its details) would cover the field, so the field stops below it.
	const pinned = [...box.querySelectorAll<HTMLElement>('.sticky.top-0')].filter((el) => getComputedStyle(el).position === 'sticky' && getComputedStyle(el).top === '0px');
	const pad = Math.max(0, ...pinned.map((el) => el.offsetHeight));
	const f = (line && showLine(field, line, b.height - pad)) ?? field.getBoundingClientRect();
	// Below 0 where the field is taller than the box (a phone held sideways): then it is centered, so its text shows.
	const room = b.height - pad - f.height;
	const foot = Math.min(EDGE, room / 2);
	const above = f.top - b.top - pad - Math.min(EDGE, room - foot);
	const below = f.bottom - b.bottom + foot;
	if (above < 0) box.scrollTop += above;
	else if (below > 0) box.scrollTop += below;
}

/**
 * KEEPS THE TAPPED FIELD IN VIEW in every drawer, panel and dialog, upright and sideways (#4872): the keyboard shortens the
 * surface after the tap, and iOS then leaves the field where it was, below the edge, until the first letter. So it is scrolled
 * into view as it takes focus, at a tap in it, and each time the visible height changes. In between a finger scrolls freely, and
 * once it has, a small change (Safari's bar, the keyboard's row of suggestions) leaves the panel where the person put it, until
 * the next tap or letter. A row above the field that grows meanwhile (a notice, a picture that arrives) would push it below the
 * edge with nothing else to bring it back, so a change of size around it counts as well. It compares the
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
	/** The visible height when a finger scrolled the panel under a field being typed in; 0 when none has. */
	let scrolledAt = 0;
	const onScroll = () => {
		if (!scrolledAt && typing()) scrolledAt = viewport?.height ?? 0;
	};
	const onType = () => {
		scrolledAt = 0;
	};
	// It answers before the frame is drawn, so the field is never seen to leave. Sizes and not the field's own place: a screen
	// reader scrolls the panel without a touch, and the field must not pull it back.
	const sizes = new ResizeObserver(() => {
		if (!scrolledAt) reveal();
	});
	const onFocus = () => {
		scrolledAt = 0;
		later();
		sizes.disconnect();
		if (!typing()) return;
		for (let el = document.activeElement; el?.parentElement && !el.matches(DIALOG); el = el.parentElement) {
			for (const row of el.parentElement.children) sizes.observe(row);
		}
	};
	// The caret is where the finger was only now: the focus came first. A tap on a button that leaves the focus is not one.
	const onClick = (e: MouseEvent) => {
		if (e.target === document.activeElement && typing()) onFocus();
	};
	const onResize = () => {
		// No keyboard is lower than this; with one coming up the field has to be found again.
		const height = viewport?.height ?? 0;
		if (!scrolledAt || scrolledAt - height > KEYBOARD_MIN) onFocus();
		else if (height - scrolledAt > KEYBOARD_MIN) scrolledAt = height; // it went away: the next one counts from here
	};
	onFocus(); // a field that took focus as the overlay opened
	document.addEventListener('focusin', onFocus);
	document.addEventListener('click', onClick);
	document.addEventListener('input', onType);
	document.addEventListener('touchmove', onScroll, { passive: true });
	viewport?.addEventListener('resize', onResize);
	return () => {
		sizes.disconnect();
		document.removeEventListener('focusin', onFocus);
		document.removeEventListener('click', onClick);
		document.removeEventListener('input', onType);
		document.removeEventListener('touchmove', onScroll);
		viewport?.removeEventListener('resize', onResize);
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
