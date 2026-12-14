# Drive sync

**The vault's synced paths, mirrored to a `Lattice/` folder in the person's Google Drive, both ways.** Slice 6
(v1) of `engineering/decisions/2026-11-22-local-first-drive-storage.md` (§6.3, §6.4, §10). Behind the same
`localStorage['lattice:drive'] = 'on'` flag as the sign-in (`../drive-auth/README.md`).

| File | What it is |
|---|---|
| `engine.ts` | `SyncEngine`: one cycle (pull, then push), the cadence, the honest status, big files left in Drive |
| `drive-api.ts` | The Drive v3 calls sync makes, the retry rules (seeded, capped backoff; `Retry-After`; a full Drive never retries) |
| `scope.ts` | Which vault paths sync, and the order they move in |
| `store.ts` | The engine's own state (Drive ids, the changes token, paths still to push): IndexedDB `lattice-sync`, one record per account |
| `engine.test.ts` | Two memory vaults as two devices over the fake Drive, on a controlled clock |

The Studio side is `components/studio/drive-sync.ts` (one tab syncs, under the `lattice-drive-sync` Web Lock) and
the account chip (`AccountChip.tsx`), which shows the status and offers Sync now. Every Drive call goes through the
token worker's `drive` op (`../drive-auth/protocol.ts`): the page never holds the token, and the worker refuses
any operation outside `DRIVE_OPS` and any account but the expected one.

## Why a file mirror is enough

Every device writes only its own deck update files (`.lattice/decks/<id>/updates/<device>-<seq>.yjsu`), bases are
named by their content, and Library files never change after they are written. Pulling another device's files into
the vault IS the merge: `DeckVault` applies whatever doc files it finds (`components/studio/deck-vault.ts`, slice 3).

The one file every device writes is `Decks/<id>.md`, and it follows the doc:

- **Lattice wrote it** (its Drive sha256 equals the `ls` stamp in its `appProperties`): never copied in. The deck is
  refreshed from its doc files (`DeckHooks.refresh`), which arrived first (`scope.ts` `rank`).
- **Edited outside Lattice** (bytes that do not match `ls`; Drive's web page cannot edit a `.md`, so this is Drive for
  desktop, an uploaded new version, or another app): the engine walks deck.md's revisions back to the newest one whose
  bytes match `ls` (at most `OUTSIDE_WALK`, 20), and adopts each later revision in order as a Yjs edit, on forks chained
  from the doc state the stamp names (§6.4, a chained base; `deck-doc.ts` `adoptChain`). Each is a synthetic client keyed
  by its Drive revision id, so a second outside edit never re-applies the first, and two devices walking the same
  revisions make the same items. The stamp's `appProperties` name the device (`lh`) and the sha256 (`lhs`) of that
  device's `heads/<device>.json`, a Drive-only copy of its `head.json`, uploaded right after deck.md. After an adoption,
  deck.md goes up again with a fresh stamp even when its bytes match Drive's.
- **Renamed in Drive:** a file Lattice knows keeps its path by its Drive id, so a rename makes neither a second deck nor
  a copy; Lattice goes on writing to it under the name Drive shows.
- **It goes up only when the doc files hold its text**: no pending file for the deck, and a `head.json` whose
  sha256 matches it. `DeckHooks.promoteDue` turns pending edits into an update file once their minute is up (§6.4).

## The review of an outside edit

Adoption never waits for anyone: both sides are in the deck the moment sync takes the edit. Then one device asks, slide by
slide, which side to keep (§6.4, §7; `components/studio/outside-review.ts`, `OutsideReview.tsx`):

- **The claim.** The device that adopts the edit writes `.lattice/reviews/<id>.json` (the text before and after, the
  revision key, its own device id), which syncs. A device that adopts the same edit after that record reached it leaves
  the question to the first; a later outside edit updates the record and keeps the first one's text from before. Two
  devices adopting before either sees the other's record both write one; Drive keeps the older (two files at one path),
  so they settle on one device within a cycle.
- **The question.** On the claiming device, when the deck is open, a dialog shows one row per slide the edit changed,
  added or deleted (slides paired by a longest common subsequence), with Lattice's side picked. Before it shows, the deck
  as it was is saved as a pinned version, "Before the Drive edit", which never falls out of the 25-version cap
  (`checkpoint-store.ts` `capped`).
- **The answer.** "Apply N choices" applies each Lattice choice to the deck as it is now, so typing since is kept, as
  one undo step (⌘Z reverts it). It finds each slide by its position in Drive's version (the deck now is aligned with
  it), never by its text, so a deck that repeats a slide never has the wrong copy changed; a slide edited again since is
  left as it is and counted, and a deleted slide goes back after the nearest slide before it that is still there.
  Before it applies, the device reads the record again and stands down if another device's claim replaced its own.
  Past 1,500 slides on either side there is no review: a record from Drive cannot ask for a quadratic pairing that
  stalls the Studio. "Keep Drive's version" changes
  nothing. Either removes the record, here and, through sync, everywhere. Closing the dialog decides nothing: it asks
  again the next time the deck opens on that device.

## Deletes

**Only a delete made in Lattice deletes a deck elsewhere.** Deleting a deck uploads a Drive-only tombstone,
`.lattice/deleted/<id>.json`, before deck.md goes to the trash; another device that pulls the tombstone removes the
deck, unless the deck changed there since its last sync, in which case the tombstone goes to the trash and every file
of the deck goes up again (§6.3, "comes back"). A deck made again with that id clears the tombstone. A file gone from
Drive with no tombstone (trashed, moved out of `Lattice/`, a trashed `.lattice/` or `Decks/` folder) is never deleted
here: a deck's files go up again into fresh folders (a trashed folder is forgotten with everything under it), and a
Library file goes up again only if it changed here (§6.4: "the delete never spreads to the decks").

## Format

The root folder carries `appProperties.latticeFormat` (`FORMAT`, 2 since compaction). A device that finds a higher number
stops (`update-required`) and touches nothing, so a later format (human file names) never fights an older tab. A device
that finds a lower number marks the folder with its own first, on connecting and, for a folder it already synced, before
its first compaction: a v1 tab would read a compacted file as one trashed in Drive and send it up again, so it stops at
the mark instead.

## Compaction

Each device writes its own update files, at most one a minute, so a heavily edited deck gathers about 1,500 a year (§6.4).
Once a deck has `COMPACT_AT` (32) update files in Drive, one device merges every base and update file it holds into one
base, `base-<sha256>.yjs`, with `Y.mergeUpdates`, which trims nothing (`deck-doc.ts` `compactDoc`, `DeckVault.syncCompact`):

1. **The lease.** The device writes `latticeLease = <device>:<until>` (`LEASE_MS`, 10 minutes) on the deck's Drive folder,
   reads it back, and goes on only while it names itself. A lease another device holds and has not let run out means wait.
2. **The base.** Written, then read back and checked against its name, before any file it holds is removed. An update that
   would sit pending on the merged history (made against a base this device lacks) is left out of the base and keeps its
   file, so a base is always a whole document.
3. **The removals.** The update files and older bases the new base holds go from the vault; the next push makes every
   write (the new base) before any trash, so Drive never holds a deck with neither the old base nor the new one.
4. **Every other device** removes each file that left Drive only once the pull's downloads are in (so the new base is
   there first, whatever its name), and only when a base it holds contains all of it (`holds`: applying it changes nothing and leaves nothing pending). A file it cannot confirm
   goes up again, as any doc file gone from Drive without a tombstone does. Pending files are never compacted.

Drive has no compare-and-swap, so two devices can both win a lease race. That costs a second base, never an edit: each
device removes only what a base it read back holds, and every device merges every base it finds. A new device's first
walk then downloads one base and at most about 32 update files per deck, not a year of them. A deck whose compaction
removes nothing (its updates sit pending) is passed over until its count changes, so it never holds up the others.

## What syncs

`Decks/*.md`, `Library/**` except `Library/Audio/` (only the narration cache lives there in v1), each deck's
`base-*.yjs` and `updates/*.yjsu`, and each Library photo or video's record, `.lattice/media/<id>.json`. Never:
`.lattice/backups/`, `pending/`, `head.json`.

## Photos and videos on other devices

A photo's bytes are a vault file, but its record (name, scope, size, description) lives in the Workbench `assets`
store, which does not sync. So the Studio's `components/studio/media-sync.ts` (the engine's `LibraryHooks`) writes each
record to the vault as `.lattice/media/<id>.json` before every pull, only when it changed, and a device that pulls one
lists the photo (`media-store.ts` `putSyncedRow`). The record arrives before the bytes (`rank`), so the card can show
before its picture; the shelf and the deck's photo map read the rows again when either arrives (`onMediaSynced`).

- **A record from Drive is untrusted**: every field is checked as a backup restore checks it (`restoredMeta`), and its
  `vault` must name a file in its own kind's media folder.
- **One name, one asset**: a record whose name or alias another photo here holds is not listed, and this shelf is left
  as it was, because a deck here already means that name.
- **A photo over 5 MB** stays in Drive (`remoteOnly`). Its record carries a 320 px JPEG thumbnail the sending device
  draws, so the shelf shows it with "In your Google Drive"; opening it, playing it or a deck that uses it fetches the
  bytes (`media-remote.ts`, `fetchRemote`). Only the tab that syncs can fetch.
- **The same photo added twice is one file.** A save whose bytes a Library file already holds names that file instead
  of writing a second (`media-store.ts` `saveMedia`), so sync uploads it once; a delete removes the file only with the
  last record that names it.
- **Undoing the one-file piece is not one revert.** Once it ships, two records can name one file. A plain revert brings
  back the old `deleteAsset`, which removes a record's file unconditionally, so deleting one of the two would take the
  other's photo for good. To undo it, remove only the reuse (`sameBytes` in `saveMedia`) and KEEP the "remove only when no
  record names it" checks (`media-vault.ts` `removeMediaFiles`, and the move-back's check in `media-vault-move.ts`) for
  at least one release, as long as any device may still hold two records on one file.
- **Record and file move as a pair.** A Library file trashed in Drive goes up again, with every record here that names
  it, when this device still lists the photo (`LibraryHooks.keeps`). So Drive never holds a record without its file (the
  same photo under two names, deleted under one) or a file without its record; a photo deleted on one device and still
  listed on another comes back to Drive from that other device, as deletes do not spread.
- **A delete does not spread.** Deleting a photo removes its record and file here, and Drive's copies go to the trash (until a device that still lists it sends it back, above);
  a device that already lists it keeps it, as a file gone from Drive never deletes anything (§Deletes).

## A cycle

1. **Token.** `status()` from the worker: not valid is `paused`; another account is `mismatch` (ruling 10).
2. **Root.** The stored folder, else the oldest Lattice made (`appProperties.latticeRoot`), else a new one. Two devices
   connecting at once each make one, look again, and both keep the oldest. For `ROOT_SETTLE_MS` (10 minutes) after
   choosing, each cycle looks again, in case Drive's search had not yet shown an older one; finding one, the device
   moves to it and sends everything there.
3. **Pull.** First time: the changes token, then a walk of the tree. After: `changes.list` from the token. Tombstones,
   doc files, then Library, then each deck.md (above). Deletes: above. Doc files that arrive before their deck's
   deck.md make no deck here until the deck.md is live.
4. **Push.** The journal since the last read, plus every path on the first cycle (the startup scan: a write that never
   reached the journal). A path whose sha256 matches what Drive holds is skipped (the same bytes never upload twice).
   Before a deck.md overwrites Drive's copy the engine reads its head (Drive has no compare-and-swap); a copy it has not
   seen is pulled and merged first. A removed path goes to Drive's trash, never a delete.
5. **Status.** `synced` only when nothing is left to push, the token is valid for the right account, and a poll ran
   since the tab last gained focus. Otherwise `syncing`, `offline`, `quota` (pushes stop until Sync now),
   `folder-missing` (its way out is `recreateFolder`, a fresh root and a full upload) or `error`.

**When:** on start, on focus, on Sync now, and on a poll: every 60 s while the tab is visible and used in the last 5
minutes, every 5 minutes after that, never while hidden. A local write that can go up now (an update file, a base, a
Library file) starts a cycle 2 s later, which polls only if the last poll is 30 s old (`POLL_FLOOR_MS`). A save, which
writes the pending file and deck.md every 400 ms, starts nothing: neither can go up before the update file, which the
next poll makes once its minute is up (`promoteDue`). A cycle that finds a Drive head it has not seen asks for one more,
and no more, so a lagging changes feed never spins the engine.

**Synced** counts what waits here too: a pending edit file in any tab of this browser is not synced.

**Big files** (over 5 MB, outside `.lattice/`) stay in Drive as a record (`remoteOnly` in the status) until
`fetchRemote(path)` brings them in.

## Measured

On the fake Drive (its unit prices: write 50, changes 100, metadata 5; §6.3), one device for one hour:

| Editing | Units | Per minute | Where they go |
|---|---|---|---|
| A save every 30 s | 18,855 | 314 | changes 5,900, writes 10,650 (an update file, deck.md and its head file once a minute; one compaction: the lease, the base and 33 files to the trash), list 2,000, metadata 305 |
| Bursty typing: a save every 400 ms for 20 s, then 10 s still (6,000 saves) | 10,900 | 182 | changes 5,900, writes 3,000 (update files; deck.md waits until typing stops), list 2,000 |

Measured 2026-12-13. The list row is the root check of the first 10 minutes (`ROOT_SETTLE_MS`: a search, 100 units, each
cycle); it was missing from this table before. The design puts one tab at 150 a minute: one poll and at most one update
file (§6.3). The 30 s case is higher because deck.md and its head file go up with each update file, and because its hour
crosses `COMPACT_AT` once. So §6.3's estimates of users per project hold for steady typing after the first 10 minutes and
are about 2 times too high for that save-and-pause pattern. These are one device with no downloads; a second device adds
its own polls and downloads.

## Tests

`engine.test.ts` waits on the engines' own `busy()` signal, never a fixed count of ticks, and gives each device a seeded
id, so a failing seed replays (HARD RULE #32). Green 12 of 12 with six suites at once, twice (#34). The failing arms are
in the PR body. It covers: a new deck carried across and edited both ways; two devices editing offline, both edits kept; an
outside edit adopted once when both devices adopt it; a delete carried, and a deck edited here after another device
deleted it coming back; Library files both ways, big ones left in Drive, no second upload of the same bytes; Synced
only after a poll since focus; paused on sign-out; a full Drive and a trashed folder as states with their ways out;
another account refused; the cadence (60 s, 5 minutes, hidden, debounce); 429 and 403 `rateLimitExceeded` retried
with seeded backoff and `Retry-After` (seed 7); a reply lost after Drive did the work; the hour's quota units; and a
seeded property test (seeds 11, 23, 37, 41, 53, 67) of two devices editing at random, online and off, converging with
every edit kept exactly once; then what the review trio found: two LF outside edits in a row adopted once each; a
deck.md trashed or moved, a trashed `.lattice/` and a trashed `Decks/` deleting nothing; a deck.md renamed in Drive
staying one deck with no endless re-check; a delete carried by its tombstone and cleared by a deck made again; not
Synced while an edit waits in a pending file; a newer format stopping sync; and the cost of an hour of bursty typing. Compaction (the follow-on slice): a deck past 32 update files compacted to one base, the other device
dropping its copies and sending none back, a new device walking a few files; two devices editing while one compacts,
every edit kept once; a lease another device holds blocking compaction until it runs out; a v1 folder marked with the
new format, on connecting and on a root synced before the upgrade; two compactions in a row leaving one base in Drive
and the other device uploading nothing, for content whose base names sort either way. `deck-doc.test.ts` covers
`compactDoc` leaving out a pending update and `holds` refusing what a base lacks. Photos: `media-sync.test.ts` (a
record written once, listed on a device that pulls it and not sent back; untrusted fields refused), the engine's Library
records and `keeps`; `media-vault.test.ts` (one file, many names). The review: `outside-review.test.ts` (rows; Apply by
position with repeated slides, deleted slides put back in place, the slide cap; pinned versions), the engine's claim
test. `storage-copy.test.ts`: the words with Drive off, connected and syncing, and connected with sync stopped.

## Known gaps (v1)

- **A photo deleted on one device stays on the others** (§Photos and videos on other devices). Spreading it needs a
  tombstone, as decks have.
- **A photo whose name another photo holds here is not listed**, and nothing says so yet.
- **A big file opened in a tab that does not sync** stays in Drive until the syncing tab fetches it.
- **A first walk is still one cycle.** After compaction a new device downloads one base and up to about 32 update files
  per deck (about 33 × 200 units): 20 decks is about 130,000 units, inside Google's 325,000 per user per minute, but a
  Library of hundreds of decks would need the walk spread over minutes.
- **A pending edit in a tab that does not sync** waits until that tab saves again after its minute, or closes; the sync
  tab honestly says Syncing until then.
- **The review asks only on the claiming device**, and only when the deck is open there; until then the outside edit
  stays in the deck as adopted.
- **Two devices that adopt one edit within the same poll** can each ask until the next pull settles the claim; if both
  press Apply before it, Lattice's text for a chosen slide can land twice (a merge, never a loss). The stand-down check
  narrows this to presses before that pull.
- **An outside edit whose stamp's head file is not found** (its upload failed after deck.md's; the next push retries it)
  falls back to a three-way merge from the doc's text, which keeps local edits but is not idempotent across devices.
- **A deck deleted on another device** leaves this tab's open shelf until the next hydrate (the same as a delete in
  another tab today).
- **A real Drive is UNVERIFIED** (HARD RULE #23): every proof here runs on the fake Drive.
