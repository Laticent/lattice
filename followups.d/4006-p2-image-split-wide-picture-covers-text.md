---
origin: 4006
priority: P2
recorded: 2026-12-11
area: engine
severity: medium
swimlane: lib/components/imagery/image/image.docs.md
deferred: off-path — #4006 is an example deck; it moved its slide to `gallery`, and the fix is an engine layout change to exported bytes, which needs the owner's sign-off on dark and light renders
---

# `image split` with a wide picture paints the picture over the text column

why now   — `<!-- @meta{image, class=split} -->` with a 16:9 picture gives the text a column about a third of the
            slide wide, but the title and body still wrap at about 0.45 of the slide, so the picture panel covers
            the end of each line. On a light picture the text shows across it. On a dark one (cuoio-dark) the
            panel paints over the title and cuts it off. `lint:deck --strict` reports the slide clean, and the
            export prints no OVERFLOW line, so nothing warns the author. Found on #4006's getting-started deck,
            slide 8, which now uses `gallery`. It reproduces with the engine's own `sample:photo-wide.svg`.
where     — lib/components/imagery/image/ (the `split` composition's column sizing), and the overflow and
            capacity checks that should see text under the picture panel.
done when — On `split`, the text column and the picture panel never overlap, whatever the picture's aspect: the
            text wraps inside its column, or the composition refuses an aspect it cannot hold and lint names it.
            A lint or export check fails on today's overlap. Dark and light renders of the repro go to the owner.
verify    — Render this deck in cuoio and cuoio-dark and look: no text under the picture.

    ---
    palette: cuoio
    venue: huddle
    ---

    <!-- @meta{image, class=split} -->

    ## Present plays the deck from the same tab.

    The arrows move. F fills the screen, and S opens the Stage, the window the room watches.

    ![A figure by a lake under a low sun](sample:photo-wide.svg)
