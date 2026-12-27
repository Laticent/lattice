// Live narration from the component-aware DOM projection — the Studio Present twin
// of the CLI export's caption projection (2026-07-11-manifest-speech-contract.md).
//
// WHY this exists: read-aloud once had TWO producers that narrated the same deck
// DIFFERENTLY — Present flattened raw MARKDOWN (`slideToSpeech`), while the export
// narrated the rendered, component-aware DOM (`projectDeckToSpeech`). So a KPI tile
// read "…dollars. Total revenue." live but "Total revenue: … dollars" in the export;
// a hidden pull-quote gloss was spoken live but not exported; a QR URL was read live
// but stripped in the DOM. This runs the SAME shared kernel (`prose-projection.mjs`,
// via the player-core bundle) against Present's live slide DOM, so live and export
// draw narration from one source of truth. Charts keep their richer markdown narrator
// (`narrateChart`) on BOTH surfaces — the export now runs the same shared narrateChart
// per chart slide too (#902 Gap 1, lib/core/chart-narration.js), so the chart family is
// unified as well, not just prose.
//
// The projection is theme-invariant (it reads textContent, not computed style), so
// the render palette/mode only need to be VALID, not "correct" — we resolve them the
// same way the presenter stage doc does, for consistency.

import { pages } from '@laticent/lente';
import { mapInSlices } from '@/lib/in-slices';
import { currentPaletteMode, type SingleSlideOptions } from '@/playground/single-slide-render';
import { withoutAutoGlossary } from '../../../../lib/core/glossary-auto.mjs';
import { openDeck, pageRuns } from '../../../../lib/core/lente-host.mjs';
import { type ExtraTheme, liveDeckRender, loadDeckRenderFonts } from './deck-render';
import { paneRule } from './pane-pages';
import type { SceneRef } from './present-guide';

// The modules the projection loads on demand, named once so the idle warm-up fetches the same set
// Present does (`warmNarrationProjection`), with `buildDeckRender`'s own (`loadDeckRenderFonts`).
// A new `import()` here, or in `buildDeckRender`, belongs in that list too.
const loadDeckPreview = () => import('@/playground/deck-preview.js');
const loadPlayerCore = () => import('@/playground/player-core.generated.js');
const loadSanitizeSlide = () => import('@/lib/sanitize-slide-html.js');

/** Fetch Present's narration modules without projecting anything, so read-aloud works offline
 *  after a session that never presented. */
export function warmNarrationProjection(): Promise<unknown> {
	return Promise.all([loadDeckRenderFonts(), loadDeckPreview(), loadPlayerCore(), loadSanitizeSlide()]);
}

/**
 * Render the whole deck once and project each slide's DOM to natural narration
 * DISPLAY text — a per-slide `string[]` index-aligned to the slides in `source`
 * (joined `\n\n---\n\n`). Downstream `buildTrack` expands the display text to spoken
 * form, exactly as it does for a speaker note. Reuses the export's `buildDeckRender`
 * (engine + theme glue) and the shared `projectDeckToSpeech` (HARD RULE #1/#15) — no
 * projection byte lives twice. Async + dynamic-imported so the heavy engine/bundle
 * cost is paid only when Present actually opens.
 *
 * Each section is sanitized (HARD RULE #22 — the caller-sanitizes contract the
 * projection expects) before projecting. A section that fails to parse yields '' at
 * its index rather than dropping — dropping would misalign every later slide's
 * narration with its slide.
 */
export async function projectDeckSpeech(
	options: SingleSlideOptions,
	source: string,
	paletteOverride?: string,
	extraTheme?: ExtraTheme,
	extraCss?: string,
	modeOverride?: 'light' | 'dark',
): Promise<string[]> {
	return (await projectDeckScript(options, source, paletteOverride, extraTheme, extraCss, modeOverride)).map((s) => s.text);
}

/** A slide's narration text plus where its emphasis falls — what `projectDeckToScript` returns from
 *  the shared kernel, carried through the Studio so the LIVE reader spends the same beats the CLI
 *  export bakes. Without this the two producers disagree: an exported .vtt would hold after a bolded
 *  claim and Present would not, which is exactly the drift HARD RULE #1 exists to stop. */
export type SlideScript = {
	text: string;
	emphasis: readonly { start: number; end: number; weight: number }[];
	/** Where each sentence came from: the heading, paragraph, list item or table row the Guide focuses
	 *  as it is read (`bindingRefsFor`). Spans over `text`, so they hold only while it is the text read. */
	refs?: readonly SceneRef[];
};

/** `projectDeckSpeech`'s richer form — renders the deck, then projects each section to a script. */
export async function projectDeckScript(
	options: SingleSlideOptions,
	source: string,
	paletteOverride?: string,
	extraTheme?: ExtraTheme,
	extraCss?: string,
	modeOverride?: 'light' | 'dark',
): Promise<SlideScript[]> {
	const { palette, mode: docMode } = currentPaletteMode(paletteOverride);
	const mode = modeOverride ?? docMode;
	// `'live'`: the script is read off the markup's TEXT, and a photo's bytes are never part of it. Inline, an 18-photo
	// deck sanitized a 32.8 MB document here every time Present opened (1.4 s of main thread, profiled).
	const { html } = await liveDeckRender(options, source, palette, mode, extraTheme, extraCss);
	const { splitSections } = (await loadDeckPreview()) as unknown as {
		splitSections: (h: string) => string[];
	};
	const { runs, repeats } = shownRuns(source);
	// `glossary: auto` renders one or more sections the source does not contain, at the end. Drop it HERE, at
	// the one producer Present and the narration bake both read, so every narrator gets a list indexed
	// by authored slide and none of them stands its projection down for a slide nobody narrates. The
	// CLI trims the same section through the same kernel (feybon.js resolveReadAlong).
	const sections = withoutAutoGlossary(splitSections(html), runs.reduce((a, b) => a + b, 0), source);
	const scripts = await projectSectionsToScript(sections);
	// A split panes slide repeats its masthead on every page; the fold says it once, and needs each
	// later pane's masthead AS NARRATED to know exactly which words those are. A heading part's title is its own.
	const mastheads = repeats.some(Boolean) ? (await projectMastheads(sections)).map((m, i) => (repeats[i] ? m : '')) : undefined;
	return foldPages(scripts, runs, mastheads);
}

/** How many sections each SHOWN written slide renders as, in order: Lente's `pages` view grouped by slide
 *  (lib/core/lente-host.mjs `pageRuns`), heading parts and split panes each one, a slide that renders nothing (a leading
 *  link definition) 0. `buildDeckRender` has already dropped the hidden slides
 *  (engineering/decisions/2026-11-06-hidden-slides.md), and Present and the narration bake index this projection by
 *  shown slide, so a hidden slide is in neither list. `repeats[i]`: section i is a later pane of a split panes slide
 *  (piece > 0), which carries its slide's masthead again. */
function shownRuns(source: string): { runs: number[]; repeats: boolean[] } {
	const doc = openDeck(source);
	const pieces = paneRule(source);
	const runs = pageRuns(doc, { pieces, shown: true }).filter((_, i) => !doc.hidden(i));
	return { runs, repeats: pages(doc, { pieces }).map((p) => p.piece > 0) };
}

/** Each section's MASTHEAD (its `.cell-masthead`: eyebrow, title, subtitle) narrated alone, through
 *  the same kernel as the whole section, index-aligned; '' for a section without one. */
async function projectMastheads(sectionHtmls: string[]): Promise<string[]> {
	const parser = new DOMParser();
	const alone = sectionHtmls.map((h) => {
		const section = parser.parseFromString(h, 'text/html').querySelector('section');
		const masthead = section?.querySelector('.cell-masthead');
		if (!section || !masthead) return '';
		const shell = section.cloneNode(false) as Element;
		shell.appendChild(masthead.cloneNode(true));
		return shell.outerHTML;
	});
	const scripts = await projectSectionsToScript(alone.map((h) => h || '<section></section>'));
	return scripts.map((x, i) => (alone[i] ? x.text : ''));
}

/**
 * Fold the scripts of the sections one shown slide renders as back onto that ONE slide.
 *
 * The projection is per rendered SECTION, and every caller indexes it by shown slide: Present and the narration bake
 * refuse it outright when the two counts differ, and fall back to the markdown flatten. A split panes slide is several
 * sections, and so is a heading-split slide, so without this one such slide cost the whole deck its projected narration.
 * Folded, each slide narrates its pages in order, as one slide, and every later slide keeps its own projection; a slide
 * that renders nothing gets an empty script, so the next one keeps its place. The emphasis spans of a later page shift
 * by the text before them.
 *
 * `runs` is how many sections each shown slide renders as (`shownRuns`); `mastheads` (index-aligned with `scripts`)
 * holds the words a section REPEATS from its slide, as narrated: a later pane of a split panes slide carries the
 * slide's masthead again, and it is said once; every other section has '' (a heading part's title is its own).
 * Without `mastheads` nothing is cut.
 *
 * Folds ONLY when `runs` accounts for the section count exactly; anything else (a structural auto-split, which only the
 * render knows) leaves the scripts as they were, for the callers' own guard.
 */
export function foldPages(scripts: SlideScript[], runs: readonly number[], mastheads?: readonly string[]): SlideScript[] {
	if (runs.reduce((a, b) => a + b, 0) !== scripts.length) return scripts;
	const out: SlideScript[] = [];
	let at = 0;
	for (const n of runs) {
		out.push(foldRun(scripts.slice(at, at + n), mastheads?.slice(at, at + n)));
		at += n;
	}
	return out;
}

/** One slide's pages as one script. A slide that did not split keeps its script whole, bindings included; a folded one
 *  drops them (its refs count units per PAGE, and the pages are one slide now); a slide with no page has an empty one. */
function foldRun(run: SlideScript[], mastheads: readonly string[] | undefined): SlideScript {
	if (run.length === 1) return run[0];
	let text = '';
	const emphasis: { start: number; end: number; weight: number }[] = [];
	run.forEach((part, k) => {
		// Only the page's OWN repeated masthead (its eyebrow, title, subtitle) is cut, and only when the page
		// really opens with it, so a word two panes happen to share is never dropped. No masthead, no cut.
		const cut = repeatedLead(part.text, k > 0 && text ? (mastheads?.[k] ?? '').trim() : '');
		const rest = part.text.slice(cut);
		if (!rest.trim()) return;
		const shift = (text ? text.length + 1 : 0) - cut;
		text = text ? `${text} ${rest}` : rest;
		for (const e of part.emphasis) if (e.start >= cut) emphasis.push({ ...e, start: e.start + shift, end: e.end + shift });
	});
	return { text, emphasis };
}

/** How many characters of `text` its repeated masthead `lead` takes, with the space after it; 0 when it does not open
 *  with it. */
function repeatedLead(text: string, lead: string): number {
	if (!lead || !text.startsWith(lead)) return 0;
	let cut = lead.length;
	while (cut < text.length && /\s/.test(text[cut])) cut++;
	return cut;
}

/**
 * Project ALREADY-RENDERED section HTML to per-slide narration DISPLAY text,
 * index-aligned to `sectionHtmls`. The projection KERNEL shared by Present's
 * `projectDeckSpeech` (which renders the deck first) and the export download's
 * `shareCaptions` (which already holds the rendered sections — projecting them directly
 * avoids a SECOND full render and GUARANTEES `projected[i] ≡ sectionHtmls[i]`, so the
 * merge can never misalign a caption). Each section is sanitized (HARD RULE #22) before
 * projecting; a section that fails to parse/project yields '' at its index rather than
 * dropping — dropping would misalign every later slide's narration with its slide.
 */
export async function projectSectionsToSpeech(sectionHtmls: string[]): Promise<string[]> {
	return (await projectSectionsToScript(sectionHtmls)).map((s) => s.text);
}

/** The script form of `projectSectionsToSpeech` — identical rendering, sanitizing and index
 *  discipline, carrying the emphasis spans alongside each text. A section that fails still yields an
 *  EMPTY script at its index rather than dropping, for the same reason: dropping would misalign
 *  every later slide's narration with its slide. */
export async function projectSectionsToScript(sectionHtmls: string[]): Promise<SlideScript[]> {
	const [coreMod, sanitizeMod] = await Promise.all([loadPlayerCore(), loadSanitizeSlide()]);
	const projectDeckToScript = (coreMod as unknown as { projectDeckToScript: (s: Element[]) => SlideScript[] }).projectDeckToScript;
	const sanitize = sanitizeMod.sanitizeSlideHtml;
	const parser = new DOMParser();
	const EMPTY: SlideScript = { text: '', emphasis: [] };
	// In slices: a long deck's sections are a fifth of a second of a slowed CPU, right after Present opens.
	return mapInSlices(sectionHtmls, (secHtml) => {
		try {
			const doc = parser.parseFromString(sanitize(secHtml), 'text/html');
			const section = doc.querySelector('section');
			return section ? (projectDeckToScript([section])[0] ?? EMPTY) : EMPTY;
		} catch {
			return EMPTY; // a bad section yields '' — never drop (would misalign later slides)
		}
	});
}
