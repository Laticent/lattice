studio: +2382
playground: +5

The deck title and setext headings now come from one reader each in `lib/core`, read the way the engine reads them.
`studio-store` (+1,662 gzip bytes) carries `lib/core/deck-title.mjs`: the owner's one deck-title rule (event eb0218b2),
the raw-text span Rename writes through, and front-matter quoting. The store's own first-heading scan it replaces was
smaller because it read fewer cases (ATX levels 1 to 3 only, no setext, no record title, no quoting). `slide-title`
(+703) gains the block-aware heading scanner that keeps a lazy line in a quote or list, or a line in an HTML block,
from reading as a title, with CommonMark's list of block tags. Dropping the `front-matter-key.js` import gave back
only about 20 bytes, because the Studio already loads that module elsewhere. The playground's +5 is the slide
splitter's import in its single-slide render. Measured by CI's route budget on `73aa0dc4`.
