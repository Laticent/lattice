studio: +234
playground: +143
home: +7

The enlarged slide on the home page now moves with a mouse drag and zooms from the keyboard (#4799). The drag is in
`preview-zoom.ts`, which the Studio also loads (107 bytes). The rest is packaging: the enlarged slide reuses the
Studio's own zoom keys from `deck-nav.ts`, so that file is now a piece of its own instead of part of `lazy-panel`.
The enlarged slide itself still loads on the first click.
