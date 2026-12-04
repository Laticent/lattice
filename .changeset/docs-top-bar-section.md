---
---

The site's top bar now marks the section you are in on every page: every docs page marks Docs, and a comparison layout marks only Components.

The bar matched a section word anywhere in the address, so `/craft/components/…` lit Components and `/components/comparison/…` lit both Components and Comparison; and five docs folders (craft, typography, reference, faq, privacy) were missing from the Docs list. A section is now the first path segment after the deploy base, and a test holds the Docs list to the folders under `docs/src/content/docs/`. Issue #3785, slice 0b.
