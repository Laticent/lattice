---
status: shipped
summary: >
  A Studio tab's deck now rides in its address, `/studio/?deck=<id>`. iOS Safari restores a killed tab's URL, and a
  background tab it dropped to save memory, but not its sessionStorage, window.name or history.state (a probe on the
  owner's iPhone, 2026-12-20). So every restored tab opened the deck last used in any tab. The store boots on the
  address's deck first, keeps the address current with `history.replaceState`, and the pre-paint reads the same id.
---

# The Studio tab's deck lives in its address

**Asked** (owner, 2026-12-20, command center event `44b0fada-1197-4b35-99ba-9cd63af49a6c`): "?deck=<id> (Recommended)",
answering: the address names the deck it shows; a bookmark reopens that deck; the id is a random key stored only on
your device, so opened on another device it shows the normal start.

This is part of PR #4381 (each tab's own boot text). That PR and #4344 (each tab keeps its own open deck) stored the tab's
deck in sessionStorage. Both failed the owner's iPhone check: after Safari was killed and reopened, both tabs opened tab
B's deck (event `8972a942-ed30-808a-9192-6ca0a769aa36`).

## What was measured

A probe page (removed again in this PR) gave each tab a random label and wrote it to four carriers on every load:
`window.name`, `history.state`, `sessionStorage` and the URL (`?t=<label>`). Each load read all four before it wrote
them, so each line showed what survived the tab's previous load.

On the owner's iPhone, normal browsing, iOS Safari (event `4f03d254-8212-805d-95f2-68c05f5ecfed`):

| When | URL `?t=` | `history.state` | `window.name` | `sessionStorage` |
|---|---|---|---|---|
| Before the kill, a background tab Safari had already reloaded | kept | lost | lost | lost |
| After Safari was killed and reopened, both tabs | kept | lost | lost | lost |

So the URL is the only per-tab carrier iOS Safari keeps, both across a restart and when it reloads a background tab on
its own. `history.state` would have kept the address clean; it does not survive.

The first failed check was in Private Browsing (event `7237b28e-d9ed-8af6-a356-9e9db9d4e993`). Closing a private window
wipes localStorage and IndexedDB too, so the Studio showed the welcome deck. That is expected in a private window. The
"reduce advanced privacy protections" banner appeared only there.

## The decision

- **The address names the tab's deck.** `studio-store.ts` `setTabDeck` writes `?deck=<id>` with
  `history.replaceState(history.state, …)`. It keeps every other param, the hash and the overlay-back marker in
  `history.state`. Deleting the open deck, or clearing all decks, drops the param.
- **The address's text never becomes an id.** `urlDeckId` checks the param against the deck-id shape and returns the id
  as the deck index stores it, or undefined. CodeQL traced the raw param 269 steps into a plugin lookup
  (`js/unvalidated-dynamic-method-call`, alert #1566, `lib/core/plugin-ctx.js:157`); the store now hands on only ids
  this device made. The pre-paint's `tabAct` applies the same shape check.
- **Boot reads it first.** `bootCandidates` is, in order: the address's deck, this tab's sessionStorage record, then the
  deck last used in any tab. The address carries an id only, so it borrows the slide and caret from a record that names
  the same deck, else opens at the first slide. An id this device does not have (another device, a deleted deck) is
  skipped, and `loadBootDeck` points the address at the deck that did open.
- **The tab's record follows the deck that opened.** When the boot deck is not the one the tab's sessionStorage names (a
  restored tab, a bookmark opened in a tab that had another deck), `loadBootDeck` records it. `openDeckId` keeps reading
  the tab's own record first, so the address never outranks it after boot.
- **Back and Forward re-assert the address.** A panel's history entry (`overlay-back.ts`) copies the address it was
  opened on. A deck switched while that entry is current would be undone when Back closes the panel. A `popstate` and
  `pageshow` listener points the restored entry at the deck open now.
- **The pre-paint agrees.** `studio.astro`'s `tabAct` reads the same order, checked against the deck index, so the shell
  draws the deck the app will open. With no copy of that deck's text, the ratio comes from the size the deck's last save
  recorded in the list-title mirror (`lattice-studio-list-titles`, a third field written only when the deck names a size).
  An entry written before this field existed learns it the next time its deck is opened (`writeBootCache`).
- **`?deck=` alone is not a query.** The newcomer bake, the shell's deck caption and the saved-slide copy turn off for a
  link to another deck or a lesson. They now ignore a `deck=` param on its own, so a returning tab keeps its fast first
  paint.
- **The service worker refreshes the offline page from it.** `sw.js` never stores a query-stringed page (the OAuth
  `?code=` callback). Every Studio tab now carries `?deck=`, which would have frozen the offline copy of `/studio/`. A
  navigation whose only param is `deck=` is stored under the bare path instead.

## What it does not do

- **A save in flight when Safari is killed is still lost.** Its text lived only in the tab's sessionStorage slot, which
  Safari drops. The address brings back the deck and every save that landed.
- **The id opens nothing elsewhere.** A deck id is a local key, its creation time in base 36 plus four random
  characters (`deck-<time>-<xxxx>`). A shared or bookmarked address on another device falls back to the normal start, so
  the param leaks no content, only when the deck was made.
- **Diagnostics now show the param.** A feedback report's Page field and the crash sentinel's "(with query params)" note
  include `?deck=<id>`.

## Evidence

- e2e `boot-cache-per-tab.spec.ts`, "a tab restored from its address without its sessionStorage reopens its own deck":
  tab A on a square deck, tab C switches to another deck, A's address reopened in a new page (empty sessionStorage).
  A opens its own deck with its saved edit, and the shell paints it square at once. Red with the address read removed
  from the store and the pre-paint.
- Unit: `studio-store.test.ts` (boot order, slide borrowing, unknown id, history.state kept, delete drops the param,
  Back after a deck switch in a panel, a bookmark over another deck's sessionStorage, size in the mirror),
  `prepaint-tab-act.test.ts` (runs `tabAct` from `studio.astro` and holds it to `loadBootDeck`), `saved-slide.test.ts` (`?deck=` alone still paints), `sw-fresh-catalog.test.ts` (stored under
  the bare path; any other query never stored).
