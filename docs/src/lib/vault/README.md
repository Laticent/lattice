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
await vault.remove('Decks/Q3 final.md');             // a tombstone in the Trash: sync carries the delete, the bytes stay 7 days
await vault.restore('Decks/Q3 final.md');            // back from the Trash: a new revision, same id and bytes
const off = vault.watch((changes) => {});            // this tab's changes and other tabs'
```

| Call | Does |
|---|---|
| `write(path, data, { kind?, baseRevision? })` | Stores the bytes and returns the entry. Rewriting identical bytes is a no-op. `baseRevision` refuses the write (`conflict`) unless the path is at that revision; `0` means it must not exist |
| `read(path)` | The bytes. `not-found` for a missing or removed path, `damaged` for one whose bytes do not match its record (the startup scan, or under `scan: 'later'` the read itself, hashed them). In the browser the Blob is file-backed and read lazily: read or copy it before the path changes, because the old bytes are freed then |
| `list(dir, { recursive?, tombstones? })` | Files directly in `dir` (or beneath it), sorted by path. `''` is the root |
| `move(from, to)` | Keeps the id; leaves a tombstone at `from`; refuses (`exists`) when `to` is a live file |
| `remove(path, { trash? })` | A tombstone, not a delete. It holds the bytes for 7 days (the Trash) unless `trash: false`, which erases them now |
| `restore(path)` | Brings a file in the Trash back (§The Trash). `exists` when a live file is there, `not-found` when nothing is in the Trash at `path`, `damaged` when its bytes are gone |
| `watch(fn)` | Every change, with `origin: 'local'` or `'remote'` (another tab, over a BroadcastChannel) |

`openBrowserVault()` and `openMemoryVault()` return a `VaultHandle`, which adds what the sync engine and
tests need: `recovery` (the last scan's report), `recover()`, `purge({ before })`, `journal(afterSeq)`, `trimJournal(seq)`,
`deviceId()`, `nextSeq()`, `settled()` and `close()`.

**Paths** have one spelling (`normalizePath`): `/`-separated, no leading or trailing slash, NFC, and only
names every desktop file system can hold: no empty, `.` or `..` segment, no control character or
`\<>:"|?*`, no Windows reserved name (`NUL.md`), and no segment ending in a dot or a space. Two paths that
differ only in case are NOT refused yet; the desktop host (slice 10) owns that rule. **Text** (the content
of a `.md`, `.markdown`, `.txt`, `.css`, `.json`, `.csv`, `.tsv` or `.yaml` path, as a string or as bytes)
is stored with LF line endings and no BOM through `normalizeSourceText`, because the vault is a markdown
ingest (`engineering/decisions/2026-08-04-line-endings-lf-boundaries.md`). Every other path is stored as
given, so a string and its bytes always make the same blob.

## The Trash

**A deleted file keeps its bytes for 7 days** (owner, 2026-12-14, the command center: "7 days"), so a deck or photo
deleted by mistake can come back. The Trash list in the Studio is a later slice; this is the storage under it.

- **A remove holds.** `remove` leaves a tombstone with `purgeAt` = the delete's time + `TRASH_GRACE_MS`, and the
  tombstone still names its blob. `refs` counts it, so neither the blob sweep nor the startup scan's orphan sweep frees
  those bytes. `list(dir, { tombstones: true })` shows `purgeAt` on each tombstone in the Trash.
- **`restore(path)`** brings it back at the same path, with its old id and bytes, as a new revision. It is journaled as a
  `write` with `baseRevision` 0 (no live file was replaced) and heard as a `write`, so sync and every tab treat it as a
  file that appeared. It hashes the bytes first and refuses (`damaged`) rather than bring back a file it cannot read, and
  it never overwrites: a live file at the path is `exists`. A move's tombstone was never deleted, and a purged one holds
  nothing, so both are `not-found`.
- **A purge** drops `purgeAt` from each due tombstone, oldest first, and frees each blob nothing else holds. The
  tombstone stays, as every tombstone did before the Trash, so sync can still carry the delete. It runs under the
  exclusive vault lock, so two tabs sweeping at once purge each tombstone once and never race a write or a restore. The
  vault sweeps at open (after the startup scan; under `scan: 'later'`, after that scan), every `purgeEveryMs` when idle
  (the Studio's shared vault: hourly), and on `purge()`. `purge({ before: Infinity })` empties the Trash.
- **The Trash is read from the entries store**, filtered to records with a `purgeAt` (`dueInTrash`, `backing.ts`), not
  from an IndexedDB index. An index needs a database version bump, which fails every tab still open on the release
  before it (`VersionError` on its next reopen) and which no revert can undo. The sweep runs at open and hourly, under
  the exclusive lock, over one small record per path.
- **Quota pressure.** A vault write or remove that storage refuses with `QuotaExceededError` purges the oldest
  tombstones, the bytes it needs but at least 1 MiB (`ROOM_FLOOR_BYTES`), twice that each round, and tries again.
  The floor is measured: Chromium's OPFS writes reserve quota in chunks, so a 1 KB write was refused with 600 KB free
  and accepted with 1.1 MB free. `docs/e2e/vault.spec.ts` drives it on Chromium against a real quota. It fails only once the Trash holds
  nothing more to give back. A purge frees a blob before it rewrites the tombstone's record, since on a full disk the
  index can refuse even that. Stores outside the vault (Library rows, checkpoints, chats) share the origin's quota but
  do not purge; a media save they refuse erases the file it just wrote rather than trash it. No check of
  `navigator.storage.estimate()` runs first: it is coarse and Safari pads it, while the refusal is exact.
- **Persistent storage.** The Studio asks the browser to keep this origin's storage at boot and reads the answer
  (`navigator.storage.persist()`, `components/studio/storage-durability.ts`). The vault adds no ask of its own: it would
  show Firefox's permission prompt with no gesture behind it, and every caller that trashes runs in the Studio.
- **What erases at once** (`remove(path, { trash: false })`) is bookkeeping, never a person's delete: the narration
  cache's evictions; a deck's pending file once promoted, the files a compaction merged (on this device or another), and
  a closed outside-edit review (`deck-vault.ts`, `drive-sync/engine.ts`); a deck moved back to localStorage; a media file
  no record ever named; and the moves' copies and backup zips. **A Workspace clear empties the Trash**: Clear decks and
  Clear Library end with `purge({ before: Infinity })` (`emptyVaultTrash`, `components/studio/media-vault.ts`), even when
  one of their deletes failed, and Delete everything runs it as its own reported step (`trash`) after every other clear,
  so it leaves no week of decks and photos behind.

**Restore after sync carried the delete to Drive.** A restore is a write: it never reaches back into Drive's own trash.

- **The delete has not been pushed yet**: the restored file's bytes match what sync last sent, so nothing goes up and
  Drive never sees a delete.
- **The delete reached Drive** (deck.md in Drive's trash, `.feybon/deleted/<id>.json` uploaded, other devices removed
  the deck): sync sends the restored files up as new files, and a deck's upload trashes its Drive tombstone
  (`drive-sync/engine.ts` `pushOne`). Every other device pulls them, as it would a deck made again with that id, so
  **the deck comes back everywhere**. This is the same rule as a deck edited after another device deleted it (§6.3,
  "comes back"). Drive's trash copy is left alone, so nothing is overwritten on either side.
- **A deck restores as a set, deck.md first.** A deck is `Decks/<id>.md` plus its `.feybon/decks/<id>/` files, and
  deck.md goes up only once its doc files hold its text, so a restore of deck.md alone waits in the vault rather than send
  Drive a deck without its history. The Trash list restores deck.md first and stops on `exists`, so no old doc file lands
  in the folder of a deck made again at that id; then every doc file in the Trash under it (bookkeeping removes erase, so
  only the delete's files are there). The vault has no multi-path restore: a failure partway leaves the rest in the
  Trash, where a second restore picks them up.
- **Something new is at the path** (another device made a deck with that id, and sync brought it here): `exists`. The
  new file stays, and the old one waits out its 7 days.
- **Purged**: `not-found`. A purge is local and never reaches Drive, which keeps its own trash for 30 days.

**The Deleted tab** (the owner's pick, 2026-12-14: a Deleted tab beside History, reached from the deck switcher and the
Library, with Restore and Delete now on each row and no Empty Trash). `components/studio/trash-list.ts` reads it from
`list(dir, { recursive: true, tombstones: true })`: each tombstone with a `purgeAt` gives `mtime` (when it was deleted)
and `purgeAt` (the days left). `readDeleted(path)` reads what a Trash tombstone holds, for a deck's title and a photo's
record; `purge({ paths })` is Delete now. A deck restores through `DeckVault.restore` (deck.md first, then its doc
files) and the shelf hears it as a synced deck, at the end of the list; the photos kept to it that its delete put in
the Trash come back with it. A photo restores its file, then its record, then its Library row (`putSyncedRow`); a name
another photo holds refuses before anything moves, a step that fails puts back what moved, and a photo kept to a deck
that is not on the shelf comes back to the whole Library. Delete now purges a photo's file only when no other photo in
the Trash names it (the same picture saved twice shares one file), and refuses when nothing was left to purge. A photo's delete writes its record first
when none is live (`components/studio/media-trash.ts`), so the Trash can name it without Drive sync. Not in the vault,
so not in the Trash: a deck still in its localStorage key (before the boot move takes it in), a deck's saved versions
and chat, and palettes and layouts (their delete has only its Undo). A purge sends no change, so the tab re-reads
each time it is shown.

**Undo.** The Trash changes no schema: `purgeAt` is one more field on a tombstone, and the database stays at version 1.
A revert is the code revert alone. Older code ignores `purgeAt`, so its sweeps free the Trash's bytes, which is the
behavior from before the Trash.

Tests: `trash.test.ts` (the contract over three backings, two tabs sweeping and restoring under one lock, a capped
store under quota pressure, and a seeded reference model of live files and the Trash) and the two restore tests in
`drive-sync/engine.test.ts`. Not run on a real browser: OPFS blobs, real Web Locks and a real `QuotaExceededError` are
covered by fakes here (UNVERIFIED on a device until the Trash list's e2e).

## How it is built

| File | What it is |
|---|---|
| `types.ts` | The interface, entries, journal records, `VaultError` |
| `backing.ts` | What a host supplies: a `BlobStore` and an `IndexStore`; the lock shape |
| `core.ts` | Every rule above storage: ids, revisions, tombstones, the journal, the change feed, the startup scan |
| `memory.ts` | The memory backing |
| `idb-index.ts` | The browser index: IndexedDB `feybon-vault` (`entries`, `journal`, `meta`) |
| `browser.ts` | The browser backing: OPFS blobs, the worker client, `openBrowserVault()` and which blob store it keeps |
| `idb-blobs.ts` | The blob store where OPFS is refused: IndexedDB `feybon-vault-blobs`, a Blob or an ArrayBuffer per blob |
| `opfs.worker.ts` · `opfs-write.ts` | The dedicated worker every browser write goes through, and its write core |
| `shared.ts` | `sharedVault()`: the one vault a tab opens, for every caller (the Studio's `studioVault` re-exports it) |
| `desktop.ts` · `desktop-open.ts` · `host-vault.ts` | The desktop backing: the real `Feybon/` folder on disk (§The desktop folder), its opener with the first-run copy, and `openHostVault`, which picks the folder or the browser vault inside the lazy chunk |

**Bytes are content-addressed.** A blob is stored under its own SHA-256 (`blobs/<2 hex>/<sha256>` in OPFS)
and never changes after it is written. A write stores the blob first and then commits the index record and
its journal line in one transaction. A crash in between leaves an orphan blob and the old record intact; a
torn write can only tear a blob no committed record names. The **startup scan** hashes the blob of every
path journaled since it last ran, compares it with the last journaled sha256, marks a mismatch `damaged`,
and deletes orphans. Two paths with the same bytes share one blob, which is freed when neither names it and no
tombstone in the Trash holds it.
Under `scan: 'later'` (the shared vault, `shared.ts`, #3644) the vault opens without the scan and runs it `scanAfterMs` later, when
the browser is idle; until then a read hashes its own bytes first, so no read returns bytes nothing has
checked (`core.ts`, A LATER SCAN). A blob whose read throws is not marked damaged: the report lists its path
under `unreadable`, and the scan stops just before the first journal record that names it or its bytes, so the next scan
checks it, and every record after it, again; a file that never reads holds that tail back until it reads or is
removed. When a scan finds bytes it trusted now torn, it settles every path that names them before it moves on.
`trimJournal` never trims past what a scan has checked.

**Locks.** Writers hold `feybon-vault` shared from blob to commit; the scan's marking and orphan sweep, and the
blob sweep, hold it exclusive, so none mistakes an uncommitted blob for an orphan. The scan hashes without
it. That makes a write that never settles dangerous (it would wedge every tab), so the worker client fails every pending and later call once the
worker errors or is closed. `nextSeq()` runs under its own Web Lock, so two tabs never get the same seq for
a `<device-id>-<seq>` update file (§6.4). The browser index increments atomically anyway; the lock is for a
backing that reads, yields and writes, as the desktop's JSON index will.

**The journal's `baseRevision`** is the revision of the live file a change replaced: the file at `path`
for a write or a remove (0 when there was none, even if a tombstone sits there), the file at `from` for a
move. It is what `write`'s `baseRevision` option is checked against.

**`.feybon/backups/` never syncs.** The move into the vault keeps its one workspace backup there (slice 2).
It holds a copy of every deck and photo, so sync (slice 6) must leave that folder on the device.

**Decks (slice 3).** Each deck is `Decks/<id>.md` (the readable copy) plus `.feybon/decks/<id>/`: `base-<sha256>.yjs`,
`updates/<device>-<seq>.yjsu` (at most one a minute per tab), `pending/<device>-<slot>.yjsu` and `head.json` (the
stamp). **`pending/` never syncs**: it is one tab's edits since its last update file, rewritten on every save, and
it becomes an update file when the slot's next holder opens. Layout and save order: `deck-vault.ts`; the Yjs rules:
`deck-doc.ts`; as built: `engineering/decisions/2026-11-28-vault-slice-3-as-built.md`. A deck's file is rewritten in
place on every save, so a file-backed read of `Decks/*.md` must be read at once, never held.

**Narration audio (slice 2b).** Each clip is `Library/Audio/<sha256 of its cache key>.<ext>`; its index (key, size,
recency, type, and the path) stays in IndexedDB `feybon-narration`. It is a cache: every eviction is a `remove` with `trash: false` (its bytes go at once, never to the Trash), so it
is the vault's busiest writer of tombstones and journal lines, and nothing trims either until sync does. As built:
`engineering/decisions/2026-11-30-vault-slice-2b-as-built.md`.

**A file-backed read dies with its file**, which today means a purge (a photo is never rewritten in place, and a
delete keeps the bytes for 7 days).
Sync's remote overwrites (slice 6) reopen the question of a read grace window.

**The device id** lives in the index's `meta` store, never in a file, so a backup built from `list` and
`read` cannot carry it, and a restore on another device gets that device's own id.

**Write paths.** The worker uses `createSyncAccessHandle` where the engine has it and `createWritable`
otherwise, and counts which. `docs/e2e/vault.spec.ts` proves Chromium, Linux WebKit and Gecko all take
the sync-access-handle path, and `PROBE=vault` on the iOS Simulator (`docs/scripts/ios-safari/vault-probe.js`)
proves Mobile Safari 26.5 does too, on iPhone and iPad, with every file read back after a real reload.

**No OPFS: IndexedDB blobs** (slice 2, D1 option B). WebKit refuses OPFS in an ephemeral session
(`getDirectory()` throws UnknownError in Playwright's default WebKit context; IndexedDB still works), and a
private window may too. There `openBrowserVault()` keeps its bytes in IndexedDB `feybon-vault-blobs`
(`idb-blobs.ts`): a Blob per blob, or an ArrayBuffer once the engine refuses a Blob, as a Safari private window
does. The vault records which store it chose (`blobBacking` in `meta`) and keeps it: a vault that chose OPFS
and finds it refused throws `VaultError('unavailable')` rather than open on empty blobs, which the startup scan
would read as every file damaged. `unavailable` otherwise means no IndexedDB at all.

## The desktop folder

**In Feybon Studio Desktop the vault is a real folder** (slice 10a; as built:
`engineering/decisions/2026-12-19-vault-slice-10a-as-built.md`): `~/Documents/Feybon/` by default, or
`$FEYBON_VAULT_DIR`. A deck is `Decks/<id>.md`, and its doc files sit under `.feybon/decks/<id>/`, as in the
browser. **The folder is the truth**: a file a person edits, adds or deletes in their file manager reaches every
`watch()` listener with `origin: 'remote'`, as another tab's edit does, so an open deck takes the edit in.

- **The same core.** `desktop.ts` opens `core.ts` over two stores that share one picture of the folder. Its index
  keeps the records, journal and metadata in memory and saves them in the app's data folder after every change, one
  index per folder (`vault-index-<folder key>.json`), so a folder that moved never reads another's records. Its
  `apply` makes the folder match before it commits: a live record's bytes go to its path, a move renames the file,
  a remove moves the file to the stash, and a bookkeeping remove (`trash: false`) erases it when it is the Studio's
  own (under `.feybon/`) and sends it to the OS trash when it is a person's. Rust refuses to erase anything else.
  If the index cannot be saved, the change is undone in memory and the next reconcile adopts it from disk.
- **Never over a person's file.** A write, move or restore onto a path that holds a file the index does not know is
  refused (`conflict`), and so is a remove of a file edited outside since the index read it; reconcile adopts the
  person's file first.
- **The Trash** is the stash, `<app data>/vault-trash/<sha256>`, so `restore` and `readDeleted` work as in the
  browser. A purge sends the stashed file to the OS trash, never an unlink.
- **Outside edits** (`reconcile`): at open and after every batch the folder watcher reports, the folder is listed;
  a file whose size or mtime moved is hashed, and new bytes become a write with `baseRevision`, so a Studio write that
  landed meanwhile wins. A vanished file becomes a remove, except when the folder looks only partly present (a
  drive not mounted yet, a sync client part way through): nothing is removed while the whole folder lists empty, and
  a top-level folder that lists empty with two or more of its files gone holds only its own removes. A file that
  vanishes becomes a remove only after it has stayed missing for 5 minutes (`OUTSIDE_DELETE_GRACE_MS`), since the
  open Studio drops a removed deck's checkpoints, chat and comments. An iCloud-evicted file (`.a.md.icloud`, "Optimize
  Mac Storage") counts as present and is never a remove; its placeholder is not adopted, and the file is read again
  once it is downloaded. A file moved inside the folder reads at its new path at once: its old path stays live through
  the grace, and a read tries each live path that held the bytes. A text file adopted with CRLF or a BOM is stored LF
  like every text write, and its file is rewritten LF, unless it changed again since reconcile read it. An outside remove is a tombstone in the Trash, marked `outside: true` on its change: the open
  Studio takes the deck off its list but keeps its checkpoints, chat and comments for 7 days (studio-store
  `awayDeck`), and a file that comes back with its bytes is restored under its id, so the deck and its history return. A name no vault path can hold is left alone, and a name spelled another way
  on disk (NFD) keeps its record. The app's own writes never come back as outside edits: a file whose bytes hash to
  its record is not adopted, whatever its mtime.
- **Letter case.** Two live paths one letter-case apart are refused (`exists`): they are one file on macOS and Windows.
- **The crash rule.** Files change first and the index after, so a crash leaves a file the index does not know, which
  the next open adopts. A torn index is rebuilt from the folder (new ids).
- **First run.** Every live file of the browser vault the app used before is copied in, never over a file the folder
  holds with other bytes, and never over a path the folder's index has deleted. The browser vault is not changed, so
  it stays as the backup. The copy is marked done only once every file is in the folder, checked by hash; until then
  each start resumes it, and the Studio shows one notice.
- **Rust** (`desktop/src-tauri/src/vault.rs`) only moves bytes: it resolves every vault path under the folder,
  refuses one that escapes it (`..`, an absolute path, a `\` or `:`, a symbolic link anywhere on the way, a name
  Windows cannot hold), and writes through a temporary sibling renamed over the target. Every command runs off the
  main thread. Only the main window, on the app's own pages, may call them (`capabilities/default.json`).

## Tests

`trash.test.ts` holds the Trash (§The Trash). `desktop.test.ts` runs the desktop backing over a fake folder; Rust's half runs under `cargo test` in `desktop/`. `vault.test.ts` runs the contract over five backings (memory; memory blobs with the IndexedDB index; IndexedDB
blobs with the IndexedDB index; OPFS blobs through each write path with the IndexedDB index), then the blob
store's Blob refusal and the recorded choice, then the crash window, the locks, the worker
client and a seeded model test. `docs/e2e/vault.spec.ts` drives `/proto/vault/` on `desktop`, `webkit-phone` and `gecko`.

**Two traps in vault tests.** An IndexedDB index store's `close()` closes it for every vault opened over it, so a test
that reopens a vault over the same stores (a restart) opens a second vault without closing the first. And `memoryLocks`
is first in, first out: an exclusive request (a blob sweep) queued behind a held shared lock blocks every later shared
request, so a test that pauses a shared holder must not queue a sweep behind it, or it deadlocks itself.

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
