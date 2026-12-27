/**
 * lib/runtime/parts/parts-lazy.js — the preview runtime's side of its parts (./table.mjs says what a part is and who
 * loads it). In the PREVIEW BUILD ONLY: tools/runtime-parts.js swaps each part's module for a stand-in built from the
 * functions here, and lib/runtime/index.js calls `ensureParts` behind a build flag that the full runtime compiles away.
 *
 * A part is a classic script that sets `FeybonRuntimeParts.<name>` to a FUNCTION. The runtime calls it on first use with a
 * `require` that lends the modules both need (./shared.js), so nothing in a part runs until a slide asks, and nothing is on
 * the page twice. A stand-in asks for its part on every call, so one that lands after boot takes over on the next pass.
 */
const SHARED = require('./shared.js');
const { PARTS, partFile, withNeeds } = require('./table.mjs');

// Read while this script runs: `currentScript` is null later. A runtime with no URL (inlined) has nothing beside it.
const OWN_SRC = (() => {
  const s = typeof document === 'undefined' ? null : document.currentScript;
  return typeof HTMLScriptElement !== 'undefined' && s instanceof HTMLScriptElement ? s.src : '';
})();

/**
 * How long a patch may hold the old slide up for a part, counted from when the part was asked for: a second patch does not
 * start the clock again. Past it the slide swaps in and the part draws when it lands. Under the frame scheduler's 4 s
 * watchdog (docs/src/lib/frame-scheduler.ts).
 */
const PATCH_WAIT_MS = 3000;
/** A failed load is asked for again this much later, then twice as long each time, a few times; and when the network is back. */
const RETRY_MS = 3000;
const RETRIES = 4;

const made = new Map(); // name → the part's module, made on first use
/** What a part's `require` answers: another part (`part:<name>`), or a module the runtime holds. */
const lend = (id) => (id.startsWith('part:') ? getPart(id.slice(5)) : SHARED[id]());

/** The part's module, or null. An OWN property only: a deck's `id="FeybonRuntimeParts"` is a named element, not ours. */
function getPart(name) {
  if (made.has(name)) return made.get(name);
  const all = Object.hasOwn(globalThis, 'FeybonRuntimeParts') ? globalThis.FeybonRuntimeParts : null;
  if (!all || !Object.hasOwn(all, name)) return null;
  // A part that needs another (`after`) waits for it, whichever way they were loaded.
  if (!PARTS.find((p) => p.name === name).after.every(getPart)) return null;
  made.set(name, all[name](lend));
  return made.get(name);
}

const loads = new Map(); // file → { load, since } in flight, or { failed } at its last failure
const landed = new Map(); // name → what to do the moment it loads, before any pass reads it
let arrive = () => {};
let warned = false;

/** Load one part's file. Resolves true when its module is there. */
const loadPart = (name) => loadFile(partFile(name), () => !!getPart(name), () => landed.get(name)?.());

/** Load a file from beside the runtime unless `have` says it is here. Resolves with whether it is. */
function loadFile(file, have, onLand) {
  if (have()) return Promise.resolve(true);
  const was = loads.get(file);
  if (was?.load) return was.load;
  if (!OWN_SRC || (was && Date.now() - was.failed < RETRY_MS)) return Promise.resolve(false);
  const load = new Promise((settle) => {
    const tag = document.createElement('script');
    tag.src = new URL(file, OWN_SRC).href;
    // In the order asked for, so a part finds the ones it needs already there.
    tag.async = false;
    tag.onload = tag.onerror = () => {
      tag.remove();
      const here = have();
      if (here) {
        loads.delete(file);
        onLand?.();
      } else {
        loads.set(file, { failed: Date.now() });
        if (!warned) console.warn(`[feybon] ${file} did not load beside ${OWN_SRC}, so what it draws is missing.`);
        warned = true;
      }
      settle(here);
    };
    (document.head || document.documentElement).appendChild(tag);
  });
  loads.set(file, { load, since: Date.now() });
  return load;
}

/** Load parts and what they need, then run the page's pass once if any of them is new. */
function wantParts(names) {
  const missing = withNeeds(names).filter((n) => !getPart(n));
  if (!missing.length) return null;
  return Promise.all(missing.map(loadPart)).then((got) => got.some(Boolean));
}

function needs(part) {
  for (const el of document.querySelectorAll(part.select)) if (!part.drawn || !el.querySelector(part.drawn)) return true;
  return false;
}

const asking = new Set(); // names, each on its own: one that hangs holds up no other
let retry = 0;
let tries = 0;
/** Every content pass: load what the document holds and no host sent ahead, then run the pass again. */
function ensureParts() {
  // Mid-parse, a host's own tag further down may not have run yet; the pass repeats.
  if (document.readyState === 'loading') return;
  for (const p of PARTS) {
    if (getPart(p.name) || asking.has(p.name) || !needs(p)) continue;
    asking.add(p.name);
    wantParts([p.name]).then(() => {
      asking.delete(p.name);
      if (getPart(p.name)) {
        tries = 0;
        arrive();
      } else tryLater();
    });
  }
}

/** Nothing else runs a pass on a slide nobody touches, so a load that failed asks again by itself. */
function tryLater() {
  if (retry || tries >= RETRIES) return;
  // Past the failed file's own RETRY_MS, or it answers from the failure.
  retry = setTimeout(() => {
    retry = 0;
    ensureParts();
  }, RETRY_MS * 2 ** tries++ + 50);
}

/** `run` is the runtime's whole pass. Also publishes what a patching host asks (./table.mjs `partsBeforePatch`). */
function installParts(run) {
  arrive = run;
  window.addEventListener('online', () => {
    tries = 0;
    for (const [file, was] of loads) if (was.failed) loads.delete(file);
    ensureParts();
  });
  window.__feybonPartsFor = (names) => {
    const engines = PARTS.filter((p) => p.engine && names.includes(p.name) && !globalThis[p.engine.global]).map((p) => p.engine);
    const files = [...withNeeds(names).filter((n) => !getPart(n)).map(partFile), ...engines.map((e) => e.file)];
    const waiting = [wantParts(names), ...engines.map((e) => loadFile(e.file, () => !!globalThis[e.global]))].filter(Boolean);
    const since = Math.min(...files.map((f) => loads.get(f)?.since ?? Number.POSITIVE_INFINITY));
    const left = since + PATCH_WAIT_MS - Date.now();
    // Nothing on its way (all here, or just failed), or on its way too long already: do not hold the slide.
    if (!waiting.length || !Number.isFinite(left) || left <= 0) return null;
    return Promise.race([Promise.all(waiting), new Promise((settle) => setTimeout(settle, left))]).then(() => {});
  };
}

// ── The stand-ins (tools/runtime-parts.js names which module gets which) ──────────────────────────

/** A registry transformer whose DOM half lives in a part. The engine wrote the HTML, so there is no string half here. */
const lazyTransformer = (part, key, name, selector) => ({
  name,
  selector,
  applyToHtml: (html) => html,
  applyToDom(root, ctx) {
    getPart(part)?.[key].applyToDom(root, ctx);
  },
});

/** A function in a part; before the part lands it does nothing. */
const lazyCall = (part, key) => (...args) => getPart(part)?.[key](...args);

/** Callouts on a picture. The callout grid's switch calls this directly and waits on the answer, so it loads the part itself. */
const lazyCallouts = (GRID_ATTR) => ({
  name: 'picture-callouts',
  GRID_ATTR,
  async applyToDom(root) {
    const doc = root.ownerDocument || root;
    if (!getPart('callouts') && doc.documentElement?.hasAttribute(GRID_ATTR)) await wantParts(['callouts']);
    return getPart('callouts')?.pictureCallouts.applyToDom(root) ?? 0;
  },
});

/** A plugin's document pass (lib/plugins/passes.generated.js). The real one is made, and booted, once its part is there. */
const lazyPass = (name, fences) => ({
  name,
  fences,
  createPass(ctx) {
    let real = null;
    let booted = false;
    const pass = () => {
      if (!real && getPart('drawn')) {
        real = getPart('drawn').passes[name](ctx);
        if (booted) real.boot();
      }
      return real;
    };
    return {
      boot() {
        if (real) return;
        booted = true;
        pass();
      },
      // True: a page with no part has no fence to draw, or `ensureParts` is loading it and runs the pass again.
      run: (opts) => (pass() ? real.run(opts) : true),
      onMutations: (records, burst) => pass()?.onMutations(records, burst),
      describe: () => real?.describe() ?? { part: 'not loaded' },
    };
  },
});

/** Rough ink. index.js reads the structures array on every pass, so it is one array, filled in place when the part lands. */
const lazyInk = () => {
  const ROUGH_INK_STRUCTURES = [];
  const fill = () => ROUGH_INK_STRUCTURES.push(...getPart('ink').ROUGH_INK_STRUCTURES);
  if (getPart('ink')) fill();
  else landed.set('ink', fill);
  return { ROUGH_INK_STRUCTURES, pathsForPlan: (plan) => getPart('ink').pathsForPlan(plan) };
};

module.exports = { ensureParts, getPart, installParts, lazyCall, lazyCallouts, lazyInk, lazyPass, lazyTransformer };
