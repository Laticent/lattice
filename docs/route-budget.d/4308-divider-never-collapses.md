studio: +500
playground: +500

The editor|preview divider's collapse guard (`useResizableSplit` in `docs/src/components/ui/use-resizable-split.ts`):
a small store saying which pane may collapse, `ResizableSplitPanel` (ui/resizable.tsx), which subscribes each pane to
it so a change re-renders two panes and not the whole shell, and three window-capture listeners (keydown for Enter on
the divider, pointerdown and pointercancel to end a pane's drag-time opening). A pane is collapsible only when asked
(the header button, ⌘K, Enter on the divider), so a drag or a window resize only resizes (owner, 2026-12-18, events
254d061b and 7e616e56). It ships in the shared hook's chunk (`_astro/lazy-panel`), which both routes load eagerly.
The chunk itself grows 494 bytes gzipped (the gate's per-file line); the route total drifts as main moves under the PR
(+451 on 5504a5c, +482 on 0c9a4c9), so both routes declare the chunk's growth plus a little room.
