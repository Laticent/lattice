import { X } from 'lucide-react';

/** The one-time note at Read: this deck is yours to change. It waits while a tour or a lesson is talking, since both
 *  stand at the bottom of the screen and the tour's bar would be written over it. */
export function SampleDeckHint({ seen, touring, onDismiss }: { seen: boolean; touring: boolean[]; onDismiss: () => void }) {
	if (seen || touring.some(Boolean)) return null;
	return (
		<div className="absolute bottom-[calc(100%+8px)] left-3 z-20 flex max-w-[calc(100%-24px)] items-center gap-2 rounded-full border border-border bg-[color-mix(in_srgb,var(--bg-alt)_96%,transparent)] px-3.5 py-1.5 text-[12.5px] text-[var(--text-heading)] shadow-sm backdrop-blur">
			<span>This sample deck is <b className="font-semibold">yours</b> — tap Edit this slide to change it.</span>
			<button type="button" onClick={onDismiss} aria-label="Dismiss hint" className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-[var(--text-heading)]"><X className="size-3.5" /></button>
		</div>
	);
}
