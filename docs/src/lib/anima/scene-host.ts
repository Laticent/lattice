// PARENT-HOSTED Anima scene hydration for the live Studio surfaces (Playground +
// Present). The slide preview is a same-origin, transform-scaled `srcdoc` iframe; rather
// than ship the Anima backends (Zdog/Vivus, docs-site deps) into the lean in-frame runtime
// bundle, we drive the host from the PARENT — the same pattern createChartInteract /
// createVideoOverlay use (2026-06-19-css-3d-charts-feasibility.md). This reaches into the
// frame's document and hands each `section.scene[data-scene-spec]` to the Anima host
// (docs/src/lib/anima/hydrate.ts), which mounts the backend + runs the loop.
//
// SECURITY (HARD RULE #22): the host validates the untrusted spec with `parseScene` and
// sanitizes an svg scene's source markup with the docs-site `sanitizeSlideHtml` (passed in
// — the host itself stays docs-independent). This module injects NO `<script>` into the
// frame and builds no preview document, so it is not a #22 preview builder.
//
// Export is untouched: the static poster bakes into the PDF/HTML; live motion is a
// preview-only enhancement here (standalone-HTML-export hydration is a separate follow-on).
// `rebind()` re-hydrates after every srcdoc rewrite / live-edit re-render.

import { rendererFor } from './backends/registry';
import { hydrateChart } from './chart-hydrate';
import { hydrateScene } from './hydrate';
import { type DeckMotion, hasAnimatableChart, isDrawnFigureSvg, MOTION_OPT_IN_SEL, motionMarkCount, PREHIDE_CLASS, prehideEligibleCharts, resolveMotion, SCENE_SEL, speedToDurationMs, watchDiagramDrawn } from './motion';

// The eligibility selectors + the deck-default/slide-override cascade live in a zero-dependency leaf
// (motion.ts) so this host and the live entry's load gate (live.ts) share ONE definition and can't
// drift from what rebind() actually mounts.

export interface SceneHost {
  /** Re-sync the frame's scenes after a preview render. DIFF-based: an already-live scene
   *  whose section survived the render keeps running (no restart on a keystroke); a section
   *  that left the DOM (or lost its spec) is disposed; a newly-appeared scene is mounted. */
  rebind(): void;
  /** Tear down all mounted scenes (component unmount). */
  destroy(): void;
}

export interface SceneHostOptions {
  getFrame: () => HTMLIFrameElement | null;
  /** The deck-level motion defaults (the three `motion*` front-matter keys), read fresh each rebind
   *  so a live edit re-resolves every class-less chart. Play off/absent → only per-slide opt-ins run. */
  getDeckMotion?: () => DeckMotion;
  /** What the host page lends the library, so the library imports nothing outside its folder. */
  services: SceneHostServices;
}

/** The host page's services. The HOST owns the sanitizer (HARD RULE #22): the library never picks one. */
export interface SceneHostServices {
  /** The slide sanitizer an svg scene's source markup goes through before it is painted. */
  sanitize: (html: string) => string;
  /** Loads the SVG bake (`flattenSvgStyles`) that turns a drawn figure into native, inline-painted SVG. */
  loadSvgFlattener: () => Promise<{ flattenSvgStyles: unknown }>;
  /** Matches a drawn fence's code block the page's runtime has not reached yet. */
  undrawnFenceSelector: string;
}

export function createSceneHost({ getFrame, getDeckMotion, services }: SceneHostOptions): SceneHost {
  const { sanitize, loadSvgFlattener, undrawnFenceSelector: DRAWN_FENCE_CODE } = services;
  // Per-section controllers, tagged with a stable content+style SIGNATURE. The signature is what
  // makes an in-place live edit not restart the motion: the single-slide render path reassigns the
  // frame's innerHTML on every keystroke, so every `<section>` is a BRAND-NEW node — the old
  // node-identity diff therefore disposed + re-mounted (replayed from t=0) every render. Keying the
  // carry-over on a signature instead lets a re-parsed-but-identical section mount SETTLED.
  const live = new Map<Element, { ctrl: { dispose(): void }; sig: string }>();
  // Signatures that have ALREADY played their intro this session. A re-render mints new section
  // nodes (the single-slide path reassigns innerHTML), so a chart whose signature is here re-mounts
  // SETTLED — it does not replay from t=0 on every keystroke. Robust to any render path (a cheap
  // patch OR a full srcdoc rewrite, where the dispose and the re-mount land in SEPARATE rebinds),
  // because it never depends on the two happening in one rebind. Trade-off: an identical chart
  // re-entered later (e.g. Present) mounts settled rather than auto-restarting; the ↻ control replays
  // it. A CHANGED chart or a SWITCHED style is a new signature → it plays.
  const played = new Set<string>();

  // The Mermaid bake (`flattenSvgStyles`), loaded on the FIRST diagram that needs it rather than with
  // this module: a deck whose charts move but holds no diagram should not
  // pay ~21 KB for it. Until it lands, a diagram stays pre-hidden and is skipped; the load re-runs
  // rebind(), which mounts it. If the load fails, diagrams show as stills from then on.
  type Flatten = (svg: Element, win: Window, opts: { foreignObjectLabels: 'text' }) => Element;
  let flatten: Flatten | null = null;
  let flattenState: 'idle' | 'loading' | 'failed' = 'idle';
  // Set by destroy(), so a load that lands after teardown does not re-mount into a dead host.
  let destroyed = false;
  function loadFlattener(): void {
    if (flattenState !== 'idle') return;
    flattenState = 'loading';
    // A load that never settles must not leave a diagram pre-hidden forever: give up after a
    // generous beat, the same backstop live.ts keeps for this host's own import.
    const backstop = setTimeout(() => {
      if (flattenState !== 'loading') return;
      flattenState = 'failed';
      if (!destroyed) rebind();
    }, 1800);
    loadSvgFlattener()
      .then((m) => {
        clearTimeout(backstop);
        if (flattenState === 'failed') return; // the backstop already gave up; diagrams stay still
        flatten = m.flattenSvgStyles as Flatten;
        flattenState = 'idle';
        if (!destroyed) rebind();
      })
      .catch((err) => {
        clearTimeout(backstop);
        console.error('[scene host] diagram bake failed to load — diagrams stay still', err);
        flattenState = 'failed';
        if (!destroyed) rebind();
      });
  }
  // Bake a live Mermaid svg into native `<text>` labels + inline paint, so it survives the sanitizer
  // (see `prepare` in chart-hydrate.ts). A chart — or an already-baked diagram — passes through.
  const needsBake = (svg: Element): boolean => isDrawnFigureSvg(svg) && svg.querySelector('foreignObject, style') != null;
  function prepareSvg(svg: SVGSVGElement): Element | null {
    if (!needsBake(svg)) return svg;
    // The frame's window resolves the frame's styles; the host's resolves them too on a same-origin
    // frame, and is the only one a window-less document has.
    const win = svg.ownerDocument.defaultView ?? (typeof window === 'undefined' ? null : window);
    if (!flatten || !win) return null;
    return flatten(svg, win, { foreignObjectLabels: 'text' });
  }
  // The <iframe> whose diagram draws we listen for (see `watchDiagramDrawn`). Bound on the first
  // rebind that finds a frame, and moved if the caller hands us a different element.
  let watchedFrame: HTMLIFrameElement | null = null;
  let unwatch: (() => void) | null = null;
  const onDiagramDrawn = (): void => {
    if (!destroyed) rebind();
  };

  function frameDoc(): Document | null {
    try {
      return getFrame()?.contentDocument ?? null;
    } catch {
      return null; // frame detached / not ready
    }
  }

  // Whether the viewer asked the OS to minimize motion. Charts mount with NO pause/stop control
  // (chrome:false), so under `reduce` we honor the request by mounting them SETTLED — the final,
  // static chart with no entrance motion (WCAG 2.2.2). Baked scenes are unaffected: they carry a
  // playback control, so the viewer keeps the choice. jsdom-safe (matchMedia may be absent).
  function prefersReducedMotion(): boolean {
    try {
      return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
      return false;
    }
  }

  function disposeAll(): void {
    // #1186: dispose() runs from a React effect cleanup (DeckPreview's unmount / active-falling-
    // edge teardown) with NO error boundary above it there — a throwing backend dispose (Zdog/
    // Vivus teardown) would escape the effect and unmount the WHOLE island, not just this preview.
    // One bad controller must not stop the rest from disposing either.
    for (const { ctrl } of live.values()) {
      try {
        ctrl.dispose();
      } catch {
        /* one bad controller's teardown must not block the rest, or escape into the caller */
      }
    }
    live.clear();
  }

  // A stable identity for a live target: unchanged across an in-place re-render of the SAME slide
  // (same content, same resolved style + speed), but different when the data or the chosen style/speed
  // changes — so an unrelated edit carries over settled, while a real change (or a config switch) plays.
  // KNOWN LIMITATION: the signature keys on content, not slide POSITION. The single-slide preview holds
  // one section per frame (no positional slide id to fold in), so two DISTINCT slides whose charts are
  // byte-identical AND share a resolved style/speed collide — navigating to the second mounts it settled
  // rather than replaying the intro. Narrow (identical charts on two slides) and benign (a static chart
  // identical to the one just seen). Threading the active slide number through the render boundary is the
  // fix if it ever bites; logged in engineering/decisions/2026-07-19-anima-svg-first-cut-zdog.md §0.75.
  function sigOf(s: Element, deck: DeckMotion): string {
    if (s.matches(SCENE_SEL)) return `scene|${s.getAttribute('data-scene-spec') ?? ''}`;
    const svg = s.querySelector('svg');
    // A Mermaid SVG carries its own `<style>`, keyed by a per-render id (`#lattice-mmd-7 …`), so
    // its whole textContent changes on every fresh render of an unchanged diagram. Read only the
    // words it draws — the `<text>` and `<foreignObject>` labels — so an unrelated edit does not
    // replay it. A chart's text is all `<text>` already, so a chart keys exactly as before.
    const words = svg && isDrawnFigureSvg(svg) ? Array.from(svg.querySelectorAll('text, foreignObject'), (n) => n.textContent ?? '').join(' ') : (svg?.textContent ?? '');
    const text = words.replace(/\s+/g, ' ').trim();
    const marks = svg?.querySelectorAll('[data-mark], [data-anima-role]').length ?? 0;
    const cfg = resolveMotion(s, deck);
    return `chart|${cfg?.style ?? ''}|${cfg?.speed ?? ''}|${marks}|${text}`;
  }

  function rebind(): void {
    // A host can be destroyed and then rebound: DeckPreview's inactive→active edge reuses the same
    // instance. Clear the flag so the bake's load, its backstop and the draw watcher work again.
    destroyed = false;
    const frame = getFrame();
    if (frame !== watchedFrame) {
      unwatch?.();
      unwatch = null;
      watchedFrame = frame;
      if (frame && typeof frame.addEventListener === 'function') unwatch = watchDiagramDrawn(frame, onDiagramDrawn);
    }
    const doc = frameDoc();
    if (!doc) {
      disposeAll();
      return;
    }
    const deck: DeckMotion = getDeckMotion?.() ?? { play: null, style: null, speed: null };

    // Re-assert the preview pre-hide on every rebind (covers a fresh WRITE/patch whose new nodes lost the
    // class, and a sync rebind that beat live.ts's pre-import stamp). The host reveals each figure on
    // mount (hydrate) or on decline (below) — so a chart is hidden only across the flash window.
    prehideEligibleCharts(doc, deck);

    // A section is an eligible live target if it is a baked scene OR a chart whose Play/Style/Speed
    // cascade RESOLVES (Play on). The diff is KIND-AGNOSTIC: a tracked section is disposed the moment
    // it stops being either — it left the DOM, a scene lost its spec, a chart flipped to `no-motion`,
    // or the deck Play turned off.
    const isEligible = (s: Element): boolean => s.matches(SCENE_SEL) || (hasAnimatableChart(s) && resolveMotion(s, deck) !== null);

    // Phase 1 — dispose live entries whose node left the DOM or is no longer eligible.
    for (const [section, entry] of Array.from(live)) {
      if (!doc.contains(section) || !isEligible(section)) {
        try {
          entry.ctrl.dispose();
        } catch {
          /* #1186: one bad controller's teardown must not stop the rest of the diff */
        }
        live.delete(section);
      }
    }

    // Phase 2 — mount any target not already tracked. A node that SURVIVED the render is still in
    // `live` → skipped (it keeps running). A signature that has ALREADY played this session mounts
    // SETTLED (no replay on a keystroke); a first-seen signature plays once and is recorded. `eager`
    // mounts immediately rather than via a parent-context IntersectionObserver (unreliable across the
    // transform-scaled child iframe). SCENES scan FIRST so a baked spec wins over the chart on-ramp.
    //
    // The `hydrate(...)` call is TRY/CAUGHT (#1186) — a scene/chart whose spec validates but throws
    // in compile or `renderer.mount` must not stop rebind() for the rest of the deck, and must not
    // escape into the caller. `hydrateScenes` (hydrate.ts) already guards its own per-section loop
    // for exactly this reason ("a spec that validates but throws in compile/mount must not stop the
    // rest of the deck's scenes from hydrating"); this on-ramp calls the SAME per-section hydrate
    // functions directly and needs the identical guard. On a throw the figure is treated exactly
    // like a decline — its pre-hide is cleared so the static poster shows instead of staying hidden
    // forever, and one bad chart never blanks the whole preview (previously: an escaping throw here
    // could unmount the whole Studio island — the app had no error boundary).
    const mount = (section: Element, sig: string, hydrate: (settled: boolean) => { dispose(): void } | null): void => {
      let ctrl: { dispose(): void } | null = null;
      try {
        ctrl = hydrate(played.has(sig));
      } catch (err) {
        console.error('[scene host] hydrate failed — falling back to the static poster', err);
      }
      if (ctrl) {
        live.set(section, { ctrl, sig });
        played.add(sig);
      } else {
        // The host DECLINED to mount (author `still` tier, no backend negotiated, or a throw above) —
        // hydrate.ts never runs its reveal, so clear any preview pre-hide (on the chart figure inside)
        // synchronously here, or the figure stays hidden.
        for (const el of Array.from(section.querySelectorAll(`.${PREHIDE_CLASS}`))) el.classList.remove(PREHIDE_CLASS);
      }
    };
    for (const section of Array.from(doc.querySelectorAll(SCENE_SEL))) {
      if (live.has(section)) continue;
      const sig = sigOf(section, deck);
      mount(section, sig, (settled) => hydrateScene(section, { eager: true, sanitize, startSettled: settled, rendererFor }));
    }
    // Start the diagram bake's load EARLY, so it has landed before Mermaid finishes drawing: not every
    // surface pre-hides (the Playground's frame has no pre-hide rule, since its charts mount
    // synchronously), so a late load shows the still diagram first. Two early signals: the deck plays
    // motion and holds a diagram (known at the very first rebind — measured in the Playground, that is
    // the only rebind before the first diagram draws), or an undrawn fence sits on a slide that will
    // animate. A fence the runtime has tagged carries the plugin host's markup on its <pre>
    // (`data-lattice-hydrate`, with the settle state); one it has not reached yet is found by its
    // code block, the fence names read from the plugin registry (lib/plugins/drawn-probe.mjs). A
    // deck with no diagram never loads it.
    if (!flatten && flattenState === 'idle') {
      const undrawn = `:is(pre, marp-pre)[data-lattice-hydrate]:not([data-lattice-settle="rendered"]), ${DRAWN_FENCE_CODE}`;
      const hasDiagram = doc.querySelector(`[data-lattice-figure], :is(pre, marp-pre)[data-lattice-hydrate], ${DRAWN_FENCE_CODE}`) != null;
      const early =
        (deck.play === 'on' && hasDiagram) ||
        Array.from(doc.querySelectorAll(undrawn)).some((fence) => {
          const sec = fence.closest('section');
          return sec != null && resolveMotion(sec, deck) !== null;
        });
      if (early) loadFlattener();
    }

    // The chart on-ramp. Two ways a chart section qualifies: an EXPLICIT per-slide opt-in class
    // (`motion-*` / legacy `chart-anima`), OR — when the deck sets Play on — ANY chart section (a
    // front-matter default leaves no class to select, so we scan chart sections and let `resolveMotion`
    // decide). The resolved Style + Speed (→ duration) are passed to the chart adapter.
    const candidates = deck.play === 'on' ? Array.from(doc.querySelectorAll('section')).filter(hasAnimatableChart) : Array.from(doc.querySelectorAll(MOTION_OPT_IN_SEL));
    const reduce = prefersReducedMotion();
    for (const section of candidates) {
      if (live.has(section)) continue;
      const cfg = resolveMotion(section, deck);
      if (!cfg) continue;
      // A live Mermaid diagram needs the bake before it can mount. First sighting: start the load and
      // leave the diagram pre-hidden; the load's rebind() mounts it. A failed load mounts nothing, and
      // `mount` below then clears the pre-hide, so the diagram shows as a still.
      const svg = section.querySelector('svg');
      if (svg && needsBake(svg) && !flatten && flattenState !== 'failed') {
        loadFlattener();
        continue;
      }
      const durationMs = speedToDurationMs(cfg.speed, motionMarkCount(section));
      const sig = sigOf(section, deck);
      mount(section, sig, (settled) => hydrateChart(section, { eager: true, sanitize, style: cfg.style, durationMs, startSettled: settled || reduce, prepare: prepareSvg }));
    }
  }

  function destroy(): void {
    destroyed = true;
    unwatch?.();
    unwatch = null;
    watchedFrame = null;
    disposeAll();
  }

  return { rebind, destroy };
}
