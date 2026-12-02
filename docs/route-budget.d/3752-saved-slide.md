studio: +1300
playground: +7
home: +7
getting-started: +7

The saved slide (#3644, docs/src/components/studio/saved-slide-core.ts): the Studio's startup now carries the deck
fingerprint, the stale-copy check, the hand-off hold and the delete-time cleanup, so a returning author's last slide
shows at about 0.6 s instead of 1.0 s on desktop. Given back first: the copying, trimming and sanitizing (saved-slide.ts)
load on demand after the first slide, which took the growth from 1,858 bytes to about 1,100.

The 7 bytes on the other routes are the storage breakdown (docs/src/playground/storage-metrics.ts, shipped with
SiteDiagnostics): it counts the saved slide with the deck sources, so Privacy & Data reports it as deck content.
