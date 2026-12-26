---
status: shipped
summary: "The golden gate compares what a golden says (metadata, XMP, language, font names, text) as well as its pixels, so the nightly bless carries a change no pixel shows, such as a rename"
---

# Golden drift includes content, not pixels only

**Status:** accepted by the owner, 2026-12-24.

## The decision

The owner, on the Feybon rename (event `d8cd98d4-2a06-8363-9b5b-89ff88be9615` in
session_01DPMMjHboqSrg81guj7AHeg): "rename should change every aspect including metadata and that
should trigger releasing. this should be part of our workflow right since that is a change. If it
can't do that today it needs to right?"

It could not. `tools/regression-gate.mjs` decided drift from pixels alone, and the nightly bless
(`tools/golden-bless.mjs`) re-records only what the gate calls drift. A golden whose Creator and
Producer changed, but whose pages looked the same, stayed as it was for good. Of the 726 committed
PDFs, 191 carry the product name only in hidden metadata, and a name printed small can fall under
the pixel floor.

So the gate now compares each golden with its fresh render on **what it says** as well as how it
looks (`tools/lib/golden-content.mjs`):

- every key of the document Info dictionary (Creator, Producer, Title, Subject, Keywords, Author,
  and any other), except the clock;
- the XMP packet, except the clock and its IDs;
- the catalog's language;
- the names of the embedded fonts, without the six-letter subset tag and pdf-lib's object serial;
- the words of each page, as poppler's `pdftotext` reads them, sorted (see below).

A change in any of these is DRIFT, promoted like a pixel drift. The compare runs only when no page
drifted on pixels, since a pixel drift is promoted anyway and its content rides along.

## What is volatile, and how we know

Ignored: Info `/CreationDate` and `/ModDate`; the trailer `/ID` (never read); in XMP, every
`*Date` field, every ID (`InstanceID`, `DocumentID`, `OriginalDocumentID`, and the `stEvt:`/`stRef:`
`instanceID` and `documentID` in a History or DerivedFrom), and `stEvt:when`.

Measured 2026-12-24 in the cloud sandbox, at `ebbcbe2`:

- **One deck rendered twice** (`examples/pricing.md`, `examples/tower.md`, the `kpi` gallery's light
  mood): byte-identical, 0 bytes differ. The dates are already pinned (`lib/core/pdf-timestamps.js`).
- **Each render against its committed golden**, blessed on a GitHub runner: the same fingerprint, so
  no field moves across machines. A cross-machine render differs only in its raster photo layer,
  which none of these fields read.
- **The whole corpus** on `main` (713 goldens the gate covers): 9 drift on content with no pixel
  drift, and every one is a real stale golden. Its source changed wording under the pixel floor:
  "component" → "layout" and "theme" → "palette" (#4403), "-85" → "−85", dropped periods, a Title
  that says "theme" where the golden says "preset". The other 516 pixel-clean goldens say exactly what
  their runner-blessed goldens say.
- **Text order is not host-independent; words are.** A first version compared lines and flagged
  two more, `examples/mermaid-sankey-bands` and `examples/radar-narration`. Rendered at their bless
  commit in the sandbox, they read the same words as their runner-blessed goldens, in another line
  order: `pdftotext` orders lines by glyph position, and a chart or Mermaid label sits a sub-pixel
  apart on another machine. So each page is compared as its sorted words. A changed, added or removed
  word is drift; a reordered or re-joined line is not.
- No golden carries XMP today (0 of 726). The XMP rule is there for the first writer that adds a
  packet.

`--control` compares content too: its two renders run on one machine, so a content change between
them is the source, never the cross-machine band.

## What it costs

- **The compare:** 100 ms per golden (both files read, words extracted), 73 s for all 726 in one
  process, about 18 s across four workers. It runs only for goldens with no pixel drift.
- **The full check** with the compare: 74 min in the 4-core sandbox, with a unit-test run sharing the
  cores for half of it. The nightly's last ten runs took 59 to 92 min on GitHub's runners, against
  the job's 180-minute cap.
- **The night after a rename:** every golden drifts, and each is promoted by a rename of the render
  the check already made. There is no second render, so the cost is the normal night plus the compare.

## What it does not change

- **Holds.** A content drift adds, removes and resizes no page, so it never trips the page-shape
  hold, and the bless PR still merges itself. The holds that guard the invariant fire as before.
- **Could not vouch.** A compare that cannot read a file reports `CONTENT_ERROR`. The bless holds
  it as untrusted, and the night goes red, as for a render error.
- **The pixel floor.** A visual change under the floor still does not drift on pixels
  (regression-gate.mjs, "the corollary"). If it changes no text, it still does not drift.
- **The writer.** The nightly bless is still the one writer of committed PDFs.

## What it cannot reach

13 committed PDFs are not goldens the gate checks. Seven of them say the product's old name and no bless rewrites
them: four Chrome-printed renders kept in `engineering/decisions/` (deleted at the rename and linked from their records, the owner's call), `kit/Sample-Deck.pdf` (re-rendered), and the two
`examples/data-viz-gallery` showcase PDFs, which the bless re-renders only when their sources change.
The other six, Marp-era chart renders, do not carry the name.

One more limit, on the rename itself rather than on this gate: 95 goldens carry the Producer
`pdf-lib (https://github.com/Hopding/pdf-lib)`, because three post-passes in `feybon.js` re-save the
PDF through pdf-lib with its default `updateMetadata: true`, which overwrites the Producer. A rename of
`write-pdf.mjs`'s Producer string does not change theirs. Their Creator does change, so the bless still
re-records them once (logged in #4532).
