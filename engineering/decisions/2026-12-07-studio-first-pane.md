---
status: shipped
summary: >
  A phone opens an empty deck in Compose and a deck with slides in Preview, decided before the first paint from the deck
  text already in storage; a reload of the same deck returns to the pane the author left. The pre-paint shell draws the same pane, the start grid sits at its final place with four tile
  boxes from its first frame, and switching decks applies the same rule.
---

# The pane a phone opens a deck on (2026-12-07)

## The owner's report

"there is some real jank in the studio when you create a new deck on the phone and then refresh. it looks preview is first
rendered and then compose is show. my take is with a new deck we always start with compose. for existing deck we start in
preview. we need to hold the line and still be performant."

The owner's iPhone recording (Safari, dark) showed, on each reload of a new deck: Preview for a few frames, then a flip to
Compose; then the start grid's heading over Compose's line, the first tiles missing, and the grid jumping down as they
arrived.

## Root cause

Measured frame by frame on a phone-sized WebKit (iPhone 13 profile, the built site), reloading a new deck:

| Time | Before | After |
|---|---|---|
| first paint (about 0.1 s) | the shell draws **Preview** | the shell draws **Compose** and the grid at its place |
| app's first frame (0.5 to 0.9 s) | Compose; grid heading at 186 px, no tiles | Compose; grid heading at 258 px, four tile boxes |
| Compose's line arrives (+0.1 to 0.15 s) | line bottom at 230 px, **over** the heading | line bottom at 230 px, above the grid |
| a beat later (+0.2 to 0.3 s) | grid **jumps 72 px** down to 258 px | nothing moves |

Three causes:

1. **The phone's pane started on Preview.** `mobilePane` defaulted to `'preview'`, and an empty deck moved to Compose only in
   an effect, once its text had loaded. The pre-paint shell in `studio.astro` drew only Preview's bands on a phone.
2. **The grid was placed at a guess.** It sits under Compose's empty line, but Compose builds its editor in a passive
   effect, after the first paint. Until the line reported its edge, the grid sat at a fixed 56 px, over where the line
   then appeared. The report waited for a `ResizeObserver`, 200 to 300 ms later under the boot's long tasks.
3. **The tiles had no box until the catalog loaded.** `startPicks` returned nothing, so the list was empty and grew when
   the catalog arrived.

## The rule, and how it is decided

`docs/src/components/studio/boot-pane.ts` holds it: `bootPhonePane(text)` is Compose for an empty deck (`isBlankDeck`,
the Studio's one emptiness rule: nothing but whitespace after the front matter) and Preview otherwise. Text the tab has
not read yet (a vault deck with no boot cache) is Preview, and the shell's existing effect moves an empty one to Compose
once it arrives.

- **The app** decides at its first render, from the deck text it already has synchronously (`deckSourceFor`, gated by
  `deckLoaded`).
- **The pre-paint seed** decides from the same stored text (the legacy source key or the boot cache). It cannot import,
  so `BLANK_DECK_RE` carries `isBlankDeck` as one pattern through `define:vars`, and `boot-pane.test.ts` holds the two to
  the same answer on 20 cases, front matter, BOM and CRLF included. On a phone (not a landscape phone) it sets
  `data-ssr-pane="edit"`: the bar lights Compose and the preview's bands are hidden.
- **Opening another deck** (the switcher, or the deck after a delete) applies the rule afresh.
- **`?new=1`** (the home page's "Start a deck", the installed app's "New deck") makes its deck before the first render
  (`newDeckFromQuery`, once per page load, cached because StrictMode runs initializers twice), so the Studio boots on
  the new, empty deck. It used to boot on the last deck and make the new one in an effect after mount: the owner's
  second recording showed "Q3 Board Review" in Preview, then the flip to the new deck in Compose. The seed reads the
  same query and draws the new deck: Compose and the grid on a phone, the title "Untitled deck", and nothing of the
  last deck (no remembered pane, ratio or saved slide).
- **Tablet and desktop keep their pane.** Both panes are on screen in Write, and the Read/Write/Craft dial still moves
  only when the author moves it. The grid's placement (below) applies at every width: it no longer draws at a guessed
  56 px over the line.
- **The shell draws the grid only where the app will:** in Compose, off the Read stop (`data-ssr-src` and `data-ssr-read`
  hide it), and the seed clears its attributes when it re-runs on a resize past the phone width.

## The grid's place

`START_TOP_KEY` (`lattice-studio-start-top`) remembers where the grid last sat: the editor pane's width, the grid's top
in the pane, and its top in the window. At the same width, the app places the grid there before Compose's line exists,
and the seed draws a copy of it there (`EmptyDeckStartSkeleton`: the same words, four `TileSlot` boxes and the link, in the
grid's own classes). At a width with no record (a first visit), both start from `START_TOP_FALLBACK`, measured on the
built Studio: 128 px under the pane's top on every phone width tried (320, 390, 430; WebKit and Chromium), 164 at
tablet width and 133 at 1440 on desktop, where the edit bar's wrapping makes it a first guess that Compose's line
corrects. An earlier cut drew nothing until the line arrived, and on the deployed preview a first visit to "Start a
deck" showed an empty pane for 6.6 s. If
Compose cannot build its editor at all, it reports no line, so the grid is not drawn beside Compose's failure notice. Compose
now measures its line as soon as it builds its view, and observes the slide it finds there.

## UI/UX review

At the owner's request, one independent senior UX review checked the rule against Keynote, Google Docs and Sheets, Notion,
Apple Notes and mobile edit-versus-view conventions. Its verdict was to adopt the rule with refinements. This change ships
the parts nobody disputes: an empty deck opens in Compose, a deck with slides in Preview, switching applies the rule, the
pane never moves by itself mid-session, and tablet and desktop are unchanged.

**The owner's answer, "B" (2026-12-07 ~00:40 UTC, via the command center): the rule plus restore on reload.** A reload of
the same deck on the same device returns to the phone pane the author left; opening or switching to a deck applies the
rule afresh. `PHONE_PANE_KEY` (`lattice-studio-phone-pane`) holds one `{ deck, pane }` record for the deck on screen,
written on a phone whenever the pane or the deck changes. The app's first render and the seed both read it before the
rule. A deck with slides left in Compose reloads into Compose: the shell draws the editor's own skeleton, full width,
in place of Preview.

## Speed

The preview path is untouched: a deck with slides boots as before (the same pane, the same shell, the same saved slide).
An empty deck skips Preview's first paint entirely. Measured on the built site, this branch against `main` built the same
way, interleaved on one quiet machine:

| Phone reload, Chromium 390x844, CPU 4x (3 rounds x 5) | `main` LCP | this change |
|---|---|---|
| empty deck | 1760 to 1944 ms | 436 to 520 ms |
| deck with slides (welcome) | 364 to 392 ms | 340 to 428 ms (noise) |

| `frame-bench.mjs`, desktop newcomer, CPU 4x (2 rounds x 5) | `main` | this change |
|---|---|---|
| LCP | 3348 / 3632 ms | 3292 / 3612 ms |
| FRAME patch | 2.0 / 1.6 ms | 1.9 / 2.0 ms |
| FRAME restyle | 189 / 227 ms | 204 / 220 ms |
| FRAME write | 234 / 241 ms | 241 / 214 ms |

**Read the empty-deck LCP for what it is.** It falls because the shell's copy of the grid (its heading) becomes the
largest paint at first paint, where before the largest paint was the app's grid after hydration. The app is usable no
sooner: the shell's hand-off to the app is about 1.7 to 1.9 s on both builds (the 🎨 CSS desk's note on what LCP
measures on `/studio`). The win is that the first frame is the right pane; it is not a speed win.

The page's HTML grows by 1,167 bytes gzipped (the shell's copy of the grid). `main` itself is past the committed frame
baseline (LCP 2519 ms, restyle 38 ms): that predates this change and belongs to the CSS desk's LCP work. The bench had
been failing every run since Compose became the default; `main` has since fixed it (it opens the Source editor before the
load). The numbers above came from this branch's interim fix, which read LCP in Compose, run the same way on both builds.
