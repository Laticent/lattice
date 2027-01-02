// The Drawing Board — export (Phase 1, Slice 4 + the Phase-1-fixes rasterizer).
//
// Fidelity, honestly (the proposal's §6):
//   - Markdown : perfect — it is the source.
//   - PDF      : one-click image PDF — each rendered slide rasterized to a 2x PNG
//                and placed one-per-page via jsPDF. No print dialog. Trade-off:
//                text is an image, not selectable/searchable. For vector +
//                selectable text use "Print" (the browser's own PDF engine).
//   - PPTX     : image-slides — the same 2x PNGs, full-bleed, through Calco's PPTX writer.
//   - Print    : the browser print path — true vector, selectable, but a dialog.
//
// Rasterization uses the shared slide camera (lib/core/slide-camera.mjs; formerly html-to-image's toPng): it clones the slide, inlines the
// computed styles AND embeds the web fonts, then renders to a 2x canvas. The
// fonts are NOT left to html-to-image's own collection (it chased the engine
// CSS's cross-origin Google-Fonts @import and lost a lazy-load race — off-screen
// slides rasterized before their faces finished loading, so e.g. a `finish:
// sketch` deck's Shantell body font dropped to a system fallback). Instead we
// pass a precomputed `fontEmbedCSS` of vendored, data-URI'd faces (font-embed.js)
// to every call, so each clone is self-contained and every font embeds.
//
// Every capture draws through the shared slide camera (lib/core/slide-camera.mjs), which draws a slide until every picture in it is
// there, the same way in every browser (lib/core/whole-draw.mjs), and names one that never came.
//
// IMPORTANT: do NOT pass a `backgroundColor` — a forced white overrides the
// solid dark canvas of the title/closing/divider slides
// (section.title { background: var(--bg-inverse) }), turning them white. Each slide
// paints its own background, so we let it. (Gradient-backed dark slides happened
// to survive the white because a background-image paints over background-color;
// solid-color ones did not — hence title/closing went white on Cuoio.)
//
// jspdf / Calco's PPTX writer / html-to-image are lazy-imported (own chunks).

// The theme graph is DECLARED (manifest `extends`, baked into THEME_EDGES), not
// re-derived by scanning `@import` — this was the fourth such scanner in the repo.
// See engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md.
// A DEFAULT import: it is a CommonJS leaf (docs/src/plugins/vite-cjs-lib-dev.mjs).
import base64Utf8 from '../../../../../lib/core/base64-utf8.js';
import { captureStyleProperties } from '../../../../../lib/core/capture-style-properties.mjs';
import contentPolicy from '../../../../../lib/core/content-policy.js';
import { cornerSurvivesExport } from '../../../../../lib/core/corner-export-capability.mjs';
import cssTokensLib from '../../../../../lib/core/css-tokens.js';
import dataBlockCore from '../../../../../lib/core/data-block.js';
import deckAuthorCore from '../../../../../lib/core/deck-author.js';
import defaultPaletteCore from '../../../../../lib/core/default-palette.js';
import exportLayoutCore from '../../../../../lib/core/export-layout-passes.js';
import fontPolicyCore from '../../../../../lib/core/font-policy.js';
import frontMatterKeyCore from '../../../../../lib/core/front-matter-key.js';
import imagePolicyCore from '../../../../../lib/core/image-policy.js';
import officePolicyCore from '../../../../../lib/core/office-export-policy.js';
import officeIconsCore from '../../../../../lib/core/office-icons.js';
import officeLinksCore from '../../../../../lib/core/office-links.js';
import { SVG_CHART_LAYOUTS } from '../../../../../lib/core/projection-catalog.generated.mjs';
import remoteRef from '../../../../../lib/core/remote-ref.js';
import overflowMarkerCore from '../../../../../lib/core/resolve-overflow-marker.js';
import { sanitizeStyleText } from '../../../../../lib/core/sanitize-style-text.mjs';
import { captureSlideCanvases, forgetRules, pseudoContentText, startPictureChecks } from '../../../../../lib/core/slide-camera.mjs';
import { expandStepPages } from '../../../../../lib/core/step-pages.mjs';
import { applyStepAt } from '../../../../../lib/core/step-state.mjs';
import { screenMatrix } from '../../../../../lib/core/svg-screen-matrix.mjs';
import { everySlideHidden } from '../../../../../lib/diagnostics/slice-equivalence-core.mjs';
// A DEFAULT import, destructured below: a CommonJS leaf, served in dev by the shim that emits
// only `export default` (docs/src/plugins/vite-cjs-lib-dev.mjs).
import emojiFacesCore from '../../../../../lib/fonts/emoji-faces.js';
import { themeChain } from '../../../../../lib/palette/chain.mjs';
import { THEME_EDGES } from '../../../../../lib/palette/edges.generated.mjs';
import { STUDIO_FIGURES } from '../../../../../lib/plugins/figures.generated.mjs';
import { PENDING_FIGURES, releaseFigure } from '../../../../../lib/plugins/host-browser.mjs';
import { captureShellFor, writeIntoCaptureShell } from '../../../lib/capture-shell-open.js';
import { exportInFlight } from '../../../lib/device-lite.js';
import { writeSrcdoc } from '../../../lib/srcdoc-write.js';
import { buildSrcdoc, nUpCells } from '../../../playground/deck-preview.js';
import { embedLayoutsInMarkdown } from '../../../playground/layout-core.generated.js';
import { addPageStickyNotes } from '../../../playground/pdf-sticky-notes.js';
import { downloadBlob } from '../download.js';
import { isWebKit } from '../local-quota.ts';
import { handoutPrintSheet } from './handout-sheet.mjs';
import { applyFontsOverride, applyImagesOverride } from './images-override.js';
import { collectSlideTextRuns } from './pdf-text-extract.js';
import { PICTURES, photographAhead, picturesHeld } from './photograph-ahead.js';
import { sharedPictureEncoder } from './picture-encoder-pool.js';
import { blobToDataUri, clearDataUriMemo, studioDataUri } from './studio-data-uri.js';

const { resolveOverflowMarker, stripMarkerForLevel } = overflowMarkerCore;
const { runExportLayoutPasses } = exportLayoutCore;

/** The type lib/core/export-settings.js writes and the runtime reads (`EXPORT_SETTINGS_TYPE`). */
const EXPORT_SETTINGS_BLOCK = dataBlockCore.dataBlock('application/feybon-export-settings');

/**
 * A frame document carrying the EXPORT's decisions (lib/core/export-settings.js). The runtime reads
 * the block at boot to tell an export from an authoring surface; a frame without one is an authoring
 * surface and draws the AUTHOR overflow marker, which is how every Studio Webpage export shipped the
 * red ring and the "Fix Me" chips to its reader (decisions/2026-10-16-player-as-library-audit.md §11.8).
 *
 * Inserted right after `<meta charset>`, the first fixed thing in buildSrcdoc's head and ahead of any
 * author content, so no stylesheet text can ever precede it. Inert JSON (`type` is not a script type),
 * `<` escaped by data-block.js. Built from data-block.js rather than export-settings.js, which
 * `require`s and so is refused by the dev server's CommonJS shim (vite-cjs-lib-dev.mjs).
 */
export function withExportSettings(srcdoc, settings) {
	const at = srcdoc.indexOf('<meta charset="utf-8">');
	if (at < 0) throw new Error('withExportSettings: the frame document has no <meta charset>');
	const end = at + '<meta charset="utf-8">'.length;
	return srcdoc.slice(0, end) + EXPORT_SETTINGS_BLOCK.write(settings) + srcdoc.slice(end);
}

function safeName(name) {
	return (name || 'deck').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'deck';
}

// ── Provenance metadata ───────────────────────────────────────────────────────
// Historical: this used to distinguish marp-core vs. feybon-engine exports,
// back when the Drawing Board offered a marp-core comparison mode (retired in
// P4 — `meta.engine`/`window.FeybonPlayground.engine` is never set to
// anything but 'feybon' today, so `engineLabel`'s 'marp-core' branch is dead).
// Stamping each export with which engine + build produced it is still the only
// way to tie a PDF back to a specific markdown after the fact. FNV-1a over the
// deck source gives a short, dependency-free provenance hash for that.
function shortHash(str) {
	let h = 0x811c9dc5;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

function engineLabel(engine) {
	return engine === 'feybon' ? 'feybon-engine' : 'marp-core';
}

// Derive the human-readable summary + machine-parseable keyword string the
// exporters write into standard PDF/PPTX document properties. (jsPDF exposes no
// public custom-/Info-key API, so the structured fields ride in `keywords`,
// which every viewer surfaces under Document Properties.)
function provenance(meta, slides) {
	const m = meta || {};
	const eng = engineLabel(m.engine);
	const ver = m.version ? `Feybon ${m.version}` : 'Feybon';
	const build = m.build ? ` (build ${m.build})` : '';
	const theme = m.palette ? `${m.palette}/${m.mode || 'light'}` : '';
	const src = m.source ? shortHash(m.source) : '';
	const summary =
		`Rendered by ${eng} · ${ver}${build}` +
		(theme ? ` · theme ${theme}` : '') +
		(slides ? ` · ${slides} slide${slides === 1 ? '' : 's'}` : '');
	const keywords = [
		`engine=${eng}`,
		m.version && `feybon=${m.version}`,
		m.build && `build=${m.build}`,
		m.palette && `theme=${m.palette}`,
		m.mode && `mode=${m.mode}`,
		slides && `slides=${slides}`,
		src && `src=${src}`,
	]
		.filter(Boolean)
		.join('; ');
	return { eng, summary, keywords };
}

// Every export saves through the Studio's one download helper, which names the file on
// the URL itself — see ../download.js for why a bare `download` attribute is not enough.
function download(blob, filename) {
	downloadBlob(filename, blob);
}

// ── Markdown ────────────────────────────────────────────────────────────────
// THE DECK SOURCE, NOTHING ADDED (engineering/decisions/2026-11-16-markdown-export-is-the-source.md).
// The `.md` is exactly what Source shows: no `<style>`, no CSS, no comment, no HTML that the
// author did not write. It used to splice the whole theme stylesheet in as a Marp global `<style>`
// (the 2026-06-11 Workbench export bridge), even for a built-in theme: a two-slide deck exported as
// 10,269 bytes for a 116-byte deck. Saved themes, finishes and components travel in the
// `.feybon` project file, as packages; the Marp bundle is the Marp-shaped export.
//
// `files` maps a path inside the archive (`photos/team.jpg`) to bytes: the Library photos the deck
// names, which the caller has already pointed the source's references at. With none, the download
// is the bare `.md`; with some it is a `.zip` holding the `.md` beside them, because a Markdown file
// cannot hold a picture and a reference to a path the recipient lacks is a broken image.
export async function exportMarkdown(source, name, files = {}) {
	const md = String(source || '');
	const slug = safeName(name);
	const paths = Object.keys(files);
	if (!paths.length) {
		download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), slug + '.md');
		return;
	}
	const { default: JSZip } = await import('jszip');
	const zip = new JSZip();
	zip.file(`${slug}.md`, md);
	for (const p of paths) zip.file(p, files[p]);
	download(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), slug + '.zip');
}

// The shipped parents a SAVED theme names with `@import '<name>'`, read by the one
// shared `@import` scanner (not a fifth regex). The theme gate already refused any
// other import shape when the theme was saved, so only bare names reach here.
export async function importedThemeNames(css) {
	// theme-core, not lib/core/css-scan.js directly: css-scan is CommonJS with a require,
	// which the docs dev server can't serve (see astro.config.mjs). The bundle is loaded
	// on demand; this is the export path, a user action.
	const { findCssImports } = await import('../../../playground/theme-core.generated.js');
	return findCssImports(String(css || ''))
		.filter((i) => i.kind === 'string' && !i.tail && /^[A-Za-z0-9_-]+$/.test(i.target))
		.map((i) => i.target.toLowerCase());
}

const PHOTO_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif' };

/** The SHA-256 of `text` as lower-case hex, the way tools/build-marp-sheet.js writes it. */
async function sha256Hex(text) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The engine stylesheet ready for a Marp bundle, and the fonts it asks for: the pair `npm run build` worked out once
 * (lib/export/marp-bundle.js `MARP_SHEET`, staged under export/ by sync-playground-assets.mjs) when its fingerprints
 * match `source`, else worked out here. The CLI does the same (tools/export-marp.js `marpSheet`), so the two bundles
 * match whichever way each got its sheet.
 * @param {string} source  the served dist/feybon-min.css
 */
async function marpSheetFor(source, { marp, exportBase, baseName }) {
	const { MARP_SHEET, prepareMarpSheet, marpScopableCss, withoutEmojiFont, fontAssetsFor } = marp;
	const live = () => {
		if (typeof prepareMarpSheet === 'function') return prepareMarpSheet(source);
		const css = marpScopableCss(withoutEmojiFont(source)); // an engine bundle from before MARP_SHEET
		return { css, fonts: fontAssetsFor(css) };
	};
	// Only a production build: its staged pair and its engine come from one `npm run build`. The dev server serves lib/
	// as edited, and the pair cannot tell (the CLI checks the code's fingerprint instead).
	if (!import.meta.env?.PROD || !MARP_SHEET || !globalThis.crypto?.subtle) return live();
	try {
		const [p, f] = await Promise.all([fetch(exportBase + baseName(MARP_SHEET.prepared)), fetch(exportBase + baseName(MARP_SHEET.facts))]);
		if (!p.ok || !f.ok) return live();
		const [css, facts] = await Promise.all([p.text(), f.json()]);
		const [a, b] = await Promise.all([sha256Hex(source), sha256Hex(css)]);
		if (a === facts?.source?.sha256 && b === facts?.prepared?.sha256 && Array.isArray(facts.fonts)) return { css, fonts: facts.fonts };
	} catch {}
	return live();
}

/** The photo reader and pixel sampler `bakeBleedInk` asks for, over the bundle's own zip (its `assets/` files). */
function bleedInkHost(dir, source) {
	const size = /^size[ \t]*:[ \t]*["']?([\w:/.-]+)/m.exec(String(source || ''))?.[1] || '';
	const ratio = /^(\d+):(\d+)$/.exec(size);
	const draw = (src) => new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
	return {
		slideW: ratio ? Number(ratio[1]) : 16,
		slideH: ratio ? Number(ratio[2]) : 9,
		readPhoto: async (url) => {
			const mime = PHOTO_TYPES[String(url).split('.').pop().toLowerCase()];
			const file = mime ? dir.file(decodeURI(url)) : null;
			if (!file) return null;
			// Measured from a `data:` URL, the same form the sampler draws: no `blob:` URL is made here (download.test.ts).
			const base64 = await file.async('base64');
			const img = await draw(`data:${mime};base64,${base64}`);
			return img ? { bytes: await file.async('uint8array'), mime, width: img.naturalWidth, height: img.naturalHeight } : null;
		},
		samplePixels: async (dataUri, rect, w, h) => {
			const img = await draw(dataUri);
			if (!img) return null;
			const canvas = document.createElement('canvas');
			canvas.width = w;
			canvas.height = h;
			const ctx = canvas.getContext('2d');
			if (!ctx) return null;
			ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
			return ctx.getImageData(0, 0, w, h).data;
		},
	};
}

// Export to Marp — the SAME self-contained bundle as `npm run export:marp`,
// assembled in the browser: bake the slide splits into literal `---`, fetch the
// staged static assets (minified stylesheet / runtime / mermaid) + the
// palette CSS, then zip + download. The bundle spec (templates + the asset
// manifest) and the split baker come from the playground engine
// (window.FeybonPlayground.loadMarp()), shared with the CLI so the two can't drift.
// `themeBase` is the hashed `…/playground/v/<hash>/palettes/` URL the Drawing Board
// already fetches palettes from; the static assets sit beside it under export/.
/** A pass a cached engine bundle may predate, or the identity when it does: that export still runs, as it did then. */
const orSame = (fn) => (typeof fn === 'function' ? fn : (src) => src);

/**
 * @param {string} source deck markdown
 * @param {string} name deck name (slugged for every path in the bundle)
 * @param {string} palette theme name
 * @param {string} themeBase hashed `…/playground/v/<hash>/palettes/` URL
 * @param {{includeAgent?: boolean, version?: string,
 *          overflowMarker?: 'author'|'reader'|'off', pluginsOff?: string[],
 *          extraTheme?: {name: string, css: string},
 *          components?: Array<{name: string, css: string}>,
 *          files?: Record<string, Uint8Array>}} [opts]
 *   `overflowMarker` is the EXPORT setting (lib/core/resolve-overflow-marker.js) —
 *   who the overflow signal in the rendered bundle is addressed to. Typed
 *   explicitly rather than left to inference: the caller passes it from workspace
 *   settings, and an inferred signature dropped it, so a real wiring change
 *   type-errored at the call site instead of being checked here.
 *   `extraTheme` is a SAVED library theme: it has no file under `themeBase`, so the
 *   bundle writes its CSS directly. `components` are the saved layouts the deck
 *   uses, embedded as `<style>` blocks exactly as the Markdown export embeds them.
 */
export async function exportMarp(source, name, palette, themeBase, { includeAgent = true, version, overflowMarker, extraTheme, components = [], pluginsOff = [], files = {} } = {}) {
	const PG = typeof window !== 'undefined' ? window.FeybonPlayground : undefined;
	// `marp` is the eager door a test stubs; the engine itself loads the bundle builder on demand.
	const marp = PG?.marp ?? (await PG?.loadMarp?.());
	if (!marp) throw new Error('engine not ready — try again in a moment');
	const { bakeSplits, bakeHidden, bakePositional, stripPaneMarkers, appendAutoGlossary, fillAutoAgenda, sampleAssetNames, withSampleAssets, STATIC_ASSETS, AGENT_ASSETS, marpScopableCss, marpConfigCjs, withRuntimeScriptsReport, packageJson, vscodeSettings, vscodeThemeStubs, vscodeStubPath, VSCODE_ONLY_ASSETS, vscodeExtensions, vscodeTasks, readme, agentsMd } = marp;
	// An engine bundle from before hidden slides has no `bakeHidden`: the export still runs, as it did then.
	const bakeHiddenOrSame = orSame(bakeHidden);
	// The positional bake (bake-splits.js `bakePositional`) is newer still; a cached bundle without it exports as before.
	const bakePositionalOrSame = orSame(bakePositional);
	// The agenda fill (lib/core/agenda-autofill.js) is newer than some cached bundles, as `bakeHidden` once was.
	const fillAutoAgendaOrSame = typeof fillAutoAgenda === 'function' ? fillAutoAgenda : (src) => src;
	// Every slide hidden (after `glossary: auto` appends its shown slides): the bundle would render nothing, as every
	// other export refuses to.
	if (everySlideHidden(appendAutoGlossary(source))) throw new Error('Every slide in this deck is hidden, so there is nothing to export. Show at least one slide.');
	const slug = safeName(name);
	const baseName = (p) => p.split('/').pop();

	const { default: JSZip } = await import('jszip');
	const zip = new JSZip();
	const dir = zip.folder(slug);

	// assets/ — Feybon's own sample art. This producer has no filesystem, so it cannot copy
	// a deck's own pictures the way tools/export-marp.js does, but every `sample:<name>` file
	// is staged on this site (docs/src/lib/samples-base.ts). Each one is fetched into
	// `assets/` and its reference rewritten, front-matter `logo:` included, because Marp
	// cannot read the `sample:` prefix. A file that fails to fetch keeps its reference
	// rather than name a path the bundle lacks.
	// The URL is derived like `exportBase` below, the same rule as samplesBaseFor in
	// samples-base.ts: a `.ts` import would break the node tests that load this file.
	// Slide-metadata records go back to directive comments FIRST, before anything reads a class or a pane marker: Marp reads
	// only comments, an uncompiled record is one of its speaker notes (record note §7), and the image plugin's rewrite below
	// places a picture by the slide's `_class:`. On demand: the engine ships on every route. The passes run in the order
	// both producers share (lib/export/marp-directives.mjs `MARP_PASSES`). A record field that cannot reach Marp whole (a
	// value holding `-->`) is left out, never truncated, and said in the export's report (`recordWarnings`).
	const { recordsToComments } = await import('../../../../../lib/core/meta-door.mjs');
	const recordReport = [];
	// An old setting comment sets nothing in Feybon since the cut, so it reaches Marp as nothing either.
	const { withoutLegacySettings } = await import('../../../../../lib/core/without-legacy-settings.mjs');
	source = recordsToComments(withoutLegacySettings(source), recordReport);
	// The four notes as Marp reads them (engineering/decisions/2026-11-20-four-notes.md): `@note` becomes Marp's plain
	// speaker note, `@handout` a note labeled `Handout:`, and `@say`, `@alt` and every plain comment are dropped, because
	// Marp shows any comment as a speaker note and has no channel for the voice or the alt text. The kernel the CLI's
	// bundle runs (lib/authoring/notes-core.js `notesToMarp`).
	const { notesCore } = await import('../../../playground/authoring-door.js').then((door) => door.loadAuthoring());
	source = notesCore.notesToMarp(source);
	// The image plugin's records next, in Marp's spelling, so their pictures are staged below and a panel record is lifted
	// (lib/export/marp-bundle.js `withImageRecordsAsMarp`). A cached bundle from before the image plugin has none to rewrite.
	if (typeof marp.withImageRecordsAsMarp === 'function') source = marp.withImageRecordsAsMarp(source, pluginsOff);
	const samplePaths = new Map();
	const samplesBase = themeBase.replace(/palettes\/$/, 'samples/');
	await Promise.all(sampleAssetNames(source).map(async (sample) => {
		try {
			const r = await fetch(samplesBase + sample);
			if (!r.ok) return;
			dir.file(`assets/${sample}`, await r.arrayBuffer());
			samplePaths.set(sample, `assets/${sample}`);
		} catch {
			// A failed request or body read loses one picture, never the whole export.
		}
	}));
	const localized = samplePaths.size ? withSampleAssets(source, samplePaths) : source;
	// `files` — the Library photos the deck names, as bytes at the paths the caller already wrote into
	// `source` (share-export.ts `bundlePhotos`). This producer has no filesystem, so the Studio hands them in.
	for (const [path, bytes] of Object.entries(files)) dir.file(path, bytes);

	// deck.md — the auto-glossary's generated slide baked in FIRST (it appends a
	// whole slide and strips its own trigger), then splits baked to literal `---`,
	// then the runtime <script> tags + the baked front matter appended. Same order
	// as the CLI producer.
	//
	// `localAssets: false` is the one place the two producers deliberately DIFFER:
	// this one has no filesystem, so it cannot copy a deck's local image files into
	// `assets/` the way tools/export-marp.js does. Baking a front-matter `logo:`
	// that points at a relative local path would therefore render a broken image
	// where the register previously just never fired — so those keys are dropped
	// here. A remote or `data:` logo resolves anywhere and is kept, and so is a
	// sample logo fetched above (`bundledAssets`).
	// The imagery bucket's `![bg]` → `.feybon-bg` panel, baked like the splits and
	// the glossary. No baseDir, so the author's own URL survives verbatim — this
	// producer cannot copy local files (hence `localAssets: false` below), so a
	// remote, `data:` or sample image works and a relative one was already unresolvable.
	// …and this export's overflow-marker level recorded in its own settings block.
	// Passed explicitly rather than defaulted, because without it this producer
	// shipped the runtime's AUTHORING fallback — a recipient of a Studio-exported
	// deck got the red ring and the "FIX ME" overlays, the exact defect the setting
	// exists to fix, on the export path a non-CLI user actually uses. The caller
	// resolves it from the workspace setting (share-export.ts).
	// `withRuntimeScriptsReport` also drops the deck's own executable HTML (marp-cli would run it on the
	// recipient's machine) and says what it dropped; this function returns that for the toast.
	// The Marp bundle ships Markdown, and Export-to-Marp writes a placed photo as `![bg]` for Marp, so it keeps the SOURCE lift
	// of `![bg]`; no render of ours reads `![bg]` since 2026-11-13.
	// Imported here, not at the top: Node's unit tests import this module, and the loader names `@/` paths.
	const { liftImageBgImages } = await (await import('../../../playground/bg-image-lift-source.js')).loadBgImageLift();
	// Feybon scopes a plain `<!-- header: H -->` (and `footer:`) to its own slide; Marp carries it onto
	// every later slide, so it is written as `_header:` first. Imported here, on demand, and not from the engine: the
	// engine ships on every route and the rewrite put one over its ceiling (lib/core/marp-slide-only.mjs).
	const { withSlideOnlySpotted } = await import('../../../../../lib/core/marp-slide-only.mjs');
	// A saved library theme is not one the VS Code-shaped stylesheet was built from, so that bundle registers the full themes
	// with VS Code and must not link the stylesheet too (it would apply the engine's rules again, after the theme's own).
	const chosen = (palette || defaultPaletteCore.DEFAULT_PALETTE).toLowerCase();
	const saved = extraTheme?.css && String(extraTheme.name || '').toLowerCase() === chosen ? extraTheme : null;
	const { withMarpDirectivesOnly } = await import('../../../../../lib/export/marp-directives.mjs');
	// One pass per line, in the shared order. The lift runs on the UNSPLIT body, before the split bake, as the CLI's does:
	// run last (as it was), an image slide with two headings had its `_class` and its `![bg]` in different parts, and Marp's
	// own background took the photo (record note §7).
	const embedded = embedLayoutsInMarkdown(localized, components);
	// Both run on the deck in Marp's comments: the agenda reads Marp's `_class:`, and the glossary slide is written
	// in Marp's comment like every other (the cut, record note §15 slice E).
	const agendaFilled = fillAutoAgendaOrSame(embedded, { marp: true });
	const glossed = appendAutoGlossary(agendaFilled, { marp: true });
	const lifted = liftImageBgImages(glossed, undefined);
	const split = bakeSplits(lifted);
	// The pane markers go after the split bake (bake-splits.js `stripPaneMarkers`): Marp cannot
	// carve a pane and would read each marker as a speaker note.
	const unpaned = stripPaneMarkers(split);
	const unhidden = bakeHiddenOrSame(unpaned);
	const shown = bakePositionalOrSame(unhidden);
	// Marp shows a comment of Feybon-only directives (`_focusSteps`, `_build`, `_track`) as a speaker note, so those go.
	const marpOnlyReport = withMarpDirectivesOnly(shown);
	const marpOnly = marpOnlyReport.markdown;
	const bundled = withRuntimeScriptsReport(
			withSlideOnlySpotted(marpOnly),
			// `pluginsOff` — the plugins the Studio's admission left off for this deck: Marp renders the
			// bundle, so its runtime marks them from the settings block (lib/plugins/mark-off.mjs).
			{ localAssets: false, bundledAssets: [...samplePaths.values()], overflowMarker, pluginsOff, vscodeLink: !saved },
		);
	// A `bleed` slide's ink, decided from the photo this bundle carries and written into its `_class`: the recipient opens the
	// deck over `file://`, where its runtime may not read a local picture's pixels (lib/export/marp-bleed-ink.js). The photos are
	// this zip's own files; a canvas reads them here, where they are same-origin bytes.
	const markdown = typeof marp.bakeBleedInk === 'function' && typeof document !== 'undefined'
		? await marp.bakeBleedInk(bundled.markdown, bleedInkHost(dir, source))
		: bundled.markdown;
	dir.file(`${slug}.md`, markdown);

	// palette CSS (+ dark), fetched from the staged theme dir — or, for a SAVED
	// library theme, written from its own CSS, since the site has no file for it.
	// There is NO fallback palette: this loop used to retry with `indaco` when the
	// deck's theme wasn't a served built-in, so a deck in a saved theme shipped in
	// indaco without a word (2026-09-23-portable-packages.md §1). A theme we can't
	// bundle now fails the export with its name.
	const exportBase = themeBase.replace(/palettes\/$/, 'export/');
	const bundledThemes = [];
	{
		// Bundle the palette, its -dark companion, AND the transitive theme-name
		// @import closure (a11y-* → a11y-base → onyx), so the recipient's marp-cli
		// can resolve every link. `feybon` ships via STATIC_ASSETS, so its
		// imports need nothing extra.
		const seen = new Set();
		const queue = [];
		if (saved) {
			// #22 — a saved theme is user- or model-authored CSS, and the recipient's Marp
			// wraps this file in a `<style>`; a `</style>` inside it would end that element.
			const css = marpScopableCss(sanitizeStyleText(String(saved.css)));
			dir.file(`palettes/${chosen}.css`, css);
			bundledThemes.push(`palettes/${chosen}.css`);
			seen.add(`${chosen}.css`);
			// A saved theme may extend a shipped one by name; its parents are served files.
			for (const dep of await importedThemeNames(css)) if (dep !== 'feybon') queue.push(`${dep}.css`);
		} else {
			queue.push(`${chosen}.css`, `${chosen}-dark.css`);
		}
		while (queue.length) {
			const tf = queue.shift();
			if (seen.has(tf)) continue;
			seen.add(tf);
			const r = await fetch(themeBase + tf).catch(() => null);
			if (!r?.ok) continue;
			const text = await r.text();
			// Through marpScopableCss like every stylesheet in the bundle — a palette
			// can lead a rule with the same dual-surface `:is(section.x, figure.x)` head
			// marp-core's scoper cannot handle.
			dir.file(`palettes/${tf}`, marpScopableCss(text));
			bundledThemes.push(`palettes/${tf}`);
			// Bundle the whole declared chain: the recipient runs real Marp, which
			// resolves `@import 'parent'` against its own theme set, so every ancestor
			// has to be in the bundle or the palette renders stripped on their machine.
			for (const dep of themeChain(tf.replace(/\.css$/, ''), THEME_EDGES)) {
				if (dep !== 'feybon' && `${dep}.css` !== tf) queue.push(`${dep}.css`);
			}
		}
	}
	if (!bundledThemes.includes(`palettes/${chosen}.css`)) {
		throw new Error(`Theme “${chosen}” couldn't be bundled — it isn't a shipped theme or one in your library.`);
	}

	// static assets — minified stylesheet (→ feybon.css), runtime, mermaid.
	// feybon.css is kept as TEXT as well: the font supply is derived from the
	// `url(fonts/…)` refs inside it (see below), so the two producers ship the
	// same faces without a second list to keep in sync.
	let bundledFonts = [];
	await Promise.all(STATIC_ASSETS.map(async ({ from, to }) => {
		if (saved && VSCODE_ONLY_ASSETS.includes(to)) return; // this bundle registers the full themes (above)
		const r = await fetch(exportBase + baseName(from)).catch(() => null);
		if (!r?.ok) return;
		if (to === 'feybon.css') {
			const sheet = await marpSheetFor(await r.text(), { marp, exportBase, baseName });
			bundledFonts = sheet.fonts;
			dir.file(to, sheet.css);
			return;
		}
		dir.file(to, await r.blob());
	}));

	// fonts/ — the woff2 faces feybon.css's @font-face srcs point at, staged
	// flat under export/fonts/ by sync-playground-assets.mjs. Without them the
	// stylesheet-relative `url(fonts/…)` 404s in the recipient's bundle and every
	// slide falls back to system serif/sans (#1256).
	await Promise.all(bundledFonts.map(async ({ from, to }) => {
		const r = await fetch(`${exportBase}fonts/${baseName(from)}`).catch(() => null);
		if (r?.ok) dir.file(to, await r.blob());
	}));

	// the agent kit (default on): the layout catalog under agent/ + a
	// bundle-tailored AGENTS.md, so a recipient's AI agent can extend the deck
	// with full Feybon knowledge (capacity included). Fetched from the SAME
	// staged export/ dir as the static assets (sync-playground-assets.mjs stages
	// layouts.json there too). If the catalog can't be fetched, the bundle is
	// still emitted without the kit rather than failing the whole export.
	let agentOk = false;
	if (includeAgent && Array.isArray(AGENT_ASSETS) && agentsMd) {
		// All-or-nothing: fetch every kit asset FIRST, then add them only if all
		// succeeded — so a partial fetch never yields an AGENTS.md referencing a
		// file that 404'd. (Mirrors the CLI's up-front validation.)
		const fetched = await Promise.all(AGENT_ASSETS.map(async ({ from, to }) => {
			const r = await fetch(exportBase + baseName(from)).catch(() => null);
			return r?.ok ? { to, blob: await r.blob() } : null;
		}));
		if (fetched.length && fetched.every(Boolean)) {
			for (const f of fetched) dir.file(f.to, f.blob);
			dir.file('AGENTS.md', agentsMd({ name: slug, version }));
			agentOk = true;
		}
	}

	// generated text files (the shared bundle spec).
	const themesList = ['feybon.css', ...bundledThemes];
	// Marp's own math typesetter is always off: the deck's math is already typeset (marp-bundle-math.js).
	dir.file('marp.config.cjs', marpConfigCjs());
	dir.file('package.json', `${JSON.stringify(packageJson(slug), null, 2)}\n`);
	// VS Code registers directive-only stubs (.vscode/themes/) and takes its styling from the linked feybon-vscode.css, which is
	// built from the SHIPPED palettes. A saved theme is not one of them, so a bundle carrying one registers the full files, as
	// before: correct, without the faster preview.
	let vscodeThemes = themesList;
	if (!saved) {
		// A file the fetch above could not get is not in the zip, and gets no stub either.
		const texts = await Promise.all(themesList.filter((p) => dir.file(p)).map(async (p) => ({ path: p, css: await dir.file(p).async('string') })));
		// The palettes' stubs are cut here; the engine's (VSCODE_ENGINE_STUB) came with the static assets.
		for (const st of vscodeThemeStubs(texts)) dir.file(st.path, st.css);
		vscodeThemes = themesList.map(vscodeStubPath);
	}
	dir.file('.vscode/settings.json', vscodeSettings(vscodeThemes));
	dir.file('.vscode/extensions.json', vscodeExtensions());
	dir.file('.vscode/tasks.json', vscodeTasks());
	dir.file('README.md', readme({ name: slug, palette: chosen, themes: themesList, agent: agentOk, vscodeStubs: !saved }));

	const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
	download(blob, `${slug}.zip`);
	return { ...bundled.removed, escaped: bundled.escaped, refused: bundled.refused, math: bundled.math, recordWarnings: recordReport.map((d) => `line ${d.line}: ${d.message}`), droppedKeys: [...new Set(marpOnlyReport.dropped)] };
}

// ── Dedicated capture host ─────────────────────────────────────────────────────
// Export does NOT rasterize the live preview iframe. That iframe is tuned for
// on-screen performance: it virtualizes off-screen slides (`content-visibility`),
// gates the deck behind `.feybon{visibility:hidden}` until the in-iframe FIT agent
// reveals it, and on a phone its pane is `display:none` in the Edit tab. A slide
// read straight out of it rasterizes blank (hidden → transparent) or collapsed
// (no layout box → container-query `cqi/cqh` typography resolves to 0). So the
// export REUSES the engine render (html + css — identical to the preview, produced
// by the controller's `__dbExportRender`) and pours it into its OWN throwaway
// iframe that is fully laid out and ungated, making every capture correct no
// matter what the preview is doing. See the export-render design note.
//
// Scroll-safety: the host is a 0×0, `position:fixed`, `overflow:hidden`, behind-
// everything box, so it can never grow the page's scroll area / show a scrollbar
// or intercept input; the iframe inside still lays out at the full slide width
// (a parent's overflow clip does not change an iframe's internal layout), which is
// all the capture needs.
// Resolve when `p` settles OR after `ms`, whichever is first — so a capture-prelude
// await can never hang the whole export on a wedged load/font promise.
function withTimeout(p, ms) {
	return Promise.race([Promise.resolve(p), new Promise((res) => setTimeout(res, ms))]);
}

/** How long a capture frame may take to get its document written before the export fails (`createCaptureFrame`). A
 *  phone on a cold link took 26 s end to end for a whole PDF (run 49453303551), so a minute is room, not a hang. */
const CAPTURE_OPEN_BUDGET_MS = 60000;

/* global __FEYBON_E2E_HOOKS__ */
/** True only in the e2e build (astro.config.mjs `define`); `false` in production, so the hook below is dropped there. */
const E2E_HOOKS = typeof __FEYBON_E2E_HOOKS__ !== 'undefined' && __FEYBON_E2E_HOOKS__;

/** The open budget in force. TEST-ONLY (e2e builds): a page may set `window.__feybonCaptureBudgetMs` to a shorter budget,
 *  above the 10 s first wait, so the spec whose capture shell never loads (studio-export-slow-capture.spec.ts) waits that
 *  long instead of the full minute on every engine. Production always reads `CAPTURE_OPEN_BUDGET_MS`. */
function captureOpenBudget() {
	const ms = E2E_HOOKS ? Number(window.__feybonCaptureBudgetMs) : NaN;
	return ms > 10000 ? ms : CAPTURE_OPEN_BUDGET_MS;
}

/** How long the deck's scripts get, once its slides are in the frame, before the export goes on without them. */
const CAPTURE_SCRIPTS_MS = 10000;

/**
 * True once the capture document is ready to photograph: `open` has settled, or every slide is in and the scripts have had
 * `CAPTURE_SCRIPTS_MS` (one that never arrives must not hold the export). The scripts' time starts when the slides are IN:
 * counted from the start, a slow phone could spend it all on the slides and photograph the deck before its runtime ran.
 * False if `budget` runs out first with no deck in the frame.
 * @param {{ open: Promise<void>, slidesIn: Promise<void> }} opening
 * @param {() => boolean} holdsDeck  is there a slide root in the frame?
 * @param {number} budget  ms
 */
export async function captureOpened({ open, slidesIn }, holdsDeck, budget) {
	let written = false;
	const scriptsLate = slidesIn.then(() => { written = true; return withTimeout(open, CAPTURE_SCRIPTS_MS); }).then(() => (holdsDeck() ? undefined : open));
	let opened = false;
	await withTimeout(Promise.race([open, scriptsLate]).then(() => { opened = true; }), budget);
	return opened || (written && holdsDeck());
}

// DESTRUCTURED BY NAME, and every asset URL a rendered slide can need has to be
// listed here. `createCaptureFrame(render)` is handed the whole `DeckRender`, so a
// field this list omits is dropped SILENTLY — `buildSrcdoc` defaults each URL to
// `''` and simply emits no tag. That is how `dagreUrl` was lost when the layout
// engine moved out of the runtime bundle: it was threaded correctly through
// `SingleSlideOptions` and `buildDeckRender`, and fell out at this one hop, so a
// branching state chart previewed as a fan-out and EXPORTED as a numbered column
// — in the .pdf, the .pptx, the .png set and the shared player, all seven exports
// below. Not a blank chart; a plausible wrong one, in bytes handed to someone
// else.
/**
 * Open the capture document in `frame`, appended to `host`. On a page with a policy it goes into the capture shell
 * (lib/capture-shell-open.js): as `srcdoc` it would inherit the page's policy, which refuses the `new Function`
 * function-plot compiles each formula with, and every plot would export as its source. A page with no policy keeps
 * `srcdoc`, which inherits nothing.
 * @param {HTMLIFrameElement} frame
 * @param {string} doc
 * @param {HTMLElement} host
 * @param {string} runtimeUrl
 * @returns {{ open: Promise<void>, slidesIn: Promise<void> }}  `slidesIn` has no signal of its own for a `srcdoc`: it settles
 *   at once, and `captureOpened` looks for the deck.
 */
function openCaptureDocument(frame, doc, host, runtimeUrl) {
	const shell = captureShellFor(runtimeUrl);
	let slidesIn = Promise.resolve();
	const open = new Promise((res) => {
		const srcdoc = () => {
			frame.addEventListener('load', () => res(), { once: true });
			writeSrcdoc(frame, doc, host);
		};
		if (!shell) return srcdoc();
		slidesIn = writeIntoCaptureShell(frame, shell, doc, res, srcdoc);
		host.appendChild(frame);
	});
	return { open, slidesIn };
}

/** `openCaptureDocument`, bounded by `captureOpened`: fails with the real reason rather than handing on a blank frame
 *  (`createCaptureFrame`). */
async function openCaptureDocumentWritten(frame, doc, host, runtimeUrl) {
	const holdsDeck = () => {
		try {
			return !!frame.contentDocument?.querySelector('.feybon');
		} catch {
			return false;
		}
	};
	if (!(await captureOpened(openCaptureDocument(frame, doc, host, runtimeUrl), holdsDeck, captureOpenBudget()))) {
		throw new Error('The export render did not load. Check the connection and try again.');
	}
}

/** Did an export photograph a slide since the camera's parsed stylesheet was last let go? */
let photographed = false;

async function createCaptureFrame({ html, css, mode, geom, runtimeUrl, fontCss, dagreUrl, webOrigins, overflowMarker, framePadding, playerBake, steps }, { releaseDiagrams = true, previewFonts = false } = {}) {
	const gw = geom?.w || 1280;
	const gh = geom?.h || 720;
	let stepCounts = null;
	const host = document.createElement('div');
	host.setAttribute('aria-hidden', 'true');
	host.dataset.feybonExport = 'capture';
	host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
	const frame = document.createElement('iframe');
	frame.title = 'Export render';
	frame.style.cssText = `width:${gw}px;height:${gh}px;border:0;`;
	// The frame goes into the page only once its `srcdoc` is set (`writeSrcdoc` below). Firefox hands a srcdoc document
	// the page's service worker only in that order, and an offline export needs the worker for the runtime, the theme's
	// fonts and Mermaid. Appending the frame empty worked only while nothing awaited between the append and the write
	// (engineering/decisions/2026-11-12-gecko-srcdoc-rewrite-controller.md §4).
	document.body.appendChild(host);
	const dispose = () => {
		host.remove();
		// Only after pictures: the slide check opens a frame too, and the slide map's next poster would parse the sheet again.
		if (photographed) forgetRules();
		photographed = false;
	};
	try {
		// contentVisibility:false → no virtualization (every slide is laid out); no
		// cursor / sync / print chrome. The FIT agent still scales + reveals against
		// the real width; rasterizeSection undoes the scale (transform:none) per slide.
		// The remote-subresource policy, as in every preview (trio follow-up 11, owner
		// 2026-09-25): a deck's web images stay blocked in what the author EXPORTS as in what they
		// see, unless they chose to load them for this deck (`webOrigins`, from the Studio's
		// "Load them" switch). This frame used to pass `csp: false` and fetch every one at export,
		// on the author's machine, for content they may not have written; the CLI's render has
		// been offline since 2026-09-24. A blocked image exports as the drawn placeholder.
		// No diagram library URL: the runtime in this frame loads Mermaid (the plugin's payload)
		// from beside `runtimeUrl` when the deck holds a fence, through the plugin host.
		const srcdoc = buildSrcdoc({ html, css, mode, geom: { w: gw, h: gh }, runtimeUrl, fontCss,
			// The dagre layout engine. `buildSrcdoc` still gates the tag on the slide
			// actually carrying a drawn state chart, so a chart-less export fetches nothing.
			...(dagreUrl ? { dagreUrl } : {}),
			webOrigins: webOrigins || [],
			// A bake frame lays slides out at ONE TO ONE, as the CLI's page does: with the default padding
			// the FIT agent scaled every slide by (frame - padding) / slide, and anything that measures its
			// box at mount — a function-plot sizes its SVG from it — baked 6% small (§11.9).
			...(framePadding != null ? { padding: framePadding } : {}),
			// `diagrams: false` — do NOT stamp `data-feybon-diagrams` here. Rule A hides an
			// un-tagged mermaid fence, which is right for a frame a human watches and wrong for
			// this one: nobody sees it, and rasterizeSection photographs it with the shared camera,
			// which draws the hidden fence as hidden. If Mermaid 404s or is CSP-blocked
			// inside this frame, nothing tags the fence, the rule hides it, and the export bakes
			// an empty slot where the author's unrendered source used to be — an EXPORT-BYTES
			// regression on an authoring-error surface, the same class the CLI export hit.
			// `forceSectionVisibleForCapture` cannot save it: that forces the SECTION visible,
			// and this is an explicit `visibility:hidden` on a descendant <code>.
			diagrams: false,
			// `previewFonts`: the runtime waits for the faces the laid-out slides use, not every declared face. Only the chat's
			// one-slide look asks for it (`rasterizeSlidePreview`); every export keeps the force-load (deck-preview.js).
			previewFonts,
			contentVisibility: false, cursor: false, sync: false, printRules: false });
		// An EXPORT frame says so: with the block the runtime draws the export's marker level rather
		// than the authoring one. Only the Webpage bake passes a level today; the rasterizers keep
		// their behavior. Added here, not in buildSrcdoc, because that module loads with every
		// preview and this one only on export (`withExportSettings`).
		const frameDoc = overflowMarker || playerBake
			? withExportSettings(srcdoc, { overflowMarker: overflowMarker ? resolveOverflowMarker(overflowMarker) : undefined, playerBake: playerBake || undefined })
			: srcdoc;
		// Every settle await below is BOUNDED — an unbounded wait could hang the
		// export forever (a srcdoc whose load never fires, or a `fonts.ready` that
		// stalls on a slow/failed face), leaving the mobile progress card stuck with
		// no error and no Retry. A slightly-early capture is safe: sectionsOf →
		// ensureFontsLoaded re-waits afterward with the embedded data-URI faces.
		// The one exception is the OPEN itself. A document with every slide in it and a script or picture still loading is
		// safe to go on with after 10 s (`captureOpened`); a frame whose slides have not been WRITTEN yet (the capture shell
		// still on the wire, as on an iPhone on a slow link) is not: going on exported "Nothing to export yet" (run
		// 49457859984). So keep waiting while slides are missing, and fail with the real reason if they never come.
		await openCaptureDocumentWritten(frame, frameDoc, host, runtimeUrl);
		const win = frame.contentWindow;
		const doc = frame.contentDocument;
		if (!doc) throw new Error('Could not prepare the export render.');
		// The site's own origin is not a web image: it serves the `sample:` art, and the frame
		// already loads it (buildSrcdoc). The artifact carries PIXELS, never the URL, so nothing
		// in the exported file can call back to the site (remote-ref.js withOwnOrigin).
		allowCaptureWebOrigins(doc, remoteRef.withOwnOrigin(webOrigins || []));
		if (win?.__feybonFit) win.__feybonFit();
		// Let fonts, layout, and any async diagrams (Mermaid) settle before capture.
		try { if (doc.fonts?.ready) await withTimeout(doc.fonts.ready, 8000); } catch (_e) {}
		// Settle one more paint — but rAF is PAUSED in a backgrounded tab, and the print
		// export runs with the Studio tab backgrounded behind the new PDF tab it just
		// opened. A bare double-rAF would hang the whole export there, so race it against
		// a short timer fallback (timers only throttle, never pause). Foreground exports
		// still settle on the rAF (fires first, ~32ms); a backgrounded one proceeds on the
		// fallback. Capture reads layout + computed styles, which stay valid while hidden.
		await new Promise((res) => {
			let settled = false;
			const finish = () => { if (!settled) { settled = true; res(); } };
			requestAnimationFrame(() => requestAnimationFrame(finish));
			setTimeout(finish, 500);
		});
		// Release by default: most lanes rasterize straight off this frame, so this wait IS the
		// last one and a fence still un-settled here would bake as a blank. `bakeDeckSections`
		// opts out — it waits again, longer, and owns the give-up itself.
		await waitForDiagrams(doc, 4000, { release: releaseDiagrams });
		// A collage or logo wall measures its pictures before it packs, and is hidden meanwhile. Hold
		// the capture for that (capped), then pack what is left with what is known, so no export bakes
		// a list that is still hidden.
		await waitForMeasuring(doc, 4000);
		// A graph chart waits for its fonts before its first draw (Trama's pipeline). A face
		// requested after `fonts.ready` settled can hold that wait past this point, so draw
		// every chart now, as the CLI export does, rather than capture its measuring tiles.
		for (const draw of Object.values(doc.__feybonGraphFlush || {})) {
			try { draw(); } catch (_e) { /* the harness tiles stay up */ }
		}
		if (win?.__feybonFit) win.__feybonFit();
		// "One page per step" (the CLI's `--steps`): every `_build` / `_focusSteps` slide becomes one page per step,
		// each painted at its step and keeping its slide's page number. Expanded HERE, after the deck settled, with the
		// same kernel the CLI runs (lib/core/step-pages.mjs, HARD RULE #1), so every lane below photographs the pages. The
		// runtime in this frame stops re-running once the copies exist (lib/runtime/index.js `stepPagesExpanded`).
		// The counts let a lane stretch what it keys per slide (comments, alt text, notes) across a slide's pages.
		if (steps) stepCounts = expandStepPages(doc.querySelector('.feybon') || doc, applyStepAt);
	} catch (e) {
		dispose();
		throw e;
	}
	return { frame, dispose, stepCounts };
}

/**
 * Stretch a per-slide list across the step pages `createCaptureFrame` made: entry i repeats once per page of slide i,
 * or, with `firstOnly`, rides on the slide's first page and its other pages get `blank`. A list that does not line up
 * with the slides comes back as it was, so a lane that already guards its own length keeps that guard.
 *
 * @template T
 * @param {T[] | null | undefined} list one entry per slide
 * @param {number[] | null | undefined} counts pages per slide, from `createCaptureFrame`
 * @param {{ firstOnly?: boolean, blank?: T | null }} [opts]
 * @returns {(T | null)[] | null | undefined}
 */
export function stretchByStepPages(list, counts, { firstOnly = false, blank = null } = {}) {
	if (!Array.isArray(list) || !Array.isArray(counts) || counts.every((n) => n === 1)) return list;
	if (list.length !== counts.length) return list;
	const out = [];
	counts.forEach((n, i) => {
		out.push(list[i]);
		for (let k = 1; k < n; k++) out.push(firstOnly ? blank : list[i]);
	});
	return out;
}

// Bounded wait for runtime-drawn figures (a Mermaid diagram, a function plot) to finish in
// the capture host, so a figure deck doesn't rasterize mid-draw. Charts are server-rendered
// SVG (already in the html); only the plugin figures stream in async. No-op when absent.
//
// WAITS ON THE PLUGIN HOST'S ONE BARRIER, and names no plugin. Every figure a browser draws
// carries the host's markup (lib/plugins/host-browser.mjs): a plot's placeholder gets
// `data-feybon-settle="pending"` from the ENGINE, and a Mermaid fence's <pre> gets
// `data-feybon-hydrate="mermaid"` + `data-feybon-settle` from the runtime's diagram pass,
// which tags every fence at boot (`wrapFences`) — before this frame's `load`, which the wait
// below follows. So `PENDING_FIGURES` (pending or hydrating, not closed) is the whole question.
// This used to read Mermaid's private `data-mermaid-state` plus an UNTAGGED-fence probe keyed
// on `language-mermaid`, beside the host's selector for plots: two idioms for one barrier.
/**
 * WAIT FOR THE FIGURES, THEN GIVE UP HONESTLY — the give-up is the fix, not the waiting.
 *
 * WHAT GOES WRONG WITHOUT THIS. `mermaid.css` hides the source `<pre>` for every state but
 * `error` and `unavailable`, because a fence on its way to being drawn must not flash its
 * markdown. So when this budget expires with a figure still un-settled, the capture proceeds
 * and bakes a BLANK REGION into the file — permanently, in something the author has already
 * downloaded and may already have sent. That is the #2092 shape.
 *
 * WAITING LONGER WAS TRIED AND IT IS THE WRONG AXIS. The first cut of this change replaced the
 * wall clock with a "no progress for budgetMs" rule under a 5x ceiling, on the theory that a
 * big enough deck on a slow enough machine outruns a fixed constant. Three independent passes
 * took it apart, and the measurements are why it is gone:
 *
 *   · The budget is never reached. Measured in real Chrome at 20x CPU throttle, 40 slides each
 *     holding a 64-node flowchart: 190ms after this function is entered, against 4000. The
 *     reason is structural rather than lucky — `frame.load`, `fonts.ready` and the rAF settle
 *     all run ahead of this loop on the same main thread Mermaid uses, so the script fetch and
 *     parse (seconds, under throttle) are already paid before the first poll.
 *   · On a real deck the rule cannot even fire. A band dispatches its jobs through one
 *     `Promise.allSettled` (lib/runtime/index.js), and almost every deck is one band, so the
 *     pending count goes N -> 0 inside a single 20ms window. From a 120ms poll there is no
 *     intermediate low to record, so the progress rule returned at exactly the same
 *     millisecond as the wall clock it replaced.
 *
 * WHERE THOSE TWO NUMBERS COME FROM, because it bears on how far to trust them: a real-Chrome
 * harness that reproduces this function's GATE SEQUENCE against the shipped runtime and
 * stylesheet — not the Studio's own `srcdoc` capture frame, which it does not exercise. They
 * are strong evidence that waiting longer buys nothing and they are not measurements of the
 * real export surface (HARD RULE #23). What IS measured there is the thing this function now
 * does: `docs/e2e/mermaid-unavailable-export.spec.ts` stalls `mermaid.render` past both budgets,
 * drives the actual Studio webpage export, and reads the fence out of the DOWNLOADED file.
 *   · And it did not fix the blank anyway: when the ceiling fired on a still-finishing deck,
 *     the capture baked the same blank, five times later.
 *
 * SO THE ANSWER IS NOT A BETTER CONSTANT. At the moment this function gives up it knows
 * exactly which figures are un-settled, and it used to throw that away. Releasing them
 * `unavailable` hands the author their own source where a blank would have gone — the same
 * state the runtime writes when a library never arrives, and the same one
 * `test/integration/mermaid/mermaid-unavailable.test.js` pins. It removes the blank on every
 * path, on any machine, with no number to get wrong.
 *
 * @returns the number of figures released as source rather than drawn — 0 when everything drew.
 */
export async function waitForDiagrams(doc, budgetMs = 4000, { release = true } = {}) {
	if (!doc.querySelector(PENDING_FIGURES)) return 0;
	const start = Date.now();
	while (Date.now() - start < budgetMs) {
		if (!doc.querySelector(PENDING_FIGURES)) return 0;
		await new Promise((r) => setTimeout(r, 120));
	}
	// THE BUDGET EXPIRED. Re-read rather than reusing the last poll, which is up to one poll
	// interval stale and may name a figure that has since drawn.
	const stranded = [...doc.querySelectorAll(PENDING_FIGURES)];
	// A CALLER THAT WAITS AGAIN MUST NOT RELEASE HERE. The release is terminal — `unavailable`
	// plus `data-feybon-final` closes every route the runtime has back to this figure — so
	// releasing at anything but the LAST wait before the capture silently shortens the budget to
	// that wait's. `bakeDeckSections` is exactly that case: it builds a capture frame (which
	// waits) and then waits 12000 more on the same document, so a release in the frame would cap
	// the bake at the frame's 4000 and strand a diagram that was still going to draw. Waiting is
	// idempotent; releasing is not.
	if (!release) return stranded.length;
	// The plugin host's own release (one source): `unavailable`, and FINAL — or a late library
	// load, or the runtime's `reclaimReleasedFences`, takes the figure straight back and re-hides
	// it after the capture decided what it was baking. The gap is not theoretical:
	// `bakeDeckSections` releases, then awaits a dynamic import before reading `outerHTML`, and
	// the capture frame shares this thread, so a pass scheduled during the wait lands in that
	// await. A placeholder shows its packed source; a fence drawn from its own code block (a
	// Mermaid <pre>) keeps its highlighted source, which its CSS shows for `unavailable`.
	for (const el of stranded) releaseFigure(el, base64Utf8.fromBase64, true);
	return stranded.length;
}

// A figure that had not drawn when the frame was measured: still pending, or released to its
// source text (`unavailable`) because its library had not arrived. Its slide was measured with
// the source in the diagram's place, so its fit is unknown. On a slow link, a session's first
// diagram can miss the 4 s wait while Mermaid downloads (decision note §11). `error` is not
// here: a parse error draws its error box, which is what the author sees.
const UNDRAWN_FIGURES = '[data-feybon-hydrate]:is([data-feybon-settle="pending"], [data-feybon-settle="hydrating"], [data-feybon-settle="unavailable"])';

/**
 * Measure whether each slide of a rendered deck FITS — the verdict the Studio chat agent's
 * checker returns for its draft (2026-10-05-studio-chat-agent.md). The engine runtime in
 * the frame already decides this: its overflow watcher stamps `.overflow` (the content is
 * taller or wider than the slide), `.clip-marked` (text is cut) and `.illegible` (type fell
 * under the legibility floor) on each `section[data-feybon-slide]`. This reads those
 * classes back after a full sweep — no second measurement to drift from the one the author
 * sees in the preview. A paginated slide's continuation pages are stamped `N.k` and fold
 * into slide N; a page that misfits marks its slide. The numbers are RENDERED sections: a
 * deck that splits one source slide into several (`split:`, focus steps) yields more rows
 * than it has slides, and the caller must not read row N as source slide N.
 *
 * `scope` measures only the slides a turn changed. The frame lays out every slide it is given, and
 * that layout is nearly all of the cost (a 40-slide deck blocked the page for ~2 s at 4x CPU), so
 * the slides outside `scope.only` are handed to the frame as EMPTY sections: each keeps its open
 * tag, its place in the order and its number, and holds nothing to lay out. Their rows come back
 * `skipped`, never as "fits". A deck whose rendered sections do not match `scope.slideCount` (an
 * auto-glossary, a `split:` slide) cannot be addressed by slide number, so it is measured whole.
 *
 * @param {object} render `{ html, css, mode, geom, runtimeUrl, fontCss, dagreUrl }`
 * @param {{ only: number[], slideCount: number }} [scope] 1-based source slides to measure
 * @returns {Promise<{ slide: number, overflows: boolean, clipped: boolean, illegible: boolean, undrawn: boolean, skipped?: boolean }[] | null>}
 *   one row per source slide, or null when the frame held no slides. `undrawn` marks a slide
 *   holding a figure that had not drawn when it was measured: its other flags are not a verdict.
 *   `skipped` marks a slide `scope` left out: it was not measured at all.
 */
export async function measureDeckFit(render, scope) {
	const kept = scope ? await emptyOtherSlides(render, scope.only, scope.slideCount).catch(() => null) : null;
	const { frame, dispose } = await createCaptureFrame(kept ?? render);
	try {
		const doc = frame.contentDocument;
		const win = frame.contentWindow;
		if (!doc) return null;
		// A FULL sweep: the runtime measures only a band around the viewport until its idle
		// backstop runs, and a slide nobody measured carries no class — which would read as fits.
		try { win?.feybonSweep?.sweep?.({ all: true }); } catch (_e) { /* an older runtime: the backstop ran during the settle */ }
		const sections = [...doc.querySelectorAll('section[data-feybon-slide]')];
		if (!sections.length) return null;
		const bySlide = new Map();
		sections.forEach((sec, i) => {
			// A continuation page is stamped `N.k` (auto-split.js); it belongs to slide N.
			const n = Math.floor(Number.parseFloat(sec.getAttribute('data-feybon-slide') ?? '')) || i + 1;
			const row = bySlide.get(n) || { slide: n, overflows: false, clipped: false, illegible: false, undrawn: false };
			row.overflows ||= sec.classList.contains('overflow');
			row.clipped ||= sec.classList.contains('clip-marked');
			row.illegible ||= sec.classList.contains('illegible');
			row.undrawn ||= !!sec.querySelector(UNDRAWN_FIGURES);
			bySlide.set(n, row);
		});
		const rows = [...bySlide.values()].sort((a, b) => a.slide - b.slide);
		if (kept) {
			const only = new Set(scope.only);
			for (const row of rows) if (!only.has(row.slide)) Object.assign(row, { overflows: false, clipped: false, illegible: false, undrawn: false, skipped: true });
		}
		return rows;
	} finally {
		dispose();
	}
}

/** The render with every slide outside `only` emptied, or null when its sections cannot be told
 *  apart by number (the count differs from the deck's slides). */
async function emptyOtherSlides(render, only, slideCount) {
	// Depth-aware, like `slideChannelRecord`.
	const { splitSectionsCore } = await import('../../../playground/authoring-door.js').then((door) => door.loadAuthoring());
	const html = emptySlidesOf(String(render.html || ''), only, slideCount, splitSectionsCore);
	return html === null ? null : { ...render, html };
}

/** Pure half of `emptyOtherSlides`: `html` with every section outside `only` (1-based) emptied, each
 *  keeping its open tag, close tag, number and place; null when the section count is not `slideCount`. */
export function emptySlidesOf(html, only, slideCount, splitSections) {
	const parts = splitSections(html);
	if (parts.filter((p) => p.type === 'section').length !== slideCount) return null;
	const keep = new Set(only);
	let n = 0;
	return parts.map((p) => (p.type !== 'section' ? p.text : keep.has(++n) ? `${p.openTag}${p.inner}${p.close}` : `${p.openTag}${p.close}`)).join('');
}

/**
 * The per-slide four notes (`@note`, `@alt`, `@say`, `@handout`) for a deck, lifted from
 * the ENGINE render.
 *
 * Every capture-frame consumer needs this and none of them can read it out of the frame:
 * `createCaptureFrame` builds through `buildSrcdoc`, which sanitizes, and the sanitizer
 * deletes comment nodes. Split DEPTH-AWARE — the flat "next `</section>`" scan truncates
 * a slide holding a hand-authored `<section>` while leaving the slide COUNT correct, so
 * the loss passes a parity check unnoticed.
 *
 * @param {string} html the engine's rendered deck HTML
 * @returns {Promise<{note: string|null, description: string|null, say: string|null, handout: string|null}[]>}
 */
async function slideChannelRecord(html) {
	const { notesCore, splitSectionsCore } = await import('../../../playground/authoring-door.js').then((door) => door.loadAuthoring());
	const sections = splitSectionsCore(String(html || ''))
		.filter((p) => p.type === 'section')
		.map((p) => `${p.openTag}${p.inner}</section>`);
	return notesCore.slideNoteRecord(sections);
}

// EVERY DRAWN FIGURE OF A PLUGIN THAT BAKES (`figure-baked`) LEAVES IN THE CLI'S SHAPE, built by the plugin's own
// `figure` role (lib/plugins/figures.generated.mjs; spec/FPM.md §4.9): one wrapper holding the baked svg (the
// diagram plugin's `div.mermaid-svg[data-feybon-figure][data-mmd-idx]`), in place of the live pair the browser pass
// draws into (the source `<pre>`, tagged with the host's `data-feybon-hydrate`, and its sibling
// `[data-feybon-figure]`). The pair shipped here until 2026-10-17, and it was the only difference left between the two
// hosts' files for a deck with diagrams (decisions/2026-10-16-player-as-library-audit.md §11.9). The plugin's styles
// style both shapes, so the figure keeps its look. This names no plugin: the table does.
//
// `idx` is the fence's place among ALL of its plugin's fences in the document, drawn or not, in document order: the
// order the CLI's bake walks them (the diagram plugin's shared/render-diagrams.js, `MERMAID_REBAKE_DEFS`), not the
// svg's id number, since the browser pass refuses an over-long fence before it takes a counter value. A figure that did
// not draw keeps its source `<pre>`, as it ships from the CLI, and is already counted as failed; such a deck is not
// byte-identical across hosts in any case.
function bakedPluginFigures(doc) {
	for (const plugin of STUDIO_FIGURES) {
		const fences = [...doc.querySelectorAll('pre[data-feybon-hydrate]')].filter((pre) => pre.getAttribute('data-feybon-hydrate') === plugin.plugin);
		fences.forEach((pre, idx) => {
			if (pre.getAttribute('data-feybon-settle') !== 'rendered') return;
			const fig = pre.nextElementSibling;
			if (fig?.getAttribute('data-feybon-figure') !== plugin.plugin) return;
			const svg = fig.querySelector(':scope > svg');
			if (!svg) return;
			const holder = doc.createElement('div');
			holder.innerHTML = `${plugin.openTag({ source: pre.textContent || '', idx })}</div>`;
			const wrap = holder.firstElementChild;
			if (!wrap) return;
			wrap.append(svg);
			pre.replaceWith(wrap);
			fig.remove();
		});
	}
}

/** Each baking plugin's `figure`, by plugin name: the figure marker's value. */
const FIGURE_OF = new Map(STUDIO_FIGURES.map((f) => [f.plugin, f]));

/** Each top-level slide's `style` attribute as the engine wrote it (null when it has none), in
 *  order, read with the depth-aware section walker so a `<section>` nested in a slide is not a slide. */
async function slideOpenAttrs(html) {
	// No slide, nothing to restore, and no reason to load the authoring bundle for it.
	if (!/<section\b/i.test(String(html || ''))) return [];
	const { splitSectionsCore } = await import('../../../playground/authoring-door.js').then((door) => door.loadAuthoring());
	return splitSectionsCore(String(html || ''))
		.filter((p) => p.type === 'section')
		.map((p) => {
			const el = new DOMParser().parseFromString(`${p.openTag}</section>`, 'text/html').body.firstElementChild;
			return el ? [...el.attributes].map((a) => [a.name, a.value]) : [];
		});
}

// Inline styles the in-iframe FIT agent writes onto every section to scale the preview
// to its pane (deck-preview.js fitAgent) — transient chrome, not deck markup, so they
// must not be serialized into an exported artifact.
const FIT_INLINE_PROPS = ['transform', 'transform-origin', 'margin-bottom', 'visibility', 'content-visibility'];

/**
 * Wait for the frame's measuring lists (`collage`, `logo-wall`: lib/core/measure-kit.js) to pack, for at
 * most `ms`, then finish any still measuring with the shapes known so far. A list the runtime left
 * `measuring` is hidden by the layout's CSS and, in the webpage export (which strips the runtime),
 * would stay hidden for good. Returns whether it all packed before the cap.
 * @param {Document} doc the capture frame's document
 * @param {number} [ms]
 * @returns {Promise<boolean>}
 */
export async function waitForMeasuring(doc, ms = 4000) {
	const reg = doc?.__feybonMeasure;
	if (!reg) return true;
	const packed = await reg.idle(ms);
	if (!packed) reg.settle();
	return packed;
}

/** Backstop for a frame whose runtime never reported (an older bundle): a list still `measuring` becomes
 *  the unpacked grid, never hidden. Returns how many it moved. */
export function unhideMeasuringLists(doc) {
	let n = 0;
	for (const attr of ['data-collage', 'data-logo-wall']) {
		for (const el of doc.querySelectorAll(`[${attr}="measuring"]`)) {
			el.setAttribute(attr, 'fallback');
			n++;
		}
	}
	return n;
}

/**
 * Bake the deck's RUNTIME-rendered content into static markup, and return one HTML
 * string per slide.
 *
 * The engine's own render is static HTML: a ```mermaid fence comes out as
 * `<pre><code class="language-mermaid">`, and the runtime-inflated components
 * (state-chart, function-plot) come out as inert scripts. On the CLI both are
 * resolved before the player is assembled — `mmdc` substitutes an inline SVG for the
 * fence, and the emulator serializes the DOM after the browser has run the inflaters
 * ("Bake the player's DOM", feybon.js). The Studio had no equivalent step,
 * so its webpage export shipped the raw fence: the player strips every script, so the
 * diagram could never render afterwards, and Read·Article projected the fence as a
 * code block — a wall of Mermaid source where the diagram belonged.
 *
 * This is that step, browser-side: mount the deck in the shared capture frame (which
 * already loads the runtime + our vendored Mermaid and settles fonts/layout), wait for
 * the diagrams, then read the settled sections back out. Charts need no special case —
 * the SVG-family ones are already SVG in the render, and the runtime-inflated ones are
 * inflated in this same frame.
 *
 * Returns null when the frame yields nothing usable, so the caller can fall back to
 * the static render rather than fail an export over an optimization.
 *
 * `freezeTokens` decides what happens to a paint the flatten leaves as `var(--token)`.
 * OFF (the default, and what every export path wants): the reference survives, so the
 * host that ships the deck CSS re-themes the diagram when its dark/light toggle moves.
 * ON: the token's resolved value is written onto the SVG root as an inline custom
 * property, so the diagram carries its own palette into a host that has no deck
 * stylesheet. The Studio's Read-Article pane is exactly that host — its own stylesheet
 * defines none of the deck's tokens, so an unfrozen diagram lands there with every paint
 * falling to the SVG initial, which for `fill` is BLACK. It is opt-in and not the default
 * because freezing pins the diagram to the export-time scheme, which is the one thing the
 * player's toggle must not lose. Same collection, same reason and same shape as
 * the chart bake the capture exports ran until 2026-11-12 (it lives on here, where a host has no stylesheet).
 *
 * @param {object} render `{ html, css, mode, geom, runtimeUrl, fontCss, dagreUrl }`
 * @param {{ freezeTokens?: boolean }} [opts]
 * @returns {Promise<{ sections: string[], diagrams: number, failed: number } | null>}
 */
export async function bakeDeckSections(render, { freezeTokens = false, playerBake = false } = {}) {
	const authoredAttrs = await slideOpenAttrs(render.html);
	// `playerBake`: the Studio's Webpage export, whose file must be the CLI's `--player` bytes
	// (decisions/2026-10-16-player-as-library-audit.md §11.9). It frames one to one and writes
	// `playerBake: true` into the frame's settings block, which the browser Mermaid pass reads as
	// "draw as the CLI draws". Read·Article's live view bakes too, and keeps the preview's frame and
	// diagram config: the caller decides, never the bake.
	const frameRender = playerBake ? { ...render, framePadding: 0, playerBake: true } : render;
	const { frame, dispose } = await createCaptureFrame(frameRender, { releaseDiagrams: false });
	try {
		const doc = frame.contentDocument;
		if (!doc) return null;
		// A longer budget than the rasterizers': this is a one-shot export step whose whole
		// job is the diagram, and shipping the fence is a permanent defect in a frozen file
		// (a raster that lands a frame early is merely a stale pixel). The frame above already
		// waited 4000 WITHOUT releasing, so a diagram has 16000 in total here and the give-up
		// below is the first and only one.
		//
		// The wait is unchanged; what changed is what happens when it expires. Anything still
		// un-settled is released to `unavailable`, so the slide carries the author's source
		// instead of a blank — see `waitForDiagrams`. Its return value is deliberately dropped
		// here: the `failed` tally below already counts every fence that is not `rendered`, and
		// `share-export.ts` already turns that into "N figure(s) ship as source, not as
		// drawings" for the author. A second channel would report the same fences twice.
		await waitForDiagrams(doc, 12000);
		// The one await after the wait, BEFORE anything touches the frame: `finishBake` below is a
		// plain function, so the frame's live runtime cannot interleave with it. Its observers queue
		// on a mutation, and an `await` in the middle let one land part-way through — under load it
		// re-minted the `reader` level's stripped `illegible-tab` berths and re-stamped size props
		// between the restore and the read.
		const { bakeSvg } = await import('../../../playground/standalone-svg.generated.js');
		return finishBake(doc, { authoredAttrs, bakeSvg, win: frame.contentWindow, freezeTokens, playerBake, overflowMarker: render.overflowMarker });
	} finally {
		dispose();
	}
}

/**
 * Everything the bake does once the diagrams have drawn, SYNCHRONOUSLY. Not `async` on purpose: an
 * `await` in here is a syntax error, which is what holds the no-interleave rule above (a comment
 * alone did not).
 */
function finishBake(doc, { authoredAttrs, bakeSvg, win, freezeTokens, playerBake, overflowMarker }) {
	// The level's strip, the same function the CLI runs before it takes its player DOM.
	if (overflowMarker) stripMarkerForLevel(resolveOverflowMarker(overflowMarker), doc);
	unhideMeasuringLists(doc);
	const sections = [...doc.querySelectorAll('.feybon > section')];
	if (!sections.length) return null;
	// Counted BEFORE `bakedPluginFigures` swaps each drawn pair for the baked figure,
	// while the source `<pre>` still carries the settle state. Every runtime-drawn figure, whichever
	// plugin drew it, is `rendered` or it ships as source.
	let diagrams = 0;
	let failed = 0;
	for (const fig of doc.querySelectorAll('.feybon > section [data-feybon-hydrate][data-feybon-settle]')) {
		if (fig.getAttribute('data-feybon-settle') === 'rendered') diagrams++;
		else failed++;
	}
	// The baked shape BEFORE the bake measures, for the player: the bake turns each HTML label into
	// SVG text at the position it measures on the live svg, which lays out under its wrapper's CSS.
	if (playerBake) bakedPluginFigures(doc);
	// EACH SLIDE'S `style` BACK TO THE ENGINE'S, before the bake measures. Every inline style the
	// frame wrote onto a slide is frame chrome — the FIT agent's transform, the runtime's
	// `--_sec-1cqi` size stamps — and none of it belongs in a file.
	//
	// `style` ONLY, not the whole opening tag, and that was measured: restoring every attribute
	// broke all 10 decks of a parity run, because the CLI's export page runs an overflow watcher
	// of its own (feybon.js `check`) that stamps `data-feybon-overflow-marker` and the overflow
	// classes on each slide, exactly as the runtime's does here. Those stamps are content both files
	// carry. A runtime stamp only the Studio writes is still possible; the two-host spec
	// (docs/e2e/player-host-parity.spec.ts) is what catches one. Restored BEFORE measuring because the bake
	// turns HTML labels into SVG text at positions measured in screen space, and the fit agent's
	// transform leaked float noise into every one (`y="9.99996…"` against the CLI's
	// `y="10.00005…"`). A frame holding another slide count than its render falls back to removing
	// the FIT props.
	// The player only. Read·Article keeps main's behavior: it needs no CLI parity, so its frame's
	// stamps stay until the bake is done and only the FIT props go, after it (below).
	const restore = playerBake && authoredAttrs && authoredAttrs.length === sections.length;
	if (playerBake && !restore) console.warn(`[deck-export] the bake frame holds ${sections.length} slides for a ${authoredAttrs?.length ?? 0}-slide render; slide attributes are cleaned, not restored.`);
	const dropFitProps = (sec) => {
		for (const prop of FIT_INLINE_PROPS) sec.style.removeProperty(prop);
		if (!sec.getAttribute('style')) sec.removeAttribute('style');
	};
	if (playerBake) {
		sections.forEach((sec, i) => {
			if (!restore) {
				dropFitProps(sec);
				return;
			}
			const style = authoredAttrs[i].find(([name]) => name === 'style');
			if (style) sec.setAttribute('style', style[1]);
			else sec.removeAttribute('style');
		});
	}
	// …and the layout passes the CLI bakes into its page put back, by the same ordered list it injects
	// (lib/core/export-layout-passes.js; feybon.js `equalizeCardTagsInPage`): the card-tag equalizer, the split cover's
	// lift and the split run's shared placement. Each writes a measured LAYOUT input onto a section (`--card-tag-block`,
	// `--run-offset`, `--run-pad`), not frame chrome, and the restore above dropped them with the rest. Run after the
	// restore, so they write the properties the way the CLI's page does. Running only the equalizer left every split
	// page without its run placement, and the Studio's file differed from the CLI's on each split deck.
	if (playerBake) runExportLayoutPasses(doc);
	// Bake each drawn figure's svg into a SELF-STYLED one with native <text> labels. The player
	// sanitizes its slide DOM and that sanitizer bars both things a Mermaid svg leans on — its own
	// injected `<style>` (all of mermaid's type + paint) and `<foreignObject>` (EVERY label: HTML
	// smuggled into the SVG namespace, the mXSS shape we keep shut). Unbaked, the diagram arrives as
	// shapes and arrows with no words. Mutating in place is safe: this frame is a throwaway.
	//
	// CHARTS are deliberately left alone — token-driven, driven by the deck CSS the player ships, and
	// freezing their computed colors would pin them to the export-time scheme, killing the player's
	// dark/light toggle and Read·Article's `figure.chart-frame` recolor. Mermaid bakes its colors at
	// render time anyway.
	//
	// The host's figure marker (plugin-system phase D), written by every drawn plugin's runtime pass
	// and bake alike — never a plugin's own output class.
	const svgs = doc.querySelectorAll('[data-feybon-figure] > svg');
	// A BAKING PLUGIN'S ROOT IS FINISHED THE WAY THE CLI'S BAKE FINISHES IT, for the player: its `figure.finishRoot`
	// (the diagram plugin's worker sets the root's background, which re-writes the root's whole `style`, and declares
	// the xlink namespace; both ride into the CLI's file).
	if (playerBake) {
		for (const svg of svgs) FIGURE_OF.get(svg.parentElement?.getAttribute('data-feybon-figure') ?? '')?.finishRoot?.(svg);
	}
	// COUNTED, not swallowed. An un-flattenable diagram keeps its `<foreignObject>`, the player's
	// sanitizer strips it, and the diagram ships as shapes with no words — exactly the defect this
	// bake exists to prevent.
	let unbaked = 0;
	for (const svg of svgs) {
		try {
			svg.replaceWith(bakeSvg(svg, win, { foreignObjectLabels: 'text', freezeTokens }));
		} catch {
			unbaked++;
		}
	}
	if (unbaked) console.warn(`[deck-export] ${unbaked}/${svgs.length} diagram(s) could not be baked; they will ship without labels.`);
	if (!playerBake) sections.forEach(dropFitProps);
	// Runtime BOOKKEEPING is not deck content: `data-feybon-image-text` is the image-text fold's
	// "decided already" mark (lib/core/bg-image.js), written by a DOM pass the CLI's page does not
	// run, so it shipped in the Studio's file alone (§11.9).
	for (const sec of sections) sec.removeAttribute('data-feybon-image-text');
	return { sections: sections.map((sec) => sec.outerHTML), diagrams, failed };
}

/** The capture frame's font sheet, as its own loader so the Studio's idle warm-up can fetch it
 *  (`article-projection.ts` › warmArticleProjection) without running a capture. */
export const loadFontEmbed = () => import('../../../playground/font-embed.js');

// Everything the export will draw, for the emoji slice picker: the text, and what pseudo-elements draw through `content:`,
// which `textContent` never holds (an emoji set only there lost its slice and drew in a fallback face).
// The icon glyphs too: each is a `::before` drawn from `data-glyph` (lib/plugins/icons/icons.inline.js), so it is in no text node,
// and the font supply needs to see it to carry the Feybon Icons faces (playground/font-embed.js).
// The glyphs the camera will draw: an `icon-svg` slide draws its icons' <svg> instead (icons.styles.css).
const glyphTextOf = (doc) =>
	[...(doc?.body?.querySelectorAll('[data-glyph]') || [])]
		.filter((el) => !el.closest('section.icon-svg'))
		.map((el) => el.getAttribute('data-glyph') || '')
		.join('');
const deckTextOf = (doc) => `${doc?.body?.textContent || ''}\n${pseudoContentText(doc?.body)}\n${glyphTextOf(doc)}`;

async function sectionsOf(frame, fonts, { iconShapes = false, only } = {}) {
	const doc = frame?.contentDocument;
	if (!doc) throw new Error('Preview not ready yet.');
	clearDataUriMemo();
	// The PNG workers load while the fonts and the first slide are prepared.
	sharedPictureEncoder().warm();
	const sections = doc.querySelectorAll('.feybon>section');
	if (!sections.length) throw new Error('Nothing to export yet.');
	// First, so the font sheet below counts only the glyphs a slide still draws (glyphTextOf skips an icon-svg slide).
	// `font-embedding: system-emoji`: the camera leaves the emoji font out of every picture it draws (lib/core/slide-camera.mjs), as the command line does.
	// Icons too: no machine has our icon font, so under `system` the page shows each icon's <svg> instead (lib/plugins/icons/icons.styles.css;
	// engineering/decisions/2026-11-01-icon-font.md § 3.4), as the command line does.
	// The Studio scopes the engine's CSS to each slide (`:root` becomes `article.feybon > :where(section)`), so the switch
	// is the slide's own `icon-svg` class, the one `icon: svg` stamps, rather than the command line's attribute on <html>.
	// An editable PowerPoint or LibreOffice always draws its icons as native shapes:
	// the slides show each icon's <svg>, which Calco lifts as one outline shape (lib/core/office-icons.js), as the command line does.
	if (fontPolicyCore.resolveFontPolicy(fonts).emoji === 'system') {
		doc.documentElement.setAttribute('data-feybon-omit-fonts', emojiFacesCore.EMOJI_FAMILY);
		for (const s of sections) s.classList.add('icon-svg');
	} else {
		doc.documentElement.removeAttribute('data-feybon-omit-fonts');
		if (iconShapes) for (const s of sections) s.classList.add('icon-svg');
	}
	// Build the data-URI font sheet once, inject it into the preview doc, and wait
	// for every face — so off-screen slides (forced visible mid-loop) rasterize
	// with their fonts already resolved instead of racing the lazy loader.
	// Lazy-imported (its bundled .woff2 imports are not Node-loadable, so the pure
	// markdown kernels above stay unit-testable) — same split as jspdf and Calco's writers.
	const { buildFontEmbedCss, buildFamilyFontCss, ensureFontsLoaded, ICON_FACES, isVendoredFontUrl } = await loadFontEmbed();
	// ONE SLIDE'S FONTS, for a caller that shoots one section (`rasterizeSlidePreview`, the chat's `render_slide`): only
	// the faces that slide draws, its icon faces and emoji slices, by the slide map's own rules (pool-capture.ts
	// `facesOf` / `slideTextOf`, font-embed.js `buildFamilyFontCss`), and only those are waited for. The whole block
	// fetched and loaded every vendored face, 130 woff2 for one title slide, which pushed a loaded render past its 15 s
	// budget (draft-fit.ts). A face that cannot be had falls through to the whole block, so the look is never drawn in a
	// fallback face. Every export leaves `only` unset and takes the path below, unchanged.
	const one = only === undefined ? null : sections[only];
	if (one) {
		const [{ facesOf, slideTextOf }, { pseudoContentText }] = await Promise.all([import('../pool-capture'), import('../../../../../lib/core/slide-camera.mjs')]);
		const faces = facesOf(one);
		const css = await buildFamilyFontCss(faces, slideTextOf(one, pseudoContentText)).catch(() => null);
		if (css !== null) {
			await ensureFontsLoaded(doc, css, [...faces, ...ICON_FACES.filter((f) => css.includes(f.family))]);
			// `vendored`: which font addresses are files we ship, so the camera may leave out the page's other weights of the
			// families this sheet carries, and never an author's own file (`rasterizeSlidePreview`, `withoutHostFamilies`).
			return { sections, fontEmbedCSS: css, vendored: (url) => isVendoredFontUrl(url, doc.baseURI) };
		}
	}
	const fontEmbedCSS = await buildFontEmbedCss(deckTextOf(doc), fonts);
	await ensureFontsLoaded(doc, fontEmbedCSS);
	return { sections, fontEmbedCSS };
}

// No chart bake here. The capture exports used to run `flattenChartSvgs` before every shot: html-to-image copied
// computed styles onto HTML elements only, so a chart <svg> reached it without its stylesheet (black fills, a rescaled
// root). The slide camera (lib/core/slide-camera.mjs, 2026-10-25) draws each slide WITH the page's stylesheet, so the
// bake had nothing left to fix and cost a style pass over every chart: 11 s of a WebKit print of a nine-heatmap deck.
// Retired 2026-11-12 (PR #3148's follow-up p1, owner's D2): all 28 chart kinds compared with and without it in print,
// PDF, PowerPoint and images, Chromium and WebKit, light and dark, differ only in anti-aliased edges.

// The slide's true box (px) from its own layout, NOT a hardcoded 1280×720 — a
// `size: 4K` deck lays out a 3840×2160 section, and capturing it at 1280 cropped
// the export to the top-left ninth. `offsetWidth/Height` are the untransformed
// layout box (the FIT scale doesn't affect them); HD is the fallback.
function slideGeom(section) {
	const w = section?.offsetWidth || 1280;
	const h = section?.offsetHeight || 720;
	return { w, h };
}

// Open BOTH preview-performance gates on a slide for the duration of a capture,
// returning a thunk that restores the prior inline values.
//
// The filmstrip preview is deliberately lazy: off-screen slides get
// `content-visibility:auto` (subtree rendering skipped) and the whole `.feybon`
// starts `visibility:hidden`, revealed by the in-iframe FIT agent only once the
// preview has a non-zero width — i.e. once it has actually been SHOWN. Neither
// NOTE (2026-10-25): every comment from here to `shootSection` that names html-to-image describes the camera this module
// used before the shared slide camera (lib/core/slide-camera.mjs). The mechanisms they describe (computed-style copying, the
// font-size floor, the ribbon and border-image repaints, a clone with no ancestors) no longer apply: the camera lays the slide
// out with the page's own stylesheet. They stay as the record of why each fixup below exists; the fixups still serve the
// camera where they act on the LIVE section (visibility, web references, corners, the export face).
// state survives an export: html-to-image clones the section and copies its
// COMPUTED styles, so a skipped or hidden slide rasterizes to a blank page. That
// is exactly what happens when you export straight from the Drawing Board's Edit
// tab on a phone — the preview pane is `display:none`, FIT never runs, every
// section inherits `visibility:hidden`, and every exported page comes out blank
// (visiting Preview once is the user-visible workaround). Force both gates open
// for the capture so an export never depends on whether the preview was shown.
// DOM-only + pure (no html-to-image) → unit-tested directly under jsdom.
export function forceSectionVisibleForCapture(section) {
	const prev = {
		contentVisibility: section.style.contentVisibility,
		visibility: section.style.visibility,
	};
	section.style.contentVisibility = 'visible';
	section.style.visibility = 'visible';
	return function restore() {
		section.style.contentVisibility = prev.contentVisibility;
		section.style.visibility = prev.visibility;
	};
}

// Apply every capture-time fixup a slide needs (spectrum-ribbon repaint, opaque
// finish face, lazy-render gates forced open), run `capture(width, height,
// pixelRatio)`, and restore — shared by the PNG (PPTX) and canvas (PDF worker)
// rasterizers so the fixups can never drift apart.
// ─── Web images at the capture (trio follow-up 11) ──────────────────────────────────────
// The capture frame carries the web-image policy, and the policy is what stops a request. Measured in Chromium, WebKit
// and Firefox (security spine note, "The export's web sweep, measured"): the frame asks for a theme's web picture when it
// first lays the slide out, before any export code runs, and resolving its style again asks again, so a sweep that must
// read a value before it replaces it cannot stop a load in any of the three. The camera (lib/core/slide-camera.mjs)
// requests no web address itself: it draws the slide as an SVG image, which loads no subresource, and inlines only what
// `studioDataUri` reads (same-origin, `blob:`, `data:`). What this sweep owns is the DRAWING: right before the shot it
// sets every web reference outside the deck's allow-list, in the properties below, to the hatch (`background-image`),
// `auto` (`cursor`) or `none` (the rest), and puts each back afterwards. It reads no other property on purpose:
// a sweep stops no request, and the guard on the policy for `-webkit-box-reflect`, `mask-border-source`, SVG paint and
// the rest is docs/e2e/export-missing-image.spec.ts.
// (This block used to say html-to-image ran in the PARENT page and re-downloaded every `url()`; that camera is gone.)

/** The allowed web origins of each capture frame's document (set by createCaptureFrame). */
const CAPTURE_WEB_ORIGINS = new WeakMap();

/**
 * Whether `url` is a web address the capture frame refuses on purpose: its origin is not on the frame's allow-list (no
 * list, no web origin). Such a picture is drawn as the placeholder, not lost, so the export never counts it as missing.
 */
export function refusedWebAddress(doc, url) {
	const origin = remoteRef.webOrigin(url);
	return !!origin && !(CAPTURE_WEB_ORIGINS.get(doc) || []).includes(origin);
}

/** Record the web origins a capture frame's document may load (the deck's allow-list plus the site's own origin). */
export function allowCaptureWebOrigins(doc, origins) {
	CAPTURE_WEB_ORIGINS.set(doc, origins);
}

const WEB_URL_PROPS = ['background-image', 'mask-image', '-webkit-mask-image', 'border-image-source', 'list-style-image', 'cursor', 'content', 'filter', 'shape-outside'];
const WEB_HATCH = 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--text-muted) 22%, transparent) 0 1px, transparent 1px 10px)';

/**
 * The `url(…)` spans of a computed value, read with the renderer's CSS reader (security spine; followups.d/3022), so the
 * export reads a `url(` where the browser does: a `url(` written inside a `content` string is text, not a picture.
 * @param {string} value
 * @returns {Array<{ from: number, to: number, value: string }>}
 */
export function computedUrlSpans(value) {
	if (!value || value.indexOf('(') === -1) return [];
	return remoteRef.cssRefSpans(value).filter((sp) => sp.kind === 'url' && !sp.selector);
}

/** A computed value with every web `url()` outside `allowed` replaced; null when there is none. */
export function valueWithoutWebUrls(value, allowed, replacement) {
	let out = '';
	let at = 0;
	for (const sp of computedUrlSpans(value)) {
		const origin = remoteRef.webOrigin(sp.value.trim());
		if (!origin || allowed.has(origin)) continue;
		out += value.slice(at, sp.from) + replacement;
		at = sp.to;
	}
	return at ? out + value.slice(at) : null;
}

/**
 * Swap, in place, every web reference under `section` that the deck has not allowed, and return
 * the function that puts them back. Reads computed styles (the element's own and its ::before and
 * ::after, which html-to-image clones too) and the fetching attributes of images and media.
 */
export function sweepWebRefsForCapture(section) {
	const doc = section?.ownerDocument;
	const win = doc?.defaultView;
	if (!doc || !win || typeof section.querySelectorAll !== 'function') return () => {};
	const allowed = new Set(CAPTURE_WEB_ORIGINS.get(doc) || []);
	const undo = [];
	const pseudoRules = [];
	let n = 0;
	for (const el of [section, ...section.querySelectorAll('*')]) {
		const cs = win.getComputedStyle(el);
		for (const prop of WEB_URL_PROPS) {
			const next = valueWithoutWebUrls(cs.getPropertyValue(prop), allowed, prop === 'background-image' || prop.endsWith('mask-image') ? WEB_HATCH : 'none');
			if (next === null) continue;
			const prevValue = el.style.getPropertyValue(prop);
			const prevPriority = el.style.getPropertyPriority(prop);
			el.style.setProperty(prop, prop === 'background-image' ? next : prop === 'cursor' ? 'auto' : 'none', 'important');
			undo.push(() => el.style.setProperty(prop, prevValue, prevPriority));
		}
		for (const pseudo of ['::before', '::after']) {
			let ps;
			try {
				ps = win.getComputedStyle(el, pseudo);
			} catch {
				continue; // a DOM without pseudo-element styles (jsdom) has nothing to clone either
			}
			const decls = [];
			for (const prop of WEB_URL_PROPS) {
				const next = valueWithoutWebUrls(ps.getPropertyValue(prop), allowed, WEB_HATCH);
				if (next !== null) decls.push(`${prop}:${prop === 'background-image' ? next : prop === 'cursor' ? 'auto' : 'none'} !important`);
			}
			if (!decls.length) continue;
			const key = `w${n++}`;
			const prevKey = el.getAttribute('data-feybon-web-sweep');
			el.setAttribute('data-feybon-web-sweep', key);
			pseudoRules.push(`[data-feybon-web-sweep="${key}"]${pseudo}{${decls.join(';')}}`);
			undo.push(() => (prevKey === null ? el.removeAttribute('data-feybon-web-sweep') : el.setAttribute('data-feybon-web-sweep', prevKey)));
		}
		// The media elements and the attributes on them that fetch, from the spine's policy table (lib/core/content-policy.js).
		// `href` fetches only on SVG `<image>`.
		const tag = el.localName;
		if (!contentPolicy.WEB_MEDIA.has(tag)) continue;
		for (const name of contentPolicy.MEDIA_FETCH_ATTRS) {
			if (name.endsWith('href') && tag !== 'image') continue;
			const value = el.getAttribute(name);
			if (value == null) continue;
			const targets = name.endsWith('srcset') ? value.split(',').map((c) => c.trim().split(/\s+/)[0]) : [value];
			if (!targets.some((t) => { const o = remoteRef.webOrigin(t); return o && !allowed.has(o); })) continue;
			if (name.endsWith('srcset') || (tag !== 'img' && tag !== 'image' && name === 'src')) el.removeAttribute(name);
			else el.setAttribute(name, remoteRef.WEB_IMAGE_PLACEHOLDER);
			undo.push(() => el.setAttribute(name, value));
		}
	}
	let style = null;
	if (pseudoRules.length) {
		style = doc.createElement('style');
		style.textContent = pseudoRules.join('\n');
		doc.head.appendChild(style);
	}
	return () => {
		style?.remove();
		for (const u of undo.reverse()) u();
	};
}

export async function withCaptureFixups(section, capture, pixelRatioOverride, cornerTarget, face = 'export') {
	// No ribbon repaint: html-to-image mis-drew the spectrum ribbon's border-image, and this function used to repaint it as a
	// background strip. The shared camera (lib/core/slide-camera.mjs) lays the slide out natively, so the ribbon draws as it
	// does on screen, and the CLI takes the same picture.
	// Force the finish OPAQUE (export-safe) face for the raster. A finish shows its
	// RICH screen face by default — directional alpha fades the browser composites
	// fine, but html-to-image can mis-serialize (color-mix / fade-to-transparent), and
	// the rich face isn't PDF/PPTX-clean anyway. `.feybon-exporting` flips every
	// finish slot to its opaque mirror (base.finish.css). It must sit ON the section:
	// html-to-image clones the section + its descendants only (NOT its ancestors), so
	// a root-only class would be dropped in the clone. Removed in the finally.
	const hadExporting = section.classList.contains('feybon-exporting');
	if (!hadExporting && face === 'export') section.classList.add('feybon-exporting');
	// SQUARE THE CORNER when this target cannot hold it. A rounded corner is a HOLE —
	// the slide stops painting and whatever is behind shows through — so it only reads
	// as a corner in an artifact that can carry "nothing". A `.pdf` page is paper; a
	// `.pptx` image sits on the RECIPIENT's slide background (neither exporter writes
	// `<p:bg>`), so the corner color would be a property of their template; `jpeg` has
	// no alpha channel at all. Those three square. png/webp keep the real hole.
	//
	// This EVICTS the token rather than undoing the clip. The predecessor of this line
	// was a `borderRadius: '0'` in captureOptions, which flattened nothing: `clip-path`
	// does the actual rounding (a border-image will not honor border-radius, which is
	// why the register uses clip-path at all) and `border-radius` only rides along for
	// consumers to read back. Naming one and not the other is how the Studio shipped
	// transparent corners into PPTX while the CLI baked white into the same deck.
	// Capability table + per-format measurements: lib/core/corner-export-capability.mjs.
	//
	// TWO properties carry a corner into the clone and BOTH have to be handled, which is
	// the trap the previous code fell into from the other side:
	//   · `clip-path`  — the deck's real corner, from `section.slide-corners-rounded`. Evicting
	//                    the token is what clears it; resetting border-radius does not.
	//   · `border-radius` — html-to-image DOES honor this when it inlines computed style,
	//                    and `section.slide-corners-rounded` sets it alongside the clip. The
	//                    capture frame's own chrome once added a 6px of its own on every
	//                    section (deck-preview.js); it no longer does — the preview frames
	//                    slides with the shared slide frame on `.feybon`, which a capture
	//                    of one section never paints (lib/core/slide-frame.mjs). The zero
	//                    below is now a guard, not a fix. A bare `borderRadius:'0'` in
	//                    captureOptions could never clear the real clip, which is how the
	//                    Studio once shipped transparent PPTX corners while the CLI baked
	//                    white.
	// So: evict the token, and zero the radius unless this is a corner we are KEEPING.
	const wantsRound = section.classList.contains('slide-corners-rounded');
	const keepRound = wantsRound && cornerSurvivesExport(cornerTarget);
	const hadRounded = wantsRound && !keepRound;
	const prevRadius = section.style.borderRadius;
	// The mutation itself is INSIDE the try below, not here — belt-and-braces, so every
	// state this function changes is unwound by one `finally` rather than some of it
	// depending on where a throw lands.
	//
	// It is NOT protecting the live preview, and an earlier version of this comment
	// claimed it was. `section` always comes from `sectionsOf(frame)`, and every frame is
	// the disposable offscreen iframe `createCaptureFrame` builds, which every caller
	// tears down in its own `finally`. A throw takes the whole frame with it, so there is
	// no node left behind to be seen and no later export that could read a stripped
	// `slide-corners-rounded` and square a rounded deck. That failure mode cannot happen here.
	let restoreVisibility = () => {};
	let restoreWeb = () => {};
	let w = 0;
	let h = 0;
	// Cap the device-pixel multiplier so a 4K box (3840) rasterizes near its
	// native 3840 rather than a 7680 canvas that risks an OOM in the browser;
	// HD keeps the 2× retina capture it always had. The image-set export passes an
	// explicit ratio (its size preset / thumbnail scale, already OOM-capped by the
	// shared kernel), which wins over this default.
	try {
		if (hadRounded) section.classList.remove('slide-corners-rounded');
		if (!keepRound) section.style.borderRadius = '0';
		// The engine's slide EDGE (a host keyline, base.modifiers.css) is screen chrome: an
		// exported artifact never carries it, whatever the capture frame's host scale said.
		section.style.setProperty('--slide-edge-k', '0');
		// Defeat the preview's lazy-render gates (content-visibility virtualization +
		// the `.feybon` visibility reveal) so html-to-image rasterizes a laid-out,
		// painted slide even when the preview was never shown (phone Edit-tab export).
		restoreVisibility = forceSectionVisibleForCapture(section);
		// Last, so it sees the section's final computed style (the ribbon repaint above included).
		restoreWeb = sweepWebRefsForCapture(section);
		({ w, h } = slideGeom(section));
		const pixelRatio = pixelRatioOverride != null ? pixelRatioOverride : (w > 2048 ? 1 : 2);
		return await capture(w, h, pixelRatio);
	} finally {
		restoreWeb();
		restoreVisibility();
		if (!hadExporting) section.classList.remove('feybon-exporting');
		if (hadRounded) section.classList.add('slide-corners-rounded');
		if (!keepRound) section.style.borderRadius = prevRadius;
		section.style.removeProperty('--slide-edge-k');
	}
}

// The html-to-image options shared by both capture flavors. transform:none
// undoes the live FIT scale; no backgroundColor (see header).
//
// `onImageErrorHandler` is what keeps ONE BAD PATH from costing the whole export.
// html-to-image fetches every embedded image itself; when a fetch fails it hands the
// clone an empty `src`, the clone's `onerror` fires, and WITHOUT this option that
// rejects — so a deck with a 404 logo produced no PDF at all, only a message. The
// handler resolves instead: the image is simply absent from the page, and the run
// records the failure so the author is told rather than shipping a hole they did not
// see. (A missing picture in a file you have beats a file you do not.)
// The properties html-to-image copies onto its clone: the browser's list plus the counter
// properties, which Chrome leaves out (every `counter()` exported as 0). One shared list for
// every capture on the page: lib/core/capture-style-properties.mjs.
export { captureStyleProperties };

/**
 * How an export photographs its slides in this browser. WebKit (Safari, every iPhone browser) keeps or takes more memory with any
 * of these on, so it has none of them, and works as it did before them (#4597, 40 slides, MB after a low-memory warning):
 *   ownRules    a slide carries only its own rules. WebKit keeps something for every new stylesheet: 26 to 59 more than with one sheet.
 *   sharedShot  a thumbnail is drawn from its slide's own shot, not in a second round of small shots at the end: about 50 more.
 *   freeEarly   an image set's canvases are emptied once used. Firefox gives that memory back at once;
 *               in WebKit an image set then took about 80 more at its peak. PowerPoint's canvases are emptied everywhere: 100 less.
 */
export const shotPlan = (webkit = isWebKit()) => ({ ownRules: !webkit, sharedShot: !webkit, freeEarly: !webkit });

// THE SHARED CAMERA (lib/core/slide-camera.mjs): the one way a slide becomes a picture, the CLI's too. It lays the slide
// out again with the page's own stylesheet instead of copying computed styles, so there is no style to drift: against a
// native Chrome screenshot, at most 0.0065% of pixels differ by more than 8 levels (html-to-image: 4.3% on average).
// `face` is 'export' for the PDF's photo layer and 'screen' for the picture formats (PowerPoint, LibreOffice, PNG).
// Pictures are read by `studioDataUri` (studio-data-uri.js), whose reader the slide map's posters share.
async function shootSection(section, pixelRatio, fontEmbedCSS, log, face, opts) {
	return (await shootSectionAt(section, [pixelRatio], fontEmbedCSS, log, face, opts))[0];
}

/** One slide at several device-pixel ratios, a canvas for each. */
function shootSectionAt(section, pixelRatios, fontEmbedCSS, log, face, { hostFamilies = null } = {}) {
	const plan = shotPlan();
	photographed = true;
	return captureSlideCanvases(section, pixelRatios, {
		// Only the one-slide look sets it (`rasterizeSlidePreview`): its sheet carries every face the slide draws. Exports leave it unset.
		...(hostFamilies ? { hostFamilies } : {}),
		sheet: plan.ownRules ? 'slide' : 'page',
		face,
		fontCss: fontEmbedCSS,
		toDataUri: studioDataUri,
		// The camera reads every `url()` in the page's CSS, and `studioDataUri` refuses a web address. One the deck has not
		// allowed is refused on purpose (the frame's policy refuses it too, and the sweep draws the hatch for a background),
		// so it is no missing picture: a theme with a web background used to make every export say a picture was lost.
		onImageError: (url, err) => {
			if (!log || refusedWebAddress(section.ownerDocument, url)) return;
			log.count += 1;
			// A picture that was read and still could not be drawn is named in the toast; for one that could not be read, `paths` has the name.
			if (err?.undrawn) log.undrawn?.add(writtenName(section, url));
			if (err?.late) log.late = true;
			console.warn(`[deck-export] the capture could not read ${logName(url)}: ${err?.message ?? err ?? 'no reader for it'}`);
		},
	});
}


// Rasterize one rendered slide to a PNG data URL at its native box. `fontEmbedCSS`
// (the vendored, data-URI'd faces) is handed to html-to-image so the clone embeds
// every font itself rather than chasing the cross-origin Google-Fonts @import.
// The data-URL flavor — PPTX and chart export consume it directly. The PDF path
// uses rasterizeSectionToBitmap below so the PNG encode never runs on this thread.
/**
 * Turn a capture failure into something an author can act on.
 *
 * html-to-image rejects with the RAW load `Event` when an embedded asset cannot be
 * fetched. It carries no `.message`, so every lane's catch reported it as
 * "unexpected error" and the author was left guessing — measured on a phone against
 * a deck whose `logo:` is a path relative to the deck FILE, which the CLI resolves
 * and the web cannot.
 *
 * The message deliberately names no URL. The Event's target is the clone's `<img>`
 * AFTER the inliner has blanked its `src`, and an empty `src` reads back as the
 * PAGE's own address — measured: `http://localhost:4321/studio/`, which would send
 * the author looking in exactly the wrong place. Naming the failing file needs the
 * capture frame to record its failed requests, which is a bigger change than this.
 */
export function captureError(cause) {
	if (cause instanceof Error) return cause;
	return new Error("a slide image could not be loaded — check the deck's image and logo paths (a path relative to the deck file cannot resolve here), and the browser console for the 404");
}

/**
 * The tally one export keeps of the images it could not load.
 *
 * `count` is the TRIGGER and `paths` is the DETAIL, and they are deliberately not the
 * same measurement. `count` comes from the capture itself (html-to-image's own
 * image-error hook), so it fires on failures nothing else can see — a remote image the
 * frame displayed happily and the exporter's `fetch` could not read past CORS. But it
 * can name nothing: the hook is handed a CLONE whose `src` has already been blanked,
 * and an empty `src` reads back as the PAGE's own address. `paths` comes from the live
 * DOM, which still has the attribute the author wrote.
 *
 * `undrawn` names the pictures that were read and still could not be drawn: the camera knows those by address (`writtenName`). `late`: one of them was only
 * slow, so exporting again can help.
 *
 * So `count` is used as a boolean and `paths` supplies every word of the sentence. It
 * is never reported AS a number: it is one per failed image ELEMENT, so a single bad
 * `logo:` on a 56-slide deck registers 56 — one broken path, not fifty-six.
 */
export function createImageFailureLog() {
	startPictureChecks(); // one log is one export
	return { count: 0, paths: new Set(), undrawn: new Set(), late: false };
}

/**
 * What to call a picture that could not be drawn: the path the author wrote; for one whose address says nothing to a person (a picture from the
 * library, or one embedded in the deck), its description.
 */
export function writtenName(section, url) {
	const img = [...section.querySelectorAll('img')].find((el) => el.src === url || el.currentSrc === url);
	const opaque = /^(?:blob|data):/i.test(url);
	if (opaque) return img?.alt ? `“${img.alt}”` : 'a picture in the library or in the deck itself';
	const origin = `${section.ownerDocument?.defaultView?.location?.origin}`;
	const written = img?.getAttribute('src');
	if (written) return written;
	return origin.startsWith('http') && url.startsWith(`${origin}/`) ? url.slice(origin.length) : url;
}

/** Record the images this slide asked for and did not get, by the path it asked for. */
export function recordUnreachableImages(section, log) {
	if (!log || typeof section?.querySelectorAll !== 'function') return;
	for (const img of section.querySelectorAll('img')) {
		// `complete` is the guard against a false positive: an image still in flight also
		// reports `naturalWidth === 0`. One still loading here is counted by the capture's
		// own hook instead — unnamed, but never missed.
		const src = img.getAttribute('src') || '';
		if (src && img.complete && !img.naturalWidth) log.paths.add(src);
	}
}

/**
 * Every distinct URL a slide's CSS asks for as a `background-image`.
 *
 * A deck's `![bg](…)` full-bleed panel is NOT an `<img>` — `lib/core/bg-image.js`
 * emits a `<div>` with a `background-image`, which is exactly why the `<img>` scan
 * above cannot see the most visually consequential image on a slide.
 */
export function backgroundImageUrls(section) {
	const win = section?.ownerDocument?.defaultView;
	if (!win || typeof section.querySelectorAll !== 'function') return [];
	const urls = new Set();
	for (const el of [section, ...section.querySelectorAll('*')]) {
		const value = win.getComputedStyle(el).backgroundImage;
		if (!value || value === 'none') continue;
		for (const { value: url } of computedUrlSpans(value)) {
			// `data:` is already inline — it cannot 404, and html-to-image passes it through
			// untouched, so naming one would accuse an image the export never lost.
			if (url && !url.startsWith('data:')) urls.add(url);
		}
	}
	return [...urls];
}

/** A URL a `<link>`-style probe could not load, in the frame that will be captured. */
function probeImage(win, url, timeoutMs) {
	return new Promise((resolve) => {
		const img = new win.Image();
		const done = (ok) => resolve(ok);
		img.onload = () => done(true);
		img.onerror = () => done(false);
		// Bounded: a URL that neither loads nor errors must not hold the export open.
		setTimeout(() => done(true), timeoutMs);
		img.src = url;
	});
}

/** How long the whole background probe may take before the export proceeds anyway. */
const BACKGROUND_PROBE_MS = 4000;

/**
 * Everything a deck asked for and did not get, across all its slides.
 *
 * Two passes because the two channels fail in different places. An `<img>` reports its
 * own failure through `naturalWidth`. A `background-image` does not: `html-to-image`
 * catches that fetch itself, substitutes an empty URL and only `console.warn`s, so the
 * background vanishes from the export with nothing thrown and nothing counted. Probing
 * the URL in the capture frame is what makes it visible — and the browser has already
 * fetched it, so a probe of a WORKING background is a cache hit.
 */
export async function recordUnreachableAssets(sections, log) {
	if (!log || !sections?.length) return;
	for (const section of sections) recordUnreachableImages(section, log);
	const win = sections[0]?.ownerDocument?.defaultView;
	if (!win?.Image) return;
	const urls = new Set();
	for (const section of sections) {
		// A web background the deck has not allowed is never probed: the probe would ask the author's machine for it, and
		// the capture swaps it for the drawn hatch on purpose (sweepWebRefsForCapture), so it is not a missing picture.
		// The same allow-list as the sweep, and the same fail-closed default when a frame has none.
		for (const url of backgroundImageUrls(section)) if (!refusedWebAddress(section.ownerDocument, url)) urls.add(url);
	}
	if (!urls.size) return;
	const results = await Promise.all([...urls].map((url) => probeImage(win, url, BACKGROUND_PROBE_MS)));
	[...urls].forEach((url, i) => {
		if (results[i]) return;
		console.warn(`[deck-export] the background probe could not load ${logName(url)}`);
		log.paths.add(url);
		// The hook never fires for a background, so this IS the trigger as well as the name.
		log.count += 1;
	});
}

/** An address short enough for one console line: a `data:` or long URL is cut, since its bytes say nothing. */
function logName(url) {
	return url.length > MISSING_IMAGE_NAME_CHARS ? `${url.slice(0, MISSING_IMAGE_NAME_CHARS)}…` : url;
}

/** How many names a degradation sentence carries before it stops listing them. */
const MISSING_IMAGE_NAMES = 3;
/** How much of one path the sentence will carry — an author can write a very long URL. */
const MISSING_IMAGE_NAME_CHARS = 120;

/** Does this path look relative to the deck FILE — the one cause worth naming? */
function looksDeckRelative(path) {
	return !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(path);
}

/**
 * One sentence for the toast, or `undefined` when nothing failed.
 *
 * It has to persist: the progress line is gone by the time the file lands, so an
 * export that silently shipped a hole would be indistinguishable from a clean one.
 *
 * It asserts NO TOTAL. `paths` can be a subset of what failed (a CORS-blocked `<img>`
 * fires the hook and cannot be named), so "one image" beside a list of one would be a
 * claim the log cannot support — it would tell an author to stop looking. What it can
 * always say truthfully is that not every image loaded, and which ones it knows about.
 */
export function missingImageReason(log) {
	if (!log?.count) return undefined;
	const names = [...new Set([...log.paths, ...(log.undrawn || [])])].map((p) => (p.length > MISSING_IMAGE_NAME_CHARS ? `${p.slice(0, MISSING_IMAGE_NAME_CHARS)}…` : p));
	if (!names.length) return 'the export could not load every image, so the file ships without at least one';
	const shown = names.slice(0, MISSING_IMAGE_NAMES).join(', ');
	const more = names.length > MISSING_IMAGE_NAMES ? `, +${names.length - MISSING_IMAGE_NAMES} more` : '';
	// The hint is only appended when it is TRUE. A `/absolute` or `https://` path that
	// 404s has nothing to do with deck-relative resolution, and sending an author to
	// check for that is sending them to the wrong place.
	const hint = [...log.paths].some(looksDeckRelative) ? ' — a path relative to the deck file does not resolve here' : '';
	const again = log.late ? '. The browser was slow to draw it: export again' : '';
	return `the export could not load every image, so the file ships without: ${shown}${more}${hint}${again}`;
}

/** A canvas as a `data:image/png` URL, written by the shared PNG encoder: the same bytes as every other lane (the browser's own `toDataURL` makes a file three times larger). */
async function canvasToPngDataUrl(canvas) {
	return blobToDataUri(await canvasToPng(canvas));
}

async function rasterizeSection(section, fontEmbedCSS, cornerTarget, log) {
	try {
		return await withCaptureFixups(section, async (_w, _h, pixelRatio) => canvasToPngDataUrl(await shootSection(section, pixelRatio, fontEmbedCSS, log, 'export')), undefined, cornerTarget);
	} catch (e) {
		throw captureError(e);
	}
}

// Rasterize one rendered slide to a transferable ImageBitmap, AND read its words
// out of the same laid-out DOM. Same clone + draw as rasterizeSection (that part
// needs the DOM and stays here), but it stops at the canvas: the expensive PNG
// deflate (canvas.toDataURL) and jsPDF's re-encode move to the export worker,
// which receives the bitmap zero-copy.
//
// The text is collected INSIDE the fixups, next to the capture, because that is the
// only moment the measurement is true: before them the slide can still be behind
// the preview's lazy-render gates and every rect reads zero (see
// `forceSectionVisibleForCapture`), and after them the capture frame is gone. It
// rides back with the bitmap so the worker can write it over the page image as an
// invisible text layer — see `pdf-text-layer.js`.
async function rasterizeSectionToBitmap(section, fontEmbedCSS, cornerTarget, log) {
	try {
		return await withCaptureFixups(section, async (_w, _h, pixelRatio) => {
			const canvas = await shootSection(section, pixelRatio, fontEmbedCSS, log, 'export');
			// Never let the text layer cost the export its PDF: the picture is the
			// deliverable and the words are the improvement, so a measurement that throws
			// (an exotic node a Range cannot span) degrades to an image-only page.
			let text = [];
			try {
				text = collectSlideTextRuns(section);
			} catch (_e) {
				text = [];
			}
			return { bitmap: await createImageBitmap(canvas), text };
		}, undefined, cornerTarget);
	} catch (e) {
		// Named, so the worker lane's failure does not read as a worker problem when it
		// is the capture — and so the main-thread retry reports the same real cause.
		throw captureError(e);
	}
}

// A slide picture as a Blob: PNG, or JPEG when that is much smaller. A flat slide stays a
// lossless PNG; a photograph, 2 to 6 MB per slide as PNG, becomes a JPEG (quality 90 by default) of a fifth the
// size. The rule and its thresholds are the shared kernel's (lib/core/office-export-policy.js `choosePicture`). The ORDER
// is the cost: a PNG of a photograph takes about 1.2 s to encode and its JPEG 0.36 s, so a
// continuous-tone slide (`isContinuousTone(section)`: raster images or smooth gradients cover a
// quarter of it) is a JPEG first, and the PNG is never encoded when the JPEG is large; any other
// slide is a PNG first. The JPEG is drawn onto a white canvas, so a transparent pixel is white,
// not black. Only for an opaque picture: the PPTX and Office captures square their corners.
function canvasToPng(canvas) {
	// The shared PNG encoder (lib/core/slide-camera.mjs), the CLI's too: smaller than the browser's own and the same file in both hosts.
	return sharedPictureEncoder().encode(canvas).then((bytes) => new Blob([bytes], { type: 'image/png' }));
}

// `images` below is the author's `images:` line for the slide pictures of the PPTX and Office exports
// (lib/core/image-policy.js): `original` keeps every slide a lossless PNG, and an explicit quality
// replaces the default. Each export passes its own down the call. It was a module variable until the #2904
// follow-up, and two exports started in one frame (a double click past the panel's `busy` state) overwrote
// each other's.

/**
 * What Calco is told for the pictures cropped out of a slide in an editable Office export (lib/core/office-export-policy.js `cropRules`): the
 * policy, and the shared writers in the worker pool to write them with, installed under the name the rules carry.
 */
export function officePicturePolicy(images) {
	globalThis[officePolicyCore.PICTURE_WRITER] = (canvas, format) => sharedPictureEncoder().encode(canvas, format);
	return officePolicyCore.cropRules(images || {}, { writer: true });
}

/**
 * Install the one CSS reader (lib/core/css-tokens.js, which the Studio already loads) under the name Calco's in-page
 * readers look it up by (lib/core/office-export-policy.js `CSS_READER`), and return that name.
 */
export function installCssReader() {
	globalThis[officePolicyCore.CSS_READER] = cssTokensLib;
	return officePolicyCore.CSS_READER;
}

/** Install the shared `screenMatrix` for Calco the same way: Safari's own matrix loses the scale around an <svg> (#4665). */
export function installSvgMatrix() {
	globalThis[officePolicyCore.SVG_MATRIX] = screenMatrix;
	return officePolicyCore.SVG_MATRIX;
}

/** Whether a slide's picture is a photograph (`isContinuousTone`). Read off the laid-out slide, so inside the capture fixups. */
async function slideIsPhoto(section, images) {
	if (imagePolicyCore.resolveImagePolicy(images || {}).mode === 'original') return false;
	const { isContinuousTone } = await import('@/lib/calco');
	return isContinuousTone(section, installCssReader());
}

export async function canvasToPictureBlob(canvas, tone, images) {
	// Both through the shared writers (lib/core/canvas-encode.mjs `encodeCanvas`) in the worker pool. The JPEG writer lands transparency
	// on white itself; the browser's own JPEG encoder is not used, because its size depends on the engine (an iPhone's picture
	// PowerPoint came out 43.3 MB where Chromium's was 12.5 MB).
	const encode = async (format) => new Blob([await sharedPictureEncoder().encode(canvas, format)], { type: `image/${format.type}` });
	const jpegOf = (quality) => encode({ type: 'jpeg', quality });
	// The rule is the shared kernel's (`choosePicture`), so the command line chooses the same way.
	return officePolicyCore.choosePicture({ png: () => encode({ type: 'png' }), jpeg: jpegOf, size: (blob) => blob.size }, { tone }, images || {});
}

// One slide of a picture PowerPoint or LibreOffice file: the screen face, PNG or JPEG by the picture policy
// (`canvasToPictureBlob`). BOTH PowerPoint lanes take this picture: the worker lane transfers its bytes to the assembly worker,
// which base64s them there; the main-thread fallback makes the data URL itself. The fallback used to take `rasterizeSection`
// instead, a lossless PNG of the PDF's flat face for every slide: a different look, and 52 photo slides at about 3.5 times the
// worker lane's size.
function shootSlidePicture(section, fontEmbedCSS, cornerTarget, log, images) {
	return shootThenEncode(section, fontEmbedCSS, log, { cornerTarget, face: 'screen', read: () => slideIsPhoto(section, images), encode: (canvas, tone) => canvasToPictureBlob(canvas, tone, images) });
}

// ── PDF (one-click image PDF) ─────────────────────────────────────────────────
// `render` is the engine result for the deck ({ html, css, mode, geom, runtimeUrl,
// fontCss }) — see the controller's `__dbExportRender`. We rasterize a dedicated
// capture host built from it, never the live preview.
//
// Two lanes to the same bytes-shape:
//   - WORKER (default): the main thread only clones + draws each slide
//     (rasterizeSectionToBitmap) and transfers the bitmap; the PNG deflate,
//     jsPDF page embedding, and the final serialization all run in
//     pdf-export-worker.js. On a large deck the old single-lane path froze the
//     page for the whole export (each slide's toDataURL + addImage re-encode is
//     synchronous, and output() at the end is one long block); this keeps the
//     UI painting and the progress line live.
//   - LEGACY (fallback): the original all-main-thread jsPDF build, kept for
//     browsers without OffscreenCanvas/module workers and as the safety net if
//     the worker fails for any reason.

function pdfPageGeom(boxW, boxH) {
	const PAGE_H = 720;
	return { pageW: Math.round((boxW * PAGE_H) / boxH), pageH: PAGE_H };
}

function pdfProps(name, meta, slideCount) {
	const { eng, summary, keywords } = provenance(meta, slideCount);
	// The author is the deck's `author:` or nobody, as in the CLI's PDF: the program is the file's Creator, not its author.
	// (It wrote its own app name here before the deck could name one.)
	return { title: (name || 'deck').trim(), subject: summary, author: meta?.author || '', keywords, creator: `Feybon · ${eng}` };
}

function canUsePdfWorker() {
	// `CompressionStream` joined the list when the encode stopped going through a PNG
	// round-trip: it IS the compressor now, so a browser without it takes the
	// main-thread lane rather than producing an uncompressed 100 MB PDF.
	return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined' && typeof CompressionStream !== 'undefined';
}

// Worker lane: returns the PDF bytes as a Blob. Any worker-side failure rejects
// so the caller can fall back to the legacy lane.
//
// ONE worker, deliberately. An earlier revision of this change dealt slides
// round-robin across four encode workers and merged their documents, for a
// measured 1.9-2.8x — because the encode was ~1 s/slide against a main thread that
// drew a slide in 256-651 ms. Replacing the encode instead (see
// `pdf-image-stream.js`) made it 109-135 ms/slide, which puts the pipeline under
// the producer in every engine: more workers now buy nothing, and the lanes' costs
// were real — +0.5 to +1.4 GB of peak browser memory, a main-thread merge that grew
// with the deck, and a device heuristic to keep phones out of the deep end.
//
// At most this many slides may sit transferred-but-unprocessed in the worker's
// message queue. Each one is a full UNCOMPRESSED page bitmap (~15 MB at 2x HD),
// so an unbounded queue grows with however far the worker's encode falls behind
// the main thread's clone+draw - on a ~60-slide deck that's hundreds of MB,
// which blows iOS Safari's per-tab memory ceiling and crashes the export
// mid-deck. A window of 2 keeps the pipeline overlapped (main draws slide N+1
// while the worker encodes slide N) with bounded memory; 1 would serialize the
// lanes and give back part of the speed win. A LITE device takes that trade (`exportInFlight`, device-lite.js): one
// bitmap at a time, slower, the same bytes, because the worker still writes the slides in index order.


async function buildPdfBlobViaWorker(sections, fontEmbedCSS, name, onStatus, meta, pageFormat, annotations, log) {
	const worker = new Worker(new URL('./pdf-export-worker.js', import.meta.url), { type: 'module' });
	try {
		const total = sections.length;
		const maxInFlight = exportInFlight();
		let acked = 0;
		let wake = null;
		let failure = null;
		const done = new Promise((resolve, reject) => {
			worker.onmessage = (e) => {
				const m = e.data;
				if (m.type === 'progress') {
					acked = m.index + 1;
					if (wake) { wake(); wake = null; }
					if (onStatus) onStatus('Rendering slide ' + (m.index + 1) + ' of ' + total + '…', { current: m.index + 1, total });
				} else if (m.type === 'done') resolve(new Blob([m.bytes], { type: 'application/pdf' }));
				else if (m.type === 'error') reject(new Error(m.message));
			};
			worker.onerror = (e) => reject(new Error(e.message || 'PDF worker failed'));
		});
		// Latch the failure rather than only awaiting at the end. The worker keeps
		// handling later slides after an error, so in a producer-bound export the
		// backpressure wait below is never entered - without the latch a worker that
		// died on slide 4 of 60 would let the main thread draw all 60 before the
		// fallback re-drew every one of them. (Also the no-op handler that keeps the
		// browser from flagging an unhandled rejection while the loop is between awaits;
		// the real `await done` still observes the original rejection.)
		done.catch((e) => {
			failure = failure || e;
			if (wake) { wake(); wake = null; }
		});
		const { w: boxW, h: boxH } = slideGeom(sections[0]);
		const { pageW, pageH } = pdfPageGeom(boxW, boxH);
		worker.postMessage({ type: 'init', pageW, pageH, total, pageFormat, props: pdfProps(name, meta, total), annotations });
		for (let i = 0; i < total; i++) {
			if (failure) throw failure;
			// Backpressure: wait for the worker's ack before growing the in-flight
			// window. Raced against `done` so a worker-side error breaks the wait
			// (rejects) instead of deadlocking the loop.
			while (i - acked >= maxInFlight) {
				await Promise.race([done, new Promise((r) => { wake = r; })]);
				if (failure) throw failure;
			}
			if (onStatus) onStatus('Rendering slide ' + (i + 1) + ' of ' + total + '…', { current: i, total });
			const { bitmap, text } = await rasterizeSectionToBitmap(sections[i], fontEmbedCSS, 'pdf', log);
			worker.postMessage({ type: 'slide', index: i, bitmap, text }, [bitmap]);
			// Yield a macrotask between slides so the clone/draw work (which must stay
			// on this thread) never runs back-to-back without a paint.
			await new Promise((r) => setTimeout(r));
		}
		if (failure) throw failure;
		worker.postMessage({ type: 'finish' });
		return await done;
	} finally {
		worker.terminate();
	}
}

/**
 * Photograph every slide with `photographAhead`, at this device's picture limit, telling the progress line as each one starts.
 * @template T
 * @param {HTMLElement[]} sections
 * @param {((text: string, at?: object) => void) | undefined} onStatus
 * @param {{ what?: string, shoot: (section: HTMLElement) => Promise<{ encoded: Promise<T> }>, place: (index: number, picture: T) => unknown }} opts
 *   `what`: the word the progress line calls each one; `held`: how many pictures at once
 */
function photographSlides(sections, onStatus, { what = 'slide', held = picturesHeld(), shoot, place }) {
	const total = sections.length;
	return photographAhead(total, {
		held,
		shoot: (i) => {
			onStatus?.('Rendering ' + what + ' ' + (i + 1) + ' of ' + total + '…', { current: i, total });
			return shoot(sections[i]);
		},
		place,
	});
}

/**
 * Photograph one slide now, and start writing its picture. Resolves once the slide is photographed, with `encoded`, the picture
 * still being written, so the caller can photograph the next slide meanwhile (`photographAhead`). The canvas is finished when
 * the camera returns it (it reads a pixel back to make WebKit run the draw), so writing it after the capture fixups are undone
 * changes nothing. What the writer must know about the laid-out slide is taken by `read`, before they are undone.
 * @template R, T
 * @param {HTMLElement} section
 * @param {string} fontEmbedCSS
 * @param {object | null} log
 * @param {{ cornerTarget: string, face?: 'screen'|'export', pixelRatio?: number, thumbRatio?: number, freeCanvas?: boolean, read?: () => Promise<R>, encode: (canvas: HTMLCanvasElement, seen: R, thumb?: HTMLCanvasElement) => Promise<T> }} opts
 *   `thumbRatio`: the same shot drawn once more at this ratio, handed to `encode` as `thumb`; `freeCanvas`: empty the canvases once written
 * @returns {Promise<{ encoded: Promise<T> }>}
 */
async function shootThenEncode(section, fontEmbedCSS, log, { cornerTarget, face = 'export', pixelRatio, thumbRatio, freeCanvas = true, read, encode }) {
	let canvas;
	let thumb;
	let seen;
	try {
		await withCaptureFixups(section, async (_w, _h, ratio) => {
			[canvas, thumb] = await shootSectionAt(section, thumbRatio ? [ratio, thumbRatio] : [ratio], fontEmbedCSS, log, face);
			seen = await read?.();
		}, pixelRatio, cornerTarget, face);
	} catch (e) {
		throw captureError(e);
	}
	const encoded = encode(canvas, seen, thumb)
		.catch((e) => {
			throw captureError(e);
		})
		// Once written, a canvas has no reader: emptied here, it gives its 14.7 MB back now, not at the next garbage collection.
		.finally(() => {
			if (freeCanvas) for (const written of [canvas, thumb]) if (written) written.width = 0;
		});
	// Never an unhandled rejection while it waits its turn: the caller awaits it, and that is where a failure surfaces.
	encoded.catch(() => {});
	return { encoded };
}

// The legacy lane's JPEG flavor: same clone + draw, written by the shared JPEG writer, which lands transparency on
// white (JPEG has no alpha; the browser's own encode composites stray transparency onto BLACK). NOT html-to-image's
// toJpeg — its `backgroundColor` option overrides the slide's own background (see the header warning).
// Forwards `cornerTarget` on BOTH branches. Today every caller passes 'pdf', which squares
// either way, so letting the JPEG branch drop it was inert — and inert is exactly how a
// wired parameter rots: the next caller wanting JPEG bytes in an alpha-capable container
// would read this signature, pass 'png', and silently get a square corner. The kernel's
// fail-safe default would mask that rather than catch it.
async function rasterizeSectionToDataUrl(section, fontEmbedCSS, pageFormat, cornerTarget, log) {
	if (pageFormat !== 'jpeg') return rasterizeSection(section, fontEmbedCSS, cornerTarget, log);
	return withCaptureFixups(section, async (_w, _h, pixelRatio) => {
		const canvas = await shootSection(section, pixelRatio, fontEmbedCSS, log, 'export');
		return blobToDataUri(new Blob([await sharedPictureEncoder().encode(canvas, { type: 'jpeg', quality: 95 })], { type: 'image/jpeg' }));
	}, undefined, cornerTarget);
}

// Legacy lane: the original all-main-thread jsPDF build — the full-bleed color PDF
// (slide-sized MediaBox, one slide per page), used when the worker lane is unavailable
// or fails. The print `sheet` mode does NOT come through here anymore: it is the
// rasterize → assemble split below (rasterizeDeckImages + assembleSheetPdf), so a
// paper/orientation change re-places cached images instead of re-rasterizing.
async function buildPdfBlobOnMainThread(sections, fontEmbedCSS, name, onStatus, meta, pageFormat, annotations, log) {
	const { jsPDF } = await import('jspdf');
	const { w: boxW, h: boxH } = slideGeom(sections[0]);
	const { pageW, pageH } = pdfPageGeom(boxW, boxH);
	// Orientation follows the DECK, not the usual case. A hardcoded 'landscape' makes
	// jsPDF swap a portrait format to satisfy it, so a `size: portrait` deck (576x720
	// px) got a 960x768 pt landscape page with the image drawn 768x960 over it —
	// overflowing the bottom by 192 pt. The worker lane writes the box it is given, so
	// this is also what keeps the two lanes producing the same page.
	const orientation = pageW >= pageH ? 'landscape' : 'portrait';
	const pdf = new jsPDF({ orientation, unit: 'px', format: [pageW, pageH], compress: true });
	pdf.setProperties(pdfProps(name, meta, sections.length));
	for (let i = 0; i < sections.length; i++) {
		if (onStatus) onStatus('Rendering slide ' + (i + 1) + ' of ' + sections.length + '…', { current: i, total: sections.length });
		const img = await rasterizeSectionToDataUrl(sections[i], fontEmbedCSS, pageFormat, 'pdf', log);
		if (i > 0) pdf.addPage([pageW, pageH], orientation);
		pdf.addImage(img, pageFormat === 'jpeg' ? 'JPEG' : 'PNG', 0, 0, pageW, pageH);
		// Review comments for this slide → sticky notes on the page just drawn (same
		// helper + placement the worker lane uses, so the two lanes stay identical).
		if (annotations) addPageStickyNotes(pdf, annotations[i], pageW, pageH);
		// Yield a macrotask between slides so the browser can PAINT the progress
		// line and service input — the per-slide rasterize + PNG-deflate are
		// synchronous, and without this break a multi-slide export blocks the main
		// thread in one long freeze. The bytes are identical; only the pacing changes.
		await new Promise((r) => setTimeout(r));
	}
	return pdf.output('blob');
}

// ── Print `sheet` mode — the rasterize → assemble split ───────────────────────
// The Studio "Print deck" builds a chosen paper-size MediaBox with each slide fit +
// centered on a white page, so the PDF's own page geometry — which iOS honors exactly,
// unlike CSS @page — gives reliable one-slide-per-page at the right size. That split
// into two halves (HARD RULE #1 — the shared kernel both the drawer and the CLI use):
//   (a) rasterizeDeckImages — the EXPENSIVE half (html-to-image, one clone/draw per
//       slide). Its output depends ONLY on the render (html/css/mode/fonts) + the image
//       format, NEVER on paper/orientation — a slide is captured at its native box and
//       jsPDF scales it into the fit-rect. So the images are cacheable across sheet flips.
//   (b) assembleSheetPdf — the CHEAP, DOM-free half (pure jsPDF geometry). A paper or
//       orientation change re-runs ONLY this, re-placing the SAME cached images with no
//       re-rasterize. This is also the seam N-up (N images per sheet) and the speaker-
//       notes handout (slide + its notes per page) build on.

// (a) Rasterize every slide of a deck to a data-URL image at its native box, keyed
// conceptually by (render, pageFormat). The images are self-contained (fonts embedded)
// and paper-blind, so a caller can cache them and re-assemble onto any sheet. Returns
// `{ images, geom, pageFormat }`; the caller disposes nothing (the capture host is
// created + torn down here).
export async function rasterizeDeckImages(render, onStatus, opts) {
	const pageFormat = opts?.pageFormat === 'jpeg' ? 'jpeg' : 'png';
	const log = opts?.imageFailures || null;
	const { frame, dispose } = await createCaptureFrame(render);
	try {
		const { sections, fontEmbedCSS } = await sectionsOf(frame, opts?.fonts);
		await recordUnreachableAssets(sections, log);
		const { w, h } = slideGeom(sections[0]);
		const images = [];
		// Every image here goes to `assembleSheetPdf`, whose jsPDF step per page runs in a pool (pdf-image-pool.js). Started as
		// each slide is photographed, it runs while this thread photographs the next one.
		const pngPool = pageFormat === 'png' ? await import('./pdf-image-pool.js') : null;
		pngPool?.startPngSet();
		await photographSlides(sections, onStatus, {
			// Three in every browser, as printing has done since the overlap came in (2026-11-11-deferred-asset-bytes.md §8).
			held: PICTURES,
			shoot: (section) => {
				// The corner target is `'pdf'`, NOT `pageFormat`. Those are different axes and this
				// is the third place conflating them would have gone wrong (see the underlay note in
				// shootImageSetPicture): `pageFormat` is how each slide image is ENCODED for
				// embedding, while the DESTINATION of every image this function produces is a PDF —
				// both callers (`renderPdfBlob`'s sheet lane and the Print drawer) hand the result
				// straight to `assembleSheetPdf`. Passing 'png' here would keep the rounded corner
				// and composite its transparency onto the page, which is the pale-notch artifact the
				// capability rule exists to prevent. lib/core/corner-export-capability.mjs.
				//
				// BYTES, not a `data:` URL. The writer hands back bytes and jsPDF takes bytes; a base64 string between them was built
				// here and decoded again there, a third larger in memory for every slide the print panel keeps (2026-11-11-deferred-asset-bytes.md §10).
				return shootThenEncode(section, fontEmbedCSS, log, { cornerTarget: 'pdf', encode: (canvas) => sharedPictureEncoder().encode(canvas, pageFormat === 'jpeg' ? { type: 'jpeg', quality: 95 } : { type: 'png' }) });
			},
			place: (i, bytes) => {
				images[i] = bytes;
				// `'SLOW'`: what `addImage` resolves to on the sheet's `compress: true` document.
				pngPool?.startPng(bytes, 'SLOW');
			},
		});
		return { images, geom: { w, h }, pageFormat };
	} finally {
		dispose();
	}
}

// (b) Assemble a print PDF from PRE-RASTERIZED slide images placed on a chosen paper
// sheet — the DOM-free half, so a paper/orientation change re-runs only this (no
// re-rasterize). `opts.sheet` = { pageW, pageH, fit } in px @96dpi; `opts.pageFormat`
// matches how `images` were encoded; `opts.nup` (1|2|4) packs multiple slides per sheet
// in a grid (default 1 → one fit+centered slide per page). The handout has its own writer
// (`buildHandoutPdf`). Annotations (comment sticky notes) are
// intentionally OUT of scope here — the Print drawer never carries them; the color-PDF/
// legacy lanes own that path.
export async function assembleSheetPdf(images, geom, name, meta, opts) {
	const pageFormat = opts?.pageFormat === 'jpeg' ? 'jpeg' : 'png';
	const sheet = opts?.sheet;
	if (!sheet) throw new Error('assembleSheetPdf needs opts.sheet ({ pageW, pageH, fit }).');
	const onStatus = opts?.onStatus;
	const nup = [1, 2, 4].includes(opts?.nup) ? opts.nup : 1;
	const { jsPDF } = await import('jspdf');
	const boxW = geom?.w || 1280;
	const boxH = geom?.h || 720;
	const { pageW, pageH } = sheet;
	// The `nup` cell placements for one sheet (shared kernel geometry — nup=1 collapses to
	// exactly fitSlideOnSheet). Image i lands in cell i % nup; every `nup` images = one page.
	const cells = nUpCells(boxW, boxH, pageW, pageH, nup, sheet.fit);
	// Orientation derives from the chosen page so a portrait sheet isn't forced landscape.
	const orientation = pageW >= pageH ? 'landscape' : 'portrait';
	// A PHYSICALLY correct MediaBox (so iOS/print shows "US Legal", not a giant custom
	// size): the `px_scaling` hotfix makes jsPDF treat px as 96dpi (1px = 0.75pt), so
	// pageW=1344px → 1008pt = 14in.
	const pdf = new jsPDF({ orientation, unit: 'px', format: [pageW, pageH], compress: true, hotfixes: ['px_scaling'] });
	pdf.setProperties(pdfProps(name, meta, images.length));
	// jsPDF's PNG step for every page, run side by side in the pool before the pages are placed (pdf-image-pool.js): the
	// same function on the same bytes, so the same file, without 51 s of it on this thread for a 50-slide deck. `'SLOW'` is
	// what `addImage` resolves to on a `compress: true` document. A JPEG sheet needs no step: jsPDF stores a JPEG as it is.
	const { preparePngs, installPreparedPngs } = await import('./pdf-image-pool.js');
	const prepared = pageFormat === 'png' ? await preparePngs(images, 'SLOW') : [];
	const hook = installPreparedPngs(pdf, 'SLOW');
	// EVERY PICTURE IS NAMED BY ALL OF ITS BYTES. jsPDF reuses an earlier image whose name matches, and with no name it makes
	// one up: for a string, a hash of the whole string; for BYTES, a 32-bit hash of only the FIRST HALF. A PNG or JPEG is
	// written top row first, so two slides that differ only near the bottom (a page number, a bullet revealed low) shared a
	// name, and one slide printed on the other's page, silently (the checker, PR #3148). A SHA-256 of the whole picture keeps
	// what the name is for, one image for truly identical slides, and never merges two that differ.
	const names = await Promise.all(images.map((img) => (img instanceof Uint8Array ? pictureName(img) : undefined)));
	const place = (idx, x, y, w, h) => {
		hook.next(prepared[idx]);
		try {
			pdf.addImage(images[idx], pageFormat === 'jpeg' ? 'JPEG' : 'PNG', x, y, w, h, names[idx]);
		} finally {
			hook.done();
		}
	};
	const pages = Math.ceil(images.length / nup) || 1;
	for (let p = 0; p < pages; p++) {
		if (p > 0) pdf.addPage([pageW, pageH], orientation);
		// White page under the fit+centered slides so the letterbox bands print white, not
		// transparent (a transparent PNG over nothing composites to black on some viewers).
		pdf.setFillColor(255, 255, 255);
		pdf.rect(0, 0, pageW, pageH, 'F');
		for (let k = 0; k < nup; k++) {
			const idx = p * nup + k;
			if (idx >= images.length) break;
			if (onStatus) onStatus('Placing slide ' + (idx + 1) + ' of ' + images.length + '…', { current: idx, total: images.length });
			const cell = cells[k];
			place(idx, cell.x, cell.y, cell.w, cell.h);
		}
		// Yield a macrotask between pages — LOAD-BEARING for the re-place path. A
		// paper/orientation change reuses cached images, so this loop is the ENTIRE build:
		// run synchronously it blocks the main thread, and React batches a caller's
		// `building=true` → done into one commit, so the button's loading state never
		// paints (it snaps straight to the finished state). The yield lets React paint the
		// loading state first and keeps the UI responsive on a large deck. (The legacy
		// sheet lane yielded here too; the rasterize half yields per slide separately.)
		await new Promise((r) => setTimeout(r));
	}
	return pdf.output('blob');
}

/** Each rendered slide's handout words, from the four-notes kernel: the `@handout` field and nothing else. One entry per
 *  section, `''` where a slide has none. Exported so a test pins that a speaker note never reaches a printed page. */
export async function handoutWords(html) {
	return (await slideChannelRecord(html)).map((r) => r?.handout || '');
}

// ── Handout PDF — the PDF export's "Include handout notes" ─────────────────────
// The same pages the Print drawer's Handout layout prints: each slide on top, its `@handout`
// words below, continued on the next page when they do not fit, on portrait Letter by default
// (`resolveHandoutSheet`). The words come from the four-notes kernel (`slideChannelRecord` →
// notes-core `slideNoteRecord`), the handout field only: a speaker note (`@note`), `@say` and
// `@alt` never print (owner, 2026-12-14). Resolves to a degradation reason, like exportPdf.
/** A handout's colors: the deck's light-mode tokens (print is ink on white paper), read through a probe that asks for the
 *  light half of every `light-dark()` whatever mode the deck shows in. */
function handoutColors(section) {
	const doc = section.ownerDocument;
	const probe = doc.createElement('span');
	probe.style.cssText = 'position:absolute;visibility:hidden;color-scheme:light';
	section.appendChild(probe);
	const read = (token, fallback) => {
		probe.style.color = '';
		probe.style.color = `var(${token}, ${fallback})`;
		return doc.defaultView.getComputedStyle(probe).color;
	};
	try {
		return { ink: read('--text-body', '#333'), head: read('--text-heading', '#111'), muted: read('--text-muted', '#666'), rule: read('--border', '#999'), accent: read('--text-label', 'var(--accent, #555)') };
	} finally {
		probe.remove();
	}
}

/** The font stacks a handout sets its words in: the deck's body stack (notes, running head), its heading stack (note titles)
 *  and its label stack (mono caps), each as families in the deck's own fallback order with the weight to draw, from the
 *  slide's computed tokens. A color-emoji family is left out: PDF text cannot carry its color glyphs. */
function handoutFaceStacks(section) {
	const cs = section.ownerDocument.defaultView.getComputedStyle(section);
	const GENERIC = /^(serif|sans-serif|monospace|system-ui|cursive|fantasy|ui-[a-z-]+)$/i;
	const stack = (v) => String(v || '').split(',').map((f) => f.replace(/["']/g, '').trim()).filter((f) => f && !GENERIC.test(f) && !/emoji/i.test(f));
	const body = stack(cs.fontFamily);
	const fallback = (s) => (s.length ? s : body);
	return {
		note: { fams: fallback(body), wt: 400 },
		head: { fams: fallback(body), wt: 400 },
		title: { fams: fallback(stack(cs.getPropertyValue('--font-display'))), wt: 700 },
		label: { fams: fallback(stack(cs.getPropertyValue('--font-label')).length ? stack(cs.getPropertyValue('--font-label')) : stack(cs.getPropertyValue('--font-mono'))), wt: 500 },
	};
}

/** The print's shape from the drawer's options: 1, 2 or 4 slides a sheet (1 unless 2 or 4), notes on unless turned off. */
function printShape(opts) {
	return { nup: opts?.nup === 2 || opts?.nup === 4 ? opts.nup : 1, notes: opts?.notes !== false };
}

/**
 * The printed handout as a Blob: the deck's own vector pages placed on the handout grid with each slide's `@handout` words as
 * real text in the deck's faces (handout-layout.mjs, handout-pdf.mjs; engineering/decisions/2026-12-14-printed-handout.md).
 * The words come from the four-notes kernel (`handoutWords`): a speaker note, `@say` and `@alt` never print.
 * `opts.paper` / `opts.orientation`: the drawer's choices (`handoutPrintSheet`). `opts.nup` 1, 2 or 4 slides a sheet;
 * `opts.notes` false prints the slides alone, each with its caption, on the same grid.
 */
export async function buildHandoutPdf(render, name, onStatus, meta, opts) {
	const words = await handoutWords(render.html);
	const log = opts?.imageFailures || createImageFailureLog();
	const { frame, dispose } = await createCaptureFrame(render);
	try {
		const read = await sectionsOf(frame, opts?.fonts);
		const sections = [...read.sections]; // a NodeList: spread it to map over it
		const fontEmbedCSS = read.fontEmbedCSS;
		// The words are read from the engine's HTML, the slides from the capture frame. If they ever disagree, every page
		// after the gap would print another slide's words, so stop rather than print.
		if (words.length !== sections.length) {
			throw new Error(`The handout could not match its words to its slides (${words.length} notes for ${sections.length} slides), so no PDF was made.`);
		}
		await recordUnreachableAssets(sections, log);
		const { w, h } = slideGeom(sections[0]);
		const doc = frame.contentDocument;
		const colors = handoutColors(sections[0]);
		const stacks = handoutFaceStacks(sections[0]);
		const slides = sections.map((s, i) => ({
			title: (s.querySelector('h1, h2, h3')?.textContent || '').replace(/\s+/g, ' ').trim(),
			notes: String(words[i] || '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean),
		}));
		const deckTitle = String(meta?.title || slides[0]?.title || name || '').trim();
		const deckBlob = await buildPdfBlobShared(sections, fontEmbedCSS, name, onStatus, meta, null, log, opts?.images, opts?.fonts);
		const deckPdf = new Uint8Array(await deckBlob.arrayBuffer());
		if (onStatus) onStatus('Setting the handout…');
		const [pdfLib, { default: fontkit }, { subsetFace }, { readFontFaces }, { pickFace }, { writeHandoutPdf }] = await Promise.all([
			import('pdf-lib'),
			import('@pdf-lib/fontkit'),
			import('./font-subset-pool.js'),
			import('../../../../../lib/core/pdf-compose/read-slide.mjs'),
			import('../../../../../lib/core/pdf-compose/compose.mjs'),
			import('./handout-pdf.mjs'),
		]);
		// Every character the handout draws, so one subset per face covers it.
		const text = [deckTitle, ...slides.flatMap((s) => [s.title, ...s.notes]), 'SLIDE 0123456789 · CONTINUED AFTER THIS PAGE OF'].join(' ');
		const faces = readFontFaces(doc);
		const bytesOf = new Map();
		const bytesFor = async (url) => {
			if (!bytesOf.has(url)) bytesOf.set(url, new Uint8Array(await (await fetch(url)).arrayBuffer()));
			return bytesOf.get(url);
		};
		const embedded = {};
		for (const [role, { fams, wt }] of Object.entries(stacks)) {
			const roleText = role === 'label' ? text.toUpperCase() : text;
			const chain = [];
			for (const [k, fam] of fams.entries()) {
				// The first family at the role's weight; a fallback family (Feybon Symbols ships in several files, each for its
				// own characters) in every file it has, so each symbol finds the file that draws it.
				const files = k === 0 ? [pickFace(faces, fam, wt, false)].filter(Boolean) : faces.filter((f) => f.fam.toLowerCase() === fam.toLowerCase() && f.st === 'normal');
				for (const face of files) {
					try {
						chain.push(await subsetFace(await bytesFor(face.url), roleText, { wght: wt }));
					} catch (e) {
						console.warn(`[deck-export] handout ${role}: could not read ${fam}:`, e?.message || e);
					}
				}
			}
			// The writer ends every chain in a standard face, so a deck whose faces cannot be read still prints its words.
			embedded[role] = chain;
		}
		const { nup, notes } = printShape(opts);
		const sheet = handoutPrintSheet(w, h, { paper: opts?.paper, orientation: opts?.orientation, nup, notes });
		const bytes = await writeHandoutPdf({
			pdfLib, fontkit, deckPdf, slides, geom: { w, h }, faces: embedded, colors, deckTitle, nup, notes,
			sheet: { W: sheet.pageW * 0.75, H: sheet.pageH * 0.75 },
			meta: pdfProps(name, meta, slides.length),
		});
		return new Blob([bytes], { type: 'application/pdf' });
	} finally {
		dispose();
	}
}

export async function exportHandoutPdf(render, name, onStatus, meta, opts) {
	const imageFailures = createImageFailureLog();
	const blob = await buildHandoutPdf(render, name, onStatus, meta, { ...opts, imageFailures });
	download(blob, `${safeName(name)}.pdf`);
	return missingImageReason(imageFailures);
}

/** A picture's name for jsPDF: a SHA-256 of all of its bytes (`assembleSheetPdf`). Without Web Crypto (an insecure page), two
 *  independent 32-bit hashes of every byte plus the length: no two different slides a deck can hold share it. */
async function pictureName(bytes) {
	const subtle = globalThis.crypto?.subtle;
	if (subtle) {
		const d = new Uint8Array(await subtle.digest('SHA-256', bytes));
		return `p${Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('')}`;
	}
	let a = 0x811c9dc5;
	let b = 0x01000193;
	for (let i = 0; i < bytes.length; i++) {
		a = Math.imul(a ^ bytes[i], 0x01000193) >>> 0;
		b = (Math.imul(b, 31) + bytes[i]) >>> 0;
	}
	return `p${bytes.length}-${a.toString(16)}-${b.toString(16)}`;
}

// The shared core of exportPdf (which downloads) and renderPdfBlob (which hands
// the bytes to a caller — e.g. the Library's theme-zip showcase).
async function buildPdfBlob(render, name, onStatus, meta, opts, log) {
	const pageFormat = opts?.pageFormat === 'jpeg' ? 'jpeg' : 'png';
	// Per-page comment sticky notes (opt-in via the export panel); absent → none.
	let annotations = opts?.annotations || null;
	// Print `sheet` mode → the rasterize → assemble split. A one-shot renderPdfBlob
	// rasterizes then assembles in one go; the Print drawer instead calls the two halves
	// directly so it can CACHE the images across a paper/orientation change.
	const sheet = opts?.sheet || null;
	if (sheet) {
		const { images, geom, pageFormat: fmt } = await rasterizeDeckImages(render, onStatus, { ...opts, imageFailures: log });
		return assembleSheetPdf(images, geom, name, meta, { sheet, pageFormat: fmt });
	}
	const { frame, dispose, stepCounts } = await createCaptureFrame(render);
	try {
		const { sections, fontEmbedCSS } = await sectionsOf(frame, opts?.fonts);
		await recordUnreachableAssets(sections, log);
		// A comment sticks to its slide's first step page, once, not to every page of the walk.
		if (annotations && stepCounts) annotations = stretchByStepPages(annotations, stepCounts, { firstOnly: true, blank: [] });
		// THE SHARED WRITER first: the same code as the CLI's PDF (lib/core/pdf-compose) —
		// real text, vector charts and original images over one photo per slide. The
		// image-per-page lanes below stay as the fallback, so a deck is never lost to it.
		if (opts?.writer !== 'photo') {
			try {
				return await buildPdfBlobShared(sections, fontEmbedCSS, name, onStatus, meta, annotations, log, opts?.images, opts?.fonts);
			} catch (e) {
				console.warn('[feybon-export] shared PDF writer failed (' + (e?.message || e) + ') — falling back to one photo per page.');
			}
		}
		if (canUsePdfWorker()) {
			try {
				return await buildPdfBlobViaWorker(sections, fontEmbedCSS, name, onStatus, meta, pageFormat, annotations, log);
			} catch (e) {
				// The deck must never be lost to the fast lane — rebuild on-thread.
				console.warn('[feybon-export] PDF worker failed (' + (e?.message || e) + ') — falling back to the main-thread build.');
			}
		}
		return await buildPdfBlobOnMainThread(sections, fontEmbedCSS, name, onStatus, meta, pageFormat, annotations, log);
	} finally {
		dispose();
	}
}

/**
 * The Studio host of the shared PDF writer (lib/core/pdf-compose, the CLI's writer too).
 * What differs from the CLI is supplied here and nowhere else:
 *   · the CAMERA — html-to-image under the same capture fixups every Studio raster uses
 *     (export face, lazy slides forced visible, web images swept to the placeholder);
 *   · `withSlide` — the same preparation while each slide is MEASURED, so the reader
 *     sees what the camera will;
 *   · `fetchAsset` — same-origin, data: and blob: images only. A web image outside the
 *     deck's allow-list is never fetched from the author's machine: it stays in the photo,
 *     where `sweepWebRefsForCapture` already replaces it;
 *   · document properties and comment sticky notes, as the photo lanes write them.
 */
/** The deck's `font-embedding:` line (lib/core/font-policy.js) with the panel's choice on top, read the way the CLI reads it. */
export function deckFontSetting(source) {
	const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(source || ''))?.[1] ?? '';
	return applyFontsOverride(fontPolicyCore.parseFontsSetting(frontMatterKeyCore.frontMatterValue(fm, 'font-embedding')));
}

/** The deck's `author:` line, read as every host reads it (lib/core/deck-author.js); '' when absent. */
export function deckAuthor(source) {
	return deckAuthorCore.deckAuthor(source);
}

/** The deck's `images:` line (lib/core/image-policy.js), read the way the CLI reads them, so both hosts choose alike. */
export function deckImageSetting(source) {
	const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(source || ''))?.[1] ?? '';
	return applyImagesOverride(imagePolicyCore.parseImagesSetting(frontMatterKeyCore.frontMatterValue(fm, 'images')));
}

/** A ceiling on one worker write: 20 s plus 2 s a slide, far past the ~4 s a 40-slide gallery takes at 4x CPU. */
const pdfWriteDeadlineMs = (slides) => 20_000 + 2_000 * slides;

/**
 * `composeDeckPdf`'s write step in `pdf-write-worker.js`: the same `writeDeckPdf`, so the same bytes, off the main thread.
 * The input is copied, not transferred, and `writeDeckPdf` does not mutate it, so when the WORKER fails (it cannot
 * start, a DataCloneError, a crash, an unreadable reply, no answer by the deadline) this thread writes the same input
 * and the PDF still comes out. An error the WRITER itself raised is not a worker failure: it is rethrown, because
 * writing again here would fail the same way after twice the time.
 */
async function writePdfOffThread(input) {
	let worker = null;
	let timer = 0;
	let writerError = null;
	try {
		worker = new Worker(new URL('./pdf-write-worker.js', import.meta.url), { type: 'module' });
		const out = await new Promise((resolve, reject) => {
			worker.onmessage = (e) => {
				if (e.data?.type === 'done') resolve(e.data);
				else {
					writerError = new Error(e.data?.message || 'PDF write failed');
					reject(writerError);
				}
			};
			worker.onerror = (e) => reject(new Error(e.message || 'PDF write worker crashed'));
			worker.onmessageerror = () => reject(new Error('PDF write worker sent a reply that could not be read'));
			const ms = pdfWriteDeadlineMs(input.slides?.length || 0);
			timer = setTimeout(() => reject(new Error(`PDF write worker gave no answer in ${ms / 1000} s`)), ms);
			worker.postMessage(input);
		});
		return { bytes: out.bytes, drift: out.drift };
	} catch (e) {
		if (writerError && e === writerError) throw e;
		console.warn('[deck-export] PDF write worker failed, writing on the main thread:', e?.message || e);
		const { writeDeckPdf } = await import('../../../../../lib/core/pdf-compose/write-pdf.mjs');
		return writeDeckPdf(input);
	} finally {
		clearTimeout(timer);
		worker?.terminate();
	}
}

async function buildPdfBlobShared(sections, fontEmbedCSS, name, onStatus, meta, annotations, log, images, fonts) {
	const [{ composeDeckPdf, canvasCamera }, { subsetFace }, pdfLib, { stickyNotePlacements }] = await Promise.all([
		import('../../../../../lib/core/pdf-compose/compose.mjs'),
		// The glyph subsetter runs in a worker: its woff2 decoder builds functions from strings, which the page's policy refuses.
		import('./font-subset-pool.js'),
		import('pdf-lib'),
		import('../../../playground/pdf-sticky-notes.js'),
	]);
	const list = [...sections];
	// The writer asks for PNG, and for JPEG too on a busy slide (compose.mjs pngIsFlat); the
	// canvas camera captures each slide once for both. toJpeg was this same canvas encoded at
	// 0.92, so a JPEG it keeps is the bytes this camera used to return.
	// Pictures are written by workers, so the next slide is captured while this one compresses (`photoLookahead` below).
	const pictureWriter = sharedPictureEncoder();
	// Captures take turns: a capture edits the shared document (the web-reference sweep's <style>, the section's classes), so two at once
	// would see each other's edits. Only the PNG writing overlaps a capture.
	let captureTurn = Promise.resolve();
	const camera = canvasCamera(
		(section, scale) => {
			const run = captureTurn.then(async () => {
				try {
					return await withCaptureFixups(section, (_w, _h, pr) => shootSection(section, pr, fontEmbedCSS, log, 'export'), scale, 'pdf');
				} catch (e) {
					throw captureError(e);
				}
			});
			captureTurn = run.catch(() => {});
			return run;
		},
		imagePolicyCore.resolveImagePolicy(images || {}).quality / 100,
		(canvas, format) => pictureWriter.encode(canvas, format),
	);
	const withSlide = (section, fn) => {
		const restore = forceSectionVisibleForCapture(section);
		const had = section.classList.contains('feybon-exporting');
		if (!had) section.classList.add('feybon-exporting');
		// The FIT agent scales each section to its pane with an inline transform. The camera
		// undoes it (captureOptions: transform:none); the reader measures the live layout, so
		// it must see the slide at its own size too, or every word and the page itself come out
		// at the fit ratio (a 1280px slide written as a 1208px page, the photo overhanging it).
		const fit = { transform: section.style.transform, origin: section.style.transformOrigin, mb: section.style.marginBottom };
		section.style.transform = 'none';
		section.style.transformOrigin = '';
		section.style.marginBottom = '0';
		// The FIT agent also clamps `.feybon` to the SCALED filmstrip's height and clips it.
		// Unscaled, the slide reaches past that clip, where every paint-over hit-test either
		// finds nothing (outside the viewport) or finds the page beneath (clipped): lift it.
		const strip = section.parentElement;
		const clip = strip && { height: strip.style.height, overflow: strip.style.overflow };
		if (strip) { strip.style.height = 'auto'; strip.style.overflow = 'visible'; }
		// The camera's own fixups, applied for the read too (withCaptureFixups): no host keyline
		// (`--slide-edge-k: 0`), and a PDF page squares a rounded corner. Read without them, a live
		// keyline covered the slide's edge and a rounded clip refused it, so the reader left the
		// spectrum bar and the dark hairline in the photo, soft at 4K (read-slide.mjs readSectionEdges).
		const edgeK = section.style.getPropertyValue('--slide-edge-k');
		section.style.setProperty('--slide-edge-k', '0');
		const squared = section.classList.contains('slide-corners-rounded') && !cornerSurvivesExport('pdf');
		const radius = section.style.borderRadius;
		if (squared) { section.classList.remove('slide-corners-rounded'); section.style.borderRadius = '0'; }
		try {
			return fn();
		} finally {
			if (squared) { section.classList.add('slide-corners-rounded'); section.style.borderRadius = radius; }
			if (edgeK) section.style.setProperty('--slide-edge-k', edgeK); else section.style.removeProperty('--slide-edge-k');
			if (strip) { strip.style.height = clip.height; strip.style.overflow = clip.overflow; }
			section.style.transform = fit.transform;
			section.style.transformOrigin = fit.origin;
			section.style.marginBottom = fit.mb;
			if (!had) section.classList.remove('feybon-exporting');
			restore();
		}
	};
	const fetchAsset = async (url) => {
		if (!/^(blob:|data:)/.test(url) && new URL(url, location.href).origin !== location.origin) throw new Error('web asset: kept in the photo');
		const r = await fetch(url);
		if (!r.ok) throw new Error(`image fetch ${r.status}`);
		return new Uint8Array(await r.arrayBuffer());
	};
	const onProgress = (done, total, phase) => {
		if (!onStatus) return;
		if (phase === 'photo') onStatus('Rendering slide ' + (done + 1) + ' of ' + total + '…', { current: done, total });
		else if (phase === 'write') onStatus('Writing PDF…', { current: total, total });
	};
	// Fonts through the same guard as images: no web font is fetched from the author's machine.
	// `betweenSlides` gives input and paint a turn after each slide is read, and `writePdf` writes the file in a worker:
	// at 4x CPU the read was one 5.5 s task and the write one 3.8 s task (2026-10-29-studio-activity-audit.md).
	const betweenSlides = () => new Promise((r) => setTimeout(r));
	const { bytes } = await composeDeckPdf(list, { camera, withSlide, fetchAsset, images: images || undefined, fetchBytes: fetchAsset, subsetter: async () => subsetFace, onProgress, date: new Date(), fonts: fontPolicyCore.resolveFontPolicy(fonts), photoLookahead: 1, betweenSlides, writePdf: writePdfOffThread });
	// Document properties and review comments, exactly as the photo lanes write them.
	const { PDFDocument, PDFHexString, PDFName } = pdfLib;
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const props = pdfProps(name, meta, list.length);
	if (props.title) doc.setTitle(props.title, { showInWindowTitleBar: true });
	if (props.subject) doc.setSubject(props.subject);
	if (props.author) doc.setAuthor(props.author);
	if (props.creator) doc.setCreator(props.creator);
	if (props.keywords) doc.setKeywords(String(props.keywords).split('; ').filter(Boolean));
	if (annotations) {
		doc.getPages().forEach((page, i) => {
			const { width, height } = page.getSize();
			const pxW = width / 0.75, pxH = height / 0.75;
			for (const note of stickyNotePlacements(annotations[i], pxW, pxH)) {
				const x0 = note.x * 0.75, x1 = (note.x + note.w) * 0.75, y1 = height - note.y * 0.75, y0 = height - (note.y + note.h) * 0.75;
				const ref = doc.context.register(doc.context.obj({
					Type: 'Annot', Subtype: 'Text', Name: 'Comment', Rect: [x0, y0, x1, y1],
					T: PDFHexString.fromText(note.title), Contents: PDFHexString.fromText(note.contents), Open: false, F: 4, P: page.ref,
				}));
				const annots = page.node.lookup(PDFName.of('Annots'));
				if (annots) annots.push(ref);
				else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
			}
		});
	}
	return new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });
}

/** Render a deck to PDF bytes (Blob) without downloading — for embedding (zips). */
export async function renderPdfBlob(render, name, onStatus, meta, opts) {
	if (onStatus) onStatus('Rendering PDF…');
	const log = createImageFailureLog();
	const blob = await buildPdfBlob(render, name, onStatus, meta, opts, log);
	// This lane hands bytes to a zip builder rather than returning to a toast, so the
	// console is where the reason goes TODAY — a property of the wiring, not of the lane.
	// A caller that has a toast (the Library's showcase zip does) should take the reason
	// instead. Silent would be worse either way: it would ship a deck with a hole in it
	// and nothing anywhere would have mentioned it.
	const reason = missingImageReason(log);
	if (reason) console.warn(`[feybon-export] ${reason}`);
	return blob;
}

/**
 * "Re-openable in Feybon": put the deck's `.feybon` inside the finished file
 * (embedded-source.ts). ONE step after the build, not one per lane — the PDF has three
 * writers (shared, worker, main thread) and the PowerPoint two, and a payload threaded
 * through each would be five places for one to be forgotten. Runs only when the author
 * opted in, so a plain export's bytes are exactly what they were.
 */
async function withEmbeddedSource(blob, kind, payload, onStatus) {
	if (!payload) return blob;
	if (onStatus) onStatus('Adding the editable deck…');
	const { embedInPdf, embedInPptx } = await import('../embedded-source');
	return kind === 'pdf' ? embedInPdf(blob, payload) : embedInPptx(blob, payload);
}

/** `opts.pageFormat`: 'png' (default, lossless) or 'jpeg' (faster, smaller —
 *  the Studio Workspace › General preference rides in here). `opts.embedSource`: the
 *  `.feybon` bytes to carry when the author chose "Re-openable in Feybon". */
export async function exportPdf(render, name, onStatus, meta, opts) {
	if (onStatus) onStatus('Preparing PDF…');
	const log = createImageFailureLog();
	const blob = await withEmbeddedSource(await buildPdfBlob(render, name, onStatus, meta, opts, log), 'pdf', opts?.embedSource, onStatus);
	if (onStatus) onStatus('Saving PDF…');
	download(blob, safeName(name) + '.pdf');
	// Returned, not thrown: the deck exported. The Share sheet folds this into the
	// toast that persists after the progress line is gone.
	return missingImageReason(log);
}

// ── PPTX (image-slides) ───────────────────────────────────────────────────────
// Each image's alt text is the slide's accessibility description — the WCAG
// SC 1.1.1 alternative an image-per-slide deck otherwise lacks. It is read from
// the SAME rendered `<section>` that is rasterized (via the engine's
// `descriptionFromHtml`, the single note/description boundary — HARD RULE #1), so
// the alt can never drift onto the wrong slide: no source re-split, no
// front-matter phantom, no auto-split (`split: headings`) misalignment. Mirrors
// lib/export/pptx-export.js, which extracts from the same rendered slides it paints.
function canUsePptxWorker() {
	return typeof Worker !== 'undefined';
}

// At most this many slides may sit transferred-but-unassembled in the worker's queue —
// the same bound, for the same reason, as the PDF lane's. Each is a full PNG, and an
// unbounded queue grows with however far the worker falls behind the clone + draw. `exportInFlight()`: 2, or 1 on LITE.

/**
 * Build the .pptx in a worker: this thread only clones and draws.
 *
 * What moves is the DOCUMENT, not the encode, and the measurement is why. On a
 * 56-slide deck the per-slide stall is the same in PowerPoint and in the PDF (350 ms
 * vs 367 ms) — that is html-to-image, and it needs the DOM. What PowerPoint had on
 * top was one 717 ms freeze at the END (measured with pptxgenjs, the writer before Calco's):
 * an XML part per slide, every image decoded from base64, and the zip write, none of it yielding.
 */
async function buildPptxViaWorker(sections, fontEmbedCSS, { size, props }, altTextFor, onStatus, log, images) {
	const worker = new Worker(new URL('./pptx-assemble-worker.js', import.meta.url), { type: 'module' });
	try {
		const total = sections.length;
		const pptxInFlight = exportInFlight();
		let acked = 0;
		let wake = null;
		let failure = null;
		const done = new Promise((resolve, reject) => {
			worker.onmessage = (e) => {
				const m = e.data;
				if (m.type === 'progress') {
					acked = m.index + 1;
					if (wake) { wake(); wake = null; }
				} else if (m.type === 'done') {
					resolve(new Blob([m.bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }));
				} else if (m.type === 'error') reject(new Error(m.message));
			};
			worker.onerror = (e) => reject(new Error(e.message || 'PPTX worker failed'));
		});
		// Latch, so a worker that died on slide 4 of 60 does not let this thread draw all
		// 60 before the fallback re-draws every one of them (see the PDF lane's note).
		done.catch((e) => {
			failure = failure || e;
			if (wake) { wake(); wake = null; }
		});
		worker.postMessage({ type: 'init', size, props });
		const { readLinks } = await import('@/lib/calco/reader');
		await photographSlides(sections, onStatus, {
			shoot: (section) => {
				if (failure) throw failure;
				return shootSlidePicture(section, fontEmbedCSS, 'pptx', log, images);
			},
			place: async (i, blob) => {
				if (failure) throw failure;
				const bytes = await blob.arrayBuffer();
				// The slide's links as clear clickable boxes over the picture, as the main-thread path and the CLI write them
				// (lib/core/office-links.js). Plain data: a Worker cannot read the slide's DOM.
				worker.postMessage({ type: 'slide', index: i, bytes, altText: altTextFor(i), links: officeLinksCore.linkAreas(readLinks(sections[i])) }, [bytes]);
				// Room in the worker before the next slide is photographed: on LITE this one is assembled first.
				while (!failure && i + 1 - acked >= pptxInFlight) await Promise.race([done, new Promise((r) => { wake = r; })]);
				if (failure) throw failure;
			},
		});
		if (failure) throw failure;
		if (onStatus) onStatus('Building .pptx…', { current: total, total });
		worker.postMessage({ type: 'finish' });
		return await done;
	} finally {
		worker.terminate();
	}
}

/** `opts.embedSource`: the `.feybon` bytes to carry, as for `exportPdf`. */
export async function exportPptx(render, name, onStatus, meta, opts) {
	const images = opts?.images || null;
	if (onStatus) onStatus('Preparing PowerPoint…');
	const log = createImageFailureLog();
	// Lift the `@alt` note from the ENGINE render, before the capture frame
	// sanitizes it away — see the altText note in the slide loop below.
	let describeRecord = await slideChannelRecord(render.html);
	const { frame, dispose, stepCounts } = await createCaptureFrame(render);
	try {
	// Every step page of a slide is that slide, so it carries the slide's description.
	if (stepCounts) describeRecord = stretchByStepPages(describeRecord, stepCounts);
	const { sections, fontEmbedCSS } = await sectionsOf(frame, opts?.fonts);
	await recordUnreachableAssets(sections, log);
	// The record and the rasterized sections come from two different splits of the same
	// render, and the alt text below binds them BY INDEX. If they ever disagree on length,
	// every slide past the divergence gets someone else's description — a silent
	// mis-binding that reads as correct. The webpage export treats exactly this parity as
	// its correctness gate; say so here too rather than trusting the index.
	if (describeRecord.length !== sections.length) {
		console.warn(
			`[deck-export] describe-record/slide mismatch (${describeRecord.length} vs ${sections.length}); ` +
				'falling back to neutral alt text rather than risk mis-bound descriptions.',
		);
		describeRecord.length = 0;
	}
	const { eng, summary } = provenance(meta, sections.length);
	// The author is the deck's own `author:` line, or none: the program is the file's Application, not its author.
	const author = meta?.author || '';
	const props = { title: (name || 'deck').trim(), subject: summary, ...(author ? { author } : {}), company: `Feybon · ${eng}` };
	// The deck's @size geometry, in px. Calco's writer sets the slide aspect from it (`pptxPageSize`): 16:9 is
	// PowerPoint's wide slide, and a portrait or square deck keeps its aspect, so the picture full-bleeds.
	const { w: width, h: height } = slideGeom(sections[0]);
	const size = { width, height };
	// The alt text for slide i, read from the RECORD rather than from the rasterized
	// section (see the note below).
	const altTextFor = (i) => (describeRecord[i]?.description || '').trim() || `Slide ${i + 1}`;
	if (canUsePptxWorker()) {
		try {
			const blob = await withEmbeddedSource(await buildPptxViaWorker(sections, fontEmbedCSS, { size, props }, altTextFor, onStatus, log, images), 'pptx', opts?.embedSource, onStatus);
			download(blob, safeName(name) + '.pptx');
			return missingImageReason(log);
		} catch (e) {
			// The deck must never be lost to the fast lane — rebuild on this thread.
			console.warn('[feybon-export] PPTX worker failed (' + (e?.message || e) + ') — falling back to the main-thread build.');
		}
	}
	const [{ writePptx }, { readLinks }, { default: JSZip }] = await Promise.all([import('@/lib/calco/pptx'), import('@/lib/calco/reader'), import('jszip')]);
	const slides = [];
	await photographSlides(sections, onStatus, {
		shoot: (section) => shootSlidePicture(section, fontEmbedCSS, 'pptx', log, images),
		// Alt text: the slide's own `@alt` note, else a neutral "Slide N".
		//
		// Read from the RECORD, not from the rasterized section. `sections` comes out of
		// the capture frame, and that frame sanitizes — `sanitizeSlideHtml` deletes comment
		// nodes, which is where `@alt` lives. So every PowerPoint export handed screen
		// readers "Slide 1" while the author's description sat intact in the engine render
		// one step upstream. Same root cause as the webpage export's lost notes; the record
		// is lifted before the frame exists.
		// The slide's links, as clear clickable boxes over the picture: the links a deck may carry, as the CLI's picture
		// export writes them (lib/core/office-links.js).
		place: async (i, blob) => slides.push({ image: new Uint8Array(await blob.arrayBuffer()), frames: [], description: altTextFor(i), links: officeLinksCore.linkAreas(readLinks(sections[i])) }),
	});
	if (onStatus) onStatus('Building .pptx…', { current: sections.length, total: sections.length });
	// Calco's writer, as the worker lane runs it (pptx-assemble-worker.js); our own `download`, because the
	// blob has to pass through the re-openable step first.
	const bytes = await writePptx(JSZip, { ...size, ...props, slides }, 'uint8array');
	const built = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
	download(await withEmbeddedSource(built, 'pptx', opts?.embedSource, onStatus), safeName(name) + '.pptx');
	// Same contract as exportPdf: a picture the capture could not load costs the image,
	// never the export — and the author is told, because a silent hole is worse than a
	// loud failure.
	return missingImageReason(log);
	} finally { dispose(); }
}

// ── Office through Calco: .odp (both modes) and the editable .pptx ─────────────
// The browser sibling of the CLI's lib/export/office-export.js: the same library, the
// same deck model, the same writers, so the two emit the same kind of file. Calco
// (`@laticent/calco`, engineering/decisions/2026-10-06-calco-office-export-library.md)
// reads each slide's paragraphs and hides them INSIDE the capture fixups — the one
// moment the slide is laid out at its own size and visible, the same moment the PDF
// text layer measures — so html-to-image photographs the slide without its text. The
// plain `.pptx` stays on `exportPptx` above.

const OFFICE = {
	odp: { label: 'LibreOffice', ext: 'odp', mime: 'application/vnd.oasis.opendocument.presentation' },
	pptx: { label: 'PowerPoint', ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
};

/**
 * Export through Calco. `format` is 'odp' or 'pptx'; `opts.editable` turns every paragraph
 * into a text box; `opts.embedSource` (PowerPoint only) carries the `.feybon`.
 */
export async function exportOffice(format, render, name, onStatus, meta, opts) {
	const images = opts?.images || null;
	const kind = OFFICE[format];
	if (!kind) throw new Error(`Unknown office format: ${format}`);
	const editable = !!opts?.editable;
	if (onStatus) onStatus(`Preparing ${kind.label}…`);
	const log = createImageFailureLog();
	// Notes and descriptions come from the ENGINE render, before the capture frame
	// sanitizes the comments they live in away (see exportPptx).
	const record = await slideChannelRecord(render.html);
	// "Strip speaker notes" (the CLI's --strip-notes): the notes pane stays empty. The
	// descriptions are alt text, not private, so they still ride (#1833).
	if (opts?.stripNotes) for (const r of record) if (r) r.note = null;
	// The notes field PowerPoint and Impress carry: the speaker note, then the handout note labeled `Handout:`
	// (lib/authoring/notes-core.js `withHandoutNotes`, the CLI's same join). The handout survives the strip above.
	const { notesCore } = await import('../../../playground/authoring-door.js').then((door) => door.loadAuthoring());
	const officeNotes = (r) => (r ? notesCore.withHandoutNotes([r.note], [r.handout ?? null])[0] : null);
	const { frame, dispose, stepCounts } = await createCaptureFrame(render);
	try {
		// Every step page carries its slide's notes and description, as the CLI's `--steps` does.
		if (stepCounts) {
			const stretched = stretchByStepPages(record, stepCounts);
			record.splice(0, record.length, ...stretched);
		}
		// Only the editable file has text boxes for a glyph to ride in; a picture-per-slide file draws the page as it is.
		const iconShapes = officeIconsCore.iconsAsShapes({ format, editable });
		const { sections, fontEmbedCSS } = await sectionsOf(frame, opts?.fonts, { iconShapes });
		await recordUnreachableAssets(sections, log);
		if (record.length !== sections.length) {
			console.warn(`[deck-export] slide record/slide mismatch (${record.length} vs ${sections.length}); exporting without notes and descriptions rather than risk mis-binding them.`);
			record.length = 0;
		}
		const calco = await import('@/lib/calco');
		let slides = [];
		let backgrounds;
		let theme;
		const unreadable = [];
		const unembeddedFonts = [];
		const progress = (i) => {
			if (onStatus) onStatus(`Rendering slide ${i + 1} of ${sections.length}…`, { current: i, total: sections.length });
		};
		if (editable) {
			// The same capture the CLI runs (`captureOfficeSlides`): shared backgrounds, a foreground over transparency,
			// pictures cropped out of it. The Studio is only the host that gives it two verbs. The fixups wrap the WHOLE
			// slide, because the reader needs the slide laid out at its own size and visible, as the photographs do.
			let now = null;
			const host = {
				run: async (i, fn, arg) => fn(sections[i], arg),
				shoot: async (i, kind) => {
					const canvas = await shootSection(sections[i], now.pixelRatio, fontEmbedCSS, log, 'screen');
					// A background is a picture to store, and so is the whole slide a slide falls back to: a photograph is a JPEG.
					// The foreground carries transparency, which only a PNG keeps.
					const blob = kind === 'foreground' ? await canvasToPng(canvas) : await canvasToPictureBlob(canvas, kind === 'full' && (await slideIsPhoto(sections[i], images)), images);
					return new Uint8Array(await blob.arrayBuffer());
				},
				guard: async (i, fn) => {
					progress(i);
					try {
						return await withCaptureFixups(
							sections[i],
							async (w, h, pixelRatio) => {
								now = { w, h, pixelRatio };
								try {
									return await fn();
								} catch (e) {
									// A slide the reader cannot read still exports, as a picture: the picture is the deliverable,
									// the text boxes are the improvement.
									console.warn(`[deck-export] slide ${i + 1} exports as a picture: ${e?.message || e}`);
									unreadable.push(i + 1);
									for (const undo of [calco.restoreSplit, calco.restoreSlide]) {
										try {
											undo(sections[i]);
										} catch {}
									}
									return { image: await host.shoot(i, 'full'), frames: [], shapes: [] };
								} finally {
									now = null;
								}
							},
							undefined,
							format,
							'screen',
						);
					} catch (e) {
						throw captureError(e);
					} finally {
						// Yield so the progress paints and input stays live between slides.
						await new Promise((r) => setTimeout(r));
					}
				},
			};
			const captured = await calco.captureOfficeSlides(host, sections.length, { paintBehind: 'whole', pictures: officePicturePolicy(images), palette: officePolicyCore.OFFICE_PALETTE, css: installCssReader(), svgMatrix: installSvgMatrix(), onWarn: (m) => console.warn(`[deck-export] ${m}`) });
			// A run's link survives only if a deck may carry it, with its real address as its tooltip (lib/core/office-links.js).
			officeLinksCore.filterRunLinks(captured.slides);
			slides = captured.slides.map((sl, i) => ({ ...sl, notes: officeNotes(record[i]), description: (record[i]?.description || '').trim() || null }));
			backgrounds = captured.backgrounds;
			theme = captured.theme;
		} else {
			await photographSlides(sections, onStatus, {
				shoot: (section) => shootSlidePicture(section, fontEmbedCSS, format, log, images),
				place: async (i, blob) => slides.push({ image: new Uint8Array(await blob.arrayBuffer()), frames: [], shapes: [], notes: officeNotes(record[i]), description: (record[i]?.description || '').trim() || null, links: officeLinksCore.linkAreas(calco.readLinks(sections[i])) }),
			});
		}
		const { eng, summary } = provenance(meta, sections.length);
		const { w, h } = slideGeom(sections[0]);
		const deck = { width: w, height: h, slides, ...(backgrounds?.length ? { backgrounds } : {}), ...(theme ? { theme } : {}), title: (name || 'deck').trim(), subject: summary, ...(meta?.author ? { author: meta.author } : {}), company: `Feybon · ${eng}` };
		if (editable) {
			if (onStatus) onStatus('Embedding fonts…', { current: sections.length, total: sections.length });
			const { calcoFontHost } = await import('./calco-font-host.js');
			// A face left out is reported with the export, not dropped: the reader's office suite will use its own font for that text.
			const skippedFonts = new Map();
			// The `font-embedding:` policy for text, as the command line's editable export reads it (lib/export/office-export.js): `exact` cuts a face to the
			// characters the deck draws in it, `used` and `full` keep the whole face, `system` embeds nothing. Emoji are not embedded: see there.
			deck.fonts = await calco.prepareFonts(deck, await calcoFontHost(fontPolicyCore.resolveFontPolicy(opts?.fonts).text), (face, why) => {
				// Named with its slant: "Outfit italic" is missing, not Outfit, which embeds fine.
				const label = face.italic ? `${face.family} italic` : face.family;
				if (!skippedFonts.has(label)) skippedFonts.set(label, why);
			});
			if (skippedFonts.size) {
				const names = [...skippedFonts.keys()].map((f) => `“${f}”`).join(', ');
				console.warn(`[deck-export] fonts not embedded (${names}): the reader's office suite will substitute its own.`);
				unembeddedFonts.push(...skippedFonts.keys());
			}
		}
		if (onStatus) onStatus(`Building .${kind.ext}…`, { current: sections.length, total: sections.length });
		const bytes =
			format === 'odp'
				? await calco.writeOdp((await import('jszip')).default, deck, 'uint8array')
				: await calco.writePptx((await import('jszip')).default, deck, 'uint8array');
		let blob = new Blob([bytes], { type: kind.mime });
		// Re-openable is a PowerPoint feature (embedded-source.ts writes an OPC part).
		if (format === 'pptx') blob = await withEmbeddedSource(blob, 'pptx', opts?.embedSource, onStatus);
		download(blob, `${safeName(name)}.${kind.ext}`);
		const imageReason = missingImageReason(log);
		const parts = [];
		if (unreadable.length) parts.push(`${unreadable.length === 1 ? `slide ${unreadable[0]} is` : `slides ${unreadable.join(', ')} are`} one picture in the file, not editable`);
		if (imageReason) parts.push(imageReason);
		if (unembeddedFonts.length) {
			const names = unembeddedFonts.map((f) => `“${f}”`).join(', ');
			parts.push(`${names} ${unembeddedFonts.length === 1 ? 'is' : 'are'} not embedded, so ${kind.label} uses its own font for that text where the font is missing`);
		}
		return parts.length ? parts.join('; ') : imageReason;
	} finally {
		dispose();
	}
}

// ── Print (vector, selectable — the browser's own PDF engine) ─────────────────
export function exportPrint(frame, meta) {
	const win = frame?.contentWindow;
	if (!win) throw new Error('Preview not ready yet.');
	// Chromium's print-to-PDF carries only one document-property field we can set:
	// the title (it hard-sets Producer/Creator itself). Encode the engine into it
	// so a vector Print PDF is still tellable apart — it also becomes the suggested
	// filename in the dialog, which is the behavior authors expect.
	const doc = frame.contentDocument;
	if (doc && meta) doc.title = `${(meta.deck || 'deck').trim()} · ${engineLabel(meta.engine)}`;
	win.focus();
	win.print();
}

// ── Standalone chart SVG ──────────────────────────────────────────────────────
// Lift each keyed chart (pie/radar/map/cohort quadrant) out of the deck as a
// self-contained .svg — the diagram, spine, and key are already one <svg>, so
// the export flattens its COMPUTED colors to literals (no theme CSS needed) and
// embeds the fonts it uses. Shares the core (lib/.../standalone-svg.js) with the
// CLI sibling tools/export-chart-svg.js — in the browser via the esbuild ESM
// bundle standalone-svg.generated.js (the raw CJS module can't be imported in
// `astro dev`, same as the theme/layout/authoring cores).

// Keep only the @font-face blocks for families the chart actually uses, so the
// downloaded chart carries 2–3 faces, not all 17.
function subsetFontFaceCss(css, families) {
	if (!families?.length) return '';
	const want = new Set(families.map((f) => String(f).toLowerCase()));
	return (css.match(/@font-face\{[^}]*\}/g) || [])
		.filter((block) => {
			const m = block.match(/font-family:\s*'([^']+)'/i);
			return m && want.has(m[1].toLowerCase());
		})
		.join('\n');
}

// The chart `<svg>` on the slide the editor cursor is in, or null. The controller
// The cursor's slide is marked `.db-active` in the preview (cursor↔slide sync),
// so these gate the export to "the chart you're looking at".
//
// NOTHING CALLS THEM TODAY. `activeChartSvg` and `exportChart` are exported here and
// imported nowhere — measured across docs/src, lib, tools and test, and across the
// built site, where the only chunk carrying the symbols is this one and the string
// "Export chart" does not appear at all. This comment used to say they "drive the
// Export menu's 'Export chart' entry"; there is no such entry. The LIVE chart-SVG
// path is the image-set ZIP below (`core.KEYED_CHART_LAYOUTS`), which ShareSheet
// reaches. Left in place rather than deleted — it is a complete, working single-chart
// export waiting on a menu — but the claim is corrected, and it now reads the same
// projected catalog as the live path so it cannot rot while it waits.
// See engineering/decisions/2026-09-13-projected-rosters.md.
//
// `CLEAN_SVG_LAYOUTS` are the charts that render as a
// SINGLE self-contained <svg> (diagram + in-svg legend) → exported as crisp
// standalone vector. Every OTHER chart-frame slide (gantt/kanban/progress/journey/
// state-chart/roadmap/timeline/word-cloud) is HTML/CSS or mixed → exported as a
// high-res PNG, rasterized in-browser by the SAME html-to-image path the
// one-click PDF/PPTX uses (it renders these charts faithfully).
// Projected from each manifest's `projection.figure === "svg"`. This module already
// single-sources the OTHER half of the same fact 180 lines below — `core.KEYED_CHART_LAYOUTS`
// off the image-set bundle — while keeping its own literal up here: one file, two rosters,
// the same twelve names. Both now read the one catalog.
const CLEAN_SVG_LAYOUTS = SVG_CHART_LAYOUTS;

// The cursor's active chart slide (ANY `chart-frame` section), or null. Its only
// caller is `activeChartSvg` just below, which nothing calls either — so this drives
// no menu visibility today; the comment said it did, for the same absent "Export
// chart" entry. See the note above `CLEAN_SVG_LAYOUTS` and
// engineering/decisions/2026-09-13-projected-rosters.md.
export function activeChartSection(frame) {
	const sec = frame?.contentDocument?.querySelector('.feybon > section.db-active');
	return sec?.classList.contains('chart-frame') ? sec : null;
}

// The keyed single-`<svg>` chart on the cursor's active slide, or null (SVG tier).
export function activeChartSvg(frame) {
	const sec = activeChartSection(frame);
	if (!sec || !CLEAN_SVG_LAYOUTS.some((c) => sec.classList.contains(c))) return null;
	return sec.querySelector('svg[viewBox]');
}

function dataUrlToBlob(dataUrl) {
	const [head, b64] = dataUrl.split(',');
	const mime = head.match(/data:([^;]+)/)?.[1] || 'image/png';
	const bin = atob(b64);
	const arr = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
	return new Blob([arr], { type: mime });
}

/**
 * One rendered slide as a small JPEG data URL, for the Studio chat's `render_slide`: a look for the
 * model, never an export. It reuses the export's capture (the same frame, fonts and fixups) so the
 * model sees what an export would draw, and it changes nothing any export writes. It embeds and loads only the faces
 * this slide draws (`sectionsOf`'s `only`), so a look at a title slide does not fetch every vendored font.
 * `index` is the rendered section (0-based); `url` is null when the deck has no such section.
 */
export async function rasterizeSlidePreview(render, index, maxWidth = 768) {
	const { frame, dispose } = await createCaptureFrame(render, { previewFonts: true });
	try {
		// `only`: the fonts this one slide draws, not the whole block (`sectionsOf`).
		const { sections, fontEmbedCSS, vendored } = await sectionsOf(frame, undefined, { only: index });
		const section = sections[index];
		if (!section) return { url: null, sections: sections.length };
		const ratio = Math.min(1, maxWidth / slideGeom(section).w);
		const url = await withCaptureFixups(
			section,
			async (_w, _h, pixelRatio) => {
				// `hostFamilies`: the one-slide sheet is every face this slide draws, so the camera leaves out the page's vendored rules
				// for those families (lib/core/slide-camera.mjs `withoutHostFamilies`): it fetched and inlined 16 of them for a title
				// slide. Unset when `sectionsOf` fell back to the whole block.
				const canvas = await shootSection(section, pixelRatio, fontEmbedCSS, null, 'export', { hostFamilies: vendored ?? null });
				return blobToDataUri(new Blob([await sharedPictureEncoder().encode(canvas, { type: 'jpeg', quality: 80 })], { type: 'image/jpeg' }));
			},
			ratio,
			// JPEG has no alpha, so its corners are squared the way a JPEG export squares them
			// (lib/core/corner-export-capability.mjs); 'png' would show the model corners export never draws.
			'jpeg',
		);
		return { url, sections: sections.length };
	} finally {
		dispose();
	}
}

// Export the chart on slide `activeIndex` (the cursor's slide — its index is read
// from the live preview by the caller, since the capture host has no cursor). SVG
// tier: a single self-contained <svg> (piechart/radar/map/quadrant/funnel) flattens
// to a standalone, theme-free vector. PNG tier: every other chart-frame slide
// rasterizes via the shared html-to-image path. Both run against the dedicated
// capture host (laid out + ungated), so a chart exports correctly even from the
// phone Edit tab. `render` is the engine result (see exportPdf).
export async function exportChart(render, activeIndex, name, onStatus) {
	const { frame, dispose } = await createCaptureFrame(render);
	try {
		const doc = frame.contentDocument;
		const win = frame.contentWindow;
		const sec = doc.querySelectorAll('.feybon>section')[activeIndex];
		if (!sec?.classList.contains('chart-frame')) throw new Error('Put the cursor in a slide that has a chart.');
		const svg = CLEAN_SVG_LAYOUTS.some((c) => sec.classList.contains(c)) ? sec.querySelector('svg[viewBox]') : null;
		if (svg) {
			const [core, fontMod] = await Promise.all([
				import('../../../playground/standalone-svg.generated.js'),
				import('../../../playground/font-embed.js'),
			]);
			const { flattenSvgStyles, collectFontFamilies, finalizeStandaloneSvg } = core;
			const { buildFontEmbedCss, ensureFontsLoaded } = fontMod;
			// Embed the faces + wait for them, so the nodes lay out with the real font
			// before we read computed styles (mirrors the PDF/PPTX path).
			const fontCssAll = await buildFontEmbedCss(deckTextOf(doc));
			await ensureFontsLoaded(doc, fontCssAll);
			const markup = new XMLSerializer().serializeToString(flattenSvgStyles(svg, win, { collectTokens: true }));
			const fontFaceCss = subsetFontFaceCss(fontCssAll, collectFontFamilies(markup));
			const out = finalizeStandaloneSvg(markup, { fontFaceCss });
			download(new Blob([out], { type: 'image/svg+xml;charset=utf-8' }), `${safeName(name)}-chart.svg`);
			if (onStatus) onStatus('Chart downloaded as SVG.');
			return;
		}
		// PNG tier — rasterize the chart slide via the shared html-to-image path.
		if (onStatus) onStatus('Rasterizing chart…');
		const { fontEmbedCSS } = await sectionsOf(frame);
		// This lane carries the failure log too. An unreachable image no longer throws, so
		// without it a chart would download silently minus its picture — the exact silent
		// hole the degradation exists to prevent, on the one door that had no log.
		const log = createImageFailureLog();
		await recordUnreachableAssets([sec], log);
		// Destination is a `.png`, so the corner survives — the same slide must not come out
		// rounded through the image set and square through this door.
		const dataUrl = await rasterizeSection(sec, fontEmbedCSS, 'png', log);
		download(dataUrlToBlob(dataUrl), `${safeName(name)}-chart.png`);
		if (onStatus) onStatus('Chart downloaded as PNG.');
		return missingImageReason(log);
	} finally { dispose(); }
}

// ── Image set (a .zip of one image per slide) ─────────────────────────────────
// Photograph one slide, and write it in the chosen format at the image-set size preset and, when the set has thumbnails, at the
// thumbnail scale too (both already OOM-capped by the shared kernel). `encoded` settles to `[image, thumbnail or null]`.
function shootImageSetPicture(section, fontEmbedCSS, format, quality, { pixelRatio, thumbRatio }, FORMAT_META, log) {
	const { mime } = FORMAT_META[format] || FORMAT_META.png;
	const write = async (canvas) => {
		// PNG and JPEG go through the shared writers in the worker pool, so the set is the same bytes in every browser and the CLI's.
		// The JPEG writer lands transparency on white: JPEG has no alpha channel, and the browser's own encode painted it BLACK.
		// WebP is lossy but DOES carry alpha, so it keeps the corner the capability table says it can hold
		// (lib/core/corner-export-capability.mjs); it has no shared writer, and the browser encodes it.
		if (mime === 'image/png' || mime === 'image/jpeg') {
			const written = mime === 'image/png' ? { type: 'png' } : { type: 'jpeg', quality: Math.min(100, Math.max(1, Math.round(quality))) };
			return new Blob([await sharedPictureEncoder().encode(canvas, written)], { type: mime });
		}
		const q = Math.min(1, Math.max(0.01, quality / 100));
		const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null'))), mime, q));
		// canvas.toBlob MUST fall back to image/png when the UA can't encode the requested type
		// (e.g. WebP on older Safari / some WebViews). Reject rather than let the zip ship a `.webp`
		// full of PNG bytes with a manifest that claims WebP — a clear error beats a silent mislabel.
		if (blob.type !== mime) throw new Error(`This browser can't encode ${mime}. Try PNG.`);
		return blob;
	};
	return shootThenEncode(section, fontEmbedCSS, log, { cornerTarget: format, face: 'screen', pixelRatio, thumbRatio, freeCanvas: shotPlan().freeEarly, encode: (canvas, _seen, thumb) => Promise.all([write(canvas), thumb ? write(thumb) : null]) });
}

// Export the whole deck as an image set — a .zip of one raster per slide plus
// opt-in thumbnails and standalone chart/diagram SVGs. The zip layout, naming,
// size-preset math, and manifest come from the SHARED kernel (image-set-core,
// generated from lib/export/image-set.js), the same contract the CLI's `.zip`
// output uses — so the Studio and CLI emit the same set. `render` is the engine
// result (see exportPdf); `opts` is the raw tuning config from the options panel.
export async function exportImageSet(render, name, opts, onStatus, svgRender, meta) {
	const core = await import('../../../playground/image-set-core.generated.js');
	const options = core.normalizeImageSetOptions(opts);
	const log = createImageFailureLog();
	const { frame, dispose } = await createCaptureFrame(render);
	try {
		const { sections, fontEmbedCSS } = await sectionsOf(frame, opts?.fonts);
		if (!sections.length) throw new Error('Nothing to export — the deck rendered no slides.');
		await recordUnreachableAssets(sections, log);
		const { w, h } = slideGeom(sections[0]);
		const scale = core.resolveRasterScale(options.size, w, h);
		// Pass the resolved raster scale so a thumbnail can never come out bigger than the full
		// image it thumbnails (matches the CLI + the manifest's recorded thumb dims).
		const thumbScale = core.resolveThumbScale(options.thumbWidth, w, scale);

		// (1) Full raster per slide, at the size preset, and (2) its thumbnail: drawn from the same shot, or in a second round (`shotPlan`).
		const images = [];
		const thumbs = [];
		const { sharedShot } = shotPlan();
		const ratios = { pixelRatio: scale, thumbRatio: options.thumbnails && sharedShot ? thumbScale : undefined };
		await photographSlides(sections, onStatus, {
			shoot: (section) => shootImageSetPicture(section, fontEmbedCSS, options.format, options.quality, ratios, core.FORMAT_META, log),
			place: (i, [image, thumb]) => {
				images[i] = image;
				if (thumb) thumbs[i] = thumb;
			},
		});
		if (options.thumbnails && !sharedShot) {
			await photographSlides(sections, onStatus, {
				what: 'thumbnail',
				shoot: (section) => shootImageSetPicture(section, fontEmbedCSS, options.format, options.quality, { pixelRatio: thumbScale }, core.FORMAT_META, log),
				place: (i, [thumb]) => {
					thumbs[i] = thumb;
				},
			});
		}

		// (3) Standalone vector assets. The SVG "look" (transparent/light/dark/print) renders
		// the chart/diagram independent of the slides. When it differs, `svgRender` is a SECOND
		// full engine render (buildDeckRender, in shareImageSet) in that look — so the print
		// texture defs, dark palette, and Mermaid re-bake are all correct, exactly as if the
		// deck were exported in that mode. A post-hoc in-page class/palette toggle can't do that
		// reliably (the light render's frame lacks the print pattern defs). Extract from the look
		// render's own capture frame; else from the slide frame.
		const svgs = [];
		if (options.extractSvg) {
			const { frame: svgFrame, dispose: disposeSvg } = svgRender ? await createCaptureFrame(svgRender) : { frame, dispose: null };
			try {
				const svgSections = svgRender ? (await sectionsOf(svgFrame)).sections : sections;
				const svgWin = svgFrame.contentWindow;
				const [svgCore, fontMod] = await Promise.all([
					import('../../../playground/standalone-svg.generated.js'),
					import('../../../playground/font-embed.js'),
				]);
				const { flattenSvgStyles, collectFontFamilies, finalizeStandaloneSvg } = svgCore;
				const { buildFontEmbedCss, ensureFontsLoaded } = fontMod;
				const fontCssAll = await buildFontEmbedCss(deckTextOf(svgFrame.contentDocument));
				await ensureFontsLoaded(svgFrame.contentDocument, fontCssAll);
				// The canvas baked behind each standalone SVG (null = transparent) — the SAME
				// neutral literals the CLI uses, via the shared kernel.
				const svgBg = core.svgBackgroundFill(options.svgBackground);
				svgSections.forEach((sec, si) => {
					const targets = [];
					// A drawn plugin's figure carries the host's marker on every surface — the CLI
					// bake's wrapper and the browser pass's container alike
					// (lib/plugins/mermaid/mermaid.bake.js, mermaid.hydrate.js) — so the Studio
					// extracts the same diagrams the CLI does. (An error box has no marker.)
					sec.querySelectorAll('[data-feybon-figure] svg').forEach((s) => { targets.push([s, 'diagram', null]); });
					// Single-sourced with the CLI via the kernel (core.KEYED_CHART_LAYOUTS) so the two
					// surfaces can't drift on which sections yield a standalone chart / its chartType.
					if (sec.classList.contains('chart-frame') && core.KEYED_CHART_LAYOUTS.some((c) => sec.classList.contains(c))) {
						// The keyed chart's layout class (piechart/radar/…) is the manifest's chartType.
						const ct = core.KEYED_CHART_LAYOUTS.find((c) => sec.classList.contains(c)) || null;
						sec.querySelectorAll('svg[viewBox]').forEach((s) => { targets.push([s, 'chart', ct]); });
					}
					for (const [svg, kind, chartType] of targets) {
						try {
							const markup = new XMLSerializer().serializeToString(flattenSvgStyles(svg, svgWin, { collectTokens: true }));
							const fontFaceCss = subsetFontFaceCss(fontCssAll, collectFontFamilies(markup));
							svgs.push({ slide: si + 1, kind, chartType: chartType || null, svg: finalizeStandaloneSvg(markup, { fontFaceCss, background: svgBg }) });
						} catch (_e) { /* skip one un-flattenable svg rather than fail the export */ }
					}
				});
			} finally {
				if (disposeSvg) disposeSvg();
			}
		}

		// (4) Pack via the shared kernel → a single .zip.
		if (onStatus) onStatus('Building .zip…', { current: sections.length, total: sections.length });
		const { default: JSZip } = await import('jszip');
		// Per-slide titles (first heading) for the manifest — from the slide-render frame.
		const slideTitles = Array.from(sections, (sec) => {
			const hh = sec.querySelector('h1, h2, h3');
			return (hh?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
		});
		// Embed the effective print DPI into the full-slide PNG/JPEG bytes (the same pHYs / JFIF
		// the CLI writes) so they drop into a print document at the right size. Blobs → Uint8Array.
		const dpi = core.dpiFor(Math.round(w * scale), Math.round(h * scale));
		const imageBytes = await Promise.all(images.map(async (b) =>
			core.embedRasterDpi(new Uint8Array(await b.arrayBuffer()), options.format, dpi)));
		const plan = core.assembleImageSetPlan({
			name, options, geom: { w, h }, scale,
			images: imageBytes, thumbs, svgs,
			// Title fallback mirrors the CLI: front-matter title → first slide heading → filename.
			title: meta?.title || slideTitles.find(Boolean) || name,
			palette: meta?.palette, engineVersion: meta?.engineVersion,
			createdAt: new Date().toISOString(), slideTitles,
			generator: 'studio',
		});
		const zip = new JSZip();
		core.addPlanToZip(zip, plan);
		const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
		download(blob, plan.slug + '.zip');
		if (onStatus) onStatus('Image set downloaded.');
		// See exportPdf: an unreachable image costs the picture, not the export.
		return missingImageReason(log);
	} finally { dispose(); }
}
