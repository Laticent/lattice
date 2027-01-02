---
origin: 4840
priority: P3
recorded: 2026-12-31
area: website
severity: low
deferred: off-path — found while reading for late caret moves; the slash menu does not use this field
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4840
---

# A key typed in the first frame after focusing a prefilled setting can be replaced by the next one

why now   — the field fills in a suggestion on focus and selects it one frame later. A key typed in between is selected too, so the
            next key replaces it.
where     — `docs/src/components/studio/StudioShell.tsx`, the text field with `prefilled` (`requestAnimationFrame(() => el.select())`).
done when — keys typed at once after focus all stay, and a slow typist still replaces the suggestion.
evidence  — by reading only; not reproduced.
verify    — a browser test that holds the frame, types two keys and reads the field.
