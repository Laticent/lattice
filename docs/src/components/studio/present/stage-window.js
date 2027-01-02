// Stage-window kernel — the AUDIENCE surface, shared (HARD RULE #1).
//
// The Stage is the window the ROOM looks at: the deck, fit to the display, with
// no presenter instruments on it at all. The presenter's own surface is the
// Present overlay on the laptop (the console), which keeps the transport, the
// lens, the slide grid, the notes and the next slide. Why the split exists, and
// why a rename could not have fixed what it fixes:
// engineering/decisions/2026-08-24-stage-console-split.md.
//
// Two pure-ish pieces:
//   • buildStageDoc(opts)   → the single-slide STAGE document (all sections, one
//     shown, uniformly scaled, driven by `postMessage({pv:n})`). ONE document,
//     two hosts: as an iframe `srcdoc` it is the console's own slide card and the
//     rehearsal stage, and with `standalone: true` it is the whole projected
//     window — so what the room sees is pixel-identical to what the presenter is
//     driving.
//   • createStageController(hooks) → the OPENER-side manager: open/close the
//     window (from a user gesture, popup-blocker-safe), the ready handshake,
//     the `{pv}` navigation relay, and Window-Management auto-placement on the
//     external screen.
//
// State rides the held window handle over `postMessage` (not localStorage /
// BroadcastChannel — those are partitioned under file://, and one code path is
// what the self-contained `.html` export player can inherit; see
// 2026-06-16-feybon-export-format.md §2c/§2d).
//
// The Stage is SAME-ORIGIN with its opener (`window.open('')` then a document
// write), which is load-bearing rather than incidental: the console renders the
// audience chrome — the caption crawl and the progress rail — straight into this
// document with a React portal, and aims the Guide cursor at elements inside it.
// A cross-origin stage would have forced all three to be re-implemented in
// inline strings, which is the cost that ruled out architecture S.

import { HOUSE, HOUSE_BODY } from '@/lib/house-look.js';
import outfitUrl from '@/playground/fonts/outfit-600.woff2?url';
import { AGENTS_MARK, agentTag, frameAgentsUrl } from '../../../../../lib/core/frame-agents.mjs';
import remoteRef from '../../../../../lib/core/remote-ref.js';
import { sanitizeStyleText } from '../../../../../lib/core/sanitize-style-text.mjs';
import { drawnLibraryPreload } from '../../../../../lib/plugins/drawn-library.mjs';
import { markupHasDrawnFence } from '../../../../../lib/plugins/drawn-probe.mjs';
import { pluginStyleLinks, pluginStyleUrls } from '../../../../../lib/plugins/plugin-assets.mjs';
import { liveMediaAttr } from '../../../lib/live-media-attr';
import { sanitizeSlideHtml } from '../../../lib/sanitize-slide-html.js';
import { previewDiagramsAttr } from '../../../playground/deck-preview.js';
import { slideBox } from '../../../playground/frame-css.js';
import { PAGE_SCRIPT_NONCE } from '../../../playground/page-script-nonce.js';
import { previewCspMeta } from '../../../playground/preview-csp.js';
import { SMOKE_CSS } from './smoke.js';
import { STAGE_CHROME_CSS } from './stage-chrome.js';

/**
 * The single-slide stage document — one `<section>` of `html` shown at a time,
 * centered and uniformly scaled to fit, the slide box pinned through frame-css so
 * container-query layouts resolve against the real `@size` (preview parity).
 * `show(n)` is driven from the parent via `postMessage({pv:n})`. A no-zoom
 * viewport + touch-action kill the iOS double-tap jolt.
 *
 * `standalone` promotes the same document from an iframe payload to a WINDOW the
 * room looks at. It adds exactly three things and no chrome:
 *   • the two empty hosts the console portals the audience chrome into
 *     (`#fey-cc`, `#fey-rail`) plus their shared stylesheet;
 *   • the opener handshake — `{stage:'ready'}` once the fit is live, and
 *     `{stage:'closed'}` on unload, so the console stops driving a window that is
 *     gone the instant it goes — rather than up to one 2s liveness poll later,
 *     mid-sentence. (Whether that also gets SAID out loud is a separate question,
 *     answered by `onLost` below: a window the presenter closed by hand is not
 *     announced back to them.);
 *   • `f` for fullscreen, because auto-fullscreening a popup from the opener's
 *     gesture is not something a browser is obliged to allow (§7 of the decision
 *     note); when it is declined, this key is the whole fallback.
 * All three are gated on `window.opener`, which is null in an iframe — so they are INERT
 * in the srcdoc hosts. Not "byte-identical", which is what this said and was not true:
 * `#fey-view` is a new wrapper and `#fey-stage` gained `flex-direction: column`, both
 * unconditionally. Behaviorally equivalent (the chrome row is absent, so the view box IS
 * the stage box), but the cell named for this claim only asserts the ABSENCE of three
 * strings and could never have seen the difference — so the comment is the only place the
 * distinction can live, and it may as well be accurate.
 */
export function buildStageDoc({ html, width, height, bg, css, runtimeUrl, dagreUrl = '', a11yDefs = '', pad = { factor: 0.012, floor: 0 }, standalone = false, chromeDecls = '', token = '', lang = 'en', webOrigins = /** @type {string[]} */ ([]) }) {
	// Web images the reader has not allowed become the drawn placeholder (trio follow-up 11),
	// BEFORE the sanitizer, so it sees the final markup; the policy below refuses the rest.
	// The site's own origin is not a web image: it serves the `sample:` art (remote-ref.js withOwnOrigin).
	const web = remoteRef.blockWebImages(html, remoteRef.withOwnOrigin(webOrigins));
	html = sanitizeSlideHtml(web.html); // #616 T-CONTENT — strip script before the same-origin stage srcdoc
	const sw = width;
	const sh = height;
	const padF = Number(pad.factor);
	const padFl = Number(pad.floor || 0);
	// Resolve the runtime URL to ABSOLUTE, and it is load-bearing on BOTH hosts. The
	// Stage window is `window.open('')` + a document write, so its base URL is
	// `about:blank` — a root-relative `/…/runtime.js` then fails to resolve and the
	// parser-blocking script stalls the inline reveal/fit scripts after it (slides
	// render but stay hidden & unscaled). It was the retired presenter popup's iframes
	// that first hit this, for the same reason and one nesting level deeper. Absolute
	// resolves identically for the in-page stage (base = page).
	const rt = (() => {
		try {
			return new URL(runtimeUrl, location.href).href;
		} catch {
			return runtimeUrl;
		}
	})();
	// The fit, the transport and the opener handshake are the `stage-fit` agent (frame-agents.mjs),
	// a same-origin file: this document inherits the console's script policy, which allows no inline script.
	const agents = frameAgentsUrl(rt);
	// The audience chrome's two hosts — EMPTY. Nothing in this document ever writes to
	// them; the console portals React into them across the same-origin boundary, so the
	// caption crawl and the rail have exactly one implementation and it is the one the
	// console already renders when no Stage is open.
	//
	// OVER THE SLIDE, not below it (owner, 2026-12-05: "for stage the slide being presented should be fullscreen
	// without any controls"). The row used to take real height under the slide, so the deck lost its bottom band to a
	// caption crawl and a rail. Now the slide owns the whole window and the row floats on its bottom edge: captions as
	// the closed-caption plate Present's immersive layout already draws (`.fey-cc-over`, stage-chrome.js), and the rail
	// shown only for a beat after a slide change or a touch at this machine (`.on`, the stage-fit agent).
	const chrome = standalone ? '<div id="fey-chrome" class="fey-chrome"><div id="fey-cc" class="fey-cc-over"></div><div id="fey-rail"></div></div>' : '';
	// NO CONTROLS. The Stage carried an auto-hiding transport bar (prev, counter, next, full screen) until 2026-12-05,
	// when the owner asked for a Stage that is the slide and nothing else. Whoever stands at this machine still drives
	// it with every verb the parity rule names — arrows, Space, Page keys, Home/End, the wheel, a swipe — plus `f` or a
	// double-click for full screen (the stage-fit agent, lib/core/frame-agents.mjs). The console is the transport.
	// Every script this document writes carries the page's nonce, and its CSP refuses any script
	// without it, so a `<script>` or inline handler that got past the sanitizer does not run
	// (followups 3048-p10; the same seal the Studio preview has, single-slide-render.ts).
	const n = ' nonce="' + PAGE_SCRIPT_NONCE + '"';
	return (
		// `<html lang>`, like the two sibling builders (deck-preview.js, share-export.ts). This
		// one omitted it, so the Stage — the surface an AUDIENCE actually looks at — shipped a
		// document with no declared language: a screen reader falls back to the UI language and
		// a browser picks a default voice by it. Sanitized to `[A-Za-z0-9-]` exactly as
		// deck-preview does, because the deck's front matter is untrusted (HARD RULE #22) and
		// this value lands in an attribute.
		// `data-feybon-live-media`: the audience watches this live, so a picture still loading shows
		// the Underpainting (lib/core/image-painting.js) rather than an empty panel.
		// `data-feybon-chromeless`: the audience watches, nobody acts on the slide, so the runtime
		// draws no reader chrome (a code block's copy buttons, lib/core/code-copy.mjs).
		// `data-feybon-preview`: the runtime settles only the faces laid-out text uses
		// (lib/runtime/index.js `isPreviewFonts`) instead of force-loading every declared face
		// (28 files, the emoji subsets among them), which held the reveal below to its full font
		// backstop. Every slide here is laid out (hidden by `visibility`, never `display:none`),
		// so the faces of the slides ahead are still in flight before the audience reaches them.
		'<!doctype html><html lang="' + (String(lang || 'en').replace(/[^A-Za-z0-9-]/g, '') || 'en') + '"' + previewDiagramsAttr(!!runtimeUrl && markupHasDrawnFence(html)) + liveMediaAttr() + ' data-feybon-chromeless data-feybon-preview><head><meta charset="utf-8">' +
		// Remote-subresource containment, before any content (#1753). The Stage renders the
		// same untrusted deck HTML the other preview frames do, so it takes the same policy.
		previewCspMeta({ assetUrls: pluginStyleUrls(runtimeUrl, html), webOrigins, blocked: [...web.blocked, ...remoteRef.webRefsInCss(css)], scriptNonce: PAGE_SCRIPT_NONCE }) +
		(standalone ? '<title>Stage</title>' : '') +
		'<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">' +
		// A plugin's document stylesheet (KaTeX's), beside the runtime, only when the stage holds its output.
		pluginStyleLinks(runtimeUrl, html) +
		'<style>html,body{margin:0;padding:0;height:100%;background:' + bg + ';overflow:hidden;touch-action:manipulation;}' +
		'#fey-stage{position:fixed;inset:0;display:flex;flex-direction:column;overflow:hidden;visibility:hidden;}' +
		'#fey-view{position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;}' +
		'#fey-fit{overflow:hidden;}' +
		'#fey-film{position:relative;transform-origin:top left;}' +
		'#fey-film .feybon{margin:0;padding:0;}' +
		// The chrome row's own typography, and it lives HERE rather than in the shared sheet
		// on purpose: `stage-chrome.js` is injected into the console too, where a font-family
		// would overwrite the site's. The deck's sheet brings Outfit with it (deck-render.ts
		// `previewFontFaceCss`), so the audience chrome names the house face, with its stand-ins.
		'#fey-chrome{position:absolute;left:0;right:0;bottom:0;z-index:30;pointer-events:none;padding:0 clamp(16px,4vw,48px) clamp(10px,1.6vh,18px);' +
		// The chrome's PALETTE, baked in. It is not painted from the opener any more —
		// that ran one step after the chrome first rendered, and in that window
		// `color-mix(in srgb, var(--text-muted) …, transparent)` had no color to mix, so
		// it resolved invalid and fell back to `canvastext`: measured at 1.12:1 against
		// this letterbox. A built document should not need a second party to be legible.
		// The opener still writes these inline for a LIVE palette change (`paintStageTokens`),
		// and inline beats this rule, which is the ordering we want.
		(standalone ? chromeDecls : '') +
		'font-family:' + HOUSE_BODY + ';line-height:1.4;}' +
		// BORDER-BOX, and SCOPED to the chrome row. A bare `*{box-sizing:border-box}` would
		// reach the deck as well, and the deck's own sheet is the authority on how the deck
		// measures — this row is the only thing here that is ours. Without it the row's own
		// side padding is ADDED to its stretched width and the rail is clipped off the edge
		// of the display (measured: 1376px of chrome in a 1280px window).
		'#fey-chrome,#fey-chrome *{box-sizing:border-box;}' +
		// The caption plate sits in the row's flow above the rail (`.fey-cc-over` is absolute in Present's slide frame),
		// and the rail fades: at rest the room sees the slide alone. The agent adds `.on` for a beat on a slide change or
		// on input at this machine, and `fey-idle` on the root hides the pointer while nobody is moving it, except over the
		// Fill Stage pill's tap layer on a touch-only screen (`data-stage-asking`): there it must read as clickable, so iOS
		// sends a tap's click (§15.6, §16).
		// Standalone only, so the srcdoc hosts are byte-for-byte what they were. The rail stays shown while it holds
		// keyboard focus (`:focus-within`): a segment someone clicked or tabbed to must not fade out under the key.
		(standalone
			? '#fey-cc.fey-cc-over{position:relative;left:auto;right:auto;bottom:auto;}' +
				'#fey-rail{opacity:0;transition:opacity .3s ease;}#fey-rail.on,#fey-rail:focus-within{opacity:1;pointer-events:auto;}' +
				'@media (prefers-reduced-motion:reduce){#fey-rail{transition:none;}}' +
				'html.fey-idle:not([data-stage-asking]),html.fey-idle:not([data-stage-asking]) *{cursor:none!important;}'
			: '') +
		// The two hosts are the PORTAL TARGETS, and React renders its own root inside each —
		// so a host that shrink-wraps hands its child a zero-width box to be `width:100%` of.
		// Measured: `#fey-rail` came out 12px wide and `#fey-cc` 0x0, i.e. an invisible rail
		// and no captions at all, on the surface where that is least recoverable.
		'#fey-cc,#fey-rail{width:100%;}' +
		slideBox(sw, sh) +
		// HARD RULE #22, stylesheet channel — the deck's composed sheet is caller
		// influenced (a Studio theme's label/description sit in its comment header), and
		// a `</style>` in it would end this element and turn the remainder into markup in
		// the stage window. Everything above is ours; `css` is not.
		sanitizeStyleText(css) +
		// AFTER the deck, not before. Source order breaks a specificity tie, and a deck's
		// composed sheet is thousands of rules of someone else's CSS — every one of them
		// authored without knowing this row exists. Our selectors are all `.fey-*`, which
		// no deck uses, so putting them last costs the deck nothing and removes the whole
		// class of "a theme quietly restyled the room's captions".
		(standalone ? STAGE_CHROME_CSS + SMOKE_CSS : '') + '</style>' +
		// The diagram library's fetch starts with the document, not after the runtime boots.
		(runtimeUrl && markupHasDrawnFence(html) ? drawnLibraryPreload(runtimeUrl).replaceAll('<link rel="preload" as="script"', '<link rel="preload" as="script"' + n) : '') +
		'</head><body>' +
		a11yDefs + '<div id="fey-stage"><div id="fey-view"><div id="fey-fit"><div id="fey-film">' + html + '</div></div></div>' + chrome + '</div>' +
		// The font gate goes AFTER `#fey-stage`, unlike the srcdoc builders, which put it in <head>.
		// The controller writes this document with `document.write`, which stops at a `<script src>`
		// until the file loads. `toggle()` asks `isOpen()` the moment the write returns, and
		// `isOpen()` looks for `#fey-stage`. With the gate in <head> the marker was not parsed yet,
		// so every Stage that opened also raised "Allow pop-ups…" and dropped `stageWanted`. Placed
		// here it still runs before the runtime and the reveal (classic scripts run in order), and
		// nothing outside this window polls its flag. See lib/core/preview-font-gate.mjs.
		agentTag(agents, 'fontgate', {}, n) +
		// No diagram library tag: the runtime's plugin host loads Mermaid's (the plugin's
		// payload) from beside `runtimeUrl` when the stage holds a fence.
		// The dagre layout engine, for a stage carrying a drawn graph chart. Gated on the
		// SANITIZED html above, not on a caller flag — `data-sc-model` is emitted only by a
		// state chart's DEFAULT variant, the only one the runtime's pass draws, and
		// `data-fc-model` by every flowchart.
		//
		// BEFORE the runtime tag, which is the mechanism: both are classic scripts, so they
		// run in document order, and the pass reads `globalThis.__feybonDagre` synchronously
		// on its first draw. Absent → a branching machine lays out on the grid, and the
		// runtime says so on the console.
		(dagreUrl && (html.indexOf('data-sc-model') !== -1 || html.indexOf('data-fc-model') !== -1)
			? '<scr' + 'ipt' + n + ' src="' + dagreUrl + '"></scr' + 'ipt>' : '') +
		'<scr' + 'ipt' + n + ' src="' + rt + '"></scr' + 'ipt>' +
		// The reveal waits for this document's OWN faces, not just for one frame.
		// `#fey-stage` is `visibility:hidden` until the line below flips it, so the
		// fallback-metric solve already happens off-screen; the defect was that the
		// flip did not wait for the swap. It matters more here than in the editor
		// preview: under `standalone` this document is the top-level window an
		// AUDIENCE is watching, so the shift lands on a projector. Never holds
		// forever — see lib/core/preview-font-gate.mjs.
		agentTag(agents, 'stage-reveal', {}, n) +
		agentTag(agents, 'stage-fit', { sw, sh, padf: padF, padfl: padFl, tok: String(token || '') }, n) +
		'</body></html>'
	);
}

/**
 * Put the Stage on the EXTERNAL screen, and try to fill it.
 *
 * This is the code #1805's predecessor already had — it just pointed the wrong
 * window at it. Under the split the window that belongs on the projector is the
 * one carrying the deck, and the browser stays on the laptop with the console.
 *
 * Enhancement only: no Window Management permission, no second screen, or a
 * refusal, and the presenter drags the window themselves. Resolves to whether we
 * found an external screen to aim at — the DETECT half of §7's "detect to decide
 * whether to offer; verify the outcome to decide whether it worked". The VERIFY
 * half is `fillExternalScreen` below, and it runs later for a reason given there.
 */
async function autoPlaceStage(win) {
	let placed = false;
	try {
		if ('getScreenDetails' in window) {
			const details = await window.getScreenDetails();
			// NOT-CURRENT FIRST, then prefer a non-internal one among those.
			//
			// The order matters and the original had it inverted: `find((s) => !s.isInternal)
			// || find((s) => s !== currentScreen)` reads as "an external screen, or failing
			// that any other screen", but the second arm is UNREACHABLE whenever any screen
			// reports `isInternal: false` — and on hardware that does not flag its internal
			// panel, EVERY screen reports that. So the first arm matched `screens[0]`, which
			// is as likely to be the laptop as the projector, and the fallback written for
			// exactly that hardware never ran. Measured: two unflagged screens placed the
			// Stage at (0, 0) — on top of the console the presenter drives from.
			//
			// Excluding the current screen FIRST is the rule that actually expresses the
			// intent: the Stage belongs on a surface that is not the one showing the console.
			const others = details.screens.filter((s) => s !== details.currentScreen);
			const ext = others.find((s) => !s.isInternal) || others[0];
			if (ext) {
				win.moveTo(ext.availLeft, ext.availTop);
				// resizeTo before the fullscreen attempt, so a browser that declines still
				// leaves the room a display-filling window rather than a 1280×720 box in a
				// corner. availWidth/Height exclude the OS bars, which is what we want.
				try {
					win.resizeTo(ext.availWidth, ext.availHeight);
				} catch {
					/* some browsers refuse to resize a window they did not size */
				}
				placed = true;
			}
		}
	} catch {
		/* permission denied / unsupported */
	}
	return placed;
}

/**
 * Fill the external display — AFTER the deck document is live, and only when we
 * actually placed the window on one.
 *
 * Both halves of that sentence are measured corrections. `document.open()` destroys
 * `documentElement`, and fullscreen exits with it, so requesting it during `toggle()`
 * either targeted the HOLDING page (which the deck write then replaced, dropping the
 * room back to a window) or reported `full: true` for a document that no longer
 * existed. And requesting it unconditionally meant a single-screen laptop could have
 * the Stage cover the console — the surface the presenter drives from.
 */
async function fillExternalScreen(win) {
	try {
		const doc = win.document;
		const root = doc.documentElement;
		// BOTH SPELLINGS, as `docs/src/lib/fullscreen.ts`: an older WebKit offers only `webkitRequestFullscreen`, which
		// returns nothing rather than a promise, so its answer is read from its change or error event, briefly.
		const req = root.requestFullscreen || root.webkitRequestFullscreen;
		if (!req) return false;
		const p = req.call(root);
		// BOUNDED: a request can stay pending with no answer (iOS Simulator run 50353021868, the Stage tab behind the
		// console), and an unbounded wait would never ask the Stage. Past 1 s it counts as declined; a late success still
		// beats `full` from the Stage's own `fullscreenchange`.
		if (p && typeof p.then === 'function') await Promise.race([p, new Promise((done) => setTimeout(done, 1000))]);
		else await new Promise((done) => {
			const t = win.setTimeout(done, 600);
			const settle = () => { win.clearTimeout(t); done(); };
			doc.addEventListener('webkitfullscreenchange', settle, { once: true });
			doc.addEventListener('webkitfullscreenerror', settle, { once: true });
		});
		return !!(doc.fullscreenElement || doc.webkitFullscreenElement);
	} catch {
		return false; // declined — the Stage's own `f` key is the fallback
	}
}

/**
 * Can this browser DELEGATE a click's activation to another window for full screen (Capability Delegation:
 * `postMessage(msg, { targetOrigin, delegate: 'fullscreen' })`)? A browser converts the options object by its own list
 * of members and reads only those it knows, so a getter on `delegate` runs exactly where the option exists. It returns
 * nothing, so nothing is delegated and no activation is needed: the answer does not depend on when the probe runs.
 * The message it sends (`{fillProbe}`) means nothing to the Stage.
 */
export function canDelegateFullscreen(/** @type {Window} */ w) {
	let known = false;
	const options = {
		targetOrigin: location.origin,
		get delegate() {
			known = true;
			return undefined;
		},
	};
	try {
		w.postMessage({ fillProbe: 1 }, /** @type {any} */ (options));
	} catch {
		/* the window is going away; the answer stands */
	}
	return known;
}

/** Whether the Stage window is full screen now (both spellings), or null when its document cannot be read. */
function stageIsFull(/** @type {Window} */ w) {
	try {
		const d = /** @type {any} */ (w.document);
		return !!(d.fullscreenElement || d.webkitFullscreenElement);
	} catch {
		return null;
	}
}

/** Take the Stage window out of full screen (both spellings); already out is fine. */
async function exitStageFull(/** @type {Window} */ w) {
	try {
		const d = /** @type {any} */ (w.document);
		await (d.exitFullscreen || d.webkitExitFullscreen).call(d);
	} catch {
		/* already out */
	}
}

/**
 * Ask the Stage to fill itself: `{full:"ask"}`, answered by its `full` or `ask` beat. The Stage asks for full screen
 * itself, and only when that is refused shows the tap hint and beats `ask`. The message DELEGATES this click's
 * activation (Capability Delegation): Chrome and Edge then let the Stage fill in one press, with no hint (measured in
 * Chromium: refused without `delegate`, filled with it). It runs only in "console" mode, where the browser can delegate
 * (§16): Safari and Firefox have no console button, and the Stage's own pill takes their tap. If the Stage's request
 * is refused anyway, it shows its pill and beats `ask`, and the console says so.
 * @returns {Promise<'full'|'asked'|'none'>}
 */
function askStageToFill(/** @type {Window} */ w) {
	/** @type {(r: 'full'|'asked'|'none') => void} */
	let finish = () => {};
	const answer = new Promise((done) => {
		// 2.5 s: the Stage may answer only after its own 1 s bound on a request that hangs (§15.5), plus the message trip.
		const t = setTimeout(() => finish('none'), 2500);
		finish = (r) => {
			clearTimeout(t);
			window.removeEventListener('message', hear);
			done(r);
		};
		function hear(/** @type {MessageEvent} */ e) {
			if (e.source !== w || e.origin !== location.origin || !e.data) return;
			if (e.data.stage === 'full') finish('full');
			else if (e.data.stage === 'ask') finish('asked');
		}
		window.addEventListener('message', hear);
	});
	try {
		w.postMessage({ full: 'ask' }, { targetOrigin: location.origin, delegate: 'fullscreen' });
	} catch {
		try {
			w.postMessage({ full: 'ask' }, location.origin); // a browser without the options form
		} catch {
			finish('none');
		}
	}
	return /** @type {Promise<'full'|'asked'|'none'>} */ (answer);
}

/** A per-open identifier for one Stage document. Not a secret and not a nonce in the
 *  crypto sense — it only has to be unlikely to collide with another window's beat, so
 *  the console can recognize its own Stage's unload message when `e.source` no longer
 *  can (see `onMsg`). */
function stageToken() {
	return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * The opener-side Stage manager. Hooks:
 *   • getDoc()  → the stage document string, or '' while the engine render is
 *     still in flight (the window opens on the gesture and fills in after).
 *   • getIndex() → the slide the console is on, posted the moment the Stage says
 *     it is ready.
 *   • onChange(win, rewriting) → the live Stage window, or null. The console holds this in
 *     state: it is the portal host for the audience chrome and the root the
 *     Guide's cursor is mounted into, so "the Stage went away" has to be a
 *     rendered state, not a flag. `rewriting` is true on the null a REWRITE sends
 *     (the host nodes are gone until the new document says `ready`, and the Stage
 *     is still open): the console lets go of its portals, and keeps the presenter
 *     view, its talk clock and the Stage pill, which a real close takes down.
 *   • onNav(action) → a gesture made ON the Stage — 'next' | 'prev' | 'first' |
 *     'last'. DEFAULTED, and that default is load-bearing rather than cosmetic:
 *     these parameters carry no JSDoc types, so TypeScript infers the option bag
 *     from the destructuring and every un-defaulted key becomes REQUIRED. Adding
 *     this one without a default broke twelve existing call sites at
 *     `astro check` time while `vitest` — which does not typecheck — stayed green.
 *   • onLost(reason) → the Stage stopped carrying the deck and NOBODY MEANT IT. `unloaded` is the
 *     third reason: the deck document loaded without its agents file, so it cannot fit or follow
 *     (`watchAgents`).
 *   • onRecovered() → a deck reported `unloaded` sent `ready` after all (a slow load past the deadline),
 *     so the presenter can take back the advice to reload. Optional.
 *     Separate from `onChange(null)` because the two need opposite treatment:
 *     the console reverting to plain Present is the visible fact, and whether
 *     the ROOM still has the deck is the one a presenter mid-sentence needs
 *     said out loud. `reason` names an OBSERVED STATE, never a guessed cause:
 *     `'navigated'` — the window is still there and is not our deck any more (a
 *     link click, a reload, a Back, or a renderer that died and left an error
 *     page in it) — or `'gone'`, the window is not there at all and never said
 *     goodbye.
 *
 *     AN EARLIER DRAFT NAMED CAUSES — "a crash, a discarded tab, a projector
 *     that lost power" — and all three were wrong. A crashed or discarded tab
 *     keeps `closed === false`, so it arrives as `'navigated'`; and a projector
 *     losing power changes nothing observable here at all, because the window is
 *     fine and it is the DISPLAY that went. (Measured while checking this: a
 *     popup shares its opener's renderer, so a Stage renderer crash generally
 *     takes the console down with it and no code here runs.) What this file can
 *     see is whether the window is still there. That is what the names say.
 *
 *     THREE TEARDOWN PATHS, TWO OF THEM DELIBERATE, AND THE SPLIT IS THE POINT.
 *     `close()` (the pill, `S`) announces nothing — the presenter pressed it.
 *     Neither does the window the presenter closes BY HAND: they closed it, and
 *     a notice for an act you just performed is the noise that teaches a
 *     presenter to ignore the notice that matters. What is left — a navigated
 *     window and a beatless disappearance — is exactly the set where the room
 *     went dark without anyone asking, and that set is what `onLost` announces.
 *     Before this it fired for a hand-close too, so the sentence "Stage
 *     disconnected" was as likely to mean "you closed it" as "the room lost the
 *     deck".
 *   • onPlaced({ placed, full }) → the outcome of the auto-placement attempt.
 *   • onStuck() → a deck document went into the window and did not say `ready`
 *     within READY_DEADLINE_MS. The console let go of its captions and rail when the
 *     Stage was pressed (or the rewrite began), and only `ready` hands them to the
 *     Stage, so a document whose runtime died (or is still loading) would leave them
 *     on neither surface. The console takes them back and keeps the window: a late
 *     `ready` still hands them to the Stage, as with #3307's player watch.
 *
 * Returns { toggle, write, show, close, isOpen }. `toggle()` MUST run in a user
 * gesture (popup-blocker-safe). The manager owns its own `message` listener
 * lifecycle and trusts only its held handle (`e.source`).
 */
export function createStageController({ getDoc, getIndex, getStep = /** @type {(() => number|null|'next'|'prev'|'jump') | null} */ (null), onChange, onLost, onRecovered = /** @type {(() => void) | null} */ (null), onPlaced, onStuck = /** @type {(() => void) | null} */ (null), onNav = /** @type {((action: string) => void) | null} */ (null), onFull = /** @type {((state: { can: boolean, full: boolean }) => void) | null} */ (null), onMode = /** @type {((mode: 'console'|'pill') => void) | null} */ (null) }) {
	let stageWin = null;
	/** How this browser fills the Stage (§16), decided when the window opens: 'console' or 'pill'. */
	let fillMode = /** @type {'console'|'pill'} */ ('pill');
	/** Has THIS document announced itself? Reset on every (re)write, because a
	 *  rewrite replaces the listener that answered last time. */
	let ready = false;
	/** The `ready` deadline for the deck document last written (`onStuck`). A product
	 *  deadline, not a test wait: the engine boots in about a second, so a document that has
	 *  said nothing in twenty is dead or very slow, and the presenter needs the console's
	 *  captions back meanwhile. Nothing is closed: a late `ready` still lands. */
	let readyTimer = 0;
	const READY_DEADLINE_MS = 20_000;
	const stopReadyDeadline = () => {
		if (readyTimer) window.clearTimeout(readyTimer);
		readyTimer = 0;
	};
	/** The doc string currently written into the window — so a `write()` fired by
	 *  an unrelated re-render doesn't tear down a live Stage and re-run the
	 *  engine's boot for no change. */
	let written = '';
	/** Waiting for the FIRST deck document in this window (`whenDeckWritten`), resolved by `paint` or let go by `teardown`. */
	let deckWaiters = /** @type {((ok: boolean) => void)[]} */ ([]);
	const settleDeckWaiters = (ok) => {
		const list = deckWaiters;
		deckWaiters = [];
		for (const done of list) done(ok);
	};
	/**
	 * Resolves true once a DECK document (not the holding page) is in the window, false if the window goes first.
	 * The fill waits on it: writing a document replaces `documentElement`, and fullscreen exits with it. The deck
	 * used to be built when Present opened, so it was nearly always in before placement finished; it is built
	 * when the Stage opens now (PresentOverlay `stageWanted`), so the fill has to wait for it.
	 */
	const whenDeckWritten = () => (written && written !== HOLDING ? Promise.resolve(true) : new Promise((done) => deckWaiters.push(done)));
	/** Baked into every document this controller writes and echoed in that document's
	 *  beats. Per CONTROLLER rather than per open, because the deck document is built
	 *  asynchronously and often BEFORE the window exists — a per-open token could not be
	 *  in it. That it outlives one window is handled where it is read (`onMsg`), by
	 *  requiring the window to actually be gone before a token-matched goodbye counts. */
	const token = stageToken();
	let pollId = 0;
	/** Bumped every time this controller starts or stops owning a window. A loss
	 *  classification is in flight for up to `CLOSED_GRACE_MS` (below), and a presenter who
	 *  re-opens the Stage inside that window must not be handed a notice about the one that
	 *  just went. The sequence captured at schedule time is what makes the pending answer
	 *  stale rather than wrong. */
	let ownSeq = 0;
	/** The pending step of a loss classification, so it can be CANCELED rather than merely
	 *  ignored. `ownSeq` already stops a stale answer being announced, but the chain itself
	 *  went on scheduling — up to twelve more timers belonging to a window this controller
	 *  had already let go of. Harmless in a browser and NOT harmless anywhere the timer can
	 *  outlive its globals: it surfaced as `ReferenceError: window is not defined` fired
	 *  after a jsdom environment was torn down, which vitest reports as an unhandled error
	 *  beside a green suite — the exact "passes for a reason other than the one it names"
	 *  shape this file keeps producing. An owned handle is also simply the honest lifetime:
	 *  the chain belongs to the window that went, and teardown is per-window. */
	let lossTimer = 0;

	// The holding page, written synchronously inside the gesture. Without it the
	// room watches `about:blank` for as long as the deck takes to render, which on a
	// cold engine is seconds — and a blank white window on a projector reads as a
	// crash. Deliberately not the chrome stylesheet: it is three lines of inline CSS
	// so it cannot itself be waiting on anything. Its words are in the house look: dark in both modes, like the
	// letterbox that follows it, in Outfit from the file the Studio has already loaded (`swap`: the words never wait for it).
	/** How long a written deck document has to show the agents file's mark (`watchAgents`). */
	const AGENTS_DEADLINE_MS = 10_000;
	let agentsTimer = 0;
	/** The document `unloaded` was reported for, until its `ready` proves the report early (onRecovered). */
	let unloadedDoc = '';
	const HOLDING =
		'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Stage</title>' +
		'<style>@font-face{font-family:Outfit;font-weight:100 900;font-display:swap;src:url("' + new URL(outfitUrl, location.href).href + '") format("woff2")}' +
		'html,body{margin:0;height:100%;background:' + HOUSE.dark.bg + ';color:' + HOUSE.dark['text-body'] + ';' +
		'font-family:' + HOUSE_BODY + ';display:flex;align-items:center;justify-content:center}' +
		'p{font-size:1.125rem;font-weight:500}</style></head><body id="fey-holding"><p>Preparing the stage…</p></body></html>';

	/**
	 * Is the Stage still OUR document?
	 *
	 * `closed` is not the question, and assuming it was is what left a navigated Stage
	 * driving a console that had no idea. A window the presenter clicked a deck link in,
	 * reloaded, or went Back in is `closed === false` and is not the Stage any more.
	 * Measured in Chromium: a same-origin navigation changes `location.href`, and a
	 * cross-origin one makes reading it THROW. Both are answered here, in one place.
	 */
	/**
	 * Can we still TOUCH the window? Open, and not cross-origin.
	 *
	 * Separate from `alive()` because a freshly opened popup is reachable and carries no
	 * marker yet — it is empty until we write one. Requiring the marker in order to write
	 * it was a deadlock: nothing was ever painted, so the Stage never opened at all.
	 */
	function reachable() {
		if (!stageWin || stageWin.closed) return false;
		try {
			return !!stageWin.document;
		} catch {
			return false;
		}
	}

	function alive() {
		if (!reachable()) return false;
		try {
			// OUR OWN MARKER, not the URL. A `window.open('')` reports `about:blank` at the
			// instant it opens and the opener's href once written into, so an href captured at
			// open never matches again — and a URL comparison would depend on the Studio's own
			// routing besides. Every document this controller writes carries `#fey-stage` (the
			// deck) or `#fey-holding` (the "Preparing the stage…" page); a page the window was
			// NAVIGATED to carries neither. Reading `.document` at all THROWS once the window is
			// cross-origin, which is the same answer by a different route.
			const d = stageWin.document;
			return !!d && !!(d.getElementById('fey-stage') || d.getElementById('fey-holding'));
		} catch {
			return false; // cross-origin: not ours any more, and we can no longer look
		}
	}

	// ── DID IT DIE, OR DID SOMEONE CLOSE IT? ────────────────────────────────────────
	//
	// `closed` is the only discriminator the platform offers, and READING IT ONCE IS THE
	// WRONG WAY TO ASK IT. Measured on real Chromium, holding the handle and sampling it from
	// the moment the `{stage:'closed'}` beat arrives (the probe itself, and the same table for
	// WebKit and Firefox, are in 2026-08-24-stage-console-split.md §13):
	//
	//   teardown path            at the beat   next task   +50ms   +200ms
	//   hand-close (the X)          false        false     true     true
	//   opener close()              true         true      true     true
	//   navigate same-origin        false        false     false    false
	//
	// So a synchronous read files EVERY hand-close as a navigation — the flag has simply
	// not flipped yet when the dying document's own unload beat reaches us. A navigated
	// window, by contrast, never flips: it is still open, showing someone else's page. That
	// asymmetry is what makes sampling sound rather than merely lucky — waiting can only
	// ever turn "not closed yet" into "closed", so the grace window costs the navigation
	// case a late notice and the close case nothing at all.
	//
	// The REVERT is not delayed by any of this; `teardown()` has already run. Only the
	// sentence waits.
	//
	// THE GRACE IS NOT THE VERDICT. A navigation is announced on EVIDENCE: the window still open, holding a document
	// that is not ours (or that we can no longer read, a foreign origin). A window that is still open on OUR document
	// has not navigated anywhere; it is a hand-close whose flag has not flipped yet, and it is given until the hang
	// guard to flip. The flag used to be given 600 ms and no more, and a loaded WebKit took longer: three e2e workers
	// announced "Stage disconnected" for a window the presenter had just closed (stage-window.spec.ts, the hand-close
	// cell, 1 run in 10; followups.d/3101-p4).
	const CLOSED_GRACE_MS = 600; // the earliest a navigation is announced, so a quick re-open still cancels it
	const CLOSED_HANG_MS = 10_000; // a window still open on our own document this long after its goodbye is reported
	const CLOSED_STEP_MS = 50;
	/** Does `w` show a document that is NOT ours: someone else's page, or one we may no longer read? `null` while
	 *  there is no document to judge (the window between documents), which is no evidence either way. */
	function navigatedAway(w) {
		try {
			const d = w.document;
			if (!d) return null;
			return !(d.getElementById('fey-stage') || d.getElementById('fey-holding'));
		} catch {
			return true; // cross-origin: the window is open and showing a page that is not ours
		}
	}
	/**
	 * Publish where the classification stands on `<html data-stage-loss>`: `classifying` while it walks, then
	 * `closed` (the presenter closed it: say nothing), `navigated` (say so), `gone` (the liveness poll's window
	 * vanished with no goodbye: say so), `cancelled` (a later beat or a new Stage took over) or `unreadable`. The e2e spec that holds "a hand-close says nothing" waits for an end state instead
	 * of sleeping past the grace window (HARD RULE #32). Nothing in the app reads it.
	 * @param {string} state
	 */
	const publishLoss = (state) => {
		try {
			document.documentElement.dataset.stageLoss = state;
		} catch {
			/* no document */
		}
	};
	/**
	 * Announce the loss unless the window turns out to have simply been closed.
	 * @param {Window | null} w the handle teardown just let go of
	 * @param {number} seq the ownership sequence at schedule time
	 * @param {number} waited
	 */
	// A CLOSED WINDOW THE POLL FOUND BEFORE ITS GOODBYE. A hand-close posts its goodbye from the dying document and
	// THEN the flag flips, but the two reach this window by different routes: on a loaded machine the 2 s poll can tick
	// after the flag flipped and before the goodbye's `message` task ran. Announcing then told the presenter "Stage
	// disconnected" about the window they had just closed (stage-window.spec.ts, the hand-close cell on WebKit, 2 runs
	// in 160 under four workers). So the console reverts at once, as before, and the SENTENCE waits for a goodbye from
	// that window: one arriving means a deliberate close, and nothing is said. None by the guard, and it is a
	// disappearance nobody asked for, announced as before. Firefox sends no goodbye at all (§13), so there a hand-close
	// is still announced, five seconds later.
	const GOODBYE_GRACE_MS = 5_000;
	let cancelGoodbye = /** @type {(() => void) | null} */ (null);
	/** @param {Window | null} w @param {number} seq */
	function awaitGoodbye(w, seq) {
		const onBye = (/** @type {MessageEvent} */ e) => {
			const d = e.data;
			// The same origin rule as `onMsg`: a real Stage is written into `about:blank` and posts with OUR origin.
			if (e.origin !== location.origin) return;
			if (d && typeof d === 'object' && d.stage === 'closed' && (e.source === w || d.tok === token)) finish(false, 'closed');
		};
		const timer = window.setTimeout(() => finish(true, 'gone'), GOODBYE_GRACE_MS);
		/** `outcome` is published on `<html data-stage-loss>` like the classification's, so a spec waiting for
		 *  "the loss has been decided" also sees the poll's path end (a goodbye, silence, or a newer Stage). */
		const finish = (/** @type {boolean} */ announce, /** @type {string} */ outcome) => {
			window.clearTimeout(timer);
			window.removeEventListener('message', onBye);
			if (cancelGoodbye === stop) cancelGoodbye = null;
			const current = seq === ownSeq;
			publishLoss(current ? outcome : 'cancelled');
			if (announce && current) onLost?.('gone');
		};
		const stop = () => finish(false, 'cancelled');
		cancelGoodbye?.();
		cancelGoodbye = stop;
		window.addEventListener('message', onBye);
	}

	function announceUnlessClosed(w, seq, waited = 0) {
		if (!w) return;
		if (seq !== ownSeq) {
			publishLoss('cancelled'); // a new Stage came up — this answer is stale
			return;
		}
		try {
			if (w.closed) {
				publishLoss('closed');
				return; // deliberate: the presenter closed the window themselves
			}
		} catch {
			publishLoss('unreadable');
			return; // we cannot even ask any more; do not invent a failure
		}
		if ((waited >= CLOSED_GRACE_MS && navigatedAway(w) === true) || waited >= CLOSED_HANG_MS) {
			publishLoss('navigated');
			onLost?.('navigated');
			return;
		}
		publishLoss('classifying');
		lossTimer = window.setTimeout(() => {
			lossTimer = 0;
			announceUnlessClosed(w, seq, waited + CLOSED_STEP_MS);
		}, CLOSED_STEP_MS);
	}

	/**
	 * Did the agents file run in the deck document? It is fetched, so a 404 after a deploy or a refused
	 * load leaves `#fey-stage` hidden and no `ready` ever arrives: a blank projector and a console that
	 * says nothing. Once the document has loaded (every script ran or failed), a document without the
	 * file's mark (frame-agents.mjs AGENTS_MARK) is shown as it is, unfitted, and the presenter is told.
	 * The DEADLINE is the other half, not a backstop: Chromium stops parsing a written document at a
	 * failed blocking script and never fires `load` (measured with a 404, desktop Chromium), so there
	 * the deadline is the only answer. The agents file is small and its first tag precedes the runtime.
	 * @param {Window} win @param {string} doc
	 */
	function watchAgents(win, doc) {
		let answered = false;
		window.clearTimeout(agentsTimer); // a rewrite's own deadline replaces the last one
		agentsTimer = 0;
		unloadedDoc = '';
		const look = () => {
			if (answered || win !== stageWin || written !== doc) return; // answered, replaced or gone
			answered = true;
			window.clearTimeout(agentsTimer);
			agentsTimer = 0;
			try {
				// A window closed by hand, or taken over, before the liveness poll noticed: that is the loss
				// paths' to announce ('gone', 'navigated'), not a player that failed to load.
				if (win.closed) return;
				const d = win.document;
				if (d.documentElement.hasAttribute(AGENTS_MARK)) return;
				const st = d.getElementById('fey-stage');
				if (!st) return; // not the document we wrote
				st.style.visibility = 'visible';
			} catch {
				return; // not ours any more; the loss paths answer that
			}
			// A SLOW load can still arrive: the agents wait on a stylesheet before them (a deck's math), and
			// venue Wi-Fi can take longer than the deadline. The `ready` handler takes the report back if so.
			unloadedDoc = doc;
			onLost?.('unloaded');
		};
		try {
			if (win.document.readyState === 'complete') look();
			else win.addEventListener('load', look, { once: true });
		} catch {
			// A window we cannot read or listen on is the loss paths' case, not this one.
		}
		if (!answered) agentsTimer = window.setTimeout(look, AGENTS_DEADLINE_MS);
	}
	function paint(doc) {
		if (!reachable()) return;
		// A REWRITE MAKES THE CONSOLE LET GO FIRST. `document.open()` detaches the
		// `#fey-cc` / `#fey-rail` nodes the console is portalling into, and until the
		// new document announces itself there is no live host, so this null drops the
		// portals instead of leaving them rendering into detached nodes. The dock does NOT
		// take the captions and the rail back for the boot (it keys on `stageOn`, which
		// counts `rewriting`): handing them back and taking them again a second later would
		// move the console's row twice with no input to answer (flaky shape F10). So for
		// the length of an engine boot they are on neither surface, and `onStuck` gives them
		// back to the console if the new document has not said `ready` in time.
		if (written) onChange?.(null, true);
		ready = false;
		stopReadyDeadline();
		try {
			stageWin.document.open();
			stageWin.document.write(doc);
			stageWin.document.close();
			// Only once the write actually lands. Assigning before the `try` latched a
			// throwing write: `written === doc` made `write(doc)` a no-op forever after,
			// so the room kept whatever was on screen and nothing could replace it.
			written = doc;
			stopReadyDeadline();
			if (doc !== HOLDING) {
				settleDeckWaiters(true);
				watchAgents(stageWin, doc);
				readyTimer = window.setTimeout(() => {
					readyTimer = 0;
					// A document already reported `unloaded` has its notice and its advice (reload the Studio): pressing
					// S again would write the same missing player, so a second notice would only contradict the first.
					if (!ready && alive() && unloadedDoc !== written) onStuck?.();
				}, READY_DEADLINE_MS);
			}
		} catch {
			written = '';
			// Not a rewrite in flight any more: nothing will say `ready`, so the console must
			// not keep the presenter view up for a Stage that is not showing the deck.
			onChange?.(null);
		}
	}
	/**
	 * Post the current slide index, and its step on a stepping slide. No-op until the Stage's fit says it is listening.
	 * @param {number} index @param {number|null|'next'|'prev'|'jump'} [step]
	 */
	function show(index, step = null) {
		if (!alive() || !ready) return;
		try {
			// TARGETED, never `'*'`. A wildcard kept posting the presenter's live slide
			// index at the window after it had been navigated somewhere else — handing a
			// foreign origin a running read of where in the deck the talk was. Measured:
			// a targeted post still delivers to our own written document.
			// `?? 0` not `|| 0` — slide index 0 is a legitimate value, not "missing".
			stageWin.postMessage({ pv: index ?? 0, st: step ?? null }, location.origin);
		} catch {
			/* gone */
		}
	}
	/** (Re)write the Stage with a freshly rendered deck. Idempotent on an unchanged doc. */
	function write(doc) {
		if (!doc || !alive() || doc === written) return;
		paint(doc);
	}
	/**
	 * How this Stage fills its screen (owner, 2026-12-18, §16), told to the Stage and to the console once per ready
	 * document: "console" where this browser can delegate the presenter's click to the Stage (the console shows Fill
	 * Stage), "pill" elsewhere (the Stage shows its tap pill, and the console no button). Decided by capability, never
	 * by browser name.
	 */
	function sendFillMode() {
		const w = stageWin;
		if (!w || !alive()) return;
		try {
			w.postMessage({ fillMode }, location.origin);
		} catch {
			/* the window is going away */
		}
	}
	/** Pass a beat's full-screen state (`fs`, `full`) to `onFull`, from our own live window only. */
	function reportFull(/** @type {any} */ d, /** @type {boolean} */ ours) {
		if (ours && alive() && typeof d.fs === 'boolean') onFull?.({ can: d.fs, full: !!d.full });
	}
	function onMsg(e) {
		if (!stageWin) return;
		// ORIGIN FIRST, because `e.source` cannot answer this. A WindowProxy identifies a
		// BROWSING CONTEXT, not a document, so it survives navigation: measured in Chromium,
		// a page that navigated our Stage away posts back with `e.source === stageWin` STILL
		// TRUE, and every `ours` check below hands it the trust we meant for our own document.
		// The origin is the half that does change — and a Stage we wrote into `about:blank`
		// INHERITS our origin (measured: `e.origin === location.origin`), so this rejects the
		// foreign page without costing the real Stage a single message.
		if (e.origin !== location.origin) return;
		const d = e.data || {};
		if (typeof d.stage !== 'string') return;
		// TWO WAYS TO BE OURS, and the second one is why a navigated Stage is noticed.
		// `e.source === stageWin` is the strong check and stays the primary. But the
		// unload beat fired by a NAVIGATION arrives with a different source — measured —
		// so the guard dropped the one message it exists to receive, and `window.close()`
		// was the only teardown path that ever reported itself. The token is baked into
		// the document we wrote and echoed in its beats; a forged one can at worst make
		// us believe our own Stage closed, because we never post anywhere but our held
		// handle.
		const ours = e.source === stageWin;
		if (!ours && d.tok !== token) return;
		// Every beat from our own window says whether it can go full screen and whether it is.
		reportFull(d, ours);
		if (d.stage === 'ready') {
			if (!ours) return; // a `ready` is only meaningful from the handle we hold
			ready = true;
			stopReadyDeadline();
			sendFillMode();
			show(getIndex?.() ?? 0, getStep?.() ?? null);
			onChange?.(stageWin);
			// The player loaded after the deadline reported it lost: say so, so the presenter does not reload.
			if (unloadedDoc && unloadedDoc === written) {
				unloadedDoc = '';
				onRecovered?.();
			}
		} else if (d.stage === 'nav') {
			// THE STAGE DRIVES. A gesture made on the projected window arrives here as an
			// ACTION ('next' | 'prev' | 'first' | 'last'), never as an index — the console
			// owns `idx` and stays the single writer, so the two surfaces cannot disagree
			// about which slide is up and a `{pv}` echo cannot double-advance. The Stage
			// repaints only when that `{pv}` comes back, which also makes a dropped
			// message visible as "nothing moved" rather than as two surfaces drifting.
			//
			// STRICTLY `ours`, AND STILL OUR DOCUMENT: a nav is the one message that CHANGES
			// state here, so unlike the goodbye it does not accept the token-only path. The
			// second half is not redundant with the origin check above — it is the one that
			// holds if a SAME-ORIGIN page ever takes the window over (our own routing, a Back
			// into the Studio). `alive()` is already false at that instant — measured — so the
			// information to refuse was always here; this is what consults it.
			if (!ours || !alive()) return;
			if (typeof d.act === 'string') onNav?.(d.act);
		} else if (d.stage === 'closed') {
			// A goodbye we matched only by TOKEN has to be checked against reality: the
			// token outlives a window, so an old document unloading just as a new one opens
			// would otherwise tear down the new one. `alive()` is the arbiter — and in the
			// case this exists for (a navigated Stage) it is already false, so the beat
			// still lands immediately rather than waiting for the poll.
			if (!ours && alive()) return;
			// HOLD THE HANDLE ACROSS THE TEARDOWN. `teardown()` drops it, and the handle is
			// the only thing that can answer whether this window was closed or taken over —
			// so the classification is scheduled with it, not with `stageWin`.
			const w = stageWin;
			teardown();
			announceUnlessClosed(w, ownSeq);
		}
	}
	function teardown() {
		ready = false;
		stopReadyDeadline();
		written = '';
		window.clearTimeout(agentsTimer); // the agents deadline belongs to the document let go of
		agentsTimer = 0;
		unloadedDoc = '';
		settleDeckWaiters(false);
		ownSeq += 1;
		// A goodbye still awaited belongs to a window already let go of; whatever comes next supersedes it.
		cancelGoodbye?.();
		// Cancel any classification still walking. It belongs to a window this controller has
		// already let go of, and the beat path re-schedules a fresh one immediately after this
		// returns when there is something new to classify.
		if (lossTimer) {
			window.clearTimeout(lossTimer);
			lossTimer = 0;
			publishLoss('cancelled');
		}
		if (pollId) {
			window.clearInterval(pollId);
			pollId = 0;
		}
		if (stageWin) {
			window.removeEventListener('message', onMsg);
			stageWin = null;
		}
		onChange?.(null);
	}
	function close() {
		// TEARDOWN FIRST, then close. The order is the guarantee, not a tidiness preference:
		// detaching the listener before the window is even asked to go means the beat its
		// unload fires cannot reach `onMsg` at all, so the console's own close can never be
		// mistaken for a loss — and `ownSeq` has already moved, so any classification still
		// in flight from a previous window goes quiet too. The old order (close, then tear
		// down) leaned on `postMessage` being asynchronous, which is true but is a fact about
		// the platform rather than something this file controls.
		const w = stageWin;
		teardown();
		if (w && !w.closed) {
			try {
				w.close();
			} catch {
				/* gone */
			}
		}
	}
	function toggle() {
		if (isOpen()) {
			close();
			return;
		}
		// A named window that is no longer ours would be HANDED BACK by `window.open` rather
		// than reopened, and painting into it throws into a silent catch — so the presenter
		// presses S and nothing happens, FOREVER: the name keeps resolving to that same
		// context. Letting go of the handle does not help, because the name is what resolves
		// (measured: after teardown, `window.open('', 'feybon-stage')` returns the SAME
		// cross-origin window and painting still throws). CLOSING it is what frees the name,
		// and a window we opened ourselves closes even once it has gone cross-origin
		// (measured: no throw, `closed === true`).
		if (stageWin) {
			const stale = stageWin;
			teardown();
			try {
				if (!stale.closed) stale.close();
			} catch {
				// Already gone, or refused — either way the reopen below is the next attempt.
			}
		}
		// Must open from the user gesture (popup-blocker-safe).
		const win = window.open('', 'feybon-stage', 'width=1280,height=720');
		if (!win) return; // blocked — leave the toggle off
		stageWin = win;
		// The fill mode is the BROWSER's, not the document's, so the console knows it from the press: its Fill Stage
		// renders with the Stage pill, never a beat later (§16). The Stage itself hears it on each ready.
		fillMode = canDelegateFullscreen(win) ? 'console' : 'pill';
		onMode?.(fillMode);
		// A NEW STAGE MAKES THE OLD ONE'S OBITUARY STALE. A navigated window's
		// classification is still in flight for up to `CLOSED_GRACE_MS`, and a presenter who
		// re-opens inside that window would be told the Stage left the deck while looking at
		// the one that just came up.
		ownSeq += 1;
		ready = false;
		written = '';
		window.addEventListener('message', onMsg);
		paint(HOLDING);
		written = ''; // the holding page is not a deck — the real doc must still land
		// THE POLL IS THE BACKSTOP THE BEAT CANNOT BE. An unload beat catches a hand-close
		// instantly, and catches nothing when the renderer is killed — which
		// 2026-08-10-studio-crash-sentinel.md exists because it happens here. Slow on
		// purpose: this is a liveness check on one window, not a sync channel.
		// THE POLL ALWAYS ANNOUNCES, and it does not consult `closed` the way the beat path
		// does. Reaching here means the Stage stopped being our document and never said
		// goodbye — and a goodbye is what a deliberate close reliably sends (measured: a
		// hand-close fires BOTH `pagehide` and `unload`, so the beat arrives twice). Whatever
		// took the deck off the room's screen without a goodbye, nobody asked for it, so it
		// gets said. A `closed` check here would silence exactly that.
		//
		// The two arms below are OBSERVED STATE, not diagnosis. The common one is
		// `'navigated'` — the window is still there and is not ours: a same-origin page took
		// it over without its beat reaching us, or the document became unreadable. `'gone'`
		// is the window vanishing with no beat at all, which is rarer than it sounds: a
		// crashed or discarded tab keeps `closed === false` and lands in the first arm.
		pollId = window.setInterval(() => {
			if (alive()) return;
			const w = stageWin;
			teardown();
			// Still open, just not ours → someone took the window over and the beat did not
			// reach us. Two seconds have passed, so `closed` has long since settled and this
			// read needs no grace window.
			let navigated = false;
			try {
				navigated = !!w && !w.closed;
			} catch {
				navigated = false;
			}
			if (navigated) onLost?.('navigated');
			else awaitGoodbye(w, ownSeq);
		}, 2000);
		try {
			delete document.documentElement.dataset.stagePlacement;
		} catch {
			/* no document */
		}
		autoPlaceStage(win)
			.then(async (placed) => {
				if (win !== stageWin || win.closed) return; // toggled off while we were asking
				// Fullscreen AFTER the deck document is live, and only onto a screen we
				// actually placed onto — see `fillExternalScreen` and `whenDeckWritten`.
				const deck = placed ? await whenDeckWritten() : false;
				if (win !== stageWin || win.closed) return;
				const full = deck ? await fillExternalScreen(win) : false;
				if (win !== stageWin) return;
				onPlaced?.({ placed, full });
			})
			.catch(() => {})
			// Published on `<html data-stage-placement="settled">` once the whole chain has run, moved or not:
			// stage-placement.spec.ts reads "the Stage was never moved / fullscreened" after it instead of
			// sleeping 1200 ms (HARD RULE #32). Cleared when a Stage opens. Nothing in the app reads it.
			.finally(() => {
				try {
					document.documentElement.dataset.stagePlacement = 'settled';
				} catch {
					/* no document */
				}
			});
		const doc = getDoc?.();
		if (doc) paint(doc);
	}
	function isOpen() {
		return alive();
	}
	/**
	 * The console's "Fill Stage" button: put the Stage window full screen, or take it out.
	 * Call it from the click itself: the request runs before the first `await`, so it carries
	 * the click's activation as far as the browser lets it reach another window. Chromium
	 * declines the console's own request (measured), so the click is then DELEGATED to the
	 * Stage, which asks for itself and fills in Chrome and Edge. The button exists only where the browser can delegate
	 * (§16); if the Stage's request is refused anyway, it shows its pill and takes the next tap or click as the request
	 * (the `{full:"ask"}` handler in frame-agents.mjs).
	 * The truth comes back on the Stage's `fullscreenchange` beat (`onFull`), not from here.
	 * @returns {Promise<'none'|'window'|'full'|'asked'>}
	 */
	async function fullscreen() {
		const w = stageWin;
		if (!w || !ready || !alive()) return 'none';
		const isFull = stageIsFull(w);
		if (isFull === null) return 'none';
		if (isFull) {
			await exitStageFull(w);
			return 'window';
		}
		if (await fillExternalScreen(w)) return 'full';
		if (w !== stageWin || !ready || !alive()) return 'none'; // a rewrite's new document has no listener until `ready`
		return askStageToFill(w);
	}
	// `token` is read by the caller so the document it builds can echo it back.
	return { toggle, write, show, close, isOpen, fullscreen, token };
}
