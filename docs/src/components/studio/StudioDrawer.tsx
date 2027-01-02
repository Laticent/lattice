// The mobile "···" overflow — "Two Doors" (2026-07-27, the third design competition
// on this surface; see 2026-07-26-studio-mobile-eight-cell-bar.md for the full history).
//
// THE ONE IDEA. The top level is a complete, flat index of tappable rows, grouped as the ☰ menu
// is at every width (studio-menu.ts, 2026-12-12), and one of them, Show me, is a DOOR that pushes a
// second level inside this same Sheet: the tours, and under them a door to the lessons.
// Everything you *do* is a leaf you tap once; everything you *browse* — 18 themes,
// the tours — lives behind a door, where it finally has room to be legible instead of
// crushed into a sideways rail. Nothing leaves the drawer: the product owner's
// constraint is that the whole inventory stays reachable here, and a door is still
// "here".
//
// FOUR RULES, all checkable against this file:
//   1. ONE scroll direction, always down. The predecessor had one vertical scroller
//      with FOUR horizontal scrollers nested inside it — a drag-direction lottery on
//      touch. There is not a single `overflow-x` in this file.
//   2. A chevron means TRAVEL. A row with one goes somewhere (a sheet, or a door);
//      a row without one acts in place. "Fix all issues" is the only such leaf.
//   3. ONE height, at every level, shared with every other panel — `MOBILE_HEIGHT`
//      (the viewport less the app header, less the keyboard). Content-height came first
//      and was wrong for the same reason the panels around it were: the index and the
//      Themes door came up different sizes, and nothing told a user which of those was a
//      rule. The predecessor's flat 85dvh box had ~40% dead air, which is WHY its controls
//      stretched to `flex-1`, why every group grew a shouty header to justify its band,
//      and why a jump strip appeared to navigate the emptiness — but the fix for dead air
//      is fewer, larger rows, not a height that changes under you when you open a door.
//   4. No mono, no uppercase, nothing under 11.5px. That eyebrow voice belongs to the
//      ARTIFACT — it earns its formality on a projected slide. At 10px on a phone it
//      is the least legible combination available, and it was being used to shout
//      section names at a user about to read those same words, larger, 20px below.
//
// None of the six protected controls (Present, Share, Coach, Chat, Slide & deck, the pane
// toggle) are here — they stay one tap on the Eight-Cell Bar. Settings (the app's settings
// window) is the last row, as it is in the ☰ menu at every width.
import { Check, ChevronRight, FileBox, GraduationCap, History as HistoryIcon, ListChecks, Menu as MenuIcon, MonitorPlay, Moon, Search, Settings as SettingsCog, Sun, TextSearch, UsersRound } from 'lucide-react';
import * as React from 'react';
import { MOBILE_HEIGHT, MOBILE_OFFSET, PanelBack, TOAST_ROOM_MOBILE, useKeyboardInset } from '@/components/ui/panel';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useTouchHold } from '@/components/ui/touch-overlay';
import { LESSON_TRACKS, LESSONS } from '@/lib/lesson-catalog';
import { useOverlayBack } from '@/lib/overlay-back';
import { cn } from '@/lib/utils';
import { DRAWER_LABEL } from './drawer-label';
import { FeedbackIcon, LensIcon } from './icons';
import { doneLessons, lessonTally } from './lessons/progress';
import { ScrollFade } from './scroll-fade';
import { STUDIO_MENU_LABEL, type StudioMenuRowId, studioMenu } from './studio-menu';
import type { TourMeta } from './tours';
import { useWarmTours } from './tours/use-warm-tours';

type Level = 'index' | 'show-me' | 'lessons';
/** What each level is called: its heading, and the place the Back control above it names. */
const LEVEL_LABEL: Record<Level, string> = { index: DRAWER_LABEL, 'show-me': STUDIO_MENU_LABEL['show-me'], lessons: 'Lessons' };

// One radius, one press treatment. `active:` not `hover:` — a phone has no hover, so
// the predecessor gave zero press feedback AND left sticky hover states after a tap.
// The tap-highlight on the sheet root covers iOS Safari, where `:active` does not fire
// without a touch listener on the element or an ancestor.
//
// An INK WASH (translucent --text-heading), not --accent-soft. Rows sit on a `Block`
// (--bg-alt), and --accent-soft is a near-twin of --bg-alt in every light palette —
// measured 1.00–1.17:1 luminance across all twelve, and byte-identical on `concrete`
// (both #D5D5D2), so the press state was invisible exactly where it was advertised.
// Mixing --text-heading into transparency composites over WHATEVER is beneath (the
// --bg-alt of a Block, the --bg of the header), and the token contract guarantees
// --text-heading contrasts with both, in both modes. Found by the Munger inversion.
const PRESS = 'transition-colors hover:bg-[color-mix(in_srgb,var(--text-heading)_8%,transparent)] active:bg-[color-mix(in_srgb,var(--text-heading)_14%,transparent)]';

/** A card block. Grouping is the block plus the 12px gap — there is no header.
 *  `--border` is belt-and-braces: `--bg-alt` against `--bg` is only #F2F5FA vs #FFFFFF
 *  on indaco-light, too faint to carry the grouping alone, while `--border` is a
 *  visible rule in every palette by the token contract. */
function Block({ children }: { children: React.ReactNode }) {
	return <div className="overflow-hidden rounded-xl border border-border bg-[var(--bg-alt)]">{children}</div>;
}

/** A leaf. `travels` draws the chevron — rule 2. Every trailing decoration is
 *  `aria-hidden` so the accessible NAME stays exactly the contract string (specs and
 *  the tablet dropdown both target it verbatim) — but the count and the zero-state are
 *  the row's whole point, so they come back as the DESCRIPTION. Marking them
 *  `aria-hidden` and stopping there, as the first cut did, told a screen-reader user
 *  "Fix all issues, button" and nothing else: the one channel a sighted user reads at a
 *  glance, removed from the only users with no other channel. Found by the Munger
 *  inversion. Description, not name, so the contract string survives. */
function Row({ icon, label, count, done, disabled, travels = true, onClick }: {
	icon: React.ReactNode;
	label: string;
	count?: number;
	done?: boolean;
	disabled?: boolean;
	travels?: boolean;
	onClick: () => void;
}) {
	const descId = React.useId();
	const hasCount = typeof count === 'number' && count > 0;
	const desc = hasCount ? `${count} to fix` : done ? 'Nothing to fix' : null;
	return (
		<button
			type="button"
			aria-label={label}
			aria-describedby={desc ? descId : undefined}
			disabled={disabled}
			onClick={onClick}
			className={cn('flex min-h-[52px] w-full items-center gap-3 border-t border-border px-3.5 text-left first:border-t-0 disabled:opacity-100', !disabled && PRESS)}
		>
			{desc && <span id={descId} className="sr-only">{desc}</span>}
			<span aria-hidden="true" className="shrink-0 text-[var(--text-muted)]">{icon}</span>
			<span className={cn('min-w-0 flex-1 truncate text-[15px] font-medium', disabled ? 'text-[var(--text-muted)]' : 'text-[var(--text-heading)]')}>{label}</span>
			{/* --warn is a real per-palette/mode token; `--chart-2` (the predecessor's) is
			    defined NOWHERE in this codebase and always fell back to a hardcoded orange
			    that failed AA in every dark palette. Do not reopen. */}
			{hasCount && <span aria-hidden="true" className="shrink-0 font-mono text-[12px] font-bold text-[var(--warn)]">{count}</span>}
			{/* A disabled row that still REPORTS is a settings-row idiom; a 40%-opacity
			    ghost is a dead pixel. The row must stay rendered — the inventory is fixed. */}
			{done && (
				<span aria-hidden="true" className="flex shrink-0 items-center gap-1 text-[13px] text-[var(--text-muted)]">
					<Check className="size-3.5 text-[var(--pass)]" />None
				</span>
			)}
			{travels && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--text-muted)]" />}
		</button>
	);
}

/** A door. 60px against the leaf's 52px — the only size signal that these two are a
 *  different kind of thing — plus an accent icon and a live value of what's behind it.
 *  `valueText` is that value spoken: the rendered `value` is a swatch plus text and has
 *  to stay `aria-hidden`, but "the current theme, named on the row" is the whole reason
 *  the door row exists, and the first cut gave AT users "Themes, button" and nothing
 *  else. Description, not name, so the label stays the exact contract string. */
const Door = React.forwardRef<HTMLButtonElement, { icon: React.ReactNode; label: string; value: React.ReactNode; valueText: string; onClick: () => void }>(
	({ icon, label, value, valueText, onClick }, ref) => {
		const descId = React.useId();
		return (
			<button ref={ref} type="button" aria-label={label} aria-describedby={descId} onClick={onClick} className={cn('flex min-h-[60px] w-full items-center gap-3 border-t border-border px-3.5 text-left first:border-t-0', PRESS)}>
				<span id={descId} className="sr-only">{valueText}</span>
				<span aria-hidden="true" className="shrink-0 text-[var(--accent)]">{icon}</span>
				<span className="flex-1 text-[15px] font-medium text-[var(--text-heading)]">{label}</span>
				<span aria-hidden="true" className="flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--text-muted)]">{value}</span>
				<ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--text-muted)]" />
			</button>
		);
	},
);
Door.displayName = 'Door';


/**
 * What this panel is CALLED — its own title, and the destination its eleven
 * destinations' back chevrons name. Exported so `StudioShell` publishes the identical
 * string rather than a second literal that can drift from this one.
 *
 * "Menu", after scoring eight candidate pairs against: does the word name a PLACE, is
 * it TRUTHFUL, is it instantly understood, is it distinct in-app, and what does it cost.
 * The two it replaces both lost on the first two criteria:
 *
 *   "Studio" — the original — names the WHOLE APP, so the panel and the thing behind it
 *   were both called the Studio. That is the collision that surfaced the moment this
 *   grew a back chevron: a panel titled "Studio" above a control reading "‹ Studio".
 *
 *   "More" — the first fix — names a RELATIONSHIP to the Eight-Cell Bar ("the rest of
 *   them"), not a destination. It was the one chevron in the app that answered "where
 *   does this go?" with "elsewhere".
 *
 * The objection to "Menu" is that it names a widget class rather than a place — true on
 * a desktop, false on a phone, where a menu IS a screen you travel to and back from, and
 * where it is the word users already have for exactly this object. The app's three real
 * dropdowns (workspace launcher, deck switcher, the tablet twin of this panel) are never
 * LABELED "menu" to a user, so nothing collides on screen.
 *
 * See `engineering/decisions/2026-07-28-back-not-close.md` for the scored table.
 */
export { DRAWER_LABEL };

export function StudioDrawer({
	open,
	onOpenChange,
	hostLabel,
	onNavigate,
	effPane,
	issues,
	fixableIssues,
	onFixAll,
	onVersionHistory,
	onFind,
	onLenses,
	onLive,
	demoActive,
	tours,
	onStartDemo,
	onStartLesson,
	warmLessons,
	onLibrary,
	onSearch,
	onFeedback,
	mode,
	onSetMode,
	onSettings,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** What lies BEHIND this panel, named — the index's back chevron points there.
	 *  "Deck" normally, "Foundry" in that view (the header and this drawer render in
	 *  both). Passed rather than read from `PanelBackCtx` because this is a raw `Sheet`,
	 *  and because the context resolves to THIS panel's name while it is the thing a
	 *  child would return to. */
	hostLabel: string;
	/** A row that opens a further surface calls this INSTEAD of closing the drawer
	 *  itself — the host closes the drawer, opens the target, and reopens the drawer
	 *  once that target closes, so dismissing a child sheet returns here rather than
	 *  dropping all the way back to the toolbar.
	 *  `returns: false` for a row that opens NO sheet (Fix all issues runs an editor
	 *  method; a tour just starts) — otherwise the reopen flag arms and never clears,
	 *  and the next unrelated sheet close springs this drawer open. */
	onNavigate: (openTarget: () => void, opts?: { returns?: boolean }) => void;
	effPane: 'edit' | 'preview';
	issues: number;
	/** How many of those issues carry a MACHINE fix — what "Fix all issues" can actually
	 *  repair, and so what this row BOTH counts and gates on.
	 *
	 *  It counts `fixableIssues` rather than `issues` because the row does not dim when
	 *  disabled (`disabled:opacity-100`, by design), so a row reading "Fix all issues 1" that
	 *  does nothing when tapped is the exact dead control this pair was introduced to remove,
	 *  relocated from the toolbar into the drawer. The unresolved-issue total is still
	 *  surfaced, on the Edit bar's badge, which reads `issues`. */
	fixableIssues: number;
	onFixAll: () => void;
	onVersionHistory: () => void;
	/** Open the find bar over the editor (FindBar.tsx). */
	onFind?: () => void;
	onLenses: () => void;
	/** Open the Live panel: the phone's pane bar has no cell left for it. */
	onLive: () => void;
	demoActive: boolean;
	tours: TourMeta[];
	onStartDemo: (id: string) => void;
	onStartLesson: (id: string) => void;
	/** Fetch the lessons' code while their list is open, so the press that starts one can also start its voice. */
	warmLessons: () => void;
	onLibrary: () => void;
	onSearch: () => void;
	onFeedback: () => void;
	mode: 'light' | 'dark';
	/** Light or dark; the host toggles only when the pick differs. */
	onSetMode: (mode: 'light' | 'dark') => void;
	/** Open the Settings window. The phone header has no gear: Settings lives here, last, as at every width. */
	onSettings: () => void;
}) {
	// The drawer is a phone-only surface, so it always wants the keyboard inset — no
	// breakpoint guard needed. It shares the shell's listener and its `auto` height
	// rather than keeping the bespoke `max-h-[85dvh]` it shipped with: content-height
	// made the Themes door and the index different sizes, which is the same "which of
	// these is a rule and which is an accident" problem the tiers exist to end (#1211).
	useKeyboardInset(open);
	useTouchHold(open);
	const [level, setLevel] = React.useState<Level>('index');
	useWarmTours(level === 'show-me', tours);
	React.useEffect(() => { if (level === 'lessons') warmLessons(); }, [level, warmLessons]);
	const backRef = React.useRef<HTMLButtonElement>(null);
	const doorRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

	/** Opens a further surface — the drawer reopens when that surface closes. */
	const go = (fn: () => void) => () => onNavigate(fn);
	/** Fires an action that opens NO surface — must NOT arm the reopen flag. */
	const act = (fn: () => void) => () => onNavigate(fn, { returns: false });

	// Always reopen at the index. Nobody should return to a screen they forgot they
	// were in — and `withDrawerReturn` can reopen this drawer at any time.
	React.useEffect(() => { if (open) setLevel('index'); }, [open]);
	// Defensive: the Show me door's row is hidden while a demo runs, so don't strand
	// the user on a level whose entry point just vanished.
	React.useEffect(() => { if (demoActive) setLevel('index'); }, [demoActive]);

	// What the live region below says after a level change. Separate from `title` so
	// OPENING the drawer stays silent here (the dialog's own open announcement already
	// names it) and only a push/pop speaks.
	const [announce, setAnnounce] = React.useState('');
	React.useEffect(() => { if (!open) setAnnounce(''); }, [open]);

	// A door swaps the scroller's CONTENT without remounting it, so scrollTop survives
	// the push — the Themes door used to open already scrolled past its "Curated" header
	// with the first row of tiles sliced off under the nav bar, and Back landed you at the
	// bottom of the index with "Fix all issues" clipped to a sliver. Only reachable where
	// the index itself scrolls (measured: 46px of overflow at 375×667, 130px at 320×568 —
	// iPhone SE and the 360×640 Android class, which is why a sweep over three WIDTHS at
	// one height missed it). Push navigation starts at the top of the new screen.
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const toTop = () => { if (scrollRef.current) scrollRef.current.scrollTop = 0; };

	const above: Level = level === 'lessons' ? 'show-me' : 'index';
	const enter = (l: Level) => {
		setLevel(l);
		setAnnounce(LEVEL_LABEL[l]);
		toTop();
		requestAnimationFrame(() => backRef.current?.focus());
	};
	const back = () => {
		const from = level;
		setLevel(above);
		setAnnounce(LEVEL_LABEL[above]);
		toTop();
		requestAnimationFrame(() => doorRefs.current[from]?.focus());
	};

	// One row of the index, by its id in studio-menu.ts. Rows that act in place (Fix all, Find) carry no
	// chevron; rows that open a panel go through `go`, so closing that panel returns here.
	const indexRow = (id: StudioMenuRowId) => {
		const label = STUDIO_MENU_LABEL[id];
		switch (id) {
			case 'search': return <Row key={id} icon={<Search className="size-[18px]" />} label={label} onClick={go(onSearch)} />;
			case 'fix-all': return <Row key={id} icon={<ListChecks className="size-[18px]" />} label={label} count={fixableIssues} done={!issues && !fixableIssues} disabled={!fixableIssues} travels={false} onClick={act(onFixAll)} />;
			case 'find': return onFind ? <Row key={id} icon={<TextSearch className="size-[18px]" />} label={label} travels={false} onClick={act(onFind)} /> : null;
			case 'library': return <Row key={id} icon={<FileBox className="size-[18px]" />} label={label} onClick={go(onLibrary)} />;
			case 'lenses': return <Row key={id} icon={<LensIcon className="size-[18px]" />} label={label} onClick={go(onLenses)} />;
			case 'history': return <Row key={id} icon={<HistoryIcon className="size-[18px]" />} label={label} onClick={go(onVersionHistory)} />;
			case 'live': return <Row key={id} icon={<UsersRound className="size-[18px]" />} label={label} onClick={go(onLive)} />;
			case 'show-me':
				return (
					<Door
						key={id}
						ref={(el) => { doorRefs.current['show-me'] = el; }}
						icon={<MonitorPlay className="size-[18px]" />}
						label={label}
						value="Tours and lessons"
						valueText="Tours and lessons"
						onClick={() => enter('show-me')}
					/>
				);
			case 'feedback': return <Row key={id} icon={<FeedbackIcon className="size-[18px]" />} label={label} onClick={go(onFeedback)} />;
			case 'settings':
			case 'mode':
				return null; // the pinned footer draws both
			default: return null;
		}
	};

	const done = level === 'lessons' ? doneLessons() : new Set<string>();
	const inDoor = level !== 'index';
	const title = LEVEL_LABEL[level];

	// ONE registration per level, innermost last — a door pops before the drawer
	// closes. Registered in hook order, which is also stack order, so nothing has to
	// track depth (see lib/overlay-back.ts for why depth-keying is what broke first).
	useOverlayBack(open, () => onOpenChange(false));
	useOverlayBack(open && inDoor, back);
	useOverlayBack(open && level === 'lessons', back);

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			{/* ONE rule for height, at every level AND on every other panel: `MOBILE_HEIGHT`.
			    This comment used to say "as tall as the content, capped at 85dvh… the Show me
			    door sizes to its five rows instead of opening as a tall box with dead air under
			    it." That stopped being true in #1217, which pinned the drawer to a fixed tier
			    on the line below without updating the paragraph above it — so the file
			    documented a behavior it had lost, and Show me did open as a tall box with dead
			    air under it (measured: the index alone runs 35% blank).
			    Deliberately NOT a measured, animated height: a ResizeObserver reading
			    scrollHeight on a panel inside a scroller can oscillate, and it fires during
			    the Sheet's own open animation when heights aren't settled. The design does
			    not depend on that polish, so it doesn't pay for it. */}
			<SheetContent
				side="bottom"
				showCloseButton={false}
				onEscapeKeyDown={(e) => { if (inDoor) { e.preventDefault(); back(); } }}
				style={{ WebkitTapHighlightColor: 'color-mix(in srgb, var(--accent) 16%, transparent)' }}
				className={cn('flex flex-col gap-0 overflow-visible rounded-t-2xl p-0', TOAST_ROOM_MOBILE, MOBILE_OFFSET, MOBILE_HEIGHT)}
			>
				{/* Nav bar: the SAME left-aligned strip at both levels, fixed 56px, never
				    centers. The back affordance is a chevron plus the literal name of where it
				    goes — not an icon you have to interpret. It is now present at BOTH levels
				    (the index's X is gone), which is what lets the trailing slot belong to
				    actions alone across every panel. */}
				{/* Push/pop announcement — see `announce` above. */}
				<div role="status" aria-live="polite" className="sr-only">{announce}</div>
				<SheetHeader className="h-14 shrink-0 flex-row items-center gap-2 border-b border-border px-2 py-0">
					{/* The SAME control the eleven destinations now wear (`PanelBack`), at both
					    levels — this file hand-rolled it, and that fork is how the app came to
					    show a chevron here and an X everywhere the rows here lead. A door pops
					    to the index; the index dismisses the drawer, which is what `SheetClose`
					    inside `PanelBack` does when no `onBack` is given. */}
					{/* `onBack` is explicit at BOTH levels: this is a raw `Sheet`, not a
					    `PanelSheet`, so `PanelBack`'s `SheetClose` path is not available to it
					    and a bare index-level chevron would render with no handler at all. */}
					<PanelBack ref={backRef} label={inDoor ? LEVEL_LABEL[above] : hostLabel} onBack={inDoor ? back : () => onOpenChange(false)} />
					{/* The dialog's accessible name tracks the level. That is correct, but it is
					    NOT an announcement: retargeting an OPEN dialog's label does not re-speak
					    in VoiceOver or NVDA, so on its own a blind user tapped "Themes", heard
					    "Back to Menu, button", and was never told they had arrived. The live
					    region above is the announcement; this is the label. (Munger inversion.)
					    The back button says "Back to Menu", not "Menu", so the two never
					    announce as the same string. */}
					{/* The SAME 30px accent chip `PanelHeader` gives the other eleven drawers.
					    This was a bare inline glyph — the one header idiom in the app that did
					    not match, on the surface every other drawer is launched from, so it was
					    the one setting the expectation the rest then broke. */}
					<span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] [&_svg]:size-[17px]">
						{level === 'index' && <MenuIcon />}
						{level === 'show-me' && <MonitorPlay />}
						{level === 'lessons' && <GraduationCap />}
					</span>
					<SheetTitle className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight text-[var(--text-heading)]">
						{title}
					</SheetTitle>
				</SheetHeader>

				{/* ONE vertical scroller, at every level. wrapperClassName carries the flex
				    sizing (it lands on the flex CHILD); className styles the inner scroller.
				    Getting that split wrong is the bug that once made this drawer not scroll. */}
				{/* An unbroken flex chain, NO percentage heights. `h-full` (height:100%) cannot
				    resolve against an auto-height parent, so under `max-h` it silently laid a
				    817px scroller inside a 660px wrapper and nothing scrolled — the same class
				    of bug as the original wrapperClassName miss, and invisible unless you
				    measure scrollHeight vs clientHeight. Sheet(flex col, max-h) → wrapper
				    (flex-1, min-h-0, flex col) → scroller(flex-1, min-h-0, overflow-y-auto). */}
				<ScrollFade scrollRef={scrollRef} wrapperClassName="flex min-h-0 flex-1 flex-col" className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4">
					{level === 'index' && (
						<div className="flex flex-col gap-3">
							{/* The same groups, in the same order, as the ☰ at every other width (studio-menu.ts). */}
							{studioMenu({ width: 'mobile', tours: !demoActive && tours.length > 0, editPane: effPane === 'edit', find: !!onFind }).filter((g) => g.id !== 'footer').map((g) => (
								<div key={g.id} className="flex flex-col gap-1.5">
									{g.label && <h3 className="m-0 px-1 text-[12.5px] font-semibold text-[var(--text-muted)]">{g.label}</h3>}
									<Block>{g.rows.map(indexRow)}</Block>
								</div>
							))}
						</div>
					)}

					{level === 'show-me' && (
						<div className="flex flex-col gap-3">
							<Block>
								{tours.map((t) => (
									<button key={t.id} type="button" data-tour={t.id} onClick={act(() => onStartDemo(t.id))} className={cn('flex w-full items-start gap-3 border-t border-border px-3.5 py-3 text-left first:border-t-0', PRESS)}>
										<MonitorPlay aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-[var(--accent)]" />
										<span className="min-w-0 flex-1">
											<span className="block text-[15px] font-medium text-[var(--text-heading)]">{t.label}</span>
											<span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--text-muted)]">{t.description}</span>
										</span>
										<ChevronRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-[var(--text-muted)]" />
									</button>
								))}
							</Block>
							<Block>
								<Door
									ref={(el) => { doorRefs.current.lessons = el; }}
									icon={<GraduationCap className="size-[18px]" />}
									label={LEVEL_LABEL.lessons}
									value={lessonTally()}
									valueText={lessonTally()}
									onClick={() => enter('lessons')}
								/>
							</Block>
						</div>
					)}

					{level === 'lessons' && (
						<div className="flex flex-col gap-3">
							{LESSON_TRACKS.map((t) => (
								<div key={t.id} className="flex flex-col gap-1.5">
									<h3 className="m-0 px-1 text-[12.5px] font-semibold text-[var(--text-muted)]">{t.label}</h3>
									<Block>
										{LESSONS.filter((l) => l.track === t.id).map((l) => (
											<button key={l.id} type="button" data-lesson={l.id} onClick={act(() => onStartLesson(l.id))} className={cn('flex min-h-[52px] w-full items-center gap-3 border-t border-border px-3.5 py-2 text-left first:border-t-0', PRESS)}>
												<span className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-[var(--text-heading)]">{l.question}</span>
												{done.has(l.id) && <Check role="img" aria-label="Done" className="size-4 shrink-0 text-[var(--pass)]" />}
											</button>
										))}
									</Block>
								</div>
							))}
						</div>
					)}
				</ScrollFade>
				{/* THE FOOTER, pinned below the scroller at every level (owner, 2026-12-13): Settings, and the one-tap
				    light / dark pair. Settings comes after the everyday rows (Material's drawer, macOS's order) but
				    never scrolls below the fold. The theme is chosen in Settings › Appearance. No rule above it: when the
				    list fits, a line is noise, and when it scrolls, the ScrollFade above already says there is more. */}
				<div className="flex shrink-0 items-stretch gap-2 px-4 pt-1 pb-3">
					<div className="min-w-0 flex-1">
						<Block>
							<Row icon={<SettingsCog className="size-[18px]" />} label={STUDIO_MENU_LABEL.settings} onClick={go(onSettings)} />
						</Block>
					</div>
					<div className="flex shrink-0 overflow-hidden rounded-xl border border-border bg-[var(--bg-alt)]">
						{(['light', 'dark'] as const).map((m) => (
							<button key={m} type="button" aria-pressed={mode === m} aria-label={m === 'light' ? 'Light' : 'Dark'} data-demo={`mode-${m}`} onClick={() => onSetMode(m)} className={cn('flex w-12 items-center justify-center', PRESS, mode === m ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-muted)]')}>
								{m === 'light' ? <Sun aria-hidden="true" className="size-[18px]" /> : <Moon aria-hidden="true" className="size-[18px]" />}
							</button>
						))}
					</div>
				</div>
			</SheetContent>
		</Sheet>
	);
}
