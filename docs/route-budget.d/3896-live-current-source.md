studio: +128

A live session's Y → Studio mirror now compares a change with the text the Studio holds this moment, through a new
`LiveHost.currentSource()` that reads the shell's source ref, or during a practice run the text kept aside, whose ref
now moves at once. Comparing with the controller's last feed, which lags a render, left a host's Studio showing a deck
the session no longer had (#3896, the rejoin divergence). The bytes are that callback and the practice-run ref update,
which live in `live/live-source-bridge.ts` so a unit test can drive them: inline in StudioShell they cost 41 bytes, and
the testable module costs 87 more. Measured by CI against `main` (126 locally against the merge base; gzip shifts with the code around it). Nothing smaller does
the job: the shell is the only place that knows the Studio's current text.
