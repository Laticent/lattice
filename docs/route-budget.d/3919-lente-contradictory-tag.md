studio: +9
Lente's `memberOf` now answers false for a contradictory tag (a slide tagged both in and out of a lens) instead of
counting it in, as LENTE 1.0 says (#3919). The check is one comparison in `lente-host`, measured +9 gzip bytes by CI.
