---
"@laticent/lattice": patch
---

The README and the docs site now say "no Lattice account" and "keeps working offline once you have opened it online", instead of "no account" and "fully offline-capable". The same fixes reach the features page, the Studio page's description and the Studio's Getting started deck; the features page's "WCAG-AA guaranteed" row now says what the contrast checks cover. The introduction no longer says the tool "takes no credentials" without naming the AI features that do.

The AI features sign in to the user's own provider account (`docs/src/lib/sign-in.js`), so "no account" needed its qualifier. The service worker caches pages as they are used and does not precache the site (`docs/public/sw.js`), so offline use needs one online visit first, as `docs/e2e/studio-warm-offline.spec.ts` shows. Refs #4111.
