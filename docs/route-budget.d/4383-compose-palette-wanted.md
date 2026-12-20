studio: +10

DeckPreview marks its host with the palette its next render forces (`data-palette-wanted`, the deck's theme or a live
session's look). Compose checks a preview frame's theme against it before carrying a kpi pill's colors, so a hidden
preview that still holds the render from before a `theme:` line changed or went away in Source never colors a pill.
The bytes are that one attribute in DeckPreview's chunk.
