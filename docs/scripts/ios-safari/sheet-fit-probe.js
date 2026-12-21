/**
 * THE SHEET FIT PROBE, run INSIDE /proto/sheet/ by WebDriver (run.mjs, PROBE=sheet-fit) on Mobile Safari in the iOS
 * Simulator. It reads where the kit's plain bottom sheet lands against Safari's own visible area, the measurement the
 * owner's iPhone check of #4421 asked for (claim 13): Safari's bottom toolbar, the safe area and the visual viewport are
 * real here, which no desktop engine reproduces. The Simulator cannot raise a keyboard (engineering/gotchas/
 * studio-playground.md), so the focused state is the one a person sees after closing the keyboard with the field still
 * focused; the keyboard-up state is read from the owner's screenshot of the page's own readout.
 *
 * `latticeSheetFitProbe(step)` resolves to a plain JSON result for one step:
 *   'open'  — open the sheet with no field focused (the page is loaded with ?nofocus) and read it at rest;
 *   'focus' — focus the field by script (no keyboard in the Simulator) and read the floating card;
 *   'blur'  — let the field go and read it back at rest.
 * Each read waits for the sheet's glide to settle. Plain browser JS on purpose: WebDriver's execute-script sends source
 * text, not a module.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
async function latticeSheetFitProbe(step) {
	const result = { ua: navigator.userAgent, width: innerWidth, step, steps: [], ok: false };
	const check = (name, pass, detail) => {
		result.steps.push({ name: `${step}: ${name}`, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
	};
	const frames = (n) => new Promise((r) => {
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
	const sheet = () => document.querySelector('[data-proof=sheet]');
	const field = () => document.querySelector('[data-proof=field]');
	/** Wait until the sheet's box stops moving for 10 frames: the glide has settled. */
	const still = async () => {
		let last = '';
		let same = 0;
		await until('the sheet to settle', () => {
			const r = sheet()?.getBoundingClientRect();
			const now = r ? `${Math.round(r.top)},${Math.round(r.bottom)},${Math.round(r.left)},${Math.round(r.right)}` : 'none';
			same = now === last ? same + 1 : 0;
			last = now;
			return same >= 10;
		});
	};
	/** Safari's numbers and the sheet's place, in layout-viewport coordinates. */
	const read = () => {
		const vv = window.visualViewport;
		const probe = document.createElement('div');
		probe.style.cssText =
			'position:fixed;left:0;top:0;width:1px;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom) 0;height:100dvh';
		document.body.append(probe);
		const cs = getComputedStyle(probe);
		const units = {};
		for (const u of ['dvh', 'svh', 'lvh']) {
			probe.style.height = `100${u}`;
			units[u] = Math.round(probe.getBoundingClientRect().height);
		}
		const safe = { top: parseFloat(cs.paddingTop), bottom: parseFloat(cs.paddingBottom) };
		probe.remove();
		const s = sheet()?.getBoundingClientRect();
		const f = field()?.getBoundingClientRect();
		const root = getComputedStyle(document.documentElement);
		const visible = { top: vv ? vv.offsetTop : 0, height: vv ? vv.height : innerHeight };
		return {
			layout: { width: innerWidth, height: innerHeight, client: document.documentElement.clientHeight },
			screen: { width: screen.width, height: screen.height, availHeight: screen.availHeight },
			visible,
			scrollY,
			units,
			safe,
			vars: { kb: root.getPropertyValue('--kb').trim(), vvh: root.getPropertyValue('--vvh').trim(), vvTop: root.getPropertyValue('--vv-top').trim() },
			sheet: s && { top: s.top, bottom: s.bottom, left: s.left, right: s.right },
			field: f && { top: f.top, bottom: f.bottom },
			focused: document.activeElement === field(),
		};
	};
	try {
		if (step === 'open') {
			const opener = await until('the hydrated opener', () => document.querySelector('[data-proof=open-sheet][data-ready]'), 60000);
			opener.click();
			await until('the sheet', () => sheet());
			await still();
			const g = read();
			result.geometry = g;
			const visBottom = g.visible.top + g.visible.height;
			check('not focused', !g.focused, document.activeElement?.id || 'none');
			check('stands on the visible bottom', Math.abs(g.sheet.bottom - visBottom) <= 2, `sheet bottom ${g.sheet.bottom}, visible bottom ${visBottom}`);
			check('spans the width', g.sheet.left === 0 && Math.abs(g.sheet.right - g.layout.width) <= 1, `${g.sheet.left}–${g.sheet.right} of ${g.layout.width}`);
			check('its last row keeps 16px from the bottom', visBottom - g.field.bottom >= 15, `${visBottom - g.field.bottom}px`);
		} else if (step === 'focus') {
			field().focus();
			await until('the field to take focus', () => document.activeElement === field());
			await still();
			const g = read();
			result.geometry = g;
			const visBottom = g.visible.top + g.visible.height;
			const above = g.sheet.top - g.visible.top;
			const below = visBottom - g.sheet.bottom;
			check('centered in the visible area', Math.abs(above - below) <= 3, `room above ${above}, below ${below}`);
			check('room at both sides, the same on each', g.sheet.left >= 15 && Math.abs(g.sheet.left - (g.layout.width - g.sheet.right)) <= 1, `left ${g.sheet.left}, right ${g.layout.width - g.sheet.right}`);
			check('never past the visible bottom', below >= 15, `${below}px`);
		} else if (step === 'blur') {
			field().blur();
			await until('the field to let go', () => document.activeElement !== field());
			await still();
			const g = read();
			result.geometry = g;
			const visBottom = g.visible.top + g.visible.height;
			check('back on the visible bottom', Math.abs(g.sheet.bottom - visBottom) <= 2, `sheet bottom ${g.sheet.bottom}, visible bottom ${visBottom}`);
		} else {
			throw new Error(`unknown step ${step}`);
		}
		result.ok = result.steps.every((s) => s.pass);
	} catch (e) {
		result.error = String(e);
	}
	return result;
}
