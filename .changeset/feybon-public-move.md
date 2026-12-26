---
"@laticent/feybon": minor
---

Feybon has moved to new addresses (#4223). The site, the docs and the Playground are at https://feybon.com, the Studio is at https://feybon.studio, and the repository is https://github.com/Laticent/feybon. Most old links still land: feybon.org forwards each page to the same path on feybon.com (its home page to the overview), feybon.com/studio/ forwards to feybon.studio, and GitHub forwards the old repository URLs. The former domain is the exception: it no longer answers, so its links lead nowhere.

- **Schema `$id`s moved.** Every published JSON schema now names `https://feybon.com/schemas/…`. A validator that pins the old `$id` must change.
- **Studio work saved at the old address does not move.** The browser keeps saved decks per address, so work from the old Studio address does not appear at feybon.studio.
- **Install the app from feybon.studio.** The installable Studio lives at its own address now, so feybon.com no longer offers to install.
- **Settings stay per address.** feybon.com and feybon.studio keep their own model key, light or dark mode and palette. A key you add in the Studio does not reach the voice demos on feybon.com.
- **Re-openable PowerPoint files name the new repository** in their deck-source relationship. Files saved before still re-open, and re-saving one leaves a single relationship.
