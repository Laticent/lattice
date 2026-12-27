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

import { lanczosResize, yieldToEventLoop } from '@laticent/lastra';
import { encodeCanvas, encodePng } from './canvas-encode.mjs';
import cssRefReader from './css-ref-reader.js';
import cssTokenReaders from './css-token-readers.js';
// Default import, then destructure: css-tokens.js is CommonJS, and Vite's dev server serves it
// with a `default` export only, so a named import fails to load under `npm run dev`
// (engineering/gotchas/docs-site.md; guarded by docs/src/plugins/vite-cjs-lib-dev.test.ts).
import cssTokensCjs from './css-tokens.js';

const { cssParser: cssRefParser, cssUnescape } = cssTokensCjs;


// The renderer's CSS reader (security spine; followups.d/3024): every `url(…)` the camera absolutizes, inlines or swaps is
// one this reads, so it reads a `url(` where the browser does. `u\72l(` is a `url(` (the regex readers this replaced
// missed it, and the picture came out blank), and a `url(` inside a comment or a string is not. Only a VALID url token
// counts: the browser never fetches a bad-url token, so the camera must not inline a picture the slide never showed.
// Made on first use, not at load: the picture-encode worker imports `encodeCanvas` from this file and never reads CSS,
// and a top-level call would keep the parser in its bundle (the checker measured 5.2 KB gzip there).
let cssRefSpans = null;
// The last few sheets read: every slide of a deck hands in the same megabytes of page CSS, and the parser costs tens of ms on it.
const spanMemo = new Map();
const SPAN_MEMO_MAX = 4;

/**
 * The `url(…)` spans of `css` the browser fetches: each `{ from, to, value }` (the target, escapes decoded), outside an
 * attribute selector, as a valid url token. Exported for its unit test.
 * @param {string} css
 * @returns {Array<{ from: number, to: number, value: string, fontFace: boolean }>}
 */
export function cssUrlSpans(css) {
	const s = String(css);
	if (!s.includes('(')) return [];
	const hit = spanMemo.get(s);
	if (hit) return hit;
	cssRefSpans ??= cssRefReader.makeCssRefSpans(cssRefParser, cssTokenReaders);
	const spans = cssRefSpans(s).filter((sp) => sp.kind === 'url' && !sp.selector && cssRefReader.isValidUrlToken(s.slice(sp.from, sp.to)));
	// Only a long text is worth keeping: a style attribute is read once, and the memo must not pin megabytes it will not reuse.
	if (s.length > 4096) {
		if (spanMemo.size >= SPAN_MEMO_MAX) spanMemo.delete(spanMemo.keys().next().value);
		spanMemo.set(s, spans);
	}
	return spans;
}

const NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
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
// One left open runs on as the browser reads it, a comment to the end of the text and a string to the end of its line.
const CSS_OPAQUE = /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?/g;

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

/** The face an element's (or a pseudo-element's) computed style draws with. */
const faceOf = (cs) => ({ stack: cs.fontFamily, weight: Number(cs.fontWeight) || 400, style: String(cs.fontStyle || 'normal').split(' ')[0] });

/**
 * What a slide's `::before`, `::after` and `::marker` draw: each one's computed `content` and its face. A list item's marker is there
 * with its `content` unset, because the browser draws the number or the bullet itself: `list` then holds the `list-style-type`.
 * @param {Element | null | undefined} root
 * @returns {{ content: string, list: string, stack: string, weight: number, style: string }[]}
 */
function drawnPseudos(root) {
	const view = root?.ownerDocument?.defaultView;
	if (!view) return [];
	const out = [];
	for (const el of [root, ...root.querySelectorAll('*')]) {
		for (const pseudo of ['::before', '::after', '::marker']) {
			const cs = view.getComputedStyle(el, pseudo);
			const { content } = cs;
			const drawn = content && content !== 'none' && content !== 'normal';
			if (drawn) out.push({ content, list: '', ...faceOf(cs) });
			else if (pseudo === '::marker') {
				const { display, listStyleType } = view.getComputedStyle(el);
				if (display.includes('list-item') && listStyleType !== 'none') out.push({ content: '', list: listStyleType || 'decimal', ...faceOf(cs) });
			}
		}
	}
	return out;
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
	return drawnPseudos(root).flatMap((p) => p.content || []).join('\n');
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

// The page's stylesheet source, as the camera carries it: each <style> verbatim, each linked sheet's text, each constructed one's. The
// SAME string while no sheet changed: it is megabytes, and joining it anew made every cache keyed on it hash it again, each shot.
const sourceCache = new WeakMap();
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
	const last = sourceCache.get(doc);
	if (last?.parts.length === parts.length && last.parts.every((part, i) => part === parts[i])) return last.text;
	const text = parts.join('\n');
	sourceCache.set(doc, { parts, text });
	return text;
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

// THE SLIDE'S OWN SHEET (the default, `sheet: 'slide'`). The page's sheet is the whole engine, about 1.5 MB and 6,300 rules, and a slide
// uses a few dozen of them: a chart slide 72 rules, 22 KB. Every byte of the sheet is carried into the slide's SVG, base64-
// encoded, and parsed again by the image decode, so a Studio map poster took 172 to 180 ms in Chromium with the whole sheet and
// 35 to 43 ms with the slide's rules (median, a 24-slide chart deck; PR #4067), and a 40-slide Studio export carried 123 MB of
// SVG with the whole sheet and 38 MB with the slides' rules. On a CLI page, whose inline rules are about 330 KB and whose fonts
// dominate either way, it saves less: about 20 ms of a 125 ms shot (slide-camera-slide-sheet.test.js prints both).
//
// It is cut from the SOURCE TEXT the page path carries (`pageSource`), never from the CSSOM: Chrome's `cssText` is lossy (a
// shorthand holding a `var()` serializes as an empty longhand, `border-top-color: ;`), and a sheet rebuilt from it lost every
// layout gallery slide's paper. Kept rules are copied byte for byte, so the slide's sheet is a subset of the page's.
//
// A style rule is kept when its selector matches an element of THE PICTURE: the finished copy the SVG carries (`pictureOf`:
// the wrappers, the slide's clone, the page-level drawings beside it), with the selector re-pointed as `pageCss` re-points it.
// The page's sheet is matched by the browser on that same tree, so the two sheets style it alike whatever a selector asks:
// a clone is an only child where the live slide is not, a `<canvas>` is an `<img>` there, and a shared `<pattern>` sits
// outside the slide. Matching the LIVE slide got all three wrong for a deck's own CSS.
// Pseudo-elements are removed first (`::name`, or the four legacy single-colon ones): `matches()` answers false for one, and
// the slide's paper, ribbon and counters are drawn by `::before` and `::after`. Removing one, outside strings, can only widen
// a match. A selector is kept unmatched when its answer here may not be the picture's (UNSURE), and when the browser cannot
// read it: a rule is left out only when it is known to reach nothing. Every at-rule is kept whole (`@font-face`, `@keyframes`,
// `@property`, `@layer` statements, `@scope`, `@import`), except the grouping ones (`@media`, `@supports`, `@container`, an
// `@layer` block), which are kept with the rules they keep; an emptied `@layer` block is kept empty, because a layer's place
// in the cascade is where it first appears. Nested rules travel with their parent.
const PSEUDO_ELEMENT = /::[a-z-]+(?:\([^()]*\))?|:(?:before|after|first-line|first-letter)\b/gi;
// UNSURE: a pseudo-class outside this list of tree questions and pointer states (inside an image a link is no link, and a
// form control's live state is not in the markup), or an attribute the camera writes after the rules are chosen.
const SURE = new Set('is where not has empty root first-child last-child only-child first-of-type last-of-type only-of-type nth-child nth-last-child nth-of-type nth-last-of-type hover active focus focus-visible focus-within'.split(' '));
const REWRITTEN = /^\s*(?:[\w*-]*\|)?(?:xlink\\:)?(?:src|href|style)/i; // the name alone: `[data-style=chip]` is the markup's own
const unsure = (part) => [...part.matchAll(/:([\w-]*)/g)].some((m) => !SURE.has(m[1].toLowerCase())) || [...part.matchAll(/\[([^[\]]*)/g)].some((m) => REWRITTEN.test(m[1]));
const GROUP_AT = new Set(['@media', '@supports', '@container', '@layer']);

/**
 * The page source as a tree of rules, by the renderer's tokenizer (`eachCssToken`: strings, comments and `url()` bodies
 * are tokens, so a brace inside one is not a brace). Each node is { from, to } in `css`, plus `selector` for a style rule, or `at`
 * and, for a grouping rule, `open` (just past its `{`) and `kids`.
 *
 * A generator that yields between slices of the sheet, so a page can be left to answer input: reading the engine's 1.5 MB in one go
 * held it for about 0.5 s on a slow phone. A slice may end inside a rule, a string or a comment; the reader then goes back to the
 * last place where a rule had just closed and starts the next slice there, so the tree is the one a single pass builds.
 * @param {string} css
 * @param {number} [slice]  characters a slice reads
 * @returns {Generator<void, object[]>}
 */
export function* ruleTreeSteps(css, slice = 128 * 1024) {
	const top = [];
	const stack = [{ kids: top, node: null }];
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
	let settled = { at: 0, depth: 0 }; // just past the last rule that closed, or the last group that opened
	const settle = (at) => {
		reset();
		settled = { at, depth };
	};
	const read = (type, a, b) => {
		if (keep) {
			if (type === '{') depth++;
			else if (type === '}' && --depth === keep.depth) {
				keep.node.to = b;
				stack[stack.length - 1].kids.push(keep.node);
				keep = null;
				settle(b);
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
			settle(b);
			return;
		}
		if (type === '{') {
			if (start < 0) start = a;
			if (at && GROUP_AT.has(at)) {
				const node = { from: start, to: -1, at, open: b, kids: [] };
				stack[stack.length - 1].kids.push(node);
				depth++;
				stack.push({ kids: node.kids, node });
				settle(b);
				return;
			}
			const selector = at ? '' : selectorOf(a);
			keep = { depth, node: at ? { from: start, to: -1, at } : { from: start, to: -1, selector } };
			depth++;
			return;
		}
		if (type === '}') {
			const open = stack[stack.length - 1];
			if (open.node) {
				open.node.to = b;
				stack.pop();
				depth--;
				settle(b);
			}
			// One that closes nothing (a deck's typo) is part of the next rule's selector, which the browser then drops.
			else if (start < 0) start = a;
			return;
		}
		if (start < 0) start = a;
	};
	for (let size = slice; ; yield) {
		const from = settled.at;
		const to = Math.min(css.length, from + size);
		cssTokensCjs.eachCssToken(css, read, from, to);
		if (to === css.length) break;
		// Forget what follows the last rule that closed. A rule longer than the slice (a face with its data inline) needs a longer one.
		keep = null;
		depth = settled.depth;
		reset();
		size = settled.at === from ? size * 2 : slice;
	}
	// A rule left open at the end of the text (an author's last `<style>` missing its `}`) is kept to the end, as the browser
	// keeps it.
	if (keep) {
		keep.node.to = css.length;
		stack[stack.length - 1].kids.push(keep.node);
	}
	return top;
}

// What to ask the picture for a rule: its selector re-pointed at the wrappers, without pseudo-elements. Null: keep the rule
// unasked (UNSURE). Outside strings only: `[title="a::before"]` names no pseudo-element.
function queryOf(selector) {
	let ask = true;
	const query = outsideCssStrings(repointRootSelectors(selector), (part) => {
		const bare = part.replace(PSEUDO_ELEMENT, '');
		ask &&= !unsure(bare);
		return bare;
	});
	return ask ? query || '*' : null;
}

// THE CLASS KEY, the check a browser runs before it matches a selector. For each part of a selector list, the class names it
// names outside any parentheses: every one must be on some element of the picture for that part to match (an element in its
// chain is a real element). So a part that names a class no element carries cannot match, and `matches()` need not run: the
// engine's sheet is mostly one layout's rules (`.agenda`, `.checklist`), and matching all 6,000 cost about 35 ms a shot.
// A class inside `:is()`, `:not()` or `:has()` is not counted (it may be optional), and a part this cannot read (an escape)
// gets no key, and neither does a part with a letter outside ASCII, so the check only ever skips a part that cannot match. Null:
// no part has a key. (The picture is XML, so its classes match with case even when the page is in quirks mode.)
function classesNeeded(selector) {
	// An escape, or a letter outside ASCII (`.café`), is a class name this reader would cut short: no key.
	if (/[\u0080-\uffff]|\\/.test(selector)) return null;
	const parts = [[]];
	let depth = 0;
	for (const [token, name] of selector.matchAll(/"[^"]*"?|'[^']*'?|[()[\],]|\.(-?[_a-zA-Z][\w-]*)/g)) {
		if (token === '(' || token === '[') depth++;
		else if (token === ')' || token === ']') depth = Math.max(0, depth - 1);
		else if (depth === 0 && token === ',') parts.push([]);
		else if (depth === 0 && name) parts[parts.length - 1].push(name);
	}
	return parts.some((p) => p.length) ? parts : null;
}

// The tree of the last sheets seen, by source text: one per page in practice (the Studio's frames share one engine sheet). Read in
// slices the first time a page is photographed; every later shot, and one that starts meanwhile, shares that reading.
const treeMemo = new Map();
async function readRuleTree(css) {
	const known = treeMemo.get(css);
	if (known) return known;
	const reading = (async () => {
		const steps = ruleTreeSteps(css);
		for (let step = steps.next(); ; step = steps.next()) {
			if (step.done) return step.value;
			await yieldToEventLoop();
		}
	})();
	if (treeMemo.size >= 2) treeMemo.delete(treeMemo.keys().next().value);
	treeMemo.set(css, reading);
	return reading;
}

// A rule's text as the camera carries it: urls made absolute and `html`, `body` and `:root` re-pointed at the wrappers, as
// `pageCss` does for the whole sheet. Both act within a rule, so each rule is processed once and kept on its node (by base
// address), not once a shot: the whole sheet's pass is cached per document, and doing it again on every kept text cost a
// CLI page about 25 ms a shot, all of it `@font-face` data.
function carried(css, node, from, to, key, base) {
	if (node[key]?.base !== base) {
		const text = css.slice(from, to);
		// A face with its data inline has no address and no selector to rewrite, and reading 50 KB of base64 to find that out is slow.
		const inline = node.at === '@font-face' && cssUrlSpans(withoutData(text)).every((sp) => sp.value.startsWith('data:'));
		node[key] = { base, text: inline ? text : repointRootSelectors(absolutizeCssUrls(text, base)) };
	}
	return node[key].text;
}

function keptText(css, nodes, used, base, sized = false) {
	let out = '';
	for (const n of nodes) {
		if (n.selector !== undefined) {
			if (used(n, sized)) out += `${carried(css, n, n.from, n.to, 'out', base)}\n`;
		} else if (n.kids) {
			const inner = keptText(css, n.kids, used, base, sized || n.at === '@media' || n.at === '@container');
			if (inner || n.at === '@layer') out += `${carried(css, n, n.from, n.open, 'head', base)}\n${inner}}\n`;
		} else out += `${carried(css, n, n.from, n.to, 'out', base)}\n`;
	}
	return out;
}

/**
 * The rules of the page's sheet that can reach `picture` (see THE SLIDE'S OWN SHEET), re-pointed like `pageCss`. Null when the
 * source cannot be read as rules: the caller then takes the page's sheet. Exported for the unit tests.
 * @param {Document} doc  the page the sheet is on
 * @param {Element} picture  the tree the SVG will carry (`pictureOf`)
 * @returns {Promise<{ css: string, src: string, tree: object[], reached: Map<object, boolean>, present: Set<string> } | null>}  the rules, and
 *   for `facesDrawnBy` the page's source, its rules (`ruleTreeSteps`), the style rules kept (each with whether it sits in a group
 *   whose answer depends on a size), and the class names in the picture
 */
export async function slideCss(doc, picture) {
	const present = new Set();
	for (const el of picture.querySelectorAll('[class]')) for (const c of el.classList) present.add(c);
	// Its class key first: on a slide it rules out all but a few hundred of the engine's 6,000 rules, and the rest are never prepared.
	const reaches = (node) => {
		if (node.needs === undefined) node.needs = classesNeeded(node.selector);
		if (node.needs?.every((names) => names.some((c) => !present.has(c)))) return false;
		if (node.query === undefined) node.query = queryOf(node.selector);
		const { query } = node;
		if (query === null) return true;
		try {
			return picture.matches(query) || !!picture.querySelector(query);
		} catch {
			return true;
		}
	};
	const reached = new Map();
	const used = (node, sized) => {
		if (!reaches(node)) return false;
		reached.set(node, sized);
		return true;
	};
	const src = pageSource(doc);
	try {
		const tree = await readRuleTree(src);
		return { css: keptText(src, tree, used, doc.baseURI), src, tree, reached, present };
	} catch {
		return null;
	}
}

/**
 * The tree a slide's SVG carries, around `clone`, its copy: `svg > foreignObject > top`, where `top` holds an empty `<style>`, the
 * page-level drawings and the slide's ancestors, cloned shallowly (they keep their classes and attributes: the deck's mode, its
 * custom properties), with the clone as the only child on the way down. Exported for the unit tests.
 * @param {Element} section
 * @param {Element} clone
 * @returns {{ picture: Element, top: Element, style: Element }}
 */
export function pictureOf(section, clone) {
	const doc = section.ownerDocument;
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
	if (!tip) top = tip = doc.createElementNS(NS, 'div');
	tip.appendChild(clone);
	const style = doc.createElementNS(NS, 'style');
	top.insertBefore(style, top.firstChild);
	// Page-level SVG <defs> (the accessibility and print texture patterns, shared gradients) sit OUTSIDE the slide, and a fill
	// of `url(#fey-a11y-tex-3)` points at them: without them every textured wedge and swatch comes out empty.
	for (const s of doc.querySelectorAll('svg')) {
		if (s.closest('section') || !s.querySelector(':scope > defs')) continue;
		top.insertBefore(s.cloneNode(true), style.nextSibling);
	}
	const picture = doc.createElementNS(SVG_NS, 'svg');
	picture.appendChild(doc.createElementNS(SVG_NS, 'foreignObject')).appendChild(top);
	return { picture, top, style };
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

/** A face rule without its base64: what the readers below take, so none walks 50 KB of font data to find nothing. */
function withoutData(face) {
	let out = '';
	let from = 0;
	for (let data = face.indexOf('base64,'); data !== -1; data = face.indexOf('base64,', data + 7)) {
		const end = face.indexOf(')', data);
		// Base64 opens no bracket: a `(` before the `)` means the word is something else's (a family called "base64,").
		if (end === -1 || face.lastIndexOf('(', end) > data) continue;
		out += face.slice(from, data);
		from = end;
	}
	return out + face.slice(from);
}

/**
 * What an `@font-face` rule says, by descriptor name in lower case: the last of a repeated one, as in the browser, comments left out.
 * @param {string} face
 * @returns {Record<string, string>}
 */
function faceDescriptors(face) {
	const out = {};
	const text = withoutData(face).replace(CSS_OPAQUE, (m) => (m[0] === '/' ? ' ' : m));
	for (const [, name, value] of text.matchAll(/[;{]\s*([\w-]+)\s*:([^;}]*)/g)) out[name.toLowerCase()] = value.trim();
	return out;
}

/** A family's name as the readers below compare it: lower case, no quotes. */
const familyName = (name) => cssUnescape(name.trim().replace(/^['"]|['"]$/g, '')).toLowerCase();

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

// An address to fetch, or an escape that may spell one. Base64 holds neither a `:` nor a `\`, so a face whose data is inline has none.
const FACE_ADDRESS = /\\|(?:file|blob|https?):/i;

/**
 * The part of a sheet that can name an address to fetch: `css` without the `@font-face` rules whose data is inline. They are most of a
 * slide's own sheet, which differs from slide to slide, and reading it whole for addresses cost about 11 of a shot's 57 ms.
 * @param {string} css
 * @returns {string}
 */
export function addressableCss(css) {
	return replaceFontFaces(css, (face) => (FACE_ADDRESS.test(withoutData(face)) ? face : ''));
}

/**
 * The CSS without the `@font-face` rules whose `unicode-range` none of `text` falls in: no browser loads one of those for this text. A
 * font split into slices (the emoji font's 11) is carried, and fetched, only as far as the slide draws with it. A range this cannot
 * read keeps its face.
 * @param {string} css
 * @param {string | null} text  null: any character may be drawn, so every face stays
 * @param {{ fetchedOnly?: boolean }} [opts]  `fetchedOnly` leaves a face whose data is inline as it is
 * @returns {string}
 */
export function withoutUnusedRanges(css, text, { fetchedOnly = false } = {}) {
	if (text === null) return css;
	const cps = [...new Set(text)].map((c) => c.codePointAt(0));
	return replaceFontFaces(css, (face) => {
		if (fetchedOnly && !FACE_ADDRESS.test(withoutData(face))) return face;
		const range = faceDescriptors(face)['unicode-range'];
		if (!range) return face;
		const ranges = [];
		for (const one of range.split(',')) {
			// `U+4??` is every value the question marks can take.
			const m = /^\s*u\+([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?\s*$/i.exec(one);
			if (!m) return face;
			ranges.push([Number.parseInt(m[1].replace(/\?/g, '0'), 16), Number.parseInt(m[2] ?? m[1].replace(/\?/g, 'f'), 16)]);
		}
		return cps.some((cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi)) ? face : '';
	});
}

/**
 * The CSS with every `@font-face` rule of the named families removed, so the browser draws those characters with the machine's own font.
 * `font-embedding: system-emoji` rides on this: the export's page carries Noto Color Emoji, and a picture export honors the tier by leaving it out.
 * @param {string} css
 * @param {string[]} families  family names, any case, with or without quotes
 * @returns {string}
 */
export function withoutFontFaces(css, families) {
	const names = new Set(families.map(familyName).filter(Boolean));
	if (!names.size) return css;
	return replaceFontFaces(css, (face) => (names.has(familyName(faceDescriptors(face)['font-family'] ?? '')) ? '' : face));
}

// The list and counter styles whose characters are known here: shapes, digits and Latin letters. Any other (`lower-greek`, a deck's own) can draw anything.
const KNOWN_COUNTER = /^(?:disc|circle|square|none|decimal|decimal-leading-zero|(?:lower|upper)-(?:alpha|latin|roman))$/;
const SHAPE = /^(?:disc|circle|square|none)$/;

/**
 * The characters a slide can show, for `withoutUnusedRanges`: its text, what its pseudo-elements draw, every string its rules hold
 * (`content`, `quotes`, a list marker, `text-emphasis`), the attributes they print, and what a browser adds of its own: either case
 * (`text-transform`), quotes, an ellipsis, and digits or letters where a list or a counter numbers. (Not a bullet or a hyphen: it
 * paints a disc as a shape, and hyphenates with `-` when the text's own font has no U+2010.) Null when that cannot be told.
 * @param {string} text
 * @param {{ content: string, list: string }[]} pseudos  see `drawnPseudos`
 * @param {string} [css]  the slide's rules and inline styles
 * @param {(name: string) => string} [attribute]  every value of that attribute on the slide
 * @returns {string | null}
 */
export function charactersDrawn(text, pseudos, css = '', attribute = () => '') {
	if (/@counter-style/i.test(css)) return null;
	const own = [text, attribute('value'), attribute('placeholder')];
	let counts = false;
	for (const { content, list } of pseudos) {
		own.push(content || list);
		const styles = list && !/^["']/.test(list) ? [list] : [];
		// `counter(name)`, `counter(name, style)`, `counters(name, "separator", style)`: the style is the last word, if there is one.
		for (const from of content.split(/\bcounters?\(/).slice(1)) {
			const last = from.slice(0, from.indexOf(')')).split(',').slice(1).pop()?.trim();
			styles.push(last && !/["']/.test(last) ? last : 'decimal');
		}
		if (styles.some((style) => !KNOWN_COUNTER.test(style))) return null;
		counts ||= styles.some((style) => !SHAPE.test(style));
	}
	for (const [quoted] of css.matchAll(CSS_OPAQUE)) if (quoted[0] !== '/' && !/^.(?:data|https?|blob|file):/i.test(quoted)) own.push(cssUnescape(quoted.slice(1, -1)));
	for (const [, name] of css.matchAll(/\battr\(\s*([\w-]+)/gi)) own.push(attribute(name));
	if (/text-emphasis/i.test(css)) own.push('\u2022\u25E6\u25CF\u25CB\u25C9\u25CE\u25B2\u25B3\uFE45\uFE46');
	if (counts) own.push('0123456789abcdefghijklmnopqrstuvwxyz');
	const all = own.join('\n');
	return `${all}${all.toUpperCase()}${all.toLowerCase()}\u201C\u201D\u2018\u2019\u00AB\u00BB\u201E\u201A\u2039\u203A\u300C\u300D\u300E\u300F\u2026`;
}

/** Sort key: how far the browser looks for a face of weights `lo` to `hi` when text asks for `want` (CSS Fonts 4, font matching). */
function weightDistance([lo, hi], want) {
	if (want >= lo && want <= hi) return 0;
	const lighter = hi < want;
	const gap = lighter ? want - hi : lo - want;
	// Below 400 a lighter face wins, above 500 a heavier one; from 400 to 500, one up to 500 first, then lighter, then heavier.
	if (want < 400) return lighter ? gap : 1000 + gap;
	if (want > 500) return lighter ? 1000 + gap : gap;
	if (lighter) return 1000 + gap;
	return lo <= 500 ? gap : 2000 + gap;
}

const STYLE_ORDER = { normal: ['normal', 'oblique', 'italic'], oblique: ['oblique', 'italic', 'normal'], italic: ['italic', 'oblique', 'normal'] };

/**
 * Which faces of one family the browser draws `asks` with: the nearest style there is, then the nearest weight, and every rule that
 * shares them (one face split by `unicode-range`). Null where a descriptor cannot be read or a width is declared: keep them all.
 * @param {string[]} faces  the family's `@font-face` rules, their addresses taken out
 * @param {{ weight: number, style: string }[]} asks
 * @returns {Set<number> | null}  indexes into `faces`
 */
export function facesMatching(faces, asks) {
	const read = [];
	for (const face of faces) {
		const said = faceDescriptors(face);
		const stretch = (said['font-stretch'] ?? said['font-width'] ?? 'normal').toLowerCase();
		const style = (said['font-style'] ?? 'normal').toLowerCase().split(/\s/)[0];
		const weights = (said['font-weight'] ?? '400')
			.toLowerCase()
			.split(/\s+/)
			.map((v) => (v === 'normal' ? 400 : v === 'bold' ? 700 : Number(v)));
		if ((stretch !== 'normal' && stretch !== '100%') || !STYLE_ORDER[style] || weights.some((v) => !Number.isFinite(v))) return null;
		read.push({ style, range: [Math.min(...weights), Math.max(...weights)] });
	}
	const out = new Set();
	for (const { weight, style } of asks) {
		const drawn = STYLE_ORDER[style].find((st) => read.some((f) => f.style === st));
		const pool = read.map((f, i) => ({ i, far: f.style === drawn ? weightDistance(f.range, weight) : Number.POSITIVE_INFINITY }));
		const near = Math.min(...pool.map((f) => f.far));
		for (const f of pool) if (f.far === near) out.add(f.i);
	}
	return out;
}

/**
 * The CSS with every `@font-face` rule dropped that this slide does not draw with: its family is not in `used`, or it is not the one the
 * browser picks for any weight and style the slide asks of that family. A page carries every face its theme could draw (this site's:
 * 79 rules, 1.7 MB of base64), a slide draws with about five, and the browser parses all it is given again for each shot.
 * A rule with no readable family is kept.
 * @param {string} css
 * @param {Map<string, { weight: number, style: string }[] | null> | null} used  what is asked of each family (lower case, no quotes);
 *   null for a family keeps all its faces, and no map keeps every face
 */
export function onlyUsedFontFaces(css, used) {
	if (!used) return css;
	const byFamily = new Map();
	const read = [];
	for (const { text } of fontFaceRules(css)) {
		const face = withoutData(text);
		const family = familyName(faceDescriptors(face)['font-family'] ?? '');
		if (family && !byFamily.has(family)) byFamily.set(family, []);
		read.push({ family, at: family ? byFamily.get(family).push(face) - 1 : 0 });
	}
	const keep = new Map();
	for (const [family, faces] of byFamily) {
		const asks = used.get(family);
		if (asks !== undefined) keep.set(family, asks && facesMatching(faces, asks));
	}
	let i = 0;
	return replaceFontFaces(css, (text) => {
		const { family, at } = read[i++];
		if (!family) return text;
		if (!keep.has(family)) return '';
		return keep.get(family)?.has(at) === false ? '' : text;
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

const varNames = (value) => Array.from(value.matchAll(/var\(\s*(--[\w-]+)/g), (m) => m[1]);

/**
 * What a rule says about the face its text is drawn with, read once and kept on its node: whether it sets a font property, the custom
 * properties those read, and the ones it sets.
 */
function fontSettings(css, node) {
	if (node.font) return node.font;
	const font = { direct: false, reads: [], sets: [] };
	for (const m of css.slice(css.indexOf('{', node.from) + 1, node.to).matchAll(/(?:^|[;{}\s/])(all|font|font-family|font-weight|font-style|--[\w-]+)\s*:([^;}]*)/gi)) {
		if (m[1].startsWith('--')) font.sets.push([m[1], m[2]]);
		else {
			font.direct = true;
			font.reads.push(...varNames(m[2]));
		}
	}
	node.font = font;
	return font;
}

const treeRules = new WeakMap();
/** The tree's rules that can hold a font setting, groups flattened: the style rules, and the at-rules kept whole but faces. */
function rulesIn(tree) {
	if (!treeRules.has(tree)) treeRules.set(tree, tree.flatMap((n) => (n.kids ? rulesIn(n.kids) : n.at === '@font-face' ? [] : [n])));
	return treeRules.get(tree);
}

// The pseudo-elements `drawnPseudos` reads. Any other (`::first-line`, `::placeholder`) can draw in a face no computed style here shows.
const READ_PSEUDO = /^::?(?:before|after|marker)$/i;
const allRead = (selector) => (selector.match(PSEUDO_ELEMENT) ?? []).every((name) => READ_PSEUDO.test(name));

/**
 * Whether the slide's text is drawn with the same faces in the picture as on the page, so the page's computed styles tell which. Not when
 * a rule that can set a font answers differently in the two: its selector reaches other elements (`section:first-child h1`: the
 * picture's slide is an only child) or cannot be compared, it sits in a group that asks a size (`@media`: the picture's window is the
 * slide), or it is in an at-rule this does not read (`@scope`, `@keyframes`, `@import`).
 */
function samePlainFaces(section, { src, tree, reached, present, clone, cloneEls, live }) {
	// The custom properties that decide a face: those a font property reads, and those they are made of.
	const rules = rulesIn(tree).filter((n) => n.at || reached.has(n) || !n.needs?.every((names) => names.some((c) => !present.has(c))));
	const names = new Set();
	for (const el of [section, ...section.querySelectorAll('[style*="var("]')]) for (const n of varNames(el.getAttribute('style') || '')) names.add(n);
	for (const node of rules) for (const n of fontSettings(src, node).reads) names.add(n);
	for (let before = -1; before !== names.size; ) {
		before = names.size;
		for (const node of rules) for (const [name, value] of fontSettings(src, node).sets) if (names.has(name)) for (const n of varNames(value)) names.add(n);
	}
	// The elements a selector reaches, as places in the slide, and whether it reaches one the slide sits in.
	const reach = (root, els, selector) => `${els.flatMap((el, i) => (el.matches(selector) ? [i] : []))} ${!!root.parentElement?.closest(selector)}`;
	return rules.every((node) => {
		if (node.at === '@import') return false;
		const { direct, sets } = fontSettings(src, node);
		if (!direct && !sets.some(([name]) => names.has(name))) return true;
		// A rule with rules inside it speaks for more than its own selector.
		if (node.at || reached.get(node) || node.query === null || !allRead(node.selector) || src.slice(src.indexOf('{', node.from) + 1, node.to).includes('{')) return false;
		try {
			return reach(section, live, node.selector.replace(PSEUDO_ELEMENT, '') || '*') === (reached.has(node) ? reach(clone, cloneEls, node.query) : ' false');
		} catch {
			return !reached.has(node); // neither the page nor the picture can read it
		}
	});
}

/**
 * What a shot asks of each font family: the weight and style of every element and pseudo-element that names it. Null: keep every face
 * (a missing face is a slide drawn in the wrong font, a spare one costs a few milliseconds).
 * @param {Element} section  the live slide
 * @param {string} css  the sheet the picture carries
 * @param {ReturnType<typeof drawnPseudos>} pseudos
 * @param {{ src: string, tree: object[], reached: Map<object, boolean>, present: Set<string>, clone: Element, cloneEls: Element[] } | null} own
 *   the slide's own rules (`slideCss`); null for the page's sheet, which then keeps every face of each family drawn
 * @returns {Map<string, { weight: number, style: string }[] | null> | null}
 */
function facesDrawnBy(section, css, pseudos, own) {
	const doc = section.ownerDocument;
	const win = doc.defaultView;
	const live = [section, ...section.querySelectorAll('*')];
	if (own && !samePlainFaces(section, { ...own, live })) return null;
	const asks = new Map();
	const ask = (stack, one) => {
		for (const f of stack.split(',')) {
			const name = familyName(f);
			if (!name) continue;
			if (!asks.has(name)) asks.set(name, []);
			asks.get(name).push(one);
		}
	};
	// The picture also carries the page-level drawings (`pictureOf`), whose text is no part of the slide.
	const beside = [...doc.querySelectorAll('svg text, svg tspan')].filter((el) => !el.closest('section'));
	const drawn = new Map([...[...live, ...beside].map((el) => faceOf(win.getComputedStyle(el))), ...pseudos].map((d) => [`${d.weight} ${d.style} ${d.stack}`, d]));
	for (const one of drawn.values()) {
		if (!one.stack) return null; // a pseudo-element this browser does not answer for
		ask(one.stack, one);
	}
	if (own) return asks;
	// The page's sheet: also the families its rules set on any pseudo-element. A `var(--x)` is resolved on the slide; one that does not
	// resolve, or a `font:` shorthand, keeps every face.
	const { families, unresolved } = pseudoElementFamilies(css, (name) => win.getComputedStyle(section).getPropertyValue(name));
	if (unresolved) return null;
	for (const stack of families) ask(stack, null);
	return new Map([...asks.keys()].map((name) => [name, null]));
}

/** A face's identity for the browser: family, weight, style, unicode-range. Two rules with one key draw the same text, so one of them is dead weight. */
// Literals, not `new RegExp(prop)`, so the regex census decides each one (HARD RULE #32).
function faceKey(rule) {
	const said = faceDescriptors(rule);
	return [familyName(said['font-family'] ?? ''), ...['font-weight', 'font-style', 'font-stretch', 'unicode-range'].map((name) => (said[name] ?? '').toLowerCase())].join('|');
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
// picture ITSELF, before the draw, to the pixels it will cover, with a Lanczos-3 filter (lastra's `lanczosResize`); the browser's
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

/**
 * Every picture the LIVE slide draws that the camera can measure: the element's index in `[section, ...section.querySelectorAll('*')]`,
 * how it carries the picture (`src` of an `<img>`, or its inline `style` for a background), its address, and a function of the
 * picture's natural size giving CSS px of box per picture pixel. A use the camera cannot size reliably is left out, and an element
 * left out keeps its picture as it is.
 */
function drawnPictureUses(section, w) {
	const win = section.ownerDocument.defaultView;
	const sr = section.getBoundingClientRect();
	const unit = sr.width > 0 ? w / sr.width : 1;
	const uses = [];
	[section, ...section.querySelectorAll('*')].forEach((el, index) => {
		const r = el.getBoundingClientRect();
		if (!(r.width > 0 && r.height > 0)) return;
		const bw = r.width * unit;
		const bh = r.height * unit;
		const cs = win.getComputedStyle(el);
		// Pixel art and QR codes are drawn nearest-neighbor on purpose: a smoothing shrink would blur them.
		if (cs.imageRendering === 'pixelated' || cs.imageRendering === 'crisp-edges') return;
		if (el.localName === 'img') {
			const url = el.currentSrc || el.src;
			const fit = cs.objectFit;
			if (url) uses.push({ index, attr: 'src', url, scaleOf: (nw, nh) => objectFitScale(fit, bw, bh, nw, nh) });
			return;
		}
		if (!cs.backgroundImage || cs.backgroundImage === 'none') return;
		const layers = splitCssList(cs.backgroundImage);
		const sizes = splitCssList(cs.backgroundSize);
		const attach = splitCssList(cs.backgroundAttachment);
		const repeat = splitCssList(cs.backgroundRepeat);
		layers.forEach((layer, i) => {
			const url = layerUrl(layer);
			if (!url) return;
			// `fixed` sizes the picture against the viewport, not this box; `round` may stretch a tile up to 1.5x. Neither is the box's size.
			if (attach[i % attach.length] === 'fixed' || /\bround\b/.test(repeat[i % repeat.length])) return;
			const size = sizes[i % sizes.length];
			uses.push({ index, attr: 'style', url, scaleOf: (nw, nh) => backgroundScale(size, bw, bh, nw, nh) });
		});
	});
	return uses;
}

/** Rows the camera reads off the source picture at a time: a strip, never a full copy of a 12-megapixel photo. */
const RESAMPLE_STRIP = 64;

/**
 * A picture shrunk to `tw` x `th` with a Lanczos-3 filter (lastra's `lanczosResize`), on a canvas. The source is read in strips off a
 * scratch canvas the strip's height, so the whole photo's pixels are never held at once. Halving steps and the browser's own scaling
 * were both measured softer: they kept 35 to 47% of the detail Lanczos keeps (decisions/2026-11-03-pictures-at-drawn-size.md).
 */
export function resamplePicture(img, nw, nh, tw, th, doc) {
	const scratch = doc.createElement('canvas');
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
	const pixels = lanczosResize(readRows, nw, nh, tw, th, scratch.height);
	scratch.width = 0;
	scratch.height = 0;
	const out = doc.createElement('canvas');
	out.width = tw;
	out.height = th;
	out.getContext('2d').putImageData(new ImageData(pixels, tw, th), 0, 0);
	return out;
}

function decodePicture(url, doc) {
	return new Promise((resolve, reject) => {
		const img = doc.createElement('img');
		img.onload = () => img.decode().then(() => resolve(img), () => resolve(img));
		img.onerror = reject;
		img.src = url;
	});
}

// The same photo on several slides is shrunk once per export, not once per slide: the last few results, by their picture and size.
const SHRUNK_MEMO = new Map();
const SHRUNK_MEMO_MAX = 6;

/**
 * For every picture the slide shows much smaller than its own size, a PNG `data:` URL of it at the pixels it covers, and which
 * elements to give it to. Uses are grouped by the picture's BYTES, not its address: two addresses for one photo (`a.jpg` and
 * `a.jpg?v=2`) are one picture, and the largest use decides its size, so no use is drawn from fewer pixels than it needs.
 * @param {Element} section  the live slide
 * @param {number} w  the slide's width in CSS px
 * @param {number} scale  device pixels per CSS pixel
 * @param {(url: string) => string|null|undefined} dataOf  the picture's bytes as a `data:` URL (the host's read), by its address
 * @returns {Promise<Array<{ from: string, to: string, uses: Array<{ index: number, attr: 'src'|'style' }> }>>}
 */
async function picturesAtDrawnSize(section, w, scale, dataOf) {
	const doc = section.ownerDocument;
	const byData = new Map();
	for (const use of drawnPictureUses(section, w)) {
		const data = use.url.startsWith('data:') ? use.url : dataOf(use.url);
		// A vector picture has no pixels to shrink; a picture the host could not read is the caller's to hide.
		if (!data || /^data:image\/svg/i.test(data)) continue;
		if (!byData.has(data)) byData.set(data, []);
		byData.get(data).push(use);
	}
	const out = [];
	for (const [data, uses] of byData) {
		try {
			const img = await decodePicture(data, doc);
			const nw = img.naturalWidth;
			const nh = img.naturalHeight;
			const k = Math.max(...uses.map((u) => u.scaleOf(nw, nh) ?? Number.POSITIVE_INFINITY));
			if (!Number.isFinite(k) || k <= 0) continue;
			const tw = Math.ceil(nw * k * scale);
			const th = Math.ceil(nh * k * scale);
			if (nw < tw * RESAMPLE_MIN_RATIO || nh < th * RESAMPLE_MIN_RATIO) continue;
			const key = `${tw}x${th}:${data}`;
			let to = SHRUNK_MEMO.get(key);
			if (!to) {
				const canvas = resamplePicture(img, nw, nh, tw, th, doc);
				to = canvas.toDataURL('image/png');
				canvas.width = 0;
				canvas.height = 0;
				SHRUNK_MEMO.set(key, to);
				while (SHRUNK_MEMO.size > SHRUNK_MEMO_MAX) SHRUNK_MEMO.delete(SHRUNK_MEMO.keys().next().value);
			}
			out.push({
				from: data,
				to,
				uses: uses.map(({ index, attr }) => ({ index, attr })),
			});
		} catch {
			// A picture that will not decode here is drawn as it is: never worse than before.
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
 * @param {(svg: string, drawSlide: () => HTMLCanvasElement | Promise<HTMLCanvasElement>) => Promise<HTMLCanvasElement>} [opts.settle]
 *   for an engine that decodes a picture nested in the slide's SVG only after the first draw (WebKit): waits for the pictures
 *   and draws again (the Studio's settled-canvas.js). Unset, the slide is drawn once.
 * @param {'slide'|'page'} [opts.sheet]  which rules the picture carries: 'slide' (default) only the rules that reach this
 *   slide's picture (`slideCss`), or 'page' the page's whole sheet, which the tests compare the default against
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function captureSlideCanvas(section, { scale = 1, ...opts } = {}) {
	return (await captureSlideCanvases(section, [scale], opts))[0];
}

/**
 * Photograph one slide at several sizes: a canvas per scale, each with the pixels a shot at that scale alone has. The slide is prepared
 * once and its picture drawn once per scale, which is most of a small second shot saved (an image set's thumbnails).
 * @param {Element} section
 * @param {number[]} scales  device pixels per CSS pixel, at least one
 * @param {object} [opts]  `captureSlideCanvas`'s, without `scale`
 * @returns {Promise<HTMLCanvasElement[]>}
 */
export async function captureSlideCanvases(section, scales, opts = {}) {
	const { face = 'screen', fontCss = '', toDataUri = null, onImageError = null, opaque = false, settle = null, hostFamilies = null, sheet: rulesFrom = 'slide' } = opts;
	const doc = section.ownerDocument;
	const w = section.offsetWidth || section.getBoundingClientRect().width;
	const h = section.offsetHeight || section.getBoundingClientRect().height;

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
	const { picture, top, style } = pictureOf(section, clone);
	const own = rulesFrom === 'slide' ? await slideCss(doc, picture) : null;
	const pageText = pageFontSheet(own?.css ?? pageCss(doc), fontCss, hostFamilies);
	const rawSheet = withoutFontFaces(pageText + (fontCss ? `\n${fontCss}` : ''), omit);
	const pseudos = drawnPseudos(section);
	const drawnFaces = onlyUsedFontFaces(rawSheet, facesDrawnBy(section, rawSheet, pseudos, own && { ...own, clone, cloneEls }));
	const attribute = (name) => [...picture.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name)).join('\n');
	const characters = charactersDrawn(picture.textContent, pseudos, `${replaceFontFaces(drawnFaces, () => '')}\n${attribute('style')}`, attribute);
	// The page's sheet keeps every inline face: it is what a shot falls back to, and what the tests hold the slide's sheet to.
	const sheetText = withoutUnusedRanges(drawnFaces, characters, { fetchedOnly: !own });

	// Pictures named from CSS (a background, a mask) live in the page's stylesheet or the slide's inline styles.
	// Read where an address can sit as CSS (the sheet, the clone's inline styles and its <style> elements), the places the swap
	// below writes. A spelling the literal swap cannot find (an escaped address, `url(https\3a //…)`) is swapped by its span.
	const cssAt = [addressableCss(sheetText)];
	for (const el of [clone, ...clone.querySelectorAll('[style]')]) cssAt.push(el.getAttribute('style') || '');
	for (const st of clone.querySelectorAll('style')) cssAt.push(st.textContent || '');
	let escapedAddress = false;
	for (const css of cssAt) {
		for (const sp of cssUrlSpans(css)) {
			if (!REMOTE.test(sp.value)) continue;
			note(sp.value);
			if (!css.slice(sp.from, sp.to).includes(sp.value)) escapedAddress = true;
		}
	}
	const data = toDataUri ? await inlineAll(need, toDataUri, onImageError) : new Map();
	if (!toDataUri) for (const u of need) if (onImageError) onImageError(u);
	// Each large picture at the pixels it covers, before the draw (see PICTURES AT THE SIZE THEY ARE DRAWN above). Only the elements
	// that were measured get the shrunk copy; any other use of the same picture (a mask, a pseudo-element, the stylesheet) keeps it whole.
	const shrunk = await picturesAtDrawnSize(section, w, scales[0], (u) => data.get(u));
	// A picture shrunk to one scale is the wrong one for another, so a slide that needs it takes a shot per scale.
	for (const scale of scales.slice(1)) {
		if (shrunk.length || (await picturesAtDrawnSize(section, w, scale, (u) => data.get(u))).length) {
			const canvases = [];
			// `onImageError` has already heard of each picture that could not be read.
			for (const one of scales) canvases.push(...(await captureSlideCanvases(section, [one], { ...opts, onImageError: null })));
			return canvases;
		}
	}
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
	for (const { from, to, uses } of shrunk) {
		for (const { index, attr } of uses) {
			const el = cloneEls[index];
			const v = el?.getAttribute(attr);
			if (v) el.setAttribute(attr, swapData(v, from, to));
		}
	}

	style.textContent = `${sheet}\n${ISOLATE}`;
	const xhtml = stripXmlIllegal(new XMLSerializer().serializeToString(top));
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
	// A data: URL, not a blob: one: a blob: image taints the canvas (foreignObject content is cross-origin to it), and from a file://
	// page it is cross-origin outright. The browser writes the base64 itself: a slide's SVG is megabytes, and encoding it in script
	// (a binary string, then btoa) cost more than drawing it.
	const img = new Image();
	img.src = await new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(r.result);
		r.onerror = () => reject(r.error);
		r.readAsDataURL(new Blob([svg], { type: 'image/svg+xml' }));
	});
	await img.decode();
	// The canvas's own scale, unless this engine loses a scaled shadow (SCALED SHADOWS above): then the engine draws at the target size.
	const dropsShadow = scales.some((scale) => scale !== 1) && (await scaledDrawDropsShadow());
	const drawSlideAt = (scale) => {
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
		if (dropsShadow && scale !== 1) {
			return createImageBitmap(img, { resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: 'high' }).then((bm) => {
				g.drawImage(bm, 0, 0);
				// Closed at once: a 2x slide's bitmap is about 15 MB, and `settle` can draw a slide several times. WebKit keeps
				// what drawImage needs, so the read-back below still sees the slide (checked in Mobile Safari, PR 3241).
				bm.close();
				g.getImageData(0, 0, 1, 1);
				return canvas;
			});
		}
		g.scale(canvas.width / w, canvas.height / h);
		g.drawImage(img, 0, 0, w, h);
		// THE DRAW IS DONE BEFORE THE CANVAS LEAVES. WebKit records a canvas's drawing and runs it later, and
		// `createImageBitmap(canvas)` (the Studio's encode workers) can take the canvas before that has run: it then gets
		// whatever the canvas's memory held, blank, or the previous slide when WebKit reused it. An iPhone's LibreOffice
		// file repeated slide 2's picture on every slide after it, and its PowerPoint title slide came out black. Reading
		// one pixel back makes WebKit run the drawing now (decisions/2026-11-03-pictures-at-drawn-size.md).
		g.getImageData(0, 0, 1, 1);
		return canvas;
	};
	// A host whose engine decodes a nested picture only after the first draw (WebKit) supplies `settle`, which waits for the pictures
	// and draws again; everywhere else it is one draw. `drawSlideAt` returns the canvas, or a promise of it on the bitmap path.
	const canvases = [];
	for (const scale of scales) canvases.push(await (settle ? settle(svg, () => drawSlideAt(scale)) : drawSlideAt(scale)));
	return canvases;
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
