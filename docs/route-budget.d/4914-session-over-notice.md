studio: +24
playground: +24
`lib/notify.ts` tells which notice that stays is on screen (`stickyRaise`), so the notice that a live session is over never takes the place of one that matters more, such as "Couldn't save a deck". Given back first: the rest of the rule moved into the Live chunk, which loads on demand (46 B before, about 22 B now).
