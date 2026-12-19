/**
 * THE FILL STAGE PROBE, the page half (#4016). run.mjs drives it in Mobile Safari in an iPad iOS Simulator;
 * probe.selftest.mjs runs the same steps in Playwright's WebKit. It answers the one question the 🚦 card for #4016 could
 * not: on iPad Safari, does Fill Stage on the console put the Stage window full screen, either in one press or through
 * the Stage's "Tap or click to fill the screen" hint and one tap there?
 *
 * Console window (the Studio, Present open):
 *   latticeFillPresentAt()         once the Studio has hydrated: where the driver's real click opens Present
 *   latticeFillPresentOpen(ms)     Present is open; the Stage launcher is offered (an iPad is at or above `md`)
 *   latticeFillButton(ms)          the console's Fill Stage once the Stage has reported: `data-stage-fill` and `aria-pressed`
 *   latticeFillArmLog() / latticeFillLog()  what the page received of the driver's gestures (a missed tap vs a dead one)
 *   latticeFillButtonAt(label)     where a visible button sits, for a WebDriver touch
 *   latticeFillNotice()            the console's notices (the "Tap or click the Stage once" line on the hint path)
 * Stage window (opened by the driver's real click on Stage):
 *   latticeFillStageReady(ms)      the Stage's own script has run (`data-stage-ready`); what its browser says it can do
 *   latticeFillStageState(ms)      waits up to `ms` for full screen; reports full screen and whether the hint is up
 *   latticeFillStageTapAt()        where to tap: the middle of the Stage, away from the hint
 *   latticeFillStageWatch() / latticeFillStageLog()  what the Stage receives of each tap, and each request's answer
 * latticeFillChecks(r)             the verdict, run in Node on the collected record (it touches no DOM)
 *
 * Every wait is for a state, with a bound (HARD RULE #32); no step judges a duration. Plain browser JS on purpose:
 * WebDriver's execute-script sends source text, not a module.
 */

/**
 * Built on the keepalive probe's helpers (present-keepalive-probe.js is sent ahead of this file: run.mjs and the self-test
 * load both), plus what the Stage needs: a VISIBLE button by label, and both spellings of the Fullscreen API.
 */
function latticeFillHelpers() {
	const k = latticeKeepaliveHelpers();
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const button = (label, within = k.dialog() || document) => [...within.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') || '') === label);
	const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
	const fsOn = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
	return { ...k, visible, button, fsEl, fsOn };
}

/** Where the driver's real click or touch opens Present, once the Studio has hydrated: the keepalive probe's reading. */
function latticeFillPresentAt() {
	return latticeKeepalivePresentAt();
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

/** Log what the page receives of the driver's next gestures (target, coordinates), to tell a missed tap from a dead one. */
function latticeFillArmLog() {
	if (window.__fillLog) return { armed: true };
	window.__fillLog = [];
	for (const type of ['pointerdown', 'touchstart', 'touchend', 'click']) {
		document.addEventListener(
			type,
			(e) => {
				const t = e.target instanceof Element ? e.target : null;
				const b = t?.closest('button');
				const p = e.changedTouches?.[0] || e;
				window.__fillLog.push(`${type}@${Math.round(p.clientX ?? -1)},${Math.round(p.clientY ?? -1)}:${b ? b.getAttribute('aria-label') || b.textContent.trim().slice(0, 20) : t?.tagName || '?'}${e.isTrusted ? '' : '(script)'}~${Math.round(e.timeStamp)}`);
			},
			true,
		);
	}
	return { armed: true };
}

function latticeFillLog() {
	const log = window.__fillLog || [];
	window.__fillLog = [];
	return { events: log.join(' ') || 'no event' };
}

/** Where a visible button sits, in CSS px of the viewport (for a WebDriver touch). */
function latticeFillButtonAt(label) {
	const h = latticeFillHelpers();
	const b = label === 'Present' ? h.presentButton() : h.button(label);
	if (!b) return null;
	const r = b.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), vv: window.visualViewport ? `${Math.round(visualViewport.offsetLeft)},${Math.round(visualViewport.offsetTop)} x${visualViewport.scale}` : '' };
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

/**
 * What the Stage receives of the driver's taps, and what each full-screen request answers. Run 50313350413 tapped the
 * Stage twice after the hint and never filled it, and its screenshot shows a text selection: iOS read the touches as long
 * presses. This records, on the Stage, every touch, click and long-press callout with its time, and wraps the request so
 * each call logs whether the page had user activation and how it ended (resolved, or the rejection's name and message).
 */
function latticeFillStageWatch() {
	if (window.__fillWatch) return true;
	const w = (window.__fillWatch = { t0: performance.now(), events: [] });
	const at = () => Math.round(performance.now() - w.t0);
	const push = (x) => w.events.length < 60 && w.events.push(`${x}~${at()}`);
	window.addEventListener('message', (e) => e.data && e.data.full && push(`message:full=${e.data.full}`), true);
	for (const type of ['touchstart', 'touchend', 'touchcancel', 'click', 'contextmenu', 'fullscreenchange', 'webkitfullscreenchange', 'fullscreenerror', 'webkitfullscreenerror']) {
		// A touchstart also says whether the hint is up: with it gone, the Stage has no tap listener left to ask (run 50323192446).
		const hint = type === 'touchstart' ? () => `(hint=${!!document.querySelector('[data-stage-ask]')})` : () => '';
		(type.includes('fullscreen') ? document : window).addEventListener(type, () => push(`${type}${hint()}`), true);
	}
	document.addEventListener('selectionchange', () => {
		const t = String(getSelection() || '').trim();
		if (t) push(`select:${t.slice(0, 12)}`);
	});
	const root = document.documentElement;
	for (const name of ['requestFullscreen', 'webkitRequestFullscreen']) {
		const real = root[name];
		if (typeof real !== 'function') continue;
		root[name] = function (...a) {
			push(`${name}(active=${navigator.userActivation ? navigator.userActivation.isActive : '?'})`);
			let p;
			try {
				p = real.apply(this, a);
			} catch (e) {
				push(`threw:${e && e.name}`);
				throw e;
			}
			if (p && p.then) p.then(() => push('resolved'), (e) => push(`rejected:${e && e.name}:${String((e && e.message) || '').slice(0, 60)}`));
			return p;
		};
	}
	return true;
}

function latticeFillStageLog() {
	return (window.__fillWatch?.events || []).join(' ');
}

/** The console's Fill Stage now, without waiting: absent where the browser cannot hand the click to the Stage (§16). */
function latticeFillButtonNow() {
	const b = latticeFillHelpers().button('Fill Stage');
	return b ? { present: true, state: b.getAttribute('data-stage-fill'), pressed: b.getAttribute('aria-pressed') === 'true', disabled: b.disabled } : { present: false };
}

/** On the Stage: waits up to `ms` for its pill (pill mode) or full screen, then reports as latticeFillStageState. */
async function latticeFillStagePill(ms = 15000) {
	const h = latticeFillHelpers();
	await h.until(() => document.querySelector('[data-stage-ask]') || h.fsEl(), ms, 'the Stage pill').catch(() => null);
	return latticeFillStageState(0);
}

/** On the Stage: leaves full screen as the browser's own exit does (no key), then waits up to `ms` for the pill. */
async function latticeFillStageExit(ms = 5000) {
	const h = latticeFillHelpers();
	const exit = document.exitFullscreen || document.webkitExitFullscreen;
	if (h.fsEl() && exit) await Promise.resolve(exit.call(document)).catch(() => {});
	await h.until(() => !h.fsEl() && document.querySelector('[data-stage-ask]'), ms, 'the pill after leaving full screen').catch(() => null);
	return latticeFillStageState(0);
}

function latticeFillStageTapAt() {
	return { x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 3) };
}

/** Which way the press went: one press, the hint then a tap, or neither; and whether only the console could say so. */
function latticeFillPath(r) {
	// The console's `aria-pressed` comes only from the Stage's own `fullscreenchange` beat (stage-window.js `onFull`), so a
	// console that shows Fill Stage pressed is the Stage reporting it is full screen, even where WebDriver loses the Stage.
	const fromConsole = !r.afterPress;
	const one = r.afterPress?.full || (fromConsole && r.fillTook?.pressed);
	const asked = r.afterPress?.hint || (fromConsole && /Tap or click the Stage/.test(r.fillTook?.notice || ''));
	const path = one ? 'one press' : asked ? 'the hint, then a tap' : 'neither';
	return { path, ok: !!(one || asked), consoleOnly: fromConsole && !!(one || asked) };
}

/** The detail line of the press step: the path, where it was read, and what the console and the Stage saw. */
function latticeFillPressDetail(r, p) {
	const where = p.consoleOnly ? ' (read from the console: the Stage was not reachable)' : '';
	const stage = p.path === 'neither' && r.stageTapLog ? `; the Stage saw: ${r.stageTapLog}` : '';
	return `path: ${p.path}${where}; Stage ${r.afterPress?.visible || '?'}; console notice: ${r.notice?.text || 'none'}; the console saw: ${r.fillLog || '?'}${stage}`;
}

/** The detail lines of the Present, Stage and tap steps: what the driver did and what each page saw. */
function latticeFillDetails(r) {
	return {
		presentDetail: r.present ? `${r.present.width} px, opened by ${r.presentBy || '?'}` : `Present never opened; the page saw: ${r.presentLog || '?'}`,
		stageDetail: `${r.windows || '?'} windows, opened by ${r.stageBy || 'nothing'}${r.stageLog ? `; the page saw: ${r.stageLog}` : ''}`,
		tapDetail: r.taps ? `taps: ${r.taps}${r.stageTapLog ? `; the Stage saw: ${r.stageTapLog}` : ''}` : 'no tap needed',
	};
}

/** Fill Stage on the console only where the browser can hand it the click (§16): there, live; elsewhere, absent and the pill up. */
function latticeFillButtonStep(r, s) {
	const b = r.button;
	if (b?.present) return s('the console offers Fill Stage, as this browser can hand the click to the Stage', b.state === 'can' && !b.disabled, `data-stage-fill=${b.state}`);
	return s('the console has no Fill Stage, and the Stage shows its pill', !!b && !!r.afterPress?.hint, b ? `pill: ${r.afterPress?.hint || 'none'}` : 'not read');
}

/** After the fill: the console shows Fill Stage pressed (console mode), or leaving full screen brings the pill back (pill mode). */
function latticeFillAfterStep(r, s) {
	if (r.button?.present) return s('the console shows Fill Stage pressed', r.buttonAfter?.pressed, r.buttonAfter ? `aria-pressed ${r.buttonAfter.pressed}` : '');
	return s('leaving full screen brings the pill back', !!r.exit && !r.exit.full && !!r.exit.hint, r.exit ? JSON.stringify(r.exit) : 'not read');
}

/** The taps selected no text: iPadOS selects a word on a tap the Stage leaves selectable (the watcher logs `select:`). */
function latticeFillSelectStep(r, s) {
	if (!r.taps) return s('the taps selected no text', true, 'no tap needed');
	const log = r.stageTapLog || '';
	return s('the taps selected no text', !!log && !/select:/.test(log), log ? (log.match(/select:\S+/g) || ['none']).join(', ') : 'the Stage log was not read');
}

/** The verdict: states reached, never durations. `r` is the record run.mjs (or the self-test) collected. */
function latticeFillChecks(r) {
	const s = (name, pass, detail) => ({ name, pass: !!pass, detail });
	const p = latticeFillPath(r);
	const { presentDetail, stageDetail, tapDetail } = latticeFillDetails(r);
	return [
		s('Present opens on the iPad, with the Stage launcher offered', r.present?.open && r.present?.stageOffered, presentDetail),
		s('the Stage window opens and its script runs', r.stage?.ready, stageDetail),
		s('the Stage says its browser can fill the screen', r.stage?.can, r.stage ? `fullscreenEnabled ${r.stage.can}, unprefixed ${r.stage.unprefixed}` : ''),
		latticeFillButtonStep(r, s),
		s('the Stage fills in one press, or shows its pill', p.ok, latticeFillPressDetail(r, p)),
		s('the Stage ends full screen', r.end?.full, tapDetail),
		s('the pill is gone once the Stage fills', r.end?.full && !r.end?.hint, r.end?.hint ? `still showing "${r.end.hint}"` : ''),
		latticeFillSelectStep(r, s),
		latticeFillAfterStep(r, s),
	];
}

Object.assign(globalThis, { latticeFillHelpers, latticeFillPresentAt, latticeFillArmLog, latticeFillLog, latticeFillButtonAt, latticeFillPresentOpen, latticeFillButton, latticeFillNotice, latticeFillStageReady, latticeFillStageState, latticeFillStageTapAt, latticeFillStageWatch, latticeFillStageLog, latticeFillPath, latticeFillPressDetail, latticeFillDetails, latticeFillButtonNow, latticeFillStagePill, latticeFillStageExit, latticeFillButtonStep, latticeFillAfterStep, latticeFillSelectStep, latticeFillChecks });
