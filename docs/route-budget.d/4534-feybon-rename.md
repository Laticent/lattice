home: +60
components: +60
getting-started: +60
The rename to Feybon (#4223) changes the product's name in every route's startup JavaScript, and gzip packs the new
spellings a few bytes differently: +3 bytes on each of these routes, measured against main, spread one byte at a time
over shared chunks (SiteDiagnostics, prefetch-engine, system-overlay-prefs, tooltip). Each has about 60 bytes for how
gzip drifts as main moves.
