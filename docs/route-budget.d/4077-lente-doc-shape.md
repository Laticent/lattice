studio: +3000
playground: +60
Lente's Doc (lente-build S1, #4077): the deck outliner now reads every slide through Lente's `openDoc` and its Lattice
adapter (lib/core/lente-host.mjs), so the Studio's eager graph carries Lente's Doc core and the lens-tag carrier the
adapter holds. CI on d75158f measured +2745 B gz on studio (the bundler moved Lente into the chunk it names
`lens-carrier`, +13246, out of `lente-host`, -10240, and `deck-outline`, -262) and +28 on playground (`front-matter`,
whose block reader moved to lib/core/front-matter-block.mjs, +15). Declared with headroom for the facts-hook commit and
gzip variation. Both routes stay under their ceilings.
