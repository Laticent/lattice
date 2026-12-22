/**
 * THE DRAWER AND DIALOG PROBE, run INSIDE /proto/sheet/ (a page that cannot scroll, like the Studio's) and
 * /proto/sheet-page/ (an ordinary long page) by WebDriver (run.mjs, PROBE=sheet-fit) on Mobile Safari in the iOS
 * Simulator, for #4421. Safari's bottom toolbar, the safe area, the visual viewport and a coarse pointer are real here,
 * which no desktop engine reproduces. The Simulator cannot raise a keyboard (engineering/gotchas/studio-playground.md),
 * so "focus" is a field focused by script with no keyboard: what a person sees after closing the keyboard with the field
 * still focused. Everything that needs the keyboard up stays UNVERIFIED on the card.
 *
 * `latticeSheetFitProbe(step)` resolves to a plain JSON result for one step; the steps share `window.__sfp`:
 *   'prepare'      — scroll a long page to 600px (200px before the swipe) and note where a row sits;
 *   'open'         — open the drawer with a tap's click: nothing focused, the page held still and not pinned, the backdrop covering the screen, the drawer full width on
 *                    the visible bottom with rounded top corners;
 *   'focus'        — focus the field: one ring (no outline around the field's own ring), the page still held (and pinned on a
 *                    long page, left alone on a page that cannot scroll);
 *   'blur'         — let the field go: back on the visible bottom;
 *   'close'        — Escape: the drawer gone, the page back where it was, unpinned;
 *   'reopen'       — open again: the same place to the pixel, nothing focused;
 *   'swipe-target' — the point run.mjs drags down from (a real touch, through WebDriver actions);
 *   'swipe-saw'    — whether the page saw the finger go down at all;
 *   'swiped'       — the finger went down on the drawer, and the drawer closed after the drag;
 *   'dialog-open', 'dialog-focus', 'dialog-close' — the same for the dialog, a card centered in the visible area.
 * Plain browser JS on purpose: WebDriver's execute-script sends source text, not a module.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
async function latticeSheetFitProbe(step) {
	const state = (window.__sfp ??= {});
	const result = { ua: navigator.userAgent, width: innerWidth, step, steps: [], ok: false };
	const check = (name, pass, detail) => {
		result.steps.push({ name: `${location.pathname} ${step}: ${name}`, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
	};
	const frames = (n) =>
		new Promise((r) => {
			const go = (k) => (k <= 0 ? r() : requestAnimationFrame(() => go(k - 1)));
			go(n);
		});
	/** The first truthy `test()`, checked once a frame, or a timeout naming `what`. */
	const until = async (what, test, ms = 20000) => {
		const deadline = performance.now() + ms;
		let found = test();
		while (!found && performance.now() < deadline) {
			await frames(1);
			found = test();
		}
		if (!found) throw new Error(`timed out waiting for ${what}`);
		return found;
	};
	const q = (sel) => document.querySelector(sel);
	const drawer = () => q('[data-proof=sheet]');
	const dialog = () => q('[data-proof=dialog]');
	const scrolls = getComputedStyle(document.documentElement).overflowY !== 'hidden';
	/** A row (long page) or the app shell (the Studio-like page): what must not move under an open overlay. */
	const ref = () => (q('[data-proof-row]:nth-of-type(14)') || q('[data-proof-host]')).getBoundingClientRect().top;
	/** Wait until `box()` stops moving for 10 frames: its glide has settled. */
	const still = async (box) => {
		let last = '';
		let same = 0;
		await until('the box to settle', () => {
			const r = box()?.getBoundingClientRect();
			const now = r ? `${Math.round(r.top)},${Math.round(r.bottom)},${Math.round(r.left)},${Math.round(r.right)}` : 'none';
			same = now === last ? same + 1 : 0;
			last = now;
			return same >= 10;
		});
	};
	const visible = () => {
		const vv = window.visualViewport;
		return { top: vv ? vv.offsetTop : 0, bottom: vv ? vv.offsetTop + vv.height : innerHeight, height: vv ? vv.height : innerHeight };
	};
	const rect = (el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
	};
	const typing = () => document.activeElement?.matches?.('input, textarea, [contenteditable]');
	const held = (what) => {
		check(`${what}: the page behind did not move`, Math.abs(ref() - state.refTop) <= 1, `row at ${ref()}, was ${state.refTop}`);
		check(`${what}: the layout viewport did not shrink`, innerHeight === state.innerHeight, `${innerHeight}, was ${state.innerHeight}`);
	};
	const pinned = () => getComputedStyle(document.body).position === 'fixed';
	const scrimCovers = (slot) => {
		const s = rect(q(`[data-slot=${slot}]`));
		const v = visible();
		check('the backdrop covers the whole screen', s.top <= 0 && s.left <= 0 && s.right >= innerWidth - 0.5 && s.bottom >= Math.max(innerHeight, v.bottom) - 0.5, JSON.stringify(s));
	};
	const oneRing = (field, atRest) => {
		const cs = getComputedStyle(field);
		const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
		check('one focus ring: the field draws its own, with no outline around it', !outline && cs.boxShadow !== atRest, `outline ${cs.outlineStyle} ${cs.outlineWidth}; shadow ${cs.boxShadow === atRest ? 'the same as at rest' : 'changed on focus'}`);
	};
	const pressEscape = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	const drawerChecks = (r) => {
		const v = visible();
		check('stands on the visible bottom', Math.abs(r.bottom - v.bottom) <= 2, `bottom ${r.bottom}, visible bottom ${v.bottom}`);
		check('spans the width', r.left === 0 && Math.abs(r.right - innerWidth) <= 1, `${r.left}–${r.right} of ${innerWidth}`);
	};
	/** What every open shares: no field focused, the page held and not pinned, the backdrop covering. */
	const openChecks = (scrim) => {
		check('nothing typed into on open: the keyboard waits for a tap', !typing(), document.activeElement?.getAttribute('data-slot') || document.activeElement?.tagName);
		const ring = getComputedStyle(document.activeElement);
		check('no ring around the surface itself', ring.outlineStyle === 'none' || parseFloat(ring.outlineWidth) === 0, `outline ${ring.outlineStyle} ${ring.outlineWidth}`);
		held('open');
		check('not pinned before anyone types', !pinned(), getComputedStyle(document.body).position);
		scrimCovers(scrim);
	};
	const focusChecks = async (slot, box) => {
		const field = q(`[data-proof=${slot}]`);
		// The field has a small shadow at rest, so its ring shows as a CHANGE of shadow.
		const atRest = getComputedStyle(field).boxShadow;
		field.focus();
		await until('the field to take focus', () => document.activeElement === field);
		if (scrolls) await until('the page pin (it loads on demand)', pinned, 5000).catch(() => {});
		await still(box);
		oneRing(field, atRest);
		held('focus');
		check(scrolls ? 'the long page is pinned' : 'a page that cannot scroll is left alone (no pin)', pinned() === scrolls, getComputedStyle(document.body).position);
	};
	const openWith = async (opener, box) => {
		const button = await until('the hydrated opener', () => q(`[data-proof=${opener}][data-ready]`), 60000);
		// A tap, as a person opens it: a touch pointerdown, then the click. (A bare click would leave the probe's own Escape
		// as the last input, and a sheet opened by keyboard focuses its field, as it should for a hardware keyboard.)
		button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
		button.click();
		await until('the box', box);
		await still(box);
	};
	const STEPS = {
		async prepare() {
			if (scrolls) {
				// Less before the swipe, so that run.mjs can take the scroll off its aim and still touch the screen.
				const top = state.first ? 200 : 600;
				window.scrollTo(0, top);
				await until('the scroll', () => Math.abs(scrollY - top) <= 1);
			}
			await frames(5);
			Object.assign(state, { scrollY, refTop: ref(), innerHeight });
			check('ready', true, `scrollY ${scrollY}, row at ${state.refTop}, innerHeight ${innerHeight}, page scrolls: ${scrolls}`);
		},
		async open() {
			await openWith('open-sheet', drawer);
			const r = rect(drawer());
			result.geometry = { drawer: r, visible: visible(), innerHeight, scrollY };
			openChecks('sheet-overlay');
			drawerChecks(r);
			check('rounded top corners', parseFloat(getComputedStyle(drawer()).borderTopLeftRadius) >= 12, getComputedStyle(drawer()).borderTopLeftRadius);
			return r;
		},
		async reopen() {
			const r = await STEPS.open();
			check('lands where it did the first time', ['top', 'bottom', 'left', 'right'].every((k) => Math.abs(r[k] - state.first[k]) <= 1), `${JSON.stringify(r)} vs ${JSON.stringify(state.first)}`);
		},
		async focus() {
			await focusChecks('field', drawer);
			result.geometry = { drawer: rect(drawer()), visible: visible() };
			drawerChecks(rect(drawer()));
		},
		async blur() {
			q('[data-proof=field]').blur();
			await still(drawer);
			drawerChecks(rect(drawer()));
		},
		async close() {
			pressEscape();
			await until('the box to close', () => !drawer() && !dialog());
			await until('the page to come back', () => !pinned() && Math.abs(scrollY - state.scrollY) <= 1, 5000).catch(() => {});
			check('the page is back where it was', Math.abs(scrollY - state.scrollY) <= 1 && Math.abs(ref() - state.refTop) <= 1, `scrollY ${scrollY} (was ${state.scrollY}), row at ${ref()}`);
			check('unpinned', !pinned(), getComputedStyle(document.body).position);
		},
		async 'swipe-target'() {
			const r = rect(drawer());
			result.point = { x: Math.round((r.left + r.right) / 2), y: Math.round(r.top + 20) };
			state.point = result.point;
			result.scrollY = scrollY;
			check('a point on the drawer to drag from', true, JSON.stringify(result.point));
			// What the page saw of the drag, for a drag that does not close the drawer: where it landed, and what ended it.
			const saw = (state.saw = []);
			for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchmove']) {
				document.addEventListener(
					type,
					(e) => {
						const at = e.touches?.[0] ?? e;
						if (saw.length < 14) saw.push(`${type} ${Math.round(at.clientX)},${Math.round(at.clientY)}${type === 'touchmove' ? ` cancelable ${e.cancelable}` : ''}${type === 'pointerdown' ? ` on ${e.target.closest?.('[data-slot]')?.dataset.slot ?? e.target.tagName}` : ''}`);
					},
					{ capture: true, passive: true },
				);
			}
		},
		async 'swipe-saw'() {
			result.landed = (state.saw ?? []).length > 0;
			check('asked the page whether it saw the finger', true, String(result.landed));
		},
		async swiped() {
			const down = (state.saw ?? []).find((e) => e.startsWith('pointerdown'));
			check('the finger went down on the drawer', down?.startsWith(`pointerdown ${state.point.x},${state.point.y} on sheet-`), down ?? 'the page saw no touch');
			const closed = await until('the drawer to close after the drag', () => !drawer(), 5000).then(() => true, () => false);
			check('a downward swipe closes the drawer', closed, `${closed ? '' : 'still open 5 s after the drag; '}scrollY ${scrollY}; ${(state.saw ?? []).join('; ')}`);
		},
		async 'dialog-open'() {
			await openWith('open-dialog', dialog);
			const r = rect(dialog());
			const v = visible();
			result.geometry = { dialog: r, visible: v, innerHeight, scrollY };
			openChecks('dialog-overlay');
			check('a card centered in the visible area', Math.abs(r.top - v.top - (v.bottom - r.bottom)) <= 2, `${r.top - v.top} above, ${v.bottom - r.bottom} below`);
			check('16px from the sides', Math.abs(r.left - 16) <= 1 && Math.abs(innerWidth - r.right - 16) <= 1, `${r.left} / ${innerWidth - r.right}`);
		},
		'dialog-focus': () => focusChecks('dialog-field', dialog),
		'dialog-close': () => STEPS.close(),
	};
	try {
		if (!STEPS[step]) throw new Error(`unknown step ${step}`);
		const r = await STEPS[step]();
		if (step === 'open') state.first = r;
		result.ok = result.steps.every((s) => s.pass);
	} catch (e) {
		result.error = String(e);
	}
	return result;
}
