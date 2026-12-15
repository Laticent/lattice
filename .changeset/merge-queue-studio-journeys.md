---
---

The merge queue now runs the Studio's 13 core journeys and the typed-text invariants on every merge, and a failure blocks it. A change that breaks opening, typing, undo, deck switching, theme, import, PDF export, Present, the Library, chat, Share or offline use can no longer reach `main` with CI green.

New `studio-journeys` job in `.github/workflows/ci.yml` (merge queue only, required by the `ci` gate): `playwright test --project=desktop --project=webkit-phone --grep @journey-`. Twenty existing tests carry `@journey-<n>` tags, keyed to `docs/e2e-live/journeys.ts`; `test/unit/tools/journey-tags.test.js` fails when a journey has no tagged test.
