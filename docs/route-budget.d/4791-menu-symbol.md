playground: +12
home: +12
components: +12
getting-started: +12

The phone menu (`NavActions.tsx`) drew the Feybon symbol as a picture file, which WebKit colored by the visitor's system instead of the site's own theme. It now draws the header's inline symbol with `<use>`. Given back first: a second inline copy in the menu cost 290 B, and an unneeded space after the search label is gone. About 5 B is left on a compressed build of the file alone; the lines above leave room for how the bundler compresses it.
