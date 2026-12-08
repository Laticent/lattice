---
"@laticent/lattice": patch
---

The four `@name{…}` comments (`@note`, `@say`, `@alt`, `@handout`) are now called **asides**: words that travel with a slide but are not drawn on it. "Note" used to mean both the group and `@note` itself, so a lint message such as "`@Say` is not a note" was hard to read. Lint messages, CLI help, the LFM spec (§2.4), the docs and the Studio now say "aside", and the Studio's Slide settings tab is named **Asides** (searching "notes" still finds it). In Compose, the delete button on a comment names what it deletes: **Delete Say**, **Delete Note**, **Delete Alt**, **Delete Handout**, or **Delete** for a plain comment. Messages that said a comment "reaches nothing" now say Lattice ignores it. A lint card in the Studio now shows code such as `@say{…}` in a code font, not with its backticks. Rule IDs, the `lattice migrate notes` command and the `--strip-notes` flag are unchanged.
