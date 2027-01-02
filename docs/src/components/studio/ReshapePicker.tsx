import { Shapes } from 'lucide-react';
import * as React from 'react';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { getClassTokens } from '../../lib/slide-directives';
import { PooledThumbFace, PreviewPool } from './preview-pool';
import { applyVariant, layoutLooks, type VariantAxis, variantActive, variantNoop } from './slide-variants';

// Reshape — recast the CURRENT slide to a different variant look (the edit-mode
// sibling of Insert). A variant is just a class token, so this previews the user's
// OWN slide content in each look and, on pick, swaps the token in place — axis-aware,
// so you never end up with two members of the same family. See
// engineering/decisions/2026-07-18-slide-variants-in-gallery.md.

export function ReshapePicker({ chunk, variants, axes, variantAxes, variantRequires, options, frontMatter, paletteOverride, extraTheme, modeOverride, extraCss, onReshape, compact, disabled, 'data-out': out, open: openProp, onOpenChange, anchor }: {
	/** The current slide's source chunk. */
	chunk: string;
	/** The current layout's variant tokens (its offered looks). */
	variants: string[];
	/** Exclusive-axis groups (from lintVocab) — decides replace-vs-stack. */
	axes: Record<string, readonly string[]>;
	/** The component's OWN axes (manifest `variantAxes`) — the more specific answer. */
	variantAxes: readonly VariantAxis[];
	/** The variants a look acts only beside (manifest `variantKinds` `requires`): `list roman` brings `principles`. */
	variantRequires: Readonly<Record<string, readonly string[]>>;
	options: SingleSlideOptions;
	frontMatter?: string;
	paletteOverride?: string;
	extraTheme?: { name: string; css: string };
	modeOverride?: 'light' | 'dark';
	extraCss?: string;
	/** Apply a look to the current slide (empty token = back to the default look). */
	onReshape: (token: string) => void;
	compact?: boolean;
	/** No looks to offer — render the trigger inert rather than dropping it (see the note on
	 *  the trigger). Keeps the toolbar's control set constant across slides and pre-paint. */
	disabled?: boolean;
	/** The edit bar's step at which the trigger leaves the row for its More menu (chrome-parts.tsx EDIT_FIT). */
	'data-out'?: string;
	/** Open from outside (the More menu's "Reshape slide"), hung from `anchor` instead of the trigger. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	anchor?: HTMLElement | null;
}) {
	const [ownOpen, setOwnOpen] = React.useState(false);
	const open = openProp ?? ownOpen;
	const setOpen = (v: boolean) => {
		setOwnOpen(v);
		onOpenChange?.(v);
	};
	const anchorRef = React.useRef<HTMLElement | null>(anchor ?? null);
	anchorRef.current = anchor ?? null;
	/** The More menu's button, kept past the close, which clears `anchor`: the trigger is hidden then and cannot take focus back. */
	const backTo = React.useRef<HTMLElement | null>(null);
	if (anchor) backTo.current = anchor;
	// Read once per slide text, not once per render: the shell re-renders on every edit, and a slide that holds a phone
	// photo is megabytes of text.
	const classTokens = React.useMemo(() => getClassTokens(chunk), [chunk]);
	const component = classTokens[0] ?? '';
	const looks = React.useMemo(() => layoutLooks(variants, axes, variantAxes), [variants, axes, variantAxes]);

	return (
		<Popover open={open} onOpenChange={setOpen}>
			{anchor && <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />}
			<Tip label="Reshape — recast this slide to another look">
				<PopoverTrigger asChild>
					{/* DISABLED, NOT ABSENT, when the slide's component offers no looks. The caller used
					    to gate this whole control on `reshapeVariants.length > 0`, which made the
					    editor toolbar's SHAPE a function of the active slide: buttons appeared and
					    vanished as you moved between slides, and the pre-paint shell could not draw
					    the row at all without knowing the boot slide's component. `disabled` is the
					    idiom the neighboring "Fix all issues" already uses for exactly this — a
					    control that is always there and sometimes inert. */}
					<button type="button" aria-label="Reshape slide" disabled={disabled} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 font-sans text-[12px] font-semibold normal-case tracking-normal text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:pointer-events-none disabled:opacity-40" data-out={out}>
						<Shapes className="size-3" />
						<span className={cn(!compact && 'hidden @[36rem]:inline')}>Reshape</span>
					</button>
				</PopoverTrigger>
			</Tip>
			<PopoverContent
				align="end"
				aria-label="Reshape slide: pick a look"
				className="w-[min(94vw,720px)] p-3"
				onCloseAutoFocus={(e) => {
					const at = backTo.current;
					backTo.current = null;
					// Only focus nobody holds: a press elsewhere meanwhile keeps its own (ui/popover.tsx).
					if (!at?.isConnected || document.activeElement !== document.body) return;
					e.preventDefault();
					at.focus({ preventScroll: true });
				}}
			>
				<div className="mb-2 flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
					<Shapes className="size-3 text-[var(--accent)]" />
					Reshape <span className="text-[var(--text-heading)]">{component || 'slide'}</span> › pick a look
					<span className="normal-case tracking-normal">— {looks.length - 1} variant{looks.length - 1 === 1 ? '' : 's'}</span>
				</div>
				{/* The tiles are their own component so they are built only while the popover is open: as children of
				    PopoverContent they were evaluated on every render of the toolbar, open or not, and each tile rewrites
				    the slide's class line, which on a photo slide copied megabytes per look per edit (PR #3153, Gecko profile). */}
				<ReshapeLooks
					chunk={chunk}
					classTokens={classTokens}
					looks={looks}
					variants={variants}
					axes={axes}
					variantAxes={variantAxes}
					variantRequires={variantRequires}
					options={options}
					frontMatter={frontMatter}
					paletteOverride={paletteOverride}
					extraTheme={extraTheme}
					modeOverride={modeOverride}
					extraCss={extraCss}
					onPick={(token) => {
						onReshape(token);
						setOpen(false);
					}}
				/>
			</PopoverContent>
		</Popover>
	);
}

type Look = ReturnType<typeof layoutLooks>[number];

function ReshapeLooks({ chunk, classTokens, looks, variants, axes, variantAxes, variantRequires, options, frontMatter, paletteOverride, extraTheme, modeOverride, extraCss, onPick }: { chunk: string; classTokens: string[]; looks: Look[]; variants: string[]; axes: Record<string, readonly string[]>; variantAxes: readonly VariantAxis[]; variantRequires: Readonly<Record<string, readonly string[]>>; options: SingleSlideOptions; frontMatter?: string; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; extraCss?: string; onPick: (token: string) => void }) {
	const tokens = React.useMemo(() => new Set(classTokens), [classTokens]);
	// Is any real look on? Decides whether DEFAULT may claim the badge (see the tile map).
	const anyLookOn = looks.some((l) => variantActive(tokens, l.token));
	// The variant tiles draw from a shared `PreviewPool` (#1538): a small fixed set of
	// engine frames, re-pointed over the tiles on screen rather than torn down, because
	// WebKit never gives a torn-down preview document back. The pool layer sits inside
	// the scroll content, so it scrolls with the tiles.
	return (
		<div className="max-h-[60vh] overflow-y-auto overscroll-contain [touch-action:pan-y]">
			<PreviewPool>
				<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
					{looks.map((look) => {
						// "Current" means CLICKING CHANGES NOTHING, not "this token is present": the two
						// came apart on the Default tile, which restores an axis default, so on a bare
						// `map` it claimed to be current and then rewrote `_class` to `map world`. Ask
						// the model rather than guessing from the token set.
						const next = applyVariant(chunk, look.token, axes, variants, variantAxes, variantRequires);
						// …but a no-op is not enough for DEFAULT on its own. On `map world` both Default
						// and the `world` tile are no-ops, and badging both put two "Current" tiles in one
						// pick-one family. The look that is actually on wins; Default claims the badge
						// only when no look is on AND clicking it really would do nothing.
						const on = look.token ? next === chunk : !anyLookOn && variantNoop(chunk, '', axes, variants, variantAxes, variantRequires);
						// An active TOGGLE is the one tile whose click is deliberately destructive: it
						// removes the look. Preview the slide as it stands (previewing it turned off
						// reads as the wrong slide) and say so — in the label AND on the badge, since
						// an accessible name alone leaves a sighted author no warning at all.
						const removes = !!look.token && !look.exclusive && variantActive(tokens, look.token);
						return (
							<ReshapeTile
								key={look.token || '__default'}
								sample={(frontMatter ?? '') + (removes || on ? chunk : next)}
								label={look.token ? look.label : 'Default'}
								actionLabel={removes ? `Remove ${look.label}` : `Reshape to ${look.token ? look.label : 'Default'}`}
								badge={removes ? 'Current ×' : on ? 'Current' : ''}
								active={on || removes}
								options={options}
								paletteOverride={paletteOverride}
								extraTheme={extraTheme}
								modeOverride={modeOverride}
								extraCss={extraCss}
								onClick={() => onPick(look.token)}
							/>
						);
					})}
				</div>
			</PreviewPool>
		</div>
	);
}

function ReshapeTile({ sample, label, actionLabel, badge, active, options, paletteOverride, extraTheme, modeOverride, extraCss, onClick }: { sample: string; label: string; actionLabel: string; badge: string; active: boolean; options: SingleSlideOptions; paletteOverride?: string; extraTheme?: { name: string; css: string }; modeOverride?: 'light' | 'dark'; extraCss?: string; onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={actionLabel}
			aria-pressed={active}
			className={cn('relative overflow-hidden rounded-lg border-2 bg-card text-left transition-colors focus-visible:outline-none', active ? 'border-[var(--accent)]' : 'border-border hover:border-[color-mix(in_srgb,var(--accent)_55%,var(--border))]')}
		>
			{/* An empty box — the pixels come from a pooled frame positioned over it. These are the
			    author's OWN slide in each look, so no `specimen`: the authoring alarms belong here. */}
			{/* Inset in the card, so the slide keeps its own corner (docs/src/lib/slide-frame.ts). */}
			<div className="px-1 pt-1">
				<PooledThumbFace options={options} sample={sample} paletteOverride={paletteOverride} extraTheme={extraTheme} modeOverride={modeOverride} extraCss={extraCss} className="pointer-events-none aspect-video w-full" />
			</div>
			<div className="truncate px-1.5 py-1 font-mono text-[9.5px] font-semibold text-[var(--text-heading)]">{label}</div>
			{/* `z-10`: the pooled preview layer paints above the grid (preview-pool.tsx), so the
			    badge needs to be lifted or the frame hides it. */}
			{!!badge && <span className="absolute right-1 top-1 z-10 rounded bg-[var(--accent)] px-1 py-0.5 font-mono text-[8px] font-bold uppercase text-[var(--on-accent)]">{badge}</span>}
		</button>
	);
}
