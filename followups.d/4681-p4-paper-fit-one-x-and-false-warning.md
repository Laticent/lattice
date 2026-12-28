---
origin: 4681
priority: P4
recorded: 2026-12-28
area: engine
severity: medium
swimlane: engineering/decisions/2026-07-02-pdf-export-portability.md
deferred: off-path — what the paper-fit export does, and a slide of another feature's demo deck; #4681 changes no export behavior and no deck
source: https://github.com/Laticent/feybon/pull/4681
---

# `--paper` prints a 1× picture, and with `--raster` the tool says it ignores `--paper` while applying it

why now   — a fact-checker reading #4681's README edits found it in the code, and a run confirmed
            it. A deck fitted to office paper is the one export meant for print, and it gets the
            softest picture: 1280×720 on a Letter sheet is about 124 dots per inch.
where     — `feybon.js`: `RASTER` (near line 4362) leaves the paper-fit path out, so its pictures
            are taken at 1×. The warning near line 1183 says `--paper` is ignored for a `--raster`
            PDF, but the page branch near line 5592 applies it. The same warning, and the header
            of `lib/core/print-sheet.mjs`, call the paper-fit PDF "vector"; its pages are
            pictures. One demo slide repeats a claim #4681 fixed elsewhere:
            `examples/pdf-export-portability.md:78` says "2× JPEG" for `--raster` with no 4K
            case, where the scale is 1×.
done when — a `--paper` page carries a picture at the scale `--raster` uses (2× for an HD deck);
            the warning says what the tool does, or the tool does what the warning says, and
            neither it nor the kernel's header calls those pages vector; the demo slide names
            both scales.
evidence  — measured on #4681's branch with `examples/claim-hero-header.md`: `--paper letter` gives
            a 792×612 pt page holding a 1280×720 JPEG; `--raster --paper letter` prints "ignoring
            for --raster PDF" and gives a 792×612 pt page holding a 2560×1440 JPEG; `--raster`
            alone gives a 960×540 pt page holding a 2560×1440 JPEG.
verify    — read each page's size and picture size with pdf-lib; a test in
            test/integration/export/ holds the picture's scale and the warning's text. The change
            moves exported bytes, so the owner sees dark and light renders first.
