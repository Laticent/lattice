---
origin: 3677
priority: P1
recorded: 2026-11-30
area: website
severity: low
swimlane: engineering/testing.md §Investigate a flaky test
deferred: off-path — the Studio source editor's QuickScroll control; PR 3677 changes only the jargon e2e spec
---
# QuickScroll may not end the source editor's framing after a rail pick

why now   — PR 3677 found that a rail pick starts `frameSlide` (docs/src/components/studio/Editor.tsx),
            which for up to 4 layouts and 3 s scrolls the caret back into view. Only a `wheel`,
            `touchstart`, `pointerdown` or `keydown` on `.cm-scroller` ends it. The source editor
            mounts `QuickScroll` (Editor.tsx `<QuickScroll root={hostRef} label="source" />`), which
            renders into `document.body`, so a press on its jump-to-end button is not on the
            scroller. Suspected: pick a slide on the rail, press QuickScroll's bottom arrow within
            3 s, and the view is pulled back to the picked slide. Not verified.
where     — Editor.tsx `frameSlide`, `keepCaretInView`; docs/src/components/ui/quick-scroll.tsx.
done when — a real-browser run says whether the pull-back happens; if it does, a QuickScroll jump
            ends the framing (the author's gesture), with an e2e that fails without the fix.
evidence  — the e2e's failing arm and its repeat runs (HARD RULE #34), or a recorded run showing
            no pull-back.
verify    — Studio e2e, desktop and tablet projects.
