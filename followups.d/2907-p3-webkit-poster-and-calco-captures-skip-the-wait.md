---
origin: 2907
priority: P3
recorded: 2026-10-26
area: website
severity: low
swimlane: engineering/decisions/2026-10-12-library-media-assets.md
source: https://github.com/Laticent/feybon/pull/2907
---

# The Calco demo page's capture still draws once, so WebKit drops its pictures

why now   — Every picture of a slide in the Studio, the slide map's stills included, goes through the slide camera, which draws once every
            picture is there (`lib/core/whole-draw.mjs`, PR 4793). The Calco demo page still calls html-to-image directly.
where     — `docs/src/pages/libraries/calco/index.astro` (`capture`, `toBlob`). On WebKit a slide with a photo over about 100,000 pixels
            shows no photo there.
done when — It draws through `captureSlideCanvas` (`lib/core/slide-camera.mjs`), and a WebKit e2e shows the photo in what it makes.
evidence  — Reasoned from the shared mechanism, not reproduced: html-to-image draws once, which PR 2907 measured blank on WebKit for any
            picture over about 100,000 pixels.
verify    — An e2e on `/libraries/calco/` with `--project=webkit-tablet`, on a slide with a 640x360 or larger photo.
