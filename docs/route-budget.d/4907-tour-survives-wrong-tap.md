studio: +900
playground: +500
home: +350
components: +350
getting-started: +350
A tour on a touch device now ends on Back, so the shared Back helper (docs/src/lib/overlay-back.ts) learns to hold an entry for something that is not a sheet, and every page with a sheet carries it. The Studio also drops a stray edit while a tour holds the app, which has to listen from the start, and hides its first-run note while a tour runs. The tour library itself still loads on demand.
