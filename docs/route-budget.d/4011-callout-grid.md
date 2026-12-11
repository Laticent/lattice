studio: +165

The Show callout grid switch (Workspace → General) reaches every live preview frame: `setCalloutGrid` and
the per-fit `syncCalloutGrid` in `single-slide-render.ts` (+146 gzip bytes), which also sizes the grid's names
and lines in screen pixels, and the `calloutGrid` setting in `studio-store.ts` (+19). The grid itself is drawn
by the runtime and the placer bundle, which load only when a slide places a picture. Nothing to give back
without dropping the per-frame prune or the screen-size tokens, both of which a checker asked for (#4011).
