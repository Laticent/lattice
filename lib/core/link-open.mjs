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
