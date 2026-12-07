---
origin: 3873
priority: P2
recorded: 2026-12-06
area: docs
severity: low
swimlane: engineering/decisions/2026-12-02-lfm-versions-migrate-dont-emulate.md
deferred: blocked — the #3873 session's sandbox refused to download marp-cli
source: https://github.com/Laticent/lattice/pull/3873
---

# The Marp kit's "measured with `color-mode: dark`" line is not checked

why now   — #3873 changed the Marp kit README (`tools/build-marp-kit.js`) to teach `color-mode: dark` in the
            settings block and to say it was measured in the kit. Nobody rendered the kit's `Sample-Deck.md`
            through marp-cli or Marp for VS Code after the change, so the line is UNVERIFIED.
where     — `dist/marp-kit/` (built by `tools/build-marp-kit.js`), its `marp.config.cjs` and `Sample-Deck.md`.
done when — the kit's sample deck, rendered with `marp --config-file marp.config.cjs`, opens with every slide on the
            dark canvas, and removing the settings block turns it light; or the README line is corrected.
evidence  — a screenshot of the rendered deck with and without the block.
verify    — the rendered HTML, opened in a browser.
