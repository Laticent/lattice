---
summary: Why each door in the Studio froze the page, what fixed it, and the five habits that keep it gone.
status: shipped
---

# Opening anything in the Studio, without a freeze

2026-12-27. Part of [#4591](https://github.com/Laticent/feybon/issues/4591). The numbers, base against new, are in
[#4605](https://github.com/Laticent/feybon/pull/4605); `docs/scripts/open-bench.mjs` measures them again.

A freeze here is one long task: while it runs, a press, a key and a scroll all wait. Every number below is at 4x CPU
slowdown on the 40-slide list deck.

## 1. What froze, and what fixed it

| Cause | Where it showed | Fix |
|---|---|---|
| An inherited custom property written on `<html>` restyles every element | every panel | write it only when it changes; the scroll-lock one is registered as not inherited (`ui/tokens.css`) |
| An open flag in the Studio shell's state renders the whole shell | Share, Settings, History, Feedback, search | the flag lives in a small store the shell does not read (`open-gate.tsx`) |
| A docked pane has to render the shell, as one urgent update | Coach, Chat, Deck scope, Library, Lenses, the map | the press is a React transition, which React cuts into short pieces |
| The settings dock learned its column through state, so it rendered twice, the second time inside the commit | Deck scope | the column reaches it through a ref (`settings-dock.tsx`) |
| A closed list mounted every row to show one label, also inside the commit | Deck scope: a dozen lists, 280 ms | an untouched list draws its chosen row and nothing else (`ui/select.tsx`) |
| Present added and removed two sheets, one matching a bare attribute | Present, open and close, 65-75 ms each | one element, put in the page once (`present/present-styles.ts`) |
| Present split the whole deck into sentences and planned its rehearsal | Present, 277 ms | a slide is split when something asks for it; the plan is made in rehearsal |
| Present rendered the deck twice, and scanned 1.5 MB of our own CSS for web addresses | Present, 356 ms for the scan | one kept render (`liveDeckRender`); the scan reads only the CSS a person can write |
| That one render drew every slide and composed the theme sheet in one go | Present, first open: up to 830 ms | two tasks: the engine's `lateSheet` leaves the sheet for `restyle()` (`buildDeckRender`, `inTwoTasks`) |
| A slide's first draw ran on at the end of the commit that mounted it | Present, open and reopen | the first draw waits for a task of its own (`DeckPreview.tsx`) |
| Whole-deck work paused by a count of items, not by the clock | narration, the saved slide | `lib/in-slices.ts`: a turn for the page every 8 ms |

## 2. The habits to keep

1. **Never write a style on `<html>` or `<body>` to open something.** If it must be there, register the property as not
   inherited, or write it only when the value changes.
2. **A surface that covers the Studio does not live in the Studio's state.** Give it a gate.
3. **A pane inside the Studio opens in a transition,** and everything its press changes changes in the same one.
4. **Nothing sets state from a layout effect while a pane opens.** React carries that render out at once, inside the
   commit, where a transition cannot cut it. That is where most of Deck scope's freeze was.
5. **Slice by the clock.** A count that is quick on a desktop is a freeze on a phone.

`studio-open-work.test.tsx`, `open-gate.test.tsx` and `select.test.tsx` count the work, never the time, so they fail on
the code and not on a slow machine.

## 3. What the frame policy scan gave up

`buildStageDoc` used to look for web addresses in all of its CSS. It now looks in what a person can write: the deck's
`style:`, a Library theme, and the saved layout CSS. The slide preview has always asked it that way
(`single-slide-render.ts`, `webBlocked`). The engine's sheet is ours and names no web address. Slide markup, with any
`<style>` inside it, is read separately, as before.

## 4. A picture the slide map lost

A preview's first draw now waits for a task of its own. That widened an old gap in `preview-pool.tsx`: a frame that a
scroll had taken from its tile finished drawing, and its report went nowhere. When the tile got the frame back there was
nothing to draw, so nothing reported again and the tile never got its still picture. `studio-map-posters.spec.ts` in
WebKit failed 8 of 112 runs on `main` and 19 of 112 with this change. The pool now remembers what each frame last drew and
offers the picture when a tile gets that frame.

A tile keeps its first picture, and the map stores it, so the pool must know a good draw from a late one. `DeckPreview`'s
`onRender` says whether the render drew what the props ask for now; a late, failed or blank draw offers nothing.
Props are compared by value, as `DeckPreview` does: a saved theme reached every tile as a fresh object on each shell
render, which draws nothing and reports nothing. The spec then failed 0 of 32 runs, and 0 of 32 with a saved theme.

## 5. What is left, and where it belongs

These are the first open after a page load. A second open does none of this work.

| Cause | Cost, 4x CPU, traced | Whose code |
|---|---|---|
| Deck scope and Present each compose the whole theme sheet in the browser | about 730 ms | the prepared palette sheets (`feat/prepared-palette-sheets`) compose it at build time |
| The map's first picture splits the 1.5 MB sheet into rules, in one go | about 510 ms | `lib/core/slide-camera.mjs`, under change in [#4597](https://github.com/Laticent/feybon/pull/4597) |
| A sheet's first style and layout, and making the rest of the page `inert` | 50 to 110 ms | the browser: the elements are new, so nothing can be reused |

**Reopening, what is left** (one trace each, a profiling build, 4x CPU):

| Surface | Task | Where it goes |
|---|---|---|
| Deck scope | 160 ms | one React commit; 51 ms of it is the layout forced when `keep-mounted.tsx` puts the scroll position back |
| Present | 197 ms | the console's render (77) and commit (60) |
| Chat, the menu (phone) and Settings | 139 to 189 ms | 52 to 71 ms is the restyle when focus moves into the sheet |
| The map, on charts and photos | 445 ms | 364 ms composes the full theme sheet, as above |

**Tried and left out.** A covering sheet locks the rest of the page (`inert`) and then moves focus into itself. Doing it the
other way round makes the two share one restyle: 35 ms less on desktop at 4x CPU (10 rounds: 115 to 79 on reopening
Share), and nothing measurable on a phone. That is about 9 ms on a real machine, for an order that focus traps and screen
readers depend on.
