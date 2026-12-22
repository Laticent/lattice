---
origin: 4448
priority: P3
recorded: 2026-12-21
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-lente-code-complete-plan.md §2
deferred: off-path — #4448 keeps the slide strip's list byte-identical; the preview render path and the deck chip are untouched
source: https://github.com/Laticent/lattice/pull/4448
---

# A deck that opens with a link definition: the Studio counts it two ways and its links do not resolve in the preview

why now   — `[a]: https://example.com` / `---` / `# One See [the site][a].` / `---` / `# Two …`, opened in the Studio at
            desktop (#4448's browser check, 2026-12-21): the slide strip shows 3 rows, "Slide 3/3" and "3 slides", the
            deck chip says "2 slides" (Lente's pages, which skip the chunk the engine renders no page for), and the
            preview shows `[the site][a]` as text, because the Studio renders each slide alone and the definition lives in
            its own chunk; the same per-slide render prints page "1" on the slide the counter calls 3/3. The export renders
            the deck in one parse, so its links resolve.
where     — the slide strip and counter (deck-lint `splitSlides` keeps the chunk on purpose, so a rejoin keeps it), the
            deck chip (`deckPageCount`), the preview's per-slide render.
done when — the Studio shows one count for this deck, the preview resolves a reference defined in the leading chunk,
            and the slide's printed page number matches the counter.
evidence  — an e2e on the deck above: strip rows, chip and counter agree; the preview's link is an `<a>`.
verify    — that e2e at desktop; the chat's `[slide N]` numbering follows the strip.
