studio: +349
playground: +138

The live preview's opt-in trace (`previewTrace` in `_astro/DeckPreview`, +211) and the frame scheduler's
`trace` callback (`_astro/anima-host-sel`, the shared chunk the scheduler lands in, +138 on both routes).
It writes nothing unless a test sets `window.__latticePreviewTrace`; the bytes are the step names it would
write. draw-frame-preview.spec.ts:119 lost an edit once in the nightly (run 47657741151) and no forcing
reproduced it, so the spec prints this trace on a failure to name the step that dropped the render.
