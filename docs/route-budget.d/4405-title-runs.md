studio: +3917
playground: +211

`slide-title` and the new `title-runs` (+3561 gzip bytes on the Studio, of the +3917) read every slide title into its
plain text and its runs, the same words with their marks (engineering/decisions/2026-12-20-title-text-and-runs.md), so
the slide rail, Present's section rail, the motion sheet and the change card can draw a title's italics, code and
subscripts. It is the title kernel's own scanner, extended to read a title as markdown-it does; Segno's inline pass would
have cost about 10 KB here (#3599's measurement). The +211 on `slide-boundaries` (both routes, measured against `main` 6ffd529) is Segno's
`isWhiteSpace`, `isEscapable` and `defaultLinkOk`, which the scanner imports from the chunk that already holds Segno.
The `TitleRuns` component and the four surfaces' wiring are the rest (+151).
