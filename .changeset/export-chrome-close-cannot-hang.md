---
"@laticent/lattice": patch
---

An export no longer hangs on a Chrome that stops answering. A plain `.html` export (and the `--player` build) runs a second, short-lived Chrome to trim unused CSS. When that Chrome froze, a one-slide export sat silent for about 4.5 minutes, then shipped. Now every call the trim makes has the render's watchdog, and the export says which step stalled: `⚠ CSS prune skipped (…)` on stderr when the trim page cannot open, or the existing `note: CSS prune skipped (…)` line when it stalls later. Every Chrome an export starts now closes within 15 s, and if it will not quit, its whole process group is killed. The same frozen Chrome now costs about 1.8 minutes, and the export prints the reason.
