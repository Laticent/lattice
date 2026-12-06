/**
 * Hold a phone's keyboard up from a tap until the field it is for exists.
 *
 * iOS raises the on-screen keyboard only for a `focus()` that runs inside the user's own gesture. A field that mounts
 * or shows after the tap (a new deck's Compose line, which waits for Compose to report the empty doc) can take the
 * caret, but not the keyboard: the owner saw it on a real iPhone (#3833, issue #3879: "keyboard shouldn't need a
 * tap"). So the tap focuses this stand-in at once, a transparent text field that is already on screen, and the real
 * field takes the focus from it later. iOS keeps the keyboard up when focus moves from one text field to another,
 * which is what a programmatic move to a field mounted later relies on.
 *
 * Only on a coarse pointer: a desktop has no on-screen keyboard, and a key typed before the real field is ready would
 * land in the stand-in. The stand-in removes itself when it loses focus, so a release that never comes (the field never
 * mounts) leaves nothing behind once the person taps elsewhere.
 */
export function holdKeyboard(): (() => void) | null {
	if (typeof document === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return null;
	const el = document.createElement('textarea');
	el.setAttribute('aria-hidden', 'true');
	el.setAttribute('data-keyboard-hold', '');
	el.tabIndex = -1;
	el.autocomplete = 'off';
	// On screen, in the visual viewport, and 16px: iOS will not focus a field that is hidden or off screen, and zooms the
	// page to a field smaller than 16px.
	el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;pointer-events:none;z-index:-1;';
	const release = () => {
		el.removeEventListener('blur', release);
		el.remove();
	};
	el.addEventListener('blur', release);
	document.body.appendChild(el);
	el.focus({ preventScroll: true });
	return release;
}

