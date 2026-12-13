---
"@laticent/lattice": minor
"@laticent/lente": minor
---

A reader view can take whole sections and render at its own size, and approving it now binds everything a reader sees, so a style or a carried setting added elsewhere asks for approval again while a plain new slide does not.

Approve writes a `sha256v2:` hash over the view's slides, what earlier slides pass into them, the deck's settings and `<style>` blocks, and the view's resolved size and split. A view approved before stays approved under the old rule until it gains `select`, `layout` or `compose`; the Reader views panel says so and offers Approve again. Present and `--lens` read both forms. Lente adds `approvalHashV2`, `docLensEligibility`, `docReaderLenses`, `lensMembers`, `usesV2Fields` and the `select`, `layout` and `compose` fields.
