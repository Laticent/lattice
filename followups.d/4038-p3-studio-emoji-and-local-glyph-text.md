---
origin: 4038
priority: P3
recorded: 2026-12-11
area: engine
severity: low
deferred: off-path — it changes the emoji and local-component font bytes, not the symbol text #4038 fixes, so it needs its own export sign-off; it rides the player-parity corpus PR
swimlane: engineering/decisions/2026-10-16-player-as-library-audit.md
source: https://github.com/Laticent/lattice/pull/4038
---

# Two smaller gaps in the Studio's Webpage export, found reviewing #4038

```text
  P3 · [no ticket] pick the Studio's emoji slices from the CLI's text, and scan local component CSS for glyphs
       why now   — #4038 made both hosts pick Lattice Symbols slices from one text. The independent
                   review found two neighbors it did not touch (read from the code, NOT reproduced):
                     - emoji: the CLI's emoji text (lattice.js deckText) includes the deck's style:
                       CSS; the Studio's is still the slides and the title. A style: rule drawing
                       an emoji (h1::before{content:"🎉"}) ships the emoji slice from the CLI only,
                       so the two players differ. Same kind of gap as #4038, for emoji.
                     - local components: share-export.ts ships deckCss + extraCss, but sheetCss
                       scans only out.flatCss ?? out.css, so a saved local component drawing a
                       glyph through content: gets no symbol slice. The CLI has no local
                       components, so this is the Studio file's own fidelity, not parity.
       where     — docs/src/components/studio/share-export.ts (shareHtmlPlayer, the font block);
                   docs/src/playground/font-embed.js buildFontEmbedCss.
       done when — the emoji text matches the CLI's deckText; extraCss joins sheetCss; a parity
                   arm with a style: emoji passes byte for byte.
       evidence  — player-host-parity on a deck with a style: emoji, red before, green after.
       verify    — tier 1 checker.
```
