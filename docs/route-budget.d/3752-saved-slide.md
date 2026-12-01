studio: +1300

The saved slide (#3644, docs/src/components/studio/saved-slide-core.ts): the Studio's startup now carries the deck
fingerprint, the stale-copy check, the hand-off hold and the delete-time cleanup, so a returning author's last slide
shows at about 0.6 s instead of 1.0 s on desktop. Given back first: the copying, trimming and sanitizing (saved-slide.ts)
load on demand after the first slide, which took the growth from 1,858 bytes to about 1,100.
