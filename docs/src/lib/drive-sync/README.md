# Drive sync

**The vault's synced paths, mirrored to a `Feybon/` folder in the person's Google Drive, both ways.** Slice 6
(v1) of `engineering/decisions/2026-11-22-local-first-drive-storage.md` (§6.3, §6.4, §10). Behind the same
`localStorage['feybon:drive'] = 'on'` flag as the sign-in (`../drive-auth/README.md`).

| File | What it is |
|---|---|
| `engine.ts` | `SyncEngine`: one cycle (pull, then push), the cadence, the honest status, big files left in Drive |
| `drive-api.ts` | The Drive v3 calls sync makes, the retry rules (seeded, capped backoff; `Retry-After`; a full Drive never retries) |
| `scope.ts` | Which vault paths sync, and the order they move in |
| `store.ts` | The engine's own state (Drive ids, the changes token, paths still to push): IndexedDB `feybon-sync`, one record per account |
| `engine.test.ts` | Two memory vaults as two devices over the fake Drive, on a controlled clock |
| `engine.merge.test.ts` | Chats and settings (mergeable files) on two and three devices over the fake Drive |

The Studio side is `components/studio/drive-sync.ts` (one tab syncs, under the `feybon-drive-sync` Web Lock) and
the account chip (`AccountChip.tsx`), which shows the status and offers Sync now. Every Drive call goes through the
token worker's `drive` op (`../drive-auth/protocol.ts`): the page never holds the token, and the worker refuses
any operation outside `DRIVE_OPS` and any account but the expected one.

## Why a file mirror is enough

Every device writes only its own deck update files (`.feybon/decks/<id>/updates/<device>-<seq>.yjsu`), bases are
named by their content, and Library files never change after they are written. Pulling another device's files into
the vault IS the merge: `DeckVault` applies whatever doc files it finds (`components/studio/deck-vault.ts`, slice 3).

The one file every device writes is `Decks/<id>.md`, and it follows the doc:

- **Feybon wrote it** (its Drive sha256 equals the `ls` stamp in its `appProperties`): never copied in. The deck is
  refreshed from its doc files (`DeckHooks.refresh`), which arrived first (`scope.ts` `rank`). The push hashes the
  bytes it reads and sends them only under a stamp that names that hash, with no pending file for the deck: a save
  between a listing and the read must never send new bytes under an old `ls`, or the next device adopts Feybon's own
  write as an outside edit and doubles its new lines (S6c's close property test, seed 79).
- **Edited outside Feybon** (bytes that do not match `ls`; Drive's web page cannot edit a `.md`, so this is Drive for
  desktop, an uploaded new version, or another app): the engine walks deck.md's revisions back to the newest one whose
  bytes match `ls` (at most `OUTSIDE_WALK`, 20), and adopts each later revision in order as a Yjs edit, on forks chained
  from the doc state the stamp names (§6.4, a chained base; `deck-doc.ts` `adoptChain`). Each is a synthetic client keyed
  by its Drive revision id, so a second outside edit never re-applies the first, and two devices walking the same
  revisions make the same items. The stamp's `appProperties` name the device (`lh`) and the sha256 (`lhs`) of that
  device's `heads/<device>.json`, a Drive-only copy of its `head.json`, uploaded right after deck.md. After an adoption,
  deck.md goes up again with a fresh stamp even when its bytes match Drive's.
- **Renamed in Drive:** a file Feybon knows keeps its path by its Drive id, so a rename makes neither a second deck nor
  a copy; Feybon goes on writing to it under the name Drive shows.
- **It goes up only when the doc files hold its text**: no pending file for the deck, and a `head.json` whose
  sha256 matches it. A tab turns its pending edits into an update file 4 s after the oldest was saved (`PROMOTE_MS`,
  S6c; `DeckHooks.promoteDue` is the backstop for a tab whose timer did not fire).

## The review of an outside edit

Adoption never waits for anyone: both sides are in the deck the moment sync takes the edit. Then one device asks, slide by
slide, which side to keep (§6.4, §7; `components/studio/outside-review.ts`, `OutsideReview.tsx`):

- **The claim.** The device that adopts the edit writes `.feybon/reviews/<id>.json` (the text before and after, the
  revision key, its own device id), which syncs. A device that adopts the same edit after that record reached it leaves
  the question to the first; a later outside edit updates the record and keeps the first one's text from before. Two
  devices adopting before either sees the other's record both write one; Drive keeps the older (two files at one path),
  so they settle on one device within a cycle.
- **The question.** On the claiming device, when the deck is open, a dialog shows one row per slide the edit changed,
  added or deleted (slides paired by a longest common subsequence), with Feybon's side picked. Before it shows, the deck
  as it was is saved as a pinned version, "Before the Drive edit", which never falls out of the 25-version cap
  (`checkpoint-store.ts` `capped`).
- **The answer.** "Apply N choices" applies each Feybon choice to the deck as it is now, so typing since is kept, as
  one undo step (⌘Z reverts it). It finds each slide by its position in Drive's version (the deck now is aligned with
  it), never by its text, so a deck that repeats a slide never has the wrong copy changed; a slide edited again since is
  left as it is and counted, and a deleted slide goes back after the nearest slide before it that is still there.
  Before it applies, the device reads the record again and stands down if another device's claim replaced its own.
  Past 1,500 slides on either side there is no review: a record from Drive cannot ask for a quadratic pairing that
  stalls the Studio. "Keep Drive's version" changes
  nothing. Either removes the record, here and, through sync, everywhere. A record that comes back from Drive exactly as it was
  removed here was answered, and goes from Drive too: the tab can close before sync saves that the record went up. One
  that Drive itself took away (`SyncState.dropped`) is asked again if it is put back. Closing the dialog decides nothing: it asks
  again the next time the deck opens on that device.

## Deletes

**Only a delete made in Feybon deletes a deck elsewhere.** Deleting a deck uploads a Drive-only tombstone,
`.feybon/deleted/<id>.json`, before deck.md goes to the trash; another device that pulls the tombstone removes the
deck, unless the deck changed there since its last sync, in which case the tombstone goes to the trash and every file
of the deck goes up again (§6.3, "comes back"). A device also keeps it when one of its own update files reached Drive at or after the tombstone
(both are Drive's `createdTime`; S6c): an edit made there that the delete could not have seen, even when it went up
before the tombstone came down, which a 4 s promotion makes likely. Bases do not count (a compaction writes one with no
new edit), so a device that slept through a compaction and a delete deletes too. A delete's tombstone goes up before any
of its files go to the trash, so a push cut off midway never shows another device files gone with no tombstone. A device
skips its own tombstones (`ownTombs`) when the changes feed brings them back. In an open Studio, a deck another device
deleted leaves the deck list at once; if it was open, the Studio opens the first deck left and says so, unless the
person typed in it since its last save, in which case the save keeps the deck (a save to a deck with no files writes
its whole text as a new base, `DeckVault.save`) and it comes back everywhere. A deck made again with that id clears the tombstone. A deck this tab has staged for delete (its Undo is still up) when another device's delete arrives loses its files to the vault's Trash like any other; Undo then brings them back from the Trash, history and all, before any later save, and the deck syncs back up (studio-store `restoreDeckDelete`, deck-shelf-io `bringBackDeck`). If the Trash no longer holds them all, whatever came back goes back to the Trash and the deck is written whole from this browser's copy as a new copy, and the Undo says so. A removal decides from the deck list as it was when the removal arrived, so an Undo pressed before its read settles is never deleted by it. A file gone from
Drive with no tombstone (trashed, moved out of `Feybon/`, a trashed `.feybon/` or `Decks/` folder) is never deleted
here: a deck's files go up again into fresh folders (a trashed folder is forgotten with everything under it), and a
Library file goes up again only if it changed here (§6.4: "the delete never spreads to the decks").

## Format

The root folder carries `appProperties.feybonFormat` (`FORMAT`, 2 since compaction). A device that finds a higher number
stops (`update-required`) and touches nothing, so a later format (human file names) never fights an older tab. A device
that finds a lower number marks the folder with its own first, on connecting and, for a folder it already synced, before
its first compaction: a v1 tab would read a compacted file as one trashed in Drive and send it up again, so it stops at
the mark instead.

## Compaction

Each device writes its own update files, at most one a minute, so a heavily edited deck gathers about 1,500 a year (§6.4).
Once a deck has `COMPACT_AT` (32) update files in Drive, one device merges every base and update file it holds into one
base, `base-<sha256>.yjs`, with `Y.mergeUpdates`, which trims nothing (`deck-doc.ts` `compactDoc`, `DeckVault.syncCompact`):

1. **The lease.** The device writes `feybonLease = <device>:<until>` (`LEASE_MS`, 10 minutes) on the deck's Drive folder,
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
`base-*.yjs` and `updates/*.yjsu`, each Library photo or video's record, `.feybon/media/<id>.json`, each deck's chat,
`.feybon/chats/<id>.yjs`, and the settings that roam, `.feybon/settings.json` (§Chats and settings). Never:
`.feybon/backups/`, `pending/`, `head.json`.

## Chats and settings

Storage slice 8 (§6.1, §6.3, §10 row 8). A deck's chat and the settings that roam are **mergeable files**
(`scope.ts` `mergeable`): every device writes the one path, so the engine never lets the last upload win
(`engine.ts` `MergeHooks`).

- **On pull**, a Drive copy this device has not merged goes to its hook's `merge`. The hook merges it into the device's
  own data and says whether the result holds anything Drive's copy lacks. Only then does the merged file go back up.
  A copy the device holds all of is written to the vault byte for byte, so two devices that agree stop sending.
- **On push**, the engine reads Drive's head first (5 units), as it does for deck.md, and pulls before it overwrites a
  copy it has not seen.
- **The race Drive cannot stop** (no compare-and-swap): a device's upload can still overwrite another's between that
  device's head check and its upload. Nothing is lost. The device that was overwritten still holds its own state, so its
  next cycle sees a copy it did not write, merges it and sends what Drive lacks. If that device never comes back (wiped
  or retired), the next device to pull walks Drive's revisions back to the one it last merged (at most `MERGE_WALK`, 10)
  and merges each on the way (plan §6.3), so the overwritten upload still arrives. The fake Drive keeps every revision;
  real Drive may prune old revisions of a file, which bounds how far back the walk can recover (not yet checked there).
- **A refused copy** (malformed, too big, the wrong shape) changes nothing here, and this device's own copy goes up in
  its place.
- **A failed write here** (storage full, a blocked database) is not a refusal. The cycle fails, the changes token stays
  where it was, and the next cycle merges the same copy. Drive is never overwritten in its place.

**Chats** (`components/studio/chat-sync.ts`, the chat store of `engineering/decisions/2026-11-12-chat-threads-crdt.md`
§11). `.feybon/chats/<deck-id>.yjs` holds the deck's chat document, as its V2 state. The tab that syncs mirrors each
stored chat to the vault: every stored chat on the first cycle, then only those some tab announced a change to on the
chat channel. A copy from Drive merges into the stored chat in one IndexedDB transaction (`chat-engine.ts`
`mergeSyncedChat`), so a save in another tab at the same moment loses nothing. It shows at once in this tab's open chat
and in every other tab's. It is refused past 16 MB, when it does not decode, or when it is not a chat (`chat-merge.ts`
`chatDocOk`: every message a map with a known speaker and words). Removals hold across devices as they do across tabs:
a deleted turn's id stays in the document. A deck deleted on one device drops its chat on every device that takes the
tombstone (`MergeHooks.dropDeck`), and Drive's copy goes to the trash. A chat dropped here is revived from Drive only when
the deck is back in this browser's list.

**Settings** (`components/studio/settings-sync.ts`). `.feybon/settings.json` is `{ v: 1, keys: { <key>: { value, at,
by } } }`. Last writer wins per key, ties to the larger device id. Only `ROAMING_SETTINGS` roam, an allowlist; the posture
dial, the editor mode and crash reports stay on each device, and no API key or secret is a Studio setting. A change here
is stamped `max(now, newest stamp seen for that key + 1)`, so a change made after another device's always wins over it
whatever the clocks say. A reset to the default is stamped like any change. A default this browser never stored is not
stamped, so a new device never overwrites another's choices with its defaults. The keys are sorted, so equal settings
are equal bytes. An applied setting goes through `saveSettings`; the Studio's other open tabs hear it through the
`storage` event (`studio-store.ts` `heardActive`).

**Cost**, on the fake Drive (`engine.merge.test.ts`): nothing while no chat or setting changes, since an unchanged chat is
never rewritten; one head read and one update (55 units) to send a changed chat or settings file; one revision list and
one download (2 units) to pull one. A device that missed N uploads of a file downloads each, at most `MERGE_WALK` (10). It
keeps Drive's revision id of the copy it last merged or sent, so the walk finds its place by id, not by downloading.

## Photos and videos on other devices

A photo's bytes are a vault file, but its record (name, scope, size, description) lives in the Workbench `assets`
store, which does not sync. So the Studio's `components/studio/media-sync.ts` (the engine's `LibraryHooks`) writes each
record to the vault as `.feybon/media/<id>.json` before every pull, only when it changed, and a device that pulls one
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
2. **Root.** The stored folder, else the oldest Feybon made (`appProperties.feybonRoot`), else a new one. Two devices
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

**When** (S6c, the sync recovery point: the owner on #3581, comments 7686051132 and 7686093471): on start, on focus, on
Sync now, at once when the tab is hidden (`flush`), and on a poll: every 10 s while the tab is visible and used in the
last 5 minutes (`POLL_ACTIVE_MS`, was 60 s), every 5 minutes after that, never while hidden. A poll is due an interval
after the last one started, whatever ran between, so typing never pushes it back. A save writes the pending file and
deck.md; 4 s after the oldest edit in it (`PROMOTE_MS`, was 60 s) the tab makes the update file, and that write starts a
cycle 1 s later (`WRITE_DEBOUNCE_MS`, was 2 s), which polls only if a poll is due. So an edit is in Drive about 5 s after
its save, and another device that is open and used sees it within about 15 s (`engine.test.ts`, the recovery point).
A cycle that finds a Drive head it has not seen asks for one more, and no more, so a lagging changes feed never spins
the engine.

**Synced** counts what waits here too: a pending edit file in any tab of this browser is not synced, and the chip stops
saying Synced the moment a save writes one, not at the next cycle.

## The recovery point: "Saved to Drive at"

The account chip's menu says when Drive last held every edit made in this browser (`SyncStatus.savedAt`, kept in the
engine's state and in `localStorage['feybon:drive-saved-at']` for other tabs and a paused tab). A cycle moves it only when
every doc and Library file here is what Drive holds after the push (one another tab wrote while it ran stops it), and
only as far as the oldest edit still waiting in this tab (read before the push reads the journal). A pending file another tab of this browser holds stops it, since this tab cannot know its age. While
sync is paused, offline or stopped, the line adds that later edits stay in this browser until sync resumes. A sign-out
forgets it.

## Leaving a tab

Hidden (`visibilitychange`), the tab promotes every pending edit and pushes at once, with no debounce: 105 to 365 ms to
the fake Drive in Playwright on Chromium, WebKit and Gecko (`drive-sync-live.spec.ts`). Closing (`pagehide`) does the
same, as far as the page lives. In Playwright nothing reached the fake Drive before the page was gone, on all three
engines, whether it closed directly or was hidden first. That is Playwright's close, which also ends the routed requests;
what a real browser sends while it closes a tab is UNVERIFIED (HARD RULE #23), and a `keepalive` request is not open to
it, since the token lives in a worker that closes with the page. So a closing tab promises only what it already wrote
here: the pending file (on every save) and the boot cache. The next start adopts the pending file as an update file and
sends it once sync resumes (a reload pauses sync until a tap, until the token broker ships); a tab that is still open
adopts it too, within a minute, when no tab holds its slot (`DeckVault.adoptLeftovers`).

**Changed 2026-12-18 (#4314; the owner's pick "A′+4: fix everyone", command center event
260d038e-c9df-4e9d-9609-81b2288d53e9, which replaces event a1e178b4). The paragraph above no longer holds: no tab sends on
leave.** A hidden or closing page starts no promotion, and the engine starts no push for it. It does not flush on hide or
on `pagehide`; a hidden `onVisibility` stops polling and drops a push that a promotion just before the hide had armed;
and a push or poll armed while a tab was visible starts nothing if no tab is visible when it fires. The decks promote nothing while their page is hidden: not on hide, not by the promotion timer,
not by a due save, not when the tab that syncs is asked on another tab's beat (`DeckVault` `hidden`). A promotion takes
the vault's next sequence number, a readwrite on the vault index's `meta` store, and on iOS a page frozen or torn down
right after hiding never finished it, which hung the next Studio page's vault open. Two writes still run on a hidden
page: the deck save that the hide's flush makes (the pending file and `deck.md`, on the index's `entries` and `journal`
stores), and, while another tab is visible, the hidden tab that syncs keeps its cycles at that tab's pace (below), with
their pulls and pushes. A cycle already running at the hide runs on. A cycle's push trims the journal, which can write
`verifiedSeq` to `meta`. Shown again, a tab promotes and sends at once (`onVisibility`,
`promoteOnReturn`). A tab closed for good leaves its edits in its pending file, which every tab reads: the tab that syncs
adopts it on its next cycle once a minute has passed since it last looked (about a minute while the Studio is in use, up
to 5 minutes when idle, and only while the tab that syncs is itself visible), or the next Studio page does, on its first
save or deck open. A tab that syncs and stays hidden, on a desktop say, holds its own edits until it is shown again.

**Which tab polls.** One tab of a browser syncs (the Web Lock). Every other visible tab tells it, over a BroadcastChannel,
every 30 s and when used (`drive-presence.ts`), so a hidden tab that syncs keeps the pace of the tab the person looks at:
10 s while that tab is used, 5 minutes when it is not.

**Big files** (over 5 MB, outside `.feybon/`) stay in Drive as a record (`remoteOnly` in the status) until
`fetchRemote(path)` brings them in.

## Measured

On the fake Drive (its unit prices: write 50, changes 100, metadata 5; §6.3), one device for one hour, before and after
S6c (HARD RULE #19; `engine.test.ts`, measured 2026-12-14):

| An hour of | Before | After | Per minute after | Where the after goes |
|---|---|---|---|---|
| A save every 30 s | 18,860 | 60,935 | 1,016 | changes 36,000 (a poll every 10 s), writes 23,300 (an update file, deck.md and its head file per save; compactions), list 1,000, metadata 635 |
| Bursty typing: a save every 400 ms for 20 s, then 10 s still (6,000 saves) | 10,900 | 112,125 | 1,869 | changes 36,000, writes 74,350 (an update file every 4 s while typing, about 720, each later trashed by a compaction: about 22), list 1,000, metadata 775 |
| The Studio open and used, no edit | 6,000 | 36,000 | 600 | changes only |

Two levers set the cost. Seeing another device within 10 to 15 s needs a poll every 10 s while used: 600 units a minute
for every open, used Studio, editing or not, 6 times the 60 s poll. A 5 s recovery point needs an update file every 4 s
while typing, where it was one a minute, and compaction then trashes each one (50 units more per file). The root check of
a young root now runs at most once a minute (`ROOT_CHECK_MS`; it ran every cycle, 16,100 units an hour at S6c's pace).
At about 1,000 to 1,900 units a minute while editing, §6.3's estimates fall: 1,000,000 a minute per project is about 530
to 1,000 people typing at once (was 2,500 to 6,700), and an 8-hour day at 1,000 a minute is 480,000 units, so 400,000,000 a
day covers about 830 people editing all day (was 2,100 to 5,500). These are one device with no downloads, at the fake
Drive's prices; Google's real cost per call is UNVERIFIED (§12).

## Tests

`engine.test.ts` waits on the engines' own `busy()` signal (and each deck engine's, for its promotion timers), never a
fixed count of ticks, and gives each device a seeded id, so a failing seed replays (HARD RULE #32). Green 12 of 12 with six suites at once, twice (#34). The failing arms are
in the PR body. It covers: a new deck carried across and edited both ways; two devices editing offline, both edits kept; an
outside edit adopted once when both devices adopt it; a delete carried, and a deck edited here after another device
deleted it coming back; Library files both ways, big ones left in Drive, no second upload of the same bytes; Synced
only after a poll since focus; paused on sign-out; a full Drive and a trashed folder as states with their ways out;
another account refused; the cadence (10 s while used, 5 minutes idle, none hidden, writes neither adding polls nor delaying them); 429 and 403 `rateLimitExceeded` retried
with seeded backoff and `Retry-After` (seed 7); a reply lost after Drive did the work; the hour's quota units; and a
seeded property test (seeds 11, 23, 37, 41, 53, 67) of two devices editing at random, online and off, converging with
every edit kept exactly once; then what the review trio found: two LF outside edits in a row adopted once each; a
deck.md trashed or moved, a trashed `.feybon/` and a trashed `Decks/` deleting nothing; a deck.md renamed in Drive
staying one deck with no endless re-check; a delete carried by its tombstone and cleared by a deck made again; not
Synced while an edit waits in a pending file; a newer format stopping sync; and the cost of an hour of bursty typing. Compaction (the follow-on slice): a deck past 32 update files compacted to one base, the other device
dropping its copies and sending none back, a new device walking a few files; two devices editing while one compacts,
every edit kept once; a lease another device holds blocking compaction until it runs out; a v1 folder marked with the
new format, on connecting and on a root synced before the upgrade; two compactions in a row leaving one base in Drive
and the other device uploading nothing, for content whose base names sort either way. The recovery point (S6c): an edit in
Drive within 5 s of its save and Synced stopping at the save; another device seeing each edit within 15 s at six points
of its poll cycle; a hidden tab sending at once; "Saved to Drive at" moving only when Drive holds every edit (not while
another tab's edit waits, nor while paused); a deck edited offline after another device deleted it coming back although
its edit went up first; the cost of an hour open with no edit; and a seeded property test (seeds 5, 17, 29, 43, 61, 79;
`S6C_SEEDS=1,2,…` runs others) that closes a tab after a random number of writes (vault writes, Drive calls, the engine's
store), inside a save, a promotion, a pull or a push, sometimes after Drive did the work and before its reply, and
checks that every save that returned is in Drive once after the next start, and a save cut off is there at most once.
`drive-sync-live.spec.ts` drives two open Studios (editor, preview, deck list with a new and a deleted deck, the
Library, the open deck deleted) with no reload, and measures leaving a tab on three engines. `deck-doc.test.ts` covers
`compactDoc` leaving out a pending update and `holds` refusing what a base lacks. Photos: `media-sync.test.ts` (a
record written once, listed on a device that pulls it and not sent back; untrusted fields refused), the engine's Library
records and `keeps`; `media-vault.test.ts` (one file, many names). The review: `outside-review.test.ts` (rows; Apply by
position with repeated slides, deleted slides put back in place, the slide cap; pinned versions), the engine's claim
test. `storage-copy.test.ts`: the words with Drive off, connected and syncing, and connected with sync stopped. Chats and settings (slice 8): `engine.merge.test.ts` (turns both ways online and offline; an upload overwritten
between another device's head check and its upload, recovered; a removal held against a stale copy; a seeded property
test of three devices editing at random, seeds 3, 19, 47; refused copies; a deck delete carrying its chat; the cost;
settings per key, clock skew, resets, new-device defaults, the allowlist), `chat-store.test.ts` §chat sync (the store's merge in one
transaction, shown in two tabs, a concurrent save, a dropped chat, refused shapes, the localStorage store) and
`e2e/drive-sync-chats.spec.ts` (two open Studios: a chat turn each way and a setting, with no reload, on three engines).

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
  press Apply before it, Feybon's text for a chosen slide can land twice (a merge, never a loss). The stand-down check
  narrows this to presses before that pull.
- **An outside edit whose stamp's head file is not found** (its upload failed after deck.md's; the next push retries it)
  falls back to a three-way merge from the doc's text, which keeps local edits but is not idempotent across devices.
- **A closing tab cannot promise Drive anything** (§Leaving a tab): its last 4 s of edits, or more while sync is paused,
  wait in this browser until the next start and a tap. A real browser's close and a real phone's app switch, which hides
  the page and keeps it alive a while, are UNVERIFIED.
- **Each update file is later trashed by a compaction**: about 720 an hour of typing, in the person's Drive trash for 30
  days, among the decks they deleted there.
- **A Studio that is visible but unused for 5 minutes** polls every 5 minutes, so another device's change can take that
  long to show there; focusing the tab polls at once.
- **"Saved to Drive at" waits while another tab of this browser holds an unsent edit**: it never claims too much, but it
  can trail while someone types in a tab that does not sync.
- **A setting another device changed shows at once only where the Studio listens for it** (the callout grid, reader
  views, handle style, the slide picker's view). Others, such as the validation switch, take effect at the next open.
- **A chat dropped here** (its deck deleted) stays dropped when another device sends it, unless the deck is back here.
  A deck brought back by an edit on another device after the delete comes back without its chat on this device.
- **A revision walk applies each older settings copy in turn**, so after an overwrite race an open Studio can show a
  setting step through its older values within one cycle before it settles. Chats merge without a visible step.
- **A real Drive is UNVERIFIED** (HARD RULE #23): every proof here runs on the fake Drive.
