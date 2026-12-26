// The Studio's Reading view's link rule: lib/core/link-open.mjs's rule for a web link, as a function. It lives beside
// its one user (ReadArticle.tsx), so it ships only in the Reading view's chunk, not in the frames' eager one.

import contentPolicy from '../../../../lib/core/content-policy.js';

/** The address a link carries, as `__feyLinkHref` reads it: `href`, else SVG's `xlink:href`. */
function linkHrefOf(a) {
	let h = a.getAttribute('href');
	if (h == null && a.getAttributeNS) h = a.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
	return h == null ? null : String(h);
}

/** The nearest link around `t` that carries an address, as `__feyLinkOf` finds it; null when there is none. */
function linkOf(t) {
	let a = t && t.closest ? t.closest('a,area') : null;
	while (a && linkHrefOf(a) == null) {
		const up = a.parentElement;
		a = up && up.closest ? up.closest('a,area') : null;
	}
	return a;
}

/**
 * The web-link half of `linkOpenScript`'s rule (lib/core/link-open.mjs), as a function, for a page that shows a deck in its OWN document rather than in a
 * frame it can inject into: the Studio's Reading view. The site's content-security policy grants no `unsafe-eval`, so
 * that page cannot run `linkOpenScript`'s text. A web link (https) opens in a new tab with no opener and no referrer,
 * for a plain, middle, Ctrl, Cmd, Shift or Alt click, exactly as `__feyLinkOpen` does. That matters most for an SVG
 * link (a Mermaid `click … href`), which carries none of `linkSafeAttrs` and would otherwise replace the page in its
 * own tab (owner, 2026-12-26: "diagram links yes"). Any other address opens nothing, as there. A slide, email or phone
 * link is left to the page: it returns false and does not touch the event, so an email or phone link opens its app and
 * a slide link does what the page's own `#id` does. That is the one place it differs from `__feyLinkOpen`, which takes a
 * slide link's click and middle click: here a middle click on a slide link opens the Studio at `#id` in another tab.
 * `link-open.test.js` runs this beside `linkOpenScript` on the same clicks, so the two cannot drift apart.
 * @param {MouseEvent} e  a `click` or `auxclick`, in the capture phase
 * @param {{ open: (url: string, target: string, features: string) => unknown }} win
 * @returns {boolean} true when it took the click (opened a web link, or refused an address) and called `preventDefault`
 */
export function openWebLinkClick(e, win) {
	if (e.type === 'auxclick' && e.button !== 1) return false;
	if (e.type === 'click' && e.button !== 0) return false;
	const a = linkOf(/** @type {Element | null} */ (e.target));
	if (!a) return false;
	const h = /** @type {string} */ (linkHrefOf(a));
	const k = contentPolicy.linkHrefKind(h);
	if (k === 'slide' || k === 'mailto' || k === 'tel') return false;
	e.preventDefault();
	// Any other address opens nothing, as in `__feyLinkOpen`: the sanitizer already dropped it; this is the last layer.
	if (k !== 'https') return true;
	const u = h.replace(/[\t\n\r]/g, '').trim();
	try {
		win.open(u, '_blank', 'noopener,noreferrer');
	} catch {}
	return true;
}
