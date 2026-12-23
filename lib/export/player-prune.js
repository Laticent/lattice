/**
 * lib/export/player-prune.js
 *
 * The used-selector CSS prune + used-family FONT prune KERNEL for the self-contained
 * `.html` player. Extracted from html-player.js so BOTH hosts share one source
 * (HARD RULE #1): the CLI emulator drives it in a headless Chromium page
 * (lattice.js › prunePlayerCssInPage), and the Studio drives the SAME kernel
 * against an offscreen full-deck iframe (docs/src/…/player-prune-browser.ts, via the
 * bundled player-prune.generated.js).
 *
 * CommonJS so it re-exports cleanly into the CJS html-player adapter AND bundles for
 * the browser with esbuild (css-tree has a `browser` build the bundler resolves). The
 * functions are pure except for the optional `css-tree` require — absent → pruning is
 * skipped and the full CSS ships (never a hard failure on a frozen artifact).
 *
 * The player inlines the WHOLE visual contract (every layout) but a given deck
 * uses a handful. Dropping the rules whose selectors match no element in the baked DOM
 * is the last size lever toward the "Minimal" tier — and the riskiest, because a
 * wrongly-dropped rule breaks a FROZEN file silently. Two guards make it safe:
 * (1) matching is AUTHORITATIVE — the host answers `isUsed` with real-DOM
 * `querySelector` against the union of all three view-DOMs, not a token heuristic;
 * (2) the host gates the result behind a computed-style diff (GATE_PROPS, below) and
 * falls back to the full CSS on any mismatch.
 */

const { makeCssRefSpans } = require('../core/css-ref-reader.js');
const { cssEscape, cssString } = require('../core/css-token-readers.js');
const { isRemoteRef } = require('../core/media-sources.js');
// The embedded faces and their descriptors are read by the one CSS tokenizer (Segno P5b): a `}` or a `;` inside a
// string or a comment does not end a face or a value.
const { cssAtRuleBlocks, cssDeclValue } = require('./css-at-rules.js');

/** The raw text of the first `<prop>:` value in `css[from, to)`, or null. */
const declText = (css, prop, from, to) => {
	const v = cssDeclValue(css, prop, from, to);
	return v ? css.slice(v.from, v.to) : null;
};

// The computed-style properties the host's prune GATE compares (full CSS vs pruned,
// across all three views + ::before/::after) — a single shared list so the CLI and
// browser gates check exactly the same surface. A diff on any of these rejects the
// CSS prune and ships the full stylesheet.
const GATE_PROPS = [
	'display', 'position', 'top', 'left', 'right', 'bottom', 'z-index', 'float',
	'color', 'background-color', 'background-image', 'background-size', 'background-position',
	'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing',
	'text-align', 'text-transform', 'text-decoration-line', 'white-space', 'vertical-align',
	'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
	'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
	'flex-grow', 'flex-shrink', 'flex-basis', 'flex-direction', 'flex-wrap',
	'grid-template-columns', 'grid-template-rows', 'gap', 'align-items', 'justify-content', 'justify-items',
	'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
	'border-top-color', 'border-radius', 'border-style', 'opacity', 'transform', 'overflow',
	'content', 'aspect-ratio', 'order', 'grid-column', 'grid-row',
	// SVG text placement. `dominant-baseline` is the only property some chart rules
	// set at all — the `… tspan` companions that keep a wrapped label centered in
	// WebKit (#2297) — so without it here a prune could drop one of those rules and
	// the gate would see no difference. `text-anchor` is its horizontal twin and
	// was unguarded for the same reason.
	'dominant-baseline', 'text-anchor',
];

// Pseudo-classes a static `querySelector` can never satisfy — stripped to the
// structural BASE before matching, so `.btn:hover` rides with `.btn` and a
// `::before` decoration rides with its subject. Structural pseudos that
// querySelector CAN evaluate (:not/:is/:where/:has/:nth-*/:first-child/:root/…)
// are deliberately NOT here — they stay in the base and get matched for real.
const DYNAMIC_PSEUDO_CLASSES = new Set([
	'hover', 'focus', 'focus-visible', 'focus-within', 'active', 'target', 'visited',
	'link', 'checked', 'enabled', 'disabled', 'indeterminate', 'default', 'required',
	'optional', 'valid', 'invalid', 'in-range', 'out-of-range', 'read-only', 'read-write',
	'placeholder-shown', 'autofill', 'user-invalid', 'user-valid', 'current', 'past', 'future',
]);

// A dynamic pseudo can also hide NESTED inside a functional pseudo-class —
// `.a:is(.b:hover)`, `.a:has(:focus-within)` — where `baseSelectorString` (which
// strips only top-level pseudos) leaves it in the base. Such a base can never match
// the static DOM (`querySelector(':is(.b:hover)')` → null), so the rule would be
// FALSE-DROPPED and the computed-style gate can't catch it (it never enters an
// interaction state). So: if the base STILL carries a dynamic pseudo, force-keep the
// rule. Zero occurrences in today's lattice.css, but frozen files exported after a
// future `:has(:hover)` lands must not silently break.
const DYNAMIC_PSEUDO_RE = new RegExp(`:(?:${[...DYNAMIC_PSEUDO_CLASSES].join('|')})(?![-\\w])`, 'i');

// Opt-in keep list for classes that only exist AFTER the player's JS runs, which the
// static DOM the prune matches against therefore never shows. Matched per SIMPLE
// selector, never as a substring — so `body` never keeps `.accent-body`, while
// `.anima-live` does keep `.anima-live.scene-controls-shown .scene-control`.
// :root / html / body match the real document via querySelector and need no entry.
//
// `.anima-live` — Anima's hydrate (docs/src/lib/anima/hydrate.ts) marks the figure it
// animates in place and mounts the live clone in a `.scene-live` stage. Every rule that
// sizes that stage and its control keys off `.anima-live` (scene.styles.css). Pruned,
// the live SVG fell back to the browser's 300x150 replaced size: a heatmap filling a
// 1152x424 chart body shrank to 300x169 the moment its motion mounted, and its labels
// with it.
//
// `.lat-code-copy` / `.lat-code-copy-btn` — a code block's copy buttons (lib/core/code-copy.mjs),
// which the player's script draws on a block marked `data-copy` after the page loads. Pruned, the
// buttons would sit unstyled in the code's top-left corner.
const PLAYER_PRUNE_SAFELIST = ['.anima-live', '.lat-code-copy', '.lat-code-copy-btn'];

// `[data-guide]` — kept only in a player that CARRIES the Guide: the caller says so with
// `opts.keepGuide`, from its own page (the `#lp-guide` switch is there). The Guide (docs/src/components/studio/guide-player.ts) stamps its preset on the shown
// section and tags the named thing's peers `.lat-guide-dim` while narration plays; every rule it
// needs is scoped `section[data-guide] …` (lib/base/base.focus.css), and none matches before Play,
// so pruned, the focus would change nothing on screen. Conditional, because a player without the
// Guide must keep exactly the sheet it had (the red team measured +546 bytes on every export when
// this sat in the list above).
const GUIDE_PRUNE_SAFELIST = ['[data-guide]'];

// The STEP rules — kept only in a player whose deck has a stepping slide (`_build`, `_focusSteps`): the
// caller says so with `opts.keepSteps`, from the page (a `section[data-step-kind]`). The player paints a
// step at runtime (lib/core/step-state.mjs `applyStepAt`): `data-step-at` / `data-build-at` on the slide,
// `.lat-built` / `.lat-focus` / `.lat-recede` on its units, the step's `data-focus-axis`. None is in the
// static DOM the prune matches against, so pruned, Present would walk the steps and nothing would change
// on screen (engineering/decisions/2026-11-09-steps-as-a-behavior.md). Conditional for the Guide's
// reason: a deck with no stepping slide keeps exactly the sheet it had.
const STEP_PRUNE_SAFELIST = ['[data-step-at]', '[data-build-at]', '.lat-built', '.lat-focus', '.lat-recede', '[data-focus-axis]'];

// The OVERFLOW WATCHER's marks — kept in a plain `.html`, whose own script (lattice.js, the in-page
// watcher) writes them on a slide only after its fonts settle: the classes `.overflow` (the geometric
// ring), `.clip-marked` (the reader's "Content clipped" pill and tab) and `.illegible`, and the
// `data-lattice-overflow-marker` level (an attribute entry also keeps its valued forms). None is in the
// static markup, and the prune probes the page at DOMContentLoaded, so whether their rules were kept
// depended on whether the watcher had run yet (the #3817 checker, 2026-12-06). The gate cannot catch it
// either: it snapshots both sheets in one pass, before or after the watcher, never across it.
const OVERFLOW_WATCH_SAFELIST = ['.overflow', '.clip-marked', '.illegible', '[data-lattice-overflow-marker]'];

// A base's simple selectors: split on combinators, commas and the parens of a functional
// pseudo (so `:where(.anima-live) p` yields `.anima-live`, not `.anima-live)`), then split
// each compound at every class / id / attribute / pseudo boundary.
// `.a.b > c[d]` → `.a`, `.b`, `c`, `[d]`.
function simpleSelectors(base) {
	return base.split(/[\s>+~,()]+/).flatMap((compound) => compound.split(/(?=[.#[:])/));
}

// The four pseudo-elements CSS 2 wrote with ONE colon. A minifier emits them that way (the
// Studio's engine bundle ships `lattice.css` minified, `::before` → `:before`), and css-tree
// parses the one-colon form as a pseudo-CLASS. Left in a base, it asks `querySelector` for
// `.x:before`, which never matches, so every `::before`/`::after` rule was pruned as unused:
// the Reading view's state markers vanished.
//
// OPT-IN (`legacyPseudoElements`). Every caller in the repo now opts in: the Reading-view fence
// (#2366), and both player prunes — the CLI's (`lattice.js` `prunePlayerCssInPage`,
// where KaTeX's one-colon rules sat in the unminified sheet) and its Studio twin
// (`player-prune-browser.ts`, whose minified sheet writes every `::before` that way). The two
// players moved together with the CLI's flat sheet (decision 2026-09-24 §8 step 4), under the
// owner's export sign-off. The default stays off for an external caller of this module.
const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);

/** A pseudo-element node; with `legacy`, the one-colon CSS 2 spelling counts too. */
function isPseudoElement(node, legacy = true) {
	return node.type === 'PseudoElementSelector' || (legacy && node.type === 'PseudoClassSelector' && LEGACY_PSEUDO_ELEMENTS.has(node.name));
}

function requireCssTree() {
	try {
		return require('css-tree');
	} catch {
		return null; // optional dep absent — pruning is skipped, full CSS ships
	}
}

/**
 * Reduce ONE css-tree Selector node to its static base string: pseudo-elements and
 * dynamic pseudo-classes removed, everything structural (classes, attributes,
 * combinators, :not/:is/:has, …) kept. Returns '' when nothing structural remains
 * (e.g. a bare `::backdrop`) — the caller treats '' as keep-on-doubt.
 */
function baseSelectorString(csstree, selector, legacy = false) {
	const clone = csstree.clone(selector);
	const drop = [];
	clone.children.forEach((node, item) => {
		if (
			isPseudoElement(node, legacy) ||
			(node.type === 'PseudoClassSelector' && DYNAMIC_PSEUDO_CLASSES.has(node.name))
		) {
			drop.push(item);
		}
	});
	for (const item of drop) clone.children.remove(item);
	// A dangling leading/trailing combinator left by the removal (rare) would make
	// an invalid selector — trim to be safe.
	return csstree.generate(clone).replace(/^[\s>+~]+|[\s>+~]+$/g, '').trim();
}

/**
 * Every distinct base selector in `css` (deduped) — the host tests each against
 * the real rendered DOM and hands back the used set for {@link prunePlayerCss}.
 * Returns [] if css-tree isn't installed (→ caller keeps the full CSS).
 *
 * `opts.legacyPseudoElements` treats one-colon `:before`/`:after`/… as pseudo-elements
 * (see LEGACY_PSEUDO_ELEMENTS for why it is opt-in).
 *
 * @param {string} css
 * @param {{ legacyPseudoElements?: boolean }} [opts]
 * @returns {string[]}
 */
function collectBaseSelectors(css, opts = {}) {
	const csstree = requireCssTree();
	if (!csstree) return [];
	const set = new Set();
	const ast = csstree.parse(css);
	csstree.walk(ast, {
		visit: 'Selector',
		enter(selector) {
			const base = baseSelectorString(csstree, selector, !!opts.legacyPseudoElements);
			if (base) set.add(base);
		},
	});
	return [...set];
}

/**
 * Drop every style rule whose selectors all match nothing. `isUsed(base)` is the
 * authoritative predicate (real-DOM `querySelector` from the host). At-rules ride
 * along: @font-face / @keyframes / @page / @layer / @import are always kept, and
 * @media / @container / @supports keep only their surviving inner rules (an emptied
 * block is dropped). A rule with several selectors keeps only the members that match.
 * css-tree absent OR any parse error → the full CSS is returned unchanged (never a
 * hard failure on a frozen artifact).
 *
 * @param {string} css
 * @param {(base: string) => boolean} isUsed
 * @param {{ safelist?: string[], alsoKeep?: string[], legacyPseudoElements?: boolean, keepGuide?: boolean, keepSteps?: boolean }} [opts]
 *   `alsoKeep`: selectors kept on top of the safelist, whichever list that is (a connector's runtime classes).
 *   `keepGuide`: the player carries the Guide, so its `[data-guide]` rules are kept.
 *   `keepSteps`: the deck has a stepping slide, so the rules a painted step needs are kept.
 * @returns {{ css: string, applied: boolean, totalRules: number, keptRules: number }}
 */
function prunePlayerCss(css, isUsed, opts = {}) {
	const csstree = requireCssTree();
	if (!csstree) return { css, applied: false, totalRules: 0, keptRules: 0 };
	const safelist = [...(opts.safelist || [...PLAYER_PRUNE_SAFELIST, ...(opts.keepGuide ? GUIDE_PRUNE_SAFELIST : []), ...(opts.keepSteps ? STEP_PRUNE_SAFELIST : [])]), ...(opts.alsoKeep || [])];
	// Safelist match is per simple selector (see simpleSelectors), never a substring —
	// so a `body` entry can't accidentally keep `.accent-body`. An ATTRIBUTE entry keeps the same
	// attribute with a value too: `[data-guide]` keeps `[data-guide="somber"]`, the rule that gives
	// somber's focus the heading ink, which the exact match stripped from every export.
	const valued = (s) => (s.startsWith('[') && s.endsWith(']') && !s.includes('=') ? `${s.slice(0, -1)}=` : null);
	const safelisted = (base) => {
		const parts = simpleSelectors(base);
		return safelist.some((s) => {
			if (base === s || parts.includes(s)) return true;
			const prefix = valued(s);
			return !!prefix && parts.some((p) => p.startsWith(prefix));
		});
	};
	const keep = (base) =>
		!base || DYNAMIC_PSEUDO_RE.test(base) || safelisted(base) || isUsed(base);
	let total = 0;
	let kept = 0;
	try {
		const ast = csstree.parse(css);
		// Pass 1 — prune selectors inside every style Rule; mark fully-dead rules.
		csstree.walk(ast, {
			visit: 'Rule',
			enter(rule, item, list) {
				if (!rule.prelude || rule.prelude.type !== 'SelectorList') return;
				// A rule INSIDE @keyframes has `from`/`to`/`50%` preludes that parse as a
				// SelectorList but are NOT document selectors — never prune them, or the
				// whole animation is silently dropped.
				if (this.atrule && /keyframes$/i.test(this.atrule.name)) return;
				total++;
				const dead = [];
				rule.prelude.children.forEach((selector, selItem) => {
					if (!keep(baseSelectorString(csstree, selector, !!opts.legacyPseudoElements))) dead.push(selItem);
				});
				const survivors = rule.prelude.children.size - dead.length;
				if (survivors === 0) {
					list.remove(item); // whole rule is dead
					return;
				}
				for (const selItem of dead) rule.prelude.children.remove(selItem);
				kept++;
			},
		});
		// Pass 2 — drop at-rule blocks (@media/@container/@supports) emptied by pass 1.
		csstree.walk(ast, {
			visit: 'Atrule',
			enter(atrule, item, list) {
				if (atrule.block?.children.isEmpty) list.remove(item);
			},
		});
		return { css: csstree.generate(ast), applied: true, totalRules: total, keptRules: kept };
	} catch {
		return { css, applied: false, totalRules: total, keptRules: kept };
	}
}

/** Normalize a CSS font-family token for comparison: strip quotes + trim. */
function normalizeFamily(name) {
	return String(name).trim().replace(/^["']|["']$/g, '').trim();
}

/**
 * Drop the embedded `@font-face` faces whose family the deck never uses. The player
 * embeds the WHOLE type stack (display serif, body sans, mono, AND the two `sketch`
 * hand faces) regardless of the deck; a boardroom deck ships the ~267 KB sketch pair
 * for nothing. `usedFamilies` is authoritative — the host collects it from the real
 * render (every face the browser actually loaded, UNION every family named in an
 * element's computed `font-family`), so a deck that genuinely uses `sketch` keeps
 * Caveat + Shantell; a deck that doesn't, drops them. Family-level by design: if a
 * family is used at all, ALL its weights/italics ride along (no weight surprise).
 *
 * SAFETY: keep-on-doubt everywhere. A face whose family can't be parsed is kept; an
 * EMPTY `usedFamilies` (detection failed) keeps everything (never strand a deck with
 * no fonts). Returns { css, applied, total, kept }.
 *
 * @param {string} fontCss  the `#lattice-embedded-fonts` block body (@font-face rules)
 * @param {Set<string>|string[]} usedFamilies  normalized family names actually used
 */
function prunePlayerFontFaces(fontCss, usedFamilies) {
	// Case-folded compare: CSS family matching is ASCII case-insensitive, so a theme
	// that authors a family in non-canonical case must still match its face.
	const fold = (s) => normalizeFamily(s).toLowerCase();
	const used = new Set([...usedFamilies].map(fold));
	if (used.size === 0) return { css: fontCss, applied: false, total: 0, kept: 0 };
	const faces = cssAtRuleBlocks(fontCss, 'font-face');
	if (faces.length === 0) return { css: fontCss, applied: false, total: 0, kept: 0 };
	let kept = 0;
	const out = faces
		.filter(([from, to]) => {
			const family = declText(fontCss, 'font-family', from, to);
			if (family == null || !family) return true; // unparseable family → keep (never drop on doubt)
			const keep = used.has(fold(family));
			if (keep) kept++;
			return keep;
		})
		.map(([from, to]) => fontCss.slice(from, to))
		.join('');
	// If nothing would be dropped, report not-applied (no rewrite needed). And if
	// NOTHING matched (kept 0) — a used-set that names no embedded family — treat it
	// as a detection failure and keep every face, never strand the deck fontless.
	if (kept === faces.length || kept === 0) return { css: fontCss, applied: false, total: faces.length, kept };
	return { css: out, applied: true, total: faces.length, kept };
}

/**
 * The `<style>` ids that are NOT the deck stylesheet, so the CSS prune never picks one as its
 * target by size: the dark block (player-core.mjs `darkStyle`), which can outweigh the deck
 * sheet, and the hoisted-asset block (player-assets.mjs), which can outweigh it many times
 * over. Shared by both prune hosts (lattice.js and the Studio's player-prune-browser.ts).
 */
const PRUNE_SKIP_STYLE_IDS = ['lattice-dual-mode', 'lp-assets'];

/** Is this `<style>` (by its attribute text, or its id) one the CSS prune must not target? */
function isPruneSkippedStyle(attrsOrId) {
	const text = String(attrsOrId || '');
	const id = text.match(/\bid\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? text.trim();
	return PRUNE_SKIP_STYLE_IDS.includes(id);
}

const WEIGHT_KEYWORDS = { normal: 400, bold: 700 };

/** `body` without the declaration `decl` (a `cssDeclValue` record) and the one `;` after it. */
function withoutDecl(body, decl) {
	if (!decl) return body;
	const end = body[decl.to] === ';' ? decl.to + 1 : decl.to;
	return body.slice(0, decl.declFrom) + body.slice(end);
}

/**
 * Every font weight the document's CSS names as a literal: `font-weight: 600`, a `font:`
 * shorthand's weight, and any custom property whose name says weight (`--heading-weight: 600`),
 * which is how a theme usually sets one. An over-approximation on purpose: it catches weights
 * that apply only in a state the browser pass never enters (`:hover`, an open panel).
 */
function literalFontWeights(css) {
	const out = new Set();
	const text = String(css || '');
	for (const m of text.matchAll(/font-weight\s*:\s*(\d{1,4}|normal|bold)\b/gi)) out.add(WEIGHT_KEYWORDS[m[1].toLowerCase()] ?? Number(m[1]));
	for (const m of text.matchAll(/--[\w-]*weight[\w-]*\s*:\s*(\d{1,4})\b/gi)) out.add(Number(m[1]));
	for (const m of text.matchAll(/(?:^|[;{\s])font\s*:([^;}]*)/gi)) {
		for (const w of m[1].matchAll(/(?:^|\s)([1-9]\d{2})(?=\s)/g)) out.add(Number(w[1]));
	}
	return out;
}

/**
 * The case-folded families that `@font-face` rules in `css` declare. The font merge must leave
 * these families alone when they are declared OUTSIDE the embedded-font block: a face elsewhere
 * that names one exact weight outranks a merged range in Chromium's matching, and if that face
 * cannot load, the text falls back to the system font. Measured on the Studio's Webpage export,
 * which carries a second, relative-URL set of the bundled faces that errors under `file://`.
 */
function fontFaceFamilies(css) {
	const out = new Set();
	const text = String(css || '');
	for (const [from, to] of cssAtRuleBlocks(text, 'font-face')) {
		const fam = declText(text, 'font-family', from, to);
		if (fam) out.add(normalizeFamily(fam).toLowerCase());
	}
	return out;
}

/**
 * Declare an identical font FILE once instead of once per weight.
 *
 * The bundled faces ship several weights as the same file (`assets/fonts/outfit-500.woff2` and
 * `outfit-600.woff2` are byte-identical: one variable font), and the embedded-font block wrote
 * one `@font-face`, with the whole file, per weight. On the 120-slide gallery deck that was
 * about 190 KB of repeated font bytes (decisions/2026-10-16-player-as-library-audit.md §3).
 *
 * A run of faces that share a family, a style, a source and every other descriptor, and that
 * sit next to each other in the family's weight order, becomes ONE face with a weight RANGE
 * (`font-weight: 500 600`). For every weight the faces DECLARE, and for every weight outside
 * the run, the browser picks and renders exactly what it did before. CSS Fonts 4 matches a
 * range by its nearest end, and clamps the variation axis to the range, as it clamped it to
 * the single value before.
 *
 * The one difference is a weight STRICTLY INSIDE the run that no face declares. Before, 550
 * snapped to the 600 face; inside a range it renders at 550. So a run merges only when no
 * weight the document uses falls strictly inside it undeclared. `used` is what the prune host
 * measured (every element's computed weight, by family, in all three views) plus
 * `literalFontWeights` over every stylesheet. Keep-on-doubt: with no measurement, nothing
 * merges, and a face whose weight is not one plain number is never merged.
 *
 * @param {string} fontCss  the `#lattice-embedded-fonts` block body (@font-face rules)
 * A family that another stylesheet also declares (`used.foreign`, from `fontFaceFamilies`) is never
 * merged: a face there can outrank the merged range (see `fontFaceFamilies`).
 *
 * @param {{ byFamily?: Map<string, Iterable<number>>|Record<string, number[]>, any?: Iterable<number>, foreign?: Iterable<string> }} used
 *        weights by case-folded family, weights that may apply to any family, and the families
 *        declared by `@font-face` rules outside this block
 * @returns {{ css: string, applied: boolean, merged: number }}  `merged` = faces removed
 */
function mergeIdenticalFontFaces(fontCss, used) {
	const none = { css: fontCss, applied: false, merged: 0 };
	const byFamily = used?.byFamily instanceof Map ? used.byFamily : new Map(Object.entries(used?.byFamily || {}));
	if (!byFamily.size) return none;
	const fold = (s) => normalizeFamily(s).toLowerCase();
	const anyWeights = [...(used?.any || [])];
	const foreign = new Set([...(used?.foreign || [])].map((f) => String(f).toLowerCase()));
	const faces = [];
	for (const [from, to, open] of cssAtRuleBlocks(fontCss, 'font-face')) {
		const body = fontCss.slice(open + 1, to - 1);
		const fam = declText(body, 'font-family');
		const wt = cssDeclValue(body, 'font-weight');
		const st = declText(body, 'font-style');
		// No descriptor means `normal`, but such a face is never merged: the rewrite has no
		// descriptor to widen, and dropping its run-mates would leave their weights synthesized.
		const weightText = wt ? body.slice(wt.from, wt.to).trim().toLowerCase() : '';
		const weight = WEIGHT_KEYWORDS[weightText] ?? (/^\d{1,4}$/.test(weightText) ? Number(weightText) : NaN);
		faces.push({
			start: from,
			end: to,
			text: fontCss.slice(from, to),
			family: fam ? fold(fam) : null,
			style: st ? st.trim().toLowerCase() : 'normal',
			weight,
			// Everything but the weight: two faces merge only if all of it is identical.
			rest: withoutDecl(body, wt).trim(),
		});
	}
	const drop = new Set();
	const replace = new Map();
	const groups = new Map();
	for (const f of faces) {
		if (!f.family) continue;
		const k = `${f.family}|${f.style}`;
		if (!groups.has(k)) groups.set(k, []);
		groups.get(k).push(f);
	}
	for (const group of groups.values()) {
		if (foreign.has(group[0].family)) continue;
		if (group.some((f) => !Number.isFinite(f.weight))) continue;
		// Two faces at one weight (a `unicode-range` split, say) are one combined face to the
		// browser; widening only one of them would split what it can match. Leave the family alone.
		if (new Set(group.map((f) => f.weight)).size !== group.length) continue;
		const sorted = [...group].sort((a, b) => a.weight - b.weight);
		const usedHere = [...(byFamily.get(sorted[0].family) || []), ...anyWeights];
		for (let i = 0; i < sorted.length; ) {
			let j = i;
			while (j + 1 < sorted.length && sorted[j + 1].rest === sorted[i].rest) j++;
			const run = sorted.slice(i, j + 1);
			i = j + 1;
			if (run.length < 2) continue;
			const lo = run[0].weight;
			const hi = run[run.length - 1].weight;
			const declared = new Set(run.map((f) => f.weight));
			if (usedHere.some((w) => w > lo && w < hi && !declared.has(w))) continue;
			const first = run.reduce((a, b) => (a.start < b.start ? a : b));
			replace.set(first, first.text.replace(/font-weight\s*:\s*[^;}]+/i, `font-weight:${lo} ${hi}`));
			for (const f of run) if (f !== first) drop.add(f);
		}
	}
	if (!drop.size) return none;
	let out = '';
	let last = 0;
	for (const f of faces) {
		out += fontCss.slice(last, f.start);
		if (!drop.has(f)) out += replace.get(f) ?? f.text;
		last = f.end;
	}
	out += fontCss.slice(last);
	return { css: out, applied: true, merged: drop.size };
}

// At-rules a FENCED sheet must not carry into a document it shares with an app. A selector
// fence reaches style rules only; these live in the WHOLE document's namespace or reach
// outside it, so each one is dropped, never passed through. Found by red team, 2026-09-25,
// each observed in Chromium 131 against the real kernel:
//   @font-face           a deck face named like an app family takes over the app's text, and
//                        per-glyph `unicode-range` sources beacon which characters it draws
//   @keyframes           a deck `@keyframes spin` replaces the app's own; its url()s fetch
//   @property            registers an app custom property with a deck `initial-value`
//   @counter-style, @font-feature-values   the same global-name shape
//   @layer               a statement would declare layer names in the app's cascade (HARD
//                        RULE #26: engine CSS layers nothing); a BLOCK is unwrapped instead,
//                        so an author's layered rules survive, fenced
//   @import @page @charset @namespace      fetch, or apply to the whole document
// What a chart loses is motion and deck-only faces: a figure keeps its paint and falls back to
// the app's own copy of the family where the app has one (the site self-hosts the deck faces).
const SCOPED_DROP_ATRULES = new Set([
	'font-face', 'keyframes', '-webkit-keyframes', 'property', 'counter-style', 'font-feature-values',
	'layer', 'import', 'page', 'charset', 'namespace',
	// Document-wide at-rules that name or change something outside the deck's own content: in the Studio's top-level
	// document, `@view-transition` took over the app's own navigation (the #4485 red team on Read · Article).
	'view-transition', 'position-try', 'font-palette-values', 'function', 'custom-media',
]);

// A declaration that names a REMOTE resource. The Studio's top-level document carries no
// subresource CSP (the preview iframe and every export do, lib/core/subresource-csp.mjs), so in
// this sheet a deck `url()` would fetch from the app's origin the moment the view opens.
// The value is read with `cssRefSpans` (lib/core/css-ref-reader.js), the reader the scanner and the
// exports share, so every spelling the browser fetches is one found here: an escaped `u\72l(` or
// `\75rl(`, a `url("…")` with a `)` in it, an `image-set()` string. Each `url()` target and each
// string is judged whole by `isRemoteRef` (lib/core/media-sources.js), the kernel every refusal
// uses, which reads the address the way the URL parser does (a tab inside the scheme, a `\\host`
// that a browser reads as `//host`). Judged as text, the engine's own mark tokens would fall,
// because a `data:image/svg+xml` url carries `xmlns='http://www.w3.org/…'` inside it. `data:`,
// fragment and relative urls (same-origin) survive.
//
// Until Segno R4 this was a regex on a literal `url\(`, so `u\72l(https://…)` survived the prune
// (frozen in tools/segno-legacy/names-remote-resource.js; test/unit/export/rehost-remote-ref.test.js).
// Each `url()` target, and each string the browser reads as an address (inside `image-set()`, or the
// string a `url(` holds when its `)` does not follow it, `url("…" crossorigin(anonymous))`: the
// reader's `imageSet` and `urlArg` facts), is remote when `isRemoteRef` says so, any scheme
// included: `chrome-extension://` probes a reader's extensions, and the desktop app's `asset://`
// and `tauri://` fetch.
//
// Any OTHER string is text until something fetches it (`@import`, a custom property an image reads
// through `var()`), and `isRemoteRef` calls every unknown scheme remote, which is right for an
// address and wrong for prose: `content:"File: "` must stay. Such a string is dropped when it reads
// as `scheme://…` or `//…`, the regex's own rule, after the URL parser's own normalization (a tab or
// newline removed, a `\` read as `/`). It is also judged as WRITTEN, escapes and all, as
// remote-ref.js `cssReplacements` does: Firefox's preloader reads an `@import` string before CSS
// decodes it. A lone `"\\"` reads as `//` with no host after it, and stays.
const cssRefSpans = makeCssRefSpans(require('../core/css-tokens.js').cssParser, { cssEscape, cssString }, { imageSet: require('../core/css-image-set-block.js').imageSetBlock, urlArg: true });
function namesRemoteResource(valueText) {
	for (const sp of cssRefSpans(valueText)) {
		if (sp.selector) continue;
		if (sp.kind === 'url' || sp.imageSet || sp.urlArg) {
			if (isRemoteRef(sp.value)) return true;
			if (sp.kind === 'url') continue;
		}
		// The string as written: from after its quote to before its closing quote, when it has one.
		const body = valueText.slice(sp.from + 1, sp.to);
		const raw = body.length && body[body.length - 1] === valueText[sp.from] ? body.slice(0, -1) : body;
		if (textNamesAddress(sp.value) || textNamesAddress(raw)) return true;
	}
	return false;
}
// biome-ignore lint/suspicious/noControlCharactersInRegex: the URL parser strips leading C0 controls and spaces, and so does this
const NETWORK_PATH = /^[\x00-\x20]*(?:[a-z][a-z0-9+.-]*:)?\/\/[^/\s]/i;
/** Does a string read as `scheme://…` or `//…` as written (the regex's rule, so nothing it dropped is
 *  kept), or as `scheme://host…` or `//host…` once the URL parser has normalized it? */
const textNamesAddress = (v) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(v.trim()) || NETWORK_PATH.test(v.replace(/[\t\n\r]/g, '').replace(/\\/g, '/'));

// An at-rule's name as the browser reads it: css-tree keeps it as written, and `@\70roperty` IS
// `@property` (it registered an app custom property past the drop list; red team, 2026-11-04).
function decodedName(name) {
	let out = '';
	for (let k = 0; k < name.length; ) {
		if (name[k] === '\\') {
			const [d, next] = cssEscape(name, k);
			out += d;
			k = next;
		} else out += name[k++];
	}
	return out.toLowerCase();
}

/**
 * The deck stylesheet for slide content re-hosted inside ANOTHER app's document: pruned to
 * the rules the content uses, then fenced so no deck rule can reach the app around it. Built
 * for the Studio's Reading view, which renders Read · Article in the app's top-level document
 * on purpose (reader-mode tools read only the top level), and so cannot take the player's
 * whole-document sheet (engineering/decisions/2026-09-24-one-style-delivery-spine.md §7 fork
 * 2, §8 step 3).
 *
 * - `css` is the engine's FLAT pack with the `article.lattice > ` wrapper already unwrapped
 *   (`unwrapFlatSheet`, lib/export/unwrap-flat-sheet.mjs).
 * - Named definitions (`@font-face`, `@keyframes`, `@property`, …) and any declaration naming
 *   a remote resource are DROPPED, because no selector fence can hold them: see
 *   SCOPED_DROP_ATRULES and `namesRemoteResource` above for what each one did when it was let through.
 * - `isUsed(base)` is the host's authoritative match against the content's real DOM, as for
 *   `prunePlayerCss`.
 * - Every selector S becomes `:where(<root>) S:where(<within>, <within> *)`: its subject must
 *   sit inside the article root AND be a figure or inside one, so the app's prose and chrome
 *   match nothing. Both wrappers are `:where()`, so no rule's specificity moves.
 * - `:root` becomes `<within>` (a class, so the same (0,1,0)): the palette tokens land on each
 *   figure, not on the app's `<html>`, and the app's prose keeps the app's own colors.
 * - Each figure gets the deck's body ink (`color:var(--text-body)`, as the player's article
 *   root sets it), and `opts.colorScheme` pins `color-scheme` on it, so the pack's
 *   `light-dark()` resolves to the deck's mode rather than the app's.
 *
 * WHY NOT `@scope`. It was the first draft, and it cannot work here: inside `@scope (R)` a
 * selector with no `:scope` in it is read as a DESCENDANT of R, so the re-host arms, which
 * all start at the figure (`figure.chart-frame .chart-status`), could never match with the
 * figure as R. Measured in Chromium 131: every chart painted black.
 *
 * FAILS CLOSED. The player's prune falls back to the FULL sheet on any doubt, which is right
 * for a standalone file. Here the full sheet would be ~0.8 MB of unfenced deck CSS inside the
 * app, so any failure returns `applied: false` and an empty sheet: the figures lose their
 * paint (what this view shipped before), and the app is never restyled.
 *
 * @param {string} css
 * @param {(base: string) => boolean} isUsed
 * @param {{ root: string, within: string, colorScheme?: 'light'|'dark', safelist?: string[] }} opts
 * @returns {{ css: string, applied: boolean, totalRules: number, keptRules: number }}
 */
function scopeReHostedCss(css, isUsed, opts) {
	const none = { css: '', applied: false, totalRules: 0, keptRules: 0 };
	const csstree = requireCssTree();
	if (!csstree || !opts?.root || !opts.within) return none;
	const pruned = prunePlayerCss(css, isUsed, { ...opts, legacyPseudoElements: true });
	if (!pruned.applied) return none;
	try {
		const prefix = csstree.parse(`:where(${opts.root}) x`, { context: 'selector' }).children;
		const suffix = csstree.parse(`:where(${opts.within}, ${opts.within} *)`, { context: 'selector' }).children.first;
		const withinNodes = csstree.parse(opts.within, { context: 'selector' }).children;
		const ast = csstree.parse(pruned.css);
		csstree.walk(ast, {
			visit: 'Rule',
			enter(rule) {
				if (!rule.prelude || rule.prelude.type !== 'SelectorList') return;
				if (this.atrule && /keyframes$/.test(decodedName(this.atrule.name))) return;
				rule.prelude.children.forEach((selector) => {
					const kids = selector.children;
					// `:root` → the figure. Only a TOP-LEVEL `:root` compound: one nested in
					// `:is()`/`:not()` keeps its meaning and simply matches nothing here.
					kids.forEach((node, item) => {
						if (node.type === 'PseudoClassSelector' && node.name === 'root') {
							withinNodes.forEach((w) => {
								kids.insert(kids.createItem(csstree.clone(w)), item);
							});
							kids.remove(item);
						}
					});
					// The suffix goes on the SUBJECT compound, before its FIRST pseudo-element:
					// nothing but a pseudo-element's own user-action pseudo-classes may follow one,
					// so `.x::-webkit-scrollbar-thumb:hover` fenced after the `:hover` would be an
					// invalid selector, and in a list it would void its neighbors with it.
					let at = null;
					for (let it = kids.tail; it && it.data.type !== 'Combinator'; it = it.prev) {
						if (isPseudoElement(it.data)) at = it;
					}
					const s = kids.createItem(csstree.clone(suffix));
					if (at) kids.insert(s, at);
					else kids.append(s);
					// The prefix: `:where(<root>)` and a descendant combinator, in front.
					const head = kids.head;
					prefix.forEach((node) => {
						if (node.type === 'TypeSelector' && node.name === 'x') return;
						kids.insert(kids.createItem(csstree.clone(node)), head);
					});
				});
			},
		});
		// A nested rule css-tree cannot parse (`.a{.b{…}}`, `.a{+ p{…}}`: relaxed nesting, with no `&`)
		// is kept as a RAW node in its parent's block, so neither the fence nor the drop below can see it,
		// and every browser applies it: `+ p` would reach the app's prose after the figure, and its
		// `url()` would fetch. No tracked sheet has one, so it is dropped (red team, 2026-11-04).
		csstree.walk(ast, {
			visit: 'Block',
			enter(block) {
				block.children.forEach((node, item) => {
					if (node.type === 'Raw') block.children.remove(item);
				});
			},
		});
		// Drop every declaration naming a remote resource, wherever it sits.
		csstree.walk(ast, {
			visit: 'Declaration',
			enter(decl, item, list) {
				if (list && namesRemoteResource(csstree.generate(decl.value))) list.remove(item);
			},
		});
		// Drop the global-namespace at-rules at ANY depth (an `@keyframes` inside `@media` is
		// still document-global). A `@layer` BLOCK is unwrapped rather than dropped: its rules
		// are style rules the fence already holds, and only the layer name is global.
		csstree.walk(ast, {
			visit: 'Atrule',
			leave(atrule, item, list) {
				if (!list) return;
				const name = decodedName(atrule.name);
				if (name === 'layer' && atrule.block) {
					atrule.block.children.forEach((child) => {
						list.insert(list.createItem(child), item);
					});
					list.remove(item);
				} else if (SCOPED_DROP_ATRULES.has(name)) list.remove(item);
			},
		});
		const rules = [];
		ast.children.forEach((node) => {
			rules.push(csstree.generate(node));
		});
		// The figure's BASE: the deck's body ink (the player's article root sets the same
		// `color:var(--text-body)`, and a slide gets it from the theme), so chart text inherits
		// the deck's ink and not the app's prose color. And the deck's `color-scheme`.
		const mode = opts.colorScheme === 'dark' || opts.colorScheme === 'light' ? `;color-scheme:${opts.colorScheme}` : '';
		const scheme = `:where(${opts.root}) ${opts.within}{color:var(--text-body)${mode}}`;
		return {
			css: scheme + rules.join(''),
			applied: true,
			totalRules: pruned.totalRules,
			keptRules: pruned.keptRules,
		};
	} catch {
		return none;
	}
}

// ── the ORCHESTRATION both hosts run (decisions/2026-10-16-player-as-library-audit.md §11) ──
//
// Until 2026-10-16 the steps below were written twice by hand: once in `lattice.js`
// (`prunePlayerCssInPage`, a puppeteer page) and once in the Studio
// (`player-prune-browser.ts`, an offscreen iframe). Every packer feature would have landed
// twice. Now each host supplies only a PAGE, and this function owns the rest.
//
// The page capability is `openPage(html) → Promise<{ run(probe, arg), close() } | null>`.
// `run` executes one of the PROBES below inside the page holding the player, and resolves to
// what it returns. A probe is written to survive being shipped to a page as TEXT (puppeteer's
// `page.evaluate` serializes it), so it reads nothing from this module's scope: everything it
// needs arrives in `arg`, and its second parameter is the document, which defaults to the
// page's own. The Studio calls the probe in-process and passes the iframe's document; the CLI
// lets the default stand. `null` from `openPage` means the page never became usable, and the
// full player ships.

/** The player's three views, in the order every probe cycles them. */
const PLAYER_VIEWS = ['present', 'read-slides', 'read-article'];

/**
 * What a CONNECTOR declares so the prune can work on its document (decisions/2026-10-16-player-as-library-audit.md
 * §10 point 1, §11.3). Plain data, so it crosses into a page as JSON:
 *
 *   `root`       — the elements the computed-style gate snapshots (`<root> *`), and lays out to
 *                  make lazy fonts load.
 *   `states`     — the STATE DRIVER: each state is a list of `[selector, attribute, value]` writes
 *                  applied in order to every match (`value: null` removes the attribute; the
 *                  attribute `+class` / `-class` adds or removes one class). Each state starts
 *                  from the page as loaded, never from the state before it. The probes match selectors and run the
 *                  gate in every state; a rule that matters only in a state nobody declares is
 *                  invisible to both, so the connector must declare the state or safelist the class.
 *   `reset`      — writes applied (from the page as loaded) when the probes finish.
 *   `fontBlockId`— the `<style>` id of the embedded font faces (the font prune's target).
 *   `minSheetChars` — below this, the deck sheet is too small to be worth a prune.
 *   `freezeMotion` — disable transitions and animations while the probes drive states, so no
 *                  snapshot catches a value mid-flight. Off for the Lattice player, whose states
 *                  switch only the view and whose gate has always passed without it; a connector
 *                  whose runtime classes carry transitions (reveal.js) needs it.
 *   `safelist`   — selectors the CSS prune keeps whatever the page shows (runtime-only classes).
 *   `alsoKeep`   — selectors kept on top of the default safelist rather than in place of it.
 *   `skipStyleIds` — `<style>` ids that are never the prune's target.
 *
 * Every field defaults to the Lattice player's own declaration, below.
 */
const LATTICE_CONNECTOR = {
	root: '#lp-app',
	states: PLAYER_VIEWS.map((v) => [['#lp-app', 'data-lp-view', v]]),
	reset: [['#lp-app', 'data-lp-view', 'present']],
	fontBlockId: 'lattice-embedded-fonts',
	minSheetChars: 50000,
	freezeMotion: false,
};

/**
 * The plain `.html` page: one view and no player runtime, so the prune runs with a connector that names the
 * page itself and no view states (engineering/decisions/2026-12-05-css-architecture.md §10 item 5). Its
 * in-page overflow watcher marks slides after load, so its marks are kept whatever the probe saw.
 */
const PLAIN_PAGE_CONNECTOR = { root: 'body', states: [[]], reset: [], alsoKeep: OVERFLOW_WATCH_SAFELIST };

/**
 * PROBE: which families does the deck use, and at which computed weights? Visits every declared
 * state and forces layout so each face the document needs loads (fonts load lazily). A family
 * counts as USED when a face LOADED or any element's resolved `font-family` names it, so a deck
 * that applies the sketch hand keeps Caveat and Shantell. Weights are read per family, from
 * elements and their `::before`/`::after`, for the identical-file merge's guard.
 */
async function probeFontUse(arg, doc = document) {
	const win = doc.defaultView;
	// The state driver (LATTICE_CONNECTOR). Every state starts from the page AS LOADED: the first
	// call records each attribute any declared write touches, and each state restores them before
	// its own writes, so states are independent of their order and the gate's two passes see the
	// same DOM. Repeated in each probe because a probe must survive being shipped as text.
	const touched = [];
	for (const ops of [...(arg.states || []), arg.reset || []]) {
		for (const [sel, attr] of ops) {
			const name = attr === '+class' || attr === '-class' ? 'class' : attr;
			for (const el of doc.querySelectorAll(sel)) if (!touched.some((t) => t.el === el && t.name === name)) touched.push({ el, name, value: el.getAttribute(name) });
		}
	}
	// `freezeMotion`: while the probes drive states, nothing transitions or animates, so a
	// snapshot never catches a value mid-flight (a reveal.js fragment fading back out after a
	// probe toggled it; §11.3). Removed again before the probe returns.
	const freeze = arg.freezeMotion ? doc.head.appendChild(doc.createElement('style')) : null;
	if (freeze) freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
	const apply = (ops) => {
		for (const t of touched) t.value === null ? t.el.removeAttribute(t.name) : t.el.setAttribute(t.name, t.value);
		for (const [sel, attr, value] of ops) {
			for (const el of doc.querySelectorAll(sel)) {
				if (attr === '+class') el.classList.add(value);
				else if (attr === '-class') el.classList.remove(value);
				else if (value === null) el.removeAttribute(attr);
				else el.setAttribute(attr, value);
			}
		}
	};
	for (const state of arg.states) {
		apply(state);
		for (const el of doc.querySelectorAll(`:is(${arg.root}) *`)) el.getBoundingClientRect();
		try {
			await doc.fonts.ready;
		} catch {
			/* fonts not ready this cycle: the loaded-status and computed-family nets below still
			   run; worst case fewer faces are marked used and MORE are kept, never fewer */
		}
	}
	const strip = (s) => String(s).trim().replace(/^["']|["']$/g, '');
	const fams = new Set();
	const weights = {};
	const note = (el, pseudo) => {
		const cs = win.getComputedStyle(el, pseudo);
		const w = Number(cs.fontWeight);
		for (const part of (cs.fontFamily || '').split(',')) {
			const fam = strip(part);
			if (!fam) continue;
			if (!pseudo) fams.add(fam);
			const key = fam.toLowerCase();
			if (Number.isFinite(w)) (weights[key] ||= []).push(w);
		}
	};
	for (const state of arg.states) {
		apply(state);
		for (const el of doc.querySelectorAll('*')) for (const pseudo of [null, '::before', '::after']) note(el, pseudo);
	}
	for (const f of doc.fonts) if (f.status === 'loaded') fams.add(strip(f.family));
	apply(arg.reset);
	freeze?.remove();
	for (const k of Object.keys(weights)) weights[k] = [...new Set(weights[k])];
	return { families: [...fams], weights };
}

/**
 * PROBE: which base selectors match the real DOM? Authoritative `querySelector` over the
 * document as loaded (the Lattice player carries all three view-DOMs inline). A selector
 * `querySelector` rejects is KEPT. Also reports whether the page carries the Lattice player's
 * Guide (its switch sits in the bar), whose focus rules match nothing until Play.
 */
function probeUsedSelectors(arg, doc = document) {
	// The state driver (LATTICE_CONNECTOR). Every state starts from the page AS LOADED: the first
	// call records each attribute any declared write touches, and each state restores them before
	// its own writes, so states are independent of their order and the gate's two passes see the
	// same DOM. Repeated in each probe because a probe must survive being shipped as text.
	const touched = [];
	for (const ops of [...(arg.states || []), arg.reset || []]) {
		for (const [sel, attr] of ops) {
			const name = attr === '+class' || attr === '-class' ? 'class' : attr;
			for (const el of doc.querySelectorAll(sel)) if (!touched.some((t) => t.el === el && t.name === name)) touched.push({ el, name, value: el.getAttribute(name) });
		}
	}
	// `freezeMotion`: while the probes drive states, nothing transitions or animates, so a
	// snapshot never catches a value mid-flight (a reveal.js fragment fading back out after a
	// probe toggled it; §11.3). Removed again before the probe returns.
	const freeze = arg.freezeMotion ? doc.head.appendChild(doc.createElement('style')) : null;
	if (freeze) freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
	const apply = (ops) => {
		for (const t of touched) t.value === null ? t.el.removeAttribute(t.name) : t.el.setAttribute(t.name, t.value);
		for (const [sel, attr, value] of ops) {
			for (const el of doc.querySelectorAll(sel)) {
				if (attr === '+class') el.classList.add(value);
				else if (attr === '-class') el.classList.remove(value);
				else if (value === null) el.removeAttribute(attr);
				else el.setAttribute(attr, value);
			}
		}
	};
	const used = new Set();
	const match = () => {
		for (const s of arg.selectors) {
			if (used.has(s)) continue;
			try {
				if (doc.querySelector(s)) used.add(s);
			} catch {
				used.add(s);
			}
		}
	};
	match();
	// And in every declared state, so a rule that matches only once the connector's runtime has
	// flipped a class (a reveal.js fragment's `visible`) is kept. The Lattice player's states only
	// switch `#lp-app`'s view, which no deck rule reads, so its kept set is unchanged.
	for (const state of arg.states || []) {
		apply(state);
		match();
	}
	apply(arg.reset || []);
	freeze?.remove();
	return { used: [...used], keepGuide: !!doc.querySelector('body > #lp-bar > #lp-guide'), keepSteps: !!doc.querySelector('section[data-step-kind]') };
}

/**
 * PROBE: the computed-style GATE. Snapshots `arg.props` for every element under `arg.root` and its
 * `::before`/`::after` in every declared state, swaps the deck stylesheet (the largest `<style>`
 * that is neither the font block nor a skipped id) for the pruned text, snapshots again, and
 * restores it. True only when every state is identical.
 */
function probeGate(arg, doc = document) {
	const win = doc.defaultView;
	// The state driver (LATTICE_CONNECTOR). Every state starts from the page AS LOADED: the first
	// call records each attribute any declared write touches, and each state restores them before
	// its own writes, so states are independent of their order and the gate's two passes see the
	// same DOM. Repeated in each probe because a probe must survive being shipped as text.
	const touched = [];
	for (const ops of [...(arg.states || []), arg.reset || []]) {
		for (const [sel, attr] of ops) {
			const name = attr === '+class' || attr === '-class' ? 'class' : attr;
			for (const el of doc.querySelectorAll(sel)) if (!touched.some((t) => t.el === el && t.name === name)) touched.push({ el, name, value: el.getAttribute(name) });
		}
	}
	// `freezeMotion`: while the probes drive states, nothing transitions or animates, so a
	// snapshot never catches a value mid-flight (a reveal.js fragment fading back out after a
	// probe toggled it; §11.3). Removed again before the probe returns.
	const freeze = arg.freezeMotion ? doc.head.appendChild(doc.createElement('style')) : null;
	if (freeze) freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
	const apply = (ops) => {
		for (const t of touched) t.value === null ? t.el.removeAttribute(t.name) : t.el.setAttribute(t.name, t.value);
		for (const [sel, attr, value] of ops) {
			for (const el of doc.querySelectorAll(sel)) {
				if (attr === '+class') el.classList.add(value);
				else if (attr === '-class') el.classList.remove(value);
				else if (value === null) el.removeAttribute(attr);
				else el.setAttribute(attr, value);
			}
		}
	};
	const styleEl = [...doc.querySelectorAll('style')]
		.filter((s) => s !== freeze && s.id !== arg.fontBlockId && !arg.skip.includes(s.id))
		.sort((a, b) => (b.textContent || '').length - (a.textContent || '').length)[0];
	if (!styleEl) {
		freeze?.remove();
		return false;
	}
	// A root that matches nothing makes every snapshot empty, and two empty snapshots are equal:
	// the gate would pass while checking nothing. Measured on a reveal.js export run under the
	// Lattice declaration (`#lp-app`): it "passed" and dropped 300 of 373 rules, and every slide
	// rendered differently (§11.3). No elements, no verdict; and no declared state, no verdict.
	if (!doc.querySelector(`:is(${arg.root}) *`) || !arg.states?.length) {
		freeze?.remove();
		return false;
	}
	// A LONG VALUE IS SNAPSHOTTED BY ITS NUMBER. `background-image` on a photo panel is the photo itself, a
	// `url("data:…")` of megabytes, and every snapshot held every one of them: 18 phone photos took a Webpage
	// export to 953 MB (engineering/decisions/2026-11-11-deferred-asset-bytes.md §4). The gate only asks whether
	// two snapshots are EQUAL, and numbering is one-to-one (the same value gets the same number, a different
	// value a different one), so the verdict is exactly the one the full strings give. Repeated in this probe
	// because a probe must survive being shipped as text.
	const ids = new Map();
	const short = (v) => {
		if (v.length <= 256) return v;
		let n = ids.get(v);
		if (n === undefined) ids.set(v, (n = ids.size));
		return `\u0000${n}`;
	};
	const snap = () => {
		const rows = [];
		for (const el of doc.querySelectorAll(`:is(${arg.root}) *`)) {
			for (const pseudo of [null, '::before', '::after']) {
				const cs = win.getComputedStyle(el, pseudo);
				rows.push(arg.props.map((p) => short(cs.getPropertyValue(p))).join('|'));
			}
		}
		return rows.join('\n');
	};
	const before = [];
	for (const state of arg.states) {
		apply(state);
		before.push(snap());
	}
	const original = styleEl.textContent;
	styleEl.textContent = arg.prunedCss;
	let ok = true;
	for (let i = 0; i < arg.states.length; i++) {
		apply(arg.states[i]);
		if (snap() !== before[i]) {
			ok = false;
			break;
		}
	}
	styleEl.textContent = original;
	apply(arg.reset);
	freeze?.remove();
	return ok;
}

/**
 * Prune an assembled player: drop the deck-sheet rules and the embedded font faces nothing
 * uses, and declare each identical font file once. The one orchestration behind the CLI's
 * `--player` and the Studio's Webpage export (HARD RULE #1).
 *
 * A page that will not open (`openPage` resolving null or throwing), css-tree absent, or a gate
 * that sees any difference each ship the stylesheet in full. A probe that throws once the page is
 * open rejects, and both hosts catch that and ship the full player. The font prune needs no gate
 * (it removes faces nothing paints) and applies on its own.
 *
 * @param {string} playerHtml  the output of `assemblePlayer`
 * @param {(html: string) => Promise<{ run: (probe: Function, arg: object) => Promise<any>, close?: () => Promise<void>|void } | null>} openPage
 * @param {{ safelist?: string[], skipStyleIds?: string[] }} [opts]
 *   `safelist` replaces the player's runtime-class keep list (PLAYER_PRUNE_SAFELIST, plus the
 *   Guide's when the player carries it); `skipStyleIds` replaces PRUNE_SKIP_STYLE_IDS. Both
 *   default to today's constants; they are the first connector seam (§10 of the note).
 * @returns {Promise<{ html: string, applied: boolean, gateFailed?: boolean, saved?: number, keptRules?: number, totalRules?: number, fontApplied?: boolean, fontSaved?: number, fontsKept?: number, fontsTotal?: number, fontsMerged?: number }>}
 */
async function prunePlayerHtml(playerHtml, openPage, opts = {}) {
	const { sanitizeStyleText } = require('../core/sanitize-style-text.js');
	// An override left `undefined` keeps the default rather than erasing it.
	const c = { ...LATTICE_CONNECTOR, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
	const skip = opts.skipStyleIds || PRUNE_SKIP_STYLE_IDS;
	const idOf = (attrs) => {
		const text = String(attrs || '');
		return text.match(/\bid\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? text.trim();
	};
	const skipped = (attrs) => skip.includes(idOf(attrs));
	// Two targets: the deck stylesheet (the largest `<style>` that is not the font block or a
	// skipped id) for the selector prune, and the base64 font block for the font prune. The dark
	// block and the hoisted-asset block can outweigh the deck sheet, so they go by id, never size.
	const blocks = [...playerHtml.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)];
	let target = null;
	let fontBlock = null;
	for (const b of blocks) {
		if (idOf(b[1]) === c.fontBlockId) {
			fontBlock = { full: b[0], css: b[2] };
			continue;
		}
		if (skipped(b[1])) continue;
		if (!target || b[2].length > target.css.length) target = { full: b[0], css: b[2] };
	}
	// `legacyPseudoElements`: KaTeX's sheet, and the Studio's minified engine sheet, write
	// `::before` as `:before`, which css-tree reads as a pseudo-CLASS (LEGACY_PSEUDO_ELEMENTS).
	const bases = target && target.css.length >= c.minSheetChars ? collectBaseSelectors(target.css, { legacyPseudoElements: true }) : [];
	if (!bases.length && !fontBlock) return { html: playerHtml, applied: false };

	// A page that will not open (the browser will not launch, the frame never loads) ships the
	// full player, as a failed gate does: these are size levers, never the deliverable.
	let page;
	try {
		page = await openPage(playerHtml);
	} catch {
		page = null;
	}
	if (!page) return { html: playerHtml, applied: false };
	try {
		let fontResult = { css: '', applied: false, total: 0, kept: 0 };
		let usedFonts = null;
		if (fontBlock) {
			usedFonts = await page.run(probeFontUse, { root: c.root, states: c.states, reset: c.reset, freezeMotion: c.freezeMotion });
			fontResult = prunePlayerFontFaces(fontBlock.css, usedFonts.families);
		}

		let cssResult = { css: '', applied: false, totalRules: 0, keptRules: 0 };
		if (bases.length) {
			const { used, keepGuide, keepSteps } = await page.run(probeUsedSelectors, { selectors: bases, states: c.states, reset: c.reset, freezeMotion: c.freezeMotion });
			const usedSet = new Set(used);
			const pruneOpts = { legacyPseudoElements: true, keepGuide, keepSteps };
			if (opts.safelist) pruneOpts.safelist = opts.safelist;
			if (c.alsoKeep) pruneOpts.alsoKeep = c.alsoKeep;
			const pruned = prunePlayerCss(target.css, (b) => usedSet.has(b), pruneOpts);
			if (pruned.applied && pruned.css.length < target.css.length) cssResult = pruned;
		}

		const identical = !cssResult.applied || (await page.run(probeGate, { prunedCss: cssResult.css, props: GATE_PROPS, skip, root: c.root, states: c.states, reset: c.reset, fontBlockId: c.fontBlockId, freezeMotion: c.freezeMotion }));
		const cssOk = cssResult.applied && identical;

		// Then declare each identical font file once, where no used weight can tell
		// (mergeIdenticalFontFaces). Literal weights in the stylesheets count too, for the states
		// the probe never enters, and they come from the CSS that SHIPS, so this waits for the CSS
		// verdict: the full deck sheet names every layout's weights (hub-spoke's 560, 680…),
		// which would block every merge in a deck that draws no hub-spoke. The font block itself
		// is not text styling: its own descriptors would count as weights for every family.
		if (fontBlock && usedFonts) {
			const shipped = blocks
				.filter((b) => b[0] !== fontBlock.full)
				.map((b) => (cssOk && b[0] === target.full ? cssResult.css : b[2]))
				.join('\n');
			const merged = mergeIdenticalFontFaces(fontResult.applied ? fontResult.css : fontBlock.css, { byFamily: usedFonts.weights, any: literalFontWeights(shipped), foreign: fontFaceFamilies(shipped) });
			if (merged.applied) {
				fontResult = { ...fontResult, applied: true, css: merged.css, kept: fontResult.applied ? fontResult.kept : fontResult.total, merged: merged.merged };
			}
		}

		if (!cssOk && !fontResult.applied) return { html: playerHtml, applied: false, gateFailed: cssResult.applied && !identical };

		// Apply whichever prunes survived. Replacer FUNCTIONS, not strings, or a `$&`/`$1` in the
		// CSS or a data URI would be read by replace(). Re-sanitized on the way back in (HARD RULE
		// #22), and this is not belt-and-braces: both strings have been through css-tree's
		// parse→generate since the document guarded them, and css-tree normalizes the escape
		// straight back to a live terminator —
		//     IN  section::after{content:"<\/style>"}   OUT  section::after{content:"</style>"}
		// — so the guard applied where the document was assembled is undone here, and the
		// result is the file a recipient opens. Identity for every real stylesheet.
		let html = playerHtml;
		if (cssOk) html = html.replace(target.full, () => `<style>${sanitizeStyleText(cssResult.css)}</style>`);
		if (fontResult.applied) {
			html = html.replace(fontBlock.full, () => `<style id="${c.fontBlockId}">${sanitizeStyleText(fontResult.css)}</style>`);
		}
		return {
			html,
			applied: true,
			gateFailed: cssResult.applied && !identical,
			saved: cssOk ? target.css.length - cssResult.css.length : 0,
			keptRules: cssResult.keptRules,
			totalRules: cssResult.totalRules,
			fontApplied: fontResult.applied,
			fontSaved: fontResult.applied ? fontBlock.css.length - fontResult.css.length : 0,
			fontsKept: fontResult.kept,
			fontsTotal: fontResult.total,
			fontsMerged: fontResult.merged || 0,
		};
	} finally {
		await page.close?.();
	}
}

module.exports = {
	PLAYER_VIEWS,
	LATTICE_CONNECTOR,
	PLAIN_PAGE_CONNECTOR,
	OVERFLOW_WATCH_SAFELIST,
	probeFontUse,
	probeUsedSelectors,
	probeGate,
	prunePlayerHtml,
	GATE_PROPS,
	DYNAMIC_PSEUDO_CLASSES,
	DYNAMIC_PSEUDO_RE,
	PLAYER_PRUNE_SAFELIST,
	GUIDE_PRUNE_SAFELIST,
	baseSelectorString,
	collectBaseSelectors,
	prunePlayerCss,
	normalizeFamily,
	prunePlayerFontFaces,
	PRUNE_SKIP_STYLE_IDS,
	isPruneSkippedStyle,
	fontFaceFamilies,
	literalFontWeights,
	mergeIdenticalFontFaces,
	scopeReHostedCss,
	namesRemoteResource,
};
