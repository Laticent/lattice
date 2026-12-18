/**
 * THE MENU-OPEN PROBE, run INSIDE the Studio page by WebDriver (run.mjs, PROBE=menu-open) on Mobile Safari in the iOS
 * Simulator, and by the Playwright self-test (probe.selftest.mjs) on WebKit. It answers one question: does the ☰
 * "More controls" menu, opened the moment its live trigger exists on a FIRST VISIT, show its Library row and stay open?
 *
 * #4153's import probe opened it at that moment on the iPad Pro 13-inch (1032 px) and waited 30 s for a Library row that
 * never showed (harness #1 on 6805f27); a second opening found it. This probe opens it the same way and keeps a timeline
 * of every change it can see for 30 s (the trigger, its aria-expanded, the menu, the Library row and why it is not live,
 * focus, dialogs, the menu chunk), so a failure says what happened instead of only that it did.
 *
 * The file defines one global, `latticeMenuOpenProbe()`, which resolves to a plain JSON result. Plain browser JS on
 * purpose: WebDriver's execute-script sends source text, not a module.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script and Playwright's addScriptTag
async function latticeMenuOpenProbe({ watchMs = 30000, holdMs = 3000, withinMs = 5000 } = {}) {
	const result = { ua: navigator.userAgent, width: innerWidth, steps: [], ok: false, timeline: [] };
	const step = (name, pass, detail) => {
		result.steps.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	const frame = () => new Promise((r) => requestAnimationFrame(r));
	const until = async (what, test, ms = 20000) => {
		const t0 = performance.now();
		for (;;) {
			const v = test();
			if (v) return v;
			if (performance.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
			await frame();
		}
	};
	// The pre-paint skeleton (#studio-ssr-shell) draws an inert copy of the trigger; only live ones count.
	const why = (el) => {
		if (!el) return 'none';
		if (el.closest('[inert]')) return 'inert';
		if (el.closest('[aria-hidden="true"]')) return 'aria-hidden';
		if (!el.getClientRects().length) return 'no-box';
		if (getComputedStyle(el).visibility === 'hidden') return 'invisible';
		return 'live';
	};
	const triggers = () => [...document.querySelectorAll('button[aria-label="More controls"]')];
	const liveTrigger = () => triggers().find((b) => why(b) === 'live');
	const libraryRow = () => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim().startsWith('Library'));
	const label = (el) => {
		if (!el || el === document.body) return 'body';
		const name = el.getAttribute?.('aria-label') || el.getAttribute?.('role') || el.tagName.toLowerCase();
		return el.closest?.('[role="menu"]') ? `menu>${name}` : name;
	};
	// The Studio loads more than the default 250 resources, so a full buffer would hide the menu's chunk.
	performance.setResourceTimingBufferSize?.(5000);
	const t0 = performance.now();
	const at = () => Math.round(performance.now() - t0);
	const note = (s) => result.timeline.push(`${at()} ${s}`);
	try {
		await until("the Studio's first render", () => window.__latticeRenderMetrics, 150000);
		const trigger = await until('the live More controls trigger', liveTrigger, 60000);
		note(`trigger live (skeleton ${document.getElementById('studio-ssr-shell') ? 'still up' : 'gone'})`);

		// What the page does while the menu is meant to be open.
		const off = [];
		const on = (target, type, fn) => {
			target.addEventListener(type, fn, true);
			off.push(() => target.removeEventListener(type, fn, true));
		};
		on(document, 'focusin', (e) => note(`focusin ${label(e.target)}`));
		on(document, 'pointerdown', (e) => note(`pointerdown ${label(e.target)}${e.isTrusted ? '' : ' (script)'}`));
		on(document, 'keydown', (e) => note(`keydown ${e.key} on ${label(e.target)}${e.isTrusted ? '' : ' (script)'}`));
		on(window, 'resize', () => note(`resize ${innerWidth}x${innerHeight}`));
		on(window, 'blur', () => note('window blur'));
		on(document, 'visibilitychange', () => note(`visibility ${document.visibilityState}`));
		const mo = new MutationObserver((ms) => {
			for (const m of ms) {
				for (const n of m.addedNodes) if (n.nodeType === 1 && n.querySelector?.('[role="dialog"],[role="alertdialog"]')) note(`dialog added: ${(n.textContent || '').trim().slice(0, 40)}`);
				for (const n of m.removedNodes) if (n.nodeType === 1 && (n === trigger || n.contains?.(trigger))) note('trigger removed from the page');
			}
		});
		mo.observe(document.body, { subtree: true, childList: true });
		off.push(() => mo.disconnect());

		// Open it the way #4153's import probe and library-probe.js do: a Radix trigger opens on pointerdown or the keyboard.
		note('open: pointerdown');
		const openAt = at();
		trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }));
		await frame();
		await frame();
		if (trigger.getAttribute('aria-expanded') !== 'true') {
			note('open: not expanded after two frames, Enter');
			trigger.focus();
			trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
		}

		let last = '';
		let lastFrame = performance.now();
		let openedAt = null;
		let closedAfterOpen = null;
		const chunk = () => {
			const r = performance.getEntriesByType('resource').find((e) => /StudioMenuBody/.test(e.name));
			return r ? `${Math.round(r.startTime - t0)}..${Math.round(r.responseEnd - t0)}` : 'no';
		};
		const end = performance.now() + watchMs;
		while (performance.now() < end) {
			const now = liveTrigger();
			const row = libraryRow();
			const state = [
				// The open menu marks the rest of the page aria-hidden (Radix), the trigger with it, so read the trigger itself.
				`trigger=${trigger.isConnected ? 'same' : now ? 'NEW' : 'gone'}`,
				`expanded=${(trigger.isConnected ? trigger : now || trigger).getAttribute('aria-expanded')}`,
				`menu=${document.querySelector('[role="menu"]') ? 'up' : 'none'}`,
				`library=${why(row)}`,
				`chunk=${chunk()}`,
				`focus=${label(document.activeElement)}`,
			].join(' ');
			// A long gap between frames is the main thread held by other work, not the menu's own load.
			const gap = performance.now() - lastFrame;
			if (gap > 250) note(`no frame for ${Math.round(gap)} ms`);
			lastFrame = performance.now();
			if (state !== last) {
				note(state);
				last = state;
			}
			const open = why(row) === 'live';
			if (open && openedAt === null) openedAt = at();
			if (!open && openedAt !== null && closedAfterOpen === null) closedAfterOpen = at();
			if (openedAt !== null && closedAfterOpen === null && at() - openedAt >= holdMs) break;
			await frame();
		}
		for (const f of off) f();

		step('the menu shows its Library row', openedAt !== null, openedAt === null ? `not in ${watchMs} ms; timeline: ${result.timeline.join(' | ')}` : `${openedAt - openAt} ms after the open`);
		// The lazy menu took 15.7 s and once over 30 s here (#4169); shipped with the shell it takes under 1 s.
		step(`the menu opens within ${withinMs} ms of the tap`, openedAt - openAt <= withinMs, openedAt - openAt <= withinMs ? `${openedAt - openAt} ms` : `${openedAt - openAt} ms; timeline: ${result.timeline.join(' | ')}`);
		step(`the menu stays open (${holdMs} ms)`, closedAfterOpen === null, closedAfterOpen === null ? 'held' : `closed at ${closedAfterOpen} ms; timeline: ${result.timeline.join(' | ')}`);
		result.ok = true;
	} catch (e) {
		result.error = String(e?.message || e);
	}
	return result;
}
