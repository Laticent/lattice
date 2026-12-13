---
"@laticent/lattice": patch
---

An export no longer hangs on a Chrome that stops answering. A plain `.html` export (and the `--player` build) runs a second, short-lived Chrome to trim unused CSS; when that Chrome froze, a one-slide export sat silent for about 4.5 minutes, then shipped. Now the trim's every call has the render's watchdog, the export prints `⚠ CSS prune skipped (…); shipping full CSS` naming the step that stalled, and every Chrome the CLI starts is closed in at most 15 s, its whole process group killed if it will not quit. The same frozen Chrome now costs about 1.8 minutes, with the reason on stderr.
