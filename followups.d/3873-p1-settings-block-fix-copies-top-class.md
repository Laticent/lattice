---
origin: 3873
priority: P1
recorded: 2026-12-06
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-02-lfm-versions-migrate-dont-emulate.md
deferred: off-path — predates #3873; the fold in `lib/core/settings-block-fold.js` writes the folded line back, which #3873 did not change
source: https://github.com/Laticent/lattice/pull/3873
---

# A settings-block fix in a Marp bundle copies the top `class:` into the block

why now   — `lint:deck --fix` folds a Marp bundle's settings block into the front matter, applies the fix, and
            writes the folded `class:` line back into the block. A deck with `class: compact` at the top and
            `class: dark` in the block comes out with `color-mode: dark` and `class: compact` in the block: a
            duplicate of the top line. #3873's changeset advertises the settings-block fix for
            `deck-class-color-mode`, so authors will hit it.
where     — `lib/core/settings-block-fold.js` (`foldSettingsBlock`, `settingsBlockAt`), and the fix loop in
            `lib/authoring/lint-core.js` that calls them near `applyAllFixes`.
done when — a fix in the block writes only the block's own tokens back; a unit case with a top `class:` and a
            block `class: dark` ends with the top line untouched and the block holding `color-mode: dark` alone.
evidence  — the unit case, failing first on `main`.
verify    — one checker, since it edits `lib/authoring`.
