import * as React from 'react';

// Two phone hooks for a drawer or dialog, kept out of ui/keyboard-inset.ts: the toaster loads that module on every page,
// and only an open overlay needs these (the #4421 route budget measured the difference on getting-started).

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
export function useSheetTapHold(active: boolean): void {
	React.useEffect(() => {
		if (!active || typeof document === 'undefined') return;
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
	}, [active]);
}

/**
 * HOLDS THE PAGE STILL UNDER AN OPEN DRAWER OR DIALOG ON A TOUCH SCREEN (owner, #4421). The Studio's page cannot scroll
 * (studio.astro: `html, body { height: 100%; overflow: hidden }`), so when a field in a sheet takes focus iOS moves the
 * visual viewport and nothing else, and `--kb` places the sheet right. On an ordinary scrolling page iOS scrolls the
 * document instead, and can shrink the layout viewport too: the owner's iPhone read `innerHeight` 349 and `scrollY` 302 on
 * a reopened drawer, so the backdrop stopped short and the sheet was placed from a page that had moved. Radix's scroll
 * lock (`react-remove-scroll`: `overflow: hidden` and blocked touchmove) does not stop that scroll. So while a drawer or
 * dialog is open on a touch screen, the body is pinned where it was (`position: fixed` at minus the scroll) and the page
 * is put back on close: the standard fix (Vaul's `usePositionFixed` does the same). A page whose root cannot scroll, like
 * the Studio's, is left alone, and so is a mouse or trackpad, where the lock already holds. Refcounted: a dialog opened
 * over a drawer pins once.
 */
let pinRefs = 0;
let unpinPage: (() => void) | null = null;

function pinPage(): (() => void) | null {
	const html = document.documentElement;
	if (getComputedStyle(html).overflowY === 'hidden') return null;
	if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return null;
	const body = document.body;
	const x = window.scrollX;
	const y = window.scrollY;
	// `important`: Radix's scroll lock writes `body[data-scroll-locked] { position: relative !important }`
	// (react-remove-scroll-bar), which beats a plain inline style; an inline `!important` beats it (Vaul does the same).
	const pinned: Record<string, string> = { position: 'fixed', top: `${-y}px`, left: `${-x}px`, right: '0px', width: '100%' };
	const saved = Object.keys(pinned).map((prop) => [prop, body.style.getPropertyValue(prop), body.style.getPropertyPriority(prop)] as const);
	for (const [prop, value] of Object.entries(pinned)) body.style.setProperty(prop, value, 'important');
	return () => {
		for (const [prop, value, priority] of saved) {
			if (value) body.style.setProperty(prop, value, priority);
			else body.style.removeProperty(prop);
		}
		// `instant`: a page with `scroll-behavior: smooth` (the docs site's landing.css) would glide back into place.
		window.scrollTo({ left: x, top: y, behavior: 'instant' });
	};
}

export function usePagePin(active: boolean): void {
	React.useEffect(() => {
		if (!active || typeof window === 'undefined') return;
		pinRefs += 1;
		if (pinRefs === 1) unpinPage = pinPage();
		return () => {
			pinRefs -= 1;
			if (pinRefs === 0) {
				unpinPage?.();
				unpinPage = null;
			}
		};
	}, [active]);
}
