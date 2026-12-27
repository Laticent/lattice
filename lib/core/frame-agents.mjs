// lib/core/frame-agents.mjs — the scripts every preview frame runs, as ONE same-origin file.
//
// WHY A FILE. A preview is a same-origin `srcdoc` frame (or, for the Studio's Stage window, an
// `about:blank` popup written by the opener), and both inherit the page's Content-Security-Policy.
// The site's policy allows a script only from our origin or by the hash of its exact text
// (docs/scripts/csp.mjs). These agents used to be written INLINE into each frame, some with
// per-deck values in the text (`window.__SLIDE_W=1280…`), so no build-time hash could cover them,
// and under the policy the Playground preview rendered blank (#3277). So the agents now live in
// one file, `feybon-frame-agents.js`, staged beside `feybon-runtime.js` in the versioned asset
// directory (docs/scripts/sync-playground-assets.mjs). A frame names an agent with
// `<script src="…/feybon-frame-agents.js" data-agent="fit" data-gap="16">`: the file runs once
// per tag, reads its own tag's data attributes (CSP does not govern attributes), and runs the one
// agent that tag names. Classic `src` scripts in a parsed document still run in document order,
// so every ordering rule the builders document (the font gate in <head>, dagre before the
// runtime, the fit after it) holds exactly as it did inline. Measured 2026-11-17 in Chromium,
// Gecko and WebKit: a same-origin `src` script runs in a srcdoc frame under the inherited policy,
// sandboxed or not; an inline one does not (engineering/decisions/2026-11-17-site-discovery.md).
//
// PURE AND FS-FREE: the docs build imports it in Node to write the file, and the three builders
// (deck-preview.js, single-slide-render.ts, studio/present/stage-window.js) import it to write the
// tags. The agent bodies are the same strings they always were; a per-deck value that used to be
// spliced into the text is now an expression over `D`, the tag's dataset.

import { linkOpenScript } from './link-open.mjs';
import { createWheelGate, createZoomGesture, fitScale, keyAction, PRESENT_KEYMAP, padInset, stepEnter, swipeAction } from './present-transport.mjs';
import { fontGateAgent, onFontsReady } from './preview-font-gate.mjs';
import { applyStepAt, stepsOfSection } from './step-state.mjs';

/** The agents file's name, beside `feybon-runtime.js` in the versioned asset directory. */
export const FRAME_AGENTS_FILE = 'feybon-frame-agents.js';

/**
 * The agents file's URL for a frame that loads the runtime from `runtimeUrl`: the same directory,
 * the way the runtime's plugin host finds its libraries (lib/plugins/host-browser.mjs). A query or
 * fragment on the runtime URL is dropped, since it names the runtime's bytes and not these.
 * @param {string} runtimeUrl
 * @returns {string}
 */
export function frameAgentsUrl(runtimeUrl) {
	const path = String(runtimeUrl || '').split(/[?#]/)[0];
	return path.slice(0, path.lastIndexOf('/') + 1) + FRAME_AGENTS_FILE;
}

const ATTR_ESC = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' };
const escAttr = (v) => String(v).replace(/[&"<>]/g, (c) => ATTR_ESC[c]);
const AGENT_NAME = /^[a-z][a-z-]*$/;
const DATA_KEY = /^[a-z][a-z0-9]*$/;

/**
 * One agent's tag. `data` becomes `data-<key>` attributes the agent reads at run time; a value of
 * `false`, `null` or `undefined` is left out, and `true` is written as "1".
 * @param {string} url the agents file (`frameAgentsUrl`)
 * @param {string} agent one of AGENT_NAMES
 * @param {Record<string, string | number | boolean | null | undefined>} [data]
 * @param {string} [attrs] extra attribute text for the tag, such as ` nonce="…"`
 * @returns {string}
 */
export function agentTag(url, agent, data = {}, attrs = '') {
	if (!AGENT_NAMES.includes(agent) || !AGENT_NAME.test(agent)) throw new TypeError(`agentTag: unknown agent ${JSON.stringify(agent)}`);
	// A tag naming a FILE, written into a document; never an inline body. (The preview builders' split-string
	// spelling of the tag marks where a document is assembled around slide HTML, which this is not.)
	let tag = '<script' + attrs + ' src="' + escAttr(url) + '" data-agent="' + agent + '"';
	for (const [k, v] of Object.entries(data)) {
		if (!DATA_KEY.test(k)) throw new TypeError(`agentTag: data key ${JSON.stringify(k)} is not a plain lower-case word`);
		if (v === false || v === null || v === undefined) continue;
		tag += ' data-' + k + '="' + escAttr(v === true ? '1' : v) + '"';
	}
	return tag + '></script>';
}

// FIT agent (run from this file by its `data-agent="fit"` tag). Scales each section to the
// container width, collapses the gap the un-scaled layout box would leave,
// clamps + clips the filmstrip tail, then reveals .feybon. `gap` is the visible
// px between slides (must match the SYNC agent's slot pitch); `clamp` removes the
// dead trailing scroll space the final section's full-height box leaves.
export function fitAgent(gap, clamp) {
	return [
		'(function(){',
		'  function fit(){',
		'    var feybon=document.querySelector(".feybon"); if(!feybon) return;',
		'    var w=feybon.clientWidth; if(!w) return;',
		// Pinned to the deck's `@size` box (GEOM globals), so scale by the constant
		// w/SW — no offsetWidth measurement to drift as KaTeX/Mermaid stream in.
		'    var SW=window.__SLIDE_W||1280, SH=window.__SLIDE_H||720, GAP=' + gap + ';',
		// Sections AND the virtual filmstrip's placeholders (deck-render.js), in deck order: a
		// placeholder is scaled and spaced exactly like the slide it stands for, so the
		// filmstrip's geometry is the same mounted or not.
		'    var secs=feybon.querySelectorAll(":scope>section,:scope>div[data-lv-ph]");',
		'    var sc=w/SW;',
		// STAGE: a host that shows ONE slide at a time (the Playground's desktop Explore) marks
		// its iframe `data-stage`. Centering a slide then leaves (pane - slide) / 2 above and
		// below it, and with the ordinary gap a strip of each neighbor showed there. Widen the
		// gap to cover that margin. Read off the frame element, so it holds from the first fit,
		// and every other host (no attribute) keeps its gap exactly.
		// Only while the frame really IS one slide tall (a margin of 40px or less, the same line
		// the host's `scrollWalk` centers under). A pane the frame's width clamp leaves taller —
		// an iPad in portrait above the tab breakpoint — is a filmstrip, where the host pins the
		// slide to the top; widening there gave a 300px empty band. Found by a checker.
		'    try{if(window.frameElement&&window.frameElement.hasAttribute("data-stage")){var sp=(window.innerHeight-SH*sc)/2;if(sp>0&&sp<=40){var sg=Math.ceil(sp)+8;if(sg>GAP)GAP=sg;}}}catch(e){}',
		// The engine's slide EDGE needs one number: slide-percent per screen pixel (100 / the
		// slide's on-screen width). Only when the builder asked for an edge (`slideEdge`).
		'    if(window.__SLIDE_EDGE){var k=String(100/w);if(feybon.__lfK!==k){feybon.style.setProperty("--slide-edge-k",k);feybon.__lfK=k;}}',
		// WRITE ONLY WHAT CHANGED. This runs after every section patch — every keystroke —
		// and writing the same transform and margin onto every slide again invalidated the
		// style of the whole deck each time: measured, it was the largest single cost of a
		// keystroke after the runtime pass. A section keeps the value it was given on an
		// expando; a patched-in section is a new element with none, so it is always written.
		'    var T="scale("+sc+")", MB=(SH*sc-SH+GAP)+"px";',
		'    var unit=SW*9<=SH*16;',
		'    for(var i=0;i<secs.length;i++){var s=secs[i];',
		'      if(s.__lfT===T&&s.__lfM===MB&&s.style.transform) continue;',
		'      s.style.transformOrigin="top left";',
		'      s.style.transform=T;',
		'      s.style.marginBottom=MB;',
		// The slide's own 1% units (the runtime's `patchSectionGeometry`), written with the box they come from. Written by
		// the runtime instead, each slide's write restyles the deck before the next slide is measured. Only where there is
		// none: from then on the runtime owns them. A canvas wider than 16:9 has a design unit of its own and is left to it.
		'      if(unit&&s.localName==="section"&&!s.style.getPropertyValue("--_sec-1cqi")){s.style.setProperty("--_sec-1cqi",(SW/100).toFixed(3)+"px");s.style.setProperty("--_sec-1cqh",(SH/100).toFixed(3)+"px");}',
		'      s.__lfT=T; s.__lfM=MB;',
		'    }',
		// Clamp the filmstrip to the scaled-content height and CLIP the tail the
		// last slide leaves: transform scales the paint, not the layout box, so the
		// final 1280xSH section keeps its full-height box and would otherwise spill
		// ~SH*(1-sc) of dead scroll space below the deck. The slide frame is a filter on
		// `.feybon` itself, which its own overflow clip never clips; the clip margin is
		// kept for any author content that paints past a slide's box.
		'    if((' + clamp + ')&&secs.length){var H=(secs.length*SH*sc+(secs.length-1)*GAP)+"px";if(feybon.__lfH!==H){feybon.style.height=H;feybon.style.overflow="clip";feybon.style.overflowClipMargin="40px";feybon.__lfH=H;}}',
		// Reveal only once scaled AND once the document's own faces have landed.
		// The srcdoc hides .feybon so the first paint (and the display:none->block
		// pane switch on mobile, where clientWidth is 0 until shown) never flashes
		// the slides at full 1280px width — `revealOk` extends that same gate over
		// the FONT SWAP, which was the other thing a reader saw happen to a slide
		// that was already on screen.
		//
		// Measured on `/playground/?view=edit` with a `list` + `cards-grid` deck and
		// the faces served over a modeled link: without the gate the frame showed
		// TWO layouts (197ms, 517ms) and the worst text run moved 330.3px across
		// them. `fit()` still runs and still SCALES on every earlier call — only the
		// reveal waits, so the geometry is finished before it is visible rather than
		// computed late. See lib/core/preview-font-gate.mjs for why this waits on
		// `document.fonts.ready` and not on `settleFonts`.
		'    if(revealOk&&feybon.style.visibility!=="visible") feybon.style.visibility="visible";',
		'  }',
		'  var revealOk=false;',
		// `fit()` and not `gatedFit()`, deliberately: the drag suspension below exists to
		// stop a PER-FRAME fit storm while a splitter is dragged, and this is ONE fit, once
		// per document. Routing it through the gate would mean a reader who happens to be
		// dragging the splitter as the faces land sees nothing at all until they let go.
		'  function revealNow(){revealOk=true;fit();}',
		// Drag-time suspension: a live pane-splitter drag resizes this iframe every
		// frame, and each width change would run fit() (O(sections) style writes +
		// a filmstrip reflow) via the resize/RO listeners below — a per-frame layout
		// storm on large decks. The parent suspends during drag and resumes on the
		// authoritative end-of-drag, which runs the ONE re-fit that matters.
		'  var fitSuspended=false;',
		'  function gatedFit(){if(!fitSuspended)fit();}',
		'  window.__feybonFit=gatedFit;',
		'  window.__feybonFitSuspend=function(){fitSuspended=true;};',
		// Resume defers ONE frame: on iOS WebKit the parent may commit the new
		// track widths and resume in the same tick — measuring clientWidth before
		// the iframe relayout lands re-fits against the stale width (tiny slides
		// over background). One rAF puts the measurement after layout; a second
		// fit on a timeout is the WebKit belt.
		// The follow-ups go through the GATE so a new drag started within ~120ms
		// of a release can't sneak one full mid-drag fit past the suspension.
		'  window.__feybonFitResume=function(){fitSuspended=false;requestAnimationFrame(gatedFit);setTimeout(gatedFit,120);};',
		'  window.addEventListener("resize",gatedFit);',
		'  if(typeof ResizeObserver!=="undefined"){',
		'    var ro=new ResizeObserver(function(){gatedFit();});',
		'    var m=document.querySelector(".feybon");',
		'    if(m){ro.observe(document.documentElement);',
		'      var ss=m.querySelectorAll(":scope>section,:scope>div[data-lv-ph]");',
		'      for(var i=0;i<ss.length;i++) ro.observe(ss[i]);}',
		'  }',
		'  fit();',
		// …and reveal once the faces are ready. `revealNow` re-runs fit(), so the
		// geometry a reader first sees is the one solved against the real metrics.
		'  ' + onFontsReady('revealNow'),
		// Backstop for async Mermaid/chart renders that grow a section after the
		// observers are attached (or where ResizeObserver is absent). The fixed-box
		// scale is content-independent, so these are belt-and-braces, not required.
		'  [60,300,1200,2500].forEach(function(t){setTimeout(fit,t);});',
		'})();',
	].filter(Boolean).join('\n');
}

// SYNC agent (Drawing Board only): tags each section with its index, reports the
// scrolled-to slide to the parent, and listens for scroll/active messages. `gap`
// MUST equal the FIT gap — the scroll-position math is a fixed-pitch filmstrip.
export function syncAgent(gap) {
	return [
		'(function(){',
		'  function secs(){var m=document.querySelector(".feybon");return m?m.querySelectorAll(":scope>section"):[];}',
		'  function tag(){var s=secs();for(var i=0;i<s.length;i++)s[i].setAttribute("data-idx",i);}',
		'  window.__feybonTag=tag;',
		'  tag();',
		'  function setActive(i){var s=secs();for(var k=0;k<s.length;k++)s[k].classList.toggle("db-active",k===i);}',
		// Honor prefers-reduced-motion: a smooth cursor-follow scroll becomes an instant jump.
		'  var REDUCE=typeof matchMedia!=="undefined"&&matchMedia("(prefers-reduced-motion: reduce)").matches;',
		'  function scrollTo(i,smooth){var s=secs();if(!s[i])return;window.scrollTo({top:Math.max(0,s[i].offsetTop-' + gap + '),behavior:(smooth&&!REDUCE)?"smooth":"auto"});setActive(i);}',
		'  function centered(){var m=document.querySelector(".feybon");var s=secs();if(!s.length)return -1;var w=m?m.clientWidth:0;if(!w)return 0;var SW=window.__SLIDE_W||1280,SH=window.__SLIDE_H||720;var slotH=SH*(w/SW)+' + gap + ';if(slotH<=0)return 0;var i=Math.round(window.scrollY/slotH);if(i<0)i=0;if(i>=s.length)i=s.length-1;return i;}',
		'  var raf=0,lastC=-1;',
		'  function report(){var i=centered();if(i>=0&&i!==lastC){lastC=i;setActive(i);parent.postMessage({type:"db-slide-scrolled",idx:i},"*");}}',
		'  function onScroll(){if(raf)return;raf=requestAnimationFrame(function(){raf=0;report();});}',
		'  window.addEventListener("scroll",onScroll,{passive:true});',
		'  if(typeof IntersectionObserver!=="undefined"){var io=new IntersectionObserver(onScroll,{rootMargin:"-45% 0px -45% 0px"});var _ss=secs();for(var _si=0;_si<_ss.length;_si++)io.observe(_ss[_si]);}',
		'  document.addEventListener("click",function(e){var n=e.target;while(n&&!(n.parentNode&&n.parentNode.classList&&n.parentNode.classList.contains("feybon")))n=n.parentNode;if(n)parent.postMessage({type:"db-slide-click",idx:+n.getAttribute("data-idx")},"*");});',
		'  window.addEventListener("message",function(e){var d=e.data||{};if(d.type==="db-scroll-to")scrollTo(d.idx,d.smooth);else if(d.type==="db-set-active")setActive(d.idx);});',
		'  parent.postMessage({type:"db-frame-ready"},"*");',
		'})();',
	].join('\n');
}

// LINK GUARD agent — a preview-only click interceptor so an external link tap
// can never navigate (and blank) the preview frame.
//
// A slide can carry a real `<a href="https://…" target="_blank">` — the `video`
// poster links to the clip, `contact`/`qr`/`closing` carry live URLs — because in
// the EXPORTED HTML/PDF those are genuine, clickable links. But inside the scaled
// `srcdoc` preview iframe, iOS Safari follows the tap INTO the iframe: it navigates
// the frame to the external site, which frame-blocks (X-Frame-Options / CSP), so
// the preview goes blank and never returns (reported: tap the video poster on
// iPhone → blank; desktop opened a new tab so it was invisible). Same class as the
// debug touch saga — the frame is the wrong place for the interaction
// (2026-07-01-debug-bounding-boxes.md).
//
// Capture-phase, on `click` AND `auxclick` (a middle click fires no `click`): for a web
// link, cancel the frame navigation and open the URL in a real TOP-LEVEL tab with no
// opener and no referrer (same-origin srcdoc → window.top reachable), for a plain,
// middle, Ctrl, Cmd, Shift or Alt click alike. The rule is lib/core/link-open.mjs, the
// exported player's too. If the popup is blocked the frame is still preserved
// (preventDefault ran), so the worst case is an inert tap, never a blanked preview. A
// slide jump (`#id`), `mailto:` and `tel:` are left to the browser; any other address
// opens nothing. Injected into every filmstrip srcdoc (Playground + Drawing
// Board); the Drawing Board's SYNC slide-select still fires (we don't stop
// propagation), so tapping a linked slide both opens the tab and selects the slide.
//
// VIDEO PLAYBACK BRIDGE: a `.video-poster` tap first offers itself to a PARENT-
// hosted player (video-overlay.js sets `window.__videoPlay`). If the parent mounts
// a player (embeddable provider) it returns true → we suppress navigation and the
// clip plays IN PLACE. If there's no overlay, or the provider isn't embeddable, it
// returns false/undefined and we fall through to the open-a-tab behavior. That holds
// only where a tap can REACH the frame. The Studio's live preview sits in a
// `pointer-events-none` box (its holder owns swipe and pinch), so there the parent
// hit-tests the tap itself with `tapVideoAt` (video-overlay.js).
//
// Every preview builder (deck-preview.js, present/stage-window.js, single-slide-render.ts) names
// it with a `data-agent="link"` tag — it fixes the external-link-tap-blanks-the-frame bug on ALL of
// them, and carries the video-playback bridge to each. Exported for the unit tests.
export function linkGuardAgent() {
	return [
		'(function(){',
		// The one rule for opening a link, every surface's (lib/core/link-open.mjs): a web link in a new tab with no
		// opener or referrer, for every click, modifier and middle clicks included; nothing for a refused address.
		linkOpenScript({ top: true }),
		// A slide link scrolls the frame to that slide: the slide with that id, else the slide holding an element with it,
		// as the exported player finds it (player-core.mjs `slideOfId`). The search stays inside the slides, so an id
		// a deck carries never reaches the frame's own chrome.
		'  function __feyLinkSlide(id){var s=document.querySelectorAll("section[data-feybon-slide]"),i;for(i=0;i<s.length;i++)if(s[i].id===id){s[i].scrollIntoView({block:"nearest"});return;}for(i=0;i<s.length;i++){try{if(s[i].querySelector("#"+CSS.escape(id))){s[i].scrollIntoView({block:"nearest"});return;}}catch(_q){}}}',
		'  function tileOpen(tile,viaKey){',
		'    if(typeof window.__collageOpen!=="function")return false;',
		'    try{return !!window.__collageOpen(tile,viaKey);}catch(_c){return false;}',
		'  }',
		'  document.addEventListener("click",function(e){',
		'    var t=e.target,tile=t&&t.closest?t.closest(".collage-tile"):null;',
		'    if(tile&&tileOpen(tile)){e.preventDefault();return;}',
		'    var a=__feyLinkOf(t);',
		'    if(a&&e.button===0&&__feyLinkKind(a.getAttribute("href"))==="https"&&a.classList.contains("video-poster")&&a.closest("figure.video-embed[data-feybon-media=video]")&&!a.closest("[data-feybon-plugin]")&&typeof window.__videoPlay==="function"){',
		'      try{if(window.__videoPlay(a)){e.preventDefault();return;}}catch(_p){}',
		'    }',
		// A TAP OR CLICK ON A LINK IN A PREVIEW SOMEONE IS WRITING shows its address with Open, as the Studio's preview
		// does (owner, 2026-12-23, "Edit shows, present opens"; engineering/decisions/2026-12-23-link-gesture-model.md).
		// Only where the page hosts the bubble (docs/src/playground/link-tip.js `tapShows`), which then opens the address
		// from its own Open button, inside that click. A modifier click (Ctrl, Cmd, Shift, Alt), a middle click, a key's
		// click (`detail` 0) and a slide link keep the rule below: they open (or move) at once.
		'    if(a&&e.button===0&&e.detail!==0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){var k=__feyLinkKind(__feyLinkHref(a));if(k==="https"||k==="mailto"||k==="tel"){try{var H=parent!==window&&parent.__feyLinkTip,f=frameElement;if(H&&H.tapShows&&f){var r=f.getBoundingClientRect(),s=f.offsetWidth?r.width/f.offsetWidth:1;e.preventDefault();H.show(a.getAttribute("title")||__feyLinkHref(a),r.left+e.clientX*s,r.top+e.clientY*s,{href:__feyLinkHref(a)});tip=1;return;}}catch(_t){}}}',
		'    __feyLinkOpen(e);',
		'  },true);',
		'  document.addEventListener("auxclick",__feyLinkOpen,true);',
		// PRESS AND HOLD SHOWS THE ADDRESS (owner, 2026-12-21: on an iPhone a hold on a link in the Playground preview
		// selected its text, where Safari's link menu should name the address). Safari's menu does not reach a link in
		// this srcdoc frame, so the frame draws its own: a finger held still on a link for HOLD_MS shows a bubble with
		// the link's address (its `title`, content-policy.js `linkAddressLabel`), and the lift opens nothing. The
		// address is the one the tap would open, so a reader checks it before following. Touch and pen only: a mouse
		// has the hover title. A link takes no system callout and, on a touch screen, no text selection, so the hold is
		// the frame's alone; the bubble stays TIP_MS after the lift (4 s, long enough to read a long address).
		'  var HOLD_MS=500,SLOP=10,TIP_MS=4000,hold=null,tip=null,swallow=null,swallowT=0,tipT=0;',
		'  var css=document.createElement("style");css.textContent="section[data-feybon-slide] a[href],section[data-feybon-slide] area[href]{-webkit-touch-callout:none}@media (pointer:coarse){section[data-feybon-slide] a[href],section[data-feybon-slide] area[href]{-webkit-user-select:none;user-select:none}}";(document.head||document.documentElement).appendChild(css);',
		'  function hideTip(){clearTimeout(tipT);if(tip===1){try{parent.__feyLinkTip.hide();}catch(_h){}}else if(tip&&tip.parentNode)tip.parentNode.removeChild(tip);tip=null;}',
		// A bubble the page draws for this frame belongs to this slide: a key (the arrows move slides) or this document
		// leaving (a re-render replaces it) puts it away, so Open never waits over a link that is gone.
		'  document.addEventListener("keydown",function(){if(tip===1)hideTip();},true);addEventListener("pagehide",function(){if(tip===1)hideTip();});',
		'  function showTip(a,x,y){hideTip();var label=a.getAttribute("title")||a.getAttribute("href");if(!label)return;',
		// The page's bubble when the page hosts one (docs/src/playground/link-tip.js): drawn at the page's size, the one
		// look the Studio shows too. The point leaves the frame through its scale, as frame-geom.js maps it in.
		'    try{var H=parent!==window&&parent.__feyLinkTip,f=frameElement;if(H&&f){var r=f.getBoundingClientRect(),k=f.offsetWidth?r.width/f.offsetWidth:1;H.show(label,r.left+x*k,r.top+y*k);tip=1;return;}}catch(_p){}',
		'    tip=document.createElement("div");tip.setAttribute("role","tooltip");tip.setAttribute("data-fey-link-tip","");tip.textContent=label;',
		'    tip.style.cssText="position:fixed;z-index:2147483000;max-width:16rem;padding:4px 8px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);font:500 12px/1.4 system-ui,sans-serif;background:var(--bg,Canvas);color:var(--text-body,CanvasText);box-shadow:0 4px 6px -1px rgb(0 0 0/.1),0 2px 4px -2px rgb(0 0 0/.1);overflow-wrap:anywhere;pointer-events:none;left:0;top:0;visibility:hidden";',
		'    document.body.appendChild(tip);var w=tip.offsetWidth,h=tip.offsetHeight,vw=innerWidth,left=Math.max(8,Math.min(x-w/2,vw-w-8)),top=y-h-28;if(top<8)top=y+28;tip.style.left=left+"px";tip.style.top=top+"px";tip.style.visibility="visible";}',
		'  function holdEnd(){if(!hold)return;clearTimeout(hold.t);hold=null;}',
		'  document.addEventListener("pointerdown",function(e){holdEnd();hideTip();swallow=null;if(e.pointerType!=="touch"&&e.pointerType!=="pen")return;var a=__feyLinkOf(e.target);if(!a||__feyLinkKind(a.getAttribute("href"))===null)return;',
		'    var x=e.clientX,y=e.clientY;hold={a:a,x:x,y:y,t:setTimeout(function(){if(!hold)return;showTip(a,x,y);swallow=a;hold=null;},HOLD_MS)};},true);',
		'  document.addEventListener("pointermove",function(e){if(hold&&Math.abs(e.clientX-hold.x)+Math.abs(e.clientY-hold.y)>SLOP)holdEnd();},true);',
		'  function lifted(){holdEnd();if(tip){clearTimeout(tipT);tipT=setTimeout(hideTip,TIP_MS);}clearTimeout(swallowT);if(swallow)swallowT=setTimeout(function(){swallow=null;},700);}',
		'  document.addEventListener("pointerup",lifted,true);',
		'  document.addEventListener("pointercancel",lifted,true);',
		'  document.addEventListener("scroll",function(){holdEnd();hideTip();},true);',
		// The click a held finger's lift can still produce opens nothing: the reader asked to read the address, not to go.
		// On `window`, capture: it runs before the link rule's `document` listener above, so that one click also skips a
		// filmstrip's slide-select, a collage tile and the video bridge. The mark lives only for that lift: the next
		// press clears it, and so does a lift (or a cancel, iOS's usual end to a long press) that brings no click
		// within 700 ms, so a later tap on the same link always opens.
		'  window.addEventListener("click",function(e){if(swallow&&__feyLinkOf(e.target)===swallow){e.preventDefault();e.stopImmediatePropagation();}swallow=null;},true);',
		'  document.addEventListener("contextmenu",function(e){if(tip||hold)e.preventDefault();},true);',
		'  document.addEventListener("keydown",function(e){',
		'    if(e.key!=="Enter"&&e.key!==" ")return;',
		'    var el=e.target,tile=el&&el.closest?el.closest(".collage-tile"):null;if(!tile)return;',
		'    try{if(!el.matches(":focus-visible"))return;}catch(_f){}',
		'    if(tileOpen(tile,true)){e.preventDefault();e.stopPropagation();}',
		'  },true);',
		'})();',
	].join('\n');
}

export function stageFitAgent(kernel, { padF, padFl, sw, sh, token }) {
	// ISOLATION + the CROP FIX. The old fit scaled each <section> and display:none'd the
	// rest — but the engine runtime OWNS the sections (its body observer re-applies its
	// own transforms on them), so it wiped our per-section scale and the slide rendered at
	// full 1280px = cropped in the frame. Fix: never touch the engine's elements. Wrap the
	// deck in OUR OWN `#fey-film` and drive a FILMSTRIP — all sections stay put at natural
	// size, and we scale+translate the film so exactly the current slide fills `#fey-fit`
	// (which clips). #fey-stage/#fey-fit/#fey-film are ID selectors (1,0,0) the engine's
	// element/:where/class rules can't clobber; #fey-stage wraps from OUTSIDE so the
	// slide's own transforms can't trap our fixed positioning. #fey-stage fills 100dvh
	// (tracks the iOS toolbars → visual center) and flex-centers #fey-fit. The translate
	// uses the section's measured `offsetTop`, so any inter-section gap is handled exactly.
	//
	// THE BOX THE SLIDE FITS INTO IS #fey-view. On the projected window the audience chrome
	// (captions, rail) floats OVER the slide's bottom edge (owner, 2026-12-05), so #fey-view
	// is the whole window there too; the fit reads it rather than #fey-stage so the chrome's
	// placement stays a stylesheet decision, never a fit one.
	return (
		'(function(){' +
		kernel + ';' +
		'var stage=document.getElementById("fey-view")||document.getElementById("fey-stage"),fitEl=document.getElementById("fey-fit"),film=document.getElementById("fey-film");' +
		'function secs(){var m=document.querySelector(".feybon");return m?m.querySelectorAll(":scope>section"):[]}' +
		'var cur=0;' +
		'function fit(){var s=secs();if(!s.length||!stage||!fitEl||!film)return;' +
		'var W=stage.clientWidth||window.innerWidth,H=stage.clientHeight||window.innerHeight;' +
		'var inset=padInset(W,H,{factor:' + padF + ',floor:' + padFl + '});' +
		'var sc=fitScale({stageW:W,stageH:H,slideW:' + sw + ',slideH:' + sh + ',insetX:inset,insetY:inset});if(!(sc>0))sc=1;' +
		'fitEl.style.width=(sc*' + sw + ')+"px";fitEl.style.height=(sc*' + sh + ')+"px";' +
		'var i=cur<0?0:(cur>s.length-1?s.length-1:cur);' +
		'var top=s[i].offsetTop||i*' + sh + ';' +
		// Hide the non-current sections (visibility, so layout/offsetTop is preserved): only the
		// current slide paints/composites — bounds the cost on a big deck (each stage iframe would
		// otherwise paint the WHOLE deck) and stops an adjacent slide bleeding through the rehearsal
		// stage's rounded-corner cards. The engine writes no section styles, so this never fights it.
		'for(var k=0;k<s.length;k++){s[k].style.visibility=k===i?"":"hidden"}' +
		'film.style.transform="scale("+sc+") translateY("+(-top)+"px)";}' +
		// `st` is the shown slide's step (null at rest); every other slide rests.
		// `st` is the shown slide's step (null at rest), or the direction it was entered by ('next' / 'prev'), which
		// resolves here against the slide's own walk; every other slide rests.
		'function show(n,st){cur=n|0;var s=secs();for(var k=0;k<s.length;k++){var at=null;if(k===cur&&st!=null){if(st==="next"||st==="prev"||st==="jump"){var w=stepsOfSection(s[k]);at=w?stepEnter(w.kind,w.count,st):null}else at=typeof st==="number"?st:null}applyStepAt(s[k],at)}fit()}' +
		'window.addEventListener("message",function(e){if(e.data&&e.data.pv!=null)show(e.data.pv,e.data.st==null?null:e.data.st)});' +
		'window.addEventListener("resize",fit);window.addEventListener("orientationchange",fit);' +
		'if(window.visualViewport){try{window.visualViewport.addEventListener("resize",fit)}catch(e){}}' +
		// Re-fit when the stage resizes, and when the film's subtree repaints (the engine may
		// re-render the deck AFTER this agent runs). childList-only, so our own style writes
		// never re-trigger it; the timers are the backstop if neither fires.
		'if(typeof ResizeObserver!=="undefined"){try{new ResizeObserver(fit).observe(stage)}catch(e){}}' +
		'if(typeof MutationObserver!=="undefined"){try{new MutationObserver(fit).observe(film,{childList:true,subtree:true})}catch(e){}}' +
		'[60,300,1200,2500].forEach(function(t){setTimeout(fit,t)});show(0);' +
		// ── THE OPENER HANDSHAKE, and why it is gated rather than optional ──────────
		// `window.opener` is null in an iframe (opener is a property of a TOP-LEVEL
		// browsing context), so every line below is inert in the srcdoc hosts and this
		// stays ONE document rather than two that drift. In the projected window it is
		// what lets the console stop guessing: `ready` says the fit is live and the
		// `{pv}` port is listening (the runtime script above is parser-blocking and
		// multi-megabyte, so an index posted at open time would land on nothing), and
		// `closed` is how a presenter closing the window by hand reaches the console —
		// polling `win.closed` would report it up to a poll late, mid-sentence.
		'if(window.opener){var OP=window.opener;var OR=location.origin;var TOK=' + token + ';' +
		// TARGETED, and carrying the token. The opener identifies its Stage by `e.source`
		// where it can — but a beat fired by a NAVIGATION arrives with a different source
		// (measured), so it would drop the one message it most needs. The token is how the
		// console recognizes its own document's goodbye.
		// Every beat also carries what the console's "Fill Stage" button needs: `fs`, whether this
		// browser can put a page full screen at all (false on iPhone, true on iPad and desktops), and
		// `full`, whether this window is full screen now. Read here, never guessed from the agent.
		// BOTH SPELLINGS of the Fullscreen API, as `docs/src/lib/fullscreen.ts` reads them: a WebKit before 16.4 exposes
		// only the `webkit`-prefixed one, and reading the unprefixed name alone reports "no full screen" there, which
		// would hide Fill Stage's use and leave `f` dead. Defensive: it is NOT the confirmed cause of the owner's iPad
		// report (2026-12-09), which is unconfirmed (decision note §15).
		'function fsOn(){return !!(document.fullscreenEnabled||document.webkitFullscreenEnabled)}' +
		'function fsEl(){return document.fullscreenElement||document.webkitFullscreenElement||null}' +
		'function fsReq(){var r=document.documentElement,f=r.requestFullscreen||r.webkitRequestFullscreen;return f?f.call(r):void 0}' +
		'function fsExit(){var f=document.exitFullscreen||document.webkitExitFullscreen;return f?f.call(document):void 0}' +
		'function tell(k){try{OP.postMessage({stage:k,tok:TOK,fs:fsOn(),full:!!fsEl()},OR)}catch(e){}}' +
		// BOTH, because neither alone is enough: `unload` is on Chrome's deprecation path
		// and does not fire for a discarded tab, and `pagehide` is the modern beat. They
		// are idempotent at the other end — teardown clears the handle before onLost.
		'window.addEventListener("pagehide",function(){tell("closed")});' +
		'window.addEventListener("unload",function(){tell("closed")});' +
		// THE ROOM DOES NOT FOLLOW LINKS. A deck's own link survives sanitizing, and a click
		// on the projected copy navigated this window away — which stranded the console (it
		// went on posting the live slide index at a page it no longer owned) and handed a
		// foreign origin `window.opener` on the origin that holds the user's API key. On the
		// audience surface a link click is always accidental, so it is simply not a gesture.
		//
		// `a,area[href]` — NOT `a[href]`, which is the narrower selector this shipped with and
		// which misses two of the three shapes that actually navigate. Measured, all three
		// surviving `sanitizeSlideHtml`: an SVG `<a xlink:href>` holds no `href` ATTRIBUTE, so
		// `closest('a[href]')` is false for it while `closest('a')` is true — and a real click
		// on one navigated the window; and an `<area href>` inside a `<map>` is not an `<a>` at
		// all, so only naming `area` catches it. (A `<meta http-equiv=refresh>` survives the
		// sanitizer too but is inert in a `document.write`n `about:blank` document — measured —
		// so every live vector is click-gated, which is what makes this one listener enough.)
		'document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a,area[href]");if(a)e.preventDefault()},true);' +
		// A middle click fires `auxclick`, not `click`, and the browser opens the link in a new tab by default.
		'document.addEventListener("auxclick",function(e){var a=e.target&&e.target.closest&&e.target.closest("a,area[href]");if(a)e.preventDefault()},true);' +
		// ── THE STAGE DRIVES ───────────────────────────────────────────────────────
		// Keyboard, wheel and swipe move the deck, and the console follows. `nav()` does
		// not move this window directly: it TELLS the opener, which owns `idx`, and the
		// `{pv}` that comes back is what repaints. One writer, so the two surfaces cannot
		// disagree about which slide is up — and a move made here survives the console
		// re-deriving state for its own reasons.
		'function nav(a){if(a)try{OP.postMessage({stage:"nav",act:a,tok:TOK},OR)}catch(e){}}' +
		// `keyAction` with the map passed EXPLICITLY — its default argument is a
		// module-scope constant that does not survive `.toString()` inlining.
		'window.addEventListener("keydown",function(e){' +
		'if(e.metaKey||e.ctrlKey||e.altKey)return;' +
		// A FOCUSED BUTTON KEEPS ITS NATIVE KEYS. `PRESENT_KEYMAP` maps `' '` to `next`, and this
		// listener is on `window`, so Space on a focused button would be taken from it and turn the
		// deck instead (measured on the old control bar: 3/7 -> 4/7 on a Previous button). The rail's
		// own segments stop these keys themselves (PresentRail.tsx); this guards any other button a
		// deck or a later chrome puts here. Every other key still drives the deck.
		'if(e.target&&e.target.closest&&e.target.closest("button")&&(e.key===" "||e.key==="Enter"))return;' +
		'if(e.key==="f"||e.key==="F"){e.preventDefault();toggleFull();return}' +
		'var a=keyAction(e.key,PRESENT_KEYMAP);if(!a)return;e.preventDefault();nav(a);});' +
		// A firm flick, not a reflexive scroll — the same gate, threshold and cooldown the
		// console applies, so a trackpad means the same thing on either surface.
		//
		// `ctrlKey||metaKey` STANDS DOWN, and it is not optional: a trackpad PINCH reaches the
		// page as ctrl+wheel, so a gate that does not read it scrubs the deck when the user
		// meant to zoom. `present-transport.mjs` names this exact pair as the #1294 root cause,
		// and shipping it again here is what the kernel exists to stop. (Measured on this
		// document before the fix: ctrl+wheel turned the deck.) The Stage does not zoom — it is
		// the projected copy, not a Studio surface — so standing down is the whole behavior.
		'var gate=createWheelGate();' +
		'window.addEventListener("wheel",function(e){if(e.ctrlKey||e.metaKey)return;' +
		'var a=gate(e.deltaX,e.deltaY,Date.now());if(a){e.preventDefault();nav(a)}},{passive:false});' +
		// Touch, via the shared swipe geometry — AND the shared finger-count rule.
		//
		// `createZoomGesture` is inlined here purely as the PINCH DETECTOR its `up()` docblock
		// demands: "Reading it [`swipeBlocked`] is what a surface must do BEFORE calling
		// `swipeAction`." The first cut did not, and measured on this document a pinch-out AND
		// a pinch-in both turned the deck forward — the hand-rolled "first touch to last touch"
		// twin the kernel was written to retire. `max:1` keeps it a counter and nothing more:
		// the scale can never leave 1, so no zoom or pan behavior is added to the Stage, and a
		// genuine one-finger swipe returns null from `move` without ever setting `moved`, so
		// `swipeBlocked` stays false for exactly the gesture that should still turn the deck.
		'var zoom=createZoomGesture({min:1,max:1});' +
		'function pts(e){var o=[],t=e.touches||[];for(var i=0;i<t.length;i++)o.push({x:t[i].clientX,y:t[i].clientY});return o}' +
		'var t0=null;' +
		'window.addEventListener("touchstart",function(e){var p=pts(e);zoom.down(p);' +
		't0=p.length===1?{x:p[0].x,y:p[0].y}:null},{passive:true});' +
		'window.addEventListener("touchmove",function(e){zoom.move(pts(e),{w:innerWidth,h:innerHeight})},{passive:true});' +
		'window.addEventListener("touchend",function(e){var rest=(e.touches&&e.touches.length)||0;' +
		'var blocked=zoom.up(rest).swipeBlocked;var t=e.changedTouches&&e.changedTouches[0];' +
		'var from=t0;if(rest===0)t0=null;' +
		'if(blocked||!from||!t)return;' +
		'var a=swipeAction({dx:t.clientX-from.x,dy:t.clientY-from.y});if(a)nav(a);},{passive:true});' +
		// ── NO CONTROLS, AND A RAIL THAT COMES AND GOES ────────────────────────────
		// The Stage is the slide and nothing else (owner, 2026-12-05). It carried an auto-hiding
		// transport bar until then; the console is the transport, and this window answers every
		// verb the parity rule names (above) without drawing a button for any of them.
		//
		// The progress rail, when the presenter has it on, shows for a beat on each slide change
		// (`{pv}` from the console) and on input at this machine, then fades: the room sees where
		// the talk is as it moves, and the slide alone the rest of the time. The pointer hides
		// on the same beat (`fey-idle`), so a mouse left over the slide is not projected.
		'var rail=document.getElementById("fey-rail"),root=document.documentElement,hideT=0;' +
		// Two beats, not one: a slide change from the console shows the RAIL only, because nobody
		// touched this machine and a pointer left over the slide must stay hidden. A KEY here is
		// the same: it turns the slide, and a presentation clicker is a keyboard, so it shows the
		// rail and never the pointer (owner, 2026-12-08: "Keys change slides only"). Only a mouse
		// move or a touch at this machine shows the pointer.
		// NOT WHILE THE FILL PILL IS UP ON A TOUCH-ONLY SCREEN: a touch that makes something appear is a hover to
		// iOS, which then sends no click (run 50383683986: three short taps on the tap layer, hint up, no click). The
		// rail fading in on the touch's `poke` was that change (§15.7). Where a pointer hovers there is no such rule,
		// so the rail comes and goes as ever, and the pill fades with the pointer (§16).
		'function beat(){if(rail&&!(pill&&!hover))rail.classList.add("on");clearTimeout(hideT);hideT=setTimeout(function(){if(rail)rail.classList.remove("on");if(pill&&hover&&met)pill.n.style.opacity="0";root.classList.add("fey-idle")},2400)}' +
		// The pill returns on a MOVE or a touch at this machine only, never on a key or a console slide change.
		// It FADES only once a mouse has moved over this window (`met`, owner, 2026-12-20, event e5063b2a): the Stage
		// opens while the presenter's mouse is still on the console, so a fade from the first beat hid the pill before
		// anyone looked at it (desktop Firefox, 3743adf: opacity 0 at 3 s, no move made).
		'var met=0;' +
		'function poke(){root.classList.remove("fey-idle");if(pill)pill.n.style.opacity="1";beat()}' +
		'window.addEventListener("mousemove",function(){met=1;poke()});window.addEventListener("keydown",beat);window.addEventListener("touchstart",poke,{passive:true});' +
		'window.addEventListener("message",function(e){if(e.data&&e.data.pv!=null)beat()});' +
		// FULL SCREEN from `f` (above), a user gesture in THIS document, which the Fullscreen API wants. There is no
		// double-click toggle (owner, 2026-12-18, §16): a deck can be interactive (chart popovers, video), and a
		// double-click on it must stay the deck's.
		// The request's promise is caught too: a decline rejects it, and a bare rejection is console noise.
		'function quiet(p){if(p&&p.catch)p.catch(function(){})}' +
		'function toggleFull(){try{quiet(fsEl()?fsExit():fsReq())}catch(x){}}' +
		// HOW THIS STAGE FILLS ITS SCREEN (owner, 2026-12-18, §16). The console says which, once this window is ready
		// (`{fillMode}`, stage-window.js): "console" where the browser can DELEGATE the presenter's click to this window
		// (Chrome, Edge: the console's Fill Stage button asks, `{full:"ask"}`, and this window fills itself with the
		// delegated activation); "pill" everywhere else (Safari, Firefox), where a request needs a gesture in THIS
		// document. In "pill" mode, whenever this window can fill but is not filled, a pill says "Tap or click to fill
		// the screen" and the next tap or click here fills it. Any exit from full screen (Escape, the browser's own exit,
		// a swipe) brings the pill back. A browser that cannot fill a page (iPhone) shows no pill, and a note instead (below).
		//
		// THE TAP IS CONSUMED, ON A LAYER OF ITS OWN, and only while the pill is up: a transparent layer covers the
		// Stage with its own click listener, so the filling tap never also starts a video or opens a chart popover. A
		// filled Stage has no layer and no click behavior of its own: every click reaches the slide. `click` only:
		// iPadOS gives `touchend` no activation (run 50331446485), and iOS sends a tap's click only over an element it
		// reads as clickable (§15.6). Text selection is off while the pill is up (a slow tap otherwise selects), and
		// each property is put back alone.
		//
		// THE PILL FADES ON IDLE where a pointer hovers (a mouse or trackpad: it must never sit in a shared screen), once
		// a mouse has moved over this window, and returns on the next move (`poke`), never on a key or a slide change. On a touch-only screen it stays until
		// tapped, the rail stays hidden, and the tap layer keeps its pointer cursor through idle (`data-stage-asking`):
		// iOS reads a touch that makes something appear as a hover and sends no click (§15.7), and sends a tap's click
		// only over something it reads as clickable (§15.6). Where a pointer hovers, the rail and the idle cursor
		// behave as ever.
		'var mode="",pill=null,hover=!!(window.matchMedia&&matchMedia("(hover:hover)").matches);' +
		'function go(ev){ev.preventDefault();ev.stopPropagation();try{quiet(fsReq())}catch(x){}}' +
		'function hidePill(){if(!pill)return;pill.n.remove();pill.p.remove();root.removeAttribute("data-stage-asking");root.style.webkitUserSelect=pill.w;root.style.userSelect=pill.u;pill=null}' +
		'function showPill(force){if(pill||fsEl()||!fsOn()||(mode!=="pill"&&!force))return;' +
		// The live region goes in EMPTY and the words follow, so a screen reader announces them.
		'var n=document.createElement("div");n.setAttribute("data-stage-ask","");n.setAttribute("role","status");' +
		'n.style.cssText="position:fixed;left:50%;bottom:8vh;transform:translateX(-50%);z-index:2147483647;padding:.7em 1.3em;border-radius:999px;font:600 18px/1.2 system-ui,sans-serif;background:rgba(0,0,0,.78);color:white;pointer-events:none;transition:opacity .4s ease";' +
		'document.body.appendChild(n);requestAnimationFrame(function(){n.textContent="Tap or click to fill the screen"});' +
		'var pad=document.createElement("div");pad.setAttribute("data-stage-tap","");' +
		'pad.style.cssText="position:fixed;inset:0;z-index:2147483646;cursor:pointer;background:transparent;-webkit-tap-highlight-color:transparent";' +
		'pad.addEventListener("click",go);document.body.appendChild(pad);' +
		'pill={n:n,p:pad,w:root.style.webkitUserSelect||"",u:root.style.userSelect||""};if(!hover)root.setAttribute("data-stage-asking","");root.style.webkitUserSelect="none";root.style.userSelect="none";poke();tell("ask")}' +
		// WHERE THIS WINDOW CANNOT FILL A PAGE AT ALL (owner, 2026-12-20, event e5063b2a): no pill, since a tap would do
		// nothing, but one line saying so, chosen by what the device can do, never by its name. A phone-sized screen
		// (every iPhone browser: WebKit gives a page no full screen on a phone) reads "This device can't fill the
		// screen."; a touch screen that is not a phone (an in-app browser on iPad, such as Firefox or Chrome there,
		// whose WebKit view has full screen off) reads "This browser can't fill the screen. Open Feybon in Safari.";
		// anything else, "This browser can't fill the screen." It takes no clicks and shows once, for 10 s, then fades:
		// it must not sit on a projected slide, and nothing brings it back, since a touch that makes something appear
		// costs iOS its click on the slide (§15.7).
		'var note=null;' +
		'function noteText(){var s=Math.min(screen.width||0,screen.height||0);' +
		'if(s&&s<500)return "This device can\'t fill the screen.";' +
		'if(!hover&&navigator.maxTouchPoints>0)return "This browser can\'t fill the screen. Open Feybon in Safari.";' +
		'return "This browser can\'t fill the screen."}' +
		'function showNote(){if(note||fsOn())return;' +
		'note=document.createElement("div");note.setAttribute("data-stage-cannot","");note.setAttribute("role","status");' +
		'note.style.cssText="position:fixed;left:50%;bottom:8vh;transform:translateX(-50%);z-index:2147483647;padding:.7em 1.3em;border-radius:999px;font:600 18px/1.2 system-ui,sans-serif;background:rgba(0,0,0,.78);color:white;pointer-events:none;transition:opacity .4s ease;max-width:90vw;text-align:center";' +
		'var t=noteText();document.body.appendChild(note);requestAnimationFrame(function(){note.textContent=t});' +
		'setTimeout(function(){note.style.opacity="0"},10000)}' +
		'window.addEventListener("message",function(e){if(e.origin!==OR||e.source!==OP||!e.data)return;' +
		'if(e.data.fillMode){mode=String(e.data.fillMode);if(mode==="pill"){if(fsOn())showPill();else showNote()}else hidePill();return}' +
		'if(e.data.full!=="ask"||fsEl()||!fsOn())return;' +
		// "console" mode: the console's press, its click DELEGATED here, so this window asks for full screen itself
		// (Chrome, Edge fill in one press). A refusal, or a request that does not answer within 1 s (§15.5), draws the
		// pill as a fallback, so the press is never silent.
		'if(pill){tell("ask");return}' +
		'var p;try{p=fsReq()}catch(x){showPill(1);return}' +
		'if(p&&p.then){var done=0;p.then(function(){done=1},function(){done=1;showPill(1)});setTimeout(function(){if(!done&&!fsEl())showPill(1)},1000)}else setTimeout(function(){if(!fsEl())showPill(1)},600)});' +
		'function fsChanged(){if(fsEl())hidePill();else showPill();tell(fsEl()?"full":"window")}' +
		'document.addEventListener("fullscreenchange",fsChanged);document.addEventListener("webkitfullscreenchange",fsChanged);' +
		// The readiness mark: every handler above is installed. A key pressed before this could
		// reach no handler (followups.d/3101-p4), so a caller that drives the Stage waits for it.
		'poke();root.setAttribute("data-stage-ready","");' +
		'tell("ready");}' +
		'})();'
	);
}

// GEOMETRY globals the fit and sync agents and the runtime read: the deck's `@size` box, and
// whether the builder asked for the engine's slide edge.
const GEOM_AGENT = 'window.__SLIDE_W=+D.w||1280;window.__SLIDE_H=+D.h||720;if(D.edge==="1")window.__SLIDE_EDGE=1;';

// The Stage's reveal: shown once its own faces are ready (lib/core/preview-font-gate.mjs).
const STAGE_REVEAL_AGENT =
	'function lattStageReveal(){requestAnimationFrame(function(){var st=document.getElementById("fey-stage");if(st)st.style.visibility="visible"})}' +
	onFontsReady('lattStageReveal');

/**
 * THE SAME INPUT KERNEL THE CONSOLE RUNS, inlined by source (HARD RULE #1): the fit factor
 * (`fitScale`/`padInset`, lib/core/present-transport.mjs), the gesture readers, and the step painter
 * (lib/core/step-state.mjs), so the docs stage, the rehearsal stage and the export player scale and
 * step by identical maths, and the Stage reads keyboard, wheel and swipe exactly as the console does
 * (a second hand-rolled reader is how two surfaces drift). See P3 of 2026-07-07-html-feybon-player.md.
 *
 * Each is ASSIGNED to a var named exactly as the agent's call sites use it: a bundler renames an
 * imported function, and `.toString()` then carries the renamed or anonymous form, which once left
 * `padInset` undefined at the call site and never scaled the slide (the presenter CROP).
 * `test/unit/export/inlinable-kernels.test.js` keeps every one self-contained enough to survive the
 * trip (no module-scope closure). `keyAction` defaults its map argument to a module-scope constant,
 * which does NOT travel, so the map is inlined beside it and passed explicitly.
 *
 * The build serializes these in Node (docs/scripts/sync-playground-assets.mjs writes the file), so
 * the source that travels is the module's own text rather than a minified copy.
 */
export function stageKernel() {
	return [
		`var fitScale=${fitScale.toString()}`,
		`var padInset=${padInset.toString()}`,
		`var keyAction=${keyAction.toString()}`,
		`var swipeAction=${swipeAction.toString()}`,
		`var createWheelGate=${createWheelGate.toString()}`,
		`var createZoomGesture=${createZoomGesture.toString()}`,
		`var PRESENT_KEYMAP=${JSON.stringify(PRESENT_KEYMAP)}`,
		// The step painter, so the Stage shows the console's step of a `_build` / `_focusSteps`
		// slide, painted exactly as the console and the exported player paint it.
		`var applyStepAt=${applyStepAt.toString()}`,
		`var stepsOfSection=${stepsOfSection.toString()}`,
		`var stepEnter=${stepEnter.toString()}`,
	].join(';\n');
}

/**
 * Every agent, by the name a tag gives in `data-agent`, as the body of a function of `D` (the tag's
 * dataset). Per-deck values are read from `D` at run time, never spliced into the text, so the file
 * is the same bytes for every deck.
 */
function agentBodies() {
	return {
		// In <head>, before every revealer (its placement rule is in preview-font-gate.mjs).
		fontgate: fontGateAgent(),
		geom: GEOM_AGENT,
		// `data-gap` is the visible px between slides; `data-clamp="1"` clips the filmstrip tail.
		fit: 'var G=+D.gap||0,C=D.clamp==="1";\n' + fitAgent('G', 'C'),
		link: linkGuardAgent(),
		sync: 'var G=+D.gap||0;\n' + syncAgent('G'),
		'stage-reveal': STAGE_REVEAL_AGENT,
		// `data-sw`/`data-sh` the slide box, `data-padf`/`data-padfl` the inset, `data-tok` the opener's token.
		'stage-fit':
			// The opener's token leaves the DOM once read: deck CSS shares this document and an attribute,
			// unlike script text, is something a selector can match (found by review). It is in the DOM from
			// the moment the parser reads this tag until the agents file has loaded and run, and a render can
			// fall in that window. Accepted: the deck is the Studio user's own, and the frame's own policy
			// (previewCspMeta) limits where a selector-driven request can go.
			'var __pf=+D.padf||0,__pl=+D.padfl||0,__sw=+D.sw||1280,__sh=+D.sh||720,__tk=String(D.tok||"");' +
			'try{var __me=typeof me!=="undefined"?me:document.currentScript;if(__me)__me.removeAttribute("data-tok");}catch(e){}\n' +
			stageFitAgent(stageKernel(), { padF: '__pf', padFl: '__pl', sw: '__sw', sh: '__sh', token: '__tk' }),
	};
}

/** The attribute the agents file sets on `<html>` whenever it runs (see frameAgentsSource). */
export const AGENTS_MARK = 'data-fey-agents';

/** The names a tag may give in `data-agent`. */
export const AGENT_NAMES = Object.freeze(['fontgate', 'geom', 'fit', 'link', 'sync', 'stage-reveal', 'stage-fit']);

/**
 * The text of `feybon-frame-agents.js`. `document.currentScript` is the tag being run (a classic,
 * parser-inserted script), so each run reads its own tag's data; an unknown name runs nothing, and so
 * does a run whose current script is not a real `<script>` element (a clobbered `currentScript`).
 * @returns {string}
 */
export function frameAgentsSource() {
	const bodies = agentBodies();
	const names = Object.keys(bodies);
	if (names.join() !== AGENT_NAMES.join()) throw new Error('frame-agents: AGENT_NAMES and the agent bodies disagree');
	return (
		'/* Feybon preview-frame agents (lib/core/frame-agents.mjs). Generated; do not edit. */\n' +
		// The tag is read through Document.prototype's own getter, and must be a real <script>: a named
		// element (`<img name="currentScript">`) shadows `document.currentScript`, and author markup sits
		// in this document (found by the red team; the sanitizer strips the name today, this is the second wall).
		'(function(){var g=Object.getOwnPropertyDescriptor(Document.prototype,"currentScript"),me=g&&g.get?g.get.call(document):null;' +
		'if(!(me instanceof HTMLScriptElement))return;' +
		// THE MARK THAT THIS FILE RAN. The hosts hide their slides only under it (deck-preview's
		// `html[data-fey-agents] .feybon`), and the Stage's opener reads it once the document has
		// loaded, so a file that never ran (a 404 after a deploy, a refused load) leaves the slides
		// visible and says so, instead of a blank pane or projector (found by the inversion lens).
		'document.documentElement.setAttribute("' + AGENTS_MARK + '","");var D=me.dataset;var A={\n' +
		names.map((n) => JSON.stringify(n) + ':function(D){\n' + bodies[n] + '\n}').join(',\n') +
		'\n};var f=Object.prototype.hasOwnProperty.call(A,D.agent)?A[D.agent]:null;if(f)f(D);})();\n'
	);
}

const UNESC = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>' };

/**
 * FOR TESTS AND TOOLS: `html` with each agent tag replaced by an inline script holding exactly what
 * that tag runs (the agent and the file's AGENTS_MARK), its data bound (`(function(D){…})({…})`). A test that reads or runs an agent out of a
 * built document keeps working against the real agent; a frame never gets this form.
 * @param {string} html
 * @returns {string}
 */
export function inlineAgents(html) {
	const bodies = agentBodies();
	const src = String(html);
	// Found by `data-agent`, the one attribute only agent tags carry, and read by position rather than
	// by one big pattern: `agentTag` writes `<script{attrs} {address} data-agent="…"{data}></script>`.
	const MARK = ' data-agent="';
	const CLOSE = '></script>';
	let out = '';
	let from = 0;
	for (let at = src.indexOf(MARK); at !== -1; at = src.indexOf(MARK, at + 1)) {
		const open = src.lastIndexOf('<script', at);
		const end = src.indexOf(CLOSE, at);
		if (open < from || end === -1) continue;
		const head = src.slice(open + 7, at); // the attributes, the address last
		const nameEnd = src.indexOf('"', at + MARK.length);
		const agent = src.slice(at + MARK.length, nameEnd);
		if (!Object.hasOwn(bodies, agent)) continue;
		const D = { agent };
		for (const [, k, v] of src.slice(nameEnd + 1, end).matchAll(/ data-([a-z0-9]+)="([^"]*)"/g)) D[k] = v.replace(/&(?:amp|quot|lt|gt);/g, (e) => UNESC[e]);
		const attrs = head.slice(0, head.lastIndexOf(' '));
		// The mark too, as the file sets it, so a test of "hidden until fit" runs what a frame runs.
		out += src.slice(from, open) + '<script' + attrs + '>document.documentElement.setAttribute("' + AGENTS_MARK + '","");(function(D){\n' + bodies[agent] + '\n})(' + JSON.stringify(D) + ');</script>';
		from = end + CLOSE.length;
		at = end;
	}
	return out + src.slice(from);
}
