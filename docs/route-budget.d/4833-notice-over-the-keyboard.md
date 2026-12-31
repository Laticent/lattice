studio: +580
playground: +580

The toaster has a second shape, for a phone held sideways with the keyboard up (#4833): narrow, at the free end of the strip above the
keys, with Undo first when several notices are up. It is in the toaster itself (`ui/sonner.tsx`), which both routes load at the start,
because a notice can come before anything else has loaded. Measured on local builds: lazy-panel +557 B, every other route +0.
Given back first: one reader for both width questions, in place of two.
