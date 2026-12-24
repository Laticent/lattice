---
status: shipped
summary: >
  A link on a live slide could not be tapped in the Studio's editing preview or in Present, on any device: both put the
  slide in a `pointer-events: none` box so the pane owns swipe, pinch and pan. A measured bakeoff of four designs (per-link
  hit boxes as charts do, a real-link overlay as PDF viewers do, the pane hit-testing the tap, and that plus a roaming
  anchor) picked the pane hit-test (C3): no layer, 0 work at rest and on drag, zoom and slide change, and the only boxless
  designs passed a pinch that starts on a link. Shipped as link-press.ts + link-host.js on both surfaces, opening by
  #4352's rule. Owner, 2026-12-20: "go with C3, yes to links in Present" (reverses Present's poster-only card).
---

# Links on a live slide: the pane checks the tap

**Date:** 2026-12-20 · **Status:** shipped · **Owner decision:** "go with C3, yes to links in Present" (2026-12-20, in
the worker session's own chat), confirmed through the command center (answer record 98dff03c): build C3, links work in
Present, middle-click keeps zoom, and the chart pinch fix goes to its own session.

## The problem

The Studio preview and Present draw the slide in an iframe inside a `pointer-events: none` box (StudioShell
`data-slide-frame`, PresentOverlay `cardRef`), so a swipe, a pinch or a pan over the slide reaches the pane's gesture
controller (`docs/src/lib/preview-zoom.ts`; [2026-08-10-preview-pinch-zoom.md](./2026-08-10-preview-pinch-zoom.md)). A tap
never reached the frame's link guard, so every link was dead. The owner hit it on an iPhone and on the Windows desktop
build, and a press-and-hold selected the toolbar's text instead.

## What was measured

One harness for all four candidates: the real `preview-zoom.ts`, the real `frame-geom.js`, #4352's `link-open.mjs`, and
two slides the repo's own engine rendered (4 links, 200 links). Real input only (`page.mouse`, `page.touchscreen`,
Chromium CDP touch for swipe, pinch, pan and hold). Nothing is dispatched on the frame's document. 9 runs a candidate:
Chromium, WebKit and Gecko at 390, 820 and 1440, headless and emulated.

| | C1 hit boxes | C2 real-link overlay | **C3 pane hit-test** | C4 C3 + roaming anchor |
|---|---|---|---|---|
| Idle work | 0 | 0 | 0 | 0 |
| Splitter drag, 200 links, 60 frames | 56–97 ms, 59 re-pins | 96–140 ms, 59 re-pins | 0 | 0 |
| Pinch, a finger on a link (Chromium touch) | FAIL: turns the slide (4/4) | FAIL (4/4) | pass | pass |
| Tap opens, slide stays | 9/9 | 9/9 | 9/9 | 9/9 |
| Hit at 4x, after a pan, link 150 of 200 | pass | pass | pass | pass |
| Hold (Chromium touch) | our card | emulated tablet opened the link 2/2 | our card | our card |
| Hit-test per tap | 4–10 µs, same code for all |

Why C1 and C2 failed the pinch: `preview-zoom.ts` counts `targetTouches`, the contacts that began on the same element as
the event. A finger on a box over a link and a finger on the pane are two elements, so each event saw one finger and the
gesture read as a swipe. A 7-line fix (count every touch that began inside the surface) made both pass; it also covers
the Studio's chart hit-surface, which very likely has this bug today. That fix is a separate defect, logged separately.

C4's roaming anchor was not taken: the browser's own menu and a link drag skip #4352's rule for a non-https address,
and the anchor goes stale after a zoom under a still mouse. The harness and raw results live in the session's
`.scratch/linkbake/` (throwaway); the comparison page went to the owner.

## What shipped

- **`docs/src/playground/link-host.js`**: `linkAt` maps a viewport point through `frameGeom` and `elementFromPoint` to
  the link (`linkOfTarget`, the frame script's `__latLinkOf`), and `frameSettled` is the load guard.
- **`lib/core/link-open.mjs` `openLinkHref` / `linkOfTarget` / `handOffLink`**: the page's copy of #4352's rule. An
  email or phone link hands off from the PAGE: the page's Content-Security-Policy (`frame-src`) refuses a hidden frame's
  `mailto:`, the Windows desktop app's `on_navigation` sees only the page's own navigations, and a hand-off inside the
  slide frame blanked the slide in a browser with no mail handler. A page-level navigation fires `beforeunload`, which
  a live session reads as leaving: its prompt asks "leave this page?", and its peer library LEAVES THE ROOM (trystero
  `room.mjs`). So the page is marked for a second, and `guardHandOff` stops the event from reaching anyone while the
  mark stands. It is installed when the Studio's eager bundle loads, so it is the window's first `beforeunload`
  listener: Chromium runs a window's listeners in the order they were added, capture or not (measured), and the live
  session's code loads later, on demand. `use-live-session.ts` calls it again right before it loads the live controller,
  so the order never rests on chunk placement. Accepted cost: a real tab close inside the one-second hand-off window skips
  the prompt and the room's clean leave, so peers see a timeout instead of a leave. The
  frame script (`linkOpenScript`) keeps its bytes, because it is part of the exported player; a unit test runs both over
  one address table so they cannot drift.
- **`docs/src/playground/link-press.ts`**: the tap, click and hover on one pane, sharing it with the gesture controller
  and taking nothing from it. Per the owner's later pick (2026-12-23, "Edit shows, present opens";
  [2026-12-23-link-gesture-model.md](./2026-12-23-link-gesture-model.md)): in the preview someone is writing a tap shows
  the address with **Open** in #4352's shared bubble (link-tip.js), and any modifier click opens at once; in Present a tap
  opens. A slide link moves the deck at once in both. A mouse hover shows the address in the same bubble. A click no
  finger made (`detail` 0) is not a tap. One hit-test per animation frame at most, none at rest. The press-and-hold, its
  click swallow and the whole-page selection guard are #4352's (`link-hold-host.js`); this branch's own hold card was
  dropped for it (owner, event fef9afa0).
- **The Playground preview** takes clicks itself, so its frame guard (frame-agents.mjs `linkGuardAgent`) asks the page's
  bubble for the address with Open on a plain tap (link-tip.js `tapShows`); the page opens it from Open. The script is
  the previews' only, never the exported player's.
- **The load guard on every tap host.** The hover loop already waited for a slide change to land
  (`__latticePendingLoad`, `__latticeShownSlide`, the same index space as `viewIndex` and Present's `clamped`); taps did
  not, so a tap mid-load could hit the slide just left. Video, code copy, collage and link taps in the Studio, and link
  taps in Present, now wait too.
- **A panel over the slide keeps its own clicks.** The Studio's `PreviewOverlays` (the chat draft's band and draft slide,
  a file preview) sit inside the same pane, exactly over the live slide. Every verb acts only when its target is the
  bare pane or the slide box (`onSlide`), so a click on Apply never also opens, plays or copies whatever is hidden under
  it. The video, code-copy and collage taps had the same flaw before this change; they take the same gate.
- **Present**: the same module on the gesture layer (`backdropRef`); a link tap does not toggle the controls; a slide link
  maps the author's number through the lens pairs.
- **The bubble closes** on a slide change and a zoom.

## Decisions inside the change

- **Middle-click on the slide stays the zoom** (drag to zoom, click to reset), not #4352's open-in-new-tab. The owner was
  asked and left it to the recommended default.
- **Stage** is unchanged: the audience screen never opens a link (#4352 `stageFitAgent`).
- **Keyboard and screen reader** use the frame's own link, as before (Tab, Enter, the frame's guard).

## Known gaps

- **A slide link to a heading's id** (`#costs`) moves nothing in the Studio preview or Present, and shows no label: each
  frame holds one slide, so a heading on another slide is not there to find. The exported player and a multi-slide
  preview find it (`player-core.mjs` `slideOfId`, frame-agents `__latLinkSlide`).
- **A slide number can name a different slide than the player's.** The Studio maps `#N` to the author's slide N (its
  `viewChunks`), and Present to the lens pair of author slide N; the player resolves `#N` by section id, which moves
  once a split or hidden slide comes earlier. Never unsafe (a slide link only moves the deck), and the Studio and
  Present agree with each other.

Both need the rendered deck's section and heading ids on the parent side; filed in `followups.d/` with this change.

## What would change this

A real iPhone showing that our hold card is worse than the system's own link preview would reopen C2, which needs the
`targetTouches` fix first. Real devices are UNVERIFIED until the owner runs the PR's steps (HARD RULE #23).
