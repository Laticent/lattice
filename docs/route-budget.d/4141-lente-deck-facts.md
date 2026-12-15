studio: +133
The Studio's Lente adapter (lib/core/lente-host.mjs) now reads a slide's `lens` in the same settings
pass as its other settings, and exposes the deck facts hook (`setDeckFactsRules`, `slideSettings`)
that lib/core/deck-facts.mjs fills. The class reader went to one place, `classDirectivesOf` in
lib/core/class-directive-scan.mjs, and the record opener to `openerLine` in lib/core/meta-door.mjs:
deck-outline +104, class-directive-scan +20, meta-door +13, StudioIsland +15, dist -19 gzip bytes,
as CI measured them at 04337857 against main. Nothing was given back. The deck facts module itself
loads on no Studio route.
