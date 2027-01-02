/**
 * lib/export/player-core.mjs
 *
 * The PURE, browser-safe assembly core of the self-contained `.html` player
 * (engineering/decisions/2026-07-08-studio-html-player-export.md, P1). Everything
 * here is DOM- and fs-free: it takes pre-rendered inputs plus *injected*
 * capabilities and returns the assembled player HTML. Two adapters supply the
 * environment-specific pieces (the sanitize-slide-html seam, reused):
 *
 *   - lib/export/html-player.js (Node)  — the CLI path: jsdom parse, DOMPurify
 *                                          sanitize, crypto sha256, fs image
 *                                          inlining, katex fs read, subset-font.
 *                                          Its output is BYTE-IDENTICAL to before
 *                                          this core was extracted (golden-pinned).
 *   - the Studio (browser, P2)           — real document/DOMParser, crypto.subtle,
 *                                          already-inline assets, fetched katex.
 *
 * The LOGIC lives once (HARD RULE #1): the player CSS/JS templates, minifyCss, the
 * layout-aware prose projection, the CSP/envelope assembly. The prune (CSS +
 * font) stays ADAPTER-owned — the emulator prunes in Chromium, the Studio against
 * its live preview iframe — so it is deliberately NOT here.
 *
 * ESM (imported via dynamic `import()` from the CJS adapter, matching how the
 * adapter already loads sanitize-slide-html.mjs / present-transport.mjs).
 */

import { TEXTURE_SET_PREFIXES, texturePatternDefs } from '../core/accessibility-textures.js';
import { buildEnvelope, buildReadAlong, FTT_BLOCK_MIME as DOC_FTT_MIME } from '../core/feybon-doc.js';
import { resolveFontPolicy } from '../core/font-policy.js';
import { resolveImagePolicy } from '../core/image-policy.js';
import { linkOpenScript } from '../core/link-open.mjs';
// The deck-wide `color-mode:` register — imported rather than re-read, so the class the
// player's toggle manages is the SAME one the engine stamped (HARD RULE #1). Default
// import: the module is CJS, and a default import of it works on all three toolchains
// (node --test, esbuild for the emulator, rollup for the docs bundle).
import marks from '../core/resolve-chart-finish.js';
import colorModeRegister from '../core/resolve-color-mode.js';
import { frontMatterDelivery, resolveDelivery } from '../core/resolve-delivery.mjs';
import { deckAnimatesCharts, deckMotionScalars, playerMotionSuppressed } from '../core/resolve-motion.mjs';
import { frontMatterPace, paceBeatMs } from '../core/resolve-pace.mjs';
import typographyRegister from '../core/resolve-typography.js';
// HARD RULE #22, STYLESHEET channel. What this assembler receives is a PARSED DOM, so a
// `</style>` that arrived in `docHtml` was already resolved by the parser and can never
// reach a style element's text — which is why the fix for the CLI belongs at the
// emulator's assembly, upstream of `caps.parseHtml`, and not here.
//
// What IS this file's to own is the CSS it takes back OUT of that DOM, transforms
// (`themeDualMode` + `minifyCss`), and re-serializes into a FRESH `<style>` element. A
// transform is entitled to normalize an escape away, and the document that guarded the
// text has no say over a string that left it. Style elements copied through verbatim as
// `outerHTML` need nothing: the parser's own guarantee is that their text contains no
// `</style`. See engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md.
import { sanitizeStyleText } from '../core/sanitize-style-text.mjs';
import { FOUR_K_FROM } from '../core/screen-canvas.mjs';
import { opensSection } from '../core/section-boundary.mjs';
import sizesCore from '../core/sizes.js';
import { slideEdgeKCss, slideFrameShadow } from '../core/slide-frame.mjs';
import { CONTROL_CSS, CONTROL_VALUES } from '../ui/controls.generated.mjs';
import { ANIMA_CHART_JS, ANIMA_PLAYER_JS } from './anima-player-bundle.generated.mjs';
import { CHART_REVEAL_JS } from './chart-reveal-player-bundle.generated.mjs';
import { GUIDE_PLAYER_JS } from './guide-player-bundle.generated.mjs';
import { CSP_SLOT, sealPlayer } from './player-seal.mjs';
import { PLAYER_VERSION } from './player-version.js';

/** HD, the canvas a 4K deck's player lays out on where the screen cannot show 4K (lib/core/screen-canvas.mjs). */
const HD_W = Number.parseInt(sizesCore.SIZES.hd.width, 10);
const HD_H = Number.parseInt(sizesCore.SIZES.hd.height, 10);

/** The `<script>` type a narrated slide's CLIPS ride in. Not executable — the same
 *  inert-data-block idiom the manifest envelope uses. */
export const AUDIO_BLOCK_MIME = 'application/feybon+audio';
/** The `<script>` type the deck's timing track rides in: the packed FTT (engineering/ftt.md). */
export const FTT_BLOCK_MIME = DOC_FTT_MIME;

/** Inert JSON for a `<script>` block. Every `<` becomes the JSON escape `<`, so the HTML
 *  parser never sees one inside the block — neither `</script` nor the `<!--` that would flip it
 *  into script-data-escaped state can appear — while `JSON.parse` decodes it back exactly.
 *  HTML-entity escaping would be the WRONG tool: a `<script>` element's content is raw text, so
 *  `&amp;` would survive into the parsed JSON verbatim and corrupt every caption with an ampersand. */
function inertJson(value) {
	return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** base64 → lowercase hex. `caps.sha256` returns base64 (the CSP wants it that way); an FTT hash is
 *  hex. `atob` is global in every runtime this module runs in (Node 16+, every browser). */
function base64ToHex(b64) {
	const bin = atob(b64);
	let hex = '';
	for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
	return hex;
}

/**
 * Serialize a deck's baked narration: the deck's FTT, packed, in ONE inert block, and each narrated
 * slide's clips in an inert block of their own.
 *
 * WHY THE TIMING AND THE AUDIO RIDE APART. The FTT is small (4–10 KB packed for a typical deck) and
 * the transport needs all of it on the first Play: every slide's arrival hold and every cue's
 * timing. The clips are megabytes, and the player needs ONE slide's at a time. So the clips stay
 * split per slide, as they have been since #1393: a viewer who presses Play parses the FTT and the
 * first slide's clips, and a viewer who never presses it parses nothing. Each clip's `src` in the
 * FTT names its place in those blocks (`#lp-audio/<block>/<n>`, `exportClipSrc`).
 *
 * WHY NOT INSIDE THE MANIFEST ENVELOPE, which already has a `readAlong` slot. `feybon-doc.js`
 * base64s the WHOLE manifest, deliberately, so no deck content can terminate its script element.
 * Audio nested inside it would be base64'd twice (1.78x over raw), and reaching it would mean
 * decoding and parsing the entire manifest to play one sentence.
 *
 * THE BREAKOUT GUARD. Caption text is deck content, so both blocks are written with `inertJson`.
 * `src` admits ONLY a `data:` URI: a remote URL reaching here would quietly make a
 * "self-contained, offline" file phone home, which is the player's whole contract.
 *
 * @param {{captions?: boolean, slides?: Array<null | {text: string, track: object,
 *   clips?: Array<null | {audio?: string|null, clip?: string, leadMs?: number}>,
 *   emphasis?: Array<{start: number, end: number, weight: number}>}>,
 *   inputs?: {pace?: string, lang?: string, terms?: object},
 *   voice?: {model: string, voice: string, speed: number} | null,
 *   bookends?: {greeting?: Record<'morning'|'afternoon'|'evening'|'neutral', {text: string, track: object,
 *     clips?: Array<null | {audio?: string|null, clip?: string, leadMs?: number}>}>,
 *     closing?: {text: string, track: object, clips?: Array<null | {audio?: string|null, clip?: string, leadMs?: number}>},
 *     gapMs?: number} | null} | null | undefined} narration
 *   per-slide narration, index-aligned to the deck's slides; `clips` index-aligned to the cues
 * @param {{slideCount: number, isSection: (i: number) => boolean, beats: {slide: number, section: number, leave?: number},
 *   deckPace?: string|null, id?: string, sha256: (s: string) => Promise<string>}} deck
 * @returns {Promise<{blocks: string, ftt: object|null, hasCaptions: boolean, hasAudio: boolean}>}
 *   `blocks` is '' and `ftt` null when nothing on any slide speaks
 */
export async function narrationPayload(narration, deck) {
	const none = { blocks: '', ftt: null, hasCaptions: false, hasAudio: false };
	// The pre-FTT shape was an array of per-slide cue lists. `lib/*` is a published export, so an
	// embedder still passing it gets a loud error rather than a deck that silently stops speaking.
	if (Array.isArray(narration)) {
		throw new TypeError('assemblePlayer: `narration` is { slides, inputs?, voice?, captions? } since FTT step 2 (engineering/ftt.md) — an array of cue lists is the old shape.');
	}
	const slides = Array.isArray(narration?.slides) ? narration.slides : [];
	if (!slides.some((s) => s?.track?.cues?.length)) return none;
	const [{ deckFtt, exportClipSrc }, { pack }, { ENGINE_HASH }] = await Promise.all([
		import('../core/ftt-deck.mjs'),
		import('@laticent/battuta'),
		import('@laticent/cadenza'),
	]);
	const uris = []; // per slide: the clips' data URIs, in the order the FTT lists them
	// Only what the FTT can place ships: a slide past the rendered deck, or a clip past its track's
	// last cue, would be megabytes nothing plays — and a `media-src` grant for them.
	const narrated = slides.slice(0, Math.max(deck.slideCount, 0)).map((s, i) => {
		if (!s?.track?.cues?.length) return null;
		let n = 0;
		const clips = (s.clips || []).slice(0, s.track.cues.length).map((c) => {
			if (!c || typeof c.audio !== 'string' || !c.audio.startsWith('data:')) return null;
			(uris[i] ||= []).push(c.audio);
			return { src: exportClipSrc(i, n++), clip: c.clip, leadMs: c.leadMs };
		});
		return { text: String(s.text ?? ''), track: s.track, clips, ...(Array.isArray(s.emphasis) && s.emphasis.length ? { emphasis: s.emphasis } : {}) };
	});
	// THE BOOKENDS (engineering/decisions/2026-09-27-narration-bookends.md): the greeting in all
	// four variants and the closing, each with its clips in an audio block of its own, keyed by
	// name (`greeting-morning`, …, `closing`) so no key can collide with a slide index. A greeting
	// ships only with narration on the slides: a deck that says nothing does not say hello.
	const keyed = {}; // block key → the clips' data URIs, in the order the FTT lists them
	const bookendIn = (s, key) => {
		if (!s?.track?.cues?.length) return null;
		let n = 0;
		const clips = (s.clips || []).slice(0, s.track.cues.length).map((c) => {
			if (!c || typeof c.audio !== 'string' || !c.audio.startsWith('data:')) return null;
			(keyed[key] ||= []).push(c.audio);
			return { src: exportClipSrc(key, n++), clip: c.clip, leadMs: c.leadMs };
		});
		return { text: String(s.text ?? ''), track: s.track, clips };
	};
	const b = narration.bookends;
	const bookends = b
		? {
				...(b.greeting ? { greeting: Object.fromEntries(['morning', 'afternoon', 'evening', 'neutral'].map((v) => [v, bookendIn(b.greeting[v], `greeting-${v}`)])) } : {}),
				...(b.closing ? { closing: bookendIn(b.closing, 'closing') } : {}),
				...(Number.isFinite(b.gapMs) ? { gapMs: b.gapMs } : {}),
			}
		: null;
	const ftt = await deckFtt({
		id: deck.id,
		bookends,
		slides: narrated,
		slideCount: Math.max(deck.slideCount, 0),
		isSection: deck.isSection,
		beats: deck.beats,
		inputs: { ...(narration.inputs || {}), ...(deck.deckPace ? { deckPace: deck.deckPace } : {}) },
		voice: narration.voice || null,
		engine: ENGINE_HASH,
		sha256Hex: async (text) => base64ToHex(await deck.sha256(text)),
	});
	const out = [`<script type="${FTT_BLOCK_MIME}" data-lp-ftt="">${inertJson(pack(ftt))}</script>`];
	uris.forEach((list, i) => {
		if (list?.length) out.push(`<script type="${AUDIO_BLOCK_MIME}" data-lp-audio="${i}">${inertJson(list)}</script>`);
	});
	// A bookend's clips ship only when the FTT kept that bookend (a greeting missing a variant is
	// dropped whole by deckFtt), so no block carries megabytes nothing plays.
	const kept = (key) => (key === 'closing' ? !!ftt.bookends?.closing : !!ftt.bookends?.greeting);
	for (const [key, list] of Object.entries(keyed)) {
		if (list.length && kept(key)) out.push(`<script type="${AUDIO_BLOCK_MIME}" data-lp-audio="${key}">${inertJson(list)}</script>`);
	}
	return {
		blocks: out.join('\n'),
		ftt,
		// CAPTIONS are the author's choice in the export panel, not a property of the payload any
		// more: every narrated segment carries its words, because the FTT's core requires them.
		// Captions off ships the voice and no band, and then no crawl code at all.
		hasCaptions: narration.captions !== false,
		hasAudio: uris.some((list) => list?.length) || Object.keys(keyed).some((k) => keyed[k].length && kept(k)),
	};
}

export function escapeText(s) {
	return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttr(s) {
	return escapeText(s).replace(/"/g, '&quot;');
}

/**
 * Lossless CSS minify for the inlined stylesheet — strip comments + collapse
 * whitespace. SAFE by construction: comments, quoted strings and `url(…)` are
 * tokenized in ONE left-to-right pass, so a quote *inside* a comment can never be
 * mistaken for a string delimiter (and a `/*` inside a string is never stripped).
 * Comments drop; strings/urls are stashed verbatim (so `content:"  "` and urls
 * are untouched). Only `{};,` are tightened on both sides — NOT the combinators/operators
 * `+ ~ >`, which must keep their spaces inside `calc()` and selectors, and NOT the left of
 * a `:`, which is a DESCENDANT combinator wherever the colon opens a pseudo (see the rule
 * below; that one collapse silently disabled 59 rules in every exported player).
 *
 * The single pass is load-bearing: an earlier version protected strings BEFORE
 * stripping comments, and `feybon.css`'s 400+ apostrophe-bearing comments paired
 * across comment boundaries and silently deleted half the stylesheet (2,686 → 411
 * rules, output no longer parsing). Do not split this into two passes.
 */
/** Re-add `el`'s attributes in name order (a no-op when they already are). */
function sortAttributes(el) {
	const attrs = [...el.attributes];
	if (attrs.length < 2) return;
	const sorted = [...attrs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	if (sorted.every((a, i) => a === attrs[i])) return;
	const pairs = sorted.map((a) => [a.name, a.value, a.namespaceURI]);
	for (const a of attrs) el.removeAttributeNode(a);
	for (const [name, value, ns] of pairs) {
		if (ns) el.setAttributeNS(ns, name, value);
		else el.setAttribute(name, value);
	}
}

// A QUOTED url() is taken whole, to its closing quote: `url("data:…url(%23g)…")` holds a `)` of its own, and the old
// `url\([^)]*\)` stopped there, left an unmatched quote, and read the stylesheet up to the next quote as one string,
// dropping every rule in between (an SVG data URI with a filter reference took 234 KB of dark-mode rules out of the player). The same
// alternative is in `maskCss` below. The spaces around a quoted url belong to its own branch: a leading and trailing `\s*` around the
// whole alternation overlapped the unquoted branch, and `url(` plus 2,000 spaces with no `)` took 2.7 s (cubic). The unquoted
// branch is `main`'s `[^)]*`, so a malformed `url(it's.png)` still ends at its `)`, as a browser reads a bad url.
export function minifyCss(css) {
	const stash = [];
	const min = String(css)
		// Defensive: our placeholder below wraps the stash index in a U+E000 (Private-Use)
		// sentinel; strip any literal U+E000 from the input first so deck-authored CSS that
		// happened to contain it can’t collide with a placeholder. Real CSS never contains
		// this char, so this is a no-op for every real deck (golden-pinned byte-identical).
		.replace(/\uE000/g, "")
		.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\((?:\s*"(?:[^"\\]|\\.)*"\s*|\s*'(?:[^'\\]|\\.)*'\s*|[^)]*)\)/g, (m) => {
			if (m.startsWith('/*')) return ''; // comment → drop (in the SAME pass as strings)
			stash.push(m); // string / url() → stash verbatim
			return `${stash.length - 1}`;
		})
		.replace(/\s+/g, ' ')
		.replace(/\s*([{};,])\s*/g, '$1')
		// `:` tightens on the RIGHT only. Whitespace to its LEFT is a DESCENDANT COMBINATOR
		// whenever the `:` opens a pseudo — `section :is(pre, marp-pre) code`,
		// `section.split-panel.watermark :is(header, footer)` — and collapsing it silently
		// re-means the selector into a compound that can never match (a section is not a
		// header). 59 rules in `dist/feybon.css` were re-meant this way, so they simply did
		// not apply in any exported player: the code/pre chip inside a section, the list
		// styling on cards-grid / cards-stack / closing, and the split-panel chrome ink —
		// which is how a `watermark` slide's running header ended up on the generic token
		// path and painted the canvas's muted ink on the accent rail, 1.45:1 (#1642). The
		// prune then removed the rules as unused, correctly, because by then they matched
		// nothing.
		//
		// A DECLARATION's colon still tightens on both sides, and it is told apart by POSITION
		// rather than by guessing: a property name is the first token of a declaration, so it
		// sits immediately after the `{` or `;` that the pass above just tightened. A selector's
		// pseudo never does.
		.replace(/([{;])([-\w]+)\s+:/g, '$1$2:')
		.replace(/:\s+/g, ':')
		.replace(/;}/g, '}')
		.trim();
	return min.replace(/(\d+)/g, (_m, i) => stash[Number(i)]);
}

/**
 * Replace every `light-dark(LIGHT, DARK)` in a CSS string with one side of the pair.
 * `pick` 0 keeps LIGHT, 1 keeps DARK. Paren-aware (the top-level comma is found by
 * balancing parentheses, so a `var(--x, #fff)` argument's own comma is never
 * mistaken for the separator) and recursive (a nested light-dark inside the chosen
 * arm is resolved too). A single-argument `light-dark(x)` maps x to both sides.
 *
 * WHY this exists — the whole theming stack (palettes/*.css) expresses every dual-mode
 * token as `--t: light-dark(L, D)`. That CSS function only shipped in Safari/WebKit
 * 17.5 (mid-2024); on an older in-app browser it is an invalid value, so EVERY token
 * goes unset and the deck loses its colors (falls back to white + wrong slide fills)
 * AND the dark/light toggle does nothing (nothing reads color-scheme except
 * light-dark). Resolving the pairs at export time into plain values + an explicit
 * dark override (see themeDualMode) makes the player theme correctly on every engine.
 *
 * String/url/comment SAFE: comments, quoted strings and `url(…)` are masked out (the
 * same one-pass tokenizer minifyCss uses) BEFORE the scan, so the literal text
 * `light-dark(` inside a `content:"…"` string, a `url("data:…")` data-URI, or a
 * comment is never rewritten — and an unbalanced `(` inside such a token can't run the
 * paren scanner off into real declarations.
 */
export function resolveLightDark(css, pick) {
	const { masked, unmask } = maskCss(css);
	return unmask(resolveMasked(masked, pick));
}

/**
 * Mask CSS comments / quoted strings / `url(…)` to U+E000-fenced index placeholders, so a
 * scan over the result never sees `light-dark(`, a stray paren, or a `{;}` inside one of
 * them. U+E000/E001 are Private-Use chars real CSS never contains; any literal ones in the
 * input are stripped first so authored CSS can't collide with a placeholder (mirrors
 * minifyCss). Shared by `resolveLightDark` (which needs the paren scan safe) and
 * `hoistRuleLightDark` (which needs the BRACE scan safe) — one masker, because the two
 * questions have the same answer and a second copy is how the two drift apart.
 *
 * `dropComments` deletes the comments outright instead of stashing them — what a scan that
 * reads SELECTORS needs, since a comment sitting between two rules is otherwise glued to the
 * front of the next prelude (`/* … *\/ section.title` is not a selector, and prefixing it
 * yields one that matches nothing). `resolveLightDark` keeps them, because it rewrites a
 * stylesheet the export still ships.
 *
 * @param {string} css
 * @param {{dropComments?: boolean}} [opts]
 * @returns {{masked: string, unmask: (s: string) => string}}
 */
function maskCss(css, opts) {
	const stash = [];
	const masked = String(css)
		.replace(/[\uE000\uE001]/g, '')
		.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\((?:\s*"(?:[^"\\]|\\.)*"\s*|\s*'(?:[^'\\]|\\.)*'\s*|[^)]*)\)/g, (m) => {
			if (opts?.dropComments && m.startsWith('/*')) return ' ';
			stash.push(m);
			return `\uE000${stash.length - 1}\uE001`;
		});
	return { masked, unmask: (s) => s.replace(/\uE000(\d+)\uE001/g, (_m, i) => stash[Number(i)]) };
}

/** The paren-balancing core of resolveLightDark, run on masked CSS (no strings/urls/
 *  comments to confuse the scan). Recurses into the chosen arm. Not exported. */
function resolveMasked(css, pick) {
	let out = '';
	let i = 0;
	const TOKEN = 'light-dark(';
	while (i < css.length) {
		const idx = css.indexOf(TOKEN, i);
		if (idx === -1) {
			out += css.slice(i);
			break;
		}
		out += css.slice(i, idx);
		// Balance parentheses from just after `light-dark(` to find its matching `)`
		// and the top-level comma separating the two arms.
		let depth = 1;
		let comma = -1;
		let j = idx + TOKEN.length;
		for (; j < css.length && depth > 0; j++) {
			const c = css[j];
			if (c === '(') depth++;
			else if (c === ')') depth--;
			else if (c === ',' && depth === 1 && comma === -1) comma = j;
		}
		const close = j - 1; // css[close] === ')'
		const light = (comma === -1 ? css.slice(idx + TOKEN.length, close) : css.slice(idx + TOKEN.length, comma)).trim();
		const dark = comma === -1 ? light : css.slice(comma + 1, close).trim();
		out += resolveMasked(pick === 0 ? light : dark, pick); // recurse into the chosen arm
		i = close + 1;
	}
	return out;
}

// The slide classes that PIN a scheme against the player's own — a slide the author marked
// light, and the print band, both of which must keep their light values when the viewer is
// in dark. Shared by the two emitters below so the pin set cannot drift between them.
// `.cover-light` is the light cover (the `cover-layout: light` register, lib/core/resolve-cover-layout.js): a
// title or closing painted on the light canvas in every scheme, as `divider light` is. It is a pin
// for the same reason `.light` is, and it is the one pin the two cover bookends honor — see the
// `unless` on their ALWAYS_DARK entries below.
const PINNED_TO_LIGHT = ['.light', '.color-light', '.cover-light', '.print'];

// The author-pinned-dark slide selector, with the pin set EXCLUDED — derived from
// PINNED_TO_LIGHT for the same reason the restore rules share it: so the two cannot drift.
//
// THE DRIFT ALREADY HAPPENED, and this is what it cost. The three emitters below each
// hand-wrote `:not(.print)`, so the rule fired on a slide the author had ALSO pinned light.
// The restore rules that would have corrected it are emitted only inside the
// `:root[data-lp-scheme=dark|system]` scopes, so in the player's LIGHT scheme no restore
// exists at all and `.dark` simply won. Measured on a real export, default scheme: a
// `dark light` slide and a `divider light dark` slide both came back `rgb(0,29,51)` where
// the PDF renders them `rgb(255,255,255)` (#2158).
//
// In the engine there is no contest — `section.light` follows `section.dark` in source
// order and wins on `color-scheme`. The player has no `color-scheme` to contest, only two
// flat token blocks, and until now only one of them was scoped.
//
// THE PIN SET IS NOT THE WHOLE STORY, AND THE FIRST CUT OF THIS SHIPPED A BLANK SLIDE.
// This selector gates the ENTIRE dark token block — `--bg`, every ink, every elevation —
// not just the two logo tokens #2158 set out to fix. The engine has a rule the player does
// not model: `section:is(.title, .closing):not(.print)` (base.modifiers.css, (0,2,1))
// forces `color-scheme: dark` and the on-dark panel EVEN WHEN `.light` is present, because
// a bookend IS a dark panel. Excluding `.light` wholesale therefore stripped the dark
// tokens from a `title light dark` slide while its ink stayed on-dark: white on white,
// 1.00:1, measured by this repo's own `check-player-contrast` as two NEW below-AA runs in
// the AS-EXPORTED view — the one the recipient opens.
//
// So the bookends are re-admitted — as separate ARMS, not inside `:where()`. A first cut
// wrote `:where(:not(.light):not(.color-light), .title, .closing)`, which is one compound and
// therefore suffixable, and which is also the exact selector-list form the `themeDualMode`
// comment below bars by name; the guard test could not see it, because its alternation listed
// `:is(` and a `:not(a,b)` shape and never `:where(`. Both are fixed: the arms are spelled out
// and the guard now checks the class it names.
//
// `keepAlwaysDark` LOST ITS `:where()` IN THE SAME PASS, and that is worth saying here because
// this comment is where a reader tracing a cascade surprise will look. Every restore rule moved
// (0,5,1) -> (0,7,1). Measured, nothing shifts: 7,680 synthetic cells across five emitter paths
// and 1,268,379 resolved values dumped from two real `--player` exports, zero differences.
//
// The arms measure (0,5,1) for the pin-excluded one and (0,4,1) for each bookend, against the
// (0,2,1) that draft claimed for the `:where()` form — which was itself wrong, since
// `[data-feybon-slide]`, `.dark` and the `:not(.print)` are three class-column entries before
// any carve-out. Nothing downstream shifts regardless: resolving `--bg` and
// `--deck-logo-filter` over all 256 class combinations x 3 player schemes in Chromium, the
// only cell that moves between the two spellings is the `.dark .color-system` one the
// `:not(.dark)` below fixes.
// `:not(.cover-light)` because a LIGHT COVER is not a dark panel: the engine carves it out of the
// same force-dark rule (base.modifiers.css, `section:is(.title, .closing):not(.print, .cover-light)`).
// `title light` keeps its meaning — a bookend pinned `.light` stays dark, as above.
const BOOKEND_FORCES_DARK = ['.title:not(.cover-light)', '.closing:not(.cover-light)'];
//
// AND THE RESTORES NEED THE SAME CARVE-OUT, which is the half a first fix missed. Re-admitting
// bookends to the unconditional dark rule is not enough: on a `-dark` theme the player starts
// in its DARK scheme, where the restore-to-light rules fire — and those were still pinning a
// `title light dark` bookend to light while the engine's `section:is(.title,.closing):not(.print)`
// keeps it dark. Measured: the player rendered that slide on a white ground where the PDF
// renders it rgb(0,29,51).
//
// `.print` is deliberately NOT carved out. A printed bookend IS paper — the engine says so with
// the same `:not(.print)` on its own bookend rule — so the print band must keep restoring.
const ALWAYS_DARK = [
	{ cls: '.title', unless: ':not(.cover-light)' },
	{ cls: '.closing', unless: ':not(.cover-light)' },
	{ cls: '.divider', unless: ':not(.light)' },
];

// THE CARVE-OUT IS PER PINNED CLASS, because "always dark" is itself conditional. A
// `divider light` is NOT force-dark — the engine's own predicate says `divider:not(.light)`,
// and the bright variant replaces the canvas — so it must keep restoring to light. A
// `divider color-light` IS force-dark, so it must not.
//
// Driving both from ALWAYS_DARK is the point (HARD RULE #1). A first fix mirrored the engine
// predicate into ALWAYS_DARK_SEL and left THIS function on the two bookends, then claimed in
// its own message that the player "mirrors it whole". It did not, and a divider still
// rendered on-light ink on a permanently dark panel after a toggle to dark — 1.61:1, the same
// number and the same panel as the defect that commit closed.
//
// TWO NEARBY SELECTORS LOOK LIKE THE SAME MIRROR AND ARE NOT, which is worth saying so the
// next reader does not "fix" them. `BOOKEND_FORCES_DARK` answers *which classes stay dark
// DESPITE a light pin* — a `divider light` does not, it is the bright variant, so its absence
// there is correct. `SYSTEM_LOGO_SEL` answers *whose ground follows the receiver* — no divider
// does, in either variant, so excluding them all is correct. Only the two selectors that hand
// out dark TOKENS mirror the force-dark predicate itself.
//
// `.print` is deliberately NOT carved out. A printed panel IS paper — the engine says so with
// the same `:not(.print)` on its own rule — so the print band must keep restoring.
// THE FILTER ASSUMES A GRAMMAR, so the grammar is stated and pinned rather than left to be
// inferred from the one entry that currently has an `unless`. Each `unless` must be a chain of
// SINGLE-CLASS, SPACE-FREE `:not()` — `:not(.light)`, or `:not(.print):not(.light)`. The
// trailing `)` in the needle already defeats the substring hazard (`:not(.color-light)` is not
// dropped for the pin `.light`), but a re-spelling CSS would accept — `:not(.light, .bright)`
// or `:not( .light )` — fails the test in the UNSAFE direction: the divider stays in the
// `.light` carve-out, so a bright divider takes the dark token block in the player's dark
// scheme. Measured, that is a FIDELITY break rather than an illegibility one — the player
// renders 17.16:1 white-on-dark where the engine renders 18.13:1 dark-on-white, because
// `section.divider.light` sets `background: var(--bg)` and the ground moves with the ink.
// `test/unit/export/html-player.test.js` pins the grammar so the next entry cannot introduce
// that silently.
const keepAlwaysDark = (c) => {
  if (c === '.print') return `section[data-feybon-slide]${c}`;
  // An entry whose `unless` already excludes this pin cannot be force-dark under it.
  const carve = ALWAYS_DARK
    .filter(({ unless }) => !unless.includes(`:not(${c})`))
    .map(({ cls }) => `:not(${cls})`)
    .join('');
  return `section[data-feybon-slide]${c}${carve}`;
};

// `.color-system` FOLLOWS THE PLAYER'S SCHEME, NOT THE OS — and the engine rule for it
// follows the OS, which is why the player needs its own pair. (#2201)
//
// `base.modifiers.css` gives a `color-system` slide its inverse mark inside
// `@media (prefers-color-scheme: dark)`, which is right on every surface with no toggle:
// the ground follows the receiver and so does the mark. The player HAS a toggle, and it
// overrides the OS — so on the two cells where they disagree the engine rule is wrong, and
// one of those cells was CORRECT before that rule existed:
//
//   os=dark  + viewer picks light  ->  ground light, engine rule still fires  -> inverse on white
//   os=light + viewer picks dark   ->  ground dark,  engine rule never fires  -> light on dark
//
// These are (0,11,1) against the engine rule's (0,1,1), so they win in both directions — and
// counting them as (0,2,1), as a first draft did, is what hid the bookend collision above:
// at (0,2,1) they would merely TIE the engine's force-dark rule, not steamroll it. The
// `system` arm needs no light half: with the OS light the engine's media query does not
// fire and the mark is already light.
//
// `:not(.print)` for the reason every rule in this file carries it — a printed slide is
// paper, and these would otherwise outrank `section.print`'s own (0,1,1) reset.
// EVERY SLIDE WHOSE GROUND DOES NOT FOLLOW THE OS IS EXCLUDED, and the first cut excluded
// only `.print`. `color-system` is a DECK-WIDE stamp, so the engine puts it on the bookends
// and dividers too — and at (0,11,1) these rules steamroll the engine's own (0,2,1) force-dark
// rule. The result was #2156's defect rebuilt: on a `color-mode: system` deck the player's
// LIGHT scheme reset the mark to its light-canvas treatment on a panel that is permanently
// rgb(0,61,102), so the title, divider and closing slides looked as though they had no logo.
// Measured, mean |ΔL| of the mark against its ground collapsed 19.15 -> 2.07.
//
// The two pinned-light exclusions are a GUARD, not a reachable case, and saying which is the
// point: `slidePinEvictsDeckToken` (`lib/core/color-mode.js`) drops the deck-wide token from
// any slide that pins its own scheme, so `color-system` and `light` cannot co-occur from front
// matter. They are kept because they cost no specificity and this selector is also reached by
// hand-authored markup, but a comment that presented them as live cases would be describing
// something the propagation kernel already prevents.
//
// `.dark` IS ON THAT LIST FOR THE SAME REASON, and was missing from it until a checker asked
// which combination this selector still over-reaches on. `slidePinEvictsDeckToken` evicts
// `color-system` from a `.dark` slide exactly as it does from a `.light` one, so front matter
// cannot produce the pair — but hand-authored `<section class="dark color-system">` can, and
// there `DARK_SLIDE_SEL` hands the slide a permanently dark ground while this rule reset its
// mark to the light-canvas treatment. That is #2156's defect rebuilt one class over. Measured
// over the 256-combination matrix, it was the single disagreeing cell.
//
// What is left is the set whose ground really does follow the receiver.
const SYSTEM_LOGO_SEL = 'section[data-feybon-slide].color-system'
	+ ':not(.print):not(.light):not(.color-light):not(.dark)'
	+ ':not(.title):not(.closing):not(.divider)';
const SYSTEM_LOGO_INVERSE = '{--deck-logo-filter:var(--deck-logo-filter-inverse);'
	+ '--deck-logo-opacity:var(--deck-logo-opacity-inverse)}';
const SYSTEM_LOGO_RESET = '{--deck-logo-filter:initial;--deck-logo-opacity:initial}';

// THE NO-JS SCHEME FLIP. iOS Quick Look — the file preview in Mail, Files, Messages and most
// apps' attachment viewers — renders an HTML file with scripting OFF, so the moon button's
// onclick never runs there. The player ships a hidden checkbox (#lp-nj-flip) whose <label>
// stands in for the moon when no script runs, and these roots re-apply the dark or light arm
// when it is checked.
//
// ADDITIVE ONLY. Every existing scheme rule stays byte-for-byte as it was: those rules use
// attribute selectors precisely so pre-:has WebKit keeps its dark mode, and folding a `:has()`
// into them would drop the whole rule on that engine. The flip lives in SEPARATE rules that
// an old engine discards alone. Each root holds the same (0,2,0) specificity as
// `:root[data-lp-scheme=dark]` — the `:has()` sits inside `:where()`, which counts zero — so a
// flip rule wins or loses against every other rule exactly as the rule it mirrors does.
//
// `:not(.lp-js)` keeps a flip from surviving into a scripted page (a browser that restores a
// checked box on back-navigation); once the script runs, the attribute is the only signal.
//   · NJ_DARK_ROOT  — a light or system export, flipped → the dark arms (plus the restores).
//   · NJ_LIGHT_ROOT — a dark export, flipped → the LIGHT arms, emitted after the dark ones.
//   · NJ_SYSTEM_LIGHT_ROOT — a system export on a dark OS, flipped → the light arms, emitted
//     inside `@media (prefers-color-scheme:dark)` after the system arms. On a light OS the
//     same flip lands on NJ_DARK_ROOT, which is why that root excludes only `=dark`.
const NJ_FLIPPED = ':where(:not(.lp-js):has([id=lp-nj-flip]:checked))';
const NJ_DARK_ROOT = `:root:not([data-lp-scheme=dark])${NJ_FLIPPED}`;
const NJ_LIGHT_ROOT = `:root[data-lp-scheme=dark]${NJ_FLIPPED}`;
const NJ_SYSTEM_LIGHT_ROOT = `:root[data-lp-scheme=system]${NJ_FLIPPED}`;

const SYSTEM_LOGO_RULES =
	`:root[data-lp-scheme=dark] ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_INVERSE}`
	+ `:root[data-lp-scheme=light] ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_RESET}`
	+ `${NJ_DARK_ROOT} ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_INVERSE}`
	+ `${NJ_LIGHT_ROOT} ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_RESET}`
	+ `@media (prefers-color-scheme:dark){`
	+ `:root[data-lp-scheme=system] ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_INVERSE}`
	+ `${NJ_SYSTEM_LIGHT_ROOT} ${SYSTEM_LOGO_SEL}${SYSTEM_LOGO_RESET}}`;

// THE ENGINE'S FORCE-DARK SET, MIRRORED WHOLE. `base.modifiers.css` forces
// `color-scheme: dark` on `section:is(.title, .closing):not(.print)` AND on
// `section.divider:not(.light):not(.print)` — a divider is a dark panel too, unless it is
// the bright `divider.light` variant, which REPLACES the canvas and keeps the light scheme
// it declares. The first cut of this block copied only the two bookends, so a `divider`
// kept the 1.61:1 ink this rule exists to fix. Mirroring two thirds of a predicate is how
// the class-vs-canvas defect keeps coming back.
//
// SPELLED AS SEPARATE SELECTORS, NOT `:is(.title, .closing)`. The first cut used `:is()` and
// this file's own test caught it: the selector-list forms are Safari-14-era, and an engine
// that cannot parse one drops the WHOLE rule — which for this rule means every bookend loses
// its dark tokens on exactly the old engines least able to recover. Comma-joined arms cost a
// few bytes and degrade one at a time instead of all at once.
const ALWAYS_DARK_SEL = ALWAYS_DARK
	.map(({ cls, unless }) => `section[data-feybon-slide]${cls}${unless}:not(.print)`)
	.join(',');

//
// SPELLED AS ARMS, AND EVERY CONSUMER DISTRIBUTES OVER THEM. The set this selects is a
// DISJUNCTION — `.dark` and not `.print`, and then either (not `.light` and not
// `.color-light`) or a bookend — which no single compound can express without a selector
// list. `:where(:not(.light):not(.color-light), .title, .closing)` did express it, in one
// compound, and that is why the first cut used it; it is also the exact banned form, in the
// one block whose sibling comment bars it by name.
//
// The cost of unpicking it is that a comma-joined LIST CANNOT CARRY A SUFFIX: `a,b .x`
// parses as `a` and `b .x`, so appending ` .lp-sd-0` or `.title.spectrum::before` to a
// joined form silently drops the other arms' suffix and leaves those arms selecting the
// bare section. Two tests in this file caught exactly that. So the arms stay an ARRAY and
// `scopeSelector`/`at()` cross-product over them; only a standalone rule may join.
const DARK_SLIDE_BASE = 'section[data-feybon-slide].dark:not(.print)';
const DARK_SLIDE_ARMS = [
	`${DARK_SLIDE_BASE}${PINNED_TO_LIGHT.filter((c) => c !== '.print').map((c) => `:not(${c})`).join('')}`,
	...BOOKEND_FORCES_DARK.map((cls) => `${DARK_SLIDE_BASE}${cls}`),
];
const DARK_SLIDE_SEL = DARK_SLIDE_ARMS.join(',');

/**
 * Collapse every `light-dark()` in an INLINE `style` attribute to its LIGHT arm, and return
 * the dark arms as a stylesheet that re-applies them under the player's scheme scopes.
 *
 * WHY THIS EXISTS. The player's contract is that NOTHING it ships depends on the
 * `light-dark()` CSS function: `themeDualMode` collapses every pair to a light base plus an
 * attribute-keyed dark block, because the function does not exist before WebKit 17.5 and —
 * where it does — it resolves against the ELEMENT's `color-scheme`, which is not the signal
 * the player's toggle drives. That contract had a hole exactly the width of an attribute.
 * `themeDualMode` only ever saw `<style>` blocks, and two chart layouts write their
 * gradient stops inline: `chart-family.dispatch.js` (the gantt/bar fill) and
 * `state-chart.transform.js` (node fills). So a `<stop style="stop-color:light-dark(…)">`
 * shipped verbatim — 22 of them in `examples/data-viz-gallery.md`.
 *
 * The player only kept those in step by a side effect: its toggle also writes an inline
 * `color-scheme` onto `<html>`, so the function happened to resolve the same way the
 * attribute did. Everywhere that coupling does not hold — a script that never ran, a host
 * that re-parents the SVG, an engine that resolves `light-dark()` inside a never-rendered
 * `<defs>` subtree against the OS instead of the inherited scheme — the gradient picks one
 * scheme and the page picks the other. Reported from a real iPad: gantt bars and state-chart
 * nodes painted with the DARK fills on a light page, while every label, axis, badge and
 * legend dot beside them was correctly light. And on the pre-17.5 engine the whole machine
 * exists for, `stop-color` is simply invalid, so those charts lose their fills to black.
 *
 * A CLASS plus `!important` is the only mechanism that can win here, and the arms have to
 * stay where they were written: their inner `var()`s — `--chart-fill-top-l`, `--fill-hue` —
 * are declared on `.chart-frame`, not on `:root`. Lifting the whole expression to a `:root`
 * token was tried first and is silently fatal: the arms go invalid at computed-value time up
 * there, the token computes to nothing, and every gradient renders BLACK. So the light arm
 * stays inline (the base is then scheme-free on every engine, including the pre-17.5 one)
 * and the dark arm rides a scoped rule that re-declares it ON the same element, where its
 * tokens resolve exactly as they did before.
 *
 * @param {Document} doc the parsed export document (mutated in place)
 * @returns {string} a stylesheet re-applying the dark arms, or '' when nothing was inline
 */
export function hoistInlineLightDark(doc) {
	const seen = new Map(); // `light|dark` → class
	const rules = [];
	const TOKEN = 'light-dark(';
	// `[style]` + a JS filter, NOT `[style*="light-dark("]`: jsdom's selector engine takes the
	// `(` inside the quoted value as syntax and matches NOTHING — silently, so the hoist would
	// run, find nothing, and the export ship exactly as before. A substring test cannot lie.
	for (const el of doc.querySelectorAll('[style]')) {
		const value = el.getAttribute('style') || '';
		if (!value.includes(TOKEN)) continue;
		const light = resolveLightDark(value, 0);
		const dark = resolveLightDark(value, 1);
		el.setAttribute('style', light);
		if (dark === light) continue; // a one-armed light-dark(x) — nothing switches
		const key = `${light}|${dark}`;
		let cls = seen.get(key);
		if (!cls) {
			cls = `lp-sd-${seen.size}`;
			seen.set(key, cls);
			rules.push({ cls, light, dark });
		}
		el.setAttribute('class', `${el.getAttribute('class') || ''} ${cls}`.trim());
	}
	if (!rules.length) return '';
	// Every declaration carries `!important` — it is competing with the element's own inline
	// style, which nothing else can outrank.
	const bang = (decl) =>
		decl
			.split(';')
			.map((d) => d.trim())
			.filter(Boolean)
			.map((d) => `${d}!important`)
			.join(';');
	// The same scopes the token block uses, for the same reasons (see themeDualMode): the
	// viewer's dark choice, the no-JS system fallback, an author-pinned dark slide in EVERY
	// player scheme, and the restore for a slide pinned light — or to the print band — while
	// the player is dark. The class is matched as a DESCENDANT rather than on the section, so
	// the figure Read·Article re-hosts outside any section is themed too.
	const at = (prefix, arm) =>
		[prefix].flat().map((p) => rules.map((r) => `${p} .${r.cls}{${bang(r[arm])}}`).join('')).join('');
	const restore = (scope) => PINNED_TO_LIGHT.map((c) => at(`${scope} ${keepAlwaysDark(c)}`, 'light')).join('');
	return (
		at(':root[data-lp-scheme=dark]', 'dark') +
		restore(':root[data-lp-scheme=dark]') +
		// The no-JS flip (see NJ_DARK_ROOT), before the author-pinned dark arms so a pinned
		// slide still outranks a flip to light, as it outranks the scripted light scheme.
		at(NJ_DARK_ROOT, 'dark') +
		restore(NJ_DARK_ROOT) +
		at(NJ_LIGHT_ROOT, 'light') +
		at(DARK_SLIDE_ARMS, 'dark') +
		`@media (prefers-color-scheme:dark){${at(':root[data-lp-scheme=system]', 'dark')}${restore(':root[data-lp-scheme=system]')}${at(NJ_SYSTEM_LIGHT_ROOT, 'light')}}`
	);
}

/**
 * The scheme scopes every dual-mode emitter in this file re-applies a dark arm under, as
 * data rather than four hand-written template strings.
 *
 * Each entry is an ANCESTOR scope (matched on `:root`, or nothing) plus an optional SECTION
 * compound — the split matters because a slide-level pin has to be able to land ON the
 * section a rule already selects, not only on one above it (see `scopeSelector`).
 *
 *   · the viewer's dark choice                        → the dark arms
 *   · a slide the author pinned light, or the print band, while the player is dark
 *                                                     → back to the light arms
 *   · an author-pinned dark slide, in EVERY player scheme (unconditional — outside both
 *     the attribute rule and the media query), `:not(.print)` so a `dark print` slide keeps
 *     its B&W band
 *   · the no-JS system fallback, inside `@media (prefers-color-scheme:dark)`
 */
const SCHEME_SCOPES = [
	{ root: ':root[data-lp-scheme=dark]', section: '', arm: 'dark', media: '' },
	...PINNED_TO_LIGHT.map((c) => ({ root: ':root[data-lp-scheme=dark]', section: keepAlwaysDark(c), arm: 'light', media: '' })),
	// The no-JS flip (see NJ_DARK_ROOT) — before the author-pinned dark arm, as above.
	{ root: NJ_DARK_ROOT, section: '', arm: 'dark', media: '' },
	...PINNED_TO_LIGHT.map((c) => ({ root: NJ_DARK_ROOT, section: keepAlwaysDark(c), arm: 'light', media: '' })),
	{ root: NJ_LIGHT_ROOT, section: '', arm: 'light', media: '' },
	{ root: '', section: DARK_SLIDE_ARMS, arm: 'dark', media: '' },
	{ root: ':root[data-lp-scheme=system]', section: '', arm: 'dark', media: '@media (prefers-color-scheme:dark)' },
	...PINNED_TO_LIGHT.map((c) => ({
		root: ':root[data-lp-scheme=system]',
		section: keepAlwaysDark(c),
		arm: 'light',
		media: '@media (prefers-color-scheme:dark)',
	})),
	{ root: NJ_SYSTEM_LIGHT_ROOT, section: '', arm: 'light', media: '@media (prefers-color-scheme:dark)' },
];

/**
 * Split a selector list on its TOP-LEVEL commas.
 *
 * Not `String.split(',')`: a functional pseudo-class takes a selector list of its own, so
 * `:is(section.kanban, figure.kanban) .card` would split into two arms that are each invalid
 * — and the second would silently drop out of a re-scoped rule while the first re-scoped a
 * fragment. The build expands `:is()` in the engine bundle today, but `themeDualMode` also
 * runs over theme sheets and a deck's own authored CSS, where nothing expands anything.
 *
 * @param {string} selectorList
 * @returns {string[]} the non-empty arms, trimmed
 */
function selectorArms(selectorList) {
	const arms = [];
	let depth = 0;
	let current = '';
	for (const ch of selectorList) {
		if (ch === '(' || ch === '[') depth += 1;
		else if (ch === ')' || ch === ']') depth -= 1;
		if (ch === ',' && depth === 0) {
			arms.push(current);
			current = '';
		} else current += ch;
	}
	arms.push(current);
	return arms.map((arm) => arm.trim()).filter(Boolean);
}

/**
 * Re-scope one selector under a `SCHEME_SCOPES` entry.
 *
 * The ancestor part is always a plain descendant prefix — `:root` is above everything, so
 * `:root[…] .kanban-card` can only ever narrow the original match.
 *
 * The SECTION part cannot be, and that is the whole reason this is a function rather than a
 * string concat. A rule whose subject already IS the slide — `section.title.spectrum::before`,
 * the spectrum bookend's ribbon — has no section ancestor to hang a pin on, so a descendant
 * prefix (`section[…].dark section.title.spectrum::before`) asks for a section inside a
 * section and matches NOTHING. The same trap catches a rule that merely STARTS at the section
 * (`section.kanban:not(.tinted) .kanban-card`), where the prefix would look for a kanban
 * section nested inside a dark one. So when an arm opens with the `section` type selector the
 * pin is spliced INTO that first compound instead of stacked above it; an arm that opens with
 * anything else (`.kanban-card`, `figure.kanban …`) takes the descendant form — which is also
 * what themes the figure Read·Article re-hosts outside any section.
 *
 * The splice keys on a LITERAL leading `section`, so an arm that reaches the slide through a
 * functional pseudo-class instead — `:is(section.kanban, figure.kanban) .card` — takes the
 * descendant form and its slide-pin rules match nothing. Harmless where it matters: the engine
 * bundle expands `:is()` selector lists at build time (`tools/build-css.js`), so every rule
 * this runs over in practice opens on a real type selector, and the `:root`-scoped rules — the
 * viewer's own toggle, which is the path a reader actually drives — are unaffected either way.
 * What is lost in the unexpanded case is only the author-pinned-slide arm.
 *
 * @param {string} selectorList the rule's own selector, a comma list
 * @param {{root: string, section: string}} scope
 * @returns {string} the re-scoped comma list
 */
function scopeSelector(selectorList, scope) {
	// `scope.section` may be several compounds (a disjunction no single compound expresses —
	// see DARK_SLIDE_ARMS). Each one is spliced into each arm separately: joining them first
	// and splicing once would bind the arm's own suffix to the last compound alone.
	// `.length`, not truthiness: an empty array is truthy, and `sections = []` would make the
	// `flatMap` below return nothing, `scopeSelector` return '', and the emitter write a rule
	// with an empty prelude — invalid CSS that can swallow the rule after it. No SCHEME_SCOPES
	// entry can produce that today (DARK_SLIDE_ARMS always has arm 1), so this is a guard.
	const sections = [scope.section].flat().filter(Boolean);
	if (!sections.length) sections.push('');
	return selectorArms(selectorList)
		.flatMap((arm) => {
			const above = scope.root ? `${scope.root} ` : '';
			return sections.map((section) => {
				if (!section) return `${above}${arm}`;
				// `section` as a TYPE selector, not the prefix of `sectionish` or a `--section-*`
				// custom ident: the negative lookahead keeps the splice off anything but the tag.
				if (/^section(?![\w-])/.test(arm)) return `${above}${section}${arm.slice('section'.length)}`;
				return `${above}${section} ${arm}`;
			});
		})
		.join(',');
}

/**
 * Route every `light-dark()` written in a REAL property — or in a custom property declared
 * anywhere but `:root` — through a private custom property, so the player's scheme scopes can swap the arm WITHOUT touching
 * the cascade the declaration sits in. Returns the rewritten stylesheet plus the block that
 * defines the dark side.
 *
 * WHY THIS EXISTS — the third and last hole in the same contract. `themeDualMode` rebuilds
 * the dark side of the player from CUSTOM-PROPERTY declarations only: it scans for
 * `--x: …light-dark(…)` and re-emits those under the scheme scopes, on the (true, verified)
 * grounds that every dual-mode TOKEN is a `:root` custom property. The base beside it is the
 * whole sheet with every pair collapsed to its light arm. A pair written straight into a real
 * property is in neither set — the base keeps its light arm and nothing anywhere restores the
 * dark one, so the declaration is frozen light in every scheme. #1643 closed this for inline
 * style ATTRIBUTES (`hoistInlineLightDark`); rules are the other half, 18 declarations across
 * 14 rules in `dist/feybon.css`: the kanban card's whole elevation recipe (a four-layer
 * `box-shadow` whose light and dark layers are DIFFERENT layers, so the light-only version
 * ships a card with a contact shadow and no rim), the progress fill and percentage chip, four
 * state-chart surfaces plus the index disc's `fill`, the chart-frame canvas and status chip,
 * and the spectrum ribbon on both bookends. Measured on `examples/kanban-chart-redesign.md`:
 * `box-shadow` byte-identical before and after a toggle, against a reference `color-mode: dark`
 * render that shares none of its four layers.
 *
 * WHY AN INDIRECTION, and not a scoped COPY of the rule. Re-emitting `.kanban-card{box-shadow:
 * <dark>}` as `:root[data-lp-scheme=dark] .kanban-card{…}` is the obvious shape and it is
 * WRONG, because the copy does not just gain a scheme condition — it gains SPECIFICITY, and
 * that reorders the cascade for that property. Every rule that legitimately beat the original
 * by less than the prefix is worth now loses to it, in dark mode only. Measured, on the first
 * deck tried: `section.kanban.keyline .kanban-card{box-shadow:none}` (0,3,1) is what makes a
 * keyline card FLAT, and the copy of the base card's shadow under the pinned-dark scope
 * (0,4,1) outranked it — every keyline card came back elevated on a dark slide, a defect the
 * fix introduced rather than removed. There is no prefix small enough to be safe in general:
 * any positive specificity delta can jump SOME competing rule. Wrapping the scope in `:where()`
 * would cost zero specificity and would solve it on a current engine — the engine sheet uses
 * `:where()` freely — but this block holds to the same pre-selector-list vocabulary as its
 * sibling rules on purpose: an engine that cannot PARSE `:where()` drops the whole rule, and a
 * dropped rule here is silently un-themed dark mode, which is the exact failure this machine
 * exists to prevent (see the `:is()`/`:not(a,b)` note in themeDualMode). An indirection needs
 * no selector trick at all, so it is the shape that does not have to choose.
 *
 * So the declaration STAYS in its own rule, at its own specificity, and only its VALUE moves:
 *
 *     .kanban-card{box-shadow:var(--lp-ld-7,<light arms>)}          ← base, cascade untouched
 *     :root[data-lp-scheme=dark] .kanban-card{--lp-ld-7:<dark arms>} ← the scheme scope
 *
 * Nothing else declares `--lp-ld-7`, so the scoped rule's specificity is uncontested and can
 * be as heavy as the scope needs. The keyline rule still wins `box-shadow` in both schemes,
 * because nothing in either scheme changed what competes for `box-shadow`. The light arm rides
 * the var() FALLBACK rather than a separate declaration, so light mode never reads a custom
 * property at all — on any engine, including one that never applies the dark block.
 *
 * INDIRECTION DEPTH — the dark arms take the same `flatten` the token block's own dark values
 * take, so every `:root` token in them collapses to a literal and the common case is a custom
 * property holding plain text. What survives a `var()` after that is exactly two things, and a
 * unit test pins that it is only ever those two:
 *   · a token THIS SAME dark block redefines (`--bg-alt`, `--cat-1`) — it has to stay a
 *     reference, or the arm would freeze at the light value the flatten map holds. This is the
 *     identical shape the derived-token declarations beside it already ship, deliberately, and
 *     for the same reason (see `derivedDecls`);
 *   · a token that is not declared at `:root` at all (`--fill-hue`, `--chart-fill-top-l`,
 *     `--status-fill`, `--col-hue`, `--chart-status-hue`) — declared on `.chart-frame`, so it MUST stay
 *     on the element. Lifting one to `:root` is the tidy-looking shortcut that makes it compute
 *     to nothing and renders every gradient BLACK.
 * Neither is a new exposure: the first is already in the block, and the second is what the
 * inline hoist (#1643) had to preserve for the very same tokens.
 *
 * CONDITION-AWARE, where `rootScopedDecls` is condition-blind: a rule inside
 * `@media`/`@supports`/`@container` has its scheme scopes emitted INSIDE that same at-rule
 * chain, so the override applies exactly where the original did. Nothing in the bundle needs
 * this today (zero such rules, pinned by a test), but hoisting a conditional rule to top level
 * is the failure mode that would be invisible — it would apply everywhere, always.
 *
 * @param {string} css a stylesheet; comments need not be stripped.
 * @param {(value: string) => string} [flatten] resolve a value's `:root` var() chain to
 *   literals. Defaults to identity, for the unit tests that drive this function alone.
 * @returns {{css: string, darkBlock: string}} the rewritten sheet, and the dark/restore rules.
 */
export function hoistRuleLightDark(css, flatten, matches) {
	const resolveChain = flatten || ((v) => v);
	// A layout token's dark copies are emitted once per scheme scope (about fifteen), so a
	// rule the deck never renders still costs bytes in a block the prune never touches: 157 KB
	// on a chart-free deck. With the host's real-DOM test, a token rule that matches nothing in
	// the deck is collapsed to its light arm and gets no copies. A selector that throws counts
	// as a match (keep on doubt), as in dropUnusedMarksRules. So does one the static DOM cannot
	// answer: a dynamic pseudo-class or a pseudo-element, or a hook the player's own script adds
	// later (the prune's safelists in player-prune.js: `.anima-live`, `.fey-*`, the Guide and step
	// attributes). A wrong keep costs bytes; a wrong drop ships a token frozen light.
	const STRUCTURAL = /^:(?:where|is|not|has|root|nth-[a-z-]+|first-[a-z-]+|last-[a-z-]+|only-[a-z-]+|empty)$/;
	const staticOnly = (sel) =>
		!/::|\.fey-|\.anima-|\[data-(?:guide|step|build|focus)/.test(sel)
		&& (sel.match(/:[a-z-]+/g) || []).every((p) => STRUCTURAL.test(p));
	const rendered = (selector) =>
		!matches ||
		splitTopLevelCommas(selector).some((sel) => {
			if (!staticOnly(sel)) return true;
			try {
				return matches(sel);
			} catch {
				return true;
			}
		});
	const { masked, unmask } = maskCss(css, { dropComments: true });
	/** @type {{selector: string, at: string[], pairs: {name: string, light: string, dark: string}[]}[]} */
	const found = [];
	/** @type {{start: number, end: number, text: string}[]} */
	const edits = [];
	// Walk brace-balanced blocks rather than regex-matching `sel{…}`: the regex form cannot see
	// an at-rule wrapper at all (it matches the INNER rule and silently forgets the condition),
	// and it would read a `@keyframes` step (`0%{…}`) as a style rule.
	const walk = (from, to, at) => {
		let i = from;
		let start = from;
		while (i < to) {
			// A `;` between rules ends a STATEMENT at-rule (`@layer a, b;`, `@charset …;`). Without
			// this reset it rode into the next rule's prelude, which then read as an at-rule and was
			// skipped whole.
			if (masked[i] === '}' || masked[i] === ';') {
				i += 1;
				start = i;
				continue;
			}
			if (masked[i] !== '{') {
				i += 1;
				continue;
			}
			const prelude = masked.slice(start, i).trim();
			let depth = 1;
			let j = i + 1;
			for (; j < to && depth > 0; j++) {
				if (masked[j] === '{') depth += 1;
				else if (masked[j] === '}') depth -= 1;
			}
			const bodyFrom = i + 1;
			const bodyTo = j - 1;
			if (prelude.startsWith('@')) {
				// A CONDITIONAL group rule wraps style rules whose condition has to come along.
				// Every other at-rule (`@font-face`, `@property`, `@keyframes`, `@counter-style`)
				// holds declarations or step blocks, never a selector this can re-scope.
				if (/^@(?:media|supports|container|scope|layer)\b/i.test(prelude)) walk(bodyFrom, bodyTo, [...at, prelude]);
			} else if (prelude && !prelude.startsWith('%')) {
				const pairs = [];
				// A custom property on a `:root` rule is a THEME TOKEN, and themeDualMode's own
				// block owns it (it flattens the dark arm, pins it per section, carries the tokens
				// derived from it). Anywhere else — `section.heatmap{--heatmap-pole:light-dark(…)}`
				// — it is a layout-local token, and the flat `:root` block cannot reach it: the
				// element-level light base beats an inherited dark value, so it stayed light in
				// every dark player. 66 declarations shipped that shape (heatmap's ramp pole, the
				// chart-frame hues, the flowchart and hub-spoke fills, the callout inks); the
				// heatmap's top two steps printed dark ink on a mid-blue cell at 2.1:1. Routing it
				// through the same in-place indirection keeps it in its own rule, at its own
				// specificity, and lets the scheme scope swap it on the element it is declared on.
				// The prelude runs from the last `}`, so a comment in front of the rule rides in it.
				// Only a selector the scheme scopes can re-scope: one naming `:root` or `html` in any form
				// (`:where(:root)`, `:root section`, `html`) would become `:root[data-lp-scheme=dark] html`,
				// which matches nothing. Those, and any rule this walk cannot see (`@starting-style`),
				// keep their pair, and themeDualMode's flat block takes it, as before.
				const sel = unmask(prelude).replace(/\/\*[\s\S]*?\*\//g, '').trim();
				const offRootToken = rootSpec(sel) < 0 && !/:root\b|(?:^|[\s,>+~(])html(?![\w-])/.test(sel);
				// Asked once, and only for a rule that holds a token pair: the DOM lookup costs, and
				// asked of every rule in the bundle it ran the diagram gallery's export out of memory.
				let unrendered;
				for (const decl of declarations(masked, bodyFrom, bodyTo)) {
					if ((decl.prop.startsWith('--') && !offRootToken) || !decl.value.includes('light-dark(')) continue;
					// The BASE keeps the light arm exactly as the plain collapse would have left it —
					// var() chains intact, because in light mode they resolve on this very element and
					// there is nothing to flatten around. Only the values that ride a custom property
					// take the flatten, the two SCOPED arms, and they take it symmetrically: an
					// asymmetric one would report `light-dark(var(--edge), var(--edge))` as a switch,
					// emitting a token for a pair that does not move.
					// UNMASKED before resolving: `resolveLightDark` masks its own input, and it strips
					// stray U+E000/U+E001 first so authored CSS can't collide with a placeholder — so
					// handing it text that is ALREADY masked erases the fences and leaves the bare
					// index digits behind. A value carrying both a `url(…)` and a pair (nothing ships
					// one today) would have lost the url to a stray number.
					// A declaration's `!important` is NOT part of its value. Left inside, it rode into the var()
					// fallback (`fill:var(--lp-ld-3-0,color-mix(...)!important)`), which the engine drops at
					// parse time: the declaration vanished, and with it every marks rule (`fill: <pair>
					// !important`), so the player showed the shipped paint under a finished deck's ink.
					// It is peeled off here and put back after the var(), where it belongs.
					const important = /\s*!important\s*$/i.test(decl.value);
					const raw = unmask(important ? decl.value.replace(/\s*!important\s*$/i, '') : decl.value);
					const baseArm = resolveLightDark(raw, 0).trim();
					// A rule the deck never renders gets no copies, whether the pair rides a custom property or
					// sits in a real one (a chart finish's placing rule writes `fill: light-dark(…)` on a pie
					// wedge): about thirty scoped copies of a rule for a mark the deck does not have cost a bar
					// deck 25 KB, and the light arm it keeps paints nothing.
					if ((unrendered ??= !rendered(sel))) {
						edits.push({ start: decl.start, end: decl.end, text: `${baseArm}${important ? ' !important' : ''}` });
						continue;
					}
					const light = resolveChain(baseArm);
					const dark = resolveChain(resolveLightDark(raw, 1).trim());
					// A pair whose arms resolve the same switches nothing — a one-armed
					// `light-dark(x)`, or a pair written with both arms alike. Left exactly as the
					// light collapse would have left it, so it costs no token and no rule.
					if (light === dark) continue;
					const name = `--lp-ld-${found.length}-${pairs.length}`;
					pairs.push({ name, light, dark });
					edits.push({ start: decl.start, end: decl.end, text: `var(${name},${baseArm})${important ? ' !important' : ''}` });
				}
				if (pairs.length) found.push({ selector: prelude, at, pairs });
			}
			i = j;
			start = j;
		}
	};
	walk(0, masked.length, []);
	if (!edits.length) return { css, darkBlock: '' };

	// Splice back to front so an earlier edit never shifts a later offset.
	let out = masked;
	for (const edit of [...edits].reverse()) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);

	const blocks = [];
	for (const scope of SCHEME_SCOPES) {
		for (const rule of found) {
			const body = rule.pairs.map((pair) => `${pair.name}:${pair[scope.arm]}`).join(';');
			let text = `${scopeSelector(rule.selector, scope)}{${body}}`;
			// Innermost first, so the original's own condition ends up OUTSIDE the scheme media
			// query the scope may add — `@media print{@media (prefers-color-scheme:dark){…}}`.
			if (scope.media) text = `${scope.media}{${text}}`;
			// A condition is re-emitted as written. The picked-ink guard's `light-dark(red, red)` origin
			// is a FEATURE PROBE, kept on purpose (see SUPPORTS_PROBE below).
			for (const condition of [...rule.at].reverse()) text = `${condition}{${text}}`;
			blocks.push(text);
		}
	}
	return { css: unmask(out), darkBlock: unmask(blocks.join('')) };
}

/**
 * The declarations inside one rule body, split on TOP-LEVEL semicolons, each carrying the
 * absolute offsets of its VALUE in the source string — the caller rewrites values in place,
 * so a re-find by text would be ambiguous the moment two rules share a value (and they do:
 * the same four-layer shadow recipe appears twice in the kanban block alone).
 *
 * Paren-aware, so a `;` inside a `var()`/`color-mix()` argument list could never split a
 * declaration. Values keep their internal whitespace — a `box-shadow` layer list is not
 * reformattable — and are returned unresolved, so the caller picks the arm it wants.
 *
 * @param {string} text the whole stylesheet
 * @param {number} from first offset of the rule body
 * @param {number} to one past the last offset of the rule body
 * @returns {{prop: string, value: string, start: number, end: number}[]}
 */
function declarations(text, from, to) {
	const out = [];
	let depth = 0;
	let start = from;
	for (let i = from; i <= to; i++) {
		const ch = text[i];
		if (ch === '(') depth += 1;
		else if (ch === ')') depth -= 1;
		if (i !== to && !(ch === ';' && depth === 0)) continue;
		const part = text.slice(start, i);
		const colon = part.indexOf(':');
		if (colon !== -1) {
			const prop = part.slice(0, colon).trim();
			const raw = part.slice(colon + 1);
			const lead = raw.length - raw.trimStart().length;
			const value = raw.trim();
			if (prop && value) {
				out.push({ prop, value, start: start + colon + 1 + lead, end: start + colon + 1 + lead + value.length });
			}
		}
		start = i + 1;
	}
	return out;
}

/**
 * Every custom property a stylesheet declares AT `:root`, mapped to its light-resolved
 * value, last declaration winning as the cascade says.
 *
 * SCOPED TO `:root`, and that scoping is load-bearing for both of `themeDualMode`'s
 * consumers — the `deepFlatten` chain and the derived-token closure. Both answer the same
 * question ("what does `var(--x)` resolve to on the element these declarations land on")
 * and both land their output on `:root` plus every slide section, so only a `:root`
 * declaration is an admissible answer. The engine and themes also declare custom
 * properties inside LAYOUT rules: `--elevation-card` on `section.card-lift-on`,
 * `--pill-border` on an nth-child arm, `--bg-inverse` on `section.print`, the whole
 * `--fs-*` type scale on size classes. Measured on `dist/feybon.css` +
 * `palettes/indaco/indaco.css`: 405 of 567 candidate tokens have at least one declaration outside
 * `:root`. Reading those is wrong twice over — the closure hoisted them onto EVERY slide at
 * (0,7,1), outranking the very rules they were read from (a `_class: card-lift-off` slide got the
 * lifted card's shadow back), and the flattener took the print band's ink for a theme
 * token (#1637).
 *
 * A selector qualifies only when `:root` is its own SUBJECT — `:root`,
 * `:root[data-lp-scheme=dark]`, or a list with such an arm. `:root[…] .feybon-bg` does
 * NOT: its subject is a descendant, so its declarations land on that descendant.
 *
 * CONDITION-BLIND, and that is a live limitation rather than a settled one: the rule scan
 * walks into `@media` / `@supports` bodies and reads a `:root` block there as if it always
 * applied. Nothing ships one today (zero nested `:root` blocks in `dist/feybon.css`; the
 * themes carry no `@media` at all), so the flatten map is exact — but a future
 * `@media print{:root{--bg:white}}` would poison it the way `section.print` did, and the
 * fix then is to skip at-rule-nested blocks, not to widen the subject test.
 *
 * @param {string} noComments stylesheet text with CSS comments already stripped.
 * @returns {Map<string,string>} token name → light-resolved value (may still hold `var()`).
 */
/**
 * The B-column of a root-family compound, or -1 when `:root` is not the subject.
 *
 * WHY A NUMBER AND NOT A BOOLEAN. Both collectors below took the LAST declaration of a
 * token and called it the cascade winner. That is only true at equal specificity, and it
 * stopped being true when the palettes began declaring the status trio at BOTH `:root`
 * and `:root:root` (#1698): the engine bundle is concatenated after the palette and
 * declares the same tokens at `:root`, so last-wins handed the dark block base's trio
 * while the light base — which honors real specificity — kept the palette's. One
 * exported `--player` file, two different greens depending on the viewer's scheme
 * toggle, and no ratio gate can see it because both values clear their bar.
 *
 * Scored the way CSS scores it: `:root` is 1, `:root:root` is 2, a qualifier adds 1. A
 * selector whose subject is not `:root` returns -1 and is not root-scoped at all.
 */
function rootSpec(selectorList) {
	let best = -1;
	for (const raw of String(selectorList).split(',')) {
		const t = raw.trim();
		if (!/^:root(?:\[[^\]]*\]|:(?!:)[a-z-]+(?:\([^()]*\))?)*$/.test(t)) continue;
		// `:where()` contributes ZERO, so its contents are removed before anything is
		// counted — `:root:where(.x)` is (0,1,0), not (0,2,0), and `:where(:root)` is 0.
		// Counting the group as a qualifier scored both one too high, which is the wrong
		// direction here: it would let a zero-specificity block outrank a real `:root`.
		const bare = t.replace(/:where\([^()]*\)/g, '');
		const roots = (bare.match(/:root/g) || []).length;
		const quals = (bare.match(/\[[^\]]*\]|:(?!:)[a-z-]+(?:\([^()]*\))?/g) || [])
			.filter((q) => !/^:root$/.test(q)).length;
		best = Math.max(best, roots + quals);
	}
	return best;
}

function rootScopedDecls(noComments) {
	const vals = new Map();
	const spec = new Map();          // token -> the root specificity that set its value
	const declAny = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]+?)\s*(?=[;}])/g;
	const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
	let rule;
	let d;
	while ((rule = ruleRe.exec(noComments))) {
		const sp = rootSpec(rule[1]);
		if (sp < 0) continue;
		declAny.lastIndex = 0;
		// The `}` is re-appended because the declaration matcher closes on a `;` or `}`
		// lookahead: scanning the block body alone silently drops the LAST declaration of
		// every block, which is where a theme's override most often sits.
		const block = `${rule[2]}}`;
		// `>=` so an equal-specificity later declaration still wins — plain source order,
		// which is the old behavior — while a LOWER-specificity later one no longer does.
		while ((d = declAny.exec(block))) {
			if (sp < (spec.get(d[1]) ?? -1)) continue;
			vals.set(d[1], resolveLightDark(d[2], 0).trim());
			spec.set(d[1], sp);
		}
	}
	return vals;
}

/**
 * Split a stylesheet into a light-default base plus an explicit dark-override block,
 * eliminating the runtime dependency on the CSS `light-dark()` function (see
 * resolveLightDark for why that dependency is fatal on older WebKit). Returns:
 *   · base      — the CSS with every `light-dark(L, D)` collapsed to L (the light
 *                 value), so the deck renders correctly in light mode on ANY engine.
 *   · darkBlock — the dark values, as a small standalone rule set that applies when
 *                 the user picks dark (`:root[data-lp-scheme=dark]`) OR the OS prefers
 *                 dark and the user hasn't overridden to light
 *                 (`@media(prefers-color-scheme:dark) :root:not([data-lp-scheme=light])`).
 *
 * Every dual-mode token in Feybon's THEMES is a `--custom-prop: …light-dark(…)…`
 * declaration on `:root`, so consolidating those dark values onto
 * `:root[data-lp-scheme=dark]` is complete for them: custom properties on :root inherit to
 * the whole tree. LAYOUT CSS also declares tokens on its own selectors; see SCOPE.
 *
 * SCOPE — the dark decls are hoisted onto a flat `:root[data-lp-scheme=dark]` without
 * their original selector context, which is correct ONLY for a `:root` token. A pair on any
 * other selector — `section.heatmap{--heatmap-pole:light-dark(a,b)}` — hoisted that way
 * lands on :root, where it cannot beat the element-level light base, so the token stays light
 * in dark mode. This docblock used to call that shape hypothetical; 66 declarations shipped
 * it (heatmap, the chart-frame hues, flowchart, hub-spoke, quadrant, callouts). They now go
 * through hoistRuleLightDark's in-place indirection instead and are skipped here; the
 * regression test is `themeDualMode switches a layout-scoped token on its own element`
 * in test/unit/export/html-player.test.js.
 *
 * Comments are stripped first, so a `light-dark(` (or an unbalanced paren) inside a
 * theme comment can't be collected as a phantom dark declaration.
 *
 * The darkBlock is emitted as its OWN <style id="feybon-dual-mode">, which the CSS
 * prune skips by id (it prunes the largest OTHER block, the deck's feybon.css), so it
 * never touches it: its `:root[data-lp-scheme=dark]` selector matches nothing at prune time (the
 * attribute is set only on toggle) and would otherwise be dropped.
 */
// Bounded on both sides by a non-identifier character, so `.my-chart-finish-tone` is not one.
const MARKS_ARM = new RegExp(`(?<![\\w-])(?:${marks.CHART_FINISH_TOKENS.join('|')})(?![\\w-])`);

/**
 * Drop every chart-finish rule (lib/plugins/chart-family/chart-family.styles.generated.css)
 * that matches nothing in the deck, BEFORE the sheet is split into its light base and dark
 * block. A finish is always on and its ~420 rules repaint with `light-dark()`, so
 * `themeDualMode` would copy every one into `#feybon-dual-mode` once per scheme scope:
 * 1.37 MB of rules for marks the deck does not have, in a block the prune never touches. That
 * block then outweighed the deck stylesheet, and the prune, picking its target by size, pruned
 * the wrong one. Every slide wears a finish now (resolve-chart-finish.js: a look with no absent
 * state), so what decides is the MARKS: a deck with no chart keeps no finish rule here, and a deck
 * with one keeps the rules for the marks it draws, for the finish its sections carry.
 *
 * Only a rule whose selector names a finish class is a candidate; everything else passes
 * through as written. `matches(selector)` is the host's real-DOM test; a rule is kept when
 * any of its selectors matches, and a selector that throws counts as a match (keep on doubt).
 * A conditional group (`@supports`) emptied by the drop goes with it. Text is cut, never
 * re-serialized: what it keeps is the text it was given, less any literal U+E000/U+E001,
 * which `maskCss` strips from every sheet it reads (as `themeDualMode` already does).
 *
 * @param {string} css
 * @param {(selector: string) => boolean} matches
 * @returns {string}
 */
export function dropUnusedMarksRules(css, matches) {
	const text = String(css);
	if (!MARKS_ARM.test(text)) return text;
	const { masked, unmask } = maskCss(text);
	const keep = (prelude) =>
		splitTopLevelCommas(prelude).some((sel) => {
			try {
				return matches(sel);
			} catch {
				return true;
			}
		});
	// Returns the kept text of masked[from, to), whether anything survived in it, and whether
	// a finish rule was cut from it.
	const walk = (from, to) => {
		let out = '';
		let live = false;
		let cut = false;
		let i = from;
		let start = from;
		while (i < to) {
			const c = masked[i];
			if (c === '}' || c === ';') {
				i += 1;
				out += masked.slice(start, i);
				start = i;
				continue;
			}
			if (c !== '{') {
				i += 1;
				continue;
			}
			let depth = 1;
			let j = i + 1;
			for (; j < to && depth > 0; j++) {
				if (masked[j] === '{') depth += 1;
				else if (masked[j] === '}') depth -= 1;
			}
			const prelude = masked.slice(start, i).trim();
			// The prelude runs from the last `}` or `;`, so a comment in front of the rule rides in
			// it. Stripped before the test and the split: a comment naming a finish class must not
			// make a plain rule a candidate, and a comma in one must not split off a selector that
			// throws and keeps a finish rule on doubt.
			const unmasked = unmask(prelude).replace(/\/\*[\s\S]*?\*\//g, '').trim();
			if (/^@(?:media|supports|container|layer)\b/i.test(prelude)) {
				const inner = walk(i + 1, j - 1);
				if (inner.live || !inner.cut) {
					out += `${masked.slice(start, i + 1)}${inner.out}}`;
					live = true;
				} else {
					cut = true; // a group this emptied is cut whole, prelude and all
				}
			} else if (!prelude.startsWith('@') && MARKS_ARM.test(unmasked) && !keep(unmasked)) {
				cut = true; // the rule matches nothing in this deck
			} else {
				out += masked.slice(start, j);
				live = true;
			}
			i = j;
			start = j;
		}
		out += masked.slice(start, to);
		return { out, live, cut };
	};
	return unmask(walk(0, masked.length).out);
}

/** Split a selector list at its top-level commas (a comma inside `:is(…)` stays put). */
function splitTopLevelCommas(list) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < list.length; i++) {
		const c = list[i];
		if (c === '(' || c === '[') depth += 1;
		else if (c === ')' || c === ']') depth -= 1;
		else if (c === ',' && depth === 0) {
			parts.push(list.slice(start, i).trim());
			start = i + 1;
		}
	}
	parts.push(list.slice(start).trim());
	return parts.filter(Boolean);
}

/*
 * THE @supports FEATURE PROBE survives the export. The picked-ink guard (`SUPPORTS` in
 * tools/build-chart-finish-css.js) tests a relative color over `light-dark(red, red)`. In the player that
 * probe is not a dependency on light-dark(): an engine without it reads the condition as false and
 * takes the rule's plain, curated ink, which is the point. Chromium 119-122 have relative color but no
 * light-dark(), and they CRASH the renderer on a relative color over a color-mix() origin (measured in
 * Chromium 121: even CSS.supports on that shape takes the page down), which every picked ink is; the
 * probe sends them to the plain ink. Flattening it to `red` (as #3312 first did) handed them the crash.
 * So `light-dark(` inside an @supports prelude is swapped for a placeholder before any flattening pass
 * and restored after; declarations are flattened exactly as before.
 */
const SUPPORTS_PROBE = 'lp-supports-probe(';
// The swap runs on MASKED text (comments, strings and url() hidden behind placeholders by maskCss, the same
// masker resolveLightDark uses), and a prelude may not cross a `;` or `}`. A comment that merely mentioned
// @supports otherwise opened a "prelude" that ran on to the next `{` and shielded a real declaration, and a
// plain comment strip would cut through a string such as `content:"/*"` (#3312 review).
const keepSupportsProbes = (css) => {
	const { masked, unmask } = maskCss(css);
	return unmask(masked.replace(/@supports[^{};]*\{/g, (prelude) => prelude.split('light-dark(').join(SUPPORTS_PROBE))); // regex-ok: runs over the engine's own masked stylesheet, and a match stops at the prelude's `{` and never crosses `;` or `}`
};
const restoreSupportsProbes = (css) => css.split(SUPPORTS_PROBE).join('light-dark(');

export function themeDualMode(sheet, opts) {
	const css = keepSupportsProbes(String(sheet));
	const { base, darkBlock } = themeDualModeFlat(css, opts?.matches);
	return { base: restoreSupportsProbes(base), darkBlock: restoreSupportsProbes(darkBlock) };
}

function themeDualModeFlat(css, matches) {
	// String-aware, like every other scan here: a bare `/\*…\*/` regex reads a `"/*"` inside a
	// `content:` string as a comment opener and eats every rule up to the next real comment. The
	// rules it ate used to survive by accident, because a garbled prelude scored -1 and an
	// off-`:root` pair was still hoisted; now that such a pair is skipped, they would be lost.
	const commentless = maskCss(css, { dropComments: true });
	const noComments = commentless.unmask(commentless.masked);

	// Map every `:root` custom property to its light-resolved value (literal OR a var()
	// chain) so the dark values can be flattened to literals with ZERO indirection. The
	// dark arm of a surface token is authored as a literal or as a MULTI-HOP chain like `var(--bg-inverse)` → `var(--brand-canvas)`
	// → a literal. FLATTENING the whole chain is the fix for the on-device dark-mode
	// failure: an older in-app WebKit that can't resolve a custom property whose value is
	// ANOTHER custom property (across <style> blocks) left the token guaranteed-invalid,
	// so `background:var(--bg,#fff)` fell back to WHITE. A literal can't fail that way.
	//
	// SCOPED TO `:root`, for the same reason the derived-token pool below is (#1637). This
	// map answers "what does `var(--x)` resolve to ON THE ELEMENT these decls land on" —
	// `:root` and every slide section — so only a `:root` declaration is an admissible
	// answer. Scanning the whole sheet let the LAST declaration anywhere win, and the last
	// `--bg-inverse` in the bundle is `section.print{--bg-inverse:
	// var(--print-bg-inverse)}` → `#ECECEC`. So atelier's `--on-accent:
	// light-dark(#F0EDE6, var(--bg-inverse))` flattened its dark arm to the print
	// band's near-white instead of `#0F0E0C`, and the whole `--on-accent-*` family with it:
	// `examples/accent-on-accent.md` slide 5 shipped its headline at 1.24:1 on the accent
	// rail (13.0:1 in the reference render). A layout-scoped declaration is now simply
	// absent from the map, so `deepFlatten` leaves that `var()` intact — a missed flatten,
	// never a wrong color.
	const baseVals = rootScopedDecls(noComments);

	const darkDecls = [];
	const lightDecls = [];
	const darkKeys = new Set();
	const declRe = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]*light-dark[^;{}]*?)\s*(?=[;}])/g;
	let m;
	while ((m = declRe.exec(noComments))) darkKeys.add(m[1]);
	declRe.lastIndex = 0;
	// Resolve each `var(--x)` to its final literal by following the base chain — but STOP
	// at a `--x` that is itself a dark decl (a `var(--accent)` in a dark value must keep
	// referencing the DARK --accent redefined in THIS block, not the light base literal),
	// and guard cycles via `seen`. Only substitute when the chain resolves with NO var()
	// left; an unresolvable/unknown var (or a paren-bearing fallback the regex can't span)
	// is left intact — at worst a missed flatten, never a wrong color.
	const deepFlatten = (value, seen) =>
		value.replace(/var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,[^()]*)?\)/g, (full, name) => {
			if (darkKeys.has(name) || seen.has(name) || baseVals.get(name) === undefined) return full;
			const resolved = deepFlatten(baseVals.get(name), new Set(seen).add(name)).trim();
			return /var\(|light-dark\(/.test(resolved) ? full : resolved;
		});
	// Pairs written in a REAL property are the same contract as the token pairs below —
	// nothing the player ships may depend on the `light-dark()` function — split only by where
	// the pair happens to be written, so they are collected from the SAME sheet and emitted
	// into the SAME trailing block. They route through a private custom property instead of a
	// scoped copy of the rule, because a copy would reorder the cascade for that property
	// (hoistRuleLightDark). Their dark arms take the same `deepFlatten` the tokens take, and
	// for the same reason: no shipped value may resolve one custom property through another.
	//
	// The rewritten sheet is what the light base is then collapsed from — the pairs it still
	// carries are the CUSTOM-PROPERTY ones this function handles itself.
	const { css: withVars, darkBlock: ruleBlock } = hoistRuleLightDark(css, (value) => deepFlatten(value, new Set()), matches);
	const base = resolveLightDark(withVars, 0);

	// ONE ENTRY PER TOKEN, chosen the way the cascade would choose it, rather than every
	// occurrence pushed in source order. The emitted block is flat, so the last entry won —
	// which is right only at equal specificity. Walking rules (rather than the flat decl
	// scan this replaced) is what makes the enclosing selector, and therefore `rootSpec`,
	// available at all. A pair hoistRuleLightDark could not take scores -1 here and keeps the
	// old last-wins behavior among its peers, the fallback described above.
	const best = new Map();          // token -> { sp, i, dark, light }
	const ruleWalk = /([^{}]+)\{([^{}]*)\}/g;
	let rule;
	let i = 0;
	// Over the REWRITTEN sheet: a layout-scoped pair hoistRuleLightDark took now reads
	// `--x:var(--lp-ld-…)`, so it is no longer a pair here, while one it could not take still is
	// and falls back to this block. The fallback is what the walk above cannot reach.
	const walked = maskCss(withVars, { dropComments: true });
	const walkedText = walked.unmask(walked.masked);
	while ((rule = ruleWalk.exec(walkedText))) {
		const sp = rootSpec(rule[1]);
		declRe.lastIndex = 0;
		const block = `${rule[2]}}`;
		// Every custom-property declaration, in source order. A pair (one with light-dark()) is
		// collected as before. A later `:root` declaration WITHOUT light-dark() still overrides an
		// earlier pair, as the cascade does: a11y-base re-declares `--on-pass-mark: var(--on-mark)`
		// over onyx's curated `light-dark(#FFFFFF, #FFFFFF)`, and a pair-only scan never saw it, so
		// the player shipped onyx's white ink on an a11y dark slide where the browser shows the
		// near-black one (#3312: the risk key's numbers 3-6 at about 1.1:1 on their discs). Only a
		// token already held as a pair is replaced, and only by a root-level declaration at the same
		// or higher specificity; it is re-emitted as written, so a var() in it resolves on the
		// element the block lands on, the way the derived tokens below do. `ruleWalk` sees only the
		// innermost rule, so a `:root` rule inside an `@supports not (…)` or `@media` fallback reads as
		// unconditional here, for pairs and plain overrides alike. No shipped sheet nests a `:root` token
		// rule that way (checked for #3312); one that does must be handled before it ships.
		const anyDecl = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]*?)\s*(?=[;}])/g; // regex-ok: recheck cannot model look-ahead; it runs over one rule body of the engine's own stylesheet, the same shape and input as declRe above
		let dm;
		while ((dm = anyDecl.exec(block))) {
			const prev = best.get(dm[1]);
			if (!/light-dark\(/.test(dm[2])) {
				if (sp < 0 || !prev || prev.sp > sp) continue;
				i += 1;
				best.set(dm[1], { sp, i, dark: `${dm[1]}:${dm[2]}`, light: `${dm[1]}:${dm[2]}` });
				continue;
			}
			i += 1;
			// Higher specificity wins; at a TIE the later declaration does, which is plain
			// source order and the behavior this replaced. `i` only ever increases, so the
			// tie arm is a statement of intent rather than a branch that fires — spelled out
			// so a future reader does not have to re-derive which way the tie goes.
			if (prev && prev.sp > sp) continue;
			best.set(dm[1], {
				sp,
				i,
				dark: `${dm[1]}:${deepFlatten(resolveLightDark(dm[2], 1).trim(), new Set())}`,
				// The mirror set, flattened the same way — what a section PINNED to light needs
				// when the rest of the player is in dark (see the per-section pins below).
				// `deepFlatten` stops at a `darkKeys` name, which is exactly right here too: a
				// light value referencing another dual-mode token must keep referring to the
				// value in force on THIS element.
				light: `${dm[1]}:${deepFlatten(resolveLightDark(dm[2], 0).trim(), new Set())}`,
			});
		}
	}
	for (const v of best.values()) {
		darkDecls.push(v.dark);
		lightDecls.push(v.light);
	}
	if (!darkDecls.length) return { base, darkBlock: ruleBlock };

	// DERIVED tokens — the half this block used to miss. Only declarations that literally
	// contain `light-dark()` were re-emitted, but a theme also defines tokens IN TERMS OF
	// those: `--on-cat-pale: var(--text-heading)`, `--status-pass: var(--pass)`, the `--seq-*`
	// and `--diagram-*` families. A custom property is substituted where it is DECLARED, so
	// `:root{--on-cat-pale:var(--text-heading)}` resolves against the LIGHT `--text-heading`
	// at `:root` and the section inherits that already-resolved value — pinning the surface
	// dark while the ink on it stays light. Measured on a `list-steps capsule dark` slide in
	// light scheme: 11.97:1 before, 2.80:1 after, near-black step badges on jewel-tone fills.
	//
	// They are re-emitted VERBATIM rather than resolved. Re-declaring `--on-cat-pale:
	// var(--text-heading)` on the pinned section moves the substitution to that element, so
	// the var() lookup finds the pinned value and the whole derived family follows for free —
	// no second resolver to keep honest, and it works for any depth of chain.
	//
	// Transitive: `--b: var(--a)` where `--a` is itself derived has to come along, and after
	// the ones it depends on. Bounded by the token count, so the fixed point terminates.
	const derivedDecls = [];
	{
		// The same `:root`-scoped map `deepFlatten` reads. Sharing it is not just thrift: the
		// two consumers are asking the SAME question — what a token resolves to on the element
		// these declarations land on — so a second scan with a second scope rule is exactly how
		// #1637 happened.
		const pool = baseVals;
		const known = new Set(darkKeys);
		for (let pass = 0; pass < pool.size; pass++) {
			let grew = false;
			for (const [name, value] of pool) {
				// A `light-dark()` token is already re-emitted as a light/dark pair above.
				if (known.has(name)) continue;
				const refs = [...value.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)].map((r) => r[1]);
				if (!refs.some((r) => known.has(r))) continue;
				known.add(name);
				derivedDecls.push(`${name}:${value}`);
				grew = true;
			}
			if (!grew) break;
		}
	}
	const derived = derivedDecls.length ? `${derivedDecls.join(';')};` : '';
	const body = `${darkDecls.join(';')};${derived}`;
	const lightBody = `${lightDecls.join(';')};${derived}`;
	// Two DEFAULT-NEUTRAL dark rules, plain attribute selectors + literal values (no
	// light-dark(), no var() indirection — all supported on pre-2016 WebKit). Which one
	// (if any) fires is decided by the data-lp-scheme value the export BAKES onto <html>,
	// matching the mode the deck was AUTHORED for — the sender's choice of light / dark /
	// system (document fidelity: a shared deck opens the way the sender made it):
	//   · [data-lp-scheme=dark]   → the sender pinned DARK: always dark.
	//   · [data-lp-scheme=system] + a system-dark receiver → follow the OS (the sender
	//     chose to DEFER to the receiver). System + light OS, and [data-lp-scheme=light],
	//     both fall through to the light base.
	// The in-player toggle overrides for one viewer by flipping the attribute to a
	// concrete light/dark. Note the system rule keys on =system (not :not([=light])), so a
	// pinned light/dark export is NEVER touched by the receiver's OS.
	//
	// The tokens are set on :root AND directly on every slide section. The :root copy
	// themes the page + everything via inheritance; the section copy is belt-and-
	// suspenders for the reported "page flips but slides don't" — an older engine that
	// repaints :root on a custom-property change but doesn't re-propagate the new value
	// down to already-laid-out deep section subtrees. Setting `--bg` etc. ON the section
	// makes `background:var(--bg)` read the section's OWN (dark) value, no :root
	// inheritance needed. Harmless in light mode (attribute=light → sections use :root).
	//
	// PER-SECTION SCHEME PINS. `light-dark()` resolves against the ELEMENT's own
	// `color-scheme`, and Feybon pins that per slide: `section.dark` (a `_class: dark`
	// slide, and every slide of a `color-mode: dark` deck) flips the section to dark;
	// `section.light` / `section.color-light` pin it light; `section.print` remaps the
	// whole band to its own `--print-*` literals. Collapsing `light-dark()` away erases
	// those pins, so the player used to theme a pinned section by the VIEWER's toggle
	// instead of the author's choice — and the failure was silent-then-invisible: a
	// `color-mode: dark` deck toggled to light gave every slide light surfaces while the
	// bookends kept painting `--text-display` (a constant #FFFFFF, no light-dark() pair,
	// so nothing here touches it) → white ink on a white canvas, title/divider/closing
	// blank. It read fine in dark only by luck: the page behind was dark too.
	//   · `.dark`  → the dark literals in BOTH player schemes.
	//   · `.light`/`.color-light` → the light literals even when the player is dark.
	//   · `.print` → excluded from the blanket rule so its own remap survives (its band
	//     is literals already, so it needs no restore rule of its own).
	// `.color-system` / `.color-inherited` are deliberately NOT pinned: both defer (to the
	// OS, to the host), which in a standalone player IS the toggle — the blanket behavior.
	// Written with chained `:not(.x)` / one arm per class rather than `:is()`/`:not(a,b)`:
	// the selector-list forms are Safari-14-era, and an engine that can't parse one drops
	// the WHOLE rule — which here would silently un-theme dark mode. Single-class `:not()`
	// is CSS3 and as old as the rest of this block's vocabulary.
	const PIN_LIGHT = ['.light', '.color-light', '.cover-light'];
	const PIN_EXCLUDE = ':not(.dark):not(.light):not(.color-light):not(.cover-light):not(.print)';
	// The blanket rule targets :root (the chrome + article inherit from it) and every
	// UNPINNED section.
	const sel = (scope) => `${scope},${scope} section[data-feybon-slide]${PIN_EXCLUDE}`;
	const NOT_ALWAYS_DARK = ALWAYS_DARK.map(({ cls }) => `:not(${cls})`).join('');
	const flipLight = (scope) => `${scope},${scope} section[data-feybon-slide]${PIN_EXCLUDE}${NOT_ALWAYS_DARK}`;
	// Higher specificity than the deck's own token rule on either host — the CLI ships the
	// theme on `:root` (0,1,0), the Studio on Marpit's packed `:where(section):not([\20
	// root])` (0,1,1) — and later in source order than both, since this rides its own
	// <style> after them.
	// `:not(.print)` for the same reason the `.dark` rule three lines below carries it, and it
	// was missing here: a slide CAN hold both classes (a `color-mode: print` deck with a
	// `_class: … light` slide renders `class="light print …"`, which the engine allows because
	// print is non-droppable). These rules are (0,4,1) and `section.print` is (0,1,1), so
	// without the exclusion a toggle to dark silently replaced the B&W-safe print band with the
	// theme's light colors on that slide — a contract break rather than a legibility one, which
	// is exactly the kind that ships unnoticed.
	const pinned = (scope) =>
		PIN_LIGHT.map((c) => `${scope} ${keepAlwaysDark(c)}:not(.print)`).join(',');
	const darkBlock =
		// An author-pinned dark section is dark in EVERY player scheme, so this one is
		// unconditional — outside both the attribute rule and the media query.
		//
		// `:not(.print)` is load-bearing. Without it this (0,2,1) rule outranks
		// `section.print` (0,1,1), so a `_class: dark` slide inside a `color-mode: print`
		// deck — a combination `lib/core/color-mode.js` deliberately allows, since print is
		// non-droppable — got the dark canvas under the print band's `#111111` ink: 1.10:1,
		// measured, on a slide that read 18.88:1 before. That is the same white-on-white
		// shape this block exists to fix, reintroduced on a different class pair.
		//
		// A DECK-WIDE dark deck no longer relies on this rule at all: the player's toggle
		// adds and removes the `dark` class itself, so in light scheme the class is gone and
		// nothing here matches. What is left for this rule is exactly what should keep it —
		// a one-off `<!-- _class: dark -->` accent slide inside an unpinned deck.
		`${DARK_SLIDE_SEL}{${body}}` +
		// A BOOKEND IS A DARK PANEL IN EVERY SCHEME, and until now it only got dark TOKENS
		// when the whole root was dark. `section:is(.title, .closing):not(.print)` forces
		// `color-scheme: dark` in the engine and paints `--bg-inverse`, so after a
		// toggle to light the panel stayed dark while `:root` handed it light ink.
		// Measured on `examples/deck-logo-dark-theme.md` p1 (`title silent`) with
		// `check-player-contrast`: a `strong` came back rgb(10,22,40) on rgb(0,61,102),
		// 1.61:1, in the after-the-toggle view.
		//
		// This is the same shape #2158 fixed one level in — the restores live only inside
		// the dark scopes, so the player's LIGHT scheme had no rule re-asserting dark for a
		// slide that never stops being dark. DARK_SLIDE_SEL does not cover it: that one
		// needs an author's `.dark` class, and a plain `title` carries none.
		`${ALWAYS_DARK_SEL}{${body}}` +
		`${sel(':root[data-lp-scheme=dark]')}{${body}}` +
		`${pinned(':root[data-lp-scheme=dark]')}{${lightBody}}` +
		// The no-JS flip (see NJ_DARK_ROOT). A flip to LIGHT must leave the always-dark
		// panels alone — the scripted light scheme gives them no light rule either — so its
		// section arm carves out the bookends and the divider, which ALWAYS_DARK_SEL holds dark.
		`${sel(NJ_DARK_ROOT)}{${body}}` +
		`${pinned(NJ_DARK_ROOT)}{${lightBody}}` +
		`${flipLight(NJ_LIGHT_ROOT)}{${lightBody}}` +
		`@media (prefers-color-scheme:dark){${sel(':root[data-lp-scheme=system]')}{${body}}` +
		`${pinned(':root[data-lp-scheme=system]')}{${lightBody}}` +
		`${flipLight(NJ_SYSTEM_LIGHT_ROOT)}{${lightBody}}}` +
		SYSTEM_LOGO_RULES;
	// The real-property arms go LAST. They are scoped copies of ordinary rules, so they have
	// to sit after the token rules whose values they read — and a restore rule in there must
	// be the last word on its own property.
	return { base, darkBlock: darkBlock + ruleBlock };
}

/** The three-view player CSS. Palette-blind: uses theme tokens (var(--…)).
 *  `narration` adds the caption band + play-control rules; omitted for a deck with no baked
 *  audio, so a silent export carries no rule for chrome it does not have. */
/**
 * @param {boolean} [narration] the deck ships a narration transport (the play control).
 * @param {boolean} [captions] the deck ships a caption TRACK to crawl. Defaults to
 *   `narration`, because for most of this feature's life the two were the same thing —
 *   an audio-only export (captions switched off in the panel) is the case that separates
 *   them, and it must not ship the band's stylesheet for chrome it does not have.
 */
/**
 * The DEFAULT slide canvas — what a deck that declares no `size:` renders at.
 *
 * The player used to hardcode these numbers in nine places, so every deck declaring a
 * non-default `size:` (4K, story, portrait, square, mobile — 87 committed decks)
 * exported a webpage whose content was laid out for its real canvas and then forced into an
 * HD box. The type scale rides `--_sec-1cqi`, which the engine derives from the REAL canvas,
 * so a 4K deck rendered every token at 3x inside a 1280x720 frame: headings overlapping body
 * copy, slides cut off mid-word. Silent — the CLI printed a normal success line and the PDF
 * beside it was correct (#1577).
 *
 * The geometry is now THREADED from the host rather than derived from the document. Both hosts
 * already resolve it (the CLI at its slideW/slideH, the Studio at its w/h) and both write it
 * into the docHtml as a `section[data-feybon-slide]{width;height}` rule — but parsing that
 * back out means regex-reading our own emitted CSS in two different shapes (the Studio strips
 * the `article.feybon >` prefix), with no rule at all in some fixtures, and a deck's authored
 * CSS could carry a lookalike. Explicit data beats parsing your own output; this mirrors the
 * `theme.mode` seam, where both hosts compute and hand in.
 */
export const PLAYER_CANVAS = { w: 1280, h: 720 };

/**
 * The canvas for this export: what the host said, else what the document implies, else the
 * historical default. Exported for the tests that pin each of those three routes.
 *
 * `--_sec-1cqi` / `--_sec-1cqh` are hundredths of the canvas, so x100 recovers it. A partial or
 * nonsense geometry from a host (one axis, a CSS string like '1080px', NaN) falls through to the
 * document rather than half-applying — a mismatched aspect is worse than either source alone,
 * because it clips every slide instead of scaling it.
 */
export function resolveCanvas(data = {}) {
	const px = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
	const w = px(data.width);
	const h = px(data.height);
	if (w && h) return { w, h };
	const doc = String(data.docHtml || '');
	const cqi = doc.match(/--_sec-1cqi:\s*([0-9.]+)px/);
	const cqh = doc.match(/--_sec-1cqh:\s*([0-9.]+)px/);
	if (cqi && cqh) {
		const dw = Math.round(Number.parseFloat(cqi[1]) * 100);
		const dh = Math.round(Number.parseFloat(cqh[1]) * 100);
		if (dw > 0 && dh > 0) return { w: dw, h: dh };
	}
	return { ...PLAYER_CANVAS };
}

/**
 * The no-JS floor's scale ladder, expressed as the FRAME WIDTHS it was tuned to produce.
 *
 * That floor is a scrolling column, so what matters is how wide each slide sits at a given
 * viewport — not a fraction of some canvas. The ladder shipped as fixed fractions of 1280
 * (.28/.40/.56/.72), which silently meant something different for every other canvas: a
 * 1080-wide story deck at .72 is 778px, and a mistake no find-and-replace over "1280" would
 * ever catch, because the literal is not there. Deriving the fraction from these widths keeps
 * the floor identical for an HD deck and correct for the rest.
 */
const NO_JS_FRAME_WIDTHS = [358.4, 512, 716.8, 921.6];
/** The historical literals, kept verbatim so a DEFAULT-size deck's bytes do not move at all. */
const NO_JS_LADDER_HD = ['.28', '.40', '.56', '.72'];

// Toolbar icons the markup uses twice: once on the scripted <button>, once on the no-JS
// <label> that stands in for it (see NJ_DARK_ROOT for why a preview runs with no script).
const ICON_PRESENT = '<svg aria-hidden="true" focusable="false" class="lp-tab-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
const ICON_READ_SLIDES = '<svg aria-hidden="true" focusable="false" class="lp-tab-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="5" rx="1"/><rect x="3" y="10.5" width="18" height="5" rx="1"/><rect x="3" y="18" width="18" height="3" rx="1"/></svg>';
const ICON_MOON = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>';
const ICON_SUN = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

/**
 * The container rules a RE-HOSTED chart figure needs, under any article root. A flow chart
 * (roadmap, progress, …) sizes in `cqi`, which the slide's cell-stage gave it and the article
 * figure has to give back; a spatial one (word-cloud) is one viewBox SVG that fills the
 * figure's width and takes its height from its viewBox. `playerCss()` writes these under `#lp-article` (see the comments there
 * for why each rule exists); the Studio's Reading view writes them under its own root, and
 * `check:render`'s Reading pass lays its article out with the same call. A unit test pins
 * that the player's copy matches this one, so the two hosts cannot drift apart.
 * @param {string} root - the article root selector, e.g. `.st-read-article`
 */
export function rehostContainerCss(root) {
	return [
		`${root} .lp-spatial{container-type:inline-size;width:100%;position:relative}`,
		`${root} .lp-spatial>.chart-body{width:100%;box-sizing:border-box;padding-inline:2%}`,
		`${root} .lp-spatial.word-cloud .word-cloud-canvas{width:100%;height:auto;max-width:none;max-height:none}`,
		`${root} .lp-spatial.word-cloud .wc-svg{height:auto}`,
		`${root} .lp-chart{container-type:inline-size;width:100%;overflow-x:auto}`,
		`${root} .lp-chart>.chart-body{width:100%}`,
	].join('\n');
}

/**
 * The no-JS Present view's fit, as media-query rungs on each axis (see the NO-JS PRESENT
 * comment in playerCss for why it cannot be one formula).
 *
 * Each rung starts at a viewport size `v` and sets the scale that fits the canvas into
 * `v` minus the gutter. Rungs step by 8%, so a slide sits at most 8% under its ideal size
 * and never over it. Width gutters are 16px a side; height gutters are the 48px bar plus
 * 16px above and below the slide.
 * @param {number} CW canvas width
 * @param {number} CH canvas height
 */
function presentFitCss(CW, CH) {
	const num = (n) => String(Math.max(0.05, Math.floor(n * 10000) / 10000)).replace(/^0\./, '.');
	const rungs = (canvas, gutter, from, to) => {
		const out = [];
		for (let v = from; v <= to; v = Math.round(v * 1.08)) out.push([v, num((v - gutter) / canvas)]);
		return out;
	};
	const w = rungs(CW, 32, 280, 3000);
	const h = rungs(CH, 80, 280, 2400);
	return (
		`html:not(.lp-js){--lp-nj-fw:${w[0][1]};--lp-nj-fh:${h[0][1]};--lp-fit-nj:min(var(--lp-nj-fw),var(--lp-nj-fh))}\n` +
		w.slice(1).map(([v, f]) => `@media(min-width:${v}px){html:not(.lp-js){--lp-nj-fw:${f}}}`).join('') +
		'\n' +
		h.slice(1).map(([v, f]) => `@media(min-height:${v}px){html:not(.lp-js){--lp-nj-fh:${f}}}`).join('')
	);
}

export function playerCss(narration = false, captions = narration, canvas = PLAYER_CANVAS, guide = false) {
	const CW = canvas.w;
	const CH = canvas.h;
	const ladder =
		CW === PLAYER_CANVAS.w
			? NO_JS_LADDER_HD
			: NO_JS_FRAME_WIDTHS.map((px) => String(Math.round((px / CW) * 10000) / 10000).replace(/^0\./, '.'));
	return `
:root{color-scheme:light dark}
html,body{margin:0;padding:0;background:var(--bg,#fff)}
/* iOS Safari takes a slide, wider than a phone's screen, for a wide page and enlarges its long text: words ran up to 48% too wide
   (#4699). The slide's own type scale is the contract, as in the Studio (slideBox, docs/src/playground/frame-css.js). */
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
/* THE CONTROLS' LOOK comes from the shared control layer (lib/ui/README.md): the same tokens the
   Studio's ui/ components read, inlined at build time (tools/build-controls.js), so the player never
   leans on a custom property that resolves to another. The rules below this point own LAYOUT only
   (where a control sits, how big a touch target is); a radius, color, shadow, ring or type value
   written here instead fails checkControlLayer (tools/check-ownership.js). */
${CONTROL_CSS.button}${CONTROL_CSS.bar}${CONTROL_CSS.menu}
/* FLEX-COLUMN SHELL (JS path). The player is a column: the bar (flex:none) on top,
   the app filling the rest. Height is the VISIBLE viewport (100svh — the small
   viewport, i.e. with the browser's own chrome shown, so nothing sits under it;
   100vh is the pre-svh fallback). This is what makes Present center correctly on a
   mobile in-app browser: the stage is a flex child sized to real visible space, so
   place-items:center centers in what the eye sees — no position:fixed, no
   JS-measured height, no layout-vs-visual-viewport mismatch to misreport. The no-JS
   floor (html:not(.lp-js), bottom of this sheet) keeps the old scrolling document. */
.lp-js body{display:flex;flex-direction:column;height:100vh;height:100svh;overflow:hidden}
.lp-js #lp-bar{position:relative;flex:none}
.lp-js #lp-app{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;position:relative}
/* Marp-equivalent chrome the CLI's own docHtml bakes in (feybon.js's
   marpSystemCss) but the browser render path's docHtml does not — so it belongs
   HERE, in the one assembler both paths share (HARD RULE #1), closing the gap for
   every host instead of only the CLI. Without it, a Studio-exported deck with a
   \`describe:\` comment ships its accessible-description <p> fully VISIBLE (no
   sr-only rule to hide it) — it renders as a stray extra paragraph of body text on
   the slide itself, duplicating what the heading/body already say, in Present AND
   Read Article — and any deck's page-number span goes uninitialized (the digits
   have nowhere to come from without the content:attr() binding). */
section[data-feybon-pagination]::after{content:attr(data-feybon-pagination)}
aside.feybon-notes,aside.feybon-handout{display:none!important}
.feybon-description{position:absolute!important;width:1px!important;height:1px!important;
 padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;
 white-space:nowrap!important;border:0!important}
#lp-bar{position:fixed;inset:0 0 auto 0;height:48px;z-index:50;
 background:${CONTROL_VALUES['--ctl-bar-glass']};backdrop-filter:blur(12px)}
/* The title takes the bar's spare width and gives it back first: it is the one item that shrinks, cut off with an
   ellipsis, so the controls to its right never wrap or leave the screen. */
#lp-bar .lp-brand{font-weight:600;color:var(--text-heading,#111);flex:1 1 auto;min-width:min(6em,15vw);font-size:14px;letter-spacing:-.01em;
 overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The view-switcher tabs carry BOTH an icon and a text label at tablet/desktop
   widths, where there's room. Below 560px (phone) the tabs go ICON-ONLY — the
   text label is visually hidden (not removed: every button still carries its
   full aria-label, so a screen reader announces "Present" / "Read · Slides" /
   "Read · Article" exactly as before). "Read · Slides" / "Read · Article" have
   no room to sit beside their icon at phone widths without crowding the
   brand + the notes/fullscreen/mode controls toward the edge — icon-only, at a
   deliberately generous tap-target size, is the reliable fit. */
#lp-bar .lp-tab-icon{flex:none}
@media(max-width:560px){
 #lp-bar{padding:0 8px;gap:.35rem}
 #lp-bar .lp-brand{font-size:12px}
 #lp-bar .lp-seg{gap:1px;padding:2px}
 #lp-bar .lp-seg button,#lp-bar .lp-seg .lp-nj-l{height:auto;padding:10px;gap:0}
 #lp-bar .lp-tab-text{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
 #lp-bar .lp-tab-icon{width:17px;height:17px}
 /* Same crowding complaint applies to these three — bump them toward the tab's
    tap target too (still short of the 44px HIG ideal at this bar height budget,
    but consistent with the tabs instead of visibly smaller). Sizes pinned, not padded: the 36x38 these
    shipped at before the control layer, whatever the layer's line height. */
 #lp-mode,#lp-full,#lp-notes-btn,#lp-bar .lp-nj-mode{width:36px;height:38px;padding:0}
 /* A phone shows the progress line alone: "1 / N" goes, and a tap on the line says where the reader is. */
 .lp-js #lp-count{display:none}
}
/* Visually hidden, still announced. The classic recipe pairs this with margin:-1px to
   pull the 1px box off-screen; absolute positioning already takes it out of flow, and
   clip-path does the hiding, so the margin buys nothing — and HARD RULE #20 keeps
   margins out of this engine's CSS on principle, gated file or not. */
.lp-sr{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
#lp-count{font-variant-numeric:tabular-nums;color:var(--text-muted,#888);font-size:13px;min-width:46px;text-align:center}
/* THE PROGRESS LINE: a thin line along the bar's bottom edge, filled to the share of the deck reached. Its box is
   taller than the line so a finger can hit it, and stays inside the bar so it never takes a tap meant for the slide; a tap shows "3 of 7" for a moment (#lp-progress-tip). Screen readers
   get the exact count from #lp-count-sr, so the line and the tip are aria-hidden. Script-drawn: the no-JS floor has
   no slide index to show. */
#lp-progress,#lp-progress-tip[hidden]{display:none}
.lp-js #lp-progress{display:block;position:absolute;left:0;right:0;bottom:0;height:8px;z-index:1;cursor:pointer;touch-action:manipulation}
#lp-progress-fill{position:absolute;left:0;bottom:0;width:100%;height:2px;transform-origin:0 50%;transform:scaleX(0);
 background:${CONTROL_VALUES['--ctl-progress']};transition:transform ${CONTROL_VALUES['--ctl-duration']} ${CONTROL_VALUES['--ctl-ease-move']}}
#lp-progress-tip{position:absolute;top:calc(100% + 10px);z-index:71;transform:translateX(-50%);pointer-events:none;white-space:nowrap;
 font-variant-numeric:tabular-nums;padding:${CONTROL_VALUES['--ctl-item-pad-y']} ${CONTROL_VALUES['--ctl-item-pad-x']};
 background:${CONTROL_VALUES['--ctl-surface']};color:${CONTROL_VALUES['--ctl-ink']};border:1px solid ${CONTROL_VALUES['--ctl-line']};
 border-radius:${CONTROL_VALUES['--ctl-radius-md']};box-shadow:${CONTROL_VALUES['--ctl-shadow-md']};
 font-family:${CONTROL_VALUES['--ctl-font']};font-size:${CONTROL_VALUES['--ctl-font-size-xs']};line-height:${CONTROL_VALUES['--ctl-line-height-xs']}}
@media(prefers-reduced-motion:reduce){#lp-progress-fill{transition:none}}
/* THE VIEW PICKER, drawn by the script only in a player inside a --lenses file, when the file sends its list of
   views (lib/export/lens-handover.js). Its look is the control layer's menu (.lx-ctl-menu, .lx-ctl-item); these rules
   only place it: under its trigger, right-aligned, never wider than the screen. */
#lp-view{position:relative;flex:0 1 auto;min-width:0;display:flex}
/* Wide screens show the name, as the Studio's picker does; it truncates, and both it and the title keep a floor, so
   neither vanishes. Phones keep the icon and chevron (max-width:560px), down to 340px: the full deck's icon is the
   Read · Article tab's, so the chevron is what says this one opens a menu. */
#lp-view-btn{max-width:100%;min-width:0}
#lp-view-btn .lp-view-text{min-width:4em;max-width:14em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* A phone keeps the pill's shape (its icon and chevron) and drops the name, which stays its accessible name: the
   name and the deck title cannot both fit beside the other controls. Fixed, like its neighbors, so it never squeezes.
   After the rules above, which it overrides. */
@media(max-width:560px){#lp-view{flex:none}#lp-view-btn{height:38px;padding:0 8px}
 #lp-view-btn .lp-view-text{position:absolute;width:1px;height:1px;min-width:0;max-width:none;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}}
/* The narrowest phones (340px and down) drop the pill's chevron: a narrated bar there is 16px over with it. */
@media(max-width:340px){#lp-view-btn{width:32px;padding:0}#lp-view-btn>svg:last-child{display:none}}
/* Under 440px a narrated bar has no room left for a floor (measured: 37px over at 430 with Play and Guide): the title
   may shrink to nothing rather than push a control off. Where there is room it still shows. */
@media(max-width:440px){#lp-bar .lp-brand{min-width:0}}
#lp-view-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:70;max-width:min(320px,calc(100vw - 16px))}
#lp-view-menu[hidden]{display:none}
#lp-view-menu .lx-ctl-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Clears the fixed bar for the NO-JS floor only (there the bar is position:fixed and
   the document scrolls under it). On the JS path the bar is a flex child that takes
   its own space, so no clearance is needed — the stage flexes below it. */
html:not(.lp-js) #lp-stage{padding-top:48px}
/* Speaker-notes sheet — slides up over the stage in present mode (toggle: 'n' or the
   button). Only shown in present; absent entirely for a --strip-notes export. */
#lp-notes{position:fixed;left:0;right:0;bottom:0;z-index:60;max-height:42dvh;overflow:auto;
 background:var(--bg-alt,#f5f5f5);border-top:1px solid var(--border,#ddd);padding:20px 24px;
 transform:translateY(101%);transition:transform .22s ease;box-shadow:0 -14px 44px -22px rgba(0,0,0,.5);display:none}
.lp-js [data-lp-view=present] #lp-notes{display:block}
#lp-notes.lp-open{transform:translateY(0)}
#lp-notes-body{max-width:900px;margin:0 auto;white-space:pre-wrap;line-height:1.6;color:var(--text-body,#222);font-size:15px}
#lp-notes[data-empty=true] #lp-notes-body::after{content:"No notes for this slide.";color:var(--text-muted,#888);font-style:italic}
/* PRESENT — the stage is the flex-column's growing child (flex:1), so it occupies
   exactly the visible space below the bar, and place-items:center centers the slide
   in THAT box. No position:fixed, no JS-measured height: the browser sizes the box to
   the real visible viewport (100svh column − bar), which is what an iOS in-app browser
   with its own chrome reports correctly. touch-action:none frees a horizontal drag for
   slide-swipe instead of scroll/zoom. */
.lp-js [data-lp-view=present] #lp-stage{flex:1;min-height:0;box-sizing:border-box;
 display:grid;place-items:center;justify-content:center;overflow:hidden;background:var(--bg,#fff);touch-action:none}
.lp-js [data-lp-view=present] .lp-frame{display:none}
/* The active frame is sized to the SCALED footprint (like read-slides), NOT the raw
   1280×720 — so place-items:center centers a box that FITS the stage. The old fixed
   720px frame overflowed a phone stage shorter than 720px, and grid can't center an
   oversized item (it top-aligns/overflows), which pushed the scaled slide down off
   center. --lp-fit-present is set by the script's fit() to fill the stage; the section
   scales into the frame from its top-left (transform-origin:0 0). Shadow rides the
   frame (the scaled section's own shadow would shrink with it). */
.lp-js [data-lp-view=present] .lp-frame.lp-active{display:block;
 width:calc(var(--lp-cw,${CW}px) * var(--lp-fit-present,.5));height:calc(var(--lp-ch,${CH}px) * var(--lp-fit-present,.5));
 box-shadow:${slideFrameShadow('stage')};--slide-edge-k:${slideEdgeKCss(`var(--lp-cwn,${CW}) * var(--lp-fit-present,.5)`)}}
.lp-js [data-lp-view=present] .lp-frame.lp-active section[data-feybon-slide]{width:var(--lp-cw,${CW}px)!important;height:var(--lp-ch,${CH}px)!important;
 transform:scale(var(--lp-fit-present,.5));transform-origin:0 0}
.lp-js [data-lp-view=present] #lp-doc{display:none}
/* Present prev/next — a control ROW docked at the BOTTOM of the column (flex:none),
   BELOW the centered slide, never over its content. This keeps the slide free to use
   the full width and the centering box symmetric (no side gutters to offset it).
   Hidden outside present + until .lp-js engages. Boundary buttons disable at the
   first/last slide (real disabled, so assistive tech gets the correct state). */
#lp-nav{display:none}
.lp-js [data-lp-view=present] #lp-nav{display:flex;flex:none;align-items:center;justify-content:center;
 gap:32px;padding:10px 0 16px}
${
		captions
			? `/* NARRATION CAPTION — the text alternative for a deck that speaks, and the one signal
   that tells a viewer the file is working rather than stuck. It sits BELOW the slide, in the
   column, so it never covers the author's layout.
   The band holds its height whether or not a line is showing (min-height; only the TEXT
   changes): a band that collapsed between sentences would resize the stage mid-delivery and
   re-fit the slide under the viewer — the one thing a presentation must not do. Present
   only, and emitted only for a deck that actually ships audio, so a silent export carries no
   rule for chrome it does not have. */
/* The teleprompter crawl. Film-subtitle, NOT a pill: transparent, no card or border, docked
   between the slide and the transport. The vertical mask alone fades read and upcoming lines,
   so only the line being spoken reads clean. Its height is RESERVED whether or not anything is
   showing \u2014 a band that collapsed between slides would resize the stage mid-delivery and
   re-fit the slide under the viewer, the one thing a presentation must not do. */
#lp-caption{display:none}
.lp-js [data-lp-view=present] #lp-caption{display:block;flex:none;position:relative;overflow:hidden;
 height:76px;width:100%;max-width:720px;margin-inline:auto;padding:0 16px;
 font-family:'Outfit','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',system-ui,sans-serif;
 -webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 22%,#000 78%,transparent 100%);
 mask-image:linear-gradient(180deg,transparent 0%,#000 22%,#000 78%,transparent 100%)}
.lp-cap-track{position:absolute;left:0;right:0;will-change:transform;transition:transform .5s cubic-bezier(.22,.61,.36,1)}
.lp-cap-line{padding:2px 8px;text-align:center;font-size:18px;font-weight:600;line-height:1.35;
 transition:color .3s;color:var(--text-muted,#888)}
.lp-cap-line.lp-read{opacity:.45}
.lp-cap-line.lp-up{opacity:.55}
.lp-cap-line.lp-now{color:var(--text-heading,#111);opacity:1}
/* Only COLOR changes as a word is spoken \u2014 never weight or size, which would reflow the
   line mid-sentence and make the crawl jitter under the reader. */
.lp-cap-w{transition:color .18s}
.lp-cap-w.lp-said{color:var(--accent,#4338ca)}
.lp-cap-w.lp-soon{color:var(--text-muted,#888)}
@media(max-width:560px){.lp-js [data-lp-view=present] #lp-caption{height:64px;padding:0 10px}.lp-cap-line{font-size:15px}}
@media(prefers-reduced-motion:reduce){.lp-cap-track{transition:none}.lp-cap-w,.lp-cap-line{transition:none}}`
			: ''
	}${
		narration
			? `
/* The narration transport's own control. Shipped whenever the deck has a delivery to play,
   captions or not — an audio-only export still needs its Play button. */
html:not(.lp-js) #lp-play{display:none}
@media(max-width:560px){#lp-play{width:36px;height:38px;padding:0}}${
				guide
					? `
/* The Guide's switch, on by default: a toggle like notes and fullscreen, so it takes the bar's
   pressed fill and outline from the control layer (.lx-ctl with aria-pressed, data-variant=outline). One more button overflows
   a phone's bar (400px of controls at 390), so the bar tightens at 420px and down, and under 370px
   the switch goes and the Guide keeps its default (measured: the bar fits at 430/390/375/360/320). */
html:not(.lp-js) #lp-guide{display:none}
@media(max-width:560px){#lp-guide{width:36px;height:38px;padding:0}}
@media(max-width:420px){#lp-bar{gap:.2rem;padding:0 6px}#lp-mode,#lp-full,#lp-notes-btn,#lp-play,#lp-guide,#lp-bar .lp-nj-mode{width:32px;height:34px}#lp-view-btn{height:34px}}
@media(max-width:370px){#lp-guide{display:none}}`
					: ''
			}`
			: ''
	}
#lp-nav,#lp-read-nav{color:${CONTROL_VALUES['--ctl-ink']}}
#lp-prev,#lp-next,#lp-top,#lp-bottom{width:44px;height:44px}
#lp-prev svg,#lp-next svg,#lp-top svg,#lp-bottom svg{width:20px;height:20px}
/* READ · SLIDES — the real slides as faithful miniatures. Each slide is a FIXED
   1280×720 canvas whose internal layout (a title slide centers, a content slide sits
   its text at the top) only renders correctly at that native size — resizing the box
   wrecks it. So keep the native size and SCALE the whole canvas with transform, NOT
   CSS zoom: iOS WebKit does not re-resolve container-type:size + cqi/cqh (the
   engine's whole typography/spacing scale) against a zoom-scaled container — cqi
   collapses to near-zero, rendering the type illegibly tiny (documented, previously
   REJECTED for this exact reason: engineering/gotchas.md "Preview slides collapse …
   CSS zoom", decision doc 2026-07-02-preview-scale-zoom.md). transform is immune —
   cqi resolves ONCE against the intrinsic canvas box, and transform only scales the
   already-resolved paint. transform doesn't collapse the LAYOUT box the way zoom did,
   so each slide is wrapped in a .lp-frame sized to the scaled footprint
   (calc(<canvas>px * var(--lp-fit))) — the flex column's gap then packs against that
   real size, same visual result as zoom gave, without breaking cqi. --lp-fit is set
   fluidly by the script to fill the column; the mobile default also serves the floor. */
[data-lp-view=read-slides] #lp-doc{display:none}
/* The read-slides stage is the column's scrolling child (flex:1;overflow:auto). No
   bar-clearance padding — the flex bar above already reserves its own space. */
.lp-js [data-lp-view=read-slides] #lp-stage{flex:1;min-height:0;overflow:auto}
/* Each slide is now sized to the visible stage (the SAME fit as Present — see fitRead),
   so the first slide is identical between the two tabs (seamless switch) and the next one
   PEEKS below the fold — the "scroll for more" hint this control-free view needs. The 40px
   fit inset + align-items:center give the side breathing room (no more edge-to-edge); the
   bottom padding clears the floating Home/End buttons so the last slide isn't hidden. */
[data-lp-view=read-slides] #lp-stage{padding:32px 16px 96px;display:flex;flex-direction:column;align-items:center;gap:28px}
/* The frame carries the LIFT only; the EDGE is the engine's (base.modifiers.css, "The
   slide's EDGE"), drawn inside the slide in the deck's own --border. The frame's one job
   for it is --slide-edge-k: 100 / the slide's on-screen width, so the engine can keep
   its keyline at a true 1px through the scale (lib/core/slide-frame.mjs). Frame chrome
   drawn here broke three different ways: a border on the scaled section shrank to a
   sub-pixel hairline; a border + 12px radius on this frame rounded every slide of a
   SQUARE deck and cut the edge at each corner in the no-JS floor (the phone report); and
   a drop-shadow edge on this frame was clipped away by its own overflow:hidden in WebKit.
   The lift is a negative-spread box-shadow, which a box's own overflow never clips. */
/* flex:none is load-bearing: #lp-stage is now a flex COLUMN (the scrolling child of
   the app), and a flex item's default flex-shrink:1 would COMPRESS each fixed-height
   frame to make the column fit — squishing the frame (e.g. 201px → 107px) while the
   scaled section stays full height and overflows the squished frame (clipped). flex:none
   keeps every frame at its calc()'d height so the stage SCROLLS instead of squishing. */
[data-lp-view=read-slides] .lp-frame{flex:none;width:calc(var(--lp-cw,${CW}px) * var(--lp-fit,.28));height:calc(var(--lp-ch,${CH}px) * var(--lp-fit,.28));overflow:hidden;
 box-shadow:${slideFrameShadow('card')};--slide-edge-k:${slideEdgeKCss(`var(--lp-cwn,${CW}) * var(--lp-fit,.28)`)}}
[data-lp-view=read-slides] section[data-feybon-slide]{width:var(--lp-cw,${CW}px)!important;height:var(--lp-ch,${CH}px)!important;transform:scale(var(--lp-fit,.28));transform-origin:0 0}
/* READ·SLIDES floating Home/End — an AUTO-REVEALING "jump to top / bottom" affordance,
   OVERLAID (position:absolute over the scrolling stage), so the continuous scroll flow is
   never obstructed by a docked row. It REVEALS on scroll / touch / tap and idle-HIDES after
   ~1.5s (the script toggles .lp-show), so it never sits over content while you read; each button hides
   (the hidden attribute) when its direction isn't actionable (up at the top, down at bottom).
   Same circular pill styling as Present's prev/next; the arrow-to-line glyph reads "to the
   very edge" (vs Present's single-chevron one-step). Anchored to #lp-app (position:relative)
   so it rides the visible viewport; bottom-right with SAFE-AREA insets so it clears the iOS
   home indicator + browser chrome. */
#lp-read-nav{display:none}
.lp-js [data-lp-view=read-slides] #lp-read-nav{display:flex;flex-direction:column;gap:10px;z-index:40;
 position:absolute;right:calc(16px + env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));
 opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .18s ease,transform .18s ease}
.lp-js [data-lp-view=read-slides] #lp-read-nav.lp-show{opacity:1;transform:none;pointer-events:auto}
#lp-top,#lp-bottom{opacity:.92}
#lp-top:hover,#lp-bottom:hover{opacity:1}
#lp-top[hidden],#lp-bottom[hidden]{display:none}
/* Desktop: wheel + keys lead, so the buttons sit back (subtler until hover). */
@media(min-width:760px){#lp-top,#lp-bottom{opacity:.72}}
/* Honor a reduced-motion preference: snap visibility, no slide/fade. */
@media(prefers-reduced-motion:reduce){.lp-js [data-lp-view=read-slides] #lp-read-nav{transition:none;transform:none}}
/* READ · ARTICLE — Typora-style prose + sticky left TOC (shell; layout-aware projection = P4) */
[data-lp-view=read-article] #lp-stage{display:none}
#lp-doc{display:none}
/* The article view is the column's scrolling child; the TOC sticks to the top of
   that scroll box (top:0, since the flex bar is above it, not overlaying). */
.lp-js [data-lp-view=read-article] #lp-doc{flex:1;min-height:0;overflow:auto}
[data-lp-view=read-article] #lp-doc{display:grid;grid-template-columns:250px minmax(0,1fr);align-items:start}
#lp-toc{position:sticky;top:0;max-height:100vh;overflow:auto;padding:38px 16px 38px 24px;
 border-right:1px solid var(--border,#e5e5e5);font-family:'Outfit','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',system-ui,sans-serif}
#lp-toc a{display:block;text-decoration:none;color:var(--text-secondary,#555);font-size:13px;padding:4px 9px;
 border-radius:6px;border-left:2px solid transparent;margin:1px 0}
#lp-toc a.lp-lvl2{padding-left:20px;color:var(--text-muted,#888)}
#lp-toc a:hover{background:var(--bg-alt,#f4f4f4)}
#lp-toc a.lp-on{color:var(--accent,#4338ca);border-left-color:var(--accent,#4338ca);background:var(--bg-alt,#f4f4f4);font-weight:600}
/* BREAKOUT GRID — prose holds a readable ~740px measure in the center track;
   figures (charts/diagrams/tables) break OUT to a wider band (cap --lp-fig-max)
   so a chart uses the big screen instead of being trapped in the prose column.
   The 1fr side tracks center the prose; a figure spans them and self-caps. */
#lp-article{--lp-prose:740px;--lp-fig-max:1200px;
 display:grid;
 grid-template-columns:[fig-start] minmax(0,1fr) [prose-start] min(var(--lp-prose),100%) [prose-end] minmax(0,1fr) [fig-end];
 padding:48px 32px 140px;font-family:var(--font-body,'Outfit','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',system-ui,sans-serif);
 color:var(--text-body,#1a1a1a);font-size:18px;line-height:1.72}
${typographyRegister.articleTypographyCss('#lp-article')}
#lp-article>*{grid-column:prose-start/prose-end;min-width:0}
#lp-article>.lp-figure:not(.lp-figure-note){grid-column:fig-start/fig-end;justify-self:center;width:100%;max-width:var(--lp-fig-max)}
/* The visual-layout placeholder note (a text card) stays in the readable prose column;
   charts / diagrams / math / images break out above. */
#lp-article h1{font-family:var(--font-display,'Playfair Display','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',serif);font-size:40px;line-height:1.1;color:var(--text-heading,#0d0d0d);margin:1.4em 0 .4em;letter-spacing:-.02em}
#lp-article h1:first-child{margin-top:0}
#lp-article h2{font-family:var(--font-display,'Playfair Display','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',serif);font-size:27px;line-height:1.15;color:var(--text-heading,#111);margin:1.7em 0 .4em}
#lp-article p{margin:0 0 1em}#lp-article ul,#lp-article ol{margin:0 0 1.1em;padding-left:1.3em}#lp-article li{margin:.3em 0}
/* UN-TRIM the Read view. guards:strict clamps text so a SLIDE's fixed cell stops
   short of shearing; this column scrolls and has no fit problem, so the same clamp
   is pure content loss — a reader who switched to Read view precisely to get the
   full text was handed the seven-line truncation instead. The projection clones the
   live slide DOM, so the inline clamp rode in with it. Safe to undo here and only
   here: -webkit-line-clamp truncates VISUALLY and removes nothing, so the whole
   text is already in this DOM. Found by an independent review; the design note's
   open problem 8 predicted exactly this surface and nothing stripped it.
   display:revert, NOT display:block: list-item is one of the four trimmable
   roles, so this selector lands on <li>, and block demotes it out of
   display:list-item — the bullet vanishes and an <ol> stops incrementing, so a
   three-item list reads 1, blank, 2. Reproduced on this feature's own demo deck by
   a third review.
   NOTE: this block is inside a JS template literal — no backticks. */
#lp-article [data-feybon-trimmed]{display:revert!important;-webkit-line-clamp:none!important;overflow:visible!important}
/* The roster: a portrait beside the person's line, the words in their own wrapper.
   Which combinator each rule uses is load-bearing, and the split is the whole point.

   CHILD, for the row and the portrait. A roster row re-emits the author's own note
   markup verbatim, so a DESCENDANT form reached into it and turned a nested list under
   a person into flex items: markers gone, the sub-list floated beside the sentence.

   DESCENDANT, deliberately, for the two rules inside the wrapper — and the SHAPE that
   needs it is worth naming precisely, because an earlier version of this comment named
   the wrong one and a checker falsified it in a single deck. An image-only name
   (- ![Acme](wide.svg)) does NOT need it: with no text there is no <strong>, so the image
   is a direct child of the wrapper and >li>div>img already matches. What needs the
   descendant form is a name carrying TEXT AND an image (- Acme Corp ![logo](wide.svg)):
   that goes through the <strong> branch, the image becomes a grandchild, and with a child
   combinator it escapes every cap in the article — measured, a 900x600 source took the
   article's scrollWidth to 932 against a 390px column. Same for the list rule: a child
   combinator left a list nested one level deeper on the generic article margin, 19.8px of
   dead space inside the row. Inside the wrapper we WANT to reach the author's markup;
   outside it we must not. Re-testing only the image-only name will show the child form
   working and invite a "consistency" fix that restores the real defect.

   align-self is flex-start, not center. The wrapper makes rows as tall as their content,
   so a centered portrait sank with them: measured 31.9px below the name's center on a
   three-line row, 2.6px after. It costs NOTHING on a single-line row — there the 1.9em
   portrait is the tallest flex item, so center and flex-start place it identically.

   The list rule uses a margin, and that is deliberate rather than an oversight. It was
   briefly respelled margin:0 + padding-top to look like HARD RULE #20 compliance; that
   rule's substance is about layouts that MEASURE (padding is visible to
   getBoundingClientRect, margin is not), and this article is plain document flow with no
   fit pass. The respelling bought nothing and cost real geometry: padding does not
   collapse with the first list item's own .3em margin, so the gap above the first
   sub-bullet doubled 5.4px -> 10.8px and every row carrying a nested list grew 5.4px.
   Eight sibling declarations in this same stylesheet use margin shorthand for the same
   reason. (No backticks here: the stylesheet is a template literal.) */
#lp-article .lp-roster{list-style:none;padding-left:0}#lp-article .lp-roster>li{display:flex;align-items:baseline;gap:.6em}#lp-article .lp-roster>li>img{flex:none;width:1.9em;height:1.9em;border-radius:50%;object-fit:cover;align-self:flex-start}#lp-article .lp-roster>li>div{flex:1;min-width:0}#lp-article .lp-roster>li>div img{max-width:100%;height:auto}#lp-article .lp-roster>li>div :is(ul,ol){margin:.3em 0 0}
#lp-article .lp-kicker{font-size:13px;text-transform:uppercase;letter-spacing:.09em;color:var(--text-muted,#888);margin:1.8em 0 -.1em;font-family:var(--font-body,'Outfit','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',system-ui,sans-serif)}
#lp-article h1+.lp-kicker,#lp-article h2+.lp-kicker{margin-top:.2em}
#lp-article .lp-subtitle{font-style:italic;color:var(--text-muted,#888);font-size:1.02em;margin:-.3em 0 1.1em}
#lp-article .lp-video{margin:0;padding:.2em 0 1.2em}
#lp-article .lp-video-link{display:flex;align-items:center;gap:.75em;width:100%;max-width:24em;box-sizing:border-box;padding:.65em 1.1em .65em .65em;border:1px solid var(--border,#ddd);border-radius:12px;background:var(--bg-alt,#f7f7f7);color:var(--text-heading,#111);font-weight:600;text-decoration:none}
#lp-article .lp-video-link:hover{border-color:var(--accent,#4338ca)}
#lp-article .lp-video-link:focus-visible{outline:2px solid var(--accent,#4338ca);outline-offset:2px}
#lp-article .lp-video-thumb{display:grid;place-items:center;flex:none;width:7.5em;max-width:40%;aspect-ratio:16/9;border-radius:7px;border:1px solid var(--border,#ddd);background:var(--bg,#fff) center/cover no-repeat}
#lp-article .lp-video-play{position:relative;flex:none;width:2em;height:2em;border-radius:50%;background:var(--accent,#4338ca)}
#lp-article .lp-video-play::after{content:"";position:absolute;left:54%;top:50%;width:.62em;height:.72em;transform:translate(-50%,-50%);background:var(--on-accent,#fff);clip-path:polygon(0 0,100% 50%,0 100%)}
#lp-article .lp-video figcaption{text-align:left;padding:.5em 0 0;font-size:.88em;color:var(--text-muted,#777)}
#lp-article blockquote{border-left:3px solid var(--accent,#4338ca);margin:1.3em 0;padding:.1em 0 .1em 1.1em;color:var(--text-secondary,#333);font-size:1.05em}
#lp-article .lp-cite{display:block;margin:-.6em 0 1.3em 1.2em;color:var(--text-muted,#888);font-style:normal;font-size:.9em}
#lp-article .lp-cite::before{content:"— "}
#lp-article .lp-insight{background:var(--bg-alt,#f5f5f7);border-radius:0 8px 8px 0;padding:.75em 1.1em;color:var(--text-heading,#111)}
#lp-article .lp-insight>:first-child{margin-top:0}#lp-article .lp-insight>:last-child{margin-bottom:0}
#lp-article .lp-note{border-top:1px solid var(--border,#ddd);margin:0 0 1.3em;padding:.6em 0 0;color:var(--text-muted,#777);font-size:.92em}
#lp-article .lp-handout{border-left:3px solid var(--border,#ddd);margin:0 0 1.3em;padding:.1em 0 .1em 1em;color:var(--text-body,#333)}#lp-article .lp-handout>p{margin:0 0 .6em}#lp-article .lp-handout>p:last-child{margin:0}
#lp-article .lp-stats{display:grid;grid-template-columns:auto 1fr;gap:.35em 1em;margin:0 0 1.3em;align-items:baseline}
#lp-article .lp-stats dt{font-family:'Playfair Display','Feybon Symbols','Feybon Symbols Mono','Noto Color Emoji',serif;font-size:1.5em;font-weight:700;color:var(--text-heading,#0d0d0d);font-variant-numeric:tabular-nums}
#lp-article .lp-stats dd{margin:0;color:var(--text-secondary,#333)}
#lp-article .lp-figure{margin:1.9em 0}
/* CHART SVGs are viewBox-only + preserveAspectRatio="meet": width:100% fills
   the (up to 1200px) figure, height:auto keeps aspect, and max-height keeps a tall
   or square chart VISIBLE — "meet" letterboxes inside the capped box, no distortion.
   A mermaid diagram opts out of the fill on the next line. */
#lp-article .lp-figure svg{width:100%;height:auto;max-height:78vh;display:block;margin-inline:auto}
/* MERMAID SIZES ITSELF: width:auto takes the diagram's own viewBox size and
   max-width:100% scales it DOWN to the column, never up — forcing the band on a 238x67
   flowchart drew it at 1100x310, with labels 4x the body text beside it. NOT width:100%:
   a browser-rendered flowchart states its size as px ATTRIBUTES while every other family
   states it as an inline max-width, and auto reads both. Scoped by aria-roledescription
   so it cannot reach a chart, which is token-driven and must keep filling its band.
   The long form, with the measurements and why the rule is not in the kernel:
   lib/plugins/mermaid/mermaid.styles.css § THE RE-HOSTED FIGURE. */
#lp-article .lp-figure svg[aria-roledescription]{width:auto;max-width:100%}
/* A WIDE DIAGRAM STOPS SHRINKING AND SCROLLS. The kernel writes each diagram figure's
   natural width, floor width (a fixed share of natural) and aspect ratio inline, and makes
   it focusable; the values here are only defaults the inline ones override. The width is
   the column or the 78vh height cap, whichever binds, clamped between floor and natural,
   so past the floor the svg overflows and the figure pans instead. Computed outright, not
   width:auto + min-width: WebKit resolves that pair to the floor even when the diagram fits. The cue is the diagram itself, cut mid-node at the column edge; a
   scroll-shadow was tried and dropped, since a background paints UNDER the svg and showed
   only as a smudge below the nodes. Long form: engineering/mermaid.md § "How big the
   re-hosted diagram is". */
#lp-article .lp-figure.lp-diagram{--lp-fig-w:100%;--lp-fig-min-w:0px;--lp-fig-ratio:auto;overflow-x:auto}
#lp-article .lp-figure.lp-diagram[style] svg[aria-roledescription]{width:clamp(var(--lp-fig-min-w),min(100%,78vh * var(--lp-fig-ratio)),var(--lp-fig-w));height:auto;aspect-ratio:var(--lp-fig-ratio);max-width:none;max-height:none}
/* PAPER CANNOT SCROLL: in print the floor gives way and the diagram fits the page again,
   as it did before the floor existed. Otherwise a printed long flowchart loses its last nodes. */
@media print{#lp-article .lp-figure.lp-diagram{overflow:visible}#lp-article .lp-figure.lp-diagram[style] svg[aria-roledescription]{width:min(100%,var(--lp-fig-w))}}
#lp-article .lp-figure img{max-width:100%;height:auto;display:block;margin-inline:auto}
/* SPATIAL figure (word-cloud): the cloud, its size key and its spine are ONE viewBox SVG, so
   the figure is as tall as that SVG at the figure's width, plus the caption. Breakout supplies
   the width (up to 1200px); the SVG takes its height from its own viewBox (1100x320 landscape,
   taller in portrait), so no aspect-ratio is written here. The article-wide
   .lp-figure svg{max-height:78vh} still caps it: a portrait cloud in a short window draws
   narrower than the column, centered by preserveAspectRatio, with the caption right under it. On the slide the canvas is pinned at
   85.9375cqi x 25cqi of the SLIDE; re-hosted, that pin sized it against the figure while a 3:2
   box left the lower two-thirds empty above the caption, so the canvas fills the width instead.
   The packer keeps each word's ANCHOR in the viewBox, and a glyph may breathe a few units past
   its edge (.wc-svg overflow:visible); the 2% inline padding is the room the slide's side
   margins gave it, so the leftmost word no longer meets the figure's edge.
   inline-size, not size: nothing here reads cqh/cqb, and a size container needs a definite
   height, which is what forced the aspect-ratio. */
#lp-article .lp-spatial{container-type:inline-size;width:100%;position:relative}
#lp-article .lp-spatial>.chart-body{width:100%;box-sizing:border-box;padding-inline:2%}
#lp-article .lp-spatial.word-cloud .word-cloud-canvas{width:100%;height:auto;max-width:none;max-height:none}
#lp-article .lp-spatial.word-cloud .wc-svg{height:auto}
/* FLOW-HEIGHT figure (roadmap / progress / kanban / gantt / timeline-list): a WIDTH container
   (container-type:inline-size) that re-establishes the cqi context these HTML+CSS layouts need,
   with content-driven height — they have no cqh/cqb, so no aspect lock.
   Breakout supplies the width (up to 1200px); the re-hosted chart-body fills it. overflow-x
   guards a wide roadmap table on a narrow viewport — it scrolls in its own box, never breaks
   the page. Height is auto: the layout is exactly as tall as its content. */
#lp-article .lp-chart{container-type:inline-size;width:100%;overflow-x:auto}
#lp-article .lp-chart>.chart-body{width:100%}
#lp-article figcaption{font-size:.85em;color:var(--text-muted,#888);margin-top:.5em;text-align:center}
#lp-article .lp-figure-note{border:1px dashed var(--border,#ccc);border-radius:10px;padding:1.1em 1.3em;background:var(--bg-alt,#f7f7f7)}
#lp-article .lp-visual-note{margin:0;color:var(--text-secondary,#555);font-size:.95em}
/* Generic article-table chrome — for a re-hosted COMPARISON/data table. Scoped OUT of a chart
   re-host (.lp-chart, e.g. roadmap): those OWN their table look via each layout's
   figure-broadened CSS, and this rule is ID-specific (1,1,1) — it would beat the layout's
   class-level (0,1,2) cell rules and zero roadmap's grid hairlines / padding / accent stripe.
   The :not(.lp-chart *) guard (a Selectors-4 complex :not, fine on the modern-only article
   surface) keeps this off chart tables so the layout styling is the sole source, as on the slide. */
#lp-article table:not(.lp-chart table){border-collapse:collapse;width:100%;margin:0 0 1.3em;font-size:.92em}
#lp-article th:not(.lp-chart *),#lp-article td:not(.lp-chart *){border:1px solid var(--border,#e2e2e2);padding:.4em .7em;text-align:left}
#lp-article th:not(.lp-chart *){background:var(--bg-alt,#f5f5f5);font-weight:600}
#lp-article pre{background:var(--bg-alt,#f5f5f5);padding:1em;border-radius:8px;overflow:auto;margin:0 0 1.3em;font-size:.85em}
#lp-article code{font-family:'JetBrains Mono','Feybon Symbols Mono','Feybon Symbols','Noto Color Emoji',monospace;font-size:.88em}
@media (max-width:820px){[data-lp-view=read-article] #lp-doc{grid-template-columns:1fr}#lp-toc{display:none}}
/* NO-JS / BLOCKED-SCRIPT FLOOR (progressive enhancement). Every present/read rule
   above is scoped to .lp-js, which the player script adds to <html> only when it
   actually runs. Without it — a strict CSP that blocks the inline script (seen on some
   mobile browsers), scripting disabled, or a script error — the deck falls back to a
   readable stacked column instead of a BLANK page (present mode had hidden every slide
   until JS marked one active). The bar's live-only controls hide in this state. */
html:not(.lp-js){--lp-fit:${ladder[0]}}
@media(min-width:560px){html:not(.lp-js){--lp-fit:${ladder[1]}}}
@media(min-width:760px){html:not(.lp-js){--lp-fit:${ladder[2]}}}
@media(min-width:1000px){html:not(.lp-js){--lp-fit:${ladder[3]}}}
html:not(.lp-js) #lp-stage{max-width:980px;margin:0 auto;padding:68px 16px 90px;display:flex;flex-direction:column;align-items:center;gap:22px}
html:not(.lp-js) .lp-frame{width:calc(${CW}px * var(--lp-fit));height:calc(${CH}px * var(--lp-fit));overflow:hidden;box-shadow:${slideFrameShadow('card')};--slide-edge-k:${slideEdgeKCss(`${CW} * var(--lp-fit)`)}}
html:not(.lp-js) section[data-feybon-slide]{width:${CW}px!important;height:${CH}px!important;transform:scale(var(--lp-fit));transform-origin:0 0}
html:not(.lp-js) #lp-notes,html:not(.lp-js) #lp-count,html:not(.lp-js) #lp-notes-btn,html:not(.lp-js) #lp-full,
html:not(.lp-js) #lp-mode,html:not(.lp-js) .lp-seg,html:not(.lp-js) #lp-bar .lp-seg button{display:none}
/* NO-JS CONTROLS. iOS Quick Look (the file preview in Mail, Files, Messages and most apps)
   renders this file with scripting OFF, so every onclick above is dead there. Those buttons
   hide (the line above: a control that cannot work does not show), and hidden form controls
   take over: tapping a <label> checks its radio or checkbox natively, and :has() reads the
   state from the root. Every rule is gated on html:has(.lp-nj), so an engine without :has()
   drops it and keeps the plain column above rather than showing labels that do nothing.
   Read·Article, Notes, Fullscreen and narration have no no-JS form and stay hidden. When the
   script runs it adds .lp-js and none of this applies. */
.lp-nj,.lp-nj-l,.lp-nj-sun{display:none}
html:not(.lp-js):has(.lp-nj) .lp-nj{display:block;position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none}
html:not(.lp-js):has(.lp-nj) .lp-seg{display:flex}
html:not(.lp-js):has(.lp-nj) .lp-nj-l{display:inline-flex;user-select:none;-webkit-user-select:none}
html:not(.lp-js):has(#lp-nj-present:checked) [for=lp-nj-present],html:not(.lp-js):has(#lp-nj-slides:checked) [for=lp-nj-slides]{background:${CONTROL_VALUES['--ctl-fill']};color:${CONTROL_VALUES['--ctl-on-fill']}}
html:not(.lp-js):has(#lp-nj-present:focus-visible) [for=lp-nj-present],html:not(.lp-js):has(#lp-nj-slides:focus-visible) [for=lp-nj-slides],html:not(.lp-js):has(#lp-nj-flip:focus-visible) [for=lp-nj-flip]{border-color:${CONTROL_VALUES['--ctl-ring-edge']};box-shadow:0 0 0 ${CONTROL_VALUES['--ctl-ring-width']} ${CONTROL_VALUES['--ctl-ring']};outline:${CONTROL_VALUES['--ctl-focus-width']} solid ${CONTROL_VALUES['--ctl-ring-edge']};outline-offset:${CONTROL_VALUES['--ctl-focus-offset']}}
/* The scheme's native controls and scrollbars, stated as one concrete value the way the
   script stamps it (the sheet's own :root{color-scheme:light dark} would otherwise stand),
   then the flip's, and the icon that names where a tap goes: a sun while the page is dark,
   a moon while it is light. Dark = a dark export left
   alone, a light export flipped, or a system export whose OS and flip disagree. */
html:not(.lp-js)[data-lp-scheme=light],html:not(.lp-js)[data-lp-scheme=system]{color-scheme:light}
html:not(.lp-js)[data-lp-scheme=dark]{color-scheme:dark}
@media (prefers-color-scheme:dark){html:not(.lp-js)[data-lp-scheme=system]{color-scheme:dark}}
html:not(.lp-js):not([data-lp-scheme=dark]):has(#lp-nj-flip:checked){color-scheme:dark}
html:not(.lp-js)[data-lp-scheme=dark]:has(#lp-nj-flip:checked){color-scheme:light}
html:not(.lp-js)[data-lp-scheme=dark]:not(:has(#lp-nj-flip:checked)) .lp-nj-sun,
html:not(.lp-js)[data-lp-scheme=light]:has(#lp-nj-flip:checked) .lp-nj-sun,
html:not(.lp-js)[data-lp-scheme=system]:has(#lp-nj-flip:checked) .lp-nj-sun{display:block}
html:not(.lp-js)[data-lp-scheme=dark]:not(:has(#lp-nj-flip:checked)) .lp-nj-moon,
html:not(.lp-js)[data-lp-scheme=light]:has(#lp-nj-flip:checked) .lp-nj-moon,
html:not(.lp-js)[data-lp-scheme=system]:has(#lp-nj-flip:checked) .lp-nj-moon{display:none}
@media (prefers-color-scheme:dark){
html:not(.lp-js)[data-lp-scheme=system]:has(#lp-nj-flip:checked){color-scheme:light}
html:not(.lp-js)[data-lp-scheme=system]:not(:has(#lp-nj-flip:checked)) .lp-nj-sun{display:block}
html:not(.lp-js)[data-lp-scheme=system]:not(:has(#lp-nj-flip:checked)) .lp-nj-moon{display:none}
html:not(.lp-js)[data-lp-scheme=system]:has(#lp-nj-flip:checked) .lp-nj-sun{display:none}
html:not(.lp-js)[data-lp-scheme=system]:has(#lp-nj-flip:checked) .lp-nj-moon{display:block}}
/* NO-JS PRESENT — one slide at a time, a swipe per slide. The stage becomes a horizontal
   scroller that snaps each frame to the center (scroll-snap-stop:always, so a hard flick
   still moves one slide). The page itself does not scroll: the stage is exactly the
   viewport under the bar. An engine without :has() never reaches this view and keeps the
   column.
   The fit is BOTH axes, which the column's width-only ladder cannot do (#1602). CSS has no
   portable way to turn a viewport length into the plain number scale() needs (tan(atan2())
   parses, but Chrome 131 evaluates 100vw inside it as 100px), so the fit is a ladder of
   media queries on each axis, each rung the largest scale that still fits at its smallest
   viewport, and the slide takes the smaller of the two. See presentFitCss.
   SCREEN ONLY: a strip that shows one slide prints one slide, so print keeps the column
   and a no-JS reader still prints the whole deck.
   The hidden inputs are position:fixed, not absolute: a label tap focuses its input, and
   focusing an input at the top of the DOCUMENT scrolled a reader mid-column back to slide 1. */
${presentFitCss(CW, CH)}
@media screen{
html:not(.lp-js):has(#lp-nj-present:checked) body{overflow:hidden}
html:not(.lp-js):has(#lp-nj-present:checked) #lp-stage{max-width:none;box-sizing:border-box;height:100vh;height:100svh;
 padding:48px calc((100vw - ${CW}px * var(--lp-fit-nj)) / 2) 0;flex-direction:row;align-items:center;gap:16px;
 overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:none}
html:not(.lp-js):has(#lp-nj-present:checked) #lp-stage::-webkit-scrollbar{display:none}
html:not(.lp-js):has(#lp-nj-present:checked) .lp-frame{flex:none;scroll-snap-align:center;scroll-snap-stop:always;
 width:calc(${CW}px * var(--lp-fit-nj));height:calc(${CH}px * var(--lp-fit-nj));box-shadow:${slideFrameShadow('stage')};
 --slide-edge-k:${slideEdgeKCss(`${CW} * var(--lp-fit-nj)`)}}
html:not(.lp-js):has(#lp-nj-present:checked) section[data-feybon-slide]{transform:scale(var(--lp-fit-nj))}}
`.trim();
}

/**
 * The narration transport, appended to the player script only when the deck ships baked
 * audio. Everything here is inside the main IIFE's scope, so it reads `slides`, `t`, `view`
 * and the two hooks the base script declares alongside it.
 *
 * THE SHAPE, and why it is this one:
 *
 *  · ONE `Audio` element, created on the play CLICK and reused for every cue. A fresh
 *    element per sentence is the obvious version and it is wrong on iOS: media playback is
 *    unlocked per ELEMENT by a user gesture, so cue 2 onward would be silently refused. The
 *    element is unlocked once and only its `src` changes after that.
 *  · CUES ARE READ LAZILY, one slide at a time. The audio blocks are inert `<script>` text
 *    until something parses them, so a viewer who never presses Play pays nothing, and a
 *    viewer who does pays one small parse per slide rather than one huge one up front.
 *  · A SILENT CUE STILL TAKES ITS TIME. A sentence the author never prepared holds its
 *    estimated read length instead of flashing past, so a partially-baked deck plays as a
 *    delivery with a few quiet lines rather than as a stutter.
 *  · THE BEAT IS SPENT ON THE SLIDE THAT ARRIVED. Advance, hold, then speak — the one
 *    ordering every practitioner agrees on, and the reason `pace:` exists (resolve-pace.mjs).
 *
 * @param {{slide: number, section: number}} beats the deck's resolved pace, in ms
 */
// THE GUIDE, in the narrated player (engineering/decisions/2026-09-27-guide-in-the-exported-player.md).
// GUIDE_PLAYER_JS is the bundle of Present's own resolver, conductor and Vetrina hand; it runs
// before this script and leaves window.__lpGuide.create. This block only feeds it beats from the
// transport: a sentence starting (nextCue), the slide changing or narration stopping (clearCaption),
// a pause (setPlaying), and the word being said (tickCrawl). The deck's delivery preset is baked in
// as data because the exported file has no front matter left to read. The API is taken once and
// checked to be a real function, so an element a deck names "__lpGuide" cannot stand in for it
// (DOM clobbering, the same guard as render mode's). Every call is wrapped: a Guide that throws must
// never stop the narration it points along with.
function guideJs(delivery) {
	return `// ---- the Guide ---------------------------------------------------------------
var GUIDE_API=(function(){try{var g=window.__lpGuide;return g&&typeof g.create==='function'?g:null;}catch(e){return null;}})();
var guideBtn=lpBar0&&lpBar0.querySelector(':scope > #lp-guide'),guideOn=!!GUIDE_API,guideObj=null,guideLastWord='';
var GUIDE_DELIVERY=${inertJson(delivery)};
if(!GUIDE_API&&guideBtn)guideBtn.style.display='none';
function guideShown(){var f=frames[t.index];return f?f.querySelector(':scope > section[data-feybon-slide]'):null;}
function guide(){if(!guideObj)guideObj=GUIDE_API.create(GUIDE_DELIVERY,guideShown);return guideObj;}
function guideBeat(k,playing){if(!guideOn||(!guideObj&&!playing))return;guideLastWord='';try{guide().beat(spokeSlide,k,cursor?cursor.track():null,playing,typeof bk!=='undefined'&&!!bk);}catch(e){}}
function guideReads(){return guideOn&&!capBand&&!!GUIDE_DELIVERY.wordFocus;}
function guideWord(){if(!guideOn||!cursor)return;var key=held.cueIndex+':'+held.wordIndex;if(key===guideLastWord)return;guideLastWord=key;
 try{guide().word(cursor.track(),held.cueIndex,held.wordIndex,!!capBand);}catch(e){}}
function setGuide(on){guideOn=on&&!!GUIDE_API;
 if(guideBtn){guideBtn.setAttribute('aria-pressed',guideOn?'true':'false');
  guideBtn.setAttribute('aria-label',guideOn?'Guide on: turn off to stop pointing at the narrated text':'Guide off: turn on to point at the narrated text');}
 if(!guideOn){if(guideObj)try{guideObj.reset();}catch(e){}}
 else if(narPlaying&&cursor){guideBeat(held.cueIndex,true);startCrawlLoop();}}
if(guideBtn)guideBtn.onclick=function(){setGuide(!guideOn);};
`;
}

// RENDER MODE, in the script below, is for video export only (lib/export/video.mjs;
// engineering/decisions/2026-09-25-video-export.md §3, §9). The capture sets window.__lpRender = {log: []}
// before the script runs and plays the file on a clock it owns, where media does not play. So a voiced
// cue lasts its clip's measured length minus its lead (the FTT's measured, which the capture fills),
// re-timed exactly as the media anchor would re-time it, on the same timer path a cue with no clip
// takes; a clip with no measured length falls back as a clip that failed to decode (rule 4). Each cue
// logs its start so the capture can place the audio at the player's own times. A viewer's browser
// never sets the flag, and a deck cannot: an element with id="__lpRender" is a named window property,
// and one with name="log" beside it would make .log truthy, so only a real array counts (DOM
// clobbering). These notes live here, outside the template, because comments inside it ship in every
// narrated export.
function narrationJs(guideDelivery = null) {
	// Every Guide hook below is emitted only with the Guide, so a narrated export made with the
	// Guide switched off (`guide: false`) keeps the transport it had, to the byte.
	const G = !!guideDelivery;
	return `
// ---- baked narration -------------------------------------------------------
// The deck's timing is its FTT (engineering/ftt.md), packed into one inert block: every slide's
// arrival hold, every cue, every breath. The clips ride in per-slide blocks beside it. This script
// is the TRANSPORT: WHEN to move between cues and slides (the spec's rules 1-7). It restates no
// timing rule of its own. Every hold, silent-cue length and breath it waits comes from positionAt,
// inlined above, and so does the crawl's "which word now", so the player and every other FTT
// reader lay a segment out with the same code. The one length it does not take from positionAt
// is a clip's: that one ends when the audio does (rule 3).
var PLAY_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg>';
var PAUSE_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/></svg>';
// Scoped to the player's OWN chrome, never a bare id lookup. The document body IS deck
// content, and the engine renders authored HTML, so a slide can contain an element with any
// id it likes — including these. A bare getElementById then binds the transport to a deck
// element: with captions switched OFF the cursor kernel is not even inlined, so the crawl's
// one guarded call site would throw a makeCursor-is-not-defined ReferenceError inside a click handler that
// sits outside the init try/catch — the button flips to "Pause" and the deck never speaks.
// (Even with captions on, the author's element wins document order and the teleprompter
// renders into the middle of a slide.) The real chrome is a direct child of the bar and of
// #lp-app respectively, and a slide never is: it is nested inside #lp-stage.
var lpBar0=document.querySelector('body > #lp-bar'),lpApp0=document.querySelector('body > #lp-app');
var playBtn=lpBar0&&lpBar0.querySelector(':scope > #lp-play'),capBand=lpApp0&&lpApp0.querySelector(':scope > #lp-caption');
var au=null,narPlaying=false,beatT=null,autoNav=false;
// Render mode: video export only (see narrationJs's header).
var RENDER=window.__lpRender&&Array.isArray(window.__lpRender.log)?window.__lpRender:null;
${G ? guideJs(guideDelivery) : ''}// The slide narration is CURRENTLY anchored on, and a generation counter for in-flight
// play() promises. Both exist to tell a real event from a stale one — see onSlideShown
// (a clamped no-op nav must not restart the slide) and nextCue (a play() that rejects
// after its cue was replaced must not tear down the cue that replaced it).
var spokeSlide=-1,gen=0;
// THE BOOKENDS (engineering/decisions/2026-09-27-narration-bookends.md): the greeting before slide
// 1 and the closing after the last slide, each at most ONCE per page load. \`greeted\` is set by the
// first Play wherever it starts, so a viewer who began mid-deck is never greeted later, and Pause
// then Play on slide 1 does not say hello twice. \`bk\` is the bookend speaking now (its block key,
// e.g. "greeting-morning" or "closing"), or null while a slide speaks.
var greeted=false,closed=false,bk=null;
// The audio element is created on the first user gesture and then REUSED — see the header.
// It is ATTACHED to the document (hidden, no controls) rather than left detached: older
// WebKit is unreliable about playing a media element that was never in the tree, and an
// element in the document is one a maintainer can actually inspect when a deck arrives
// silent. It adds nothing to the layout.
function audioEl(){if(!au){au=document.createElement('audio');au.setAttribute('playsinline','');au.setAttribute('hidden','');au.preload='auto';document.body.appendChild(au);}return au;}
function clearBeat(){if(beatT){clearTimeout(beatT);beatT=null;}}
function quietAudio(){if(au){try{au.pause();}catch(e){}au.onended=null;au.onerror=null;au.onloadedmetadata=null;au.ondurationchange=null;au.onplaying=null;try{au.removeAttribute('src');au.load();}catch(e){}}}
function stopAudio(){clearBeat();stopCrawlLoop();gen++;bk=null;quietAudio();}
// ---- the timing track --------------------------------------------------------
// Parsed on the first Play, never at load: a viewer who never presses Play parses nothing.
var ftt=null;
function loadFtt(){if(ftt)return ftt;ftt={segments:[]};
 var n=document.querySelector('script[data-lp-ftt]');
 if(n){try{var p=JSON.parse(n.textContent||'{}');if(p&&p.segments)ftt=p;}catch(e){}}
 return ftt;}
// A FRESH copy of slide i's segment, with its track unpacked. Fresh because a clip that fails
// to decode is dropped from it (nextCue), and a replay should try that clip again.
function segFor(i){return fresh(loadFtt().segments[i]);}
function fresh(s){if(!s)return null;var o={};for(var k in s)o[k]=s[k];
 if(s.track)o.track=unpackTrack(s.track);
 if(s.audio)o.audio={voice:s.audio.voice,clips:(s.audio.clips||[]).slice()};
 return o;}
// A FRESH copy of a bookend, or null when the deck has none. The greeting's variant comes from the
// VIEWER's clock, read when it is about to speak; a video render has no viewer, so it says the
// neutral "Hello". A file missing the variant falls back to neutral rather than greeting nobody.
function bookendFor(which){var b=loadFtt().bookends;if(!b)return null;
 if(which==='closing')return fresh(b.closing);
 var g=b.greeting;if(!g)return null;
 return fresh(g[RENDER?'neutral':greetingPeriod(new Date().getHours())]||g.neutral);}
// Slide i's clips: its audio block, parsed only when the slide is about to speak.
function clipsFor(i){var n=document.querySelector('script[data-lp-audio="'+i+'"]');
 if(!n)return [];try{var p=JSON.parse(n.textContent||'[]');return p&&p.length?p:[];}catch(e){return [];}}
// A clip's bytes, from its src: the fragment #lp-audio/<block>/<n> names entry n of an audio block —
// a slide's, keyed by its index, or a bookend's, keyed by name (engineering/ftt.md §Encodings), and a data: URI is the clip itself. Anything else — a path,
// a remote URL — plays nothing: this file is self-contained and offline by contract.
function clipUri(src,i,uris){var m=/^#lp-audio\\/([a-z0-9-]+)\\/(\\d+)$/.exec(src||'');
 if(m)return m[1]===String(i)?(uris[+m[2]]||null):null;
 return /^data:/.test(src||'')?src:null;}
// ---- the caption crawl -------------------------------------------------------------
// The Studio's treatment (PresentCaption.tsx), reproduced: a teleprompter where the line
// being read sits CENTERED, read lines lift up and out, upcoming lines rise from below, and
// words light as they are spoken. Only a masked ~3-line band is visible, so it can never bury
// the slide. React + Tailwind cannot cross into a CSP-hashed vanilla script, so the PRESENTATION
// is rebuilt here — but the TIMING is not reimplemented: makeCursor and positionAt above are the
// FTT's own kernels, inlined verbatim.
var seg=null,cursor=null,held={cueIndex:0,wordIndex:0},cueFrom=0,cueLead=0,cueClips={};
// Build the crawl's DOM once per slide. textContent per word — never innerHTML, because every
// one of these strings is deck-authored.
function renderCrawl(track){
 if(!capBand)return;
 capBand.textContent='';
 var inner=document.createElement('div');
 inner.className='lp-cap-track';
 for(var i=0;i<track.cues.length;i++){
  var line=document.createElement('div');
  line.className='lp-cap-line';
  line.setAttribute('data-cue',String(i));
  for(var j=0;j<track.cues[i].words.length;j++){
   var sp=document.createElement('span');
   sp.className='lp-cap-w';
   sp.setAttribute('data-cw',i+'-'+j);
   sp.textContent=track.cues[i].words[j].display;
   line.appendChild(sp);
   if(j<track.cues[i].words.length-1)line.appendChild(document.createTextNode(' '));
  }
  inner.appendChild(line);
 }
 capBand.appendChild(inner);}
// Center the ACTIVE WORD's line in the band and paint the read/spoken state. Following the
// WORD rather than the line's midpoint matters on a sentence that wraps: the word being
// spoken stays in the opaque band instead of scrolling into the fade.
function paintCrawl(){
 if(!capBand||!cursor||!capBand.firstChild)return;
 var inner=capBand.firstChild;if(!inner)return;
 var ci=Math.min(cursor.track().cues.length-1,Math.max(0,held.cueIndex)),wi=held.wordIndex;
 var lines=inner.childNodes;
 for(var i=0;i<lines.length;i++){
  lines[i].className='lp-cap-line'+(i<ci?' lp-read':i>ci?' lp-up':' lp-now');
  var ws=lines[i].childNodes;
  for(var j=0;j<ws.length;j++){
   if(ws[j].nodeType!==1)continue;
   var spoken=i<ci||(i===ci&&j/2<=wi);
   ws[j].className='lp-cap-w'+(i===ci?(spoken?' lp-said':' lp-soon'):'');
  }
 }
 var target=inner.querySelector('[data-cw="'+ci+'-'+wi+'"]')||inner.querySelector('[data-cue="'+ci+'"]');
 if(target)inner.style.transform='translateY('+(capBand.clientHeight/2-(target.offsetTop+target.offsetHeight/2))+'px)';}
// positionAt holds the last word through every pause, so the crawl never lurches back to line
// one at a full stop.
function tickCrawl(localMs){
 if(${G ? '' : '!capBand||'}!cursor||!seg)return;
 var p=positionAt(seg,localMs,cursor);
 if(p.cueIndex>=0)held={cueIndex:p.cueIndex,wordIndex:p.wordIndex};
 paintCrawl();${G ? 'guideWord();' : ''}}
function clearCaption(){${G ? 'guideBeat(-1,narPlaying);' : ''}stopCrawlLoop();if(capBand)capBand.textContent='';cursor=null;held={cueIndex:0,wordIndex:0};}
// THE CLOCK, in ms from the start of the slide's segment: the cue's onset (from positionAt's
// layout) plus how far into the cue we are. A cue with a clip reads the media element, minus the
// encoder silence it skipped (rule 7); a cue with no clip reads the wall clock from when it
// started. So the crawl runs through a sentence the author never prepared, and through a
// captions-only export, instead of sitting frozen on word one.
var rafId=0,silentFrom=0;
function crawlClock(){return cueFrom+Math.max(0,silentFrom?Date.now()-silentFrom:(au?au.currentTime*1000-cueLead:0));}
// Driven by rAF, not the timeupdate event. That fires roughly four times a second, which is
// a visible stutter on a teleprompter: a word would light two or three at a time. rAF costs
// little here and only runs while something is actually being spoken.
function crawlLoop(){
 if(!narPlaying||(!silentFrom&&(!au||au.paused))){rafId=0;return;}
 tickCrawl(crawlClock());
 rafId=requestAnimationFrame(crawlLoop);}
function startCrawlLoop(){if(${G ? '(capBand||guideReads())' : 'capBand'}&&!rafId)rafId=requestAnimationFrame(crawlLoop);}
function stopCrawlLoop(){if(rafId){cancelAnimationFrame(rafId);rafId=0;}silentFrom=0;}
function setPlaying(on){narPlaying=on;${G ? 'if(!on)guideBeat(-1,false);' : ''}
 if(playBtn){playBtn.setAttribute('aria-pressed',on?'true':'false');playBtn.innerHTML=on?PAUSE_ICON:PLAY_ICON;
  playBtn.setAttribute('aria-label',on?'Pause narration':'Play narration');playBtn.setAttribute('title',on?'Pause narration':'Play narration');}}
function speakSlide(i){
 stopAudio();spokeSlide=i;seg=segFor(i);cueClips={};cursor=null;
 speakSeg(i);}
// A bookend speaks exactly as a slide does, with its clips in the block its id names. \`s\` is the
// fresh copy the caller already resolved, so the greeting's variant is read from the clock once.
function speakBookend(s){
 stopAudio();seg=s;cueClips={};cursor=null;bk=s.id;
 speakSeg(bk);}
function speakSeg(key){
 if(seg&&seg.audio){var uris=clipsFor(key);
  for(var c=0;c<seg.audio.clips.length;c++){var cl=seg.audio.clips[c];cueClips[cl.cue]={a:clipUri(cl.src,key,uris),l:cl.lead||0,m:cl.measured||0};}}
 // One cursor per slide, over the slide's own track, re-anchored per clip below. It exists with or
 // without a caption band, because the transport times every cue through positionAt, which reads it.
 held={cueIndex:0,wordIndex:0};
 if(seg&&seg.track){cursor=makeCursor(seg.track);if(capBand){renderCrawl(cursor.track());paintCrawl();}}
 nextCue(0);}
// The slide's layout as it stands NOW — after whichever clips have re-timed the cursor, and without
// any clip that failed. Cheap: one pass over the slide's cues.
function layout(){return positionAt(seg,0,cursor);}
// A cue with no clip, or one whose clip failed: show its caption, crawl on the estimate, and hold
// for however long positionAt says a cue with no clip plays — the estimate, never under the floor
// (rule 4). The clip is dropped from this slide's segment first, so positionAt lays the cue out
// as silent.
function silentCue(k,after){
 if(seg&&seg.audio){seg.audio.clips=seg.audio.clips.filter(function(c){return c.cue!==k;});}
 cueLead=0;silentFrom=Date.now();startCrawlLoop();clearBeat();
 beatT=setTimeout(after,layout().played[k]);}
function nextCue(k){
 if(!narPlaying)return;
 var n=cursor?cursor.track().cues.length:0;
 if(k>=n){if(bk)endBookend();else endSlide();return;}
 var lay=layout();
 cueFrom=lay.onsets[k];
 held={cueIndex:k,wordIndex:0};paintCrawl();${G ? 'guideBeat(k,true);' : ''}
 // The BREATH after this sentence (positionAt's gaps: the track's gap to the next cue, and after
 // the last one the slide's tail), so the slide boundary does not land on the final syllable.
 // A ZERO breath runs at once: a clip that overran its estimate leaves the next sentence a gap of 0,
 // and a timer armed for it inside this long chain of timers is held to 4 ms by every browser
 // (the HTML nested-timer rule), which moved every later slide off timeline().
 var after=function(){clearBeat();var gap=layout().gaps[k];if(gap>0)beatT=setTimeout(function(){nextCue(k+1);},gap);else nextCue(k+1);};
 var clip=cueClips[k];
 if(!clip||!clip.a){silentCue(k,after);return;}
 if(RENDER){if(!(clip.m>clip.l)){silentCue(k,after);return;}
  if(cursor)cursor.align(k,cursor.track().cues[k].start,Math.max(1,clip.m-clip.l));
  RENDER.log.push(bk?{bookend:bk,cue:k,at:performance.now()}:{slide:spokeSlide,cue:k,at:performance.now()});
  cueLead=0;silentFrom=Date.now();startCrawlLoop();clearBeat();
  beatT=setTimeout(after,layout().played[k]);return;}
 silentFrom=0;
 var a=audioEl();
 // The clip is done with once it ends: a late error event from it must not re-run this cue.
 a.onended=function(){a.onerror=null;after();};
 // SEEK PAST THE ENCODER'S LEADING SILENCE. A clip we encoded carries ~46 ms of it (LAME's
 // ENCDELAY+DECDELAY), and lamejs writes no gapless header, so no decoder trims it by itself.
 // Left in, audio starts after its own caption on every sentence and the tuned breath between
 // sentences grows ~28%. The value is 0 for a clip that arrived already compressed.
 var lead=clip.l||0,anchored=false;cueLead=lead;
 // Both steps wait for a KNOWN duration longer than the lead. WebKit can fire loadedmetadata before
 // it knows an MP3's length (duration NaN), and a seek then makes it treat the clip as 1 ms long:
 // it fires ended at once and the sentence is skipped in silence (measured on WebKitGTK 2.52). So
 // a clip whose length arrives late is anchored on durationchange instead.
 var anchor=function(){
  if(anchored||!(isFinite(a.duration)&&a.duration*1000>lead))return;
  anchored=true;
  if(lead>0&&a.currentTime*1000<lead){try{a.currentTime=lead/1000;}catch(e){}}
  // RE-ANCHOR to the clip's REAL SPEECH duration — the decoded length MINUS the silence we just
  // skipped — the same call Present makes from Suono's measured onset. This is why nothing has to
  // be measured at bake time: the estimate ships, and the truth arrives with the audio.
  if(cursor){cursor.align(k,cursor.track().cues[k].start,Math.max(1,a.duration*1000-lead));}
 };
 a.onloadedmetadata=anchor;a.ondurationchange=anchor;
 a.onplaying=function(){startCrawlLoop();};
 // A CLIP THAT WILL NOT DECODE falls back to the estimate, exactly as a cue with no clip does
 // (rule 4). It arrives twice — the element's error event AND the play() promise rejecting with
 // NotSupportedError — in either order, so the fallback runs once per attempt. It used to stop
 // narration outright: the rejection ran the autoplay-refusal branch below, which cleared the
 // fallback the error event had just started.
 var g=++gen,fell=false;
 var fallback=function(){if(g!==gen||fell)return;fell=true;
  a.onended=null;a.onerror=null;a.onloadedmetadata=null;a.ondurationchange=null;a.onplaying=null;try{a.pause();}catch(e){}
  silentCue(k,after);};
 a.onerror=fallback;
 a.src=clip.a;
 // play() settles ASYNCHRONOUSLY. Re-src'ing before the previous promise settles rejects it
 // with AbortError, and an identity-less handler would then tear down the state of the cue
 // that REPLACED it — leaving the button reading "Play" and the caption blank while the audio
 // kept running (a double-click on Play was enough). The generation stamp ignores a rejection
 // that belongs to a cue we have already moved past. A CURRENT NotAllowedError means autoplay
 // was refused, so narration stops; any other current rejection is the clip itself failing.
 var pr=a.play();
 if(pr&&pr.catch)pr.catch(function(e){if(g!==gen)return;
  if(e&&e.name==='NotAllowedError'){setPlaying(false);stopAudio();clearCaption();return;}
  fallback();});
}
function endSlide(){
 clearCaption();
 if(t.index>=slides.length-1){
  // The deck's CLOSING, once: narration reached the end on its own — a narrated last slide ran
  // out of cues, or autoplay arrived on a silent one. It waits its own hold (the gap after the
  // last slide), as an arriving slide does. Manual navigation onto a silent last slide ends
  // narration in onSlideShown instead, and never gets here.
  var c=closed?null:bookendFor('closing');
  if(c){closed=true;spokeSlide=t.index;clearBeat();
   var wait=positionAt(c,0,makeCursor(c.track)).wait;
   if(wait>0)beatT=setTimeout(function(){if(narPlaying)speakBookend(c);},wait);else if(narPlaying)speakBookend(c);return;}
  setPlaying(false);return;}
 // A zero hold speaks at once, in this task: a run of silent slides with 0 holds recurses here
 // (endSlide → speakSlide → nextCue → endSlide, a few frames a slide) until the first real timer or
 // clip, and those slides are never painted, which is what timeline() says (0 ms on screen).
 // Advance FIRST, then hold on the slide that arrived, then speak (rule 2). The hold is the
 // ARRIVING slide's — its segment's wait, as positionAt lays it out: a section opener waits the
 // deeper beat. The deck is anchored on the arriving slide from here, so navigating BACK during
 // the hold is a real move that speaks at once (rule 6) rather than a no-op that waits it out.
 // go, not next: narration is per SLIDE (engineering/decisions/2026-11-09-steps-as-a-behavior.md, "Not decided
 // here"), so autoplay moves to the next slide and lands it at rest, as the Studio's autoplay does. next would walk a
 // stepping slide's steps and speak the same slide once per step.
 autoNav=true;t.go(t.index+1,true);autoNav=false;spokeSlide=t.index;
 var s=segFor(t.index),hold=s?positionAt(s,0,s.track?makeCursor(s.track):undefined).wait:0;
 clearBeat();if(hold>0)beatT=setTimeout(function(){if(narPlaying)speakSlide(t.index);},hold);else if(narPlaying)speakSlide(t.index);}
// A bookend has run out of cues (its tail breath already waited by nextCue). After the greeting
// the deck speaks the slide it is on; after the closing, narration is over.
function endBookend(){var was=bk;bk=null;clearCaption();
 if(was==='closing'){setPlaying(false);return;}
 speakSlide(t.index);}
// Narration belongs to Present, and the guard has to run on the way IN as well as out: the
// play control lives in the bar, which is a SIBLING of the view container rather than a
// descendant, so no view-scoped CSS rule can reach it. Starting narration from Read-Article
// otherwise read the deck aloud with the caption band hidden while the invisible transport
// advanced the slides underneath.
function toggleNarration(){if(view!=='present')return;
 if(narPlaying){setPlaying(false);stopAudio();clearCaption();}
 else{setPlaying(true);
  // Narration reads the whole slide, so Play shows it whole: a build part-way through its walk (step 0 on entry, D2)
  // comes to rest first, as every slide autoplay reaches does (go(i, true) below).
  autoNav=true;t.go(t.index,true);autoNav=false;
  // The GREETING: only on the very first Play of this page load, and only from slide 1.
  if(!greeted){greeted=true;var g=t.index===0?bookendFor('greeting'):null;
   if(g){spokeSlide=t.index;speakBookend(g);return;}}
  speakSlide(t.index);}}
if(playBtn)playBtn.onclick=toggleNarration;
// Manual navigation mid-delivery re-anchors on the slide the viewer chose — they moved the
// deck, so the narration follows them (rule 6). Two things must NOT re-anchor:
//   · our OWN advance (the autoNav guard), or the slide would start twice; and
//   · a navigation that did not actually move. createTransport fires onShow even for a
//     clamped edge no-op, deliberately, so chrome stays in sync — but pressing Right on the
//     last slide is the most natural "is it over?" gesture there is, and it restarted that
//     slide's narration from the top. Comparing against the slide we are anchored on tells a
//     real move from a no-op; nothing else can.
// A SILENT slide the viewer chose is one they want to look at, so the player STAYS on it, with
// narration still armed, and speaks again when they move to a narrated slide (rule 6, owner
// ruling 2026-09-25). Speaking it would reach endSlide at once, and the deck used to leave the
// slide as soon as the viewer arrived. A silent LAST slide ends narration instead, as reaching the
// end does: nothing after it can speak, so an armed Pause button would promise nothing. Play on a
// silent slide is rule 1: it advances at once and holds on the slide that arrives.
onSlideShown=function(i){if(narPlaying&&!autoNav){if(i!==spokeSlide){${G ? 'guideBeat(-1,true);' : ''}var s=loadFtt().segments[i];
 if(s&&s.kind!=='hold')speakSlide(i);else{stopAudio();clearCaption();spokeSlide=i;if(i>=slides.length-1)setPlaying(false);}}}else if(!narPlaying)clearCaption();};
// Leaving Present stops the audio rather than letting a disembodied voice read over the
// article view, and takes the play control with it so it cannot be started from there.
onViewChanged=function(v){if(playBtn)playBtn.style.display=v==='present'?'':'none';${G ? "if(guideBtn&&GUIDE_API)guideBtn.style.display=v==='present'?'':'none';" : ''}
 if(v!=='present'&&narPlaying){setPlaying(false);stopAudio();clearCaption();}};
`;
}

/** The delivery preset the Guide plays a deck under (lib/core/resolve-delivery.mjs), trimmed to
 *  the fields `guide-conductor.ts` and the player's stage read. */
export function guideDeliveryOf(source, refs = null) {
	const d = resolveDelivery(frontMatterDelivery(source || ''));
	// Only a slide whose producer bound it carries refs; the key is absent when none does, so an
	// unbound deck's delivery is unchanged.
	const bound = Array.isArray(refs) && refs.some((r) => Array.isArray(r) && r.length) ? refs.map((r) => (Array.isArray(r) && r.length ? r : null)) : null;
	return { name: d.name, budget: d.budget, floor: d.floor, ink: d.ink, dim: d.dim, dimMark: d.dimMark, dimInner: d.dimInner, fade: d.fade, hold: d.hold, wordFocus: d.wordFocus, strength: d.strength, motion: d.motion, ...(bound ? { refs: bound } : {}) };
}

/** The single inline player script (hashed by the CSP). Pure DOM transport.
 *  @param {string} [animaJs] the pre-bundled Anima host+backends IIFE, appended (and the
 *   scenes hydrated) only when the deck carries a live scene — same <script>, so the sha256
 *   CSP hash covers it. Empty → a scene-less export stays byte-identical (the golden holds).
 *  @param {{slide:number, section:number}|null} [beats] the deck's resolved pace, when the
 *   deck ships baked narration. Null → not one byte of the narration transport (nor its two
 *   hook call sites) is emitted, so a deck without audio is byte-identical to before it
 *   existed — including every deck the CLI exports, which has no clip store to bake from. */
// `_captions` keeps its place for positional callers, and no longer changes a byte: since FTT
// step 2 the timing kernels ship with any narration, captions or not (see the kernel block below).
export async function playerJs(animaJs = '', beats = null, _captions = !!beats, canvas = PLAYER_CANVAS, chart = null, guide = null, collage = false, copy = false, consent = null, reveal = false) {
	// Inline the shared transport kernel (lib/core/present-transport.mjs) VERBATIM —
	// the player's script is CSP-hashed and cannot import, so its source is embedded
	// via `.toString()`. This is HARD RULE #1: the fit math + index/nav bounds + the
	// keymap live once and the docs-site transports import the same module. The
	// player's fit reproduces its historical scale exactly (insetX 56, insetY 48+56).
	const { fitScale, createTransport, keyAction, swipeAction, PRESENT_KEYMAP, stepMove, stepEnter } = await import('../core/present-transport.mjs');
	// The screen canvas, carried as text like fitScale (the bundler maps an inlined kernel by this `await import` form).
	const { screenCanvas } = await import('../core/screen-canvas.mjs');
	// The step half of the cursor (engineering/decisions/2026-11-09-steps-as-a-behavior.md): the pure
	// `stepMove` / `stepEnter` above, and the DOM painter + reader, inlined the same way so the player
	// walks a `_build` / `_focusSteps` slide exactly as the Studio's Present does.
	const { applyStepAt, stepsOfSection } = await import('../core/step-state.mjs');
	// Bind each inlined kernel function to a STABLE `var` name rather than relying on
	// `.toString()` emitting a `function <name>(){…}` DECLARATION. A minifying bundler
	// (the docs-site PRODUCTION build behind the Studio export) renames these module
	// functions — createTransport→Q, keyAction→G, and the PRESENT_KEYMAP const→P — so
	// their `.toString()` no longer declares the identifier the player code below calls.
	// That threw `createTransport is not defined` at runtime → the catch stripped .lp-js
	// → the Studio-exported player showed only the no-JS floor (blank/stacked) on every
	// browser. `var name = <source>` makes the binding independent of the emitted function
	// name; the CLI (unminified) path is byte-for-byte unaffected in behavior. keyAction is
	// ALSO always called with the keymap passed explicitly (see keydown handler below), so
	// its `map = PRESENT_KEYMAP` default — whose free reference the minifier likewise
	// renames — is never evaluated.
	// The FTT kernels, shared VERBATIM with every other FTT reader (docs/src/lib/battuta/) — the
	// same `unpackTrack` that decodes the packed track, the same cursor `at()` / `align()` that
	// drive Present's teleprompter, and the same `positionAt` the video renderer will lay frames
	// out with. Inlined for the same reason the transport is: this script is CSP-hashed and
	// cannot import. Each is self-contained by contract, pinned by
	// test/unit/export/inlinable-kernels.test.js and, against a MINIFIED build, by
	// test/unit/export/ftt-conformance.test.js. `positionAt`'s one module-scope reference is in
	// the branch that builds its own cursor, and narrationJs always passes one.
	// Loaded and inlined ONLY for a deck that ships narration. A silent export must stay
	// byte-identical to what it was before this feature existed — which the frozen-artifact
	// golden enforces, and which caught this line the first time it was written
	// unconditionally. All three ship with ANY narration, captions or not: the transport times
	// every cue and hold through positionAt, so an audio-only export needs them as much as one
	// with a band. (Until the step-2 inversion pass, an audio-only export restated the timing
	// rules by hand instead, which is exactly the second copy that drifts.)
	const ftt = beats ? await import('@laticent/battuta') : null;
	// `greetingPeriod` picks the greeting's variant from the viewer's clock
	// (lib/core/resolve-bookends.mjs), inlined for the same reason and pinned by the same test.
	const { greetingPeriod } = ftt ? await import('../core/resolve-bookends.mjs') : {};
	const capKernel = ftt
		? `var unpackTrack=${ftt.unpackTrack.toString()};\nvar makeCursor=${ftt.makeCursor.toString()};\nvar positionAt=${ftt.positionAt.toString()};\nvar greetingPeriod=${greetingPeriod.toString()};\n`
		: '';
	const kernel =
		capKernel +
		`var PRESENT_KEYMAP=${JSON.stringify(PRESENT_KEYMAP)};\n` +
		`var keyAction=${keyAction.toString()};\n` +
		`var fitScale=${fitScale.toString()};\n` +
		`var createTransport=${createTransport.toString()};\n` +
		`var stepMove=${stepMove.toString()};\n` +
		`var stepEnter=${stepEnter.toString()};\n` +
		`var applyStepAt=${applyStepAt.toString()};\n` +
		`var stepsOfSection=${stepsOfSection.toString()};\n` +
		`var swipeAction=${swipeAction.toString()};`;
	// The two seams the narration transport hangs off. Emitted (declaration AND call sites)
	// only for a deck that ships audio, so a silent deck's script is unchanged to the byte.
	const narDecl = beats ? 'var onSlideShown=null,onViewChanged=null;\n' : '';
	const narShown = beats ? '\n if(onSlideShown)onSlideShown(i);' : '';
	const narView = beats ? '\n if(onViewChanged)onViewChanged(v);' : '';
	// THE CHART REVEAL (engineering/decisions/2026-11-16-cenno-popover-library.md §7): a deck with a chart
	// detail gets hover, tap and keyboard detail cards in Present. The bundle (Cenno + the shared chart
	// model) is mounted from INSIDE this scope, so it reads the stage, the slide on stage and the player's
	// own two-finger guard (`pinch`) without any of them leaking onto window; a slide or view change closes
	// the card. Emitted only for such a deck, so every other player stays byte-identical (the golden).
	const revealShown = reveal ? '\n if(lpReveal)lpReveal.onSlide();' : '';
	const revealMount = reveal
		? "var lpReveal=null;try{if(window.__feybonReveal)lpReveal=window.__feybonReveal.mount({root:lpEl('lp-stage'),section:function(){return view==='present'?slides[t.index]||null:null;},pinching:function(){return pinch;},reduced:reduceMotion,chromeAttrs:['data-lp-view']});}catch(e){lpReveal=null;}\n"
		: '';
	let js = `(function(){
${kernel}
${narDecl}var root=document.documentElement,app=document.querySelector('body > #lp-app');
if(!app)return;
// ---- resolving the player's OWN chrome ---------------------------------------------
// THE DOCUMENT BODY IS DECK CONTENT. The engine renders authored HTML and \`id\` survives
// sanitization, so a slide can carry an element with any id it likes — including these. A
// bare getElementById then hands the transport whichever one comes first in tree order, and
// every chrome node below is emitted AFTER the slides, so the deck's element wins.
//
// Observed on a real exported artifact: a slide containing an element with id="lp-next" left
// the shipped player's Next button with no handler at all. Keyboard nav still worked, so the
// deck looked fine until someone clicked the control.
//
// SCOPING THE SELECTOR IS NOT ENOUGH — it must be ROOTED. The first version of this fix used
// document.querySelector('#lp-app > #lp-nav > #lp-next') and argued the child combinator was
// "a boundary a deck structurally cannot reach across". That was wrong, and the adversarial
// trio broke it before merge: a descendant selector matches ANY such chain, so a slide that
// builds its OWN <div id="lp-app"><div id="lp-nav"><button id="lp-next"> reproduces the whole
// path. Since every chrome node below #lp-stage is emitted AFTER the slides, the forged chain
// wins document order and the real Next button ends up with no handler — verbatim the bug
// being fixed. Eleven of the seventeen entries fell to it, and so did the transport bar's
// narration controls, which had been "scoped" this way since #1393.
//
// What actually holds is an ANCHOR: 'body > #lp-app' and 'body > #lp-bar' are unreachable from
// inside a slide, because a slide is a descendant of #lp-stage and can never be a direct child
// of body. So resolve those two roots once, then query RELATIVE to them with :scope. A deck
// can still emit any id it likes; it just can no longer be found by a lookup that starts from
// a node it does not control. (#1462 item 3.)
//
// Article and TOC content is DERIVED from the deck, so it can carry forged ids too — which is
// why #lp-article and #lp-toc are resolved through #lp-doc rather than by id, and why the
// two collection queries below are rooted at the resolved element, never at \`document\`.
var CHROME={'lp-stage':[0,':scope > #lp-stage'],'lp-nav':[0,':scope > #lp-nav'],'lp-prev':[0,':scope > #lp-nav > #lp-prev'],'lp-next':[0,':scope > #lp-nav > #lp-next'],'lp-read-nav':[0,':scope > #lp-read-nav'],'lp-top':[0,':scope > #lp-read-nav > #lp-top'],'lp-bottom':[0,':scope > #lp-read-nav > #lp-bottom'],'lp-notes':[0,':scope > #lp-notes'],'lp-notes-body':[0,':scope > #lp-notes > #lp-notes-body'],'lp-doc':[0,':scope > #lp-doc'],'lp-toc':[0,':scope > #lp-doc > #lp-toc'],'lp-article':[0,':scope > #lp-doc > #lp-article'],'lp-count':[1,':scope > #lp-count'],'lp-count-sr':[1,':scope > #lp-count-sr'],'lp-notes-btn':[1,':scope > #lp-notes-btn'],'lp-full':[1,':scope > #lp-full'],'lp-mode':[1,':scope > #lp-mode'],'lp-progress':[1,':scope > #lp-progress'],'lp-progress-fill':[1,':scope > #lp-progress > #lp-progress-fill'],'lp-progress-tip':[1,':scope > #lp-progress-tip']};
var lpBar=document.querySelector('body > #lp-bar');
function lpEl(id){var e=CHROME[id];if(!e)return null;var r=e[0]?lpBar:app;return r?r.querySelector(e[1]):null;}
// Progressive enhancement: mark JS active so the present/read CSS (which hides every
// slide until one is .lp-active) only engages when this script actually runs. If it is
// blocked (a strict CSP on some browsers), disabled, or throws, .lp-js is never left
// set and the slides fall back to a readable stacked column (see playerCss NO-JS FLOOR).
try{
root.className+=(root.className?' ':'')+'lp-js';
// Each slide is wrapped in a .lp-frame (document order matches slides, one wrapper
// per section) — present toggles visibility on the FRAME (sized to match the section, so
// it's a transparent no-op box) while the SECTION itself keeps the transform-scale. This
// keeps the fixed-canvas cqi/cqh layout intact in every view — see playerCss.
// Both lists are ROOTED at the player's own #lp-stage and read only its direct children
// (#1501): \`class\` and \`data-feybon-slide\` survive sanitizing, so a document-wide query
// counted a slide's own <div class="lp-frame"> and nested <section data-feybon-slide> as
// slides, and the transport showed a fragment of slide 1 under slide 2's narration.
var lpStage=lpEl('lp-stage');
var frames=lpStage?[].slice.call(lpStage.querySelectorAll(':scope > .lp-frame')):[];
var slides=frames.map(function(f){return f.querySelector(':scope > section[data-feybon-slide]');});
var count=lpEl('lp-count'),countSr=lpEl('lp-count-sr'),view='present';
var prog=lpEl('lp-progress'),progFill=lpEl('lp-progress-fill'),progTip=lpEl('lp-progress-tip');
var prevBtn=lpEl('lp-prev'),nextBtn=lpEl('lp-next');
var t=createTransport({count:slides.length,onShow:render,stepsOf:function(n){return stepsOfSection(slides[n]);},stepMove:stepMove,stepEnter:stepEnter});
if(prevBtn)prevBtn.onclick=function(){t.prev();};
if(nextBtn)nextBtn.onclick=function(){t.next();};
// A slide's link, by the one rule every surface uses (lib/core/link-open.mjs): a web link opens in a NEW TAB with no
// opener and no referrer, for a plain, middle, Ctrl, Cmd, Shift or Alt click alike, so the reader never loses the deck
// and the page cannot reach back into it (it used to leave a modified click to the browser, which sent the referrer);
// \`mailto:\` and \`tel:\` go to the browser, which hands them to the mail or phone app; any other address opens
// nothing. A SLIDE link (\`#id\`) moves the deck to the slide that holds its target: it used to scroll a hidden
// slide and do nothing visible. The target is looked up among the player's own \`slides\` (a slide's own id first,
// then the ids inside it), never document-wide: deck content can carry any id (the CHROME note above).
// Delegated on the stage, so it covers Present and Read · Slides alike.
${linkOpenScript()}
(function(){var st=lpEl('lp-stage');if(!st)return;
 window.__feyLinkSlide=function(id){var n=slideOfId(id);if(n>=0)t.go(n);};
 function slideOfId(id){var n;for(n=0;n<slides.length;n++)if(slides[n]&&slides[n].id===id)return n;
  for(n=0;n<slides.length;n++){try{if(slides[n]&&slides[n].querySelector('#'+CSS.escape(id)))return n;}catch(_q){}}return -1;}
 function onLink(e){
  if(e.defaultPrevented)return;
  var a=__feyLinkOf(e.target);if(!a||!st.contains(a))return;
  __feyLinkOpen(e);
 }
 st.addEventListener('click',onLink);st.addEventListener('auxclick',onLink);
})();
// Measure the STAGE ELEMENT ITSELF, not innerWidth/innerHeight. The stage is the
// flex-column's growing child, so its own clientWidth/clientHeight IS the exact box
// place-items:center centers within — reading that same box makes the fit scale and
// the centering box identical by construction, symmetric regardless of any
// viewport-measurement quirk in whatever engine is hosting the file. The scale is
// published as a CSS var so the ACTIVE FRAME sizes to the scaled footprint (which
// place-items:center can actually center); a fixed 720px frame overflowed a short
// stage and grid top-aligned it, pushing the slide down.
// THE SCREEN CANVAS (lib/core/screen-canvas.mjs, the same rule as the Studio): a 4K deck is laid out on HD wherever
// the slide is shown at ${FOUR_K_FROM} device px or fewer across (the kernel's own function, carried as text). WebKit pays every layer inside the slide at the slide's
// own box times the density squared, so a 4K player on an iPhone could reload the tab. The slide CSS is canvas-agnostic
// apart from its box, so only the box changes. --lp-cw/--lp-ch/--lp-cwn carry it; the no-JS floor keeps the export's canvas.
var LP_NW=${canvas.w},LP_NH=${canvas.h},LP_SIZE=${JSON.stringify(canvas.w === 3840 && canvas.h === 2160 ? '4k' : '')},lpCW=LP_NW,lpCH=LP_NH;
var screenCanvas=${screenCanvas.toString()};
function lpCanvas(stW,stH,ix,iy){if(!LP_SIZE)return;
 var shown=LP_NW*fitScale({stageW:stW,stageH:stH,slideW:LP_NW,slideH:LP_NH,insetX:ix,insetY:iy});
 var hd=screenCanvas(LP_SIZE,shown,window.devicePixelRatio||1)==='hd';lpCW=hd?${HD_W}:LP_NW;lpCH=hd?${HD_H}:LP_NH;
 root.style.setProperty('--lp-cw',lpCW+'px');root.style.setProperty('--lp-ch',lpCH+'px');root.style.setProperty('--lp-cwn',String(lpCW));
 // The slide's own 1% (--_sec-1cqi), which the engine stamps from the canvas and the runtime re-stamps only when a
 // section's attributes change: written here with the box, the value the runtime would measure (lib/runtime patchSectionGeometry).
 var q=(lpCW/100).toFixed(3)+'px',qh=(lpCH/100).toFixed(3)+'px';
 document.querySelectorAll('section[data-feybon-slide]').forEach(function(s){
  if(s.style.getPropertyValue('--_sec-1cqi')!==q)s.style.setProperty('--_sec-1cqi',q);
  if(s.style.getPropertyValue('--_sec-1cqh')!==qh)s.style.setProperty('--_sec-1cqh',qh);});}
function fit(){if(view!=='present')return;
 var st=lpEl('lp-stage');if(!st)return;
 lpCanvas(st.clientWidth,st.clientHeight,40,40);
 root.style.setProperty('--lp-fit-present',fitScale({stageW:st.clientWidth,stageH:st.clientHeight,slideW:lpCW,slideH:lpCH,insetX:40,insetY:40}));}
// READ·SLIDES fit: size each slide to the SAME footprint Present uses — fitScale over the
// visible stage box with the same 40px inset — so the first slide is IDENTICAL between the
// two tabs (a seamless switch, no jump) and each slide fills the viewport with the next
// PEEKING below (the scroll hint). Was: fill-the-width (clientWidth-32)/1280, which ran the
// slide edge-to-edge and clipped its bottom on a wide/tall viewport. The CSS default (.28)
// still covers the first paint + the no-JS floor.
function fitRead(){var st=lpEl('lp-stage');if(!st)return;
 lpCanvas(st.clientWidth,st.clientHeight*0.86,40,0);
 // Fit into ~86% of the visible stage HEIGHT (with a 40px side inset) — nearly Present-sized,
 // but the reserved ~14% guarantees the NEXT slide peeks below the fold on every viewport,
 // not just sits at the exact edge. Width stays the constraint on a narrow/portrait screen.
 root.style.setProperty('--lp-fit',fitScale({stageW:st.clientWidth,stageH:st.clientHeight*0.86,slideW:lpCW,slideH:lpCH,insetX:40,insetY:0}));}
function render(){var i=t.index;frames.forEach(function(f,n){f.classList.toggle('lp-active',n===i);
 // Every stepping slide shows the cursor's step when it is the slide on stage and rests otherwise,
 // so Read · Slides (which shows them all) reads each one whole.
 applyStepAt(slides[n],n===i&&view==='present'?t.step:null);});
 // The VISIBLE text stays the compact "2 / 7" the design wants; the accessible
 // name spells it out, because a screen reader announcing a bare "2 / 7" gives a
 // braille or eyes-free user no idea what the two numbers are (gap G3). aria-label
 // wins over text content for the name, so the two can differ deliberately.
 // The VISIBLE counter is decoration ("2 / 7") and is aria-hidden; a separate sr-only
 // live region carries the words. The previous shape put aria-label on a bare span,
 // whose implicit role is generic — where ARIA PROHIBITS aria-label (axe:
 // aria-prohibited-attr). Chromium honored it, but a live region announces its
 // changed TEXT, not its name, so a screen reader actually got "2 / 7" anyway.
 // This is the pattern the Studio's cinema view already uses.
 if(count)count.textContent=(i+1)+' / '+slides.length;
 if(progFill)progFill.style.transform='scaleX('+((i+1)/slides.length)+')';
 // On a stepping slide the live region says the step too, or an eyes-free reader of a build at step 0 hears a
 // slide that shows nothing yet.
 var sw=stepsOfSection(slides[i]);
 if(countSr)countSr.textContent='Slide '+(i+1)+' of '+slides.length+(sw&&t.step!=null?', step '+t.step+' of '+sw.count:'');
 var st=stepsOfSection(slides[i]);
 if(prevBtn)prevBtn.disabled=i===0&&stepMove(st&&st.kind,st?st.count:0,t.step,'prev')===false;
 if(nextBtn)nextBtn.disabled=i===slides.length-1&&stepMove(st&&st.kind,st?st.count:0,t.step,'next')===false;
 fit();syncNotes();${narShown}${revealShown}}
function setView(v){view=v;app.setAttribute('data-lp-view',v);
 // Off stage a stepping slide rests (every unit shown, nothing lit), the way every still format shows it.
 if(v!=='present')slides.forEach(function(sl){applyStepAt(sl,null);});
 // Mirror the CSS view-hide onto the HIDDEN ATTRIBUTE of the pane that is off.
 // This is for TEXT EXTRACTORS (reader mode, "summarize this page"), not for layout:
 // Readability's visibility check reads the hidden attribute, inline style and
 // aria-hidden — never COMPUTED style — so a pane hidden by a stylesheet rule alone is
 // still extracted. This document carries the deck TWICE (the slide stack in #lp-stage,
 // the prose article in #lp-doc), so every sentence reached the summarizer twice: 2255
 // extracted words for a 1080-word deck, which also halves the deck that fits under
 // Firefox's 3000-word summarize cap. Two properties make this safe. The attribute is
 // set ONLY where the CSS already hides the pane, so it is a provable visual no-op; and
 // it is set only from JS, so the shipped markup is unchanged and the NO-JS FLOOR in
 // playerCss still lays out every slide.
 var docEl=lpEl('lp-doc'),stageEl=lpEl('lp-stage');
 if(docEl)docEl.hidden=v!=='read-article';
 if(stageEl)stageEl.hidden=v==='read-article';
 [].forEach.call((lpBar?lpBar.querySelectorAll(':scope > .lp-seg > [data-lp-btn]'):[]),function(b){b.setAttribute('aria-pressed',b.getAttribute('data-lp-btn')===v);});
 // Both present and read-slides scale the section via a view-scoped CSS transform
 // (var(--lp-fit-present) / var(--lp-fit)), so switching views just re-applies the
 // right rule — no inline transform to clear.
 if(v==='read-slides'){fitRead();revealReadNav();}else hideReadNav();
 if(count)count.style.visibility=v==='present'?'visible':'hidden';if(prog)prog.style.visibility=v==='present'?'visible':'hidden';if(v==='present')render();${narView}${revealShown}}
// Print is a still (S1): every stepping slide prints at rest, whatever step Present was on, and comes back after.
addEventListener('beforeprint',function(){slides.forEach(function(sl){applyStepAt(sl,null);});});
addEventListener('afterprint',function(){if(view==='present')render();});
addEventListener('keydown',function(e){if(view!=='present')return;
 // A focused button keeps Space and Enter (lib/core/frame-agents.mjs does the same): Space on View opens its menu,
 // on Notes toggles the notes, and never turns the deck instead.
 if(e.target&&e.target.closest&&e.target.closest('button')&&(e.key===' '||e.key==='Enter'))return;
 var a=keyAction(e.key,PRESENT_KEYMAP);if(!a)return;t[a]();e.preventDefault();});
// A tap on the progress line says where the reader is, for a moment ("3 of 7"), under the spot tapped.
var tipTimer=0;
if(prog&&progTip&&lpBar)prog.addEventListener('click',function(e){var r=lpBar.getBoundingClientRect();
 progTip.textContent=(t.index+1)+' of '+slides.length;progTip.hidden=false;
 progTip.style.left=Math.max(48,Math.min(r.width-48,e.clientX-r.left))+'px';
 clearTimeout(tipTimer);tipTimer=setTimeout(function(){progTip.hidden=true;},1600);});
// Present now sizes its stage purely in CSS (position:fixed;top:48px;bottom:0), so a
// resize needs only to RE-FIT the slide scale to the new stage box — no JS viewport
// measurement anymore (that was the iOS in-app-browser misreport that pushed the slide
// off-center). fit() reads the stage's own clientWidth/Height, which the browser has
// already recomputed by the time this fires.
function onResize(){fit();fitRead();}
addEventListener('resize',onResize);addEventListener('orientationchange',onResize);
if(window.visualViewport){try{visualViewport.addEventListener('resize',onResize)}catch(e){}}
// Touch/swipe on the present stage — a decisive horizontal drag turns the slide
// (the shared swipeAction; a vertical/short move is ignored so it never fights scroll).
//
// COUNT THE FINGERS FIRST (#1558). swipeAction measures one start point against one end
// point and cannot know how many contacts the gesture held. Unguarded, a two-finger PINCH
// read as the strongest possible swipe — the second finger's pointerdown overwrote sx/sy, so
// the first finger's pointerup was measured against the OTHER finger's start: a dx of roughly
// the whole inter-finger span, well past the 45px threshold and perfectly horizontal. The
// rule is the kernel's (createZoomGesture, 2026-08-10-preview-pinch-zoom.md): a gesture that
// ever held 2+ pointers is a pinch and is never a swipe, until the LAST pointer lifts. Stated
// here rather than inlining that gesture machine: 5.9KB of source, 23% of this whole script,
// to read two of its nine methods in a player with no zoom to drive. Giving the player zoom is
// the sequel, and is what earns those bytes.
//
// COUNT THEM ON THE WINDOW, NOT THE STAGE. The first cut of this fix tracked only pointers
// whose pointerdown hit #lp-stage, mirroring the Studio's targetTouches. That rationale does
// NOT transfer: the Studio's preview is one pane among several, so pane-scoped counting keeps
// a thumb parked on the editor from killing navigation — but the player's stage is the whole
// screen minus its own 119px of chrome (#lp-bar above, #lp-nav below). A pinch with one finger
// on either strip counted ONE contact and turned the deck, verbatim the defect being fixed;
// measured on the real artifact at 390/820/1440, an ordinary bottom-of-screen pinch straddling
// the nav row moved slide 4 to 3. The window is the honest set here, and it makes the rule the
// kernel's without a region caveat. Its cost is real and deliberate: a second contact anywhere
// — a supporting thumb — declines the swipe for as long as it rests. That is STRICTER than
// Present, which reads targetTouches and so ignores a contact on its own rail or arrows; an
// earlier version of this note claimed the two matched, and they do not. The narrower rule was
// tried here and failed: with the stage as the set, a pinch straddling the nav row still turned
// the deck. Telling a resting thumb from a pinch needs relative motion between contacts, which
// belongs in the kernel for both surfaces rather than in a restatement here.
//
// The release is on the window too (a contact can end anywhere, and a leaked id would latch
// the flag and kill every later swipe), and pointercancel beside it because a palm rejection
// or a system gesture ends a contact with no pointerup at all. Neither is enough on its own:
// e.isPrimary is the UA telling us it has no other live contact of that type, so a primary
// press is the start of a fresh gesture and we adopt the browser's truth over our own list.
// That is what makes the guard self-healing against a release nobody enumerated — the property
// the kernel gets for free by being handed the live contact list on every event, and the one
// this local restatement would otherwise lack.
//
// The stage's own listeners run first (bubble phase, and it is on the path to the window), so
// the stage sees the flags as they were BEFORE this contact joined — which is what lets the
// second finger of a pinch still be recorded rather than measured.
//
// ONE guard, on the measuring line — deliberately, after an earlier shape had three overlapping
// ones. That version cleared sw from the counting listener AND read pinch in both stage
// handlers, so no single deletion changed any behavior: each was covered by the others, a
// mutation test could not kill any of them individually, and a comment describing them as
// redundant invited exactly the deletion that later turned out to be unsafe. Overlapping
// guards are not defense in depth when nothing can tell you which one is holding.
//
// So: the counting listener owns pinch and nothing else, the stage records where a press
// started, and the single read below decides. Delete it and the pinch tests fail. sw means only
// "a press began on the stage"; pinch means "this gesture is disqualified".
// A contact is keyed by TYPE AND ID, and the re-sync only drops its own type. isPrimary is
// per pointer type, not global — a mouse press is always primary, and a pen press is primary
// for pen while fingers are live — so a type-blind wipe emptied the list mid-pinch. Measured:
// a stationary mouse click with one finger resting turned the deck BACKWARD, and a live
// two-finger pinch plus a stray pen tap plus a third finger turned it with three contacts on
// the glass. Both were refused before the re-sync existed: a self-heal that resurrects the
// cross-contact arithmetic this whole change is about is not a heal.
//
// The re-sync also clears pinch, and the stage lets a PRIMARY press arm a swipe even while
// pinch is set. Without both, a gesture whose release the platform ate left pinch true with no
// contact able to clear it, and the stage — which runs first — refused the next swipe before
// the window listener could re-sync. The guard healed one gesture LATE: swipe one swallowed,
// swipe two fine. Silent, and the cell named for the property could not fail for it.
var stage=lpEl('lp-stage'),sx=0,sy=0,ex=0,ey=0,sw=false,pts=[],pinch=false;
if(stage){
 var ptKey=function(e){return e.pointerType+'#'+e.pointerId;};
 var ptSettle=function(){if(!pts.length){pinch=false;sw=false;}};
 var ptDrop=function(e){var i=pts.indexOf(ptKey(e));if(i>=0)pts.splice(i,1);ptSettle();};
 addEventListener('pointerdown',function(e){
  // Only pinch is cleared here, never sw: the stage's own handler has already run for THIS
  // press and may have legitimately armed a swipe, and clearing it would eat the gesture.
  if(e.isPrimary){var p=e.pointerType+'#';for(var j=pts.length-1;j>=0;j--)if(pts[j].indexOf(p)===0)pts.splice(j,1);if(!pts.length)pinch=false;}
  if(pts.indexOf(ptKey(e))<0)pts.push(ptKey(e));
  if(pts.length>1)pinch=true;},{passive:true});
 addEventListener('pointerup',ptDrop,{passive:true});addEventListener('pointercancel',ptDrop,{passive:true});
 // MEASURED TO THE LAST MOVE, NEVER TO THE POINTERUP'S OWN POINT. Mobile Safari (iOS 26.5 simulator,
 // platform suite run 44013499171) reported (0, 0) on every touch pointerup, so a TAP read as a drag from
 // the finger to the page's corner: wherever the horizontal part won, the tap turned the slide. A real
 // swipe sends pointermoves; a tap sends none and measures zero.
 stage.addEventListener('pointerdown',function(e){if(view!=='present')return;
  sx=ex=e.clientX;sy=ey=e.clientY;sw=true;},{passive:true});
 stage.addEventListener('pointermove',function(e){if(sw){ex=e.clientX;ey=e.clientY;}},{passive:true});
 stage.addEventListener('pointerup',function(){if(!sw||pinch||view!=='present')return;
  var a=swipeAction({dx:ex-sx,dy:ey-sy});if(a)t[a]();},{passive:true});}
// READ·SLIDES Home/End — an AUTO-REVEALING scroll control. Smooth-scroll to the first /
// last slide (instant under prefers-reduced-motion; older engines jump, still correct).
var topBtn=lpEl('lp-top'),bottomBtn=lpEl('lp-bottom');
var readNav=lpEl('lp-read-nav');
var reduceMotion=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches);
function scrollStage(to){var st=lpEl('lp-stage');if(!st)return;
 try{st.scrollTo({top:to,behavior:reduceMotion?'auto':'smooth'});}catch(e){st.scrollTop=to;}}
if(topBtn)topBtn.onclick=function(){scrollStage(0);};
if(bottomBtn)bottomBtn.onclick=function(){var st=lpEl('lp-stage');if(st)scrollStage(st.scrollHeight);};
// Directional: a button hides (the hidden attribute) when its edge is already reached.
// Returns whether ANYTHING is scrollable — a short deck that fits never shows the control.
var navIdle=null,navEngaged=false;
function readNavDir(){var st=lpEl('lp-stage');if(!st)return false;
 var max=st.scrollHeight-st.clientHeight;var atTop=st.scrollTop<=4,atBottom=st.scrollTop>=max-4;
 if(topBtn){if(atTop)topBtn.setAttribute('hidden','');else topBtn.removeAttribute('hidden');}
 if(bottomBtn){if(atBottom)bottomBtn.setAttribute('hidden','');else bottomBtn.removeAttribute('hidden');}
 return max>4;}
function hideReadNav(){if(readNav)readNav.classList.remove('lp-show');}
// Reveal on intent; idle-hide after 1.5s unless the pointer/focus is engaged with it.
function revealReadNav(){if(!readNav||view!=='read-slides')return;
 if(!readNavDir()){hideReadNav();return;}
 readNav.classList.add('lp-show');
 if(navIdle)clearTimeout(navIdle);if(!navEngaged)navIdle=setTimeout(hideReadNav,1500);}
if(readNav){
 var rStage=lpEl('lp-stage');
 if(rStage){
  rStage.addEventListener('scroll',revealReadNav,{passive:true});
  // iOS / in-app WebKit coalesces (and during momentum defers) the overflow container's
  // scroll event, so a touch-drag scrolls the deck without firing it — the reveal never
  // triggered on mobile (desktop masks this via the wheel + pointer paths). touchstart /
  // touchmove fire reliably throughout the gesture; touchstart also doubles as the universal
  // tap-to-summon-controls affordance, so a plain tap brings the buttons back.
  rStage.addEventListener('touchstart',revealReadNav,{passive:true});
  rStage.addEventListener('touchmove',revealReadNav,{passive:true});
 }
 // Keep it up while the pointer is over it / it holds focus, so it never vanishes mid-reach.
 readNav.addEventListener('pointerenter',function(){navEngaged=true;if(navIdle)clearTimeout(navIdle);if(view==='read-slides'&&readNavDir())readNav.classList.add('lp-show');});
 readNav.addEventListener('pointerleave',function(){navEngaged=false;if(navIdle)clearTimeout(navIdle);navIdle=setTimeout(hideReadNav,1500);});
 readNav.addEventListener('focusin',function(){navEngaged=true;if(navIdle)clearTimeout(navIdle);if(view==='read-slides'&&readNavDir())readNav.classList.add('lp-show');});
 readNav.addEventListener('focusout',function(){navEngaged=false;if(navIdle)clearTimeout(navIdle);navIdle=setTimeout(hideReadNav,1500);});
}
// PRESENT mouse wheel / trackpad — advance or reverse one slide on a decisive wheel notch,
// debounced so one gesture = one slide (a trackpad fires a burst). Present has no native
// scroll (the stage is a fixed centered box), so this is the desktop analog of swipe;
// keyboard ←/→ + the buttons already work. Read·Slides scrolls natively, so it's untouched.
// A TRACKPAD PINCH IS A PINCH (#1558). Chromium, WebKit and Gecko all deliver one as a
// wheel event with ctrlKey set — there is no touch involved and no second pointer to count,
// so the finger-counting guard above cannot see it. Unfiltered, this handler read that as a
// decisive notch and turned the slide, then called preventDefault so the browser's own zoom
// could not happen either: on every laptop, the same wrong-thing-instead-of-the-right-thing
// the touch half had. Measured on the real artifact at 1440 and 390 — pinch out on slide 3
// landed on slide 2. #1555 fixed exactly this arm for the Studio (preview-zoom.ts reads
// ctrlKey || metaKey); the player never got the line, and a doc sentence claiming it had no
// wheel at all is what kept anyone from looking.
//
// Returning WITHOUT preventDefault is the point: the gesture goes back to the browser, which
// zooms the page. So a desktop reader gets real zoom out of this, which is the one verb the
// player still owes on touch (#1578).
var wheelBusy=false;
addEventListener('wheel',function(e){if(view!=='present')return;
 if(e.ctrlKey||e.metaKey)return;
 if(wheelBusy)return;
 var d=Math.abs(e.deltaY)>=Math.abs(e.deltaX)?e.deltaY:e.deltaX;if(Math.abs(d)<8)return;
 wheelBusy=true;setTimeout(function(){wheelBusy=false;},350);
 t[d>0?'next':'prev']();e.preventDefault();},{passive:false});
// Fullscreen toggle — present from the file to a room. iOS/iPadOS Safari has
// historically shipped NO Fullscreen API for arbitrary elements (only native
// video), so a click there would silently no-op forever, reading as "broken."
// Feature-detect up front and hide the button entirely when neither the
// standard nor -webkit- entry point exists, or when this document may not go
// fullscreen (a frame without the permission, as WebKit treats the --lenses
// hand-over's sandboxed frame), rather than leaving a dead affordance.
var full=lpEl('lp-full');
var fsEl=document.documentElement;
var canFullscreen=!!(fsEl.requestFullscreen||fsEl.webkitRequestFullscreen)&&document.fullscreenEnabled!==false&&document.webkitFullscreenEnabled!==false;
if(full&&!canFullscreen)full.style.display='none';
if(full&&canFullscreen){full.onclick=function(){var d=document,el=d.documentElement;
  if(d.fullscreenElement||d.webkitFullscreenElement){(d.exitFullscreen||d.webkitExitFullscreen||function(){}).call(d);}
  else{(el.requestFullscreen||el.webkitRequestFullscreen||function(){}).call(el);}};
 // The icon turns as the Studio's does: Maximize to go full screen, Minimize to come back (lucide's two shapes).
 var MAX_ICON=full.innerHTML,MIN_ICON=MAX_ICON.slice(0,MAX_ICON.indexOf('<path'))+'<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';
 // webkitfullscreenchange too: Safari before 16.4 and older in-app WebKit fire only that one.
 var onFull=function(){var on=!!(document.fullscreenElement||document.webkitFullscreenElement);full.setAttribute('aria-pressed',on);full.innerHTML=on?MIN_ICON:MAX_ICON;fit();};
 document.addEventListener('fullscreenchange',onFull);document.addEventListener('webkitfullscreenchange',onFull);}
// Speaker-notes sheet — present FROM the file. The note rides as a hidden
// aside.feybon-notes per slide (absent when the deck was exported --strip-notes);
// this slides it up over the stage in present mode, toggled by 'n' or the button.
// No note copy is created here — it reads the aside already in the DOM.
var notesBtn=lpEl('lp-notes-btn'),notesPanel=lpEl('lp-notes'),notesBody=lpEl('lp-notes-body');
var hasNotes=!!document.querySelector('aside.feybon-notes');
// No notes ⇒ no notes AFFORDANCE: button, panel and the 'n' key go together. Hiding only
// the button left 'n' still sliding the sheet up to read "No notes for this slide." — which
// under --strip-notes advertises what the flag just removed (#1833).
if(!hasNotes){if(notesBtn)notesBtn.style.display='none';if(notesPanel)notesPanel.style.display='none';}
function syncNotes(){if(!notesBody||!notesPanel||!notesPanel.classList.contains('lp-open'))return;
 var s=slides[t.index],a=s&&s.querySelector('aside.feybon-notes');
 notesBody.textContent=a?a.textContent:'';notesPanel.setAttribute('data-empty',a?'false':'true');}
function toggleNotes(){if(!hasNotes||!notesPanel)return;var open=notesPanel.classList.toggle('lp-open');
 if(notesBtn)notesBtn.setAttribute('aria-pressed',open);syncNotes();}
if(notesBtn)notesBtn.onclick=toggleNotes;
addEventListener('keydown',function(e){if(view!=='present'||!hasNotes)return;if(e.key==='n'||e.key==='N'){toggleNotes();e.preventDefault();}});
[].forEach.call((lpBar?lpBar.querySelectorAll(':scope > .lp-seg > [data-lp-btn]'):[]),function(b){b.onclick=function(){setView(b.getAttribute('data-lp-btn'));};});
// Dark/light toggle. Driven by a data-lp-scheme attribute the export's CSS keys on
// (themeDualMode resolves the theme's light-dark() pairs into a light base + an
// explicit dark override at export time), NOT by the CSS light-dark() function —
// which older in-app WebKit lacks, the whole reason the toggle used to do nothing
// there. The icon SWAPS (not a text glyph) so the button's box size never shifts —
// both icons share the same fixed width/height.
var MOON_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>';
var SUN_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
var mode=lpEl('lp-mode');
// Dark/light is driven by the data-lp-scheme ATTRIBUTE on <html>, which the export BAKES
// to the mode the deck was AUTHORED for (light / dark / system) and the CSS keys on with
// plain attribute selectors + literal values (themeDualMode; all pre-2016 WebKit). The
// DEFAULT is the sender's choice — never the receiver's OS, UNLESS the sender picked
// 'system', in which case the effective mode follows matchMedia. The toggle overrides for
// this viewer by flipping to a concrete light/dark. color-scheme is set alongside
// (cross-engine-safe setProperty) so native controls match. Icon swaps a fixed-size glyph.
var sysDark=function(){return !!(window.matchMedia&&matchMedia('(prefers-color-scheme:dark)').matches);};
var baked=root.getAttribute('data-lp-scheme');
// A 'system' export LIVE-FOLLOWS the receiver's OS until the viewer toggles; a pinned
// light/dark export never follows. Effective dark = pinned dark, OR (following AND OS-dark).
var following=baked==='system';
var isDark=baked==='dark'||(following&&sysDark());
// The deck-wide color mode, as a CLASS the toggle owns. A deck-wide dark mode is not a
// token swap: the engine stamps the class dark on every section, and section.dark is what
// pins the slide's scheme AND paints its canvas. So re-theming a pinned deck is not a
// matter of re-resolving 500 tokens; it is adding and removing one class. Take it off and
// the deck renders exactly as if it had never been authored dark - bookends back to the
// inverse panel, content slides light, the spectrum ribbon back - a design that already
// exists. Leaving it on while the chrome went light is what produced the dark-slide-on-a-
// white-page state that reads as a broken download.
//
// Only a DECK-WIDE mode is managed here (stamped by the export from the deck's own front
// matter). A one-off per-slide dark accent inside a light deck is a design choice, not a
// color mode, and keeps its class in both schemes - the token pins in the dark block hold
// it.
var deckMode=root.getAttribute('data-lp-deck-mode')||'';
// A slide that PINS THE OPPOSITE scheme is never restamped. The deck-wide class is a
// default, and a per-slide pin outranks it by design - stamping the dark class onto a slide
// the author marked light contradicts the very thing the pin is for.
//
// The damage is not theoretical and does not need the toggle: the token rules restore the
// light VALUES on such a slide (canvas goes white, correctly), but every CLASS-keyed engine
// rule still fires, and section.dark ... {color:var(--on-bg-inverse-secondary)} paints an eyebrow
// with a constant that has no light/dark pair - so nothing in the dual-mode block can undo
// it. Measured on examples/mermaid-diagram-surface.md slide 4, whose own headline is "A
// slide that pins light still renders light": white on white, 1.0:1, in the file's DEFAULT
// state. That is the same white-on-white this whole change exists to remove, reintroduced
// through a class instead of a token.
function pinsOpposite(el){
 if(deckMode==='dark')return el.classList.contains('light')||el.classList.contains('color-light')||el.classList.contains('cover-light');
 return el.classList.contains('dark');}
function applyDeckMode(){if(!deckMode)return;
 var want=(deckMode==='dark')===isDark;
 for(var i=0;i<slides.length;i++){
  if(pinsOpposite(slides[i]))continue;
  slides[i].classList[want?'add':'remove'](deckMode);}}
function applyScheme(){root.setAttribute('data-lp-scheme',isDark?'dark':'light');
 root.style.setProperty('color-scheme',isDark?'dark':'light');
 applyDeckMode();
 if(mode)mode.innerHTML=isDark?SUN_ICON:MOON_ICON;}
// ALWAYS stamp a CONCRETE data-lp-scheme (dark|light) at load — even for 'system' — so the
// dark tokens ride the reliable ATTRIBUTE selector, never the CSS media query. This is the
// crux of the on-device fix: the user's older in-app WebKit APPLIED matchMedia (JS saw dark)
// but did NOT apply @media(prefers-color-scheme:dark), so a media-gated system-dark would
// paint the LIGHT base while JS showed the sun icon — a contradiction no tap could fix. By
// driving the attribute from matchMedia here, content follows the same signal as the icon.
// The @media rule (themeDualMode) then serves only its true role: the NO-JS fallback.
applyScheme();
// While following, re-stamp on an OS change (guarded — old WebKit lacks addEventListener).
if(following&&window.matchMedia){try{matchMedia('(prefers-color-scheme:dark)').addEventListener('change',function(e){if(following){isDark=e.matches;applyScheme();}});}catch(e){}}
// A tap commits a concrete choice for this viewer and STOPS live-following.
// chose: the viewer flipped light/dark here or in an earlier view, so a --lenses file carries it to the next.
var chose=false;
if(mode)mode.onclick=function(){following=false;chose=true;isDark=!isDark;applyScheme();};
// THE VIEW PICKER (#4063): drawn only when a --lenses file (lib/export/lens-handover.js, which documents the protocol)
// posts its views from window.parent. Arrows move, Enter or Space picks, Escape closes back to the trigger.
// The Studio's reader-view pill (docs/src/components/studio/lens-picker.tsx): the current view's icon (FileText for
// the full deck, Glasses for an authored view), its name, and a down chevron. Lucide's shapes, drawn, not typed.
var FULL_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';
var LENS_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="15" r="4"/><circle cx="18" cy="15" r="4"/><path d="M14 15a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M2.5 13 5 7c.7-1.3 1.4-2 3-2"/><path d="M21.5 13 19 7c-.7-1.3-1.5-2-3-2"/></svg>';
var CHEVRON_ICON='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
var DOT_ICON='<span><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/></svg></span>';
var lensPick=null;
function lensMenu(views,ids,cur){
 var wrap=document.createElement('div'),btn=document.createElement('button'),menu=document.createElement('div'),head=document.createElement('div');
 wrap.id='lp-view';btn.id='lp-view-btn';btn.type='button';btn.className='lx-ctl';btn.setAttribute('data-variant','outline');btn.setAttribute('data-size','sm');btn.setAttribute('data-shape','round');
 btn.setAttribute('aria-haspopup','menu');btn.setAttribute('aria-expanded','false');btn.setAttribute('aria-controls','lp-view-menu');
 btn.title='View: '+views[cur];btn.setAttribute('aria-label','View: '+views[cur]);btn.innerHTML=ids[cur]==='full'?FULL_ICON:LENS_ICON;
 var txt=document.createElement('span');txt.className='lp-view-text';txt.textContent=views[cur];btn.appendChild(txt);btn.insertAdjacentHTML('beforeend',CHEVRON_ICON);
 var brand=lpBar.querySelector(':scope > .lp-brand'),deck=brand?brand.textContent:document.title;
 menu.id='lp-view-menu';menu.className='lx-ctl-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','View');menu.hidden=true;
 head.className='lx-ctl-label';head.setAttribute('data-inset','');head.setAttribute('aria-hidden','true');head.textContent=deck;menu.appendChild(head);
 var items=views.map(function(label,n){var it=document.createElement('div');it.className='lx-ctl-item';it.setAttribute('data-inset','');
  it.setAttribute('role','menuitemradio');it.setAttribute('aria-checked',n===cur?'true':'false');it.tabIndex=-1;
  if(n===cur){var ind=document.createElement('span');ind.className='lx-ctl-indicator';ind.innerHTML=DOT_ICON;it.appendChild(ind);}
  it.appendChild(document.createTextNode(label));menu.appendChild(it);return it;});
 function hi(n){items.forEach(function(it,k){if(k===n)it.setAttribute('data-highlighted','');else it.removeAttribute('data-highlighted');});if(items[n])items[n].focus();}
 function isOpen(){return !menu.hidden;}
 function open(){menu.hidden=false;btn.setAttribute('aria-expanded','true');hi(cur);}
 function close(back){if(!isOpen())return;menu.hidden=true;btn.setAttribute('aria-expanded','false');hi(-1);if(back)btn.focus();}
 function pick(n){close(true);if(n===cur)return;
  try{window.parent.postMessage({type:'feybon:lens-pick',index:n,scheme:chose?(isDark?'dark':'light'):null},'*');}catch(_e){}}
 btn.onclick=function(){if(isOpen())close(true);else open();};
 btn.addEventListener('keydown',function(e){if(e.key==='ArrowDown'||e.key==='ArrowUp'){open();e.preventDefault();e.stopPropagation();}});
 menu.addEventListener('keydown',function(e){var at=items.indexOf(document.activeElement),k=e.key,n=items.length;
  if(k==='ArrowDown')hi((at+1)%n);else if(k==='ArrowUp')hi((at-1+n)%n);else if(k==='Home')hi(0);else if(k==='End')hi(n-1);
  else if(k==='Enter'||k===' '){if(at>=0)pick(at);}else if(k==='Escape')close(true);else if(k==='Tab'){close(false);return;}
  // Any other key stays in the menu: it must not turn the deck's page.
  else{e.stopPropagation();return;}
  e.preventDefault();e.stopPropagation();});
 items.forEach(function(it,n){it.addEventListener('pointermove',function(){if(!it.hasAttribute('data-highlighted'))hi(n);});it.onclick=function(){pick(n);};});
 wrap.appendChild(btn);wrap.appendChild(menu);
 return {wrap:wrap,btn:btn,dismiss:function(t){if(isOpen()&&!wrap.contains(t))close(false);}};}
if(window.parent!==window&&lpBar){
document.addEventListener('pointerdown',function(e){if(lensPick)lensPick.dismiss(e.target);},true);
addEventListener('message',function(e){
 if(e.source!==window.parent)return;var d=e.data;
 if(!d||d.type!=='feybon:lens-views'||!Array.isArray(d.views))return;
 var n=d.views.length,cur=d.current;if(n<2||n>64||cur!==(cur|0)||cur<0||cur>=n)return;
 var ids=Array.isArray(d.ids)&&d.ids.length===n?d.ids:[];
 for(var k=0;k<n;k++)if(typeof d.views[k]!=='string'||(ids.length&&typeof ids[k]!=='string'))return;
 if(d.scheme==='dark'||d.scheme==='light'){var dk=d.scheme==='dark';chose=true;if(dk!==isDark||following){following=false;isDark=dk;applyScheme();}}
 if(lensPick)lensPick.wrap.remove();
 lensPick=lensMenu(d.views,ids,cur);
 lpBar.insertBefore(lensPick.wrap,lpEl('lp-notes-btn')||mode||null);
 if(d.focus)lensPick.btn.focus();});}
var tocEl=lpEl('lp-toc');var links=tocEl?[].slice.call(tocEl.querySelectorAll('a')):[];
if(links.length&&window.IntersectionObserver){
 var toc=lpEl('lp-toc');
 // Keep the ACTIVE toc link visible inside the independently-scrolling rail — called on spy
 // changes AND on resize, so a reflow (window / breakout figure) never strands the highlight
 // off-screen in a long deck's TOC. block:'nearest' scrolls the rail minimally, not the page.
 function keepActiveTocVisible(){if(!toc)return;var on=toc.querySelector('a.lp-on');if(!on)return;
  var r=on.getBoundingClientRect(),tr=toc.getBoundingClientRect();
  if(r.top<tr.top||r.bottom>tr.bottom)on.scrollIntoView({block:'nearest'});}
 var spy=new IntersectionObserver(function(es){es.forEach(function(e){
  if(e.isIntersecting)links.forEach(function(l){l.classList.toggle('lp-on',l.getAttribute('href')==='#'+e.target.id);});});
  keepActiveTocVisible();},
  {rootMargin:'-48px 0px -70% 0px'});var artEl=lpEl('lp-article');if(artEl)[].forEach.call(artEl.querySelectorAll('[id^=lp-sec-]'),function(h){spy.observe(h);});
 // RESIZE SITTER — a ResizeObserver on the article scroll box re-syncs the TOC as the window,
 // rail, or a breakout figure reflows the layout. (IntersectionObserver already re-fires the
 // active-section spy on reflow; this keeps the rail's highlight in view and is the hook for
 // any resize-driven re-fit.)
 var lpdoc=lpEl('lp-doc');
 if(lpdoc&&window.ResizeObserver){var ro=new ResizeObserver(function(){keepActiveTocVisible();});ro.observe(lpdoc);}
}
${beats ? `${narrationJs(guide?.js ? guide.delivery : null)}\n` : ''}${revealMount}setView('present');
}catch(e){if(root){root.className=root.className.replace(/(^|\\s)lp-js\\b/,'');}}
})();`;
	// A live scene: append the pre-bundled Anima host + backends (exposes window.__feybonAnima)
	// and hydrate. Non-eager, so its IntersectionObserver mounts a scene when its slide is shown
	// and pauses it when hidden — native here (the player is its OWN top-level document, not a
	// scaled iframe). In its own <script>, so the sha256 CSP hash below covers it; failure is
	// swallowed so a bad scene never strips .lp-js and kills the whole player.
	// THE GUIDE runs AHEAD of the player script, in the same hashed <script>, so window.__lpGuide
	// exists by the time the transport takes it; a narrated deck only (a silent one stays
	// byte-identical, the golden's rule). GUARDED: an engine that cannot even load the bundle (a
	// Safari before 16.4 has no regex lookbehind, which the sentence splitter compiles at load) must
	// lose the Guide, never the player, which runs after it in the same script (the red team).
	if (beats && guide?.js) js = `try{${guide.js}}catch(e){}\n${js}`;
	// THE CHART REVEAL runs AHEAD of the player script for the Guide's reason: window.__feybonReveal must
	// exist by the time the player mounts it. GUARDED, so an engine that cannot load the bundle loses the
	// detail cards, never the player.
	if (reveal) js = `try{${CHART_REVEAL_JS}}catch(e){}\n${js}`;
	if (animaJs) {
		js += `\n${animaJs}\ntry{window.__feybonAnima&&window.__feybonAnima.hydrateScenes(document);}catch(e){}`;
	}
	// A live CHART: a SEPARATE bundle from the scene player above, and separate on purpose —
	// charts emit only `reveal`/`slide`, so they paint on `backends/marks.ts` and must not ship
	// the scene backends they cannot reach (22 KB against ~81 KB). The deck's three front-matter
	// motion scalars are baked in as data because an exported file has no front matter left to
	// read; the bundled `parseDeckMotion` interprets them, so the live surfaces and a forwarded
	// file cannot disagree about what the deck asked for.
	if (chart?.js) {
		// `</script>` MUST NOT survive into an inline script body. These three values are
		// author-controlled front-matter scalars, so a deck writing
		// `motion-style: "</script><h1>…"` would otherwise (a) render attacker markup in the
		// exported document and (b) truncate the script text so its sha256 CSP hash no longer
		// matches — which blocks the WHOLE player and hands every recipient a dead deck. The
		// escape is the same one `inertJson` above and `lib/core/data-block.js` use;
		// this line is the reason to reach for it, not an optional tidy.
		const deck = JSON.stringify(chart.deck ?? { motion: null, style: null, speed: null }).replace(/</g, '\\u003c');
		js += `\n${chart.js}\ntry{window.__feybonAnimaCharts&&window.__feybonAnimaCharts.hydrate(document,${deck});}catch(e){}`;
	}
	// A COLLAGE deck: click or tap a photo to enlarge it. The opener is lib/core/collage-lightbox.mjs,
	// inlined VERBATIM (`.toString()`, the same contract as the transport kernel), and it ships ONLY
	// when the deck carries a collage, so a deck without one stays byte-identical. The enlarged photo
	// reuses the `data:` source the tile already embeds, which is all the player's CSP allows
	// (`img-src data:`), so no second copy of the image is carried. A native <dialog> supplies the
	// focus trap, the inert background and the top layer. GUARDED: a failure here loses the
	// lightbox, never the player. It runs after the player script, in the same hashed <script>.
	if (collage) {
		const { openCollageLightbox } = await import('../core/collage-lightbox.mjs');
		const { COLLAGE_TAP_SLOP } = await import('../core/collage-tap.mjs');
		const { createTapWobble, TAP_WOBBLE } = await import('../core/tap-wobble.mjs');
		const { createZoomGesture, zoomStep, digitAction, createWheelGate } = await import('../core/present-transport.mjs');
		js += `\nvar openCollageLightbox=${openCollageLightbox.toString()};\ntry{(function(){
// The input rules the lightbox is handed (swipe, key and zoom), inlined the way the transport kernel is.
// They sit in this scope, not the player's own, because that one closes before this block runs.
var keyAction=${keyAction.toString()};\nvar swipeAction=${swipeAction.toString()};\nvar createZoomGesture=${createZoomGesture.toString()};\nvar zoomStep=${zoomStep.toString()};\nvar digitAction=${digitAction.toString()};\nvar createWheelGate=${createWheelGate.toString()};\nvar createTapWobble=${createTapWobble.toString()};
function reach(){var ts=document.querySelectorAll('.collage-tile > img:not([tabindex])');
 for(var i=0;i<ts.length;i++){var l=ts[i].getAttribute('alt');ts[i].setAttribute('tabindex','0');ts[i].setAttribute('role','button');ts[i].setAttribute('aria-label',l?'Enlarge: '+l:'Enlarge photo');}}
reach();
function openTile(tile,viaKey){var img=tile.querySelector('img');if(!img)return false;
 var list=tile.closest?tile.closest('[data-collage]'):null;if(!list)list=tile.parentNode;
 var tiles=list.querySelectorAll('.collage-tile'),items=[],index=0;
 for(var i=0;i<tiles.length;i++){(function(t){var im=t.querySelector('img');if(!im)return;if(t===tile)index=items.length;
  items.push({src:im.getAttribute('src')||'',alt:im.getAttribute('alt')||'',from:t===tile?im.getBoundingClientRect():null,
   getFrom:function(){return t.isConnected?im.getBoundingClientRect():null;}});})(tiles[i]);}
 var h=openCollageLightbox(document,{items:items,index:index,useDialog:true,restoreFocus:!!viaKey,
  kernel:{keyAction:keyAction,swipeAction:swipeAction,digitAction:digitAction,createWheelGate:createWheelGate,createZoomGesture:createZoomGesture,zoomStep:zoomStep,tap:createTapWobble(${TAP_WOBBLE})}});return !!h;}
var down=null;
document.addEventListener('pointerdown',function(e){down={x:e.clientX,y:e.clientY};},true);
document.addEventListener('click',function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
 if(down&&Math.abs(e.clientX-down.x)+Math.abs(e.clientY-down.y)>${COLLAGE_TAP_SLOP})return;
 var tile=e.target&&e.target.closest?e.target.closest('.collage-tile'):null;if(tile&&openTile(tile))e.preventDefault();});
document.addEventListener('keydown',function(e){if(e.key!=='Enter'&&e.key!==' ')return;
 var el=e.target,tile=el&&el.closest?el.closest('.collage-tile'):null;if(!tile)return;
 try{if(!el.matches(':focus-visible'))return;}catch(_f){}
 if(openTile(tile,true)){e.preventDefault();e.stopPropagation();}},true);
})();}catch(e){}`;
	}
	// A deck with a code block that asks for COPY BUTTONS (`@code{copy}`): lib/core/code-copy.mjs,
	// inlined verbatim like the collage opener, and only for such a deck, so every other player stays
	// byte-identical. Never while a video is recorded from the player (RENDER): a video is an export,
	// and the buttons are for a person reading the page. GUARDED: a failure loses the buttons, never
	// the player.
	if (copy) {
		const { codeCopy } = await import('../core/code-copy.mjs');
		js += `\nvar codeCopy=${codeCopy.toString()};\ntry{if(!(window.__lpRender&&Array.isArray(window.__lpRender.log)))codeCopy(window).install();}catch(e){}`;
	}
	// Viewer consent for remote pictures (consentPictures), only for a deck that ships one.
	if (consent) js += consentJs(consent.origins);
	// Force the script to pure ASCII. The player script is pinned by a sha256 CSP, and
	// WebKit (iOS Safari + every iOS webview/viewer app) computes that hash over a
	// DIFFERENT byte encoding than Chromium/Node for NON-ASCII characters — so a glyph
	// like ☾/☀, or an em-dash inlined from the kernel's own comments via .toString(),
	// makes the shipped hash disagree with WebKit's → WebKit REFUSES the script → the
	// player is dead on iOS (only the no-JS floor shows). Escaping every non-ASCII code
	// point to a `\\uXXXX` sequence is runtime-identical (it only ever occurs in string
	// literals + comments here) and makes the hash agree on every engine. Verified: a deck
	// exported this way runs Present mode in a real iOS WebKit viewer.
	let ascii = '';
	for (let i = 0; i < js.length; i++) {
		const code = js.charCodeAt(i); // UTF-16 code unit (0–0xFFFF) → a valid 4-hex \uXXXX
		ascii += code > 0x7f ? `\\u${code.toString(16).toUpperCase().padStart(4, '0')}` : js[i];
	}
	return ascii;
}

/**
 * VIEWER CONSENT for remote pictures (decisions/2026-10-16-player-as-library-audit.md §4.3,
 * §11.4). Off unless the author declares origins at export time: the player then ships each web
 * picture from a declared origin INERT — the drawn placeholder `blockWebImages` already writes,
 * with the address kept in `data-feybon-web-src` — names those origins in a banner, and loads
 * them only when the reader presses "Load pictures". The script FETCHES each one (the policy grants
 * `connect-src` for exactly the declared origins the deck uses, and `img-src blob:`) and hands it
 * over as a blob URL; no origin ever enters `img-src`, so nothing in the deck itself can fetch
 * from one (player-seal.mjs `playerCsp` says why). The picture's host must allow a cross-origin
 * read; when it does not, the banner says so and lists the links. Without JavaScript nothing
 * loads, and the banner lists each picture as a plain link. Consent is asked every time the file
 * opens: a file opened from disk has no reliable storage to remember it in.
 *
 * Pictures only: `<img>` and SVG `<image>`. A web `![bg]` panel loses its address to the placeholder
 * pass (it becomes a hatch), and video, audio and embeds are not offered.
 */

/** Keep only well-formed web origins (`https://host[:port]`), normalized and deduplicated. */
export function normalizeConsentOrigins(list) {
	const out = new Set();
	for (const raw of Array.isArray(list) ? list : []) {
		try {
			const u = new URL(String(raw).trim());
			if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin !== 'null') out.add(u.origin);
		} catch {
			/* not a URL: ignored, and the CLI says so before it gets here */
		}
	}
	return [...out].sort();
}

const decodeAttr = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * The web pictures in the shipped markup that a declared origin covers: placeholder `<img>` and SVG
 * `<image>` tags carrying `data-feybon-web-src`. Returns null when there are none, so a deck that declares an
 * origin it never uses ships exactly what it shipped before.
 */
export function consentPictures(html, origins) {
	if (!origins.length) return null;
	const urls = new Set();
	const used = new Set();
	let count = 0;
	for (const [tag] of String(html).matchAll(/<(?:img|image)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
		const m = tag.match(/\sdata-feybon-web-src="([^"]*)"/i);
		if (!m) continue;
		const url = decodeAttr(m[1]);
		let origin;
		try {
			origin = new URL(url).origin;
		} catch {
			continue;
		}
		if (!origins.includes(origin)) continue;
		count++;
		urls.add(url);
		used.add(origin);
	}
	return count ? { origins: [...used].sort(), urls: [...urls], count } : null;
}

/**
 * The banner, preceded by the checkbox that closes it with no script (the player's no-JS controls
 * work the same way). Its links stand in for the buttons when no script runs, and when the script
 * could not load a picture.
 */
function consentBanner(consent) {
	const sites = consent.origins.map((o) => `<b>${escapeText(new URL(o).host)}</b>`).join(', ');
	const n = consent.urls.length;
	const links = consent.urls
		.map((u) => {
			const { host, pathname } = new URL(u);
			return `<li><a href="${escapeAttr(u)}" target="_blank" rel="noopener noreferrer">${escapeText(host + pathname)}</a></li>`;
		})
		.join('');
	const one = n === 1;
	return `<input class="lp-nj" type="checkbox" id="lp-consent-x" aria-label="Close the notice about pictures from other sites" autocomplete="off">
<aside id="lp-consent" aria-label="Pictures from other sites">
 <p>This deck shows ${n} picture${one ? '' : 's'} from ${sites}. ${one ? 'It is' : 'They are'} not loaded: loading ${one ? 'it' : 'them'} sends ${consent.origins.length === 1 ? 'that site' : 'those sites'} your IP address and the time you opened this file.</p>
 <p class="lp-consent-failed" hidden>Some pictures could not be loaded: their site does not allow it. Open them here:</p>
 <ul class="lp-consent-links">${links}</ul>
 <div class="lp-consent-actions"><button id="lp-consent-allow" type="button">Load pictures</button><button id="lp-consent-later" type="button">Not now</button></div>
 <label class="lp-consent-close" for="lp-consent-x">Close</label>
</aside>
`;
}

/** The banner's own sheet, shipped only with the banner. Static: it interpolates nothing. */
/**
 * THE CHART DETAIL CARD'S SKIN in the player: Cenno's tokens mapped onto the deck theme's own (`--bg`,
 * `--text-body`, `--border`, `--text-heading`, `--text-muted`, `--accent`, `--font-body`), which the theme
 * declares on `:root`, so the card follows the deck's palette and its light or dark mode with no color of
 * its own (HARD RULE #3). Sizes are screen px: the card is drawn outside the scaled slide and stays
 * readable at any slide scale. A chart with details is one Tab stop and shows a focus ring only for the
 * keyboard, sized by the fit scale so it is 2px on screen at any slide size. Shipped only with the reveal (see `revealMount` in playerJs).
 */
export const REVEAL_CSS =
	'.feybon-chart-card{--cenno-bg:var(--bg);--cenno-fg:var(--text-body);--cenno-border:var(--border);--cenno-radius:10px;' +
	'--cenno-pad:12px 14px;--cenno-gap:6px;--cenno-max-width:min(22rem,calc(100vw - 16px));' +
	'--cenno-shadow:0 10px 30px rgb(0 0 0/.22),0 2px 6px rgb(0 0 0/.12);font:400 15px/1.45 var(--font-body,system-ui,sans-serif)}' +
	'.feybon-chart-card [data-cenno-part=title],.feybon-chart-card [data-cenno-part=value]{color:var(--text-heading,var(--text-body))}' +
	'.feybon-chart-card [data-cenno-part=value]{opacity:1;font-weight:600}' +
	'.feybon-chart-card [data-cenno-part=footer]{color:var(--text-muted);opacity:1;font-size:12px;letter-spacing:.04em;text-transform:uppercase}' +
	'.feybon-chart-card-dot{display:block;width:10px;height:10px;border-radius:50%}' +
	'.feybon-chart-card--lean{--cenno-pad:8px 12px}' +
	'[data-chart-reveal]{outline:none}' +
	// The ring is drawn INSIDE the scaled slide, so it is sized by the player's own fit scale to stay at
	// least 2px on screen (unscaled, it fell to about half a pixel on a phone). And it is drawn INSIDE the
	// chart's own box: the chart frame clips at exactly the chart's edge (`.chart-body{overflow:clip}`),
	// so a ring offset outward was never painted at all.
	'[data-chart-reveal]:focus-visible{--lp-ring:max(2px,calc(2px / var(--lp-fit-present,1)));' +
	'outline:var(--lp-ring) solid var(--accent,currentColor);outline-offset:calc(-1 * var(--lp-ring));border-radius:4px}';

const CONSENT_CSS = '#lp-consent{position:fixed;left:16px;bottom:16px;z-index:70;max-width:min(30rem,calc(100vw - 32px));box-sizing:border-box;'
	+ 'padding:12px 14px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg,#fff);color:var(--text-body,#222);'
	+ "box-shadow:0 6px 24px rgba(0,0,0,.18);font:14px/1.45 'Outfit',system-ui,sans-serif}"
	+ '#lp-consent[hidden],#lp-consent-x:checked+#lp-consent{display:none}#lp-consent p{margin:0}#lp-consent p+p{padding-top:6px}'
	+ '#lp-consent ul{margin:0;padding:8px 0 0 18px;max-height:30vh;overflow:auto}'
	+ '#lp-consent li{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
	+ '#lp-consent a{color:var(--accent,#2563eb)}'
	+ '#lp-consent .lp-consent-actions{display:none;gap:8px;padding-top:10px}'
	+ '.lp-js #lp-consent .lp-consent-actions{display:flex}.lp-js #lp-consent .lp-consent-links,.lp-js #lp-consent .lp-consent-close{display:none}'
	+ '.lp-js #lp-consent.lp-consent-some-failed .lp-consent-links{display:block}'
	+ '#lp-consent button,#lp-consent .lp-consent-close{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid var(--border,#ccc);background:var(--bg-alt,#f5f5f5);color:inherit;cursor:pointer}'
	+ '#lp-consent .lp-consent-close{display:inline-block;padding-top:4px;padding-bottom:4px}'
	+ '@media (max-width:700px){#lp-consent{bottom:76px}}'
	+ '@media print{#lp-consent{display:none}}';

/**
 * The consent runtime. On "Load pictures" it fetches each declared-origin address once (no cookies,
 * no referrer), checks the answer is a picture, and swaps it into every copy as a blob URL; a picture its host will
 * not hand over stays the placeholder, and the banner turns to its links. Space and Enter on the
 * banner's buttons stop at the banner: the Present keymap turns the slide on Space, and the
 * window-level handler would otherwise take the key from the focused button. ASCII only.
 */
function consentJs(origins) {
	return `\ntry{(function(){var box=document.getElementById('lp-consent');if(!box)return;
if(window.__lpRender){box.hidden=true;return;}
var allowed=${JSON.stringify(origins)};
var pick=function(){return [].slice.call(document.querySelectorAll('img[data-feybon-web-src],image[data-feybon-web-src]')).filter(function(el){try{return allowed.indexOf(new URL(el.getAttribute('data-feybon-web-src')).origin)>=0;}catch(e){return false;}});};
var allow=document.getElementById('lp-consent-allow'),failed=box.querySelector('.lp-consent-failed');
allow.addEventListener('click',function(){allow.disabled=true;var els=pick(),left=els.length,bad=0;
var total=left;var done=function(){if(--left>0)return;if(bad){if(bad===total)failed.textContent='The pictures could not be loaded: their site does not allow it. Open them here:';failed.hidden=false;box.classList.add('lp-consent-some-failed');allow.hidden=true;}else box.hidden=true;};
if(!left){box.hidden=true;return;}
var got={};
els.forEach(function(el){var u=el.getAttribute('data-feybon-web-src');
(got[u]||(got[u]=fetch(u,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.blob();}).then(function(b){if(!/^image\\//.test(b.type))throw 0;return URL.createObjectURL(b);}))).then(function(url){if(el.tagName.toLowerCase()==='img')el.setAttribute('src',url);else el.setAttribute('href',url);el.removeAttribute('data-feybon-web-src');done();}).catch(function(){bad++;done();});});});
document.getElementById('lp-consent-later').addEventListener('click',function(){box.hidden=true;});
box.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'||e.key==='Spacebar')e.stopPropagation();});
})();}catch(e){}`;
}

/**
 * Build the Read·Article body + TOC from the sanitized slide DOM via the shared
 * layout-aware prose projection (lib/transformers/prose-projection.mjs, P4).
 * Returns the article HTML and the TOC as rendered anchors. `doc` is a host DOM
 * Document (jsdom in Node, the real document in the browser).
 */
/**
 * The deck's slides: TOP-LEVEL `section[data-feybon-slide]` only. A deck's markup can nest its
 * own (the attribute survives sanitizing), and every list the assembler builds (the frames, the
 * timing track's per-slide segments, the article and its contents) must count the same slides,
 * or the narration of one slide plays over another (#1501).
 * @param {Document} doc
 * @returns {Element[]}
 */
export function topLevelSlides(doc) {
	return [...doc.querySelectorAll('section[data-feybon-slide]')].filter((s) => !s.parentElement?.closest('section[data-feybon-slide]'));
}

export async function buildArticle(doc) {
	const { projectDeckToProse } = await import('../transformers/prose-projection.mjs');
	const sections = topLevelSlides(doc);
	const { articleHtml, toc } = projectDeckToProse(sections);
	const tocHtml = toc
		.map((t) => `<a href="#${t.id}"${t.level === 2 ? ' class="lp-lvl2"' : ''}>${escapeText(t.text)}</a>`)
		.join('\n');
	return { article: articleHtml, toc: tocHtml };
}

/**
 * Drop every `@font-face` that cannot load in the player: one whose every source is a `url()`
 * that is not a `data:` URI, with no `local()` beside it. The player's policy is `font-src data:`,
 * so such a face can only fail, and a failed face is not harmless. Chromium picks the closest
 * declared weight before it knows the face will fail, so a dead exact-weight face beats a working
 * merged range and the text falls back to the system font
 * (decisions/2026-10-16-player-as-library-audit.md §8, §11.2). It also blocked the identical-file
 * font merge in every Studio export, which refuses any family another sheet declares.
 *
 * Text-level, inside one `<style>` element's markup: `@font-face` bodies hold no nested braces.
 * A face with any `data:` or `local()` source is kept whole.
 *
 * @param {string} css
 * @returns {string}
 */
export function stripUnloadableFontFaces(css) {
	const text = String(css);
	let out = '';
	let from = 0;
	const at = /@font-face\s*\{/gi;
	for (let m = at.exec(text); m; m = at.exec(text)) {
		// The body ends at the first `}` outside a string or a comment: a family may be quoted
		// with a `}` in it, and a regex to the first `}` would cut the rule there and leave the
		// rest of the sheet inside an unclosed string.
		let i = m.index + m[0].length;
		let quote = '';
		for (; i < text.length; i++) {
			const ch = text[i];
			if (quote) {
				if (ch === '\\') i++;
				else if (ch === quote) quote = '';
			} else if (ch === '"' || ch === "'") quote = ch;
			else if (ch === '/' && text[i + 1] === '*') {
				const end = text.indexOf('*/', i + 2);
				i = end < 0 ? text.length : end + 1;
			} else if (ch === '}') break;
		}
		if (i >= text.length) break; // unterminated: leave the rest as written
		const body = text.slice(m.index + m[0].length, i);
		const urls = [...body.matchAll(/url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)\s]*))\s*\)/gi)].map((u) => (u[1] ?? u[2] ?? u[3] ?? '').trim());
		const dead = urls.length > 0 && !/\blocal\s*\(/i.test(body) && urls.every((u) => !/^data:/i.test(u));
		if (dead) {
			out += text.slice(from, m.index);
			from = i + 1;
		}
		at.lastIndex = i + 1;
	}
	return out + text.slice(from);
}

/**
 * Assemble the self-contained player HTML from pre-rendered inputs plus injected
 * environment capabilities (the sanitize-slide-html DI seam). Pure: no direct fs,
 * crypto, jsdom, or subset-font — every environment-specific step is a `caps`
 * function, so the Node CLI and the browser Studio drive the SAME assembly.
 *
 * @param {object} data
 * @param {string} data.docHtml       the emulator's cleanDocHtml (self-contained render)
 * @param {string} data.source        verbatim FFM source (for the envelope)
 * @param {string} [data.title]
 * @param {string} [data.author]      the deck's `author:`; defaults to the page's author meta
 * @param {object} [data.theme]       { name, palette, mode }
 * @param {object} [data.config]      deck frontmatter
 * @param {string|{text?: string, emoji?: string}} [data.fonts] the fonts setting (lib/core/font-policy.js); default `used exact-emoji`
 * @param {string|{mode?: string, quality?: number|string}} [data.images] the picture setting (lib/core/image-policy.js); default: the config's `images:`
 * @param {boolean}[data.notes]
 * @param {number} [data.now] @param {string} [data.build] @param {string} [data.playerVersion] (default `PLAYER_VERSION`)
 * @param {string} [data.host] 'cli' | 'studio' — provenance, ignored by host parity
 * @param {object} caps
 * @param {(html: string) => any} caps.parseHtml           parse to a DOM Document (jsdom | DOMParser)
 * @param {(html: string) => string} caps.sanitize         the #616 slide-HTML guard (DOMPurify)
 * @param {(str: string) => Promise<string>} caps.sha256   base64 sha256 (crypto | crypto.subtle)
 * @param {(html: string) => { html: string, count: number, missing: string[] }} [caps.inlineAssets]
 *   bake pictures into the document TEXT, before it is parsed (the browser host: already inline, so a no-op)
 * @param {(doc: any) => { count: number, missing: string[] }} [caps.inlineDocAssets]
 *   bake pictures into the PARSED document, in place (the Node host: it reads local files off disk, and works on the tree
 *   the assembler parses anyway, so a position a browser ignores is never read). Takes the place of `inlineAssets`.
 * @param {() => (string|null)} [caps.pluginSheetCss]      raw stylesheet of the plugin whose output the deck holds (the math
 *                                                         plugin's katex.min.css), or null if unavailable
 * @param {(html: string) => Promise<{ html: string, applied: boolean, saved: number }>} [caps.subsetFonts]
 * @param {(bytes: Uint8Array, mime: string, plan: object) => Promise<Uint8Array|null>} [caps.encodeImage]
 *   the host's JPEG encoder for the shared image policy (lib/core/image-recode.mjs); left out, pictures ship as they are
 * @returns {Promise<{ html: string, report: { images: number, missing: string[], strippedScripts: string[], math: boolean } }>}
 */
export async function assemblePlayer(data, caps) {
	const { docHtml, source } = data;
	if (typeof docHtml !== 'string' || typeof source !== 'string') {
		throw new TypeError('assemblePlayer: docHtml and source strings are required.');
	}
	const report = { images: 0, missing: [], strippedScripts: [], math: false };

	// 1. DETECT (do not regex-strip) runtime-inflated `file://` <script> srcs
	//    (state-chart / function-plot) for the honesty report — their headless bake is
	//    a later slice. The scripts are REMOVED wholesale by the parse pass below
	//    (`script:not([type=feybon+json])`), which is the real guard; a regex is never
	//    the sanitizer here (it can't reliably neutralize HTML — CodeQL is right).
	for (const m of docHtml.matchAll(/<script\b[^>]*\bsrc=["'](file:\/\/[^"']*)["']/gi)) {
		report.strippedScripts.push(m[1]);
	}
	let html = docHtml;

	// 2. inline file:// images (only <img src>; scripts are not inlined — see above).
	if (caps.inlineAssets && !caps.inlineDocAssets) {
		const inlined = caps.inlineAssets(html);
		report.images = inlined.count;
		report.missing = inlined.missing;
		html = inlined.html;
	}

	// 3. KaTeX: inline the stylesheet only if the deck actually renders math; else
	//    drop the file:// link (offline-safe). A document whose KaTeX sheet is ALREADY inline
	//    (the CLI's, since 2026-09-29: rules in `#feybon-katex`, faces as `data:` URIs in the
	//    font block) has no link to replace and keeps what it carries.
	report.math = /class="katex/.test(html);
	// Read·Article overflow guard, injected ONLY with the KaTeX stylesheet (so a math-less
	// deck stays katex-free): a long display equation scrolls horizontally inside its figure
	// instead of forcing the page to overflow.
	const mathArticleCss =
		'#lp-article .lp-figure .katex-display{overflow-x:auto;overflow-y:hidden;max-width:100%;margin-inline:auto}';
	let katexLinked = false;
	html = html.replace(/<link[^>]*katex[^>]*>\s*/i, () => {
		katexLinked = true;
		if (!report.math) return '';
		const raw = caps.pluginSheetCss ? caps.pluginSheetCss() : null;
		if (raw == null) {
			report.missing.push('katex.min.css');
			return '';
		}
		return `<style>${sanitizeStyleText(`${minifyCss(raw)}${mathArticleCss}`)}</style>`;
	});
	if (report.math && !katexLinked && /<style id="feybon-katex">/.test(html)) {
		html = html.replace(/<\/head>/i, () => `<style>${mathArticleCss}</style></head>`);
	}

	// 4. Parse the doc, sanitize the slide DOM, build the article shell.
	const doc = caps.parseHtml(html);
	// Refuse a document this connector cannot read rather than export an empty shell. The Feybon
	// player reads `section[data-feybon-slide]`; a foreign document (a reveal.js export, say)
	// carries none, and the file it produced had zero slides, no error and no warning
	// (decisions/2026-10-16-player-as-library-audit.md §10, §11.3). The engine renders at least
	// one slide for every deck, an empty one included, so no Feybon deck can reach this.
	if (!doc.querySelector('section[data-feybon-slide]')) {
		throw new Error('assemblePlayer: the document has no Feybon slides (section[data-feybon-slide]); refusing to export a player with none');
	}
	// Drop every inline <script> from the rendered doc (authoring watcher etc.) — the
	// ONLY script the player ships is our single hashed transport block.
	for (const s of [...doc.querySelectorAll('script:not([type="application/feybon+json"])')]) s.remove();
	// Bake local pictures into the tree (the Node host), once the scripts are gone and before anything is sanitized or
	// serialized, so every later read of `doc` carries the baked bytes.
	if (caps.inlineDocAssets) {
		const baked = caps.inlineDocAssets(doc);
		report.images += baked.count;
		report.missing.push(...baked.missing); // after the KaTeX step: keep what it reported
	}
	// Every picture baked in loses its metadata (a phone's location among it) before anything reads the document,
	// whatever the image policy (lib/export/player-images.mjs `cleanDocImages`). Pixels untouched; an uncleanable
	// picture is replaced by the drawn stand-in and named, never shipped as it is.
	{
		const { cleanDocImages } = await import('./player-images.mjs');
		const c = cleanDocImages(doc);
		report.imagesCleaned = c.cleaned;
		report.missing.push(...c.refused);
	}
	// The shared image policy (lib/core/image-policy.js): shrink and re-encode the big pictures just baked in,
	// unless the deck says `images: original`. The host supplies only the JPEG encoder.
	if (caps.encodeImage) {
		const policy = resolveImagePolicy(data.images ?? data.config?.images);
		if (policy.mode === 'optimized') {
			const { recodeDocImages } = await import('./player-images.mjs');
			const r = await recodeDocImages(doc, policy, caps.encodeImage);
			report.imagesRecoded = r.recoded;
			report.imageBytesSaved = r.saved;
		}
	}
	// Sanitize the slide DOM (the #616 guard; the file is a live surface). Sanitize
	// each section's OUTER html — so the section element's own attributes (class/style/
	// on*) are cleaned too, not just its children — and replace the node in place.
	for (const sec of [...doc.querySelectorAll('section[data-feybon-slide]')]) {
		sec.outerHTML = caps.sanitize(sec.outerHTML);
	}
	// ATTRIBUTE ORDER, CANONICAL. HTML gives it no meaning, but it is bytes, and the hosts wrote it
	// differently: the CLI stamps an image slide's `data-img-bucket` into the markup string before
	// its page loads, and the Studio's runtime sets it on the live element, so the same slide
	// serialized two ways (decisions/2026-10-16-player-as-library-audit.md §11.9). Every element
	// in a slide takes its attributes in name order, so the order is the same whatever wrote them.
	for (const sec of doc.querySelectorAll('section[data-feybon-slide]')) {
		for (const el of [sec, ...sec.querySelectorAll('*')]) sortAttributes(el);
	}
	// INLINE `light-dark()` next, BEFORE any slide is serialized — the frames below and
	// Read·Article both take their markup from this DOM, so a hoist that ran after them would
	// rewrite nothing that ships. It collapses each attribute to its light arm and hands back
	// the dark arms as scoped rules, which join the dark block below — so a gradient stop a
	// chart writes inline ends up under the player's attribute-keyed toggle instead of the
	// engine's idea of `color-scheme`.
	const inlineSchemeCss = hoistInlineLightDark(doc);
	// Each slide is wrapped in a plain `.lp-frame` div — author markup, not sanitized
	// content, so it's added AFTER the sanitize pass above. The frame lets present/read
	// scale the fixed canvas with `transform` (immune to the WebKit cqi+zoom
	// bug; see playerCss) while still packing the read-slides column tight: the wrapper
	// carries the SCALED footprint so flex `gap` spaces real boxes, not the section's
	// untransformed layout size.
	// TOP-LEVEL slides only (`topLevelSlides`): a document-wide query promoted a nested copy to a
	// frame of its own while leaving it nested too, so the player counted a slide that is not one.
	const slidesHtml = topLevelSlides(doc)
		.map((s) => `<div class="lp-frame">${s.outerHTML}</div>`)
		.join('\n');
	// Body-level SVG. The engine's texture defs (`.fey-a11y-defs`) are REBUILT from the shared
	// kernel rather than passed through the slide-HTML guard: that guard drops a `<style>`, and the
	// scheme-aware sets (onyx, concrete, the a11y palettes' dual set) carry their dark arm in one,
	// so in the player they stayed light under the dark toggle and white labels sat on light chips.
	// Rebuilding ships no input markup at all: the set names are read from the element and kept
	// only if the kernel knows them, and the rebuilt `<style>` still goes through
	// sanitizeStyleText (HARD RULE #22). Any other body-level SVG keeps the guard.
	const a11yDefs = [...doc.querySelectorAll('body > svg')].map((s) => {
		if (!s.classList.contains('fey-a11y-defs')) return caps.sanitize(s.outerHTML);
		const sets = (s.getAttribute('data-fey-tex-sets') || '').split(/\s+/).filter((p) => TEXTURE_SET_PREFIXES.includes(p));
		return texturePatternDefs(sets, sanitizeStyleText);
	}).join('\n');
	const { article, toc } = await buildArticle(doc);
	// The deck's `typography:` set (lib/core/resolve-typography.js) is a class on every slide; the
	// article lifts content out of the slides, so it carries the first slide's set class itself, and
	// the player's CSS re-points the faces for it (`articleTypographyCss`, below).
	const firstSlide = doc.querySelector('section');
	const typeClass = firstSlide ? [...firstSlide.classList].find((c) => /^typography-[a-z]+$/.test(c)) : null;
	const articleTypeClass = typeClass ? ` class="${typeClass}"` : '';
	// Viewer consent: the declared-origin web pictures this file actually carries (null = none).
	const consent = consentPictures(`${slidesHtml}\n${article}`, normalizeConsentOrigins(data.consentOrigins));
	// Reuse the rendered doc's inline <style> (base64 fonts + feybon.css + theme), but STRIP
	// every `@font-face` that cannot load in the player (stripUnloadableFontFaces): the base64
	// `#feybon-embedded-fonts` block already declares every face, and the policy allows only
	// `font-src data:`. The CLI's sheet names them `url(fonts/…)`, the Studio's
	// `url(/playground/v/…/fonts/…)`; one rule covers both hosts (HARD RULE #1). The base64 faces
	// use `url(data:…)` and are untouched.
	// Accumulate the dark-mode overrides lifted out of every deck-CSS block (the
	// light-dark() → light-default + explicit-dark split; themeDualMode). Emitted as
	// one trailing <style> so the deck themes correctly on browsers without the
	// light-dark() CSS function (older in-app WebKit) — and so the prune, which skips
	// this block by id, never drops it.
	let darkOverrides = inlineSchemeCss;
	const styles = [...doc.querySelectorAll('head style, head link[rel="stylesheet"]')]
		.map((s) => {
			let out = s.outerHTML;
			// The embedded faces are FALLBACK, not swap, in the player. Every engine face is
			// `font-display: swap`, so a player opened cold laid its titles out in the fallback
			// face, painted, then re-laid them out when the real face decoded: the title text
			// visibly shifted a beat after the file opened (seen on an iPhone). Here every face
			// is a data URI already in the file, so it decodes well inside `fallback`'s ~100ms
			// block period and the first layout is the real one; it holds for the no-JS view
			// too, where no script can gate the reveal. Not `block`: its ~3s invisible period
			// is what a reader would get if a browser ever failed to decode a face, which is
			// worse than the shift it fixes. A swap exists for a slow NETWORK, which a
			// self-contained file never has.
			if (s.id === 'feybon-embedded-fonts') out = out.replace(/font-display:\s*swap/g, 'font-display:fallback');
			// Minify every <style> EXCEPT the base64 font block — the engine inlines the
			// UNMINIFIED feybon.css (~955 KB, 1600+ comments), the file's single biggest
			// chunk. Minifying it (lossless) is the largest size lever (~518 KB), bigger
			// than font subsetting. (The base64 font block is left alone — nothing to gain
			// and its data-URIs must not be touched.)
			if (s.tagName === 'STYLE' && s.id !== 'feybon-embedded-fonts') {
				out = out.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/i, (_m, open, css, close) => {
					// Resolve light-dark() to a light base + collect the dark overrides, so
					// no shipped color depends on the light-dark() CSS function (fatal on
					// WebKit < 17.5). The base minifies + prunes exactly as before.
					// The finish rules the deck does not use go first, or their dark arms would
					// fill the dark block (dropUnusedMarksRules).
					// The faces that cannot load go first (stripUnloadableFontFaces), on the CSS and not
					// the element's markup: deleting text can join two halves into a `</style`, and only
					// the sanitizeStyleText below, on this same string, can see that (HARD RULE #22).
					const rendered = (sel) => !!doc.querySelector(sel);
					const used = dropUnusedMarksRules(stripUnloadableFontFaces(css), rendered);
					const { base, darkBlock } = themeDualMode(used, { matches: rendered });
					if (darkBlock) darkOverrides += darkBlock;
					return `${open}${sanitizeStyleText(minifyCss(base))}${close}`;
				});
			}
			return out;
		})
		.join('\n');
	// IDENTIFIED, like the embedded-font block. This carries the whole token body once per
	// scheme scope, so it is not necessarily smaller than the PRUNED deck stylesheet beside
	// it — anything reasoning about "which block is the deck CSS" has to select by id rather
	// than by size (the integration prune gate did the latter, and this block overtook it).
	const darkStyle = darkOverrides ? `<style id="feybon-dual-mode">${sanitizeStyleText(minifyCss(darkOverrides))}</style>` : '';
	const lang = doc.documentElement.getAttribute('lang') || 'en';
	const title = data.title || doc.querySelector('title')?.textContent || 'Feybon deck';
	// The deck's `author:` (the rendered page's author meta, or the host's own), carried as the player's author meta.
	// Only the head's meta: a `<meta>` written inside a slide is the deck's content, not its author.
	const author = Array.from(String(data.author || doc.querySelector('head > meta[name="author"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim()).slice(0, 120).join('');
	// The color mode the deck was AUTHORED for — 'light' | 'dark' | 'system' | 'inherited'
	// — baked onto <html> as the default so the player opens the way the sender chose
	// (document fidelity), correct even before the script runs and with no script at all.
	// 'dark' / 'light' pin the mode; 'system' defers to the receiver's OS (the CSS @media
	// rule). 'inherited' means "adopt the host" — but a standalone player HAS no host, so it
	// bakes as 'system' (follow the OS): the two are identical here, differing only when the
	// deck is embedded (the docs preview). The in-player toggle overrides for one viewer.
	// Source: Studio's export choice or the CLI's color-scheme (data.theme.mode); unknown → light.
	const rawScheme = data.theme?.mode || data.mode;
	const exportedScheme = rawScheme === 'dark' ? 'dark' : rawScheme === 'system' || rawScheme === 'inherited' ? 'system' : 'light';

	// The deck's own DECK-WIDE color mode, as the class the engine stamps on every section
	// (`lib/core/resolve-color-mode.js`: `dark` → `dark`, `light` → `color-light`). The player
	// hands this to the toggle, which adds and removes it so a pinned deck actually re-themes
	// instead of leaving a dark slide marooned on a light page.
	//
	// ONLY the two PINNING modes are managed. `system` and `inherited` defer by design — they
	// resolve from `:root`, which the toggle already drives — and `print` is a paper band, not
	// a scheme, so re-theming it would be a category error. A deck that declares nothing gets
	// no attribute and no class management, which is also the right answer for a one-off
	// `<!-- _class: dark -->` accent slide: it keeps its class in both schemes.
	const deckToken = colorModeRegister.colorModeClassFromSource(data.source || '');
	const deckModeClass = deckToken === 'dark' || deckToken === 'color-light' ? deckToken : '';

	// 5–6. player chrome + single hashed script + CSP. Inject the Anima bundle ONLY when the
	// deck actually carries a live scene, so a scene-less export stays byte-identical (the
	// html-player golden holds) and never ships the ~58 KB backends it doesn't need.
	// Require the attribute on a <section> (what the host actually mounts), so a deck that
	// merely DOCUMENTS Anima — a code block printing the literal `data-scene-spec=` — doesn't
	// trip the gate and ship dead backends. A real scene always serializes as
	// `<section … data-scene-spec="<base64>">` (scene.transform.js), so it never false-negatives.
	const hasScene = /<section\b[^>]*\sdata-scene-spec=/.test(docHtml);

	// A live CHART. Same posture as `hasScene`, different marker: a chart's scene is built at
	// VIEW time from its rendered marks (`chartToScene`), so there is no baked spec to look
	// for — the marks themselves are the signal. Requiring the attribute on a real element TAG
	// (`<polygon data-anima-role=`) is what keeps a deck that merely DOCUMENTS the attribute in
	// a fenced code block from shipping a player it does not use: markdown escapes `<` to
	// `&lt;` inside a fence, so the raw `<` never appears there.
	//
	// Motion in a FORWARDED FILE is the author's call, and it is a different question from
	// motion on the live surfaces: it costs bytes and it changes what a recipient sees. The
	// deck's `motion:` register decides it, with `player-motion: off` as the opt-out — so
	// `motion: on` animates everywhere by default, and an author sending a board deck can ship
	// the still without giving up motion while they present.
	const chartMotion = deckMotionScalars(data.source || '');
	// Two ways to suppress, and the CLI wins: `--no-player-motion` is an explicit act at
	// export time, so it overrides whatever the deck's front matter says. `undefined` (the
	// default) inherits the author's own registers.
	const playerMotionOff = data.playerMotion === false || playerMotionSuppressed(data.source || '');
	const hasChartMarks = /<(?:polygon|rect|path|circle|ellipse|line|polyline|g|text)\b[^>]*\sdata-anima-role=/.test(docHtml);
	// `deckAnimatesCharts` is SHARED with the Studio panel and mirrors the runtime cascade,
	// because three readers of this question drifted three ways: `motion: On` animated live
	// and exported a still, a legacy `chart-anima` slide did the same, and a `motion-build`
	// slide (a STYLE parameter, not a switch) shipped 22 KB of player that never moved.
	// Play is the sole switch; style tokens do not opt in.
	const hasChart = hasChartMarks && deckAnimatesCharts(data.source || '', docHtml) && !playerMotionOff;

	// The deck's own rhythm, resolved HERE and baked into the FTT as each slide's arrival hold.
	// The player cannot resolve it for itself: the parse pass above strips every `<script>` that
	// is not the manifest envelope, so the `application/feybon-front-matter` block does not
	// survive into the file — and a shared artifact has no workspace preset to consult anyway.
	// `pace:` off the verbatim source is therefore both the only reachable answer and the right
	// one: it is the author's directorial choice, and honoring it is what makes a deck that
	// presents itself play the way they made it rather than the way the recipient's browser does.
	const paceName = frontMatterPace(source);
	const beats = { slide: paceBeatMs('slide', paceName), section: paceBeatMs('section', paceName), leave: paceBeatMs('leave', paceName) };
	// Which slides open a section, read off the rendered deck at export time. The player used to
	// read this from its live DOM on every advance; the FTT carries the answer as `hold` now, so
	// every reader of the file gets the same hold, not only this player.
	const slideEls = topLevelSlides(doc);
	const isDivider = (i) => opensSection(slideEls[i]?.getAttribute('class') || '');
	// Baked narration (#1393, FTT step 2). Emitted only when the author opted in to captions,
	// audio, or both — a deck that opted into neither stays byte-identical to before this
	// existed: no blocks, no `media-src`, no caption band, and a player script that never grows
	// the transport. (It is NOT gated on the device holding prepared audio: a captions-only
	// export ships an FTT with no clips, and an audio export synthesizes what the device lacks.)
	const narration = await narrationPayload(data.narration, {
		slideCount: slideEls.length,
		isSection: isDivider,
		beats,
		deckPace: paceName,
		id: typeof title === 'string' && title ? title : 'deck',
		sha256: caps.sha256,
	});
	const hasNarration = !!narration.ftt;
	// CAPTIONS ship when the author asked for them; the band, its stylesheet and the inlined
	// cursor all key on this one flag. AUDIO ships iff a slide actually carries a clip — the rule
	// the CSP's `media-src` grant is keyed on. A captions-only export is a read-along on the
	// player's own wall clock: it has a transport and a band, and it must not be handed
	// permission to load media it does not contain.
	const hasCaptions = hasNarration && narration.hasCaptions;
	const hasAudio = narration.hasAudio;

	// The deck's REAL canvas: taken from the host, DERIVED from the document if the host did not
	// say, and only then defaulted.
	//
	// Threading alone was the first shape, and it left the original defect armed for anyone
	// outside this repo. `lib/*` is a published export, so a third-party embedder — or Feybon
	// Studio Desktop, the Tauri wrapper (in this repo, not built yet) — deep-imports assemblePlayer,
	// passes no geometry, and silently ships the unreadable artifact #1577 is about, with no error
	// and nothing in the manifest recording what happened. A silent wrong default is the worst
	// available failure for bytes nobody can patch after sending.
	//
	// So the document gets a vote. `--_sec-1cqi` is the engine's own per-canvas unit (width/100),
	// emitted by lib/engine/css.js from the same geometry that sized the document, underscore-
	// prefixed and engine-private — no author writes it, and it survives the CSS prune into the
	// shipped file. Deriving from it cannot disagree with the layout it describes, which is
	// exactly the property a regex over a host-written sizing rule would not have had.
	//
	// Throwing was rejected: the CLI deliberately treats player assembly as non-fatal, and a
	// fixture with no geometry anywhere is a legitimate caller. The default remains the last
	// resort, which is what keeps a default-size deck byte-identical.
	const canvas = resolveCanvas(data);
	// THE GUIDE is an EXPORT OPTION, on by default in every narrated export (the owner, 2026-09-28:
	// "guide and subtitles should be options the author chooses", on by default). The caller turns it
	// off with `guide: false` (the Studio's switch, the CLI's `--no-guide`). The deck's `delivery:`
	// only picks the style, and a deck that names none plays restrained, as Present does. The preset
	// is read off the verbatim source for `pace:`'s reason above and baked in as data: how many
	// moments a slide gestures, how deep the rest recedes, and whether the hand draws ink.
	// THE BINDING, per slide: the chart narrator's refs (`narrateChartScript`), character spans over
	// that slide's narration text, so a bound sentence plays its scene without reading its words
	// (engineering/decisions/2026-09-27-delivery-styles-and-component-scenes.md).
	const guide = hasNarration && data.guide !== false ? { js: GUIDE_PLAYER_JS, delivery: guideDeliveryOf(source, (data.narration?.slides ?? []).map((sl) => sl?.refs ?? null)) } : null;
	// A live COLLAGE: the grid's own `data-collage` marker on a real <ul> tag. Same posture as
	// `hasScene`: a deck that only DOCUMENTS the attribute in a code fence has it escaped to `&lt;`
	// and does not trip the gate.
	const hasCollage = /<ul\b[^>]*\sdata-collage=/.test(docHtml);
	// A code block that asks for copy buttons: the code plugin's own marker on a real <pre> tag.
	const hasCopy = /<pre\b[^>]*\sdata-copy[\s>=]/.test(docHtml);
	// A chart DETAIL: the chart kernel's own inert payload, which it writes in exactly one spelling
	// (lib/plugins/chart-family/shared/mark-detail.js), so a substring test finds it with nothing to
	// backtrack on, as lib/runtime/chart-redraw.js does. Same posture as `hasScene`: a deck that only
	// DOCUMENTS the tag in prose or a code fence has its `<` escaped to `&lt;` and does not trip it.
	const hasChartDetail = docHtml.includes('<template class="chart-detail"');
	const js = await playerJs(hasScene ? ANIMA_PLAYER_JS : '', hasNarration ? beats : null, hasCaptions, canvas, hasChart ? { js: ANIMA_CHART_JS, deck: chartMotion } : null, guide, hasCollage, hasCopy, consent, hasChartDetail);
	// The policy is written by sealPlayer (player-seal.mjs) from this hash, at CSP_SLOT below.
	const jsHash = await caps.sha256(js);

	// 7. envelope (verbatim source; whole-envelope base64 → no breakout).
	//    `readAlong` records WHAT NARRATED the deck — a section version, whether the audio is
	//    carried or must be re-synthesized, the voice, and where the timing track rides — so a
	//    future player can migrate an old artifact instead of guessing at it. Shaped by
	//    `buildReadAlong` rather than written as a literal here, because the caller supplies a
	//    Studio-internal voice object and a document format must not carry the Studio's own
	//    ladder names (#1462 item 1). Neither the AUDIO nor the TIMING rides in here — see
	//    `narrationPayload` for why.
	const envelope = buildEnvelope(
		{ source, title, theme: data.theme, config: data.config, notes: data.notes, glossary: data.glossary, readAlong: buildReadAlong(data.readAlong?.voice, { hasAudio, ftt: narration.ftt }) },
		{ now: data.now, build: data.build, playerVersion: data.playerVersion ?? PLAYER_VERSION, host: data.host },
	);

	// The `<style>` blocks below: `styles` and `darkStyle` are guarded where they were
	// built (see the sanitizeStyleText import); `playerCss` is this file's own chrome,
	// interpolating nothing but the canvas numbers, so it carries no #22 channel.
	const out = `<!DOCTYPE html>
<html lang="${escapeAttr(lang)}" data-lp-scheme="${exportedScheme}"${deckModeClass ? ` data-lp-deck-mode="${deckModeClass}"` : ""}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${CSP_SLOT}
<title>${escapeText(title)}</title>
${author ? `<meta name="author" content="${escapeAttr(author)}">\n` : ''}${styles}
<style>${minifyCss(playerCss(hasNarration, hasCaptions, canvas, !!guide))}</style>
${consent ? `<style id="lp-consent-css">${CONSENT_CSS}</style>\n` : ''}${hasChartDetail ? `<style id="lp-reveal-css">${REVEAL_CSS}</style>\n` : ''}${darkStyle}
</head><body>
<input class="lp-nj" type="radio" name="lp-nj-view" id="lp-nj-present" aria-label="Present" checked autocomplete="off">
<input class="lp-nj" type="radio" name="lp-nj-view" id="lp-nj-slides" aria-label="Read · Slides" autocomplete="off">${deckModeClass ? '' : '\n<input class="lp-nj" type="checkbox" id="lp-nj-flip" aria-label="Switch dark / light theme" autocomplete="off">'}
<header id="lp-bar" class="lx-ctl-bar">
 <span class="lp-brand">${escapeText(title)}</span>
 <div class="lp-seg lx-ctl-group">
  <button data-lp-btn="present" class="lx-ctl" data-variant="ghost" data-size="sm" aria-pressed="true" aria-label="Present">${ICON_PRESENT}<span class="lp-tab-text">Present</span></button>
  <button data-lp-btn="read-slides" class="lx-ctl" data-variant="ghost" data-size="sm" aria-pressed="false" aria-label="Read · Slides">${ICON_READ_SLIDES}<span class="lp-tab-text">Read · Slides</span></button>
  <button data-lp-btn="read-article" class="lx-ctl" data-variant="ghost" data-size="sm" aria-pressed="false" aria-label="Read · Article"><svg aria-hidden="true" focusable="false" class="lp-tab-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg><span class="lp-tab-text">Read · Article</span></button>
  <label class="lp-nj-l lx-ctl" data-variant="ghost" data-size="sm" for="lp-nj-present" title="Present">${ICON_PRESENT}<span class="lp-tab-text">Present</span></label>
  <label class="lp-nj-l lx-ctl" data-variant="ghost" data-size="sm" for="lp-nj-slides" title="Read · Slides">${ICON_READ_SLIDES}<span class="lp-tab-text">Read · Slides</span></label>
 </div>
 <span id="lp-count" aria-hidden="true"></span>
 <span id="lp-count-sr" class="lp-sr" aria-live="polite"></span>
 <button id="lp-notes-btn" class="lx-ctl" data-variant="outline" data-size="icon-sm" title="Speaker notes (n)" aria-pressed="false" aria-label="Speaker notes"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z"/><path d="M15 3v5a1 1 0 0 0 1 1h5"/></svg></button>${hasNarration ? '\n <button id="lp-play" class="lx-ctl" data-variant="outline" data-size="icon-sm" type="button" title="Play narration" aria-pressed="false" aria-label="Play narration"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg></button>' + (guide ? '\n <button id="lp-guide" class="lx-ctl" data-variant="outline" data-size="icon-sm" type="button" title="Guide: point at what is being narrated" aria-pressed="true" aria-label="Guide on: turn off to stop pointing at the narrated text"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.97 15.76a3 3 0 0 1 1.8-1.8l5.71-2.08a1 1 0 0 0-.1-1.8l-17-7a1 1 0 0 0-1.3 1.3l7 17a1 1 0 0 0 1.86-.04z"/></svg></button>' : '') : ''}
 <button id="lp-mode" class="lx-ctl" data-variant="outline" data-size="icon-sm" title="Toggle dark / light" aria-label="Toggle dark / light theme"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg></button>${deckModeClass ? '' : '\n <label class="lp-nj-l lp-nj-mode lx-ctl" data-variant="outline" data-size="icon-sm" for="lp-nj-flip" title="Toggle dark / light"><span class="lp-nj-moon">' + ICON_MOON + '</span><span class="lp-nj-sun">' + ICON_SUN + '</span></label>'}
 <button id="lp-full" class="lx-ctl" data-variant="outline" data-size="icon-sm" title="Toggle fullscreen" aria-pressed="false" aria-label="Toggle fullscreen"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>
 <div id="lp-progress" aria-hidden="true"><span id="lp-progress-fill"></span></div>
 <span id="lp-progress-tip" aria-hidden="true" hidden></span>
</header>
${consent ? consentBanner(consent) : ''}<main id="lp-app" data-lp-view="present">
 <div id="lp-stage">
${a11yDefs}
${slidesHtml}
 </div>
${hasCaptions ? ' <div id="lp-caption" aria-hidden="true"></div>\n' : ''} <div id="lp-nav">
  <button id="lp-prev" class="lx-ctl" data-variant="outline" data-shape="round" type="button" aria-label="Previous slide" title="Previous slide (←)"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
  <button id="lp-next" class="lx-ctl" data-variant="outline" data-shape="round" type="button" aria-label="Next slide" title="Next slide (→)"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
 </div>
 <div id="lp-read-nav">
  <button id="lp-top" class="lx-ctl" data-variant="outline" data-shape="round" data-elevation="float" type="button" aria-label="Jump to first slide" title="First slide"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14"/><path d="M12 21V7"/><path d="m6 13 6-6 6 6"/></svg></button>
  <button id="lp-bottom" class="lx-ctl" data-variant="outline" data-shape="round" data-elevation="float" type="button" aria-label="Jump to last slide" title="Last slide"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21h14"/><path d="M12 3v14"/><path d="m6 11 6 6 6-6"/></svg></button>
 </div>
 <div id="lp-notes" data-empty="true"><div id="lp-notes-body"></div></div>
 <!-- SHIPPED hidden, and the attribute is load-bearing rather than cosmetic.
      A reader-mode extractor reaches this document by one of two paths, and they
      disagree about JavaScript. Firefox for iOS readerizes the LIVE DOM (it calls
      readerize() inside the webview), so the attribute setView maintains is what it
      sees. Firefox on the desktop reaches about:reader?url= by RE-FETCHING the URL and
      parsing the server HTML with no scripts run at all — measured: a paragraph added
      by page JS never appears, and a hidden attribute set by page JS is ignored. On that
      path nothing setView does is visible, so without this attribute in the SHIPPED
      markup the re-fetching reader extracts the slide stack AND the article and the deck
      is summarized twice over.
      Marking #lp-doc rather than #lp-stage is forced: the NO-JS FLOOR needs the slides to
      stay visible when no script runs, so the stack can never ship hidden. The cost is
      that a re-fetching reader always gets the slides rather than the richer article —
      one copy of a partial deck beats two copies of a whole one, and a live-DOM reader
      still gets whichever view is open. Visually this is a no-op in both worlds: the
      default view is present, where the CSS already sets #lp-doc to display:none. -->
 <div id="lp-doc" hidden>
  <nav id="lp-toc" aria-label="Slides">
${toc}
  </nav>
  <article id="lp-article"${articleTypeClass}>
${article}
  </article>
 </div>
</main>
<script>${js}</script>
${narration.blocks ? `${narration.blocks}\n` : ''}${envelope}
</body></html>`;

	// The tail: the policy, the glyph subset, and each repeated picture stored once. One function,
	// shared with nothing Feybon-specific (player-seal.mjs).
	const sealed = await sealPlayer({ html: out, scriptHashes: [jsHash], media: { audio: hasAudio, consentOrigins: consent?.origins }, fonts: resolveFontPolicy(data.fonts ?? data.config?.['font-embedding']) }, { subsetFonts: caps.subsetFonts });
	return { html: sealed.html, report: { ...report, ...sealed.report } };
}
