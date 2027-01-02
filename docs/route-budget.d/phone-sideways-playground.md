studio: +420
playground: +920
home: +340
components: +340
getting-started: +340

A phone held sideways gets the slide at the screen's full height in the Playground, and its panels keep the strip beside the
camera cutout clear (#4762). Of every route's 316 bytes, 251 are the shared code being cut into files anew (`use-breakpoint` +539,
`panel` -288) with the second media query and the strips' classes in it. The Playground adds the switch to Explore when the phone
turns, which keeps the editor's own deck, and the tour's stop. Measured by CI's
route budget at 53897a992 (studio 383, Playground 790, the others 316), plus about 50 for a second gallery picked while the
first is on its way, and some bytes for what a merge with main moves.
