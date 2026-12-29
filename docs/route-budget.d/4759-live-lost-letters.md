studio: +45

The Studio shell hands the live session a way to keep a deck of its own (`keepCopy` in `StudioShell.tsx`), for typing that a
broken link to the session would lose (#4759). It has to be in the shell, which owns the deck list. Everything else in the
fix loads with the live session. Measured by CI's route budget at 30bf70dfb: studio eagerJsGz +45 B (StudioIsland +45). Every other route +0.
