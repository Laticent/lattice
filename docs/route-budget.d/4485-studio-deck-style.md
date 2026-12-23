studio: +2574
playground: +1115

The Studio applies a deck's front-matter `style:` on every surface (#4485), so a lens and Present must keep each
slide's full-deck place: the on-demand loader for the place rewrite (lente-places-load-stub +525, its preload list
included), the hook that waits for it (lens-places +445) and the cheap gate that says when a deck needs it
(positional-gate +217) load with the Studio. The rewrite itself stays a lazy chunk, and sharing markdown-it with it
re-exports two of markdown-it's modules (markdown-it +900, on both routes). renderInto writes the deck's sheet
(single-slide-render +178). Measured locally against main 14c39f51 at this PR's head, both built here. Given back first:
lens-places imported the lens cut (lente-cut, 3.4 KB gz) and with it deck-settings; the cut's adapter is now passed in
by Present, which loads on demand, and the first build's +7 KB came down to these bytes. No ceiling is raised.
