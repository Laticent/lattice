---
"@laticent/feybon": minor
---

Feybon has moved to new addresses (#4223). The site, the docs and the Playground are at https://feybon.com, the Studio is at https://feybon.studio, and the repository is https://github.com/Laticent/feybon. Old links still land: the former domain and feybon.org forward each page to the same path on feybon.com, feybon.com/studio/ forwards to feybon.studio, and GitHub forwards the old repository URLs.

- **Schema `$id`s moved.** Every published JSON schema now names `https://feybon.com/schemas/…`. A validator that pins the old `$id` must change.
- **Studio work stays where you saved it.** The browser keeps saved decks per address, so work from the old Studio address does not appear at feybon.studio. Move it with Library → Backup and restore: Download backup at the old address, then Restore backup at feybon.studio.
