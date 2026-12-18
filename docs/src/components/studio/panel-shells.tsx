import { ArrowUp, ChevronRight, Cloud, Eye, FileBox, FileText, Images, LayoutGrid, LifeBuoy, Palette, PanelLeftClose, Paperclip, Plug, Presentation, Slash, Sparkles, Unlock, Upload } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { PanelBody, PanelDock, PanelHeader, PanelSearch, PanelSection, PanelSheet, SETTING_SCOPE } from '@/components/ui/panel';
import { PanelSearchButton } from '@/components/ui/panel-actions';
import { PillTabs } from '@/components/ui/pill-tabs';
import { SettingsTierSwitch } from '@/components/ui/settings-view';
import { Textarea } from '@/components/ui/textarea';
import { useBreakpoint, useIsPhone, useLandscapePhone } from '@/lib/use-breakpoint';
import { cn } from '@/lib/utils';
import { hydrateChat } from './chat-store';
import { askedSettingsSection, filterSettingsGroups, firstSettingsSection, type SettingsSectionId, settingsSectionLabel, storedCloudKeys } from './settings-map';
import { SHARE_HEADER, SHARE_MENU, ShareRow } from './share-menu';
import { loadChat } from './studio-store';

// Loading shells for the six panels that load on first open (`lazy-panel.tsx`). Each one draws
// its panel's REAL frame — the same PanelSheet width, PanelHeader, tabs and search box, from
// the same primitives with the same props — and puts gray blocks only where the panel's
// content depends on data. So the frame does not move when the panel arrives; only the blocks
// fill in. Text a shell and its panel both show lives here (or in `share-menu.tsx`) and the
// panel imports it, so the two cannot drift.
//
// This module loads with the Studio. Keep it to UI primitives and constants: importing a
// panel, or anything a panel is heavy with, would put it straight back on the startup path.
// See engineering/decisions/2026-09-26-studio-panel-lazy-loading.md.

/** A gray placeholder block, hidden from assistive tech. */
function Block({ className, w, h }: { className?: string; w?: string; h?: number }) {
	return <div aria-hidden="true" className={cn('rounded-md bg-muted-foreground/10', className)} style={{ width: w, height: h }} />;
}

/** The one line a screen reader hears, following `ComposeSkeleton`. `data-panel-shell` lets tests wait for the real panel (`src/test/panels.ts`). */
function Loading({ what }: { what: string }) {
	return (
		<span className="sr-only" role="status" data-panel-shell="">
			Loading {what}…
		</span>
	);
}

/** Real controls drawn in a shell are inert: they look like the panel but take no input or focus. */
function Inert({ children, className = 'contents' }: { children: React.ReactNode; className?: string }) {
	return (
		<div inert className={className}>
			{children}
		</div>
	);
}

export const SLIDE_PICKER_DIALOG = 'flex h-[min(84vh,760px)] sm:max-w-[1120px] flex-col gap-0 overflow-hidden p-0';
export const slidePickerTitle = (pane?: string) => pane ? `${pane}: what it holds` : 'New slide';

export function SlidePickerShell({ open, onOpenChange, pane, children }: { open: boolean; onOpenChange: (v: boolean) => void; pane?: string; children?: React.ReactNode }) {
	const phone = useBreakpoint() === 'mobile';
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} width="lg" persistent phone={phone} dialogClassName={SLIDE_PICKER_DIALOG}>
			<PanelHeader icon={<LayoutGrid />} title={slidePickerTitle(pane)} />
			<PanelBody>{children ?? <Loading what="slide gallery" />}</PanelBody>
		</PanelSheet>
	);
}

// ── Share ────────────────────────────────────────────────────────────────────

export function ShareShell({ open, onOpenChange, deckTitle, children }: { open: boolean; onOpenChange: (v: boolean) => void; deckTitle: string; children?: React.ReactNode }) {
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="md">
			<PanelHeader icon={SHARE_HEADER.icon} title={SHARE_HEADER.title(deckTitle)} />
			<PanelBody padded={false} className="space-y-6 p-5">
				{children ?? (
					<>
						{/* The menu itself: fixed text, so the shell shows it exactly. */}
						<Inert className="space-y-6">
							{SHARE_MENU.map((section) => (
								<PanelSection key={section.label} label={section.label}>
									<p className="m-0 text-xs text-muted-foreground">{section.blurb}</p>
									{section.rows.map((r) => (
										<ShareRow key={r.id} icon={r.icon} title={r.title} desc={r.desc} dev={r.dev} pending />
									))}
								</PanelSection>
							))}
						</Inert>
						<Loading what="Share" />
					</>
				)}
			</PanelBody>
		</PanelSheet>
	);
}

// ── Settings (the Workspace sheet) ─────────────────────────────────────────────
//
// engineering/decisions/2026-12-12-studio-settings-ia.md. One map, grouped by what a person is
// trying to do: a sidebar of sections on a pointer surface, a list that opens one section on a
// phone. The map is `settings-map.ts`; the frame lives here, beside the loading shell, so the shell
// and the real sheet draw the same frame and the sheet does not move when it loads. No icon per
// section (two glyphs only: search, and the phone row chevron), so this eager module stays small.

export { openSettingsSection, SETTINGS_GROUPS, SETTINGS_SECTION_EVENT, SETTINGS_SECTIONS, type SettingsSectionId, settingsSectionLabel } from './settings-map';

export const WORKSPACE_HEADER = {
	icon: <Cloud />,
	title: 'Settings',
} as const;

const navRow =
	'flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-heading)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-heading)_7%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]';

/**
 * The frame both the loading shell and the real sheet draw: on a pointer surface a sidebar beside
 * the section; on a phone the list, or one section with the header's back chevron reading
 * "Settings" (`PanelDrillBack`). `section === null` on a phone means the list is showing.
 */
export function SettingsFrame({
	section,
	onSelect,
	phone,
	status,
	inert = false,
	children,
}: {
	section: SettingsSectionId | null;
	onSelect: (id: SettingsSectionId) => void;
	phone: boolean;
	/** A short state shown beside a section's name ("Not connected"), and the tone it takes. */
	status?: Partial<Record<SettingsSectionId, { text: string; tone?: 'warn' }>>;
	inert?: boolean;
	children?: React.ReactNode;
}) {
	const [query, setQuery] = React.useState('');
	const groups = filterSettingsGroups(query);
	// The Library's own search primitive. On a phone it docks below the list, where the sheet's keyboard inset
	// keeps it above the keyboard, as the Library's does; a wider screen keeps it at the top of the sidebar.
	// While the real sheet loads (`inert`), the field takes no focus or input, the rule every shell control follows.
	const field = <PanelSearch value={query} onChange={setQuery} onClear={() => setQuery('')} placeholder="Search settings" label="Search settings" size={phone ? 'default' : 'sm'} />;
	const search = inert ? <Inert>{field}</Inert> : field;
	const list = (
		<nav aria-label="Settings sections" className={cn('flex flex-col', phone ? 'gap-4' : 'gap-2', inert && 'pointer-events-none')}>
			{phone ? null : search}
			{groups.map((g) => (
				<div key={g.label}>
					{/* A group of one whose name is its section's ("Advanced") needs no heading: it would say the word twice. */}
					{g.sections.length === 1 && g.sections[0].label === g.label ? <div className="pt-2" /> : <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground">{g.label}</div>}
					<ul className={phone ? 'overflow-hidden rounded-xl border border-border bg-card' : undefined}>
						{g.sections.map((s) => {
							const active = !phone && s.id === section;
							const st = status?.[s.id];
							return (
								<li key={s.id} className={phone ? 'border-b border-border last:border-b-0' : undefined}>
									<button
										type="button"
										tabIndex={inert ? -1 : undefined}
										aria-current={active ? 'page' : undefined}
										onClick={() => onSelect(s.id)}
										data-settings-nav={s.id}
										className={cn(navRow, phone && 'min-h-11 rounded-none px-3.5', active && 'bg-[var(--accent)] text-[var(--bg)] hover:bg-[var(--accent)]')}
									>
										<span className="min-w-0 flex-1 truncate">{s.label}</span>
										{st ? <span className={cn('shrink-0 text-[11.5px]', active ? 'text-[var(--bg)]' : st.tone === 'warn' ? 'font-semibold text-[var(--accent)]' : 'text-muted-foreground')}>{st.text}</span> : null}
										{phone ? <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : null}
									</button>
								</li>
							);
						})}
					</ul>
				</div>
			))}
			{!groups.length ? <p className="px-2.5 py-6 text-center text-[12px] text-muted-foreground">No section matches “{query}”.</p> : null}
		</nav>
	);
	// ONE tree at every width, so crossing the breakpoint (a phone rotated, an iPad in Split View, a
	// window dragged narrow) keeps the open section and whatever is open inside it, a chooser
	// included. On a phone the list and the section take turns; the section's body never remounts.
	// On a phone the list unmounts when a section opens, and focus would fall to the page: move it to
	// the section's title, so a screen reader announces where it landed and Tab goes on from there.
	const bodyRef = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		if (phone && section && !inert) bodyRef.current?.querySelector<HTMLElement>('[data-settings-title]')?.focus({ preventScroll: true });
	}, [phone, section, inert]);
	const showList = !phone || section === null;
	const showSection = !phone || section !== null;
	return (
		<div className="flex min-h-0 flex-1">
			{showList ? (
				phone ? (
					<div className="flex min-h-0 flex-1 flex-col">
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{list}</div>
						<PanelDock>{search}</PanelDock>
					</div>
				) : (
					<div className="w-[212px] shrink-0 overflow-y-auto overscroll-contain border-r border-border bg-[color-mix(in_srgb,var(--text-heading)_3%,transparent)] p-2.5">{list}</div>
				)
			) : null}
			{showSection ? <PanelBody ref={bodyRef} padded={false} className={phone ? 'p-5' : 'p-6'}>{children}</PanelBody> : null}
		</div>
	);
}

/** A section's title at the top of the right pane (the pane's own name; the sidebar names it too). */
export function SettingsSectionTitle({ id, lead }: { id: SettingsSectionId; lead?: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-1.5">
			<h3 data-settings-title="" tabIndex={-1} className="text-[19px] font-semibold leading-tight text-[var(--text-heading)] outline-none">{settingsSectionLabel(id)}</h3>
			{lead ? <p className="text-[12px] leading-relaxed text-muted-foreground">{lead}</p> : null}
		</div>
	);
}

/** A Workspace group heading, shared with `WorkspaceSheet.tsx`. */
export function WorkspaceGroupLabel({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
	return (
<h3 className="flex items-center gap-1.5 text-[13px] font-semibold leading-normal text-[var(--text-heading)] [&_svg]:size-3.5">
			{icon}
			{children}
		</h3>
	);
}

/** What each selection feeds (2026-11-08-studio-ai-routes-ux.md), shown under its card. One copy,
 *  shared by the loading frame and the real tab so the sheet does not move when it loads. */
export const AI_USED_BY = {
	chat: 'Chat, Refine, Theme, Finish, Drawing, Component, Coach fixes, slide alt text',
	image: 'Library photo descriptions',
	voice: 'Present, Read aloud, Narrated export',
} as const;
export const AI_MODELS_LEAD = 'What the Studio runs on. Change one, and every feature that uses it follows.';

/** A selection's name above its card (Chat model, Image reader, Voice model). Spaced by its stack, never a margin. */
export function WorkspaceSelectionLabel({ children }: { children: React.ReactNode }) {
	return <div className="text-[12px] font-semibold text-[var(--text-heading)]">{children}</div>;
}

/** The line under a selection card naming every feature that runs on it. */
export function WorkspaceUsedBy({ children }: { children: React.ReactNode }) {
	return <p className="px-1 text-[11px] leading-snug text-muted-foreground">Used by {children}</p>;
}

export function WorkspaceShell({ open, onOpenChange, children }: { open: boolean; onOpenChange: (v: boolean) => void; children?: React.ReactNode }) {
	const phone = useIsPhone();
	const status = { openrouter: storedCloudKeys().openrouter ? { text: 'Connected' } : ({ text: 'Not connected', tone: 'warn' } as const) };
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="lg">
			<PanelHeader icon={WORKSPACE_HEADER.icon} title={WORKSPACE_HEADER.title} />
			{/* The frame the real sheet draws, inert. On a pointer surface the section pane loads beside
			    the sidebar. On a phone the list IS the first screen, so it shows whole, with the loading
			    line beside it (screen-reader only) — and a body the loader hands in (the reload card when
			    the code failed to load) takes the screen, since the list cannot hold it. */}
			{phone ? (
				children ? (
					<PanelBody padded={false} className="p-5">{children}</PanelBody>
				) : (
					<>
						<SettingsFrame section={null} onSelect={() => {}} phone status={status} inert />
						<Loading what="Settings" />
					</>
				)
			) : (
				<SettingsFrame section={askedSettingsSection() ?? firstSettingsSection()} onSelect={() => {}} phone={false} status={status} inert>
					{children ?? <Loading what="Settings" />}
				</SettingsFrame>
			)}
		</PanelSheet>
	);
}

// ── Library ──────────────────────────────────────────────────────────────────

// Sections, then a second row of kinds inside Design and Media. Eight flat pills wrapped
// onto a second row at 390px and made the person pick a kind before they could see anything.
// `LibraryFilter` is the fine-grained value; `sectionOf` says which pill it lives under.
// Decks is its own section (followups.d/3356-p1, design §7 of 2026-11-22-local-first-drive-storage.md): a kept
// deck is something you open, not a file you cite, so it no longer hides under Files.
export type LibraryFilter = 'all' | 'deck' | 'design' | 'theme' | 'component' | 'finish' | 'motion' | 'media' | 'image' | 'video' | 'refdoc' | 'plugin';
export type LibrarySection = 'all' | 'decks' | 'design' | 'media' | 'files' | 'plugins';
// Each section draws an icon: the dock and the phone show only it (`iconOnly`, six labeled pills wrap at 320px), the
// sheet shows it beside the label, so the one section reads the same at every width.
const SECTION_ICON = 'size-3.5 shrink-0';
export const LIBRARY_SECTIONS: Array<{ value: LibrarySection; label: string; icon: React.ReactNode }> = [
	{ value: 'all', label: 'All', icon: <LayoutGrid className={SECTION_ICON} aria-hidden /> },
	{ value: 'decks', label: 'Decks', icon: <Presentation className={SECTION_ICON} aria-hidden /> },
	{ value: 'design', label: 'Design', icon: <Palette className={SECTION_ICON} aria-hidden /> },
	{ value: 'media', label: 'Media', icon: <Images className={SECTION_ICON} aria-hidden /> },
	{ value: 'files', label: 'Files', icon: <FileText className={SECTION_ICON} aria-hidden /> },
	{ value: 'plugins', label: 'Plugins', icon: <Plug className={SECTION_ICON} aria-hidden /> },
];
/** Which section pills fold into "More" when even the icons do not fit one row, least used first. */
export const LIBRARY_OVERFLOW = { hideFirst: ['plugins', 'files'] };
/** The Library's pills are icons where six labels do not fit: the dock (280–480px) and the phone. */
export const libraryIconOnly = (docked: boolean | undefined, phone: boolean) => !!docked || phone;
/** The kinds inside a section. The first entry is the whole section. */
export const LIBRARY_KINDS: Partial<Record<LibrarySection, Array<{ value: LibraryFilter; label: string }>>> = {
	design: [
		{ value: 'design', label: 'All design' },
		{ value: 'theme', label: 'Themes' },
		{ value: 'component', label: 'Components' },
		{ value: 'finish', label: 'Finishes' },
		{ value: 'motion', label: 'Motions' },
	],
	media: [
		{ value: 'media', label: 'All media' },
		{ value: 'image', label: 'Images' },
		{ value: 'video', label: 'Videos' },
	],
};
export function sectionOf(f: LibraryFilter): LibrarySection {
	if (f === 'all') return 'all';
	if (f === 'deck') return 'decks';
	if (f === 'refdoc') return 'files';
	if (f === 'plugin') return 'plugins';
	if (f === 'media' || f === 'image' || f === 'video') return 'media';
	return 'design';
}
/** The filter a section opens on. */
export const sectionFilter = (s: LibrarySection): LibraryFilter => (s === 'decks' ? 'deck' : s === 'files' ? 'refdoc' : s === 'plugins' ? 'plugin' : s);
export const LIBRARY_HEADER = {
	icon: <FileBox />,
	title: 'Library',
	searchPlaceholder: 'Search decks, themes and more…',
} as const;

export function LibraryShell({ docked, open, onOpenChange, children }: { docked?: boolean; open: boolean; onOpenChange: (v: boolean) => void; children?: React.ReactNode }) {
	// Same predicate as the Library: a phone docks the search field at the bottom.
	const bp = useBreakpoint();
	const landscape = useLandscapePhone();
	const phone = !docked && (bp === 'mobile' || landscape);
	// The Library's own controls, inert until it loads: the search BUTTON on a pointer surface, the
	// docked field on a phone (Library.tsx, §3d of 2026-11-15-one-side-pane.md).
	const search = phone ? (
		<PanelSearch value="" onChange={() => {}} onClear={() => {}} placeholder={LIBRARY_HEADER.searchPlaceholder} label="Search library" />
	) : (
		<PanelSearchButton label="Search library" onClick={() => {}} />
	);
	const inner = (
		<>
			<PanelHeader
				icon={LIBRARY_HEADER.icon}
				title={LIBRARY_HEADER.title}
				actions={
					<Inert>
						{phone ? null : search}
						<Button variant="outline" size="icon-sm" className="shrink-0" aria-label="Backup and restore">
							<LifeBuoy className="size-3.5" />
						</Button>
						<Button variant="outline" size="sm" className="shrink-0 gap-1.5" aria-label="Import files">
							<Upload className="size-3.5" />
							<span className={cn('hidden', docked ? '@[20rem]:inline' : 'sm:inline')}>Import</span>
						</Button>
					</Inert>
				}
				onClose={docked ? () => onOpenChange(false) : undefined}
				closeLabel={docked ? 'Collapse Library' : 'Close'}
				collapse={<PanelLeftClose className="size-[18px]" />}
				fluidActions
			/>
			<div className="flex items-center gap-2 border-b border-border bg-card px-4 py-2.5">
				<Inert className="min-w-0 flex-1">
					<PillTabs ariaLabel="Library sections" value="all" onValueChange={() => {}} tabs={LIBRARY_SECTIONS} dense={docked} iconOnly={libraryIconOnly(docked, phone)} overflow={LIBRARY_OVERFLOW} />
				</Inert>
				{/* The kinds button's place, as the live row holds it (Library.tsx): the same room, so the same fold on load. */}
				<span aria-hidden className="size-8 shrink-0" />
			</div>
			<div className="min-h-0 min-w-0 flex-1 overflow-hidden p-4">
				{/* Blank on purpose: the Library reads its shelf from storage after it mounts, so
				    nothing here can know whether it opens on cards or on "No saved assets yet". */}
				{children ?? <Loading what="the Library" />}
			</div>
			<div className="flex items-center gap-2 border-t border-border bg-card px-4 py-1.5 font-mono text-[11px]">
				<Block w="4.5rem" h={12} className="my-[2.5px]" />
			</div>
			{phone && (
				<PanelDock>
					<Inert>{search}</Inert>
				</PanelDock>
			)}
		</>
	);
	if (docked) return <div className="relative flex h-full min-h-0 flex-col [container-type:inline-size]">{inner}</div>;
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="lg">
			<div className="relative flex h-full min-h-0 flex-col">{inner}</div>
		</PanelSheet>
	);
}

// ── Chat ─────────────────────────────────────────────────────────────────────

/** The Chat composer's row, shared with `MastroChat.tsx`. It WRAPS: the field asks for at
 *  least 8rem (`basis-32`), and when the column cannot fit that beside the buttons, the button
 *  group drops to a second line, right-aligned. The docked desktop column is ~200px wide, and
 *  without the wrap four 28px buttons squeezed the field to ~20px — the placeholder broke one
 *  word per line and a typed message was unreadable. A wide sheet still gets one row. */
export const CHAT_COMPOSER_ROW = 'flex flex-wrap items-end justify-end gap-2 rounded-xl border border-border bg-background p-2';
/** The composer's buttons, kept together so they wrap as ONE group, never one at a time. */
export const CHAT_COMPOSER_TOOLS = 'flex shrink-0 items-center gap-2';
/** The Chat composer's text field, shared with `MastroChat.tsx`. */
export const CHAT_COMPOSER_FIELD =
	'block min-h-7 min-w-0 grow basis-32 resize-none border-0 bg-transparent dark:bg-transparent px-0 py-[5px] text-[12.5px] leading-[1.45] text-foreground shadow-none outline-none focus-visible:ring-0 placeholder:text-muted-foreground md:text-[12.5px]';

/** WHY `dark:bg-transparent` on both fields: the shadcn `Textarea` carries `dark:bg-input/30`, and a consumer's plain
 *  `bg-transparent` does not beat a `dark:` variant (tailwind-merge keeps both). Without it the field was transparent in
 *  light mode and a faint filled box inside the composer's own border in dark mode. The composer's row is the one bordered
 *  box; the field inside it must be bare in both modes. */
/** The Mastro chat's composer: the field on its own full-width line, the controls on a bar beneath it. One row
 *  (`CHAT_COMPOSER_ROW`) spent a third of a phone's width on five buttons and left the field ~215px; here the field
 *  never shares its line, so it is the same width at every panel size and nothing reflows as buttons appear (Regenerate,
 *  Stop). `MastroChat.tsx` and the `ChatShell` skeleton both use it, so the skeleton is the same height as the real
 *  thing. The Live panel keeps the one-row form. */
export const CHAT_COMPOSER_STACK = 'flex flex-col gap-1 rounded-xl border border-border bg-background px-3 py-2.5';
/** The stacked composer's field: full width, grows with the prompt (no `basis`, which would be a HEIGHT in a column). */
export const CHAT_COMPOSER_TEXT =
	'block min-h-7 w-full min-w-0 resize-none border-0 bg-transparent dark:bg-transparent px-0 py-[5px] text-[12.5px] leading-[1.45] text-foreground shadow-none outline-none focus-visible:ring-0 placeholder:text-muted-foreground md:text-[12.5px]';
/** The bar under the field: attach, Library, lock (and Regenerate) on the left, Send or Stop on the right. */
export const CHAT_COMPOSER_BAR = '@container/chatbar flex items-center justify-between gap-2';
/** The chat mode's word beside its icon, dropped when the BAR is narrow, not the window: the docked column on a wide
 *  screen is about 270px inside, and with the word the bar needs about 300px, so Send ran past the box's edge. */
export const CHAT_MODE_WORD = '@max-[20rem]/chatbar:sr-only';
/** The bar's tools, spaced as the Studio's toolbars are (`--ctl-bar-gap`, `ui/toolbar.tsx`). */
export const CHAT_BAR_TOOLS = 'flex items-center gap-(--ctl-bar-gap)';
/** Attach and Library, a pair kept 8px apart: 28px targets 2px apart let iOS's tap adjustment hand a Library tap to the
 *  file input beside it (chat-photos.spec.ts pins the 8px). */
export const CHAT_ATTACH_PAIR = 'flex shrink-0 items-center gap-2';
/** A tool's place in the loading skeleton: the same box as the real `Button`, drawn inert. */
const SKELETON_TOOL = 'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground';
/** One tool on the bar: a ghost `Button` at `icon-sm`, as the Studio's icon buttons are, quiet until hovered. */
export const CHAT_TOOL = 'text-muted-foreground hover:text-foreground';
/** A tool's icon: the Studio's icon buttons draw 18px glyphs in a 32px box. */
export const CHAT_ICON = 'size-[18px]';
/** A tool that is on (a menu open, a lock set, a mode other than Review). */
export const CHAT_TOOL_ON = 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]';

/** The Chat's first-run card, shared with `MastroChat.tsx`: a deck with no chat yet opens on exactly this. */
/** What the card promises follows the chat mode, so it never describes a review step Auto skips. */
const EMPTY_CARD_TAIL = {
	talk: 'In Talk it reads and answers, and changes nothing.',
	review: 'Proposed edits arrive as a diff you Apply or Discard.',
	auto: 'In Auto its edits apply at once; undo from History.',
} as const;

export function ChatEmptyCard({ aiReady, mode = 'review' }: { aiReady: boolean; mode?: keyof typeof EMPTY_CARD_TAIL }) {
	return (
		<div className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-[12px] leading-relaxed text-muted-foreground">
			<Sparkles className="mx-auto mb-1.5 size-4 text-[var(--accent)]" />
			Ask Mastro to tighten a slide, reshape the deck, or answer a question. {EMPTY_CARD_TAIL[mode]}
			{!aiReady && <span className="mt-1.5 block text-[var(--text-muted)]">Connect a model in Settings to start.</span>}
		</div>
	);
}

export function ChatShell({ aiReady, deckId, children }: { aiReady: boolean; deckId: string; children?: React.ReactNode }) {
	// The saved thread decides what the panel opens on: the first-run card, or the conversation.
	// Start reading the deck's chat (chat-store.ts) while the panel's code loads, and re-check once it has.
	const [hasThread, setHasThread] = React.useState(() => loadChat(deckId).length > 0);
	React.useEffect(() => {
		let live = true;
		setHasThread(loadChat(deckId).length > 0);
		void hydrateChat(deckId).then(() => {
			if (live) setHasThread(loadChat(deckId).length > 0);
		});
		return () => {
			live = false;
		};
	}, [deckId]);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="min-h-0 flex-1 space-y-3 overflow-hidden px-3 py-3">
				{children ??
					(hasThread ? (
						<>
							<div className="flex justify-end">
								<Block className="rounded-2xl" w="70%" h={38} />
							</div>
							<Block w="92%" />
							<Block w="85%" />
							<Block w="60%" />
							<Loading what="Chat" />
						</>
					) : (
						<>
							<Inert>
								<ChatEmptyCard aiReady={aiReady} />
							</Inert>
							<Loading what="Chat" />
						</>
					))}
			</div>
			<div className="flex flex-col gap-1.5 border-t border-border p-2.5">
				{/* The composer, built like the real one so its placeholder wraps to the same height. */}
				<Inert className={CHAT_COMPOSER_STACK}>
					{/* The same field, not a look-alike: a touch screen forces fields to 16px, and the
					    placeholder wraps with the field's width, so only the real element sizes the same. */}
					<Textarea autosize maxRows={4} rows={1} readOnly tabIndex={-1} value="" data-focus-ring="container" placeholder={aiReady ? 'Ask or instruct…' : 'Connect a model to chat…'} className={CHAT_COMPOSER_TEXT} />
					<span className={CHAT_COMPOSER_BAR}>
						<span className={CHAT_BAR_TOOLS}>
							<span className={CHAT_ATTACH_PAIR}>
								<span className={cn(SKELETON_TOOL, 'size-8')}>
									<Paperclip className={CHAT_ICON} />
								</span>
								<span className={cn(SKELETON_TOOL, 'size-8')}>
									<FileBox className={CHAT_ICON} />
								</span>
							</span>
							<span className={cn(SKELETON_TOOL, 'size-8')}>
								<Slash className={CHAT_ICON} />
							</span>
							<span className={cn(SKELETON_TOOL, 'h-8 gap-1 px-2 text-[11px] font-semibold')}>
								<Eye className={CHAT_ICON} />
								<span className={CHAT_MODE_WORD}>Review</span>
							</span>
							<span className={cn(SKELETON_TOOL, 'size-8')}>
								<Unlock className={CHAT_ICON} />
							</span>
						</span>
						<span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground opacity-(--ctl-disabled-opacity)">
							<ArrowUp className={CHAT_ICON} />
						</span>
					</span>
				</Inert>
			</div>
		</div>
	);
}

// ── Reader views (Lenses) ────────────────────────────────────────────────────

/** Only the card list: the lede and the scroll box around it belong to the Studio's own host. */
export function LensesShell({ children }: { children?: React.ReactNode }) {
	if (children) return <>{children}</>;
	return (
		<div className="space-y-2">
			<Block className="rounded-lg" h={118} />
			<Block className="rounded-lg" h={76} />
			<Block className="rounded-lg" h={76} />
			<Block className="rounded-full" w="7.5rem" h={24} />
			<Loading what="reader views" />
		</div>
	);
}

// ── Slide settings ───────────────────────────────────────────────────────────

/** A settings row: its label on the left, its control on the right. */
function SettingRowBlock() {
	return (
		<div className="py-2.5">
			<Block className="mb-2" w="28%" h={12} />
			<Block className="rounded-lg" h={32} />
		</div>
	);
}

/**
 * The slide as it was when Slide settings opened: the baseline the pane's reset reverts to. On a
 * cold open the panel mounts only when its code arrives, so the shell records the baseline at the
 * moment of opening, and the loaded panel takes it over once (`SlideContext.tsx`). Without this,
 * an edit made while the shell was up would become part of the baseline and survive a Reset.
 */
export type SlideBaseline = { deckId?: string; slide: number; chunk: string };

/** The slide scope's body, under the scope bar the Studio draws. Opens on a clean slide, so the first row is real text. */
export function SlideSettingsShell({
	tier,
	baseline,
	deckId,
	slideNumber,
	chunk,
	children,
}: {
	tier: 'basic' | 'advanced';
	baseline: React.MutableRefObject<SlideBaseline | null>;
	/** The deck the slide belongs to: a deck switch while the code loads re-takes the baseline (checker). */
	deckId?: string;
	slideNumber: number;
	chunk: string;
	children?: React.ReactNode;
}) {
	// On mount and on a slide or DECK change, not on an edit: the same rule the panel's own baseline follows.
	// Cleared when the shell goes, so a shell closed before the code arrived leaves no stale baseline.
	// Safe on the swap: the loaded panel reads it during render, before this cleanup runs.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the baseline moves with the slide, never with an edit.
	React.useEffect(() => {
		baseline.current = { deckId, slide: slideNumber, chunk };
		return () => {
			baseline.current = null;
		};
	}, [slideNumber, deckId]);
	return (
		<div className={cn('min-w-0 flex-1 overflow-hidden px-4', SETTING_SCOPE)}>
			{children ?? (
				<>
					<Inert>
						<SettingsTierSwitch tier={tier} onTierChange={() => {}} scope="Slide" />
					</Inert>
					<div className="pt-1">
						<SettingRowBlock />
						<SettingRowBlock />
						<SettingRowBlock />
						<Block className="mt-3 rounded-lg" h={140} />
					</div>
					<Loading what="slide settings" />
				</>
			)}
		</div>
	);
}
