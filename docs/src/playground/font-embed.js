// Self-hosted font embedding for the Drawing Board's image exports (PDF / PPTX).
//
// WHY THIS EXISTS — the lazy-load race.
// Marp's bespoke slide template lazy-loads each web font face only when the
// ACTIVE slide needs it (see engineering/decisions/2026-06-11-sketch-finish.md).
// The image exporters (drawing-board-export.js) rasterize EVERY slide — including
// off-screen ones they force-visualize mid-loop — through html-to-image. They
// awaited `document.fonts.ready` once, up front, before those off-screen slides
// requested their faces. So a face first needed by an off-screen slide (the
// Shantell Sans body face of a `finish: sketch` deck was the reported case, but
// any face can lose the race) had not finished loading from Google Fonts when its
// slide rasterized — and the slide fell back to a system font. Headings kept
// Caveat only because a bookend slide happened to be active when export ran.
//
// THE FIX — vendor the faces and embed them deterministically.
// Every engine text face (the families base.tokens.css declares) is vendored as a latin-subset .woff2 under ./fonts and bundled
// by Vite. At export time we:
//   1. build ONE `@font-face` stylesheet with each face inlined as a data URI
//      (`fontEmbedCSS`), and hand it to every html-to-image call so each cloned
//      slide is self-contained — no network, no race, all fonts embedded; and
//   2. inject the same faces into the live preview document and await them, so the
//      source nodes lay out with the real metrics before they are cloned.
//
// The engine's Google-Fonts @import is left untouched — npm consumers and the live
// preview keep loading from Google; this module only governs what the EXPORT bakes
// in. Refresh the vendored files by re-running the latin-subset fetch documented
// in this PR if the engine's font set changes.

import fontPolicyCore from '../../../lib/core/font-policy.js';
import emojiCore from '../../../lib/fonts/emoji-faces.js';
// Vite bundles each .woff2 and resolves the import to its served URL.
import faceRuleCore from '../../../lib/fonts/face-rule.js';
import glyphScanCore from '../../../lib/fonts/glyph-scan-text.js';
import iconFacesCore from '../../../lib/fonts/icon-faces.js';
import iconFallbackCore from '../../../lib/fonts/icon-fallback.js';
import symbolCore from '../../../lib/fonts/symbol-faces.js';
import textFacesCore from '../../../lib/fonts/text-faces.js';
import barlowcondensed400 from './fonts/barlow-condensed-400.woff2';
import barlowcondensed400i from './fonts/barlow-condensed-400-italic.woff2';
import barlowcondensed600 from './fonts/barlow-condensed-600.woff2';
import barlowcondensed700 from './fonts/barlow-condensed-700.woff2';
import barlowcondensed700i from './fonts/barlow-condensed-700-italic.woff2';
import caveat400 from './fonts/caveat-400.woff2';
import caveat700 from './fonts/caveat-700.woff2';
import fraunces400 from './fonts/fraunces-400.woff2';
import fraunces400i from './fonts/fraunces-400-italic.woff2';
import fraunces700 from './fonts/fraunces-700.woff2';
import fraunces700i from './fonts/fraunces-700-italic.woff2';
import inter300 from './fonts/inter-300.woff2';
import inter400 from './fonts/inter-400.woff2';
import inter500 from './fonts/inter-500.woff2';
import inter600 from './fonts/inter-600.woff2';
import inter700 from './fonts/inter-700.woff2';
import jetbrains400 from './fonts/jetbrains-mono-400.woff2';
import jetbrains500 from './fonts/jetbrains-mono-500.woff2';
import jetbrains600 from './fonts/jetbrains-mono-600.woff2';
import newsreader400 from './fonts/newsreader-400.woff2';
import newsreader400i from './fonts/newsreader-400-italic.woff2';
import newsreader700 from './fonts/newsreader-700.woff2';
import newsreader700i from './fonts/newsreader-700-italic.woff2';
import outfit300 from './fonts/outfit-300.woff2';
import outfit400 from './fonts/outfit-400.woff2';
import outfit500 from './fonts/outfit-500.woff2';
import outfit600 from './fonts/outfit-600.woff2';
import outfit700 from './fonts/outfit-700.woff2';
import playfair400 from './fonts/playfair-display-400.woff2';
import playfair400i from './fonts/playfair-display-400-italic.woff2';
import playfair700 from './fonts/playfair-display-700.woff2';
import playfair700i from './fonts/playfair-display-700-italic.woff2';
import shantell400 from './fonts/shantell-sans-400.woff2';
import shantell500 from './fonts/shantell-sans-500.woff2';
import shantell700 from './fonts/shantell-sans-700.woff2';

// One entry per engine face: the CSS family name, weight, style, and bundled URL.
// Mirrors base.tokens.css's @import exactly (Noto Color Emoji excluded).
export const FACES = [
	{ family: 'Playfair Display', weight: 400, style: 'normal', url: playfair400 },
	{ family: 'Playfair Display', weight: 400, style: 'italic', url: playfair400i },
	{ family: 'Playfair Display', weight: 700, style: 'normal', url: playfair700 },
	{ family: 'Playfair Display', weight: 700, style: 'italic', url: playfair700i },
	{ family: 'Outfit', weight: 300, style: 'normal', url: outfit300 },
	{ family: 'Outfit', weight: 400, style: 'normal', url: outfit400 },
	{ family: 'Outfit', weight: 500, style: 'normal', url: outfit500 },
	{ family: 'Outfit', weight: 600, style: 'normal', url: outfit600 },
	{ family: 'Outfit', weight: 700, style: 'normal', url: outfit700 },
	{ family: 'Newsreader', weight: 400, style: 'normal', url: newsreader400 },
	{ family: 'Newsreader', weight: 700, style: 'normal', url: newsreader700 },
	{ family: 'Newsreader', weight: 400, style: 'italic', url: newsreader400i },
	{ family: 'Newsreader', weight: 700, style: 'italic', url: newsreader700i },
	{ family: 'Fraunces', weight: 400, style: 'normal', url: fraunces400 },
	{ family: 'Fraunces', weight: 700, style: 'normal', url: fraunces700 },
	{ family: 'Fraunces', weight: 400, style: 'italic', url: fraunces400i },
	{ family: 'Fraunces', weight: 700, style: 'italic', url: fraunces700i },
	{ family: 'Barlow Condensed', weight: 400, style: 'normal', url: barlowcondensed400 },
	{ family: 'Barlow Condensed', weight: 600, style: 'normal', url: barlowcondensed600 },
	{ family: 'Barlow Condensed', weight: 700, style: 'normal', url: barlowcondensed700 },
	{ family: 'Barlow Condensed', weight: 400, style: 'italic', url: barlowcondensed400i },
	{ family: 'Barlow Condensed', weight: 700, style: 'italic', url: barlowcondensed700i },
	{ family: 'Inter', weight: 300, style: 'normal', url: inter300 },
	{ family: 'Inter', weight: 400, style: 'normal', url: inter400 },
	{ family: 'Inter', weight: 500, style: 'normal', url: inter500 },
	{ family: 'Inter', weight: 600, style: 'normal', url: inter600 },
	{ family: 'Inter', weight: 700, style: 'normal', url: inter700 },
	{ family: 'JetBrains Mono', weight: 400, style: 'normal', url: jetbrains400 },
	{ family: 'JetBrains Mono', weight: 500, style: 'normal', url: jetbrains500 },
	{ family: 'JetBrains Mono', weight: 600, style: 'normal', url: jetbrains600 },
	{ family: 'Caveat', weight: 400, style: 'normal', url: caveat400 },
	{ family: 'Caveat', weight: 700, style: 'normal', url: caveat700 },
	{ family: 'Shantell Sans', weight: 400, style: 'normal', url: shantell400 },
	{ family: 'Shantell Sans', weight: 500, style: 'normal', url: shantell500 },
	{ family: 'Shantell Sans', weight: 700, style: 'normal', url: shantell700 },
];

const STYLE_ID = 'lattice-embedded-fonts';

function bytesToBase64(bytes) {
	let bin = '';
	const chunk = 0x8000; // avoid arg-count limits on String.fromCharCode
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
	}
	return btoa(bin);
}

// The manifest row behind a vendored face, for its `size-adjust` (a `typography:` set face).
const MANIFEST_FACE = new Map(textFacesCore.TEXT_FACES.map((f) => [`${f.family} ${f.weight} ${f.style}`, f]));
function faceRule(face, src) {
	return (
		'@font-face{' +
		`font-family:'${face.family}';` +
		`font-style:${face.style};` +
		`font-weight:${face.weight};` +
		'font-display:swap;' +
		textFacesCore.faceMetricsDecl(MANIFEST_FACE.get(`${face.family} ${face.weight} ${face.style}`)) +
		`src:url(${src}) format('woff2')` +
		'}'
	);
}

// A @font-face block that references each vendored woff2 by its bundled URL
// (NOT inlined as a data URI) — for registering the faces in a live preview
// iframe. The browser fetches + caches each woff2 once across renders, so this
// is far lighter than the data-URI sheet a per-render srcdoc would otherwise
// carry. The preview needs this because the engine's Google-Fonts @import is
// inert inside the srcdoc <style> (it lands after other rules, where CSS ignores
// @import), so without it sketch's Caveat/Shantell never load in the preview.
export function previewFontFaceCss() {
	return FACES.map((f) => faceRule(f, f.url)).join('\n');
}

// Build the data-URI @font-face stylesheet once and memoize it. Fetches are
// same-origin (Vite-served bundled assets), so this is fast and offline-safe.
let cssPromise = null;
// THE CLI'S FONT BLOCK, BYTE FOR BYTE. Walked in the manifest's order (lib/fonts/text-faces.js) and
// written by the CLI's own rule (lib/fonts/face-rule.js): this used to be FACES order with this
// file's `faceRule`, joined by newlines, so the same faces made a different block from the CLI's and
// the same deck exported two players (decisions/2026-10-16-player-as-library-audit.md §11.9).
const FACE_URL = new Map(FACES.map((f) => [`${f.family} ${f.weight} ${f.style}`, f.url]));
const EMBED_FACES = textFacesCore.TEXT_FACES.filter((f) => FACE_URL.has(`${f.family} ${f.weight} ${f.style}`));

async function faceBase64(url, { strict = false } = {}) {
	const res = await fetch(url);
	// STRICT for the slide map's posters (`buildFamilyFontCss`): an error page is not a font, and a poster drawn without
	// its face is kept for good, so a failed face must fail the poster. The export path keeps its old behavior, where an
	// HTTP error is encoded as a face that does not load and the export completes in a fallback face; changing that is
	// an export-behavior call (followups.d/3212-p3-export-font-http-error.md).
	if (strict && !res.ok) throw new Error(`font ${url}: HTTP ${res.status}`);
	const bytes = new Uint8Array(await res.arrayBuffer());
	return bytesToBase64(bytes);
}

function buildTextFontCss() {
	if (!cssPromise) {
		cssPromise = Promise.all(EMBED_FACES.map((f) => faceBase64(FACE_URL.get(`${f.family} ${f.weight} ${f.style}`))))
			.then((b64s) => EMBED_FACES.map((f, i) => faceRuleCore.faceRuleCss(f, 'swap', b64s[i])).join(''))
			.catch((err) => {
				cssPromise = null; // let a later export retry
				throw err;
			});
	}
	return cssPromise;
}

// ONE SLIDE'S FACES, for a caller that draws a few faces many times: the slide map's posters
// (studio/pool-capture.ts). The text rules are the CLI block's, written by the same writer, but only for the faces the
// slide draws, `{ family (lowercased), weight, style }`, each matched to the vendored face the browser would pick (same
// style where there is one, the nearest weight), and each face is fetched and encoded once a page. ONLY THE FACES DRAWN,
// not every weight of a drawn family: the picture's fonts are parsed on the main thread when it is drawn, and embedding
// every weight made a capture ~150 ms longer at 4x CPU, long enough to make a keystroke wait (typing probe,
// 2026-11-15-studio-map-load-cost.md). The whole block encodes every vendored
// face in one go, which on a first capture was a single main-thread task of over a second at 4x CPU
// (`npm run perf:load`, MAP=1 CPU=4); a slide uses two or three of them. `text` is what the slide draws (its text,
// pseudo-element content and icon glyphs, as the export's `deckTextOf` reads it): the Lattice Icons faces come with it
// when it draws an icon, and the Noto Color Emoji slices its emoji need, by the export's own rules (`drawsIcons`,
// `slicesFor`). Rejects when a face cannot be had, so the caller can refuse to keep a picture drawn without it.
//
// ITS OWN CACHE, STRICT, FORGETTING FAILURES. Every face here, text, icon and emoji, is fetched strictly (an HTTP error
// is a failure, not a face) into `faceRules`, and a failed fetch is dropped so the next capture asks again. It shares
// nothing with the export's caches (`cssPromise`, `iconCssPromise`, `emojiRules`), so a poster can neither change what
// an export embeds nor poison an export's cache with a failure (followups.d/3212-p3-export-font-http-error.md).
const faceRules = new Map();
function strictRule(key, url, write) {
	if (!faceRules.has(key)) {
		const rule = faceBase64(url, { strict: true }).then(write);
		rule.catch(() => faceRules.delete(key)); // a later capture retries
		faceRules.set(key, rule);
	}
	return faceRules.get(key);
}
/**
 * The weight CSS font matching draws for `want` out of `have` (CSS Fonts 4 §5.2, font-weight). Not "the nearest": from
 * 400 to 500 the browser tries weights up to 500 first, then lighter ones, then heavier; below 400 it tries lighter then
 * heavier; above 500, heavier then lighter. So 500 out of {400, 600} is 400, and 520 out of {400, 700} is 700.
 * Exported for font-embed.family.test.ts.
 */
export function cssWeightFor(want, have) {
	const up = have.filter((w) => w >= want).sort((a, b) => a - b);
	const down = have.filter((w) => w < want).sort((a, b) => b - a);
	if (want >= 400 && want <= 500) return up.find((w) => w <= 500) ?? down[0] ?? up[0];
	return want < 400 ? (have.includes(want) ? want : (down[0] ?? up[0])) : (up[0] ?? down[0]);
}

/** The vendored face the browser would draw `face` with: its family, the same style if one is vendored, then the weight
 *  CSS matching picks (`cssWeightFor`). */
function vendoredFaceFor({ family, weight, style }) {
	const same = EMBED_FACES.filter((f) => f.family.toLowerCase() === family);
	const styled = same.filter((f) => f.style === style);
	const pool = styled.length ? styled : same;
	if (!pool.length) return null;
	const w = cssWeightFor(weight, pool.map((f) => f.weight));
	return pool.find((f) => f.weight === w) ?? null;
}

export async function buildFamilyFontCss(faces, text = '') {
	const picked = new Set();
	for (const face of faces) {
		const f = vendoredFaceFor(face);
		if (f) picked.add(f);
	}
	const textRules = [...picked].map((f) => {
		const key = `${f.family} ${f.weight} ${f.style}`;
		return strictRule(key, FACE_URL.get(key), (b64) => faceRuleCore.faceRuleCss(f, 'swap', b64));
	});
	const iconRules = drawsIcons(text) ? ICON_FACES.map((f) => strictRule(`icon ${f.family} ${f.weight} ${f.style}`, f.url, (b64) => faceRuleCore.faceRuleCss(f, 'block', b64))) : [];
	const need = new Set(emojiCore.slicesFor(text));
	const emoji = emojiCore.EMOJI_SLICES.filter((sl) => need.has(sl.file)).map((sl) => strictRule(`emoji ${sl.file}`, EMOJI_URL[`../../../assets/fonts/${sl.file}.woff2`], (b64) => emojiRuleCss(sl.range, b64)));
	const wantSymbols = new Set(symbolCore.symbolSlicesFor(text));
	const symbols = symbolCore.SYMBOL_SLICES.filter((sl) => wantSymbols.has(sl.file)).map((sl) => strictRule(`symbol ${sl.file}`, SYMBOL_URL[`../../../assets/fonts/${sl.file}.woff2`], (b64) => symbolRuleCss(sl, b64)));
	// One await over all of them: a text face and an extra that both fail reject once, with nothing left unhandled.
	return (await Promise.all([...textRules, ...symbols, ...iconRules, ...emoji])).join('');
}

/** A theme's own copy of a vendored face: `…/palettes/fonts/<file>.woff2` (theme-fetch.ts points the sheet's `url(fonts/…)` there). */
const THEME_FONT_PATH = /\/palettes\/fonts\/[\w.-]+\.woff2$/i;
let vendoredUrls = null;

/**
 * Is `url` a font file this module vendors (a text, icon or emoji face), or a theme's copy of one, rather than a file an
 * author brought? For the chat's one-slide look (deck-export.js `rasterizeSlidePreview`): the slide camera may leave
 * such a face out when the look's own sheet carries its family (lib/core/slide-camera.mjs `withoutHostFamilies`), and
 * must keep an author's file even under a vendored family's name. Resolved against `base`, the capture frame's address.
 * @param {string} url
 * @param {string} [base]
 */
export function isVendoredFontUrl(url, base = globalThis.location?.href) {
	try {
		const abs = new URL(url, base);
		if (!vendoredUrls) vendoredUrls = new Set([...FACES, ...ICON_FACES].map((f) => new URL(f.url, base).href).concat([...Object.values(EMOJI_URL), ...Object.values(SYMBOL_URL)].map((u) => new URL(u, base).href)));
		if (vendoredUrls.has(abs.href)) return true;
		return abs.origin === new URL(base).origin && THEME_FONT_PATH.test(abs.pathname);
	} catch {
		return false;
	}
}

// Noto Color Emoji ships as 11 unicode-range slices (lib/fonts/emoji-faces.js), the same files the CLI
// reads from assets/fonts/. Vite bundles them as URLs; an export inlines only the slices its text needs.
const EMOJI_URL = import.meta.glob('../../../assets/fonts/noto-color-emoji-*.woff2', { eager: true, query: '?url', import: 'default' });
const emojiRules = new Map();

function emojiRuleCss(range, b64) {
	return (
		`@font-face{font-family:'${emojiCore.EMOJI_FAMILY}';font-style:normal;font-weight:400;font-display:swap;` +
		`src:url(data:font/woff2;base64,${b64}) ${emojiCore.EMOJI_SRC_FORMAT};unicode-range:${range};}`
	);
}

async function emojiSliceRule({ file, range }) {
	if (!emojiRules.has(file)) {
		const url = EMOJI_URL[`../../../assets/fonts/${file}.woff2`];
		emojiRules.set(
			file,
			faceBase64(url).then((b64) => emojiRuleCss(range, b64)),
		);
	}
	return emojiRules.get(file);
}

// Lattice Symbols and Lattice Symbols Mono ship as 5 unicode-range slices (lib/fonts/symbol-faces.js), the same files the CLI reads from
// assets/fonts/. A text face: an export inlines only the slices its text draws, and `font-embedding: system` drops them.
const SYMBOL_URL = import.meta.glob('../../../assets/fonts/lattice-symbols-*.woff2', { eager: true, query: '?url', import: 'default' });
const symbolRules = new Map();

const symbolRuleCss = (slice, b64) => symbolCore.symbolRuleCss(slice, `url(data:font/woff2;base64,${b64}) format('woff2')`);

async function symbolSliceRule(slice) {
	const { file } = slice;
	if (!symbolRules.has(file)) {
		const rule = faceBase64(SYMBOL_URL[`../../../assets/fonts/${file}.woff2`]).then((b64) => symbolRuleCss(slice, b64));
		rule.catch(() => symbolRules.delete(file));
		symbolRules.set(file, rule);
	}
	return symbolRules.get(file);
}

// Lattice Icons (lib/fonts/icon-faces.js): the same three woff2 the CLI reads from assets/fonts/. An icon draws as one of
// their glyphs by default; the face follows the EMOJI tier (engineering/decisions/2026-11-01-icon-font.md).
const ICON_URL = import.meta.glob('../../../assets/fonts/lattice-icons-*.woff2', { eager: true, query: '?url', import: 'default' });
export const ICON_FACES = iconFacesCore.ICON_FACES.map((f) => ({ family: f.family, weight: f.weight, style: f.style, url: ICON_URL[`../../../assets/fonts/${f.file}.woff2`] })).filter((f) => f.url);
let iconCssPromise = null;
function buildIconFontCss() {
	if (!iconCssPromise) {
		iconCssPromise = Promise.all(ICON_FACES.map((f) => faceBase64(f.url)))
			.then((b64s) => ICON_FACES.map((f, i) => faceRuleCore.faceRuleCss(f, 'block', b64s[i])).join(''))
			.catch((err) => {
				iconCssPromise = null;
				throw err;
			});
	}
	return iconCssPromise;
}
/**
 * True when the export draws a Lattice Icons glyph. `text` is either a page's text, where a glyph is its character (the
 * Studio's camera reads each `data-glyph`), or the engine's markup, where it is a glyph box, its character written as a
 * reference (`&#xE019;`) and hidden under an `icon-svg` slide (lib/fonts/icon-fallback.js).
 */
function drawsIcons(raw) {
	// The bulk of each base64 run left out: neither scan below can match inside one (lib/fonts/glyph-scan-text.js).
	const text = glyphScanCore.glyphScanText(raw);
	if (iconFallbackCore.drawsIconGlyphs(text)) return true;
	for (const hex of Object.values(iconFacesCore.ICON_CODEPOINTS)) if (text.includes(String.fromCodePoint(Number.parseInt(hex, 16)))) return true;
	return false;
}

/** The text an export picks its Lattice Symbols slices from, the CLI's own (lib/fonts/symbol-faces.js `exportSymbolText`). */
export const exportSymbolText = symbolCore.exportSymbolText;

/**
 * The CLI's font block, plus (when `text` is given) the Lattice Symbols and Noto Color Emoji slices that text needs, under the
 * `font-embedding:` policy (lib/core/font-policy.js): `system` leaves that class out, `full` ships every emoji slice.
 * @param {string} [text]  everything the export will show
 * @param {string|{text?: string, emoji?: string}} [fonts]  the deck's `font-embedding:` words
 * @param {{ symbolText?: string }} [opts]  `symbolText`: the text the symbol slices are picked from, when it is not `text`
 *   (the Webpage export passes `exportSymbolText`, so it picks what the CLI picks)
 */
export async function buildFontEmbedCss(text = '', fonts, { symbolText = text } = {}) {
	const policy = fontPolicyCore.resolveFontPolicy(fonts);
	const textBase = policy.text === 'system' ? '' : await buildTextFontCss();
	const wantSymbols = new Set(policy.text === 'full' ? symbolCore.SYMBOL_SLICES.map((s) => s.file) : symbolCore.symbolSlicesFor(symbolText));
	const symbols = policy.text === 'system' ? [] : await Promise.all(symbolCore.SYMBOL_SLICES.filter((s) => wantSymbols.has(s.file)).map(symbolSliceRule));
	const base = textBase + symbols.join('');
	if (policy.emoji === 'system') return base;
	const need = new Set(policy.emoji === 'full' ? emojiCore.EMOJI_SLICES.map((s) => s.file) : emojiCore.slicesFor(text));
	const rules = await Promise.all(emojiCore.EMOJI_SLICES.filter((s) => need.has(s.file)).map(emojiSliceRule));
	const icons = drawsIcons(text) ? await buildIconFontCss() : '';
	return base + rules.join('') + icons;
}

// Inject the embedded faces into `doc` (idempotent) and wait until every face is
// usable, so the live nodes html-to-image clones are laid out with real metrics
// rather than the fallback face's. Best-effort: never rejects. `faces` is what to
// wait for: every vendored face by default (the exports), or only the faces one
// slide draws (the chat's `render_slide` look, deck-export.js `rasterizeSlidePreview`),
// so a load for a face the slide never uses does not fetch it.
/**
 * @param {Document} doc
 * @param {string} css
 * @param {Array<{ family: string, weight: number | string, style: string }>} [faces]
 */
export async function ensureFontsLoaded(doc, css, faces = [...FACES, ...ICON_FACES]) {
	try {
		if (!doc.getElementById(STYLE_ID)) {
			const style = doc.createElement('style');
			style.id = STYLE_ID;
			style.textContent = css;
			doc.head.appendChild(style);
		}
		await Promise.all(
			faces.map((f) => doc.fonts.load(`${f.style} ${f.weight} 1em '${f.family}'`).catch(() => {})),
		);
		await doc.fonts.ready;
	} catch (_e) {
		/* fonts best-effort — export still proceeds with whatever loaded */
	}
}
