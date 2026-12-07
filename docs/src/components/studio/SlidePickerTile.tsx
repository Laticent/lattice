import { ChevronDown, Layers, Plus } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { PooledThumbFace } from './preview-pool';
import type { VariantAxis } from './slide-variants';
import type { PickerView } from './studio-store';

/** A slide the gallery can insert: a catalog component, a saved local component, or
 *  the synthetic Blank tile. A superset of the editor's completion shape, so it also
 *  feeds `Editor.completionComponents`. */
export type PickerItem = {
	name: string;
	/** A plain-English name for the tile, where it differs from the class it writes: the pane
	 *  layouts show "Two columns" / "Top and bottom" and insert `columns` / `rows`
	 *  (manifest `label`; design note 2026-09-28 §7.2). */
	label?: string;
	bucket: string;
	description: string;
	skeleton: string;
	/** Catalog facets (absent on local components). */
	function?: string;
	form?: string;
	substance?: string;
	tags?: string[];
	/** The everyday words an author types to find it (manifest `searchTerms`). */
	searchTerms?: string[];
	/** Detail-rail prose. */
	purpose?: string;
	/** A local component's own CSS → preview `extraCss` so its tile renders STYLED. */
	css?: string;
	/** The component's variant tokens (the alternate LOOKS it offers). Each is a child
	 *  of this component — insertable as skeleton + token. */
	variants?: string[];
	/** The component's own grouping of those variants (manifest `variantAxes`): which
	 *  are mutually exclusive and which stack. Absent until a manifest declares it. */
	variantAxes?: VariantAxis[];
	/** The layouts the manifest names as near alternatives, with when to use each (Compose's layout menu). */
	related?: { name: string; when: string }[];
	/** A pane host's panes (`columns`, `rows`); absent on a single layout. */
	hosts?: unknown;
	/** Every token the component accepts on its `_class`: its looks and the shared modifiers. */
	effectiveVariants?: string[];
	/** Each variant's own documented slide (manifest `variantDocs[v].sample`): what its gallery tile inserts. */
	variantSamples?: Record<string, string>;
	/** The variants a look acts only beside (manifest `variantKinds` `requires`): Reshape brings them along. */
	variantRequires?: Record<string, string[]>;
	/** Variants whose authoring grammar differs from the base skeleton, each with its sample slide. */
	variantSkeletons?: { name: string; caption?: string; sample: string }[];
};

export type TileFit = 'keeps' | 'fresh' | 'current';
const FIT_TEXT: Record<TileFit, string> = { current: 'In this pane now', keeps: 'Keeps your text', fresh: 'Starts with an example' };

// Relative match strength for an intent-ranked tile: a filled bar plus the number.
// The scale is RELATIVE to the best hit in this result set (see intent-search.ts
// `confidenceFor`) — it answers "is the top one a clear winner or a toss-up?", which
// is the question a picker actually poses. It is not a probability and must never be
// presented as one.
//
// It sits on the tile's META ROW, beside the looks control — the third line of the
// card, after the preview and the name. It used to be an absolute overlay pinned over
// the preview's top-left corner, which was the right answer while the name row was the
// only alternative: there it cost ~50px of the line and truncated the name.
//
// That trade is gone. The row it was avoiding no longer holds the name (which now owns
// a full line of its own) and no longer reserves a gutter for an absolutely-positioned
// looks button (which is now in flow beside this). So the meter comes off the preview,
// where it was covering the very artwork the tile exists to show — at four tiles across
// it obscured roughly an eighth of the render, and on a text-dense component that is the
// headline. `aria-hidden` because the tile's own label already states the match.
function MatchMeter({ value }: { value: number }) {
	const pct = Math.round(value * 100);
	return (
		<span aria-hidden title={`${pct}% as strong a match as the top result`} className="flex min-w-0 items-center gap-1">
			<span className="block h-[3px] w-5 shrink-0 overflow-hidden rounded-full bg-border">
				<span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(8, pct)}%` }} />
			</span>
			<span className="font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">{pct}%</span>
		</span>
	);
}

// The word a result wears when it has no percentage: "Best match" on the leader (accent-filled,
// the one result that is), or the field a name/tag/description hit matched on. Lives where the
// meter does, on the meta row, so a tile never carries both. `aria-hidden`: the tile's label says it.
function MatchLabel({ text }: { text: string }) {
	const best = text === 'Best match';
	return (
		<span aria-hidden className={cn('min-w-0 truncate rounded-full px-1.5 py-px font-mono text-[10px] font-semibold', best ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-border text-muted-foreground')}>
			{text}
		</span>
	);
}

/** The looks control — a real sibling of the insert button (never nested), revealing
 *  this component's variant looks. Highlights when a variant-term search matched some. */
function LooksToggle({ name, looksCount, matchCount, isOpen, onToggle }: { name: string; looksCount: number; matchCount: number; isOpen: boolean; onToggle: () => void }) {
	return (
		<button
			type="button"
			onClick={onToggle}
			aria-expanded={isOpen}
			aria-label={`${name} looks — ${looksCount} variant${looksCount === 1 ? '' : 's'}${matchCount ? `, ${matchCount} matching` : ''}`}
			className={cn(
				'inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors',
				isOpen || matchCount ? 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-border bg-[color-mix(in_srgb,var(--bg-alt)_85%,transparent)] text-muted-foreground hover:text-foreground',
			)}
		>
			<Layers className="size-3" />
			{matchCount ? `${matchCount}✓` : looksCount}
			<ChevronDown className={cn('size-3 transition-transform', isOpen && 'rotate-180')} />
		</button>
	);
}

// A gallery tile, in either view.
//
// THE CARD IS THREE LINES (#1657): preview → name → meta (match strength + looks).
// It used to be two, with the name sharing its line with an absolutely-positioned looks
// button behind a 64px `pr-16` reservation. That reservation is what made the name the
// first thing to go when tiles got narrow — at the sizes this dialog was actually
// rendering, it left ~13px of text and every name read as three characters and an
// ellipsis ("citation" → "cit…"). Giving the name its own full line and putting the two
// controls on a line of their own removes the competition instead of re-balancing it.
//
// LIST view is the same three pieces on one row — preview, then name over purpose, then
// the meta — for when you are reading names and descriptions rather than scanning
// artwork. Both views render the SAME live engine preview through the same windowing.
export function Tile({ item, options, frontMatter, paletteOverride, extraTheme, modeOverride, onInsert, onDetail, view = 'grid', looksCount = 0, matchCount = 0, match = null, matchLabel = null, isOpen = false, onToggleLooks, fit, paneWhere }: { matchLabel?: string | null; fit?: TileFit; paneWhere?: string; item: PickerItem; options: SingleSlideOptions; frontMatter?: string; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; onInsert: (it: PickerItem) => void; onDetail: (it: PickerItem | null) => void; view?: PickerView; looksCount?: number; matchCount?: number; match?: number | null; isOpen?: boolean; onToggleLooks?: () => void }) {
	const ref = React.useRef<HTMLDivElement>(null);
	const sample = frontMatter ? frontMatter + item.skeleton : item.skeleton;
	const isBlank = item.name === 'Blank';
	const isList = view === 'list';
	const verb = fit ? 'Use' : 'Insert';
	const label = fit ? `Use ${item.label ?? item.name} in the ${(paneWhere || 'pane').toLowerCase()} — ${FIT_TEXT[fit].toLowerCase()}${item.purpose ? ` — ${item.purpose}` : ''}` : `Insert ${item.label ?? item.name}${matchLabel ? `, ${matchLabel.toLowerCase()}` : ''}${match != null ? `, ${Math.round(match * 100)}% as close a match as the top result` : ''}${item.purpose ? ` — ${item.purpose}` : item.description ? ` — ${item.description}` : ''}`;

	// The preview face — identical in both views; only its box differs. The box carries no
	// radius or border: the pool draws the slide frame, so the tile shows the deck's corner.
	const preview = isBlank ? (
		<span className="grid aspect-video w-full place-content-center bg-[repeating-linear-gradient(45deg,var(--bg-alt),var(--bg-alt)_8px,var(--bg)_8px,var(--bg)_16px)] text-muted-foreground">
			<Plus className={isList ? 'size-5' : 'size-7'} />
		</span>
	) : (
		// pointer-events-none: the render is a separate-document iframe that would
		// otherwise swallow the tile's click.
		<PooledThumbFace options={options} sample={sample} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} extraCss={item.css} specimen className="pointer-events-none aspect-video w-full" />
	);

	// Line 3 in grid, the trailing cluster in list. Rendered OUTSIDE the insert button in
	// both views — a button may not nest another button, and the looks toggle is real.
	const meta = (match != null || matchLabel || onToggleLooks) && (
		<div className={cn('flex min-w-0 items-center gap-2', isList ? 'shrink-0 pr-2.5' : 'justify-between px-2 pb-1.5')}>
			{match != null ? <MatchMeter value={match} /> : matchLabel ? <MatchLabel text={matchLabel} /> : <span />}
			{onToggleLooks && <LooksToggle name={item.name} looksCount={looksCount} matchCount={matchCount} isOpen={isOpen} onToggle={onToggleLooks} />}
		</div>
	);

	// Wrapper is a DIV (not a button) so the looks toggle can be a real sibling button.
	const shell = cn('group relative overflow-hidden rounded-xl border-2 bg-card transition-colors', isOpen ? 'border-[var(--accent)]' : 'border-border hover:border-[color-mix(in_srgb,var(--accent)_55%,var(--border))]');
	const insertProps = {
		type: 'button' as const,
		onClick: () => onInsert(item),
		onMouseEnter: () => onDetail(item),
		onFocus: () => onDetail(item),
		'aria-label': label,
		// The lesson anchor for "How do I add a slide?" — the Blank tile is the one it may press.
		'data-demo': isBlank ? 'picker-blank' : undefined,
	};

	if (isList) {
		return (
			<div ref={ref} className={cn(shell, 'flex items-center')}>
				<button {...insertProps} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]">
					<span className={cn('relative w-[184px] shrink-0', isBlank && 'overflow-hidden rounded-lg border border-border')}>
						{preview}
						{/* Insert affordance on hover/focus — decorative; the button owns the click.
						    `z-10` because the pooled preview layer paints ABOVE the grid (see
						    preview-pool.tsx) — without it this overlay is hidden behind the frame. */}
						<span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-1 bg-[color-mix(in_srgb,var(--accent)_88%,#000)] text-[12px] font-semibold text-[var(--on-accent)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
							{fit ? null : <Plus className="size-3.5" />} {verb}
						</span>
					</span>
					<span className="min-w-0 flex-1">
						<span className="block truncate font-mono text-[12.5px] font-semibold text-[var(--text-heading)]">{item.label ?? item.name}</span>
						<span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{fit ? `${FIT_TEXT[fit]} · ` : ''}{item.purpose || item.description}</span>
					</span>
				</button>
				{meta}
			</div>
		);
	}

	return (
		<div ref={ref} className={cn(shell, 'flex flex-col')}>
			<button {...insertProps} className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]">
				{/* The slide sits INSET in the card, with its own corner. Flush to the card's
				    edge it had to be clipped to the card's `rounded-xl`, which made every square
				    deck look rounded here (docs/src/lib/slide-frame.ts). */}
				<span className="relative block px-2 pt-2">
					{preview}
					{/* Insert affordance on hover/focus — decorative; the button owns the click.
					    `z-10`: the pooled preview layer paints above the grid (preview-pool.tsx). */}
					<span className="pointer-events-none absolute inset-x-4 bottom-2 z-10 flex items-center justify-center gap-1 rounded-lg bg-[color-mix(in_srgb,var(--accent)_92%,#000)] py-1.5 text-[12px] font-semibold text-[var(--on-accent)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
						{fit ? null : <Plus className="size-3.5" />} {verb}
					</span>
				</span>
				{/* Name owns a FULL line — always legible, never a hover afterthought, and no
				    longer sharing the row with a control. */}
				<span className="block truncate px-2 pt-1.5 font-mono text-[11.5px] font-semibold text-[var(--text-heading)]">{item.label ?? item.name}</span>
				{fit && <span className={cn('block truncate px-2 pt-0.5 text-[11px]', fit === 'fresh' ? 'text-muted-foreground' : 'text-[var(--accent)]')}>{FIT_TEXT[fit]}</span>}
			</button>
			{meta ? meta : <span className="pb-1.5" />}
		</div>
	);
}
