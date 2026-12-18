studio: +255
playground: +257

The editor|preview divider's press guard (`useResizableSplit` in `docs/src/components/ui/use-resizable-split.ts`):
one window-capture `pointerdown` listener and two release listeners. On a press within the divider's hit band they
make both panes non-collapsible, so a drag only resizes (owner, 2026-12-18, event 254d061b, "A: never collapse").
It ships in the shared hook's chunk (`_astro/lazy-panel`), which both routes load eagerly. Measured by the gate on
this branch against main 27021f0.
