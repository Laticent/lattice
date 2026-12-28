// Shared Studio chrome primitives — the two presentational pieces the app's chrome and
// the PRE-PAINT INSTANT SHELL both render (#1438).
//
// They used to be private functions inside StudioShell. The shell (docs/src/pages/studio.astro)
// needed the same eight-cell bar and the same posture dial at HTML-parse time, and the first
// pass hand-drew skeleton approximations of both — a second set of sizes and glyphs that could
// drift from these without anything failing. Moving them here makes the shell render the REAL
// component at build time (Astro renders React to static HTML with no client directive, so this
// ships no JS), which is why the shell no longer carries any copied geometry or icon data.
//
// Keep these PURE and browser-API-free: they are rendered at build time, where there is no
// `window`. Props only, no hooks that read the DOM.

import { BookOpen, ChevronLeft, ChevronRight, FileBox, FileSliders, FileText, GalleryVerticalEnd, Gauge, Layers, PencilLine, Settings as SettingsCog, SlidersHorizontal, Sparkles, UsersRound } from 'lucide-react';
import type * as React from 'react';
import { Fragment } from 'react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tip } from '@/components/ui/tooltip';
import { joinBase } from '@/lib/base-url.mjs';
import { cn } from '@/lib/utils';
import { ChatIcon, LensIcon } from './icons';
import type { EditMode, Posture } from './studio-store';

// The site home, which the brand MARK links to at every width and stop. ONE constant for the
// same reason `BAR_RULE` is one: the app header and the pre-paint skeleton both draw that link
// and `studio-shell-parity.spec.ts` compares their boxes, so a second copy could drift.
//
// It goes through `joinBase` rather than being written `/`: the base is `/` in every
// environment today, but a hardcoded root would silently break the day it isn't, and the
// naive `${base}/` yields `//` — which a browser reads as protocol-relative.
export const HOME_HREF = joinBase(import.meta.env.BASE_URL || '/', '');

/**
 * The two chrome slots whose CONTENT the pre-paint shell cannot know — the deck pill's
 * slide-count meta ("7 slides") and the preview bar's slide counter ("Slide 1 / 7"). Both
 * reserve a FIXED, content-independent width, and the app and the shell take it from here.
 *
 * WHY A RESERVATION RATHER THAN A MEASUREMENT. Both slots used to be a skeleton bar whose px
 * width was fitted to the welcome deck's own string, measured once — `w-[53px]` for "7 slides",
 * `w-12` for "Slide 1 / 7", each with a comment quoting the app box it was fitted against. A
 * fitted width is right for exactly one deck. Measured in Chromium against the built site, the
 * real text is:
 *
 *     meta      1 slide 49px · 7 slides 56 · 12 slides 63 · 100 slides 70
 *     counter   Slide 1 / 7 47px · Slide 9 / 9 51 · Slide 10 / 12 60 · Slide 100 / 999 78
 *
 * — so the two fitted numbers were already 3px and 2px out on the very deck they were fitted
 * to, and any other deck moves them further. What reaches a reader is the posture DIAL and the
 * whole tail after the pill sliding 3px sideways the moment React takes over.
 *
 * A fixed slot takes the count out of the width equation, so parity holds for every deck BY
 * CONSTRUCTION instead of by re-measurement. It also stops the counter jittering as you page
 * from slide 9 to 10 WITHIN the app — a shift no shell/app comparison could ever have seen,
 * because both sides of that comparison were wrong in the same way.
 *
 * `min-w`, not `w`: a deck past the reserved range grows its slot honestly rather than clipping
 * its own count. The ranges cover 999 slides, which is where the growth resumes.
 *
 * The counter's 80px is measured, not fitted: in Outfit 12px semibold the widest count in range,
 * "Slide 999 / 999", draws 78.95px ("Slide 100 / 999" 78.75px). The slot was 78px until
 * 2026-10-15, so any deck past 99 slides widened it and shifted the row by up to a pixel.
 *
 * A reader with a minimum font size (24px, the `minfont` project) sees the count drawn at 24px while
 * `px` and `em` both stay at the 12px the CSS asked for, so the app's count outgrew the slot and
 * moved the arrows 18px, while the skeleton's bar did not. So the counter's cell also holds
 * `SLIDE_COUNTER_SIZER`: the widest count in range, drawn invisibly in the SAME cell, in the font the
 * reader actually gets. The cell is never narrower than that text on either surface, whatever the
 * font size. It sits beside the slot, not in it, and draws in `content`, so it is not page text.
 */
/** The deck meta's slot holds "N pages" up to 999 pages (9 characters of the mono face; owner, 2026-12-22, event
 *  a4895bb3: one unit, no hedge). Reserved in `ch` with the face and size IN the constant, so the skeleton, which draws
 *  no text, reserves the same width as the app. */
export const DECK_META_SLOT = 'min-w-[9ch] shrink-0 text-right font-mono text-[11px]';
export const SLIDE_COUNTER_SLOT = 'min-w-[56px] justify-self-stretch text-center [grid-area:1/1] @[30rem]:min-w-[80px]';
const SLIDE_COUNTER_SIZER = "invisible [grid-area:1/1] before:content-['999_/_999'] @[30rem]:before:content-['Slide_999_/_999']";

// The top bar's band rule. ONE constant because the app header and the pre-paint
// skeleton both draw it and `studio-shell-parity.spec.ts` compares their boxes — two
// copies would drift silently.
//
// It is `--muted-mark`, not the `bg-border` a shadcn `Separator` defaults to. This is a RULE
// — the first noun in --muted-mark's own definition — and it read `--text-muted` until #1715
// split that token; the 2.64:1 quoted below is the value that moved to --muted-mark. Measured
// on the rendered bar in cuoio light, `--border` against the header ground is **1.32:1**
// (1.42:1 dark) — a rule that faint cannot carry the banding it is there for, which is
// why a visual review recommended deleting all three separators outright and letting
// proximity do the work. The owner's call was the other way: keep the device, make it
// readable. `--muted-mark` is **2.64:1** — visible at a glance, and still well short of
// `--text-body` (5.95:1), which at 1px reads as a border around a region rather than a
// seam between bands. `h-6` over `h-5` for the same reason: a 24px rule in a 54px bar
// reads as deliberate where 20px read as incidental.
//
// This is the ONLY place the weight is set. Do not restyle the shared `Separator`
// primitive to match — other surfaces depend on its `bg-border` default.
export const BAR_RULE = 'h-6 bg-[var(--muted-mark)]';

// ONE HEIGHT for every control in the top bar, and one for a member inside a bordered
// group. Before this the row ran SIX heights — launcher 38, appearance box 38, dial 35,
// ⌘K pill 35 (30 when it collapsed to an icon), deck pill 34, buttons 32 — so the twelve
// controls sat on top insets scattered across 8-17px in a 54px band. Nothing was aligned
// to anything; the ⌘K pill was simply the most visible offender because it sat 3px taller
// than the buttons beside it and shrank 5px at 1100.
//
// 32px is not a new number: it is what shadcn's `sm` and `icon-sm` already compute to, so
// Present, Share and every ghost icon were ALREADY correct and it is the odd ones that
// move. The controls sized by padding (`py-1.5` + content) are the ones that drifted.
// 26px is 32 minus the 3px padding a bordered group puts on each side, so a segment inside
// the dial or the appearance box lands flush inside a 32px container.
export const BAR_CONTROL = 'h-8';
export const BAR_SEGMENT = 'h-[26px]';

// THE PREVIEW BAR'S NAVIGATOR — one pill holding the previous arrow, the slide counter and the
// next arrow, then the slide-map toggle at the same height (the owner's pick, 2026-10-20, option A
// of three scored for touch size, grouping, phone fit and stability). The app and the pre-paint
// skeleton both draw it from here, so `studio-shell-parity.spec.ts` compares one shape, not two
// hand-kept copies.
//
// HEIGHT is the row's own on each tier, so the band does not grow. On the two-pane tiers (>=700px)
// it is 32px, the "Collapse preview" button that already sets that row's height. On a phone it is
// the lens pill's 25.2px (`PILL_H`, the same expression lens-picker.tsx `DENSE_PILL` uses), so the
// phone header stays at its measured 38.2px (preview-rect.ts `headerWriteMobile`) and the slide
// keeps that height. A coarse pointer gets 44px of HIT area instead, from a transparent `::after`
// that reaches past the control (`TOUCH_HIT`): the target Apple asks for, at no cost in height.
//
// The word "Slide" drops when the PANE is narrow (`@[30rem]`, a container query: a phone, or a
// splitter dragged in), leaving "5 / 7". The full words stay in the accessibility tree (`SlideCount`),
// so a screen reader still says "Slide 5 / 7", and so do the tests that find the counter by its text.
const TOUCH_HIT = 'relative pointer-coarse:after:absolute pointer-coarse:after:-inset-y-[9.4px] pointer-coarse:after:inset-x-0 pointer-coarse:after:content-[""] min-[700px]:pointer-coarse:after:-inset-y-1.5';
const PILL_H = 'h-[calc(1lh_+_0.25rem_+_2px)] min-[700px]:h-8';
// The arrows sit INSIDE the pill's 1px border, so each is 2px shorter than the pill; their hit area reaches 1px
// further each way than the toggle's to land on the same 44px (23.2 + 2 x 10.4 on a phone, 30 + 2 x 7 above).
const NAV_ARROW = cn('grid w-8 pointer-coarse:w-11 shrink-0 place-items-center text-muted-foreground transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:pointer-events-none disabled:opacity-40', TOUCH_HIT, 'pointer-coarse:after:-inset-y-[10.5px] min-[700px]:pointer-coarse:after:-inset-y-[7px]');

export function SlideNavigator({ counter, onPrev, onNext, mapOn, onToggleMap }: {
	/** The count, or the skeleton's neutral bar. The slot reserves its width either way. */
	counter: React.ReactNode;
	onPrev?: () => void;
	onNext?: () => void;
	/** Omit to draw the navigator without the map toggle. */
	mapOn?: boolean;
	onToggleMap?: () => void;
}) {
	return (
		<>
			<div className={cn('inline-flex shrink-0 items-stretch rounded-full border border-border bg-card font-sans text-[12px] font-semibold normal-case tracking-normal', PILL_H)}>
				<button type="button" onClick={onPrev} className={cn(NAV_ARROW, 'rounded-l-full')} aria-label="Previous slide"><ChevronLeft className="size-3.5" aria-hidden /></button>
				<span className="grid place-items-center whitespace-nowrap border-x border-border px-2 text-[var(--text-heading)]"><span aria-hidden="true" className={SLIDE_COUNTER_SIZER} /><span data-shell-unknowable="slide-counter" className={SLIDE_COUNTER_SLOT}>{counter}</span></span>
				<button type="button" onClick={onNext} className={cn(NAV_ARROW, 'rounded-r-full')} aria-label="Next slide"><ChevronRight className="size-3.5" aria-hidden /></button>
			</div>
			{onToggleMap && (
				<Tip label="Slide map — every slide as a thumbnail, in place of the slide pills"><button
					type="button"
					aria-label="Slide map"
					aria-pressed={!!mapOn}
					onClick={onToggleMap}
					className={cn('grid aspect-square shrink-0 place-items-center rounded-lg border bg-card font-sans text-[12px] transition-colors', PILL_H, TOUCH_HIT, 'pointer-coarse:after:-inset-x-[9.4px] min-[700px]:pointer-coarse:after:-inset-x-1.5', mapOn ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-border text-muted-foreground hover:text-[var(--text-heading)]')}
				>
					<GalleryVerticalEnd className="size-4" aria-hidden />
				</button></Tip>
			)}
		</>
	);
}

/**
 * The counter's words. The full "Slide 5 / 7" is ONE text node, visually hidden, so a screen reader
 * says it and a test that finds the counter by its text finds exactly one match. What the eye sees
 * is "5 / 7", and a wide pane adds "Slide " in CSS (`content`), never as a second copy in the DOM.
 */
export function SlideCount({ n, total }: { n: number; total: number }) {
	// An empty deck has no slide to be on: "No slides", never "1 / 0" (2026-11-17-compose-empty-deck.md).
	if (total < 1) return <span>No slides</span>;
	return (
		<>
			<span className="sr-only">
				Slide {n} / {total}
			</span>
			{/* A space between the two, so text read off the page ("Slide 5 / 7 5 / 7") never runs the
			    numbers together; at the start of the line the browser drops it, so nothing shows. */}{' '}
			<span aria-hidden="true" className="@[30rem]:before:content-['Slide_']">
				{n} / {total}
			</span>
		</>
	);
}

// The posture dial — the one always-visible, reversible control that replaced the
// one-way graduation ratchet (2026-07-17-studio-persona-dial.md). Stops are named for
// what you DO, never who you are, so no stop reads as a rank; the lit segment is the
// surface you're on (the transient `quietened` overlay lights Write without moving the
// saved posture). Matches the segmented-control idiom (bordered group, card-lift active).
export const POSTURE_STOPS: { id: Posture; label: string; hint: string; icon: React.ReactNode }[] = [
	// 14px icons at a 1.75 stroke beside 12.5px words, so the word leads (owner, 2026-11-15, from a design
	// review): a 16px, 2px-stroke icon outweighed a 12px word, the rail's problem at a fifth of the strength.
	{ id: 'read', label: 'Read', hint: 'Read — just the slides', icon: <BookOpen className="size-3.5" strokeWidth={1.75} /> },
	{ id: 'write', label: 'Write', hint: 'Write — editor + preview', icon: <PencilLine className="size-3.5" strokeWidth={1.75} /> },
	{ id: 'craft', label: 'Craft', hint: 'Craft — every panel', icon: <Layers className="size-3.5" strokeWidth={1.75} /> },
];
export function PostureDial({ posture, quietened, revealCraft, onChange }: { posture: Posture; quietened: boolean; revealCraft: boolean; onChange: (p: Posture) => void }) {
	// Light the EFFECTIVE stop — a transient reveal shows Craft, a quiet shows Write —
	// so the dial always matches the surface you're looking at, then re-lights your
	// saved stop when the transient recedes.
	const shown: Posture = revealCraft ? 'craft' : quietened ? 'write' : posture;
	// When the lit stop is TRANSIENT (not your saved home), mark it with a dashed
	// outline instead of the solid selected shadow — so it reads as "showing now,"
	// and clicking it to make it your saved home is a deliberate act, never a silent
	// persist of a segment that merely looked already-selected (red-team finding).
	const transient = shown !== posture;
	return (
		<fieldset className={cn('m-0 inline-flex shrink-0 items-center rounded-lg border border-border bg-background p-[3px]', BAR_CONTROL)}>
			<legend className="sr-only">Workspace stop</legend>
			{POSTURE_STOPS.map((s) => {
				const lit = shown === s.id;
				return (
					<Tip key={s.id} label={lit && transient ? `${s.hint} · showing now — click to make it your saved home` : s.hint}>
						{/* COLOR, both arms, deliberately (2026-08-16 toolbar placement review):
						    · UNSELECTED was `text-muted-foreground` → `--text-muted`, which every theme
						      documents as "decorative / de-emphasized … WCAG-exempt" (palettes/cuoio/cuoio.css:108).
						      On 12px semibold that is a 1.4.3 AA FAILURE — measured 2.64:1 in cuoio light,
						      and below 4.5:1 in 21 of 36 palette×mode combos. These are load-bearing labels:
						      the two stops you are NOT on are exactly the ones you must read to decide where
						      to go, and #1401 spent 87px of header width precisely so they would be legible
						      on touch. `--text-body` is the AA-rated body channel (5.95:1 cuoio light).
						    · SELECTED was `bg-card text-[var(--accent)]` — a 1.09:1 fill carrying the state,
						      with the accent hue doing the real work. That fails twice: the fill is at the
						      edge of perceptibility, and in the 13 monochrome/a11y combos where `--accent`
						      resolves to `--text-heading` the lit label is the same ink as an unlit one.
						      The fill is now MIXED FROM `--text-heading` INTO `--bg`, which is the only way
						      to be sure it is visible: `--text-heading`/`--bg` is the theme's primary text
						      pair, so it is high-contrast in every palette BY CONSTRUCTION, and any mix of
						      the two therefore differs from the container. A first cut used `--accent-soft`
						      and that was WRONG in a way worth recording — it is distinct from `--accent` in
						      all 36 combos, which is the comparison that was checked, but a chip has to be
						      distinct from THE SURFACE IT SITS ON, and `--accent-soft` is byte-identical to
						      `--bg` in 8 dark palettes (ardesia, atelier, brina, burgundy, crepuscolo,
						      laguna, magnolia, mustard), so the chip had no fill at all there.
						      Measured across all 36: fill vs container ≥ 1.25 (was 1.00 in those 8),
						      label vs fill ≥ 7.67, ring vs fill ≥ 1.65.
						    · The state is deliberately OVER-DETERMINED now — fill, a heading-colored label
						      against body-colored neighbors, an accent hairline, and the shadow — so no
						      single channel collapsing can make the lit stop unreadable in some palette
						      nobody looked at. The hairline is solid where the transient arm's is dashed,
						      which is what keeps "your saved home" and "showing now" apart.
						    This also buys back an accent draw: the bar spends accent on ONE filled object
						    (Present), and here only on a hairline — a state marker, not a filled control.
						    · 2026-11-11, the owner's pick (B of four mocked live): the SAVED stop is now the INK
						      chip, `--text-heading` filled with `--bg` text, the inversion the phone bar's selected
						      cell already uses, so "selected" looks the same everywhere and reads at a glance.
						      Its contrast is the theme's own primary text pair, so it holds in every palette, the
						      monochrome ones included. Gold stays for the two hero verbs, Present and Compose
						      (EditModeToggle). The TRANSIENT stop keeps the quieter 12% mix with the dashed
						      outline, which is what tells "showing now" apart from "your saved home". */}
						<button type="button" aria-label={lit && transient ? `${s.hint}, showing temporarily` : s.hint} aria-pressed={lit} onClick={() => onChange(s.id)} className={cn('inline-flex items-center gap-[5px] rounded-md px-2.5 text-[12.5px] font-semibold transition-colors', BAR_SEGMENT, lit ? (transient ? 'bg-[color-mix(in_srgb,var(--text-heading)_12%,var(--bg))] text-[var(--text-heading)] outline-dashed outline-1 outline-offset-[-2px] outline-[color-mix(in_srgb,var(--accent)_55%,transparent)]' : 'bg-[var(--text-heading)] text-[var(--bg)] shadow-sm') : 'text-[var(--text-body)] hover:text-[var(--text-heading)]')}>
							{/* The words are not optional. They shipped as desktop-only for one release
							    (#1381) and the reclaim was real — 219px labeled vs 116px — but it landed on
							    the one control in this row that cannot survive it: a touch user between 700
							    and 1099px had NO route to these words, since the tooltip carrying them is
							    hover-only and the tablet ⋯ menu has no Read/Write/Craft rows. The 87px now
							    comes out of the row's own slack instead (#1401): the guided tours moved into
							    ⋯ below desktop, and the whole row runs at the phone's density there. */}
						{s.icon}<span>{s.label}</span>
						</button>
					</Tip>
				);
			})}
		</fieldset>
	);
}

// One icon on the desktop left activity bar. `caption` is a PERSISTENT label
// under the glyph (not a hover-only tooltip — those never fire on touch and
// leave a newcomer facing mystery glyphs; 2026-07-06-studio-activity-bar.md).
// `active` is passed only for the panel toggles (Coach/Slide/Deck) → aria-pressed;
// the globals (Library/Workspace) open dialogs, so they get no pressed state.
//
// `variant="bar"` is the mobile Eight-Cell Bar's horizontal cell (2026-07-26-studio-
// mobile-eight-cell-bar.md): flex-1 instead of a fixed w-11 rail width, a bottom active
// rule instead of the rail's left-edge marker, `demo` for a tour data-demo passthrough,
// and `badge`/`describedBy` so a status count can ride the cell without changing its
// accessible name. Both variants now floor at `min-h-11` (44px) — the rail's own
// `py-1.5` box computed to ~41px, itself under the touch floor.
export function BarIcon({ label, hint, caption, active, recent, onClick, children, variant = 'rail', demo, badge, describedBy, tone = 'ghost', brand = false }: { label: string; hint: string; caption: string; active?: boolean; /** The pane that last held the one side slot (2026-11-15-one-side-pane.md): a small mark on the rail's inner edge, where the active rule sits, so getting back is one visible click. */ recent?: boolean; onClick: () => void; children: React.ReactNode; variant?: 'rail' | 'bar'; demo?: string; badge?: number; describedBy?: string; tone?: 'ghost' | 'outline' | 'solid'; brand?: boolean }) {
	const bar = variant === 'bar';
	return (
		// `describedBy` rides the Tip, not the button: an `aria-describedby` on the button, even an
		// undefined one, overrides the Tip's and silenced every bar icon's hint for a screen reader.
		<Tip label={recent && !active ? `${hint} (last used)` : hint} alsoDescribedBy={describedBy}><button
			type="button"
			aria-label={label}
			aria-pressed={active}
			data-demo={demo}
			onClick={onClick}
			className={cn(
				// The RAIL's caption is 10px with no tracking, in body text (owner, 2026-11-15, from a design
				// review; 2026-11-15-one-side-pane.md §3e). It was 8.5px with tight
				// tracking in the muted color under an 18px, 2px-stroke icon: the smallest text in the Studio,
				// about 4 device pixels of x-height on a 1x laptop, with roughly ten times the word's ink in the
				// icon, so the words read as a footnote. A 2x screen and the phone hid it. Measured: "Library"
				// is 33px at 10px, inside the 44px cell, so the rail (52px) does not widen.
				// The rail also takes a 16px icon at a 1.75 stroke (the selector outranks each icon's own size
				// class). The phone BAR keeps its 9px caption and 17px icons, which the owner judged fine there,
				// and takes only the body-text color: the shell places everything under that bar from its frozen
				// height (`mobileBarH`), so its geometry stays exactly as measured.
				'group/bar relative flex min-h-11 flex-col items-center justify-center gap-[3px] font-semibold leading-none transition-colors',
				// The size comes AFTER `leading-none`, on purpose: `cn` (tailwind-merge) drops a line-height
				// that precedes a font size, so the caption keeps the app's inherited 1.6 line box, which the
				// phone bar's frozen height in the instant shell (`mobileBarH`) and its @minfont growth are
				// measured against. Putting the size first kept `leading-none` and moved the slide box 4px off
				// at a raised minimum font.
				bar ? 'min-w-0 flex-1 rounded-none px-1 py-1.5 text-[9px]' : 'w-11 rounded-xl py-2 text-[10px] [&_svg]:size-4 [&_svg]:[stroke-width:1.75]',
				// `brand` is Compose's cell (EditModeToggle's `segmentTone` says why): its word and icon stay gold
				// (`--lx-compose`) whether or not it is the pane on screen. Selected, it takes the header toggle's light chip,
				// not the bar's ink cell: gold on ink fails contrast (about 2.6:1 in cuoio light, 2:1 dark, 1:1 in a
				// monochrome palette), and a solid accent would read as Present (owner, 2026-11-11).
				tone === 'solid' ? 'bg-[var(--accent)] text-[var(--on-accent)]'
					: brand ? cn('text-[var(--lx-compose)]', active ? 'bg-[color-mix(in_srgb,var(--text-heading)_12%,var(--bg))]' : 'hover:bg-[var(--accent-soft)]')
					: tone === 'outline' ? 'border border-border text-[var(--text-heading)]'
					: active
						// The mobile BAR's selected state swaps --text-heading/--bg rather than tinting with
						// --accent-soft: in light mode that paints a dark chip (light mode's near-black text
						// color as the fill), in dark mode a light chip — the palette's OWN opposite-mode look,
						// with zero new tokens (every palette already carries both, high-contrast by
						// construction since they're the theme's primary text/background pair). Reported as
						// too subtle to read at a glance; the rail's accent-soft tint is unchanged (scoped fix).
						// The desktop RAIL now takes the same ink chip (owner, 2026-11-15, option B in the
						// selected-state comparison): the accent-soft tint it had cleared 3:1 against the rail in
						// 0 of 36 palette×mode combinations (1.01:1 in cuoio light), so the open pane barely
						// showed. Measured in the live Studio, the ink chip clears 9.88:1 against the rail and its
						// label 9.65:1 against the chip in all 36. A brand-accent label on this chip is the
						// follow-up (option D), which falls back to exactly this.
						? 'bg-[var(--text-heading)] text-[var(--bg)]'
						// Body text, not muted: the caption is the only thing that names the control (about 8.5:1
						// against the rail in cuoio light, where muted read 4.65:1 and lost more at this size).
						: 'text-[var(--text-body)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]',
			)}
		>
			{/* Active marker: the rail variant gets a left-edge rule (VSCode-style, on a
			    vertical bar's inner edge, in --accent). The bar variant gets a bottom rule
			    too, but in --bg, not --accent: in every monochrome/accessibility-safe
			    palette (onyx, the four a11y-* palettes, atelier, concrete, ardesia)
			    --accent resolves to the SAME value as --text-heading, which is this cell's
			    OWN fill — an --accent rule would be invisible on it, AND (found by the
			    adversarial trio, 2026-07-26-studio-mobile-eight-cell-bar.md) the SOLID tone
			    (`bg-[var(--accent)] text-[var(--on-accent)]`) then renders as a
			    byte-identical block to this cell, so nothing distinguished "selected" from
			    the filled CTA in 13 of 36 palette×mode combinations. --bg is guaranteed high
			    contrast against --text-heading in every palette (checked: 9.65–21:1), so
			    the rule is always visible on the fill it sits on — and only a `tone==='ghost'`
			    cell ever gets it, so neither verb ever does, regardless of what its own fill
			    happens to resolve to.
			    NOTE (2026-08-16): this rule keys on `tone`, never on WHICH verb is solid, so
			    it survived the Present/Share emphasis swap untouched — Present now carries
			    the fill and Share the outline. That is exactly why it keys on tone; if you
			    ever rewrite it to name a verb, you re-create the coupling this note exists
			    to prevent. */}
			{active && tone === 'ghost' && (
				<span aria-hidden="true" className={bar ? cn('absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full', brand ? 'bg-[var(--lx-compose)]' : 'bg-[var(--bg)]') : 'absolute -left-[7px] inset-y-2 w-[3px] rounded-full bg-[var(--accent)]'} />
			)}
			{recent && !active && !bar && <span aria-hidden="true" data-recent="" className="absolute -left-[6px] top-1/2 size-[5px] -translate-y-1/2 rounded-full bg-[var(--accent)]" />}
			{children}
			<span>{caption}</span>
			{typeof badge === 'number' && badge > 0 && (
				<span aria-hidden="true" className="absolute -top-1 -right-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full border-[1.5px] border-[var(--bg-alt)] bg-[var(--warn-mark)] px-[3px] font-mono text-[9px] font-bold leading-none text-[var(--on-warn-mark)]">{badge > 99 ? '99+' : badge}</span>
			)}
		</button></Tip>
	);
}

// ── The desktop Craft activity rail — the ONE launcher for every panel ──────────
//
// Assistants (Coach/Chat/Library/Views) top · Settings (Slide/Deck) mid · Globals
// (Workspace, account) foot. The labels and divider group the icons by job; every pane in
// both groups shares ONE side slot, so opening any of them replaces the one showing
// (engineering/decisions/2026-11-15-one-side-pane.md).
//
// It lives HERE, beside BarIcon and PostureDial, for the reason those two do: the
// pre-paint instant shell has to draw this rail at build time and the app draws it at
// runtime, so a second hand-drawn copy would be geometry and glyphs that can drift with
// nothing failing. The shell shipped that rail as an EMPTY 52px strip — every other band
// carried the app's own controls and this one carried nothing, so a Craft reload showed a
// blank column beside a fully-drawn top bar until hydration filled it in.
//
// Presentational ONLY: no state, no browser APIs, no hooks — it is rendered at build time
// where there is no `window`. Every input is a prop, and the skeleton passes the app's
// OWN boot state (all panels closed — `StudioShell` opens none at any stop), so the shell
// can never light a panel the app is about to close.
//
// The accessible names are the e2e/demo contract — 'Toggle Coach', 'Toggle Chat', 'Deck
// scope', 'Slide settings', 'Open Library', 'Workspace settings', 'Toggle Live' (studio-fixture.ts CHROME
// map + tour-kit SEL) — keep them stable.

/** Which pane holds the one side slot, read as its two groups (at most one is non-null). */
export type ActivityRailState = {
	/** The assistant slot: Coach · Chat · Live · Library · Reader views. */
	assistant: 'coach' | 'chat' | 'live' | 'library' | 'lenses' | null;
	/** The settings slot: the slide Inspector or the deck one. */
	settings: 'slide' | 'deck' | null;
	/** The pane that last held the slot, marked on the rail while another (or none) shows. */
	recent?: StudioPaneId | null;
};

export type AssistantPaneId = NonNullable<ActivityRailState['assistant']>;
export type SettingsPaneId = NonNullable<ActivityRailState['settings']>;
/** Every side pane. They share ONE slot: opening one replaces the other. */
export type StudioPaneId = AssistantPaneId | SettingsPaneId;
const ASSISTANT_PANES: readonly string[] = ['coach', 'chat', 'live', 'library', 'lenses'] satisfies readonly AssistantPaneId[];
export const isAssistantPane = (p: StudioPaneId | null): p is AssistantPaneId => p !== null && ASSISTANT_PANES.includes(p);
export const isSettingsPane = (p: StudioPaneId | null): p is SettingsPaneId => p === 'slide' || p === 'deck';
/** Each pane's name as a destination ("‹ Chat") — the rail's captions are abbreviations. */
export const PANE_NAME: Record<StudioPaneId, string> = { coach: 'Coach', chat: 'Chat', live: 'Live', library: 'Library', lenses: 'Reader views', slide: 'Slide settings', deck: 'Deck settings' };
/** The rail button that opens each pane, by its accessible name (the e2e CHROME contract) — where focus returns on Esc. */
export const PANE_RAIL_LABEL: Record<StudioPaneId, string> = { coach: 'Toggle Coach', chat: 'Toggle Chat', live: 'Toggle Live', library: 'Open Library', lenses: 'Toggle Reader views', slide: 'Slide settings', deck: 'Deck scope' };

/** The rail's boot state — every panel closed, which is what StudioShell mounts with. */
export const ACTIVITY_RAIL_CLOSED: ActivityRailState = { assistant: null, settings: null };

export function ActivityRail({
	state,
	onAssistant,
	onSettings,
	onWorkspace,
	className,
}: {
	state: ActivityRailState;
	/** Toggle the assistant slot to `id` (the caller closes it when it is already showing). */
	onAssistant: (id: NonNullable<ActivityRailState['assistant']>) => void;
	/** Toggle the settings slot to `id`. */
	onSettings: (id: NonNullable<ActivityRailState['settings']>) => void;
	onWorkspace: () => void;
	/** Extra classes for the nav box — the shell passes `min-h-0 flex-1` to fill its band. */
	className?: string;
}) {
	return (
		<nav aria-label="Studio panels" className={cn('flex w-[52px] shrink-0 flex-col items-center gap-0.5 border-r border-border bg-card py-2', className)}>
			{/* The tool-panel group — ONE mutually-exclusive left slot, ordered by likely
			    reach: Mastro (coach/chat), the Library (assets to insert), and the
			    reader-views Lenses. Clicking the active one closes it; clicking another
			    switches the slot. Library + Lenses are first-class panels here, not a
			    sheet-from-a-globals-icon and not a tab inside the AI coach. */}
			<span className="mt-0.5 font-mono text-[8px] font-bold uppercase tracking-widest text-muted-foreground/70">Tools</span>
			<BarIcon label="Toggle Coach" hint="Coach — deterministic deck assessment &amp; fixes" caption="Coach" active={state.assistant === 'coach'} recent={state.recent === 'coach'} onClick={() => onAssistant('coach')}><Gauge className="size-[18px]" /></BarIcon>
			<BarIcon label="Toggle Chat" hint="Chat — AI conversation about your deck" caption="Chat" active={state.assistant === 'chat'} recent={state.recent === 'chat'} onClick={() => onAssistant('chat')}><ChatIcon className="size-[18px]" /></BarIcon>
			<BarIcon label="Toggle Live" hint="Live — edit together: invite, people, session chat" caption="Live" active={state.assistant === 'live'} recent={state.recent === 'live'} onClick={() => onAssistant('live')}><UsersRound className="size-[18px]" /></BarIcon>
			<BarIcon label="Open Library" hint="Library — saved palettes, layouts &amp; finishes" caption="Library" active={state.assistant === 'library'} recent={state.recent === 'library'} onClick={() => onAssistant('library')}><FileBox className="size-[18px]" /></BarIcon>
			<BarIcon label="Toggle Reader views" hint="Reader views — a subset of the deck for one kind of reader" caption="Views" active={state.assistant === 'lenses'} recent={state.recent === 'lenses'} onClick={() => onAssistant('lenses')}><LensIcon className="size-[18px]" /></BarIcon>
			<Separator className="my-1 w-6" />
			<span className="font-mono text-[8px] font-bold uppercase tracking-widest text-muted-foreground/70">Set</span>
			<BarIcon label="Slide settings" hint="Slide settings — this slide only" caption="Slide" active={state.settings === 'slide'} recent={state.recent === 'slide'} onClick={() => onSettings('slide')}><FileSliders className="size-[18px]" /></BarIcon>
			<BarIcon label="Deck scope" hint="Deck settings — the whole deck" caption="Deck" active={state.settings === 'deck'} recent={state.recent === 'deck'} onClick={() => onSettings('deck')}><SlidersHorizontal className="size-[18px]" /></BarIcon>
			<span className="flex-1" />
			<Separator className="my-1 w-6" />
			<BarIcon label="Settings" hint="Settings" caption="Settings" onClick={onWorkspace}><SettingsCog className="size-[18px]" /></BarIcon>
			{/* The account chip. Fixed chrome, not deck content: the initials are a constant in
			    this file, so the shell draws exactly what the app draws. */}
			<span className="mt-1 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--bg-inverse)] text-[12px] font-bold text-white">SA</span>
		</nav>
	);
}

// Editor-shaped placeholder shown while the lazy CodeMirror chunk streams in. The SSG
// instant-shell dismisses on the PREVIEW's first render (decoupled from the editor), so
// on cold load the shell can lift while this pane is still resolving — a bare "Loading…"
// box would reveal a half-built app. A gutter + faint code lines read as "an editor,
// arriving" instead, so the handoff stays seamless. Fixed widths (no Math.random) keep it
// deterministic; the real text is sr-only for assistive tech.
const EDITOR_SKELETON_LINES = [82, 63, 71, 44, 78, 57, 88, 38, 67, 74, 51, 80, 60, 46];
const EDITOR_SKELETON_NUMBERS = EDITOR_SKELETON_LINES.map((_, i) => i + 1).join('\n');
// Compose-shaped placeholder, the rich-editor twin of EditorSkeleton below. Compose is a
// WYSIWYG surface with no line-number gutter, so reusing the code-editor skeleton would
// read as the wrong pane arriving. Prose blocks — a heading bar, then paragraph runs —
// say "the rich editor, arriving". Same deterministic widths, same sr-only real text.
const COMPOSE_SKELETON_BLOCKS = [
	{ w: 46, h: 15 },
	{ w: 92, h: 9 },
	{ w: 86, h: 9 },
	{ w: 71, h: 9 },
	{ w: 38, h: 13 },
	{ w: 89, h: 9 },
	{ w: 78, h: 9 },
	{ w: 58, h: 9 },
];
// ── The editor pane's two writing modes ─────────────────────────────────────────────────────────
// COMPOSE FIRST, everywhere a menu lists them (owner ruling, 2026-11-10-compose-first.md): the header
// toggle, the phone's action bar, the pre-paint shell and the command palette all read this one list,
// so the order cannot drift between them. `name` is the accessible name, which the e2e chrome contract
// addresses; `Markdown source` keeps its old name because it already contains the visible word "Source".
export const EDIT_MODES: ReadonlyArray<{ mode: EditMode; label: string; name: string; hint: string; Icon: React.ComponentType<{ className?: string }>; brand?: boolean }> = [
	{ mode: 'compose', label: 'Compose', name: 'Compose — rich editor', hint: 'Compose — rich text', Icon: Sparkles, brand: true },
	{ mode: 'source', label: 'Source', name: 'Markdown source', hint: 'Source — Markdown', Icon: FileText },
];
/** What a mode is called where a sentence names it ("Edit this slide in Source"). */
export const EDIT_MODE_LABEL: Record<EditMode, string> = { compose: 'Compose', source: 'Source' };
/**
 * COMPOSE IS THE SIGNATURE MODE, and it looks it, without looking like an action. A FILL says "selected": Compose and
 * Source take the same one when on, the posture dial's neutral chip, a fill mixed from `--text-heading` into `--bg`
 * that differs from its container in every palette by construction (the dial's note records why `--accent-soft`,
 * the old lit fill here, vanishes in 8 dark palettes). The ACCENT says "Compose": its icon and word stay in the
 * accent on or off. A solid accent fill stays reserved for Present, the action; Compose wore it for one round
 * (option D) and read as a button that does something, beside Present and Share on the phone (owner, 2026-11-11).
 * An unlit Source reads in `--text-body`, the AA channel, not the muted one, which fails AA at 12px.
 * In a monochrome palette `--accent` IS `--text-heading`, so there the two modes differ by position and icon only.
 * `interactive` is false for the pre-paint shell's copy, which never hovers.
 */
function segmentTone(brand: boolean | undefined, on: boolean, interactive = true): string {
	// One SELECTED fill for both modes, the posture dial's neutral chip; the accent marks Compose by its icon and word.
	const lit = 'bg-[color-mix(in_srgb,var(--text-heading)_12%,var(--bg))] shadow-sm';
	if (brand) return on ? `${lit} text-[var(--lx-compose)]` : cn('text-[var(--lx-compose)]', interactive && 'hover:bg-[var(--accent-soft)]');
	return on ? `${lit} text-[var(--text-heading)]` : cn('text-[var(--text-body)]', interactive && 'hover:text-[var(--text-heading)]');
}

/**
 * The words beside the two icons. In the app the header row is MEASURED (`use-row-fit.ts`): it drops the
 * issue pill's word first (`data-fit=1`) and these two only at `data-fit=2`, when nothing else is left to
 * give, so they go only when the pane is too narrow for them. The pre-paint shell cannot measure, so it
 * uses the width the tablet row (which carries Slide settings too) was measured to need, 360 px; a desktop pane
 * narrowed to 320-360 px shows the words a moment after paint (2026-11-10-compose-first.md §4).
 */
/**
 * THE EDIT BAR'S STEPS (`useRowFit`, `EDIT_FIT_LEVELS` of them): the row takes the lowest step whose controls fit its box, and
 * each step moves one more set out of the row, least important first, into its More menu, so nothing ever bleeds past the
 * pane down to its minimum width (owner, 2026-11-15). Undo and Redo never move.
 *   1 · the issue pill shortens to its count
 *   2 · Version history and Slide settings → More
 *   3 · Reshape and Fix all → More
 *   4 · the Compose / Source words drop to their icons (their names stay on the buttons and in a tooltip)
 *   5 · Find and replace and the issue pill → More
 * The app's row and the pre-paint shell's carry the same attributes and are measured the same way (studio.astro steps the
 * shell's), so the two agree at every width.
 */
export const EDIT_FIT_LEVELS = 6;
/** The step each control leaves the row at, as its `data-out` (styles/tailwind.css holds the rules: a control is out from
 *  its step on). The issue pill's short label is `data-in="1"`, the More button `data-more`. */
export const EDIT_FIT = {
	/** Version history, Slide settings. */
	a: '2',
	/** Reshape, Fix all. */
	b: '3',
	/** The Compose / Source words. */
	words: '4',
	/** Find and replace, the issue pill. */
	c: '5',
	/** The issue pill's long label. */
	issueLong: '1',
} as const;


/**
 * The pane's title AND its mode switch: `Compose · Source`, where the word `EDIT` used to sit.
 * `mode: null` is the pre-paint shell, which cannot know the stored mode at build time: it draws both
 * segments unlit and `studio.astro` lights Compose, or Source under `data-ssr-src`, keyed by `data-edit-seg`.
 * The app's header row is a `group/editbar` measured by `useRowFit`; the shell's is the same group, stepped by studio.astro.
 */
export function EditModeToggle({ mode, onPick }: { mode: EditMode | null; onPick?: (mode: EditMode) => void }) {
	return (
		// A real `<fieldset>`, as PostureDial is: the group role is the element's own. `m-0 min-w-0` take off a
		// fieldset's margin and intrinsic min-width (a bare reset, HARD RULE #20); the border and padding are ours.
		<fieldset aria-label={mode === null ? undefined : 'Writing mode'} className="m-0 inline-flex min-w-0 shrink-0 items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 font-sans text-[12px] font-semibold normal-case tracking-normal">
			{EDIT_MODES.map((m) => {
				const on = mode === m.mode;
				const button = (
						<button
							key={m.mode}
							type="button"
							data-edit-seg={m.mode}
							aria-label={m.name}
							aria-pressed={mode === null ? undefined : on}
							onClick={onPick ? () => onPick(m.mode) : undefined}
							className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-1', segmentTone(m.brand, on, mode !== null), mode !== null && 'transition-colors')}
						>
							<m.Icon className="size-3" />
							<span data-out={EDIT_FIT.words}>{m.label}</span>
						</button>
				);
				// The shell's copy is inert (`pointer-events:none`), so a tooltip there is bytes for nothing.
				return mode === null ? <Fragment key={m.mode}>{button}</Fragment> : <Tip key={m.mode} label={m.hint}>{button}</Tip>;
			})}
		</fieldset>
	);
}

/** `className` lets the pre-paint shell tag it (`ssr-body-compose`) without a wrapper, and `quiet` drops the status line
 *  the shell's `aria-hidden` copy would never announce: the page has a byte ceiling (docs/route-budget.json, htmlRaw). */
/** `blank`: the deck is empty, so Compose will show one empty line and the start grid under it. Rows would promise text
 *  that is not there and sit where the line will be, so the skeleton draws none (the owner's iPhone recording, 2026-12-07). */
export function ComposeSkeleton({ className, quiet, blank }: { className?: string; quiet?: boolean; blank?: boolean } = {}) {
	return (
		<div className={cn('flex flex-1 flex-col gap-[11px] overflow-hidden p-5', className)}>
			{/* `aria-hidden` sits on the DECORATIVE blocks only, not on the wrapper. An
			    aria-hidden ancestor removes its whole subtree from the accessibility tree,
			    so an `sr-only` span inside one announces nothing — EditorSkeleton below
			    mirrors this same shape now (it shipped with the inert version, fixed
			    alongside this PR). */}
			{/* The rows' shared look sits on the parent (`*:`), once, not on every row: this skeleton is drawn into the
			    Studio's static HTML too, which has a byte ceiling (docs/route-budget.json, htmlRaw). */}
			{/* `quiet` (the shell's aria-hidden copy) drops the wrapper too: nothing in that copy is ever announced. */}
			<div className="contents *:h-[9px] *:rounded-sm *:bg-muted-foreground/10" aria-hidden={quiet ? undefined : 'true'}>
				{!blank && COMPOSE_SKELETON_BLOCKS.map((b) => (
					<div key={`${b.w}-${b.h}`} style={b.h === 9 ? { width: `${b.w}%` } : { width: `${b.w}%`, height: `${b.h}px` }} />
				))}
			</div>
			{quiet ? null : (<span className="sr-only" role="status">
				Loading Compose…
			</span>)}
		</div>
	);
}

/** In place of the slide while the open deck has no text: it is on its way from this browser's storage, or it could not be
 *  read. Neither says "empty": the deck is not, and nothing may be typed over it (#4725). */
export function DeckWait({ failed }: { failed: boolean }) {
	return (
		<div role="status" data-deck-wait={failed ? 'failed' : 'loading'} className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-border bg-[var(--bg)] p-4 text-center text-[13px] text-[var(--text-body)]">
			<span className="font-serif text-[17px] font-semibold text-[var(--text-heading)]">{failed ? "This deck didn't open" : 'Opening your deck…'}</span>
			{failed && (
				<>
					<span>Its text could not be read from this browser. Nothing in it was changed.</span>
					{/* The preview box around this takes no clicks (it is a swipe surface); the button takes them back. */}
					<Button size="sm" variant="outline" className="pointer-events-auto mt-2" onClick={() => window.location.reload()}>
						Reload to try again
					</Button>
				</>
			)}
		</div>
	);
}

export function EditorSkeleton({ className, quiet }: { className?: string; quiet?: boolean } = {}) {
	return (
		<div className={cn('flex flex-1 gap-3 overflow-hidden p-3 font-mono text-[13px] leading-[1.5]', className)}>
			{/* `aria-hidden` sits on the DECORATIVE blocks only, not on the wrapper — see
			    ComposeSkeleton above. An aria-hidden ancestor removes its whole subtree from
			    the accessibility tree, so an `sr-only` span inside one announces nothing. */}
			<div className="contents" aria-hidden={quiet ? undefined : 'true'}>
				{/* The line numbers are ONE text node, a line each, rather than an element per number: the shell draws this
				    into the Studio's static HTML, which has a byte ceiling (docs/route-budget.json, htmlRaw). The 16 px leading
				    is the bars' own pitch (9 px bar, 7 px gap), so each number sits beside its bar; the old column ran at 26.5 px
				    and drifted away from them. */}
				<div className="select-none whitespace-pre-line pr-3 text-right leading-4 text-muted-foreground/25">
					{EDITOR_SKELETON_NUMBERS}
				</div>
				<div className="flex flex-1 flex-col gap-[7px] pt-[3px] *:h-[9px] *:rounded-sm *:bg-muted-foreground/10">
					{EDITOR_SKELETON_LINES.map((w) => (
						<div key={w} style={{ width: `${w}%` }} />
					))}
				</div>
			</div>
			{quiet ? null : <span className="sr-only" role="status">Loading the editor…</span>}
		</div>
	);
}
