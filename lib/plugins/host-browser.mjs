/**
 * lib/plugins/host-browser.mjs — the plugin host's BROWSER half: it finds each placeholder a
 * plugin's fence emitted, loads the plugin's library, runs the plugin's `hydrate(el, ctx)` and
 * keeps the one settle state every capture waits on
 * (engineering/decisions/2026-09-27-plugin-system.md §4.6–§4.7).
 *
 * THREE SURFACES, ONE SOURCE:
 *   - the RUNTIME (Studio preview and its capture frame, Playground, `--fluid`) imports this
 *     module and `hydrate.generated.js`, and fetches a plugin's library from beside itself;
 *   - the CLI EXPORT PAGE runs without the runtime (its overflow watcher would paint into the
 *     print), so `lib/plugins/hydrate-script.js` SERIALIZES these functions and each plugin's
 *     `hydrate` into one inline script, and the emulator injects the library by `<script src>`;
 *   - the STUDIO EXPORT (docs/src/components/studio/export/deck-export.js) imports
 *     `releaseFigure` to settle what is still pending when its capture budget runs out.
 * So every function exported here is SELF-CONTAINED — it reads nothing from module scope —
 * and `test/unit/plugins/hydrate-host.test.js` runs the serialized script to prove it.
 *
 * THE SETTLE STATE lives in markup, where a capture on any surface can read it without a
 * handle on this code:
 *
 *   data-lattice-settle="pending"      written by the ENGINE (lib/plugins/host.js), so a
 *                                      capture that starts before any script ran still waits
 *   data-lattice-settle="hydrating"    a host is drawing it; every other pass and host skips it,
 *                                      and captures keep waiting
 *   data-lattice-settle="rendered"     hydrate returned (or its promise resolved)
 *   data-lattice-settle="error"        the plugin reported a failure it showed on the slide
 *   data-lattice-settle="unavailable"  the library never arrived; the author's source is shown
 *   data-lattice-final                 terminal: set by a capture that gave up waiting, or by
 *                                      this host when a hydrate overran its budget. Nothing
 *                                      touches a final placeholder again, so a late library load
 *                                      cannot draw over what the capture decided to bake.
 *
 * `unavailable` without `final` is recoverable: if the library turns up later (a host page loads
 * it), the next pass clears the source text and draws.
 */

/**
 * Settle one placeholder as `unavailable`, showing the author's own source (the packed body), and
 * — when `final` — close it to every later pass. The Studio capture and this host share it.
 * @param {Element} el
 * @param {(b64: string) => string} fromBase64  the UTF-8 decoder (lib/core/base64-utf8.js)
 * @param {boolean} [final]
 */
export function releaseFigure(el, fromBase64, final) {
  el.setAttribute('data-lattice-settle', 'unavailable');
  if (final) el.setAttribute('data-lattice-final', '');
  // A figure drawn FROM ITS OWN CODE BLOCK (a fence declared `as: "code"` — Mermaid's `<pre>`)
  // carries no packed config: its content already IS the author's source, highlighted, and the
  // plugin's CSS shows it for `unavailable`. Replacing it would flatten the highlighting at best
  // and blank the figure at worst, so only a placeholder with a packed body is rewritten.
  if (!el.hasAttribute('data-lattice-config')) return;
  try {
    el.textContent = fromBase64(el.getAttribute('data-lattice-config') || '');
  } catch (_e) {
    el.textContent = '';
  }
}

/**
 * The selector every capture waits on: a plugin PLACEHOLDER (never any element an author marked
 * up with the same attribute — the first cut matched those too, stalled every capture on them and
 * then blanked their text) that no pass has settled and nothing has closed.
 */
export const PENDING_FIGURES = '[data-lattice-hydrate]:is([data-lattice-settle="pending"], [data-lattice-settle="hydrating"]):not([data-lattice-final])';

/**
 * Install the host on a window.
 * @param {Window} win
 * @param {ReadonlyArray<{ name: string, hydrate: Function, budgetMs: number,
 *                         payload: null | { file: string, global: string } }>} hydrators
 *   in dependency order (lib/plugins/hydrate.generated.js)
 * @param {{ fromBase64: Function, releaseFigure: Function, baseUrl?: string,
 *           drawHost?: () => ({ draw: (job: object) => Promise<string> } | null),
 *           drawShim?: (name: string, host: object) => (object | null),
 *           runtimeDrawn?: ReadonlyArray<{ name: string, payload: null | { file: string, global: string } }> }} opts
 *   `drawHost` — asked on every pass for a host that draws a hydrator's figures in a sandboxed frame and answers
 *   them as sanitized markup (the Studio's and the Playground's previews, docs/src/lib/preview-draw-host.ts); none
 *   (every export, the plain `.html`) means the library is loaded and run in this page, as before.
 *   `baseUrl` — where a missing library is fetched from, by its file name; none (the CLI page,
 *   which injects the library itself) means a missing library is simply unavailable.
 *   `runtimeDrawn` — the plugins this page's RUNTIME draws itself (`render.exec.hydrate:
 *   "runtime"`, lib/plugins/drawn.generated.mjs): their figures carry this host's markup, so a
 *   capture waits on them, but `run` never draws or releases one — their pass owns them — and
 *   `ensureLibrary` loads their library through the same loader as every hydrator's.
 * @returns {{ run: () => void, ensureLibrary: (name: string, isReady: () => boolean, onSettled: (ok: boolean) => void) => string }}
 *   `run` is idempotent and cheap when nothing is pending
 */
export function installHydrateHost(win, hydrators, opts) {
  const doc = win.document;
  const fromBase64 = opts.fromBase64;
  const release = opts.releaseFigure;
  const loads = Object.create(null); // payload file → 'loading' | 'loaded' | 'failed'
  const waiting = Object.create(null); // payload file → callbacks for a load in flight
  const drawnByRuntime = opts.runtimeDrawn || [];
  const known = new Set(hydrators.map((h) => h.name));
  const drawnNames = new Set(drawnByRuntime.map((d) => d.name));
  // A runtime-drawn figure is the fence's own <pre> (the runtime tags it); anything else carrying
  // that plugin's name was written by an author, and no pass will ever settle it — so it is an
  // unknown placeholder like any other, released at once rather than stalling every capture
  // (HARD RULE #25 red team: a forged `<div data-lattice-hydrate="mermaid" …pending>` survives the
  // sanitizer and held the Studio export for its whole budget).
  const ownedElsewhere = (el) => drawnNames.has(el.getAttribute('data-lattice-hydrate')) && /^(?:PRE|MARP-PRE)$/i.test(el.tagName);

  const stateOf = (el) => el.getAttribute('data-lattice-settle');
  const isFinal = (el) => el.hasAttribute('data-lattice-final');
  const libOf = (h) => (h.payload ? win[h.payload.global] : undefined);
  // A FUNCTION, and only a function. An element with `id="functionPlot"` in the deck makes
  // `window.functionPlot` that element (the browser's named access on window), so accepting any
  // object would skip the load and call a <div> (found by the HARD RULE #25 red team, real Chrome).
  const libReady = (h) => !h.payload || typeof libOf(h) === 'function';

  // THE FIGURE MEMORY: the host's flicker protections for a deferred figure (engineering/decisions/
  // 2026-11-06-plugin-patterns.md §5). Only a live preview asks for it (`opts.scopeKey`, the runtime's); the serialized
  // CLI page passes none, and an export never flickers because it waits for every drawing. A finished drawing is kept as
  // CLONED NODES under (plugin, slide scope, config, place among the page's figures of that plugin): the place is in the
  // key because a plugin may seed its ids from it (function-plot does), and a replayed clone must not repeat another
  // figure's ids. Nodes, not markup: replaying writes no string into the page.
  // THE PALETTE RULE: a remembered drawing must take its colors from page CSS, never bake a computed token into the
  // drawing, because a restyle (the Playground's palette or light/dark switch swaps sections in the same document) replays
  // it without redrawing. function-plot complies (function-plot.styles.css colors its marks). A plugin that bakes colors
  // needs a palette signature in this key first; Mermaid does, and keeps its own cache for that reason (inversion lens).
  const memory = typeof opts.scopeKey === 'function' ? new Map() : null;
  const MEMORY_MAX = 64;
  const scopeOf = (el) => opts.scopeKey(el.closest?.('section') || null);
  function memoryKey(h, el) {
    const same = doc.querySelectorAll(`[data-lattice-hydrate="${h.name}"]`);
    let place = -1;
    for (let i = 0; i < same.length; i++) if (same[i] === el) place = i;
    // THE SIZE IT IS DRAWN AT is part of what it is: a plugin may take its size from the placeholder's box
    // (function-plot: `cfg.width || rect.width`) and bake it into the drawing, and a box can change width without the
    // slide's scope changing (a sibling column's content, the geometry stamp the scope key drops). A different box is
    // a miss, so the figure is drawn again at the size it now has (found by the maker-checker, D2 slice 1).
    const box = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
    // And the pixel ratio: d3 offsets a line by half a pixel only at a ratio of 1, so a drawing made on one monitor is not
    // the one another draws (the red team, D2).
    return `${h.name}\u0000${scopeOf(el)}\u0000${el.getAttribute('data-lattice-config') || ''}\u0000${place}\u0000${Math.round(box.width)}x${Math.round(box.height)}\u0000${win.devicePixelRatio || 1}`;
  }
  function remember(h, el) {
    if (!memory || !el.firstChild || !el.isConnected) return;
    const key = memoryKey(h, el);
    memory.delete(key);
    memory.set(key, Array.from(el.childNodes, (n) => n.cloneNode(true)));
    if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value);
  }

  function settle(el, state) {
    if (isFinal(el)) return;
    el.setAttribute('data-lattice-settle', state);
  }

  function placeholders(h, ready) {
    const out = [];
    for (const el of doc.querySelectorAll(`[data-lattice-hydrate="${h.name}"]`)) {
      // `hydrating` is skipped: another pass — or another HOST on the same page (`--fluid` runs
      // the CLI page's serialized host AND the inlined runtime's) — is already drawing it. The
      // mark is markup, not a closure, for exactly that reason.
      if (isFinal(el)) continue;
      const state = stateOf(el);
      if (state === 'pending' || (state === 'unavailable' && ready)) out.push(el);
    }
    return out;
  }

  // THE ONE LIBRARY LOADER, for a hydrator's payload and a runtime-drawn plugin's alike: the
  // file fetched from beside the runtime by its name, once per page, never retried (§4.8 as
  // built). `ready` says whether the global is really the library — a function for a hydrator's,
  // the runtime pass's own shape test for a runtime-drawn plugin's (a deck's `id="mermaid"`
  // element is `window.mermaid` too, by named access).
  function ensurePayload(payload, ready, after) {
    const file = payload.file;
    if (loads[file] || !opts.baseUrl || doc.readyState === 'loading') return;
    let url = '';
    try {
      url = new URL(file, opts.baseUrl).href;
    } catch (_e) {
      loads[file] = 'failed';
      return;
    }
    loads[file] = 'loading';
    const tag = doc.createElement('script');
    tag.src = url;
    const settled = (state) => {
      loads[file] = state;
      const cbs = waiting[file] || [];
      delete waiting[file];
      for (const cb of cbs) {
        try { cb(state === 'loaded'); } catch (_e) { /* one waiter must not strand the others */ }
      }
      after();
    };
    tag.onload = () => settled(ready() ? 'loaded' : 'failed');
    tag.onerror = () => settled('failed');
    (doc.head || doc.documentElement).appendChild(tag);
  }

  /**
   * Load a runtime-drawn plugin's library, for the runtime pass that draws it. Returns the state
   * at once — `ready` (nothing to load), `loading` (the load is in flight; `onSettled` fires when
   * it lands or fails), `failed`, or `unavailable` (no payload declared, or no `baseUrl` to fetch
   * it from, so waiting cannot help). `onSettled(ok)` fires only for `loading`.
   */
  function ensureLibrary(name, isReady, onSettled) {
    const d = drawnByRuntime.find((x) => x.name === name);
    // The kinds the embedding page's draw host draws for it right now (`kinds` is read on every pass: a host whose frame could not load stops
    // offering a kind), or none.
    const offered = () => {
      const dh = typeof opts.drawHost === 'function' ? opts.drawHost() : null;
      return dh && Array.isArray(dh.kinds) && dh.kinds.includes(name) ? dh : null;
    };
    if (isReady()) return 'ready';
    // A page whose embedding page offers a draw host draws this plugin's figures there and loads nothing: the page's owner
    // supplies a stand-in for the library's global (`opts.drawShim`, which is not serialized into the CLI page).
    if (d?.payload && typeof opts.drawShim === 'function') {
      const dh = offered();
      const shim = dh ? opts.drawShim(name, dh) : null;
      if (shim) {
        win[d.payload.global] = shim;
        if (isReady()) return 'ready';
      }
    }
    if (!d?.payload || !opts.baseUrl) return 'unavailable';
    const file = d.payload.file;
    if (loads[file] === 'failed') return 'failed';
    if (loads[file] === 'loaded') return isReady() ? 'ready' : 'failed';
    ensurePayload(d.payload, isReady, () => {});
    // Mid-parse the loader declines (a host's own tag further down may still run), so a caller
    // asks again on its next pass; only a load actually in flight takes a waiter.
    if (loads[file] !== 'loading') return 'unavailable';
    (waiting[file] = waiting[file] || []).push(onSettled);
    return 'loading';
  }

  function hydrateOne(h, el, drawHost) {
    if (stateOf(el) === 'unavailable') el.textContent = '';
    // A drawing HELD from the outgoing slide (`settleSwap`) stays on screen while a frame draws (`drawInto` replaces it
    // when the answer lands); an in-page draw runs in this task, so it is cleared first and no empty frame is painted.
    if (el.hasAttribute('data-lattice-held')) {
      el.removeAttribute('data-lattice-held');
      if (!drawHost) el.replaceChildren();
    }
    el.setAttribute('data-lattice-settle', 'hydrating');
    const ctx = {
      name: h.name,
      lib: libOf(h),
      // A host that draws in a sandboxed frame (the Studio's previews) offers `draw`; the hydrator then sends the figure
      // out instead of running its library in this page.
      // `drawInto` is the one place a drawing the host answered is written into a placeholder (HARD RULE #22: one sanctioned sink for every plugin,
      // not one per plugin). What it writes is markup the host has already sanitized; a plugin's hydrate never assigns markup itself.
      // A draw host that answers `null` wrote nothing and settled the figure itself (the CLI's, when its locked page could not
      // open, releases the figure showing its source: lib/export/locked-figures.js); the target is passed for that.
      ...(drawHost ? { draw: (job) => drawHost.draw(job), drawInto: (target, job) => drawHost.draw(job, target).then((markup) => { if (typeof markup === 'string' && !isFinal(el)) target.innerHTML = markup; }) } : {}),
      decodeConfig: (node) => fromBase64(node.getAttribute('data-lattice-config') || ''),
      settle,
      token: (node, name) => win.getComputedStyle(node).getPropertyValue(name).trim(),
      // THE DESIGN VOICE's type half for the placeholder's slide (#3666 S5): each text role's px at the slide's
      // orientation and venue, and `slidePx`, the section's px per reference px (lib/plugins/host-voice.js `typeVoiceOf`).
      // A getter, so a plugin that never asks costs no layout read.
      get voice() {
        return opts.typeVoiceOf ? opts.typeVoiceOf(el.closest ? el.closest('section') : null, opts.voiceTable) : null;
      },
    };
    const done = () => {
      // A draw that lands after the budget closed the placeholder is discarded: the capture has
      // already decided what it bakes, and it is the source text.
      if (isFinal(el)) release(el, fromBase64, true);
      else if (stateOf(el) === 'hydrating') {
        settle(el, 'rendered');
        remember(h, el);
      }
    };
    const fail = (e) => {
      if (isFinal(el)) return;
      el.textContent = `${h.name} error: ${e?.message ? e.message : String(e)}`;
      settle(el, 'error');
    };
    let result;
    try {
      result = h.hydrate(el, ctx);
    } catch (e) {
      fail(e);
      return;
    }
    if (result && typeof result.then === 'function') {
      const timer = win.setTimeout(() => {
        if (stateOf(el) === 'hydrating') release(el, fromBase64, true);
      }, h.budgetMs);
      result.then(
        () => {
          win.clearTimeout(timer);
          done();
        },
        (e) => {
          win.clearTimeout(timer);
          fail(e);
        },
      );
    } else {
      done();
    }
  }

  // FONTS BEFORE MEASURING. A hydrate sizes its drawing from the placeholder's box (function-plot:
  // `rect.height`), and a box below or beside text moves when the page's web fonts swap in. The CLI
  // page runs `run` at DOMContentLoaded, while the faces are still loading: measured on a math-canvas
  // slide, the box was 398.875px then and 398.4375px once they loaded, and how far the loads had got
  // differed by host, so the same deck drew its plot 1px taller on the CI runner than in a sandbox
  // and every function-plot golden drifted off CI. So no placeholder is drawn while a face is
  // loading: the page is laid out first (that is what starts the loads of the faces it uses), and if
  // any is still loading, `run` comes back when they all have. The placeholders stay `pending`
  // meanwhile, so every capture waits for them. A page with no FontFaceSet, or none loading, draws at
  // once, as before.
  // The wait ends on the FIRST of: `fonts.ready`; `status` leaving `loading`, polled, because WebKit
  // holds `ready` until the document's other loads (a slow photo) finish too; or FONT_WAIT_MAX_MS, so
  // a face fetch that never ends costs a font-shifted plot, never a plot that never draws
  // (lib/core/preview-font-gate.mjs, "IT NEVER HOLDS FOREVER"). After the backstop has fired once the
  // page stops waiting on fonts. The CLI already loads the deck's fonts before it captures, so the
  // backstop only ever fires on a hung face.
  const FONT_WAIT_MAX_MS = 2000;
  let fontWait = 0; // the live wait's number; 0 when none is pending
  let fontWaits = 0;
  let fontsGaveUp = false;
  function fontsSettled() {
    if (fontsGaveUp) return true;
    const fonts = doc.fonts;
    if (!fonts || !fonts.ready || typeof fonts.ready.then !== 'function') return true;
    if (fontWait) return false;
    if (doc.documentElement) doc.documentElement.getBoundingClientRect();
    if (fonts.status !== 'loading') return true;
    const mine = ++fontWaits;
    const start = Date.now();
    fontWait = mine;
    const again = () => {
      if (fontWait !== mine) return;
      fontWait = 0;
      run();
    };
    fonts.ready.then(again, again);
    const poll = () => {
      if (fontWait !== mine) return;
      if (fonts.status !== 'loading') return again();
      if (Date.now() - start >= FONT_WAIT_MAX_MS) {
        fontsGaveUp = true;
        return again();
      }
      win.setTimeout(poll, 50);
    };
    win.setTimeout(poll, 50);
    return false;
  }

  function run() {
    // A placeholder naming a plugin this page has no browser half for can never draw: settle it
    // with its source rather than leave every capture waiting out its budget on it.
    // (The selector is written out, not read from PENDING_FIGURES: this function is serialized.)
    for (const el of doc.querySelectorAll('[data-lattice-hydrate][data-lattice-settle="pending"]:not([data-lattice-final])')) {
      if (!known.has(el.getAttribute('data-lattice-hydrate')) && !ownedElsewhere(el)) release(el, fromBase64, false);
    }
    for (const h of hydrators) {
      // The host draws this one from outside the page (hydrate-script.js `hostDrawn`): its placeholders wait.
      if (h.drawnByHost) continue;
      // A draw host offered by the page's owner (`opts.drawHost`, looked up each pass: the Studio installs it after
      // some frames load) draws this hydrator's figures in a sandboxed frame, so its library is never loaded here.
      let drawHost = h.payload && typeof opts.drawHost === 'function' ? opts.drawHost() : null;
      // A host that lists the kinds it draws and leaves this plugin out (its frame could not load) does not draw it: the library loads here.
      if (drawHost && Array.isArray(drawHost.kinds) && !drawHost.kinds.includes(h.name)) drawHost = null;
      if (drawHost) {
        const els = placeholders(h, true);
        if (els.length && !fontsSettled()) return;
        for (const el of els) hydrateOne(h, el, drawHost);
        continue;
      }
      const ready = libReady(h);
      const els = placeholders(h, ready);
      if (!els.length) continue;
      if (!ready) {
        const state = loads[h.payload.file];
        if (state === 'failed' || (!opts.baseUrl && state !== 'loading')) {
          for (const el of els) if (stateOf(el) !== 'unavailable') release(el, fromBase64, false);
        } else {
          ensurePayload(h.payload, () => libReady(h), run);
        }
        continue;
      }
      if (!fontsSettled()) return;
      for (const el of els) hydrateOne(h, el);
    }
  }

  /**
   * THE SWAP'S OWN MICROTASK: settle what the host already has before the frame the host's write produces is painted.
   * The runtime calls this from its MutationObserver, before the plugin pass runs on the next animation frame.
   *   1. A pending figure whose (plugin, scope, config, place) the memory holds gets that drawing back, `rendered`.
   *   2. On a swap the host called `in-place` (an edit, not a navigation: the stamp `data-lattice-swap`, which the
   *      runtime reads once and hands here), a figure still pending takes the OUTGOING figure's drawing, moved node for
   *      node, and stays `pending` (`data-lattice-held`), so the pass still draws the new config over it. Paired node for
   *      node within each record, only when both sides hold the same number of this host's figures, only same plugin to
   *      same plugin, only within one slide scope: the guards Mermaid's adoption carries, for the same reasons
   *      (lib/plugins/mermaid/mermaid.hydrate.js `adoptOutgoingDiagrams`).
   * @param {MutationRecord[]} records
   * @param {string|null} swapKind  the host's stamp for this write, or null
   */
  function settleSwap(records, swapKind) {
    if (!memory) return;
    for (const h of hydrators) {
      if (h.drawnByHost) continue;
      for (const el of doc.querySelectorAll(`[data-lattice-hydrate="${h.name}"][data-lattice-settle="pending"]:not([data-lattice-final])`)) {
        const kept = memory.get(memoryKey(h, el));
        if (!kept) continue;
        el.removeAttribute('data-lattice-held');
        el.replaceChildren(...kept.map((n) => n.cloneNode(true)));
        settle(el, 'rendered');
      }
    }
    if (swapKind !== 'in-place' || !records) return;
    const ours = (el) => known.has(el.getAttribute('data-lattice-hydrate')) && !hydrators.find((x) => x.name === el.getAttribute('data-lattice-hydrate')).drawnByHost;
    const figuresIn = (node) => {
      if (!node || node.nodeType !== 1 || typeof node.querySelectorAll !== 'function') return [];
      const out = node.matches?.('[data-lattice-hydrate]') ? [node] : [];
      for (const el of node.querySelectorAll('[data-lattice-hydrate]')) out.push(el);
      return out.filter(ours);
    };
    for (const record of records) {
      if (!record.addedNodes || !record.removedNodes || record.addedNodes.length !== record.removedNodes.length) continue;
      for (let n = 0; n < record.addedNodes.length; n++) {
        const donors = figuresIn(record.removedNodes[n]);
        const arrivals = figuresIn(record.addedNodes[n]);
        if (!donors.length || donors.length !== arrivals.length) continue;
        for (let i = 0; i < arrivals.length; i++) {
          const from = donors[i];
          const to = arrivals[i];
          if (from.getAttribute('data-lattice-hydrate') !== to.getAttribute('data-lattice-hydrate')) continue;
          if (stateOf(to) !== 'pending' || isFinal(to) || to.firstChild || !from.firstChild) continue;
          // ANY DONOR THAT SHOWS A DRAWING, including one still `hydrating` behind a held one: while an author types,
          // the previous keystroke's figure is usually mid-draw when the next arrives, and refusing it is what left
          // blank frames on every other key (Mermaid's adoption learned the same, lib/plugins/mermaid/mermaid.hydrate.js
          // `adoptWithinNode`). `from.firstChild` above is the drawing; an `error` or `unavailable` donor shows text.
          const fromState = stateOf(from);
          if (fromState !== 'rendered' && fromState !== 'hydrating' && !from.hasAttribute('data-lattice-held')) continue;
          if (scopeOf(from) !== scopeOf(to)) continue;
          to.replaceChildren(...from.childNodes);
          to.setAttribute('data-lattice-held', '');
        }
      }
    }
  }

  return { run, ensureLibrary, settleSwap };
}
