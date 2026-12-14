studio: +15
playground: +14

The printed handout (#4180): `handoutRegions` in `lib/core/print-sheet.mjs` now places the slide at
the top of the printable area and gives the notes band the rest of the page, so long `@handout` text
has room on portrait paper. The module is shared, so the change lands in each route's eager bundle:
CI measured studio +15 (StudioIsland) and playground +14 (deck-preview). Everything else the handout
adds (the sheet resolver, pagination, the export path) loads with the Print drawer or the export.
