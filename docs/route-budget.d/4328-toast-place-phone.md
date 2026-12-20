studio: +648
playground: +996
home: +1
components: +1
getting-started: +1

Toasts move to the bottom on a phone and must clear every control under them (owner, 2026-12-18). The eager bytes are:
- the toaster's sheet watch, which moves a phone's toasts to the top while a sheet is open;
- its focus watch, which measures the keyboard only while a field has focus;
- QuickScroll's settled-toast boxes, and its re-place when a toast arrives;
- the lift registry, which takes the tallest source.

The keyboard reading itself moved from `ui/panel.tsx` to `ui/keyboard-inset.ts` and is shared, not added. Measured by CI's check-route-budget on 895b5c6 (studio) and d03f7e1 (playground: `lazy-panel` +896, PlaygroundIsland +82, notify +17). The +1 on the other routes is the panel re-export.
