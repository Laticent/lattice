---
origin: 3666
priority: P3
recorded: 2026-12-05
area: diagram
severity: low
swimlane: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.6
source: https://github.com/Laticent/lattice/issues/3666
deferred: large — the fix changes what every gitGraph diagram prints (its commit labels), on the CLI and in the browser, so it moves exported bytes and needs the owner's export sign-off; it is not a slice of #3666
---

# Two Mermaid diagram kinds write random ids: gitGraph commit labels and Iconify icon ids

why now   — Mermaid names a commit the author left unnamed `<seq>-<7 random hex>` (gitGraphDiagram `getID()` →
            `random({ length: 7 })` → `Math.random()`), and gitGraph prints each id as the commit's label by default.
            So the same deck exports different bytes on every run, on the CLI and in the Studio, and no byte
            comparison of a deck that holds one can pass. #3666 S4 had to leave the gallery's gitGraph slide out of
            its byte evidence; followups.d/3052-p2-retire-mermaid-bake.md masks the same ids. Iconify's icons (the
            architecture diagram's) carry `id="IconifyId<random hex><n>"` too: they print nothing, so a PDF holds, but a
            webpage export differs run to run (S4 mapped them to their order of appearance before comparing).
where     — node_modules/mermaid/dist/chunks/mermaid.core/gitGraphDiagram-*.mjs `getID` and chunk-*.mjs `makeRandomHex`
            (the vendored lib/plugins/mermaid/vendor/mermaid.min.js and esm/); the draws that would seed it:
            lib/plugins/mermaid/shared/render-worker.js (CLI), lib/plugins/mermaid/mermaid.hydrate.js (browser pass) and
            lib/plugins/mermaid/mermaid.draw-frame.js (the preview's frame); Iconify's id prefix in the same bundles.
done when — an unnamed commit's id is a function of the diagram's text, the same on every path and every run (a
            seeded `Math.random` around each gitGraph draw, or a pinned patch to the vendored `getID`), and the
            diagram gallery's CLI PDF and Studio exports are byte-identical run to run with the gitGraph slide in;
            an Iconify id is likewise a function of the diagram (its prefix seeded), so the webpage export is too.
evidence  — the gallery exported twice on each path, byte-identical; dark and light renders of the gitGraph slide
            before and after for the owner's sign-off (the labels change).
verify    — tier 2 checker; export bytes move, so the owner signs off.
