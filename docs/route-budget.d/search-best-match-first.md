playground: +10
home: +10
components: +10
getting-started: +10

The Studio search asks cmdk's own `defaultFilter` whether a deck's title already matches, so that a deck found by its
title keeps its row (#4811). Using that function from outside keeps its export in the shared `command` chunk, which
these pages load too. CI measured +3 on each; rounded up for build noise.
