---
---

Site search now finds every documentation page, layouts and libraries included: "waterfall" returns the waterfall layout first.

The search index held only the 61 Starlight pages, because only they marked their content for Pagefind. The layout pages, the catalog hubs, Learn pages and plugin demos, Features and Comparison now mark theirs, so the index holds 186 pages. The 18 library demos stay out by design. `docs/e2e/site-search.spec.ts` holds the count and three first results. Issue #3785, slice 0c.
