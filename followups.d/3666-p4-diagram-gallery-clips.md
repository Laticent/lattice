---
origin: 3666
priority: P4
recorded: 2026-12-05
area: diagram
severity: low
swimlane: lib/components/diagram/diagram/diagram.gallery.md
deferred: off-path — #3666 S4 changes no gallery and must not move exported bytes; a gallery edit regenerates its committed PDFs and goes in its own commit (HARD RULE #8) with the owner's export sign-off
source: https://github.com/Laticent/lattice/issues/3666
---

# The diagram gallery's own PDF clips one slide, cuts a footer, and prints five figures under the type floor

why now   — found while rendering the gallery for #3666 S4's byte evidence; the CLI says the same on `main` (323f0d84),
            so it predates S4. `node lattice.js lib/components/diagram/diagram/diagram.gallery.md out.pdf` warns:
            page 18 (`15 · ZenUML`, whose prose and sample run past the frame) is CLIPPED; page 2 cuts the running
            footer ("Mermaid 12.3 · rendered through the diag…"); pages 8, 15, 17, 26 and 27 scale their figures' labels
            to 2.8–4.9 pt, under the 5.4 pt floor. A gallery is what an author copies, so it should pass its own checks.
where     — lib/components/diagram/diagram/diagram.gallery.md (slide 18's text, the deck footer, the five dense
            figures); its committed PDFs `diagram.gallery.{light,dark}.pdf` regenerate with it.
done when — the CLI renders the gallery with no OVERFLOW, CONTENT CLIPPED or TYPE FLOOR warning, in light and dark.
evidence  — the CLI's warnings before and after; the regenerated gallery PDFs, light and dark, for the owner.
verify    — tier 1 checker; the gallery's PDF bytes change, so the owner signs off on the renders.
