studio: +31

The owner's title model (design/editorial.md §One title per slide, one heading per pane). The source editor's
`title-missing` field now says what to write ("Write the slide's point as a sentence", "What this pane holds") in place
of "Name this slide" (+27, editor-diagnostics), and the title reader takes a slide's title from above its panes, so a
pane's `###` is never the slide's title (+4, deck-outline through lib/core/slide-title.mjs). The Compose field itself
rides Compose's lazy chunk.
