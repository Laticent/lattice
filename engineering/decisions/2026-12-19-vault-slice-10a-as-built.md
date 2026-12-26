---
status: shipped
summary: Vault slice 10a, as built. In Feybon Studio Desktop the storage vault is a real folder, ~/Documents/Feybon by default; a deck is Decks/<id>.md. The vault core is reused unchanged over a folder-aware index (saved as JSON in the app's data folder) and blob store, so ids, revisions, the journal and the Trash behave as in the browser. A watcher and a reconcile pass turn edits made outside the app into remote vault changes. Rust confines every path to the folder and writes through a temporary sibling. The first run copies the browser vault in and leaves it as the backup.
---

# Vault slice 10a, as built: the desktop folder

**Date:** 2026-12-19 · **Design:** `2026-11-22-local-first-drive-storage.md` §6.1, §6.2, §10 (slice 10) · **Tracking:**
#3581, #4024 · **Out of scope (10b):** Google sign-in by loopback PKCE, the keychain.

## What shipped

1. **Rust moves bytes, nothing more** (`desktop/src-tauri/src/vault.rs`). `vault_open` picks the folder
   (`$FEYBON_VAULT_DIR`, else the OS Documents folder, else `~/Documents`, then `Feybon/`). Every other command takes a
   vault path, and `resolve` turns it into a file-system path or refuses it: an absolute path, a `\`, a `:`, a NUL, an
   empty, `.` or `..` segment, and any path through a symbolic link. Writes go to a temporary sibling, are flushed, and
   are renamed over the target. Reads and writes carry raw IPC bodies, never JSON number arrays.
2. **The core, reused** (`docs/src/lib/vault/desktop.ts`). `core.ts` is content-addressed, so the folder cannot be a
   `BlobStore` on its own. Instead the index and the blob store share one picture of the folder:
   - the index's `apply` makes the folder match a change before it commits it (write, rename, stash, erase), then
     saves `vault-index.json`;
   - the blob store answers a SHA-256 from bytes a write staged, from a live file the index knows holds it, or from
     the stash. Deleting a blob never touches the folder.
3. **The Trash** is a stash in the app's data folder, so `restore` and `readDeleted` work. A purge sends the stashed
   file to the OS trash. A bookkeeping remove (`trash: false`: a deck's pending file, rewritten every few seconds)
   erases it, so the OS trash does not fill with them.
4. **Outside edits.** `reconcile` runs at open and after every watcher batch (`vault_watch_next`, a long poll that a
   reloaded page's next call supersedes). It hashes only files whose size or mtime moved. New bytes become a write
   with `baseRevision`, so a Studio write that landed meanwhile wins and the next pass reads again. A vanished file
   becomes a remove. Both reach watchers as `origin: 'remote'`, so `deck-vault.ts` adopts an outside edit exactly as it
   adopts another tab's.
5. **Letter case.** Two live paths one letter-case apart are refused (`exists`), as the vault README promised slice 10
   would: they are one file on macOS and Windows.
6. **First run.** Every live file of the browser vault the app used before is copied in, never over a file the folder
   holds with other bytes. The browser vault is not changed, so it stays as the backup. A legacy deck still in
   localStorage moves through the existing deck move, which now writes into the folder.
7. **The seam.** `platform.js` gained `vaultHost()`; `desktop-seam.js` is gone. `shared.ts` opens the folder vault in
   the desktop app (loaded on demand) and never falls back to the browser vault, which would split decks across two
   stores.

## What the checker changed

One `checker` reviewed the first build and found 15 defects; each fix carries a test and a failing arm:

- **The index is per folder** (`vault-index-<folder key>.json`). A folder that looks only partly present holds its
  removes (`guardMassRemoval`): nothing is removed while the whole folder lists empty, and a top-level folder (the
  root's own files count as one) that lists empty with two or more of its files gone holds only its own. A person
  deleting a folder's last file, or a root file, is heard. Before, an unmounted folder removed every record. (A first
  version also held every remove when over half the files vanished; the grader found it blocked all outside deletes
  after one root file went, so the per-folder rule replaced it.)
- **The first-run copy is marked done only after a hash check**; it resumes after a failure and never brings back a
  path the folder's index deleted. A failure shows one notice.
- **Never over a person's file:** a write, move or restore onto a file the index does not know, and a remove of a file
  edited outside since, are refused (`conflict`); reconcile adopts the person's file first.
- **Only `.feybon/` files can be erased** (Rust refuses any other); a person's file dropped for good goes to the OS
  trash. On macOS the trash goes through NSFileManager, not Finder, and a refused trash never falls back to an unlink.
- **Files that are only away** (the desk's question, 2026-12-19). An outside delete never touches the disk (its
  remove has no bytes to move), but the open Studio drops a removed deck's checkpoints, chat and comments for good. So
  an iCloud-evicted file (`.a.md.icloud`) counts as present, and any other vanished file becomes a remove only after
  5 minutes missing (`OUTSIDE_DELETE_GRACE_MS`; a restart starts the grace again). Dropbox and OneDrive online-only
  files keep their names, so they read as present already.
- **Away is not deleted** (the desk, 2026-12-19). An outside remove is a Trash tombstone, and its change carries
  `outside: true`. The Studio then takes the deck off the list but keeps its checkpoints, chat, comments and Filo
  history (`awayDeck`); when the file comes back with its bytes, the vault restores it under its id and the deck takes
  its old list entry back (`takeAwayDeck`). Only the person's own delete in the Studio, or 7 days away
  (`purgeAwayDecks`, at boot), ends the history.
- **A refused folder watcher** (Linux's inotify limit) no longer stops the vault opening: outside edits then arrive
  at the next open.
- **The index is `memory.ts`'s memory index**, seeded from the saved JSON, with two hooks (`beforeCommit`
  materializes, `persist` saves; `apply` undoes a change `persist` refuses), not a second copy of it.
- **The website's eager bundle carries no desktop code:** the choice of vault is made in the lazy vault chunk
  (`host-vault.ts` `openHostVault`), and `shared.ts` is `main`'s code.
- **Every command is `async`**, off the main thread. **The capability** grants the commands by name
  (`build.rs` app manifest) to the main window, on the app's own pages only.
- **A failed index save is undone in memory**; NFD names keep their records; the startup scan runs after the first
  reconcile; the watcher starts at open, rechecks after its settle wait, wakes on dropped events, and retries after an
  error; Windows device names and the folder itself (`''`) are refused; temporary names stay under 255 bytes.

## Proof

- **The app under Xvfb** (built from this branch, `npm run build:run`, `HOME` a scratch folder): text typed in the Studio
  landed in `~/Documents/Feybon/Decks/welcome.md`; the title and subtitle edited in that file with a text editor showed
  in the open Studio within the watcher's settle time; a deck file dropped into `Decks/` appeared in the deck menu; a
  restart kept every edit and rewrote no file (mtimes unchanged).
- **Existing commands under the new capability:** in the head build, Share → Captions raised the GTK save dialog
  through `save_file`, and the file was written.
- **The first-run copy under Xvfb:** an app built from `main`'s Studio saved a deck to browser storage in a fresh
  `HOME`; the app from this branch, opened on that `HOME`, showed the deck and wrote it to `Decks/welcome.md`.
- **`cargo test`**: 14 vault tests (confinement, links, Windows names, atomic writes, the erase rule, the stash, the
  listing, watcher paths), each shown to fail under a mutation of the code it guards. The PR body carries the runs.
- **`desktop.test.ts`**: 22 tests over a fake folder, each behavior shown to fail under a mutation; repeated runs
  green, and green with 4 parallel runs on 6 busy CPU loops.
- **Route bytes:** eager JS on every route measured equal to `main` at the gate's 0.1 KB resolution; the folder vault
  is a lazy chunk only the desktop app loads.

**Amended 2026-12-26 (followups.d/4566-p2):** the dropped-file proof above used a fresh LF file. Two other drops never
reached the deck menu: a file moved into `Decks/` from elsewhere in the folder (its old path stayed live through the
delete grace, and the read tried only that path), and a file with CRLF line endings (the commit refused to write its
LF copy over the person's file, and reconcile dropped the refusal without a word). Both are fixed in `desktop.ts`, with
tests in `desktop.test.ts`.

## What was not checked

- **macOS and Windows:** the Rust tests run natively in CI's `desktop build (macOS)` and `desktop build (Windows)`
  legs; the app's own file paths (NSFileManager trash, case-only renames, NFD names) never ran there: UNVERIFIED.
- **A folder synced by Google Drive for desktop, iCloud, Dropbox or OneDrive** was not tried on a real client; the
  placeholder, grace and away rules are tested against a fake folder and the store only.
- **The folder picker** is not built: a person can set `FEYBON_VAULT_DIR` until it is.
- **Human-readable deck file names** (§6.1) are a follow-up: `followups.d/3581-p2-desktop-human-deck-file-names.md`.
- **A remove to the Trash whose index save fails** loses its Trash copy: the file is already stashed, the record rolls
  back to live, and the next reconcile removes it as deleted outside. It follows the crash rule (the folder wins).
- **The cost of saving the index** on every change (one JSON file, journal included) was not measured; without Drive
  sync nothing trims the journal.
