---
origin: 3979
priority: P3
recorded: 2026-12-07
area: website
severity: low
swimlane: engineering/decisions/2026-10-21-compose-point-and-click.md
deferred: off-path — #3979 fixes the picture, math and HTML outlines; inline objects need a spark ring first, a separate visual change with its own screenshots
---

# A selected pill, avatar or icon in Compose draws two outlines

why now   — #3979 gave a selected picture, math block and HTML block one ring by turning off the generic
            `.ProseMirror-selectednode` outline for nodes that ring themselves. Inline objects were left out: a
            selected pill, avatar or icon still gets the generic outline around its `.cs-npill` wrapper and the
            `.lat-*` ring inside it (ComposeView.tsx, the `.ProseMirror-selectednode .lat-pill …` rule). Found by the
            checker on #3979; it predates that PR.
where     — docs/src/components/studio/ComposeView.tsx: the `.ProseMirror-selectednode .lat-pill, …` ring rule and the
            `:has(> :is(.cs-img-btn, .cs-math-btn, .cs-raw-btn))` rule beside it.
done when — A selected inline object of every kind shows one ring. A spark first gets a ring of its own (the
            `.lat-*` rule lists none for `.lat-spark`), then `.cs-npill-btn` joins the `:has()` list, so no kind is
            left with no outline. Screenshots of each kind selected at 1440 and 390, light and dark.
verify    — Compose in the built docs site, a pill, a spark, an avatar and an icon selected by arrow key.
