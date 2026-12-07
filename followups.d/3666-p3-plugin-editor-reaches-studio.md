---
origin: 3666
priority: P3
recorded: 2026-12-07
area: website
severity: low
swimlane: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9
source: https://github.com/Laticent/lattice/pull/3918
deferred: off-path — the owner ratified LPM 1.0 "as recommended" (2026-12-07): the 25 names stay for 1.0, and how a plugin's own editor reaches the Studio is a post-1.0 line of work with its own plan
---

# A plugin's own editor reaches the Studio through the contract

why now   — S7 (#3861, #3889) took every live host off the Studio's plugin-specific code, but 25 site names still
            name the anima plugin, because the plan never said how a plugin's own EDITOR reaches the Studio: the
            Motion Studio and its scene library (15), the motion settings panel's import of the motion register (2),
            two search-keyword strings in StudioShell.tsx and intent-search.ts (3), and the prototype page
            proto/anima.astro (5). The studio-names ratchet (tools/studio-plugin-names-baseline.json) holds them at 25.
where     — docs/src/components/studio/ (Motion Studio, motion-sheet.ts, StudioShell.tsx), docs/src/lib/intent-search.ts,
            docs/src/pages/proto/anima.astro; the manifest contract in lib/plugins/README.md (the built-in API).
done when — a plugin declares its editor in its manifest the way `live` declares its live host, the Studio mounts it
            through a generated table and names no plugin, and the ratchet's anima count is 0.
evidence  — the ratchet blessed at 0 for anima; the Motion Studio driven on Chromium, WebKit and Gecko at three widths.
