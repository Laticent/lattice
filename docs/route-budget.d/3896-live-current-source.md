studio: +41

A live session's Y → Studio mirror now compares a change with the text the Studio holds this moment, through a new
`LiveHost.currentSource()` that reads the shell's source ref (the text kept aside during a practice run, whose ref now
moves at once). Comparing with the controller's last feed, which lags a render, left a host's Studio showing a deck the
session no longer had (#3896, the rejoin divergence). The bytes are that one callback and the practice-run ref update in
StudioShell, measured against `origin/main` with `measure-route-base.sh`. Nothing smaller does the job: the shell is the
only place that knows the Studio's current text.
