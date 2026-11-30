import { AudioLines, Check, Clapperboard, Download, FileBox, FileText, FolderOpen, Image as ImageIcon, Images, Layers, LayoutGrid, LifeBuoy, ListFilter, Package, Palette, PanelLeftClose, Pencil, Plug, Plus, Presentation, Shapes, Share2, Upload, Video as VideoIcon } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PanelDock, PanelEmpty, PanelHeader, PanelSearch, PanelSection, PanelSheet } from '@/components/ui/panel';
import { PanelSearchButton, PanelSearchRow } from '@/components/ui/panel-actions';
import { PillTabs } from '@/components/ui/pill-tabs';
import { Tip } from '@/components/ui/tooltip';
import { notify } from '@/lib/notify';
import { useBreakpoint, useLandscapePhone } from '@/lib/use-breakpoint';
import { cn } from '@/lib/utils';
import type { ClipRow } from '@/playground/narration-store.js';
import type { SingleSlideOptions } from '@/playground/single-slide-render';
import { deckPluginList } from '../../../../lib/core/deck-plugins.mjs';
import { AssetVersionsDialog, type VersionedAsset } from './AssetVersions';
import { AudioShelf } from './AudioShelf';
import { createAgentAssets } from './agent-assets-browser';
import { componentZipName, finishZipName, packBundle, packComponent, packFinish, packTheme, themeZipName, unpackBundle } from './asset-bundle';
import type { BackupBusy } from './BackupRestore';
import { deleteStudioComponent, listStudioComponents, type StudioComponent } from './component-library';
import { DeleteBtn } from './delete-btn';
import { downloadBlob, iosNeedsShareSheet } from './download';
import { generateSwatch } from './finish-generate';
import { deleteStudioFinish, listStudioFinishes, type StudioFinish } from './finish-library';
import type { ImportRefusal } from './import-gate';
import { listAllAssetVersions, pruneOrphanVersions } from './library/asset-history.js';
import { listAssets } from './library/asset-store.js';
import { deckIdsOf, landingAfterSave } from './library-decks';
import { MediaCard } from './MediaCard';
import { decksUsingRecord, removeMediaAlias, updateMediaDetails } from './media-edit';
import { classifyMedia, importVideo, MediaImportError, type PhotoFormat, uniqueName } from './media-import';
import { importPhotoBatch } from './media-import-batch';
import { deleteMedia, LIBRARY_SCOPE, listMedia, MEDIA_REFUSAL_PREFIX, type MediaRecord, namesOf, saveMedia, setMediaScope, visibleMedia } from './media-store';
import { MOTION_PALETTE_STYLE } from './motion/palette-fallback';
import { PhotoFormatDialog } from './PhotoFormatDialog';
import { LIBRARY_HEADER, LIBRARY_KINDS, LIBRARY_OVERFLOW, LIBRARY_SECTIONS, type LibraryFilter, type LibrarySection, libraryIconOnly, sectionFilter, sectionOf } from './panel-shells';
import { deleteStudioPlugin, listStudioPlugins, type StudioPluginRecord } from './plugin-library';
import { formatBytes, REF_DOC_ACCEPT } from './reference-doc';
import { deleteRefDoc, listRefDocs, migrateLegacyRefDocs, type RefDocRecord, refDocBlob, refDocDeckFile, saveRefDoc } from './reference-doc-store';
import { deleteStudioScene, listStudioScenes, type StudioScene } from './scene-library';
import { renderThemeShowcase } from './share-export';
import { listShippedScenes, type ShippedScene, shippedDrawing } from './shipped-scenes';
import { loadDeckList, loadSource, saveCheckpointDurably, saveSource } from './studio-store';
import { deleteStudioTheme, listStudioThemes, type StudioTheme } from './theme-library';

// The detail dialog (and the shadcn parts only it uses) loads the first time a photo is opened, not with the Library: most visits never open one.
// Backup and restore (design §7) loads the first time it is opened, for the same reason.
const BackupRestoreDialog = React.lazy(() => import('./BackupRestoreDialog').then((m) => ({ default: m.BackupRestoreDialog })));
const MediaDetailDialog = React.lazy(() => import('./MediaDetailDialog').then((m) => ({ default: m.MediaDetailDialog })));

// The unified Library — one shelf for every saved theme + component + finish + the
// user's reference docs (#651), with a consistent apply/insert · share · manage flow
// (#54/#56) and zip import/export on the lattice-asset contract (#55). The two deck
// actions (apply a theme, insert a component) delegate to the shell; storage ops
// (delete, import) run here, then `onChanged` refreshes the shell's topbar/insert lists.

type Filter = LibraryFilter;

function download(blob: Blob, filename: string) {
	downloadBlob(filename, blob);
}

// On iOS the Save toast is the confirmation (download.js); a "Shared …" beside it would be a
// second toast claiming a save that still waits on a tap.
function sharedNotice(message: string) {
	if (!iosNeedsShareSheet()) notify(message);
}

// Honest, free date label for a reference-doc card (the record's addedAt).
function fmtDate(ts: number): string {
	try {
		return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
	} catch {
		return '';
	}
}

// The one Import picker names NO `accept`, on every device. iOS maps each `accept` entry to a system file type and
// grays out whatever matches none, and it has no type for `.lattice`, so any list kept a deck out of reach on an
// iPhone (2026-11-20). A device sniff to drop the list only there did not hold on the owner's phone, so there is no
// sniff and no list: the bytes decide where a file goes (`classifyDropped`, then library-deck-ref.ts `routeByBytes`),
// and a file nothing takes is named in the toast. With no `accept`, an iPhone's own sheet still offers Photo Library,
// Take Photo or Video, and Choose Files (owner's iPhone, 2026-11-21).

/** The reference-file extensions the picker accepts, as a lower-cased set. */
const REF_DOC_EXTS = new Set(
	REF_DOC_ACCEPT.split(',').map((e) => e.trim().toLowerCase()).filter((e) => e.startsWith('.')),
);

const extOf = (name: string) => (/\.[a-z0-9]+$/i.exec(name)?.[0] ?? '').toLowerCase();

/** Extensions the deck reader takes and the reference reader does not: the project file, a PowerPoint, a Lattice
 *  webpage and MDX. Each goes through the deck reader (deck-import.ts), which names a file that is no deck (a webpage
 *  Lattice did not export). A `.zip` may be a deck or a package, so its bytes decide (library-deck-ref.ts
 *  `routeByBytes`); a `.md` or `.pdf` stays a reference file that may also open as a deck. */
const DECK_EXTS = new Set(['.lattice', '.pptx', '.html', '.htm', '.mdx']);

/**
 * Split a dropped set into the Library's ingests, plus what none takes.
 *
 * Keyed on EXTENSION, not on the picker that would have been used: dropping is one
 * gesture for every kind, so a `.zip` imports and a `.md` attaches regardless of which
 * filter tab happens to be showing. Exported so the routing is testable without a DOM —
 * the drag wiring around it is verified on the real Studio, but which file goes where
 * is plain logic and belongs in a unit test.
 */
export function classifyDropped(files: File[]): { zips: File[]; decks: File[]; docs: File[]; images: File[]; rejected: File[] } {
	const zips: File[] = [];
	const decks: File[] = [];
	const docs: File[] = [];
	const images: File[] = [];
	const rejected: File[] = [];
	for (const f of files) {
		const ext = extOf(f.name);
		if (ext === '.zip') zips.push(f);
		else if (DECK_EXTS.has(ext)) decks.push(f);
		else if (REF_DOC_EXTS.has(ext)) docs.push(f);
		else if (classifyMedia(f)) images.push(f);
		else rejected.push(f);
	}
	return { zips, decks, docs, images, rejected };
}

/**
 * Where the Library should open after a batch lands: the one place it all belongs, or All when it
 * spans kinds. A package archive goes to Design, a photo to Images, a clip to Videos, a mix of the
 * two to Media, a reference file or a deck to Files. `null` when nothing in the batch can be added.
 */
export function landingFilter(c: { zips: File[]; decks?: File[]; docs: File[]; images: File[] }): LibraryFilter | null {
	const clips = c.images.filter((f) => classifyMedia(f) === 'video').length;
	const photos = c.images.length - clips;
	const kinds: LibraryFilter[] = [];
	if (c.zips.length) kinds.push('design');
	// A deck lands on Decks. A Markdown file lands on Files until it is read: it may be notes (library-decks.ts).
	if (c.decks?.length) kinds.push('deck');
	if (c.docs.length) kinds.push('refdoc');
	if (photos && clips) kinds.push('media');
	else if (photos) kinds.push('image');
	else if (clips) kinds.push('video');
	if (!kinds.length) return null;
	return kinds.length === 1 ? kinds[0] : 'all';
}

/**
 * What to say about files the Library cannot take. Named rather than counted, and
 * capped at three so a stray folder-drop of fifty does not become a wall of toast — a
 * drop that silently does nothing reads as broken, which is the failure this avoids.
 */
export function rejectedMessage(names: string[]): string {
	const shown = names.slice(0, 3).join(', ');
	const rest = names.length > 3 ? ` and ${names.length - 3} more` : '';
	return `Can't add ${shown}${rest} — drop a deck (.lattice, .pptx), a .zip, an image, a video, or ${REF_DOC_ACCEPT}.`;
}

/**
 * What to say about the items inside a bundle that would not import. Sibling of
 * `rejectedMessage` above, and capped for the same reason — except here each
 * refusal carries its OWN reason, so they are named individually rather than
 * joined into one clause. Three lines, then a count: the fourth bad scene in a
 * fifty-item bundle is a number, not a wall.
 */
export function refusedDetail(refused: NonNullable<ImportRefusal>[]): string {
	const shown = refused.slice(0, 3).map((r) => `${r.name} — ${finding(r.why)}`);
	const rest = refused.length > 3 ? [`…and ${refused.length - 3} more.`] : [];
	return [`Refused ${refused.length}:`, ...shown, ...rest].join('\n');
}

/**
 * The gate's messages lead with WHAT was found and follow, after an em dash, with
 * why it is refused and what would be allowed instead. A pill keeps the first half.
 *
 * Measured on the real Studio: carried whole, two refusals filled ten lines — the
 * rationale is the long half and it repeats verbatim per item, so three refusals
 * read as a wall rather than a list. The rationale is not lost, it is just not in a
 * transient pill: it is the same text the gate shows in Fabricate, where a reader
 * can act on it.
 */
function finding(why: string): string {
	const cut = why.indexOf(' — ');
	return (cut === -1 ? why : why.slice(0, cut)).trim().replace(/[.,;]$/, '');
}

// A few representative swatches for a theme card: the picked essentials, or the
// accent as a fallback when a legacy record has none.
function themeSwatches(t: StudioTheme): string[] {
	const e = t.essentials;
	if (e) return Object.values(e).filter((v) => /^#|^oklch|^rgb|^hsl/i.test(v)).slice(0, 10);
	return ['var(--accent)'];
}

// The Library's transport: a docked left column (desktop-Craft) or a PanelSheet
// (compact) — a right sheet at tablet, a bottom sheet on a phone. The inner content
// is identical across all three; `PanelHeader` absorbs the one difference that used
// to need a fork (a bare `h2` when docked vs `SheetTitle` inside the portal).
function LibraryFrame({ docked, open, onOpenChange, dropProps, children }: { docked?: boolean; open: boolean; onOpenChange: (o: boolean) => void; dropProps?: React.HTMLAttributes<HTMLDivElement>; children: React.ReactNode }) {
	// [container-type:inline-size]: the docked column is a size container so its header
	// controls (the Import label, the filter-tab count) collapse on PANE width when it's
	// dragged narrow — the Sheet is viewport-wide, so it doesn't need it.
	//
	// `dropProps` lands on the element that fills the panel in BOTH transports, so a file
	// dropped anywhere in the Library is caught — not only over the card grid. Inside the
	// Sheet that needs its own filling div: PanelSheet owns its root, and a drop target
	// that covers only part of the panel is one an author finds by accident.
	if (docked) return <div data-file-drop="" className="relative flex h-full min-h-0 flex-col [container-type:inline-size]" {...dropProps}>{children}</div>;
	// PanelSheet, not a hand-rolled SheetContent: it is what makes this a bottom sheet
	// on a phone (and keeps the 720px right sheet at tablet) — one framing decision,
	// made once, for every panel the drawer can open (#1211).
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="lg">
			<div data-file-drop="" className="relative flex h-full min-h-0 flex-col" {...dropProps}>{children}</div>
		</PanelSheet>
	);
}

// What each kind in the filter menu is, in plain words, with its glyph. The glyphs are Lucide shapes drawn
// by us, never typed characters (HARD RULE #29).
const KIND_META: Record<string, { icon: React.ReactNode; desc: string }> = {
	design: { icon: <Shapes className="size-3.5" />, desc: 'Themes, components, finishes and motions' },
	theme: { icon: <Palette className="size-3.5" />, desc: 'Color and type for a whole deck' },
	component: { icon: <LayoutGrid className="size-3.5" />, desc: 'Slide layouts you built or imported' },
	finish: { icon: <Layers className="size-3.5" />, desc: 'Textures and layers over a slide' },
	motion: { icon: <Clapperboard className="size-3.5" />, desc: 'Animated drawings' },
	media: { icon: <Images className="size-3.5" />, desc: 'Photos, videos and narration together' },
	image: { icon: <ImageIcon className="size-3.5" />, desc: 'Photos and pictures' },
	video: { icon: <VideoIcon className="size-3.5" />, desc: 'Clips from your camera or files' },
	audio: { icon: <AudioLines className="size-3.5" />, desc: 'Sentences your decks have read aloud' },
};

/** One choosable row of the filter menu. It is a radio in meaning (`menuitemradio` + `aria-checked`) and a
 *  menu item in look, so it matches the Studio's other rich menus. */
function FilterRow({ icon, label, desc, count, on, onPick }: { icon: React.ReactNode; label: string; desc: string; count?: number; on: boolean; onPick: () => void }) {
	return (
		<DropdownMenuItem role="menuitemradio" aria-checked={on} aria-label={count != null ? `${label}, ${count}` : label} onSelect={onPick} className="flex-col items-start gap-0.5">
			<span className="flex w-full items-center gap-2 text-[12.5px] font-semibold text-[var(--text-heading)]">
				<span className="shrink-0 text-muted-foreground">{icon}</span>
				{label}
				{count != null && <span className="ml-auto font-mono text-[10.5px] font-normal text-muted-foreground">{count}</span>}
				{on && <Check className={cn('size-3.5 shrink-0 text-[var(--accent)]', count == null && 'ml-auto')} />}
			</span>
			<span className="pl-[22px] text-[11px] font-normal text-muted-foreground">{desc}</span>
		</DropdownMenuItem>
	);
}

export function Library({ open, onOpenChange, docked, onCollapse, options, activePalette, activeFinish, initialFilter, filterRequest, activeDeckId = null, activeDeckSource, onReplaceSource, onApplyTheme, onApplyFinish, onInsert, onEditTheme, onEditComponent, onEditFinish, onEditMotion, onOpenDeck, onChanged }: {
	open: boolean;
	onOpenChange: (o: boolean) => void;
	/** Desktop-Craft: render as a docked left column (plain div, no Sheet portal). Compact: omit →
	 *  the right-side Sheet. */
	docked?: boolean;
	/** The docked header's collapse (§3d of 2026-11-15-one-side-pane.md): the Studio's own, so the
	 *  rail marks the Library last used and focus returns to the rail, as for every docked pane.
	 *  Without it the collapse closes through `onOpenChange`. */
	onCollapse?: () => void;
	options: SingleSlideOptions;
	activePalette: string;
	activeFinish: string;
	initialFilter?: Filter;
	/** Counts requests for `initialFilter`. A second request for the same filter, after the author moved to another tab, changes nothing else, so this is what brings the tab back. */
	filterRequest?: number;
	/** The deck open in the Studio. Decides which deck-scoped images the Images tab shows and what "This deck" means on add. */
	activeDeckId?: string | null;
	/** The open deck's CURRENT markdown. The "used in N decks" count reads it live, so it follows what is typed beside the panel; every other deck is read from storage when the panel loads. */
	activeDeckSource?: string;
	onApplyTheme: (name: string) => void;
	onApplyFinish: (name: string) => void;
	onInsert: (skeleton: string, name: string) => void;
	/** Reopen a saved asset in Fabricate for editing — one per kind. Optional so a host
	 *  that has no Fabricate mount (there is only one) simply does not show the control.
	 *
	 *  ALL THREE VERSIONED KINDS CARRY ONE. Themes had this alone for two releases, and
	 *  the asymmetry was not a considered scope line: a saved component or finish could
	 *  be made and never reopened, while its record already held everything needed to
	 *  restore the editor (`manifest`/`skeleton`/`css` for a component, `recipe` for a
	 *  finish). Scenes are deliberately still absent — #1678 has to give them a Library
	 *  card first, and half a set of actions on one kind is what this fixes. */
	onEditTheme?: (t: StudioTheme) => void;
	onEditComponent?: (c: StudioComponent) => void;
	onEditFinish?: (f: StudioFinish) => void;
	onEditMotion?: (m: StudioScene) => void;
	/** "Open as deck" on a deck kept as reference: the shell's own deck import (StudioShell `importDeckFile`), the
	 *  path "Import deck…" takes, so a deck opened from here meets the same reader and the same gates. Without it the
	 *  card shows no such action. */
	onOpenDeck?: (file: File) => void;
	onChanged: () => void;
	/** Replace the open deck's markdown (the shell owns it live). Used when a photo's decks are rewritten to its new name. */
	onReplaceSource: (source: string) => void;
}) {
	// A phone docks the search field at the bottom; the docked column and the tablet
	// sheet keep it in the header. Same predicate `PanelSheet` uses to pick its edge.
	const bp = useBreakpoint();
	const landscape = useLandscapePhone();
	const phone = !docked && (bp === 'mobile' || landscape);
	const [themes, setThemes] = React.useState<StudioTheme[]>([]);
	const [components, setComponents] = React.useState<StudioComponent[]>([]);
	const [finishes, setFinishes] = React.useState<StudioFinish[]>([]);
	const [docs, setDocs] = React.useState<RefDocRecord[]>([]);
	const [backupOpen, setBackupOpen] = React.useState(false);
	// Mounted from the first open on (as `dialogWanted` below), so closing it animates out instead of unmounting.
	const [backupWanted, setBackupWanted] = React.useState(false);
	React.useEffect(() => {
		if (backupOpen) setBackupWanted(true);
	}, [backupOpen]);
	// A pack or a restore in flight holds the dialog open: a restore reloads the page when it is done.
	const [backupBusy, setBackupBusy] = React.useState<BackupBusy>(null);
	// The kept files that are decks, listed under Decks rather than Files (library-decks.ts). Set in the same render as `docs`.
	const [deckIds, setDeckIds] = React.useState<Set<string>>(() => new Set());
	const [media, setMedia] = React.useState<MediaRecord[]>([]);
	// Narration clips (vault slice 2b): the Audio kind. Read on their own, so a slow read never holds the shelf.
	const [clips, setClips] = React.useState<ClipRow[]>([]);
	const readClips = React.useCallback(() => {
		void import('@/playground/narration-store.js').then((m) => m.listClips()).then(setClips, () => setClips([]));
	}, []);
	// Where the NEXT add goes. Defaults to the shared shelf: the Library is shared assets,
	// and a deck-only image is the deliberate choice.
	const [addScope, setAddScope] = React.useState<'library' | 'deck'>('library');
	// Every OTHER deck's markdown, read when the panel loads. The open deck's is the live prop below.
	const [otherSources, setOtherSources] = React.useState<string[]>([]);
	const [filter, setFilter] = React.useState<Filter>('all');
	const [query, setQuery] = React.useState('');
	// The pointer surfaces' search is a button until opened (§3d); a phone docks the field at the bottom.
	const [searchOpen, setSearchOpen] = React.useState(false);
	// A live query always shows its field: one typed into the phone's bottom field stays visible when
	// the same sheet flips to a wider layout (a rotation, a foldable), instead of filtering silently.
	const searchShown = searchOpen || query !== '';
	const [sel, setSel] = React.useState<Set<string>>(new Set());
	const [busy, setBusy] = React.useState<string | null>(null);
	const [armed, setArmed] = React.useState<string | null>(null);
	// assetId → how many earlier versions it has. Read as ONE sweep of the history
	// store rather than a query per card, so a shelf of forty assets is one read.
	const [versionCounts, setVersionCounts] = React.useState<Record<string, number>>({});
	const [historyFor, setHistoryFor] = React.useState<VersionedAsset | null>(null);
	const [scenes, setScenes] = React.useState<StudioScene[]>([]);
	// The zip plugins this browser holds (plugin-library.ts). They sit on the shelf beside the assets and are NEVER selectable, shared
	// or exported: a plugin's code stays in this browser, where the person approves it.
	const [plugins, setPlugins] = React.useState<StudioPluginRecord[]>([]);
	// The code-package door loads on the first plugin the Library holds, not with the Library (door.ts, entry.ts).
	const [door, setDoor] = React.useState<typeof import('@/lib/code-packages/door') | null>(null);
	React.useEffect(() => {
		if (plugins.length && !door) void import('@/lib/code-packages/door').then(setDoor);
	}, [plugins.length, door]);
	const [shipped, setShipped] = React.useState<ShippedScene[]>([]);
	// ONE picker for everything. What a file IS decides where it goes (`classifyDropped`), not which
	// button it came through, so a person never has to know the kind before they choose.
	const importRef = React.useRef<HTMLInputElement>(null);
	// Items saved at or after this time wear a ring for a few seconds, so a batch is easy to find.
	const [freshSince, setFreshSince] = React.useState(0);
	const freshTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(() => () => { if (freshTimer.current) clearTimeout(freshTimer.current); }, []);
	function markFresh() {
		setFreshSince(Date.now());
		if (freshTimer.current) clearTimeout(freshTimer.current);
		freshTimer.current = setTimeout(() => setFreshSince(0), 8000);
	}
	const isFresh = (at?: number) => freshSince > 0 && (at ?? 0) >= freshSince;

	// `reload` is a stable callback, so it reads the open deck through a ref rather than closing over a stale id.
	const activeDeckIdRef = React.useRef(activeDeckId);
	activeDeckIdRef.current = activeDeckId;
	// How many decks name each photo is read from the decks' sources, so the count cannot drift from what a
	// deck says. The OPEN deck is excluded here: its source is live (`activeDeckSource`, below).
	const readOtherSources = React.useCallback(() => {
		try {
			setOtherSources(loadDeckList().filter((dk) => dk.id !== activeDeckIdRef.current).map((dk) => loadSource(dk.id) ?? ''));
		} catch {
			setOtherSources([]);
		}
	}, []);
	// The docked Library stays open while the person switches decks: the new deck is then the live one and
	// the old deck a stored one, so the split is re-read, or the new deck is counted twice and the old dropped.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `activeDeckId` is the trigger; the callback reads it through a ref.
	React.useEffect(() => {
		readOtherSources();
	}, [activeDeckId, readOtherSources]);

	const reload = React.useCallback(() => {
		// The shipped motion library rides beside the user's shelf, not in it: it is read-only,
		// never selected, shared or deleted, and it does not count toward `total`.
		listShippedScenes().then(setShipped);
		readClips();
		// Decks are sorted from files before anything paints, so a Markdown deck never shows under Files for a frame first.
		const docsAndDecks = listRefDocs().then(async (d) => ({ d, ids: await deckIdsOf(d) }));
		Promise.all([listStudioThemes(), listStudioComponents(), listStudioFinishes(), docsAndDecks, listStudioScenes(), listMedia(), listStudioPlugins()]).then(([t, c, f, { d, ids }, m, md, pl]) => {
			setThemes(t);
			setComponents(c);
			setFinishes(f);
			setDocs(d);
			setDeckIds(ids);
			setScenes(m);
			setMedia(md);
			setPlugins(pl);
			readOtherSources();
			// Version counts, and the orphan net, in the same pass.
			//
			// `listAssets()` — the RAW store, every kind, one read — and deliberately not the
			// `t`/`c`/`f` lists above. Those three each swallow a throw and return `[]` so a
			// read never breaks the shelf, which is right for rendering and catastrophic for a
			// prune: one transient failure would hand `pruneOrphanVersions` a live set missing
			// a whole kind, and it would permanently delete every version of it. The raw read
			// rejects instead, so the `.catch` below skips the prune entirely.
			//
			// It also has to be every kind rather than the three the Library shows: the prune
			// sweeps the WHOLE history store, so a kind that is versioned but not displayed
			// would be wiped on every Library open. Nothing is versioned but undisplayed today
			// — and `asset-store.js` tells the next change to add `'scene'` to `VERSIONED_KINDS`
			// when scenes get a card, which is exactly that shape.
			//
			// Why prune at all, when `deleteAsset` drops an asset's versions with it: a
			// workspace RESTORE re-saves assets with no id, so a record whose name changed
			// between backup and restore returns under a NEW id and strands its old history on
			// a dead one. An orphan is invisible through the UI and un-deletable, so it only
			// ever accumulates.
			Promise.all([listAllAssetVersions(), listAssets()])
				.then(async ([rows, all]: [{ assetId: string }[], { id: string }[]]) => {
					const live = new Set<string>(all.map((a) => a.id));
					const counts: Record<string, number> = {};
					for (const r of rows) if (live.has(r.assetId)) counts[r.assetId] = (counts[r.assetId] || 0) + 1;
					setVersionCounts(counts);
					if (rows.some((r) => !live.has(r.assetId))) await pruneOrphanVersions(live);
				})
				.catch(() => setVersionCounts({}));
		});
	}, [readOtherSources, readClips]);
	// Load (and refresh) whenever the drawer opens; honor a requested initial tab
	// (the picker's "Manage in Library" link opens straight to Files).
	React.useEffect(() => {
		if (open) {
			reload();
			// On open (and again when the effect re-runs on a deck switch, which is harmless: the rewrite is idempotent): a PDF saved as base64 text before PDFs were written as binary is rewritten as its
			// bytes. A compare-and-swap, so a doc saved over or deleted meanwhile is left alone; a failure keeps
			// the text record, which every build reads.
			void migrateLegacyRefDocs().catch(() => {});
			if (initialFilter) setFilter(initialFilter);
		} else {
			setSel(new Set());
			setArmed(null);
		}
	}, [open, reload, initialFilter]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per request; `open` and `initialFilter` are read, not watched.
	React.useEffect(() => {
		if (open && initialFilter) setFilter(initialFilter);
	}, [filterRequest]);

	const q = query.trim().toLowerCase();
	const inDesign = filter === 'all' || filter === 'design';
	const vThemes = inDesign || filter === 'theme' ? themes.filter((t) => !q || t.label.toLowerCase().includes(q) || t.name.includes(q)) : [];
	const vComponents = inDesign || filter === 'component' ? components.filter((c) => !q || c.name.includes(q) || (c.bucket || '').includes(q)) : [];
	const vFinishes = inDesign || filter === 'finish' ? finishes.filter((f) => !q || f.label.toLowerCase().includes(q) || f.name.includes(q)) : [];
	const vScenes = inDesign || filter === 'motion' ? scenes.filter((m) => !q || m.label.toLowerCase().includes(q) || m.name.includes(q)) : [];
	const pluginTab = filter === 'plugin';
	const vPlugins = filter === 'all' || pluginTab ? plugins.filter((p) => !q || p.title.toLowerCase().includes(q) || p.name.includes(q) || p.fence.includes(q) || (p.kinds ?? []).some((k) => k.name.includes(q))) : [];
	const shownMedia = visibleMedia(media, activeDeckId);
	// Deferred, so typing in the editor never waits on a count of N assets over M decks.
	const liveSource = React.useDeferredValue(activeDeckSource);
	// Decks OTHER than the open one that name each photo: what keeps a shared photo from being kept to one deck.
	const usedElsewhere = React.useMemo(() => Object.fromEntries(media.map((a) => [a.name, decksUsingRecord(a, otherSources)])), [media, otherSources]);
	const mediaUse = React.useMemo(() => {
		const sources = liveSource === undefined ? otherSources : [...otherSources, liveSource];
		return Object.fromEntries(media.map((a) => [a.name, decksUsingRecord(a, sources)]));
	}, [media, otherSources, liveSource]);
	// Media holds photos and clips; Images and Videos narrow it, and "All" shows both.
	const mediaTab = filter === 'media' || filter === 'image' || filter === 'video' || filter === 'audio';
	const audioTab = filter === 'audio';
	const vMedia = filter === 'all' || (mediaTab && !audioTab) ? shownMedia.filter((a) => (filter === 'all' || filter === 'media' || a.kind === (filter === 'video' ? 'video' : 'image')) && (!q || a.name.includes(q) || a.sourceName.toLowerCase().includes(q))) : [];
	const section = sectionOf(filter);
	const kinds = LIBRARY_KINDS[section];
	// A dot on the button while the list is narrowed to one kind.
	const narrowed = !!kinds && filter !== sectionFilter(section);
	const kindCount = (k: LibraryFilter) => ({ design: themes.length + components.length + finishes.length + scenes.length, theme: themes.length, component: components.length, finish: finishes.length, motion: scenes.length, media: shownMedia.length + clips.length, image: shownMedia.length - videoCount, video: videoCount, audio: clips.length } as Partial<Record<LibraryFilter, number>>)[k];
	const mediaWord = filter === 'video' ? 'videos' : filter === 'image' ? 'images' : 'photos or videos';
	const videoCount = shownMedia.filter((a) => a.kind === 'video').length;
	const docMatch = (d: RefDocRecord) => !q || d.name.toLowerCase().includes(q);
	const deckCount = docs.filter((d) => deckIds.has(d.id)).length;
	const decksTab = filter === 'deck';
	const vDecks = filter === 'all' || decksTab ? docs.filter((d) => deckIds.has(d.id) && docMatch(d)) : [];
	const vDocs = filter === 'all' || filter === 'refdoc' ? docs.filter((d) => !deckIds.has(d.id) && docMatch(d)) : [];
	// The shipped scenes show on the Motion tab only. "All" is the user's own shelf, and four
	// read-only cards there would bury what they saved under what they did not.
	const vShipped = filter === 'motion' ? shipped.filter((m) => !q || m.label.toLowerCase().includes(q) || m.name.includes(q)) : [];
	// `scenes` belongs in this sum. Without it a Library holding ONLY motion assets rendered its
	// empty state, which gates the whole card grid — so the shelf the Motion faculty saves to was
	// invisible, and Insert/Edit/Delete with it. That is the exact defect the card was added to close.
	// Plugins count too: a shelf holding only a plugin must not render the empty state (the defect the motion note above closed for scenes).
	const total = themes.length + components.length + finishes.length + docs.length + scenes.length + shownMedia.length + plugins.length;
	// Only the reference files carry a byte size (a theme/component/finish is CSS + a
	// recipe, measured in kilobytes nobody budgets), so the status bar reports the one
	// number a browser-storage shelf can genuinely run out of rather than a made-up total.
	// A plugin is stored as text (its renderer and styles), so its length is its size: the line no longer says "nothing saved yet" beside one.
	// Narration clips count in the status bar (items and bytes), never in `total`, which gates "All"'s empty state: "All" lists
	// no clips, so a shelf of only narration must still say it is empty there.
	const clipBytes = clips.reduce((n, c) => n + c.size, 0);
	const docBytes = docs.reduce((n, d) => n + (d.bytes || 0), 0) + shownMedia.reduce((n, a) => n + (a.bytes || 0), 0) + plugins.reduce((n, p) => n + p.code.length + p.css.length, 0) + clipBytes;
	const shelfItems = total + clips.length;

	const tKey = (t: StudioTheme) => `theme:${t.id}`;
	const cKey = (c: StudioComponent) => `comp:${c.id}`;
	const fKey = (f: StudioFinish) => `finish:${f.id}`;
	const toggle = (k: string) => setSel((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

	// THE DOCKED PANEL IS ALWAYS ONE COLUMN, and that is arithmetic, not a preference.
	//
	// It used to take two on `sm:grid-cols-2` — a VIEWPORT breakpoint — while the docked
	// Library is a 240–420px column that is almost always on a ≥640px screen. So it laid
	// out two 125px cards and every card's action row overflowed its own box by ~110px,
	// painting Share and Delete behind the card edge. Measured at 1440 in the docked
	// panel: a 216px row inside a 105px box, on all three kinds.
	//
	// A container query replaced it, and the FIRST attempt asked `@[31rem]` — which is
	// 496px, above the panel's own drag ceiling (`DOCK.max` is 480 now; the point stands). Right outcome (one
	// column, always) reached by a branch that can never be true, describing a
	// two-column docked state that cannot occur. Two 236px cards plus the 12px gap need
	// 484px and the panel tops out at 480, so the honest statement is the one below: no
	// query, because there is no width at which the answer changes.
	//
	// The Sheet keeps the viewport breakpoint — it really is viewport-wide.
	const cardGrid = cn('grid grid-cols-1 gap-3', !docked && 'sm:grid-cols-2');

	// …and at the panel's MINIMUM width the four-control row still does not fit, so the
	// Share label is the width that gives way.
	//
	// Measured at the old 240px minimum (`DOCK.min` is 280 now): a 216px row in a 185px box — 31px over, on all three
	// kinds. Hiding this one label puts every card at 0. The fourth control is what
	// tipped it (the theme card has carried four since #1850; components and finishes
	// gained a fourth here), so it is this change's to fix rather than note — HARD RULE
	// #18 counts a break your change TIPS a latent fragility into, not only one it
	// authors.
	//
	// The label goes rather than an icon because it is the only text in the row that
	// repeats what its icon already says.
	//
	// 18rem (288px), not the 20rem the Import button uses, and the number is measured
	// rather than borrowed: the binding case is the 240px MINIMUM, where the card is
	// 185px and the row with the label is 216px. The label therefore has to be gone
	// below roughly a 268px container — and the panel's 320px default resolves to a
	// ~270px container, where a 216px row fits inside a 263px card with room to spare.
	// A 20rem threshold cleared the minimum but also hid the label at the DEFAULT width,
	// which is where the panel actually sits. 18rem is the same idiom the status
	// breakdown below already uses, at the width the measurement asks for.
	const shareLabel = cn(docked ? 'hidden @[18rem]:inline' : 'inline');
	// AND THE ARMED DELETE'S WORD, for the same width and a sharper reason.
	//
	// `DeleteBtn` swaps its icon-only button for a wider "Sure?", which at the panel's
	// 240px minimum pushed the row 21-23px past the card. The first fix hid Share while
	// armed to free the width, and that was WORSE than the clip: the confirm then grew
	// onto the coordinates Share had occupied one frame earlier, so a mis-click on Delete
	// followed by a click where Share had just been DELETED THE ASSET. Measured — the
	// element at Share's former centre was the confirm, and one click removed the record
	// and its version history.
	//
	// So nothing moves now. Below 18rem the confirm keeps the idle button's box and drops
	// only its word, which means the row never reflows, no safe control is displaced, and
	// the width problem is gone rather than relocated. The state still reads as armed:
	// the button turns red and its accessible name changes to "Confirm delete <name>".
	const confirmLabel = cn(docked ? 'hidden @[18rem]:inline' : 'inline');

	// A card's metadata line: the facts, then the way into this asset's earlier versions.
	//
	// The version affordance is HERE and not in the action row because that row already
	// carries four controls at 390px and a fifth does not fit. But the line cannot stay a
	// single `truncate` span once it holds a control: `truncate` is `overflow:hidden` on a
	// nowrap line, so on a narrow card the button rendered, reported itself visible, and
	// was UNCLICKABLE — the clipped parent took the pointer events. Caught by driving the
	// real Studio, invisible to every unit test (HARD RULE #23).
	//
	// So the line is a flex row: the facts truncate, the control is `shrink-0` and always
	// reachable. That is also the right priority — a name you can half-read still tells
	// you which card you are on; a button you cannot press tells you nothing.
	const metaLine = (facts: React.ReactNode, asset: VersionedAsset) => {
		const n = versionCounts[asset.id] || 0;
		return (
			<div className="mt-1 flex items-center gap-1 font-mono text-[10.5px] text-muted-foreground">
				<span className="min-w-0 truncate">{facts}</span>
				{n > 0 && (
					<>
						<span aria-hidden="true">·</span>
						<button
							type="button"
							onClick={() => setHistoryFor(asset)}
							aria-label={`Earlier versions of ${asset.label} (${n})`}
							className="shrink-0 whitespace-nowrap font-semibold text-[var(--accent)] underline decoration-dotted underline-offset-2"
						>
							{n} version{n === 1 ? '' : 's'}
						</button>
					</>
				)}
			</div>
		);
	};

	// Reference docs (#651) — download rebuilds the original bytes from the record;
	// delete removes it from the shared library. No bulk-export/share (docs aren't
	// lattice assets), so refdoc cards carry no selection checkbox.
	function downloadDoc(d: RefDocRecord) {
		try {
			// A deck downloads as the file it was: its reference text under `deck.lattice` would be neither.
			if (d.deck) { download(d.deck, d.name); return; }
			const pdfBytes = refDocBlob(d);
			if (d.docKind === 'pdf' && !pdfBytes) { notify('Could not download that doc.'); return; } // don't ship a 0-byte .pdf
			const blob = d.docKind === 'pdf' && pdfBytes ? pdfBytes : new Blob([d.text ?? ''], { type: 'text/plain' });
			download(blob, d.name);
		} catch {
			notify('Could not download that doc.');
		}
	}
	function removeDoc(d: RefDocRecord) {
		deleteRefDoc(d.id).then(() => { reload(); notify(`Deleted ${d.name}.`); });
	}
	// A reference file and a deck share one shelf: a deck lands as its slide text and speaker notes, and keeps its
	// file for "Open as deck" (library-deck-ref.ts). Per FILE, so one broken deck names itself and the rest still land.
	async function addDocFiles(files: File[], decks: File[] = []) {
		if (!files.length && !decks.length) return;
		markFresh();
		setBusy('Adding…');
		let n = 0;
		const notes: string[] = [];
		const failed: string[] = [];
		const saved: RefDocRecord[] = [];
		try {
			const { readDeckReference, readLibraryReference } = await import('./library-deck-ref');
			const one = async (file: File, asDeck: boolean) => {
				try {
					const r = asDeck ? await readDeckReference(file) : await readLibraryReference(file);
					saved.push(await saveRefDoc(r.doc, Date.now(), { deck: r.deck, sourceExact: r.sourceExact }));
					if (r.note) notes.push(r.note);
					n++;
				} catch (e) {
					failed.push(`${file.name}: ${String((e as Error)?.message || 'could not be read')}`);
				}
			};
			for (const file of decks) await one(file, true);
			for (const file of files) await one(file, false);
			reload();
			// What a file IS is known only once it is read (a .md may be a deck, a .pptx may be reference text), so the
			// landing follows what was saved (library-decks.ts `landingAfterSave`).
			if (saved.length) {
				const decks = (await deckIdsOf(saved)).size;
				React.startTransition(() => setFilter((f) => landingAfterSave(f, saved.length, decks)));
			}
			const detail = [...notes, ...failed].join('\n') || undefined;
			if (n) notify(`Added ${n} reference ${n === 1 ? 'file' : 'files'}.`, { description: detail });
			else notify(failed.length === 1 ? failed[0] : 'Could not add those files.', { description: failed.length > 1 ? detail : undefined });
		} catch (e) {
			// The reader itself did not load (a stale tab after a deploy): nothing was added.
			notify(String((e as Error)?.message || 'Could not add that file.'));
		} finally {
			setBusy(null);
		}
	}
	function openDoc(d: RefDocRecord) {
		const file = refDocDeckFile(d);
		if (!file || !onOpenDeck) return;
		onOpenDeck(file);
		// A sheet would sit over the deck that just opened; a docked Library stays where it is.
		if (!docked) onOpenChange(false);
	}

	// Images (engineering/decisions/2026-10-12-library-media-assets.md). Each file is decoded,
	// resized or re-encoded when the plan says so, named from its file name, and saved to the
	// chosen scope. A batch names its files against what is on the shelf AND against each other,
	// so IMG_0042 and IMG_0042 (1) land as img-0042 and img-0042-1 instead of refusing each other.
	// The pick waits in `pendingPhotos` while the person chooses a format (PhotoFormatDialog); only
	// `importPicked` writes anything.
	const [pendingPhotos, setPendingPhotos] = React.useState<File[] | null>(null);
	function addMediaFiles(files: FileList | File[] | null) {
		// COPY THE FILES OUT FIRST, before any await. A FileList is live: in WebKit it is already empty by
		// the time the `await` below returns (measured on real WebKit, where the first version added
		// nothing and said nothing), and the drop path hands over a DataTransfer's list that dies with it.
		const picked = Array.from(files ?? []);
		if (!picked.length) return;
		// Photos wait for the format dialog; a clip is stored as given, so it goes straight in.
		const clips = picked.filter((f) => classifyMedia(f) === 'video');
		const photos = picked.filter((f) => classifyMedia(f) !== 'video');
		if (clips.length) void importClips(clips);
		if (photos.length) setPendingPhotos(photos);
	}
	async function importClips(picked: File[]) {
		const scope = addScope === 'deck' && activeDeckId ? activeDeckId : LIBRARY_SCOPE;
		markFresh();
		setBusy('Adding…');
		const taken = new Set((await listMedia()).map((a) => a.name));
		let n = 0;
		const failed: string[] = [];
		try {
			for (const file of picked) {
				try {
					const rec = await importVideo(file, scope);
					rec.name = uniqueName(rec.name, taken);
					await saveMedia(rec, Date.now());
					taken.add(rec.name);
					n++;
				} catch (e) {
					console.warn('lattice: could not add a video', file.name, e);
					const msg = String((e as Error)?.message ?? '');
					failed.push(e instanceof MediaImportError || msg.startsWith(MEDIA_REFUSAL_PREFIX) ? msg : `${file.name}: could not be added.`);
				}
			}
			reload();
			if (n) void navigator.storage?.persist?.().catch(() => {});
			if (n) notify(`Added ${n} video${n === 1 ? '' : 's'}${scope === LIBRARY_SCOPE ? ' to all decks' : ' to this deck'}.`);
			if (failed.length) notify(failed.slice(0, 2).join(' ') + (failed.length > 2 ? ` (+${failed.length - 2} more)` : ''));
		} finally {
			setBusy(null);
		}
	}
	async function importPicked(picked: File[], format: PhotoFormat) {
		const scope = addScope === 'deck' && activeDeckId ? activeDeckId : LIBRARY_SCOPE;
		markFresh();
		setBusy('Adding…');
		try {
			// The loop is shared with the photo picker (media-import-batch.ts), so both add a photo the same way.
			const { saved, failed, renamed, described } = await importPhotoBatch(picked, scope, format);
			const n = saved.length;
			reload();
			if (n) onChanged(); // the open deck's previews learn of the new photo
			// Browsers may evict a site's storage under pressure (Safari after a week unused); ask to keep it. A refusal changes nothing.
			if (n) void navigator.storage?.persist?.().catch(() => {});
			if (n) notify(`Added ${n} image${n === 1 ? '' : 's'}${scope === LIBRARY_SCOPE ? ' to all decks' : ' to this deck'}.${described ? ` ${described === 1 ? 'It has' : `${described} have`} a description in the file: open ${described === 1 ? 'it' : 'one'} to use it.` : ''}`);
			// A name that was already a photo is never replaced: say which name the new one took, so a deck that
			// still shows the old picture is not a mystery.
			if (renamed.length) notify(`${renamed.slice(0, 2).join('; ')}${renamed.length > 2 ? ` (+${renamed.length - 2} more)` : ''}. Delete the old one first to reuse the name.`);
			if (failed.length) notify(failed.slice(0, 2).join(' ') + (failed.length > 2 ? ` (+${failed.length - 2} more)` : ''));
		} finally {
			setBusy(null);
		}
	}
	function removeMedia(a: MediaRecord) {
		const used = mediaUse[a.name] || 0;
		// A photo a deck names is not deleted on a stray double tap: say what it will cost first.
		if (used > 0 && !window.confirm(`${used} deck${used === 1 ? '' : 's'} use “${a.name}”. Delete it anyway? ${used === 1 ? 'That deck' : 'Those decks'} will show a placeholder.`)) return;
		deleteMedia(a.id)
			.then(() => {
				reload();
				onChanged();
				notify(`Deleted ${a.name}.`);
			})
			.catch(() => notify(`Could not delete ${a.name}. Try again.`));
	}
	// The photo whose detail dialog is open. Held by id and read from `media`, so a save shows at once.
	const [detailId, setDetailId] = React.useState<string | null>(null);
	// The control that opened the detail dialog, so closing it returns keyboard focus there.
	const openerRef = React.useRef<HTMLElement | null>(null);
	const detail = media.find((a) => a.id === detailId) ?? null;
	// Mounted from the first open on and kept, so closing plays its exit and returns focus to the card that opened it.
	const [dialogWanted, setDialogWanted] = React.useState(false);
	React.useEffect(() => {
		if (detail) setDialogWanted(true);
	}, [detail]);
	// The reader of deck markdown (asset-refs.ts) carries the markdown parser, so it loads only when a photo with old names is
	// opened, never with the Library itself. Until it arrives the dialog says it is checking, not that no deck uses the name.
	const [refsModule, setRefsModule] = React.useState<typeof import('./asset-refs') | null>(null);
	// The lazy load can fail (offline, a stale chunk). Then the dialog says so and offers no removal, rather than "checking" forever.
	const [refsFailed, setRefsFailed] = React.useState(false);
	// A failed load is retried the next time a photo is opened.
	// biome-ignore lint/correctness/useExhaustiveDependencies: detailId is the trigger, not a value read
	React.useEffect(() => setRefsFailed(false), [detailId]);
	const needsRefs = !!detail && (detail.aliases?.length ?? 0) > 0;
	React.useEffect(() => {
		if (needsRefs && !refsModule && !refsFailed) void import('./asset-refs').then(setRefsModule, () => setRefsFailed(true));
	}, [needsRefs, refsModule, refsFailed]);
	// Every name and alias on the shelf except the open photo's own: a suggested name is made unique against these before it is applied.
	const detailTaken = React.useMemo(() => new Set(media.filter((a) => a.id !== detail?.id).flatMap(namesOf)), [media, detail?.id]);
	const detailAliasUse = React.useMemo(() => {
		if (!detail || !refsModule) return null;
		const sources = liveSource === undefined ? otherSources : [...otherSources, liveSource];
		return Object.fromEntries((detail.aliases ?? []).map((n) => [n, refsModule.decksUsingOutsideCode(n, sources)]));
	}, [detail, otherSources, liveSource, refsModule]);
	/** Run a metadata change, refresh the shelf and the open deck's previews, and turn a refusal into a line to show. */
	async function changeMedia(run: () => Promise<unknown>): Promise<string | null> {
		try {
			await run();
			reload();
			onChanged();
			return null;
		} catch (e) {
			return String((e as Error)?.message || 'That did not save. Try again.').replace(/^Can't add — /, '');
		}
	}
	/** Rewrite every deck that writes `asset:<alias>` to the photo's current name. Each deck gets a Version history entry
	 *  first, so the change can be undone from there. The open deck goes through the shell (its text is live in the
	 *  editor); every other deck is rewritten in storage. Code samples that mention the name are left as written. */
	async function adoptNewName(a: MediaRecord, alias: string): Promise<string | null> {
		try {
			const { renameAssetRefsOutsideCode } = await import('./asset-refs');
			const stamp = Date.now();
			const label = `Before using asset:${a.name}`;
			let changed = 0;
			let outOfRoom = false;
			for (const dk of loadDeckList()) {
				const isActive = dk.id === activeDeckIdRef.current;
				const src = isActive ? (activeDeckSource ?? loadSource(dk.id)) : loadSource(dk.id);
				if (src == null) continue;
				const next = renameAssetRefsOutsideCode(src, alias, a.name);
				if (next === src) continue;
				// The way back is saved FIRST, and the rewrite waits until it is durable: a deck must not be rewritten on a
				// promise of an undo that was never written (a full quota fails the write after the call returns).
				if (!(await saveCheckpointDurably(dk.id, src, label, stamp))) {
					outOfRoom = true;
					break;
				}
				if (isActive) {
					onReplaceSource(next);
				} else {
					saveSource(dk.id, next);
					if (loadSource(dk.id) !== next) {
						outOfRoom = true;
						break;
					}
				}
				changed++;
			}
			readOtherSources();
			onChanged();
			if (outOfRoom) {
				return `This browser has no room left to save. ${changed ? `${changed} deck${changed === 1 ? ' was' : 's were'} updated; the` : 'No deck was changed; the'} rest still use asset:${alias}, which keeps working. Free some space and try again.`;
			}
			notify(changed ? `Updated ${changed} deck${changed === 1 ? '' : 's'} to asset:${a.name}. The earlier text is in Version history.` : `No deck writes asset:${alias} any more.`);
			return null;
		} catch {
			return 'Could not update the decks. Try again; the old name keeps working in the meantime.';
		}
	}
	/** A draft description for one photo, from the connected model. The model and the budget live in the Architect
	 *  bridge, loaded only now: a Library that never asks for a suggestion never pays for it. */
	async function suggestDescription(a: MediaRecord): Promise<{ text: string; name?: string } | { note: string }> {
		const { suggestPhotoDescription, imageSettings } = await import('./suggest-photo-description');
		const { IMAGE_LOOKS } = await import('./image-look');
		const thumb = await createAgentAssets().thumbnail(a.name, IMAGE_LOOKS[imageSettings().look].edge);
		if (!thumb) return { note: "This photo couldn't be read to describe it." };
		const { deckOutputLang } = await import('./studio-language');
		const r = await suggestPhotoDescription(thumb, activeDeckSource ? deckOutputLang(activeDeckSource) : undefined);
		switch (r.status) {
			case 'ok':
				return { text: r.text, ...(r.name ? { name: r.name } : {}) };
			case 'offline':
				return { note: 'Set an image reader in Workspace › AI to get suggestions (it follows your chat model unless you chose one). Until then you can type them.' };
			case 'novision':
				return { note: "Your image reader can't read images. Choose another in Workspace › AI › Image reader, or type a description." };
			case 'blocked':
				return { note: r.note };
			case 'short':
				return { note: 'The image reader ran out of room before it answered. Try Quick under Image reader in Workspace › AI, or choose another image reader.' };
			default:
				return { note: 'No suggestion came back. Try again, or type one.' };
		}
	}
	function moveMedia(a: MediaRecord, scope: string) {
		setMediaScope(a.id, scope)
			.then(() => {
				reload();
				onChanged();
				notify(scope === LIBRARY_SCOPE ? `${a.name} is now in all decks.` : `${a.name} now belongs to this deck.`);
			})
			.catch(() => notify(`Could not move ${a.name}. Try again.`));
	}

	async function shareTheme(t: StudioTheme) {
		setBusy(`Rendering ${t.label} showcase…`);
		try {
			let pdf: Blob | null = null;
			try { pdf = await renderThemeShowcase(options, t); } catch { pdf = null; } // showcase is best-effort
			download(await packTheme(t, pdf), themeZipName(t));
			if (pdf) sharedNotice(`Shared ${t.label} (with showcase PDF).`);
			else notify(`${iosNeedsShareSheet() ? 'Ready' : 'Shared'}: ${t.label} (showcase skipped — engine busy).`);
		} catch {
			notify('Could not build the theme zip.');
		} finally {
			setBusy(null);
		}
	}
	async function shareComponent(c: StudioComponent) {
		setBusy(`Packing .${c.name}…`);
		try {
			download(await packComponent(c), componentZipName(c));
			sharedNotice(`Shared .${c.name}.`);
		} finally {
			setBusy(null);
		}
	}
	async function shareFinish(f: StudioFinish) {
		setBusy(`Packing ${f.label}…`);
		try {
			download(await packFinish(f), finishZipName(f));
			sharedNotice(`Shared ${f.label}.`);
		} finally {
			setBusy(null);
		}
	}
	async function bulkExport() {
		const selThemes = themes.filter((t) => sel.has(tKey(t)));
		const selComps = components.filter((c) => sel.has(cKey(c)));
		const selFinishes = finishes.filter((f) => sel.has(fKey(f)));
		// `packBundle` has taken scenes since it was written, and `restoreWorkspace` reads them back.
		// Omitting them here meant the motion card's own select checkbox counted toward the footer's
		// "Export N as .zip" and then packed nothing — three motions selected produced a bare return,
		// no download and no error at all.
		const selScenes = scenes.filter((m) => sel.has(`motion:${m.id}`));
		const n = selThemes.length + selComps.length + selFinishes.length + selScenes.length;
		if (n === 0) return;
		// A single selected asset shares as its own zip; a mix becomes a bundle.
		if (n === 1 && selThemes.length === 1) return shareTheme(selThemes[0]);
		if (n === 1 && selComps.length === 1) return shareComponent(selComps[0]);
		if (n === 1 && selFinishes.length === 1) return shareFinish(selFinishes[0]);
		setBusy(`Packing ${n} assets…`);
		try {
			const withPdf = await Promise.all(selThemes.map(async (theme) => ({ theme, showcase: await renderThemeShowcase(options, theme).catch(() => null) })));
			download(await packBundle(withPdf, selComps, selFinishes, selScenes), 'lattice-assets.zip');
			sharedNotice(`Exported ${n} assets as lattice-assets.zip.`);
			setSel(new Set());
		} catch {
			notify('Could not build the bundle.');
		} finally {
			setBusy(null);
		}
	}
	async function importFiles(files: FileList | File[] | null, opts?: { keepFilter?: boolean }) {
		if (!files?.length) return;
		markFresh();
		setBusy('Importing…');
		let nThemes = 0;
		let nComps = 0;
		let nFinishes = 0;
		let nScenes = 0;
		let nPlugins = 0;
		// PER ITEM, not per bundle. The whole three-loop import used to sit in one `try`,
		// so one bad asset skipped every asset after it — and `reload()`/`onChanged()` sat
		// inside that `try` too, so the shelf was not even refreshed for the ones that HAD
		// landed. The result was a silent partial import that the toast denied. Now a
		// refused item is named and the rest still import.
		const refused: ImportRefusal[] = [];
		// Items saved under another name because they took a SHIPPED name
		// (library/reserved-names.ts). Named in the toast: a deck that says the old name
		// now gets the shipped item, so the author needs to know the new one.
		const renamed: string[] = [];
		const notes: string[] = [];
		let failure: string | null = null;
		try {
			for (const f of Array.from(files)) {
				// ONE import funnel for every source of packages — this zip, and the packages a
				// `.lattice` project carries (library/import-parsed.ts): the same CSS gates, the
				// same reserved-name renames, the same refusals.
				const { importParsedBundle } = await import('./library/import-parsed');
				const t = await importParsedBundle(await unpackBundle(f, { plugins: true }));
				nThemes += t.themes;
				nComps += t.components;
				nFinishes += t.finishes;
				nScenes += t.scenes;
				nPlugins += t.plugins;
				refused.push(...t.refused);
				renamed.push(...t.renamed);
				notes.push(...t.notes);
			}
		} catch (e) {
			// Recorded, NOT raised here. The `finally` below speaks unconditionally, and
			// both messages now land on the same status pill — so raising the reason here
			// meant the generic line overwrote it in the same tick and the user was told
			// the file was EMPTY when it was actually corrupt. The reason is the headline
			// instead, composed once below with whatever did land under it.
			failure = String((e as Error)?.message || e);
		} finally {
			// ALWAYS refresh, even on the failure path: whatever did land is on the shelf, and
			// a stale shelf is how a partial import reads as "nothing happened".
			reload();
			onChanged();
			const got = nThemes + nComps + nFinishes + nScenes + nPlugins;
			// ONE message for the whole import. The refusals used to go out in a loop —
			// one toast each — so a bundle carrying four bad scenes raised five pills in
			// a single tick and buried its own success line. The outcome is a headline
			// plus, when anything was refused, the refusals underneath it: same
			// information, one pill, and the success no longer competes with the
			// failures for a slot (`lib/notify.ts`).
			const refusals = refused.filter((r): r is NonNullable<ImportRefusal> => r !== null);
			const renamedLine = renamed.length ? `Renamed because a shipped item uses the name: ${renamed.join(', ')}.` : null;
			const notesLine = notes.length ? `Adjusted on import: ${notes.join('; ')}.` : null;
			const detail = [refusals.length ? refusedDetail(refusals) : null, renamedLine, notesLine].filter(Boolean).join('\n') || undefined;
			// Only what landed: a plugin-only zip used to read "Imported 0 theme(s) + 0 component(s) + 1 plugin(s)".
			const parts = [nThemes && `${nThemes} theme(s)`, nComps && `${nComps} component(s)`, nFinishes && `${nFinishes} finish(es)`, nScenes && `${nScenes} motion(s)`, nPlugins && `${nPlugins} plugin(s)`].filter(Boolean);
			const tally = `Imported ${parts.join(' + ') || '0 items'}${nPlugins ? ' (see the Plugins tab, and Deck settings → Plugins to list it)' : ''}.`;
			// A zip that held only plugins opens on the Plugins pill, where they are; every other import keeps the view it has,
			// and so does a drop that also carried files or images (it already landed on All).
			if (nPlugins && !opts?.keepFilter && !(nThemes + nComps + nFinishes + nScenes)) setFilter('plugin');
			if (failure) {
				// A throw can still leave items on the shelf, so the tally and the refusals
				// go UNDER the reason rather than replacing it.
				const under = [got ? tally : null, detail].filter(Boolean).join('\n');
				notify(`Import failed — ${failure}`, { description: under || undefined });
			} else if (got) notify(tally, { description: detail });
			else if (refusals.length) notify('Nothing could be imported from that file.', { description: detail });
			else notify('Nothing to import from that file.');
			setBusy(null);
		}
	}
	// ── Drop a file on the Library ──────────────────────────────────────────────
	// The Library already had two ingests behind two buttons — a `.zip` of lattice
	// assets and a reference file — and no way to drop either (#1655). Drop routes to
	// the SAME two functions rather than growing a third ingest: `unpackBundle` already
	// normalizes a component skeleton's line endings on the way in
	// (SANCTIONED_EOL_BOUNDARIES), and `readReferenceDoc` already owns the size/kind
	// rules. A second parser here would be a second set of both. A deck is not a third
	// parser either: the deck importer reads it (library-deck-ref.ts), and it lands as a
	// reference file beside the others.
	//
	// The kind is decided by EXTENSION first, not by the picker that would have been used:
	// dropping is one gesture for every kind, so a `.zip` imports and a `.md` attaches
	// regardless of which filter tab happens to be showing. A `.zip` and an unknown
	// extension are then read: a zip holding a deck is a deck. Anything else is named in
	// the toast rather than silently ignored — a drop that does nothing reads as broken.
	async function acceptDropped(files: File[]) {
		const byName = classifyDropped(files);
		const { docs, images } = byName;
		let { zips, decks, rejected } = byName;
		// A `.zip` is a deck or a package, and a file with an extension nothing takes may be a deck that lost its name:
		// the bytes decide (library-deck-ref.ts). Loaded only when such a file is in the batch.
		if (zips.length || rejected.length) {
			try {
				const { routeByBytes } = await import('./library-deck-ref');
				const settled = await routeByBytes({ zips, rejected });
				zips = settled.zips;
				decks = [...decks, ...settled.decks];
				rejected = settled.rejected;
			} catch {
				// The reader did not load: the extension's answer stands, as it did before bytes were read.
			}
		}
		const picked = { zips, decks, docs, images, rejected };
		// Take the person to what they just added, before the slow part starts. A mixed batch lands on All,
		// where the newest items sort first.
		const target = landingFilter(picked);
		if (target) {
			setQuery('');
			React.startTransition(() => setFilter(target));
		}
		if (zips.length) await importFiles(zips, { keepFilter: docs.length + decks.length + images.length > 0 });
		if (docs.length || decks.length) await addDocFiles(docs, decks);
		if (images.length) addMediaFiles(images);
		if (rejected.length) notify(rejectedMessage(rejected.map((f) => f.name)));
	}
	// A counter, not a boolean: `dragleave` fires every time the pointer crosses into a
	// CHILD element, so a boolean flickers the overlay off while the pointer is still
	// plainly inside the panel.
	const dragDepth = React.useRef(0);
	const [dragging, setDragging] = React.useState(false);
	const dropProps: React.HTMLAttributes<HTMLDivElement> = {
		onDragEnter: (e) => {
			if (!e.dataTransfer?.types?.includes('Files')) return;
			dragDepth.current += 1;
			setDragging(true);
		},
		onDragOver: (e) => {
			if (!e.dataTransfer?.types?.includes('Files')) return;
			e.preventDefault(); // without this the browser refuses the drop and opens the file instead
			e.dataTransfer.dropEffect = 'copy';
		},
		onDragLeave: () => {
			dragDepth.current = Math.max(0, dragDepth.current - 1);
			if (dragDepth.current === 0) setDragging(false);
		},
		onDrop: (e) => {
			if (!e.dataTransfer?.files?.length) return;
			e.preventDefault();
			dragDepth.current = 0;
			setDragging(false);
			void acceptDropped(Array.from(e.dataTransfer.files));
		},
	};

	function removeTheme(t: StudioTheme) {
		deleteStudioTheme(t.id).then(() => { reload(); onChanged(); notify(`Deleted ${t.label}.`); });
	}
	function removeComponent(c: StudioComponent) {
		deleteStudioComponent(c.id).then(() => { reload(); onChanged(); notify(`Deleted .${c.name}.`); });
	}
	function removeFinish(f: StudioFinish) {
		deleteStudioFinish(f.id).then(() => { reload(); onChanged(); notify(`Deleted ${f.label}.`); });
	}
	// Closes the retired faculty's actual defect: `deleteStudioScene` shipped with ZERO callers, so a
	// saved scene could not be seen, edited, deleted or placed from any UI — a shelf with no door.
	function removePlugin(p: StudioPluginRecord) {
		// Through the shell (`onChanged` re-reads its plugin list), so the lint vocabulary and the code door forget it too. Its approval stays in this
		// browser, pinned to code that is gone.
		deleteStudioPlugin(p.id).then(() => { reload(); onChanged(); notify(`Removed ${p.title}.`); });
	}
	function removeScene(m: StudioScene) {
		deleteStudioScene(m.id).then(() => { reload(); onChanged(); notify(`Deleted ${m.label}.`); });
	}
	// LOADED ON THE CLICK, not with the route. Insert is a user gesture, and everything the skeleton
	// reaches — the slide writer and the instancing that gives each copy its own ids — is dead weight
	// for the many sessions that open the Library and never place a motion. The Studio route's eager
	// budget had 0.2KB of headroom with this imported at the top; deferring it measured 638.6KB →
	// 637.9KB, so the headroom is 0.9KB rather than 0.2KB.
	async function insertScene(m: StudioScene) {
		// A scene the RETIRED Motion tab saved carries a spec and no `art` — it authored a built scene,
		// not a drawing. Inserting it wrote a heading over an empty poster and reported success, which
		// is the silent-wrongness class this faculty exists to avoid. Edit already refuses honestly.
		if (!m.art) {
			notify(`“${m.label}” was saved by the old Motion tab and has no drawing, so there is nothing to place. Open it in Fabricate to bring one.`);
			return;
		}
		const { slideSkeleton } = await import('./motion/skeleton');
		const md = slideSkeleton({ label: m.label, description: m.description, art: m.art, spec: m.spec });
		onInsert(md, m.name);
		onOpenChange(false);
		notify(`Inserted “${m.label}”.`);
	}
	// A shipped scene inserts through the same writer. A `built` scene has no line-art, so its
	// still is the drawing: `reinstance` leaves unstamped markup alone and `labelArt` names it.
	async function insertShipped(m: ShippedScene) {
		const art = shippedDrawing(m);
		if (!art) return;
		const { slideSkeleton } = await import('./motion/skeleton');
		onInsert(slideSkeleton({ label: m.label, description: m.description, art, spec: m.spec }), m.name);
		onOpenChange(false);
		notify(`Inserted “${m.label}”.`);
	}

	const selCount = sel.size;

	// The search. On a PHONE the field docks at the BOTTOM (above the keyboard, beside the thumb that
	// types it): in the header it once wrapped to a row of its own and made this header 125px against
	// every other panel's 56px. On the docked column and the tablet sheet it follows the panes' one
	// pattern (§3d of 2026-11-15-one-side-pane.md): a search button in the header that opens the field
	// in a row under it, focused, with Escape closing and clearing it. It used to sit open in the header,
	// the one pane whose search did, and at the dock's 280px minimum it squeezed the title.
	const closeSearch = () => {
		setQuery('');
		setSearchOpen(false);
	};
	const searchField = (
		<PanelSearch
			value={query}
			onChange={setQuery}
			onClear={() => setQuery('')}
			placeholder={LIBRARY_HEADER.searchPlaceholder}
			label="Search library"
		/>
	);

	const headerControls = (
		<>
			{phone || searchShown ? null : <PanelSearchButton label="Search library" onClick={() => setSearchOpen(true)} />}
					{/* Backup and Restore, the escape hatch, one tap from where your things are kept (design §7). The same
					    controls as Workspace settings (BackupRestore.tsx), in a Dialog. */}
					<Tip label="Back up or restore your whole workspace"><Button variant="outline" size="icon-sm" className="shrink-0" onClick={() => setBackupOpen(true)} aria-label="Backup and restore"><LifeBuoy className="size-3.5" /></Button></Tip>
					{/* ONE import, the same on every tab. The kind of file decides where it goes; the person only
					    chooses files. No `accept` (a list grays out a `.lattice` on iOS; see `classifyDropped`) and no
					    `capture` (a `capture` skips the choice and opens the camera). */}
					<Tip label="Import files, photos, decks or a package (.zip)"><Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => importRef.current?.click()} aria-label="Import files"><Upload className="size-3.5" /><span className={cn('hidden', docked ? '@[20rem]:inline' : 'sm:inline')}>Import</span></Button></Tip>
					<input
						ref={importRef}
						type="file"
						data-testid="library-import-input"
						multiple
						hidden
						onChange={(e) => {
							// Copied out and cleared FIRST: a FileList is live and WebKit empties it across an await.
							const picked = Array.from(e.target.files ?? []);
							e.target.value = '';
							if (picked.length) void acceptDropped(picked);
						}}
					/>
		</>
	);

	// ONE header for both transports. `PanelHeader` already resolves the docked-vs-sheet
	// difference internally (a bare `h2` when docked, `SheetTitle` inside the portal), so
	// the two hand-rolled variants this replaces were the fork the primitive exists to
	// prevent — and the reason this panel's close was the Sheet's own 16px X rather than
	// the 44px one every other panel now gets on a phone (#1211).
	const header = (
		<PanelHeader
			icon={LIBRARY_HEADER.icon}
			title={LIBRARY_HEADER.title}
			actions={headerControls}
			fluidActions
			onClose={docked ? (onCollapse ?? (() => onOpenChange(false))) : undefined}
			closeLabel={docked ? 'Collapse Library' : 'Close'}
			collapse={<PanelLeftClose className="size-[18px]" />}
		/>
	);

	// A package that arrived from outside. Nothing is shown for one made here: a record saved before this
	// field existed cannot be told apart, so the Library never claims "made here".
	const importedTag = (origin?: string) => origin === 'imported' ? <span className="rounded-full border border-border bg-[var(--bg-alt)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-muted-foreground">Imported</span> : null;

	const renderTheme = (t: StudioTheme) => {
			const k = tKey(t);
			const active = t.name === activePalette;
			return (
				<div key={k} className={cn('relative overflow-hidden rounded-xl border bg-card', sel.has(k) ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : isFresh(t.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
					<button type="button" aria-label={`Select ${t.label}`} aria-pressed={sel.has(k)} onClick={() => toggle(k)} className={cn('absolute left-2.5 top-2.5 z-10 grid size-[18px] place-items-center rounded-md border bg-background', sel.has(k) ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border')}>{sel.has(k) && <Check className="size-3" />}</button>
					{/* biome-ignore lint/suspicious/noArrayIndexKey: a fixed positional color ramp — the index IS the swatch identity */}
					<div className="flex h-[88px] w-full">{themeSwatches(t).map((c, i) => <span key={`${k}-${i}`} className="flex-1" style={{ background: c }} />)}</div>
					<div className="p-2.5">
						<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><span className="truncate">{t.label}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--accent)]">Theme</span>{importedTag(t.origin)}{active && <span className="ml-auto font-mono text-[9px] uppercase text-[var(--accent)]">Active</span>}</div>
						{metaLine(<>{t.name} · {t.essentials ? `${Object.keys(t.essentials).length} essentials` : 'theme'} · AA</>, { id: t.id, label: t.label })}
						<div className="mt-2.5 flex items-center gap-1.5">
							<button type="button" onClick={() => { onApplyTheme(t.name); notify(`Applied ${t.label}.`); }} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)]"><Check className="size-3.5" />Apply</button>
							{/* Icon-only, like Share: the row is already tight at mobile. This is
							    the ONLY way back into a saved theme — Fabricate had no seed at all,
							    so a theme could be made and never reopened. */}
							{onEditTheme && <button type="button" onClick={() => { onEditTheme(t); onOpenChange(false); }} aria-label={`Edit ${t.label}`} className="flex items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground"><Pencil className="size-3.5" /></button>}
							<button type="button" disabled={!!busy} onClick={() => shareTheme(t)} aria-label={`Share ${t.label}`} className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground disabled:opacity-50"><Share2 className="size-3.5" /><span className={shareLabel}>Share</span></button>
							<DeleteBtn labelClass={confirmLabel} armed={armed === k} onArm={() => setArmed(k)} onConfirm={() => { setArmed(null); removeTheme(t); }} onCancel={() => setArmed(null)} label={t.label} />
						</div>
					</div>
				</div>
			);
			};

	const renderComponent = (c: StudioComponent) => {
			const k = cKey(c);
			return (
				<div key={k} className={cn('relative overflow-hidden rounded-xl border bg-card', sel.has(k) ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : isFresh(c.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
					<button type="button" aria-label={`Select .${c.name}`} aria-pressed={sel.has(k)} onClick={() => toggle(k)} className={cn('absolute left-2.5 top-2.5 z-10 grid size-[18px] place-items-center rounded-md border bg-background', sel.has(k) ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border')}>{sel.has(k) && <Check className="size-3" />}</button>
					<div className="grid h-[88px] w-full place-content-center bg-[repeating-linear-gradient(45deg,var(--bg-alt),var(--bg-alt)_8px,var(--bg)_8px,var(--bg)_16px)]"><span className="rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-[12px] font-semibold text-[var(--accent)] shadow-sm">.{c.name}</span></div>
					<div className="p-2.5">
						<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><span className="truncate">.{c.name}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--text-muted)_30%,transparent)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--text-muted)]">Component</span>{importedTag(c.origin)}</div>
						{metaLine(<>{c.bucket || 'local'} · scoped · palette-blind</>, { id: c.id, label: `.${c.name}` })}
						<div className="mt-2.5 flex items-center gap-1.5">
							<button type="button" onClick={() => { onInsert(c.skeleton, c.name); notify(`Inserted .${c.name}.`); }} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)]"><Plus className="size-3.5" />Insert</button>
							{/* Icon-only and in the same slot as the theme card's, so the row reads
							    the same way whichever kind you are looking at. Four controls is what
							    the theme card already ships at 390px; this is the fourth, not a fifth. */}
							{onEditComponent && <button type="button" onClick={() => { onEditComponent(c); onOpenChange(false); }} aria-label={`Edit .${c.name}`} className="flex items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground"><Pencil className="size-3.5" /></button>}
							<button type="button" disabled={!!busy} onClick={() => shareComponent(c)} aria-label={`Share .${c.name}`} className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground disabled:opacity-50"><Share2 className="size-3.5" /><span className={shareLabel}>Share</span></button>
							<DeleteBtn labelClass={confirmLabel} armed={armed === k} onArm={() => setArmed(k)} onConfirm={() => { setArmed(null); removeComponent(c); }} onCancel={() => setArmed(null)} label={`.${c.name}`} />
						</div>
					</div>
				</div>
			);
			};

	const renderFinish = (f: StudioFinish) => {
			const k = fKey(f);
			// The deck names a saved finish by its prefixed token `finish-<slug>`
			// (bare slug accepted too, for back-compat).
			const active = activeFinish === `finish-${f.name}` || activeFinish === f.name;
			const sw = generateSwatch(f.recipe);
			return (
				<div key={k} className={cn('relative overflow-hidden rounded-xl border bg-card', sel.has(k) ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : isFresh(f.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
					<button type="button" aria-label={`Select ${f.label}`} aria-pressed={sel.has(k)} onClick={() => toggle(k)} className={cn('absolute left-2.5 top-2.5 z-10 grid size-[18px] place-items-center rounded-md border bg-background', sel.has(k) ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border')}>{sel.has(k) && <Check className="size-3" />}</button>
					<div className="h-[88px] w-full bg-[var(--bg)]" style={{ backgroundImage: sw.background, backgroundSize: sw.backgroundSize }} />
					<div className="p-2.5">
						<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><span className="truncate">{f.label}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--accent)]">Finish</span>{importedTag(f.origin)}{active && <span className="ml-auto font-mono text-[9px] uppercase text-[var(--accent)]">Active</span>}</div>
						{metaLine(<>{f.name} · layered · palette-blind</>, { id: f.id, label: f.label })}
						<div className="mt-2.5 flex items-center gap-1.5">
							<button type="button" onClick={() => { onApplyFinish(f.name); notify(`Applied ${f.label}.`); }} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)]"><Check className="size-3.5" />Apply</button>
							{onEditFinish && <button type="button" onClick={() => { onEditFinish(f); onOpenChange(false); }} aria-label={`Edit ${f.label}`} className="flex items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground"><Pencil className="size-3.5" /></button>}
							<button type="button" disabled={!!busy} onClick={() => shareFinish(f)} aria-label={`Share ${f.label}`} className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground disabled:opacity-50"><Share2 className="size-3.5" /><span className={shareLabel}>Share</span></button>
							<DeleteBtn labelClass={confirmLabel} armed={armed === k} onArm={() => setArmed(k)} onConfirm={() => { setArmed(null); removeFinish(f); }} onCancel={() => setArmed(null)} label={f.label} />
						</div>
					</div>
				</div>
			);
			};

	const renderScene = (m: StudioScene) => {
			const k = `motion:${m.id}`;
			const beats = new Set((m.spec.source === 'svg' ? m.spec.elements : []).flatMap((el) => (el.motion ?? []).map((mo) => (mo as { at?: number }).at ?? 0))).size;
			const partCount = m.spec.source === 'svg' ? m.spec.elements.length : 0;
			return (
				<div key={k} className={cn('relative overflow-hidden rounded-xl border bg-card', sel.has(k) ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : isFresh(m.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
					<button type="button" aria-label={`Select ${m.label}`} aria-pressed={sel.has(k)} onClick={() => toggle(k)} className={cn('absolute left-2.5 top-2.5 z-10 grid size-[18px] place-items-center rounded-md border bg-background', sel.has(k) ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border')}>{sel.has(k) && <Check className="size-3" />}</button>
					{/* The thumbnail is the drawing itself. It is already sanitized twice over — intake ran
					    `sanitizeSlideHtml` before it was ever stored, and `saveStudioScene` re-runs it at the
					    store boundary on EVERY write (HARD RULE #22), so no path can put raw markup here. */}
					{/* biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized TWICE before it can reach here — svg-intake runs sanitizeSlideHtml before the art is ever held, and saveStudioScene re-runs it at the store boundary on every write (HARD RULE #22), so no path can put raw markup on this shelf. */}
					<div className="grid h-[88px] w-full place-items-center overflow-hidden bg-[var(--bg)] p-2 [&>svg]:max-h-full [&>svg]:max-w-full" aria-hidden style={MOTION_PALETTE_STYLE} dangerouslySetInnerHTML={{ __html: m.art ?? '' }} />
					<div className="p-2.5">
						<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><span className="truncate">{m.label}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--accent)]">Motion</span>{importedTag(m.origin)}</div>
						{metaLine(m.art ? <>{m.name} · {partCount} part{partCount === 1 ? '' : 's'} · {beats} beat{beats === 1 ? '' : 's'}</> : <>{m.name} · no drawing — saved by the old Motion tab</>, { id: m.id, label: m.label })}
						<div className="mt-2.5 flex items-center gap-1.5">
							<button type="button" onClick={() => insertScene(m)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)]"><Plus className="size-3.5" />Insert</button>
							{onEditMotion && <button type="button" onClick={() => { onEditMotion(m); onOpenChange(false); }} aria-label={`Edit ${m.label}`} className="flex items-center justify-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground"><Pencil className="size-3.5" /></button>}
							<DeleteBtn labelClass={confirmLabel} armed={armed === k} onArm={() => setArmed(k)} onConfirm={() => { setArmed(null); removeScene(m); }} onCancel={() => setArmed(null)} label={m.label} />
						</div>
					</div>
				</div>
			);
			};

	// A zip plugin: manage-only, like a reference file. No select box and no Share, so no gesture here can put its code in a bundle.
	const renderPlugin = (p: StudioPluginRecord) => {
		const k = `plugin:${p.id}`;
		const draws = [...(p.fence ? [`\`\`\`${p.fence}`] : []), ...(p.kinds ?? []).map((kind) => `@${kind.name}{…}`)];
		const known = door?.studioPlugins().get(p.name);
		const approved = !!door && !!known && door.isPluginApproved(known);
		const listed = activeDeckSource !== undefined && deckPluginList(activeDeckSource).includes(p.name);
		return (
			<div key={k} data-library-plugin={p.name} className={cn('relative overflow-hidden rounded-xl border bg-card', isFresh(p.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
				<div className="grid h-[88px] w-full place-content-center bg-[var(--accent-soft)]"><span className="grid size-11 place-items-center rounded-xl border border-border bg-card text-[var(--accent)]"><Plug className="size-5" /></span></div>
				<div className="p-2.5">
					<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><Plug className="size-3.5 shrink-0 text-[var(--accent)]" /><span className="truncate">{p.title}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--accent)]">Plugin</span></div>
					<div className="mt-1 flex min-w-0 flex-wrap gap-1">
						{draws.map((d) => <code key={d} className="rounded bg-muted px-1 py-px font-mono text-[10.5px] text-muted-foreground">{d}</code>)}
					</div>
					<div className={cn('mt-1.5 text-[11px] font-semibold', approved ? 'text-[var(--accent)]' : 'text-muted-foreground')}>{approved ? 'Approved in this browser' : 'Not approved yet'}{listed ? ' · In this deck' : ''}</div>
					<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{approved ? (listed ? 'Drawn in this deck.' : <>Add <code className="font-mono text-[10.5px]">{p.name}</code> to a deck's <code className="font-mono text-[10.5px]">plugins:</code> list to use it.</>) : listed ? 'Tap Approve in the notice above the preview.' : <>It asks when a deck uses it: list <code className="font-mono text-[10.5px]">{p.name}</code> in a deck's <code className="font-mono text-[10.5px]">plugins:</code>, then Approve.</>}</p>
					<div className="mt-2.5 flex items-center gap-1.5">
						<span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted-foreground">{p.name}</span>
						<DeleteBtn labelClass={confirmLabel} armed={armed === k} onArm={() => setArmed(k)} onConfirm={() => { setArmed(null); removePlugin(p); }} onCancel={() => setArmed(null)} label={p.title} />
					</div>
				</div>
			</div>
		);
	};

	const renderMedia = (a: MediaRecord) => (
			<MediaCard key={`media:${a.id}`} m={a} fresh={isFresh(a.addedAt)} activeDeckId={activeDeckId} usedIn={mediaUse[a.name] || 0} usedElsewhere={usedElsewhere[a.name] || 0} armed={armed === `media:${a.id}`} confirmLabel={confirmLabel} onArm={() => setArmed(`media:${a.id}`)} onCancel={() => setArmed(null)} onDelete={() => { setArmed(null); removeMedia(a); }} onScope={(s) => moveMedia(a, s)} onOpen={(opener) => { openerRef.current = opener; setDetailId(a.id); }} />
	);

	const renderDoc = (d: RefDocRecord) => (
			// Reference doc — manage-only card (no select/share; docs aren't lattice assets).
			<div key={`refdoc:${d.id}`} className={cn('relative overflow-hidden rounded-xl border bg-card', isFresh(d.addedAt) ? 'border-[var(--accent)]' : 'border-border')}>
				<div className="grid h-[88px] w-full place-content-center bg-[var(--accent-soft)]"><span className="grid size-11 place-items-center rounded-xl border border-border bg-card font-mono text-[11px] font-bold text-[var(--accent)]">{d.deck ? 'DECK' : d.docKind === 'pdf' ? 'PDF' : (/\.([a-z0-9]+)$/i.exec(d.name)?.[1] || 'txt').slice(0, 4).toUpperCase()}</span></div>
				<div className="p-2.5">
					<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><FileText className="size-3.5 shrink-0 text-[var(--accent)]" /><span className="truncate">{d.name}</span><span className="rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-[var(--accent)]">{deckIds.has(d.id) ? 'Deck' : 'File'}</span></div>
					<div className="mt-1 truncate font-mono text-[10.5px] text-muted-foreground">{d.deck ? 'deck · text' : d.docKind === 'pdf' ? 'pdf' : 'text'} · {formatBytes(d.bytes)} · added {fmtDate(d.addedAt)}</div>
					{(d.deck || (d.sourceExact && d.docKind === 'text')) && onOpenDeck && (
						<button type="button" onClick={() => openDoc(d)} aria-label={`Open ${d.name} as a deck`} className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)]"><FolderOpen className="size-3.5" />Open as deck</button>
					)}
					<div className="mt-2.5 flex items-center gap-1.5">
						<button type="button" onClick={() => downloadDoc(d)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-card py-1.5 text-[11.5px] font-semibold text-foreground"><Download className="size-3.5" />Download</button>
						<DeleteBtn labelClass={confirmLabel} armed={armed === `refdoc:${d.id}`} onArm={() => setArmed(`refdoc:${d.id}`)} onConfirm={() => { setArmed(null); removeDoc(d); }} onCancel={() => setArmed(null)} label={d.name} />
					</div>
				</div>
			</div>
	);

	// ONE list, newest first, whatever the kind. Grouping by kind put a fresh import wherever its kind
	// happened to sit, so a person who just added something had to hunt for it. `sort` is stable, so
	// items saved in the same instant keep the order below. DOM order is the visual order: no CSS `order`,
	// so keyboard and screen-reader order match what is on screen.
	const rows: Array<{ at: number; node: React.ReactNode }> = [
		...vThemes.map((t) => ({ at: t.addedAt ?? 0, node: renderTheme(t) })),
		...vComponents.map((c) => ({ at: c.addedAt ?? 0, node: renderComponent(c) })),
		...vFinishes.map((f) => ({ at: f.addedAt ?? 0, node: renderFinish(f) })),
		...vScenes.map((m) => ({ at: m.addedAt ?? 0, node: renderScene(m) })),
		...vMedia.map((a) => ({ at: a.addedAt, node: renderMedia(a) })),
		...vDecks.map((d) => ({ at: d.addedAt, node: renderDoc(d) })),
		...vDocs.map((d) => ({ at: d.addedAt, node: renderDoc(d) })),
		...vPlugins.map((p) => ({ at: p.addedAt ?? 0, node: renderPlugin(p) })),
	];
	rows.sort((a, b) => b.at - a.at);

	return (
		<LibraryFrame docked={docked} open={open} onOpenChange={onOpenChange} dropProps={dropProps}>
			{header}
			{!phone && searchShown && (
				<div className="border-b border-border bg-card px-4 py-2">
					<PanelSearchRow query={query} onQueryChange={setQuery} onClose={closeSearch} placeholder={LIBRARY_HEADER.searchPlaceholder} label="Search library" size="sm" />
				</div>
			)}

				<div className="flex items-center gap-2 border-b border-border bg-card px-4 py-2.5">
					{/* `PillTabs`, not a hand-rolled segmented track. This forked the shared
					    primitive: same job (pick one section of the panel), different shape, and
					    — because it was `aria-pressed` buttons rather than a `role="tablist"` —
					    no roving tabindex and no arrow-key movement, which Settings, Workspace and
					    the slide drawer all have. It also WRAPS now instead of scrolling sideways,
					    so a narrow pane no longer hides filters behind a horizontal scroller
					    nested in the panel's vertical one. (HARD RULE #15 — reuse.) */}
					<PillTabs
						className="min-w-0 flex-1"
						ariaLabel="Library sections"
						// Five pills no longer fit one row in the docked panel at the roomy size, and the last one wrapped alone.
						dense={docked}
						iconOnly={libraryIconOnly(docked, phone)}
						renderHint={(label, tab) => <Tip label={label}>{tab}</Tip>}
						// One row, always: beside the kinds button (Design, Media) six pills outgrow a narrow dock or a 320px phone,
						// and a lone pill wrapping to a second row is the jank the icons exist to remove. Plugins folds first.
						overflow={LIBRARY_OVERFLOW}
						value={sectionOf(filter)}
						onValueChange={(v) => React.startTransition(() => setFilter(sectionFilter(v as LibrarySection)))}
						tabs={LIBRARY_SECTIONS}
					/>
					{/* ONE row. What used to be a second row of kinds (and a third for where new media goes) lives in
					    this menu, and the menu follows the section: Design offers its four kinds, Media offers photos,
					    videos and where new media goes, All and Files have nothing to narrow so show no button. */}
					{kinds ? (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button variant="outline" size="icon-sm" className="relative shrink-0" aria-label="Filter">
									<ListFilter className="size-4" />
									{narrowed && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-[var(--accent)]" />}
								</Button>
							</DropdownMenuTrigger>
							{/* The same shape as the reader-view picker: a muted heading, an icon and a bold label with a
							    line of plain words under it, and the chosen row ticked in the accent. The count sits at the
							    right so a person sees what a kind holds before choosing it. */}
							<DropdownMenuContent align="end" className="w-64">
								<DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Show</DropdownMenuLabel>
								{kinds.map((k) => (
									<FilterRow key={k.value} icon={KIND_META[k.value].icon} label={k.label} desc={KIND_META[k.value].desc} count={kindCount(k.value)} on={filter === k.value} onPick={() => React.startTransition(() => setFilter(k.value))} />
								))}
								{mediaTab && activeDeckId && (
									<>
										<DropdownMenuSeparator />
										<DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Add new media to</DropdownMenuLabel>
										<FilterRow icon={<Images className="size-3.5" />} label="All decks" desc="Shared: any deck can use it" on={addScope === 'library'} onPick={() => setAddScope('library')} />
										<FilterRow icon={<FileText className="size-3.5" />} label="This deck" desc="Kept to the deck you have open" on={addScope === 'deck'} onPick={() => setAddScope('deck')} />
									</>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					) : (
						// The button's place, held on every section: a row whose room changed with the section refolded its pills
						// under the tap that picked one (at 320px, tapping Media folded Media into "More").
						<span aria-hidden className="size-8 shrink-0" />
					)}
					{/* The count MOVED to the status bar at the foot of the panel (#1655). It sat
					    here competing with the filters for the same row, which is why it had to
					    hide on a narrow pane and on a phone at all — five pills need ~340px, and
					    at 390px the count stole just enough that "Files" clipped mid-word and sat
					    flush against "0 total" (#1211). A status bar has the row to itself, so the
					    count is legible at every width instead of disappearing at the two where a
					    shelf is hardest to read. */}
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto p-4 overscroll-contain [touch-action:pan-y] min-w-0">
					{total === 0 && vShipped.length === 0 && !mediaTab && !pluginTab && !decksTab && filter !== 'refdoc' ? (
						/* `PanelEmpty`, not a hand-rolled centered block — one zero-state grammar
						   across every drawer, the same way there is one header. */
						<div className="grid h-full place-items-center">
							{/* A zip import can take a few seconds (the plugin sandbox starts); an empty shelf that says nothing reads as a failed import. */}
							<PanelEmpty icon={<FileBox />} title={busy ?? 'No saved assets yet'}>
								{busy ? 'This can take a few seconds.' : <>Fabricate a theme or a component, or <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => importRef.current?.click()}>import files, photos or a package</button>.</>}
							</PanelEmpty>
						</div>
					) : (
						<>
						{pluginTab && vPlugins.length === 0 && (
							<div className="grid place-items-center py-10">
								<PanelEmpty icon={<Plug />} title={q ? 'No plugins match' : 'No plugins yet'}>
									{q ? 'Try a different search.' : <>A plugin is a zip that draws a fence or an <code className="font-mono">@kind{'{…}'}</code> span in a sandbox. <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => importRef.current?.click()}>Import a plugin zip</button>; it stays in this browser until you approve it.</>}
								</PanelEmpty>
							</div>
						)}
						{decksTab && vDecks.length === 0 && (
							<div className="grid place-items-center py-10">
								<PanelEmpty icon={<Presentation />} title={q ? 'No decks match' : 'No decks kept yet'}>
									{q ? 'Try a different search.' : <>A deck kept here opens again later: a .lattice, a PowerPoint, a Lattice PDF or a Markdown deck. <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => importRef.current?.click()}>Import one</button> or drop it on this panel.</>}
								</PanelEmpty>
							</div>
						)}
						{filter === 'refdoc' && vDocs.length === 0 && (
							<div className="grid place-items-center py-10">
								<PanelEmpty icon={<FileText />} title={q ? 'No files match' : 'No files yet'}>
									{q ? 'Try a different search.' : <>A file kept here (a PDF, a Markdown or text file) can ground the chat. <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => importRef.current?.click()}>Add one</button> or drop it on this panel.</>}
								</PanelEmpty>
							</div>
						)}
						{mediaTab && !audioTab && vMedia.length === 0 && (
							<div className="grid place-items-center py-10">
								<PanelEmpty icon={<FileBox />} title={q ? `No ${mediaWord} match` : `No ${mediaWord} yet`}>
									{q ? 'Try a different search.' : <>Import {mediaWord} from your camera roll, camera or files, or <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => importRef.current?.click()}>choose some</button>. Drop them on this panel too.{filter !== 'image' ? ' A clip you send in the chat lands here too.' : ''}</>}
								</PanelEmpty>
							</div>
						)}
						{audioTab ? (
							<AudioShelf
								clips={clips}
								query={q}
								confirmLabel={confirmLabel}
								load={(key) => import('@/playground/narration-store.js').then((m) => m.getClip(key))}
								onDelete={(key) => {
									setClips((cs) => cs.filter((c) => c.key !== key));
									void import('@/playground/narration-store.js').then((m) => m.deleteClip(key)).finally(readClips);
								}}
							/>
						) : (
							<div className={cardGrid}>
								{rows.map((r) => r.node)}
							</div>
						)}
						{vShipped.length > 0 && (
							// SHIPPED WITH LATTICE — the motion packages in lib/motion/ (portable-packages §5).
							// Insert-only: a shipped package is read-only, so it has no select box, no Share
							// (`lattice packages export` is its exporter) and no Delete.
							<PanelSection label="Shipped with Lattice" className={cn(vScenes.length > 0 && 'pt-5')}>
								<div className={cardGrid}>
									{vShipped.map((m) => {
										const drawing = shippedDrawing(m);
										const facts = m.spec.source === 'svg'
											? (() => {
												const beats = new Set(m.spec.elements.flatMap((el) => (el.motion ?? []).map((mo) => (mo as { at?: number }).at ?? 0))).size;
												const parts = m.spec.elements.length;
												return `${m.name} · ${parts} part${parts === 1 ? '' : 's'} · ${beats} beat${beats === 1 ? '' : 's'}`;
											})()
											: `${m.name} · 3D · loops`;
										return (
											<div key={`shipped-motion:${m.name}`} className="relative overflow-hidden rounded-xl border border-border bg-card">
												{/* MOTION_PALETTE_STYLE: the Studio document has no `--cat-N-mark` ramp, so without it every stroke painted from the ramp drops out of the thumbnail (motion/palette-fallback.ts). */}
												{/* biome-ignore lint/security/noDangerouslySetInnerHtml: listShippedScenes runs every drawing through sanitizeSceneAssets (sanitizeSlideHtml + the remote-reference strip) before it reaches state, the same guard a saved scene passes (HARD RULE #22). */}
												<div className="grid h-[88px] w-full place-items-center overflow-hidden bg-[var(--bg)] p-2 [&>svg]:max-h-full [&>svg]:max-w-full" aria-hidden style={MOTION_PALETTE_STYLE} dangerouslySetInnerHTML={{ __html: drawing ?? '' }} />
												<div className="p-2.5">
													<div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text-heading)]"><span className="truncate">{m.label}</span><span className="rounded-full border border-border bg-[var(--bg-alt)] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-muted-foreground">Shipped</span></div>
													<div className="mt-1 truncate font-mono text-[10.5px] text-muted-foreground">{facts}</div>
													<div className="mt-2.5 flex items-center gap-1.5">
														<button type="button" disabled={!drawing} onClick={() => insertShipped(m)} aria-label={`Insert ${m.label}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--accent-soft)] py-1.5 text-[11.5px] font-semibold text-[var(--accent)] disabled:opacity-50"><Plus className="size-3.5" />Insert</button>
													</div>
												</div>
											</div>
										);
									})}
								</div>
							</PanelSection>
						)}
						</>
					)}
				</div>

				{busy && <div className="border-t border-border bg-[var(--accent-soft)] px-4 py-2 text-[12px] font-semibold text-[var(--accent)]">{busy}</div>}
				{selCount > 0 && !busy && (
					<div className="flex items-center gap-2 border-t border-border bg-[color-mix(in_srgb,var(--accent)_7%,var(--bg-alt))] px-4 py-2.5">
						<Button size="sm" className="gap-1.5" onClick={bulkExport}><Package className="size-4" />Export {selCount} as .zip</Button>
						<button type="button" className="ml-auto text-[12px] font-semibold text-[var(--accent)]" onClick={() => setSel(new Set())}>Clear selection</button>
					</div>
				)}
				{/* The status bar — what the shelf HOLDS, always visible, at every width. The
				    breakdown is what "N total" could never say from inside the filter row: which
				    kinds you actually have, and how much disk the files are using (the one number
				    a browser-storage shelf can genuinely run out of). Both are read off the same
				    loaded lists, so the bar cannot disagree with the cards above it. */}
				<div className="flex items-center gap-2 border-t border-border bg-card px-4 py-1.5 font-mono text-[11px] text-muted-foreground">
					<span className="shrink-0 font-semibold text-foreground">{shelfItems} {shelfItems === 1 ? 'item' : 'items'}</span>
					<span className={cn('min-w-0 truncate', docked ? 'hidden @[18rem]:inline' : 'hidden xs:inline')}>
						{[
							themes.length && `${themes.length} theme${themes.length === 1 ? '' : 's'}`,
							components.length && `${components.length} component${components.length === 1 ? '' : 's'}`,
							finishes.length && `${finishes.length} finish${finishes.length === 1 ? '' : 'es'}`,
							shownMedia.length - videoCount && `${shownMedia.length - videoCount} image${shownMedia.length - videoCount === 1 ? '' : 's'}`,
							videoCount && `${videoCount} video${videoCount === 1 ? '' : 's'}`,
							deckCount && `${deckCount} deck${deckCount === 1 ? '' : 's'}`,
							docs.length - deckCount && `${docs.length - deckCount} file${docs.length - deckCount === 1 ? '' : 's'}`,
							plugins.length && `${plugins.length} plugin${plugins.length === 1 ? '' : 's'}`,
							clips.length && `${clips.length} spoken sentence${clips.length === 1 ? '' : 's'}`,
						].filter(Boolean).join(' · ') || 'nothing saved yet'}
					</span>
					<span className="ml-auto shrink-0 whitespace-nowrap">
						{selCount > 0 ? `${selCount} selected` : docBytes > 0 ? formatBytes(docBytes) : ''}
					</span>
				</div>
			{/* Phone: the search field docks here, above the keyboard. */}
			{phone && <PanelDock>{searchField}</PanelDock>}
			{/* The drop target, made visible only while something is over it. `pointer-events-
			    none` is load-bearing: an overlay that swallows pointer events takes the
			    `dragleave` with it, so the panel never learns the drag ended and the overlay
			    sticks. The real handlers are on the frame; this is only the sign. */}
			{dragging && (
				<div className="pointer-events-none absolute inset-2 z-50 grid place-items-center rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,var(--bg-alt))]">
					<div className="flex flex-col items-center gap-2 text-center">
						<Upload className="size-7 text-[var(--accent)]" />
						<div className="text-[13px] font-bold text-[var(--text-heading)]">Drop to add</div>
						<div className="font-mono text-[10.5px] text-muted-foreground">a lattice-asset .zip, a photo or video, or {REF_DOC_ACCEPT}</div>
					</div>
				</div>
			)}
			{/* Mounted inside the frame so it shares the Library's lifecycle, but rendered by
			    Dialog into the TOP LAYER, so it sits above the panel in both transports rather
			    than inside the sheet that would otherwise own the dismiss gesture. */}
			{dialogWanted && (
			<React.Suspense fallback={null}>
			<MediaDetailDialog
				m={detail}
				open={!!detail}
				onOpenChange={(o) => { if (!o) setDetailId(null); }}
				usedIn={detail ? mediaUse[detail.name] || 0 : 0}
				aliasUse={detailAliasUse}
				aliasUseFailed={refsFailed}
				takenNames={detailTaken}
				onSave={(c) => changeMedia(() => updateMediaDetails(detail?.id as string, c))}
				onRemoveAlias={(al) => changeMedia(() => removeMediaAlias(detail?.id as string, al))}
				onUseNewName={(al) => adoptNewName(detail as MediaRecord, al)}
				onSuggest={() => suggestDescription(detail as MediaRecord)}
				returnFocusTo={() => openerRef.current}
			/>
			</React.Suspense>
			)}
			<AssetVersionsDialog
				asset={historyFor}
				open={!!historyFor}
				onOpenChange={(o) => { if (!o) setHistoryFor(null); }}
				onRestored={() => { reload(); onChanged(); }}
			/>
			{backupWanted && (
				<React.Suspense fallback={null}>
					<BackupRestoreDialog open={backupOpen} onOpenChange={setBackupOpen} busy={backupBusy} onBusyChange={setBackupBusy} />
				</React.Suspense>
			)}
			<PhotoFormatDialog
				files={pendingPhotos}
				onCancel={() => setPendingPhotos(null)}
				onConfirm={(format) => {
					const picked = pendingPhotos;
					setPendingPhotos(null);
					if (picked) void importPicked(picked, format);
				}}
			/>
		</LibraryFrame>
	);
}
