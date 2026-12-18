/**
 * lib/core/sanitize-slide-html.mjs
 *
 * The single-source slide-HTML sanitizer LOGIC, shared by two consumers
 * (HARD RULE #1):
 *   1. the docs-site preview builders (browser) — the original #616 guard, and
 *   2. the self-contained `.html` EXPORT assembler (Node) — 2026-07-07 §Security 1.
 *
 * NO external imports ON PURPOSE. DOMPurify (and, in Node, jsdom) are supplied by
 * the HOST, never imported here — because this file lives outside `docs/`, and if
 * it imported `dompurify` the docs Astro/rollup build would resolve that bare
 * specifier against the ROOT `node_modules` (not `docs/node_modules`) and fail in a
 * docs-only CI install. So this module holds only the allowlist + the sanitize
 * logic; each host injects its own DOMPurify from its own `node_modules`:
 *   - browser (docs shim): `createSlideSanitizer(DOMPurify, window)`
 *   - Node (export):       `createSlideSanitizer(DOMPurify, new JSDOM('').window)`
 * ESM (`.mjs`) so rollup (docs), esbuild (emulator), and `node --test` (dynamic
 * import) all accept it; the root package is CJS, hence the explicit `.mjs`.
 *
 * The XSS precondition behind #616 (threat model §5.1 T-CONTENT): the engine
 * renders markdown with `html: true` and NO downstream sanitizer, and untrusted
 * slide HTML then reaches a live surface — a same-origin `srcdoc` preview frame
 * (docs) OR a shared `.html` opened by a RECIPIENT at `file://` (export).
 *
 * REUSE, DON'T REINVENT (HARD RULE #15): wraps DOMPurify (the vetted standard),
 * not a hand-rolled allowlist. We keep DOMPurify's default profile (HTML + SVG +
 * MathML — the engine emits inline chart `<svg>` and KaTeX MathML) and additionally
 * FORBID the tags a slide never carries (`<script>`, `<style>`, `<iframe>`,
 * `<object>`, `<embed>`, `<form>`, `<input>`, `<base>`, `<link>`, `<meta>`). The
 * default already strips `on*`, `javascript:`/`vbscript:`/`data:html`, and
 * `<foreignObject>`. Inline `style` is KEPT (the engine emits `url()` for
 * backgrounds / logo masks — a resource load, not script); only the LEGACY
 * script-in-CSS vector (`expression()`, `-moz-binding`, `behavior:`,
 * `javascript:`/`vbscript:`) is stripped.
 */

// The strip lists and the script-in-style test are the security spine's policy table, where the
// linter's S2 rules will read them too (lib/core/content-policy.js; 2026-11-03-security-findings-spine.md §2). Re-exported
// under the names DOMPurify's config and this file's importers use. A require-free CommonJS leaf, so the
// one import below is the only one: the two pages that evaluate this file's TEXT swap exactly that line
// for the table's body (lib/core/policy-page-script.js).
import contentPolicy from './content-policy.js';

// Tags a rendered slide never legitimately carries, and the attributes stripped on top of DOMPurify's
// default profile.
export const FORBID_TAGS = contentPolicy.FORBID_TAGS;
export const FORBID_ATTR = contentPolicy.FORBID_ATTR;

// THE OUTPUT PROFILES' ACCESSIBLE HALF: every host output profile's `slideTags` (output-profiles.js `OUTPUT_PROFILES`,
// each tag with its justification there). Today that is typeset math's `<semantics>` and `<annotation>`, which
// DOMPurify's default MathML profile drops: the `<annotation>` holds the source TeX, so stripping the element while
// keeping its text left the raw LaTeX as a bare text node inside `<math>`, read out after the formula. A plugin never
// adds a tag here: it declares an output kind, and the kind's profile is the host's (2026-11-01-plugin-contract-hollywood.md).
//
// `lat-pane` is the PANE Cell (lib/core/panes.js): a slide whose body holds two components
// wraps each component's body in one. DOMPurify drops unknown element names but keeps their
// children, so without this entry a Studio or Playground preview flattened both panes into one
// unstyled column while the CLI export (which does not sanitize) drew them. It is a plain
// container with no behavior of its own — no content model, no URL or script grammar, never
// registered as a custom element — and its attributes pass the same ALLOWED_ATTR filter as a
// `<div>`'s. A `<div class="lat-pane">` would not do: the component CSS reaches a pane through
// `:is(section,lat-pane)`, which only keeps its specificity because `lat-pane` is a TYPE.
export const ADD_TAGS = [...contentPolicy.PROFILE_SLIDE_TAGS, 'lat-pane'];

// Two SVG PRESENTATION attributes DOMPurify's default profile drops, both of which the
// engine emits and neither of which any CSS backstops. Enumerated-keyword values only —
// no URL grammar, no script grammar, nothing to smuggle — so allowing them costs the
// threat model nothing, the same reasoning the output profiles use for math's tags above.
//
// BE PRECISE ABOUT WHY THAT IS SAFE, because the next person widening this list will reuse
// the reasoning. Measured against the installed DOMPurify through `createSlideSanitizer`:
//
//   dominant-baseline="javascript:alert(1)"       → attribute STRIPPED
//   dominant-baseline="url(javascript:alert(1))"  → survives verbatim
//   vector-effect="url(javascript:alert(1))"      → survives verbatim
//
// So URI validation IS still applied to an `ADD_ATTR` attribute — a bare `javascript:` is
// caught. What gets through is the `url(…)` wrapper, because DOMPurify's allowed-URI test
// accepts a leading `[a-z+.-]+` run followed by a non-scheme character, and `url(` satisfies
// it. Those values are inert here for a SECOND, independent reason: both properties are
// enumerated-keyword-only, so the CSS parser discards anything else without fetching.
//
// The safety therefore rests on the GRAMMAR, with URI validation as a partial backstop, not
// the reverse. Adding an attribute whose grammar genuinely admits `url()` — a real fetch —
// would be a live vector that the `url(` gap in the URI test would NOT catch.
//
// `vector-effect` is the load-bearing one. `journey.transform.js` draws its sentiment
// curve into a `preserveAspectRatio="none"` viewBox with a 2.5-unit stroke and relies on
// `non-scaling-stroke`; nothing sets `stroke-width` in CSS. Stripped, the non-uniform
// stretch scales that stroke by ~77x at gallery geometry and the whole chart area paints
// as one solid slab. That has been shipping in every Studio artifact and in the exported
// player, while the CLI PDF of the same deck is correct.
//
// `dominant-baseline` is emitted attribute-only by quadrant, radar, gantt and state-chart
// (funnel and word-cloud have CSS backstops and were unaffected). Stripped, a centered
// label sits ~35% of its font-size low — and worse, `quadrant`'s placement pass avoids
// collisions by MEASURING the box this attribute defines, so removing it reintroduces the
// phantom-box overlap `funnel.transform.js` names in its own comments.
//
// Measured across the 75 `*.gallery.md` decks through this very sanitizer: 543
// `dominant-baseline` and 66 `vector-effect` were being dropped.
export const ADD_ATTR = ['dominant-baseline', 'vector-effect'];

// Legacy script-in-inline-style vectors. url() is deliberately NOT here (see the table).
export const STYLE_SCRIPT_RE = contentPolicy.STYLE_SCRIPT_RE;


// A Library photo reaches a preview as a `blob:` object URL the Studio minted for it
// (docs/src/components/studio/media-urls.ts; engineering/decisions/2026-10-12-library-media-assets.md).
// DOMPurify's default URL policy refuses `blob:`, which strips the `src` the engine just resolved
// and leaves a pictureless <img>. So this one shape is let through, and nothing wider:
//   · the TAG is an image or a media element, whose `src` is only ever fetched and painted, never
//     navigated to or run, so a blob that is not a picture is just a broken picture;
//   · the ATTRIBUTE is `src`, never `href`: an anchor to a blob navigates, and a blob can be a page;
//   · the ORIGIN is the window's own, so a deck cannot name a blob from anywhere else, and the
//     path is a UUID, which is what `URL.createObjectURL` mints and what an author cannot guess.
// No `win.location`, an opaque origin (`null`) or a window-less host never matches: it fails closed.
const OBJECT_URL_TAGS = new Set(['img', 'video', 'audio', 'source']);
const OBJECT_URL_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isOwnObjectUrlSrc(node, data, win) {
	if (data.attrName !== 'src' || !OBJECT_URL_TAGS.has(String(node.localName || '').toLowerCase())) return false;
	const origin = win?.location?.origin;
	if (typeof origin !== 'string' || origin === 'null' || !/^https?:\/\//.test(origin)) return false;
	const v = String(data.attrValue ?? '');
	const prefix = `blob:${origin}/`;
	return v.startsWith(prefix) && OBJECT_URL_PATH.test(v.slice(prefix.length));
}

// WHERE A LINK MAY GO (content-policy.js `linkHrefKind`): another slide, an https page, an email or a phone
// number. Any other address on a link element loses its `href` and the link reads as plain text. Narrower than
// DOMPurify's default URI policy, which admits `http:`, `ftp:`, relative paths and more. Only on the elements
// that navigate (`a`, SVG `a`, `area`): an `href` on `<use>` or `<image>` is a fetch, which the default policy
// and the web-reference scanner own.
export const linkHrefKind = contentPolicy.linkHrefKind;
function isRefusedLink(node, data) {
	const name = data.attrName;
	if (name !== 'href' && name !== 'xlink:href') return false;
	if (!contentPolicy.LINK_TAGS.has(String(node.localName || '').toLowerCase())) return false;
	return contentPolicy.linkHrefKind(data.attrValue) === null;
}

/**
 * Build a configured sanitizer from a DOMPurify factory and a `window` (the
 * dependency-injection seam — the ONLY entry point). Returns `(html) => cleanHtml`.
 *
 *   const sanitize = createSlideSanitizer(DOMPurify, window);           // browser
 *   const sanitize = createSlideSanitizer(DOMPurify, new JSDOM('').window); // Node
 *
 * `filterAttr`, when given, sees every attribute in the SAME pass, before the serializer, and
 * returns `false` to remove it, a string to replace its value, or anything else to keep it. The
 * code-package door passes its rule (lib/core/door-attr.mjs `doorFilterAttr`): a transform's output
 * keeps only the addresses its slide already held and none of the engine's channel markers
 * (contract note §9). One parse and one serialization, so nothing the rule approved can be
 * re-spelled by a second round trip.
 *
 * @param {(win: any) => any} DOMPurifyFactory  the `dompurify` default export
 * @param {any} win                             a DOM `window` (real or jsdom)
 * @param {{ filterAttr?: (tag: string, name: string, value: string) => boolean | string }} [opts]
 * @returns {(html: string) => string}
 */
export function createSlideSanitizer(DOMPurifyFactory, win, { filterAttr } = {}) {
	const dp = DOMPurifyFactory(win);
	dp.addHook('uponSanitizeAttribute', (node, data) => {
		if (data.attrName === 'style' && STYLE_SCRIPT_RE.test(data.attrValue)) data.keepAttr = false;
		if (isRefusedLink(node, data)) data.keepAttr = false;
		if (!filterAttr || !data.keepAttr) {
			if (data.keepAttr && isOwnObjectUrlSrc(node, data, win)) data.forceKeepAttr = true;
			return;
		}
		const verdict = filterAttr(String(node.localName || '').toLowerCase(), data.attrName, String(data.attrValue ?? ''));
		if (verdict === false) data.keepAttr = false;
		else if (typeof verdict === 'string') data.attrValue = verdict;
		else if (isOwnObjectUrlSrc(node, data, win)) data.forceKeepAttr = true;
	});
	// An allowed link shows its real address on hover and opens a web page in a new tab with no opener or referrer,
	// however it is opened (content-policy.js `linkSafeAttrs`). After the attribute pass, so the values are ours: an
	// author's own `title`, `target` or `rel` on the link is replaced, and DOMPurify, which drops `target`, has
	// already run. An SVG link shows its address through a `<title>` child, which takes the place of any it had.
	dp.addHook('afterSanitizeAttributes', (node) => {
		const tag = String(node.localName || '').toLowerCase();
		if (!contentPolicy.LINK_TAGS.has(tag)) return;
		const href = node.getAttribute('href') ?? node.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href') ?? null;
		if (href == null) return;
		const html = node.namespaceURI === 'http://www.w3.org/1999/xhtml';
		if (html) for (const [name, value] of Object.entries(contentPolicy.linkSafeAttrs(href))) node.setAttribute(name, value);
		// A tooltip inside the link would show instead of the link's own: a `title` on its words, or an SVG link's
		// `<title>`. The hover shows the real address, so nothing inside the link may name another. The link's words
		// are still read out; an SVG link's `<title>` is its accessible name, and the address replaces it.
		for (const inner of node.querySelectorAll('[title]')) inner.removeAttribute('title');
		for (const t of node.querySelectorAll('title')) t.remove();
		if (!html && contentPolicy.linkHrefKind(href) !== 'slide') {
			const label = contentPolicy.linkAddressLabel(href);
			if (label) {
				const t = node.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'title');
				t.textContent = label;
				node.insertBefore(t, node.firstChild);
			}
		}
	});
	// CONFIGURE ONCE, not per call. `dp.sanitize(html, cfg)` re-runs DOMPurify's
	// `_parseConfig` on every call, which rebuilds the ALLOWED_TAGS / ALLOWED_ATTR sets from
	// its defaults (~250 tags, ~300 attributes) and folds our FORBID/ADD lists in — fixed work,
	// paid per slide, that produces the same two sets every time. `setConfig` does it once and
	// the sanitize path then skips `_parseConfig` entirely.
	//
	// MEASURED by `tools/bench-sanitize.mjs` — real Chromium (the docs preview's own host), real
	// engine output, batch-timed p50 at the 4x CPU throttle `studio-preview-perf.spec.ts` uses:
	//   prose slide (723 B)             2.01ms -> 1.21ms   (-40%)
	//   gallery slice (1.5 KB)          2.36ms -> 1.57ms   (-33%)
	//   heaviest gallery slice (2.5 KB) 3.23ms -> 2.40ms   (-26%)
	//   whole 40-slide render (62 KB)  30.76ms -> 31.14ms  (the control: at 62KB the config parse
	//                                                       is a rounding error against the parse)
	// ~0.8ms off every call, on every route — including the keystroke path, where the input html is
	// new by construction and no cache can help. Output is byte-identical, and that is a sweep
	// rather than an argument: `--verify` sanitizes every section of every committed deck both ways
	// on BOTH hosts (281 decks / 3145 strings / 13.0 MB, zero differences in Chromium AND in
	// Node+jsdom, which is the export assembler's own host).
	//
	// SAFE ON THIS INSTANCE, and the reasons are worth keeping. (1) The instance is OURS —
	// `DOMPurifyFactory(win)` mints a fresh one per call to this function, so a persistent config
	// cannot reach another consumer's sanitize. (2) DOMPurify (3.4.11 and later) captures pristine
	// ALLOWED_TAGS / ALLOWED_ATTR bindings at `setConfig()` time and restores them on every
	// sanitize, precisely so the per-call clone our `uponSanitizeAttribute` hook forces cannot
	// carry a widened allowlist into the next call. That guard is what makes this path equivalent
	// rather than merely faster, so it is pinned by test rather than trusted: both suites assert a
	// killer payload still dies on the Nth call, not just the first.
	// IF DOMPURIFY IS UPGRADED and those tests go red, restore the per-call `cfg` argument — the
	// speed is not worth a config that silently stops applying.
	dp.setConfig({ FORBID_TAGS, FORBID_ATTR, ADD_TAGS, ADD_ATTR });
	return (html) => (!html ? html : dp.sanitize(String(html)));
}
