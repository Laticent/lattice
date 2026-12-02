studio: +1119
playground: +213
getting-started: +951

No Studio, Playground or Getting started code changed. The home page's new expand dialog
(SlideExpandDialog, loaded on first click, never eager on home) is a new importer of the shared
`lib/preview-zoom` (the Studio's pinch zoom, reused for the expanded slide; +114 for Studio) and
`ui/dialog` and `DeckPreview`, so the bundler regrouped modules those routes share:
`persistent-surface` +4,298 and `dialog` +1,069 gzip bytes, against `overlay-back` −3,697 and
`panel` −737. Each growth is inside the gate's 2,048-byte allowance for a PR. The other
way out, a private dialog for the home page, would duplicate the shared one (HARD RULE #15).
