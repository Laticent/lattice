studio: +37
The Studio now hands a reader lens to Fuoco as slide ids rather than positions, so a step the hub holds for a render
still lands on the lens's slide after an edit (#4043): StudioIsland +25 for the position-to-id translation against the
lens's own outline snapshot, hub +12 for the id `Set` the filter reads, which also makes a lens step about 7x faster on
a 1,000-slide deck (0.06 ms against 0.45 ms with `includes`), as CI measured them on b1095cd. Nothing was given back:
the 12 bytes buy the speed, and the 25 are the fix itself.
