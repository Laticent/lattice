---
"@laticent/lente": minor
---

Lente now has the two other built-in lenses its design names: `author`, the whole deck as its author edits it, hidden slides included, and `chat`, what a chat or an agent may read.

`AUTHOR_LENS_ID` and `CHAT_LENS_ID` (with `BUILT_IN_LENS_IDS`, `isBuiltInLens` and `isAuthorSideLens`) are exported.
Both lenses hold every unit, hidden ones included, in `lensMembers` and `pages`; neither is ever a reader's, so
`docLensEligibility` answers `unavailable: hidden` and `materialize` refuses them. A deck or workspace entry under
`author` or `chat` is now dropped, as one named `full` always was. Lattice's Studio chat reads the `chat` lens.
