---
origin: 4681
priority: P1
recorded: 2026-12-28
area: website
severity: medium
swimlane: engineering/decisions/2026-12-21-homepage-unsell-audit.md §9
deferred: blocked — the promise is one of the product's stated commitments, on the comparison page and in the published principles, so its wording is the owner's call (decision card on #4681)
source: https://github.com/Laticent/feybon/pull/4681
---

# The site promises the same pixels on every machine, "this year, next year"; neither holds

why now   — the footer's "How Feybon compares" now opens the top of /comparison/, whose first
            commitment says "The same Markdown and the same theme render the same pixels — on
            your laptop, a colleague's machine, a build server — this year, next year". A table
            row under it says "Same input → identical pixels, every time." The principles page
            says the same of "the same output". Pixels differ from one machine to the next, and a
            newer Feybon can change how an older deck renders.
where     — docs/src/pages/comparison.astro:62 (commitment "Deterministic by contract") and :116
            (row "Deterministic, reproducible output");
            docs/src/content/docs/principles.md:178 (§8, "Predictability is worth more than it
            looks").
done when — the three sentences claim only what the code and tests hold, in wording the owner
            picked, and a fact-checker confirms each. The home page already carries this bound
            (owner, 2026-11-28, `engineering/decisions/2026-10-28-home-positioning-audit.md` §17:
            the same text and palette give the same design). A wording the fact-checker proposed:
            "The same Markdown, the same theme and the same version of Feybon render the same
            slides." and "Same input, same version → the same slides."
evidence  — engineering/pipeline.md §4a ("not bit-identical across hosts"; page count is stable,
            "only pixels drift"); docs/src/content/docs/guides/status/upgrading.md:6 (re-rendering
            an older deck "can change what it says"), :57 (a character the fonts lack looks
            different on another machine); test/integration/export/pdf-reproducible.test.js (same
            machine, same bytes).
verify    — grep -rn -i 'same pixels\|identical pixels\|this year' docs/src/pages/comparison.astro
            docs/src/content/docs/principles.md returns nothing; screenshots of both pages at 1440,
            820 and 390.
