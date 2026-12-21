// The Workbench library's IndexedDB CONNECTION — the database, its schema, and the
// two primitives every store module on top of it needs.
//
// WHY THIS IS ITS OWN FILE. It used to live in `asset-store.js`, and `asset-history.js`
// imported `openDB` / `reqAsPromise` / `HISTORY_STORE` from there. That was fine while
// the dependency ran one way. It stopped being fine when `putAsset` and `deleteAsset`
// took on history themselves (see asset-store.js): the store needs the history module
// and the history module needed the store, which is a cycle. ESM would have tolerated
// it — both uses are at call time, not at module-evaluation time — but a cycle between
// two modules that persist the same user data is the wrong thing to rely on a bundler's
// good behavior for. Splitting the connection out gives a plain DAG instead:
//
//     asset-db.js  ←  asset-history.js  ←  asset-store.js
//            ↖________________________________/
//
// ONE DATABASE MEANS ONE UPGRADE HANDLER, and that is the reason this cut is here
// rather than anywhere else. Every store the database will ever hold is created in the
// single `onupgradeneeded` below, even though each consumer reads only its own — a
// second module calling `indexedDB.open` with its own version is how you get a
// VersionError on whichever tab opened first. Keeping the handler in the connection
// module makes that structural: neither consumer *can* open its own.

const DB_NAME = 'lattice-workbench';
// v2 adds `assetHistory` (asset-history.js). v3 renames the saved-palette kind `theme` to `palette`
// in every stored record and history snapshot (`upgradeAssetKind`, below).
const DB_VERSION = 3;
export const ASSET_STORE = 'assets';
export const HISTORY_STORE = 'assetHistory';

// Memoized at module scope: every consumer awaits the SAME open. The upgrade test
// (asset-store-upgrade.test.ts) dynamic-imports its modules for exactly this reason —
// it has to seed a v1 database before this promise is created.
let dbPromise = null;
export function openDB() {
  if (dbPromise) return dbPromise;
  let blocked = false;
  const p = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable (private mode?)'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    // Guards, not an `if (oldVersion < N)` ladder: a browser that never saw v1
    // runs this once with both stores missing, and one upgrading from v1 runs it
    // with `assets` already present. Both paths must land on the same schema.
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ASSET_STORE)) {
        const os = db.createObjectStore(ASSET_STORE, { keyPath: 'id' });
        os.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        const os = db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
        os.createIndex('assetId', 'assetId', { unique: false });
      }
      // v3: a palette saved before the vocabulary rename says `kind: 'theme'`. Rewrite it, and every history
      // snapshot of one, once, inside the upgrade transaction. A fresh database has nothing to rewrite.
      if (event.oldVersion > 0 && event.oldVersion < 3) {
        const tx = req.transaction;
        rewriteEach(tx.objectStore(ASSET_STORE), (row) => (row?.kind === LEGACY_PALETTE_KIND ? upgradeAssetKind(row) : null));
        rewriteEach(tx.objectStore(HISTORY_STORE), (row) => (row?.snapshot?.kind === LEGACY_PALETTE_KIND ? { ...row, snapshot: upgradeAssetKind(row.snapshot) } : null));
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // The open was given up while another tab held the old version: this late connection is nobody's.
      if (blocked) {
        db.close();
        return;
      }
      // A newer tab upgrading the schema, or the browser dropping the connection (a known WebKit failure): let go,
      // so that tab's upgrade is not blocked by this one, and the next call here opens afresh (as chat-store.ts does).
      db.onversionchange = () => {
        db.close();
        if (dbPromise === p) dbPromise = null;
      };
      db.onclose = () => {
        if (dbPromise === p) dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    // Another tab still has the older version open (a tab from before the v3 upgrade has no `onversionchange` to let
    // go), so the upgrade cannot run. Fail this open rather than hang every Library call; the next call tries again.
    req.onblocked = () => {
      blocked = true;
      if (dbPromise === p) dbPromise = null;
      reject(new Error('asset database blocked: another Lattice tab has the Library open on an older version. Close it, then try again.'));
    };
  });
  dbPromise = p;
  return p;
}

/** The kind a saved palette had before the vocabulary rename. Read only to convert it; never written. */
export const LEGACY_PALETTE_KIND = 'theme';

/** A record with the old palette kind, as the current one; any other record, unchanged (the same object). */
export function upgradeAssetKind(record) {
  return record && record.kind === LEGACY_PALETTE_KIND ? { ...record, kind: 'palette' } : record;
}

/** Walk a store with a cursor and put back each row `fix` returns; a `null` from `fix` leaves the row alone. */
function rewriteEach(store, fix) {
  const cursorReq = store.openCursor();
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (!cursor) return;
    const next = fix(cursor.value);
    if (next) cursor.update(next);
    cursor.continue();
  };
}

export function reqAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
