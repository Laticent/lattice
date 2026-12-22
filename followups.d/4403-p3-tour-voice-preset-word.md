---
origin: 4403
priority: P3
recorded: 2026-12-21
source: https://github.com/Laticent/lattice/pull/4403
area: website
severity: low
swimlane: engineering/decisions/2026-12-16-vocabulary-rename.md
deferred: blocked — the lines' voice clips must be recorded again, which needs the paid speech service and the owner's word
---

# The recorded tour and lesson lines still use the old words

why now   — #4403 renames the vocabulary: a palette is the colors, a theme is the whole look, a layout is
            the per-slide pick. The spoken lines below still say the old words, and each recorded clip must
            match its text (`lesson-voice.test.ts`), so the text cannot change without a new recording.
where     — docs/src/components/studio/lessons/lines.ts `change-theme` (what, click, missing, pick, done: a
            palette, not "a theme sets the colors and type"; Search "palette"), and
            docs/src/components/studio/tours/lines.ts: line 37 ("A theme sets the colors and type" → "A palette
            sets the colors"), 50/52/53/55 ("component" → "layout"), 58 ("every theme" → "every palette"), 67 ("The
            theme and light or dark controls" → "The palette and …"), 82 (Library: "palettes, layouts, …"),
            85 ("theme, preset, …" → "palette, theme, …"). Plus their voice clips.
done when — the lines use the new words and every clip is recorded again to match.
evidence  — `lesson-voice.test.ts` green with the new text and clips.
verify    — tier 2: play each tour step in the Studio and hear the new words.
