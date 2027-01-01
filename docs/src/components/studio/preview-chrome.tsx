import { X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';

// THE FRAME OF A READ-ONLY PREVIEW OVER THE STUDIO: the chat's draft (ChatDraftPreview) and the reader's file of a view
// (LensFilePreview). Two shapes: over the preview pane (`pane`), or a full-screen sheet (`sheet`) where the panel that
// opened it is itself a sheet. One place for the keys, the focus and the two frames, so the two previews never drift.

export type PreviewVariant = 'pane' | 'sheet';

/**
 * Esc closes the preview, and `keys` handles the rest. On the window, in the CAPTURE phase, so it runs before a dialog
 * underneath hears the key: one Esc closing both a preview and the chat sheet under it lost the author's place. Typing in
 * a field, and a menu or popover open above the preview, keep their keys.
 */
export function usePreviewKeys(onClose: () => void, keys?: (key: string) => void): void {
	React.useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (document.documentElement.hasAttribute('data-vetrina-holding')) return; // a tour is running: every key is its own
			const t = e.target as HTMLElement | null;
			if (t?.closest?.('input, textarea, [contenteditable="true"], .cm-editor')) return;
			if (document.querySelector('[role="menu"], [data-radix-popper-content-wrapper]')) return;
			if (e.key === 'Escape') {
				e.stopImmediatePropagation();
				e.preventDefault();
				onClose();
			} else keys?.(e.key);
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [onClose, keys]);
}

/** The sheet is a dialog: it takes focus (on `closeRef`) when it opens and gives it back when it closes. */
export function useSheetFocus(variant: PreviewVariant, closeRef: React.RefObject<HTMLButtonElement | null>): void {
	React.useEffect(() => {
		if (variant !== 'sheet') return;
		const back = document.activeElement as HTMLElement | null;
		closeRef.current?.focus();
		return () => {
			if (back?.isConnected) back.focus();
		};
	}, [variant, closeRef]);
}

/**
 * The frame: in `pane`, the band over the slide inside the preview pane; in `sheet`, a full-screen dialog on <body> with
 * a title row, the slide, and the band at the bottom in thumb reach. `pointer-events-auto` on the sheet: a modal sheet
 * under it turns pointer events off on everything outside itself, this portal included.
 */
export function PreviewFrame({ variant, label, title, closeLabel, onClose, closeRef, sheetRef, frameStyle, band, slide, data }: {
	variant: PreviewVariant;
	label: string;
	title: string;
	closeLabel: string;
	onClose: () => void;
	closeRef: React.RefObject<HTMLButtonElement | null>;
	sheetRef?: React.RefObject<HTMLDivElement | null>;
	frameStyle?: React.CSSProperties;
	band: React.ReactNode;
	slide: React.ReactNode;
	/** The data attribute that marks the frame, for tests and for the shell (`data-chat-draft`, `data-lens-file`). */
	data: string;
}) {
	const marker = { [data]: '' };
	if (variant === 'sheet')
		return createPortal(
			<div ref={sheetRef} role="dialog" aria-modal="true" aria-label={label} {...marker} className="lx-ui pointer-events-auto fixed inset-0 z-[70] flex flex-col bg-background">
				<div className="flex items-center justify-between px-4 pt-3 pb-2">
					<span className="text-[13px] font-semibold">{title}</span>
					<button ref={closeRef} type="button" onClick={onClose} aria-label={closeLabel} className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground">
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
		<div {...marker} className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-card p-4 sm:p-5">
			<div className="absolute inset-x-3 top-3 z-10">{band}</div>
			<div className="relative overflow-hidden rounded-[2px] outline outline-2 outline-[var(--accent)]" style={frameStyle}>
				{slide}
			</div>
		</div>
	);
}
