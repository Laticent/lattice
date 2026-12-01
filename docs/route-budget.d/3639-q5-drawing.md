playground: +1

The Playground's deck sheet writes the renamed `drawing:` key (renames Q5) where it wrote `mode:`; the longer
word in `deck-config.js` costs 1 gzip byte. Studio gives 7 bytes back. Measured by CI's docs-build on #3639.

The lint core landed 34 bytes past its ceiling once main's #3572 grew it too. The finish-to-drawing table that lint-core and the squadra front-matter rule each carried now lives once in lib/core/resolve-drawing.js, which the engine already ships: lintCoreGz −73 (177128 → 177055), engineJsGz +95, measured locally with check-route-budget --measure.
