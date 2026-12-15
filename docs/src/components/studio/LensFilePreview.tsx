import { ChevronLeft, ChevronRight, FileText, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { slideCount } from '@/components/studio/ai/mastro-edits.js';
import { cn } from '@/lib/utils';
import DeckPreview from '../DeckPreview';
import type { DraftRender } from './ChatDraftPreview';
import { hasDrawnFence } from './slide-thumb';

// THE READER'S FILE, BEFORE APPROVAL (engineering/decisions/2026-12-11-lente-deck-state-machine.md §4.3). A reader view
// that composes (§3.4) holds slides the deck does not: two panes from other slides, side by side. The editor's preview
// draws only slides the author can edit, so it cannot show them. This view draws the file a reader of the view gets,
// composed slides included, read-only, so nothing is approved unseen. It writes nothing.
//
// The same two shapes as the chat's draft preview (ChatDraftPreview): over the preview pane on a desktop or tablet, a
// full-screen sheet on a phone. Arrows and the buttons page through the file; Esc and Close close it.

export type LensFile = { lensId: string; label: string; text: string };

export function LensFilePreview({ file, render, variant, frameStyle, onClose }: { file: LensFile; render: DraftRender; variant: 'pane' | 'sheet'; frameStyle?: React.CSSProperties; onClose: () => void }) {
	const count = Math.max(1, slideCount(file.text));
	const [at, setAt] = React.useState(1);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new file starts on its first slide.
	React.useEffect(() => setAt(1), [file]);
	const go = React.useCallback((d: number) => setAt((i) => Math.min(count, Math.max(1, i + d))), [count]);

	React.useEffect(() => {
		// Capture phase, as the chat's draft preview does: Esc closes this view before a sheet underneath hears it.
		const onKey = (e: KeyboardEvent) => {
			const t = e.target as HTMLElement | null;
			if (t?.closest?.('input, textarea, [contenteditable="true"], .cm-editor')) return;
			if (document.querySelector('[role="menu"], [data-radix-popper-content-wrapper]')) return;
			if (e.key === 'Escape') {
				e.stopImmediatePropagation();
				e.preventDefault();
				onClose();
			} else if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
			else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [onClose, go]);

	const closeRef = React.useRef<HTMLButtonElement>(null);
	React.useEffect(() => {
		if (variant !== 'sheet') return;
		const back = document.activeElement as HTMLElement | null;
		closeRef.current?.focus();
		return () => {
			if (back?.isConnected) back.focus();
		};
	}, [variant]);

	const btn = 'inline-flex shrink-0 items-center justify-center gap-1 rounded-md text-[12px] font-semibold disabled:opacity-40 h-8 px-2.5 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-3.5';
	const band = (
		<section aria-label="The reader's file" className={cn('pointer-events-auto flex flex-wrap items-center gap-2 border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12.5px] text-foreground', variant === 'pane' ? 'rounded-lg shadow-sm' : 'border-x-0 border-b-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]')}>
			<FileText className="size-4 shrink-0 max-sm:hidden" aria-hidden />
			<span className={cn('min-w-0 flex-1 font-semibold', variant === 'sheet' && 'basis-full')}>
				{file.label}: the file a reader gets · read-only
			</span>
			<button type="button" onClick={() => go(-1)} disabled={at <= 1} aria-label="Previous slide" aria-keyshortcuts="ArrowLeft" className={cn(btn, 'text-muted-foreground hover:text-foreground')}>
				<ChevronLeft className="size-4" />
			</button>
			<span className="font-mono text-[11px] tabular-nums text-muted-foreground" aria-live="polite">
				{at} / {count}
			</span>
			<button type="button" onClick={() => go(1)} disabled={at >= count} aria-label="Next slide" aria-keyshortcuts="ArrowRight" className={cn(btn, 'text-muted-foreground hover:text-foreground')}>
				<ChevronRight className="size-4" />
			</button>
			<button ref={variant === 'pane' ? closeRef : undefined} type="button" onClick={onClose} aria-keyshortcuts="Escape" className={cn(btn, 'border border-border bg-background')}>
				Close
			</button>
		</section>
	);
	const slide = (
		<DeckPreview
			key={`${file.lensId}:${file.text.length}`}
			options={render.options}
			sample={file.text}
			drawn={hasDrawnFence(file.text)}
			slideIndex={at - 1}
			slideCount={count}
			// No slide-alone fallback: the file is the whole deck a reader gets, page numbers included, so it always renders
			// whole (a short file; the slice route would number a slide 1 of 1 when it cannot trust the position).
			paletteOverride={render.paletteOverride}
			extraTheme={render.extraTheme}
			modeOverride={render.modeOverride}
			extraCss={render.extraCss}
			webOrigins={render.webOrigins}
			className="size-full"
			aria-label={`Slide ${at} of ${count} of the reader's file`}
		/>
	);

	if (variant === 'sheet')
		return createPortal(
			<div role="dialog" aria-modal="true" aria-label="The reader's file" data-lens-file className="lx-ui pointer-events-auto fixed inset-0 z-[70] flex flex-col bg-background">
				<div className="flex items-center justify-between px-4 pt-3 pb-2">
					<span className="text-[13px] font-semibold">The reader’s file</span>
					<button ref={closeRef} type="button" onClick={onClose} aria-label="Close the reader's file" className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground">
						<X className="size-5" />
					</button>
				</div>
				<div className="flex min-h-0 flex-1 items-center justify-center px-2">
					<div className="relative aspect-video w-full overflow-hidden rounded-md border border-[var(--accent)]" style={frameStyle?.aspectRatio ? { aspectRatio: frameStyle.aspectRatio } : undefined}>
						{slide}
					</div>
				</div>
				{band}
			</div>,
			document.body,
		);
	return (
		<div data-lens-file className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-card p-4 sm:p-5">
			<div className="absolute inset-x-3 top-3 z-10">{band}</div>
			<div className="relative overflow-hidden rounded-[2px] outline outline-2 outline-[var(--accent)]" style={frameStyle}>
				{slide}
			</div>
		</div>
	);
}
