---
origin: 3670
priority: P2
recorded: 2026-11-30
area: engine
severity: medium
deferred: off-path — #3670 makes the glyphs deterministic; making them selectable text is a PDF-writer change
swimlane: lib/core/pdf-compose/compose.mjs
source: https://github.com/Laticent/lattice/pull/3670
---

# A word holding a fallback glyph goes to the PDF's photo instead of staying text

why now   — The vector PDF writer embeds one face per word (`pickFace` on the word's first family), so a word whose
            `→` or `≥` draws from Lattice Symbols cannot be subset from Outfit and its whole element goes to the
            slide photo: not selectable, searchable or read aloud. speech-symbols refuses 85 runs as `font`, the same
            count before and after #3670 (the photo now draws from our font, so it no longer varies by host).
where     — `lib/core/pdf-compose/compose.mjs` (font plan, `covers`), `read-slide.mjs` (word runs).
done when — a word is split into runs by the face that draws each glyph (as `w.art` already splits emoji), the
            symbol runs embed a Lattice Symbols subset, and speech-symbols' `refusedText.font` drops to 0.
evidence  — `LATTICE_PDF_REPORT` before/after on examples/speech-symbols, and `pdftotext` finding `→`.
verify    — `node lattice.js examples/speech-symbols.md out.pdf` with the report; `pdffonts` lists a symbol face.
