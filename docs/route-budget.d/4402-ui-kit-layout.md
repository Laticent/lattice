studio: +23
playground: +33
home: +33
components: +33
getting-started: +33

The ui kit's command separator is now its own decorative element that steps out while the reader searches
(cmdk's forced role="separator" inside the listbox was a critical accessibility error), which costs
`_astro/command` 33 gzip bytes on every route with the ⌘K palette. The help-tip's 2px gap became a wrapper's
padding instead of a margin, which costs `_astro/help-tip` 23 bytes in the Studio. No behavior changes beyond those.
