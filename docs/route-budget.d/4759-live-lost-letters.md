studio: +110

The Studio shell hands the live session a way to keep a deck of its own (`keepCopy` in `StudioShell.tsx`), for typing that a
broken link to the session would lose (#4759). It has to be in the shell, which owns the deck list. Everything else in the
fix loads with the live session. Measured by CI's route budget at b3c6ccc44: studio eagerJsGz +110 B
(StudioIsland +110). It was +45 until #4742 took the shell's own `saveSource` import out; `keepCopy` needs it to know whether
the copy was saved, so it is back. Every other route +0.
