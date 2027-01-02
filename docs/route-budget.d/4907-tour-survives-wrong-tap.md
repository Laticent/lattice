studio: +1650
playground: +1350
home: +350
components: +350
getting-started: +350
A tour on a touch device now ends on Back, so the shared Back helper (docs/src/lib/overlay-back.ts) learns to hold an entry for something that is not a sheet, and every page with a sheet carries it. The Studio also drops a stray edit while a tour holds the app, which has to listen from the start, and hides its first-run note while a tour runs. The sign that says "Starting the tour…" is there from the start too (docs/src/lib/tour-starting.ts): it has to show before the tour library arrives, which still loads on demand.
