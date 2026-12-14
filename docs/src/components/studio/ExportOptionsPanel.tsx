// Export options — the pre-export step for PDF and PowerPoint. The deck's notes +
// descriptions already ride into their native export homes automatically; two things are
// the author's deliberate choice, both default OFF:
//   · COMMENTS (PDF only) — app-state review feedback that should enter a shared PDF only
//     when the author says so (a board handout shouldn't silently carry private review
//     notes; a reviewer handoff should). engineering/decisions/2026-07-04-comments-layer.md.
//   · RE-OPENABLE — the deck's `.lattice` rides inside the file so the recipient can open
//     and edit it in the Studio. It carries speaker notes and hidden slides, never
//     comments. engineering/decisions/2026-10-05-reopenable-exports.md.
//   · EDITABLE TEXT (PowerPoint, LibreOffice) — every paragraph a real text box instead of
//     one picture per slide. Off by default: the picture is exact, and editable text depends
//     on the fonts the file embeds.
//     engineering/decisions/2026-10-06-calco-office-export-library.md.
// So tapping "PDF", "PowerPoint" or "LibreOffice" lands here first — pick what rides along,
// then Download.

import { ArrowLeft, BookOpen, Download, FileArchive, Layers, Loader2, MessageSquare, MicOff, Type } from 'lucide-react';
import * as React from 'react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { type CommentScope, commentCount, deckHasHandouts, deckSteps, type ExportOptions, loadEmbedSource, saveEmbedSource } from './export-options';
import { FontsControl } from './FontsControl';
import { OffFencesNotice } from './OffFencesNotice';
import { PicturesControl, ResolutionControl } from './PicturesControl';


const FORMAT_LABEL = { pdf: 'PDF', pptx: 'PowerPoint', odp: 'LibreOffice' } as const;

/** A switch's shown state: off while the handout is on, its own value otherwise. */
function unlessHandout(handout: boolean, on: boolean): boolean {
	return !handout && on;
}

/** The line under the panel's heading: what the download will be. */
function panelSummary(handout: boolean, isPdf: boolean, editable: boolean): string {
	if (handout) return 'Each slide with its handout notes below, on portrait pages.';
	if (isPdf) return 'One slide per page, high-resolution.';
	return editable ? 'Real text boxes over a picture of each slide.' : 'One full-bleed picture per slide.';
}

/** What Download sends. A handout carries no comments, steps or re-openable copy, whatever their switches say. */
function exportChoices(o: { format: string; handout: boolean; isPdf: boolean; isOffice: boolean; commentsInPdf: boolean; total: number; commentScope: CommentScope; embedSource: boolean; editable: boolean; stripNotes: boolean; hasSteps: boolean; stepsOn: boolean }): ExportOptions {
	const plain = !o.handout;
	const reopenable = o.format !== 'odp' && o.embedSource && !o.stripNotes;
	return {
		commentsInPdf: plain && o.isPdf && o.commentsInPdf && o.total > 0,
		commentScope: o.commentScope,
		embedSource: plain && reopenable,
		editable: o.isOffice && o.editable,
		stripNotes: o.stripNotes,
		steps: plain && o.hasSteps && o.stepsOn,
		handoutNotes: o.handout,
	};
}

/** Handout notes: the deck's `@handout` words under each slide. Never a speaker note. */
function HandoutNotesRow({ offer, on, busy, onChange }: { offer: boolean; on: boolean; busy: boolean; onChange: (v: boolean) => void }) {
	if (!offer) return null;
	return (
		<div className="rounded-xl border border-border bg-background p-3.5">
			<div className="flex items-start justify-between gap-3">
				<span className="flex items-start gap-2">
					<BookOpen className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
					<span>
						<span className="block text-[13px] font-semibold text-[var(--text-heading)]">Include handout notes</span>
						<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
							{on
								? 'Each slide prints with its handout notes below it, on portrait pages; long notes continue on the next page. Speaker notes never print. A handout carries no comments, steps or re-openable copy.'
								: 'Turn on to print each slide with its handout notes below it, for someone reading the deck later.'}
						</span>
					</span>
				</span>
				<Switch className="mt-0.5" aria-label="Include handout notes" checked={on} disabled={busy} onCheckedChange={onChange} />
			</div>
		</div>
	);
}
export function ExportOptionsPanel({
	format = 'pdf',
	deckId,
	slideCount,
	busy,
	status,
	onBack,
	source,
	onWrite,
	onExport,
}: {
	/** Which export this step is for. Only the PDF takes sticky notes; only the office
	 *  formats take editable text; LibreOffice cannot carry the re-openable source. */
	format?: 'pdf' | 'pptx' | 'odp';
	deckId?: string;
	/** The deck's rendered slide count — bounds a comment's anchor so the count
	 *  shown here matches exactly what the export embeds (see export-options). */
	slideCount?: number;
	busy?: boolean;
	status?: string | null;
	/** The deck, for the off-fence notice (#2758). */
	source?: string;
	/** Edits the deck (the off-fence notice's "Turn on"). */
	onWrite?: (label: string, updater: (s: string) => string) => void;
	onBack: () => void;
	onExport: (opts: ExportOptions) => void;
}) {
	// Default OFF: comments are private review — including them in a shared PDF is a
	// deliberate opt-in, so the plain one-tap PDF never leaks review notes.
	const [commentsInPdf, setCommentsInPdf] = React.useState(false);
	const [commentScope, setCommentScope] = React.useState<CommentScope>('all');
	// Remembered per deck (export-options.ts): the answer for THIS deck's audience.
	const [embedSource, setEmbedSource] = React.useState(() => loadEmbedSource(deckId));
	const [editable, setEditable] = React.useState(false);
	// Default OFF: notes ride, as on the CLI and the webpage export (#1833). Offered only where
	// the file has a notes pane to put them in: LibreOffice always, PowerPoint with editable text
	// (the picture-per-slide PowerPoint writes no notes).
	const [stripNotesOn, setStripNotes] = React.useState(false);
	// Off by default: a file you send reads one slide a page. Offered only on a deck that steps.
	const [stepsOn, setSteps] = React.useState(false);
	const hasSteps = React.useMemo(() => deckSteps(source), [source]);
	const isPdf = format === 'pdf';
	// On by default: a deck with handout notes was written to be read later, so its PDF carries them
	// (owner, 2026-12-14). Offered on a PDF of a deck with handout notes; off gives the plain PDF.
	const [handoutOn, setHandout] = React.useState(true);
	const offerHandout = React.useMemo(() => isPdf && deckHasHandouts(source), [isPdf, source]);
	const handout = offerHandout && handoutOn;
	// A handout locks the switches it cannot carry: shown off and disabled, their own setting kept for the plain PDF.
	const held = Boolean(busy) || handout;
	const isOffice = format === 'pptx' || format === 'odp';
	const label = FORMAT_LABEL[format];
	const writesNotes = format === 'odp' || (format === 'pptx' && editable);
	const stripNotes = writesNotes && stripNotesOn;
	const total = commentCount(deckId, 'all', slideCount);
	const inScope = commentCount(deckId, commentScope, slideCount);

	return (
		<div className="space-y-5 pb-24">
			<button type="button" onClick={onBack} disabled={busy} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground hover:text-[var(--text-heading)] disabled:opacity-50">
				<ArrowLeft className="size-3.5" />All formats
			</button>

			<section className="space-y-3">
				<div>
					<h3 className="text-[15px] font-semibold text-[var(--text-heading)]">Export {label}</h3>
					<p className="mt-0.5 text-[12px] text-muted-foreground">{panelSummary(handout, isPdf, editable)} Choose what rides along before you download.</p>
				</div>

				{source ? <OffFencesNotice source={source} onWrite={onWrite} /> : null}

				{/* Handout notes — the deck's `@handout` words under each slide. Never a speaker note. */}
				<HandoutNotesRow offer={offerHandout} on={handout} busy={!!busy} onChange={setHandout} />

				{/* Comments → sticky notes. Only actionable when the deck has comments. */}
				{isPdf && (
				<div className="rounded-xl border border-border bg-background p-3.5">
					<div className="flex items-start justify-between gap-3">
						<span className="flex items-start gap-2">
							<MessageSquare className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
							<span>
								<span className="block text-[13px] font-semibold text-[var(--text-heading)]">Add comments as sticky notes</span>
								<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
									{total > 0
										? 'Each review comment becomes a PDF sticky note on its slide — click to read in any PDF viewer.'
										: 'No comments on this deck yet — add them in a slide’s Comments tab.'}
								</span>
							</span>
						</span>
						<Switch className="mt-0.5" aria-label="Add comments as sticky notes" checked={unlessHandout(handout, commentsInPdf && total > 0)} disabled={held || total === 0} onCheckedChange={setCommentsInPdf} />
					</div>

					{commentsInPdf && total > 0 && (
						<div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
							<RadioGroup aria-label="Which comments to include" className="overflow-hidden rounded-md border border-border" value={commentScope} onValueChange={(v) => setCommentScope(v as 'all' | 'open')}>
								{([
									{ label: 'All', value: 'all' as const },
									{ label: 'Open only', value: 'open' as const },
								]).map((o, i) => (
									<RadioGroupItem
										key={o.value}
										value={o.value}
										className={cn('px-2.5 py-1 text-[12px] text-foreground hover:bg-[var(--accent-soft)] data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground', i > 0 && 'border-l border-border')}
									>
										{o.label}
									</RadioGroupItem>
								))}
							</RadioGroup>
							<span className="text-[11.5px] text-muted-foreground">{inScope} {inScope === 1 ? 'note' : 'notes'}</span>
						</div>
					)}
				</div>
				)}

				{/* Editable text: the office formats only. */}
				{isOffice && (
					<div className="rounded-xl border border-border bg-background p-3.5">
						<div className="flex items-start justify-between gap-3">
							<span className="flex items-start gap-2">
								<Type className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
								<span>
									<span className="block text-[13px] font-semibold text-[var(--text-heading)]">Editable text</span>
									<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
										Every paragraph becomes a text box you can edit, with the deck’s fonts built in. Charts and diagrams stay pictures.
									</span>
									{format === 'pptx' && (
										<span className="mt-1 block text-[11.5px] leading-snug text-muted-foreground">
											Sending it to an iPhone? Send the PDF, or leave this off: iPhone Preview can draw shapes from one slide on another.
										</span>
									)}
								</span>
							</span>
							<Switch className="mt-0.5" aria-label="Editable text" checked={editable} disabled={busy} onCheckedChange={setEditable} />
						</div>
					</div>
				)}

				{/* Speaker notes — they ride by default; this is the opt-out for a file you send. */}
				{writesNotes && (
					<div className="rounded-xl border border-border bg-background p-3.5">
						<div className="flex items-start justify-between gap-3">
							<span className="flex items-start gap-2">
								<MicOff className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
								<span>
									<span className="block text-[13px] font-semibold text-[var(--text-heading)]">Strip speaker notes</span>
									<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
										{stripNotes
											? 'Each slide’s notes pane is left empty.'
											: `Your speaker notes go in each slide’s notes pane, where anyone who opens the ${label} file can read them. Turn on to leave them out.`}
									</span>
								</span>
							</span>
							<Switch className="mt-0.5" aria-label="Strip speaker notes" checked={stripNotes} disabled={busy} onCheckedChange={setStripNotes} />
						</div>
					</div>
				)}

				{/* One page per step — the CLI's `--steps`. */}
				{hasSteps && (
					<div className="rounded-xl border border-border bg-background p-3.5">
						<div className="flex items-start justify-between gap-3">
							<span className="flex items-start gap-2">
								<Layers className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
								<span>
									<span className="block text-[13px] font-semibold text-[var(--text-heading)]">One page per step</span>
									<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
										{stepsOn
											? 'Each build or focus slide becomes one page per step, and every page keeps its slide’s number.'
											: 'Build and focus slides export once each, with everything shown. Turn on to give each step its own page.'}
									</span>
								</span>
							</span>
							<Switch className="mt-0.5" aria-label="One page per step" checked={unlessHandout(handout, stepsOn)} disabled={held} onCheckedChange={setSteps} />
						</div>
					</div>
				)}

				{/* Each control keys on the deck so a deck switch resets it, and each key is its own: two siblings sharing
				    `key={deckId}` let React keep a stale copy of one beside the new one (two Resolution controls, and the
				    Share dialog's Download PDF click timed out under the open copy; PR #3153). */}
				<ResolutionControl key={`resolution-${deckId}`} deckId={deckId} source={source} busy={busy} format={format} />
				{/* A handout places the Print drawer's pictures; the Pictures setting shapes the slide-per-page PDF only. */}
				{!handout && <PicturesControl key={`pictures-${deckId}`} deckId={deckId} source={source} busy={busy} applies={isPdf ? 'the PDF writes' : `${label} slides use`} />}
				<FontsControl key={`fonts-${deckId}`} deckId={deckId} source={source} busy={busy} format={isPdf ? 'pdf' : 'office'} />

				{/* Re-openable: the deck's source rides inside the file. */}
				{format !== 'odp' && (
				<div className="rounded-xl border border-border bg-background p-3.5">
					<div className="flex items-start justify-between gap-3">
						<span className="flex items-start gap-2">
							<FileArchive className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
							<span>
								<span className="block text-[13px] font-semibold text-[var(--text-heading)]">Re-openable in Lattice</span>
								<span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
									{stripNotes
										? 'Off while speaker notes are stripped: the re-openable copy is the deck itself, notes included.'
										: `Anyone you send this ${label} to can import it in Lattice and edit the deck. It includes your speaker notes, hidden slides and the photos the deck uses, as stored in your Library (up to 32 MB of them); comments stay out.`}
								</span>
							</span>
						</span>
						<Switch className="mt-0.5" aria-label="Re-openable in Lattice" checked={unlessHandout(handout, embedSource && !stripNotes)} disabled={held || stripNotes} onCheckedChange={setEmbedSource} />
					</div>
				</div>
				)}
			</section>

			<button
				type="button"
				data-demo={isPdf ? 'pdf-download' : 'pptx-download'}
				disabled={busy}
				onClick={() => {
					if (format !== 'odp') saveEmbedSource(deckId, embedSource);
					onExport(exportChoices({ format, handout, isPdf, isOffice, commentsInPdf, total, commentScope, embedSource, editable, stripNotes, hasSteps, stepsOn }));
				}}
				className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-[13.5px] font-semibold text-[var(--on-accent,#fff)] hover:opacity-90 disabled:opacity-60"
			>
				{busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
				{busy ? status || 'Exporting…' : `Download ${label}`}
			</button>
		</div>
	);
}
