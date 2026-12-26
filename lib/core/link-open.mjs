/**
 * lib/core/link-open.mjs
 *
 * ONE RULE FOR OPENING A DECK LINK, on every surface that shows a live slide: the Studio and Playground
 * previews and the presenter console (frame-agents.mjs `linkGuardAgent`), the exported player
 * (player-core.mjs), and the Studio's Reading view (`openWebLinkClick`, in docs/src/components/studio/read-article-link.mjs). Owner decision 2026-12-18 (event fc7c8b97): the same safe new-tab rule for every click,
 * modifier clicks included, and no "leaving the deck" prompt.
 *
 *   - a web link (https) opens in a NEW TAB with no opener and no referrer, for a plain click, a middle click and a
 *     Ctrl, Cmd, Shift or Alt click alike: the deck stays open and the page cannot reach back into it;
 *   - an email or phone link (mailto, tel) is handed to the browser as it is: it opens the mail or phone app and
 *     loads no page, so there is no opener or referrer to withhold, and a blank tab would be all a new tab adds;
 *   - a slide link (#id) moves the deck: the page defines `__feyLinkSlide(id)` to say how (the player turns to the
 *     slide, a preview scrolls to it); a page that does not opens nothing, where the browser used to follow it;
 *   - any other address opens nothing (the sanitizer and the engine already dropped it; this is the last layer).
 *
 * The browser's own ways to open a link without a click (a context menu's "Open in new tab", a long-press on a
 * phone, a drag to the tab bar) never reach a script. Those are covered by the attributes the engine and the
 * sanitizer put on every web link (`target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"`,
 * content-policy.js `linkSafeAttrs`).
 *
 * The rule is TEXT, because every consumer injects it into a page: ES5, self-contained, with `linkHrefKind`
 * carried as its own source (content-policy.js, written self-contained for exactly this).
 */
import contentPolicy from './content-policy.js';

/**
 * The script text that defines `__feyLinkOpen(e)`: call it from a `click` and an `auxclick` listener (capture
 * phase). It returns true when it handled the event (and called `preventDefault`), false when the browser should
 * carry on (an email or phone link, a click that is not on a link). `__feyLinkOf(target)` is the link a click is on.
 * @param {{ top?: boolean }} [opts]  `top`: open through `window.top` (a preview frame), else `window`.
 */
export function linkOpenScript({ top = false } = {}) {
	return [
		`var __feyLinkKind=${String(contentPolicy.linkHrefKind)};`,
		'function __feyLinkHref(a){',
		'  var h=a.getAttribute("href");',
		'  if(h==null&&a.getAttributeNS)h=a.getAttributeNS("http://www.w3.org/1999/xlink","href");',
		'  return h==null?null:String(h);',
		'}',
		// The link a click is on: the nearest `<a>` or `<area>` that carries an address. An address-less `<a>` nested in
		// a link is skipped, so the click is still the outer link's, and still goes through this rule.
		'function __feyLinkOf(t){',
		'  var a=t&&t.closest?t.closest("a,area"):null;',
		'  while(a&&__feyLinkHref(a)==null){var up=a.parentElement;a=up&&up.closest?up.closest("a,area"):null;}',
		'  return a;',
		'}',
		'function __feyLinkOpen(e){',
		'  if(e.type==="auxclick"&&e.button!==1)return false;',
		'  if(e.type==="click"&&e.button!==0)return false;',
		'  var a=__feyLinkOf(e.target);',
		'  if(!a)return false;',
		'  var h=__feyLinkHref(a);',
		'  var k=__feyLinkKind(h);',
		'  if(k==="mailto"||k==="tel")return false;',
		// A slide link: the host moves the deck (`onSlide`); with no host to ask, nothing follows it. The id is the
		// address as `linkHrefKind` read it (a tab, LF or CR deleted, the ends trimmed), less its `#`. A srcdoc frame
		// would read `#id` against its parent page's address and load that page into itself.
		'  if(k==="slide"){',
		'    e.preventDefault();',
		'    if(e.type==="click"&&typeof __feyLinkSlide==="function"){var id=h.replace(/[\\t\\n\\r]/g,"").replace(/^[\\u0000-\\u0020]+|[\\u0000-\\u0020]+$/g,"").slice(1);try{id=decodeURIComponent(id);}catch(_d){}try{__feyLinkSlide(id);}catch(_s){}}',
		'    return true;',
		'  }',
		'  e.preventDefault();',
		'  if(k!=="https")return true;',
		// The address as the predicate read it: a tab, LF or CR deleted, the ends trimmed.
		'  var u=h.replace(/[\\t\\n\\r]/g,"").trim();',
		`  try{(${top ? 'window.top||window' : 'window'}).open(u,"_blank","noopener,noreferrer");}catch(_e){}`,
		'  return true;',
		'}',
	].join('\n');
}

/**
 * The same rule, for a page that opens a link FOR a frame that takes no clicks: the Studio's editing preview and
 * Present, whose slide box is `pointer-events: none` so the pane owns swipe and pinch (docs/src/playground/link-host.js).
 * The page hit-tests the tap and calls this from its own click, so the new tab carries this page's user activation.
 * The script above stays the frames' and the exported player's (its bytes are part of the export); the two are held
 * together by test/unit/core/link-open.test.js, which runs both over one table of addresses.
 */

/**
 * The link an element is in: the nearest `<a>` or `<area>` that carries an address (`__feyLinkOf` above).
 * @param {Element|null|undefined} t
 * @returns {Element|null}
 */
export function linkOfTarget(t) {
	const hrefOf = (a) => a.getAttribute('href') ?? a.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href') ?? null;
	let a = t?.closest ? t.closest('a,area') : null;
	while (a && hrefOf(a) == null) {
		const up = a.parentElement;
		a = up?.closest ? up.closest('a,area') : null;
	}
	return a;
}

/** A link's address as written, `href` or SVG's `xlink:href`, or null. */
export function linkHrefOf(a) {
	const h = a?.getAttribute?.('href') ?? a?.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href') ?? null;
	return h == null ? null : String(h);
}

/**
 * Whether a click on a link in a preview someone is writing SHOWS the address (with Open) instead of opening it:
 * a plain primary click a finger or button made, on a web, email or phone link (owner, 2026-12-23, "Edit shows,
 * present opens"). A modifier click (Ctrl, Cmd, Shift, Alt), a key's click (`detail` 0), another button and a slide
 * link keep #4352's rule and open (or move) at once. The one predicate both the page (docs/src/playground/link-press.ts)
 * and the preview frame (frame-agents.mjs `linkGuardAgent`) decide by; test/unit/core/link-open.test.js holds the two
 * to one table.
 * @param {{ button: number, detail: number, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean, altKey?: boolean }} e
 * @param {string|null} kind  content-policy.js `linkHrefKind`, or 'slide'
 */
export function tapShowsAddress(e, kind) {
  return e.button === 0 && e.detail !== 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && (kind === 'https' || kind === 'mailto' || kind === 'tel');
}

/**
 * Open `href` by the rule. Returns what happened:
 *   'opened'  a web link, in a new tab with no opener and no referrer;
 *   'handoff' an email or phone link: the caller hands it to the system (`handOff`), as a click on it would;
 *   'slide'   a slide link: `onSlide(id)` was asked to move the deck (nothing, with no `onSlide`);
 *   'refused' any other address: nothing opens.
 * @param {string} href
 * @param {{ win?: Window, onSlide?: (id: string) => void }} [opts]
 * @returns {'opened'|'handoff'|'slide'|'refused'}
 */
export function openLinkHref(href, { win = globalThis.window, onSlide } = {}) {
	const k = contentPolicy.linkHrefKind(href);
	if (k === 'mailto' || k === 'tel') return 'handoff';
	if (k === 'slide') {
		if (typeof onSlide === 'function') {
			// The address as the predicate read it: tab, LF and CR deleted, C0 controls and spaces off both ends. A loop, not
			// a trailing `[...]+$` regex, which is quadratic on a long run of spaces (tools/regex-census.json).
			const s = String(href).replace(/[\t\n\r]/g, '');
			let from = 0;
			let to = s.length;
			while (from < to && s.charCodeAt(from) <= 32) from++;
			while (to > from && s.charCodeAt(to - 1) <= 32) to--;
			let id = s.slice(from + 1, to);
			try {
				id = decodeURIComponent(id);
			} catch (_d) {}
			try {
				onSlide(id);
			} catch (_s) {}
		}
		return 'slide';
	}
	if (k !== 'https') return 'refused';
	try {
		win.open(String(href).replace(/[\t\n\r]/g, '').trim(), '_blank', 'noopener,noreferrer');
	} catch (_e) {}
	return 'opened';
}

/** Set on the page for a moment while `handOffLink` hands an address to the system; see `handingOffLink`. */
const HANDING_OFF = '__linkHandingOff';
const HAND_OFF_TIMER = '__linkHandOffTimer';
const HAND_OFF_GUARD = '__linkHandOffGuard';

/**
 * Hand an email or phone address to the system, as a click on the link would: the mail or phone app opens, and the page
 * stays. A detached anchor's click on the page itself, from the caller's own user gesture: the page's
 * Content-Security-Policy refuses a hidden frame's navigation to `mailto:` (`frame-src`), and the desktop app on Windows
 * sees only the page's own navigations (its `on_navigation` opener).
 *
 * A page-level navigation fires `beforeunload`, and a listener there believes the page is leaving: the live session's
 * "leave this page?" guard, and its peer library, which LEAVES THE ROOM on `beforeunload` (trystero `room.mjs`). So the
 * page is marked for a moment, and `guardHandOff` (the window's first `beforeunload` listener, installed at load)
 * stops the event from reaching anyone while the mark stands.
 * @param {string} href
 * @param {Document} [doc]
 */
export function handOffLink(href, doc = globalThis.document) {
	const win = doc.defaultView ?? globalThis;
	guardHandOff(win);
	win[HANDING_OFF] = true;
	clearTimeout(win[HAND_OFF_TIMER]);
	win[HAND_OFF_TIMER] = setTimeout(() => {
		win[HANDING_OFF] = false;
	}, 1000);
	const a = doc.createElement('a');
	a.href = String(href).replace(/[\t\n\r]/g, '').trim();
	a.rel = 'noopener noreferrer';
	a.click();
}

/**
 * Stop `beforeunload` from reaching any other listener while a hand-off stands. It must be the window's FIRST
 * `beforeunload` listener: Chromium runs a window's listeners in the order they were added, capture or not (measured
 * 2026-12-21). Install it at load, before a live room joins (docs/src/playground/link-press.ts does); idempotent.
 * @param {Window} [win]
 */
export function guardHandOff(win = globalThis) {
	if (!win?.addEventListener || win[HAND_OFF_GUARD]) return;
	win[HAND_OFF_GUARD] = true;
	win.addEventListener(
		'beforeunload',
		(e) => {
			if (handingOffLink(win)) e.stopImmediatePropagation();
		},
		true,
	);
}

/**
 * True for a moment after `handOffLink`: the navigation an unload guard sees is a mail or phone hand-off, and the page
 * is not leaving.
 * @param {Window} [win]
 */
export function handingOffLink(win = globalThis) {
	return win?.[HANDING_OFF] === true;
}
