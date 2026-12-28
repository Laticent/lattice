---
status: shipped
summary: The Studio paints a returning author's last slide from a saved copy before any module loads, inside the shell's own placeholder box, fades it in over the shimmer, and hands it to the live slide without a move. The owner's rule (shell first, nothing moves, everything fades in as it is ready) replaces the July "one picture only" rule with "one picture at a time, only in the live slide's box".
---

# Studio: the saved slide first (#3644)

**Date:** 2026-12-01 · **Status:** SHIPPED · Umbrella: [#3644](https://github.com/Laticent/feybon/issues/3644)

## The problem

The Studio's startup draws its shell first: the chrome and a Nacre placeholder at the preview box's stored rect
(`studio.astro`). It then loads about 750 KB of app code, then the slide engine, then renders. On desktop the correct
slide was fully shown at about 1.0 s on a first visit of the day and 0.9 s on a reload. The owner set the 1-second goal
for desktop. A CPU profile of a first visit put about 400 ms of Studio app code ahead of the slide box even existing.

A returning author has already seen the slide they are about to wait for.

## The owner's rule

The owner (2026-12-01, after trying the prototype on an iPhone): *"the shell appears first and nothing moves. Everything
is revealed and fades in slightly and smoothly"*. For slides: *"keep the Nacre placeholder and we fade in from that. This
way for slow render we still have the placeholder and nothing is abrupt."*

This narrows the July rule in `2026-07-21-studio-preview-one-skeleton.md`. July allowed only the Nacre in the slide
area while loading, because a real slide painted in full-viewport coordinates next to the app's Nacre in the app's box
left a seam on iPhone. The cause of the seam was **two pictures in two different boxes at once**. The new rule keeps
what July protected: one picture at a time, and only in the box the live slide will use.

## What ships

`docs/src/components/studio/saved-slide.ts` (the copying and trimming, loaded on demand after the first slide) and
`saved-slide-core.ts` (the names, the fingerprint and the startup checks, about 1 KB of startup code), wired in
`studio.astro` (head) and `StudioShell.tsx`.

- **Save.** Once the live preview has been still for 1.5 s (`SAVED_SLIDE_QUIET_MS`), the Studio copies the slide on screen:
  its markup without scripts or stylesheet links, plus only the style rules of the preview sheet that can apply to
  it. It trims the 1.4 MB sheet in idle slices of about 400 rules, because trimming it in one go took 80-100 ms on
  desktop. A newer paint cancels an unfinished save. The record, about 105 KB in `localStorage`, carries the deck id,
  the slide index, a fingerprint of the deck source and the palette and mode overrides, and the slide's background.
- **Paint.** A head script (`paintSavedSlide`, serialized with `toString()` so it closes over nothing) paints the copy in
  the shell's `#ssr-slidebox`. It paints only when the shell placed that box at the app's own stored rect
  (`data-ssr-rect`), the record is for the deck and slide the Studio will open, and the URL has no query string. The
  copy starts transparent and fades in over the Nacre (0.18 s) once its fonts are ready; under reduced motion it
  appears without a fade. Its size comes from the seed's `--sb-w` and a ResizeObserver, never from a forced layout
  while the document parses (the trap in `ColorSchemeSeed.astro`, #1653).
- **Hand-off.** The copy lives inside the shell, so every guard the shell already has covers it. StudioShell dismisses
  the shell when the shell's box and the app's box disagree (a collapsed pane, another posture), at the
  preview's full failure card, and at a 5 minute backstop (8 s until 2026-12-28, `2026-12-27-studio-first-visit-slide.md`). On the normal path a shell carrying the copy does not cross-fade: a fading shell over a live slide that is
  itself fading in over the app's Nacre showed that Nacre through both layers for a frame. It waits until the live
  frame's slot has finished its fade (`single-slide-render.ts` `fadeInSlot`), then goes in one paint. The two
  pictures are the same, so nothing changes on screen. It also waits for the live slide's fonts, because fonts that land late re-fade that slide
  from nothing. A 1 s limit on this wait went on 2026-12-28: under load it uncovered the second fade.
- **Stale copy.** When the Studio knows the deck, a copy whose fingerprint (the deck text and the site's light or dark
  mode) differs fades back to the placeholder (`dropStaleSavedSlide`): the deck was edited in another tab or on another
  device, or the mode changed. The palette is not in the fingerprint, because a saved palette resolves only after the
  palettes load and would drop every good copy on the first render.
- **What is never saved.** A slide that shows a Library photo (a `blob:` URL that lives one session), a copy over
  300,000 characters, and anything after Delete Everything. The details a copy is saved under are the ones of the paint
  it copies, and are checked again just before the write, so a slide change, a deck switch or an edit during the wait
  stores nothing.
- **A baked finish glow is not a photo** (2026-12-25). Since #4437 a soft finish glow can be a picture held as a
  `blob:` URL on the finish layer (`--fin-wash-baked`, `--fin-edge-baked`, lib/runtime/glow-apply.mjs). The copy drops
  it with the runtime's own `showCss` and keeps the CSS glow, which the next visit's live slide also shows until its own
  bake. Before this, a slide whose bake landed before the save was refused like a photo and never saved (Studio E2E
  nightly 51780046921, webkit-tablet).
- **Layer.** On a phone the preview pane is its own layer (z-index 10) and covered the shell once the app mounted:
  slide, then placeholder, then slide. A shell carrying the copy sits at z-index 11 until it leaves; dialogs and menus
  (z-index 50) still open above it.
- **Privacy and space.** The copy is deck content. Deleting its deck and "Delete Everything" remove it
  (`studio-store.ts` `dropSource`, `clearAllDecks`), Privacy & Data counts it, and a deck source write that fails for
  space drops the copy and tries again.

## Measured

Desktop Chromium 158, 1440x900, the built site over HTTP/2 with production caching, a 40-slide Cuoio deck saved at
slide 10. Five matched rounds per arm, the order alternating. "Slide fully in" is the copy fully faded in (with the
copy) or the startup probe's `clear` mark (without it).

| Median of 5 | Before | After |
| --- | ---: | ---: |
| First visit of the day (empty HTTP cache): slide fully in | 1.06 s | 0.60 s |
| Repeat visit: slide fully in | 0.97 s | 0.50 s |
| First visit: editor ready | 0.58 s | 0.58 s |
| Repeat visit: editor ready | 0.51 s | 0.46 s |

The copy matched the live slide to within 0.03% of pixel channels on five slides on desktop, and to within 0.06% at
phone width in WebKit, in the same box to the pixel. The owner's own recording of the prototype on an iPhone showed the
slide on every reload with no seam. A first visit ever, a new device, a cleared site and a link to another deck or
slide get no copy and start as before. (Since 2026-12-27 a first visit gets one made
at build time: `2026-12-27-studio-first-visit-slide.md`.)

## Rejected along the way

- **A fixed overlay above the app**, removed when the live slide shows. It needed its own lifecycle (a frame loop, a
  blanket rule hiding every Nacre, a 10 s timer). It cost the editor about 0.2 s, and it duplicated guards the
  shell already has. The copy inside the shell needs none of that.
- **Trimming at build time.** The preview sheet is per palette, but the rules a slide uses depend on the slide.
- **Trimming on `pagehide`.** It took 80-100 ms of main-thread work at the moment the page is leaving, and an iOS tab
  discard skips it.

## Known limits

- The details are read from the Studio's state at the paint, not from the frame. A slide change in the instant between
  a frame painting and its paint callback, followed by a next slide that takes over 1.5 s to render, could store one
  slide's markup under the next slide's index. The next paint cancels the save in every other case.
- Only a deck source write makes room by dropping the copy; other small localStorage writes do not.
- `:not()` holding a state pseudo-class inside another function (`:not(:is(:hover))`) still trims to `:not(:is(*))`.
  No shipped CSS has one.

## Not verified

- A real iPhone and iPad on the shipped code. The owner's recording covers the prototype, which used the same
  placement, not this hand-off.
- Startup timings on phone and tablet: the browser tests prove placement and the hand-off on WebKit phone and
  tablet, and on Gecko, not speed.
