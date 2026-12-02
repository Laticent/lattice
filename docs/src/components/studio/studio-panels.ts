import { lazyPanel } from './lazy-panel';

// The six Studio panels that load on first open, each behind a shell that looks like it
// (`panel-shells.tsx`). None of them is on screen when the Studio starts, and together they were
// ~130KB gz of its startup JavaScript (-17.8%). Share and Workspace are the last two holders of
// the narration / text-to-speech stack, so splitting both is what releases it. StudioShell warms
// them all once the Studio is idle (`warmPanels`), so a later open renders on its first frame.
// In a module of their own so a test can load them up front (`src/test/panels.ts`).
// See engineering/decisions/2026-09-26-studio-panel-lazy-loading.md.
// Share (through PrintOptionsPanel) and Slide settings (through slide-notes.ts) read the lint core
// synchronously, so their loaders load it too (authoring-door.js says why it is not a top-level await).
const withAuthoring = <T,>(load: Promise<T>): Promise<T> =>
	Promise.all([load, import('@/playground/authoring-door.js').then((door) => door.loadAuthoring())]).then(([m]) => m);
export const sharePanel = lazyPanel('Share', () => withAuthoring(import('./ShareSheet')).then((m) => m.ShareSheet));
export const workspacePanel = lazyPanel('Workspace settings', () => import('./WorkspaceSheet').then((m) => m.WorkspaceSheet));
export const slideSettingsPanel = lazyPanel('Slide settings', () => withAuthoring(import('./SlideContext')).then((m) => m.SlideContextBody));
export const chatPanel = lazyPanel('Chat', () => import('./ArchitectChat').then((m) => m.ArchitectChat));
export const libraryPanel = lazyPanel('The Library', () => import('./Library').then((m) => m.Library));
export const lensesPanel = lazyPanel('Reader views', () => import('./LensesPanel').then((m) => m.LensesPanel));
export const slidePickerPanel = lazyPanel('New slide', () => import('./SlidePicker').then((m) => m.SlidePicker));
/** The Live panel and the guest's lobby (live/): drawn only during a session or a join. */
export const livePanel = lazyPanel('Live', () => import('./live/LivePanel').then((m) => m.LivePanel));
export const liveLobbyPanel = lazyPanel('Live lobby', () => import('./live/LiveLobby').then((m) => m.LiveLobby));
/** The header pill and the preview corner: drawn only while a session is live. */
export const livePillPanel = lazyPanel('Live presence', () => import('./live/LivePill').then((m) => m.LivePill));
export const liveCornerPanel = lazyPanel('Live presence', () => import('./live/LivePill').then((m) => m.LiveCorner));
export const livePointersPanel = lazyPanel('Live pointers', () => import('./live/LivePointers').then((m) => m.LivePointers));
/** In warm-up order: Share first, as the panel most likely wanted offline. */
// The mobile drawer, the command palette's body and the crash-report sheet are off the startup path too (#3644): the
// first two are warmed with the panels below; the crash sheet loads only when a report exists.
export const drawerPanel = lazyPanel('Menu', () => import('./StudioDrawer').then((m) => m.StudioDrawer));
export const commandPalettePanel = lazyPanel('Command palette', () => import('./CommandPaletteBody').then((m) => m.CommandPaletteBody));
export const crashReportPanel = lazyPanel('Crash report', () => import('./CrashReportSheet').then((m) => m.CrashReportSheet));

export const STUDIO_PANELS = [sharePanel, workspacePanel, slideSettingsPanel, chatPanel, libraryPanel, lensesPanel, slidePickerPanel, drawerPanel, commandPalettePanel];

/** Set by Foundry's first open (`StudioShell.tsx`); read by the idle warm-up (`studio-warm.ts`). */
export const FOUNDRY_USED_KEY = 'lattice-studio-foundry-used';

/** The key's name before the view was renamed Fabricate → Foundry (2026-12-02). Read once and moved, so a
 *  browser that opened the view under its old name keeps its warm-up. */
export const LEGACY_FOUNDRY_USED_KEY = 'lattice-studio-fabricate-used';

/** Whether this browser has opened Foundry. Moves a value saved under the old key to the new one. */
export function readFoundryUsed(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): boolean {
	if (storage.getItem(FOUNDRY_USED_KEY) === '1') return true;
	if (storage.getItem(LEGACY_FOUNDRY_USED_KEY) !== '1') return false;
	try {
		storage.setItem(FOUNDRY_USED_KEY, '1');
		storage.removeItem(LEGACY_FOUNDRY_USED_KEY);
	} catch {} // full or blocked storage: the old key still answers next time
	return true;
}

/** Set when a deck with a diagram is on screen (`StudioShell.tsx`); read by the idle warm-up, which
 *  then fetches the Mermaid bundle so a diagram this browser has not rendered since the last deploy
 *  still draws offline (`studio-warm.ts`). */
export const DIAGRAMS_USED_KEY = 'lattice-studio-diagrams-used';
