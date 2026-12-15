import { ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import * as React from 'react';
import { slideCount } from '@/components/studio/ai/mastro-edits.js';
import { cn } from '@/lib/utils';
import DeckPreview from '../DeckPreview';
import type { DraftRender } from './ChatDraftPreview';
import { PreviewFrame, type PreviewVariant, usePreviewKeys, useSheetFocus } from './preview-chrome';
import { hasDrawnFence } from './slide-thumb';

// THE READER'S FILE, BEFORE APPROVAL (engineering/decisions/2026-12-11-lente-deck-state-machine.md §4.3). A reader view
// that composes (§3.4) holds slides the deck does not: two panes from other slides, side by side. The editor's preview
// draws only slides the author can edit, so it cannot show them. This view draws the file a reader of the view gets,
// composed slides included, read-only, so nothing is approved unseen. It writes nothing.
//
// The same two shapes as the chat's draft preview, in one frame (./preview-chrome.tsx): over the preview pane where Reader
// views docks, a full-screen sheet where it is a sheet. Arrows and the buttons page through the file; Esc and Close close it.

export type LensFile = { lensId: string; label: string; text: string };

export function LensFilePreview({ file, render, variant, frameStyle, onClose }: { file: LensFile; render: DraftRender; variant: PreviewVariant; frameStyle?: React.CSSProperties; onClose: () => void }) {
	const count = Math.max(1, slideCount(file.text));
	const [at, setAt] = React.useState(1);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new file starts on its first slide.
	React.useEffect(() => setAt(1), [file]);
	const go = React.useCallback((d: number) => setAt((i) => Math.min(count, Math.max(1, i + d))), [count]);

	// Esc closes (./preview-chrome.tsx); the arrows and Page Up/Down page through the file.
	const page = React.useCallback(
		(key: string) => {
			if (key === 'ArrowRight' || key === 'PageDown') go(1);
			else if (key === 'ArrowLeft' || key === 'PageUp') go(-1);
		},
		[go],
	);
	usePreviewKeys(onClose, page);
	const closeRef = React.useRef<HTMLButtonElement>(null);
	useSheetFocus(variant, closeRef);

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
			<button type="button" onClick={onClose} aria-keyshortcuts="Escape" className={cn(btn, 'border border-border bg-background')}>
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

	return <PreviewFrame variant={variant} label="The reader's file" title="The reader’s file" closeLabel="Close the reader's file" onClose={onClose} closeRef={closeRef} frameStyle={frameStyle} band={band} slide={slide} data="data-lens-file" />;
}
