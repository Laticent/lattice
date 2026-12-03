---
---

The Studio shows the slide you left on in about half a second when you come back: it saves a copy of that slide, and the next visit fades it in over the loading placeholder before the rest of the Studio loads, then hands it to the live slide without anything moving. Measured on desktop: 1.06 to 0.60 s on the first visit of the day, 0.97 to 0.50 s on a reload.

A first visit, a new device, a cleared site and a link to another deck or slide start as before. A copy saved from another version of the deck (edited in another tab or on another device) or in the other light or dark mode fades back to the placeholder instead of being shown, and a slide with a Library photo is not saved. Deleting the deck or using "Delete Everything" removes the copy. `docs/src/components/studio/saved-slide.ts`; decision `engineering/decisions/2026-12-01-studio-saved-slide-first.md` (#3644).
