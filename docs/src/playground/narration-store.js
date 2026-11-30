// Narration clip store — the PERSISTENT tier of the read-aloud audio cache.
//
// voice-model.js has always cached synthesized sentence audio in a plain `Map`
// (`audioCache`, 200 entries FIFO). That cache dies with the page: rehearse a deck,
// reload the tab, present it — and every sentence is re-synthesized and re-billed.
// This module is the tier under it: the same bytes, keyed by the same
// CONTENT-COMPLETE key (`rung | model·voice | speed | sentence`), written to
// IndexedDB so the second run of a deck is instant and free.
//
// TWO OBJECT STORES, deliberately:
//   · `clips` — {key, bytes: ArrayBuffer, type}   the payload, read only on a hit
//   · `meta`  — {key, size, at}                   the tiny index stats + eviction walk
// IndexedDB can't sum a column, so a single-store design would have to materialize
// every audio blob just to answer "how many bytes am I holding?" — which is exactly
// what the Data tab's stat line and the LRU budget both need on every put. The meta
// store makes both O(rows) over a few dozen bytes each instead of O(megabytes).
//
// Node-safe BY DESIGN (mirrors voice-model.js's own header): plain JS, no `@/` alias,
// no TypeScript import, and every entry point guards `typeof indexedDB` so the module
// imports inert under `node --test` and in SSR. Every operation is best-effort — a
// blocked/absent/full IndexedDB degrades to the in-memory cache we already had, never
// to a thrown error on the playback path.

const DB_NAME = 'lattice-narration';
const DB_VERSION = 1;
const CLIPS = 'clips';
const META = 'meta';

// ── THE VAULT (storage slice 2b) ───────────────────────────────────────────────────────────────────────────────
// A clip's bytes live in the storage vault at `Library/Audio/<sha256 of its key>.<ext>`, and its `meta` row names
// that file (`vault`). `clips` holds bytes only for a clip not yet moved, or on the way back (`'rows'`). A row is one
// or the other: `meta.vault` with no `clips` row, or a `clips` row and no `meta.vault`. The seam and the direction live in
// ./narration-vault.ts (the boot move in docs/src/components/studio/narration-vault-move.ts), loaded on first use, so this file stays
// node-safe JS and the Studio's eager bundle carries none of the vault. As built:
// engineering/decisions/2026-11-30-vault-slice-2b-as-built.md.
//
// EVERY RACE ENDS IN A CACHE MISS, NEVER IN LOST BYTES THAT WERE KEPT. A write lands its file before its row, so a tab
// that dies in between leaves a file no row names (Clear narration audio removes it). An eviction or a clear that
// removes a file a concurrent write of the SAME key just rewrote leaves a row naming a missing file; `getClip` finds
// the file gone, drops that row, and the sentence is spoken afresh.

/** undefined: load the real seam. null: no vault (the node tests' default). An object: a test's own seam. */
let seamOverride;
let seamP = null;
function vaultSeam() {
  if (seamOverride !== undefined) return Promise.resolve(seamOverride);
  if (!seamP) {
    seamP = import('./narration-vault')
      .then((m) => m.narrationSeam)
      .catch(() => {
        seamP = null;
        return null;
      });
  }
  return seamP;
}

/** The vault a NEW clip goes to: null on the way back (`'rows'`), or where no vault opens. */
async function writeTarget() {
  const seam = await vaultSeam();
  if (!seam || seam.direction() !== 'vault') return null;
  const vault = await seam.vault().catch(() => null);
  return vault ? { seam, vault } : null;
}

/** A clip file's bytes, read at once (a file-backed Blob dies with its file). `{gone: true}` when the vault says the
 *  file is missing or damaged, so the caller can drop the row; null when there is no vault to ask right now. */
async function readVaultFile(path) {
  const seam = await vaultSeam();
  const vault = seam ? await seam.vault().catch(() => null) : null;
  if (!vault) return null;
  try {
    return { bytes: await (await vault.read(path)).arrayBuffer() };
  } catch (e) {
    return e?.code === 'not-found' || e?.code === 'damaged' ? { gone: true } : null;
  }
}

/** Remove clip files; a file already gone, or no vault, is not an error. */
async function removeVaultFiles(paths) {
  if (!paths.length) return;
  const seam = await vaultSeam();
  const vault = seam ? await seam.vault().catch(() => null) : null;
  if (!vault) return;
  for (const p of paths) await vault.remove(p).catch(() => {});
}


/**
 * Default on-device budget for synthesized narration.
 *
 * SIZED FOR THE BIGGEST CLIPS, not the smallest. The previous 100 MB was reasoned from "a
 * spoken sentence is typically 10–40 KB of mp3" — true for the seven engines that return
 * compressed audio, and wrong for the two that do not. On-device Kokoro and Gemini hand back
 * raw 24 kHz 16-bit mono, which this repo measures at ~3.8 KB per CHARACTER (the Gemini row of
 * `ENGINE_BYTES_PER_CHAR` before compression), five to twenty times the figure the old budget
 * assumed.
 *
 * WHAT A SENTENCE ACTUALLY COSTS, measured over the 384 narrated sentences in `examples/`:
 * 49 characters at the median, 59 on average, 103 at p90 — so ~190 KB, ~225 KB and ~390 KB of
 * raw audio respectively. A deck of long sentences costs twice a deck of short ones, which is
 * why this is a range and not a figure.
 *
 * So the cache held ~4,000 sentences for most voices and barely 450–550 — under two full decks
 * — for those two. Past that the LRU evicts, and eviction means re-synthesis: free but slow
 * on-device, and BILLED for Gemini. The whole point of persisting a clip is not paying for it
 * twice, and that promise did not hold for exactly the voices whose audio is largest.
 *
 * 400 MB puts them at roughly 1,000–2,200 sentences depending on how long a deck's sentences
 * run — call it four to seven decks — in the same range the compressed engines already
 * enjoyed. It remains well inside a normal origin quota — browsers typically allow an origin a
 * large fraction of free disk — and the LRU still bounds it. The Workspace's Data tab shows
 * what is actually used, so a large ceiling is not a large footprint.
 *
 * Exported so the Workspace surface and the tests read the same number.
 */
export const DEFAULT_BUDGET_BYTES = 400 * 1024 * 1024;

let budgetBytes = DEFAULT_BUDGET_BYTES;
/** Override the LRU budget (Workspace control / tests). Values ≤ 0 are ignored. */
export function setBudgetBytes(n) {
  if (Number.isFinite(n) && n > 0) budgetBytes = n;
  storedBytes = null;
  quotaCapBytes = Infinity;
}
export function getBudgetBytes() {
  return budgetBytes;
}

/**
 * The budget the ORIGIN will actually allow, discovered the only way that never lies: by
 * being refused a write.
 *
 * A budget is a ceiling WE choose; the quota is a ceiling the browser chooses, from a
 * fraction of free disk, and it can be the smaller of the two on a nearly-full machine.
 * When it is, nothing here notices: the store stays under 400 MB so the LRU never runs, every
 * write fails with QuotaExceededError, `putClip` swallows it, and the cache freezes at
 * whatever size it reached — permanently, silently, with the "never pay twice" promise quietly
 * no longer holding. Raising the budget from 100 MB to 400 MB made that trap four times easier
 * to fall into, so it is closed here rather than left as the price of the raise.
 *
 * On a refusal the ceiling drops to 80% of what is stored and the LRU is run against THAT, so
 * the store self-limits to what the device will take. Floored, because a cache of nothing is
 * not a graceful degradation — below the floor the in-memory cache is the honest answer.
 */
let quotaCapBytes = Infinity;
const MIN_BUDGET_BYTES = 16 * 1024 * 1024;
const effectiveBudget = () => Math.min(budgetBytes, quotaCapBytes);

/**
 * Running total of stored bytes, or null when it is not known.
 *
 * `evictToBudget()` used to run `clipStats()` — `meta.getAll()`, a full scan of every row —
 * on EVERY clip write, and clip writes happen unawaited while narration is playing. At the
 * 100 MB budget's ~550-row steady state that was tolerable; at 400 MB's ~2,200 rows it is
 * four times the main-thread work per sentence, on the reading path, in a change whose whole
 * purpose was taking work OFF that path.
 *
 * So the total is carried instead of re-read, and the scan happens only when it must: when
 * the total is unknown, when it says we are over budget, or every `SCAN_EVERY` writes to
 * bound the drift (another tab writing, or an overwrite counted as an addition — see
 * `putClip`, which errs HIGH so the error is always toward evicting sooner).
 */
let storedBytes = null;
let writesSinceScan = 0;
const SCAN_EVERY = 64;

// The recency stamp: monotonic WITHIN THIS TAB, not a bare `Date.now()`.
//
// Warm-ahead writes several clips inside the same millisecond (concurrency 3), so raw
// clock stamps TIE. IndexedDB breaks a tie on an index by primary key, which means the
// LRU walk would evict in ALPHABETICAL key order — i.e. by sentence text — instead of
// oldest-first. Caught by the eviction test: three same-millisecond puts evicted the
// middle one. Clamping to `last + 1` keeps insertion order within a millisecond while
// still tracking wall-clock across sessions (a later session's `Date.now()` always wins).
//
// The counter is per tab, so two tabs writing in the same millisecond can still tie and
// fall back to primary-key order (Copilot review, #1352). That residual is accepted, not
// overlooked: it costs at most a slightly wrong eviction choice between two clips written
// the same millisecond in different tabs, and the fix — a shared counter in the database
// — would put a read-modify-write on the path of every clip write to reorder an LRU that
// is already only a hint. The single-tab case, which is the one warm-ahead actually
// produces, is ordered correctly.
let lastStamp = 0;
function nextStamp() {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CLIPS)) db.createObjectStore(CLIPS, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(META)) {
        const os = db.createObjectStore(META, { keyPath: 'key' });
        // The LRU walk reads this index in ascending `at` order and stops as soon as it
        // is back under budget — it never scans the whole store.
        os.createIndex('at', 'at', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // Another tab holding an older version open would otherwise hang this promise
    // forever, and every await on the playback path with it.
    req.onblocked = () => reject(new Error('IndexedDB blocked by another tab'));
  }).catch((e) => {
    // A rejected open must not be memoized as a permanently-poisoned promise that every
    // later call re-awaits (and re-rejects on). Clear it so a transient failure — a
    // blocked upgrade that later clears — can be retried, then rethrow for THIS caller.
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

function reqAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** One read against a single store — resolves with the request's result. Reads need no
 *  commit barrier, so this is the plain request promise. */
function read(db, store, fn) {
  return reqAsPromise(fn(db.transaction(store, 'readonly').objectStore(store)));
}

/** Run `fn` against a readwrite transaction over both stores, resolving when the
 *  transaction COMMITS — not merely when the last request succeeds — so a caller that
 *  awaits a write and immediately reads back sees its own data. */
function write(db, fn) {
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction([CLIPS, META], 'readwrite');
    } catch (e) {
      reject(e);
      return;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
    try {
      fn(tx.objectStore(CLIPS), tx.objectStore(META));
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* already dead */
      }
      reject(e);
    }
  });
}

/**
 * A stored clip, in the SAME duck-typed blob-like shape voice-model.js's rungs return
 * and Suono's `decode` consumes — `{size, type, arrayBuffer()}`.
 *
 * `arrayBuffer()` hands back a FRESH `slice(0)` on every call, never the stored buffer
 * itself. `decodeAudioData` DETACHES whatever ArrayBuffer it is given (a spec'd side
 * effect), and a cached clip is replayed — the same sentence spoken again, a deck
 * presented twice. Returning one shared reference would decode the first time and throw
 * "Cannot decode detached ArrayBuffer" on every replay. This mirrors, deliberately, the
 * same `.slice(0)` discipline `pcmBlobFromResponse` already applies in voice-model.js.
 */
function blobLike(bytes, type) {
  return { size: bytes.byteLength, type: type || 'audio/mpeg', arrayBuffer: async () => bytes.slice(0) };
}

/**
 * Read a clip by its content-complete cache key. Returns a blob-like, or `null` on a
 * miss / unavailable storage. Touches the entry's `at` so the LRU sees a hit as recent
 * use — fire-and-forget, because a read on the playback path must never wait on a write.
 */
export async function getClip(key) {
  if (!key || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDB();
    const rec = await read(db, CLIPS, (clips) => clips.get(key));
    if (rec?.bytes) {
      touch(key);
      return blobLike(rec.bytes, rec.type);
    }
    // Not in `clips`: its bytes are in the vault if its row says so. Read in BOTH directions: on the way back, a clip
    // not yet moved back still plays.
    const m = await read(db, META, (meta) => meta.get(key));
    if (!m?.vault) return null;
    const got = await readVaultFile(m.vault);
    if (got?.gone) {
      forget(key, m.vault);
      return null;
    }
    if (!got?.bytes?.byteLength) return null;
    touch(key);
    return blobLike(got.bytes, m.type);
  } catch {
    return null;
  }
}

/** Drop a row whose vault file is gone, so `readyKeys` stops promising audio this device cannot play. Only while the
 *  row still names that file and holds no bytes: a write that landed meanwhile is left alone. Best-effort. */
function forget(key, path) {
  openDB()
    .then((db) => dropIfStill(db, key, path))
    .catch(() => {});
}

/** Delete `key`'s row if it still names `path` and holds no bytes of its own. */
function dropIfStill(db, key, path) {
  return write(db, (clips, meta) => {
    const r = meta.get(key);
    r.onsuccess = () => {
      if (r.result?.vault !== path) return;
      const c = clips.get(key);
      c.onsuccess = () => {
        if (c.result?.bytes) return;
        meta.delete(key);
        storedBytes = null;
      };
    };
  });
}

/** Every recency bump still in flight, joined by `__touchesSettled` (a test seam). */
let touchChain = Promise.resolve();

/** Bump an entry's recency. Best-effort and unawaited by `getClip` — a failed touch
 *  only makes the LRU slightly less accurate, which is never worth a stall. */
function touch(key) {
  const done = openDB()
    .then((db) =>
      write(db, (_clips, meta) => {
        const r = meta.get(key);
        r.onsuccess = () => {
          const m = r.result;
          if (m) meta.put({ ...m, at: nextStamp() });
        };
      }),
    )
    .catch(() => {
      /* best-effort */
    });
  touchChain = touchChain.then(() => done);
}

/**
 * Write a clip. `blob` is any blob-like with `.arrayBuffer()` (a real Blob, or the
 * duck-typed shape the rungs return). Resolves `true` when it landed, `false` on any
 * failure — a full or unavailable store degrades to the in-memory cache, silently.
 *
 * Evicts oldest-first afterwards if the store is over budget.
 */
export async function putClip(key, blob) {
  if (!key || !blob || typeof indexedDB === 'undefined') return false;
  try {
    const bytes = await blob.arrayBuffer();
    if (!bytes?.byteLength) return false;
    const db = await openDB();
    const type = blob.type || 'audio/mpeg';
    const target = await writeTarget();
    const store = async () => {
      const at = nextStamp();
      if (target) {
        // The file first, then the row that names it (see THE VAULT above). A row that named another file (the same
        // sentence under another type) gives that file up once this row commits.
        const path = await target.seam.path(key, type);
        await target.vault.write(path, bytes, { kind: 'audio' });
        let old;
        await write(db, (clips, meta) => {
          const r = meta.get(key);
          r.onsuccess = () => {
            old = r.result?.vault;
            meta.put({ key, size: bytes.byteLength, at, type, vault: path });
            clips.delete(key);
          };
        });
        if (old && old !== path) await removeVaultFiles([old]);
        return;
      }
      let old;
      await write(db, (clips, meta) => {
        clips.put({ key, bytes, type });
        // `type` rides in meta so the export's PRE-FLIGHT can tell a compressed clip from an
        // uncompressed one without materializing a byte of audio — see `clipSizes`.
        const r = meta.get(key);
        r.onsuccess = () => {
          old = r.result?.vault;
          meta.put({ key, size: bytes.byteLength, at, type });
        };
      });
      if (old) await removeVaultFiles([old]);
    };
    try {
      await store();
    } catch (e) {
      // The origin quota is below our budget. Drop the ceiling to what this device will
      // actually hold, trim to it, and write once more — rather than returning false forever
      // while the LRU sits idle because we are nominally under budget. See `quotaCapBytes`.
      if (!isQuotaError(e)) throw e;
      const { bytes: have } = await clipStats();
      quotaCapBytes = Math.max(MIN_BUDGET_BYTES, Math.floor(have * 0.8));
      await evictToBudget();
      await store();
    }
    // Counted as an ADDITION even when it overwrites an existing key: knowing the difference
    // would cost a read per write, and the two sizes are near-identical anyway (the key is
    // content-complete, so a re-put is the same sentence in the same voice). The error runs
    // high, which trims early rather than late — the safe direction for a quota.
    if (storedBytes != null) storedBytes += bytes.byteLength;
    writesSinceScan++;
    if (storedBytes == null || storedBytes > effectiveBudget() || writesSinceScan >= SCAN_EVERY) {
      await evictToBudget();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Replace a clip the device ALREADY holds with a smaller copy of the same audio (voice-model.js: a WAV swapped for its Ogg
 * Opus encode). The write happens only if the key is still stored when the transaction runs, checked inside that same
 * transaction: the WAV was stored the moment it arrived, so a reload during the encode loses nothing, and a "clear
 * narration audio" that lands during the encode stays cleared instead of being written back. Resolves true if it replaced.
 */
export async function replaceClip(key, blob) {
  if (!key || !blob || typeof indexedDB === 'undefined') return false;
  try {
    const bytes = await blob.arrayBuffer();
    if (!bytes?.byteLength) return false;
    const db = await openDB();
    let replaced = false;
    let before = 0;
    let old;
    const type = blob.type || 'audio/mpeg';
    const target = await writeTarget();
    // In the vault the new file lands first; the row moves to it only if the key is still stored (checked in the
    // transaction, as before), and the file is removed again if it is not.
    const path = target ? await target.seam.path(key, type) : null;
    if (target) await target.vault.write(path, bytes, { kind: 'audio' });
    await write(db, (clips, meta) => {
      const req = meta.get(key);
      req.onsuccess = () => {
        const row = req.result;
        if (!row) return; // cleared or evicted while the copy was being made: leave it gone
        before = row.size || 0;
        old = row.vault;
        if (path) {
          clips.delete(key);
          meta.put({ key, size: bytes.byteLength, at: row.at ?? nextStamp(), type, vault: path });
        } else {
          clips.put({ key, bytes, type });
          meta.put({ key, size: bytes.byteLength, at: row.at ?? nextStamp(), type });
        }
        replaced = true;
      };
    });
    if (replaced && old && old !== path) await removeVaultFiles([old]);
    if (!replaced && path) await removeVaultFiles([path]);
    if (replaced && storedBytes != null) storedBytes += bytes.byteLength - before;
    return replaced;
  } catch {
    return false;
  }
}

/** A refusal by the STORAGE layer, told apart from an ordinary transaction failure. Named
 *  rather than instance-checked: `DOMException` is not reliably comparable across the jsdom /
 *  fake-indexeddb boundary the tests run on, and the name is the part the spec pins. */
function isQuotaError(e) {
  return e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** `{count, bytes}` across every stored clip — the Data tab's stat line. Reads only the
 *  meta store, so it never materializes a byte of audio. */
export async function clipStats() {
  if (typeof indexedDB === 'undefined') return { count: 0, bytes: 0 };
  try {
    const db = await openDB();
    const rows = (await read(db, META, (meta) => meta.getAll())) || [];
    let bytes = 0;
    for (const m of rows) bytes += m.size || 0;
    // The scan is paid for; bank its answer, so the carried total is re-anchored to the truth
    // every time anything asks for the real figure (the Data tab, an eviction pass).
    storedBytes = bytes;
    writesSinceScan = 0;
    return { count: rows.length, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

/**
 * Which of `keys` are already on this device — as a Set, in ONE request.
 *
 * The readiness the Present rail draws is "which upcoming slides can speak without the
 * network", which is a set-membership question over a deck's worth of sentence keys. Asked
 * naively that is one IndexedDB round trip per sentence — hundreds of them on a long deck,
 * on a surface that must open instantly. `meta` is keyed by the clip key and holds no audio,
 * so `getAllKeys()` answers the whole question with a single read of a few KB and an
 * in-memory intersection.
 *
 * Returns an empty Set when the store is unavailable — readiness then reads as "nothing
 * ready", which is the safe direction: it under-promises rather than claiming audio we
 * cannot produce.
 */
export async function readyKeys(keys) {
  const want = Array.isArray(keys) ? keys : [];
  if (!want.length || typeof indexedDB === 'undefined') return new Set();
  try {
    const db = await openDB();
    const have = new Set((await read(db, META, (meta) => meta.getAllKeys())) || []);
    return new Set(want.filter((k) => have.has(k)));
  } catch {
    return new Set();
  }
}


/**
 * The stored byte size of each of `keys` that is on this device — a Map, in ONE request.
 *
 * The webpage export has to quote what a bake will cost BEFORE it starts one ("212 already
 * prepared · 88 to synthesize · 6.2 MB"), and a number that arrives only after the download
 * is not a choice the author got to make. `meta` already carries every clip's `size` and no
 * audio at all, so the exact total is one `getAll()` of a few KB — no reason to estimate
 * from an average, and no reason to load megabytes of audio to count them.
 *
 * A key that is absent is simply missing from the Map (never a 0 entry), so the caller can
 * tell "no clip" from "an empty clip". Returns an empty Map when the store is unavailable —
 * the same under-promising direction `readyKeys` takes.
 */
export async function clipSizes(keys) {
  const want = new Set(Array.isArray(keys) ? keys : []);
  const out = new Map();
  if (!want.size || typeof indexedDB === 'undefined') return out;
  try {
    const db = await openDB();
    const rows = (await read(db, META, (meta) => meta.getAll())) || [];
    for (const m of rows) if (want.has(m.key)) out.set(m.key, { size: m.size || 0, type: m.type || '' });
    return out;
  } catch {
    return out;
  }
}

/**
 * Mark `keys` as just-used, so the LRU walk reaches them LAST.
 *
 * WHY A BAKE NEEDS THIS. The export's pre-flight counts a sentence as "already prepared — free
 * and instant", and the bake then reads it back some minutes later. In between, every clip the
 * bake SYNTHESIZES goes through `putClip`, which runs `evictToBudget()` on every write — so a
 * long bake can evict the very clips its own quote counted as cached, and then re-synthesize
 * and re-bill them. The panel's promise that "anything synthesized is kept, so a second attempt
 * pays only for what is left" was true only modulo an eviction policy it never mentioned, and
 * the bake could therefore bill MORE than quoted: the one direction a quote must never move
 * (#1462 item 4).
 *
 * Touching the deck's own clips at the start of a bake makes them the most-recently-used
 * entries in the store, so the budget is met by dropping OTHER decks' audio first. It is not a
 * lock — a deck whose own narration exceeds the whole budget still cannot be held, and nothing
 * here pretends otherwise — but it removes the case where a bake evicts its own quote.
 *
 * Touches `meta` only: no audio is read, written or moved.
 */
export async function touchClips(keys) {
  // A SET, not an array: `meta` can hold thousands of rows and the keys are long JSON
  // strings, so `Array.includes` per row is ~1.5M string comparisons on a 300-sentence deck,
  // synchronously, immediately before the bake starts.
  const want = new Set(Array.isArray(keys) ? keys.filter(Boolean) : []);
  if (!want.size || typeof indexedDB === 'undefined') return 0;
  try {
    const db = await openDB();
    let touched = 0;
    // The read and the puts in ONE transaction, and each row spread rather than rebuilt: a row rebuilt from a list of
    // fields drops the ones the list forgot (`vault`, which names the clip's file: the slice 2b checker's blocker), and
    // a row read outside the transaction can be evicted before the put brings it back with no bytes.
    await write(db, (_clips, meta) => {
      const all = meta.getAll();
      all.onsuccess = () => {
        for (const m of all.result || []) {
          if (!want.has(m.key)) continue;
          // One stamp per row, monotonic within the tab — same reason `putClip` uses nextStamp()
          // rather than Date.now(): same-millisecond ties make the LRU walk evict in key order.
          meta.put({ ...m, at: nextStamp() });
          touched++;
        }
      };
    });
    return touched;
  } catch {
    return 0;
  }
}

/** Drop every stored clip (the Data tab's "clear" action, Delete everything): the rows, then every file in the vault's
 *  narration folder, whether or not a row names it (a write that died between its file and its row leaves one). */
export async function clearClips() {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDB();
    await write(db, (clips, meta) => {
      clips.clear();
      meta.clear();
    });
    storedBytes = 0;
    writesSinceScan = 0;
  } catch {
    /* nothing to clear / no storage */
    storedBytes = null;
  }
  try {
    const seam = await vaultSeam();
    const vault = seam ? await seam.vault().catch(() => null) : null;
    if (vault) await removeVaultFiles((await vault.list(seam.dir)).map((e) => e.path));
  } catch {
    /* no vault folder to clear */
  }
}

/** @typedef {{key: string, size: number, at: number, type: string}} ClipRow */

/** Every kept clip, newest first, for the Library's Audio section: `{key, size, at, type}`. Reads `meta` only, so it
 *  never materializes a byte of audio. Empty where the store is unavailable.
 *  @returns {Promise<ClipRow[]>} */
export async function listClips() {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openDB();
    const rows = (await read(db, META, (meta) => meta.getAll())) || [];
    return rows.map((m) => ({ key: m.key, size: m.size || 0, at: m.at || 0, type: m.type || 'audio/mpeg' })).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/** Delete one clip (the Library's Delete): its row, then its vault file. Resolves whether a row was there. */
export async function deleteClip(key) {
  if (!key || typeof indexedDB === 'undefined') return false;
  try {
    const db = await openDB();
    let file;
    let had = false;
    let size = 0;
    await write(db, (clips, meta) => {
      const r = meta.get(key);
      r.onsuccess = () => {
        if (!r.result) return;
        had = true;
        size = r.result.size || 0;
        file = r.result.vault;
        clips.delete(key);
        meta.delete(key);
      };
    });
    if (file) await removeVaultFiles([file]);
    if (had && storedBytes != null) storedBytes = Math.max(0, storedBytes - size);
    return had;
  } catch {
    return false;
  }
}

// Eviction runs one at a time, GLOBALLY. Each pass reads the total, computes how far over
// budget it is, and deletes that much — so two passes racing each other both measure the SAME
// rows and each deletes the full overage independently. The warm window makes that the normal
// case, not a corner: up to six writers (WARM_CONCURRENCY plus Suono's run concurrency) route
// unawaited putClip calls through here. Measured with a 1000-byte budget at exactly budget:
// three concurrent 100-byte puts left 400 bytes, six left ZERO — the cache emptying itself
// precisely when it is full, which is when it is finally earning its keep (red team, #1352).
// Serializing makes every pass read a total that already reflects the one before it.
let evictChain = Promise.resolve();
function evictToBudget() {
  evictChain = evictChain.then(evictOnce, evictOnce);
  return evictChain;
}

/**
 * LRU trim: while the store is over budget, delete the least-recently-used entry.
 *
 * Walks the `at` index with a cursor in ascending order and stops the moment the running
 * total is back under budget — so a store that is barely over pays for one delete, not a
 * full scan. Best-effort; a failure here only means the store stays temporarily large.
 */
async function evictOnce() {
  try {
    const { bytes } = await clipStats();
    if (bytes <= effectiveBudget()) return;
    let over = bytes - effectiveBudget();
    let freed = 0;
    const files = [];
    const db = await openDB();
    await write(db, (clips, meta) => {
      const cursorReq = meta.index('at').openCursor();
      cursorReq.onsuccess = () => {
        const cur = cursorReq.result;
        if (!cur || over <= 0) return;
        const m = cur.value;
        clips.delete(m.key);
        meta.delete(m.key);
        if (m.vault) files.push(m.vault);
        over -= m.size || 0;
        freed += m.size || 0;
        cur.continue();
      };
    });
    // The rows first, then their files: a tab that dies in between leaves files no row names, never a row without
    // its file. (In the vault, a remove leaves a tombstone; see the as-built note on what that costs.)
    await removeVaultFiles(files);
    // Kept in step with what was deleted, rather than invalidated. Invalidating would force
    // the next write to re-scan — and a store AT capacity is exactly where every write is,
    // so that would reinstate the per-write full scan in the one state it is worst in.
    if (storedBytes != null) storedBytes = Math.max(0, storedBytes - freed);
  } catch {
    // The total can no longer be trusted: the deletes may have partly applied.
    storedBytes = null;
  }
}

/** Test seam: drop the memoized connection so a fresh fake-indexedDB can be installed. */
export function __resetForTests() {
  dbPromise = null;
  seamOverride = null;
  seamP = null;
  budgetBytes = DEFAULT_BUDGET_BYTES;
  evictChain = Promise.resolve();
  touchChain = Promise.resolve();
  storedBytes = null;
  writesSinceScan = 0;
  quotaCapBytes = Infinity;
}

// ── THE MOVE (storage slice 2b) ────────────────────────────────────────────────────────────────────────────────
// Run at boot by narration-vault-move.ts `settleNarrationStorage`, under the media move's lock. Per clip, never the whole
// cache at once (it can be 400 MB): read one `clips` row, write it to the vault, READ IT BACK and hash what was stored
// (the entry's own sha256 is computed from the input, so it proves nothing: slice 2's red-team finding), then, in one
// transaction that rereads both rows, point `meta` at the file and drop the `clips` row. A clip that changed meanwhile
// (replaced, evicted, cleared) is left alone, and the file is removed unless a row now names it. Rerunning is safe at
// every step, so there is no "done" flag to lose.

/** How many clips still hold their bytes in `clips`: the move's work. 0 when there is none, or no store. */
export async function clipsToMove() {
  if (typeof indexedDB === 'undefined') return 0;
  try {
    const db = await openDB();
    return (await read(db, CLIPS, (clips) => clips.count())) || 0;
  } catch {
    return 0;
  }
}

/** Point `key`'s row at `path` and drop its bytes, unless the clip changed since `want` was read. */
async function swapIn(db, key, want, path) {
  let outcome = 'changed';
  await write(db, (clips, meta) => {
    const c = clips.get(key);
    c.onsuccess = () => {
      const m = meta.get(key);
      m.onsuccess = () => decide(m.result, c.result);
    };
    const decide = (row, rec) => {
      if (row?.vault === path && !rec?.bytes) {
        outcome = 'already';
        return;
      }
      if (!row || !rec?.bytes || rec.bytes.byteLength !== want.size || (rec.type || 'audio/mpeg') !== want.type) {
        // Not ours any more. Keep the file only if this row now names it.
        if (row?.vault === path) outcome = 'already';
        return;
      }
      meta.put({ ...row, size: want.size, type: want.type, vault: path });
      clips.delete(key);
      outcome = 'swapped';
    };
  });
  return outcome;
}

/** Move every clip still in `clips` into the vault. `{moved, failed, stopped?}`; a failed clip keeps its bytes and
 *  still plays, and the next start tries again.
 *  @returns {Promise<{moved: number, failed: number, stopped?: 'no-vault'}>} */
export async function moveClipsIntoVault(seam) {
  /** @type {{moved: number, failed: number, stopped?: 'no-vault'}} */
  const report = { moved: 0, failed: 0 };
  if (typeof indexedDB === 'undefined') return report;
  const vault = seam ? await seam.vault().catch(() => null) : null;
  if (!vault) {
    report.stopped = 'no-vault';
    return report;
  }
  const db = await openDB();
  const keys = (await read(db, CLIPS, (clips) => clips.getAllKeys())) || [];
  for (const key of keys) {
    let path = null;
    try {
      const rec = await read(db, CLIPS, (clips) => clips.get(key));
      if (!rec?.bytes) continue;
      const type = rec.type || 'audio/mpeg';
      const bytes = new Uint8Array(rec.bytes);
      const want = { size: bytes.byteLength, type, sha: await seam.sha256(bytes) };
      path = await seam.path(key, type);
      await vault.write(path, rec.bytes, { kind: 'audio' });
      const stored = new Uint8Array(await (await vault.read(path)).arrayBuffer());
      if (stored.byteLength !== want.size || (await seam.sha256(stored)) !== want.sha) throw new Error('the vault stored different bytes');
      const outcome = await swapIn(db, key, want, path);
      if (outcome === 'swapped') report.moved++;
      else if (outcome === 'changed') await vault.remove(path).catch(() => {});
    } catch {
      // The clip keeps its bytes in `clips` and still plays. Its file goes, unless a row names it.
      report.failed++;
      if (path) {
        const named = await read(db, META, (meta) => meta.get(key)).catch(() => null);
        if (named?.vault !== path) await vault.remove(path).catch(() => {});
      }
    }
  }
  storedBytes = null;
  return report;
}

/**
 * THE MOVE-BACK, the undo path (`NARRATION_DIRECTION = 'rows'`). Every row that names a vault file and holds no bytes
 * gets them back, checked against the row's size and the SHA-256 the vault recorded; the `clips` row is written in the
 * same transaction that drops `meta.vault`, and only then is the file removed. A tab that dies in between leaves a file
 * no row names, never a row without bytes. A file that cannot be read or does not check out stays, and its row keeps
 * naming it (it still plays through `getClip`'s vault branch). Rerunning is safe.
 * A row whose file is gone has nothing to move back: it is dropped and counted in `dropped`, not `failed`.
 * @returns {Promise<{movedBack: number, failed: number, dropped: number, stopped?: 'no-vault'}>}
 */
export async function moveClipsOutOfVault(seam) {
  /** @type {{movedBack: number, failed: number, dropped: number, stopped?: 'no-vault'}} */
  const report = { movedBack: 0, failed: 0, dropped: 0 };
  if (typeof indexedDB === 'undefined') return report;
  const vault = seam ? await seam.vault().catch(() => null) : null;
  if (!vault) {
    report.stopped = 'no-vault';
    return report;
  }
  const db = await openDB();
  const rows = ((await read(db, META, (meta) => meta.getAll())) || []).filter((m) => typeof m.vault === 'string');
  if (!rows.length) return report;
  const entries = new Map((await vault.list(seam.dir).catch(() => [])).map((e) => [e.path, e]));
  for (const row of rows) {
    const path = row.vault;
    try {
      const entry = entries.get(path);
      let buf;
      try {
        buf = await (await vault.read(path)).arrayBuffer();
      } catch (e) {
        // The file is gone (a race that ended in a cache miss, or the browser evicted it): its bytes are nowhere to move
        // back, so drop the row as `getClip` would, and do not count it as left behind (the checker's finding).
        if (e?.code !== 'not-found' && e?.code !== 'damaged') throw e;
        await dropIfStill(db, row.key, path);
        report.dropped++;
        continue;
      }
      if (!entry || buf.byteLength !== row.size || (await seam.sha256(new Uint8Array(buf))) !== entry.sha256) throw new Error('the vault file does not match its row');
      let back = false;
      await write(db, (clips, meta) => {
        const m = meta.get(row.key);
        m.onsuccess = () => {
          const cur = m.result;
          // Gone, rewritten, or already moved back by another tab: not ours to touch.
          if (!cur || cur.vault !== path) return;
          const { vault: _v, ...rest } = cur;
          clips.put({ key: row.key, bytes: buf, type: cur.type || 'audio/mpeg' });
          meta.put(rest);
          back = true;
        };
      });
      if (!back) continue;
      await vault.remove(path).catch(() => {});
      report.movedBack++;
    } catch {
      report.failed++;
    }
  }
  storedBytes = null;
  return report;
}

/** Test seam: the vault seam this store writes through (`seamOver(() => vault)` from narration-vault.ts), or null for
 *  no vault. `__resetForTests` sets null, so a test that wants the vault says so. */
export function __setVaultSeamForTests(seam) {
  seamOverride = seam;
}

/** Test seam: resolve once every queued eviction has run. Eviction is deliberately fired
 *  unawaited from `putClip` (a write must not wait on a trim), so a test that asserts on the
 *  post-eviction store has to join the chain rather than guess at a timeout. */
export function __evictionsSettled() {
  return evictChain;
}

/** Test seam: resolve once every recency bump `getClip` fired has committed. `touch` is unawaited by design (a read
 *  on the playback path must never wait on a write), so a test that depends on the bump joins this chain. */
export function __touchesSettled() {
  return touchChain;
}
