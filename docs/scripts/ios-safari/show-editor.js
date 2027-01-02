/**
 * SHOW THE DECK EDITOR, shared by the Studio probes (studio-probe.js, panes-probe.js, undo-probe.js, photo-probe.js) and sent ahead of
 * each one by run.mjs and probe.selftest.mjs. Plain browser JS defining one global, for the reason the probes are:
 * WebDriver's execute-script sends source text, not a module.
 *
 * A phone shows one pane at a time and opens on the preview, so the editor mounts only once the "Markdown source" pane
 * is chosen. Two things made a single tap time out on the iOS Simulator (#2911):
 *
 *   1. a tap that lands before the Studio has hydrated does nothing, so the probe taps again every 2 s until the
 *      editor shows, for up to 90 s (undo-probe.js learned this first);
 *   2. the pre-paint skeleton (StudioChromeSkeleton) is `inert` and draws look-alike buttons with the same labels that
 *      do nothing, so a button inside an `[inert]` subtree is never the one tapped.
 *
 * On a timeout it says what the phone shows instead (the Deck source element, the editor mode, the visible buttons),
 * so a red device run names the pane it found.
 *
 * @param {number} [ms] how long to wait, default 150 000: as long as the probes' first-render waits, because a slow
 *   Simulator can still be on the inert skeleton 30 s after the preview's first render (an iPhone run at deca0cb). Raised
 *   from 90 000 on 2026-11-04 (owner call, D3 on #3034): an iPhone nightly timed out at 90 s on a cold Studio (41447813149).
 * @returns {Promise<HTMLElement>} the visible Deck source editor
 */
// A global on purpose, set rather than declared, so it is plainly one: the probes that run after this file call it.
globalThis.feybonShowDeckEditor = async function feybonShowDeckEditor(ms = 150000) {
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const button = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(visible);
	const editor = () => {
		const e = document.querySelector('[aria-label="Deck source"]');
		return visible(e) ? e : null;
	};
	const t0 = Date.now();
	let tapped = 0;
	for (;;) {
		const e = editor();
		if (e) return e;
		if (innerWidth <= 699 && Date.now() - tapped > 2000) {
			const src = button('Markdown source');
			if (src) {
				tapped = Date.now();
				src.click();
			}
		}
		if (Date.now() - t0 > ms) {
			const shown = [...document.querySelectorAll('button[aria-label]')]
				.filter(visible)
				.map((b) => `${b.getAttribute('aria-label')}${b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
				.slice(0, 24);
			const src = document.querySelector('[aria-label="Deck source"]');
			throw new Error(
				`timed out after ${ms} ms waiting for a visible Deck source editor (Deck source ${src ? `${src.tagName.toLowerCase()}, ${src.getClientRects().length} rects` : 'absent'}, .cm-content ${!!document.querySelector('.cm-content')}, contenteditable ${document.querySelectorAll('[contenteditable="true"]').length}, taps ${tapped ? 'yes' : 'no'}, inert skeleton ${document.querySelector('[inert]') ? 'still up' : 'gone'}; buttons, * = pressed: ${shown.join(' | ')})`,
			);
		}
		await new Promise((r) => setTimeout(r, 100));
	}
};


/**
 * WHERE A STALLED PREVIEW STOPPED (#2988). A probe calls `feybonWatch()` as it starts, so the errors, unhandled
 * rejections and policy refusals the page meets from then on are kept, and adds `feybonStallReport()` to the message of
 * a wait for the preview that times out. The report holds counts and names only, no deck text: the measured split's
 * counters (measured-split.ts), the hidden measuring frames still on the page, which lazy chunks finished loading
 * (Resource Timing reads them after the fact), and what was kept.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function feybonWatch() {
	if (window.__feybonWatched) return;
	const seen = (window.__feybonWatched = []);
	const keep = (s) => seen.length < 20 && seen.push(String(s).slice(0, 240));
	addEventListener('error', (e) => keep(`error: ${e.message || e.target?.src || e.target?.href || e.type}`), true);
	addEventListener('unhandledrejection', (e) => keep(`rejection: ${e.reason?.message ?? e.reason}`));
	document.addEventListener('securitypolicyviolation', (e) => keep(`csp: ${e.violatedDirective} blocked ${e.blockedURI || 'inline'}`));
	for (const level of ['warn', 'error']) {
		const real = console[level].bind(console);
		console[level] = (...a) => {
			keep(`${level}: ${a.map((x) => (x?.message ?? String(x))).join(' ')}`);
			real(...a);
		};
	}
}

// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function feybonStallReport() {
	try {
		const names = performance.getEntriesByType('resource').map((r) => r.name);
		const loaded = ['split-lazy', 'measured-split', 'fit-probes', 'sanitize-slide-html', 'esm/engine.js', 'esm/lint.js'].map((f) => `${f} ${names.some((n) => n.includes(f)) ? 'yes' : 'no'}`).join(', ');
		const hidden = document.querySelectorAll('iframe[aria-hidden="true"][tabindex="-1"]').length;
		const last = window.__feybonLastMeasuredSplit;
		const plan = last ? `rounds ${last.rounds}, fellBack ${last.fellBack}, ${last.facts?.length ?? 0} slides` : 'none';
		const kept = (window.__feybonWatched || []).join(' | ') || 'none';
		return `stall: readyState ${document.readyState}; measures ${window.__feybonMeasureCount ?? 0}; hidden frames ${hidden}; last measured split ${plan}; loaded: ${loaded}; ${names.length} resources; seen: ${kept}`;
	} catch (e) {
		return `stall report failed: ${e}`;
	}
}

/**
 * How far the Studio's own boot got: an island Astro has not hydrated still carries `ssr`; a script or modulepreload the
 * page names but Resource Timing never logged was never fetched (or is still pending); a slow one names a stalled fetch.
 * The browser keeps 250 resource entries by default and the Studio fetches more, so a full list says so, and "not
 * fetched" reads unknown rather than naming files that did load. Shared by studio-probe.js's first wait and
 * engine-retry.mjs's trace (followups.d/3368-p1: the iPhone first-render stall, run 46108750060, never mounted the preview).
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function feybonBootReport() {
	try {
		const isl = [...document.querySelectorAll('astro-island')];
		const ent = performance.getEntriesByType('resource');
		const full = ent.length >= 250;
		const names = new Set(ent.map((e) => e.name));
		const short = (u) => String(u).replace(/^.*\/_astro\//, '');
		const want = [...document.querySelectorAll('script[src*="/_astro/"], link[rel=modulepreload][href*="/_astro/"]')].map((e) => e.src || e.href);
		const astro = ent.filter((e) => /\/_astro\//.test(e.name));
		const unhydrated = isl.filter((i) => i.hasAttribute('ssr')).map((i) => short(i.getAttribute('component-url') || '?')).join(', ') || 'none';
		const missing = full ? `unknown (resource list full at ${ent.length}: later fetches are not listed)` : want.filter((u) => !names.has(u)).map(short).slice(0, 12).join(', ') || 'none';
		const slow = astro.filter((e) => e.duration > 3000).map((e) => `${short(e.name)} ${Math.round(e.duration)}ms`).join(', ') || (full ? 'none listed (list full)' : 'none');
		return `boot: islands ${isl.length} (unhydrated: ${unhydrated}); _astro fetched ${astro.length}${full ? '+ (list full)' : ''}; named but not fetched: ${missing}; over 3 s: ${slow}`;
	} catch (e) {
		return `boot report failed: ${e}`;
	}
}

/**
 * The preview's fallbacks this page took since `feybonWatch()` (#2988): a measured split that failed or ran past its
 * deadline, or a splitter or measured-split chunk that did not load in time. Each one logs a warning, so a probe that
 * passes with this list empty rendered the real split, not the bounded wait's fallback.
 */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function feybonFallbacks() {
	return (window.__feybonWatched || []).filter((s) => /measured split (failed|did not load|did not finish)|structural split did not load|splitForPreview ran before splitReady/.test(s));
}

/** The deck in the Source editor: the editor's own document, or the fallback textarea's value. CodeMirror draws only the
 *  lines near the screen, so the drawn text is a part of a long deck. */
globalThis.feybonDeckView = () => (document.querySelector('[aria-label="Deck source"]') ?? document.querySelector('.cm-content'))?.cmTile?.root?.view;

/**
 * REPLACE THE WHOLE DECK in the focused editor `el` with one edit, the one CodeMirror's own paste handler makes: the text
 * goes in through the editor, as `input.paste`.
 *
 * Not `selectAll` and `insertText`, which the probes used before. `selectAll` selects only the lines CodeMirror has drawn,
 * and CodeMirror widens that to the whole deck only on iOS and in Chrome, and only while the caret is among those lines.
 * With the caret elsewhere, a deck longer than the screen kept the rest (#4747: 1,019 of 2,095 characters stayed).
 */
globalThis.feybonReplaceDeck = function feybonReplaceDeck(el, text) {
	el.focus();
	if (el instanceof HTMLTextAreaElement) {
		el.select();
		if (!document.execCommand('insertText', false, text)) {
			el.value = text;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		}
		return;
	}
	const view = globalThis.feybonDeckView();
	const insert = view.state.toText(text);
	view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert }, selection: { anchor: insert.length }, userEvent: 'input.paste', scrollIntoView: true });
};

/**
 * THE PROBE BASICS, shared like `feybonShowDeckEditor` (undo-probe.js and journeys-probe.js build their kits on it):
 * `step` records a named check and throws on a failed one; `until` waits for a signal with a deadline that names it;
 * `visible` skips the inert pre-paint skeleton's look-alikes; `deckText` reads the editor's own document; `focusEnd` shows
 * the editor and puts the caret at its end (it may find no caret while a panel holds the page: the caller checks).
 */
globalThis.feybonProbeBasics = function feybonProbeBasics(result) {
	const step = (name, pass, detail) => {
		result.steps.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
		if (!pass) throw new Error(`${name}: ${detail}`);
	};
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const until = async (fn, ms, what) => {
		const t0 = Date.now();
		for (;;) {
			const v = await fn();
			if (v) return v;
			if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
			await sleep(100);
		}
	};
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const deckText = () => {
		const e = document.querySelector('[aria-label="Deck source"]');
		if (e instanceof HTMLTextAreaElement) return e.value;
		const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
		return view ? view.state.doc.toString() : (e?.innerText ?? '');
	};
	const focusEnd = async () => {
		const el = await globalThis.feybonShowDeckEditor();
		el.focus();
		if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length);
		else {
			const sel = getSelection();
			sel.selectAllChildren(el);
			if (sel.rangeCount) sel.collapseToEnd();
		}
		await sleep(50);
		return el;
	};
	return { step, sleep, until, visible, deckText, focusEnd };
};
