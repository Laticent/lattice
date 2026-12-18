import * as React from 'react';
import { Frozen, ScrollTopOnMount, useEverTrue, useShowCount } from '@/components/ui/keep-mounted';
import { PanelBody, PanelHeader, PanelSection, PanelSheet } from '@/components/ui/panel';
import { chunkLoadMessage, isChunkLoadError } from '@/lib/chunk-load';
import { deckColorMode } from '@/lib/deck-theme';
import { notify } from '@/lib/notify';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { buildDeckIndex } from '../../lib/deck-outline';
import { mergeClassTokens } from '../../lib/front-matter';
import { deckFilename } from './decks';
import { dismissPendingSave, lastDownloadBytes, saveReportsItself } from './download';
import { ExportOptionsPanel } from './ExportOptionsPanel';
import { buildCommentAnnotations, type ExportOptions } from './export-options';
import { ImageSetOptionsPanel } from './ImageSetOptionsPanel';
import { LatticeOptionsPanel } from './LatticeOptionsPanel';
import { SHEET_EXIT_MS } from './lazy-panel';
import { MarpOptionsPanel } from './MarpOptionsPanel';
import { PrintOptionsPanel } from './PrintOptionsPanel';
import { type DeckPackages, embeddableLattice, type ImageSetOptions, shareCaptions, shareHandoutPdf, shareHtmlPlayer, shareImageSet, shareLattice, shareMarkdown, shareMarp, shareOffice, sharePdf, sharePptx, sharePrintSource } from './share-export';
import { SHARE_HEADER, SHARE_MENU, ShareRow, type ShareRowId } from './share-menu';
import { loadSettings, type OverflowMarker } from './studio-store';
import { DEGRADED_TOAST_MS } from './toast-duration';
import { type WebpageExportChoice, WebpageOptionsPanel } from './WebpageOptionsPanel';

// Share belongs to the deck (plan §5): two clearly separated intents — hand off
// the rendered ARTIFACT vs hand off the SOURCE. Every row is REAL now: the source
// paths download/print the Markdown; the artifact paths run the engine export
// pipeline (image PDF/PPTX, vector Print, the Marp ZIP) — see share-export.ts.

// Exports that never name a photo's picture and have nothing to note about one — plus the `.lattice`,
// Markdown and Marp, whose exporters write their own note: each knows whether photos went in, were switched
// off or were over the cap.
const NO_PHOTO_NOTE = new Set(['printsrc', 'captions', 'lattice', 'md', 'marp']);

/** 1.4 MB, 812 KB: what an author sees against the cost of a choice. */
function fileSize(bytes: number): string {
	return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ShareSheet({ open, onOpenChange, deckTitle, source, deckId, finishClass, finishExtraCss, localComponents, deckPackages, options, palette, mode, extraTheme, extraCss, onPresent, onCollaborate, onWrite, initialView = 'menu' }: { open: boolean; onOpenChange: (v: boolean) => void; deckTitle: string; source: string; deckId?: string; finishClass?: string; finishExtraCss?: string; localComponents?: ReadonlyArray<{ name: string; css: string }>; deckPackages?: DeckPackages; options: SingleSlideOptions; palette: string; mode: 'light' | 'dark'; extraTheme?: { name: string; css: string }; extraCss?: string; onPresent: () => void; onCollaborate?: () => void; /** Edits the deck: the off-fence notice's "Turn on" (#2758). */ onWrite?: (label: string, updater: (s: string) => string) => void; initialView?: 'menu' | 'pdf' }) {
	const close = () => onOpenChange(false);
	// The sheet has a format MENU plus a pre-export OPTIONS step per format that has
	// a real per-artifact decision: PDF (comments as sticky notes; re-openable),
	// POWERPOINT (re-openable — the deck's `.lattice` rides inside), the Webpage player
	// (color mode / strip speaker notes), PRINT (paper + color with a live preview),
	// IMAGE SET (format / resolution), and the MARP bundle (who the overflow marker
	// speaks to). Reset to the menu whenever the sheet re-opens so it never lands
	// mid-flow — unless the opener asked for a step: "Export as PDF…" opens on the PDF step
	// (2026-10-05-studio-lessons.md).
	//
	// THE SHEET STAYS MOUNTED once opened (`PanelSheet persistent`), for the Print drawer's
	// sake: its preview cells and its print frame are documents WebKit never frees, so a drawer
	// that unmounted with the sheet stranded one document per open, two if it printed
	// (`engineering/decisions/2026-09-26-render-drift-and-unclosed-comments.md` §5). The view is
	// reset in the render that OPENS the sheet (or that changes `initialView` while it is open), so
	// the kept sheet never shows the last view for a frame; the other options steps are dropped
	// once the sheet has slid out, as they were when the sheet unmounted on close.
	const [view, setView] = React.useState<'menu' | 'pdf' | 'pptx' | 'odp' | 'html' | 'print' | 'imageset' | 'marp' | 'lattice'>(initialView);
	const shows = useShowCount(open);
	const [seen, setSeen] = React.useState({ shows, initialView });
	if (seen.shows !== shows || (open && seen.initialView !== initialView)) {
		setSeen({ shows, initialView });
		setView(initialView);
	}
	React.useEffect(() => {
		if (open) return;
		// The iOS Save toast belongs to the export it offers, so it goes when the sheet does —
		// after the slide-out, not on the close itself: tapping the toast is what closes a modal
		// sheet, and retiring it in that same instant would swallow the tap.
		const t = window.setTimeout(() => {
			setView('menu');
			dismissPendingSave();
		}, SHEET_EXIT_MS + 100);
		return () => window.clearTimeout(t);
	}, [open]);
	// …and when the author moves to another format, or back to the list (the owner's iPhone kept
	// the PDF's Save toast up over the PowerPoint step).
	// biome-ignore lint/correctness/useExhaustiveDependencies: `view` is the trigger, not an input.
	React.useEffect(() => {
		dismissPendingSave();
	}, [view]);
	const bodyRef = React.useRef<HTMLDivElement>(null);
	// The Print drawer, once shown, stays mounted beside whichever view is up: hidden, and FROZEN,
	// so a keystroke in the editor does not re-render a deck nobody can see. It catches up in the
	// render that shows it again. Each show starts from the default paper, layout and color
	// (`resetKey`), as the remount did; the pool and the print frame live on.
	const printShown = open && view === 'print';
	const printEver = useEverTrue(printShown);
	const printShows = useShowCount(printShown);
	// A saved finish renders via a `finish finish-<slug>` class the engine doesn't know
	// + its generated CSS. The two handoffs treat it differently:
	//   • ARTIFACT paths (PDF/PPTX/Print/Present) — bake the look in. Stamp the class
	//     onto every section (merged into any existing `class:`, no clobber) and ride
	//     the finish CSS in extraCss. The recipient gets pixels, so this is correct.
	//   • SOURCE paths (Markdown/Marp) — keep the editable source CLEAN (no phantom
	//     `class:` the deck-lint would flag, no slug that won't resolve elsewhere) and
	//     instead EMBED the finish's generated CSS as a <style> block, so the recipient
	//     renders the custom finish from the markup itself. The class is added to the
	//     embedded copy only (shareMarp does that; the plain .md carries none), never the user's source.
	const artifactSource = finishClass ? mergeClassTokens(source, finishClass) : source;
	const [busy, setBusy] = React.useState<string | null>(null);
	// Live per-slide status for the heavy exports (PDF/PPTX), shown in the busy row.
	const [progress, setProgress] = React.useState<string | null>(null);
	// The sentences a refused narration bake could not prepare — held here so the webpage
	// panel can name them, since a toast can only carry one line.
	// A refusal, TAGGED WITH THE VOICE IT WAS EARNED UNDER. The override it unlocks is scoped to
	// that identity: this state used to be cleared only at the start of the NEXT export, so an
	// author refused for one moderation-blocked sentence in af_heart could switch to af_alloy —
	// re-measuring to "this export bills the whole deck" — and the "Export anyway" button from
	// the old refusal was still on screen, authorizing an unbounded partial set in a voice
	// nothing had ever been refused in.
	const [narrationFailures, setNarrationFailures] = React.useState<{ failures: { slide: number; text: string; reason: string; bookend?: string }[]; voice: { model: string; voice: string; speed: number; rung?: string } } | null>(null);
	// The run's abort controller lives HERE, not in the options panel, because this component
	// outlives it: the panel unmounts when the sheet closes or the author steps back to the
	// format menu, and a controller that went with it left a bake synthesizing and billing with
	// nothing able to stop it — and re-mounted a Cancel button pointing at a null ref.
	const bakeRef = React.useRef<AbortController | null>(null);
	// Closing the sheet mid-export stops the spend. An export the author walked away from is one
	// they are no longer paying attention to; it must not keep charging them in the background.
	React.useEffect(() => {
		if (!open) bakeRef.current?.abort();
	}, [open]);

	// Render the deck once and project every slide to narration text — what the webpage
	// panel measures a bake against. Passed as a THUNK, not a result: it is a full deck
	// render, and an author who never turns narration on should never pay for it.
	// `glossary: auto` makes the render append a slide the source does not contain; the producer
	// (`projectDeckScript`) drops that section through `withoutAutoGlossary`, the kernel Present, the
	// bake and the CLI all share, so this list is authored-length and every narrator resolves the
	// same sentences. Trimming in ONE caller only is the defect an earlier version of this panel had:
	// the quote read "fully prepared" and the bake then billed the whole deck.
	const projectDeck = React.useCallback(async () => {
		const { projectDeckSpeech } = await import('./narration-projection');
		return projectDeckSpeech(options, artifactSource, palette, extraTheme, extraCss, mode);
	}, [options, artifactSource, palette, extraTheme, extraCss, mode]);

	// Run an async export with a busy spinner + honest success / failure toast. The
	// heavy artifact exports (PDF/PPTX) can take seconds, so `fn` is handed an
	// `onStatus` it can call to report progress ("Rendering slide 3 of 6…"), which
	// the row surfaces live instead of leaving the user staring at a bare spinner.
	const run = React.useCallback(
		// `fn` may resolve to a DEGRADATION reason: the export completed, but shipped
		// something lesser than intended. Progress messages are transient — gone by the
		// time the file lands — so a degradation reported only through `onStatus` is
		// invisible, and this toast would say "ready." over a file the author would not
		// have shipped knowingly. The reason goes IN the toast, which persists.
		async (key: string, label: string, fn: (onStatus: (m: string) => void, onDegraded: (reason: string) => void) => Promise<void> | void) => {
			if (busy) return;
			setBusy(key);
			setProgress(null);
			let degraded: string | undefined;
			try {
				await fn(setProgress, (reason) => {
					degraded = reason;
				});
				// A degradation names a path to go and fix, so it stays up long enough to read.
				// The plain "ready." stays transient — there is nothing in it to act on.
				// On iOS every browser gets a "<file> is ready · Save" toast from download.js
				// instead of a download, so a plain "ready." beside it is a second toast saying the
				// same thing (the owner's iPhone showed both). A degradation still speaks.
				// A photo the deck names that this browser cannot show (deleted, in another deck, or unreadable just now)
				// is drawn as the missing-image stand-in; say so, so the stand-in in the file is never a surprise.
				// The source exports (.lattice, Markdown, Marp) carry the pictures themselves and write their own note
				// (NO_PHOTO_NOTE). The registry loads only when the deck names a photo.
				if (!degraded && !NO_PHOTO_NOTE.has(key) && /\basset:[a-z0-9]/i.test(source)) {
					const names = (list: string[]) => `${list.slice(0, 3).map((n) => `“${n}”`).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;
					const m = await import('./media-urls').catch(() => null);
					if (!m) {
						degraded = "its photos could not be checked against this browser's Library, so any that are missing appear as stand-ins";
					} else {
						const gone = await m.missingAssetNames(source).catch(() => null);
						// A shelf that cannot be read means EVERY photo in the file may be a stand-in: say so rather than say nothing.
						if (!gone) degraded = "this browser's Library could not be read, so the photos appear as stand-ins";
						else if (gone.length) degraded = `${gone.length === 1 ? 'the photo' : 'photos'} ${names(gone)} could not be shown (not in this browser's Library, or could not be read), so ${gone.length === 1 ? 'it appears' : 'they appear'} as a missing-image stand-in`;
					}
				}
				if (degraded) notify(`${label} ready — but ${degraded}.`, { duration: DEGRADED_TOAST_MS });
				else if (!saveReportsItself()) notify(lastDownloadBytes() ? `${label} ready (${fileSize(lastDownloadBytes())}).` : `${label} ready.`);
			} catch (e) {
				// Every share row funnels through here, and each one lazy-imports its exporter.
				// A stale tab or a dropped connection failed BEFORE the export began, so echoing
				// the engine's raw text ("Failed to fetch dynamically imported module: /_astro/…")
				// blames the deck and leaks a hashed asset URL into boardroom-facing copy (#1242).
				// A cancel the author asked for is not a failure, and must not be reported as one.
				if ((e as Error)?.name === 'AbortError') notify(`${label} canceled.`);
				// AT THE TOP. A failure tells the author to try again, and the button to try again with
				// is this sheet's action row, at the bottom at every width. The toaster's bottom place
				// covered it (bottom-center then; bottom-right covers the sheet's rows too, measured at 1024-1440): on a 390-wide phone the toast overlapped the Download button and a
				// press on it missed for the toast's whole dwell; at 820 it cut the label to
				// "ownload webpage" (PR 3559). Only this message moves; every other toast keeps its place.
				// The toast is gone in seconds and a trace cannot read it, so a failure also goes to the
				// console, which a trace records: a Webpage export that failed in assembly was seen only as
				// a download that never came, for 240 s (share-narration-rate-limit.spec.ts, 2026-12-12).
				else {
					console.error(`[share] ${label} export failed:`, e);
					notify(isChunkLoadError(e) ? chunkLoadMessage() : `${label} failed: ${(e as Error)?.message || 'unexpected error'}`, { position: 'top-center', tone: 'error' });
				}
			} finally {
				setBusy(null);
				setProgress(null);
			}
		},
		[busy, source],
	);

	const name = deckFilename(deckTitle).replace(/\.md$/, '');

	// The deck's WRITTEN slides (Lente's `written` view: the Doc's units, hidden ones included), the space a comment is
	// anchored in (slide-comments.ts, by written-slide number), so an anchor is bounded to a slide that still exists. Not
	// the page count: a heading split or a hidden slide moves that, and a comment's number does not move with it.
	const slideCount = React.useMemo(() => buildDeckIndex(source).units.length, [source]);

	// PDF export from the options step: build the comment sticky-note payload from
	// the chosen scope (only when the author opted in), then run the shared export.
	const exportPdf = (opts: ExportOptions) => {
		const annotations = opts.commentsInPdf ? buildCommentAnnotations(deckId, opts.commentScope, slideCount) : undefined;
		// The three raster exports resolve to a DEGRADATION reason when they shipped
		// something lesser — today, a slide image the capture could not load. Before, one
		// unreachable path failed the whole export; now the file lands and the toast says
		// what is missing from it, because the progress line it was announced on is gone
		// by then.
		run('pdf', 'PDF', async (onStatus, onDegraded) => {
			// A handout: each slide with its `@handout` words, as the Print drawer's Handout layout prints it.
			if (opts.handoutNotes) {
				const reason = await shareHandoutPdf(options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss);
				if (reason) onDegraded(reason);
				return;
			}
			const embed = await embedPayload(opts);
			const reason = await sharePdf(options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss, annotations, embed?.bytes, opts.steps);
			const both = [reason, embed?.note].filter(Boolean).join('; ');
			if (both) onDegraded(both);
		});
	};
	// PowerPoint from its options step — re-openable is its only choice (no sticky notes).
	const exportPptx = (opts: ExportOptions) => {
		run('pptx', 'PowerPoint', async (onStatus, onDegraded) => {
			// Editable goes through Calco; the plain picture deck keeps its own exporter.
			const embed = await embedPayload(opts);
			const reason = opts.editable
				? await shareOffice('pptx', options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss, true, embed?.bytes, opts.stripNotes, opts.steps)
				: await sharePptx(options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss, embed?.bytes, opts.steps);
			const both = [reason, embed?.note].filter(Boolean).join('; ');
			if (both) onDegraded(both);
		});
	};
	// LibreOffice (.odp) from its options step: editable text is its one choice.
	const exportOdp = (opts: ExportOptions) => {
		run('odp', 'LibreOffice', async (onStatus, onDegraded) => {
			const reason = await shareOffice('odp', options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss, opts.editable, undefined, opts.stripNotes, opts.steps);
			if (reason) onDegraded(reason);
		});
	};
	// The `.lattice` a re-openable export carries: the author's `source` (never the artifact
	// copy with a finish baked in) and the saved packages it uses — and no comments, ever.
	const embedPayload = (opts: ExportOptions) => (opts.embedSource ? embeddableLattice(source, deckTitle, Date.now(), deckPackages, deckId) : Promise.resolve(undefined));

	// Webpage (.html) export from its options step: notes ride by default; `stripNotes`
	// scrubs them from every copy in the shared file (see WebpageOptionsPanel).
	const exportHtml = (choice: WebpageExportChoice) => {
		setNarrationFailures(null);
		bakeRef.current = new AbortController();
		const signal = bakeRef.current.signal;
		run('html', 'Webpage', async (onStatus, onDegraded) => {
			try {
				const degradedReason = await shareHtmlPlayer(options, artifactSource, name, palette, mode, extraTheme, onStatus, extraCss, deckTitle, choice.stripNotes, choice.scheme, {
					captions: choice.narration.captions,
					audio: choice.narration.audio,
					allowPartial: choice.narration.allowPartial,
					voice: choice.narration.voice,
					guide: choice.narration.guide !== false,
					signal,
				}, choice.playerMotion, choice.embedWebPictures, choice.consentOrigins);
				// The export succeeded but shipped something lesser (today: the diagram bake did
				// not run). Hand the reason to the toast — the progress line it was announced on
				// is already gone by the time the file lands.
				if (degradedReason) onDegraded(degradedReason);
			} catch (e) {
				// A refused bake names the sentences it could not prepare. The toast can only carry
				// a line, so the LIST goes back to the panel, where the author can read it against
				// the deck. Duck-typed rather than `instanceof` so this file does not pull the bake
				// module (and Cadenza behind it) into the sheet's own bundle.
				const failures = (e as { name?: string; failures?: { slide: number; text: string; reason: string; bookend?: string }[] })?.failures;
				// A TERMINAL refusal (revoked key, no credit, dead host) carries no override, so it
				// is not stored as one — the toast says what to fix and the panel offers nothing.
				const err = e as { name?: string; failures?: { slide: number; text: string; reason: string; bookend?: string }[]; terminal?: string; voice?: { model: string; voice: string; speed: number; rung?: string } };
				if (err?.name === 'BakeIncompleteError' && failures && !err.terminal) setNarrationFailures({ failures, voice: err.voice ?? choice.narration.voice });
				throw e;
			}
		});
	};
	// The `.lattice` project from its options step: the photos the deck names ride inside it unless switched off.
	const exportLattice = (includePhotos: boolean) => {
		run('lattice', 'Lattice project', async (_onStatus, onDegraded) => {
			const reason = await shareLattice(source, name, deckTitle, deckId, Date.now(), deckPackages, includePhotos);
			if (reason) onDegraded(reason);
		});
	};
	// Image set (.zip) export from its options step: format / resolution / thumbnails /
	// SVG extraction — the shared kernel fills perfect-fidelity defaults.
	const exportImages = (imageOpts: ImageSetOptions) => {
		run('images', 'Image set', async (onStatus, onDegraded) => {
			const reason = await shareImageSet(options, artifactSource, name, palette, mode, imageOpts, extraTheme, onStatus, extraCss);
			if (reason) onDegraded(reason);
		});
	};
	// Marp bundle from its options step: `overflowMarker` decides who a clipped
	// slide's marker speaks to in the exported deck. Defaulted from Workspace
	// settings and overridable for THIS export — the bundle renders through the
	// browser runtime inside marp-cli, which is why the choice has to travel with
	// the artifact at all (engineering/decisions/2026-07-30-overflow-marker-register.md).
	const exportMarpBundle = (overflowMarker: OverflowMarker) => {
		// Resolves to a reason when the bundle dropped the deck's own script (marp-cli would run it).
		run('marp', 'Marp bundle', async (_onStatus, onDegraded) => {
			const reason = await shareMarp(options, source, name, palette, finishClass, finishExtraCss, overflowMarker, extraTheme, localComponents, deckId);
			if (reason) onDegraded(reason);
		});
	};
	// The export defaults to the deck's authored `color-mode:` when it has one (so a
	// system/inherited deck's panel reflects that), else the current preview mode.
	// `print` is a paper medium, not a screen scheme — the .html player has no print
	// mode, so a print-authored deck falls back to the current light/dark for the web player.
	const deckCm = deckColorMode(artifactSource);
	const deckDefaultScheme = deckCm && deckCm !== 'print' ? deckCm : mode;


	// What each menu row does. The rows themselves (icon, title, description) live in
	// `share-menu.tsx`, shared with the loading shell. `busy` is set only for rows that show
	// a spinner while its export runs, and `progress` also swaps the description for the export's
	// status line. A row with neither opens a sub-view or leaves the sheet.
	const act: Record<ShareRowId, { onClick: () => void; busy?: boolean; progress?: boolean }> = {
		live: { onClick: () => { close(); onCollaborate?.(); } },
		present: { onClick: () => { close(); onPresent(); } },
		pdf: { busy: busy === 'pdf', progress: true, onClick: () => setView('pdf') },
		pptx: { busy: busy === 'pptx', progress: true, onClick: () => setView('pptx') },
		odp: { busy: busy === 'odp', progress: true, onClick: () => setView('odp') },
		images: { busy: busy === 'images', progress: true, onClick: () => setView('imageset') },
		print: { onClick: () => setView('print') },
		html: { busy: busy === 'html', progress: true, onClick: () => setView('html') },
		captions: { busy: busy === 'captions', progress: true, onClick: () => run('captions', 'Captions', (onStatus) => shareCaptions(options, artifactSource, name, palette, mode, extraTheme, onStatus)) },
		lattice: { busy: busy === 'lattice', progress: true, onClick: () => setView('lattice') },
		md: { busy: busy === 'md', onClick: () => run('md', 'Markdown', async (_onStatus, onDegraded) => {
			const reason = await shareMarkdown(source, name, deckId, { theme: extraTheme?.name, finish: !!finishExtraCss, components: (localComponents ?? []).map((c) => c.name) });
			if (reason) onDegraded(reason);
		}) },
		marp: { onClick: () => setView('marp') },
		printsrc: { onClick: () => run('printsrc', 'Print source', () => sharePrintSource(source, name)) },
	};
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="md" persistent>
			<PanelHeader icon={SHARE_HEADER.icon} title={SHARE_HEADER.title(deckTitle)} />
			<PanelBody ref={bodyRef} padded={false} className="space-y-6 p-5">
					<ScrollTopOnMount key={shows} target={bodyRef} />
					{/* FIRST, so a hidden drawer never sits between `space-y` siblings. */}
					{printEver ? (
						<div hidden={view !== 'print'}>
							<Frozen active={printShown}>
								<PrintOptionsPanel options={options} source={artifactSource} name={name} palette={palette} mode={mode} extraTheme={extraTheme} extraCss={extraCss} resetKey={printShows} active={printShown} onWrite={onWrite} onBack={() => setView('menu')} />
							</Frozen>
						</div>
					) : null}
					{view === 'print' ? null : view === 'pdf' ? (
						<ExportOptionsPanel source={source} onWrite={onWrite} deckId={deckId} slideCount={slideCount} busy={busy === 'pdf'} status={progress} onBack={() => setView('menu')} onExport={exportPdf} />
					) : view === 'pptx' ? (
						<ExportOptionsPanel format="pptx" source={source} onWrite={onWrite} deckId={deckId} slideCount={slideCount} busy={busy === 'pptx'} status={progress} onBack={() => setView('menu')} onExport={exportPptx} />
					) : view === 'odp' ? (
						<ExportOptionsPanel format="odp" source={source} onWrite={onWrite} deckId={deckId} slideCount={slideCount} busy={busy === 'odp'} status={progress} onBack={() => setView('menu')} onExport={exportOdp} />
					) : view === 'html' ? (
						<WebpageOptionsPanel
							deckId={deckId}
							busy={busy === 'html'}
							status={progress}
							defaultScheme={deckDefaultScheme}
							source={artifactSource}
							project={projectDeck}
							narrationFailures={narrationFailures}
							onBack={() => setView('menu')}
							onExport={exportHtml}
							onCancel={() => bakeRef.current?.abort()}
							onWrite={onWrite}
						/>
					) : view === 'imageset' ? (
						<ImageSetOptionsPanel source={source} onWrite={onWrite} busy={busy === 'images'} status={progress} onBack={() => setView('menu')} onExport={exportImages} />
					) : view === 'lattice' ? (
						<LatticeOptionsPanel busy={busy === 'lattice'} status={progress} source={source} deckId={deckId} onBack={() => setView('menu')} onExport={exportLattice} />
					) : view === 'marp' ? (
						<MarpOptionsPanel source={source} onWrite={onWrite} busy={busy === 'marp'} status={progress} defaultMarker={loadSettings().overflowMarker} onBack={() => setView('menu')} onExport={exportMarpBundle} />
					) : (
						SHARE_MENU.map((section) => (
								<PanelSection key={section.label} label={section.label}>
									<p className="m-0 text-xs text-muted-foreground">{section.blurb}</p>
									{section.rows.map((r) => (
										<ShareRow key={r.id} demo={`share-${r.id}`} icon={r.icon} title={r.title} desc={r.desc} dev={r.dev} busy={act[r.id].busy} status={act[r.id].progress ? progress : undefined} onClick={act[r.id].onClick} />
									))}
								</PanelSection>
							))
					)}
			</PanelBody>
		</PanelSheet>
	);
}
