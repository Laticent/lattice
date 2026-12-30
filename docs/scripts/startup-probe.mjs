// THE STUDIO STARTUP PROBE: when is the CORRECT slide on screen, unobstructed, and the workspace usable? (#3644 E0/E1)
//
// `installStartupProbe` is injected into the Studio page before navigation (startup-bench.mjs passes its source to
// `addInitScript`), so it must stay SELF-CONTAINED: no imports, no closure over this module. It runs a requestAnimationFrame
// loop in the top document and stamps each milestone once, in `performance.now()` time (milliseconds since navigation start,
// one monotonic clock for every milestone and every long task):
//
//   host       the live preview host (`[aria-label="Live deck preview"]`) is in the DOM
//   iframe     its `iframe.live` exists
//   dom        the frame holds a `.feybon` document (any slide: the existing bench's "first slide")
//   correct    the frame holds the EXPECTED slide, from the newest render: the expected heading, the expected slide index
//              (`__feybonShownSlide`), no document still loading (`__feybonPendingLoad`), the newest render done
//              (`data-feybon-gate` 6) and the document in the frame written by that newest render (`__feybonShownGen`)
//   gate       ...and the frame's font gate has opened (`__feybonFontsSettled`, lib/core/preview-font-gate.mjs). The gate
//              opens on its 1.5 s backstop too, so `gate` alone does not prove the faces are in
//   fonts      ...and `document.fonts.status` is `loaded` in the frame
//   clear      ...and a reader can SEE it: the frame and every ancestor, in both documents, are visible with an opacity
//              product of at least 0.99, the frame sits in the viewport, and a hit test at five points finds the frame
//              itself (no loader, shell or panel over it). Held for two consecutive animation frames at the same box
//   seen       a reader can see the expected slide, whoever drew it: the live frame (`clear`), or the copy the shell paints
//              before the app loads (`#ssr-slidebox iframe.ssr-saved-slide`, saved-slide.ts), by the same visibility
//              chain, fully faded in. Read off styles, not a hit test: the shell is `inert`, which hit tests skip.
//              For the copy, the slide is known by its title, and neither its fonts nor a panel over it is checked
//   workspace  ...and the editor takes input and the controls are hit-testable (desktop: the active editor, Next slide,
//              Present, Share; phone: the Preview and Compose buttons in the bottom bar)
//
// `window.__feybonPreviewReady(cfg)` is the same check, callable once, so a test can hand it a constructed state and prove
// each invalid one fails (test/integration/invariants/startup-probe.test.js). Long tasks come from a buffered PerformanceObserver.
//
// The loop costs main-thread time: `getComputedStyle` walks, and hit tests that force layout once the frame holds the right
// slide. It is the same for every build it measures, and it stops one second after `workspace`.

/** @param {{ title?: string | null, slideIndex?: number | null, editor?: string | null, controls?: string[], autostart?: boolean, afterMs?: number, giveUpMs?: number }} cfg */
export function installStartupProbe(cfg) {
	if (window.top !== window) return;
	const HOST = '[aria-label="Live deck preview"]';
	const MIN_OPACITY = 0.99;
	const desc = (el) => (el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : 'nothing');

	// Visible from `el` up to its document's root: displayed, not visibility:hidden, and the product of opacities >= MIN.
	function shownChain(el, win) {
		let op = 1;
		for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
			const cs = win.getComputedStyle(n);
			if (cs.display === 'none') return { ok: false, why: 'display:none on ' + desc(n) };
			op *= Number(cs.opacity);
			if (op < MIN_OPACITY) return { ok: false, why: 'opacity ' + op.toFixed(2) + ' at ' + desc(n) };
		}
		if (win.getComputedStyle(el).visibility !== 'visible') return { ok: false, why: 'visibility hidden on ' + desc(el) };
		return { ok: true };
	}

	const forceHits = new CSSStyleSheet();
	forceHits.replaceSync('*{pointer-events:auto!important}');
	const clear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
	// Whether an element puts pixels on the screen: visible, not faded out, and with something of its own to draw.
	function paints(el) {
		let op = 1;
		for (let n = el; n && n.nodeType === 1; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
		const cs = getComputedStyle(el);
		if (op < 0.01 || cs.visibility !== 'visible') return false;
		if (/^(IMG|SVG|CANVAS|VIDEO|IFRAME|svg)$/.test(el.tagName)) return true;
		if (!clear(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true;
		if (['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs['border' + s + 'Width']) > 0 && !clear(cs['border' + s + 'Color']))) return true;
		return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
	}

	// The control or editor is laid out, enabled, and a hit test at its center lands on it (or inside it).
	function usable(el) {
		if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
		// The part of it on screen: an editor's box runs far below the viewport.
		const r = el.getBoundingClientRect();
		const l = Math.max(0, r.left);
		const t = Math.max(0, r.top);
		const rt = Math.min(innerWidth, r.right);
		const b = Math.min(innerHeight, r.bottom);
		if (rt - l < 1 || b - t < 1) return false;
		const x = (l + rt) / 2;
		const y = (t + b) / 2;
		const hit = document.elementFromPoint(x, y);
		return !!hit && (hit === el || el.contains(hit));
	}

	/**
	 * One reading of the preview. Every stage is reported, so a run that never gets `clear` says why.
	 * @returns {{ host: boolean, iframe: boolean, dom: boolean, correct: boolean, gate: boolean, fonts: boolean, clear: boolean, rect: string | null, why: string }}
	 */
	function previewReady(c) {
		const out = { host: false, iframe: false, dom: false, correct: false, gate: false, fonts: false, clear: false, rect: null, why: '' };
		const host = document.querySelector(HOST);
		if (!host) return { ...out, why: 'no host' };
		out.host = true;
		const fr = host.querySelector('iframe.live');
		if (!fr) return { ...out, why: 'no frame' };
		out.iframe = true;
		let d = null;
		let w = null;
		try {
			d = fr.contentDocument;
			w = fr.contentWindow;
		} catch {
			return { ...out, why: 'frame unreadable' };
		}
		const root = d?.querySelector('.feybon');
		if (!root) return { ...out, why: 'no .feybon in frame' };
		out.dom = true;
		// CORRECT: the expected slide, written by the newest render, with nothing newer still on its way.
		const section = root.querySelector('section') || root;
		const text = (section.textContent || '').replace(/\s+/g, ' ');
		if (c.title && !text.includes(c.title)) return { ...out, why: 'wrong slide: no "' + c.title + '"' };
		const shown = host.__feybonShownSlide;
		if (c.slideIndex != null && shown && shown.index !== c.slideIndex) return { ...out, why: 'wrong slide index ' + shown.index };
		if (host.__feybonPendingLoad) return { ...out, why: 'a document is still loading' };
		const gateStep = host.getAttribute('data-feybon-gate');
		if (gateStep != null && gateStep !== '6') return { ...out, why: 'newest render at gate step ' + gateStep };
		if (typeof host.__feybonRenderGen === 'number' && typeof host.__feybonShownGen === 'number' && host.__feybonShownGen !== host.__feybonRenderGen)
			return { ...out, why: 'stale: frame holds render ' + host.__feybonShownGen + ' of ' + host.__feybonRenderGen };
		out.correct = true;
		// FONTS: the gate's own flag, then the document's faces.
		if (w && w.__feybonFontsSettled === false) return { ...out, why: 'font gate closed' };
		out.gate = true;
		if (d.fonts && d.fonts.status !== 'loaded') return { ...out, why: 'fonts ' + d.fonts.status };
		out.fonts = true;
		// CLEAR: visible in both documents, in the viewport, and nothing over it.
		const outer = shownChain(fr, window);
		if (!outer.ok) return { ...out, why: outer.why };
		const inner = shownChain(section, w);
		if (!inner.ok) return { ...out, why: 'in frame: ' + inner.why };
		const r = fr.getBoundingClientRect();
		const left = Math.max(0, r.left);
		const top = Math.max(0, r.top);
		const right = Math.min(innerWidth, r.right);
		const bottom = Math.min(innerHeight, r.bottom);
		if (right - left < 8 || bottom - top < 8) return { ...out, why: 'frame off screen' };
		out.rect = [left, top, right, bottom].map(Math.round).join(',');
		const pts = [
			[0.5, 0.5],
			[0.2, 0.2],
			[0.8, 0.2],
			[0.2, 0.8],
			[0.8, 0.8],
		];
		// The Studio's preview is `pointer-events: none` (its frame, slot, host and pane), and so may be a loader drawn over it,
		// and a hit test skips both. So the test runs with pointer events forced on, through a constructed sheet (no DOM
		// mutation for the page's observers to see), and an element above the frame counts as covering it only if it PAINTS:
		// a transparent wrapper does not hide the slide, a background, border, shadow, image or text does.
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, forceHits];
		try {
			for (const [fx, fy] of pts) {
				const stack = document.elementsFromPoint(left + (right - left) * fx, top + (bottom - top) * fy);
				for (const el of stack) {
					if (el === fr) break;
					if (el.contains(fr)) continue;
					if (paints(el)) return { ...out, why: 'covered by ' + desc(el) };
				}
				if (!stack.includes(fr)) return { ...out, why: 'frame not hit' };
			}
		} finally {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== forceHits);
		}
		out.clear = true;
		return out;
	}
	window.__feybonPreviewReady = previewReady;

	// The copy the shell paints before the app loads: the expected slide, fully faded in, in the viewport. No hit test: the
	// shell is `inert`, which a hit test skips, so one could never pass, and its forced style pass on every frame of the
	// wait slowed the app it was timing by 2.4 s on the phone profile.
	function copySeen(c) {
		const fr = document.querySelector('#ssr-slidebox iframe.ssr-saved-slide');
		if (!fr || !shownChain(fr, window).ok) return false;
		const text = (fr.contentDocument?.querySelector('.feybon section')?.textContent || '').replace(/\s+/g, ' ');
		const r = fr.getBoundingClientRect();
		return !!text && (!c.title || text.includes(c.title)) && r.width >= 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
	}

	// '' when the workspace is usable, else what is not yet.
	function workspaceReady(c) {
		if (c.editor) {
			const ed = document.querySelector(c.editor);
			if (!ed || !usable(ed)) return 'editor not usable';
		}
		for (const name of c.controls || []) {
			// Never the painted shell's copy: it is drawn before hydration, transparent and inert, and stays in the DOM over the
			// app's own controls until the live slide has faded in. Matching it read a working phone bar as dead for a second.
			const el = [...document.querySelectorAll('[aria-label="' + name + '"]')].find((e) => !e.closest('#studio-ssr-shell') && e.getBoundingClientRect().width > 0);
			if (!usable(el)) return name + ' not usable';
		}
		return '';
	}
	window.__feybonWorkspaceReady = workspaceReady;

	const longTasks = [];
	try {
		new PerformanceObserver((list) => {
			for (const e of list.getEntries()) longTasks.push([Math.round(e.startTime), Math.round(e.duration)]);
		}).observe({ type: 'longtask', buffered: true });
	} catch {
		/* no longtask entries in this engine: the summary reports null */
	}

	// `swAtStart`: a service worker controlled this document from its first byte (it served the navigation).
	const state = { cfg, marks: {}, why: '', longTasks, done: false, timedOut: false, swAtStart: !!navigator.serviceWorker?.controller };
	window.__feybonStartup = state;
	if (cfg.autostart === false) return;

	const mark = (k, t) => {
		if (state.marks[k] == null) state.marks[k] = Math.round(t);
	};
	const markSeen = (now) => {
		if (state.marks.seen == null && (state.marks.clear != null || copySeen(cfg))) mark('seen', state.marks.clear ?? now);
	};
	let pending = null; // [time, rect] of the first frame of a would-be `clear`
	const tick = () => {
		const now = performance.now();
		if (state.marks.workspace == null) {
			const r = previewReady(cfg);
			state.why = r.why;
			for (const k of ['host', 'iframe', 'dom', 'correct', 'gate', 'fonts']) if (r[k]) mark(k, now);
			if (r.clear) {
				if (pending && pending[1] === r.rect) mark('clear', pending[0]);
				else pending = [now, r.rect];
			} else pending = null;
			markSeen(now);
			if (state.marks.clear != null) {
				const ws = workspaceReady(cfg);
				if (ws) state.why = ws;
				else mark('workspace', now);
			}
			if (now > (cfg.giveUpMs || 60000)) {
				state.timedOut = true;
				state.done = true;
				return;
			}
		} else if (now - state.marks.workspace >= (cfg.afterMs ?? 1000)) {
			state.done = true;
			return;
		}
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}
