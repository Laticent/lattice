// THE SLIDE CAMERA — one picture of a slide, taken the same way by the CLI and the Studio.
//
// Before this, each host photographed a slide its own way: the CLI took a native Chrome screenshot, the
// Studio ran html-to-image (which copies computed styles onto a clone and floors every font size by up to
// 1px). The same deck came out as different pixels: on a 52-slide deck, 52 of 52 slides differed between
// hosts, the Studio's PNG set was 52% larger, and a topic slide's bottom shelf was missing. A picture that
// differs by host is not a spine (engineering/pipeline.md § Pictures).
//
// HOW IT WORKS. The slide is laid out again, by Chromium, inside an SVG image, using the page's OWN
// stylesheets, not copied computed styles. The page's `html` and `body` rules are re-pointed at two wrapper
// divs, the slide and its ancestors are cloned with their attributes, every picture the slide uses is inlined
// as a data URI, and the SVG is drawn onto a canvas. No style is copied, so none can drift: the same
// selectors match the same elements. Measured against a native Chrome screenshot on a 52-slide deck, at most
// 0.0065% of pixels differ by more than 8 levels (html-to-image: 4.3% on average, 21% on the worst slide).
//
// ONE FUNCTION, TWO HOSTS. It runs in a page: the Studio's tab, and the CLI's headless Chrome (the same
// Chromium family, so the same pixels). The host supplies only what a page cannot do for itself:
// `toDataUri(url)`, which turns a picture's address into a `data:` URI (the Studio fetches `blob:` and
// same-origin URLs; the CLI reads confined local files through Node).
//
// FACE. `face: 'screen'` photographs the slide as the live preview shows it; `face: 'export'` adds the
// `.feybon-exporting` class first (the flat face the PDF's photo layer sits under).

import { lanczosResizeAsync } from '@laticent/lastra';
import { encodeCanvas, encodePng } from './canvas-encode.mjs';
// Default import, then destructure: css-tokens.js is CommonJS, and Vite's dev server serves it
// with a `default` export only, so a named import fails to load under `npm run dev`
// (engineering/gotchas/docs-site.md; guarded by docs/src/plugins/vite-cjs-lib-dev.test.ts).
import cssTokensCjs from './css-tokens.js';
import { cssUrlSpans } from './css-url-spans.mjs';
import { cssPictures, drawWhole, flattened, holdingRoot, knowPicture, naturalSize, oneLevel, rewriteCss } from './whole-draw.mjs';

export { cssUrlSpans };

const NS = 'http://www.w3.org/1999/xhtml';
const ROOT = '__lc-root';
const BODY = '__lc-body';

// One pass per document: the page's stylesheet text, with `html`, `body` and `:root` re-pointed at the wrappers.
const cssCache = new WeakMap();

// What the ancestors of the slide must NOT bring along. They are cloned so the slide inherits what it inherits (the deck's
// tokens, its mode, its fonts), but their own BOX is the host's chrome, not the slide: the Studio's preview wraps a slide
// in a frame with a shadow, a margin and a background, and a native screenshot of the slide never includes any of it. These
// declarations strip the box and leave everything that inherits (custom properties, color-scheme, font, container-type).
const ISOLATE = `.__lc-wrap{display:block!important;position:static!important;inset:auto!important;float:none!important;margin:0!important;padding:0!important;border:0!important;box-shadow:none!important;background:none!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;zoom:1!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;overflow:visible!important;filter:none!important;backdrop-filter:none!important;opacity:1!important;clip-path:none!important;mask:none!important;outline:0!important;border-radius:0!important;contain:none!important;content-visibility:visible!important;aspect-ratio:auto!important;gap:0!important}`;

// A relative `url(...)` has no base inside a data: SVG document, so every one is made absolute against the page first.
// A target with a scheme (`https:`, `data:`) or a fragment (`#clip`) is left as written.
const HAS_SCHEME = /^(?:[a-z][a-z0-9+.-]*:|#)/i;
/** `text` with each relative `url(…)` made absolute against `base`. Exported for its unit test. */
export function absolutizeCssUrls(text, base) {
	let out = '';
	let at = 0;
	for (const sp of cssUrlSpans(text)) {
		const ref = sp.value.trim();
		if (!ref || HAS_SCHEME.test(ref)) continue;
		let abs;
		try {
			abs = new URL(ref, base).href;
		} catch {
			continue;
		}
		out += `${text.slice(at, sp.from)}url("${abs.replace(/["\\\n]/g, (c) => (c === '\n' ? '%0A' : `\\${c}`))}")`;
		at = sp.to;
	}
	return at ? out + text.slice(at) : text;
}

// A comment or a quoted string in CSS: the selector rewrite below leaves them as written, so `content:" body "` stays text.
const CSS_OPAQUE = /\/\*[\s\S]*?\*\/|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'/g;

/** `rewrite` applied to the CSS outside its comments and strings. Exported for its unit test. */
export function outsideCssStrings(css, rewrite) {
	let out = '';
	let last = 0;
	for (const m of css.matchAll(CSS_OPAQUE)) {
		out += rewrite(css.slice(last, m.index)) + m[0];
		last = m.index + m[0].length;
	}
	return out + rewrite(css.slice(last));
}

/** Point `:root`, `html` and `body` selectors at the camera's two wrapper divs, leaving comments and strings alone. */
export function repointRootSelectors(css) {
	return outsideCssStrings(css, (part) =>
		part
			.replace(/:root\b/g, `.${ROOT}`)
			.replace(/(^|[\s,{}>+~(])html\b(?![-\w])/g, `$1.${ROOT}`)
			.replace(/(^|[\s,{}>+~(])body\b(?![-\w])/g, `$1.${BODY}`),
	);
}

/**
 * The text a slide's pseudo-elements draw (`::before`, `::after`, `::marker` content), read from the computed style so a CSS
 * escape such as `"\1F389"` comes back as the character. `textContent` never holds it, so an emoji set only through
 * `content:` lost its font slice (the emoji drew in a fallback face). The value is the computed `content` as written by the
 * browser (quotes and all): enough for a code-point scan, not for display.
 * @param {Element | null | undefined} root
 * @returns {string}
 */
export function pseudoContentText(root) {
	const view = root?.ownerDocument?.defaultView;
	if (!view) return '';
	const parts = [];
	for (const el of [root, ...root.querySelectorAll('*')]) {
		for (const pseudo of ['::before', '::after', '::marker']) {
			const content = view.getComputedStyle(el, pseudo).content;
			if (content && content !== 'none' && content !== 'normal') parts.push(content);
		}
	}
	return parts.join('\n');
}

// A <link>ed sheet's text, read once per sheet. Serializing the engine's sheet (about 5,800 rules) cost 18 ms a shot in
// Chromium, every shot, only to find the text unchanged. A linked sheet does not change after it loads: nothing in the
// engine or the Studio edits one (the constructed sheets that are rebuilt with `replaceSync` are read every time, below),
// and a new `href` is a new sheet object. The rule count is checked anyway, so an `insertRule` or `deleteRule` reads it again.
//
// THE SHEET'S OWN TEXT, NOT ITS RULES, when it can be had (`readLinkedSources`). Chrome serializes a shorthand that holds a
// `var()` and is followed by one of its own longhands as empty longhands (`border-top: 4px solid var(--c); border-top-width:
// 6px` reads back as `border-top-style: ; border-top-color: ;`), so a sheet rebuilt from its rules loses that shorthand
// (engineering/gotchas/export.md). The Studio links the engine sheet as a `blob:`, and the rules' text is only the fallback.
const linkedText = new WeakMap();
function linkedSheetText(sheet) {
	const rules = sheet.cssRules;
	const hit = linkedText.get(sheet);
	if (hit && hit.n === rules.length) return hit.text;
	const text = Array.from(rules).map((r) => r.cssText).join('\n');
	linkedText.set(sheet, { n: rules.length, text });
	return text;
}

// The source text of each `blob:` sheet the page links, read once per address before a shot. A `blob:` address always names
// the same bytes, so its text is what the browser parsed; the Studio's frames each link the one engine sheet, so the read is
// shared. Only `blob:` addresses: the camera requests no web or file address (a `file:` sheet in the CLI is inline anyway).
// The camera's own `fetch`, not the frame's: a Studio frame's CSP says `connect-src 'self'`, which never matches a `blob:`
// address, so the frame may not read even the blob it links, while the page that made the blob (where the camera runs) may.
// The source stands for the sheet only while the sheet holds as many rules as the source parses to (counted once per address
// in a constructed sheet), so an edit that changes the rule count (`insertRule`, `deleteRule`), before the first shot or
// after, reads the rules again. An edit that keeps the count (`style.setProperty`, a delete plus an insert) is not seen, as the
// rules' own cache never saw one after the first shot; nothing in the engine or the Studio edits a linked sheet. A sheet
// whose source cannot be read (a revoked address) or counted (an `@import`, which a constructed sheet drops) keeps its rules' text.
// The read is paid once per address. On a 3.2 MB engine build, fetching and counting took about 50 ms and the first
// serialize of the rules took 40 ms, so it buys correctness, not speed.
const blobSource = new Map();
async function readLinkedSources(doc) {
	const win = doc.defaultView;
	for (const sheet of Array.from(doc.styleSheets)) {
		const href = sheet.href || '';
		if (!href.startsWith('blob:') || linkedText.get(sheet)?.source) continue;
		try {
			let source = blobSource.get(href);
			if (source === undefined) {
				const r = await fetch(href);
				if (!r.ok) continue;
				const text = await r.text();
				const counted = new win.CSSStyleSheet();
				counted.replaceSync(text);
				source = { text, n: counted.cssRules.length };
				if (blobSource.size >= 4) blobSource.delete(blobSource.keys().next().value);
				blobSource.set(href, source);
			}
			if (sheet.cssRules.length === source.n) linkedText.set(sheet, { n: source.n, text: source.text, source: true });
		} catch {
			// a sheet whose source cannot be read keeps its rules' text (`linkedSheetText`)
		}
	}
}

// The page's stylesheet source, as the camera carries it: each <style> verbatim, each linked sheet's text, each constructed one's.
function pageSource(doc) {
	const parts = [];
	for (const owner of doc.querySelectorAll('style')) parts.push(owner.textContent || '');
	for (const sheet of Array.from(doc.styleSheets)) {
		if (sheet.ownerNode && sheet.ownerNode.localName === 'style') continue; // already taken verbatim above
		try {
			parts.push(linkedSheetText(sheet));
		} catch {
			// a cross-origin sheet cannot be read: the host's `fontCss` carries what matters (its faces)
		}
	}
	for (const sheet of Array.from(doc.adoptedStyleSheets || [])) parts.push(Array.from(sheet.cssRules).map((r) => r.cssText).join('\n'));
	return parts.join('\n');
}

function pageCss(doc) {
	// Keyed on the TEXT, not on how many sheets there are: Calco swaps a per-slide <style> in and out of the same slot, and a
	// count would serve slide 1's rules to every later slide. (Comparing two equal 2 MB strings is a pointer test.)
	const src = pageSource(doc);
	const hit = cssCache.get(doc);
	if (hit && hit.src === src) return hit.text;
	const text = repointRootSelectors(absolutizeCssUrls(src, doc.baseURI));
	cssCache.set(doc, { src, text });
	return text;
}

// THE SLIDE'S OWN SHEET (`sheet: 'slide'`). The page's sheet is the whole engine, about 1.5 MB and 6,300 rules, and a slide
// uses a few dozen of them: a chart slide 72 rules, 22 KB. Every byte of the sheet is carried into the slide's SVG, base64-
// encoded, and parsed again by the image decode, so a Studio map poster took 172 to 180 ms in Chromium with the whole sheet and
// 35 to 43 ms with the slide's rules (median, a 24-slide chart deck; PR #4067). On a CLI page, whose inline rules are about
// 330 KB and whose fonts dominate either way, it changes little (the bench's `--camera` tier).
//
// It is cut from the SOURCE TEXT the page path carries (`pageSource`), never from the CSSOM: Chrome's `cssText` is lossy (a
// shorthand holding a `var()` serializes as an empty longhand, `border-top-color: ;`), and a sheet rebuilt from it lost every
// layout gallery slide's paper. Kept rules are copied byte for byte, so the slide's sheet is a subset of the page's.
//
// A style rule is kept when its selector, as written, matches the slide, an element in it, or one of its ancestors, matched on
// the LIVE document, so `:has()`, sibling and structural selectors read exactly as the browser reads them. Pseudo-elements are
// removed first (`::name`, or the four legacy single-colon ones): `matches()` answers false for one, and the slide's paper,
// ribbon and counters are drawn by `::before` and `::after`. Removing one, outside strings, can only widen a match. A selector this cannot read
// is kept. A dynamic state (`:hover`, `:focus`) matches nothing in the live slide and nothing in the picture either, so dropping
// its rule changes nothing. Every at-rule is kept whole (`@font-face`, `@keyframes`, `@property`, `@layer` statements,
// `@scope`, `@import`), except the grouping ones (`@media`, `@supports`, `@container`, an `@layer` block), which are kept with
// the rules they keep; an emptied `@layer` block is kept empty, because a layer's place in the cascade is where it first
// appears. Nested rules travel with their parent.
const PSEUDO_ELEMENT = /::[a-z-]+(?:\([^()]*\))?|:(?:before|after|first-line|first-letter)\b/gi;
const GROUP_AT = new Set(['@media', '@supports', '@container', '@layer']);

/**
 * The page source as a tree of rules, by the renderer's tokenizer (`eachCssToken`: strings, comments and `url()` bodies
 * are tokens, so a brace inside one is not a brace). Each node is { from, to } in `css`, plus `selector` (comments removed)
 * for a style rule, or `at` and, for a grouping rule, `open` (just past its `{`) and `kids`.
 * @param {string} css
 */
function ruleTree(css) {
	const top = [];
	const stack = [{ kids: top, node: null, depth: 0 }];
	let depth = 0;
	let start = -1; // where the current rule began
	let at = null;
	let comments = []; // comment spans inside the current prelude
	let keep = null; // a block kept whole (a style rule, a non-grouping at-rule): { depth at its close, node }
	const reset = () => {
		start = -1;
		at = null;
		comments = [];
	};
	const selectorOf = (to) => {
		let out = '';
		let from = start;
		for (const [ca, cb] of comments) {
			out += css.slice(from, ca);
			from = cb;
		}
		return (out + css.slice(from, to)).trim();
	};
	cssTokensCjs.eachCssToken(css, (type, a, b) => {
		if (keep) {
			if (type === '{') depth++;
			else if (type === '}' && --depth === keep.depth) {
				keep.node.to = b;
				stack[stack.length - 1].kids.push(keep.node);
				keep = null;
				reset();
			}
			return;
		}
		if (type === 'comment') {
			if (start >= 0) comments.push([a, b]);
			return;
		}
		if (type === 'ws') return;
		if (type === 'at' && start < 0) {
			start = a;
			at = css.slice(a, b).toLowerCase();
			return;
		}
		if (type === ';' && at) {
			stack[stack.length - 1].kids.push({ from: start, to: b, at });
			reset();
			return;
		}
		if (type === '{') {
			if (start < 0) start = a;
			if (at && GROUP_AT.has(at)) {
				const node = { from: start, to: -1, at, open: b, kids: [] };
				stack[stack.length - 1].kids.push(node);
				depth++;
				stack.push({ kids: node.kids, node, depth });
				reset();
				return;
			}
			const selector = at ? '' : selectorOf(a);
			keep = { depth, node: at ? { from: start, to: -1, at } : { from: start, to: -1, selector, needs: classesNeeded(selector) } };
			depth++;
			return;
		}
		if (type === '}') {
			const open = stack[stack.length - 1];
			if (open.node && depth === open.depth) {
				open.node.to = b;
				stack.pop();
			}
			depth = Math.max(0, depth - 1);
			reset();
			return;
		}
		if (start < 0) start = a;
	});
	// A rule left open at the end of the text (an author's last `<style>` missing its `}`) is kept to the end, as the browser
	// keeps it.
	if (keep) {
		keep.node.to = css.length;
		stack[stack.length - 1].kids.push(keep.node);
	}
	return top;
}
// THE CLASS KEY, the check a browser runs before it matches a selector. For each part of a selector list, the class names it
// names outside any parentheses: every one must be on some element of the document for that part to match (an element in its
// chain is a real element). So a part that names a class no element carries cannot match, and `matches()` need not run: the
// engine's sheet is mostly one layout's rules (`.agenda`, `.checklist`), and matching all 6,000 cost about 35 ms a shot.
// A class inside `:is()`, `:not()` or `:has()` is not counted (it may be optional), and a part this cannot read (an escape)
// gets no key, and neither does a part with a letter outside ASCII, so the check only ever skips a part that cannot match. Null:
// no part has a key. In a quirks-mode document classes match without case, so there is no key at all (`slideCss`).
function classesNeeded(selector) {
	// An escape, or a letter outside ASCII (`.café`), is a class name this reader would cut short: no key.
	if (selector.includes('\\') || [...selector].some((ch) => ch.codePointAt(0) > 0x7f)) return null;
	const parts = [];
	let depth = 0;
	let quote = '';
	let bare = '';
	const close = () => {
		const names = [];
		for (const m of bare.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.push(m[1]);
		parts.push(names);
		bare = '';
	};
	for (const c of selector) {
		if (quote) {
			if (c === quote) quote = '';
			continue;
		}
		if (c === '"' || c === "'") quote = c;
		else if (c === '(' || c === '[') depth++;
		else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
		else if (c === ',' && depth === 0) close();
		else if (depth === 0) bare += c;
		else bare += ' ';
	}
	close();
	return parts.some((p) => p.length) ? parts : null;
}

// The tree of the last sheets seen, by source text: one per page in practice (the Studio's frames share one engine sheet).
const treeMemo = new Map();
function ruleTreeOf(css) {
	let tree = treeMemo.get(css);
	if (!tree) {
		tree = ruleTree(css);
		if (treeMemo.size >= 2) treeMemo.delete(treeMemo.keys().next().value);
		treeMemo.set(css, tree);
	}
	return tree;
}

// A rule's text as the camera carries it: urls made absolute and `html`, `body` and `:root` re-pointed at the wrappers, as
// `pageCss` does for the whole sheet. Both act within a rule, so each rule is processed once and kept on its node (by base
// address), not once a shot: the whole sheet's pass is cached per document, and doing it again on every kept text cost a
// CLI page about 25 ms a shot, all of it `@font-face` data.
function carried(css, node, from, to, key, base) {
	if (node[key]?.base !== base) node[key] = { base, text: repointRootSelectors(absolutizeCssUrls(css.slice(from, to), base)) };
	return node[key].text;
}

function keptText(css, nodes, used, base) {
	let out = '';
	for (const n of nodes) {
		if (n.selector !== undefined) {
			if (used(n.selector, n.needs)) out += `${carried(css, n, n.from, n.to, 'out', base)}\n`;
		} else if (n.kids) {
			const inner = keptText(css, n.kids, used, base);
			if (inner || n.at === '@layer') out += `${carried(css, n, n.from, n.open, 'head', base)}\n${inner}}\n`;
		} else out += `${carried(css, n, n.from, n.to, 'out', base)}\n`;
	}
	return out;
}

/**
 * The rules of the page's sheet that can reach `section` (see THE SLIDE'S OWN SHEET), re-pointed like `pageCss`. Null when the
 * slide holds an element the camera swaps for another in the picture (a <canvas> or <video> becomes an <img>), whose rules a
 * match on the live slide would miss, or when the source cannot be read as rules: the caller then takes the page's sheet.
 * Exported for the unit tests.
 * @param {Element} section
 * @returns {string | null}
 */
export function slideCss(section) {
	if (section.querySelector('canvas, video')) return null;
	const doc = section.ownerDocument;
	const ancestors = [];
	for (let e = section.parentElement; e; e = e.parentElement) ancestors.push(e);
	const reaches = (selector) => section.matches(selector) || !!section.querySelector(selector) || ancestors.some((a) => a.matches(selector));
	// Every class in the document, for the class key (`classesNeeded`).
	const keyed = doc.compatMode !== 'BackCompat';
	const present = new Set();
	if (keyed) for (const el of doc.querySelectorAll('[class]')) for (const c of el.classList) present.add(c);
	const used = (selector, needs) => {
		if (keyed && needs?.every((names) => names.some((c) => !present.has(c)))) return false;
		try {
			// Outside strings only: `[title="a::before"]` names no pseudo-element.
			return reaches(outsideCssStrings(selector, (part) => part.replace(PSEUDO_ELEMENT, '')) || '*');
		} catch {
			return true;
		}
	};
	const src = pageSource(doc);
	try {
		return keptText(src, ruleTreeOf(src), used, doc.baseURI);
	} catch {
		return null;
	}
}

const REMOTE = /^(?:file|blob|https?):/i;
// `url(...)` in CSS text or in a serialized style attribute (where a double quote is written `&quot;` and `&` as `&amp;`).
/**
 * Each `@font-face { … }` rule in `css`, exactly as `/@font-face\s*\{[^}]*\}/g` matches them, in one pass. That regex re-read the
 * text to its end from every opener with no `}` after it, so a sheet of unclosed openers cost the square of its size (recheck:
 * polynomial). Here each opener finds its closing brace once, and an opener with none ends the scan: no later one can have one.
 * @param {string} css
 * @returns {{ start: number, end: number, text: string }[]}
 */
export function fontFaceRules(css) {
	const out = [];
	const open = /@font-face\s*\{/g;
	for (let m = open.exec(css); m; m = open.exec(css)) {
		const close = css.indexOf('}', open.lastIndex);
		if (close === -1) break;
		out.push({ start: m.index, end: close + 1, text: css.slice(m.index, close + 1) });
		open.lastIndex = close + 1;
	}
	return out;
}

/** `css` with each `@font-face` rule replaced by `fn(rule)`: `css.replace(/@font-face\s*\{[^}]*\}/g, fn)` without its quadratic case. */
function replaceFontFaces(css, fn) {
	let out = '';
	let from = 0;
	for (const r of fontFaceRules(css)) {
		out += css.slice(from, r.start) + fn(r.text);
		from = r.end;
	}
	return out + css.slice(from);
}

/**
 * `value` with each `var(--name)` or `var(--name, fallback)` replaced by `fn(name)`, as
 * `value.replace(/var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)/g, (_, name) => fn(name))` does, in one pass. That regex is polynomial
 * (recheck): from every `var(--x,` with no `)` after it, `[^)]*` read to the end of the text. Here the closing `)`
 * is found once and reused by every fallback before it.
 * @param {string} value
 * @param {(name: string) => string} fn
 */
export function replaceVarRefs(value, fn) {
	const name = /\s*(--[\w-]+)\s*/y;
	let out = '';
	let from = 0;
	let close = -2; // the first `)` at or after the last fallback read (-1: none left), reused while it lies ahead
	let i = value.indexOf('var(');
	while (i !== -1) {
		name.lastIndex = i + 4;
		const m = name.exec(value);
		let end = -1;
		if (m) {
			const j = name.lastIndex;
			if (value[j] === ')') end = j + 1;
			else if (value[j] === ',') {
				if (close !== -1 && close < j) close = value.indexOf(')', j);
				if (close !== -1) end = close + 1;
			}
		}
		if (end === -1) {
			i = value.indexOf('var(', i + 1);
			continue;
		}
		out += value.slice(from, i) + fn(m[1]);
		from = end;
		i = value.indexOf('var(', end);
	}
	return out + value.slice(from);
}

/**
 * The addresses of the `@font-face` rules whose `unicode-range` none of `text` falls in. A browser would never fetch those faces for this
 * text either.
 * @param {string} css
 * @param {string} text
 * @returns {Set<string>}
 */
export function unusedRangeFaceUrls(css, text) {
	const out = new Set();
	const cps = Array.from(String(text), (c) => c.codePointAt(0));
	for (const face of fontFaceRules(css)) {
		const range = face.text.match(/unicode-range\s*:\s*([^;}]+)/i);
		if (!range) continue;
		const ranges = range[1].split(',').map((r) => {
			const [a, b] = r.trim().replace(/^u\+/i, '').split('-');
			const lo = Number.parseInt(a, 16);
			return [lo, b ? Number.parseInt(b, 16) : lo];
		});
		if (cps.some((cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi))) continue;
		for (const sp of cssUrlSpans(face.text)) if (REMOTE.test(sp.value)) out.add(sp.value);
	}
	return out;
}

/**
 * The CSS with every `@font-face` rule of the named families removed, so the browser draws those characters with the machine's own font.
 * `font-embedding: system-emoji` rides on this: the export's page carries Noto Color Emoji, and a picture export honors the tier by leaving it out.
 * @param {string} css
 * @param {string[]} families  family names, any case, with or without quotes
 * @returns {string}
 */
export function withoutFontFaces(css, families) {
	const names = new Set(families.map((f) => f.trim().replace(/^['"]|['"]$/g, '').toLowerCase()).filter(Boolean));
	if (!names.size) return css;
	return replaceFontFaces(css, (face) => {
		const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
		return family && names.has(family) ? '' : face;
	});
}

/**
 * The CSS with every `@font-face` rule dropped whose family is not in `used`. A page carries every face its theme could draw (this site's:
 * 79 rules, 1.7 MB of base64) and the camera used to put all of them in every slide's SVG; the browser parses them again for each shot.
 * A rule with no readable family is kept.
 * @param {string} css
 * @param {Set<string> | null} used  family names, lower case, no quotes; null keeps every face
 */
export function onlyUsedFontFaces(css, used) {
	if (!used) return css;
	return replaceFontFaces(css, (face) => {
		const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
		return !family || used.has(family) ? face : '';
	});
}

/**
 * The `font-family` values the sheet sets on `::before` and `::after`, with each `var(--x)` replaced by `lookup('--x')`.
 * `unresolved` is true when a value stays unreadable (a custom property the slide does not define, or a `font:` shorthand).
 * @param {string} css
 * @param {(name: string) => string} lookup
 * @returns {{ families: string[], unresolved: boolean }}
 */
export function pseudoElementFamilies(css, lookup) {
	const families = [];
	let unresolved = false;
	// Any rule whose selector names a pseudo-element: `::before`, `::marker`, `::first-line`, `::first-letter`, `::placeholder`, the
	// one-colon forms of the legacy four, and the rest. Each can carry a face the elements' own computed styles never show.
	// One pass over the braces, no backtracking: the sheet carries megabytes of base64 (every face), and a regex that looks for a
	// selector before each `{` took 44 s on a single 300 KB face.
	const PSEUDO = /::[a-z-]+|:(?:before|after|first-line|first-letter)\b/i;
	for (let i = 0; i < css.length; i++) {
		const c = css.charCodeAt(i);
		if (c === 123) {
			// `{`: the text since the last brace is a selector or an at-rule prelude.
			const selectorStart = css.lastIndexOf('}', i - 1);
			const selector = css.slice(Math.max(selectorStart, css.lastIndexOf('{', i - 1)) + 1, i);
			const close = css.indexOf('}', i);
			const nested = css.indexOf('{', i + 1);
			if (close === -1) break;
			// A block holding another block is an at-rule (@media, @supports): its inner rules are read as the scan reaches them.
			if (nested !== -1 && nested < close) continue;
			if (selector.length < 2000 && PSEUDO.test(selector)) {
				const body = css.slice(i + 1, close);
				if (/(?:^|[;\s])font\s*:/i.test(body)) unresolved = true;
				for (const m of body.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
					const value = replaceVarRefs(
						m[1]
							.replace(/!\s*important/gi, '')
							.replace(/\\\s/g, ' '),
						(name) => {
							const got = String(lookup(name) || '').trim();
							if (!got) unresolved = true;
							return got;
						},
					);
					families.push(value);
				}
			}
			// Skip the body: nothing inside a declaration block opens a rule.
			i = close;
		}
	}
	return { families, unresolved };
}

/** Every family named in a computed `font-family` stack of the slide, its descendants and their `::before`/`::after`: the faces a shot can draw with. */
function familiesDrawnBy(section, css) {
	const win = section.ownerDocument.defaultView;
	const used = new Set();
	const note = (stack) => {
		for (const f of String(stack || '').split(',')) {
			const name = f.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
			if (name) used.add(name);
		}
	};
	const seen = new Set();
	for (const el of [section, ...section.querySelectorAll('*')]) {
		const stack = win.getComputedStyle(el).fontFamily;
		if (!seen.has(stack)) {
			seen.add(stack);
			note(stack);
		}
	}
	// A `::before` or `::after` may set its own face (an icon font, a counter's numerals), and reading a pseudo-element's computed style
	// costs a style recalculation per element: the sheet says which rules set one, so those families are kept without asking.
	// A `var(--x)` is resolved on the slide. One that does not resolve, or a `font:` shorthand, keeps every face: a missing face is a
	// slide drawn in the wrong font, and a spare one costs a few milliseconds.
	const lookup = (name) => win.getComputedStyle(section).getPropertyValue(name);
	const { families, unresolved } = pseudoElementFamilies(css, lookup);
	if (unresolved) return null;
	for (const f of families) note(f);
	return used;
}

/** A face's identity for the browser: family, weight, style, unicode-range. Two rules with one key draw the same text, so one of them is dead weight. */
// Literals, not `new RegExp(prop)`, so the regex census decides each one (HARD RULE #32).
const FACE_KEY_PROPS = [/font-family\s*:\s*([^;}]+)/i, /font-weight\s*:\s*([^;}]+)/i, /font-style\s*:\s*([^;}]+)/i, /font-stretch\s*:\s*([^;}]+)/i, /unicode-range\s*:\s*([^;}]+)/i];
function faceKey(face) {
	return FACE_KEY_PROPS.map((re) => face.match(re)?.[1]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase() ?? '').join('|');
}

/**
 * The page's CSS with the faces the host supplied (`fontCss`) taken out of it, where the host's rule has the same key. The Studio's page
 * inlines its faces AND hands the camera the same ones: both rode in every slide's SVG and the browser decoded each twice.
 */
export function withoutDuplicateFaces(pageText, hostText) {
	if (!hostText) return pageText;
	const host = new Set(fontFaceRules(hostText).map((r) => faceKey(r.text)));
	return replaceFontFaces(pageText, (face) => (host.has(faceKey(face)) ? '' : face));
}

/**
 * The family names (lower case, no quotes) of the `@font-face` rules in `css`.
 * @param {string} css
 * @returns {string[]}
 */
export function fontFaceFamilies(css) {
	const out = new Set();
	for (const r of fontFaceRules(css)) {
		const family = r.text.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
		if (family) out.add(family);
	}
	return [...out];
}

/** A `:first-line` or `:first-letter` rule (either colon form): it can draw a weight or style the slide's elements never show. */
const FIRST_LINE_OR_LETTER = /:first-(?:line|letter)/i;

/**
 * The page's CSS for a host whose `fontCss` carries every face the slide draws (`hostFamilies`): a page `@font-face` rule
 * is taken out whole when the host carries its family AND every address in it is a vendored font file
 * (`isVendored`), whatever its weight or style. `withoutDuplicateFaces` drops only a page rule whose key the host
 * repeats, which is enough when the host sends the whole block (every export) and not when it sends one slide's faces
 * (the chat's `render_slide` look): every other weight of a family named anywhere in a font stack stayed in the sheet,
 * twice (the theme's `fonts/` rules and the preview's bundled ones), and the camera fetched and base64'd them all, 16
 * files and 765 KB for a title slide that draws four.
 *
 * What it keeps: a family the host does not carry (KaTeX, a family only a pseudo-element rule names); an author's own
 * `@font-face`, even under a vendored family's name, since its file is not vendored; and, when the sheet has a
 * `:first-line` or `:first-letter` rule, every face `withoutDuplicateFaces` keeps, because the host's faces come from
 * the slide's elements and those pseudo-elements, which can set their own weight, are not read (pool-capture.ts `facesOf`).
 * @param {string} pageText
 * @param {string} hostText
 * @param {(url: string) => boolean} isVendored
 */
export function withoutHostFamilies(pageText, hostText, isVendored) {
	const deduped = withoutDuplicateFaces(pageText, hostText);
	if (!hostText || FIRST_LINE_OR_LETTER.test(pageText)) return deduped;
	const families = new Set(fontFaceFamilies(hostText));
	return replaceFontFaces(deduped, (face) => {
		const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
		if (!family || !families.has(family)) return face;
		const urls = cssUrlSpans(face).map((sp) => sp.value);
		return urls.length && urls.every((u) => isVendored(u)) ? '' : face;
	});
}

/**
 * The page's own CSS as the camera puts it in the slide's sheet, before the host's `fontCss` is appended. With
 * `hostFamilies` unset (every export) it is `withoutDuplicateFaces`, exactly as before the option existed.
 * @param {string} pageText
 * @param {string} fontCss
 * @param {((url: string) => boolean) | null | undefined} hostFamilies
 */
export function pageFontSheet(pageText, fontCss, hostFamilies) {
	return typeof hostFamilies === 'function' ? withoutHostFamilies(pageText, fontCss, hostFamilies) : withoutDuplicateFaces(pageText, fontCss);
}

/**
 * A function that swaps each address in `data` for its data: URI in a piece of CSS text, in ONE pass (a slide's stylesheet is megabytes, and a pass
 * per address re-read all of it). Longest address first, so one that prefixes another is not cut short. Null when there is nothing to swap.
 * With `escaped` (the camera found an address spelled with escapes, `url(https\3a //x/a.png)`, whose literal text the pass cannot find), a
 * pass before it reads the `url(…)` spans and writes the data: URI over each one whose decoded target is still in `data`.
 * @param {Map<string, string | null>} data
 * @param {boolean} [escaped]
 * @returns {((css: string) => string) | null}
 */
export function urlSwap(data, escaped = false) {
	if (!data.size) return null;
	const to = new Map([...data].map(([u, d]) => [u, d ?? 'data:,']));
	const alternatives = [...to.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	const re = new RegExp(alternatives.join('|'), 'g');
	const literal = (css) => css.replace(re, (hit) => to.get(hit));
	if (!escaped) return literal;
	// The span pass runs FIRST: an escaped address can hold a shorter address's literal text (`url(https://x/a.png?v\3d 1)`
	// holds `https://x/a.png`), and a literal pass run first would write that one's data inside it.
	return (css) => {
		let out = '';
		let at = 0;
		for (const sp of cssUrlSpans(css)) {
			const d = to.get(sp.value);
			if (d === undefined) continue;
			out += `${css.slice(at, sp.from)}url("${d.replace(/["\\\n]/g, encodeURIComponent)}")`;
			at = sp.to;
		}
		return literal(at ? out + css.slice(at) : css);
	};
}

// A web font the stylesheet names is the page's business (its @font-face rules ship as data already); it is not a picture the slide lost.
const FONT_URL = /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i;
// Characters XML 1.0 cannot carry (a form feed pasted from Word, a lone surrogate): the SVG would not parse and the whole slide would fail.
// One native scan for the rare bad character, so a clean slide (nearly all of them) skips the loop below: the markup is megabytes of base64.
// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are exactly what this finds
const XML_ILLEGAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;
function stripXmlIllegal(text) {
	if (!XML_ILLEGAL.test(text)) return text;
	let out = '';
	let from = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		let bad = (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0xfffe || c === 0xffff;
		if (!bad && c >= 0xd800 && c <= 0xdbff) {
			const next = text.charCodeAt(i + 1);
			if (next >= 0xdc00 && next <= 0xdfff) i++; // a valid pair
			else bad = true;
		} else if (!bad && c >= 0xdc00 && c <= 0xdfff) bad = true;
		if (bad) {
			out += text.slice(from, i);
			from = i + 1;
		}
	}
	return from === 0 ? text : out + text.slice(from);
}

async function inlineAll(urls, toDataUri, onImageError) {
	const out = new Map();
	for (const url of urls) {
		try {
			out.set(url, await toDataUri(url));
		} catch (err) {
			out.set(url, null);
			if (onImageError && !FONT_URL.test(url)) onImageError(url, err);
		}
	}
	return out;
}

function wrapperOf(src, cls, doc) {
	const el = doc.createElementNS(NS, 'div');
	for (const a of Array.from(src.attributes)) {
		if (a.name === 'class' || a.name === 'id') continue;
		try {
			el.setAttribute(a.name, a.value);
		} catch {
			// an attribute name XML refuses: it carries no style
		}
	}
	el.setAttribute('class', `${cls} __lc-wrap ${src.getAttribute('class') || ''}`.trim());
	return el;
}

// ── PICTURES AT THE SIZE THEY ARE DRAWN ───────────────────────────────────────────────────────────────
// A 12-megapixel phone photo in a 1,100-pixel box is shrunk about four times when the slide is drawn, and the BROWSER does
// that shrink inside the SVG image. Chromium filters it; WebKit (Safari, every iPhone browser) does not, so the photo comes out
// with grain that was never in it, and grain is what a JPEG cannot compress: the same slide's picture was 60% larger from
// WebKit than from Chromium (engineering/decisions/2026-11-03-pictures-at-drawn-size.md). So the camera shrinks each large
// picture ITSELF, before the draw, to the pixels it will cover, with a Lanczos-3 filter (lastra's `lanczosResizeAsync`); the browser's
// own scaling and halving steps were both measured softer. The result is lossless PNG, so the shrink adds no compression of its own,
// and the slide draws the picture at 1:1 with no scaling left for the engine to do. A picture drawn at or near its own size
// is left alone.

/**
 * Shrink only when the picture has at least this many times the pixels it covers, on each side. Measured against the original resized
 * with Lanczos, the same photo content at each ratio, in the real camera: at 2x and above the camera's shrink wins on both engines
 * (WebKit at 3x: 49.2 dB and SSIM 0.9985 against the browser's 27.6 dB and 0.827); at 1.7x and 1.34x WebKit's own scaling is slightly
 * closer (41.3 against 40.7 dB, 41.8 against 38.2 dB). Below 2x the picture is left to the browser, as it always was
 * (decisions/2026-11-03-pictures-at-drawn-size.md).
 */
export const RESAMPLE_MIN_RATIO = 2;

/** Split a computed CSS list (`background-image`, `background-size`) at its top-level commas: a `data:` URL has commas of its own. */
export function splitCssList(value) {
	const out = [];
	let depth = 0;
	let quote = '';
	let from = 0;
	for (let i = 0; i < value.length; i++) {
		const c = value[i];
		if (quote) {
			if (c === '\\') i++;
			else if (c === quote) quote = '';
		} else if (c === '"' || c === "'") quote = c;
		else if (c === '(') depth++;
		else if (c === ')') depth--;
		else if (c === ',' && depth === 0) {
			out.push(value.slice(from, i).trim());
			from = i + 1;
		}
	}
	out.push(value.slice(from).trim());
	return out;
}

/** The address inside one `url(...)` layer (the browser's computed value), or null for a gradient or `none`. Exported for its unit test. */
export function layerUrl(layer) {
	const spans = cssUrlSpans(layer);
	return spans.length === 1 && spans[0].from === 0 && spans[0].to === layer.length ? spans[0].value : null;
}

/**
 * How many CSS pixels of box one natural pixel of a picture covers, for one background layer, or null when the size is not
 * one the camera can read (it then leaves the picture alone).
 * @param {string} size  one computed `background-size` layer: `cover`, `contain`, `auto`, or one or two lengths
 * @param {number} bw @param {number} bh  the box, in CSS pixels
 * @param {number} nw @param {number} nh  the picture's natural size
 */
export function backgroundScale(size, bw, bh, nw, nh) {
	if (!(nw > 0 && nh > 0)) return null;
	if (size === 'cover') return Math.max(bw / nw, bh / nh);
	if (size === 'contain') return Math.min(bw / nw, bh / nh);
	const parts = size.split(/\s+/);
	const len = (p, box) => (p === 'auto' ? null : p.endsWith('%') ? (parseFloat(p) / 100) * box : p.endsWith('px') ? parseFloat(p) : Number.NaN);
	const dw = len(parts[0], bw);
	const dh = len(parts[1] ?? 'auto', bh);
	if (Number.isNaN(dw) || Number.isNaN(dh)) return null;
	if (dw == null && dh == null) return 1;
	return Math.max(dw == null ? 0 : dw / nw, dh == null ? 0 : dh / nh);
}

/** The same for an `<img>`, by its `object-fit`. */
export function objectFitScale(fit, bw, bh, nw, nh) {
	if (!(nw > 0 && nh > 0)) return null;
	if (fit === 'none') return 1;
	if (fit === 'contain') return Math.min(bw / nw, bh / nh);
	if (fit === 'scale-down') return Math.min(1, bw / nw, bh / nh);
	// `fill` stretches each axis on its own; the larger of the two is the one the picture must keep.
	return Math.max(bw / nw, bh / nh);
}

/** The size, in CSS px, of an element's (or pseudo-element's) own box, before any transform. `rect` where the browser gives it no width of its own. */
function boxFor(cs, which, rect) {
	const n = (p) => Number.parseFloat(cs[p]) || 0;
	const side = (len, a, b) => {
		const pad = n(`padding${a}`) + n(`padding${b}`);
		const edge = n(`border${a}Width`) + n(`border${b}Width`);
		const content = Number.parseFloat(cs[len]) - (cs.boxSizing === 'border-box' ? pad + edge : 0);
		return content + (which === 'content-box' ? 0 : pad) + (which === 'border-box' ? edge : 0);
	};
	const box = { w: side('width', 'Left', 'Right'), h: side('height', 'Top', 'Bottom') };
	return box.w > 0 && box.h > 0 ? box : rect;
}

/** A length of a computed style in CSS px: `40px`, `50%` of `whole`, or a `calc()` of the two. Null for `auto`, NaN for one that is none of these. */
function lengthIn(text, whole) {
	if (text === 'auto') return null;
	const terms = text.startsWith('calc(') ? text.slice(5, -1).replace(/ - /g, ' + -').split(' + ') : [text];
	return terms.reduce((sum, t) => {
		const m = t.trim().match(/^(-?[\d.]+(?:e[+-]?\d+)?)(px|%)$/i);
		return m ? sum + (m[2] === '%' ? (Number(m[1]) / 100) * whole : Number(m[1])) : Number.NaN;
	}, 0);
}

/** The two lengths of a computed size or position, each a length, a percentage or a `calc()`; the second is empty where there is one. */
function twoOf(text) {
	const at = text.startsWith('calc(') ? text.indexOf(')') + 1 : text.search(/\s|$/);
	return [text.slice(0, at), text.slice(at).trim()];
}

/** `object-fit` in the words of `background-size`: one rule sizes both. */
const FIT_SIZE = { fill: '100% 100%', none: 'auto' };

/** The largest size of this shape inside the box, or the smallest that covers it; the box itself for a drawing with no shape. */
function fitted(cover, box, ratio) {
	if (!ratio) return box;
	const across = box.h * ratio; // as wide as this when it is as tall as the box
	return across > box.w === cover ? { w: across, h: box.h } : { w: box.w, h: box.w / ratio };
}

/** A drawing at its own size where that fits, else inside the box. Chromium does not shrink one that states a single side; Firefox and WebKit do. */
function scaledDown(box, natural) {
	const whole = drawnSize('auto', box, natural);
	if (whole.w <= box.w && whole.h <= box.h) return whole;
	return !natural.w === !natural.h ? fitted(false, box, natural.ratio) : null;
}

/** A side nobody states follows the drawing's shape; one with no shape keeps the side it has, or fills the box. */
const sideFrom = (other, ratio, own, box) => (ratio ? other * ratio : (own ?? box));

/**
 * The size, in CSS px, a drawing is drawn at: CSS's one rule for sizing a picture (css-images-3 §5), for a background, a mask, an `<img>` and an SVG
 * `<image>` alike. Null when the camera cannot tell.
 * @param {string} size  one computed `background-size` layer, or `scale-down`
 * @param {{ w: number, h: number }} box  the box it is a share of
 * @param {{ w: number|null, h: number|null, ratio: number|null }} natural  what the drawing says of itself (whole-draw.mjs › `naturalSize`)
 */
export function drawnSize(size, box, natural) {
	if (size === 'contain' || size === 'cover') return fitted(size === 'cover', box, natural.ratio);
	if (size === 'scale-down') return scaledDown(box, natural);
	const [across, down] = twoOf(size);
	let w = lengthIn(across, box.w);
	let h = lengthIn(down || 'auto', box.h);
	if (Number.isNaN(w) || Number.isNaN(h)) return null;
	if (w == null && h == null) ({ w, h } = natural);
	if (w == null && h == null) return fitted(false, box, natural.ratio);
	return { w: w ?? sideFrom(h, natural.ratio, natural.w, box.w), h: h ?? sideFrom(w, natural.ratio && 1 / natural.ratio, natural.h, box.h) };
}

/** An element's border box, from the corner of its `origin` box: all that a background or a mask of it can show. */
function edgesOf(cs, origin, border) {
	const out = (side) => ['border-box', 'padding-box', 'content-box'].indexOf(origin) && Number.parseFloat(cs[`border${side}Width`]) + (origin === 'content-box' ? Number.parseFloat(cs[`padding${side}`]) : 0);
	return { x: -out('Left'), y: -out('Top'), ...border };
}

/** The one address of a layer and how dense it says that picture is: `url(…)`, or an `image-set()` with one picture in it. Null for any other layer. */
export function layerPicture(layer) {
	const spans = cssUrlSpans(layer);
	if (spans.length !== 1) return null;
	const [{ from, to, value }] = spans;
	if (from === 0 && to === layer.length) return { url: value, density: 1 };
	if (!/^(?:-webkit-)?image-set\($/i.test(layer.slice(0, from).trim())) return null;
	// What may follow the address: its density, its type, and the end.
	const rest = layer.slice(to).trim().slice(0, -1).split(' ').filter((word) => word && !word.startsWith('type('));
	const density = rest.length ? Number.parseFloat(rest[0]) : 1;
	return rest.length < 2 && /^[\d.]+(?:dppx|x)?$/i.test(rest[0] ?? '1') && density > 0 ? { url: value, density } : null;
}

/** The computed layers of a background or a mask, one entry of each list per layer; null where there is no picture. */
function layersOf(cs, prop) {
	const read = (name) => cs[`${prop}${name}`] || cs[`webkitMask${name}`] || '';
	const layers = splitCssList(read('Image') || 'none');
	if (layers.every((l) => l === 'none')) return null;
	const each = (value) => {
		const all = splitCssList(value);
		return layers.map((_l, i) => all[i % all.length]);
	};
	return {
		list: { prop, layers, sizes: each(read('Size') || 'auto'), positions: each(read('Position') || '0% 0%') },
		repeats: each(read('Repeat') || 'repeat'),
		origins: each(read('Origin') || 'border-box'),
		attach: each((prop === 'background' && cs.backgroundAttachment) || 'scroll'),
	};
}

/** The pictures of one CSS property, a background or a mask, as uses (`drawnPictureUses`). The uses of one property share its `list` of layers. */
function layerUses(cs, prop, rect, zoom) {
	const mask = prop === 'mask';
	const found = layersOf(cs, prop);
	if (!found) return [];
	const { list, repeats, origins, attach } = found;
	const { layers } = list;
	return layers.flatMap((layer, i) => {
		const picture = layerPicture(layer);
		const round = /\bround\b/.test(repeats[i]);
		// `fixed` sizes the picture against the viewport, not this box; `round` may stretch a tile up to 1.5x. Neither is the box's size.
		if (!picture || attach[i] === 'fixed' || (round && !mask)) return [];
		const size = list.sizes[i];
		return [
			{
				...picture,
				attr: mask ? 'mask' : 'style',
				photo: !mask && !!layerUrl(layer),
				layer: i,
				list,
				scaleOf: (nw, nh) => backgroundScale(size, rect.w, rect.h, nw, nh),
				sizeOf: (natural) => (round ? null : drawnSize(size, boxFor(cs, origins[i], rect), natural)),
				grow: rect.w / boxFor(cs, 'border-box', rect).w,
				zoom,
				position: list.positions[i],
				box: boxFor(cs, origins[i], rect),
				edges: edgesOf(cs, origins[i], boxFor(cs, 'border-box', rect)),
			},
		];
	});
}

/** The picture of an `<img>` or an SVG `<image>`, as uses. */
function elementUses(el, cs, rect) {
	if (el.localName === 'image') {
		const url = el.href?.baseVal && new URL(el.href.baseVal, el.ownerDocument.baseURI).href;
		const par = el.getAttribute('preserveAspectRatio') || '';
		const fit = /none|slice/.test(par) ? 'cover' : 'contain';
		const { width: w, height: h } = el.getBBox();
		// Three browsers, three rules for any other value of it: such a drawing stays one, as in `agreed`.
		const meets = ['', 'xMidYMid', 'xMidYMid meet'].includes(par.trim());
		return url ? [{ attr: 'image', url, scaleOf: (nw, nh) => objectFitScale(fit, rect.w, rect.h, nw, nh), sizeOf: (natural) => (meets && natural.even ? { w, h } : null), box: { w, h }, grow: rect.w / w }] : [];
	}
	const url = el.currentSrc || el.src;
	const fit = cs.objectFit;
	const box = boxFor(cs, 'content-box', rect);
	const sizeOf = (natural) => drawnSize(FIT_SIZE[fit] || fit, box, natural);
	return url ? [{ attr: 'src', photo: true, url, scaleOf: (nw, nh) => objectFitScale(fit, rect.w, rect.h, nw, nh), sizeOf, box, position: cs.objectPosition, zoom: el.currentCSSZoom, grow: rect.w / boxFor(cs, 'border-box', rect).w }] : [];
}

/**
 * Every picture the LIVE slide draws that the camera can measure: the element's index in `[section, ...section.querySelectorAll('*')]`,
 * how it carries the picture (`src` of an `<img>`, its inline `style` for a background, a `mask`, an SVG `image`), its address,
 * and `scaleOf`, a function of the picture's natural size giving CSS px of box per picture pixel. For a drawing: `sizeOf`, the size it is drawn at, by its
 * natural one; `box`, the box of an element that shows it, and `position`, where in there; `zoom`, the CSS zoom on it; and `grow`, how much a transform enlarges it.
 * `photo`: a large picture there may be shrunk to the size it is drawn. A use the camera cannot size
 * reliably is left out, and an element left out keeps its picture as it is.
 */
function drawnPictureUses(section, w) {
	const win = section.ownerDocument.defaultView;
	const sr = section.getBoundingClientRect();
	const unit = sr.width > 0 ? w / sr.width : 1;
	return [section, ...section.querySelectorAll('*')].flatMap((el, index) => {
		const r = el.getBoundingClientRect();
		if (!(r.width > 0 && r.height > 0)) return [];
		const rect = { w: r.width * unit, h: r.height * unit };
		const cs = win.getComputedStyle(el);
		// Pixel art and QR codes are drawn nearest-neighbor on purpose: a smoothing shrink would blur them.
		if (cs.imageRendering === 'pixelated' || cs.imageRendering === 'crisp-edges') return [];
		const uses = el.localName === 'img' || el.localName === 'image' ? elementUses(el, cs, rect) : [...layerUses(cs, 'mask', rect, el.currentCSSZoom), ...layerUses(cs, 'background', rect, el.currentCSSZoom)];
		return uses.map((use) => ({ index, ...use }));
	});
}

/** The same for what the slide's `::before` and `::after` draw. Asked only when a style sheet names a drawing that holds a picture: it reads two more styles each. */
function pseudoPictureUses(section) {
	const win = section.ownerDocument.defaultView;
	return [section, ...section.querySelectorAll('*')].flatMap((el, index) =>
		['::before', '::after'].flatMap((pseudo) => {
			const cs = win.getComputedStyle(el, pseudo);
			const rect = { w: Number.parseFloat(cs.width), h: Number.parseFloat(cs.height) };
			if (cs.content === 'none' || !(rect.w > 0 && rect.h > 0)) return [];
			return [...layerUses(cs, 'mask', rect, el.currentCSSZoom), ...layerUses(cs, 'background', rect, el.currentCSSZoom)].map((use) => ({ index, pseudo, ...use }));
		}),
	);
}

/** Rows the camera reads off the source picture at a time: a strip, never a full copy of a 12-megapixel photo. */
const RESAMPLE_STRIP = 64;
// How long the shrink works before the page gets a turn: this long, or one strip where a strip takes longer. With a turn after
// every strip, an export of 16 photos took 2.5 s longer in WebKit than with none; with this and the resize's faster loop, no longer.
const RESAMPLE_HOLD_MS = 50;

/**
 * A picture shrunk to `tw` x `th` with a Lanczos-3 filter (lastra's `lanczosResizeAsync`), on a canvas. The source is read in strips off
 * a scratch canvas the strip's height, so the whole photo's pixels are never held at once, and the page gets a turn after about 50 ms of it.
 * The picture and both canvases belong to this page, never to the slide's iframe. That iframe may go away between two strips. And
 * every iframe's pixel arrays are a type of their own: once the filter had met five of them (the slide map's posters), V8 ran it four
 * times slower for the rest of the session. Halving steps and the browser's own scaling were both measured softer: they kept 35 to 47% of the detail Lanczos keeps
 * (decisions/2026-11-03-pictures-at-drawn-size.md).
 */
export async function resamplePicture(img, nw, nh, tw, th) {
	const scratch = document.createElement('canvas');
	scratch.width = nw;
	scratch.height = Math.min(RESAMPLE_STRIP, nh);
	const sg = scratch.getContext('2d', { willReadFrequently: true });
	// Each strip is a 1:1 copy: no smoothing, so no engine can blend across a strip's seam.
	sg.imageSmoothingEnabled = false;
	const readRows = (y, n) => {
		sg.clearRect(0, 0, nw, scratch.height);
		sg.drawImage(img, 0, y, nw, n, 0, 0, nw, n);
		return sg.getImageData(0, 0, nw, n).data;
	};
	const pixels = await lanczosResizeAsync(readRows, nw, nh, tw, th, { strip: scratch.height, holdMs: RESAMPLE_HOLD_MS });
	scratch.width = 0;
	scratch.height = 0;
	const out = document.createElement('canvas');
	out.width = tw;
	out.height = th;
	out.getContext('2d').putImageData(new ImageData(pixels, tw, th), 0, 0);
	return out;
}

/**
 * The picture at `url`, decoded and ready to draw. One that loads but will not decode ahead of time still resolves (the draw decodes
 * it); one that does not load rejects.
 */
export function decodePicture(url) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => img.decode().then(() => resolve(img), () => resolve(img));
		img.onerror = reject;
		img.src = url;
	});
}

// The same photo on several slides is shrunk once per export, not once per slide: the last few results, by their picture and size.
// Each is a promise, so a second capture that wants a picture still being shrunk waits for that one.
const SHRUNK_MEMO = new Map();
const SHRUNK_MEMO_MAX = 6;

export function shrunkPicture(key, img, nw, nh, tw, th) {
	let shrunk = SHRUNK_MEMO.get(key);
	if (!shrunk) {
		shrunk = resamplePicture(img, nw, nh, tw, th).then((canvas) => {
			const url = canvas.toDataURL('image/png');
			// The draw checks one inked pixel of every bitmap (whole-draw.mjs). The middle one is read here, so this picture is not decoded again for it.
			const at = [tw >> 1, th >> 1];
			if (canvas.getContext('2d').getImageData(at[0], at[1], 1, 1).data[3] >= 128) knowPicture(url, { w: tw, h: th, at });
			canvas.width = 0;
			canvas.height = 0;
			return url;
		});
		const mine = shrunk;
		mine.catch(() => {
			if (SHRUNK_MEMO.get(key) === mine) SHRUNK_MEMO.delete(key);
		});
		SHRUNK_MEMO.set(key, shrunk);
		while (SHRUNK_MEMO.size > SHRUNK_MEMO_MAX) SHRUNK_MEMO.delete(SHRUNK_MEMO.keys().next().value);
	}
	return shrunk;
}

/**
 * For every picture the slide shows much smaller than its own size, a PNG `data:` URL of it at the pixels it covers, and which
 * elements to give it to. Uses are grouped by the picture's BYTES, not its address: two addresses for one photo (`a.jpg` and
 * `a.jpg?v=2`) are one picture, and the largest use decides its size, so no use is drawn from fewer pixels than it needs.
 * @param {ReturnType<typeof drawnPictureUses>} drawn  the slide's pictures
 * @param {number} scale  device pixels per CSS pixel
 * @param {(url: string) => string|null|undefined} dataOf  the picture's bytes as a `data:` URL (the host's read), by its address
 * @returns {Promise<Array<{ from: string, to: string, uses: Array<{ index: number, attr: 'src'|'style' }> }>>}
 */
async function picturesAtDrawnSize(drawn, scale, dataOf) {
	const byData = new Map();
	for (const use of drawn) {
		// A photo used as a mask, inside an SVG, or in an `image-set()` is left whole, as it always was.
		if (!use.photo) continue;
		const data = use.url.startsWith('data:') ? use.url : dataOf(use.url);
		// A vector picture has no pixels to shrink; a picture the host could not read is the caller's to hide.
		if (!data || /^data:image\/svg/i.test(data)) continue;
		if (!byData.has(data)) byData.set(data, []);
		byData.get(data).push(use);
	}
	const out = [];
	for (const [data, uses] of byData) {
		let img = null;
		try {
			img = await decodePicture(data);
			const nw = img.naturalWidth;
			const nh = img.naturalHeight;
			const k = Math.max(...uses.map((u) => u.scaleOf(nw, nh) ?? Number.POSITIVE_INFINITY));
			if (!Number.isFinite(k) || k <= 0) continue;
			const tw = Math.ceil(nw * k * scale);
			const th = Math.ceil(nh * k * scale);
			if (nw < tw * RESAMPLE_MIN_RATIO || nh < th * RESAMPLE_MIN_RATIO) continue;
			out.push({
				from: data,
				density: tw / nw,
				to: await shrunkPicture(`${tw}x${th}:${data}`, img, nw, nh, tw, th),
				uses: uses.map(({ index, attr }) => ({ index, attr })),
			});
		} catch {
			// A picture that will not decode here is drawn as it is: never worse than before.
		} finally {
			img?.removeAttribute('src'); // a photo's decode is tens of MB: given back before the slide is drawn
		}
	}
	return out;
}

// ── SCALED SHADOWS ────────────────────────────────────────────────────────────────────────────────────
// The camera draws a slide's SVG on a canvas scaled by `ctx.scale(2, 2)` for a 2x shot. WebKit (Safari, every iPhone browser)
// then draws a box-shadow with a NEGATIVE spread wrong: on a small box the shadow is gone, on a large one only its right part
// draws. The image card's lift (`0.6cqi 0.8cqi 0 -0.1cqi`) started about halfway along the card, and the device bezel's
// blurred one (`0 1em 1.6em -1.1em`) became a hard gray block. A shadow with no spread draws whole, and so does the same SVG at
// 1x. Scaling by the destination size, by the <img>'s size, by an SVG `viewBox` or by a CSS transform fails the same way. CSS
// `zoom` draws it whole but lays the slide out again at the larger size, which moved Chromium's text by about a pixel (2% of
// pixels off against its own screenshot, from 0.02%). What works without touching layout is asking the engine for the picture
// AT the canvas's size: `createImageBitmap(img, { resizeWidth, resizeHeight })` rasterizes the SVG there, and its text is
// pixel-identical to the scaled draw. Chromium cannot take that path (an ImageBitmap of a foreignObject SVG taints the canvas),
// and it has no defect. So the engine is DETECTED, never sniffed: a 120 x 60 SVG with one negative-spread shadow is drawn once
// at 2x, and only an engine that loses the shadow, and gets it back from the bitmap path, takes that path. Chromium and Firefox
// pictures are unchanged (engineering/gotchas/export.md, docs/e2e/camera-webkit-shadow.spec.ts).
let scaledShadowProbe = null;

/** One probe draw at 2x: an 80 x 40 box with a `6px 8px 0 -1px` shadow, read where the shadow's bottom band should be. */
async function probeShadowAt2x(viaBitmap) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="${NS}" style="padding:2px"><div style="width:80px;height:40px;background:#fff;box-shadow:6px 8px 0 -1px #000"></div></div></foreignObject></svg>`;
	const img = new Image();
	img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	await img.decode();
	const c = document.createElement('canvas');
	c.width = 240;
	c.height = 120;
	const g = c.getContext('2d');
	if (viaBitmap) {
		const bm = await createImageBitmap(img, { resizeWidth: 240, resizeHeight: 120, resizeQuality: 'high' });
		g.drawImage(bm, 0, 0);
		bm.close();
	} else {
		g.scale(2, 2);
		g.drawImage(img, 0, 0, 120, 60);
	}
	// The box covers y 2 to 42; the shadow, 8px down and 1px in, reaches y 49. CSS (40, 46) is shadow and not box. A smaller
	// probe (a 20 x 10 box) loses its shadow in WebKit on BOTH paths, so it cannot tell them apart.
	return g.getImageData(80, 92, 1, 1).data[3] > 128;
}

/**
 * Does this engine drop a negative-spread box-shadow when a foreignObject SVG is drawn scaled, AND draw it whole through
 * `createImageBitmap` at the target size? Asked once per page. Any failure answers "no": the scaled draw, as before.
 * @returns {Promise<boolean>}
 */
export function scaledDrawDropsShadow() {
	scaledShadowProbe ??= (async () => {
		try {
			if (typeof createImageBitmap !== 'function') return false;
			if (await probeShadowAt2x(false)) return false;
			return await probeShadowAt2x(true);
		} catch {
			return false;
		}
	})();
	return scaledShadowProbe;
}

/**
 * Who a use belongs to in the picture, and a way to give it a declaration of its own: an element's copy, by its inline style; a pseudo-element, by a rule in a
 * `<style>` made for it (`rules` collects those).
 */
function ownerOf(use, copies, rules) {
	const copy = copies[use.index];
	if (!use.pseudo) return { el: copy, put: (props, value) => props.forEach((p) => void copy.style.setProperty(p, value, 'important')) };
	const el = copy.ownerDocument.createElementNS(NS, 'style');
	copy.setAttribute('data-lc-drawn', use.index);
	rules.push(el);
	return { el, put: (props, value) => void (el.textContent += props.map((p) => `[data-lc-drawn="${use.index}"]${use.pseudo}{${p}:${value} !important}\n`).join('')) };
}

/** Where in its box a picture of this size is: `background-position` or `object-position`, a share of the room left over. */
function offsetOf({ position, box }, size) {
	if (!position) return { x: 0, y: 0 };
	const [across, down] = twoOf(position);
	return { x: lengthIn(across, box.w - size.w), y: lengthIn(down, box.h - size.h) };
}

/** `image-set(… 2x)`: Chromium takes no notice of it for a drawing, and WebKit takes it for one that states no size too. */
function sameAtDensity({ density = 1, sizeOf }, natural, size) {
	if (density === 1) return true;
	const at = (d) => sizeOf({ ...natural, w: (natural.w ?? size.w) / d, h: (natural.h ?? size.h) / d });
	return at(1).w === at(density).w && at(1).h === at(density).h;
}

/** A position the camera cannot read, or one on a drawing with no shape: that fills its box, and Chromium then takes no notice of `object-position`. */
function samePlace(use, natural, size) {
	const { x, y } = offsetOf(use, size);
	return !!use.list || !(Number.isNaN(x + y) || (!natural.ratio && (x || y)));
}

/** A drawing with no `viewBox` and a side it does not state has nothing to scale by. */
function sameScale({ zoom = 1 }, { boxed, w, h }, size) {
	return boxed || !!(w && h) || ((w || size.w) === size.w && (h || size.h) === size.h && zoom === 1);
}

/**
 * Do browsers draw this drawing at this size in the same way? Where they do not, it stays a drawing and the browser draws it, as it always has: nothing here
 * asks which browser this is. test: docs/e2e/drawn-size-table.spec.ts
 */
const agreed = (use, natural, size) => [sameAtDensity, samePlace, sameScale].every((same) => same(use, natural, size));

/** A layer as it is written into the picture: every address in it swapped for its bytes. */
function layerText(layer, dataOf) {
	let out = '';
	let at = 0;
	for (const { from, to, value } of cssUrlSpans(layer)) {
		const data = dataOf(value);
		// Quotes and line breaks in a drawing written out by hand would end the string.
		out += `${layer.slice(at, from)}url("${(data || value).replace(/["\\\n]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}")`;
		at = to;
	}
	return out + layer.slice(at);
}

/**
 * Make every drawing on the slide that holds a picture of its own a bitmap (whole-draw.mjs), at the size THIS use of it is drawn.
 *
 * A background or a mask is not re-derived from the author's CSS. The browser's computed value has every variable, shorthand and cascade already worked
 * out, so the bitmap takes the one layer's place in it, with its size written out in px, on the element itself. No other rule is touched. A layer the camera
 * cannot size (`fixed`, `round`, a `min()`, an `image-set()` of several pictures) keeps its drawing, and so does a drawing the camera does not measure (a
 * `border-image`, a list marker, `content`, one inside a `<pattern>`): it is drawn as it always was, and Firefox can still miss it in a page's first export.
 * @param {(url: string, err: unknown) => void} report  a drawing that could not be made a bitmap: it stays as it is
 * @returns {Promise<{ planOf: (el: Element, url: string) => object, rules: Element[] }>}  `planOf`: how large an `<img>` or `<image>` draws one, for
 *   `oneLevel`; `rules`: style elements to put in the picture, after its sheet
 */
async function placeDrawings({ section, scale, data, drawn, copies, inSheet, madeFrom, report }) {
	const live = [section, ...section.querySelectorAll('*')];
	const dataOf = (u) => (u.startsWith('data:') ? u : data.get(u));
	const sizes = new Map();
	const plans = new Map();
	const rules = [];
	const changed = new Map();
	const naturalOf = async (url) => {
		if (!sizes.has(url)) {
			const root = holdingRoot(url);
			sizes.set(url, root ? await naturalSize(url, root).catch(() => null) : null);
		}
		return sizes.get(url);
	};
	const flat = async (url, plan) => {
		const made = await flattened(url, plan);
		madeFrom.set(made.url, url);
		return made;
	};
	/** The bitmap is cut to the element's own box, so no fit, position or density is left for a browser to apply to it. */
	const placeElement = (use, size) => {
		const { el, put } = ownerOf(use, copies, rules);
		const { box } = use;
		const { x, y } = offsetOf(use, size);
		const fill = () => {
			if (use.attr === 'image') {
				for (const [name, value] of [['width', box.w], ['height', box.h], ['preserveAspectRatio', 'none']]) el.setAttribute(name, value);
				return;
			}
			const cs = live[use.index].ownerDocument.defaultView.getComputedStyle(live[use.index]);
			for (const side of ['width', 'height']) put([side], cs[side]);
			put(['object-fit'], 'fill');
			put(['object-position'], '0 0');
		};
		plans.set(el, { density: scale * Math.max(1, use.grow), size, frame: { x: -x, y: -y, ...box }, bare: use.attr === 'image', placed: fill });
	};
	const placeLayer = async (use, url, size) => {
		const { x, y } = offsetOf(use, size);
		const { edges } = use;
		// A tile that covers all the layer can show is cut to that: a drawing at 25 times its box is no more pixels than the box.
		const covers = x <= edges.x && y <= edges.y && x + size.w >= edges.x + edges.w && y + size.h >= edges.y + edges.h;
		const frame = covers ? { x: edges.x - x, y: edges.y - y, w: edges.w, h: edges.h } : undefined;
		const made = await flat(url, { density: scale * Math.max(1, use.grow), size, frame });
		const own = use.list;
		if (!changed.has(own)) changed.set(own, { use, layers: own.layers.map((l) => layerText(l, dataOf)), sizes: [...own.sizes], positions: [...own.positions] });
		const list = changed.get(own);
		list.layers[use.layer] = `url("${made.url}")`;
		list.sizes[use.layer] = covers ? `${edges.w}px ${edges.h}px` : `${size.w}px ${size.h}px`;
		if (covers) list.positions[use.layer] = `${edges.x}px ${edges.y}px`;
	};
	const place = async (use) => {
		const url = dataOf(use.url)?.trim();
		const natural = url && (await naturalOf(url));
		if (!natural) return;
		try {
			const size = use.sizeOf(natural);
			if (!size || !(size.w > 0 && size.h > 0) || !agreed(use, natural, size)) return;
			if (use.list) await placeLayer(use, url, size);
			else placeElement(use, size);
		} catch (err) {
			report(url, err);
		}
	};
	for (const use of drawn) await place(use);
	if (inSheet.some((p) => p.picture && holdingRoot(p.url))) for (const use of pseudoPictureUses(section)) await place(use);
	for (const [{ prop }, { use, layers, sizes: sized, positions }] of changed) {
		const { put } = ownerOf(use, copies, rules);
		const names = (what) => (prop === 'mask' ? [`-webkit-mask-${what}`, `mask-${what}`] : [`background-${what}`]);
		put(names('image'), layers.join(', '));
		put(names('size'), sized.join(', '));
		put(names('position'), positions.join(', '));
	}
	return { planOf: (el) => plans.get(el), rules };
}

/**
 * Give the copies on a slide their shrunk pictures (`picturesAtDrawnSize`). A shot smaller than the slide has copies with fewer pixels than the picture's
 * own size in CSS px, so there a picture says how dense its copy is; without that, a thumbnail drew one that sets its own size too small. At 1x
 * and up a copy never has fewer pixels than its place.
 */
function giveShrunkPictures(shrunk, copies, scale) {
	for (const { from, to, density, uses } of shrunk) {
		for (const { index, attr } of uses) {
			const el = copies[index];
			const v = el?.getAttribute(attr);
			if (!v) continue;
			if (scale >= 1) el.setAttribute(attr, swapData(v, from, to));
			else if (attr === 'src') {
				el.setAttribute('srcset', `${swapData(v, from, to)} ${density}x`);
				el.removeAttribute('src');
			} else el.setAttribute(attr, rewriteCss(v, (url) => (url === from ? { url: to, density } : null)));
		}
	}
}

/** Tell the host about a picture the draw could not show, by every address on the slide whose bytes it is, as the slide names it. `madeFrom`: which picture a copy is of. */
function undrawnReporter(data, madeFrom, onImageError) {
	return (made, err) => {
		let url = made;
		while (madeFrom.has(url)) url = madeFrom.get(url);
		const names = [...data].filter(([, d]) => d?.trim() === url).map(([u]) => u);
		for (const name of names.length ? names : [url]) onImageError?.(name, Object.assign(new Error(err?.message || String(err)), { undrawn: true }));
	};
}

/** Replace every occurrence of `from` in `text` with `to`. */
function swapData(text, from, to) {
	return text?.includes(from) ? text.split(from).join(to) : text;
}

/** The properties that make a link look like one, which a link's copy in the picture would otherwise lose. */
const LINK_LOOK = ['color', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style', 'text-decoration-thickness', 'text-underline-offset'];

/**
 * Keep each link's look in the picture. The slide is drawn as an SVG image, and inside an image an `<a>` is no link:
 * `:link` and `:any-link` match nothing there, so the browser's link color and a deck's own link rule
 * (`a:any-link { color: … }`) both fell back to the body text, and a picture-only export showed its links as plain words.
 * The live link's computed look is written onto its copy as inline style. `live[i]` and `copies[i]` are the same element.
 * @param {Element[]} live
 * @param {Element[]} copies
 */
export function keepLinkLook(live, copies) {
	for (let i = 0; i < live.length; i++) {
		const el = live[i];
		if (el.localName !== 'a' || !copies[i]) continue;
		let isLink = false;
		try {
			isLink = el.matches(':any-link');
		} catch {
			isLink = el.hasAttribute('href');
		}
		if (!isLink) continue;
		const cs = el.ownerDocument.defaultView.getComputedStyle(el);
		for (const p of LINK_LOOK) copies[i].style.setProperty(p, cs.getPropertyValue(p));
	}
}

/**
 * Photograph one slide onto a canvas.
 * @param {Element} section  the slide, laid out in a document
 * @param {object} [opts]
 * @param {number} [opts.scale]  device pixels per CSS pixel (default 1)
 * @param {'screen'|'export'} [opts.face]  default 'screen'
 * @param {string} [opts.fontCss]  `@font-face` rules the page cannot expose (fonts loaded through the FontFace API, or a cross-origin sheet)
 * @param {(url: string) => Promise<string>} [opts.toDataUri]  a picture's address to a `data:` URI; without it, only `data:` pictures draw
 * @param {boolean} [opts.opaque]  paint the page's own background behind the slide (a native screenshot does, so a rounded corner shows it); default transparent, like `omitBackground`
 * @param {(url: string, err?: unknown) => void} [opts.onImageError]  called once per picture that could not be read, with the reader's
 *   error when there was a reader; its `<img>` is hidden
 * @param {(url: string) => boolean} [opts.hostFamilies]  `fontCss` carries every face the slide draws, and this answers whether a font
 *   address is a vendored file: the page's vendored rules for the host's families are left out (`withoutHostFamilies`). Unset by
 *   default, and every export leaves it unset.
 * @param {'page'|'slide'} [opts.sheet]  which rules the picture carries: 'page' (default) the page's whole sheet; 'slide' only
 *   the rules that can reach this slide (`slideCss`): a Studio map poster took about 40 ms instead of 175. 'slide' applies to the 'screen' face
 *   only (the 'export' face's class is added to the clone, which a match on the live slide cannot see); every export
 *   leaves it unset.
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function captureSlideCanvas(section, opts = {}) {
	const { scale = 1, face = 'screen', fontCss = '', toDataUri = null, onImageError = null, opaque = false, hostFamilies = null, sheet: rulesFrom = 'page' } = opts;
	const doc = section.ownerDocument;
	const w = section.offsetWidth || section.getBoundingClientRect().width;
	const h = section.offsetHeight || section.getBoundingClientRect().height;

	// The chain from the slide up to <html>, cloned shallowly: the wrappers keep the ancestors' classes and attributes
	// (the deck's mode, its custom properties), and the slide is the only child on the way down.
	const chain = [];
	for (let e = section.parentElement; e; e = e.parentElement) chain.unshift(e);
	let top = null;
	let tip = null;
	for (const e of chain) {
		const node = e === doc.documentElement ? wrapperOf(e, ROOT, doc) : e === doc.body ? wrapperOf(e, BODY, doc) : doc.createElementNS(NS, e.localName);
		if (e !== doc.documentElement && e !== doc.body) {
			for (const a of Array.from(e.attributes)) {
				try {
					node.setAttribute(a.name, a.name === 'class' ? `__lc-wrap ${a.value}` : a.value);
				} catch {
					/* see wrapperOf */
				}
			}
			if (!e.hasAttribute('class')) node.setAttribute('class', '__lc-wrap');
		}
		if (tip) tip.appendChild(node);
		else top = node;
		tip = node;
	}
	const clone = section.cloneNode(true);
	// The clone's elements in the live slide's order, taken before anything below replaces one, so a measured live element finds its copy.
	const cloneEls = [clone, ...clone.querySelectorAll('*')];
	keepLinkLook([section, ...section.querySelectorAll('*')], cloneEls);
	if (face === 'export') clone.classList.add('feybon-exporting');
	clone.style.transform = 'none';
	clone.style.margin = '0';

	// A live <canvas> clones as an empty one: take its pixels. A picture the host cannot read is hidden, not left broken.
	const liveCanvases = section.querySelectorAll('canvas');
	clone.querySelectorAll('canvas').forEach((c, i) => {
		try {
			const img = doc.createElementNS(NS, 'img');
			img.setAttribute('src', liveCanvases[i].toDataURL('image/png'));
			img.setAttribute('style', c.getAttribute('style') || '');
			img.setAttribute('class', c.getAttribute('class') || '');
			c.replaceWith(img);
		} catch {
			/* a tainted canvas draws as nothing */
		}
	});

	// Every picture the slide names, taken from the LIVE element (its resolved address, `currentSrc` for srcset and lazy swaps),
	// and written onto the clone's own element once the host has turned it into a data: URI.
	const need = new Set();
	const note = (u) => {
		if (u && REMOTE.test(u)) need.add(u);
	};
	const imgJobs = [];
	const livePics = section.querySelectorAll('img');
	clone.querySelectorAll('img').forEach((img, i) => {
		const live = livePics[i];
		const abs = (live && (live.currentSrc || live.src)) || '';
		img.removeAttribute('srcset');
		img.removeAttribute('sizes');
		img.removeAttribute('loading');
		if (abs && !abs.startsWith('data:')) {
			note(abs);
			imgJobs.push([img, abs, 'src']);
		} else if (abs) img.setAttribute('src', abs);
	});
	const liveSvgPics = section.querySelectorAll('image');
	clone.querySelectorAll('image').forEach((el, i) => {
		const live = liveSvgPics[i];
		const abs = live && (live.href?.baseVal ? new URL(live.href.baseVal, doc.baseURI).href : '');
		if (abs && !abs.startsWith('data:')) {
			note(abs);
			imgJobs.push([el, abs, el.hasAttribute('xlink:href') ? 'xlink:href' : 'href']);
		}
	});
	// <picture>: the <img> already carries the source the browser chose (its live `currentSrc`); a sibling <source srcset> would
	// win source selection again inside the SVG image and cannot load there.
	for (const src of clone.querySelectorAll('picture source')) src.remove();
	// <video>: its poster, as a picture (a video element paints nothing inside an SVG image).
	const liveVideos = section.querySelectorAll('video');
	clone.querySelectorAll('video').forEach((v, i) => {
		const abs = (liveVideos[i]?.poster) || '';
		const img = doc.createElementNS(NS, 'img');
		img.setAttribute('alt', '');
		img.setAttribute('class', v.getAttribute('class') || '');
		img.setAttribute('style', `${v.getAttribute('style') || ''};object-fit:${liveVideos[i] ? doc.defaultView.getComputedStyle(liveVideos[i]).objectFit : 'contain'}`);
		if (abs && !abs.startsWith('data:')) {
			note(abs);
			imgJobs.push([img, abs, 'src']);
		} else if (abs) img.setAttribute('src', abs);
		v.replaceWith(img);
	});
	// A relative address in the slide's own CSS (an author <style>, an inline style, Marp's `backgroundImage:`) is made absolute.
	for (const el of [clone, ...clone.querySelectorAll('[style]')]) {
		const st = el.getAttribute('style');
		if (st?.includes('(')) el.setAttribute('style', absolutizeCssUrls(st, doc.baseURI));
	}
	clone.querySelectorAll('style').forEach((st) => {
		if (st.textContent.includes('(')) st.textContent = absolutizeCssUrls(st.textContent, doc.baseURI);
	});
	// The document may ask for families to be left out (`data-feybon-omit-fonts`, a comma list): see `withoutFontFaces`.
	const omit = (doc.documentElement.getAttribute('data-feybon-omit-fonts') || '').split(',');
	await readLinkedSources(doc);
	const ownCss = rulesFrom === 'slide' && face === 'screen' ? slideCss(section) : null;
	const pageText = pageFontSheet(ownCss ?? pageCss(doc), fontCss, hostFamilies);
	const rawSheet = withoutFontFaces(pageText + (fontCss ? `\n${fontCss}` : ''), omit);
	const sheetText = onlyUsedFontFaces(rawSheet, familiesDrawnBy(section, rawSheet));


	// Pictures named from CSS (a background, a mask) live in the page's stylesheet or the slide's inline styles.
	// A face split by `unicode-range` (the emoji font's 11 slices) is fetched and inlined only when the slide shows a character in its range:
	// inlining all of them into every slide's SVG would cost megabytes a shot for a slide with no emoji.
	const unused = unusedRangeFaceUrls(sheetText, `${clone.textContent || ''}\n${pseudoContentText(section)}`);
	// Read where an address can sit as CSS (the sheet, the clone's inline styles and its <style> elements), the places the swap
	// below writes. A spelling the literal swap cannot find (an escaped address, `url(https\3a //…)`) is swapped by its span.
	const cssAt = [sheetText];
	for (const el of [clone, ...clone.querySelectorAll('[style]')]) cssAt.push(el.getAttribute('style') || '');
	for (const st of clone.querySelectorAll('style')) cssAt.push(st.textContent || '');
	let escapedAddress = false;
	cssAt.forEach((css, i) => {
		for (const sp of cssUrlSpans(css)) {
			if (i === 0 && unused.has(sp.value)) continue;
			if (!REMOTE.test(sp.value)) continue;
			note(sp.value);
			if (!css.slice(sp.from, sp.to).includes(sp.value)) escapedAddress = true;
		}
	});
	const data = toDataUri ? await inlineAll(need, toDataUri, onImageError) : new Map();
	if (!toDataUri) for (const u of need) if (onImageError) onImageError(u);
	// Each large picture at the pixels it covers, before the draw (see PICTURES AT THE SIZE THEY ARE DRAWN above). Only the elements
	// that were measured get the shrunk copy; any other use of the same picture (a mask, a pseudo-element, the stylesheet) keeps it whole.
	const drawn = drawnPictureUses(section, w);
	const shrunk = await picturesAtDrawnSize(drawn, scale, (u) => data.get(u));
	// An <img> or <image> whose picture the host could not read is hidden, so the browser's broken-image glyph and the alt text never ship.
	for (const [el, abs, attr] of imgJobs) {
		const d = data.get(abs);
		if (d) el.setAttribute(attr, d);
		else {
			el.removeAttribute(attr);
			el.setAttribute('style', `${el.getAttribute('style') || ''};visibility:hidden`);
		}
	}

	// Pictures named from CSS are swapped for their data in the places an address can sit as CSS: the sheet, the slide's <style> elements and
	// its inline styles. Never in the markup as a whole, where the same text can be a word on the slide (a photo credit that quotes the
	// picture's address) and would be overwritten by megabytes of base64.
	const swap = urlSwap(data, escapedAddress);
	let sheet = sheetText;
	if (swap) {
		sheet = swap(sheetText);
		for (const el of [clone, ...clone.querySelectorAll('[style]')]) {
			const st = el.getAttribute('style');
			if (st) el.setAttribute('style', swap(st));
		}
		clone.querySelectorAll('style').forEach((st) => {
			st.textContent = swap(st.textContent);
		});
	}
	const inSheet = cssPictures(sheetText, (u) => data.get(u) ?? u);
	const madeFrom = new Map(shrunk.map(({ from, to }) => [to, from.trim()]));
	const report = undrawnReporter(data, madeFrom, onImageError);
	const { planOf, rules } = await placeDrawings({ section, scale, data, drawn, copies: cloneEls, inSheet, madeFrom, report });
	giveShrunkPictures(shrunk, cloneEls, scale);

	let xhtml = '';
	let pictures = [];
	{
		const host = tip || doc.createElementNS(NS, 'div');
		if (!tip) top = host;
		host.appendChild(clone);
		const style = doc.createElementNS(NS, 'style');
		style.textContent = `${sheet}\n${ISOLATE}`;
		top.insertBefore(style, top.firstChild);
		style.after(...rules);
		// Page-level SVG <defs> (the accessibility and print texture patterns, shared gradients) sit OUTSIDE the slide, and a fill
		// of `url(#fey-a11y-tex-3)` points at them: without them every textured wedge and swatch comes out empty.
		for (const s of doc.querySelectorAll('svg')) {
			if (s.closest('section') || !s.querySelector(':scope > defs')) continue;
			style.after(s.cloneNode(true));
		}
		// Nothing two levels down, then a draw that proves itself (whole-draw.mjs). A drawing nothing measured gets twice its own size.
		pictures = await oneLevel(top, planOf, report, new Map([[style, inSheet]]), madeFrom);
		xhtml = stripXmlIllegal(new XMLSerializer().serializeToString(top));
	}
	const content = `<foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject>`;
	// The canvas's own scale, unless this engine loses a scaled shadow (SCALED SHADOWS above): then the engine draws at the target size.
	const viaBitmap = scale !== 1 && (await scaledDrawDropsShadow());
	const drawSlide = (img, H) => {
		const canvas = doc.createElement('canvas');
		canvas.width = Math.max(1, Math.round(w * scale));
		canvas.height = Math.max(1, Math.round(h * scale));
		const g = canvas.getContext('2d');
		if (opaque) {
			// What a native screenshot shows behind a rounded corner: the body's background, else the root's, else white.
			const win = doc.defaultView;
			const clear = (c) => !c || c === 'transparent' || /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(c);
			const bg = [doc.body, doc.documentElement].map((e) => win.getComputedStyle(e).backgroundColor).find((c) => !clear(c));
			g.fillStyle = bg || '#fff';
			g.fillRect(0, 0, canvas.width, canvas.height);
		}
		if (viaBitmap) {
			return createImageBitmap(img, { resizeWidth: canvas.width, resizeHeight: Math.round(H * scale), resizeQuality: 'high' }).then((bm) => {
				g.drawImage(bm, 0, 0);
				// Closed at once: a 2x slide's bitmap is about 15 MB, and a slide can be drawn several times. WebKit keeps
				// what drawImage needs, so the read-back below still sees the slide (checked in Mobile Safari, PR 3241).
				bm.close();
				g.getImageData(0, 0, 1, 1);
				return canvas;
			});
		}
		g.scale(canvas.width / w, canvas.height / h);
		g.drawImage(img, 0, 0, w, H);
		// THE DRAW IS DONE BEFORE THE CANVAS LEAVES. WebKit records a canvas's drawing and runs it later, and
		// `createImageBitmap(canvas)` (the Studio's encode workers) can take the canvas before that has run: it then gets
		// whatever the canvas's memory held, blank, or the previous slide when WebKit reused it. An iPhone's LibreOffice
		// file repeated slide 2's picture on every slide after it, and its PowerPoint title slide came out black. Reading
		// one pixel back makes WebKit run the drawing now (decisions/2026-11-03-pictures-at-drawn-size.md).
		g.getImageData(0, 0, 1, 1);
		return canvas;
	};
	const { canvases, missing } = await drawWhole(content, pictures, w, h, [scale], drawSlide);
	for (const url of missing) report(url, new Error('the browser never drew it'));
	return canvases[0];
}

// The PNG and JPEG writers live in lib/core/canvas-encode.mjs (the encode worker imports them without the camera).
export { encodeCanvas, encodePng };


/**
 * Photograph one slide and encode it. PNG, or JPEG or WebP at `quality` (1 to 100); a JPEG is drawn on white, since it has no alpha.
 * @returns {Promise<{ bytes: Uint8Array, type: 'png'|'jpeg'|'webp' }>}
 */
export async function captureSlide(section, { type = 'png', quality, fastPng = false, ...rest } = {}) {
	// No default quality here: the number is the image policy's (lib/core/image-policy.js), and a second copy would not follow a change to it.
	if (type !== 'png' && !Number.isFinite(quality)) throw new TypeError('captureSlide: a jpeg or webp shot needs a quality from the image policy');
	const canvas = await captureSlideCanvas(section, rest);
	if (type === 'png' || type === 'jpeg') return { bytes: await encodeCanvas(canvas, { type, quality, fast: fastPng }), type };
	if (type !== 'webp') throw new TypeError(`captureSlide: unknown type ${type}`);
	// WebP has no shared writer: it is an image set's opt-in format, and the browser's encoder is the only one there is.
	const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas.toBlob returned null'))), 'image/webp', quality / 100));
	return { bytes: new Uint8Array(await blob.arrayBuffer()), type };
}
