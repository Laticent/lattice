---
origin: 4752
priority: P1
recorded: 2026-12-29
area: website
severity: medium
swimlane: engineering/decisions/2026-12-21-homepage-unsell-audit.md §9
deferred: blocked — the words of this promise are the owner's pick, and the pick made on #4224 covered three sentences, not these
source: https://github.com/Laticent/feybon/pull/4752
---

# More sentences on the site promise the same render every time, with no version named

why now   — #4752 changed three sentences that promised the same pixels on every machine for
            years. Its fact-checker found two more with the same promise. They were on the site
            before it, and nobody had listed them.
where     — docs/src/pages/comparison.astro:490 ("every render is final: on brand, correct,
            identical each time"); docs/src/content/docs/introduction.md:90 ("same Markdown in,
            same PDF out"). Read these two with them: comparison.astro:141 ("It looks the same on every
            machine you send it to", true of a PDF; in an editable PowerPoint or ODP the emoji come from
            the reader's own font) and docs/src/content/catalog/plugins/avatars.md:77 ("next month's
            export", which names no version).
done when — each sentence claims only what the code and tests hold, in words the owner picked, and
            a fact-checker confirms each. Proposed for the first two, in the style of the pick: "every render is
            final: on brand, correct, the same slides each time" and "same Markdown and same version in,
            same slides out".
evidence  — engineering/pipeline.md §4a ("only pixels drift" between machines);
            docs/src/content/docs/guides/status/upgrading.md:6 (re-rendering an older deck "can
            change what it says").
verify    — grep -n 'identical each time' docs/src/pages/comparison.astro and grep -n 'same PDF out'
            docs/src/content/docs/introduction.md return nothing; pictures of both pages at 1440, 820
            and 390.
