---
status: shipped
summary: Slice 3 of local-first storage, as built. Deck text moves from localStorage into the storage vault in its final form, Decks/<id>.md plus per-deck Yjs files (a base, per-device update files at most one a minute, a per-tab pending file and a head stamp), so sync needs no second migration. Every deck read stays synchronous through an in-memory shelf; a vault deck the tab has not read yet reads as null and its save is refused, so a save before hydration never shrinks a deck. The move reuses slice 2's lock and rewrites its one backup in place through a checked temp file. DECK_DIRECTION local is the move-back. Saves merge three-way, so a stale tab keeps newer text, and a full disk shows the deck-save notice.
---

# Vault slice 3, as built: decks in the storage vault

**Date:** 2026-11-28 · **Design:** `2026-11-22-local-first-drive-storage.md` §6.4, §8, §10 (slice 3) · **Before it:**
`2026-11-27-vault-slice-2-as-built.md` · **Tracking:** #3581

Deck text leaves localStorage for the storage vault, in its final form: the readable Markdown copy plus the Yjs files
§6.4 describes, so sync (slice 6) needs no second migration. localStorage keeps only caches that the vault rebuilds.
The move also ends the silent quota failure: localStorage holds about 5 MB per origin, so decks used to stop saving
long before the disk was full. The vault uses the origin's real quota, and a refused vault write shows the deck-save
notice.

## What shipped

1. **The deck doc** (`docs/src/lib/vault/deck-doc.ts`). This is pure Yjs code with no storage of its own. Each rule
   rests on a spike #3443 finding, and the tests reproduce that finding with a printed seed:
   - **Three-way saves (finding 3).** A tab's save merges against the text that tab last had, never against the doc's
     current text.
   - **Updates that cannot apply (2b-ii).** An update made against history the doc lacks would sit silently in
     `pendingStructs`. The loader checks `pendingStructs` and `pendingDs` after every apply, sets such an update
     aside, and rebuilds the doc without it.
   - **Outside edits (2c-iii).** An edit made outside Feybon is adopted on a fork at the chained base, as a synthetic
     client named by the edit. The test also runs the live-doc version as a control, and the control diverges.
   - **Client ids (2d).** Each device and Web Lock slot gets one stable 30-bit client id.
2. **The deck engine** (`docs/src/components/studio/deck-vault.ts`). It writes each deck's files:

   | Path | What it holds |
   |---|---|
   | `Decks/<id>.md` | The readable copy: the merged doc's text, LF, no BOM |
   | `.feybon/decks/<id>/base-<sha256>.yjs` | The doc the move started from |
   | `.feybon/decks/<id>/updates/<device>-<seq>.yjsu` | One device's edits, at most one file a minute; `seq` comes from the vault's locked counter |
   | `.feybon/decks/<id>/pending/<device>-<slot>.yjsu` | This tab's edits since its last update file, rewritten on every save. Local only |
   | `.feybon/decks/<id>/head.json` | The stamp: deck.md's SHA-256 and the doc snapshot it was written from |

   A save takes the deck's Web Lock. It applies every file another tab wrote, merges, then writes the pending file,
   then the stamp, then deck.md (the other way round until S6c, 2026-12-14: the stamp now names the deck.md it replaces
   as `prev`, so a tab that stops between the two never leaves a deck.md that reads as an outside edit). A tab that takes
   a slot first turns the slot's leftover pending files into update files, and since S6c it also adopts those of any
   slot no tab holds (Web Locks' `query`), so a closed tab loses nothing even while another tab lives.
3. **The shelf.** Its synchronous half and the guard are in `studio-store.ts`. The vault side is in
   `deck-shelf-io.ts` (hydration, each deck's ordered write queue, the move's hand-overs), and the shell's side is in
   `deck-shelf-shell.ts`. Both of those load on first use, to keep the Studio's eager bundle small. Every deck read
   stays synchronous, and vault decks live in memory:
   - **The boot deck** comes from a boot slot before the first paint (at most 512 KB, storage desk D3): the tab's own
     (`feybon-studio-tab-boot-src`, sessionStorage) on a reload, else the shared `feybon-studio-boot-src`, which holds
     the deck last used, for a new tab. See "Each tab's own boot text" below.
   - **Every other deck** loads when `decksReady()` reads the vault, just after the first paint.
   - **The index** carries a `vault` mark per deck, and the vault rebuilds the marks, the list titles and the boot cache
     (design §8).
   - **One waiting save per deck** (#3581, 2026-12-18). A save is a full round trip of vault writes: the pending file,
     the stamp, deck.md, and an update file when one is due. Under load each one took 6 to 8 s, and the autosave
     queued one at every pause in typing. Run one by one, one typed line landed about 35 s after the typing stopped.
     Now a save that has not started yet takes the newer text when the newer save is built on it (its base is the
     waiting save's text), and keeps its own base. A save with another base, such as a rename from outside the
     editor, queues on its own, so its edit is never folded away. A save of the text the vault already holds writes
     nothing: the editor echoing another tab's text back. It is skipped only with nothing in flight for that deck and
     no failed save whose edit still sits in the doc; undoing that edit must still be saved. Anything else queued for
     the deck (a delete, an Undo) ends the merging, so nothing runs out of order. The boot cache still takes every text synchronously, so a leave-time flush is held no
     longer than before.
4. **The move** (`deck-vault-move.ts`). At the first idle moment after slice 2's photo move, and under the same lock,
   each deck still in its key moves into the vault. The move reads the deck back, compares it with the key's text,
   then drops the key in one synchronous step if nothing saved to the key in between. A save that did land sends the
   deck round again with the key's new text, for three tries in all, so a deck typed into during the boot still moves in
   that session (2026-12-23: before, it waited for the next start). A deck typed into at all three is moved again once
   it has gone 2 seconds without a save (2027-01-02), with the lock free meanwhile. A key always wins a read until that step, so a
   dead move leaves the deck where it was.
5. **Another tab's edit to the open deck** arrives as one undo step ("Changes from another tab") when the editor still
   shows the text it was merged from. If the person typed since, the shell saves at once, and the merge comes back
   with their typing folded in.

### Which deck a tab has open is the tab's own (2026-12-18)

Item 5 needs each tab to know its own open deck. `heardDeck` read it from `feybon-studio-active`, a localStorage key
every tab shares and the last tab to switch decks writes. So a switch in one tab made the deck still open in the others
look closed to their vaults: they skipped the live merge and kept no merge base, and the next save from an editor that
never saw the other tab's edit replaced the deck and erased that edit. Shown on the built Studio: tabs A and B on deck
O, tab C switches to deck S, B saves a line, A never shows it, A types, and deck O holds only A's text (3 of 3).

The key now carries one meaning, "the deck last used in any tab", which only decides what a NEW tab opens and which
deck the boot cache holds. Each tab keeps its own deck in sessionStorage (`feybon-studio-tab-deck`, written by
`saveActiveDeck` with the shared key), which survives a reload of that tab and never reaches another; `openDeckId()`
reads it. Before the tab records its own, it answers the deck this page booted on, never the live shared key. Once the
tab's open deck is deleted, it answers "no deck open" until the tab records the next one. Every reader, by meaning:

| Meaning | Readers |
|---|---|
| this tab's open deck | `heardDeck` (live merge and merge base); the shell's caret save on leaving; the voice panel's deck language |
| boot: this tab's deck, else the deck last used | `loadBootDeck`, `loadBootSlide`, `loadBootCaret`; `studio.astro`'s caption and ratio seeds; `paintSavedSlide` |
| the deck last used in any tab | the shared boot slot; the newcomer bake check; storage stats; delete and clear-all, which clear this tab's copy too |
| this tab's open deck, for its next reload | this tab's boot slot (below) |

`docs/e2e/open-deck-per-tab.spec.ts` holds it on Chromium, WebKit and Gecko: the three-tab loss (red on the old build),
a control with no switch, a switch in tab B leaving tab A's typing in A's deck, a new tab opening the deck last used, and
a reload keeping its own deck after another tab switched (red on the old build).

### Each tab's own boot text (2026-12-19)

The shared boot slot follows the deck last used, so once each tab kept its own deck, a reload of tab A after tab C
switched found no text for A's deck. The reload waited for the vault, a square or portrait deck painted 16:9 and then
snapped, and an edit whose save the reload cut off was lost: the vault never got it, and no cache held it
(`followups.d/4344-p1`, now deleted).

Each tab now also caches its own deck in sessionStorage, `feybon-studio-tab-boot-src`, in the same shape as the shared
slot (`{ id, text, v: 1, early? }` since 2026-12-29; see the next section). `writeBootCache(id)` decides by role and size:
- **The deck last used** goes in the shared slot, as before.
- **This tab's deck, when another tab's deck is the last used,** goes in the tab's slot.
- **A deck in both roles** (the usual case) also goes in the tab's slot when it is 64 KB or less (`TAB_SLOT_EAGER_MAX`),
  or when the shared write was refused. A bigger one goes in the shared slot alone, and the tab's slot is cleared.
- **When another tab moves the last-used key off this tab's deck,** this tab hears it (the `storage` event,
  `heardActive`) and copies its open deck's text from memory into its own slot. It copies nothing when the slot already holds that text. The key changes on every slide and caret move, so
  only a change of deck counts.
- **Any other deck** is not cached. So a tab that hears another tab's save no longer moves the shared slot onto its
  own deck. The pre-paint read (`studio.astro`) and `seedBoot` take the tab's slot first and
the shared slot after. For a deck both slots hold, the tab's slot wins, because that text was typed in this tab.

- **Bounded.** One slot per tab, at most 512 KB like the shared one. It lives in the tab's own sessionStorage, not the
  origin's localStorage, and goes when the tab closes.
- **Deleted decks.** A purge or clear-all drops the slot in the tab that deletes. Another tab's slot for a deleted deck
  is never read: a slot seeds the shelf only for a deck the index marks as a vault deck, and the pre-paint reads it only
  for a deck the index lists. The tab's next deck switch overwrites it.
- **A duplicated tab** gets a copy of the slot, as the browser copies sessionStorage. The copy is only shown: the save in
  flight stays the first tab's (next section).
- **A tab iOS Safari restores** has no sessionStorage, so neither its own deck record nor its slot survives. Its address
  does: since 2026-12-20 the tab's deck rides in `/studio/?deck=<id>`, and boot reads it first
  (`2026-12-20-studio-deck-in-the-url.md`). An edit whose save
  Safari's kill cut off is in that page's record in localStorage.
- **Cost, and why the size split.** A sessionStorage write of a big deck is slow on Chromium. Measured in the sandbox's
  Chromium (median of 40, a fresh value each time): about 0.1 ms at 20 KB, 0.4 ms at 100 KB, and 6 to 12 ms at 400 KB,
  against 0.5 ms for localStorage at 400 KB. Writing both slots on every save would add that to each autosave pause on a
  big deck. So a small deck is written to both slots on every save, which is cheap. A big deck's tab copies it once,
  when another tab switches. Only this tab writes its slot, so the slot is parsed once per page and then kept in memory.
- **A big deck in a tab frozen mid-save (closed 2026-12-19, the raise round on #4381).** A tab the browser freezes or
  discards hears no `storage` event. So when the page is hidden, frozen or unloaded (`visibilitychange` to hidden in
  every engine, `freeze` in Chromium, `pagehide`), `onLeave` writes the open deck to the tab's own slot whatever its
  size. That is one write per hide, skipped when the slot already holds the text. Every engine reports the hide before
  it freezes or discards a tab, so a frozen tab's edit is kept for a deck of any size. A tab killed outright, with no
  hide first (a crash), still depends on the eager write, which covers decks of 64 KB or less.
- **Why not one key per deck in localStorage.** It would need a least-recently-used bound, and no tab knows which decks
  the other tabs have open, so the bound could evict a live tab's unsaved text. The per-tab slot needs no eviction.

Held by `docs/e2e/boot-cache-per-tab.spec.ts` on Chromium, WebKit and Gecko. Tab C holds the vault's lock, so tab A's
save cannot land, and A reloads. A paints square at once and shows its edit, and once the lock goes, its save
lands. A second arm types while A's deck is still the last used, then C switches and A reloads. Both arms are red on
the old build. A third, Chromium only, models a discarded tab. CDP freezes tab A mid-save,
A's sessionStorage is copied at that moment, and a fresh page restored with it boots after C's switch. It must show
the edit. A reload of the frozen page itself would not model a discard: Chromium queues the `storage` event and runs it
when the page wakes to unload. The third arm runs twice, once for a deck of 64 KB or less and once for a bigger one. It
dispatches the hide first: headless Chromium keeps every page visible, so `visibilitychange` is dispatched with
`visibilityState` reading hidden.
Both runs are red on the base build. `boot-cache-per-tab.test.ts` covers the slot's bound, the size cap,
deletes, the hide-time write, a refused sessionStorage, the tab slot winning over the shared one for the same deck, and the
hand-off of a deck switched away from mid-save.

### What a page typed, until the vault has it (2026-12-29)

Two tabs on one deck lost or doubled lines when a save was slow or a tab closed in the middle of one (#4617, #4618,
#4660, #4661, #4728). There were two causes. A new page took a closed tab's slot, and with it its Yjs client id, so two
different edits got the same item numbers and Yjs dropped one. And a page that started from another tab's startup copy
saved that tab's text as its own edit.

**Each opening of a deck has its own random client id.** The slot still names the pending file, not the writer.

**What a page typed is written to localStorage in the save's own turn**, under the page's name (new on every load):
- `feybon-studio-typed-<page>-<deck>`: the Yjs updates the vault does not have yet.
- `feybon-studio-early-<page>-<deck>`: what was typed before the deck's Yjs doc was open here, as text steps (the
  letters that changed) on a named state. `playSteps` gives the letters ids from the record, so whoever puts the steps in, and however often,
  makes the same letters. This half is in the Studio's first load, so it has no Yjs (1.3 KB).

A page saves its own record. Another page takes it in only once the page that wrote it has closed: each page holds the
Web Lock `feybon-tab-<page>` from its first use of the store, and an open tab waits on that lock to pick up what a
closing tab leaves. A record goes at the first landing 10
seconds or more after a page saw its owner closed, once the vault has it; until then it can be put in again and changes
nothing. One that fits nothing goes after 7 days. With localStorage full, the
startup copy makes room, then the tab's own sessionStorage takes the record.

**iOS keeps what is written as the page is hidden, in the Simulator** (`docs/scripts/ios-safari/storage-probe.mjs`, 53
readings on iOS 26.2). In no run did Safari lose an entry the page said it had written on `visibilitychange`, at 400 KB
too, with Safari killed at once, 1 s or 5 s later. `pagehide` did not run on an app switch or behind another tab, so the
save on `visibilitychange` (`use-local-save.ts`) is the one that counts there. Not shown: a closed tab, and a real iPhone,
which has less memory and freezes pages in the background.

**A startup copy is shown, never saved again.** It carries how its text was made (`early`) when that is known. A page that
shows another tab's unsaved line uses this for two things:
- It ignores a file that lacks the line, because that file is older than the screen.
- An edit there, such as deleting the line, goes in as steps on that exact state, so it reaches the other tab's letters.

**An edit names the state it was typed on, never only the text.** Two states can read the same: a line deleted and put
back has new letters. A page that does not know the state names the text, and the first page to put the edit in works the
state out: deck.md if it still is that text, else the deck's first version. It notes that state in an entry of its own,
`feybon-studio-early-at-<page>-<deck>`. It never writes the closed page's own entry again: Firefox and WebKit can show
that page's last words up to 1.5 s late, and a second write would lose them. A state that
already has the edit's own letters is never the one: another tab took the edit in and its line was deleted since.

**A new deck starts empty, and is saved at once.** Its first version is the empty text, and what is typed first goes on top
as steps, like any later edit. Before, the text typed first was the first version, so two pages that began one new deck
made two, and text deleted since could come back. An empty first version still has one letter, put in and taken out: the
edits hang on it, so they fit this deck and no other history. A built-in deck nobody saved has a text of its own: that is
its first version, and the first edit goes on top as steps too.

**A save keeps every letter that did not change** (`stepsOf` in `text-steps.ts`, `applyEdit` in `deck-doc.ts`). The editor
hands over the whole text. The save used to write a changed line again as a new line, so two tabs that typed on one line
each wrote it, and it stood there twice. Now lines that are in both texts stay, a line that changed keeps its letters, and
only what was typed goes in. Lines are paired by how much of the old line is left in the new one. A line that was parted, or
two that were joined, is compared word by word instead. A deck's first version and an edit from outside keep the old way
(`applyLineDiff`): two devices, perhaps on two versions of the code, must make the same letters of them.

**What two pages type at one place has a fixed order** (`idFor`). Yjs puts the lower client id first. A page has several,
side by side: a whole line stays ahead of what is typed at the start of the next one, and a line put below the last one stays
below what is typed at the end of that.

**What is typed on a line that another page takes out stays, on a line of its own** (`markId`, `markEmpty`). A line that goes
whole leaves a mark in its place: a letter put in and taken out again, which no text shows. The break goes there.

**A step that only takes letters out is counted** (`cutsId`). New letters carry their page's name, so a record's typing is
never put in twice. A letter that went carries nobody's name, so a step that only deletes was played again on a later state
with the same text, and took out what had been typed there since. Each such step now leaves one entry in a second list of the
same doc.

**A merge that runs two lines together gets its line break back** (`appliedApart`, `partLines`). Two pages can type on one
empty line, or one can take out the break the other's line stands on, and Yjs then puts "one" and "two" side by side:
"onetwo". A save writes whole lines, so letters on one line are always one run of one page's; two runs side by side had a
break between them. It goes in wherever another page's letters come in: from its record, from the deck's files, from an edit
made outside. A line that already read so before is left alone, and so are two people's letters inside one line. The break goes right behind the last letter of
the first line, ahead of what was deleted there, and its client id is made from the two items it stands between. Yjs brings
pages to one text only when an item names the two it was put between. A page that knows of fewer deleted letters can make a
second break beside the first: at worst an empty line, never two texts.

**One change that comes to two tabs is there once** (`onlyOnce` in `deck-doc.ts`, `oneIsMore` in `text-steps.ts`). With one
live session open in two tabs of a browser, both save what the other person typed. A change that is whole in both goes in
once. So does a text that one tab has up to a later letter than the other, when what they share is a whole word or more than
7 letters. Not covered: a short word that stops half typed in one tab, and a text that arrives letter by letter in one tab
and whole in the other. `main` does worse in both.

**A guest's last words outlive a reload** (`takeLeft`, `bringBack` in `live-controller.ts`, #4710). The page leaves its copy
of the session's doc behind when it goes. Three texts meet when it comes back: the one the page left with, the session's, and
the deck's. What the page had typed goes into the session, then what the deck got since (`typeIn`). Another tab can have saved
in the deck what the session has too: that goes in once. What the deck lacks stays in the session, for the deck can be the older
one. A guest who may only view keeps it in their own deck. A deck that is older and has another word in one place puts that
word back. It takes a browser so full that the page could write neither the deck nor its record before it went.

**A big paste is compared for a fixed amount of work** (`WORK_MAX` and `ALIKE_MAX` in `text-steps.ts`). The limits count words
and letters, not time, so every page makes the same letters. Past them, as with 50 KB pasted over 50 KB, a line that changed
goes out and comes in whole. Words another tab types in
such a line at that moment stay, as a line of their own.

**What a joined session puts in the editor is noted as shown** (`saveSharedCopy`, #4884). Otherwise the next save is merged
from the text before it, and puts the same slide in again.

**What still shows text twice:** one tab moves a line or a slide, and another types in it at the old place. The moved text is
new letters, so what the other typed stays at the old place. No words are lost, and `main` does worse in the same orders.

**What can still look odd, with no letter lost:** two tabs that type on one empty line can share it, letters typed exactly
where another tab deletes or puts in whole lines can end up at the start of the next line, and a letter one tab deletes from
a line another tab writes again can come back. Each is under 1 in 1,000 random runs.

**A startup copy can hold words the store refuses.** The tab that typed them is still open and the browser is full. Then the
files are older than the screen, so the page keeps the copy (`borrowed`, `textWith` with `waits`) until that tab has room
or closes.

**A page remembers how the text on its screen was made, not only the newest text.** Until the editor listens, the screen can
show an older text than the page's store. The next keys stand on what is on the screen. Before, they were kept as typed on a
text with no state, which no later page could place.

**A startup copy can be behind its page's doc.** Another tab's line comes into the doc a moment before it is on the screen.
The copy then names the doc's state and the step from that text to the one shown (`view`). What the next page types on the
copy goes in as a save from a stale tab does, with the same letters in every tab. Before, such a copy named no state: a
line typed on it waited for a text that never came back, and went after 7 days.

**An edit's first version is the text its record stands on**, not the text the page opened: that one can hold the words of
pages that closed, which are in the record as steps.

**A delete clears only the records it saved to the Trash with the deck.** One that shows here only after that stays.

**Copies an older version left** (`base`, no `v`, and `feybon-studio-unsaved`) have only text, so they cannot be put in
twice safely. The first landing asks each one once: it goes in if the deck still is the text it was typed on, in deck.md
or in the doc files, and it is removed either way.

**Going back to an older version** hides what is only in a record: that version does not read them. On the next start of
this version the line is there again, unless its record stopped fitting and 7 days have gone by.

**A page that comes back to the front looks again** (`comeBack` in `deck-shelf-io.ts`). iOS stops a hidden tab, so it can
miss what another tab said. Each deck is read again, an edit the vault refused is tried again, and the records of pages that
closed meanwhile are waited for.

**A line is on the screen only once the page's own doc has it** (`hear`). A line shown straight from a file, with the doc
still without it, could not be deleted: the delete found nothing to take out, and the line came back with the next read.

**What a page hears while it can't show it is read later, never dropped.** A landing can have read the vault before the
change, and a deck on its way to the Trash shows nothing. Both note the deck in `missed`, and it is read when that work ends.

**A listed deck with no file is made from its closed pages' records** (`unborn`, `fromRecords`), by whichever page starts
next, on that deck or another.

**What stays:** two tabs that type at the same spot at the same moment keep both words, in either order. In a browser
without Web Locks every page looks closed, so a record can be taken in early.

Held by `two-tabs-start.test.ts` (with letters typed at random, and decks the version before saved), `text-steps.test.ts`,
`deck-vault-beside.test.ts` and `deck-vault-tabs.test.ts` (random orders of up to three
tabs, with hiding, deletes, Undo and refused writes), and by `docs/e2e/two-tabs-one-text.spec.ts` in Chromium, WebKit and Firefox.

## The guard: a save before the shelf has the deck (storage desk must-fix)

Before `decksReady()` has read the vault, a vault deck the boot cache does not cover reads as null. **`saveSource`
refuses that deck.** The refusal happens before anything is queued, so it never reaches the vault and cannot write a
canonical or empty text over the real deck. The failing arm: drop the guard and
`deck-vault.test.ts` "is refused and never shrinks the stored deck" goes red.

These callers wait for the shelf: the shell's deck switch (`loadDeck`), `packWorkspace`, the restore, and the boot
deck itself when it was too big to cache. These callers read synchronously and may see null for the moment before
hydration, which is harmless because a save from them is refused:
- `Library.tsx`: the other decks' sources, and the asset-rename rewrite. It is slice 4's file and was left untouched.
- `GeminiVoicePanel.tsx`: the active deck, which is always loaded.
- `StudioShell.tsx`: `deckSourceFor` on a deck delete, and the share import. Both run on a person's action, after
  hydration in practice.

**A built-in deck nothing has saved (#4603, 2026-12-27).** It has no shelf entry, so nothing named the text a tab's
editor derives from. A tab took the other tab's first save as its own base, never showed it, and deleted it with its
next save. `deckSourceFor` now records the text this tab opened (`openedText`), and the first save and the first text
heard merge from it. A saved deck this tab has not read has no text to record: `sourceToOpen` opens it as waiting, with
no editor, and its saves are refused until `deckSourceFor` hands its text over (#4725). When the vault turns out to hold
no file for it, the text handed over is its starter, recorded like any other.

**A new deck still in its key (#4728, 2026-12-29).** Until the vault has been read, a new deck's text is in its localStorage
key, and every tab that has it open saves there. Five things took another tab's line away in that window, on main too:
- a save wrote this tab's whole text over the key. It now adds what was typed here to what the key holds (`bothTyped`);
- the tab that moved the deck into the vault took the key's text as its own without telling its editor
  (`takeDeckIntoVault`). It now tells it, as for a text heard from the vault;
- a deck made here never recorded what its editor shows, so its saves had nothing to compare the key with (`createDeck`);
- a tab read the shared startup copy only at its first save, and took another tab's text there as what its editor showed
  (`seedBoot`). A tab that has the deck open keeps the text it opened;
- a tab passed over what the vault said while the key was there, and nothing told it that the key had gone. The `storage`
  event for the removed key now makes it read the deck.

Held by `two-tabs-start.test.ts` "a deck still in its key, any order": on main, 216 of 300 orders lose or bring back a line.
When both tabs change the same lines in the key, the other tab's stand and the lines typed here follow them, so a line one
tab deleted can stay.

## Storage desk D1: the one backup, refreshed

Slice 2 wrote ONE backup, `.feybon/backups/before-vault.zip`, and it holds the decks as they were when the photos
moved. Before the first deck moves, the deck move rewrites that same file with today's workspace. `packWorkspace`
reads photos from the vault, so the new zip holds everything the old one did. Each of the desk's three conditions has
a test:
- **Temp file first.** The zip is written to `before-vault.zip.tmp`, read back and checked by SHA-256, copied over the
  backup, read back and checked again, and the temp file is removed. A vault write replaces a file only once its new
  bytes are stored, so the device is never left with no backup or a half-written one.
- **A failed rewrite stops the move.** Whether the pack fails or the vault stores a torn copy, the old zip stays and
  every deck stays in its key.
- **A deleted backup stays deleted.** If the person deleted slice 2's backup, no new one is written.

`feybon-deck-move-backed-up` marks the device once the rewrite has happened. The test "the rewritten zip still holds
a photo slice 2 moved into the vault" runs the real `packWorkspace`.

### A closed page is not a dead move (found by the bench, 2026-11-28)

The move counts each start it has not finished (`feybon-deck-move-attempt`) and stops for good after three
(`MAX_DEAD_ATTEMPTS`), so a pack that runs out of memory does not pack the whole workspace on every start (C5). The
refresh packs every photo too, so with a big library it takes seconds. On the real build, `storage-bench`
`everything` (40 decks, 58 MB of photos, CPU ×4) reloaded inside that window, counted three deaths and kept all 40
decks in localStorage for good.

Now a page that closes while a move runs (`pagehide`: a reload, a closed tab) puts the count back, in both moves
(`forgiveAttemptOnLeave`, `media-vault-move.ts`). A crash or an out-of-memory kill fires no `pagehide`, so it still
counts. Measured on the same run: after 8 short visits the count is 1, and the decks move the first time the page
stays up for about 20 s. The price: until the move lands, every start packs the backup again. In the bench's loop
(a reload every 7 s at CPU ×4) that adds about 0.4 s to `everything`'s median first slide. A device where slice 2's
photo move already gave up under the old rule is cleared once (`feybon-media-move-attempt-reset`): it gets one fresh
set of attempts, and a move that really crashes stops after three more, as before. The deck move is new in this
release, so no device has an old deck count to clear.

A visit that held a move for `HUNG_MOVE_MS` (5 minutes) without finishing it still counts when the page closes. A
move that hangs (a vault call that never settles) holds `MEDIA_LOCK` for the whole visit, and the deck move waits
behind that lock; without the limit, one hung photo move would keep every deck in localStorage for good (found by the
post-trio checker, 2026-11-30). The one-time reset writes its mark first and clears the count only if the mark reads
back, so a localStorage too full to take the mark never clears the count on every start.

What the cap no longer catches: a pack that is slow but never crashes, on a device where the person always leaves
before it ends, now packs again on every start with no cap (the deck move has no size gate like the media move's
`MAX_MOVE_BYTES`). And some leaves still count as deaths: an OS that kills a background tab (iOS Safari, an Android
discard) fires no `pagehide`. A page restored from the back-forward cache keeps the handed-back count for the rest of
that attempt. Without Web Locks (the `defaultLocks` fallback), two tabs share one count, so one tab's `pagehide` can
hand back over the other's attempt: that tab's crash goes uncounted, once. No data is at risk.

## Where it departs from the design, and why

- **Paths are ids** (`Decks/<id>.md`), as slice 2's media are (storage desk D2). The design's human names arrive with
  sync, as an index-only move.
- **A pending file per tab.** §6.4 allows at most one update file a minute, but a tab can close between two of them.
  The pending file holds those edits under the tab's real client id, so there is no re-adoption and no duplicated
  text.
- **No base for a new deck.** Its first update holds the whole text. Compaction, and the lease that elects who
  compacts, stay in slice 6. Until then a deck's update files grow by at most one a minute of editing.
- **A boot cache newer than the vault** means a save the tab could not finish. The cache is only shown. The edit itself is
  in that page's own record, and any page can put it in (see "What a page typed, until the vault has it").
- **Outside-edit adoption runs only on open** (a deck.md that differs from the doc and from its stamp). Walking Drive
  revisions is slice 6's work.

## Undo: the move-back

The design is the same as slice 2's (§8, "Undo is a move-back"):
- **The setting.** `DECK_DIRECTION` in `studio-store.ts` ships as `'vault'`. Set to `'local'`, the Studio saves decks
  in localStorage again, and `moveDecksOutOfVault()` moves each vault deck back at boot.
- **Per deck.** It writes the key, reads it back, then removes the deck's vault files. A deck whose key cannot be
  written (a full localStorage) stays in the vault and stays readable. The count of such decks is kept in
  `feybon-deck-move-back-left`.
- **Per browser.** `feybon-deck-storage: local` in localStorage turns the way back on for one browser, for support
  and for the e2e.
- **Undoing the slice is two releases:** the `'local'` release, then the code revert. The revert keeps the shelf's
  vault reader (`decksReady`, `deck-vault.ts` `readAll` and `readDeck`) for one more release, for devices that never
  opened the Studio during the `'local'` release.

**Two known edges, each no worse than main.** main keeps a deck in one localStorage key, and no tab hears another
tab's deck save, so the last save wins.
- **A tab still running pre-slice-3 code** writes a deck's old key after the move. That key wins the next read, and
  the next move takes it in as a replacing save. This is main's last-save-wins. Driven: `deck-vault.spec.ts` "a
  pre-slice-3 tab that writes the old key" on Chromium, Linux WebKit and Gecko, and its unit twin, which goes red
  if the vault's text wins the read or the move skips the key.
- **One boot cache per origin (2b).** A save that a reload cut off survives in the boot cache (since 2026-12-19, in the
  tab's own slot too, so another tab's switch no longer drops it). But if another tab
  saves the same deck before this tab reopens, the cache's base no longer matches and the other tab's text wins
  ("lets the vault win when another tab saved after the cache's base"). On main, tab B's save replaces tab A's
  edit even when A's save was NOT cut off ("on main's storage, tab B's later save replaces tab A's edit"), and in
  the vault the same two saves merge. So the vault loses that edit only when the save was cut off and another tab
  saves first; main lost it whenever another tab saved later.

## Proof

- **Unit tests.** `deck-doc.test.ts` has 11 tests, seed 20261128 (`DECK_DOC_SEED` reruns one):
  - stale-tab saves: 300 trials, 0 newer edits lost, 0 of the stale tab's own edits lost; the naive control lost more
    than half;
  - outside-edit adoption: 200 trials, 0 divergence on the fork; the live-doc control diverges;
  - a seeded many-tab convergence run.

  `deck-vault.test.ts` has 35 tests: the move, the guard, D1, a closed page during the move, saving, the pending
  file, outside edits, a full disk, the cut-off save, and the move-back. The full docs unit suite is green.
- **e2e.** `docs/e2e/deck-vault.spec.ts` has 5 tests × `desktop` (Chromium), `webkit-phone` (persistent profile) and
  `gecko` = 15 of 15 green. Each test uses a persistent profile, and each wait is on a signal; the vault holding the
  text is read from the index record's SHA-256.
- **The full disk** is REAL on Chromium (`Storage.overrideQuotaForOrigin`) and **INJECTED** on WebKit and Firefox.
  Firefox keeps a 10 GiB quota whatever `dom.quotaManager.temporaryStorage.fixedLimit` says (measured on three
  profiles), and Playwright offers WebKit no quota control.
- **iOS Safari: UNVERIFIED.** `webkit-phone` is Linux WebKit, not iOS. No macOS dispatch was made.
