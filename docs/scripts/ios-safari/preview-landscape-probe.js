/**
 * THE EDITING PREVIEW ON AN iPAD TURNED SIDEWAYS (PROBE=preview-landscape). The owner's iPad in landscape showed the Studio's
 * live preview at about 1.43:1 instead of the deck's 16:9, its right edge cut off, on main and on #3898 (2026-12-06). run.mjs
 * turns the simulator, then reads the box three times: after the turn, after an edit, and after Safari has been sent to the
 * background and brought back (the owner's steps). Plain browser JS defining globals, as the other probes are: WebDriver's
 * execute-script sends source text, not a module.
 */

/**
 * Where the preview's slide is, and how much of it shows. `frame` is the live iframe's box, `pane` the preview pane's, and
 * `shown` the part of the frame no ancestor clips (each ancestor whose `overflow` is not `visible` cuts it to its own box).
 * `section` is the slide the frame holds, in the frame's own CSS px, so its ratio is the deck's, whatever the scale.
 */
globalThis.latticePreviewBox = function latticePreviewBox() {
	const fig = document.querySelector('[aria-label="Live deck preview"]');
	const fr = fig?.querySelector('iframe.live');
	const pane = document.querySelector('#studio-pane-preview') || fig?.parentElement || null;
	const box = (e) => {
		if (!e) return null;
		const b = e.getBoundingClientRect();
		return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) };
	};
	const frame = box(fr);
	let shown = frame && { ...frame };
	for (let a = fr?.parentElement; shown && a && a !== document.documentElement; a = a.parentElement) {
		const cs = getComputedStyle(a);
		if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
		const c = box(a);
		const x = Math.max(shown.x, c.x);
		const y = Math.max(shown.y, c.y);
		const r = Math.min(shown.r, c.r);
		const b = Math.min(shown.b, c.b);
		shown = { x, y, r, b, w: Math.max(0, r - x), h: Math.max(0, b - y) };
	}
	const r = Math.min(shown?.r ?? 0, innerWidth);
	if (shown) shown = { ...shown, r, w: Math.max(0, r - shown.x) };
	let section = null;
	try {
		section = box(fr?.contentDocument?.querySelector('section'));
	} catch {}
	return {
		inner: [innerWidth, innerHeight],
		vv: window.visualViewport ? [Math.round(visualViewport.width), Math.round(visualViewport.height), visualViewport.scale] : null,
		dpr: devicePixelRatio,
		pane: box(pane),
		frame,
		shown,
		section,
		ratio: frame && frame.h ? +(frame.w / frame.h).toFixed(3) : null,
		transform: fr?.style.transform || '',
		heading: (() => {
			try {
				return fr?.contentDocument?.querySelector('section h1, section h2')?.textContent?.trim() || '';
			} catch {
				return '';
			}
		})(),
	};
};

/**
 * An edit typed into the deck source, the way a person's keyboard does: the editor is focused, the caret put at the end, and
 * the text inserted with `insertText`, which CodeMirror reads from `beforeinput` like a keystroke. Resolves with the text
 * the editor holds afterwards, so the caller can tell the edit landed.
 */
globalThis.latticePreviewEdit = async function latticePreviewEdit(text) {
	const ed = await globalThis.latticeShowDeckEditor();
	ed.focus();
	const sel = getSelection();
	sel.selectAllChildren(ed);
	sel.collapseToEnd();
	document.execCommand('insertText', false, text);
	return { has: ed.textContent.includes(text.trim()), length: ed.textContent.length };
};
