studio: +40
playground: +40
`lib/notify.ts` tells which notice that stays is on screen (`stickyRaise`), so the notice that a live session is over never takes the place of one that matters more, such as "Couldn't save a deck". Given back first: the rest of the rule moved into the Live chunk, which loads on demand (46 B before, about 22 B now).
The shared notice's X (`ui/sonner.tsx`) takes the press on its icon and has a 44px touch area, two utility classes: about 18 B. Given back first: one inset for all four sides instead of three.
