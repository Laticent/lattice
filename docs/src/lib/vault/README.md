# Vault

**One storage interface for every kind of Studio data, shaped like a folder.**

Design: `engineering/decisions/2026-11-22-local-first-drive-storage.md` §6.2 and §6.4. Slice 1, as built:
`engineering/decisions/2026-11-22-vault-slice-1-as-built.md`; slice 2: `2026-11-27-vault-slice-2-as-built.md`.
**The first caller was Library photos and videos** (`docs/src/components/studio/media-vault.ts`): their bytes
live here, and their metadata stays in the Workbench `assets` store. Slice 3 moves decks in.

## The interface

```ts
const vault = await openBrowserVault();              // or openMemoryVault() in a test
await vault.write('Decks/Q3 review.md', text);       // → Entry { path, id, kind, bytes, sha256, mtime, revision }
const blob = await vault.read('Decks/Q3 review.md'); // a file-backed Blob in the browser
await vault.list('Decks', { recursive: true });
await vault.move('Decks/Q3 review.md', 'Decks/Q3 final.md'); // keeps the id
await vault.remove('Decks/Q3 final.md');             // leaves a tombstone, so sync can carry the delete
const off = vault.watch((changes) => {});            // this tab's changes and other tabs'
```

| Call | Does |
|---|---|
| `write(path, data, { kind?, baseRevision? })` | Stores the bytes and returns the entry. Rewriting identical bytes is a no-op. `baseRevision` refuses the write (`conflict`) unless the path is at that revision; `0` means it must not exist |
| `read(path)` | The bytes. `not-found` for a missing or removed path, `damaged` for one whose bytes do not match its record (the startup scan, or under `scan: 'later'` the read itself, hashed them). In the browser the Blob is file-backed and read lazily: read or copy it before the path changes, because the old bytes are freed then |
| `list(dir, { recursive?, tombstones? })` | Files directly in `dir` (or beneath it), sorted by path. `''` is the root |
| `move(from, to)` | Keeps the id; leaves a tombstone at `from`; refuses (`exists`) when `to` is a live file |
| `remove(path)` | A tombstone, not a delete |
| `watch(fn)` | Every change, with `origin: 'local'` or `'remote'` (another tab, over a BroadcastChannel) |

`openBrowserVault()` and `openMemoryVault()` return a `VaultHandle`, which adds what the sync engine and
tests need: `recovery` (the last scan's report), `recover()`, `journal(afterSeq)`, `trimJournal(seq)`,
`deviceId()`, `nextSeq()`, `settled()` and `close()`.

**Paths** have one spelling (`normalizePath`): `/`-separated, no leading or trailing slash, NFC, and only
names every desktop file system can hold: no empty, `.` or `..` segment, no control character or
`\<>:"|?*`, no Windows reserved name (`NUL.md`), and no segment ending in a dot or a space. Two paths that
differ only in case are NOT refused yet; the desktop host (slice 10) owns that rule. **Text** (the content
of a `.md`, `.markdown`, `.txt`, `.css`, `.json`, `.csv`, `.tsv` or `.yaml` path, as a string or as bytes)
is stored with LF line endings and no BOM through `normalizeSourceText`, because the vault is a markdown
ingest (`engineering/decisions/2026-08-04-line-endings-lf-boundaries.md`). Every other path is stored as
given, so a string and its bytes always make the same blob.

## How it is built

| File | What it is |
|---|---|
| `types.ts` | The interface, entries, journal records, `VaultError` |
| `backing.ts` | What a host supplies: a `BlobStore` and an `IndexStore`; the lock shape |
| `core.ts` | Every rule above storage: ids, revisions, tombstones, the journal, the change feed, the startup scan |
| `memory.ts` | The memory backing |
| `idb-index.ts` | The browser index: IndexedDB `lattice-vault` (`entries`, `journal`, `meta`) |
| `browser.ts` | The browser backing: OPFS blobs, the worker client, `openBrowserVault()` and which blob store it keeps |
| `idb-blobs.ts` | The blob store where OPFS is refused: IndexedDB `lattice-vault-blobs`, a Blob or an ArrayBuffer per blob |
| `opfs.worker.ts` · `opfs-write.ts` | The dedicated worker every browser write goes through, and its write core |
| `shared.ts` | `sharedVault()`: the one vault a tab opens, for every caller (the Studio's `studioVault` re-exports it) |
| `desktop-seam.js` | The desktop host's typed seam (slice 10). Returns null until #2354 lands |

**Bytes are content-addressed.** A blob is stored under its own SHA-256 (`blobs/<2 hex>/<sha256>` in OPFS)
and never changes after it is written. A write stores the blob first and then commits the index record and
its journal line in one transaction. A crash in between leaves an orphan blob and the old record intact; a
torn write can only tear a blob no committed record names. The **startup scan** hashes the blob of every
path journaled since it last ran, compares it with the last journaled sha256, marks a mismatch `damaged`,
and deletes orphans. Two paths with the same bytes share one blob, which is freed when neither names it.
Under `scan: 'later'` (the shared vault, `shared.ts`, #3644) the vault opens without the scan and runs it `scanAfterMs` later, when
the browser is idle; until then a read hashes its own bytes first, so no read returns bytes nothing has
checked (`core.ts`, A LATER SCAN). A blob whose read throws is not marked damaged: the report lists its path
under `unreadable`, and the scan stops just before the first journal record that names it or its bytes, so the next scan
checks it, and every record after it, again; a file that never reads holds that tail back until it reads or is
removed. When a scan finds bytes it trusted now torn, it settles every path that names them before it moves on.
`trimJournal` never trims past what a scan has checked.

**Locks.** Writers hold `lattice-vault` shared from blob to commit; the scan's marking and orphan sweep, and the
blob sweep, hold it exclusive, so none mistakes an uncommitted blob for an orphan. The scan hashes without
it. That makes a write that never settles dangerous (it would wedge every tab), so the worker client fails every pending and later call once the
worker errors or is closed. `nextSeq()` runs under its own Web Lock, so two tabs never get the same seq for
a `<device-id>-<seq>` update file (§6.4). The browser index increments atomically anyway; the lock is for a
backing that reads, yields and writes, as the desktop's JSON index will.

**The journal's `baseRevision`** is the revision of the live file a change replaced: the file at `path`
for a write or a remove (0 when there was none, even if a tombstone sits there), the file at `from` for a
move. It is what `write`'s `baseRevision` option is checked against.

**`.lattice/backups/` never syncs.** The move into the vault keeps its one workspace backup there (slice 2).
It holds a copy of every deck and photo, so sync (slice 6) must leave that folder on the device.

**Decks (slice 3).** Each deck is `Decks/<id>.md` (the readable copy) plus `.lattice/decks/<id>/`: `base-<sha256>.yjs`,
`updates/<device>-<seq>.yjsu` (at most one a minute per tab), `pending/<device>-<slot>.yjsu` and `head.json` (the
stamp). **`pending/` never syncs**: it is one tab's edits since its last update file, rewritten on every save, and
it becomes an update file when the slot's next holder opens. Layout and save order: `deck-vault.ts`; the Yjs rules:
`deck-doc.ts`; as built: `engineering/decisions/2026-11-28-vault-slice-3-as-built.md`. A deck's file is rewritten in
place on every save, so a file-backed read of `Decks/*.md` must be read at once, never held.

**Narration audio (slice 2b).** Each clip is `Library/Audio/<sha256 of its cache key>.<ext>`; its index (key, size,
recency, type, and the path) stays in IndexedDB `lattice-narration`. It is a cache: every eviction is a `remove`, so it
is the vault's busiest writer of tombstones and journal lines, and nothing trims either until sync does. As built:
`engineering/decisions/2026-11-30-vault-slice-2b-as-built.md`.

**A file-backed read dies with its file**, which today means a delete (a photo is never rewritten in place).
Sync's remote overwrites (slice 6) reopen the question of a read grace window.

**The device id** lives in the index's `meta` store, never in a file, so a backup built from `list` and
`read` cannot carry it, and a restore on another device gets that device's own id.

**Write paths.** The worker uses `createSyncAccessHandle` where the engine has it and `createWritable`
otherwise, and counts which. `docs/e2e/vault.spec.ts` proves Chromium, Linux WebKit and Gecko all take
the sync-access-handle path, and `PROBE=vault` on the iOS Simulator (`docs/scripts/ios-safari/vault-probe.js`)
proves Mobile Safari 26.5 does too, on iPhone and iPad, with every file read back after a real reload.

**No OPFS: IndexedDB blobs** (slice 2, D1 option B). WebKit refuses OPFS in an ephemeral session
(`getDirectory()` throws UnknownError in Playwright's default WebKit context; IndexedDB still works), and a
private window may too. There `openBrowserVault()` keeps its bytes in IndexedDB `lattice-vault-blobs`
(`idb-blobs.ts`): a Blob per blob, or an ArrayBuffer once the engine refuses a Blob, as a Safari private window
does. The vault records which store it chose (`blobBacking` in `meta`) and keeps it: a vault that chose OPFS
and finds it refused throws `VaultError('unavailable')` rather than open on empty blobs, which the startup scan
would read as every file damaged. `unavailable` otherwise means no IndexedDB at all.

## Tests

`vault.test.ts` runs the contract over five backings (memory; memory blobs with the IndexedDB index; IndexedDB
blobs with the IndexedDB index; OPFS blobs through each write path with the IndexedDB index), then the blob
store's Blob refusal and the recorded choice, then the crash window, the locks, the worker
client and a seeded model test. `docs/e2e/vault.spec.ts` drives `/proto/vault/` on `desktop`, `webkit-phone` and `gecko`.

## Fake Drive

`fake-drive.test-helper.ts` is a Google Drive v3 server in memory, for sync's tests (slice 6's proof, design §6.3 and
§10). Nothing reaches Google, and no real credential exists: a token is a string the fake issued.

```ts
const drive = fakeDrive();                      // its clock starts at 2026-01-01 and moves only on drive.advance(ms)
const token = drive.token();                    // account 'me'; drive.token('other') for a second account
const a = drive.device('a');                    // a.fetch(url, init): a fetch for unit tests
await drive.device('b').route(browserContext);  // Playwright: two contexts are two devices on one account
a.offline = true;                               // this device's requests fail at the network
drive.fault({ path: '/upload/', status: 429, retryAfter: 7 });   // scripted, never random
drive.fault({ network: 'after' });              // the work is done and the reply is lost
drive.web().update(id, 'edited in Drive');      // the user, in Drive's own UI: not app-made, not counted
drive.units((c) => c.device === 'a');           // quota units spent (§6.3)
drive.setProfile('me', { displayName: 'Ada', photoLink: 'https://lh3.googleusercontent.com/a/x' }); // about.get's user
```

**What it answers:** `about.get` (needs `fields`, as Drive does), `files.create` (metadata, `media`, `multipart`,
`resumable` with 308 and `Range`; a finished session answers a status query with the file, so a client whose last
reply was lost learns the upload landed), `files.get` (metadata and `alt=media`; `root` is My Drive), `files.update` (metadata with
`addParents`/`removeParents`, and content), `files.delete`, `files.list` with `pageSize` and `orderBy`,
`files.generateIds` (a create with a used id is a 409), `revisions.list` and `revisions.get`, and
`changes.getStartPageToken` and `changes.list` (one entry per file at its latest state, paged).

**Rules it keeps, because sync can get them wrong:** a refused request changes nothing (no content, no name, no
change in the feed); a response carries only the default fields unless `fields` asks (so a missing `headRevisionId`
shows); `drive.file` sees only files the app made or the Picker opened to it; a file has one parent (`cannotAddParent`
for a second, so a move without `removeParents` fails as it does on Drive), and no folder goes under itself or under
a file; trashing a folder, or moving it into the trash, lists and trashes what is under it; `parents` in an update
body is `fieldNotWritable`; an `appProperties` key and value over 124 bytes is refused; a folder or a Google-native
document has no bytes (`fileNotDownloadable`); an upload past the account's quota is `storageQuotaExceeded`, and one
that sends more bytes than it declared is refused; an expired or revoked token is a 401. The same account editing in
Drive's own UI is still `me`: an outside edit shows as a revision the engine did not write, never as another user. A search clause it does not model is a 400 naming the clause, never a silent wrong
answer, so a test that needs more extends `parseQuery`.

**Quota units.** Write 50, list and changes 100, metadata 5 and download 200 are Google's numbers as §6.3 quotes them.
`about`, `startPageToken` and `generateIds` (5) and resumable chunks (0) are assumed until slice 0 measures them;
`fakeDrive({ units })` takes measured ones. Every call that arrives is charged, a refused one included; a request
dropped before it lands (`network: 'before'`) costs nothing.

**Where it is simpler than Drive** (each a fidelity gap a passing test does not cover):

- Revisions are never pruned (Drive drops ones not kept forever after 30 days or 100 revisions), and upload sessions
  never expire.
- Rate limits are scripted with `fault`; nothing enforces Google's per-minute quotas.
- An upload into a trashed folder is allowed and inherits the trash; a folder opened to the app does not open what is
  under it. Both are unconfirmed facts (design §12), to be settled by slice 0.
- A wrong name in `fields` returns nothing for it, where Drive refuses the request.
- The 409 reason for a reused generated id (`duplicate`), and the 400 for a folder moved under itself, are assumed.
- A resumable chunk need not be a multiple of 256 KiB, as Drive requires of every chunk but the last.
- A Google-native document cannot be exported (`files.export` is not served); sync never needs to.

**Playwright answers the CORS preflight itself** on all three engines (measured 2026-11-30), so the fake serves no
`OPTIONS`; the fake's own CORS headers on each reply are what let a page read `Location`, `Range` and `Retry-After`.

**Playwright's WebKit, measured 2026-11-30** (the transport, not Safari): a route gets no body for a `Blob` or `File`
request, and it cannot fulfill any 3xx. The fake refuses a bodiless upload with a 400 (`fakeDriveTransport`) instead
of storing zero bytes, turns a 308 into a failed request instead of a hang, and lists both in
`drive.transportErrors`. On `webkit-phone`, send bytes, not a Blob, and expect no resumable chunk to reach the page.
`docs/e2e/fake-drive.spec.ts` pins both gaps, so a Playwright upgrade that closes one turns that test red.

**Tests.** `fake-drive.test.ts` holds the contract and a seeded model test over 24 seeds (each in its test's name):
80 random steps of app writes, file and folder moves, folder trash, and the user's own edits, deletes and Picker
grants, with a replica that polls the changes feed after every step and must match the server each time.
`docs/e2e/fake-drive.spec.ts` runs the Playwright transport on `desktop`, `webkit-phone` and `gecko` (and `mobile`):
readable `Retry-After`, `Location` and `Range`, binary bodies both ways, two devices, and one offline.
