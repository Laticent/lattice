// The plugins' LIVE HOSTS on one preview frame: the one place a page reaches them. A plugin declares its live host
// in its manifest (`live`); the build lists them in ./plugin-live.generated.ts; this module runs every one of them
// over one frame. It names no plugin, so no page does either
// (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9).
//
// One host for every surface that shows a slide in a frame: DeckPreview (the Studio, Present, the docs specimens),
// the Playground, and the home page's baked slides, whose frames hold a build-time document and no engine.

import { getFrontMatter } from './front-matter';
import { PLUGIN_LIVE_HOSTS } from './plugin-live.generated';

/** What the page lends a live host: the services a host may need. Owned by the page, so a plugin never picks one. */
export interface LiveHostServices {
  /** The slide sanitizer (HARD RULE #22): every markup a live host paints goes through it. */
  sanitize: (html: string) => string;
  /** Loads the SVG bake that turns a drawn figure into native, inline-painted SVG. */
  loadSvgFlattener: () => Promise<{ flattenSvgStyles: unknown }>;
  /** Matches a drawn fence's code block the frame's runtime has not reached yet. */
  undrawnFenceSelector: string;
}

export interface LiveHostOptions {
  getFrame: () => HTMLIFrameElement | null;
  getSetting: (key: string) => string | null;
  loadServices: () => Promise<LiveHostServices>;
  eager?: boolean;
}

export interface LiveHost {
  sync(): void;
  pause(): void;
  dispose(): void;
  watch(frame: EventTarget, onChange: () => void): () => void;
}

export type LiveHostFactory = (options: LiveHostOptions) => LiveHost;

/** Every plugin's live host on one frame, driven as one. */
export type FrameHosts = LiveHost;

/** The page's services, loaded once, with the first live host that needs them. Lazy: the sanitizer is not small. */
let services: Promise<LiveHostServices> | null = null;
function loadServices(): Promise<LiveHostServices> {
  // Both halves load with the first live host that needs them, never with the page.
  services ??= Promise.all([import('./sanitize-slide-html.js'), import('../../../lib/plugins/drawn-probe.mjs')])
    .then(([{ sanitizeSlideHtml }, { DRAWN_FENCE_CODE }]) => ({
      sanitize: sanitizeSlideHtml,
      loadSvgFlattener: () => import('@/playground/standalone-svg.generated.js'),
      undrawnFenceSelector: DRAWN_FENCE_CODE,
    }))
    .catch((err) => {
      services = null; // let the next sync retry
      throw err;
    });
  return services;
}

/**
 * Run every plugin's live host over one frame. `getSource` gives the deck the frame shows (its front matter is
 * the hosts' settings). `eager` starts loading each host's heavy half now: for a page whose first paint already
 * shows motion (the Playground). `sync()` after each paint; `pause()` while hidden; `dispose()` on unmount.
 */
export function createFrameHosts(getFrame: () => HTMLIFrameElement | null, getSource: () => string, opts: { eager?: boolean } = {}): FrameHosts {
  // Memoized on the source: one parse per source, however many keys and hosts read it.
  let src: string | null = null;
  const cache = new Map<string, string | null>();
  const getSetting = (key: string) => {
    const s = getSource();
    if (s !== src) {
      src = s;
      cache.clear();
    }
    if (!cache.has(key)) cache.set(key, getFrontMatter(s, key) ?? null);
    return cache.get(key) ?? null;
  };
  const hosts = PLUGIN_LIVE_HOSTS.map(({ create }) => create({ getFrame, getSetting, loadServices, eager: opts.eager }));
  // One host's fault never takes out another's: each call is guarded, and a teardown fault is reported, not thrown
  // (#1186: a throw in a React cleanup blanked the whole island).
  const each = (what: string, f: (h: LiveHost) => void) => {
    for (const h of hosts) {
      try {
        f(h);
      } catch (err) {
        console.error(`[frame-hosts] a live host failed to ${what}`, err);
      }
    }
  };
  return {
    sync: () => each('sync', (h) => h.sync()),
    pause: () => each('pause', (h) => h.pause()),
    dispose: () => each('dispose', (h) => h.dispose()),
    watch: (frame, onChange) => {
      const offs: (() => void)[] = [];
      each('watch', (h) => offs.push(h.watch(frame, onChange)));
      return () => {
        for (const off of offs) {
          try {
            off();
          } catch (err) {
            console.error('[frame-hosts] a live host failed to unwatch', err);
          }
        }
      };
    },
  };
}
