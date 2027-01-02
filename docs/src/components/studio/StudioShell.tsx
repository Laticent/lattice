import { AlertTriangle, ArrowLeftToLine, ArrowRightToLine, BookMarked, Braces, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Ellipsis, Eye, EyeOff, FileBox, FileDown, FileSliders, FileText, Focus, GalleryVerticalEnd, Gauge, History, Keyboard, Layers, ListChecks, Menu as MenuIcon, Monitor, MonitorPlay, Moon, PanelLeftClose, PanelRightClose, PencilLine, PencilRuler, Play, Plus, Printer, Redo2, Save, Settings2, Settings as SettingsCog, Shapes, Share2, SlidersHorizontal, Sparkles, Sun, SunMoon, TextSearch, Trash2, Undo2, Upload, UsersRound, Wand2, X } from 'lucide-react';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { pluginKindEntries } from '@/lib/compose/plugin-kind-entries';
import { OPEN_FEEDBACK_EVENT } from '@/lib/feedback-intent';
import { samplesBaseFor } from '@/lib/samples-base';
import './asset-render-hook';

import { ErrorBoundary } from '@/components/ErrorBoundary';
import { BrandName } from '@/components/site/BrandLockup';
import { FeedbackSheet } from '@/components/site/FeedbackSheet';
import { paletteLabel } from '@/components/site/PaletteSelectItems';
import { applyEdit as applyDeckEdit, sliceSlide } from '@/components/studio/ai/mastro-edits.js';
import { REFINE_ACTIONS } from '@/components/studio/ai/refine.js';
import { setSpendDeck } from '@/components/studio/ai/spend.js';
import type { StripActions, StripVia } from '@/components/studio/strip-actions';
import type { StripActionId, StripMenuState, StripShortcut } from '@/components/studio/strip-actions/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
	DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FireOnceButton } from '@/components/ui/fire-once-button';
import { HelpTip } from '@/components/ui/help-tip';
import { Input } from '@/components/ui/input';
import { Frozen, ScrollTopOnMount, useEverTrue, useShowCount } from '@/components/ui/keep-mounted';
import { PanelBody, PanelDrillBack, PanelEmpty, PanelHeader, PanelNav, PanelSheet, PINNED_FIELD_ROW, SETTING_CONTROL_COL, SETTING_LABEL_COL, SETTING_ROW, SETTING_SCOPE } from '@/components/ui/panel';
import { PanelResetButton, PanelSearchButton } from '@/components/ui/panel-actions';
import { PillTabs } from '@/components/ui/pill-tabs';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { ResizableSplitPanel } from '@/components/ui/resizable-split-panel';
import { Separator } from '@/components/ui/separator';
import { filteringProps, SettingsBasicFoot, SettingsBlock, SettingsFind, SettingsNoMatch, SettingsScope, SettingsSection, SettingsSectionTabs, SettingsTierSwitch, SettingsToolbar, useSettingsHit, useSettingsQuery } from '@/components/ui/settings-view';
import { Toaster } from '@/components/ui/sonner';
import { Switch } from '@/components/ui/switch';
import { toolbarClass } from '@/components/ui/toolbar';
import { Tip } from '@/components/ui/tooltip';
import { type SplitSide, useResizableSplit } from '@/components/ui/use-resizable-split';
import { Announce } from '@/lib/announce';
import { messageForFailure } from '@/lib/chunk-load';
import { CODE_APPROVALS_KEY, codePackagesStamp, PREVIEW_PAINTED, setCodePackages, setPlugins, setWaits } from '@/lib/code-packages/entry';
import { forgetWaits, waitKey, waitMarkup, withWaits } from '@/lib/code-packages/wait';
import { type CrashReport, collectCrashReports, breadcrumb as crashCrumb, noteError as noteCrashError, OPEN_CRASH_REPORT_EVENT, setCrashContext } from '@/lib/crash-sentinel';
import { isTypingTarget, shellKeyAction, zoomKeyAction } from '@/lib/deck-nav';
import { buildDeckIndex, type DeckIndex, deckOutliner } from '@/lib/deck-outline';
import type { CarriedColumn } from '@/lib/deck-outline/caret-line';
import { pinnedMode, resolveDeckTheme } from '@/lib/deck-theme';
import { DEFAULT_DELIVERY, DELIVERY_NAMES, frontMatterDelivery } from '@/lib/delivery-names';
import { externalPluginsVersion, setExternalPlugins, subscribeExternalPlugins } from '@/lib/editor-diagnostics.js';
import { createFilo } from '@/lib/filo';
import { createFocusHub } from '@/lib/fuoco/hub';
import { flatPart, partStart, partText, type UnitId, unitText } from '@/lib/fuoco/outline';
import { placeAt } from '@/lib/fuoco/place';
import { useFocus } from '@/lib/fuoco/react';
import { applyTag, catalogFromLayouts, type LensDef, type LensRegistry, lensIndices, parseLensRegistry, taggedLensIds, upsertLensRegistry } from '@/lib/lente-host';
import { fillFromConnections, SELECTION_FILLED_EVENT } from '@/lib/model-selection.js';
import { normalizeSourceText } from '@/lib/normalize-source-text';
import { ACTION_DURATION, actionLive, actionRaise, dismissActionNotice, dismissNotice, LAPSE_GRACE, type NoticeHandle, notify, notifyAction, notifySticky } from '@/lib/notify';
import { analysisText } from '@/lib/payload-elision';
import { followDeckAdmission, PLUGIN_DEFAULTS_EVENT } from '@/lib/plugin-admission';
import { followReader, type ReadingLayout } from '@/lib/reading-follow';
import { termEntries } from '@/lib/resolve-narration';
import { DEFAULT_PACE, PACE_NAMES } from '@/lib/resolve-pace';
import { DEFAULT_PALETTE, toggleMode as toggleDocMode } from '@/lib/site-chrome';
import { slideFrameShadow } from '@/lib/slide-frame';
import type { SparkFitReport } from '@/lib/spark-fit';
import { BUILD_TAG, useVersionLine } from '@/lib/use-app-version';
import { type Breakpoint, hasFinePointer, readBreakpoint, readLandscapePhone, useBreakpoint, useLandscapePhone } from '@/lib/use-breakpoint';
import { cn } from '@/lib/utils';
import { applyReadAloudDebugParam } from '@/playground/readaloud-overlay-prefs';
import { type SingleSlideOptions, setCalloutGrid, suspendScaleObservers } from '@/playground/single-slide-render';
import { onToursEnabledChange, toursEnabled } from '@/playground/tour-prefs.js';
import { collageDragged } from '../../../../lib/core/collage-tap.mjs';
import { paginateOn } from '../../../../lib/core/meta-keys.mjs';
import settingsBlockFold from '../../../../lib/core/settings-block-fold.js';
import stalePaletteKey from '../../../../lib/core/stale-palette-key.js';
import finishKeyMerge from '../../../../lib/finishes/finish-key-merge.js';
import { isBlankDeck } from '../../lib/deck-empty';
import { type PresentLens, slideTitle, splitSlides, unknownLayouts, usedLayouts } from '../../lib/deck-lint';
import { activeDrawing, DRAWINGS } from '../../lib/drawing-catalog';
import { frontMatterBlock, getFrontMatter, getFrontMatterName, innerFrontMatter, mergeClassTokens, parseFinishOverride, removeClassTokens, setFrontMatterTerms, stripFrontMatter, type TermEntry, writeFrontMatterLine } from '../../lib/front-matter';
import { activeMotionSpeed, activeMotionStyle, MOTION_SPEED_ENTRIES, MOTION_STYLE_ENTRIES } from '../../lib/motion-catalog';
import { attachPreviewZoom, type PreviewZoomHandle } from '../../lib/preview-zoom';
import { settingLabel } from '../../lib/setting-label';
import { canEditClass, getClassTokens } from '../../lib/slide-directives';
import { hoverCodeCopyAt, tapCodeCopyAt } from '../../playground/code-copy-host.js';
import { hoverCollageAt, tapCollageAt } from '../../playground/collage-host.js';
import { attachLinkHold, noSelect } from '../../playground/link-hold-host.js';
import { frameSettled } from '../../playground/link-host.js';
import { attachLinkPress, type LinkPressHandle } from '../../playground/link-press';
import { tapVideoAt } from '../../playground/video-overlay.js';
import { type AgendaAxis, agendaLabel, agendaOptions, agendaValue, parseAgenda } from './agenda';
import { estimateUsd } from './ai-cost';
import { ALIGN_HORIZONTAL, ALIGN_VERTICAL, readAlign, writeAlign } from './align-catalog';
import { AutoIcon, autoHeadLabel } from './auto-mark';
import { bootPhonePane, type PhonePane, readPhonePane, readStartTop, START_TOP_FALLBACK, writePhonePane, writeStartTop } from './boot-pane';
import { AUTO_VALUE, autoSelected, type CatalogGroup, CatalogSelect, catalogOptions, withAutoHead } from './CatalogSelect';
import { CommandPalette } from './CommandPalette';
import type { ComposeChangeMeta, ComposeHandle, EmptyState, LayoutRequest, PaneRequest } from './ComposeView';
import { CARD_TAG_ROWS, cardTagOptionLabel } from './card-tag-rows';
import type { ChatApplyOpts, ChatDraft } from './change-card-types';
import { activeChartFinish, CHART_FINISHES, DEFAULT_CHART_FINISH } from './chart-finish-catalog';
import { chartFinishValue, deckChartFinish } from './chart-finish-value';
import { onCheckpointsChanged, onCheckpointWriteError } from './checkpoint-store';
import { ActivityRail, type AssistantPaneId, BAR_CONTROL, BAR_RULE, BarIcon, ComposeSkeleton, DECK_META_SLOT, EDIT_FIT, EDIT_FIT_LEVELS, EDIT_MODE_LABEL, EDIT_MODES, EditModeToggle, EditorSkeleton, HOME_HREF, isAssistantPane, isSettingsPane, PANE_NAME, PANE_RAIL_LABEL, PostureDial, type SettingsPaneId, SlideCount, SlideNavigator, type StudioPaneId } from './chrome-parts';
import { activeClaim, CLAIMS } from './claim-catalog';
import type { CoachAssessment, CoachCard, DeckScorecard } from './coach/coach-core';
import type { FindingFixState } from './coach/FindingCard';
import { PHOTO_RULE, usePhotoContrast } from './coach/photo-contrast-watch';
import { rankFindings } from './coach/rank';
import { listStudioComponents, type StudioComponent } from './component-library';
import { DeckRenameField } from './DeckRenameField';
import { DeckThemePicker } from './DeckThemePicker';
import { CARD_TAG_AXES, type CardTagAxis, cardTagDeckValue, deckCardTag, deckFinishAxes, deckImageCard, FINISH_MASKS, FINISH_STRENGTHS, finishWords, type ImageCardAxis, imageCardDeckValue, imageCardWords } from './deck-axes';
import { useDeckFileDrop } from './deck-drop';
import { deleteTargetName, flatOfSlide, isHiddenAt, renderedCount, replaceSlide, type SlideAt } from './deck-ops';
import { keyEntries, keysDiffer, revertKeys, touchedKeys } from './deck-reset';
import { deckHitsFor } from './deck-search-palette';
import { DECKS, type StudioDeck } from './decks';
import { DOCK, idealDockLayout } from './dock-layout';
import { DRAWER_LABEL } from './drawer-label';
import type { EditorChange, EditorHandle } from './Editor';
import { EmptyDeckStart } from './EmptyDeckStart';
import { lightEarly, pressEarly } from './early-press';
import type { CompletionVocab } from './editor-complete';
import { readTypedText } from './editor-typed-text';
import { activeEyebrow, EYEBROWS } from './eyebrow-catalog';
import { FeybonMark } from './FeybonMark';
import { finishSelectGroups, finishSwatchFor, type SavedFinishMenuEntry } from './FinishPicker';
import { FocusedPreview } from './FocusedPreview';
import type { FoundrySeed } from './Foundry';
import type { FeybonImport } from './feybon-file';
import { activeFinish } from './finish-catalog';
import { coerceRecipe, generateSwatch as finishSwatch, generateFinishCss, mergeFinishOverride } from './finish-generate';
import { deleteStudioFinish, listStudioFinishes, type StudioFinish } from './finish-library';
import { afterFirstSlideAndPause, firstSlideShown, heldWarmPanels, markFirstSlideShown, noteActivity, useFirstSlideShown, whenQuiet } from './first-slide';
import { activeFit, FIT } from './fit-catalog';
import { activeHeadingRule, HEADING_RULES } from './heading-rule-catalog';
import { activeHeadlineAlign, HEADLINE_ALIGNS } from './headline-align-catalog';
import { IntentTag } from './IntentTag';
import { ChatIcon, FeedbackIcon, LensIcon, PreviewIcon } from './icons';
import { CardBackingControl } from './image-card-backing';
import { IMAGE_CARD_DEFAULT_LABEL, IMAGE_CARD_ROWS, imageCardOptionLabel } from './image-card-rows';
import { isIOSLike } from './ios-like';
import { LANG_AUTO, LanguageSelect } from './LanguageSelect';
import type { TagChange } from './LensesPanel';
import { LoadingPresentCover } from './LoadingPresentCover';
import { lazyPanel, PanelLoader, useLatch, warmPanels as warmPanelsNow } from './lazy-panel';
import { ARCHETYPES as LENS_ARCHETYPES } from './lens-archetypes';
import { LENSES, LensPicker, lensEntriesFrom } from './lens-picker';
import { LESSONS } from './lessons/catalog';
import { doneLessons, markOffered, wasOffered } from './lessons/progress';
import { RESERVED_LAYOUT_NAMES, RESERVED_PALETTE_NAMES } from './library/reserved-names';
import { followBus, type PresentPlace, rowIdOf, useAppliedKey, useFollowRow, useViewKey, ViewKey } from './live/follow-bus';
import { FOLLOW_GHOST, FollowChip } from './live/follow-ui';
import { LeaveLiveDialog } from './live/LeaveLiveDialog';
import { afterLeaveAsk, type LeaveAsk } from './live/leave-ask';
import { liveColor } from './live/live-model';
import { liveSourceBridge } from './live/live-source-bridge';
import { type Click, type LiveCollab, type LiveLook, type LiveRecords, NO_RECORDS, type Placer } from './live/live-store';
import type { Known } from './live/text-carry';
import { storedLiveName, useLiveSession } from './live/use-live-session';
import { LoadFailedShell } from './load-failed-shell';
import { LOGO_PLACEMENT_HIDES, type LogoAxis, logoLineValue, logoWordLabel, logoWordOptions, logoWordsOf, parseLogoWords, splitLogoLine } from './logo-words';
import { MotionTargets } from './MotionTargets';
import type { Finding, MastroStatus, RefineActionId } from './mastro';
import { seedStatus } from './mastro-seed';
import { readTargets, setSlideMotionOff } from './motion-sheet';
import { NewSlideButton, type NewSlideSide } from './NewSlideButton';
import { takeNewcomerBake } from './newcomer-bake';
import { Gate, GateOpen, useGateChange, useOpenGate, WhenShut } from './open-gate';
import { DEFAULT_STAMP_SHAPE, DEFAULT_STATUS_SHAPE, glyphs, imageGlyph, logoGlyph, optionGlyph, SizeChip, tagGlyph } from './option-glyphs';
import { previewPageRuns, useDeckPages } from './page-runs';
import { mayHavePaneSlides } from './pane-probe';
import type { PanelEditSession } from './panel-session';
import { ChatShell, LensesShell, LibraryShell, ShareShell, type SlideBaseline, SlidePickerShell, SlideSettingsShell, WorkspaceShell } from './panel-shells';
import type { Fix } from './photo-verdict';
import { checkedBlocks, type PluginCheck, uncheckedTitles } from './plugin-checks';
import { deleteStudioPlugin, listStudioPlugins, type StudioPluginRecord } from './plugin-library';
import { PreviewOverlays } from './preview-overlays';
import { PreviewPool } from './preview-pool';
import { PREVIEW_CHROME, PREVIEW_RECT_KEY, STUDIO_SPLIT_KEY, STUDIO_SPLIT_PANEL_IDS } from './preview-rect';
import { type ProgressTrackAxis, parseProgressTrack, progressTrackLabel, progressTrackOptions, progressTrackValue } from './progress-track';
import { ReshapePicker } from './ReshapePicker';
import type { LayoutEntry } from './SlidePicker';
import { SlideRail } from './SlideRail';
import { StudioMenuBody } from './StudioMenuBody';
import { listStudioScenes, type StudioScene } from './scene-library';
import { ScrollFade } from './scroll-fade';
import { SearchBar, WhileSearching } from './search-bar';
import { createDockSlot, SettingsDock } from './settings-dock';
import { SETTINGS_SECTION_EVENT } from './settings-map';
import { COMMENTS_EVENT, importComments, listComments, mergeSessionComments, setCommentRelay } from './slide-comments';
import { activeSlideCorners, SLIDE_CORNERS } from './slide-corners-catalog';
import { deckCaption, sizeRatio } from './slide-size';
import { hasDrawnFence } from './slide-thumb';
import type { StudioMenuRowId } from './studio-menu';
import { applyDeckTheme, clearThemeOverrides, deckFinishName, deckScalar, registerValue, THEME_ENTRIES, themeAutoLabel, themeBaseline, themeChanges, themeOf, themeRecommendation, writeFinishWord, writeRegister, writeSpectrumAxis } from './theme-register';
import { LIFTED_MOBILE_OFFSET, LIFTED_OFFSET } from './toast-lift';
import { lensStart, lensViewChunks, useLensEditorSample } from './use-lens-view';

// The chat's draft preview, loaded on first use: it is a second renderer, and only an author previewing an AI
// change needs it (the Studio's eager bundle is budgeted, docs/route-budget.json).

import { STUDIO_FENCES } from '../../../../lib/plugins/studio.generated.mjs';
import { CARD_SPECTRA } from './card-spectrum-catalog';
import { CARD_SPECTRUM_EDGES } from './card-spectrum-edge-catalog';
import { deckSignature, dropStaleSavedSlide, paintedSavedSlide, SAVED_SLIDE_QUIET_MS } from './saved-slide-core';
import { applyVariant } from './slide-variants';
import { SPECTRA } from './spectrum-catalog';
import { SPECTRUM_EDGES } from './spectrum-edge-catalog';
import { parseSpectrum, renderedSpectrum, type SpectrumAxis, type SpectrumKey, spectrumDefault } from './spectrum-keys';
import { SPECTRUM_WEIGHTS } from './spectrum-weight-catalog';
import { STORAGE_REFUSED_EVENT } from './storage-events';
import { runFormatCode, type StudioCommand } from './studio-commands';
import { commitSource, historyInput, isMacLike, LOAD, type SetSource, type SourceIntent, type StampedIntent, slideBoundary, timed, type UndoVerb, undoChord, undoOwner } from './studio-filo';
import { deckOutputLang, languageLabel, resolveSupported } from './studio-language';
import { chatPanel, crashReportPanel, DIAGRAMS_USED_KEY, drawerPanel, FOUNDRY_USED_KEY, lensesPanel, libraryPanel, liveCornerPanel, liveLobbyPanel, livePanel, livePillPanel, livePointersPanel, STUDIO_PANELS, sharePanel, slidePickerPanel, slideSettingsPanel, workspacePanel } from './studio-panels';
import { awayDeck as awayDeckStore, type Checkpoint, checkpointMeta, createDeck, DECK_LIST_EVENT, DECKS_CLEARED_EVENT, deckLabels, deckLoaded, deckMetaFor, deckSourceFor, decksReady, deckWebOrigins, deleteDeck as deleteDeckStore, type EditMode, endWait, hasAnswerAfterConnect, hasStoredPosture, isDeckListKey, loadBootCaret, loadBootDeck, loadBootSlide, loadCheckpoints, loadDeckList, loadSettings, loadSettingsTier, loadSettingsView, loadSource, markBackupNudged, CHAT_CARD_NO_ENTRY as NO_ENTRY, newDeckFromQuery, onSourceWriteError, type Posture, purgeAwayDecks, purgeDeckDelete, relabelCheckpoint, resolveTitle, restoreDeckDelete, retitleSource, SETTINGS_EVENT, type SettingsPanelTier, type SettingsPanelView, STAGED_DELETES_EVENT, saveActiveDeck, saveCheckpoint, saveCheckpointDurably, saveCheckpointWithId, saveSettings, saveSettingsTier, saveSettingsView, saveSource, setDeckLabel, setDeckWebOrigins, shellWritesHeld, shouldNudgeBackup, sourceToOpen, stageDeckDelete, stagedAt, stagedDeckDeletes, storedTitleFor, textAwaited, titleFromSource } from './studio-store';
import { CONTENT_SWITCH_TOKENS, CONTENT_SWITCHES, type ContentSwitch, type SwitchState, switchState } from './switch-controls';
import { BUILTIN_PALETTES, themeSelectGroups } from './ThemePicker';
import { deleteStudioTheme, listStudioThemes, type StudioTheme } from './theme-library';
import { DEGRADED_TOAST_MS } from './toast-duration';
import { DEFAULT_TOUR, nextTour, TOURS, tourMeta } from './tours';
import { TRIM_SPECTRA } from './trim-spectrum-catalog';
import { deckTypography, TYPOGRAPHY_OPTIONS, withTypography } from './typography';
import type { UndoDoorbell } from './undo-doorbell';
import { deckReadable, noSteps, onceRead, saveSharedCopy, useBootText, useDeckWait } from './use-deck-wait';
import { useLocalSave } from './use-local-save';
import { useRowFit } from './use-row-fit';
import { noteSurfaceFailure, useSlideMap } from './use-slide-map';
import { useStudioDemo } from './use-studio-demo';
import { useStudioLesson } from './use-studio-lesson';
import { useTurnHold } from './use-turn-hold';
import { useWaitingWordsNotice } from './use-waiting-words-notice';
import { defaultVenue, familyForAspect, deckVenue as readDeckVenue, smallerVenue, type VenueName, venueOption, venueOptionsFor, withVenue } from './venue';
import { WebImagesNotice } from './WebImagesNotice';
import { mayReferenceWebImage } from './web-image-hint';
import type { WebImageSummary } from './web-images';
import { markWelcomed, shouldAutoWelcome } from './welcome-state';
import { takeRestoreReport } from './workspace-backup-meta';
import { workspaceLensConfig } from './workspace-lenses';

// The Plugins tab is found by what it covers: every fence plugin's name and its fence's label, from the manifests.
const PLUGIN_TAB_KEYWORDS = ['plugins extensions diagrams import list', ...new Set(STUDIO_FENCES.flatMap((f) => [f.plugin.replace(/-/g, ' '), f.label.toLowerCase()]))].join(' ');

// A listed plugin's block waits as its afterimage, not its fence source, until the door holds the plugins (D1).
setWaits({ withWaits, waitMarkup, waitKey });

// Set by the docs build's `define` (astro.config.mjs): true only in the end-to-end build.
declare const __FEYBON_E2E_HOOKS__: boolean | undefined;
const E2E_HOOKS = typeof __FEYBON_E2E_HOOKS__ !== 'undefined' && __FEYBON_E2E_HOOKS__;

/** A `storage` event that can change this browser's code approvals: the approvals key, or `null`, which is another tab
 *  clearing this browser's storage, approvals with it (#3292). */
export function approvalsMayHaveChanged(key: string | null): boolean {
	return key === CODE_APPROVALS_KEY || key === null;
}

// The warm-up queue, held while the chat renders a draft (first-slide.ts `holdWarmUps`).
const warmPanels = heldWarmPanels(warmPanelsNow);


// The Foundry studio (theme / component / finish making) is a large,
// self-contained subtree — FinishStudio, LayoutStudio, CodeField, the manifest
// completion, and its own big lucide-icon set — reached only via the
// `view === 'foundry'` tab. Code-split it so its ~chunk stays out of the
// initial Studio island payload (the heaviest thing a mobile user waits on) and
// loads on first open. It's already mount-on-view, so this is a drop-in.
// The first open also records that this browser uses Foundry, which is what lets the idle
// warm-up fetch it on later visits (`studio-warm.ts`).
const Foundry = React.lazy(() => {
	try {
		localStorage.setItem(FOUNDRY_USED_KEY, '1');
	} catch {}
	return import('./Foundry').then((m) => ({ default: m.Foundry }));
});

// Read · Article — the deck as prose, in the TOP-LEVEL DOM so a reader-mode extractor
// (Firefox's shake-to-summarize, Safari Reader, the Edge/Chrome reading modes) can
// actually see it; every other slide surface here is inside a srcdoc iframe, which those
// tools never look into. Code-split for the same reason Foundry is: it pulls the engine
// render and the player-core bundle, and the /studio route has no eager budget to spare.
// The clip notice and its split helper load the first time a slide clips at a venue (ClipNotice.tsx).
// The Plugins tab pulls the plugin grammar and the admission kernel (lib/plugins/host-grammar.mjs);
// lazy, so they load when the tab is shown rather than in the Studio's startup JavaScript
// (docs/route-budget.json — eagerly it cost the studio route 7.6 KB gz).
// The feedback popup's "Attach the error log" (#4243): lib/error-log.ts loads only when someone ticks it.
const loadErrorLog = () => import('@/lib/error-log').then((m) => m.formatErrorLog(Date.now()));
const PluginsSettings = React.lazy(() => import('./PluginsSettings').then((m) => ({ default: m.PluginsSettings })));
// The Deleted tab of the version-history sheet (the vault's Trash): loaded only when that tab is shown.
const DeletedList = React.lazy(() => import('./DeletedList'));
// Shown once on a first visit and once at the end of the welcome tour, so it rides its own chunk.
const WelcomeCard = React.lazy(() => import('./WelcomeCard').then((m) => ({ default: m.WelcomeCard })));
const FindBar = React.lazy(() => import('./FindBar'));
const LayoutMenuHost = React.lazy(() => import('./LayoutMenu').then((m) => ({ default: m.LayoutMenuHost })));
const ClipNotice = React.lazy(() => import('./ClipNotice').then((m) => ({ default: m.ClipNotice })));
// The review of an edit made outside Feybon (Drive sync, §6.4): loaded only behind the Drive flag.
const OutsideReviewHost = React.lazy(() => import('./OutsideReview'));
// The slide map is loaded when the reader first turns it on (the eager bundle is budgeted).
const StudioMap = React.lazy(() => import('./StudioMap'));
const ReadArticle = React.lazy(() => import('./ReadArticle').then((m) => ({ default: m.ReadArticle })));
// The icon grid (and the icons' data it fetches on open) loads only when an author opens it.
const IconGrid = React.lazy(() => import('./IconGrid').then((m) => ({ default: m.IconGrid })));

// Editor (CodeMirror) is the single largest passenger on the cold hydration path —
// ~196KB gz that, statically imported, bundled into the client:only StudioShell island
// and blocked hydration. Lazy-load it: the island now hydrates that much lighter and the
// preview paints (dismissing the SSG instant-shell, which keys on the PREVIEW's first
// render, not the editor) WITHOUT waiting on CodeMirror parse. Source was the DEFAULT
// mode until 2026-11-10 (Compose is now; 2026-11-10-compose-first.md), so its chunk was fetched
// right after load — but off the critical path, streaming in behind the Suspense fallback (measured: requested ~230ms
// after the load event, vs blocking it before). A React.lazy over a forwardRef component
// still forwards `ref` (React 19), so `editorRef` reaches its useImperativeHandle; the
// module is cached after first load, so toggling Source⟷Compose never re-suspends.
// Mirrors the Foundry lazy split above. See
// engineering/decisions/2026-07-19-defer-editor-hydration.md.
const Editor = React.lazy(() => import('./Editor').then((m) => ({ default: m.Editor })));

// ComposeView is the OTHER half of the editor pane, and the heaviest thing left on the
// cold path after the Editor split: ~69KB of its own source plus the whole ProseMirror
// stack (13 vendor modules, ~693KB of source). Since 2026-11-10 it IS the default mode
// (2026-11-10-compose-first.md), and it stays lazy for the reason the Editor is: the preview
// paints without waiting on ProseMirror, and the chunk streams in behind ComposeSkeleton, the
// same placeholder the pre-paint shell draws. On a phone it waits for the first slide, as the
// Editor does (`holdEditor`). Already conditionally rendered, so this is the same drop-in the
// Foundry and Editor splits were. A React.lazy over a
// forwardRef component still forwards `ref` in React 19, so `composeRef` reaches its
// useImperativeHandle. See engineering/decisions/2026-08-17-studio-dynamic-loading-audit.md §9.4.
// Loaded ahead of its first render (a deck still waiting for its text), it draws in that render: a promise, even a settled
// one, would suspend once, and New deck focuses Compose's line inside the tap (`newDeck`).
type ComposeModule = { default: typeof import('./ComposeView').ComposeView };
let composeModule: ComposeModule | null = null;
const loadCompose = (): Promise<ComposeModule> => import('./ComposeView').then((m) => (composeModule = { default: m.ComposeView }));
const composeNow = (m: ComposeModule) =>
	// biome-ignore lint/suspicious/noThenProperty: React.lazy reads a thenable that answers at once without suspending.
	({ then: (done: (m: ComposeModule) => void) => done(m) }) as unknown as Promise<ComposeModule>;
const ComposeView = React.lazy(() => (composeModule ? composeNow(composeModule) : loadCompose()));

// Split out of the #1751 StudioShell-coupling spike — full measurement (-23.8KB gz, -2
// chunks, 29 real e2e tests green) in
// engineering/decisions/2026-08-23-studio-shell-decomposition.md §4. PresentOverlay has no
// forwardRef/imperative handle (unlike Editor/ComposeView above) — StudioShell never holds
// a ref into it — so this is a plain React.lazy with nothing to forward. Present is gated
// by `presentOpen || presentEverOpened` at its render site below, so — unlike Editor,
// which warms unconditionally on Studio mount because it is the default pane — the chunk
// is not fetched at startup: it arrives with the idle warm-up (`studio-warm.ts`), or on the
// first "Present" click if that comes first.
// Present reads the lint core synchronously (slide-notes.ts), so its loader loads it too.
const PresentOverlay = React.lazy(() =>
	Promise.all([import('./PresentOverlay'), import('@/playground/authoring-door.js').then((door) => door.loadAuthoring())]).then(([m]) => ({ default: m.PresentOverlay })),
);

// The Terms list draws only when Deck setup's Speech tab opens, so its chunk (and its icons) stay off the
// Studio's first load (docs/route-budget.json).
const TermsEditor = React.lazy(() => import('./TermsEditor').then((m) => ({ default: m.TermsEditor })));

// The code-package notice renders only once the Library holds a code package (`codeStamp` is empty
// until then), so its chunk is not part of the Studio's first load (docs/route-budget.json).
const CodePackagesNotice = React.lazy(() => import('./CodePackagesNotice').then((m) => ({ default: m.CodePackagesNotice })));



// Deck Inspector pill-tab sections, ORDERED BY LIKELY REACH — the strip is read left
// to right, so the order is the claim about what an author opens this panel for:
// appearance first, then the repeating furniture, then the once-per-deck facts, then
// brand refinement, then the two axes only some decks use at all.
//
// "Marks" is now "Chrome", and the two panels agree. The slide Inspector had called the
// header/footer/page-number furniture Chrome since it shipped while this one called the
// same four controls Marks — and the slide's Status + Decoration tabs (a Draft badge, a
// corner wash) are what the word "marks" actually describes. The two scopes had each
// other's word. Renaming here frees "Marks" for the slide's overlay tabs
// (SlideContext.tsx) and leaves one vocabulary across both scopes.
//
// "General" is new: the deck's name, language and structural facts — set once, not
// styling, and they were sitting in Look for want of anywhere better. It also absorbs
// the old Developer footer disclosure, so there is one place for "things about this
// deck" instead of a tab strip plus a stray expander.
// See engineering/decisions/2026-08-18-settings-panel-coverage-and-ux.md.
type DeckTab = 'look' | 'chrome' | 'content' | 'general' | 'brand' | 'image' | 'motion' | 'speech' | 'plugins';
// There is deliberately NO `DECK_TABS` list here. There was one, and it survived the
// move to `deckSections` as a SECOND hand-kept copy of the same six labels in the same
// order — the exact duplication the slide panel's `sectionDefs` had just collapsed, and
// the decision note claimed this panel had too. The union above catches a value typo; it
// cannot catch a label or an order drift, and a seventh `deckSections` entry added
// without touching the list would render a section unreachable in grouped view. The pill
// strip is derived from `deckSections` at its call site instead.

// The head value for a register with NO named baseline (`stamp-shape:`, `status-shape:`): absent means
// "the engine's own default shape", which is not a value the register can spell. Radix
// Select rejects an empty value, so the head needs a non-empty sentinel.
/** The profile choices offered in the Coach, mirroring lib/authoring/deck-profiles.js.
 *  This lived inside the component under a comment claiming "a pinned test asserts the two
 *  lists stay in step" — there was no such test, and deleting the `teaching` entry (the one
 *  profile the feature exists for) left the suite green. Module-scoped and exported now so
 *  `studio.coach-profile.test.tsx` can pin it against the engine's PROFILE_NAMES for real. */
export const DECK_PROFILE_CHOICES: [string, string][] = [
	['general', 'General'],
	['teaching', 'Teaching'],
	['mission', 'Mission'],
];

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Every deck picker's list and value, through the one Auto-head shape (`withAutoHead`).
 *  `resolved` is what the deck gets with the key absent, so choosing the head hands the
 *  setter that value, and each setter removes the key at it. */
function autoField(current: string, resolved: string, set: (v: string) => void, groups: CatalogGroup[]) {
	return {
		value: autoSelected(current, resolved),
		onValueChange: (v: string) => set(v === AUTO_VALUE ? resolved : v),
		groups: withAutoHead(groups, { value: resolved }),
	};
}

// Offline FALLBACK known-components — used only when the real catalog (the
// `components` prop, the full 53-component manifest) fails to load. The live known
// set is derived from that catalog (see `catalogNames` below); a hardcoded subset
// here would false-flag every layout it omits on a perfectly valid deck.
// Module-level so the reference is stable — the Editor re-inits CodeMirror when
// its `knownLayouts` identity changes, so this must never be an inline literal.
const KNOWN = ['title', 'kpi', 'quote', 'cards-grid', 'agenda', 'big-number', 'stats', 'statement', 'closing', 'q-and-a', 'pricing'];
// Stable empty reference — passed to the editor when inline validation is OFF so
// its linter stands down (an empty known-set flags nothing) without re-creating
// the array each render (which would needlessly rebuild CodeMirror).
const NO_KNOWN: string[] = [];

// The demo's starter deck title — a real, persisted deck deduped on each run and left
// behind for the newcomer (see createDemoFirstDeck).
const DEMO_FIRST_DECK_TITLE = 'My First Deck';
/** How long the start grid waits for a touch tap's click before putting the caret itself. On the iPhone simulator the
 *  click came 142 ms after the release (PR #3436, job 137343373196), with listener lag up to +288 ms on a busy page; a
 *  click later than this still runs and puts the caret again, which is harmless. */
const START_GRID_CLICK_WAIT_MS = 500;
// Slide sizes the engine themes define (@size tokens). `size:` front-matter picks one.
const SIZES = [
	{ value: '16:9', label: 'Widescreen 16 : 9' },
	{ value: '4k', label: '4K (16 : 9)' },
	{ value: 'standard', label: 'Standard 4 : 3' },
	{ value: 'square', label: 'Square 1 : 1' },
	{ value: 'portrait', label: 'Portrait 4 : 5' },
	{ value: 'story', label: 'Story 9 : 16' },
];
/** The size a deck with no `size:` key renders at. */
const DEFAULT_SIZE = '16:9';
// Aspect ratio (w:h) per engine `@size` token — the preview CARD matches the deck's real
// shape, never a hardcoded 16:9. SIZE_RATIO/sizeRatio, ratioText and deckCaption are the shared
// source of truth (also used by the pre-hydration instant shell); see slide-size.ts.
// Relative time for the version-history list (just now / Nm / Nh / Nd).
function timeAgo(ts: number): string {
	const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
	if (s < 45) return 'just now';
	const m = Math.round(s / 60);
	if (m < 60) return `${m}m ago`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h}h ago`;
	return `${Math.round(h / 24)}d ago`;
}
// ── Docked-panel size constants (activity-bar model, 2026-07-06 + the 2026-07-19
// react-resizable-panels migration) ─────────────────────────────────────────
// The desktop chrome is: [ bar ][ Settings ][ Assistant ][ editor ][ preview ].
// The bar is a fixed flex rail OUTSIDE the resizable group; Settings + Assistant
// are ResizablePanels that dock left, editor + preview are the collapsible pair.
// The library enforces each panel's px min itself, so the old narrow-fold budget
// math (BAR_W/HANDLE_W/PAIR_MIN/FOLD_SAFETY/panelBudget → the #721 zero-void
// invariant) is retired — v4's pixel min/max express the same constraint directly.
// Every docked side panel shares ONE contract (DOCK in dock-layout.ts): Settings, the
// Assistant slot (Coach / Chat / Live / Lenses), Library and the tablet Inspector.
// Editor/preview pane MINIMUMS — the width at which the pane's HEADER toolbar stops
// clipping, so "drag to the minimum" never cuts an icon off (it collapses to the rail
// instead). Measured on the real surface (a width sweep reading header.scrollWidth vs
// clientWidth): the editor toolbar floors at ~284px (Add · Fix all · History ·
// Markdown/Compose · collapse, labels already container-query-hidden), the preview at
// ~260px (the always-labeled LensPicker + Slide N/M pill). 300 clears both with margin
// for the editor's conditional Refine/issue controls. Kept ≤ so the 1100px both-panels
// desktop config still fits (bar-fold + side-panel mins; verified). Below this the panes
// collapse to the 46px rail.
// Declared in preview-rect.ts beside the rest of the geometry contract: the pre-paint
// shell has to clamp a restored split by the SAME minimums the library enforces here,
// and two copies of the number is exactly the drift the shell keeps paying for.
const EDITOR_MIN = PREVIEW_CHROME.splitEditorMin;
const PREVIEW_MIN = PREVIEW_CHROME.splitPreviewMin;

// Theme constants + the grouped picker live in ThemePicker.tsx (every shipped
// theme, incl. the AA color-blind-safe set). BUILTIN_PALETTES = anything we can
// drive through `data-palette`.

// The model layer (mastro.ts: the AI actions, MiniSearch, the reference docs) loads on demand (#3644). Its handlers
// import it; the live status comes from a probe the shell mounts once Coach, chat or a selection needs it.
const Mastro = () => import('./mastro');
const mastroStatusPanel = lazyPanel('AI status', () => import('./mastro').then((m) => m.MastroStatusProbe));

// The Coach loads on demand (#3644): its first assessment already waits for the first slide, and the rest runs from
// the Coach panel's own controls. `FindingCard` renders only inside that panel; it is fetched with the first assessment.
const coachCore = () => import('./coach/coach-core');
const findingCardPanel = lazyPanel('Coach finding', () => import('./coach/FindingCard').then((m) => m.FindingCard));

// The two Coach quick reads COMPUTED FROM `findings` (`topFixes` / `weakestSlide`) — the
// only cards a fresh assessment round can make stale. The other three (`structure`, `ask`,
// `pacing`) read the deck SOURCE and nothing else, so a re-lint that reports the same deck
// tells them nothing. See the staleness effects in the shell body.
const FINDINGS_DERIVED_CHIPS = new Set(['top', 'weak']);

// `assessDeck` refuses to assess a deck with no classed slide (`hasContent`, K1: never fabricate
// a grade), and returns `findings: []` for it — which means "not looked at", NOT "no problems
// found". `topFixes([])` and `weakestSlide([])` cannot tell those apart: both answer "Nothing
// flagged — every slide follows the authoring contract". On a plain-Markdown deck that sat one
// inch below a Deck read card correctly reporting the same deck as unassessed, so the panel
// contradicted itself and the chip was the half that lied. Only the two FINDINGS_DERIVED_CHIPS
// can do this; `structure`, `ask` and `pacing` read the source directly and are honest either way.
const unassessedCard = (id: string): CoachCard => ({
	title: id === 'top' ? 'Top fixes' : 'Weakest slide',
	body: ['Nothing to rank yet — I haven’t assessed this deck. Add a slide with a `_class` directive and I’ll read it.'],
});

// biome-ignore lint/suspicious/noExplicitAny: serialized lint vocabulary from the page.
type Props = { options: SingleSlideOptions; components?: LayoutEntry[]; layoutNames?: string[]; catalogUrl?: string; lintVocab?: any; slideHeadings?: Record<string, ('h1' | 'h2')[]>; slideBlocks?: Record<string, string[]>; slideFences?: Record<string, string> };

const NO_WEB_IMAGES_EAGER: WebImageSummary = { count: 0, origins: [], byOrigin: {} };


/** The slides an edit changed, 1-based, for the live note "applied an AI edit to slide 3" (2026-10-20 live
 *  note §5.3). A change that moves the slide count marks every slide from the first difference on, capped. */
function changedSlides(before: string, after: string): number[] | null {
	if (before === after) return null;
	const a = splitSlides(stripFrontMatter(before));
	const b = splitSlides(stripFrontMatter(after));
	// A slide added or removed shifts every slide after it: name where the deck first differs, not all of them.
	if (a.length !== b.length) {
		const at = a.findIndex((s, i) => s !== b[i]);
		return [(at < 0 ? Math.min(a.length, b.length) : at) + 1];
	}
	const out: number[] = [];
	for (let i = 0; i < a.length && out.length < 12; i++) if (a[i] !== b[i]) out.push(i + 1);
	// No slide differs: the change is in the deck's settings, unless the front matter is the same too.
	if (!out.length && frontMatterBlock(before) === frontMatterBlock(after)) return null;
	return out;
}

/** A real keyboard to hand: a fine pointer that hovers (a desktop, a tablet with a trackpad). Focus raises no on-screen keyboard there. */
function hasRealKeyboard(): boolean {
	try {
		return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
	} catch {
		return false;
	}
}

/**
 * A Live session, joined or being joined (`#live=`): no editor takes the keyboard on its own then. When Compose held
 * back an outside change while it had focus, a Compose that took focus on a mode switch, with no click, dropped a
 * co-editor's edit (filo-live.spec.ts). Compose now applies it at once (#4264); in a session the author still clicks in.
 */
function inLiveSession(collab: boolean): boolean {
	return collab || /[#&]live=/.test(window.location.hash);
}

/** The boot restore's navigation origin: an editor that mounts later takes the keyboard for it only if `nothingFocused`. */
const RESTORE_ORIGIN = 'restore';

/** Nothing has the keyboard yet: the restore's focus lands about a second after load, by which time the author may be
 *  typing in search, chat or the command palette (the trio's inversion). */
function nothingFocused(): boolean {
	const a = document.activeElement;
	return !a || a === document.body;
}

/** The saved finishes in `list` that a deck uses: the `finish-<slug>` class token as a whole word, or the bare deck-wide slug. */
function finishesUsedFrom(list: StudioFinish[], source: string, finish: string): StudioFinish[] {
	return list.filter((f) => {
		const esc = `finish-${f.name}`.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
		return new RegExp(`\\b${esc}\\b`).test(source) || finish === f.name;
	});
}

/** The CSS of the saved finishes a deck uses, or undefined when there is none. */
function finishCssOf(used: StudioFinish[], finish: string, finishOverride: ReturnType<typeof parseFinishOverride>): string | undefined {
	if (!used.length) return undefined;
	const hasOverride = Object.keys(finishOverride).length > 0;
	return used
		.map((f) => {
			// The active deck-wide finish REGENERATES with the override deep-merged into its
			// recipe (restraint + any layer); every other used finish renders its baked CSS.
			const isActive = finish === `finish-${f.name}` || finish === f.name;
			return isActive && hasOverride ? generateFinishCss(f.name, mergeFinishOverride(f.recipe, finishOverride)) : f.css;
		})
		.filter(Boolean)
		.join('\n\n') || undefined;
}

type ProposedFix = Extract<FindingFixState, { phase: 'proposed' }>;

/** The drafted fix, for the slide's number in `text` (`slideNow`: in a live session someone can have added a slide above it).
 *  Null when the slide changed since, or is gone. */
function fixFor(text: string, { slide, proposedSlice, edit }: ProposedFix, slideNow: (i: number) => number): unknown {
	const at = slideNow(slide - 1) + 1;
	return at && sliceSlide(text, at).trim() === proposedSlice.trim() ? { ...(edit as object), slide: at } : null;
}

/** Apply drafted fixes to `text` in the order given. `stale` are the ones that need a new draft: their slide changed under them. */
function applyProposals(text: string, proposed: { key: string; st: ProposedFix }[], slideNow: (i: number) => number) {
	let next = text;
	const appliedSlides = new Set<number>();
	const stale: { key: string; slide?: number }[] = [];
	const applied: string[] = [];
	for (const { key, st } of proposed) {
		const supersededInBatch = appliedSlides.has(st.slide);
		const edit = !supersededInBatch && fixFor(next, st, slideNow);
		// applyDeckEdit REFUSES a malformed rewrite (would split the slide) by returning the
		// deck unchanged — count that as a skip that needs a re-draft, not a silent "applied".
		const after = edit ? applyDeckEdit(next, edit) : next;
		if (after === next) {
			stale.push({ key, slide: st.slide });
			continue;
		}
		next = after;
		appliedSlides.add(st.slide);
		applied.push(key);
	}
	return { next, applied, stale };
}

/** A slide op on `text`, on the slide `now` says it was aimed at. */
type DeckOp = (text: string, now: Placer) => { source: string; active: number; moved?: number[] } | null;

/** This browser's own look: what a deck that names no theme is drawn in. */
interface SiteLook {
	palette: string;
	mode: string;
	activeTheme: StudioTheme | undefined;
	extraTheme: { name: string; css: string } | undefined;
}

/** The preview's theme for a deck: its own, else the live session's `look`, else this browser's (`site`). */
function resolvePreview(source: string, site: SiteLook, look: LiveLook | null, themes: StudioTheme[]) {
	const isKnownTheme = (n: string) => BUILTIN_PALETTES.includes(n) || themes.some((t) => t.name === n);
	const sitePalette = look ? (look.palette ?? DEFAULT_PALETTE) : site.palette;
	const r = resolveDeckTheme(source, { sitePalette, siteMode: look ? look.mode : site.mode === 'dark' ? 'dark' : 'light', isKnownTheme });
	// Live: always pass the resolved mode, so a deck that pins none still renders in the session's.
	const modeOverride = pinnedMode(r) ?? (look ? r.mode : undefined);
	if (r.fromDeck) {
		// The deck names its own theme — pin the preview to it. A deck theme that
		// names a saved (Foundry) library theme needs its CSS registered, so
		// pass it as extraTheme; a built-in is fetched by name (extraTheme none).
		// A shipped name always resolves to the shipped theme. A record saved under one
		// before saves were guarded (library/reserved-names.ts) must not re-skin it.
		const saved = RESERVED_PALETTE_NAMES.has(r.palette) ? undefined : themes.find((t) => t.name === r.palette);
		return { paletteOverride: r.palette, extraTheme: saved ? { name: saved.name, css: saved.css } : undefined, modeOverride };
	}
	// Un-themed deck → adopt the website palette (the saved-theme CSS path is the
	// existing activeTheme/extraTheme behavior). A `color-mode: dark` on an un-themed
	// deck still pins dark via modeOverride. Live: the session's built-in palette, by name.
	if (look) {
		// The session's palette is a built-in, or a saved theme the host shared with its record.
		const shared = BUILTIN_PALETTES.includes(sitePalette) ? undefined : themes.find((t) => t.name === sitePalette);
		return { paletteOverride: sitePalette, extraTheme: shared ? { name: shared.name, css: shared.css } : undefined, modeOverride };
	}
	return { paletteOverride: site.activeTheme?.name, extraTheme: site.extraTheme, modeOverride };
}

/** The version-history sheet's body: the Deleted list on its Deleted tab, the saved versions otherwise. */
function HistoryOrDeleted({ tab, deleted, children }: { tab: 'history' | 'deleted'; deleted: React.ReactNode; children: React.ReactNode }) {
	return <>{tab === 'deleted' ? deleted : children}</>;
}

/** A phone shows one of its two panes (the CSS is in studio.astro). The other can't be reached, except the editor while it is held. Held, it is
 *  a named group: WebKit moves only an element with a role to its `aria-owns` place, and lists the text of one without a role twice. */
const paneOff = (off: boolean, held = false) => (!off ? {} : held ? { 'data-pane-off': 'held', role: 'group', 'aria-label': 'Editor, behind the slide' } : { 'data-pane-off': '', inert: true });

/** The logo in the bar: beside the name on desktop, the symbol alone below 1100 px. */
const brandClasses = (compact: boolean) => (compact ? { home: '', symbol: 'size-7', menu: '' } : { home: 'sm:pr-[2.5px]', symbol: 'h-[25px] w-6', menu: 'sm:pl-[2.5px]' });

export default function StudioShell({ options, components: seedLayouts = [], layoutNames, catalogUrl, lintVocab, slideHeadings, slideBlocks, slideFences }: Props) {
	// The layout catalog is FETCHED, not inlined (2026-08-17 loading audit §5, §9.3).
	// Serialized into the island's props it was ~180KB raw — 72% of a 433KB HTML document,
	// parsed before hydration on every launch to serve a gallery the user may never open.
	// `seedLayouts` still seeds it, so a caller that passes the array directly (every
	// unit test does) behaves exactly as before and never fetches.
	const [components, setLayouts] = React.useState<LayoutEntry[]>(seedLayouts);
	// RETRY, because the degraded state is silent and wide. A failed fetch leaves the
	// catalog empty, and an empty catalog does not throw — it removes the Add-slide
	// launcher entirely, empties the per-slide drawer's variant controls, and makes the
	// Coach's density/bucket findings vanish so it reports a BETTER grade than the truth.
	// Offline is a supported state here (this is an installed PWA), so a single failure
	// must not be permanent for the tab. `layoutNames` keeps LINT honest throughout,
	// but it covers only lint.
	const [catalogAttempt, setCatalogAttempt] = React.useState(0);
	// The `_class:` completion's modifier registry (src/pages/studio/modifier-vocab.json.ts),
	// fetched once the catalog has arrived instead of inlined into the page — inlined, it
	// cost this route 14.7KB of HTML on every launch. Until it arrives (or if it never
	// does) the editor completes from the flat universal list, so nothing waits on it.
	const [completionVocab, setCompletionVocab] = React.useState<CompletionVocab | null>(null);
	const loadCompletionVocab = React.useCallback((url: string) => {
		fetch(url.replace(/component-catalog\.json$/, 'modifier-vocab.json'))
			.then((r) => (r.ok ? r.json() : null))
			.then((v) => {
				if (v && Array.isArray(v.modifierGroups) && v.modifierGroups.length) setCompletionVocab(v as CompletionVocab);
			})
			.catch(() => {});
	}, []);
	// The desktop app asks its release feed for a newer version once per launch, after the first render has settled.
	// The prompt loads on demand, so the website never carries it. The Tauri global is read here, not through
	// lib/host.js `isDesktop`, which would put host.js in the Studio's eager bundle (+120 B gz, measured on #4138; the
	// same choice as `playsEmbeddedVideo` in video-overlay.js).
	React.useEffect(() => {
		if (!(window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) return;
		const timer = window.setTimeout(() => {
			import('@/lib/desktop-update.js').then((m) => m.offerUpdate()).catch(() => {});
		}, 8000);
		return () => window.clearTimeout(timer);
	}, []);
	React.useEffect(() => {
		if (components.length || !catalogUrl || catalogAttempt > 3) return;
		let alive = true;
		let timer = 0;
		const retry = () => {
			if (!alive) return;
			// Back off 1s, 2s, 4s — enough to ride out a flaky connection or a service
			// worker revalidating, without hammering a genuinely offline device.
			timer = window.setTimeout(() => alive && setCatalogAttempt((n) => n + 1), 1000 * 2 ** catalogAttempt);
		};
		// The fetch waits for the first slide (first-slide.ts, with its 6 s backstop): 93 KB of catalog on the wire raced the
		// slide's own boot for the same pipe, and a first visit on Fast 4G painted its slide about 0.5 s later for it
		// (median 7153 against 6650 ms, 48 and 36 loads). Nothing the first slide shows reads the catalog. A retry comes after
		// the first slide, so the promise is already settled and it does not wait.
		firstSlideShown
			.then(() => fetch(catalogUrl))
			.then((r) => (r.ok ? r.json() : null))
			.then((rows) => {
				if (!alive) return;
				if (Array.isArray(rows) && rows.length) {
					setLayouts(rows as LayoutEntry[]);
					loadCompletionVocab(catalogUrl);
				} else retry();
			})
			.catch(retry);
		return () => {
			alive = false;
			if (timer) window.clearTimeout(timer);
		};
	}, [components.length, catalogUrl, catalogAttempt, loadCompletionVocab]);
	// Persisted deck list (seeded from the built-ins), the active deck, and its
	// source — restored from localStorage so edits survive a switch AND a reload.
	const [decks, setDecks] = React.useState<StudioDeck[]>(() => loadDeckList());
	// Boot the deck (and slide) you LAST left off on — not always deck #1. loadBootDeck
	// mirrors studio.astro's inline bootId (last-active id → index[0] → DECKS[0]) so the
	// pre-paint instant-shell and this hydrated app agree on which deck leads; otherwise
	// a returning user who left from a non-first deck falls through to a blank cold boot
	// (the snapshot's deckId never matches). engineering/decisions/2026-07-11-preview-
	// performance-diagnosis.md § A (returning-visitor shell).
	const [deck, setDeck] = React.useState<StudioDeck>(() => loadBootDeck());
	const [source, setSourceRaw] = React.useState(() => {
		const first = loadBootDeck();
		return sourceToOpen(first);
	});
	const deckIdRef = React.useRef(deck.id);
	const wait = useDeckWait(deck.id, deckIdRef);
	const { stillOpening, whenOpen } = wait;
	// THE LATEST TEXT, which `source` may trail: the editor's typing reaches `source` as a transition (see
	// setSourceFromEditor), so a click handler, a timer or a save that read `source` could act on text the author has
	// already typed past. Every writer below sets this BEFORE it queues the state change, and nothing assigns it in a
	// render, so it is always the newest text. Read it, not `source`, wherever a handler derives the next text.
	const sourceRef = React.useRef(source);
	// THE SOURCE EPOCH — "this text is a different document, not an edit of the last one."
	//
	// The preview holds a rendered diagram across a swap it believes is an edit, and it
	// decides that by comparing every slide EXCEPT the one on screen. A deck of ONE slide
	// therefore compares nothing, so wholesale replacements of a one-slide deck — restoring
	// a checkpoint, applying an AI edit — read as an edit of that slide and painted the
	// OUTGOING diagram over the incoming one (reproduced on the real Studio, ~150-300ms).
	//
	// The direction of the default is the whole point: `setSource` BUMPS, and only the
	// editor's own typing path opts out. A replacement path added later that forgets about
	// this gets a reflow — a lost hold, which is invisible — instead of the wrong diagram.
	// Getting it backwards (bump only on the paths we remember) makes every future omission
	// a wrong-ink defect. See lib/core/swap-kind.mjs.
	const [sourceEpoch, setSourceEpoch] = React.useState(0);
	// ── filo:commit-path begin ───────────────────────────────────────────────
	// THE COMMIT PATH (Filo, engineering/decisions/2026-10-27-filo-undo-history.md §3). Every write
	// to the deck source goes through one of the setters below, and each one STAMPS an intent first:
	// what the change is called and where it came from. One effect further down commits the new
	// source to Filo once React settles. `setSourceRaw` is used nowhere outside this block; the
	// `checkFiloCommitPath` gate (tools/check-ownership.js) holds that.
	const filo = React.useMemo(() => createFilo({ boundary: slideBoundary }), []);
	// The history survives a reload (Filo slice 5, studio-filo-persist.ts): one IndexedDB store,
	// the Studio's own sidecar hash beside each saved source, broad steps narrowed in a worker.
	// Loaded after the first paint, off the Studio's eager bundle (route budget): nothing is stored
	// before a history changes, opens and drops queue on the load in the order they were asked, and
	// the module flushes the histories on page hide, after the source flush.
	const filoPersist = React.useMemo(() => import('./studio-filo-persist').then((m) => m.studioPersistence((msg) => notify(msg, { duration: 8000 }))), []);
	const intentRef = React.useRef<StampedIntent | null>(null);
	const intentSeqRef = React.useRef(0);
	// The texts the editor has emitted that the shell's `source` may still trail (see setSourceFromEditor). Any
	// other writer clears them: from then on a value equal to one of them is that writer's, not an echo.
	const editorEchoesRef = React.useRef<string[]>([]);
	/** Filo's commit, set once it exists further down (the editor's typing commits through it at once). */
	const filoCommitRef = React.useRef<(text: string) => void>(() => {});
	const clearEditorEchoes = React.useCallback(() => {
		editorEchoesRef.current = [];
	}, []);
	// Read by the iOS undo probe at a miss (followups.d/3040-p3): an undo Filo took whose text never reached the editor.
	// Filo's text, the shell's `source` and the editor's trailing emissions tell which of the two writers put it back.
	// Nothing in the app reads it.
	React.useEffect(() => {
		(window as { __feybonFiloProbe?: () => unknown }).__feybonFiloProbe = () => ({
			filo: filo.active?.text ?? null,
			source: sourceRef.current,
			echoes: editorEchoesRef.current.length,
			echoNewest: editorEchoesRef.current.at(-1) ?? null,
		});
	}, [filo]);
	/** A `source` the editor has already moved past: one of its own emissions, not the newest. */
	/** The shell's newest text, which every writer sets before its render (see `latestValue` on the editor). */
	const latestSource = React.useCallback(() => sourceRef.current, []);
	const isStaleEditorEcho = React.useCallback((text: string) => {
		const e = editorEchoesRef.current;
		return e.length > 0 && text !== e[e.length - 1] && e.includes(text);
	}, []);
	/** The editor's newest emission while `source` may still trail it: the text the live preview may draw first (FocusedPreview's lead). */
	const editorNewest = React.useCallback(() => editorEchoesRef.current.at(-1), []);
	/** Commit the editor's newest text NOW, if a transition still carries it. Run before anything that is not typing
	 *  can act: a handler reads `source` from the last committed render, so without this a click on Duplicate, a
	 *  shortcut or a settings row could act on text missing the last keystrokes. */
	const catchUpEditor = React.useCallback(() => {
		readTypedText();
		const e = editorEchoesRef.current;
		if (!e.length) return;
		const newest = e[e.length - 1];
		flushSync(() => setSourceRaw(newest));
		// Cleared after the flush, not before: a flushSync that could not flush (called from inside a React commit)
		// must leave the echoes marked, or a later render of one would sync stale text back into the editor.
		editorEchoesRef.current = [];
	}, []);
	// Any pointer press, and any key that is not plain typing in the editor (outside it, or with a modifier: a
	// shortcut), catches up first. Capture phase on the document, so it runs before React dispatches the event and
	// the handler that event reaches reads the caught-up render. Plain typing in the editor stays a transition.
	React.useEffect(() => {
		const onPointer = () => catchUpEditor();
		const onKey = (e: KeyboardEvent) => {
			const inEditor = e.target instanceof Element && !!e.target.closest('.cm-editor');
			if (!inEditor) return catchUpEditor();
			// In the editor only a SHORTCUT catches up. AltGr (reported as Ctrl+Alt on Windows and Linux) and Option on a
			// Mac are how many layouts type `[ ] { } @ |`: that is typing, and a sync render per bracket would undo the gain.
			if (e.getModifierState?.('AltGraph')) return;
			if (e.metaKey || e.ctrlKey) catchUpEditor();
		};
		document.addEventListener('pointerdown', onPointer, true);
		document.addEventListener('keydown', onKey, true);
		return () => {
			document.removeEventListener('pointerdown', onPointer, true);
			document.removeEventListener('keydown', onKey, true);
		};
	}, [catchUpEditor]);
	const stampIntent = React.useCallback((intent: SourceIntent, text: string) => {
		intentRef.current = { ...intent, text, seq: ++intentSeqRef.current };
	}, []);
	/** The live session, set where it is made, further down. */
	const liveCollabRef = React.useRef<LiveCollab | null>(null);
	/** The session whose shared text the Studio shows: null with none, and while a tour's practice deck is up. */
	const shared = React.useCallback(() => (practiceRef.current ? null : liveCollabRef.current), []);
	/** The deck on screen, for a change that names a place in it: in a session a co-editor's change can have reached
	 *  `sourceRef` and not the screen. */
	const shown = () => shared()?.shows() ?? sourceRef.current;
	/** Slide `i` on screen, as its number in the newest text. -1 when a co-editor deleted it (the session says so). */
	const slideNow = (i: number, on?: string) => shared()?.slideNow(i, on) ?? i;
	/** A click aimed at the deck on screen (or at `on`), made on the newest text: `now` names the slide it was aimed at there.
	 *  Null when a live session refuses it, which it has then said. `loose`: it writes over nothing. */
	const click = React.useCallback((make: Click, loose?: boolean, on?: string) => {
		const live = shared();
		return live ? live.click(make, loose, on) : make(sourceRef.current, (at) => at);
	}, [shared]);
	/** Put a change into the live session, if there is one: `next`, made on the text `on`. Returns the text the Studio then
	 *  holds: the shared one with the change in it, or unchanged when it was refused. */
	const share = React.useCallback((next: string, on: string, who?: 'compose', known?: Known) => {
		const live = shared();
		if (!live) return next;
		// Refused: Compose goes back to the deck once its own change is done.
		if (!live.write(on, next, who, known) && who) queueMicrotask(() => composeRef.current?.applyHistory(sourceRef.current));
		return sourceRef.current;
	}, [shared]);
	/** A write the editor does not show yet, and the text the editor held when it came. React draws the editor a moment after a
	 *  write lands, and a letter typed in that moment was made on the old text. `load`: the write put another deck there. */
	const unshownRef = React.useRef<{ on: string; text: string; load: boolean } | null>(null);
	/** The Studio holds `text` from now on. With no `intent` it is not this author's change (a collaborator's edit in a live
	 *  session), so the commit effect reports it to Filo as an outside change rather than as the author's typing. */
	const landSource = React.useCallback(
		(text: string, intent?: SourceIntent) => {
			clearEditorEchoes();
			const held = unshownRef.current?.text === sourceRef.current ? unshownRef.current : null;
			const on = held?.on ?? sourceRef.current;
			// A live session ties its editor to the shared text, so nothing is ever unshown there.
			unshownRef.current = intent && !shared() && on !== text ? { on, text, load: intent.kind === 'load' || !!held?.load } : null;
			sourceRef.current = text;
			if (intent) stampIntent(intent, text);
			setSourceRaw(text);
			if (E2E_HOOKS) (window as { __feybonLanded?: () => void }).__feybonLanded?.();
		},
		[clearEditorEchoes, stampIntent, shared],
	);
	/** A write that REPLACES the text shown (a load, an AI apply, a settings row, a restore). Bumps
	 *  the epoch (above). The intent names the change in the undo history. Returns the text the Studio now holds: in a
	 *  live session, the shared one with the change in it, or unchanged when the change was refused. */
	const setSource: SetSource = React.useCallback(
		(next: string | ((s: string) => string), intent: SourceIntent) => {
			// A deck still waiting for its text takes nothing but that text (`openAwaited`, which ends the wait first) or another deck.
			if (intent.kind !== 'load' && textAwaited(deckIdRef.current)) return sourceRef.current;
			setSourceEpoch((e) => e + 1);
			// An updater runs on the LATEST text, never on a `source` a pending transition has not caught up with:
			// React would commit `updater(stale)` first, a text the author never saw, and then rebase.
			let text = typeof next === 'function' ? next(sourceRef.current) : next;
			if (intent.kind !== 'load') text = share(text, intent.on ?? sourceRef.current, undefined, intent.known);
			landSource(text, intent);
			return text;
		},
		[share, landSource],
	);
	/** The editor's own `onChange` — the ONE path that is an edit of the text already shown. It
	 *  carries the editor's own account of the change, so typing is recorded exactly. */
	const setSourceFromEditor = React.useCallback(
		(text: string, change?: EditorChange) => {
			// Typed on the text from before a write the editor does not show yet: the words go into that write's text. On their
			// own they put the old text back, and an edit from another tab or the assistant was gone for good.
			const unshown = unshownRef.current;
			if (change && unshown && unshown.text === sourceRef.current && change.was() === unshown.on) {
				// Another deck opened under that letter. It belongs to neither: taken, it put the old deck's text in the new deck.
				if (unshown.load) {
					unshown.on = text; // the editor shows it until the new deck is drawn, and the next letter comes on top
					return;
				}
				// The write is an undo step of its own, before the typing. Where the two touch the same words the typing stays, and
				// Undo brings the write back.
				filoCommitRef.current(unshown.text);
				const both = change.onto(unshown.text);
				if (both !== null) {
					landSource(both, { label: change.label ?? 'Typing', origin: change.origin ?? 'markdown' });
					unshownRef.current = { on: text, text: both, load: false };
					return;
				}
			}
			// No change: the editor's `value` sync echoing the text a shell writer just set. Child effects
			// run before this shell's commit effect, so a fresh stamp here would relabel that writer's
			// change ("Rename → …") as typing. Keep the writer's intent when it already names this text.
			if (change || intentRef.current?.text !== text) stampIntent({ label: change?.label ?? 'Typing', origin: change?.origin ?? 'markdown', ...(change ? { edits: change.edits, before: change.before, after: change.after } : {}) }, text);
			sourceRef.current = text;
			if (!change) {
				setSourceRaw(text);
				return;
			}
			// An author's edit reaches the shell as a TRANSITION: React renders the shell in slices that yield to the
			// next keystroke, and a render the next keystroke overtakes is dropped for the newer text. The editor
			// already shows the text, so nothing on screen waits for this. While a transition is in flight the
			// shell's `source` trails the editor's document; `isEditorEcho` lets the editor and the hub tell such a
			// trailing value from a real write (engineering/decisions/2026-10-29-studio-activity-audit.md §2).
			// No cap: the list empties whenever `source` catches up, on any other writer, and on `catchUpEditor`. A
			// cap would un-mark the oldest echo, and a render of it would then roll the editor back.
			editorEchoesRef.current.push(text);
			// The undo history takes the edit NOW, with the editor's exact account of it. Left to the commit
			// effect, two edits a transition merges into one render (a paste, then typing elsewhere) would reach
			// Filo as one change and undo as one step.
			filoCommitRef.current(text);
			React.startTransition(() => setSourceRaw(text));
		},
		[stampIntent, landSource],
	);
	/** Filo's own undo or redo landing: Filo already holds the text, so nothing is recorded. */
	const setSourceFromHistory = React.useCallback(
		(text: string, label: string) => {
			landSource(text, { label, origin: 'history', kind: 'history' });
			setSourceEpoch((e) => e + 1);
		},
		[landSource],
	);
	/** Filo's undo and redo, and its forgetting of a deleted deck, set further down once the hub and
	 *  the live session exist; earlier code (the settings toast, deck delete) calls through these. */
	const runHistoryRef = React.useRef<(verb: UndoVerb) => void>(() => {});
	/** End the open undo step, so the next change starts a new one (Compose's object edits, a pane pick). */
	const closeGroupRef = React.useRef<() => void>(() => {});
	const filoDropRef = React.useRef<(id: string) => void>(() => {});
	// ── filo:commit-path end ─────────────────────────────────────────────────
	// A deck that still picks its colors with `theme:` (the key's name before the vocabulary rename) renders with no
	// palette, so the Studio rewrites it to `palette:` when the deck ARRIVES: the first text, a deck opened from any door
	// (`LOAD`) and a checkpoint restored. Never on typing, a settings row or an AI apply, and never on an undo: an author
	// who undoes the fix keeps `theme:` until the deck is opened again. A live session's text comes from its peers
	// (`landSource`, no epoch), so only the participant who opened the deck fixes it. It is the lint fix's rewrite
	// (lib/core/stale-palette-key.js `renameStalePaletteKey`), made as one named, undoable edit through the commit path,
	// so every store (local, vault, live) saves it as it saves any edit (engineering/decisions/2026-12-16-vocabulary-rename.md §6.2).
	// The palettes the rewrite knows (built-in and saved), so a saved palette close to a theme name still reads as the old
	// color key, as the lint reads an installed one. Kept current from the saved shelf below.
	const knownPalettesRef = React.useRef<readonly string[]>(BUILTIN_PALETTES);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `sourceEpoch` is the trigger (one bump per replacement); the text is read from `sourceRef`, which a pending transition cannot leave stale.
	React.useEffect(() => {
		const intent = intentRef.current;
		if (intent && intent.kind !== 'load' && intent.origin !== 'restore') return;
		const text = sourceRef.current;
		const fold = settingsBlockFold as { settingsBlockAt: (s: string) => unknown; EXPORT_MARK: string };
		const renamed = (stalePaletteKey as { renameStalePaletteKey: (s: string, names?: readonly string[]) => string }).renameStalePaletteKey(text, knownPalettesRef.current);
		// The old `backdrop:` key the same way: its strength and mask words move onto `finish:` (one planner with the
		// lint's `key-renamed` fix, lib/finishes/finish-key-merge.js). A Marp bundle's settings block is left whole.
		const bundle = renamed.includes(fold.EXPORT_MARK) || !!fold.settingsBlockAt(renamed);
		const next = bundle ? renamed : (finishKeyMerge as { foldRetiredBackdropKey: (s: string) => string }).foldRetiredBackdropKey(renamed);
		const label = renamed === text ? 'Fold backdrop: into finish:' : next === renamed ? 'Rename theme: to palette:' : 'Rename theme: to palette: and fold backdrop: into finish:'; // rename-vocabulary: keep, the labels name the retired key
		if (next !== text) setSource(next, { label, origin: 'lint', on: text });
	}, [sourceEpoch, setSource]);
	// Live (2026-10-20 note §7.5): a tour in a session plays on a PRACTICE deck. `source` then holds the
	// practice text, so the editor, preview and lint all show it, while `real` keeps the shared deck's text:
	// what the session sees, what remote edits update, and what any save writes. The session's records are
	// held as they were, so the practice deck's empty Library never reads as records withdrawn.
	const [practice, setPractice] = React.useState<{ real: string; records: LiveRecords; slide: number; count: number } | null>(null);
	// Bumped when a session ends mid-tour: the editor rebuilds from the shared text, so Undo cannot bring
	// the practice deck back over it.
	const [editorEpoch, setEditorEpoch] = React.useState(0);
	// Live (§5.3): an applied AI edit is said in the people chat. The session hook is declared further down,
	// so the edit paths above it reach it through this ref.
	const liveAiEditRef = React.useRef<((slides: number[]) => void) | null>(null);
	const noteAiEdit = React.useCallback((before: string, after: string) => {
		const slides = changedSlides(before, after);
		if (slides) liveAiEditRef.current?.(slides);
	}, []);
	// An AI chat turn in flight here, for "asking the AI" (§5.3).
	const [aiAsking, setAiAsking] = React.useState(false);
	// The open deck's comments, for a live session to offer the ones it does not have yet (slice 6).
	const [deckComments, setDeckComments] = React.useState<Array<{ id: string; slide: number; body: string; createdAt: number; author: string }>>([]);
	React.useEffect(() => {
		const read = () => setDeckComments(listComments(deck.id).map(({ id, slide, body, createdAt, author }) => ({ id, slide, body, createdAt, author })));
		read();
		const onChange = (e: Event) => {
			if ((e as CustomEvent<{ deckId?: string }>).detail?.deckId === deck.id) read();
		};
		window.addEventListener(COMMENTS_EVENT, onChange);
		return () => window.removeEventListener(COMMENTS_EVENT, onChange);
	}, [deck.id]);
	// The selected voice cannot speak (a retired model, no credit or quota): say so once, wherever the
	// author is. The event is read-aloud.ts's VOICE_NOTICE_EVENT, named here as a string so this shell does not import
	// that module (a static import moves chunk boundaries on two routes; docs/route-budget.json).
	React.useEffect(() => {
		const onGone = (e: Event) => {
			const d = (e as CustomEvent<{ message: string; description?: string }>).detail;
			if (d?.message) notify(d.message, { description: d.description, duration: 8_000 });
		};
		window.addEventListener('feybon:voice-notice', onGone);
		return () => window.removeEventListener('feybon:voice-notice', onGone);
	}, []);
	// A retired model (rule 1): healed to a newer version of its own family, or stopped. Either way
	// the author is told what changed, or what to do; nothing moves to another family unannounced.
	React.useEffect(() => {
		const WHAT: Record<string, string> = { chat: 'Chat', image: 'The image reader', voice: 'Voice' };
		const onRetired = async (e: Event) => {
			const d = (e as CustomEvent<{ provider: string; route: string; model: string; to: string | null; kinds: string[]; answeredBy?: string }>).detail;
			if (!d) return;
			// The name formatter loads with the notice, off the boot path (route budget).
			const { modelDisplayName } = await import('@/lib/model-name');
			const name = (id: string) => modelDisplayName({ id, provider: d.provider });
			const who = d.kinds.map((k) => WHAT[k] ?? k);
			const subject = who.length ? who.join(' and ').replace(/^(.)/, (c) => c.toUpperCase()) : 'The Studio';
			if (d.to) {
				notify(`${name(d.model)} was retired. ${subject} now ${who.length > 1 ? 'use' : 'uses'} ${name(d.to)} · ${d.route}.`, { description: 'Same model family, newer version. Change it in Settings › Models.', duration: 8_000 });
			} else if (d.answeredBy) {
				notify(`${d.route} answered with ${name(d.answeredBy)} instead of ${name(d.model)}.`, { description: 'That model looks retired. Choose another in Settings › Models before the next request.', duration: 15_000 });
			} else {
				notify(`${name(d.model)} was retired, and ${d.route} has no newer version of it.`, { description: 'Choose another model in Settings › Models.', duration: 15_000 });
			}
		};
		// lib/model-retired.js MODEL_RETIRED_EVENT, named as a string so this shell does not pull that module onto the boot path.
		window.addEventListener('feybon:model-retired', onRetired);
		return () => window.removeEventListener('feybon:model-retired', onRetired);
	}, []);
	// The fill (2026-11-08-studio-ai-routes-ux.md rule 1): a selection that is Not set is filled from
	// a connection, and the author is told what was filled. Run once at startup, so an author who
	// connected before this rule existed, or in another tab, is filled the same way.
	React.useEffect(() => {
		const label: Record<string, string> = { openrouter: 'OpenRouter', gemini: 'your Gemini key', anthropic: 'your Anthropic key', openai: 'your OpenAI key', kokoro: 'Kokoro on this device (free)' };
		const onFilled = (e: Event) => {
			const filled = (e as CustomEvent<{ kind: 'chat' | 'voice'; provider: string }[]>).detail ?? [];
			if (!filled.length) return;
			const parts = filled.map((f) => (f.kind === 'chat' ? `chat (and Image reader) now run on ${label[f.provider] ?? f.provider}` : `voice now uses ${label[f.provider] ?? f.provider}`));
			const kokoro = filled.some((f) => f.provider === 'kokoro');
			notify(`Nothing was set, so ${parts.join(', and ')}.`, { description: kokoro ? 'Kokoro downloads about 80 MB on your first read. Change any of these in Settings › Models.' : 'Change any of these in Settings › Models.', duration: 8_000 });
		};
		window.addEventListener(SELECTION_FILLED_EVENT, onFilled);
		fillFromConnections();
		return () => window.removeEventListener(SELECTION_FILLED_EVENT, onFilled);
	}, []);
	// Writer-owned: each setPractice call writes this first, and no render copies state into it (live-source-bridge.ts).
	const practiceRef = React.useRef(practice);
	// WHERE THE AUTHOR IS — the slide, its page, the caret — lives in ONE focus hub
	// (docs/src/lib/fuoco), not in this shell. The editors report their caret to it, the rail, the
	// keys, swipes and the ‹ › buttons ask it to move, and the preview reports the pages it can
	// show. This shell reads back the two things its own layout depends on (the focused slide and
	// its page run) through `useFocus`, so a caret moving along a line re-renders nothing here.
	//
	// It replaced, in this shell: `activeSlide`, `caretText`, `pageRequest`/`pageRequestRef`,
	// `navigatingRef` (which relied on the editor's echo arriving synchronously), `waitingStepRef`
	// (a step held up to 1.5 s for a render), `shownSplit`/`shownSplitRef` and `reportedRef`.
	// Why, and what it measured: engineering/decisions/2026-10-15-fuoco-focus-sync.md.
	//
	// One hub per mounted shell. The hub is fed the source DURING render (the `deckIndex` memo
	// below) with `duringRender`, so a focus that edit moves reaches React on a microtask, not
	// inside this render.
	const hub = React.useMemo(() => createFocusHub({ outliner: deckOutliner }), []);
	const [composeLens, setComposeLens] = React.useState<PresentLens>('full'); // reader lens for the preview
	// Persona posture — the always-visible, reversible density stop that replaced the
	// one-way `onboarded` ratchet + welcome banner (2026-07-17-studio-persona-dial.md).
	// Persisted, and written ONLY by an explicit dial move (never by engagement), so a
	// user boots where they left off and the surface never drifts. `'write'` is the
	// calm editor|preview surface (the old Focus body, promoted to a home); `'craft'`
	// is the full desktop. `'read'` is the full-bleed newcomer home (a beautiful deck
	// + one "Edit this slide" button); it renders inside the SAME spine with the editor
	// track at 0px but MOUNTED, so a newcomer's first edit (Read→Write) never remounts.
	const [posture, setPostureState] = React.useState<Posture>(() => loadSettings().posture);
	const postureRef = React.useRef(posture);
	postureRef.current = posture;
	const setPosture = React.useCallback((p: Posture) => { setPostureState(p); saveSettings({ posture: p }); }, []);
	// Persist a fresh visitor's DERIVED boot stop exactly once (R1), so posture only
	// ever moves by an explicit dial interaction.
	//
	// It mattered more when `derivePosture` read prior activity: a first-session act
	// like creating a deck changed the derivation's own input, so the stop silently
	// ratcheted at the next boot. Today's derivation is constant for every non-legacy
	// browser (#1286), so that specific drift is gone — but this stays, because it is
	// what makes the stored value the record. Without it a returning user's stop is
	// re-derived on every boot, and any future change to the derivation would
	// retroactively move people who had already settled somewhere.
	React.useEffect(() => {
		if (!hasStoredPosture()) saveSettings({ posture: postureRef.current });
	}, []);
	// The one-time Read orientation hint ("this deck is yours → Edit this slide"),
	// shown until the newcomer edits or dismisses it. Content on the button, not a banner.
	const [readHintSeen, setReadHintSeenState] = React.useState(() => loadSettings().readHintSeen);
	const dismissReadHint = React.useCallback(() => { setReadHintSeenState(true); saveSettings({ readHintSeen: true }); }, []);
	// `quietened` — the transient "quiet the noise" overlay (heir to the old Focus
	// toggle, 2026-06-30-studio-focus-mode.md). Shows the calm Write surface for the
	// session WITHOUT touching the saved `posture`; ⌘. toggles it, Esc clears it, and
	// moving the dial clears it. The actually-rendered stop is `effectiveStop`.
	const [quietened, setQuietened] = React.useState(false);
	const quietenedRef = React.useRef(quietened);
	quietenedRef.current = quietened;
	// `revealCraft` — the transient step-UP, symmetric to `quietened`'s step-down. A
	// Craft-only faculty summoned from Read/Write (Reshape today; the Inspector when
	// it's wired) docks its panel by transiently raising the rendered stop to 'craft'
	// WITHOUT writing the saved `posture` — so reaching a Craft tool never persists
	// Craft (the decision doc's "reachability ≠ arrangement" rule). It recedes when the
	// summoned panels all close, on Esc, on a dial move, and suspend/restores across
	// Foundry — exactly like `quietened`. The two are opposite directions, so arming
	// one clears the other; hence revealCraft wins the `effectiveStop` precedence.
	const [revealCraft, setRevealCraft] = React.useState(false);
	const revealCraftRef = React.useRef(revealCraft);
	revealCraftRef.current = revealCraft;
	// A reveal asked for in a transition that has not rendered yet: Escape in that moment must still drop the pane it was
	// for (`dropReveal`). Cleared once the reveal itself has rendered, or has receded.
	const revealAskedRef = React.useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `revealCraft` is the trigger, not an input.
	React.useEffect(() => {
		revealAskedRef.current = false;
	}, [revealCraft]);
	const effectiveStop: Posture = revealCraft ? 'craft' : quietened ? 'write' : posture;
	// Move the dial: clear any transient quiet and persist the stop. Panel open/close is
	// ORTHOGONAL to posture (T2 §4.5) — the dial changes the chrome CEILING (Craft shows
	// the activity-bar launcher; Write hides the docked columns), never forcing a panel
	// open or shut. Your open/closed panels are preserved across moves — they simply
	// aren't rendered on the calmer Write surface — so a Craft↔Write dip never thrashes
	// the coach. (The mount + breakpoint-flip defaults still seed the arrangement.)
	const changePosture = React.useCallback((p: Posture) => {
		setQuietened(false);
		revealAskedRef.current = false;
		setRevealCraft(false);
		setPosture(p);
	}, [setPosture]);
	// Summon a Craft-only faculty (Reshape, Inspector) from a calmer stop: transiently
	// reveal Craft so the panel can dock, WITHOUT persisting the saved posture. Clears
	// any quiet (opposite direction). At Craft already, it's just the quiet-clear — the
	// reveal is what steps up from Read/Write, and receding it returns you there.
	// CALLER CONTRACT: pair this with a panel-open in the SAME handler (e.g. reshape
	// opens the coach). A bare call self-recedes next commit (harmless, never stuck-on),
	// because the reveal only holds while a summoned panel is docked.
	const revealCraftDock = React.useCallback(() => {
		setQuietened(false);
		if (postureRef.current === 'craft') return;
		revealAskedRef.current = true;
		setRevealCraft(true);
	}, []);
	// Panel state — ONE side pane at a time (engineering/decisions/2026-11-15-one-side-pane.md,
	// which supersedes the two-slot model of 2026-07-06-studio-activity-bar.md). Every side pane —
	// Coach, Chat, Live, Reader views, Library, Slide settings, Deck settings — shares ONE nullable
	// slot, so "two panes open at once" is unrepresentable rather than merely discouraged.
	// Opening a pane REPLACES whatever holds the slot; closing it returns to the canvas, never to
	// an earlier pane. The one way back is the visible chip a drill-in sets (`paneBack` below).
	// panels start closed at every stop; Craft shows the activity-bar launcher, panels open on
	// demand (T2 §4.5 orthogonality — posture never force-opens a panel). PM-4: preview is sacred.
	const [activePane, setActivePane] = React.useState<StudioPaneId | null>(null);
	// The pane the AUTHOR last had open — the rail marks it, so getting back is one click they
	// choose rather than something X does to them. Moved only by the author's own swaps (`notePane`,
	// called from the rail, Esc and a pane's own close), never by a tour or by following someone in
	// Live, which drive the slot through the group setters.
	const [lastPane, setLastPane] = React.useState<StudioPaneId | null>(null);
	const notePane = () => {
		if (activePane) setLastPane(activePane);
	};
	// A drill-in's way back: set only when one pane sends you to another (Chat's "Manage docs" →
	// Library), shown as a "‹ Chat" chip in the destination's header, and dropped the moment the
	// slot holds anything else.
	const [paneBack, setPaneBack] = React.useState<{ from: StudioPaneId; to: StudioPaneId } | null>(null);
	// Derived during render (React's "adjust state when a value changes" pattern), so the chip
	// goes in the same commit as the swap that ends it — no one-frame flash.
	const [prevPane, setPrevPane] = React.useState<StudioPaneId | null>(null);
	if (prevPane !== activePane) {
		setPrevPane(activePane);
		if (paneBack && paneBack.to !== activePane) setPaneBack(null);
	}
	// The two group views keep their old names: dozens of reads (aria-pressed, layout, effects,
	// the tour snapshot) speak "assistant" or "settings", and each is now a pure read off the slot.
	const activeAssistant = isAssistantPane(activePane) ? activePane : null;
	const activeSettings = isSettingsPane(activePane) ? activePane : null;
	// The group setters keep the old functional-update API. A non-null result TAKES the slot
	// (replacing a pane of either group); a null result closes the slot only when this group
	// holds it, so clearing one group never stomps the other (the restore path relies on that).
	// A docked pane opens and closes as a TRANSITION where a person presses for it: building one renders the shell and the
	// whole pane (a third of a second of a slowed CPU in one go), and React hands a transition's render back to the page
	// every few milliseconds. The pane still appears in one commit, never half-built.
	// `paneMoves` counts them, inside the transition, so `paneAskedRef` is true only while one is still to render: also after
	// a press that changed nothing.
	const paneAskedRef = React.useRef(false);
	/** Whether a pane docks beside the editor in the layout on screen; anything else is a sheet. */
	const dockedPaneRef = React.useRef<(pane: StudioPaneId | null) => boolean>(() => false);
	const [paneMoves, setPaneMoves] = React.useState(0);
	const paneMove = React.useCallback((move: () => void) => {
		paneAskedRef.current = true;
		React.startTransition(() => {
			setPaneMoves((n) => n + 1);
			move();
		});
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `paneMoves` is the trigger, not an input.
	React.useEffect(() => {
		paneAskedRef.current = false;
	}, [paneMoves]);
	const setActiveAssistant = React.useCallback((next: AssistantPaneId | null | ((prev: AssistantPaneId | null) => AssistantPaneId | null)) => {
		setActivePane((p) => {
			const prev = isAssistantPane(p) ? p : null;
			const n = typeof next === 'function' ? next(prev) : next;
			return n ?? (prev ? null : p);
		});
	}, []);
	const setActiveSettings = React.useCallback((next: SettingsPaneId | null | ((prev: SettingsPaneId | null) => SettingsPaneId | null)) => {
		setActivePane((p) => {
			const prev = isSettingsPane(p) ? p : null;
			const n = typeof next === 'function' ? next(prev) : next;
			return n ?? (prev ? null : p);
		});
	}, []);
	// Esc in a docked pane: close it if focus is inside one (and not typing), return focus to its
	// rail button, and report whether it did. A ref, so the window keydown listener reads the live slot.
	const closeFocusedPaneRef = React.useRef<() => boolean>(() => false);
	// Collapse the docked pane: the canvas gets the room, the rail marks it last used, and focus goes to
	// the control that reopens it. Shared by Esc and every docked header's collapse button (§3d), so the
	// two ways out of a pane cannot drift apart.
	const collapsePane = () => {
		if (!activePane) return;
		const label = PANE_RAIL_LABEL[activePane];
		setLastPane(activePane);
		setActivePane(null);
		// The rail is desktop-only. On a tablet the docked settings open from the toolbar's
		// "Slide settings" button or the overflow menu, so focus goes to whichever of those exists
		// — never to <body>, which is where it fell when the dock it sat in was hidden.
		requestAnimationFrame(() => {
			const visible = (b: HTMLElement | null) => (b && (b.checkVisibility?.() ?? true) ? b : null);
			const target =
				visible(document.querySelector<HTMLElement>(`nav[aria-label="Studio panels"] button[aria-label="${label}"]`)) ??
				visible(document.querySelector<HTMLElement>(`button[aria-label="${label}"]:not([data-settings-dock] *)`)) ??
				visible(document.querySelector<HTMLElement>('button[aria-label="More controls"]'));
			target?.focus();
		});
	};
	closeFocusedPaneRef.current = () => {
		const el = document.activeElement as HTMLElement | null;
		if (!activePane || !el || isTypingTarget(el) || !el.closest('[data-studio-pane], [data-settings-dock]')) return false;
		collapsePane();
		return true;
	};
	// A drill-in: open `to` from inside `from`, and leave the chip that leads back.
	const drillPane = React.useCallback((from: StudioPaneId, to: StudioPaneId) => {
		setActivePane(to);
		setPaneBack({ from, to });
	}, []);
	// What the destination pane's header shows (PanelDrillBack): the source's name, and the swap back.
	const drillTo = (id: StudioPaneId) => (paneBack && paneBack.to === id ? { label: PANE_NAME[paneBack.from], onBack: () => setActivePane(paneBack.from) } : null);
	// Derived reads — the many aria-pressed / active-color / grid-track sites keep
	// their old names as pure reads off the two enums (no behavior change).
	// Coach and Chat are SEPARATE panels (own toolbar icon, own drawer) — they have
	// nothing to do with each other, so no shared tab. They share the ONE assistant
	// slot (mutually exclusive), so `mastroOpen` = "an AI panel holds the slot"
	// still drives every layout/width/effect read unchanged.
	const coachOpen = activeAssistant === 'coach';
	const chatOpen = activeAssistant === 'chat';
	const mastroOpen = coachOpen || chatOpen;
	const lensesOpen = activeAssistant === 'lenses';
	const libraryOpen = activeAssistant === 'library';
	// Live — the collaboration portal (engineering/decisions/2026-10-06-studio-live-collaboration.md §5).
	const liveOpen = activeAssistant === 'live';
	const inspectorOpen = activeSettings !== null;
	const inspectorScope: 'slide' | 'deck' = activeSettings ?? 'slide';
	// Whether any Craft-only panel is docked — read by the `[view]`-only Foundry
	// restore (which can't list panel state as a dep) to avoid re-revealing Craft with
	// nothing open.
	const panelsOpenRef = React.useRef(false);
	panelsOpenRef.current = mastroOpen || liveOpen || lensesOpen || libraryOpen || inspectorOpen;
	// A transient Craft reveal recedes once the faculties it was summoned for all
	// close — mirroring `quietened`'s auto-clear. The summon batches revealCraft + the
	// panel-open in one commit, so on the opening render a panel is already open and
	// this never fires prematurely; it clears only after the last docked panel closes.
	// useLayoutEffect (not useEffect): the recede must run BEFORE paint, or closing the
	// coach paints one frame of empty Craft chrome (activity bar, no panel) + a 52px
	// layout jump before the passive effect clears it (red-team/checker finding).
	React.useLayoutEffect(() => {
		if (revealCraft && !mastroOpen && !liveOpen && !lensesOpen && !libraryOpen && !inspectorOpen) setRevealCraft(false);
	}, [revealCraft, mastroOpen, liveOpen, lensesOpen, libraryOpen, inspectorOpen]);
	// Compatibility setters — the demo hook's prop interface and a handful of simple
	// call sites still speak the old open/scope API; these adapt it onto the one slot.
	// The COMPOUND toggles (the bar's scope icons, the mobile/tablet settings toggle)
	// call setActiveSettings directly to avoid a two-call batch ordering trap.
	// setInspectorScope(s) SELECTS scope s and ensures the panel is open — the only
	// bare-scope caller (the in-panel segment) renders only while open, so this never
	// spuriously opens it.
	// Coach + Chat each own the assistant slot (mutually exclusive with each other +
	// Lenses/Library). Toggling one closes it; it never stomps a sibling it didn't own.
	const setCoachOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveAssistant((prev) => ((typeof v === 'function' ? v(prev === 'coach') : v) ? 'coach' : prev === 'coach' ? null : prev));
	}, [setActiveAssistant]);
	const setChatOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveAssistant((prev) => ((typeof v === 'function' ? v(prev === 'chat') : v) ? 'chat' : prev === 'chat' ? null : prev));
	}, [setActiveAssistant]);
	// Back-compat shims for the demo/walkthrough hook, which speaks the old open/tab
	// API: open defaults to the Coach panel, and the "tab" setter now SELECTS which of
	// the two separate panels is shown. CLOSE clears the assistant slot UNCONDITIONALLY
	// (whatever holds it — Coach/Chat/Lenses/Library): the demo's "clean compose canvas"
	// reset (use-studio-demo.ts) is the only path that clears the slot, so a docked
	// Lenses/Library must be evicted too (matches the pre-split unconditional-null close).
	const setMastroOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveAssistant((prev) => {
			const was = prev === 'coach' || prev === 'chat';
			return (typeof v === 'function' ? v(was) : v) ? (was ? prev : 'coach') : null;
		});
	}, [setActiveAssistant]);
	// Lenses + Library share the assistant slot (mutually exclusive with Mastro).
	const setLensesOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveAssistant((prev) => ((typeof v === 'function' ? v(prev === 'lenses') : v) ? 'lenses' : prev === 'lenses' ? null : prev));
	}, [setActiveAssistant]);
	const setLibraryOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveAssistant((prev) => ((typeof v === 'function' ? v(prev === 'library') : v) ? 'library' : prev === 'library' ? null : prev));
	}, [setActiveAssistant]);
	const setInspectorOpen = React.useCallback((v: boolean | ((was: boolean) => boolean)) => {
		setActiveSettings((prev) => ((typeof v === 'function' ? v(prev !== null) : v) ? prev ?? 'slide' : null));
	}, [setActiveSettings]);
	const setInspectorScope = React.useCallback((s: 'slide' | 'deck') => setActiveSettings(s), [setActiveSettings]);
	// Version-history sheet (an action, not a deck setting — lives outside the inspector). Overlays that cover the Studio
	// without moving it keep their open flag in a gate, so opening one does not render the shell (open-gate.tsx).
	const historyGate = useOpenGate();
	// Its two tabs: History (the open deck's saved versions) and Deleted (every deck and photo in the vault's Trash).
	const [historyTab, setHistoryTab] = React.useState<'history' | 'deleted'>('history');
	// Every way in opens History (the top bar, its overflow, ⌘K, the editor) except the Deleted ones, which ask for it:
	// the tab is chosen as the sheet opens, so a visit to Deleted is not where the next History button lands.
	const historyTabRef = React.useRef(historyTab);
	historyTabRef.current = historyTab;
	const setHistoryOpen = React.useCallback((open: boolean) => {
		// Asked first: setting a state to the value it has can still render the shell once.
		if (open && historyTabRef.current !== 'history') setHistoryTab('history');
		historyGate.set(open);
	}, [historyGate]);
	const removeDeckRef = React.useRef<(id: string) => void>(() => {});
	const purgeStagedDeckRef = React.useRef<(id: string) => boolean>(() => false);
	const openDeleted = React.useCallback(() => {
		setHistoryTab('deleted');
		historyGate.set(true);
	}, [historyGate]);
	const [deckMenuOpen, setDeckMenuOpen] = React.useState(false); // deck switcher — controlled so the demo can open it
	// The switcher's menu holds Deleted: its code loads as the menu opens, so the list is ready when it is picked.
	React.useEffect(() => {
		if (deckMenuOpen) void import('./DeletedList').then((m) => m.warmDeleted()).catch(() => {});
	}, [deckMenuOpen]);
	const [view, setView] = React.useState<'compose' | 'foundry' | 'article'>('compose');
	// The editor pane's editing MODE: the rich Compose surface (Option B continuous note) or
	// the Markdown Source (CodeMirror). Both read/write the same `source`, so flipping never
	// loses work and the preview tracks either. (2026-07-17 Compose.) Compose is the default
	// and the choice is STORED, so a power user picks Source once (2026-11-10-compose-first.md).
	const [editMode, setEditModeState] = React.useState<EditMode>(() => loadSettings().editMode);
	const editModeRef = React.useRef(editMode);
	editModeRef.current = editMode;
	// SMART FOCUS (owner's pick, 2026-11-11). The editor a switch brings up takes the keyboard when the author is writing:
	// always with a real keyboard (a fine pointer that hovers), and on a phone only when they switch straight from the other
	// editor. Arriving from the preview on a phone, it shows a drawn caret instead of throwing the keyboard up. Read once by
	// the arriving editor (`takeArriveFocus`).
	const arriveFocusRef = React.useRef<boolean | 'moved'>(false);
	const takeArriveFocus = React.useCallback(() => {
		const f = arriveFocusRef.current;
		arriveFocusRef.current = false;
		return f === 'moved' ? nothingFocused() : f;
	}, []);
	// THE CARET'S COLUMN, carried across a switch and a reload (owner, iPhone, 2026-11-11): the line alone put the caret
	// at the line's start. Read from the editor the author is leaving, in the plain form both editors share
	// (caret-line.ts). Each editor answers for itself: Compose in the plain form, Source as a raw offset with its Markdown
	// line, which the arriving editor converts. Both editors load lazily, so none of this rides the startup bundle (the
	// route budget caught it).
	const carriedColRef = React.useRef<CarriedColumn>(null);
	const caretColumnNow = React.useCallback((): CarriedColumn => (editModeRef.current === 'compose' ? composeRef.current : editorRef.current)?.caretColumn() ?? null, []);
	const caretColumnNowRef = React.useRef(caretColumnNow);
	caretColumnNowRef.current = caretColumnNow;
	// The carried column is spent by the first editor placement that reads it: a later navigation that lands on a line
	// (a preview pick cleared, an undo's reveal) must not reuse a column measured on another line (the trio's checker).
	const carriedColumn = React.useCallback(() => {
		const c = carriedColRef.current;
		carriedColRef.current = null;
		return c;
	}, []);
	const setEditMode = React.useCallback((m: EditMode, o: { focus?: boolean } = {}) => {
		// Picking the mode already on screen changes nothing, and must not clear a live selection's Refine door.
		// It is still a choice: after Compose failed, Source is on screen while Compose is the one saved.
		if (m === editModeRef.current) {
			saveSettings({ editMode: m });
			return;
		}
		carriedColRef.current = caretColumnNowRef.current();
		arriveFocusRef.current = !inLiveSession(!!liveCollabRef.current) && (o.focus ?? hasRealKeyboard());
		if (textAwaited(deckIdRef.current)) {
			// The editor arrives with the deck's text. What the author presses or types in meanwhile (the chat) keeps the keyboard.
			const acts = ['pointerdown', 'keydown'];
			const moved = () => {
				arriveFocusRef.current &&= 'moved';
				for (const type of acts) document.removeEventListener(type, moved, true);
			};
			for (const type of acts) document.addEventListener(type, moved, true);
		}
		setEditModeState(m);
		saveSettings({ editMode: m });
		// The editor that reported a selection is about to unmount; the one arriving reports its own.
		setHasSelection(false);
	}, []);
	// Compose could not load, or crashed: Source takes over with the same text. The author's choice stays saved, so Compose
	// opens again once it can load.
	const onComposeFailed = React.useCallback((err: Error) => {
		setEditModeState('source');
		setHasSelection(false);
		// On a phone Compose hides the bars while the author types, and only Compose brings them back.
		setChromeCollapsed(false);
		noteSurfaceFailure(err, 'Compose');
	}, []);
	const viewRef = React.useRef(view);
	viewRef.current = view;
	const shareGate = useOpenGate();
	const setShareOpen = shareGate.set;
	// Which step the Share sheet opens on. "Export as PDF…" opens it straight on the PDF step;
	// every other opener gets the menu, so this falls back to 'menu' whenever the sheet closes.
	const [shareStart, setShareStart] = React.useState<'menu' | 'pdf'>('menu');
	useGateChange(shareGate, (open) => { if (!open) setShareStart('menu'); });
	const feedbackGate = useOpenGate();
	const setFeedbackOpen = feedbackGate.set;
	// What the popup starts from when the chat opens it (`/feedback <text>`); the menu's Send feedback starts it blank.
	const [feedbackPrefill, setFeedbackPrefill] = React.useState('');
	React.useEffect(() => {
		const heard = (e: Event) => {
			setFeedbackPrefill(String((e as CustomEvent<{ prefill?: string }>).detail?.prefill ?? ''));
			setFeedbackOpen(true);
		};
		addEventListener(OPEN_FEEDBACK_EVENT, heard);
		return () => removeEventListener(OPEN_FEEDBACK_EVENT, heard);
	}, [setFeedbackOpen]);
	const workspaceGate = useOpenGate();
	const setWorkspaceOpen = workspaceGate.set;
	// The tablet and desktop ☰. Controlled so it opens only once its lazy body is loaded: an open menu never
	// shows an empty box that then fills in (see `openMenu`).
	const [menuOpen, setMenuOpen] = React.useState(false);
	// `openSettingsSection(id)` from anywhere opens Settings at that section (settings-map.ts): the
	// shell opens the sheet; the sheet reads the asked section as it opens.
	React.useEffect(() => {
		const open = () => setWorkspaceOpen(true);
		addEventListener(SETTINGS_SECTION_EVENT, open);
		return () => removeEventListener(SETTINGS_SECTION_EVENT, open);
	}, [setWorkspaceOpen]);
	// Where Slide settings' loading shell records the slide as it was when the panel opened, so
	// the pane's reset reverts to that even when the panel's code arrives after an edit (panel-shells.tsx).
	const slideBaseline = React.useRef<SlideBaseline | null>(null);
	const libraryMounted = useLatch(libraryOpen);
	// Sessions that ended without a clean unload — the crash sentinel's harvest
	// (lib/crash-sentinel.ts). Collected once on mount, BEFORE anything else can
	// write to storage.
	const [crashReports, setCrashReports] = React.useState<CrashReport[]>([]);
	const [crashOpen, setCrashOpen] = React.useState(false);
	// COLLECTED, NEVER ANNOUNCED. There used to be a boot toast here, and it had to
	// go: a browser unloading a backgrounded tab is the ordinary end of most
	// sessions and is indistinguishable from a crash from inside the page, so what
	// the author actually saw was "The Studio stopped unexpectedly" on returning to
	// a tab that had been sitting idle — a crash notice where there had been no
	// crash. An alarm that is usually wrong is worse than no alarm, because it
	// spends the credibility the one true alarm needs. The way IN is Workspace →
	// General → Crash reports, a place the author goes rather than a thing that
	// finds them — and the same group carries the switch that decides whether
	// anything is recorded at all (off by default). This effect only READS, so it
	// is correct either way: with recording off it simply finds whatever was
	// recorded while it was on.
	React.useEffect(() => {
		setCrashReports(collectCrashReports(Date.now()));
	}, []);
	// NOT FIXED HERE, deliberately — see issue #1621. When the browser reloads a
	// dead tab BY ITSELF, this boot often has nothing to say: immediate reporting
	// needs `isSameTab`, which needs a navigation typed `reload`, and at least one
	// real browser does not type its own recovery load that way. Three designs for
	// closing that gap were built and all three were withdrawn — two guessed a
	// deadline against the wrong clock, and the third (a Web Lock held for the life
	// of the document, which is the RIGHT primitive for "is that document still
	// alive") makes the page ineligible for the back/forward cache, which silently
	// kills the `bfcached` signal two lines below in `onPageHide` — the iOS
	// eviction path, on the platform the report came from. Until that trade is
	// settled the report waits out the staleness window, which is slow but never
	// accuses a live tab.
	const dismissCrash = React.useCallback((id: string) => setCrashReports((was) => was.filter((r) => r.id !== id)), []);
	// Workspace → Crash reports → View. See OPEN_CRASH_REPORT_EVENT for why this is
	// an event and not a prop.
	React.useEffect(() => {
		// RE-COLLECT, don't just open. `crashReports` was gathered once at mount,
		// but a report that is not same-tab only becomes eligible after the
		// staleness window — so Workspace could count one (it re-collects on open)
		// while the shell still held none, the sheet was never mounted, and View
		// was a button that did nothing at all.
		const open = () => {
			setCrashReports(collectCrashReports(Date.now()));
			setCrashOpen(true);
		};
		addEventListener(OPEN_CRASH_REPORT_EVENT, open);
		return () => removeEventListener(OPEN_CRASH_REPORT_EVENT, open);
	}, []);
	// Mobile StudioDrawer "back" behavior: a row that opens a further sheet (Library,
	// Reader views, Version history, Search, Feedback, Add slide) used to just
	// close the drawer and open the child — so dismissing the child dropped the user all
	// the way back to the toolbar, not back to the drawer they came from (reported).
	// `closeDrawerAndOpen` arms this flag when the drawer navigates away, and the effect
	// below re-opens the drawer once the surface it left for is gone — but ONLY when the
	// drawer was the one that opened it. Every one of these surfaces has other entry points
	// (the activity bar, the command palette, the tablet dropdown), and those paths never
	// arm the flag, so this is a no-op for them.
	//
	// `returns: false` is REQUIRED for a row that opens NO sheet — "Fix all issues" runs an
	// editor method, "Show me" starts a tour. Arming the flag for those left it armed
	// forever (nothing ever closes to disarm it), so the NEXT close of ANY wrapped sheet,
	// from ANY entry point, sprang the drawer open. Found by two independent design agents
	// reading this code; CI could never have caught it.
	//
	// WHY an effect over "no child is open" rather than wrapping each sheet's own
	// `onOpenChange` (which is what this did first): the wrapper fired on the CLOSING sheet
	// and could not see what opened in the same commit. Two live paths broke it — the
	// command palette's `run` is `onOpenChange(false); fn()`, so drawer → Search → "Library"
	// re-opened the drawer UNDERNEATH the Library it just launched; and Lenses/Library also
	// close via a bare `setActiveAssistant(null)` (the docked frame is a div and never fires
	// `onOpenChange`), which left the flag armed indefinitely. Deriving the reopen from the
	// SET of child surfaces makes both correct by construction: whatever closed, the drawer
	// comes back exactly when nothing it could have launched is on screen any more.
	const [drawerPendingReturn, setDrawerPendingReturn] = React.useState(false);
	const disarmDrawerReturn = React.useCallback(() => setDrawerPendingReturn(false), []);
	const closeDrawerAndOpen = React.useCallback((openChild: () => void, opts?: { returns?: boolean }) => {
		setMoreOpen(false);
		setDrawerPendingReturn(opts?.returns !== false);
		openChild();
	}, []);
	// When the reference-doc picker's "Manage in Library" link opens the Library, jump
	// it straight to the Docs tab (#651). Undefined for the normal Library button.
	const [libInitialFilter, setLibInitialFilter] = React.useState<'refdoc' | 'motion' | undefined>(undefined);
	const [libFilterRequest, setLibFilterRequest] = React.useState(0);
	// The Docs deep-link is one-shot: clear it whenever the Library leaves the assistant
	// slot. Desktop closes the docked Library via the activity-bar launcher (a plain
	// `setActiveAssistant(null)` — the docked `LibraryFrame` is a div and never fires
	// `onOpenChange`), so this effect, not the sheet handler, is the reset of record; the
	// NEXT open lands on the default filter, not Docs.
	React.useEffect(() => { if (!libraryOpen) setLibInitialFilter(undefined); }, [libraryOpen]);
	const [presentOpen, setPresentOpen] = React.useState(false);
	// Present OVERLAYS the current view (its z-100 backdrop fully covers Foundry; rename-vocabulary: keep, a modal's backdrop), so it
	// does NOT leave Foundry — Escape returns you there with your in-progress theme/component
	// work intact. Present renders its OWN preview (PresentOverlay), so opening it never
	// disturbs the editor's in-flow preview; an earlier version unmounted Foundry to force a
	// global iframe count of 1, which silently destroyed unsaved Foundry state (the view
	// keeps it in un-persisted useState) — the adversarial trio flagged that as data loss, so
	// Present now leaves Foundry mounted.
	// Present is the heaviest thing the Studio opens (a second render surface, plus a
	// popup window when the Stage is used) — the crumb is what tells a later
	// crash report that the heap climb started here.
	const openShare = React.useMemo(() => whenOpen(() => setShareOpen(true)), [whenOpen, setShareOpen]);
	// An empty deck has nothing to play: every door to Present (button, tab, palette, menu) says so instead of opening a
	// blank slide numbered 1 (2026-11-17-compose-empty-deck.md).
	const openPresent = React.useCallback(() => { if (stillOpening()) return; if (isBlankDeck(sourceRef.current)) { notify('Add a slide to present.'); return; } crashCrumb('action', 'opened Present'); if (livePresentRef.current) setPresentByRoom(true); setPresentOpen(true); }, [stillOpening]);
	// While someone presents to everyone, this person's own Present joins it (the way back in, §7.2).
	const livePresentRef = React.useRef(false);
	// Live (§7.2): a Present opened by the room follows the presenter; one this person opened does not.
	const [presentByRoom, setPresentByRoom] = React.useState(false);
	const [presentFollow, setPresentFollow] = React.useState<(PresentPlace & { by: string }) | null>(null);
	const reportPresentPlace = React.useCallback((p: PresentPlace | null) => followBus.setLocal('present', p), []);
	const presentByRoomRef = React.useRef(false);
	presentByRoomRef.current = presentByRoom;
	// #1751 (engineering/decisions/2026-08-23-studio-shell-decomposition.md):
	// PresentOverlay is React.lazy below. `presentEverOpened` latches true once PresentOverlay
	// has actually MOUNTED (via its `onReady` callback below) and never resets, so from then on
	// it stays mounted across close/reopen like Editor/ComposeView do — PresentOverlay's own
	// internal state (`idx`, its `prevOpenRef` open-transition tracking) is written assuming it
	// never unmounts once it has rendered once; its `if (!open)` cleanup effects (closing the
	// Stage window, resetting rehearsal state) depend on that too.
	//
	// Deliberately NOT latched on `presentOpen` alone (a first cut of this did, and shipped a
	// second regression, caught in review): the chunk fetch is async, so between the click and
	// the mount there is a window where `presentOpen` is true but nothing has mounted yet. If
	// the latch fired eagerly on click, that window's Suspense boundary could never unmount —
	// Escape/backdrop-dismiss (rename-vocabulary: keep, a modal's backdrop) below flips `presentOpen` back to false, but with the latch
	// already true the wrapping condition stays true regardless, so the loading fallback would
	// keep showing, unresponsive, until the fetch happens to finish. Gating the latch on actual
	// mount instead means that same Escape/dismiss, pressed before the first mount, unmounts the
	// whole boundary and cancels the wait for real — and is still a no-op safety-wise on every
	// mount AFTER the first, since PresentOverlay is then already staying mounted.
	const [presentEverOpened, setPresentEverOpened] = React.useState(false);
	// While Present is requested but not yet mounted (first load in flight), nothing else owns
	// Escape — PresentOverlay binds its own window Escape handler once mounted, and the shell's
	// own key handler (below, `presentOpenRef.current` check) deliberately defers to it whenever
	// Present is open. Without this, a slow connection leaves Escape (and everything else) dead
	// for however long the chunk takes — a regression this split introduced, since the pre-split
	// PresentOverlay was always mounted and always owned Escape. Scoped narrowly: removes itself
	// the moment PresentOverlay actually mounts (`presentEverOpened` flips true) or Present closes.
	React.useEffect(() => {
		if (!presentOpen || presentEverOpened) return;
		const onLoadingEscape = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setPresentOpen(false);
			// Tab goes to the cover's Cancel and stays there: the Studio behind the cover is hidden,
			// so a keyboard user must not step through controls they cannot see. The cover still
			// takes no focus on its own (a second Enter on Present must not land on Cancel).
			if (e.key === 'Tab') {
				const cancel = document.querySelector<HTMLButtonElement>('button[aria-label="Cancel opening Present"]');
				if (cancel) {
					e.preventDefault();
					cancel.focus();
				}
			}
		};
		window.addEventListener('keydown', onLoadingEscape);
		return () => window.removeEventListener('keydown', onLoadingEscape);
	}, [presentOpen, presentEverOpened]);
	// Regression this same split introduced, caught before merge: `applyReadAloudDebugParam()`
	// (the `?readaloud-debug=1` URL param, a documented on-device debug path) used to fire on
	// every Studio load because PresentOverlay's own boot effect ran unconditionally — it was
	// ALWAYS mounted, just internally hidden. Now that PresentOverlay only mounts on first
	// Present open, that effect no longer runs at Studio boot. Call it here too so the param is
	// honored immediately regardless of whether Present is ever opened; PresentOverlay's own
	// call (on its own first mount) stays as a harmless no-op re-application.
	React.useEffect(() => { applyReadAloudDebugParam(); }, []);
	// PERSIST the live preview-box rect (viewport fractions) on unload, so the next reload's
	// pre-hydration Nacre shell (studio.astro) can place its skeleton at the EXACT rect the
	// app will re-measure — a same-device reload then shows zero geometry jump at hand-off.
	// This replays the app's OWN measured rect (previewBoxRef, the in-flow preview's box),
	// so the shell reimplements none of the split/stop/ratio layout math
	// and can't drift from it. Geometry only — no slide content is stored (that stays the
	// Nacre-only, state-blind skeleton). Skipped while Present is open (its box is the
	// slide-row card, not the editor anchor) and for a parked/collapsed 0-size box.
	// Is the CURRENT layout one the app can BOOT into? A stored rect is REPLAYED by the next
	// load's shell, so it has to describe a layout the app will actually re-measure. Two
	// pieces of layout state are transient in a way the rect cannot express:
	//   · DOCKED PANELS are not persisted at all (`activeAssistant`/`activeSettings` start
	//     null at every stop) — the app always boots with the Settings/assistant columns
	//     closed. A rect captured with the Coach open painted a 601px box on a 1440 Craft
	//     reload that the app immediately re-drew at 708px.
	//   · A COLLAPSED pane lives in sessionStorage while the rect lives in localStorage, so
	//     the two disagree in a NEW TAB by construction.
	//   · A TRANSIENT STOP (`quietened` / `revealCraft`) changes what is rendered without
	//     changing what is persisted, so the measured stop is not the stop that will boot.
	// `splitPanelIds` already names the docked set (just the editor|preview pair means nothing
	// is docked), so it is the honest test for the first — the same list the layout store
	// buckets by.
	// When the layout is not boot-shaped, DROP the stored rect rather than leave a stale one
	// to be replayed: the shell's compute path models every boot layout there is (stop,
	// breakpoint, cinema, the Craft activity rail, the persisted split AND the collapsed
	// side), so falling back to it is correct, not a degradation.
	//
	// Through a REF (the `splitApiRef` idiom below) because the split hook is declared ~1200
	// lines further down — and because the answer wanted is the one true when `pagehide`
	// FIRES, not the one captured when the listener was registered.
	const rectBootShapedRef = React.useRef(true);
	// The layout the app last RENDERED — breakpoint and cinema — against which `persistRect` checks
	// the viewport it is about to divide by. The media queries flip the instant the viewport does;
	// the render follows a `change` event and a commit later. Leave the page inside that window
	// (rotate a phone out of landscape and lock it within a frame) and the box on screen is still
	// the full-bleed cinema one while `innerWidth`/`innerHeight` are already portrait: a
	// portrait-shaped rect the aspect gate accepts, replayed 16px off on the next load. A layout
	// that has not caught up describes no boot, so it takes the same DROP as one that is not
	// boot-shaped. Set at render next to `landscapePhone`, further down.
	const renderedLayoutRef = React.useRef<{ bp: Breakpoint; landscapePhone: boolean } | null>(null);
	React.useEffect(() => {
		const persistRect = () => {
			if (presentOpen) return;
			const rendered = renderedLayoutRef.current;
			const lagging = !rendered || rendered.bp !== readBreakpoint() || rendered.landscapePhone !== readLandscapePhone();
			if (!rectBootShapedRef.current || lagging) {
				try { localStorage.removeItem(PREVIEW_RECT_KEY); } catch {}
				return;
			}
			const el = previewBoxRef.current;
			if (!el) return;
			const r = el.getBoundingClientRect();
			const vw = window.innerWidth;
			const vh = window.innerHeight;
			if (r.width < 40 || r.height < 40 || vw < 1 || vh < 1) return;
			try {
				localStorage.setItem(
					PREVIEW_RECT_KEY,
					JSON.stringify({
						l: +(r.left / vw).toFixed(4),
						t: +(r.top / vh).toFixed(4),
						w: +(r.width / vw).toFixed(4),
						h: +(r.height / vh).toFixed(4),
					}),
				);
			} catch {}
		};
		const onVisibility = () => { if (document.visibilityState === 'hidden') persistRect(); };
		window.addEventListener('pagehide', persistRect);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			window.removeEventListener('pagehide', persistRect);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [presentOpen]);
	const cmdGate = useOpenGate(); // search (⌘K)
	const setCmdOpen = cmdGate.set;
	const [moreOpen, setMoreOpen] = React.useState(false); // the compact "⋯ More" overflow menu
	const [shortcutsOpen, setShortcutsOpen] = React.useState(false); // the "?" list of keyboard shortcuts
	const [insertOpen, setInsertOpen] = React.useState(false);
	// WHERE the gallery's pick goes, fixed when it opens (2026-10-27-slide-structure-strip.md §5): a focus move while it is
	// open cannot change it. Null means after the slide in view at the time of the pick (the palette, Compose's divider).
	const [insertTarget, setInsertTarget] = React.useState<{ side: NewSlideSide; at: SlideAt; name: string } | null>(null);
	// What a strip action just did, said ON the strip (just above it, where the read hint sits) with its Undo there, not in
	// a toast: the owner's call, 2026-10-28 ("toast stuff is out of character"). The next action replaces it.
	const [stripNote, setStripNote] = React.useState<{ text: string; undo: string | null; n: number } | null>(null);
	const sayOnStrip = (text: string, undo: string | null = null) => setStripNote((p) => ({ text, undo, n: (p?.n ?? 0) + 1 }));
	// The note's Undo is the one history's newest step only until the deck changes again: any later change, even one that
	// leaves the text as the op left it (a letter typed and erased), takes the Undo away for good, so it never undoes
	// something other than the op it names. ⌘Z still walks the history back to it.
	React.useEffect(() => {
		setStripNote((p) => (p && p.undo !== null && p.undo !== source ? { ...p, undo: null } : p));
	}, [source]);
	React.useEffect(() => {
		if (!stripNote) return;
		const t = setTimeout(() => setStripNote(null), 6000);
		return () => clearTimeout(t);
	}, [stripNote]);
	// What the New slide door says for a moment after an add, in the door itself, instead of a toast.
	const [addedNote, setAddedNote] = React.useState<string | null>(null);
	React.useEffect(() => {
		if (!addedNote) return;
		const t = setTimeout(() => setAddedNote(null), 1800);
		return () => clearTimeout(t);
	}, [addedNote]);
	const [iconsOpen, setIconsOpen] = React.useState(false);
	// Every surface a StudioDrawer row can launch. The drawer comes back when the LAST of
	// them closes — see `drawerPendingReturn` above for why this is a set, not a wrapper.
	// Settings and Live count too: the drawer's rows open them (studio-menu.ts), and a surface missing here
	// re-springs the drawer on top of it the moment it opens. So does the crash report, which Settings opens
	// as it closes (Advanced › Crash reports › View).
	const drawerChildOpen = lensesOpen || libraryOpen || insertOpen || iconsOpen || liveOpen || crashOpen;
	const drawerChildGates = React.useMemo(() => [feedbackGate, historyGate, workspaceGate, cmdGate], [feedbackGate, historyGate, workspaceGate, cmdGate]);
	// Deck Inspector sections as pill-tabs (ordered by reach): Look leads; the
	// read-aloud groups (Pace, Delivery, Terms) fold into one Speech tab so the panel
	// isn't a wall of five stacked groups. (Supersedes 2026-07-03-slide-settings-pill-tabs
	// §"Deck inspector: NOT tabbed" — see 2026-07-17-panel-drawer-cohesion.)
	const [deckTab, setDeckTab] = React.useState<DeckTab>('look');
	// Live: say which settings panel and section are open, and open the ones a person we follow is in.
	// The Live session decides when (one typing gate); these only decide how.
	const deckSectionIdsRef = React.useRef<string[]>([]);
	useAppliedKey('inspector', (v) => {
		if (v === null) return;
		if (v === 'deck' || v === 'slide') revealCraftDock();
		setActiveSettings(v === 'deck' || v === 'slide' ? v : null);
	});
	useAppliedKey('section', (v) => {
		if (v === null) return;
		const scope = followBus.freshApplied('inspector') ?? followBus.getLocal('inspector');
		if (scope === 'deck' && deckSectionIdsRef.current.includes(v)) setDeckTab(v as DeckTab);
	});
	// ── Find + browse, shared by both Inspector scopes ────────────────────────
	// VIEW is one preference for deck AND slide (studio-store's `settings-view` key):
	// someone who wants the flat list wants it for settings, not for half of settings.
	// It persists — a view choice is furniture, and re-picking it every session is the
	// kind of tax a setting exists to remove.
	const [settingsView, setSettingsViewState] = React.useState<SettingsPanelView>(() => loadSettingsView());
	const setSettingsView = React.useCallback((v: SettingsPanelView) => { setSettingsViewState(v); saveSettingsView(v); }, []);
	// Basic / Advanced — how MUCH of each panel shows (ui/settings-view.tsx `SettingsTier`).
	// One choice for both scopes, like the layout above it.
	const [settingsTier, setSettingsTierState] = React.useState<SettingsPanelTier>(() => loadSettingsTier());
	const setSettingsTier = React.useCallback((t: SettingsPanelTier) => { setSettingsTierState(t); saveSettingsTier(t); }, []);
	// QUERY is NOT shared and NOT persisted, and both are deliberate: a search is a
	// question about one panel you are looking at now, so carrying it across a scope
	// switch (or a reload) would hide most of the panel for a reason the user has
	// forgotten. The slide scope owns its own pair inside SlideContext.
	// One pair PER SCOPE, because the one search field lives in the scope banner and serves
	// whichever scope is open — switching scopes must not carry a query into a panel whose
	// rows it was never about.
	const [deckQuery, setDeckQuery] = React.useState('');
	const [deckSearching, setDeckSearching] = React.useState(false);
	const [slideQuery, setSlideQuery] = React.useState('');
	const [slideSearching, setSlideSearching] = React.useState(false);
	const [checkpoints, setCheckpoints] = React.useState<Checkpoint[]>(() => loadCheckpoints(loadBootDeck().id));
	// One-click Undo for the LAST panel settings change — a light complement to ⌘Z /
	// Version history. Each change captures the pre-change source; Undo restores it.
	// `prev` = source before the change (what Undo restores); `next` = source right
	// after it, so Undo can tell whether anything was typed since (and stay out of the
	// way if so — it must never silently swallow edits the user made afterward).
	// Tracks the pending Undo toast (Sonner owns its display) so the reactive effect
	// below can dismiss it the instant the source moves on its own. `next` is the
	// source right after the write; `id` is Sonner's handle for dismiss().
	const [undo, setUndo] = React.useState<{ next: string; id: string | number } | null>(null);
	const undoRaiseRef = React.useRef(-1);
	const undoRef = React.useRef(undo);
	undoRef.current = undo;
	const [palette, setPalette] = React.useState(() => {
		try {
			return localStorage.getItem('feybon-studio-palette') || DEFAULT_PALETTE;
		} catch {
			return DEFAULT_PALETTE;
		}
	});
	// The phone's pane, decided at the first render from the text the tab already holds (boot-pane.ts): an empty deck
	// opens in Compose, a deck with slides in Preview. The pre-paint seed draws the same pane, so nothing flips.
	// A reload of the same deck returns to the pane the author left (`readPhonePane`; the owner's answer "B").
	const bootPaneRemembered = React.useRef(readPhonePane(deck.id));
	const [mobilePane, setMobilePane] = React.useState<PhonePane>(() => bootPaneRemembered.current ?? bootPhonePane(deckLoaded(deck.id) ? source : null));
	const { on: mapOn, showing: mapShowing, mounted: mapMounted, toggle: toggleMap, onReady: onMapReady, onFailed: onMapFailed } = useSlideMap();
	// Bumped on a tap over the iPhone-landscape cinema slide to re-reveal the whisper layer.
	const [whisperReveal, setWhisperReveal] = React.useState(0);
	// TYPING MODE: the Compose surface reports when the software keyboard is up (and the user
	// hasn't scrolled the chrome back into view) so the mobile top bands collapse for a clean
	// writing surface. Reset whenever we leave the edit pane so preview never starts collapsed.
	const [chromeCollapsed, setChromeCollapsed] = React.useState(false);
	// Saved themes from the SHARED Workbench library (asset-store, IndexedDB) — a
	// theme derived + saved in Foundry lands here and becomes selectable. Loaded
	// async (the store is IndexedDB); refreshed after a save/delete.
	const [savedThemes, setSavedThemes] = React.useState<StudioTheme[]>([]);
	React.useEffect(() => {
		knownPalettesRef.current = [...BUILTIN_PALETTES, ...savedThemes.map((t) => t.name)];
	}, [savedThemes]);
	// The saved theme Foundry opens ON, so a theme can be reopened and edited
	// rather than only made once. Until this existed there was no path back into a
	// saved theme at all: <Foundry> took no seed, so the CSS a user saved was
	// unreachable from the UI that produced it.
	const [foundrySeed, setFoundrySeed] = React.useState<FoundrySeed | null>(null);
	// A plain function, not a `useCallback`: `setLibraryOpen` and `setView` are not
	// bare state setters here, and every other prop Library takes is an inline arrow
	// anyway — a memo that has to list them buys nothing and can go stale.
	//
	// ONE OPENER PER KIND, all three the same three steps. They stayed one function
	// while only themes could be reopened; splitting them is what lets the seed carry
	// its KIND, which is what tells Foundry which faculty to land on.
	const openInFoundry = (next: FoundrySeed) => {
		setFoundrySeed(next);
		setLibraryOpen(false);
		setView('foundry');
	};
	const editTheme = (t: StudioTheme) => openInFoundry({ kind: 'theme', record: t });
	const editLayout = (c: StudioComponent) => openInFoundry({ kind: 'component', record: c });
	const editFinish = (f: StudioFinish) => openInFoundry({ kind: 'finish', record: f });
	const editMotion = (m: StudioScene) => openInFoundry({ kind: 'motion', record: m });
	// CLEARED ON EVERY EXIT, not just Foundry's own Close. `view` moves from
	// 'foundry' through at least six other paths (the launcher's Decks item, the
	// mode buttons, a share/present entry), and a seed left standing means the NEXT
	// visit to Foundry silently opens on someone else's saved theme — id-pinned, so
	// naming it something new renames and overwrites the original. One effect on the
	// view is the only place that catches all of them.
	React.useEffect(() => {
		if (view !== 'foundry') setFoundrySeed(null);
	}, [view]);
	// Current palette read through a ref so refreshThemes (a stable callback) can
	// self-heal without re-subscribing on every palette flip.
	const paletteRef = React.useRef(palette);
	paletteRef.current = palette;
	// biome-ignore lint/correctness/useExhaustiveDependencies: applyPalette closes only over stable setters/consts, and palette is read via paletteRef — a stable callback is intended (no re-subscribe per palette flip).
	const refreshThemes = React.useCallback(() => {
		listStudioThemes()
			.then((list) => {
				setSavedThemes(list);
				// Self-heal a dead active palette: if the persisted choice is neither a
				// built-in nor a (still-)present saved theme — e.g. it was deleted in
				// another session — fall back to the default, so the preview isn't stuck
				// rendering an unresolvable name. Checked AFTER the list resolves, so a
				// valid saved slug is never reset mid-load.
				const p = paletteRef.current;
				if (!BUILTIN_PALETTES.includes(p) && !list.some((t) => t.name === p)) applyPalette(DEFAULT_PALETTE);
			})
			.catch(() => setSavedThemes([]));
	}, []);
	React.useEffect(() => { refreshThemes(); }, [refreshThemes]);
	// Dismiss the SSG instant-shell (studio.astro) once the live preview is ready.
	// Fade over a beat so any sub-frame gap between removing the static slide and
	// the live iframe revealing is imperceptible. Idempotent (the node is gone
	// after the first call); a mount backstop below still clears it if the engine
	// never signals a first render, so a broken engine can't trap the user behind it.
	const dismissSsrShell = React.useCallback((holdForLive?: HTMLIFrameElement | null) => {
		const el = document.getElementById('studio-ssr-shell');
		if (!el) return;
		// A SHELL CARRYING THE SAVED SLIDE (saved-slide.ts) does not cross-fade. The live slide fades in over the app's own
		// Nacre, so a shell fading out at the same time shows that Nacre through both half-transparent layers: a ghost of
		// the placeholder over a slide that was already on screen. Instead the shell stays fully up until the live frame
		// is fully opaque, then goes in one paint, which shows nothing because the copy and the live slide are the same
		// picture. The wait has no clock of its own. It ends at once when the copy goes (an edit, a move to another slide) or
		// the preview remounts, because the shell's bare placeholder must never cover a live slide; the backstop ends the rest.
		const copy = paintedSavedSlide();
		if (holdForLive && copy && copy.style.opacity === '1') {
			// The frame's `opacity` is only a revealed flag: the fade runs on its display-sized slot (single-slide-render.ts
			// `fadeInSlot`), so the live slide covers the app's Nacre once the slot's fade has finished, not before.
			// It can fade TWICE: fonts that land after the font gate gave up re-fade it from nothing (`armLateFonts`), up to
			// 50 ms after they are in (preview-font-gate.mjs polls). So its fonts must be in, and nothing may fade for 9
			// frames in a row: 150 ms at 60 Hz, 75 at 120.
			let frames = 0;
			const wait = () => {
				if (!el.isConnected) return;
				// `getAnimations` drops a fade once it is over, so an empty list means the slot is whole.
				const doc = holdForLive.contentDocument;
				frames = holdForLive.style.opacity === '1' && doc?.fonts.status === 'loaded' && !holdForLive.parentElement?.getAnimations().length ? frames + 1 : 0;
				if (frames > 8 || !doc || copy.style.opacity !== '1') return el.remove();
				requestAnimationFrame(wait);
			};
			requestAnimationFrame(wait);
			return;
		}
		el.style.transition = 'opacity 220ms ease';
		el.style.opacity = '0';
		// The Nacre-only shell carries no slide CSS to clean up (the retired snapshot/newcomer
		// paths owned `#ssr-snap-css` / `#ssr-newcomer-css`); just remove the node after the fade.
		setTimeout(() => el.remove(), 260);
	}, []);
	// STAGE 1 of the hand-off: uncover the app's chrome the frame it has painted, instead of
	// holding it under the shell until the engine's first slide arrives.
	//
	// The shell stands in for two things that become ready at different times — the chrome
	// (ready at React's first commit) and the live preview (ready when the engine renders).
	// Waiting for the second before releasing the first is what produced the reported flicker:
	// the app's finished chrome sat under an opaque cover at .62 for 672ms on a fast local path
	// and 3463ms at 1200kbps, then cross-faded to 100%. Measured with `scripts/handoff-bench.mjs`.
	const revealAppChrome = React.useCallback(() => {
		const el = document.getElementById('studio-ssr-shell');
		// Idempotent — StrictMode's dev double-mount lands here a second time.
		if (!el || el.dataset.handoff) return;
		// THE STAND-IN GOES TO `opacity: 0` IN ONE PAINT, and a ramp was tried here and does not
		// work — for a reason worth writing down, because the code for it looks correct.
		//
		// The residual defect this would address is real: the shell's chrome is muted to .62 and
		// the app's is at 1, and `studio-shell-parity` holds their geometry to 2px, so the swap
		// is a pure tone step — measured on video at +4.9 luminance points on a stretch of the
		// bar carrying no text at all, and about 46% of the viewport's pixels changing in a
		// single paint. Resolving the mute BEFORE the swap would make the hand-off zero by
		// construction rather than zero by timing.
		//
		// It cannot be done here. Three forms were tried and each measured as a single-frame
		// jump with no intermediate frames: `transition` set beside the value (a transition
		// needs its property already in the before-change style), the transition declared in the
		// stylesheet so it always is, and `Element.animate`. The last one says why — the
		// animation is created and reports `playState: 'running'`, and its `currentTime` stays
		// at **0** for the whole window while wall-clock time advances 140ms. A new animation is
		// pending until the first animation frame resolves its start time, and this instant is
		// the most main-thread-saturated moment of the boot: a `longtask` observer shows 78ms
		// and 107ms tasks in exactly this window, so no frame is produced, the animation never
		// starts, and the swap timer cancels it having painted nothing.
		//
		// So the moment that makes a same-paint swap correct — no frames needed between the two
		// states — is the same moment that makes any timed transition unreliable. The step
		// stays, and the only thing that removes it is removing the .62 mute, which is a design
		// call (it earns its place for the ~0.7-4s the stand-in is inert and would otherwise
		// read as ready). Recorded in the decision note; not taken unilaterally.
		const paint = el.querySelectorAll<HTMLElement>('.ssr-chrome, .ssr-band');
		// `opacity: 0` rather than display:none or node removal. Both of those were tried and
		// both broke something no gate could see: a display:none RULE lost the cascade (the
		// bands are shown by `:root[data-ssr-chrome] #studio-ssr-shell .ssr-band` at (1,3,0)
		// against a teardown selector on the shell id at (1,2,0), so the chrome went and the
		// bands stayed, ghosting the app's slide navigator); and REMOVING the bands deletes 3 of
		// the 5 roots `studio-shell-parity` enumerates, which — since those specs hold the
		// ENGINE rather than the island — left them racing hydration: with the woff2 delayed
		// 900ms the parity spec read 14 controls against the app's 25 and reported eleven
		// missing controls that are in fact drawn. What both have in common is that they take
		// the box out of layout, and the box is what those specs read.
		//
		// `visibility: hidden` would ALSO work, and an earlier version of this comment claimed
		// otherwise — that Playwright treats it as not visible and so it fails the same specs.
		// It does not: those specs read `getBoundingClientRect` inside `page.evaluate`, and
		// `visibility: hidden` preserves the box. A checker built that mutant and the whole set
		// passed. So this line is a choice between two workable forms rather than the only one
		// that survives, and what the suite actually pins is the box: the stage-1 spec asserts
		// the chrome and bands still have one, which is what rules the other two out.
		//
		// Both writes in ONE frame. Clearing the ground first would let the app's chrome show
		// through UNDER the stand-in's, two copies of the same dark ink superimposed.
		for (const n of paint) n.style.opacity = '0';
		// Inline, because `:root[data-mode="dark"] #studio-ssr-shell` sets the ground at (1,2,0)
		// and a rule here would lose to it in dark mode only.
		el.style.background = 'transparent';
		el.dataset.handoff = 'chrome';
	}, []);
	// A LAYOUT effect WITH NO rAF, which makes the swap atomic — and both halves of that were
	// measured rather than reasoned.
	//
	// `useEffect` is a PASSIVE effect: React schedules it, the browser paints the commit first,
	// and the callback runs whenever the scheduler comes back to it. Measured: header painted
	// 481ms, reveal 817ms. `useLayoutEffect` runs synchronously at the end of the commit, which
	// anchors it to the right commit — but on its own it only moved the reveal to 784ms against
	// a 529ms paint, because the reveal was still behind two `requestAnimationFrame` hops and a
	// `longtask` observer shows 78ms and 107ms tasks landing in exactly that window. rAF cannot
	// run during a long task, and the engine load guarantees long tasks here.
	//
	// So there is no rAF. A layout effect runs after React has mutated the DOM and BEFORE the
	// browser rasterizes that mutation, so setting the attribute here puts the app's chrome
	// appearing and the shell's stand-in disappearing in the SAME paint. The visitor never sees
	// either state alone — which is strictly better than the double-rAF's "wait until the app is
	// provably painted, then uncover a frame later", and it is what removes the window instead
	// of shortening it.
	//
	// The risk this trades for is the opposite one: revealing a chrome that has not SETTLED, if
	// the app needed a second commit to reach its final layout. That is not a judgment call left
	// hanging — `handoff-bench.mjs` tracks the app's own header, preview bar and Reader-view pill
	// for sub-pixel movement after the reveal, and a settle would show up there as a shift.
	React.useLayoutEffect(revealAppChrome, [revealAppChrome]);
	/** Tell the shell how the live preview under it is doing: studio.astro's rules uncover its card, or its bar. An attribute
	 *  and not `:has()`, which made every typed letter restyle the page (gotchas/css.md). */
	const tellShell = React.useCallback((preview: 'ok' | 'failed' | 'crashed') => {
		const el = document.getElementById('studio-ssr-shell');
		if (el) el.dataset.preview = preview;
	}, []);
	const onPreviewFailed = React.useCallback((failed: boolean) => tellShell(failed ? 'failed' : 'ok'), [tellShell]);
	React.useEffect(() => {
		// Backstop: never trap the user behind the static shell if the engine never
		// signals a first render. 8s — the primary dismissal is onPreviewFirstRender
		// (fires on the live iframe's load event, reliable even on slow mobile once the
		// island hydrates), so this only fires on a genuinely broken engine, where a
		// shorter fade-out is better than a long stare. 8s is a deliberate compromise:
		// shortened from 12s (which left a broken-engine user waiting far too long) but
		// NOT down to 5s — on a slow-3G phone a working engine's 505KB fetch + hydrate +
		// first render can plausibly exceed 5s, and dismissing then would prematurely
		// reveal the app's own un-rendered preview (checker finding; the exact ceiling
		// wants real-device confirmation, #23).
		//
		// WITH A SLIDE ON THE SHELL (saved-slide.ts) 8 s proves nothing: an overloaded iPhone Simulator showed
		// slide, bare placeholder, slide (#4601). It stays until the live one, or until the
		// preview's own failure card, which a rule in studio.astro uncovers at once and which also catches a render that
		// hangs for 30 s (DeckPreview HUNG_RENDER_MS). That failure can also be a bar along this slide's foot, with the slide
		// all there is to see, so the end is far off: 5 minutes.
		const t = setTimeout(dismissSsrShell, paintedSavedSlide() ? 300000 : 8000);
		return () => clearTimeout(t);
	}, [dismissSsrShell]);
	const previewBoxRef = React.useRef<HTMLDivElement>(null);


	// Dismiss the instant-shell when the editor preview first renders (its own Nacre loader
	// now covers the preview area) OR at the 8s backstop above. The editor DeckPreview lives
	// in-flow in `previewBoxRef` and fires `onFirstRender` on its first paint — idempotent.
	// THE STAND-IN MUST AGREE WITH THE APP, OR IT GOES.
	//
	// Stage 1 makes the shell TRANSPARENT, and that quietly changes its contract. As an opaque
	// cover, any disagreement between the stand-in and the app was invisible during load and
	// showed only as a jump at hand-off — which is what `studio-shell-parity` and
	// `studio-instant-shell` measure, both of them comparing the two surfaces SEQUENTIALLY,
	// after the shell is gone. As a transparent overlay, a disagreement is visible
	// SIMULTANEOUSLY, as overlap. Nothing in the suite tested simultaneity.
	//
	// Two reachable disagreements, both measured:
	//   * the app's preview box MOVES under the stand-in — a posture change, a splitter drag, a
	//     docked panel. `seedGeometry()` re-runs on resize and orientationchange only, so it
	//     does not follow those. Clicking Read during the window put the app's box at
	//     49,75,1343,755 with the stand-in still at 683,251,737,415.
	//   * the two are simply somewhere else from the start. Persist a rect at 1440x900 and
	//     reload at 390x844: the seed replays 195.9,380.6,178.1,100.2 while the app lays out
	//     16,351.3,358,201.4 — a 178x100 Nacre floating inside a 358x201 one, counter-rotating
	//     at different phases, for the whole load. That is the artifact
	//     `2026-07-21-studio-preview-one-skeleton.md` calls structurally impossible; it was
	//     impossible because the shell was opaque, and stage 1 is what re-opened it.
	//
	// So the invariant is AGREEMENT, not movement. An earlier version watched whether the app's
	// box had CHANGED since it first became real, which catches the first case and is blind to
	// the second — there the app's box never moves, it is just never where the stand-in is. It
	// also needed an `armed` baseline, a `reseeding` amnesty counter and four capture-phase
	// listeners to avoid firing on a rotation. Comparing the two boxes needs none of that:
	// a rotation re-seeds BOTH, so they agree again on their own.
	React.useEffect(() => {
		// Sub-pixel rounding only, matching `studio-shell-parity`'s TOL. A real disagreement is
		// tens of pixels; nothing here is trying to catch a half-pixel.
		const TOL = 2;
		// A disagreement has to PERSIST, and 400ms is sized off a measurement rather than taste.
		// The app's box can be legitimately apart from the stand-in for a beat in two places: a
		// rotation re-seeds the shell synchronously on the event while the app re-lays out over
		// the following frames, and on a landscape phone the box's FIRST real value is a
		// transient (76,0,693,390) that settles ~90-180ms later to 97,12,650,366 — which is
		// where the stand-in already is. At 150ms that second case cleared by a margin thin
		// enough to be luck; 400ms clears it with room, and costs nothing that matters, because
		// the case this exists to catch is a visitor changing the layout and then looking at the
		// result.
		const SETTLE_MS = 400;
		// Latched once the app's box has been REAL. Before that it is a placeholder — measured at
		// 40x22.5 at 1440x900, not the 38x20.5 an earlier comment here claimed — and comparing
		// against it would dismiss the shell during every boot. Note how close that is: the
		// placeholder sits EXACTLY on this 40px floor on the width axis, and only the height
		// keeps it un-real, which the wrong figure hid. The floor is not the only thing holding
		// the boot together either — measured, stage 1 fires ~170ms AFTER the app's box has
		// already settled, so on that path there is nothing to arm against in the first place.
		// On a landscape phone there IS a real-to-real transition (693x389.8 settling to
		// 650x365.6), and it is SETTLE_MS, not this floor, that covers it.
		let everReal = false;
		let apartSince = 0;
		let raf = 0;
		const tick = () => {
			const shell = document.getElementById('studio-ssr-shell');
			if (!shell) return;
			// `previewBoxRef.current` is read FRESH every frame, never captured. The holder is
			// not a stable node: it is one of three mutually exclusive JSX branches, so crossing
			// a breakpoint unmounts it and mounts another. An earlier version of this guard
			// captured it once in a `[]`-dep effect and went permanently dead after a 1440->600
			// ->1440 resize — watching a detached node, reporting no disagreement ever. This
			// file already documents that exact trap ~1900 lines away, for the same holder.
			const app = previewBoxRef.current?.getBoundingClientRect();
			const box = document.getElementById('ssr-slidebox')?.getBoundingClientRect();
			// No app box at all, once there was one, is the same disagreement: Foundry and the Reading view unmount the preview.
			if (box) {
				const real = app && app.width >= 40 && app.height >= 40;
				if (real) everReal = true;
				// A COLLAPSED PANE IS THE MOST COMPLETE DISAGREEMENT THERE IS, not the absence of
				// a reading. "Collapse preview" is one click away in the chrome stage 1 just made
				// visible: the app's box goes to 0,0,0,0 and the stand-in stays painted over the
				// middle of the editor until the backstop. Treating a sub-40px box as "no
				// reading" and skipping the comparison is what let that through — the floor
				// belongs on ARMING, which `everReal` now owns, not on reading.
				const apart = everReal && (!real || Math.abs(box.x - app.x) > TOL || Math.abs(box.y - app.y) > TOL || Math.abs(box.width - app.width) > TOL || Math.abs(box.height - app.height) > TOL);
				if (!apart) apartSince = 0;
				else if (apartSince === 0) apartSince = performance.now();
				else if (performance.now() - apartSince >= SETTLE_MS) {
					// Hand over to the app's own Nacre, which lives in that box and therefore
					// cannot be in the wrong place.
					return dismissSsrShell();
				}
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, [dismissSsrShell]);
	const onPreviewFirstRender = React.useCallback(() => {
		crashCrumb('render', 'first preview paint');
		markFirstSlideShown();
		dismissSsrShell(previewBoxRef.current?.querySelector<HTMLIFrameElement>('iframe.live'));
	}, [dismissSsrShell]);
	// Saved LOCAL components from the same shared library (kind:'component') —
	// authored + saved in the Foundry Component Studio. They become insertable AND
	// render styled (their CSS is injected where the deck uses them).
	const [localLayouts, setLocalLayouts] = React.useState<StudioComponent[]>([]);
	// Zip plugins (plugin-library.ts): kept in this browser only, run by the same door once approved.
	const [localPlugins, setLocalPlugins] = React.useState<StudioPluginRecord[]>([]);
	// What Compose draws a panel from for an installed plugin's `@kind{…}` span (its manifest's slot).
	const composePluginKinds = React.useMemo(() => pluginKindEntries(localPlugins), [localPlugins]);
	const refreshLayouts = React.useCallback(() => {
		// Keep a STABLE reference when nothing actually changed. The store resolves
		// async to a fresh array each call (often an empty one when IndexedDB is
		// absent); blindly setting it would flip `localLayouts` identity, churn
		// `knownWithLocal`, and make the editor reconfigure its linter and lint the whole deck again for nothing.
		const same = (a: StudioComponent[], b: StudioComponent[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.css === b[i].css && c.skeleton === b[i].skeleton && c.name === b[i].name && c.pkg?.files?.['transform.js'] === b[i].pkg?.files?.['transform.js'] && c.pkg?.manifest?.facts === b[i].pkg?.manifest?.facts);
		listStudioComponents()
			.then((list) => setLocalLayouts((prev) => (same(prev, list) ? prev : list)))
			.catch(() => setLocalLayouts((prev) => (prev.length ? [] : prev)));
		// The zip plugins share the Library's refresh: every place that changes the shelf calls this. The WHOLE record
		// decides "unchanged": a re-import that keeps the code but widens its returns, kinds or placeholder replaces the
		// record under the same id, and comparing only id, code and fence kept the old declaration live until a reload.
		listStudioPlugins()
			.then((list) => {
				// No plugin in the Library: no wait may stand in for one (code-packages/wait.ts).
				if (!list.length) forgetWaits();
				setLocalPlugins((prev) => (prev.length === list.length && prev.every((p, i) => JSON.stringify(p) === JSON.stringify(list[i])) ? prev : list));
			})
			.catch(() => {
				forgetWaits();
				setLocalPlugins((prev) => (prev.length ? [] : prev));
			});
	}, []);
	React.useEffect(() => { refreshLayouts(); }, [refreshLayouts]);
	// CODE PACKAGES: every saved layout carrying a transform is one the renders may run, each only
	// once this browser approved its code (docs/src/lib/code-packages/door.ts). The stamp names that
	// state and rides in the preview's extra CSS, which every preview and export cache keys on, so a
	// new package or approval re-renders the slides that showed the old state.
	const [codeStamp, setCodeStamp] = React.useState('');
	React.useEffect(() => {
		let live = true;
		const withCode = localLayouts.filter((c) => typeof c.pkg?.files?.['transform.js'] === 'string').map((c) => ({ name: c.name, code: c.pkg?.files?.['transform.js'] as string, facts: c.pkg?.manifest?.facts }));
		setCodePackages(withCode).then(
			() => { if (live) setCodeStamp(codePackagesStamp()); },
			// The door's chunk did not load (offline before it was ever fetched, or a renamed chunk):
			// no package runs, and the next Library change tries again.
			(e) => console.warn('feybon: the code-package door did not load', e),
		);
		return () => { live = false; };
	}, [localLayouts]);
	React.useEffect(() => {
		// The editor's lint and the engine both know these names, so a deck that lists one is not called wrong.
		setExternalPlugins(
			localPlugins.map((p) => p.name),
			localPlugins.map((p) => p.fence),
			localPlugins.map((p) => (p.kinds ?? []).map((k) => k.name)),
		);
		let live = true;
		setPlugins(localPlugins.map((p) => ({ name: p.name, fence: p.fence, code: p.code, ...(p.placeholder ? { placeholder: p.placeholder } : {}), ...(p.kinds?.length ? { kinds: p.kinds } : {}), ...(p.returns !== undefined ? { returns: p.returns } : {}), ...(p.css ? { css: p.css } : {}) }))).then(
			() => { if (live) setCodeStamp(codePackagesStamp()); },
			(e) => console.warn('feybon: the plugin door did not load', e),
		);
		return () => { live = false; };
	}, [localPlugins]);
	const removePlugin = React.useCallback((id: string) => { deleteStudioPlugin(id).then(() => refreshLayouts()); }, [refreshLayouts]);
	const onCodeApproved = React.useCallback(() => setCodeStamp(codePackagesStamp()), []);
	// An approval given or withdrawn in another tab of this browser: the stamp decides what this tab's previews draw
	// (code-packages/door.ts `approvalsInStamp`, #3292), so it must hear the change, or it keeps drawing the old answer.
	React.useEffect(() => {
		const heard = (e: StorageEvent) => {
			if (approvalsMayHaveChanged(e.key)) setCodeStamp(codePackagesStamp());
		};
		window.addEventListener('storage', heard);
		return () => window.removeEventListener('storage', heard);
	}, []);
	// LIBRARY PHOTOS (`asset:<name>`): the registry holds a name → object-URL map for the shared
	// assets plus this deck's own (media-urls.ts). Its stamp joins the preview's extra CSS, which
	// every preview and export cache keys on, so adding, deleting or re-scoping a photo re-renders
	// the slides that showed the old state. Loaded only once a deck, or the Library, needs it.
	const [assetStampText, setAssetStampText] = React.useState('');
	const assetsTouched = React.useRef(false);
	const refreshAssets = React.useCallback(() => {
		assetsTouched.current = true;
		import('./media-urls').then(async (m) => {
			await m.refreshAssetUrls();
			setAssetStampText(m.assetStamp());
		}).catch(() => {});
	}, []);
	// A photo added or deleted in ANOTHER tab changes the shelf under this one, and IndexedDB tells no one. Coming
	// back to this tab re-reads it (only once the registry has loaded; a deck with no photos never pays).
	React.useEffect(() => {
		const back = () => { if (document.visibilityState !== 'hidden' && assetsTouched.current) refreshAssets(); };
		window.addEventListener('focus', back);
		document.addEventListener('visibilitychange', back);
		return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
	}, [refreshAssets]);
	// Behind the Drive flag (lib/drive-auth/account-store.ts DRIVE_FLAG_KEY), read once: the outside-edit review mounts.
	const [driveOn] = React.useState(() => {
		try {
			return localStorage.getItem('feybon:drive') === 'on';
		} catch {
			return false; // storage blocked: no Drive either
		}
	});
	deckIdRef.current = deck.id;
	// The spend ledger books each charge under the open deck, so the chat can say what THIS deck has cost.
	React.useEffect(() => setSpendDeck(deck.id), [deck.id]);
	// The text a strip op just wrote. In a Live session the shared-text write makes it an undo step of its own in the
	// binding's history, rather than merging it with typing next to it (live-controller `structural`). Cleared as soon as
	// the deck moves on, so a later write that happens to match it is not taken for an op.
	const structuralRef = React.useRef<string | null>(null);
	// The Library photos the editor completes `asset:` against. Read when you type an image reference: the registry (and the
	// shelf) load on that first use, scoped to the OPEN deck so its own photos are offered beside the shared ones.
	const completionAssets = React.useCallback(
		() =>
			import('./media-urls').then(async (m) => {
				await m.setActiveAssetDeck(deckIdRef.current);
				// Re-read the shelf each time the menu opens (one IndexedDB read): a photo added in another tab is offered at once.
				await m.refreshAssetUrls();
				return m.assetChoices();
			}),
		[],
	);
	// Feybon's sample art, for `sample:` inside an image reference: the names the site stages beside the files
	// (docs/scripts/sync-playground-assets.mjs writes samples/index.json), fetched on first use and kept. A failed
	// fetch is not kept, so the next menu tries again.
	const samplesListRef = React.useRef<Promise<string[]> | null>(null);
	const themeBaseForSamples = options?.themeBase ?? null;
	const completionSamples = React.useCallback(() => {
		if (!samplesListRef.current) {
			const base = themeBaseForSamples ? samplesBaseFor(themeBaseForSamples) : undefined;
			if (!base) return Promise.resolve([] as string[]);
			samplesListRef.current = fetch(`${base}index.json`)
				.then((r) => (r.ok ? (r.json() as Promise<unknown>) : Promise.reject(new Error(String(r.status)))))
				.then((names) => (Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : []))
				.catch(() => {
					samplesListRef.current = null;
					return [] as string[];
				});
		}
		return samplesListRef.current;
	}, [themeBaseForSamples]);
	// Saved (Foundry) FINISHES from the same shared library (kind:'finish') — a
	// finish designed + saved in the Finish faculty lands here, becomes pickable in
	// the Inspector Finish menu, and renders in the deck preview (its CSS injected +
	// its class applied — the consumption loop). Loaded async; refreshed on save/delete.
	const [savedFinishes, setSavedFinishes] = React.useState<StudioFinish[]>([]);
	// A live session's Library records, as the host shared them (themes, finish recipes, component
	// names), held in memory for the session only (2026-10-20-live-uniform-experience.md §5.2). They
	// join what this browser RENDERS; exports and the `.feybon` file keep this browser's own Library.
	const [sessionRecords, setSessionRecords] = React.useState<LiveRecords>(NO_RECORDS);
	const sessionThemes = React.useMemo<StudioTheme[]>(() => sessionRecords.themes.map((t) => ({ id: `live:${t.name}`, name: t.name, label: t.name, css: t.css, essentials: null, overrides: null, rampStrategy: null })), [sessionRecords]);
	const renderThemes = React.useMemo(() => (sessionThemes.length ? [...sessionThemes, ...savedThemes.filter((t) => !sessionThemes.some((x) => x.name === t.name))] : savedThemes), [sessionThemes, savedThemes]);
	const renderFinishes = React.useMemo(() => {
		if (!sessionRecords.finishes.length) return savedFinishes;
		const shared = sessionRecords.finishes.map((f): StudioFinish => {
			const recipe = coerceRecipe(f.recipe);
			return { id: `live:${f.name}`, name: f.name, label: f.label, css: generateFinishCss(f.name, recipe), recipe };
		});
		return [...shared, ...savedFinishes.filter((f) => !shared.some((x) => x.name === f.name))];
	}, [sessionRecords, savedFinishes]);
	const refreshFinishes = React.useCallback(() => {
		listStudioFinishes().then(setSavedFinishes).catch(() => setSavedFinishes([]));
	}, []);
	React.useEffect(() => { refreshFinishes(); }, [refreshFinishes]);
	// Saved motion assets. Read for the Motion faculty's name-clash guard — the same rule the three
	// siblings use, so re-saving your own record stays legal while taking someone else's name does not.
	const [savedScenes, setSavedScenes] = React.useState<StudioScene[]>([]);
	const refreshScenes = React.useCallback(() => {
		listStudioScenes().then(setSavedScenes).catch(() => setSavedScenes([]));
	}, []);
	React.useEffect(() => { refreshScenes(); }, [refreshScenes]);
	// Every target in the deck the engine can animate, derived from the live source. The deck
	// Motion tab shows it under Play/Style/Speed: those three state the intent, this states what
	// the intent actually produces.
	const motionTargets = React.useMemo(() => readTargets(source), [source]);
	// The layout catalog is still on its way: no rows yet, a URL to fetch, and retries left (the effect above stops after
	// four). The editor says "Loading suggestions…" for an empty Ctrl-Space meanwhile, never "No suggestions here".
	const catalogLoading = !components.length && !!catalogUrl && catalogAttempt <= 3;
	// The add-slide gallery = your saved local layouts (first) + the built-in catalog.
	// Locals carry their own `css` so the gallery previews them STYLED (per-tile extraCss —
	// the engine theme doesn't know a local `.name` rule).
	const insertLayouts = React.useMemo<LayoutEntry[]>(
		() => [
			...localLayouts.map((c) => ({ name: c.name, bucket: 'local', description: 'Your saved layout', skeleton: c.skeleton, css: c.css })),
			// Catalog items carry their DECLARED variants (`variants`) — the component's own
			// alternate forms (kpi › ops/lead, list › numbered/roman) — NOT `effectiveVariants`,
			// which also folds in universal config (dark, no-header, insight-*, tone-*) that belongs
			// in slide settings, not "variants of the component".
			...components,
		],
		[localLayouts, components],
	);
	// CSS of the local layouts the deck actually USES, injected so an inserted
	// local layout renders STYLED (the engine theme doesn't know it). The engine
	// applies its `.<name>` class; this supplies the matching rules.
	// The same list also rides into the Markdown and Marp exports (ShareSheet), so a
	// deck that renders a saved layout here keeps its styling on the recipient's
	// machine. One derivation feeds both, so preview and export can't disagree about
	// which components the deck uses.
	// PANES support (pane-pages.ts) loads only for a deck that carries a pane marker: the Studio's
	// eager bundle is budgeted (docs/route-budget.json), and every other deck needs none of it.
	// Until it lands, a panes deck previews as it did before the map existed (the slide alone,
	// fail-closed) — one render at most.
	const hasPaneMarker = mayHavePaneSlides(source);
	const [paneMod, setPaneMod] = React.useState<typeof import('./pane-pages') | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `deck.id` is a retry trigger, not a value the body reads.
	React.useEffect(() => {
		if (!hasPaneMarker || paneMod) return;
		let live = true;
		// A failed load (a network blip, a chunk a deploy rotated away) is retried on the next deck,
		// not left null for the rest of the session: `deck.id` is a dependency for that reason.
		// Never the lint core: pane-pages.ts reads the split rule from its own small module (lib/authoring/pane-split.mjs).
		// Loading the core here put its 256 KB on the main thread at every panes deck's boot, the welcome deck's included
		// (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
		import('./pane-pages').then((m) => { if (live) setPaneMod(m); }).catch(() => {});
		return () => { live = false; };
	}, [hasPaneMarker, paneMod, deck.id]);
	const usedLocalLayouts = React.useMemo(() => {
		if (!localLayouts.length) return [];
		// A component used only in a pane counts: its CSS must reach the pane (pane-pages.ts).
		const used = new Set([...usedLayouts(source), ...(paneMod ? paneMod.paneMarkerLayouts(source) : [])]);
		// A record saved under a shipped name before saves were guarded is skipped: its
		// CSS would restyle the shipped layout on every slide that uses it.
		return localLayouts.filter((c) => used.has(c.name) && c.css && !RESERVED_LAYOUT_NAMES.has(c.name)).map((c) => ({ name: c.name, css: c.css }));
	}, [localLayouts, source, paneMod]);
	const usedLocalCss = React.useMemo(() => usedLocalLayouts.map((c) => c.css).join('\n\n') || undefined, [usedLocalLayouts]);
	// `validation` is an editor preference (persisted in settings). The deck-level
	// Look controls (size / page numbers / header+footer) are NOT separate state —
	// they READ from and WRITE to the deck's front-matter, so the toggle always
	// reflects the source and every export carries the directive.
	const [validation, setValidation] = React.useState(() => loadSettings().validation);
	// Whether decks inherit the workspace default reader views (Workspace → General toggle). Held as
	// live state — not read once — so flipping it in the Workspace sheet re-projects every deck's Lenses
	// panel immediately (the sheet writes via saveSettings, which fires SETTINGS_EVENT; we re-read here).
	const [lensDefaults, setLensDefaults] = React.useState(() => loadSettings().lensDefaults);
	React.useEffect(() => {
		// The callout grid (Workspace → General) reaches every live preview frame through the renderer's one switch.
		setCalloutGrid(loadSettings().calloutGrid);
		const sync = () => {
			setLensDefaults(loadSettings().lensDefaults);
			setCalloutGrid(loadSettings().calloutGrid);
		};
		window.addEventListener(SETTINGS_EVENT, sync);
		return () => window.removeEventListener(SETTINGS_EVENT, sync);
	}, []);
	const editorRef = React.useRef<EditorHandle>(null);
	const slideShown = useFirstSlideShown();
	// Hold the editor's build until the first slide only while nothing needs it. Once it has been wanted (the pane
	// opened, the slide shown, a wide window) it stays built: a window dragged across the 700 px breakpoint before the
	// first slide would otherwise unmount a live editor and rebuild it later.
	const [editorWanted, setEditorWanted] = React.useState(false);
	const composeRef = React.useRef<ComposeHandle>(null);
	/** The start grid's fallback for a touch tap whose click never comes (the grid's `onPointerUp`). */
	const startGridTapTimer = React.useRef(0);
	const cancelStartGridFallback = React.useRef<() => void>(() => {});
	/** Arm it: put the caret after START_GRID_CLICK_WAIT_MS unless the click comes first, or the person presses anywhere
	 *  else first (a menu, the top bar, another deck), which must not have its focus taken by a timer (the checker on
	 *  #3436). Once per tap; a new arm replaces the old. */
	const armStartGridFallback = React.useCallback(() => {
		cancelStartGridFallback.current();
		const cancel = () => {
			window.clearTimeout(startGridTapTimer.current);
			document.removeEventListener('pointerdown', cancel, true);
			cancelStartGridFallback.current = () => {};
		};
		startGridTapTimer.current = window.setTimeout(() => {
			cancel();
			composeRef.current?.focusEmptyLine();
		}, START_GRID_CLICK_WAIT_MS);
		// Added after this tap's own pointerdown has passed, so only the NEXT press cancels it.
		document.addEventListener('pointerdown', cancel, true);
		cancelStartGridFallback.current = cancel;
	}, []);
	React.useEffect(() => () => cancelStartGridFallback.current(), []);
	// Warm the lazy Editor chunk once the first slide is on screen (or the backstop passes). On a phone the
	// editor mounts then too (`slideShown`, at the Editor's JSX): CodeMirror's evaluation and view are the largest
	// piece of startup the first slide does not need there, worth 0.18 s on its own and 0.43 s with studio-boot.ts
	// (engineering/decisions/2026-10-23-studio-boot-order.md). Elsewhere the lazy import starts at render.
	// The chunk is still cached before any realistic first interaction, so `editorRef.current` is ready
	// within a frame of the pane showing; `editorReady` (the demo's probe) reports the gap honestly.
	// Fire-and-forget: a warm failure is harmless, since React.lazy re-imports on real render.
	React.useEffect(() => {
		// The stored mode's chunk first, since it is about to mount. The Editor's chunk always follows (it has only this
		// warm, and every visitor fetched it at startup before Compose became the default). Compose's, when Source is the
		// stored mode, is left to the idle warm-up in `studio-warm.ts`, which skips it under Save-Data: warming it here too
		// fetched new bytes a Save-Data visitor never downloaded before (studio-warm-offline.spec.ts caught it).
		// Two statements, never one conditional expression: Vite wrapped `cond ? import(a) : import(b)` in ONE dependency
		// preload holding both branches' chunks, so warming the Editor fetched Compose's chunk too (measured on the build).
		const source = loadSettings().editMode === 'source';
		const warmEditors = async () => {
			if (source) {
				await import('./Editor');
				return;
			}
			await import('./ComposeView');
			await import('./Editor');
		};
		void firstSlideShown.then(warmEditors).catch(() => {});
	}, []);
	// The Studio panels, once the first slide is on screen and the user has paused (`first-slide.ts`), then
	// `lazy-panel.tsx` › warmPanels' idle scheduling. Scheduled from here, as #2402 shipped it, so their
	// offline guarantee depends on no extra download. It used to start at mount, which put the warm-up in
	// the seconds around the first slide (Studio performance audit, PR #2868).
	React.useEffect(() => {
		let cancelWarm: (() => void) | undefined;
		const cancelWait = afterFirstSlideAndPause(() => {
			cancelWarm = warmPanels(STUDIO_PANELS);
		});
		return () => {
			cancelWait();
			cancelWarm?.();
		};
	}, []);
	// Then Compose, Present, the reading view and (if used before) Foundry. That queue lives in
	// its own chunk (`studio-warm.ts`) so none of it rides the startup bundle. If that chunk fails
	// to load, those surfaces are not warmed this session; the panel queue above still is.
	React.useEffect(() => {
		let cancel: (() => void) | undefined;
		let dead = false;
		// Same gate as the panels: nothing in this queue helps the first slide.
		const cancelWait = afterFirstSlideAndPause(() =>
			import('./studio-warm')
			.then((m) => {
				if (dead) return;
				let foundryUsed = false;
				let diagramsUsed = false;
				try {
					foundryUsed = m.readFoundryUsed(localStorage, FOUNDRY_USED_KEY);
					diagramsUsed = localStorage.getItem(DIAGRAMS_USED_KEY) === '1';
				} catch {}
				// Foundry's gallery carries a Diagram specimen, so opening Foundry counts too.
				const diagramRuntimeUrl = (diagramsUsed || foundryUsed) && options?.runtimeUrl ? options.runtimeUrl : null;
				cancel = m.startStudioWarmUp({ warmPanels, source: sourceRef.current, diagramRuntimeUrl, foundryUsed, themeBase: options?.themeBase ?? null, firstSlide: firstSlideShown, quiet: whenQuiet });
			})
			.catch(() => {}),
		);
		return () => {
			dead = true;
			cancelWait();
			cancel?.();
		};
		// `options` comes from the page and never changes, so this runs once; the warmables are
		// memoized, so a re-run would fetch nothing twice.
	}, [options?.runtimeUrl, options?.themeBase]);
	// Every source change is activity for the quiet gate (`first-slide.ts` › whenQuiet), so the font warm-up never
	// downloads while someone, or a tour, is typing.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `source` is the trigger, not a value the body reads.
	React.useEffect(() => {
		noteActivity();
	}, [source]);
	// The Studio root — the demo stage mounts over it and scopes its selectors here.
	const rootRef = React.useRef<HTMLDivElement>(null);

	// ── Settings-write funnel with one-click Undo ────────────────────────────
	// Every panel settings write routes through this: it snapshots the pre-change
	// source, applies the (pure) update to the FRESHEST source, and raises a brief
	// Undo toast. Palette / light-dark are runtime toggles that reverse instantly on
	// their own, so they don't route here. `undoTimer` auto-dismisses the toast.
	const showUndo = React.useCallback((label: string) => {
		const next = sourceRef.current;
		// The ACTION kind (`lib/notify.ts`): its own slot, so unrelated status text can
		// never replace this button mid-reach, and one at a time — raising this retires
		// the previous Undo, which was already a DEAD button (its click is guarded on
		// `sourceRef.current === next`, which this write has just falsified). The kernel
		// owns the dwell and the slot; what stays here is the only part that is the
		// Studio's own: reverting only if nothing has changed since, and tracking
		// {next,id} for the reactive withdrawal below.
		const id = notifyAction(label, {
			label: 'Undo',
			// Undo is Filo's: when nothing has changed since this write, its step is the newest one.
			onClick: () => {
				if (sourceRef.current === next) runHistoryRef.current('undo');
			},
		});
		undoRaiseRef.current = actionRaise();
		setUndo({ next, id });
	}, []);
	const changedCountRef = React.useRef(0);
	// Deck settings' reset records which front-matter keys THIS pane's writes changed (deck-reset.ts), so
	// it can put back exactly those and leave the editor's, a collaborator's and other panes' edits alone.
	// The visit lives in state below; the write path reads it through these refs (it is memoized).
	const deckVisitRef = React.useRef<{ key: string; base: string; touched: Set<string> } | null>(null);
	const deckPaneLiveRef = React.useRef(false);
	// `outside`: a write from somewhere OTHER than the Deck settings pane (the Share sheet's export options,
	// the plugin notice, a rename, Reader views), so the pane's reset never counts it as its own.
	// `loose`: see `click`.
	const settingsWrite = React.useCallback((label: string, updater: Click, opts?: { outside?: boolean; toast?: string; loose?: boolean; on?: string }) => {
		if (stillOpening()) return false;
		const prev = sourceRef.current;
		const next = click(updater, opts?.loose, opts?.on); // updaters are pure string→string
		if (next === null || next === prev) return next !== null; // refused, or a no-op (e.g. re-picking the current value) → no toast
		if (!opts?.outside && deckPaneLiveRef.current && deckVisitRef.current) for (const k of touchedKeys(prev, next)) deckVisitRef.current.touched.add(k);
		// Live: say which row changed (its name only, never the value) so people following us can see it.
		// A Slide-panel edit is labelled "This slide", not by row: the row in focus is the one being edited.
		const changedRow = rowIdOf(label.split(' → ')[0]) ?? (label === 'This slide' ? followBus.getLocal('focus') : null);
		if (changedRow) followBus.setLocal('changed', { what: changedRow, n: ++changedCountRef.current });
		const now = setSource(next, { label, origin: 'settings', on: prev });
		if (now !== prev) showUndo(opts?.toast ?? label);
		return now !== prev; // false: the write was refused
	}, [showUndo, setSource, click, stillOpening]);
	const outsideWrite = React.useCallback((label: string, updater: (s: string) => string) => settingsWrite(label, updater, { outside: true }), [settingsWrite]);
	// Auto-dismiss the Undo toast the instant the source moves on its own — the user
	// typed, switched decks, restored a checkpoint — so Undo only ever reverts the
	// single last settings change, never edits made after it.
	React.useEffect(() => {
		if (undo && source !== undo.next) { dismissNotice(undo.id); setUndo(null); }
	}, [source, undo]);

	const bp = useBreakpoint();
	// A phone in landscape is wide enough to fall into the two-pane 'tablet' layout but
	// far too SHORT to edit in (the keyboard buries the caret). Fold it into the mobile
	// single-pane shell, then lock that pane to PREVIEW below — a full-bleed, read-only
	// deck with no editor and therefore no keyboard (2026-07-20 landscape-phone salvage).
	const landscapePhone = useLandscapePhone();
	// The overflow fix is the forced fit-by-height on the previewBox (see its className) — a
	// landscape phone is always wider than a 16:9 slide, so height binds; the container was
	// never the problem (`100dvh` already equals the visible height). The on-device geometry
	// probe that diagnosed it is now the standalone Viewport-debug overlay (ViewportDebugOverlay
	// + Workspace → Diagnostics + `?vvdebug`); it reads the `data-cinema-stage` element below.
	// See 2026-07-20-landscape-phone-preview-lock.md §Real-device fix.
	renderedLayoutRef.current = { bp, landscapePhone };
	const compact = bp !== 'desktop'; // tablet + mobile: panels become sheets
	const mobile = bp === 'mobile' || landscapePhone; // single swappable pane
	// The tablet and desktop ☰ does not exist on the phone layout: crossing into it closes the menu, so coming
	// back does not reopen it (H4). The menu was uncontrolled, and unmounting closed it, until it had to wait
	// for its lazy body.
	React.useEffect(() => {
		if (mobile) setMenuOpen(false);
	}, [mobile]);
	// …and reset it whenever we stop being MOBILE. It is a phone-only state: only
	// `ComposeView`'s `onTypingCollapse` sets it, and that prop is `undefined` off mobile, so
	// nothing on the other side of the breakpoint could ever clear it. That was survivable
	// while a collapsed header meant "the phone's header"; it is not now that the desktop
	// Read/Write stops render this same `<header>` (they used to have their own, which
	// carried no collapse class at all). Without this, collapse on a phone, then widen past
	// 1100 without the keyboard closing, and the desktop header is `max-h-0` with no control
	// that can bring it back. Narrow, but the failure is a Studio with no top bar.
	React.useEffect(() => {
		if (!mobile) setChromeCollapsed(false);
	}, [mobile]);
	// The mobile pane the shell actually shows. Normally the user's Edit/Preview choice;
	// on a landscape phone it is FORCED to preview (no editing surface → no keyboard).
	const effPane: 'edit' | 'preview' = landscapePhone ? 'preview' : mobilePane;
	const editPaneRef = React.useRef<HTMLElement>(null);
	/** Turned sideways while someone types: the editor keeps the focus behind the slide (use-turn-hold.ts). */
	const editorHeld = useTurnHold(landscapePhone, editPaneRef);
	const holdEditor = wait.waiting || (!editorWanted && !slideShown && mobile && effPane !== 'edit');
	// New deck is offered while a deck waits, or cannot be read, and on a phone its tap raises the keyboard only if Compose is
	// ready. The usual warm-up waits for a first slide, which such a deck does not have.
	React.useEffect(() => {
		if (wait.waiting && editMode === 'compose') void loadCompose().catch(() => {});
	}, [wait.waiting, editMode]);
	React.useEffect(() => {
		if (!holdEditor) setEditorWanted(true);
	}, [holdEditor]);
	// At the narrow end of desktop the rail can't share the row with BOTH open panels
	// without breaking the split's zero-void invariant (#721: pair-space ≥ 560). There
	// it collapses to 48px icons (when shown), and — when both panels are open — folds
	// away entirely, the scope switch falling back to the panel-top segment (the tablet
	// pattern). A display adaptation, not a preference change.
	// ── Left-docked panel widths (activity-bar model) ────────────────────────
	// On desktop the Settings panel docks next to the bar and Mastro next to
	// the editor; both resize by a drag handle and persist. The MINs double as the
	// narrow-fold floor: below the both-open threshold the panels auto-narrow to
	// these so the editor+preview pair never clips below its zero-void minimum
	// (#721: pair-space ≥ 2×minB = 560). Widths only apply on desktop — tablet/mobile
	// panels are sheets. (`compact` gates the in-panel scope segment; there is no
	// desktop scope rail any more — the bar's Slide/Deck icons are the switch.)
	const desktop = bp === 'desktop';
	// The desktop layout itself: its panels dock, and its tours run.
	const desktopDocks = desktop && !mobile;
	// Docked panel sizes for the resizable workspace (react-resizable-panels).
	// Settings + Assistant are Panels with px min/max/default — the library enforces
	// the min constraints itself, so the old narrow-fold budget math (#721: the
	// panelBudget / archEff / setEff clamps) is retired. The Assistant slot holds ONE
	// of Mastro / Lenses / Library (mutually exclusive); every dock shares DOCK.
	const assistantOpen = mastroOpen || liveOpen || lensesOpen || libraryOpen;
	
	// Deck-level front-matter (size / pagination / header / footer) is split off the
	// body so it never reads as a phantom slide, but is prepended back to whatever
	// single slide the preview renders so its directives (e.g. `size`) take effect.
	const fm = React.useMemo(() => frontMatterBlock(source), [source]);
	// THE DECK'S PLUGIN ADMISSION, decided on the WHOLE source — every reader below parses the body
	// alone, which has lost the front matter's `plugins:` list — and before any of them parses. A
	// no-op on the shipped default set; under a host that narrowed it, every source-side reader
	// splits slides where the engine does (docs/src/lib/plugin-admission.ts).
	// The host may narrow its defaults after the deck loaded (the playground bundle loads late), so
	// the split re-reads when it says so, not only on an edit (checker).
	const [pluginDefaultsTick, setPluginDefaultsTick] = React.useState(0);
	React.useEffect(() => {
		const bump = () => setPluginDefaultsTick((n) => n + 1);
		window.addEventListener(PLUGIN_DEFAULTS_EVENT, bump);
		return () => window.removeEventListener(PLUGIN_DEFAULTS_EVENT, bump);
	}, []);
	// THE SLIDE INDEX, fed to the focus hub here, during render, so everything this render reads
	// (the rail, the counter, the preview's slide) is the index of THIS text. Idempotent: the
	// markdown editor usually fed the same text a moment earlier, with its own account of the
	// edit, and then this is a no-op that returns the same snapshot. Incremental otherwise: a
	// keystroke re-parses the slide it touched, not the deck.
	// biome-ignore lint/correctness/useExhaustiveDependencies: pluginDefaultsTick is the re-read signal, not an input.
	const deckIndex = React.useMemo(() => {
		followDeckAdmission(source);
		// A render of text the editor has already typed past (a transition trailing the keyboard) must not move
		// the hub BACK: the editor fed it the newer text with its own account of the edit. That render reads the
		// newer index; the transition carrying the newest text follows.
		// In a session, co-editors' changes go in one by one (`catchUp`), so a slide is followed through each.
		if (!isStaleEditorEcho(source)) {
			shared()?.catchUp(hub, source);
			hub.update(source, { by: 'shell', duringRender: true });
		}
		return hub.outline() as DeckIndex;
	}, [hub, source, pluginDefaultsTick, isStaleEditorEcho, shared]);
	// The authored slides — exactly `splitSlides(body)`, read off the index rather than parsed again.
	const slides = React.useMemo(() => deckIndex.units.map((_, i) => unitText(deckIndex, i)), [deckIndex]);
	// The deck's reader-lens registry (front-matter `lenses:` block). Empty (just the implicit
	// `full`) for a deck with no block → the picker shows just "Full deck" (a static label + an
	// "＋ Reader view" entry to the Lenses panel).
	// The workspace lens config in force (the curated defaults, or undefined when the setting is off).
	// Threaded into EVERY parse + upsert below so read and write agree on what's inherited vs materialized.
	const wsLenses = React.useMemo(() => workspaceLensConfig({ lensDefaults }), [lensDefaults]);
	const lensReg = React.useMemo(() => parseLensRegistry(fm, wsLenses), [fm, wsLenses]);
	// The picker's catalog. A deck with ANY reader views — authored in its `lenses:` block OR inherited
	// from the workspace default (wsLenses) — is in registry mode: show ITS lenses (the reader's real
	// menu). Author-side, so it lists lenses regardless of APPROVAL (the author previews an unapproved
	// lens to decide whether to approve) — but NOT regardless of EMPTINESS: a lens that currently projects
	// to zero slides (an inherited `Bottom line` starter before any slide is tagged into it) is left OUT,
	// because selecting it would preview a blank rail — a dead end, and the exact astonishment inheritance
	// is meant to avoid. It still appears in the Lenses panel (where it's built up); it rejoins this picker
	// the moment it has a slide. `full` is always kept; a base:all view (e.g. `The evidence`) is non-empty
	// until every slide is excluded from it, in which case it drops out here too (and the reconcile snaps back).
	const composeLensEntries = React.useMemo(() => {
		const visible = lensReg.lenses.filter((l) => l.id === 'full' || (!l.hidden && lensIndices(slides, lensReg, l.id).length > 0));
		return visible.length > 1 ? lensEntriesFrom(visible) : LENSES;
	}, [lensReg, slides]);
	// Reconcile the selected compose lens when the registry changes underneath it: if the author renames,
	// removes, or hides the lens being previewed, the selection would dangle — projecting to an empty or
	// full-deck fallback while the picker still shows the stale label. Snap back to `full` so the preview
	// never lies about which lens it's showing.
	React.useEffect(() => {
		if (composeLens !== 'full' && !composeLensEntries.some((e) => e.key === composeLens)) setComposeLens('full');
	}, [composeLens, composeLensEntries]);
	// The component classification catalog the deterministic (no-AI) lens suggester reads — built once
	// from the real manifest passed to the shell. `function`/`form` ride on each entry (M2 prep).
	const lensCatalog = React.useMemo(() => catalogFromLayouts(components.map((c) => ({ name: c.name, bucket: c.bucket, purpose: c.purpose ?? '', frame: c.frame ?? '' }))), [components]);
	// Re-serialize `reg` into `src`'s front matter — Lente is the SOLE registry serializer (HARD RULE #1).
	// With inheritance on, force-materialize any inherited view the deck has TAGGED (taggedLensIds): tagging
	// counts as "touching," so that in-progress membership is written to the deck and survives the workspace
	// default-views setting being turned off (#993). Shared by every registry write below.
	const rewrapRegistry = React.useCallback((src: string, reg: LensRegistry) => {
		const materialize = wsLenses ? taggedLensIds(splitSlides(stripFrontMatter(src))) : undefined;
		const nextInner = upsertLensRegistry(innerFrontMatter(src), reg, wsLenses, materialize);
		const rest = stripFrontMatter(src).replace(/^(?:[ \t]*\r?\n)+/, '');
		return nextInner.trim() ? `---\n${nextInner}\n---\n\n${rest}` : rest;
	}, [wsLenses]);
	const writeRegistry = React.useCallback((label: string, next: LensRegistry) => {
		settingsWrite(label, (s) => rewrapRegistry(s, next), { outside: true });
	}, [settingsWrite, rewrapRegistry]);
	// Tag writes — put slides in/out of a lens by rewriting each affected slide with the library's
	// applyTag (the only per-slide membership carrier). Applied sequentially so several accepts land as
	// ONE undo step; applyTag never changes slide COUNT, so author indices stay stable across the batch.
	// After tagging, re-emit the registry so a freshly-tagged inherited view materializes in the SAME
	// undo step (only when inheritance is on — off, the panel only exposes already-materialized views).
	const writeTags = React.useCallback((label: string, changes: TagChange[]) => {
		if (!changes.length) return;
		settingsWrite(label, (s, now) => {
			let src = s;
			for (const c of changes) {
				const at = now(c.index);
				const chunk = splitSlides(stripFrontMatter(src))[at];
				if (chunk == null) continue;
				src = replaceSlide(src, at, applyTag(chunk, c.lensId, c.member, c.base)).source;
			}
			return wsLenses ? rewrapRegistry(src, parseLensRegistry(innerFrontMatter(src), wsLenses)) : src;
		}, { outside: true, loose: true });
	}, [settingsWrite, wsLenses, rewrapRegistry]);
	// Remove a reader view CLEANLY, in ONE undo step: strip the lens's `_lens` tag from every slide
	// (so a later same-id re-add can't silently resurrect the old membership), then drop it from the
	// registry. Reparses the registry from the live source so the write is never stale. `member = base
	// === 'all'` clears the tag either way (delete the `-id` exclude, or the `+id` include).
	const removeLensWrite = React.useCallback((lens: LensDef) => {
		settingsWrite(`Remove reader view → ${lens.label}`, (s) => {
			let src = s;
			const count = splitSlides(stripFrontMatter(src)).length;
			for (let i = 0; i < count; i++) {
				const chunk = splitSlides(stripFrontMatter(src))[i];
				if (chunk == null) continue;
				src = replaceSlide(src, i, applyTag(chunk, lens.id, lens.base === 'all', lens.base)).source;
			}
			const cur = parseLensRegistry(frontMatterBlock(src), wsLenses);
			const next: LensRegistry = { lenses: cur.lenses.filter((l) => l.id !== lens.id), default: cur.default === lens.id ? 'full' : cur.default };
			return rewrapRegistry(src, next);
		}, { outside: true, loose: true });
	}, [settingsWrite, wsLenses, rewrapRegistry]);
	// The canonical deck is `slides`; the preview/rail render the VIEWED set — the
	// full deck, or a reader-lens reshape of it (the editor always holds the source).
	// `viewChunks` is the same set as FULL-deck chunk indices, which is how the hub and the rail
	// address slides. Paired by position, never looked up by text: `slides.indexOf(text)` sent
	// every duplicate of a slide to the first copy.
	const viewChunks = React.useMemo(() => lensViewChunks(slides, composeLens, lensReg, deckIndex.doc), [slides, composeLens, lensReg, deckIndex]);
	const viewSlides = React.useMemo(() => (composeLens === 'full' ? slides : viewChunks.map((i) => slides[i])), [slides, composeLens, viewChunks]);
	const viewChunksRef = React.useRef(viewChunks);
	viewChunksRef.current = viewChunks;
	// The outline `viewChunks` was computed from: its positions are positions in THIS snapshot, so they turn into ids here.
	const lensOutlineRef = React.useRef(deckIndex);
	lensOutlineRef.current = deckIndex;
	// THE FOCUSED SLIDE, as the hub has it. Selected narrowly: this shell re-renders when the
	// focused chunk, heading section or page run changes, and never for the caret alone.
	const liveChunk = useFocus(hub, (f) => f.unitIndex);
	const liveSection = useFocus(hub, (f) => f.part);
	// PAIRED WITH THE TEXT THIS RENDER SHOWS. The editor feeds the hub its newest text and caret at once, while
	// `source` (and so `deckIndex`, the slides and the preview's sample) follows in a transition. A render in between
	// would pair the new focus with the old slides: on a phone, an edit in Source then a tap on Preview drew the OLD deck
	// at the NEW slide number first (the Welcome deck's slide 3 under a three-slide deck's title), a whole wasted render,
	// seconds on a slow device or a slide with a chart. While `source` trails the editor (its newest emission is still
	// in a transition, `editorEchoesRef`), the focus last shown stands. Not an outline comparison: the hub can hold text
	// the shell never renders as is, and a focus held on that would never move again (collage-lightbox.spec.ts:753).
	const shownFocusRef = React.useRef({ chunk: liveChunk, section: liveSection });
	const echoes = editorEchoesRef.current;
	const paired = !echoes.length || echoes[echoes.length - 1] === source;
	const focusChunk = paired ? liveChunk : shownFocusRef.current.chunk;
	const focusSection = paired ? liveSection : shownFocusRef.current.section;
	React.useLayoutEffect(() => {
		shownFocusRef.current = { chunk: focusChunk, section: focusSection };
	});
	// The page run the preview reported for the focused slide: whether ‹ and › stay on it.
	const focusRun = useFocus(hub, (f) => (f.pages > 1 ? `${f.shown}/${f.pages}` : ''));
	const [runShown, runCount] = focusRun ? focusRun.split('/').map(Number) : [0, 1];
	// The viewed slide's index in `viewSlides` — the position the preview reports to the engine as
	// deck context (below). A focus outside the view (a reader lens hides its slide) shows the
	// nearest viewed slide before it, so the preview always names a slide the lens has.
	const viewIndex = React.useMemo(() => {
		if (!viewChunks.length) return 0;
		let at = 0;
		for (let i = 0; i < viewChunks.length; i++) if (viewChunks[i] <= focusChunk) at = i;
		return at;
	}, [viewChunks, focusChunk]);
	const activeSlide = viewIndex;
	// The section shown, when the focused chunk is the shown one (else its first).
	const viewSection = viewChunks[viewIndex] === focusChunk ? focusSection : 0;
	// Rendered-slide numbering within the view: what the counter and the rail print.
	const viewFlat = React.useMemo(() => {
		let n = 0;
		for (let i = 0; i < viewIndex; i++) n += deckIndex.units[viewChunks[i]]?.parts.length ?? 1;
		return n + viewSection;
	}, [deckIndex, viewChunks, viewIndex, viewSection]);
	const viewFlatTotal = React.useMemo(() => viewChunks.reduce((n, c) => n + (deckIndex.units[c]?.parts.length ?? 1), 0), [deckIndex, viewChunks]);
	// The deck's pages as last known, in one unit for the chip, the switcher's open row and the status strip's caption
	// (page-runs `useDeckPages`); the navigator above the strip counts every slide the editor can step to.
	const pages = useDeckPages(deckIndex, paneMod, hasPaneMarker, source, deck.id, viewChunks);
	/** Move the focus to FULL-deck chunk `chunkIndex` — once the hub holds `after`, when given: the
	 *  text a deck switch or a slide operation is about to put in place. No frame to wait for. */
	const goToChunk = React.useCallback(
		(chunkIndex: number, o: { after?: string; section?: number; grab?: boolean; origin?: string; line?: string } = {}) => {
			hub.go(o.origin ?? 'shell', { unitIndex: chunkIndex, part: o.section, grab: o.grab, line: o.line }, o.after !== undefined ? { after: o.after } : undefined);
		},
		[hub],
	);
	/** Move the focus to VIEWED slide `i`. */
	const setActiveSlide = React.useCallback(
		(i: number) => {
			const view = viewChunksRef.current;
			if (view.length) goToChunk(view[Math.max(0, Math.min(i, view.length - 1))]);
		},
		[goToChunk],
	);
	// Sparks the preview measured too big for their space (docs/src/lib/spark-fit.ts). The preview
	// shows `viewIndex`, which is a SOURCE slide index only in the full view; under a reader lens it
	// indexes the reshaped set, so the measurement is not mapped back to the editor there.
	const [sparkFit, setSparkFit] = React.useState<SparkFitReport[]>([]);
	const measuredSparks = React.useMemo(
		() => (composeLens === 'full' && sparkFit.length ? { slideIndex: viewIndex, reports: sparkFit } : null),
		[composeLens, sparkFit, viewIndex],
	);
	const slide = viewSlides[viewIndex] ?? '';
	// When inline validation is off, nothing is "unknown" — the editor, the issue
	// count, and Mastro's component check all stand down together.
	// Your saved local layouts are first-class names too — fold them into the
	// known set so validation never flags a `.<name>` you authored in Component Studio.
	// One memo, used both for deck scoring and the editor's inline lint (its stable
	// identity also gates the CodeMirror re-init — it only changes when KNOWN or your
	// saved layouts do).
	const localNames = React.useMemo(() => localLayouts.map((c) => c.name), [localLayouts]);
	// The live known-component set is the REAL catalog (all 53 built-ins, via the
	// `components` prop) plus your saved local layouts — never the stale hardcoded
	// subset, which would false-flag valid components on the welcome deck and beyond.
	// Falls back to KNOWN only if the catalog failed to load.
	// Name list first, catalog second: `layoutNames` is inlined by studio.astro (~1KB)
	// precisely so the editor's lint never falls back to the stale hardcoded KNOWN subset
	// during the window before the fetched catalog arrives — that subset false-flags valid
	// components on the welcome deck.
	const catalogNames = React.useMemo(
		() => (components.length ? components.map((c) => c.name) : layoutNames?.length ? layoutNames : KNOWN),
		[components, layoutNames],
	);
	// A live session's custom layout names count as known, so a member's lint and Coach do not offer
	// to "fix" the host's class in the shared deck (2026-10-20-live-uniform-experience.md §5.2).
	const lintLocalNames = React.useMemo(() => (sessionRecords.components.length ? [...localNames, ...sessionRecords.components.filter((c) => !localNames.includes(c))] : localNames), [localNames, sessionRecords]);
	const knownWithLocal = React.useMemo(() => [...catalogNames, ...lintLocalNames], [catalogNames, lintLocalNames]);
	const lintKnown = React.useMemo(() => (validation ? knownWithLocal : usedLayouts(source)), [validation, source, knownWithLocal]);
	// The unknown layout names, not just their count: "1 issue" tells an author nothing, and
	// Compose shows no underline to look for. The chip and the Coach card both name them.
	// Read once: the chip's count and its names are the same list.
	const unknownAll = React.useMemo(() => unknownLayouts(source, lintKnown), [source, lintKnown]);
	const unknownNames = React.useMemo(() => [...new Set(unknownAll)], [unknownAll]);
	const issues = unknownAll.length;
	const issueHint = `${unknownNames.slice(0, 3).join(', ')}${unknownNames.length > 3 ? '…' : ''} ${unknownNames.length > 1 ? "aren't layouts" : "isn't a layout"} Feybon knows. Fix all swaps ${unknownNames.length > 1 ? 'them' : 'it'} for the closest match.`;
	// WHAT "FIX ALL" CAN ACTUALLY FIX — reported by the editor's own lint pass, because the
	// count above is not it. `issues` counts UNKNOWN COMPONENTS; the button runs lint-core's
	// `applyAllFixes`, which repairs a DIFFERENT set. Gating one on the other was wrong in
	// both directions, and both were reproduced on the built Studio (2026-09-05):
	//
	//   `<!-- _class: zzznotacomponent -->`  1 unknown, 0 fixable (no near candidate)
	//                                        -> the button was ENABLED and did nothing, silently
	//   a card-style `- **Title.** body`      0 unknown, 1 fixable
	//                                        -> the button was DISABLED while the underline
	//                                           beside it offered that very Quick fix
	//
	// `null` means the editor has not answered — it is unmounted (Compose), the lint kernel
	// never loaded, or the pass threw — and the old estimate stands rather than a made-up zero.
	const [lintCounts, setLintCounts] = React.useState<{ total: number; fixable: number } | null>(null);
	const fixableIssues = lintCounts ? lintCounts.fixable : issues;

	// Panels are persistent columns on desktop, on-demand sheets below it. Reset
	// their open state to the right default whenever the breakpoint flips so a
	// compact load never auto-pops a sheet and a return to desktop re-docks them.
	// Panels close on a breakpoint flip and open on demand — posture never
	// force-opens the coach (T2 §4.5 orthogonality); Craft's signal is the visible
	// activity-bar launcher, not an auto-docked panel.
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the breakpoint flip itself — the body reads no reactive value, but the RESET must fire whenever `compact` changes (a stranded sheet on resize is the bug this closes).
	React.useEffect(() => {
		setActiveAssistant(null); setActiveSettings(null);
		// The "⋯ More" overflow only exists on compact; close it across any tier flip
		// so a menu opened on a phone doesn't strand open after a resize to desktop
		// (where its trigger unmounts) — red-team H4.
		setMoreOpen(false);
	}, [compact]);
	// `compact` is true on BOTH tablet and mobile, so the effect above never fires on
	// a tablet↔mobile flip — and the ⋯/hamburger Menu switches from the tablet DropdownMenu
	// to the mobile StudioDrawer (different component, different trigger identity) at
	// exactly that transition. A menu left open on one side would otherwise reopen as
	// the WRONG surface on the other. Kept as its OWN effect, deliberately separate from
	// the one above, so that effect's dependency array (and its H4 test) stay untouched
	// (round-2 mobile-toolbar competition, graft from "The Verb Row & the View Row").
	// biome-ignore lint/correctness/useExhaustiveDependencies: same shape as the effect above — the reset must fire on the bp/landscape flip itself, not on a reactive value the body reads.
	React.useEffect(() => {
		setMoreOpen(false);
		// Disarm too: a flag armed on a phone must not survive a flip to a tier where the
		// drawer doesn't exist, or the next sheet closed on THAT tier would try to reopen it.
		setDrawerPendingReturn(false);
	}, [bp, landscapePhone]);

	// Privacy & Data's "Decks" / "Delete everything" clear reloads the Studio
	// shortly after — but the editor stays visible and interactive right up
	// until that reload actually fires. Without this guard, so much as one more
	// keystroke (or switching/creating/importing a deck) in that window would
	// re-trigger a saveSource for the deck id that was JUST cleared, silently
	// orphaning fresh content the reload can't undo. clearAllDecks dispatches
	// this the instant it finishes; every saveSource call below checks it first.
	// A workspace restore that skipped something stashes what, reloads, and the list is shown
	// here once, on the restored data, until the user dismisses it (workspace-backup-meta.ts).
	React.useEffect(() => {
		const report = takeRestoreReport();
		if (report) notifySticky(`${report.done} Some items were not restored.`, { tone: 'error', description: report.notRestored });
	}, []);

	/** Whether the open deck may change under a live session (set beside `useLiveSession`, below). */
	const liveLeaveRef = React.useRef<() => boolean>(() => true);
	// SYNC, NO REFRESH (S6c): sync brought a deck from another device, or another device deleted one. The list shows it
	// now; a deck deleted while open here gives way to the first one left, and says why (deck-shelf-io.ts).
	React.useEffect(() => {
		const onList = (e: Event) => {
			const { removed, away } = (e as CustomEvent<{ removed?: string; away?: boolean }>).detail ?? {};
			if (!removed) return setDecks(loadDeckList());
			e.preventDefault(); // this Studio takes the removal on itself
			const open = removed === deckIdRef.current && sourceOwnerRef.current === removed;
			// Typed here and not saved yet: the edits keep the deck. Saving them writes the whole text (a deck with no files
			// saves as a new base, deck-vault.ts), and sync brings the deck back on every device (lib/drive-sync/README.md,
			// Deletes). Nothing typed here is lost to a delete made elsewhere.
			// A live session shows this deck to others: it stays, the same as typing keeps it.
			if (open && !textAwaited(removed) && (sourceRef.current !== loadSource(removed) || !liveLeaveRef.current())) {
				flushNowRef.current();
				if (away) notify('Your edits kept a deck whose file left the folder.', { description: 'Its file is back in your Feybon folder.' });
				else notify('Your edits kept a deck another device deleted.', { description: 'It comes back on your other devices too.' });
				return;
			}
			// Its file left the desktop Feybon folder: off the list, but its checkpoints, chat and comments stay for a week,
			// and come back with the file (studio-store `awayDeck`).
			if (away) {
				awayDeckStore(removed);
				afterDeckGoneRef.current(removed);
				if (open) notify('This deck\'s file left your Feybon folder.', { description: 'Put it back within 7 days to keep its history.' });
				return;
			}
			// Sync already removed its files from the vault: only this browser's record of it goes. Removing files here
			// could take a base another tab just wrote to keep the deck (S6c's review).
			deleteDeckStore(removed, { files: false });
			filoDropRef.current(removed);
			afterDeckGoneRef.current(removed);
			if (open) notify('Another device deleted this deck.', { description: 'Google Drive keeps it in its trash for 30 days.' });
		};
		window.addEventListener(DECK_LIST_EVENT, onList);
		return () => window.removeEventListener(DECK_LIST_EVENT, onList);
	}, []);
	// A deck added, renamed or deleted in ANOTHER tab rewrites the shared deck index or the list's title mirror; this
	// tab's list is state, re-read only after its own actions, so without this the switcher missed the other tab's new
	// deck until a reload.
	React.useEffect(() => {
		const heard = (e: StorageEvent) => {
			if (isDeckListKey(e.key)) setDecks(loadDeckList());
		};
		window.addEventListener('storage', heard);
		return () => window.removeEventListener('storage', heard);
	}, []);
	const decksClearedRef = React.useRef(false);
	React.useEffect(() => {
		const onCleared = () => { decksClearedRef.current = true; };
		window.addEventListener(DECKS_CLEARED_EVENT, onCleared);
		return () => window.removeEventListener(DECKS_CLEARED_EVENT, onCleared);
	}, []);
	// The stores were cleared (Delete everything) or are being replaced (a Workspace restore, `holdShellWrites`) under
	// this tab: its in-memory deck is stale until the reload, so nothing the shell holds is written back.
	const writesStopped = React.useCallback(() => decksClearedRef.current || shellWritesHeld(), []);

	// The active deck's TITLE, derived live from what's in the editor: a deck is named by
	// its `title:` override when it sets one, else by its first heading — so typing either
	// renames the deck in the switcher, the header, ⌘K, Share and the export filename with
	// no separate rename step. `deck.title` is only the fallback for a deck carrying
	// neither (it holds the last name the deck was loaded/created under).
	// A tour's practice deck (live note §7.5) is named as one, so nobody reads its title as the shared deck renamed.
	const deckTitle = React.useMemo(() => (practice ? 'Practice deck' : titleFromSource(source, deck.title)), [practice, source, deck.title]);

	// Keep the crash record's header current: what was open when it died. LABELS and
	// SIZES only — a deck's title and its slide count, never a line of its content —
	// because this text is what a user is invited to paste into a public issue.
	// Deck SIZE earns its place: a heavy deck is the leading suspect in an
	// out-of-memory report, and it is invisible from any other field.
	// Which copy died: the next start may already be a newer one.
	React.useEffect(() => {
		setCrashContext({
			Deck: deckTitle,
			Slides: viewSlides.length,
			'Deck size': `${Math.round(source.length / 1024)} KB`,
			Stop: effectiveStop,
			Palette: palette,
			Version: BUILD_TAG,
		});
	}, [deckTitle, viewSlides.length, source.length, effectiveStop, palette]);
	// A deck SWITCH is a breadcrumb; typing inside one is not (it would flood the ring
	// sixty entries deep in a minute and push out everything that mattered). Through a
	// ref so the crumb carries the title at SWITCH time without making every keystroke
	// that renames the deck re-fire the effect.
	const deckTitleRef = React.useRef(deckTitle);
	deckTitleRef.current = deckTitle;
	// The id rides along with the title because the title is EDITABLE — two crumbs
	// reading "deck: Untitled" are indistinguishable, and a report is read long after
	// the deck has been renamed.
	React.useEffect(() => { crashCrumb('nav', `deck: ${deckTitleRef.current} (${deck.id})`); }, [deck.id]);

	// The deck list as the switcher + ⌘K should SEE it: `decks` holds each deck's
	// stored title, which for the ACTIVE deck goes stale the moment you type —
	// so the active row is projected from the live editor instead. The switcher's
	// `N slides` label is not here: it is counted when the switcher opens (`deckMetaFor`).
	// The active row forwards `slides` rather than spreading `d`: a spread reads the lazy getter
	// (`loadDeckList`) and split the open deck on every title change.
	const deckList = React.useMemo(() => decks.map((d) => (d.id === deck.id ? { id: d.id, title: deckTitle, get slides() { return d.slides; } } : d)), [decks, deck.id, deckTitle]);

	// WEB IMAGES (trio follow-up 11). A deck's images from the web stay blocked until the reader
	// chooses to load them, per deck and per site. `webAllowed` is that choice (stored on the
	// deck's index entry); `webSummary` counts what the whole deck references, debounced off the
	// source and skipped outright when the source names no web address. The preview, the Present
	// overlay and the exports all read `webAllowed`, so what the reader sees is what they export.
	// Both pieces of state carry the deck they belong to. `deck` and `source` change in one batch,
	// but an effect keyed on `deck.id` runs a render late (and after a child's effects), so an
	// untagged list would, for that render, allow deck A's sites in deck B's frame, and a "Load
	// them" clicked in the gap would grant A's sites to B. A mismatch reads the store directly
	// (the allow-list) or counts nothing (the scan) until the tagged value catches up.
	const [webAllowedFor, setWebAllowedFor] = React.useState(() => ({ id: deck.id, origins: deckWebOrigins(deck.id) }));
	const webAllowed = webAllowedFor.id === deck.id ? webAllowedFor.origins : deckWebOrigins(deck.id);
	React.useEffect(() => setWebAllowedFor({ id: deck.id, origins: deckWebOrigins(deck.id) }), [deck.id]);
	const [webScan, setWebScan] = React.useState<{ id: string; summary: WebImageSummary }>(() => ({ id: deck.id, summary: NO_WEB_IMAGES_EAGER }));
	const webSummary = webScan.id === deck.id ? webScan.summary : NO_WEB_IMAGES_EAGER;
	React.useEffect(() => {
		const id = deck.id;
		// A deck with no image-shaped web reference never loads the scanner (or the kernel).
		if (!mayReferenceWebImage(analysisText(source))) {
			setWebScan({ id, summary: NO_WEB_IMAGES_EAGER });
			return;
		}
		let live = true;
		const t = window.setTimeout(() => void import('./web-images').then(({ deckWebImages }) => deckWebImages(source)).then((summary) => live && setWebScan({ id, summary })), 600);
		return () => {
			live = false;
			window.clearTimeout(t);
		};
	}, [source, deck.id]);
	// "Import them" (the owner's ruling on #3581, 2026-12-11): the Studio's policy admits no other site's picture, so
	// each one is fetched once through the sealed picture frame, kept in the Library, and the deck points at the copy
	// (web-image-import.ts). The rewrite lands only in the deck it was asked for, as one undoable step.
	const [webImporting, setWebImporting] = React.useState(false);
	const importWebPictures = React.useCallback((origins: string[]) => {
		const refs = webSummary.urls ?? [];
		if (!refs.length) return;
		const forDeck = deck.id;
		// Remembered for this deck and these sites, as "Load them" was: a diagram's link draws once its site is allowed.
		setDeckWebOrigins(forDeck, [...new Set([...deckWebOrigins(forDeck), ...origins])]);
		setWebAllowedFor({ id: forDeck, origins: deckWebOrigins(forDeck) });
		setWebImporting(true);
		void import('./web-image-import')
			.then(async (m) => {
				const result = await m.importWebPictures(refs, origins);
				if (result.imported.length && deckIdRef.current === forDeck) setSource((s) => m.withImportedPictures(s, result.imported), { label: 'Import web pictures', origin: 'studio' });
				const { title, detail } = m.describeImport(result);
				if (title) notify(title, { description: detail || undefined, duration: result.failed.length ? 12_000 : 6_000 });
			})
			.catch(() => notify('Pictures could not be imported.', { description: 'Try again, or download them and drop them into the Library.', duration: 8_000 }))
			.finally(() => setWebImporting(false));
	}, [webSummary, deck.id, setSource]);
	const blockWebOrigins = React.useCallback(() => {
		setDeckWebOrigins(deck.id, []);
		setWebAllowedFor({ id: deck.id, origins: [] });
	}, [deck.id]);
	// Every surface that shows or exports THIS deck takes its options from here, so the reader's
	// choice reaches the exports, Read · Article and the pickers exactly as it reaches the preview.
	const webAllowedKey = webAllowed.join(' ');
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the list's value, not its identity.
	const deckOptions = React.useMemo(() => ({ ...options, webOrigins: webAllowed }), [options, webAllowedKey]);

	// The open deck's local save: guarded write, 400 ms autosave, flush, page exit, reload (use-local-save.ts, #4278).
	// Which deck `sourceRef` holds the text of: set with every `setDeck` that switches decks, in the same statement
	// that moves `sourceRef`, so it never trails it (use-local-save.ts `flushActiveDeck`).
	const sourceOwnerRef = React.useRef(deck.id);
	const { saveSourceGuarded, flushActiveDeck, flushForReload, cancelAutosave } = useLocalSave(deck.id, source, { sourceRef, deckIdRef, practiceRef, liveShared: shared, caretColumnNowRef, hub, writesStopped, sourceOwnerRef, awaitingText: wait.waiting });
	const flushNowRef = React.useRef(flushActiveDeck);
	flushNowRef.current = flushActiveDeck;

	// Record the deck + slide currently in view, so a reload (or an iOS memory-reclaim
	// tab discard) boots back here instead of on deck #1 — and so studio.astro's pre-paint
	// replay, which reads the SAME key for its bootId, matches the leave-snapshot's deckId
	// and paints your real slide instead of a blank cold boot. Guarded by decksClearedRef
	// for the same reason saveSource is: a keystroke in the still-live editor during the
	// Privacy&Data clear→reload window must not re-persist a just-cleared pointer.
	// Not before the focus exists: the boot navigation below has not run yet on the first commit,
	// and saving then would overwrite the slide it is about to restore with 0 (the checker's catch).
	// AN EMPTY DECK NEVER HAS A FOCUS (no slide to stand on), so it is saved when its text has loaded and
	// holds no slide: slide 0 is then the truth, with nothing for a boot restore to lose. Without it, New
	// deck (which opens empty since #3833) left the pointer on the deck you came from, and a reload took
	// the person back there (#3782 follow-up, followups 3853-p2).
	// Empty by the STORE's text, not only by `slides`: a vault deck's text can reach the store (`deckLoaded`) a render
	// before it reaches `source`, and in that render `slides` is still empty (the checker on #3865). Saving slide 0 then
	// would overwrite the slide a reload must restore.
	const deckEmpty = slides.length === 0 && deckLoaded(deck.id) && !loadSource(deck.id)?.trim();
	React.useEffect(() => {
		if (writesStopped()) return;
		if (focusChunk >= 0) saveActiveDeck(deck.id, activeSlide, hub.get().line);
		else if (deckEmpty) saveActiveDeck(deck.id, 0);
	}, [deck.id, activeSlide, focusChunk, deckEmpty, hub, writesStopped]);
	// BOOT AT THE SLIDE YOU LEFT ON — a navigation like any other, so the editor reveals it too.
	// Read on the FIRST render, before any effect could write the key; applied once at mount,
	// when the index exists (the render above fed the hub).
	const bootSlideRef = React.useRef<number | null>(null);
	bootSlideRef.current ??= loadBootSlide();
	useBootText(deck.id, wait, () => {
		// The caret's line comes back with the slide (saved on leaving, `flushActiveDeck`); with a real keyboard the editor takes
		// focus on it, as it had before the reload. A phone cannot raise the keyboard without a tap: it shows the drawn caret.
		const { line, col } = loadBootCaret();
		carriedColRef.current = col;
		const view = viewChunksRef.current;
		if (view.length) goToChunk(view[Math.max(0, Math.min(bootSlideRef.current ?? 0, view.length - 1))], { line, grab: !!line && hasRealKeyboard() && !inLiveSession(!!liveCollabRef.current), origin: RESTORE_ORIGIN });
	});

	// THE EARLY PRESS (early-press.ts) — a button pressed on the loading screen is pressed now, and Present opens. After the
	// effects that close panels on the first render, or they would close what it opened, and after the effect above, so it
	// opens on the slide you left on. Not before the text shown is the deck's own, or it would show the placeholder. The text
	// can be in before the vault is read, and then nothing here changes when it is: so a waiting press asks for that read. The
	// loading screen's cover stays up until this one has replaced it, so nothing shows in between.
	const [vaultRead, setVaultRead] = React.useState(false);
	React.useEffect(() => {
		const early = window.__studioEarly;
		if (early?.name) {
			lightEarly(early.name);
			const kept = loadSource(deck.id);
			if (!vaultRead && !deckLoaded(deck.id)) {
				let gone = false;
				const read = () => { if (!gone) setVaultRead(true); };
				decksReady().then(read, read);
				return () => { gone = true; };
			}
			if (kept != null && kept !== source) return;
		}
		if (early?.name === 'Present') {
			early.name = '';
			openPresent();
			if (!isBlankDeck(source)) return;
		}
		if (!early?.name) return early?.end();
		// The frame after: the edit bar has then measured which of its buttons it has room for. Until then it can still be forgotten.
		requestAnimationFrame(() => {
			const { name } = early;
			early.end();
			if (name) pressEarly(name);
		});
	}, [deck.id, source, openPresent, vaultRead]);
	// The page's own limit on the cover went when the app took over. Storage that never answers must not leave it up.
	React.useEffect(() => {
		const t = window.setTimeout(() => window.__studioEarly?.drop(), 20000);
		return () => window.clearTimeout(t);
	}, []);
	React.useLayoutEffect(() => {
		if (!presentOpen) return;
		const cancel = 'button[aria-label="Cancel opening Present"]';
		const focused = document.activeElement?.matches(`#studio-early ${cancel}`);
		window.__studioEarly?.end();
		if (focused) document.querySelector<HTMLButtonElement>(cancel)?.focus();
	}, [presentOpen]);

	// Persist the editor preference as it changes.
	React.useEffect(() => {
		saveSettings({ validation });
	}, [validation]);

	// The deck's language — its own `lang:` front matter OVERRIDES the workspace
	// default (General tab). Empty here = no override → the deck inherits. Drives the
	// document `<html lang>` in every export + read-aloud, and the language the AI
	// writes this deck's content in. `LANG_AUTO` is the picker's "inherit" sentinel.
	const deckLang = getFrontMatter(source, 'lang') || '';
	const workspaceLang = loadSettings().language;
	// Honest display name — the catalog label for a supported code, else the raw code
	// (never `languageLabel`'s silent fall-through to the default's label, which would
	// mislabel a legacy `fr-FR` as "English (United States)" in the toast + auto row).
	const langDisplay = (code: string) => (resolveSupported(code) ? languageLabel(code) : code);

	// Deck-level Look directives, READ from the deck's front-matter.
	const deckSize = getFrontMatter(source, 'size') || DEFAULT_SIZE;
	// Page numbers are on unless the front matter says `pagination: false` (the owner's ruling, 2026-10-20).
	const pageNumbers = paginateOn(getFrontMatter(source, 'pagination'));
	// Card lift — the opt-in "Struck" elevation (`card-lift: on`). Off is the default;
	// the toggle writes / clears the canonical `on`. Per-slide `_class: card-lift-on`/`card-lift-off`
	// override it in the source. (resolve-card-lift.js.)
	const lift = registerValue(source, 'card-lift') === 'on';
	// Header & footer are DECLARATIONS, not toggles: the author types the running
	// text that rides along the top / bottom of every slide. The band is on exactly
	// when it carries text — an empty field clears the directive (the band is off).
	const headerText = getFrontMatter(source, 'header') ?? '';
	const footerText = getFrontMatter(source, 'footer') ?? '';
	// The deck's shelf name, RAW from `title:` — empty when the deck has no override, which
	// is the common case: the field then shows its placeholder (the heading-derived name) so
	// the control reads as "this is what the deck is called, blank follows the cover".
	const deckNameOverride = (getFrontMatter(source, 'title') ?? '').trim() ? (getFrontMatter(source, 'title') ?? '') : '';
	// The section rail is ONE front-matter line, `progress-track:` (lib/core/resolve-progress-track.js):
	// placement, style and show. `off` stamps the register's own `progress-track-off`; a deck that still
	// says `class: no-progress` (how this toggle used to write it) reads as OFF too, and
	// the toggle clears that old spelling whichever way it is flipped.
	const railWords = parseProgressTrack(getFrontMatter(source, 'progress-track') || '');
	const deckRail = railWords.show !== 'off' && !(getFrontMatter(source, 'class') || '').split(/\s+/).includes('no-progress');
	// Read the CURRENT source inside the write, not the render's copy: two quick picks must both land.
	const writeRail = (s: string, patch: Partial<Record<ProgressTrackAxis, string | undefined>>) => {
		const next = { ...parseProgressTrack(getFrontMatter(s, 'progress-track') || ''), ...patch };
		return writeFrontMatterLine(s, 'progress-track', progressTrackValue(next) || null);
	};
	const setRailWord = (axis: ProgressTrackAxis, v: string) =>
		settingsWrite('Progress Track', (s) => writeRail(s, { [axis]: v === AUTO_VALUE ? undefined : v }));
	// The DECK's own color mode (`color-mode:`). 'auto' = no pin, so the deck follows the
	// website light/dark (the topbar Sun/Moon). Light/Dark are authoritative: the deck stays
	// that way regardless of the site mode. This is the deck-scoped sibling of the website mode
	// toggle — it writes front matter, saved with the deck. Resolution precedence lives in
	// @/lib/deck-theme.
	// The deck's raw `palette:` (may be a `-dark` variant on an imported deck) and its
	// base palette (darkness lives on the `class:` axis, not the theme name, in the UI).
	const deckThemeRaw = deckScalar(source, 'palette');
	// What Auto renders when the deck's theme recommends a palette or a mode (D1,
	// engineering/decisions/2026-11-20-deck-preset-study.md): Auto FOLLOWS the theme, and its label says so.
	const themePalette = themeRecommendation(source, 'palette');
	const themeColorMode = themeRecommendation(source, 'color-mode');
	const deckThemeBase = deckThemeRaw.replace(/-dark$/, '');
	// The deck's first-class `color-mode:` value — light/dark PIN a side, `system` follows
	// the viewer's OS, `inherited` adopts the host (site/player) mode. It is the authored
	// default the whole engine + every surface honors (2026-07-11-color-mode-frontmatter.md).
	// A `-dark` theme name reads as dark; a deck with neither reads 'default' (the theme's own mode).
	const rawColorMode = deckScalar(source, 'color-mode').toLowerCase();
	const deckColorMode: 'default' | 'light' | 'dark' | 'system' | 'inherited' | 'print' =
		rawColorMode === 'light' || rawColorMode === 'dark' || rawColorMode === 'system' || rawColorMode === 'inherited' || rawColorMode === 'print'
			? rawColorMode
			: /-dark$/.test(deckThemeRaw)
				? 'dark'
				: 'default';
	const setDeckColorMode = (value: 'default' | 'light' | 'dark' | 'system' | 'inherited' | 'print') =>
		settingsWrite(`Color mode → ${value === 'default' ? 'Theme default' : value}`, (s) => {
			// `color-mode:` is the single home for deck color mode. Normalize a `-dark` theme name
			// to its base, so the theme name can never disagree with the key.
			const t = (getFrontMatter(s, 'palette') || '').trim();
			const normalized = /-dark$/.test(t) ? writeFrontMatterLine(s, 'palette', t.replace(/-dark$/, '')) : s;
			return writeFrontMatterLine(normalized, 'color-mode', value === 'default' ? null : value);
		});
	// Icon + label for the current color-mode value (shared by the trigger + the menu).
	const COLOR_MODE_META: Record<'default' | 'light' | 'dark' | 'system' | 'inherited' | 'print', { label: string; icon: React.ReactNode }> = {
		default: { label: 'Theme default', icon: <SunMoon className="size-3.5" /> },
		light: { label: 'Light', icon: <Sun className="size-3.5" /> },
		dark: { label: 'Dark', icon: <Moon className="size-3.5" /> },
		system: { label: 'System', icon: <Monitor className="size-3.5" /> },
		inherited: { label: 'Match site', icon: <Layers className="size-3.5" /> },
		print: { label: 'Print (B&W)', icon: <Printer className="size-3.5" /> },
	};
	// The DECK's own THEME (front matter), independent of the website palette. The
	// prominent/topbar picker is the WEBSITE theme; this Inspector control is the
	// deck's — 'automatic' (no `palette:`) means the deck adopts the website theme.
	const setDeckTheme = (name: string | null) =>
		settingsWrite(name ? `Palette → ${name}` : 'Palette → Automatic', (s) => {
			let out = s;
			// Preserve dark encoded in an OUTGOING `-dark` theme name (import edge) as a
			// `color-mode: dark` pin before we replace the theme, unless the deck already pins
			// a canvas — so swapping the palette never silently drops the deck's darkness.
			// The menu only offers base names, so `name` itself is never `-dark`.
			//
			// It writes the KEY, `color-mode:`, the single home for deck color mode.
			const cur = (getFrontMatter(s, 'palette') || '').trim();
			const hasCanvasPin = !!(getFrontMatter(s, 'color-mode') || '').trim();
			if (/-dark$/.test(cur) && !hasCanvasPin) out = writeFrontMatterLine(out, 'color-mode', 'dark');
			return writeFrontMatterLine(out, 'palette', name);
		});
	// …and WRITE to it (the editor + every export update in lock-step).
	// The finish NAME the deck renders (`finish: atrium 40 clear` → `atrium`); its strength and mask are rows of their own.
	const finish = deckFinishName(source);
	// A finish's strength and mask are BAKED into its CSS (a 5th finish layer, generateFinishCss →
	// `--fin-*`), so applying a finish just sets the name on the `finish:` line — nothing is stamped.
	// The deck author OVERRIDES any baked layer — strength and clearance included —
	// through the single `finish-override:` front-matter map, which deep-merges into the
	// finish's recipe and regenerates its CSS (see `finishExtraCss`).
	const setFinish = (value: string) => settingsWrite(`Finish → ${value}`, (s) => writeFinishWord(s, 'name', value));
	// The Library's Apply: the same write, its toast named for the finish, with Undo (settingsWrite's shared Undo slot).
	const applyLibraryFinish = (name: string, label = `finish-${name}`) => {
		const value = `finish-${name}`;
		settingsWrite(`Finish → ${value}`, (s) => writeFinishWord(s, 'name', value), { toast: `Applied ${label}.` });
	};
	// The `drawing:` axis (how the slides are drawn — clean / sketch / sketch-headings), a sibling of finish.
	const drawing = getFrontMatter(source, 'drawing') || 'clean';
	const setDrawing = (value: string) => settingsWrite(`Drawing → ${value}`, (s) => writeFrontMatterLine(s, 'drawing', value === 'clean' ? null : value));
	// Chart motion — the deck-wide `motion:` default (off is the baseline; clears the key). A slide
	// overrides it with a `motion-*` class in the slide drawer. Preview-only; export is untouched.
	// Chart motion — three deck-wide axes (Play / Style / Speed), full parity with the front matter.
	// Play off is the baseline (clears the key); Style default build + Speed default auto are omitted.
	const motionPlay = (getFrontMatter(source, 'motion') || '').trim().toLowerCase() === 'on';
	const motionOff = (label: string, on: readonly { chunk: number }[]) => settingsWrite(label, (s, now) => on.reduce((acc, t) => setSlideMotionOff(acc, now(t.chunk)), s), { loose: true });
	const toggleMotionPlay = () => settingsWrite(motionPlay ? 'Motion off' : 'Motion on', (s) => writeFrontMatterLine(s, 'motion', motionPlay ? null : 'on'));
	// `player-motion: off` — the exported offline player ships still charts while the deck
	// keeps motion for presenting. lib/core/resolve-motion.mjs reads only `off`; any other
	// value inherits `motion:`, so ON removes the key rather than writing `on`. Read the way
	// the engine reads it: comment stripped, and CASE-SENSITIVE (`OFF` ships motion there).
	const playerMotion = getFrontMatterName(source, 'player-motion') !== 'off';
	const togglePlayerMotion = () => settingsWrite(playerMotion ? 'Player Motion → still charts' : 'Player Motion → motion', (s) => writeFrontMatterLine(s, 'player-motion', playerMotion ? 'off' : null));
	const motionStyle = getFrontMatter(source, 'motion-style') || 'build';
	const setMotionStyleFM = (value: string) => settingsWrite(`Motion style → ${value}`, (s) => writeFrontMatterLine(s, 'motion-style', value === 'build' ? null : value));
	const motionSpeed = getFrontMatter(source, 'motion-speed') || 'auto';
	const setMotionSpeedFM = (value: string) => settingsWrite(`Motion speed → ${value}`, (s) => writeFrontMatterLine(s, 'motion-speed', value === 'auto' ? null : value));
	// The three spectrum keys (lib/core/resolve-spectrum.js): `spectrum:` (the stripe on the slide edge),
	// `card-spectrum:` (the stripe on each card) and `trim-spectrum:` (the accent on tables, timelines and
	// rules). Each takes one word per axis, and a row writes only its own axis, leaving out a word the theme
	// or the default already gives (theme-register.ts `writeSpectrumAxis`). `spectrumWord` reads what renders
	// (the deck's own word, else the theme's, else the default); `spectrumAuto` what Auto means (the
	// theme's word, else the default).
	const spectrumWord = (key: SpectrumKey, axis: SpectrumAxis) => renderedSpectrum(key, registerValue(source, key))[axis] ?? spectrumDefault(key, axis);
	const spectrumAuto = (key: SpectrumKey, axis: SpectrumAxis) => parseSpectrum(key, themeBaseline(source, key))[axis] ?? spectrumDefault(key, axis);
	const setSpectrumWord = (key: SpectrumKey, axis: SpectrumAxis, label: string) => (value: string) =>
		settingsWrite(`${label} → ${value}`, (s) => writeSpectrumAxis(s, key, axis, value));
	const spectrumStyle = spectrumWord('spectrum', 'style');
	const cardSpectrumStyle = spectrumWord('card-spectrum', 'style');
	const headingRule = registerValue(source, 'heading-rule');
	const setHeadingRule = (value: string) => settingsWrite(`Heading rule → ${value}`, (s) => writeRegister(s, 'heading-rule', value));
	const eyebrow = registerValue(source, 'eyebrow');
	const setEyebrow = (value: string) => settingsWrite(`Eyebrow → ${value}`, (s) => writeRegister(s, 'eyebrow', value));
	const headline = registerValue(source, 'headline-align');
	const setHeadline = (value: string) => settingsWrite(`Headline → ${value}`, (s) => writeRegister(s, 'headline-align', value));
	// ── The registers the Inspector gained in the coverage audit ────────────────────
	// Each one the engine already reads and no panel offered (see
	// engineering/decisions/2026-08-18-settings-panel-coverage-and-ux.md §2.2). Same
	// shape as every register above: read with a named baseline, and write `null` at
	// that baseline so a default deck carries no key.

	// Corners (`slide-corners:`) — whether the slide surface itself is rounded. lib/core/resolve-slide-corners.js.
	const corners = registerValue(source, 'slide-corners');
	const setCorners = (value: string) => settingsWrite(`Corners → ${value}`, (s) => writeRegister(s, 'slide-corners', value));
	// The default finish REMOVES the line rather than writing `chart-finish: pigment`: a deck that says
	// nothing wears it, and writeRegister drops a line only at the baseline ''.
	// The value carries one word per axis (`tone ink`), so it is read by axis, and choosing a finish keeps tone's
	// source while the finish stays tone. The intensity is its own key, `color-intensity:`, which this picker leaves alone.
	const marks = deckChartFinish((k) => getFrontMatter(source, k)).finish || DEFAULT_CHART_FINISH;
	const setMarks = (value: string) =>
		settingsWrite(`Marks → ${activeChartFinish(value).label}`, (s) =>
			writeFrontMatterLine(s, 'chart-finish', chartFinishValue(value, deckChartFinish((k) => getFrontMatter(s, k)).source) || null),
		);
	// Agenda (`agenda:`) — the deck's agenda style, and whether a FILLED agenda shows page numbers
	// (lib/core/resolve-agenda.js). One line, two axes; auto on both removes the key.
	const agendaWordsNow = parseAgenda(getFrontMatter(source, 'agenda') || '');
	const setAgendaWord = (axis: AgendaAxis, v: string) =>
		settingsWrite('Agenda', (s) => {
			const next = { ...parseAgenda(getFrontMatter(s, 'agenda') || ''), [axis]: v === AUTO_VALUE ? undefined : v };
			return writeFrontMatterLine(s, 'agenda', agendaValue(next) || null);
		});
	// Claim (`claim:`) — how much frame the content sits inside. lib/core/resolve-claim.js.
	const claim = getFrontMatter(source, 'claim') || 'framed';
	const setClaim = (value: string) => settingsWrite(`Claim → ${value}`, (s) => writeFrontMatterLine(s, 'claim', value === 'framed' ? null : value));
	// Align (`align:`) — where content sits, up and down and side to side. lib/core/resolve-align.js.
	// Each axis's Auto is NOT any one word (each layout decides), so Auto drops that word, and
	// both Autos remove the key.
	const deckAlign = readAlign(getFrontMatter(source, 'align'));
	const setAlignAxis = (axis: 'v' | 'h') => (value: string) => {
		const pick = value === AUTO_VALUE ? null : value;
		const v = axis === 'v' ? pick : (deckAlign.v?.name ?? null);
		const h = axis === 'h' ? pick : (deckAlign.h?.name ?? null);
		const next = writeAlign(v, h);
		settingsWrite(next ? `Align → ${next}` : 'Align → auto', (s) => writeFrontMatterLine(s, 'align', next));
	};
	// Fit (`fit:`) — what the engine may do to make a slide fit: pack / heal / trim / report.
	// lib/core/resolve-fit.js `fitPacks`; `pack` (measure and split) is the DEFAULT and writes no
	// key, and every other level, `heal` included, is written by name (an absent key measures, so
	// heal must be explicit).
	const fit = activeFit(getFrontMatterName(source, 'fit')).name;
	const setFit = (value: string) => settingsWrite(`Fit → ${value}`, (s) => writeFrontMatterLine(s, 'fit', value === 'pack' ? null : value));
	// Deck-wide stamp SHAPE (`stamp-shape:`) and status SHAPE (`status-shape:`). These are the DECK
	// halves of two axes whose per-slide overrides the slide Inspector has offered all
	// along — the asymmetry the audit found. An absent key means the engine's own default
	// shape (`tab`, `rail`), which the Auto head names; choosing it removes the key.
	const stampShapeFM = getFrontMatter(source, 'stamp-shape') || '';
	const setStampShapeFM = (value: string) => settingsWrite(`Stamp shape → ${value}`, (s) => writeFrontMatterLine(s, 'stamp-shape', value === DEFAULT_STAMP_SHAPE ? null : value));
	const statusShapeFM = getFrontMatter(source, 'status-shape') || '';
	const setStatusShapeFM = (value: string) => settingsWrite(`Status shape → ${value}`, (s) => writeFrontMatterLine(s, 'status-shape', value === DEFAULT_STATUS_SHAPE ? null : value));
	// Pace (`pace:`) — how long a self-presenting deck holds on a new slide before it
	// speaks. lib/core/resolve-pace.mjs; `natural` is the default, so it clears the key.
	const pace = getFrontMatter(source, 'pace') || DEFAULT_PACE;
	const setPace = (value: string) => settingsWrite(`Pace → ${value}`, (s) => writeFrontMatterLine(s, 'pace', value === DEFAULT_PACE ? null : value));
	// Delivery (`delivery:`) — how much the narrated Guide gestures. lib/core/resolve-delivery.mjs;
	// `restrained` is the default, so it clears the key. An unknown value reads as the default,
	// the same fallback Present plays it under; lint reports the typo.
	const delivery = frontMatterDelivery(source) || DEFAULT_DELIVERY;
	const setDelivery = (value: string) => settingsWrite(`Delivery → ${value}`, (s) => writeFrontMatterLine(s, 'delivery', value === DEFAULT_DELIVERY ? null : value));
	// Slide splitting (`split:`) — headings (default) or `---` dividers. lib/core/resolve-split.js.
	// `slideSplit`, not `split` — the Studio already has a `split` in scope (the resizable
	// editor/preview divider), and shadowing it silently breaks every layout read below.
	const slideSplit = getFrontMatter(source, 'split') || 'headings';
	const setSlideSplit = (value: string) => settingsWrite(`Slide splitting → ${value}`, (s) => writeFrontMatterLine(s, 'split', value === 'headings' ? null : value));
	// Auto-glossary (`glossary:`) — an appendix slide built from the acronym registry's
	// definitions. lib/core/glossary-auto.mjs; the canonical written value is `auto`.
	// Inline pills + marks (`inline-code: literal`) — whether the inline directive grammar
	// runs at all. lib/core/resolve-inline-code.js; `rich` is the default, and the canonical
	// written value for OFF is `literal`, not `off`. Writing `off` here would be silently
	// inert (the kernel maps anything but `literal` to the running default) — which is what
	// `unknown-inline-code` warns an author about, so the Inspector must not do it either.
	//
	// KNOWN DIVERGENCE, shared with `glossaryOn` above and not introduced here:
	// `getFrontMatter` does not strip a trailing YAML comment, where the kernel's
	// `frontMatterName` does. So `inline-code: literal  # deck from Acme` reads as ON in
	// this switch while the engine renders it literal — the Inspector shows a toggle on
	// over a preview with no pills in it. Fixing it belongs in `getFrontMatter`, where it
	// fixes all three at once, rather than in one register's read. Tracked: #2087.
	const inlineCodeRich = !/^literal$/i.test((getFrontMatter(source, 'inline-code') || '').trim());
	const toggleInlineCode = () => settingsWrite(inlineCodeRich ? 'Inline Code off' : 'Inline Code on', (s) => writeFrontMatterLine(s, 'inline-code', inlineCodeRich ? 'literal' : null));
	const glossaryOn = /^(auto|on|true|yes)$/i.test((getFrontMatter(source, 'glossary') || '').trim());
	const toggleGlossary = () => settingsWrite(glossaryOn ? 'Glossary off' : 'Glossary on', (s) => writeFrontMatterLine(s, 'glossary', glossaryOn ? null : 'auto'));
	// The deck LOGO and its four placement modifiers. Read by plugins.js + lib/runtime,
	// rendered by the masthead logo tile. `logo:` is a path or URL; the modifiers only
	// mean anything once it is set, so the Inspector hides them until then.
	// ONE `logo:` line carries the file AND its words (lib/core/resolve-logo.js): placement, color, plate,
	// size, scope. The Logo row edits the file and keeps the words; a word pick keeps the file. A default
	// word is left out and the key goes once there is neither a file nor a word, like `image-card:`.
	const logoLine = splitLogoLine(getFrontMatter(source, 'logo') || '');
	const logo = logoLine.file;
	// Read the CURRENT source inside each write, not the render's copy: two quick picks must both land.
	const setLogo = (v: string) =>
		settingsWrite('Logo', (s) => writeFrontMatterLine(s, 'logo', logoLineValue(v, parseLogoWords(splitLogoLine(getFrontMatter(s, 'logo') || '').words)) || null));
	const logoWords = parseLogoWords(logoLine.words);
	const setLogoWord = (axis: LogoAxis, v: string) =>
		settingsWrite('Logo style', (s) => {
			const line = splitLogoLine(getFrontMatter(s, 'logo') || '');
			const next = { ...parseLogoWords(line.words), [axis]: v === AUTO_VALUE ? undefined : v };
			return writeFrontMatterLine(s, 'logo', logoLineValue(line.file, next) || null);
		});
	// The masthead META line (`meta:`) — the small line in the status bay.
	const metaLine = getFrontMatter(source, 'meta') || '';
	const setMetaLine = (v: string) => settingsWrite('Meta line', (s) => writeFrontMatterLine(s, 'meta', v.trim() || null));
	// The deck-wide DEFAULT SLIDE CLASS (`class:`) — a modifier stamped on every slide.
	// The Section-rail toggle owns `no-progress` inside the same key, so this field
	// deliberately shows and writes only the OTHER tokens: showing `no-progress` here
	// would let a stray edit silently flip a control two rows up (and the field would
	// re-render with a token the author never typed).
	// The stamp / tone SHAPE vocabularies come from the generated lint vocab — the same
	// source the slide Inspector's per-slide pickers read, so the deck default and the
	// per-slide override can never offer different shapes.
	const stampVocab = (lintVocab as { stampShapes?: { boardroom: string[]; range: string[] } } | null)?.stampShapes ?? { boardroom: [], range: [] };
	const statusShapeVocab = (lintVocab as { statusShapes?: string[] } | null)?.statusShapes ?? [];
	// The Content tab's switches own their tokens in the same key, for the same reason.
	const OWNED_CLASS = new Set(['no-progress', ...CONTENT_SWITCH_TOKENS]);
	const deckClass = (getFrontMatter(source, 'class') || '').split(/\s+/).filter((t) => t && !OWNED_CLASS.has(t)).join(' ');
	const setDeckClass = (v: string) => settingsWrite('Default slide class', (s) => {
		const owned = (getFrontMatter(s, 'class') || '').split(/\s+/).filter((t) => OWNED_CLASS.has(t));
		// The toggles' tokens survive the edit; one typed here joins them once.
		const kept = [...new Set([...v.trim().split(/\s+/).filter(Boolean), ...owned])];
		return writeFrontMatterLine(s, 'class', kept.length ? kept.join(' ') : null);
	});
	// The CONTENT switches (switch-controls.ts) at the deck: `class: no-X` / `with-X`, or for a
	// switch with its own front-matter key (`callout:`) that key's off / on word. A tri-state
	// switch (period, row label) is Auto / On / Off; the rest are on by default, so a toggle.
	const deckSwitchState = (sw: ContentSwitch, src: string = source): SwitchState => {
		const word = sw.register ? (getFrontMatter(src, sw.register) || '').trim() : '';
		const own = switchState(sw.name, (getFrontMatter(src, 'class') || '').split(/\s+/));
		return own ?? (word === 'off' ? 'off' : word === 'on' ? 'on' : null);
	};
	const setDeckSwitch = (sw: ContentSwitch, state: SwitchState) =>
		settingsWrite(`${sw.label} → ${state ?? 'auto'}`, (s) => {
			let out = removeClassTokens(s, `no-${sw.name} with-${sw.name}`);
			if (sw.register) out = writeFrontMatterLine(out, sw.register, state);
			else if (state) out = mergeClassTokens(out, `${state === 'on' ? 'with' : 'no'}-${sw.name}`);
			return out;
		});
	// The layout DEBUG overlay — a real deck setting (`debug:` front matter), so it
	// rides in previewFm to the render and is stripped from every export. Off is the
	// default; the reveal modes are on-hover / on-always, each with an optional
	// `verbose` (adds the class + box levers). The menu offers every value; a
	// hand-typed value we don't recognize shows verbatim. No aliases.
	const debugValue = getFrontMatter(source, 'debug');
	// Through settingsWrite like every other Deck row, so the pane's reset sees it (found by the checker).
	const setDebug = (value: string | null) => settingsWrite(value ? `Debug → ${value}` : 'Debug off', (s) => writeFrontMatterLine(s, 'debug', value));
	// Off is the absence of the key, which the picker's Auto head stands for.
	const DEBUG_OPTIONS: Array<{ value: string; label: string }> = [
		{ value: 'on-hover', label: 'On hover' },
		{ value: 'on-hover verbose', label: 'On hover · verbose' },
		{ value: 'on-always', label: 'Always on' },
		{ value: 'on-always verbose', label: 'Always on · verbose' },
	];
	const debugLabel = ((v) => {
		if (v == null || /^off$/i.test(v)) return 'Off';
		const verbose = /\bverbose\b/i.test(v);
		const mode = /^on-always\b/i.test(v) ? 'Always on' : /^on-hover\b/i.test(v) ? 'On hover' : null;
		if (!mode) return v; // an unrecognized hand-typed value shows verbatim
		return verbose ? `${mode} · verbose` : mode;
	})(debugValue);
	// The saved finishes, shaped for the picker (slug + label + a chip swatch).
	const savedFinishMenu = React.useMemo<SavedFinishMenuEntry[]>(
		() => savedFinishes.map((f) => ({ id: f.id, name: f.name, label: f.label, swatch: finishSwatch(f.recipe) })),
		[savedFinishes],
	);
	// A saved finish's canonical deck token is its PREFIXED class name `finish-<slug>`
	// (the `finish-` prefix is what isolates user finishes from the built-in register).
	// That's the form the deck carries, autocomplete offers, and Apply writes — the
	// SAME token in `finish:` front matter and per-slide `_class:` lines.
	const builtinFinishNames = React.useMemo(() => ((lintVocab as { finishNames?: string[] } | null)?.finishNames) || [], [lintVocab]);
	const savedFinishTokens = React.useMemo(() => renderFinishes.map((f) => `finish-${f.name}`), [renderFinishes]);
	// The `finish:` VALUE vocabulary the editor completes: built-in finishes bare (the
	// engine adds the prefix) + saved finishes prefixed.
	const editorFinishValues = React.useMemo(() => [...builtinFinishNames, ...savedFinishTokens], [builtinFinishNames, savedFinishTokens]);
	// The `_class:` CLASS vocabulary — every finish as its `finish-<x>` class (built-ins
	// gain the prefix here; saved finishes already carry it).
	const editorFinishClasses = React.useMemo(() => [...builtinFinishNames.map((b) => `finish-${b}`), ...savedFinishTokens], [builtinFinishNames, savedFinishTokens]);
	// The `palette:` front-matter VALUE vocabulary — the built-in palettes + the user's
	// saved (Foundry) themes, so the editor completes a deck's own theme name.
	const editorPalettes = React.useMemo(() => [...BUILTIN_PALETTES, ...renderThemes.map((t) => t.name)], [renderThemes]);
	// FIX ALL AND ITS COUNT IN COMPOSE. The Source editor lints inside CodeMirror and owns both there; Compose
	// has no such pass, so before Compose became the default the button did nothing in it and the count fell back
	// to the unknown-component estimate the note above calls a bug. Here Compose lints the deck TEXT with the same
	// kernel and vocabulary (deck-lint.ts), after a typing pause, and Fix all rewrites the text as one undo step.
	// engineering/decisions/2026-11-10-compose-first.md §1.1.
	const lintExtras = React.useMemo(() => ({ names: localNames, finishValues: editorFinishValues, palettes: editorPalettes }), [localNames, editorFinishValues, editorPalettes]);
	// The text (and vocabulary) the Compose pass last linted, so a render that changes neither does not lint again.
	const lintedRef = React.useRef<import('./deck-lint').Linted>({ text: '', vocab: null, extras: null });
	// biome-ignore lint/correctness/useExhaustiveDependencies: `source` is the trigger; the pass reads `sourceRef`, the text after the pause.
	React.useEffect(() => {
		// Whatever set the count meanwhile (the Markdown editor's pass, then its unmount's null; validation off's zeros)
		// replaced this pass's answer, so the next Compose pass lints again even on the same text (the trio's checker: a
		// round trip through Source left the count null and Fix all on its wrong fallback).
		if (editMode !== 'compose') {
			lintedRef.current = { text: '', vocab: null, extras: null };
			return;
		}
		// Validation off: the Editor is handed no known names and reports a clean deck; Compose says the same.
		if (!validation) {
			lintedRef.current = { text: '', vocab: null, extras: null };
			setLintCounts({ total: 0, fixable: 0 });
			return;
		}
		// OFF THE TYPING PATH. The pass is one long task (about 80 ms on a 123-slide deck: the lint core plus the
		// markdown parser it runs), so it waits for a real pause and then for the browser to be idle, and it runs only
		// on text it has not linted yet. Measured against main with tools/studio-sync-bench.mjs: a 400 ms debounce added
		// long tasks inside a typing burst (decision note §4, "What it costs").
		let stale = false;
		let idle = 0;
		const run = () => {
			void firstSlideShown
				.then(() => import('./deck-lint'))
				.then((m) => (stale ? undefined : m.composeLintPass(() => sourceRef.current, lintedRef.current, lintVocab, lintExtras)))
				.then((r) => {
					if (stale || !r) return;
					lintedRef.current = r.linted;
					const counts = r.counts;
					// The same counts are the same state: an unchanged answer must not re-render the Studio.
					setLintCounts((prev) => (prev && counts && prev.total === counts.total && prev.fixable === counts.fixable ? prev : counts));
				})
				.catch(() => {});
		};
		const t = window.setTimeout(() => {
			if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: 2000 });
			else run();
		}, 1000);
		return () => {
			stale = true;
			window.clearTimeout(t);
			if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
		};
	}, [editMode, source, validation, lintVocab, lintExtras]);
	// Resolves when the run has ended, so a Fix all button comes back then (ui/fire-once-button.tsx, `rearm`).
	const fixAllIssues = React.useCallback((): Promise<void> => {
		const ed = editorRef.current;
		if (ed) return ed.fixAll();
		return import('./deck-lint')
			.then((m) =>
				m.fixAllCompose(
					() => sourceRef.current,
					lintVocab,
					lintExtras,
					(text, on) => {
						closeGroupRef.current();
						setSource(text, { label: 'Fix all', origin: 'lint', on });
					},
					notify,
				),
			)
			.catch(() => notify('The checker could not load, so nothing was fixed.', { tone: 'error' }));
	}, [lintVocab, lintExtras, setSource]);
	// Lint accepts BOTH the prefixed token and the bare slug of a saved finish (a deck
	// authored before the prefix convention shouldn't false-warn).
	const savedFinishLintNames = React.useMemo(() => renderFinishes.flatMap((f) => [`finish-${f.name}`, f.name]), [renderFinishes]);
	// When the active `finish:` value names a SAVED finish (not a built-in register
	// entry), it renders via injected CSS + an applied class — the engine doesn't
	// know its name. `activeSavedFinish` is that record (or undefined).
	const activeSavedFinish = React.useMemo(() => renderFinishes.find((f) => finish === `finish-${f.name}` || finish === f.name), [renderFinishes, finish]);
	// The same from this browser's own finishes only: what an export applies.
	const ownActiveSavedFinish = React.useMemo(() => savedFinishes.find((f) => finish === `finish-${f.name}` || finish === f.name), [savedFinishes, finish]);
	function removeFinish(f: StudioFinish) {
		deleteStudioFinish(f.id).then(() => {
			refreshFinishes();
			if (finish === `finish-${f.name}` || finish === f.name) setFinish('none');
			notify(`Removed “${f.label}” from your finish library.`);
		});
	}
	// CONSUMPTION LOOP — a saved finish renders by injecting its generated CSS
	// (section.finish.finish-<slug> { … }) into the preview's extraCss. Inject the CSS
	// for EVERY saved finish the deck references — the deck-wide `finish:` value OR a
	// per-slide `_class: … finish-<slug>` — so a finish applied to a single slide
	// renders on its own (the engine now implies the `finish` compositor class from the
	// per-slide `finish-<slug>`; deck-wide still also stamps the class via previewFm).
	// Built-ins flow through the engine's `finish:` register, untouched.
	// The deck's `finish-override:` map (a partial recipe the author tunes over the applied
	// finish's baked layers — restraint strength/clearance and any other layer). Empty when
	// absent. Only the DECK-WIDE active finish honors it; per-slide finishes render baked.
	const finishOverride = React.useMemo(() => parseFinishOverride(source), [source]);
	// The saved finishes this deck uses, and their CSS, from two lists: what this browser RENDERS
	// (its own plus a live session's) and its OWN, which is all an export carries.
	const usedSavedFinishes = React.useMemo(() => finishesUsedFrom(renderFinishes, source, finish), [renderFinishes, source, finish]);
	const ownUsedSavedFinishes = React.useMemo(() => (renderFinishes === savedFinishes ? usedSavedFinishes : finishesUsedFrom(savedFinishes, source, finish)), [renderFinishes, savedFinishes, usedSavedFinishes, source, finish]);
	const finishExtraCss = React.useMemo(() => finishCssOf(usedSavedFinishes, finish, finishOverride), [usedSavedFinishes, finish, finishOverride]);
	const ownFinishExtraCss = React.useMemo(() => (ownUsedSavedFinishes === usedSavedFinishes ? finishExtraCss : finishCssOf(ownUsedSavedFinishes, finish, finishOverride)), [ownUsedSavedFinishes, usedSavedFinishes, finishExtraCss, finish, finishOverride]);
	// The preview's extraCss = local-component CSS + (when active) the saved finish's
	// rule. Combined so a deck can use both at once.
	const previewExtraCss = React.useMemo(
		() => [usedLocalCss, finishExtraCss, codeStamp, assetStampText].filter(Boolean).join('\n\n') || undefined,
		[usedLocalCss, finishExtraCss, codeStamp, assetStampText],
	);
	// The same, with only this browser's own finishes: what an export carries.
	const exportExtraCss = React.useMemo(
		() => (ownFinishExtraCss === finishExtraCss ? previewExtraCss : [usedLocalCss, ownFinishExtraCss, codeStamp, assetStampText].filter(Boolean).join('\n\n') || undefined),
		[ownFinishExtraCss, finishExtraCss, previewExtraCss, usedLocalCss, codeStamp, assetStampText],
	);
	// Point the registry at the open deck (its own photos join the shared ones) and take its stamp.
	// Skipped entirely until a deck names a photo or the Library has been used, so a deck without
	// one never reads the shelf.
	const deckUsesAssets = React.useMemo(() => /\basset:[a-z0-9]/i.test(source), [source]);
	React.useEffect(() => {
		if (!deckUsesAssets && !assetsTouched.current) return;
		assetsTouched.current = true;
		let live = true;
		import('./media-urls').then(async (m) => {
			await m.setActiveAssetDeck(deck.id);
			if (live) setAssetStampText(m.assetStamp());
		}).catch(() => {});
		return () => { live = false; };
	}, [deck.id, deckUsesAssets]);
	// The class tokens a saved finish stamps onto every section (the engine never
	// learned the custom name, so we add the class ourselves). Applied ONLY to the
	// RENDER/ARTIFACT paths (preview, Present, PDF/PPTX/Print) — never the editable
	// source or the Markdown/Marp source handoff, which stay clean.
	const finishClass = activeSavedFinish ? `finish finish-${activeSavedFinish.name}` : '';
	const ownFinishClass = ownActiveSavedFinish ? `finish finish-${ownActiveSavedFinish.name}` : '';
	// The deck front-matter the PREVIEW renders with — the editable `fm` plus, when a
	// saved finish is active, the `finish finish-<slug>` class MERGED into any existing
	// `class:` (deduped union — a deck's own `class: dark wide` is preserved). Stamped
	// onto the rendered FM only, never the editable source.
	const previewFm = React.useMemo(() => {
		if (!finishClass) return fm;
		// A saved finish renders via the stamped `finish finish-<slug>` class + injected
		// CSS — the engine's `finish:` register knows only built-ins and resolves any
		// other value (bare slug OR prefixed token) to no class, so the `finish:` line is
		// inert to the engine and we just merge the class that does the work.
		return frontMatterBlock(mergeClassTokens(source, finishClass));
	}, [fm, source, finishClass]);
	// LANG_AUTO clears the deck's `lang:` so it inherits the workspace default; any
	// concrete code writes the override. languageLabel resolves the human name for the toast.
	const setDeckLang = (value: string) => settingsWrite(value === LANG_AUTO ? 'Language → workspace default' : `Language → ${langDisplay(value)}`, (s) => writeFrontMatterLine(s, 'lang', value === LANG_AUTO ? null : value));
	// The AI-output override (`ai-lang:`) — what the AI writes in when it should differ from
	// the document language. Auto clears it, and `deckOutputLang` then falls back to `lang:`.
	const deckAiLang = getFrontMatter(source, 'ai-lang') || '';
	const setDeckAiLang = (value: string) => settingsWrite(value === LANG_AUTO ? 'AI Language → same as deck' : `AI Language → ${langDisplay(value)}`, (s) => writeFrontMatterLine(s, 'ai-lang', value === LANG_AUTO ? null : value));
	const setDeckSize = (value: string) => settingsWrite(`Size → ${value}`, (s) => writeFrontMatterLine(s, 'size', value === DEFAULT_SIZE ? null : value));
	// Venue — the room the deck is shown in (`venue:`, lib/core/resolve-venue.js). A fixed setting,
	// like desktop zoom: every slide renders at its size and none is shrunk to fit (venue.ts).
	// `null` is "Default": the line is removed, and the deck renders at the designed size.
	const deckVenue = readDeckVenue(source);
	const setDeckVenue = (value: VenueName | null) => settingsWrite(value ? `Venue → ${venueOption(value)?.label}` : 'Venue → default', (s) => withVenue(s, value));
	// Typography — the curated type set (`typography:`, lib/core/resolve-typography.js): faces,
	// eyebrow and chart text chosen together. A theme carries one, so the value and the write go
	// through the theme-aware helpers (typography.ts).
	const deckType = deckTypography(source);
	const setDeckType = (value: string) => settingsWrite(`Typography → ${TYPOGRAPHY_OPTIONS.find((o) => o.value === value)?.label ?? value}`, (s) => withTypography(s, value));
	const togglePageNumbers = () => settingsWrite(pageNumbers ? 'Pagination off' : 'Pagination on', (s) => writeFrontMatterLine(s, 'pagination', pageNumbers ? 'false' : null));
	// Finish strength and mask — the second and third words of the deck's `finish:` line (lib/core/resolve-finish.js):
	// restraint over whatever finish is applied. Each row writes its own word and keeps the line's others.
	const deckFinishAxis = deckFinishAxes(source);
	const setDeckFinishAxis = (axis: 'strength' | 'mask', v: string) =>
		settingsWrite(axis === 'strength' ? 'Finish strength' : 'Finish mask', (s) => writeFinishWord(s, axis, v === AUTO_VALUE ? null : v));
	// Card tags — the deck `card-tag:` register (lib/core/resolve-card-tag.js): ONE line holding up to
	// four words (color, size, placement, alignment). Auto on an axis leaves its word out.
	const deckTag = deckCardTag(source);
	const setDeckTag = (axis: CardTagAxis, v: string) => {
		const next = { ...deckTag, [axis]: v === AUTO_VALUE ? undefined : v };
		settingsWrite('Card tags', (s) => writeFrontMatterLine(s, 'card-tag', cardTagDeckValue(next)));
	};
	// Image card — the deck `image-card:` register (lib/core/resolve-image-card.js): ONE line
	// holding up to five words (placement, backing, ink, size, density). The default on an axis
	// leaves its word out, and the default on every axis removes the key.
	const deckImage = deckImageCard(source);
	const setDeckImage = (axis: ImageCardAxis, v: string) => {
		const next = { ...deckImage, [axis]: v === AUTO_VALUE ? undefined : v };
		settingsWrite('Image card', (s) => writeFrontMatterLine(s, 'image-card', imageCardDeckValue(next)));
	};
	const toggleLift = () => settingsWrite(lift ? 'Card Lift off' : 'Card Lift on', (s) => writeRegister(s, 'card-lift', lift ? 'off' : 'on'));
	// Write the declared text (trimmed); a blank field clears the directive so the
	// band turns off — no separate toggle, the presence of text IS the switch.
	// The deck's SHELF NAME — `title:` front matter. This is the only way to CREATE the
	// override: Rename deliberately rewrites whichever source the name already comes from
	// and never grows front matter on a deck that has none, so without this control the
	// override could only be reached by hand-writing YAML into a drawer whose whole purpose
	// is "front matter without the YAML". Blank CLEARS the key (`|| null`), which restores
	// heading derivation — the same shape as Header/Footer, so clearing is discoverable.
	// (`title:` was the FIRST key routed through the lossless `writeFrontMatterLine`, in #1254,
	// because it is the one key an author is told to hand-write — so the deck carrying it is
	// exactly the deck with comments, `_class:` and `style: |` blocks to lose. #1256 moved every
	// other deck-scope control onto that same writer and retired the whole-block one, so being
	// lossless is a property of the module now, not a choice made at this call site.)
	const setDeckName = (v: string) => settingsWrite('Deck name', (s) => writeFrontMatterLine(s, 'title', v.trim() || null));
	const setHeaderText = (v: string) => settingsWrite('Header', (s) => writeFrontMatterLine(s, 'header', v.trim() || null));
	const setFooterText = (v: string) => settingsWrite('Footer', (s) => writeFrontMatterLine(s, 'footer', v.trim() || null));
	// The deck's `author:`: export metadata only (PDF Author, the HTML author meta), never on a slide. The field
	// offers the signed-in Google name (account-store `accountName`, '' when signed out or the Drive flag is off).
	const deckAuthorText = getFrontMatter(source, 'author') ?? '';
	// Loaded after first paint, not imported: the account store would add about 1 KB to the Studio's eager JS
	// (check:route-budget). Read again when the tab regains focus, so a sign-in elsewhere shows up on return.
	const [accountNameText, setAccountNameText] = React.useState('');
	React.useEffect(() => {
		let live = true;
		const read = () => void import('../../lib/drive-auth/account-store').then((m) => { if (live) setAccountNameText(m.accountName()); }).catch(() => {});
		read();
		window.addEventListener('focus', read);
		return () => { live = false; window.removeEventListener('focus', read); };
	}, []);
	const setDeckAuthor = (v: string) => settingsWrite('Author', (s) => writeFrontMatterLine(s, 'author', v.replace(/\s+/g, ' ').trim() || null));
	// The deck's TERM registry, `terms:`, as one list (2026-11-16-terms-registry.md). Committing writes
	// the one `terms:` block, losslessly, through the settings funnel (Undo toast + reactivity).
	const terms = React.useMemo(() => termEntries(fm), [fm]);
	const setTerms = (entries: [string, TermEntry][], on: string) => {
		const live = shared();
		settingsWrite('Terms', live ? (s) => live.mergeTerms(s, on, entries) : (s) => setFrontMatterTerms(s, entries), { loose: true });
		return setFrontMatterTerms(on, entries);
	};
	// Rail OFF → `progress-track: … off`; ON → drop the word. Either way the legacy `class: no-progress`
	// goes, so the deck says it in one place (non-destructive to any other author classes).
	const toggleDeckRail = () => settingsWrite(deckRail ? 'Progress Track off' : 'Progress Track on', (s) => writeRail(removeClassTokens(s, 'no-progress'), { show: deckRail ? 'off' : undefined }));

	// LEAVING A LIVE SESSION ASKS IN THE STUDIO'S OWN DIALOG, with a button named for the act (design/editorial.md §Studio
	// buttons that commit): it affects other people and cannot be undone. True when the caller may go on now; false when the
	// question is up, and a yes ends or leaves the session, then runs `retry`, the same action again.
	// `cancel`: what a "no" runs, for a caller that waits on the answer (the chat's Create).
	const [leaveAsk, setLeaveAsk] = React.useState<LeaveAsk | null>(null);
	function mayLeave(retry: () => void, cancel?: () => void): boolean {
		const q = live.leaveQuestion();
		if (!q) return true;
		setLeaveAsk({ q, retry, cancel });
		return false;
	}
	// The chat's Create waits for the answer, so its card says "created" or nothing, never "could not be created" while
	// the question is still up: the id once the deck exists, null on Cancel.
	function createDeckFromChat(title: string, md: string): Promise<string | null> {
		return afterLeaveAsk(mayLeave, () => openImportedDeck(md, title, undefined, true, 'Created'));
	}
	function loadDeck(d: StudioDeck) {
		if (d.id !== deck.id && !mayLeave(() => loadDeck(d))) return;
		// A deck in the storage vault that this tab has not read yet (the first moments after boot): wait for the
		// shelf, so the switch never shows, and then saves over, a text that is not the deck's.
		if (!deckLoaded(d.id)) {
			void deckReadable(d.id).then(() => loadDeck(d)).catch(() => notify("Couldn't open that deck yet. Try again in a moment.", { tone: 'error' }));
			return;
		}
		// Flush the current deck's edits before leaving it (the debounce may not
		// have fired), then restore the target deck's saved source.
		flushActiveDeck();
		// Re-read the list AFTER that flush: the deck we're leaving may have been
		// retitled by an edit (titles derive from the heading), and the switcher shows
		// stored titles for every deck but the active one.
		setDecks(loadDeckList());
		sourceOwnerRef.current = d.id;
		setDeck(d);
		showDeckText(deckSourceFor(d));
		setView('compose');
	}
	// A pick from the deck menu closes the menu in the SAME commit as the switch. Radix runs `onSelect` inside a
	// `flushSync` and closes the menu only after it returns, so leaving the close to Radix renders the whole shell a
	// second time, with the deck already switched (the 🧪 flake desk's StudioShell.test.tsx:750 profile).
	function pickDeck(d: StudioDeck) {
		setDeckMenuOpen(false);
		loadDeck(d);
	}
	// New / rename / delete — all persisted via the store, then reflected in the
	// live deck list and switcher.
	// A new deck opens EMPTY, with the caret ready in Compose's one line (#3782 A1; the owner's D1 answer "A"): Compose
	// shows the start grid's four starting slides under it, and the first keystroke writes slide 1. A phone switches to
	// its edit pane, which the grid needs; the effect beside `startGridShown` places the caret once Compose reports
	// the empty doc, since Compose may still be loading here.
	const focusNewDeckRef = React.useRef(false);
	// THE KEYBOARD COMES FROM THE TAP (#3833; the owner on a real iPhone, issue #3879: "keyboard shouldn't need a tap").
	// iOS starts typing into a field only when the field is focused INSIDE the tap. A focus made later, from the effect
	// below, draws a caret and no keyboard; and focusing a stand-in field in the tap, then moving to Compose's line
	// later, raised a keyboard whose keys reached nothing (the owner, on #3887's first cut: "keyboard rises but when i
	// type nothing takes"). So New deck commits the new deck in the tap (`flushSync` also runs the effect that builds
	// Compose's view for it) and focuses Compose's real line there and then. Where that line does not exist yet (Compose
	// still loading, Source, a lens, Read, a read-only member), it falls back to the effect: the caret without a keyboard,
	// as before, never a field that swallows keys.
	// The deck menu, closed by New deck, keeps its focus restore to itself: the restore runs after the menu's exit
	// animation, by when Compose's line has the focus, and handing it to the trigger would drop the keyboard.
	const keepMenuFocusRef = React.useRef(false);
	const stripEditableRef = React.useRef(false);
	function newDeck() {
		// A live session is bound to this deck: leaving it ends (host) or leaves (guest) — ask first.
		if (!mayLeave(() => newDeck())) return;
		flushActiveDeck();
		const d = createDeck(undefined, undefined, { blank: true });
		// Picked from the deck menu, the menu traps the focus while it is open, so it closes in the same commit.
		if (deckMenuOpen) keepMenuFocusRef.current = true;
		// Raised BEFORE the flush: the caret effect runs inside it (Compose reports the empty doc in the same commit) and
		// lowers it once the caret is placed. Raised after, it stayed up, and the next deck to go empty took the focus.
		focusNewDeckRef.current = true;
		flushSync(() => {
			if (deckMenuOpen) setDeckMenuOpen(false);
			setDecks(loadDeckList());
			sourceOwnerRef.current = d.id;
			setDeck(d);
			setSource('', LOAD);
			goToChunk(0, { after: '' });
			setView('compose');
			setMobilePane('edit');
		});
		if (editModeRef.current === 'compose' && stripEditableRef.current) {
			composeRef.current?.focusEmptyLine();
			// The caret is placed: the flag comes down here too. From a deck that was already empty, nothing the caret effect
			// watches changes (Compose does not repeat its empty report), so the effect would never lower it.
			if (document.activeElement?.closest('#studio-pane-editor .ProseMirror')) focusNewDeckRef.current = false;
		}
		notify('New deck created.');
	}
	// The demo's "New deck": a REAL, persisted "My First Deck", deduped like a test
	// fixture — any existing one is deleted FIRST (a beforeSetup clean-up), so
	// re-running the walkthrough never accumulates duplicates. The deck is left
	// behind after the demo (the newcomer walks away with it). A plain function (like
	// `newDeck` above), so it can close over `notify` without a dep-array TDZ.
	function createDemoFirstDeck() {
		// The demo blanks the editor below; while live that would blank the SHARED deck for everyone.
		if (!mayLeave(() => createDemoFirstDeck())) return;
		// Flush the deck we're switching away from first (as newDeck/switchDeck do) — a
		// viewer who clicks "Watch demo" within the 400ms autosave debounce of an edit
		// would otherwise lose that edit when we switch decks.
		flushActiveDeck();
		// Dedupe by the deck's stable creation LABEL, not by its displayed title: the demo
		// types a whole board deck in, so the displayed title (its first heading) is no
		// longer "My First Deck" by the time the walkthrough ends. The label is the one
		// thing that survives that — and because an explicit Rename is what moves it,
		// renaming the deck still lifts it out of the demo slot, which is how a newcomer
		// who KEEPS this deck protects it from the next run. (A fixed id was tried here
		// and reverted: it made re-running a tour silently delete a kept deck along with
		// its checkpoints, chat, and comments.)
		for (const { id, label } of deckLabels()) {
			if (label === DEMO_FIRST_DECK_TITLE) {
				deleteDeckStore(id);
				filoDropRef.current(id);
			}
		}
		const d = createDeck(DEMO_FIRST_DECK_TITLE);
		setDecks(loadDeckList());
		sourceOwnerRef.current = d.id;
		setDeck(d);
		setSource('', LOAD); // a blank canvas — the demo types the board deck into it
		// Clear the editor doc SYNCHRONOUSLY too. `setSource('')` only reaches the editor
		// through the async value-prop sync; on a slow surface (real iPad Safari) that can
		// lag the demo's first typeTail, which would then append the board deck AFTER the
		// new deck's seeded template — duplicating slide 1's `_class` and collapsing its
		// settings panel to just Notes/Comments. A direct doc reset closes that race.
		editorRef.current?.resetDoc('');
		goToChunk(0, { after: '' });
		setView('compose');
		notify('Created “My First Deck.”');
	}
	// The installed app's icon shortcut ("New deck" → /studio/?new=1): honor the
	// query ONCE on boot, then scrub it from the URL so a reload (or a bookmark
	// of the launched page) doesn't mint another deck. Ref-carried so the effect
	// needs no dependency on the unmemoized newDeck.
	const newDeckRef = React.useRef(newDeck);
	newDeckRef.current = newDeck;
	const shortcutHandled = React.useRef(false);
	React.useEffect(() => {
		if (shortcutHandled.current) return;
		shortcutHandled.current = true;
		const params = new URLSearchParams(window.location.search);
		if (!params.has('new')) return;
		params.delete('new');
		const qs = params.toString();
		// PRESERVE history.state — `replaceState(null, …)` wipes overlay-back.ts's ownership
		// marker, the only record of its synthetic entry that survives a reload.
		//
		// Be precise about what this fixes, because the first version of this comment was not:
		// today it fixes NOTHING OBSERVABLE. This effect is ref-guarded with `[]` deps, so it
		// runs once on mount, and overlay-back pushes its sentinel only when a panel opens —
		// strictly later. There is no marker here yet to lose. The invariant held by
		// effect-ordering coincidence rather than by construction, which is the whole problem:
		// add a dependency, drop the ref guard, or move this call, and the back guard silently
		// stops recognizing its own entry after a reload, with nothing failing at the moment
		// of the mistake. Passing state through costs one expression and removes the trap.
		window.history.replaceState(window.history.state, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
		// The deck was made before the first render and the Studio booted on it (`newDeckFromQuery`), so only what `newDeck`
		// does after making one is left: the list, the editor pane, the caret and the toast.
		if (newDeckFromQuery()?.id === deckIdRef.current) {
			setDecks(loadDeckList());
			setMobilePane('edit');
			focusNewDeckRef.current = true;
			notify('New deck created.');
			return;
		}
		newDeckRef.current();
	}, []);
	// Import a deck from an external `.md` file — seed a new persisted deck with its
	// content (title from the first heading) and load it.
	const importInputRef = React.useRef<HTMLInputElement>(null);
	// Open a deck source into a fresh deck. `comments` (from a .feybon import) are
	// restored onto the NEW deck id so they travel with the file. Returns the new deck's id,
	// or null when nothing was created; notifies on success. `verb` names it in the toast (the
	// chat's create_deck reuses this funnel, so it shares the same line-ending boundary).
	function openImportedDeck(rawText: string, title: string, comments?: unknown, alreadyAsked = false, verb = 'Imported'): string | null {
		// A live session is bound to this deck: leaving it ends (host) or leaves (guest) — ask first.
		// `alreadyAsked`: the import funnel asked before it saved the file's photos, so it must not ask twice.
		if (!alreadyAsked && !mayLeave(() => openImportedDeck(rawText, title, comments, true, verb))) return null;
		// THE STUDIO'S DECK-IMPORT LINE-ENDING BOUNDARY, and it belongs HERE — at the funnel —
		// not in a caller. Deck source reaches this function from every format `deck-import.ts`
		// reads — a plain `.md`, a `.feybon` zip's `deck.md`, a webpage envelope, the `.feybon`
		// inside a PDF or PowerPoint — each carrying whatever the machine that wrote it used. A first cut normalized only the `.md` caller and called the boundary
		// covered, which is the same mistake that produced #1349: fix the path you were looking
		// at, declare the class closed. Everything downstream (the editor, ~55 register kernels,
		// every export) assumes LF. `\r\n?` covers Windows CRLF and classic-Mac lone CR, and is
		// a no-op on text that is already LF.
		//
		// It is ONE of the Studio's ingest boundaries, not the only one. `SANCTIONED_EOL_BOUNDARIES` in `tools/check-ownership.js` is the
		// authoritative list — that is why the normalization is a NAMED function rather than an
		// inline `.replace` at each door. A reference doc (`reference-doc.ts`) deliberately does
		// NOT normalize: it is model grounding context, never spliced into deck source and never
		// exported.
		const text = normalizeSourceText(rawText);
		if (!text.trim()) { notify('That file was empty — nothing to import.'); return null; }
		flushActiveDeck();
		const d = createDeck(title || titleFromSource(text), text);
		// Restore comments SYNCHRONOUSLY (static import) before the deck goes active —
		// a floating async restore could be overwritten by a comment added in the gap,
		// or fail silently after a success toast.
		if (comments) importComments(d.id, comments);
		setDecks(loadDeckList());
		sourceOwnerRef.current = d.id;
		setDeck(d);
		setSource(text, LOAD);
		goToChunk(0, { after: text });
		setView('compose');
		notify(`${verb} “${d.title}”.`);
		return d.id;
	}
	// THE ONE FUNNEL every imported file reaches (deck-import.ts says which files): the deck
	// source, the comments a `.feybon` carries, and the saved packages it brought along.
	async function openFeybonImport(imp: FeybonImport) {
		const { source: srcIn, title, comments, packages, photos } = imp;
		// The photos a `.feybon` carries go into the Library BEFORE the deck opens, for the reason the
		// packages do below: a photo that had to take a new name (this Library already holds a different
		// picture under it) is renamed in the deck's source before the deck exists. `restoreFeybonPhotos`
		// never throws and never overwrites a photo already here; what it refuses is named in the toast.
		let src = srcIn;
		let photoNote: { got: number; refused: { name: string; why: string }[] } | null = null;
		// Ask about leaving a live session, and notice an empty file, BEFORE anything is saved: a deck that then
		// does not open must not leave the file's photos in the Library behind a toast saying they were added.
		if (!mayLeave(() => void openFeybonImport(imp))) return;
		const willOpen = normalizeSourceText(srcIn).trim().length > 0;
		if (photos && willOpen) {
			try {
				const { restoreFeybonPhotos } = await import('./feybon-media');
				const r = await restoreFeybonPhotos(photos.zip, srcIn, Date.now());
				src = r.source;
				photoNote = { got: r.restored, refused: r.refused };
			} catch (err) {
				photoNote = { got: 0, refused: [{ name: 'photos', why: (err as Error)?.message || 'the Library is unavailable' }] };
			}
		}
		const tellPhotos = () => {
			if (!photoNote || (!photoNote.got && !photoNote.refused.length)) return;
			const refused = photoNote.refused.length ? `Not added: ${photoNote.refused.map((r) => `${r.name} (${r.why})`).join('; ')}.` : undefined;
			notify(photoNote.got ? `Added ${photoNote.got} ${photoNote.got === 1 ? 'photo' : 'photos'} from the file to your Library.` : 'No photos were added to your Library.', { description: refused });
		};
		// The saved palettes/components/finishes the deck was exported with ride in the
		// file as package folders (portable-packages §4). They go through the SAME funnel
		// as a Library import — same gates, same `-custom` rename, same refusals — so a
		// `.feybon` file is never a side door around them. Two differences, both because
		// OPENING a file is not asking to change your Library:
		//   - keepMine: nothing you saved is overwritten (import-parsed.ts says how);
		//   - motion is not taken from the file. A deck inlines its motion (§5), so a
		//     carried motion package is never needed to render it.
		// The packages go in FIRST, so the deck can be pointed at the names they were
		// saved under before it opens.
		const scenesLeft = packages.scenes.length;
		const carried = { ...packages, scenes: [] };
		if (!carried.themes.length && !carried.components.length && !carried.finishes.length && !carried.refused.length && !scenesLeft) {
			openImportedDeck(src, title, comments, true);
			tellPhotos();
			return;
		}
		const { importParsedBundle, applyImportRenames } = await import('./library/import-parsed');
		let t: Awaited<ReturnType<typeof importParsedBundle>>;
		try {
			t = await importParsedBundle(carried, { keepMine: true });
		} catch (err) {
			// The deck is the thing the person asked for; a Library that won't take its
			// assets must not stop it opening.
			openImportedDeck(src, title, comments, true);
			tellPhotos();
			notify(`Opened the deck, but its saved assets could not be added: ${(err as Error)?.message || 'the Library is unavailable'}.`, { tone: 'error' });
			return;
		}
		openImportedDeck(applyImportRenames(src, t.renames), title, comments, true);
		refreshThemes();
		refreshLayouts();
		refreshFinishes();
		const got = [t.themes && `${t.themes} palette(s)`, t.components && `${t.components} layout(s)`, t.finishes && `${t.finishes} finish(es)`].filter(Boolean).join(' + ');
		const detail = [
			t.renamed.length ? `Saved under another name, and this deck now uses it: ${t.renamed.join(', ')}.` : null,
			t.unchanged ? `${t.unchanged} already in your Library, unchanged.` : null,
			t.refused.length ? `Not added: ${t.refused.map((r) => `${r.name} (${r.why})`).join('; ')}.` : null,
			scenesLeft ? `${scenesLeft} motion(s) in the file were not added — the deck carries its motion inline.` : null,
			t.notes.length ? t.notes.join(' ') : null,
		].filter(Boolean).join('\n') || undefined;
		if (got || detail) notify(got ? `Added the deck's ${got} to your Library.` : 'Nothing was added to your Library.', { description: detail });
		tellPhotos();
	}
	function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
		const file = e.target.files?.[0];
		e.target.value = ''; // allow re-importing the same file
		if (file) importDeckFile(file);
	}
	// A file dropped on the shell takes the same path as the menu's file chooser (deck-drop.ts
	// says where a drop is someone else's).
	const deckDrop = useDeckFileDrop(importDeckFile, (message) => notify(message), { enabled: !presentOpen });
	function importDeckFile(file: File) {
		// Counted on `<html data-deck-imports>`, started not finished: deck-drop-import.spec.ts reads it right after a
		// drop the shell must REFUSE, because the refusal is decided synchronously in `onDrop` and an import that
		// wrongly started would otherwise only show once its read had finished (HARD RULE #32). Nothing in the app reads it.
		document.documentElement.dataset.deckImports = String(Number(document.documentElement.dataset.deckImports ?? 0) + 1);
		// ONE reader for every format — `.feybon`, `.md`, `.html`, and a PDF or PowerPoint
		// exported "Re-openable in Feybon". It sniffs the bytes, so the name is only a hint.
		import('./deck-import')
			.then(({ readDeckFile }) => readDeckFile(file))
			.then(openFeybonImport)
			// A stale tab fails HERE before it ever reads the file (#1242): the reader is a
			// lazy chunk, and a superseded deploy's URL is gone. Blaming the file for that
			// sends the user to re-export a perfectly good deck — name the real cause instead.
			// This import is async, so it never reaches the ErrorBoundary.
			.catch((err) => notify(messageForFailure(err, err?.message || 'Could not read that file.'), { tone: 'error' }));
	}
	// Rename REWRITES whatever the deck's title actually comes from — its `title:`
	// front-matter override when it has one, else its first heading — because that is
	// the deck's title; storing a label beside it would put the switcher and the deck in
	// permanent disagreement. Editing the WINNING source is what keeps Rename honest: on
	// an override deck, rewriting the cover heading instead would appear to do nothing.
	// It goes through settingsWrite like every other source-touching setting, so it lands
	// in the editor and is undoable. A deck with neither has nothing to rewrite: it falls
	// back to the stored label.
	function renameActiveDeck(title: string) {
		const t = title.replace(/\s+/g, ' ').trim();
		if (!t || stillOpening()) return;
		// Compare against what would actually be STORED, not the raw input: on the heading
		// path a leading `#` is stripped, so `#Q4` and `Q4` are the same rename. Comparing
		// the raw input meant re-entering an unchanged name wrote an identical source and
		// pushed a fresh undo entry every time, never converging.
		const stored = storedTitleFor(source, t);
		if (stored && stored === resolveTitle(source)?.text) return;
		if (stored && retitleSource(source, t)) {
			settingsWrite(`Rename → ${stored}`, (s) => retitleSource(s, t) ?? s, { outside: true });
		} else if (!resolveTitle(source) && !writesStopped()) {
			// Neither an override nor a heading to carry the name — record it as the deck's
			// explicit label. Gated on `resolveTitle` being null rather than on retitleSource
			// having failed: a deck that HAS a title source but produced no writable value
			// (renaming to a bare `#`) must fall through to nothing, not quietly overwrite the
			// creation label — that field is write-once by design (the demo dedupes on it).
			// Guarded like every other write: a rename during the Privacy & Data
			// clear→reload window must not re-create the index it just wiped.
			// Strip a leading `#` here too. This branch is the label, not a heading, but the
			// prompt prefills a raw heading and a user who edits it can leave the marker on —
			// and a label of `#` is the write-once creation field silently overwritten with
			// punctuation. No writable name means no write at all.
			const label = t.replace(/^#+\s*/, '').trim();
			if (!label) return;
			setDeckLabel(deck.id, label);
			setDeck((cur) => ({ ...cur, title: label }));
			setDecks(loadDeckList());
			notify(`Renamed to “${label}”.`);
			return;
		} else if (!stored) {
			return; // nothing was written — don't claim a rename that didn't happen
		}
		// Report the name the user will SEE, which is display-normalized: markdown stripped
		// from a heading and the whole thing capped at 60. Reporting the stored value made the
		// toast honest about the write and still able to disagree with the switcher beside it.
		notify(`Renamed to “${titleFromSource(retitleSource(source, t) ?? source, stored ?? t)}”.`);
	}
	// What Rename PREFILLS: the deck's raw winning title, not `deckTitle`. `deckTitle` is
	// display-normalized — markdown stripped, hard-capped at 60 chars — and Rename writes
	// its result back into the deck, so prefilling with it silently deleted the author's
	// emphasis and everything past the cap from their cover slide the moment they edited
	// the name. The prompt also NAMES what it is about to rewrite, so a deck whose shelf
	// name is deliberately not its cover doesn't look like Rename is aimed at the slide.
	// Rename is an inline field in the bar (DeckRenameField.tsx); the rename writes the deck's text, so Undo takes it back.
	const [renaming, setRenaming] = React.useState<{ start: string; where: string } | null>(null);
	const renamePrompt = () => {
		const cur = resolveTitle(source);
		const where =
			cur?.from === 'front-matter'
				? 'Rewrites the title in the front matter, not the cover slide'
				: cur
					? 'Rewrites the title heading'
					: 'Names the deck';
		// The menu closing must not hand focus back to the switcher: the field takes it.
		keepMenuFocusRef.current = true;
		setRenaming({ start: cur?.text ?? deckTitle, where });
	};
	const finishRename = (name: string | null, refocus: boolean) => {
		setRenaming(null);
		if (name !== null) renameActiveDeck(name);
		if (refocus) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-demo="deck-switcher"]')?.focus());
	};
	// A deck delete acts at once and offers Undo (design/editorial.md §Studio buttons that commit): the deck leaves the
	// list now, and its text, history and photos stay until the Undo window ends (`stageDeckDelete`). Only then does
	// `purgeStagedDeck` delete them, so no question is asked first, the photos included.
	// The Deleted tab's Undo outlives the render that made it (a notice lasts seconds, and a deck may open meanwhile): it
	// calls the newest `removeDeck` through this ref, so it sees the deck that is open now.
	removeDeckRef.current = removeDeck;
	purgeStagedDeckRef.current = purgeStagedDeck;
	function removeDeck(id: string) {
		if (id === deck.id && !mayLeave(() => removeDeck(id))) return;
		// The name the switcher shows: the open deck's comes from its text as typed (`deckTitle`), which the stored list
		// learns only when the author leaves the deck.
		const goneName = id === deck.id ? deckTitle : decks.find((d) => d.id === id)?.title;
		// The open deck's last keystrokes are saved first (the save debounce may not have fired): its Undo, and the vault's
		// Trash after the Undo window, then hold the deck as it was, not as it was a moment ago. The shelf queues each deck's
		// work in order, so this save lands before the delete's own.
		if (id === deck.id) flushActiveDeck();
		if (!stageDeckDelete(id)) {
			// Still listed: the browser had no room to remember the delete, and one it cannot remember would come back.
			if (stagedAt(id) === undefined && loadDeckList().some((d) => d.id === id)) notify(`Couldn't delete ${goneName ? `“${goneName}”` : 'the deck'}: this browser's storage is full.`, { tone: 'error' });
			return;
		}
		const at = stagedAt(id);
		afterDeckGone(id);
		// The purge waits a second past the toast (`onLapse`), so an Undo tapped as it leaves still finds the deck. It ends only
		// this stage: a deck restored from Deleted and deleted again has a stage of its own, with its own timer. It also
		// waits for the vault's first read: before it, the shelf cannot tell that a built-in's text belongs in the Trash, and
		// the purge would end it for good (an iPhone's slow first visit, #4457). The stage stays listed in Deleted meanwhile.
		// A read that fails purges nothing, as at boot: the stage stays, and the next boot's purge ends it.
		const purge = () =>
			void decksReady()
				.then(() => purgeStagedDeck(id, at))
				.catch(() => {});
		notifyAction(goneName ? `Deleted “${goneName}”.` : 'Deck deleted.', {
			label: 'Undo',
			onLapse: purge,
			onClick: () => {
				// Already back (the Deleted tab restored it): the Undo opens it. Gone for good: say so.
				if (!restoreDeckDelete(id) && !loadDeckList().some((x) => x.id === id)) {
					// Still staged: the browser had no room to put it back on the list, or its files are leaving this moment.
					notify(stagedAt(id) === undefined ? 'That deck was already deleted.' : "Couldn't undo the delete. The deck is in Deleted.", { tone: 'error' });
					return;
				}
				const back = loadDeckList();
				setDecks(back);
				const d = back.find((x) => x.id === id);
				if (d) loadDeck(d);
			},
		});
	}
	/** Show a deck's text as it opens: on its first slide, in the pane a phone opens it in. */
	function showDeckText(text: string) {
		setSource(text, LOAD);
		goToChunk(0, { after: text });
		// Opening a deck applies the phone's rule afresh (boot-pane.ts): an empty deck in Compose, one with slides in Preview.
		setMobilePane(bootPhonePane(text));
	}
	/** The vault has answered for deck `id`, which waited for its text. Only if the editor still belongs to it:
	 *  `sourceOwnerRef` moves the moment another deck opens (an Undo of a delete, a pick), while `deck` moves only when
	 *  that switch renders. A wait that settled in between put this deck's text under the deck the Undo brought back, and the
	 *  next keystroke saved it over that deck (#4318). The deck this page booted on keeps the slide and pane the boot restores. */
	function openAwaited(id: string) {
		if (sourceOwnerRef.current !== id || deck.id !== id || !textAwaited(id)) return;
		if (!deckLoaded(id)) return wait.setUnread(id);
		const text = deckSourceFor(deck);
		if (id === wait.bootDeck) setSource(text, LOAD);
		else showDeckText(text);
	}
	/** The deck list after a deck went (deleted here, or by sync from another device): the open deck moves to the first
	 *  one left. */
	function afterDeckGone(id: string) {
		const list = loadDeckList();
		setDecks(list);
		if (id === deck.id) {
			const next = list[0] ?? DECKS[0];
			sourceOwnerRef.current = next.id;
			setDeck(next);
			// Shown NOW, in the same batch as `setDeck`. It once went through a check of `deckIdRef`, which moves only when
			// this switch commits, so the check always failed here: the editor kept the deleted deck's text under the next
			// deck's id, and the next keystroke saved it over that deck (#4209).
			const text = sourceToOpen(next);
			// A vault deck this tab has not read yet (the first moments after boot) shows as opening until the shelf has it, on
			// the pane that is up: only a text that is here says which pane it opens in.
			if (textAwaited(next.id)) setSource('', LOAD);
			else showDeckText(text);
			onceRead(() => shelfHooks.current.openAwaited(next.id));
		}
	}
	/** Delete a staged deck's data for good: its text and checkpoints, its undo history, and the photos kept to it. False
	 *  when it is no longer staged (its Undo, or the Deleted tab, brought it back; or it was purged already). */
	function purgeStagedDeck(id: string, at?: number): boolean {
		// Its undo history and photos go once its files are in the Trash: a deck the vault would not take is still whole.
		return purgeDeckDelete(id, at, () => {
			filoDropRef.current(id);
			import('./media-store')
				.then((m) => m.deleteDeckMedia(id))
				.then((n) => {
					if (n > 0) {
						notify(`Deleted ${n} photo${n === 1 ? '' : 's'} that belonged only to that deck.`);
						refreshAssets();
						// Its photos are in the Trash now: an open Deleted list reads again and shows them.
						window.dispatchEvent(new Event(STAGED_DELETES_EVENT));
					}
				})
				.catch(() => {});
		});
	}
	// The Library's Apply for a theme. The palette is the Studio's own setting, not the deck's text, so Filo cannot take it
	// back: its Undo puts the previous palette back, while the palette is still the one this Apply chose.
	function applyLibraryTheme(name: string, label = name) {
		const prev = paletteRef.current;
		if (prev === name) return;
		applyPalette(name);
		notifyAction(`Applied ${label}.`, {
			label: 'Undo',
			onClick: () => {
				if (paletteRef.current === name) applyPalette(prev);
				else notify("The palette changed since, so it wasn't undone.");
			},
		});
	}
	const afterDeckGoneRef = React.useRef(afterDeckGone);
	afterDeckGoneRef.current = afterDeckGone;
	function applyPalette(name: string) {
		setPalette(name);
		// Persist to a Studio-scoped key (not the shared docs key) so the choice
		// survives a reload without bleeding into the rest of the docs site.
		try {
			localStorage.setItem('feybon-studio-palette', name);
		} catch {}
		// A built-in palette drives the page through `data-palette` (other previews
		// fetch it by name). A saved library theme has no on-disk CSS, so it renders
		// through `extraTheme` instead — we leave `data-palette` on a real palette to
		// avoid a 404 theme fetch, and pass the saved CSS where it's consumed.
		if (BUILTIN_PALETTES.includes(name)) document.documentElement.setAttribute('data-palette', name);
	}
	// The active theme as a saved library entry (when the active palette names one),
	// else undefined → a built-in palette. Drives the `extraTheme` everywhere a deck
	// is rendered/exported so a saved theme is honored, not just previewed.
	const activeTheme = React.useMemo(() => (RESERVED_PALETTE_NAMES.has(palette) ? undefined : savedThemes.find((t) => t.name === palette)), [savedThemes, palette]);
	// One object per theme: every preview takes it, and a fresh one on each render would hand each of them new props.
	const extraTheme = React.useMemo(() => (activeTheme ? { name: activeTheme.name, css: activeTheme.css } : undefined), [activeTheme]);
	// Saved (Foundry) themes shaped for the grouped picker.
	// A record saved under a shipped name before saves were guarded is left out: picking
	// it would select the shipped theme, so the entry would do nothing it says.
	const savedMenu = React.useMemo(() => savedThemes.filter((t) => !RESERVED_PALETTE_NAMES.has(t.name)).map((t) => ({ id: t.id, name: t.name, label: t.label, accent: t.essentials?.accent })), [savedThemes]);
	// Label + dot for the deck-theme trigger — null when the deck names no theme (Automatic).
	// Light/dark toggle — flips the shared `data-mode` (engine `light-dark()` resolves
	// off it); the data-mode observer below pulls the new value into `mode` and the
	// preview re-renders. Persisted via site-chrome so it survives a reload.
	const toggleMode = React.useCallback(() => { toggleDocMode(); }, []);
	function removeTheme(t: StudioTheme) {
		deleteStudioTheme(t.id).then(() => {
			refreshThemes();
			if (palette === t.name) applyPalette(DEFAULT_PALETTE);
			notify(`Removed “${t.label}” from your library.`);
		});
	}
	// Navigate to a slide from the preview side (rail / arrows): move the preview
	// AND scroll the editor to that slide (mapping the viewed index back to its
	// position in the full source), so the two panes stay in lock-step.
	// `opts.focus` overrides the pointer-derived default below. Gesture and keyboard
	// navigation passes `false`: turning the deck with a swipe, a wheel or an arrow
	// key is intent to keep reading, and taking the caret would hand the NEXT arrow
	// press to the editor instead of the deck (#1294).
	function goToSlide(i: number, opts: { focus?: boolean; expand?: boolean; section?: number; origin?: string } = {}) {
		// Moving the preview is INTENT to see it (the Playground's toPreview
		// lesson): a collapsed preview expands first — a no-op when it's open —
		// so a navigation never lands in a hidden pane.
		//
		// `expand: false` for KEY and GESTURE nav. That rule was written for an explicit
		// PICK (a rail row, the ‹ › buttons), where re-opening the pane is the point.
		// An arrow key is not a pick: an author who collapsed the preview to write
		// full-width should not have their layout rearranged by a stray keystroke. With
		// the pane collapsed the arrows still walk the deck — the editor scrolls slide to
		// slide — which is the useful reading of "move through slides" in an editor-only
		// layout, and it leaves the choice of pane widths where the author put it.
		const view = viewChunksRef.current;
		if (!view.length) {
			if (opts.expand !== false) splitApiRef.current.expand('b');
			return;
		}
		// Whichever editor is mounted reveals the slide when the hub publishes the move — and takes
		// FOCUS only where focus is cheap.
		//
		// With a mouse, focusing is the whole point: picking a slide in the preview is
		// intent to work on it, so the caret lands on its first editable line and the
		// next keystroke edits what you just chose (#1288, #1291). On a TOUCH device
		// the same call raises the software keyboard, which covers half a tablet and
		// has to be dismissed by hand — on every single slide selection. That turns
		// navigation into a chore, so touch gets the reveal WITHOUT the focus: the
		// slide still scrolls into view, and tapping into the text (a deliberate act,
		// with the keyboard as its expected consequence) is what starts editing.
		goToTarget({ unitIndex: view[Math.max(0, Math.min(i, view.length - 1))] }, opts);
	}
	/** Move to a slide by its Lente id: what a rail or map pick names (the state machine note §10.2), so no position is
	 *  mapped back and forth through the lens's view. */
	function goToUnit(unit: UnitId, opts: { focus?: boolean; expand?: boolean; section?: number; origin?: string } = {}) {
		goToTarget({ unit }, opts);
	}
	function goToTarget(t: { unit?: UnitId; unitIndex?: number }, opts: { focus?: boolean; expand?: boolean; section?: number; origin?: string }) {
		if (opts.expand !== false) splitApiRef.current.expand('b');
		hub.go(opts.origin ?? 'rail', { ...t, part: opts.section, grab: opts.focus ?? hasFinePointer() });
	}
	// COMPOSE'S HALF OF THE HUB. Compose still speaks slide indices and caret text, not offsets,
	// so it reports the chunk its caret is in (`reportUnit`) and reveals a slide when another
	// pane navigates. Its own `lastSlideRef` edge-trigger stays until Compose moves onto the hub
	// itself (phase 3 of the decision note); here it is only a source of reports, and the hub's
	// equality check makes a repeated one free. `composeChunkRef` tracks the focus from every
	// other pane too, because a reveal pre-seeds Compose's ref and so produces no report of its own.
	const composeChunkRef = React.useRef(0);
	const composeLineRef = React.useRef('');
	// Compose emits its text before its caret (ComposeView's dispatchTransaction), so the hub gets
	// the text here, first, and the caret report that follows resolves against it rather than the
	// index of the text before the edit.
	const onComposeChange = React.useCallback(
		(src: string, meta: ComposeChangeMeta | undefined, on: string) => {
			hub.update(src, { by: 'compose' });
			// A change that is its own step (a pane pick, a Refine) closes the step before it.
			if (meta?.close) closeGroupRef.current();
			// Compose keeps no undo of its own; its typing coalesces like the editor's.
			landSource(share(src, on, 'compose', meta?.known), { label: meta?.label ?? (meta?.close ? 'Change pane' : 'Typing'), origin: meta?.origin ?? 'compose' });
			// A step that acted without asking (a slide delete) says what it did, with Undo (design/editorial.md).
			if (meta?.undo) showUndo(meta.undo);
		},
		[hub, share, landSource, showUndo],
	);
	const onComposeCursorSlide = React.useCallback(
		(full: number) => {
			composeChunkRef.current = full;
			hub.reportUnit('compose', { unitIndex: full, line: composeLineRef.current });
		},
		[hub],
	);
	// Where a Compose view that is being built starts: the slide (and caret line) the hub holds, so a round trip through
	// Source, or the phone bringing the Compose pane back, lands where the author was (ComposeView `focusAtMount`).
	// `peek`: a resync asks where the caret belongs and takes nothing (no keyboard, no carried column).
	const composeFocusAtMount = React.useCallback((peek = false) => {
		const f = hub.get();
		// A switch that asked for the keyboard, or a navigation that did (a rail pick, the boot restore with a real keyboard)
		// and landed before this view existed to take it. Never in a Live session (`inLiveSession`); a restore only while
		// nothing else has the keyboard (the author may already be typing in search or chat).
		const focus = !peek && (takeArriveFocus() || (f.cause === 'nav' && f.grab && !inLiveSession(!!liveCollabRef.current) && (f.origin !== RESTORE_ORIGIN || nothingFocused())));
		if (f.unitIndex >= 0) composeChunkRef.current = f.unitIndex;
		return f.unitIndex >= 0 ? { slide: f.unitIndex, line: f.line, col: peek ? carriedColRef.current : carriedColumn(), focus } : null;
	}, [hub, takeArriveFocus, carriedColumn]);
	// The slide Compose holds in place through a width change (ComposeView `focusSlide`): the hub's, read with no side effect.
	const composeFocusSlide = React.useCallback(() => hub.get().unitIndex, [hub]);
	// A reader's scroll of Compose moves the focus (lib/reading-follow.ts). The caret's chunk stays where it is, so the
	// author's next caret report names that chunk and the focus follows it back.
	const followComposeReading = React.useCallback((scroller: HTMLElement, measure: (units: number) => ReadingLayout | null) => followReader(scroller, () => hub, 'compose', (ol) => measure(ol.units.length)), [hub]);
	const onComposeCursorText = React.useCallback(
		(text: string, quiet?: boolean) => {
			composeLineRef.current = text;
			hub.reportUnit('compose', { unitIndex: composeChunkRef.current, line: text, quiet });
		},
		[hub],
	);
	React.useEffect(() => {
		// Start from where the hub is NOW: the boot navigation (the slide you left on) runs in an effect before this one, so a
		// subscription alone missed it, and Compose's first caret-text report then said slide 1 (the preview jumped there a
		// second after a reload).
		composeChunkRef.current = Math.max(0, hub.get().unitIndex);
		return hub.subscribe(
				(f) => f,
				(f) => {
					composeChunkRef.current = Math.max(0, f.unitIndex);
					// An undo's reveal keeps the caret Compose already put where the change was (Filo note §3.4).
					if (f.cause === 'nav' || f.cause === 'pick') composeRef.current?.revealSlide(f.unitIndex, { focus: f.grab, keepCaret: f.origin === 'history', line: f.line || undefined, col: f.line ? carriedColumn() : undefined });
				},
				{ ignoreOrigin: 'compose', equals: (a, b) => a.seq === b.seq },
			);
	}, [hub, carriedColumn]);
	// A rail pill: a viewed slide, and the heading section of it the pill stands for. Stable, so
	// the memoized rail re-renders only when the deck or the focused slide changes.
	const goToSlideLatest = React.useRef(goToSlide);
	goToSlideLatest.current = goToSlide;
	// The map rail's pick. An arrow key on the rail must not hand keyboard focus to the editor or re-open a
	// collapsed pane (a key is not a pick), so it moves the focus quietly; a click is a pick, like a pill.
	const goToUnitLatest = React.useRef(goToUnit);
	goToUnitLatest.current = goToUnit;
	const onSlidePick = React.useCallback((unit: UnitId, section: number, via?: { key: boolean }) => goToUnitLatest.current(unit, via?.key ? { section, focus: false, expand: false } : { section }), []);
	// Switch the reader lens for the preview; restart at the top of the reshaped set.
	function setLens(next: PresentLens) {
		setComposeLens(next);
		// The lens's first member as the Compose view reads it, so a lens that selects whole sections starts on its own
		// first slide (use-lens-view.ts `lensStart`).
		const first = lensStart(slides, next, lensReg, deckIndex.doc);
		if (first !== undefined) goToChunk(first);
	}
	// The Compose divider's ⚙ opens slide settings for the caret's slide (its FULL-deck index).
	// Bind the inspector to that slide, THEN open — targeting the caret's slide, not the filmstrip's
	// (activeFullIndex tracks the preview selection). In a reader lens the slide may be filtered out
	// of the viewed set; rather than silently edit the previously-active slide, drop back to the full
	// deck so the ⚙ always targets the slide you tapped.
	// Make a FULL-deck index the active slide, switching to the full lens if that slide
	// isn't in the current reader view. Shared by "open slide settings" and "insert after
	// this slide" so both land on the same slide regardless of lens.
	function focusFullSlide(fullIdx: number) {
		if (composeLens !== 'full' && !viewChunks.includes(fullIdx)) setComposeLens('full');
		goToChunk(fullIdx);
	}
	function openSlideSettings(fullIdx: number) {
		focusFullSlide(fullIdx);
		// The panel only docks at Craft (`settingsShown`), and Compose lives at Write — so without
		// the reveal the gear set state nothing rendered. The compact toolbar's button pairs the
		// same three calls.
		revealCraftDock();
		setInspectorScope('slide');
		setInspectorOpen(true);
	}
	// The Compose divider's "Add slide below" — focus that slide, then open the unified
	// add-slide gallery so the new slide lands after it (its Blank tile keeps a quick blank
	// insert one tap away). This is the #1058 "one insert door" for the divider control.
	function openInsertAfter(fullIdx: number) {
		focusFullSlide(fullIdx);
		setInsertTarget(null);
		setInsertOpen(true);
	}

	// ── Self-driving demo walkthrough ───────────────────────────────────────
	// A guided "watch it drive itself" tour: a fake cursor + captions play a
	// storyboard against the LIVE Studio, driving real setters (not synthetic
	// events), and hand the wheel back the instant the viewer clicks or types.
	// The shared cross-surface guided-tours flag (tour-prefs). Its switch lives in
	// Workspace → General and its copy promises "hide them everywhere" — which was untrue
	// here: the Studio's own Show-me menu ignored it. Subscribed, so a flip made from the
	// Playground (or the sheet) takes effect without a reload.
	const [toursOn, setToursOn] = React.useState(true);
	React.useEffect(() => {
		setToursOn(toursEnabled());
		const off = onToursEnabledChange(setToursOn);
		return () => {
			off();
		};
	}, []);
	// The first-run welcome cards: `start` before the narrated tour, `end` when it finishes on its own.
	const [welcomeMode, setWelcomeMode] = React.useState<'start' | 'end' | null>(null);
	// Which tour just ended, so the end card can offer the one after it.
	const [endTour, setEndTour] = React.useState<string>(DEFAULT_TOUR);
	const livePracticeRef = React.useRef<{ start: () => void; end: () => boolean } | null>(null);
	const { demoActive, startDemo, stopDemo } = useStudioDemo(rootRef, {
		palette,
		createFirstDeck: createDemoFirstDeck,
		// The demo's controlled typing path: typing like the author's, so it coalesces the same way.
		setSource: (next: string) => setSource(next, { label: 'Typing', origin: 'demo', on: sourceRef.current }),
		typeTail: (t: string) => editorRef.current?.typeTail(t),
		// The controlled typing path moves no caret, so the editor never scrolls to follow what
		// the demo is typing. This is how it follows — CodeMirror's own reveal, not a scrollTop
		// on a guessed element (see Editor's `revealTail`).
		// BOTH editors, the same way `goToSlide` drives both `revealSlide`s: only one is mounted
		// per `editMode`, so the other call is a free no-op. Compose was the silent half — a tour
		// started there types through the same controlled path and had nothing to follow it with.
		revealEditorTail: () => {
			editorRef.current?.revealTail();
			composeRef.current?.revealTail();
		},
		// True once the lazy CodeMirror editor has mounted (its imperative handle is set).
		// The demo uses this to pick its typing channel: native `typeTail` when ready, else
		// the controlled `setSource` path (the same one the phone uses) so a "Take a tour"
		// click landing in the brief cold-load window before the editor mounts still types
		// the deck instead of dropping characters into a not-yet-mounted editor.
		editorReady: () => editorRef.current != null,
		goToSlide,
		setView,
		setMastroOpen,
		setInspectorOpen,
		applyPalette,
		toggleMode,
		// Present overlays the current view (see openPresent) — it does not force compose, so a
		// tour opening Present never discards Foundry state; close returns to the prior view.
		setPresentOpen: (o: boolean) => setPresentOpen(o),
		setShareOpen,
		setDeckMenuOpen,
		setActiveSlide,
		setFocus: setQuietened,
		setPosture: changePosture,
		posture,
		onTourComplete: (id) => {
			setEndTour(id);
			setWelcomeMode('end');
		},
		layout: {
			snapshot: () => ({ posture, assistant: activeAssistant, settings: activeSettings, lastPane, view, editMode, slide: viewIndex, collapsed: splitApiRef.current.collapsed, quietened }),
			reset: (want, { keepPresent }) => {
				// The layout every tour is written against: this stop, no panel or sheet open, the Markdown
				// editor and the preview both showing, the first slide. The editor's own mode (Markdown or Compose) is left
				// alone: every tour works in either, and a tour that types follows whichever one is mounted. A first run on a phone has no split.
				changePosture(want);
				setActiveAssistant(null);
				setActiveSettings(null);
				setView('compose');
				setShareOpen(false);
				setWorkspaceOpen(false);
				setHistoryOpen(false);
				setCmdOpen(false);
				setDeckMenuOpen(false);
				if (!keepPresent) setPresentOpen(false);
				const folded = splitApiRef.current.collapsed;
				if (folded) splitApiRef.current.expand(folded);
				setActiveSlide(0);
			},
			restore: (raw, { slide }) => {
				const was = raw as { posture: Posture; assistant: typeof activeAssistant; settings: typeof activeSettings; lastPane?: StudioPaneId | null; view: typeof view; editMode: typeof editMode; slide: number; collapsed: SplitSide | null; quietened: boolean };
				changePosture(was.posture);
				setActiveAssistant(was.assistant);
				setActiveSettings(was.settings);
				// The tour pressed the rail itself, so it moved the mark; put the visitor's back.
				setLastPane(was.lastPane ?? null);
				setView(was.view);
				// Only when the tour moved it: a repeated pick is saved, and this one is not the author's (another tab may have chosen).
				if (was.editMode !== editModeRef.current) setEditMode(was.editMode);
				setShareOpen(false);
				setWorkspaceOpen(false);
				setHistoryOpen(false);
				setCmdOpen(false);
				setDeckMenuOpen(false);
				setPresentOpen(false);
				const folded = splitApiRef.current.collapsed;
				if (folded !== was.collapsed) {
					if (folded) splitApiRef.current.expand(folded);
					if (was.collapsed) splitApiRef.current.collapse(was.collapsed);
				}
				if (slide) setActiveSlide(was.slide);
				setQuietened(was.quietened);
			},
		},
		setCmdOpen,
		setMobilePane,
		mobile,
		// Read when a tour starts: in a session the tour practices on a throwaway deck (`live` is
		// declared further down, so the session's state reaches here through a ref).
		get practice() {
			return livePracticeRef.current;
		},
	});
	const demoActiveRef = React.useRef(demoActive);
	demoActiveRef.current = demoActive;
	// A mobile tour types into the Markdown editor then points at SEL.panePreview
	// (tour-kit.ts) — if Compose typing had already collapsed the pane bar
	// (`chromeCollapsed`, fed by ComposeView's onTypingCollapse) and a tour starts
	// right after, every cursor target on that bar would be zero-height. Force it
	// back open the instant a demo goes live, same as the reveal-on-scroll path a
	// real user already gets. (Round-2 mobile-toolbar competition, graft from
	// CADENCE / The Long Rail — both independently flagged this as a latent,
	// pre-existing hazard the Eight-Cell Bar sits directly on top of.)
	React.useEffect(() => {
		if (demoActive) setChromeCollapsed(false);
	}, [demoActive]);

	// ── Lessons (2026-10-05-studio-lessons.md) ─────────────────────────────
	// A lesson answers one question on the deck the user has open: it points at the real control,
	// waits for their click, and does the step itself if they wait. The palette's Learn group starts
	// one. The action list is built further down (it closes over handlers declared later), so the
	// hook reads it through a ref that render keeps current.
	const commandsRef = React.useRef<StudioCommand[]>([]);
	// The chat's `/` menu reads the same list (SlashMenu.tsx), through the same ref: a stable getter, so the chat does
	// not re-render for it.
	const chatCommands = React.useCallback(() => commandsRef.current, []);
	const { lessonActive, startLesson, warmLessons } = useStudioLesson(rootRef, {
		get commands() {
			return commandsRef.current;
		},
		palette,
		palettes: BUILTIN_PALETTES,
		applyPalette,
		// Add a slide after the last one and show it — the "do it for me" step of "How do I write a
		// slide?". Two frames let the new source parse before the preview is asked to show it.
		appendSlide: (md: string) => {
			const next = setSource((s) => `${s.replace(/\s+$/, '')}\n\n---\n\n${md}\n`, { label: 'Add slide', origin: 'studio' });
			splitApiRef.current.expand('b');
			// The last chunk of `next`, once the hub holds it (the hub clamps past the end).
			goToChunk(Number.MAX_SAFE_INTEGER, { after: next, origin: 'lesson', grab: hasFinePointer() });
		},
		mobile,
		stopDemo,
	});
	const lessonActiveRef = React.useRef(lessonActive);
	lessonActiveRef.current = lessonActive;
	// THE DEEP LINK — `/studio/?lesson=<id>`, what the site search's Learn rows open. The param is
	// read when the timer fires, not when the effect runs, so StrictMode's mount-unmount-mount cannot
	// strand it; it is removed only as the lesson starts, so a reload does not replay it. There is no
	// gesture here, so the lesson's first lines may be silent until the first tap unlocks audio
	// (use-studio-lesson.ts §THE VOICE); the captions carry them.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per page load, by design; startLesson is stable.
	React.useEffect(() => {
		const t = window.setTimeout(() => {
			const url = new URL(window.location.href);
			const id = url.searchParams.get('lesson');
			if (!id) return;
			url.searchParams.delete('lesson');
			window.history.replaceState(window.history.state, '', url);
			if (LESSONS.some((l) => l.id === id)) startLesson(id);
		}, 600);
		return () => window.clearTimeout(t);
	}, []);
	// FIRST-OPEN OFFERS — a panel that has a lesson offers it the first time it opens, once ever
	// (lessons/progress.ts), and never while a lesson or tour is running or once the lesson is done.
	// Only panels whose lesson copes with the panel already being open: Coach and Slide settings.
	// An OPENING, not a state: a panel restored open on load was not just opened by anyone, so the
	// first render only records where each panel stands.
	// An offer is about its panel, so it closes with it: Coach's offer used to stay up after the person moved on to Chat.
	const slideSettingsOpen = activeSettings === 'slide';
	const wasOpen = React.useRef<Record<string, boolean> | null>(null);
	const offerShown = React.useRef<Record<string, [NoticeHandle, number]>>({});
	React.useEffect(() => {
		const offers: [boolean, string, string, string][] = [
			[coachOpen, 'coach', 'coach', 'New to Coach? A short lesson shows you around.'],
			[slideSettingsOpen, 'slide-settings', 'speaker-notes', 'Slide settings hold your speaker notes. Want a short lesson?'],
		];
		const before = wasOpen.current;
		wasOpen.current = Object.fromEntries(offers.map(([open, panel]) => [panel, open]));
		if (!before) return;
		for (const [open, panel, lesson, message] of offers) {
			const shown = offerShown.current[panel];
			if (!open && shown) {
				dismissActionNotice(...shown);
				delete offerShown.current[panel];
			}
			if (!open || before[panel] || lessonActive || demoActive || wasOffered(panel) || doneLessons().has(lesson)) continue;
			markOffered(panel);
			const handle = notifyAction(message, { label: 'Show me', onClick: () => startLesson(lesson) });
			offerShown.current[panel] = [handle, actionRaise()];
		}
	}, [coachOpen, slideSettingsOpen, lessonActive, demoActive, startLesson]);
	// Search is where lessons are found, so opening it fetches the lesson voice. Ready by the pick,
	// the narrator is built inside that click and iOS lets it play (use-studio-lesson.ts §THE VOICE).
	useGateChange(cmdGate, (open) => { if (open) warmLessons(); });
	// ── First-run welcome (2026-10-20-first-run-onboarding.md) ─────────────
	// A first-time visitor on the production site gets the start card once, a moment after the Studio
	// settles. It is the click that unlocks audio and the place to test sound before anything speaks.
	// The voice module is fetched when the card opens, so the Start click can build its narrator
	// synchronously inside the gesture.
	type TourVoice = typeof import('./tours/tour-voice');
	const tourVoiceRef = React.useRef<TourVoice | null>(null);
	const loadTourVoice = React.useCallback(() => import('./tours/tour-voice').then((m) => (tourVoiceRef.current = m)), []);
	// Once per page load, by design: the effect reads only refs and a state setter.
	React.useEffect(() => {
		let t = 0;
		const show = () => {
			if (demoActiveRef.current || lessonActiveRef.current) return;
			// Not over Present, a menu or a sheet, or over an early press that is still waiting: the card comes when that is over.
			if (presentOpenRef.current || window.__studioEarly?.name || document.querySelector('[data-state="open"]:is([role="dialog"],[role="menu"])')) { t = window.setTimeout(show, 500); return; }
			if (shouldAutoWelcome({ toursOn: toursEnabled(), search: window.location.search, toursStamp: document.documentElement.dataset.tours, automated: navigator.webdriver })) setWelcomeMode('start');
		};
		t = window.setTimeout(show, 2500);
		return () => window.clearTimeout(t);
	}, []);
	const closeWelcome = React.useCallback(() => {
		markWelcomed();
		setWelcomeMode(null);
	}, []);
	const startWelcomeTour = React.useCallback(
		(sound: boolean) => {
			// Inside the click: build the narrator now so audio is unlocked by this very gesture.
			if (sound) tourVoiceRef.current?.prepareTourVoice();
			closeWelcome();
			startDemo('welcome', { sound });
		},
		[closeWelcome, startDemo],
	);
	const testWelcomeSound = React.useCallback(async () => (await (tourVoiceRef.current ?? loadTourVoice())).testTourSound(), [loadTourVoice]);
	// The end card for the tour that just ended: its heading, and the tour after it (none = the lessons).
	const tourAfter = nextTour(endTour, desktopDocks);
	const endCard = React.useMemo(() => ({ title: tourMeta(endTour).endTitle ?? 'That’s the tour', next: tourAfter }), [endTour, tourAfter]);
	// Both cards preload the voice and the clip list of the tour they start: Start and Next build the narrator inside their
	// click, and the first line has its voice at once.
	React.useEffect(() => {
		if (welcomeMode) loadTourVoice().then((m) => (welcomeMode === 'start' ? m.warmTourVoice() : tourAfter && m.warmTourVoice(tourAfter.dir))).catch(() => {});
	}, [welcomeMode, tourAfter, loadTourVoice]);
	const startNextTour = React.useCallback(() => {
		if (!tourAfter) return;
		// Inside the click: build the narrator for the next tour's folder now, so this gesture unlocks audio.
		tourVoiceRef.current?.prepareTourVoice(tourAfter.dir);
		startDemo(tourAfter.id);
	}, [tourAfter, startDemo]);
	const openLessonsAfterTour = React.useCallback(() => {
		const done = doneLessons();
		const next = LESSONS.find((l) => !done.has(l.id)) ?? LESSONS[0];
		if (next) startLesson(next.id);
	}, [startLesson]);
	React.useEffect(() => {
		if (lessonActive) setChromeCollapsed(false);
	}, [lessonActive]);

	// ── Resizable/collapsible editor|preview split (2026-07-02 decision) ─────
	// Active on every non-mobile Compose branch (desktop, tablet, focus) — on
	// mobile the Edit/Preview pane swap owns visibility, and in Foundry the
	// Compose grid isn't rendered; state is retained across both.
	const splitUsable = !mobile && view === 'compose';
	// What docks beside the panes, each said once for the list of panel ids below and for the markup. On a phone they are all sheets, and
	// one turned sideways is as wide as a small tablet, so the width alone can't say it.
	const tabletDocks = bp === 'tablet' && !mobile;
	const craftDocks = desktopDocks && effectiveStop === 'craft';
	const settingsDocked = craftDocks && inspectorOpen;
	const assistantDocked = craftDocks && assistantOpen;
	const tabletInspectorDocked = tabletDocks && effectiveStop === 'craft' && inspectorOpen;
	dockedPaneRef.current = (pane) => desktopDocks || (tabletDocks && effectiveStop === 'craft' && isSettingsPane(pane));
	// What lies BEHIND every phone panel, named for its back chevron. Two answers, because
	// the header and the ⋯ menu render in BOTH views — a flat "Deck" would be a lie inside
	// Foundry, which is the same class of mistake as the "‹ Studio" this replaces.
	const hostLabel = view === 'foundry' ? 'Foundry' : view === 'article' ? 'Reading view' : 'Deck';
	// react-resizable-panels split state via the shared hook (2026-07-19 migration).
	// Same surface the hand-rolled useSplit had ({ collapsed, dragging, expand,
	// collapse, reset }) so the ~20 downstream call sites are unchanged. The single-
	// slide preview scales via a cheap outer CSS transform (scaleFrame); the preview is
	// IN-FLOW in its pane, so it follows the divider THROUGH the drag natively — like the
	// Playground's in-flow iframe. It deliberately does NOT suspend scaleFrame for
	// the drag's duration: the old suspend (from the retired fixed-host era) froze it
	// so the slide overhung the shrinking neighbor pane (the "bleed"). One transform
	// write on one host per frame is negligible; onDragEnd runs one authoritative refit
	// as a belt-and-suspenders snap.
	// The panels the group is ABOUT TO RENDER — in the same order and under the same
	// conditions as the JSX below, which is why this sits beside the hook rather than being
	// inferred from it. Two things read it, and they are why it is a list of real ids now
	// rather than the hand-spelled 'SAEPT' key it used to be:
	//   · it IS the persistence bucket, so each configuration (Coach open, Library open
	//     wider, Settings docked, bare Write, tablet Inspector) keeps its own remembered
	//     widths — Library carries its own id because it docks wider than Coach/Lenses;
	//   · the hook hands it to the library as the group's starting layout, which it can only
	//     do if it knows the ids BEFORE the group mounts (#1523). Passed as
	//     `clientOnlyPanelIds` because that seed is only safe on an island that never
	//     server-renders — this one is `client:only` (studio.astro). The Playground, which
	//     hydrates, deliberately does not pass it (#1553).
	// `splitConfigKey` is DERIVED from this list, and the list and the markup read the same names, so they cannot drift. A panel added to
	// the render and not to this list is worse than a missed restore: `configKey` would not change either, so the restore effect never
	// re-runs on that toggle, and the seed can render another config's saved share (the library rejects an incomplete `defaultLayout`
	// in its init path but not in `getPanelStyles`).
	const splitPanelIds = [
		...(settingsDocked ? ['studio-settings'] : []),
		...(assistantDocked ? [libraryOpen ? 'studio-library' : 'studio-assistant'] : []),
		...STUDIO_SPLIT_PANEL_IDS,
		...(tabletInspectorDocked ? ['studio-tablet-inspector'] : []),
	];
	const splitConfigKey = splitPanelIds.join(',');
	const split = useResizableSplit({
		storageKey: STUDIO_SPLIT_KEY,
		active: splitUsable,
		// The complement of the shell's `defaultPreviewFrac`, derived rather than restated: the
		// two must sum to 100, and a designer re-tuning the default split will find one file.
		defaultRatio: 100 - PREVIEW_CHROME.defaultPreviewFrac * 100,
		configKey: splitConfigKey,
		clientOnlyPanelIds: splitPanelIds,
		// The editor is folded because the docks leave it no room; opening it means giving one up.
		onFoldedExpand: () => {
			if (desktop && assistantOpen) setActiveAssistant(null);
			else setInspectorOpen(false);
		},
		// A panel set the person never dragged starts at the ideal layout for this group width,
		// not at whatever the library makes of mixed px + % defaults (dock-layout.ts).
		freshLayout: (ids) => {
			const w = mainEl?.getBoundingClientRect().width ?? 0;
			return idealDockLayout(w, ids, STUDIO_SPLIT_PANEL_IDS[0], STUDIO_SPLIT_PANEL_IDS[1]);
		},
		onCollapse: (side) => notify(side === 'b' ? 'Preview collapsed — rendering paused.' : 'Editor collapsed.'),
		// No onDragStart suspend — scaleFrame tracks the pane live (see above). One
		// authoritative refit of every live host on release covers any host that was
		// disconnected mid-drag.
		onDragEnd: () => suspendScaleObservers(false),
	});
	// Stable handle for callbacks defined above/below without dep churn (the
	// Playground's splitApiRef pattern).
	const splitApiRef = React.useRef(split);
	splitApiRef.current = split;
	// Whether the CURRENT layout is one the app can boot into — read by the preview-rect
	// persistence above at `pagehide` time. See the note there for why a docked panel or a
	// collapsed pane disqualifies the rect.
	// `effectiveStop === posture` is the third clause, and it is not optional: `quietened` (⌘.)
	// and `revealCraft` change the RENDERED stop without persisting it, so a session that ends
	// with either armed measures one stop and boots into another. Ending a Craft session with
	// quiet armed stored a Write-shaped rect that the next load replayed against Craft — the box
	// 29px off, through the replay path the shell trusts over compute.
	rectBootShapedRef.current = splitPanelIds.length === STUDIO_SPLIT_PANEL_IDS.length && effectiveStop === posture && !(splitUsable && split.collapsed);
	// Collapse via a header glyph (or a ⌘K command): if focus was inside the
	// now-inert pane it would drop to <body>; hand it to the always-visible rail.
	const collapseFromHeader = React.useCallback((side: SplitSide) => {
		splitApiRef.current.collapse(side);
		// Double rAF: the rail is display:none until React commits the collapse, so
		// one frame can beat the reveal and focus a hidden element (dropping focus to
		// <body>). Two frames clear the commit.
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				document.querySelector<HTMLButtonElement>(`[data-studio-split] [data-slot='split-rail'][data-side='${side}']`)?.focus();
			}),
		);
	}, []);

	// ── Mastro (AI) ───────────────────────────────────────────────────────
	const [hasSelection, setHasSelection] = React.useState(false);
	const [ai, setAi] = React.useState<MastroStatus>(seedStatus);
	const aiStatusWanted = useLatch(coachOpen || chatOpen || hasSelection);
	const [refineBusy, setRefineBusy] = React.useState(false);
	// Deck-wide deterministic findings (the real lint-core list the editor underlines)
	// — surfaced in the Coach panel so each can be fixed with AI. A proposed fix is a
	// reviewable diff keyed by finding; nothing applies until the author clicks Apply.
	const [findings, setFindings] = React.useState<Finding[]>([]);
	// The slide whose measured photo finding the Coach shows (set where the photo verdict is read, below), so "Fix all" drafts
	// the set the panel shows.
	const photoSlideRef = React.useRef<number | null>(null);
	// The REAL engine deck assessment (scorecard + lint/review findings), replacing the
	// toy lint.ts scoreDeck. `hasContent` false → a blank deck shows a placeholder, never
	// a fabricated grade (K1). Populated by the debounced effect below.
	const [scorecard, setScorecard] = React.useState<DeckScorecard | null>(null);
	// The Coach's profile control. `null` = let the deck decide (its own `profile:` front
	// matter, then inference, then the lenient fallback). Session-only and deliberately
	// NOT written into the deck: an override is a "what would this look like as…" lens,
	// and silently rewriting the author's front matter from a dropdown is not that.
	const [profileOverride, setProfileOverride] = React.useState<string | null>(null);
	// What the Style lens resolves to with no override — resolveProfile's rule in
	// lib/authoring/deck-profiles.js: a valid declared `profile:`, else the default, which is
	// DECK_PROFILE_CHOICES' first entry (pinned by studio.coach-profile.test.tsx).
	// Read here rather than imported: that module rides in the lazily loaded lint core.
	const declaredProfileKey = (getFrontMatterName(source, 'profile') || '').toLowerCase();
	const declaredProfile = DECK_PROFILE_CHOICES.find(([key]) => key === declaredProfileKey);
	const autoProfile = declaredProfile ? { label: declaredProfile[1], origin: 'declared' } : { label: DECK_PROFILE_CHOICES[0][1], origin: 'default' };
	// Each plugin's own check over its fences in this deck (a diagram's parse). `null` until the checks have run for this
	// deck; a plugin with no entry gave no answer, DISTINCT from an entry with no diagnostics, which is the positive
	// statement "every fence passes". The chat grounds on that difference: an empty list lets it say the diagrams are
	// fine, no entry leaves it silent rather than guessing. See plugin-checks.ts.
	const [pluginCheckResults, setPluginCheckResults] = React.useState<PluginCheck[] | null>(null);
	const [deckHasContent, setDeckHasContent] = React.useState(false);
	const [assessing, setAssessing] = React.useState(true);
	// The active deterministic Coach chip result card (one open at a time). No model.
	const [coachCard, setCoachCard] = React.useState<{ id: string; card: CoachCard } | null>(null);
	const [talkMinutes, setTalkMinutes] = React.useState<number | null>(null);
	// Bumped by anything that supersedes an in-flight chip answer — another chip, the toggle,
	// Close. `theAsk`, `structureCheck` and `pacing(src, minutes)` all await a lazily-imported
	// chunk, so a click stays in flight long enough for the user to act again.
	const chipRunRef = React.useRef(0);
	// Per-finding fix lifecycle, keyed by finding IDENTITY (findingKeys) — not list index.
	// Keying by identity is what lets an open/in-flight fix SURVIVE a re-lint: editing
	// another slide re-runs the assessment, but a finding that persists keeps its fix
	// state ("if I'm on Fix, I stay on Fix"). A pruning effect drops entries whose finding
	// no longer exists. `fixAll` is the batch draft (never a blind apply-all).
	const [fixStates, setFixStates] = React.useState<Record<string, FindingFixState>>({});
	const [fixingAll, setFixingAll] = React.useState(false);
	// Live cycling-step timers for in-flight fixes (one per finding key), cleared on
	// resolve / discard / unmount so a settled pill never keeps ticking.
	const fixTimersRef = React.useRef<Record<string, ReturnType<typeof setInterval>>>({});
	// The last card order captured while NO fix was active — the frozen order to hold to
	// while a fix IS active, so the reviewed card never jumps under a re-rank (trio Munger #5).
	const frozenOrderRef = React.useRef<string[]>([]);
	const stopFixTimer = React.useCallback((key: string) => {
		const t = fixTimersRef.current[key];
		if (t) {
			clearInterval(t);
			delete fixTimersRef.current[key];
		}
	}, []);
	React.useEffect(() => () => { for (const t of Object.values(fixTimersRef.current)) clearInterval(t); }, []);
	// A finished OpenRouter sign-in: on the web, the return from the OAuth redirect (?code=) on
	// load; in the desktop app, the sign-in window's result (mastro.ts AUTH_RESULT_EVENT, by its
	// string so this listener does not pull mastro into the startup bundle). Both answer alike.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on load, which is when the sign-in returns; setActiveAssistant is stable.
	React.useEffect(() => {
		const answer = (r: { status: string; note?: string; retry?: string } | undefined) => {
			if (r?.status === 'connected') {
				notify('OpenRouter connected — Mastro can now edit your deck.');
				// A message was waiting for this connection: reopen the chat, which answers it (the answer-after-connect mark in studio-store.ts).
				if (hasAnswerAfterConnect(deckIdRef.current)) setActiveAssistant('chat');
			}
			// A failed return used to say nothing, so Connect looked like it did nothing.
			else if (r?.status === 'failed')
				notifyAction(r.note ?? 'OpenRouter did not connect.', {
					label: r.retry === 'reload' ? 'Reload' : 'Try again',
					onClick: () => {
						if (r.retry === 'reload') location.reload();
						else Mastro().then((m) => m.connectOpenRouter()).catch(() => notify('Could not start the OpenRouter connect flow — try Settings.', { tone: 'error' }));
					},
				});
		};
		const onDesktopResult = (e: Event) => answer((e as CustomEvent).detail);
		window.addEventListener('feybon:openrouter-auth', onDesktopResult);
		// Only a return from the redirect carries a result; any other load skips the model layer entirely.
		if (/[?&](?:code|error)=/.test(window.location.search)) Mastro().then((m) => m.resumePendingAuth()).then(answer);
		return () => window.removeEventListener('feybon:openrouter-auth', onDesktopResult);
	}, []);
	// Storage durability — three quiet moves on boot. (1) Ask the browser to mark
	// this origin's storage persistent, and read its answer (storage-durability.ts):
	// a refusal offers a backup once ever, but only to someone with decks of their
	// own here; a first visit has nothing to lose yet. (2) The EARNED backup nudge:
	// only when real unbacked-up work exists, at most once per 14 days
	// (shouldNudgeBackup) — ownership framing, a plain toast, never a modal. Tiers +
	// copy: engineering/decisions/2026-07-02-workspace-backup.md.
	React.useEffect(() => {
		// Loaded here, not imported: it is off the startup bundle (docs/route-budget.json, studio eagerJsGz).
		// Words of their own: a new deck stores '' (not null), and an empty deck is nothing to lose yet.
		const warn = loadDeckList().some((d) => !!loadSource(d.id)?.trim());
		void import('./storage-durability').then((m) => m.askToKeepStorage({ warn })).catch(() => {});
		// (3) Library photos and videos move into the storage vault once, behind one automatic backup, or back out
		// on the undo path (media-vault-move.ts `settleMediaStorage`). Off the boot path: it waits for an idle moment, and every photo still reads
		// from where it is until its own move lands, so nothing on screen waits for it.
		// (4) Then deck text (vault slice 3, deck-vault-move.ts `settleStorage` runs both), under the same lock: the shelf reads
		// the vault first, then any deck still in localStorage moves in.
		const move = () => void import('./deck-vault-move').then((m) => m.settleStorage()).catch(() => {});
		const ric = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
		if (typeof ric === 'function') ric(move, { timeout: 5000 });
		else setTimeout(move, 0);
		const now = Date.now();
		if (shouldNudgeBackup(now)) {
			markBackupNudged(now);
			const edited = loadDeckList().filter((d) => loadSource(d.id) != null).length;
			// With Drive connected the decks are in Drive too, so "only in this browser" would be false (§9.1). Loaded here,
			// on the rare nudge, so the eager bundle carries none of it (check:route-budget).
			void import('./storage-copy').then(({ backupNudgeLine }) => {
				const line = backupNudgeLine(edited);
				if (line) notifyAction(line, { label: 'Back up', onClick: () => setWorkspaceOpen(true) });
			});
		}
	}, [setWorkspaceOpen]);
	// The browser refused to keep this site's storage (storage-durability.ts): say what that means, in words a
	// person can act on, with the backup one tap away in Workspace → General. Cancelling the event marks it told,
	// once ever. Not over an open dialog, where a toast sits above the dialog and takes its button's clicks: left
	// uncancelled, the next boot tries again.
	React.useEffect(() => {
		const onRefused = (e: Event) => {
			if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
			e.preventDefault();
			notifyAction('This browser may clear your decks when space runs low.', {
				duration: DEGRADED_TOAST_MS,
				label: 'Back up',
				onClick: () => setWorkspaceOpen(true),
			});
		};
		window.addEventListener(STORAGE_REFUSED_EVENT, onRefused);
		return () => window.removeEventListener(STORAGE_REFUSED_EVENT, onRefused);
	}, [setWorkspaceOpen]);
	// NOTE: the standalone "Rewrite lead" AI action (runMastroAction) was removed with
	// the Coach reframe — the deterministic chips + per-finding AI fix + the chat now cover
	// deck edits, so a single static rewrite chip is redundant (succession doc §2, P2a).

	// Refine the editor SELECTION with the model (Polish/Formalize/Elaborate/
	// Shorten). Checkpoints the pre-edit deck, applies the rewrite as one undoable
	// editor transaction, and degrades honestly with no model / at the budget cap.
	const refine = async (action: RefineActionId, label: string) => {
		if (refineBusy) return;
		// Either editor: Source rewrites Markdown, Compose plain text inside one block (ComposeView `refinableRange`).
		const target = editorRef.current ?? composeRef.current;
		const sel = target?.getSelection();
		if (!target || !sel || sel.empty || !sel.text.trim()) {
			notify('Select some text in the editor to refine first.');
			return;
		}
		setRefineBusy(true);
		notify(`${label}…`);
		try {
			const out = await (await Mastro()).refineSelection(action, sel.text, deckOutputLang(source));
			if (out.status === 'offline') {
				notify('Connect a model in Settings › Models to refine a selection.');
				setWorkspaceOpen(true);
			} else if (out.status === 'blocked') {
				notify(out.note);
				setWorkspaceOpen(true);
			} else if (out.status === 'nochange') {
				notify('No change — the selection already reads well.');
			} else {
				setCheckpoints(saveCheckpoint(deck.id, source, `Before ${label}`, Date.now()));
				// False when the selection moved while the model answered: say so rather than claim it applied.
				// Both editors hand their change to the shell as they dispatch, so the text after is known here, and the
				// toast carries Undo (design/editorial.md §Studio buttons that commit).
				const before = sourceRef.current;
				if (target.replaceSelection(out.text, `AI: ${label}`) === false) notify('The selection moved, so nothing was replaced.');
				else if (sourceRef.current !== before) showUndo(`${label} applied.`);
				else notify(`${label} applied. ⌘Z undoes it.`);
			}
		} catch {
			notify(`${label} failed — try again.`, { tone: 'error' });
		} finally {
			setRefineBusy(false);
		}
	};

	// Recompute the deck-wide findings list whenever the source (or the known-name
	// set) changes — only when inline validation is on, mirroring the editor. The
	// lazy lint bundle loads once; a stale async result is dropped on unmount/change.
	// The zip plugins' names, which the assessment's lint reads from a shared array: re-assess when they change.
	const lintPluginsVersion = React.useSyncExternalStore(subscribeExternalPlugins, externalPluginsVersion, externalPluginsVersion);
	// Debounced 400ms (matching the autosave effect above) — the full lint-core
	// pass runs the SAME deterministic scan CodeMirror's own linter already does
	// (Editor.tsx, debounced 750ms by @codemirror/lint's default), so an
	// undebounced copy here duplicated that work on every keystroke.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `lintPluginsVersion` is read by the lint through a shared array, not by this body: it is the signal to re-assess.
	React.useEffect(() => {
		let live = true;
		setAssessing(true);
		// The first assessment waits for the first slide: it loads the lint core (256 KB), which ran before the slide
		// on a phone (Studio performance audit, PR #2868). After that the promise is settled and costs nothing.
		const id = setTimeout(() => {
			firstSlideShown
				.then(() => (live ? Promise.all([coachCore(), findingCardPanel.load()]).then(([c]) => c.assessDeck(source, lintVocab, components, lintLocalNames, savedFinishLintNames, profileOverride ?? undefined, editorPalettes)) : null))
				.then((a: CoachAssessment | null) => {
				if (!a || !live) return;
				setScorecard(a.scorecard);
				setDeckHasContent(a.hasContent);
				setFindings(a.findings);
				setAssessing(false);
				// The length of the text this assessment answered for, on the root (as the editor stamps its lint pass,
				// `data-linted-chars`), so a test can wait for THIS text's assessment instead of racing it: on a deck of
				// phone photos one pass holds Firefox's main thread for seconds. Read by no app code. Length only, so it tells
				// apart texts of different lengths only (see the editor's note).
				rootRef.current?.setAttribute('data-assessed-chars', String(source.length));
			});
		}, 400);
		return () => {
			live = false;
			clearTimeout(id);
		};
	}, [source, lintVocab, components, lintLocalNames, savedFinishLintNames, profileOverride, editorPalettes, lintPluginsVersion]);
	// Each plugin's own verdict on its fences in this deck (`contributes.check`: a diagram's parse), for the chat's
	// grounding: the answer to the question Mastro used to fabricate. Keyed on the CHECKED FENCES' TEXT rather than the
	// source, so editing prose around a diagram doesn't re-check it; a deck with no checked fence draws nothing. A check
	// that needs its library draws in the sandboxed preview frame; the page loads none. Debounced past the assessment so
	// a burst of typing settles first. A plugin whose check cannot answer has no entry, never a guess.
	const checkSignature = React.useMemo(() => checkedBlocks(source).map((d) => `${d.plugin}\u0001${d.code}`).join('\u0000'), [source]);
	React.useEffect(() => {
		let live = true;
		// UNKNOWN until this round answers. Without the reset, the previous deck's verdict —
		// or the pre-edit one, across the 900ms debounce — kept grounding the prompt as
		// current fact. A deck with no diagrams is also `null`: there is nothing to report,
		// and "every diagram parses cleanly" over a deck with none is a vacuous claim that
		// invites the model to discuss diagrams that don't exist.
		setPluginCheckResults(null);
		if (!checkSignature) return;
		// This browser draws diagrams, so the idle warm-up keeps the Mermaid bundle cached for it.
		try {
			localStorage.setItem(DIAGRAMS_USED_KEY, '1');
		} catch {}
		// Read the deck through the ref, so the DIAGRAM TEXT is the only trigger — depending
		// on `source` would re-parse on every prose keystroke for no change in the answer.
		const id = setTimeout(() => {
			// On demand: the parse half (and its library loader) is not startup JavaScript.
			import('./plugin-checks-run')
				.then((m) => m.pluginChecks(checkedBlocks(sourceRef.current), () => !live))
				.then((results) => {
					if (live) setPluginCheckResults(results);
				})
				.catch(() => {
					if (live) setPluginCheckResults(null);
				});
		}, 3000);
		return () => {
			live = false;
			clearTimeout(id);
		};
	}, [checkSignature]);
	// Disambiguated, STABLE per-finding keys (finding object → key). Content-based so a
	// fix survives a re-lint; an occurrence ordinal keeps two IDENTICAL findings (e.g. a
	// repeated `_class` token → two same unknown-class findings) from colliding onto one
	// card / one fix state — the old index-free key silently merged them (trio red-team #2).
	const findingKeys = React.useMemo(() => {
		const seen = new Map<string, number>();
		const map = new Map<Finding, string>();
		for (const f of findings) {
			const base = `${f.slide ?? 0}:${f.rule}:${f.message}`;
			const n = seen.get(base) ?? 0;
			seen.set(base, n + 1);
			map.set(f, n === 0 ? base : `${base}#${n}`);
		}
		return map;
	}, [findings]);
	// The handlers from here to `applyAll`, and `refine` above, are not `useCallback`: nothing memoized receives them, and a
	// remembered callback keeps the whole render that made it. Two that change at different moments (the text on a keystroke,
	// the findings when lint lands) each kept the render holding the other's last version, so every past render stayed in
	// memory: 0.6 MB for each edit on a large deck (#4609). `discardFix` never changes, so it holds only the first.
	const keyFor = (f: Finding): string => findingKeys.get(f) ?? `${f.slide ?? 0}:${f.rule}:${f.message}`;
	// Re-lint housekeeping. A fix keyed by finding identity SURVIVES a re-lint — the
	// "stay on Fix" contract — so we don't nuke the map; we only PRUNE entries whose
	// finding no longer exists (resolved / edited away) so a stale diff can't linger. Timer
	// clears are hoisted OUT of the reducer, which stays pure (trio red-team smell). The
	// deterministic quick-read card is transient, so it still clears.
	React.useEffect(() => {
		const live = new Set(findingKeys.values());
		for (const k of Object.keys(fixTimersRef.current)) if (!live.has(k)) stopFixTimer(k);
		setFixStates((m) => {
			const drop = Object.keys(m).filter((k) => !live.has(k));
			if (!drop.length) return m;
			const next = { ...m };
			for (const k of drop) delete next[k];
			return next;
		});
		// Only the findings-DERIVED cards go stale here. This clear used to be unconditional,
		// and because `findings` is a fresh array out of every assessment round, the round that
		// lands ~400ms after any deck change wiped whatever quick read the author had opened in
		// the meantime — including the three cards that round says nothing about. In the jsdom
		// suite the settling round landed 25-30ms before the "Structure" chip click and the card
		// was gone before the assertion could see it (#1831); in the Studio it is an author
		// clicking a chip inside the debounce window and watching the card vanish unprompted.
		setCoachCard((c) => (c && FINDINGS_DERIVED_CHIPS.has(c.id) ? null : c));
	}, [findingKeys, stopFixTimer]);

	// …and the deck moving is what makes ANY quick read stale, so that clear keys on `source`.
	// `source` changes synchronously with the edit, where the findings round trails it by the
	// 400ms debounce — so the card now also clears when the author expects it to, not a beat
	// later, and a chip clicked AFTER the edit is no longer canceled by that edit's round.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `source` is the staleness signal; the setter is stable.
	React.useEffect(() => {
		setCoachCard(null);
	}, [source]);

	// Draft an AI fix for ONE finding, showing progress IN the pill (no toast) and leaving
	// a reviewable diff — nothing applies until Apply. The pill cycles through the fix
	// pipeline's stages (read → draft → diff) while the request is in flight; on resolve it
	// splits into Apply / Discard. `srcAt` pins the batch draft (fixAll) to ONE source
	// snapshot; `key` is the caller's disambiguated finding key.
	const draftFix = async (finding: Finding, key: string, srcAt?: string): Promise<boolean> => {
		const src = srcAt ?? source;
		if (fixStates[key]?.phase === 'working') return false;
		// (The old K3 guard that disabled the fix when a `---` sat inside a code fence is
		// gone — the slide splitter is fence-aware now, so the fix targets correctly, and
		// applyEdit refuses a model body that smuggles a top-level `---`.)
		const steps = [finding.slide ? `Reading slide ${finding.slide}…` : 'Reading the deck…', 'Drafting a tighter pass…', 'Preparing the diff…'];
		let si = 0;
		setFixStates((m) => ({ ...m, [key]: { phase: 'working', step: steps[0] } }));
		stopFixTimer(key);
		fixTimersRef.current[key] = setInterval(() => {
			si = Math.min(si + 1, steps.length - 1);
			setFixStates((m) => (m[key]?.phase === 'working' ? { ...m, [key]: { phase: 'working', step: steps[si] } } : m));
		}, 650);
		const clear = () =>
			setFixStates((m) => {
				if (!(key in m)) return m;
				const { [key]: _drop, ...rest } = m;
				return rest;
			});
		try {
			const out = await (await Mastro()).requestFindingFix(src, finding, components);
			stopFixTimer(key);
			if (out.status === 'offline') {
				notify('Connect a model in Settings › Models to fix a finding.');
				setWorkspaceOpen(true);
				clear();
			} else if (out.status === 'blocked') {
				notify(out.note);
				setWorkspaceOpen(true);
				clear();
			} else if (out.status === 'nochange') {
				notify('The model had no rewrite to propose for this one.');
				clear();
			} else {
				// Land the proposal ONLY if this fix is still tracked. A re-lint during the
				// request may have pruned the finding; writing here unconditionally would
				// resurrect a PHANTOM proposal (inflates Apply-all, risks a wrong-slide
				// apply). Guard the write like clear() does (trio red-team #1).
				// Capture the slide content AT PROPOSAL TIME so Apply can detect a change
				// under it (K4), independent of what the model reports as `before`. Only a finding on a slide gets a draft
				// (ai/mastro-fix.js `requestSlideFix`).
				const slide = finding.slide as number;
				setFixStates((m) => (key in m ? { ...m, [key]: { phase: 'proposed', slide, proposedSlice: sliceSlide(src, slide), before: out.before, after: out.after, edit: out.edit } } : m));
				return true;
			}
		} catch {
			stopFixTimer(key);
			notify('Fix failed — try again.', { tone: 'error' });
			clear();
		}
		return false;
	};
	const fixFinding = (finding: Finding, key: string) => void draftFix(finding, key);
	const discardFix = React.useCallback(
		(key: string) => {
			stopFixTimer(key);
			setFixStates((m) => {
				if (!(key in m)) return m;
				const { [key]: _drop, ...rest } = m;
				return rest;
			});
		},
		[stopFixTimer],
	);
	// Apply ONE reviewed fix by key — checkpoint first (reversible from History), splice
	// the edited slide back. K4 stale-body guard: if the target slide changed since the fix
	// was proposed, DON'T clobber — flip the card to a visible `stale` state so the panel
	// still shows it owing a re-draft, rather than silently dropping it (trio Munger #3).
	const applyFixKey = (key: string): boolean => {
		const st = fixStates[key];
		if (st?.phase !== 'proposed') return false;
		// The LATEST text, not the rendered `source`, which can trail typing in flight (setSourceFromEditor).
		const cur = sourceRef.current;
		const edit = fixFor(cur, st, slideNow);
		if (!edit) {
			notify(`Slide ${st.slide} changed since this fix was drafted.`);
			setFixStates((m) => (key in m ? { ...m, [key]: { phase: 'stale', slide: st.slide } } : m));
			return false;
		}
		// applyDeckEdit REFUSES a malformed rewrite (a body that would split the slide —
		// a top-level `---` or an unclosed fence) by returning the source unchanged. Detect
		// that no-op and tell the truth instead of banking a phantom checkpoint and claiming
		// "Fix applied" over a deck that didn't change (trio red team / Munger). Leave the
		// proposal up so the author can Discard and re-draft.
		const next = applyDeckEdit(cur, edit);
		if (next === cur) {
			notify(`Couldn’t apply this rewrite: it would split slide ${st.slide}.`, { tone: 'error' });
			return false;
		}
		setCheckpoints(saveCheckpoint(deck.id, cur, 'Before AI fix', Date.now()));
		setSource(next, { label: `AI fix: slide ${st.slide}`, origin: 'ai', on: cur });
		noteAiEdit(cur, next);
		discardFix(key);
		showUndo('Applied the fix.');
		return true;
	};
	// Draft fixes for EVERY draftable finding (idle OR previously-stale), serialized against
	// one source snapshot so slide numbers stay coherent — each lands as its own reviewable
	// proposal. Nothing applies (no blind apply-all): the author reviews, then Apply / Apply
	// all. The target set matches `batchFixable` (both skip proposed + working) — trio #4.
	const fixAll = async () => {
		if (fixingAll) return;
		const snap = source;
		// The same set the panel shows: a slide whose measured photo finding is up hides lint's thin-card finding (below).
		const targets = rankFindings(findings.filter((f) => !(f.rule === 'thin-card-no-ink' && f.slide === photoSlideRef.current)))
			.slice(0, 6)
			.filter((f) => {
				if (!f.slide) return false;
				const ph = fixStates[keyFor(f)]?.phase;
				return ph !== 'proposed' && ph !== 'working';
			});
		if (!targets.length) return;
		setFixingAll(true);
		try {
			for (const f of targets) await draftFix(f, keyFor(f), snap);
		} finally {
			setFixingAll(false);
		}
	};
	// Apply every reviewed proposal, one checkpoint for the batch. Applied slide-descending
	// (highest slide first) so earlier slide numbers stay valid as the deck shifts. A
	// proposal is SKIPPED when its slide changed under it — either the user edited it, or an
	// EARLIER fix in this same batch already rewrote that slide (two whole-slide rewrites for
	// one slide can't compose). Skipped ones don't vanish: they flip to a visible `stale`
	// card so the panel still shows what it couldn't apply (trio Munger #3 / red-team #3).
	const applyAll = () => {
		const proposed = Object.entries(fixStates)
			.filter(([, v]) => v.phase === 'proposed')
			.map(([k, v]) => ({ key: k, st: v as ProposedFix }))
			.sort((a, b) => b.st.slide - a.st.slide);
		if (!proposed.length) return;
		// The LATEST text, not the rendered `source`, which can trail typing in flight (setSourceFromEditor).
		const cur = sourceRef.current;
		setCheckpoints(saveCheckpoint(deck.id, cur, 'Before AI fixes', Date.now()));
		const { next, applied, stale } = applyProposals(cur, proposed, slideNow);
		for (const key of applied) discardFix(key);
		if (applied.length) {
			setSource(next, { label: `Fix all (${applied.length})`, origin: 'ai', on: cur });
			noteAiEdit(cur, next);
		}
		if (stale.length) setFixStates((m) => { const n = { ...m }; for (const { key, slide } of stale) if (n[key]) n[key] = { phase: 'stale', slide }; return n; });
		notify(applied.length ? `${applied.length} fix${applied.length > 1 ? 'es' : ''} applied${stale.length ? ` · ${stale.length} need a re-draft (slide changed)` : ''} — undo from History.` : 'None applied: those slides changed since they were drafted.');
	};

	// ⌘K (command palette), ⌘. (toggle the quiet overlay), Esc (clear it). Radix
	// popovers/sheets/dialogs handle Escape first and stop its propagation, so `Esc`
	// only reaches here — and only clears `quietened` — when nothing is open. Neither
	// key ever writes the persisted `posture`: quieting the noise for a moment must
	// not mutate a user's saved home (2026-07-17-studio-persona-dial.md, rule R2/R3).
	React.useEffect(() => {
		const dropReveal = () => {
			if (revealCraftRef.current || revealAskedRef.current) { setActiveAssistant(null); setActiveSettings(null); }
			revealAskedRef.current = false;
			setRevealCraft(false);
		};
		// Escape closes a pane that is a sheet. One that was asked for and has not rendered yet cannot hear the key itself, so
		// Escape drops it here, also when its button's tip used the key: once open the sheet lies above that. A docked pane
		// stays, as it does once it is open.
		const dropAskedSheet = () => {
			const docked = dockedPaneRef.current;
			if (paneAskedRef.current) setActivePane((p) => (docked(p) ? p : null));
		};
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				setCmdOpen((v) => !v);
			} else if ((e.metaKey || e.ctrlKey) && e.key === ',' && !e.shiftKey && !e.altKey && !presentOpenRef.current) {
				// ⌘, opens Settings, the platform's own chord for an app's settings (macOS HIG; VS Code, Chrome).
				e.preventDefault();
				setWorkspaceOpen(true);
			} else if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !presentOpenRef.current && !isTypingTarget(document.activeElement)) {
				// The one list of keyboard shortcuts (components/studio/strip-actions/shortcuts.tsx). Never from a text field, where "?" is a letter.
				e.preventDefault();
				setShortcutsOpen(true);
			} else if ((e.metaKey || e.ctrlKey) && e.key === '.') {
				e.preventDefault();
				// Not while Foundry is up — a full-screen surface with no compose body
				// behind it. Toggling quiet there would silently arm a state you never see
				// and desync the suspend/restore (M4 red-team finding 2).
				// ⌘. quiets to Write — the opposite of a Craft reveal, so drop any reveal first.
				// If we're dismissing a TRANSIENT reveal, close its summoned panel(s) too (see Esc).
				if (viewRef.current !== 'foundry') { dropReveal(); setQuietened((v) => !v); }
			} else if (e.key === 'Escape' && !e.defaultPrevented && closeFocusedPaneRef.current()) {
				// Esc inside a DOCKED pane closes that pane (2026-11-15-one-side-pane.md) and hands focus
				// back to the rail button that opens it. Only when focus is in the pane and not in a text
				// field: a popover or menu inside it handles its own Esc first (defaultPrevented), and Esc
				// in a field keeps its editing meaning. Everywhere else Esc keeps the meaning below.
				e.preventDefault();
			} else if (e.key === 'Escape') {
				// Esc clears either transient overlay (whichever is armed) back to the saved stop.
				// Dismissing a transient Craft REVEAL also closes the panel(s) it was summoned for:
				// a summon + Esc is one "never mind" episode, so the panel must not linger open-but-
				// hidden and pop back on the next Craft visit (adversarial-trio R4). A panel opened at
				// a PERSISTENT Craft stop (revealCraft already false) is untouched — its orthogonal
				// preservation across a Craft↔Write dip is the documented, intended behavior.
				if (viewRef.current !== 'foundry') { dropReveal(); setQuietened((v) => (v ? false : v)); }
				dropAskedSheet();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [setActiveAssistant, setActiveSettings, setWorkspaceOpen, setCmdOpen]);
	// Foundry is its own full-screen surface; never sit quietened OR craft-revealed
	// behind it, but SUSPEND-and-RESTORE either transient so exiting Foundry returns
	// you to the exact surface you left — not a posture you didn't choose (R5). Present
	// is an overlay (it doesn't swap the compose body), so it needs no such dance. A
	// summoned panel's open state persists across Foundry, so restoring the reveal
	// stays consistent with the panel the recede effect keys on.
	const suspendedQuietRef = React.useRef(false);
	const suspendedRevealRef = React.useRef(false);
	React.useEffect(() => {
		if (view === 'foundry') {
			suspendedQuietRef.current = quietenedRef.current;
			suspendedRevealRef.current = revealCraftRef.current;
			if (quietenedRef.current) setQuietened(false);
			if (revealCraftRef.current) setRevealCraft(false);
		} else {
			if (suspendedQuietRef.current) { suspendedQuietRef.current = false; setQuietened(true); }
			// Only re-reveal Craft if the summoned panel actually survived Foundry — a
			// breakpoint flip mid-Foundry can reset the panels, and restoring a reveal
			// with nothing open would flash Craft for one frame before the recede clears it.
			if (suspendedRevealRef.current) { suspendedRevealRef.current = false; if (panelsOpenRef.current) setRevealCraft(true); }
		}
	}, [view]);
	// Assistive-tech stop announcement. Held in state that starts EMPTY and updates
	// only on a real change (a React island mounts after load, so a pre-filled live
	// region can announce on some SR/browser pairs — M4 red-team finding 3), and never
	// while Foundry is up (its full-screen surface isn't a compose stop — finding 1).
	const [stopAnnounce, setStopAnnounce] = React.useState('');
	const announceMountRef = React.useRef(false);
	React.useEffect(() => {
		if (!announceMountRef.current) { announceMountRef.current = true; return; }
		// Every FULL-VIEW branch, not just Foundry: a posture announcement describes a compose
		// stop, and neither Foundry nor the Reading view is one. Naming the views that ARE the
		// deck, rather than excluding them one at a time, is what stops the next branch from
		// inheriting the bug — this one already did.
		if (view === 'compose') setStopAnnounce(POSTURE_ANNOUNCE[effectiveStop]);
	}, [effectiveStop, view]);

	// Track the document's light/dark mode reactively so exports + the preview
	// follow a mode flip while Studio is open (the topbar writes <html data-mode>).
	const [mode, setMode] = React.useState<string>(() => (typeof document !== 'undefined' ? (document.documentElement.getAttribute('data-mode') ?? 'light') : 'light'));
	// The live session's frozen look (set from the session below, where `live` exists), or null.
	const [sessionLook, setSessionLook] = React.useState<LiveLook | null>(null);
	React.useEffect(() => {
		const root = document.documentElement;
		const sync = () => setMode(root.getAttribute('data-mode') ?? 'light');
		sync();
		const obs = new MutationObserver(sync);
		obs.observe(root, { attributes: true, attributeFilter: ['data-mode'] });
		return () => obs.disconnect();
	}, []);

	// ── Deck theme independence ──────────────────────────────────────────────
	// The top-bar/Inspector palette picker is the WEBSITE theme — it tints the
	// Studio chrome and any deck that declares no `palette:` of its own. A deck that
	// DOES carry `palette:` front matter owns its palette: it renders in that theme
	// regardless of the website picker, and flipping the picker never restyles it.
	// Mode (light/dark) stays a shared axis, except an explicit deck-dark pin
	// (`color-mode:`, a `-dark` theme) wins over the site mode. resolveDeckTheme
	// (deck-theme.ts) is the one place that precedence lives; here we map its result
	// onto DeckPreview/Present's paletteOverride / extraTheme / modeOverride props.
	// In a live session the SESSION's look stands in for this browser's site palette and mode, so every
	// member renders the same deck the same way (2026-10-20-live-uniform-experience.md §5.1). The host
	// froze it when the session started; a null palette is a saved theme the host did not share. The
	// Studio's own chrome keeps this browser's palette: only the deck follows the session.
	// EXPORTS never follow the session: a member's PDF, PPTX or `.feybon` file renders as it would outside
	// the session (an export-bytes change is the owner's call, QUALITY BAR), so they read `ownPreview`.
	const look = sessionLook;
	const site = React.useMemo(() => ({ palette, mode, activeTheme, extraTheme }), [palette, mode, activeTheme, extraTheme]);
	const ownPreview = React.useMemo(() => resolvePreview(source, site, null, savedThemes), [source, site, savedThemes]);
	const preview = React.useMemo(() => (look || renderThemes !== savedThemes ? resolvePreview(source, site, look, renderThemes) : ownPreview), [source, site, ownPreview, look, renderThemes, savedThemes]);
	// The saved Library records this deck uses — its saved theme, its saved layouts and
	// its saved finishes — which a `.feybon` project carries along as package folders
	// (portable-packages §4). Built from the same derivations the preview uses, so the file
	// carries exactly what renders.
	const deckPackages = React.useMemo(() => {
		// Only a theme the deck NAMES: an un-themed deck previews in the site picker's theme,
		// which the file must not carry as if the deck depended on it.
		const named = getFrontMatter(source, 'palette');
		const themeName = named && ownPreview.extraTheme?.name === named ? named : undefined;
		const usedComps = new Set(usedLocalLayouts.map((c) => c.name));
		return {
			themes: themeName ? savedThemes.filter((t) => t.name === themeName) : [],
			components: localLayouts.filter((c) => usedComps.has(c.name)),
			finishes: ownUsedSavedFinishes,
		};
	}, [source, ownPreview.extraTheme, savedThemes, usedLocalLayouts, localLayouts, ownUsedSavedFinishes]);

	const slideNo = Math.min(activeSlide, viewSlides.length - 1) + 1;
	const goToSlideRef = React.useRef(goToSlide);
	goToSlideRef.current = goToSlide;
	// Whether the live preview is on screen. With it collapsed (or on a phone's Source tab) a
	// split slide's pages are invisible, so steps move whole slides.
	const previewShownRef = React.useRef(false);
	// THE one step, for every input verb and the ‹ › buttons. The hub pages through a split
	// slide's run first ("next" is the next PAGE until the run ends), then heading sections,
	// then slides, in the viewed order; "prev" enters a split slide on its LAST page, the way
	// paging back through the PDF does. A step into a slide whose render has not landed, on a
	// deck that can split, waits for that render rather than crossing it blind — inside the hub,
	// which a render report releases, rather than here on a 1.5 s clock.
	function stepDeck(action: string, opts: { focus?: boolean } = {}) {
		if (action !== 'next' && action !== 'prev' && action !== 'first' && action !== 'last') return; // an action this surface does not implement
		// The lens's slides go to the hub as IDS, read off the outline the lens was computed from: the hub may hold this
		// step until a render lands, and an id still names the same slide after an edit in between, where a position may not.
		const units = lensOutlineRef.current.units;
		const only = composeLens === 'full' ? null : viewChunksRef.current.flatMap((i) => (units[i] ? [units[i].id] : []));
		hub.step('keys', action, { only, pages: previewShownRef.current, grab: opts.focus ?? hasFinePointer() });
	}
	const stepDeckRef = React.useRef(stepDeck);
	stepDeckRef.current = stepDeck;
	const presentOpenRef = React.useRef(presentOpen);
	presentOpenRef.current = presentOpen;
	// The full-deck index of the slide currently in view (for handing off to Present).
	const activeFullIndex = viewChunks[viewIndex] ?? 0;

	// ── Live session (PROTOTYPE driver until Tavola lands — live/live-demo.ts) ──
	// The Live session (engineering/decisions/2026-10-06-studio-live-collaboration.md). People's
	// slides are FULL-deck indices; the navigator speaks the reader-lens view, so map between them.
	const goToFullSlide = (full: number) => {
		const v = viewChunks.indexOf(full);
		if (v >= 0) goToSlide(v, { origin: 'live' });
		else notify('That slide is hidden by the current reader view.');
	};
	// A slide link tapped in the preview (`#3`, the slide's page number, which is its section id): the deck moves there.
	// An id that names no slide number (a heading inside a slide) moves nothing; the preview holds one slide at a time.
	// The preview's link taps (link-press.ts) call it.
	const slideLinkRef = React.useRef<(id: string) => void>(() => {});
	slideLinkRef.current = (id: string) => {
		if (!/^\d+$/.test(id) || Number(id) < 1) return;
		const v = viewChunks.indexOf(Number(id) - 1);
		if (v >= 0) goToSlide(v, { focus: false });
	};
	// This browser's own records the deck uses, as a live session shares them (only what the host
	// shares ever leaves; §6 rule 6). Components travel by name only.
	// The same object while nothing in it changed: `deckPackages` is rebuilt on every keystroke, and the
	// session reads a new object as new records to check.
	const liveRecordsRef = React.useRef<LiveRecords>(NO_RECORDS);
	const liveRecords = React.useMemo<LiveRecords>(() => {
		const next: LiveRecords = { themes: deckPackages.themes.map((t) => ({ name: t.name, css: t.css })), finishes: deckPackages.finishes.map((f) => ({ name: f.name, label: f.label, recipe: f.recipe })), components: deckPackages.components.map((c) => c.name) };
		const was = liveRecordsRef.current;
		const same = was.themes.length === next.themes.length && was.finishes.length === next.finishes.length && was.components.length === next.components.length && next.themes.every((t, i) => t.name === was.themes[i].name && t.css === was.themes[i].css) && next.finishes.every((f, i) => f.name === was.finishes[i].name && f.label === was.finishes[i].label && f.recipe === was.finishes[i].recipe) && next.components.every((c, i) => c === was.components[i]);
		if (!same) liveRecordsRef.current = next;
		return liveRecordsRef.current;
	}, [deckPackages]);
	const liveSiteTheme = React.useMemo(() => (activeTheme ? { name: activeTheme.name, css: activeTheme.css } : null), [activeTheme]);
	const livePublicPanelRef = React.useRef<'coach' | 'lenses' | 'library' | 'live' | null>(null);
	if (activeAssistant !== 'chat') livePublicPanelRef.current = activeAssistant;
	const livePublicPanel = livePublicPanelRef.current;
	const liveSource = practice ? practice.real : source;
	const live = useLiveSession({
		source: liveSource,
		structural: (s: string) => s === structuralRef.current,
		keys: keyEntries,
		// Remote edits during a practice run update the shared text kept aside, not the practice deck (live-source-bridge.ts).
		...liveSourceBridge({ practice: practiceRef, setPractice, source: sourceRef, setSourceRemote: landSource }),
		deckId: deck.id,
		awaitingText: wait.waiting,
		deckTitle: titleFromSource(liveSource, deck.title),
		// A tour's practice deck is not where this person is: presence keeps the shared deck's slide.
		slideCount: practice ? practice.count : slides.length,
		theme: palette,
		mode: mode === 'dark' ? 'dark' : 'light',
		records: practice ? practice.records : liveRecords,
		siteTheme: liveSiteTheme,
		// Activity (§7.6): the AI Chat panel is never reported; what someone asks the AI is theirs. The last
		// other panel stands in for it, so opening Chat neither shows nor closes anything for a follower.
		panel: livePublicPanel,
		view,
		presenting: presentOpen,
		asking: aiAsking,
		comments: practice ? [] : deckComments,
		applyComments: (deckId, set, del, me) => mergeSessionComments(deckId, set, del, me),
		// Follow mirrors a panel and a view only where the rail exists; elsewhere it follows the slide.
		canFollowDoing: () => desktop,
		// An Undo the person just earned keeps the action slot; Follow's prompts wait.
		// (Asks the notify kernel whether that pill is still on screen: it pauses on hover and a hidden tab, so a clock would be wrong.)
		actionBusy: () => undoRef.current !== null && actionLive(undoRaiseRef.current),
		// Show me together (§7.5): the host's tour starts here too, on a practice deck. A tour or lesson
		// already running is left alone.
		startTour: (tourId) => {
			if (demoActiveRef.current || lessonActiveRef.current) return;
			startDemo(tourId);
		},
		openRoomPresent: () => {
			// A Present this person opened themselves is theirs: the Live panel offers to join instead.
			if (presentOpenRef.current && !presentByRoomRef.current) return;
			// A tour on a practice deck ends first, so Present freezes the shared deck, not the practice one.
			if (practiceRef.current) stopDemo();
			setPresentByRoom(true);
			setPresentOpen(true);
		},
		closeRoomPresent: () => {
			if (presentByRoomRef.current) setPresentOpen(false);
			setPresentByRoom(false);
		},
		followDoing: (d) => {
			if (!desktop) return;
			if (d.panel) revealCraftDock();
			setActiveAssistant(d.panel);
			setView(d.view);
		},
		activeSlide: practice ? practice.slide : activeFullIndex,
		goToSlide: goToFullSlide,
		keepCopy: (text, deckId) => {
			const named = retitleSource(text, `${titleFromSource(text)} (my copy)`) ?? text;
			const id = deckId ?? createDeck(titleFromSource(named), named).id;
			const saved = saveSource(id, named); // `createDeck` doesn't say
			if (!saved && !deckId) deleteDeckStore(id);
			setTimeout(() => setDecks(loadDeckList()), 0); // called from inside the editor's update, where React can already be at its limit
			return saved ? id : undefined;
		},
		openSharedDeck: ({ deckId, title, source: shared }) => {
			flushActiveDeck();
			const existing = deckId ? loadDeckList().find((d) => d.id === deckId) : undefined;
			const d = existing ?? createDeck(title, shared);
			if (existing) saveSharedCopy(d.id, shared, () => saveSourceGuarded(d.id, deckIdRef.current === d.id ? sourceRef.current : shared));
			endWait(d.id); // the editor shows the session's text from here on, never the older one the vault still holds
			setDecks(loadDeckList());
			sourceOwnerRef.current = d.id;
			setDeck(d);
			setSource(shared, LOAD);
			goToChunk(0, { after: shared });
			setView('compose');
			return d.id;
		},
	});
	// A reload keeps the deck, and ends nothing: no live session, lesson, tour or practice deck is running.
	const reloadSafe = !live.collab && !lessonActive && !demoActive && !practice;
	liveLeaveRef.current = () => !live.leaveQuestion();
	const liveRecordsIn = live.collab?.records ?? NO_RECORDS;
	React.useEffect(() => setSessionRecords(liveRecordsIn), [liveRecordsIn]);
	const liveLook = live.collab?.look ?? null;
	React.useEffect(() => {
		setSessionLook((was) => (was?.palette === liveLook?.palette && was?.mode === liveLook?.mode ? was : liveLook));
	}, [liveLook]);
	// Present together (§7.2): the host's Present reports where it is while presenting to everyone, and
	// opens when that starts; a member's Present opened by the room follows the presenter.
	livePresentRef.current = !!live.view.present;
	const livePresentingToAll = live.view.presentingToAll;
	const livePresentingToAllRef = React.useRef(livePresentingToAll);
	livePresentingToAllRef.current = livePresentingToAll;
	const liveActionsRef = React.useRef(live.actions);
	liveActionsRef.current = live.actions;
	React.useEffect(() => {
		if (livePresentingToAll) setPresentOpen(true);
	}, [livePresentingToAll]);
	// While presenting to everyone the host's Present shows the deck as it was when it started (§6 rule 7):
	// narration is synthesized on the presenter's own key, so an edit someone makes meanwhile can neither
	// add to the bill nor move a slide under the people following. Edits land when the presentation ends.
	// `authoredFm`: the front matter as written, for Present's reader gate. `fm` may carry a saved finish's class
	// (`previewFm`), which is a preview, not an edit, and must not read as drift to an approval (Lente note §4.1).
	const [presentFrozen, setPresentFrozen] = React.useState<{ slides: string[]; fm: string; authoredFm: string } | null>(null);
	const presentSourceRef = React.useRef({ slides, fm: previewFm, authoredFm: fm });
	presentSourceRef.current = { slides, fm: previewFm, authoredFm: fm };
	// What Present shows: the source frozen when it opened, or the live one.
	const presentSource = presentFrozen ?? presentSourceRef.current;
	// A member following the presentation freezes too, so the same index is still the same slide.
	const presentTogether = livePresentingToAll || presentByRoom;
	// A member who joins mid-presentation opens before the shared deck is bound: binding it re-freezes,
	// so the frozen copy is the room's deck and not the one this browser had open.
	// The same holds when a tour's practice deck gives way to the shared deck: the frozen copy is never practice.
	const practicing = practice !== null;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `deck.id` is the trigger; the source is read from the ref.
	React.useEffect(() => {
		setPresentFrozen(presentTogether && !practicing ? presentSourceRef.current : null);
	}, [presentTogether, deck.id, practicing]);
	// Every way Present closes (its own Exit, Escape on the loading screen, the loading screen's Cancel,
	// the room ending it) ends the same things: the room's hold on it, and this browser presenting to all.
	const presentWasOpenRef = React.useRef(presentOpen);
	React.useEffect(() => {
		const was = presentWasOpenRef.current;
		presentWasOpenRef.current = presentOpen;
		if (!was || presentOpen) return;
		setPresentByRoom(false);
		if (livePresentingToAllRef.current) liveActionsRef.current.presentToEveryone(false);
	}, [presentOpen]);
	// Narration on the call (§7.3): while this browser presents to everyone and is on the call, what its
	// narration plays goes out with its microphone, so everyone on the call hears the presenter's voice and
	// no second speaker plays it. Only the presenter synthesizes; nothing is fetched or sent besides audio.
	const liveInCall = live.view.call.inCall;
	React.useEffect(() => {
		if (!livePresentingToAll || !liveInCall) return;
		let tap: { stream: MediaStream; stop(): void } | null = null;
		let canceled = false;
		void import('./read-aloud').then(({ narrationStage }) => {
			if (canceled) return;
			tap = narrationStage().tapPlayback();
			if (tap) live.actions.mixIntoCall(tap.stream);
		});
		return () => {
			canceled = true;
			live.actions.mixIntoCall(null);
			tap?.stop();
		};
	}, [livePresentingToAll, liveInCall, live.actions]);
	// Show me in a session (§7.5): the tour's new deck is a practice one, and ending the tour puts the
	// shared deck back as the session now has it. Only while bound to a session; a tour anywhere else is
	// the solo tour, which keeps its deck.
	// Comments (slice 6): while bound to a session, this person's adds, resolves and deletes on the deck go to it.
	const liveCommentDeck = live.collab && !practice ? deck.id : null;
	const liveActionsForComments = live.actions;
	React.useEffect(() => {
		if (!liveCommentDeck) return;
		const a = liveActionsForComments;
		setCommentRelay({ deckId: liveCommentDeck, added: (c) => a.commentAdded(c), resolved: (id, r) => a.commentResolved(id, r), deleted: (id) => a.commentDeleted(id), mayDelete: (id) => a.mayDeleteComment(id) });
		return () => setCommentRelay(null);
	}, [liveCommentDeck, liveActionsForComments]);
	// An AI edit is said in the session only while bound to it, and never from a tour's practice deck.
	liveAiEditRef.current = live.collab && !practice ? live.actions.noteAiEdit : null;
	livePracticeRef.current = live.collab
		? {
				// `practiceRef` moves at once, not at the next render: a remote edit arriving in between must
				// already go to the right text.
				start: () => {
					if (practiceRef.current) return;
					const next = { real: sourceRef.current, records: liveRecords, slide: activeFullIndex, count: slides.length };
					practiceRef.current = next;
					setPractice(next);
					setSource('', LOAD);
				},
				end: () => {
					const was = practiceRef.current;
					if (!was) return false;
					practiceRef.current = null;
					setPractice(null);
					setSource(was.real, LOAD);
					return true;
				},
			}
		: null;
	// A session that ends mid-tour leaves nothing to practice beside: the shared text kept aside comes back.
	React.useEffect(() => {
		if (!live.collab && practiceRef.current) {
			const was = practiceRef.current;
			practiceRef.current = null;
			// The tour stops first: left running, it would go on typing into the real deck.
			stopDemo();
			setPractice(null);
			setSource(was.real, LOAD);
			setEditorEpoch((e) => e + 1);
		}
	}, [live.collab, setSource, stopDemo]);
	// Pressing a tour as the host of a session with others in it plays it for everyone (§7.5).
	const showMe = (tourId?: string) => {
		const sent = live.actions.tourForEveryone(typeof tourId === 'string' ? tourId : DEFAULT_TOUR);
		if (sent === 'sent') notify('Playing the tour for everyone in the session.');
		else if (sent === 'presenting') notify('Stop presenting to everyone first, then start the tour.');
		else if (sent === 'wait') notify('A tour is already starting.');
		else startDemo(tourId);
	};
	// A member hears the presenter's narration from clips when the presenter has Voice on and it is not coming
	// through the call: this browser is off the call, or the presenter is (§7.3, off the call). A member on the
	// call with the presenter hears it there, so a second copy would only echo.
	const hostMic = live.view.people.find((p) => p.role === 'host')?.mic ?? 'off';
	const roomClips = presentByRoom && live.view.present?.voice && (!liveInCall || hostMic === 'off') ? live.actions.askClip : null;
	const liveForPresent = React.useMemo(
		() =>
			live.view.status === 'live'
				? { onTransport: livePresentingToAll ? live.actions.presentTransport : undefined, presentingToAll: livePresentingToAll, onStopPresentingToAll: () => live.actions.presentToEveryone(false), serveClips: livePresentingToAll ? live.actions.serveClips : undefined, follow: presentByRoom ? live.view.present : presentFollow, clips: roomClips, inertKeys: presentByRoom || !!presentFollow, onPlace: reportPresentPlace }
				: undefined,
		[live.view.status, live.view.present, livePresentingToAll, live.actions, presentByRoom, presentFollow, roomClips, reportPresentPlace],
	);
	// Follow into Present (design note 2026-10-21 §7.4): a Present opened because we follow someone is a third kind,
	// after one we opened ourselves and one the room opened. It is quiet (the keyboard does nothing until a click,
	// muted, no narration of our own) and a Present the room opened wins over it.
	const presentFollowRef = React.useRef(presentFollow);
	presentFollowRef.current = presentFollow;
	useAppliedKey('present', (v) => {
		if (v === null) {
			if (presentFollowRef.current) {
				setPresentFollow(null);
				setPresentOpen(false);
			}
			return;
		}
		if (presentByRoomRef.current) return;
		if (presentOpenRef.current && !presentFollowRef.current) return;
		setPresentFollow(v);
		setPresentOpen(true);
	});
	React.useEffect(() => {
		if (!presentOpen) setPresentFollow(null);
	}, [presentOpen]);
	// Open the Live panel from anywhere (the header pill, the Share sheet): below Craft the docked
	// slot does not exist, so reveal the Craft dock first, the way Reader views does.
	const openLive = () => {
		if (desktop) revealCraftDock();
		setActiveAssistant('live');
	};
	liveCollabRef.current = live.collab;
	// ── Filo: commit, undo, redo ─────────────────────────────────────────────
	// The one history (§3). The effect below commits each new source once React has settled; the
	// root keymap sends ⌘Z / ⌘⇧Z / Ctrl+Y, and the browser's own undo requests (`beforeinput`), to
	// Filo from any focus that does not own its own undo (studio-filo.ts `undoOwner`).
	//
	// The active document: the open deck, or a tour's practice deck (memory only, dropped when the
	// tour ends, so the practice never touches the real deck's history).
	const filoDoc = practice ? `practice:${deck.id}` : deck.id;
	const filoDocRef = React.useRef(filoDoc);
	filoDocRef.current = filoDoc;
	// While bound to a live session the shared deck's undo is the session's (Y.UndoManager, per
	// person), so Filo records nothing for it: the session's changes reach Filo as one outside
	// change when it ends (§3.2 rule 5, §6.2).
	const liveShared = !!live.collab && !practice;
	// A note's Undo belongs to the history it was raised under: joining or leaving a session switches undo between
	// Filo and the session's own, where the same tap would undo something else (or the whole session as one step).
	// biome-ignore lint/correctness/useExhaustiveDependencies: joining or leaving the session IS the trigger.
	React.useEffect(() => {
		setStripNote((p) => (p && p.undo !== null ? { ...p, undo: null } : p));
	}, [liveShared]);
	// The newest intent seq the commit has seen, so a flush never re-reads one already handled.
	const seenSeqRef = React.useRef(0);
	const filoCommit = React.useCallback(
		(text: string) => {
			const doc = filoDocRef.current;
			const h = filo.active;
			const intent = intentRef.current;
			if (intent) seenSeqRef.current = Math.max(seenSeqRef.current, intent.seq);
			if (!h || h.doc !== doc) {
				// A document switch is a load, never a commit (§3.2 rule 3). A practice deck left behind
				// is forgotten.
				if (h?.doc.startsWith('practice:')) filo.drop(h.doc);
				const opened = filo.load(doc, text);
				// Its stored past, if any, goes under it once storage answers (§5). A practice deck is memory only.
				if (!doc.startsWith('practice:')) {
					// The revision now: a change made while the module loads is the author's (studio-filo-persist.ts).
					const revision = opened.state().revision;
					void filoPersist.then((p) => p.open(opened, text, revision));
				}
				return;
			}
			if (shared()) {
				h.sync(text);
				return;
			}
			if (intent?.kind === 'load' && intent.text === text) {
				filo.load(doc, text);
				return;
			}
			timed('filo:commit', () => commitSource(h, text, intent));
		},
		[filo, filoPersist, shared],
	);
	filoCommitRef.current = filoCommit;
	// `filoDoc` is a trigger too: a tour's practice deck switches documents with no source change of its own.
	React.useEffect(() => {
		// A render of text the editor has typed past was committed when it was typed; committing it again
		// here would record a step backwards. So would a write that typing already went past (`setSourceFromEditor`).
		// A deck waiting for its text has no history yet: its history starts at that text, so no Undo leads back to nothing.
		if (wait.waiting) return;
		const past = source !== sourceRef.current && filo.active?.doc === filoDoc && filo.active.text === sourceRef.current;
		if (!past && !isStaleEditorEcho(source)) filoCommit(source);
		// The editor, whose effects ran before this one, shows it now.
		if (unshownRef.current?.text === source) unshownRef.current = null;
		// Caught up with the editor's newest emission: nothing trails any more.
		const echoes = editorEchoesRef.current;
		if (echoes.length && echoes[echoes.length - 1] === source) editorEchoesRef.current = [];
	}, [source, filo, filoDoc, filoCommit, isStaleEditorEcho, wait.waiting]);
	// A deck deleted takes its history with it (§6.4). "Clear all" reloads the Studio, which empties
	// every in-memory history.
	const filoDropDeck = React.useCallback(
		(id: string) => {
			filo.drop(id);
			void filoPersist.then((p) => p.drop(id));
		},
		[filo, filoPersist],
	);
	filoDropRef.current = filoDropDeck;
	// A deck delete whose Undo window closed with the tab (`stageDeckDelete`) finishes here, once the shelf is read.
	// An entry staged inside the last window is skipped (another tab may still offer its Undo); the second pass, once that
	// window has ended, takes it, so a reload right after a delete never leaves the item hidden but undeleted. That pass
	// takes only what was staged before this boot: a delete made since has its own notice, which may still be up (#4757).
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per boot; `purgeStagedDeck` reads refs.
	React.useEffect(() => {
		const window_ = ACTION_DURATION + LAPSE_GRACE;
		const booted = Date.now();
		// Read at each use, not once per pass: the shelf's first read can take longer than the window.
		const minAge = () => Math.max(window_, Date.now() - booted);
		const purgeStaged = () => {
			void decksReady()
				.then(() => {
					for (const id of stagedDeckDeletes(minAge())) purgeStagedDeck(id);
					// Decks whose file left the desktop folder a week ago and never came back: their history ends now.
					purgeAwayDecks();
				})
				.catch(() => {});
			// The Library's deletes the same way (library-staged-delete.ts): its module is a few lines and loads its stores on the call.
			import('./library-staged-delete')
				.then((m) => (m.stagedShelf().length ? m.purgeStagedShelf(minAge()) : 0))
				.then((n) => { if (n) refreshAssets(); })
				.catch(() => {});
		};
		purgeStaged();
		const again = setTimeout(purgeStaged, window_ + 500);
		return () => clearTimeout(again);
	}, []);

	// What the last undo or redo did, for assistive tech (`Announce`). A sighted author sees it: the
	// change lands where it was, and every pane moves there (§3.4).
	const [undoSay, setUndoSay] = React.useState('');
	const saySeqRef = React.useRef(0);
	// The undo waiting for an IME composition to end, if any (see runHistory).
	const composingVerbRef = React.useRef<UndoVerb | null>(null);
	const say = React.useCallback((text: string) => {
		// The same words twice in a row are still a new event: a zero-width tail makes them differ.
		saySeqRef.current ^= 1;
		setUndoSay(saySeqRef.current ? `${text}\u200b` : text);
	}, []);
	const stepHistory = React.useCallback(
		(verb: UndoVerb) => {
			const c = shared();
			if (c) {
				// The session's undo, scoped to this browser's own changes.
				if (!c[verb]()) say(verb === 'undo' ? 'Nothing to undo' : 'Nothing to redo');
				// The session mirrors the undone text into the source synchronously; Compose shows it at once, with
				// the caret where the change was (an outside change keeps the caret where it was instead).
				else composeRef.current?.applyHistory(c.seed());
				return;
			}
			// An IME composition owns the keys: the undo waits for it to end (Filo note §3.3).
			const compose = composeRef.current;
			if (compose?.composing()) {
				// One undo waits, the last one asked for: three taps during a composition are not three undos.
				const queued = composingVerbRef.current !== null;
				composingVerbRef.current = verb;
				if (!queued)
					compose.afterComposition(() => {
						const v = composingVerbRef.current;
						composingVerbRef.current = null;
						if (v) runHistoryRef.current(v);
					});
				return;
			}
			// A write that has not reached the commit effect yet (a keystroke in this same frame) is
			// committed first, so the undo never computes against text older than the screen's.
			// Never a load: its document switch may not have rendered yet, and flushing it now would
			// record the next deck's text against this one.
			const pending = intentRef.current;
			if (pending && pending.kind !== 'load' && pending.seq > seenSeqRef.current) filoCommit(pending.text);
			const h = filo.active;
			if (!h) return;
			const m = timed(`filo:${verb}`, () => h[verb]());
			if (!m) {
				say(verb === 'undo' ? 'Nothing to undo' : 'Nothing to redo');
				return;
			}
			if (m.gap) {
				// An outside change was recorded as its own step; the NEXT ⌘Z undoes it (§3.2 rule 4).
				notify('Changed outside this history. ⌘Z again to undo it.');
				say('Changed outside this history. Undo again to undo it.');
				return;
			}
			// Compose shows it now, focused or not, touching only the slides that changed.
			if (compose) timed('filo:compose-apply', () => compose.applyHistory(m.text));
			setSourceFromHistory(m.text, m.label);
			if (m.caret !== null) editorRef.current?.placeCaret(m.text, m.caret);
			// THE REVEAL: every pane lands on the slide the change touched (§3.4). The hub takes the
			// new text now, so the caret offset resolves against it.
			if (m.caret !== null) {
				hub.update(m.text, { by: 'history' });
				const ol = hub.outline();
				const at = ol ? placeAt(ol, m.caret) : null;
				if (at) hub.go('history', { unitIndex: at.unit, part: at.part }, { after: m.text });
			}
			say(`${verb === 'undo' ? 'Undid' : 'Redid'}: ${m.label}`);
		},
		[filo, filoCommit, hub, say, setSourceFromHistory, shared],
	);
	const runHistory = React.useMemo(() => whenOpen(stepHistory), [whenOpen, stepHistory]);
	runHistoryRef.current = runHistory;
	closeGroupRef.current = () => {
		// Commit a change still on its way first, so the step it closes is the one the author made.
		const pending = intentRef.current;
		if (pending && pending.kind !== 'load' && pending.seq > seenSeqRef.current) filoCommit(pending.text);
		filo.active?.closeGroup();
	};
	const filoCloseGroup = React.useCallback(() => closeGroupRef.current(), []);
	// A LIVE-EDIT PANEL'S SESSION (Pentimento §4, Filo §2.1): the link panel and the slide editor popup open one when they
	// open. Their writes come through Compose as origin `panel`; Done or a tap outside keeps them (`done`), and Escape takes
	// back exactly those writes as one undoable step, with "Changes discarded" and Undo. Not in a Live session, where ⌘Z
	// belongs to the shared-text undo manager: there the panel closes and keeps, as before.
	const flushPendingCommit = React.useCallback(() => {
		const pending = intentRef.current;
		if (pending && pending.kind !== 'load' && pending.seq > seenSeqRef.current) filoCommit(pending.text);
	}, [filoCommit]);
	const panelSession = React.useCallback(
		(label: string): PanelEditSession | null => {
			if (shared()) return null;
			flushPendingCommit();
			const h = filo.active;
			if (!h) return null;
			const s = h.begin(label, 'panel');
			return {
				done: () => {
					flushPendingCommit();
					s.done();
				},
				cancel: () => {
					flushPendingCommit();
					const r = s.cancel(`Discard ${label.toLowerCase()}`);
					if (!r.ok) {
						if (r.reason === 'conflict') notify("Couldn't discard: the text changed since. Your changes stay.", { tone: 'error' });
						return false;
					}
					if (r.id === null) return true;
					const text = h.text;
					composeRef.current?.applyHistory(text);
					setSourceFromHistory(text, `Discard ${label.toLowerCase()}`);
					notifyAction('Changes discarded.', {
						label: 'Undo',
						onClick: () => {
							if (sourceRef.current === text) runHistoryRef.current('undo');
						},
					});
					return true;
				},
			};
		},
		[filo, flushPendingCommit, setSourceFromHistory, shared],
	);
	// Undo / Redo enabled state for the shell's buttons, from the active history. Subscribed after
	// the commit effect (declared above) has loaded the document this render switched to.
	const [filoCan, setFiloCan] = React.useState({ undo: false, redo: false });
	// biome-ignore lint/correctness/useExhaustiveDependencies: `filoDoc` IS the trigger — a document switch makes a different history active.
	React.useEffect(() => {
		const h = filo.active;
		if (!h || wait.waiting) return setFiloCan(noSteps);
		const read = () => {
			const st = h.state();
			setFiloCan((c) => (c.undo === st.canUndo && c.redo === st.canRedo ? c : { undo: st.canUndo, redo: st.canRedo }));
		};
		read();
		return h.subscribe((st) => `${st.canUndo}|${st.canRedo}`, read);
	}, [filo, filoDoc, wait.waiting]);
	// THE UNDO DOORBELL (undo-doorbell.ts). Filo owns the history, but Safari's Edit → Undo, the iOS shake
	// and swipe and the iPad keyboard bar's undo key only reach Filo while WebKit's OWN undo stack has a
	// step, and WebKit empties it on every frame navigation in the page (the live preview builds its frame
	// and rewrites its `srcdoc`), and a reloaded page starts empty. The doorbell re-arms that stack with one
	// invisible edit in a hidden field the Studio owns, after a frame load, on focus and when Filo's history
	// gains its first step, and only while Filo has a step to undo, WebKit has neither an undo nor a redo
	// step, and focus is in an editable surface Filo owns (ci-flake-audit §3 (engineering/decisions/2026-11-04)). Never after a history
	// gesture: that edit would empty WebKit's redo and the redo gesture would stop reaching Filo.
	// iOS and iPadOS only. Desktop Safari never empties its stack on a frame load, and there WebKit undoes
	// the bell's own step without a beforeinput, so a ⌘Z would go to the bell and not to Filo.
	const filoCanRef = React.useRef(filoCan);
	filoCanRef.current = filoCan;
	const doorbellRef = React.useRef<UndoDoorbell | null>(null);
	React.useEffect(() => {
		if (!isIOSLike()) return;
		// Loaded on demand, off the Studio's start-up bytes: it matters only once someone has typed.
		let bell: UndoDoorbell | null = null;
		let gone = false;
		import('./undo-doorbell')
			.then(({ createUndoDoorbell }) => {
				if (gone) return;
				bell = createUndoDoorbell({ canUndo: () => filoCanRef.current.undo });
				doorbellRef.current = bell;
				bell.arm();
			})
			.catch(() => {});
		const soon = () => setTimeout(() => bell?.arm(), 0);
		const onLoad = (e: Event) => {
			if (e.target instanceof HTMLIFrameElement) soon();
		};
		const onFocusIn = (e: FocusEvent) => {
			if (!(e.target instanceof Element) || !e.target.closest('[data-undo-doorbell]')) soon();
		};
		// On `document`, not `window`: a load event's path stops at the document (the HTML spec leaves the
		// Window out of it), so a capturing listener on `window` never hears a frame load.
		document.addEventListener('load', onLoad, true);
		window.addEventListener('focusin', onFocusIn, true);
		// And a re-check every 400 ms: iOS can empty the stack after the frame's load event has fired (a burst of
		// `srcdoc` writes; dispatch 42102243993, iPad cycle #8: wiped 453 ms after the word, the bell had rung at the
		// load). `arm` reads two command states and returns at once unless the stack really is empty.
		const tick = setInterval(() => {
			if (document.visibilityState === 'visible') bell?.arm();
		}, 400);
		return () => {
			clearInterval(tick);
			document.removeEventListener('load', onLoad, true);
			window.removeEventListener('focusin', onFocusIn, true);
			gone = true;
			bell?.dispose();
			doorbellRef.current = null;
		};
	}, []);
	// A history that just gained its first step (a fresh edit, or a stored history landing after a reload).
	React.useEffect(() => {
		if (filoCan.undo) doorbellRef.current?.arm();
	}, [filoCan.undo]);
	// THE ROOT KEYMAP (§3.5). Bubble phase, so an editor that handles the chord itself (a code field
	// with its own history, the live binding) has already claimed it.
	React.useEffect(() => {
		const keysAreFilos = () => !presentOpenRef.current && viewRef.current !== 'foundry';
		const onKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.isComposing) return;
			const verb = undoChord(e);
			if (!verb || !keysAreFilos() || undoOwner(e.target instanceof Element ? e.target : null) !== 'filo') return;
			e.preventDefault();
			runHistoryRef.current(verb);
		};
		// The Edit menu, iOS shake and three-finger swipe, the iPad shortcut bar and Android keyboard
		// keys ask through `beforeinput`. Unanswered in the deck editor, the browser would change the
		// editor's DOM behind its model.
		// macOS Safari answers one undo command with TWO historyUndo events (ios-safari-undo, Safari 26.6, through
		// execCommand): the second is still refused but not run, or one Undo would take back two steps. Judged by
		// when each event was created: two within 50 ms are one request. From a real menu click React may render
		// between them (12-19 ms measured), so the window has room for that; a person's separate presses, Undo then
		// Redo included, are further apart. A held ⌘Z comes through keydown (onKey), not this.
		let last = 0;
		const onBeforeInput = (e: InputEvent) => {
			if (e.isComposing) return;
			const verb = historyInput(e.inputType);
			if (!verb || !keysAreFilos() || undoOwner(e.target instanceof Element ? e.target : null) !== 'filo') return;
			e.preventDefault();
			if (e.timeStamp - last < 50) return;
			last = e.timeStamp;
			runHistoryRef.current(verb);
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('beforeinput', onBeforeInput, true);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('beforeinput', onBeforeInput, true);
		};
	}, []);

	// Who else is on each slide (full-deck index → people), for the navigator and preview corner.
	const liveBySlide = React.useMemo(() => {
		const m = new Map<number, typeof live.view.people>();
		for (const p of live.view.people) if (!p.me && p.slide !== null) m.set(p.slide, [...(m.get(p.slide) ?? []), p]);
		return m;
	}, [live.view.people]);

	// The knock (§4.3): a toast with Admit that never steals focus from the editor; Deny lives on
	// the panel row. One toast per new knock, withdrawn the moment that knock resolves by any
	// path (the panel's Admit or Deny, auto-admit, or the guest giving up), so it never offers
	// to admit someone already in.
	const knocksSeen = React.useRef(new Set<string>());
	const knockToasts = React.useRef(new Map<string, { handle: string | number; raise: number }>());
	React.useEffect(() => {
		if (!live.view.isHost) return;
		const waiting = new Set(live.view.waiting.map((k) => k.id));
		for (const [id, t] of knockToasts.current) {
			if (waiting.has(id)) continue;
			dismissActionNotice(t.handle, t.raise);
			knockToasts.current.delete(id);
		}
		for (const k of live.view.waiting) {
			if (knocksSeen.current.has(k.id)) continue;
			knocksSeen.current.add(k.id);
			const handle = notifyAction(`${k.name} wants to join`, { label: 'Admit', description: 'Deny from the Live panel.', onClick: () => live.actions.admit(k.id) });
			knockToasts.current.set(k.id, { handle, raise: actionRaise() });
		}
	}, [live.view.waiting, live.view.isHost, live.actions]);


	// The preview card's aspect follows the deck's selected Size (not a fixed 16:9);
	// The preview box CONTAINS the slide (whole slide visible, never cropped) at the deck's
	// aspect ratio, letterboxing the pane's spare axis.
	//
	// PRIOR ART (retired, #1186): a pure-CSS `width: min(100%, 100cqh × ratio)` against
	// `container-type:size` on the pane — no measured state, no race. It broke on a real
	// iPad/iOS Safari: `100cqh` intermittently resolves to 0 against a flex-derived container
	// height, collapsing the box to 0-width. The shared render kernel gates its reveal on a
	// real pixel width (single-slide-render.ts's `frameHasPainted` + `clientWidth`), so a
	// 0-width box left the preview stuck on its loader forever — the reported "tablet preview
	// is broken." engineering/decisions/2026-07-21-studio-preview-reframe-in-place.md diagnosed
	// this as the keystone root cause and prescribed a letterbox; a pure-CSS aspect-ratio
	// letterbox was re-verified here and found to ALSO collapse (Chromium: `aspect-ratio` +
	// `max-width/max-height: 100%` + `margin:auto` alone resolves to the box's tiny intrinsic
	// size, not the pane's bounds, when neither axis has an explicit basis).
	//
	// So this measures instead — the same technique PresentOverlay already ships (its
	// `slideMaxW` state, ResizeObserver on `slideRowRef`): a ResizeObserver reads the holder's
	// real CONTENT-box size and the box's width is computed in JS as `min(paneW, paneH × ratio,
	// cap)`. A transient 0-dim read (the iOS load reflow the retired comment warned about) is
	// ignored — `measure()` only commits a size when BOTH dims are positive, so the box holds
	// its last good size instead of collapsing.
	//
	// A CALLBACK ref, not `useRef` + a mount-once `useEffect` (checker-caught regression): the
	// holder isn't a stable node for the shell's lifetime — `previewPane` (below) is one of
	// several MUTUALLY EXCLUSIVE JSX branches (mobile / landscape-phone / desktop-tablet), so
	// crossing one (e.g. rotating a phone) unmounts the old holder and mounts a fresh one. A
	// `[]`-dep effect captures the FIRST holder only; the observer is left watching a detached
	// node (which reports 0×0 and is correctly ignored by the `w>0 && h>0` guard above) while
	// the NEW holder goes unobserved forever — `previewPaneSize` freezes at the pre-rotation
	// value. A ref CALLBACK fires on every attach/detach, so each new holder gets its own
	// observer and the stale one is torn down with it.
	const previewRatio = sizeRatio(deckSize);
	const previewRatioValue = previewRatio[0] / previewRatio[1];
	// The deck's shape family: a square, tall or strip deck reads at the `phone` venue by default (venue.ts).
	const deckFamily = familyForAspect(previewRatioValue);
	const [previewPaneSize, setPreviewPaneSize] = React.useState<{ w: number; h: number } | null>(null);
	const previewHolderRoRef = React.useRef<ResizeObserver | null>(null);
	// The zoom controller rides the SAME callback ref as the observer, and for the
	// same reason spelled out above: the holder is not a stable node, so a `[]`-dep
	// effect would leave the listeners bound to a detached pre-rotation holder while
	// the live one answered no gesture at all.
	const zoomRef = React.useRef<PreviewZoomHandle | null>(null);
	// The badge's EXISTENCE is React state; its NUMBER is not. A pinch samples at
	// pointer rate (~120Hz on a good trackpad), so a `useState(scale)` here fired a
	// fresh setState per sample and re-rendered this whole (very large) component
	// mid-gesture — measured at 4x/6x CPU throttle as two ~55ms long tasks and 15
	// frames over 32ms during one pinch, against ZERO for the pan that writes the
	// same transform without touching the badge. A boolean bails out of re-rendering
	// on every sample after the first (React compares with Object.is), and the
	// percentage is written straight to the DOM below.
	const [previewZoomed, setPreviewZoomed] = React.useState(false);
	const previewZoomScale = React.useRef(1);
	const zoomBadgeRef = React.useRef<HTMLButtonElement>(null);
	const paintZoomBadge = React.useCallback((scale: number) => {
		previewZoomScale.current = scale;
		setPreviewZoomed(scale > 1);
		const el = zoomBadgeRef.current;
		if (!el) return; // not mounted yet — the mount render reads the ref for its first text
		const pct = `${Math.round(scale * 100)}%`;
		if (el.textContent === pct) return;
		el.textContent = pct;
		el.setAttribute('aria-label', `Reset zoom to fit — currently ${pct}`);
	}, []);
	const previewTapOffRef = React.useRef<(() => void) | null>(null);
	// The preview's link taps and hovers (link-press.ts), attached with the holder; the hold is link-hold-host.js's.
	const linkPressRef = React.useRef<LinkPressHandle | null>(null);
	const rehoverRef = React.useRef<(() => void) | null>(null);
	// The pointer has not moved but the slide under it has: hit-test it again (see `onHover`'s setup).
	// The hit-test reads `viewIndexRef` to tell whether the frame shows that slide yet.
	const viewIndexRef = React.useRef(viewIndex);
	viewIndexRef.current = viewIndex;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the slide index is the trigger; the effect reads no value from it
	React.useEffect(() => {
		linkPressRef.current?.hide();
		rehoverRef.current?.();
	}, [viewIndex]);
	// Each render the live preview commits can change what is under a still pointer, so it asks for one more hit-test too.
	// The photo verdict (coach/photo-contrast-watch.ts) hears when the preview has painted, so a read that ran before the
	// paint (a phone swapping from Source to Preview) is taken again. A listener set rather than state: a paint must not
	// re-render the shell, and the verdict re-reads only while its slide is unmeasured.
	const previewPaintListeners = React.useRef(new Set<() => void>());
	const onPreviewPaint = React.useCallback((listener: () => void) => {
		previewPaintListeners.current.add(listener);
		return () => {
			previewPaintListeners.current.delete(listener);
		};
	}, []);
	const onLivePreviewRender = React.useCallback(() => rehoverRef.current?.(), []);
	// The verdict listens to `onPaint`, not `onRender`: a full write commits before the frame shows the new document, and a
	// read on the commit could still see the old slide (DeckPreview `firePaint`).
	// THE SAVED SLIDE (saved-slide.ts, #3644): a copy of the slide on screen, which the next visit's shell paints before
	// any module loads. Saved once the preview has been still for SAVED_SLIDE_QUIET_MS (typing repaints constantly,
	// and each save trims the preview sheet), in idle slices; a newer paint cancels an unfinished save. The copy is tied
	// to this deck's signature, so a copy saved from another version of the deck is dropped below instead of shown.
	const savedSlideSig = React.useMemo(() => deckSignature(source, mode), [source, mode]);
	// One object until the deck, the slide or the signature changes, so a save knows by identity that it is still current.
	const savedSlideMeta = React.useMemo(() => ({ deckId: deck.id, slideIndex: activeSlide, sig: savedSlideSig }), [deck.id, activeSlide, savedSlideSig]);
	const savedSlideMetaRef = React.useRef(savedSlideMeta);
	savedSlideMetaRef.current = savedSlideMeta;
	const savedSlideSaveRef = React.useRef<{ timer: number; cancel?: () => void }>({ timer: 0 });
	const cancelSavedSlide = React.useCallback(() => {
		const job = savedSlideSaveRef.current;
		window.clearTimeout(job.timer);
		job.cancel?.();
		job.cancel = undefined;
	}, []);
	const scheduleSavedSlide = React.useCallback(() => {
		cancelSavedSlide();
		// What this paint shows, taken NOW: React updates the slide, the deck and the source before the frame paints them,
		// so details read when the timer fires could name a slide the frame is not showing yet. The same details are
		// asked again just before the write (`stillCurrent`): a slide change, a deck switch or an edit during the wait or
		// the trim stores nothing, and a Delete Everything stores nothing for the rest of this page's life.
		const painted = savedSlideMetaRef.current;
		const stillCurrent = () => !writesStopped() && savedSlideMetaRef.current === painted;
		const job = savedSlideSaveRef.current;
		job.timer = window.setTimeout(() => {
			const frame = previewBoxRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
			if (!frame || !stillCurrent()) return;
			// The copying and trimming load on demand (saved-slide.ts), so the startup bundle carries none of it. A cancel
			// that lands while the module loads is honored: the job only starts if this one is still the current one.
			let dropped = false;
			job.cancel = () => {
				dropped = true;
			};
			import('./saved-slide')
				.then((m) => {
					if (dropped || !stillCurrent()) return;
					job.cancel = m.saveSavedSlide(frame, painted, stillCurrent).cancel;
				})
				.catch(() => {});
		}, SAVED_SLIDE_QUIET_MS);
	}, [cancelSavedSlide, writesStopped]);
	// Delete Everything (and the page going away) cancels a save in flight; deleting a deck switches it, which the
	// write's own check refuses.
	React.useEffect(() => {
		window.addEventListener(DECKS_CLEARED_EVENT, cancelSavedSlide);
		return () => {
			window.removeEventListener(DECKS_CLEARED_EVENT, cancelSavedSlide);
			cancelSavedSlide();
		};
	}, [cancelSavedSlide]);
	// A copy the shell painted from another version of this deck (edited in another tab or on another device) fades back
	// to the placeholder the moment the Studio knows the deck, instead of standing until the live slide replaces it. So does
	// the copy of a slide the author leaves before the live one arrives. No focus yet is not slide 0: the boot navigation
	// that restores their slide runs after the first commit.
	React.useEffect(() => {
		dropStaleSavedSlide(savedSlideSig, focusChunk < 0 ? undefined : activeSlide);
	}, [savedSlideSig, activeSlide, focusChunk]);
	const onLivePreviewPaint = React.useCallback(() => {
		for (const listener of previewPaintListeners.current) listener();
		scheduleSavedSlide();
		// Record the live preview's plugin drawings for the next reload's wait (code-packages/wait.ts), on every paint
		// path (a full write, a patch, an adopted bake), not only the one onFrameLoad sees.
		try {
			window.dispatchEvent(new CustomEvent(PREVIEW_PAINTED, { detail: previewBoxRef.current?.querySelector<HTMLIFrameElement>('iframe.live')?.contentDocument }));
		} catch {}
	}, [scheduleSavedSlide]);
	// The holder element itself, for the live pointer layer (which reads pointer moves on it).
	const previewHolderElRef = React.useRef<HTMLDivElement | null>(null);
	const previewHolderRef = React.useCallback((holder: HTMLDivElement | null) => {
		previewHolderElRef.current = holder;
		previewHolderRoRef.current?.disconnect();
		previewHolderRoRef.current = null;
		zoomRef.current?.dispose();
		zoomRef.current = null;
		previewTapOffRef.current?.();
		previewTapOffRef.current = null;
		if (!holder || typeof ResizeObserver === 'undefined') return;
		// A TAP ON A VIDEO POSTER. The slide box is `pointer-events-none` (see the preview pane
		// below), so a tap never reaches the frame's own link guard and in-preview playback went
		// dead on desktop and iOS alike (followup 2358-p2). The holder catches the click the
		// browser synthesizes from a tap — a swipe or a pinch synthesizes none — and hit-tests it
		// into the scaled frame. Only a poster is claimed; every other tap is left alone.
		//
		// A MOUSE DRAG ENDS IN A CLICK TOO. On a `bleed` collage the tiles cover the slide, so a drag
		// that ends on a photo would open it. The press point is kept and a click that travelled past
		// the tap slop is left alone, the way the exported player already does (#2641).
		let pressAt: { x: number; y: number } | null = null;
		const onPress = (e: PointerEvent) => {
			pressAt = { x: e.clientX, y: e.clientY };
		};
		const onTap = (e: MouseEvent) => {
			const frame = previewBoxRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
			if (!frame) return;
			// A click on a panel open over the slide (the chat draft's band, a file preview) is the panel's: it never
			// plays a video, copies code or opens a photo that sits hidden under it (link-press.ts `onSlide`).
			if (!linkPress.onSlide(e.target)) return;
			const dragged = collageDragged(pressAt, e.clientX, e.clientY);
			pressAt = null; // a click with no press of its own (a script's) is never a drag
			// A TAP DURING A SLIDE CHANGE hits nothing. The frame can still hold the slide just left (a full write loads
			// the new document later); the hover loop below already waits for it, and a tap now does too (link-host.js).
			if (!frameSettled(frame, viewIndexRef.current)) return;
			if (tapVideoAt(frame, e.clientX, e.clientY) || (!dragged && (tapCodeCopyAt(frame, e.clientX, e.clientY) || tapCollageAt(frame, e.clientX, e.clientY)))) e.preventDefault();
		};
		// A POINTER OVER A COPY BUTTON. `:hover` cannot reach the frame either, so a code block's copy
		// buttons stayed at rest and their tooltips never showed (followups.d/2710-p3); the host marks
		// what the pointer is over (code-copy-host.js `hoverCodeCopyAt`), once a frame.
		let hoverAt: { x: number; y: number } | null = null;
		let hoverRaf = 0;
		const hoverFrame = () => previewBoxRef.current?.querySelector<HTMLIFrameElement>('iframe.live');
		const scheduleHover = () => {
			if (hoverRaf) return;
			hoverRaf = requestAnimationFrame(() => {
				hoverRaf = 0;
				if (hoverAt) {
					// HIT-TEST ONLY THE SLIDE THE READER IS ON. A slide change reaches the frame later than it reaches
					// `viewIndex`: the render is scheduled, and a full write leaves the outgoing document in the frame
					// until the new one loads. A hit-test in that window read the slide just left and kept its
					// `zoom-in` cursor and marker, with nothing to test again (#3045, collage-lightbox.spec.ts:211).
					// So: while the write loads, wait for its `load`; while the frame still shows another slide, show
					// no cue, and let the render's `onRender` ask again.
					// The frame's render host carries the stamps renderInto (single-slide-render.ts) leaves: a full write
					// in flight (`__feybonPendingLoad`) and the slide index last drawn (`__feybonShownSlide`), the same
					// two pool-capture.ts `slotShows` reads before a poster capture.
					const frame = hoverFrame();
					const host = frame?.parentElement as (HTMLElement & { __feybonPendingLoad?: boolean; __feybonShownSlide?: { index: number } }) | null | undefined;
					if (frame && host?.__feybonPendingLoad === true) {
						frame.addEventListener('load', scheduleHover, { once: true });
						return;
					}
					if (!frame || !host || (host.__feybonShownSlide && host.__feybonShownSlide.index !== viewIndexRef.current)) {
						hoverCodeCopyAt(frame, null, null);
						hoverCollageAt(frame, null, null);
						linkPress.hoverAt(null, null);
						if (holder.style.cursor) holder.style.cursor = '';
						return;
					}
					watchCollagePacks(frame);
					const overCopy = hoverCodeCopyAt(frame, hoverAt.x, hoverAt.y);
					const overPhoto = hoverCollageAt(frame, hoverAt.x, hoverAt.y);
					const overLink = linkPress.hoverAt(hoverAt.x, hoverAt.y);
					// The frame takes no pointer events, so its own `cursor:` never applies: the holder wears it.
					const cursor = overPhoto ? 'zoom-in' : overCopy || overLink ? 'pointer' : '';
					if (holder.style.cursor !== cursor) holder.style.cursor = cursor;
				}
			});
		};
		// A COLLAGE THAT PACKS UNDER A STILL POINTER. A live collage lays its photos out only once it has measured them:
		// the frame's runtime holds the list at `data-collage="measuring"` and, when the last photo's size lands, stamps
		// the packed grid and sets `packed` or `fallback` (collage.transform.js `stampLive`). That moves every tile, and it
		// is neither a pointer move nor a render the host commits, so a hit-test run while the photos were still loading
		// kept its answer: no `zoom-in` over a photo that had since packed under the pointer (collage-lightbox.spec.ts, "a
		// photo that packs under a still mouse"; the likely cause of the :254 flake). One observer watches the stamp in whichever document the hover last read and asks for one more
		// hit-test. A full write replaces the document, so the next hit-test moves the observer onto the new one.
		let watchedDoc: Document | null = null;
		const packWatch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => scheduleHover());
		function watchCollagePacks(frame: HTMLIFrameElement) {
			let doc: Document | null = null;
			try {
				doc = frame.contentDocument;
			} catch (_e) {
				return; // a cross-origin frame cannot be observed
			}
			if (!packWatch || !doc || doc === watchedDoc) return;
			packWatch.disconnect();
			packWatch.observe(doc, { subtree: true, attributes: true, attributeFilter: ['data-collage'] });
			watchedDoc = doc;
		}
		const onHover = (e: PointerEvent) => {
			if (e.pointerType !== 'mouse') return;
			// Over a panel on the pane, nothing under it is hovered.
			if (!linkPress.onSlide(e.target)) {
				if (hoverAt) onLeave();
				return;
			}
			hoverAt = { x: e.clientX, y: e.clientY };
			scheduleHover();
		};
		// A slide change under a still mouse moves no pointer, so the marker and the cursor would stay
		// on what was under it. The slide-change effect below asks for one more hit-test.
		rehoverRef.current = () => {
			if (hoverAt) scheduleHover();
		};
		const onLeave = () => {
			hoverAt = null;
			hoverCodeCopyAt(hoverFrame(), null, null);
			hoverCollageAt(hoverFrame(), null, null);
			linkPress.hoverAt(null, null);
			holder.style.cursor = '';
		};
		holder.addEventListener('pointerdown', onPress, true);
		holder.addEventListener('click', onTap);
		holder.addEventListener('pointermove', onHover);
		holder.addEventListener('pointerleave', onLeave);
		// A PRESS-AND-HOLD ON A LINK shows its address, as the Playground's frame does (link-hold-host.js); attached before
		// nothing else needs it, and its capture click listener swallows only the click a held finger's lift brings.
		const linkHoldOff = attachLinkHold(holder, hoverFrame);
		// A TAP OR CLICK ON A LINK shows its address with Open: this is the preview someone is writing (owner, 2026-12-23,
		// "Edit shows, present opens"); Ctrl- or Cmd-click opens at once. After `onTap`, so a video poster, a copy button
		// or a photo keeps its tap. engineering/decisions/2026-12-23-link-gesture-model.md.
		const linkPress = attachLinkPress(holder, { frame: hoverFrame, mode: 'show', slideArea: () => previewBoxRef.current, onSlide: (id) => slideLinkRef.current(id), expect: () => viewIndexRef.current });
		linkPressRef.current = linkPress;
		previewTapOffRef.current = () => {
			rehoverRef.current = null;
			linkHoldOff();
			linkPress.dispose();
			linkPressRef.current = null;
			holder.removeEventListener('pointerdown', onPress, true);
			holder.removeEventListener('click', onTap);
			holder.removeEventListener('pointermove', onHover);
			holder.removeEventListener('pointerleave', onLeave);
			if (hoverRaf) cancelAnimationFrame(hoverRaf);
			hoverFrame()?.removeEventListener('load', scheduleHover);
			packWatch?.disconnect();
			watchedDoc = null;
		};
		// ZOOM owns the preview's whole input stream — swipe and wheel navigation
		// included. A NATIVE-listener controller rather than the React
		// `onTouchStart`/`onWheel` handlers it replaces, for two reasons that both bite
		// silently: React's synthetic touch/wheel listeners are PASSIVE, so a
		// `preventDefault()` in them cannot stop the browser zooming the page under us;
		// and the swipe rule and the zoom rule have to agree about what the current
		// gesture IS. Two listeners racing over one touch stream is exactly how a pinch
		// came to be measured as a 120px swipe and turned the deck (verified on the real
		// Studio: pinch on slide 3 landed on slide 4 at 1440 and 820).
		// Contract: engineering/decisions/2026-08-10-preview-pinch-zoom.md.
		//
		// Every getter is LAZY, so this never depends on child-vs-parent ref ordering,
		// and `navRef` is the file's latest-ref idiom — the callback is `[]`-stable.
		zoomRef.current = attachPreviewZoom(holder, {
			viewport: () => previewBoxRef.current,
			target: () => previewBoxRef.current?.querySelector<HTMLElement>('[aria-label="Live deck preview"]') ?? null,
			onNav: (action) => navRef.current(action),
			onZoom: (scale) => {
				paintZoomBadge(scale);
				// The bubble was placed for the slide before the zoom moved it.
				linkPressRef.current?.hide();
			},
		});
		// Whether this holder has committed a real size yet. Until it has, the box is on its `100%` fallback.
		let sized = false;
		const measure = (contentRect?: { width: number; height: number }) => {
			// The CONTENT box (excludes padding/border), the same box `100cqh` measured pre-fix.
			// `entry.contentRect` is already that box. The synchronous first call below has no
			// ResizeObserverEntry, so it takes `clientWidth`/`clientHeight` (the PADDING box) and
			// subtracts the padding. Reading the padding box raw is a real defect, twice over: it
			// over-sizes the letterbox by 2× the holder's padding, and it turns an EMPTY holder into
			// a positive size the guard below lets through. On a desktop first visit the split
			// panel is still 0 wide when this ref attaches (react-resizable-panels sizes it in a
			// later commit), so `p-5` read as 40px, and the box laid out at 40px until the observer
			// caught up (~0.5s at 4x CPU): an extra layout, and the red at
			// e2e/studio-instant-shell.spec.ts "a rect measured with a docked panel open".
			let w: number;
			let h: number;
			if (contentRect) {
				w = contentRect.width;
				h = contentRect.height;
			} else {
				const cs = getComputedStyle(holder);
				w = holder.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
				h = holder.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
			}
			if (!(w > 0 && h > 0)) return;
			// The observer's FIRST size with both sides positive commits before the frame paints
			// (an observer callback runs after layout, before paint), so on a first load the box's
			// first painted width is its settled one. Later sizes (a split drag, a window resize) keep React's normal batching: a
			// synchronous render of this whole shell on every drag frame would cost more than it buys.
			if (!sized && contentRect) flushSync(() => setPreviewPaneSize({ w, h }));
			else setPreviewPaneSize({ w, h });
			sized = true;
		};
		measure();
		const ro = new ResizeObserver(([entry]) => measure(entry?.contentRect));
		ro.observe(holder);
		previewHolderRoRef.current = ro;
		// `paintZoomBadge` is itself `useCallback([])`, so listing it keeps this ref
		// callback stable — the holder is not re-bound on every render.
	}, [paintZoomBadge]);
	// ── Slide navigation: all three input verbs, on every surface ─────────────────
	// Touch swipe, wheel (mouse OR trackpad, either axis) and the arrow keys all
	// turn the viewed deck, at every breakpoint. No verb is gated on device class:
	// a "desktop" is as likely to be a touchscreen laptop as a tower, a tablet
	// takes a keyboard case and a mouse, and a phone can be paired with both
	// (#1294). The thresholds come from the shared kernel so the shell, Present and
	// the export player cannot drift apart again — the horizontal-only wheel
	// rule this replaces ignored every wheel mouse ever made.
	//
	// `nav(action)` hands every verb to `stepDeck`, the one mover the ‹ › buttons share: it
	// pages through a split slide first, and stops at the deck's edges rather than clamping.
	//
	// GESTURE NAV DOES NOT TAKE THE CARET (`focus: false`). Clicking a filmstrip
	// row is intent to work on that slide, so it lands the caret there; flicking or
	// arrowing through the deck is intent to keep READING, and yanking focus into
	// CodeMirror would hand the very next arrow press to the caret instead of the
	// deck — one keystroke of navigation, then silence.
	// Every action the kernel can name gets its own landing, keyed by name. An
	// `action === 'next' ? … : …` two-way collapse silently turned Home into "prev"
	// and End into "prev" — the keymap carries four actions, not two, so a binary
	// switch is wrong the moment `first`/`last` reach it.
	// An action this surface does not implement does nothing, quietly (`stepDeck` returns).
	const nav = React.useCallback((action: string) => {
		stepDeckRef.current(action, { focus: false });
	}, []);
	// The latest-ref idiom this file already uses for `goToSlideRef`/`slideNoRef`:
	// the holder's `[]`-stable callback ref reaches navigation through here rather
	// than closing over a `nav` declared below it.
	const navRef = React.useRef(nav);
	navRef.current = nav;
	// Zoom is a property of LOOKING AT ONE SLIDE, not of the deck.
	//
	// NOT because the offset would be "random" — this comment used to say so, and it
	// was simply false. The kernel works in viewport-relative pixels and every slide
	// renders into the same box at the same fit scale, so persisting (scale, x, y)
	// would land on the IDENTICAL region of the next slide.
	//
	// The real reason is weaker, and is recorded as such: consecutive slides are often
	// the same layout, but often enough they are not (a table, then a section title),
	// and arriving at 3× on a slide whose content sits somewhere else reads as a bug.
	// Reconsidered after #1555 with both directions written up — persisting serves the
	// actual boardroom use ("row 3 in Q1, now Q2, now Q3"), and the asymmetry runs
	// against resetting, since unwanted persistence is one click on the badge to undo
	// where unwanted reset has no undo at all — and KEPT, on a human call: never
	// surprising beats never re-pinching. Settled, not merely unexamined.
	// See engineering/decisions/2026-08-10-preview-pinch-zoom.md § "Three judgment
	// calls worth naming".
	// A turned phone starts at fit too: sideways the slide is alone on the screen, with no "400%" badge to press.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the shown slide (chunk and heading section) and the turn ARE the triggers; the handle is a ref.
	React.useEffect(() => {
		zoomRef.current?.reset();
	}, [slideNo, viewSection, landscapePhone]);
	// Arrow keys (and PageUp/PageDown, what a presentation clicker emits) turn the
	// deck from anywhere in the shell that isn't a typing target — so Read, where
	// there is no editor at all, arrows straight through, and Write/Craft arrow
	// through whenever the caret isn't in the text. `shellKeyAction` returns null
	// for a modified chord, for a focused input/contenteditable, and for a focused
	// item inside an open menu or dialog.
	//
	// Present and Foundry are excluded: Present binds its OWN window handler
	// (with Space, Escape and the overview keys on top), so leaving this one live
	// would move the deck twice per press, and Foundry is a full-screen surface
	// with no deck on show.
	React.useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (presentOpenRef.current || viewRef.current === 'foundry') return;
			// SOMETHING ALREADY ANSWERED THIS KEY. A widget that owns the arrows for its
			// own focus movement — every Radix roving-focus group: the Inspector's pill
			// tabs, its Auto/Light/Dark and M/L/XL radio segments, the Library's column —
			// calls `preventDefault()` and does NOT stop propagation, so the event still
			// reaches this window listener. Without this check one ArrowRight both moved
			// the highlight AND turned the deck, which re-pointed a slide-scoped Inspector
			// at a different slide mid-interaction. Honoring `defaultPrevented` covers
			// every such widget generically, including ones not written yet — a role
			// allowlist has to be extended for each new one and silently misses the rest.
			if (e.defaultPrevented) return;
			// ZOOM BY KEYBOARD. The other three verbs are pointer-free; zoom shipped
			// reachable only by pinch, ctrl+wheel or a middle button — i.e. gated on
			// pointer capability, which is exactly what the input-verb parity rule
			// forbids. `+`/`-`/`0` (the browser's own zoom keys) close it, so a
			// keyboard-only or switch user has a route in and, crucially, a route back
			// to fit: the reset badge only EXISTS once you have already zoomed.
			// `zoomKeyAction` shares the typing/modifier guard with navigation, so it
			// stands down in the editor and never steals a ⌘+/⌘- browser zoom.
			const zoomAct = zoomKeyAction(e, document.activeElement);
			if (zoomAct) {
				e.preventDefault();
				const h = zoomRef.current;
				if (h) {
					if (zoomAct === 'reset') h.reset();
					else h.stepBy(zoomAct === 'in' ? 1 : -1);
				}
				return;
			}
			const act = shellKeyAction(e, document.activeElement);
			if (!act) return;
			e.preventDefault();
			nav(act);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [nav]);

	// ── The editor's live preview (in-flow; Present owns its own) ──────────────────
	// The editor preview is a normal layout child of `previewBoxRef` (see below) — no
	// hoisted fixed host, no measure-and-track. Present renders its OWN preview
	// (PresentOverlay), so there is no shared iframe to re-aim and no iOS fixed-vs-visual
	// drift. `mermaid` is DECK-scoped (see `editorMermaid` below), so the frame signature is
	// constant across the deck and moving onto a diagram slide patches instead of rebuilding
	// the realm. It used to be the shown slide's, which is what made that navigation a full
	// srcdoc rewrite (2026-09-05-diagram-fence-flash.md §4D).
	// DECK CONTEXT, not a lone slide. The preview renders the whole viewed deck and displays
	// `viewIndex` (DeckPreview's `slideIndex`). Handing the engine one sliced-out slide is what
	// printed "1" as the page number on EVERY slide: the engine numbers a slide by its ordinal
	// position among the sections of the document it parses, so a one-slide document is always
	// page 1 of 1. It is the VIEWED set (a reader lens reshapes the deck), so a lens numbers
	// within what the audience actually sees — the same set Present and the overview number over.
	// Memoized: this joins the WHOLE deck, and the shell re-renders far more often than the
	// deck changes (every panel toggle, every clock tick). The value is what DeckPreview diffs
	// by string value, so a stable identity also keeps the render deps honest.
	const editorSample = useLensEditorSample(composeLens, previewFm, slides, viewSlides, viewChunks);
	// The alignment fallback (DeckPreview's `slideMarkdown`): the shown slide ALONE. Used when the
	// engine's section count disagrees with `viewSlides.length` — a `split: headings`
	// deck, where one authored slide becomes several sections and an index cannot name the shown
	// slide. Then the preview renders this instead: the right slide, honestly numbered 1 of 1.
	const editorSlideAlone = React.useMemo(() => previewFm + slide, [previewFm, slide]);
	// THROUGH A SPLIT PANES SLIDE (pane-pages.ts). A panes slide the engine splits renders as one
	// slide per pane, so the viewed index is no longer the section index after it. The map says how
	// many rendered slides each viewed slide is; `undefined` for every deck without one, which then
	// renders exactly as before. The caret's pane picks which page of a split slide the preview
	// shows, the way the caret picks a structural split's page. Source chunks are untouched: they
	// feed write-back, so the rail, the caret and lint keep counting the slides the author wrote.
	//
	// A HEADING-SPLIT slide rides the same map. The engine renders `# Title` + two `##` as three
	// slides, and the index knows where each begins, so the map says 3 and the page shown is the
	// focused SECTION. Before Fuoco such a deck never matched the engine's section count, fell back
	// to rendering the slide alone, and always showed its first section (backlog #1570). A heading-split
	// slide whose last part is a split panes slide makes its parts plus one more page.
	// Lente counts (./page-runs, lib/core/lente-host.mjs `pageRuns`): the pages each written slide makes in the
	// preview's render, hidden slides included, heading parts and split panes each one page, a leading link
	// definition none. The pane rule rides along once it has loaded; a deck with no pane marker needs none.
	// The live preview may draw the editor's newest text before this shell commits it (FocusedPreview THE LEAD) only
	// where nothing but the text decides what it draws: the full deck (a lens reshapes it), no live session (its edits
	// take another path), no local layouts and no saved finishes (the text picks their CSS).
	const previewLead = React.useMemo(() => (composeLens === 'full' && !live.collab && !localLayouts.length && !renderFinishes.length ? editorNewest : undefined), [composeLens, live.collab, localLayouts.length, renderFinishes.length, editorNewest]);
	const editorPaneCounts = React.useMemo(() => previewPageRuns(deckIndex, viewChunks, paneMod, hasPaneMarker, editorSample), [deckIndex, viewChunks, paneMod, hasPaneMarker, editorSample]);
	// THE DECK IDENTITY THE PREVIEW COMPARES, which is the deck AND the reader lens.
	// `viewSlides` is the lens's set, so the lens is part of what "this deck" means here: two
	// lenses whose sets differ only AT the shown position would key identically, because the
	// key compares every slide except that one — a different slide under the same index, i.e.
	// the wrong-ink shape the stamp exists to stop. Folding the lens in makes a lens switch a
	// reflow outright. See lib/core/swap-kind.mjs.
	const previewDeckId = `${deck.id}:${composeLens}:${sourceEpoch}`;
	// The first visit's build-time first write (newcomer-bake.ts), taken once and handed to the editing preview.
	const [newcomerBake] = React.useState(takeNewcomerBake);
	// DECK-scoped, not slide-scoped, and that is a frame-signature decision rather than
	// a question about this slide. `mermaid` is folded into the srcdoc signature
	// (single-slide-render.ts), so keying it on the SHOWN slide meant a text slide and a
	// diagram slide never shared one: moving between them missed the patch path and
	// REBUILT THE IFRAME REALM — re-parsing ~560KB of CSS, re-executing the runtime, and
	// discarding the runtime's rendered-SVG cache with the realm it lived in. Measured at
	// 6 of 6 such navigations, which is why a revisit cost what a first visit did
	// (368ms vs 448ms) and why the same-task replay had nothing to replay.
	//
	// Deck-scoped, the flag is constant for the whole deck, so navigation patches and the
	// cache survives: 175ms, and 17ms once the replay lands (0 of 6 rebuilds).
	//
	// WHAT IT COSTS, stated because it is a real trade: a deck with one diagram now
	// injects the 3.16MB Mermaid bundle on its FIRST full write, even while the author is
	// on a text slide. It moves that load earlier rather than adding one — full writes
	// become rare, which is the point — but the deck's own first mount pays it up front.
	// engineering/decisions/2026-09-05-diagram-fence-flash.md §4D.
	const editorDrawn = React.useMemo(() => hasDrawnFence(editorSample), [editorSample]);
	// Whether the editor preview should render (else it parks — iframe kept warm, per-keystroke
	// renders deferred): on-screen in the desktop/tablet pane (not collapsed), the Read
	// full-bleed, or the active mobile preview pane — never in Foundry or while Present is up.
	const editorSlotVisible = view === 'compose' && !presentOpen && (mobile ? effPane === 'preview' : effectiveStop === 'read' || split.collapsed !== 'b');
	// WHILE PRESENT IS UP the editor's preview is not only parked but `display: none` (the FocusedPreview below): a parked
	// frame still holds its drawing layers, and on a 4K deck WebKit sizes those by the slide's own 3840x2160 box times the
	// screen's pixel density, so Present ran with two 4K frames' worth (the iPhone reload, 2026-11-20). Hidden, the frame
	// keeps its document and re-lays out on return; it does not re-render.
	// A preview that is not on screen never paints, so nothing would release the first-slide gate (`first-slide.ts`) but
	// its backstop: an author who collapsed the preview to write would wait for lint. Release it as soon as it is hidden.
	React.useEffect(() => {
		if (!editorSlotVisible) markFirstSlideShown();
	}, [editorSlotVisible]);
	previewShownRef.current = editorSlotVisible;
	// A step waiting for a render was aimed at the preview as it stood: drop it when the preview
	// hides, Present opens, or the deck or lens changes, so it never moves a surface the author left.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the three values ARE the triggers.
	React.useEffect(() => {
		hub.cancelWaiting();
	}, [editorSlotVisible, previewDeckId, presentOpen]);

	// Structural slide ops (full lens only). Each rewrites the source and moves the focus to the
	// slide the op names, ONCE THE HUB HOLDS THE NEW TEXT — so the rail, the preview and BOTH
	// editors land on it (Compose used to be skipped here), with no frame to wait for.
	const curIndex = slideNo - 1;
	// `label` names the change in the one undo history (Filo); `note` is what the strip then says, with an Undo while the
	// deck is still exactly what the op left (2026-10-27-slide-structure-strip.md §7). An op without a note (the Library
	// renaming a photo, an insert the New slide door reports itself) says nothing on the strip.
	// An op that changes nothing (moving one of two identical slides past the other) writes nothing and says
	// nothing: a note over an unchanged deck would offer an Undo of whatever step came before it.
	// `say` is what the one live region announces (§9): the result in words, with the slide's new place where it moved.
	function applyDeckOp(op: DeckOp, o: { grab?: boolean; label: string; note?: string; say?: (at: number, of: number) => string }): boolean {
		const was = sourceRef.current;
		let active = 0;
		let moved: number[] | undefined;
		let text = click((s, now) => {
			const r = op(s, now);
			if (!r) return null;
			({ active, moved } = r);
			return r.source;
		}, true);
		if (text === null) return false;
		if (text !== was) {
			// Each op is a step of its own: close the open step first, or two identical ops inside Filo's
			// typing window (a double tap on Duplicate) would join into one, and one Undo would take back both.
			closeGroupRef.current();
			structuralRef.current = text;
			text = setSource(text, { label: o.label, origin: 'rail', on: was, known: { slide: active, moved } });
			if (text === was) return false;
			if (o.note) sayOnStrip(o.note, text);
			if (o.say) say(o.say(flatOfSlide(text, { unit: active, part: 0 }) + 1, renderedCount(text)));
		}
		goToChunk(active, { after: text, grab: o.grab });
		return text !== was;
	}
	React.useEffect(() => {
		if (source !== structuralRef.current) structuralRef.current = null;
	}, [source]);
	/** The Library rewrote the open deck's text (a photo's decks moved to its new name): same path as any slide edit. */
	const replaceDeckSource = (edit: (latest: string) => string) => applyDeckOp((s) => ({ source: edit(s), active: activeFullIndex }), { label: 'Photo renamed' });
	// "New slide" opens the unified add-slide gallery (its Blank tile keeps a quick blank
	// insert one tap away) — the #1058 "one insert door" — inserting after the current
	// slide, rather than dropping a bare blank with no component choice.
	const opAddSlide = (side: NewSlideSide, at: SlideAt = hereAt) => {
		setInsertTarget({ side, at: held(at), name: deleteTargetName(hereTitle(at), 1) });
		setInsertOpen(true);
	};
	// The one add door (2026-10-27-slide-structure-strip.md §5): wherever the author works, never at Read,
	// whose strip leads with "Edit this slide" instead. Not gated on the catalog: the gallery always has its
	// Blank tile, so the door never opens onto nothing.
	// AN EMPTY DECK (2026-11-17-compose-empty-deck.md): Compose shows its start grid, which is then the one way to add a
	// slide there, so the floating "New slide" doors stand down until the first slide exists. Source keeps them.
	const deckBlank = wait.here(isBlankDeck(source));
	const [composeEmpty, setComposeEmpty] = React.useState<EmptyState | null>(null);

	// What deleting block `i` takes, named for the confirm: its title and how many rendered slides go with it
	// (2026-10-27-slide-structure-strip.md §12 item 2). `slides` and `deckIndex.units` are both full-deck.
	const deleteName = (i: number) => deleteTargetName(slideTitle(slides[i] ?? ''), deckIndex.units[i]?.parts.length ?? 1);
	// THE SLIDE YOU SEE (2026-10-27-slide-structure-strip.md §6): the strip's ops act on one RENDERED slide, a part of
	// the focused block, in the full deck. A block that headings split is cut at that slide's heading first (deck-ops
	// `cut`), so Duplicate, Delete and Move take one slide, not the whole block. The part counts only while the focus is
	// on the block in view; a reader lens can show a block other than the focused one.
	const hereUnit = deckIndex.units[activeFullIndex];
	const hereAt: SlideAt = { unit: activeFullIndex, part: focusChunk === activeFullIndex ? Math.max(0, Math.min(focusSection, (hereUnit?.parts.length ?? 1) - 1)) : 0 };
	/** `at` for a menu or the gallery, which acts later: it keeps meaning the slide it opened on, wherever a co-editor's changes
	 *  move that meanwhile. */
	const held = (at: SlideAt): SlideAt => {
		shared()?.pin(at.on ?? source);
		return { on: source, ...at };
	};
	const hereTitle = (s: SlideAt) => {
		const ix = buildDeckIndex(s.on ?? source);
		return slideTitle(ix.units[s.unit] ? partText(ix, s.unit, s.part) : '');
	};
	const renderedSlides = flatPart(deckIndex, deckIndex.units.length);
	const atFirstSlide = hereAt.unit <= 0 && hereAt.part <= 0;
	const atLastSlide = hereAt.unit >= deckIndex.units.length - 1 && hereAt.part >= (hereUnit?.parts.length ?? 1) - 1;
	// The slide in view is hidden (`@meta{hide}`): the palette offers Show slide in place of Hide slide.
	const hereHidden = isHiddenAt(source, hereAt, deckIndex);
	// Each op takes the slide it acts on: the current one, or the slide whose menu is open (fixed when it opened). It
	// reads the LATEST text (`sourceRef`), never the rendered `source`, which can trail typing in flight: a click that
	// fires no pointerdown (a tour's `el.click()`, a screen reader's activation) gets no catch-up. In a live session it reads
	// the text on screen (`shown`), which `at` counts in, and the session finds the op's place in the newest one.
	// THE SLIDE OPS LOAD ON THE CLICK (./deck-apply, warmed at idle by ./studio-warm): they run through Lente's `applyOps`,
	// exact or refused, and its planner and writer stay out of the route's startup JavaScript. The deck is read at the
	// click: should it change while the code loads (a keystroke, a Live peer), `at` may no longer name the same slide, so
	// the click does nothing rather than act on the wrong one. Each op is one step of the undo history.
	// The module is fetched once the Studio has mounted (its chunk, not the startup JavaScript) and held here, so an op runs
	// synchronously on the deck as it is, exactly as before the ops moved out: a focus change that rewrites the source while
	// a click waited on the network (Compose regaining focus after the add-slide gallery closes) can no longer drop it. Only
	// a click that beats the fetch waits, and then the guard above holds.
	const deckApplyRef = React.useRef<typeof import('./deck-apply') | null>(null);
	React.useEffect(() => {
		void import('./deck-apply').then((m) => { deckApplyRef.current = m; }, () => {});
	}, []);
	const withDeckApply = (run: (m: typeof import('./deck-apply'), clicked: string) => void) => {
		const clicked = shown();
		if (deckApplyRef.current) { run(deckApplyRef.current, clicked); return; }
		void import('./deck-apply').then(
			(m) => {
				deckApplyRef.current = m;
				if (shown() !== clicked) { notify('The deck changed while the slide tools loaded. Try again.'); return; }
				run(m, clicked);
			},
			() => notify('The slide tools could not load.', { tone: 'error' }),
		);
	};
	// Hide slide / Show slide (2026-11-06-hidden-slides.md).
	const opHide = (at: SlideAt = hereAt) =>
		withDeckApply(({ setHiddenAt }, clicked) => {
			const hide = !isHiddenAt(at.on ?? clicked, at);
			applyDeckOp((s, now) => setHiddenAt(s, now(at), hide), hide
				? { label: 'Hide slide', note: 'Slide hidden. Present and exports leave it out.', say: () => 'Slide hidden. Present and exports leave it out. Undo available.' }
				: { label: 'Show slide', note: 'Slide shown.', say: () => 'Slide shown. Present and exports include it again.' });
		});
	const opDuplicate = (at: SlideAt = hereAt) => withDeckApply(({ duplicateAt }) => applyDeckOp((s, now) => duplicateAt(s, now(at)), { label: 'Duplicate slide', note: 'Slide duplicated.', say: (n, of) => `Duplicated. The copy is slide ${n} of ${of}. Undo available.` }));
	// Both callers have checked that another slide is left.
	const opDelete = (at: SlideAt = hereAt) => withDeckApply(({ deleteAt }) => applyDeckOp((s, now) => deleteAt(s, now(at, 'exact')), { label: 'Delete slide', note: 'Slide deleted.', say: (n, of) => `Deleted. Now on slide ${n} of ${of}. Undo available.` }));
	const opMove = (dir: -1 | 1, at: SlideAt = hereAt) => withDeckApply(({ moveAt }) => applyDeckOp((s, now) => moveAt(s, now(at), dir), { label: dir < 0 ? 'Move slide before' : 'Move slide after', note: 'Slide moved.', say: (n, of) => `Moved to position ${n} of ${of}.` }));
	// A gallery's or a library's slide, inserted after the slide in view.
	// `toast`: the Library's Insert names what it placed, with Undo on the same toast (design/editorial.md §Studio buttons that
	// commit). Undo is Filo's step, guarded on nothing having changed since.
	const opInsert = (skeleton: string, _name?: string, toast?: string) =>
		withDeckApply(({ addAfterAt }) => {
			if (applyDeckOp((s, now) => addAfterAt(s, now(hereAt), skeleton), { label: 'Insert slide' }) && toast) showUndo(toast);
		});
	// THE CLIP NOTICE — warn, plus a one-click fix, when the shown slide is too full for the deck's
	// venue (owner ruling 2026-09-27). The preview reports the runtime's own overflow ring
	// (`onOverflow`); nothing is measured for it. Only a deck at a venue above laptop gets the
	// notice: that is where a clip comes from the room size the author picked, and where a smaller
	// room is a fix. Every other overflow keeps the ring it always had.
	const [slideClipped, setSlideClipped] = React.useState(false);
	// The venue the slide renders at: the deck's own, or its shape's default (phone on a social deck).
	const clipVenue = venueOption(deckVenue ?? defaultVenue(deckFamily), deckFamily);
	// Which smaller room to offer. Lint already knows the answer for a slide it has a budget for
	// (`capacity-scale` names the largest venue that holds it, and says "Split" alone when no venue
	// would), so the button follows lint and never offers a room the slide still clips in. With no
	// finding for this slide (a clip lint has no budget for), it offers the next room down.
	const clipLint = findings.find((f) => f.rule === 'capacity-scale' && f.slide === curIndex + 1);
	const lintRoom = clipLint?.fix?.match(/set `venue: (laptop|huddle|conference|hall)`/)?.[1] as VenueName | undefined;
	const clipDown = clipLint && !lintRoom ? null : lintRoom ? venueOption(lintRoom, deckFamily) : smallerVenue(deckVenue, deckFamily);
	const opSplitForVenue = (split: (source: string, index: number) => { source: string; active: number } | null) => {
		if (!split(shown(), curIndex)) return;
		// With an Undo, like the settings writes: one click rewrote the deck, so one click undoes it.
		if (applyDeckOp((s, now) => split(s, now(curIndex)), { label: 'Split slide' })) showUndo('Slide split in two');
	};
	const opVenueDown = () => {
		if (clipDown) setDeckVenue(clipDown.value);
	};
	// The slide menu's open slide and how it opened (THE SLIDE MENU, below).
	const [stripMenu, setStripMenu] = React.useState<{ at: SlideAt; id?: unknown; via: StripVia } | null>(null);
	// In a shared Live session Delete confirms in place: the menu's first pick ARMS its Delete (it turns into a
	// confirm that names the slide), a second pick within 3s deletes; it disarms itself otherwise.
	const [deleteArmed, setDeleteArmed] = React.useState(false);
	// While the menu is open the arm holds for as long as it stays open, so a screen-reader user who takes longer than 3s
	// to reach the confirm is not made to arm it again (WCAG 2.2.1).
	const stripMenuOpen = !!stripMenu;
	React.useEffect(() => {
		if (!deleteArmed || stripMenuOpen) return;
		const t = setTimeout(() => setDeleteArmed(false), 3000);
		return () => clearTimeout(t);
	}, [deleteArmed, stripMenuOpen]);
	// One tap deletes, because ⌘Z can always put it back (§7). It asks first only while other people are
	// in a Live session with you: their view changes too, and an Undo after they have typed may no longer apply.
	const othersLive = live.view.people.some((p) => !p.me);


	// ── THE SLIDE MENU (2026-10-27-slide-structure-strip.md §5; components/studio/strip-actions) ──
	// On the full view only, where a strip's place is the deck's place: never under a reader lens (a filtered, possibly
	// reordered subset, where a view index would hit the wrong slide), at the Read stop, in the landscape-phone view, or
	// for a read-only Live member.
	const stripEditable = wait.here(composeLens === 'full' && effectiveStop !== 'read' && !landscapePhone && !live.collab?.readOnly);
	// `newDeck` reads it at the tap; it is declared above this line.
	stripEditableRef.current = stripEditable;
	// THE START GRID (2026-11-17-compose-empty-deck.md): on screen only where Compose is, the deck is empty and its doors are
	// open (`stripEditable`: never under a lens, at Read, on a landscape phone or for a read-only member). The New slide doors
	// stand down only while the grid is actually on screen, so a collapsed editor or a phone's Preview tab keeps its door (the
	// checker on #3273 found a collapsed editor left an empty deck with no way to add a slide). `composeEmpty.blank` is Compose's
	// own reading, current on the first keystroke; `deckBlank` covers the moments Compose has not reported.
	const composeOnScreen = editMode === 'compose' && !holdEditor && (mobile ? effPane === 'edit' : !(effectiveStop === 'read' || split.collapsed === 'a'));
	const startGridShown = stripEditable && composeOnScreen && (composeEmpty?.blank ?? deckBlank);
	const newSlideShown = wait.here(effectiveStop !== 'read' && !startGridShown);
	// Once shown, the grid stays mounted for the session and is only hidden (display:none, so its preview frames park): WebKit
	// never frees a destroyed frame, and a grid rebuilt on each return to Compose cost four new frames a time.
	const [startGridMounted, setStartGridMounted] = React.useState(false);
	if (startGridShown && !startGridMounted) setStartGridMounted(true);
	// The grid went away (a letter typed, Source, Read, another deck): a tap's pending fallback has nothing left to do.
	React.useEffect(() => {
		if (!startGridShown) cancelStartGridFallback.current();
	}, [startGridShown]);
	// A reload onto an empty deck opens it as `newDeck` does: the edit pane on a phone (the start grid lives there), and
	// the caret in Compose's empty line. Decided once, for the deck the Studio boots on, when its text has loaded: a
	// deck with slides boots on the slide you left instead (followups 3853-p2). The pane is normally already right from
	// the first render (`bootPhonePane`); this moves it only for a deck whose text arrived after that render, and never
	// over a pane the author left this deck on (`readPhonePane`).
	const bootDeckSettledRef = React.useRef(false);
	React.useEffect(() => {
		if (bootDeckSettledRef.current || !deckLoaded(deck.id)) return;
		bootDeckSettledRef.current = true;
		if (!deckEmpty) return;
		if (!bootPaneRemembered.current) setMobilePane('edit');
		focusNewDeckRef.current = true;
	}, [deck.id, deckEmpty]);
	// The phone's pane for the deck on screen, for the next reload of it.
	React.useEffect(() => {
		if (mobile) writePhonePane(deck.id, mobilePane);
	}, [mobile, deck.id, mobilePane]);
	// A deck `newDeck` just made: the caret goes into Compose's empty line once Compose has the empty doc on screen
	// (`composeEmpty.blank` is Compose's own report, so its view exists). Once per new deck.
	const composeReportsBlank = composeEmpty?.blank === true;
	React.useEffect(() => {
		if (!focusNewDeckRef.current || !startGridShown || !composeReportsBlank) return;
		focusNewDeckRef.current = false;
		composeRef.current?.focusEmptyLine();
	}, [startGridShown, composeReportsBlank]);
	// Where the grid starts: under Compose's empty line, as Compose reports its bottom edge (client pixels), relative to the
	// editor pane that hosts the grid.
	const [startGridTop, setStartGridTop] = React.useState<number | null>(null);
	React.useLayoutEffect(() => {
		const pane = editPaneRef.current;
		if (!startGridShown || !pane) return;
		const edge = composeEmpty?.lineBottom;
		const box = pane.getBoundingClientRect();
		if (edge == null) {
			// No line yet (Compose builds its view after the first paint): the place the grid had at this width, else the
			// measured first-visit place for this breakpoint. Compose's line corrects it when it arrives.
			setStartGridTop((t) => t ?? readStartTop(box.width) ?? START_TOP_FALLBACK[bp]);
			return;
		}
		const top = Math.ceil(edge - box.top);
		setStartGridTop((t) => (t === top ? t : top));
		writeStartTop(box.width, top, box.top + top);
	}, [startGridShown, composeEmpty?.lineBottom, bp]);
	// Opening makes the menu's slide current, which reaches `hereAt` a render later. Once it has, the menu closes the
	// moment its slide stops being current any other way (an op, a pick, a key), so it never offers to act on a slide
	// the author has left.
	const stripMenuLanded = React.useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the current slide changes, on that render's deck.
	React.useEffect(() => {
		// Re-arm fresh for whatever slide is current: an arm is never carried to another slide, only to the menu's own
		// slide under a new number.
		const own = stripMenu?.id === hereUnit?.id;
		if (!own) setDeleteArmed(false);
		setStripMenu((m) => {
			if (!m) return m;
			if (!stripEditable) return null;
			const here = m.at.unit === hereAt.unit && m.at.part === hereAt.part;
			if (here) stripMenuLanded.current = true;
			// The same slide under a new number: a co-editor added or removed one above it.
			else if (own && shared()) return { ...m, at: held(hereAt) };
			return here || !stripMenuLanded.current ? m : null;
		});
	}, [stripEditable, hereAt.unit, hereAt.part]);
	const flatOf = (at: SlideAt) => flatPart(deckIndex, at.unit, at.part);
	const stripMenuState: StripMenuState | null = stripMenu ? { count: renderedSlides, at: flatOf(stripMenu.at), armed: deleteArmed && othersLive, name: deleteTargetName(hereTitle(stripMenu.at), 1), hidden: isHiddenAt(stripMenu.at.on ?? source, stripMenu.at) } : null;
	const openStripMenu = (at: SlideAt, via: StripVia) => {
		const i = viewChunksRef.current.indexOf(at.unit);
		if (i < 0) return;
		// Opened on the slide already current (the ⋯, a tap on it, Shift+F10), it has landed: `hereAt` will not change
		// to say so, and an unlanded menu would outlive its slide.
		stripMenuLanded.current = at.unit === hereAt.unit && at.part === hereAt.part;
		goToSlideLatest.current(i, { section: at.part, focus: false, expand: false });
		setStripMenu({ at: held(at), id: deckIndex.units[at.unit]?.id, via });
	};
	/** Delete a slide the way every door does: at once with an Undo, or, while others are in a Live session, after the
	 *  menu's confirm, which names the slide. */
	const requestDelete = (at: SlideAt = hereAt) => {
		if (renderedSlides <= 1) { notify('A deck needs at least one slide.'); return; }
		if (!othersLive) { setDeleteArmed(false); opDelete(at); return; }
		setDeleteArmed(true);
		openStripMenu(at, 'key');
	};
	const runStripAction = (id: StripActionId): boolean => {
		const at = stripMenu?.at;
		if (!at) return false;
		if (id === 'delete' && othersLive && !deleteArmed && renderedSlides > 1) {
			setDeleteArmed(true);
			return true;
		}
		setStripMenu(null);
		if (id === 'new-after' || id === 'new-before') opAddSlide(id === 'new-after' ? 'after' : 'before', at);
		else if (id === 'duplicate') opDuplicate(at);
		else if (id === 'move-before') opMove(-1, at);
		else if (id === 'move-after') opMove(1, at);
		else if (id === 'hide') opHide(at);
		else if (id === 'delete' && renderedSlides > 1) { setDeleteArmed(false); opDelete(at); }
		return false;
	};
	// A strip shortcut, on the slide holding keyboard focus (§5's table). True when focus should stay in the strip.
	const runStripShortcut = (id: StripShortcut, at: SlideAt): boolean => {
		if (id === 'new-after' || id === 'new-before') { opAddSlide(id === 'new-after' ? 'after' : 'before', at); return false; }
		if (id === 'duplicate') { opDuplicate(at); return true; }
		if (id === 'move-before' || id === 'move-after') {
			const f = flatOf(at);
			if (id === 'move-before' ? f <= 0 : f >= renderedSlides - 1) { say(id === 'move-before' ? 'Already the first slide.' : 'Already the last slide.'); return true; }
			opMove(id === 'move-before' ? -1 : 1, at);
			return true;
		}
		if (id !== 'delete') return false;
		if (renderedSlides <= 1) { say('A deck needs at least one slide.'); return true; }
		requestDelete(at);
		return !othersLive;
	};
	// A drag's drop (components/studio/strip-actions/drag.ts): the whole move is one write, so one step of the undo history.
	const opMoveTo = (at: SlideAt, to: number) => withDeckApply(({ dropAt }, clicked) => applyDeckOp(dropAt(clicked, at, to), { label: 'Move slide', note: 'Slide moved.', say: (n, of) => `Moved to position ${n} of ${of}.` }));
	const stripLatest = React.useRef({ open: openStripMenu, run: runStripAction, shortcut: runStripShortcut, move: opMoveTo, addFirst: () => opAddSlide('after') });
	stripLatest.current = { open: openStripMenu, run: runStripAction, shortcut: runStripShortcut, move: opMoveTo, addFirst: () => opAddSlide('after') };
	const stripStateKey = JSON.stringify(stripMenuState);
	// Stable while the menu stays as it is: the pill strip is memoized, and a fresh object per render would re-render
	// it on every keystroke (SlideRail.tsx's header says what that cost).
	// biome-ignore lint/correctness/useExhaustiveDependencies: `stripStateKey` stands for `stripMenuState`; the callbacks read the latest closures through the ref.
	const stripActions = React.useMemo<StripActions | undefined>(
		() => (stripEditable ? { menu: stripMenu, menuState: stripMenuState, openMenu: (at, via) => stripLatest.current.open(at, via), closeMenu: () => setStripMenu(null), run: (id) => stripLatest.current.run(id), shortcut: (id, at) => stripLatest.current.shortcut(id, at), mac: isMacLike(), icons: STRIP_ICONS, move: (at, to) => stripLatest.current.move(at, to) } : undefined),
		[stripEditable, stripMenu, stripStateKey],
	);
	// An empty deck's strip shows one "+ Add your first slide" tile, which opens the gallery.
	const addFirstSlide = React.useCallback(() => stripLatest.current.addFirst(), []);
	// Recently-inserted layout names (newest first) — pins a Recent band in the
	// gallery for the "I keep reaching for this layout" flow.
	const [recentLayouts, setRecentLayouts] = React.useState<string[]>([]);
	// Insert a gallery slide as a new slide after the current one (its authored
	// skeleton), via the same deck-op the toolbar uses. Uses the FULL-deck index
	// (`activeFullIndex`), NOT the viewed `curIndex`: `addAfterAt` splices the full
	// deck array, so under a filtering reader lens the viewed index would land the new
	// slide after the wrong slide. On an empty deck the insert lands first; a Blank tile
	// carries the NEW_SLIDE body.
	const onInsertLayout = (c: LayoutEntry) => {
		// Take the index from the OP, not from a second derivation of it. `addAfterAt`
		// already returns the clamped `active`, and re-computing `activeFullIndex + 1` here
		// diverges from it whenever the clamp bites — e.g. under a reader lens that filters
		// every slide out, where `activeFullIndex` resolves to 0 and this said 1 while the op
		// said 0, so `revealSlide` silently returned past the end of the doc.
		const t = insertTarget ?? { side: 'after' as const, at: hereAt, name: deleteTargetName(hereTitle(hereAt), 1) };
		const startsDeck = isBlankDeck(sourceRef.current);
		setInsertTarget(null);
		withDeckApply(({ addAfterAt, addBeforeAt }) => {
			const add = t.side === 'before' ? addBeforeAt : addAfterAt;
			// GO TO THE SLIDE YOU JUST ADDED, caret and keyboard focus included: the next thing an
			// author types fills in the skeleton they just chose, not the OLD slide. The door says what it did, in the door.
			if (!applyDeckOp((s, now) => add(s, now(t.at), c.skeleton), { grab: hasFinePointer(), label: `Insert “${c.label ?? c.name}”` })) return;
			setAddedNote(startsDeck ? `Added ${c.label ?? c.name} as slide 1` : `Added ${t.side} ${t.name}`);
			if (c.bucket) setRecentLayouts((r) => [c.name, ...r.filter((n) => n !== c.name)].slice(0, 6));
		});
	};

	// ── Version history (checkpoints) ────────────────────────────────────────
	// Load the active deck's checkpoints when it changes.
	React.useEffect(() => setCheckpoints(loadCheckpoints(deck.id)), [deck.id]);
	// Checkpoints live in IndexedDB behind a cache that fills after the first render
	// (checkpoint-store.ts): re-read once it has, and whenever another tab changes a list.
	React.useEffect(() => onCheckpointsChanged(() => setCheckpoints(loadCheckpoints(deckIdRef.current))), []);
	// A version that failed to save used to vanish without a word (the old localStorage
	// write swallowed a full quota). Say so, once per burst: the version stays restorable
	// for this session, but it will not survive a reload. At most one notice a minute:
	// a full quota fails every save, and a stack of identical notices helps nobody.
	React.useEffect(() => {
		let shownAt = Number.NEGATIVE_INFINITY;
		let readShown = false;
		return onCheckpointWriteError(({ error, kind }) => {
			if (kind === 'read') {
				// Once a session: the list shows only what this page holds, and the next read retries.
				if (readShown) return;
				readShown = true;
				notifySticky("Couldn't read this deck's version history.", { tone: 'error',
					description: 'Version history may look shorter than it is. Your saved versions are not deleted; reload to try again.',
				});
				return;
			}
			if (kind !== 'save') return; // a migration retries next load; a failed clear is reported by the clear itself
			if (Date.now() - shownAt < 60_000) return;
			shownAt = Date.now();
			const full = error instanceof DOMException && error.name === 'QuotaExceededError';
			notifySticky(full ? "Couldn't save this version: this browser's storage is full." : "Couldn't save this version to this browser.", { tone: 'error',
				description: 'It stays in Version history until you reload. Free space in Settings › Storage and backup, then save again.',
			});
		});
	}, []);
	// Decks in the storage vault (vault slice 3): read onto the shelf after the first paint, and another tab's save of
	// the open deck taken as one undo step (deck-shelf-shell.ts, loaded on first use).
	const shelfHooks = React.useRef({ setSource, flushActiveDeck, openAwaited });
	shelfHooks.current = { setSource, flushActiveDeck, openAwaited };
	React.useEffect(() => {
		let stop = () => {};
		let gone = false;
		void import('./deck-shelf-shell').then((m) => {
			if (gone) return;
			stop = m.startShelf({
				deckId: () => deckIdRef.current,
				source: () => sourceRef.current,
				setSource: (t, intent) => shelfHooks.current.setSource(t, intent),
				cancelAutosave,
				flush: () => shelfHooks.current.flushActiveDeck(),
				cleared: writesStopped,
				openAwaited: (id) => shelfHooks.current.openAwaited(id),
			});
		});
		return () => {
			gone = true;
			stop();
		};
	}, [writesStopped, cancelAutosave]);
	// The same for the deck itself, which is worse: the edits on screen are not in this browser yet.
	React.useEffect(() => {
		let shownAt = Number.NEGATIVE_INFINITY;
		return onSourceWriteError(({ error }) => {
			if (Date.now() - shownAt < 60_000) return;
			shownAt = Date.now();
			// By name, not class: a vault write (vault slice 3) can fail in the OPFS worker or in IndexedDB, and the error
			// that comes back is not always a DOMException of this realm.
			const full = (error as { name?: string } | null)?.name === 'QuotaExceededError';
			// Worded for every caller of saveSource (the editor's save, an import, a restore, a new deck),
			// not only the editor's.
			notifySticky(full ? "Couldn't save a deck: this browser's storage is full." : "Couldn't save a deck to this browser.", { tone: 'error',
				description: 'Changes that were not saved are lost if you close or reload this tab. Free space in Settings › Storage and backup; your next edit saves again.',
			});
		});
	}, []);
	// Chat storage failures, the idle chat migration and the localStorage-fill warning
	// (storage-notices.ts), loaded after boot: none of it is needed to paint (route budget).
	React.useEffect(() => {
		let stop: (() => void) | null = null;
		let gone = false;
		void import('./storage-notices')
			.then((m) => {
				if (!gone) stop = m.startStorageNotices();
			})
			.catch(() => {});
		return () => {
			gone = true;
			stop?.();
		};
	}, []);
	// "Saved" only once the version is durable. It used to show at the click, so a save the browser refused showed both
	// "Version saved to history." and the storage-full notice, and a second refusal inside the notice's one-a-minute
	// limit showed only "saved". The version is listed at once either way (the store's cache holds it until a reload).
	const saveVersion = () => {
		if (stillOpening()) return;
		const saved = saveCheckpointDurably(deck.id, source, 'Saved version', Date.now());
		setCheckpoints(loadCheckpoints(deck.id));
		void saved.then((ok) => {
			if (ok) notify('Version saved to history.');
		}, () => {});
	};
	function restoreCheckpoint(cp: Checkpoint) {
		if (stillOpening()) return;
		// Snapshot the current state first so a restore is itself reversible.
		saveCheckpoint(deck.id, source, 'Before restore', Date.now());
		const was = sourceRef.current;
		// Over the deck on screen, so what a co-editor has added since stays.
		const now = setSource(cp.source, { label: `Restored “${cp.label}”`, origin: 'restore', on: shown() });
		setCheckpoints(loadCheckpoints(deck.id));
		if (now === was && now !== cp.source) return;
		goToChunk(0, { after: now });
		notify('Version restored.');
	}

	// ── Coach body (cards) — shared by the desktop column and the sheet ──
	// Per-slide edits (note + class tokens) commit through ONE funnel: a pure transform applied to
	// the FRESHEST slide chunk, so a pending editor flush or an AI edit can't land a stale write on
	// the wrong slide. The Inspector's slide scope owns the note + class controls (SlideContextBody),
	// and its writes route through the Undo funnel (a user tuning a slide). The demo's plain,
	// toast-free twin of this left with the tours that used it (2026-10-05-studio-lessons.md).
	const mutateSlideFromPanel = React.useCallback((fn: (chunk: string) => string, from?: { on: string; at: number }) =>
		settingsWrite('This slide', (s, now) => {
			const at = now(from?.at ?? activeFullIndex);
			const chunk = splitSlides(stripFrontMatter(s))[at];
			return chunk == null ? s : replaceSlide(s, at, fn(chunk)).source;
		}, from),
	[settingsWrite, activeFullIndex]);

	/** Where a slide the panel's words were typed for is now, or -1 when it was deleted. A slide a co-editor moved can come back
	 *  under a new id: the session still finds it. */
	const placeOfSlide = (unit: UnitId | undefined, start?: { on: string; at: number }) => {
		const at = deckIndex.units.findIndex((u) => u.id === unit);
		return at < 0 && start ? (live.collab?.slideNow(start.at, start.on, true) ?? -1) : at;
	};

	// Reshape — the current slide's component + the variant LOOKS it offers, for the
	// edit-mode Reshape control (a variant is a class token; recast = swap the token).
	const reshapeAxes = React.useMemo(() => (lintVocab as { exclusiveAxes?: Record<string, string[]> } | null)?.exclusiveAxes ?? {}, [lintVocab]);
	const activeChunk = slides[activeFullIndex] ?? '';
	// THE PHOTO VERDICT for the slide on screen (photo-verdict.ts), measured in the preview. One read feeds both views: the
	// Coach's `photo-contrast` finding and the editor's measured underline and `thin-card-no-ink` fix, so they cannot disagree.
	// The context is an object, new when the mode, the palette or the deck's text is (anything outside the slide that changes
	// what the preview paints): a string of all three was built on every render, 16 MB on a deck of phone photos.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the three inputs are the context's identity; the body reads none of them.
	const photoContext = React.useMemo(() => ({}), [mode, palette, source]);
	// A `---` slide split on its headings is several engine slides: the photo read is the heading part on screen (the preview
	// frame holds that one slide; its heading and photo address confirm it), while the finding keeps the `---` slide's number,
	// as lint's findings do (PR #3239).
	const activeParts = hereUnit?.parts.length ?? 1;
	// Clamped to the slide's parts: `partText` does not clamp, and a part past the end reads from the deck's start.
	const activePart = activeParts > 1 ? Math.max(0, Math.min(viewSection, activeParts - 1)) : 0;
	const photoChunk = activeParts > 1 ? partText(deckIndex, activeFullIndex, activePart) : activeChunk;
	const photoSection = hereUnit ? flatPart(deckIndex, activeFullIndex, activePart) : activeFullIndex;
	// Where the part starts in the deck, so what it inherits is read at its own place, not by finding its text.
	const photoAt = hereUnit ? partStart(deckIndex, activeFullIndex, activePart) : undefined;
	const { verdict: photoVerdict, fresh: photoFresh, findings: photoFindings, settled: photoSettled } = usePhotoContrast(photoChunk, activeFullIndex, source, photoContext, onPreviewPaint, photoSection, photoAt);
	// The one click the photo verdict offers, the same edit the editor's button makes (photo-verdict.ts `applyFix`). Never
	// applied on its own. Loaded with the verdict, which is already in memory by the time a button shows.
	const pinActiveSlide = React.useCallback(
		(fix: Fix) =>
			// The fix is the heading part's own: written into that part's class, keeping a class it only inherits, and read from
			// the source the write is applied to, not the one this render saw (the checker on #3239).
			void import('./photo-verdict').then(({ applyFixToSlide }) => settingsWrite('This slide', (s, now) => {
				const at = now({ unit: activeFullIndex, part: activePart });
				return applyFixToSlide(s, at.unit, at.part, fix) ?? s;
			})),
		[settingsWrite, activeFullIndex, activePart],
	);
	// The editor's half: the verdict for the slide on screen, by source slide index (the full view only, as the spark
	// measurement: a reader lens reshapes the set the preview shows).
	const measuredPhoto = React.useMemo(() => (composeLens === 'full' && photoVerdict && photoFresh ? { slideIndex: activeFullIndex, part: activePart, verdict: photoVerdict } : null), [composeLens, photoVerdict, photoFresh, activeFullIndex, activePart]);
	const reshapeLayout = React.useMemo(() => getClassTokens(activeChunk)[0] ?? '', [activeChunk]);
	// THE PANE GALLERY — Compose's "Change" on a pane bar opens the slide gallery in pane mode
	// (SlidePicker `pane`): only the components that fit that pane, each saying whether it keeps the
	// pane's text or starts it with an example. A component whose starter Compose could not edit
	// (a checklist's state markers, a formula: each would lock the slide read-only) is left out unless the pane holds it.
	const [paneReq, setPaneReq] = React.useState<PaneRequest | null>(null);
	// MOUNTED ON FIRST OPEN. Each surface below is closed at boot, and on a phone none of them is on
	// screen at the first slide, yet mounting them cost ~70 ms of render before it (the slide picker
	// alone builds its search index on mount). Latched, as Share and Workspace are: a never-opened
	// surface costs nothing, and an opened one stays mounted, so its state and its close animation
	// survive the next close. The Toaster is NOT latched: a toast can arrive before anything opens.
	// engineering/decisions/2026-11-09-studio-react-mount-profile.md §3 row 3, §4 lever 1.
	const insertMounted = useLatch(insertOpen);
	const paneMounted = useLatch(!!paneReq);
	const changeInsertOpen = (open: boolean) => {
		setInsertOpen(open);
		if (!open) setInsertTarget(null);
	};
	const changePaneOpen = (open: boolean) => {
		if (!open) setPaneReq(null);
	};
	const appVersion = useVersionLine();
	const drawerMounted = useLatch(moreOpen);
	const coachMounted = useLatch(coachOpen);
	const chatSheetMounted = useLatch(chatOpen);
	const liveSheetMounted = useLatch(liveOpen);
	const lensesSheetMounted = useLatch(lensesOpen);
	const inspectorSheetMounted = useLatch(inspectorOpen);
	const paneItems = React.useMemo(() => {
		if (!paneReq) return [];
		const allowed = new Set(paneReq.choices);
		const compose = composeRef.current;
		return insertLayouts.filter((c) => c.bucket !== 'local' && allowed.has(c.name) && (c.name === paneReq.current || !compose || compose.starterEditable(c.skeleton)));
	}, [paneReq, insertLayouts]);
	const onPanePick = React.useCallback(
		(item: LayoutEntry) => {
			const req = paneReq;
			const compose = composeRef.current;
			if (!req || !compose) return;
			// A look's modifiers ride its skeleton's `_class` (SlidePicker `lookSample`); they go
			// on the pane's marker the way a slide's go on its `_class`.
			// Read through the shared reader (slide-directives → lib/core/meta-record.mjs), not a local regex.
			const classWords = getClassTokens(item.skeleton);
			const modifiers = classWords[0] === item.name ? classWords.slice(1) : [];
			const keeps = item.name === req.current || req.fit[item.name] === 'keeps';
			const token = compose.applyPane(req, { cls: item.name, modifiers, skeleton: keeps ? null : item.skeleton });
			if (!token) return;
			const shown = item.label ?? item.name;
			if (keeps) notify(`The ${req.where.toLowerCase()} now holds ${shown}.`);
			else notifyAction(`The ${req.where.toLowerCase()} now holds ${shown}, with an example in place of its text.`, { label: 'Undo', onClick: () => compose.undoPane(token) });
		},
		[paneReq],
	);
	const reshapeEntry = React.useMemo(() => components.find((c) => c.name === reshapeLayout), [components, reshapeLayout]);
	const reshapeVariants = React.useMemo(() => reshapeEntry?.variants ?? [], [reshapeEntry]);
	// The component's OWN axes decide replace-vs-toggle; the vocab axes and its declared
	// variant set are the fallbacks. Every one of these has to be passed: dropping the
	// declared variants made each reshape STACK a token instead of replacing (and made
	// "Default" stop clearing), while the picker's preview tiles — which did pass them —
	// showed the correctly-swapped result (#1281).
	const reshapeVariantAxes = React.useMemo(() => reshapeEntry?.variantAxes ?? [], [reshapeEntry]);
	const reshapeVariantRequires = React.useMemo(() => reshapeEntry?.variantRequires ?? {}, [reshapeEntry]);
	const onReshape = (token: string) => mutateSlideFromPanel((c) => applyVariant(c, token, reshapeAxes, reshapeVariants, reshapeVariantAxes, reshapeVariantRequires));

	// THE LAYOUT MENU (LayoutMenu.tsx) — what Compose's layout button opens for one slide. Everything it does lives in its own
	// lazy chunk (`LayoutMenuHost`): the shell keeps the request and the mount, so the Studio's startup script pays for neither
	// the menu nor the logic that builds it (docs/route-budget.json). Mounted on the first request and kept, so its preview
	// frames survive between opens. engineering/decisions/2026-11-15-compose-layout-button.md.
	const [layoutReq, setLayoutReq] = React.useState<LayoutRequest | null>(null);
	// FIND AND REPLACE (FindBar.tsx): the bar under the edit bar, for whichever editor is on screen. Opening it seeds the
	// field with a one-line selection, as an editor's ⌘F does; a second ⌘F while it is open re-seeds and focuses it.
	const [find, setFind] = React.useState<{ seed: string; n: number } | null>(null);
	// Counts the editor views created while the bar is open (a mode or deck switch builds a new one), so the bar runs its
	// query again on the new view: the target is read live, but nothing else tells the bar its old view is gone.
	const findOpenRef = React.useRef(false);
	findOpenRef.current = !!find;
	const [findView, setFindView] = React.useState(0);
	const onEditorView = React.useCallback(() => {
		if (findOpenRef.current) setFindView((n) => n + 1);
	}, []);
	const findTarget = React.useCallback(() => (editModeRef.current === 'compose' ? composeRef.current?.findTarget() : editorRef.current?.findTarget()) ?? null, []);
	const openFind = React.useCallback(() => {
		// The editor's own selection, not the browser's: Compose's lives in ProseMirror's state.
		let picked = '';
		if (editModeRef.current === 'compose') picked = composeRef.current?.selectedText() ?? '';
		else {
			const sel = editorRef.current?.getSelection();
			picked = sel && !sel.empty ? sel.text : '';
		}
		picked = picked.trim();
		setFind((f) => ({ seed: picked && !picked.includes('\n') && picked.length <= 120 ? picked : (f?.seed ?? ''), n: (f?.n ?? 0) + 1 }));
	}, []);
	const layoutMounted = useLatch(!!layoutReq);

	// Apply an AI chat edit — checkpoint the pre-edit deck first (reversible from
	// History), then swap in the proposed source.
	// Auto's apply: the History checkpoint is written and CONFIRMED before the deck changes, because
	// nobody reviewed this edit and that checkpoint is its only undo. If the save fails, or the author
	// edited the deck while it was being written, nothing applies and the chat leaves its card.
	const applyChatEditAuto = async (next: string): Promise<boolean> => {
		if (stillOpening()) return false;
		const cur = sourceRef.current;
		const id = deck.id;
		const ok = await saveCheckpointDurably(id, cur, 'Before AI chat edit (Auto)', Date.now()).catch(() => false);
		if (!ok || sourceRef.current !== cur || deckIdRef.current !== id) return false;
		setCheckpoints(loadCheckpoints(id));
		setSource(next, { label: 'AI chat edit (Auto)', origin: 'ai', on: cur });
		noteAiEdit(cur, next);
		// Undo on the toast, one tap back, as every live change has (design/editorial.md §Studio buttons that commit).
		showUndo('Applied the chat’s edit.');
		return true;
	};
	// The chat's change card applies and undoes one slide at a time. Its card keeps ONE History entry: the first
	// action saves the deck as it was before the card, and later ones only relabel that entry, so a busy card never
	// pushes the author's own versions out of the 25 slots (engineering/decisions/2026-11-19-chat-card-apply-undo.md §6).
	// Returns that entry's id for the card to keep, or false when a live session refused the edit (and said so). Each action is still its own undo step (⌘Z), named by `step`.
	const applyChatEdit = (next: string, opts?: ChatApplyOpts): string | null | false => {
		const cur = sourceRef.current;
		let entry: string | null = opts?.checkpoint ?? null;
		// NO_ENTRY: this card must never save an entry of its own (Auto saved one before it applied, or the card's
		// first save was skipped), because a later save would hold a deck the AI already changed under "Before AI edit".
		if (entry === NO_ENTRY) {
			/* the undo step below is the way back; History already holds the right entry */
		} else if (entry && loadCheckpoints(deck.id).some((c) => c.id === entry) && opts) setCheckpoints(relabelCheckpoint(deck.id, entry, opts.label));
		else if (!entry) {
			const saved = saveCheckpointWithId(deck.id, cur, opts?.label ?? 'Before AI chat edit', Date.now());
			setCheckpoints(saved.list);
			// Skipped (the deck already matched the newest entry): that entry IS the way back, and no later action
			// of this card may save one.
			entry = saved.id ?? NO_ENTRY;
		}
		// An entry that fell out of the 25 is not replaced: the deck it held is gone, and a new one would not be it.
		const now = setSource(next, { label: opts?.step ?? 'AI chat edit', origin: 'ai', on: shown() });
		if (now === cur && now !== next) return false;
		noteAiEdit(cur, now);
		goToChunk(Math.max(0, slideNow((opts?.slide ?? 1) - 1, next)), { after: now });
		// The AI edit jumps the preview to the changed slide — reveal a collapsed preview so
		// the applied change is never rendered into a hidden pane (no-op when open).
		splitApiRef.current.expand('b');
		return entry;
	};
	// The chat's draft preview (ChatDraftPreview): a proposed deck shown, not applied. The chat clears it whenever
	// the deck changes; a deck switch clears it here.
	const [chatDraft, setChatDraft] = React.useState<ChatDraft | null>(null);
	const chatDraftRef = React.useRef(chatDraft);
	chatDraftRef.current = chatDraft;
	// Tell the card, so its preview buttons read true. Read from a ref, not inside the state update, which React
	// may run twice.
	const closeChatDraft = React.useCallback(() => {
		const d = chatDraftRef.current;
		setChatDraft(null);
		d?.onClosed?.();
	}, []);
	// A preview into a collapsed pane would show nothing: reveal it first, as an applied edit does.
	const showChatDraft = React.useCallback((d: ChatDraft | null) => {
		if (d) splitApiRef.current.expand('b');
		setChatDraft(d);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a deck switch is the trigger.
	React.useEffect(() => setChatDraft(null), [deck.id]);
	// The file a reader of a composing view gets (LensFilePreview), opened by the Reader views panel's Preview. Any edit
	// makes it stale, so an edit or a deck switch closes it; the author previews again.
	const [lensFile, setLensFile] = React.useState<import('./LensFilePreview').LensFile | null>(null);
	const closeLensFile = React.useCallback(() => setLensFile(null), []);
	const showLensFile = React.useCallback((f: import('./LensFilePreview').LensFile) => {
		splitApiRef.current.expand('b');
		setLensFile(f);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: an edit or a deck switch is the trigger.
	React.useEffect(() => setLensFile(null), [deck.id, source]);
	// What both read-only previews (PreviewOverlays) draw with: the live preview's own options, palette, theme, mode and CSS,
	// and its slide box, so a preview shows the slide exactly as the pane does.
	const overlayRender = React.useMemo(
		() => ({ options, paletteOverride: preview.paletteOverride, extraTheme: preview.extraTheme, modeOverride: preview.modeOverride, extraCss: previewExtraCss, webOrigins: webAllowed }),
		[options, preview.paletteOverride, preview.extraTheme, preview.modeOverride, previewExtraCss, webAllowed],
	);
	const overlayFrame = React.useMemo<React.CSSProperties>(
		() => ({ aspectRatio: `${previewRatio[0]} / ${previewRatio[1]}`, width: previewPaneSize ? `${Math.floor(Math.min(previewPaneSize.w, previewPaneSize.h * previewRatioValue))}px` : '100%' }),
		[previewRatio, previewPaneSize, previewRatioValue],
	);

	// The photo finding is measured, not linted, and "Fix all" cannot draft it, so it rides alongside the lint top six
	// instead of competing with them for a slot: the count the panel shows and the set "Fix all" drafts stay one set.
	// A measured photo finding and lint's `thin-card-no-ink` on the same slide say one thing with one fix: show the measured
	// one, as the editor does.
	photoSlideRef.current = photoFindings[0]?.slide ?? null;
	// The finding cards' module arrives with the first assessment, before any finding is published (see coachCore).
	const findingCardState = React.useSyncExternalStore(findingCardPanel.subscribe, findingCardPanel.getState, findingCardPanel.getState);
	const FindingCard = findingCardState.status === 'fulfilled' ? findingCardState.value : null;
	const rankedFindings = rankFindings(photoFindings.length ? findings.filter((f) => !(f.rule === 'thin-card-no-ink' && f.slide === photoFindings[0].slide)) : findings);
	const shownFindings = rankFindings([...rankedFindings.slice(0, 6), ...photoFindings]);
	// A finding is DRAFTABLE when it has no active fix (idle) or a previously-stale one to
	// re-draft — the same set fixAll targets, so the count and the action agree (trio #4).
	const isDraftable = (f: Finding): boolean => {
		if (f.rule === PHOTO_RULE) return false; // measured from pixels and fixed by a pin, not drafted by a model
		const ph = fixStates[keyFor(f)]?.phase;
		return ph === undefined || ph === 'stale';
	};
	// Batch counts (the shown slice): draftable slide-level findings, and reviewed proposals
	// waiting to apply.
	const batchFixable = shownFindings.filter((f) => f.slide && isDraftable(f)).length;
	const proposedCount = Object.values(fixStates).filter((v) => v.phase === 'proposed').length;
	// Honest cost cue — the true per-fix cost scales with the connected model's price AND
	// the deck size (each fix re-sends the whole deck), so derive it from `estimateUsd`
	// like the Chat strip does; never a hard-coded guess (trio Munger #1). No price yet
	// (pre-catalog) → a qualitative cue, never a fake number.
	const usd = (n: number) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
	const fixEstimate = ai.price ? estimateUsd(source, ai.price, 1024) : null;
	const fixCostLabel = fixEstimate != null ? `Fix ≈ ${usd(fixEstimate)}` : 'Fix · on your key';
	const draftAllLabel = fixEstimate != null ? `Draft all ≈ ${usd(fixEstimate * batchFixable)}` : `Draft all (${batchFixable})`;
	// Freeze the card order while any fix is ACTIVE so an unrelated re-rank (a new
	// higher-severity finding elsewhere) can't move the card you're reviewing out from
	// under you (trio Munger #5). With nothing active, the fresh severity ranking wins.
	const hasActiveFix = Object.values(fixStates).some((v) => v.phase === 'working' || v.phase === 'proposed' || v.phase === 'stale');
	const displayFindings = (() => {
		const keyed = shownFindings.map((f) => ({ f, key: keyFor(f) }));
		if (!hasActiveFix) {
			frozenOrderRef.current = keyed.map((x) => x.key);
			return keyed;
		}
		const order = frozenOrderRef.current;
		const rank = (k: string) => { const i = order.indexOf(k); return i === -1 ? order.length : i; };
		return [...keyed].sort((a, b) => rank(a.key) - rank(b.key));
	})();
	const scoreIntent = (band?: string): 'pass' | 'review' | 'fix' | 'info' => (!band ? 'info' : /^A/.test(band) ? 'pass' : /^[BC]/.test(band) ? 'review' : 'fix');
	const runChip = async (id: string) => {
		if (coachCard?.id === id && id !== 'pacing') {
			chipRunRef.current++;
			setCoachCard(null);
			return;
		}
		// Without this token the late answer wrote unconditionally, so a card the user had CLOSED
		// came back from the dead, and an older chip's answer overwrote the chip they clicked
		// last — chip highlight included, since `coachCard?.id` drives it.
		const token = ++chipRunRef.current;
		let card: CoachCard;
		// Claim "not assessed" only once a round has actually FINISHED and come back with nothing:
		// `!assessing` as well as the flag and an empty findings list. While a round is in flight
		// the honest answer is not yet known, and saying so would be its own overclaim — and a
		// findings array with entries in it is proof the deck was assessed whatever the flag
		// currently reads, since the two are published by the same round and can be observed out
		// of step. Both narrowings were caught by studio.coach-card-race.test.tsx (#1840), which
		// parks the round and injects findings directly.
		if (!assessing && !deckHasContent && !findings.length && FINDINGS_DERIVED_CHIPS.has(id)) card = unassessedCard(id);
		else {
			const c = await coachCore();
			if (id === 'top') card = c.topFixes(findings);
			else if (id === 'weak') card = c.weakestSlide(findings);
			else if (id === 'ask') card = await c.theAsk(source);
			else if (id === 'structure') card = await c.structureCheck(source);
			else card = await c.pacing(source, talkMinutes ?? undefined);
		}
		if (chipRunRef.current !== token) return;
		setCoachCard({ id, card });
	};
	const CHIPS: [string, string][] = [
		['top', 'Top fixes'],
		['weak', 'Weakest slide'],
		['structure', 'Structure'],
		['ask', 'The ask'],
		['pacing', 'Pacing'],
	];

	const coachCards = (
		<>
			{issues > 0 && (
				<div className="mx-2.5 mt-2.5 flex items-center gap-2 rounded-[10px] border border-[color-mix(in_srgb,var(--warn)_28%,transparent)] bg-[color-mix(in_srgb,var(--warn)_7%,transparent)] px-3 py-2">
					<AlertTriangle className="size-4 text-[var(--warn)]" />
					<span className="text-xs font-semibold text-[var(--text-heading)]">{issues} inline issue{issues > 1 ? 's' : ''}<span className="font-normal text-muted-foreground"> — {issueHint}</span></span>
					{/* Fires once per run, and comes back when the run ends, even one that fixed nothing (lib/fire-once.js). */}
					{fixableIssues > 0 && <FireOnceButton rearm="settled" onClick={fixAllIssues} className="ml-auto rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-[var(--accent)] disabled:opacity-60">Fix all</FireOnceButton>}
				</div>
			)}
			{/* Deck-level assessment — the REAL engine scorecard. TWO grades, not one: Craft is
			    genre-blind (same bar for every deck), Style is measured against a named profile and
			    is always shown WITH that profile, so a style score can never read as a verdict on
			    worth. Never a fabricated grade for an empty deck (K1). */}
			<ArchCard tag={<IntentTag intent={scoreIntent(scorecard?.craft.band)} />} title="Deck read" demo="coach-read">
				{!deckHasContent ? (
					<p className="text-xs leading-relaxed text-muted-foreground">Add a slide or two and I’ll assess the deck — craft, style, and the fixes that matter most. No grade is shown for an empty deck.</p>
				) : assessing && !scorecard ? (
					<div className="space-y-2" role="status" aria-label="Assessing">
						<div className="h-7 w-16 animate-pulse rounded bg-[var(--bg-alt)]" />
						<div className="h-2 w-full animate-pulse rounded bg-[var(--bg-alt)]" />
						<div className="h-2 w-2/3 animate-pulse rounded bg-[var(--bg-alt)]" />
					</div>
				) : scorecard ? (
					<>
						<div className="grid grid-cols-2 gap-2">
							{([['craft', 'Craft', 'Genre-blind — the same bar for every deck.'], ['style', 'Style', `Fit against the ${scorecard.profile.label} profile.`]] as const).map(([half, label, hint]) => (
								<div key={half} className="rounded-lg border border-border px-2.5 py-2">
									<div className="text-[9.5px] font-bold uppercase tracking-widest text-muted-foreground">{label}</div>
									<div className="mt-0.5 flex items-baseline gap-1.5">
										<span className="font-sans text-[26px] font-extrabold leading-none" style={{ color: scoreIntent(scorecard[half].band) === 'fix' ? 'var(--fail,#b3261e)' : 'var(--text-heading)' }}>{scorecard[half].band}</span>
										<span className="text-[13px] font-semibold text-[var(--text-heading)]">{Math.round(scorecard[half].score)}</span>
									</div>
									<p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{scorecard[half].summary}</p>
									<p className="sr-only">{hint}</p>
								</div>
							))}
						</div>
						{/* The profile is never applied silently — it is named, its ORIGIN is named, and it
						    can be changed here. Nothing is ever inferred — a deck that declares
						    nothing is judged on `general`, and the control says so. */}
						<div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-[var(--bg-alt)] px-2.5 py-1.5">
							<span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Style judged as</span>
							<CatalogSelect
								ariaLabel="Deck profile — the genre the Style score is measured against"
								className="min-w-[150px] py-0.5 text-[11px]"
								value={profileOverride ?? AUTO_VALUE}
								onValueChange={(v) => setProfileOverride(v === AUTO_VALUE ? null : v)}
								// Every profile stays listed, the one Auto lands on included: choosing it pins the
								// lens, and Keep below can then write it into the deck as `profile:`.
								groups={withAutoHead(
									[{ options: DECK_PROFILE_CHOICES.map(([key, label]) => ({ value: key, label, icon: optionGlyph('profile', key) })) }],
									{ label: autoProfile.label },
									{ title: `What the deck resolves to on its own (${autoProfile.origin}).` },
								)}
							/>
							{profileOverride && (
								<>
									{/* KEEP IT. The dropdown is a lens; without this it is a lens onto a number the
									    author cannot hold on to — session-only, invisible to the CLI and to anyone
									    they share the deck with. Declared-only is the right default (inference was
									    measured making 40 of 46 decks WORSE than abstaining), but declared-only with
									    no way to declare from here is why the two decks that reported the original
									    bug only recovered because someone hand-edited their front matter. */}
									<button
										type="button"
										onClick={whenOpen(async () => {
											const next = await (await coachCore()).applyProfileToSource(source, profileOverride);
											// `withProfile` is idempotent, so re-declaring the profile the deck ALREADY
											// declares returns a byte-identical string. That is a correct no-op, not a
											// failure — and it is the most likely way to reach this branch, since the
											// dropdown offers all three profiles including the current one, and pressing
											// Keep twice hits it. Reporting "couldn't write" there is a false alarm.
											if (next === source) {
												const already = scorecard.profile.key === profileOverride;
												notify(already
													? `Deck already declares profile: ${profileOverride} — nothing to write.`
													: 'Couldn’t write that profile — nothing changed.');
												if (already) setProfileOverride(null);
												return;
											}
											setCheckpoints(saveCheckpoint(deck.id, source, 'Before profile change', Date.now()));
											// Refused: the session has said so. The text is read before the write, which can bring a co-editor's words with it.
											if (sourceRef.current === setSource(next, { label: `Profile → ${profileOverride}`, origin: 'settings', on: source })) return;
											setProfileOverride(null);
											notify(`Deck now declares profile: ${profileOverride}.`);
										})}
										className="rounded-md border border-[var(--accent)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]"
									>
										Keep in front matter
									</button>
									<button type="button" onClick={() => setProfileOverride(null)} className="text-[10.5px] font-semibold text-[var(--accent)]">reset</button>
								</>
							)}
							{scorecard.profile.declaredInvalid && (
								<span className="basis-full text-[10px] leading-snug text-[var(--warn)]">Front matter says <code>profile: {scorecard.profile.declaredInvalid}</code>, which isn’t a profile — using {scorecard.profile.label} instead.</span>
							)}
						</div>
						{/* Grouped by half. The categories carry `half` and it was previously unused, so
						    the panel showed two grades and then seven undifferentiated rows — undercutting
						    the split the change is about. */}
						<div className="mt-2.5 space-y-2">
							{(['craft', 'style'] as const).flatMap((half) => [
								<div key={`h-${half}`} className="pt-0.5 text-[9.5px] font-bold uppercase tracking-widest text-muted-foreground">
									{half === 'craft' ? 'Craft — same bar for every deck' : `Style — vs ${scorecard.profile.label}`}
								</div>,
								...scorecard.categories.filter((c) => c.half === half).map((c) => (
								<div key={c.key} className="text-xs">
									<div className="flex items-center justify-between gap-2">
										<span className="text-[var(--text-body)]">{c.label}</span>
										<span className="tabular-nums text-muted-foreground">{c.na ? 'n/a' : Math.round(c.score ?? 0)}</span>
									</div>
									{!c.na && (
										<div className="mt-0.5 h-[4px] overflow-hidden rounded-full bg-border">
											<span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(0, Math.min(100, c.score ?? 0))}%` }} />
										</div>
									)}
									{(c.na || (c.score ?? 100) < 85) && c.notes[0] && <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">{c.notes[0]}</p>}
								</div>
								)),
							])}
						</div>
						<p className="mt-2.5 text-[10.5px] leading-snug text-muted-foreground">Live · rule-based. Both scores measure what was <em>found</em>, not whether the deck is good — nothing here can judge whether your argument or your numbers persuade. Free.</p>
					</>
				) : (
					<p className="text-xs text-muted-foreground">Assessment unavailable right now.</p>
				)}
			</ArchCard>
			{/* Deterministic quick reads — chips → one result card. Instant, free, no model. */}
			<ArchCard tag={<IntentTag intent="info" label="QUICK READS" />} title="Ask the deck">
				<div className="flex flex-wrap gap-1.5">
					{CHIPS.map(([id, label]) => (
						<button key={id} type="button" onClick={() => runChip(id)} className={cn('rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors', coachCard?.id === id ? 'border-transparent bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[color-mix(in_srgb,var(--accent)_22%,transparent)] bg-[var(--accent-soft)] text-[var(--accent)]')}>
							{label}
						</button>
					))}
				</div>
				<p className="mt-1.5 text-[9.5px] font-bold uppercase tracking-widest text-[var(--pass)]">Free · no model</p>
				{coachCard && (
					<div className="mt-2 rounded-lg border border-border bg-background px-2.5 py-2">
						<div className="flex items-center justify-between gap-2">
							<span className="text-[12px] font-semibold text-foreground">{coachCard.card.title}</span>
							<button type="button" onClick={() => { chipRunRef.current++; setCoachCard(null); }} aria-label="Close"><X className="size-3 text-muted-foreground" /></button>
						</div>
						<ul className="mt-1 space-y-1 text-[11.5px] leading-snug text-muted-foreground">
							{coachCard.card.body.map((b, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static result-card lines.
								<li key={i}>{b}</li>
							))}
						</ul>
						{coachCard.card.needMinutes && (
							<div className="mt-1.5 flex items-center gap-1.5">
								<input
									type="number"
									min={1}
									placeholder="minutes"
									aria-label="Talk length in minutes"
									className="w-20 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground outline-none focus:border-[var(--accent)]"
									onKeyDown={(e) => {
										if (e.key === 'Enter') {
											const v = Number((e.target as HTMLInputElement).value);
											if (v > 0) {
												setTalkMinutes(v);
												((t) =>
													coachCore().then((c) => c.pacing(source, v)).then((card) => {
														if (chipRunRef.current !== t) return;
														setCoachCard({ id: 'pacing', card });
													}))(++chipRunRef.current);
											}
										}
									}}
								/>
								<span className="text-[10.5px] text-muted-foreground">↵ your talk length</span>
							</div>
						)}
						{coachCard.card.jump ? (
							<button type="button" onClick={() => goToChunk((coachCard.card.jump as number) - 1, { origin: 'coach', grab: hasFinePointer() })} className="mt-1.5 text-[11px] font-semibold text-[var(--accent)]">
								Jump to slide {coachCard.card.jump} →
							</button>
						) : null}
					</div>
				)}
			</ArchCard>
			{/* Slide-level findings — severity-ranked full-width cards; per-finding AI fix
			    cycles IN the pill then splits into Apply / Discard, the diff below. */}
			{shownFindings.length > 0 && (
				<ArchCard tag={<IntentTag intent={shownFindings.some((f) => f.severity === 'error') ? 'fix' : 'review'} label="FINDINGS" />} title={`${rankedFindings.length + photoFindings.length} to address`}>
					<p className="text-xs leading-relaxed text-muted-foreground">Ranked by severity. {ai.ready ? 'Fix one with AI — review the diff before it lands (spends on your key; billed to generate, not to apply).' : 'Connect a model in Settings to fix these with AI.'}</p>
					{/* Batch actions — DRAFT every fixable finding, or apply the reviewed proposals
					    at once. Never a blind apply-all: "Draft all" only drafts (each still gets a
					    reviewable diff); it's named for what it does so draft→review→apply reads off
					    the labels. Each shows only when it beats the single-card pills (2+ to act on). */}
					{ai.ready && (batchFixable > 1 || proposedCount > 1) && (
						<div className="mt-2 flex flex-wrap items-center gap-1.5">
							{batchFixable > 1 && (
								<FireOnceButton rearm="settled" onClick={fixAll} disabled={fixingAll} className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--accent)_22%,transparent)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] disabled:opacity-60">
									{fixingAll ? <Sparkles className="size-3 animate-pulse" /> : null}
									{fixingAll ? 'Drafting…' : draftAllLabel}
								</FireOnceButton>
							)}
							{proposedCount > 1 && (
								<FireOnceButton key={`apply-all-${proposedCount}`} onClick={applyAll} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] disabled:opacity-60">
									<Check className="size-3" />
									Apply all ({proposedCount})
								</FireOnceButton>
							)}
						</div>
					)}
					{FindingCard && (
					<ul className="mt-2 list-none space-y-2 pl-0">
						{displayFindings.map(({ f, key }) => (
							<FindingCard
								key={key}
								finding={f}
								state={fixStates[key]}
								canFix={ai.ready && !!f.slide && f.rule !== PHOTO_RULE}
								pin={(f.rule === PHOTO_RULE || f.rule === 'thin-card-no-ink') && f.slide === activeFullIndex + 1 && canEditClass(photoChunk) ? (photoVerdict?.fix ?? null) : null}
								pinLabel={photoVerdict?.label ?? null}
								onPin={pinActiveSlide}
								costLabel={fixCostLabel}
								onFix={() => fixFinding(f, key)}
								onApply={() => applyFixKey(key)}
								onDiscard={() => discardFix(key)}
							/>
						))}
					</ul>
					)}
					{rankedFindings.length > 6 && <p className="mt-2 text-[11px] text-muted-foreground">+{rankedFindings.length - 6} more — the editor underlines them all.</p>}
				</ArchCard>
			)}
			{/* The photo-contrast read's progress, for specs that must wait for an ABSENCE: it flips to "pending" in the render that changes the slide. */}
			<span hidden data-photo-read={photoSettled ? 'done' : 'pending'} />
		</>
	);

	// Lenses (reader views) is its OWN first-class panel now — a launcher peer of the
	// Mastro, not a tab inside the AI coach. It's a deterministic membership +
	// approval workflow, so it doesn't belong under a Sparkles/AI-branded panel.
	// The "add a reader view" trigger lives in the pane's HEADER, beside the close — the
	// slot every other panel's actions use (the Library's import is the pattern; this
	// panel was the one with its action buried at the bottom of the body). The state is
	// hoisted so the header can own the trigger while `LensesPanel` still renders the
	// archetype picker; the docked column and the sheet both draw that header (§3d).
	const [lensAdding, setLensAdding] = React.useState(false);
	const lensCanAdd = React.useMemo(
		() => LENS_ARCHETYPES.some((a) => !lensReg.lenses.some((l) => l.id === a.id)),
		[lensReg],
	);
	React.useEffect(() => { if (!lensesOpen) setLensAdding(false); }, [lensesOpen]);

	// Every host (the docked column and the sheet) draws the shared header with the Add button, so the
	// panel's add flow is always driven from it (§3d of 2026-11-15-one-side-pane.md).
	const renderLensesBody = () => (
		<div className="min-h-0 flex-1 overflow-y-auto p-2.5 min-w-0 overscroll-contain [touch-action:pan-y]">
			{/* The lede, in the body. It used to be the header's `description`, which is
			    what made this one of four header heights; moving it OUT of the header was
			    right, but the first cut moved it only into `srDescription` — so a sighted
			    user lost the explanation entirely while the sentence lived on for screen
			    readers alone. Found by the independent checker. */}
			<p className="px-1.5 pb-2.5 text-[13px] leading-snug text-[var(--text-muted)]">
				A subset of this deck for one reader — you approve exactly what they see.
			</p>
			<PanelLoader panel={lensesPanel} shell={(body) => <LensesShell>{body}</LensesShell>}>
				{(LensesPanel) => (
					<LensesPanel
						source={source}
						slides={slides}
						registry={lensReg}
						catalog={lensCatalog}
						activeLens={composeLens}
						workspace={wsLenses}
						onPreview={(id) => { setLens(id); notify(`Preview → ${lensReg.lenses.find((l) => l.id === id)?.label ?? id}`); }}
						onPreviewFile={showLensFile}
						onWriteRegistry={writeRegistry}
						onTag={writeTags}
						onRemoveLens={removeLensWrite}
						adding={lensAdding}
						onAddingChange={setLensAdding}
					/>
				)}
			</PanelLoader>
		</div>
	);

	// Coach and Chat are two SEPARATE panels — the deterministic assessment and the
	// AI conversation have nothing to do with each other, so each gets its own toolbar
	// icon + drawer (no tab-switching cognitive load). Reader-views (Lenses) + Library
	// are their own panels too; all share the one mutually-exclusive assistant slot.
	const coachBody = <div className="flex min-h-0 flex-1 flex-col overflow-y-auto min-w-0 overscroll-contain [touch-action:pan-y]">{coachCards}</div>;
	// The chat grounds on the SAME deterministic facts the Coach panel shows — the engine
	// scorecard and findings — so the two can never argue from different truths, plus the
	// layout catalog the Feybon primer is built from, plus each plugin's own verdict on
	// its fences in this deck (pluginCheckResults, below).
	// `check` is the chat agent's verifier: the same assessment and the same plugin checks,
	// run over the agent's DRAFT so an edit is checked before the author is shown it.
	const checkDraft = React.useCallback(
		async (draft: string) => {
			const blocks = checkedBlocks(draft);
			const [a, checks] = await Promise.all([
				// A one-off lane: every draft the agent writes gets its own answer, and none replaces the Coach's pass.
				coachCore().then((c) => c.assessDeck(draft, lintVocab, components, lintLocalNames, savedFinishLintNames, profileOverride ?? undefined, editorPalettes, null)),
				blocks.length ? import('./plugin-checks-run').then((m) => m.pluginChecks(blocks)).catch(() => []) : Promise.resolve([]),
			]);
			return { findings: a?.findings ?? [], checks, unchecked: uncheckedTitles(blocks, checks) };
		},
		[lintVocab, components, lintLocalNames, savedFinishLintNames, profileOverride, editorPalettes],
	);
	// And the agent's fit check renders the draft the way export does (draft-fit.ts). The shell
	// hands over only what that render needs; the lazy agent imports the render path itself.
	const fitRender = React.useMemo(
		() => ({ options: deckOptions, palette: preview.paletteOverride ?? palette, mode: (preview.modeOverride ?? (mode === 'dark' ? 'dark' : 'light')) as 'light' | 'dark', extra: preview.extraTheme, extraCss: previewExtraCss }),
		[deckOptions, preview, palette, mode, previewExtraCss],
	);
	// The author's place for the chat, read from the hub once per send (never subscribed, so a
	// caret move re-renders nothing). The unit index is the authored slide, in deck order.
	const readChatFocus = React.useCallback(() => {
		const f = hub.get();
		return f.unitIndex < 0 ? null : { slide: f.unitIndex + 1, line: f.line };
	}, [hub]);
	const chatGrounding = React.useMemo(
		() => ({ scorecard, findings, catalog: components, check: checkDraft, fitRender, focus: readChatFocus, ...(pluginCheckResults ? { checks: pluginCheckResults } : {}) }),
		[scorecard, findings, components, pluginCheckResults, checkDraft, fitRender, readChatFocus],
	);
	// The mobile sheet header's actions node, held as STATE (not a ref): a portal needs the
	// element to exist on a render pass, and a ref mutation alone wouldn't trigger one.
	const [chatCostSlot, setChatCostSlot] = React.useState<HTMLElement | null>(null);
	// FACTORIES, not one element each: every host (the docked column, the tablet and phone sheets)
	// draws the shared PanelHeader and hands in its own header node, where the chat portals its cost
	// readout and Live its session menu (the clock, and leave or end).
	// The Live panel, lazy like its peers: it costs nothing until someone opens it.
	const [liveHeaderSlot, setLiveHeaderSlot] = React.useState<HTMLElement | null>(null);
	const liveBodyWith = (headerSlot?: HTMLElement | null) => (
		<PanelLoader panel={livePanel} shell={() => <div className="flex min-h-0 flex-1 flex-col" />}>
			{(LivePanel) => <LivePanel view={live.view} actions={{ ...live.actions, start: whenOpen(live.actions.start) }} now={live.now} source={source} defaultName={storedLiveName()} headerSlot={headerSlot} />}
		</PanelLoader>
	);
	const chatBodyWith = (costSlot?: HTMLElement | null) => (
		<PanelLoader panel={chatPanel} shell={(body) => <ChatShell aiReady={ai.ready} deckId={deck.id}>{body}</ChatShell>}>
			{(MastroChat) => <MastroChat stillOpening={stillOpening} costSlot={costSlot} deckId={deck.id} source={source} aiReady={ai.ready} grounding={chatGrounding} onApply={applyChatEdit} onPreview={showChatDraft} onAutoApply={applyChatEditAuto} liveSession={!!live.collab} onCreateDeck={createDeckFromChat} onBusyChange={setAiAsking} onShareTurn={live.collab && !live.collab.readOnly ? live.actions.shareAiTurn : null} onConnect={() => setWorkspaceOpen(true)} onManageDocs={() => { setLibInitialFilter('refdoc'); drillPane('chat', 'library'); }} commands={chatCommands} />}
		</PanelLoader>
	);

	// The docked column's header slots for Chat's cost readout and Live's session menu: their own, apart
	// from the sheets' (`chatCostSlot`, `liveHeaderSlot`), so a sheet left mounted across a breakpoint
	// flip never holds the node the docked pane is portaling into.
	const [chatDockSlot, setChatDockSlot] = React.useState<HTMLElement | null>(null);
	const [liveDockSlot, setLiveDockSlot] = React.useState<HTMLElement | null>(null);
	// Reader views' one header action, the same in the dock and the sheet.
	const lensAddButton = lensCanAdd ? (
		<Tip label="Add a reader view">
			<Button type="button" variant="outline" size="icon-sm" aria-label="Add a reader view" onClick={() => setLensAdding(true)}>
				<Plus className="size-4" />
			</Button>
		</Tip>
	) : undefined;
	// A docked pane's header (§3d): the shared PanelHeader with a collapse toward the rail.
	const dockHeader = (id: StudioPaneId, icon: React.ReactNode, actions?: React.ReactNode, fluidActions = false) => (
		<PanelHeader icon={icon} title={PANE_NAME[id]} actions={actions} fluidActions={fluidActions} onClose={collapsePane} closeLabel={`Collapse ${PANE_NAME[id]}`} collapse={<PanelLeftClose className="size-[18px]" />} />
	);

	// ── Inspector body (groups) — shared by the desktop column and the sheet ──
	// The six sections, as DATA — the list view and search render all of them and the
	// grouped view renders one. `body` is a THUNK, not an element: `{deckTab === 'x' && …}`
	// used to short-circuit, so only the active tab's JSX was ever built, and an array of
	// elements would have rebuilt all six on every render (each one maps a catalog, a
	// vocabulary or a saved list) including in grouped view where five are not shown. A
	// function restores the short-circuit — the caller invokes only what it renders.
	// grouped view renders one, so the bodies can no longer be six `deckTab === …`
	// conditionals inline. `keywords` are the words a person would type to find the
	// SECTION (not its rows): matching one shows the section entire.
	// THEME — a named look that sets the finish, alignment and accent family at once (`theme:`,
	// lib/core/resolve-theme.js). Picking one only switches `theme:` and keeps every key the
	// author wrote (the picker selects on arrow-key focus, so a pick must be harmless). Any key
	// that still differs shows as "2 changes" with a Reset, so a theme never silently stops
	// being true. theme-register.ts holds the rules; this is only the row.
	const currentTheme = themeOf(source);
	const themeDrift = themeChanges(source);
	// STABLE callbacks, because `DeckThemePicker` is memoized: its four tiles re-point pooled frames
	// on every render, and this component re-renders on every keystroke in the editor.
	const pickDeckTheme = React.useCallback((name: string) => {
		settingsWrite(`Theme → ${THEME_ENTRIES.find((e) => e.name === name)?.label ?? name}`, (s) => applyDeckTheme(s, name));
	}, [settingsWrite]);
	const resetDeckTheme = React.useCallback(() => {
		const name = themeOf(sourceRef.current);
		settingsWrite(`${THEME_ENTRIES.find((e) => e.name === name)?.label ?? name} restored`, clearThemeOverrides);
	}, [settingsWrite]);
	// The tiles render with the deck's `fm` — NOT `previewFm`, which stamps a saved finish's class
	// onto the front matter and would paint that finish over all four themes.
	const deckThemeField = <DeckThemePicker value={currentTheme} drift={themeDrift.length} onValueChange={pickDeckTheme} onReset={resetDeckTheme} frontMatter={fm} options={options} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={previewExtraCss} />;
	// The six controls the BASIC tier shows, as elements rather than inline JSX, so the Basic
	// list and their home sections render the SAME control — one source for each (HARD RULE #15).
	const themeField = (
		<Field setting="palette" desc="This deck's color palette." find="theme palette colors brand" help={<>Pinning a palette saves it <strong>with the deck</strong>, so it survives a change to the website palette and travels into every export. <strong>Auto</strong> (the link icon) follows the website palette instead.</>}>
			<CatalogSelect
				ariaLabel="Choose deck palette"
				swatchShape="round"
				className="w-full"
				value={deckThemeBase || AUTO_VALUE}
				onValueChange={(v) => setDeckTheme(v === AUTO_VALUE ? null : v)}
				// The head names what Auto RESOLVES to (the website theme), not just the
				// word — the same shape every auto head in both scopes now uses. It is
				// safe to be this long again because the control owns a fixed half of
				// its row and truncates (SETTING_ROW); it used to widen the whole row.
				groups={[{ options: [{ value: AUTO_VALUE, label: autoHeadLabel(themeAutoLabel(source, 'palette', paletteLabel(palette), paletteLabel, (n) => BUILTIN_PALETTES.includes(n) || savedThemes.some((t) => t.name === n))), icon: <AutoIcon />, title: themePalette && (BUILTIN_PALETTES.includes(themePalette) || savedThemes.some((t) => t.name === themePalette)) ? `Automatic — the theme's palette, ${paletteLabel(themePalette)}. Pick another palette to override it.` : 'Automatic — follow the website palette (no palette pinned to the deck).' }] }, ...themeSelectGroups(savedMenu)]}
			/>
		</Field>
	);
	// The saved-theme manager travels WITH the Theme row, in Basic as in Look — it is how a
	// saved palette is deleted, and a Theme row without it strands one.
	const themeManager = (
		<>
			{savedThemes.length > 0 && (
				<SettingsBlock terms="manage saved palettes theme delete" className="mt-2 space-y-0.5">
					<div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">Manage saved</div>
					{savedThemes.map((t) => (
						<div key={t.id} className="group flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-[var(--accent-soft)]">
							<span className="size-3 shrink-0 rounded-full border border-border" style={{ background: t.essentials?.accent ?? 'var(--accent)' }} />
							<span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-heading)]">{t.label}</span>
							<button type="button" onClick={() => removeTheme(t)} aria-label={`Delete ${t.label}`} className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 hover:text-[var(--fail,#b3261e)] group-hover:opacity-100"><Trash2 className="size-3.5" /></button>
						</div>
					))}
				</SettingsBlock>
			)}
		</>
	);
	const colorModeField = (
		<Field setting="color-mode" desc="Light, dark, or follow something." find="color mode" help={<>The mode the deck opens in <strong>everywhere</strong> it's rendered. <strong>Light</strong> / <strong>Dark</strong> pin it. <strong>System</strong> follows the viewer's OS. <strong>Match site</strong> adopts the host — the website toggle here, the OS in a shared file. <strong>Theme default</strong> uses the theme's own mode. <strong>Print</strong> is ink on white, for paper.</>}>
			<CatalogSelect
				ariaLabel="Choose deck color mode"
				className="w-full"
				value={deckColorMode === 'default' ? AUTO_VALUE : deckColorMode}
				onValueChange={(v) => setDeckColorMode(v === AUTO_VALUE ? 'default' : (v as typeof deckColorMode))}
				groups={withAutoHead([{ options: (['light', 'dark', 'system', 'inherited', 'print'] as const).map((v) => ({ value: v, label: COLOR_MODE_META[v].label, icon: COLOR_MODE_META[v].icon })) }], { label: themeAutoLabel(source, 'color-mode', "Palette's own", (v) => COLOR_MODE_META[v as keyof typeof COLOR_MODE_META]?.label ?? v) }, { title: themeColorMode ? 'The color mode the theme recommends. Pick another mode to override it.' : 'The mode the palette was designed in.' })}
			/>
		</Field>
	);
	const sizeField = (
		<Field setting="size" desc="Slide shape and dimensions." find="size aspect ratio widescreen portrait square 16:9 4:3" help={<>16:9 is the default landscape. The portrait and square formats are for social and mobile — they change what fits on a slide, so check a dense slide after switching.</>}>
			<CatalogSelect
				ariaLabel="Choose deck size"
				className="w-full"
				// A hand-written size outside the list (`hd`, `mobile`) still shows as itself
				// rather than as an empty control.
				{...autoField(deckSize, DEFAULT_SIZE, setDeckSize, [{ options: [...SIZES, ...(SIZES.some((o) => o.value === deckSize) ? [] : [{ value: deckSize, label: deckSize }])].map((o) => ({ value: o.value, label: o.label, icon: <SizeChip size={o.value} /> })) }])}
			/>
		</Field>
	);
	const venueField = (
		<Field setting="venue" desc="Where it is seen." find="venue room projector hall conference huddle laptop phone tablet social scale" help={<>The type size for where the deck is seen. A 16:9 deck is sized for a room: Laptop 1x, Huddle 1.15x, Conference 1.3x, Hall 1.5x. A square, portrait or story deck is read in a hand, so it defaults to Phone, and its steps are set for its shape. A fixed setting, like zoom — a slide too full for it clips and is flagged, never shrunk.</>}>
			<CatalogSelect
				ariaLabel="Choose deck venue"
				className="w-full"
				value={deckVenue ?? AUTO_VALUE}
				onValueChange={(v) => setDeckVenue(v === AUTO_VALUE ? null : (v as VenueName))}
				groups={withAutoHead([{ options: venueOptionsFor(deckFamily).map((v) => ({ value: v.value, label: `${v.label} · ${v.scale}x`, hint: v.who, icon: optionGlyph('venue', v.value) })) }], { label: deckFamily === 'wide' ? 'Designed size' : `Phone · ${venueOption('phone', deckFamily)?.scale}x` })}
			/>
		</Field>
	);
	const typographyField = (
		<Field setting="typography" desc="The type set: faces, eyebrow and chart text." find="typography type font fonts face typeface serif sans heading body eyebrow ledger poster festival classic" help={<>A curated set chooses the heading and body faces, the eyebrow&apos;s voice and the chart&apos;s text together, so the layers stay apart. Classic is the default; a theme picks one, and this choice wins. <code>drawing: sketch</code> keeps its own hand type.</>}>
			<CatalogSelect
				ariaLabel="Choose deck typography"
				className="w-full"
				// Auto is the set the theme gives (classic with no theme); picking it drops the line.
				{...autoField(deckType, themeBaseline(source, 'typography') || 'classic', setDeckType, [{ options: TYPOGRAPHY_OPTIONS.map((o) => ({ value: o.value, label: o.label, hint: o.faces })) }])}
			/>
		</Field>
	);
	const pageNumbersField = (
		<Field setting="pagination" desc="Number every slide." find="page numbers pagination paginate"><Toggle label={settingLabel('pagination')} on={pageNumbers} onClick={togglePageNumbers} /></Field>
	);
	const logoField = (
		<TextRow setting="logo" desc="A path or URL to your mark." find="logo brand mark image" help={<>Drawn into the masthead of every slide. Point it at a file beside the deck (<code>./brand/mark.svg</code>) or a full URL. A local file is dropped from an in-browser export, which has no filesystem to copy it from — use a URL if the deck is going to be shared as a bundle.</>} value={logo} placeholder="e.g. ./brand/mark.svg" onCommit={setLogo} />
	);
	const deckSections: { value: DeckTab; label: string; keywords: string; body: () => React.ReactNode }[] = [
		{
			value: 'look',
			label: 'Look',
			keywords: 'appearance styling visual design surface',
			body: () => (
			<div>
				<TabNote>How the deck looks — its palette, light or dark, slide shape, and the surface behind your content.</TabNote>
				{themeField}
				{/* The saved-theme manager is a SIBLING of the Field, not a child: the Field's
				    control column is a right-aligned half-row, so a full-width list inside it
				    would sit beside the dropdown instead of beneath the setting. (The saved
				    FINISH list below was already shaped this way.) */}
				{themeManager}
				{deckThemeField}
				{colorModeField}
				{sizeField}
				{venueField}
				{typographyField}
				<Field setting="drawing" desc="Crisp, or hand-drawn." find="mode drawing sketch clean hand drawn" help={<>The rendering hand: <strong>Clean</strong> is the default; <strong>Sketch</strong> draws headings, boxes and rules by hand. Separate from Finish — the two combine.</>}>
					{/* How the slides are DRAWN (clean / sketch / sketch-headings) — a separate axis
					    from Finish (what paints behind). The two compose. Front-matter key `drawing:`. */}
					<CatalogSelect ariaLabel={`Choose ${settingLabel('drawing').toLowerCase()}`} className="w-full" {...autoField(activeDrawing(drawing).name, 'clean', setDrawing, [{ options: catalogOptions(DRAWINGS) }])} />
				</Field>
				{/* The deck's `finish:` line — ONE key, three words (name, strength, mask), so one group of three rows
				    (a row of three selects does not fit the half-row control column). */}
				<KeyGroup setting="finish" find="finish background texture gradient grain wash strength mask restraint dim fade opacity clear spotlight window">
				<Field setting="finish" axis="name" desc="A finish behind every slide." find="finish background texture gradient grain wash" help={<>A palette-blind layer stack — a soft gradient, wash or grain — painted behind the content. It follows whatever palette the deck is on, so it never fights the theme. Tune one in Foundry to save your own.</>}>
					<CatalogSelect
						ariaLabel="Choose finish"
						className="w-full"
						{...autoField(
							activeSavedFinish ? `finish-${activeSavedFinish.name}` : activeFinish(finish).name,
							activeFinish(finishWords(themeBaseline(source, 'finish')).name).name,
							setFinish,
							finishSelectGroups({
								heads: [{ value: 'none', label: 'None', swatch: finishSwatchFor('none') }],
								saved: savedFinishMenu,
								savedValue: (n) => `finish-${n}`,
							}),
						)}
					/>
				</Field>
				{finish !== 'none' && (
					<>
						<Field setting="finish" axis="strength" desc="How strongly the finish shows." find="finish strength restraint dim fade opacity" help={<>Dims the finish on every slide without changing it. <strong>Finish's own</strong> keeps whatever the finish was designed with. Written as <code>finish: atrium 40</code>; a slide can override it in its own settings.</>}>
							<CatalogSelect
								ariaLabel="Finish strength"
								value={deckFinishAxis.strength ?? AUTO_VALUE}
								onValueChange={(v) => setDeckFinishAxis('strength', v)}
								className="w-full"
								groups={withAutoHead([{ options: FINISH_STRENGTHS.map((n) => ({ value: n, label: n === 'full' ? '100%' : `${n}%` })) }], { label: "Finish's own" })}
							/>
						</Field>
						<Field setting="finish" axis="mask" desc="Where the finish shows." find="finish mask clear spotlight window" help={<><strong>Clear behind</strong> keeps the words on clean canvas, so the finish reads at the margins. A <strong>Window</strong> shows it in one spot only. <strong>No mask</strong> discards a finish's own clearance. Written as <code>finish: atrium clear</code>.</>}>
							<CatalogSelect
								ariaLabel="Finish mask"
								value={deckFinishAxis.mask ?? AUTO_VALUE}
								onValueChange={(v) => setDeckFinishAxis('mask', v)}
								className="w-full"
								groups={withAutoHead([{ options: FINISH_MASKS.map((m) => ({ value: m, label: m === 'clear' ? 'Clear behind' : m === 'open' ? 'No mask' : m === 'clear-footer' ? 'Clear the footer' : m === 'clear-hero' ? 'Clear footer and hero' : `Window ${m.slice(5).toUpperCase()}` })) }], { label: "Finish's own" })}
							/>
						</Field>
					</>
				)}
				</KeyGroup>
				{savedFinishes.length > 0 && (
					<SettingsBlock terms="manage saved finishes restraint delete" className="mt-2 space-y-0.5">
						<div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">Manage saved finishes</div>
						{savedFinishes.map((f) => (
							<div key={f.id} className="group flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-[var(--accent-soft)]">
								<span className="size-3 shrink-0 rounded-[3px] border border-border" style={{ ...finishSwatch(f.recipe) }} />
								<span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-heading)]">{f.label}</span>
								<button type="button" onClick={() => removeFinish(f)} aria-label={`Delete ${f.label}`} className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 hover:text-[var(--fail,#b3261e)] group-hover:opacity-100"><Trash2 className="size-3.5" /></button>
							</div>
						))}
					</SettingsBlock>
				)}
				{/* Card lift — the opt-in "Struck" elevation. A deck-wide surface toggle
				    alongside Finish; per-slide `_class: card-lift-on`/`card-lift-off` override. */}
				<Field setting="card-lift" desc="A soft shadow under card surfaces." find="card lift shadow elevation struck" help={<>The "Struck" elevation — a zero-blur shadow that lifts cards, KPI tiles and stats off the slide. It reads in both light and dark and survives the PDF export. A slide opts out with <code>_class: card-lift-off</code>.</>}><Toggle label="Card lift" on={lift} onClick={toggleLift} /></Field>
				{/* Chart finish — how every chart spends its color. Deck-wide here; a slide
				    overrides it from its own settings (`_class: chart-finish-*`). */}
				<Field setting="chart-finish" desc="How every chart spends its color." find="marks chart finish pigment etch tone color charts" help={<>How every chart on the deck spends its color. <strong>Pigment</strong> (the default) puts it in the body: full-strength, flat color. <strong>Etch</strong> puts it in the line: a whisper of color under a doubled edge. <strong>Tone</strong> puts it in value: one hue in stepped shades. Every mark keeps an ink edge, and the a11y palettes keep their patterns, under every finish. A slide overrides it with <code>_class: chart-finish-*</code>.</>}>
					<CatalogSelect ariaLabel={`Choose ${settingLabel('chart-finish').toLowerCase()}`} className="w-full" {...autoField(activeChartFinish(marks).name, DEFAULT_CHART_FINISH, setMarks, [{ options: catalogOptions(CHART_FINISHES) }])} />
				</Field>
				{/* The deck `agenda:` register — ONE line, two axes, so two rows (the Card tags pattern). */}
				<KeyGroup setting="agenda" find="agenda contents">
					{(['style', 'pages'] as const).map((axis) => {
						const meta = {
							style: { label: 'Style', desc: 'How every agenda in the deck looks.', find: 'agenda contents ledger circles checks toc', help: <>Contents reads as a contents page, circles as a track of stops, and checks as done, here and ahead. One slide keeps its own with <code>_class: agenda circles</code>, or <code>agenda-contents</code> to keep the contents style.</> },
							pages: { label: 'Page numbers', desc: 'On agendas filled from the dividers.', find: 'agenda page numbers references contents', help: <>An agenda with a heading and no list fills itself from the deck&apos;s dividers, each item with the page its section starts on. An agenda you write yourself is never changed.</> },
						}[axis];
						return (
							<Field key={axis} setting="agenda" axis={axis} desc={meta.desc} find={`${meta.label.toLowerCase()} ${meta.find}`} help={meta.help}>
								<CatalogSelect
									ariaLabel={`Choose agenda ${axis === 'style' ? 'style' : 'page numbers'}`}
									value={agendaWordsNow[axis] && agendaOptions(axis).includes(agendaWordsNow[axis] as string) ? (agendaWordsNow[axis] as string) : AUTO_VALUE}
									onValueChange={(v) => setAgendaWord(axis, v)}
									className="w-full"
									groups={withAutoHead([{ options: agendaOptions(axis).map((w) => ({ value: w, label: agendaLabel(w) })) }], { label: agendaLabel(axis === 'style' ? 'contents' : 'pages') })}
								/>
							</Field>
						);
					})}
				</KeyGroup>
				{/* The deck `card-tag:` register — ONE line, four axes, so four rows of one select each
				    (the finish pattern). Auto on every axis removes the key. */}
				<KeyGroup setting="card-tag" find="card tags label badge">
					{CARD_TAG_ROWS.map((row) => (
						<Field key={row.axis} setting="card-tag" axis={row.axis} desc={row.desc} find={`${row.label.toLowerCase()} ${row.find}`} help={row.help}>
							<CatalogSelect
								ariaLabel={row.label}
								value={deckTag[row.axis] ?? AUTO_VALUE}
								onValueChange={(v) => setDeckTag(row.axis, v)}
								className="w-full"
								groups={withAutoHead([{ options: CARD_TAG_AXES[row.axis].filter((w) => w !== row.native).map((w) => ({ value: w, label: cardTagOptionLabel(w), icon: tagGlyph(row.axis, w) })) }], { label: "Layout's own" })}
							/>
						</Field>
					))}
				</KeyGroup>
				<SubGroup label="Frame and fit">
					<Field setting="slide-corners" desc="Square or rounded slide corners." find="corners" help={<>Rounds the <strong>slide surface itself</strong> — a lighter, more screen-native frame. Square is the default. A slide opts back out with <code>_class: slide-corners-square</code>.</>}>
						<CatalogSelect ariaLabel={`Choose ${settingLabel('slide-corners').toLowerCase()}`} className="w-full" {...autoField(activeSlideCorners(corners).name, activeSlideCorners(themeBaseline(source, 'slide-corners')).name, setCorners, [{ options: catalogOptions(SLIDE_CORNERS, glyphs('slide-corners')) }])} />
					</Field>
					<Field setting="claim" desc="How much frame content sits inside." find="claim" help={<>How much of the slide the content claims. <strong>Framed</strong> is the standard margin. <strong>Quiet</strong> pulls the frame back for dense or serial slides, <strong>Hero</strong> pushes it out for a statement, and <strong>Bleed</strong> runs content to the edges with no frame at all.</>}>
						<CatalogSelect ariaLabel="Choose claim" className="w-full" {...autoField(activeClaim(claim).name, 'framed', setClaim, [{ options: catalogOptions(CLAIMS) }])} />
					</Field>
					<KeyGroup setting="align" find="align alignment">
						<Field setting="align" axis="vertical" desc="Where content sits between the title and the floor." find="align up and down align vertical top middle bottom spread fill cards rows center" help={<><strong>Auto</strong> lets each layout choose. Written as <code>align: bottom</code>; a slide overrides it with <code>_class: align-top</code>.</>}>
							<CatalogSelect ariaLabel="Choose vertical alignment" value={deckAlign.v?.name ?? AUTO_VALUE} onValueChange={setAlignAxis('v')} className="w-full" groups={withAutoHead([{ options: catalogOptions(ALIGN_VERTICAL, glyphs('alignV')) }], { label: "Layout's own" }, { title: 'Each layout decides (no up-and-down word in align:).' })} />
						</Field>
						<Field setting="align" axis="horizontal" desc="Where content sits between the edges." find="align side to side align horizontal left center right full" help={<><strong>Auto</strong> lets each layout choose. <code>align: center</code> alone centers both ways; a slide overrides it with <code>_class: align-right</code>.</>}>
							<CatalogSelect ariaLabel="Choose horizontal alignment" value={deckAlign.h?.name ?? AUTO_VALUE} onValueChange={setAlignAxis('h')} className="w-full" groups={withAutoHead([{ options: catalogOptions(ALIGN_HORIZONTAL, glyphs('alignH')) }], { label: "Layout's own" }, { title: 'Each layout decides (no side-to-side word in align:).' })} />
						</Field>
					</KeyGroup>
					<Field setting="fit" desc="What the engine may do to make a slide fit." find="fit guards trim overflow heal report split cut strict loose measure pack" help={<><strong>Measure and split</strong> (the default) measures each slide: one that fits stays one page, and one that overflows splits into as many items a page as fit. It never changes the type size — a venue is a fixed setting. <strong>Split by count</strong> splits by a set number of items a page, without measuring. <strong>Split by count and trim</strong> also lets the engine cut the tail of text that does not fit. <strong>Report only</strong> changes nothing: a slide that does not fit is clipped and flagged. A slide overrides it with <code>_class: fit-report</code>, <code>fit-heal</code> or <code>fit-trim</code>.</>}>
						<CatalogSelect ariaLabel="Choose how slides fit" className="w-full" {...autoField(fit, 'pack', setFit, [{ options: catalogOptions(FIT, glyphs('fit')) }])} />
					</Field>
				</SubGroup>
			</div>
			),
		},
		{
			value: 'chrome',
			label: 'Chrome',
			keywords: 'furniture repeats on every slide',
			body: () => (
			<div>
				<TabNote>The furniture that repeats on every slide — running header and footer, page numbers, the section rail, and your logo.</TabNote>
				<TextRow setting="header" desc="The line along the top. Blank hides it." find="header running title chrome" help={<>A deck title or client name, repeated on every slide. Any slide can hide it on its own with <code>_class: no-header</code>.</>} value={headerText} placeholder={`e.g. ${deckTitle}`} onCommit={setHeaderText} />
				<TextRow setting="footer" desc="The line along the bottom. Blank hides it." find="footer running confidential chrome" help={<>A confidentiality or source line, repeated on every slide. Any slide can hide it on its own with <code>_class: no-footer</code>.</>} value={footerText} placeholder="e.g. Confidential" onCommit={setFooterText} />
				{pageNumbersField}
				<Field setting="progress-track" desc="Where you are, one mark per section." find="section rail progress no-progress progress-track" help={<>One mark per section, the current one lit; dividers show it larger. Drawn on its own from three sections and fifteen slides.</>}><Toggle label={settingLabel('progress-track')} on={deckRail} onClick={toggleDeckRail} /></Field>
				{deckRail && (
					// A SCOPE for the same reason as the logo's: `Position` and `Style` do not say "rail".
					<SettingsScope label={settingLabel('progress-track')} keywords="section rail progress dots line bar progress-track" className={KEY_AXES}>
						{(['placement', 'style'] as const).map((axis) => {
							const meta = {
								placement: { label: 'Position', desc: railWords.placement === 'center' ? 'A long footer line shortens.' : railWords.placement === 'edge' ? 'Upright, mid-height.' : 'Beside the page number.', help: <>One slide can move its own with <code>_class: progress-track-edge</code>.</> },
								style: { label: 'Style', desc: railWords.style === 'line' ? 'One segment per section.' : 'One dot per section.', help: <>The current section is lit in either.</> },
							}[axis];
							return (
								<Field key={axis} setting="progress-track" axis={axis} desc={meta.desc} find={meta.label.toLowerCase()} help={meta.help}>
									<CatalogSelect
										ariaLabel={`Choose ${settingLabel('progress-track').toLowerCase()} ${settingLabel('progress-track', axis).toLowerCase()}`}
										value={railWords[axis] && progressTrackOptions(axis).includes(railWords[axis] as string) ? (railWords[axis] as string) : AUTO_VALUE}
										onValueChange={(v) => setRailWord(axis, v)}
										className="w-full"
										groups={withAutoHead(
											[{ options: progressTrackOptions(axis).map((w) => ({ value: w, label: progressTrackLabel(w) })) }],
											{ label: axis === 'placement' ? progressTrackLabel('right') : progressTrackLabel('dots') },
										)}
									/>
								</Field>
							);
						})}
					</SettingsScope>
				)}
				{logoField}
				{/* The logo modifiers mean nothing without a logo, so they stay hidden
				    until one is set — otherwise the tab opens with dead rows. */}
				{logo.trim() !== '' && (
					// A SCOPE, not a bare marked div: these rows are `Position`, `Color`, `Size` and
					// `Show on`, and not one of them says "logo" — so searching the word that is the
					// entire reason they exist must keep all four.
					<SettingsScope label={settingLabel('logo')} keywords="brand mark image" className={KEY_AXES}>
						{(['placement', 'color', 'size', 'scope'] as const).map((axis) => {
							const meta = {
								placement: { label: 'Position', desc: logoWords.placement ? (LOGO_PLACEMENT_HIDES[logoWords.placement] ?? '') : 'Top right, beside the header.', help: <>Which of the six berths the logo sits in: a corner, or the top or bottom center. Whatever chrome lives in that band stands down so the mark never overlaps it — the brand wins. Written as one word on the <code>logo:</code> line.</> },
								color: { label: 'Color', desc: 'Auto, or a palette color.', help: <><strong>Auto</strong> keeps the faint watermark that flips on dark slides. A palette color recolors the mark from the palette and follows light and dark on its own; the blends mix two roles evenly. <strong>Original colors</strong> keeps the file's own colors with nothing behind them; the plate is a separate word on the <code>logo:</code> line.</> },
								size: { label: 'Size', desc: 'Small, medium or large.', help: <>Scales the mark — medium is the default size.</> },
								scope: { label: 'Show on', desc: 'Every slide, or just the cover.', help: <>The title slide only means the deck's first slide and any slide using the <code>title</code> layout. One slide can hide the logo with <code>_class: no-logo</code>.</> },
							}[axis];
							return (
								<Field key={axis} setting="logo" axis={axis} desc={meta.desc} find={meta.label.toLowerCase()} help={meta.help}>
									<CatalogSelect
										ariaLabel={`Choose ${settingLabel('logo').toLowerCase()} ${settingLabel('logo', axis).toLowerCase()}`}
										value={logoWords[axis] && (axis === 'placement' || logoWords[axis] !== logoWordsOf(axis)[0]) ? (logoWords[axis] as string) : AUTO_VALUE}
										onValueChange={(v) => setLogoWord(axis, v)}
										className="w-full"
										// Placement's Auto is the ABSENCE of a word (top right, beside the header),
										// which no listed word gives: naming `top-right` also clears the header.
										groups={withAutoHead(
											[{ options: logoWordOptions(axis).map((w) => ({ value: w, label: axis === 'placement' && w === 'top-right' ? 'Top right, header clear' : logoWordLabel(w), icon: logoGlyph(axis, w) })) }],
											{ label: axis === 'placement' ? 'Top right' : axis === 'color' ? 'Watermark' : logoWordLabel(logoWordsOf(axis)[0]) },
										)}
									/>
								</Field>
							);
						})}
					</SettingsScope>
				)}
				<TextRow setting="meta" desc="Small print in the masthead bay." find="meta line" help={<>The status line beside the heading — a date, a document number, a review stage. Distinct from the footer: it belongs to the masthead, so it sits with the title rather than at the foot of the slide.</>} value={metaLine} placeholder="e.g. Q3 FY26 · Board review" onCommit={setMetaLine} />
			</div>
			),
		},
		{
			value: 'content',
			label: 'Content',
			keywords: 'switches parts inside',
			body: () => (
			<div>
				<TabNote>Parts the engine draws inside each slide's content — the ruled note, the heading period, a table's row label, the pane spine and chart callouts. Any slide can override each one in its own Content settings.</TabNote>
				{CONTENT_SWITCHES.map((sw) => {
					const state = deckSwitchState(sw);
					return (
						<Field key={sw.name} label={sw.label} desc={sw.desc} help={sw.help} find={`no-${sw.name} with-${sw.name}`}>
							{sw.tri ? (
								<CatalogSelect
									ariaLabel={`Choose ${sw.label.toLowerCase()}`}
									className="w-full"
									value={state ?? AUTO_VALUE}
									onValueChange={(v) => setDeckSwitch(sw, v === AUTO_VALUE ? null : (v as SwitchState))}
									groups={withAutoHead([{ options: [{ value: 'on', label: sw.on ?? 'On' }, { value: 'off', label: sw.off ?? 'Off' }] }], { label: sw.auto })}
								/>
							) : (
								<Toggle label={sw.label} on={state !== 'off'} onClick={() => setDeckSwitch(sw, state === 'off' ? null : 'off')} />
							)}
						</Field>
					);
				})}
			</div>
			),
		},
		{
			value: 'general',
			label: 'General',
			keywords: 'structure setup basics about this deck',
			body: () => (
			<div>
				<TabNote>What this deck is and how it's put together — set once, mostly at the start.</TabNote>
				<TextRow
					setting="title"
					desc="What this deck is called."
					find="deck name"
					help={<>Used in the deck switcher, in Share, and as the export filename. {deckNameOverride.trim() ? <>Clear the field to go back to following the cover heading.</> : <>Right now it follows the cover heading (“{deckTitle}”) — type a name here only when the shelf name isn't what belongs on the title slide.</>}</>}
					value={deckNameOverride}
					placeholder="Follows the cover heading"
					onCommit={setDeckName}
				/>
				<TextRow
					setting="author"
					desc="Who wrote this deck."
					find="author name byline creator metadata"
					help={<>Goes into every export's details, as the PDF's Author and the web page's author tag. It never shows on a slide. {accountNameText ? <>While you are signed in, an empty field offers your Google name: press Enter to keep it.</> : <>Blank leaves the exports without an author.</>}</>}
					value={deckAuthorText}
					placeholder={accountNameText || 'e.g. Ada Lovelace'}
					suggestion={accountNameText}
					onCommit={setDeckAuthor}
				/>
				<Field setting="lang" desc="The deck's language." find="language" help={<>Two things at once: the document language carried into every export and read-aloud, and the language the AI writes content in (unless <strong>AI writes in</strong> below says otherwise). <strong>Auto</strong> (the link icon) inherits the workspace default. English only for now.</>}>
					<LanguageSelect
						value={deckLang || LANG_AUTO}
						ariaLabel="Choose deck language"
						includeAuto
						autoLabel={`Automatic — ${langDisplay(workspaceLang)}`}
						resolvedAuto={langDisplay(workspaceLang)}
						onValueChange={setDeckLang}
					/>
				</Field>
				<Field setting="ai-lang" desc="The language of AI-written content." find="ai writes in ai-lang output language spelling" help={<>The language the AI drafts and rewrites this deck in, when it should differ from the deck's own — say a US deck whose client copy is in British spelling. <strong>Auto</strong> (the link icon) follows the deck language above.</>}>
					<LanguageSelect
						value={deckAiLang || LANG_AUTO}
						ariaLabel={`Choose ${settingLabel('ai-lang')}`}
						includeAuto
						autoLabel={`Automatic — ${langDisplay(deckLang || workspaceLang)}`}
						resolvedAuto={langDisplay(deckLang || workspaceLang)}
						onValueChange={setDeckAiLang}
					/>
				</Field>
				<Field setting="split" desc="Headings, or --- dividers." find="new slide on split divider break" help={<>How the markdown body divides into slides. <strong>Headings</strong> (the default) starts a slide at each <code>##</code>, so the deck needs no separators — a <code>---</code> still works. <strong>Dividers</strong> splits only on <code>---</code>.</>}>
					<CatalogSelect ariaLabel="Choose how slides split" className="w-full" {...autoField(slideSplit, 'headings', setSlideSplit, [{ options: [{ value: 'headings', label: 'Each ## heading', icon: optionGlyph('split', 'headings') }, { value: 'rule', label: '--- dividers only', icon: optionGlyph('split', 'rule') }] }])} />
				</Field>
				<Field setting="inline-code" desc={'Draw {LABEL} pills and [x] marks in inline code.'} find="inline pills and marks" help={<>On by default: <code>{'`{STABLE, c2}`'}</code> draws a pill and <code>{'`[x]`'}</code> draws a state disc, anywhere inline code goes. Turn it off and <strong>every</strong> single-backtick span stays literal text — the switch to reach for when a deck written elsewhere says <code>[x]</code> or <code>{'{LABEL}'}</code> in its prose and you want none of it interpreted. For a single span, escape it instead: <code>{'`\\[x]`'}</code>.</>}><Toggle label={settingLabel('inline-code')} on={inlineCodeRich} onClick={toggleInlineCode} /></Field>
				<Field setting="glossary" desc="Append a glossary slide." find="auto-glossary" help={<>Builds a reference appendix from the <strong>definitions</strong> in your deck’s terms (Speech ▸ Terms). It shows in the live preview — but only once at least one term carries a definition, so nothing appears until then.</>}><Toggle label="Auto-glossary" on={glossaryOn} onClick={toggleGlossary} /></Field>
				<TextRow setting="class" desc="A modifier applied to every slide." find="default slide class" help={<>Space-separated modifiers stamped on every slide — e.g. <code>safe</code>. Color belongs to <strong>Color Mode</strong>, which supersedes a <code>dark</code>/<code>light</code> token here, and a layout name is ignored outright. The Section rail toggle and the Content tab own their tokens in this key, so those are not shown here.</>} value={deckClass} placeholder="e.g. safe" onCommit={setDeckClass} />
				{/* Developer — the two preview-only authoring aids. They used to be a footer
				    disclosure hanging below the tab strip; they are facts about this deck like
				    everything else here, so they live in General's own "more" instead. */}
				<SubGroup label="Developer">
					{/* Plain prose, not a `SettingsBlock`: it is the subgroup's framing line, and
					    `SubGroup` already disappears under search when nothing inside it matched — so
					    this shows exactly when a developer row it frames is on screen. */}
					<p className="mb-2 text-[11px] leading-snug text-muted-foreground">Aids while you write. Preview-only — none of this appears in the export.</p>
					<Field label="Inline validation" desc="Flag unknown layouts as you type." find="inline validation developer lint editor"><Toggle label="Inline validation" on={validation} onClick={() => { setValidation((v) => { notify(v ? 'Inline validation off.' : 'Inline validation on — unknown layouts are flagged again.'); return !v; }); }} /></Field>
					{/* Debug overlay — outlines every box by layout mode and labels the
					    structural ones on hover; `always` pins them. A deck setting (`debug:`
					    front matter), preview-only, stripped from every export.
					    engineering/decisions/2026-07-01-debug-bounding-boxes.md */}
					<Field setting="debug" desc="Outline every layout box." find="debug overlay developer boxes grid flex" help={<>Outlines each box by layout mode (grid / flex / flow) and labels the structural ones. <strong>Verbose</strong> adds the class and box levers. Stripped from every export, so it can safely ride in the deck.</>}>
						<CatalogSelect
							ariaLabel="Debug overlay"
							className="w-full"
							value={debugValue ? (DEBUG_OPTIONS.find((o) => o.label === debugLabel)?.value ?? debugValue) : AUTO_VALUE}
							onValueChange={(v) => setDebug(v === AUTO_VALUE ? null : v)}
							// An unrecognized hand-typed value is listed as itself, so the control still shows it.
							groups={withAutoHead(
								[{ options: [...DEBUG_OPTIONS, ...(debugValue && !DEBUG_OPTIONS.some((o) => o.label === debugLabel) ? [{ value: debugValue, label: debugValue }] : [])].map((o) => ({ value: o.value, label: o.label, icon: optionGlyph('debug', o.value) })) }],
								{ label: 'Off' },
							)}
						/>
					</Field>
				</SubGroup>
			</div>
			),
		},
		{
			value: 'brand',
			label: 'Accent',
			// NOT 'color': the decision note's §4 contract is that keywords name what a section
			// is FOR in words ITS ROWS DO NOT ALREADY CARRY, and this section's Spectrum row
			// says "color" itself. Measured on the live panel: "color" returned ELEVEN rows —
			// the whole Accent section, because the section matched as a whole — when the two
			// rows actually about color (Theme, Color mode) were going to match on their own.
			// The same shape as the "page"/Chrome bug §4 was written after.
			keywords: 'white label client',
			body: () => (
			<div>
				<TabNote>Where your accent shows. Set the palette accent to a client's brand color and everything here follows it, white-labeling the deck.</TabNote>
				{/* The three spectrum keys, one row per axis (lib/core/resolve-spectrum.js). Set the palette accent
				    to a client's brand and Solid follows. */}
				<Field setting="spectrum" desc="The stripe along the slide edge." find="spectrum spectrum rainbow brand bar" help={<>The colored stripe on each slide's edge (a divider shows it as a left rail). <strong>Rainbow</strong> is the default; <strong>Solid accent</strong> repaints it in the palette accent — set that accent to a client's brand color to white-label the deck. Written as one line, <code>spectrum:</code>, one word per row below.</>}>
					<CatalogSelect ariaLabel="Choose spectrum style" className="w-full" {...autoField(spectrumStyle, spectrumAuto('spectrum', 'style'), setSpectrumWord('spectrum', 'style', 'Spectrum'), [{ options: catalogOptions(SPECTRA) }])} />
				</Field>
				{spectrumStyle !== 'off' && (
					<SettingsScope label={settingLabel('spectrum')} keywords="spectrum stripe edge weight bar" className={KEY_AXES}>
						<Field setting="spectrum" axis="edge" desc="Which edge the stripe sits on." find="spectrum edge" help={<>Top by default. The slide's content stays where it is on every edge.</>}>
							<CatalogSelect ariaLabel="Choose spectrum edge" className="w-full" {...autoField(spectrumWord('spectrum', 'edge'), spectrumAuto('spectrum', 'edge'), setSpectrumWord('spectrum', 'edge', 'Spectrum edge'), [{ options: catalogOptions(SPECTRUM_EDGES, glyphs('edge')) }])} />
						</Field>
						<Field setting="spectrum" axis="weight" desc="How thick the stripe is." find="spectrum weight" help={<>Regular by default; a one-pixel hairline, or a thick stripe. The slide's content stays where it is.</>}>
							<CatalogSelect ariaLabel="Choose spectrum weight" className="w-full" {...autoField(spectrumWord('spectrum', 'weight'), spectrumAuto('spectrum', 'weight'), setSpectrumWord('spectrum', 'weight', 'Spectrum weight'), [{ options: catalogOptions(SPECTRUM_WEIGHTS) }])} />
						</Field>
					</SettingsScope>
				)}
				<Field setting="card-spectrum" desc="A stripe on each card." find="card spectrum card rail spectrum" help={<>Its own style, never copied from the slide edge. Off by default; Rainbow, Solid, Duo or Mono turns it on. Written as one line, <code>card-spectrum:</code>.</>}>
					<CatalogSelect ariaLabel="Choose card spectrum" className="w-full" {...autoField(cardSpectrumStyle, spectrumAuto('card-spectrum', 'style'), setSpectrumWord('card-spectrum', 'style', 'Card spectrum'), [{ options: catalogOptions(CARD_SPECTRA) }])} />
				</Field>
				{cardSpectrumStyle !== 'off' && (
					<SettingsScope label={settingLabel('card-spectrum')} keywords="card rail spectrum edge weight" className={KEY_AXES}>
						<Field setting="card-spectrum" axis="edge" desc="Which edge of each card." find="card spectrum edge" help={<>Left by default.</>}>
							<CatalogSelect ariaLabel="Choose card spectrum edge" className="w-full" {...autoField(spectrumWord('card-spectrum', 'edge'), spectrumAuto('card-spectrum', 'edge'), setSpectrumWord('card-spectrum', 'edge', 'Card spectrum edge'), [{ options: catalogOptions(CARD_SPECTRUM_EDGES, glyphs('edge')) }])} />
						</Field>
						<Field setting="card-spectrum" axis="weight" desc="How thick each card's stripe is." find="card spectrum weight" help={<>Regular by default; a hairline, or a thick stripe.</>}>
							<CatalogSelect ariaLabel="Choose card spectrum weight" className="w-full" {...autoField(spectrumWord('card-spectrum', 'weight'), spectrumAuto('card-spectrum', 'weight'), setSpectrumWord('card-spectrum', 'weight', 'Card spectrum weight'), [{ options: catalogOptions(SPECTRUM_WEIGHTS) }])} />
						</Field>
					</SettingsScope>
				)}
				<Field setting="trim-spectrum" desc="Accent on in-content details." find="trim spectrum structural trim" help={<>The style of table rails, the timeline spine, code strips and <code>hr</code>, never copied from the slide edge. <strong>Quiet</strong> (the default) keeps those an accent-tinted hairline. Written as <code>trim-spectrum:</code>.</>}>
					<CatalogSelect ariaLabel="Choose trim spectrum" className="w-full" {...autoField(spectrumWord('trim-spectrum', 'style'), spectrumAuto('trim-spectrum', 'style'), setSpectrumWord('trim-spectrum', 'style', 'Trim spectrum'), [{ options: catalogOptions(TRIM_SPECTRA) }])} />
				</Field>
				<Field setting="heading-rule" desc="The underline under a heading." find="heading rule" help={<>A full hairline, a short rule, an accent segment, or none. <strong>Auto</strong> draws one only where the masthead already does.</>}>
					<CatalogSelect ariaLabel="Choose heading rule" className="w-full" {...autoField(activeHeadingRule(headingRule).name, activeHeadingRule(themeBaseline(source, 'heading-rule')).name, setHeadingRule, [{ options: catalogOptions(HEADING_RULES) }])} />
				</Field>
				<Field setting="eyebrow" desc="The mark on the kicker line." find="eyebrow" help={<>The kicker is the small line above a heading, set in the type set's italic (Look → Typography). This is the mark that leads it — a dot, stroke, arrow, underline, or plain.</>}>
					<CatalogSelect ariaLabel="Choose eyebrow" className="w-full" {...autoField(activeEyebrow(eyebrow).name, activeEyebrow(themeBaseline(source, 'eyebrow')).name, setEyebrow, [{ options: catalogOptions(EYEBROWS) }])} />
				</Field>
				<Field setting="headline-align" desc="Auto, or pin left / center / right." find="headline alignment" help={<>Aligns the whole framing cluster together — eyebrow, heading, rule, subtitle, note, key insight, caption. <strong>Auto</strong> keeps each layout's own default.</>}>
					<CatalogSelect ariaLabel="Choose headline alignment" className="w-full" {...autoField(activeHeadlineAlign(headline).name, activeHeadlineAlign(themeBaseline(source, 'headline-align')).name, setHeadline, [{ options: catalogOptions(HEADLINE_ALIGNS, glyphs('align')) }])} />
				</Field>
				{(stampVocab.boardroom.length > 0 || stampVocab.range.length > 0 || statusShapeVocab.length > 0) && <SubGroup label="Badges">
					{(stampVocab.boardroom.length > 0 || stampVocab.range.length > 0) && (
						<Field setting="stamp-shape" desc="The shape a state badge renders in." find="stamp shape" help={<>Sets the default shape for every state badge in the deck — the Draft / Confidential markers a slide carries. <strong>Boardroom</strong> holds the restrained set; <strong>More</strong> is the wider range. A slide overrides it in its own settings.</>}>
							<CatalogSelect
								ariaLabel="Choose stamp shape"
								className="w-full"
								{...autoField(stampShapeFM, DEFAULT_STAMP_SHAPE, setStampShapeFM, [
									{ label: 'Boardroom', options: stampVocab.boardroom.map((n) => ({ value: n, label: cap(n), icon: optionGlyph('stamp-shape', n) })) },
									...(stampVocab.range.length ? [{ label: 'More', options: stampVocab.range.map((n) => ({ value: n, label: cap(n), icon: optionGlyph('stamp-shape', n) })) }] : []),
								])}
							/>
						</Field>
					)}
					{statusShapeVocab.length > 0 && (
						<Field setting="status-shape" desc="How a review tone shows." find="tone shape" help={<>Sets the default shape for pass / warn / fail tones across the deck — a side <strong>rail</strong>, a full <strong>edge</strong>, or a soft <strong>glow</strong>. A slide overrides it in its own settings.</>}>
							<CatalogSelect
								ariaLabel={`Choose ${settingLabel('status-shape').toLowerCase()}`}
								className="w-full"
								{...autoField(statusShapeFM, DEFAULT_STATUS_SHAPE, setStatusShapeFM, [{ options: statusShapeVocab.map((t) => { const n = t.replace('tone-', ''); return { value: n, label: cap(n), icon: optionGlyph('status-shape', n) }; }) }])}
							/>
						</Field>
					)}
				</SubGroup>}
			</div>
			),
		},
		{
			// The `image-card:` register: the text card on every image slide that floats its words
			// over the photo. Its own tab, not a Look sub-group: five controls that act on one
			// component, which an author reaches for while laying out photo slides.
			value: 'image',
			label: 'Image',
			keywords: 'image photo picture full-bleed statement card text placement opacity ink size compact',
			body: () => (
			<div>
				<TabNote>The text card on every photo slide that floats its words over the picture (<code>image full-bleed</code>, <code>image statement</code>). A slide can change any one of these in its own Image tab.</TabNote>
				<KeyGroup setting="image-card" find="image card photo text">
				{IMAGE_CARD_ROWS.map((row) => (
					<Field key={row.axis} setting="image-card" axis={row.axis} desc={row.desc} find={`${row.label.toLowerCase()} ${row.find}`} help={row.help}>
						{row.axis === 'backing' ? (
							<CardBackingControl
								ariaLabel={row.label}
								word={deckImage.backing}
								inheritedWord={undefined}
								autoLabel={`Auto: ${IMAGE_CARD_DEFAULT_LABEL.backing}`}
								onChange={(w) => setDeckImage('backing', w ?? AUTO_VALUE)}
							/>
						) : (
						<CatalogSelect
							ariaLabel={row.label}
							value={row.axis === 'ink' ? (deckImage.ink ?? AUTO_VALUE) : autoSelected(deckImage[row.axis], imageCardWords(row.axis)[0])}
							onValueChange={(v) => setDeckImage(row.axis, v)}
							className="w-full"
							// Ink has no default word (each layout picks its own), so its head names no
							// option; every other axis's head is its first word, the kernel's default.
							groups={withAutoHead(
								[{ options: imageCardWords(row.axis).map((w) => ({ value: w, label: imageCardOptionLabel(w), icon: imageGlyph(row.axis, w) })) }],
								row.axis === 'ink' ? { label: IMAGE_CARD_DEFAULT_LABEL.ink } : { value: imageCardWords(row.axis)[0] },
							)}
						/>
						)}
					</Field>
				))}
				</KeyGroup>
			</div>
			),
		},
		{
			value: 'motion',
			label: 'Motion',
			keywords: 'animation movement transition',
			body: () => (
			<div>
				<TabNote>How charts animate on the live surfaces (Studio, Present) — they play once when a slide is shown. Preview-only: it changes nothing in the exported PDF or PPTX, and any slide can override it.</TabNote>
				<Field setting="motion" desc="Animate charts in this deck." find="play" help={<>Off keeps every chart static. A single slide can still force motion on or off in its own settings.</>}>
					<Toggle label="Chart motion" on={motionPlay} onClick={toggleMotionPlay} />
				</Field>
				{/* Only meaningful once motion is on: with it off, the exported player is still anyway. */}
				{motionPlay && (
					<Field setting="player-motion" desc="Ship the motion, or still charts." find="in the exported player player-motion export offline file" help={<>The offline player file you send carries the chart motion by default. Turn this off to send still charts, which keeps the file smaller. Motion stays on when you present.</>}>
						<Toggle label={settingLabel('player-motion')} on={playerMotion} onClick={togglePlayerMotion} />
					</Field>
				)}
				<Field setting="motion-style" desc="How a chart moves in." find="style" help={<><strong>Build</strong> reveals in reading order, <strong>Together</strong> fades everything in at once, <strong>Rise</strong> lifts marks into place.</>}>
					<CatalogSelect ariaLabel="Choose motion style" className="w-full" {...autoField(activeMotionStyle(motionStyle).name, 'build', setMotionStyleFM, [{ options: catalogOptions(MOTION_STYLE_ENTRIES) }])} />
				</Field>
				<Field setting="motion-speed" desc="How fast the build runs." find="speed" help={<><strong>Auto</strong> paces to the chart's size, so a big chart doesn't crawl and a small one doesn't flash past.</>}>
					<CatalogSelect ariaLabel="Choose motion speed" className="w-full" {...autoField(activeMotionSpeed(motionSpeed).name, 'auto', setMotionSpeedFM, [{ options: catalogOptions(MOTION_SPEED_ENTRIES, glyphs('speed')) }])} />
				</Field>
				{/* The three controls above state the deck's INTENT; this states the CONSEQUENCE —
				    which slides the engine can actually animate and whether the motion earns its
				    place. Both halves answer the same question, which is why they share a tab. */}
				<SettingsBlock terms="motion targets which slides animate charts review">
				<MotionTargets
					targets={motionTargets}
					onGoToSlide={(slide) => goToChunk(slide - 1, { origin: 'motion' })}
					onTurnOff={(t) => motionOff(`Motion off for slide ${t.slide}`, [t])}
					onTurnOffAllFlagged={() => {
						const flagged = motionTargets.filter((t) => t.verdict === 'review');
						if (!flagged.length) return;
						motionOff(`Motion off for ${flagged.length} slides`, flagged);
					}}
				/>
				</SettingsBlock>
			</div>
			),
		},
		{
			value: 'speech',
			label: 'Speech',
			keywords: 'read aloud narration voice tts audio delivery guide gesture terms pronounce pronunciation acronyms lexicon glossary',
			body: () => (
			<div>
				<TabNote>Teach read-aloud how to say tricky words, names, symbols and acronyms. The slide keeps them as written; only the voice and its captions change.</TabNote>
				<Field setting="pace" desc="How long a slide holds before speaking." find="pace" help={<>The rhythm a self-presenting deck keeps. <strong>Brisk</strong> for a demo or an audience that knows the material, <strong>Natural</strong> for boardroom delivery, <strong>Deliberate</strong> for a technical audience or one reading in a second language.</>}>
					<CatalogSelect ariaLabel="Choose pace" className="w-full" {...autoField(pace, DEFAULT_PACE, setPace, [{ options: PACE_NAMES.map((n: string) => ({ value: n, label: cap(n), icon: optionGlyph('pace', n) })) }])} />
				</Field>
				<Field setting="delivery" desc="How much the Guide gestures as it speaks." find="delivery guide gesture cursor ink focus restrained expressive somber narration" help={<>How the narrated Guide points at what it is saying. <strong>Restrained</strong> highlights each part the narration names, with no cursor — for a boardroom, or a board member reading the file alone. <strong>Expressive</strong> leads with the cursor and draws ink — for a sales room, a talk or a lesson. <strong>Somber</strong> shows no cursor and gestures once, on the slide's key point — for bad news. Saved with the deck as <code>delivery:</code>, so it plays the same wherever it is opened.</>}>
					<CatalogSelect ariaLabel="Choose delivery" className="w-full" {...autoField(delivery, DEFAULT_DELIVERY, setDelivery, [{ options: DELIVERY_NAMES.map((n: string) => ({ value: n, label: cap(n), icon: optionGlyph('delivery', n) })) }])} />
				</Field>
				<InspGroup icon={<BookMarked className="size-3.5" />} label="Terms" desc="How a word, name, acronym or symbol is said, what it stands for, and a glossary definition. The slide keeps the word as written." last>
					<React.Suspense fallback={null}>
						<TermsEditor key={deck.id} terms={terms} deck={source} onChange={setTerms} lang={deckLang || undefined} />
					</React.Suspense>
				</InspGroup>
			</div>
			),
		},
		{
			// What loads a plugin for this deck, and the deck's `plugins:` import list
			// (PluginsSettings.tsx; plugin-system §9 decision 6).
			value: 'plugins',
			label: 'Plugins',
			keywords: PLUGIN_TAB_KEYWORDS,
			body: () => (
			<div>
				<TabNote>What this deck can render beyond Markdown, and why each is on. Every shipped plugin is on by default; listing one writes it into the deck's <code>plugins:</code> line, so the deck names what it needs wherever it is opened. A list only adds — it never turns a plugin off.</TabNote>
				<React.Suspense fallback={null}>
					<PluginsSettings source={source} onWrite={settingsWrite} installed={localPlugins} stamp={codeStamp} onRemove={removePlugin} />
				</React.Suspense>
			</div>
			),
		},
	];
	deckSectionIdsRef.current = deckSections.map((d) => d.value);

	// THE SETTINGS PANEL IS KEPT MOUNTED once shown (settings-dock.tsx; the phone's persistent
	// sheet), because its theme tiles are live previews and WebKit never frees a preview document
	// whose frame is destroyed. What used to reset by remounting resets on each show instead: the
	// show counters below key the content, and the deck scroller returns to the top
	// (`ScrollTopOnMount`, keyed on the same counter).
	const settingsShown = inspectorOpen && (mobile ? view === 'compose' : effectiveStop === 'craft');
	// Live: say which settings panel is open and in view, and which section is showing. Only what a person can SEE is
	// reported: a section tab is not on screen in the Basic tier or the flat list, and a panel kept mounted behind
	// another is not open to them.
	useViewKey('inspector', settingsShown ? (activeSettings ?? 'none') : 'none');
	useViewKey('section', settingsShown && activeSettings === 'deck' && settingsTier === 'advanced' && settingsView === 'group' ? deckTab : null);
	// THE PANE'S RESET (§3d of 2026-11-15-one-side-pane.md): it undoes this visit. The Slide body owns its
	// baseline and reports here; Deck settings keeps a visit (below): the deck as the pane found it, and the
	// front-matter keys the pane's own writes changed since.
	const [slideReset, setSlideReset] = React.useState<{ dirty: boolean; reset: () => void } | null>(null);
	const [deckVisit, setDeckVisit] = React.useState<{ key: string; base: string; touched: Set<string> } | null>(null);
	const settingsShows = useShowCount(settingsShown);
	const deckShows = useShowCount(settingsShown && inspectorScope === 'deck');
	const slidePaneShown = settingsShown && inspectorScope === 'slide';
	const slideShows = useShowCount(slidePaneShown);
	// One VISIT per show of Deck settings on one deck: keyed by the show count AND the deck's id, so a
	// deck switch with the pane open starts a fresh visit instead of comparing deck B with deck A's
	// front matter (found by the checker on #3222: the reset then wrote A's settings into B). Moved during
	// render, so no frame ever reads the old visit.
	const deckVisitKey = `${deckShows}|${deck.id}`;
	const deckPaneLive = settingsShown && inspectorScope === 'deck';
	useWaitingWordsNotice(deck.id, slidePaneShown, () => { revealCraftDock(); setInspectorScope('slide'); setInspectorOpen(true); });
	if (deckPaneLive && deckVisit?.key !== deckVisitKey) setDeckVisit({ key: deckVisitKey, base: source, touched: new Set() });
	const liveVisit = deckVisit?.key === deckVisitKey ? deckVisit : null;
	deckVisitRef.current = liveVisit;
	deckPaneLiveRef.current = deckPaneLive;
	const deckDirty = !!liveVisit && liveVisit.touched.size > 0 && keysDiffer(source, liveVisit.base, liveVisit.touched);
	// One Undo step with the Undo toast (settingsWrite), putting back only the keys this visit changed.
	const resetDeck = () => {
		if (!liveVisit) return;
		const keys = [...liveVisit.touched];
		settingsWrite('Reset deck settings', (s) => revertKeys(s, liveVisit.base, keys));
	};
	const deckEver = useEverTrue(settingsShown && inspectorScope === 'deck');
	const deckScrollRef = React.useRef<HTMLDivElement>(null);
	// THE SCOPE THE PANEL SHOWS. Closed, `inspectorScope` falls back to 'slide', and the kept panel
	// renders once more on the close (the dock before it hides, the phone sheet through its exit
	// animation). Reading `inspectorScope` there mounted the whole Slide body into a closed panel
	// after every Deck close (found by the checker review). The panel keeps the scope it was last
	// shown in instead.
	const [lastScope, setLastScope] = React.useState(inspectorScope);
	if (settingsShown && lastScope !== inspectorScope) setLastScope(inspectorScope);
	const panelScope = settingsShown ? inspectorScope : lastScope;
	const settingsReset = panelScope === 'deck'
		? <PanelResetButton label="Reset deck settings" hint="Undo this visit: put the deck's settings back as they were when you opened them" disabled={!deckDirty} onClick={resetDeck} />
		: <PanelResetButton label="Reset slide settings" hint="Undo this visit: put this slide back as it was when you opened settings" disabled={!slideReset?.dirty} onClick={() => slideReset?.reset()} />;

	const inspectorBody = (
		// `SETTING_SCOPE` makes this body the container the rows measure themselves against,
		// so they stack when the PANEL is dragged narrow — not when the window is.
		//
		// `data-settings-filtering` is on ONLY while a query is live: it is what the two
		// CSS rules in styles/tailwind.css key on to collapse a section with no matching
		// row and to reveal the no-matches note.
		<div className={cn('pt-1', SETTING_SCOPE)} {...filteringProps(deckQuery)}>
			{/* ONE preview pool for the whole deck panel, not one inside the theme picker. A pool
			    that unmounts takes its frames with it, and WebKit never gives a torn-down preview
			    document back (preview-pool.tsx), so a pool scoped to the picker rebuilt four frames
			    every time the Theme row left the screen: Basic ↔ Advanced, a tab change, a search.
			    Hoisted here, those switches only re-point the same frames. */}
			<PreviewPool className="space-y-3">
			{/* KEYED PER SHOW, and the pool is outside the key. The panel is kept mounted between
			    opens (SettingsDock, and the phone's persistent sheet), so without the key it would
			    reopen with whatever was left open inside it; main remounted it. The key remounts
			    everything the pool holds, so every open starts fresh, and the pool's frames — which
			    WebKit never gives back once destroyed — are re-pointed at the new tiles. */}
			<SettingsFind key={deckShows} query={deckQuery}>
				{/* The find toolbar lives in the scope banner above this body — one field on the
				    header row, serving whichever scope is open. The section strip is the GROUPED
				    view's navigation: a search spans every section, and the list view has no
				    single active one, so neither shows it. */}
				<SettingsTierSwitch tier={settingsTier} onTierChange={setSettingsTier} scope="Deck" />
				{/* BASIC — the six settings most authors change, as one short list with no tabs.
				    A search ignores the tier: it always spans every section below. */}
				{!deckQuery && settingsTier === 'basic' && (
					<div className="pt-1">
						{themeField}
						{themeManager}
						{deckThemeField}
						{colorModeField}
						{sizeField}
						{venueField}
						{typographyField}
						{pageNumbersField}
						{logoField}
						<SettingsBasicFoot onShowAll={() => setSettingsTier('advanced')} />
					</div>
				)}
				{!deckQuery && settingsTier === 'advanced' && settingsView === 'group' && (
					<SettingsSectionTabs tabs={deckSections.map(({ value, label }) => ({ value, label }))} value={deckTab} onValueChange={(v) => setDeckTab(v as DeckTab)} ariaLabel="Deck settings sections" />
				)}
				{deckSections.map((s) =>
					deckQuery || (settingsTier === 'advanced' && (settingsView === 'list' || s.value === deckTab)) ? (
						<SettingsSection key={s.value} label={s.label} keywords={s.keywords} heading={!!deckQuery || settingsView === 'list'}>
							{s.body()}
						</SettingsSection>
					) : null,
				)}
				<SettingsNoMatch query={deckQuery} />
			</SettingsFind>
			</PreviewPool>
		</div>
	);

	// The Inspector's scope-switch + active body — shared by the desktop/tablet
	// column AND the mobile Sheet (one source of truth; HARD RULE #15). The wrapper
	// (an <aside> on desktop, a <Sheet> on mobile) differs; the innards do not.
	// Two phrasings of the same fact: the sentence where the row can hold it, an
	// abbreviation where it cannot. The long form is what the live region announces at
	// every width — see the banner below.
	const counted = wait.opened(`${slides.length} slides`, 'slides');
	const scopeLine = panelScope === 'deck'
		? { full: `Set it once — all ${counted} follow`, short: `All ${counted}` }
		: { full: `Slide ${activeFullIndex + 1} — overrides the deck`, short: `Slide ${activeFullIndex + 1} override` };
	// Is the OPEN scope the one being searched? The banner draws one row for whichever
	// scope is showing, and the field belongs to that scope alone.
	const searchingHere = panelScope === 'deck' ? deckSearching : slideSearching;

	const inspectorScopeContent = (
		<>
			{/* Keyed per show, like the deck body below: the chrome above the body starts fresh on every open, as it did when
			    closing unmounted it. The `~` makes the count negative (-1, -2, …), because the slide's body next to it is keyed by a
			    count of its own: with equal keys, React leaves the old header standing at every reopening. */}
			<React.Fragment key={~settingsShows}>
			{/* The docked header (desktop, and the tablet's right-hand dock): the shared PanelHeader every
			    docked pane wears (§3d of 2026-11-15-one-side-pane.md), named for the scope, with the search
			    button and the collapse. It used to be the tinted scope band below, carrying an icon, the scope
			    sentence, search, the layout toggle and the collapse, so Settings was the one pane whose header
			    said what it was editing rather than what it was. The band stays, as the body's first row.
			    A phone sheet draws its own PanelHeader ("Settings") around this content. */}
			{!mobile && (
				<PanelHeader
					icon={panelScope === 'deck' ? <SlidersHorizontal /> : <FileSliders />}
					title={PANE_NAME[panelScope]}
					actions={<>{searchingHere ? null : <PanelSearchButton label={`Search ${panelScope} settings`} onClick={() => (panelScope === 'deck' ? setDeckSearching : setSlideSearching)(true)} />}{settingsReset}</>}
					onClose={collapsePane}
					closeLabel="Collapse settings"
					collapse={bp === 'tablet' ? <PanelRightClose className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
				/>
			)}
			{/* Scope switch on tablet + mobile: a Slide-first segment. On desktop the
			    activity bar's Slide/Deck icons ARE the switch, so no in-panel segment. */}
			{compact && (
				<div className="flex gap-1 border-b border-border p-2">
					{/* The SAME two icons the desktop activity bar uses for these scopes
					    (chrome-parts.tsx: FileSliders for Slide, SlidersHorizontal for Deck). They
					    were desktop-only, so one scope pair had icons at one breakpoint and bare
					    text at another; now the switch looks like itself everywhere, and the
					    banner below stops needing an icon to say which scope you are in. */}
					{([{ k: 'slide', label: 'Slide', Icon: FileSliders }, { k: 'deck', label: 'Deck', Icon: SlidersHorizontal }] as const).map(({ k, label, Icon }) => (
						<button key={k} type="button" aria-pressed={panelScope === k} aria-label={k === 'slide' ? 'Slide scope' : 'Deck scope'} onClick={() => setInspectorScope(k)} className={cn('inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-semibold transition-colors', panelScope === k ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-muted-foreground hover:text-[var(--text-heading)]')}>
							<Icon className="size-4 shrink-0" />
							{label}
						</button>
					))}
				</div>
			)}
			{/* Scope echo — ONE persistent live region: the node stays mounted across a
			    deck↔slide switch and only its inner content/color swaps, so a screen reader
			    reliably announces every scope change AND slide-nav change. (Two separate
			    aria-live nodes — one per branch — would each be freshly INSERTED on a switch,
			    which most screen readers don't announce.)

			    "Configure", not "Editing": you edit the deck's CONTENT in the editor, and this
			    panel sets how it is configured — calling both "editing" made the two read as the
			    same act. Both lines are active and address the author directly ("Set it once…",
			    "What you set here…") rather than describing the panel to itself. */}
			<div className="@container/scopebar flex min-w-0 items-center gap-1.5 border-b border-border px-3.5 py-2" style={{ background: panelScope === 'deck' ? 'var(--accent-soft)' : 'color-mix(in srgb, var(--warn, #9a6a00) 12%, transparent)' }}>
				{/* ONE line, and it is the line that says something. This band used to be a
				    title, a badge restating the title, an icon restating the scope, and a
				    sentence restating all three — 72px of framing above a panel whose first
				    control sat 414px down a 390x844 phone. The icon moved to the scope switch,
				    the badge went (it was the title again), title and sentence merged, and the
				    find toolbar came up off a 40px row of its own.
				    THE ROW ALWAYS CARRIES WORDS. A first cut hid the line below a 320px
				    container, which is every DOCKED desktop width — the dock default is 320 (was 296) and
				    320 − 28px of padding = 292 — so the banner rendered as icons and a tint at
				    the default, and the scope was legible only by drag-resizing the panel past
				    348px. Two phrasings that swap on the container instead: the sentence where
				    it fits, an abbreviation where it does not. */}
				{/* The ANNOUNCEMENT is its own node, and it carries the long form at every
				    width — a screen reader should hear the sentence, not the abbreviation.
				    It is also no longer a WRAPPER around the toolbar: when the whole row was
				    the live region, opening search swapped the toolbar's subtree inside it and
				    `PanelSearch` mounted its Clear button on the first keystroke, so a polite
				    region announced additions that were not the scope changing. */}
				<span role="status" aria-live="polite" className="sr-only">{scopeLine.full}</span>
				{/* No scope icon here: the docked header above carries it beside the scope's name, and the
				    tablet and phone have the Slide/Deck segment. */}
				{/* …EXCEPT while the field is open, when the title yields the whole row. §8.1's
				    rule is that this row always carries WORDS, and a truncated stub carries
				    none: measured on a 390x844 phone with a query live, the two phrasings
				    rendered as "Set it …" in 60px. That is the same defect §8.1 fixed, arriving
				    through a different door — the field, not a container query.
				    Nothing is hidden behind `sr-only` here, which is the trap §8.1 fell into —
				    but be precise about what still carries the scope, because a first draft of
				    this comment was not. The field's PLACEHOLDER ("Search deck settings…") says
				    it only until the first keystroke, and at the docked default it is truncated
				    to "Search deck se". What holds at every width and through typing is the
				    activity rail's own Slide / Deck labels on desktop, and the Slide/Deck
				    segment directly above this row on mobile and tablet; the scope icon in this
				    row is a second desktop cue but it is a glyph, not words. The `sr-only`
				    live region keeps the full sentence for a screen reader throughout.
				    And search is a state the author just opened on purpose — the deliverable of
				    the row is the field they are typing into. */}
				{!searchingHere && (
					<>
						<span aria-hidden className="min-w-0 flex-1 truncate text-[12px] font-semibold @max-[320px]/scopebar:hidden" style={{ color: panelScope === 'deck' ? 'var(--accent)' : 'var(--warn, #9a6a00)' }}>
							{scopeLine.full}
						</span>
						<span aria-hidden className="min-w-0 flex-1 truncate text-[12px] font-semibold @[320px]/scopebar:hidden" style={{ color: panelScope === 'deck' ? 'var(--accent)' : 'var(--warn, #9a6a00)' }}>
							{scopeLine.short}
						</span>
					</>
				)}
				<SettingsToolbar
					scope={panelScope === 'deck' ? 'Deck' : 'Slide'}
					view={settingsView}
					onViewChange={setSettingsView}
					tier={settingsTier}
					query={panelScope === 'deck' ? deckQuery : slideQuery}
					onQueryChange={panelScope === 'deck' ? setDeckQuery : setSlideQuery}
					searching={panelScope === 'deck' ? deckSearching : slideSearching}
					onSearchingChange={panelScope === 'deck' ? setDeckSearching : setSlideSearching}
					// The docked header holds the search button; a phone sheet's toolbar still draws its own.
					searchButton={mobile}
					// Open, the field takes the whole row: the scope words yield to it (above).
					className={cn('!pt-0 min-w-0 shrink', searchingHere && 'flex-1')}
				/>
			</div>
			</React.Fragment>
			{/* THE DECK BODY STAYS MOUNTED once shown, hidden (and frozen) under the Slide scope,
			    because its preview pool is in it: switching Slide → Deck used to rebuild the theme
			    tiles' frames, and WebKit never frees one. The Slide body has no previews and mounts
			    per switch, as before. */}
			{deckEver && (
				<div ref={deckScrollRef} hidden={panelScope !== 'deck'} className={cn(panelScope !== 'deck' && 'hidden', 'flex-1 space-y-0 overflow-y-auto px-3.5 pb-4 min-w-0 overscroll-contain [touch-action:pan-y]')}>
					<Frozen active={panelScope === 'deck'}>
						<ScrollTopOnMount key={deckShows} target={deckScrollRef} />
						{inspectorBody}
					</Frozen>
				</div>
			)}
			{panelScope === 'slide' && (
				<PanelLoader key={slideShows} panel={slideSettingsPanel} shell={(body) => <SlideSettingsShell tier={settingsTier} baseline={slideBaseline} deckId={deck.id} slideNumber={activeFullIndex + 1} chunk={slides[activeFullIndex] ?? ''}>{body}</SlideSettingsShell>}>
					{(SlideContextBody) => <SlideContextBody open reportSection={slidePaneShown} deckId={deck.id} chunk={slides[activeFullIndex] ?? ''} source={source} slideNumber={activeFullIndex + 1} unit={hereUnit?.id} lintVocab={lintVocab} catalog={components} savedFinish={savedFinishMenu} onMutate={mutateSlideFromPanel} pin={live.collab?.pin} placeOf={placeOfSlide} view={settingsView} tier={settingsTier} onTierChange={setSettingsTier} query={slideQuery} baselineRef={slideBaseline} onResetChange={setSlideReset} />}
				</PanelLoader>
			)}
		</>
	);

	// The docked settings (desktop, tablet): the column in the split is an empty slot, and this host
	// draws the panel over it — mounted from the first open, hidden while it is closed.
	const [settingsSlot] = React.useState(createDockSlot);
	const [mainEl, setMainEl] = React.useState<HTMLElement | null>(null);
	const settingsPlaced = settingsShown && !mobile;
	const settingsDockEver = useEverTrue(settingsPlaced);
	const settingsDock = settingsDockEver ? (
		<SettingsDock shown={settingsPlaced} slot={settingsSlot} container={mainEl} className="bg-background">
			{inspectorScopeContent}
		</SettingsDock>
	) : null;

	// ── Editor pane — shared by all breakpoints ──────────────────────────────
	// The old `md:border-r` divider is gone: the SplitHandle's border-l IS the
	// single line between the panes now (decision §2 — never a doubled line).
	// The section is a size container so its header labels collapse with the
	// PANE's width (a user-narrowed editor at a wide viewport), not the viewport;
	// collapsed → inert (width 0, content unfocusable) while staying mounted so
	// CodeMirror history survives.
	// The header keeps `Compose · Source` worded until the pane cannot hold them: measured, not a breakpoint,
	// because what else sits in the row moves the width they need (use-row-fit.ts). Level 1 drops the issue
	// pill's word, level 2 the mode words.
	const editBarRef = useRowFit(EDIT_FIT_LEVELS, `${issues}|${hasSelection}|${newSlideShown}|${compact}|${split.collapsed}|${mobile}|${editMode}`);
	// The edit bar's More menu (EDIT_FIT): what the row moved out at its current step, read when the menu opens. Reshape opened
	// from it hangs from the More button.
	const [moreFit, setMoreFit] = React.useState(0);
	const [reshapeFromMore, setReshapeFromMore] = React.useState<HTMLElement | null>(null);
	const moreOpensPopoverRef = React.useRef<HTMLElement | null>(null);
	// Undo and Redo: in the editor's edit bar on desktop and tablet (they act on the whole deck, so they sit with the deck's
	// editor controls, not on each slide's pill: owner, 2026-11-15), and in the phone's tail, where there is no edit bar. A
	// screen with no ⌘Z needs them (an iPad with no keyboard, a phone): WebKit offers its own undo only while its own undo list
	// holds something (docs/scripts/ios-safari/undo-probe.js, measured in Mobile Safari 26.5).
	// A press never takes focus from the text (`onMouseDown` prevented, as the pill's buttons do): focus leaving Compose would
	// end an IME composition the undo is meant to wait out, and on a phone it would drop the keyboard.
	const keepFocus = (e: React.MouseEvent) => e.preventDefault();
	const historyButtons = (className: string) => (
		<>
			<Tip label="Undo"><Button variant="ghost" size="icon-sm" aria-label="Undo" className={className} disabled={!filoCan.undo && !liveShared} onMouseDown={keepFocus} onClick={() => runHistory('undo')}><Undo2 className="size-[18px]" /></Button></Tip>
			<Tip label="Redo"><Button variant="ghost" size="icon-sm" aria-label="Redo" className={className} disabled={!filoCan.redo && !liveShared} onMouseDown={keepFocus} onClick={() => runHistory('redo')}><Redo2 className="size-[18px]" /></Button></Tip>
		</>
	);
	const editorPane = (
		<section
			ref={editPaneRef}
			id="studio-pane-editor"
			// Non-interactive whenever the editor is collapsed to 0px — the split's
			// preview-only state, OR the Read stop (editor mounted at 0px for no-remount).
			// Without this, a keyboard / screen-reader user could Tab into an invisible
			// editable region in the newcomer's first view (M3 Munger a11y finding).
			inert={!mobile && (effectiveStop === 'read' || split.collapsed === 'a') ? true : undefined}
			className="group/editpane relative flex min-h-0 flex-1 flex-col overflow-hidden transition-opacity [container-type:inline-size] group-data-[split-collapsed=a]/split:hidden group-data-[split-dragging]/split:select-none"
		>
			{/* The EDIT toolbar band — HIDDEN on mobile (its actions move to the ⋯ menu below), so
			    the phone rests at two bands, not three. Desktop/tablet keep it.
			    `data-slot="edit-bar"` is the PARITY ROOT: `studio-shell-parity` enumerates controls
			    inside a list of roots, and this band was in neither side's list — which is how the
			    pre-paint shell came to draw ONE control here against this row's twelve without any
			    spec noticing (reported on an iPad Air 4). */}
			{!mobile && (
			<div ref={editBarRef} data-slot="edit-bar" className={cn(toolbarClass, 'group/editbar font-mono text-[11px] font-bold uppercase tracking-widest text-muted-foreground')}>
				{/* The pane's title IS its mode switch, Compose first (2026-11-10-compose-first.md): the word
				    `EDIT` that sat here named neither mode and cost the width the two words need. */}
				<EditModeToggle mode={editMode} onPick={setEditMode} />
				{/* Undo · Redo act on the whole deck, so they sit with the deck's editor controls, not on each slide's pill
				    (owner, 2026-11-15). The phone has no edit bar: its pair is in the header. */}
				{historyButtons('')}
				<Tip label="Find and replace (⌘F)"><Button variant="ghost" size="icon-sm" aria-label="Find and replace" data-out={EDIT_FIT.c} aria-pressed={!!find} onClick={() => (find ? setFind(null) : openFind())}><TextSearch className="size-[18px]" /></Button></Tip>
				<span className="flex-1" />
				{issues > 0 && (
					<Tip label={issueHint}>
						<button type="button" onClick={() => paneMove(() => { revealCraftDock(); setActiveAssistant('coach'); })} aria-label={`${issues} issue${issues > 1 ? 's' : ''}: ${issueHint}`} className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_8%,transparent)] px-2 py-0.5 font-sans text-[11px] font-semibold normal-case tracking-normal text-[var(--warn)] transition-colors hover:bg-[color-mix(in_srgb,var(--warn)_16%,transparent)]" data-out={EDIT_FIT.c}><AlertTriangle className="size-3" /><span data-out={EDIT_FIT.issueLong}>{issues} issue{issues > 1 ? 's' : ''}</span><span data-in="1">{issues}</span></button>
					</Tip>
				)}
				{hasSelection && (
					<DropdownMenu>
						<Tip label="Refine selection">
								<DropdownMenuTrigger asChild>
									<button type="button" disabled={refineBusy} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 font-sans text-[12px] font-semibold normal-case tracking-normal text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-40" aria-label="Refine selection"><Wand2 className="size-3" /><span className="hidden @[36rem]:inline">Refine</span></button>
								</DropdownMenuTrigger>
						</Tip>
						<DropdownMenuContent align="end" className="w-60">
							{ai.ready ? (
								<>
									<DropdownMenuLabel>Refine selection with AI</DropdownMenuLabel>
									{(REFINE_ACTIONS as { id: RefineActionId; label: string; hint: string }[]).map((a) => (
										<DropdownMenuItem key={a.id} onSelect={() => refine(a.id, a.label)} className="flex items-baseline gap-2">
											<span className="font-semibold text-foreground">{a.label}</span>
											<span className="ml-auto truncate font-sans text-[11px] normal-case tracking-normal text-muted-foreground">{a.hint}</span>
										</DropdownMenuItem>
									))}
								</>
							) : (
								<DropdownMenuItem onSelect={() => setWorkspaceOpen(true)} className="gap-2"><Sparkles className="size-3.5 text-[var(--accent)]" />Connect a model to refine →</DropdownMenuItem>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
				)}
				{/* "New slide" here only while the preview, and with it the strip's own door, is collapsed out of
				    sight: one visible door at a time (engineering/decisions/2026-10-27-slide-structure-strip.md §5).
				    It shares the strip door's accessible name, so e2e opens the gallery through `openAddSlide` in
				    docs/e2e/studio-fixture.ts, never by open-coded name. Drawn only when the preview is collapsed,
				    the editor pane has the whole width, so the wider label costs this no-wrap row nothing. */}
				{newSlideShown && split.collapsed === 'b' && <NewSlideButton variant="header" onChoose={opAddSlide} onSplit={slidePickerPanel.load} confirmation={addedNote} />}
				{/* ALWAYS RENDERED, inert when the slide's component offers no looks. It used to be
				    gated on `reshapeVariants.length > 0`, which made this toolbar's control set a
				    function of the ACTIVE SLIDE — the row's shape changed as you arrowed through the
				    deck, and the pre-paint shell could not draw the row at all without resolving the
				    boot slide's component against the catalog. `disabled` is what "Fix all issues"
				    two lines down already does. */}
				<ReshapePicker chunk={activeChunk} variants={reshapeVariants} axes={reshapeAxes} variantAxes={reshapeVariantAxes} variantRequires={reshapeVariantRequires} options={deckOptions} frontMatter={previewFm} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={previewExtraCss} onReshape={onReshape} disabled={reshapeVariants.length === 0} data-out={EDIT_FIT.b} open={reshapeFromMore ? true : undefined} anchor={reshapeFromMore} onOpenChange={(o) => !o && setReshapeFromMore(null)} />
				<Tip label="Fix all issues"><FireOnceButton rearm="settled" onClick={fixAllIssues} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 font-sans text-[12px] font-semibold normal-case tracking-normal text-[var(--accent)] disabled:opacity-40" data-out={EDIT_FIT.b} disabled={!fixableIssues} aria-label="Fix all issues"><ListChecks className="size-3" /><span className="hidden @[36rem]:inline">Fix all</span></FireOnceButton></Tip>
				{/* Version history — deck-level recovery, docked in the editor header at every
				    width (an action, not a panel; not in the top nav). */}
				<Tip label="Version history — save & restore snapshots"><Button variant="ghost" size="icon-sm" onClick={() => setHistoryOpen(true)} aria-label="Version history" data-out={EDIT_FIT.a}><History className="size-[18px]" /></Button></Tip>
				{/* Slide-settings launcher — on DESKTOP the activity bar's Slide icon owns this
				    (a duplicate here would break the e2e strict 'Slide settings' locator); on
				    tablet/mobile the editor header is the opener. */}
				{compact && <Tip label="Slide settings — look, status, chrome, notes"><Button variant="ghost" size="icon-sm" onClick={() => paneMove(() => { revealCraftDock(); setInspectorScope('slide'); setInspectorOpen(true); })} aria-label="Slide settings" data-out={EDIT_FIT.a}><FileSliders className="size-[18px]" /></Button></Tip>}
				{/* MORE: what the row has moved out to fit its pane (EDIT_FIT), in the row's own order. Shown from step 2 by CSS; its
				    items are read from the row's step when it opens, so it lists exactly what the row is not showing. */}
				<DropdownMenu
					onOpenChange={(o) => {
						if (o) setMoreFit(Number((document.querySelector('#studio-pane-editor [data-slot="edit-bar"]') as HTMLElement | null)?.dataset.fit ?? 0));
					}}
				>
					<Tip label="More editor actions">
						<DropdownMenuTrigger asChild>
							<Button variant="ghost" size="icon-sm" aria-label="More editor actions" data-more=""><Ellipsis className="size-[18px]" /></Button>
						</DropdownMenuTrigger>
					</Tip>
					{/* A pick that opens a popover (Reshape) opens it once the menu has CLOSED, and keeps the focus off the trigger:
					    opened while the menu still traps the focus, or handed the focus back to the trigger, the popover reads the
					    focus leaving it as a dismissal and closes the moment it opens. */}
					<DropdownMenuContent
						align="end"
						className="w-56"
						onCloseAutoFocus={(e) => {
							const anchor = moreOpensPopoverRef.current;
							if (!anchor) return;
							moreOpensPopoverRef.current = null;
							e.preventDefault();
							setReshapeFromMore(anchor);
						}}
					>
						{moreFit >= 5 && <DropdownMenuItem onSelect={openFind} className="gap-2"><TextSearch className="size-4" />Find and replace</DropdownMenuItem>}
						{moreFit >= 5 && issues > 0 && <DropdownMenuItem onSelect={() => paneMove(() => { revealCraftDock(); setActiveAssistant('coach'); })} className="gap-2"><AlertTriangle className="size-4 text-[var(--warn)]" />{issues} issue{issues > 1 ? 's' : ''}: open the Coach</DropdownMenuItem>}
						{moreFit >= 3 && <DropdownMenuItem disabled={reshapeVariants.length === 0} onSelect={() => { moreOpensPopoverRef.current = document.querySelector('#studio-pane-editor [aria-label="More editor actions"]') as HTMLElement | null; }} className="gap-2"><Shapes className="size-4" />Reshape slide…</DropdownMenuItem>}
						{moreFit >= 3 && <DropdownMenuItem disabled={!fixableIssues} onSelect={fixAllIssues} className="gap-2"><ListChecks className="size-4" />Fix all issues</DropdownMenuItem>}
						{moreFit >= 2 && <DropdownMenuItem onSelect={() => setHistoryOpen(true)} className="gap-2"><History className="size-4" />Version history</DropdownMenuItem>}
						{moreFit >= 2 && compact && <DropdownMenuItem onSelect={() => paneMove(() => { revealCraftDock(); setInspectorScope('slide'); setInspectorOpen(true); })} className="gap-2"><FileSliders className="size-4" />Slide settings</DropdownMenuItem>}
					</DropdownMenuContent>
				</DropdownMenu>
				{splitUsable && (
					<Tip label="Collapse editor"><Button variant="ghost" size="icon-sm" aria-label="Collapse editor" onClick={() => collapseFromHeader('a')}><PanelLeftClose className="size-4" /></Button></Tip>
				)}
			</div>
			)}
			<ErrorBoundary
				label="Find and replace"
				resetKeys={[find]}
				fallback={() => null}
				onError={(err) => {
					setFind(null);
					noteSurfaceFailure(err, 'Find and replace');
				}}
			>
			{find && (
				<React.Suspense fallback={null}>
					<FindBar
						seed={find.seed}
						seedKey={find.n}
						getTarget={findTarget}
						targetKey={`${editMode}#${findView}`}
						onClose={() => {
							setFind(null);
							// Back to the text the author was searching.
							(document.querySelector('#studio-pane-editor .cs-host .ProseMirror, #studio-pane-editor .cm-content') as HTMLElement | null)?.focus({ preventScroll: true });
						}}
					/>
				</React.Suspense>
			)}
			</ErrorBoundary>
			{editMode === 'compose' ? (
				<ErrorBoundary label="Compose" fallback={() => <ComposeSkeleton blank={deckBlank} />} onError={onComposeFailed}>
				<React.Suspense fallback={<ComposeSkeleton blank={deckBlank} />}>
				{/* Held on a phone until the first slide, exactly as the Editor below: ProseMirror is the largest
				    piece of startup the first slide does not need, and Compose is now the default (2026-11-10). */}
				{holdEditor ? wait.editorStandIn(<ComposeSkeleton blank={deckBlank} />) : <ComposeView ref={composeRef} source={source} deck={deckIndex} themeCss={preview.extraTheme?.css} onChange={onComposeChange} panelSession={panelSession} onHistory={runHistory} onCloseGroup={filoCloseGroup} resetKey={deck.id} className="flex-1" visible={mobile ? effPane === 'edit' : !(effectiveStop === 'read' || split.collapsed === 'a')} onTypingCollapse={mobile ? setChromeCollapsed : undefined} onOpenSlideSettings={openSlideSettings} slideHeadings={slideHeadings} slideBlocks={slideBlocks} slideFences={slideFences} onInsertBelow={openInsertAfter} onCursorSlide={onComposeCursorSlide} onCursorText={onComposeCursorText} followReading={followComposeReading} focusSlide={composeFocusSlide} focusAtMount={composeFocusAtMount} onSelectionChange={setHasSelection} paneCatalog={components} onOpenPanePicker={setPaneReq} onOpenLayoutMenu={setLayoutReq} onFind={openFind} onView={onEditorView} onOpenLibrary={(filter) => { if (filter) { setLibInitialFilter(filter); setLibFilterRequest((n) => n + 1); } revealCraftDock(); setLibraryOpen(true); }} pluginKinds={composePluginKinds} describeDelete={deleteName} askBeforeDelete={othersLive} emptyStart={stripEditable} onEmpty={setComposeEmpty} onRetire={(src, id, on) => (id === deckIdRef.current ? onComposeChange(src, undefined, on) : saveSourceGuarded(id, src))} />}
				</React.Suspense>
				</ErrorBoundary>
			) : (
				<React.Suspense fallback={<EditorSkeleton />}>
					{/* On a phone the editor pane is hidden until the user opens it, so CodeMirror builds its view after the
					    first slide, not beside it: a few hundred ms of main thread in the seconds the slide waits for. Where the
					    editor is on screen (the desktop split, or the phone's edit pane) it mounts at once. */}
					{holdEditor ? wait.editorStandIn(<EditorSkeleton />) : <Editor ref={editorRef} onFind={openFind} onView={onEditorView} value={source} latestValue={latestSource} isStaleEcho={isStaleEditorEcho} onChange={setSourceFromEditor} collab={practice ? null : live.collab} knownLayouts={validation ? knownWithLocal : NO_KNOWN} completionLayouts={insertLayouts} completionAssets={completionAssets} completionSamples={completionSamples} completionLoading={catalogLoading} completionFinishValues={editorFinishValues} completionFinishClasses={editorFinishClasses} completionPalettes={editorPalettes} completionVocab={completionVocab} lintVocab={lintVocab} extraLayoutNames={localNames} focusHub={hub} focusOnMount={takeArriveFocus} caretColumn={carriedColumn} onSelectionChange={setHasSelection} onLintCounts={setLintCounts} measuredSparks={measuredSparks} measuredPhoto={measuredPhoto} docKey={editorEpoch ? `${deck.id}#${editorEpoch}` : deck.id} className="flex-1" /> }
				</React.Suspense>
			)}
			{/* THE START GRID, hosted here rather than in Compose so it survives Compose unmounting (Source, Read, a lens): see
			    `startGridMounted`. Hidden is display:none, so its tiles have no box and the pool parks their frames, and a phone's
			    Preview tab, which only covers this pane with `invisible`, does not keep them live (the checker on #3273). A tap where
			    the grid has no control puts the caret on Compose's empty line: on a phone that tap is what raises the keyboard. */}
			{startGridMounted && (
				// biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the pointer shortcut to the editor's line, which Tab reaches first anyway.
				<div
					data-start-grid=""
					hidden={!startGridShown}
					// `hidden` alone loses to `flex` (display), which left the grid on screen over the typed text: the class does it.
					// Unplaced (no line yet, no remembered place at this width), it keeps its box but is not drawn: drawn at a guess it
					// sat over the line once the line came, then jumped under it (the owner's iPhone recording, 2026-12-07).
					className={cn('absolute inset-x-0 bottom-0 z-10 flex cursor-text flex-col items-center overflow-y-auto px-4 pt-[clamp(8px,4vh,48px)] pb-6', !startGridShown && 'hidden', startGridTop == null && 'invisible')}
					style={{ top: startGridTop ?? 56 }}
					// THE CLICK PUTS THE CARET, AND A TOUCH RELEASE STANDS IN WHEN NO CLICK COMES. iOS Safari sometimes withholds
					// the click of a tap that reached the grid: pointerdown, touchstart, pointerup and touchend arrived, then no
					// mousedown and no click, so the editor never took the focus (three simulator runs during PR #3385, listener
					// lag up to +288 ms; jobs 137060162549, 137066156788, 137285553830; 2026-11-17-compose-empty-deck.md). So a
					// touch release arms a fallback that puts the caret if that tap's click has not come within
					// START_GRID_CLICK_WAIT_MS. A tap whose click does come is handled exactly as before, by the click, so the
					// keyboard rises as it always did. A scroll ends in pointercancel, not pointerup, so it arms nothing.
					// (Putting the caret on the release itself was tried first: the tap's late mousedown on this plain div then
					// took the focus away, iPhone simulator on PR #3436.)
					onPointerUp={(e) => {
						if (e.pointerType !== 'touch' || !e.isPrimary || (e.target as Element).closest('button, a, input, [role="button"]')) return;
						armStartGridFallback();
					}}
					onClick={(e) => {
						cancelStartGridFallback.current();
						if ((e.target as Element).closest('button, a, input, [role="button"]')) return;
						composeRef.current?.focusEmptyLine();
					}}
				>
					<EmptyDeckStart items={insertLayouts} options={options} frontMatter={previewFm} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} onInsert={onInsertLayout} onBrowse={() => opAddSlide('after')} />
				</div>
			)}
			{/* A phone's edit pane has no toolbar and no strip, so the floating add door sits here too
			    (2026-10-27-slide-structure-strip.md §5), drawn only while this pane is the one on screen, so a
			    phone never carries two live doors. It steps aside while an editor holds focus, which on
			    a phone is when the keyboard is up: CodeMirror marks itself `.cm-focused`, ProseMirror
			    `.ProseMirror-focused`. */}
			{newSlideShown && mobile && effPane === 'edit' && <NewSlideButton variant="fab" onChoose={opAddSlide} onSplit={slidePickerPanel.load} confirmation={addedNote} className="absolute right-4 bottom-[calc(16px+env(safe-area-inset-bottom,0px))] z-20 group-has-[.cm-focused,.ProseMirror-focused]/editpane:hidden" />}
		</section>
	);

	// ── Preview pane (live engine render) — shared by all breakpoints ────────
	// Collapsed → inert AND DeckPreview `active=false` below: per-keystroke
	// renders defer while hidden and ONE render fires on the expand rising edge
	// (the shipped DeckPreview contract), so nothing renders into a 0-width frame.
	// Chromeless = strip the pane to just the slide. True at the Read stop (the newcomer's
	// full-bleed read) AND on an iPhone in landscape (the "cinema" morph — see the body
	// branch below), where the slide fills the frame and swipe is the only verb.
	const previewChromeless = effectiveStop === 'read' || landscapePhone;
	const previewPane = (
		<section
			id="studio-pane-preview"
			inert={!mobile && split.collapsed === 'b' && effectiveStop !== 'read' ? true : undefined}
			// [container-type:inline-size]: make the pane a size container so its header
			// controls collapse on PANE width (mirrors the editor pane). The preview iframe
			// now lives IN-FLOW inside this pane and is never position:fixed, so this
			// containment is harmless — there is no fixed descendant to trap (the old hoisted
			// host, which this containment would have trapped, is retired).
			className="flex min-h-0 flex-1 flex-col overflow-hidden transition-opacity [container-type:inline-size] group-data-[split-collapsed=b]/split:hidden group-data-[split-dragging]/split:select-none"
		>
			{/* At the Read stop the preview is the whole surface — strip its editorial
			    chrome (header, lens, slide counter, the Collapse trap, the op rail, the
			    debug footer) so it reads as "just the slides" (M3 red-team). Only the
			    live deck + the navigator, led by the Read verbs, remain. */}
			{!previewChromeless && (
			<div data-slot="preview-bar" className="flex items-center gap-2 border-b border-border px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
				{/* The band's own name. It earns its place only where the pane is ONE OF TWO —
				    the editor sits beside it and the two headers name which is which. On a phone
				    (<=699px, the single-pane tier) it is redundant with the Preview tab that is
				    lit in the pane switcher directly above it, and it is the one thing in this
				    row that is pure label: dropping it hands ~72px back to the lens pill, which
				    is what was truncating to "Full de…" at 390px. Stacked variants, not two
				    competing utilities: the container query keeps the narrow-PANE rule (a
				    splitter dragged in), `min-[700px]` adds the tier rule (a phone). */}
				{/* While the slide in view is hidden, the label yields its room to the Hidden chip below unless the pane is wide:
				    measured at 820px, the chip beside it truncated the lens pill to "F…". */}
				<span className={cn('hidden shrink-0', hereHidden ? '@[34rem]:min-[700px]:inline' : '@[24rem]:min-[700px]:inline')}>Preview</span>
				{/* View — the reader lens (shared LensPicker, also used in Present). It filters
				    the PREVIEW; the source stays whole. `dense` collapses its label to an icon
				    when the PANE is narrow (the pane is a size container above), so a tight
				    preview keeps a usable header instead of overflowing. */}
				<LensPicker value={composeLens} onChange={setLens} count={viewSlides.length} total={slides.length} align="start" lenses={composeLensEntries} dense onAddView={() => { revealCraftDock(); setLensesOpen(true); notify('Add a reader view in the Reader views panel.'); }} />
				{composeLens !== 'full' && (
					<Tip label="Clear reader lens"><button type="button" onClick={() => setLens('full')} className="rounded-full p-0.5 text-muted-foreground hover:text-[var(--accent)]" aria-label="Clear reader lens"><X className="size-3.5" /></button></Tip>
				)}
				<span className="flex-1" />
				{/* The slide in view is hidden (`@meta{hide}`): say so where the author looks, and offer the way back. The chip IS
				    Show slide, so the state and its undo are one control (2026-11-06-hidden-slides.md). */}
				{hereHidden && stripEditable && (
					<Tip label="Present and exports leave this slide out. Show it again.">
						<button type="button" data-preview-hidden="" onClick={() => opHide()} className="flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-0.5 font-sans text-[12px] font-medium normal-case tracking-normal text-muted-foreground hover:border-[var(--accent)] hover:text-[var(--accent)]">
							<EyeOff className="size-3.5" aria-hidden />
							{/* Icon-only on a narrow pane: the word would squeeze the lens picker (measured at 390px: "Full deck" truncated). */}
							<span className="hidden @[32rem]:inline">Hidden</span>
							<span className="sr-only">: this slide is hidden. Show it.</span>
						</button>
					</Tip>
				)}
				{/* Live: who else is looking at THIS slide (§5.3) — a change could land under you. */}
				{(liveBySlide.get(activeFullIndex)?.length ?? 0) > 0 && (
					<PanelLoader panel={liveCornerPanel} shell={() => null}>
						{(LiveCorner) => <LiveCorner people={liveBySlide.get(activeFullIndex) ?? []} />}
					</PanelLoader>
				)}
				{/* Live: everyone's pointer over the slide, drawn only (§7.6); loaded with the session. */}
				{live.pointers && live.view.status === 'live' && (
					<PanelLoader panel={livePointersPanel} shell={() => null}>
						{(LivePointers) => <LivePointers source={live.pointers as NonNullable<typeof live.pointers>} holder={previewHolderElRef} slide={activeFullIndex} />}
					</PanelLoader>
				)}
				{/* The zoom's only chrome, and it earns its place twice: it tells a reader
				    who zoomed by accident WHY the slide is cropped, and it is the pointer-free
				    way back to fit (a middle-click also resets, but a trackpad has no middle
				    button). Absent at fit scale — an always-on "100%" would be noise.
				    Its metrics are the row's pill metrics (`px-2 py-0.5`, 12px) — it was 11px,
				    which made it 1.6px shorter than the counter it sits two controls from. That
				    read as slop rather than as hierarchy once the lens picker was sized to the
				    counter too: three pills in one row are one pill shape or they are a mistake. */}
				{previewZoomed && (
					// Mount-time text comes from the ref (the controller set it before flipping
					// the boolean); every later sample updates this node directly, never through
					// a render. See `paintZoomBadge`.
					<Tip label="Reset zoom to fit"><button ref={zoomBadgeRef} type="button" onClick={() => zoomRef.current?.reset()} className="shrink-0 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-2 py-0.5 font-sans text-[12px] font-semibold normal-case tracking-normal text-[var(--accent)]" aria-label={`Reset zoom to fit — currently ${Math.round(previewZoomScale.current * 100)}%`}>{Math.round(previewZoomScale.current * 100)}%</button></Tip>
				)}
				{/* The navigator pill (prev · count · next) and the slide-map toggle, shared with the
				    pre-paint skeleton (chrome-parts.tsx `SlideNavigator`). The map toggle lives HERE,
				    not at the end of the slide strip, so the strip gives its whole width to the slides;
				    the Read stop hides this bar, so there the strip keeps the toggle (below). */}
				<SlideNavigator counter={wait.opened(<SlideCount n={viewFlat + 1} total={viewFlatTotal} />, <span>{wait.state}</span>)} onPrev={() => stepDeck('prev')} onNext={() => stepDeck('next')} mapOn={mapOn} onToggleMap={toggleMap} />
				{splitUsable && (
					<Tip label="Collapse preview"><Button variant="ghost" size="icon-sm" aria-label="Collapse preview" onClick={() => collapseFromHeader('b')}><PanelRightClose className="size-4" /></Button></Tip>
				)}
			</div>
			)}
			{live.view.following && (
				<div className="flex items-center gap-2 border-b border-border bg-[var(--accent-soft)] px-3.5 py-1 text-[12px] text-foreground" data-live-follow>
					<span className="size-2 rounded-full" style={{ background: liveColor(live.view.people.find((p) => p.id === live.view.following)?.color ?? 1) }} aria-hidden />
					<span className="min-w-0 flex-1 truncate">Following {live.view.people.find((p) => p.id === live.view.following)?.name ?? 'someone'}</span>
					<Button size="xs" variant="ghost" onClick={() => live.actions.follow(null)}>Stop</Button>
				</div>
			)}
			<WebImagesNotice summary={webSummary} allowed={webAllowed} busy={webImporting} onImport={importWebPictures} onBlock={blockWebOrigins} />
			{codeStamp && (
				<React.Suspense fallback={null}>
					<CodePackagesNotice source={source} stamp={codeStamp} onApproved={onCodeApproved} onWrite={outsideWrite} />
				</React.Suspense>
			)}
			{/* Swipe (touch) and wheel (mouse or trackpad, either axis) change slides
			    here; the arrow keys do the same from the window listener above, so all
			    three verbs work on every device. A PINCH, a ctrl/⌘+wheel and a middle-
			    button drag zoom the slide instead of turning the deck. Every one of those
			    is bound by `attachPreviewZoom` on this node (see the holder ref above) —
			    NOT as React props, whose synthetic touch/wheel listeners are passive and
			    so cannot preventDefault the browser's own page zoom. The card's aspect
			    ratio follows the deck's selected Size, not a fixed 16:9. */}
			<div ref={previewHolderRef} className={cn('relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden', landscapePhone ? 'bg-muted px-0 py-3' : 'bg-card p-4 sm:p-5')}>
				<PreviewOverlays where="pane" chatDraft={chatDraft} lensFile={lensFile} source={source} chatSheet={mobile} fileSheet={compact} render={overlayRender} frameStyle={overlayFrame} onCloseChat={closeChatDraft} onCloseFile={closeLensFile} />
				{/* pointer-events-none so a swipe over the slide (an engine iframe, which
				    would otherwise swallow the touch) reaches the swipe container. The debug
				    overlay's press-and-hold rides a parent-hosted capture surface layered
				    ABOVE this (debug-overlay.js), so it works regardless of this rule. */}
				{/* The slide fills whatever the pane gives it — there is no fixed width cap.
				    A 760px "comfort cap" used to apply unless the editor was FULLY collapsed,
				    which made the splitter feel one-way: dragging it left shrank the slide, but
				    dragging right did nothing until the editor hit zero and the cap fell off in
				    one jump (#1283). The cap was grafted from the Stage runner-up for the
				    opposite problem — "collapse editor" delivering the same-size slide in a sea
				    of gutter (2026-07-02-resizable-editor-preview-panes.md §5) — and lifting it
				    only at full collapse fixed that one case while leaving every intermediate
				    drag capped. The letterbox math below already bounds growth (paneH × ratio),
				    so removing the cap outright is what makes the drag continuous in BOTH
				    directions without reintroducing the gutter it was added to prevent. */}
				{/* THE SLIDE FRAME (docs/src/lib/slide-frame.ts): this box never shapes the slide.
				    No radius, border or background of its own. The ENGINE draws the slide's edge
				    (a 1px keyline in the deck's --border, following its own corner and leaving the
				    spectrum whole); this box adds only the lift shadow. A fixed
				    `rounded-xl` here once rounded every square deck (#1649); copying a measured
				    radius back fixed that but needed a timing backoff and reached two of a dozen
				    hosts. On an iPhone in landscape the slide is the whole show, so the frame
				    drops to nothing. */}
				<div ref={previewBoxRef} data-slide-frame className={cn('pointer-events-none relative overflow-hidden', noSelect)}
					// CONTAIN to a clean deck-ratio (usually 16:9) box. Width = the SMALLER of the
					// pane's measured width and its height-derived width (paneH × ratio) — see
					// `previewPaneSize` above for why this is JS-measured, not `cqh`. So it fits
					// inside the pane on ANY shape: a portrait phone binds to width (letterboxed
					// top/bottom), landscape binds to height. Before the first real measurement the
					// box falls back to `100%`. On a first load that layout does not paint: the
					// observer's first size with both sides positive commits before the frame does
					// (see `measure` in `previewHolderRef`). A holder that is still 0 tall paints the
					// fallback until it has a height; a remounted holder keeps the last size until its
					// own first measurement lands.
					// The live preview lives IN-FLOW inside this box (no hoisted host tracking it),
					// so the box's own geometry IS the preview geometry — and the loading
					// placeholder, which fills this same box, tracks the drag with it.
					style={{
						aspectRatio: `${previewRatio[0]} / ${previewRatio[1]}`,
						width: previewPaneSize
							? `${Math.floor(Math.min(previewPaneSize.w, previewPaneSize.h * previewRatioValue))}px`
							: '100%',
						boxShadow: landscapePhone || deckBlank ? 'none' : slideFrameShadow('card'),
					}}>
					{/* The editor's live preview lives IN-FLOW here (no hoisted fixed host, no
					    measure-and-track controller). Being a normal layout child, the browser keeps
					    it glued to this box through split-drag, keyboard, pinch-zoom, and the iOS
					    URL-bar for free — the fixed-vs-visual-viewport drift is structurally
					    unreachable because nothing is a position:fixed element chasing a slot.
					    Present renders its OWN preview (PresentOverlay), so this one idles
					    (active=false) while presenting but stays warm. */}
					{/* Preview-scoped boundary — a render/effect throw in the live preview (e.g. a
					    chart slide's anima reveal/teardown, #1186) is contained HERE, leaving the
					    editor + toolbar + slide navigator alive, instead of unmounting the whole
					    island. `resetKeys` clears the fault when the user navigates to another
					    slide or deck, so a per-slide fault self-recovers without a reload. */}
					{/* onError feeds the crash sentinel: a React fault is contained here and never
					    reaches `window`, so without this hand-off the trail would show the preview
					    going quiet with no reason recorded. */}
					<ErrorBoundary label="The preview" resetKeys={[deck.id, slideNo]} onError={(err) => { tellShell('crashed'); noteCrashError(err, 'preview boundary'); }}>
						<FocusedPreview hub={hub} index={deckIndex} viewChunks={viewChunks} viewIndex={viewIndex} paneMod={paneMod} slideText={slide} lead={previewLead} source={source} fm={fm} frontMatter={previewFm} focused options={options} sample={editorSample} slideCount={viewSlides.length} slideMarkdown={editorSlideAlone} paneCounts={editorPaneCounts} deckId={previewDeckId} webOrigins={webAllowed} drawn={editorDrawn} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={previewExtraCss} active={editorSlotVisible} followWhenParked coalesce className={presentOpen ? 'hidden' : 'size-full'} aria-label="Live deck preview" onFirstRender={onPreviewFirstRender} onFailed={onPreviewFailed} onRender={onLivePreviewRender} onPaint={onLivePreviewPaint} onOverflow={setSlideClipped} onSparkFit={setSparkFit} loader reloadSafe={reloadSafe} beforeReload={flushForReload} bake={newcomerBake} chartDetail liveLayout />
					</ErrorBoundary>
					{/* AN EMPTY DECK previews as empty, not as a blank slide numbered 1 (2026-11-17-compose-empty-deck.md). The
					    preview stays mounted and warm under it, so the first slide paints without a cold start. */}
					{wait.cover}
					{deckBlank && (
						<div data-preview-empty="" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-border bg-[var(--bg)] p-4 text-center">
							<span className="font-serif text-[17px] font-semibold text-[var(--text-heading)]">No slides yet</span>
							<span className="text-[13px] text-[var(--text-body)]">Your first slide shows here.</span>
						</div>
					)}
				</div>
			</div>
			{/* THE STRIP STACK: whatever stands on the strip (the clip notice) and the strip itself, in one box. The
			    New slide door and the strip's action note float ABOVE this box, not above the strip row, so a notice
			    that appears on the strip pushes them up with it. Anchored to the row, the door sat on the notice's
			    "Use Huddle" button and swallowed its clicks (venue-fixed-size.spec.ts, followups 3057-p2). No box
			    of its own (no border, padding or background): without a notice it measures exactly the strip row. */}
			<div className="relative">
			{slideClipped && clipVenue && clipVenue.scale > 1 && effectiveStop !== 'read' && (
				<React.Suspense fallback={null}>
					<ClipNotice venue={clipVenue} down={clipDown} slide={slides[curIndex] ?? ''} splittable={composeLens === 'full'} onSplit={opSplitForVenue} onDown={opVenueDown} />
				</React.Suspense>
			)}
			{/* Slide navigator — jump to any slide, see its component type. Dropped in the
			    cinema morph (iPhone landscape): the whisper layer carries position instead. */}
			{/* The strip: the lead (the slide actions, or the Read verbs at Read), a divider, then ONE
			    picker. The map, when on, takes the pills' place at every width: one way to navigate, and no
			    column eating width beside the slide when panels are open. */}
			{/* Hidden, not unmounted, in the iPhone-landscape cinema morph: the map it holds must stay
			    mounted once opened (see the map below). */}
			<div hidden={landscapePhone || undefined} className={cn('relative flex items-center gap-1.5 border-t border-border bg-background px-3 py-2', landscapePhone && 'hidden')}>
				{/* READ verbs — the Read stop's two actions lead the navigator, in the slot the
				    slide-op rail holds at Write/Craft. "Edit this slide" stays the accent-filled
				    primary (the newcomer's one unmissable step to Write, and not hover-gated);
				    "Read as an article" is Read-only on purpose — it is a way to READ the deck,
				    so it lives on the reading surface and nowhere else (⌘K offers it only here
				    too). They used to float over the slide as an overlay pill; in the bar they
				    cover nothing and sit with the navigation they belong to. Labels drop to
				    icons on a narrow pane (the section is a size container), and the accessible
				    name stays whole either way. */}
				{effectiveStop === 'read' && (
					<>
						{!readHintSeen && (
							<div className="absolute bottom-[calc(100%+8px)] left-3 z-20 flex max-w-[calc(100%-24px)] items-center gap-2 rounded-full border border-border bg-[color-mix(in_srgb,var(--bg-alt)_96%,transparent)] px-3.5 py-1.5 text-[12.5px] text-[var(--text-heading)] shadow-sm backdrop-blur">
								<span>This sample deck is <b className="font-semibold">yours</b> — tap Edit this slide to change it.</span>
								<button type="button" onClick={dismissReadHint} aria-label="Dismiss hint" className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-[var(--text-heading)]"><X className="size-3.5" /></button>
							</div>
						)}
						<button
							type="button"
							aria-label="Edit this slide"
							onClick={() => { dismissReadHint(); if (mobile) setMobilePane('edit'); changePosture('write'); }}
							className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--on-accent)] shadow-sm transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_88%,var(--text-heading))]"
						>
							<PencilLine className="size-3.5" /><span className="hidden @[30rem]:inline">Edit this slide</span>
						</button>
						<button
							type="button"
							aria-label="Read as an article"
							onClick={() => setView('article')}
							className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] font-semibold text-[var(--text-heading)] transition-colors hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] hover:text-[var(--accent)]"
						>
							<FileText className="size-3.5" /><span className="hidden @[30rem]:inline">Read as an article</span>
						</button>
						<span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
					</>
				)}
			{!mapShowing && <SlideRail sideways={landscapePhone} hub={hub} index={deckIndex} view={viewChunks} readLabels={effectiveStop === 'read'} liveBySlide={liveBySlide} onPick={onSlidePick} actions={stripActions} onAddFirst={stripEditable && !(startGridShown && !mobile) ? addFirstSlide : undefined} />}
			{/* Once opened the map stays mounted and is only hidden: WebKit never gives back a preview frame
			    that is destroyed, so closing it must not tear its pool down (ui/keep-mounted.tsx). */}
			{mapMounted && (
				<div className={cn('h-[116px] min-w-0 flex-1', !mapOn && 'hidden')} hidden={!mapOn}>
					<ErrorBoundary label="The slide map" fallback={() => null} onError={onMapFailed}>
					<Frozen active={mapOn && !landscapePhone}>
					<React.Suspense fallback={null}>
						<StudioMap hub={hub} index={deckIndex} view={viewChunks} onPick={onSlidePick} options={deckOptions} sample={editorSample} front={previewFm} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={previewExtraCss} aspect={previewRatioValue} orientation="horizontal" people={liveBySlide} classLabels={effectiveStop !== 'read'} onReady={onMapReady} actions={stripActions} onAddFirst={stripEditable && !(startGridShown && !mobile) ? addFirstSlide : undefined} />
					</React.Suspense>
					</Frozen>
					</ErrorBoundary>
				</div>
			)}
				{/* The map toggle moved to the preview bar; only the Read stop, which has no bar, keeps
				    it at the strip's end. */}
				{previewChromeless && (
					<Tip label="Slide map — every slide as a thumbnail, in place of the slide pills"><button
						type="button"
						aria-label="Slide map"
						aria-pressed={mapOn}
						onClick={toggleMap}
						className={cn('ml-auto grid size-8 shrink-0 place-items-center rounded-lg border bg-card transition-colors [@media(pointer:coarse)]:size-11', mapOn ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-border text-muted-foreground hover:text-[var(--text-heading)]')}
					>
						<GalleryVerticalEnd className="size-4" aria-hidden />
					</button></Tip>
				)}
			</div>
			{stripNote && !landscapePhone && (
				// Not a live region: a note mounts fresh per action, and a fresh region is mostly not announced. The
				// shell's one Announce says each result in words (2026-10-27-slide-structure-strip.md §9).
				<div key={stripNote.n} data-strip-note="" className="absolute bottom-[calc(100%+8px)] left-3 z-20 flex max-w-[calc(100%-10rem)] items-center gap-2 rounded-full border border-border bg-[color-mix(in_srgb,var(--bg-alt)_96%,transparent)] py-1 pr-1 pl-3.5 text-[12.5px] text-[var(--text-heading)] shadow-sm backdrop-blur">
					<span className={cn('truncate', stripNote.undo === null && 'pr-2.5')}>{stripNote.text}</span>
					{stripNote.undo !== null && (
					<button
						type="button"
						onClick={() => {
							// The op is the newest step only while the deck is still what it left; then Undo is the one history's.
							const left = stripNote.undo;
							setStripNote(null);
							if (sourceRef.current === left) runHistoryRef.current('undo');
						}}
						className="shrink-0 rounded-full px-2.5 py-0.5 font-semibold text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] [@media(pointer:coarse)]:py-1.5"
					>
						Undo
					</button>
					)}
				</div>
			)}
			{/* The one add door, floating over the preview's bottom-right corner just above the strip stack, like Gmail's
			    Compose: the owner's call, so it stands out at every width (2026-10-27-slide-structure-strip.md §5). The strip
			    row is display:none in the iPhone-landscape cinema morph, and the door goes with it. */}
			{newSlideShown && !landscapePhone && (!mobile || effPane === 'preview') && <NewSlideButton variant="fab" onChoose={opAddSlide} onSplit={slidePickerPanel.load} confirmation={addedNote} className="absolute right-4 bottom-[calc(100%+16px)] z-20" />}
			</div>
			{!previewChromeless && (
			<div className="flex items-center gap-3 border-t border-border px-4 py-1.5 font-mono text-[11px] text-muted-foreground">
				<span className="inline-flex shrink-0 items-center gap-1 text-[var(--pass)]">● Live</span>
				<span className="truncate">{palette} · {mode}</span>
				{/* Ratio + count hide on a NARROW PANE (container query, not the sm: viewport —
				    a wide iPad viewport with a dragged-narrow pane would otherwise keep showing
				    it and crowd the row). */}
				{/* The pre-paint shell draws this same caption for a deck it can name (studio.astro,
				    DECK_CAPTIONS). Keep the two on deckCaption: Lighthouse takes this span as the
				    page's largest paint on a phone when the shell's copy is missing, and that moved
				    mobile LCP from about 5 s to 14 s (issue #2085). */}
				<span className="flex-1" /><span className="hidden shrink-0 @[20rem]:inline">{wait.opened(deckCaption(previewRatio, pages.inView))}</span>
			</div>
			)}
		</section>
	);

	// The collapsed-pane restore rails + the divider. The rail lives INSIDE its
	// pane's Panel (react-resizable-panels collapses the pane to `collapsedSize`
	// = 46px); it's hidden until the group carries data-split-collapsed for that
	// side, then it fills the 46px strip (the pane section hides in tandem). Rail
	// badges keep the collapsed pane honest: the editor rail carries the amber
	// issue pill (never editing blind), the preview rail a slide count. 46px
	// matches the Inspector rail geometry so adjacent rails read as a group.
	const splitRailA = (
		<button
			type="button"
			data-slot="split-rail"
			data-side="a"
			className="hidden h-full w-full cursor-pointer flex-col items-center gap-2 border-r border-border bg-[var(--bg-alt)] py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent)] group-data-[split-collapsed=a]/split:flex"
			aria-label="Expand editor"
			title="Expand editor"
			onClick={() => splitApiRef.current.expand('a')}
		>
			<ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			<span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground [writing-mode:vertical-rl]">{EDIT_MODE_LABEL[editMode]}</span>
			{issues > 0 && (
				<span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_8%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn)]"><AlertTriangle className="size-3" />{issues}</span>
			)}
		</button>
	);
	const splitHandle = <ResizableHandle aria-label="Resize editor and preview" elementRef={split.handleRef} className="group-data-[studio-stop=read]/split:hidden" />;
	const splitRailB = (
		<button
			type="button"
			data-slot="split-rail"
			data-side="b"
			className="hidden h-full w-full cursor-pointer flex-col items-center gap-2 border-l border-border bg-[var(--bg-alt)] py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent)] group-data-[split-collapsed=b]/split:flex"
			aria-label="Expand preview"
			title="Expand preview"
			onClick={() => splitApiRef.current.expand('b')}
		>
			<ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			<span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground [writing-mode:vertical-rl]">Preview</span>
			<span className="font-mono text-[10px] text-muted-foreground">{viewSlides.length}</span>
		</button>
	);

	// ── Left activity bar (desktop) — the ONE launcher for every panel ────────
	// The rail itself is `ActivityRail` in chrome-parts.tsx, shared with the pre-paint
	// instant shell (which renders it at build time with every panel closed). What stays
	// here is only the STATE: which slot is showing, and what a click does to it.
	const activityBar = (
		<ActivityRail
			state={{ assistant: activeAssistant, settings: activeSettings, recent: lastPane }}
			onAssistant={(id) => paneMove(() => { notePane(); setActiveAssistant((p) => (p === id ? null : id)); })}
			onSettings={(id) => paneMove(() => { notePane(); setActiveSettings((p) => (p === id ? null : id)); })}
			onWorkspace={() => setWorkspaceOpen(true)}
		/>
	);

	// Feedback — a persistent, one-tap entry point (not gated on onboarded — first
	// impressions matter too). Opens a pre-filled GitHub issue; no token, no backend.
	// It rode the SAME tail slot in both of the row's former headers so that stepping the
	// dial never moved it; there is one header now, so that is structural rather than
	// maintained. Before either, it lived only in the Craft header, which made the desktop
	// right cluster jump 70px on every Write↔Craft step and left Read and Write with no
	// feedback affordance at all.
	/**
	 * THE BRAND BLOCK — TWO controls, not one: the MARK goes home, the WORDMARK opens the
	 * workspace menu.
	 *
	 * They were a single button, so the only way to reach the marketing site from the Studio
	 * was the browser's back button, and clicking the thing every other page on this site
	 * treats as a home link opened a menu instead. The owner asked, 2026-09-05, to separate
	 * the logo from the wordmark and its deck drop-down, and for a touch or click on the logo
	 * to go to the home page.
	 *
	 * The mark is a real `<a href>`, not a button with an `onClick`: middle-click, ⌘-click and
	 * "copy link address" all work, and it matches `SiteHeader.astro`'s `sh-brand` — same
	 * destination, same accessible name (`Feybon — home`).
	 *
	 * THE TWO SIT IN ONE GROUP with a 2px gap, NOT as two header children. The header's own
	 * gap is 6px (12px at desktop), so two loose children would read as two unrelated objects
	 * AND cost 4px more than the group does. Each half keeps its own hover ground and its own
	 * focus ring, which is what says they are two targets.
	 *
	 * THE SPLIT COSTS WIDTH, and the number is measured, not derived: the group is 62px below
	 * 640, 70px at 640–1099 and 134px at ≥1100, against 58 / 64 / 128 for the single button it
	 * replaced. That is +4px / +6px / +6px — the second box's own padding, which is the price
	 * of a second target.
	 *
	 * DO NOT CITE `MIN_SPARE_AT_FLOOR` AS THE PROOF THAT IT FITS. An earlier version of this
	 * note did, and the guard cannot resolve 6px: `spareAt` measures 246px at 700, of which 188
	 * is the DECK PILL'S OWN shrink range (230px down to its 42px floor), not row headroom. So a
	 * ≥16px assertion carries ~230px of slack and is structurally incapable of failing on a
	 * change this size. The number that means something is spare with the pill PINNED — 58px at
	 * 700, Craft, fonts loaded — and `scrollWidth === clientWidth` at all nine sampled widths.
	 *
	 * The menu itself is unchanged, and it persists at EVERY width and stop — the first item
	 * on the persist list (owner, 2026-08-18: *"as the available width decreases things that
	 * persist are the logo drop down, deck selection dropdown, dial and search"*).
	 */
	// ONE class list for both halves' shared box, so the two targets are the same height and
	// carry the same hover ground and the same focus ring. The ring is `Button`'s own idiom
	// (`ui/button.tsx`) rather than the UA default: the mark is now the FIRST focusable thing
	// in the app, and a square browser outline on a `rounded-md` chip is the one place a
	// keyboard user meets the Studio.
	const BRAND_BOX =
		'flex h-8 shrink-0 items-center rounded-md px-1 outline-none transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_9%,transparent)] focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:px-1.5';
	const brand = brandClasses(compact);
	const brandLauncher = (
		<div className="flex shrink-0 items-center gap-0.5">
			<Tip label="Feybon — home">
				<a href={HOME_HREF} aria-label="Feybon — home" className={cn(BRAND_BOX, brand.home)}>
					<FeybonMark mode={mode} className={brand.symbol} />
				</a>
			</Tip>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					{/* The chevron shows at EVERY width — below 1100 it is the whole trigger, and
					    without it the compact launcher would be an invisible target beside the mark. */}
					<button type="button" className={cn(BRAND_BOX, 'gap-1.5 sm:gap-2', brand.menu)} aria-label="Feybon — workspace launcher">
						{/* DESKTOP ONLY. Below 1100 the header is out of room — adding the feedback
						    button pushed the ⋯ Menu clean off an 820px tablet — and 64px of
						    decoration is the first thing to spend when the mark and the chevron
						    already say "brand, and it opens".
						    Gated on `compact`, NOT on a Tailwind width class, because Tailwind's
						    `lg` is 1024px and this app's desktop boundary is 1100px. A `lg:inline`
						    here reclaimed nothing across 700–1023 that mattered and nothing AT ALL
						    across 1024–1099 — that band rendered the wordmark either way, so it
						    paid the feedback button's 44px straight out of the deck title (at
						    1024 the title fell from `Markdo…` to `M…`). Same source of truth as
						    every other gate in this header is what keeps that from recurring. */}
						{!compact && <BrandName cap={15.14} height={27} className="text-[var(--text-heading)]" />}
						<ChevronDown className="size-4 text-muted-foreground" />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-60">
					<DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Workspace</DropdownMenuLabel>
					<DropdownMenuItem onSelect={() => setView('compose')}><Layers className="size-4" /><div><div className="font-semibold text-[var(--text-heading)]">Decks</div><div className="text-[11px] text-muted-foreground">Your saved decks</div></div></DropdownMenuItem>
					<DropdownMenuItem onSelect={() => setView('foundry')}><PencilRuler className="size-4" /><div><div className="flex items-center gap-1.5 font-semibold text-[var(--text-heading)]"><span>Foundry</span><Badge variant="preview">Preview</Badge></div><div className="text-[11px] text-muted-foreground">Palette &amp; Layout Studio</div></div></DropdownMenuItem>
					{/* Deck CRUD — New deck AND Import deck… — lives in the deck switcher, so
					    the launcher is app navigation only and the two adjacent menus never
					    offer the same action twice. Import sat here until 2026-10, where people
					    looking beside "New deck" concluded the Studio could not import at all. */}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);

	/**
	 * THE ROW'S RIGHT-HAND SIDE, COLLAPSED INTO ONE CONTROL WHILE THE SEARCH IS OPEN.
	 *
	 * Opening the inline ⌘K field used to make the trailing cluster VANISH — the row
	 * reclaimed its right-hand side and gave the width to the field. The owner tapped
	 * that on a real iPad: *"it looks really odd that it takes up all the space. i would
	 * much rather we collapse the icons to the right into a hamburger menu."* The
	 * reclaimed width is still right (at tablet the row has 0px of spare, so the field
	 * could not otherwise open at all); what was wrong is that the row's right edge
	 * disappeared with it, and a bar with nothing on one end reads as broken rather than
	 * as focused.
	 *
	 * So the width is still reclaimed — the cluster just collapses into one 26px button
	 * instead of into nothing, and every control it displaces is inside it.
	 *
	 * WHAT GOES IN IS "EVERYTHING THE ROW HIDES", the owner's call over a narrower
	 * Present/Share/feedback set. That differs by tier, which is why the gates below are
	 * not decoration:
	 *   desktop → theme, light/dark, tours, Present, Share, feedback, Workspace
	 *   tablet  → the above MINUS the desktop-only appearance segment and tours button,
	 *             PLUS Coach, Chat, Settings, and the contents of the ⋯ menu the row
	 *             carries there (Library, Lenses) — because the row hides that ⋯ too, so
	 *             everything reachable THROUGH it is also displaced.
	 * `bp === 'tablet'` rather than `compact`, matching the gates on the controls this
	 * stands in for; `WhileSearching` answers false on a phone, so no phone branch is owed.
	 *
	 * NOT the "Search / commands" row the tablet ⋯ carries. It opens the very field this
	 * menu only exists underneath.
	 *
	 * `data-inline-search-keep-open` is load-bearing: this button is a SIBLING of the
	 * Command widget, and the field's capture-phase outside-click dismissal would
	 * otherwise close the search on the pointerdown that opens this menu, unmounting the
	 * trigger mid-press. See the note at that effect in CommandPalette.tsx.
	 *
	 * Every row closes the search on its way out (`fromOverflow`), because running one of
	 * these is leaving the search, and a field left open behind a Share dialog is the
	 * transport bug #1198 is about in a different costume.
	 */
	const fromOverflow = (fn: () => void) => () => {
		setCmdOpen(false);
		fn();
	};
	/**
	 * A MENU ROW IS VISIBLE EXACTLY WHEN ITS INLINE TWIN IS NOT — otherwise the same action
	 * has two homes at the same moment, which is the duplication this row keeps removing
	 * elsewhere (Slide settings, Send feedback).
	 *
	 * Two things decide it. The WIDTH LADDER is CSS (`Present` is `md:inline-flex`, so its
	 * menu row is `md:hidden`), and it has to stay CSS so the pre-paint skeleton can mirror
	 * it. Whether the SEARCH has taken the row is `cmdGate`'s, and when it has, every inline
	 * control is gone at every width — so the menu shows everything again.
	 */
	// The ☰ menu at tablet and desktop width. Its body (StudioMenuBody.tsx: the rows `studioMenu` names,
	// with Theme, Light / dark and Show me drilling in) ships with the shell; see `overflowMenu`. The handlers
	// live here, where the state is.
	const menuRun: Partial<Record<StudioMenuRowId, () => void>> = {
		present: openPresent,
		share: openShare,
		coach: () => paneMove(() => setActiveAssistant((p) => (p === 'coach' ? null : 'coach'))),
		chat: () => paneMove(() => setActiveAssistant((p) => (p === 'chat' ? null : 'chat'))),
		inspector: () => paneMove(() => setActiveSettings((p) => (p ? null : 'deck'))),
		// The desktop dock renders only at Craft, so reveal it first, as the palette and openLive do.
		library: () => paneMove(() => { if (desktop) revealCraftDock(); setLibraryOpen(true); }),
		lenses: () => paneMove(() => { if (desktop) revealCraftDock(); setLensesOpen(true); }),
		history: () => setHistoryOpen(true),
		live: openLive,
		shortcuts: () => setShortcutsOpen(true),
		feedback: () => setFeedbackOpen(true),
		settings: () => setWorkspaceOpen(true),
	};
	const menuRunWrapped = Object.fromEntries(Object.entries(menuRun).map(([k, fn]) => [k, fromOverflow(fn as () => void)])) as typeof menuRun;
	// Present and Share are inline from `md` up; their rows hide there (CSS, so the skeleton can match).
	const menuTwin = (id: StudioMenuRowId) => (id === 'present' || id === 'share' ? 'md:hidden' : undefined);
	const noTwin = () => undefined;
	// The rows ship with the shell, so ☰ opens full on the first tap, even during startup. As a lazy chunk they queued
	// behind the Studio's startup, and on a cold iPad a tap showed nothing for 15 to over 30 s (#4169).
	const overflowMenu = (searching: boolean) => (
		<DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon-sm" aria-label="More controls" data-demo="menu" data-inline-search-keep-open="" className="shrink-0"><MenuIcon className="size-[18px]" /></Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" data-inline-search-keep-open="" className="w-56 overflow-hidden p-0">
				<ScrollFade className="max-h-[70vh] overflow-y-auto p-1">
					<StudioMenuBody
						width={bp === 'tablet' ? 'tablet' : 'desktop'}
						tours={TOURS}
						toursOn={toursOn && !demoActive}
						run={menuRunWrapped}
						twin={searching ? noTwin : menuTwin}
						mode={mode === 'dark' ? 'dark' : 'light'}
						onPickMode={(m) => { if (m !== mode) fromOverflow(toggleMode)(); }}
						onStartTour={(id) => fromOverflow(() => showMe(id))()}
						mac={isMacLike()}
					/>
				</ScrollFade>
			</DropdownMenuContent>
		</DropdownMenu>
	);

	// The deck switcher — deck identity + CRUD (Switch / Rename / New). ONE control, drawn
	// at EVERY width and EVERY stop. Read used to get a dead title label instead, on the
	// theory that managing decks is a Write-and-up concern; a reader whose saved posture is
	// Read then had no route to their other decks anywhere in the app, and the row's left
	// run changed shape on every dial step. Deck navigation is not strippable chrome
	// (owner, 2026-09-05: *"read doesn't allow you to select a deck which is wrong imo"*).
	const deckSwitcher = (
		<DropdownMenu open={deckMenuOpen} onOpenChange={setDeckMenuOpen}>
			<DropdownMenuTrigger asChild>
				{/* No fixed width cap at ANY width — the deck title is the user's orientation,
				    so the pill sizes to its content and lets the flex-1 spacer to its right
				    absorb the bar's free space. It's the one shrinkable item (min-w-0 + a
				    truncating title; every sibling is shrink-0), so it shows the title in FULL
				    whenever there's room and truncates only when the bar genuinely fills —
				    never clipped to an arbitrary 180/260px.
				    ── THE FLOOR (#1417) ──────────────────────────────────────────────
				    `min-w-0` alone lets this pill shrink BELOW the intrinsic width of its own
				    `shrink-0` children, which then render OUTSIDE its border box: at 700px the
				    chevron sat up to 20.5px past the pill's right edge, visibly clipped. That
				    failure is invisible to every overflow oracle in the repo, because all of
				    them read `scrollWidth` on the HEADER — and the pill is precisely the element
				    engineered to keep the header's `scrollWidth` quiet while it absorbs the
				    pressure, so it is the one element that can break silently. `min-w-*` stops
				    the shrink where the pill's own children still fit and lets the ROW overflow
				    honestly instead, where the header-level guards can see it.
				    The number is the pill's non-shrinking content, and it is arithmetic over the
				    classes on this very tag — keep the two in step (the e2e spec re-derives it
				    from the rendered box and fails if they drift):
				      compact  2px border + 2x8px `px-2`    + 8px `gap-2` + 16px chevron = 42px
				      desktop  2px border + 2x10px `px-2.5` + 2x8px gaps + 8px dot + 16px = 62px
				    Structural alternatives were measured and rejected: dropping `min-w-0` so the
				    pill's own `min-width: auto` floors it pins the pill at the FULL title width
				    (a flex item's min-content contribution is not reduced by `min-width:0` on the
				    truncating child), and `contain: inline-size` on the title zeroes its intrinsic
				    size in BOTH directions — the pill then never grows to show a title at all. */}
				<button type="button" data-demo="deck-switcher" className={cn(BAR_CONTROL, 'flex items-center gap-2 rounded-md border border-border bg-background text-left hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]', compact ? 'min-w-[42px] px-2' : 'min-w-[62px] px-2.5')}>
					{/* The active-deck dot is DESKTOP-ONLY decoration. Below 1100 it cost 16px
					    (dot + its gap) out of a pill that had 51px to spend at the 700px floor —
					    so the deck title, the thing this pill exists to show, rendered at ZERO
					    width while a decorative dot held its ground. Same trade the wordmark in
					    the launcher beside it already makes, and the same boundary (`compact`,
					    the app's own 1100px line, never Tailwind's `lg`). */}
					{/* …and it is `--text-body`, not `bg-primary`. `--primary` IS `--accent`
					    (tailwind.css maps them), so a self-declared decoration was drawing in
					    the bar's scarcest signal color — accent is a pointer, and this one
					    pointed at nothing. Decoration in the pointer color is a false pointer;
					    the accent budget is spent once, on Present.
					    `--text-body` rather than `--text-muted`, though: muted took this dot from
					    5.96:1 to 2.64:1 in cuoio, which is the site's DEFAULT palette — trading a
					    false pointer for a dot nobody can see is not the fix. Body keeps it
					    legible while leaving accent to mean one thing. */}
					{!compact && <span className="size-2 shrink-0 rounded-full bg-[var(--text-body)]" />}
					<span className="truncate text-sm font-semibold text-[var(--text-heading)]">{deckTitle}</span>
					{/* Slide-count meta shows only when the bar has room (≥xl); on a tight
					    desktop/tablet the deck title takes priority. */}
					{/* `--text-body`, not `--text-muted`, for the same reason as the dial labels
					    and the ⌘K placeholder: this is READ TEXT (the deck's slide count), and
					    `--text-muted` is the theme's declared-decorative, WCAG-exempt channel —
					    2.64:1 measured here at 11px, where 1.4.3 wants 4.5:1. Found while
					    verifying the other two; same root cause, same header, so it is fixed
					    here rather than logged. */}
					<span data-shell-unknowable="deck-meta" className={cn('hidden font-mono text-[11px] text-[var(--text-body)] xl:inline', DECK_META_SLOT)}>{wait.opened(pages.chip)}
					</span>
					<ChevronDown className="size-4 shrink-0 text-muted-foreground" />
				</button>
			</DropdownMenuTrigger>
			{/* New deck focuses Compose's line inside the tap: closing, the menu must not hand the focus back to this trigger,
			    which would drop the keyboard (`keepMenuFocusRef`). */}
			<DropdownMenuContent align="start" className="w-72" onCloseAutoFocus={(e) => { if (!keepMenuFocusRef.current) return; keepMenuFocusRef.current = false; e.preventDefault(); }}>
				<DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Switch deck</DropdownMenuLabel>
				{deckList.map((d) => (
					// Named by its title and slide count, never by the trash inside it: a menu item takes a visible button's label
					// into its name, so a hovered row read "Q3 Board Review Delete Q3 Board Review" (the checker, 2026-12-21).
					// Delete or Backspace deletes the highlighted deck, the keyboard's way to the trash (Radix keeps Tab out of a
					// menu, so the button itself is not reachable by keyboard); Undo is on the notice, as for the trash.
					<DropdownMenuItem
						key={d.id}
						onSelect={() => pickDeck(d)}
						className="group"
						aria-labelledby={`deck-row-${d.id} deck-row-${d.id}-meta`}
						aria-keyshortcuts={decks.length > 1 ? 'Delete' : undefined}
						onKeyDown={(e) => {
							if (decks.length < 2 || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
							e.preventDefault();
							removeDeck(d.id);
						}}
					>
						<span className={cn('size-2 shrink-0 rounded-full', d.id === deck.id ? 'bg-[var(--accent)]' : 'bg-primary')} />
						<span id={`deck-row-${d.id}`} className="truncate font-semibold text-[var(--text-heading)]">{d.title}</span>
						{/* shrink-0: the title beside this is the flexible one (it truncates). Without
						    it a long deck name squeezes the meta until `7 slides` wraps to two lines
						    and the row grows — visible the moment a deck is named by a long heading. */}
						{/* With a mouse, the trash shows over the slide count on hover: it is positioned out of the flow, so it takes no
						    room and the row keeps its size, and the count only turns `invisible`. Swapping them with `display` grew
						    the row from 32 to 37 px and moved the menu under the pointer (owner, 2026-12-21). A touch screen has no
						    hover, so there the trash always shows beside the count, and its transparent hit area is the row's own
						    right 44 px, top to bottom: the `::after` is placed on the menu item (the nearest positioned box), so it
						    never reaches into the row above or below, where a tap would delete the wrong deck; one tap deletes and the notice's Undo brings the deck back, as for a Library
						    photo (owner's pick A, 2026-12-21). */}
						<span className="ml-auto flex shrink-0 items-center gap-1 not-pointer-coarse:relative">
							<span id={`deck-row-${d.id}-meta`} className="font-mono text-[11px] text-muted-foreground not-pointer-coarse:group-hover:invisible">{d.id === deck.id ? wait.opened(pages.label, <DeckSwitcherMeta id={d.id} />) : <DeckSwitcherMeta id={d.id} />}</span>
							{decks.length > 1 && (
								<button
									type="button"
									aria-label={`Delete ${d.title}`}
									className={cn(
										'cursor-pointer rounded border-0 bg-transparent p-0.5 text-muted-foreground hover:text-destructive',
										'not-pointer-coarse:invisible not-pointer-coarse:absolute not-pointer-coarse:top-1/2 not-pointer-coarse:right-0 not-pointer-coarse:-translate-y-1/2 not-pointer-coarse:group-hover:visible',
										'pointer-coarse:p-1.5 pointer-coarse:after:absolute pointer-coarse:after:inset-y-0 pointer-coarse:after:right-0 pointer-coarse:after:w-11 pointer-coarse:after:content-[""]',
									)}
									onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeDeck(d.id); }}
								><Trash2 className="size-3.5" /></button>
							)}
						</span>
					</DropdownMenuItem>
				))}
				<DropdownMenuSeparator />
				<DropdownMenuItem onSelect={renamePrompt}><PencilLine className="size-4" />Rename “{deckTitle}”</DropdownMenuItem>
				<DropdownMenuItem data-demo="new-deck" onSelect={() => newDeck()}><Plus className="size-4" />New deck</DropdownMenuItem>
				{/* Beside New deck, because it IS a new deck — one made from a file: a .feybon,
				    Markdown, a webpage export, or a PDF / PowerPoint exported re-openable. */}
				<DropdownMenuItem onSelect={() => importInputRef.current?.click()}><Upload className="size-4" />Import deck…</DropdownMenuItem>
				{/* Deleted decks wait 7 days in the vault's Trash; this opens the version-history sheet on its Deleted tab. */}
				<DropdownMenuItem onSelect={openDeleted}><Trash2 className="size-4" />Deleted</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);

	// ONE palette, three transports (2026-08-16). The props are built once here and handed
	// to whichever surface the width calls for: `cmdInline` is the desktop header combobox,
	// `cmdPalette` the overlay every other tier uses. They are MUTUALLY EXCLUSIVE — desktop
	// renders only the inline one, compact only the overlay — so `⌘K` never has two homes
	// and the command list has exactly one definition (CommandPalette.tsx).
	// THE ACTION LIST (studio-commands.ts) — every palette verb, defined once. The palette renders
	// its Actions rows from it and a lesson runs a verb by id through it, so a lesson's "I'll do it
	// for you" is exactly the row. A command is left out while it would do nothing, so the palette
	// never lists a dead row. Labels are e2e anchors: keep them stable.
	const studioCommands: StudioCommand[] = [
		{ id: 'present', group: 'actions', label: 'Present', icon: Play, keywords: ['slideshow', 'full screen', 'play'], run: openPresent },
		{ id: 'share', group: 'actions', label: 'Share…', icon: Share2, keywords: ['send', 'export', 'download'], run: openShare },
		{
			id: 'export-pdf',
			group: 'actions',
			label: 'Export as PDF…',
			icon: FileDown,
			keywords: ['pdf', 'download', 'save', 'print'],
			run: whenOpen(() => {
				setShareStart('pdf');
				openShare();
			}),
		},
		{ id: 'reshape', group: 'actions', label: 'Reshape for a reader', icon: Sparkles, run: () => paneMove(() => { revealCraftDock(); setLensesOpen(true); }) },
		...(insertLayouts.length > 0 ? [{ id: 'insert', group: 'actions', label: 'New slide…', icon: Plus, keywords: ['add', 'add slide', 'insert', 'layout'], run: () => { setInsertTarget(null); setInsertOpen(true); } } satisfies StudioCommand] : []),
		// The slide menu's actions, for the slide in view (2026-10-27-slide-structure-strip.md §11): only where the strip
		// edits, and each only while it would do something.
		...(stripEditable && renderedSlides > 0
			? ([
					{ id: 'slide-new-before', group: 'actions', label: 'New slide before this one…', icon: Plus, run: () => opAddSlide('before') },
					{ id: 'slide-duplicate', group: 'actions', label: 'Duplicate slide', icon: Copy, run: () => opDuplicate() },
					...(!atFirstSlide ? [{ id: 'slide-move-before', group: 'actions', label: 'Move slide before', icon: ArrowLeftToLine, run: () => opMove(-1) } satisfies StudioCommand] : []),
					...(!atLastSlide ? [{ id: 'slide-move-after', group: 'actions', label: 'Move slide after', icon: ArrowRightToLine, run: () => opMove(1) } satisfies StudioCommand] : []),
					hereHidden
						? ({ id: 'slide-show', group: 'actions', label: 'Show slide', icon: Eye, keywords: ['unhide', 'include', 'skip'], run: () => opHide() } satisfies StudioCommand)
						: ({ id: 'slide-hide', group: 'actions', label: 'Hide slide', icon: EyeOff, keywords: ['skip', 'exclude', 'leave out'], run: () => opHide() } satisfies StudioCommand),
					...(renderedSlides > 1 ? [{ id: 'slide-delete', group: 'actions', label: 'Delete slide', icon: Trash2, run: () => requestDelete() } satisfies StudioCommand] : []),
				] satisfies StudioCommand[])
			: []),
		// The writing modes, Compose first. Only the one not in use is offered: a row that does nothing is noise.
		...(editMode === 'compose' ? [] : [{ id: 'write-compose', group: 'actions', label: 'Write in Compose', icon: Sparkles, keywords: ['compose', 'rich', 'visual', 'wysiwyg', 'editor'], run: () => setEditMode('compose') } satisfies StudioCommand]),
		...(editMode === 'source' ? [] : [{ id: 'write-source', group: 'actions', label: 'Write in Source', icon: FileText, keywords: ['source', 'markdown', 'code', 'raw', 'text'], run: () => setEditMode('source') } satisfies StudioCommand]),
		{ id: 'insert-icon', group: 'actions', label: 'Insert an icon…', icon: Shapes, keywords: ['icon', 'symbol', 'glyph', 'picture', 'browse'], run: () => setIconsOpen(true) },
		...(posture === 'craft' ? [{ id: 'focus', group: 'actions', label: 'Focus mode — just editor & preview', icon: Focus, run: () => setQuietened(true) } satisfies StudioCommand] : []),
		// Coach, Fix all, light/dark and slide settings each had a button and no row: a learner who
		// searched "check", "fix", "dark" or "notes" found nothing, and their lessons had no verb to
		// do the step with (2026-10-05-studio-lessons.md §Building and Polish).
		{ id: 'coach', group: 'actions', label: 'Coach — check this deck', icon: Gauge, keywords: ['check', 'lint', 'issues', 'problems', 'review'], run: () => paneMove(() => { revealCraftDock(); setActiveAssistant('coach'); }) },
		...(fixableIssues > 0 ? [{ id: 'fix-all', group: 'actions', label: 'Fix all issues', icon: ListChecks, keywords: ['fix', 'repair', 'clean up'], run: fixAllIssues } satisfies StudioCommand] : []),
		// Formatting is an authoring step (lib/authoring/code-format/): it rewrites the source in the
		// editor, so the row is offered only while the deck has a fenced block to format.
		...(/^\s{0,3}(?:```|~~~)/m.test(source) ? [{ id: 'format-code', group: 'actions', label: 'Format code blocks', icon: Braces, keywords: ['format', 'prettier', 'pretty print', 'indent', 'code'], run: () => runFormatCode(editorRef.current, notify) } satisfies StudioCommand] : []),
		{ id: 'toggle-mode', group: 'actions', label: 'Switch light / dark mode', icon: SunMoon, keywords: ['dark', 'light', 'night', 'mode'], run: toggleMode },
		{ id: 'slide-settings', group: 'actions', label: 'Slide settings — look, notes', icon: FileSliders, keywords: ['speaker notes', 'notes', 'slide options'], run: () => paneMove(() => { revealCraftDock(); setInspectorScope('slide'); setInspectorOpen(true); }) },
		{ id: 'foundry', group: 'actions', label: 'Foundry — Palette & Layout Studio', icon: PencilRuler, run: () => setView('foundry') },
		// Read-only: the article is a way to read the deck, so it is offered on the reading surface
		// alone — the same place its bar button lives.
		...(effectiveStop === 'read' ? [{ id: 'read-article', group: 'actions', label: 'Read as an article', icon: FileText, run: () => setView('article') } satisfies StudioCommand] : []),
		{ id: 'library', group: 'actions', label: 'Library — saved palettes & layouts', icon: FileBox, run: () => paneMove(() => { revealCraftDock(); setLibraryOpen(true); }) },
		{ id: 'workspace', group: 'actions', label: 'Settings', icon: SettingsCog, keywords: ['workspace', 'preferences', 'options'], run: () => setWorkspaceOpen(true) },
		{ id: 'shortcuts', group: 'actions', label: 'Keyboard shortcuts', icon: Keyboard, keywords: ['keys', 'hotkeys', 'help', '?'], run: () => setShortcutsOpen(true) },
		{ id: 'watch-demo', group: 'actions', label: 'Watch demo — the Studio drives itself', icon: MonitorPlay, run: () => showMe() },
		{ id: 'feedback', group: 'actions', label: 'Send feedback', icon: FeedbackIcon, run: () => setFeedbackOpen(true) },
		// New deck — the slim Write header's switcher carries it too, but ⌘K is the header's
		// stated "reaches every feature" path, so it must be reachable here.
		{ id: 'new-deck', group: 'deck', label: 'New deck', icon: Plus, keywords: ['create', 'blank'], run: () => newDeck() },
		// Import deck… — the same file picker the deck switcher opens, beside New deck for the same
		// reason: a deck made from a file (.feybon, Markdown, a webpage, a re-openable PDF/PPTX).
		{ id: 'import-deck', group: 'deck', label: 'Import deck…', icon: Upload, keywords: ['open', 'upload', 'feybon', 'pdf', 'pptx', 'powerpoint', 'markdown'], run: () => importInputRef.current?.click() },
	];
	commandsRef.current = studioCommands;

	// DECK SEARCH (S3 of the search-engine plan, #4118): ⌘K finds a deck by what is in it, not only by its title.
	// The index lives in a worker and is saved in IndexedDB (`lib/deck-search-host.ts`); each ⌘K open syncs it, which
	// sends only the decks whose text moved. It waits for the shelf: before it hydrates, a vault deck's text is not here.
	// The client loads on the first ⌘K open, not with the Studio: the route budget (docs/route-budget.d/4154-deck-search.md).
	const deckTextRef = React.useRef<(d: StudioDeck) => string>(() => '');
	deckTextRef.current = (d) => (d.id === deck.id ? sourceRef.current : deckSourceFor(d));
	const deckListRef = React.useRef(deckList);
	deckListRef.current = deckList;
	// A search waits for this open's sync, so one typed before the shelf hydrated still sees every deck: the palette
	// asks once per keystroke and would otherwise keep an empty answer until the next one.
	const deckSyncRef = React.useRef<Promise<void>>(Promise.resolve());
	useGateChange(cmdGate, (open) => {
		if (!open) return;
		deckSyncRef.current = Promise.all([decksReady(), import('@/lib/deck-search-client')])
			.then(([, m]) => m.studioDeckSearch().sync(deckListRef.current.map((d) => ({ id: d.id, title: d.title, text: deckTextRef.current(d) }))))
			.catch(() => {});
	});
	const deckSearch = React.useMemo(
		() => ({
			search: (q: string) =>
				deckHitsFor(q, deckSyncRef.current, () => import('@/lib/deck-search-client'), (id) => {
					const d = deckListRef.current.find((x) => x.id === id);
					return d ? deckTextRef.current(d) : null;
				}),
		}),
		[],
	);
	const cmdProps = {
				onOpenChange: setCmdOpen,
				// Running a command is a deliberate departure, not a dismissal: the drawer
				// must not follow you to wherever the command took you. Without this, all
				// ~31 commands sprang the drawer back open on top of the result.
				onRun: () => setDrawerPendingReturn(false),
				commands: studioCommands,
				lessons: LESSONS,
				onLesson: startLesson,
				decks: deckList,
				deckSearch,
				palettes: BUILTIN_PALETTES,
				onPickDeck: loadDeck,
				onPalette: applyPalette,
				onCollapseEditor: splitUsable && split.collapsed !== 'a' ? () => collapseFromHeader('a') : undefined,
				onCollapsePreview: splitUsable && split.collapsed !== 'b' ? () => collapseFromHeader('b') : undefined,
				onExpandPane: split.collapsed ? () => { const c = splitApiRef.current.collapsed; if (c) splitApiRef.current.expand(c); } : undefined,
				onResetSplit: splitUsable ? () => splitApiRef.current.reset() : undefined,
	};
	// eslint-disable-next-line -- the spread is the point: one prop set, two mount points.
	// DESKTOP AND TABLET BOTH GET THE INLINE FIELD (owner's call, 2026-08-17): ⌘K should not
	// change its presentation with the width. Only the LAUNCHER differs, and only because the
	// tablet row has no pixels for a pill — measured, its flex spacer is 0px from 700 through
	// 834 — so `idlePill` is off there and the ⋯ menu's "Search / commands" row plus ⌘K stay
	// the way in. Phones keep the sheet: its bottom-docked field is a solved keyboard problem
	// (reported from a real device), not a stylistic difference.
	const cmdInline = !mobile ? <GateOpen of={cmdGate}>{(open) => <CommandPalette inline open={open} {...cmdProps} />}</GateOpen> : null;
	const cmdPalette = mobile ? <Gate of={cmdGate}>{(open) => <CommandPalette open={open} {...cmdProps} />}</Gate> : null;
	/**
	 * THE ROW YIELDS ITS RIGHT-HAND SIDE WHILE THE FIELD IS OPEN (owner's call, 2026-08-17:
	 * "we should reclaim space by hiding everything to the right").
	 *
	 * Before this, the field grew only into the flex spacer, so the cost of opening it landed
	 * on the LEFT: measured at 1440, the deck title went 311 → 263px and the posture dial slid
	 * 48px left, while Present/Share never moved. At tablet it could not open at all, because
	 * the spacer there is 0px. Hiding the trailing cluster inverts that — the controls the user
	 * is not using while searching pay, and the deck they are searching within does not.
	 *
	 * It also dissolves the narrow-desktop burst this branch had to work around: with the tail
	 * gone there is room at 1100/1160 in Craft without leaning on the field's min-width floor.
	 *
	 * Deliberately NOT applied to phones — `cmdInline` is null there and the sheet owns the
	 * whole screen anyway, so there is no row to reclaim.
	 */


	return (
		// Where the phone's back chevron says it goes, published once for every panel
		// below. The answer is a property of the LAUNCH PATH, not of the panel: the
		// Library reached from the ⋯ menu returns there ("‹ Menu"), the same Library
		// reached from the Eight-Cell Bar returns to what was behind it ("‹ Deck").
		// `drawerPendingReturn` is already exactly that signal — it is the flag that
		// decides whether the drawer re-opens when this panel closes — so the chevron
		// and the actual destination cannot disagree.
		//
		// NOT "‹ Studio", which is what this shipped as for one commit and was wrong in a
		// way worth naming: it says you are LEAVING the Studio, and you never do. Every
		// one of these panels is inside it. The three real destinations are the deck, the
		// Foundry view, and this menu — and `hostLabel` is the first two.
		<PanelNav
			back={drawerPendingReturn ? DRAWER_LABEL : hostLabel}
			// Tapping the deck means "put me on the deck". Without this it meant "go back
			// one level", because the pending re-open does not care HOW the child closed —
			// so dismissing a menu-launched panel by tapping the visible deck sprang the ⋯
			// menu up instead of landing on the deck (reported). The back gesture and the
			// "‹ Menu" chevron still step back one level; that is what back means.
			onLeave={disarmDrawerReturn}
		>
		<div ref={rootRef} data-studio-root="" className="lx-ui flex h-[100dvh] flex-col bg-background text-foreground" {...deckDrop.props}>
			{/* The drop sign. `pointer-events-none` is load-bearing, as on the Library's: an
			    overlay that took the pointer would take the `dragleave` too, and stick. */}
			{deckDrop.over && (
				<div data-deck-drop-sign="" className="pointer-events-none fixed inset-0 z-[90] bg-[color-mix(in_srgb,var(--bg)_72%,transparent)] p-3 backdrop-blur-[3px]">
					<div className="grid h-full place-items-center rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] p-6">
						<div className="flex max-w-[380px] flex-col items-center gap-2 text-center">
							<Upload className="size-8 text-[var(--accent)]" />
							<div className="text-[15px] font-bold text-[var(--text-heading)]">Drop to open as a new deck</div>
							<div className="text-[12.5px] leading-relaxed text-muted-foreground">
								A .feybon, .md, .html, or a PDF or PowerPoint exported <span className="whitespace-nowrap">“Re-openable in Feybon”</span>. The deck you have open is not changed.
							</div>
						</div>
					</div>
				</div>
			)}
			{/* Announce a stop change to assistive tech — the surface can change from a
			    keystroke (⌘.) or the "Edit this slide" reveal, which would otherwise be
			    silent (M3/M4 a11y). `stopAnnounce` starts empty and is updated only on a
			    real change (never on mount, never behind Foundry) by the effect above. */}
			<div role="status" aria-live="polite" className="sr-only">{stopAnnounce}</div>
			{/* What the last undo or redo did ("Undid: Theme → Cuoio"), for assistive tech (Filo note §3.4). */}
			<Announce message={undoSay} />
			{/* Loaded on first open: it is not on the startup path, and the Studio's eager bundle is budgeted. */}
			{/* Mounted only while open (so it closes without Radix's fade): every eager byte counts against the budget. */}
			{shortcutsOpen && (
				<React.Suspense fallback={null}>
					<ShortcutsDialog open onOpenChange={setShortcutsOpen} mac={isMacLike()} />
				</React.Suspense>
			)}
			{/* ── Top bar ─────────────────────────────────────────────── */}
			{/* ONE HEADER, EVERY STOP AND EVERY WIDTH (owner, 2026-09-05: *"the shell should
			    also be consistent too. there should be zero shift when moving between these
			    views. the idea being the shell has the same look"*).
			    Desktop Read and Write used to render a SEPARATE, slimmer header — no rule before
			    the deck, a plain title instead of the switcher, and no appearance box or tours in
			    the tail. Two rows meant every Write↔Craft step swapped one whole `<header>` for
			    another, which is #1414: the deck pill reflowed, the rules moved, and the tail slid
			    ~15px before landing back where it started. A row that rebuilds itself cannot be
			    stable no matter how carefully its two copies are kept in step, so there is one copy.
			    What still varies by STOP is the body below — Craft adds the activity rail and the
			    docked panels — and nothing in this band.
			    The cinema morph (iPhone landscape) shows NO header — the slide is the whole
			    screen. Every other width/stop keeps this one. */}
			{!landscapePhone && (
			<SearchBar search={cmdGate} mobile={mobile} className={(searching) => cn('flex h-[54px] shrink-0 items-center gap-1.5 border-b border-border bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] px-2.5 transition-[opacity,translate] duration-200 ease-out',
				// THE CLIP LIFTS WHILE SEARCH IS OPEN — one of the TWO clips the inline dropdown
				// has to clear, and the less interesting one. `overflow-x-auto` is this row's
				// overflow survival valve (#1381), and `overflow-x: auto` computes
				// `overflow-y: auto` too, so it would clip the dropdown into the 54px band.
				// Swapping to `overflow-visible` while the field is open costs nothing: the row
				// cannot be scrolled and focused-elsewhere at the same time, and the valve returns
				// the moment the field closes. The OTHER clip — the one that actually kept the card
				// invisible through three attempts — is the `Command` root's own `overflow-hidden`;
				// it is neutralized in CommandPalette.tsx, and that note is the one to read before
				// touching this, because lifting either clip ALONE paints nothing and invites the
				// wrong conclusion. The scroll valve is KEPT: it never had to be traded away.
				searching ? 'relative z-30 overflow-visible' : 'overflow-x-auto overscroll-x-contain', compact ? 'sm:gap-1.5 sm:px-2.5' : 'sm:gap-3 sm:px-3.5', chromeCollapsed && 'pointer-events-none max-h-0 -translate-y-1 overflow-hidden border-b-0 opacity-0')}>
				{/* SCROLLABLE WHEN IT OVERFLOWS — the failure mode, made survivable. Everything
				    above is about making the row FIT; this is about what happens the day it
				    doesn't. Today the tail simply leaves the screen, silently, and on a tablet
				    the control it takes with it is the ⋯ Menu — the only route to Library,
				    Reader views and Workspace settings (that is #1381, exactly). Raise Chrome's
				    minimum font size (a low-vision setting: Settings → Appearance → Customize
				    fonts) to 18px and the words push this row over again at 700px; at 24px the
				    ⋯ is gone entirely. `overflow-x: auto` turns "unreachable" into "scroll to
				    it" for THAT case and every future one, and it is INERT the rest of the
				    time: a row whose content fits cannot scroll, and shows no scrollbar. The
				    scrollbar is deliberately NOT hidden — it is the only signal that the row
				    has more in it, and `native-widgets.css` already owns how it looks.
				    `overscroll-x-contain` keeps a swipe at either end from chaining into the
				    browser's back gesture. This does NOT weaken the guards: `check:overflow`
				    and `studio-header-fit.spec.ts` both assert `scrollWidth <= clientWidth` on
				    this element, which is exactly as red on a real overflow as it was before. */}
				{/* Below desktop this row runs at the PHONE's density — 6px gaps, 10px side
				    padding — instead of the desktop 12px/14px. `compact` is true on mobile too and
				    `sm:` starts at 640, so this reaches 640–699 as well: that band used to jump to
				    desktop density for 60px just before the mobile layout takes over, and now matches
				    the phone header below it. One fewer seam, not a new one. It carries ~14 gaps, so that is
				    ~78px of width reclaimed at no cost in function at all, which is most of what
				    the posture dial's words are paid for (#1401). Not a third density: below `sm`
				    the header already sat at 6px/10px, so a tablet now reads as a wider phone
				    header rather than a squeezed desktop one. Gated on `compact` — the app's own
				    1100px boundary — never on Tailwind's `lg` (1024), whose 76px of disagreement
				    with it would leave 1024–1099 at desktop density while still `compact`. The
				    density earns its place across the WHOLE band, not just at the floor: force
				    desktop density back on and the deck title truncates to `Markdown for the …`
				    at 1024 and to `M…` at 820 (measured). A JSX ternary branch admits exactly one
				    element, which is why this note sits inside the tag rather than above it. */}
				{brandLauncher}

				{/* RULE 1 of 3 — brand | deck. DESKTOP-ONLY, like the other two. `hidden sm:block`
				    drew these from 640px up, so a tablet paid 7px each (1px rule + one 6px gap)
				    for a banding device the phone header below it does without — and at the
				    700px floor this row had NO free width to pay it from, so it came out of the
				    deck title. Gating on `compact` finishes the #1408 density move (below
				    desktop this row reads as a wider phone header, not a squeezed desktop one)
				    and is the same source of truth as every other gate here: the app's 1100px
				    boundary, never Tailwind's `sm`/`lg`. */}
				{!compact && <Separator orientation="vertical" className={BAR_RULE} />}

				{/* THE DECK SWITCHER RENDERS AT EVERY STOP, Read included (owner, 2026-09-05:
				    *"read doesn't allow you to select a deck which is wrong imo"*). Read used to
				    draw a plain label instead, on the theory that deck navigation is a
				    Write-and-up concern — which left a reader with a saved Read posture no route
				    to their other decks at all, and made the row's left run change SHAPE on every
				    dial step. */}
				<DeckRenameField rename={renaming} className={BAR_CONTROL} onDone={finishRename}>
					{deckSwitcher}
				</DeckRenameField>
				<LeaveLiveDialog
					ask={leaveAsk}
					onClose={() => setLeaveAsk(null)}
					onConfirm={(ask) => {
						live.leaveNow();
						ask.retry();
					}}
				/>

				{/* RULE 2 of 3 — deck | dial, closing the identity band. The row's left-to-right
				    reads as descending scope: which app, which deck, which view of it — and only
				    then utilities and verbs. The rule is what makes that legible; without it the
				    dial reads as a stray third object rather than the close of a band (measured,
				    it also pulls the row's largest gap 144 → 130px).
				    Gated `!compact` like its two siblings, and NOT `hidden xl:block` as it used to
				    be: an `xl` gate meant desktop widths 1100–1279 drew rule 1 and rule 3 but not
				    this one, so the banding scheme changed with the window.
				    IT COSTS 13px AT 1100–1279 AND NOTHING PAYS IT BACK. An earlier version of this
				    note claimed the deleted mid-band rule covered it; that was wrong twice. The
				    deleted rule was `hidden xl:block`, so across 1100–1279 — the exact band this
				    sentence is about — it never painted and freed nothing. And a rule here does not
				    cost 7px: 7 is the COMPACT figure (1px + a 6px `gap-1.5`), while this row runs
				    `sm:gap-3` at `!compact`, so it is 1 + 12 = 13. The band affords it — the row
				    measures 241px of spare at 1100 and `scrollWidth === clientWidth` at every
				    sampled width — but it is spent, not recovered.
				    It is still never drawn below desktop, and the REASON is not the one this comment
				    used to give. It said "a rule costs 7px there and the spare is ~19px against a
				    ratcheted 16, so the tablet has about 3px" — but 19 was never the spare (it is
				    246 by `spareAt`, 58 with the deck pill pinned), so ~3px was arithmetic on a
				    number the note above already declares meaningless. The tablet can AFFORD a
				    rule; it does without one because below desktop this row reads as a wider phone
				    header, closing its bands on proximity rather than on rules (#1408). Below desktop the band closes on proximity instead (#1408).
				    The dial keeps its WORDS at every width it renders at (≥700) — why, and what
				    that width is bought with, is on the dial itself in `chrome-parts.tsx`; the
				    short version is #1401: icon-only made the stops unreachable on touch, and
				    the row pays for the labels by keeping tours in ⋯ and running at the phone's
				    density below desktop. */}
				{!compact && <Separator orientation="vertical" className={BAR_RULE} />}
				{!mobile && <PostureDial posture={posture} quietened={quietened} revealCraft={revealCraft} onChange={changePosture} />}

				<div className="flex-1" />

				{/* ⌘K search — desktop only (≥1100). On compact the "Search / commands" row
				    inside ⋯ is the search affordance; the ⌘K shortcut stays always-bound. */}
				{/* The search is the header's own combobox now, not a button that opens an
				    overlay (2026-08-16). Closed it renders the same pill it always did — the SSR
				    skeleton draws that pill and `studio-shell-parity` measures it, so the idle box
				    must not move. Opened it becomes the field, grown into the row's free space with
				    the command list beneath it.
				    No `Tip` wrapper any more: a tooltip belongs on a button, not on a control that
				    turns into a text field under the pointer — and Radix would keep it armed while
				    you type. The ⌘K hint the tooltip carried is drawn inside the pill itself.
				    Desktop only. `cmdPalette` below mounts the OVERLAY for compact tiers, and the
				    two are mutually exclusive, so exactly one search surface exists per width. */}
				{cmdInline}
				{/* EVERYTHING RIGHT OF THE FIELD YIELDS WHILE IT IS OPEN (owner's call,
				    2026-08-17: "we should reclaim space by hiding everything to the right").
				    Appearance, the banding rules, tours, Present, Share, feedback, and the
				    compact mode toggle + Menu are all inside this branch — the whole trailing
				    run, at every tier that gets the inline field.
				    WHY IT IS THE RIGHT SIDE THAT PAYS: before this, the field grew only into
				    the flex spacer, so opening it cost the LEFT — measured at 1440 the deck
				    title went 311 -> 263px and the dial slid 48px — and at tablet it could not
				    grow at all, the spacer there being 0px from 700 through 834. The controls
				    you are not using while searching are the right ones to spend.
				    Idle is untouched, so `studio-shell-parity` and the SSR skeleton do not
				    move; the open state is guarded by `studio-header-fit`'s open-state test. */}
				<WhileSearching search={cmdGate} mobile={mobile} instead={overflowMenu(true)}>

				{/* NO RULE HERE ANY MORE. Search, appearance and tours are ONE band — utilities —
				    and a rule inside a band is what made the row's banding read as arbitrary
				    (owner, 2026-09-05: *"i think we should have the dividers but part of me feels
				    like it is off"*). The row now runs exactly three rules, each closing a band and
				    each gated identically on `!compact`: brand | deck, deck | dial, utilities |
				    verbs.
				    WHAT THE DELETED RULE ACTUALLY BRACKETED was the TOURS BUTTON, not the appearance
				    box — the base order was search → appearance → this rule → tours → the kept rule,
				    so the appearance box had no rule on its left at all. (An earlier version of this
				    note said otherwise and quoted "19px apart", a number from nowhere: with tours on
				    the two rules sat 56px apart at desktop density, and with tours turned off, 13px.)
				    The decision stands on its own — a mid-band rule, bracketing one once-a-session
				    control — but the reason is worth stating correctly. */}

				{/* Present + Share — the deliverable verbs, primary at every width. On
				    phones they live one row down in the pane bar (with the panel toggles),
				    which has the free width — the top row spends its width on the deck
				    title (2026-07-03 decision). */}
				{/* WHICH VERB WEARS THE FILL IS NOW A DECISION, not a default
				    (2026-08-16-studio-toolbar-placement.md). It used to be neither: Share
				    rendered `<Button size="sm">` with no `variant`, i.e. shadcn's default
				    solid, while Present was EXPLICITLY demoted to `variant="outline"`. That
				    arrived fully formed in this file's first commit (c9ecdae) and was never
				    argued anywhere — then 2026-07-03-studio-brand-mark-toolbar.md:39 cited
				    "Share is the bar's only filled CTA" as a PREMISE, and the phone bar
				    copied the tone split. An omitted prop had become a rule.
				    Present carries the fill now: it is the more frequent verb for every
				    persona, it repeats within a session where Share is once per deck
				    lifecycle, its real-world trigger is time-pressured ("we're starting"),
				    and it is the terminal act of a *presentation* engine. Share publishes —
				    the least reversible thing on the bar should not also be the most
				    attractive target 12px from a quiet outline.
				    The rule that outranks the choice: EXACTLY ONE full-strength fill. Zero
				    of 17 comparable tools run two, and this row already lost most of its
				    pop-out to spending accent five times over (Share's fill, the lit dial
				    segment, the tours glyph, the deck dot, the mark). Whichever verb wins,
				    the other is `variant="outline"` — never both filled. */}
				{/* RULE 3 of 3 — utilities | verbs. DESKTOP-ONLY, same gate as the other two. It
				    closes the utilities band (search, appearance, tours) whether one of them
				    renders or all three; the verbs open after it. */}
				{!compact && <Separator orientation="vertical" className={BAR_RULE} />}
				{/* The dial used to sit HERE, between this rule and the verbs. It moved up to
				    the identity band beside the deck (2026-08-16) — the note is on its new site.
				    What stayed behind is the rule, which now reads as "utilities end, actions
				    begin" instead of "…and now a mode control". */}
				{live.view.status === 'live' && (
					<PanelLoader panel={livePillPanel} shell={() => null}>
						{(LivePill) => <LivePill view={live.view} onOpen={openLive} onToggleMic={live.actions.toggleMic} />}
					</PanelLoader>
				)}
				{!mobile && <Tip label={deckBlank ? 'Add a slide to present' : 'Present'}><Button size="sm" data-demo="present" onClick={openPresent} aria-disabled={isBlankDeck(source) || undefined} className="hidden gap-1.5 px-2 md:inline-flex lg:px-3 aria-disabled:opacity-55" aria-label="Present"><Play className="size-4" /><span className="hidden lg:inline">Present</span></Button></Tip>}
				{!mobile && <Tip label="Share"><Button variant="outline" size="sm" data-demo="share" onClick={openShare} className="hidden gap-1.5 px-2 md:inline-flex lg:px-3" aria-label="Share"><Share2 className="size-4" /><span className="hidden lg:inline">Share</span></Button></Tip>}
				{/* Mastro + Inspector — the working-panel toggles stay 1-tap at EVERY width
				    (never folded into ⋯): visible aria-pressed/active color, and the #635
				    first-edit Inspector pulse always lands on a visible button. On phones
				    they ride the pane bar below with Present + Share. */}
				{/* Mastro + Settings openers — TABLET only. Desktop launches both from the
				    left activity bar; mobile from the pane bar below. (A landscape phone renders
				    no header at all — the cinema morph — so no leak here.) */}
				{/* The phone tail: undo, redo and the Menu, which opens the StudioDrawer. The tablet and
				    desktop ☰ ("More controls") is `overflowMenu`; both draw the same groups from
				    studio-menu.ts (2026-12-12-studio-settings-ia.md §4). Light / dark, Settings, feedback and
				    tours live there now; the six protected controls stay one tap on the phone bar. */}
				{/* A phone has no ⌘Z: Undo and Redo for the deck's one history (Filo note §3.5). They show
				    in every pane, Compose included, because the pre-paint skeleton (StudioChromeSkeleton)
				    draws them before it can know the stored pane, and the two must match at hand-off. Below 360 px
				    both drop them, or the deck title has no room left (studio-instant-shell's 320 px case). */}
				{mobile && historyButtons('max-[359px]:hidden')}
				{mobile && (
					<Button variant="ghost" size="icon-sm" aria-label="Menu" data-demo="menu" onPointerDown={() => void drawerPanel.load()} onClick={() => setMoreOpen(true)}><MenuIcon className="size-[18px]" /></Button>
				)}
				{mobile && drawerMounted && (
					<PanelLoader panel={drawerPanel} shell={(body) => <LoadFailedShell open={moreOpen} onOpenChange={setMoreOpen} title="Menu">{body}</LoadFailedShell>}>
						{(Drawer) => (
					<Drawer
						open={moreOpen}
						hostLabel={hostLabel}
						onOpenChange={setMoreOpen}
						onNavigate={closeDrawerAndOpen}
						effPane={effPane}
						issues={issues}
						onFixAll={fixAllIssues}
						fixableIssues={fixableIssues}
						onVersionHistory={() => setHistoryOpen(true)}
						onFind={openFind}
						onLenses={() => setLensesOpen(true)}
						onLive={openLive}
						demoActive={demoActive}
						tours={TOURS.filter((t) => !t.desktopOnly)}
						onStartDemo={showMe}
						onLibrary={() => setLibraryOpen(true)}
						onSearch={() => setCmdOpen(true)}
						onFeedback={() => setFeedbackOpen(true)}
						mode={mode === 'dark' ? 'dark' : 'light'}
						onSetMode={(m) => { if (m !== mode) toggleMode(); }}
						onSettings={() => setWorkspaceOpen(true)}
					/>
						)}
					</PanelLoader>
				)}
				{!mobile && overflowMenu(false)}</WhileSearching>

				{/* Library + Workspace + account — on DESKTOP these live in the left activity
				    bar's Globals group; on compact they're in the ⋯ overflow (above). So the
				    top bar carries neither here. */}
			</SearchBar>
			)}

			{/* ── Body ─────────────────────────────────────────────────── */}
			{view === 'article' ? (
				/* A full view branch, so it carries its own `main` for the same reason Foundry
				   does (the ADR's §10-R-M1 miss). This one matters twice over: the whole point of
				   the view is that a text extractor reading the TOP-LEVEL document finds the deck
				   here, so the landmark and the heading spine are the deliverable, not chrome. */
				<main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
					<h1 className="sr-only">Feybon Studio</h1>
					<React.Suspense fallback={<div className="grid flex-1 place-items-center text-[13px] text-muted-foreground">Building the article…</div>}>
						<ReadArticle
							options={deckOptions}
							source={source}
							palette={preview.paletteOverride ?? palette}
							mode={preview.modeOverride ?? (mode === 'dark' ? 'dark' : 'light')}
							extraTheme={preview.extraTheme}
							extraCss={previewExtraCss}
							onClose={() => setView('compose')}
						/>
					</React.Suspense>
				</main>
			) : view === 'foundry' ? (
				/* Foundry is a full view branch, so it needs its OWN `main` — the ADR's first
				   draft missed exactly this branch (§10-R-M1). `React.Suspense` renders no DOM
				   node, so the landmark goes inside it, around the view. */
				<main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
					{/* The page's one H1. The Studio is a full-page app whose visible top-level label is the
					    branded site header, not a heading — so every shell shipped with NO h1 at all, and a
					    screen-reader user landing here got a heading outline that started at the deck's own
					    h2s with nothing naming the page. Visually hidden rather than drawn, because the
					    surface deliberately has no room for a title bar. Inside <main> on purpose: outside it
					    the heading would be page content sitting in no landmark. */}
					<h1 className="sr-only">Feybon Studio</h1>
					<React.Suspense fallback={<div className="grid flex-1 place-items-center text-[13px] text-muted-foreground">Loading the Foundry studio…</div>}>
						<Foundry options={options} catalog={components} seed={foundrySeed} savedThemes={savedThemes} savedLayouts={localLayouts} savedFinishes={savedFinishes} savedScenes={savedScenes} onClose={() => { setFoundrySeed(null); setView('compose'); }} onSaved={() => { refreshThemes(); refreshLayouts(); refreshFinishes(); refreshScenes(); }} onInsert={opInsert} onOpenWorkspace={() => setWorkspaceOpen(true)} />
					</React.Suspense>
				</main>
			) : (
				/* Unified compose spine (M2 spine hoist + M3 Read, 2026-07-17-studio-persona-dial.md).
				   Read, Write and Craft share ONE structure so editor + preview mount ONCE and
				   never remount across a dial move — the srcdoc iframe never reloads and the
				   visible slide never jumps. The editor/preview/rails sit at FIXED child indices;
				   only the surrounding chrome + the split track weights change. BUILD gates the
				   chrome on (activity bar + docked Settings/Mastro on desktop, right Inspector
				   on tablet). WRITE is the bare editor|preview split. READ collapses the editor
				   track to 0px (the pane stays MOUNTED) for a full-bleed preview + the "Edit this
				   slide" overlay, so the newcomer's first edit (Read→Write) is a track re-weight,
				   never a remount. The split always contributes FIVE children so track lists can't
				   drift (#721 zero-void invariant). */
				<div className="relative flex min-h-0 flex-1">
					{craftDocks && activityBar}
					{/* The skip-link target and the ONE `main` landmark of this document (ADR
					    §5). It wraps the split rather than retagging it — `ResizablePanelGroup`
					    renders react-resizable-panels' own `div` and exposes no tag prop, so a
					    retag isn't available here; §5 sanctions a wrapper on the app surface
					    (the deck's never-wrap rule is about the measuring probe and export
					    bytes, neither of which exists in the Studio). It carries the split's
					    flex sizing so the group still fills the spine.
					    The activity bar stays OUTSIDE as a sibling: it is a `nav`, and a `nav`
					    keeps its landmark role inside `main` — the panel launcher belongs
					    beside the work region, not within it. Same reasoning would apply to any
					    future `aside` (§10-R3): there are none today, so nothing here nests a
					    landmark inside `main`. */}
					<main
						ref={setMainEl}
						id="main-content"
						tabIndex={-1}
						data-cinema-stage={landscapePhone ? '' : undefined}
						// A tap on the slide would take the focus from the held editor, and with it the keyboard's way back.
						onMouseDown={editorHeld ? (e) => e.preventDefault() : undefined}
						onTouchEnd={landscapePhone ? () => setWhisperReveal((n) => n + 1) : undefined}
						className={cn('relative flex min-h-0 min-w-0 flex-1', mobile && 'flex-col', landscapePhone && 'overflow-hidden bg-muted')}
					>
						{/* The page's one H1. The Studio is a full-page app whose visible top-level label is the
						    branded site header, not a heading — so every shell shipped with NO h1 at all, and a
						    screen-reader user landing here got a heading outline that started at the deck's own
						    h2s with nothing naming the page. Visually hidden rather than drawn, because the
						    surface deliberately has no room for a title bar. Inside <main> on purpose: outside it
						    the heading would be page content sitting in no landmark. */}
						<h1 className="sr-only">Feybon Studio</h1>
						{/* `role="group"`, NOT `role="toolbar"` (2026-08-16). This shipped as a
						    toolbar, and a toolbar is a PROMISE OF BEHAVIOR, not a label: the ARIA
						    pattern obliges one tab stop into the widget plus arrow-key roving focus.
						    This bar implemented none of it — measured at 390px, eight buttons, zero
						    `tabindex` management, no `onKeyDown` — so AT announced "Deck actions,
						    toolbar" and the user's learned model was then wrong in both directions:
						    arrows did nothing, and the widget ate eight tab stops. That is the
						    textbook 4.1.2 role-misuse failure.
						    `group` keeps the accessible name (the reason the attribute was added)
						    and promises nothing that isn't implemented. Implementing the real
						    pattern is the better end state and is worth doing — it would take these
						    eight stops to one — but it is a keyboard-behavior change that has to
						    land with its own spec updates, not ride along in a placement pass. It is
						    filed rather than half-built here; a half-built toolbar is what we just
						    removed. */}
						{/* A real `<fieldset>`, so the group role is the ELEMENT's, not an attribute
						    bolted onto a div — the same idiom PostureDial already uses, and what
						    `lint/a11y/useSemanticElements` asks for. The resets matter: a fieldset
						    ships a groove border, padding, and an intrinsic `min-width` that would
						    each break this flex row, so `m-0 p-0 min-w-0 border-x-0 border-t-0` take
						    them off and leave only the `border-b` this bar actually wants. (`m-0` is
						    a bare reset — it adds no space, so HARD RULE #20 is satisfied.) */}
						{mobile && !landscapePhone && (
						<fieldset aria-label="Deck actions" className={cn('m-0 flex min-w-0 shrink-0 items-stretch border-x-0 border-t-0 border-b border-border bg-card p-0 transition-[opacity,translate] duration-200 ease-out', chromeCollapsed && 'pointer-events-none max-h-0 -translate-y-1 overflow-hidden border-b-0 opacity-0')}>
							{/* Compose first (2026-11-10-compose-first.md); both cells come from EDIT_MODES, the list the header
							    toggle and the pre-paint shell read. The issue badge rides the mode in use: that is where they get fixed. */}
							{EDIT_MODES.map((m) => (
								<BarIcon key={m.mode} variant="bar" brand={m.brand} label={m.name} hint={m.hint} caption={m.label} active={effPane === 'edit' && editMode === m.mode} demo={editMode === m.mode ? 'pane-edit' : undefined} badge={editMode === m.mode ? issues : undefined} describedBy={editMode === m.mode && issues > 0 ? 'mobile-issue-count' : undefined} onClick={() => { const fromEditor = effPane === 'edit'; setMobilePane('edit'); setEditMode(m.mode, { focus: fromEditor }); if (postureRef.current === 'read') { dismissReadHint(); changePosture('write'); } }}><m.Icon className="size-[17px]" /></BarIcon>
							))}
							{issues > 0 && <span id="mobile-issue-count" className="sr-only">{issues} unresolved {issues === 1 ? 'issue' : 'issues'}</span>}
							<BarIcon variant="bar" label="Preview" hint="Preview" caption="Preview" active={effPane === 'preview'} demo="pane-preview" onClick={() => setMobilePane('preview')}><PreviewIcon className="size-[17px]" /></BarIcon>
							<span aria-hidden="true" className="my-2 w-px shrink-0 bg-border" />
							<BarIcon label="Toggle Coach" hint="Coach — rule-based deck check" caption="Coach" variant="bar" active={coachOpen} onClick={() => paneMove(() => setActiveAssistant((p) => (p === 'coach' ? null : 'coach')))}><Gauge className="size-[17px]" /></BarIcon>
							<BarIcon label="Toggle Chat" hint="Chat — AI conversation about your deck" caption="Chat" variant="bar" active={chatOpen} onClick={() => paneMove(() => setActiveAssistant((p) => (p === 'chat' ? null : 'chat')))}><ChatIcon className="size-[17px]" /></BarIcon>
							<BarIcon label="Slide & deck" hint="Slide & deck settings" caption="Deck" variant="bar" active={inspectorOpen} onClick={() => paneMove(() => setActiveSettings((p) => (p ? null : 'deck')))}><SlidersHorizontal className="size-[17px]" /></BarIcon>
							<span aria-hidden="true" className="my-2 w-px shrink-0 bg-border" />
							<BarIcon label="Present" hint="Present" caption="Present" variant="bar" tone="solid" demo="present" onClick={openPresent}><Play className="size-[17px]" /></BarIcon>
							<BarIcon label="Share" hint="Share" caption="Share" variant="bar" tone="outline" demo="share" onClick={openShare}><Share2 className="size-[17px]" /></BarIcon>
						</fieldset>
						)}
						{/* Before the group on desktop, where the column is the first one; after it on
						    tablet, where it is the last — so the tab order still follows the screen. */}
						{desktopDocks && settingsDock}
					<ResizablePanelGroup
						className="group/split min-h-0 flex-1"
						data-studio-split=""
						orientation="horizontal"
						disabled={!splitUsable}
						{...split.groupProps}
						data-studio-stop={mobile ? undefined : effectiveStop}
						data-studio-phone={mobile ? '' : undefined}
						// The held editor is read after the slide: a screen reader comes to an owned element last.
						aria-owns={editorHeld ? STUDIO_SPLIT_PANEL_IDS[0] : undefined}
						data-split-collapsed={splitUsable && split.collapsed ? split.collapsed : undefined}
						data-split-dragging={split.dragging ? '' : undefined}
					>
						{/* Settings — docks next to the bar (desktop-Craft) as a resizable Panel.
						    react-resizable-panels enforces the px min itself; close = the Panel is
						    simply not rendered (the activity-bar icon reopens it). */}
						{settingsDocked && (
							<>
								<ResizablePanel id="studio-settings" data-studio-pane="" minSize={DOCK.min} maxSize={DOCK.max} defaultSize={DOCK.default} className="overflow-hidden border-r border-border bg-background">
									{/* Empty: the settings are drawn over this box by `settingsDock`, which outlives it. */}
									<div ref={settingsSlot.ref} className="min-h-0 flex-1" />
								</ResizablePanel>
								<ResizableHandle aria-label="Resize settings panel" />
							</>
						)}
						{/* The assistant slot — ONE of Coach / Chat / Lenses / Library, docked next
						    to the editor (desktop-Craft) as a resizable Panel. Mutually exclusive;
						    close = the launcher toggle. This is the Coach/Library/Chat resize the
						    2026-07-19 migration adds. */}
						{assistantDocked && (
							<>
								{/* Library keeps its own panel id so switching the assistant slot
								    Coach→Library is a fresh panel identity, and each keeps its own
								    persisted width via the per-panel-id bucket. */}
								{/* `bg-background`, the Settings column's and every sheet's color, so the one slot keeps its tint
								    whichever pane fills it, and a pane looks the same docked as in its sheet. It was `bg-card`, a
								    shade off Settings', so the column changed color on every swap (§3d of 2026-11-15-one-side-pane.md).
								    The panes' own cards are `bg-background` with a border, as in their sheets. */}
								<ResizablePanel id={libraryOpen ? 'studio-library' : 'studio-assistant'} data-studio-pane="" minSize={DOCK.min} maxSize={DOCK.max} defaultSize={DOCK.default} className="overflow-hidden border-r border-border bg-background">
									{/* ONE header for every docked pane: the PanelHeader the tablet and phone sheets
									    already wear (icon chip, the pane's name, its actions, then collapse). These
									    four used to draw an 11px uppercase label with no icon and no way out but the
									    rail, beside a Library and a Settings that each drew their own, so swapping
									    panes in the one slot swapped the header's design too (§3d). Chat and Live
									    portal their header controls in, as they do in their sheets. */}
									{coachOpen && (
										<>
											{dockHeader('coach', <Gauge />)}
											{coachBody}
										</>
									)}
									{chatOpen && (
										<>
											{dockHeader('chat', <ChatIcon />, <span ref={setChatDockSlot} className="flex min-w-0 items-center" />, true)}
											{chatBodyWith(chatDockSlot)}
										</>
									)}
									{liveOpen && (
										<>
											{dockHeader('live', <UsersRound />, <span ref={setLiveDockSlot} className="flex items-center gap-2" />)}
											{liveBodyWith(liveDockSlot)}
										</>
									)}
									{lensesOpen && (
										<>
											{dockHeader('lenses', <LensIcon />, lensAddButton)}
											{renderLensesBody()}
										</>
									)}
									{libraryOpen && (
										<PanelDrillBack to={drillTo('library')}><PanelLoader panel={libraryPanel} shell={(body) => <LibraryShell docked open onOpenChange={(v) => (v ? setLibraryOpen(true) : collapsePane())}>{body}</LibraryShell>}>
											{(Library) => <Library docked open onOpenChange={setLibraryOpen} onCollapse={collapsePane} options={options} activePalette={palette} activeFinish={finish} initialFilter={libInitialFilter} filterRequest={libFilterRequest} activeDeckId={deck.id} activeDeckSource={source} onReplaceSource={replaceDeckSource} onApplyTheme={applyLibraryTheme} onApplyFinish={applyLibraryFinish} onInsert={opInsert} onEditTheme={editTheme} onEditLayout={editLayout} onEditFinish={editFinish} onEditMotion={editMotion} onOpenDeck={importDeckFile} onOpenDeleted={openDeleted} onError={noteSurfaceFailure} onChanged={() => { refreshThemes(); refreshLayouts(); refreshFinishes(); refreshScenes(); refreshAssets(); }} />}
										</PanelLoader></PanelDrillBack>
									)}
								</ResizablePanel>
								<ResizableHandle aria-label="Resize panel" />
							</>
						)}

						{/* Editor pane — collapsible to its rail (46px). Hidden at the Read stop so
						    the preview fills the surface (the pane stays MOUNTED → no remount on the
						    Read→Write step). */}
						<ResizableSplitPanel split={split} side="a" id={STUDIO_SPLIT_PANEL_IDS[0]} data-pane-role="editor" {...paneOff(mobile && effPane !== 'edit', editorHeld)} minSize={EDITOR_MIN} defaultSize="46" collapsedSize={PREVIEW_CHROME.splitRailW} className="overflow-hidden">
							{editorPane}
							{splitRailA}
						</ResizableSplitPanel>
						{splitHandle}
						{/* Preview pane — collapsible to its rail (46px); fills the surface at Read
						    (the editor Panel's OUTER div is hidden by id in studio.astro's is:global
						    block; a Tailwind class lands on the inner div and can't shrink the outer). */}
						<ResizableSplitPanel split={split} side="b" id={STUDIO_SPLIT_PANEL_IDS[1]} data-pane-role="preview" {...paneOff(mobile && effPane !== 'preview')} minSize={PREVIEW_MIN} defaultSize="54" collapsedSize={PREVIEW_CHROME.splitRailW} className="overflow-hidden">
							{previewPane}
							{splitRailB}
						</ResizableSplitPanel>

						{/* Tablet-Craft: the Inspector docks on the RIGHT as a resizable Panel (no
						    activity bar below desktop; the in-panel Slide/Deck segment is its scope). */}
						{tabletInspectorDocked && (
							<>
								<ResizableHandle aria-label="Resize inspector panel" />
								<ResizablePanel id="studio-tablet-inspector" minSize={DOCK.min} maxSize={DOCK.max} defaultSize={DOCK.default} className="overflow-hidden border-l border-border bg-background">
									<div ref={settingsSlot.ref} className="min-h-0 flex-1" />
								</ResizablePanel>
							</>
						)}
					</ResizablePanelGroup>
					{tabletDocks && settingsDock}
					{landscapePhone && (
						<>
							<LandscapeWhisper current={viewFlat + 1} total={viewFlatTotal} revealKey={whisperReveal} />
								{/* Screen-reader nav + live position. Cinema is swipe-only for sighted users, but VoiceOver/TalkBack intercept one-finger swipes, so these give AT users an intro, real controls, and an announced position (the visible counter is aria-hidden). */}
								<p className="sr-only">Slide deck. Swipe, or use the previous and next buttons below, to move through slides. Rotate the phone upright to edit.</p>
								<button type="button" className="sr-only" onClick={() => stepDeck('prev')} disabled={viewFlat <= 0 && !(editorSlotVisible && runShown > 0)}>Previous slide</button>
								<button type="button" className="sr-only" onClick={() => stepDeck('next')} disabled={viewFlat >= viewFlatTotal - 1 && !(editorSlotVisible && runShown < runCount - 1)}>Next slide</button>
								<div className="sr-only" aria-live="polite">Slide {viewFlat + 1} of {viewFlatTotal}</div>
						</>
					)}
					</main>

				</div>
			)}

			{/* ── Compact panels as sheets (tablet + mobile) ───────────── */}
			{compact && view === 'compose' && (
				<>
					{coachMounted && (
					<PanelSheet open={coachOpen} onOpenChange={setCoachOpen} side="left" width="sm">
						<PanelHeader
							icon={<Gauge />}
							title="Coach"
						/>
						<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{coachBody}</div>
					</PanelSheet>
					)}
					{/* Chat — its own compact drawer, a peer of the Coach (they are separate panels). */}
					{chatSheetMounted && (
					<PanelSheet open={chatOpen} onOpenChange={setChatOpen} side="left" width="sm">
						<PanelHeader
							icon={<ChatIcon />}
							title="Chat"
							// The chat portals its cost readout in here, rather than spending a row of its
							// own on it directly under this header — see MastroChat's header note.
							// Fluid, so a long model name truncates in the chip instead of the title.
							actions={<span ref={setChatCostSlot} className="flex min-w-0 items-center" />}
							fluidActions
						/>
						<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{chatBodyWith(chatCostSlot)}</div>
					</PanelSheet>
					)}
					{liveSheetMounted && (
					<PanelSheet open={liveOpen} onOpenChange={(v) => setActiveAssistant((p) => (v ? 'live' : p === 'live' ? null : p))} side="left" width="sm">
						<PanelHeader
							icon={<UsersRound />}
							title="Live"
							actions={<span ref={setLiveHeaderSlot} className="flex items-center gap-2" />}
						/>
						<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{liveBodyWith(liveHeaderSlot)}</div>
					</PanelSheet>
					)}
					{/* Reader views — its own compact sheet, a peer of Mastro.
					    Titled "Reader views", NOT "Lenses": every entry point into this panel
					    says "Reader views" (the drawer row, the activity-bar toggle, the
					    command palette), and the panel used to answer with a different word
					    set in 11px uppercase — the one treatment the drawer's own rules ban.
					    "Lenses" survives as the internal name (`lensesBody`, `lens-picker`),
					    which is fine; it just is not what a user is shown (#1211). */}
					{lensesSheetMounted && (
					<PanelSheet open={lensesOpen} onOpenChange={setLensesOpen} side="left" width="sm">
						<PanelHeader
							icon={<LensIcon />}
							title="Reader views"
							actions={lensAddButton}
							// The lede moved OUT of the header and into the zero state, where it has
							// room and where it is actually needed. As a header `description` it
							// wrapped to two lines and made this one of four different header
							// heights in a set of surfaces that claim to share a frame.
						/>
						<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{renderLensesBody()}</div>
					</PanelSheet>
					)}
					{/* Settings Sheet — MOBILE only. Same Slide-first segment + scope echo +
					    active body as the desktop/tablet column, just wrapped in a Sheet
					    (no room for a docked column). One source of truth: inspectorScopeContent. */}
					{mobile && inspectorSheetMounted && (
						// PERSISTENT for the deck body's preview pool: kept mounted between opens, as Add
						// slide is (ui/persistent-surface.tsx), and frozen while closed.
						<PanelSheet open={inspectorOpen} onOpenChange={setInspectorOpen} width="md" persistent>
							<Frozen active={inspectorOpen}>
							<PanelHeader
								icon={<Settings2 />}
								title="Settings"
								actions={settingsReset}
							/>
							{/* No outer overflow: the scope body owns its own scroll region (like the
							    desktop column), so the sheet never nests two scrollbars. */}
							<div className="flex min-h-0 flex-1 flex-col">{inspectorScopeContent}</div>
							</Frozen>
						</PanelSheet>
					)}
				</>
			)}

			{/* ── Overlays ─────────────────────────────────────────────── */}
			{drawerPendingReturn && !drawerChildOpen && <WhenShut gates={drawerChildGates} onShut={() => { setDrawerPendingReturn(false); setMoreOpen(true); }} />}
			<Gate of={shareGate}>{(shareOpen) => (
				<PanelLoader panel={sharePanel} sheet open={shareOpen} shell={(body) => <ShareShell open={shareOpen} onOpenChange={setShareOpen} deckTitle={deckTitle}>{body}</ShareShell>}>
					{(ShareSheet) => <ShareSheet open={shareOpen} onOpenChange={setShareOpen} initialView={shareStart} deckTitle={deckTitle} source={source} deckId={deck.id} finishClass={ownFinishClass} finishExtraCss={ownFinishExtraCss} localLayouts={usedLocalLayouts} deckPackages={deckPackages} options={deckOptions} palette={ownPreview.paletteOverride ?? palette} mode={ownPreview.modeOverride ?? (mode === 'dark' ? 'dark' : 'light')} extraTheme={ownPreview.extraTheme} extraCss={exportExtraCss} onPresent={openPresent} onCollaborate={openLive} onWrite={outsideWrite} />}
				</PanelLoader>
			)}</Gate>
			<Gate of={feedbackGate}>{(feedbackOpen) => <FeedbackSheet open={feedbackOpen} onOpenChange={(v) => { setFeedbackOpen(v); if (!v) setFeedbackPrefill(''); }} prefill={feedbackPrefill} errorLog={loadErrorLog} area="Studio" context={{ 'Deck name': deckTitle, 'Theme name': `${palette} · ${mode}`, 'App version': appVersion }} />}</Gate>
			{/* The crash report — mounted only once there IS one, so a healthy session
			    pays nothing for it. Opened from the boot toast, and from Workspace →
			    Diagnostics via the `feybon:open-crash-report` event. */}
			{aiStatusWanted && <PanelLoader panel={mastroStatusPanel} shell={() => null}>{(Probe) => <Probe onStatus={setAi} />}</PanelLoader>}
			{crashReports.length > 0 && <PanelLoader panel={crashReportPanel} shell={(body) => <LoadFailedShell open={crashOpen} onOpenChange={setCrashOpen} title="Crash report">{body}</LoadFailedShell>}>{(CrashReportSheet) => <CrashReportSheet open={crashOpen} onOpenChange={setCrashOpen} reports={crashReports} onDismiss={dismissCrash} />}</PanelLoader>}
			<Gate of={workspaceGate}>{(workspaceOpen) => (<>
				<ViewKey name="shown" value={workspaceOpen ? 'setup' : null} />
				<PanelLoader panel={workspacePanel} sheet open={workspaceOpen} shell={(body) => <WorkspaceShell open={workspaceOpen} onOpenChange={setWorkspaceOpen}>{body}</WorkspaceShell>}>
					{(WorkspaceSheet) => <WorkspaceSheet open={workspaceOpen} onOpenChange={setWorkspaceOpen} appearance={{ palette, mode, saved: savedMenu, onPalette: applyPalette, onMode: toggleMode }} onOpenShortcuts={() => setShortcutsOpen(true)} onOpenFeedback={() => setFeedbackOpen(true)} />}
				</PanelLoader>
			</>)}</Gate>
			{/* Version history — an ACTION (save/restore snapshots), not a deck setting,
			    so it lives in its own sheet off the top bar rather than in the inspector
			    (which is now settings-only). Restore stays always-visible (not hover-only)
			    so it works on touch. */}
			<Gate of={historyGate}>{(historyOpen) => (
			<PanelSheet open={historyOpen} onOpenChange={setHistoryOpen} side="right" width="sm">
				<PanelHeader
					icon={<History />}
					title="Version history"
				/>
				{/* Two tabs (the owner's pick, 2026-12-14): History, this deck's saved versions, and Deleted, every deck and
				    photo in the vault's Trash. One panel, so a deleted deck is found where its versions were. */}
				<div className="border-b border-border bg-card px-4 py-2">
					<PillTabs
						ariaLabel="History or deleted items"
						dense
						value={historyTab}
						onValueChange={(v) => setHistoryTab(v as 'history' | 'deleted')}
						tabs={[
							{ value: 'history', label: 'History', icon: <History className="size-3.5" /> },
							{ value: 'deleted', label: 'Deleted', icon: <Trash2 className="size-3.5" /> },
						]}
					/>
				</div>
				<HistoryOrDeleted
					tab={historyTab}
					deleted={
						<ErrorBoundary label="The Deleted list" onError={(err) => noteCrashError(err, 'deleted list boundary')}>
						<React.Suspense fallback={null}>
							<DeletedList onRestoredDeck={() => setDecks(loadDeckList())} onUndoDeck={(id) => removeDeckRef.current(id)} onPurgeStagedDeck={(id) => purgeStagedDeckRef.current(id)} />
						</React.Suspense>
						</ErrorBoundary>
					}
				>
					{/* The zero state OWNS the empty panel rather than floating at the top of it,
					    and it carries the lede the header used to. Measured before this change:
					    73% of the sheet was blank under a single 12px line — the worst dead air in
					    the app, and exactly the kind that argues for a shorter sheet when the real
					    gap is a blank slate. */
					checkpoints.length === 0 ? (
					<PanelBody center>
						<PanelEmpty
							icon={<History />}
							title="No saved versions yet"
							action={<button type="button" onClick={saveVersion} className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-[12.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"><Save className="size-3.5" />Save a version</button>}
						>
							Snapshots you can restore. One is captured automatically before each AI edit.
						</PanelEmpty>
					</PanelBody>
				) : (
					<PanelBody padded={false} className="px-4 py-3">
						<button type="button" onClick={saveVersion} className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-[12.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"><Save className="size-3.5" />Save a version</button>
						<ul className="space-y-0.5">
							{checkpoints.map((cp) => (
								<li key={cp.id} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-[var(--accent-soft)]">
									<span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-semibold text-[var(--text-heading)]">{cp.label}</span><span className="block font-mono text-[10.5px] text-muted-foreground">{timeAgo(cp.ts)} · {checkpointMeta(cp)}</span></span>
									<button type="button" onClick={() => restoreCheckpoint(cp)} className="shrink-0 rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-background">Restore</button>
								</li>
							))}
						</ul>
					</PanelBody>
					)}
				</HistoryOrDeleted>
			</PanelSheet>
			)}</Gate>
			{/* Compact (tablet/mobile): Library is the right Sheet. Desktop-Craft renders it
			    docked in the assistant slot instead (above), so the sheet is compact-only.
			    Gated on the compose view like its Mastro/Lenses sheet peers, so it never
			    floats over the full-screen Foundry surface. */}
			{compact && view === 'compose' && libraryMounted && (
				<PanelDrillBack to={drillTo('library')}><PanelLoader panel={libraryPanel} sheet open={libraryOpen} shell={(body) => <LibraryShell open={libraryOpen} onOpenChange={setLibraryOpen}>{body}</LibraryShell>}>
					{(Library) => (
						<Library
							open={libraryOpen}
							onOpenChange={setLibraryOpen}
							options={options}
							activePalette={palette}
							activeFinish={finish}
							initialFilter={libInitialFilter} filterRequest={libFilterRequest}
							activeDeckId={deck.id}
							activeDeckSource={source} onReplaceSource={replaceDeckSource}
							onApplyTheme={applyLibraryTheme}
							onApplyFinish={applyLibraryFinish}
							onInsert={opInsert}
							onEditTheme={editTheme}
							onEditLayout={editLayout}
							onEditFinish={editFinish}
							onOpenDeck={importDeckFile}
							onOpenDeleted={openDeleted}
							onError={noteSurfaceFailure}
							onChanged={() => { refreshThemes(); refreshLayouts(); refreshFinishes(); refreshAssets(); }}
						/>
					)}
				</PanelLoader></PanelDrillBack>
			)}
			{(presentOpen || presentEverOpened) && (
				<React.Suspense
					fallback={<LoadingPresentCover onCancel={() => setPresentOpen(false)} />}
				>
					<PresentOverlay open={presentOpen} onClose={() => setPresentOpen(false)} live={liveForPresent} onReady={() => setPresentEverOpened(true)} options={options} slides={presentSource.slides} frontMatter={presentSource.fm} lensFrontMatter={presentSource.authoredFm} registry={lensReg} startIndex={activeFullIndex} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} extraCss={previewExtraCss} webOrigins={webAllowed} reloadByHand={reloadSafe} beforeReload={flushForReload} />
				</React.Suspense>
			)}
			{cmdPalette}
			{iconsOpen && (
				<React.Suspense fallback={null}>
					<IconGrid
						open={iconsOpen}
						onOpenChange={setIconsOpen}
						onPick={(name, build) => {
							setIconsOpen(false);
							if (editorRef.current?.insertAtCaret(build)) return;
							// No editor on screen (Compose, the phone's Preview pane, the Read stop): hand the author the span.
							void navigator.clipboard?.writeText(`\`^{${name}}\``).catch(() => {});
							notify(`Copied \`^{${name}}\` — paste it where the icon goes.`);
						}}
					/>
				</React.Suspense>
			)}
			{insertMounted && (
				<PanelLoader panel={slidePickerPanel} sheet open={insertOpen} shell={body => <SlidePickerShell open={insertOpen} onOpenChange={changeInsertOpen}>{body}</SlidePickerShell>}>
					{SlidePicker => <SlidePicker open={insertOpen} onOpenChange={changeInsertOpen} placement={deckBlank ? 'as slide 1' : insertTarget ? `${insertTarget.side} ${insertTarget.name}` : undefined} items={insertLayouts} options={options} frontMatter={previewFm} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} recent={recentLayouts} onInsert={onInsertLayout} />}
				</PanelLoader>
			)}
			{layoutMounted && (
				<React.Suspense fallback={null}>
					<LayoutMenuHost
						req={layoutReq}
						onDone={() => setLayoutReq(null)}
						compose={composeRef}
						deck={deckIndex}
						components={components}
						frontMatter={previewFm ?? ''}
						axes={reshapeAxes}
						phone={mobile}
						preview={{ options: deckOptions, paletteOverride: preview.paletteOverride, extraTheme: preview.extraTheme, modeOverride: preview.modeOverride, extraCss: previewExtraCss }}
					/>
				</React.Suspense>
			)}
			{paneMounted && (
				<PanelLoader panel={slidePickerPanel} sheet open={!!paneReq} shell={body => <SlidePickerShell open={!!paneReq} onOpenChange={changePaneOpen} pane={paneReq?.where}>{body}</SlidePickerShell>}>
					{SlidePicker => <SlidePicker open={!!paneReq} onOpenChange={changePaneOpen} items={paneItems} options={options} frontMatter={previewFm} paletteOverride={preview.paletteOverride} extraTheme={preview.extraTheme} modeOverride={preview.modeOverride} onInsert={onPanePick} pane={paneReq ? { where: paneReq.where, current: paneReq.current, fit: paneReq.fit } : undefined} />}
				</PanelLoader>
			)}
			{/* Hidden file input for "Import deck…". NO `accept`, on every device: iOS grays out
			    whatever an `accept` list does not name and has no type for `.feybon`, and the
			    device sniff that dropped the list only on iOS failed on a real iPhone (2026-11-20).
			    deck-import.ts sniffs the bytes and names a file that is not a deck. */}
			<input ref={importInputRef} type="file" data-testid="deck-import-input" onChange={onImportFile} className="hidden" aria-hidden="true" tabIndex={-1} />

			{/* The one toast surface. What lands here is `lib/notify.ts`'s three kinds. */}
			{live.lobby && (
				<PanelLoader panel={liveLobbyPanel} shell={() => <div className="fixed inset-0 z-50 bg-background/85 backdrop-blur-sm" aria-hidden />}>
					{(LiveLobby) => <LiveLobby view={live.lobby as NonNullable<typeof live.lobby>} actions={live.lobbyActions} />}
				</PanelLoader>
			)}
			{welcomeMode && (
				<React.Suspense fallback={null}>
					<WelcomeCard mode={welcomeMode} onClose={closeWelcome} onStart={startWelcomeTour} onTest={testWelcomeSound} onLessons={openLessonsAfterTour} end={endCard} onNext={startNextTour} />
				</React.Suspense>
			)}
			<PreviewOverlays where="root" chatDraft={chatDraft} lensFile={lensFile} source={source} chatSheet={mobile} fileSheet={compact} render={overlayRender} frameStyle={overlayFrame} onCloseChat={closeChatDraft} onCloseFile={closeLensFile} />
			{/* Bottom-right (bottom-center on a phone), like every toaster (ui/sonner.tsx (5)), but lifted over what sits at
			    the bottom (--studio-toast-lift, toast-lift.ts): the slide strip and its New slide door, and a floating door
			    with no strip under it; on a phone, also the keyboard (--kb, ui/sonner.tsx). A phone's offset clears the home indicator when nothing
			    lifts it; a lift already does. */}
			{/* Its answers are applied to the deck's text, so it asks once that is here. */}
			{wait.here(driveOn) && (
				<React.Suspense fallback={null}>
					<OutsideReviewHost deckId={deck.id} source={() => sourceRef.current} apply={(t, intent) => shelfHooks.current.setSource(t, intent)} />
				</React.Suspense>
			)}
			<Toaster offset={LIFTED_OFFSET} mobileOffset={LIFTED_MOBILE_OFFSET} />
		</div>
		</PanelNav>
	);
}

// ── small local building blocks ─────────────────────────────────────────
// Icon-only segmented button (Edit / Preview). The label rides `aria-label`/`title`
// (+ aria-pressed for the active side) rather than visible text, so the toggle stays
// compact — that reclaimed width keeps the deck actions inline instead of behind a ⋯.
// The posture dial — the one always-visible, reversible control that replaced the
// one-way graduation ratchet (2026-07-17-studio-persona-dial.md). Stops are named for
// what you DO, never who you are, so no stop reads as a rank; the lit segment is the
// surface you're on (the transient `quietened` overlay lights Write without moving the
// saved posture). Matches the segmented-control idiom (bordered group, card-lift active).
// Assistive-tech announcement per stop (the aria-live region at the shell root).
const POSTURE_ANNOUNCE: Record<Posture, string> = {
	read: 'Read — just the slides',
	write: 'Write — editor and preview',
	craft: 'Craft — every panel',
};

// The one whisper of chrome over the iPhone-landscape "cinema" morph (the slide fills
// the frame, swipe to move, nothing else): a slide-progress counter that fades ~2.2s
// after each slide change (or a tap, via `revealKey`) and reappears on the next.
// Decorative only (aria-hidden): the slide itself carries the content; pointer-events-none
// so it never eats a swipe. See 2026-07-20-landscape-phone-preview-lock.md.
function LandscapeWhisper({ current, total, revealKey }: { current: number; total: number; revealKey: number }) {
	const [shown, setShown] = React.useState(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: current + revealKey are TRIGGERS, not reads — each slide change (current) or tap (revealKey) must re-run the show-then-fade timer.
	React.useEffect(() => {
		setShown(true);
		const t = setTimeout(() => setShown(false), 2200);
		return () => clearTimeout(t);
	}, [current, revealKey]);
	if (total < 1) return null;
	return (
		<div aria-hidden className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-500', shown ? 'opacity-100' : 'opacity-0')}>
			<span className="rounded-full border border-[color-mix(in_srgb,var(--border)_70%,transparent)] bg-[var(--bg-alt)] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-heading)] shadow-sm">{current} / {total}</span>
		</div>
	);
}
function ArchCard({ tag, title, children, demo }: { tag: React.ReactNode; title: string; children: React.ReactNode; demo?: string }) {
	return (
		<div data-demo={demo} className="relative m-2.5 rounded-xl border border-border bg-background p-3 shadow-[0_1px_2px_rgba(10,22,40,.06)]">
			<span className="absolute right-2.5 top-2.5">{tag}</span>
			<div className="pr-16 text-[12px] font-bold text-[var(--text-heading)]">{title}</div>
			<div className="mt-1">{children}</div>
		</div>
	);
}
// The slide menu's icons that the palette rows below load anyway (components/studio/strip-actions `icons`); the menu brings its own two
// for the New slide items, which nothing eager uses.
const STRIP_ICONS = { duplicate: Copy, 'move-before': ArrowLeftToLine, 'move-after': ArrowRightToLine, hide: EyeOff, delete: Trash2 } as const;
/**
 * A saved deck's `N slides` label in the deck switcher. A component, not an inline call, on
 * purpose: StudioShell builds the switcher's rows as JSX on every render, closed or open, and
 * an inline `deckMetaFor(d.id)` ran there each time (~10 ms over a phone's boot, measured).
 * As a component it runs only when the open menu renders the row.
 */
function DeckSwitcherMeta({ id }: { id: string }) {
	return <>{deckMetaFor(id)}</>;
}

const ShortcutsDialog = React.lazy(() => import('@/components/studio/strip-actions/shortcuts').then((m) => ({ default: m.ShortcutsDialog })));
function InspGroup({ icon, label, desc, find, last, children }: { icon: React.ReactNode; label: string; desc?: string; find?: string; last?: boolean; children: React.ReactNode }) {
	const hit = useSettingsHit(label, desc, find);
	if (!hit) return null;
	return (
		<div {...hit} className={cn('py-3', !last && 'border-b border-border')}>
			<div className="mb-1 flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{icon}{label}</div>
			{desc && <p className="mb-2.5 text-[11px] leading-snug text-muted-foreground">{desc}</p>}
			{children}
		</div>
	);
}
// Merged ONCE, at module scope. Both halves are constants, and `cn` is
// `twMerge(clsx(...))` — parsing nine arbitrary-variant class names
// (`max-[699px]:[&:has(input:focus)]:…`) is not free, and `Field` renders ~10 times per
// Inspector state change. Doing it per render made the docs suite time out under load
// (`studio.theme-depth.test.tsx`, 5s, a different case each run) while every file still
// passed in isolation — the signature of a render-path cost, not a logic break.
const FIELD_ROW = cn(SETTING_ROW, PINNED_FIELD_ROW);
// Merged once, for the reason spelled out above FIELD_ROW: `cn` is twMerge(clsx(...)) and
// `Field` renders ~20 times per Inspector state change, so a per-render merge here is a
// measurable cost — it is what timed the docs suite out twice in this change alone.
const FIELD_LABEL = cn(SETTING_LABEL_COL, 'text-[12.5px] text-foreground');

// The one-line framing that opens each Inspector tab — says what the whole group is FOR
// before the individual rows explain themselves. (The slide Inspector's TabIntro, same job,
// same weight; kept local to each file rather than shared because the two panels size their
// type independently.)
//
// It is the SECTION's line, not a row's, so it follows the section: while a search is
// running it shows only when the section itself matched the query. A three-row result
// under six unrelated paragraphs of framing is not a result list.
function TabNote({ children }: { children: React.ReactNode }) {
	const query = useSettingsQuery();
	const sectionHit = useSettingsHit();
	if (query && !sectionHit) return null;
	return <p className="mb-2.5 text-[11px] leading-snug text-muted-foreground">{children}</p>;
}

// A labeled SUBGROUP inside a section — a thin rule, a small caps heading, then its rows.
//
// This was `More`, a collapsed `<details>` ("More look settings", "More accent settings",
// "Developer") that hid each tab's lowest-reach rows. It is gone because the job moved: the
// BASIC tier (ui/settings-view.tsx `SettingsTier`) is now what keeps the rare rows from
// competing with the common ones, so inside ADVANCED — where you asked to see everything — a
// second, per-tab layer of hiding only made a setting harder to find. A disclosure also had
// to be special-cased under search (see git history for the two desyncs it caused); a heading
// has no open state to get wrong. The `SettingsScope` keeps the group findable by its own name
// and empties it cleanly when a search filters every row away.
// engineering/decisions/2026-09-26-deck-presets-and-settings-tiers.md.
// A key that takes one word per axis and has no value of its own (`card-tag:`, `align:`,
// `finish:`, `image-card:`, `agenda:`): ONE row names the key, and its axis rows sit indented
// under it, each named by its axis alone ("Card Tags" → Color, Size, Placement, Text). A key that
// does have its own value (`spectrum:`, `progress-track:`, `logo:`) keeps that control as the first
// row and indents its axes the same way, so every key with axes reads in one shape (§D3).
function KeyGroup({ setting, find, children }: { setting: string; find?: string; children: React.ReactNode }) {
	const label = settingLabel(setting);
	const id = React.useId();
	return (
		<SettingsScope label={label} keywords={find} className="my-2">
			<div className={FIELD_ROW}>
				<span id={id} className={FIELD_LABEL}>
					{label}
				</span>
			</div>
			{/* A labeled group, so a screen reader names the key before each axis row ("Card Tags, Color"). */}
			<fieldset aria-labelledby={id} className={KEY_GROUP_AXES}>
				{children}
			</fieldset>
		</SettingsScope>
	);
}
/** The indented column a key's axis rows sit in: shared by `KeyGroup` and the keys that open with their own control. */
const KEY_AXES = 'mt-1 space-y-0.5 border-l-2 border-border pl-2.5';
/** The same column as a `<fieldset>`: min-w-0 undoes a fieldset's min-content width, so a long option never widens the panel. */
const KEY_GROUP_AXES = `${KEY_AXES} min-w-0`;
function SubGroup({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<SettingsScope label={label}>
			<div className="mt-3 border-t border-border/60 pt-2.5">
				<div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
				<div className="mt-1">{children}</div>
			</div>
		</SettingsScope>
	);
}

// A deck-setting row. `desc` is the plain-language line under the control — kept to a
// CLAUSE, because eight rows of three-sentence prose is a wall the eye skips, which
// defeats the purpose the prose was written for. The full explanation moves to `help`,
// rendered as a ⓘ beside the label (HelpTip — a popover, so it opens on touch too).
// The rule: `desc` says what the control does, `help` says why you'd reach for it and
// what the values mean. Obvious toggles can omit both.
//
// ONE row geometry for the whole drawer: label on the left, control on the right, help
// line underneath. `TextRow` below routes through this too, so a text field sits exactly
// where a dropdown sits — it used to stack (label, help, then a full-width input), which
// read as a different kind of row and cost three lines of height per field. On a phone
// that is the difference between the field being on screen when the keyboard opens and
// being behind it.
//
// `htmlFor` makes the label a REAL <label> (tapping it focuses the field) instead of a
// span; `descId` names the help line so the field can `aria-describedby` it. Both are
// opt-in, so the dropdown/toggle rows — whose controls carry their own `aria-label` —
// render exactly the markup they did before.
function Field({ label: given, setting, axis, desc, help, find, htmlFor, descId, after, children }: { label?: string; /** The front-matter key this row writes: its label comes from the label table. */ setting?: string; /** The axis of `setting` this row writes, for a key that takes one word per axis. */ axis?: string; desc?: string; help?: React.ReactNode; find?: string; htmlFor?: string; descId?: string; /** An action under the description — the Theme row's Reset. */ after?: React.ReactNode; children: React.ReactNode }) {
	// `label` + `desc` are what a person actually types; `find` carries the synonym the
	// row's own words don't spell (a "Page numbers" row is looked for as "pagination").
	// `help` is deliberately NOT searched: it is a paragraph of prose per row, so folding
	// it in would match nearly every row on nearly every word.
	const label = given ?? settingLabel(setting as string, axis);
	const hit = useSettingsHit(label, desc, find);
	// Live: which row has focus is shown to the people following us, and a row the person we follow is in wears a ring.
	// A key's row follows by its key (and axis), not its label: two keys share axis names (Edge,
	// Weight), and a translated label must not change what a follower's ring points at.
	const row = useFollowRow(setting ? [setting, axis].filter(Boolean).join(' ') : label, 'deck');
	if (!hit) return null;
	return (
		<div {...hit} {...row.props} data-follow-ghost={row.ghost ?? undefined} className={cn('my-2', row.ghost && FOLLOW_GHOST)}>
			{row.ghost && <FollowChip name={row.ghost} />}
			{/* `PINNED_FIELD_ROW` holds the row you are TYPING in above the keyboard — the
			    position the command palette's docked field occupies, borrowed rather than
			    recomputed. It goes on the LABEL+CONTROL row, not the whole block: the help
			    line stays in flow, because a four-line description pinned over the deck would
			    eat most of what a keyboard leaves and the palette's dock is one row. Phone-only,
			    and only rows that actually own an `<input>` can trigger it (`:has(input:focus)`),
			    so the dropdown and toggle rows carry the class inertly. */}
			<div className={FIELD_ROW}>
				{/* The ⓘ sits WITH the label, not at the row's end: it explains the setting, so
				    it reads as part of its name rather than as a second control. It is INLINE
				    (see HelpTip) — a flex sibling took its own 20px of the row and wrapped
				    "Color mode" onto two lines.
				    The label owns its HALF of the row (SETTING_LABEL_COL) rather than shrinking
				    to fit whatever the control wants; that is what aligns every control in the
				    column, and it is why an option label can carry its resolved value again
				    without widening its row. */}
				<span className={FIELD_LABEL}>
					{htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
					{/* A word joiner keeps the ⓘ with the label's last word, so a long label breaks
					    between its words at phone width instead of leaving the ⓘ alone on a line.
					    An axis row's help names its key too ("More about Spectrum Edge"): two keys
					    share axis names, and a screen reader lists every ⓘ by that name. */}
					{help && <span className="whitespace-nowrap">{'\u2060'}<HelpTip label={`More about ${setting && axis ? `${settingLabel(setting)} ${label}` : label}`}>{help}</HelpTip></span>}
				</span>
				<span className={SETTING_CONTROL_COL}>{children}</span>
			</div>
			{desc && <p id={descId} className="mt-1 text-[11px] leading-snug text-muted-foreground">{desc}</p>}
			{after}
		</div>
	);
}
// Forwards ref + props so it can be a Radix `asChild` trigger (the Size menu).
const Control = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(({ children, ...props }, ref) => (
	<button ref={ref} type="button" {...props} className="inline-flex w-full items-center justify-between gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-[var(--text-heading)] hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))]">{children}</button>
));
Control.displayName = 'Control';
// Thin adapter over the shared ui/switch primitive, preserving this file's
// {on,onClick,label} call sites. The widget itself is now the shadcn Switch.
function Toggle({ on, onClick, label }: { on?: boolean; onClick?: () => void; label?: string }) {
	return <Switch checked={!!on} onCheckedChange={() => onClick?.()} aria-label={label} />;
}
// A text-DECLARATION row. Unlike a Toggle (a binary state), this is where the author
// states the actual copy that will render (the deck name, the running header / footer
// text). Draft is local while typing and commits on blur or Enter, so the source
// front-matter (and the editor + every export) isn't rewritten on every keystroke. An
// empty commit clears the setting.
//
// The geometry is `Field`'s, not its own — see the note there.
function TextRow({ label, setting, desc, help, find, value, placeholder, suggestion, onCommit }: { label?: string; /** The front-matter key this row writes (its label comes from the label table). */ setting?: string; desc?: string; help?: React.ReactNode; find?: string; value: string; placeholder?: string; /** A value to prefill when the field is focused empty (the author's Google name). Enter or an edit keeps it; leaving untouched writes nothing. */ suggestion?: string; onCommit: (v: string) => void }) {
	const [draft, setDraft] = React.useState(value);
	// True while the field shows the suggestion the author has not yet accepted: a ref, since Enter clears it and
	// blurs in the same tick, before React would re-render with new state.
	const prefilled = React.useRef(false);
	// A real <label htmlFor> (not a bare span) so tapping the label focuses the field,
	// and aria-describedby so a screen reader announces the help line (incl. "Blank
	// hides it") — the one sentence that explains the show/hide behavior.
	const id = React.useId();
	const descId = `${id}-desc`;
	// Re-sync when the stored value changes underneath us (deck switch, restore,
	// AI edit). Value only moves on our own commit during normal typing, so this
	// never fights the author mid-keystroke.
	React.useEffect(() => { setDraft(value); }, [value]);
	return (
		<Field label={label} setting={setting} desc={desc} help={help} find={find} htmlFor={id} descId={desc ? descId : undefined}>
			<Input
				id={id}
				aria-describedby={desc ? descId : undefined}
				value={draft}
				placeholder={placeholder}
				onFocus={(e) => {
					if (draft || !suggestion) return;
					const el = e.currentTarget;
					prefilled.current = true;
					setDraft(suggestion);
					requestAnimationFrame(() => el.select());
				}}
				onChange={(e) => { prefilled.current = false; setDraft(e.target.value); }}
				onBlur={() => {
					if (prefilled.current) { prefilled.current = false; setDraft(value); return; }
					if (draft !== value) onCommit(draft);
				}}
				onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); prefilled.current = false; e.currentTarget.blur(); } }}
				// Takes the row's remaining width, so its right edge lands where every
				// dropdown's does. The 116px floor is `Control`'s own min-width — the field
				// can never be squeezed narrower than the dropdowns it sits among, however
				// long the label gets.
				// `h-9` (36px), NOT the `h-8` this had while it was a full-width field of its
				// own: that is `Control`'s height, so the field and the dropdowns it now sits
				// among share a baseline instead of missing it by 4px on every row.
				className="h-9 w-full text-[12.5px]"
			/>
		</Field>
	);
}

