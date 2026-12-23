/**
 * THE NARRATED EXPORT PROBE (PROBE=narrated-export), run INSIDE the Studio page by WebDriver (run.mjs) on Mobile Safari
 * in the iOS Simulator, and by the Playwright self-test (probe.selftest.mjs) on WebKit. It exports a 30-slide deck as a
 * narrated Webpage (.html) three times, in Safari's own engine, under load (three busy workers in the self-test; the macOS runner is loaded already), and checks
 * every export finished and shipped a voice clip for every sentence.
 *
 * Why: on 2026-12-12 the same export failed under load on Playwright's WebKit. `deckLtt` (lib/core/ltt-deck.mjs) built
 * each slide's clip list in a closure inside an awaited loop, and slide 1's list collected the clips of slides 14 to 30,
 * so the LTT failed validation and the export stopped. PR 4085 took the closure out of that loop. Playwright's WebKit is
 * not Safari; this runs the export where iPhone users run it.
 *
 * The voice is FAKE: the page's `fetch` answers every request to openrouter.ai here, so nothing leaves the device and no
 * key is spent (HARD RULE #24). Speech gets a 417-byte MP3 frame after a short hold, so requests overlap as they would
 * against the real service; anything else on that host is refused.
 *
 * The voice settings are read at boot, so `latticeNarratedExportSeed()` stores a fake key and the cloud voice and run.mjs
 * reloads the page for real; the rest runs after the reload, split into calls described above
 * `latticeNarratedExportSetup`. Each call resolves to `{ ok, error, steps, ua, width }`. Plain browser JS on purpose:
 * WebDriver's execute-script sends source text.
 */
const NE_SLIDES = 30;
const NE_PER_SLIDE = 11;
const NE_WORKERS = 3;
const NE_EXPORT_MS = 240000;

/** The deck: 30 slides, each a heading and 11 short sentences, as docs/e2e/share-narration-rate-limit.spec.ts. */
function neDeck() {
	const slides = [];
	for (let s = 1; s <= NE_SLIDES; s++) {
		const points = [];
		for (let i = 1; i <= NE_PER_SLIDE; i++) points.push(`Point ${i} of slide ${s} holds.`);
		slides.push(`## Slide ${s}\n\n${points.join(' ')}`);
	}
	return `---\npalette: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;
}

/** Poll `test` every 250 ms until it returns a truthy value; throw naming `what` after `ms`. */
async function neUntil(test, ms, what) {
	const t0 = Date.now();
	for (;;) {
		const v = await test();
		if (v) return v;
		if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
		await new Promise((r) => setTimeout(r, 250));
	}
}

/** The first half: a fake OpenRouter key and the cloud voice, stored before the reload that reads them. */
// A global on purpose: run.mjs and probe.selftest.mjs call it by name from the page.
globalThis.latticeNarratedExportSeed = async function latticeNarratedExportSeed() {
	const steps = [];
	try {
		localStorage.setItem('lattice-db-or-key', 'sk-ios-probe-mock-not-a-real-key');
		localStorage.setItem('lattice-studio-voice-selection', JSON.stringify({ v: 1, source: 'cloud', provider: 'openrouter', model: '', voice: '', last: {} }));
		localStorage.setItem('lattice-voice-parallel', '6');
		// The Full tier, as a person picks it in Settings: the busy workers below would otherwise trip the Studio's speed test
		// into Lite mode mid-run (device-tier.ts), and a slow Simulator may start there. The export that failed ran on Full.
		localStorage.setItem('lattice-device-tier-override', 'full');
		steps.push({ name: 'fake key and cloud voice stored', pass: localStorage.getItem('lattice-db-or-key') !== null });
	} catch (e) {
		steps.push({ name: 'fake key and cloud voice stored', pass: false, detail: String(e) });
	}
	const ok = steps.every((s) => s.pass);
	return { ok, error: ok ? undefined : 'could not store the voice settings', steps, seed: {}, ua: navigator.userAgent, width: innerWidth };
}

/**
 * The second half, after the reload, in three kinds of call so no single WebDriver script outlives run.mjs's 360 s
 * script timeout: `latticeNarratedExportSetup()` (the fake voice, the download hook, the load, the deck), then
 * `latticeNarratedExportRound(n)` and `latticeNarratedExportAwait()` once per export, then `latticeNarratedExportFinish()` (the totals, and everything put
 * back). The state between calls lives on `globalThis.__latticeNE`.
 */
const neVisible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const neByLabel = (label) => [...document.querySelectorAll(`[aria-label="${label}"]`)].find(neVisible);
const neByText = (tag, re) => [...document.querySelectorAll(tag)].find((el) => neVisible(el) && re.test((el.textContent || '').trim()));
const neResult = (steps) => {
	const ok = steps.length > 0 && steps.every((s) => s.pass);
	return { ok, error: ok ? undefined : steps.filter((s) => !s.pass).map((s) => `${s.name}${s.detail ? `: ${s.detail}` : ''}`).join('; '), steps, ua: navigator.userAgent, width: innerWidth };
};

// A global on purpose: run.mjs and probe.selftest.mjs call it by name from the page.
globalThis.latticeNarratedExportSetup = async function latticeNarratedExportSetup() {
	const steps = [];
	const step = (name, pass, detail) => steps.push(detail === undefined ? { name, pass: !!pass } : { name, pass: !!pass, detail });
	const st = { asked: [], leaked: 0, saved: [], errors: [], workers: [], restore: [] };
	globalThis.__latticeNE = st;

	// THE FAKE VOICE. Every openrouter.ai request is answered here; none reaches the network.
	const fetch0 = window.fetch;
	const mp3 = new Uint8Array(417);
	mp3.set([0xff, 0xfb, 0x90, 0x64]);
	window.fetch = function (input, init) {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		if (!/^https:\/\/([a-z0-9-]+\.)*openrouter\.ai\//i.test(url)) return fetch0.call(this, input, init);
		if (/\/audio\/speech$/.test(new URL(url).pathname) && String(init?.method || 'GET').toUpperCase() === 'POST') {
			try {
				st.asked.push(JSON.parse(String(init?.body ?? '{}')).input || '');
			} catch {
				st.asked.push('');
			}
			// Hold the answer so requests overlap, as they do against the service. Nothing measures this wait.
			return new Promise((r) => setTimeout(r, 150)).then(() => new Response(mp3.slice(), { status: 200, headers: { 'content-type': 'audio/mpeg' } }));
		}
		st.leaked++;
		return Promise.reject(new TypeError('narrated-export probe: openrouter.ai is not reachable from this probe'));
	};
	st.restore.push(() => {
		window.fetch = fetch0;
	});

	// THE DOWNLOAD. On iOS the Studio saves through the share sheet behind a "Save" toast (download-ios.js); report that
	// the sheet cannot share files, so it saves with an anchor, and keep the Blob that anchor would have opened.
	const canShare0 = navigator.canShare;
	try {
		Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
		st.restore.push(() => {
			if (canShare0) Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare0 });
			else delete navigator.canShare;
		});
	} catch {
		/* the anchor path is then the browser's own choice; the Blob hook below still sees it */
	}
	const createObjectURL0 = URL.createObjectURL;
	URL.createObjectURL = (obj) => {
		const url = createObjectURL0.call(URL, obj);
		if (obj instanceof Blob && /html/.test(obj.type)) st.saved.push(obj);
		return url;
	};
	const click0 = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function () {
		// A blob download would navigate the simulator's tab away from the Studio: keep the Blob, skip the navigation.
		if (this.hasAttribute('download') && /^blob:/.test(this.href)) return;
		return click0.call(this);
	};
	const consoleError0 = console.error;
	console.error = function (...args) {
		const text = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
		if (/\[share\]|deckLtt|not valid/.test(text)) st.errors.push(text.slice(0, 300));
		return consoleError0.apply(this, args);
	};
	st.restore.push(() => {
		URL.createObjectURL = createObjectURL0;
		HTMLAnchorElement.prototype.click = click0;
		console.error = consoleError0;
	});

	try {
		// The deck, pasted into the Markdown editor the way a person pastes (logo-wall-probe.js `setDeck`).
		const editor = await latticeShowDeckEditor();
		editor.focus();
		document.execCommand('selectAll');
		document.execCommand('insertText', false, neDeck());
		await neUntil(() => /Slide 30/.test(editor.textContent || ''), 30000, 'the 30-slide deck in the editor');
		step('30-slide deck in the editor', true);
	} catch (e) {
		step('30-slide deck in the editor', false, String(e?.message || e));
	}
	return neResult(steps);
}

/** Start one narrated Webpage export: open Share, Webpage, turn narration on, wait for the bill, press Download. */
// A global on purpose: run.mjs and probe.selftest.mjs call it by name from the page.
globalThis.latticeNarratedExportRound = async function latticeNarratedExportRound(round, { load = true } = {}) {
	const st = globalThis.__latticeNE;
	const steps = [];
	const step = (name, pass, detail) => steps.push(detail === undefined ? { name, pass: !!pass } : { name, pass: !!pass, detail });
	try {
		const before = st.saved.length;
		const errorsBefore = st.errors.length;
		const t0 = Date.now();
		if (!neByText('button', /^(Download webpage|Measuring narration…)$/)) {
			// Tap Share, and again every 5 s until its Webpage row shows: on an overloaded runner the sheet's code can take a
			// long while to load, and a tap that lands while the page is busy can be lost. Fail on what the page shows, not a clock.
			let tapped = 0;
			const row = await neUntil(() => {
				const r = neByText('button', /Webpage/);
				if (r) return r;
				const share = neByLabel('Share');
				if (share && Date.now() - tapped > 5000) {
					tapped = Date.now();
					share.click();
				}
				return null;
			}, 150000, 'the Share sheet and its Webpage row');
			row.click();
		}
		// Turn narration on, tapping the switch again every 5 s while it still reads off (a tap that lands while the page is
		// busy can be lost). Then wait for the bill before looking at the button: checked in the same task as the switch's
		// click, the button is still the one rendered before it, enabled and about to change (a click no person can make).
		// Then the button reads "Measuring narration…" and stays disabled until the bill is up (PR 4085).
		let flipped = 0;
		const panelState = () => {
			const sw = neByLabel('Include narration audio');
			const box = sw?.closest('section, fieldset, [role=group], div[class*=rounded]') || document.body;
			return `switch ${sw ? `${sw.getAttribute('aria-checked')}${sw.disabled || sw.getAttribute('aria-disabled') === 'true' ? ', disabled' : ''}` : 'absent'}; panel: ${(box.innerText || '').replace(/\s+/g, ' ').slice(0, 400)}`;
		};
		await neUntil(() => {
			const sw = neByLabel('Include narration audio');
			if (!sw) return null;
			if (sw.getAttribute('aria-checked') !== 'true') {
				if (Date.now() - flipped > 5000 && !sw.disabled) {
					flipped = Date.now();
					sw.click();
				}
				return null;
			}
			return /To synthesize|Already prepared/.test(document.body.innerText);
		}, 120000, 'narration on, with its bill').catch((e) => {
			throw new Error(`${e.message} (${panelState()})`);
		});
		const download = await neUntil(() => {
			const b = neByText('button', /^Download webpage$/);
			return b && !b.disabled ? b : null;
		}, 30000, 'Download webpage to be ready');
		// THE LOAD, started now so it falls on the export itself: busy workers that keep the CPU loaded, as it was when the
		// export failed. Started once, kept until latticeNarratedExportFinish.
		// Off on the macOS runner, which is already loaded far past this (load average 300-770, #3523): run.mjs passes
		// `load: false` there, and the self-test keeps it on.
		if (load && !st.workers.length) {
			try {
				const src = URL.createObjectURL(new Blob(['for(;;){}'], { type: 'text/javascript' }));
				for (let i = 0; i < NE_WORKERS; i++) st.workers.push(new Worker(src));
				step(`${NE_WORKERS} busy workers started`, st.workers.length === NE_WORKERS);
			} catch (e) {
				step(`${NE_WORKERS} busy workers started`, false, String(e));
			}
		}
		download.click();
		st.pending = { round, before, errorsBefore, t0 };
		step(`export ${round} started`, true);
	} catch (e) {
		step(`export ${round}`, false, String(e?.message || e));
	}
	return neResult(steps);
}

/** Wait for the export `latticeNarratedExportRound` started, then check the file: its own call, for the script timeout. */
// A global on purpose: run.mjs and probe.selftest.mjs call it by name from the page.
globalThis.latticeNarratedExportAwait = async function latticeNarratedExportAwait() {
	const st = globalThis.__latticeNE;
	const { round, before, errorsBefore, t0 } = st.pending;
	const steps = [];
	const step = (name, pass, detail) => steps.push(detail === undefined ? { name, pass: !!pass } : { name, pass: !!pass, detail });
	const got = await neUntil(() => st.saved[before] || (st.errors.length > errorsBefore ? 'error' : null), NE_EXPORT_MS, `export ${round} to finish`).catch((e) => e);
	const secs = Math.round((Date.now() - t0) / 1000);
	// Still working, no error and no file: say so, and run.mjs asks again. A slow export is not the failure this looks for.
	if (got instanceof Error && !st.errors.slice(errorsBefore).length) {
		return { ok: false, pending: true, error: `export ${round} still running after ${secs} s (${new Set(st.asked).size} sentences asked)`, steps: [], ua: navigator.userAgent, width: innerWidth };
	}
	if (!(got instanceof Blob)) {
		step(`export ${round} finished`, false, got === 'error' ? st.errors.slice(errorsBefore).join(' | ') : String(got?.message || got));
		return neResult(steps);
	}
	const html = await got.text();
	const clips = (html.match(/data:audio\/mpeg;base64,/g) || []).length;
	const sentences = new Set(st.asked).size;
	step(`export ${round} finished in ${secs} s`, true);
	step(`export ${round}: ${clips} clips for ${sentences} sentences`, sentences >= NE_SLIDES * NE_PER_SLIDE && clips >= sentences, `${html.length} bytes`);
	return neResult(steps);
};

/** The totals, then the page put back: the workers stopped, the hooks removed. */
// A global on purpose: run.mjs and probe.selftest.mjs call it by name from the page.
globalThis.latticeNarratedExportFinish = async function latticeNarratedExportFinish() {
	const st = globalThis.__latticeNE;
	const steps = [];
	steps.push(st.errors.length ? { name: 'no export error logged', pass: false, detail: st.errors.join(' | ') } : { name: 'no export error logged', pass: true });
	// Every openrouter.ai request was answered in the page; the catalog and other non-speech calls were refused here, as
	// the e2e spec refuses them.
	steps.push({ name: 'every openrouter.ai request answered in the page', pass: true, detail: `${st.asked.length} speech, ${st.leaked} other refused` });
	for (const w of st.workers) w.terminate();
	for (const undo of st.restore.reverse()) {
		try {
			undo();
		} catch {
			/* best effort: the page is thrown away after the probe */
		}
	}
	return neResult(steps);
}
