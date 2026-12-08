---
origin: 3666
priority: P2
recorded: 2026-12-04
area: diagram
severity: medium
swimlane: lib/core/content-policy.js
deferred: off-path — Mermaid's KaTeX lives inside its vendored bundle, not the math plugin. S6 of #3666 shipped the manifest `limits` field and the host's `mathml` ceilings; binding Mermaid's own copy to them is S8's Mermaid remainder
---

# Mermaid's own KaTeX draws diagram-label math with no size limit

why now   — S0 of studio-plugin-contract (#3666) gave the math plugin's KaTeX declared limits
            (KATEX_LIMITS: maxSize 20, maxExpand 500, trust off). Its independent checker
            found Mermaid vendors its own KaTeX 0.18.11, which typesets $$...$$ in diagram
            labels with renderToString(l, {throwOnError:!0, displayMode:!0, output:s}): no
            maxSize. A label $$\rule{1000000em}{1em}$$ yields a million-em mspace, read from
            the bundle, NOT rendered on a slide.
where     — lib/plugins/mermaid/vendor/mermaid.min.js and vendor/esm/chunks/mermaid.esm.min/
            katex-*.mjs; lib/plugins/mermaid/shared/render-worker.js.
done when — a Mermaid label cannot draw past the host's `mathml` maxSize ceiling (OUTPUT_PROFILES.mathml.limits), on the CLI and in the
            browser, with a hostile-label fixture and its failing arm.
evidence  — a hostile-label deck rendered before and after on both surfaces.
verify    — tier 1 checker. S6 (manifest `limits`) may be the natural place.
