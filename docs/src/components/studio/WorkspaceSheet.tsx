import { Archive, BookOpen, Cpu, Database, Download, ExternalLink, FileBox, FolderTree, Image as ImageIcon, KeyRound, Languages, LifeBuoy, MessageSquareText, MonitorDown, MousePointer2, Palette, PencilLine, PencilRuler, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, TriangleAlert, Type, Volume2, Zap } from 'lucide-react';
import * as React from 'react';
import { orSupportsCache } from '@/components/studio/ai/or-cache.js';
import { fmtPrice, fmtTokens, fmtUSD } from '@/components/studio/ai/or-catalog.js';
import { readCachingEnabled, readDedupEnabled, readSpendByUse, writeCachingEnabled, writeDedupEnabled } from '@/components/studio/ai/spend.js';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PanelDrillBack, PanelHeader, PanelSheet } from '@/components/ui/panel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { clearCrashReports, collectCrashReports, crashReportStats, OPEN_CRASH_REPORT_EVENT, startCrashSentinel, stopCrashSentinel } from '@/lib/crash-sentinel';
import { OVERRIDE_KEY } from '@/lib/device-tier-keys';
import { formatErrorLog } from '@/lib/error-log';
import { readChatSelection } from '@/lib/model-selection.js';
import { notify } from '@/lib/notify';
import { useIsPhone } from '@/lib/use-breakpoint';
import { cn } from '@/lib/utils';
import { FIDELITY_OVERLAY_AVAILABLE, fidelityOverlayEnabled, onFidelityOverlayEnabledChange, setFidelityOverlayEnabled } from '@/playground/fidelity-overlay-prefs';
import { cheapestVoiceEnabled, DEFAULT_BITRATE_KBPS, lookaheadPref, MAX_PARALLEL, narrationBitrate, narrationCacheEnabled, pacePref, parallelPref, setCheapestVoiceEnabled, setLookaheadPref, setNarrationBitrate, setNarrationCacheEnabled, setPacePref, setParallelPref } from '@/playground/narration-prefs.js';
import { onPerfOverlayEnabledChange, PERF_OVERLAY_AVAILABLE, perfOverlayEnabled, setPerfOverlayEnabled } from '@/playground/perf-overlay-prefs';
import { onReadAloudOverlayEnabledChange, READALOUD_OVERLAY_AVAILABLE, readAloudOverlayEnabled, setReadAloudOverlayEnabled } from '@/playground/readaloud-overlay-prefs';
import { onStorageOverlayEnabledChange, STORAGE_OVERLAY_AVAILABLE, setStorageOverlayEnabled, storageOverlayEnabled } from '@/playground/storage-overlay-prefs';
import { onSystemOverlayEnabledChange, SYSTEM_OVERLAY_AVAILABLE, setSystemOverlayEnabled, systemOverlayEnabled } from '@/playground/system-overlay-prefs';
import { onToursEnabledChange, setToursEnabled, toursEnabled } from '@/playground/tour-prefs.js';
import { onViewportDebugEnabledChange, setViewportDebugEnabled, VIEWPORT_DEBUG_AVAILABLE, viewportDebugEnabled } from '@/playground/viewport-debug-prefs';
import { onVizOverlayEnabledChange, setVizOverlayEnabled, VIZ_OVERLAY_AVAILABLE, vizOverlayEnabled } from '@/playground/viz-overlay-prefs';
import { ChatModelSection, ImageReaderSection, ProvidersSection, VoiceModelSection } from './AiModelSections';
import { OtherProviders } from './ApiKeyPanel';
import { disconnectAllProviders, } from './api-key';
import { packBundle } from './asset-bundle';
import { type BackupBusy, BackupRestore } from './BackupRestore';
import { DeleteBtn } from './delete-btn';
import { saveReportsItself } from './download';
import { clearDecksAndTheirPhotos, clearDownloadedModels, clearEverything, clearLibraryAssets, clearNarrationAudio, clearSiteCache, fmtBytes, type GovernanceStats, loadGovernanceStats } from './governance';
import { LensIcon } from './icons';
import { CAN_INSTALL_EVENT, type InstallState, installState, promptInstall } from './install-app';
import { KEY_PROVIDER_INFO } from './key-providers';
import { LanguageSelect } from './LanguageSelect';
import { useViewKey } from './live/follow-bus';
import { describeLocalUse } from './local-quota';
import { connectOpenRouter, mastroSpend, setBudget, useMastroStatus } from './mastro';
import { AI_MODELS_LEAD, AI_USED_BY, SETTINGS_SECTION_EVENT, SETTINGS_SECTIONS, SettingsFrame, type SettingsSectionId, SettingsSectionTitle, WORKSPACE_HEADER, WorkspaceGroupLabel, WorkspaceSelectionLabel } from './panel-shells';
import { listStoredScenes } from './scene-library';
import { askedSettingsSection, clearAskedSettingsSection, firstSettingsSection, storedCloudKeys } from './settings-map';
import { driveConnected, storedHereLine } from './storage-copy';
import { languageFor } from './studio-language';
import {
	type HandleStyle,
	loadInstructions,
	loadOnDeviceInstructions,
	loadSettings,
	ON_DEVICE_INSTRUCTIONS_MAX,
	type PdfPages,
	type PdfWriter,
	type Posture,
	type StandingOverflowMarker,
	saveInstructions,
	saveOnDeviceInstructions,
	saveSettings,
	truncateCodePoints,
} from './studio-store';
import { type SavedTheme, themeSelectGroups } from './ThemePicker';
import { VersionGroup } from './VersionGroup';
import { downloadBlob } from './workspace-backup-meta';


const pct = (used: number, total: number) => (total > 0 ? Math.min(100, Math.max(0, (used / total) * 100)) : 0);

// Settings — "your setup", distinct from the deck Inspector's "deck-wide". A sidebar of
// sections grouped by what a person is trying to do (engineering/decisions/
// 2026-12-12-studio-settings-ia.md): AI first, OpenRouter at its head; then the Studio itself,
// present and export, your data, help, and Advanced last. On a phone the list opens one section.
// The map and the frame live in panel-shells.tsx, shared with the loading frame. Every control
// below keeps its behavior and its stored key; only where it lives changed.
// Was a hand-rolled mono-11px-uppercase row — one of four near-identical subhead
// treatments across the drawers. Now a thin shim over `PanelSection`'s head so this
// surface shares the one grammar; kept as a named component because ~20 call sites
// pass `{icon}` + children rather than a `label` string.
const GroupLabel = WorkspaceGroupLabel;


// A single Data-tab row — one storage category, its stat line, and the same
// two-tap DeleteBtn the Library uses (HARD RULE #15: one delete affordance,
// not a bespoke one per surface).
function GovRow({ icon, title, description, stat, armed, busy, onArm, onConfirm, onCancel, action }: { icon: React.ReactNode; title: string; description: string; stat?: string; armed: boolean; busy: boolean; onArm: () => void; onConfirm: () => void; onCancel: () => void; action?: React.ReactNode }) {
	return (
		<div className="flex items-start gap-3 rounded-xl border border-border bg-card p-3">
			<span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">{icon}</span>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<div className="text-[13px] font-semibold text-[var(--text-heading)]">{title}</div>
				<p className="text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
				{stat && <div className="pt-0.5 font-mono text-[11px] text-muted-foreground">{stat}</div>}
			</div>
			<div className="flex shrink-0 items-center gap-1 pt-0.5">
				{!busy && !armed && action}
				{busy ? <span className="px-1 text-[11px] text-muted-foreground">…</span> : <DeleteBtn armed={armed} onArm={onArm} onConfirm={onConfirm} onCancel={onCancel} label={title} />}
			</div>
		</div>
	);
}

// The two on-canvas placement-handle styles Settings › Editing offers (mirrors the finish
// designer's CanvasHandles): a familiar grab-knob, or a precise see-through reticle.
// The three posture stops, as a WORKSPACE preference — which surface the Studio
// opens on. Previously the boot stop was only ever DERIVED (first visit → Read)
// and then silently pinned by the first use of the dial, so there was no way to
// state a preference (#1286). Order matches the posture dial, quietest first.
const POSTURE_CHOICES: { value: Posture; title: string; blurb: string; icon: React.ReactNode }[] = [
	{ value: 'read', title: 'Read', icon: <BookOpen className="size-4" />, blurb: 'The deck, full-bleed — no editor. For reviewing and presenting.' },
	{ value: 'write', title: 'Write', icon: <PencilLine className="size-4" />, blurb: 'Editor beside the preview. The default — enough to work, none of the extra chrome.' },
	{ value: 'craft', title: 'Craft', icon: <PencilRuler className="size-4" />, blurb: 'The full surface — panels, activity bar, every tool docked.' },
];

const HANDLE_CHOICES: { value: HandleStyle; title: string; blurb: string }[] = [
	{ value: 'knob', title: 'Familiar', blurb: 'A grab-handle knob — obviously draggable' },
	{ value: 'reticle', title: 'Precision', blurb: 'A see-through crosshair for exact placement' },
];

// The two Share → PDF page-image formats Settings › Export offers. PNG is the
// lossless default; JPEG trades exactness for size on the decks where that trade
// pays — a call that belongs to the user, so it's a preference.
//
// This used to read "about 2× faster export and several-times-smaller files", and
// both halves stopped being true when the PNG path stopped round-tripping through
// jsPDF (2026-09-13). Measured on the same 18-page deck, same machine: PNG 4.6 s /
// 3.3 MB against JPEG 4.8 s / 7.4 MB — the flat color and hard type of a slide
// deck is what PNG compresses well and JPEG does not. JPEG still wins on a
// photo-heavy deck, which is the case it is offered for.
const PDF_WRITER_CHOICES: { value: PdfWriter; title: string; blurb: string }[] = [
	{ value: 'text', title: 'Text & vectors', blurb: 'Real text, sharp at any zoom, small and fast to open — the default' },
	{ value: 'photo', title: 'Photo per page', blurb: 'One picture per slide, with copyable text underneath' },
];

const PDF_PAGE_CHOICES: { value: PdfPages; title: string; blurb: string }[] = [
	{ value: 'png', title: 'Lossless', blurb: 'PNG pages — pixel-perfect, the default' },
	{ value: 'jpeg', title: 'Photographic', blurb: 'JPEG pages — smaller when slides are mostly photos' },
];

// Who the overflow marker speaks to in a bundle you export. A clipped slide is
// always marked here — this is the tone, not whether.
//
// "No marker" is deliberately ABSENT. It is available per export (the Share → Marp
// bundle step), never as a standing default: a persistent silence nobody can see is
// the failure this setting exists to prevent, and a workspace preference would apply
// it to every future export with nothing to notice it by.
const OVERFLOW_MARKER_CHOICES: { value: StandingOverflowMarker; title: string; blurb: string }[] = [
	{ value: 'reader', title: 'For the reader', blurb: 'A calm "Content clipped" tag — the default' },
	{ value: 'author', title: 'For me', blurb: 'The full editing signal: red ring, "Fix Me" tags' },
];

// A miniature of each handle style for the picker card (accent-toned).
function HandlePreview({ kind }: { kind: HandleStyle }) {
	if (kind === 'knob') {
		return (
			<span className="grid size-8 place-items-center">
				<span
					className="size-5 rounded-full border-[1.5px] shadow-[0_2px_6px_rgba(4,10,22,.4)]"
					style={{ background: 'radial-gradient(circle at 34% 30%, color-mix(in srgb, var(--accent) 26%, #fff) 0%, var(--accent) 60%, color-mix(in srgb, var(--accent) 72%, #000) 100%)', borderColor: 'color-mix(in srgb, var(--accent) 80%, #fff 10%)' }}
				/>
			</span>
		);
	}
	return (
		<span className="grid size-8 place-items-center">
			<span className="relative size-6 rounded-full border-[1.5px]" style={{ borderColor: 'var(--accent)' }}>
				<span className="absolute top-1/2 left-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: 'var(--accent)' }} />
				<span className="absolute left-1/2 -top-1 h-1.5 w-[1.5px] -translate-x-1/2" style={{ background: 'var(--accent)' }} />
				<span className="absolute left-1/2 -bottom-1 h-1.5 w-[1.5px] -translate-x-1/2" style={{ background: 'var(--accent)' }} />
				<span className="absolute top-1/2 -left-1 h-[1.5px] w-1.5 -translate-y-1/2" style={{ background: 'var(--accent)' }} />
				<span className="absolute top-1/2 -right-1 h-[1.5px] w-1.5 -translate-y-1/2" style={{ background: 'var(--accent)' }} />
			</span>
		</span>
	);
}

/** What the Appearance section reads and writes; the Studio owns the theme and the mode. */
export type SettingsAppearance = { palette: string; mode: string; saved: SavedTheme[]; onPalette: (name: string) => void; onMode: () => void };

export function WorkspaceSheet({
	open,
	onOpenChange,
	appearance,
	onOpenShortcuts,
	onOpenFeedback,
}: {
	open: boolean;
	onOpenChange: (v: boolean) => void;
	appearance?: SettingsAppearance;
	onOpenShortcuts?: () => void;
	onOpenFeedback?: () => void;
}) {
	const phone = useIsPhone();
	// Where an open starts: the section a caller asked for (`openSettingsSection`), else OpenRouter
	// until a cloud route is connected, else Models. Decided WHILE RENDERING, not in an effect, so the
	// first frame already shows it (the loading frame picks the same way, so nothing moves on load).
	// On a phone the list is the first screen unless a section was asked for; off a phone the phone
	// section tracks the open one, so narrowing the window keeps you where you are.
	const startAt = (): [SettingsSectionId, SettingsSectionId | null] => {
		const asked = askedSettingsSection();
		const at = asked ?? firstSettingsSection(readChatSelection().source === 'device');
		return [at, phone && !asked ? null : at];
	};
	const [section, setSection] = React.useState<SettingsSectionId>(() => startAt()[0]);
	const [phoneSection, setPhoneSection] = React.useState<SettingsSectionId | null>(() => startAt()[1]);
	const [wasOpen, setWasOpen] = React.useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) {
			const [at, onPhone] = startAt();
			setSection(at);
			setPhoneSection(onPhone);
		}
	}
	// The ask is spent once it has been shown.
	React.useEffect(() => {
		if (open) clearAskedSettingsSection();
	}, [open]);
	// An ask made while the sheet is open moves it there.
	React.useEffect(() => {
		const onAsk = (e: Event) => {
			const id = (e as CustomEvent<SettingsSectionId>).detail;
			clearAskedSettingsSection();
			if (!SETTINGS_SECTIONS.some((s) => s.id === id)) return;
			setSection(id);
			setPhoneSection(id);
		};
		addEventListener(SETTINGS_SECTION_EVENT, onAsk);
		return () => removeEventListener(SETTINGS_SECTION_EVENT, onAsk);
	}, []);
	// Live: others see that Settings is open, and which section. Never the values, and never moved here (it holds this person's own keys and data).
	useViewKey('setupTab', open ? section : null);
	const [dedup, setDedup] = React.useState(true);
	React.useEffect(() => { setDedup(readDedupEnabled()); }, []);
	const [caching, setCaching] = React.useState(true);
	React.useEffect(() => { setCaching(readCachingEnabled()); }, []);
	const [tours, setTours] = React.useState(true);
	React.useEffect(() => {
		setTours(toursEnabled());
		const off = onToursEnabledChange(setTours);
		return () => {
			off();
		};
	}, []);

	// Performance overlay — wired to the shared cross-surface pref (SSOT), NOT a
	// StudioSettings field: one flag governs the Studio and the Playground alike,
	// and the ?perf URL param writes the same thing. Subscribe so the
	// switch tracks a flip made elsewhere (the × on the overlay, ?perf).
	const [perfOverlay, setPerfOverlay] = React.useState(false);
	React.useEffect(() => {
		setPerfOverlay(perfOverlayEnabled());
		const off = onPerfOverlayEnabledChange(setPerfOverlay);
		return () => {
			off();
		};
	}, []);
	// Read-aloud diagnostics overlay — same shared-pref pattern as the perf overlay;
	// the `?readaloud-debug=1` URL param writes the same flag.
	const [readAloudOverlay, setReadAloudOverlay] = React.useState(false);
	React.useEffect(() => {
		setReadAloudOverlay(readAloudOverlayEnabled());
		return onReadAloudOverlayEnabledChange(setReadAloudOverlay);
	}, []);
	// Viz diagnostics overlay — same shared-pref pattern; the `?viz` URL param and
	// the overlay's own × write the same flag.
	const [vizOverlay, setVizOverlay] = React.useState(false);
	React.useEffect(() => {
		setVizOverlay(vizOverlayEnabled());
		return onVizOverlayEnabledChange(setVizOverlay);
	}, []);
	// Preview-fidelity overlay — same shared-pref pattern; the `?fidelity` URL param and
	// the overlay's own × write the same flag.
	const [fidelityOverlay, setFidelityOverlay] = React.useState(false);
	React.useEffect(() => {
		setFidelityOverlay(fidelityOverlayEnabled());
		return onFidelityOverlayEnabledChange(setFidelityOverlay);
	}, []);
	// Crash reports — a switch (off by default, see StudioSettings.crashReports)
	// plus the standing way into a report and the way to forget them. Recounted
	// each time the panel opens, because the shell can discard one while it is
	// closed.
	const [crashCount, setCrashCount] = React.useState(0);
	const [crashArmed, setCrashArmed] = React.useState(false);
	// Whether the sentinel records at all. OFF by default — see StudioSettings.
	const [crashOn, setCrashOn] = React.useState(() => loadSettings().crashReports);
	// Stored records, which is NOT the same number as reportable ones: a record can
	// be on disk and not yet eligible to report (the staleness window). The clear
	// control keys off THIS, so a record can never be present-but-unclearable.
	const [crashStored, setCrashStored] = React.useState(0);
	React.useEffect(() => {
		if (!open) return;
		setCrashCount(collectCrashReports(Date.now()).length);
		setCrashStored(crashReportStats().count);
		// RE-READ THE SWITCH, don't trust mount state. Another tab can have turned it
		// off since this component mounted, and the sheet is long-lived — showing a
		// stale ON over a recorder that is stopped is a lie about a privacy control.
		setCrashOn(loadSettings().crashReports);
		setCrashArmed(false); // never re-open mid-confirmation
	}, [open]);
	// Viewport-debug overlay — same shared-pref pattern; the `?vvdebug` URL param and
	// the overlay's own × write the same flag.
	const [viewportDebug, setViewportDebug] = React.useState(false);
	React.useEffect(() => {
		setViewportDebug(viewportDebugEnabled());
		return onViewportDebugEnabledChange(setViewportDebug);
	}, []);
	// Storage overlay — same shared-pref pattern; the `?storage` URL param and the
	// overlay's own close button write the same flag.
	const [storageOverlay, setStorageOverlay] = React.useState(false);
	// Present narration prefs (narration-prefs.js). Read on open rather than at mount so a
	// change made in another tab is reflected when the sheet is next opened.
	const [lookahead, setLookaheadState] = React.useState<string>('auto');
	const [narrationCache, setNarrationCacheState] = React.useState(true);
	const [cheapestVoice, setCheapestVoiceState] = React.useState(false);
	const [narrationBitrateState, setNarrationBitrateState] = React.useState(DEFAULT_BITRATE_KBPS);
	const [pace, setPaceState] = React.useState('natural');
	const [parallel, setParallelState] = React.useState<string>('auto');
	React.useEffect(() => {
		if (!open) return;
		setLookaheadState(String(lookaheadPref()));
		setNarrationCacheState(narrationCacheEnabled());
		setCheapestVoiceState(cheapestVoiceEnabled());
		setNarrationBitrateState(narrationBitrate());
		setPaceState(pacePref());
		setParallelState(String(parallelPref()));
	}, [open]);
	React.useEffect(() => {
		setStorageOverlay(storageOverlayEnabled());
		return onStorageOverlayEnabledChange(setStorageOverlay);
	}, []);
	// System panel — same shared-pref pattern; `?system` and the panel's close button write the same flag.
	// Performance mode (device-capability-tiers §3, §7): Auto, or the person's own Full or Lite. Read from storage on open;
	// a change is applied at once by the tier runtime, loaded on demand so this sheet carries none of it.
	const [tierChoice, setTierChoice] = React.useState<'auto' | 'full' | 'lite'>('auto');
	React.useEffect(() => {
		try {
			const v = localStorage.getItem(OVERRIDE_KEY);
			setTierChoice(v === 'full' || v === 'lite' ? v : 'auto');
		} catch {}
	}, []);
	const chooseTier = (choice: 'auto' | 'full' | 'lite') => {
		setTierChoice(choice);
		void import('@/lib/device-tier').then(({ ensureDeviceTier, setTierOverride }) => {
			let store: Storage | null = null;
			try {
				store = localStorage;
			} catch {}
			// Opened before the warm-up has started the runtime: start it, so the choice applies now, not after the warm-up.
			ensureDeviceTier(window);
			const after = setTierOverride(store, choice);
			const shown = after?.tier ?? document.documentElement.getAttribute('data-device-tier');
			notify(
				choice === 'auto'
					? `Performance mode: Auto. Feybon picks for this device${shown === 'lite' ? ', and it runs in Lite.' : '.'}`
					: shown === 'unsupported'
						? "Saved, but this browser still can't run Feybon fully."
						: `Performance mode: ${choice === 'full' ? 'Full' : 'Lite'}.`,
			);
		});
	};
	const [systemOverlay, setSystemOverlay] = React.useState(false);
	React.useEffect(() => {
		setSystemOverlay(systemOverlayEnabled());
		return onSystemOverlayEnabledChange(setSystemOverlay);
	}, []);
	// Bump on open so the live status (incl. the authoritative account spend) re-fetches.
	const [pulse, setPulse] = React.useState(0);
	const ai = useMastroStatus(pulse);
	// Only a connected model whose vendor takes an EXPLICIT cache breakpoint (Anthropic) can honor the
	// switch — `withCachedSystem` no-ops for everyone else, and the auto-caching vendors (OpenAI,
	// Google, DeepSeek, x-ai) cache server-side whatever this says. Gate the control rather than lie about it.
	const cacheUsable = ai.openRouterReady && orSupportsCache(ai.modelId ?? '');
	const [instructions, setInstructions] = React.useState(loadInstructions);
	// Separate, capped on-device standing instructions — a small local model loses
	// the thread past a short brief, so it's its own field, not a truncation of the
	// cloud one above (2026-07-09-studio-cloud-ondevice-config-split.md).
	const [odInstructions, setOdInstructions] = React.useState(loadOnDeviceInstructions);
	// The workspace default language every deck inherits — its document language + the
	// language the AI writes in (seeded from the browser the first time; see studio-store).
	const [language, setLanguage] = React.useState(() => loadSettings().language);
	// Which posture the Studio opens on. Writing it here makes the stop an explicit
	// CHOICE rather than something inferred from whether this browser has been used.
	const [posture, setPostureState] = React.useState<Posture>(() => loadSettings().posture);
	// How the Foundry finish designer draws its on-canvas placement handles.
	const [handleStyle, setHandleStyle] = React.useState<HandleStyle>(() => loadSettings().handleStyle);
	// Share → PDF page-image format (lossless PNG / fast JPEG).
	const [pdfPages, setPdfPages] = React.useState<PdfPages>(() => loadSettings().pdfPages);
	const [pdfWriter, setPdfWriter] = React.useState<PdfWriter>(() => loadSettings().pdfWriter);
	const [overflowMarker, setOverflowMarker] = React.useState<StandingOverflowMarker>(() => loadSettings().overflowMarker);
	// Whether decks inherit the workspace default reader views (the curated two — Bottom line + The evidence).
	const [lensDefaults, setLensDefaults] = React.useState(() => loadSettings().lensDefaults);
	const [calloutGrid, setCalloutGrid] = React.useState(() => loadSettings().calloutGrid);
	// Whether the add-slide gallery answers a described intent, not just a remembered name.
	const [intentSearch, setIntentSearch] = React.useState(() => loadSettings().intentSearch);
	const [storeInCloud, setStoreInCloud] = React.useState(false);
	const [connecting, setConnecting] = React.useState(false);
	const [spend, setSpend] = React.useState(() => mastroSpend());
	// Re-read with `spend`, which every recorded call refreshes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: spend is the refresh trigger
	const spendByUse = React.useMemo(() => readSpendByUse(), [spend]);
	// Backup & restore: the passive tier of the durability story — a last-backup line + storage readout that are simply
	// always there. The controls are BackupRestore.tsx, shared with the Library's dialog; the scene export below is this
	// sheet's own long job, and each holds the other's buttons while it runs.
	const [busy, setBusy] = React.useState<'scenes' | null>(null);
	const [backupBusy, setBackupBusy] = React.useState<BackupBusy>(null);
	// Install-the-app (Settings › Tours and help): four honest states — see install-app.ts.
	// Chromium can park its prompt at any moment, so track the announce event.
	const [install, setInstall] = React.useState<InstallState>(() => installState());
	React.useEffect(() => {
		const sync = () => setInstall(installState());
		window.addEventListener(CAN_INSTALL_EVENT, sync);
		return () => window.removeEventListener(CAN_INSTALL_EVENT, sync);
	}, []);
	const doInstall = async () => {
		const outcome = await promptInstall();
		if (outcome === 'accepted') { setInstall('installed'); notify('Installed: Feybon Studio is on your home screen.'); }
		else if (outcome === 'dismissed') { setInstall(installState()); notify('No problem — install any time from here.'); }
	};
	React.useEffect(() => {
		if (open) {
			setSpend(mastroSpend());
			setPulse((p) => p + 1);
		}
	}, [open]);

	// Storage and backup (delete cache / decks / Library / OpenRouter / downloaded models).
	const [gov, setGov] = React.useState<GovernanceStats | null>(null);
	const [govArmed, setGovArmed] = React.useState<string | null>(null);
	const [govBusy, setGovBusy] = React.useState<string | null>(null);
	const [deleteAllOpen, setDeleteAllOpen] = React.useState(false);
	const [deleteAllText, setDeleteAllText] = React.useState('');
	const [deletingAll, setDeletingAll] = React.useState(false);
	const refreshGov = React.useCallback(() => { loadGovernanceStats().then(setGov).catch(() => {}); }, []);
	React.useEffect(() => {
		if (open && section === 'storage' && (!phone || phoneSection !== null)) { refreshGov(); return; }
		// Disarm every two-tap delete the moment the sheet closes OR the user
		// navigates to another section (mirrors Library.tsx's `else { setArmed(null) }`
		// on !open) — WorkspaceSheet is mounted unconditionally by StudioShell, so
		// its state otherwise survives both, and a stale "armed" button would fire
		// a destructive clear on the NEXT single, unrelated click.
		setGovArmed(null);
		setDeleteAllOpen(false);
		setDeleteAllText('');
	}, [open, section, phone, phoneSection, refreshGov]);
	const clearCategory = async (key: string, fn: () => void | Promise<void>, msg: string) => {
		setGovBusy(key);
		try {
			await fn();
			if (key === 'decks') {
				// The live editor's in-memory deck/source state has no invalidation
				// path from this sheet — without a reload, its 400ms debounced
				// autosave would silently rewrite the just-cleared deck straight
				// back into localStorage on the next keystroke. Same fix + same
				// delay as the restore-backup flow (below), which
				// hits the identical problem for the same reason.
				notify(`${msg} Reloading…`);
				setTimeout(() => window.location.reload(), 1100);
				return; // stay busy/armed through the reload — nothing else is clickable meanwhile
			}
			notify(msg);
			refreshGov();
			if (key === 'openrouter') setPulse((p) => p + 1); // re-fetch AI status
			setGovBusy(null);
			setGovArmed(null);
		} catch (e) {
			notify(`Couldn't clear that: ${(e as Error)?.message || 'unknown error'}`, { tone: 'error' });
			setGovBusy(null);
			setGovArmed(null);
		}
	};
	const deleteEverything = async () => {
		setDeletingAll(true);
		try {
			const { failed } = await clearEverything();
			notify(failed.length ? `Cleared all but ${failed.join(', ')}. Reloading…` : 'Everything cleared. Reloading…');
			// Decks are always part of this clear — same reload requirement as the
			// per-category "Decks" row above (the live editor can't see the clear
			// otherwise). Stay in the disabled/deleting state through the reload.
			setTimeout(() => window.location.reload(), 1100);
		} catch (e) {
			notify(`Couldn't clear everything: ${(e as Error)?.message || 'unknown error'}`, { tone: 'error' });
			setDeletingAll(false);
		}
	};

	// SAVED MOTION SCENES — a way OUT, which is what §7c requires of a retirement path.
	//
	// The Foundry Motion tab that made these is gone: it authored a standalone Zdog scene, an
	// engine that no longer paints, and its output was never placeable in a deck. The records are
	// NOT deleted — they ride in every workspace backup, unreadable ones included — but a shelf
	// with no door is how the original defect started, so this is the door. Counted through the raw
	// reader so a record this version cannot parse is still counted and still offered.
	const [sceneCount, setSceneCount] = React.useState(0);
	React.useEffect(() => {
		if (!open) return;
		listStoredScenes().then((rows) => setSceneCount(rows.length)).catch(() => setSceneCount(0));
	}, [open]);
	const downloadScenes = async () => {
		setBusy('scenes');
		try {
			const rows = await listStoredScenes();
			const valid = rows.filter((r) => r.valid).map((r) => r.scene);
			const unreadable = rows.length - valid.length;
			downloadBlob('feybon-motion-scenes.zip', await packBundle([], [], [], valid));
			// On iOS the Save toast says it, and in the desktop app the save dialog does; a "Downloaded"
			// beside either would claim a save that still waits (download.js `saveReportsItself`). What could not be read still speaks.
			if (unreadable) notify(`${saveReportsItself() ? 'Ready' : 'Downloaded'}: ${valid.length} scene(s), ${unreadable} unreadable.`, { tone: 'error' });
			else if (!saveReportsItself()) notify(`Downloaded ${valid.length} scene(s).`);
		} catch (e) {
			notify(`Scene export failed: ${(e as Error)?.message || 'unknown error'}`, { tone: 'error' });
		} finally {
			setBusy(null);
		}
	};

	// Spend and the standing instructions follow the ACTIVE chat selection (the stored record,
	// painted on the first frame), never a view tab: browsing on-device models no longer tells
	// an author on a paid cloud model that "on-device runs free".
	const chatSource: 'cloud' | 'device' = ai.readiness?.source ?? 'cloud';
	// The provider the chat selection runs on (or the author's last cloud provider while on-device).
	// A direct provider has no OAuth, no readable balance and no per-key cap, so the rows below
	// that depend on those branch on `direct`.
	const provider = ai.provider ?? 'openrouter';
	const direct = provider !== 'openrouter';
	const providerLabel = KEY_PROVIDER_INFO[provider].label;
	// A key is stored for the cloud selection (known from storage on the first frame, before the
	// sealed key has opened). The Spend rows render from this, so they do not pop in.
	const keyed = ai.openRouterReady || (chatSource === 'cloud' && (ai.readiness?.state === 'ready' || ai.readiness?.state === 'warming'));
	// The OpenRouter account read is in flight: the wallet card keeps its shape until it lands.
	const walletPending = keyed && !direct && !ai.wallet && ai.usage == null;

	const connect = async () => {
		setConnecting(true);
		try {
			// The web navigates away to the OAuth page (false: keep "Opening…" until it goes); the desktop
			// app's sign-in window answers here (true).
			if (await connectOpenRouter()) setConnecting(false);
		} catch (e) {
			notify(`Connect failed: ${(e as Error)?.message || 'unavailable here'}`, { tone: 'error' });
			setConnecting(false);
		}
	};



	const status: Partial<Record<SettingsSectionId, { text: string; tone?: 'warn' }>> = {
		openrouter: storedCloudKeys().openrouter ? { text: 'Connected' } : { text: 'Not connected', tone: 'warn' },
	};
	const go = (id: SettingsSectionId) => {
		setSection(id);
		setPhoneSection(id);
	};
	const title = (id: SettingsSectionId, lead?: React.ReactNode) => <SettingsSectionTitle id={id} lead={lead} />;

	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="lg">
			<PanelDrillBack to={phone && phoneSection !== null ? { label: 'Settings', onBack: () => setPhoneSection(null) } : null}>
				<PanelHeader icon={WORKSPACE_HEADER.icon} title={WORKSPACE_HEADER.title} />
			</PanelDrillBack>
			<SettingsFrame section={phone ? phoneSection : section} onSelect={go} phone={phone} status={status}>
				<div key={section} data-settings-body="">
					{section === 'openrouter' && (
						<div className="flex flex-col gap-6">
							{title('openrouter', 'One account for every model. Sign in once and the Studio can write, read your pictures and speak, billed in one place.')}
							<ProvidersSection status={ai} onConnect={connect} connecting={connecting} />
							<div className="rounded-xl border border-border bg-card px-3.5 py-1">
								<div className="text-[11px] font-semibold text-muted-foreground pt-2.5">What it powers</div>
								<div className="flex items-start justify-between gap-3 border-b border-border py-2.5 text-[12.5px]"><span className="shrink-0 font-semibold text-[var(--text-heading)]">Chat model</span><span className="min-w-0 text-right text-[11.5px] text-muted-foreground">{AI_USED_BY.chat}</span></div>
								<div className="flex items-start justify-between gap-3 border-b border-border py-2.5 text-[12.5px]"><span className="shrink-0 font-semibold text-[var(--text-heading)]">Image reader</span><span className="min-w-0 text-right text-[11.5px] text-muted-foreground">{AI_USED_BY.image}</span></div>
								<div className="flex items-start justify-between gap-3 py-2.5 text-[12.5px]"><span className="shrink-0 font-semibold text-[var(--text-heading)]">Voice</span><span className="min-w-0 text-right text-[11.5px] text-muted-foreground">{AI_USED_BY.voice}</span></div>
							</div>
							<p className="text-[12px] leading-relaxed text-muted-foreground">
								Choose which model does each job in{' '}
								<button type="button" onClick={() => go('models')} className="font-semibold text-[var(--accent)]">Models</button>. Using Gemini, Anthropic, OpenAI or this device instead? See{' '}
								<button type="button" onClick={() => go('providers')} className="font-semibold text-[var(--accent)]">Other providers</button>.
							</p>
						</div>
					)}

					{section === 'models' && (
						<div className="flex flex-col gap-6">
							{title('models', AI_MODELS_LEAD)}
							<div className="flex flex-col gap-1.5">
								<WorkspaceSelectionLabel>Chat model</WorkspaceSelectionLabel>
								<ChatModelSection status={ai} usedBy={AI_USED_BY.chat} />
							</div>
							<div className="flex flex-col gap-1.5">
								<WorkspaceSelectionLabel>Image reader</WorkspaceSelectionLabel>
								<ImageReaderSection status={ai} usedBy={AI_USED_BY.image} />
							</div>
							<div className="flex flex-col gap-1.5">
								<WorkspaceSelectionLabel>Voice model</WorkspaceSelectionLabel>
								<VoiceModelSection usedBy={AI_USED_BY.voice} />
							</div>
							<p className="text-[12px] text-muted-foreground">
								Pace, fetch ahead and audio kept on this device are in{' '}
								<button type="button" onClick={() => go('narration')} className="font-semibold text-[var(--accent)]">Narration</button>.
							</p>
						</div>
					)}

					{section === 'providers' && (
						<div className="flex flex-col gap-6">
							{title('providers', 'Your own provider keys, and models that run in this browser. Connecting adds models; it changes what is in use only when nothing was set.')}
							<OtherProviders status={ai} />
						</div>
					)}

					{section === 'spend' && (
						<div className="flex flex-col gap-6">
							{title('spend')}
							{/* ── SPEND — a facet of the model, not its own tab. Cloud only — */}
							{/* on-device is unconditionally free, so a cap/gauge don't apply. */}
							{chatSource === 'cloud' ? (
							<div className="flex flex-col gap-2">

								{/* 1 · WALLET — the real account money (/credits). Authoritative. */}
								{ai.wallet || walletPending ? (
									// While the account read is in flight the card keeps its final shape, with dashes.
									<div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-[var(--accent-soft)] p-3.5">
										<div className="flex items-baseline justify-between"><span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Wallet · OpenRouter</span><span className="inline-block w-[6.5ch] text-left text-[24px] font-extrabold tabular-nums text-[var(--text-heading)]">{ai.wallet ? fmtUSD(ai.wallet.balance) : '—'}</span></div>
										<div className="flex items-baseline justify-between"><span className="text-[11px] text-muted-foreground">your real balance</span><span className="inline-block w-[14ch] text-left text-[11px] tabular-nums text-muted-foreground">{ai.wallet ? `left of ${fmtUSD(ai.wallet.credits)}` : 'reading…'}</span></div>
										<div className="h-[6px] overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--accent)_18%,transparent)]"><span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${ai.wallet ? pct(ai.wallet.usage, ai.wallet.credits) : 0}%` }} /></div>
										<div className="font-mono text-[11px] text-muted-foreground">{ai.wallet ? `${fmtUSD(ai.wallet.usage)} used all-time` : '—'}</div>
									</div>
								) : (
									<div className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3.5">
										<p className="text-[13px] font-semibold text-[var(--text-heading)]">{direct && keyed ? 'Balance not available for this provider' : keyed ? 'Wallet balance unavailable' : 'No model connected'}</p>
										{direct && keyed ? (
											<p className="text-[11px] text-muted-foreground">
												{providerLabel} does not let a browser key read the account balance. The session figure below is an estimate from token counts.{' '}
												<a href={KEY_PROVIDER_INFO[provider].billingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
													{providerLabel} billing <ExternalLink className="size-3" />
												</a>
											</p>
										) : (
											<p className="text-[11px] text-muted-foreground">{keyed ? "This key can't read your account balance." : 'Connect OpenRouter or add a key under Other providers to see your real balance, or run on this device for free.'}</p>
										)}
									</div>
								)}

								{/* 2 · THIS KEY — the per-key server-enforced cap (set in the OR dashboard). OpenRouter only. */}
								{keyed && !direct && (
									<div className="flex items-start gap-2.5 border-t border-border pt-2.5">
										<span className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"><KeyRound className="size-3.5" /></span>
										<span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">This key · Feybon Studio</span>{ai.limit != null ? <span className="block text-[11px] text-muted-foreground">server-enforced{ai.limitReset ? ` · resets ${ai.limitReset}` : ''}</span> : <a href={ai.keySettingsUrl ?? '#'} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">Set a hard cap <ExternalLink className="size-3" /></a>}</span>
										{/* Always laid out (hidden when there is no limit), so the account read never changes the row's height. */}
										<span className={cn('text-right', ai.limit == null && 'invisible')} aria-hidden={ai.limit == null}><span className="block font-mono text-[12.5px] text-muted-foreground">{ai.remaining != null ? `${fmtUSD(ai.remaining)} left` : '—'}</span><span className="block text-[11px] text-muted-foreground">of {fmtUSD(ai.limit ?? 0)}</span></span>
									</div>
								)}

								{/* 3 · THIS SESSION — live local tally from each reply's usage.cost. */}
								<div className="flex items-start gap-2.5 border-t border-border pt-2.5">
									<span className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"><Download className="size-3.5" /></span>
									<span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">{direct ? 'This session · estimate' : 'This session'}</span><span className="block font-mono text-[11px] text-muted-foreground">{spend.sessionTokens ? `${fmtTokens(spend.sessionTokens)} tokens` : 'no spend yet'}</span>
										{/* A direct key's figure is token counts × a catalog price; a model with no price adds $0, so say so. */}
										{direct && ai.openRouterReady && !ai.price ? <span className="block text-[11px] text-[var(--fail)]">This model has no price, so its calls are not counted here. A hard-stop cap refuses them.</span> : null}</span>
									<span className="font-mono text-[12.5px] text-muted-foreground">{fmtUSD(spend.session)}</span>
								</div>
								{/* Per selection: what each use spent on its route this session. */}
								{spendByUse.length > 1 || spendByUse.some((u) => u.kind !== 'chat') ? (
									<dl data-testid="spend-by-use" className="grid pl-[36px] grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-[11px]">
										{spendByUse.map((u) => (
											<React.Fragment key={`${u.kind}|${u.route}`}>
												<dt className="truncate text-muted-foreground">{u.kind === 'image' ? 'Image reader' : u.kind === 'voice' ? 'Voice' : 'Chat'} · {KEY_PROVIDER_INFO[u.route as keyof typeof KEY_PROVIDER_INFO]?.label ?? 'cloud'}</dt>
												<dd className="text-right font-mono text-muted-foreground">{u.kind === 'voice' || (u.route && u.route !== 'openrouter') ? '≈ ' : ''}{fmtUSD(u.usd)}</dd>
											</React.Fragment>
										))}
									</dl>
								) : null}

								{/* 4 · YOUR CAP — client defense-in-depth + the binding-constraint gauge. */}
								<div className="flex flex-col gap-2 rounded-xl border border-border p-3">
									<div className="flex items-center gap-2">
										<label htmlFor="ws-cap" className="text-[12.5px] font-semibold text-[var(--text-heading)]">Your cap</label>
										<span className="text-[12.5px] text-muted-foreground">$</span>
										<input id="ws-cap" type="number" min={0} step={0.5} defaultValue={spend.cap || ''} placeholder="none" onBlur={(e) => { setBudget(Number(e.target.value) || null, spend.mode as 'alert' | 'stop'); setSpend(mastroSpend()); }} className="w-[64px] rounded-md border border-border bg-background px-2 py-1 text-[12.5px] text-foreground outline-none focus:border-[var(--accent)]" />
										<span aria-hidden="true" className="flex-1" />
										<Select value={spend.mode} onValueChange={(v) => { setBudget(spend.cap || null, v as 'alert' | 'stop'); setSpend(mastroSpend()); }}>
											<SelectTrigger aria-label="Budget enforcement mode" className="h-auto gap-2 border-border bg-background px-2 py-1 text-[12.5px] font-semibold text-[var(--text-heading)]">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="alert">Warn 80%</SelectItem>
												<SelectItem value="stop">Hard stop</SelectItem>
											</SelectContent>
										</Select>
									</div>
									{spend.cap > 0 && (
										<div className="h-[6px] overflow-hidden rounded-full bg-border"><span className={cn('block h-full rounded-full', spend.status.level === 'over' ? 'bg-[var(--fail,#b3261e)]' : spend.status.level === 'warn' ? 'bg-[var(--warn,#9a6a00)]' : 'bg-primary')} style={{ width: `${Math.min(100, pct(spend.session, spend.cap))}%` }} /></div>
									)}
									<p className="text-[11px] leading-relaxed text-muted-foreground">{spend.cap > 0 ? `${spend.mode === 'stop' ? 'AI edits stop' : 'Warns'} at your $${spend.cap.toFixed(2)} cap — the tightest of wallet / key / cap binds. Hard stop refuses a send whose estimate would breach it.` : 'No cap — metered per request. On-device tiers are always free.'}{spend.status.message ? ` ${spend.status.message}.` : ''}</p>
								</div>

								{/* Active model price + cost levers. */}
								{keyed && (
									<div className="flex items-start gap-2.5 border-t border-border pt-2.5">
										<span className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"><Sparkles className="size-3.5" /></span>
										<span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Active model{ai.modelName ? ` · ${ai.modelName}` : ''}</span><span className="block font-mono text-[11px] text-muted-foreground">{ai.price && ai.price.promptPerM != null ? `${fmtPrice(ai.price.promptPerM)}/M in · ${fmtPrice(ai.price.completionPerM)}/M out` : 'price loads with the catalog'}</span></span>
									</div>
								)}
							</div>
							) : (
							<div>
								<p className="text-[11px] leading-relaxed text-muted-foreground">On-device runs free &amp; private, on this device — nothing to configure here.</p>
							</div>
							)}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Zap className="size-3.5" />}>Prompt caching</GroupLabel>
									{/* Honesty gate: the switch only does something on a model that takes an
									    explicit cache breakpoint. The panel this replaced disabled it otherwise;
									    losing that turned `orSupportsCache` into dead code and left the control
									    promising a saving it could not deliver on most of the catalog. */}
									<label htmlFor="ws-caching" className={cn('flex items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5', cacheUsable ? 'cursor-pointer' : 'opacity-60')}>
										<Switch id="ws-caching" aria-label="Reuse the cached prompt" disabled={!cacheUsable} checked={caching} onCheckedChange={(next) => { setCaching(next); writeCachingEnabled(next); }} />
										<span className="min-w-0">
											<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Reuse the cached prompt</span>
											<span className="block text-[11px] text-muted-foreground">
												{cacheUsable
													? 'Chat re-sends a large, unchanging preamble every turn. Caching it bills that part at about a tenth on later turns, for a small surcharge the first time — worth leaving on for any real conversation.'
													: ai.openRouterReady
														? 'This model caches on its own, so the setting has no effect on it. Only Anthropic models take a cache breakpoint.'
														: 'Choose a cloud chat model under Models and this applies to it.'}
											</span>
										</span>
									</label>
							</div>
						</div>
					)}

					{section === 'writing' && (
						<div className="flex flex-col gap-6">
							{title('writing')}
							{/* ── STANDING INSTRUCTIONS — separate cloud/on-device fields, not one shared+truncated field ── */}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<MessageSquareText className="size-3.5" />}>Standing instructions{chatSource === 'device' ? ' · on-device' : ''}</GroupLabel>
								{chatSource === 'cloud' ? (
									<div className="flex flex-col gap-2">
										<p className="text-xs text-muted-foreground">A standing voice note, sent with every cloud generation. Leave blank for none.</p>
										<textarea
											value={instructions}
											onChange={(e) => {
												setInstructions(e.target.value);
												saveInstructions(e.target.value);
											}}
											rows={5}
											placeholder="e.g. Confident, board-ready voice. Lead each slide with the number. Avoid hedging."
											aria-label="Standing instructions"
											className="w-full resize-none rounded-xl border border-border bg-background p-3 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus:border-[var(--accent)]"
										/>
										<div className="text-right font-mono text-[11px] text-muted-foreground">{instructions.length} chars · saved</div>
									</div>
								) : (
									<div className="flex flex-col gap-2">
										<p className="text-xs text-muted-foreground">A shorter, separate note for on-device generation — a small local model loses the thread past a brief instruction, so this is capped and independent of the cloud field above.</p>
										<textarea
											value={odInstructions}
											onChange={(e) => {
												const next = truncateCodePoints(e.target.value, ON_DEVICE_INSTRUCTIONS_MAX);
												setOdInstructions(next);
												saveOnDeviceInstructions(next);
											}}
											rows={3}
											maxLength={ON_DEVICE_INSTRUCTIONS_MAX}
											placeholder="e.g. Short, punchy bullets."
											aria-label="On-device standing instructions"
											className="w-full resize-none rounded-xl border border-border bg-background p-3 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus:border-[var(--accent)]"
										/>
										<div className="text-right font-mono text-[11px] text-muted-foreground">{odInstructions.length}/{ON_DEVICE_INSTRUCTIONS_MAX} chars · saved</div>
									</div>
								)}
							</div>
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Sparkles className="size-3.5" />}>Similar layouts</GroupLabel>
									<label htmlFor="ws-dedup" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
										<Switch id="ws-dedup" aria-label="Suggest similar layouts" checked={dedup} onCheckedChange={(next) => { setDedup(next); writeDedupEnabled(next); }} />
										<span className="min-w-0">
											<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Suggest similar layouts</span>
											<span className="block text-[11px] text-muted-foreground">Before generating, surface near-duplicate layouts so you can reuse instead of adding another.</span>
										</span>
									</label>
							</div>
						</div>
					)}

					{section === 'appearance' && (
						<div className="flex flex-col gap-6">
							{title('appearance', 'How the Studio looks on this device.')}
							<div className="flex flex-col gap-2">
							<GroupLabel icon={<SlidersHorizontal className="size-3.5" />}>Light or dark</GroupLabel>
							<fieldset aria-label="Light or dark" className="grid min-w-0 grid-cols-2 gap-1 rounded-xl border border-border bg-background p-1">
								{(['light', 'dark'] as const).map((m) => (
									<button key={m} type="button" aria-pressed={appearance?.mode === m} disabled={!appearance} onClick={() => { if (appearance && appearance.mode !== m) appearance.onMode(); }} className={cn('rounded-lg px-2 py-1.5 text-[12.5px] font-semibold', appearance?.mode === m ? 'bg-primary text-primary-foreground' : 'text-[var(--text-heading)] hover:bg-[var(--accent-soft)]')}>
										{m === 'light' ? 'Light' : 'Dark'}
									</button>
								))}
							</fieldset>
							</div>
							<div className="flex flex-col gap-3">
								<GroupLabel icon={<Palette className="size-3.5" />}>Palette</GroupLabel>
								{themeSelectGroups(appearance?.saved ?? []).map((g) => (
									<div key={g.label} className="flex flex-col gap-1.5">
										<div className="text-[11px] font-semibold text-muted-foreground">{g.label}</div>
										<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
											{g.options.map((o) => {
												const active = appearance?.palette === o.value;
												return (
													<button key={o.value} type="button" data-palette-choice={o.value} aria-pressed={active} disabled={!appearance} onClick={() => appearance?.onPalette(o.value)} className={cn('flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[12.5px] font-medium text-[var(--text-heading)]', active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}>
														<span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={o.swatch} />
														<span className="min-w-0 truncate">{o.label}</span>
													</button>
												);
											})}
										</div>
									</div>
								))}
							</div>
						</div>
					)}

					{section === 'language' && (
						<div className="flex flex-col gap-6">
							{title('language')}
							<div className="flex flex-col gap-2">
							{/* ── LANGUAGE — the workspace-wide default every deck inherits and both AI
							    tiers write in. A deck overrides it from its Inspector (`lang:` front
							    matter). English only for now; the picker widens as data later. ── */}
							<GroupLabel icon={<Languages className="size-3.5" />}>Language</GroupLabel>
							<p className="text-xs text-muted-foreground">The default language for this workspace. Every deck inherits it — its document language and the language the AI writes content in (slides, refine, chat) — unless a deck sets its own in the Inspector. English only for now.</p>
							<LanguageSelect
								value={language}
								ariaLabel="Workspace language"
								onValueChange={(v) => { setLanguage(v); saveSettings({ language: v }); notify(`Workspace language: ${languageFor(v).label}.`); }}
							/>
							<p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><SlidersHorizontal className="size-3" /> Both AI tiers — cloud and on-device — write in this language; layout and theme names stay in English.</p>
							</div>
							<div className="flex flex-col gap-2">
							<GroupLabel icon={<PencilLine className="size-3.5" />}>Starting mode</GroupLabel>
							<p className="text-xs text-muted-foreground">Which surface the Studio opens on. You can always move between them with the mode dial in the header — this is only where you start.</p>
							<div className="grid grid-cols-3 gap-2.5">
								{POSTURE_CHOICES.map((c) => {
									const active = posture === c.value;
									return (
										<label
											key={c.value}
											className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors focus-within:ring-2 focus-within:ring-[var(--accent)]', active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}
										>
											<input
												type="radio"
												name="starting-posture"
												value={c.value}
												checked={active}
												onChange={() => { setPostureState(c.value); saveSettings({ posture: c.value }); notify(`Studio opens on ${c.title}.`); }}
												className="sr-only"
											/>
											<span className="text-[var(--accent)]" aria-hidden>{c.icon}</span>
											<span className="flex flex-col gap-0.5">
												<span className="text-[13px] font-semibold text-[var(--text-heading)]">{c.title}</span>
												<span className="text-[11px] leading-snug text-muted-foreground">{c.blurb}</span>
											</span>
										</label>
									);
								})}
							</div>
							</div>
						</div>
					)}

					{section === 'editing' && (
						<div className="flex flex-col gap-6">
							{title('editing')}
							<div className="flex flex-col gap-2">
							<GroupLabel icon={<MousePointer2 className="size-3.5" />}>Placement handles</GroupLabel>
							<p className="text-xs text-muted-foreground">How the finish designer draws the drag handles you place a wash, mark, or spotlight with — on the canvas over your specimen.</p>
							<div className="grid grid-cols-2 gap-2.5">
								{HANDLE_CHOICES.map((c) => {
									const active = handleStyle === c.value;
									return (
										<label
											key={c.value}
											className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors focus-within:ring-2 focus-within:ring-[var(--accent)]', active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}
										>
											<input
												type="radio"
												name="handle-style"
												value={c.value}
												checked={active}
												onChange={() => { setHandleStyle(c.value); saveSettings({ handleStyle: c.value }); notify(`Placement handles: ${c.title.toLowerCase()}.`); }}
												className="sr-only"
											/>
											<HandlePreview kind={c.value} />
											<span className="flex flex-col gap-0.5">
												<span className="text-[13px] font-semibold text-[var(--text-heading)]">{c.title}</span>
												<span className="text-[11px] leading-snug text-muted-foreground">{c.blurb}</span>
											</span>
										</label>
									);
								})}
							</div>
							<p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><SlidersHorizontal className="size-3" /> Applies to every finish handle; changes take effect live in the designer.</p>
							</div>
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<ImageIcon className="size-3.5" />}>Callout grid</GroupLabel>
								<div className="flex items-start gap-3 rounded-xl border border-border bg-background p-3">
									<Switch
										checked={calloutGrid}
										onCheckedChange={(v) => { setCalloutGrid(v); saveSettings({ calloutGrid: v }); notify(v ? 'Callout grid on.' : 'Callout grid off.'); }}
										aria-label="Show callout grid"
										className="translate-y-0.5"
									/>
									<span className="flex flex-col gap-0.5">
										<span className="text-[13px] font-semibold text-[var(--text-heading)]">Show callout grid</span>
										<span className="text-[11px] leading-snug text-muted-foreground">Lays the A1–H8 grid over every picture in the preview, so you can read the cell a callout names: <code>@callout{'{'}[{'{'}Moonrise, for=F3{'}'}]{'}'}</code>. Only you see it; exports leave it out.</span>
									</span>
								</div>
							</div>
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<LensIcon className="size-3.5" />}>Default reader views</GroupLabel>
								<div className="flex items-start gap-3 rounded-xl border border-border bg-background p-3">
									<Switch
										checked={lensDefaults}
										onCheckedChange={(v) => { setLensDefaults(v); saveSettings({ lensDefaults: v }); notify(v ? 'Default reader views on.' : 'Default reader views off.'); }}
										aria-label="Default reader views"
										className="translate-y-0.5"
									/>
									<span className="flex flex-col gap-0.5">
										<span className="text-[13px] font-semibold text-[var(--text-heading)]">Start every deck with two reader views</span>
										<span className="text-[11px] leading-snug text-muted-foreground"><strong className="font-semibold text-foreground">Bottom line</strong> (the answer) and <strong className="font-semibold text-foreground">The evidence</strong> (the proof) appear in the Reader views panel as <em>Starter</em> views you fill in and approve — nothing is written to a deck until you tag or approve one. Turn this off and any starter you haven’t touched is hidden across your decks; views you’ve tagged or approved stay put.</span>
									</span>
								</div>
							</div>
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Cpu className="size-3.5" />}>Slide search</GroupLabel>
								<label htmlFor="ws-intent-search" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
									<Switch
										id="ws-intent-search"
										aria-label="Search slides by what you want to say"
										checked={intentSearch}
										onCheckedChange={(next) => {
											setIntentSearch(next);
											saveSettings({ intentSearch: next });
											notify(next ? 'Slide search now understands plain English.' : 'Slide search is back to matching names and tags literally.');
										}}
										className="translate-y-0.5"
									/>
									<span className="min-w-0">
										<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Search slides by what you want to say</span>
										<span className="block text-[11px] leading-snug text-muted-foreground">
											Type <em>“who owns what”</em> or <em>“where do users drop off”</em> in the add-slide gallery and get a ranked shortlist with a match score, instead of nothing. It reads the component descriptions already in this page — no model, no download, no request leaves this device — so it costs nothing and works offline. Turn it off to match names and tags literally.
										</span>
									</span>
								</label>
							</div>
						</div>
					)}

					{section === 'narration' && (
						<div className="flex flex-col gap-6">
							{title('narration')}
									<div className="flex flex-col gap-2">
										<p className="text-xs text-muted-foreground">How narrated delivery is paced, how far ahead Present fetches its audio, and whether what it fetched is kept for next time.</p>
										<div className="flex flex-col gap-1.5 rounded-xl border border-border bg-background px-3 py-2.5">
									<label htmlFor="ws-pace" className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Pace</label>
									<p className="text-[11px] leading-relaxed text-muted-foreground">How long Present holds on a new slide before it starts speaking. The slide appears first and the beat gives the room time to read it — the order every presentation coach prescribes. A <strong>divider</strong> slide opens a section and gets a longer beat, the way a chapter break does.</p>
									<Select value={pace} onValueChange={(v) => { setPaceState(v); setPacePref(v); notify(`Pace: ${v}.`); }}>
										<SelectTrigger id="ws-pace" className="w-full"><SelectValue /></SelectTrigger>
										<SelectContent>
											<SelectItem value="brisk">Brisk — 0.8s between slides, 1.6s between sections</SelectItem>
											<SelectItem value="natural">Natural — 1.4s / 2.6s (recommended)</SelectItem>
											<SelectItem value="deliberate">Deliberate — 2.2s / 4.0s</SelectItem>
										</SelectContent>
									</Select>
									<p className="text-[11px] text-muted-foreground">Deliberate suits a technical or non-native audience; Brisk suits a demo or a room that already knows the material.</p>
								</div>
								<div className="flex flex-col gap-1.5 rounded-xl border border-border bg-background px-3 py-2.5">
									<label htmlFor="ws-lookahead" className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Fetch ahead</label>
									<p className="text-[11px] leading-relaxed text-muted-foreground">How many upcoming slides to synthesize in the background while you present. <strong>Automatic</strong> sizes it from how fast your voice has actually been responding on this network — deeper on a slow link, shallower on a fast one — so you shouldn't normally need to change it. <strong>The whole deck</strong> fetches everything up front, so delivery never touches the network — worth it before a room that matters.</p>
									<Select value={String(lookahead)} onValueChange={(v) => { setLookaheadState(v); setLookaheadPref(v === 'auto' || v === 'all' ? v : Number(v)); notify(v === 'auto' ? 'Fetch ahead: automatic.' : v === 'all' ? 'Fetch ahead: the whole deck, ready to present offline.' : `Fetch ahead: ${v} slide${v === '1' ? '' : 's'}.`); }}>
										<SelectTrigger id="ws-lookahead" className="w-full"><SelectValue /></SelectTrigger>
										<SelectContent>
											<SelectItem value="auto">Automatic (recommended)</SelectItem>
											<SelectItem value="0">Off — only the current slide</SelectItem>
											<SelectItem value="1">1 slide ahead</SelectItem>
											<SelectItem value="2">2 slides ahead</SelectItem>
											<SelectItem value="3">3 slides ahead</SelectItem>
											<SelectItem value="4">4 slides ahead</SelectItem>
											<SelectItem value="all">The whole deck</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="flex flex-col gap-1.5 rounded-xl border border-border bg-background px-3 py-2.5">
									<label htmlFor="ws-voice-parallel" className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Parallel requests</label>
									<p className="text-[11px] leading-relaxed text-muted-foreground">How many sentences a cloud voice may speak at once while you present or export. <strong>Automatic</strong> starts from what this voice handled well when we measured it, slows itself down the moment the provider says it is busy, and speeds back up when it clears, so you shouldn't normally need to change it. Choose a number only if your account's rate limit is higher or lower than most. The on-device voice always speaks one sentence at a time.</p>
									<Select value={parallel} onValueChange={(v) => { setParallelState(v); setParallelPref(v === 'auto' ? 'auto' : Number(v)); notify(v === 'auto' ? 'Parallel requests: automatic.' : `Parallel requests: at most ${v} at once.`); }}>
										<SelectTrigger id="ws-voice-parallel" className="w-full"><SelectValue /></SelectTrigger>
										<SelectContent>
											<SelectItem value="auto">Automatic (recommended)</SelectItem>
											{Array.from({ length: MAX_PARALLEL }, (_, i) => String(i + 1)).map((n) => (
												<SelectItem key={n} value={n}>{n === '1' ? '1 at a time' : `Up to ${n} at once`}</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<label htmlFor="ws-narration-cache" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
									<Switch id="ws-narration-cache" aria-label="Keep narration on this device" checked={narrationCache} onCheckedChange={(next) => { setNarrationCacheState(next); setNarrationCacheEnabled(next); notify(next ? 'Narration is kept on this device.' : 'Narration is no longer kept between sessions.'); }} />
									<span className="min-w-0">
										<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Keep narration on this device</span>
										<span className="block text-[11px] text-muted-foreground">Store spoken lines in this browser so a deck you've already rehearsed presents instantly, offline, and without paying to synthesize the same words again. Held under a size budget, oldest dropped first; see and clear it under Data → Narration audio.</span>
									</span>
								</label>
								<label htmlFor="ws-cheapest-voice" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
									<Switch id="ws-cheapest-voice" aria-label="Always use the cheapest voice" checked={cheapestVoice} onCheckedChange={(next) => { setCheapestVoiceState(next); setCheapestVoiceEnabled(next); notify(next ? 'Cloud narration now uses the cheapest voice.' : 'Cloud narration is back on the default voice.'); }} />
									<span className="min-w-0">
										<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Always use the cheapest voice</span>
										<span className="block text-[11px] text-muted-foreground">Narrate with the lowest-cost paid cloud voice, counting what it charges for the audio it produces as well as the text you send. When two voices cost within 10% of each other, the better one wins. Free voices are skipped because their rate limits stall long decks. A voice model you pick yourself in Models always wins over this.</span>
									</span>
								</label>
									</div>
						</div>
					)}

					{section === 'export' && (
						<div className="flex flex-col gap-6">
							{title('export')}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Download className="size-3.5" />}>PDF export</GroupLabel>
								<p className="text-xs text-muted-foreground">How Share → PDF builds the file. Text &amp; vectors is the same writer the command line uses: words, charts and images stay real, over one picture of each slide's background.</p>
								<div className="grid grid-cols-2 gap-2.5">
									{PDF_WRITER_CHOICES.map((c) => {
										const active = pdfWriter === c.value;
										return (
											<label
												key={c.value}
												className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors focus-within:ring-2 focus-within:ring-[var(--accent)]', active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}
											>
												<input
													type="radio"
													name="pdf-writer"
													value={c.value}
													checked={active}
													onChange={() => { setPdfWriter(c.value); saveSettings({ pdfWriter: c.value }); notify(`PDF export: ${c.title.toLowerCase()}.`); }}
													className="sr-only"
												/>
												<span className="grid size-8 place-items-center">
													{c.value === 'text'
														? <Type className="size-5" style={{ color: 'var(--accent)' }} />
														: <ImageIcon className="size-5" style={{ color: 'var(--accent)' }} />}
												</span>
												<span className="flex flex-col gap-0.5">
													<span className="text-[13px] font-semibold text-[var(--text-heading)]">{c.title}</span>
													<span className="text-[11px] leading-snug text-muted-foreground">{c.blurb}</span>
												</span>
											</label>
										);
									})}
								</div>
								<p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><SlidersHorizontal className="size-3" /> Applies to Share → PDF in this Studio; PowerPoint and Print are unaffected.</p>
							</div>
							{pdfWriter === 'photo' && (
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<ImageIcon className="size-3.5" />}>Photo page format</GroupLabel>
								<p className="text-xs text-muted-foreground">How a photo-per-page PDF embeds each slide's picture. Lossless is pixel-perfect and, on a typical slide deck, also the smaller file. Photographic accepts slight JPEG compression (rarely visible), which pays off when your slides are mostly photos.</p>
								<div className="grid grid-cols-2 gap-2.5">
									{PDF_PAGE_CHOICES.map((c) => {
										const active = pdfPages === c.value;
										return (
											<label
												key={c.value}
												className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors focus-within:ring-2 focus-within:ring-[var(--accent)]', active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}
											>
												<input
													type="radio"
													name="pdf-pages"
													value={c.value}
													checked={active}
													onChange={() => { setPdfPages(c.value); saveSettings({ pdfPages: c.value }); notify(`PDF pages: ${c.title.toLowerCase()} (${c.value.toUpperCase()}).`); }}
													className="sr-only"
												/>
												<span className="grid size-8 place-items-center">
													{c.value === 'png'
														? <span className="grid size-6 place-items-center rounded-md border-[1.5px] font-mono text-[9px] font-bold" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}>1:1</span>
														: <ImageIcon className="size-5" style={{ color: 'var(--accent)' }} />}
												</span>
												<span className="flex flex-col gap-0.5">
													<span className="text-[13px] font-semibold text-[var(--text-heading)]">{c.title}</span>
													<span className="text-[11px] leading-snug text-muted-foreground">{c.blurb}</span>
												</span>
											</label>
										);
									})}
								</div>
							</div>
							)}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Download className="size-3.5" />}>Overflow marker on export</GroupLabel>
								<p className="text-xs text-muted-foreground">A slide with more content than fits is <strong>clipped</strong> — the overflow is not scrollable and does not print. Exported decks say so rather than losing it quietly. This is who the marker speaks to, not whether it appears.</p>
								<div className="grid gap-2.5">
									{OVERFLOW_MARKER_CHOICES.map((c) => {
										const active = overflowMarker === c.value;
										return (
											<label
												key={c.value}
												className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-[var(--accent)]', active ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-border bg-background hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]')}
											>
												<input
													type="radio"
													name="overflow-marker"
													value={c.value}
													checked={active}
													onChange={() => { setOverflowMarker(c.value); saveSettings({ overflowMarker: c.value }); notify(`Overflow marker on export: ${c.title.toLowerCase()}.`); }}
													className="sr-only"
												/>
												<span className="flex flex-col gap-0.5">
													<span className="text-[13px] font-semibold text-[var(--text-heading)]">{c.title}</span>
													<span className="text-[11px] leading-snug text-muted-foreground">{c.blurb}</span>
												</span>
											</label>
										);
									})}
								</div>
								<p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><SlidersHorizontal className="size-3" /> Applies to Share → Marp bundle in this Studio; the other formats are unaffected. You can change it for one export in that step, and while editing here you always see the full signal.</p>
							</div>
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Volume2 className="size-3.5" />}>Narrated audio</GroupLabel>
								<div className="flex flex-col gap-1.5 rounded-xl border border-border bg-background px-3 py-2.5">
									<label htmlFor="ws-narration-bitrate" className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Audio quality</label>
									<p className="text-[11px] leading-relaxed text-muted-foreground">How much detail to keep in the audio of a deck you <strong>share</strong>. This is the single biggest lever on its size — a 300-sentence deck is about 22 MB at 64 kbps and 44 MB at 128. It applies when the file is built, so it never affects how narration sounds while you are reading here, and it only reaches the two voices that produce uncompressed audio (<strong>on-device</strong> and <strong>Gemini</strong>); every other voice arrives already compressed and is passed through untouched. Speech carries almost nothing above 8 kHz, so the higher settings mostly buy bytes rather than clarity.</p>
									<Select value={String(narrationBitrateState)} onValueChange={(v) => { setNarrationBitrateState(Number(v)); setNarrationBitrate(Number(v)); notify(`Audio quality: ${v} kbps for shared decks.`); }}>
										<SelectTrigger id="ws-narration-bitrate" className="w-full"><SelectValue /></SelectTrigger>
										<SelectContent>
											<SelectItem value="48">48 kbps — smallest file</SelectItem>
											<SelectItem value="64">64 kbps — recommended</SelectItem>
											<SelectItem value="96">96 kbps</SelectItem>
											<SelectItem value="128">128 kbps — largest file</SelectItem>
										</SelectContent>
									</Select>
									<p className="text-[11px] text-muted-foreground">Applies to every export, including decks you rehearsed before changing it — nothing is re-synthesized and nothing is re-billed. Narration kept on this device is always stored exactly as the voice made it.</p>
								</div>
							</div>
						</div>
					)}

					{section === 'storage' && (
						<div className="flex flex-col gap-6">
							{title('storage')}
						<div className="flex flex-col gap-2">
							<GroupLabel icon={<FolderTree className="size-3.5" />}>Where decks live</GroupLabel>
							{driveConnected() ? (
								<div className="flex flex-col gap-0.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2.5" data-decks-live="drive">
									<div className="text-[13px] font-semibold text-[var(--text-heading)]">This browser and your Google Drive</div>
									<div className="text-[11px] text-muted-foreground">Your decks and Library sync to a Feybon folder in your own Drive. The account button in the Library shows the sync and disconnects.</div>
								</div>
							) : (
							<>
							<button type="button" onClick={() => { setStoreInCloud(false); notify('Decks are stored on this device, in this browser.'); }} className={cn('flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left', !storeInCloud ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-border')}>
								<span className="text-[13px] font-semibold text-[var(--text-heading)]">This device only</span><span className="text-[11px] text-muted-foreground">local · how Studio stores today</span>
							</button>
							<button type="button" onClick={() => { setStoreInCloud(true); notify('Cloud sync is off in this build, so decks stay here.'); }} className={cn('flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left', storeInCloud ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-border')}>
								<span className="text-[13px] font-semibold text-[var(--text-heading)]">Cloud workspace</span><span className="text-[11px] text-muted-foreground">synced — coming soon</span>
							</button>
							</>
							)}
						</div>

						{/* Backup & restore — ownership framing, never alarm. The one place a
						    browser-specific sentence appears is a Safari TAB (the storage-
						    eviction case); the installed app and other browsers don't get it. */}
						<div className="flex flex-col gap-2">
							<GroupLabel icon={<LifeBuoy className="size-3.5" />}>Backup &amp; restore</GroupLabel>
							<BackupRestore open={open} busy={backupBusy} onBusyChange={setBackupBusy} disabled={busy != null}>
							{sceneCount > 0 && (
								<div className="flex flex-col items-start gap-2 rounded-xl border border-border bg-background p-3">
									<p className="text-[13px] font-semibold text-[var(--text-heading)]">{sceneCount} saved motion scene{sceneCount === 1 ? '' : 's'}</p>
									<p className="text-xs leading-relaxed text-muted-foreground">
										Scenes were standalone animated assets, built on an engine Feybon no longer uses. Nothing has been deleted — they stay here and ride in every backup — but the tab that made them is gone, so this is how you take them with you.
									</p>
									<button type="button" onClick={downloadScenes} disabled={busy != null || backupBusy != null} className="flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-[13px] font-semibold text-[var(--text-heading)] disabled:opacity-60">
										<Download className="size-4" />{busy === 'scenes' ? 'Packing…' : 'Download scenes (.zip)'}
									</button>
								</div>
							)}
							</BackupRestore>
						</div>
							<div className="flex flex-col gap-2">
							<div className="flex items-center justify-between gap-2">
								<GroupLabel icon={<ShieldCheck className="size-3.5" />}>Stored in this browser</GroupLabel>
								{gov && gov.totalBytes > 0 && <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-heading)]">{fmtBytes(gov.totalBytes)} total</span>}
							</div>
							<p className="text-xs text-muted-foreground">{storedHereLine()}</p>
							{gov?.local.warn && gov.decksInLocal && (
								<div role="status" data-testid="local-quota-warning" className="flex gap-2.5 rounded-xl border border-[var(--warn)] bg-card px-3 py-2.5">
									<TriangleAlert className="size-4 translate-y-0.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
									<div className="flex flex-col gap-0.5 text-xs leading-relaxed text-muted-foreground">
										<div className="font-semibold text-[var(--text-heading)]">Deck storage is {Math.round(gov.local.fraction * 100)}% full</div>
										<div>This browser keeps deck text and settings in one small space: {describeLocalUse(gov.local)}. When it fills, deck edits stop saving. Download a backup above, then delete decks you no longer need.</div>
									</div>
								</div>
							)}
							<div className="flex flex-col gap-2.5">
								<GovRow
									icon={<FolderTree className="size-4" />}
									title="Decks"
									description="Every deck in your switcher — edited source, checkpoints, and chat threads, and the photos kept to a single deck. Resets to the built-in starter decks."
									stat={gov ? `${gov.decks.count} deck${gov.decks.count === 1 ? '' : 's'}${gov.decks.bytes ? ` · ${fmtBytes(gov.decks.bytes)}` : ''}` : undefined}
									armed={govArmed === 'decks'}
									busy={govBusy === 'decks'}
									onArm={() => setGovArmed('decks')}
									onConfirm={() => clearCategory('decks', clearDecksAndTheirPhotos, 'Decks cleared — back to the starter set.')}
									onCancel={() => setGovArmed(null)}
								/>
								<GovRow
									icon={<FileBox className="size-4" />}
									title="Library assets"
									description="Saved palettes, layouts, finishes, reference docs, and photos. Clearing this deletes your photos too."
									stat={gov ? `${gov.library.count} asset${gov.library.count === 1 ? '' : 's'}${gov.library.bytes ? ` · ${fmtBytes(gov.library.bytes)}` : ''}` : undefined}
									armed={govArmed === 'library'}
									busy={govBusy === 'library'}
									onArm={() => setGovArmed('library')}
									onConfirm={() => clearCategory('library', clearLibraryAssets, 'Library cleared.')}
									onCancel={() => setGovArmed(null)}
								/>
								<GovRow
									icon={<KeyRound className="size-4" />}
									title="AI keys"
									description="Your OpenRouter connection and any OpenAI, Gemini or Anthropic key you pasted — removes every key this browser holds; reconnect or paste again any time."
									stat={ai.openRouterReady ? 'connected' : 'not connected'}
									armed={govArmed === 'openrouter'}
									busy={govBusy === 'openrouter'}
									onArm={() => setGovArmed('openrouter')}
									onConfirm={() => clearCategory('openrouter', disconnectAllProviders, 'AI keys removed from this browser.')}
									onCancel={() => setGovArmed(null)}
								/>
								<GovRow
									icon={<Cpu className="size-4" />}
									title="Downloaded models"
									description="On-device AI model files your browser cached after first download (WebLLM / Transformers.js). The next on-device use re-downloads them."
									stat={gov ? `${gov.models.count} cache${gov.models.count === 1 ? '' : 's'}${gov.models.bytes ? ` · ${fmtBytes(gov.models.bytes)}` : ''}` : undefined}
									armed={govArmed === 'models'}
									busy={govBusy === 'models'}
									onArm={() => setGovArmed('models')}
									onConfirm={() => clearCategory('models', clearDownloadedModels, 'Downloaded models cleared.')}
									onCancel={() => setGovArmed(null)}
								/>
								<GovRow
									icon={<Volume2 className="size-4" />}
									title="Narration audio"
									description="Spoken narration Present synthesized and kept on this device, so a deck you've rehearsed presents instantly and without paying for the same lines twice. Clearing it re-synthesizes on the next present."
									stat={gov ? `${gov.narration.count} line${gov.narration.count === 1 ? '' : 's'}${gov.narration.bytes ? ` · ${fmtBytes(gov.narration.bytes)}` : ''}` : undefined}
									armed={govArmed === 'narration'}
									busy={govBusy === 'narration'}
									onArm={() => setGovArmed('narration')}
									onConfirm={() => clearCategory('narration', clearNarrationAudio, 'Narration audio cleared.')}
									onCancel={() => setGovArmed(null)}
								/>
								{gov?.moveBackup && (
									<GovRow
										icon={<Archive className="size-4" />}
										title="Backup from the storage move"
										description="When your photos and videos moved into Feybon's new storage, it saved one backup of your whole workspace first. Download it to keep it, or use it with Restore if anything looks wrong; delete it to free the space."
										stat={fmtBytes(gov.moveBackup.bytes) || undefined}
										armed={govArmed === 'backup'}
										busy={govBusy === 'backup'}
										onArm={() => setGovArmed('backup')}
										onConfirm={() => clearCategory('backup', () => import('./media-vault-move').then((m) => m.deletePreMoveBackup()), 'Backup deleted.')}
										onCancel={() => setGovArmed(null)}
										action={
											<button
												type="button"
												aria-label="Download the backup from the storage move"
												title="Download"
												onClick={() => void import('./media-vault-move').then((m) => m.preMoveBackupZip()).then((zip) => (zip ? downloadBlob('feybon-backup-before-storage-move.zip', zip) : notify('The backup could not be read.', { tone: 'error' })))}
												className="grid place-items-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:text-[var(--text-heading)]"
											>
												<Download className="size-3.5" />
											</button>
										}
									/>
								)}
								<GovRow
									icon={<Database className="size-4" />}
									title="Cache"
									description="Offline app cache — pages, scripts, and fonts. Nothing breaks; the next visit re-caches while online."
									stat={gov ? `${gov.siteCache.count} cache${gov.siteCache.count === 1 ? '' : 's'}${gov.siteCache.bytes ? ` · ${fmtBytes(gov.siteCache.bytes)}` : ''}` : undefined}
									armed={govArmed === 'cache'}
									busy={govBusy === 'cache'}
									onArm={() => setGovArmed('cache')}
									onConfirm={() => clearCategory('cache', clearSiteCache, 'Cache cleared.')}
									onCancel={() => setGovArmed(null)}
								/>
							</div>

							</div>
							<div className="flex flex-col items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--fail,#c0392b)_35%,transparent)] bg-[color-mix(in_srgb,var(--fail,#c0392b)_6%,transparent)] p-3.5">
								<div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--fail,#c0392b)]"><Trash2 className="size-3.5" />Delete everything</div>
								<p className="text-[11.5px] leading-relaxed text-muted-foreground">Clears every category above in one go — decks, Library, OpenRouter, downloaded models, and cache. This can't be undone.</p>
								<button type="button" onClick={() => { setDeleteAllText(''); setDeleteAllOpen(true); }} className="flex items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--fail,#c0392b)_40%,transparent)] bg-[color-mix(in_srgb,var(--fail,#c0392b)_12%,transparent)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--fail,#c0392b)]">
									<Trash2 className="size-3.5" />Delete everything…
								</button>
							</div>

							<Dialog open={deleteAllOpen} onOpenChange={(o) => { if (!deletingAll) setDeleteAllOpen(o); }}>
								<DialogContent alert>
									<DialogHeader>
										<DialogTitle className="flex items-center gap-2 text-[var(--fail,#c0392b)]"><Trash2 className="size-4" />Delete everything?</DialogTitle>
										<DialogDescription>
											This deletes every deck, your whole Library, disconnects OpenRouter, and clears downloaded models + cache — in this browser. It cannot be undone. Type <span className="font-mono font-semibold text-foreground">delete</span> to confirm.
										</DialogDescription>
									</DialogHeader>
									<input
										autoFocus
										value={deleteAllText}
										onChange={(e) => setDeleteAllText(e.target.value)}
										placeholder="delete"
										aria-label='Type "delete" to confirm'
										className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground outline-none focus:border-[var(--fail,#c0392b)]"
									/>
									<DialogFooter>
										<Button variant="outline" onClick={() => setDeleteAllOpen(false)} disabled={deletingAll}>Cancel</Button>
										<Button variant="destructive" disabled={deleteAllText.trim().toLowerCase() !== 'delete' || deletingAll} onClick={deleteEverything}>
											{deletingAll ? 'Deleting…' : 'Delete everything'}
										</Button>
									</DialogFooter>
								</DialogContent>
							</Dialog>
						</div>
					)}

					{section === 'help' && (
						<div className="flex flex-col gap-6">
							{title('help')}
							{/* Guided tours — a shared cross-surface flag the PLAYGROUND's tour reads
							    (playground-tour.js → guided-tour.js). Its only switch used to live in the
							    Drawing Board's settings panel, so when that route was deleted anyone who
							    had turned tours off could never turn them back on. It lives here now. */}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<LifeBuoy className="size-3.5" />}>Guided tours</GroupLabel>
								<label htmlFor="ws-tours" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
									<Switch id="ws-tours" aria-label="Guided tours" checked={tours} onCheckedChange={(next) => { setTours(next); setToursEnabled(next); }} />
									<span className="min-w-0">
										<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Guided tours</span>
										<span className="block text-[11px] text-muted-foreground">First-visit walkthroughs and the “Tour” button on the Playground. Turn off to hide them everywhere.</span>
									</span>
								</label>
							</div>
							{/* Install the app — the Studio IS the app (the manifest launches here).
							    Four honest states; never a dead button. */}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<MonitorDown className="size-3.5" />}>Install the app</GroupLabel>
								{install === 'installed' ? (
									<p className="text-xs text-muted-foreground"><span className="font-semibold text-[var(--text-heading)]">Installed on this device</span> — the icon launches straight into the Studio, and it works offline.</p>
								) : install === 'promptable' ? (
									<div className="flex flex-col gap-2.5">
										<p className="text-xs text-muted-foreground">Put the Studio on your home screen or dock: its own window, its own icon, works offline.</p>
										<button type="button" onClick={doInstall} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2.5 text-[13px] font-semibold text-primary-foreground"><MonitorDown className="size-4" />Install app</button>
									</div>
								) : install === 'ios-manual' ? (
									<div className="flex flex-col gap-1 rounded-xl border border-border bg-card p-3">
										<p className="text-[12.5px] font-semibold text-[var(--text-heading)]">Add to your home screen</p>
										<p className="text-[11px] leading-relaxed text-muted-foreground">iPhone/iPad installs by hand: tap <span className="font-semibold text-[var(--text-heading)]">Share</span> (the square with the arrow), then <span className="font-semibold text-[var(--text-heading)]">Add to Home Screen</span>. The icon launches straight into the Studio and works offline.</p>
									</div>
								) : (
									<p className="text-[11px] leading-relaxed text-muted-foreground">Your browser installs from its own menu — look for “Install app” or “Add to Home Screen”.</p>
								)}
							</div>
							<VersionGroup />
							{(onOpenShortcuts && !phone) || onOpenFeedback ? (
								<div className="flex flex-wrap gap-2">
									{onOpenShortcuts && !phone ? <Button size="sm" variant="outline" onClick={() => { onOpenChange(false); onOpenShortcuts(); }}>Keyboard shortcuts</Button> : null}
									{onOpenFeedback ? <Button size="sm" variant="outline" onClick={() => { onOpenChange(false); onOpenFeedback(); }}>Send feedback</Button> : null}
								</div>
							) : null}
						</div>
					)}

					{section === 'advanced' && (
						<div className="flex flex-col gap-6">
							{title('advanced', 'For finding out why something went wrong. The defaults suit almost everyone.')}
							{/* Performance mode — the person's own say over the device tier. Not behind the
							    diagnostics gate: it changes how the app runs, it is not a developer overlay. */}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<Cpu className="size-3.5" />}>Performance mode</GroupLabel>
								<fieldset aria-label="Performance mode" className="grid min-w-0 grid-cols-3 gap-1 rounded-xl border border-border bg-background p-1">
									{(
										[
											['auto', 'Auto'],
											['full', 'Full'],
											['lite', 'Lite'],
										] as const
									).map(([value, label]) => (
										<button key={value} type="button" aria-pressed={tierChoice === value} onClick={() => chooseTier(value)} className={cn('rounded-lg px-2 py-1.5 text-[12.5px] font-semibold', tierChoice === value ? 'bg-primary text-primary-foreground' : 'text-[var(--text-heading)] hover:bg-[var(--accent-soft)]')}>
											{label}
										</button>
									))}
								</fieldset>
								<p className="text-[11px] text-muted-foreground">Auto picks from this device. Lite keeps every feature but uses less graphics and memory: a simpler loading screen, no blur, smaller previews, and no downloaded on-device models. A browser missing something Feybon needs is declined either way.</p>
							</div>
							{/* Crash reports — its OWN group, not a row inside Diagnostics above,
							    because that whole block sits behind PERF_OVERLAY_AVAILABLE (a GA
							    gate that is expected to go false one day). A crash report is not a
							    developer overlay; it is how an author finds out why their work
							    vanished, and it has to outlive that gate.
							    A SWITCH, and off by default. The module used to argue the opposite in
							    its own comments — "a crash you must opt into recording is a crash you
							    never catch" — and that was a real cost honestly stated, but it was the
							    wrong trade for what this records: a rolling diary of the session on
							    this device, including whatever a third-party library chose to pass to
							    `console.error`. Diagnostics you did not ask for should not be the
							    default, however careful they are. The cost is named in the off copy
							    rather than hidden, so turning it on is an informed choice and the
							    first crash after a fresh install is genuinely not caught.
							    Since the boot toast was removed this group is also the ONLY way in —
							    the sentinel never interrupts anyone, because the endings it can see
							    are mostly the browser unloading an idle tab, and a notice that is
							    usually a false alarm spends the credibility the true one needs.
							    ALWAYS PRESENT, including at zero. The first cut hid the whole group
							    when there was nothing to report — "don't show a permanently-empty
							    row" — and that was wrong for a DIAGNOSTIC. It was reported from a real
							    phone as "I don't see it": a hidden row is indistinguishable from a
							    feature that never shipped, or one that has silently broken.
							    The reports row and the destructive control still appear only when
							    there is something to show or destroy. */}
							<div className="flex flex-col gap-2">
								<GroupLabel icon={<ShieldAlert className="size-3.5" />}>Error log</GroupLabel>
								<label htmlFor="ws-crash-reports" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
									<Switch
										id="ws-crash-reports"
										aria-label="Keep an error log on this device"
										checked={crashOn}
										onCheckedChange={(next) => {
											setCrashOn(next);
											saveSettings({ crashReports: next });
											// TAKE EFFECT NOW, not on the next load. Turning it on mid-session
											// starts the recorder (idempotent); turning it off stops it AND drops
											// the half-written record of the session you were in the middle of —
											// consent withdrawn is not the same as a clean exit. Past reports are
											// left alone; the two-tap control below is how those go.
											if (next) {
												startCrashSentinel();
												notify('Keeping an error log on this device.');
											} else {
												stopCrashSentinel();
												setCrashCount(collectCrashReports(Date.now()).length);
												setCrashStored(crashReportStats().count);
												notify('Stopped the error log.');
											}
										}}
										className="translate-y-0.5"
									/>
									<span className="min-w-0">
										<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Keep an error log on this device</span>
										<span className="block text-[11px] leading-snug text-muted-foreground">
											{crashOn
												? 'Keeps a rolling record on this device: what you were doing, how memory was trending, and every error it saw, including the ones only the console showed. Nothing is sent anywhere. Copy the log to share it, or report a crash through a pre-filled GitHub issue you read and submit yourself. Kept for seven days, then dropped.'
												: 'Off. Nothing is recorded, so a crash that happens now leaves no trail to read. Turn it on and the Studio keeps a rolling record on this device — what you were doing, memory, and the errors it saw — so the NEXT one is diagnosable. It never sends anything anywhere, and it never interrupts you.'}
										</span>
									</span>
								</label>
								{crashStored > 0 && (
									<div className="flex items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
										<span className="min-w-0 flex-1">
											<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">
												{crashCount === 0
													? crashStored === 1
														? '1 recorded session'
														: `${crashStored} recorded sessions`
													: crashCount === 1
														? '1 session ended unexpectedly'
														: `${crashCount} sessions ended unexpectedly`}
											</span>
											<span className="block text-[11px] text-muted-foreground">
												{crashCount === 0
													? 'Nothing in these ended unexpectedly, or they are too recent to tell yet. Kept on this device for seven days.'
													: 'What the Studio was doing, how memory was trending, and every error it saw. Recorded on this device.'}
											</span>
										</span>
										<span className="flex shrink-0 items-center gap-1.5">
											{/* COPY, never send: the log goes to the clipboard and the person decides where it goes
											    (privacy.md). Every stored session, clean ones too: most errors worth a report were
											    caught and survived, so a crash report alone would miss them. */}
											<Button
												size="sm"
												variant="outline"
												onClick={async () => {
													try {
														await navigator.clipboard.writeText(formatErrorLog(Date.now()));
														notify('Error log copied.');
													} catch {
														notify("Couldn't copy the log: this browser refused the clipboard.", { tone: 'error' });
													}
												}}
											>
												Copy log
											</Button>
											{crashCount > 0 && (
											<Button
												size="sm"
												variant="outline"
												onClick={() => {
													// The report sheet lives in StudioShell (it owns the collected
													// reports and their dismissal state); this panel is a sibling, so
													// the hand-off is an event rather than a prop drilled through the
													// whole shell. Close this one first — two stacked bottom sheets on
													// a phone is exactly the pile-up panel.tsx exists to prevent.
													onOpenChange(false);
													dispatchEvent(new CustomEvent(OPEN_CRASH_REPORT_EVENT));
												}}
											>
												View
											</Button>
											)}
											{/* The SAME two-tap delete the Library and Storage and backup use — HARD
											    RULE #15: one delete affordance, not a bespoke one per surface. */}
											<DeleteBtn
												armed={crashArmed}
												onArm={() => setCrashArmed(true)}
												onCancel={() => setCrashArmed(false)}
												onConfirm={() => {
													clearCrashReports();
													setCrashArmed(false);
													setCrashCount(0);
													setCrashStored(crashReportStats().count);
													notify('Error log cleared.');
												}}
												label="error log"
											/>
										</span>
									</div>
								)}
							</div>
							{/* Diagnostics — the live performance overlay. Off by default; the
							    switch drives the shared cross-surface pref, so it also governs
							    the Playground and mirrors the ?perf URL param. */}
							{PERF_OVERLAY_AVAILABLE && (
								<div className="flex flex-col gap-2">
									<GroupLabel icon={<Cpu className="size-3.5" />}>Diagnostics</GroupLabel>
									<label htmlFor="ws-perf-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
										<Switch id="ws-perf-overlay" aria-label="Performance overlay" checked={perfOverlay} onCheckedChange={(next) => { setPerfOverlay(next); setPerfOverlayEnabled(next); notify(next ? 'Performance overlay on — live render, vitals & runtime.' : 'Performance overlay off.'); }} />
										<span className="min-w-0">
											<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Performance overlay</span>
											<span className="block text-[11px] text-muted-foreground">A live on-screen readout: render-pipeline timings (engine, sanitize, frame, fit), Core Web Vitals, and runtime FPS/memory. Drag to reposition; measured by your own browser.</span>
										</span>
									</label>
									{READALOUD_OVERLAY_AVAILABLE && (
										<label htmlFor="ws-readaloud-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-readaloud-overlay" aria-label="Read-aloud diagnostics" checked={readAloudOverlay} onCheckedChange={(next) => { setReadAloudOverlay(next); setReadAloudOverlayEnabled(next); notify(next ? 'Read-aloud diagnostics on.' : 'Read-aloud diagnostics off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Read-aloud diagnostics</span>
												<span className="block text-[11px] text-muted-foreground">A live readout in Present while narrating: active voice/model, AudioContext state, sync (spoken vs. cues), cadence drift, and a per-sentence trace. Drag to reposition; also via <code>?readaloud-debug=1</code>.</span>
											</span>
										</label>
									)}
									{VIZ_OVERLAY_AVAILABLE && (
										<label htmlFor="ws-viz-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-viz-overlay" aria-label="Viz diagnostics" checked={vizOverlay} onCheckedChange={(next) => { setVizOverlay(next); setVizOverlayEnabled(next); notify(next ? 'Viz diagnostics on.' : 'Viz diagnostics off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Viz diagnostics</span>
												<span className="block text-[11px] text-muted-foreground">A live readout on the slide you're editing: SVG chart paint (map/quadrant/radar/…) that resolved to black because a themed color dropped — a scoping or token break. The on-device twin of the <code>check:render</code> CI guard; also via <code>?viz</code>.</span>
											</span>
										</label>
									)}
									{FIDELITY_OVERLAY_AVAILABLE && (
										<label htmlFor="ws-fidelity-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-fidelity-overlay" aria-label="Preview fidelity" checked={fidelityOverlay} onCheckedChange={(next) => { setFidelityOverlay(next); setFidelityOverlayEnabled(next); notify(next ? 'Preview fidelity on.' : 'Preview fidelity off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Preview fidelity</span>
												<span className="block text-[11px] text-muted-foreground">A live readout of how the slide you're editing was rendered: which route ran (that slide alone, or the whole deck), which deck-wide fact forced it, and the page/section position it was handed — plus an on-demand diff against the full-deck render. Reach for it when a page number, a progress rail, or a panel color looks wrong. The on-device twin of <code>npm run equiv</code>; drag to reposition, also via <code>?fidelity</code>.</span>
											</span>
										</label>
									)}
									{VIEWPORT_DEBUG_AVAILABLE && (
										<label htmlFor="ws-viewport-debug" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-viewport-debug" aria-label="Viewport debug" checked={viewportDebug} onCheckedChange={(next) => { setViewportDebug(next); setViewportDebugEnabled(next); notify(next ? 'Viewport debug on — live layout/visual-viewport geometry.' : 'Viewport debug off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Viewport debug</span>
												<span className="block text-[11px] text-muted-foreground">A live readout of the geometry headless CI can't see: layout viewport, visual viewport (size + offset), what <code>svh</code>/<code>dvh</code>/<code>lvh</code> resolve to on this device, the cinema stage height, and the preview frame's rect. Drag to reposition; also via <code>?vvdebug</code>.</span>
											</span>
										</label>
									)}
									{STORAGE_OVERLAY_AVAILABLE && (
										<label htmlFor="ws-storage-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-storage-overlay" aria-label="Storage overlay" checked={storageOverlay} onCheckedChange={(next) => { setStorageOverlay(next); setStorageOverlayEnabled(next); notify(next ? 'Storage overlay on.' : 'Storage overlay off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">Storage overlay</span>
												<span className="block text-[11px] text-muted-foreground">A live readout of the client-side state that accumulates in a normal profile but not in private browsing: storage-quota usage, your localStorage footprint by category (decks, checkpoints, chats, snapshots), the service-worker cache entry counts, and the O(n) boot scan cost that slows reloads as it fills. Drag to reposition; also via <code>?storage</code>.</span>
											</span>
										</label>
									)}
									{SYSTEM_OVERLAY_AVAILABLE && (
										<label htmlFor="ws-system-overlay" className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
											<Switch id="ws-system-overlay" aria-label="System panel" checked={systemOverlay} onCheckedChange={(next) => { setSystemOverlay(next); setSystemOverlayEnabled(next); notify(next ? 'System panel on — what Feybon sees of this device.' : 'System panel off.'); }} />
											<span className="min-w-0">
												<span className="block text-[12.5px] font-semibold text-[var(--text-heading)]">System panel</span>
												<span className="block text-[11px] text-muted-foreground">What Feybon sees of this device: browser, graphics, memory, CPU cores, storage and network, the tier it runs in (Full or Lite) and why, a speed test, and a report you can copy into a bug report. Drag to reposition; also via <code>?system</code>.</span>
											</span>
										</label>
									)}
								</div>
							)}
						</div>
					)}
				</div>
			</SettingsFrame>
		</PanelSheet>
	);
}
