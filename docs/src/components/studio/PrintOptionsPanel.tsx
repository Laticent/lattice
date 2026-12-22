// The Print drawer — the pre-print step for "Print deck", a sub-view of the Share
// sheet (mirrors the PDF ExportOptionsPanel). It carries the on-brand boardroom look
// of the Print page it replaces — navy preview stage, white sheet with a dashed
// safe-margin, brass segmented controls — recomposed to the drawer's width.
//
// ON-DEMAND, NOT EAGER. The heavy work — rasterizing every slide into a PDF — happens
// ONLY when the user clicks Print or Download, never on a config change. The live
// preview is cheap engine HTML (re-rendered only on a color change; paper/orientation
// just re-fit the same render via CSS), so flipping paper/orientation/color is free.
// A built PDF is cached by (render, paper, orientation, layout, notes, file name), so a second
// Print/Download with the same settings reuses it instead of building it again.
//
// PRINT IS PLATFORM-BEST:
//   · DESKTOP builds the designed PDF on the handout grid and opens it in one tap: a tab in
//     a browser (a download if blocked), the system viewer in the desktop app. No hidden
//     frame prints an HTML page any more (#4138, owner 2026-12-15).
//   · iOS ignores `@page` + forbids scripted printing, so Print needs the real PDF handed to
//     the OS for the native Print / AirPrint. Two hard constraints collide: the rasterizer
//     only runs in a FOREGROUND tab (opening a tab backgrounds the opener and freezes it),
//     and a share/`window.open` AFTER an await loses the tap's activation. You can't
//     build-then-hand-off in one tap. So iOS Print is TWO taps: tap 1 builds the PDF in the
//     foreground (no tab open → no freeze); the button arms to "Open PDF", and tap 2 hands
//     the built file to `navigator.share({ files })` synchronously in that gesture — the
//     native share sheet has Print/AirPrint, and it works across iOS browsers, unlike
//     `window.open(blobURL)` which iOS WebKit (notably iOS Firefox) DOWNLOADS instead of
//     showing. (No Web Share files → fall back to opening the blob in a tab.)
// Download saves the (built-on-click) PDF on both. See engineering/decisions/2026-06-14-deck-print-styling.md.

import { ArrowLeft, Download, ExternalLink, Loader2, Printer } from 'lucide-react';
import * as React from 'react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { messageForFailure } from '@/lib/chunk-load';
import { notify } from '@/lib/notify';
// Engine helpers (shared kernel, HARD RULE #1): the paper decision + slide placement
// + single-slide srcdoc + rendered-HTML splitter all live in the playground engine.
// Read synchronously: ShareSheet, which renders this panel, loads only after loadAuthoring()
// (studio-panels.ts).
import { authoring } from '@/playground/authoring-door.js';
import { buildSrcdoc, splitSections } from '@/playground/deck-preview.js';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';
import { splitSlides } from '../../lib/deck-lint';
import { frontMatterBlock, getFrontMatter, stripFrontMatter, withColorModeCanvas } from '../../lib/front-matter';
import { isDesktop, openPdf } from '../../lib/platform.js';
import { downloadBlob, downloadUrl, isIOSLike, namedFileUrl, needsPdfToPrint } from './download';
import { HEAD_TOP as HANDOUT_HEAD_TOP, MARGIN as HANDOUT_MARGIN, TYPE as HANDOUT_TYPE, headerGeometry, layoutHandout } from './export/handout-layout.mjs';
import { handoutPrintSheet } from './export/handout-sheet.mjs';
import { OffFencesNotice } from './OffFencesNotice';
import { PooledThumbFace, PreviewPool } from './preview-pool';
import { buildDeckRender, type DeckRender, type ExtraTheme, withExportMarker } from './share-export';
import { hasDrawnFence } from './slide-thumb';
import { DEGRADED_TOAST_MS } from './toast-duration';

type Paper = 'auto' | 'letter' | 'legal' | 'a4';
type Orient = 'auto' | 'landscape' | 'portrait';
type Color = 'color' | 'bw';
type NUp = 1 | 2 | 4;
// Sheet layout: 1/2/4 slides per sheet, each with its `@handout` words when `notes` is on (never a speaker note).
type Layout = '1' | '2' | '4';
type Opts = { paper: Paper; orientation: Orient; color: Color; layout: Layout; notes: boolean };
const DEFAULT_OPTS: Opts = { paper: 'auto', orientation: 'auto', color: 'color', layout: '1', notes: true };

const SHEET_LABEL: Record<Exclude<Paper, 'auto'>, string> = { letter: 'US Letter', legal: 'US Legal', a4: 'A4' };

/** The preview stage's padding, summed per axis: 20px sides; 20px top + 28px bottom (see STYLE). */
const STAGE_PAD_X = 40;
const STAGE_PAD_Y = 48;

/** A slide's title for the handout preview: the text of its first heading, parsed by the browser (inert: a parsed document
 *  never runs scripts or loads anything). */
function headingText(html: string): string {
	if (typeof DOMParser === 'undefined') return '';
	const doc = new DOMParser().parseFromString(html, 'text/html');
	return (doc.querySelector('h1, h2, h3')?.textContent || '').replace(/\s+/g, ' ').trim();
}

/** One page of the handout plan (handout-layout.mjs `layoutHandout`), numbered for the running head. */
type HandoutPage = ReturnType<typeof layoutHandout>[number] & { number: number };
type HandoutCell = HandoutPage['cells'][number];

/** Notes print when the switch is on and the deck has any handout words. */
function notesPrint(on: boolean, hasHandouts: boolean): boolean {
	return on && hasHandouts;
}

/** The Layout field's hint: 4-up with notes always prints portrait (handout-sheet.mjs `handoutPrintSheet`). */
function layoutHint(handout: boolean, nup: number): string {
	return handout && nup === 4 ? '4-up with notes prints portrait' : 'Slides on each sheet';
}

/** The Handout notes switch, offered only on a deck with handout words. */
function NotesField({ offered, on, onPick }: { offered: boolean; on: boolean; onPick: (on: boolean) => void }) {
	if (!offered) return null;
	return (
		<Field label="Handout notes" hint="Each slide's handout notes, never its speaker notes">
			<Seg opts={[['on', 'On'], ['off', 'Off']]} value={on ? 'on' : 'off'} onPick={(v) => onPick(v === 'on')} />
		</Field>
	);
}

/** The deck's `title:`, which heads every printed page; empty when it has none. */
function deckTitleOf(source: string): string {
	return getFrontMatter(source, 'title') || '';
}

/** The status line's layout suffix: handout, N-up, or nothing for 1-up. */
function layoutLabelFor(handout: boolean, nup: number): string {
	if (handout) return ' · handout';
	return nup > 1 ? ` · ${nup}-up` : '';
}

/** What Auto means for paper and orientation: a handout's defaults, or the deck's. */
const AUTO_HINT = {
	handout: { paper: 'Auto = US Letter for a handout', orientation: 'Auto = portrait for a handout' },
	deck: { paper: 'Auto = least-wasteful fit', orientation: 'Auto follows the deck' },
} as const;

/** The plan's sheet `sheetIdx` (its continued pages are not previewed), or null before the plan exists. */
function handoutSheetPage(plan: { pages: HandoutPage[] } | null, sheetIdx: number): HandoutPage | null {
	return plan?.pages.filter((p) => p.kind === 'sheet')[sheetIdx] || null;
}

/** Each slide's rect on a sheet, from points to the drawer's CSS pixels (1 pt = 1/0.75 px). */
function handoutCells(page: HandoutPage | null): { x: number; y: number; w: number; h: number }[] {
	return ((page?.cells || []) as HandoutCell[]).map(({ slide: r }) => ({ x: r.x / 0.75, y: r.y / 0.75, w: r.w / 0.75, h: r.h / 0.75 }));
}

/** One page in the drawer preview, drawn from the same plan the PDF writer draws (handout-layout.mjs): the running head, then
 *  each slide's caption, or its label and title over a hairline, its notes, and the marker when they continue. Sizes are
 *  points scaled to the sheet's pixel width; the faces are the house pair, so a line can break a word earlier or later than
 *  the PDF, which sets the deck's own faces. */
function HandoutPreviewPage({ page, W, widthPx, deckTitle, total }: { page: HandoutPage; W: number; widthPx: number; deckTitle: string; total: number }) {
	const pt = (v: number) => `${((v * widthPx) / W).toFixed(2)}px`;
	const label = { position: 'absolute' as const, font: `500 ${pt(HANDOUT_TYPE.label.size)}/${pt(HANDOUT_TYPE.label.lead)} 'JetBrains Mono', monospace`, letterSpacing: `${HANDOUT_TYPE.label.track}em`, textTransform: 'uppercase' as const, whiteSpace: 'nowrap' as const };
	return (
		<div className="pod-handout" aria-hidden="true">
			<span style={{ ...label, left: pt(HANDOUT_MARGIN), top: pt(HANDOUT_HEAD_TOP), font: `400 ${pt(HANDOUT_TYPE.head.size)}/${pt(HANDOUT_TYPE.head.lead)} Outfit, sans-serif`, letterSpacing: 0, textTransform: 'none', color: 'var(--pod-ink-head)' }}>{deckTitle}</span>
			<span style={{ ...label, right: pt(HANDOUT_MARGIN), top: pt(HANDOUT_HEAD_TOP), color: 'var(--pod-ink-muted)' }}>Page {page.number} of {total}</span>
			<span className="pod-rule" style={{ left: pt(HANDOUT_MARGIN), right: pt(HANDOUT_MARGIN), top: pt(HANDOUT_MARGIN) }} />
			{page.cells.map((c: HandoutCell) => <HandoutPreviewCell key={c.index} c={c} kind={page.kind} pt={pt} label={label} />)}
		</div>
	);
}

/** One slide's furniture on a preview page: its caption, or its notes header, notes and marker. */
function HandoutPreviewCell({ c, kind, pt, label }: { c: HandoutCell; kind: string; pt: (v: number) => string; label: React.CSSProperties }) {
	const num = String(c.index + 1).padStart(2, '0');
	if (!c.header) return c.caption ? <span style={{ ...label, left: pt(c.caption.x), top: pt(c.caption.y), color: 'var(--pod-ink-muted)' }}>Slide {num}</span> : null;
	// Every header position from the one function the PDF writer uses (handout-layout.mjs `headerGeometry`).
	const g = headerGeometry(c);
	if (!g) return null;
	return (
		<>
			<span style={{ ...label, left: pt(c.header.x), top: pt(g.labelTop), color: 'var(--pod-ink-accent)' }}>
				Slide {num}
				{kind === 'cont' ? <span style={{ color: 'var(--pod-ink-muted)' }}> · continued</span> : null}
			</span>
			<span style={{ position: 'absolute', left: pt(c.header.x), top: pt(g.titleTop), width: pt(c.header.w), font: `700 ${pt(HANDOUT_TYPE.title.size)}/${pt(HANDOUT_TYPE.title.lead)} 'Playfair Display', serif`, color: 'var(--pod-ink-head)' }}>
				{c.titleLines.join(' ')}
			</span>
			<span className="pod-rule" style={{ left: pt(c.header.x), width: pt(g.ruleW), top: pt(g.ruleY) }} />
			{c.lines.map((l: { t: string; y: number; x?: number; para: number }) => (
				<span key={`${l.x || 0}:${l.para}:${l.y}`} style={{ position: 'absolute', left: pt(c.notes.x + (l.x || 0)), top: pt(c.linesTop + l.y), font: `400 ${pt(HANDOUT_TYPE.note.size)}/${pt(HANDOUT_TYPE.note.lead)} Outfit, sans-serif`, whiteSpace: 'nowrap', color: 'var(--pod-ink)' }}>
					{l.t}
				</span>
			))}
			{c.more ? <span style={{ ...label, left: pt(g.moreX), top: pt(g.moreTop), color: 'var(--pod-ink-accent)' }}>Continued after this page</span> : null}
		</>
	);
}

export function PrintOptionsPanel({
	options,
	source,
	name,
	palette,
	mode,
	extraTheme,
	extraCss,
	resetKey = 0,
	active = true,
	onBack,
	onWrite,
}: {
	options: SingleSlideOptions;
	source: string;
	name: string;
	palette: string;
	mode: 'light' | 'dark';
	extraTheme?: ExtraTheme;
	extraCss?: string;
	/** The Share sheet keeps this panel mounted between shows (its preview pool holds documents
	 *  WebKit never frees) and bumps this on each show. A new value puts the paper,
	 *  layout, color and page back to their defaults, as the remount on every open used to. */
	resetKey?: number;
	/** False while the Share sheet hides this panel (closed, or on another view). A print or an
	 *  opened PDF tab that lands then is dropped; the built PDF stays cached for the next show. */
	active?: boolean;
	/** Edits the deck (the off-fence notice's "Turn on"). */
	onWrite?: (label: string, updater: (s: string) => string) => void;
	onBack: () => void;
}) {
	const [opts, setOpts] = React.useState<Opts>(DEFAULT_OPTS);
	const [render, setRender] = React.useState<DeckRender | null>(null);
	// The source `render` was built from. The pooled cells read their slides from it, not from the
	// live source, so a cell never addresses a slide count the render does not have: reopening the
	// kept panel after a slide was added found 13 markdown slides against 12 rendered sections, took
	// the per-cell fallback, and unmounted the pool it exists to keep.
	const [renderedSrc, setRenderedSrc] = React.useState<string | null>(null);
	const [sections, setSections] = React.useState<string[]>([]);
	const [slide, setSlide] = React.useState(0);
	const [seenReset, setSeenReset] = React.useState(resetKey);
	if (seenReset !== resetKey) {
		setSeenReset(resetKey);
		setOpts(DEFAULT_OPTS);
		setSlide(0);
	}
	const [status, setStatus] = React.useState('Rendering the deck…');
	// `rendering` = the deck is (re-)rendering (color / source / theme change); readiness
	// drops the instant any render input changes so a stale preview is never treated fresh.
	const [rendering, setRendering] = React.useState(true);
	// Which action (if any) is mid-build — the button spinner + a re-entrancy guard.
	const [building, setBuilding] = React.useState<'print' | 'download' | null>(null);
	// The one built PDF, keyed by the exact inputs that change its bytes (the render identity
	// carries color/theme; paper + orientation set the sheet). Kept in STATE so the iOS
	// button can flip to "Open PDF" the moment a build for the current settings exists; a
	// click reuses it when the key still matches, else rebuilds. Cleared implicitly by the
	// key check when any setting changes.
	const [builtPdf, setBuiltPdf] = React.useState<{ render: DeckRender; paper: Paper; orientation: Orient; layout: Layout; notes: boolean; file: string; url: string; blob: Blob } | null>(null);
	// Platform is stable per device; decide the print path once. Every browser prints the built PDF (#4138). `pdfPrint`:
	// this browser must build it on one tap and hand it over on a second (download.js `needsPdfToPrint`;
	// 2026-06-14-deck-print-styling.md). iOS is one of them, and keeps its own words.
	const ios = React.useMemo(() => isIOSLike(), []);
	const pdfPrint = React.useMemo(() => needsPdfToPrint(), []);

	const mountedRef = React.useRef(true);
	const activeRef = React.useRef(active);
	activeRef.current = active;
	const builtUrlRef = React.useRef<string | null>(null);
	React.useEffect(() => { builtUrlRef.current = builtPdf?.url ?? null; }, [builtPdf]);
	React.useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			if (builtUrlRef.current) { try { URL.revokeObjectURL(builtUrlRef.current); } catch { /* noop */ } }
		};
	}, []);

	// Measure the preview stage so the sheet fits it in BOTH dimensions (a wide landscape
	// sheet must not overflow the narrow drawer — height alone would blow past the width).
	const stageRef = React.useRef<HTMLDivElement>(null);
	const [box, setBox] = React.useState({ w: 0, h: 0 });
	React.useEffect(() => {
		const el = stageRef.current;
		if (!el || typeof ResizeObserver === 'undefined') return;
		// Hidden (the Share sheet keeps this panel mounted), the stage measures 0×0. Keep the last real
		// box, so the render that shows the panel again draws the sheet at its size, not the fallback.
		const measure = () => { if (el.clientWidth) setBox({ w: el.clientWidth, h: el.clientHeight }); };
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		measure();
		return () => ro.disconnect();
	}, []);

	// The deck as it prints: B&W remaps class tokens through the print canvas.
	const printSrc = React.useMemo(() => (opts.color === 'bw' ? withColorModeCanvas(source, 'print') : source), [source, opts.color]);
	// The same deck split into its markdown slides, for the pooled preview cells below.
	const cellSrc = renderedSrc ?? printSrc;
	const fm = React.useMemo(() => frontMatterBlock(cellSrc), [cellSrc]);
	const mdSlides = React.useMemo(() => splitSlides(stripFrontMatter(cellSrc)), [cellSrc]);

	// ── Render the deck whenever the color changes (B&W remaps class tokens). This is the
	// only re-render; paper/orientation just re-fit the SAME render via the CSS math below. ──
	React.useEffect(() => {
		let alive = true;
		setRendering(true);
		setStatus('Rendering the deck…');
		// A re-render invalidates any cached slide images (new pixels): drop them so the
		// next build rasterizes the fresh render rather than re-placing stale images.
		buildDeckRender(options, printSrc, palette, mode, extraTheme, extraCss)
			.then((r) => {
				if (!alive) return;
				setRender(r);
				setRenderedSrc(printSrc);
				setSections(splitSections(r.html));
				setRendering(false);
			})
			.catch((e) => {
				if (!alive) return;
				// Drop the previous render: the panel outlives a close, so keeping it left the LAST deck
				// on screen and printable after the new one failed to render.
				setRender(null);
				setRenderedSrc(null);
				setSections([]);
				setStatus(messageForFailure(e, 'Could not render the deck.'));
				setRendering(false);
			});
		return () => { alive = false; };
	}, [options, printSrc, palette, mode, extraTheme, extraCss]);

	// The handout's words: each slide's `@handout` (the four notes, engineering/decisions/2026-11-20-four-notes.md). Never
	// `@note`: speaker notes are the presenter's, and a printed handout goes to the room (owner, 2026-12-14).
	const slideHandouts = React.useMemo<(string | null)[]>(() => (sections.length ? authoring().notesCore.extractSlideHandouts(sections) : []), [sections]);
	// Layout → slides a sheet; notes print when the switch is on and the deck has any handout words. Every layout is set on the
	// one handout grid (handout-layout.mjs), with or without notes.
	const hasHandouts = slideHandouts.some((h) => Boolean(h?.trim()));
	const handout = notesPrint(opts.notes, hasHandouts);
	const nup = Number(opts.layout) as NUp;
	const gw = render?.geom?.w || 1280;
	const gh = render?.geom?.h || 720;
	// With notes, `auto` means portrait Letter and 4-up is always portrait; without, the deck's own sheet (handout-sheet.mjs).
	const sheet = handoutPrintSheet(gw, gh, { ...opts, nup, notes: handout });
	// The handout plan the PDF writer draws (handout-layout.mjs), in points, measured here with the house faces.
	const handoutPlan = React.useMemo(() => {
		if (typeof document === 'undefined') return null;
		const ctx = document.createElement('canvas').getContext('2d');
		const measure = (font: string) => (t: string) => {
			if (!ctx) return t.length * 5;
			ctx.font = font;
			return ctx.measureText(t).width;
		};
		const W = sheet.pageW * 0.75;
		const H = sheet.pageH * 0.75;
		const slidesData = sections.map((sec, i) => ({
			// The drawer's sections are the engine's HTML: the title is the first heading's text, read by the browser's own
			// parser (never a regex over markup), and only ever shown as React text.
			title: headingText(String(sec)),
			notes: String(slideHandouts[i] || '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean),
		}));
		const pages = layoutHandout(slidesData, { W, H, gw, gh, nup, notes: handout, fonts: { note: measure(`400 ${HANDOUT_TYPE.note.size}px Outfit, sans-serif`), title: measure(`700 ${HANDOUT_TYPE.title.size}px 'Playfair Display', serif`) } });
		return { W, H, pages: pages.map((p, n) => ({ ...p, number: n + 1 })) as HandoutPage[], deckTitle: deckTitleOf(source) || slidesData[0]?.title || name };
	}, [handout, nup, sections, slideHandouts, sheet.pageW, sheet.pageH, gw, gh, name, source]);
	// The preview + pager page by SHEET: `nup` slides each. The sheet's slide rects come from the plan, as a % of the sheet
	// element (resolution-independent, no pixel measuring).
	const sheetsTotal = Math.max(1, Math.ceil((sections.length || 1) / nup));
	const pageIdx = Math.min(slide, sheetsTotal - 1);
	const handoutPage = handoutSheetPage(handoutPlan, pageIdx);
	const cells = handoutCells(handoutPage);
	const pct = (r: { x: number; y: number; w: number; h: number }) => ({
		left: (r.x / sheet.pageW) * 100,
		top: (r.y / sheet.pageH) * 100,
		width: (r.w / sheet.pageW) * 100,
		height: (r.h / sheet.pageH) * 100,
	});
	const cellRects = cells.map(pct);
	const marginX = ((9 / 25.4) / (sheet.pageW / 96)) * 100; // 9mm as % of sheet width
	const marginY = ((9 / 25.4) / (sheet.pageH / 96)) * 100;
	const layoutLabel = layoutLabelFor(handout, nup);
	const dims = `${SHEET_LABEL[sheet.paper as Exclude<Paper, 'auto'>]} · ${sheet.orientation} · ${Math.round((sheet.pageW / 96) * 72)} × ${Math.round((sheet.pageH / 96) * 72)} pt${layoutLabel}`;
	// Sheet pixel size: the largest sheet-aspect rect that fits the measured stage box.
	const aspect = sheet.pageW / sheet.pageH;
	// `box` is the stage's client box, which includes its padding: 20px on the top and sides and
	// 28px at the bottom (STAGE_PAD_X, STAGE_PAD_Y below). The extra 8px is for the sheet's drop
	// shadow, which falls 14px downward: with even padding the bottom gap measured the same as the
	// top (16px) and still read as tighter, because the shadow filled it.
	const availW = box.w ? Math.max(60, box.w - STAGE_PAD_X) : 300;
	const availH = box.h ? Math.max(60, box.h - STAGE_PAD_Y) : 170;
	const sheetH = Math.min(availH, availW / aspect);
	const sheetWidthPx = Math.round(sheetH * aspect);
	const sheetPx = { width: `${sheetWidthPx}px`, height: `${Math.round(sheetH)}px` };
	// THE STAGE TAKES ITS HEIGHT FROM THE PAPER. It was a fixed 180px, so the sheet was 264x160 at
	// every width: 66% of the desktop drawer's stage, with dark bands either side, and a portrait
	// sheet shrank to ~100px wide. Now the sheet fills the stage's width and the stage wraps it.
	// `.pod-stage`'s max-height caps a portrait sheet on a phone; the ResizeObserver above reads
	// the capped box, so the sheet then fits the height instead.
	const stageStyle = box.w ? { height: `${Math.round(availW / aspect + STAGE_PAD_Y)}px` } : undefined;

	// THE PREVIEW CELLS COME FROM THE STUDIO'S PREVIEW POOL (preview-pool.tsx). Each cell used to
	// be its own `<iframe srcDoc>` keyed by slide, so every sheet flip and every N-up change built
	// fresh documents: one per flip at 1-up, four at 4-up. WebKit never frees a destroyed preview
	// document, so paging through a deck on an iPad stranded one document per page viewed. A
	// pooled cell is a stable tile keyed by its POSITION on the sheet: a flip changes which slide
	// it shows, and the pool patches that slide into the frame it already has.
	//
	// The pool addresses MARKDOWN slides, while the sheet pages by RENDERED sections. They match
	// for almost every deck; where the engine renders a different number of pages than the
	// markdown has slides, the cells keep one self-contained document each (below) so the
	// preview never shows a different page from the one that prints.
	// A hidden slide (`@meta{hide}`) never prints: `buildDeckRender` drops it from `sections` and names its position in
	// `render.hidden`, so printed page k shows the k-th SHOWN markdown slide (engineering/decisions/2026-11-06-hidden-slides.md).
	// Both are AUTHORED slides (`---` blocks), so the hidden ones come from the source, not from `render.hidden`, whose
	// positions are rendered sections and differ in a heading-split deck (the checker's finding). A deck whose shown
	// slides still do not match the printed pages is not pooled: each cell keeps its own document (below).
	const shownIdx = React.useMemo(() => mdSlides.map((_, i) => i).filter((i) => !slideSourceHidden(mdSlides[i])), [mdSlides]);
	const pooled = shownIdx.length === sections.length;
	// ONE Mermaid flag for the whole deck, not per slide. The flag is part of a pooled frame's shape
	// (preview-pool.tsx `shapeKey`), and a cell keeps its frame across flips, so a per-slide flag
	// made every flip between a diagram slide and a plain one a full document rewrite (the checker
	// measured 5 documents in 5 flips on an alternating deck). The cost is the Mermaid runtime in at
	// most four frames, and only for a deck that has a diagram at all.
	const deckDrawn = React.useMemo(() => mdSlides.some((s) => hasDrawnFence(s)), [mdSlides]);
	// The fallback: one self-contained preview document per cell on the CURRENT sheet (screen,
	// not print rules). For N-up this is up to `nup` slides; a trailing partial sheet leaves
	// empty cells (''). Each is a bare section re-wrapped in `.lattice` (the theme's
	// `.lattice > section` rules need that parent).
	const previewDocs = React.useMemo(() => {
		if (!render || !sections.length || pooled) return [];
		return Array.from({ length: nup }, (_, k) => {
			const i = pageIdx * nup + k;
			if (i >= sections.length) return '';
			return buildSrcdoc({
				html: `<article class="lattice">${sections[i]}</article>`, css: render.css, mode: render.mode, geom: render.geom,
				runtimeUrl: render.runtimeUrl, fontCss: render.fontCss,
				...(render.dagreUrl ? { dagreUrl: render.dagreUrl } : {}),
				// The deck's allowed web origins (trio follow-up 11); every other web image prints
				// as the placeholder, as it shows in the preview.
				webOrigins: render.webOrigins ?? [],
				// padding 0 + white ground so the slide fills its cell edge-to-edge (no dark
				// letterbox); center so the FIT-scaled slide sits flush. The frame is sized to
				// the cell's fit-rect, so there is nothing to scroll.
				padding: 0, background: (() => '#ffffff') as unknown as null, center: true,
				contentVisibility: false, cursor: false, sync: false, printRules: false,
			});
		});
	}, [render, sections, pageIdx, nup, pooled]);
	// A new set of documents gets new frames: React would otherwise set `srcdoc` on the frame already in the page, and Firefox
	// gives such a frame no service worker, so offline its fonts and runtime fail (lib/srcdoc-write.js). A frame React builds
	// fresh gets `srcdoc` before it is inserted, which Firefox does control.
	const docsGenRef = React.useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the generation must change exactly when the documents do.
	const docsGen = React.useMemo(() => ++docsGenRef.current, [previewDocs]);

	const { paper, orientation, layout } = opts;
	// Does the built PDF match the CURRENT settings? Drives the iOS button (build vs open).
	const pdfFilename = React.useCallback(() => `${(name || 'deck').trim().replace(/[^\w.-]+/g, '-') || 'deck'}.pdf`, [name]);

	// The file name is part of the key: the built PDF carries its name on its URL (download.js),
	// so a rename after a build must rebuild, or the tab and its Save keep the old name.
	const cachedForCurrent = !!builtPdf && builtPdf.render === render && builtPdf.paper === paper && builtPdf.orientation === orientation && builtPdf.layout === layout && builtPdf.notes === handout && builtPdf.file === pdfFilename();

	// Build the per-slide PDF for the current settings, or return the cached one when the
	// key still matches. The ONLY place rasterization happens — driven by a click, not a
	// config change — and only ever in the FOREGROUND (no tab is open during the build, so
	// the rasterizer never freezes). Revokes a superseded URL after a grace period (a tab
	// opened from it may still be loading — revoking the string won't unload a loaded blob).
	const buildPdf = React.useCallback(async (): Promise<string> => {
		if (!render) throw new Error('deck not ready');
		if (cachedForCurrent && builtPdf) return builtPdf.url;
		const ex = await import('@/components/studio/export/deck-export.js');
		// An image the capture cannot fetch no longer fails the build — it is simply left
		// out. That must not be silent here either: this drawer's own status line is
		// transient, so the reason goes to the toast, exactly as the Share sheet does it.
		// It is announced AFTER the build below, never here: a build that then throws
		// would otherwise tell the author their print deck was "ready" and immediately that
		// it could not be built.
		const imageFailures = ex.createImageFailureLog();
		const onStatus = (m: string) => { if (mountedRef.current) setStatus(m); };
		// Every layout has one writer: the deck's vector pages on the handout grid, 1, 2 or 4 a sheet, each with its
		// `@handout` words set as text in the deck's faces when notes are on (deck-export.js `buildHandoutPdf`).
		const blob = await ex.buildHandoutPdf(await withExportMarker(render), name, onStatus, { deck: name, engine: 'lattice', title: deckTitleOf(source) }, { paper, orientation, nup, notes: handout, imageFailures });
		const missing = ex.missingImageReason(imageFailures);
		if (missing) notify(`Print deck built — but ${missing}.`, { duration: DEGRADED_TOAST_MS });
		// Named on the URL itself, so the PDF opened in a tab shows and saves under the deck's
		// name instead of the blob's UUID (download.js).
		const file = pdfFilename();
		const url = namedFileUrl(blob, file);
		const prevUrl = builtPdf?.url;
		if (prevUrl && prevUrl !== url) { setTimeout(() => { try { URL.revokeObjectURL(prevUrl); } catch { /* noop */ } }, 60_000); }
		if (mountedRef.current) setBuiltPdf({ render, paper, orientation, layout, notes: handout, file, url, blob });
		return url;
	}, [render, name, source, paper, orientation, layout, nup, handout, builtPdf, cachedForCurrent, pdfFilename]);

	// On iOS the Download button hands download.js the bytes, which the share sheet needs
	// (download-ios.js); every other device gets the plain download.
	const triggerDownload = React.useCallback((url: string) => {
		if (!isIOSLike()) return downloadUrl(url, pdfFilename());
		void fetch(url)
			.then((r) => r.blob())
			.then((b) => downloadBlob(pdfFilename(), b))
			.catch(() => downloadUrl(url, pdfFilename()));
	}, [pdfFilename]);

	const doDownload = React.useCallback(async () => {
		if (!render || building) return;
		setBuilding('download');
		try {
			triggerDownload(await buildPdf());
		} catch {
			notify('Could not build the PDF.', { tone: 'error' });
		} finally {
			if (mountedRef.current) { setBuilding(null); setStatus(''); }
		}
	}, [render, building, buildPdf, triggerDownload]);

	// Open the cached PDF in a new tab, synchronously inside the click (never pop-up-blocked
	// because nothing awaits first). If a blocker nulls the open, DOWNLOAD instead — never
	// navigate the Studio away. Used as the non-iOS / no-Web-Share fallback.
	const openPdfTab = React.useCallback((url: string) => {
		// The desktop app opens no tabs (it lets only its own pages in), so the PDF goes to the
		// system viewer, where Print lives. If the viewer cannot be reached, the PDF is saved.
		if (isDesktop()) {
			void fetch(url)
				.then((r) => r.blob())
				.then((b) => openPdf(pdfFilename(), b))
				.catch(() => 'failed' as const)
				.then((r) => { if (r !== 'opened') { triggerDownload(url); notify('Could not open the PDF viewer, so the PDF was saved.'); } });
			return;
		}
		const w = window.open(url, '_blank');
		if (!w) { triggerDownload(url); notify(isIOSLike() ? 'Pop-up blocked: tap Save to keep the PDF.' : 'Pop-up blocked, so the PDF was saved instead.'); }
	}, [triggerDownload, pdfFilename]);

	// iOS tap 2 — hand the built PDF to the OS. `navigator.share({ files })` opens the native
	// share sheet, where Print / AirPrint live, and it works across iOS browsers. This matters
	// because `window.open(blobURL)` on iOS WebKit (notably iOS Firefox) DOWNLOADS the PDF
	// instead of showing it — so the user never reaches Print. Called synchronously in the tap
	// (Web Share needs live activation). Where Web Share files aren't supported, fall back to a tab.
	const openPdfToPrint = React.useCallback((entry: { url: string; blob: Blob }) => {
		const nav = navigator as Navigator & { canShare?: (d: { files?: File[] }) => boolean };
		const file = new File([entry.blob], pdfFilename(), { type: 'application/pdf' });
		if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
			nav.share({ files: [file] }).catch((err: unknown) => {
				// AbortError = the user dismissed the sheet — not a failure. Otherwise the file is
				// still in Download (a post-await window.open would be pop-up-blocked here).
				if ((err as { name?: string } | null)?.name === 'AbortError') return;
				triggerDownload(entry.url);
				notify(isIOSLike() ? "Couldn't open the share sheet: tap Save to keep the PDF." : "Couldn't open the share sheet, so the PDF was saved.", { tone: 'error' });
			});
			return;
		}
		openPdfTab(entry.url);
	}, [pdfFilename, triggerDownload, openPdfTab]);

	const doPrint = React.useCallback(() => {
		if (!render || building) return;
		if (!pdfPrint) {
			// Desktop: build the designed PDF (every layout, owner 2026-12-15) and open it to print from the viewer: a tab in a
			// browser (a download if blocked), the system viewer in the desktop app.
			setBuilding('print');
			buildPdf()
				.then((url) => { if (mountedRef.current && activeRef.current) openPdfTab(url); })
				.catch((e) => notify(messageForFailure(e, 'Could not build the PDF.'), { tone: 'error' }))
				.finally(() => { if (mountedRef.current) { setBuilding(null); setStatus(''); } });
			return;
		}
		// A PDF-printing browser (iOS, Android, Firefox, a touch device), tap 2 — the PDF for these settings is already
		// built: hand it to the OS in-gesture.
		if (cachedForCurrent && builtPdf) { openPdfToPrint(builtPdf); return; }
		// iOS, tap 1 — build the PDF in the FOREGROUND (no tab open → no freeze). When it
		// lands, `cachedForCurrent` flips true and the button arms to "Open PDF" for tap 2.
		setBuilding('print');
		buildPdf()
			.then(() => { if (mountedRef.current && activeRef.current) notify('PDF ready — tap “Open PDF” to print.'); })
			.catch((e) => notify(messageForFailure(e, 'Could not build the PDF.'), { tone: 'error' }))
			.finally(() => { if (mountedRef.current) { setBuilding(null); setStatus(''); } });
	}, [render, building, pdfPrint, cachedForCurrent, builtPdf, buildPdf, openPdfTab, openPdfToPrint]);

	// A fresh render (no re-render in flight) is all either action needs to START — the PDF
	// is built on click, not up front. Both drop the instant a color change begins.
	const ready = !!render && !!sections.length && !rendering;
	// iOS Print is a two-step affordance: build (tap 1) → open (tap 2, once armed).
	const printReadyToOpen = pdfPrint && cachedForCurrent;
	const seg = <K extends keyof Opts>(k: K, v: Opts[K]) => () => setOpts((o) => ({ ...o, [k]: v }));

	return (
		<div className="space-y-5">
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, self-authored panel CSS (no user data). */}
			<style dangerouslySetInnerHTML={{ __html: STYLE }} />
			<button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground hover:text-[var(--text-heading)] disabled:opacity-50">
				<ArrowLeft className="size-3.5" />All formats
			</button>

			<section className="space-y-1">
				<h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Print deck</h3>
				<p className="text-[12px] text-muted-foreground">
					{handout
						? 'Each slide prints with its handout notes, never its speaker notes; long notes continue on the next page.'
						: 'Every slide is scaled to fit, centered on the page grid, never cropped.'}{' '}
					The PDF is built when you print or download.
				</p>
			</section>

			<OffFencesNotice source={source} onWrite={onWrite} />

			{/* Preview — the theme's inverse-surface stage + white sheet + dashed safe margin, compact.
			    N-up frames one slide per grid cell; the handout adds a notes panel below. */}
			<div className="pod-stage" ref={stageRef} style={stageStyle}>
				{render && sections.length ? (
					<div className="pod-sheet" style={sheetPx}>
						{pooled ? (
							<PreviewPool className="absolute inset-0">
								{cellRects.map((cr, k) => {
									const slideIdx = pageIdx * nup + k;
									if (slideIdx >= sections.length) return null;
									return (
										<div
											// biome-ignore lint/suspicious/noArrayIndexKey: a cell's POSITION is its identity, so a sheet flip re-points its pooled frame instead of building a new one.
											key={k}
											role="img"
											aria-label={`Print preview slide ${slideIdx + 1}`}
											className="pod-cell"
											style={{ left: `${cr.left}%`, top: `${cr.top}%`, width: `${cr.width}%`, height: `${cr.height}%` }}
										>
											<PooledThumbFace options={options} sample={cellSrc} slideIndex={shownIdx[slideIdx]} slideCount={mdSlides.length} slideMarkdown={fm + mdSlides[shownIdx[slideIdx]]} drawn={deckDrawn} paletteOverride={palette} extraTheme={extraTheme} modeOverride={mode} extraCss={extraCss} className="pointer-events-none size-full" />
										</div>
									);
								})}
							</PreviewPool>
						) : cellRects.map((cr, k) => {
							const doc = previewDocs[k];
							if (!doc) return null;
							const slideIdx = pageIdx * nup + k;
							return <iframe key={`${slideIdx}:${docsGen}`} title={`Print preview slide ${slideIdx + 1}`} className="pod-frame" scrolling="no" srcDoc={doc} style={{ left: `${cr.left}%`, top: `${cr.top}%`, width: `${cr.width}%`, height: `${cr.height}%` }} />;
						})}
						{handoutPage && handoutPlan ? (
							<HandoutPreviewPage page={handoutPage} W={handoutPlan.W} widthPx={sheetWidthPx} deckTitle={handoutPlan.deckTitle} total={handoutPlan.pages.length} />
						) : (
							<span className="pod-safe" style={{ inset: `${marginY}% ${marginX}%` }} />
						)}
					</div>
				) : (
					<div className="pod-prep"><div className="pod-bar"><i /></div></div>
				)}
			</div>
			<div className="pod-pager">
				{/* Step from the CLAMPED page index, not the raw `slide` — switching to a coarser
				    layout (fewer sheets) can leave `slide` past the last sheet; basing the wrap on
				    the stale value would jump to the wrong sheet (or a dead Prev). */}
				<button type="button" onClick={() => setSlide((pageIdx + sheetsTotal - 1) % sheetsTotal)} aria-label="Previous sheet" disabled={!render}>‹</button>
				<span>{nup > 1 ? 'Sheet' : 'Slide'} {pageIdx + 1} / {sheetsTotal}</span>
				<button type="button" onClick={() => setSlide((pageIdx + 1) % sheetsTotal)} aria-label="Next sheet" disabled={!render}>›</button>
				<span className="pod-dims">{dims}</span>
			</div>

			<div className="space-y-4">
				<Field label="Paper size" hint={AUTO_HINT[handout ? 'handout' : 'deck'].paper}>
					<Seg opts={[['auto', 'Auto'], ['letter', 'Letter'], ['legal', 'Legal'], ['a4', 'A4']]} value={opts.paper} onPick={(v) => seg('paper', v as Paper)()} />
				</Field>
				<Field label="Orientation" hint={AUTO_HINT[handout ? 'handout' : 'deck'].orientation}>
					<Seg opts={[['auto', 'Auto'], ['landscape', 'Landscape'], ['portrait', 'Portrait']]} value={opts.orientation} onPick={(v) => seg('orientation', v as Orient)()} />
				</Field>
				<Field label="Layout" hint={layoutHint(handout, nup)}>
					<Seg opts={[['1', '1-up'], ['2', '2-up'], ['4', '4-up']]} value={opts.layout} onPick={(v) => seg('layout', v as Layout)()} />
				</Field>
				<NotesField offered={hasHandouts} on={opts.notes} onPick={(on) => seg('notes', on)()} />
				<Field label="Color" hint="B&W is toner-safe">
					<Seg opts={[['color', 'Color'], ['bw', 'Black & white']]} value={opts.color} onPick={(v) => seg('color', v as Color)()} />
				</Field>
			</div>

			<div className="space-y-2.5">
				<button type="button" className="pod-btn pod-primary" disabled={!ready || !!building} onClick={doPrint}>
					{rendering || building === 'print' ? <Loader2 className="size-4 animate-spin" /> : printReadyToOpen ? <ExternalLink className="size-4" /> : <Printer className="size-4" />}
					{building === 'print' ? status || 'Preparing print…' : rendering ? 'Rendering…' : printReadyToOpen ? 'Open PDF to print' : 'Print'}
				</button>
				<button type="button" className="pod-btn pod-ghost" disabled={!ready || !!building} onClick={doDownload}>
					{rendering || building === 'download' ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
					{building === 'download' ? status || 'Building PDF…' : rendering ? 'Rendering…' : 'Download PDF'}
				</button>
				<p className="pod-plat"><span className="pod-dot">●</span> {ios ? 'On iPhone: tap Print to prepare, then Open — the share sheet opens; tap Print.' : pdfPrint ? 'Print prepares the PDF; then Open PDF to print it from there.' : 'Print builds the PDF and opens it, ready to print.'}</p>
			</div>
		</div>
	);
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
	return (
		<div className="space-y-2">
			<div className="flex items-baseline justify-between gap-2">
				<span className="text-[12.5px] font-semibold text-[var(--text-heading)]">{label}</span>
				{hint && <span className="text-[10.5px] text-muted-foreground">{hint}</span>}
			</div>
			{children}
		</div>
	);
}

// The brass segmented controls (paper / orientation / layout / color) on the
// shared ui/radio-group primitive — a real radiogroup, styled by the scoped
// `.pod-seg` CSS below (which keys the active segment off `[aria-checked]`, which
// Radix preserves).
function Seg({ opts, value, onPick }: { opts: [string, string][]; value: string; onPick: (v: string) => void }) {
	return (
		<RadioGroup className="pod-seg" value={value} onValueChange={onPick}>
			{opts.map(([v, l]) => (
				<RadioGroupItem key={v} value={v}>{l}</RadioGroupItem>
			))}
		</RadioGroup>
	);
}

// Scoped to the drawer. `var(--accent)` resolves to the Studio's accent, so the drawer matches
// the rest of the Share sheet. The preview STAGE is the theme's own dark surface,
// `--bg-inverse` (indaco navy, cuoio leather), the same one the landing page's hero sets its
// slide on. It used to be a literal navy, which only matched indaco: on any other theme the
// drawer showed a navy panel the deck never uses. The PAPER stays literal white, because the
// sheet is paper, not chrome. docs/src component styles are outside the layout hex gate.
//
// The THEMED colors here are palette tokens (`--text-muted`, `--bg-alt`, `--border`,
// `--accent`), NOT the shadcn bridge names. This block read `var(--muted-foreground)`
// and `var(--card)`, which exist only as Tailwind `@theme` entries spelled
// `--color-muted-foreground` / `--color-card` (styles/tailwind.css) — so in raw CSS
// like this they resolved to nothing, and with no fallback the whole declaration was
// invalid at computed-value time: the pager and segmented control inherited their
// color instead of taking one. Bridge names work in a Tailwind CLASS
// (`text-muted-foreground`); raw `var()` needs the palette token the bridge points at.
// Found and fixed with #1688; `checkDanglingTokenReads` now blocks the reintroduction.
const STYLE = `
.pod-stage{position:relative;height:180px;max-height:min(420px,55vh);border-radius:12px;padding:20px 20px 28px;display:grid;place-items:center;overflow:hidden;background:radial-gradient(120% 90% at 50% -10%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 60%),var(--bg-inverse);box-shadow:inset 0 0 0 1px color-mix(in srgb,#ffffff 6%,transparent);}
.pod-sheet{/* no size transition: pooled frames are re-measured on a throttled pass and lagged it, spilling past their cells */background:#fff;box-shadow:0 14px 38px -12px rgba(0,0,0,.6);border-radius:3px;position:relative;max-width:100%;max-height:100%;outline:1px solid rgba(0,0,0,.06);}
.pod-cell{position:absolute;}
.pod-frame{position:absolute;border:0;background:#fff;border-radius:2px;overflow:hidden;box-shadow:0 5px 14px -8px rgba(20,35,56,.35);/* no box transition: left/top/width/height re-lay out a live iframe every frame (engineering/motion.md rule 7), so a frame moves at once */}
.pod-safe{position:absolute;border:1px dashed color-mix(in srgb,#142338 24%,transparent);border-radius:2px;pointer-events:none;}
.pod-handout{position:absolute;inset:0;pointer-events:none;overflow:hidden;text-align:left;--pod-ink:#544639;--pod-ink-head:#1e1a15;--pod-ink-muted:#766854;--pod-ink-rule:#8f887d;--pod-ink-accent:#7a5a10;}
.pod-rule{position:absolute;height:0;border-top:0.5px solid var(--pod-ink-rule);}
.pod-prep{width:70%;display:grid;place-items:center;}
.pod-bar{width:100%;max-width:190px;height:4px;border-radius:4px;background:color-mix(in srgb,#ffffff 12%,transparent);overflow:hidden;}
.pod-bar i{display:block;height:100%;width:30%;background:var(--accent);border-radius:4px;animation:podslide 1.1s ease-in-out infinite;}
@keyframes podslide{0%{transform:translateX(-120%);}100%{transform:translateX(430%);}}
.pod-pager{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px 12px;color:var(--text-muted);font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:11px;}
.pod-pager>span{white-space:nowrap;}
.pod-pager button{border:1px solid var(--border);background:var(--bg-alt);color:var(--text-muted);width:28px;height:28px;border-radius:50%;cursor:pointer;font-size:14px;line-height:1;}
.pod-pager button:not(:disabled):hover{border-color:var(--accent);color:var(--text-heading);}
.pod-pager button:disabled{opacity:.5;cursor:default;}
.pod-dims{color:var(--text-muted);}
.pod-seg{display:inline-flex;width:100%;border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--bg-alt);}
.pod-seg button{flex:1;border:0;background:transparent;color:var(--text-muted);padding:7px 4px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;border-left:1px solid var(--border);}
.pod-seg button:first-child{border-left:0;}
.pod-seg button[aria-checked="true"]{background:var(--accent);color:var(--on-accent,#fff);}
.pod-seg button:not([aria-checked="true"]):hover{color:var(--text-heading);background:var(--accent-soft);}
.pod-seg button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;}
.pod-btn{width:100%;border:1px solid transparent;border-radius:10px;cursor:pointer;font:inherit;font-weight:650;font-size:13.5px;padding:12px 14px;display:inline-flex;align-items:center;justify-content:center;gap:9px;}
.pod-btn:disabled{opacity:.55;cursor:default;}
.pod-primary{background:var(--accent);color:var(--on-accent,#fff);}
.pod-primary:not(:disabled):hover{filter:brightness(1.06);}
.pod-ghost{background:transparent;color:var(--text-heading);border-color:var(--border);}
.pod-ghost:not(:disabled):hover{border-color:var(--accent);background:var(--accent-soft);}
.pod-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}
.pod-plat{font-size:10.5px;color:var(--text-muted);text-align:center;line-height:1.5;}
.pod-dot{color:var(--pass-mark);}
@media(prefers-reduced-motion:reduce){.pod-bar i{animation:none;width:100%;}}
`;
