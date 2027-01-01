studio: +378
playground: +690
home: +316
components: +316
getting-started: +316

A phone held sideways gets the slide at the screen's full height in the Playground, and its panels keep the strip beside the
camera cutout clear (#4762). Of every route's 316 bytes, 251 are the shared code being cut into files anew (`use-breakpoint` +539,
`panel` -288) with the second media query and the strips' classes in it. The Playground adds the switch to Explore when the phone
turns, which keeps the editor's own deck, and the tour's stop. Measured by CI's route budget at cf9adab92 (589 for the
Playground), plus about 90 for a gallery picked sideways and a few bytes to spare.
