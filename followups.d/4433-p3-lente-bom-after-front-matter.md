---
origin: 4433
priority: P3
recorded: 2026-12-21
area: engine
severity: low
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §11
deferred: off-path — #4433 swaps the CLI narration's split to Lente; this shape reaches no committed deck's export and changes no count
source: https://github.com/Laticent/lattice/pull/4433
---

# Lente drops the text line after a BOM that follows the front matter

why now   — `---\ntheme: indaco\n---\n\uFEFF---\n\n# Two\n`: the engine renders one section holding a literal `\uFEFF---`
            paragraph and the heading (markdown-it reads the BOM as text, so the `---` is no break). Lente's one written
            slide is `# Two`, without that line. The count agrees, so nothing misaligns; the slide's text differs.
where     — lib/core/lente-host.mjs (the adapter's body start or its unit text after the front matter); the oracle that
            reads it as the engine does is test/helpers/engine-section-sources.js.
done when — `partTexts` on that deck equals the oracle (`['---\n\n# Two']` after the BOM is kept as text, or the engine's
            exact text), and the KNOWN entry in test/integration/invariants/lente-part-texts.test.js goes.
evidence  — that test's KNOWN arm flips to agreeing.
verify    — `node --test test/integration/invariants/lente-part-texts.test.js`.
