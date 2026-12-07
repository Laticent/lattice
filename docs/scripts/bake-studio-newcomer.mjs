#!/usr/bin/env node
// Bake the STUDIO NEWCOMER'S FIRST WRITE: the parts of the document the Studio's live preview writes
// for a first-time visitor (the welcome deck, slide 1, palette cuoio), and the host state the
// renderer keeps after writing it. The page fetches it from the head; the preview's renderer writes
// it as soon as the island mounts, before the engine has evaluated, and the first real render then
// patches the same document in place (single-slide-render.ts `adoptBake`).
//
// Decision: engineering/decisions/2026-11-08-studio-newcomer-bake.md (option A). Why PARTS and not a
// finished document: the document carries a per-page-load script nonce, this origin's font policy and
// a blob URL for the shared sheet. A finished file would freeze all three. The renderer that adopts
// the bake builds the document itself with its own `srcdoc()`, so none of them is in the file.
//
// HOW IT STAYS THE SAME WRITE. It is not a second model of the render. It runs the Studio's own
// renderer (`createSingleSlideRenderer`, with the flags DeckPreview gives the editing preview) against
// the engine and themes this build just staged, in a jsdom window, with the arguments StudioShell
// passes for the welcome deck. The renderer's `captureWrite` hook hands over the parts of the full
// write; the host fields after it are the state. The e2e spec `studio-newcomer-bake.spec.ts` asserts
// that the live first render PATCHES the adopted document, which fails if any argument here drifts
// from StudioShell's.
//
// Runs after `astro build`. Reads the Studio's options from `dist/studio/index.html` (the
// `data-studio-boot` block and the island's props) and writes `studio-newcomer/<mode>.json` beside the
// runtime, in the content-hashed `dist/playground/v/<hash>/`. A failure FAILS THE BUILD.
//
// Usage: node scripts/bake-studio-newcomer.mjs [--dist <dir>]

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { neededModules, scanDocument } from '../../lib/core/style-needs-scan.mjs';
import { NEWCOMER_PREVIEW_FILE, PREPARED_PREVIEW_FILE } from '../src/lib/theme-font-urls.mjs';
import { bakeVite, bakeWindow, DOCS, deserialize, distDir, importEngine, ORIGIN, paneBackground, unescapeAttr } from './lib/bake-harness.mjs';

const rootRequire = createRequire(path.join(DOCS, '..', 'package.json'));

const DIST = distDir();
const PALETTE = 'cuoio';
const MODES = ['light', 'dark'];

/**
 * THE NEWCOMER'S CUT (preview-sheet.ts): the prepared preview sheet narrowed to the style modules the welcome
 * slide needs. The shipped scanner names them from the slide this bake just wrote, with the runtime tokens the
 * frame's scripts add later (lib/core/style-needs-scan.mjs, tools/style-needs-lattice.js); the floor and the
 * always-needed modules come too, closed over `requires`, as sync-playground-assets.mjs closes the floor. A rule
 * stays when its selector belongs to one of those modules, or to no module at all (the palette's own rules). The
 * prepared sheet scopes selectors under `article.lattice>section`, so each is matched in the module spelling too.
 * The first line names the sources the cut serves.
 */
function writeNewcomerCut(themesDir, slideHtml, keys) {
	const ix = rootRequire('./tools/style-needs-lattice.js').buildLatticeIndex();
	const prune = rootRequire('./lib/export/player-prune.js');
	const doc = new JSDOM(`<!doctype html><html data-mode="light" data-palette="${PALETTE}"><head></head><body>${slideHtml}</body></html>`).window.document;
	const flags = neededModules(ix.index, scanDocument(doc.documentElement), doc, ix.runtime);
	const need = new Set(ix.floor);
	ix.index.forEach((m, i) => {
		if (m.always || flags[i]) need.add(i);
	});
	for (const i of need) for (const j of ix.index[i].requires) need.add(j);
	const stylesDir = path.join(DOCS, '..', 'dist', 'styles-min');
	const inNeeded = new Set();
	const inAny = new Set();
	ix.modules.forEach((m, i) => {
		for (const sel of prune.collectBaseSelectors(fs.readFileSync(path.join(stylesDir, m.file), 'utf8'))) {
			inAny.add(sel);
			if (need.has(i)) inNeeded.add(sel);
		}
	});
	const spellings = (sel) => [sel, sel.replace(/^article\.lattice>section /, ''), sel.replace(/^article\.lattice>/, ''), sel.replace(/^article\.lattice>section(?=[\s.:[#>~+]|$)/, 'section')];
	const isUsed = (sel) => {
		const forms = spellings(sel);
		return forms.some((f) => inNeeded.has(f)) || !forms.some((f) => inAny.has(f));
	};
	const whole = fs.readFileSync(path.join(themesDir, PREPARED_PREVIEW_FILE), 'utf8');
	const cut = prune.prunePlayerCss(whole, isUsed);
	if (!cut.applied) throw new Error('bake-studio: the newcomer cut did not apply (css-tree missing?)');
	fs.writeFileSync(path.join(themesDir, NEWCOMER_PREVIEW_FILE), `/*lattice-newcomer:${[...keys].join(',')}*/\n${cut.css}`);
	console.log(`bake-studio-newcomer: ${NEWCOMER_PREVIEW_FILE} — ${need.size} of ${ix.modules.length} modules, ${cut.keptRules} of ${cut.totalRules} rules, ${(cut.css.length / 1024).toFixed(1)}KB of ${(whole.length / 1024).toFixed(1)}KB`);
}

/** The Studio island's `options` prop, as the page hands it to StudioShell. */
function readStudioOptions() {
	const html = fs.readFileSync(path.join(DIST, 'studio/index.html'), 'utf8');
	for (const m of html.matchAll(/<astro-island\b[^>]*>/g)) {
		const tag = m[0];
		if (!/component-url="[^"]*StudioIsland/.test(tag)) continue;
		const props = /\sprops="([^"]*)"/.exec(tag);
		if (!props) break;
		return deserialize(JSON.parse(unescapeAttr(props[1]))).options;
	}
	throw new Error('bake-studio: no StudioIsland props in dist/studio/index.html');
}

async function main() {
	const options = readStudioOptions();
	if (!options?.runtimeUrl || !options?.engineUrl || !options?.themeBase) throw new Error('bake-studio: the Studio options name no runtime, engine or theme base');
	const win = bakeWindow(DIST, '/studio/', PALETTE);
	// The shared sheet is a blob URL in the page; the bake carries the CSS text, so keep it inline here.
	const createObjectURL = URL.createObjectURL;
	URL.createObjectURL = undefined;
	await importEngine(DIST, options.engineUrl, win);
	const vite = await bakeVite();
	try {
		const { createSingleSlideRenderer, bakeSourceKey } = await vite.ssrLoadModule('/src/playground/single-slide-render.ts');
		const { DECKS, deckSource } = await vite.ssrLoadModule('/src/components/studio/decks.ts');
		const { splitSlides } = await vite.ssrLoadModule('/src/lib/deck-lint.ts');
		const { frontMatterBlock } = await vite.ssrLoadModule('/src/lib/front-matter.ts');
		const { SLIDE_SEP } = await vite.ssrLoadModule('/src/components/studio/deck-ops.ts');
		const { prepareNewcomerCss } = await vite.ssrLoadModule('/src/lib/preview-sheet.ts');
		const themesDir = path.join(DIST, new URL(options.themeBase, `${ORIGIN}/`).pathname);

		// The newcomer's deck, joined the way StudioShell joins it: `editorSample` is the front matter
		// plus the authored slides, and `editorSlideAlone` is the front matter plus the shown one.
		const deck = DECKS[0];
		const source = deckSource(deck);
		const fm = frontMatterBlock(source);
		const slides = splitSlides(source.slice(fm.length));
		const sample = fm + slides.join(SLIDE_SEP);
		const slideIndex = 0;
		// StudioShell's `previewDeckId`: the deck, the reader lens and the source epoch, which a first visit starts at 0.
		const deckId = `${deck.id}:full:0`;

		for (const mode of MODES) {
			win.document.documentElement.setAttribute('data-mode', mode);
			win.document.documentElement.style.setProperty('--bg-alt', paneBackground(PALETTE, mode));
			// The flags DeckPreview gives the Studio's editing preview: `scaleImages` always, `liveLayout` from StudioShell.
			const renderOnce = async () => {
				let parts = null;
				const renderer = createSingleSlideRenderer({ ...options, scaleImages: true, liveLayout: true, captureWrite: (w) => { parts = w; } });
				const el = win.document.createElement('div');
				win.document.body.appendChild(el);
				const res = await renderer.renderInto(el, sample, false, undefined, undefined, undefined, undefined, {
					slideIndex,
					slideCount: slides.length,
					slideMarkdown: fm + slides[slideIndex],
					deckId,
					focused: true,
					caretText: '',
					webOrigins: [],
				});
				renderer.dispose();
				el.remove();
				return { r: res, write: parts, host: el };
			};
			let { r, write, host } = await renderOnce();
			// Light renders from the prepared sheet: cut it to this slide, then bake the render the newcomer's page will
			// make, under the cut (its frame signature names the cut, so the upgrade later restyles, never patches).
			if (mode === 'light' && r.ok && write) {
				writeNewcomerCut(themesDir, write.html, [bakeSourceKey(sample), bakeSourceKey(fm + slides[slideIndex])]);
				const cut = await prepareNewcomerCss(options.themeBase, { upgrade: false });
				if (!cut) throw new Error('bake-studio: the newcomer cut did not load back');
				({ r, write, host } = await renderOnce());
				if (r.ok && write && write.css !== cut.css) throw new Error('bake-studio: the second render did not use the newcomer cut');
			}
			if (!r.ok || r.writePath !== 'write' || !write) throw new Error(`bake-studio: render failed (${mode}): ${r.error || r.writePath}`);
			if (write.html.includes(ORIGIN) || write.css.includes(ORIGIN)) throw new Error(`bake-studio: the write names the build's stand-in origin (${ORIGIN}) — a relative asset was resolved against it`);
			const bake = {
				v: 1,
				src: bakeSourceKey(sample),
				slideIndex,
				palette: PALETTE,
				flags: 'LI',
				runtimeUrl: options.runtimeUrl,
				write,
				host: { frameSig: host.__latticeFrameSig, restyleSig: host.__latticeRestyleSig, frameCss: host.__latticeFrameCss, shownSlide: host.__latticeShownSlide },
			};
			if (!bake.host.frameSig || !bake.host.restyleSig || !bake.host.frameCss || !bake.host.shownSlide) throw new Error(`bake-studio: the renderer kept no host state (${mode})`);
			// Beside the runtime it loads, in the content-hashed asset directory: a bake cached past a
			// deploy then still names the runtime it was made with, which `adoptBake` checks.
			const out = path.join(DIST, new URL(`studio-newcomer/${mode}.json`, new URL(options.runtimeUrl, `${ORIGIN}/`)).pathname);
			fs.mkdirSync(path.dirname(out), { recursive: true });
			const text = JSON.stringify(bake);
			fs.writeFileSync(out, text);
			console.log(`bake-studio-newcomer: ${path.relative(DOCS, out)} — ${deck.id} slide ${slideIndex + 1}, ${(text.length / 1024).toFixed(1)}KB (css ${(write.css.length / 1024).toFixed(1)}KB)`);
		}
	} finally {
		URL.createObjectURL = createObjectURL;
		await vite.close();
		win.close();
	}
}

main().catch((e) => {
	console.error(`bake-studio-newcomer FAILED: ${e?.stack || e}`);
	process.exit(1);
});
