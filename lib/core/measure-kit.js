/**
 * measure-kit — the live preview's way of learning an item's shape before it packs a layout.
 *
 * Mosaico (docs/src/lib/mosaico) packs boxes from their aspect ratios and never waits. A host that
 * reads those ratios from a browser needs the same four things each time, and `collage` and
 * `logo-wall` used to carry two private copies (decision note §4.5, §8 item 4):
 *
 *   1. MEASURE   — `aspectOfImage` reads a loaded `<img>`, and an SVG's shape out of its text, because browsers round that one
 *                  each in their own way; `remember` keeps any aspect by URL.
 *   2. REMEMBER  — one aspect per URL for the life of the document, so a slide seen before stamps
 *                  in the same task, before its first paint. A failed read is forgotten and retried.
 *   3. HOLD      — `run` marks the list `measuring` (the host's CSS hides it), waits for every item
 *                  (capped), then calls `finish` once. A second `run` on the same list is a no-op.
 *   4. SIGNAL    — every run registers on its document, so a caller outside the runtime (a Studio
 *                  export) can wait for `idle(ms)` and then `settle()` whatever is still measuring.
 *                  Reach it at `doc.__feybonMeasure`.
 *
 * THE STABILITY RULE (§4.5, "a re-layout must not shuffle the page"): a list is packed ONCE, when
 * its items are known or the cap passes, never re-packed on each late arrival. A list packed at the cap with an item missing
 * is packed once more, when the last of them is in: otherwise a slow phone and a fast laptop keep two different slides for
 * good (#4887). `run` enforces both, and ignores a second `run` on a list it is measuring.
 *
 * Pure of layout: this file decides WHEN to pack, never HOW. The host's `finish` calls its planner.
 * No dependency, no layout read: it runs in jsdom as it does in a browser.
 */

const { aspectFromSvgTag } = require('./image-aspect.js');
const { svgFromDataUri } = require('./svg-data-uri.js');

const DEFAULT_CAP_MS = 4000;
const READ_MS = 8000; // an SVG's text that is not here by then is given up: the browser's own number stands for its shape
const REGISTRY = '__feybonMeasure';

// One aspect per key for the life of the module (the life of the document: each preview frame loads
// its own runtime). A value, or a Promise of one while it is fetched; a failed read is forgotten.
const MEMORY = new Map();

/**
 * Resolve an aspect by key, once. `load` returns a number, null, or a Promise of either; a Promise
 * is shared by every caller until it settles. A null is NOT kept, so a later visit tries again, unless
 * `keepNull`: the read succeeded and the thing has no shape (a fetched SVG with no size), so asking again
 * would only repeat the answer. A rejection is never kept.
 * @param {string} key
 * @param {() => (number|null|Promise<number|null>)} load
 * @returns {number|null|Promise<number|null>}
 */
function remember(key, load, { keepNull = false } = {}) {
  if (MEMORY.has(key)) return MEMORY.get(key);
  let got;
  try {
    got = load();
  } catch {
    return null;
  }
  if (!got || typeof got.then !== 'function') {
    if ((Number.isFinite(got) && got > 0) || (keepNull && got === null)) MEMORY.set(key, got);
    return got ?? null;
  }
  const pending = got.then(
    (v) => {
      if ((Number.isFinite(v) && v > 0) || (keepNull && v === null)) MEMORY.set(key, v);
      else MEMORY.delete(key);
      return v ?? null;
    },
    () => {
      MEMORY.delete(key);
      return null;
    },
  );
  MEMORY.set(key, pending);
  return pending;
}

const forget = () => MEMORY.clear(); // for tests

/** Width / height from a loaded image, or null (unloaded, broken, or no size). */
function aspectNow(img) {
  return img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null;
}

/**
 * An image's aspect: a number when it is known now, a Promise of one while it loads. `complete` is
 * true for an image that loaded AND for one that failed; a failed image will never fire `load` or
 * `error` again, so waiting on it would only burn the cap.
 */
function aspectOfImage(img) {
  const key = img.currentSrc || img.src || '';
  if (!SVG_ADDRESS.test(key)) return sizeOfImage(img, key);
  if (img.complete && !aspectNow(img)) return sizeOfImage(img, key); // broken
  const exact = remember(`svg:${key}`, () => exactSvgAspect(key, img.ownerDocument), { keepNull: true });
  if (typeof exact === 'number') return exact;
  // No exact shape: an SVG that states none, a picture of another kind, or a file this page may not read.
  return exact === null ? sizeOfImage(img, key) : exact.then((a) => a ?? sizeOfImage(img, key));
}

// An address an SVG can sit behind: a `blob:` says nothing about what it holds, so it is asked.
const SVG_ADDRESS = /^(?:data:image\/svg|blob:|[^?#]*\.svg(?:[?#]|$))/i;

/** The shape an SVG states, from its text. Null when it states none or is no SVG; a refused or failed read rejects, and is asked again. */
function exactSvgAspect(url, doc) {
  const shape = (text) => {
    const size = aspectFromSvgTag(text);
    return size ? size.w / size.h : null;
  };
  if (/^data:/i.test(url)) return shape(svgFromDataUri(url));
  const view = doc.defaultView || globalThis;
  // Another site's file is that site's to read: the browser's own number stands for it.
  if (/^https?:/i.test(url) && new URL(url).origin !== new URL(doc.baseURI).origin) return null;
  if (typeof view.fetch !== 'function') return null;
  return view.fetch(url, { signal: view.AbortSignal?.timeout?.(READ_MS) }).then((answer) => {
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    if (/svg/i.test(answer.headers.get('content-type') || '')) return answer.text().then(shape);
    answer.body?.cancel().catch(() => {});
    return null;
  });
}

/** The size the browser gives an image: exact for every picture made of pixels. */
function sizeOfImage(img, key) {
  // A loaded image knows its own size: that beats any memory of its URL.
  if (img.complete) {
    const a = aspectNow(img);
    if (key) {
      if (a) MEMORY.set(key, a);
      else MEMORY.delete(key); // broken now: do not answer a later revisit with an old shape
    }
    return a;
  }
  // Not loaded yet. A URL measured before (the Studio re-creates a slide's images on a revisit) is known.
  const wait = () =>
    new Promise((res) => {
      const done = () => res(aspectNow(img));
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  return key ? remember(key, wait) : wait();
}

/**
 * A slide's shape from its SIZE, not its layout: a hidden slide lays out at 0 x 0, and a plan made then would stick.
 * Undefined when neither is known.
 */
function slideAspectOf(section) {
  const style = section.ownerDocument.defaultView?.getComputedStyle?.(section);
  const px = (v) => (/px$/.test(v || '') ? parseFloat(v) : 0); // a slide not drawn answers `100%` as `100%`
  const w = px(style?.width);
  const h = px(style?.height);
  if (w > 0 && h > 0) return w / h;
  return section.offsetWidth > 0 && section.offsetHeight > 0 ? section.offsetWidth / section.offsetHeight : undefined;
}

/** The document's registry of runs still measuring. Created on first use. */
function registryOf(doc) {
  if (!doc) return null;
  if (doc[REGISTRY]) return doc[REGISTRY];
  const runs = new Set();
  const waiters = new Set();
  doc[REGISTRY] = {
    runs,
    notify() {
      for (const w of [...waiters]) w();
    },
    /**
     * Resolve true as soon as nothing is measuring or waits for a late item, false at `ms` with something still pending.
     * A list that has left the page is nobody's to wait for.
     */
    idle(ms = DEFAULT_CAP_MS) {
      for (const r of [...runs]) if (r.left()) r.settle();
      if (!runs.size) return Promise.resolve(true);
      return new Promise((res) => {
        const check = () => {
          if (runs.size) return;
          clearTimeout(timer);
          waiters.delete(check);
          res(true);
        };
        const timer = setTimeout(() => {
          waiters.delete(check);
          res(false);
        }, ms);
        waiters.add(check);
      });
    },
    /** Finish every run with what is known now (the cap, early), and let none change after. Returns how many were open. */
    settle() {
      const open = [...runs];
      for (const r of open) r.settle();
      return open.length;
    },
  };
  return doc[REGISTRY];
}

const MEASURING = new WeakSet(); // lists a run is already measuring
const OPEN = new WeakMap(); // list -> its run, until the last late item is in

/**
 * Measure a list's items, then call `finish` once; once more when an item that missed the cap arrives.
 *
 * The list takes `data-<attr>="measuring"` at once, so a second pass of the runtime (it re-runs the
 * passes from a MutationObserver) finds nothing to start. `finish(values)` is expected to set the
 * attribute to its final mode, as the hosts did before this kit.
 *
 * @param {object} o
 * @param {Element} o.list       the element that carries the attribute
 * @param {string}  o.attr       the data attribute name, e.g. `data-collage`
 * @param {(() => (number|null|Promise<number|null>))[]} o.sources  one reader per item, in order
 * @param {(values: (number|null)[]) => void} o.finish   null where unknown
 * @param {(i: number) => (number|null)} [o.standIn]  a less exact value for an item whose reader has not answered at the cap
 * @param {number} [o.cap]       ms before it finishes with whatever is known
 * @returns {boolean} false when a run is already measuring this list
 */
function run({ list, attr, sources, finish, standIn = () => null, cap = DEFAULT_CAP_MS }) {
  if (MEASURING.has(list)) return false;
  OPEN.get(list)?.settle(); // an older run still waiting for a late item: this one reads them all afresh
  MEASURING.add(list);
  list.setAttribute(attr, 'measuring');
  const reg = registryOf(list.ownerDocument);
  const values = sources.map(() => null);
  let timer = null;
  let measuring = true;
  const pack = () => {
    try {
      finish(values.map((v, i) => v ?? standIn(i)));
    } catch {
      // A planner that throws must not strand the list hidden: the layout's CSS hides `measuring`.
      list.setAttribute(attr, 'fallback');
    }
  };
  const close = () => {
    measuring = false;
    reg?.runs.delete(entry);
    if (OPEN.get(list) === entry) OPEN.delete(list);
    reg?.notify();
  };
  // The first pack: every item is in, or the cap passed. A run that had to do without one stays open for it.
  const end = (last) => {
    if (!measuring || !MEASURING.has(list)) return;
    if (timer) clearTimeout(timer);
    MEASURING.delete(list);
    pack();
    if (last) close();
  };
  const wasInPage = list.isConnected;
  const entry = {
    left: () => wasInPage && !list.isConnected,
    settle() {
      end(true);
      if (measuring) close();
    },
  };
  reg?.runs.add(entry);
  OPEN.set(list, entry);
  const reads = sources.map((read, i) => {
    let got;
    try {
      got = read();
    } catch {
      got = null;
    }
    if (got && typeof got.then === 'function') return got.then((v) => { values[i] = v ?? null; }, () => {});
    values[i] = got ?? null;
    return null;
  });
  const pending = reads.filter(Boolean);
  // Every aspect known already (inline marks, a list seen before, loaded images): finish now, in the
  // same task, so the list paints once, packed.
  if (!pending.length) {
    end(true);
    return true;
  }
  const missing = () => values.filter((v) => v === null).length;
  let without = 0;
  timer = setTimeout(() => {
    without = missing();
    end(false);
  }, cap);
  Promise.all(pending).then(() => {
    if (MEASURING.has(list)) return end(true);
    if (!measuring) return;
    if (missing() < without && list.isConnected) pack();
    close();
  });
  return true;
}

module.exports = { run, remember, forget, aspectOfImage, aspectNow, slideAspectOf, registryOf, DEFAULT_CAP_MS, REGISTRY };
