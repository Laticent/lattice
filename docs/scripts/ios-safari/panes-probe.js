/**
 * THE PANES SWAP PROBE, run INSIDE the Studio page by WebDriver (run.mjs) on Mobile Safari in the iOS
 * Simulator, and by the Playwright self-test (probe.selftest.mjs) on WebKit. It checks what #2916 changed in
 * the Studio's single-slide frame, on the surface the owner saw it on (iPhone Safari):
 *
 *   1. a deck whose pane slides hold DIFFERENT components (list|table, table over bar, bar|list) after a plain
 *      title slide is put in the editor and the frame is taken back to slide 1;
 *   2. stepping into the FIRST pane slide, once the new slide is on screen no pane's content ever moves
 *      again. The frame used to paint the new body under the previous slide's sheet and re-place it when the
 *      new sheet parsed (a table at 260 px, then 306 px);
 *   3. stepping on to the other pane slides, the frame keeps ONE stylesheet (the same `#lattice-sheet` href)
 *      and the same document. It used to load a different ~1.3 MB sheet per slide;
 *   4. every move's click-to-paint time is recorded in the step detail (never asserted beyond "it did not
 *      hang"): wall time on a simulator is not a number to gate on, but it is the number to read.
 *
 * Steps 2 and 3 FAIL on the code before #2916 (measured on Playwright WebKit with six copies running at once: the
 * pane content moved from [177,177] to [177,337] after the slide painted, and every pane slide held its own sheet),
 * so a pass proves something. The file defines one global,
 * `latticePanesProbe()`, which resolves to a plain JSON result. Plain browser JS on purpose: WebDriver's
 * execute-script sends source text, not a module.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script and Playwright's addScriptTag
async function latticePanesProbe() {
	const DECK = [
		'<!-- @meta{class=title silent} -->',
		'',
		'# Panes probe',
		'',
		'`Plain title slide`',
		'',
		'---',
		'',
		'## Probe slide two',
		'',
		'<!-- @meta{class=columns ratio-35-65} -->',
		'<!-- @meta{pane=list} -->',
		'',
		'- First point',
		'- Second point',
		'',
		'<!-- @meta{pane=table} -->',
		'',
		'| Region | Q2 | Q3 |',
		'|---|---|---|',
		'| EMEA | 4.1 | 5.3 |',
		'| APAC | 2.8 | 2.8 |',
		'',
		'---',
		'',
		'## Probe slide three',
		'',
		'<!-- @meta{class=rows} -->',
		'<!-- @meta{pane=table} -->',
		'',
		'| Quarter | Revenue |',
		'|---|---|',
		'| Q1 | $12M |',
		'| Q2 | $18M |',
		'',
		'<!-- @meta{pane=bar} -->',
		'',
		'- Q1 `12`',
		'- Q2 `18`',
		'',
		'---',
		'',
		'## Probe slide four',
		'',
		'<!-- @meta{class=columns} -->',
		'<!-- @meta{pane=bar} -->',
		'',
		'- Licenses `42`',
		'- Services `47`',
		'',
		'<!-- @meta{pane=list} -->',
		'',
		'- Services passed licenses',
		'- Training folds in',
		'',
	].join('\n');
	const result = { ua: navigator.userAgent, width: innerWidth, steps: [], ok: false };
	const step = (name, pass, detail) => {
		result.steps.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	/**
	 * ONE BUDGET FOR THE WHOLE PROBE. run.mjs gives a probe's execute-script 360 s (`script: 360000`), and this probe's waits
	 * add up past it: 150 s for the first render, up to three pastes that can each wait 150 s for the editor and 8 s for the
	 * slide count, then 60 s, 30 s and three moves of 20 s. Past 360 s Safari would end the script with a bare script timeout,
	 * and the wait's own message (what the preview held) would be lost. So every wait is cut to what is left of 330 s, the
	 * script limit less 30 s to send the result back, and says so when it was cut. Each wait keeps its own bound below that.
	 */
	const BUDGET_MS = 330000;
	const probeT0 = Date.now();
	const left = () => BUDGET_MS - (Date.now() - probeT0);
	const until = async (fn, ms, what) => {
		const t0 = Date.now();
		const bound = Math.max(0, Math.min(ms, left()));
		const cut = bound < ms ? ` (cut from ${ms} ms: the probe's ${BUDGET_MS / 1000} s budget is spent)` : '';
		for (;;) {
			const v = fn();
			if (v) return v;
			if (Date.now() - t0 > bound) throw new Error(`timed out after ${bound} ms waiting for ${what}${cut}`);
			await sleep(100);
		}
	};
	// Not inside an `inert` subtree: the pre-paint skeleton draws look-alike buttons with the same labels that do nothing.
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const button = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(visible);
	const frame = () => document.querySelector('[aria-label="Live deck preview"] iframe.live');
	const frameDoc = () => {
		try {
			return frame()?.contentDocument || null;
		} catch {
			return null;
		}
	};
	const narrow = innerWidth <= 699;

	/**
	 * What the preview holds, for a timeout's message: the frames and which is `.live`, what the live document has, whether
	 * the page is under the service worker (a controlled page re-inserts the frame on a rewrite, docs/src/lib/srcdoc-write.js),
	 * any alert the preview shows, and the last render sample. The iPad nightly of 2026-11-15 (run 43712612297) waited 60 s
	 * here for "a slide in the preview frame" and said nothing more, and the end-of-session screenshot was taken three
	 * probes later, so the run could not tell a frame that never loaded from one that loaded empty or a failed render.
	 */
	const previewState = () => {
		const box = document.querySelector('[aria-label="Live deck preview"]');
		const frames = [...(box?.querySelectorAll('iframe') ?? [])];
		const live = frame();
		const doc = frameDoc();
		const alert = box?.querySelector('[role="alert"], [role="status"]')?.textContent?.trim().slice(0, 80);
		let sample = 'none';
		try {
			const s = window.__latticeRenderMetrics?.latest?.();
			if (s) sample = `${s.writePath ?? '?'} path, ${Math.round(s.totalMs ?? -1)} ms`;
		} catch {
			sample = 'unreadable';
		}
		return [
			`preview box ${box ? 'present' : 'absent'}`,
			`iframes ${frames.map((f) => `[${f.className || '-'} ${Math.round(f.getBoundingClientRect().width)}w, opacity ${getComputedStyle(f).opacity}]`).join(' ') || 'none'}`,
			`live frame ${live ? `${live.isConnected ? 'connected' : 'detached'}, srcdoc ${live.srcdoc.length} chars` : 'absent'}`,
			`live doc ${doc ? `${doc.readyState}, ${doc.URL.slice(0, 20)}, ${doc.querySelectorAll('.lattice').length} .lattice, ${doc.querySelectorAll('section').length} sections, body ${doc.body?.childElementCount ?? 'none'} children` : 'unreadable'}`,
			`controlled ${!!navigator.serviceWorker?.controller}${navigator.serviceWorker?.controller ? ` (${navigator.serviceWorker.controller.state})` : ''}`,
			// WHICH GATE A FIRST RENDER STALLED AT (#3368: twice, box present, no frame, no sample, no alert). The engine global
			// is set once its ESM import settles; the bake attribute says whether the head seed's frame was offered. A resource
			// entry is written only when its response ENDS, so an engine or theme file that never finished (each goes through the
			// service worker) is one missing here.
			// WHETHER THE PREVIEW WAS EVER ASKED TO RENDER. A hidden preview owes no render (DeckPreview.tsx `render`, the
			// `active` guard): a phone that booted on the editor pane, or a split with the preview side collapsed, shows exactly
			// this stall with no gate at all. The stored pane is what the phone booted from (boot-pane.ts `readPhonePane`).
			`shown: ${(() => {
				const pressed = [...document.querySelectorAll('button[aria-label="Preview"]')].filter((b) => !b.closest('[inert]')).map((b) => b.getAttribute('aria-pressed'));
				let pane = 'unreadable';
				let collapsed = 'unreadable';
				try {
					pane = localStorage.getItem('lattice-studio-phone-pane') ?? 'none';
					collapsed = sessionStorage.getItem('lattice-docs-split-studio-collapsed') ?? 'none';
				} catch {
					// a blocked store: say so
				}
				return `Preview pressed ${pressed.join(',') || 'n/a'}, stored phone pane ${pane}, split collapsed ${collapsed}`;
			})()}`,
			`engine ${window.LatticePlayground ? 'loaded' : 'NOT loaded'}`,
			`bake ${box?.getAttribute('data-lattice-bake') ?? 'none'}`,
			// The step the newest render is waiting on (docs/src/playground/single-slide-render.ts `markGate`). Anything short of
			// `done` after the 4 s frame-scheduler watchdog is a render that never settled, and nothing will render again unprompted.
			`render gate ${(() => {
				// The renderer writes the step as a number (single-slide-render.ts `markGate`); this list names them, in its order.
				const RENDER_GATE_STEPS = ['theme', 'engine render', 'split', 'image chunks', 'frame load', 'sheet load', 'done', 'stood down', 'failed'];
				const g = box?.getAttribute('data-lattice-gate');
				return g ? (RENDER_GATE_STEPS[Number(g)] ?? `step ${g}`) : 'none';
			})()}`,
			`finished: ${(() => {
				try {
					const done = performance.getEntriesByType('resource').map((e) => e.name);
					// The browser's resource list holds 250 entries by default: a file missing from a FULL list is unknown, not
					// unfetched (the checker on #3368).
					const absent = done.length >= 250 ? 'not seen (the list holds only 250)' : 'NO';
					return ['esm/engine.js', 'lattice.css'].map((f) => `${f} ${done.some((n) => n.includes(f)) ? 'yes' : absent}`).join(', ');
				} catch {
					return 'unreadable';
				}
			})()}`,
			// THE GATES AFTER THE ENGINE LOADS (run 46081960658: engine loaded, engine.js and lattice.css finished, and still no
			// frame for 150 s). The first render then waits on the deck's theme CSS (docs/src/lib/theme-fetch.ts) and on the lazy
			// chunks single-slide-render.ts imports before it writes the frame. Each is named with its time and status, or "not
			// finished" (pending, failed before a response, or never asked for: a resource entry is written only when a response ends).
			`after load: ${(() => {
				try {
					const all = performance.getEntriesByType('resource');
					const full = all.length >= 250;
					const gate = (label, re) => {
						const hits = all.filter((e) => re.test(e.name));
						if (!hits.length) return `${label} ${full ? 'not seen (list full)' : 'not listed'}`;
						return hits
							.map((e) => `${label === 'theme' ? e.name.replace(/^.*\/palettes\//, '') : label} ${Math.round(e.duration)} ms ${e.responseStatus ?? '?'}`)
							.join(', ');
					};
					return [
						gate('theme', /\/playground\/v\/[^/]+\/palettes\/[^/]+\.css/),
						...['pane-run', 'measured-split', 'split-page-pick', 'remote-ref', 'image-size-memo', 'preview-image-scale'].map((n) => gate(n, new RegExp(`/_astro/${n}\\.[^/]*\\.js`))),
					].join(', ');
				} catch {
					return 'unreadable';
				}
			})()}`,
			`alert ${alert ? `"${alert}"` : 'none'}`,
			`last render ${sample}`,
		].join('; ');
	};
	/** `until`, and on a timeout the preview's state with the message: every wait on the frame says what it saw. */
	const untilFrame = (fn, ms, what) =>
		until(fn, ms, what).catch((e) => {
			throw new Error(`${e.message} (${previewState()})`);
		});

	/** Replace the deck source the way a person pasting does: one insertText into the focused editor. */
	const setDeck = async (text) => {
		// Re-taps the Markdown source pane until the editor shows, and never taps the inert skeleton (show-editor.js, #2911).
		// The editor wait (show-editor.js, 150 s by default) takes its share of the probe's budget too.
		const el = await latticeShowDeckEditor(Math.max(1000, Math.min(150000, left())));
		el.focus();
		if (el instanceof HTMLTextAreaElement) {
			el.select();
			if (!document.execCommand('insertText', false, text)) {
				el.value = text;
				el.dispatchEvent(new Event('input', { bubbles: true }));
			}
		} else {
			document.execCommand('selectAll');
			document.execCommand('insertText', false, text);
		}
		if (narrow) {
			const prev = await until(() => button('Preview'), 15000, 'the Preview button');
			prev.click();
		}
	};

	/** What the frame shows right now: the slide's title, each pane's first content top, the sheet it holds. */
	const snapshot = () => {
		const doc = frameDoc();
		const sec = doc?.querySelector('.lattice section');
		if (!sec) return null;
		const sheet = doc.getElementById('lattice-sheet');
		return {
			title: (sec.querySelector('h2, h1')?.textContent || '').trim(),
			tops: [...sec.querySelectorAll('lat-pane')].map((p) => {
				const c = p.querySelector('.cell-stage > *');
				return c ? Math.round(c.getBoundingClientRect().top) : null;
			}),
			sheet: sheet ? sheet.getAttribute('href') || `inline:${sheet.textContent.length}` : 'none',
			sheets: doc.querySelectorAll('link[rel=stylesheet]').length,
		};
	};
	const sameTops = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);

	/** Click a control, then watch every animation frame until `title` is on screen and for `settle` ms more. */
	const move = async (click, title, settle) => {
		const frames = [];
		let stop = false;
		const loop = () => {
			if (stop) return;
			const s = snapshot();
			if (s) frames.push({ t: performance.now(), ...s });
			requestAnimationFrame(loop);
		};
		const t0 = performance.now();
		requestAnimationFrame(loop);
		click();
		const seen = await untilFrame(() => frames.find((f) => f.title === title), 20000, `the "${title}" slide in the frame`);
		await sleep(settle);
		stop = true;
		const mine = frames.filter((f) => f.title === title);
		return { ms: Math.round(seen.t - t0), frames: mine, first: mine[0], last: mine[mine.length - 1] };
	};

	try {
		// The Studio has booted and its preview has PAINTED a slide (the stored deck) before the probe edits it. Not "the
		// editor exists": a phone opens on the preview and mounts the editor only when its pane is shown, which setDeck does
		// through latticeShowDeckEditor (#2911). And not `window.__latticeRenderMetrics` alone, which this wait used to be:
		// that object is set when its module loads (docs/src/lib/render-metrics.ts), before any render, so the probe pasted
		// its deck into a Studio whose preview had not mounted yet (on Playwright's WebKit at 1032 px the preview box was
		// still absent at the paste). The edit now lands on a Studio that has shown a slide, and a preview that never
		// paints at all fails HERE, with what it holds, instead of 60 s after the edit.
		await untilFrame(() => window.__latticeRenderMetrics?.latest?.() && frameDoc()?.querySelector('.lattice section'), 150000, "the Studio's first render (a render sample and a slide in the preview frame)");
		// On a cold page the first insert into a freshly hydrated editor can lose its opening characters (Playwright's
		// WebKit dropped the deck's leading `---`, which turned the front matter into a fifth slide). So check the deck
		// landed whole, by its slide count, and put it in again if it did not.
		const slideTotal = () => {
			for (const e of document.querySelectorAll('button, span, div')) {
				const m = /^\s*(?:Slide\s*)?(\d+)\s*\/\s*(\d+)\s*$/.exec(e.textContent || '');
				if (m && e.children.length <= 2 && visible(e)) return Number(m[2]);
			}
			return 0;
		};
		// What the frame showed before the edit (recorded in a failure only): a frame that never painted the stored deck
		// either is a different fault from one that stopped painting at the edit.
		const beforeEdit = previewState();
		for (let attempt = 1; ; attempt++) {
			await setDeck(DECK);
			try {
				await until(() => slideTotal() === 4, 8000, 'four slides');
				break;
			} catch {
				if (attempt === 3) throw new Error(`the deck did not land whole after 3 tries (${slideTotal()} slides, wanted 4)`);
			}
		}
		await until(() => frameDoc()?.querySelector('.lattice section'), 60000, 'a slide in the preview frame').catch((e) => {
			throw new Error(`${e.message} (now: ${previewState()}) (before the edit: ${beforeEdit})`);
		});
		// Back to slide 1, the plain title slide: the plain stylesheet.
		for (let i = 0; i < 8; i++) {
			const prev = button('Previous slide');
			if (prev) prev.click();
			await sleep(150);
		}
		await untilFrame(() => snapshot()?.title === 'Panes probe', 30000, 'slide 1 (the plain title slide)');
		await sleep(800);
		const stamp = `p${Date.now()}`;
		frameDoc().defaultView.__latticePanesStamp = stamp;
		const plainSheet = snapshot().sheet;
		const paths = [];
		window.__latticeRenderMetrics.on((s) => paths.push(String(s.writePath)));

		const next = () => (button('Next slide') || { click() { throw new Error('no Next slide button'); } }).click();

		// 2. Into the first pane slide: no pane content moves once the slide is on screen.
		const m2 = await move(next, 'Probe slide two', 1500);
		const moved = m2.frames.filter((f) => !sameTops(f.tops, m2.first.tops));
		step(
			'entering the first pane slide: no pane content moves after it paints',
			m2.frames.length > 0 && moved.length === 0 && m2.first.tops.length === 2 && m2.first.tops.every((t) => t !== null),
			`first frame ${JSON.stringify(m2.first.tops)}, last ${JSON.stringify(m2.last.tops)}, ${m2.frames.length} frames, ${m2.ms} ms`,
		);
		// NOT asserted: that the plain slide's sheet differs from the pane slide's. The Studio renders a slide alone
		// or, in some states, the whole deck, and a whole-deck render of this deck carries the pane sheet for slide 1
		// too (an iPhone simulator read the same sheet on both, and that is the better outcome, not a failure).
		step('the sheet before and after entering the first pane slide (recorded, not asserted)', true, `${plainSheet} -> ${m2.last.sheet}`);
		const paneSheet = m2.last.sheet;

		// 3. Between pane slides: one sheet, one document.
		const m3 = await move(next, 'Probe slide three', 1200);
		step('pane slide to pane slide keeps the same stylesheet', m3.last.sheet === paneSheet && m3.frames.every((f) => f.sheet === paneSheet), `${paneSheet} / ${m3.last.sheet}, ${m3.ms} ms`);
		const m3Moved = m3.frames.filter((f) => !sameTops(f.tops, m3.first.tops));
		step('no pane content moves after the second pane slide paints', m3Moved.length === 0 && m3.first.tops.length === 2, `${JSON.stringify(m3.first.tops)}, ${m3.frames.length} frames`);
		const m4 = await move(next, 'Probe slide four', 1200);
		step('and again on the third', m4.last.sheet === paneSheet && m4.frames.every((f) => f.sheet === paneSheet), `${m4.last.sheet}, ${m4.ms} ms`);
		const m4Moved = m4.frames.filter((f) => !sameTops(f.tops, m4.first.tops));
		step('no pane content moves after the third pane slide paints', m4Moved.length === 0 && m4.first.tops.length === 2, `${JSON.stringify(m4.first.tops)}, ${m4.frames.length} frames`);
		step('the frame was patched in place, never rewritten', frameDoc()?.defaultView?.__latticePanesStamp === stamp, `render paths: ${paths.join(',') || 'none'}`);
		// Each move PAINTED: `move` waits for its slide's title in the frame and throws past its hang guard, so reaching
		// here is the signal. How long a paint took is recorded, not asserted: a 5 s budget failed once on a simulator
		// stall (10742 ms) and passed on a re-run of the same commit (followups.d/3101-p4, HARD RULE #32 shape F1).
		step('every move painted (click-to-paint recorded, not asserted)', true, `click-to-paint ms: ${m2.ms}, ${m3.ms}, ${m4.ms}`);
		result.ok = true;
	} catch (e) {
		result.error = String(e?.message ?? e);
	}
	return result;
}
