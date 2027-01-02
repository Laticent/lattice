import { ChevronDown, FileText, Plus } from 'lucide-react';
import type * as React from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { LensDef } from '@/lib/lente-host';
import { cn } from '@/lib/utils';
import type { PresentLens } from '../../lib/deck-lint';
import { LensIcon } from './icons';

export type LensEntry = { key: PresentLens; label: string; desc: string; icon: React.ReactNode };

// `dense` sizing — deliberately the SAME metrics the preview header's `Slide N / M` pill
// carries (`px-2 py-0.5 font-sans text-[12px]`), because the two sit in one row and a pill
// that is nearly-but-not-quite its neighbor's height reads as a mistake. Matching the text
// size is what makes the heights identical rather than close: both pills' line box is
// `normal` leading over the same 12px face, so equal padding + equal border ⇒ equal height.
//
// The `min-h` is what keeps that true in the state the padding alone cannot reach: below
// `@[21rem]` the label is `display:none`, and a flex container has no strut, so the pill's
// height would fall to its 14px icon — 5px SHORTER than the counter, the same mismatch in
// the other direction. The floor restates the counter's own box from its own metrics —
// `1lh` + `py-0.5` + the 1px border, under the `.lx-ui` border-box reset — so it tracks a
// reader's raised minimum font size instead of freezing today's 25.2px (measured: 25.19px
// at the default, 44.39px at a 24px browser minimum, matching the counter at both). Do NOT
// replace it with a px constant. `1lh` here is the COMPUTED line-height — an inherited
// unitless 1.6 over the element's own used font size, not `normal`'s font-metric value.
const DENSE_PILL = 'min-h-[calc(1lh_+_0.25rem_+_2px)] gap-1 px-2 py-0.5 text-[12px]';

// The base reader-lens catalog when a deck defines no `lenses:` registry: just the whole deck. The
// old author-blind `exec`/`onepager` heuristics are RETIRED — a reader view is now something the author
// builds and APPROVES in the Lenses panel, never a machine's un-vetted guess. A registry deck supplies
// its own entries via `lensEntriesFrom` below. ONE source of truth (key + label + desc + icon).
export const LENSES: LensEntry[] = [{ key: 'full', label: 'Full deck', desc: 'The whole source', icon: <FileText className="size-3.5" /> }];

/** Build picker entries from registry lens defs (already filtered by the caller — author preview
 *  passes all visible lenses, Present passes only reader-eligible ones). `full` keeps its icon; a
 *  registry lens gets a generic lens glyph and its authored label. */
export function lensEntriesFrom(defs: LensDef[]): LensEntry[] {
	return defs.map((d) =>
		d.id === 'full'
			? { key: 'full', label: d.label || 'Full deck', desc: 'The whole source', icon: <FileText className="size-3.5" /> }
			: { key: d.id, label: d.label, desc: d.single ? 'A single slide' : d.base === 'all' ? 'Everything except opted-out slides' : 'The slides tagged for it', icon: <LensIcon className="size-3.5" /> },
	);
}

/**
 * One reader-lens picker, shared by the editor's preview header AND Present mode
 * so the two can't drift. It is LABELED at every width — the label truncates in a
 * tight container but is never hidden behind a breakpoint, because a bare glyph is
 * undiscoverable (worst on touch, where there is no hover tooltip to recover it).
 * `count`/`total` show the reshaped slide count when a filtering lens is active.
 * `lenses` overrides the catalog (a deck's registry lenses); defaults to just "Full deck".
 * `onAddView`, when a deck has no reader views yet, turns the otherwise-inert "Full deck" label into a
 * discoverable entry point to the Lenses panel (the editor passes it; Present, a reader takeover, omits it).
 */
export function LensPicker({ value, onChange, count, total, align = 'start', className, menuClassName, onAddView, lenses = LENSES, dense = false, labelClassName }: {
	value: PresentLens;
	onChange: (l: PresentLens) => void;
	count?: number;
	total?: number;
	align?: 'start' | 'center' | 'end';
	className?: string;
	/** Opt-in COMPACT mode, two things at once:
	 *  1. the pill is sized to the `Slide N / M` counter it shares a row with —
	 *     `px-2 py-0.5 text-[12px]`, the counter's own metrics, so the two pills are one
	 *     height instead of the picker standing ~9px taller and setting the whole band's
	 *     height by itself;
	 *  2. the label collapses to its icon on a NARROW CONTAINER (a `@[…]` container query —
	 *     the parent must be a `[container-type:inline-size]` size container), so a preview
	 *     pane dragged narrow keeps a usable header instead of forcing the row wider.
	 *  The editor's preview-pane header passes this. Present (a reader takeover with room)
	 *  omits it → its roomier default size, labeled except on an upright phone (`labelClassName`). */
	dense?: boolean;
	/** Extra classes for the view's name beside its icon (Present keeps it for a screen reader alone on an upright phone,
	 *  where the bar has no room for it: it was cut to "F."). */
	labelClassName?: string;
	/** Extra classes for the portaled menu (Present passes its card surface). No z-index is needed: the
	 *  menu already sits above Present's `z-[100]` takeover, and above toasts (ui/sonner.tsx, LAYERING). */
	menuClassName?: string;
	/** Editor-only: when the deck has no reader views yet, make the "Full deck" pill open the Lenses panel
	 *  so the feature is discoverable from the deck surface (not buried in Mastro). */
	onAddView?: () => void;
	lenses?: LensEntry[];
}) {
	const catalog = lenses.length ? lenses : LENSES;
	const active = catalog.find((l) => l.key === value) ?? catalog[0];
	// Only "Full deck" (a deck with no reader views yet) → there's nothing to switch TO. In the editor,
	// make it a discoverable entry to the Lenses panel ("+ Reader view"); elsewhere (Present) it's a plain
	// status label, not a dead 1-item dropdown. A reader view is added + approved in the Lenses panel.
	if (catalog.length <= 1) {
		if (onAddView) {
			return (
				<button type="button" onClick={onAddView} data-demo="reader-view" aria-label="New reader view" title="No reader views yet — add one in the Reader views panel" className={cn('group inline-flex min-w-0 shrink items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 font-sans text-[12.5px] font-semibold normal-case tracking-normal text-foreground hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]', dense && DENSE_PILL, className)}>
					<span className="shrink-0">{active.icon}</span>
					<span className={cn('truncate', dense && 'hidden @[21rem]:inline')}>{active.label}</span>
					<span className={cn('shrink-0 text-muted-foreground group-hover:text-[var(--accent)]', dense && 'hidden @[27rem]:inline')}>·</span>
					<span className={cn('inline-flex shrink-0 items-center gap-0.5 text-[var(--accent)]', dense && 'hidden @[27rem]:inline-flex')}><Plus className="size-3.5" />Reader view</span>
				</button>
			);
		}
		return (
			<span className={cn('inline-flex min-w-0 shrink items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 font-sans text-[12.5px] font-semibold normal-case tracking-normal text-muted-foreground', dense && DENSE_PILL, className)}>
				<span className="shrink-0">{active.icon}</span>
				<span className={cn('truncate', dense && 'hidden @[21rem]:inline', labelClassName)}>{active.label}</span>
			</span>
		);
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" data-demo="reader-view" aria-label={`Reader view: ${active.label}${value !== 'full' && count != null && total != null ? ` · ${count}/${total}` : ''}`} className={cn('inline-flex min-w-0 shrink items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 font-sans text-[12.5px] font-semibold normal-case tracking-normal text-foreground hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]', dense && DENSE_PILL, className)}>
					<span className="shrink-0">{active.icon}</span>
					<span className={cn('truncate', dense && 'hidden @[21rem]:inline', labelClassName)}>{active.label}</span>
					{value !== 'full' && count != null && total != null && <span className={cn('shrink-0 text-muted-foreground', dense && 'hidden @[24rem]:inline')}>· {count}/{total}</span>}
					<ChevronDown className="size-3.5 shrink-0" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align={align} className={cn('w-56', menuClassName)}>
				<DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">View — which slides show</DropdownMenuLabel>
				{catalog.map((l) => (
					<DropdownMenuItem key={l.key} onSelect={() => onChange(l.key)} className="flex-col items-start gap-0.5">
						<span className="flex w-full items-center gap-2 text-[12.5px] font-semibold text-[var(--text-heading)]"><span className="shrink-0">{l.icon}</span>{l.label}{value === l.key && <span className="ml-auto text-[var(--accent)]">✓</span>}</span>
						<span className="pl-[22px] text-[11px] text-muted-foreground">{l.desc}</span>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
