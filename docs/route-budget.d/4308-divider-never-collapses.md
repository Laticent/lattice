studio: +451
playground: +433

The editor|preview divider's collapse guard (`useResizableSplit` in `docs/src/components/ui/use-resizable-split.ts`):
a small store saying which pane may collapse, `ResizableSplitPanel` (ui/resizable.tsx), which subscribes each pane to
it so a change re-renders two panes and not the whole shell, and three window-capture listeners (keydown for Enter on
the divider, pointerdown and pointercancel to end a pane's drag-time opening). A pane is collapsible only when asked
(the header button, ⌘K, Enter on the divider), so a drag or a window resize only resizes (owner, 2026-12-18, events
254d061b and 7e616e56). It ships in the shared hook's chunk (`_astro/lazy-panel`), which both routes load eagerly.
Measured by the gate in CI on 5504a5c (studio +451); playground passed at +433.
