studio: +8

The Lente host, in the Studio's `deck-outline` chunk, now passes each slide's hide fact to the one section rule
(`opensSection(words, { hidden })`, lib/core/section-boundary.mjs) so a hidden divider opens no section in the outline,
as in every other reader (owner, 2026-12-18, event 9c99e86f). +11 bytes there, −3 in `slide-hidden`. Measured by CI's
route budget on `987ba4d`.
