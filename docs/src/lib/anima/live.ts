// The LIVE HOST entry of the anima plugin (its manifest's `live`): what a page around a preview frame runs to
// bring a `scene` slide's poster, or an opted-in chart or diagram, to life. The page reaches it only through the
// generated table (docs/src/lib/plugin-live.generated.ts, read by docs/src/lib/frame-hosts.ts), so no surface
// names this library (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9).
//
// This entry is imported EAGERLY by every page that shows a slide, so it imports only the zero-dependency gate
// (./motion). The scene host and its backends (./scene-host) load lazily, and ONLY when the frame's slide has
// something to move: a motion-free preview never pulls them into its bundle. On a slide swap the srcdoc is
// rewritten, so the host disposes the departed scene and hydrates the arriving one: play on enter, stop on exit,
// restart from the top on re-entry (the present-mode contract, 2026-07-17-anima-animation-library.md §15).

import { type DeckMotion, hasAnimatableChart, MOTION_HOST_SEL, parseDeckMotion, prehideEligibleCharts, resolveMotion, revealPrehiddenCharts, watchDiagramDrawn } from './motion';
import type { SceneHostServices } from './scene-host';

/** What the page around the frame lends a live host. Plugin-blind: every live host gets the same options. */
export interface LiveHostOptions {
  getFrame: () => HTMLIFrameElement | null;
  /** A deck front-matter value from the deck the frame shows, read fresh on each sync (a live edit re-resolves it). */
  getSetting: (key: string) => string | null;
  /** The page's services, loaded with the heavy half. The HOST owns the sanitizer (HARD RULE #22). */
  loadServices: () => Promise<SceneHostServices>;
  /** Start loading the heavy half now, before any slide asks for it (a page that shows motion at once). */
  eager?: boolean;
}

/** One live host on one frame. `sync()` after each paint; `pause()` while the page is hidden; `dispose()` on unmount. */
export interface LiveHost {
  sync(): void;
  pause(): void;
  dispose(): void;
  /** Listen on the frame ELEMENT (it survives a srcdoc rewrite) for figures the frame's runtime draws late. */
  watch(frame: EventTarget, onChange: () => void): () => void;
}

/** The scene host module, imported once per page and shared by every live host; a failed import is retried. */
let sceneHostModule: Promise<typeof import('./scene-host')> | null = null;
function importSceneHost(): Promise<typeof import('./scene-host')> {
  sceneHostModule ??= import('./scene-host').catch((err) => {
    sceneHostModule = null;
    throw err;
  });
  return sceneHostModule;
}

/** How long a hung import may keep a pre-hidden chart blank before it is revealed as a still. */
const IMPORT_BACKSTOP_MS = 1800;

export function createLiveHost({ getFrame, getSetting, loadServices, eager }: LiveHostOptions): LiveHost {
  let host: { rebind(): void; destroy(): void } | null = null;
  let loading: Promise<void> | null = null;
  // Bumped by dispose(): a load started before it lands into a host page that has moved on, so it builds nothing.
  let generation = 0;
  // The single pending reveal backstop (a hung import): replaced on each attempt, so rapid re-renders cannot stack
  // them, and cleared on dispose.
  let backstop: ReturnType<typeof setTimeout> | undefined;
  // The deck-level motion defaults (the three `motion*` front-matter keys), memoized on their raw values: a sync
  // follows every filmstrip move, and parsing a big deck's front matter per move was a measured scroll cost.
  let deckKey: string | null = null;
  let deck: DeckMotion | null = null;
  const deckMotion = (): DeckMotion => {
    const raw = [getSetting('motion'), getSetting('motion-style'), getSetting('motion-speed')] as const;
    const key = JSON.stringify(raw);
    if (key !== deckKey || !deck) {
      deck = parseDeckMotion(raw[0], raw[1], raw[2]);
      deckKey = key;
    }
    return deck;
  };
  const load = (): Promise<void> => {
    if (loading) return loading;
    const mine = generation;
    const pending: Promise<void> = Promise.all([importSceneHost(), loadServices()])
      .then(([{ createSceneHost }, services]) => {
        // Disposed during the async load (an unmount, or a remount that reuses this object): build nothing.
        if (mine !== generation || !getFrame()) return;
        host ??= createSceneHost({ getFrame, getDeckMotion: deckMotion, services });
      })
      .finally(() => {
        if (loading === pending) loading = null;
      });
    loading = pending;
    return pending;
  };
  // An eager host rebinds as soon as it lands: its first rebind binds the diagram-drawn watcher and starts the SVG
  // bake, which a page that draws a diagram before any slide asks for motion depends on.
  if (eager) void load().then(() => host?.rebind()).catch(() => {});
  const sync = () => {
    if (host) {
      host.rebind();
      return;
    }
    const doc = getFrame()?.contentDocument ?? null;
    const motion = deckMotion();
    // Load the host for EITHER a baked scene (`data-scene-spec`) OR an opted-in chart. Two opt-in paths: an
    // explicit per-slide Play token (`MOTION_HOST_SEL` = scene ∪ `with-motion`/legacy `chart-anima`), OR a
    // deck-wide Play=on with a chart that RESOLVES (a front-matter default leaves no class to select). Running
    // the same `resolveMotion` cascade rebind() uses makes this gate match the mount set EXACTLY.
    const deckWideChart = motion.play === 'on' && Array.from(doc?.querySelectorAll('section') ?? []).some((s) => hasAnimatableChart(s) && resolveMotion(s, motion) !== null);
    const wanted = !!doc?.querySelector(MOTION_HOST_SEL) || deckWideChart;
    if (!wanted || (loading && !eager)) return;
    // Pre-hide the eligible chart figures SYNCHRONOUSLY: the dynamic import is the long pole of the static-poster
    // flash, so hide before it resolves; the host reveals each on mount. If the import fails or hangs, reveal (a
    // static chart is right; a permanently blank one is not).
    if (doc) prehideEligibleCharts(doc, motion);
    load()
      .then(() => host?.rebind())
      .catch(() => {
        const d = getFrame()?.contentDocument;
        if (d) revealPrehiddenCharts(d); // import failed → never leave a chart hidden
      });
    if (backstop) clearTimeout(backstop);
    backstop = setTimeout(() => {
      backstop = undefined;
      if (host) return; // host constructed → it owns reveal-on-mount
      const d = getFrame()?.contentDocument;
      if (d) revealPrehiddenCharts(d);
    }, IMPORT_BACKSTOP_MS);
  };
  return {
    sync,
    pause: () => host?.destroy(),
    // Not final: a host page may reuse this object after a remount (React StrictMode), and the next sync() then
    // loads a fresh scene host.
    dispose: () => {
      generation++;
      loading = null;
      if (backstop) clearTimeout(backstop);
      backstop = undefined;
      const h = host;
      host = null;
      h?.destroy();
    },
    // A diagram the frame's runtime draws AFTER the render this host syncs on reads as motion-free at sync time;
    // re-run the gate each time one draws. Once the host exists it listens too, and the gate short-circuits to
    // rebind(), a no-op diff for an already-mounted diagram.
    watch: (frame, onChange) => watchDiagramDrawn(frame, onChange),
  };
}
