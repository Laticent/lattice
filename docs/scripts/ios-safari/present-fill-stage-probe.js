/**
 * THE FILL STAGE PROBE, the page half (#4016). run.mjs drives it in Mobile Safari in an iPad iOS Simulator;
 * probe.selftest.mjs runs the same steps in Playwright's WebKit. It answers the one question the 🚦 card for #4016 could
 * not: on iPad Safari, does Fill Stage on the console put the Stage window full screen, either in one press or through
 * the Stage's "Tap or click to fill the screen" hint and one tap there?
 *
 * Console window (the Studio, Present open):
 *   latticeFillPresentOpen(ms)     Present is open; the Stage launcher is offered (an iPad is at or above `md`)
 *   latticeFillButton(ms)          the console's Fill Stage once the Stage has reported: `data-stage-fill` and `aria-pressed`
 *   latticeFillNotice()            the console's notices (the "Tap or click the Stage once" line on the hint path)
 * Stage window (opened by the driver's real click on Stage):
 *   latticeFillStageReady(ms)      the Stage's own script has run (`data-stage-ready`); what its browser says it can do
 *   latticeFillStageState(ms)      waits up to `ms` for full screen; reports full screen and whether the hint is up
 *   latticeFillStageTapAt()        where to tap: the middle of the Stage, away from the hint
 * latticeFillChecks(r)             the verdict, run in Node on the collected record (it touches no DOM)
 *
 * Every wait is for a state, with a bound (HARD RULE #32); no step judges a duration. Plain browser JS on purpose:
 * WebDriver's execute-script sends source text, not a module.
 */

function latticeFillHelpers() {
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const until = async (fn, ms, what) => {
		const t0 = Date.now();
		for (;;) {
			const v = fn();
			if (v) return v;
			if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
			await sleep(50);
		}
	};
	const dialog = () => document.querySelector('[role="dialog"][aria-label="Present"]');
	const button = (label, within = dialog() || document) => [...within.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '') === label);
	const presentButton = () => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim() === 'Present');
	const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
	const fsOn = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
	return { sleep, until, dialog, button, presentButton, fsEl, fsOn };
}

async function latticeFillPresentOpen(ms = 30000) {
	const h = latticeFillHelpers();
	await h.until(() => h.dialog(), ms, 'the Present dialog');
	const stage = await h.until(() => h.button('Stage'), 10000, 'the Stage launcher in Present');
	return { open: true, stageOffered: getComputedStyle(stage).display !== 'none', width: innerWidth, ua: navigator.userAgent };
}

async function latticeFillButton(ms = 30000) {
	const h = latticeFillHelpers();
	const fill = await h.until(() => {
		const b = h.button('Fill Stage');
		return b && b.getAttribute('data-stage-fill') !== 'waiting' ? b : null;
	}, ms, 'Fill Stage to hear from the Stage');
	return { state: fill.getAttribute('data-stage-fill'), pressed: fill.getAttribute('aria-pressed') === 'true', disabled: fill.disabled };
}

function latticeFillNotice() {
	return { text: [...document.querySelectorAll('[role="status"], [aria-live]')].map((n) => (n.textContent || '').trim()).filter(Boolean).join(' | ') };
}

async function latticeFillStageReady(ms = 60000) {
	const h = latticeFillHelpers();
	await h.until(() => document.documentElement.hasAttribute('data-stage-ready'), ms, 'the Stage to mark itself ready');
	return { ready: true, can: h.fsOn(), full: !!h.fsEl(), unprefixed: typeof document.documentElement.requestFullscreen === 'function', width: innerWidth, height: innerHeight };
}

async function latticeFillStageState(ms = 0) {
	const h = latticeFillHelpers();
	const t0 = Date.now();
	while (!h.fsEl() && Date.now() - t0 < ms) await h.sleep(50);
	const hint = document.querySelector('[data-stage-ask]');
	return { full: !!h.fsEl(), hint: hint ? (hint.textContent || '').trim() || '(empty)' : '', visible: document.visibilityState };
}

function latticeFillStageTapAt() {
	return { x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 3) };
}

/** The verdict: states reached, never durations. `r` is the record run.mjs (or the self-test) collected. */
function latticeFillChecks(r) {
	const s = (name, pass, detail) => ({ name, pass: !!pass, detail });
	const path = r.afterPress?.full ? 'one press' : r.afterPress?.hint ? 'the hint, then a tap' : 'neither';
	return [
		s('Present opens on the iPad, with the Stage launcher offered', r.present?.open && r.present?.stageOffered, r.present ? `${r.present.width} px` : 'Present never opened'),
		s('the Stage window opens and its script runs', r.stage?.ready, r.windows ? `${r.windows} windows` : ''),
		s('the Stage says its browser can fill the screen', r.stage?.can, r.stage ? `fullscreenEnabled ${r.stage.can}, unprefixed ${r.stage.unprefixed}` : ''),
		s('the console offers Fill Stage', r.button?.state === 'can' && !r.button?.disabled, r.button ? `data-stage-fill=${r.button.state}` : ''),
		s('pressing Fill Stage fills the Stage, or asks for one tap on it', r.afterPress?.full || r.afterPress?.hint, `path: ${path}; Stage ${r.afterPress?.visible || '?'}; console notice: ${r.notice?.text || 'none'}`),
		s('the Stage ends full screen', r.end?.full, r.taps ? `taps: ${r.taps}` : 'no tap needed'),
		s('the hint is gone once the Stage fills', r.end?.full && !r.end?.hint, r.end?.hint ? `still showing "${r.end.hint}"` : ''),
		s('the console shows Fill Stage pressed', r.buttonAfter?.pressed, r.buttonAfter ? `aria-pressed ${r.buttonAfter.pressed}` : ''),
	];
}

Object.assign(globalThis, { latticeFillHelpers, latticeFillPresentOpen, latticeFillButton, latticeFillNotice, latticeFillStageReady, latticeFillStageState, latticeFillStageTapAt, latticeFillChecks });
