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
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
	const button = (label, within = dialog() || document) => [...within.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') || '') === label);
	/** The Studio's own Present button: the visible one (the pre-paint skeleton and a phone's bar keep other copies). */
	const presentButton = () => [...document.querySelectorAll('button')].find((b) => visible(b) && (b.textContent.trim() === 'Present' || b.getAttribute('aria-label') === 'Present'));
	const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
	const fsOn = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
	return { sleep, until, dialog, visible, button, presentButton, fsEl, fsOn };
}

/** Where the driver's real click or touch opens Present, once the Studio has hydrated. Before its first render the header
 * is the pre-paint skeleton, whose Present button has no handler (present-keepalive-probe.js waits on the same signal). */
async function latticeFillPresentAt() {
	const h = latticeFillHelpers();
	await h.until(() => window.__latticeRenderMetrics, 150000, "the Studio's first render");
	const b = await h.until(() => h.presentButton(), 30000, 'the Present button');
	b.scrollIntoView({ block: 'center' });
	const r = b.getBoundingClientRect();
	return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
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

function latticeFillStageTapAt() {
	return { x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 3) };
}

/** The verdict: states reached, never durations. `r` is the record run.mjs (or the self-test) collected. */
function latticeFillChecks(r) {
	const s = (name, pass, detail) => ({ name, pass: !!pass, detail });
	// The console's `aria-pressed` comes only from the Stage's own `fullscreenchange` beat (stage-window.js `onFull`), so a
	// console that shows Fill Stage pressed is the Stage reporting it is full screen, even where WebDriver loses the Stage.
	const oneFromConsole = !r.afterPress && r.fillTook?.pressed;
	const askFromConsole = !r.afterPress && /Tap or click the Stage/.test(r.fillTook?.notice || '');
	const path = r.afterPress?.full || oneFromConsole ? 'one press' : r.afterPress?.hint || askFromConsole ? 'the hint, then a tap' : 'neither';
	return [
		s('Present opens on the iPad, with the Stage launcher offered', r.present?.open && r.present?.stageOffered, r.present ? `${r.present.width} px, opened by ${r.presentBy || '?'}` : `Present never opened; the page saw: ${r.presentLog || '?'}`),
		s('the Stage window opens and its script runs', r.stage?.ready, `${r.windows || '?'} windows, opened by ${r.stageBy || 'nothing'}${r.stageLog ? `; the page saw: ${r.stageLog}` : ''}`),
		s('the Stage says its browser can fill the screen', r.stage?.can, r.stage ? `fullscreenEnabled ${r.stage.can}, unprefixed ${r.stage.unprefixed}` : ''),
		s('the console offers Fill Stage', r.button?.state === 'can' && !r.button?.disabled, r.button ? `data-stage-fill=${r.button.state}` : ''),
		s('pressing Fill Stage fills the Stage, or asks for one tap on it', r.afterPress?.full || r.afterPress?.hint || oneFromConsole || askFromConsole, `path: ${path}${oneFromConsole || askFromConsole ? ' (read from the console: the Stage was not reachable)' : ''}; Stage ${r.afterPress?.visible || '?'}; console notice: ${r.notice?.text || 'none'}; the console saw: ${r.fillLog || '?'}${path === 'neither' && r.stageTapLog ? `; the Stage saw: ${r.stageTapLog}` : ''}`),
		s('the Stage ends full screen', r.end?.full, r.taps ? `taps: ${r.taps}${r.stageTapLog ? `; the Stage saw: ${r.stageTapLog}` : ''}` : 'no tap needed'),
		s('the hint is gone once the Stage fills', r.end?.full && !r.end?.hint, r.end?.hint ? `still showing "${r.end.hint}"` : ''),
		s('the console shows Fill Stage pressed', r.buttonAfter?.pressed, r.buttonAfter ? `aria-pressed ${r.buttonAfter.pressed}` : ''),
	];
}

Object.assign(globalThis, { latticeFillHelpers, latticeFillPresentAt, latticeFillArmLog, latticeFillLog, latticeFillButtonAt, latticeFillPresentOpen, latticeFillButton, latticeFillNotice, latticeFillStageReady, latticeFillStageState, latticeFillStageTapAt, latticeFillStageWatch, latticeFillStageLog, latticeFillChecks });
