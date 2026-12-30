---
origin: 4733
priority: P2
recorded: 2026-12-28
area: engine
severity: medium
swimlane: engineering/decisions/2026-07-03-semantic-html-accessibility.md
deferred: off-path — the engine's shapes and the Motion studio's button are not on the home page; the engine half needs a rebuilt dist, golden renders and its own checker
source: https://github.com/Laticent/feybon/pull/4733
---

# In high contrast the engine's drawn shapes vanish, verdict marks and ticks among them

why now   — the engine draws a mark (a tick, a cross, a verdict dot, an arrow) as a background under
            a mask, in the text color or the accent. In forced colors, a Windows contrast theme in Chrome or Edge,
            the browser repaints every background as the page's ground, so the mark is blank. On a
            `verdict-grid`, a `checklist` or an `obligation-matrix` the mark carries the answer. The
            site had the same fault in its icons and #4733 fixed that with one declaration.
where     — the rules under `lib/` that pair `mask: var(--shape-…)` with a background color: the text
            color in `lib/base/base.modifiers.css`, `var(--accent)` in `lib/base/base.accent-finish.css`,
            and the layouts that draw a shape (`grep -rlE "mask(-image)?: *var\(--shape" lib`); and
            `docs/src/components/studio/motion/MotionStage.tsx`, `.scene-control::before`, the
            playback control, which `docs/src/styles/masked-icons.test.ts` names as the one site glyph
            left (`KNOWN_UNGUARDED`).
done when — every masked shape on the gallery keeps the forced color of the words beside it
            (`forced-color-adjust: preserve-parent-color`, or the engine's own answer where a shape
            stands alone), the Motion studio's control does too, and `KNOWN_UNGUARDED` is empty.
evidence  — `test/integration/baseline-decks/gallery.md` rendered to HTML and opened in Chromium with
            forced colors on: 95 of its 99 masked shapes take the page's ground color, on 18 of 120
            slides (`obligation-matrix` 27, `verdict-grid` 17, `table` 17, `pricing` 9). With forced
            colors off: 0 of 99. PDFs are not affected.
verify    — tier 1 checker, because it edits engine CSS. The same count returns 0 of 99, and the
            golden renders do not change with forced colors off.
