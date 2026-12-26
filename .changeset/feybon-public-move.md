---
"@laticent/feybon": minor
---

Feybon has moved to new addresses (#4223). The site, the docs and the Playground are at https://feybon.com, the Studio is at https://feybon.studio, and the repository is https://github.com/Laticent/feybon. Old links still land, except the Studio's: the former domain and feybon.org forward each page to the same path on feybon.com, and GitHub forwards the old repository URLs. feybon.com has no Studio, so an old Studio link ends at "page not found"; open the Studio at https://feybon.studio.

- **Schema `$id`s moved.** Every published JSON schema now names `https://feybon.com/schemas/…`. A validator that pins the old `$id` must change.
- **Studio work stays where you saved it.** The browser keeps saved decks per address, so work from the old Studio address does not appear at feybon.studio. Move it with Library → Backup and restore: Download backup at the old address, then Restore backup at feybon.studio.
- **Install the app from feybon.studio.** The installable Studio lives at its own address now, so feybon.com no longer offers to install.
- **Settings stay per address.** feybon.com and feybon.studio keep their own model key, light or dark mode and palette. A key you add in the Studio does not reach the voice demos on feybon.com.
- **Re-openable PowerPoint files name the new repository** in their deck-source relationship. Files saved before still re-open, and re-saving one leaves a single relationship.
